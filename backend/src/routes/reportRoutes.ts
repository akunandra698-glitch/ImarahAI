import { Router } from 'express';
import multer from 'multer';
import { createReport, getReportStatus, getAllReports, getReportById, updateReportStatus, deleteReport, deleteAllReports, getPendingAIReports, submitAIResult, createAutonomousReport, verifyReport, rejectReport, requestEvidence, getVerificationQueue, getEvidenceIntegrity } from '../controllers/reportController';
import { getPrioritizedReports, getHandlingTickets, updateReportHandling, uploadHandlingAfterImageHandler } from '../controllers/handlingController';
import { authenticate, authorize } from '../middlewares/authMiddleware';
import { reportSubmissionLimiter, adminMutationLimiter } from '../middlewares/rateLimiters';
import path from 'path';
import fs from 'fs';

const router = Router();

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = './uploads';
    if (!fs.existsSync(dir)) fs.mkdirSync(dir);
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const extMap: Record<string, string> = {
      'image/jpeg': '.jpg',
      'image/png': '.png',
      'image/webp': '.webp',
      'video/mp4': '.mp4'
    };
    const safeExt = extMap[file.mimetype] || '.bin';
    cb(null, Date.now() + '-' + Math.round(Math.random() * 1E9) + safeExt);
  }
});

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5MB limit for images
const MAX_VIDEO_SIZE_BYTES = 10 * 1024 * 1024; // 10MB limit for MP4 videos

const upload = multer({ 
  storage,
  limits: { fileSize: MAX_VIDEO_SIZE_BYTES }, // 10MB ceiling (images further restricted to 5MB below)
  fileFilter: (req, file, cb) => {
    const allowedMimeTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'video/mp4'];
    if (allowedMimeTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Format file tidak didukung. Hanya format JPG, PNG, WEBP (maks. 5 MB) atau MP4 (maks. 10 MB) yang diperbolehkan.'));
    }
  }
});

// Error handling & per-type size validation middleware for multer
import { Request, Response, NextFunction } from 'express';
const cleanupUploadedFiles = (files?: Express.Multer.File[]) => {
  if (!Array.isArray(files)) return;
  for (const f of files) {
    if (f?.path && fs.existsSync(f.path)) {
      try {
        fs.unlinkSync(f.path);
      } catch (unlinkErr) {
        console.warn(`[uploadMiddleware] Failed to remove temp file ${f.path}:`, unlinkErr);
      }
    }
  }
};

const uploadMiddleware = (req: Request, res: Response, next: NextFunction) => {
  const uploadHandler = upload.array('evidence', 3);
  uploadHandler(req, res, (err: any) => {
    const uploadedFiles = (req.files as Express.Multer.File[]) || [];
    if (err) {
      cleanupUploadedFiles(uploadedFiles);
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          message: 'Ukuran file bukti melebihi batas maksimal (Foto maks. 5 MB, Video MP4 maks. 10 MB).',
          code: 'FILE_TOO_LARGE',
        });
      }
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
        return res.status(400).json({
          message: 'Maksimal 3 file bukti yang dapat diunggah dalam satu laporan.',
          code: 'TOO_MANY_FILES',
        });
      }
      return res.status(400).json({
        message: err.message || 'Gagal memproses unggahan file bukti.',
        code: 'UPLOAD_ERROR',
      });
    }

    // Validate image files specifically against the 5 MB limit
    const oversizedImage = uploadedFiles.find(
      (f) => f.mimetype.startsWith('image/') && f.size > MAX_IMAGE_SIZE_BYTES
    );
    if (oversizedImage) {
      cleanupUploadedFiles(uploadedFiles);
      return res.status(413).json({
        message: 'Ukuran file foto maksimal 5 MB.',
        code: 'IMAGE_TOO_LARGE',
      });
    }

    next();
  });
};

// Public endpoints (reportSubmissionLimiter runs BEFORE uploadMiddleware to block spam bots before disk I/O)
router.post('/', reportSubmissionLimiter, uploadMiddleware, createReport);
router.get('/tracking/:trackingCode', getReportStatus);

import { requireInternalKey } from '../middlewares/internalAuthMiddleware';

// Internal AI Worker endpoints (Protected by x-internal-key)
router.get('/internal/pending-ai', requireInternalKey, getPendingAIReports);
router.post('/internal/:id/ai-result', requireInternalKey, submitAIResult);
router.post('/internal/cctv', requireInternalKey, createAutonomousReport);

const afterImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_SIZE_BYTES, files: 1 },
  fileFilter: (req, file, cb) => {
    const allowedImageTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (allowedImageTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Format foto bukti perbaikan tidak didukung. Gunakan JPG, PNG, atau WEBP (maks. 5 MB).'));
    }
  },
});

const afterImageUploadMiddleware = (req: Request, res: Response, next: NextFunction) => {
  const handler = afterImageUpload.any();
  handler(req, res, (err: any) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          message: 'Ukuran file foto bukti perbaikan maksimal 5 MB.',
          code: 'IMAGE_TOO_LARGE',
        });
      }
      return res.status(400).json({
        message: err.message || 'Gagal memproses unggahan foto bukti perbaikan.',
        code: 'UPLOAD_ERROR',
      });
    }
    next();
  });
};

// Protected endpoints (Government/Admin)
router.get('/all', authenticate, authorize(['ADMIN', 'GOV_AGENCY']), getAllReports);
router.get('/priorities', authenticate, authorize(['ADMIN', 'GOV_AGENCY']), getPrioritizedReports);
router.get('/handling', authenticate, authorize(['ADMIN', 'GOV_AGENCY']), getHandlingTickets);
router.get('/verification/queue', authenticate, authorize(['ADMIN', 'GOV_AGENCY']), getVerificationQueue);
router.get('/evidence/:id/integrity', authenticate, authorize(['ADMIN', 'GOV_AGENCY']), getEvidenceIntegrity);
router.get('/:id', authenticate, authorize(['ADMIN', 'GOV_AGENCY']), getReportById);
router.put('/:id/status', authenticate, authorize(['ADMIN', 'GOV_AGENCY']), adminMutationLimiter, updateReportStatus);
router.patch('/:id/handling', authenticate, authorize(['ADMIN', 'GOV_AGENCY']), adminMutationLimiter, updateReportHandling);
router.post(
  '/:id/handling/after-image',
  authenticate,
  authorize(['ADMIN', 'GOV_AGENCY']),
  adminMutationLimiter,
  afterImageUploadMiddleware,
  uploadHandlingAfterImageHandler
);
router.delete('/all', authenticate, authorize(['ADMIN']), adminMutationLimiter, deleteAllReports);
router.delete('/:id', authenticate, authorize(['ADMIN', 'GOV_AGENCY']), adminMutationLimiter, deleteReport);

// Verification Endpoints
router.post('/:id/verify', authenticate, authorize(['ADMIN', 'GOV_AGENCY']), adminMutationLimiter, verifyReport);
router.post('/:id/reject', authenticate, authorize(['ADMIN', 'GOV_AGENCY']), adminMutationLimiter, rejectReport);
router.post('/:id/request-evidence', authenticate, authorize(['ADMIN', 'GOV_AGENCY']), adminMutationLimiter, requestEvidence);

export default router;
