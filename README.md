# RouteSphere — Fleet, Shipment, Dispatch & Real-Time Delivery Tracking Platform

## Quick Start (PowerShell / VS Code)
```powershell
Copy-Item .env.example .env
docker compose up -d --build
```
- **Web UI:** http://localhost:3000
- **Core API:** http://localhost:4000/api/v1
- **FastAPI Tracking & Route Engine (Swagger):** http://localhost:8000/docs
- **Mailpit UI:** http://localhost:8025

## Demo Credentials (Password: `RouteSphere123!`)
- Dispatcher: `dispatcher@routesphere.io`
- Fleet Admin: `admin@routesphere.io`
- Driver: `driver1@routesphere.io`
- Warehouse: `warehouse@routesphere.io`
- Customer: `customer1@acme-supply.io`
