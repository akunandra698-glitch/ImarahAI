/**
 * Text Quality & Semantic Validation Helper for AI Worker.
 * Menjaga keselarasan penilaian deskripsi dan gate penahanan antara AI Worker dan Backend.
 */

export const DAMAGE_CLAIM_MIN_CONFIDENCE = 0.60;

export type TextQualityStatus = 'VALID' | 'LOW_QUALITY' | 'SEMANTIC_MISMATCH';

export interface TextQualityResult {
  quality: TextQualityStatus;
  isMeaningless: boolean;
  isGibberish: boolean;
  isDomainAligned: boolean;
  reasons: string[];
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
  if (/(.)\1{3,}/.test(w)) return true;
  if (KEYBOARD_MASH_RE.test(w)) return true;
  if (/([bcdfghjklmnpqrstvwxyz]{2})\1/.test(w)) return true;
  if (GENERAL_INFRA_KEYWORDS.some((kw) => kw.length >= 4 && w.includes(kw))) return false;
  if (w.length >= 7) {
    const uniqueCount = new Set(w.split('')).size;
    if (uniqueCount <= 4 && uniqueCount / w.length <= 0.45) return true;
  }
  if (w.length >= 5) {
    const vowels = (w.match(/[aeiou]/g) || []).length;
    const vowelRatio = vowels / w.length;
    if (vowelRatio < 0.14 || vowelRatio > 0.85) return true;
    const collapsed = w.replace(/ng|ny|sy|kh|sh|ch|th|ph|str|skr|spr|mpl|mbl|mbr|ntr|ndr|ngr/g, 'c');
    if (/[bcdfghjklmnpqrstvwxyz]{4,}/.test(collapsed)) return true;
  }
  return false;
}

export function evaluateTextQuality(
  description: string | null | undefined,
  _category?: string | null,
  _subcategory?: string | null
): TextQualityResult {
  const raw = (description || '').trim();
  const lower = raw.toLowerCase();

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

  if (EXACT_SPAM_PHRASES.has(normalizedSpace)) {
    return {
      quality: 'LOW_QUALITY',
      isMeaningless: true,
      isGibberish: true,
      isDomainAligned: false,
      reasons: ['Deskripsi hanya berisi teks uji coba/placeholder tanpa informasi kejadian infrastruktur.'],
    };
  }

  if (totalAlphaChars < 5 || (raw.length < 8 && !hasDomainKeyword)) {
    return {
      quality: 'LOW_QUALITY',
      isMeaningless: true,
      isGibberish: false,
      isDomainAligned: hasDomainKeyword,
      reasons: ['Deskripsi laporan terlalu singkat atau tidak memuat keterangan gangguan yang jelas.'],
    };
  }

  const gibberishWords = alphaWords.filter((w) => isWordGibberish(w));
  const gibberishRatio = alphaWords.length > 0 ? gibberishWords.length / alphaWords.length : 1;
  const isGibberish =
    /(.)\1{4,}/i.test(raw) ||
    KEYBOARD_MASH_RE.test(lower) ||
    (gibberishWords.length > 0 && gibberishRatio >= 0.45);

  if (isGibberish) {
    return {
      quality: 'LOW_QUALITY',
      isMeaningless: true,
      isGibberish: true,
      isDomainAligned: false,
      reasons: ['Deskripsi terdeteksi sebagai teks acak/tidak bermakna (gibberish).'],
    };
  }

  if (alphaWords.length === 1 && !hasDomainKeyword) {
    return {
      quality: 'LOW_QUALITY',
      isMeaningless: true,
      isGibberish: false,
      isDomainAligned: false,
      reasons: ['Deskripsi hanya terdiri dari 1 kata tanpa keterangan masalah infrastruktur yang relevan.'],
    };
  }

  if (hasOutOfContextKeyword && !hasDomainKeyword) {
    return {
      quality: 'SEMANTIC_MISMATCH',
      isMeaningless: false,
      isGibberish: false,
      isDomainAligned: false,
      reasons: ['Deskripsi merujuk pada topik di luar konteks infrastruktur/fasilitas publik.'],
    };
  }

  if (!hasDomainKeyword && alphaWords.length <= 2 && raw.length < 20) {
    return {
      quality: 'LOW_QUALITY',
      isMeaningless: true,
      isGibberish: false,
      isDomainAligned: false,
      reasons: ['Deskripsi tidak mengandung kata kunci kerusakan atau konteks infrastruktur yang jelas.'],
    };
  }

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
