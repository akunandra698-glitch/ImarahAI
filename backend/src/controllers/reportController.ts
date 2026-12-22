import { Request, Response } from 'express';
import prisma from '../utils/prisma';

import { reverseGeocode } from '../utils/geocoder';
import { runVerificationPipeline, evaluateEvidenceQuality, pickOverallAiAssessment } from '../services/verificationEngine';
import {
  mapAuthenticityToAssessment,
  formatImageAnalysisSummary,
  runAiImageDetection,
  getActiveLocalForensicSignals,
  isLocalForensicTriggered,
  TAMPER_NO_EXIF_REVIEW_THRESHOLD,
} from '../services/aiImageDetector';
import {
  DAMAGE_CLAIM_MIN_CONFIDENCE,
  evaluateTextQuality,
  evaluateVerificationGate,
  isSingleBirdSidewalkFalsePositiveOoc,
  resolveAdvisoryRoutingAgency,
  type VisualContextInput,
} from '../services/contentValidation';
import path from 'path';
import fs from 'fs';

const formatErrorDetails = (error: unknown): string => {
  if (error instanceof Error) return error.message;
  return String(error);
};

export const createReport = async (req: Request, res: Response): Promise<any> => {
  const files = (req.files as Express.Multer.File[]) || [];
  const cleanupTempFiles = () => {
    for (const f of files) {
      if (f?.path && fs.existsSync(f.path)) {
        try {
          fs.unlinkSync(f.path);
        } catch {
          // ignore unlink errors
        }
      }
    }
  };

  try {
    const { description, latitude, longitude, address, citizenName, citizenPhone, category, subcategory } = req.body;

    if (!description || typeof description !== 'string' || !latitude || !longitude) {
      cleanupTempFiles();
      return res.status(400).json({ message: 'Deskripsi, titik koordinat latitude, dan longitude wajib diisi.' });
    }

    const cleanDescription = description.trim();
    if (cleanDescription.length < 5 || cleanDescription.length > 2000) {
      cleanupTempFiles();
      return res.status(400).json({
        message: 'Deskripsi laporan harus berisi antara 5 hingga 2000 karakter.',
        code: 'INVALID_DESCRIPTION_LENGTH',
      });
    }

    const latNum = parseFloat(latitude);
    const lonNum = parseFloat(longitude);

    if (isNaN(latNum) || isNaN(lonNum) || latNum < -90 || latNum > 90 || lonNum < -180 || lonNum > 180) {
      cleanupTempFiles();
      return res.status(400).json({ message: 'Koordinat latitude (-90..90) dan longitude (-180..180) tidak valid.' });
    }

    // Defense-in-depth check: enforce 5 MB max for image/* and 10 MB max for video/*
    const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
    const oversizedImg = files.find((f) => f.mimetype?.startsWith('image/') && f.size > MAX_IMAGE_BYTES);
    if (oversizedImg) {
      cleanupTempFiles();
      return res.status(413).json({
        message: 'Ukuran file foto maksimal 5 MB.',
        code: 'IMAGE_TOO_LARGE',
      });
    }

    // Anti-spam burst deduplication: block identical description at the same coordinate within a 2-minute window
    const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);
    const recentDuplicate = await prisma.report.findFirst({
      where: {
        description: cleanDescription,
        createdAt: { gte: twoMinutesAgo },
        latitude: { gte: latNum - 0.001, lte: latNum + 0.001 },
        longitude: { gte: lonNum - 0.001, lte: lonNum + 0.001 },
      },
      select: { id: true, trackingCode: true },
    });

    if (recentDuplicate) {
      cleanupTempFiles();
      return res.status(429).json({
        message: `Laporan serupa di lokasi yang sama baru saja dikirim (Kode: ${recentDuplicate.trackingCode}). Mohon tunggu 2 menit untuk mencegah pengiriman ganda.`,
        code: 'DUPLICATE_SPAM_COOLDOWN',
        trackingCode: recentDuplicate.trackingCode,
      });
    }

    const safeAddress = typeof address === 'string' ? address.trim().slice(0, 500) : '';
    const safeCitizenName = typeof citizenName === 'string' ? citizenName.trim().slice(0, 120) : undefined;
    const safeCitizenPhone = typeof citizenPhone === 'string' ? citizenPhone.trim().slice(0, 30) : undefined;
    const safeCategory = typeof category === 'string' ? category.trim().slice(0, 64) : undefined;
    const safeSubcategory = typeof subcategory === 'string' ? subcategory.trim().slice(0, 64) : undefined;

    let finalAddress = safeAddress;
    if (!finalAddress) {
      finalAddress = (await reverseGeocode(latNum, lonNum)) || 'Lokasi tidak diketahui';
    }

    const trackingCode = `MJ-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;

    // Safely verify category & subcategory records exist before connecting relations (prevents P2025 crash on fallback codes)
    let categoryConnect: { connect: { code: string } } | undefined = undefined;
    let subcategoryConnect: { connect: { code: string } } | undefined = undefined;

    if (safeCategory) {
      const existingCat = await prisma.reportCategory
        .findUnique({ where: { code: safeCategory }, select: { code: true } })
        .catch(() => null);
      if (existingCat) {
        categoryConnect = { connect: { code: existingCat.code } };
      }
    }

    if (safeSubcategory) {
      const existingSub = await prisma.reportSubcategory
        .findUnique({ where: { code: safeSubcategory }, select: { code: true } })
        .catch(() => null);
      if (existingSub) {
        subcategoryConnect = { connect: { code: existingSub.code } };
      }
    }

    const report = await prisma.report.create({
      data: {
        trackingCode,
        description: cleanDescription,
        latitude: latNum,
        longitude: lonNum,
        address: finalAddress,
        citizenName: safeCitizenName,
        citizenPhone: safeCitizenPhone,
        category: safeCategory,
        subcategory: safeSubcategory,
        reportCategory: categoryConnect,
        reportSubcategory: subcategoryConnect,
        evidence: {
          create: files.map((f) => ({
            fileUrl: f.path,
            fileType: f.mimetype,
          })),
        },
      },
      include: { evidence: true },
    });

    // Run verification asynchronously in the background without blocking the HTTP response
    setImmediate(() => {
      runVerificationPipeline(report.id).catch((err) =>
        console.error(`[VerificationEngine] Background pipeline failed for report ${report.id}:`, err)
      );
    });

    // Create Notification (non-fatal if notification table is busy)
    await prisma.notification
      .create({
        data: {
          title: 'Laporan Baru Masuk',
          message: `Laporan baru (${trackingCode}) dari ${citizenName || 'Warga'} terkait kategori ${category || 'Lainnya'}.`,
          type: 'INFO',
          link: `/dashboard/report/${report.id}`,
        },
      })
      .catch((notifErr) => {
        console.warn('[createReport] Non-fatal notification creation warning:', notifErr?.message || notifErr);
      });

    res.status(201).json({ message: 'Laporan berhasil dikirim dan dijadwalkan untuk analisis AI.', trackingCode, report });
  } catch (error) {
    console.error('[createReport] Error:', error);
    res.status(500).json({
      message: 'Gagal menyimpan laporan di server. Silakan coba beberapa saat lagi.',
      details: formatErrorDetails(error),
    });
  }
};

export const getReportStatus = async (req: Request, res: Response): Promise<any> => {
  try {
    const trackingCode = req.params.trackingCode as string;
    const report = await prisma.report.findUnique({
      where: { trackingCode },
      include: { evidence: true }
    });

    if (!report) return res.status(404).json({ message: 'Report not found' });

    const publicReport = {
      trackingCode: report.trackingCode,
      status: report.status,
      createdAt: report.createdAt,
      latitude: report.latitude,
      longitude: report.longitude,
      description: report.description
    };

    res.json({ report: publicReport });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error });
  }
};

// --- GOVERNMENT ROUTES ---

export const getAllReports = async (req: Request, res: Response): Promise<any> => {
  try {
    const reports = await prisma.report.findMany({
      orderBy: { createdAt: 'desc' }
    });
    res.json({ reports });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error });
  }
};

export const getReportById = async (req: Request, res: Response): Promise<any> => {
  try {
    const id = req.params.id as string;
    const user = (req as any).user;

    const report = await prisma.report.findUnique({
      where: { id },
      include: {
        evidence: { include: { verification: true, visionDetections: true } },
        incident: true,
        verification: true
      }
    });

    if (!report) return res.status(404).json({ message: 'Report not found' });

    // Enforce Jurisdiction (IDOR Fix)
    if (user.role === 'GOV_AGENCY' && report.incident?.assignedAgencyId) {
      if (report.incident.assignedAgencyId !== user.agencyId) {
        return res.status(403).json({ message: 'Forbidden: Outside jurisdiction' });
      }
    }

    // Filter deteksi YOLO pada getReportById: pisahkan deteksi terkonfirmasi (>= 0.60) dan kandidat lemah (0.35 - 0.59)
    let confirmedDetectionCount = 0;
    let maxVisionConf: number | null = null;
    const weakDetectionsFound: any[] = [];

    for (const ev of report.evidence || []) {
      if (Array.isArray(ev.visionDetections)) {
        const usable = ev.visionDetections.filter(
          (d: any) => typeof d.confidence === 'number' && d.confidence >= 0.35
        );
        for (const d of usable) {
          if (maxVisionConf === null || d.confidence > maxVisionConf) {
            maxVisionConf = d.confidence;
          }
          if (d.confidence < DAMAGE_CLAIM_MIN_CONFIDENCE) {
            weakDetectionsFound.push({
              class: d.class,
              confidence: d.confidence,
              model: d.model,
            });
          }
        }
        ev.visionDetections = usable.filter(
          (d: any) => d.confidence >= DAMAGE_CLAIM_MIN_CONFIDENCE
        );
        confirmedDetectionCount += ev.visionDetections.length;
      }
    }

    // Parse serialized authenticity breakdown from EvidenceVerification.contentConsistency, or enrich on-demand if missing
    let authenticityDetails: any = null;
    let storedVisualContext: VisualContextInput | null = null;
    let storedWeakDetections: any[] = [];
    const collectedSignals: string[] = [];
    let maxTamperedProb: number | null = null;
    let maxAiGeneratedProb: number | null = null;
    let hasLocalForensicAnomaly = false;
    let localForensicSummary: string | null = null;
    const activeLocalForensicSignals = new Set<string>();
    const realignedAssessments: string[] = [];

    for (const ev of report.evidence || []) {
      let parsed: any = null;
      const rawDetails = ev.verification?.contentConsistency;
      if (rawDetails && rawDetails.trim().startsWith('{')) {
        try {
          parsed = JSON.parse(rawDetails);
        } catch {
          parsed = null;
        }
      }

      if (
        ev.verification &&
        (!parsed || parsed.aiGeneratedProb === undefined || !parsed.imageAnalysisLabel) &&
        ev.fileUrl &&
        !ev.fileUrl.startsWith('http')
      ) {
        try {
          const backendRoot = path.resolve(__dirname, '../..');
          const cleanRel = ev.fileUrl.replace(/^[\/\\]+/, '');
          const diskPath = path.resolve(backendRoot, cleanRel);
          if (fs.existsSync(diskPath)) {
            const liveAuth = await Promise.race([
              runAiImageDetection(diskPath, ev.verification?.fileHash || ''),
              new Promise<null>((resolve) => setTimeout(() => resolve(null), 12000)),
            ]);
            if (liveAuth) {
              parsed = {
                status: liveAuth.assessment,
                imageAnalysisLabel: liveAuth.imageAnalysisLabel,
                imageAnalysisSublabel: liveAuth.imageAnalysisSublabel,
                imageAnalysisReason: liveAuth.imageAnalysisReason,
                dominantSignal: liveAuth.dominantSignal,
                indicatorMode: liveAuth.indicatorMode,
                anomalyRegions: liveAuth.anomalyRegions ?? [],
                localForensics: liveAuth.localForensics ?? null,
                aiGeneratedProb: liveAuth.aiGeneratedProb ?? null,
                tamperedProb: liveAuth.tamperedProb ?? null,
                models: liveAuth.models ?? null,
                signals: liveAuth.signals ?? [],
              };

              const jsonStr = JSON.stringify(parsed);
              await prisma.evidenceVerification.update({
                where: { id: ev.verification.id },
                data: {
                  contentConsistency: jsonStr,
                  aiGenerationAssessment: liveAuth.assessment,
                  detectorName: liveAuth.model,
                  detectorVersion: liveAuth.modelVersion,
                  detectorConfidence: liveAuth.confidence,
                },
              });
              ev.verification.contentConsistency = jsonStr;
              ev.verification.aiGenerationAssessment = liveAuth.assessment;
              ev.verification.detectorName = liveAuth.model;
              ev.verification.detectorVersion = liveAuth.modelVersion;
              ev.verification.detectorConfidence = liveAuth.confidence;

              if (
                report.verification &&
                (!report.verification.aiGenerationAssessment ||
                  report.verification.aiGenerationAssessment === 'INCONCLUSIVE' ||
                  report.verification.aiGenerationAssessment === 'UNDETERMINED')
              ) {
                await prisma.reportVerification.update({
                  where: { id: report.verification.id },
                  data: { aiGenerationAssessment: liveAuth.assessment },
                });
                report.verification.aiGenerationAssessment = liveAuth.assessment;
              }
            }
          }
        } catch (enrichErr) {
          console.warn('[getReportById] On-demand authenticity enrichment skipped:', enrichErr);
        }
      }

      if (ev.verification?.metadataStatus === 'EXIF_PRESENT') {
        collectedSignals.push('CAMERA_EXIF_PRESENT');
      } else if (ev.verification?.metadataStatus === 'MISSING_EXIF') {
        collectedSignals.push('MISSING_CAMERA_EXIF');
      }

      if (parsed && typeof parsed === 'object') {
        const evSignals: string[] = Array.isArray(parsed.signals) ? [...parsed.signals] : [];
        if (ev.verification?.metadataStatus === 'EXIF_PRESENT' && !evSignals.includes('CAMERA_EXIF_PRESENT')) {
          evSignals.push('CAMERA_EXIF_PRESENT');
        } else if (
          (ev.verification?.metadataStatus === 'MISSING_EXIF' ||
            (!evSignals.includes('CAMERA_EXIF_PRESENT') && ev.verification?.metadataStatus !== 'EXIF_PRESENT')) &&
          !evSignals.includes('MISSING_CAMERA_EXIF')
        ) {
          evSignals.push('MISSING_CAMERA_EXIF');
        }

        const evAiProb =
          typeof parsed.aiGeneratedProb === 'number'
            ? parsed.aiGeneratedProb
            : typeof parsed.ai_generated_prob === 'number'
              ? parsed.ai_generated_prob
              : null;
        const evTamperedProb =
          typeof parsed.tamperedProb === 'number'
            ? parsed.tamperedProb
            : typeof parsed.tampered_prob === 'number'
              ? parsed.tampered_prob
              : null;

        if (evTamperedProb !== null && (maxTamperedProb === null || evTamperedProb > maxTamperedProb)) {
          maxTamperedProb = evTamperedProb;
        }
        if (evAiProb !== null && (maxAiGeneratedProb === null || evAiProb > maxAiGeneratedProb)) {
          maxAiGeneratedProb = evAiProb;
        }

        const evLocalForensics = parsed.localForensics || parsed.local_forensics || null;
        const evActiveLocalSignals = getActiveLocalForensicSignals(evLocalForensics, evTamperedProb);
        const evHasLocalForensicTrigger = isLocalForensicTriggered(
          evLocalForensics,
          evSignals,
          evTamperedProb
        );
        if (evHasLocalForensicTrigger) {
          hasLocalForensicAnomaly = true;
          for (const sig of evActiveLocalSignals) {
            activeLocalForensicSignals.add(sig);
          }
          if (!localForensicSummary && Array.isArray(evLocalForensics?.summary_reasons) && evLocalForensics.summary_reasons.length > 0) {
            localForensicSummary = evLocalForensics.summary_reasons.join(' ');
          }
        }

        const evAnomalyRegions =
          Array.isArray(parsed.anomalyRegions) && parsed.anomalyRegions.length > 0
            ? parsed.anomalyRegions
            : Array.isArray(parsed.anomaly_regions) && parsed.anomaly_regions.length > 0
              ? parsed.anomaly_regions
              : [];

        const evHasExif =
          ev.verification?.metadataStatus === 'EXIF_PRESENT' ||
          evSignals.includes('CAMERA_EXIF_PRESENT');
        const evMissingExif = !evHasExif;

        let effectiveEvStatus =
          parsed.status ||
          ev.verification?.aiGenerationAssessment ||
          report.verification?.aiGenerationAssessment ||
          'UNDETERMINED';

        const needsLocalForensicRealign =
          evHasLocalForensicTrigger &&
          (effectiveEvStatus === 'LIKELY_AUTHENTIC' ||
            effectiveEvStatus === 'LIKELY_ORIGINAL' ||
            effectiveEvStatus === 'LIKELY_CAMERA_CAPTURED' ||
            effectiveEvStatus === 'UNDETERMINED');

        // Turunkan laporan lama yang sebelumnya ditandai NEEDS_MANUAL_REVIEW hanya oleh 1 sinyal forensik lokal
        // tanpa konfirmasi ganda ketika skor v4-casia-infra-ft-gpu masih rendah (< 45%)
        const needsUncorroboratedDowngrade =
          effectiveEvStatus === 'NEEDS_MANUAL_REVIEW' &&
          !evHasLocalForensicTrigger &&
          (evAiProb === null || evAiProb < 0.5) &&
          evTamperedProb !== null &&
          evTamperedProb < 0.45 &&
          !evSignals.includes('IMAGE_EDITING_SOFTWARE_DETECTED');

        if (needsLocalForensicRealign) {
          effectiveEvStatus = 'NEEDS_MANUAL_REVIEW';
          parsed.status = 'NEEDS_MANUAL_REVIEW';
          parsed.signals = Array.from(new Set(evSignals));
        } else if (needsUncorroboratedDowngrade) {
          effectiveEvStatus = 'LIKELY_AUTHENTIC';
          parsed.status = 'LIKELY_AUTHENTIC';
          parsed.signals = Array.from(new Set(evSignals));
        }

        const needsTamperedNoExifRealign =
          evMissingExif &&
          evTamperedProb !== null &&
          evTamperedProb >= TAMPER_NO_EXIF_REVIEW_THRESHOLD &&
          (effectiveEvStatus === 'LIKELY_AUTHENTIC' ||
            effectiveEvStatus === 'LIKELY_ORIGINAL' ||
            effectiveEvStatus === 'LIKELY_CAMERA_CAPTURED' ||
            effectiveEvStatus === 'NEEDS_MANUAL_REVIEW' ||
            effectiveEvStatus === 'SUSPICIOUS' ||
            effectiveEvStatus === 'UNDETERMINED');

        if (needsTamperedNoExifRealign) {
          effectiveEvStatus = 'POTENTIALLY_EDITED';
          parsed.status = 'POTENTIALLY_EDITED';
          parsed.signals = Array.from(new Set(evSignals));
        }

        const effectiveEvAnomalyRegions = needsUncorroboratedDowngrade ? [] : evAnomalyRegions;
        const effectiveEvLocalForensics =
          needsUncorroboratedDowngrade && evLocalForensics
            ? {
                ...evLocalForensics,
                triggered: false,
                suppressed_uncorroborated: true,
                triggered_signals: [],
                summary_reasons: [],
              }
            : evLocalForensics;

        if (
          !parsed.imageAnalysisLabel ||
          !parsed.imageAnalysisReason ||
          needsTamperedNoExifRealign ||
          needsLocalForensicRealign ||
          needsUncorroboratedDowngrade
        ) {
          const summary = formatImageAnalysisSummary({
            assessment: effectiveEvStatus,
            aiGeneratedProb: evAiProb,
            tamperedProb: evTamperedProb,
            models: parsed.models ?? null,
            anomalyRegions: effectiveEvAnomalyRegions,
            localForensics: effectiveEvLocalForensics,
            signals: Array.from(new Set(evSignals)),
          });
          parsed = {
            ...parsed,
            ...summary,
            status: effectiveEvStatus,
            anomalyRegions: effectiveEvAnomalyRegions,
            localForensics: effectiveEvLocalForensics,
            signals: Array.from(new Set(evSignals)),
          };
        } else {
          parsed.anomalyRegions = effectiveEvAnomalyRegions;
          parsed.localForensics = effectiveEvLocalForensics;
        }

        if ((needsTamperedNoExifRealign || needsLocalForensicRealign || needsUncorroboratedDowngrade) && ev.verification) {
          const realignedConf = needsTamperedNoExifRealign
            ? evTamperedProb
            : needsUncorroboratedDowngrade
              ? Number(Math.min(1 - (evAiProb ?? 0), 1 - (evTamperedProb ?? 0)).toFixed(4))
              : Math.max(evTamperedProb ?? 0, Number(evLocalForensics?.combined_score) || 0.6);
          ev.verification.aiGenerationAssessment = effectiveEvStatus;
          ev.verification.detectorConfidence = realignedConf;
          const updatedJson = JSON.stringify(parsed);
          ev.verification.contentConsistency = updatedJson;
          await prisma.evidenceVerification
            .update({
              where: { id: ev.verification.id },
              data: {
                aiGenerationAssessment: effectiveEvStatus,
                detectorConfidence: realignedConf,
                contentConsistency: updatedJson,
              },
            })
            .catch(() => { });
        }

        if (effectiveEvStatus) {
          realignedAssessments.push(effectiveEvStatus);
        }
        if (parsed.visualContext && !storedVisualContext) {
          storedVisualContext = parsed.visualContext;
        }
        if (Array.isArray(parsed.weakDetections) && parsed.weakDetections.length > 0) {
          storedWeakDetections.push(...parsed.weakDetections);
        }
        if (Array.isArray(parsed.signals)) {
          collectedSignals.push(...parsed.signals);
        }
        if (ev.verification) {
          (ev.verification as any).authenticityDetails = parsed;
        }
        if (!authenticityDetails) {
          authenticityDetails = parsed;
        }
      }
    }

    if (report.verification) {
      const hasCameraExif =
        collectedSignals.includes('CAMERA_EXIF_PRESENT') &&
        !collectedSignals.includes('MISSING_CAMERA_EXIF');
      const hasAiMetadata =
        collectedSignals.includes('AI_METADATA_DETECTED') ||
        collectedSignals.includes('AI_GENERATION_SOFTWARE_DETECTED');
      const hasEditingSoftwareExif = collectedSignals.includes('IMAGE_EDITING_SOFTWARE_DETECTED');
      const hasDuplicates =
        report.isDuplicate ||
        (report.verification.duplicateStatus !== null &&
          report.verification.duplicateStatus !== 'NO_MATCH');

      let effectiveOverallAi =
        realignedAssessments.length > 0
          ? pickOverallAiAssessment(realignedAssessments)
          : report.verification.aiGenerationAssessment || 'UNDETERMINED';

      if (
        !hasCameraExif &&
        maxTamperedProb !== null &&
        maxTamperedProb >= TAMPER_NO_EXIF_REVIEW_THRESHOLD &&
        (effectiveOverallAi === 'LIKELY_AUTHENTIC' ||
          effectiveOverallAi === 'LIKELY_ORIGINAL' ||
          effectiveOverallAi === 'LIKELY_CAMERA_CAPTURED' ||
          effectiveOverallAi === 'NEEDS_MANUAL_REVIEW' ||
          effectiveOverallAi === 'UNDETERMINED')
      ) {
        effectiveOverallAi = 'POTENTIALLY_EDITED';
      }

      const allWeak = storedWeakDetections.length > 0 ? storedWeakDetections : weakDetectionsFound;
      if (maxVisionConf === null && allWeak.length > 0) {
        maxVisionConf = Math.max(...allWeak.map((d: any) => Number(d.confidence) || 0));
      }

      const gate = evaluateVerificationGate({
        description: report.description,
        category: report.category || report.aiCategory || '',
        subcategory: report.subcategory || null,
        locationConsistency: report.verification.locationConsistency || 'CONSISTENT',
        overallAiAssessment: effectiveOverallAi,
        hasAiMetadata,
        hasCameraExif,
        missingCameraExif: !hasCameraExif,
        tamperedProb: maxTamperedProb,
        hasLocalForensicAnomaly,
        localForensicSignals: Array.from(activeLocalForensicSignals),
        localForensicSummary,
        maxVisionConfidence: maxVisionConf,
        confirmedDamageCount: confirmedDetectionCount,
        weakDetections: allWeak,
        visualContext: storedVisualContext,
        hasDuplicates,
        allEvidenceValid: (report.evidence || []).length > 0,
        evidenceCount: (report.evidence || []).length,
      });

      const recalcQuality = evaluateEvidenceQuality({
        evidenceCount: (report.evidence || []).length,
        allEvidenceValid: (report.evidence || []).length > 0,
        hasDuplicates,
        overallAiAssessment: effectiveOverallAi,
        maxFileSize: 50000,
        maxImageDimension: 800,
        hasCameraExif,
        maxVisionConfidence: maxVisionConf,
        visionDetectionCount: confirmedDetectionCount,
        contentConsistency: gate.contentConsistency,
        maxTamperedProb,
        maxAiGeneratedProb,
        hasEditingSoftwareExif,
        hasAiMetadata,
        missingCameraExif: !hasCameraExif,
        hasLocalForensicAnomaly,
      });

      const verifUpdates: Record<string, any> = {};
      if (report.verification.aiGenerationAssessment !== effectiveOverallAi) {
        report.verification.aiGenerationAssessment = effectiveOverallAi;
        verifUpdates.aiGenerationAssessment = effectiveOverallAi;
      }
      if (report.verification.contentConsistency !== gate.contentConsistency) {
        report.verification.contentConsistency = gate.contentConsistency;
        verifUpdates.contentConsistency = gate.contentConsistency;
      }
      if (report.verification.evidenceQuality !== recalcQuality) {
        report.verification.evidenceQuality = recalcQuality;
        verifUpdates.evidenceQuality = recalcQuality;
      }
      if (Object.keys(verifUpdates).length > 0) {
        await prisma.reportVerification
          .update({
            where: { id: report.verification.id },
            data: verifUpdates,
          })
          .catch(() => { });
      }

      // Sinkronkan laporan lama yang belum diverifikasi manusia apabila melanggar gate penahanan/penolakan
      if (!report.verifiedBy && report.status !== 'CREATED' && gate.gateAction !== 'ALLOW') {
        const reportUpdates: Record<string, any> = {};
        if (gate.gateAction === 'AUTO_REJECT' && report.status !== 'REJECTED') {
          report.status = 'REJECTED';
          report.verificationStatus = 'REJECTED';
          report.aiRiskLevel = 'UNDETERMINED';
          report.aiPriority = 'UNASSIGNED';
          report.aiRoutingRecommend = null;
          report.aiRecommendations = JSON.stringify([]);
          Object.assign(reportUpdates, {
            status: 'REJECTED',
            verificationStatus: 'REJECTED',
            aiRiskLevel: 'UNDETERMINED',
            aiPriority: 'UNASSIGNED',
            aiRoutingRecommend: null,
            aiRecommendations: JSON.stringify([]),
          });
        } else if (gate.gateAction === 'AUTO_HOLD') {
          const targetHoldRisk = gate.preserveDrainageRisk
            ? !report.aiRiskLevel ||
              report.aiRiskLevel === 'LOW' ||
              report.aiRiskLevel === 'UNDETERMINED'
              ? 'MEDIUM'
              : report.aiRiskLevel
            : report.aiRiskLevel === 'MEDIUM' ||
              report.aiRiskLevel === 'HIGH' ||
              report.aiRiskLevel === 'CRITICAL'
              ? 'LOW'
              : report.aiRiskLevel || 'LOW';

          const targetHoldRouting = gate.advisoryRoutingOnly
            ? report.aiRoutingRecommend ||
            gate.advisoryRoutingAgency ||
            resolveAdvisoryRoutingAgency(
              report.category || report.aiCategory,
              report.description,
              allWeak,
              report.aiRoutingRecommend
            )
            : null;

          if (
            report.status !== 'NEEDS_REVIEW' ||
            report.aiRiskLevel !== targetHoldRisk ||
            report.aiRoutingRecommend !== targetHoldRouting
          ) {
            report.status = 'NEEDS_REVIEW';
            report.verificationStatus = 'REVIEW_REQUIRED';
            report.aiRiskLevel = targetHoldRisk;
            report.aiPriority = 'UNASSIGNED';
            report.aiRoutingRecommend = targetHoldRouting;
            report.aiRecommendations = JSON.stringify([]);
            Object.assign(reportUpdates, {
              status: 'NEEDS_REVIEW',
              verificationStatus: 'REVIEW_REQUIRED',
              aiRiskLevel: targetHoldRisk,
              aiPriority: 'UNASSIGNED',
              aiRoutingRecommend: targetHoldRouting,
              aiRecommendations: JSON.stringify([]),
            });
          }
        }
        if (Object.keys(reportUpdates).length > 0) {
          await prisma.report.update({ where: { id: report.id }, data: reportUpdates }).catch(() => { });
        }
      }

      (report.verification as any).gateSummary = {
        gateAction: gate.gateAction,
        gateReasons: gate.gateReasons,
        textQuality: gate.textQuality,
        visualContext: storedVisualContext,
        weakDetections: allWeak,
        consistentWeakDetections: gate.consistentWeakDetections,
        weakEvidenceSummary: gate.weakEvidenceSummary,
        modelsEvaluated: Array.isArray((storedVisualContext as any)?.models_evaluated)
          ? (storedVisualContext as any).models_evaluated
          : [],
        blockAutoRouting: gate.blockAutoRouting,
        advisoryRoutingOnly: gate.advisoryRoutingOnly,
        advisoryRoutingAgency:
          gate.advisoryRoutingAgency ||
          (gate.advisoryRoutingOnly ? report.aiRoutingRecommend || null : null),
        advisoryRecommendations: gate.advisoryRecommendations,
        activeLocalForensicSignals: gate.activeLocalForensicSignals,
        blockMediumHighRisk: gate.blockMediumHighRisk,
        preserveDrainageRisk: gate.preserveDrainageRisk,
        suppressedFalsePositiveOoc: gate.suppressedFalsePositiveOoc,
      };
    }

    if (report.verification && authenticityDetails) {
      (report.verification as any).authenticityDetails = authenticityDetails;
    }

    res.json({ report });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error });
  }
};

export const updateReportStatus = async (req: Request, res: Response): Promise<any> => {
  try {
    const id = req.params.id as string;
    const { status, assignee, note } = req.body;
    const user = (req as any).user;

    const existingReport = await prisma.report.findUnique({
      where: { id },
      include: { incident: true }
    });

    if (!existingReport) return res.status(404).json({ message: 'Report not found' });

    // Enforce Jurisdiction (IDOR Fix)
    if (user.role === 'GOV_AGENCY') {
      if (!existingReport.incidentId) {
        return res.status(403).json({
          message: 'Forbidden: Laporan belum tercluster dan belum ditugaskan ke agensi mana pun. Silakan hubungi Admin pusat atau tunggu proses clustering.'
        });
      }
      if (existingReport.incident?.assignedAgencyId !== user.agencyId) {
        return res.status(403).json({ message: 'Forbidden: Outside jurisdiction' });
      }
    }

    // Update payload based on provided fields
    const updateData: any = { status };
    if (assignee !== undefined) updateData.assignee = assignee;
    if (note !== undefined) updateData.internalNote = note;

    const report = await prisma.report.update({
      where: { id },
      data: updateData
    });
    res.json({ message: 'Status updated', report });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error });
  }
};

export const deleteReport = async (req: Request, res: Response): Promise<any> => {
  try {
    const id = (req.params.id as string || '').trim();
    const user = (req as any).user;

    if (!id || !/^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
      return res.status(400).json({ message: 'Parameter ID laporan tidak valid.' });
    }

    const existingReport = await prisma.report.findUnique({
      where: { id },
      include: { evidence: true, incident: true },
    });

    if (!existingReport) {
      return res.status(404).json({ message: 'Laporan tidak ditemukan' });
    }

    if (user?.role === 'GOV_AGENCY' && existingReport.incident?.assignedAgencyId) {
      if (existingReport.incident.assignedAgencyId !== user.agencyId) {
        return res.status(403).json({ message: 'Forbidden: Outside jurisdiction' });
      }
    }

    // 1. Delete physical evidence files on disk if present (restricted strictly to backend/uploads directory)
    const backendRoot = path.resolve(__dirname, '../..');
    const uploadsDir = path.resolve(backendRoot, 'uploads');
    for (const ev of existingReport.evidence || []) {
      if (ev.fileUrl && !ev.fileUrl.startsWith('http')) {
        try {
          const cleanRel = ev.fileUrl.replace(/^[\/\\]+/, '');
          const diskPath = path.resolve(backendRoot, cleanRel);
          if (diskPath.startsWith(uploadsDir + path.sep) && fs.existsSync(diskPath)) {
            fs.unlinkSync(diskPath);
          }
        } catch (fileErr) {
          console.warn(`[deleteReport] Failed to unlink evidence file ${ev.fileUrl}:`, fileErr);
        }
      }
    }

    // 2. Delete report and update/cleanup parent Incident inside transaction
    const parentIncidentId = existingReport.incidentId;
    const deletedEvidenceCount = existingReport.evidence?.length || 0;

    await prisma.$transaction(async (tx) => {
      await tx.report.delete({
        where: { id },
      });

      if (parentIncidentId) {
        const remainingReports = await tx.report.count({
          where: { incidentId: parentIncidentId },
        });

        if (remainingReports === 0) {
          await tx.incident
            .delete({
              where: { id: parentIncidentId },
            })
            .catch(() => { });
        } else {
          const parentInc = await tx.incident.findUnique({ where: { id: parentIncidentId } });
          if (parentInc) {
            await tx.incident.update({
              where: { id: parentIncidentId },
              data: {
                reportCount: remainingReports,
                evidenceCount: Math.max(0, (parentInc.evidenceCount || 0) - deletedEvidenceCount),
              },
            });
          }
        }
      }
    });

    res.json({ message: 'Laporan berhasil dihapus', deletedId: id, deletedIncidentId: parentIncidentId });
  } catch (error) {
    console.error('[deleteReport] Error:', error);
    res.status(500).json({ message: 'Gagal menghapus laporan', error });
  }
};

/**
 * DELETE /api/reports/all (ADMIN ONLY)
 * Safely deletes all reports, incidents, dependent child records, orphan report/incident notifications,
 * and cleans up associated local media files in backend/uploads without failing on missing files.
 */
export const deleteAllReports = async (req: Request, res: Response): Promise<any> => {
  try {
    const [evidences, reportsWithAfterImg] = await Promise.all([
      prisma.reportEvidence.findMany({ select: { fileUrl: true } }),
      prisma.report.findMany({
        where: { afterImageUrl: { not: null } },
        select: { afterImageUrl: true },
      }),
    ]);

    const fileUrlSet = new Set<string>();
    for (const ev of evidences) {
      if (ev.fileUrl) fileUrlSet.add(ev.fileUrl);
    }
    for (const rep of reportsWithAfterImg) {
      if (rep.afterImageUrl) fileUrlSet.add(rep.afterImageUrl);
    }

    const txResult = await prisma.$transaction(
      async (tx) => {
        const visionDel = await tx.aiVisionDetection.deleteMany({});
        const evVerifDel = await tx.evidenceVerification.deleteMany({});
        const repVerifDel = await tx.reportVerification.deleteMany({});
        const evidenceDel = await tx.reportEvidence.deleteMany({});
        const auditDel = await tx.incidentAuditLog.deleteMany({});
        const reportDel = await tx.report.deleteMany({});
        const incidentDel = await tx.incident.deleteMany({});
        const notifDel = await tx.notification.deleteMany({
          where: {
            OR: [
              { link: { startsWith: '/dashboard/report/' } },
              { link: { startsWith: '/dashboard/incident/' } },
            ],
          },
        });

        return {
          deletedReports: reportDel.count,
          deletedIncidents: incidentDel.count,
          deletedEvidenceRecords: evidenceDel.count,
          deletedVisionDetections: visionDel.count,
          deletedReportVerifications: repVerifDel.count,
          deletedEvidenceVerifications: evVerifDel.count,
          deletedAuditLogs: auditDel.count,
          deletedNotifications: notifDel.count,
        };
      },
      { maxWait: 10000, timeout: 30000 }
    );

    // Clean up physical media files strictly inside backend/uploads/ (non-fatal if already missing or remote URL)
    const backendRoot = path.resolve(__dirname, '../..');
    const uploadsDir = path.resolve(backendRoot, 'uploads');
    let deletedFiles = 0;
    let skippedOrMissingFiles = 0;

    for (const rawUrl of fileUrlSet) {
      if (!rawUrl || /^https?:\/\//i.test(rawUrl)) {
        skippedOrMissingFiles++;
        continue;
      }
      try {
        const cleanRel = rawUrl.replace(/^[\/\\]+/, '');
        const diskPath = path.resolve(backendRoot, cleanRel);
        if (diskPath.startsWith(uploadsDir + path.sep) && fs.existsSync(diskPath)) {
          fs.unlinkSync(diskPath);
          deletedFiles++;
        } else {
          skippedOrMissingFiles++;
        }
      } catch (fileErr) {
        skippedOrMissingFiles++;
        console.warn(`[deleteAllReports] Failed to unlink media file ${rawUrl}:`, fileErr);
      }
    }

    res.json({
      message: 'Seluruh laporan dan insiden berhasil dihapus.',
      ...txResult,
      deletedFiles,
      skippedOrMissingFiles,
    });
  } catch (error) {
    console.error('[deleteAllReports] Error:', error);
    res.status(500).json({
      message: 'Gagal menghapus seluruh laporan dan insiden.',
      details: formatErrorDetails(error),
    });
  }
};

// --- VERIFICATION ROUTES ---

export const getVerificationQueue = async (req: Request, res: Response): Promise<any> => {
  try {
    const { filter } = req.query;
    const filters: any = { verificationStatus: { in: ['REVIEW_REQUIRED', 'UNVERIFIED', 'AI_SCREENED', 'INSUFFICIENT_EVIDENCE'] } };

    if (filter === 'location') {
      filters.verification = { locationConsistency: 'LOCATION_MISMATCH' };
    } else if (filter === 'content') {
      filters.verification = {
        contentConsistency: {
          in: ['CONTENT_MISMATCH', 'INCONSISTENT', 'OUT_OF_CONTEXT', 'LOW_QUALITY'],
        },
      };
    } else if (filter === 'duplicate') {
      filters.verification = { duplicateStatus: { in: ['EXACT_DUPLICATE', 'NEAR_DUPLICATE', 'POSSIBLY_REUSED'] } };
    } else if (filter === 'ai_image') {
      filters.verification = {
        aiGenerationAssessment: {
          in: [
            'SUSPECTED_AI_GENERATED',
            'SUSPECTED_TAMPERED',
            'SUSPECTED_AI_AND_TAMPERED',
            'NEEDS_MANUAL_REVIEW',
            'LIKELY_AI_GENERATED',
            'LIKELY_MANIPULATED',
            'POTENTIALLY_AI_GENERATED',
            'SUSPICIOUS',
          ],
        },
      };
    } else if (filter === 'insufficient') {
      filters.verificationStatus = 'INSUFFICIENT_EVIDENCE';
    }

    const queue = await prisma.report.findMany({
      where: filters,
      include: { evidence: true, verification: true, reportCategory: true },
      orderBy: [{ createdAt: 'desc' }, { updatedAt: 'desc' }]
    });
    res.json({ queue });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error });
  }
};

export const verifyReport = async (req: Request, res: Response): Promise<any> => {
  try {
    const id = req.params.id as string;
    const { note } = req.body;
    const user = (req as any).user;

    const existingReport = await prisma.report.findUnique({ where: { id }, include: { incident: true } });
    if (!existingReport) return res.status(404).json({ message: 'Report not found' });
    if (user.role === 'GOV_AGENCY') {
      if (!existingReport.incidentId) {
        return res.status(403).json({ message: 'Forbidden: Laporan belum tercluster dan belum ditugaskan ke agensi mana pun.' });
      }
      if (existingReport.incident?.assignedAgencyId !== user.agencyId) {
        return res.status(403).json({ message: 'Forbidden: Outside jurisdiction' });
      }
    }

    const report = await prisma.report.update({
      where: { id },
      data: {
        verificationStatus: 'VERIFIED',
        verifiedBy: user.id,
        verifiedAt: new Date(),
        status: 'VERIFIED', // also update core status
        internalNote: note ? note : undefined
      }
    });
    res.json({ message: 'Report verified', report });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error });
  }
};

export const rejectReport = async (req: Request, res: Response): Promise<any> => {
  try {
    const id = req.params.id as string;
    const { reason, note } = req.body; // e.g., FALSE_REPORT, INCORRECT_LOCATION, INSUFFICIENT_EVIDENCE
    const user = (req as any).user;

    const existingReport = await prisma.report.findUnique({ where: { id }, include: { incident: true } });
    if (!existingReport) return res.status(404).json({ message: 'Report not found' });
    if (user.role === 'GOV_AGENCY') {
      if (!existingReport.incidentId) {
        return res.status(403).json({ message: 'Forbidden: Laporan belum tercluster dan belum ditugaskan ke agensi mana pun.' });
      }
      if (existingReport.incident?.assignedAgencyId !== user.agencyId) {
        return res.status(403).json({ message: 'Forbidden: Outside jurisdiction' });
      }
    }

    const report = await prisma.report.update({
      where: { id },
      data: {
        verificationStatus: 'REJECTED',
        verifiedBy: user.id,
        verifiedAt: new Date(),
        status: 'REJECTED',
        internalNote: `Rejected Reason: ${reason}. Note: ${note || ''}`
      }
    });
    res.json({ message: 'Report rejected', report });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error });
  }
};

export const requestEvidence = async (req: Request, res: Response): Promise<any> => {
  try {
    const id = req.params.id as string;
    const { note } = req.body;
    const user = (req as any).user;

    const existingReport = await prisma.report.findUnique({ where: { id }, include: { incident: true } });
    if (!existingReport) return res.status(404).json({ message: 'Report not found' });
    if (user.role === 'GOV_AGENCY') {
      if (!existingReport.incidentId) {
        return res.status(403).json({ message: 'Forbidden: Laporan belum tercluster dan belum ditugaskan ke agensi mana pun.' });
      }
      if (existingReport.incident?.assignedAgencyId !== user.agencyId) {
        return res.status(403).json({ message: 'Forbidden: Outside jurisdiction' });
      }
    }

    const report = await prisma.report.update({
      where: { id },
      data: {
        verificationStatus: 'INSUFFICIENT_EVIDENCE',
        verifiedBy: user.id,
        verifiedAt: new Date(),
        status: 'MORE_INFO_REQUIRED',
        internalNote: `Requested more evidence. Note: ${note || ''}`
      }
    });
    res.json({ message: 'Evidence requested', report });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error });
  }
};

export const getEvidenceIntegrity = async (req: Request, res: Response): Promise<any> => {
  try {
    const id = req.params.id as string;
    const verification = await prisma.evidenceVerification.findUnique({
      where: { evidenceId: id }
    });
    // If not found, return empty or mock data
    res.json({ integrity: verification || { status: 'UNDETERMINED' } });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error });
  }
};

// --- AI WORKER ROUTES ---

export const getPendingAIReports = async (req: Request, res: Response): Promise<any> => {
  try {
    const reports = await prisma.report.findMany({
      where: { status: 'CREATED' },
      include: { evidence: true },
      take: 10
    });
    res.json({ reports });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error });
  }
};

// Haversine formula for distance in km
const getDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};

export const submitAIResult = async (req: Request, res: Response): Promise<any> => {
  try {
    const id = req.params.id as string;
    const {
      finding,
      possible_cause,
      confidence,
      risk_level,
      priority_recommendation,
      routing_recommendation,
      category,
      ai_recommendations,
      authenticity,
    } = req.body;

    // Validate AI payload
    if (!id || typeof id !== 'string') return res.status(400).json({ message: 'Invalid report ID' });
    if (!['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'UNDETERMINED'].includes(risk_level)) return res.status(400).json({ message: 'Invalid risk_level' });
    if (!['P1', 'P2', 'P3', 'P4', 'UNASSIGNED'].includes(priority_recommendation)) return res.status(400).json({ message: 'Invalid priority_recommendation' });
    if (confidence !== null && confidence !== undefined && (typeof confidence !== 'number' || confidence < 0 || confidence > 100)) {
      return res.status(400).json({ message: 'Invalid confidence score' });
    }

    const analysisString = `Indikasi: ${finding || '-'}\nKemungkinan Penyebab: ${possible_cause || '-'}\nConfidence: ${confidence === null || confidence === undefined ? 'N/A' : confidence + '%'}\n\nRekomendasi sistem harus divalidasi oleh petugas.`;

    const RISK_RANK: Record<string, number> = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1, UNDETERMINED: 0 };
    const PRIORITY_RANK: Record<string, number> = { P1: 4, P2: 3, P3: 2, P4: 1, UNASSIGNED: 0 };

    await prisma.$transaction(async (tx) => {
      // 1. Get the original report with evidence and verification
      const report = await tx.report.findUnique({
        where: { id },
        include: { evidence: { include: { verification: true } }, verification: true },
      });
      if (!report) throw new Error("Report not found");

      const visualContext: VisualContextInput | null =
        req.body.visual_context && typeof req.body.visual_context === 'object'
          ? req.body.visual_context
          : null;

      // 2. Save Vision Detections idempotently (klaim kerusakan otomatis wajib >= 0.60)
      const rawVisionDetections: any[] = Array.isArray(req.body.vision_detections) ? req.body.vision_detections : [];
      const incomingWeakDetections: any[] = Array.isArray(req.body.weak_detections) ? req.body.weak_detections : [];
      const incomingTextQuality = evaluateTextQuality(
        report.description,
        report.category || category || '',
        report.subcategory || null
      );
      const isSuppressedSidewalkBirdOoc = isSingleBirdSidewalkFalsePositiveOoc(
        report.category || category || '',
        visualContext,
        incomingTextQuality
      );
      const isVisualOutOfContext =
        !isSuppressedSidewalkBirdOoc &&
        (visualContext?.is_out_of_context === true ||
          (visualContext?.status || '').toUpperCase() === 'OUT_OF_CONTEXT');

      const visionDetections: any[] = isVisualOutOfContext
        ? []
        : rawVisionDetections.filter(
          (det: any) => typeof det?.confidence === 'number' && det.confidence >= DAMAGE_CLAIM_MIN_CONFIDENCE
        );
      const weakDetections: any[] = isVisualOutOfContext
        ? []
        : [
          ...incomingWeakDetections.filter(
            (det: any) => typeof det?.confidence === 'number' && det.confidence >= 0.35 && det.confidence < DAMAGE_CLAIM_MIN_CONFIDENCE
          ),
          ...rawVisionDetections.filter(
            (det: any) => typeof det?.confidence === 'number' && det.confidence >= 0.35 && det.confidence < DAMAGE_CLAIM_MIN_CONFIDENCE
          ),
        ];

      if (report.evidence.length > 0) {
        const evidenceId = report.evidence[0].id;
        await tx.aiVisionDetection.deleteMany({ where: { evidenceId } });

        if (visionDetections.length > 0) {
          const detections = visionDetections.map((det: any) => ({
            evidenceId,
            model: det.model || det.source_model || 'YOLO11',
            modelVersion: det.model_version || '11n',
            class: det.class,
            confidence: det.confidence,
            boundingBox: det.bounding_box ? JSON.stringify(det.bounding_box) : null,
            inferenceStatus: det.inference_status || 'SUCCESS'
          }));

          await tx.aiVisionDetection.createMany({
            data: detections
          });
        }
      }

      // 3. Synchronize Authenticity & EXIF signals
      const existingVerification = report.verification;
      let overallAiAssessment = existingVerification?.aiGenerationAssessment || 'UNDETERMINED';

      const existingSignals: string[] = [];
      for (const e of report.evidence) {
        const raw = e.verification?.contentConsistency;
        if (typeof raw === 'string' && raw.trim().startsWith('{')) {
          try {
            const parsedEv = JSON.parse(raw);
            if (Array.isArray(parsedEv?.signals)) {
              existingSignals.push(...parsedEv.signals);
            }
          } catch {
            // ignore
          }
        }
        if (e.verification?.metadataStatus === 'MISSING_EXIF') {
          existingSignals.push('MISSING_CAMERA_EXIF');
        } else if (e.verification?.metadataStatus === 'EXIF_PRESENT') {
          existingSignals.push('CAMERA_EXIF_PRESENT');
        }
      }
      const uniqueExistingSignals = Array.from(new Set(existingSignals));

      const hasDuplicates =
        report.isDuplicate ||
        existingVerification?.duplicateStatus === 'EXACT_DUPLICATE' ||
        existingVerification?.duplicateStatus === 'NEAR_DUPLICATE' ||
        existingVerification?.duplicateStatus === 'POSSIBLY_REUSED';

      const allEvidenceValid =
        report.evidence.length > 0 &&
        report.evidence.every((e) => !e.verification || e.verification.integrityStatus !== 'INVALID_FORMAT');

      const hasCameraExif = report.evidence.some(
        (e) => e.verification?.metadataStatus === 'EXIF_PRESENT'
      );

      let locationConsistency = existingVerification?.locationConsistency || 'UNDETERMINED';
      if (locationConsistency === 'UNDETERMINED') {
        const inIndonesiaBounds =
          report.latitude >= -11.5 &&
          report.latitude <= 6.5 &&
          report.longitude >= 94.5 &&
          report.longitude <= 141.5;
        locationConsistency = inIndonesiaBounds ? 'CONSISTENT' : 'LOCATION_MISMATCH';
      }

      const maxVisionConfidence =
        visionDetections.length > 0
          ? Math.max(...visionDetections.map((d: any) => Number(d.confidence) || 0))
          : weakDetections.length > 0
            ? Math.max(...weakDetections.map((d: any) => Number(d.confidence) || 0))
            : typeof visualContext?.max_damage_confidence === 'number'
              ? visualContext.max_damage_confidence
              : null;

      const hasEditingSoftwareExif = uniqueExistingSignals.includes('IMAGE_EDITING_SOFTWARE_DETECTED');
      const hasAiMetadata =
        uniqueExistingSignals.includes('AI_METADATA_DETECTED') ||
        uniqueExistingSignals.includes('AI_GENERATION_SOFTWARE_DETECTED');
      const missingCameraExif =
        !hasCameraExif ||
        uniqueExistingSignals.includes('MISSING_CAMERA_EXIF') ||
        uniqueExistingSignals.includes('MISSING_CAMERA_EXIF_DATA');

      const effectiveSignals = Array.from(
        new Set([
          ...uniqueExistingSignals,
          ...(missingCameraExif ? ['MISSING_CAMERA_EXIF'] : ['CAMERA_EXIF_PRESENT']),
        ])
      );

      let mappedAuthResult: ReturnType<typeof mapAuthenticityToAssessment> | null = null;
      if (authenticity && typeof authenticity === 'object') {
        mappedAuthResult = mapAuthenticityToAssessment(authenticity, effectiveSignals);
        if (
          mappedAuthResult.assessment &&
          mappedAuthResult.assessment !== 'INCONCLUSIVE' &&
          mappedAuthResult.assessment !== 'UNAVAILABLE'
        ) {
          overallAiAssessment = mappedAuthResult.assessment;
        } else if (
          !overallAiAssessment ||
          overallAiAssessment === 'UNDETERMINED' ||
          overallAiAssessment === 'INCONCLUSIVE'
        ) {
          overallAiAssessment = mappedAuthResult.assessment;
        }
      } else if (report.evidence.length > 0) {
        const evAssessments = report.evidence
          .map((e) => e.verification?.aiGenerationAssessment)
          .filter(Boolean) as string[];
        if (evAssessments.length > 0) {
          overallAiAssessment = pickOverallAiAssessment(evAssessments);
        }
      }

      if (hasAiMetadata && overallAiAssessment !== 'SUSPECTED_AI_AND_TAMPERED') {
        overallAiAssessment = 'SUSPECTED_AI_GENERATED';
      }

      const resolvedTamperedProb: number | null =
        typeof mappedAuthResult?.tamperedProb === 'number'
          ? mappedAuthResult.tamperedProb
          : typeof authenticity?.tampered_prob === 'number'
            ? authenticity.tampered_prob
            : null;
      const resolvedAiProb: number | null =
        typeof mappedAuthResult?.aiGeneratedProb === 'number'
          ? mappedAuthResult.aiGeneratedProb
          : typeof authenticity?.ai_generated_prob === 'number'
            ? authenticity.ai_generated_prob
            : null;

      if (
        missingCameraExif &&
        resolvedTamperedProb !== null &&
        resolvedTamperedProb >= TAMPER_NO_EXIF_REVIEW_THRESHOLD &&
        (overallAiAssessment === 'LIKELY_AUTHENTIC' ||
          overallAiAssessment === 'LIKELY_ORIGINAL' ||
          overallAiAssessment === 'LIKELY_CAMERA_CAPTURED' ||
          overallAiAssessment === 'NEEDS_MANUAL_REVIEW' ||
          overallAiAssessment === 'UNDETERMINED')
      ) {
        overallAiAssessment = 'POTENTIALLY_EDITED';
      }

      let existingParsedEv: any = {};
      if (report.evidence.length > 0) {
        const rawFirstEv = report.evidence[0].verification?.contentConsistency;
        if (typeof rawFirstEv === 'string' && rawFirstEv.trim().startsWith('{')) {
          try {
            existingParsedEv = JSON.parse(rawFirstEv);
          } catch {
            existingParsedEv = {};
          }
        }
      }

      const incomingLocalForensics =
        mappedAuthResult?.localForensics || authenticity?.local_forensics || null;
      const existingLocalForensics =
        existingParsedEv?.localForensics || existingParsedEv?.local_forensics || null;
      const resolvedLocalForensics =
        incomingLocalForensics &&
          (incomingLocalForensics.triggered ||
            incomingLocalForensics.copy_move?.detected ||
            incomingLocalForensics.copy_move?.method ||
            !existingLocalForensics?.triggered)
          ? incomingLocalForensics
          : existingLocalForensics || incomingLocalForensics || null;

      const incomingAnomalyRegions =
        Array.isArray(mappedAuthResult?.anomalyRegions) && mappedAuthResult.anomalyRegions.length > 0
          ? mappedAuthResult.anomalyRegions
          : Array.isArray(authenticity?.anomaly_regions) && authenticity.anomaly_regions.length > 0
            ? authenticity.anomaly_regions
            : [];
      const existingAnomalyRegions = Array.isArray(existingParsedEv?.anomalyRegions)
        ? existingParsedEv.anomalyRegions
        : Array.isArray(existingParsedEv?.anomaly_regions)
          ? existingParsedEv.anomaly_regions
          : [];
      const resolvedAnomalyRegions =
        incomingAnomalyRegions.length > 0 ? incomingAnomalyRegions : existingAnomalyRegions;

      const activeSubmitLocalSignals = getActiveLocalForensicSignals(
        resolvedLocalForensics,
        resolvedTamperedProb
      );
      const hasLocalForensicAnomaly = isLocalForensicTriggered(
        resolvedLocalForensics,
        effectiveSignals,
        resolvedTamperedProb
      );
      if (
        hasLocalForensicAnomaly &&
        (overallAiAssessment === 'LIKELY_AUTHENTIC' ||
          overallAiAssessment === 'LIKELY_ORIGINAL' ||
          overallAiAssessment === 'LIKELY_CAMERA_CAPTURED' ||
          overallAiAssessment === 'UNDETERMINED')
      ) {
        overallAiAssessment = 'NEEDS_MANUAL_REVIEW';
      }

      const localForensicSummary =
        hasLocalForensicAnomaly &&
          Array.isArray(resolvedLocalForensics?.summary_reasons) &&
          resolvedLocalForensics.summary_reasons.length > 0
          ? resolvedLocalForensics.summary_reasons.join(' ')
          : null;

      // 4. Evaluasi Kualitas Teks, Konsistensi Konten, & Gate Auto-Hold / Auto-Reject SEBELUM clustering/routing
      const gateDecision = evaluateVerificationGate({
        description: report.description,
        category: report.category || category || '',
        subcategory: report.subcategory || null,
        locationConsistency,
        overallAiAssessment,
        hasAiMetadata,
        hasCameraExif,
        missingCameraExif,
        tamperedProb: resolvedTamperedProb,
        hasLocalForensicAnomaly,
        localForensicSignals: activeSubmitLocalSignals,
        localForensicSummary,
        maxVisionConfidence,
        confirmedDamageCount: visionDetections.length,
        weakDetections,
        visualContext,
        hasDuplicates,
        allEvidenceValid,
        evidenceCount: report.evidence.length,
      });

      const contentConsistency = gateDecision.contentConsistency;

      const evidenceQuality = evaluateEvidenceQuality({
        evidenceCount: report.evidence.length,
        allEvidenceValid,
        hasDuplicates,
        overallAiAssessment,
        maxFileSize: 50000,
        maxImageDimension: 800,
        hasCameraExif,
        maxVisionConfidence,
        visionDetectionCount: visionDetections.length,
        contentConsistency,
        maxTamperedProb: resolvedTamperedProb,
        maxAiGeneratedProb: resolvedAiProb,
        hasEditingSoftwareExif,
        hasAiMetadata,
        missingCameraExif,
        hasLocalForensicAnomaly,
      });

      // Simpan detail authenticity + visualContext + weakDetections + gateSummary pada EvidenceVerification
      // (pertahankan sinyal forensik lokal & blok anomali non-kosong agar tidak tertimpa nilai default)
      if (report.evidence.length > 0) {
        const firstEv = report.evidence[0];
        const mergedSummary =
          mappedAuthResult || hasLocalForensicAnomaly
            ? formatImageAnalysisSummary({
              assessment: overallAiAssessment,
              aiGeneratedProb: resolvedAiProb ?? existingParsedEv?.aiGeneratedProb ?? null,
              tamperedProb: resolvedTamperedProb ?? existingParsedEv?.tamperedProb ?? null,
              models: mappedAuthResult?.models ?? authenticity?.models ?? existingParsedEv?.models ?? null,
              anomalyRegions: resolvedAnomalyRegions,
              localForensics: resolvedLocalForensics,
              signals: effectiveSignals,
              pythonReason:
                mappedAuthResult && overallAiAssessment === mappedAuthResult.assessment && !hasLocalForensicAnomaly
                  ? mappedAuthResult.imageAnalysisReason
                  : undefined,
            })
            : null;
        const authenticityDetailsJson = JSON.stringify({
          ...existingParsedEv,
          ...(mappedAuthResult || mergedSummary
            ? {
              status: overallAiAssessment,
              imageAnalysisLabel: mergedSummary?.imageAnalysisLabel ?? mappedAuthResult?.imageAnalysisLabel,
              imageAnalysisSublabel: mergedSummary?.imageAnalysisSublabel ?? mappedAuthResult?.imageAnalysisSublabel,
              imageAnalysisReason: mergedSummary?.imageAnalysisReason ?? mappedAuthResult?.imageAnalysisReason,
              dominantSignal: mergedSummary?.dominantSignal ?? mappedAuthResult?.dominantSignal,
              indicatorMode: mergedSummary?.indicatorMode ?? mappedAuthResult?.indicatorMode,
              anomalyRegions: resolvedAnomalyRegions,
              localForensics: resolvedLocalForensics,
              aiGeneratedProb: resolvedAiProb ?? existingParsedEv?.aiGeneratedProb ?? null,
              tamperedProb: resolvedTamperedProb ?? existingParsedEv?.tamperedProb ?? null,
              models: mappedAuthResult?.models ?? authenticity?.models ?? existingParsedEv?.models ?? null,
            }
            : {
              status: overallAiAssessment,
              anomalyRegions: resolvedAnomalyRegions,
              localForensics: resolvedLocalForensics,
            }),
          signals: effectiveSignals,
          visualContext,
          weakDetections: weakDetections.map((d: any) => ({
            class: d.class,
            confidence: d.confidence,
            model: d.model || d.source_model || 'YOLO11',
            boundingBox: d.bounding_box ?? d.boundingBox ?? null,
            ...(Array.isArray(d.supporting_models) && d.supporting_models.length > 0
              ? { supportingModels: d.supporting_models }
              : {}),
          })),
          textQuality: gateDecision.textQuality,
          gateAction: gateDecision.gateAction,
          gateReasons: gateDecision.gateReasons,
        });

        await tx.evidenceVerification.upsert({
          where: { evidenceId: firstEv.id },
          create: {
            evidenceId: firstEv.id,
            integrityStatus: 'VALID',
            duplicateStatus: hasDuplicates ? 'POSSIBLY_REUSED' : 'NO_MATCH',
            metadataStatus: hasCameraExif ? 'EXIF_PRESENT' : 'MISSING_EXIF',
            contentConsistency: authenticityDetailsJson,
            aiGenerationAssessment: overallAiAssessment,
            detectorName: mappedAuthResult?.model || firstEv.verification?.detectorName || 'YOLO11-Authenticity',
            detectorVersion: mappedAuthResult?.modelVersion || firstEv.verification?.detectorVersion || null,
            detectorConfidence: mappedAuthResult?.confidence ?? firstEv.verification?.detectorConfidence ?? null,
          },
          update: {
            contentConsistency: authenticityDetailsJson,
            aiGenerationAssessment: overallAiAssessment,
            ...(mappedAuthResult
              ? {
                detectorName: mappedAuthResult.model,
                detectorVersion: mappedAuthResult.modelVersion,
                detectorConfidence: mappedAuthResult.confidence,
              }
              : {}),
          },
        });
      }

      // 5. Terapkan keputusan Gate pada Risk, Priority, Routing, Recommendations, & Status Laporan
      let effectiveRisk: string = risk_level;
      let effectivePriority: string = priority_recommendation;
      let effectiveRouting: string | null = routing_recommendation || null;
      let effectiveRecommendations: string = ai_recommendations || JSON.stringify([]);
      let effectiveReportStatus: string = gateDecision.targetReportStatus;
      let effectiveAnalysis: string = analysisString;

      if (gateDecision.gateAction === 'AUTO_REJECT') {
        effectiveRisk = 'UNDETERMINED';
        effectivePriority = 'UNASSIGNED';
        effectiveRouting = null;
        effectiveRecommendations = JSON.stringify([]);
        effectiveReportStatus = 'REJECTED';
        effectiveAnalysis = `[AUTO-REJECT GATE] Laporan ditolak otomatis dan tidak dirutekan ke instansi.\nAlasan:\n- ${gateDecision.gateReasons.join('\n- ')}\n\n${analysisString}`;
      } else if (gateDecision.gateAction === 'AUTO_HOLD') {
        if (gateDecision.preserveDrainageRisk) {
          if (effectiveRisk === 'LOW' || effectiveRisk === 'UNDETERMINED') {
            effectiveRisk = 'MEDIUM';
          }
        } else if (
          gateDecision.blockMediumHighRisk &&
          (effectiveRisk === 'MEDIUM' || effectiveRisk === 'HIGH' || effectiveRisk === 'CRITICAL')
        ) {
          effectiveRisk = 'LOW';
        }
        effectivePriority = 'UNASSIGNED';
        effectiveRouting = gateDecision.advisoryRoutingOnly
          ? effectiveRouting ||
          gateDecision.advisoryRoutingAgency ||
          resolveAdvisoryRoutingAgency(
            report.category || category,
            report.description,
            weakDetections,
            routing_recommendation
          )
          : null;
        effectiveRecommendations = JSON.stringify([]);
        effectiveReportStatus = 'NEEDS_REVIEW';
        const holdHeadline = gateDecision.preserveDrainageRisk
          ? `[AUTO-HOLD GATE] Laporan ditahan di status NEEDS REVIEW (risiko ${effectiveRisk} mengikuti konteks drainase/banjir; kualitas bukti diturunkan terpisah; saran Smart Routing berstatus Menunggu Verifikasi).`
          : gateDecision.advisoryRoutingOnly
            ? `[AUTO-HOLD GATE] Laporan ditahan di status NEEDS REVIEW (risiko dibatasi ${effectiveRisk}; saran Smart Routing berstatus Menunggu Verifikasi).`
            : `[AUTO-HOLD GATE] Laporan ditahan di status NEEDS REVIEW (risiko dibatasi LOW, routing otomatis dinonaktifkan).`;
        effectiveAnalysis = `${holdHeadline}\nAlasan:\n- ${gateDecision.gateReasons.join('\n- ')}\n\n${analysisString}`;
      }

      // 6. Cluster & Create/Update Incident HANYA jika lolos gate (bukan AUTO_REJECT dan bukan AUTO_HOLD standalone)
      let targetIncidentId = report.incidentId || null;
      let targetIncidentRecord: any = null;
      let clusterConf = report.clusterConfidence || 0;

      if (gateDecision.gateAction === 'ALLOW') {
        const activeIncidents = await tx.incident.findMany({
          where: {
            status: { in: ['DETECTED', 'VERIFICATION_REQUIRED', 'VERIFIED', 'IN_PROGRESS'] },
            createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) }
          }
        });

        if (!targetIncidentId) {
          for (const inc of activeIncidents) {
            const dist = getDistance(report.latitude, report.longitude, inc.latitude, inc.longitude);
            const isCategoryMatch = report.category ? inc.title?.startsWith(report.category) : true;

            if (dist < 1.0 && isCategoryMatch) {
              targetIncidentId = inc.id;
              targetIncidentRecord = inc;
              clusterConf = 1.0 - (dist / 1.0);
              break;
            }
          }
        } else {
          targetIncidentRecord = activeIncidents.find((inc) => inc.id === targetIncidentId) || null;
        }

        if (targetIncidentId) {
          const existingRiskRank = RISK_RANK[targetIncidentRecord?.riskLevel || 'UNDETERMINED'] ?? 0;
          const incomingRiskRank = RISK_RANK[effectiveRisk] ?? 0;
          const escalatedRisk = incomingRiskRank > existingRiskRank ? effectiveRisk : undefined;

          const existingPrioRank = PRIORITY_RANK[targetIncidentRecord?.priorityLevel || 'UNASSIGNED'] ?? 0;
          const incomingPrioRank = PRIORITY_RANK[effectivePriority] ?? 0;
          const escalatedPriority = incomingPrioRank > existingPrioRank ? effectivePriority : undefined;

          const incomingConfFloat = confidence !== null && confidence !== undefined ? confidence / 100 : null;
          const escalatedConfidence =
            incomingConfFloat !== null &&
              (targetIncidentRecord?.confidence === null ||
                targetIncidentRecord?.confidence === undefined ||
                incomingConfFloat > targetIncidentRecord.confidence)
              ? incomingConfFloat
              : undefined;

          await tx.incident.update({
            where: { id: targetIncidentId },
            data: {
              ...(report.incidentId ? {} : { reportCount: { increment: 1 }, evidenceCount: { increment: report.evidence.length } }),
              ...(escalatedRisk ? { riskLevel: escalatedRisk } : {}),
              ...(escalatedPriority ? { priorityLevel: escalatedPriority } : {}),
              ...(escalatedConfidence !== undefined ? { confidence: escalatedConfidence } : {}),
            }
          });
        } else {
          const incident = await tx.incident.create({
            data: {
              incidentCode: `INC-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 90000)}`,
              title: report.category ? `${report.category} Incident` : 'General Incident',
              description: `Automated incident created from report ${report.trackingCode}`,
              latitude: report.latitude,
              longitude: report.longitude,
              address: report.address,
              status: 'VERIFICATION_REQUIRED',
              riskLevel: effectiveRisk,
              priorityLevel: effectivePriority,
              confidence: confidence !== null && confidence !== undefined ? confidence / 100 : null,
              reportCount: 1,
              evidenceCount: report.evidence.length,
            }
          });
          targetIncidentId = incident.id;
        }
      } else if (gateDecision.gateAction === 'AUTO_REJECT') {
        targetIncidentId = null;
      }

      await tx.reportVerification.upsert({
        where: { reportId: report.id },
        create: {
          reportId: report.id,
          evidenceQuality,
          locationConsistency,
          contentConsistency,
          timeConsistency: existingVerification?.timeConsistency || (hasCameraExif ? 'TIME_CONSISTENT' : 'UNKNOWN'),
          duplicateStatus: existingVerification?.duplicateStatus || (hasDuplicates ? 'POSSIBLY_REUSED' : 'NO_MATCH'),
          aiGenerationAssessment: overallAiAssessment,
        },
        update: {
          evidenceQuality,
          locationConsistency,
          contentConsistency,
          aiGenerationAssessment: overallAiAssessment,
        },
      });

      let verificationStatus = report.verificationStatus;
      if (verificationStatus !== 'VERIFIED' && verificationStatus !== 'REJECTED') {
        verificationStatus = gateDecision.targetVerificationStatus;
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
        contentConsistency === 'OUT_OF_CONTEXT' ||
        contentConsistency === 'LOW_QUALITY' ||
        contentConsistency === 'INCONSISTENT' ||
        contentConsistency === 'CONTENT_MISMATCH'
      ) {
        verificationScore -= 25;
      }
      if (hasDuplicates) verificationScore -= 20;
      verificationScore = Math.max(0, Math.min(100, verificationScore));

      // 7. Update the report
      await tx.report.update({
        where: { id },
        data: {
          status: effectiveReportStatus,
          verificationStatus,
          verificationScore,
          aiRiskLevel: effectiveRisk,
          aiPriority: effectivePriority,
          aiAnalysis: effectiveAnalysis,
          aiRoutingRecommend: effectiveRouting,
          aiConfidence: confidence,
          aiCategory: category,
          aiRecommendations: effectiveRecommendations,
          incidentId: targetIncidentId,
          clusterConfidence: clusterConf
        }
      });

      // 8. Generate Notification ONLY when allowed and Risk is HIGH or CRITICAL
      if (gateDecision.gateAction === 'ALLOW' && (effectiveRisk === 'HIGH' || effectiveRisk === 'CRITICAL')) {
        await tx.notification.create({
          data: {
            title: `Insiden ${effectiveRisk} Terdeteksi (AI)`,
            message: `Laporan ${report.trackingCode} diidentifikasi berisiko ${effectiveRisk} oleh AI. Indikasi: ${finding}`,
            type: effectiveRisk === 'CRITICAL' ? 'CRITICAL' : 'WARNING',
            link: `/dashboard/report/${id}`
          }
        });
      }
    }, { maxWait: 10000, timeout: 20000 });

    res.json({ message: 'AI analysis saved & clustered successfully' });
  } catch (error: any) {
    console.error('[submitAIResult] Error:', error);
    if (error?.message === 'Report not found') {
      return res.status(404).json({ message: 'Report not found' });
    }
    res.status(500).json({ message: 'Gagal menyimpan hasil analisis AI', details: formatErrorDetails(error) });
  }
};

export const createAutonomousReport = async (req: Request, res: Response): Promise<any> => {
  try {
    const { camera_id, latitude, longitude, image_url, ai_finding, ai_risk_level } = req.body;

    const trackingCode = `CCTV-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;

    const report = await prisma.report.create({
      data: {
        trackingCode,
        description: `[AUTONOMOUS CCTV DETECT] Laporan otomatis dari kamera ${camera_id}. Indikasi: ${ai_finding}`,
        latitude,
        longitude,
        address: `Koordinat Kamera ${camera_id}`,
        citizenName: 'SYSTEM_AUTONOMOUS',
        status: 'VERIFICATION_REQUIRED',
        aiRiskLevel: ai_risk_level,
        aiPriority: ai_risk_level === 'CRITICAL' ? 'P1' : 'P2',
        aiAnalysis: `Autonomous CCTV AI Detection\nFinding: ${ai_finding}`,
        aiRoutingRecommend: 'SDA / Dinas Pekerjaan Umum',
        evidence: {
          create: [{
            fileUrl: image_url,
            fileType: 'image/jpeg'
          }]
        }
      },
      include: { evidence: true }
    });

    if (req.body.vision_detections && Array.isArray(req.body.vision_detections) && report.evidence.length > 0) {
      const evidenceId = report.evidence[0].id;
      const detections = req.body.vision_detections.map((det: any) => ({
        evidenceId,
        model: det.model || 'YOLO11',
        modelVersion: det.model_version || '11n-infrastructure',
        class: det.class,
        confidence: det.confidence,
        boundingBox: det.bounding_box ? JSON.stringify(det.bounding_box) : null,
        inferenceStatus: det.inference_status || 'SUCCESS'
      }));

      await prisma.aiVisionDetection.createMany({
        data: detections
      });
    }

    res.status(201).json({ message: 'Autonomous report created', report });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error });
  }
};
