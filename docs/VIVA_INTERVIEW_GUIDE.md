# Evac-AI Viva and Interview Preparation Guide

This guide is a code-based tour of Evac-AI, with talking points and practice questions. It describes the current prototype in this repository; it does not claim that the application is certified or ready for real emergency response.

## 1. Project in one minute

**Evac-AI is a web-based academic prototype for building-map visualization, image-based hazard analysis, and evacuation-route planning.** A user loads a DXF floor plan or manually annotates a PNG/JPG plan, chooses which rooms have cameras, and can run simulations or analyze a still image/webcam frame. A Python AI service detects people, fire, and smoke, estimates crowd density, and calculates a configurable risk score. A separate map service represents spaces as a graph and uses A* search (or Dijkstra) to find a reachable exit. The Node/Express backend connects the browser to both Python services, stores maps, detections, alerts, and routes in MongoDB, and pushes updates to the dashboard over Socket.IO.

The system is a demonstration and research prototype. It does not replace approved evacuation plans, trained staff, certified fire alarm systems, or emergency services.

## 2. How the system is divided

| Part | Technology | Main job | Local port |
| --- | --- | --- | ---: |
| Frontend | React, Vite, Axios, Socket.IO client | Dashboard, map editor, simulation and camera controls, alerts | 5173 |
| Backend | Node.js, Express, Mongoose, Multer, Socket.IO | REST API, persistence, orchestration, browser push updates | 3001 |
| AI service | Python, FastAPI, Ultralytics YOLO, Pillow | People and fire/smoke detections, density and risk calculation | 8000 |
| Map service | Python, FastAPI, ezdxf | DXF parsing, map graph creation, hazard weighting, route search | 8001 |
| Database | MongoDB | Building graphs, camera records, detections, alerts, routes | 27017 local |

```mermaid
flowchart LR
  U[Browser / React dashboard] -->|REST /api| B[Express backend]
  U <-->|Socket.IO alerts and state| B
  B -->|multipart image| A[FastAPI AI service]
  B -->|map and route requests| M[FastAPI map service]
  B <--> D[(MongoDB)]
  A --> Y[YOLO models]
  M --> G[Building graph and A*]
```

### Why use separate services?

- Image inference and graph routing have different dependencies and workloads from the web API.
- FastAPI is convenient for Python model and graph code, while Express already handles the browser-facing API and Socket.IO integration.
- Keeping these pieces separate allows each process to be restarted or deployed independently.
- The trade-off is more configuration, network calls, process management, and failure cases. The backend has to handle a model or map service being unavailable.

## 3. Main user workflows

### A. Load and annotate a floor plan

1. `MapUploadControl.jsx` accepts a DXF, PNG, or JPG up to 15 MB.
2. A DXF is posted as multipart form data to `POST /api/maps/upload`.
3. A PNG/JPG is decoded in the browser, fitted onto a 1200 by 800 canvas, and normalized to a PNG data URL. `MapDraftEditor.jsx` lets the user add and label rooms, corridors, doors, stairs, junctions, and exits. Rooms attach to the nearest clear door, doors are connected into a walkable network, and other non-room areas attach to doors. Suggested links crossing a marked wall are skipped; the user can review/remove links, add manual links, draw/remove walls, and select cameras for rooms, corridors, junctions, exits, or stairs.
4. The browser posts an image-map graph to `POST /api/maps/draft`. The backend asks the map service to validate and create it, then saves `graphData` in MongoDB.
5. Editing an image map posts to `PUT /api/maps/:id/draft`, and both the map service's working graph and MongoDB's saved graph are updated.
6. The active map ID is stored in browser `localStorage`. On reload, the frontend requests that ID. If the routing service has restarted and lost its in-memory copy, the backend restores the graph from MongoDB and asks the map service to load it.

DXF and image plans are different workflows. DXF parsing uses layer names and geometric proximity heuristics. A raster image has no structured CAD entities, so the user must annotate it manually. Image plans are not automatically understood by a vision model.

### B. Analyze a camera image or webcam frame

