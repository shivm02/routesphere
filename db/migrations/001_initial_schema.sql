CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    full_name VARCHAR(150) NOT NULL,
    role VARCHAR(32) NOT NULL CHECK (role IN (
        'FLEET_ADMIN', 'DISPATCHER', 'WAREHOUSE_OPERATOR', 'DRIVER', 'CUSTOMER'
    )),
    phone VARCHAR(32),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id);

CREATE TABLE IF NOT EXISTS warehouses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(32) NOT NULL UNIQUE,
    name VARCHAR(150) NOT NULL,
    address TEXT NOT NULL,
    city VARCHAR(100) NOT NULL,
    latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    dock_count INT NOT NULL DEFAULT 4 CHECK (dock_count > 0),
    capacity_units INT NOT NULL DEFAULT 1000 CHECK (capacity_units > 0),
    current_utilization INT NOT NULL DEFAULT 0 CHECK (current_utilization >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vehicles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    plate_number VARCHAR(32) NOT NULL UNIQUE,
    vin VARCHAR(64) NOT NULL UNIQUE,
    model VARCHAR(100) NOT NULL,
    vehicle_type VARCHAR(32) NOT NULL CHECK (vehicle_type IN ('VAN', 'BOX_TRUCK', 'SEMI_TRAILER', 'REEFER')),
    capacity_kg NUMERIC(10,2) NOT NULL CHECK (capacity_kg > 0),
    capacity_volume_m3 NUMERIC(10,2) NOT NULL CHECK (capacity_volume_m3 > 0),
    status VARCHAR(32) NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN (
        'AVAILABLE', 'ASSIGNED', 'IN_TRANSIT', 'MAINTENANCE', 'OUT_OF_SERVICE'
    )),
    home_warehouse_id UUID REFERENCES warehouses(id),
    odometer_km NUMERIC(12,1) NOT NULL DEFAULT 0 CHECK (odometer_km >= 0),
    last_service_km NUMERIC(12,1) NOT NULL DEFAULT 0,
    gps_device_id VARCHAR(64) NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_vehicles_status ON vehicles(status);

CREATE TABLE IF NOT EXISTS drivers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    license_number VARCHAR(64) NOT NULL UNIQUE,
    license_expiry DATE NOT NULL,
    assigned_vehicle_id UUID UNIQUE REFERENCES vehicles(id) ON DELETE SET NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN (
        'AVAILABLE', 'ON_ROUTE', 'OFF_DUTY', 'SUSPENDED'
    )),
    rating NUMERIC(3,2) NOT NULL DEFAULT 5.00 CHECK (rating BETWEEN 1.00 AND 5.00),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_drivers_status ON drivers(status);

CREATE TABLE IF NOT EXISTS route_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    route_code VARCHAR(40) NOT NULL UNIQUE,
    vehicle_id UUID REFERENCES vehicles(id),
    driver_id UUID REFERENCES drivers(id),
    origin_warehouse_id UUID NOT NULL REFERENCES warehouses(id),
    status VARCHAR(32) NOT NULL DEFAULT 'PLANNED' CHECK (status IN (
        'PLANNED', 'ACTIVE', 'COMPLETED', 'CANCELLED'
    )),
    total_distance_km NUMERIC(10,2) NOT NULL DEFAULT 0,
    estimated_duration_min INT NOT NULL DEFAULT 0,
    total_weight_kg NUMERIC(10,2) NOT NULL DEFAULT 0,
    algorithm_used VARCHAR(64) NOT NULL DEFAULT 'cvrptw_2opt',
    planned_departure_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shipments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tracking_number VARCHAR(40) NOT NULL UNIQUE,
    customer_id UUID NOT NULL REFERENCES users(id),
    origin_warehouse_id UUID NOT NULL REFERENCES warehouses(id),
    assigned_driver_id UUID REFERENCES drivers(id),
    assigned_vehicle_id UUID REFERENCES vehicles(id),
    route_plan_id UUID REFERENCES route_plans(id),
    recipient_name VARCHAR(150) NOT NULL,
    recipient_phone VARCHAR(32) NOT NULL,
    destination_address TEXT NOT NULL,
    destination_city VARCHAR(100) NOT NULL,
    destination_lat DOUBLE PRECISION NOT NULL CHECK (destination_lat BETWEEN -90 AND 90),
    destination_lng DOUBLE PRECISION NOT NULL CHECK (destination_lng BETWEEN -180 AND 180),
    weight_kg NUMERIC(10,2) NOT NULL CHECK (weight_kg > 0),
    volume_m3 NUMERIC(10,2) NOT NULL CHECK (volume_m3 > 0),
    priority VARCHAR(16) NOT NULL DEFAULT 'STANDARD' CHECK (priority IN ('STANDARD', 'EXPRESS', 'CRITICAL')),
    status VARCHAR(32) NOT NULL DEFAULT 'CREATED' CHECK (status IN (
        'CREATED', 'SCHEDULED', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT',
        'OUT_FOR_DELIVERY', 'DELIVERED', 'DELAYED', 'EXCEPTION', 'CANCELLED'
    )),
    delivery_window_start TIMESTAMPTZ NOT NULL,
    delivery_window_end TIMESTAMPTZ NOT NULL,
    estimated_delivery_at TIMESTAMPTZ,
    actual_delivery_at TIMESTAMPTZ,
    label_code VARCHAR(64),
    version INT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (delivery_window_end > delivery_window_start)
);
CREATE INDEX IF NOT EXISTS idx_shipments_status_window ON shipments(status, delivery_window_end);
CREATE INDEX IF NOT EXISTS idx_shipments_customer ON shipments(customer_id);
CREATE INDEX IF NOT EXISTS idx_shipments_driver ON shipments(assigned_driver_id);
CREATE INDEX IF NOT EXISTS idx_shipments_tracking ON shipments(tracking_number);

