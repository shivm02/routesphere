from __future__ import annotations
import math
from datetime import datetime, timedelta, timezone
from typing import List, Optional, Tuple
from pydantic import BaseModel, Field, model_validator

EARTH_RADIUS_KM = 6371.0088
ROAD_CIRCUITY_FACTOR = 1.28

def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float, circuity: float = ROAD_CIRCUITY_FACTOR) -> float:
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))
    return EARTH_RADIUS_KM * c * circuity

class DepotLocation(BaseModel):
    warehouse_id: str
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)

class VehicleSpec(BaseModel):
    vehicle_id: str
    max_weight_kg: float = Field(..., gt=0)
    max_volume_m3: float = Field(..., gt=0)
    average_speed_kmh: float = Field(default=48.0, gt=5.0, le=120.0)

class DeliveryStopInput(BaseModel):
    shipment_id: str
    tracking_number: str
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    weight_kg: float = Field(..., gt=0)
    volume_m3: float = Field(..., gt=0)
    service_minutes: int = Field(default=10, ge=1, le=180)
    window_start: datetime
    window_end: datetime
    priority: str = Field(default="STANDARD")

    @model_validator(mode="after")
    def validate_window(self) -> "DeliveryStopInput":
        if self.window_end <= self.window_start:
            raise ValueError("window_end must be strictly after window_start")
        return self

class RouteOptimizationRequest(BaseModel):
    depot: DepotLocation
    vehicle: VehicleSpec
    departure_time: datetime
    stops: List[DeliveryStopInput] = Field(..., min_length=1, max_length=200)
    return_to_depot: bool = True

class PlannedStopOutput(BaseModel):
    sequence_order: int
    shipment_id: str
    tracking_number: str
    latitude: float
    longitude: float
    distance_from_prev_km: float
    travel_minutes_from_prev: int
    estimated_arrival: datetime
    estimated_departure: datetime
    wait_minutes: int
    weight_kg: float
    volume_m3: float

class UnassignedStopOutput(BaseModel):
    shipment_id: str
    tracking_number: str
    reason: str

class RouteOptimizationResponse(BaseModel):
    algorithm: str
    vehicle_id: str
    total_distance_km: float
    estimated_duration_min: int
    total_weight_kg: float
    total_volume_m3: float
    weight_utilization_pct: float
    volume_utilization_pct: float
    planned_stops: List[PlannedStopOutput]
    unassigned_stops: List[UnassignedStopOutput]
    limitations: List[str]

def _ensure_utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)

