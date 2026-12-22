import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { ArrowLeft, MapPin, Calendar, Clock, BrainCircuit, UserCog, History, Save, Eye, ShieldAlert, ShieldCheck, ScanSearch, Trash2, Target } from 'lucide-react';
import { GovLayout } from '../components/layout/GovLayout';
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Select } from '../components/ui/Select';
import { useToast } from '../components/ui/Toast';
import { useAuth } from '../context/AuthContext';
import { formatEnumLabel } from '../utils/formatters';

type EvidenceViewMode = 'ORIGINAL' | 'FORENSIC' | 'DAMAGE';

interface ParsedBoundingBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface DamageBoxColorStyle {
  boxClass: string;
  pillClass: string;
  dotClass: string;
}

const DAMAGE_CONFIDENCE_THRESHOLD = 0.60;

function parseBoundingBox(raw: unknown): ParsedBoundingBox | null {
  if (!raw) return null;
  let obj: any = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object') return null;
  const x1 = Number(obj.x1);
  const y1 = Number(obj.y1);
  const x2 = Number(obj.x2);
  const y2 = Number(obj.y2);
  if (![x1, y1, x2, y2].every((v) => Number.isFinite(v))) return null;
  if (x2 <= x1 || y2 <= y1) return null;
  return { x1, y1, x2, y2 };
}

function toBoundingBoxPercent(
  box: ParsedBoundingBox,
  naturalWidth: number,
  naturalHeight: number
): { left: number; top: number; width: number; height: number } | null {
  if (!naturalWidth || !naturalHeight || naturalWidth <= 0 || naturalHeight <= 0) {
    return null;
  }
  const clamp = (val: number) => Math.max(0, Math.min(100, val));
  const left = clamp((box.x1 / naturalWidth) * 100);
  const top = clamp((box.y1 / naturalHeight) * 100);
  const rawWidth = clamp(((box.x2 - box.x1) / naturalWidth) * 100);
  const rawHeight = clamp(((box.y2 - box.y1) / naturalHeight) * 100);
  const width = Math.min(rawWidth, 100 - left);
  const height = Math.min(rawHeight, 100 - top);
  if (width <= 0 || height <= 0) return null;
  return { left, top, width, height };
}

function getDamageBoxStyle(className: string): DamageBoxColorStyle {
  const c = (className || '').toLowerCase();
  if (c.includes('pothole') || c.includes('hole') || c.includes('buckling') || c.includes('manhole')) {
    return {
      boxClass: 'border-rose-500 bg-rose-500/15 shadow-[0_0_0_1px_rgba(244,63,94,0.75)]',
      pillClass: 'bg-rose-600 text-white',
      dotClass: 'bg-rose-500',
    };
  }
  if (c.includes('crack') || c.includes('fissure') || c.includes('erosion') || c.includes('spalling') || c.includes('rutting')) {
    return {
      boxClass: 'border-amber-500 bg-amber-500/15 shadow-[0_0_0_1px_rgba(245,158,11,0.75)]',
      pillClass: 'bg-amber-600 text-white',
      dotClass: 'bg-amber-500',
    };
  }
  if (c.includes('flood') || c.includes('banjir') || c.includes('puddle') || c.includes('water')) {
    return {
      boxClass: 'border-sky-500 bg-sky-500/15 shadow-[0_0_0_1px_rgba(14,165,233,0.75)]',
      pillClass: 'bg-sky-600 text-white',
      dotClass: 'bg-sky-500',
    };
  }
  if (c.includes('debris') || c.includes('obstacle') || c.includes('rubbish') || c.includes('trash')) {
    return {
      boxClass: 'border-violet-500 bg-violet-500/15 shadow-[0_0_0_1px_rgba(139,92,246,0.75)]',
      pillClass: 'bg-violet-600 text-white',
      dotClass: 'bg-violet-500',
    };
  }
  return {
    boxClass: 'border-fuchsia-500 bg-fuchsia-500/15 shadow-[0_0_0_1px_rgba(217,70,239,0.75)]',
    pillClass: 'bg-fuchsia-600 text-white',
    dotClass: 'bg-fuchsia-500',
  };
}

interface AnomalyRegionItem {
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

interface ForensicDamageRoi {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  confidence: number;
  className: string;
}

function percentile90(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9));
  return sorted[idx];
}

function loadImageFromDataUrl(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = dataUrl;
  });
}

/**
 * Menghitung perkiraan blok anomali kompresi/ELA lokal terkalibrasi (8x8 grid) di sisi client (HTML5 Canvas):
 * - Rekompresi JPEG quality=0.90 nyata (Error Level Analysis) + residual kromatik (Chromatic ELA)
 * - Peredaman latar langit/vegetasi agar tepi dedaunan/awan kontras tinggi di atas foto tidak meleset
 * - Kalibrasi kontras ELA patch-vs-ring pada ROI objek kerusakan terdeteksi (YOLO) bila terukur anomali nyata
 */
async function computeClientCanvasAnomalyRegions(
  imgEl: HTMLImageElement,
  damageRois: ForensicDamageRoi[] = [],
  gridSize = 8
): Promise<AnomalyRegionItem[]> {
  try {
    const natW = imgEl.naturalWidth || 0;
    const natH = imgEl.naturalHeight || 0;
    if (natW < 32 || natH < 32) return [];

    const maxSide = 480;
    const scale = Math.min(1, maxSide / Math.max(natW, natH));
    const w = Math.max(32, Math.round(natW * scale));
    const h = Math.max(32, Math.round(natH * scale));

    const origCanvas = document.createElement('canvas');
    origCanvas.width = w;
    origCanvas.height = h;
    const origCtx = origCanvas.getContext('2d');
    if (!origCtx) return [];

    origCtx.drawImage(imgEl, 0, 0, w, h);
    const origData = origCtx.getImageData(0, 0, w, h).data;

    // Re-encode to JPEG q=0.90 to compute true JPEG Error Level Analysis (ELA)
    const jpegUrl = origCanvas.toDataURL('image/jpeg', 0.9);
    const resavedImg = await loadImageFromDataUrl(jpegUrl);
    const resavedCanvas = document.createElement('canvas');
    resavedCanvas.width = w;
    resavedCanvas.height = h;
    const resavedCtx = resavedCanvas.getContext('2d');
    if (!resavedCtx) return [];
    resavedCtx.drawImage(resavedImg, 0, 0, w, h);
    const resavedData = resavedCtx.getImageData(0, 0, w, h).data;

    const totalPixels = w * h;
    const pixelEla = new Float32Array(totalPixels);
    const pixelCela = new Float32Array(totalPixels);
    const bgMask = new Uint8Array(totalPixels);

    for (let i = 0; i < totalPixels; i++) {
      const p = i * 4;
      const r0 = origData[p];
      const g0 = origData[p + 1];
      const b0 = origData[p + 2];
      const dR = Math.abs(r0 - resavedData[p]);
      const dG = Math.abs(g0 - resavedData[p + 1]);
      const dB = Math.abs(b0 - resavedData[p + 2]);
      pixelEla[i] = (dR + dG + dB) / 3.0;
      pixelCela[i] = (Math.abs(dR - dG) + Math.abs(dG - dB)) / 2.0;

      const isFoliage = g0 > r0 + 12 && g0 > b0 + 10;
      const isSky = b0 > 140 && b0 >= r0 && g0 > 120;
      if (isFoliage || isSky) {
        bgMask[i] = 1;
      }
    }

    const cellW = Math.max(1, Math.floor(w / gridSize));
    const cellH = Math.max(1, Math.floor(h / gridSize));
    const scores: number[][] = Array.from({ length: gridSize }, () => Array(gridSize).fill(0));

    for (let r = 0; r < gridSize; r++) {
      const y0 = r * cellH;
      const y1 = r === gridSize - 1 ? h : (r + 1) * cellH;
      for (let c = 0; c < gridSize; c++) {
        const x0 = c * cellW;
        const x1 = c === gridSize - 1 ? w : (c + 1) * cellW;
        const elaVals: number[] = [];
        const celaVals: number[] = [];
        let elaSum = 0;
        let bgCount = 0;
        let count = 0;

        for (let y = y0; y < y1; y++) {
          const rowOff = y * w;
          for (let x = x0; x < x1; x++) {
            const idx = rowOff + x;
            const eVal = pixelEla[idx];
            elaSum += eVal;
            elaVals.push(eVal);
            celaVals.push(pixelCela[idx]);
            bgCount += bgMask[idx];
            count++;
          }
        }
        if (count > 0) {
          const bgRatio = bgCount / count;
          const rawScore = 0.5 * (elaSum / count) + 0.5 * percentile90(elaVals) + 0.35 * percentile90(celaVals);
          scores[r][c] = rawScore * (1.0 - 0.55 * bgRatio);
        }
      }
    }

    const flat = scores.flat();
    const mean = flat.reduce((a, b) => a + b, 0) / Math.max(1, flat.length);
    const variance = flat.reduce((a, b) => a + (b - mean) * (b - mean), 0) / Math.max(1, flat.length);
    const std = Math.sqrt(variance) || 1e-5;

    const zGrid: number[][] = Array.from({ length: gridSize }, (_, r) =>
      Array.from({ length: gridSize }, (_, c) => (scores[r][c] - mean) / std)
    );

    const colLetters = 'ABCDEFGH';
    const regions: AnomalyRegionItem[] = [];

    // 1. Kalibrasi kontras ELA patch-vs-ring pada objek kerusakan terdeteksi (YOLO)
    let bestRoi: {
      bx1: number;
      by1: number;
      bx2: number;
      by2: number;
      contrastRatio: number;
      roiPeakZ: number;
      rank: number;
    } | null = null;

    for (const roi of damageRois) {
      const bx1 = Math.max(0, Math.min(w - 1, Math.round((roi.x1 / natW) * w)));
      const by1 = Math.max(0, Math.min(h - 1, Math.round((roi.y1 / natH) * h)));
      const bx2 = Math.max(0, Math.min(w, Math.round((roi.x2 / natW) * w)));
      const by2 = Math.max(0, Math.min(h, Math.round((roi.y2 / natH) * h)));
      const bw = bx2 - bx1;
      const bh = by2 - by1;
      if (bw < 10 || bh < 10) continue;
      const areaRatio = (bw * bh) / (w * h);
      if (areaRatio < 0.015 || areaRatio > 0.65) continue;

      const rx1 = Math.max(0, Math.floor(bx1 - 0.25 * bw));
      const ry1 = Math.max(0, Math.floor(by1 - 0.25 * bh));
      const rx2 = Math.min(w, Math.ceil(bx2 + 0.25 * bw));
      const ry2 = Math.min(h, Math.ceil(by2 + 0.25 * bh));

      const innerVals: number[] = [];
      const outerVals: number[] = [];
      let innerSum = 0;
      let outerSum = 0;

      for (let y = ry1; y < ry2; y++) {
        const rowOff = y * w;
        for (let x = rx1; x < rx2; x++) {
          const val = pixelEla[rowOff + x];
          if (x >= bx1 && x < bx2 && y >= by1 && y < by2) {
            innerSum += val;
            innerVals.push(val);
          } else {
            outerSum += val;
            outerVals.push(val);
          }
        }
      }
      if (innerVals.length === 0 || outerVals.length === 0) continue;

      const meanRatio = (innerSum / innerVals.length) / (outerSum / outerVals.length + 1e-5);
      const p90Ratio = percentile90(innerVals) / (percentile90(outerVals) + 1e-5);
      const contrastRatio = Math.max(meanRatio, p90Ratio);

      const c0 = Math.max(0, Math.min(gridSize - 1, Math.floor((bx1 / w) * gridSize)));
      const c1 = Math.max(c0, Math.min(gridSize - 1, Math.floor(((bx2 - 1) / w) * gridSize)));
      const r0 = Math.max(0, Math.min(gridSize - 1, Math.floor((by1 / h) * gridSize)));
      const r1 = Math.max(r0, Math.min(gridSize - 1, Math.floor(((by2 - 1) / h) * gridSize)));
      let roiPeakZ = -99;
      for (let rr = r0; rr <= r1; rr++) {
        for (let cc = c0; cc <= c1; cc++) {
          if (zGrid[rr][cc] > roiPeakZ) roiPeakZ = zGrid[rr][cc];
        }
      }

      if (contrastRatio >= 1.04 || roiPeakZ >= 1.0) {
        const sizeWeight = areaRatio <= 0.45 ? 1.0 : 0.85;
        const rank = contrastRatio * (0.6 + 0.4 * (roi.confidence || 0.6)) * sizeWeight;
        if (!bestRoi || rank > bestRoi.rank) {
          bestRoi = { bx1, by1, bx2, by2, contrastRatio, roiPeakZ, rank };
        }
      }
    }

    if (bestRoi) {
      const rawXPct = (bestRoi.bx1 / w) * 100;
      const rawYPct = (bestRoi.by1 / h) * 100;
      const rawWPct = ((bestRoi.bx2 - bestRoi.bx1) / w) * 100;
      const rawHPct = ((bestRoi.by2 - bestRoi.by1) / h) * 100;
      const padX = Math.min(3.5, rawWPct * 0.12);
      const padY = Math.min(3.5, rawHPct * 0.12);

      const x_pct = Number(Math.max(0, rawXPct - padX).toFixed(1));
      const y_pct = Number(Math.max(0, rawYPct - padY).toFixed(1));
      const x2_pct = Number(Math.min(100, rawXPct + rawWPct + padX).toFixed(1));
      const y2_pct = Number(Math.min(100, rawYPct + rawHPct + padY).toFixed(1));
      const w_pct = Number(Math.max(4, x2_pct - x_pct).toFixed(1));
      const h_pct = Number(Math.max(4, y2_pct - y_pct).toFixed(1));
      const area_pct = Number(((w_pct * h_pct) / 100).toFixed(1));

      const cMin = Math.max(0, Math.min(gridSize - 1, Math.floor((x_pct / 100) * gridSize)));
      const cMax = Math.max(cMin, Math.min(gridSize - 1, Math.floor(((x_pct + w_pct - 0.1) / 100) * gridSize)));
      const rMin = Math.max(0, Math.min(gridSize - 1, Math.floor((y_pct / 100) * gridSize)));
      const rMax = Math.max(rMin, Math.min(gridSize - 1, Math.floor(((y_pct + h_pct - 0.1) / 100) * gridSize)));

      const cx = x_pct + w_pct / 2;
      const cy = y_pct + h_pct / 2;
      const horiz = cx < 35 ? 'Kiri' : cx > 65 ? 'Kanan' : 'Tengah';
      const vert = cy < 35 ? 'Atas' : cy > 65 ? 'Bawah' : 'Tengah';
      const sector = horiz === 'Tengah' && vert === 'Tengah' ? 'Tengah' : `${vert}-${horiz}`;

      const startRef = `${colLetters[cMin]}${rMin + 1}`;
      const endRef = `${colLetters[cMax]}${rMax + 1}`;
      const gridCode = startRef === endRef ? startRef : `${startRef}-${endRef}`;
      const anomaly_score = Number(
        Math.min(
          0.96,
          Math.max(0.66, 0.62 + Math.max(0, bestRoi.contrastRatio - 1.0) * 1.4 + Math.max(0, bestRoi.roiPeakZ) * 0.06)
        ).toFixed(2)
      );

      regions.push({
        id: 'canvas-ela-1',
        grid_ref: `Blok ${gridCode} (${sector})`,
        sector,
        x_pct,
        y_pct,
        w_pct,
        h_pct,
        area_pct,
        anomaly_score,
        z_score: Number(Math.max(bestRoi.roiPeakZ, (bestRoi.contrastRatio - 1.0) * 10).toFixed(2)),
        description: `Deviasi kompresi/ELA lokal pada area objek kerusakan di ${sector} [Blok ${gridCode}] (rasio ELA vs permukaan sekitar ${bestRoi.contrastRatio.toFixed(2)}×, mencakup ${area_pct}% area gambar).`,
      });
    }

    // 2. Kandidat blok grid BG-dampened ELA dengan z_score tertinggi (hindari tumpang tindih dengan ROI #1)
    const candidates: Array<{ r: number; c: number; z: number }> = [];
    for (let r = 0; r < gridSize; r++) {
      for (let c = 0; c < gridSize; c++) {
        candidates.push({ r, c, z: zGrid[r][c] });
      }
    }
    candidates.sort((a, b) => b.z - a.z);

    const used: boolean[][] = Array.from({ length: gridSize }, () => Array(gridSize).fill(false));

    for (const cand of candidates) {
      if (regions.length >= 2) break;
      if (used[cand.r][cand.c]) continue;
      if (cand.z < (regions.length > 0 ? 1.15 : 0.85) && regions.length > 0) break;

      let rMin = cand.r;
      let rMax = cand.r;
      let cMin = cand.c;
      let cMax = cand.c;
      for (let nr = Math.max(0, cand.r - 1); nr <= Math.min(gridSize - 1, cand.r + 1); nr++) {
        for (let nc = Math.max(0, cand.c - 1); nc <= Math.min(gridSize - 1, cand.c + 1); nc++) {
          const nz = zGrid[nr][nc];
          if (!used[nr][nc] && nz >= Math.max(0.85, cand.z * 0.65)) {
            rMin = Math.min(rMin, nr);
            rMax = Math.max(rMax, nr);
            cMin = Math.min(cMin, nc);
            cMax = Math.max(cMax, nc);
            used[nr][nc] = true;
          }
        }
      }
      used[cand.r][cand.c] = true;

      const x_pct = Number(((cMin / gridSize) * 100).toFixed(1));
      const y_pct = Number(((rMin / gridSize) * 100).toFixed(1));
      const w_pct = Number((((cMax - cMin + 1) / gridSize) * 100).toFixed(1));
      const h_pct = Number((((rMax - rMin + 1) / gridSize) * 100).toFixed(1));

      const overlapsExisting = regions.some((reg) => {
        const ix1 = Math.max(x_pct, reg.x_pct);
        const iy1 = Math.max(y_pct, reg.y_pct);
        const ix2 = Math.min(x_pct + w_pct, reg.x_pct + reg.w_pct);
        const iy2 = Math.min(y_pct + h_pct, reg.y_pct + reg.h_pct);
        const inter = Math.max(0, ix2 - ix1) * Math.max(0, iy2 - iy1);
        const curArea = Math.max(1e-5, w_pct * h_pct);
        const cx = x_pct + w_pct / 2;
        const cy = y_pct + h_pct / 2;
        const centerInside =
          cx >= reg.x_pct && cx <= reg.x_pct + reg.w_pct && cy >= reg.y_pct && cy <= reg.y_pct + reg.h_pct;
        return centerInside || inter / curArea >= 0.3;
      });
      if (overlapsExisting) continue;

      const area_pct = Number(((w_pct * h_pct) / 100).toFixed(1));
      const cx = x_pct + w_pct / 2;
      const cy = y_pct + h_pct / 2;
      const horiz = cx < 35 ? 'Kiri' : cx > 65 ? 'Kanan' : 'Tengah';
      const vert = cy < 35 ? 'Atas' : cy > 65 ? 'Bawah' : 'Tengah';
      const sector = horiz === 'Tengah' && vert === 'Tengah' ? 'Tengah' : `${vert}-${horiz}`;

      const startRef = `${colLetters[cMin]}${rMin + 1}`;
      const endRef = `${colLetters[cMax]}${rMax + 1}`;
      const gridCode = startRef === endRef ? startRef : `${startRef}-${endRef}`;
      const anomaly_score = Number(Math.min(0.96, Math.max(0.58, 0.58 + (cand.z / 3.5) * 0.35)).toFixed(2));

      regions.push({
        id: `canvas-ela-${regions.length + 1}`,
        grid_ref: `Blok ${gridCode} (${sector})`,
        sector,
        x_pct,
        y_pct,
        w_pct,
        h_pct,
        area_pct,
        anomaly_score,
        z_score: Number(cand.z.toFixed(2)),
        description: `Deviasi kompresi/ELA lokal tertinggi di area ${sector} [Blok ${gridCode}] (${cand.z.toFixed(1)}σ di atas rata-rata citra, mencakup ${area_pct}% area gambar).`,
      });
    }

    return regions;
  } catch {
    return [];
  }
}

