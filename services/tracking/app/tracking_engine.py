from __future__ import annotations
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional, Tuple
from uuid import uuid4
from pydantic import BaseModel, Field
from app.route_optimizer import haversine_km

MAX_IMPLIED_SPEED_KMH = 180.0
MIN_EFFECTIVE_SPEED_KMH = 15.0
DEFAULT_CORRIDOR_SPEED_KMH = 45.0

def ensure_utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)

class GpsEventIn(BaseModel):
    vehicle_id: str = Field(..., min_length=1, max_length=64)
    shipment_id: Optional[str] = Field(default=None, max_length=64)
    device_id: str = Field(..., min_length=1, max_length=64)
    idempotency_key: str = Field(..., min_length=1, max_length=128)
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    speed_kmh: float = Field(default=0.0, ge=0.0, le=250.0)
    heading_deg: Optional[float] = Field(default=None, ge=0.0, le=360.0)
    accuracy_m: float = Field(default=10.0, ge=0.0, le=5000.0)
    recorded_at: datetime

class GpsEventStored(BaseModel):
    id: str
    vehicle_id: str
    shipment_id: Optional[str]
    device_id: str
    idempotency_key: str
    latitude: float
    longitude: float
    speed_kmh: float
    heading_deg: Optional[float]
    accuracy_m: float
    recorded_at: datetime
    received_at: datetime
    is_out_of_order: bool
    anomaly_flag: Optional[str] = None

class GpsIngestResult(BaseModel):
    status: str
    event: GpsEventStored
    latest_position_updated: bool

class LatestPosition(BaseModel):
    vehicle_id: str
    shipment_id: Optional[str]
    last_event_id: str
    latitude: float
    longitude: float
    speed_kmh: float
    heading_deg: Optional[float]
    recorded_at: datetime
    updated_at: datetime

class EtaResponse(BaseModel):
    shipment_id: str
    vehicle_id: str
    remaining_distance_km: float
    effective_speed_kmh: float
    eta_minutes: int
    estimated_arrival: datetime
    is_delayed: bool
    delay_minutes: int
    last_telemetry_at: datetime

class InMemoryTrackingStore:
    def __init__(self) -> None:
        self.events: List[GpsEventStored] = []
        self.idempotency_index: Dict[Tuple[str, str], GpsEventStored] = {}
        self.latest_positions: Dict[str, LatestPosition] = {}

    def ingest_event(self, payload: GpsEventIn) -> GpsIngestResult:
        dedup_key = (payload.device_id, payload.idempotency_key)
        if dedup_key in self.idempotency_index:
            return GpsIngestResult(status="DUPLICATE_IGNORED", event=self.idempotency_index[dedup_key], latest_position_updated=False)

        rec_at = ensure_utc(payload.recorded_at)
        now_utc = datetime.now(timezone.utc)
        current_latest = self.latest_positions.get(payload.vehicle_id)
        is_out_of_order, anomaly_flag = False, None

        if current_latest is not None:
            latest_ts = ensure_utc(current_latest.recorded_at)
            if rec_at < latest_ts:
                is_out_of_order = True
            else:
                dt_hours = max(1e-4, (rec_at - latest_ts).total_seconds() / 3600.0)
                dist_km = haversine_km(current_latest.latitude, current_latest.longitude, payload.latitude, payload.longitude, circuity=1.0)
                implied_speed = dist_km / dt_hours
                if dist_km > 1.0 and implied_speed > MAX_IMPLIED_SPEED_KMH:
                    anomaly_flag = f"ANOMALY_TELEPORT_{int(implied_speed)}KMH"

        stored = GpsEventStored(
            id=str(uuid4()), vehicle_id=payload.vehicle_id, shipment_id=payload.shipment_id,
            device_id=payload.device_id, idempotency_key=payload.idempotency_key,
            latitude=payload.latitude, longitude=payload.longitude, speed_kmh=payload.speed_kmh,
            heading_deg=payload.heading_deg, accuracy_m=payload.accuracy_m,
            recorded_at=rec_at, received_at=now_utc, is_out_of_order=is_out_of_order, anomaly_flag=anomaly_flag,
        )
        self.events.append(stored)
        self.idempotency_index[dedup_key] = stored

        updated_latest = False
        if not is_out_of_order and anomaly_flag is None:
            self.latest_positions[payload.vehicle_id] = LatestPosition(
                vehicle_id=stored.vehicle_id, shipment_id=stored.shipment_id, last_event_id=stored.id,
                latitude=stored.latitude, longitude=stored.longitude, speed_kmh=stored.speed_kmh,
                heading_deg=stored.heading_deg, recorded_at=stored.recorded_at, updated_at=now_utc,
            )
            updated_latest = True

        status = "ACCEPTED_ANOMALY_QUARANTINED" if anomaly_flag else ("ACCEPTED_OUT_OF_ORDER" if is_out_of_order else "ACCEPTED")
        return GpsIngestResult(status=status, event=stored, latest_position_updated=updated_latest)

    def calculate_eta(self, shipment_id: str, vehicle_id: str, dest_lat: float, dest_lng: float, window_end: datetime) -> Optional[EtaResponse]:
        pos = self.latest_positions.get(vehicle_id)
        if pos is None:
            return None
        dist_km = haversine_km(pos.latitude, pos.longitude, dest_lat, dest_lng)
        eff_speed = pos.speed_kmh if pos.speed_kmh >= MIN_EFFECTIVE_SPEED_KMH else DEFAULT_CORRIDOR_SPEED_KMH
        eta_min = max(1, round((dist_km / eff_speed) * 60.0))
        est_arrival = datetime.now(timezone.utc) + timedelta(minutes=eta_min)
        win_end_utc = ensure_utc(window_end)
        return EtaResponse(
            shipment_id=shipment_id, vehicle_id=vehicle_id, remaining_distance_km=round(dist_km, 2),
            effective_speed_kmh=round(eff_speed, 1), eta_minutes=eta_min, estimated_arrival=est_arrival,
            is_delayed=est_arrival > win_end_utc, delay_minutes=max(0, int((est_arrival - win_end_utc).total_seconds() // 60)),
            last_telemetry_at=pos.recorded_at,
        )

    def fleet_analytics(self) -> Dict[str, object]:
        positions = list(self.latest_positions.values())
        avg_speed = round(sum(p.speed_kmh for p in positions) / len(positions), 1) if positions else 0.0
        return {
            "active_tracked_vehicles": len(positions),
            "total_gps_events_ingested": len(self.events),
            "out_of_order_events_preserved": sum(1 for e in self.events if e.is_out_of_order),
            "anomalies_quarantined": sum(1 for e in self.events if e.anomaly_flag is not None),
            "average_fleet_speed_kmh": avg_speed,
        }
