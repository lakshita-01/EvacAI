# Map Service

FastAPI service for DXF parsing, image-map graph storage, hazard mapping, and evacuation routing. It runs on port `8001` locally.

## Start locally

```powershell
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --reload --port 8001
```

Run these commands from `map-service/`. The service keeps map graphs in process memory. The Node backend stores saved graphs in MongoDB and restores a graph through `/api/maps/restore` when a saved map is requested after a restart.

## Endpoints

All API endpoints use the `/api` prefix.

| Method and path | Purpose |
| --- | --- |
| `GET /api/health` | Health check |
| `GET /api/maps/demo` | Load the demo graph |
| `POST /api/maps/upload` | Parse an uploaded DXF |
| `POST /api/maps/draft` | Create a manually annotated image map |
| `PUT /api/maps/{map_id}/draft` | Update an image map graph |
| `GET /api/maps/{map_id}` | Retrieve a graph |
| `GET /api/maps/{map_id}/graph` | Retrieve nodes, edges, and exits |
| `POST /api/maps/restore` | Restore a saved `mapData` graph |
| `POST /api/routes/calculate` | Find a route from `startNode` to a reachable exit |
| `POST /api/routes/reroute` | Apply a hazard and calculate a new route or per-room assignments |
| `POST /api/routes/reset-hazard` | Clear a hazard on one node and its incident edges |
| `POST /api/routes/reset-all` | Clear all hazards on a map |

## Routing behavior

The graph contains room, corridor, door, junction, stair, and exit nodes connected by weighted edges. A* is used for ordinary routing; Dijkstra can be selected for a route request. Moderate or higher hazards block the marked node and adjacent edges.

- A room fire uses the affected room as the evacuation origin.
- A hazard at an exit, stair, corridor, or junction creates a route assignment for each room.
- Safe exits are preferred. Stairs are used for a room only when it cannot reach a safe exit. Assignment favors unused exits and routes with fewer shared edges when possible.
- Maps must have a connected graph. For image plans, review the automatically suggested door connections and correct them in the editor before relying on a route.

## Demo graph

`app/graph/builder.py` defines the demo map with rooms, corridors, a junction, stairs, and two exits. Load it at `GET /api/maps/demo`; no DXF upload is needed.

## Tests

```powershell
python -m pytest tests -v
```
