import { NextFunction, Request, Response } from 'express';
import { pool } from '../config/db';
import { logger } from '../config/logger';

export async function idempotencyGuard(req: Request, res: Response, next: NextFunction) {
  const key = req.headers['idempotency-key'] as string | undefined;
  if (!key || !['POST', 'PUT', 'PATCH'].includes(req.method)) return next();

  try {
    const existing = await pool.query('SELECT status_code, response_body FROM idempotency_keys WHERE key = $1 AND expires_at > NOW()', [key]);
    if (existing.rows.length > 0) {
      res.setHeader('X-Idempotency-Replayed', 'true');
      return res.status(existing.rows[0].status_code).json(existing.rows[0].response_body);
    }
  } catch (err) {
    logger.warn({ err, key }, 'Idempotency lookup skipped');
    return next();
  }

  const originalJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    if (res.statusCode >= 200 && res.statusCode < 500) {
      pool.query(
        'INSERT INTO idempotency_keys (key, method, path, status_code, response_body) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (key) DO NOTHING',
        [key, req.method, req.originalUrl, res.statusCode, JSON.stringify(body)]
      ).catch(() => undefined);
    }
    return originalJson(body);
  }) as Response['json'];
  return next();
}
