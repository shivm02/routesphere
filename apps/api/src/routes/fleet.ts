import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../config/db';
import { requireAuth, requireRoles } from '../middleware/auth';

export const fleetRouter = Router();

fleetRouter.get('/vehicles', requireAuth, async (_req, res, next) => {
  try {
    const r = await pool.query('SELECT v.*, w.code AS warehouse_code, p.latitude, p.longitude, p.speed_kmh, p.heading_deg, p.recorded_at AS last_gps_at, u.full_name AS driver_name, d.id AS driver_id FROM vehicles v LEFT JOIN warehouses w ON w.id = v.home_warehouse_id LEFT JOIN vehicle_latest_positions p ON p.vehicle_id = v.id LEFT JOIN drivers d ON d.assigned_vehicle_id = v.id LEFT JOIN users u ON u.id = d.user_id ORDER BY v.plate_number ASC');
    return res.json({ data: r.rows });
  } catch (err) { return next(err); }
});

fleetRouter.get('/drivers', requireAuth, requireRoles('FLEET_ADMIN', 'DISPATCHER', 'WAREHOUSE_OPERATOR'), async (_req, res, next) => {
  try {
    const r = await pool.query('SELECT d.*, u.full_name, u.email, u.phone, v.plate_number, v.model AS vehicle_model FROM drivers d JOIN users u ON u.id = d.user_id LEFT JOIN vehicles v ON v.id = d.assigned_vehicle_id ORDER BY u.full_name ASC');
    return res.json({ data: r.rows });
  } catch (err) { return next(err); }
});

fleetRouter.get('/warehouses', requireAuth, async (_req, res, next) => {
  try { return res.json({ data: (await pool.query('SELECT * FROM warehouses ORDER BY code ASC')).rows }); } catch (err) { return next(err); }
});

fleetRouter.get('/routes', requireAuth, async (_req, res, next) => {
  try {
    const r = await pool.query('SELECT rp.*, v.plate_number, u.full_name AS driver_name, w.code AS warehouse_code FROM route_plans rp LEFT JOIN vehicles v ON v.id = rp.vehicle_id LEFT JOIN drivers d ON d.id = rp.driver_id LEFT JOIN users u ON u.id = d.user_id JOIN warehouses w ON w.id = rp.origin_warehouse_id ORDER BY rp.created_at DESC');
    return res.json({ data: r.rows });
  } catch (err) { return next(err); }
});

fleetRouter.get('/maintenance', requireAuth, requireRoles('FLEET_ADMIN', 'DISPATCHER'), async (_req, res, next) => {
  try {
    const r = await pool.query('SELECT m.*, v.plate_number, v.model FROM maintenance_records m JOIN vehicles v ON v.id = m.vehicle_id ORDER BY m.scheduled_date DESC');
    return res.json({ data: r.rows });
  } catch (err) { return next(err); }
});

const maintSchema = z.object({ vehicleId: z.string().uuid(), maintenanceType: z.enum(['PREVENTIVE', 'TIRE_SERVICE', 'BRAKE_INSPECTION', 'ENGINE_REPAIR', 'TELEMATICS_CALIBRATION']), description: z.string().min(5).max(500), costUsd: z.number().min(0), scheduledDate: z.string() });

fleetRouter.post('/maintenance', requireAuth, requireRoles('FLEET_ADMIN'), async (req, res, next) => {
  try {
    const parsed = maintSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', details: parsed.error.flatten() } });
    const d = parsed.data;
    const r = await pool.query('INSERT INTO maintenance_records (vehicle_id, maintenance_type, description, cost_usd, scheduled_date, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [d.vehicleId, d.maintenanceType, d.description, d.costUsd, d.scheduledDate, req.user!.sub]);
    return res.status(201).json({ record: r.rows[0] });
  } catch (err) { return next(err); }
});

fleetRouter.get('/analytics/overview', requireAuth, async (_req, res, next) => {
  try {
    const [shipCounts, vehicleCounts, gpsCounts] = await Promise.all([
      pool.query("SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE status IN ('IN_TRANSIT','OUT_FOR_DELIVERY','PICKED_UP')) AS active, COUNT(*) FILTER (WHERE status='DELIVERED') AS delivered, COUNT(*) FILTER (WHERE status='DELAYED') AS delayed, COUNT(*) FILTER (WHERE status IN ('CREATED','SCHEDULED')) AS pending_dispatch FROM shipments"),
      pool.query("SELECT COUNT(*) AS total_vehicles, COUNT(*) FILTER (WHERE status='IN_TRANSIT') AS in_transit, COUNT(*) FILTER (WHERE status='AVAILABLE') AS available, COUNT(*) FILTER (WHERE status='MAINTENANCE') AS maintenance FROM vehicles"),
      pool.query('SELECT COUNT(*) AS total_gps_events, COUNT(*) FILTER (WHERE is_out_of_order = TRUE) AS out_of_order_events, COUNT(*) FILTER (WHERE anomaly_flag IS NOT NULL) AS quarantined_anomalies FROM gps_events'),
    ]);
    return res.json({ shipments: shipCounts.rows[0], fleet: vehicleCounts.rows[0], telemetry: gpsCounts.rows[0] });
  } catch (err) { return next(err); }
});
