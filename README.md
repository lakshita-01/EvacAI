# Evac-AI

An academic prototype for visualizing building hazards and evacuation routes. Evac-AI combines floor-plan maps, hazard simulations, AI-assisted image analysis, and route planning in a web dashboard.

> **Safety notice:** Evac-AI is a prototype for demonstration and decision-support research. It is not certified for real emergency response. Do not rely on it as a replacement for approved evacuation plans or safety professionals.

## Features

- Import DXF floor plans or upload PNG/JPG plans, then mark rooms, corridors, doors, stairs, exits, connections, and walls on image plans. Rooms attach to nearby doors, and door nodes form the automatic connection network.
- Choose camera locations in marked rooms, corridors, junctions, exits, or stairs. Edit saved image-based maps later to add, rename, change, or remove areas, camera assignments, and connections.
- Save uploaded map data in MongoDB and restore the active map after a page refresh. The map service reloads saved graphs when needed.
- Simulate fire, smoke, crowding, blocked areas, and custom-severity hazards.
- Visualize hazards, alerts, and evacuation routes on the selected map.
- Reroute from an affected room through connected doors to a reachable safe exit; use a safe stair only if no exit route is available.
- A room fire starts evacuation at that room. A hazard at an exit, stair, corridor, or junction calculates a route for every room toward safe exits, preferring distinct exits and paths where the map allows.
- Analyze an uploaded image for a selected camera, or send periodic webcam frames from a live feed, to estimate people and detect fire or smoke.
- Show analysis and hazard alerts in dismissible notifications. Moderate and higher risk states receive stronger emergency styling; a high-risk state can play the emergency alarm when sound is enabled.
- Zoom the floor map from 67% to 200%.

For a detailed architecture walkthrough, file-by-file guide, and viva/interview practice questions, see [`docs/VIVA_INTERVIEW_GUIDE.md`](./docs/VIVA_INTERVIEW_GUIDE.md).

## Dashboard workflow

1. Import a DXF, PNG, or JPG floor plan. For an image plan, mark the areas and exits, connect walkable areas, draw walls, and select camera locations.
2. Save the map. After a refresh, the app restores the last active map in that browser; saved map data is kept in MongoDB.
3. Select a camera to upload a still image for analysis or start a live webcam feed. The AI service returns people counts, fire/smoke detections, and a risk score. Analysis banners close automatically after 10 seconds and can also be dismissed manually.
4. Review alerts and any route update on the map. Use the map editor to update an image-based floor plan as rooms, exits, or connections change.

The current prototype risk heuristic assigns 30 points to smoke and 60 to fire. Scores map to LOW (0–25), MODERATE (26–50), HIGH (51–75), and CRITICAL (76–100); combined signals are capped at 100. Smoke-only analysis and smoke simulations are MODERATE, and smoke alerts use WARNING severity. Fire detections are treated as CRITICAL by the backend. These thresholds and weights are demonstration settings, not an approved fire-safety standard.

## Architecture

| Service | Technology | Local port | Responsibility |
| --- | --- | ---: | --- |
| `frontend` | React, Vite | 5173 | Dashboard, maps, simulations, and alerts |
| `backend` | Node.js, Express, Socket.IO, MongoDB | 3001 | API, persistence, and service coordination |
| `map-service` | Python, FastAPI | 8001 | Floor-plan processing, building graphs, and routing |
| `ai-service` | Python, FastAPI, Ultralytics | 8000 | Person and fire/smoke image analysis |

## Requirements

- Windows with PowerShell (the included helper scripts are PowerShell scripts)
- Node.js 20+
- Python 3.11+
- Docker Desktop for local MongoDB

## Run locally

Run these commands from the repository root:

```powershell
# Install Node.js dependencies
Set-Location .\backend
npm ci
if (-not (Test-Path .env)) {
    Copy-Item .env.example .env
}

Set-Location ..\frontend
npm ci

# Install Python dependencies in a virtual environment
Set-Location ..
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r .\ai-service\requirements.txt
python -m pip install -r .\map-service\requirements.txt
```

Start Docker Desktop, then start the application:

```powershell
.\start-local.ps1
```