const ReportDetail: React.FC = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { token } = useAuth();
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [assignee, setAssignee] = useState('');
  const [note, setNote] = useState('');
  const [currentStatus, setCurrentStatus] = useState('');
  const [evidenceViewMode, setEvidenceViewMode] = useState<EvidenceViewMode>('FORENSIC');
  const [imageDimensions, setImageDimensions] = useState<Record<string, { width: number; height: number }>>({});
  const [clientAnomalyRegions, setClientAnomalyRegions] = useState<Record<string, AnomalyRegionItem[]>>({});
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setClientAnomalyRegions({});
    setImageDimensions({});
    fetchReport();
  }, [id]);

  const fetchReport = async () => {
    try {
      const res = await axios.get(`http://localhost:3000/api/reports/${id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const fetchedReport = res.data.report;

      // Synthesize history array since DB only tracks createdAt and updatedAt
      fetchedReport.history = [
        { status: 'Laporan Dibuat', date: fetchedReport.createdAt, user: fetchedReport.citizenName || 'Masyarakat' },
        ...(fetchedReport.status !== 'CREATED' ? [
          { status: fetchedReport.status, date: fetchedReport.updatedAt, user: 'Sistem / Petugas' }
        ] : [])
      ];

      setReport(fetchedReport);
      setCurrentStatus(fetchedReport.status);
      setAssignee(fetchedReport.assignee || '');
      setNote(fetchedReport.internalNote || '');
    } catch (err) {
      console.error(err);
      toast({ title: 'Gagal', message: 'Laporan tidak ditemukan atau terjadi kesalahan server.', variant: 'error' as any });
      setReport(null);
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateStatus = async () => {
    try {
      await axios.put(`http://localhost:3000/api/reports/${id}/status`, { status: currentStatus, note, assignee }, {
        headers: { Authorization: `Bearer ${token}` }
      });

      setReport({
        ...report,
        status: currentStatus,
        assignee,
        internalNote: note,
        history: [
          ...report.history,
          { status: currentStatus, date: new Date().toISOString(), user: 'Sistem / Petugas' }
        ]
      });
      toast({ title: 'Berhasil', message: `Status laporan diperbarui`, variant: 'success' });
    } catch (err) {
      toast({ title: 'Gagal', message: 'Gagal memperbarui status', variant: 'error' as any });
    }
  };

  const handleDeleteReport = async () => {
    if (!report) return;
    const confirmed = window.confirm(
      `Apakah Anda yakin ingin menghapus laporan ${report.trackingCode}? Tindakan ini akan menghapus data laporan beserta file bukti secara permanen.`
    );
    if (!confirmed) return;

    setDeleting(true);
    try {
      await axios.delete(`http://localhost:3000/api/reports/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      toast({
        title: 'Laporan Dihapus',
        message: `Laporan ${report.trackingCode} berhasil dihapus.`,
        variant: 'success',
      });
      navigate('/dashboard');
    } catch (err: any) {
      toast({
        title: 'Gagal Menghapus',
        message: err?.response?.data?.message || 'Terjadi kesalahan saat menghapus laporan.',
        variant: 'error' as any,
      });
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <GovLayout title="Memuat Data...">
        <div className="flex items-center justify-center h-64 text-text-muted">Memuat detail laporan...</div>
      </GovLayout>
    );
  }

  if (!report) {
    return (
      <GovLayout title="Tidak Ditemukan">
        <div className="flex items-center justify-center h-64 text-text-muted">Laporan tidak ditemukan.</div>
      </GovLayout>
    );
  }

  const firstEvVerif = report.evidence?.[0]?.verification;
  let parsedAuthDetails: any =
    report.verification?.authenticityDetails || firstEvVerif?.authenticityDetails || null;

  if (
    !parsedAuthDetails &&
    typeof firstEvVerif?.contentConsistency === 'string' &&
    firstEvVerif.contentConsistency.trim().startsWith('{')
  ) {
    try {
      parsedAuthDetails = JSON.parse(firstEvVerif.contentConsistency);
    } catch {
      parsedAuthDetails = null;
    }
  }

  const gateSummary = report.verification?.gateSummary || null;
  const visualContext: any =
    gateSummary?.visualContext ||
    parsedAuthDetails?.visualContext ||
    report.visualContext ||
    null;

  const gateReasons: string[] = Array.isArray(gateSummary?.gateReasons)
    ? gateSummary.gateReasons
    : Array.isArray(parsedAuthDetails?.gateReasons)
      ? parsedAuthDetails.gateReasons
      : [];

  const weakDetections: any[] =
    Array.isArray(gateSummary?.weakDetections) && gateSummary.weakDetections.length > 0
      ? gateSummary.weakDetections
      : Array.isArray(parsedAuthDetails?.weakDetections) && parsedAuthDetails.weakDetections.length > 0
        ? parsedAuthDetails.weakDetections
        : [];

  const combinedContextText = [
    report.aiAnalysis,
    report.verification?.contentConsistency,
    visualContext?.status,
    visualContext?.reason,
    visualContext?.trigger,
    ...gateReasons,
  ]
    .filter(Boolean)
    .join(' ');

  const isSuppressedFalsePositiveOoc = Boolean(
    gateSummary?.suppressedFalsePositiveOoc ||
      visualContext?.requires_physical_obstruction_review ||
      (Array.isArray(visualContext?.suppressed_ooc_labels) && visualContext.suppressed_ooc_labels.length > 0)
  );

  const isOutOfContext =
    !isSuppressedFalsePositiveOoc &&
    Boolean(
      visualContext?.is_out_of_context ||
        String(visualContext?.status || '').toUpperCase() === 'OUT_OF_CONTEXT' ||
        report.outOfContext === true ||
        report.verification?.contentConsistency === 'OUT_OF_CONTEXT' ||
        (gateSummary?.gateAction !== 'AUTO_HOLD' &&
          gateSummary?.gateAction !== 'ALLOW' &&
          /out[_ ]of[_ ]context|non[- ]infrastruktur|luar konteks|foto tidak relevan|potret|selfie|pemandangan alam|dominasi (orang|wajah|vegetasi|alam)/i.test(
            combinedContextText
          ))
    );

  const effectiveGateAction = gateSummary?.gateAction || parsedAuthDetails?.gateAction || null;
  const isAutoRejected =
    effectiveGateAction === 'AUTO_REJECT' ||
    (effectiveGateAction !== 'AUTO_HOLD' &&
      effectiveGateAction !== 'ALLOW' &&
      (report.status === 'REJECTED' || report.verificationStatus === 'REJECTED'));

  const isAutoHeld =
    !isAutoRejected &&
    (effectiveGateAction === 'AUTO_HOLD' || report.status === 'NEEDS_REVIEW');

  const isContextBlockedOrRejected = isOutOfContext || isAutoRejected;

  const contextBannerBadge =
    isOutOfContext && isAutoRejected
      ? 'TIDAK SESUAI KONTEKS (OUT OF CONTEXT) · DITOLAK OTOMATIS'
      : isOutOfContext
        ? 'TIDAK SESUAI KONTEKS (OUT OF CONTEXT)'
        : 'DITOLAK OTOMATIS (AUTO REJECT)';

  const contextShortReason = (() => {
    if (visualContext?.reason && typeof visualContext.reason === 'string' && visualContext.reason.trim()) {
      return visualContext.reason.trim();
    }
    const matchingContextReason = gateReasons.find((r) =>
      /konteks|potret|orang|selfie|alam|vegetasi|infrastruktur|tidak relevan/i.test(r)
    );
    if (matchingContextReason) return matchingContextReason;
    if (gateReasons.length > 0) return gateReasons[0];
    if (gateSummary?.textQuality?.reasons?.[0]) return gateSummary.textQuality.reasons[0];
    if (isOutOfContext) {
      if (/potret|selfie|orang|person/i.test(combinedContextText)) {
        return 'Bukti foto terdeteksi sebagai potret/orang dan tidak menampilkan objek kerusakan infrastruktur yang terkonfirmasi.';
      }
      if (/alam|vegetasi|air terjun|hutan|gunung|pemandangan/i.test(combinedContextText)) {
        return 'Bukti foto terdeteksi sebagai pemandangan alam/non-infrastruktur tanpa objek kerusakan infrastruktur yang terkonfirmasi.';
      }
      return 'Bukti foto berada di luar konteks infrastruktur (mis. foto potret/orang, pemandangan alam, atau tidak ada objek infrastruktur yang terkonfirmasi).';
    }
    if (report.verification?.contentConsistency === 'LOW_QUALITY') {
      return 'Deskripsi laporan terlalu singkat, acak, atau tidak bermakna serta tidak mendukung klaim kerusakan infrastruktur.';
    }
    return 'Bukti foto atau deskripsi laporan tidak memenuhi syarat verifikasi infrastruktur (tidak ada objek infrastruktur yang terkonfirmasi).';
  })();

  const additionalGateReasons = gateReasons.filter(
    (reason) => reason.trim() !== contextShortReason.trim()
  );

  const consistentWeakDetections: any[] = !isContextBlockedOrRejected
    ? Array.isArray(gateSummary?.consistentWeakDetections) && gateSummary.consistentWeakDetections.length > 0
      ? gateSummary.consistentWeakDetections
      : weakDetections.filter((d: any) => typeof d?.confidence === 'number' && d.confidence >= 0.40)
    : [];

  const modelsEvaluated: string[] =
    Array.isArray(gateSummary?.modelsEvaluated) && gateSummary.modelsEvaluated.length > 0
      ? gateSummary.modelsEvaluated
      : Array.isArray(visualContext?.models_evaluated)
        ? visualContext.models_evaluated
        : [];

  const weakEvidenceSummary: string | null = !isContextBlockedOrRejected
    ? gateSummary?.weakEvidenceSummary ||
      (consistentWeakDetections.length > 0
        ? `Ditemukan ${consistentWeakDetections.length} kandidat deteksi visual konsisten (${consistentWeakDetections
            .slice(0, 3)
            .map((d: any) => `${formatEnumLabel(d.class)} ${Math.round(Number(d.confidence) * 100)}%`)
            .join(', ')}) yang selaras dengan kategori dan deskripsi pelapor, namun masih di bawah ambang klaim otomatis 60% sehingga memerlukan verifikasi manual petugas.`
        : null)
    : null;

  const preserveDrainageRisk = Boolean(gateSummary?.preserveDrainageRisk);
  const advisoryRoutingAgency: string | null = !isContextBlockedOrRejected
    ? gateSummary?.advisoryRoutingAgency || report.aiRoutingRecommend || null
    : null;
  const isAdvisoryRouting = Boolean(
    !isContextBlockedOrRejected &&
      advisoryRoutingAgency &&
      (gateSummary?.advisoryRoutingOnly || isAutoHeld || report.status === 'NEEDS_REVIEW')
  );
  const advisoryRecommendations: string[] =
    !isContextBlockedOrRejected &&
    isAutoHeld &&
    Array.isArray(gateSummary?.advisoryRecommendations)
      ? gateSummary.advisoryRecommendations
      : [];
  const isRiskCappedByGate = Boolean(
    isAutoHeld &&
      !preserveDrainageRisk &&
      report.aiRiskLevel === 'LOW' &&
      (gateSummary?.blockMediumHighRisk !== false)
  );

  const isGateBlocked =
    Boolean(gateSummary?.blockAutoRouting) ||
    isContextBlockedOrRejected ||
    report.status === 'NEEDS_REVIEW';

  let aiRecommendations: string[] = [];
  try {
    if (report.aiRecommendations) {
      const parsedRecs = JSON.parse(report.aiRecommendations);
      if (Array.isArray(parsedRecs)) {
        aiRecommendations = parsedRecs;
      }
    }
  } catch (e) { }
  if (isGateBlocked) {
    aiRecommendations = [];
  }

  // Build complete, technically transparent Image Analysis breakdown
  const buildImageAnalysis = () => {
    const evVerif = firstEvVerif;
    const details = parsedAuthDetails;

    const TAMPER_NO_EXIF_REVIEW_THRESHOLD = 0.60;
    const TAMPER_REVIEW_THRESHOLD = 0.78;
    const TAMPER_CRITICAL_THRESHOLD = 0.85;
    const MISSING_EXIF_WARNING_TEXT =
      'Metadata kamera asli (EXIF) tidak ditemukan — berpotensi foto unduhan, tangkapan layar, kompresi media sosial, atau citra hasil AI; disarankan verifikasi manual.';

    const signals: string[] = Array.isArray(details?.signals) ? [...details.signals] : [];
    if (evVerif?.metadataStatus === 'MISSING_EXIF' && !signals.includes('MISSING_CAMERA_EXIF')) {
      signals.push('MISSING_CAMERA_EXIF');
    } else if (evVerif?.metadataStatus === 'EXIF_PRESENT' && !signals.includes('CAMERA_EXIF_PRESENT')) {
      signals.push('CAMERA_EXIF_PRESENT');
    }

    const hasAiMetadata =
      signals.includes('AI_METADATA_DETECTED') || signals.includes('AI_GENERATION_SOFTWARE_DETECTED');
    const explicitCameraExif =
      signals.includes('CAMERA_EXIF_PRESENT') || evVerif?.metadataStatus === 'EXIF_PRESENT';
    const missingCameraExif =
      signals.includes('MISSING_CAMERA_EXIF') ||
      signals.includes('MISSING_CAMERA_EXIF_DATA') ||
      evVerif?.metadataStatus === 'MISSING_EXIF' ||
      !explicitCameraExif;
    const hasCameraExif = !missingCameraExif && explicitCameraExif;

    let status: string =
      report.verification?.aiGenerationAssessment ||
      evVerif?.aiGenerationAssessment ||
      details?.status ||
      'UNDETERMINED';

    let detectorConfidence: number | null =
      typeof evVerif?.detectorConfidence === 'number' ? evVerif.detectorConfidence : null;

    let aiGeneratedProb: number | null =
      typeof details?.aiGeneratedProb === 'number'
        ? details.aiGeneratedProb
        : typeof details?.ai_generated_prob === 'number'
          ? details.ai_generated_prob
          : null;

    let tamperedProb: number | null =
      typeof details?.tamperedProb === 'number'
        ? details.tamperedProb
        : typeof details?.tampered_prob === 'number'
          ? details.tampered_prob
          : null;

    // Fallback inference for legacy DB records where only status + detectorConfidence were stored
    if (aiGeneratedProb === null && tamperedProb === null && detectorConfidence !== null) {
      if (status === 'SUSPECTED_AI_GENERATED' || status === 'LIKELY_AI_GENERATED' || status === 'POTENTIALLY_AI_GENERATED') {
        aiGeneratedProb = detectorConfidence;
        tamperedProb = 0.08;
      } else if (status === 'SUSPECTED_TAMPERED' || status === 'LIKELY_MANIPULATED' || status === 'POTENTIALLY_EDITED') {
        aiGeneratedProb = 0.0;
        tamperedProb = detectorConfidence;
      } else if (status === 'SUSPECTED_AI_AND_TAMPERED') {
        aiGeneratedProb = detectorConfidence;
        tamperedProb = detectorConfidence;
      } else if (status === 'NEEDS_MANUAL_REVIEW' || status === 'SUSPICIOUS') {
        aiGeneratedProb = 0.0;
        tamperedProb = detectorConfidence;
      } else if (status === 'LIKELY_AUTHENTIC' || status === 'LIKELY_ORIGINAL' || status === 'LIKELY_CAMERA_CAPTURED') {
        aiGeneratedProb = 0.0;
        tamperedProb = Number(Math.max(0, 1 - detectorConfidence).toFixed(4));
      }
    }

    const localForensics: any = details?.localForensics || details?.local_forensics || null;
    const isLowClassifierTamper = tamperedProb !== null && tamperedProb < 0.45;
    const cmInfo = localForensics?.copy_move;
    const elaInfo = localForensics?.multi_quality_ela;
    const nfInfo = localForensics?.noise_floor;
    const hasStrongCopyMove = Boolean(cmInfo?.detected && Number(cmInfo.score || 0) >= 0.70);
    const hasRealElaDivergence = Boolean(elaInfo?.triggered && Number(elaInfo.divergence_z ?? 0) >= 1.0);
    const hasNoiseFloorTrig = Boolean(nfInfo?.triggered);
    const hasDualLocalConfirm =
      (hasStrongCopyMove && (hasRealElaDivergence || hasNoiseFloorTrig)) ||
      (hasRealElaDivergence && hasNoiseFloorTrig);

    const activeLocalSignals: string[] = (() => {
      if (!localForensics) return [];
      if (isLowClassifierTamper) {
        if (!hasDualLocalConfirm) return [];
        const list: string[] = [];
        if (hasStrongCopyMove) list.push('COPY_MOVE_CLONE_DETECTED');
        if (hasRealElaDivergence) list.push('MULTI_QUALITY_ELA_ANOMALY');
        if (hasNoiseFloorTrig) list.push('NOISE_FLOOR_ANOMALY');
        return list;
      }
      const list: string[] = [];
      if (cmInfo?.detected && Number(cmInfo.score || 0) >= 0.55) list.push('COPY_MOVE_CLONE_DETECTED');
      if (elaInfo?.triggered) list.push('MULTI_QUALITY_ELA_ANOMALY');
      if (nfInfo?.triggered) list.push('NOISE_FLOOR_ANOMALY');
      if (list.length === 0 && localForensics.triggered && Array.isArray(localForensics.triggered_signals)) {
        return localForensics.triggered_signals;
      }
      return list;
    })();

    const elevatedSubCount = [
      Number(cmInfo?.score || 0) >= 0.45,
      Number(elaInfo?.score || 0) >= 0.45 && Number(elaInfo?.divergence_z ?? 0) >= 0.9,
      Number(nfInfo?.score || 0) >= 0.45,
    ].filter(Boolean).length;

    const hasLocalForensicTrigger = isLowClassifierTamper
      ? activeLocalSignals.length > 0 ||
        ((missingCameraExif || !hasCameraExif) &&
          Number(localForensics?.combined_score || 0) >= 0.45 &&
          elevatedSubCount >= 2)
      : activeLocalSignals.length > 0 ||
        Boolean(localForensics?.triggered) ||
        ((missingCameraExif || !hasCameraExif) && Number(localForensics?.combined_score || 0) >= 0.45);

    const localForensicSuppressedUncorroborated = Boolean(
      isLowClassifierTamper &&
        !hasLocalForensicTrigger &&
        (cmInfo?.detected || elaInfo?.triggered || nfInfo?.triggered || localForensics?.suppressed_uncorroborated)
    );

    const activeLocalSignalLabels = activeLocalSignals.map((sig) =>
      sig === 'COPY_MOVE_CLONE_DETECTED'
        ? 'Copy-Move / Clone-Stamp'
        : sig === 'MULTI_QUALITY_ELA_ANOMALY'
          ? 'Multi-Quality ELA (Q95/Q85/Q75)'
          : sig === 'NOISE_FLOOR_ANOMALY'
            ? 'Noise Floor'
            : formatEnumLabel(sig)
    );

    const isTamperedNoExif =
      (missingCameraExif || !hasCameraExif) &&
      tamperedProb !== null &&
      tamperedProb >= TAMPER_NO_EXIF_REVIEW_THRESHOLD;

    // Selaraskan data lama di DB dengan ambang TAMPER_CRITICAL_THRESHOLD (0.85), TAMPER_REVIEW_THRESHOLD (0.78),
    // aturan ketat tanpa EXIF (0.60), serta pertahankan sinyal forensik lokal pendukung (copy-move/ELA/noise floor)
    if (
      isTamperedNoExif &&
      (aiGeneratedProb === null || aiGeneratedProb < 0.75) &&
      tamperedProb !== null &&
      tamperedProb < TAMPER_CRITICAL_THRESHOLD &&
      status !== 'SUSPECTED_AI_GENERATED' &&
      status !== 'SUSPECTED_AI_AND_TAMPERED'
    ) {
      status = 'POTENTIALLY_EDITED';
      detectorConfidence = tamperedProb;
    } else if (
      hasLocalForensicTrigger &&
      (status === 'LIKELY_AUTHENTIC' ||
        status === 'LIKELY_ORIGINAL' ||
        status === 'LIKELY_CAMERA_CAPTURED' ||
        status === 'UNDETERMINED')
    ) {
      status = 'NEEDS_MANUAL_REVIEW';
      detectorConfidence = Math.max(tamperedProb ?? 0, Number(localForensics?.combined_score) || 0.6);
    } else if (
      (status === 'SUSPECTED_TAMPERED' || status === 'LIKELY_MANIPULATED' || status === 'POTENTIALLY_EDITED') &&
      (aiGeneratedProb === null || aiGeneratedProb < 0.75) &&
      tamperedProb !== null &&
      tamperedProb < TAMPER_CRITICAL_THRESHOLD
    ) {
      status =
        tamperedProb >= TAMPER_REVIEW_THRESHOLD || (aiGeneratedProb !== null && aiGeneratedProb >= 0.5) || hasLocalForensicTrigger
          ? 'NEEDS_MANUAL_REVIEW'
          : 'LIKELY_AUTHENTIC';
    } else if (
      status === 'SUSPECTED_AI_AND_TAMPERED' &&
      tamperedProb !== null &&
      tamperedProb < TAMPER_CRITICAL_THRESHOLD &&
      (aiGeneratedProb ?? 0) >= 0.75
    ) {
      status = 'SUSPECTED_AI_GENERATED';
    } else if (
      status === 'NEEDS_MANUAL_REVIEW' &&
      !isTamperedNoExif &&
      !hasLocalForensicTrigger &&
      (aiGeneratedProb === null || aiGeneratedProb < 0.5) &&
      tamperedProb !== null &&
      tamperedProb < TAMPER_REVIEW_THRESHOLD
    ) {
      status = 'LIKELY_AUTHENTIC';
    }

    const shouldShowLocalEla =
      status === 'SUSPECTED_TAMPERED' ||
      status === 'SUSPECTED_AI_AND_TAMPERED' ||
      status === 'POTENTIALLY_EDITED' ||
      status === 'SUSPICIOUS' ||
      isTamperedNoExif ||
      hasLocalForensicTrigger ||
      (status === 'NEEDS_MANUAL_REVIEW' && (tamperedProb ?? 0) >= TAMPER_REVIEW_THRESHOLD);

    const serverRegions: AnomalyRegionItem[] =
      Array.isArray(details?.anomalyRegions) && details.anomalyRegions.length > 0
        ? details.anomalyRegions
        : Array.isArray(details?.anomaly_regions) && details.anomaly_regions.length > 0
          ? details.anomaly_regions
          : [];

    const firstEvKey = String(report.evidence?.[0]?.id || 0);
    const primaryClientRegions = clientAnomalyRegions[firstEvKey] || [];
    const anomalyRegions: AnomalyRegionItem[] = shouldShowLocalEla
      ? serverRegions.length > 0
        ? serverRegions
        : primaryClientRegions
      : [];

    const models: Record<string, { predicted_class: string; confidence: number; probabilities?: Record<string, number> }> =
      details?.models && typeof details.models === 'object' && Object.keys(details.models).length > 0
        ? details.models
        : {
            ...(aiGeneratedProb !== null
              ? {
                  'hf-ai-image-detector': {
                    predicted_class: aiGeneratedProb >= 0.5 ? 'FAKE' : 'REAL',
                    confidence: aiGeneratedProb >= 0.5 ? aiGeneratedProb : 1 - aiGeneratedProb,
                    probabilities: { FAKE: aiGeneratedProb, REAL: Number((1 - aiGeneratedProb).toFixed(4)) },
                  },
                }
              : {}),
            ...(tamperedProb !== null
              ? {
                  'v4-casia-infra-ft-gpu': {
                    predicted_class: tamperedProb >= 0.5 ? 'tampered' : 'original',
                    confidence: tamperedProb >= 0.5 ? tamperedProb : 1 - tamperedProb,
                    probabilities: { original: Number((1 - tamperedProb).toFixed(4)), tampered: tamperedProb },
                  },
                }
              : {}),
          };

    const modelKeys = Object.keys(models);
    const aiModelLabel =
      modelKeys.find(
        (k) =>
          k.toLowerCase().includes('hf-ai') ||
          k.toLowerCase().includes('ai-image-detector') ||
          k.toLowerCase().includes('ai-vs-real')
      ) || 'hf-ai-image-detector';
    const tpModelLabel =
      modelKeys.find((k) => k.toLowerCase().includes('tampered') || k.toLowerCase().includes('casia')) ||
      'v4-casia-infra-ft-gpu';
    const MODEL_LIMITATION_NOTE = `Catatan: ${aiModelLabel} & ${tpModelLabel} merupakan classifier berbasis distribusi data latih; generator AI fotorealistik gaya baru atau kompresi ekstrem dapat memengaruhi prediksi.`;

    let imageAnalysisLabel: string = '';
    let imageAnalysisSublabel: string = '';
    let indicatorMode: 'FULL_FRAME_AI' | 'LOCAL_ANOMALY_BOXES' | 'VERIFIED_CLEAN' | 'NONE' = 'NONE';

    const aiP = aiGeneratedProb ?? 0;
    const tpP = tamperedProb ?? 0;
    const realP = Math.max(0, 1 - aiP);
    const origP = Math.max(0, 1 - tpP);

    if (
      status === 'SUSPECTED_AI_GENERATED' ||
      status === 'SUSPECTED_AI_AND_TAMPERED' ||
      status === 'LIKELY_AI_GENERATED' ||
      status === 'POTENTIALLY_AI_GENERATED'
    ) {
      imageAnalysisLabel = 'AI Image Detected';
      imageAnalysisSublabel =
        status === 'SUSPECTED_AI_AND_TAMPERED'
          ? 'Indikasi Ganda: Generasi AI & Manipulasi Digital'
          : 'Probabilitas Tinggi Citra Generasi AI (Full-Frame Synthesis)';
      indicatorMode = 'FULL_FRAME_AI';
    } else if (status === 'SUSPECTED_TAMPERED' || status === 'LIKELY_MANIPULATED') {
      imageAnalysisLabel = 'Edited Image';
      imageAnalysisSublabel = 'Probabilitas Tinggi Manipulasi / Suntingan Digital (>=85%)';
      indicatorMode = 'LOCAL_ANOMALY_BOXES';
    } else if (
      status === 'POTENTIALLY_EDITED' ||
      (isTamperedNoExif &&
        status !== 'SUSPECTED_AI_GENERATED' &&
        status !== 'SUSPECTED_AI_AND_TAMPERED')
    ) {
      imageAnalysisLabel = isTamperedNoExif ? 'Potentially Edited (No EXIF)' : 'Needs Manual Review';
      imageAnalysisSublabel = isTamperedNoExif
        ? 'Indikasi Editan / Manipulasi (>=60%) Tanpa EXIF — Perlu Verifikasi Manual'
        : 'Indikasi Potensi Suntingan Digital — Perlu Verifikasi Manual';
      indicatorMode = 'LOCAL_ANOMALY_BOXES';
    } else if (status === 'NEEDS_MANUAL_REVIEW' || status === 'SUSPICIOUS') {
      imageAnalysisLabel = 'Needs Manual Review';
      if (aiP >= 0.5 && (aiP >= tpP || (tpP < TAMPER_REVIEW_THRESHOLD && !hasLocalForensicTrigger))) {
        imageAnalysisSublabel = 'Indikasi Menengah Generasi AI (Zona Review 50%–74%)';
        indicatorMode = 'FULL_FRAME_AI';
      } else if (hasLocalForensicTrigger && tpP < TAMPER_REVIEW_THRESHOLD) {
        const lfSignals: string[] =
          activeLocalSignals.length > 0
            ? activeLocalSignals
            : Array.isArray(localForensics?.triggered_signals)
              ? localForensics.triggered_signals
              : [];
        if (lfSignals.includes('COPY_MOVE_CLONE_DETECTED')) {
          imageAnalysisSublabel = 'Indikasi Clone-Stamp / Copy-Move Lokal — Perlu Verifikasi Manual';
        } else if (lfSignals.includes('NOISE_FLOOR_ANOMALY')) {
          imageAnalysisSublabel = 'Anomali Noise Floor / Inpainting Lokal — Perlu Verifikasi Manual';
        } else {
          imageAnalysisSublabel = 'Anomali Forensik Lokal Pendukung (Multi-Quality ELA) — Perlu Verifikasi Manual';
        }
        indicatorMode = 'LOCAL_ANOMALY_BOXES';
      } else {
        imageAnalysisSublabel = 'Indikasi Editan Menengah (78%–84%)';
        indicatorMode = 'LOCAL_ANOMALY_BOXES';
      }
    } else if (
      status === 'LIKELY_AUTHENTIC' ||
      status === 'LIKELY_ORIGINAL' ||
      status === 'LIKELY_CAMERA_CAPTURED'
    ) {
      indicatorMode = 'VERIFIED_CLEAN';
      if (missingCameraExif || !hasCameraExif) {
        imageAnalysisLabel = 'Unverified Source (No Camera EXIF)';
        imageAnalysisSublabel =
          'Tidak terdeteksi anomali kuat, namun keaslian kamera belum terverifikasi (disarankan cek manual)';
      } else {
        imageAnalysisLabel = 'Original Image / No Manipulation';
        if (tpP >= 0.5 && tpP < TAMPER_REVIEW_THRESHOLD) {
          imageAnalysisSublabel = 'Kompresi Ulang / Artefak Ringan (50%–77%)';
        } else {
          imageAnalysisSublabel = 'Terverifikasi Foto Kamera Asli (Tanpa Indikasi AI / Editan)';
        }
      }
    } else {
      imageAnalysisLabel = 'Analysis Unavailable';
      imageAnalysisSublabel = formatEnumLabel(status, 'UNDETERMINED');
      indicatorMode = 'NONE';
    }

    const topRegionNote =
      indicatorMode === 'LOCAL_ANOMALY_BOXES' && anomalyRegions.length > 0
        ? ` Indikasi area anomali kompresi/tekstur lokal tertinggi berada pada ${anomalyRegions[0].grid_ref} (${anomalyRegions[0].area_pct}% area gambar).`
        : '';

    let imageAnalysisReason: string = details?.imageAnalysisReason || details?.reason || '';
    // Regenerate reason when legacy status was realigned with new thresholds (50%-77% -> LIKELY_AUTHENTIC with EXIF, >=60% without EXIF -> POTENTIALLY_EDITED, 78%-84% -> NEEDS_MANUAL_REVIEW)
    if (
      !imageAnalysisReason ||
      (isTamperedNoExif &&
        (imageAnalysisReason.includes('diklasifikasikan asli') ||
          imageAnalysisReason.includes('zona kompresi ringan') ||
          status === 'POTENTIALLY_EDITED')) ||
      (hasLocalForensicTrigger &&
        (imageAnalysisReason.includes('diklasifikasikan asli') ||
          imageAnalysisReason.includes('zona kompresi ringan') ||
          imageAnalysisReason.includes('Tidak ditemukan indikasi'))) ||
      (status === 'LIKELY_AUTHENTIC' && tpP >= 0.5 && tpP < TAMPER_REVIEW_THRESHOLD) ||
      (status === 'NEEDS_MANUAL_REVIEW' && tpP >= TAMPER_REVIEW_THRESHOLD && tpP < TAMPER_CRITICAL_THRESHOLD)
    ) {
      if (imageAnalysisLabel === 'AI Image Detected') {
        imageAnalysisReason = `Model ${aiModelLabel} mendeteksi probabilitas gambar generasi AI (FAKE) sebesar ${(aiP * 100).toFixed(1)}% (REAL: ${(realP * 100).toFixed(1)}%), melewati ambang batas kritis 75%. Artefak sintetis AI bersifat menyeluruh pada seluruh bidang citra (full-frame synthesis).`;
      } else if (imageAnalysisLabel === 'Edited Image') {
        imageAnalysisReason = `Model ${tpModelLabel} mendeteksi probabilitas manipulasi/editan (tampered) tinggi sebesar ${(tpP * 100).toFixed(1)}% (original: ${(origP * 100).toFixed(1)}%, melewati ambang kritis 85%), sedangkan model ${aiModelLabel} memprediksi foto kamera REAL (${(realP * 100).toFixed(1)}%).${topRegionNote}`;
      } else if (imageAnalysisLabel === 'Potentially Edited (No EXIF)') {
        imageAnalysisReason = `Model ${tpModelLabel} mencatat indikasi editan/manipulasi (tampered) sebesar ${(tpP * 100).toFixed(1)}% (original: ${(origP * 100).toFixed(1)}%) pada foto tanpa metadata kamera asli (EXIF). Karena skor tampered >= 60% tanpa EXIF kamera, foto tidak dapat dianggap asli/konsisten secara otomatis dan wajib diverifikasi manual oleh petugas.${topRegionNote}`;
      } else if (imageAnalysisLabel === 'Needs Manual Review') {
        if (indicatorMode === 'FULL_FRAME_AI') {
          imageAnalysisReason = `Model ${aiModelLabel} mencatat skor FAKE (AI) sebesar ${(aiP * 100).toFixed(1)}% (REAL: ${(realP * 100).toFixed(1)}%) pada zona ambang tengah (50%–74%). Perlu peninjauan manual petugas terhadap keaslian seluruh citra.`;
        } else if (hasLocalForensicTrigger && tpP < TAMPER_REVIEW_THRESHOLD) {
          const lfReasons = Array.isArray(localForensics?.summary_reasons)
            ? localForensics.summary_reasons.join(' ')
            : 'Anomali forensik lokal terdeteksi.';
          imageAnalysisReason = `Sinyal forensik lokal pendukung mendeteksi potensi manipulasi halus meski skor ${tpModelLabel} berada di ${(tpP * 100).toFixed(1)}% (di bawah ambang kritis 85%): ${lfReasons}${topRegionNote} Diarahkan ke NEEDS MANUAL REVIEW untuk peninjauan petugas (tidak ditolak otomatis).`;
        } else {
          imageAnalysisReason = `Model ${tpModelLabel} mencatat skor tampered/editan sebesar ${(tpP * 100).toFixed(1)}% (original: ${(origP * 100).toFixed(1)}%), sedangkan model ${aiModelLabel} memvalidasi foto sebagai REAL (${(realP * 100).toFixed(1)}%, FAKE: ${(aiP * 100).toFixed(1)}%). Skor berada di zona review menengah (78%–84%) sehingga disarankan peninjauan manual.${topRegionNote}`;
        }
      } else if (
        imageAnalysisLabel === 'Original Image / No Manipulation' ||
        imageAnalysisLabel === 'Unverified Source (No Camera EXIF)'
      ) {
        if (tpP >= 0.5 && tpP < TAMPER_REVIEW_THRESHOLD) {
          imageAnalysisReason = `Model ${aiModelLabel} memvalidasi foto sebagai REAL sebesar ${(realP * 100).toFixed(1)}% (FAKE: ${(aiP * 100).toFixed(1)}%). Skor tampered pada ${tpModelLabel} sebesar ${(tpP * 100).toFixed(1)}% (original: ${(origP * 100).toFixed(1)}%) berada pada zona kompresi ringan (50%–77%, di bawah ambang review 78%) yang umum dipicu kompresi ulang JPEG atau tekstur kompleks, sehingga citra diklasifikasikan asli.`;
        } else {
          imageAnalysisReason = `Kedua model memvalidasi keaslian foto: ${aiModelLabel} memprediksi REAL sebesar ${(realP * 100).toFixed(1)}% (FAKE: ${(aiP * 100).toFixed(1)}%) dan ${tpModelLabel} memprediksi original sebesar ${(origP * 100).toFixed(1)}% (tampered: ${(tpP * 100).toFixed(1)}%). Tidak ditemukan indikasi generasi AI maupun manipulasi digital.`;
        }
      } else {
        imageAnalysisReason = `Status analisis keaslian citra: ${formatEnumLabel(status, 'UNDETERMINED')}.`;
      }
    } else if (topRegionNote && !imageAnalysisReason.includes('Blok ')) {
      imageAnalysisReason = `${imageAnalysisReason}${topRegionNote}`;
    }

    imageAnalysisReason = imageAnalysisReason
      .replace(/v3-casia-tampered-gpu/g, tpModelLabel)
      .replace(/v2-ai-vs-real-gpu/g, aiModelLabel)
      .replace(/AI_METADATA_DETECTED/g, 'AI METADATA DETECTED')
      .replace(/MISSING_CAMERA_EXIF/g, 'MISSING CAMERA EXIF');

    if (!imageAnalysisReason.includes('classifier berbasis distribusi data latih')) {
      imageAnalysisReason = `${imageAnalysisReason} ${MODEL_LIMITATION_NOTE}`.trim();
    }
    if (hasAiMetadata && !imageAnalysisReason.includes('AI METADATA DETECTED')) {
      imageAnalysisReason = `${imageAnalysisReason} [PERINGATAN: Ditemukan metadata/jejak generator AI atau C2PA (AI METADATA DETECTED) pada struktur file.]`.trim();
    }
    if (missingCameraExif && !imageAnalysisReason.includes('Metadata kamera asli (EXIF) tidak ditemukan')) {
      imageAnalysisReason = `${imageAnalysisReason} [${MISSING_EXIF_WARNING_TEXT}]`.trim();
    }

    const labelVariant: 'danger' | 'warning' | 'success' | 'default' =
      imageAnalysisLabel === 'AI Image Detected' || imageAnalysisLabel === 'Edited Image'
        ? 'danger'
        : imageAnalysisLabel === 'Potentially Edited (No EXIF)' ||
            imageAnalysisLabel === 'Needs Manual Review' ||
            imageAnalysisLabel === 'Unverified Source (No Camera EXIF)'
          ? 'warning'
          : imageAnalysisLabel === 'Original Image / No Manipulation'
            ? 'success'
            : 'default';

    return {
      status,
      imageAnalysisLabel,
      imageAnalysisSublabel,
      imageAnalysisReason,
      indicatorMode,
      labelVariant,
      aiGeneratedProb,
      tamperedProb,
      isTamperedNoExif,
      localForensics,
      hasLocalForensicTrigger,
      localForensicSuppressedUncorroborated,
      activeLocalSignalLabels,
      models,
      aiModelLabel,
      tpModelLabel,
      anomalyRegions,
      signals,
      hasAiMetadata,
      missingCameraExif,
      hasCameraExif,
      missingExifWarningText: MISSING_EXIF_WARNING_TEXT,
      detectorVersion: evVerif?.detectorVersion || `${aiModelLabel}+${tpModelLabel}`,
      detectorConfidence,
    };
  };

  const imgAnalysis = buildImageAnalysis();

  const totalConfirmedDamageDetections = (report.evidence || []).reduce((acc: number, ev: any) => {
    const validCount = (ev.visionDetections || []).filter(
      (det: any) =>
        typeof det.confidence === 'number' &&
        det.confidence >= DAMAGE_CONFIDENCE_THRESHOLD &&
        Boolean(parseBoundingBox(det.boundingBox ?? det.bounding_box))
    ).length;
    return acc + validCount;
  }, 0);

  return (
    <GovLayout
      title={`Detail Laporan: ${report.trackingCode}`}
      actions={
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleDeleteReport}
            disabled={deleting}
            className="text-red-600 border-red-200 hover:bg-red-50 bg-surface"
          >
            <Trash2 className="w-4 h-4 mr-1.5" />
            {deleting ? 'Menghapus...' : 'Hapus Laporan'}
          </Button>
          <Button variant="outline" size="sm" onClick={() => navigate('/dashboard')} className="bg-surface">
            <ArrowLeft className="w-4 h-4 mr-2" /> Kembali
          </Button>
        </div>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Details & Evidence */}
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader className="flex flex-row justify-between items-start border-b border-border pb-4">
              <div>
                <CardTitle>Informasi Laporan</CardTitle>
                <CardDescription>Data mentah dari pelapor masyarakat</CardDescription>
              </div>
              <Badge
                variant={
                  report.status === 'CREATED'
                    ? 'info'
                    : report.status === 'RESOLVED' || report.status === 'CLOSED' || report.status === 'VERIFIED'
                      ? 'success'
                      : report.status === 'REJECTED'
                        ? 'danger'
                        : 'warning'
                }
              >
                {formatEnumLabel(report.status)}
              </Badge>
            </CardHeader>
            <CardContent className="pt-6 space-y-6">
              <div>
                <h4 className="text-sm font-semibold text-text-muted uppercase mb-2">Deskripsi Pelapor</h4>
                <p className="text-base text-text-primary leading-relaxed bg-surface-muted p-4 rounded-lg border border-border">
                  {report.description}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex gap-3 items-start">
                  <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                    <MapPin className="w-4 h-4 text-primary" />
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-text-muted uppercase">Lokasi Koordinat</h4>
                    <p className="text-sm text-text-primary font-medium mt-1">{report.latitude}, {report.longitude}</p>
                    <a href={`https://www.google.com/maps/search/?api=1&query=${report.latitude},${report.longitude}`} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline mt-1 inline-block">Buka di Maps &rarr;</a>
                  </div>
                </div>

                <div className="flex gap-3 items-start">
                  <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                    <Calendar className="w-4 h-4 text-primary" />
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-text-muted uppercase">Waktu Laporan Masuk</h4>
                    <p className="text-sm text-text-primary font-medium mt-1">
                      {new Date(report.createdAt).toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                    </p>
                    <p className="text-xs text-text-secondary mt-1">
                      Pukul {new Date(report.createdAt).toLocaleTimeString('id-ID')} WIB
                    </p>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b border-border pb-4 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3 space-y-0">
              <div className="min-w-0 sm:min-w-[220px] flex-1">
                <CardTitle>Bukti Visual & Lokalisasi Analisis Citra</CardTitle>
                <CardDescription className="text-xs mt-1">
                  {evidenceViewMode === 'DAMAGE'
                    ? totalConfirmedDamageDetections > 0
                      ? 'Kotak pembatas (bounding box) deteksi kerusakan infrastruktur terkonfirmasi dari model YOLO (>= 60%)'
                      : consistentWeakDetections.length > 0 && !isContextBlockedOrRejected
                        ? 'Kotak kandidat putus-putus (< 60%) yang konsisten dengan laporan — menunggu verifikasi visual petugas'
                        : 'Pratinjau deteksi objek kerusakan infrastruktur dari model YOLO (ambang klaim otomatis >= 60%)'
                    : evidenceViewMode === 'ORIGINAL'
                      ? 'Menampilkan foto bukti asli tanpa lapisan overlay analisis'
                      : imgAnalysis.indicatorMode === 'LOCAL_ANOMALY_BOXES'
                        ? 'Penanda area anomali kompresi/tekstur lokal (ELA) untuk membantu verifikasi editan'
                        : imgAnalysis.indicatorMode === 'FULL_FRAME_AI'
                          ? 'Penanda bingkai penuh (Full-Frame AI Indicator) untuk indikasi citra sintetis AI'
                          : isContextBlockedOrRejected
                            ? 'Bukti foto teridentifikasi di luar konteks infrastruktur / ditolak otomatis'
                            : 'Foto bukti laporan terverifikasi'}
                </CardDescription>
              </div>
              {report.evidence && report.evidence.length > 0 && (
                <div className="inline-flex flex-wrap items-center gap-1 shrink-0 max-w-full self-start sm:self-auto bg-surface-muted p-1 rounded-md border border-border">
                  <button
                    type="button"
                    onClick={() => setEvidenceViewMode('ORIGINAL')}
                    className={`inline-flex items-center justify-center gap-1 shrink-0 px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap border transition-colors ${
                      evidenceViewMode === 'ORIGINAL'
                        ? 'bg-surface text-text-primary shadow-sm border-border'
                        : 'border-transparent text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    Gambar Asli
                  </button>
                  <button
                    type="button"
                    onClick={() => setEvidenceViewMode('FORENSIC')}
                    className={`inline-flex items-center justify-center gap-1 shrink-0 px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap border transition-colors ${
                      evidenceViewMode === 'FORENSIC'
                        ? 'bg-primary text-white shadow-sm border-primary'
                        : 'border-transparent text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    <ScanSearch className="w-3.5 h-3.5 shrink-0" />
                    <span>Penanda Analisis AI</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEvidenceViewMode('DAMAGE')}
                    className={`inline-flex items-center justify-center gap-1 shrink-0 px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap border transition-colors ${
                      evidenceViewMode === 'DAMAGE'
                        ? 'bg-rose-600 text-white shadow-sm border-rose-600'
                        : 'border-transparent text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    <Target className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Deteksi Kerusakan
                      {totalConfirmedDamageDetections > 0
                        ? ` (${totalConfirmedDamageDetections})`
                        : consistentWeakDetections.length > 0
                          ? ` (${consistentWeakDetections.length} kandidat)`
                          : ''}
                    </span>
                  </button>
                </div>
              )}
            </CardHeader>
            <CardContent className="pt-6 space-y-4">
              {!report.evidence || report.evidence.length === 0 ? (
                <div className="text-center py-8 text-text-muted border-2 border-dashed border-border rounded-lg">
                  Tidak ada foto/video yang diunggah pelapor.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-4">
                    {report.evidence.map((ev: any, idx: number) => {
                      const imgUrl = ev.fileUrl.startsWith('http')
                        ? ev.fileUrl
                        : `http://localhost:3000/${ev.fileUrl.replace(/\\/g, '/')}`;
                      const evKey = String(ev.id || idx);
                      const dims = imageDimensions[evKey];
                      const confirmedDamageItems = (ev.visionDetections || [])
                        .filter(
                          (det: any) =>
                            typeof det.confidence === 'number' &&
                            det.confidence >= DAMAGE_CONFIDENCE_THRESHOLD
                        )
                        .map((det: any, dIdx: number) => {
                          const parsedBox = parseBoundingBox(det.boundingBox ?? det.bounding_box);
                          const pctBox =
                            parsedBox && dims
                              ? toBoundingBoxPercent(parsedBox, dims.width, dims.height)
                              : null;
                          return {
                            key: det.id || `${evKey}-dmg-${dIdx}`,
                            className: det.class || 'Damage',
                            confidence: det.confidence as number,
                            model: det.model || 'YOLO11',
                            parsedBox,
                            pctBox,
                            style: getDamageBoxStyle(det.class || ''),
                          };
                        })
                        .filter((item: any) => Boolean(item.parsedBox));

                      const weakCandidateItems =
                        idx === 0 && confirmedDamageItems.length === 0 && !isContextBlockedOrRejected
                          ? consistentWeakDetections.map((det: any, wIdx: number) => {
                              const parsedBox = parseBoundingBox(det.boundingBox ?? det.bounding_box);
                              const pctBox =
                                parsedBox && dims
                                  ? toBoundingBoxPercent(parsedBox, dims.width, dims.height)
                                  : null;
                              return {
                                key: `${evKey}-weak-${wIdx}`,
                                className: det.class || 'Candidate',
                                confidence: Number(det.confidence) || 0,
                                model: det.model || det.source_model || 'YOLO11',
                                parsedBox,
                                pctBox,
                              };
                            })
                          : [];

                      const evServerRegions: AnomalyRegionItem[] =
                        Array.isArray(ev?.verification?.authenticityDetails?.anomalyRegions) &&
                        ev.verification.authenticityDetails.anomalyRegions.length > 0
                          ? ev.verification.authenticityDetails.anomalyRegions
                          : [];
                      const evRegions =
                        imgAnalysis.indicatorMode === 'LOCAL_ANOMALY_BOXES'
                          ? evServerRegions.length > 0
                            ? evServerRegions
                            : clientAnomalyRegions[evKey]?.length
                              ? clientAnomalyRegions[evKey]
                              : imgAnalysis.anomalyRegions
                          : [];

                      const forensicHeaderBanner = (() => {
                        if (evidenceViewMode !== 'FORENSIC') return null;
                        if (imgAnalysis.indicatorMode === 'LOCAL_ANOMALY_BOXES') {
                          const isHighTamper = imgAnalysis.imageAnalysisLabel === 'Edited Image';
                          const text =
                            imgAnalysis.hasLocalForensicTrigger && !isHighTamper && !imgAnalysis.isTamperedNoExif
                              ? `${imgAnalysis.imageAnalysisSublabel}${imgAnalysis.missingCameraExif ? ' (No EXIF)' : ''}`
                              : imgAnalysis.isTamperedNoExif && imgAnalysis.tamperedProb !== null
                                ? `Indikasi Editan/Manipulasi (${(imgAnalysis.tamperedProb * 100).toFixed(1)}%) Tanpa EXIF — Perlu Verifikasi Manual`
                                : isHighTamper && imgAnalysis.tamperedProb !== null
                                  ? `Indikasi Manipulasi Tinggi (${(imgAnalysis.tamperedProb * 100).toFixed(1)}%)${imgAnalysis.missingCameraExif ? ' Tanpa EXIF' : ''} — Perlu Verifikasi Manual`
                                  : imgAnalysis.tamperedProb !== null
                                    ? `Indikasi Editan (${(imgAnalysis.tamperedProb * 100).toFixed(1)}%) — Perlu Verifikasi Manual`
                                    : `${imgAnalysis.imageAnalysisLabel} — Perlu Verifikasi Manual`;
                          return {
                            bgClass: isHighTamper ? 'bg-danger text-white' : 'bg-amber-600 text-white',
                            icon: 'alert' as const,
                            text,
                          };
                        }
                        if (imgAnalysis.indicatorMode === 'VERIFIED_CLEAN') {
                          if (imgAnalysis.isTamperedNoExif && imgAnalysis.tamperedProb !== null) {
                            return {
                              bgClass: 'bg-amber-600 text-white',
                              icon: 'alert' as const,
                              text: `Indikasi Editan/Manipulasi (${(imgAnalysis.tamperedProb * 100).toFixed(1)}%) Tanpa EXIF — Perlu Verifikasi Manual`,
                            };
                          }
                          if (imgAnalysis.missingCameraExif || !imgAnalysis.hasCameraExif) {
                            return {
                              bgClass: 'bg-amber-600 text-white',
                              icon: 'alert' as const,
                              text: 'No AI/Tamper Signal — Unverified Source (No EXIF)',
                            };
                          }
                          return {
                            bgClass: 'bg-emerald-700 text-white',
                            icon: 'check' as const,
                            text: 'Original Image / No Manipulation Detected',
                          };
                        }
                        return null;
                      })();

                      return (
                        <div key={evKey} className="space-y-2">
                          <div className="rounded-lg overflow-hidden border border-border bg-surface-muted flex flex-col">
                            {/* Dedicated non-overlapping top status banner for FORENSIC mode (never covers anomaly boxes) */}
                            {forensicHeaderBanner && (
                              <div
                                className={`px-3 py-2 text-xs font-semibold flex items-center gap-2 border-b border-black/10 ${forensicHeaderBanner.bgClass}`}
                              >
                                {forensicHeaderBanner.icon === 'check' ? (
                                  <ShieldCheck className="w-4 h-4 shrink-0" />
                                ) : (
                                  <ShieldAlert className="w-4 h-4 shrink-0" />
                                )}
                                <span className="leading-snug">{forensicHeaderBanner.text}</span>
                              </div>
                            )}
                            <div className="relative flex items-center justify-center">
                              {ev.fileType?.includes('image') || ev.fileUrl?.match(/\.(jpeg|jpg|gif|png|webp)$/i) ? (
                                <div className="relative inline-block max-w-full">
                                  <img
                                    src={imgUrl}
                                    alt="Bukti Laporan"
                                    crossOrigin="anonymous"
                                    onLoad={(e) => {
                                      const targetImg = e.currentTarget;
                                      const naturalW = targetImg.naturalWidth;
                                      const naturalH = targetImg.naturalHeight;
                                      if (naturalW > 0 && naturalH > 0) {
                                        setImageDimensions((prev) => {
                                          const cur = prev[evKey];
                                          if (cur && cur.width === naturalW && cur.height === naturalH) {
                                            return prev;
                                          }
                                          return { ...prev, [evKey]: { width: naturalW, height: naturalH } };
                                        });
                                      }
                                      if (
                                        evServerRegions.length === 0 &&
                                        (!clientAnomalyRegions[evKey] || clientAnomalyRegions[evKey].length === 0)
                                      ) {
                                        const damageRois: ForensicDamageRoi[] = confirmedDamageItems
                                          .filter((item: any) => Boolean(item.parsedBox))
                                          .map((item: any) => ({
                                            x1: item.parsedBox.x1,
                                            y1: item.parsedBox.y1,
                                            x2: item.parsedBox.x2,
                                            y2: item.parsedBox.y2,
                                            confidence: item.confidence,
                                            className: item.className,
                                          }));
                                        void computeClientCanvasAnomalyRegions(targetImg, damageRois).then(
                                          (computed) => {
                                            if (computed.length > 0) {
                                              setClientAnomalyRegions((prev) => ({ ...prev, [evKey]: computed }));
                                            }
                                          }
                                        );
                                      }
                                    }}
                                    className="block max-h-[540px] max-w-full w-auto h-auto"
                                  />

                                  {/* Mode 2: Interactive Forensic & AI Authenticity Overlay */}
                                  {evidenceViewMode === 'FORENSIC' && (
                                    <div className="absolute inset-0 pointer-events-none">
                                      {/* Case 1: Full-Frame AI Generation Indicator */}
                                      {imgAnalysis.indicatorMode === 'FULL_FRAME_AI' && (
                                        <div className="absolute inset-2 border-2 border-danger bg-danger/10 rounded-md flex flex-col justify-between p-3">
                                          <div className="flex justify-between items-start gap-2">
                                            <span className="bg-danger text-white text-[11px] font-bold px-2.5 py-1 rounded shadow">
                                              FULL-FRAME AI INDICATOR · {imgAnalysis.imageAnalysisLabel.toUpperCase()}
                                            </span>
                                            {imgAnalysis.aiGeneratedProb !== null && (
                                              <span className="bg-black/75 text-white text-[11px] font-mono px-2 py-0.5 rounded shrink-0">
                                                FAKE: {(imgAnalysis.aiGeneratedProb * 100).toFixed(1)}%
                                              </span>
                                            )}
                                          </div>
                                          <div className="bg-black/75 text-white text-[11px] p-2 rounded leading-snug">
                                            Artefak generasi AI mencakup keseluruhan bidang citra (global synthesis), bukan tempelan/editan lokal pada satu titik saja.
                                          </div>
                                        </div>
                                      )}

                                      {/* Case 2: Local Anomaly Regions (Calibrated ELA / Damage-ROI Discrepancy) */}
                                      {imgAnalysis.indicatorMode === 'LOCAL_ANOMALY_BOXES' &&
                                        evRegions.map((reg, rIdx) => {
                                          const placeAbove = reg.y_pct >= 11;
                                          const placeBelow = !placeAbove && reg.y_pct + reg.h_pct <= 88;
                                          const alignRight = reg.x_pct + reg.w_pct >= 68;
                                          const vPosClass = placeAbove
                                            ? 'bottom-full mb-1'
                                            : placeBelow
                                              ? 'top-full mt-1'
                                              : 'top-1';
                                          const hPosClass = alignRight ? 'right-0' : 'left-0';

                                          return (
                                            <div
                                              key={reg.id || rIdx}
                                              style={{
                                                left: `${reg.x_pct}%`,
                                                top: `${reg.y_pct}%`,
                                                width: `${reg.w_pct}%`,
                                                height: `${reg.h_pct}%`,
                                              }}
                                              className={`absolute border-2 border-dashed rounded transition-all ${
                                                imgAnalysis.imageAnalysisLabel === 'Edited Image'
                                                  ? 'border-danger bg-danger/20 shadow-[0_0_0_1px_rgba(220,38,38,0.65)]'
                                                  : 'border-amber-400 bg-amber-500/20 shadow-[0_0_0_1px_rgba(245,158,11,0.65)]'
                                              }`}
                                            >
                                              <div
                                                className={`absolute ${vPosClass} ${hPosClass} z-20 inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold leading-tight text-white rounded shadow-md whitespace-nowrap ${
                                                  imgAnalysis.imageAnalysisLabel === 'Edited Image'
                                                    ? 'bg-danger'
                                                    : 'bg-amber-600'
                                                }`}
                                              >
                                                <span>
                                                  #{rIdx + 1} {reg.grid_ref}
                                                </span>
                                                <span>· {reg.area_pct}% area</span>
                                              </div>
                                            </div>
                                          );
                                        })}
                                    </div>
                                  )}

                                  {/* Mode 3: YOLO Infrastructure Damage Bounding Box Overlay */}
                                  {evidenceViewMode === 'DAMAGE' && (
                                    <div className="absolute inset-0 pointer-events-none">
                                      {confirmedDamageItems.length > 0 ? (
                                        confirmedDamageItems.map((item: any) =>
                                          item.pctBox ? (
                                            <div
                                              key={item.key}
                                              style={{
                                                left: `${item.pctBox.left}%`,
                                                top: `${item.pctBox.top}%`,
                                                width: `${item.pctBox.width}%`,
                                                height: `${item.pctBox.height}%`,
                                              }}
                                              className={`absolute border-2 rounded-sm transition-all ${item.style.boxClass}`}
                                            >
                                              <div
                                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold leading-none rounded-br shadow whitespace-nowrap ${item.style.pillClass}`}
                                              >
                                                <span className="capitalize">{formatEnumLabel(item.className)}</span>
                                                <span>· {Math.round(item.confidence * 100)}%</span>
                                              </div>
                                            </div>
                                          ) : null
                                        )
                                      ) : weakCandidateItems.length > 0 ? (
                                        <>
                                          {weakCandidateItems.map((item: any) =>
                                            item.pctBox ? (
                                              <div
                                                key={item.key}
                                                style={{
                                                  left: `${item.pctBox.left}%`,
                                                  top: `${item.pctBox.top}%`,
                                                  width: `${item.pctBox.width}%`,
                                                  height: `${item.pctBox.height}%`,
                                                }}
                                                className="absolute border-2 border-dashed border-amber-400 bg-amber-500/15 rounded-sm transition-all shadow-[0_0_0_1px_rgba(245,158,11,0.65)]"
                                              >
                                                <div className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold leading-none rounded-br shadow whitespace-nowrap bg-amber-600 text-white">
                                                  <span>Kandidat:</span>
                                                  <span className="capitalize">{formatEnumLabel(item.className)}</span>
                                                  <span>· {Math.round(item.confidence * 100)}%</span>
                                                </div>
                                              </div>
                                            ) : null
                                          )}
                                          <div className="absolute bottom-2.5 left-2.5 right-2.5 sm:right-auto bg-amber-950/90 text-amber-50 text-[11px] font-medium px-3 py-1.5 rounded-md shadow flex items-center gap-1.5 border border-amber-400/50">
                                            <Target className="w-3.5 h-3.5 shrink-0 text-amber-300" />
                                            <span>
                                              0 terkonfirmasi (&ge; 60%) · {weakCandidateItems.length} kandidat visual konsisten (maks.{' '}
                                              {Math.round(Math.max(...weakCandidateItems.map((w: any) => w.confidence)) * 100)}%, perlu verifikasi)
                                            </span>
                                          </div>
                                        </>
                                      ) : (
                                        <div className="absolute top-3 left-3 bg-slate-900/85 text-white text-xs font-medium px-3 py-1.5 rounded-md shadow flex items-center gap-1.5">
                                          <Target className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                                          <span>Tidak ada kotak kerusakan terkonfirmasi (&gt;= 60%) pada foto ini</span>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <div className="flex flex-col items-center justify-center h-full text-text-muted py-10">
                                  <span className="text-sm font-medium">Video File</span>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Legend / summary list below image when DAMAGE mode is active */}
                          {evidenceViewMode === 'DAMAGE' && (
                            <div className="rounded-md bg-surface-muted/80 border border-border p-3 text-xs space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-text-primary flex items-center gap-1.5">
                                  <Target
                                    className={`w-3.5 h-3.5 shrink-0 ${
                                      confirmedDamageItems.length > 0 ? 'text-rose-600' : 'text-amber-600'
                                    }`}
                                  />
                                  {confirmedDamageItems.length > 0
                                    ? `Legenda Deteksi Kerusakan YOLO (${confirmedDamageItems.length} terkonfirmasi >= 60%)`
                                    : weakCandidateItems.length > 0
                                      ? `Legenda Kandidat Deteksi Visual YOLO (${weakCandidateItems.length} kandidat konsisten < 60%, menunggu verifikasi)`
                                      : 'Legenda Deteksi Kerusakan YOLO (0 terkonfirmasi >= 60%)'}
                                </span>
                                {dims && (
                                  <span className="text-[10px] text-text-muted font-mono">
                                    Resolusi asli: {dims.width}×{dims.height}px
                                  </span>
                                )}
                              </div>
                              {confirmedDamageItems.length > 0 ? (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                  {confirmedDamageItems.map((item: any) => (
                                    <div
                                      key={`legend-${item.key}`}
                                      className="flex items-center justify-between gap-2 bg-surface px-2.5 py-1.5 rounded border border-border"
                                    >
                                      <div className="flex items-center gap-2 min-w-0">
                                        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${item.style.dotClass}`} />
                                        <span className="font-medium text-text-primary capitalize truncate">
                                          {formatEnumLabel(item.className)}
                                        </span>
                                      </div>
                                      <div className="flex items-center gap-1.5 shrink-0">
                                        <Badge variant="info" className="text-[10px]">
                                          {formatEnumLabel(item.model)}
                                        </Badge>
                                        <span className="text-[11px] font-semibold text-text-primary">
                                          {Math.round(item.confidence * 100)}%
                                        </span>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              ) : weakCandidateItems.length > 0 ? (
                                <div className="space-y-2">
                                  <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5 leading-snug">
                                    {weakEvidenceSummary}
                                  </p>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                    {weakCandidateItems.map((item: any) => (
                                      <div
                                        key={`legend-weak-${item.key}`}
                                        className="flex items-center justify-between gap-2 bg-amber-50/70 px-2.5 py-1.5 rounded border border-amber-300/70"
                                      >
                                        <div className="flex items-center gap-2 min-w-0">
                                          <span className="w-2.5 h-2.5 rounded-full shrink-0 bg-amber-500" />
                                          <span className="font-medium text-amber-950 capitalize truncate">
                                            Kandidat: {formatEnumLabel(item.className)}
                                          </span>
                                        </div>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                          <Badge variant="warning" className="text-[10px]">
                                            {formatEnumLabel(item.model)}
                                          </Badge>
                                          <span className="text-[11px] font-semibold text-amber-900">
                                            {Math.round(item.confidence * 100)}%
                                          </span>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                  {modelsEvaluated.length > 0 && (
                                    <p className="text-[10px] text-text-muted leading-snug">
                                      Model aktif dievaluasi ({modelsEvaluated.length}):{' '}
                                      <span className="font-mono">{modelsEvaluated.join(', ')}</span>
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <div className="space-y-1">
                                  <p className="text-[11px] text-text-secondary leading-snug">
                                    Tidak ada objek kerusakan dengan kotak pembatas terkonfirmasi (&ge; 60%) pada bukti visual ini.
                                  </p>
                                  {modelsEvaluated.length > 0 && (
                                    <p className="text-[10px] text-text-muted leading-snug">
                                      Model aktif dievaluasi ({modelsEvaluated.length}):{' '}
                                      <span className="font-mono">{modelsEvaluated.join(', ')}</span>
                                    </p>
                                  )}
                                </div>
                              )}
                            </div>
                          )}

                          {/* Technical explanation banner below evidence image */}
                          {evidenceViewMode === 'FORENSIC' && imgAnalysis.indicatorMode === 'LOCAL_ANOMALY_BOXES' && (
                            <div className="rounded-md bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-text-primary space-y-1.5">
                              <div className="font-semibold flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
                                <ShieldAlert className="w-4 h-4 shrink-0" />
                                <span>
                                  Keterangan Penanda Area Anomali Lokal ({imgAnalysis.imageAnalysisLabel})
                                </span>
                              </div>
                              <p className="text-text-secondary leading-relaxed">
                                Model klasifikasi keaslian (<code className="font-mono text-[11px]">{imgAnalysis.tpModelLabel}</code>) menilai probabilitas manipulasi pada level citra utuh (
                                <strong>
                                  {imgAnalysis.tamperedProb !== null
                                    ? `${(imgAnalysis.tamperedProb * 100).toFixed(1)}% tampered`
                                    : formatEnumLabel(imgAnalysis.status)}
                                </strong>
                                ). Kotak putus-putus di atas merupakan <strong>indikasi area anomali lokal (perkiraan daerah yang perlu diperiksa)</strong> hasil analisis{' '}
                                {imgAnalysis.hasLocalForensicTrigger && imgAnalysis.activeLocalSignalLabels.length > 0
                                  ? imgAnalysis.activeLocalSignalLabels.join(' & ')
                                  : 'deviasi kompresi & variansi tekstur (ELA Grid 8x8)'}:
                              </p>
                              {imgAnalysis.anomalyRegions.length > 0 && (
                                <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-text-secondary">
                                  {imgAnalysis.anomalyRegions.map((reg, rIdx) => (
                                    <li key={reg.id || rIdx}>
                                      <strong className="text-text-primary">{reg.grid_ref}</strong> — Koordinat ({reg.x_pct}%, {reg.y_pct}%) ukuran {reg.w_pct}%×{reg.h_pct}% ({reg.area_pct}% luas citra) · Skor deviasi lokal {Math.round(reg.anomaly_score * 100)}%
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: AI & Actions */}
        <div className="space-y-6">

          {/* AI Analysis Card */}
          <Card className="border-primary/30 shadow-md relative overflow-hidden">
            <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-primary to-accent"></div>
            <CardHeader className="pb-3 border-b border-border/50 bg-primary/5">
              <div className="flex items-center justify-between gap-2 mb-1">
                <div className="flex items-center gap-2">
                  <BrainCircuit className="w-5 h-5 text-primary" />
                  <CardTitle className="text-base text-primary">Analisis AI Imarah</CardTitle>
                </div>
                {isContextBlockedOrRejected && (
                  <Badge variant="danger" className="text-[10px] font-bold">
                    {isOutOfContext ? 'OUT OF CONTEXT' : 'REJECTED'}
                  </Badge>
                )}
              </div>
              <CardDescription className="text-xs">
                Confidence Score:{' '}
                <span
                  className={`font-bold ${
                    isContextBlockedOrRejected ||
                    (typeof report.aiConfidence === 'number' && report.aiConfidence < 60)
                      ? 'text-danger'
                      : 'text-success'
                  }`}
                >
                  {report.aiConfidence !== null && report.aiConfidence !== undefined ? `${report.aiConfidence}%` : 'N/A'}
                </span>
                {typeof report.aiConfidence === 'number' && report.aiConfidence < 60 && (
                  <span className="ml-1.5 text-[10px] text-danger font-medium">(&lt; Ambang Klaim 60%)</span>
                )}
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-4 space-y-4">
              {isContextBlockedOrRejected ? (
                <div className="rounded-md p-3 text-xs border bg-danger/10 border-danger/40 text-danger space-y-2">
                  <div className="flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="font-bold tracking-wide leading-snug">
                        {contextBannerBadge}
                      </div>
                      <p className="text-[11px] leading-snug text-danger/95">
                        {contextShortReason}
                      </p>
                    </div>
                  </div>
                  <div className="bg-danger/10 border border-danger/25 rounded px-2.5 py-1.5 text-[11px] font-semibold leading-snug">
                    Laporan tidak diproses sebagai insiden aktif — promosi risiko ke MEDIUM/HIGH dan routing penanganan instansi dinonaktifkan otomatis.
                  </div>
                  {additionalGateReasons.length > 0 && (
                    <ul className="list-disc pl-4 space-y-0.5 text-[11px] leading-snug">
                      {additionalGateReasons.map((reason: string, rIdx: number) => (
                        <li key={rIdx}>{reason}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : isAutoHeld ? (
                <div className="rounded-md p-3 text-xs border space-y-1.5 bg-amber-50 border-amber-300 text-amber-900">
                  <div className="font-bold flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>GATE AUTO HOLD — Ditahan di NEEDS REVIEW</span>
                  </div>
                  <p className="text-[11px] leading-snug opacity-90">
                    {preserveDrainageRisk
                      ? 'Laporan ditahan untuk verifikasi manual (tanpa EXIF / confidence < 60%). Penurunan Kualitas Bukti dipisahkan dari Risiko operasional drainase, dan saran instansi Smart Routing disiapkan berstatus Menunggu Verifikasi.'
                      : isRiskCappedByGate
                        ? 'Tingkat risiko dibatasi sementara di LOW dan eksekusi routing otomatis ditahan hingga diverifikasi petugas; saran awal & instansi tujuan disiapkan di bawah berstatus Menunggu Verifikasi.'
                        : isAdvisoryRouting
                          ? 'Eksekusi routing otomatis ditahan hingga diverifikasi petugas; saran instansi tujuan ditampilkan di bawah dengan status Menunggu Verifikasi.'
                          : 'Tingkat risiko dibatasi sementara di LOW dan routing penanganan instansi dinonaktifkan otomatis hingga diverifikasi petugas.'}
                  </p>
                  {gateReasons.length > 0 && (
                    <ul className="list-disc pl-4 space-y-0.5 text-[11px] leading-snug">
                      {gateReasons.map((reason: string, rIdx: number) => (
                        <li key={rIdx}>{reason}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-3">
                <div className="bg-surface p-3 rounded-md border border-border/50">
                  <p className="text-[10px] uppercase font-bold text-text-muted mb-1">Risiko</p>
                  <Badge
                    variant={
                      report.aiRiskLevel === 'HIGH' || report.aiRiskLevel === 'CRITICAL'
                        ? 'danger'
                        : report.aiRiskLevel === 'MEDIUM' || isRiskCappedByGate
                          ? 'warning'
                          : report.aiRiskLevel === 'LOW'
                            ? 'success'
                            : 'default'
                    }
                    className="w-full justify-center"
                  >
                    {formatEnumLabel(report.aiRiskLevel, 'PENDING')}
                  </Badge>
                  {isRiskCappedByGate && (
                    <p className="text-[10px] text-amber-800 text-center mt-1 leading-tight font-medium">
                      Dibatasi Gate (Menunggu Verifikasi)
                    </p>
                  )}
                </div>
                <div className="bg-surface p-3 rounded-md border border-border/50">
                  <p className="text-[10px] uppercase font-bold text-text-muted mb-1">Kategori</p>
                  <p className="text-sm font-semibold text-text-primary line-clamp-1">{formatEnumLabel(report.aiCategory || report.category, 'UNKNOWN')}</p>
                </div>
              </div>

              <div>
                <p className="text-[10px] uppercase font-bold text-text-muted mb-2">Rekomendasi Penanganan</p>
                {aiRecommendations.length > 0 ? (
                  <ul className="text-xs text-text-primary space-y-1 pl-4 list-disc marker:text-primary/50">
                    {aiRecommendations.map((rec: string, i: number) => (
                      <li key={i} className="leading-relaxed">{rec}</li>
                    ))}
                  </ul>
                ) : isAutoHeld && !isContextBlockedOrRejected && advisoryRecommendations.length > 0 ? (
                  <div className="bg-amber-50/90 border border-amber-300 rounded p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase text-amber-900">
                        Tindak Lanjut Awal
                      </span>
                      <Badge variant="warning" className="text-[10px] shrink-0">
                        Saran Awal (Menunggu Verifikasi Petugas)
                      </Badge>
                    </div>
                    <ul className="text-xs text-amber-950 space-y-1 pl-4 list-disc marker:text-amber-600">
                      {advisoryRecommendations.map((rec: string, i: number) => (
                        <li key={i} className="leading-relaxed">{rec}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="bg-surface-muted text-text-secondary text-xs p-2.5 rounded border border-border leading-snug">
                    {isContextBlockedOrRejected
                      ? 'Tidak ada rekomendasi penanganan lapangan — laporan ditolak otomatis oleh gate verifikasi.'
                      : isGateBlocked
                        ? 'Penugasan lapangan otomatis ditahan hingga petugas menyelesaikan verifikasi manual.'
                        : 'Menunggu verifikasi petugas sebelum penetapan tindak lanjut.'}
                  </div>
                )}
              </div>

              <div>
                <p className="text-[10px] uppercase font-bold text-text-muted mb-2">Smart Routing (Saran Distribusi)</p>
                {report.aiRoutingRecommend && !isGateBlocked ? (
                  <div className="bg-primary/5 text-primary text-xs font-semibold p-2.5 rounded border border-primary/20">
                    {report.aiRoutingRecommend}
                  </div>
                ) : isAdvisoryRouting && advisoryRoutingAgency ? (
                  <div className="bg-amber-50 text-amber-950 p-2.5 rounded border border-amber-300 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold leading-snug">{advisoryRoutingAgency}</span>
                      <Badge variant="warning" className="text-[10px] shrink-0">
                        Saran (Menunggu Verifikasi)
                      </Badge>
                    </div>
                    <p className="text-[11px] text-amber-800 leading-snug">
                      Penugasan otomatis masih ditahan oleh Gate Auto Hold hingga diverifikasi petugas; instansi di atas merupakan saran rujukan awal berdasarkan kategori &amp; konteks laporan.
                    </p>
                  </div>
                ) : (
                  <div
                    className={`text-xs font-semibold p-2.5 rounded border ${
                      isContextBlockedOrRejected
                        ? 'bg-danger/10 text-danger border-danger/30'
                        : 'bg-amber-50 text-amber-900 border-amber-300'
                    }`}
                  >
                    {isContextBlockedOrRejected
                      ? 'Tidak dirutekan — Laporan tidak sesuai konteks / ditolak otomatis dan tidak diproses sebagai insiden aktif'
                      : 'Routing otomatis ditahan — Menunggu tinjauan manual petugas'}
                  </div>
                )}
              </div>

              {isOutOfContext && (
                <div className="mt-3 pt-3 border-t border-border/50">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <p className="text-[10px] uppercase font-bold text-danger">
                      Filter Konteks Visual (Non-Infrastruktur)
                    </p>
                    <Badge variant="danger" className="text-[10px]">OUT OF CONTEXT</Badge>
                  </div>
                  <div className="bg-danger/10 border border-danger/30 rounded p-2.5 text-xs text-danger leading-snug space-y-1">
                    <p>{contextShortReason}</p>
                    <p className="text-[11px] font-medium opacity-90">
                      Status konteks: bukan bukti kerusakan infrastruktur — laporan tidak diproses sebagai insiden aktif.
                    </p>
                  </div>
                </div>
              )}

              {report.evidence && report.evidence.some((ev: any) => ev.visionDetections && ev.visionDetections.some((d: any) => d.confidence >= 0.60)) && (
                <div className="mt-4 pt-4 border-t border-border/50">
                  <p className="text-[10px] uppercase font-bold text-text-muted mb-2">Deteksi Visual Terkonfirmasi (YOLO &ge; 60%)</p>
                  <div className="space-y-2">
                    {report.evidence.map((ev: any) =>
                      (ev.visionDetections || [])
                        .filter((det: any) => typeof det.confidence === 'number' && det.confidence >= 0.60)
                        .map((det: any, idx: number) => (
                          <div key={`yolo-${ev.id}-${idx}`} className="flex justify-between items-center bg-surface-muted p-2 rounded border border-border">
                            <span className="text-xs font-medium text-text-primary capitalize">{formatEnumLabel(det.class)}</span>
                            <div className="flex items-center gap-2">
                              <Badge variant="info" className="text-[10px]">{formatEnumLabel(det.model)}</Badge>
                              <span className="text-[10px] text-text-muted">Conf: {(det.confidence * 100).toFixed(0)}%</span>
                            </div>
                          </div>
                        ))
                    )}
                  </div>
                </div>
              )}

              {weakDetections.length > 0 && (
                <div className="mt-3 pt-3 border-t border-border/50">
                  <p
                    className={`text-[10px] uppercase font-bold mb-1.5 ${
                      isContextBlockedOrRejected ? 'text-danger' : 'text-amber-800'
                    }`}
                  >
                    Kandidat Deteksi Lemah (&lt; 60% — Tidak Diklaim Otomatis)
                  </p>
                  {isContextBlockedOrRejected ? (
                    <div className="mb-2 rounded border border-danger/30 bg-danger/10 px-2.5 py-2 text-[11px] text-danger leading-snug">
                      <strong>Catatan:</strong> Karena foto sudah teridentifikasi{' '}
                      {isOutOfContext ? 'tidak sesuai konteks infrastruktur' : 'ditolak otomatis'}, seluruh kandidat
                      deteksi di bawah 60% berikut bersifat <strong>noise / non-infrastruktur</strong> dan{' '}
                      <strong>bukan kerusakan valid</strong>.
                    </div>
                  ) : weakEvidenceSummary ? (
                    <div className="mb-2 rounded border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900 leading-snug space-y-1">
                      <p>{weakEvidenceSummary}</p>
                      {modelsEvaluated.length > 0 && (
                        <p className="text-[10px] text-amber-800/90">
                          Agregasi model aktif ({modelsEvaluated.length}):{' '}
                          <span className="font-mono">{modelsEvaluated.join(', ')}</span>
                        </p>
                      )}
                    </div>
                  ) : null}
                  <div className="space-y-1.5">
                    {weakDetections.map((det: any, idx: number) => (
                      <div
                        key={`weak-${idx}`}
                        className={`flex justify-between items-center gap-2 p-2 rounded border text-xs ${
                          isContextBlockedOrRejected
                            ? 'bg-danger/5 border-danger/25 text-text-secondary'
                            : 'bg-amber-50 border-amber-200'
                        }`}
                      >
                        <div className="min-w-0">
                          <span
                            className={`font-medium capitalize block truncate ${
                              isContextBlockedOrRejected ? 'text-text-secondary line-through decoration-danger/60' : 'text-amber-900'
                            }`}
                          >
                            {formatEnumLabel(det.class)}
                          </span>
                          {det.model && (
                            <span className="text-[10px] text-text-muted font-mono">
                              {det.model}
                            </span>
                          )}
                        </div>
                        <span
                          className={`text-[10px] font-semibold shrink-0 text-right ${
                            isContextBlockedOrRejected ? 'text-danger' : 'text-amber-800'
                          }`}
                        >
                          Conf: {(Number(det.confidence) * 100).toFixed(0)}%{' '}
                          {isContextBlockedOrRejected
                            ? '(Noise · Bukan Kerusakan Valid)'
                            : Number(det.confidence) >= 0.40
                              ? '(Konsisten · Perlu Verifikasi)'
                              : '(Di bawah 60%)'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Verification Engine Card */}
          {report.verification && (
            <Card className="border-accent/30 shadow-sm relative overflow-hidden">
              <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-accent to-primary"></div>
              <CardHeader className="pb-3 border-b border-border/50 bg-accent/5">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base flex items-center gap-2 text-accent">
                    Mesin Verifikasi Otomatis
                  </CardTitle>
                  {isContextBlockedOrRejected && (
                    <Badge variant="danger" className="text-[10px] font-bold">
                      {isOutOfContext ? 'OUT OF CONTEXT' : 'DITOLAK OTOMATIS'}
                    </Badge>
                  )}
                </div>
                <CardDescription className="text-xs">Hasil screening integritas laporan</CardDescription>
              </CardHeader>
              <CardContent className="pt-4 space-y-3">
                {isContextBlockedOrRejected && (
                  <div className="rounded-md p-2.5 text-xs border bg-danger/10 border-danger/40 text-danger space-y-1.5">
                    <div className="font-bold flex items-start gap-1.5 leading-snug">
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{contextBannerBadge}</span>
                    </div>
                    <p className="text-[11px] leading-snug text-danger/95">{contextShortReason}</p>
                    <p className="text-[11px] font-semibold leading-snug">
                      Laporan diblokir otomatis dan tidak diproses sebagai insiden aktif.
                    </p>
                  </div>
                )}
                <div className="flex flex-col border-b border-border pb-2 gap-1">
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-text-muted">Kualitas Bukti</span>
                    <Badge variant={report.verification.evidenceQuality === 'HIGH' ? 'success' : report.verification.evidenceQuality === 'MEDIUM' ? 'warning' : 'danger'}>
                      {formatEnumLabel(report.verification.evidenceQuality, 'UNKNOWN')}
                    </Badge>
                  </div>
                  {preserveDrainageRisk && imgAnalysis.missingCameraExif && (
                    <p className="text-[11px] text-text-secondary leading-snug">
                      Penurunan Kualitas Bukti dipicu ketiadaan EXIF kamera / confidence &lt; 60% dan dipisahkan dari penilaian Risiko operasional drainase.
                    </p>
                  )}
                </div>
                <div className="flex justify-between items-center text-sm border-b border-border pb-2">
                  <span className="text-text-muted">Konsistensi Lokasi</span>
                  <span
                    className={`font-semibold ${report.verification.locationConsistency === 'CONSISTENT'
                      ? 'text-success'
                      : report.verification.locationConsistency === 'LOCATION_MISMATCH'
                        ? 'text-danger'
                        : 'text-warning'
                      }`}
                  >
                    {formatEnumLabel(report.verification.locationConsistency, 'UNDETERMINED')}
                  </span>
                </div>
                <div className="flex flex-col border-b border-border pb-2 gap-1.5">
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-text-muted">Konsistensi Konten</span>
                    {report.verification.contentConsistency === 'NEEDS_MANUAL_REVIEW' ? (
                      <Badge variant="warning" className="text-[11px]">
                        {formatEnumLabel(report.verification.contentConsistency)}
                      </Badge>
                    ) : ['OUT_OF_CONTEXT', 'LOW_QUALITY', 'INCONSISTENT', 'CONTENT_MISMATCH'].includes(
                        report.verification.contentConsistency
                      ) ? (
                      <Badge variant="danger" className="text-[11px]">
                        {formatEnumLabel(report.verification.contentConsistency)}
                      </Badge>
                    ) : (
                      <span
                        className={`font-semibold ${
                          report.verification.contentConsistency === 'CONSISTENT'
                            ? 'text-success'
                            : 'text-warning'
                        }`}
                      >
                        {formatEnumLabel(report.verification.contentConsistency, 'UNDETERMINED')}
                      </span>
                    )}
                  </div>
                  {report.verification.contentConsistency === 'NEEDS_MANUAL_REVIEW' && (
                    <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1 leading-snug">
                      {imgAnalysis.isTamperedNoExif && imgAnalysis.tamperedProb !== null
                        ? `Foto tanpa metadata kamera EXIF terverifikasi dengan indikasi editan/manipulasi ${(imgAnalysis.tamperedProb * 100).toFixed(1)}% (>= 60%) — tidak dapat dinilai konsisten secara otomatis dan wajib diverifikasi manual sebelum routing instansi.`
                        : gateReasons[0] ||
                          'Pola kerusakan belum mencapai ambang klaim otomatis 60% atau memerlukan validasi visual manual oleh petugas sebelum routing instansi.'}
                    </p>
                  )}
                  {report.verification.contentConsistency === 'OUT_OF_CONTEXT' && (
                    <p className="text-[11px] text-danger bg-danger/10 border border-danger/30 rounded px-2 py-1 leading-snug">
                      {contextShortReason}
                    </p>
                  )}
                  {isOutOfContext && report.verification.contentConsistency !== 'OUT_OF_CONTEXT' && (
                    <p className="text-[11px] text-danger bg-danger/10 border border-danger/30 rounded px-2 py-1 leading-snug">
                      <strong>Out of Context:</strong> {contextShortReason}
                    </p>
                  )}
                  {report.verification.contentConsistency === 'LOW_QUALITY' && (
                    <p className="text-[11px] text-danger bg-danger/10 border border-danger/30 rounded px-2 py-1 leading-snug">
                      {gateSummary?.textQuality?.reasons?.[0] ||
                        'Deskripsi laporan terlalu singkat, acak (gibberish), atau tidak bermakna untuk mendukung klaim kerusakan infrastruktur.'}
                    </p>
                  )}
                  {(report.verification.contentConsistency === 'INCONSISTENT' ||
                    report.verification.contentConsistency === 'CONTENT_MISMATCH') && (
                    <p className="text-[11px] text-danger bg-danger/10 border border-danger/30 rounded px-2 py-1 leading-snug">
                      {gateSummary?.gateReasons?.[0] ||
                        'Gambar tidak menunjukkan bukti kerusakan infrastruktur di atas ambang 60% atau tidak selaras dengan kategori/deskripsi laporan.'}
                    </p>
                  )}
                </div>
                <div className="flex justify-between items-center text-sm border-b border-border pb-2">
                  <span className="text-text-muted">Indikasi Duplikat</span>
                  <span className={`font-semibold ${report.verification.duplicateStatus === 'NO_MATCH' ? 'text-success' : 'text-danger'}`}>
                    {formatEnumLabel(report.verification.duplicateStatus, 'UNKNOWN')}
                  </span>
                </div>
                <div className="pt-1 space-y-3">
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-text-muted">AI Image Assessment</span>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`font-semibold ${
                          ['LIKELY_AUTHENTIC', 'LIKELY_ORIGINAL', 'LIKELY_CAMERA_CAPTURED'].includes(
                            imgAnalysis.status
                          )
                            ? 'text-success'
                            : [
                                  'SUSPECTED_AI_GENERATED',
                                  'SUSPECTED_TAMPERED',
                                  'SUSPECTED_AI_AND_TAMPERED',
                                  'LIKELY_AI_GENERATED',
                                  'LIKELY_MANIPULATED',
                                  'POTENTIALLY_AI_GENERATED',
                                  'SUSPICIOUS',
                                  'ERROR',
                                  'ANALYSIS_FAILED',
                                ].includes(imgAnalysis.status)
                              ? 'text-danger'
                              : 'text-warning'
                        }`}
                      >
                        {formatEnumLabel(imgAnalysis.status, 'UNDETERMINED')}
                      </span>
                      {imgAnalysis.detectorConfidence !== null && (
                        <span className="text-xs text-text-muted">
                          ({Math.round(imgAnalysis.detectorConfidence * 100)}%)
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Comprehensive Image Analysis Box */}
                  <div className="rounded-lg border border-border bg-surface-muted/80 p-3.5 space-y-3 text-xs">
                    <div className="flex items-start justify-between gap-2 border-b border-border/60 pb-2">
                      <div>
                        <span className="font-bold uppercase text-[10px] tracking-wider text-text-muted block">
                          Image Analysis Verdict
                        </span>
                        <p className="text-sm font-bold text-text-primary mt-0.5">
                          {imgAnalysis.imageAnalysisLabel}
                        </p>
                        <p className="text-[11px] text-text-secondary">
                          {imgAnalysis.imageAnalysisSublabel}
                        </p>
                      </div>
                      <Badge variant={imgAnalysis.labelVariant} className="shrink-0 text-[10px]">
                        {imgAnalysis.imageAnalysisLabel}
                      </Badge>
                    </div>

                    {/* Transparent Reason / Explanation */}
                    <div className="bg-surface p-2.5 rounded border border-border/70 text-[11px] text-text-primary leading-relaxed">
                      <span className="font-bold text-text-secondary uppercase text-[10px] block mb-0.5">
                        Penjelasan &amp; Alasan Analisis
                      </span>
                      {imgAnalysis.imageAnalysisReason}
                    </div>

                    {/* EXIF Camera Metadata & AI/C2PA Provenance Alert Box */}
                    {imgAnalysis.hasAiMetadata && (
                      <div className="rounded border border-danger/50 bg-danger/10 p-2.5 text-[11px] text-danger space-y-1">
                        <div className="font-bold flex items-center gap-1.5">
                          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                          <span>AI METADATA DETECTED — Jejak Generator AI / C2PA Ditemukan</span>
                        </div>
                        <p className="leading-snug">
                          Ditemukan tanda metadata generator AI atau C2PA pada file gambar. Kualitas bukti diturunkan ke <strong>LOW</strong> dan laporan wajib diverifikasi manual.
                        </p>
                      </div>
                    )}

                    {!imgAnalysis.hasAiMetadata && imgAnalysis.missingCameraExif && (
                      <div
                        className={`rounded border p-2.5 text-[11px] space-y-1 ${
                          imgAnalysis.isTamperedNoExif
                            ? 'border-amber-400 bg-amber-100/80'
                            : 'border-amber-300 bg-amber-50'
                        }`}
                      >
                        <div className="text-amber-900 font-semibold flex items-center gap-1.5">
                          <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-amber-700" />
                          <span>
                            {imgAnalysis.isTamperedNoExif && imgAnalysis.tamperedProb !== null
                              ? `MISSING CAMERA EXIF + INDIKASI EDITAN (${(imgAnalysis.tamperedProb * 100).toFixed(1)}%)`
                              : 'MISSING CAMERA EXIF — Peringatan Metadata Kamera'}
                          </span>
                        </div>
                        <p className="text-amber-800 leading-snug">
                          {imgAnalysis.isTamperedNoExif && imgAnalysis.tamperedProb !== null ? (
                            <>
                              Foto tidak memiliki metadata kamera asli (EXIF) sekaligus menunjukkan skor tampered{' '}
                              <strong>{(imgAnalysis.tamperedProb * 100).toFixed(1)}% (&ge; 60%)</strong> pada{' '}
                              <code className="font-mono text-[10px]">{imgAnalysis.tpModelLabel}</code>. Status
                              dinaikkan ke <strong>POTENTIALLY EDITED</strong> &amp; <strong>NEEDS REVIEW</strong>{' '}
                              (Kualitas Bukti diturunkan dan routing otomatis ditahan hingga diverifikasi manual).
                            </>
                          ) : (
                            <>
                              {imgAnalysis.missingExifWarningText}{' '}
                              <strong>(Kualitas Bukti dibatasi maksimal MEDIUM)</strong>.
                            </>
                          )}
                        </p>
                      </div>
                    )}

                    {!imgAnalysis.hasAiMetadata && imgAnalysis.hasCameraExif && (
                      <div className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5 font-medium">
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>CAMERA EXIF PRESENT — Metadata Kamera Asli (EXIF) Terverifikasi</span>
                      </div>
                    )}

                    {/* Probability Bars: AI-Generated (FAKE vs REAL) & Edited (Tampered vs Original) */}
                    {(imgAnalysis.aiGeneratedProb !== null || imgAnalysis.tamperedProb !== null) && (
                      <div className="space-y-2.5 pt-1">
                        {imgAnalysis.aiGeneratedProb !== null && (
                          <div className="space-y-1">
                            <div className="flex justify-between items-center">
                              <span className="text-text-secondary font-medium">
                                1. Indikasi Gambar AI (<code className="font-mono text-[10px]">{imgAnalysis.aiModelLabel}</code>)
                              </span>
                              <span
                                className={`font-semibold ${
                                  imgAnalysis.aiGeneratedProb >= 0.75
                                    ? 'text-danger'
                                    : imgAnalysis.aiGeneratedProb >= 0.5
                                      ? 'text-warning'
                                      : 'text-success'
                                }`}
                              >
                                {imgAnalysis.aiGeneratedProb >= 0.5
                                  ? `FAKE (AI): ${(imgAnalysis.aiGeneratedProb * 100).toFixed(1)}%`
                                  : `REAL: ${((1 - imgAnalysis.aiGeneratedProb) * 100).toFixed(1)}%`}
                              </span>
                            </div>
                            <div className="w-full h-1.5 bg-border rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  imgAnalysis.aiGeneratedProb >= 0.75
                                    ? 'bg-danger'
                                    : imgAnalysis.aiGeneratedProb >= 0.5
                                      ? 'bg-warning'
                                      : 'bg-success'
                                }`}
                                style={{
                                  width: `${Math.max(4, Math.min(100, Math.round(imgAnalysis.aiGeneratedProb * 100)))}%`,
                                }}
                              />
                            </div>
                            <div className="flex justify-between text-[10px] text-text-muted">
                              <span>FAKE (AI-Generated): {(imgAnalysis.aiGeneratedProb * 100).toFixed(1)}%</span>
                              <span>REAL (Kamera): {((1 - imgAnalysis.aiGeneratedProb) * 100).toFixed(1)}%</span>
                            </div>
                          </div>
                        )}

                        {imgAnalysis.tamperedProb !== null && (() => {
                          const effectiveTamperReview = imgAnalysis.missingCameraExif ? 0.60 : 0.78;
                          return (
                            <div className="space-y-1 pt-1.5 border-t border-border/50">
                              <div className="flex justify-between items-center">
                                <span className="text-text-secondary font-medium">
                                  2. Indikasi Foto Editan (<code className="font-mono text-[10px]">{imgAnalysis.tpModelLabel}</code>)
                                </span>
                                <span
                                  className={`font-semibold ${
                                    imgAnalysis.tamperedProb >= 0.85
                                      ? 'text-danger'
                                      : imgAnalysis.tamperedProb >= effectiveTamperReview
                                        ? 'text-warning'
                                        : 'text-success'
                                  }`}
                                >
                                  {imgAnalysis.tamperedProb >= 0.78
                                    ? `Tampered: ${(imgAnalysis.tamperedProb * 100).toFixed(1)}%`
                                    : imgAnalysis.tamperedProb >= effectiveTamperReview
                                      ? `Indikasi Editan (No EXIF): ${(imgAnalysis.tamperedProb * 100).toFixed(1)}%`
                                      : imgAnalysis.tamperedProb >= 0.5
                                        ? `Kompresi Ringan: ${(imgAnalysis.tamperedProb * 100).toFixed(1)}%`
                                        : `Original: ${((1 - imgAnalysis.tamperedProb) * 100).toFixed(1)}%`}
                                </span>
                              </div>
                              <div className="w-full h-1.5 bg-border rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    imgAnalysis.tamperedProb >= 0.85
                                      ? 'bg-danger'
                                      : imgAnalysis.tamperedProb >= effectiveTamperReview
                                        ? 'bg-warning'
                                        : 'bg-success'
                                  }`}
                                  style={{
                                    width: `${Math.max(4, Math.min(100, Math.round(imgAnalysis.tamperedProb * 100)))}%`,
                                  }}
                                />
                              </div>
                              <div className="flex justify-between text-[10px] text-text-muted">
                                <span>Tampered / Edited: {(imgAnalysis.tamperedProb * 100).toFixed(1)}%</span>
                                <span>Original: {((1 - imgAnalysis.tamperedProb) * 100).toFixed(1)}%</span>
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    )}

                    {/* Localization Summary & Quick Overlay Toggle */}
                    {imgAnalysis.localForensics && (
                      <div className="pt-2 border-t border-border/60 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-bold uppercase text-text-secondary">
                            Sinyal Forensik Lokal Pendukung
                          </span>
                          <Badge
                            variant={imgAnalysis.hasLocalForensicTrigger ? 'warning' : 'default'}
                            className="text-[10px]"
                          >
                            {imgAnalysis.hasLocalForensicTrigger
                              ? 'Anomali Lokal Terkonfirmasi'
                              : imgAnalysis.localForensicSuppressedUncorroborated
                                ? 'Normal (Tanpa Konfirmasi Ganda)'
                                : 'Normal'}
                          </Badge>
                        </div>
                        <div className="grid grid-cols-1 gap-1 text-[11px]">
                          <div className="flex justify-between items-center gap-2 bg-surface px-2 py-1 rounded border border-border/60">
                            <span className="text-text-secondary">Copy-Move / Clone-Stamp</span>
                            <span
                              className={`font-semibold text-right ${
                                imgAnalysis.localForensics.copy_move?.detected
                                  ? imgAnalysis.hasLocalForensicTrigger
                                    ? 'text-amber-700'
                                    : 'text-text-secondary'
                                  : 'text-success'
                              }`}
                            >
                              {imgAnalysis.localForensics.copy_move?.detected
                                ? imgAnalysis.hasLocalForensicTrigger
                                  ? `Terdeteksi (${imgAnalysis.localForensics.copy_move.matched_pairs} titik · ${Math.round((imgAnalysis.localForensics.copy_move.mean_similarity || 0) * 100)}%${imgAnalysis.localForensics.copy_move.near_damage_roi ? ' · ROI' : ''})`
                                  : `Pola Berulang (${imgAnalysis.localForensics.copy_move.matched_pairs} titik · Tanpa Konfirmasi Ganda)`
                                : 'Tidak Terdeteksi'}
                            </span>
                          </div>
                          {(() => {
                            const mqEla = imgAnalysis.localForensics.multi_quality_ela;
                            const elaPeakZ = Number(mqEla?.peak_z ?? 0);
                            const elaDivZ = Number(mqEla?.divergence_z ?? 0);
                            const elaScore = Number(mqEla?.score ?? 0);
                            const elaConfirmed = Boolean(mqEla?.triggered) && imgAnalysis.hasLocalForensicTrigger;
                            const elaSingleOnly = Boolean(mqEla?.triggered) && !imgAnalysis.hasLocalForensicTrigger;
                            const elaElevated = !elaSingleOnly && (elaConfirmed || (elaPeakZ >= 2.5 && elaDivZ >= 1.0) || (elaScore >= 0.45 && elaDivZ >= 1.0));
                            return (
                              <div className="flex justify-between items-center gap-2 bg-surface px-2 py-1 rounded border border-border/60">
                                <span className="text-text-secondary">Multi-Quality ELA (Q95/Q85/Q75)</span>
                                <span
                                  className={`font-semibold text-right ${
                                    elaConfirmed || elaElevated
                                      ? 'text-amber-700'
                                      : elaSingleOnly
                                        ? 'text-text-secondary'
                                        : 'text-success'
                                  }`}
                                >
                                  {elaConfirmed
                                    ? `Anomali (${elaPeakZ}σ · div ${elaDivZ}σ)`
                                    : elaSingleOnly
                                      ? `Deviasi Tunggal (${elaPeakZ}σ · Tanpa Konfirmasi Ganda)`
                                      : elaElevated
                                        ? `Elevasi (${elaPeakZ}σ · div ${elaDivZ}σ)`
                                        : `Normal (${elaPeakZ}σ)`}
                                </span>
                              </div>
                            );
                          })()}
                          <div className="flex justify-between items-center gap-2 bg-surface px-2 py-1 rounded border border-border/60">
                            <span className="text-text-secondary">Noise Floor (Dalam vs Luar ROI)</span>
                            <span
                              className={`font-semibold text-right ${
                                imgAnalysis.localForensics.noise_floor?.triggered
                                  ? imgAnalysis.hasLocalForensicTrigger
                                    ? 'text-amber-700'
                                    : 'text-text-secondary'
                                  : 'text-success'
                              }`}
                            >
                              {imgAnalysis.localForensics.noise_floor?.triggered
                                ? `${formatEnumLabel(imgAnalysis.localForensics.noise_floor.anomaly_type)}${imgAnalysis.localForensics.noise_floor.roi_noise_ratio ? ` (${imgAnalysis.localForensics.noise_floor.roi_noise_ratio}x)` : ''}`
                                : imgAnalysis.localForensics.noise_floor?.roi_noise_ratio
                                  ? `Konsisten (ROI ${imgAnalysis.localForensics.noise_floor.roi_noise_ratio}x)`
                                  : 'Konsisten'}
                            </span>
                          </div>
                        </div>
                        {imgAnalysis.localForensicSuppressedUncorroborated && (
                          <p className="text-[10px] text-text-muted leading-snug">
                            Skor manipulasi level citra (&lt; 45%) rendah tanpa konfirmasi ganda antar sinyal forensik, sehingga pola berulang (kabel/ubin/langit kontras tinggi) tidak dinaikkan sebagai indikasi Clone-Stamp.
                          </p>
                        )}
                      </div>
                    )}

                    {imgAnalysis.indicatorMode === 'LOCAL_ANOMALY_BOXES' && imgAnalysis.anomalyRegions.length > 0 && (
                      <div className="pt-2 border-t border-border/60 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase text-text-secondary">
                            {imgAnalysis.hasLocalForensicTrigger
                              ? 'Lokalisasi Anomali Forensik Lokal'
                              : 'Lokalisasi Area Indikasi Editan (ELA)'}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setEvidenceViewMode(evidenceViewMode === 'FORENSIC' ? 'ORIGINAL' : 'FORENSIC')
                            }
                            className="text-[11px] text-primary hover:underline font-semibold flex items-center gap-1"
                          >
                            <Eye className="w-3 h-3" />
                            {evidenceViewMode === 'FORENSIC' ? 'Sembunyikan Penanda' : 'Lihat Penanda di Foto'}
                          </button>
                        </div>
                        {imgAnalysis.anomalyRegions.map((reg, rIdx) => (
                          <div
                            key={reg.id || rIdx}
                            className="bg-surface px-2.5 py-1.5 rounded border border-amber-500/40 text-[11px] flex justify-between items-center"
                          >
                            <div>
                              <span className="font-semibold text-text-primary">
                                #{rIdx + 1} {reg.grid_ref}
                              </span>
                              <span className="text-text-muted block text-[10px]">
                                Posisi ({reg.x_pct}%, {reg.y_pct}%) · Cakupan {reg.area_pct}% area foto
                              </span>
                            </div>
                            <Badge variant="warning" className="text-[10px]">
                              Anomali {Math.round(reg.anomaly_score * 100)}%
                            </Badge>
                          </div>
                        ))}
                      </div>
                    )}

                    {imgAnalysis.indicatorMode === 'FULL_FRAME_AI' && (
                      <div className="pt-2 border-t border-border/60 flex items-center justify-between">
                        <span className="text-[11px] text-danger font-medium">
                          Penanda: Full-Frame AI Synthesis (Seluruh Citra)
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setEvidenceViewMode(evidenceViewMode === 'FORENSIC' ? 'ORIGINAL' : 'FORENSIC')
                          }
                          className="text-[11px] text-primary hover:underline font-semibold flex items-center gap-1"
                        >
                          <Eye className="w-3 h-3" />
                          {evidenceViewMode === 'FORENSIC' ? 'Sembunyikan Bingkai' : 'Tampilkan Bingkai'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Assignment & Action Card */}
          <Card>
            <CardHeader className="pb-3 border-b border-border">
              <CardTitle className="text-base flex items-center gap-2">
                <UserCog className="w-4 h-4" /> Tindakan & Disposisi
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-4 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-text-secondary uppercase">Ubah Status</label>
                <Select value={currentStatus} onChange={(e) => setCurrentStatus(e.target.value)}>
                  <option value="CREATED">Baru (New)</option>
                  <option value="NEEDS_REVIEW">Perlu Tinjauan (Needs Review)</option>
                  <option value="VERIFICATION_REQUIRED">Perlu Verifikasi</option>
                  <option value="VERIFIED">Diverifikasi Petugas</option>
                  <option value="IN_PROGRESS">Sedang Ditangani (In Progress)</option>
                  <option value="RESOLVED">Selesai (Resolved)</option>
                  <option value="REJECTED">Ditolak (Rejected)</option>
                  <option value="CLOSED">Ditutup (Closed)</option>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-text-secondary uppercase">Tugaskan Ke (Instansi/Tim)</label>
                <Select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                  <option value="">-- Pilih Instansi --</option>
                  <option value="SDA-TRC">Dinas SDA - Tim Reaksi Cepat</option>
                  <option value="PU-BINA">Dinas PU - Bina Marga</option>
                  <option value="DISHUB">Dinas Perhubungan</option>
                  <option value="DLH">Dinas Lingkungan Hidup</option>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-text-secondary uppercase">Catatan Internal (Private)</label>
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Tambahkan catatan untuk tim lapangan... (Tidak terlihat oleh pelapor)"
                  rows={3}
                  className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
            </CardContent>
            <CardFooter className="pt-2 pb-4">
              <Button onClick={handleUpdateStatus} className="w-full">
                <Save className="w-4 h-4 mr-2" /> Simpan Perubahan
              </Button>
            </CardFooter>
          </Card>

          {/* History Timeline */}
          <Card>
            <CardHeader className="pb-3 border-b border-border">
              <CardTitle className="text-base flex items-center gap-2">
                <History className="w-4 h-4" /> Riwayat Penanganan
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-4">
              <div className="space-y-4 pl-2">
                {(report.history || []).map((h: any, i: number) => (
                  <div key={i} className="relative pl-6">
                    {i !== (report.history?.length || 1) - 1 && (
                      <div className="absolute left-[0.2rem] top-5 bottom-[-1rem] w-px bg-border" />
                    )}
                    <div className="absolute left-[-0.05rem] top-1.5 w-2 h-2 rounded-full bg-text-muted border-2 border-background" />
                    <div>
                      <p className="text-sm font-medium text-text-primary">{formatEnumLabel(h.status)}</p>
                      <div className="flex gap-2 items-center mt-0.5">
                        <span className="text-[10px] text-text-muted"><Clock className="w-3 h-3 inline mr-1" />{new Date(h.date).toLocaleString('id-ID', { hour: '2-digit', minute: '2-digit' })}</span>
                        <span className="text-[10px] text-primary bg-primary/10 px-1.5 py-0.5 rounded">{h.user}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

        </div>
      </div>
    </GovLayout>
  );
};

export default ReportDetail;
