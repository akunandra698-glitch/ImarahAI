/**
 * Content Quality, Semantic Alignment, & Auto-Hold/Reject Gate Engine (Backend).
 * Mencegah foto di luar konteks infrastruktur (selfie/alam/objek non-infrastruktur)
 * dan deskripsi acak/gibberish (mis. "afasgasgsg") lolos menjadi tiket aktif berisiko MEDIUM/HIGH.
 */

export const DAMAGE_CLAIM_MIN_CONFIDENCE = 0.60;
export const WEAK_CANDIDATE_CONSISTENCY_MIN_CONFIDENCE = 0.40;
export const TAMPER_NO_EXIF_REVIEW_THRESHOLD = 0.60;

export interface WeakDetectionInput {
  class: string;
  confidence: number;
  model?: string;
  source_model?: string;
  boundingBox?: any;
  bounding_box?: any;
  supportingModels?: string[];
}

export type TextQualityStatus = 'VALID' | 'LOW_QUALITY' | 'SEMANTIC_MISMATCH';

export interface TextQualityResult {
  quality: TextQualityStatus;
  isMeaningless: boolean;
  isGibberish: boolean;
  isDomainAligned: boolean;
  reasons: string[];
}

export type ContentConsistencyStatus =
  | 'CONSISTENT'
  | 'NEEDS_MANUAL_REVIEW'
  | 'OUT_OF_CONTEXT'
  | 'LOW_QUALITY'
  | 'INCONSISTENT'
  | 'CONTENT_MISMATCH';

export type GateAction = 'ALLOW' | 'AUTO_HOLD' | 'AUTO_REJECT';

export interface VisualContextInput {
  status?: string;
  is_out_of_context?: boolean;
  requires_physical_obstruction_review?: boolean;
  suppressed_ooc_labels?: string[];
  reason?: string;
  negative_objects?: Array<{ class: string; confidence: number; area_ratio: number; source_model?: string }>;
  street_context_objects?: Array<{ class: string; confidence: number; source_model?: string }>;
  max_damage_confidence?: number;
  confirmed_damage_count?: number;
  weak_candidate_count?: number;
  models_evaluated?: string[];
}

export interface VerificationGateDecision {
  contentConsistency: ContentConsistencyStatus;
  gateAction: GateAction;
  gateReasons: string[];
  textQuality: TextQualityResult;
  blockAutoRouting: boolean;
  advisoryRoutingOnly: boolean;
  advisoryRoutingAgency: string | null;
  advisoryRecommendations: string[];
  activeLocalForensicSignals: string[];
  blockMediumHighRisk: boolean;
  preserveDrainageRisk: boolean;
  suppressedFalsePositiveOoc: boolean;
  consistentWeakDetections: WeakDetectionInput[];
  weakEvidenceSummary: string | null;
  targetReportStatus: 'REJECTED' | 'NEEDS_REVIEW' | 'VERIFICATION_REQUIRED';
  targetVerificationStatus: 'REJECTED' | 'REVIEW_REQUIRED' | 'AI_SCREENED' | 'INSUFFICIENT_EVIDENCE';
}

export function formatActiveLocalForensicSignalNames(signals: string[] = []): string {
  const unique = Array.from(new Set(signals.filter(Boolean)));
  const mapped = unique.map((s) => {
    const up = s.trim().toUpperCase();
    if (up === 'COPY_MOVE_CLONE_DETECTED') return 'Copy-Move / Clone-Stamp';
    if (up === 'MULTI_QUALITY_ELA_ANOMALY') return 'Multi-Quality ELA';
    if (up === 'NOISE_FLOOR_ANOMALY') return 'Noise Floor';
    return s.replace(/_/g, ' ');
  });
  return mapped.join(' & ');
}

