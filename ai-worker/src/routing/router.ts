export const runSmartRouting = (
  finding: string,
  risk: string,
  lat: number,
  lon: number,
  category: string = 'DRAINAGE',
  blockedRouting: boolean = false,
  allowAdvisoryRouting: boolean = false
): string | null => {
  if (risk === 'UNDETERMINED' || (blockedRouting && !allowAdvisoryRouting)) {
    return null;
  }
  const lower = (finding || '').toLowerCase();
  const cat = (category || 'DRAINAGE').toUpperCase();

  if (cat === 'ROAD' || cat === 'INFRASTRUCTURE') {
    if (risk === 'CRITICAL' || risk === 'HIGH' || lower.includes('ambles') || lower.includes('pothole')) {
      return 'Dinas Bina Marga - Satgas Jalan Cepat Tanggap';
    }
    return 'Suku Dinas Bina Marga Wilayah';
  }

  if (cat === 'STREET_LIGHTING') {
    return 'Dinas Bina Marga - Bidang Penerangan Jalan Umum (PJU)';
  }

  if (cat === 'TRAFFIC' || cat === 'TRAFFIC_SIGN') {
    return 'Dinas Perhubungan (Dishub) - Sarana Prasarana Lalu Lintas';
  }

  if (cat === 'SIDEWALK' || cat === 'TROTOAR' || cat === 'PEDESTRIAN') {
    if (lower.includes('pohon') || lower.includes('dahan') || lower.includes('ranting')) {
      return 'Dinas Bina Marga - Bidang Kelengkapan Jalan & Trotoar (Koordinasi Pertamanan)';
    }
    return 'Dinas Bina Marga - Bidang Kelengkapan Jalan & Trotoar';
  }

  if (cat === 'PUBLIC_FACILITY') {
    if (lower.includes('rubbish') || lower.includes('sampah') || lower.includes('cleaning')) {
      return 'Dinas Lingkungan Hidup (DLH) - Satgas Kebersihan';
    }
    return 'Dinas Pertamanan dan Hutan Kota / Pengelola Fasilitas Umum';
  }

  // Default / Drainage
  if (risk === 'CRITICAL' || lower.includes('jebol') || lower.includes('ambles') || lower.includes('tingkat tinggi')) {
    return 'Dinas Sumber Daya Air (SDA) - Tim Reaksi Cepat (TRC)';
  }

  if (lower.includes('sampah') || lower.includes('plastik') || lower.includes('debris') || lower.includes('obstacle')) {
    return 'Dinas Sumber Daya Air (SDA) & Dinas Lingkungan Hidup';
  }

  if (lower.includes('genangan') || lower.includes('banjir') || lower.includes('flood') || lower.includes('puddle')) {
    return 'Dinas Sumber Daya Air (SDA) - Satgas Pompa & Drainase Wilayah';
  }

  return 'Suku Dinas Sumber Daya Air (SDA) Wilayah Terkait';
};
