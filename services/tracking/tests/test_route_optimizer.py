from datetime import datetime, timedelta, timezone
import pytest
from pydantic import ValidationError
from app.route_optimizer import DeliveryStopInput, DepotLocation, RouteOptimizationRequest, VehicleSpec, optimize_route

def test_route_optimizer_respects_capacity_and_sequences_stops():
    t0 = datetime(2026, 11, 29, 9, 0, tzinfo=timezone.utc)
    req = RouteOptimizationRequest(
        depot=DepotLocation(warehouse_id="WH-1", latitude=37.7955, longitude=-122.2792),
        vehicle=VehicleSpec(vehicle_id="V-1", max_weight_kg=500.0, max_volume_m3=10.0),
        departure_time=t0,
        stops=[
            DeliveryStopInput(shipment_id="s1", tracking_number="RS-1", latitude=37.7772, longitude=-122.3971, weight_kg=250.0, volume_m3=2.0, window_start=t0, window_end=t0 + timedelta(hours=4)),
            DeliveryStopInput(shipment_id="s2", tracking_number="RS-2", latitude=37.5585, longitude=-122.3130, weight_kg=200.0, volume_m3=2.0, window_start=t0, window_end=t0 + timedelta(hours=5)),
            DeliveryStopInput(shipment_id="s3", tracking_number="RS-3", latitude=37.3728, longitude=-121.9690, weight_kg=300.0, volume_m3=3.0, window_start=t0, window_end=t0 + timedelta(hours=6)),
        ],
    )
    res = optimize_route(req)
    assert len(res.planned_stops) == 2 and len(res.unassigned_stops) == 1
    assert "weight capacity" in res.unassigned_stops[0].reason

def test_route_optimizer_rejects_impossible_time_window():
    t0 = datetime(2026, 11, 29, 9, 0, tzinfo=timezone.utc)
    with pytest.raises(ValidationError):
        DeliveryStopInput(shipment_id="bad", tracking_number="RS-BAD", latitude=37.7, longitude=-122.3, weight_kg=10.0, volume_m3=0.5, window_start=t0 + timedelta(hours=2), window_end=t0)
