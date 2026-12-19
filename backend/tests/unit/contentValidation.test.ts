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
});
