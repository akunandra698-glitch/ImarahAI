import express from 'express';
import { getIncidents, getIncidentById, updateIncident, mergeIncidents, splitIncident } from '../controllers/incidentController';
import { authenticate, authorize } from '../middlewares/authMiddleware';
import { adminMutationLimiter } from '../middlewares/rateLimiters';

const router = express.Router();

// Require all incident routes to be authenticated at least
router.use(authenticate);

router.get('/', authorize(['ADMIN', 'GOV_AGENCY']), getIncidents);
router.get('/:id', authorize(['ADMIN', 'GOV_AGENCY']), getIncidentById);

router.patch('/:id', authorize(['ADMIN', 'GOV_AGENCY']), adminMutationLimiter, updateIncident);
router.post('/:id/merge', authorize(['ADMIN', 'GOV_AGENCY']), adminMutationLimiter, mergeIncidents);
router.post('/:id/split', authorize(['ADMIN', 'GOV_AGENCY']), adminMutationLimiter, splitIncident);

export default router;