1. For a still image, the browser sends the chosen image and camera ID to `POST /api/analysis/live` as multipart form data. For webcam mode, the browser requests camera permission, draws a frame to a canvas, encodes it as JPEG at quality 0.85, and sends a frame about every 1.5 seconds.
2. The backend identifies the map node for the selected camera and forwards the image bytes to `POST /api/analyze/frame` on the AI service. The uploaded image is held in memory during this request; the backend stores the resulting detection data, not the original camera image.
3. The AI service loads the image, calls the person and fire/smoke detectors, computes density and risk, and returns a structured JSON response.
4. The backend saves a `Detection` record. It creates and broadcasts fire, smoke, or reroute alerts when applicable. For MODERATE, HIGH, or CRITICAL results, it asks the map service to apply the hazard and calculate a route. A detected fire is normalized to CRITICAL in the application record; smoke-only results are MODERATE and smoke alerts use WARNING severity. A room fire uses the affected room as the route origin. Hazards at an exit, stair, corridor, or junction trigger per-room routes to safe exits, favoring distinct exits and less shared paths when possible.
5. The backend responds to the browser and emits Socket.IO `stateUpdate` and `alert` events. The dashboard updates its status, notification banner, map, route, and alert list.

This is periodic frame analysis, not continuous video streaming or object tracking. A person may be counted again in each frame; the current count is not a deduplicated count of unique people over time.

### C. Simulate an incident

1. The user chooses a built-in scenario or a map area and custom scenario.
2. `POST /api/analysis/simulate` selects the demo preset or validates the requested map node and severity.
3. The backend resets old hazards for that map, then asks the map service to calculate a normal route or apply a simulated hazard and reroute.
4. It saves the simulated detection and route, creates the corresponding alert, emits a Socket.IO update, and returns the result.

Simulation is labelled separately in saved detection data (`rawResult.simulation` and `scenario`) so it can be distinguished from camera analysis.

## 4. AI analysis explained

### Detection pipeline

`ai-service/app/analysis/analyzer.py` coordinates the steps:

1. `PersonDetector` runs a YOLO model, filters the `person` class (class ID 0), and returns a bounding box and confidence for each detection.
2. `FireSmokeDetector` runs the custom fire/smoke YOLO model. In the configured dataset, class ID 0 means smoke and ID 1 means fire. It applies separate confidence thresholds: smoke defaults to 0.20 and fire to 0.40. It returns booleans, highest class confidence, labels, and bounding boxes.
3. `density.py` divides the detected people count in that image by the supplied room capacity. Its bands are LOW below 40%, MEDIUM from 40% to under 70%, HIGH from 70% through 100%, and CRITICAL above 100%. A non-positive capacity yields UNKNOWN.
4. `risk.py` adds configured points and caps the score at 100. Current weights are fire 60, smoke 30, HIGH density 15, CRITICAL density 20. The score bands are LOW 0–25, MODERATE 26–50, HIGH 51–75, CRITICAL 76–100.

Examples with the current configuration:

| Signals | Score | Level |
| --- | ---: | --- |
| None | 0 | LOW |
| Smoke only | 30 | MODERATE |
| Fire only | 60 | HIGH |
| Fire and smoke | 90 | CRITICAL |
| Fire + smoke + critical density | 100 (capped) | CRITICAL |

These are code settings for a prototype heuristic; they are not derived from a fire code or validated as life-safety thresholds. The AI response scores fire-only as HIGH (60 points), while the backend raises a detected fire to CRITICAL for the saved application detection and emergency state. Smoke-only is MODERATE (30 points), and the backend emits smoke alerts as WARNING. Alert severity and aggregate risk are separate fields.

### Model files and deployment

- Default person-model path: `ai-service/models/person/yolo26n.pt`.
- Default custom hazard-model path: `ai-service/models/fire_smoke/best.pt`.
- Paths and detector confidence thresholds can be overridden with environment variables in `app/config.py`.
- `model_loader.py` moves a model to CUDA if PyTorch reports CUDA available; otherwise Ultralytics uses its available CPU path.
- `model_assets.py` can download both files from a private Hugging Face model repository when `HF_MODEL_REPO_ID` and `HF_TOKEN` are configured.
- The repository includes a training script, but a working trained checkpoint and suitable labelled dataset are still needed. The guide does not claim that the committed source alone proves model accuracy.

## 5. Floor-map graph and routing explained

### Graph model

- A **node** is a location such as a room, corridor, door, junction, stair, or exit. It includes an ID, type, x/y map coordinates, label, capacity, hazard risk, and blocked flag.
- An **edge** is a walkable connection between two nodes. It includes source and target IDs, distance/cost, risk, and blocked state.
- A map includes nodes, edges, exit IDs, optional walls, camera-to-node mappings, and (for image plans) the source image.

The graph is the routing representation. The rendered floor plan is a visualization; the router does not infer safe movement from pixels at route time.

### DXF map creation

`dxf_parser.py` reads certain line, polyline, and text entities and classifies layers by case-insensitive words such as `wall`, `room`, `door`, `corridor`, `stair`, and `exit`. `builder.py` normalizes coordinates to the canvas and uses geometry centers as graph nodes. It connects rooms only to nearby doors, links door nodes into a walkable network, and connects nearby non-room spaces when a wall does not cross the connection. Its proximity threshold is a heuristic. Correct layer naming and manual review matter.

