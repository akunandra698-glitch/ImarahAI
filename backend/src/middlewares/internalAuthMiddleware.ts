import { Request, Response, NextFunction } from 'express';

export const requireInternalKey = (req: Request, res: Response, next: NextFunction) => {
  const internalKey = req.headers['x-internal-key'];
  const expectedKey = process.env.INTERNAL_API_KEY;

  if (!expectedKey) {
    console.error('[AUTH] INTERNAL_API_KEY is not configured in the environment.');
    return res.status(500).json({ message: 'Internal server error: Missing configuration.' });
  }

  if (!internalKey || internalKey !== expectedKey) {
    return res.status(403).json({ message: 'Forbidden: Invalid internal API key.' });
  }

  next();
};
