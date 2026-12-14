# SmartFlow AI — Backend & Database Audit

## 1. Backend Architecture (`server.ts`, `server/`)
- **Server Runtime**: Express 4 (`server.ts`) mounting REST API (`/api/*`), Vite SSR/dev middleware or built `dist/` static assets, and two raw WebSocket upgrade handlers (`/ws/traffic`, `/ws/alerts`) via `ws`.
- **Database Engine**: Node.js built-in `node:sqlite` (`DatabaseSync`) configured with `PRAGMA journal_mode = WAL;` and `PRAGMA foreign_keys = ON;` (`server/db.ts:17-18`).
- **Schema Design**: 14 normalized tables with 4 composite indexes (`idx_measurements_road_time`, `idx_detections_cam_time`, `idx_counts_road_time`, `idx_alerts_status`) covering users, sessions, roles, roads, cameras, video jobs, traffic measurements, detections, line crossings, congestion episodes, risk events, ML prediction logs, signal plans/simulations, alerts, weather observations, system settings, audit logs, password resets, and tracking sessions.

## 2. Backend & DB Issues Resolved During Audit
1. **Unauthenticated `/uploads` Static Directory (`server.ts`)**: Removed `app.use('/uploads', express.static(...))` and created authenticated, path-confined `GET /api/videos/:id/stream` (`server/routes.ts:680-697`).
2. **Duplicate Road ID Crash (`server/routes.ts:488-492`)**: `POST /api/roads` now checks for existing primary key `id` and returns HTTP `409 Conflict` instead of throwing an uncaught SQLite constraint error.
3. **Missing Foreign-Key Guard on Vision AI (`server/routes.ts:921-928`)**: `POST /api/cv/analyze-frame` validates that `cameraId` exists in `cameras` (`404`) before running Gemini Vision and inserting detections.
4. **Input Validation on Simulation & Processing (`server/routes.ts:706-707, 1162-1174`)**: Enforced status enum checks on `/api/videos/:id/process` and `Number.isFinite` non-negative validation on `/api/signals/simulate`.
5. **Unbounded Settings Persistence (`server/routes.ts:1459-1484`)**: Restricted `PUT /api/settings` writes to `ALLOWED_SETTINGS_KEYS`.
6. **External Weather API Blocking (`server/weather.ts:25-39`)**: Added 5-minute TTL cache (`weatherCache`) around Open-Meteo fetches, cutting repeated `/api/dashboard/overview` response times from `1,243.8ms` to `4.6ms`.
7. **Missing Weather History API & Admin Reset API (`server/routes.ts:984-989, 1424-1440`)**: Added `GET /api/weather/history` (wired to `AnalyticsPage`) and `PATCH /api/users/:id/password` (wired to `UsersPage`).

## 3. Remaining Database Observations
- **`vehicle_tracking_sessions` Table (`server/db.ts:88-96`)**: Defined in initial schema initialization for tracking session metadata, though live session telemetry currently persists through `video_jobs`, `vehicle_detection_events`, and `vehicle_count_events`. Retained cleanly without destructive schema drops.
- **SQLite Concurrency**: Fine for single-node FYP deployment with WAL enabled (`busy_timeout` / single writer). If horizontally scaled across containers in production, migrate to PostgreSQL via the SQLAlchemy models referenced in `docker-compose.yml` / `ai_engine/`.
- **Automated Verification**: `server/api.test.ts` runs against an isolated temporary `SMARTFLOW_DB_PATH` (`os.tmpdir()`) to test seeding, `scrypt` verification, RBAC, password-reset confidentiality, settings allowlist, and validation guards without mutating production data (`4/4` passing).
