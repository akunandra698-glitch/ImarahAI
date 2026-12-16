import axios from 'axios';
import { runYoloInference } from '../detection/yoloAdapter';

const BACKEND_URL = 'http://localhost:3000/api/reports';

const CCTVS = [
  { id: 'CCTV-SUDIRMAN-01', lat: -6.2235, lon: 106.8041 },
  { id: 'CCTV-BUNDARAN-HI-02', lat: -6.1949, lon: 106.8230 },
  { id: 'CCTV-KEMANG-03', lat: -6.2615, lon: 106.8163 }
];

export const startCCTVScanner = () => {
  console.log("📷 Autonomous CCTV Scanning module initialized...");
  
  setInterval(async () => {
    // Simulated random detection
    if (Math.random() < 0.20) {
      const camera = CCTVS[Math.floor(Math.random() * CCTVS.length)]!;
      console.log(`\n[CCTV SCANNER] ⚠️ Anomali genangan terdeteksi di ${camera.id}!`);
      // --- YOLO INTEGRATION (Frame Extraction & Detection) ---
      // In production, this would grab a real frame from RTSP/HLS stream
      console.log(`[CCTV SCANNER] Extracting frame from ${camera.id} for YOLO inference...`);
      const simulatedFramePath = `cctv_frame_${camera.id}.jpg`;
      let visionDetections: any[] = [];
      try {
        visionDetections = await runYoloInference(simulatedFramePath, 'DRAINAGE', 'Banjir CCTV');
      } catch (e: any) {
        console.warn(`[CCTV SCANNER] YOLO Warning: ${e.message}`);
        // Continue with empty detections
      }
      let aiFinding = 'Terdeteksi genangan air setinggi 30cm menutup ruas jalan.';
      if (visionDetections.length > 0) {
         aiFinding += ` | [YOLO AI Visual] Ditemukan: ${visionDetections.map(d => d.class).join(', ')}`;
      }
      
      const payload = {
        camera_id: camera.id,
        latitude: camera.lat,
        longitude: camera.lon,
        image_url: 'https://via.placeholder.com/600x400.png?text=Banjir+CCTV+Screenshot',
        ai_finding: aiFinding,
        ai_risk_level: 'HIGH',
        vision_detections: visionDetections
      };

      try {
        await axios.post(`${BACKEND_URL}/internal/cctv`, payload, {
          headers: { 'x-internal-key': process.env.INTERNAL_API_KEY }
        });
        console.log(`[CCTV SCANNER] Autonomous report terkirim ke server utama.`);
      } catch (err: any) {
        if (err.code !== 'ECONNREFUSED') {
          console.error("CCTV Scanner Error:", err.message);
        }
      }
    }
  }, 15000); // scan every 15 seconds
};
