import type {
  CongestionSeverity,
  DensityThresholds,
  LaneDensityInput,
  LaneDensityResult,
  TrafficDensityLevel,
  VehicleClass,
} from './types';

export const DEFAULT_DENSITY_THRESHOLDS: DensityThresholds = {
  lowMaxOccupancy: 0.25,
  mediumMaxOccupancy: 0.50,
  highMaxOccupancy: 0.75,
  lowMaxCount: 8,
  mediumMaxCount: 18,
  highMaxCount: 30,
  slowSpeedKmh: 35,
  heavySpeedKmh: 20,
  severeSpeedKmh: 10,
};

const PCU_WEIGHTS: Record<VehicleClass, number> = {
  bicycle: 0.3,
  motorcycle: 0.5,
  car: 1.0,
  bus: 2.5,
  truck: 2.8,
};

export function computePcuLoad(classes: Partial<Record<VehicleClass, number>>): number {
  let total = 0;
  for (const key of Object.keys(PCU_WEIGHTS) as VehicleClass[]) {
    total += (classes[key] ?? 0) * PCU_WEIGHTS[key];
  }
  return Number(total.toFixed(2));
}

/**
 * Multi-factor lane-wise traffic density and congestion analyzer.
 * Combines road occupancy, PCU vehicle load, average speed, and queue length
 * against configurable thresholds rather than vehicle count alone.
 */
export function analyzeLaneDensity(
  input: LaneDensityInput,
  thresholds: DensityThresholds = DEFAULT_DENSITY_THRESHOLDS
): LaneDensityResult {
  const pcuLoad = computePcuLoad(input.vehicleClasses);
  const clampedOcc = Math.max(0, Math.min(1, input.occupancyRatio));
  const occupancyPct = Number((clampedOcc * 100).toFixed(1));

  // Classify Traffic Density Level using configurable thresholds
  let densityLevel: TrafficDensityLevel = 'Low Traffic';
  if (clampedOcc > thresholds.highMaxOccupancy || pcuLoad > thresholds.highMaxCount) {
    densityLevel = 'Critical Congestion';
  } else if (clampedOcc > thresholds.mediumMaxOccupancy || pcuLoad > thresholds.mediumMaxCount) {
    densityLevel = 'High Traffic';
  } else if (clampedOcc > thresholds.lowMaxOccupancy || pcuLoad > thresholds.lowMaxCount) {
    densityLevel = 'Medium Traffic';
  }

  // Multi-factor Congestion Score (0..100):
  // 40% occupancy, 35% speed degradation, 25% queue pressure
  const occFactor = Math.min(1, clampedOcc / 0.85);
  const speedDropFactor =
    input.avgSpeedKmh <= 0
      ? 1
      : Math.max(0, Math.min(1, 1 - input.avgSpeedKmh / Math.max(45, thresholds.slowSpeedKmh * 1.4)));
  const queueFactor = Math.min(1, input.queueLengthMeters / 120);

  const congestionScore = Math.round((occFactor * 0.4 + speedDropFactor * 0.35 + queueFactor * 0.25) * 100);

  // Congestion Severity requires BOTH density/queue pressure AND speed drop
  let congestionSeverity: CongestionSeverity = 'Normal';
  if (
    (congestionScore >= 75 || (clampedOcc >= thresholds.highMaxOccupancy && input.avgSpeedKmh <= thresholds.severeSpeedKmh))
  ) {
    congestionSeverity = 'Severe';
  } else if (
    congestionScore >= 52 ||
    (clampedOcc >= thresholds.mediumMaxOccupancy && input.avgSpeedKmh <= thresholds.heavySpeedKmh)
  ) {
    congestionSeverity = 'Heavy';
  } else if (congestionScore >= 30 || input.avgSpeedKmh <= thresholds.slowSpeedKmh) {
    congestionSeverity = 'Slow';
  }

  return {
    laneId: input.laneId,
    laneName: input.laneName,
    vehicleCount: input.vehicleCount,
    pcuLoad,
    occupancyPct,
    queueLengthMeters: Number(input.queueLengthMeters.toFixed(1)),
    avgSpeedKmh: Number(input.avgSpeedKmh.toFixed(1)),
    flowRateVehPerHour: Math.round(input.flowRateVehPerHour),
    densityLevel,
    congestionSeverity,
    congestionScore,
  };
}
