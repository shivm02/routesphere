from __future__ import annotations
import logging, os, time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from app.route_optimizer import RouteOptimizationRequest, RouteOptimizationResponse, haversine_km, optimize_route
from app.tracking_engine import (
    DEFAULT_CORRIDOR_SPEED_KMH, MAX_IMPLIED_SPEED_KMH, MIN_EFFECTIVE_SPEED_KMH,
    GpsEventIn, InMemoryTrackingStore, ensure_utc,
)

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO").upper())
logger = logging.getLogger("routesphere.tracking")
DATABASE_URL = os.getenv("DATABASE_URL")

app = FastAPI(title="RouteSphere Tracking & Route Optimization Service", version="1.0.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

memory_store = InMemoryTrackingStore()
metrics_counter: Dict[str, int] = {"gps_ingested": 0, "gps_duplicates": 0, "gps_out_of_order": 0, "gps_anomalies": 0, "routes_optimized": 0}

def _get_pg_conn():
    if not DATABASE_URL or os.getenv("TRACKING_TEST_MODE") == "1":
        return None
    try:
        import psycopg
        return psycopg.connect(DATABASE_URL)
    except Exception as exc:
        logger.warning("PostgreSQL unavailable, falling back to memory store: %s", exc)
        return None

@app.middleware("http")
async def request_id_middleware(request: Request, call_next):
    req_id = request.headers.get("X-Request-Id", f"trk-{int(time.time() * 1000)}")
    start = time.perf_counter()
    response = await call_next(request)
    response.headers["X-Request-Id"] = req_id
    response.headers["X-Response-Time-Ms"] = str(round((time.perf_counter() - start) * 1000, 2))
    return response

@app.get("/health")
def health() -> Dict[str, Any]:
    return {"status": "ok", "service": "routesphere-tracking", "timestamp": datetime.now(timezone.utc).isoformat()}

@app.get("/ready")
def ready() -> Dict[str, Any]:
    conn = _get_pg_conn()
    db_ok = conn is not None
    if conn is not None:
        conn.close()
    return {"status": "ready", "database_connected": db_ok}

@app.get("/metrics")
def metrics() -> Dict[str, Any]:
    return {"service": "routesphere-tracking", "counters": metrics_counter}

@app.post("/api/v1/routes/optimize", response_model=RouteOptimizationResponse)
def api_optimize_route(payload: RouteOptimizationRequest) -> RouteOptimizationResponse:
    metrics_counter["routes_optimized"] += 1
    return optimize_route(payload)

class GpsBatchRequest(BaseModel):
    events: List[GpsEventIn]

def _ingest_pg(conn, event: GpsEventIn) -> Dict[str, Any]:
    rec_at = ensure_utc(event.recorded_at)
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id, vehicle_id, shipment_id, device_id, idempotency_key, latitude, longitude, speed_kmh, heading_deg, accuracy_m, recorded_at, received_at, is_out_of_order, anomaly_flag FROM gps_events WHERE device_id = %s AND idempotency_key = %s",
            (event.device_id, event.idempotency_key),
        )
        existing = cur.fetchone()
        if existing:
            metrics_counter["gps_duplicates"] += 1
            return {"status": "DUPLICATE_IGNORED", "latest_position_updated": False, "event": {"id": str(existing[0]), "vehicle_id": str(existing[1]), "device_id": existing[3], "idempotency_key": existing[4], "latitude": existing[5], "longitude": existing[6], "recorded_at": existing[10].isoformat(), "is_out_of_order": existing[12], "anomaly_flag": existing[13]}}

        cur.execute("SELECT latitude, longitude, recorded_at FROM vehicle_latest_positions WHERE vehicle_id = %s FOR UPDATE", (event.vehicle_id,))
        latest = cur.fetchone()
        is_out_of_order, anomaly_flag = False, None
        if latest:
            prev_lat, prev_lng, prev_ts = latest[0], latest[1], ensure_utc(latest[2])
            if rec_at < prev_ts:
                is_out_of_order = True
                metrics_counter["gps_out_of_order"] += 1
            else:
                dt_hours = max(1e-4, (rec_at - prev_ts).total_seconds() / 3600.0)
                dist_km = haversine_km(prev_lat, prev_lng, event.latitude, event.longitude, circuity=1.0)
                if dist_km > 1.0 and (dist_km / dt_hours) > MAX_IMPLIED_SPEED_KMH:
                    anomaly_flag = f"ANOMALY_TELEPORT_{int(dist_km / dt_hours)}KMH"
                    metrics_counter["gps_anomalies"] += 1

        cur.execute(
            "INSERT INTO gps_events (vehicle_id, shipment_id, device_id, idempotency_key, latitude, longitude, speed_kmh, heading_deg, accuracy_m, recorded_at, is_out_of_order, anomaly_flag) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id, received_at",
            (event.vehicle_id, event.shipment_id, event.device_id, event.idempotency_key, event.latitude, event.longitude, event.speed_kmh, event.heading_deg, event.accuracy_m, rec_at, is_out_of_order, anomaly_flag),
        )
        inserted_id, received_at = cur.fetchone()
        latest_updated = False
        if not is_out_of_order and anomaly_flag is None:
            cur.execute(
                "INSERT INTO vehicle_latest_positions (vehicle_id, shipment_id, last_event_id, latitude, longitude, speed_kmh, heading_deg, recorded_at, updated_at) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,NOW()) ON CONFLICT (vehicle_id) DO UPDATE SET shipment_id = EXCLUDED.shipment_id, last_event_id = EXCLUDED.last_event_id, latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude, speed_kmh = EXCLUDED.speed_kmh, heading_deg = EXCLUDED.heading_deg, recorded_at = EXCLUDED.recorded_at, updated_at = NOW() WHERE EXCLUDED.recorded_at >= vehicle_latest_positions.recorded_at",
                (event.vehicle_id, event.shipment_id, inserted_id, event.latitude, event.longitude, event.speed_kmh, event.heading_deg, rec_at),
            )
            latest_updated = cur.rowcount > 0
        conn.commit()
        metrics_counter["gps_ingested"] += 1
        status = "ACCEPTED_ANOMALY_QUARANTINED" if anomaly_flag else ("ACCEPTED_OUT_OF_ORDER" if is_out_of_order else "ACCEPTED")
        return {"status": status, "latest_position_updated": latest_updated, "event": {"id": str(inserted_id), "vehicle_id": event.vehicle_id, "latitude": event.latitude, "longitude": event.longitude, "recorded_at": rec_at.isoformat(), "received_at": received_at.isoformat(), "is_out_of_order": is_out_of_order, "anomaly_flag": anomaly_flag}}

