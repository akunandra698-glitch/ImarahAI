import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface MinioConfig {
  endpointUrl: string;
  hostHeader: string;
  bucket: string;
  accessKey: string;
  secretKey: string;
  region: string;
  publicBaseUrl: string;
}

export interface UploadedObjectResult {
  url: string;
  objectKey: string;
  provider: 'minio' | 'local';
  mimeType: string;
  sizeBytes: number;
}

export const MAX_HANDLING_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Validates raw file buffer magic bytes against allowed image formats (JPEG, PNG, WebP).
 */
export function detectAllowedImageFormat(
  buffer: Buffer
): { valid: boolean; mimeType: string; ext: string } {
  if (!buffer || buffer.length < 12) {
    return { valid: false, mimeType: 'application/octet-stream', ext: '.bin' };
  }

  const header4 = buffer.toString('hex', 0, 4).toUpperCase();
  const riff = buffer.toString('ascii', 0, 4);
  const webp = buffer.toString('ascii', 8, 12);

  if (header4.startsWith('FFD8FF')) {
    return { valid: true, mimeType: 'image/jpeg', ext: '.jpg' };
  }
  if (header4 === '89504E47') {
    return { valid: true, mimeType: 'image/png', ext: '.png' };
  }
  if (riff === 'RIFF' && webp === 'WEBP') {
    return { valid: true, mimeType: 'image/webp', ext: '.webp' };
  }
  return { valid: false, mimeType: 'application/octet-stream', ext: '.bin' };
}

/**
 * Resolves optional MinIO / S3-compatible configuration from environment variables.
 * Compatible with standard ImarahAI / Docker Compose `imarahai_minio` variables.
 */
