import type { YoloAuthenticity, YoloDetection, YoloVisualContext } from '../detection/yoloAdapter';
import { DAMAGE_CLAIM_MIN_CONFIDENCE, evaluateTextQuality, type TextQualityResult } from '../validation/contentValidator';

export type RiskLevel = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'UNDETERMINED';
export type PriorityLevel = 'P1' | 'P2' | 'P3' | 'P4' | 'UNASSIGNED';

export interface RiskAssessmentResult {
  risk: RiskLevel;
  priority: PriorityLevel;
  score: number;
  reasons: string[];
  recommendations: string[];
  blockedRouting?: boolean;
  advisoryRoutingOnly?: boolean;
  gateAction?: 'ALLOW' | 'AUTO_HOLD' | 'AUTO_REJECT';
  textQuality?: TextQualityResult;
}

// Kelas dengan bahaya kritis langsung terhadap keselamatan jiwa / kelumpuhan akses utama
const CRITICAL_SEVERITY_CLASSES = new Set([
  'banjir tingkat tinggi',
  'damaged - missing manhole covers',
  'buckling',
  'hole',
]);

// Kelas kerusakan berat / gangguan fungsional utama
const HIGH_SEVERITY_CLASSES = new Set([
  'flood',
  'banjir tingkat sedang',
  'pothole',
  'pothole on road',
  'road_issue-pothole',
  'obstacle',
  'road_issue-obstacle',
  'utility intrusion',
  'damaged barrier',
  'damaged attenuator',
  'damaged street light',
  'off street light',
  'off',
  'edge drop',
  'unauthorised opening',
  'damaged_sign-broken',
  'inappropriate diversion',
]);

// Kelas kerusakan sedang / hambatan parsial
const MEDIUM_SEVERITY_CLASSES = new Set([
  'puddle',
  'banjir tingkat rendah',
  'water stagnation',
  'debris',
  'joint offset',
  'crack',
  'fissure',
  'alligator',
  'lateral-crack',
  'longitudinal-crack',
  'edge cracking',
  'surface erosion',
  'road_issue-crack',
  'road_issue-other',
  'spalling',
  'cracking',
  'scaling',
  'joint d',
  'rutting',
  'ravelling',
  'rain cuts',
  'stones on road',
  'rubbish_pile',
  'rubbish-furniture',
  'rubbish-glass',
  'rubbish-metal',
  'damaged kerb',
  'damaged bus stop',
  'damaged road stud',
  'damaged rumble strips',
  'damaged_sign-bent',
  'damaged_sign-cracked',
  'invisible sign board',
  'encroachment',
  'illegal_parking',
]);

// Kelas non-kerusakan (objek normal/utuh) yang tidak boleh menaikkan risiko menjadi tinggi
const NON_DEFECT_NORMAL_CLASSES = new Set([
  'intact_sign',
  'on',
  'on street light',
  'green light',
  'green',
  'yellow light',
  'yellow',
  'red light',
  'red',
  'sidewalk',
  'concrete',
  'light_pole',
  'light-pole',
  'street_light',
  'tactile tile',
  'metal grate',
  'manhole',
  'sign board',
  'parking',
  'speed limit 10',
  'speed limit 20',
  'speed limit 30',
  'speed limit 40',
  'speed limit 50',
  'speed limit 60',
  'speed limit 70',
  'speed limit 80',
  'speed limit 90',
  'speed limit 100',
  'speed limit 110',
  'speed limit 120',
  'stop',
  'z-crossing',
  'speed breaker',
  'road_issue-speed_bump',
  'repair',
  'filled pothole',
  'patch',
]);

