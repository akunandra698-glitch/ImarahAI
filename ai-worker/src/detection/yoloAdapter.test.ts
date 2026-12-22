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

  // 2d. Synthetic clone-stamp / copy-move & smooth inpainting local forensics unit test (no false positive on real road photo)
  await runTest('Unit: Synthetic clone-stamp/copy-move triggers NEEDS_MANUAL_REVIEW + anomaly boxes without AUTO_REJECT', async () => {
    const pyCandidates = [
      path.resolve(__dirname, '../../.venv-yolo-gpu/Scripts/python.exe'),
      path.resolve(__dirname, '../../.venv-yolo/Scripts/python.exe'),
      path.resolve(__dirname, '../../.venv/Scripts/python.exe'),
    ];
    const pythonPath = pyCandidates.find((p) => fs.existsSync(p));
    assert(pythonPath, 'Python venv executable must exist to test local manipulation forensics');

    const aiModelsDir = path.resolve(__dirname, '../../../AI/models').replace(/\\/g, '/');
    const cleanSample = sampleImagePath.replace(/\\/g, '/');
    const pyCode = [
      'import json, os, sys, tempfile',
      'import numpy as np',
      'from PIL import Image, ImageFilter',
      `sys.path.insert(0, "${aiModelsDir}")`,
      'from yolo_inference import compute_local_manipulation_signals',
      `real_res = compute_local_manipulation_signals("${cleanSample}")`,
      'with tempfile.TemporaryDirectory() as td:',
      `    img = Image.open("${cleanSample}").convert("RGB")`,
      '    w, h = img.size',
      '    arr = np.asarray(img).copy()',
      '    sy, sx = int(h * 0.45), int(w * 0.11)',
      '    dy, dx = int(h * 0.48), int(w * 0.54)',
      '    pw = min(max(70, w // 4), w - sx - 2, w - dx - 2)',
      '    ph = min(max(60, h // 4), h - sy - 2, h - dy - 2)',
      '    arr[dy:dy+ph, dx:dx+pw] = arr[sy:sy+ph, sx:sx+pw]',
      '    cm_path = os.path.join(td, "clone_stamp.jpg")',
      '    Image.fromarray(arr).save(cm_path, "JPEG", quality=92)',
      '    cm_res = compute_local_manipulation_signals(cm_path)',
      '    inp = img.copy()',
      '    patch = inp.crop((dx, dy, dx+pw, dy+ph)).filter(ImageFilter.GaussianBlur(radius=4.5))',
      '    inp.paste(patch, (dx, dy))',
      '    inp_path = os.path.join(td, "inpaint.jpg")',
      '    inp.save(inp_path, "JPEG", quality=92)',
      '    inp_res = compute_local_manipulation_signals(inp_path, damage_detections=[{"class": "pothole", "confidence": 0.75, "bounding_box": {"x1": dx, "y1": dy, "x2": dx+pw, "y2": dy+ph}}])',
      'print(json.dumps({"real": real_res, "clone": cm_res, "inpaint": inp_res}))',
    ].join('\n');

    const rawOut = execFileSync(pythonPath!, ['-c', pyCode], { encoding: 'utf8' });
    const lines = rawOut.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('{'));
    const res = JSON.parse(lines[lines.length - 1]);

    // Real road texture must stay clean (no false positive)
    assert.strictEqual(res.real.triggered, false, 'Authentic road-test.jpg must not false-trigger local forensics');
    assert.strictEqual(res.real.copy_move.detected, false);

    // Synthetic clone-stamp must be caught with anomaly block coordinates
    assert.strictEqual(res.clone.triggered, true, 'Clone-stamp image must trigger local forensics');
    assert.strictEqual(res.clone.copy_move.detected, true, 'Copy-move block-match must detect cloned patch');
    assert(res.clone.triggered_signals.includes('COPY_MOVE_CLONE_DETECTED'));
    assert(res.clone.anomaly_regions.length > 0, 'Clone-stamp detection must emit anomaly region coordinates');

    // Synthetic smooth inpainting inside ROI must trigger noise floor anomaly
    assert.strictEqual(res.inpaint.triggered, true, 'Smooth inpainting must trigger noise floor check');
    assert(res.inpaint.triggered_signals.includes('NOISE_FLOOR_ANOMALY'));

    // Single forensic review trigger must NOT AUTO_REJECT valid field report in assessRisk
    const riskRes = assessRisk(
      'Jalan berlubang besar di dekat pasar',
      'ROAD',
      [{ model: 'YOLO', model_version: '11n', class: 'Pothole', confidence: 0.80, bounding_box: { x1: 20, y1: 20, x2: 180, y2: 180 }, inference_status: 'SUCCESS' }],
      {
        status: 'NEEDS_MANUAL_REVIEW',
        ai_generated_prob: 0.0,
        tampered_prob: 0.35,
        local_forensics: res.clone,
        anomaly_regions: res.clone.anomaly_regions,
      }
    );
    assert.notStrictEqual(riskRes.gateAction, 'AUTO_REJECT', 'Single local forensic signal must not AUTO_REJECT');
    assert(riskRes.reasons.some((r) => r.includes('forensik lokal')), 'Reasons should cite supporting local forensics');
  });

  // 2e. Multi-scale SIFT + flipped & rotated (~8 deg) clone-stamp detection around ROI+30%
  await runTest('Unit: Flipped and lightly rotated clone-stamp near damage ROI triggers copy-move with anomaly boxes', async () => {
    const pyCandidates = [
      path.resolve(__dirname, '../../.venv-yolo-gpu/Scripts/python.exe'),
      path.resolve(__dirname, '../../.venv-yolo/Scripts/python.exe'),
      path.resolve(__dirname, '../../.venv/Scripts/python.exe'),
    ];
    const pythonPath = pyCandidates.find((p) => fs.existsSync(p));
    assert(pythonPath, 'Python venv executable must exist');

    const aiModelsDir = path.resolve(__dirname, '../../../AI/models').replace(/\\/g, '/');
    const pyCode = [
      'import json, os, sys, tempfile',
      'import numpy as np',
      'from PIL import Image, ImageDraw, ImageFilter',
      `sys.path.insert(0, "${aiModelsDir}")`,
      'from yolo_inference import compute_local_manipulation_signals',
      'rng = np.random.default_rng(42)',
      'h, w = 540, 800',
      'base = rng.integers(85, 135, size=(h, w, 3), dtype=np.uint8)',
      'img = Image.fromarray(base).filter(ImageFilter.GaussianBlur(radius=1.4))',
      'draw = ImageDraw.Draw(img)',
      'for i in range(500):',
      '    x = int(rng.integers(10, w - 30))',
      '    y = int(rng.integers(10, h - 30))',
      '    rw = int(rng.integers(5, 22))',
      '    rh = int(rng.integers(5, 20))',
      '    c = tuple(int(v) for v in rng.integers(30, 225, size=3))',
      '    if i % 2 == 0: draw.rectangle([x, y, x+rw, y+rh], fill=c)',
      '    else: draw.ellipse([x, y, x+rw, y+rh], fill=c)',
      'with tempfile.TemporaryDirectory() as td:',
      '    p_clean = os.path.join(td, "clean.jpg")',
      '    img.save(p_clean, "JPEG", quality=92)',
      '    clean_res = compute_local_manipulation_signals(p_clean)',
      '    patch = img.crop((140, 220, 300, 380))',
      '    dets = [{"class": "pothole", "confidence": 0.78, "bounding_box": {"x1": 420, "y1": 210, "x2": 620, "y2": 395}}]',
      '    im_flip = img.copy()',
      '    im_flip.paste(patch.transpose(Image.FLIP_LEFT_RIGHT), (440, 225))',
      '    p_flip = os.path.join(td, "flip.jpg")',
      '    im_flip.save(p_flip, "JPEG", quality=92)',
      '    flip_res = compute_local_manipulation_signals(p_flip, damage_detections=dets)',
      '    im_rot = img.copy()',
      '    rot = patch.rotate(8, resample=Image.BICUBIC)',
      '    m = 20',
      '    im_rot.paste(rot.crop((m, m, rot.size[0]-m, rot.size[1]-m)), (455, 240))',
      '    p_rot = os.path.join(td, "rot8.jpg")',
      '    im_rot.save(p_rot, "JPEG", quality=92)',
      '    rot_res = compute_local_manipulation_signals(p_rot, damage_detections=dets)',
      '    print(json.dumps({"clean": clean_res, "flip": flip_res, "rot": rot_res}))',
    ].join('\n');

    const rawOut = execFileSync(pythonPath!, ['-c', pyCode], { encoding: 'utf8' });
    const lines = rawOut.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('{'));
    const res = JSON.parse(lines[lines.length - 1]);

    assert.strictEqual(res.clean.copy_move.detected, false, 'Clean textured synthetic road must not false-trigger copy-move');
    assert.strictEqual(res.flip.copy_move.detected, true, 'Flipped clone-stamp must be detected');
    assert.strictEqual(res.flip.triggered, true);
    assert(res.flip.anomaly_regions.length >= 2, 'Flipped clone-stamp must emit target & source boxes');
    assert.strictEqual(res.rot.copy_move.detected, true, 'Lightly rotated (~8 deg) clone-stamp must be detected');
    assert.strictEqual(res.rot.triggered, true);
    assert(res.rot.anomaly_regions.length >= 2, 'Rotated clone-stamp must emit target & source boxes');
  });

  // 2f. DRAINAGE active model aggregation & Auto-Hold risk/advisory routing calibration (MJ-2026-850712 profile)
  await runTest('Unit: DRAINAGE aggregates all active models (incl. v6-water-puddles), preserves drainage risk & advisory SDA routing on Auto-Hold', async () => {
    const pyCandidates = [
      path.resolve(__dirname, '../../.venv-yolo-gpu/Scripts/python.exe'),
      path.resolve(__dirname, '../../.venv-yolo/Scripts/python.exe'),
      path.resolve(__dirname, '../../.venv/Scripts/python.exe'),
    ];
    const pythonPath = pyCandidates.find((p) => fs.existsSync(p));
    assert(pythonPath, 'Python venv executable must exist');

    const aiModelsDir = path.resolve(__dirname, '../../../AI/models').replace(/\\/g, '/');
    const pyCode = [
      'import json, os, sys',
      `sys.path.insert(0, "${aiModelsDir}")`,
      'from yolo_inference import get_model_paths',
      'paths = get_model_paths("DRAINAGE")',
      'names = [os.path.basename(os.path.dirname(os.path.dirname(p))) for p in paths]',
      'print(json.dumps({"names": names, "count": len(paths)}))',
    ].join('\n');
    const rawOut = execFileSync(pythonPath!, ['-c', pyCode], { encoding: 'utf8' });
    const lines = rawOut.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('{'));
    const modelRes = JSON.parse(lines[lines.length - 1]);

    assert(modelRes.names.includes('v3-flood-segmentation-to-detect'), 'DRAINAGE must include v3-flood-segmentation-to-detect');
    assert(modelRes.names.includes('v2-flood-detection'), 'DRAINAGE must include v2-flood-detection');
    assert(
      modelRes.names.includes('v6-water-puddles') || modelRes.names.includes('v6-water-puddles-2'),
      'DRAINAGE must include v6-water-puddles'
    );
    assert(modelRes.names.includes('v2-grouped-gpu-30ep'), 'DRAINAGE must include sewer defect/blockage model v2-grouped-gpu-30ep');

    // MJ-2026-850712 profile: "selokan mampet", weak Flood 56% & flood 40%, authentic photo without EXIF
    const weakDrainage: any[] = [
      { model: 'v3-flood-segmentation-to-detect', model_version: '11n', class: 'Flood', confidence: 0.56, bounding_box: { x1: 18, y1: 9, x2: 445, y2: 447 }, inference_status: 'LOW_CONFIDENCE' },
      { model: 'v2-flood-detection', model_version: '11n', class: 'flood', confidence: 0.40, bounding_box: { x1: 163, y1: 1, x2: 326, y2: 317 }, inference_status: 'LOW_CONFIDENCE' },
    ];
    const riskRes = assessRisk(
      'selokan mampet',
      'DRAINAGE',
      [],
      { status: 'LIKELY_AUTHENTIC', ai_generated_prob: 0.124, tampered_prob: 0.3328 },
      'CLOGGED_DRAINAGE',
      {
        status: 'WEAK_CANDIDATE_DETECTED',
        is_out_of_context: false,
        max_damage_confidence: 0.56,
        confirmed_damage_count: 0,
      },
      weakDrainage
    );

    assert.strictEqual(riskRes.gateAction, 'AUTO_HOLD');
    assert.strictEqual(riskRes.blockedRouting, true);
    assert.strictEqual(riskRes.advisoryRoutingOnly, true);
    assert(riskRes.risk === 'MEDIUM' || riskRes.risk === 'HIGH', `Expected MEDIUM/HIGH for drainage context, got ${riskRes.risk}`);

    const advisoryAgency = runSmartRouting(
      'selokan mampet Flood 56%',
      riskRes.risk,
      -6.3338,
      106.7328,
      'DRAINAGE',
      Boolean(riskRes.blockedRouting),
      Boolean(riskRes.advisoryRoutingOnly)
    );
    assert(advisoryAgency && advisoryAgency.includes('Sumber Daya Air (SDA)'), `Expected SDA advisory agency, got ${advisoryAgency}`);
  });

  // 2g. SIDEWALK single-"bird" false-positive OOC guard (MJ-2026-197838 regression)
  await runTest('Unit: SIDEWALK single-bird COCO false-positive does NOT AUTO_REJECT and routes to AUTO_HOLD with advisory Bina Marga routing', async () => {
    const pyCandidates = [
      path.resolve(__dirname, '../../.venv-yolo-gpu/Scripts/python.exe'),
      path.resolve(__dirname, '../../.venv-yolo/Scripts/python.exe'),
      path.resolve(__dirname, '../../.venv/Scripts/python.exe'),
    ];
    const pythonPath = pyCandidates.find((p) => fs.existsSync(p));
    assert(pythonPath, 'Python venv executable must exist');

    const aiModelsDir = path.resolve(__dirname, '../../../AI/models').replace(/\\/g, '/');
    const pyCode = [
      'import json, sys',
      `sys.path.insert(0, "${aiModelsDir}")`,
      'from yolo_inference import evaluate_negative_context_signals',
      'sidewalk_bird = evaluate_negative_context_signals(',
      '  max_person_ratio=0.0, total_person_ratio=0.0, non_infra_ratio=0.3295, non_infra_labels=["bird"],',
      '  negative_objects=[{"class": "bird", "confidence": 0.5348, "area_ratio": 0.3295, "source_model": "yolo11n.pt"}],',
      '  nature={"sky_ratio": 0.04, "vegetation_ratio": 0.12, "neutral_surface_ratio": 0.69},',
      '  max_damage_conf=0.6803, confirmed_count=1, claim_min_conf=0.60,',
      '  category="SIDEWALK", street_context_objects=[{"class": "car", "confidence": 0.89, "source_model": "yolo11n.pt"}]',
      ')',
      'print(json.dumps(sidewalk_bird))',
    ].join('\n');

    const rawOut = execFileSync(pythonPath!, ['-c', pyCode], { encoding: 'utf8' });
    const lines = rawOut.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('{'));
    const pyRes = JSON.parse(lines[lines.length - 1]);

    assert.strictEqual(pyRes.is_out_of_context, false, 'Single bird on SIDEWALK must not trigger OUT_OF_CONTEXT');
    assert.strictEqual(pyRes.status, 'PHYSICAL_OBSTRUCTION_REVIEW');
    assert.strictEqual(pyRes.requires_physical_obstruction_review, true);
    assert(Array.isArray(pyRes.suppressed_ooc_labels) && pyRes.suppressed_ooc_labels.includes('bird'));

    const riskRes = assessRisk(
      'trotoar kehalang gulungan kabel dan pohon di jalur tactile paving',
      'SIDEWALK',
      [{ model: 'v2-trotoar-sidewalk-gpu', model_version: '11n', class: 'sidewalk', confidence: 0.6803, bounding_box: { x1: 150, y1: 297, x2: 663, y2: 394 }, inference_status: 'SUCCESS' }],
      { status: 'POTENTIALLY_EDITED', ai_generated_prob: 0.0477, tampered_prob: 0.7888 },
      'BLOCKED_SIDEWALK',
      pyRes
    );

    assert.strictEqual(riskRes.gateAction, 'AUTO_HOLD');
    assert.notStrictEqual(riskRes.gateAction, 'AUTO_REJECT');
    assert.strictEqual(riskRes.blockedRouting, true);
    assert.strictEqual(riskRes.advisoryRoutingOnly, true);
    assert(riskRes.reasons.some((r) => r.toLowerCase().includes('hambatan fisik')));

    const advisoryAgency = runSmartRouting(
      'trotoar kehalang gulungan kabel',
      riskRes.risk,
      -6.3112,
      106.774,
      'SIDEWALK',
      Boolean(riskRes.blockedRouting),
      Boolean(riskRes.advisoryRoutingOnly)
    );
    assert(
      advisoryAgency && advisoryAgency.includes('Dinas Bina Marga - Bidang Kelengkapan Jalan & Trotoar'),
      `Expected Bina Marga advisory agency, got ${advisoryAgency}`
    );
  });

  // 2h. Dual-confirmation suppression (tampered_prob < 0.45) & dynamic forensic reason in assessRisk
  await runTest('Unit: Low tampered_prob (<0.45) repeating-pattern suppresses aggressive Clone-Stamp, and ELA-only reason cites only Multi-Quality ELA', async () => {
    // (a) Uncorroborated single signal on repeating pattern (MJ-2026-816950 profile, tp=0.2714)
    const suppressedRes = assessRisk(
      'lampu jalan pju mati di jalan raya',
      'STREET_LIGHTING',
      [{ model: 'v2-pju-broken-lamp-gpu', model_version: '11n', class: 'off', confidence: 0.96, bounding_box: { x1: 0, y1: 5, x2: 2256, y2: 4000 }, inference_status: 'SUCCESS' }],
      {
        status: 'LIKELY_AUTHENTIC',
        ai_generated_prob: 0.0507,
        tampered_prob: 0.2714,
        local_forensics: {
          combined_score: 0.28,
          triggered: false,
          suppressed_uncorroborated: true,
          triggered_signals: [],
          summary_reasons: [],
          copy_move: { detected: true, matched_pairs: 51, score: 0.65 },
          multi_quality_ela: { triggered: false, score: 0.25, peak_z: 2.10, divergence_z: 0.50 },
          noise_floor: { triggered: false, score: 0.0, anomaly_type: 'NORMAL' },
        },
        anomaly_regions: [],
      }
    );
    assert.strictEqual(suppressedRes.gateAction, 'ALLOW', 'Suppressed repeating-pattern single signal with tp < 0.45 must not force AUTO_HOLD');
    assert(
      !suppressedRes.reasons.some((r) => /clone-stamp|copy-move/i.test(r)),
      `Should not aggressively cite Clone-Stamp when suppressed: ${JSON.stringify(suppressedRes.reasons)}`
    );

    // (b) Dynamic reason when ONLY Multi-Quality ELA is triggered (e.g. tp >= 0.45)
    const elaOnlyRes = assessRisk(
      'halte rusak berat di tepi jalan',
      'PUBLIC_FACILITY',
      [{ model: 'v1-halte-gpu', model_version: '11n', class: 'damaged_shelter', confidence: 0.72, bounding_box: { x1: 40, y1: 40, x2: 320, y2: 280 }, inference_status: 'SUCCESS' }],
      {
        status: 'NEEDS_MANUAL_REVIEW',
        ai_generated_prob: 0.12,
        tampered_prob: 0.52,
        local_forensics: {
          combined_score: 0.62,
          triggered: true,
          triggered_signals: ['MULTI_QUALITY_ELA_ANOMALY'],
          summary_reasons: ['Anomali Multi-Quality ELA (divergence_z=3.29)'],
          copy_move: { detected: false, matched_pairs: 0, score: 0 },
          multi_quality_ela: { triggered: true, score: 0.72, divergence_z: 3.29, peak_z: 3.10 },
          noise_floor: { triggered: false, score: 0.0, anomaly_type: 'NORMAL' },
        },
      }
    );
    const joined = elaOnlyRes.reasons.join(' | ');
    assert(joined.includes('Multi-Quality ELA'), `Expected Multi-Quality ELA in reasons: ${joined}`);
    assert(!/copy-move|clone-stamp/i.test(joined), `Must NOT mention copy-move when only ELA triggered: ${joined}`);
    assert(!/noise floor/i.test(joined), `Must NOT mention noise floor when only ELA triggered: ${joined}`);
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
