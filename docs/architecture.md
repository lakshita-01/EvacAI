# Evac-AI Architecture

Evac-AI is a four-service web prototype backed by MongoDB. The React dashboard calls the Node API; the Node API coordinates the two Python services and persists application data.

## Services

| Service | Stack | Local port | Main responsibility |
| --- | --- | ---: | --- |
| `frontend/` | React, Vite | 5173 | Map editor and visualization, camera controls, simulations, alerts, emergency state |
| `backend/` | Node.js, Express, Mongoose, Socket.IO | 3001 | Browser API, Mongo persistence, service calls, real-time events |
| `ai-service/` | Python, FastAPI, Ultralytics, Gradio | 8000 (FastAPI) / 7860 (Gradio) | Person and fire/smoke inference, density and risk score |
| `map-service/` | Python, FastAPI | 8001 | DXF parsing, image-map graph validation, hazards, route search |
| MongoDB | MongoDB 7 | 27017 | Saved building graph data, cameras, detections, alerts, and route history |

```mermaid
flowchart LR
  U[React dashboard] -->|REST /api| B[Express backend]
  U <-->|Socket.IO events| B
  B -->|multipart image| A[AI service]
  B -->|map and route requests| M[Map service]
  B <--> D[(MongoDB)]
  A --> P[Person detector]
  A --> F[Fire/smoke detector]
  P --> R[Density and risk]
  F --> R
  M --> G[Node/edge graph]
  G --> Q[A* or Dijkstra routing]
```

## Main request flows

### Map creation and restoration

1. DXF uploads go from the browser to `POST /api/maps/upload`; the backend forwards them to the map service parser.
2. PNG/JPG plans are normalized in the browser. `MapDraftEditor.jsx` collects room/corridor/door/stair/junction/exit nodes, links, walls, and camera assignments for rooms, corridors, junctions, exits, and stairs, then sends the graph to `POST /api/maps/draft`.
3. The backend stores camera assignments with the map record in MongoDB and adds them to map responses. The routing service receives the graph without needing to validate camera locations; it also keeps a working in-memory graph.
4. The selected `mapId` is stored in the browser's `localStorage`. On a map lookup miss after a service restart, the backend can restore the saved graph into map-service memory.

### Image analysis

1. `SimulationControls.jsx` lets the operator upload an image for a selected camera or start a browser webcam feed.
2. `useEvacSystem.js` sends still images or periodic webcam frames to `POST /api/analysis/live`.
3. `analysis.controller.js` maps camera to node, forwards the image to `ai-service/app/api/routes.py`, saves the result, creates alerts, asks the map service for routes when risk requires it, and emits Socket.IO updates.
4. The AI service runs person and fire/smoke detectors, calculates capacity-based density, and assigns a weighted aggregate risk score. Smoke-only is MODERATE; the backend treats detected fire as CRITICAL. Smoke alerts use WARNING severity.

### Hazard routing

The map graph uses room, corridor, door, junction, stair, and exit nodes with undirected walkable edges. The hazard mapper blocks a MODERATE-or-higher incident node and its adjacent edges.

- A room fire starts the evacuation route at the affected room.
- A hazard at an exit, stair, corridor, or junction triggers route assignments for all rooms.
- The assignment planner tries reachable safe exits first, then uses a safe stair only for rooms that cannot reach an exit. It favors unused destinations and less-overlapping paths when the graph provides alternatives.
- Other hazards recalculate the selected route through connected doors to a reachable safe exit; a safe stair is used only if no exit route is available.

These are graph heuristics. The application does not infer walkable space from image pixels, verify building geometry, or implement a certified life-safety routing standard.

## Routing method

`map-service/app/routing/astar.py` implements A* and Dijkstra. A* prioritizes `f(n) = g(n) + h(n)`, where `g(n)` accumulates risk-weighted edge costs and `h(n)` is Euclidean distance to a goal. Dijkstra uses a zero heuristic. The all-room hazard assignment uses Dijkstra to find routes to each candidate destination, then distributes assignments across exits and reduces shared edges where possible.

Map-service edge multipliers are defined in `map-service/app/config.py`: normal `1×`, moderate `2×`, high `5×`, and critical blocked. In the current hazard mapper, moderate and above also mark the affected node and incident edges blocked.

## Persistence and events

- MongoDB models: `Building`, `Camera`, `Detection`, `Alert`, and `Route` under `backend/src/models/`.
- Uploaded camera image bytes are forwarded for inference and are not stored by the analysis controller. Detection outputs and raw analysis metadata are stored.
- Map-service graph memory is not durable by itself. The backend restores saved maps from MongoDB on demand.
- The backend emits `alert` and `stateUpdate` Socket.IO events. The frontend still uses REST for initial reads and direct actions.
- Dismissing an alert marks it resolved; alert history remains in MongoDB.

## Key source locations

- Browser entry and page: `frontend/src/main.jsx`, `frontend/src/App.jsx`, `frontend/src/pages/Dashboard.jsx`.
- Frontend workflows: `frontend/src/hooks/useEvacSystem.js`; API and Socket clients under `frontend/src/services/`.
- Backend startup: `backend/src/app.js`; routes, controllers, service clients, and Mongo models under `backend/src/`.
- AI entry points: `ai-service/app/main.py` for FastAPI and `ai-service/app.py` for the Gradio-hosted app; detectors and risk analysis under `ai-service/app/`.
- Map entry: `map-service/app/main.py`; parsing, graph construction, and routing under `map-service/app/`.
- Local process management: `start-local.ps1`, `stop-local.ps1`, and `docker-compose.yml`.
