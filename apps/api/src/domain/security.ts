import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';

export type UserRole = 'FLEET_ADMIN' | 'DISPATCHER' | 'WAREHOUSE_OPERATOR' | 'DRIVER' | 'CUSTOMER';

export interface AuthUser {
  sub: string;
  email: string;
  fullName: string;
  role: UserRole;
  driverId?: string | null;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 });
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function signAccessToken(user: AuthUser): string {
  return jwt.sign(user, env.jwtAccessSecret, { expiresIn: '15m' });
}

export function signRefreshToken(userId: string): string {
  return jwt.sign({ sub: userId, jti: crypto.randomUUID() }, env.jwtRefreshSecret, { expiresIn: '7d' });
}

export function verifyAccessToken(token: string): AuthUser {
  return jwt.verify(token, env.jwtAccessSecret) as AuthUser;
}

export function verifyRefreshToken(token: string): { sub: string; jti: string } {
  return jwt.verify(token, env.jwtRefreshSecret) as { sub: string; jti: string };
}

export function sanitizeLocationForCustomer(pos: { latitude: number; longitude: number; recorded_at: string }) {
  return {
    approximate_latitude: Math.round(pos.latitude * 100) / 100,
    approximate_longitude: Math.round(pos.longitude * 100) / 100,
    last_updated_at: pos.recorded_at,
    privacy_notice: 'Coordinates generalized to ~1km corridor radius for driver privacy.',
  };
}

export function verifyWebhookSignature(rawBody: string, signatureHeader: string | undefined): boolean {
  if (!signatureHeader) return false;
  const expected = crypto.createHmac('sha256', env.webhookHmacSecret).update(rawBody).digest('hex');
  const provided = signatureHeader.replace(/^sha256=/, '');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
