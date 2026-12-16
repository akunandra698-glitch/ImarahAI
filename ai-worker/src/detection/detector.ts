import { evaluateTextQuality } from '../validation/contentValidator';

export const runDetection = (description: string, category: string = 'DRAINAGE'): string => {
  const textEval = evaluateTextQuality(description, category);
  if (textEval.quality !== 'VALID') {
    return textEval.reasons[0] || 'Deskripsi laporan tidak valid atau di luar konteks infrastruktur.';
  }

  const lower = (description || '').toLowerCase();
  const cat = (category || 'DRAINAGE').toUpperCase();

  if (cat === 'ROAD' || cat === 'INFRASTRUCTURE') {
    if (lower.includes('lubang') || lower.includes('pothole')) return 'Terdeteksi kerusakan permukaan jalan berlubang.';
    if (lower.includes('retak') || lower.includes('crack')) return 'Terdeteksi retakan pada lapis perkerasan aspal/beton jalan.';
    if (lower.includes('ambles')) return 'Terdeteksi penurunan/amblesan struktur badan jalan.';
    return 'Terdeteksi anomali pada infrastruktur jalan.';
  }

  if (cat === 'STREET_LIGHTING') {
    if (lower.includes('mati') || lower.includes('padam')) return 'Terdeteksi lampu penerangan jalan umum (PJU) tidak berfungsi/padam.';
    if (lower.includes('patah') || lower.includes('roboh') || lower.includes('miring')) return 'Terdeteksi kerusakan fisik pada tiang lampu PJU.';
    return 'Terdeteksi anomali pada fasilitas penerangan jalan.';
  }

  if (cat === 'SIDEWALK') {
    if (lower.includes('halang') || lower.includes('parkir')) return 'Terdeteksi hambatan aksesibilitas pada jalur pejalan kaki/trotoar.';
    return 'Terdeteksi kerusakan fisik pada permukaan trotoar/fasilitas pejalan kaki.';
  }

  if (cat === 'PUBLIC_FACILITY') {
    if (lower.includes('sampah')) return 'Terdeteksi tumpukan sampah atau gangguan kebersihan pada fasilitas publik.';
    return 'Terdeteksi kerusakan komponen pada sarana fasilitas publik.';
  }

  if (cat === 'TRAFFIC' || cat === 'TRAFFIC_SIGN') {
    if (lower.includes('lampu')) return 'Terdeteksi gangguan pada lampu pengatur lalu lintas (APILL).';
    return 'Terdeteksi kerusakan atau anomali pada perlengkapan rambu lalu lintas.';
  }

  // Default / Drainage
  if (lower.includes('banjir') || lower.includes('genangan')) return 'Terdeteksi genangan air berlebih di atas ambang batas drainase normal.';
  if (lower.includes('mampet') || lower.includes('tersumbat')) return 'Terdeteksi indikasi penyumbatan aliran pada penampang saluran.';
  if (lower.includes('rusak') || lower.includes('ambles') || lower.includes('jebol')) return 'Terdeteksi kerusakan fisik pada struktur infrastruktur drainase.';

  return 'Terdeteksi anomali fungsional pada infrastruktur terkait.';
};
