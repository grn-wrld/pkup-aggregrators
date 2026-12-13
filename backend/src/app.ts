import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { ZodError } from 'zod';
import { config } from './config';
import { pool } from './db';
import { ApiError } from './errors';
import { paymentsRouter, razorpayWebhook } from './routes/payments';
import { publicRouter } from './routes/public';
import { staffRouter } from './routes/staff';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1); // behind the ALB
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigin }));

  // Liveness: no dependencies, so the ALB does not recycle tasks when the DB blips.
  app.get('/health', (_req, res) => void res.json({ ok: true }));
  app.get('/ready', async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  });

  app.post('/api/payments/razorpay/webhook', ...razorpayWebhook);

  app.use(express.json({ limit: '50kb' }));
  app.use('/api', rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: true, legacyHeaders: false }));
  app.use('/api/staff/login', rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: true, legacyHeaders: false }));
  app.use('/api/orders', rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: true, legacyHeaders: false }));

  app.use('/api/payments', paymentsRouter);
  app.use('/api/staff', staffRouter);
  app.use('/api', publicRouter);

  app.use((_req, res) => void res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } }));
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ApiError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    } else if (err instanceof ZodError) {
      res.status(400).json({ error: { code: 'VALIDATION', message: err.issues.map((i) => i.message).join('; ') } });
    } else {
      console.error(err);
      res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong' } });
    }
  });
  return app;
}
