# SmartFlow AI — AI / ML & Computer Vision Audit

## 1. Architecture Separation (Production TypeScript Engine vs. Python Reference Pipeline)
SmartFlow AI contains two parallel AI/CV implementations:
1. **Runtime TypeScript Engines (`src/engine/`, `src/cv/`)**: Executed directly by the Node.js server (`server/routes.ts`) and browser CV overlay (`LiveMonitoringPage`, `VideoProcessingPage`).
2. **Modular Python Reference Pipeline (`ai_engine/`)**: 7 standalone Python modules covering Ultralytics YOLO detection, Kalman/ByteTrack tracking, virtual line crossing, PCU lane density estimation, Random Forest / XGBoost training, PyTorch LSTM forecasting, and FastAPI/adaptive signal optimization.

## 2. Computer Vision Pipeline Audit
- **Detector (`src/cv/videoProcessor.ts`)**:
  - `FrameMotionVehicleDetector` runs real pixel-level adaptive EMA background subtraction (`alpha = 0.04`, `160x90` offscreen grayscale buffer) + 4-connected component bounding-box extraction on uploaded `<video>` streams.
  - `SimulatedTrafficScene` renders deterministic multi-lane traffic animations clearly labeled `Simulated Feed` in the UI for environments without hardware CCTV.
  - *Fixes Applied*: Wired `VideoProcessingPage` and `LiveMonitoringPage` to read `/api/settings` (`confidence_threshold`, `supported_classes`), removed the artificial `+ 35ms` offset from `processingFps` in `LiveMonitoringPage`, fixed stale `videoMetrics.fps` closure & interval leak in `VideoProcessingPage`, and distinguished paused vs. `video.ended` states.
- **Tracker & Virtual Counting Line (`src/engine/tracker.ts`)**:
  - Two-stage high/low confidence IoU + velocity prediction association (`MultiObjectVehicleTracker`), retaining lost tracks briefly before expiration and firing deduplicated `CountEvent`s via segment intersection math (`lineSegmentIntersect`). Verified via `src/engine/engine.test.ts` (occlusion ID retention + zero double-counting).
- **Server-Side Vision AI (`server/vision.ts`)**:
  - Calls `@google/genai` server-side only (never in client bundle) and returns structured JSON bounding boxes + classes. Validates `cameraId` existence (`404`) before saving detections (`server/routes.ts:921-928`). Fails cleanly (`502`) when `GEMINI_API_KEY` is unconfigured.

## 3. Machine Learning Prediction Audit
- **Implementation (`src/engine/mlPredictor.ts`, `server/routes.ts:1045-1116`)**:
  - Supports `random_forest` (decision stump ensemble), `xgboost` (residual gradient-boosted regression), and `lstm_sequence` (autoregressive lag sequence forecaster) over `5`, `15`, and `30` minute horizons.
  - Enforces chronological `70%` train / `30%` validation split with **no random shuffling** (preventing temporal data leakage) and outputs genuine `MAE`, `RMSE`, and `R²`.
  - **Baseline Data Guard**: Explicitly refuses to fabricate accuracy scores when fewer than `24` chronological observations exist (`baseline_insufficient_data`).
- **Python ML Reference (`ai_engine/prediction/train_model.py`, `lstm_model.py`)**:
  - Uses `hour_sin`, `hour_cos`, `dow`, `lag_1..3`, `rolling_mean_3`, `avg_speed_kmh`, `density_pct` with chronological `80/20` split.
  - *Fix Applied*: Added `Path(model_out).parent.mkdir(parents=True, exist_ok=True)` before `joblib.dump(xgb, out_path)` (`ai_engine/prediction/train_model.py:58-60`) so fresh runs do not crash on a missing `trained_models/` directory.
  - *Honest Status*: Because `torch`, `ultralytics`, `cv2`, `pandas`, `scikit-learn`, and `xgboost` are `NOT_INSTALLED` in the container, runtime accuracy/throughput of `ai_engine/` is **`NOT TESTED`**. All 7 `.py` modules pass `python3 -m py_compile`.

## 4. Risk Analysis & Adaptive Signal Optimization Audit
- **Trajectory Risk Analyzer (`src/engine/riskAnalyzer.ts`)**: Evaluates `wrong_way`, `braking_proxy`, `lane_drift`, and `ttc_proximity`. Explicitly annotates `calibrated_speed = 0` when homography calibration is absent so pixel-space speeds are never misrepresented as real-world km/h.
- **Adaptive Signal Optimizer (`src/engine/signalOptimizer.ts`)**: Enforces `minGreen = 12s`, `maxGreen = 60s`, and anti-starvation priority boost when approach wait reaches `>= 90s`. Discrete-time comparison simulation beats fixed-time baseline on skewed intersection demand (`engine.test.ts` pass).