export function buildAdvisoryHandlingRecommendations(
  category: string | null | undefined,
  description: string | null | undefined,
  consistentWeakDetections: WeakDetectionInput[] = [],
  isPhysicalObstructionHold: boolean = false
): string[] {
  const normCat = (category || '').trim().toUpperCase();
  const lower = `${description || ''} ${consistentWeakDetections.map((d) => d.class).join(' ')}`.toLowerCase();

  if (isPhysicalObstructionHold || normCat === 'SIDEWALK' || normCat === 'TROTOAR' || normCat === 'PEDESTRIAN') {
    return [
      'Verifikasi secara visual kondisi kerusakan permukaan atau hambatan fisik (gulungan kabel, dahan/pohon, ubin rusak) pada trotoar & tactile paving sebelum pengerahan tim.',
      'Siapkan koordinasi perbaikan/penertiban trotoar bersama Dinas Bina Marga (dan Pertamanan bila terdapat pohon/dahan) setelah validasi petugas.',
    ];
  }
  if (isDrainageFloodContext(normCat, null, description)) {
    return [
      'Verifikasi visual kondisi sumbatan saluran atau genangan air di titik laporan sebelum pengerahan tim lapangan.',
      'Siapkan pembersihan sampah/sedimen saluran atau dukungan pompa oleh Dinas Sumber Daya Air (SDA) setelah konfirmasi petugas.',
    ];
  }
  if (normCat === 'STREET_LIGHTING' || normCat === 'LIGHTING' || normCat === 'PJU') {
    return [
      'Verifikasi kondisi fisik tiang, armatur lampu, dan status padam PJU pada lokasi laporan sebelum penugasan teknisi.',
      'Siapkan pemeriksaan jaringan kabel/panel PJU oleh tim penerangan jalan setelah validasi petugas.',
    ];
  }
  if (normCat === 'TRAFFIC' || normCat === 'TRAFFIC_SIGN' || normCat === 'RAMBU') {
    return [
      'Verifikasi visual kondisi kerusakan rambu/APILL serta keaslian bukti foto di lokasi sebelum pengerahan tim.',
      'Siapkan penjadwalan perbaikan atau penggantian perlengkapan lalu lintas oleh Dishub setelah validasi petugas.',
    ];
  }
  if (normCat === 'PUBLIC_FACILITY' || normCat === 'FASUM' || normCat === 'FACILITY') {
    return [
      'Verifikasi visual kerusakan komponen fasilitas publik (halte, taman, atau sarana umum terkait) di titik koordinat laporan.',
      'Siapkan tindak lanjut pemeliharaan bersama pengelola fasilitas umum terkait setelah validasi petugas.',
    ];
  }
  if (normCat === 'ROAD' || normCat === 'INFRASTRUCTURE' || normCat === 'JALAN' || lower.includes('jalan')) {
    return [
      'Verifikasi dimensi dan tingkat keparahan kerusakan perkerasan jalan (lubang/retak) pada bukti visual sebelum eskalasi.',
      'Siapkan penjadwalan penambalan aspal oleh Satgas Bina Marga setelah validasi petugas.',
    ];
  }
  return [
    'Lakukan tinjauan visual bukti laporan dan validasi kondisi lapangan bersama petugas verifikator sebelum pengerahan tim.',
  ];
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
  category: string | null | undefined,
  visualContext: VisualContextInput | null | undefined,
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
    const classes = Array.from(
      new Set(negObjs.map((o) => String(o.class || '').trim().toLowerCase()).filter(Boolean))
    );
    if (classes.length === 1 && classes[0] === 'bird') {
      const birdMaxConf = Math.max(...negObjs.map((o) => Number(o.confidence) || 0));
      const maxDmg = Number(visualContext.max_damage_confidence || 0);
      const hasStreetObjs =
        Array.isArray(visualContext.street_context_objects) &&
        visualContext.street_context_objects.length > 0;
      if (birdMaxConf < 0.80 || maxDmg >= 0.45 || hasStreetObjs) {
        return true;
      }
    }
    return false;
  }

  const reason = (visualContext.reason || '').toLowerCase();
  return /\(bird\)/.test(reason) && !/person|potret|selfie|cat|dog|pemandangan/.test(reason);
}

const DRAINAGE_CONTEXT_RE =
  /\b(selokan|drainase|drain|got|gorong|saluran|banjir|genangan|mampet|tersumbat|sumbat|meluap|flood|flooding|puddle|clogged_drainage)\b/i;

export function isDrainageFloodContext(
  category?: string | null,
  subcategory?: string | null,
  description?: string | null
): boolean {
  const normCat = (category || '').trim().toUpperCase();
  if (
    normCat === 'DRAINAGE' ||
    normCat === 'DRAINASE' ||
    normCat === 'SISTEM DRAINASE' ||
    normCat === 'SISTEM_DRAINASE' ||
    normCat === 'FLOOD' ||
    normCat === 'BANJIR' ||
    normCat === 'GENANGAN'
  ) {
    return true;
  }
  const combined = `${description || ''} ${subcategory || ''}`;
  return DRAINAGE_CONTEXT_RE.test(combined);
}

export function isWeakDetectionConsistentWithCategory(
  className: string,
  category?: string | null,
  description?: string | null
): boolean {
  const cls = (className || '').trim().toLowerCase();
  if (!cls) return false;
  const normCat = (category || '').trim().toUpperCase();

  if (isDrainageFloodContext(normCat, null, description)) {
    return /(flood|banjir|puddle|water|stagnation|debris|obstacle|buckling|crack|hole|joint|utility|drain|rubbish)/i.test(
      cls
    );
  }
  if (normCat === 'ROAD' || normCat === 'INFRASTRUCTURE' || normCat === 'JALAN') {
    return /(pothole|hole|crack|fissure|alligator|erosion|rutting|ravelling|surface|spalling|buckling)/i.test(cls);
  }
  if (normCat === 'SIDEWALK' || normCat === 'TROTOAR') {
    return /(sidewalk|spalling|cracking|scaling|kerb|encroachment|obstacle|illegal_parking|crack|hole)/i.test(cls);
  }
  if (normCat === 'STREET_LIGHTING' || normCat === 'LIGHTING' || normCat === 'PJU') {
    return /(off|damaged street light|light|pole)/i.test(cls);
  }
  if (normCat === 'TRAFFIC' || normCat === 'TRAFFIC_SIGN' || normCat === 'RAMBU') {
    return /(damaged_sign|invisible sign|sign|traffic)/i.test(cls);
  }
  if (normCat === 'PUBLIC_FACILITY' || normCat === 'FASUM' || normCat === 'FACILITY') {
    return /(manhole|rubbish|debris|obstacle|damaged|graffiti|kerb)/i.test(cls);
  }
  return true;
}