def _evaluate_sequence(
    depot: DepotLocation, vehicle: VehicleSpec, departure_time: datetime,
    sequence: List[DeliveryStopInput], return_to_depot: bool,
) -> Tuple[bool, float, int, List[PlannedStopOutput]]:
    cur_lat, cur_lng = depot.latitude, depot.longitude
    cur_time = _ensure_utc(departure_time)
    total_dist = 0.0
    planned: List[PlannedStopOutput] = []

    for idx, stop in enumerate(sequence, start=1):
        dist = haversine_km(cur_lat, cur_lng, stop.latitude, stop.longitude)
        travel_min = max(1, round((dist / vehicle.average_speed_kmh) * 60.0))
        arrival = cur_time + timedelta(minutes=travel_min)
        win_start, win_end = _ensure_utc(stop.window_start), _ensure_utc(stop.window_end)
        if arrival > win_end:
            return False, float("inf"), 0, []
        wait_min = 0
        if arrival < win_start:
            wait_min = int((win_start - arrival).total_seconds() // 60)
            arrival = win_start
        departure = arrival + timedelta(minutes=stop.service_minutes)
        total_dist += dist
        planned.append(PlannedStopOutput(
            sequence_order=idx, shipment_id=stop.shipment_id, tracking_number=stop.tracking_number,
            latitude=stop.latitude, longitude=stop.longitude, distance_from_prev_km=round(dist, 2),
            travel_minutes_from_prev=travel_min, estimated_arrival=arrival, estimated_departure=departure,
            wait_minutes=wait_min, weight_kg=stop.weight_kg, volume_m3=stop.volume_m3,
        ))
        cur_lat, cur_lng, cur_time = stop.latitude, stop.longitude, departure

    if return_to_depot and sequence:
        back_dist = haversine_km(cur_lat, cur_lng, depot.latitude, depot.longitude)
        total_dist += back_dist
        cur_time += timedelta(minutes=max(1, round((back_dist / vehicle.average_speed_kmh) * 60.0)))

    return True, round(total_dist, 2), int((cur_time - _ensure_utc(departure_time)).total_seconds() // 60), planned

def optimize_route(req: RouteOptimizationRequest) -> RouteOptimizationResponse:
    priority_rank = {"CRITICAL": 0, "EXPRESS": 1, "STANDARD": 2}
    pool = sorted(req.stops, key=lambda s: (priority_rank.get(s.priority, 2), _ensure_utc(s.window_end)))
    selected: List[DeliveryStopInput] = []
    unassigned: List[UnassignedStopOutput] = []
    used_weight, used_volume = 0.0, 0.0
    cur_lat, cur_lng, cur_time = req.depot.latitude, req.depot.longitude, _ensure_utc(req.departure_time)

    while pool:
        best_idx, best_score = None, float("inf")
        for i, stop in enumerate(pool):
            if used_weight + stop.weight_kg > req.vehicle.max_weight_kg:
                continue
            if used_volume + stop.volume_m3 > req.vehicle.max_volume_m3:
                continue
            dist = haversine_km(cur_lat, cur_lng, stop.latitude, stop.longitude)
            travel_min = max(1, round((dist / req.vehicle.average_speed_kmh) * 60.0))
            arrival = cur_time + timedelta(minutes=travel_min)
            if arrival > _ensure_utc(stop.window_end):
                continue
            urgency_h = max(0.1, (_ensure_utc(stop.window_end) - arrival).total_seconds() / 3600.0)
            score = dist + priority_rank.get(stop.priority, 2) * 5.0 + (10.0 / urgency_h if urgency_h < 1.0 else 0.0)
            if score < best_score:
                best_score, best_idx = score, i

        if best_idx is None:
            for stop in pool:
                if used_weight + stop.weight_kg > req.vehicle.max_weight_kg:
                    reason = f"Exceeds vehicle weight capacity ({used_weight + stop.weight_kg:.1f}kg > {req.vehicle.max_weight_kg:.1f}kg)"
                elif used_volume + stop.volume_m3 > req.vehicle.max_volume_m3:
                    reason = f"Exceeds vehicle volume capacity ({used_volume + stop.volume_m3:.1f}m3 > {req.vehicle.max_volume_m3:.1f}m3)"
                else:
                    reason = "Delivery time window cannot be satisfied from current route state"
                unassigned.append(UnassignedStopOutput(shipment_id=stop.shipment_id, tracking_number=stop.tracking_number, reason=reason))
            break

        chosen = pool.pop(best_idx)
        dist = haversine_km(cur_lat, cur_lng, chosen.latitude, chosen.longitude)
        arrival = max(_ensure_utc(chosen.window_start), cur_time + timedelta(minutes=max(1, round((dist / req.vehicle.average_speed_kmh) * 60.0))))
        cur_time = arrival + timedelta(minutes=chosen.service_minutes)
        cur_lat, cur_lng = chosen.latitude, chosen.longitude
        used_weight += chosen.weight_kg
        used_volume += chosen.volume_m3
        selected.append(chosen)

    feasible, best_dist, best_dur, best_plan = _evaluate_sequence(
        req.depot, req.vehicle, req.departure_time, selected, req.return_to_depot
    )
    if len(selected) >= 3 and feasible:
        improved, iterations = True, 0
        while improved and iterations < 25:
            improved = False
            iterations += 1
            for i in range(len(selected) - 1):
                for j in range(i + 1, len(selected)):
                    candidate = selected[:i] + list(reversed(selected[i : j + 1])) + selected[j + 1 :]
                    ok, cand_dist, cand_dur, cand_plan = _evaluate_sequence(
                        req.depot, req.vehicle, req.departure_time, candidate, req.return_to_depot
                    )
                    if ok and cand_dist + 0.05 < best_dist:
                        selected, best_dist, best_dur, best_plan = candidate, cand_dist, cand_dur, cand_plan
                        improved = True
                        break
                if improved:
                    break

    return RouteOptimizationResponse(
        algorithm="cvrptw_greedy_2opt",
        vehicle_id=req.vehicle.vehicle_id,
        total_distance_km=best_dist if selected else 0.0,
        estimated_duration_min=best_dur if selected else 0,
        total_weight_kg=round(used_weight, 2),
        total_volume_m3=round(used_volume, 2),
        weight_utilization_pct=round((used_weight / req.vehicle.max_weight_kg) * 100.0, 1),
        volume_utilization_pct=round((used_volume / req.vehicle.max_volume_m3) * 100.0, 1),
        planned_stops=best_plan,
        unassigned_stops=unassigned,
        limitations=[
            "Geodesic Haversine distance scaled by 1.28x road circuity; does not use live road graph.",
            "Assumes constant average corridor speed rather than time-dependent traffic congestion.",
            "Heuristic O(n^2) 2-Opt local search: fast and deterministic, not globally optimal MILP.",
        ],
    )
