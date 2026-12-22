import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';

export interface YoloDetection {
  model: string;
  model_version: string;
  class: string;
  confidence: number;
  bounding_box: { x1: number; y1: number; x2: number; y2: number } | null;
  inference_status: string;
  source_model?: string;
  supporting_models?: string[];
}

export interface YoloAuthenticityModelResult {
  predicted_class: string;
  confidence: number;
  probabilities: Record<string, number>;
}

export interface YoloAnomalyRegion {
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

export interface YoloLocalForensics {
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

export interface YoloAuthenticity {
  status: string;
  image_analysis_label?: string;
  image_analysis_sublabel?: string;
  dominant_signal?: string;
  indicator_mode?: string;
  reason?: string;
  ai_generated_prob?: number | null;
  tampered_prob?: number | null;
  models?: Record<string, YoloAuthenticityModelResult>;
  anomaly_regions?: YoloAnomalyRegion[];
  local_forensics?: YoloLocalForensics | null;
  error?: string;
}

export interface YoloVisualContext {
  status:
    | 'INFRASTRUCTURE_CONFIRMED'
    | 'WEAK_CANDIDATE_DETECTED'
    | 'PHYSICAL_OBSTRUCTION_REVIEW'
    | 'OUT_OF_CONTEXT'
    | 'LOW_RELEVANCE'
    | string;
  is_out_of_context: boolean;
  requires_physical_obstruction_review?: boolean;
  suppressed_ooc_labels?: string[];
  reason?: string;
  negative_objects?: Array<{ class: string; confidence: number; area_ratio: number; source_model?: string }>;
  street_context_objects?: Array<{ class: string; confidence: number; source_model?: string }>;
  max_damage_confidence?: number;
  confirmed_damage_count?: number;
  weak_candidate_count?: number;
  claim_min_confidence?: number;
  sky_vegetation_ratio?: number;
  neutral_surface_ratio?: number;
  models_evaluated?: string[];
}

export interface YoloInferenceOutput {
  detections: YoloDetection[];
  weakDetections?: YoloDetection[];
  modelsEvaluated?: string[];
  visualContext: YoloVisualContext | null;
  authenticity: YoloAuthenticity | null;
}

export const DAMAGE_CLAIM_MIN_CONFIDENCE = 0.60;

export function normalizeCategory(category: string, description: string): string {
  const rawCat = (category || '').trim().toUpperCase();

  // 1. Prioritaskan kode kategori eksplisit agar kata "Jalan ..." pada alamat/deskripsi tidak membajak kategori lain
  if (
    rawCat === 'DRAINAGE' ||
    rawCat === 'DRAINASE' ||
    rawCat === 'SISTEM DRAINASE' ||
    rawCat === 'SISTEM_DRAINASE' ||
    rawCat === 'FLOOD' ||
    rawCat === 'BANJIR' ||
    rawCat === 'GENANGAN'
  ) {
    return 'DRAINAGE';
  }
  if (
    rawCat === 'TRAFFIC' ||
    rawCat === 'TRAFFIC_SIGN' ||
    rawCat === 'TRAFFIC_SIGNS' ||
    rawCat === 'TRAFFIC_LIGHT' ||
    rawCat === 'RAMBU' ||
    rawCat === 'RAMBU & LALU LINTAS' ||
    rawCat === 'RAMBU_LALU_LINTAS' ||
    rawCat === 'LALU_LINTAS' ||
    rawCat === 'LALU LINTAS'
  ) {
    return 'TRAFFIC_SIGN';
  }
  if (
    rawCat === 'STREET_LIGHTING' ||
    rawCat === 'LIGHTING' ||
    rawCat === 'PJU' ||
    rawCat === 'LAMPU JALAN' ||
    rawCat === 'PENERANGAN_JALAN' ||
    rawCat === 'PENERANGAN JALAN'
  ) {
    return 'STREET_LIGHTING';
  }
  if (
    rawCat === 'SIDEWALK' ||
    rawCat === 'TROTOAR' ||
    rawCat === 'TROTOAR & PEJALAN KAKI' ||
    rawCat === 'TROTOAR_PEJALAN_KAKI' ||
    rawCat === 'PEDESTRIAN'
  ) {
    return 'SIDEWALK';
  }
  if (
    rawCat === 'PUBLIC_FACILITY' ||
    rawCat === 'FASUM' ||
    rawCat === 'FASILITAS_PUBLIK' ||
    rawCat === 'FASILITAS PUBLIK' ||
    rawCat === 'FACILITY'
  ) {
    return 'PUBLIC_FACILITY';
  }
  if (
    rawCat === 'ROAD' ||
    rawCat === 'JALAN' ||
    rawCat === 'INFRASTRUCTURE' ||
    rawCat === 'INFRASTRUKTUR' ||
    rawCat === 'INFRASTRUKTUR JALAN' ||
    rawCat === 'INFRASTRUKTUR_JALAN'
  ) {
    return 'INFRASTRUCTURE';
  }

  // 2. Fallback berbasis kata kunci pada gabungan kategori & deskripsi (mis. saat kategori 'OTHER' atau kosong)
  const combined = `${category || ''} ${description || ''}`.toLowerCase();

  if (
    combined.includes('drainase') ||
    combined.includes('banjir') ||
    combined.includes('flood') ||
    combined.includes('genangan') ||
    combined.includes('puddle') ||
    combined.includes('saluran') ||
    combined.includes('selokan') ||
    combined.includes('got') ||
    combined.includes('mampet') ||
    combined.includes('tersumbat') ||
    combined.includes('gorong')
  ) {
    return 'DRAINAGE';
  }

  if (
    combined.includes('lampu lalu lintas') ||
    combined.includes('lalu lintas') ||
    combined.includes('rambu') ||
    combined.includes('traffic light') ||
    combined.includes('traffic sign') ||
    combined.includes('traffic') ||
    combined.includes('speed limit') ||
    combined.includes('speed breaker') ||
    combined.includes('z-crossing') ||
    combined.includes('zebra cross') ||
    combined.includes('stop sign')
  ) {
    return 'TRAFFIC_SIGN';
  }

  if (
    combined.includes('penerangan') ||
    combined.includes('lampu jalan') ||
    combined.includes('pju') ||
    combined.includes('street light') ||
    combined.includes('streetlight') ||
    combined.includes('tiang lampu') ||
    combined.includes('light pole')
  ) {
    return 'STREET_LIGHTING';
  }

  if (
    combined.includes('trotoar') ||
    combined.includes('pejalan kaki') ||
    combined.includes('pedestrian') ||
    combined.includes('sidewalk') ||
    combined.includes('footpath') ||
    combined.includes('walkway') ||
    combined.includes('tactile') ||
    combined.includes('spalling') ||
    combined.includes('metal grate')
  ) {
    return 'SIDEWALK';
  }

  if (
    combined.includes('fasilitas') ||
    combined.includes('fasum') ||
    combined.includes('halte') ||
    combined.includes('taman') ||
    combined.includes('bangku') ||
    combined.includes('bus stop') ||
    combined.includes('kerb') ||
    combined.includes('barrier') ||
    combined.includes('vandalisme') ||
    combined.includes('tempat sampah')
  ) {
    return 'PUBLIC_FACILITY';
  }

  if (
    combined.includes('jalan') ||
    combined.includes('road') ||
    combined.includes('pothole') ||
    combined.includes('lubang') ||
    combined.includes('retak') ||
    combined.includes('crack') ||
    combined.includes('aspal') ||
    combined.includes('erosi') ||
    combined.includes('infrastruktur')
  ) {
    return 'INFRASTRUCTURE';
  }

  return category || 'INFRASTRUCTURE';
}

function resolvePythonExecutable(): string {
  const candidates = [
    path.resolve(__dirname, '../../.venv-yolo-gpu/Scripts/python.exe'),
    path.resolve(__dirname, '../../.venv-yolo/Scripts/python.exe'),
    path.resolve(__dirname, '../../.venv/Scripts/python.exe'),
    path.resolve(__dirname, '../../../.venv-yolo-gpu/Scripts/python.exe'),
    path.resolve(__dirname, '../../../.venv/Scripts/python.exe'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0];
}

function parseJsonFromStdout(stdout: string): any {
  const lines = stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith('{') && l.endsWith('}'));
  if (lines.length > 0) {
    return JSON.parse(lines[lines.length - 1]);
  }
  const jsonStartIndex = stdout.indexOf('{');
  if (jsonStartIndex === -1) {
    throw new Error('No JSON object found in output.');
  }
  return JSON.parse(stdout.substring(jsonStartIndex));
}

export const runYoloInferenceDetailed = async (
  evidencePath: string,
  category: string,
  description: string
): Promise<YoloInferenceOutput> => {
  return new Promise((resolve, reject) => {
    const scriptPath = path.resolve(__dirname, '../../../AI/models/yolo_inference.py');
    const venvPythonPath = resolvePythonExecutable();
    const effectiveCategory = normalizeCategory(category, description);

    if (!fs.existsSync(venvPythonPath)) {
      return reject(
        new Error(
          `CRITICAL: Python executable not found at ${venvPythonPath}. Please verify .venv-yolo-gpu or .venv setup.`
        )
      );
    }

    if (!fs.existsSync(scriptPath)) {
      return reject(new Error(`CRITICAL: YOLO inference script not found at ${scriptPath}`));
    }

    execFile(
      venvPythonPath,
      [scriptPath, evidencePath, effectiveCategory],
      { timeout: 60000 },
      (error, stdout, stderr) => {
        if (error) {
          console.warn(`[YOLO] Error executing Python script: ${error.message}`);
          if (stderr) {
            console.warn(`[YOLO] Stderr: ${stderr}`);
          }

          if (error.killed) {
            return reject(new Error('YOLO inference timed out (exceeded 60000ms).'));
          }
          return reject(
            new Error(`YOLO execution failed: ${error.message}. Please verify Python environment setup.`)
          );
        }

        try {
          if (stderr && stderr.trim()) {
            console.warn(`[YOLO] Python diagnostic stderr: ${stderr.trim()}`);
          }
          const result = parseJsonFromStdout(stdout);

          if (result.inference_status === 'ERROR' || result.inference_status === 'FAILED') {
            return reject(
              new Error(`YOLO inference returned ERROR status: ${result.error || 'Unknown error'}`)
            );
          }

          if (result.inference_status === 'UNAVAILABLE') {
            return reject(
              new Error(`YOLO inference UNAVAILABLE: ${result.error || 'Model or runtime missing'}`)
            );
          }

          const authenticity: YoloAuthenticity | null =
            result.authenticity && typeof result.authenticity === 'object'
              ? result.authenticity
              : null;

          const visualContext: YoloVisualContext | null =
            result.visual_context && typeof result.visual_context === 'object'
              ? result.visual_context
              : null;

          if (!authenticity) {
            console.warn(`[YOLO] Warning: 'authenticity' field missing from Python output for ${evidencePath}`);
          } else if (authenticity.status === 'ERROR' || authenticity.status === 'UNAVAILABLE' || authenticity.status === 'DISABLED') {
            console.warn(
              `[YOLO] Authenticity check returned status=${authenticity.status}${authenticity.error ? ` (${authenticity.error})` : ''}`
            );
          }

          const modelsEvaluated: string[] = Array.isArray(result.models_evaluated)
            ? result.models_evaluated
            : Array.isArray(visualContext?.models_evaluated)
              ? visualContext!.models_evaluated!
              : [];

          if (visualContext?.negative_objects && visualContext.negative_objects.length > 0) {
            const negSummary = visualContext.negative_objects
              .map(
                (o) =>
                  `${o.class}@${Math.round(Number(o.confidence || 0) * 100)}%` +
                  `(area=${Math.round(Number(o.area_ratio || 0) * 100)}%, src=${o.source_model || 'coco-context'})`
              )
              .join(', ');
            console.log(
              `   [VisualContextTrace] category=${effectiveCategory} models=[${modelsEvaluated.join(', ')}] ` +
                `negative_objects=[${negSummary}] status=${visualContext.status}` +
                `${visualContext.suppressed_ooc_labels?.length ? ` suppressed_ooc=[${visualContext.suppressed_ooc_labels.join(', ')}]` : ''}`
            );
          }

          if (result.inference_status === 'OUT_OF_CONTEXT' || visualContext?.is_out_of_context) {
            return resolve({
              detections: [],
              weakDetections: [],
              modelsEvaluated,
              visualContext: visualContext || {
                status: 'OUT_OF_CONTEXT',
                is_out_of_context: true,
                reason: 'Foto terdeteksi berada di luar konteks infrastruktur.',
              },
              authenticity,
            });
          }

          const rawWeak: YoloDetection[] = Array.isArray(result.weak_detections)
            ? result.weak_detections.map((d: any) => ({
                ...d,
                model: d.source_model || result.model || 'YOLO11',
                model_version: result.model_version || '11n',
                inference_status: 'LOW_CONFIDENCE',
              }))
            : [];

          if (
            result.inference_status === 'NO_DETECTION' ||
            !result.detections ||
            !Array.isArray(result.detections)
          ) {
            return resolve({
              detections: [],
              weakDetections: rawWeak,
              modelsEvaluated,
              visualContext,
              authenticity,
            });
          }

          const allMapped: YoloDetection[] = result.detections.map((d: any) => ({
            ...d,
            model: d.source_model || result.model || 'YOLO11',
            model_version: result.model_version || '11n',
            inference_status: result.inference_status || 'SUCCESS',
          }));

          const detections = allMapped.filter(
            (d) => typeof d.confidence === 'number' && d.confidence >= DAMAGE_CLAIM_MIN_CONFIDENCE
          );
          const extraWeak = allMapped.filter(
            (d) => typeof d.confidence === 'number' && d.confidence >= 0.35 && d.confidence < DAMAGE_CLAIM_MIN_CONFIDENCE
          );

          resolve({
            detections,
            weakDetections: [...rawWeak, ...extraWeak],
            modelsEvaluated,
            visualContext,
            authenticity,
          });
        } catch (e) {
          console.warn(`[YOLO] Failed to parse Python output. Raw output: ${stdout}`);
          reject(new Error('Invalid JSON output from Python script.'));
        }
      }
    );
  });
};

export const runYoloInference = async (
  evidencePath: string,
  category: string,
  description: string
): Promise<YoloDetection[]> => {
  const { detections } = await runYoloInferenceDetailed(evidencePath, category, description);
  return detections;
};