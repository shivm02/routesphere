import { Worker } from 'bullmq';
import { pool } from '../config/db';
import { logger } from '../config/logger';
import { getRedisConnection } from '../services/queue';
import { sendEmailNotification } from '../services/integrations';

const worker = new Worker('routesphere-dispatch', async (job) => {
  if (job.name === 'send-notification') {
    const { recipient, subject, body, shipmentId } = job.data;
    await sendEmailNotification({ to: recipient, subject, text: body });
    await pool.query("INSERT INTO notifications (shipment_id, channel, recipient, subject, body, status, attempts, sent_at) VALUES ($1,'EMAIL',$2,$3,$4,'SENT',$5,NOW())", [shipmentId || null, recipient, subject, body, job.attemptsMade + 1]);
  }
}, { connection: getRedisConnection(), concurrency: 5 });

worker.on('failed', async (job, err) => {
  logger.error({ jobId: job?.id, err }, 'Worker job failed');
  if (job && job.attemptsMade >= (job.opts.attempts || 3)) {
    await pool.query("INSERT INTO failed_jobs (queue_name, job_name, payload, error_message, attempts) VALUES ('routesphere-dispatch',$1,$2,$3,$4)", [job.name, JSON.stringify(job.data), err.message, job.attemptsMade]);
  }
});

async function scanDelayedShipments() {
  try {
    const overdue = await pool.query("UPDATE shipments SET status='DELAYED', version=version+1, updated_at=NOW() WHERE status IN ('ASSIGNED','PICKED_UP','IN_TRANSIT','OUT_FOR_DELIVERY') AND delivery_window_end < NOW() RETURNING id, tracking_number");
    for (const row of overdue.rows) {
      await pool.query("INSERT INTO shipment_status_history (shipment_id, from_status, to_status, reason) VALUES ($1,'IN_TRANSIT','DELAYED','Automated SLA delay detector')", [row.id]);
    }
  } catch (err) { logger.error({ err }, 'Delayed scan error'); }
}
setInterval(scanDelayedShipments, 60_000);
logger.info('RouteSphere Dispatch Worker started');
