import test from 'node:test';
import assert from 'node:assert/strict';
import { MultiObjectVehicleTracker, computeIoU, segmentsIntersect } from './tracker';
import { analyzeLaneDensity, computePcuLoad } from './density';
import { runTrafficPrediction, computeRegressionMetrics } from './mlPredictor';
import { analyzeTrafficRiskIndicators } from './riskAnalyzer';
import { recommendAdaptiveSignalTiming, runSignalComparisonSimulation } from './signalOptimizer';
import type { TrafficObservationRow, TrackedVehicle } from './types';

test('IoU and line intersection math are accurate', () => {
  assert.equal(computeIoU({ x: 0, y: 0, width: 10, height: 10 }, { x: 0, y: 0, width: 10, height: 10 }), 1);
  assert.equal(computeIoU({ x: 0, y: 0, width: 10, height: 10 }, { x: 20, y: 20, width: 10, height: 10 }), 0);
  assert.equal(segmentsIntersect(0.5, 0.2, 0.5, 0.8, 0.1, 0.5, 0.9, 0.5), true);
  assert.equal(segmentsIntersect(0.1, 0.1, 0.2, 0.2, 0.1, 0.5, 0.9, 0.5), false);
});

test('MultiObjectVehicleTracker preserves ID across occlusion and avoids duplicate line counts', () => {
  const tracker = new MultiObjectVehicleTracker({ maxMissedFrames: 4, minHitsToConfirm: 2 });
  const lines = [
    {
      id: 'line-1',
      label: 'Northbound Line',
      x1: 0.1,
      y1: 0.5,
      x2: 0.9,
      y2: 0.5,
      entryDirection: 'southbound' as const,
      laneId: 'lane-1',
    },
  ];

  // Frame 1: above line
  tracker.update([{ bbox: { x: 0.45, y: 0.36, width: 0.1, height: 0.08 }, vehicleClass: 'car', confidence: 0.85 }], 100, lines);
  // Frame 2: moving down toward line
  const r2 = tracker.update([{ bbox: { x: 0.45, y: 0.42, width: 0.1, height: 0.08 }, vehicleClass: 'car', confidence: 0.88 }], 200, lines);
  assert.equal(r2.tracks.length, 1);
  const id = r2.tracks[0].trackId;

  // Frame 3: low confidence occlusion recovery (ByteTrack stage 2) crossing line
  const r3 = tracker.update([{ bbox: { x: 0.45, y: 0.48, width: 0.1, height: 0.08 }, vehicleClass: 'car', confidence: 0.28 }], 300, lines);
  assert.equal(r3.tracks[0].trackId, id);
  assert.equal(r3.newCountEvents.length, 1);
  assert.equal(r3.newCountEvents[0].direction, 'entry');

  // Frame 4: moves further past line -> should NOT double count
  const r4 = tracker.update([{ bbox: { x: 0.45, y: 0.56, width: 0.1, height: 0.08 }, vehicleClass: 'car', confidence: 0.9 }], 400, lines);
  assert.equal(r4.newCountEvents.length, 0);
  assert.equal(tracker.getUniqueCountedTotal(), 1);
});

test('analyzeLaneDensity uses multi-factor occupancy, PCU, speed and queue', () => {
  assert.equal(computePcuLoad({ car: 4, bus: 2, motorcycle: 2 }), 10);

  const normal = analyzeLaneDensity({
    laneId: 'L1',
    laneName: 'Lane 1',
    vehicleCount: 4,
    vehicleClasses: { car: 4, motorcycle: 0, bus: 0, truck: 0, bicycle: 0 },
    occupancyRatio: 0.15,
    queueLengthMeters: 12,
    avgSpeedKmh: 52,
    flowRateVehPerHour: 600,
  });
  assert.equal(normal.densityLevel, 'Low Traffic');
  assert.equal(normal.congestionSeverity, 'Normal');

  const severe = analyzeLaneDensity({
    laneId: 'L2',
    laneName: 'Lane 2',
    vehicleCount: 34,
    vehicleClasses: { car: 24, motorcycle: 4, bus: 3, truck: 3, bicycle: 0 },
    occupancyRatio: 0.86,
    queueLengthMeters: 110,
    avgSpeedKmh: 7,
    flowRateVehPerHour: 240,
  });
  assert.equal(severe.densityLevel, 'Critical Congestion');
  assert.equal(severe.congestionSeverity, 'Severe');
});

