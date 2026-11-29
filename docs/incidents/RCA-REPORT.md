# RouteSphere Incident Simulation & Root Cause Analysis (Assessment 15)

| ID | Scenario | Root Cause | Implemented Fix & Guardrail |
|---|---|---|---|
| INC-001 | Incorrect GPS Position (SF->LA jump in 60s) | Corrupted NMEA frame | Implied-speed kinematics check (>180 km/h) quarantines `ANOMALY_TELEPORT_*` |
| INC-002 | Delayed / Out-of-Order GPS Packet (35m late) | Naive latest-position overwrite | Monotonic upsert `WHERE EXCLUDED.recorded_at >= vehicle_latest_positions.recorded_at` |
| INC-003 | Route Calculation Failure | Exceeds vehicle weight/volume or window | Explicit `unassigned_stops` reporting with violation reason |
| INC-004 | Queue Backlog & Duplicate Retries | Retried requests during latency spike | `Idempotency-Key` table + `SELECT ... FOR UPDATE` row locks |
| INC-005 | Notification Outage (SMTP 503) | Downstream SMTP unavailable | BullMQ 3x exponential backoff -> `failed_jobs` DLQ + retry API |
