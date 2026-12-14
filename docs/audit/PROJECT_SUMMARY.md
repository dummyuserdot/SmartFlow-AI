# SmartFlow AI — Project Summary

## 1. Project Identity
- **Project Name**: SmartFlow AI — Intelligent Traffic Management, Vehicle Detection, Congestion Prediction & Adaptive Signal Control
- **Stack Mode**: Dual-implementation repository:
  1. **Primary Running Application**: React 19 + TypeScript + Vite SPA frontend served by a Node.js + Express 4 + `ws` WebSocket + Node built-in `node:sqlite` backend (`server.ts`, `server/`, `src/`).
  2. **Reference Python AI/FastAPI Modules**: Standalone modular reference pipeline in `ai_engine/` (`PyTorch`, `Ultralytics YOLO`, `OpenCV`, `Random Forest`, `XGBoost`, `LSTM`, `FastAPI`, `SQLAlchemy`, `SUMO` config). *Note: Python ML/CV runtime dependencies are not installed in the container, and `ai_engine/` is not bridged to the running Node server.*

## 2. Main Purpose & Problem Statement
Urban intersections with fixed-time traffic controllers suffer avoidable queuing, excess idle delay, and poor corridor throughput when directional demand shifts dynamically. SmartFlow AI addresses this by providing an integrated traffic operations control center that:
- Tracks and counts vehicles per lane without duplicate counting using IoU + velocity prediction tracking and virtual stop-bar crossing lines.
- Computes multi-factor PCU-weighted lane density and congestion severity levels (`Normal`, `Slow`, `Heavy`, `Severe`).
- Forecasts short-horizon traffic volume (`5`, `15`, `30` min) with chronological train/test evaluation.
- Flags behavioral risk indicators (`braking_proxy`, `lane_drift`, `ttc_proximity`, `wrong_way`) with explicit camera calibration honesty.
- Recommends fairness-constrained adaptive signal splits and compares fixed-time vs. adaptive performance in a discrete-time intersection simulator.

## 3. Architecture Overview
- **Frontend (`src/`)**: React 19 + TypeScript + Tailwind CSS v4 (`@tailwindcss/vite`), Lucide icons, Recharts data visualizations, lazy-loaded `jsPDF` report export (`ReportsPage.tsx`), and an in-browser CV/ML engine (`src/engine/` + `src/cv/videoProcessor.ts`). All 15 authenticated pages use `React.lazy` code-splitting (`src/App.tsx`).
- **Backend (`server.ts`, `server/`)**: Express HTTP server with REST API (`/api/*`), dual WebSocket channels (`/ws/traffic`, `/ws/alerts`), `multer` video upload handling (`100 MB` limit), Open-Meteo weather integration with a 5-minute TTL cache (`server/weather.ts`), server-side `@google/genai` Vision inspection (`server/vision.ts`), and `scrypt` + HMAC-SHA256 session authentication (`server/auth.ts`).
- **Database (`server/db.ts`)**: SQLite (`node:sqlite` `DatabaseSync` with WAL mode and `PRAGMA foreign_keys = ON`), defining 14 normalized tables including `users`, `sessions`, `roles`, `roads`, `cameras`, `video_jobs`, `traffic_measurements`, `vehicle_detection_events`, `vehicle_count_events`, `congestion_events`, `risk_events`, `prediction_results`, `signal_recommendations`, `signal_simulations`, `alerts`, `weather_observations`, `system_settings`, `system_logs`, `password_resets`, and `vehicle_tracking_sessions`.
- **AI / ML / CV Engines**:
  - *In-App TypeScript Engines (`src/engine/`, `src/cv/`)*: Adaptive EMA background subtraction (`FrameMotionVehicleDetector`), deterministic multi-lane simulator (`SimulatedTrafficScene`), two-stage ByteTrack-inspired tracker (`MultiObjectVehicleTracker`), PCU density analyzer (`analyzeLaneDensity`), chronological Random Forest / XGBoost / AR-LSTM predictor (`runTrafficPrediction`), trajectory risk analyzer (`analyzeTrafficRiskIndicators`), and fairness-constrained signal optimizer (`recommendAdaptiveSignalTiming`, `runSignalComparisonSimulation`).
  - *Python Reference Pipeline (`ai_engine/`)*: Modular YOLO detector, Kalman/ByteTrack tracker, line counter, lane density estimator, RF/XGBoost/LSTM trainers, and signal optimizer.

## 4. User Roles & Permissions
| Role | Capabilities |
|---|---|
| `admin` | Full access: user provisioning/role updates/password resets, road/camera creation & deletion, settings configuration (`confidence_threshold`, `supported_classes`, `registration_enabled`), video processing, alert resolution, predictions, signal simulation, and exports. |
| `operator` | Operational control: live CV tracking & telemetry ingestion, camera additions/updates, video uploads/processing, Vision AI inspection, alert resolution, predictions, simulations, and exports. |
| `analyst` | Read-only operations + safe modeling: view dashboards/maps/detections/health, run ML predictions and signal simulations, export CSV/PDF reports, change own password. Blocked (`403`) from user, settings, camera, video upload, and alert resolution mutations. |

## 5. End-to-End Data Flow
1. **Input**: Users either upload traffic videos (`POST /api/videos/upload`), run live tracking on simulated/demo camera feeds (`LiveMonitoringPage`), or trigger server-side Vision AI frame inspection (`POST /api/cv/analyze-frame`).
2. **Detection & Tracking**: `FrameMotionVehicleDetector` (or `SimulatedTrafficScene`) produces normalized bounding boxes -> `MultiObjectVehicleTracker` assigns persistent `#trackId`s via predicted motion + IoU matching and fires deduplicated `CountEvent`s when centroids cross virtual counting lines.
3. **Density & Risk**: Vehicle counts + classes compute PCU load, occupancy percentage, congestion severity, and trajectory risk proxies.
4. **Persistence & Real-Time Broadcast**: `POST /api/cv/ingest` stores detections, crossings, density snapshots, congestion episodes, and risk alerts inside a SQLite transaction and broadcasts updates over `/ws/traffic` and `/ws/alerts`.
5. **Prediction & Optimization**: Historical `traffic_measurements` feed `POST /api/predictions/run` (with `<24` row baseline guard) and `GET /api/signals/recommendations` / `POST /api/signals/simulate`.

## 6. Current Status, Limitations & Next Steps
- **Implemented & Verified**: Complete full-stack web platform with SQLite persistence, RBAC auth, WebSockets, 15 functional operational views, browser CV motion tracker, chronological ML evaluation, signal simulation, Open-Meteo weather caching, CSV/PDF exports, and responsive 320px–1920px UI.
- **Limitations**:
  - `ai_engine/` Python services and `Dockerfile` are standalone reference/deployment artifacts; Python ML/CV packages (`torch`, `ultralytics`, `cv2`, `xgboost`, `fastapi`) are not installed inside the Node container runtime.
  - External RTSP hardware streams cannot connect inside an isolated web sandbox and are honestly reported as `offline` (`LiveMonitoringPage`, `CamerasPage`) rather than simulated as live CCTV.
  - Gemini Vision (`POST /api/cv/analyze-frame`) requires `GEMINI_API_KEY` to be configured in environment secrets; otherwise it returns an explicit HTTP `502` configuration error.
  - Speed & braking indicators without camera homography calibration are explicitly flagged as pixel-space proxies (`calibrated_speed = 0`).
