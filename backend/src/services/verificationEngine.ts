import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  runAiImageDetection,
  AiDetectionResult,
  getActiveLocalForensicSignals,
  isLocalForensicTriggered,
} from './aiImageDetector';
import {
  DAMAGE_CLAIM_MIN_CONFIDENCE,
  evaluateVerificationGate,
  type VisualContextInput,
} from './contentValidation';
import prisma from '../utils/prisma';

function resolveEvidenceDiskPath(fileUrl: string): string {
  if (!fileUrl) return '';
  if (path.isAbsolute(fileUrl) && fs.existsSync(fileUrl)) {
    return fileUrl;
  }
  const backendRoot = path.resolve(__dirname, '../..');
  const cleanRel = fileUrl.replace(/^[\/\\]+/, '');
  const candidate = path.resolve(backendRoot, cleanRel);
  if (fs.existsSync(candidate)) {
    return candidate;
  }
  return path.resolve(fileUrl);
}

// Helper to verify evidence file format (JPEG, PNG, WEBP, MP4), size, and hashes
const processEvidenceFile = async (filePath: string) => {
  try {
    const fullPath = resolveEvidenceDiskPath(filePath);
    if (!fullPath || !fs.existsSync(fullPath)) {
      return { status: 'INVALID', error: 'File not found on disk', fileSize: 0 };
    }
    const fileBuffer = fs.readFileSync(fullPath);

    const stat = fs.statSync(fullPath);
    if (stat.size === 0) return { status: 'INVALID', error: 'Empty file', fileSize: 0 };

    // Calculate SHA-256 Hash
    const hashSum = crypto.createHash('sha256');
    hashSum.update(fileBuffer);
    const fileHash = hashSum.digest('hex');

    // Magic Byte check for JPG, PNG, WEBP, MP4
    let magicByteValid = false;
    let mimeType = 'unknown';
    if (fileBuffer.length >= 12) {
      const header4 = fileBuffer.toString('hex', 0, 4).toUpperCase();
      const riffHeader = fileBuffer.toString('ascii', 0, 4);
      const webpHeader = fileBuffer.toString('ascii', 8, 12);
      const ftypHeader = fileBuffer.toString('ascii', 4, 8);

      if (header4.startsWith('FFD8FF')) {
        magicByteValid = true;
        mimeType = 'image/jpeg';
      } else if (header4 === '89504E47') {
        magicByteValid = true;
        mimeType = 'image/png';
      } else if (riffHeader === 'RIFF' && webpHeader === 'WEBP') {
        magicByteValid = true;
        mimeType = 'image/webp';
      } else if (ftypHeader === 'ftyp') {
        magicByteValid = true;
        mimeType = 'video/mp4';
      }
    }

    // Generate perceptual hash for images using imghash
    let perceptualHash: string | null = null;
    if (magicByteValid && mimeType.startsWith('image/')) {
      try {
        const imghash = require('imghash');
        perceptualHash = await imghash.hash(fileBuffer);
      } catch (e) {
        console.warn('[VerificationEngine] imghash failed, skipping perceptual duplicate detection.');
      }
    }

    return {
      status: magicByteValid ? 'VALID' : 'INVALID_FORMAT',
      fileHash,
      perceptualHash,
      mimeType,
      fileSize: stat.size,
      fullPath,
    };
  } catch (err) {
    return { status: 'ERROR', error: (err as any).message, fileSize: 0 };
  }
};

const hammingDistance = (hash1: string, hash2: string) => {
  let distance = 0;
  for (let i = 0; i < hash1.length; i++) {
    if (hash1[i] !== hash2[i]) distance++;
  }
  return distance;
};

const getDistanceKm = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
    Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLon / 2) *
    Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};

/**
 * Selects the highest-priority AI assessment across all evidence files on a report.
 */
export function pickOverallAiAssessment(assessments: string[]): string {
  if (!assessments || assessments.length === 0) return 'UNDETERMINED';
  const priorityOrder = [
    'SUSPECTED_AI_AND_TAMPERED',
    'SUSPECTED_AI_GENERATED',
    'LIKELY_AI_GENERATED',
    'POTENTIALLY_AI_GENERATED',
    'SUSPECTED_TAMPERED',
    'LIKELY_MANIPULATED',
    'POTENTIALLY_EDITED',
    'NEEDS_MANUAL_REVIEW',
    'SUSPICIOUS',
    'LIKELY_AUTHENTIC',
    'LIKELY_CAMERA_CAPTURED',
    'LIKELY_ORIGINAL',
    'ERROR',
    'ANALYSIS_FAILED',
    'UNAVAILABLE',
    'DISABLED',
    'INCONCLUSIVE',
  ];
  for (const label of priorityOrder) {
    if (assessments.includes(label)) {
      return label;
    }
  }
  return assessments[0] || 'UNDETERMINED';
}