export function filterConsistentWeakDetections(
  category?: string | null,
  description?: string | null,
  weakDetections: WeakDetectionInput[] = []
): WeakDetectionInput[] {
  if (!Array.isArray(weakDetections) || weakDetections.length === 0) return [];
  return weakDetections
    .filter(
      (d) =>
        d &&
        typeof d.confidence === 'number' &&
        d.confidence >= WEAK_CANDIDATE_CONSISTENCY_MIN_CONFIDENCE &&
        d.confidence < DAMAGE_CLAIM_MIN_CONFIDENCE &&
        isWeakDetectionConsistentWithCategory(d.class, category, description)
    )
    .sort((a, b) => b.confidence - a.confidence);
}

export function resolveAdvisoryRoutingAgency(
  category?: string | null,
  description?: string | null,
  weakDetections: WeakDetectionInput[] = [],
  existingRouting?: string | null
): string {
  const existing = (existingRouting || '').trim();
  if (existing) return existing;

  const normCat = (category || '').trim().toUpperCase();
  const lower = `${description || ''} ${weakDetections.map((d) => d.class).join(' ')}`.toLowerCase();

  if (isDrainageFloodContext(normCat, null, description)) {
    if (lower.includes('jebol') || lower.includes('ambles') || lower.includes('tingkat tinggi')) {
      return 'Dinas Sumber Daya Air (SDA) - Tim Reaksi Cepat (TRC)';
    }
    if (lower.includes('sampah') || lower.includes('plastik') || lower.includes('debris') || lower.includes('obstacle')) {
      return 'Dinas Sumber Daya Air (SDA) & Dinas Lingkungan Hidup';
    }
    if (
      lower.includes('genangan') ||
      lower.includes('banjir') ||
      lower.includes('flood') ||
      lower.includes('puddle') ||
      lower.includes('mampet') ||
      lower.includes('tersumbat') ||
      lower.includes('selokan')
    ) {
      return 'Dinas Sumber Daya Air (SDA) - Satgas Pompa & Drainase Wilayah';
    }
    return 'Suku Dinas Sumber Daya Air (SDA) Wilayah Terkait';
  }
  if (normCat === 'STREET_LIGHTING' || normCat === 'LIGHTING' || normCat === 'PJU') {
    return 'Dinas Bina Marga - Bidang Penerangan Jalan Umum (PJU)';
  }
  if (normCat === 'TRAFFIC' || normCat === 'TRAFFIC_SIGN' || normCat === 'RAMBU') {
    return 'Dinas Perhubungan (Dishub) - Sarana Prasarana Lalu Lintas';
  }
  if (normCat === 'SIDEWALK' || normCat === 'TROTOAR' || normCat === 'PEDESTRIAN') {
    if (lower.includes('pohon') || lower.includes('dahan') || lower.includes('ranting')) {
      return 'Dinas Bina Marga - Bidang Kelengkapan Jalan & Trotoar (Koordinasi Pertamanan)';
    }
    return 'Dinas Bina Marga - Bidang Kelengkapan Jalan & Trotoar';
  }
  if (normCat === 'PUBLIC_FACILITY' || normCat === 'FASUM' || normCat === 'FACILITY') {
    if (lower.includes('sampah') || lower.includes('rubbish')) {
      return 'Dinas Lingkungan Hidup (DLH) - Satgas Kebersihan';
    }
    return 'Dinas Pertamanan dan Hutan Kota / Pengelola Fasilitas Umum';
  }
  if (normCat === 'ROAD' || normCat === 'INFRASTRUCTURE' || normCat === 'JALAN') {
    if (lower.includes('ambles') || lower.includes('pothole') || lower.includes('lubang')) {
      return 'Dinas Bina Marga - Satgas Jalan Cepat Tanggap';
    }
    return 'Suku Dinas Bina Marga Wilayah';
  }
  return 'Tim Reaksi Cepat Infrastruktur Daerah';
}

const GENERAL_INFRA_KEYWORDS = [
  'jalan', 'aspal', 'beton', 'lubang', 'berlubang', 'retak', 'retakan', 'ambles', 'amblas', 'rusak',
  'kerusakan', 'banjir', 'genangan', 'menggenang', 'air', 'saluran', 'drainase', 'got', 'selokan',
  'gorong', 'mampet', 'tersumbat', 'sumbat', 'meluap', 'lumpur', 'sampah', 'limbah', 'kotor',
  'lampu', 'pju', 'penerangan', 'mati', 'padam', 'berkedip', 'gelap', 'tiang', 'kabel', 'listrik',
  'trotoar', 'pejalan', 'ubin', 'keramik', 'kanstin', 'parkir', 'terhalang', 'halang', 'pkl',
  'rambu', 'lalu lintas', 'marka', 'zebra', 'apill', 'traffic', 'simpang', 'perempatan',
  'fasilitas', 'fasum', 'halte', 'taman', 'bangku', 'manhole', 'tutup', 'penutup', 'pagar',
  'jembatan', 'tanggul', 'jebol', 'roboh', 'patah', 'miring', 'bocor', 'longsor', 'erosi',
  'parah', 'bahaya', 'berbahaya', 'kecelakaan', 'jatuh', 'macet', 'tenggelam', 'pudar',
  'perbaikan', 'perbaiki', 'tambal', 'bersihkan', 'tolong', 'mohon', 'lapor', 'warga',
  'depan', 'dekat', 'sekitar', 'gang', 'komplek', 'pasar', 'sekolah', 'stasiun', 'jl',
  'pothole', 'crack', 'flood', 'flooding', 'puddle', 'drainage', 'drain', 'road', 'street',
  'sidewalk', 'light', 'pole', 'sign', 'damage', 'damaged', 'broken', 'blocked', 'debris',
  'obstacle', 'rubbish', 'trash', 'erosion', 'repair', 'hazard', 'collapsed', 'sinkhole',
  'graffiti', 'vandalisme', 'vandalism', 'curb', 'kerb', 'asphalt', 'pavement', 'bridge',
  'cat', 'mengelupas', 'bergelombang', 'licin', 'tergenang', 'becek', 'tanah', 'berbatu',
];

