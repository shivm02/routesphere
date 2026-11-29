import pino from 'pino';
import { env } from './env';
export const logger = pino({
  level: env.logLevel,
  redact: ['req.headers.authorization', 'password', 'password_hash', 'refreshToken'],
  base: { service: 'routesphere-api' },
});