/**
 * Multi-factor Evidence Quality calculation (`HIGH` | `MEDIUM` | `LOW` | `UNKNOWN`).
 */
export function evaluateEvidenceQuality(params: {
  evidenceCount: number;
  allEvidenceValid: boolean;
  hasDuplicates: boolean;
  overallAiAssessment: string;
  maxFileSize: number;
  maxImageDimension: number;
  hasCameraExif: boolean;
  maxVisionConfidence: number | null;
  visionDetectionCount: number;
  contentConsistency: string;
  maxTamperedProb?: number | null;
  maxAiGeneratedProb?: number | null;
  hasEditingSoftwareExif?: boolean;
  hasAiMetadata?: boolean;
  missingCameraExif?: boolean;
  hasLocalForensicAnomaly?: boolean;
}): 'HIGH' | 'MEDIUM' | 'LOW' | 'UNKNOWN' {
  const {
    evidenceCount,
    allEvidenceValid,
    hasDuplicates,
    overallAiAssessment,
    maxFileSize,
    maxImageDimension,
    hasCameraExif,
    maxVisionConfidence,
    visionDetectionCount,
    contentConsistency,
    maxTamperedProb = null,
    maxAiGeneratedProb = null,
    hasEditingSoftwareExif = false,
    hasAiMetadata = false,
    missingCameraExif = false,
    hasLocalForensicAnomaly = false,
  } = params;

  if (evidenceCount === 0) return 'LOW';
  if (!allEvidenceValid) return 'LOW';
  if (hasDuplicates) return 'LOW';

  // Jika ditemukan metadata/jejak generator AI atau C2PA (AI_METADATA_DETECTED), langsung jatuhkan ke LOW
  if (hasAiMetadata) {
    return 'LOW';
  }

  // Suspected AI-generated evidence always degrades evidence quality to LOW
  if (
    overallAiAssessment === 'SUSPECTED_AI_GENERATED' ||
    overallAiAssessment === 'SUSPECTED_AI_AND_TAMPERED' ||
    overallAiAssessment === 'LIKELY_AI_GENERATED' ||
    overallAiAssessment === 'ERROR' ||
    overallAiAssessment === 'ANALYSIS_FAILED'
  ) {
    return 'LOW';
  }

  // Pengaman SUSPECTED_TAMPERED:
  // Jika tidak ada sinyal EXIF software editan, bukan duplikat, dan deteksi objek YOLO valid (visionDetectionCount > 0),
  // jangan langsung jatuhkan ke LOW — tetapkan MEDIUM agar foto lapangan bertekstur kasar tetap masuk REVIEW_REQUIRED secara proporsional.
  if (overallAiAssessment === 'SUSPECTED_TAMPERED' || overallAiAssessment === 'LIKELY_MANIPULATED') {
    if (!hasEditingSoftwareExif && !hasDuplicates && visionDetectionCount > 0) {
      return 'MEDIUM';
    }
    return 'LOW';
  }

  if (
    contentConsistency === 'CONTENT_MISMATCH' ||
    contentConsistency === 'INCONSISTENT' ||
    contentConsistency === 'OUT_OF_CONTEXT' ||
    contentConsistency === 'LOW_QUALITY'
  ) {
    return 'LOW';
  }

  // Tiny or severely degraded image files (< 8 KB and no confident vision detection)
  if (maxFileSize > 0 && maxFileSize < 8000 && (!maxVisionConfidence || maxVisionConfidence < DAMAGE_CLAIM_MIN_CONFIDENCE)) {
    return 'LOW';
  }

  const hasStrongVision =
    visionDetectionCount > 0 &&
    maxVisionConfidence !== null &&
    maxVisionConfidence >= DAMAGE_CLAIM_MIN_CONFIDENCE;

  // Aturan Ketat MISSING_CAMERA_EXIF:
  // Jika metadata kamera asli (EXIF) tidak ditemukan:
  // - disertai indikasi tampered >= 60% atau POTENTIALLY_EDITED/SUSPICIOUS -> LOW
  // - disertai confidence deteksi rendah (< 60%) atau konten belum CONSISTENT -> LOW
  // - jika deteksi kuat (>= 60%) dan konten CONSISTENT -> maksimal MEDIUM (tidak boleh HIGH)
  const isMissingExif = missingCameraExif || !hasCameraExif;
  const isTamperedNoExif =
    isMissingExif && maxTamperedProb !== null && maxTamperedProb >= 0.6;
  if (isMissingExif) {
    if (
      isTamperedNoExif ||
      overallAiAssessment === 'POTENTIALLY_EDITED' ||
      overallAiAssessment === 'SUSPICIOUS' ||
      !hasStrongVision ||
      contentConsistency !== 'CONSISTENT'
    ) {
      return 'LOW';
    }
    return 'MEDIUM';
  }

  if (
    hasLocalForensicAnomaly ||
    overallAiAssessment === 'POTENTIALLY_EDITED' ||
    overallAiAssessment === 'SUSPICIOUS'
  ) {
    return 'MEDIUM';
  }

  // Foto dengan metadata kamera asli + tampered_prob di zona kompresi ringan (0.50-0.77) dan ai_generated_prob rendah (<0.50)
  const isLightCompressionAuthentic =
    overallAiAssessment === 'NEEDS_MANUAL_REVIEW' &&
    (maxAiGeneratedProb === null || maxAiGeneratedProb < 0.5) &&
    maxTamperedProb !== null &&
    maxTamperedProb < 0.78;

  const isAuthentic =
    overallAiAssessment === 'LIKELY_AUTHENTIC' ||
    overallAiAssessment === 'LIKELY_CAMERA_CAPTURED' ||
    overallAiAssessment === 'LIKELY_ORIGINAL' ||
    isLightCompressionAuthentic;

  const hasGoodResolution = maxImageDimension >= 600 || maxFileSize >= 45000;

  // HIGH: Hanya untuk foto yang memiliki metadata kamera asli (hasCameraExif) + lolos LIKELY_AUTHENTIC + deteksi YOLO >= 0.60
  if (isAuthentic && hasCameraExif && hasStrongVision) {
    return 'HIGH';
  }

  // HIGH: Bahkan jika NEEDS_MANUAL_REVIEW (0.78-0.84), bila memiliki EXIF kamera asli + deteksi YOLO meyakinkan (>= 0.68)
  if (
    overallAiAssessment === 'NEEDS_MANUAL_REVIEW' &&
    hasCameraExif &&
    visionDetectionCount > 0 &&
    maxVisionConfidence !== null &&
    maxVisionConfidence >= 0.68 &&
    hasGoodResolution
  ) {
    return 'HIGH';
  }

  return 'MEDIUM';
}

