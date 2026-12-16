import { normalizeCategory, runYoloInferenceDetailed } from './yoloAdapter';
import { assessRisk } from '../risk/assessor';
import { runSmartRouting } from '../routing/router';
import { evaluateTextQuality } from '../validation/contentValidator';
import { execFileSync } from 'child_process';
import fs from 'fs';
import assert from 'assert';
import path from 'path';

async function runTests() {
  console.log('--- STARTING YOLO ADAPTER & RISK PIPELINE TESTS ---');
  let passed = 0;
  let failed = 0;

  const runTest = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
      console.log(`✅ PASS: ${name}`);
      passed++;
    } catch (e: any) {
      console.error(`❌ FAIL: ${name}`);
      console.error(e);
      failed++;
    }
  };

  const sampleImagePath = path.resolve(__dirname, '../../test-images/road-test.jpg');
  const invalidPath = path.resolve(__dirname, '../../../../invalid_dummy_do_not_create.jpg');

  // 1. Category normalization should prioritize explicit category code over street address keywords
  await runTest('Unit: normalizeCategory prioritizes explicit category over "Jalan" in address', async () => {
    assert.strictEqual(
      normalizeCategory('PUBLIC_FACILITY', 'Kerusakan parah di Jalan Merdeka Raya'),
      'PUBLIC_FACILITY'
    );
    assert.strictEqual(
      normalizeCategory('TRAFFIC', 'Rusak di simpang Jalan Sudirman'),
      'TRAFFIC_SIGN'
    );
    assert.strictEqual(
      normalizeCategory('SIDEWALK', 'Ubin pecah di Jalan Thamrin'),
      'SIDEWALK'
    );
    assert.strictEqual(
      normalizeCategory('ROAD', 'Lubang besar membahayakan pengendara'),
      'INFRASTRUCTURE'
    );
  });

  // 2. Risk assessment differentiates LOW, MEDIUM, HIGH, CRITICAL and respects authenticity
  await runTest('Unit: assessRisk differentiates risk tiers and authenticity gates', async () => {
    const lowRes = assessRisk(
      'Cat marka sedikit pudar',
      'ROAD',
      [{ model: 'YOLO', model_version: '11n', class: 'Repair', confidence: 0.55, bounding_box: { x1: 0, y1: 0, x2: 50, y2: 50 }, inference_status: 'SUCCESS' }],
      { status: 'LIKELY_AUTHENTIC', ai_generated_prob: 0.01, tampered_prob: 0.02 }
    );
    assert.strictEqual(lowRes.risk, 'LOW');
    assert.strictEqual(lowRes.priority, 'P4');

    const medRes = assessRisk(
      'Ada retakan pada jalan',
      'ROAD',
      [{ model: 'YOLO', model_version: '11n', class: 'Crack', confidence: 0.65, bounding_box: { x1: 0, y1: 0, x2: 120, y2: 120 }, inference_status: 'SUCCESS' }],
      { status: 'LIKELY_AUTHENTIC', ai_generated_prob: 0.01, tampered_prob: 0.05 }
    );
    assert.strictEqual(medRes.risk, 'MEDIUM');
    assert.strictEqual(medRes.priority, 'P3');

    const highRes = assessRisk(
      'Banjir menutup ruas jalan utama',
      'DRAINAGE',
      [{ model: 'YOLO', model_version: '11n', class: 'flood', confidence: 0.85, bounding_box: { x1: 0, y1: 0, x2: 600, y2: 400 }, inference_status: 'SUCCESS' }],
      { status: 'LIKELY_AUTHENTIC', ai_generated_prob: 0.0, tampered_prob: 0.05 }
    );
    assert(highRes.risk === 'HIGH' || highRes.risk === 'CRITICAL', `Expected HIGH/CRITICAL, got ${highRes.risk}`);

    const criticalRes = assessRisk(
      'Jalan ambles dan tutup gorong-gorong hilang menyebabkan kecelakaan',
      'PUBLIC_FACILITY',
      [{ model: 'YOLO', model_version: '11n', class: 'DAMAGED - MISSING MANHOLE COVERS', confidence: 0.92, bounding_box: { x1: 0, y1: 0, x2: 800, y2: 800 }, inference_status: 'SUCCESS' }],
      { status: 'LIKELY_AUTHENTIC', ai_generated_prob: 0.0, tampered_prob: 0.01 }
    );
    assert.strictEqual(criticalRes.risk, 'CRITICAL');
    assert.strictEqual(criticalRes.priority, 'P1');

    const fakeAiRes = assessRisk(
      'Jalan ambles parah',
      'ROAD',
      [{ model: 'YOLO', model_version: '11n', class: 'Pothole', confidence: 0.90, bounding_box: { x1: 0, y1: 0, x2: 500, y2: 500 }, inference_status: 'SUCCESS' }],
      { status: 'SUSPECTED_AI_GENERATED', ai_generated_prob: 0.96, tampered_prob: 0.10 }
    );
    assert.strictEqual(fakeAiRes.risk, 'LOW');
    assert.strictEqual(fakeAiRes.priority, 'P4');
    assert.strictEqual(fakeAiRes.blockedRouting, true);
  });

  // 2b. Anti-spam & non-infrastructure negative context gates
  await runTest('Unit: Gibberish text + low confidence (~48%) or OUT_OF_CONTEXT selfie is rejected without routing', async () => {
    const gibberishEval = evaluateTextQuality('afasgasgsg', 'ROAD');
    assert.strictEqual(gibberishEval.quality, 'LOW_QUALITY');
    assert.strictEqual(gibberishEval.isGibberish, true);

    const lowConfGibberish = assessRisk(
      'afasgasgsg',
      'ROAD',
      [{ model: 'YOLO', model_version: '11n', class: 'Crack', confidence: 0.48, bounding_box: { x1: 0, y1: 0, x2: 200, y2: 200 }, inference_status: 'SUCCESS' }],
      { status: 'LIKELY_AUTHENTIC', ai_generated_prob: 0.01, tampered_prob: 0.05 }
    );
    assert.strictEqual(lowConfGibberish.risk, 'UNDETERMINED');
    assert.strictEqual(lowConfGibberish.priority, 'UNASSIGNED');
    assert.strictEqual(lowConfGibberish.blockedRouting, true);
    assert.strictEqual(lowConfGibberish.gateAction, 'AUTO_REJECT');
    assert.strictEqual(lowConfGibberish.recommendations.length, 0);
    assert.strictEqual(
      runSmartRouting('test', lowConfGibberish.risk, -6.2, 106.8, 'ROAD', Boolean(lowConfGibberish.blockedRouting)),
      null
    );

    const selfieOutOfContext = assessRisk(
      'Jalan rusak parah di depan rumah',
      'ROAD',
      [{ model: 'YOLO', model_version: '11n', class: 'Pothole', confidence: 0.48, bounding_box: { x1: 0, y1: 0, x2: 200, y2: 200 }, inference_status: 'SUCCESS' }],
      { status: 'LIKELY_AUTHENTIC', ai_generated_prob: 0.0, tampered_prob: 0.02 },
      null,
      {
        status: 'OUT_OF_CONTEXT',
        is_out_of_context: true,
        reason: 'Foto didominasi objek orang/potret/selfie (45% area citra)',
        max_damage_confidence: 0.48,
        confirmed_damage_count: 0,
      }
    );
    assert.strictEqual(selfieOutOfContext.risk, 'UNDETERMINED');
    assert.strictEqual(selfieOutOfContext.priority, 'UNASSIGNED');
    assert.strictEqual(selfieOutOfContext.blockedRouting, true);
    assert.strictEqual(selfieOutOfContext.gateAction, 'AUTO_REJECT');
    assert.strictEqual(selfieOutOfContext.recommendations.length, 0);

    // Valid description + weak 48% detection (below 0.60 claim threshold) must NOT promote to MEDIUM/HIGH
    const weakValid = assessRisk(
      'Jalan retak di dekat pasar',
      'ROAD',
      [{ model: 'YOLO', model_version: '11n', class: 'Crack', confidence: 0.48, bounding_box: { x1: 0, y1: 0, x2: 200, y2: 200 }, inference_status: 'SUCCESS' }],
      { status: 'LIKELY_AUTHENTIC', ai_generated_prob: 0.0, tampered_prob: 0.02 }
    );
    assert.strictEqual(weakValid.risk, 'LOW');
    assert.strictEqual(weakValid.priority, 'P4');
  });

  // 2c. Portrait + vegetation background (max_person_ratio ~0.18, vegetation_ratio ~0.48) with "Jalan rusak" -> OUT_OF_CONTEXT & AUTO_REJECT
  await runTest('Unit: Portrait + nature/vegetation (~0.18 person, ~0.48 veg) with "Jalan rusak" triggers OUT_OF_CONTEXT and AUTO_REJECT', async () => {
    const pyCandidates = [
      path.resolve(__dirname, '../../.venv-yolo-gpu/Scripts/python.exe'),
      path.resolve(__dirname, '../../.venv-yolo/Scripts/python.exe'),
      path.resolve(__dirname, '../../.venv/Scripts/python.exe'),
    ];
    const pythonPath = pyCandidates.find((p) => fs.existsSync(p));
    assert(pythonPath, 'Python venv executable must exist to test yolo_inference.py negative context rules');

    const aiModelsDir = path.resolve(__dirname, '../../../AI/models').replace(/\\/g, '/');
    const pyCode = [
      'import json, sys',
      `sys.path.insert(0, "${aiModelsDir}")`,
      'from yolo_inference import evaluate_negative_context_signals',
      'portrait_veg = evaluate_negative_context_signals(',
      '  max_person_ratio=0.18, total_person_ratio=0.18, non_infra_ratio=0.0, non_infra_labels=[],',
      '  negative_objects=[{"class": "person", "confidence": 0.87, "area_ratio": 0.18}],',
      '  nature={"sky_ratio": 0.10, "vegetation_ratio": 0.48, "neutral_surface_ratio": 0.24},',
      '  max_damage_conf=0.48, confirmed_count=0, claim_min_conf=0.60',
      ')',
      'small_person_veg = evaluate_negative_context_signals(',
      '  max_person_ratio=0.09, total_person_ratio=0.09, non_infra_ratio=0.0, non_infra_labels=[],',
      '  negative_objects=[{"class": "person", "confidence": 0.82, "area_ratio": 0.09}],',
      '  nature={"sky_ratio": 0.08, "vegetation_ratio": 0.42, "neutral_surface_ratio": 0.28},',
      '  max_damage_conf=0.52, confirmed_count=0, claim_min_conf=0.60',
      ')',
      'waterfall_scene = evaluate_negative_context_signals(',
      '  max_person_ratio=0.0, total_person_ratio=0.0, non_infra_ratio=0.0, non_infra_labels=[],',
      '  negative_objects=[],',
      '  nature={"sky_ratio": 0.08, "vegetation_ratio": 0.45, "neutral_surface_ratio": 0.30},',
      '  max_damage_conf=0.45, confirmed_count=0, claim_min_conf=0.60',
      ')',
      'print(json.dumps({"portrait_veg": portrait_veg, "small_person_veg": small_person_veg, "waterfall_scene": waterfall_scene}))',
    ].join('\n');

    const rawOut = execFileSync(pythonPath!, ['-c', pyCode], { encoding: 'utf8' });
    const lines = rawOut.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('{'));
    const pyRes = JSON.parse(lines[lines.length - 1]);

    assert.strictEqual(pyRes.portrait_veg.status, 'OUT_OF_CONTEXT');
    assert.strictEqual(pyRes.portrait_veg.is_out_of_context, true);
    assert.strictEqual(pyRes.small_person_veg.status, 'OUT_OF_CONTEXT');
    assert.strictEqual(pyRes.small_person_veg.is_out_of_context, true);
    assert.strictEqual(pyRes.waterfall_scene.status, 'OUT_OF_CONTEXT');
    assert.strictEqual(pyRes.waterfall_scene.is_out_of_context, true);

    const riskRes = assessRisk(
      'Jalan rusak',
      'ROAD',
      [{ model: 'YOLO', model_version: '11n', class: 'Crack', confidence: 0.48, bounding_box: { x1: 0, y1: 0, x2: 180, y2: 180 }, inference_status: 'SUCCESS' }],
      { status: 'LIKELY_AUTHENTIC', ai_generated_prob: 0.01, tampered_prob: 0.04 },
      null,
      pyRes.portrait_veg
    );
    assert.strictEqual(riskRes.risk, 'UNDETERMINED');
    assert.strictEqual(riskRes.priority, 'UNASSIGNED');
    assert.strictEqual(riskRes.blockedRouting, true);
    assert.strictEqual(riskRes.gateAction, 'AUTO_REJECT');
    assert.strictEqual(riskRes.recommendations.length, 0);
    assert.strictEqual(
      runSmartRouting('Jalan rusak', riskRes.risk, -6.2, 106.8, 'ROAD', Boolean(riskRes.blockedRouting)),
      null
    );
  });

  // 3. Invalid image input should throw error
  await runTest('Integration: Non-existent image rejects with ERROR/FAILED', async () => {
    try {
      await runYoloInferenceDetailed(invalidPath, 'DRAINAGE', 'test');
      assert.fail('Should have thrown an error');
    } catch (e: any) {
      assert(e.message.includes('ERROR') || e.message.includes('FAILED'), `Unexpected error message: ${e.message}`);
    }
  });

  // 4. Real image inference returns both detections array and authenticity object
  await runTest('Integration: Real image returns detections and valid authenticity assessment', async () => {
    const out = await runYoloInferenceDetailed(sampleImagePath, 'ROAD', 'Jalan berlubang');
    assert(Array.isArray(out.detections), 'detections should be an array');
    assert(out.authenticity !== null && typeof out.authenticity === 'object', 'authenticity object must be present');
    assert(
      [
        'LIKELY_AUTHENTIC',
        'NEEDS_MANUAL_REVIEW',
        'SUSPECTED_AI_GENERATED',
        'SUSPECTED_TAMPERED',
        'SUSPECTED_AI_AND_TAMPERED',
      ].includes(out.authenticity!.status),
      `Unexpected authenticity status: ${out.authenticity?.status}`
    );
  });

  console.log(`\n--- TEST RESULTS: ${passed} PASS, ${failed} FAIL ---`);
  if (failed > 0) process.exit(1);
}

runTests();
