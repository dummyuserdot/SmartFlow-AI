# SmartFlow AI — Fixes & Improvements Changelog

Summary of all surgical modifications applied during the audit remediation phase:

### Security & Authentication
- **`server/auth.ts`**: Replaced static fallback session secret with `randomBytes(32).toString('hex')` when `AUTH_SECRET` is omitted.
- **`.env.example`**: Cleared literal secret placeholder values to empty key stubs (`GEMINI_API_KEY=`, `AUTH_SECRET=`, `ADMIN_PASSWORD=`).
- **`server.ts`**: Removed unauthenticated `express.static('/uploads')` mount.
- **`server/routes.ts`**:
  - Added dual extension (`ALLOWED_EXT`) + MIME (`ALLOWED_MIME`) allowlist in `multer`.
  - Removed `demoResetCode` leak from `POST /api/auth/forgot-password` and added per-IP throttling (`429`).
  - Added `GET /api/videos/:id/stream` gated by `requireAuth`, `path.basename` path confinement inside `uploadsDir`, and `X-Content-Type-Options: nosniff`.
  - Added `ALLOWED_SETTINGS_KEYS` allowlist on `PUT /api/settings`.
  - Added admin password reset endpoint `PATCH /api/users/:id/password`.
- **`src/lib/api.ts`**: Moved auth token & user storage from `localStorage` into JS module memory (`inMemoryToken`, `inMemoryUser`) and added `fetchAuthorizedBlobUrl(url)`.
- **`src/pages/LoginPage.tsx`**: Removed client expectation for `demoResetCode` auto-fill.

### Backend Validation & Performance
- **`server/weather.ts`**: Added 5-minute TTL `weatherCache` around Open-Meteo requests (`1,243.8ms -> 4.6ms` warm latency).
- **`server/routes.ts`**:
  - Added `409` duplicate road ID check on `POST /api/roads`.
  - Validated `status` enum on `POST /api/videos/:id/process`.
  - Validated `cameraId` existence (`404`) on `POST /api/cv/analyze-frame`.
  - Validated finite non-negative approach metrics (`400`) on `POST /api/signals/simulate`.
  - Added `GET /api/weather/history`.

### Frontend Reliability, Performance & Mobile Responsiveness
- **`src/App.tsx`**: Lazy-loaded all 15 authenticated pages via `React.lazy` + `Suspense` (cut initial JS bundle from `1,550.99 kB` to `471.10 kB`).
- **`src/components/Layout.tsx`**: Deduplicated sidebar JSX (`renderSidebarContent(isMobile)`), added `min-w-0` responsive protection, increased `Sign Out` touch height.
- **`src/pages/VideoProcessingPage.tsx`**: Switched playback to `fetchAuthorizedBlobUrl` + `URL.revokeObjectURL` cleanup, cleaned up tracking `setInterval` on unmount, eliminated stale `fps` closure bug, distinguished paused vs `video.ended`, wired `/api/settings` confidence/classes, and fixed `320px`/`360px` overflow.
- **`src/pages/LiveMonitoringPage.tsx`**: Wired `/api/settings` confidence/classes and removed hardcoded `+ 35ms` offset from `processingFps`.
- **`src/pages/ReportsPage.tsx`**: Lazy-loaded `jsPDF` (`import('jspdf')`), validated CSV `resp.ok`, wrapped PDF text via `doc.splitTextToSize`, added `error` banner, and wrapped mobile filters/buttons.
- **`src/pages/AnalyticsPage.tsx`**: Added `/api/weather/history` table & error state.
- **`src/pages/UsersPage.tsx`**: Added inline Admin **Reset Password** UI, error/success states, and larger action buttons.
- **`src/pages/DashboardPage.tsx`, `DetectionsPage.tsx`, `SystemHealthPage.tsx`, `PredictionPage.tsx`, `RiskAnalysisPage.tsx`, `SignalOptimizationPage.tsx`, `TrafficMapPage.tsx`, `AlertsPage.tsx`, `ProfileSettingsPage.tsx`**: Eliminated all `320px`–`430px` horizontal overflows, added `role="alert"` error banners, and bumped small touch targets (`>= 32px`).

### AI / DevOps & Tests
- **`ai_engine/prediction/train_model.py`**: Added `Path(model_out).parent.mkdir(parents=True, exist_ok=True)` before `joblib.dump`.
- **`Dockerfile` & `ai_engine/requirements.txt`**: Created missing deployment files referenced by `docker-compose.yml` and academic documentation.
- **`server/api.test.ts`**: Expanded integration test suite from 1 to 4 tests covering password reset non-disclosure, unauthenticated stream blocking, RBAC `403`, settings allowlist, and validation guards.
