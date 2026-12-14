# SMARTFLOW AI: Intelligent Traffic Management, Vehicle Detection, Congestion Prediction & Adaptive Signal Optimization

**Final Year Project Technical Documentation**

---

## 1. Project Abstract
Urban intersections suffer from severe commuter delays, fuel waste, and elevated collision risk under static, fixed-time traffic signal schedules. **SmartFlow AI** is a full-stack intelligent traffic operations platform integrating computer vision vehicle detection, two-stage multi-object tracking (ByteTrack), virtual counting-line deduplication, Passenger Car Unit (PCU) lane-wise density estimation, chronological machine learning traffic forecasting (Random Forest, Gradient Boosted Trees, and Sequence AR-LSTM), evidence-based trajectory risk scoring, and fairness-constrained adaptive signal timing optimization with discrete-time simulation.

## 2. Introduction
Modern metropolitan corridors rely heavily on inductive loop detectors and pre-timed signal plans that cannot adapt to asymmetrical demand surges, mixed vehicle compositions (motorcycles, buses, trucks, passenger cars), or transient lane incidents. Computer vision combined with time-series machine learning enables infrastructure-light monitoring using existing camera viewpoints.

## 3. Problem Statement
Static signal controllers allocate identical green phases regardless of real-time queue imbalances, while naive video-counting scripts suffer from identity switches and double-counting across adjacent frames. Moreover, many academic prototypes fabricate accuracy metrics, leak future timestamps into training splits, or fail to distinguish simulated feeds from live hardware cameras.

## 4. Project Objectives
1. Detect and classify road vehicles (`car`, `motorcycle`, `bus`, `truck`, `bicycle`) from uploaded videos and surveillance feeds.
2. Assign persistent tracking IDs across occlusions and prevent duplicate counting via virtual line-segment intersection.
3. Compute multi-factor lane density and congestion severity combining occupancy, PCU load, speed degradation, and queue length.
4. Train and evaluate traffic volume forecasters using strict chronological train/validation/test splits (`MAE`, `RMSE`, `R²`).
5. Identify trajectory safety risk indicators without claiming deterministic accident prediction.
6. Recommend fairness-constrained adaptive green splits and benchmark Fixed-Time vs. Adaptive performance in simulation.

## 5. Scope
- Multi-camera corridor configuration with honest connection status (`Demo Feed`, `Uploaded Video`, `Simulated Feed`, `RTSP Hardware`).
- Role-based access control (`admin`, `operator`, `analyst`) with scrypt password hashing and audit logging.
- Real-time WebSocket updates (`/ws/traffic`, `/ws/alerts`), Open-Meteo weather integration, interactive spatial corridor map, and CSV/PDF reporting.
- Strictly advisory signal recommendations (no direct actuation of physical roadside controllers).

## 6. Literature Review
1. **Redmon, J., Divvala, S., Girshick, R., & Farhadi, A. (2016).** *You Only Look Once: Unified, Real-Time Object Detection.* IEEE Conference on Computer Vision and Pattern Recognition (CVPR).
2. **Zhang, Y., Sun, P., Jiang, Y., Yu, D., Weng, F., Yuan, Z., Luo, P., Liu, W., & Wang, X. (2022).** *ByteTrack: Multi-Object Tracking by Associating Every Detection Box.* European Conference on Computer Vision (ECCV).
3. **Webster, F. V. (1958).** *Traffic Signal Settings.* Road Research Technical Paper No. 39, HMSO, London.
4. **Breiman, L. (2001).** *Random Forests.* Machine Learning, 45(1), 5–32.
5. **Chen, T., & Guestrin, C. (2016).** *XGBoost: A Scalable Tree Boosting System.* ACM SIGKDD International Conference on Knowledge Discovery and Data Mining.
6. **Hochreiter, S., & Schmidhuber, J. (1997).** *Long Short-Term Memory.* Neural Computation, 9(8), 1735–1780.

## 7. Existing System Analysis
Existing municipal systems typically use isolated fixed-time controllers (e.g., 30s uniform splits) or loop counters lacking vehicle classification and short-term forecasting. Commercial proprietary suites lack transparent evaluation metrics, open data export, or integrated fairness constraints against low-volume lane starvation.

