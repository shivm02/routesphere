import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { pool } from './config/db';
import { logger } from './config/logger';
import { requestContext } from './middleware/requestContext';
import { authRouter } from './routes/auth';
import { shipmentsRouter } from './routes/shipments';
import { dispatchRouter } from './routes/dispatch';
import { fleetRouter } from './routes/fleet';
import { webhooksRouter } from './routes/webhooks';

export function createApp() {
  const app = express();
  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '2mb' }));
  app.use(requestContext);

  app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'routesphere-api', timestamp: new Date().toISOString() }));
  app.get('/ready', async (_req, res) => {
    try { await pool.query('SELECT 1'); return res.json({ status: 'ready', database: 'connected' }); }
    catch { return res.status(503).json({ status: 'degraded', database: 'disconnected' }); }
  });
  app.get('/metrics', (_req, res) => res.json({ service: 'routesphere-api', uptimeSec: Math.floor(process.uptime()), memoryRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)) }));

  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/shipments', shipmentsRouter);
  app.use('/api/v1/dispatch', dispatchRouter);
  app.use('/api/v1', fleetRouter);
  app.use('/api/v1/webhooks', webhooksRouter);

  app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
    logger.error({ err, requestId: req.requestId, path: req.originalUrl }, 'Unhandled API error');
    res.status(500).json({ error: { code: 'INTERNAL_SERVER_ERROR', message: 'An unexpected error occurred', requestId: req.requestId } });
  });
  return app;
}
