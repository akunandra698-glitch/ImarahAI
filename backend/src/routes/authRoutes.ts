import { Router } from 'express';
import { register, login, me, getAllUsers } from '../controllers/authController';
import { authenticate, authorize } from '../middlewares/authMiddleware';
import { authLimiter } from '../middlewares/rateLimiters';

const router = Router();

router.post('/register', authLimiter, register);
router.post('/login', authLimiter, login);
router.get('/me', authenticate, me);
router.get('/users', authenticate, authorize(['ADMIN']), getAllUsers);

export default router;