## 8. Proposed System
SmartFlow AI unifies a real-time web control center (`React + Express + WebSockets + SQLite`) alongside modular Python CV/ML pipeline scripts (`ai_engine/`), enforcing database persistence, zero-leakage chronological evaluation, deduplicated alerting, and reproducible unit tests.

## 9. System Architecture
```mermaid
flowchart LR
  CAM[Video / Camera / Simulated Feed] --> CV[Detection & ByteTrack Tracker]
  CV --> CNT[Virtual Line Counter & Density Engine]
  CV --> RISK[Trajectory Risk Indicator Module]
  CNT --> API[Express / FastAPI REST + WebSockets]
  RISK --> API
  API --> DB[(Relational SQLite / PostgreSQL)]
  DB --> ML[Chronological ML Predictor: RF / XGBoost / AR-LSTM]
  DB --> SIG[Fairness-Constrained Signal Optimizer & Simulator]
  API --> UI[SmartFlow AI Control Center Dashboard]
```

## 10. Use Case Diagram
```mermaid
flowchart TB
  Admin((Administrator)) --> UC1[Manage Users & Thresholds]
  Admin --> UC2[Configure Cameras & Roads]
  Operator((Operator)) --> UC3[Upload & Process Videos]
  Operator --> UC4[Resolve Traffic Alerts]
  Operator --> UC5[Run Adaptive Signal Simulation]
  Analyst((Analyst)) --> UC6[View Live Dashboard & Analytics]
  Analyst --> UC7[Run ML Forecasts & Export CSV/PDF]
```

## 11. Activity Diagram
```mermaid
flowchart TD
  Start([Frame Captured]) --> Detect[Detect Vehicle Bounding Boxes]
  Detect --> Assoc1[Stage 1: High-Conf IoU Match]
  Assoc1 --> Assoc2[Stage 2: Low-Conf Occlusion Recovery]
  Assoc2 --> Cross{Crossed Virtual Line?}
  Cross -- Yes --> Count[Emit Unique Track Crossing Event]
  Cross -- No --> Density[Compute PCU Density & Congestion]
  Count --> Density
  Density --> Ingest[(Persist to DB & Broadcast WebSocket)]
```

## 12. Sequence Diagram
```mermaid
sequenceDiagram
  participant User
  participant UI as React Control Center
  participant API as Express + WS Server
  participant DB as SQLite Database
  User->>UI: Upload Video & Start CV Tracking
  UI->>API: POST /api/videos/upload
  API->>DB: Insert video_jobs record
  loop Each Processed Frame
    UI->>UI: Detect + ByteTrack + Line Counter
    UI->>API: POST /api/cv/ingest
    API->>DB: Persist detections, counts, measurements, alerts
    API-->>UI: WebSocket /ws/traffic & /ws/alerts broadcast
  end
```

## 13. Class Diagram
```mermaid
classDiagram
  class MultiObjectVehicleTracker {
    +update(detections, timestampMs, countingLines)
    +getActiveTracks()
    +getUniqueCountedTotal()
  }
  class TrafficPredictionEngine {
    +runTrafficPrediction(rows, horizonMinutes, modelType)
    +computeRegressionMetrics(actual, predicted)
  }
  class AdaptiveSignalController {
    +recommendAdaptiveSignalTiming(approaches, config)
    +runSignalComparisonSimulation(approaches, durationMinutes)
  }
  MultiObjectVehicleTracker --> TrafficPredictionEngine : feeds counts
  TrafficPredictionEngine --> AdaptiveSignalController : informs demand
```

## 14. ER Diagram
```mermaid
erDiagram
  USERS ||--o{ SESSIONS : owns
  ROADS ||--o{ CAMERAS : hosts
  CAMERAS ||--o{ VEHICLE_DETECTION_EVENTS : records
  CAMERAS ||--o{ VEHICLE_COUNT_EVENTS : emits
  ROADS ||--o{ TRAFFIC_MEASUREMENTS : aggregates
  ROADS ||--o{ CONGESTION_EVENTS : experiences
  CAMERAS ||--o{ RISK_EVENTS : detects
  ROADS ||--o{ SIGNAL_RECOMMENDATIONS : receives
  CAMERAS ||--o{ ALERTS : triggers
```

