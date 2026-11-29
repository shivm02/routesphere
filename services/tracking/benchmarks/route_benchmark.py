import random, sys, time
from datetime import datetime, timedelta, timezone
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.route_optimizer import DeliveryStopInput, DepotLocation, RouteOptimizationRequest, VehicleSpec, optimize_route

def run_benchmark() -> None:
    random.seed(42)
    depot = DepotLocation(warehouse_id="WH-SFO-01", latitude=37.7955, longitude=-122.2792)
    base_time = datetime(2026, 11, 29, 8, 0, tzinfo=timezone.utc)
    print(f"{'Stops':>6} | {'Assigned':>8} | {'Distance (km)':>13} | {'Duration (min)':>14} | {'Elapsed (ms)':>12}")
    print("-" * 66)
    for n in [10, 25, 50, 80]:
        stops = [
            DeliveryStopInput(
                shipment_id=f"shp-{i:03d}", tracking_number=f"RS-BENCH-{i:03d}",
                latitude=37.35 + random.uniform(0.0, 0.50), longitude=-122.45 + random.uniform(0.0, 0.50),
                weight_kg=round(random.uniform(20.0, 90.0), 1), volume_m3=round(random.uniform(0.2, 0.8), 2),
                service_minutes=8, window_start=base_time, window_end=base_time + timedelta(hours=16),
                priority=random.choice(["STANDARD", "EXPRESS", "CRITICAL"]),
            ) for i in range(n)
        ]
        req = RouteOptimizationRequest(depot=depot, vehicle=VehicleSpec(vehicle_id="VEH-BENCH", max_weight_kg=6000.0, max_volume_m3=60.0), departure_time=base_time, stops=stops)
        t0 = time.perf_counter()
        res = optimize_route(req)
        ms = (time.perf_counter() - t0) * 1000.0
        print(f"{n:>6} | {len(res.planned_stops):>8} | {res.total_distance_km:>13.2f} | {res.estimated_duration_min:>14} | {ms:>12.2f}")

if __name__ == "__main__":
    run_benchmark()
