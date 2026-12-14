export type VehicleClass = 'car' | 'motorcycle' | 'bus' | 'truck' | 'bicycle';

export type UserRole = 'admin' | 'operator' | 'analyst';

export type CameraSourceType = 'demo_video' | 'uploaded_video' | 'simulated_feed' | 'rtsp_stream';

export type CameraStatus = 'active' | 'idle' | 'offline' | 'error';

export type TrafficDensityLevel = 'Low Traffic' | 'Medium Traffic' | 'High Traffic' | 'Critical Congestion';

export type CongestionSeverity = 'Normal' | 'Slow' | 'Heavy' | 'Severe';

export type RiskLevel = 'Low' | 'Medium' | 'High' | 'Critical';

export interface BoundingBox {
  x: number; // normalized [0..1] or pixel x
  y: number;
  width: number;
  height: number;
}

export interface Detection {
  bbox: BoundingBox;
  vehicleClass: VehicleClass;
  confidence: number;
  laneId?: string;
}

export interface TrackedVehicle {
  trackId: number;
  bbox: BoundingBox;
  cx: number;
  cy: number;
  vx: number;
  vy: number;
  vehicleClass: VehicleClass;
  confidence: number;
  ageFrames: number;
  missedFrames: number;
  state: 'tentative' | 'active' | 'lost';
  direction: string;
  history: Array<{ cx: number; cy: number; timestampMs: number; width: number; height: number }>;
  laneId: string;
}

export interface CountingLine {
  id: string;
  label: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  entryDirection: 'northbound' | 'southbound' | 'eastbound' | 'westbound';
  laneId?: string;
}

export interface CountEvent {
  trackId: number;
  lineId: string;
  lineLabel: string;
  laneId: string;
  vehicleClass: VehicleClass;
  direction: 'entry' | 'exit';
  compassDirection: string;
  timestampMs: number;
}

export interface DensityThresholds {
  lowMaxOccupancy: number;      // e.g. 0.25
  mediumMaxOccupancy: number;   // e.g. 0.50
  highMaxOccupancy: number;     // e.g. 0.75
  lowMaxCount: number;          // e.g. 8
  mediumMaxCount: number;       // e.g. 18
  highMaxCount: number;         // e.g. 30
  slowSpeedKmh: number;         // e.g. 35
  heavySpeedKmh: number;        // e.g. 20
  severeSpeedKmh: number;       // e.g. 10
}

export interface LaneDensityInput {
  laneId: string;
  laneName: string;
  vehicleCount: number;
  vehicleClasses: Record<VehicleClass, number>;
  occupancyRatio: number; // 0..1
  queueLengthMeters: number;
  avgSpeedKmh: number;
  flowRateVehPerHour: number;
}

export interface LaneDensityResult {
  laneId: string;
  laneName: string;
  vehicleCount: number;
  pcuLoad: number;
  occupancyPct: number;
  queueLengthMeters: number;
  avgSpeedKmh: number;
  flowRateVehPerHour: number;
  densityLevel: TrafficDensityLevel;
  congestionSeverity: CongestionSeverity;
  congestionScore: number; // 0..100
}

export interface TrafficObservationRow {
  timestamp: string;
  vehicleCount: number;
  avgSpeedKmh: number;
  densityPct: number;
  queueLengthMeters: number;
  rainMm?: number;
}

export type MLModelType = 'random_forest' | 'xgboost' | 'lstm_sequence';

export interface ModelEvaluationMetrics {
  modelType: MLModelType;
  modelLabel: string;
  mae: number;
  rmse: number;
  r2: number;
  trainSamples: number;
  valSamples: number;
  testSamples: number;
  status: 'trained' | 'insufficient_data';
  notes: string;
}

export interface ForecastPoint {
  timestamp: string;
  horizonMinutes: number;
  actualVolume?: number;
  predictedVolume: number;
  predictedDensityPct: number;
  congestionProbability: number;
  predictedSeverity: CongestionSeverity;
}

export interface PredictionRunResult {
  horizonMinutes: 5 | 15 | 30;
  selectedModel: MLModelType;
  dataStatus: 'trained' | 'baseline_insufficient_data';
  evaluations: ModelEvaluationMetrics[];
  validationSeries: Array<{
    timestamp: string;
    actualVolume: number;
    predictedVolume: number;
  }>;
  forecasts: ForecastPoint[];
}

export interface RiskIndicatorEvent {
  trackId: number;
  secondaryTrackId?: number;
  indicatorType: 'sudden_braking_proxy' | 'rapid_trajectory_change' | 'unsafe_proximity_ttc' | 'wrong_way_movement';
  riskScore: number;
  riskLevel: RiskLevel;
  evidence: string;
  calibratedSpeedAvailable: boolean;
  timestampMs: number;
}

export interface ApproachInput {
  roadId: string;
  roadName: string;
  waitingVehicles: number;
  queueLengthMeters: number;
  densityPct: number;
  avgWaitSeconds: number;
  priorityWeight: number; // 1.0 normal, >1.0 transit/emergency corridor
}

export interface SignalOptimizationConfig {
  minGreenSeconds: number;
  maxGreenSeconds: number;
  clearanceSeconds: number;
  maxStarvationWaitSeconds: number;
  targetCycleSeconds: number;
}

export interface ApproachRecommendation {
  roadId: string;
  roadName: string;
  currentState: 'RED' | 'YELLOW' | 'GREEN';
  recommendedGreenSeconds: number;
  fixedBaselineGreenSeconds: number;
  priorityScore: number;
  fairnessBoostApplied: boolean;
  reason: string;
  projectedWaitReductionPct: number;
}

export interface SignalSimulationResult {
  durationMinutes: number;
  fixedTime: {
    avgWaitSeconds: number;
    maxWaitSeconds: number;
    avgQueueLength: number;
    totalThroughput: number;
    timeline: Array<{ minute: number; avgQueue: number; avgWait: number }>;
  };
  adaptive: {
    avgWaitSeconds: number;
    maxWaitSeconds: number;
    avgQueueLength: number;
    totalThroughput: number;
    timeline: Array<{ minute: number; avgQueue: number; avgWait: number }>;
  };
  improvements: {
    waitReductionPct: number;
    queueReductionPct: number;
    throughputGainPct: number;
  };
}
