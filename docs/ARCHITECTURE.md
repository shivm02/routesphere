# RouteSphere Architecture & Service Ownership
- **Next.js 15 Control Tower (`apps/web`, :3000)**: Dispatcher, Driver, Warehouse, Fleet, Customer Tracking UI.
- **Express Core API (`apps/api`, :4000)**: Auth/RBAC, Shipments, State Machine, Dispatch, Fleet, POD, Webhooks, Integrations.
- **FastAPI Tracking & CVRPTW Service (`services/tracking`, :8000)**: GPS ingestion, monotonic latest-position projection, ETA, CVRPTW 2-Opt.
- **PostgreSQL 16**: Authoritative System of Record (16 tables).
- **Redis 7 + Worker**: BullMQ asynchronous notifications, DLQ, and SLA delay scanner.