export function getMinioConfig(): MinioConfig | null {
  const rawEndpoint = (process.env.MINIO_ENDPOINT || process.env.S3_ENDPOINT || '').trim();
  const accessKey = (
    process.env.MINIO_ACCESS_KEY ||
    process.env.MINIO_ROOT_USER ||
    process.env.S3_ACCESS_KEY ||
    ''
  ).trim();
  const secretKey = (
    process.env.MINIO_SECRET_KEY ||
    process.env.MINIO_ROOT_PASSWORD ||
    process.env.S3_SECRET_KEY ||
    ''
  ).trim();

  if (!rawEndpoint || !accessKey || !secretKey) {
    return null;
  }

  const useSsl = (process.env.MINIO_USE_SSL || 'false').trim().toLowerCase() === 'true';
  const port = (process.env.MINIO_PORT || '').trim();
  let endpointUrl = rawEndpoint;
  if (!/^https?:\/\//i.test(endpointUrl)) {
    const scheme = useSsl ? 'https' : 'http';
    endpointUrl = `${scheme}://${endpointUrl}${port && !endpointUrl.includes(':') ? `:${port}` : ''}`;
  }
  endpointUrl = endpointUrl.replace(/\/+$/, '');

  const parsed = new URL(endpointUrl);
  const bucket = (process.env.MINIO_BUCKET || process.env.S3_BUCKET || 'imarahai-uploads').trim();
  const region = (process.env.MINIO_REGION || 'us-east-1').trim();
  const publicBaseUrl = (process.env.MINIO_PUBLIC_URL || endpointUrl).trim().replace(/\/+$/, '');

  return {
    endpointUrl,
    hostHeader: parsed.host,
    bucket,
    accessKey,
    secretKey,
    region,
    publicBaseUrl,
  };
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function buildAwsSigV4Headers(params: {
  method: 'PUT' | 'HEAD';
  config: MinioConfig;
  canonicalUri: string;
  payloadHash: string;
  contentType?: string;
}): Record<string, string> {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);

  const signedHeaderMap: Record<string, string> = {
    host: params.config.hostHeader,
    'x-amz-content-sha256': params.payloadHash,
    'x-amz-date': amzDate,
  };
  if (params.contentType) {
    signedHeaderMap['content-type'] = params.contentType;
  }

  const sortedKeys = Object.keys(signedHeaderMap).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${signedHeaderMap[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');

  const canonicalRequest = [
    params.method,
    params.canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    params.payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${params.config.region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${params.config.secretKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.config.region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${params.config.accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    ...signedHeaderMap,
    Authorization: authorization,
  };
}

async function uploadBufferToMinio(
  config: MinioConfig,
  objectKey: string,
  buffer: Buffer,
  contentType: string
): Promise<string> {
  const encodedKey = objectKey
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const canonicalUri = `/${encodeURIComponent(config.bucket)}/${encodedKey}`;
  const payloadHash = sha256Hex(buffer);

  // Ensure bucket exists on first upload (ignore 409 BucketAlreadyOwnedByYou)
  const bucketUri = `/${encodeURIComponent(config.bucket)}`;
  const emptyHash = sha256Hex('');
  const headHeaders = buildAwsSigV4Headers({
    method: 'HEAD',
    config,
    canonicalUri: bucketUri,
    payloadHash: emptyHash,
  });

  const headRes = await fetch(`${config.endpointUrl}${bucketUri}`, {
    method: 'HEAD',
    headers: headHeaders,
    signal: AbortSignal.timeout(6000),
  });

  if (headRes.status === 404) {
    const createHeaders = buildAwsSigV4Headers({
      method: 'PUT',
      config,
      canonicalUri: bucketUri,
      payloadHash: emptyHash,
    });
    await fetch(`${config.endpointUrl}${bucketUri}`, {
      method: 'PUT',
      headers: createHeaders,
      signal: AbortSignal.timeout(6000),
    });
  }

  const putHeaders = buildAwsSigV4Headers({
    method: 'PUT',
    config,
    canonicalUri,
    payloadHash,
    contentType,
  });

  const putRes = await fetch(`${config.endpointUrl}${canonicalUri}`, {
    method: 'PUT',
    headers: putHeaders,
    body: new Uint8Array(buffer),
    signal: AbortSignal.timeout(12000),
  });

  if (!putRes.ok) {
    const errBody = await putRes.text().catch(() => '');
    throw new Error(`MinIO PUT failed (${putRes.status}): ${errBody.slice(0, 200)}`);
  }

  return `${config.publicBaseUrl}/${config.bucket}/${objectKey}`;
}

function saveBufferToLocalUploads(objectKey: string, buffer: Buffer): string {
  const backendRoot = path.resolve(__dirname, '../..');
  const uploadsDir = path.resolve(backendRoot, 'uploads');
  const targetPath = path.resolve(uploadsDir, objectKey);

  // Path traversal guard: ensure target strictly resides inside backend/uploads
  if (!targetPath.startsWith(uploadsDir + path.sep)) {
    throw new Error('Invalid storage object key.');
  }

  const parentDir = path.dirname(targetPath);
  if (!fs.existsSync(parentDir)) {
    fs.mkdirSync(parentDir, { recursive: true });
  }
  fs.writeFileSync(targetPath, buffer);
  return `uploads/${objectKey.replace(/\\/g, '/')}`;
}

/**
 * Uploads a handling completion ("After") image under the `handling-after/` prefix.
 * Uses MinIO (`imarahai_minio`) when configured & reachable, with safe local-disk fallback
 * under `backend/uploads/handling-after/` for local/offline development.
 */
export async function uploadHandlingAfterImage(params: {
  buffer: Buffer;
  reportId: string;
}): Promise<UploadedObjectResult> {
  const { buffer, reportId } = params;

  if (!buffer || buffer.length === 0) {
    throw new Error('File gambar bukti perbaikan kosong.');
  }
  if (buffer.length > MAX_HANDLING_IMAGE_BYTES) {
    throw new Error('Ukuran file foto bukti perbaikan maksimal 5 MB.');
  }

  const detected = detectAllowedImageFormat(buffer);
  if (!detected.valid) {
    throw new Error('Format foto tidak valid. Hanya gambar JPG, PNG, atau WEBP yang diperbolehkan.');
  }

  const safeReportId = reportId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36) || 'report';
  const uniqueSuffix = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const objectKey = `handling-after/${safeReportId}-${uniqueSuffix}${detected.ext}`;

  const minioConfig = getMinioConfig();
  if (minioConfig) {
    try {
      const url = await uploadBufferToMinio(minioConfig, objectKey, buffer, detected.mimeType);
      return {
        url,
        objectKey,
        provider: 'minio',
        mimeType: detected.mimeType,
        sizeBytes: buffer.length,
      };
    } catch (err: any) {
      console.warn(
        `[StorageService] MinIO upload unavailable (${err?.message || err}); falling back to local uploads/handling-after/.`
      );
    }
  }

  const localUrl = saveBufferToLocalUploads(objectKey, buffer);
  return {
    url: localUrl,
    objectKey,
    provider: 'local',
    mimeType: detected.mimeType,
    sizeBytes: buffer.length,
  };
}