## 15. Data Flow Diagram (Level 1)
1. **External Entities**: Traffic Camera / Uploaded Video, Open-Meteo Weather API, Operator/Admin/Analyst.
2. **Processes**: (P1) Authentication & RBAC, (P2) Frame Detection & ByteTrack Tracking, (P3) Density & Risk Scoring, (P4) Chronological ML Forecasting, (P5) Adaptive Signal Simulation, (P6) Reporting & Alerting.
3. **Data Stores**: `users`, `cameras`, `traffic_measurements`, `vehicle_count_events`, `congestion_events`, `prediction_results`, `alerts`.

## 16. Methodology
1. **Detection & Two-Stage Tracking**: High-confidence boxes (`>= 0.45`) are matched first to constant-velocity predicted boxes; remaining unmatched tracks are recovered via Stage 2 low-confidence (`>= 0.20`) association.
2. **Line Deduplication**: A 2D CCW segment intersection test records `(trackId, lineId)` in an in-memory set so slow or stopped vehicles hovering over a stop bar are never double-counted.
3. **Multi-Factor Congestion**: Combines occupancy (`40%`), speed degradation (`35%`), and queue pressure (`25%`).
4. **Adaptive Fairness**: Allocates green splits proportional to `demand * priorityWeight * waitFactor`, applying an explicit boost when `avgWaitSeconds >= 0.75 * maxStarvationWaitSeconds`.

## 17. Dataset Description
Recommended public benchmarks for offline PyTorch/YOLO fine-tuning and evaluation:
- **UA-DETRAC** (vehicle detection and multi-object tracking across urban junctions)
- **VisDrone** (aerial/elevated multi-class traffic scenes)
- **BDD100K / COCO** (pretrained vehicle classes: `car`, `motorcycle`, `bus`, `truck`, `bicycle`)
- **PeMS / METR-LA** (loop-detector time-series volume & speed benchmarks)

In the live application, 96 chronological 15-minute intervals per road (`is_demo = 1`) are seeded deterministically for immediate end-to-end verification alongside user-uploaded videos.

## 18. Model Training
Chronological feature engineering extracts cyclical time (`sin/cos` of hour and day-of-week), autoregressive lags (`lag_1`, `lag_2`, `lag_3`), 3-step rolling mean, prior average speed, density percentage, queue length, and precipitation. Splits are strictly chronological (`70%` train / `15%` validation / `15%` test) to prevent temporal leakage.

## 19. Experimental Results
Experimental metrics (`MAE`, `RMSE`, `R²` and Fixed-vs-Adaptive wait reduction %) are computed live on the held-out chronological test slice and discrete-time intersection simulator inside the application rather than hardcoded.

## 20. Performance Evaluation
- Automated unit tests (`src/engine/engine.test.ts` and `server/api.test.ts`) verify tracker occlusion recovery, deduplication invariants, multi-factor density, chronological ML splits, wrong-way risk detection, and signal starvation protection.
- Actual browser processing FPS is measured per frame via `performance.now()`.

## 21. Limitations
- Uncalibrated monocular camera feeds lack homography matrices; therefore, braking risk indicators operate as normalized pixel-space proxies rather than absolute `m/s²` deceleration.
- External hardware RTSP streams require local network reachability and explicit credentials; disconnected streams report `Offline`.

## 22. Future Work
- Perspective homography calibration tool for real-world `km/h` speed estimation.
- Multi-intersection corridor green-wave coordination using Reinforcement Learning (PPO/DQN) evaluated in SUMO (`TraCI`).

## 23. Conclusion
SmartFlow AI delivers a transparent, verifiable, end-to-end intelligent traffic operations platform bridging computer vision tracking, time-series machine learning, safety risk analysis, and adaptive signal simulation.

## 24. References
All cited works correspond to foundational peer-reviewed publications listed in Section 6.