@app.post("/api/v1/gps/events")
def ingest_gps_event(event: GpsEventIn) -> Dict[str, Any]:
    conn = _get_pg_conn()
    if conn is not None:
        try:
            return _ingest_pg(conn, event)
        finally:
            conn.close()
    res = memory_store.ingest_event(event)
    metrics_counter["gps_ingested"] += 1
    return res.model_dump(mode="json")

@app.post("/api/v1/gps/events/batch")
def ingest_gps_batch(payload: GpsBatchRequest) -> Dict[str, Any]:
    results = [ingest_gps_event(ev) for ev in payload.events]
    return {"processed": len(results), "results": results}

@app.get("/api/v1/tracking/vehicles/{vehicle_id}/latest")
def get_latest_position(vehicle_id: str) -> Dict[str, Any]:
    conn = _get_pg_conn()
    if conn is not None:
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT vehicle_id, shipment_id, last_event_id, latitude, longitude, speed_kmh, heading_deg, recorded_at, updated_at FROM vehicle_latest_positions WHERE vehicle_id = %s", (vehicle_id,))
                row = cur.fetchone()
                if not row:
                    raise HTTPException(status_code=404, detail="No telemetry recorded for vehicle")
                return {"vehicle_id": str(row[0]), "shipment_id": str(row[1]) if row[1] else None, "last_event_id": str(row[2]), "latitude": row[3], "longitude": row[4], "speed_kmh": float(row[5]), "heading_deg": float(row[6]) if row[6] is not None else None, "recorded_at": row[7].isoformat(), "updated_at": row[8].isoformat()}
        finally:
            conn.close()
    pos = memory_store.latest_positions.get(vehicle_id)
    if not pos:
        raise HTTPException(status_code=404, detail="No telemetry recorded for vehicle")
    return pos.model_dump(mode="json")

