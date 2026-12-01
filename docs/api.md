# Evac-AI API Reference

Local base URLs:

- Backend: `http://localhost:3001/api`
- AI service: `http://localhost:8000/api`
- Map service: `http://localhost:8001/api`

The frontend development server at port `5173` proxies `/api` to the backend.

## Backend API

### Health

`GET /ai/health` returns backend status and the health response from the AI and map services (or `unavailable` for a failed dependency).

### Maps

| Method and path | Purpose |
| --- | --- |
| `GET /maps` | List saved building metadata without graph data |
| `GET /maps/demo` | Load demo map and upsert it in MongoDB |
| `POST /maps/upload` | Multipart DXF upload with field `file` |
| `POST /maps/draft` | Create a manually annotated image map from graph JSON |
| `PUT /maps/:id/draft` | Update an existing image map |
| `GET /maps/:id` | Load a map; restore its graph from MongoDB if missing in map-service memory |

Image-map request JSON contains `nodes`, `edges`, `exits`, optional `cameraNodeIds`, `walls`, and optional PNG `imageData`. Camera node IDs may reference rooms, corridors, junctions, exits, or stairs. Nodes have an `id`, `type`, coordinates `x`/`y`, `label`, and optional `capacity`. Edges specify `source` and `target` IDs.

### Cameras

| Method and path | Purpose |
| --- | --- |
| `GET /cameras` | List camera records |
| `POST /cameras` | Create a camera from JSON |
| `POST /cameras/seed-demo` | Insert or update the four demo cameras |
| `PUT /cameras/:id` | Update a camera identified by `cameraId` |

### Analysis

| Method and path | Purpose |
| --- | --- |
| `GET /analysis/current` | Return the latest 10 detections |
| `POST /analysis/simulate` | Run a built-in or selected-node simulation |
| `POST /analysis/live` | Analyze a still upload or webcam frame |

Simulation JSON fields: `scenario`, optional `mapId`, `nodeId`, and `riskLevel` for custom severity. Built-in scenarios are `normal`, `fire_room_a`, `smoke_corridor`, `crowd_room_b`, and `fire_junction`; map scenarios are `fire`, `smoke`, `crowd`, `blocked`, and `custom`. Smoke simulation is MODERATE. A room fire starts at that room; fire at exits, stairs, corridors, or junctions routes each room.

Live analysis uses multipart fields `file`, `camera_id`, `room_capacity`, `node_id`, `map_id`, and `start_node`. The response includes AI `people`, `fireSmoke`, `density`, and `risk` objects, plus the persisted `detection` and any `route` result.

### Routes

| Method and path | Request fields | Purpose |
| --- | --- | --- |
| `POST /routes/calculate` | `mapId`, `startNode`, optional `algorithm` | Calculate and save a route |
| `POST /routes/reroute` | `mapId`, `cameraId`, `nodeId`, `riskLevel`, optional `startNode` | Apply a hazard and return a route or per-room assignments |
| `GET /routes/current` | — | Return the latest saved route |
| `POST /routes/reset` | `mapId`, `nodeId` | Clear one node hazard |
| `POST /routes/reset-all` | `mapId` | Clear every hazard on the map |

For an exit/stair/corridor/junction hazard, the reroute response contains `evacuationRoutes` (one object per routable room) and `evacuationFailures` (rooms without a path). Safe exits are preferred; a safe stair is used only when a room cannot reach an exit. Routes try to use different exits and fewer shared edges where possible.

### Alerts

| Method and path | Purpose |
| --- | --- |
| `GET /alerts` | List the latest 50 active alerts; `?resolved=true` includes resolved history |
| `POST /alerts` | Create an alert |
| `PATCH /alerts/:id` | Resolve one alert |
| `POST /alerts/resolve-all` | Resolve all active alerts |

Smoke alerts use `WARNING` severity; fire alerts use `CRITICAL` severity. Alert severity and aggregate AI risk are separate values.

## AI Service API

| Method and path | Purpose |
| --- | --- |
| `GET /health` | Health check |
| `GET /model/info` | Model names and class IDs |
| `POST /analyze/frame` | Multipart analysis; fields `file`, `camera_id`, `room_capacity` |

Analysis response shape:

```json
{
  "timestamp": "2026-11-30T10:00:00Z",
  "cameraId": "CAM-01",
  "people": { "count": 12, "detections": [] },
  "fireSmoke": {
    "fireDetected": false,
    "fireConfidence": 0.0,
    "smokeDetected": true,
    "smokeConfidence": 0.76,
    "detections": []
  },
  "density": { "value": 0.24, "percent": 24.0, "level": "LOW" },
  "risk": { "score": 30, "level": "MODERATE" }
}
```

Risk is a prototype score: fire 60, smoke 30, HIGH density 15, CRITICAL density 20, capped at 100. The backend elevates any detected fire to CRITICAL in the application record.

## Map Service API

| Method and path | Purpose |
| --- | --- |
| `GET /health` | Health check |
| `GET /maps/demo` | Demo graph |
| `POST /maps/upload` | DXF upload |
| `POST /maps/draft`, `PUT /maps/{map_id}/draft` | Create/edit an image-map graph |
| `GET /maps/{map_id}` | Graph lookup |
| `GET /maps/{map_id}/graph` | Nodes, edges, and exit IDs |
| `POST /maps/restore` | Restore JSON body `{ "mapData": ... }` |
| `POST /routes/calculate` | Request `{ mapId, startNode, algorithm? }` |
| `POST /routes/reroute` | Request `{ mapId, cameraId, nodeId, riskLevel, startNode? }` |
| `POST /routes/reset-hazard` | Request `{ mapId, nodeId }` |
| `POST /routes/reset-all` | Request `{ mapId }` |

## Socket.IO events

The backend emits `alert` with a new alert object and `stateUpdate` with workflow updates including `type`, `detection`, `route`, and `mapId`.