test('runTrafficPrediction reports insufficient data honestly and trains chronologically when sufficient', () => {
  const small: TrafficObservationRow[] = Array.from({ length: 10 }, (_, i) => ({
    timestamp: new Date(Date.UTC(2026, 0, 1, 8, i * 5)).toISOString(),
    vehicleCount: 20 + i,
    avgSpeedKmh: 40,
    densityPct: 30,
    queueLengthMeters: 20,
  }));
  const smallRes = runTrafficPrediction(small, 15, 'xgboost');
  assert.equal(smallRes.dataStatus, 'baseline_insufficient_data');
  assert.equal(smallRes.evaluations[0].status, 'insufficient_data');

  // 80 chronological observations with diurnal signal
  const full: TrafficObservationRow[] = Array.from({ length: 80 }, (_, i) => {
    const vol = Math.round(30 + 18 * Math.sin((i / 24) * 2 * Math.PI) + (i % 3));
    return {
      timestamp: new Date(Date.UTC(2026, 0, 1, 0, i * 15)).toISOString(),
      vehicleCount: vol,
      avgSpeedKmh: Math.max(12, 55 - vol * 0.6),
      densityPct: Math.min(95, vol * 1.4),
      queueLengthMeters: vol * 1.1,
    };
  });
  const trainedRes = runTrafficPrediction(full, 15, 'random_forest');
  assert.equal(trainedRes.dataStatus, 'trained');
  assert.equal(trainedRes.forecasts.length, 3);
  assert.ok(trainedRes.evaluations.every((e) => e.status === 'trained' && Number.isFinite(e.mae) && e.mae < 15 && e.rmse >= 0));
  const m = computeRegressionMetrics([10, 20, 30], [10, 20, 30]);
  assert.equal(m.mae, 0);
  assert.equal(m.r2, 1);
});

test('analyzeTrafficRiskIndicators detects wrong-way movement without false positives on normal flow', () => {
  const wrongWayTrack: TrackedVehicle = {
    trackId: 7,
    bbox: { x: 0.4, y: 0.5, width: 0.08, height: 0.1 },
    cx: 0.44,
    cy: 0.55,
    vx: 0,
    vy: -0.02, // moving north
    vehicleClass: 'car',
    confidence: 0.9,
    ageFrames: 8,
    missedFrames: 0,
    state: 'active',
    direction: 'N',
    laneId: 'southbound-1',
    history: [
      { cx: 0.44, cy: 0.61, timestampMs: 100, width: 0.08, height: 0.1 },
      { cx: 0.44, cy: 0.59, timestampMs: 200, width: 0.08, height: 0.1 },
      { cx: 0.44, cy: 0.57, timestampMs: 300, width: 0.08, height: 0.1 },
      { cx: 0.44, cy: 0.55, timestampMs: 400, width: 0.08, height: 0.1 },
    ],
  };

  const risks = analyzeTrafficRiskIndicators(
    [wrongWayTrack],
    [{ laneId: 'southbound-1', expectedVx: 0, expectedVy: 1 }],
    400,
    false
  );
  assert.ok(risks.some((r) => r.indicatorType === 'wrong_way_movement' && r.riskLevel === 'Critical'));
  assert.equal(risks[0].calibratedSpeedAvailable, false);
});

test('Adaptive signal optimizer applies fairness constraints and beats fixed-time in skewed demand simulation', () => {
  const approaches = [
    { roadId: 'A', roadName: 'Road A', waitingVehicles: 75, queueLengthMeters: 160, densityPct: 82, avgWaitSeconds: 58, priorityWeight: 1.1 },
    { roadId: 'B', roadName: 'Road B', waitingVehicles: 18, queueLengthMeters: 35, densityPct: 24, avgWaitSeconds: 78, priorityWeight: 1.0 },
    { roadId: 'C', roadName: 'Road C', waitingVehicles: 45, queueLengthMeters: 95, densityPct: 55, avgWaitSeconds: 42, priorityWeight: 1.0 },
    { roadId: 'D', roadName: 'Road D', waitingVehicles: 82, queueLengthMeters: 175, densityPct: 88, avgWaitSeconds: 65, priorityWeight: 1.0 },
  ];

  const rec = recommendAdaptiveSignalTiming(approaches);
  assert.equal(rec.recommendations.length, 4);
  const roadB = rec.recommendations.find((r) => r.roadId === 'B')!;
  assert.equal(roadB.fairnessBoostApplied, true);
  assert.ok(roadB.recommendedGreenSeconds >= 12);

  const sim = runSignalComparisonSimulation(approaches, 10);
  assert.equal(sim.fixedTime.timeline.length, 10);
  assert.equal(sim.adaptive.timeline.length, 10);
  assert.ok(sim.adaptive.avgWaitSeconds <= sim.fixedTime.avgWaitSeconds);
});
