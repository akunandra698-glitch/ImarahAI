import rateLimit from 'express-rate-limit';

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

/**
 * 1. Global / Read API Limiter
 * Generous threshold (default 1500 req / 15 min per IP) so dashboard polling,
 * map views, and status tracking never hit 429 during normal operation.
 */
export const globalApiLimiter = rateLimit({
  windowMs: FIFTEEN_MINUTES_MS,
  max: Number(process.env.RATE_LIMIT_GLOBAL_MAX) || 1500,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: 'Terlalu banyak permintaan ke server dalam waktu singkat. Silakan tunggu beberapa saat lalu coba lagi.',
    code: 'RATE_LIMITED',
  },
  skip: (req) => {
    // Internal AI Worker routes are authenticated via x-internal-key
    return req.originalUrl.includes('/internal') || req.originalUrl.includes('/health');
  },
});

/**
 * 2. Auth Limiter (Login & Register)
 * Strict limit (default 15 attempts / 15 min per IP) to prevent credential stuffing
 * and brute-force attacks.
 */
export const authLimiter = rateLimit({
  windowMs: FIFTEEN_MINUTES_MS,
  max: Number(process.env.RATE_LIMIT_AUTH_MAX) || 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: 'Terlalu banyak percobaan autentikasi dari alamat IP ini. Silakan tunggu 15 menit sebelum mencoba lagi.',
    code: 'AUTH_RATE_LIMITED',
  },
});

/**
 * 3. Citizen Report Submission Limiter (POST /api/reports)
 * Strict limit (default 8 submissions / 15 min per IP) applied BEFORE Multer disk upload
 * so automated bots cannot flood disk storage or the YOLO/AI Worker inference queue.
 */
export const reportSubmissionLimiter = rateLimit({
  windowMs: FIFTEEN_MINUTES_MS,
  max: Number(process.env.RATE_LIMIT_REPORT_SUBMIT_MAX) || 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message:
      'Batas pengiriman laporan tercapai (maksimal 8 laporan per 15 menit per IP). Silakan tunggu beberapa saat sebelum mengirim laporan baru.',
    code: 'REPORT_SUBMIT_RATE_LIMITED',
  },
});

/**
 * 4. Admin / Officer Mutation Limiter
 * Moderate limit (default 120 write/delete actions / 15 min per IP) for sensitive
 * administrative mutations (delete report, verify/reject, incident override/merge/split).
 */
export const adminMutationLimiter = rateLimit({
  windowMs: FIFTEEN_MINUTES_MS,
  max: Number(process.env.RATE_LIMIT_ADMIN_MUTATION_MAX) || 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: 'Terlalu banyak aksi perubahan data dalam waktu singkat. Silakan tunggu beberapa saat.',
    code: 'ADMIN_MUTATION_RATE_LIMITED',
  },
});