Open [http://localhost:5173](http://localhost:5173). The script starts MongoDB if it is not already available and launches the four application services. Logs are written to `%LOCALAPPDATA%\EvacAI\logs`.

Stop the application services with:

```powershell
.\stop-local.ps1
```

MongoDB remains running so local data is preserved. Docker Compose configuration is in [`docker-compose.yml`](./docker-compose.yml).

### Local configuration

The backend reads its settings from `backend/.env`; a starter file is provided at [`backend/.env.example`](./backend/.env.example). Keep `.env` files and credentials out of Git.

| Variable | Purpose | Local default |
| --- | --- | --- |
| `PORT` | Backend HTTP port | `3001` |
| `MONGO_URI` | MongoDB connection string | `mongodb://127.0.0.1:27017/evacai` |
| `AI_SERVICE_URL` | AI service base URL | `http://127.0.0.1:8000` |
| `AI_ANALYSIS_TIMEOUT_MS` | Maximum wait for one AI image analysis (hosted model startup may be slow) | `300000` (5 minutes) |
| `MAP_SERVICE_URL` | Map service base URL | `http://127.0.0.1:8001` |

## AI model files

The AI service loads both model files when it starts. Restart it after changing model files or AI scoring settings so the running process loads the updated configuration:

- `ai-service/models/person/yolo26n.pt`
- `ai-service/models/fire_smoke/best.pt`

The custom fire/smoke model is excluded by `.gitignore`. For Hugging Face deployment, keep both model files in a private Hugging Face model repository and configure the Space with `HF_MODEL_REPO_ID` and a read-only `HF_TOKEN` secret. See [`ai-service/README.md`](./ai-service/README.md) for the required repository paths.

If you instead put the custom model in a **private source repository**, add it explicitly:

```powershell
git add -f ai-service/models/fire_smoke/best.pt
```

Do not force-add model weights to a public repository.

## Tests and build

Run each command from the repository root:

```powershell
Set-Location .\backend
npm test

Set-Location ..\map-service
python -m pytest tests -v

Set-Location ..\ai-service
python -m pytest tests\test_model_assets.py tests\test_person.py tests\test_analysis.py -v

Set-Location ..\frontend
npm run build
```

The fire/smoke detector tests require the custom model file.

## Deploy

Deployment configuration is included in [`render.yaml`](./render.yaml) and [`frontend/vercel.json`](./frontend/vercel.json).

1. Create a MongoDB Atlas cluster and database user. Configure Atlas Network Access to allow the Render backend to connect. Add the Atlas URI as the `MONGO_URI` secret on Render; never put it in source control.
2. Connect the repository to Render as a Blueprint, using the repository root containing `render.yaml`. It creates free web services for the backend and map service. Set `AI_SERVICE_URL` to the Hugging Face Space base URL and `MAP_SERVICE_URL` to the map service's public Render URL.
3. Deploy the AI service as a Hugging Face Gradio Space using [`ai-service/README.md`](./ai-service/README.md). Store model weights in a private Hugging Face model repository and configure the Space's `HF_MODEL_REPO_ID` variable and `HF_TOKEN` secret.
4. Import the repository into Vercel with the project root set to `frontend`, build command `npm run build`, and output directory `dist`.
5. Add these Vercel build environment variables, replacing the host with the public Render backend URL:

   ```text
   VITE_API_URL=https://<backend-host>/api
   VITE_SOCKET_URL=https://<backend-host>
   ```

6. Deploy the frontend after the Render backend is available. Verify the backend root (`/`), `/api/ai/health`, and the deployed dashboard.

Render's free services may sleep when idle. Hugging Face Spaces may also sleep, and ZeroGPU has account usage limits. Atlas network access should be restricted as much as your hosting setup allows. This app has no user authentication. Map-service graphs are held in memory while MongoDB stores saved graph data that the backend can restore after a service restart. Treat the app as a public demo and do not upload sensitive building plans.

## Project layout

```text
.
├── ai-service/       Python AI analysis service
├── backend/          Node.js API and MongoDB integration
├── docs/             Project documentation
├── frontend/         React dashboard
├── map-service/      Floor-plan processing and route planning
├── start-local.ps1   Local service launcher with health checks
├── stop-local.ps1    Stops services started by the launcher
├── docker-compose.yml
├── render.yaml
└── best.pt           Legacy model file at repository root (not used by configured model paths)
```

## Limitations

- Image-based floor plans require operator-marked rooms, exits, connections, and walls; image upload does not automatically infer building topology.
- AI detection quality depends on model weights, training data, camera placement, and image conditions.
- Risk scoring is a prototype heuristic, not a certified safety standard.
- The map service keeps its working graph in memory; the backend restores saved graph data from MongoDB when the map is requested after a restart.
- The application has no authentication and is not designed for sensitive or production emergency use.

## License

No license file is currently included. Add a license if you intend to grant others permission to reuse or distribute this project.
