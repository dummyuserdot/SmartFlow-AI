# SmartFlow AI — Performance & Bundle Audit

## 1. Frontend Bundle Optimization (Measured `vite build`)
| Metric | Baseline (Before Fixes) | Optimized (After Fixes) | Improvement |
|---|---|---|---|
| Entry JS Chunk (`dist/assets/index-*.js`) | `1,550.99 kB` (`444.54 kB` gzip) | `471.10 kB` (`140.50 kB` gzip) | **-69.6% raw / -68.4% gzip** |
| Route-Level Code Splitting | None (eagerly imported all 15 pages + `jsPDF`) | `React.lazy` + `Suspense` across all 15 authenticated pages + dynamic `import('jspdf')` | Loaded on demand per view/export |
| Export PDF Library (`jspdf.es.min`) | Bundled inside initial entry chunk | Split into `398.51 kB` (`129.45 kB` gzip) lazy chunk | Downloaded only when exporting PDF |
| Build Duration (`2,482` modules) | `1.27 s` | `0.995 s` (`995 ms`) | Faster production build |

## 2. Backend API Latency (Measured Against `http://localhost:3000/api`)
| Endpoint | Baseline Latency | Post-Fix Latency | Notes |
|---|---|---|---|
| `GET /api/dashboard/overview` (cold Open-Meteo fetch) | `~1,217 ms` | `1,243.8 ms` (first call) | Live external Open-Meteo HTTPS lookup (`3.5s` abort timeout). |
| `GET /api/dashboard/overview` (warm 5-min TTL cache) | `~1,217 ms` | **`4.6 ms`** | **99.6% reduction** via in-memory `weatherCache` in `server/weather.ts`. |
| All other SQLite REST endpoints (15 GET routes) | `2–5 ms` | `2–5 ms` | Indexed SQLite WAL queries (`idx_measurements_road_time`, etc.). |

## 3. Runtime Memory & Resource Cleanup
- **`VideoProcessingPage.tsx`**:
  - Added `timerRef` cleanup in `useEffect` unmount so CV frame intervals never run in background after leaving the page.
  - Added `activeBlobUrlRef` + `URL.revokeObjectURL(...)` cleanup on media switch and unmount so loaded video blobs do not leak browser memory.
- **`LiveMonitoringPage.tsx`**:
  - Cleans up `window.setInterval` inside `useEffect` return hook on unmount or stop.

## 4. Non-Measured Metrics (Honest Status)
- **Lighthouse Score**: `NOT MEASURED` (Lighthouse CLI is not executed in container; real Playwright load, zero-error, and bundle metrics are reported instead).
- **Python YOLO GPU Inference FPS**: `NOT TESTED` (PyTorch / Ultralytics / CUDA runtime is not installed in this container).