Although the parser's module comment lists more DXF entity types, the current extraction code handles `LINE`, `LWPOLYLINE`/`POLYLINE`, `TEXT`, and `MTEXT`; unsupported entities are skipped. It is safer in an interview to state the implemented set.

### Image map creation and validation

Image plans use manual annotation, with automatic room-to-door and door-network links as initial suggestions when segments do not cross a drawn wall. The first door is also linked to the nearest other door (or a non-room backbone node when it is the only door), avoiding a disconnected first-door branch. The user must review topology because proximity alone cannot determine which rooms are actually connected. The map service validates IDs, positions, labels, capacity, at least one room and exit, unique camera assignments to rooms/corridors/junctions/exits/stairs, valid non-self connections, no connection crossing a drawn wall, and that every room can reach an exit in the undirected graph. Edge distances are calculated from node coordinates. These checks prevent several malformed graphs from being saved, but they do not certify that the drawn map matches the real building.

### A* and rerouting

For each candidate exit, the router searches the graph with a priority queue. It uses `f(n) = g(n) + h(n)`, where `g` is accumulated risk-weighted edge cost and `h` is Euclidean distance to the target; Dijkstra sets `h` to zero. Edges with infinite/critical cost or blocked endpoints are skipped. It compares route results for candidate exits and returns the best result it found, including a route list, accumulated cost/distance, route risk, and algorithm name. A*'s optimality guarantee depends on the heuristic not overestimating remaining cost; that assumption should be checked against the edge distances used by every map format.

When rerouting, the hazard mapper updates the affected node and adjacent edges. In the current implementation, MODERATE, HIGH, and CRITICAL hazards block the affected node and adjacent edges so the selected route cannot pass through the reported hazard. A room incident routes from that room through usable doors to a reachable safe exit; a safe stair is used only when no exit route is available. An incident at an exit, stair, corridor, or junction uses Dijkstra to calculate a route for every room, prefers reachable safe exits, uses a safe stair only if that room cannot reach an exit, and attempts to spread rooms across exits and reduce shared path edges. This is a graph-search heuristic, not a building-code evacuation model.

## 6. Persistence and live state

MongoDB models are in `backend/src/models/`:

- `Building`: saved map metadata and graph data.
- `Camera`: camera ID, map/node association, floor, name, status.
- `Detection`: people/fire/smoke fields, risk, timestamp, and raw analysis.
- `Alert`: event type/severity/message/location and resolution fields.
- `Route`: route nodes, endpoints, cost, risk, reroute reason, timestamp.

The map service itself holds working graphs in a Python dictionary. MongoDB is the durable copy maintained by the backend. On a map lookup miss, the backend can restore a saved graph into the map service. The current map selection is per-browser `localStorage`; it is not user-account synchronization.

Socket.IO is used for server-pushed alerts and state updates so the dashboard can react without repeatedly polling for each event. REST is still used for explicit actions and initial data loading. Alert dismissal marks a saved alert resolved; it does not erase the audit record. The analysis banner is transient UI and can close automatically or manually.

## 7. File-to-file breakdown

The paths below are relative to the `evacAI/` project folder. Generated dependencies, caches, and model weights are omitted.

### Repository root

| File | Responsibility / relationship |
| --- | --- |
| `README.md` | Project overview, local setup, deployment outline, feature list, and prototype limits. |
| `start-local.ps1` | Checks dependencies and MongoDB, then starts map service, AI service, backend, and frontend with local ports and health checks. |
| `stop-local.ps1` | Stops processes recorded by the local launcher; MongoDB is left running. |
| `docker-compose.yml` | Local MongoDB container configuration used by the start script. |
| `render.yaml` | Render Blueprint definitions for hosted services and environment wiring. |

### `docs/`

| File | Responsibility |
| --- | --- |
| `docs/VIVA_INTERVIEW_GUIDE.md` | This project-specific study guide. |
| `docs/architecture.md` | Architecture and data-flow diagrams/documentation. |
| `docs/api.md` | HTTP endpoints, sample response shapes, and Socket.IO event names. |
| `docs/setup.md` | Expanded environment and service setup notes. |

### `frontend/`