const OUT_OF_CONTEXT_TEXT_KEYWORDS = [
  'selfie', 'swafoto', 'potret', 'wajah', 'muka', 'liburan', 'wisata', 'piknik', 'pantai',
  'gunung', 'pemandangan', 'sunset', 'sunrise', 'kucing', 'anjing', 'hewan peliharaan',
  'makanan', 'minuman', 'kuliner', 'resep', 'promo', 'diskon', 'jualan', 'iklan', 'slot',
  'gacor', 'judi', 'pinjol', 'kripto', 'trading', 'ootd', 'makeup', 'skincare', 'gaming',
];

const EXACT_SPAM_PHRASES = new Set([
  'tes', 'test', 'testing', 'tess', 'tesss', 'coba', 'coba coba', 'cobacoba', 'dummy',
  'asdf', 'asdfg', 'asdfgh', 'asdfghjkl', 'qwerty', 'qwertyuiop', 'zxcv', 'zxcvbnm',
  'wkwk', 'wkwkwk', 'haha', 'hahaha', 'hehe', 'hehehe', 'hihi', 'cek', 'cek123', 'check',
  'abc', 'abcd', 'abcdef', 'xyz', 'blabla', 'blablabla', 'lorem ipsum', 'spam', 'random',
  'halo', 'hello', 'hai', 'hi', 'ok', 'oke', 'okey', 'iya', 'ya', 'tidak', 'tidak ada',
  'ga tau', 'gak tau', 'entah', 'bebas', 'terserah', 'apa aja', 'foto', 'gambar', 'image',
]);

const KEYBOARD_MASH_RE =
  /asdf|sdfg|dfgh|fghj|ghjk|hjkl|qwer|wert|erty|rtyu|tyui|yuio|uiop|zxcv|xcvb|cvbn|vbnm|qazw|wsxe|sgsg|asga|gasg|afsg|fsg|gsg|jkjk|lklk|fgfg|dfdf|erer|tyty/i;

const KNOWN_ACRONYMS = new Set([
  'pju', 'cctv', 'apill', 'dlh', 'sda', 'pupr', 'rt', 'rw', 'jl', 'km', 'no', 'dk', 'dki',
  'sd', 'smp', 'sma', 'rs', 'rsud', 'spbu', 'atm', 'pkl', 'trc', 'wc', 'plts', 'pln', 'pdam',
]);

function isWordGibberish(word: string): boolean {
  const w = word.toLowerCase();
  if (w.length <= 2 || KNOWN_ACRONYMS.has(w)) return false;

  // 4+ identical characters in a row (e.g. aaaa, gggg)
  if (/(.)\1{3,}/.test(w)) return true;

  // Known keyboard mash / random alternating sequences (e.g. afasgasgsg, asdfgh)
  if (KEYBOARD_MASH_RE.test(w)) return true;

  // Repeated consonant pair like sgsg, fgfg, jkjk
  if (/([bcdfghjklmnpqrstvwxyz]{2})\1/.test(w)) return true;

  // If word contains a known domain root, do not flag it as gibberish
  if (GENERAL_INFRA_KEYWORDS.some((kw) => kw.length >= 4 && w.includes(kw))) {
    return false;
  }

  // Long word (>= 7 chars) with very low distinct letter variety (e.g. afasgasgsg -> 4 unique chars in 10)
  if (w.length >= 7) {
    const uniqueCount = new Set(w.split('')).size;
    if (uniqueCount <= 4 && uniqueCount / w.length <= 0.45) {
      return true;
    }
  }

  // Vowel ratio & consonant cluster check (after normalizing common ID/EN digraphs)
  if (w.length >= 5) {
    const vowels = (w.match(/[aeiou]/g) || []).length;
    const vowelRatio = vowels / w.length;
    if (vowelRatio < 0.14 || vowelRatio > 0.85) {
      return true;
    }

    const collapsed = w.replace(/ng|ny|sy|kh|sh|ch|th|ph|str|skr|spr|mpl|mbl|mbr|ntr|ndr|ngr/g, 'c');
    if (/[bcdfghjklmnpqrstvwxyz]{4,}/.test(collapsed)) {
      return true;
    }
  }

  return false;
}

