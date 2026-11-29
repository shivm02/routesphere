import { createApp } from './app';
import { env } from './config/env';
import { pool } from './config/db';
import { logger } from './config/logger';

const server = createApp().listen(env.port, () => logger.info({ port: env.port }, 'RouteSphere Core API listening'));
async function shutdown(signal: string) {
  logger.info({ signal }, 'Graceful shutdown');
  server.close(async () => { await pool.end(); process.exit(0); });
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
