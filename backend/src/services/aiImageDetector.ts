import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import ExifReader from 'exifreader';

export type AssessmentLabel =
  | 'LIKELY_AUTHENTIC'
  | 'LIKELY_ORIGINAL'
  | 'NEEDS_MANUAL_REVIEW'
  | 'POTENTIALLY_EDITED'
  | 'SUSPICIOUS'
  | 'SUSPECTED_AI_GENERATED'
  | 'SUSPECTED_TAMPERED'
  | 'SUSPECTED_AI_AND_TAMPERED'
  | 'LIKELY_CAMERA_CAPTURED'
  | 'LIKELY_AI_GENERATED'
  | 'LIKELY_MANIPULATED'
  | 'INCONCLUSIVE'
  | 'DISABLED'
  | 'UNAVAILABLE'
  | 'ERROR'
  | 'ANALYSIS_FAILED';

export interface MetadataAnalysis {
  signals: string[];
  matchedAiSignatures?: string[];
  gpsLatitude: number | null;
  gpsLongitude: number | null;
  dateTimeOriginal: string | null;
  imageWidth: number | null;
  imageHeight: number | null;
}

export interface AuthenticityModelBreakdown {
  predicted_class: string;
  confidence: number;
  probabilities?: Record<string, number>;
}

export interface AnomalyRegion {
  id: string;
  grid_ref: string;
  sector?: string;
  x_pct: number;
  y_pct: number;
  w_pct: number;
  h_pct: number;
  area_pct: number;
  anomaly_score: number;
  z_score?: number;
  description: string;
}

export type ImageAnalysisLabel =
  | 'AI Image Detected'
  | 'Edited Image'
  | 'Potentially Edited (No EXIF)'
  | 'Needs Manual Review'
  | 'Original Image / No Manipulation'
  | 'Analysis Unavailable';

export type IndicatorMode = 'FULL_FRAME_AI' | 'LOCAL_ANOMALY_BOXES' | 'VERIFIED_CLEAN' | 'NONE';

export interface LocalForensicsBreakdown {
  copy_move?: {
    detected: boolean;
    score: number;
    matched_pairs: number;
    dominant_shift_pct?: [number, number] | null;
    mean_similarity?: number;
    mean_mae?: number;
    near_damage_roi?: boolean;
    method?: string;
  };
  multi_quality_ela?: {
    score: number;
    peak_z: number;
    divergence_z: number;
    roi_ela_ratio?: number;
    qualities?: number[];
    triggered: boolean;
  };
  noise_floor?: {
    score: number;
    triggered: boolean;
    anomaly_type: string;
    roi_noise_ratio?: number | null;
    max_grid_ratio?: number;
  };
  combined_score: number;
  triggered: boolean;
  suppressed_uncorroborated?: boolean;
  triggered_signals: string[];
  summary_reasons: string[];
}

export interface AiDetectionResult {
  assessment: AssessmentLabel;
  imageAnalysisLabel: ImageAnalysisLabel;
  imageAnalysisSublabel: string;
  imageAnalysisReason: string;
  dominantSignal: 'AI_GENERATED' | 'TAMPERED' | 'BOTH' | 'NONE' | 'UNKNOWN';
  indicatorMode: IndicatorMode;
  anomalyRegions: AnomalyRegion[];
  localForensics?: LocalForensicsBreakdown | null;
  confidence: number | null;
  aiGeneratedProb?: number | null;
  tamperedProb?: number | null;
  models?: Record<string, AuthenticityModelBreakdown> | null;
  model: string;
  modelVersion: string | null;
  signals: string[];
  limitations: string[];
  imageHash: string;
  analysisStatus: 'COMPLETED' | 'FAILED';
  analyzedAt: string | null;
  metadata?: MetadataAnalysis;
}

const AI_PROVENANCE_SIGNATURES = [
  'c2pa',
  'jumbf',
  'digitalsourcetype',
  'trainedalgorithmicmedia',
  'compositewithtrainedalgorithmicmedia',
  'algorithmicmedia',
  'made with google ai',
  'synthid',
  'imagen',
  'midjourney',
  'dall-e',
  'dalle',
  'stable diffusion',
  'stablediffusion',
  'flux.1',
  'black forest labs',
  'adobe firefly',
  'firefly',
  'comfyui',
  'automatic1111',
  'bing image creator',
];