| File | Responsibility / relationship |
| --- | --- |
| `frontend/package.json` | React/Vite dependencies and `dev`, `build`, `preview` scripts. |
| `frontend/index.html` | Browser HTML entry document. |
| `frontend/vite.config.js` | Vite dev-server configuration, including backend API proxy. |
| `frontend/vercel.json` | Vercel frontend deployment/routing configuration. |
| `frontend/tailwind.config.js`, `frontend/postcss.config.js` | CSS tooling configuration. |
| `frontend/src/main.jsx` | React DOM entry; mounts the application and global styles. |
| `frontend/src/App.jsx` | Router shell; currently routes the dashboard at the app path. |
| `frontend/src/pages/Dashboard.jsx` | Main operations screen; combines system hook, map, controls, status panels, emergency state, reroute presentation, and notifications. |
| `frontend/src/hooks/useEvacSystem.js` | Application state and workflows: map restoration/activation, API calls, Socket.IO subscriptions, camera stream capture, still-image upload, simulation, reset, and route state. |
| `frontend/src/services/api.js` | Axios REST wrappers and base URL selection (`VITE_API_URL` in production, Vite proxy in development). |
| `frontend/src/services/socket.js` | Socket.IO client and `VITE_SOCKET_URL` selection. |
| `frontend/src/components/map/MapUploadControl.jsx` | DXF/image file selection, validation, image normalization, creating/editing saved image maps. |
| `frontend/src/components/map/MapUploadControl.css` | Import control layout and feedback styling. |
| `frontend/src/components/map/MapDraftEditor.jsx` | Manual node/edge/wall/camera editing and image-map submission. |
| `frontend/src/components/map/MapDraftEditor.css` | Map editor dialog, tools, inventory, and responsive styling. |
| `frontend/src/components/map/FloorMap.jsx` | SVG rendering of map nodes, walls, camera markers, route, heatmap, exits, labels, and zoom. |
| `frontend/public/sounds/31736081-emergency-warning-system-united-states-313128.mp3` | Alarm audio loaded by the dashboard while a high or critical risk state is active. |
| `frontend/src/components/controls/MapControls.jsx` | Toggles visibility of map overlays. |
| `frontend/src/components/controls/SimulationControls.jsx` | Camera selection, still upload/live controls, and scenario controls. |
| `frontend/src/components/controls/SimulationControls.css` | Simulation and camera-control styling. |
| `frontend/src/components/stats/StatsPanel.jsx` | Route/risk summary, endpoints, distance, blocked node, and path display. |
| `frontend/src/components/alerts/AlertPanel.jsx` | Active alert list, individual dismiss/resolve, and clear-all UI. |
| `frontend/src/utils/mapLabels.js` | Converts map node IDs/types into readable labels. |
| `frontend/src/utils/mapColors.js` | Shared map risk/type color mapping. |
| `frontend/src/index.css` | Application-wide styles, responsive layout, map/dashboard states, emergency and notification styles. |

### `backend/`

| File | Responsibility / relationship |
| --- | --- |
| `backend/package.json` | Node dependencies and `start`, `dev`, `test` commands. |
| `backend/.env.example` | Names and example local values for backend/service connection settings; copy to `.env` locally. |
| `backend/src/app.js` | Loads environment variables, creates Express/HTTP/Socket.IO, mounts route modules, connects MongoDB, and starts port 3001. |
| `backend/src/config/db.js` | Mongoose connection and failure handling. |
| `backend/src/middleware/errorHandler.js` | Shared Express error response helper (the app also currently defines an inline error handler in `app.js`). |
| `backend/src/routes/ai.routes.js` | `/api/ai` health route. |
| `backend/src/routes/map.routes.js` | Map upload, draft create/edit, demo, list, and map-by-ID endpoints. |
| `backend/src/routes/camera.routes.js` | Camera list/create/update and demo seeding. |
| `backend/src/routes/analysis.routes.js` | Current detections, simulations, and multipart live/image analysis. |
| `backend/src/routes/route.routes.js` | Route calculation, reroute, current route, and hazard reset endpoints. |
| `backend/src/routes/alert.routes.js` | Alert list/create/resolve and resolve-all endpoints. |
| `backend/src/controllers/ai.controller.js` | Checks AI and map service health and reports backend health. |
| `backend/src/controllers/map.controller.js` | Validates uploads, calls map-service operations, persists buildings, and restores graphs after map-service memory loss. |
| `backend/src/controllers/camera.controller.js` | CRUD-style camera operations and idempotent demo-camera seeding. |
| `backend/src/controllers/analysis.controller.js` | Simulation and image analysis orchestration; saves detections/routes/alerts and broadcasts live state. |
| `backend/src/controllers/route.controller.js` | Validates route requests, delegates to the map service, and saves calculated routes. |
| `backend/src/controllers/alert.controller.js` | Queries alerts and marks one or all resolved. |
| `backend/src/services/external.service.js` | Axios/FormData clients connecting the backend to AI and map services. |
| `backend/src/services/alert.service.js` | Creates/resolves Mongo alerts and emits new alerts through Socket.IO. |
| `backend/src/models/Building.js` | Building/map persistence schema. |
| `backend/src/models/Camera.js` | Camera persistence schema. |
| `backend/src/models/Detection.js` | Analysis and simulation result schema. |
| `backend/src/models/Alert.js` | Alert lifecycle schema. |
| `backend/src/models/Route.js` | Calculated route history schema. |
| `backend/test/analysis.controller.test.js` | Backend tests for analysis-controller behavior using Jest/Supertest. |
| `backend/README.md` | Backend-specific notes. |

