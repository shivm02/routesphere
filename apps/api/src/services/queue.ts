import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../config/env';
import { logger } from '../config/logger';

let connection: IORedis | null = null;
let dispatchQueue: Queue | null = null;

export function getRedisConnection(): IORedis {
  if (!connection) {
    connection = new IORedis(env.redisUrl, { maxRetriesPerRequest: null, enableReadyCheck: false });
    connection.on('error', (err) => logger.warn({ err }, 'Redis warning'));
  }
  return connection;
}

export function getDispatchQueue(): Queue {
  if (!dispatchQueue) {
    dispatchQueue = new Queue('routesphere-dispatch', {
      connection: getRedisConnection(),
      defaultJobOptions: { attempts: 3, backoff: { type: 'exponential', delay: 2000 }, removeOnComplete: 200, removeOnFail: 200 },
    });
  }
  return dispatchQueue;
}

export async function enqueueNotificationJob(payload: { shipmentId?: string; recipient: string; subject: string; body: string }) {
  try { await getDispatchQueue().add('send-notification', payload); } catch (err) { logger.warn({ err }, 'Queue enqueue skipped'); }
}