function scanBufferForAiMetadata(filePath: string): string[] {
  const matched: string[] = [];
  try {
    const stat = fs.statSync(filePath);
    if (stat.size <= 0) return matched;

    const fd = fs.openSync(filePath, 'r');
    try {
      const headSize = Math.min(stat.size, 256 * 1024);
      const headBuf = Buffer.alloc(headSize);
      fs.readSync(fd, headBuf, 0, headSize, 0);

      let combinedText = headBuf.toString('latin1').toLowerCase();

      if (stat.size > headSize) {
        const tailSize = Math.min(stat.size - headSize, 128 * 1024);
        const tailBuf = Buffer.alloc(tailSize);
        fs.readSync(fd, tailBuf, 0, tailSize, stat.size - tailSize);
        combinedText += '\n' + tailBuf.toString('latin1').toLowerCase();
      }

      for (const kw of AI_PROVENANCE_SIGNATURES) {
        if (combinedText.includes(kw)) {
          matched.push(kw);
        }
      }
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    // Ignore low-level read errors during binary header scan
  }
  return matched;
}

/**
 * Extracts EXIF metadata, GPS coordinates, dimensions, and AI/C2PA/editing software signatures.
 */
export const extractMetadataDetails = async (filePath: string): Promise<MetadataAnalysis> => {
  const signals: string[] = [];
  const matchedAiSet = new Set<string>();
  let gpsLatitude: number | null = null;
  let gpsLongitude: number | null = null;
  let dateTimeOriginal: string | null = null;
  let imageWidth: number | null = null;
  let imageHeight: number | null = null;

  try {
    const tags: any = await ExifReader.load(filePath, { expanded: true });
    const exif = tags.exif || tags;
    const xmp = tags.xmp || {};
    const iptc = tags.iptc || {};

    const serializedMeta = JSON.stringify({
      software: exif['Software']?.description || tags['Software']?.description || '',
      make: exif['Make']?.description || tags['Make']?.description || '',
      model: exif['Model']?.description || tags['Model']?.description || '',
      artist: exif['Artist']?.description || tags['Artist']?.description || '',
      userComment: exif['UserComment']?.description || '',
      imageDescription: exif['ImageDescription']?.description || '',
      xmp,
      iptc,
    }).toLowerCase();

    for (const kw of AI_PROVENANCE_SIGNATURES) {
      if (serializedMeta.includes(kw)) {
        matchedAiSet.add(kw);
      }
    }

    const software = (exif['Software']?.description || tags['Software']?.description || '').toLowerCase();
    if (software) {
      if (
        software.includes('photoshop') ||
        software.includes('adobe') ||
        software.includes('lightroom') ||
        software.includes('gimp') ||
        software.includes('canva')
      ) {
        signals.push('IMAGE_EDITING_SOFTWARE_DETECTED');
      }
    }

    const hasMake = Boolean(exif['Make']?.description || tags['Make']?.description);
    const hasModel = Boolean(exif['Model']?.description || tags['Model']?.description);
    const dtOrig = exif['DateTimeOriginal']?.description || tags['DateTimeOriginal']?.description || null;
    const hasExposureTime = Boolean(exif['ExposureTime'] || tags['ExposureTime']);
    const hasFNumber = Boolean(exif['FNumber'] || tags['FNumber']);

    if (dtOrig) {
      dateTimeOriginal = String(dtOrig);
    }

    const hasCameraExif = Boolean(hasMake || hasModel || dtOrig || hasExposureTime || hasFNumber);
    if (!hasCameraExif) {
      signals.push('MISSING_CAMERA_EXIF');
      signals.push('MISSING_CAMERA_EXIF_DATA');
    } else {
      signals.push('CAMERA_EXIF_PRESENT');
    }

    if (tags.gps && typeof tags.gps.Latitude === 'number' && typeof tags.gps.Longitude === 'number') {
      gpsLatitude = tags.gps.Latitude;
      gpsLongitude = tags.gps.Longitude;
      signals.push('GPS_EXIF_PRESENT');
    }

    const width =
      tags.file?.['Image Width']?.value ||
      exif['PixelXDimension']?.value ||
      tags['Image Width']?.value ||
      null;
    const height =
      tags.file?.['Image Height']?.value ||
      exif['PixelYDimension']?.value ||
      tags['Image Height']?.value ||
      null;

    if (typeof width === 'number') imageWidth = width;
    if (typeof height === 'number') imageHeight = height;
  } catch (error) {
    signals.push('EXIF_EXTRACTION_FAILED');
    signals.push('MISSING_CAMERA_EXIF');
    signals.push('MISSING_CAMERA_EXIF_DATA');
  }

  // Pemindaian ringan pada header/chunk binary file untuk C2PA / JUMBF / XMP / PNG text chunks
  for (const m of scanBufferForAiMetadata(filePath)) {
    matchedAiSet.add(m);
  }

  if (matchedAiSet.size > 0) {
    signals.push('AI_METADATA_DETECTED');
    signals.push('AI_GENERATION_SOFTWARE_DETECTED');
  }

  return {
    signals: Array.from(new Set(signals)),
    matchedAiSignatures: Array.from(matchedAiSet),
    gpsLatitude,
    gpsLongitude,
    dateTimeOriginal,
    imageWidth,
    imageHeight,
  };
};

function resolveAuthenticityPython(): { pythonPath: string | null; scriptPath: string | null } {
  const projectRoot = path.resolve(__dirname, '../../..');
  const scriptPath = path.join(projectRoot, 'AI', 'models', 'yolo_inference.py');
  const candidates = [
    path.join(projectRoot, 'ai-worker', '.venv-yolo-gpu', 'Scripts', 'python.exe'),
    path.join(projectRoot, 'ai-worker', '.venv-yolo', 'Scripts', 'python.exe'),
    path.join(projectRoot, 'ai-worker', '.venv', 'Scripts', 'python.exe'),
    path.join(projectRoot, '.venv-yolo-gpu', 'Scripts', 'python.exe'),
    path.join(projectRoot, '.venv', 'Scripts', 'python.exe'),
  ];
  const pythonPath = candidates.find((p) => fs.existsSync(p)) || null;
  return {
    pythonPath,
    scriptPath: fs.existsSync(scriptPath) ? scriptPath : null,
  };
}

function runLocalYoloAuthenticity(fullPath: string): Promise<any> {
  return new Promise((resolve) => {
    const { pythonPath, scriptPath } = resolveAuthenticityPython();
    if (!pythonPath || !scriptPath) {
      console.warn(
        `[AiImageDetector] Local authenticity runtime missing (python=${pythonPath}, script=${scriptPath})`
      );
      return resolve({
        status: 'UNAVAILABLE',
        error: 'Python runtime or yolo_inference.py not found',
      });
    }

    execFile(
      pythonPath,
      [scriptPath, fullPath, '--authenticity-only'],
      { timeout: 45000 },
      (error, stdout, stderr) => {
        if (stderr && stderr.trim()) {
          console.warn(`[AiImageDetector] Python stderr: ${stderr.trim()}`);
        }
        if (error) {
          console.warn(`[AiImageDetector] Failed to run yolo_inference.py --authenticity-only: ${error.message}`);
          return resolve({
            status: 'ERROR',
            error: error.message,
          });
        }
        try {
          const lines = stdout
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter((l) => l.startsWith('{') && l.endsWith('}'));
          const rawJson = lines.length > 0 ? lines[lines.length - 1] : stdout.substring(stdout.indexOf('{'));
          const parsed = JSON.parse(rawJson);
          if (parsed && parsed.authenticity && typeof parsed.authenticity === 'object') {
            return resolve(parsed.authenticity);
          }
          console.warn(`[AiImageDetector] Python output did not include 'authenticity' object: ${stdout}`);
          return resolve({
            status: 'ERROR',
            error: 'Missing authenticity object in Python output',
          });
        } catch (parseErr: any) {
          console.warn(`[AiImageDetector] Failed to parse Python JSON output: ${parseErr.message}`);
          return resolve({
            status: 'ERROR',
            error: `Invalid JSON output: ${parseErr.message}`,
          });
        }
      }
    );
  });
}

export const TAMPER_NO_EXIF_REVIEW_THRESHOLD = 0.60;
export const TAMPER_REVIEW_THRESHOLD = 0.78;
export const TAMPER_CRITICAL_THRESHOLD = 0.85;
export const LOCAL_FORENSIC_NO_EXIF_MEDIUM_THRESHOLD = 0.45;
export const LOCAL_FORENSIC_CLASSIFIER_CORROBORATION_THRESHOLD = 0.45;

export function isMissingCameraExifSignals(signals: string[] = []): boolean {
  const hasExplicitExif = signals.includes('CAMERA_EXIF_PRESENT');
  const hasMissingFlag =
    signals.includes('MISSING_CAMERA_EXIF') || signals.includes('MISSING_CAMERA_EXIF_DATA');
  return hasMissingFlag && !hasExplicitExif;
}

export function getActiveLocalForensicSignals(
  localForensics: LocalForensicsBreakdown | null | undefined,
  tamperedProb?: number | null
): string[] {
  if (!localForensics) return [];
  const cm = localForensics.copy_move;
  const ela = localForensics.multi_quality_ela;
  const nf = localForensics.noise_floor;

  const hasCopyMove = Boolean(cm?.detected && Number(cm.score || 0) >= 0.55);
  const hasStrongCopyMove = Boolean(cm?.detected && Number(cm.score || 0) >= 0.70);
  const hasRealElaDivergence = Boolean(ela?.triggered && Number(ela.divergence_z ?? 0) >= 1.0);
  const hasAnyEla = Boolean(ela?.triggered);
  const hasNoiseFloor = Boolean(nf?.triggered);

  const isLowClassifierTamper =
    typeof tamperedProb === 'number' &&
    tamperedProb < LOCAL_FORENSIC_CLASSIFIER_CORROBORATION_THRESHOLD;

  if (isLowClassifierTamper) {
    // Konfirmasi ganda saat v4-casia-infra-ft-gpu masih rendah (< 45%):
    // cegah false-positive Clone-Stamp/ELA tunggal pada pola berulang (kabel PJU, tactile paving, ubin, langit).
    const hasDualConfirmation =
      (hasStrongCopyMove && (hasRealElaDivergence || hasNoiseFloor)) ||
      (hasRealElaDivergence && hasNoiseFloor);
    if (!hasDualConfirmation) {
      return [];
    }
    const active: string[] = [];
    if (hasStrongCopyMove) active.push('COPY_MOVE_CLONE_DETECTED');
    if (hasRealElaDivergence) active.push('MULTI_QUALITY_ELA_ANOMALY');
    if (hasNoiseFloor) active.push('NOISE_FLOOR_ANOMALY');
    return active;
  }

  const active: string[] = [];
  if (hasCopyMove) active.push('COPY_MOVE_CLONE_DETECTED');
  if (hasAnyEla) active.push('MULTI_QUALITY_ELA_ANOMALY');
  if (hasNoiseFloor) active.push('NOISE_FLOOR_ANOMALY');
  if (active.length === 0 && Array.isArray(localForensics.triggered_signals) && localForensics.triggered) {
    return localForensics.triggered_signals;
  }
  return active;
}

export function isLocalForensicTriggered(
  localForensics: LocalForensicsBreakdown | null | undefined,
  signals: string[] = [],
  tamperedProb?: number | null
): boolean {
  if (!localForensics) return false;
  const activeSignals = getActiveLocalForensicSignals(localForensics, tamperedProb);
  if (activeSignals.length > 0) return true;

  const isLowClassifierTamper =
    typeof tamperedProb === 'number' &&
    tamperedProb < LOCAL_FORENSIC_CLASSIFIER_CORROBORATION_THRESHOLD;

  if (isLowClassifierTamper) {
    // Tanpa EXIF + skor menengah: tetap syaratkan minimal 2 sub-sinyal forensik lokal yang sama-sama terelevasi (>= 0.45)
    if (
      isMissingCameraExifSignals(signals) &&
      typeof localForensics.combined_score === 'number' &&
      localForensics.combined_score >= LOCAL_FORENSIC_NO_EXIF_MEDIUM_THRESHOLD
    ) {
      const elevatedCount = [
        Number(localForensics.copy_move?.score || 0) >= 0.45,
        Number(localForensics.multi_quality_ela?.score || 0) >= 0.45 &&
          Number(localForensics.multi_quality_ela?.divergence_z ?? 0) >= 0.9,
        Number(localForensics.noise_floor?.score || 0) >= 0.45,
      ].filter(Boolean).length;
      return elevatedCount >= 2;
    }
    return false;
  }

  if (localForensics.triggered) return true;
  if (
    isMissingCameraExifSignals(signals) &&
    typeof localForensics.combined_score === 'number' &&
    localForensics.combined_score >= LOCAL_FORENSIC_NO_EXIF_MEDIUM_THRESHOLD
  ) {
    return true;
  }
  return false;
}

export function isTamperedWithoutExif(
  tamperedProb: number | null | undefined,
  signals: string[] = []
): boolean {
  return (
    typeof tamperedProb === 'number' &&
    tamperedProb >= TAMPER_NO_EXIF_REVIEW_THRESHOLD &&
    isMissingCameraExifSignals(signals)
  );
}

export const getModelDistributionLimitationNote = (aiModelName: string, tpModelName: string) =>
  `Catatan: ${aiModelName} & ${tpModelName} merupakan classifier berbasis distribusi data latih; generator AI fotorealistik gaya baru atau kompresi ekstrem dapat memengaruhi prediksi.`;

export const formatImageAnalysisSummary = (params: {
  assessment: string;
  aiGeneratedProb: number | null;
  tamperedProb: number | null;
  models?: Record<string, AuthenticityModelBreakdown> | null;
  anomalyRegions?: AnomalyRegion[];
  localForensics?: LocalForensicsBreakdown | null;
  signals?: string[];
  pythonReason?: string;
}): {
  imageAnalysisLabel: ImageAnalysisLabel;
  imageAnalysisSublabel: string;
  imageAnalysisReason: string;
  dominantSignal: 'AI_GENERATED' | 'TAMPERED' | 'BOTH' | 'NONE' | 'UNKNOWN';
  indicatorMode: IndicatorMode;
} => {
  const st = (params.assessment || '').toUpperCase();
  const aiP = typeof params.aiGeneratedProb === 'number' ? params.aiGeneratedProb : null;
  const tpP = typeof params.tamperedProb === 'number' ? params.tamperedProb : null;
  const realP = aiP !== null ? Math.max(0, 1 - aiP) : null;
  const origP = tpP !== null ? Math.max(0, 1 - tpP) : null;
  const regions = params.anomalyRegions || [];
  const signals = params.signals || [];
  const localForensics = params.localForensics || null;
  const activeLocalSignals = getActiveLocalForensicSignals(localForensics, tpP);
  const hasLocalForensicTrigger = isLocalForensicTriggered(localForensics, signals, tpP);

  const modelKeys = params.models ? Object.keys(params.models) : [];
  const aiModelName =
    modelKeys.find(
      (k) =>
        k.toLowerCase().includes('hf-ai') ||
        k.toLowerCase().includes('ai-image-detector') ||
        k.toLowerCase().includes('ai-vs-real')
    ) || 'hf-ai-image-detector';
  const tpModelName =
    modelKeys.find((k) => k.toLowerCase().includes('tampered') || k.toLowerCase().includes('casia')) ||
    'v4-casia-infra-ft-gpu';

  let imageAnalysisLabel: ImageAnalysisLabel = 'Analysis Unavailable';
  let imageAnalysisSublabel = st || 'UNDETERMINED';
  let dominantSignal: 'AI_GENERATED' | 'TAMPERED' | 'BOTH' | 'NONE' | 'UNKNOWN' = 'UNKNOWN';
  let indicatorMode: IndicatorMode = 'NONE';
  let reason = params.pythonReason || '';

  const missingExif = isMissingCameraExifSignals(signals);
  const hasTamperedNoExif = missingExif && tpP !== null && tpP >= TAMPER_NO_EXIF_REVIEW_THRESHOLD;

  if (st === 'SUSPECTED_AI_AND_TAMPERED') {
    imageAnalysisLabel = 'AI Image Detected';
    imageAnalysisSublabel = 'Indikasi Ganda: Generasi AI & Manipulasi Digital';
    dominantSignal = 'BOTH';
    indicatorMode = 'FULL_FRAME_AI';
    if (!reason) {
      reason = `Model ${aiModelName} mendeteksi probabilitas generasi AI (FAKE) sebesar ${aiP !== null ? (aiP * 100).toFixed(1) + '%' : '>=75%'} dan model ${tpModelName} mendeteksi probabilitas manipulasi (tampered) sebesar ${tpP !== null ? (tpP * 100).toFixed(1) + '%' : '>=85%'}. Artefak generasi AI mencakup keseluruhan bidang citra.`;
    }
  } else if (
    st === 'SUSPECTED_AI_GENERATED' ||
    st === 'LIKELY_AI_GENERATED' ||
    st === 'POTENTIALLY_AI_GENERATED'
  ) {
    imageAnalysisLabel = 'AI Image Detected';
    imageAnalysisSublabel = 'Probabilitas Tinggi Citra Generasi AI (Full-Frame Synthesis)';
    dominantSignal = 'AI_GENERATED';
    indicatorMode = 'FULL_FRAME_AI';
    if (!reason) {
      reason = `Model ${aiModelName} mendeteksi probabilitas gambar generasi AI (FAKE) tinggi sebesar ${aiP !== null ? (aiP * 100).toFixed(1) + '%' : '>=75%'}${realP !== null ? ` (REAL: ${(realP * 100).toFixed(1)}%)` : ''}. Artefak sintetis AI bersifat menyeluruh pada seluruh citra.`;
    }
  } else if (st === 'SUSPECTED_TAMPERED' || st === 'LIKELY_MANIPULATED') {
    imageAnalysisLabel = 'Edited Image';
    imageAnalysisSublabel = 'Probabilitas Tinggi Manipulasi / Suntingan Digital (>=85%)';
    dominantSignal = 'TAMPERED';
    indicatorMode = 'LOCAL_ANOMALY_BOXES';
    if (!reason) {
      const regText =
        regions.length > 0
          ? ` Indikasi anomali kompresi/tekstur lokal terkuat berada pada ${regions[0].grid_ref} (${regions[0].area_pct}% area citra).`
          : '';
      reason = `Model ${tpModelName} mendeteksi probabilitas manipulasi/editan (tampered) tinggi sebesar ${tpP !== null ? (tpP * 100).toFixed(1) + '%' : '>=85%'}${origP !== null ? ` (original: ${(origP * 100).toFixed(1)}%)` : ''}${realP !== null ? `, sementara ${aiModelName} memprediksi foto kamera REAL (${(realP * 100).toFixed(1)}%)` : ''}.${regText}`;
    }
  } else if (st === 'POTENTIALLY_EDITED' || (hasTamperedNoExif && (st === 'LIKELY_AUTHENTIC' || st === 'LIKELY_ORIGINAL' || st === 'LIKELY_CAMERA_CAPTURED' || st === 'NEEDS_MANUAL_REVIEW' || st === 'SUSPICIOUS'))) {
    imageAnalysisLabel = hasTamperedNoExif ? 'Potentially Edited (No EXIF)' : 'Needs Manual Review';
    imageAnalysisSublabel = hasTamperedNoExif
      ? 'Indikasi Editan / Manipulasi (>=60%) Tanpa Metadata EXIF — Perlu Verifikasi Manual'
      : 'Indikasi Potensi Suntingan Digital — Perlu Verifikasi Manual';
    dominantSignal = 'TAMPERED';
    indicatorMode = 'LOCAL_ANOMALY_BOXES';
    if (!reason || reason.includes('diklasifikasikan asli') || reason.includes('zona kompresi ringan')) {
      const regText =
        regions.length > 0
          ? ` Indikasi area anomali kompresi/tekstur lokal tertinggi berada pada ${regions[0].grid_ref} (${regions[0].area_pct}% area citra).`
          : '';
      reason = `Model ${tpModelName} mencatat skor manipulasi/editan (tampered) sebesar ${tpP !== null ? (tpP * 100).toFixed(1) + '%' : '>=60%'}${origP !== null ? ` (original: ${(origP * 100).toFixed(1)}%)` : ''} pada foto tanpa metadata kamera asli (EXIF). Kombinasi skor tampered >= 60% dan ketiadaan EXIF kamera tidak dapat dianggap asli/konsisten secara otomatis sehingga wajib diverifikasi manual oleh petugas.${regText}`;
    }
  } else if (st === 'NEEDS_MANUAL_REVIEW' || st === 'SUSPICIOUS') {
    imageAnalysisLabel = 'Needs Manual Review';
    if ((aiP ?? 0) >= 0.5 && ((aiP ?? 0) >= (tpP ?? 0) || ((tpP ?? 0) < TAMPER_REVIEW_THRESHOLD && !hasLocalForensicTrigger))) {
      imageAnalysisSublabel = 'Indikasi Menengah Generasi AI (Zona Review 50%–74%)';
      dominantSignal = 'AI_GENERATED';
      indicatorMode = 'FULL_FRAME_AI';
      if (!reason) {
        reason = `Model ${aiModelName} mencatat skor FAKE (AI) sebesar ${((aiP ?? 0.5) * 100).toFixed(1)}% (REAL: ${((realP ?? 0.5) * 100).toFixed(1)}%) pada zona ambang tengah (50%–74%). Perlu verifikasi manual petugas terhadap keaslian seluruh citra.`;
      }
    } else if (hasLocalForensicTrigger && (tpP ?? 0) < TAMPER_REVIEW_THRESHOLD) {
      const lfSignals = activeLocalSignals.length > 0 ? activeLocalSignals : localForensics?.triggered_signals || [];
      if (lfSignals.includes('COPY_MOVE_CLONE_DETECTED')) {
        imageAnalysisSublabel = 'Indikasi Clone-Stamp / Copy-Move Lokal — Perlu Verifikasi Manual';
      } else if (lfSignals.includes('NOISE_FLOOR_ANOMALY')) {
        imageAnalysisSublabel = 'Anomali Noise Floor / Inpainting Lokal — Perlu Verifikasi Manual';
      } else {
        imageAnalysisSublabel = 'Anomali Forensik Lokal Pendukung (Multi-Quality ELA) — Perlu Verifikasi Manual';
      }
      dominantSignal = 'TAMPERED';
      indicatorMode = 'LOCAL_ANOMALY_BOXES';
      if (!reason) {
        const lfSummary = (localForensics?.summary_reasons || []).join(' ');
        const regText =
          regions.length > 0
            ? ` Area blok yang disarankan untuk diperiksa: ${regions[0].grid_ref} (${regions[0].area_pct}% area citra).`
            : '';
        reason = `Sinyal forensik lokal pendukung mendeteksi potensi manipulasi halus meski skor ${tpModelName} berada di ${tpP !== null ? (tpP * 100).toFixed(1) + '%' : '<78%'}: ${lfSummary}${regText} Diarahkan ke NEEDS MANUAL REVIEW untuk peninjauan petugas (tidak ditolak otomatis).`;
      }
    } else {
      imageAnalysisSublabel = 'Indikasi Editan Menengah (78%–84%)';
      dominantSignal = 'TAMPERED';
      indicatorMode = 'LOCAL_ANOMALY_BOXES';
      if (!reason) {
        const regText =
          regions.length > 0
            ? ` Area dengan deviasi kompresi/tekstur lokal tertinggi berada pada ${regions[0].grid_ref} (${regions[0].area_pct}% area citra).`
            : '';
        reason = `Model ${tpModelName} mencatat skor tampered/editan sebesar ${tpP !== null ? (tpP * 100).toFixed(1) + '%' : '78%–84%'}${origP !== null ? ` (original: ${(origP * 100).toFixed(1)}%)` : ''}, sedangkan ${aiModelName} memvalidasi foto sebagai REAL (${realP !== null ? (realP * 100).toFixed(1) + '%' : '100%'}, FAKE: ${aiP !== null ? (aiP * 100).toFixed(1) + '%' : '0%'}). Skor berada pada zona review menengah (78%–84%) sehingga disarankan peninjauan manual.${regText}`;
      }
    }
  } else if (
    st === 'LIKELY_AUTHENTIC' ||
    st === 'LIKELY_ORIGINAL' ||
    st === 'LIKELY_CAMERA_CAPTURED'
  ) {
    if (hasLocalForensicTrigger) {
      imageAnalysisLabel = 'Needs Manual Review';
      imageAnalysisSublabel = 'Anomali Forensik Lokal Pendukung — Perlu Verifikasi Manual';
      dominantSignal = 'TAMPERED';
      indicatorMode = 'LOCAL_ANOMALY_BOXES';
      const lfSummary = (localForensics?.summary_reasons || []).join(' ');
      const regText =
        regions.length > 0
          ? ` Blok anomali utama: ${regions[0].grid_ref} (${regions[0].area_pct}% area citra).`
          : '';
      reason = `Sinyal forensik lokal pendukung mendeteksi anomali manipulasi lokal: ${lfSummary}${regText} Diarahkan ke NEEDS MANUAL REVIEW untuk pemeriksaan petugas.`;
    } else {
      imageAnalysisLabel = 'Original Image / No Manipulation';
      dominantSignal = 'NONE';
      indicatorMode = 'VERIFIED_CLEAN';
      if (tpP !== null && tpP >= 0.5 && tpP < TAMPER_REVIEW_THRESHOLD) {
        imageAnalysisSublabel = 'Kompresi Ulang / Artefak Ringan (50%–77%)';
        if (!reason) {
          reason = `Model ${aiModelName} memvalidasi foto sebagai REAL sebesar ${realP !== null ? (realP * 100).toFixed(1) + '%' : '100%'} (FAKE: ${aiP !== null ? (aiP * 100).toFixed(1) + '%' : '0%'}). Skor tampered pada ${tpModelName} sebesar ${(tpP * 100).toFixed(1)}% (original: ${origP !== null ? (origP * 100).toFixed(1) + '%' : '<50%'}) berada pada zona kompresi ringan (50%–77%, di bawah ambang review 78%) yang umum dipicu kompresi ulang JPEG atau tekstur kompleks, sehingga citra diklasifikasikan asli.`;
        }
      } else {
        imageAnalysisSublabel = 'Terverifikasi Foto Kamera Asli (Tanpa Indikasi AI / Editan)';
        if (!reason) {
          reason = `Kedua model memvalidasi keaslian foto: ${aiModelName} memprediksi REAL sebesar ${realP !== null ? (realP * 100).toFixed(1) + '%' : '>95%'} (FAKE: ${aiP !== null ? (aiP * 100).toFixed(1) + '%' : '<5%'}) dan ${tpModelName} memprediksi original sebesar ${origP !== null ? (origP * 100).toFixed(1) + '%' : '>50%'} (tampered: ${tpP !== null ? (tpP * 100).toFixed(1) + '%' : '<50%'}). Tidak ditemukan indikasi generasi AI maupun manipulasi digital.`;
        }
      }
    }
  } else {
    imageAnalysisLabel = 'Analysis Unavailable';
    imageAnalysisSublabel = st || 'UNDETERMINED';
    dominantSignal = 'UNKNOWN';
    indicatorMode = 'NONE';
    if (!reason) {
      reason = `Analisis keaslian citra berstatus ${st || 'UNDETERMINED'}.`;
    }
  }

  reason = reason.replace(/v3-casia-tampered-gpu/g, tpModelName);
  const dynamicLimitationNote = getModelDistributionLimitationNote(aiModelName, tpModelName);
  if (!reason.includes('classifier berbasis distribusi data latih')) {
    reason = `${reason} ${dynamicLimitationNote}`.trim();
  }

  const MISSING_CAMERA_EXIF_WARNING =
    'Metadata kamera asli (EXIF) tidak ditemukan — berpotensi foto unduhan, tangkapan layar, kompresi media sosial, atau citra hasil AI; disarankan verifikasi manual.';

  const exifNotes: string[] = [];
  if (signals.includes('AI_METADATA_DETECTED') || signals.includes('AI_GENERATION_SOFTWARE_DETECTED')) {
    exifNotes.push('PERINGATAN: Ditemukan metadata/jejak generator AI atau C2PA (AI_METADATA_DETECTED) pada struktur file.');
  }
  if (signals.includes('IMAGE_EDITING_SOFTWARE_DETECTED')) {
    exifNotes.push('Metadata EXIF mencantumkan riwayat perangkat lunak penyunting gambar (Adobe/Photoshop/GIMP).');
  }
  if (signals.includes('MISSING_CAMERA_EXIF') || signals.includes('MISSING_CAMERA_EXIF_DATA')) {
    exifNotes.push(MISSING_CAMERA_EXIF_WARNING);
  } else if (signals.includes('CAMERA_EXIF_PRESENT')) {
    exifNotes.push('Metadata kamera asli (EXIF Make/Model/DateTimeOriginal/Exposure/FNumber) ditemukan.');
  }
  if (exifNotes.length > 0) {
    reason = `${reason} [${exifNotes.join(' ')}]`.trim();
  }

  return {
    imageAnalysisLabel,
    imageAnalysisSublabel,
    imageAnalysisReason: reason,
    dominantSignal,
    indicatorMode,
  };
};

/**
 * Maps raw YOLO authenticity output + EXIF signals to a canonical AiDetectionResult.
 */
export const mapAuthenticityToAssessment = (
  authenticity: {
    status?: string;
    image_analysis_label?: string;
    image_analysis_sublabel?: string;
    dominant_signal?: string;
    indicator_mode?: string;
    reason?: string;
    ai_generated_prob?: number | null;
    tampered_prob?: number | null;
    models?: Record<string, { predicted_class: string; confidence: number; probabilities?: Record<string, number> }>;
    anomaly_regions?: AnomalyRegion[];
    local_forensics?: LocalForensicsBreakdown | null;
    error?: string;
  } | null,
  signals: string[] = []
): {
  assessment: AssessmentLabel;
  imageAnalysisLabel: ImageAnalysisLabel;
  imageAnalysisSublabel: string;
  imageAnalysisReason: string;
  dominantSignal: 'AI_GENERATED' | 'TAMPERED' | 'BOTH' | 'NONE' | 'UNKNOWN';
  indicatorMode: IndicatorMode;
  anomalyRegions: AnomalyRegion[];
  localForensics: LocalForensicsBreakdown | null;
  confidence: number | null;
  aiGeneratedProb: number | null;
  tamperedProb: number | null;
  models: Record<string, AuthenticityModelBreakdown> | null;
  model: string;
  modelVersion: string | null;
  limitations: string[];
} => {
  const limitations: string[] = [];
  const rawStatus = (authenticity?.status || '').trim().toUpperCase();
  const aiProb = typeof authenticity?.ai_generated_prob === 'number' ? authenticity.ai_generated_prob : null;
  const tamperedProb = typeof authenticity?.tampered_prob === 'number' ? authenticity.tampered_prob : null;
  const modelNames = authenticity?.models ? Object.keys(authenticity.models) : [];
  const modelVersion = modelNames.length > 0 ? modelNames.join('+') : 'v2-ai-vs-real+v3-casia-tampered';

  let assessment: AssessmentLabel = 'INCONCLUSIVE';
  let confidence: number | null = null;

  const missingExif = isMissingCameraExifSignals(signals);
  const hasTamperedNoExif =
    missingExif && tamperedProb !== null && tamperedProb >= TAMPER_NO_EXIF_REVIEW_THRESHOLD;
  const localForensics: LocalForensicsBreakdown | null = authenticity?.local_forensics || null;
  const hasLocalForensicTrigger = isLocalForensicTriggered(localForensics, signals, tamperedProb);

  if (
    rawStatus === 'LIKELY_AUTHENTIC' ||
    rawStatus === 'LIKELY_ORIGINAL' ||
    rawStatus === 'NEEDS_MANUAL_REVIEW' ||
    rawStatus === 'POTENTIALLY_EDITED' ||
    rawStatus === 'SUSPICIOUS' ||
    rawStatus === 'SUSPECTED_AI_GENERATED' ||
    rawStatus === 'SUSPECTED_TAMPERED' ||
    rawStatus === 'SUSPECTED_AI_AND_TAMPERED'
  ) {
    assessment = rawStatus as AssessmentLabel;

    // Selaraskan data lama dengan ambang TAMPER_CRITICAL_THRESHOLD (0.85), TAMPER_REVIEW_THRESHOLD (0.78),
    // aturan ketat tanpa EXIF (0.60), serta pertahankan trigger sinyal forensik lokal pendukung
    if (
      assessment === 'SUSPECTED_TAMPERED' &&
      (aiProb === null || aiProb < 0.75) &&
      tamperedProb !== null &&
      tamperedProb < TAMPER_CRITICAL_THRESHOLD
    ) {
      assessment = hasTamperedNoExif
        ? 'POTENTIALLY_EDITED'
        : tamperedProb >= TAMPER_REVIEW_THRESHOLD || (aiProb !== null && aiProb >= 0.5) || hasLocalForensicTrigger
          ? 'NEEDS_MANUAL_REVIEW'
          : 'LIKELY_AUTHENTIC';
    } else if (
      assessment === 'SUSPECTED_AI_AND_TAMPERED' &&
      tamperedProb !== null &&
      tamperedProb < TAMPER_CRITICAL_THRESHOLD &&
      (aiProb ?? 0) >= 0.75
    ) {
      assessment = 'SUSPECTED_AI_GENERATED';
    } else if (
      (assessment === 'NEEDS_MANUAL_REVIEW' || assessment === 'POTENTIALLY_EDITED' || assessment === 'SUSPICIOUS') &&
      !hasTamperedNoExif &&
      !hasLocalForensicTrigger &&
      (aiProb === null || aiProb < 0.5) &&
      tamperedProb !== null &&
      tamperedProb < TAMPER_REVIEW_THRESHOLD
    ) {
      assessment = 'LIKELY_AUTHENTIC';
    }

    if (assessment === 'SUSPECTED_AI_AND_TAMPERED') {
      confidence = Math.max(aiProb ?? 0.75, tamperedProb ?? TAMPER_CRITICAL_THRESHOLD);
    } else if (assessment === 'SUSPECTED_AI_GENERATED') {
      confidence = aiProb ?? 0.85;
    } else if (assessment === 'SUSPECTED_TAMPERED') {
      confidence = tamperedProb ?? TAMPER_CRITICAL_THRESHOLD;
    } else if (
      assessment === 'POTENTIALLY_EDITED' ||
      assessment === 'SUSPICIOUS' ||
      assessment === 'NEEDS_MANUAL_REVIEW'
    ) {
      confidence = Math.max(aiProb ?? 0, tamperedProb ?? 0, hasLocalForensicTrigger ? localForensics?.combined_score ?? 0.6 : 0);
    } else {
      // LIKELY_AUTHENTIC: confidence reflects authenticity certainty
      // Jika tamperedProb di zona kompresi ringan (0.50-0.77), gunakan rata-rata tertimbang dengan realProb (1 - aiProb)
      const realCertainty = 1 - (aiProb ?? 0);
      const origCertainty = 1 - (tamperedProb ?? 0);
      confidence =
        tamperedProb !== null && tamperedProb >= 0.5 && tamperedProb < TAMPER_REVIEW_THRESHOLD
          ? Number((0.65 * realCertainty + 0.35 * origCertainty).toFixed(4))
          : Number(Math.min(realCertainty, origCertainty).toFixed(4));
    }
  } else if (rawStatus === 'DISABLED' || rawStatus === 'UNAVAILABLE' || rawStatus === 'ERROR') {
    assessment = rawStatus as AssessmentLabel;
    if (authenticity?.error) {
      limitations.push(authenticity.error);
    } else {
      limitations.push(`Authenticity classifier status: ${rawStatus}`);
    }
  }

  // Combine with strong EXIF / C2PA forensic stamps and missing-EXIF tampered rule (>= 0.60)
  if (signals.includes('AI_METADATA_DETECTED') || signals.includes('AI_GENERATION_SOFTWARE_DETECTED')) {
    assessment =
      assessment === 'SUSPECTED_TAMPERED' || assessment === 'SUSPECTED_AI_AND_TAMPERED'
        ? 'SUSPECTED_AI_AND_TAMPERED'
        : 'SUSPECTED_AI_GENERATED';
    confidence = Math.max(confidence ?? 0, 0.99);
  } else if (hasTamperedNoExif) {
    if (
      assessment === 'LIKELY_AUTHENTIC' ||
      assessment === 'LIKELY_ORIGINAL' ||
      assessment === 'LIKELY_CAMERA_CAPTURED' ||
      assessment === 'NEEDS_MANUAL_REVIEW' ||
      assessment === 'SUSPICIOUS' ||
      assessment === 'INCONCLUSIVE' ||
      assessment === 'UNAVAILABLE'
    ) {
      assessment = 'POTENTIALLY_EDITED';
      confidence = tamperedProb;
    }
  } else if (hasLocalForensicTrigger) {
    if (
      assessment === 'LIKELY_AUTHENTIC' ||
      assessment === 'LIKELY_ORIGINAL' ||
      assessment === 'LIKELY_CAMERA_CAPTURED' ||
      assessment === 'INCONCLUSIVE' ||
      assessment === 'UNAVAILABLE'
    ) {
      assessment = 'NEEDS_MANUAL_REVIEW';
      confidence = Math.max(tamperedProb ?? 0, localForensics?.combined_score ?? 0.6);
    }
  } else if (signals.includes('IMAGE_EDITING_SOFTWARE_DETECTED')) {
    if (assessment === 'LIKELY_AUTHENTIC') {
      assessment = 'NEEDS_MANUAL_REVIEW';
      confidence = Math.max(tamperedProb ?? 0.65, 0.65);
    } else if (assessment === 'UNAVAILABLE' || assessment === 'DISABLED' || assessment === 'INCONCLUSIVE') {
      assessment = 'SUSPECTED_TAMPERED';
      confidence = 0.85;
    }
  }

  const anomalyRegions: AnomalyRegion[] = Array.isArray(authenticity?.anomaly_regions)
    ? authenticity!.anomaly_regions!
    : [];

  const summary = formatImageAnalysisSummary({
    assessment,
    aiGeneratedProb: aiProb,
    tamperedProb,
    models: authenticity?.models || null,
    anomalyRegions,
    localForensics,
    signals,
    pythonReason: assessment === rawStatus ? authenticity?.reason : undefined,
  });

  return {
    assessment,
    imageAnalysisLabel: summary.imageAnalysisLabel,
    imageAnalysisSublabel: summary.imageAnalysisSublabel,
    imageAnalysisReason: summary.imageAnalysisReason,
    dominantSignal: summary.dominantSignal,
    indicatorMode: summary.indicatorMode,
    anomalyRegions,
    localForensics,
    confidence,
    aiGeneratedProb: aiProb,
    tamperedProb,
    models: authenticity?.models || null,
    model: modelNames.length > 0 ? 'YOLO11-Authenticity' : 'exif-forensic-fallback',
    modelVersion,
    limitations,
  };
};

/**
 * Primary AI Image Detection Pipeline
 */
export const runAiImageDetection = async (filePath: string, fileHash: string): Promise<AiDetectionResult> => {
  const result: AiDetectionResult = {
    assessment: 'UNAVAILABLE',
    imageAnalysisLabel: 'Analysis Unavailable',
    imageAnalysisSublabel: 'UNAVAILABLE',
    imageAnalysisReason: 'Analisis keaslian citra belum tersedia.',
    dominantSignal: 'UNKNOWN',
    indicatorMode: 'NONE',
    anomalyRegions: [],
    confidence: null,
    aiGeneratedProb: null,
    tamperedProb: null,
    models: null,
    model: 'YOLO11-Authenticity',
    modelVersion: null,
    signals: [],
    limitations: [],
    imageHash: fileHash,
    analysisStatus: 'COMPLETED',
    analyzedAt: new Date().toISOString(),
  };

  try {
    const fullPath = path.resolve(filePath);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`File does not exist for analysis: ${fullPath}`);
    }

    // 1. Image Integrity and EXIF Metadata Analysis
    const metadata = await extractMetadataDetails(fullPath);
    result.signals = metadata.signals;
    result.metadata = metadata;

    // 2. Local YOLO Authenticity Classifier (v2-ai-vs-real-gpu + v3-casia-tampered-gpu)
    const authenticity = await runLocalYoloAuthenticity(fullPath);
    const mapped = mapAuthenticityToAssessment(authenticity, result.signals);

    result.assessment = mapped.assessment;
    result.imageAnalysisLabel = mapped.imageAnalysisLabel;
    result.imageAnalysisSublabel = mapped.imageAnalysisSublabel;
    result.imageAnalysisReason = mapped.imageAnalysisReason;
    result.dominantSignal = mapped.dominantSignal;
    result.indicatorMode = mapped.indicatorMode;
    result.anomalyRegions = mapped.anomalyRegions;
    result.localForensics = mapped.localForensics;
    result.confidence = mapped.confidence;
    result.aiGeneratedProb = mapped.aiGeneratedProb;
    result.tamperedProb = mapped.tamperedProb;
    result.models = mapped.models;
    result.model = mapped.model;
    result.modelVersion = mapped.modelVersion;
    result.limitations.push(...mapped.limitations);

    if (result.assessment === 'ERROR' || result.assessment === 'ANALYSIS_FAILED') {
      result.analysisStatus = 'FAILED';
    }

    return result;
  } catch (error: any) {
    console.error(`[AiImageDetector] Analysis failed for ${filePath}:`, error.message);
    result.assessment = 'ANALYSIS_FAILED';
    result.analysisStatus = 'FAILED';
    result.limitations.push(`Error: ${error.message}`);
    return result;
  }
};