### `map-service/`

| File | Responsibility / relationship |
| --- | --- |
| `map-service/requirements.txt` | Python dependencies for map parsing and API. |
| `map-service/app/main.py` | FastAPI application, CORS, API router, root health response. |
| `map-service/app/config.py` | Routing risk-cost multipliers and map-service settings. |
| `map-service/app/api/routes.py` | Health, demo/DXF/image draft maps, graph restore, calculate/reroute/reset endpoints, and in-memory graph registry. |
| `map-service/app/parsers/dxf_parser.py` | Reads supported DXF entities, classifies layers, and calculates bounds. |
| `map-service/app/parsers/coords.py` | Converts CAD coordinates into normalized canvas positions. |
| `map-service/app/graph/models.py` | Graph node and edge data structures/serialization. |
| `map-service/app/graph/builder.py` | Builds a graph from parsed CAD entities and supplies the demo graph. |
| `map-service/app/routing/astar.py` | A*/Dijkstra search, multi-exit selection, and door/stairs/exit rerouting strategy. |
| `map-service/app/routing/hazard_mapper.py` | Applies risk/block status to a node and its adjacent edges; resets hazards. |
| `map-service/app/simulation/__init__.py` | Simulation package placeholder. |
| `map-service/test_maps/generate_demo_dxf.py` | Utility for generating a sample DXF. |
| `map-service/tests/conftest.py` | Shared pytest setup/fixtures. |
| `map-service/tests/test_graph.py` | Graph builder tests. |
| `map-service/tests/test_maps_api.py` | Map endpoints and draft validation tests. |
| `map-service/tests/test_routing.py` | Routing, hazards, and fallback behavior tests. |
| `map-service/README.md` | Map-service-specific setup notes. |

### `ai-service/`

| File | Responsibility / relationship |
| --- | --- |
| `ai-service/requirements.txt` | Python inference/API dependencies. |
| `ai-service/app.py` | Gradio deployment entry, optional Hugging Face weight setup, Gradio interface, and FastAPI integration for hosted use. |
| `ai-service/app/main.py` | Standalone FastAPI app entry used by local Uvicorn. |
| `ai-service/app/config.py` | Model paths, confidence thresholds, class mapping, room-capacity default, risk weights, and map edge multipliers. |
| `ai-service/app/model_assets.py` | Downloads private model weights from Hugging Face when configured. |
| `ai-service/app/api/routes.py` | Health/model-info routes and multipart image-analysis endpoint. |
| `ai-service/app/schemas/response.py` | Pydantic response structures for detections, density, and risk. |
| `ai-service/app/detectors/model_loader.py` | Loads YOLO and selects CUDA when available. |
| `ai-service/app/detectors/person_detector.py` | Filters YOLO output to person detections. |
| `ai-service/app/detectors/fire_smoke_detector.py` | Class-aware fire/smoke filtering and confidence reporting. |
| `ai-service/app/analysis/analyzer.py` | Runs both detectors, then computes density and risk. |
| `ai-service/app/analysis/inference.py` | Shared analyzer singleton and Gradio callable. |
| `ai-service/app/analysis/density.py` | Capacity ratio and density bands. |
| `ai-service/app/analysis/risk.py` | Configurable score calculation and level thresholds. |
| `ai-service/training/train_fire_smoke.py` | Creates local dataset config, trains a YOLO model, and copies the best checkpoint. |
| `ai-service/training/evaluate.py` | Runs Ultralytics validation on the configured custom checkpoint. |
| `ai-service/webcam_streamer.py` | Standalone webcam utility; the dashboard has its own browser webcam pipeline. |
| `ai-service/tests/conftest.py` | Shared test fixtures, including detector/model mocks. |
| `ai-service/tests/test_analysis.py` | Density and risk rule tests. |
| `ai-service/tests/test_fire_smoke.py` | Fire/smoke class, threshold, and result tests. |
| `ai-service/tests/test_person.py` | Person detector behavior tests. |
| `ai-service/tests/test_pipeline.py` | Analyzer integration/pipeline tests. |
| `ai-service/tests/test_model_loader.py` | Model loading/device-selection tests. |
| `ai-service/tests/test_model_assets.py` | Hugging Face model path setup tests. |
| `ai-service/README.md` | AI deployment, model-storage, API, and local-development notes. |

