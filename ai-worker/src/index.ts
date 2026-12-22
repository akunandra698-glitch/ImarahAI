import axios from 'axios';
import { runDetection } from './detection/detector';
import { runDiagnosis } from './diagnosis/diagnoser';
import { assessRisk } from './risk/assessor';
import { runSmartRouting } from './routing/router';
import { startCCTVScanner } from './cctv/cctv-scanner';
import { runYoloInferenceDetailed, YoloAuthenticity, YoloDetection, YoloVisualContext } from './detection/yoloAdapter';
import * as dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';

dotenv.config();

const BACKEND_URL = 'http://localhost:3000/api/reports';
const INTERNAL_KEY = process.env.INTERNAL_API_KEY;

if (!INTERNAL_KEY) {
  console.error("❌ CRITICAL ERROR: INTERNAL_API_KEY environment variable is missing.");
  console.error("Please configure INTERNAL_API_KEY in ai-worker/.env to match the backend secret.");
  process.exit(1);
}
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const processReports = async () => {
  console.log("=========================================");
  console.log("🤖 ImarahAI Autonomous Worker Started");
  console.log("📡 Polling backend for new citizen reports...");
  console.log("=========================================\n");

  if (process.env.ENABLE_CCTV_SCANNER === 'true') {
    startCCTVScanner();
  }

  while (true) {
    try {
      const res = await axios.get(`${BACKEND_URL}/internal/pending-ai`, {
        headers: { 'x-internal-key': INTERNAL_KEY }
      });
      const reports = res.data.reports || [];
      
      for (const report of reports) {
        console.log(`[${new Date().toISOString()}] Analyzing new report: ${report.trackingCode}`);
        console.log(`Description: "${report.description}"`);
        
        console.log("-> Running visual detection, authenticity check & diagnosis...");

        const category = report.category || 'DRAINAGE';
        
        // --- YOLO & AUTHENTICITY INTEGRATION ---
        let visionDetections: YoloDetection[] = [];
        let weakDetections: YoloDetection[] = [];
        let visualContext: YoloVisualContext | null = null;
        let authenticity: YoloAuthenticity | null = null;
        let yoloFindingAddendum = "";

        if (report.evidence && report.evidence.length > 0) {
           const evidencePath = report.evidence[0].fileUrl;

           if (evidencePath.startsWith('http://') || evidencePath.startsWith('https://')) {
             console.warn("   [YOLO] Skipping external URL evidence.");
             yoloFindingAddendum = `[AI Visual] Analisis dilewati: Bukti menggunakan URL eksternal yang tidak didukung.`;
           } else {
             const backendDir = path.resolve(__dirname, '../../backend');
             const backendUploadsDir = path.join(backendDir, 'uploads');
             
             const safeRelativePath = evidencePath.replace(/^[\/\\]+/, '');
             const absoluteEvidencePath = path.resolve(backendDir, safeRelativePath);

             if (!absoluteEvidencePath.startsWith(backendUploadsDir + path.sep) && absoluteEvidencePath !== backendUploadsDir) {
               console.warn(`   [YOLO] Security rejection (path traversal attempted): ${evidencePath}`);
               yoloFindingAddendum = `[AI Visual] Analisis ditolak: Path gambar melanggar aturan keamanan.`;
             } else if (!fs.existsSync(absoluteEvidencePath)) {
               console.warn(`   [YOLO] File not found: ${absoluteEvidencePath}`);
               yoloFindingAddendum = `[AI Visual] Analisis gagal: File gambar bukti tidak ditemukan di server.`;
             } else {
               console.log(`-> Running YOLO Computer Vision & Authenticity inference on ${absoluteEvidencePath}...`);
               try {
                 const yoloOutput = await runYoloInferenceDetailed(
                   absoluteEvidencePath,
                   category,
                   report.description
                 );
                 visionDetections = yoloOutput.detections;
                 weakDetections = yoloOutput.weakDetections || [];
                 visualContext = yoloOutput.visualContext || null;
                 authenticity = yoloOutput.authenticity;

                 if (authenticity) {
                   console.log(
                     `   [Authenticity] Status: ${authenticity.status} (ai_prob=${authenticity.ai_generated_prob ?? 'N/A'}, tampered_prob=${authenticity.tampered_prob ?? 'N/A'})`
                   );
                 }

                 if (visualContext?.is_out_of_context) {
                   console.log(`   [VisualContext] OUT_OF_CONTEXT: ${visualContext.reason}`);
                   yoloFindingAddendum = `[AI Visual - OUT OF CONTEXT] ${visualContext.reason || 'Foto di luar konteks infrastruktur.'}`;
                 } else if (visionDetections.length > 0) {
                   console.log(
                     `   [YOLO] Detected (>=60%): ${visionDetections.map((d) => `${d.class} (${(d.confidence * 100).toFixed(1)}%)`).join(', ')}`
                   );
                   yoloFindingAddendum = `[AI Visual] Ditemukan: ${visionDetections.map((d) => `${d.class} (${Math.round(d.confidence * 100)}%)`).join(', ')}.`;
                 } else {
                   const weak40 = weakDetections.filter((d) => typeof d.confidence === 'number' && d.confidence >= 0.40);
                   const evaluatedCount = (yoloOutput.modelsEvaluated || visualContext?.models_evaluated || []).length;
                   const modelCountNote = evaluatedCount > 0 ? ` dari agregasi ${evaluatedCount} model aktif` : '';
                   if (weak40.length > 0) {
                     const weakList = weak40
                       .map((d) => `${d.class} ${Math.round(d.confidence * 100)}% (${d.model || d.source_model || 'YOLO11'})`)
                       .join(', ');
                     console.log(`   [YOLO] No confirmed damage >= 60%, found ${weak40.length} consistent candidate(s) >= 40%: ${weakList}`);
                     yoloFindingAddendum = `[AI Visual] Ditemukan ${weak40.length} kandidat indikasi visual (${weakList})${modelCountNote} di bawah ambang klaim otomatis 60% — menunggu verifikasi manual petugas.`;
                   } else {
                     const weakNote =
                       weakDetections.length > 0
                         ? ` (hanya kandidat lemah <40%: ${weakDetections.map((d) => `${d.class} ${Math.round(d.confidence * 100)}%`).join(', ')})`
                         : '';
                     console.log(`   [YOLO] No confirmed damage objects detected >= 60%${weakNote}.`);
                     yoloFindingAddendum = `[AI Visual] Tidak ditemukan objek kerusakan infrastruktur di atas ambang minimum 60%${modelCountNote}${weakNote}.`;
                   }
                 }
               } catch (yoloError: any) {
                 console.warn(`   [YOLO] Skipping vision analysis due to error: ${yoloError.message}`);
                 yoloFindingAddendum = `[AI Visual] Analisis gagal: ${yoloError.message}`;
               }
             }
           }
        } else {
           yoloFindingAddendum = `[AI Visual] Tidak ada gambar/bukti untuk dianalisis.`;
        }
        
        const contextFinding = runDetection(report.description || '', category);
        const finding = `${yoloFindingAddendum} ${contextFinding}`.trim();
        const cause = runDiagnosis(report.description || '', category, visionDetections, visualContext, weakDetections);
        
        const riskResult = assessRisk(
          report.description || '',
          category,
          visionDetections,
          authenticity,
          report.subcategory,
          visualContext,
          weakDetections
        );

        const routing = runSmartRouting(
          finding,
          riskResult.risk,
          report.latitude,
          report.longitude,
          category,
          Boolean(riskResult.blockedRouting),
          Boolean(riskResult.advisoryRoutingOnly)
        );

        let finalConfidence: number | null = null;
        if (visionDetections && visionDetections.length > 0) {
          finalConfidence = Math.max(...visionDetections.map(d => Math.round(d.confidence * 100)));
        } else if (weakDetections && weakDetections.length > 0) {
          finalConfidence = Math.max(...weakDetections.map(d => Math.round(d.confidence * 100)));
        }

        const payload = {
          category,
          finding,
          possible_cause: cause,
          confidence: finalConfidence,
          risk_level: riskResult.risk,
          priority_recommendation: riskResult.priority,
          routing_recommendation: routing,
          vision_detections: visionDetections,
          weak_detections: weakDetections,
          visual_context: visualContext,
          authenticity,
          ai_recommendations: JSON.stringify(riskResult.recommendations || [])
        };
        
        console.log(
          `-> Syncing AI findings to database (Risk=${riskResult.risk}, Priority=${riskResult.priority}, Score=${riskResult.score}, Auth=${authenticity?.status || 'N/A'})...`
        );
        await axios.post(`${BACKEND_URL}/internal/${report.id}/ai-result`, payload, {
          headers: { 'x-internal-key': INTERNAL_KEY }
        });
        console.log(`✅ Report ${report.trackingCode} processed successfully. Status updated to VERIFICATION_REQUIRED.\n`);
      }
    } catch (err: any) {
      if (err.code !== 'ECONNREFUSED') {
        console.error("Error communicating with backend:", err.message);
      }
    }
    
    await sleep(3000); 
  }
};

processReports();
