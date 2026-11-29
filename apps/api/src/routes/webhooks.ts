import { Router } from 'express';
import { verifyWebhookSignature } from '../domain/security';
import { idempotencyGuard } from '../middleware/idempotency';
import { logger } from '../config/logger';

export const webhooksRouter = Router();
webhooksRouter.post('/carrier', idempotencyGuard, (req, res) => {
  const sig = req.headers['x-routesphere-signature'] as string | undefined;
  if (!verifyWebhookSignature(JSON.stringify(req.body || {}), sig)) {
    return res.status(401).json({ error: { code: 'INVALID_WEBHOOK_SIGNATURE', message: 'HMAC-SHA256 verification failed' } });
  }
  logger.info({ eventType: req.body?.eventType, requestId: req.requestId }, 'Verified carrier webhook');
  return res.status(202).json({ accepted: true, eventType: req.body?.eventType || 'unknown', receivedAt: new Date().toISOString() });
});