## 8. API map for an interview

Base URLs locally: backend `http://localhost:3001/api`, AI `http://localhost:8000/api`, map `http://localhost:8001/api`.

### Browser-facing backend routes

| Endpoint | Purpose |
| --- | --- |
| `GET /api/ai/health` | Backend health plus AI/map service health results. |
| `GET /api/maps/demo` | Load demo building/map. |
| `GET /api/maps` | List saved building records (without graph data). |
| `POST /api/maps/upload` | Multipart DXF upload. |
| `POST /api/maps/draft` | Create manually annotated image map. |
| `PUT /api/maps/:id/draft` | Update saved image map. |
| `GET /api/maps/:id` | Get map and restore graph from MongoDB if missing from map-service memory. |
| `GET/POST/PUT /api/cameras...` | List, create, update, and seed cameras. |
| `GET /api/analysis/current` | Return the latest ten detection records. |
| `POST /api/analysis/live` | Multipart image analysis; used by still upload and webcam frames. |
| `POST /api/analysis/simulate` | Run a selected incident simulation. |
| `POST /api/routes/calculate` | Calculate and persist a route. |
| `POST /api/routes/reroute` | Apply a hazard and ask the map service for a route. |
| `POST /api/routes/reset` and `/reset-all` | Clear one or all map hazards. |
| `GET/POST /api/alerts` | List/create alerts. |
| `PATCH /api/alerts/:id`, `POST /api/alerts/resolve-all` | Resolve one or all active alerts. |

### Service endpoints used internally

- AI: `GET /api/health`, `GET /api/model/info`, `POST /api/analyze/frame`.
- Map: `GET /api/health`, `GET /api/maps/demo`, `POST /api/maps/upload`, `POST /api/maps/draft`, `PUT /api/maps/{id}/draft`, `POST /api/maps/restore`, `POST /api/routes/calculate`, `POST /api/routes/reroute`, and reset endpoints.
- Socket.IO server events to the browser: `alert` and `stateUpdate`.

## 9. Likely viva/interview questions and strong answers

### Product and architecture

**Q: What problem does this project address?**  
A: It demonstrates how a building graph, camera-image analysis, hazard state, and route visualization can be combined in one operator dashboard. It helps explain a possible decision-support workflow; it does not automatically make safe real-world decisions.

**Q: Walk me through the architecture.**  
A: React sends REST requests to Express. Express persists user-visible records in MongoDB and calls FastAPI services for specialist work. The AI service analyzes image bytes. The map service stores a working graph and calculates routes. Express broadcasts alerts/state through Socket.IO, and React updates the dashboard.

**Q: Why both REST and Socket.IO?**  
A: REST is suitable for commands and initial reads with a request/response result. Socket.IO pushes events such as a new alert or route update to an already-open dashboard without repeated polling.

**Q: What happens if the map service restarts?**  
A: Its in-memory graph dictionary is lost. The backend retains a graph copy in MongoDB. A later map lookup can detect a map-service miss and restore that saved graph through the restore endpoint. Until a request restores it, the map service has no working copy.

### Maps and routing

**Q: How does a DXF become a route graph?**  
A: The parser extracts supported CAD entities and classifies their layer names using keywords. The builder maps geometries to canvas coordinates, represents recognized spaces as nodes, and connects nearby nodes unless a wall crosses the connection. The result is a graph with exits for routing.

**Q: Does the system understand a PNG floor plan automatically?**  
A: No. A PNG/JPG is a visual background. A user marks areas, their types, connections, walls, and camera locations in rooms, corridors, junctions, exits, or stairs. The map-service validates the graph before saving it.

**Q: How does A* choose a route?**  
A: It explores from the start using accumulated edge cost plus a heuristic estimate to the target. The heuristic is Euclidean distance; Dijkstra uses zero heuristic. It considers each reachable exit and returns the lowest-cost path. Risk multipliers increase or block edges.

**Q: What does rerouting do when it sees a hazard?**  
A: The map service marks the camera-associated node and adjacent edges with the hazard risk. MODERATE or higher hazards block that node and adjacent edges; then the router searches for a safe path. A room incident starts at that room. A hazard at an exit, stair, corridor, or junction calculates routes from every room.

**Q: What happens if fire is detected in a room?**  
A: That room becomes the evacuation route's starting node so its occupants are directed out from the affected room, rather than starting from the dashboard's default room.