function getClassBaseSeverityScore(clsName: string): { score: number; isDefect: boolean } {
  const normalized = (clsName || '').trim().toLowerCase();
  if (CRITICAL_SEVERITY_CLASSES.has(normalized)) {
    return { score: 84, isDefect: true };
  }
  if (HIGH_SEVERITY_CLASSES.has(normalized)) {
    return { score: 66, isDefect: true };
  }
  if (MEDIUM_SEVERITY_CLASSES.has(normalized)) {
    return { score: 48, isDefect: true };
  }
  if (NON_DEFECT_NORMAL_CLASSES.has(normalized)) {
    return { score: 20, isDefect: false };
  }
  // Kelas kerusakan ringan / kosmetik (mis. faded marking, graffiti, rubbish-plastic, cleaning required)
  return { score: 32, isDefect: true };
}

const SIDEWALK_CATEGORIES = new Set([
  'SIDEWALK',
  'TROTOAR',
  'TROTOAR & PEJALAN KAKI',
  'TROTOAR_PEJALAN_KAKI',
  'PEDESTRIAN',
  'PEJALAN KAKI',
]);

export function isSingleBirdSidewalkFalsePositiveOoc(
  category: string,
  visualContext: YoloVisualContext | null | undefined,
  textQuality: TextQualityResult
): boolean {
  const normCat = (category || '').trim().toUpperCase();
  if (!SIDEWALK_CATEGORIES.has(normCat)) return false;
  if (textQuality.quality !== 'VALID') return false;
  if (!visualContext) return false;

  if (
    visualContext.requires_physical_obstruction_review ||
    (Array.isArray(visualContext.suppressed_ooc_labels) &&
      visualContext.suppressed_ooc_labels.some((l) => l.toLowerCase() === 'bird'))
  ) {
    return true;
  }

  const isClaimedOoc =
    visualContext.is_out_of_context === true ||
    (visualContext.status || '').toUpperCase() === 'OUT_OF_CONTEXT';
  if (!isClaimedOoc) return false;

  const negObjs = Array.isArray(visualContext.negative_objects) ? visualContext.negative_objects : [];
  if (negObjs.length > 0) {
    const classes = Array.from(new Set(negObjs.map((o) => String(o.class || '').trim().toLowerCase()).filter(Boolean)));
    if (classes.length === 1 && classes[0] === 'bird') {
      const birdMaxConf = Math.max(...negObjs.map((o) => Number(o.confidence) || 0));
      const maxDmg = Number(visualContext.max_damage_confidence || 0);
      const hasStreetObjs = Array.isArray(visualContext.street_context_objects) && visualContext.street_context_objects.length > 0;
      if (birdMaxConf < 0.80 || maxDmg >= 0.45 || hasStreetObjs) {
        return true;
      }
    }
    return false;
  }

  // Fallback untuk payload legacy bila negative_objects tidak tersedia namun alasan hanya menyebut "(bird)"
  const reason = (visualContext.reason || '').toLowerCase();
  return /\(bird\)/.test(reason) && !/person|potret|selfie|cat|dog|pemandangan/.test(reason);
}

/**
 * Multi-factor Risk & Priority Assessment Engine.
 * Menggabungkan:
 * 1. Tingkat keparahan kelas objek hasil deteksi YOLO, confidence, jumlah objek, dan luas area bbox
 * 2. Kata kunci bahaya pada deskripsi laporan & subkategori
 * 3. Status keaslian gambar (authenticity check) agar gambar terindikasi AI/manipulasi tidak memicu alarm palsu
 */