CREATE TABLE IF NOT EXISTS shipment_stops (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    route_plan_id UUID NOT NULL REFERENCES route_plans(id) ON DELETE CASCADE,
    shipment_id UUID NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
    sequence_order INT NOT NULL CHECK (sequence_order > 0),
    stop_type VARCHAR(24) NOT NULL DEFAULT 'DELIVERY' CHECK (stop_type IN ('PICKUP', 'DELIVERY', 'HUB_TRANSFER')),
    planned_arrival_at TIMESTAMPTZ,
    actual_arrival_at TIMESTAMPTZ,
    status VARCHAR(24) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ARRIVED', 'COMPLETED', 'SKIPPED')),
    UNIQUE (route_plan_id, sequence_order)
);

CREATE TABLE IF NOT EXISTS shipment_status_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shipment_id UUID NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
    from_status VARCHAR(32),
    to_status VARCHAR(32) NOT NULL,
    changed_by UUID REFERENCES users(id),
    reason TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_status_history_shipment ON shipment_status_history(shipment_id, created_at DESC);

CREATE TABLE IF NOT EXISTS gps_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    shipment_id UUID REFERENCES shipments(id) ON DELETE SET NULL,
    device_id VARCHAR(64) NOT NULL,
    idempotency_key VARCHAR(128) NOT NULL,
    latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    speed_kmh NUMERIC(6,2) NOT NULL DEFAULT 0 CHECK (speed_kmh >= 0 AND speed_kmh <= 250),
    heading_deg NUMERIC(5,2) CHECK (heading_deg BETWEEN 0 AND 360),
    accuracy_m NUMERIC(7,2) DEFAULT 10.0,
    recorded_at TIMESTAMPTZ NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    is_out_of_order BOOLEAN NOT NULL DEFAULT FALSE,
    anomaly_flag VARCHAR(48),
    UNIQUE (device_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_gps_events_vehicle_time ON gps_events(vehicle_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS vehicle_latest_positions (
    vehicle_id UUID PRIMARY KEY REFERENCES vehicles(id) ON DELETE CASCADE,
    shipment_id UUID REFERENCES shipments(id) ON DELETE SET NULL,
    last_event_id UUID NOT NULL REFERENCES gps_events(id),
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    speed_kmh NUMERIC(6,2) NOT NULL DEFAULT 0,
    heading_deg NUMERIC(5,2),
    recorded_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS proof_of_delivery (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shipment_id UUID NOT NULL UNIQUE REFERENCES shipments(id) ON DELETE CASCADE,
    driver_id UUID NOT NULL REFERENCES drivers(id),
    recipient_signed_name VARCHAR(150) NOT NULL,
    signature_code VARCHAR(128) NOT NULL,
    photo_url TEXT,
    delivery_notes TEXT,
    delivered_lat DOUBLE PRECISION CHECK (delivered_lat BETWEEN -90 AND 90),
    delivered_lng DOUBLE PRECISION CHECK (delivered_lng BETWEEN -180 AND 180),
    captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS maintenance_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    maintenance_type VARCHAR(48) NOT NULL CHECK (maintenance_type IN (
        'PREVENTIVE', 'TIRE_SERVICE', 'BRAKE_INSPECTION', 'ENGINE_REPAIR', 'TELEMATICS_CALIBRATION'
    )),
    description TEXT NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
    cost_usd NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (cost_usd >= 0),
    scheduled_date DATE NOT NULL,
    completed_date DATE,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    shipment_id UUID REFERENCES shipments(id) ON DELETE SET NULL,
    channel VARCHAR(24) NOT NULL CHECK (channel IN ('EMAIL', 'SMS_MOCK', 'WEBHOOK', 'IN_APP')),
    recipient VARCHAR(255) NOT NULL,
    subject VARCHAR(200) NOT NULL,
    body TEXT NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'SENT', 'FAILED', 'RETRYING')),
    attempts INT NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sent_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
    key VARCHAR(128) PRIMARY KEY,
    method VARCHAR(10) NOT NULL,
    path VARCHAR(255) NOT NULL,
    status_code INT NOT NULL,
    response_body JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours')
);

CREATE TABLE IF NOT EXISTS failed_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    queue_name VARCHAR(64) NOT NULL,
    job_name VARCHAR(64) NOT NULL,
    payload JSONB NOT NULL,
    error_message TEXT NOT NULL,
    attempts INT NOT NULL DEFAULT 1,
    status VARCHAR(24) NOT NULL DEFAULT 'FAILED' CHECK (status IN ('FAILED', 'REQUEUED', 'RESOLVED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
    action VARCHAR(80) NOT NULL,
    resource_type VARCHAR(64) NOT NULL,
    resource_id VARCHAR(128),
    request_id VARCHAR(64),
    ip_address VARCHAR(64),
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