**Q: What happens if an exit, stair, corridor, or junction is hazardous?**  
A: The map service blocks that location, calculates a safe route for each room, prefers safe exits, uses a safe stair when a room cannot reach an exit, and tries to reduce shared path segments. Rooms with no safe path are reported explicitly. If the building graph only offers one usable path, the system cannot create a genuinely separate route; the result still needs human review.

**Q: What if there is no path?**  
A: The map service returns a routing error/result indicating no reachable exit. The backend/dashboard can report that there is no safe route; the application should not invent a route through a disconnected graph.

**Q: Is the displayed route distance a real measurement in meters?**  
A: Not necessarily. Graph distances come from CAD/canvas coordinates, but maps are not consistently calibrated to a real-world scale. The dashboard formats the value with an `m` suffix, so I would describe it as prototype graph distance unless the map has been calibrated. Correcting the units is a useful improvement.

**Q: What graph checks are made for a manually annotated plan?**  
A: Node IDs and labels must be present and unique; nodes/walls must fit the 1200×800 canvas; there must be a room and exit; camera assignments must point to unique supported areas (room, corridor, junction, exit, or stairs); edges must reference valid, distinct nodes and not cross walls; and every room must be connected to an exit.

### AI and data

**Q: How are people counted?**  
A: The pretrained YOLO model returns person-class boxes. The application counts the boxes in the current image. It does not perform multi-frame tracking or deduplicate the same person across frames.

**Q: How does fire/smoke classification work?**  
A: A custom YOLO model emits class IDs, confidence values, and boxes. The configured mapping is class 0 smoke and class 1 fire. The detector uses separate minimum confidence thresholds and reports the highest confidence for each detected class.

**Q: How is density different from risk?**  
A: Density is a people-to-room-capacity ratio for that image. Risk is a separate weighted heuristic that adds points for fire, smoke, and HIGH/CRITICAL density, then maps the total to a risk level.

**Q: Why can smoke detection be true when risk is MODERATE?**  
A: Detection booleans and aggregate risk are separate outputs. With current weights, smoke alone contributes 30 points, which is MODERATE. The backend issues a smoke alert with WARNING severity; fire detections are raised to CRITICAL in the application record.

**Q: What is the main limitation of the current people count?**  
A: It counts detections per frame. It can vary with occlusion, camera angle, image quality, model confidence, and repeated people across frames. It is not a verified occupancy sensor.

**Q: Is the trained model included?**  
A: Model paths are configured, and training/evaluation scripts are included. The fire/smoke checkpoint is intentionally excluded from normal source control. A compatible model file must be supplied locally or downloaded from a configured private model repository.

**Q: How would you evaluate the AI?**  
A: Use a held-out, labelled dataset representative of the target camera conditions; report per-class precision, recall, F1, and confusion matrix, and tune confidence thresholds on validation data. Test varied lighting, smoke-like steam/dust, occlusion, distance, and camera angles. The current project includes an Ultralytics validation script, but a safety claim would require much broader validation and independent review.

### Backend, persistence, and frontend

**Q: What does the backend contribute beyond forwarding requests?**  
A: It validates and coordinates workflows, maps camera IDs to map nodes, calls the AI/map services, persists MongoDB records, creates alerts, handles graph restore, and broadcasts real-time updates.

**Q: What is stored in MongoDB?**  
A: Building metadata and graph data, camera records, detection results, alerts, and route history. The uploaded camera image itself is forwarded in memory and not stored by the analysis controller.

**Q: How are browser camera frames made?**  
A: The browser requests permission with `getUserMedia`, draws the video frame into a canvas, encodes JPEG, then posts it. The browser must be in a secure context for camera APIs outside local development, and the user must grant permission.

**Q: How are alerts dismissed?**  
A: The UI calls the alert PATCH endpoint, which marks the Mongo record resolved with a timestamp. “Clear all” marks all active alerts resolved. This retains history instead of deleting alert records.

**Q: How does the map remain after refresh?**  
A: The browser remembers the active map ID in `localStorage`; the backend stores graph data in MongoDB. On reload the frontend requests the saved map ID and the backend can restore the graph into map-service memory.

### Design decisions, limits, and future work

**Q: Why MongoDB/Mongoose?**  
A: Building graph data is nested and can vary between CAD, demo, and image maps. MongoDB's document model allows the graph to be stored as a mixed object alongside typed metadata and separate detection/alert/route collections. A relational database could also work but would need a more normalized graph schema.

