import type { YoloDetection, YoloVisualContext } from '../detection/yoloAdapter';
import { evaluateTextQuality } from '../validation/contentValidator';

export const runDiagnosis = (
  description: string,
  category: string = 'DRAINAGE',
  detections: YoloDetection[] = [],
  visualContext: YoloVisualContext | null = null,
  weakDetections: YoloDetection[] = []
): string => {
  const textEval = evaluateTextQuality(description, category);
  if (visualContext?.is_out_of_context || (textEval.quality !== 'VALID' && detections.length === 0)) {
    return 'Diagnosis ditahan: bukti visual/deskripsi terdeteksi di luar konteks infrastruktur atau tidak memadai.';
  }

  const lower = (description || '').toLowerCase();
  const cat = (category || 'DRAINAGE').toUpperCase();
  const detectedClasses = detections.map((d) => (d.class || '').toLowerCase());
  const weakClasses = (weakDetections || [])
    .filter((d) => typeof d.confidence === 'number' && d.confidence >= 0.40)
    .map((d) => (d.class || '').toLowerCase());

  if (cat === 'ROAD' || cat === 'INFRASTRUCTURE') {
    if (detectedClasses.some((c) => c.includes('pothole'))) {
      return 'Degradasi struktur lapis permukaan jalan (pothole) akibat infiltrasi air dan beban lalu lintas berulang.';
    }
    if (detectedClasses.some((c) => c.includes('crack') || c.includes('fissure') || c.includes('alligator'))) {
      return 'Kelelahan material perkerasan jalan (fatigue cracking) atau penyusutan tanah dasar.';
    }
    if (detectedClasses.some((c) => c.includes('erosion') || c.includes('ravelling') || c.includes('rutting'))) {
      return 'Pelepasan butiran agregat aspal (ravelling/erosion) akibat gerusan air permukaan dan gesekan roda.';
    }
    if (lower.includes('hujan') || lower.includes('air')) {
      return 'Erosi permukaan jalan akibat genangan air yang tidak mengalir.';
    }
    if (lower.includes('berat') || lower.includes('truk')) {
      return 'Beban kendaraan berlebih melebihi tonase jalan (Overtonase).';
    }
    return 'Pelapukan material aspal/beton seiring waktu atau penurunan daya dukung lapis pondasi.';
  }

  if (cat === 'STREET_LIGHTING') {
    if (detectedClasses.some((c) => c.includes('off'))) {
      return 'Gangguan suplai daya listrik, putusnya jaringan kabel PJU, atau kerusakan modul lampu LED/armatur.';
    }
    if (lower.includes('kabel') || lower.includes('konslet')) {
      return 'Indikasi korsleting listrik atau gangguan jaringan kabel PJU.';
    }
    if (lower.includes('tua') || lower.includes('karat') || lower.includes('miring') || lower.includes('roboh')) {
      return 'Kerusakan struktural tiang/armatur akibat korosi, usia pakai, atau benturan fisik.';
    }
    return 'Masalah suplai daya dari panel kendali utama atau kerusakan komponen lampu jalan.';
  }

  if (cat === 'SIDEWALK') {
    if (detectedClasses.some((c) => c.includes('spalling') || c.includes('cracking') || c.includes('scaling'))) {
      return 'Kerusakan struktural beton/ubin trotoar akibat beban berlebih, akar pohon, atau pelapukan cuaca.';
    }
    if (lower.includes('parkir') || lower.includes('halang') || lower.includes('pkl')) {
      return 'Okupasi ruang pejalan kaki yang menghambat aksesibilitas dan jalur pemandu (guiding block).';
    }
    return 'Kerusakan fisik permukaan trotoar yang memerlukan perbaikan ubin/kanstin.';
  }

  if (cat === 'PUBLIC_FACILITY') {
    if (detectedClasses.some((c) => c.includes('manhole'))) {
      return 'Hilang atau rusaknya penutup lubang utilitas (manhole cover) yang membahayakan pengguna jalan.';
    }
    if (detectedClasses.some((c) => c.includes('rubbish') || c.includes('cleaning'))) {
      return 'Penumpukan sampah/material limbah pada area fasilitas publik yang belum terangkut.';
    }
    if (detectedClasses.some((c) => c.includes('graffiti'))) {
      return 'Vandalisme pada sarana fasilitas umum yang memerlukan pembersihan/pengecatan ulang.';
    }
    return 'Kerusakan komponen fasilitas umum akibat usia pakai, faktor cuaca, atau vandalisme.';
  }

  if (cat === 'TRAFFIC' || cat === 'TRAFFIC_SIGN') {
    if (detectedClasses.some((c) => c.includes('damaged_sign') || c.includes('invisible sign'))) {
      return 'Kerusakan fisik atau pudarnya rambu lalu lintas yang mengurangi visibilitas bagi pengendara.';
    }
    return 'Gangguan pada perlengkapan rambu atau lampu pengatur lalu lintas (APILL).';
  }

  // Default / Drainage
  if (detectedClasses.some((c) => c.includes('banjir tingkat tinggi') || c === 'flood')) {
    return 'Kapasitas tampung drainase terlampaui (overcapacity) atau hambatan aliran utama saat debit air tinggi.';
  }
  if (detectedClasses.some((c) => c.includes('debris') || c.includes('obstacle'))) {
    return 'Penyumbatan penampang saluran oleh akumulasi sampah padat (debris) atau objek penghalang (obstacle).';
  }
  if (detectedClasses.some((c) => c.includes('buckling') || c.includes('hole') || c.includes('crack') || c.includes('joint'))) {
    return 'Deformasi atau kerusakan struktural dinding/pipa saluran drainase yang menghambat aliran.';
  }
  if (lower.includes('sampah') || lower.includes('plastik')) {
    return 'Penumpukan masif sampah domestik di titik penyempitan (bottleneck) saluran air.';
  }
  if (lower.includes('lumpur') || lower.includes('tanah')) {
    return 'Sedimentasi lumpur tebal yang mengurangi volume tampung saluran.';
  }
  if (lower.includes('mampet') || lower.includes('tersumbat') || lower.includes('selokan') || lower.includes('got')) {
    if (weakClasses.some((c) => c.includes('flood') || c.includes('banjir') || c.includes('puddle'))) {
      return 'Indikasi penyumbatan saluran/selokan oleh sampah atau sedimen yang memicu genangan/luapan air (didukung kandidat deteksi visual drainase < 60%; menunggu konfirmasi petugas).';
    }
    return 'Indikasi penyumbatan penampang saluran/selokan oleh sampah padat atau sedimen yang menghambat aliran air.';
  }
  if (weakClasses.some((c) => c.includes('flood') || c.includes('banjir') || c.includes('puddle'))) {
    return 'Indikasi genangan atau hambatan aliran drainase terdeteksi pada kandidat visual (< 60%); diperlukan konfirmasi lapangan/petugas.';
  }
  if (lower.includes('hujan') || lower.includes('deras')) {
    return 'Kapasitas drainase eksisting tidak memadai untuk menampung curah hujan tinggi.';
  }

  return 'Memerlukan inspeksi lapangan untuk memastikan faktor penyebab teknis pada infrastruktur terkait.';
};
