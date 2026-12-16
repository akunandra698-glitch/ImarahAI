import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import helmet from 'helmet';

dotenv.config();

import authRoutes from './routes/authRoutes';
import reportRoutes from './routes/reportRoutes';
import incidentRoutes from './routes/incidentRoutes';
import categoryRoutes from './routes/categoryRoutes';
import notificationRoutes from './routes/notificationRoutes';
import { globalApiLimiter } from './middlewares/rateLimiters';

const app = express();
const PORT = process.env.PORT || 3000;
const isProduction = process.env.NODE_ENV === 'production';

// Trust first reverse proxy hop (Nginx, Cloudflare, Render, Docker, etc.) so req.ip is accurate
app.set('trust proxy', 1);

app.use(helmet({ crossOriginResourcePolicy: false }));

// Build allowed CORS origins list from ALLOWED_ORIGINS / FRONTEND_URL environment variables
const envOrigins = [process.env.ALLOWED_ORIGINS, process.env.FRONTEND_URL]
  .filter(Boolean)
  .flatMap((raw) => (raw as string).split(','))
  .map((o) => o.trim())
  .filter(Boolean);

const defaultDevOrigins = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

const allowedOrigins = new Set<string>(
  isProduction ? envOrigins : [...defaultDevOrigins, ...envOrigins]
);

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow server-to-server / internal worker / curl requests with no browser Origin header
      if (!origin) {
        return callback(null, true);
      }
      if (allowedOrigins.has(origin)) {
        return callback(null, true);
      }
      // In non-production, also allow local network / trycloudflare dev tunnels if not explicitly restricted
      if (!isProduction && (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:') || origin.endsWith('.trycloudflare.com'))) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} tidak diizinkan oleh kebijakan CORS ImarahAI.`));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-internal-key'],
  })
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Global / Read API Rate Limiter (layered limiters are applied per route for auth, report submission, and admin mutations)
app.use('/api/', globalApiLimiter);

app.use('/uploads', express.static('uploads'));

app.use('/api/auth', authRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/incidents', incidentRoutes);
app.use('/api/report-categories', categoryRoutes);
app.use('/api/notifications', notificationRoutes);

// Health Check Endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'OK',
    message: 'ImarahAI Backend is running smoothly 🚀',
    timestamp: new Date().toISOString()
  });
});

// 404 Handler for unknown API routes
app.use('/api', (req, res) => {
  res.status(404).json({
    message: `Endpoint tidak ditemukan: ${req.method} ${req.originalUrl}`,
    code: 'NOT_FOUND',
  });
});

// Global Express Error Handler (prevents unhandled async/middleware errors from hanging requests)
app.use((err: any, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(`[ExpressError] ${req.method} ${req.originalUrl}:`, err);
  if (res.headersSent) {
    return;
  }
  const statusCode = typeof err?.status === 'number' ? err.status : typeof err?.statusCode === 'number' ? err.statusCode : 500;
  res.status(statusCode).json({
    message: err?.message || 'Terjadi kesalahan internal pada server.',
    code: err?.code || 'INTERNAL_SERVER_ERROR',
  });
});

app.listen(PORT, (err?: Error) => {
  if (err) {
    console.error(`[server]: Failed to start on port ${PORT}:`, err.message);
    process.exit(1);
  }
  console.log(`[server]: ImarahAI Server is running at http://localhost:${PORT}`);
});