export function evaluateTextQuality(
  description: string | null | undefined,
  category?: string | null,
  subcategory?: string | null
): TextQualityResult {
  const raw = (description || '').trim();
  const lower = raw.toLowerCase();
  const reasons: string[] = [];

  if (!raw) {
    return {
      quality: 'LOW_QUALITY',
      isMeaningless: true,
      isGibberish: false,
      isDomainAligned: false,
      reasons: ['Deskripsi laporan kosong.'],
    };
  }

  const normalizedSpace = lower.replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const alphaWords = lower.match(/[a-z\u00c0-\u024f]+/g) || [];
  const totalAlphaChars = alphaWords.reduce((sum, w) => sum + w.length, 0);

  const hasDomainKeyword = GENERAL_INFRA_KEYWORDS.some((kw) => lower.includes(kw));
  const hasOutOfContextKeyword = OUT_OF_CONTEXT_TEXT_KEYWORDS.some((kw) => lower.includes(kw));

  // 1. Exact spam/test placeholder phrase
  if (EXACT_SPAM_PHRASES.has(normalizedSpace)) {
    return {
      quality: 'LOW_QUALITY',
      isMeaningless: true,
      isGibberish: true,
      isDomainAligned: false,
      reasons: ['Deskripsi hanya berisi kata uji coba/placeholder tanpa informasi kejadian infrastruktur.'],
    };
  }

  // 2. Too short or non-alphabetic
  if (totalAlphaChars < 5 || (raw.length < 8 && !hasDomainKeyword)) {
    return {
      quality: 'LOW_QUALITY',
      isMeaningless: true,
      isGibberish: false,
      isDomainAligned: hasDomainKeyword,
      reasons: ['Deskripsi laporan terlalu singkat atau tidak memuat keterangan gangguan yang jelas.'],
    };
  }

  // 3. Gibberish / keyboard mash check
  const gibberishWords = alphaWords.filter((w) => isWordGibberish(w));
  const gibberishRatio = alphaWords.length > 0 ? gibberishWords.length / alphaWords.length : 1;
  const isGibberish =
    /(.)\1{4,}/i.test(raw) ||
    KEYBOARD_MASH_RE.test(lower) ||
    (gibberishWords.length > 0 && gibberishRatio >= 0.45);

  if (isGibberish) {
    reasons.push('Deskripsi terdeteksi sebagai rangkaian huruf acak/tidak bermakna (gibberish).');
    return {
      quality: 'LOW_QUALITY',
      isMeaningless: true,
      isGibberish: true,
      isDomainAligned: false,
      reasons,
    };
  }

  // 4. Single unrecognized word without infrastructure domain context
  if (alphaWords.length === 1 && !hasDomainKeyword) {
    reasons.push('Deskripsi hanya terdiri dari 1 kata tanpa keterangan masalah infrastruktur yang relevan.');
    return {
      quality: 'LOW_QUALITY',
      isMeaningless: true,
      isGibberish: false,
      isDomainAligned: false,
      reasons,
    };
  }

  // 5. Explicit non-infrastructure topic with no infrastructure context
  if (hasOutOfContextKeyword && !hasDomainKeyword) {
    reasons.push('Deskripsi merujuk pada topik di luar konteks infrastruktur/fasilitas publik.');
    return {
      quality: 'SEMANTIC_MISMATCH',
      isMeaningless: false,
      isGibberish: false,
      isDomainAligned: false,
      reasons,
    };
  }

  // 6. Very short non-domain prose (e.g., 2 random generic words like "halo dunia" / "foto bagus")
  if (!hasDomainKeyword && alphaWords.length <= 2 && raw.length < 20) {
    reasons.push('Deskripsi tidak mengandung kata kunci kerusakan atau konteks infrastruktur yang jelas.');
    return {
      quality: 'LOW_QUALITY',
      isMeaningless: true,
      isGibberish: false,
      isDomainAligned: false,
      reasons,
    };
  }

  // Check subcategory hint only as secondary context (never rescues gibberish)
  const subHint = Boolean(subcategory && subcategory.trim().length > 0 && hasDomainKeyword);
  void category;
  void subHint;

  return {
    quality: 'VALID',
    isMeaningless: false,
    isGibberish: false,
    isDomainAligned: hasDomainKeyword,
    reasons: hasDomainKeyword
      ? []
      : ['Deskripsi tidak secara eksplisit menyebut kata kunci infrastruktur; memerlukan verifikasi visual kuat.'],
  };
}

