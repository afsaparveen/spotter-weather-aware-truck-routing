# Spotter — Weather-Aware Truck Routing

A React + Django application that compares up to three driving routes and evaluates weather at ETA-based checkpoints using the Spotter assessment's risk and load thresholds.

## Features
- Origin, destination, departure date/time and load weight inputs
- Up to three route alternatives from OSRM
- Weather sampling at configurable 10 / 25 / 50 mile intervals
- ETA-aware hourly weather from Open-Meteo
- Wind, rain, snow and load-aware risk classification
- Route ranking by severe miles, high miles, average risk and travel time
- Interactive Leaflet map, risk-colored checkpoint markers and 0–48 hour forecast offset

## Run locally

### 1. Backend (Python 3.10+ recommended)
```bash
cd backend
python -m venv venv
# Windows PowerShell: .\venv\Scripts\Activate.ps1
# macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
python manage.py runserver
```
Backend runs at `http://127.0.0.1:8000`.

### 2. Frontend (Node.js 20+)
Open another terminal:
```bash
cd frontend
npm install
npm run dev
```
Open the Vite URL shown in the terminal.

Optional frontend environment variable: create `frontend/.env` with `VITE_API_URL=http://127.0.0.1:8000` if the backend is hosted elsewhere.

## API
- `GET /api/health/`
- `POST /api/analyze/` — accepts route geometries, load weight, departure timestamp and checkpoint interval.

## Data providers
- Routing: OSRM demo routing service
- Geocoding: OpenStreetMap Nominatim
- Weather: Open-Meteo Forecast API
- Map tiles: OpenStreetMap

Public community endpoints are suitable for development and demos, not guaranteed production SLAs. Respect provider usage policies and configure production-grade endpoints before scaling.

## Risk rules
Risk severity at each checkpoint is the maximum of wind, rain and snow severity. Load-specific wind overrides follow the assessment. Route preference order: fewest severe miles, fewest high miles, lowest average risk, then shortest travel time. Routes containing a No Travel checkpoint are not recommended when another eligible route exists.

## Known limitations / next validation steps
- OSRM's public demo endpoint may return fewer than three alternatives depending on geography; the app displays the alternatives returned.
- Weather is sampled hourly at each checkpoint's estimated arrival hour. This is an hourly forecast, not minute-level weather.
- Public geocoding, routing and weather endpoints are rate-limited and may be unavailable temporarily.
- The 0–48 hour slider shifts the forecast departure time and re-runs the route weather analysis; it does not represent a separate animated raster weather-tile layer.
- Before submission, test routes with known severe weather, verify provider units and API responses, and deploy backend/frontend with appropriate CORS and environment configuration.
