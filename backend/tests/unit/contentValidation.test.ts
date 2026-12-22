import { describe, it, expect } from 'vitest';
import { evaluateTextQuality, evaluateVerificationGate } from '../../src/services/contentValidation';
import { evaluateEvidenceQuality } from '../../src/services/verificationEngine';
import { mapAuthenticityToAssessment } from '../../src/services/aiImageDetector';

describe('Backend Content Validation & Verification Gate', () => {
  it('flags gibberish/random text like "afasgasgsg" and short placeholders as LOW_QUALITY', () => {
    const g1 = evaluateTextQuality('afasgasgsg', 'ROAD');
    expect(g1.quality).toBe('LOW_QUALITY');
    expect(g1.isGibberish).toBe(true);

    const g2 = evaluateTextQuality('asdfghjkl', 'DRAINAGE');
    expect(g2.quality).toBe('LOW_QUALITY');

    const g3 = evaluateTextQuality('test', 'ROAD');
    expect(g3.quality).toBe('LOW_QUALITY');
  });

  it('flags explicit non-infrastructure text as SEMANTIC_MISMATCH', () => {
    const res = evaluateTextQuality('Selfie liburan di gunung pemandangan indah', 'ROAD');
    expect(res.quality).toBe('SEMANTIC_MISMATCH');
    expect(res.isDomainAligned).toBe(false);
  });

  it('accepts valid Indonesian infrastructure reports as VALID and domain-aligned', () => {
    const r1 = evaluateTextQuality('Jalan berlubang besar di depan pasar sangat membahayakan pengendara', 'ROAD');
    expect(r1.quality).toBe('VALID');
    expect(r1.isDomainAligned).toBe(true);

    const r2 = evaluateTextQuality('Saluran drainase mampet penuh sampah menyebabkan banjir', 'DRAINAGE');
    expect(r2.quality).toBe('VALID');
    expect(r2.isDomainAligned).toBe(true);
  });

  it('auto-rejects selfie/nature OUT_OF_CONTEXT or gibberish + 48% detection + Unverified Source (no EXIF)', () => {
    const decision = evaluateVerificationGate({
      description: 'afasgasgsg',
      category: 'ROAD',
      locationConsistency: 'CONSISTENT',
      overallAiAssessment: 'LIKELY_AUTHENTIC',
      hasAiMetadata: false,
      hasCameraExif: false,
      missingCameraExif: true,
      maxVisionConfidence: 0.48,
      confirmedDamageCount: 0,
      visualContext: {
        status: 'OUT_OF_CONTEXT',
        is_out_of_context: true,
        reason: 'Foto didominasi objek orang/potret/selfie (42% area citra).',
        max_damage_confidence: 0.48,
        confirmed_damage_count: 0,
      },
    });

    expect(decision.contentConsistency).toBe('OUT_OF_CONTEXT');
    expect(decision.gateAction).toBe('AUTO_REJECT');
    expect(decision.blockAutoRouting).toBe(true);
    expect(decision.blockMediumHighRisk).toBe(true);
    expect(decision.targetReportStatus).toBe('REJECTED');
    expect(decision.targetVerificationStatus).toBe('REJECTED');

    const quality = evaluateEvidenceQuality({
      evidenceCount: 1,
      allEvidenceValid: true,
      hasDuplicates: false,
      overallAiAssessment: 'LIKELY_AUTHENTIC',
      maxFileSize: 120000,
      maxImageDimension: 1200,
      hasCameraExif: false,
      missingCameraExif: true,
      maxVisionConfidence: 0.48,
      visionDetectionCount: 0,
      contentConsistency: decision.contentConsistency,
    });
    expect(quality).toBe('LOW');
  });

  it('auto-holds Unverified Source (no EXIF) + valid text + low detection confidence (<60%) at NEEDS_REVIEW without routing', () => {
    const decision = evaluateVerificationGate({
      description: 'Jalan berlubang di depan gang',
      category: 'ROAD',
      locationConsistency: 'CONSISTENT',
      overallAiAssessment: 'LIKELY_AUTHENTIC',
      hasAiMetadata: false,
      hasCameraExif: false,
      missingCameraExif: true,
      maxVisionConfidence: 0.48,
      confirmedDamageCount: 0,
      visualContext: {
        status: 'LOW_RELEVANCE',
        is_out_of_context: false,
        max_damage_confidence: 0.48,
        confirmed_damage_count: 0,
      },
    });

    expect(decision.gateAction).toBe('AUTO_HOLD');
    expect(decision.blockAutoRouting).toBe(true);
    expect(decision.blockMediumHighRisk).toBe(true);
    expect(decision.targetReportStatus).toBe('NEEDS_REVIEW');
    expect(decision.targetVerificationStatus).toBe('REVIEW_REQUIRED');
  });

  it('allows valid infrastructure report with verified camera EXIF + confirmed detection >= 60% + valid description', () => {
    const decision = evaluateVerificationGate({
      description: 'Jalan aspal berlubang dalam di Jalan Merdeka Raya',
      category: 'ROAD',
      locationConsistency: 'CONSISTENT',
      overallAiAssessment: 'LIKELY_AUTHENTIC',
      hasAiMetadata: false,
      hasCameraExif: true,
      missingCameraExif: false,
      maxVisionConfidence: 0.78,
      confirmedDamageCount: 2,
      visualContext: {
        status: 'INFRASTRUCTURE_CONFIRMED',
        is_out_of_context: false,
        max_damage_confidence: 0.78,
        confirmed_damage_count: 2,
      },
    });

    expect(decision.contentConsistency).toBe('CONSISTENT');
    expect(decision.gateAction).toBe('ALLOW');
    expect(decision.blockAutoRouting).toBe(false);
    expect(decision.blockMediumHighRisk).toBe(false);
    expect(decision.targetReportStatus).toBe('VERIFICATION_REQUIRED');
    expect(decision.targetVerificationStatus).toBe('AI_SCREENED');
  });

  it('auto-rejects portrait + vegetation background (max_person_ratio ~0.18, vegetation_ratio ~0.48) even with "Jalan rusak"', () => {
    const decision = evaluateVerificationGate({
      description: 'Jalan rusak',
      category: 'ROAD',
      locationConsistency: 'CONSISTENT',
      overallAiAssessment: 'LIKELY_AUTHENTIC',
      hasAiMetadata: false,
      hasCameraExif: true,
      missingCameraExif: false,
      maxVisionConfidence: 0.48,
      confirmedDamageCount: 0,
      visualContext: {
        status: 'OUT_OF_CONTEXT',
        is_out_of_context: true,
        reason:
          'Foto didominasi objek orang/potret/selfie (18% area citra) dan latar vegetasi (48%) tanpa bukti kerusakan infrastruktur yang kuat.',
        negative_objects: [{ class: 'person', confidence: 0.87, area_ratio: 0.18 }],
        max_damage_confidence: 0.48,
        confirmed_damage_count: 0,
      },
    });

    expect(decision.contentConsistency).toBe('OUT_OF_CONTEXT');
    expect(decision.gateAction).toBe('AUTO_REJECT');
    expect(decision.blockAutoRouting).toBe(true);
    expect(decision.blockMediumHighRisk).toBe(true);
    expect(decision.targetReportStatus).toBe('REJECTED');
    expect(decision.targetVerificationStatus).toBe('REJECTED');
  });

  it('escalates tampered_prob 65.8% and 73.5% without camera EXIF to POTENTIALLY_EDITED and NEEDS_REVIEW (not LIKELY_AUTHENTIC / CONSISTENT)', () => {
    for (const tamperedProb of [0.658, 0.735]) {
      const mapped = mapAuthenticityToAssessment(
        {
          status: 'LIKELY_AUTHENTIC',
          ai_generated_prob: 0.0,
          tampered_prob: tamperedProb,
          models: {
            'hf-ai-image-detector': { predicted_class: 'REAL', confidence: 1.0 },
            'v4-casia-infra-ft-gpu': { predicted_class: 'tampered', confidence: tamperedProb },
          },
        },
        ['MISSING_CAMERA_EXIF']
      );

      expect(mapped.assessment).toBe('POTENTIALLY_EDITED');
      expect(mapped.assessment).not.toBe('LIKELY_AUTHENTIC');
      expect(mapped.assessment).not.toBe('LIKELY_ORIGINAL');
      expect(mapped.indicatorMode).toBe('LOCAL_ANOMALY_BOXES');
      expect(mapped.imageAnalysisLabel).toBe('Potentially Edited (No EXIF)');

      const decision = evaluateVerificationGate({
        description: 'Jalan berlubang besar di depan pasar sangat membahayakan',
        category: 'ROAD',
        locationConsistency: 'CONSISTENT',
        overallAiAssessment: mapped.assessment,
        hasAiMetadata: false,
        hasCameraExif: false,
        missingCameraExif: true,
        tamperedProb,
        maxVisionConfidence: 0.84,
        confirmedDamageCount: 2,
        visualContext: {
          status: 'INFRASTRUCTURE_CONFIRMED',
          is_out_of_context: false,
          max_damage_confidence: 0.84,
          confirmed_damage_count: 2,
        },
      });

      expect(decision.contentConsistency).toBe('NEEDS_MANUAL_REVIEW');
      expect(decision.contentConsistency).not.toBe('CONSISTENT');
      expect(decision.gateAction).toBe('AUTO_HOLD');
      expect(decision.targetReportStatus).toBe('NEEDS_REVIEW');
      expect(decision.targetVerificationStatus).toBe('REVIEW_REQUIRED');
      expect(decision.blockAutoRouting).toBe(true);
      expect(decision.blockMediumHighRisk).toBe(true);

      const quality = evaluateEvidenceQuality({
        evidenceCount: 1,
        allEvidenceValid: true,
        hasDuplicates: false,
        overallAiAssessment: mapped.assessment,
        maxFileSize: 180000,
        maxImageDimension: 1200,
        hasCameraExif: false,
        missingCameraExif: true,
        maxTamperedProb: tamperedProb,
        maxVisionConfidence: 0.84,
        visionDetectionCount: 2,
        contentConsistency: decision.contentConsistency,
      });
      expect(quality).toBe('LOW');
    }
  });

  it('keeps camera photo with valid EXIF and light compression (65.8% < 78%) as LIKELY_AUTHENTIC and CONSISTENT', () => {
    const mapped = mapAuthenticityToAssessment(
      {
        status: 'LIKELY_AUTHENTIC',
        ai_generated_prob: 0.0,
        tampered_prob: 0.658,
        models: {
          'hf-ai-image-detector': { predicted_class: 'REAL', confidence: 1.0 },
          'v4-casia-infra-ft-gpu': { predicted_class: 'tampered', confidence: 0.658 },
        },
      },
      ['CAMERA_EXIF_PRESENT']
    );

    expect(mapped.assessment).toBe('LIKELY_AUTHENTIC');

    const decision = evaluateVerificationGate({
      description: 'Jalan berlubang besar di depan pasar',
      category: 'ROAD',
      locationConsistency: 'CONSISTENT',
      overallAiAssessment: mapped.assessment,
      hasAiMetadata: false,
      hasCameraExif: true,
      missingCameraExif: false,
      tamperedProb: 0.658,
      maxVisionConfidence: 0.84,
      confirmedDamageCount: 2,
    });

    expect(decision.contentConsistency).toBe('CONSISTENT');
    expect(decision.gateAction).toBe('ALLOW');
  });

  it('routes neat clone-stamp/copy-move local anomaly (tampered_prob < 0.78) to NEEDS_MANUAL_REVIEW with anomaly boxes and NEVER auto-rejects', () => {
    const mapped = mapAuthenticityToAssessment(
      {
        status: 'NEEDS_MANUAL_REVIEW',
        ai_generated_prob: 0.0,
        tampered_prob: 0.34,
        models: {
          'hf-ai-image-detector': { predicted_class: 'REAL', confidence: 1.0 },
          'v4-casia-infra-ft-gpu': { predicted_class: 'original', confidence: 0.66 },
        },
        anomaly_regions: [
          {
            id: 'copymove-target-1',
            grid_ref: 'Blok E5-G8 (Bawah-Kanan)',
            sector: 'Bawah-Kanan',
            x_pct: 58.4,
            y_pct: 50.0,
            w_pct: 17.1,
            h_pct: 37.8,
            area_pct: 6.5,
            anomaly_score: 0.95,
            z_score: 5.5,
            description: 'Indikasi duplikasi patch / clone-stamp lokal (12 blok identik, kemiripan NCC 99.7%).',
          },
        ],
        local_forensics: {
          copy_move: {
            detected: true,
            score: 0.95,
            matched_pairs: 12,
            mean_similarity: 0.997,
            mean_mae: 2.6,
          },
          multi_quality_ela: { score: 0.64, peak_z: 2.5, divergence_z: 1.4, triggered: true },
          noise_floor: { score: 0.0, triggered: false, anomaly_type: 'NORMAL', roi_noise_ratio: 1.02 },
          combined_score: 0.95,
          triggered: true,
          triggered_signals: ['COPY_MOVE_CLONE_DETECTED', 'MULTI_QUALITY_ELA_ANOMALY'],
          summary_reasons: ['Deteksi copy-move/clone-stamp lokal menemukan 12 pasang blok bertekstur identik (kemiripan 99.7%).'],
        },
      },
      ['CAMERA_EXIF_PRESENT']
    );

    expect(mapped.assessment).toBe('NEEDS_MANUAL_REVIEW');
    expect(mapped.imageAnalysisLabel).toBe('Needs Manual Review');
    expect(mapped.indicatorMode).toBe('LOCAL_ANOMALY_BOXES');
    expect(mapped.anomalyRegions.length).toBeGreaterThan(0);
    expect(mapped.localForensics?.triggered).toBe(true);

    const decision = evaluateVerificationGate({
      description: 'Jalan berlubang besar di depan pasar induk',
      category: 'ROAD',
      locationConsistency: 'CONSISTENT',
      overallAiAssessment: mapped.assessment,
      hasAiMetadata: false,
      hasCameraExif: true,
      missingCameraExif: false,
      tamperedProb: 0.34,
      hasLocalForensicAnomaly: true,
      localForensicSummary: mapped.localForensics?.summary_reasons.join(' '),
      maxVisionConfidence: 0.82,
      confirmedDamageCount: 1,
    });

    // Must hold for manual review, NEVER auto-reject from supporting forensic signal alone
    expect(decision.contentConsistency).toBe('NEEDS_MANUAL_REVIEW');
    expect(decision.gateAction).toBe('AUTO_HOLD');
    expect(decision.gateAction).not.toBe('AUTO_REJECT');
    expect(decision.targetReportStatus).toBe('NEEDS_REVIEW');

    const quality = evaluateEvidenceQuality({
      evidenceCount: 1,
      allEvidenceValid: true,
      hasDuplicates: false,
      overallAiAssessment: mapped.assessment,
      maxFileSize: 200000,
      maxImageDimension: 1200,
      hasCameraExif: true,
      missingCameraExif: false,
      maxTamperedProb: 0.34,
      maxVisionConfidence: 0.82,
      visionDetectionCount: 1,
      contentConsistency: decision.contentConsistency,
      hasLocalForensicAnomaly: true,
    });
    expect(quality).toBe('MEDIUM');
  });

  it('escalates MJ-2026-982489 clone-stamp + ELA profile (tampered_prob 57.9%, no EXIF) to NEEDS_MANUAL_REVIEW + AUTO_HOLD without AUTO_REJECT', () => {
    const mapped = mapAuthenticityToAssessment(
      {
        status: 'NEEDS_MANUAL_REVIEW',
        ai_generated_prob: 0.4531,
        tampered_prob: 0.5788,
        models: {
          'hf-ai-image-detector': { predicted_class: 'REAL', confidence: 0.5469 },
          'v4-casia-infra-ft-gpu': { predicted_class: 'tampered', confidence: 0.5788 },
        },
        anomaly_regions: [
          {
            id: 'copymove-target-1',
            grid_ref: 'Blok D6-F8 (Bawah-Tengah)',
            sector: 'Bawah-Tengah',
            x_pct: 47.5,
            y_pct: 71.5,
            w_pct: 20.7,
            h_pct: 18.6,
            area_pct: 3.9,
            anomaly_score: 0.97,
            z_score: 6.3,
            description: 'Indikasi duplikasi clone-stamp pada area target (37 titik kunci berkorespondensi di ROI).',
          },
        ],
        local_forensics: {
          copy_move: {
            detected: true,
            score: 0.975,
            matched_pairs: 37,
            dominant_shift_pct: [1.2, 11.6],
            mean_similarity: 0.7598,
            near_damage_roi: true,
            method: 'sift_translation',
          },
          multi_quality_ela: {
            score: 0.6343,
            peak_z: 2.9,
            divergence_z: 1.08,
            roi_ela_ratio: 1.052,
            triggered: true,
          },
          noise_floor: {
            score: 0.0,
            triggered: false,
            anomaly_type: 'NORMAL',
            roi_noise_ratio: 1.27,
            max_grid_ratio: 1.7,
          },
          combined_score: 0.975,
          triggered: true,
          triggered_signals: ['COPY_MOVE_CLONE_DETECTED', 'MULTI_QUALITY_ELA_ANOMALY'],
          summary_reasons: [
            'Deteksi copy-move/clone-stamp lokal menemukan 37 pasang blok bertekstur identik (kemiripan 76.0%).',
            'Multi-quality ELA (Q95/Q85/Q75) mencatat anomali residual kompresi (2.9σ, divergensi 1.1σ).',
          ],
        },
      },
      ['MISSING_CAMERA_EXIF']
    );

    expect(mapped.assessment).toBe('NEEDS_MANUAL_REVIEW');
    expect(mapped.imageAnalysisLabel).toBe('Needs Manual Review');
    expect(mapped.imageAnalysisLabel).not.toBe('Original Image / No Manipulation');
    expect(mapped.indicatorMode).toBe('LOCAL_ANOMALY_BOXES');
    expect(mapped.anomalyRegions.length).toBeGreaterThan(0);

    const decision = evaluateVerificationGate({
      description: 'jalanya rusak',
      category: 'ROAD',
      locationConsistency: 'CONSISTENT',
      overallAiAssessment: mapped.assessment,
      hasAiMetadata: false,
      hasCameraExif: false,
      missingCameraExif: true,
      tamperedProb: 0.5788,
      hasLocalForensicAnomaly: true,
      localForensicSummary: mapped.localForensics?.summary_reasons.join(' '),
      maxVisionConfidence: 0.6675,
      confirmedDamageCount: 1,
    });

    expect(decision.contentConsistency).toBe('NEEDS_MANUAL_REVIEW');
    expect(decision.contentConsistency).not.toBe('CONSISTENT');
    expect(decision.gateAction).toBe('AUTO_HOLD');
    expect(decision.gateAction).not.toBe('AUTO_REJECT');
    expect(decision.targetReportStatus).toBe('NEEDS_REVIEW');
  });

  it('escalates medium local forensic anomaly (combined_score >= 0.45) when camera EXIF is missing', () => {
    const mapped = mapAuthenticityToAssessment(
      {
        status: 'LIKELY_AUTHENTIC',
        ai_generated_prob: 0.05,
        tampered_prob: 0.42,
        local_forensics: {
          copy_move: { detected: false, score: 0.0, matched_pairs: 0 },
          multi_quality_ela: { score: 0.49, peak_z: 2.55, divergence_z: 0.98, triggered: false },
          noise_floor: { score: 0.46, triggered: false, anomaly_type: 'NORMAL' },
          combined_score: 0.48,
          triggered: false,
          triggered_signals: [],
          summary_reasons: ['Elevasi residual kompresi & noise floor lokal menengah.'],
        },
      },
      ['MISSING_CAMERA_EXIF']
    );

    expect(mapped.assessment).toBe('NEEDS_MANUAL_REVIEW');
    expect(mapped.indicatorMode).toBe('LOCAL_ANOMALY_BOXES');
  });

  it('keeps DRAINAGE Auto-Hold at NEEDS_REVIEW while preserving advisory SDA routing and decoupling No-EXIF evidence quality from drainage risk (MJ-2026-850712 profile)', () => {
    const weakDetections = [
      { class: 'Flood', confidence: 0.56, model: 'v3-flood-segmentation-to-detect', boundingBox: { x1: 18, y1: 9, x2: 445, y2: 447 } },
      { class: 'flood', confidence: 0.40, model: 'v2-flood-detection', boundingBox: { x1: 163, y1: 1, x2: 326, y2: 317 } },
    ];

    const decision = evaluateVerificationGate({
      description: 'selokan mampet',
      category: 'DRAINAGE',
      subcategory: 'CLOGGED_DRAINAGE',
      locationConsistency: 'CONSISTENT',
      overallAiAssessment: 'LIKELY_AUTHENTIC',
      hasAiMetadata: false,
      hasCameraExif: false,
      missingCameraExif: true,
      tamperedProb: 0.3328,
      maxVisionConfidence: 0.56,
      confirmedDamageCount: 0,
      weakDetections,
      visualContext: {
        status: 'WEAK_CANDIDATE_DETECTED',
        is_out_of_context: false,
        max_damage_confidence: 0.56,
        confirmed_damage_count: 0,
        models_evaluated: [
          'v3-flood-segmentation-to-detect',
          'v2-flood-detection',
          'v1-banjir-kota',
          'v6-water-puddles',
          'v2-grouped-gpu-30ep',
        ],
      },
      hasDuplicates: false,
      allEvidenceValid: true,
      evidenceCount: 1,
    });

    expect(decision.gateAction).toBe('AUTO_HOLD');
    expect(decision.targetReportStatus).toBe('NEEDS_REVIEW');
    expect(decision.contentConsistency).toBe('NEEDS_MANUAL_REVIEW');
    expect(decision.blockAutoRouting).toBe(true);
    expect(decision.advisoryRoutingOnly).toBe(true);
    expect(decision.advisoryRoutingAgency).toContain('Sumber Daya Air (SDA)');
    expect(decision.preserveDrainageRisk).toBe(true);
    expect(decision.blockMediumHighRisk).toBe(false);
    expect(decision.consistentWeakDetections).toHaveLength(2);
    expect(decision.weakEvidenceSummary).toContain('Flood 56%');
    expect(decision.weakEvidenceSummary).toContain('flood 40%');

    // Evidence quality still degrades independently due to missing EXIF & < 60% confidence
    const quality = evaluateEvidenceQuality({
      evidenceCount: 1,
      allEvidenceValid: true,
      hasDuplicates: false,
      overallAiAssessment: 'LIKELY_AUTHENTIC',
      maxFileSize: 48000,
      maxImageDimension: 447,
      hasCameraExif: false,
      missingCameraExif: true,
      maxVisionConfidence: 0.56,
      visionDetectionCount: 0,
      contentConsistency: decision.contentConsistency,
    });
    expect(quality).toBe('LOW');
  });

  it('prevents false-positive single-bird OOC AUTO_REJECT on SIDEWALK and routes to NEEDS_REVIEW / AUTO_HOLD with advisory agency (MJ-2026-197838 profile)', () => {
    const decision = evaluateVerificationGate({
      description: 'trotoar kehalang pohon dan gulungan kabel di jalur tactile paving',
      category: 'SIDEWALK',
      subcategory: 'BLOCKED_SIDEWALK',
      locationConsistency: 'CONSISTENT',
      overallAiAssessment: 'POTENTIALLY_EDITED',
      hasAiMetadata: false,
      hasCameraExif: false,
      missingCameraExif: true,
      tamperedProb: 0.7888,
      maxVisionConfidence: 0.6803,
      confirmedDamageCount: 1,
      visualContext: {
        status: 'OUT_OF_CONTEXT',
        is_out_of_context: true,
        reason: 'Foto didominasi objek non-infrastruktur (bird) di luar konteks laporan fasilitas/jalan (confidence kerusakan maks. 68%).',
        negative_objects: [{ class: 'bird', confidence: 0.5348, area_ratio: 0.3295, source_model: 'yolo11n.pt' }],
        street_context_objects: [{ class: 'car', confidence: 0.8901, source_model: 'yolo11n.pt' }],
        max_damage_confidence: 0.6803,
        confirmed_damage_count: 1,
      },
      hasDuplicates: false,
      allEvidenceValid: true,
      evidenceCount: 1,
    });

    expect(decision.contentConsistency).toBe('NEEDS_MANUAL_REVIEW');
    expect(decision.contentConsistency).not.toBe('OUT_OF_CONTEXT');
    expect(decision.gateAction).toBe('AUTO_HOLD');
    expect(decision.gateAction).not.toBe('AUTO_REJECT');
    expect(decision.targetReportStatus).toBe('NEEDS_REVIEW');
    expect(decision.suppressedFalsePositiveOoc).toBe(true);
    expect(decision.advisoryRoutingOnly).toBe(true);
    expect(decision.advisoryRoutingAgency).toContain('Dinas Bina Marga - Bidang Kelengkapan Jalan & Trotoar');
    expect(decision.gateReasons.some((r) => r.toLowerCase().includes('hambatan fisik'))).toBe(true);

    // Genuine multi-class non-infrastructure (e.g., bird + cat indoor) on SIDEWALK must STILL AUTO_REJECT
    const genuineOoc = evaluateVerificationGate({
      description: 'trotoar rusak di depan gang',
      category: 'SIDEWALK',
      locationConsistency: 'CONSISTENT',
      overallAiAssessment: 'LIKELY_AUTHENTIC',
      hasAiMetadata: false,
      hasCameraExif: false,
      missingCameraExif: true,
      maxVisionConfidence: 0.25,
      confirmedDamageCount: 0,
      visualContext: {
        status: 'OUT_OF_CONTEXT',
        is_out_of_context: true,
        reason: 'Foto didominasi objek non-infrastruktur (bird, cat) di luar konteks.',
        negative_objects: [
          { class: 'bird', confidence: 0.85, area_ratio: 0.22 },
          { class: 'cat', confidence: 0.82, area_ratio: 0.25 },
        ],
        max_damage_confidence: 0.25,
        confirmed_damage_count: 0,
      },
    });
    expect(genuineOoc.contentConsistency).toBe('OUT_OF_CONTEXT');
    expect(genuineOoc.gateAction).toBe('AUTO_REJECT');
    expect(genuineOoc.suppressedFalsePositiveOoc).toBe(false);

    // Clear OOC (food, selfie, screenshot/screen) must STILL trigger OUT_OF_CONTEXT + AUTO_REJECT
    for (const oocCase of [
      { label: 'food', neg: [{ class: 'pizza', confidence: 0.88, area_ratio: 0.42 }] },
      { label: 'selfie', neg: [{ class: 'person', confidence: 0.91, area_ratio: 0.48 }] },
      { label: 'screenshot', neg: [{ class: 'laptop', confidence: 0.84, area_ratio: 0.36 }] },
    ]) {
      const oocDecision = evaluateVerificationGate({
        description: 'trotoar rusak di depan rumah',
        category: 'SIDEWALK',
        locationConsistency: 'CONSISTENT',
        overallAiAssessment: 'LIKELY_AUTHENTIC',
        hasAiMetadata: false,
        hasCameraExif: false,
        missingCameraExif: true,
        maxVisionConfidence: 0.2,
        confirmedDamageCount: 0,
        visualContext: {
          status: 'OUT_OF_CONTEXT',
          is_out_of_context: true,
          reason: `Foto didominasi objek non-infrastruktur (${oocCase.label}).`,
          negative_objects: oocCase.neg,
          max_damage_confidence: 0.2,
          confirmed_damage_count: 0,
        },
      });
      expect(oocDecision.contentConsistency).toBe('OUT_OF_CONTEXT');
      expect(oocDecision.gateAction).toBe('AUTO_REJECT');
    }
  });

  it('requires dual confirmation when v4-casia-infra-ft-gpu tampered_prob < 0.45 so repeating textures (PJU cables, tactile tiles, sky ELA) do not trigger aggressive Clone-Stamp badge', () => {
    // Case A: Repeating PJU cables (block_16x16 + ELA div_z=0.50 < 1.0, tampered_prob=0.2714 < 0.45) -> MJ-2026-816950
    const pjuMapped = mapAuthenticityToAssessment(
      {
        status: 'NEEDS_MANUAL_REVIEW',
        ai_generated_prob: 0.0507,
        tampered_prob: 0.2714,
        local_forensics: {
          copy_move: { detected: true, score: 0.98, matched_pairs: 51, mean_similarity: 0.993, method: 'block_16x16' },
          multi_quality_ela: { score: 0.88, peak_z: 3.47, divergence_z: 0.50, triggered: true },
          noise_floor: { score: 0, triggered: false, anomaly_type: 'NORMAL' },
          combined_score: 0.98,
          triggered: true,
          triggered_signals: ['COPY_MOVE_CLONE_DETECTED', 'MULTI_QUALITY_ELA_ANOMALY'],
          summary_reasons: ['Blok berulang pada kabel PJU.'],
        },
      },
      ['MISSING_CAMERA_EXIF']
    );
    expect(pjuMapped.assessment).toBe('LIKELY_AUTHENTIC');
    expect(pjuMapped.imageAnalysisSublabel).not.toContain('Clone-Stamp');

    // Case B: Repeating tactile tiles on sidewalk (sift 7 pts, ELA=false, NF=false, tampered_prob=0.4235 < 0.45) -> MJ-2026-261915
    const tileMapped = mapAuthenticityToAssessment(
      {
        status: 'NEEDS_MANUAL_REVIEW',
        ai_generated_prob: 0.0107,
        tampered_prob: 0.4235,
        local_forensics: {
          copy_move: { detected: true, score: 0.702, matched_pairs: 7, mean_similarity: 0.575, method: 'sift_rotated_or_scaled' },
          multi_quality_ela: { score: 0.178, peak_z: 2.46, divergence_z: 0.98, triggered: false },
          noise_floor: { score: 0, triggered: false, anomaly_type: 'NORMAL' },
          combined_score: 0.702,
          triggered: true,
          triggered_signals: ['COPY_MOVE_CLONE_DETECTED'],
          summary_reasons: ['Pola ubin berulang.'],
        },
      },
      ['MISSING_CAMERA_EXIF']
    );
    expect(tileMapped.assessment).toBe('LIKELY_AUTHENTIC');
    expect(tileMapped.imageAnalysisSublabel).not.toContain('Clone-Stamp');

    // Case C: Single ELA deviation only (copy_move=false, NF=false, tampered_prob=0.3921 < 0.45) -> MJ-2026-635057
    const elaOnlyMapped = mapAuthenticityToAssessment(
      {
        status: 'NEEDS_MANUAL_REVIEW',
        ai_generated_prob: 0.214,
        tampered_prob: 0.3921,
        local_forensics: {
          copy_move: { detected: false, score: 0, matched_pairs: 0 },
          multi_quality_ela: { score: 0.95, peak_z: 2.99, divergence_z: 3.29, triggered: true },
          noise_floor: { score: 0, triggered: false, anomaly_type: 'NORMAL' },
          combined_score: 0.95,
          triggered: true,
          triggered_signals: ['MULTI_QUALITY_ELA_ANOMALY'],
          summary_reasons: ['Deviasi ELA tunggal pada atap halte.'],
        },
      },
      ['MISSING_CAMERA_EXIF']
    );
    expect(elaOnlyMapped.assessment).toBe('LIKELY_AUTHENTIC');
  });

  it('builds dynamic GATE AUTO HOLD reasons citing ONLY actually triggered forensic signals and provides advisoryRecommendations on valid AUTO_HOLD', () => {
    const elaOnlyHold = evaluateVerificationGate({
      description: 'halte rusak di jalan utama',
      category: 'PUBLIC_FACILITY',
      locationConsistency: 'CONSISTENT',
      overallAiAssessment: 'NEEDS_MANUAL_REVIEW',
      hasAiMetadata: false,
      hasCameraExif: false,
      missingCameraExif: true,
      tamperedProb: 0.52,
      hasLocalForensicAnomaly: true,
      localForensicSignals: ['MULTI_QUALITY_ELA_ANOMALY'],
      localForensicSummary: 'Multi-quality ELA mencatat anomali residual kompresi (3.0σ, divergensi 3.3σ).',
      maxVisionConfidence: 0.54,
      confirmedDamageCount: 0,
      weakDetections: [{ class: 'damaged bus stop', confidence: 0.54, model: 'v3-cos40007-gpu' }],
    });

    expect(elaOnlyHold.gateAction).toBe('AUTO_HOLD');
    expect(elaOnlyHold.activeLocalForensicSignals).toEqual(['MULTI_QUALITY_ELA_ANOMALY']);
    const joinedReasons = elaOnlyHold.gateReasons.join(' ');
    expect(joinedReasons).toContain('Multi-Quality ELA');
    expect(joinedReasons).not.toContain('copy-move/ELA/noise floor');
    expect(joinedReasons).not.toContain('Copy-Move / Clone-Stamp');
    expect(joinedReasons).not.toContain('Noise Floor');
    expect(elaOnlyHold.advisoryRecommendations.length).toBeGreaterThan(0);
    expect(elaOnlyHold.advisoryRoutingOnly).toBe(true);
  });

  it('preserves AI_METADATA_DETECTED override even when local forensics is normal', () => {
    const mapped = mapAuthenticityToAssessment(
      {
        status: 'LIKELY_AUTHENTIC',
        ai_generated_prob: 0.02,
        tampered_prob: 0.12,
        local_forensics: {
          combined_score: 0.1,
          triggered: false,
          triggered_signals: [],
          summary_reasons: [],
        },
      },
      ['MISSING_CAMERA_EXIF', 'AI_METADATA_DETECTED']
    );

    expect(mapped.assessment).toBe('SUSPECTED_AI_GENERATED');
    expect(mapped.indicatorMode).toBe('FULL_FRAME_AI');
  });
});
