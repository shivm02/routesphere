import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../config/db';
import { env } from '../config/env';
import { requireAuth, requireRoles } from '../middleware/auth';
import { idempotencyGuard } from '../middleware/idempotency';

export const dispatchRouter = Router();
const assignSchema = z.object({ shipmentId: z.string().uuid(), driverId: z.string().uuid(), vehicleId: z.string().uuid() });

dispatchRouter.post('/assign', requireAuth, requireRoles('FLEET_ADMIN', 'DISPATCHER'), idempotencyGuard, async (req, res, next) => {
  try {
    const parsed = assignSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', details: parsed.error.flatten() } });
    const { shipmentId, driverId, vehicleId } = parsed.data;
    const outcome = await withTransaction(async (client) => {
      const sRes = await client.query('SELECT * FROM shipments WHERE id = $1 FOR UPDATE', [shipmentId]);
      if (sRes.rows.length === 0) return { error: 404 as const, message: 'Shipment not found' };
      const s = sRes.rows[0];
      if (!['CREATED', 'SCHEDULED', 'EXCEPTION'].includes(s.status)) return { error: 409 as const, message: `Shipment in ${s.status} cannot be newly assigned` };
      const vRes = await client.query('SELECT * FROM vehicles WHERE id = $1 FOR UPDATE', [vehicleId]);
      if (vRes.rows.length === 0) return { error: 404 as const, message: 'Vehicle not found' };
      if (['MAINTENANCE', 'OUT_OF_SERVICE'].includes(vRes.rows[0].status)) return { error: 409 as const, message: 'Vehicle unavailable' };
      if (Number(s.weight_kg) > Number(vRes.rows[0].capacity_kg)) return { error: 400 as const, message: 'Exceeds vehicle max capacity' };
      const dRes = await client.query('SELECT * FROM drivers WHERE id = $1 FOR UPDATE', [driverId]);
      if (dRes.rows.length === 0 || dRes.rows[0].status === 'SUSPENDED') return { error: 409 as const, message: 'Driver unavailable' };
      const upd = await client.query("UPDATE shipments SET assigned_driver_id=$1, assigned_vehicle_id=$2, status='ASSIGNED', version=version+1, updated_at=NOW() WHERE id=$3 RETURNING *", [driverId, vehicleId, shipmentId]);
      await client.query("INSERT INTO shipment_status_history (shipment_id, from_status, to_status, changed_by, reason) VALUES ($1,$2,'ASSIGNED',$3,$4)", [shipmentId, s.status, req.user!.sub, `Assigned to ${vRes.rows[0].plate_number}`]);
      await client.query("UPDATE vehicles SET status='ASSIGNED', updated_at=NOW() WHERE id=$1 AND status='AVAILABLE'", [vehicleId]);
      return { shipment: upd.rows[0] };
    });
    if ('error' in outcome) return res.status(outcome.error ?? 400).json({ error: { code: 'DISPATCH_CONFLICT', message: outcome.message } });
    return res.json(outcome);
  } catch (err) { return next(err); }
});

const optimizeSchema = z.object({ warehouseId: z.string().uuid(), vehicleId: z.string().uuid(), driverId: z.string().uuid().optional(), shipmentIds: z.array(z.string().uuid()).min(1) });

dispatchRouter.post('/optimize', requireAuth, requireRoles('FLEET_ADMIN', 'DISPATCHER'), async (req, res, next) => {
  try {
    const parsed = optimizeSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', details: parsed.error.flatten() } });
    const { warehouseId, vehicleId, driverId, shipmentIds } = parsed.data;
    const [whRes, vehRes, shpRes] = await Promise.all([
      pool.query('SELECT * FROM warehouses WHERE id = $1', [warehouseId]),
      pool.query('SELECT * FROM vehicles WHERE id = $1', [vehicleId]),
      pool.query('SELECT * FROM shipments WHERE id = ANY($1::uuid[])', [shipmentIds]),
    ]);
    if (!whRes.rows[0] || !vehRes.rows[0] || shpRes.rows.length === 0) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Resources not found' } });
    const wh = whRes.rows[0], veh = vehRes.rows[0];
    const trackingResp = await fetch(`${env.trackingServiceUrl}/api/v1/routes/optimize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Request-Id': req.requestId },
      body: JSON.stringify({
        depot: { warehouse_id: wh.id, latitude: wh.latitude, longitude: wh.longitude },
        vehicle: { vehicle_id: veh.id, max_weight_kg: Number(veh.capacity_kg), max_volume_m3: Number(veh.capacity_volume_m3), average_speed_kmh: 48 },
        departure_time: new Date().toISOString(),
        stops: shpRes.rows.map((s) => ({ shipment_id: s.id, tracking_number: s.tracking_number, latitude: s.destination_lat, longitude: s.destination_lng, weight_kg: Number(s.weight_kg), volume_m3: Number(s.volume_m3), service_minutes: 10, window_start: new Date(s.delivery_window_start).toISOString(), window_end: new Date(s.delivery_window_end).toISOString(), priority: s.priority })),
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!trackingResp.ok) return res.status(502).json({ error: { code: 'ROUTE_ENGINE_ERROR', message: await trackingResp.text() } });
    const optimization = await trackingResp.json();
    const routeCode = `RT-2026-${Math.floor(100 + Math.random() * 900)}`;
    const savedRoute = await withTransaction(async (client) => {
      const rp = await client.query(
        "INSERT INTO route_plans (route_code, vehicle_id, driver_id, origin_warehouse_id, status, total_distance_km, estimated_duration_min, total_weight_kg, algorithm_used, created_by) VALUES ($1,$2,$3,$4,'PLANNED',$5,$6,$7,$8,$9) RETURNING *",
        [routeCode, vehicleId, driverId || null, warehouseId, optimization.total_distance_km, optimization.estimated_duration_min, optimization.total_weight_kg, optimization.algorithm, req.user!.sub]
      );
      for (const stop of optimization.planned_stops || []) {
        await client.query("INSERT INTO shipment_stops (route_plan_id, shipment_id, sequence_order, stop_type, planned_arrival_at) VALUES ($1,$2,$3,'DELIVERY',$4)", [rp.rows[0].id, stop.shipment_id, stop.sequence_order, stop.estimated_arrival]);
        await client.query('UPDATE shipments SET route_plan_id=$1, estimated_delivery_at=$2, updated_at=NOW() WHERE id=$3', [rp.rows[0].id, stop.estimated_arrival, stop.shipment_id]);
      }
      return rp.rows[0];
    });
    return res.status(201).json({ routePlan: savedRoute, optimization });
  } catch (err) { return next(err); }
});

dispatchRouter.get('/failed-jobs', requireAuth, requireRoles('FLEET_ADMIN', 'DISPATCHER'), async (_req, res, next) => {
  try { return res.json({ data: (await pool.query('SELECT * FROM failed_jobs ORDER BY created_at DESC LIMIT 50')).rows }); } catch (err) { return next(err); }
});

dispatchRouter.post('/failed-jobs/:id/retry', requireAuth, requireRoles('FLEET_ADMIN', 'DISPATCHER'), async (req, res, next) => {
  try {
    const r = await pool.query("UPDATE failed_jobs SET status='REQUEUED', attempts=attempts+1 WHERE id=$1 RETURNING *", [req.params.id]);
    if (r.rows.length === 0) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Job not found' } });
    return res.json({ job: r.rows[0] });
  } catch (err) { return next(err); }
});