export const assessRisk = (
  description: string,
  category: string = 'DRAINAGE',
  detections: YoloDetection[] = [],
  authenticity: YoloAuthenticity | null = null,
  subcategory?: string | null,
  visualContext: YoloVisualContext | null = null,
  weakDetections: YoloDetection[] = []
): RiskAssessmentResult => {
  const lower = `${description || ''} ${subcategory || ''}`.toLowerCase();
  const cat = (category || 'DRAINAGE').toUpperCase();
  const reasons: string[] = [];
  const recommendations: string[] = [];

  const textQuality = evaluateTextQuality(description, category, subcategory);
  const isSidewalkBirdObstructionHold = isSingleBirdSidewalkFalsePositiveOoc(
    category,
    visualContext,
    textQuality
  );
  const isVisualOutOfContext =
    !isSidewalkBirdObstructionHold &&
    (visualContext?.is_out_of_context === true ||
      (visualContext?.status || '').toUpperCase() === 'OUT_OF_CONTEXT');

  // Gate keras: foto di luar konteks infrastruktur (selfie/potret/indoor/alam) tidak boleh dipromosikan ke MEDIUM/HIGH maupun dirutekan
  if (isVisualOutOfContext) {
    reasons.push(
      visualContext?.reason ||
        'Foto terdeteksi berada di luar konteks infrastruktur (non-infrastruktur / potret / pemandangan alam).'
    );
    if (textQuality.reasons.length > 0) {
      reasons.push(...textQuality.reasons);
    }
    return {
      risk: 'UNDETERMINED',
      priority: 'UNASSIGNED',
      score: 0,
      reasons,
      recommendations: [],
      blockedRouting: true,
      advisoryRoutingOnly: false,
      gateAction: 'AUTO_REJECT',
      textQuality,
    };
  }

  // Guard khusus SIDEWALK: prediksi tunggal 'bird' dari filter konteks COCO tidak memicu AUTO_REJECT;
  // arahkan ke NEEDS_REVIEW / AUTO_HOLD dengan catatan verifikasi hambatan fisik dan saran instansi (advisoryRoutingOnly).
  if (isSidewalkBirdObstructionHold) {
    const hasObstructionText =
      /\b(halang|kehalang|terhalang|kabel|pohon|dahan|ranting|tactile|trotoar|parkir|pkl|blocked_sidewalk)\b/i.test(
        lower
      );
    const holdScore = hasObstructionText ? 44 : 34;
    const holdRisk: RiskLevel = holdScore >= 42 ? 'MEDIUM' : 'LOW';
    const holdPriority: PriorityLevel = holdScore >= 42 ? 'P3' : 'P4';
    reasons.push(
      'Prediksi tunggal "bird" dari filter konteks COCO pada kategori SIDEWALK tidak memiliki konfirmasi kuat di luar konteks infrastruktur (kerap dipicu gulungan kabel, dahan pohon, atau hambatan fisik di atas trotoar).'
    );
    reasons.push(
      'Laporan ditahan di NEEDS REVIEW (AUTO HOLD) untuk verifikasi manual hambatan fisik pada jalur pejalan kaki/tactile paving; saran instansi disiapkan berstatus Menunggu Verifikasi.'
    );
    recommendations.push(
      'Verifikasi secara visual apakah terdapat hambatan fisik (gulungan kabel, dahan/pohon, atau material penghalang) pada trotoar & tactile paving sebelum pengerahan tim.'
    );
    return {
      risk: holdRisk,
      priority: holdPriority,
      score: holdScore,
      reasons,
      recommendations,
      blockedRouting: true,
      advisoryRoutingOnly: true,
      gateAction: 'AUTO_HOLD',
      textQuality,
    };
  }

  // Filter ketat: hanya deteksi dengan confidence >= 0.60 yang dapat mengklaim kerusakan otomatis.
  // Deteksi non-defect (mis. 'Repair' 55%) tidak menaikkan risiko ke MEDIUM/HIGH.
  const confirmedDetections = (detections || []).filter(
    (det) => typeof det.confidence === 'number' && det.confidence >= DAMAGE_CLAIM_MIN_CONFIDENCE
  );
  const weakCandidates40 = [
    ...(weakDetections || []),
    ...(detections || []).filter(
      (det) => typeof det.confidence === 'number' && det.confidence >= 0.40 && det.confidence < DAMAGE_CLAIM_MIN_CONFIDENCE
    ),
  ].filter((det) => typeof det.confidence === 'number' && det.confidence >= 0.40);

  const rawMaxConfidence = Math.max(
    0,
    ...(detections || []).map((d) => (typeof d.confidence === 'number' ? d.confidence : 0)),
    ...weakCandidates40.map((d) => (typeof d.confidence === 'number' ? d.confidence : 0)),
    typeof visualContext?.max_damage_confidence === 'number' ? visualContext.max_damage_confidence : 0
  );

  // 1. Evaluasi sinyal visual dari deteksi YOLO yang lolos ambang >= 0.60
  let maxClassScore = 0;
  let defectCount = 0;
  let maxConfidence = 0;
  let totalArea = 0;

  for (const det of confirmedDetections) {
    const conf = typeof det.confidence === 'number' ? det.confidence : 0;
    if (conf > maxConfidence) maxConfidence = conf;

    const { score: clsScore, isDefect } = getClassBaseSeverityScore(det.class);
    // Modulasi skor kelas berdasarkan confidence deteksi (0.75x - 1.1x)
    const confidenceFactor = 0.75 + Math.min(0.35, conf * 0.35);
    const weightedScore = Math.round(clsScore * confidenceFactor);

    if (weightedScore > maxClassScore) {
      maxClassScore = weightedScore;
    }
    if (isDefect) {
      defectCount++;
    }

    if (det.bounding_box) {
      const w = Math.max(0, (det.bounding_box.x2 || 0) - (det.bounding_box.x1 || 0));
      const h = Math.max(0, (det.bounding_box.y2 || 0) - (det.bounding_box.y1 || 0));
      totalArea += w * h;
    }
  }

  // Jika deskripsi gibberish/tidak bermakna/di luar konteks DAN tidak ada deteksi kuat >= 0.60 -> AUTO_REJECT
  if (textQuality.quality !== 'VALID' && defectCount === 0) {
    reasons.push(...textQuality.reasons);
    reasons.push(
      `Tidak ditemukan deteksi kerusakan infrastruktur yang memenuhi ambang minimum ${Math.round(
        DAMAGE_CLAIM_MIN_CONFIDENCE * 100
      )}% (tertinggi: ${Math.round(rawMaxConfidence * 100)}%).`
    );
    return {
      risk: 'UNDETERMINED',
      priority: 'UNASSIGNED',
      score: 0,
      reasons,
      recommendations: [],
      blockedRouting: true,
      gateAction: 'AUTO_REJECT',
      textQuality,
    };
  }

  let score = maxClassScore;

  // Bonus kepadatan multi-kerusakan
  if (defectCount >= 3) {
    score += 12;
    reasons.push(`Terdeteksi ${defectCount} titik anomali/kerusakan visual sekaligus`);
  } else if (defectCount === 2) {
    score += 6;
    reasons.push('Terdeteksi 2 titik kerusakan visual');
  } else if (defectCount === 1) {
    reasons.push(`Terdeteksi objek kerusakan dengan confidence ${Math.round(maxConfidence * 100)}%`);
  } else if (confirmedDetections.length > 0) {
    reasons.push('Objek infrastruktur terdeteksi tanpa anomali kerusakan berat');
  }

  // Bonus cakupan area visual luas (mis. banjir luas atau kerusakan jalan masif)
  if (defectCount > 0 && totalArea > 600000) {
    score += 8;
    reasons.push('Area terdampak pada bukti visual berukuran luas');
  }

  // 2. Evaluasi sinyal teks/deskripsi & subkategori (hanya jika kualitas teks VALID)
  const criticalKeywords = [
    'ambles',
    'jebol',
    'roboh',
    'kecelakaan',
    'korban',
    'kabel terbuka',
    'nyetrum',
    'tenggelam',
    'putus total',
    'lubang dalam',
    'lubang besar',
    'tutup gorong-gorong hilang',
    'manhole hilang',
  ];
  const highKeywords = [
    'banjir',
    'parah',
    'berbahaya',
    'menutup jalan',
    'mati total',
    'gelap gulita',
    'tersumbat parah',
    'meluap',
    'patah',
    'miring',
    'damaged_pole',
    'broken_traffic_light',
    'flooding',
  ];
  const mediumKeywords = [
    'lubang',
    'retak',
    'mampet',
    'tersumbat',
    'genangan',
    'rusak',
    'mati',
    'padam',
    'terhalang',
    'sampah',
    'pothole',
    'clogged_drainage',
  ];
  const lowKeywords = [
    'pudar',
    'kotor',
    'retak kecil',
    'retak rambut',
    'ringan',
    'sedikit',
    'cat mengelupas',
  ];

  const hasCriticalText = textQuality.quality === 'VALID' && criticalKeywords.some((kw) => lower.includes(kw));
  const hasHighText = textQuality.quality === 'VALID' && highKeywords.some((kw) => lower.includes(kw));
  const hasMediumText = textQuality.quality === 'VALID' && mediumKeywords.some((kw) => lower.includes(kw));
  const hasLowText = textQuality.quality === 'VALID' && lowKeywords.some((kw) => lower.includes(kw));

  if (hasCriticalText) {
    score = defectCount > 0 ? Math.max(score + 18, 84) : Math.max(score, 38);
    reasons.push('Deskripsi laporan memuat indikator bahaya kritis keselamatan');
  } else if (hasHighText) {
    score = defectCount > 0 ? Math.max(score + 10, 68) : Math.max(score, 35);
    reasons.push('Deskripsi laporan mengindikasikan gangguan tingkat tinggi');
  } else if (hasMediumText && score === 0) {
    score = defectCount > 0 ? 44 : 28;
    reasons.push('Deskripsi laporan mengindikasikan gangguan operasional menengah');
  }

  if (hasLowText && !hasCriticalText && !hasHighText) {
    score = Math.max(15, score - 12);
    reasons.push('Deskripsi mengindikasikan kerusakan berskala ringan/kosmetik');
  }

  const isDrainageFloodContext =
    cat.includes('DRAINAGE') ||
    cat.includes('DRAINASE') ||
    cat.includes('FLOOD') ||
    cat.includes('BANJIR') ||
    /\b(selokan|drainase|drain|got|gorong|saluran|banjir|genangan|mampet|tersumbat|meluap|flood|puddle|clogged_drainage)\b/i.test(
      lower
    );
  const consistentDrainageWeak = isDrainageFloodContext
    ? weakCandidates40.filter((d) =>
        /(flood|banjir|puddle|water|stagnation|debris|obstacle|buckling|crack|hole|joint|utility|drain|rubbish)/i.test(
          d.class || ''
        )
      )
    : [];

  let gateAction: 'ALLOW' | 'AUTO_HOLD' | 'AUTO_REJECT' = 'ALLOW';
  let blockedRouting = false;
  let advisoryRoutingOnly = false;

  // Jika tidak ada deteksi kerusakan visual di atas ambang >= 0.60:
  // - Untuk konteks DRAINAGE/banjir valid yang memiliki kandidat konsisten >= 40% atau indikasi penyumbatan/banjir,
  //   jangan paksa turunkan risiko menjadi LOW; pertahankan risiko operasional kontekstual (MEDIUM/HIGH) sambil menahan di AUTO_HOLD dengan saran Smart Routing.
  // - Untuk kategori non-drainase lainnya, batasi risiko ke LOW hingga diverifikasi manual.
  if (defectCount === 0) {
    if (
      isDrainageFloodContext &&
      textQuality.quality === 'VALID' &&
      (consistentDrainageWeak.length > 0 || hasHighText || hasMediumText)
    ) {
      let weakScore = 44;
      if (consistentDrainageWeak.length > 0) {
        const bestWeak = consistentDrainageWeak.reduce((a, b) => (b.confidence > a.confidence ? b : a));
        const { score: baseCls } = getClassBaseSeverityScore(bestWeak.class);
        weakScore = Math.max(44, Math.round(baseCls * (0.65 + bestWeak.confidence * 0.25)));
        if (consistentDrainageWeak.length >= 2) {
          weakScore = Math.min(62, weakScore + 4);
        }
        if (hasHighText && bestWeak.confidence >= 0.50) {
          weakScore = Math.max(weakScore, 65);
        }
        const weakSummary = consistentDrainageWeak
          .slice(0, 3)
          .map((d) => `${d.class} ${Math.round(d.confidence * 100)}%`)
          .join(', ');
        reasons.push(
          `Ditemukan ${consistentDrainageWeak.length} kandidat visual drainase/banjir (${weakSummary}) di bawah ambang 60% yang konsisten dengan laporan — risiko mencerminkan konteks drainase sementara penugasan tetap menunggu verifikasi manual.`
        );
      } else {
        reasons.push(
          `Konteks laporan mengarah ke gangguan drainase/banjir (deteksi visual maks. ${Math.round(
            rawMaxConfidence * 100
          )}% < 60%) — status ditahan untuk verifikasi manual tanpa memaksa risiko turun ke LOW.`
        );
      }
      score = Math.max(score, weakScore);
      gateAction = 'AUTO_HOLD';
      blockedRouting = true;
      advisoryRoutingOnly = true;
    } else {
      score = Math.min(score === 0 ? 22 : score, 38);
      reasons.push(
        `Tidak ditemukan deteksi kerusakan visual di atas ambang minimum ${Math.round(
          DAMAGE_CLAIM_MIN_CONFIDENCE * 100
        )}% (skor tertinggi: ${Math.round(rawMaxConfidence * 100)}%) — risiko dibatasi LOW hingga diverifikasi manual.`
      );
    }
  }

  // Jika kualitas teks buruk meskipun ada deteksi visual >= 0.60, tahan di LOW & blokir auto-routing
  if (textQuality.quality !== 'VALID') {
    score = Math.min(score, 30);
    gateAction = 'AUTO_HOLD';
    blockedRouting = true;
    advisoryRoutingOnly = false;
    reasons.push(...textQuality.reasons);
    reasons.push('Promosi risiko MEDIUM/HIGH dan routing otomatis ditahan karena kualitas deskripsi rendah.');
  }

  // 3. Evaluasi Integritas & Keaslian Bukti (Authenticity Gate)
  const authStatus = (authenticity?.status || '').toUpperCase();
  const aiProb = authenticity?.ai_generated_prob ?? null;
  const tamperedProb = authenticity?.tampered_prob ?? null;

  if (authStatus === 'SUSPECTED_AI_GENERATED' || authStatus === 'SUSPECTED_AI_AND_TAMPERED') {
    score = Math.min(score, 28);
    gateAction = 'AUTO_HOLD';
    blockedRouting = true;
    advisoryRoutingOnly = false;
    reasons.push(
      `PERINGATAN: Gambar terindikasi kuat hasil generasi AI (probabilitas ${aiProb !== null ? Math.round(aiProb * 100) + '%' : 'tinggi'})`
    );
    recommendations.push(
      'PERINGATAN INTEGRITAS: Bukti foto terindikasi buatan AI (AI-Generated). Jangan kirim tim lapangan sebelum verifikasi kontak pelapor.'
    );
  } else if (authStatus === 'SUSPECTED_TAMPERED') {
    score = Math.min(score, 48);
    reasons.push(
      `PERINGATAN: Gambar terindikasi mengalami manipulasi/editing (probabilitas ${tamperedProb !== null ? Math.round(tamperedProb * 100) + '%' : 'tinggi'})`
    );
    recommendations.push(
      'Bukti visual terindikasi mengalami penyuntingan/manipulasi digital. Lakukan pemeriksaan keaslian bukti di Antrean Verifikasi.'
    );
  } else if (authStatus === 'NEEDS_MANUAL_REVIEW') {
    score = Math.max(20, score - 5);
    const localSignals = authenticity?.local_forensics?.triggered_signals || [];
    if (authenticity?.local_forensics?.triggered && localSignals.length > 0) {
      const signalNames = localSignals.map((s) =>
        s === 'COPY_MOVE_CLONE_DETECTED'
          ? 'Copy-Move / Clone-Stamp'
          : s === 'MULTI_QUALITY_ELA_ANOMALY'
            ? 'Multi-Quality ELA'
            : s === 'NOISE_FLOOR_ANOMALY'
              ? 'Noise Floor'
              : s.replace(/_/g, ' ')
      );
      const formattedSignals = signalNames.join(' & ');
      reasons.push(
        `Sinyal forensik lokal pendukung terdeteksi (${formattedSignals}) — diarahkan ke tinjauan manual petugas (tidak ditolak otomatis)`
      );
      recommendations.push(
        `Periksa blok anomali lokal (${formattedSignals}) pada pratinjau forensik sebelum eskalasi prioritas.`
      );
    } else {
      reasons.push('Pemeriksaan keaslian gambar menyarankan peninjauan manual petugas');
      recommendations.push('Tinjau keaslian foto bukti secara manual sebelum eskalasi prioritas.');
    }
  } else if (authStatus === 'LIKELY_AUTHENTIC' && defectCount > 0 && maxConfidence >= 0.70) {
    score += 5;
    reasons.push('Keaslian foto terverifikasi (Likely Authentic) dengan deteksi visual konsisten');
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  // 4. Pemetaan Skor ke RiskLevel & PriorityLevel (sesuai enum backend P1..P4)
  let risk: RiskLevel = 'LOW';
  let priority: PriorityLevel = 'P4';

  if (score >= 82) {
    risk = 'CRITICAL';
    priority = 'P1';
  } else if (score >= 65) {
    risk = 'HIGH';
    priority = 'P2';
  } else if (score >= 42) {
    risk = 'MEDIUM';
    priority = 'P3';
  } else if (score > 0) {
    risk = 'LOW';
    priority = 'P4';
  } else {
    risk = 'UNDETERMINED';
    priority = 'UNASSIGNED';
  }

  // 5. Susun rekomendasi tindakan berdasarkan tingkat risiko & kategori (kosongkan bila ditahan gate)
  if (!blockedRouting) {
    if (risk === 'CRITICAL') {
      recommendations.push('Kerahkan Tim Reaksi Cepat (TRC) segera ke titik koordinat (SLA < 2 jam).');
      recommendations.push('Pasang pengamanan/rambu darurat di lokasi untuk mencegah kecelakaan warga.');
    } else if (risk === 'HIGH') {
      recommendations.push('Jadwalkan penanganan prioritas oleh suku dinas terkait (SLA < 12 jam).');
      recommendations.push('Verifikasi cakupan dampak di sekitar lokasi laporan.');
    } else if (risk === 'MEDIUM') {
      recommendations.push('Masukkan ke jadwal pemeliharaan rutin/korektif mingguan instansi terkait.');
      recommendations.push('Validasi kesesuaian lokasi dan foto bukti oleh petugas verifikator.');
    } else {
      recommendations.push('Tinjau laporan di meja verifikasi; minta bukti tambahan bila foto kurang jelas.');
    }

    if (cat.includes('DRAINAGE') && defectCount > 0) {
      recommendations.push('Periksa potensi sumbatan sedimen/sampah pada saluran drainase terdekat.');
    } else if ((cat.includes('ROAD') || cat.includes('INFRASTRUCTURE')) && defectCount > 0) {
      recommendations.push('Siapkan material penambalan aspal (cold-mix/hot-mix) sesuai dimensi kerusakan.');
    } else if (cat.includes('STREET_LIGHTING') && defectCount > 0) {
      recommendations.push('Periksa panel PJU, jaringan kabel, dan kondisi armatur lampu pada tiang terkait.');
    }
  }

  return {
    risk,
    priority,
    score,
    reasons,
    recommendations,
    blockedRouting,
    advisoryRoutingOnly,
    gateAction,
    textQuality,
  };
};