export const runVerificationPipeline = async (reportId: string) => {
  const report = await prisma.report.findUnique({
    where: { id: reportId },
    include: {
      evidence: { include: { visionDetections: true } },
      reportCategory: true,
      reportSubcategory: true,
    },
  });

  if (!report) throw new Error('Report not found');

  const reportVerification = await prisma.reportVerification.upsert({
    where: { reportId: report.id },
    create: { reportId: report.id },
    update: {},
  });

  let allEvidenceValid = report.evidence.length > 0;
  let hasDuplicates = false;
  let exactOrNearDuplicateStatus = 'NO_MATCH';
  let maxFileSize = 0;
  let maxImageDimension = 0;
  let hasCameraExif = false;
  let hasEditingSoftwareExif = false;
  let hasAiMetadata = false;
  let missingCameraExif = false;
  let hasLocalForensicAnomaly = false;
  let localForensicSummary: string | null = null;
  const activeLocalForensicSignals = new Set<string>();
  let maxTamperedProb: number | null = null;
  let maxAiGeneratedProb: number | null = null;
  let exifGpsDistanceKm: number | null = null;

  const aiAssessments: string[] = [];
  // Filter deteksi YOLO: klaim kerusakan otomatis memerlukan confidence >= 0.60
  const rawVisionDetections = report.evidence
    .flatMap((ev) => ev.visionDetections || [])
    .filter((d) => typeof d.confidence === 'number' && d.confidence >= 0.35);
  const allVisionDetections = rawVisionDetections.filter(
    (d) => d.confidence >= DAMAGE_CLAIM_MIN_CONFIDENCE
  );
  const maxVisionConfidence =
    rawVisionDetections.length > 0
      ? Math.max(...rawVisionDetections.map((d) => d.confidence))
      : null;

  // 1. Evidence Validation
  for (const evidence of report.evidence) {
    const result = await processEvidenceFile(evidence.fileUrl);
    if (result.fileSize && result.fileSize > maxFileSize) {
      maxFileSize = result.fileSize;
    }

    let dupStatus = 'NO_MATCH';
    if (result.fileHash) {
      const exactExisting = await prisma.evidenceVerification.findFirst({
        where: {
          fileHash: result.fileHash,
          evidence: { reportId: { not: report.id } },
        },
      });

      if (exactExisting) {
        dupStatus = 'EXACT_DUPLICATE';
        hasDuplicates = true;
        exactOrNearDuplicateStatus = 'EXACT_DUPLICATE';
      } else if (result.perceptualHash) {
        const existingEvidence = await prisma.evidenceVerification.findMany({
          where: {
            evidence: { reportId: { not: report.id } },
            perceptualHash: { not: null },
          },
        });

        for (const existing of existingEvidence) {
          if (existing.perceptualHash && existing.perceptualHash.length === result.perceptualHash.length) {
            const dist = hammingDistance(existing.perceptualHash, result.perceptualHash);
            if (dist <= 6) {
              dupStatus = 'NEAR_DUPLICATE';
              hasDuplicates = true;
              if (exactOrNearDuplicateStatus !== 'EXACT_DUPLICATE') {
                exactOrNearDuplicateStatus = 'NEAR_DUPLICATE';
              }
              break;
            }
          }
        }
      }
    }

    let aiImageResult: AiDetectionResult;
    if (result.fileHash && result.status === 'VALID' && result.fullPath) {
      aiImageResult = await runAiImageDetection(result.fullPath, result.fileHash);
    } else {
      aiImageResult = {
        assessment: 'ANALYSIS_FAILED',
        imageAnalysisLabel: 'Analysis Unavailable',
        imageAnalysisSublabel: 'ANALYSIS_FAILED',
        imageAnalysisReason: result.error || 'File bukti tidak valid atau gagal dibaca saat proses verifikasi.',
        dominantSignal: 'UNKNOWN',
        indicatorMode: 'NONE',
        anomalyRegions: [],
        confidence: null,
        model: 'unknown',
        modelVersion: null,
        signals: [],
        limitations: [result.error || 'File processing failed prior to AI detection'],
        imageHash: result.fileHash || '',
        analysisStatus: 'FAILED',
        analyzedAt: new Date().toISOString(),
      };
    }

    aiAssessments.push(aiImageResult.assessment as string);

    if (isLocalForensicTriggered(aiImageResult.localForensics, aiImageResult.signals, aiImageResult.tamperedProb)) {
      hasLocalForensicAnomaly = true;
      for (const sig of getActiveLocalForensicSignals(aiImageResult.localForensics, aiImageResult.tamperedProb)) {
        activeLocalForensicSignals.add(sig);
      }
      if (!localForensicSummary && aiImageResult.localForensics?.summary_reasons?.length) {
        localForensicSummary = aiImageResult.localForensics.summary_reasons.join(' ');
      }
    }

    if (
      typeof aiImageResult.tamperedProb === 'number' &&
      (maxTamperedProb === null || aiImageResult.tamperedProb > maxTamperedProb)
    ) {
      maxTamperedProb = aiImageResult.tamperedProb;
    }
    if (
      typeof aiImageResult.aiGeneratedProb === 'number' &&
      (maxAiGeneratedProb === null || aiImageResult.aiGeneratedProb > maxAiGeneratedProb)
    ) {
      maxAiGeneratedProb = aiImageResult.aiGeneratedProb;
    }

    if (aiImageResult.signals?.includes('CAMERA_EXIF_PRESENT')) {
      hasCameraExif = true;
    }
    if (
      aiImageResult.signals?.includes('MISSING_CAMERA_EXIF') ||
      aiImageResult.signals?.includes('MISSING_CAMERA_EXIF_DATA')
    ) {
      missingCameraExif = true;
    }
    if (aiImageResult.signals?.includes('IMAGE_EDITING_SOFTWARE_DETECTED')) {
      hasEditingSoftwareExif = true;
    }
    if (
      aiImageResult.signals?.includes('AI_METADATA_DETECTED') ||
      aiImageResult.signals?.includes('AI_GENERATION_SOFTWARE_DETECTED')
    ) {
      hasAiMetadata = true;
    }
    if (aiImageResult.metadata) {
      const dim = Math.max(
        aiImageResult.metadata.imageWidth || 0,
        aiImageResult.metadata.imageHeight || 0
      );
      if (dim > maxImageDimension) maxImageDimension = dim;

      if (
        aiImageResult.metadata.gpsLatitude !== null &&
        aiImageResult.metadata.gpsLongitude !== null
      ) {
        exifGpsDistanceKm = getDistanceKm(
          report.latitude,
          report.longitude,
          aiImageResult.metadata.gpsLatitude,
          aiImageResult.metadata.gpsLongitude
        );
      }
    }

    const evLocConsistency =
      exifGpsDistanceKm !== null
        ? exifGpsDistanceKm <= 2.5
          ? 'CONSISTENT'
          : 'LOCATION_MISMATCH'
        : 'CONSISTENT';

    const authenticityDetailsJson = JSON.stringify({
      status: aiImageResult.assessment,
      imageAnalysisLabel: aiImageResult.imageAnalysisLabel,
      imageAnalysisSublabel: aiImageResult.imageAnalysisSublabel,
      imageAnalysisReason: aiImageResult.imageAnalysisReason,
      dominantSignal: aiImageResult.dominantSignal,
      indicatorMode: aiImageResult.indicatorMode,
      anomalyRegions: aiImageResult.anomalyRegions ?? [],
      localForensics: aiImageResult.localForensics ?? null,
      aiGeneratedProb: aiImageResult.aiGeneratedProb ?? null,
      tamperedProb: aiImageResult.tamperedProb ?? null,
      models: aiImageResult.models ?? null,
      signals: aiImageResult.signals ?? [],
    });

    await prisma.evidenceVerification.upsert({
      where: { evidenceId: evidence.id },
      create: {
        evidenceId: evidence.id,
        fileHash: result.fileHash,
        perceptualHash: result.perceptualHash,
        mimeType: result.mimeType,
        metadataStatus: hasCameraExif ? 'EXIF_PRESENT' : 'MISSING_EXIF',
        locationConsistency: evLocConsistency,
        contentConsistency: authenticityDetailsJson,
        integrityStatus: result.status,
        duplicateStatus: dupStatus,
        aiGenerationAssessment: aiImageResult.assessment,
        detectorName: aiImageResult.model,
        detectorVersion: aiImageResult.modelVersion,
        detectorConfidence: aiImageResult.confidence,
      },
      update: {
        fileHash: result.fileHash,
        perceptualHash: result.perceptualHash,
        mimeType: result.mimeType,
        metadataStatus: hasCameraExif ? 'EXIF_PRESENT' : 'MISSING_EXIF',
        locationConsistency: evLocConsistency,
        contentConsistency: authenticityDetailsJson,
        integrityStatus: result.status,
        duplicateStatus: dupStatus,
        aiGenerationAssessment: aiImageResult.assessment,
        detectorName: aiImageResult.model,
        detectorVersion: aiImageResult.modelVersion,
        detectorConfidence: aiImageResult.confidence,
      },
    });

    if (result.status !== 'VALID') {
      allEvidenceValid = false;
    }
  }

  // 2. Location Consistency & Content Consistency
  let locationConsistency = 'UNDETERMINED';
  if (exifGpsDistanceKm !== null) {
    locationConsistency = exifGpsDistanceKm <= 2.5 ? 'CONSISTENT' : 'LOCATION_MISMATCH';
  } else if (
    typeof report.latitude === 'number' &&
    typeof report.longitude === 'number' &&
    !isNaN(report.latitude) &&
    !isNaN(report.longitude)
  ) {
    // Validasi rentang koordinat Indonesia (-11 s/d 6 LU, 95 s/d 141 BT)
    const inIndonesiaBounds =
      report.latitude >= -11.5 &&
      report.latitude <= 6.5 &&
      report.longitude >= 94.5 &&
      report.longitude <= 141.5;
    locationConsistency = inIndonesiaBounds ? 'CONSISTENT' : 'LOCATION_MISMATCH';
  }

  const overallAiAssessment = pickOverallAiAssessment(aiAssessments);
  const effectiveCategory = report.category || report.reportCategory?.code || '';

  // Evaluasi kualitas teks, konsistensi semantik, dan gate penahanan/penolakan
  const gateDecision = evaluateVerificationGate({
    description: report.description,
    category: effectiveCategory,
    subcategory: report.subcategory || report.reportSubcategory?.code || null,
    locationConsistency,
    overallAiAssessment,
    hasAiMetadata,
    hasCameraExif,
    missingCameraExif: missingCameraExif || !hasCameraExif,
    tamperedProb: maxTamperedProb,
    hasLocalForensicAnomaly,
    localForensicSignals: Array.from(activeLocalForensicSignals),
    localForensicSummary,
    maxVisionConfidence,
    confirmedDamageCount: allVisionDetections.length,
    visualContext: null as VisualContextInput | null,
    hasDuplicates,
    allEvidenceValid,
    evidenceCount: report.evidence.length,
  });

  const contentConsistency = gateDecision.contentConsistency;
  const timeConsistency = hasCameraExif ? 'TIME_CONSISTENT' : 'UNKNOWN';

  // 3. Final Evidence Quality, Verification Score & Status
  const evidenceQuality = evaluateEvidenceQuality({
    evidenceCount: report.evidence.length,
    allEvidenceValid,
    hasDuplicates,
    overallAiAssessment,
    maxFileSize,
    maxImageDimension,
    hasCameraExif,
    maxVisionConfidence,
    visionDetectionCount: allVisionDetections.length,
    contentConsistency,
    maxTamperedProb,
    maxAiGeneratedProb,
    hasEditingSoftwareExif,
    hasAiMetadata,
    missingCameraExif: missingCameraExif || !hasCameraExif,
    hasLocalForensicAnomaly,
  });

  // Catatan: biarkan report.status tetap CREATED di tahap pra-worker agar ai-worker tetap menjalankan YOLO & COCO negative-context filter;
  // gate penolakan/penahanan final pada report.status & routing akan ditegakkan di submitAIResult.
  let finalStatus: string = gateDecision.targetVerificationStatus;
  if (report.evidence.length === 0 || !allEvidenceValid) {
    finalStatus = 'INSUFFICIENT_EVIDENCE';
  } else if (
    gateDecision.gateAction === 'ALLOW' &&
    !hasAiMetadata &&
    !missingCameraExif &&
    hasCameraExif &&
    evidenceQuality === 'HIGH' &&
    overallAiAssessment === 'LIKELY_AUTHENTIC' &&
    locationConsistency === 'CONSISTENT' &&
    contentConsistency === 'CONSISTENT' &&
    !hasDuplicates
  ) {
    finalStatus = 'AI_SCREENED';
  } else if (gateDecision.gateAction === 'AUTO_REJECT' && report.status !== 'CREATED') {
    finalStatus = 'REJECTED';
  } else {
    finalStatus = 'REVIEW_REQUIRED';
  }

  let verificationScore = 50;
  if (evidenceQuality === 'HIGH') verificationScore += 25;
  else if (evidenceQuality === 'LOW') verificationScore -= 25;
  if (overallAiAssessment === 'LIKELY_AUTHENTIC') verificationScore += 15;
  else if (overallAiAssessment.startsWith('SUSPECTED_')) verificationScore -= 30;
  else if (overallAiAssessment === 'POTENTIALLY_EDITED' || overallAiAssessment === 'SUSPICIOUS') verificationScore -= 15;
  if (locationConsistency === 'CONSISTENT') verificationScore += 5;
  else if (locationConsistency === 'LOCATION_MISMATCH') verificationScore -= 20;
  if (contentConsistency === 'CONSISTENT') verificationScore += 5;
  else if (
    contentConsistency === 'CONTENT_MISMATCH' ||
    contentConsistency === 'INCONSISTENT' ||
    contentConsistency === 'OUT_OF_CONTEXT' ||
    contentConsistency === 'LOW_QUALITY'
  ) {
    verificationScore -= 25;
  }
  if (hasDuplicates) verificationScore -= 20;
  verificationScore = Math.max(0, Math.min(100, verificationScore));

  // Update ReportVerification
  await prisma.reportVerification.update({
    where: { id: reportVerification.id },
    data: {
      evidenceQuality,
      locationConsistency,
      contentConsistency,
      timeConsistency,
      duplicateStatus: hasDuplicates ? exactOrNearDuplicateStatus : 'NO_MATCH',
      aiGenerationAssessment: overallAiAssessment,
    },
  });

  // Update Report Verification Metadata (preserve report.status === 'CREATED' so AI Worker runs full visual pipeline)
  await prisma.report.update({
    where: { id: report.id },
    data: {
      verificationStatus: finalStatus,
      verificationScore,
      isDuplicate: hasDuplicates,
    },
  });

  return { success: true, finalStatus, evidenceQuality, overallAiAssessment, contentConsistency, gateAction: gateDecision.gateAction };
};
