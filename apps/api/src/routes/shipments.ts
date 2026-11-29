import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../config/db';
import { canTransition, ShipmentStatus } from '../domain/stateMachine';
import { sanitizeLocationForCustomer } from '../domain/security';
import { requireAuth, requireRoles } from '../middleware/auth';
import { idempotencyGuard } from '../middleware/idempotency';
import { generateShippingLabel, geocodeAddress } from '../services/integrations';
import { enqueueNotificationJob } from '../services/queue';

export const shipmentsRouter = Router();

const createShipmentSchema = z.object({
  customerId: z.string().uuid().optional(),
  originWarehouseId: z.string().uuid(),
  recipientName: z.string().min(2).max(150),
  recipientPhone: z.string().min(5).max(32),
  destinationAddress: z.string().min(5),
  destinationCity: z.string().min(2).max(100),
  destinationLat: z.number().min(-90).max(90).optional(),
  destinationLng: z.number().min(-180).max(180).optional(),
  weightKg: z.number().positive(),
  volumeM3: z.number().positive(),
  priority: z.enum(['STANDARD', 'EXPRESS', 'CRITICAL']).default('STANDARD'),
  deliveryWindowStart: z.string().datetime(),
  deliveryWindowEnd: z.string().datetime(),
});

shipmentsRouter.get('/track/:trackingNumber', async (req, res, next) => {
  try {
    const sRes = await pool.query(
      'SELECT s.id, s.tracking_number, s.recipient_name, s.destination_city, s.status, s.priority, s.delivery_window_start, s.delivery_window_end, s.estimated_delivery_at, s.actual_delivery_at, p.latitude, p.longitude, p.recorded_at FROM shipments s LEFT JOIN vehicle_latest_positions p ON p.vehicle_id = s.assigned_vehicle_id WHERE UPPER(s.tracking_number) = UPPER($1)',
      [req.params.trackingNumber]
    );
    if (sRes.rows.length === 0) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Shipment not found' } });
    const row = sRes.rows[0];
    const [histRes, podRes] = await Promise.all([
      pool.query('SELECT from_status, to_status, reason, created_at FROM shipment_status_history WHERE shipment_id = $1 ORDER BY created_at ASC', [row.id]),
      pool.query('SELECT recipient_signed_name, signature_code, delivery_notes, captured_at FROM proof_of_delivery WHERE shipment_id = $1', [row.id]),
    ]);
    return res.json({
      tracking_number: row.tracking_number, recipient_name: row.recipient_name, destination_city: row.destination_city,
      status: row.status, priority: row.priority, estimated_delivery_at: row.estimated_delivery_at, actual_delivery_at: row.actual_delivery_at,
      location: row.latitude != null ? sanitizeLocationForCustomer({ latitude: row.latitude, longitude: row.longitude, recorded_at: row.recorded_at }) : null,
      milestones: histRes.rows, proof_of_delivery: podRes.rows[0] || null,
    });
  } catch (err) { return next(err); }
});

shipmentsRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 25)));
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (req.user!.role === 'CUSTOMER') { params.push(req.user!.sub); conditions.push(`s.customer_id = $${params.length}`); }
    else if (req.user!.role === 'DRIVER') { params.push(req.user!.driverId); conditions.push(`s.assigned_driver_id = $${params.length}`); }
    if (req.query.status) { params.push(String(req.query.status)); conditions.push(`s.status = $${params.length}`); }
    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    params.push(limit, (page - 1) * limit);
    const rowsRes = await pool.query(
      `SELECT s.*, w.code AS warehouse_code, v.plate_number, u.full_name AS driver_name, p.latitude AS current_lat, p.longitude AS current_lng
       FROM shipments s JOIN warehouses w ON w.id = s.origin_warehouse_id
       LEFT JOIN vehicles v ON v.id = s.assigned_vehicle_id LEFT JOIN drivers d ON d.id = s.assigned_driver_id
       LEFT JOIN users u ON u.id = d.user_id LEFT JOIN vehicle_latest_positions p ON p.vehicle_id = s.assigned_vehicle_id
       ${whereClause} ORDER BY s.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );
    const data = rowsRes.rows.map((r) => req.user!.role === 'CUSTOMER' ? { ...r, driver_name: undefined, plate_number: undefined, current_lat: r.current_lat != null ? Math.round(r.current_lat * 100) / 100 : null, current_lng: r.current_lng != null ? Math.round(r.current_lng * 100) / 100 : null } : r);
    return res.json({ data, pagination: { page, limit, count: data.length } });
  } catch (err) { return next(err); }
});

shipmentsRouter.post('/', requireAuth, requireRoles('FLEET_ADMIN', 'DISPATCHER', 'WAREHOUSE_OPERATOR', 'CUSTOMER'), idempotencyGuard, async (req, res, next) => {
  try {
    const parsed = createShipmentSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', details: parsed.error.flatten() } });
    const d = parsed.data;
    if (new Date(d.deliveryWindowEnd) <= new Date(d.deliveryWindowStart)) return res.status(400).json({ error: { code: 'INVALID_WINDOW', message: 'End must be after start' } });
    const geo = d.destinationLat != null && d.destinationLng != null ? { latitude: d.destinationLat, longitude: d.destinationLng } : await geocodeAddress(d.destinationAddress, d.destinationCity);
    const trackingNumber = `RS-2026-${Math.floor(1000 + Math.random() * 9000)}`;
    const label = await generateShippingLabel({ trackingNumber, recipientName: d.recipientName, destinationCity: d.destinationCity, weightKg: d.weightKg });
    const customerId = req.user!.role === 'CUSTOMER' ? req.user!.sub : d.customerId || req.user!.sub;
    const created = await withTransaction(async (client) => {
      const ins = await client.query(
        `INSERT INTO shipments (tracking_number, customer_id, origin_warehouse_id, recipient_name, recipient_phone, destination_address, destination_city, destination_lat, destination_lng, weight_kg, volume_m3, priority, status, delivery_window_start, delivery_window_end, label_code)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'CREATED',$13,$14,$15) RETURNING *`,
        [trackingNumber, customerId, d.originWarehouseId, d.recipientName, d.recipientPhone, d.destinationAddress, d.destinationCity, geo.latitude, geo.longitude, d.weightKg, d.volumeM3, d.priority, d.deliveryWindowStart, d.deliveryWindowEnd, label.labelCode]
      );
      await client.query("INSERT INTO shipment_status_history (shipment_id, from_status, to_status, changed_by, reason) VALUES ($1,NULL,'CREATED',$2,'Shipment order created')", [ins.rows[0].id, req.user!.sub]);
      return ins.rows[0];
    });
    return res.status(201).json({ shipment: created, label });
  } catch (err) { return next(err); }
});

const statusSchema = z.object({
  status: z.enum(['SCHEDULED', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELAYED', 'EXCEPTION', 'CANCELLED']),
  reason: z.string().min(2).max(500).optional(),
});

shipmentsRouter.patch('/:id/status', requireAuth, requireRoles('FLEET_ADMIN', 'DISPATCHER', 'WAREHOUSE_OPERATOR', 'DRIVER'), async (req, res, next) => {
  try {
    const parsed = statusSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', details: parsed.error.flatten() } });
    const target = parsed.data.status as ShipmentStatus;
    const updated = await withTransaction(async (client) => {
      const curRes = await client.query('SELECT * FROM shipments WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (curRes.rows.length === 0) return { error: 404 as const, message: 'Shipment not found' };
      const s = curRes.rows[0];
      if (req.user!.role === 'DRIVER' && s.assigned_driver_id !== req.user!.driverId) return { error: 403 as const, message: 'Not assigned to you' };
      if (!canTransition(s.status as ShipmentStatus, target)) return { error: 409 as const, message: `Invalid transition ${s.status} -> ${target}` };
      const upd = await client.query("UPDATE shipments SET status=$1, actual_delivery_at=CASE WHEN $1='DELIVERED' THEN NOW() ELSE actual_delivery_at END, version=version+1, updated_at=NOW() WHERE id=$2 RETURNING *", [target, req.params.id]);
      await client.query('INSERT INTO shipment_status_history (shipment_id, from_status, to_status, changed_by, reason) VALUES ($1,$2,$3,$4,$5)', [req.params.id, s.status, target, req.user!.sub, parsed.data.reason || 'Status updated']);
      return { shipment: upd.rows[0] };
    });
    if ('error' in updated) return res.status(updated.error ?? 400).json({ error: { code: 'STATE_ERROR', message: updated.message } });
    if (['DELAYED', 'DELIVERED', 'EXCEPTION'].includes(target)) {
      await enqueueNotificationJob({ shipmentId: updated.shipment.id, recipient: 'customer1@acme-supply.io', subject: `RouteSphere Update: ${updated.shipment.tracking_number} -> ${target}`, body: `Shipment ${updated.shipment.tracking_number} is now ${target}.` });
    }
    return res.json({ shipment: updated.shipment });
  } catch (err) { return next(err); }
});

const podSchema = z.object({
  recipientSignedName: z.string().min(2).max(150),
  signatureCode: z.string().min(4).max(128),
  photoUrl: z.string().url().optional(),
  deliveryNotes: z.string().max(500).optional(),
  deliveredLat: z.number().min(-90).max(90).optional(),
  deliveredLng: z.number().min(-180).max(180).optional(),
});

shipmentsRouter.post('/:id/pod', requireAuth, requireRoles('DRIVER', 'FLEET_ADMIN', 'DISPATCHER'), idempotencyGuard, async (req, res, next) => {
  try {
    const parsed = podSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', details: parsed.error.flatten() } });
    const d = parsed.data;
    const result = await withTransaction(async (client) => {
      const sRes = await client.query('SELECT * FROM shipments WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (sRes.rows.length === 0) return { error: 404 as const, message: 'Shipment not found' };
      const s = sRes.rows[0];
      if (req.user!.role === 'DRIVER' && s.assigned_driver_id !== req.user!.driverId) return { error: 403 as const, message: 'Cannot submit POD for another driver' };
      const driverId = s.assigned_driver_id || req.user!.driverId;
      if (!driverId) return { error: 400 as const, message: 'No assigned driver' };
      const podRes = await client.query(
        'INSERT INTO proof_of_delivery (shipment_id, driver_id, recipient_signed_name, signature_code, photo_url, delivery_notes, delivered_lat, delivered_lng) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (shipment_id) DO UPDATE SET recipient_signed_name=EXCLUDED.recipient_signed_name, signature_code=EXCLUDED.signature_code, captured_at=NOW() RETURNING *',
        [s.id, driverId, d.recipientSignedName, d.signatureCode, d.photoUrl || null, d.deliveryNotes || null, d.deliveredLat || null, d.deliveredLng || null]
      );
      if (s.status !== 'DELIVERED') {
        await client.query("UPDATE shipments SET status='DELIVERED', actual_delivery_at=NOW(), version=version+1, updated_at=NOW() WHERE id=$1", [s.id]);
        await client.query("INSERT INTO shipment_status_history (shipment_id, from_status, to_status, changed_by, reason) VALUES ($1,$2,'DELIVERED',$3,'Proof of Delivery captured')", [s.id, s.status, req.user!.sub]);
      }
      return { pod: podRes.rows[0] };
    });
    if ('error' in result) return res.status(result.error ?? 400).json({ error: { code: 'POD_ERROR', message: result.message } });
    return res.status(201).json(result);
  } catch (err) { return next(err); }
});