export function evaluateVerificationGate(params: {
  description: string | null | undefined;
  category?: string | null;
  subcategory?: string | null;
  locationConsistency: string;
  overallAiAssessment: string;
  hasAiMetadata: boolean;
  hasCameraExif: boolean;
  missingCameraExif: boolean;
  tamperedProb?: number | null;
  hasLocalForensicAnomaly?: boolean;
  localForensicSignals?: string[];
  localForensicSummary?: string | null;
  maxVisionConfidence: number | null;
  confirmedDamageCount: number;
  weakDetections?: WeakDetectionInput[];
  visualContext?: VisualContextInput | null;
  hasDuplicates?: boolean;
  allEvidenceValid?: boolean;
  evidenceCount?: number;
}): VerificationGateDecision {
  const {
    description,
    category,
    subcategory,
    locationConsistency,
    overallAiAssessment,
    hasAiMetadata,
    hasCameraExif,
    missingCameraExif,
    tamperedProb = null,
    hasLocalForensicAnomaly = false,
    localForensicSignals = [],
    localForensicSummary = null,
    maxVisionConfidence,
    confirmedDamageCount,
    weakDetections = [],
    visualContext = null,
    hasDuplicates = false,
    allEvidenceValid = true,
    evidenceCount = 1,
  } = params;

  const textQuality = evaluateTextQuality(description, category, subcategory);
  const gateReasons: string[] = [...textQuality.reasons];

  const isSidewalkBirdObstructionHold = isSingleBirdSidewalkFalsePositiveOoc(
    category,
    visualContext,
    textQuality
  );

  const isVisualOutOfContext =
    !isSidewalkBirdObstructionHold &&
    (visualContext?.is_out_of_context === true ||
      (visualContext?.status || '').toUpperCase() === 'OUT_OF_CONTEXT');
  if (isVisualOutOfContext && visualContext?.reason) {
    gateReasons.push(visualContext.reason);
  }
  if (isSidewalkBirdObstructionHold) {
    gateReasons.push(
      'Prediksi tunggal "bird" dari filter konteks COCO pada kategori SIDEWALK tidak memiliki konfirmasi kuat luar konteks (sering dipicu gulungan kabel, dahan/pohon, atau hambatan fisik di atas trotoar & tactile paving) — ditahan di NEEDS REVIEW untuk verifikasi hambatan fisik.'
    );
  }

  const isSuspectedAi =
    hasAiMetadata ||
    overallAiAssessment === 'SUSPECTED_AI_GENERATED' ||
    overallAiAssessment === 'SUSPECTED_AI_AND_TAMPERED' ||
    overallAiAssessment === 'LIKELY_AI_GENERATED';

  const isUnverifiedSource = missingCameraExif || !hasCameraExif;
  const isTamperedNoExif =
    isUnverifiedSource &&
    typeof tamperedProb === 'number' &&
    tamperedProb >= TAMPER_NO_EXIF_REVIEW_THRESHOLD;
  const isPotentialOrSuspiciousEdit =
    isTamperedNoExif ||
    hasLocalForensicAnomaly ||
    overallAiAssessment === 'POTENTIALLY_EDITED' ||
    overallAiAssessment === 'SUSPICIOUS';

  const activeForensicSignalList = hasLocalForensicAnomaly
    ? Array.from(new Set(localForensicSignals.filter(Boolean)))
    : [];
  const activeForensicSignalLabel = formatActiveLocalForensicSignalNames(activeForensicSignalList);

  if (isTamperedNoExif) {
    const tpPct = `${(tamperedProb! * 100).toFixed(1)}%`;
    gateReasons.push(
      `Foto tanpa metadata kamera EXIF terverifikasi dengan indikasi editan/manipulasi sebesar ${tpPct} (>= 60%) — tidak dapat dianggap asli/konsisten secara otomatis; wajib verifikasi manual.`
    );
  } else if (hasLocalForensicAnomaly) {
    const sigClause = activeForensicSignalLabel ? ` (${activeForensicSignalLabel})` : '';
    gateReasons.push(
      localForensicSummary
        ? `Sinyal forensik lokal pendukung${sigClause} mendeteksi anomali manipulasi: ${localForensicSummary} Diarahkan ke tinjauan manual (tidak ditolak otomatis).`
        : `Sinyal forensik lokal pendukung${sigClause} mendeteksi anomali manipulasi lokal — diarahkan ke tinjauan manual petugas (tidak ditolak otomatis).`
    );
  } else if (
    overallAiAssessment === 'POTENTIALLY_EDITED' ||
    overallAiAssessment === 'SUSPICIOUS'
  ) {
    gateReasons.push(
      `Analisis keaslian citra menunjukkan potensi editan/manipulasi (${overallAiAssessment.replace(/_/g, ' ')}) — memerlukan tinjauan manual petugas.`
    );
  }

  const hasConfirmedDamage =
    !isVisualOutOfContext &&
    confirmedDamageCount > 0 &&
    maxVisionConfidence !== null &&
    maxVisionConfidence >= DAMAGE_CLAIM_MIN_CONFIDENCE;
  const isLowDetectionConf = !hasConfirmedDamage;

  const consistentWeakDetections = !isVisualOutOfContext
    ? filterConsistentWeakDetections(category, description, weakDetections)
    : [];

  const normCat = (category || '').trim().toUpperCase();
  const isDrainageContext = isDrainageFloodContext(category, subcategory, description);
  const weakEvidenceSummary =
    isLowDetectionConf &&
    !isVisualOutOfContext &&
    consistentWeakDetections.length > 0 &&
    textQuality.quality === 'VALID'
      ? `Ditemukan ${consistentWeakDetections.length} kandidat deteksi visual konsisten (${consistentWeakDetections
          .slice(0, 3)
          .map((d) => `${d.class} ${Math.round(d.confidence * 100)}%`)
          .join(', ')}) yang selaras dengan kategori ${normCat || 'INFRASTRUKTUR'} dan deskripsi pelapor, namun masih di bawah ambang klaim otomatis ${Math.round(
          DAMAGE_CLAIM_MIN_CONFIDENCE * 100
        )}% sehingga tetap memerlukan tinjauan manual petugas.`
      : null;

  if (isLowDetectionConf && !isVisualOutOfContext) {
    if (weakEvidenceSummary) {
      gateReasons.push(weakEvidenceSummary);
    } else {
      const pct = maxVisionConfidence !== null ? `${Math.round(maxVisionConfidence * 100)}%` : '0%';
      gateReasons.push(
        `Confidence deteksi kerusakan infrastruktur (${pct}) berada di bawah ambang minimum klaim otomatis (${Math.round(
          DAMAGE_CLAIM_MIN_CONFIDENCE * 100
        )}%).`
      );
    }
  }

  const isRoadOrDrainage =
    normCat === 'ROAD' ||
    normCat === 'INFRASTRUCTURE' ||
    normCat === 'JALAN' ||
    normCat === 'DRAINAGE' ||
    normCat === 'DRAINASE' ||
    normCat === 'BANJIR' ||
    normCat === 'FLOOD';

  const preserveDrainageRisk = Boolean(
    isDrainageContext &&
      !isVisualOutOfContext &&
      !isSuspectedAi &&
      !isPotentialOrSuspiciousEdit &&
      !hasDuplicates &&
      textQuality.quality === 'VALID' &&
      locationConsistency === 'CONSISTENT' &&
      (consistentWeakDetections.length > 0 || textQuality.isDomainAligned)
  );

  // 1. Tentukan Konsistensi Konten (Content Consistency)
  let contentConsistency: ContentConsistencyStatus = 'INCONSISTENT';
  if (isVisualOutOfContext || textQuality.quality === 'SEMANTIC_MISMATCH') {
    contentConsistency = 'OUT_OF_CONTEXT';
  } else if (isSuspectedAi || locationConsistency === 'LOCATION_MISMATCH') {
    contentConsistency = 'INCONSISTENT';
    if (locationConsistency === 'LOCATION_MISMATCH') {
      gateReasons.push('Koordinat lokasi laporan tidak konsisten dengan wilayah cakupan atau GPS EXIF.');
    }
  } else if (textQuality.quality === 'LOW_QUALITY') {
    contentConsistency = 'LOW_QUALITY';
  } else if (isSidewalkBirdObstructionHold) {
    // Guard khusus SIDEWALK: cegah penolakan otomatis OOC tunggal 'bird', arahkan ke tinjauan manual hambatan fisik
    contentConsistency = 'NEEDS_MANUAL_REVIEW';
  } else if (isPotentialOrSuspiciousEdit) {
    // Foto tanpa EXIF dengan skor tampered >= 60% atau status POTENTIALLY_EDITED/SUSPICIOUS tidak boleh lolos CONSISTENT otomatis
    contentConsistency = 'NEEDS_MANUAL_REVIEW';
  } else if (hasConfirmedDamage && textQuality.isDomainAligned) {
    contentConsistency = 'CONSISTENT';
  } else if (hasConfirmedDamage && textQuality.quality === 'VALID') {
    // Deteksi kuat (>= 60%) namun teks tidak memuat kata kunci infrastruktur eksplisit
    contentConsistency = maxVisionConfidence !== null && maxVisionConfidence >= 0.72 ? 'CONSISTENT' : 'NEEDS_MANUAL_REVIEW';
  } else if (
    isRoadOrDrainage &&
    locationConsistency === 'CONSISTENT' &&
    textQuality.isDomainAligned &&
    !isUnverifiedSource
  ) {
    // Foto kamera asli (EXIF terverifikasi) + deskripsi jelas, mis. jalan tanah rusak non-standar
    contentConsistency = 'NEEDS_MANUAL_REVIEW';
  } else if (textQuality.isDomainAligned && locationConsistency === 'CONSISTENT') {
    contentConsistency = 'NEEDS_MANUAL_REVIEW';
  } else {
    contentConsistency = 'INCONSISTENT';
  }

  const isBadContent =
    contentConsistency === 'OUT_OF_CONTEXT' ||
    contentConsistency === 'LOW_QUALITY' ||
    contentConsistency === 'INCONSISTENT';

  // 2. Tentukan Auto-Hold / Auto-Reject Gate
  let gateAction: GateAction = 'ALLOW';

  if (
    isVisualOutOfContext ||
    (!isSidewalkBirdObstructionHold && textQuality.quality === 'SEMANTIC_MISMATCH' && isLowDetectionConf) ||
    (!isSidewalkBirdObstructionHold && textQuality.quality === 'LOW_QUALITY' && isLowDetectionConf) ||
    (!isSidewalkBirdObstructionHold && isUnverifiedSource && isLowDetectionConf && isBadContent)
  ) {
    gateAction = 'AUTO_REJECT';
    if (isUnverifiedSource) {
      gateReasons.push(
        'Sumber bukti tidak memiliki metadata kamera EXIF terverifikasi (Unverified Source) disertai deteksi rendah/konten tidak valid — laporan ditolak otomatis tanpa routing instansi.'
      );
    } else {
      gateReasons.push(
        'Konten/bukti berada di luar konteks infrastruktur atau deskripsi tidak bermakna — laporan ditolak otomatis tanpa routing instansi.'
      );
    }
  } else if (
    isSidewalkBirdObstructionHold ||
    (isUnverifiedSource && (isLowDetectionConf || isBadContent || isTamperedNoExif)) ||
    isBadContent ||
    isSuspectedAi ||
    isPotentialOrSuspiciousEdit ||
    textQuality.quality !== 'VALID'
  ) {
    gateAction = 'AUTO_HOLD';
    if (isSidewalkBirdObstructionHold) {
      gateReasons.push(
        'Laporan ditahan di NEEDS REVIEW (AUTO HOLD) untuk verifikasi manual hambatan fisik pada trotoar/tactile paving; saran instansi Smart Routing disiapkan berstatus Menunggu Verifikasi.'
      );
    } else if (isTamperedNoExif) {
      gateReasons.push(
        'Laporan ditahan di status NEEDS REVIEW karena foto tanpa EXIF menunjukkan indikasi editan/manipulasi (>= 60%); tingkat risiko dibatasi sementara di LOW dan eksekusi routing otomatis ditahan hingga diverifikasi manual.'
      );
    } else if (hasLocalForensicAnomaly) {
      const sigSuffix = activeForensicSignalLabel ? ` (${activeForensicSignalLabel})` : '';
      gateReasons.push(
        `Laporan diarahkan ke NEEDS REVIEW untuk peninjauan manual petugas karena terdeteksi sinyal forensik lokal pendukung${sigSuffix} — tidak ditolak otomatis agar laporan lapangan tetap dapat diverifikasi.`
      );
    } else if (isUnverifiedSource && isLowDetectionConf) {
      if (preserveDrainageRisk) {
        gateReasons.push(
          'Bukti tanpa EXIF kamera terverifikasi (Unverified Source) dengan confidence di bawah 60% — ditahan di status NEEDS REVIEW untuk verifikasi manual; penurunan kualitas bukti dipisahkan dari risiko operasional drainase, dan saran instansi Smart Routing disiapkan berstatus Menunggu Verifikasi.'
        );
      } else {
        gateReasons.push(
          'Bukti tanpa EXIF kamera terverifikasi (Unverified Source) dengan confidence deteksi di bawah 60% — ditahan di status NEEDS REVIEW (tingkat risiko dibatasi sementara di LOW dan saran instansi ditampilkan berstatus Menunggu Verifikasi).'
        );
      }
    } else {
      gateReasons.push(
        'Laporan ditahan oleh gate verifikasi (NEEDS REVIEW) hingga diverifikasi manual oleh petugas; eksekusi routing otomatis dinonaktifkan.'
      );
    }
  }

  if (gateAction === 'AUTO_REJECT') {
    return {
      contentConsistency,
      gateAction,
      gateReasons: Array.from(new Set(gateReasons)),
      textQuality,
      blockAutoRouting: true,
      advisoryRoutingOnly: false,
      advisoryRoutingAgency: null,
      advisoryRecommendations: [],
      activeLocalForensicSignals: activeForensicSignalList,
      blockMediumHighRisk: true,
      preserveDrainageRisk: false,
      suppressedFalsePositiveOoc: false,
      consistentWeakDetections: [],
      weakEvidenceSummary: null,
      targetReportStatus: 'REJECTED',
      targetVerificationStatus: 'REJECTED',
    };
  }

  if (gateAction === 'AUTO_HOLD') {
    const advisoryRoutingOnly = Boolean(
      !isVisualOutOfContext && !isSuspectedAi && textQuality.quality === 'VALID'
    );
    const advisoryRoutingAgency = advisoryRoutingOnly
      ? resolveAdvisoryRoutingAgency(category, description, consistentWeakDetections, null)
      : null;
    const canProvideAdvisoryRecommendations = Boolean(
      advisoryRoutingOnly &&
        (hasConfirmedDamage ||
          consistentWeakDetections.length > 0 ||
          textQuality.isDomainAligned ||
          isSidewalkBirdObstructionHold)
    );
    const advisoryRecommendations = canProvideAdvisoryRecommendations
      ? buildAdvisoryHandlingRecommendations(
          category,
          description,
          consistentWeakDetections,
          isSidewalkBirdObstructionHold
        )
      : [];

    return {
      contentConsistency,
      gateAction,
      gateReasons: Array.from(new Set(gateReasons)),
      textQuality,
      blockAutoRouting: true,
      advisoryRoutingOnly,
      advisoryRoutingAgency,
      advisoryRecommendations,
      activeLocalForensicSignals: activeForensicSignalList,
      blockMediumHighRisk: !preserveDrainageRisk,
      preserveDrainageRisk,
      suppressedFalsePositiveOoc: isSidewalkBirdObstructionHold,
      consistentWeakDetections,
      weakEvidenceSummary,
      targetReportStatus: 'NEEDS_REVIEW',
      targetVerificationStatus: evidenceCount === 0 || !allEvidenceValid ? 'INSUFFICIENT_EVIDENCE' : 'REVIEW_REQUIRED',
    };
  }

  const canAutoScreen =
    !isUnverifiedSource &&
    !hasDuplicates &&
    allEvidenceValid &&
    evidenceCount > 0 &&
    overallAiAssessment === 'LIKELY_AUTHENTIC' &&
    locationConsistency === 'CONSISTENT' &&
    contentConsistency === 'CONSISTENT' &&
    hasConfirmedDamage;

  return {
    contentConsistency,
    gateAction: 'ALLOW',
    gateReasons: Array.from(new Set(gateReasons)),
    textQuality,
    blockAutoRouting: false,
    advisoryRoutingOnly: false,
    advisoryRoutingAgency: null,
    advisoryRecommendations: [],
    activeLocalForensicSignals: activeForensicSignalList,
    blockMediumHighRisk: false,
    preserveDrainageRisk: false,
    suppressedFalsePositiveOoc: isSidewalkBirdObstructionHold,
    consistentWeakDetections,
    weakEvidenceSummary,
    targetReportStatus: 'VERIFICATION_REQUIRED',
    targetVerificationStatus:
      evidenceCount === 0 || !allEvidenceValid
        ? 'INSUFFICIENT_EVIDENCE'
        : canAutoScreen
          ? 'AI_SCREENED'
          : 'REVIEW_REQUIRED',
  };
}