@app.get("/api/v1/tracking/shipments/{shipment_id}/eta")
def get_shipment_eta(shipment_id: str, vehicle_id: Optional[str] = None, dest_lat: Optional[float] = None, dest_lng: Optional[float] = None) -> Dict[str, Any]:
    conn = _get_pg_conn()
    if conn is not None:
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT s.assigned_vehicle_id, s.destination_lat, s.destination_lng, s.delivery_window_end, p.latitude, p.longitude, p.speed_kmh, p.recorded_at FROM shipments s LEFT JOIN vehicle_latest_positions p ON p.vehicle_id = s.assigned_vehicle_id WHERE s.id = %s", (shipment_id,))
                row = cur.fetchone()
                if not row or row[4] is None:
                    raise HTTPException(status_code=404, detail="Shipment or telemetry not found")
                v_id, d_lat, d_lng, win_end, cur_lat, cur_lng, spd, rec_at = row
                dist_km = haversine_km(cur_lat, cur_lng, d_lat, d_lng)
                eff_spd = float(spd) if float(spd) >= MIN_EFFECTIVE_SPEED_KMH else DEFAULT_CORRIDOR_SPEED_KMH
                eta_min = max(1, round((dist_km / eff_spd) * 60.0))
                est_arr = datetime.now(timezone.utc) + timedelta(minutes=eta_min)
                win_end_utc = ensure_utc(win_end)
                return {"shipment_id": shipment_id, "vehicle_id": str(v_id), "remaining_distance_km": round(dist_km, 2), "effective_speed_kmh": round(eff_spd, 1), "eta_minutes": eta_min, "estimated_arrival": est_arr.isoformat(), "is_delayed": est_arr > win_end_utc, "delay_minutes": max(0, int((est_arr - win_end_utc).total_seconds() // 60)), "last_telemetry_at": rec_at.isoformat()}
        finally:
            conn.close()
    if not vehicle_id or dest_lat is None or dest_lng is None:
        raise HTTPException(status_code=400, detail="vehicle_id, dest_lat, dest_lng required")
    eta = memory_store.calculate_eta(shipment_id, vehicle_id, dest_lat, dest_lng, datetime.now(timezone.utc) + timedelta(hours=2))
    if not eta:
        raise HTTPException(status_code=404, detail="No vehicle telemetry found")
    return eta.model_dump(mode="json")

@app.get("/api/v1/analytics/fleet")
def get_fleet_analytics() -> Dict[str, Any]:
    conn = _get_pg_conn()
    if conn is not None:
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT COUNT(*), COALESCE(AVG(speed_kmh), 0) FROM vehicle_latest_positions")
                active_cnt, avg_spd = cur.fetchone()
                cur.execute("SELECT COUNT(*), COUNT(*) FILTER (WHERE is_out_of_order = TRUE), COUNT(*) FILTER (WHERE anomaly_flag IS NOT NULL) FROM gps_events")
                total_ev, ooo_ev, anom_ev = cur.fetchone()
                return {"active_tracked_vehicles": int(active_cnt), "total_gps_events_ingested": int(total_ev), "out_of_order_events_preserved": int(ooo_ev), "anomalies_quarantined": int(anom_ev), "average_fleet_speed_kmh": round(float(avg_spd), 1)}
        finally:
            conn.close()
    return memory_store.fleet_analytics()
