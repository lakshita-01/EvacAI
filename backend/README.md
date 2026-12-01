# Backend

Node.js and Express API for the browser dashboard. It coordinates the AI and map services, persists maps and event records in MongoDB, and publishes updates through Socket.IO.

## Local setup

From this directory:

```powershell
npm ci
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm run dev
```

The API listens on port `3001` by default. MongoDB and both Python services must also be running. From the repository root, `.start-local.ps1` starts the full local stack and checks service health; `.stop-local.ps1` stops the processes it launched.

## Configuration

Copy `.env.example` to `.env` and adjust these values if your local services use different addresses:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3001` | Backend HTTP and Socket.IO port |
| `MONGO_URI` | `mongodb://127.0.0.1:27017/evacai` | MongoDB connection |
| `AI_SERVICE_URL` | `http://127.0.0.1:8000` | AI inference service base URL |
| `AI_ANALYSIS_TIMEOUT_MS` | `300000` | Image-analysis request timeout |
| `MAP_SERVICE_URL` | `http://127.0.0.1:8001` | Map and routing service base URL |

Do not commit `.env` or credentials.

## API routes

All endpoints are under `/api`:

| Route | Purpose |
| --- | --- |
| `GET /ai/health` | Backend and dependent-service health |
| `GET /maps`, `GET /maps/demo`, `GET /maps/:id` | List, load, and restore maps |
| `POST /maps/upload`, `POST /maps/draft`, `PUT /maps/:id/draft` | Upload DXF, create image map, and edit saved image map |
| `GET /cameras`, `POST /cameras`, `POST /cameras/seed-demo`, `PUT /cameras/:id` | Camera records and demo seeding |
| `GET /analysis/current`, `POST /analysis/simulate`, `POST /analysis/live` | Recent detections, simulations, and uploaded/live-frame analysis |
| `POST /routes/calculate`, `POST /routes/reroute`, `GET /routes/current` | Route calculation and hazard rerouting |
| `POST /routes/reset`, `POST /routes/reset-all` | Clear one or all map hazards |
| `GET /alerts`, `POST /alerts`, `PATCH /alerts/:id`, `POST /alerts/resolve-all` | Alert lifecycle |

Image analysis accepts multipart fields `file`, `camera_id`, `room_capacity`, `node_id`, `map_id`, and `start_node`. The original camera image is forwarded in memory and is not saved by the analysis controller.

## Routing and persistence notes

- A room fire routes from the affected room. Hazards at exits, stairs, corridors, or junctions produce per-room routes to safe exits, with stairs used when a room cannot reach a safe exit.
- Smoke-only incidents use MODERATE risk and WARNING alert severity; fire detections are elevated to CRITICAL.
- MongoDB stores saved map graph data and application records. The map service has an in-memory working graph; `GET /maps/:id` restores it from MongoDB if needed.
- Camera assignments for image maps are saved with the MongoDB building record and added to map responses by the backend, so camera locations work for rooms, corridors, junctions, exits, and stairs without depending on the map service's camera validator.
- Simulation writes detection and alert records just like other dashboard events, with simulation metadata in the detection's `rawResult`.

## Tests

```powershell
npm test
```
