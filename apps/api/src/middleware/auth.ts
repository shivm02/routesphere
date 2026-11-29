import { NextFunction, Request, Response } from 'express';
import { AuthUser, UserRole, verifyAccessToken } from '../domain/security';
declare global { namespace Express { interface Request { user?: AuthUser; } } }

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Missing Bearer token', requestId: req.requestId } });
  }
  try {
    req.user = verifyAccessToken(header.slice(7));
    return next();
  } catch {
    return res.status(401).json({ error: { code: 'TOKEN_INVALID', message: 'Expired or invalid token', requestId: req.requestId } });
  }
}

export function requireRoles(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Auth required' } });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: `Role ${req.user.role} not permitted` } });
    }
    return next();
  };
}
