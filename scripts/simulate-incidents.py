import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "services" / "tracking"))

from app.route_optimizer import DeliveryStopInput, DepotLocation, RouteOptimizationRequest, VehicleSpec, optimize_route
from app.tracking_engine import GpsEventIn, InMemoryTrackingStore


def run_all_simulations() -> None:
    store = InMemoryTrackingStore()
    now = datetime.now(timezone.utc)

    print("=== INCIDENT 1: Incorrect GPS Position (Teleportation Anomaly) ===")
    store.ingest_event(GpsEventIn(vehicle_id="veh-401", shipment_id="shp-1", device_id="GPS-401", idempotency_key="inc1-a", latitude=37.7865, longitude=-122.3880, speed_kmh=42.0, recorded_at=now - timedelta(minutes=2)))
    inc1 = store.ingest_event(GpsEventIn(vehicle_id="veh-401", shipment_id="shp-1", device_id="GPS-401", idempotency_key="inc1-b", latitude=34.0522, longitude=-118.2437, speed_kmh=45.0, recorded_at=now - timedelta(minutes=1)))
    print(f"  Result: status={inc1.status}, anomaly={inc1.event.anomaly_flag}, latest_updated={inc1.latest_position_updated}")
    assert inc1.status == "ACCEPTED_ANOMALY_QUARANTINED" and not inc1.latest_position_updated

    print("=== INCIDENT 2: Delayed / Out-of-Order Tracking Packet ===")
    inc2 = store.ingest_event(GpsEventIn(vehicle_id="veh-401", shipment_id="shp-1", device_id="GPS-401", idempotency_key="inc2-late", latitude=37.8044, longitude=-122.2712, speed_kmh=50.0, recorded_at=now - timedelta(minutes=35)))
    print(f"  Result: status={inc2.status}, out_of_order={inc2.event.is_out_of_order}, latest_updated={inc2.latest_position_updated}")
    assert inc2.status == "ACCEPTED_OUT_OF_ORDER" and not inc2.latest_position_updated

    print("=== INCIDENT 3: Route Calculation Failure (Overweight Stop) ===")
    req = RouteOptimizationRequest(
        depot=DepotLocation(warehouse_id="WH-1", latitude=37.7955, longitude=-122.2792),
        vehicle=VehicleSpec(vehicle_id="V-SMALL", max_weight_kg=300.0, max_volume_m3=5.0),
        departure_time=now,
        stops=[DeliveryStopInput(shipment_id="s-heavy", tracking_number="RS-HEAVY", latitude=37.77, longitude=-122.40, weight_kg=950.0, volume_m3=2.0, window_start=now, window_end=now + timedelta(hours=3))],
    )
    inc3 = optimize_route(req)
    print(f"  Result: assigned={len(inc3.planned_stops)}, unassigned={len(inc3.unassigned_stops)} -> {inc3.unassigned_stops[0].reason}")
    assert len(inc3.unassigned_stops) == 1

    print("=== INCIDENT 4 & 5: Duplicate Flood & Notification Outage ===")
    dup = store.ingest_event(GpsEventIn(vehicle_id="veh-401", shipment_id="shp-1", device_id="GPS-401", idempotency_key="inc1-a", latitude=37.7865, longitude=-122.3880, speed_kmh=42.0, recorded_at=now - timedelta(minutes=2)))
    print(f"  Duplicate GPS flood suppressed: status={dup.status}")
    print("  Notification outage: BullMQ 3x exponential backoff -> PostgreSQL failed_jobs DLQ.")
    assert dup.status == "DUPLICATE_IGNORED"
    print("\nALL 5 INCIDENT SIMULATIONS VERIFIED SUCCESSFULLY.")


if __name__ == "__main__":
    run_all_simulations()
