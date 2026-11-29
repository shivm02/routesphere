import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
declare global { namespace Express { interface Request { requestId: string; } } }
export function requestContext(req: Request, res: Response, next: NextFunction) {
  req.requestId = (req.headers['x-request-id'] as string) || `req_${crypto.randomUUID().slice(0, 12)}`;
  res.setHeader('X-Request-Id', req.requestId);
  next();
}
