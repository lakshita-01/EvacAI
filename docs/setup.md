# Local Setup Guide

The repository root is the folder containing `start-local.ps1`, `backend/`, `frontend/`, `ai-service/`, and `map-service/`.

## Requirements

- Windows PowerShell for the included launcher scripts
- Node.js 20 or newer and npm
- Python 3.11 or newer
- Docker Desktop (used to start MongoDB when it is not already running)

## Recommended setup

From the repository root:

```powershell
Set-Location .\backend
npm ci
if (-not (Test-Path .env)) { Copy-Item .env.example .env }

Set-Location ..\frontend
npm ci

Set-Location ..
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r .\ai-service\requirements.txt
python -m pip install -r .\map-service\requirements.txt
```

Place the configured model files at:

- `ai-service/models/person/yolo26n.pt`
- `ai-service/models/fire_smoke/best.pt`

The fire/smoke checkpoint is excluded from normal source control. `ai-service/training/train_fire_smoke.py` is provided to train a checkpoint from an available labelled dataset; training is not required if a compatible model file is supplied.

Start Docker Desktop, then run from the repository root:

```powershell
.\start-local.ps1
```

The script checks Node/Python dependencies, checks MongoDB and starts the Compose database if required, then starts map service, AI service, backend, and frontend with health checks. It opens the dashboard at [http://localhost:5173](http://localhost:5173). Logs and the launcher's process record are stored under `%LOCALAPPDATA%\EvacAI`.

Stop the services started by the launcher with:

```powershell
.\stop-local.ps1
```

MongoDB is intentionally left running so saved data remains available. See the root [`README.md`](../README.md) for environment variables, deployment, and limitations.

## Manual service startup

Use separate terminals, starting each from the repository root. Start MongoDB first, for example with `docker compose up -d` from the repository root, then run:

```powershell
# Terminal 1: map service
Set-Location .
.\.venv\Scripts\Activate.ps1
Set-Location .\map-service
python -m uvicorn app.main:app --reload --port 8001

# Terminal 2: AI service
Set-Location .
.\.venv\Scripts\Activate.ps1
Set-Location .\ai-service
python -m uvicorn app.main:app --reload --port 8000

# Terminal 3: backend
Set-Location .\backend
npm run dev

# Terminal 4: frontend
Set-Location .\frontend
npm run dev
```

Local defaults are `8001` for the map service, `8000` for the AI service, `3001` for the backend, and `5173` for the frontend. The Vite development server proxies `/api` to the backend. Backend connections are configured in `backend/.env`, using the keys in [`.env.example`](../backend/.env.example).

Health pages:

- Backend: [http://localhost:3001/](http://localhost:3001/)
- AI service: [http://localhost:8000/api/health](http://localhost:8000/api/health)
- Map service: [http://localhost:8001/api/health](http://localhost:8001/api/health)
- Dashboard: [http://localhost:5173](http://localhost:5173)

## Map persistence

The map service keeps its active graphs in memory. The backend stores saved building graph data in MongoDB and restores a graph when a saved map is requested after the map service restarts. The browser stores the active map ID in `localStorage`.

## Test commands

Run only the tests relevant to the change you are checking:

```powershell
# Backend
Set-Location .\backend
npm test

# Map service
Set-Location ..\map-service
python -m pytest tests -v

# AI analysis without loading the custom fire/smoke model
Set-Location ..\ai-service
python -m pytest tests\test_model_assets.py tests\test_person.py tests\test_analysis.py -v

# Frontend production build
Set-Location ..\frontend
npm run build
```