**Q: What would you improve first?**  
A: Add automated tests for end-to-end map-to-analysis-to-reroute flows; improve camera/node and occupancy calibration; add model evaluation data and temporal tracking; strengthen API input validation, authentication, authorization, and upload limits; add service observability and retries; and validate routing against surveyed buildings and expert safety requirements.

**Q: Can this be used in an actual emergency?**  
A: No. It is an academic prototype. The map geometry may be incomplete, image inference can be wrong, density and risk thresholds are heuristics, and the system has no certification or guarantees. A real deployment needs expert-designed safety procedures, validated sensors/models, redundancy, security, and regulatory approval.

## 10. Important limitations to volunteer honestly

1. **Not life-safety certified.** Risk weights, density bands, route strategies, and visual alerts are prototypes.
2. **Map correctness depends on inputs.** DXF interpretation depends on supported entities/layer naming and heuristic proximity. Image maps depend on manual annotation.
3. **No unique-person tracking.** Per-frame detections are not persistent identities or a reliable people-flow count.
4. **Inference is fallible.** Fire/smoke/person accuracy depends on checkpoint quality, validation data, perspective, lighting, occlusion, and thresholds.
5. **Distance units are not calibrated.** CAD coordinates are normalized for display and image-plan coordinates use a 1200×800 canvas. The dashboard currently formats route cost/distance with an `m` suffix, but the project does not establish a real-world scale for every map. Do not present those values as surveyed meters without calibration.
6. **Memory-backed routing.** The map service uses an in-memory graph store; backend Mongo persistence and restore mitigate restarts but do not make the map service itself durable or horizontally coordinated.
7. **No user authentication in this prototype.** Do not expose it with private building plans or sensitive images without adding security controls.
8. **Service dependencies can fail.** Backend health reports AI/map service state; users still need the services, database, correct ports, models, and environment variables running.

## 11. Five-minute presentation structure

1. **Problem and scope (30 sec):** Explain the decision-support prototype and its safety boundary.
2. **Architecture (60 sec):** Point to frontend, Express backend, AI service, map service, MongoDB, and Socket.IO.
3. **Map workflow (60 sec):** Show a plan, annotated graph with camera locations on supported areas, and route. Explain DXF heuristic vs manual image annotation.
4. **Analysis workflow (60 sec):** Upload an image/show a webcam frame; explain detector output, density, risk weights, persistence, and alerts.
5. **Routing (60 sec):** Explain graph nodes/edges, A*, risk-weighted costs, blocked critical hazards, and reroute fallback.
6. **Testing and limitations (60 sec):** Mention test locations and be clear about model/data dependencies, per-frame people counting, and prototype-only risk rules.
7. **Future work (30 sec):** Prioritize empirical model validation, occupancy tracking, better CAD extraction, security, and expert review.

## 12. Quick revision sheet

- **Frontend entry:** `frontend/src/main.jsx` → `App.jsx` → `Dashboard.jsx`.
- **Frontend state/workflows:** `frontend/src/hooks/useEvacSystem.js`.
- **Browser API and socket:** `frontend/src/services/api.js`, `frontend/src/services/socket.js`.
- **Backend entry:** `backend/src/app.js` → route modules → controllers.
- **Service bridge:** `backend/src/services/external.service.js`.
- **Map parsing:** `map-service/app/parsers/dxf_parser.py` → `graph/builder.py`.
- **Routing:** `map-service/app/routing/hazard_mapper.py` → `astar.py`.
- **AI pipeline:** `ai-service/app/api/routes.py` → `analysis/analyzer.py` → detectors → density/risk.
- **Persistence:** `backend/src/models/*.js` and MongoDB; map-service graph is an in-memory working copy.
- **Live updates:** backend Socket.IO `alert` and `stateUpdate` events → frontend hook.
- **Prototype risk:** smoke 30, fire 60; bands 0–25/26–50/51–75/76–100. Backend promotes detected fire to CRITICAL; smoke-only remains MODERATE with WARNING alert severity. Do not describe as a certified standard.
- **Most important limit:** the dashboard visualizes decisions based on fallible models and user-supplied maps; it is not a real emergency authority.

## 13. Demo checklist before an interview

- Start Docker/MongoDB and all four application services; check `/api/ai/health` from the backend.
- Confirm both AI model files are available and the AI service starts without model-load errors.
- Load the demo map and calculate a route.
- Create or load an image plan; verify at least one room-to-exit path and camera assignments across supported area types.
- Upload a representative sample image and explain the returned boxes, counts, density, and risk fields.
- Run a smoke/fire simulation, point out the affected node, alert, and route behavior, then reset hazards.
- Explain how to tell simulated records from camera-derived records.
- Avoid presenting the prototype as a certified or reliable emergency response system.
