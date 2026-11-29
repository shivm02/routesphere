from datetime import datetime, timedelta, timezone
import pytest
from pydantic import ValidationError
from app.tracking_engine import GpsEventIn, InMemoryTrackingStore

def test_duplicate_and_out_of_order_gps_events_preserve_history_and_watermark():
    store = InMemoryTrackingStore()
    t0 = datetime(2026, 11, 29, 10, 0, tzinfo=timezone.utc)
    r1 = store.ingest_event(GpsEventIn(vehicle_id="veh-1", shipment_id="shp-1", device_id="DEV-1", idempotency_key="k-10", latitude=37.7865, longitude=-122.3880, speed_kmh=40.0, recorded_at=t0 + timedelta(minutes=10)))
    r_dup = store.ingest_event(GpsEventIn(vehicle_id="veh-1", shipment_id="shp-1", device_id="DEV-1", idempotency_key="k-10", latitude=37.7865, longitude=-122.3880, speed_kmh=40.0, recorded_at=t0 + timedelta(minutes=10)))
    r_late = store.ingest_event(GpsEventIn(vehicle_id="veh-1", shipment_id="shp-1", device_id="DEV-1", idempotency_key="k-02", latitude=37.8044, longitude=-122.2712, speed_kmh=50.0, recorded_at=t0 + timedelta(minutes=2)))
    assert r1.status == "ACCEPTED" and r1.latest_position_updated is True
    assert r_dup.status == "DUPLICATE_IGNORED"
    assert r_late.status == "ACCEPTED_OUT_OF_ORDER" and r_late.latest_position_updated is False
    assert store.latest_positions["veh-1"].latitude == 37.7865

def test_impossible_coordinates_and_teleport_anomaly():
    store = InMemoryTrackingStore()
    t0 = datetime(2026, 11, 29, 10, 0, tzinfo=timezone.utc)
    with pytest.raises(ValidationError):
        GpsEventIn(vehicle_id="veh-2", device_id="DEV-2", idempotency_key="bad-lat", latitude=95.5, longitude=-122.0, speed_kmh=20.0, recorded_at=t0)
    store.ingest_event(GpsEventIn(vehicle_id="veh-2", device_id="DEV-2", idempotency_key="t-1", latitude=37.7749, longitude=-122.4194, speed_kmh=60.0, recorded_at=t0))
    r_tp = store.ingest_event(GpsEventIn(vehicle_id="veh-2", device_id="DEV-2", idempotency_key="t-2", latitude=34.0522, longitude=-118.2437, speed_kmh=60.0, recorded_at=t0 + timedelta(minutes=1)))
    assert r_tp.status == "ACCEPTED_ANOMALY_QUARANTINED" and r_tp.latest_position_updated is False
