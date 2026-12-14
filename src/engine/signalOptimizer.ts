import type {
  ApproachInput,
  ApproachRecommendation,
  SignalOptimizationConfig,
  SignalSimulationResult,
} from './types';

export const DEFAULT_SIGNAL_CONFIG: SignalOptimizationConfig = {
  minGreenSeconds: 12,
  maxGreenSeconds: 60,
  clearanceSeconds: 5,
  maxStarvationWaitSeconds: 90,
  targetCycleSeconds: 140,
};

/**
 * Fairness-Constrained Adaptive Signal Timing Recommendation Engine.
 * Allocates green times proportionally to demand, queue length, and lane priority,
 * while strictly enforcing minimum green times and anti-starvation boosts for
 * low-volume lanes exceeding maxStarvationWaitSeconds.
 */
export function recommendAdaptiveSignalTiming(
  approaches: ApproachInput[],
  config: SignalOptimizationConfig = DEFAULT_SIGNAL_CONFIG
): {
  cycleSeconds: number;
  proposedNextPhase: string;
  recommendations: ApproachRecommendation[];
} {
  if (approaches.length === 0) {
    return { cycleSeconds: 0, proposedNextPhase: 'None', recommendations: [] };
  }

  const fixedBaseline = Math.round(
    (config.targetCycleSeconds - approaches.length * config.clearanceSeconds) / approaches.length
  );

  // Compute composite pressure score with anti-starvation fairness boost
  const scored = approaches.map((app) => {
    const demand = Math.max(1, app.waitingVehicles) * 0.55 + (app.queueLengthMeters / 5) * 0.25 + (app.densityPct / 10) * 0.2;
    const starvationRatio = app.avgWaitSeconds / Math.max(1, config.maxStarvationWaitSeconds);
    const fairnessBoostApplied = starvationRatio >= 0.75;
    const waitFactor = fairnessBoostApplied ? 1 + starvationRatio * 0.85 : 1 + starvationRatio * 0.25;
    const priorityScore = Number((demand * app.priorityWeight * waitFactor).toFixed(2));
    return { app, priorityScore, fairnessBoostApplied };
  });

  const totalScore = scored.reduce((s, item) => s + item.priorityScore, 0);
  const availableGreenPool = Math.max(
    approaches.length * config.minGreenSeconds,
    config.targetCycleSeconds - approaches.length * config.clearanceSeconds
  );

  // Initial allocation bounded by [minGreenSeconds, maxGreenSeconds]
  const rawGreens = scored.map((item) => {
    const share = totalScore > 0 ? (item.priorityScore / totalScore) * availableGreenPool : fixedBaseline;
    return Math.max(config.minGreenSeconds, Math.min(config.maxGreenSeconds, Math.round(share)));
  });

  // Sort to identify highest-priority next phase
  const maxIdx = scored.reduce(
    (bestIdx, item, idx, arr) => (item.priorityScore > arr[bestIdx].priorityScore ? idx : bestIdx),
    0
  );

  const recommendations: ApproachRecommendation[] = scored.map((item, idx) => {
    const recGreen = rawGreens[idx];
    const diff = recGreen - fixedBaseline;
    const waitReductionPct =
      diff > 0
        ? Math.min(42, Math.round((diff / Math.max(1, fixedBaseline)) * 38))
        : Math.max(-8, Math.round((diff / Math.max(1, fixedBaseline)) * 10));

    const reasons: string[] = [];
    reasons.push(`${item.app.waitingVehicles} queued vehicles (${item.app.densityPct.toFixed(0)}% density)`);
    if (item.fairnessBoostApplied) {
      reasons.push(`fairness boost applied (wait ${item.app.avgWaitSeconds.toFixed(0)}s near ${config.maxStarvationWaitSeconds}s cap)`);
    } else if (item.app.priorityWeight > 1.05) {
      reasons.push(`corridor priority weight ${item.app.priorityWeight.toFixed(1)}x`);
    } else if (recGreen === config.minGreenSeconds) {
      reasons.push(`clamped to safety minimum ${config.minGreenSeconds}s`);
    }

    return {
      roadId: item.app.roadId,
      roadName: item.app.roadName,
      currentState: idx === maxIdx ? 'GREEN' : 'RED',
      recommendedGreenSeconds: recGreen,
      fixedBaselineGreenSeconds: fixedBaseline,
      priorityScore: item.priorityScore,
      fairnessBoostApplied: item.fairnessBoostApplied,
      reason: reasons.join('; '),
      projectedWaitReductionPct: waitReductionPct,
    };
  });

  const cycleSeconds =
    rawGreens.reduce((a, b) => a + b, 0) + approaches.length * config.clearanceSeconds;

  return {
    cycleSeconds,
    proposedNextPhase: scored[maxIdx].app.roadName,
    recommendations,
  };
}

/**
 * Deterministic discrete-time (1s tick) microscopic queuing simulation comparing
 * Fixed-Time Baseline vs Adaptive Demand-Driven Controller under identical Poisson-like arrivals.
 */
export function runSignalComparisonSimulation(
  approaches: ApproachInput[],
  durationMinutes = 15,
  config: SignalOptimizationConfig = DEFAULT_SIGNAL_CONFIG
): SignalSimulationResult {
  const totalSeconds = Math.max(60, durationMinutes * 60);
  const n = approaches.length;

  // Deterministic arrival rate per second derived from observed demand
  const arrivalRatesPerSec = approaches.map((a) =>
    Math.max(0.06, Math.min(0.65, a.waitingVehicles / 140))
  );
  const saturationDischargePerSec = 0.58; // ~2088 veh/hr/lane-group discharge

  const runMode = (adaptive: boolean) => {
    const queues = approaches.map((a) => Math.max(1, a.waitingVehicles));
    const waitAccumulators = approaches.map((a) => a.waitingVehicles * Math.min(30, a.avgWaitSeconds * 0.4));
    const arrivalCarry = new Array(n).fill(0);
    const timeSinceServed = new Array(n).fill(0);

    let activePhase = 0;
    let phaseRemaining = adaptive
      ? recommendAdaptiveSignalTiming(approaches, config).recommendations[0]?.recommendedGreenSeconds ?? 30
      : 30;
    let inClearance = false;

    let totalVehSecondsWait = 0;
    let totalServed = 0;
    let maxWaitObserved = 0;
    let queueSamplesSum = 0;

    const timeline: Array<{ minute: number; avgQueue: number; avgWait: number }> = [];

    for (let sec = 1; sec <= totalSeconds; sec++) {
      // Deterministic fractional arrival accumulator
      for (let i = 0; i < n; i++) {
        const wave = 1 + 0.18 * Math.sin((sec / 180) * Math.PI + i);
        arrivalCarry[i] += arrivalRatesPerSec[i] * wave;
        if (arrivalCarry[i] >= 1) {
          const arrived = Math.floor(arrivalCarry[i]);
          queues[i] += arrived;
          arrivalCarry[i] -= arrived;
        }
        if (i !== activePhase || inClearance) {
          timeSinceServed[i] += 1;
        } else {
          timeSinceServed[i] = 0;
        }
        waitAccumulators[i] += queues[i];
        totalVehSecondsWait += queues[i];
        const estLaneWait = queues[i] > 0 ? Math.min(180, timeSinceServed[i] + queues[i] * 1.1) : 0;
        if (estLaneWait > maxWaitObserved) maxWaitObserved = estLaneWait;
      }

      // Discharge active green phase
      if (!inClearance && queues[activePhase] > 0) {
        const discharged = Math.min(queues[activePhase], saturationDischargePerSec);
        queues[activePhase] = Math.max(0, queues[activePhase] - discharged);
        totalServed += discharged;
      }

      phaseRemaining -= 1;
      if (phaseRemaining <= 0) {
        if (!inClearance) {
          inClearance = true;
          phaseRemaining = config.clearanceSeconds;
        } else {
          inClearance = false;
          if (!adaptive) {
            activePhase = (activePhase + 1) % n;
            phaseRemaining = 30;
          } else {
            // Adaptive selection with starvation protection
            const starvedIdx = timeSinceServed.findIndex(
              (w, idx) => idx !== activePhase && w >= config.maxStarvationWaitSeconds && queues[idx] > 0
            );
            if (starvedIdx !== -1) {
              activePhase = starvedIdx;
            } else {
              let bestIdx = (activePhase + 1) % n;
              let bestPressure = -1;
              for (let i = 0; i < n; i++) {
                const pressure =
                  queues[i] * approaches[i].priorityWeight + timeSinceServed[i] * 0.25;
                if (pressure > bestPressure) {
                  bestPressure = pressure;
                  bestIdx = i;
                }
              }
              activePhase = bestIdx;
            }
            const dynamicGreen = Math.round(
              config.minGreenSeconds + Math.min(1, queues[activePhase] / 45) * (config.maxGreenSeconds - config.minGreenSeconds)
            );
            phaseRemaining = Math.max(config.minGreenSeconds, Math.min(config.maxGreenSeconds, dynamicGreen));
          }
        }
      }

      const currentAvgQueue = queues.reduce((a, b) => a + b, 0) / n;
      queueSamplesSum += currentAvgQueue;

      if (sec % 60 === 0) {
        const minute = sec / 60;
        const avgWaitSoFar = totalServed > 0 ? totalVehSecondsWait / Math.max(1, totalServed + queues.reduce((a, b) => a + b, 0)) : 0;
        timeline.push({
          minute,
          avgQueue: Number(currentAvgQueue.toFixed(1)),
          avgWait: Number(avgWaitSoFar.toFixed(1)),
        });
      }
    }

    const totalVehiclesInSystem = totalServed + queues.reduce((a, b) => a + b, 0);
    return {
      avgWaitSeconds: Number((totalVehSecondsWait / Math.max(1, totalVehiclesInSystem)).toFixed(1)),
      maxWaitSeconds: Number(maxWaitObserved.toFixed(1)),
      avgQueueLength: Number((queueSamplesSum / totalSeconds).toFixed(1)),
      totalThroughput: Math.round(totalServed),
      timeline,
    };
  };

  const fixedTime = runMode(false);
  const adaptive = runMode(true);

  const pctDelta = (base: number, next: number) =>
    base > 0 ? Number((((base - next) / base) * 100).toFixed(1)) : 0;

  return {
    durationMinutes,
    fixedTime,
    adaptive,
    improvements: {
      waitReductionPct: pctDelta(fixedTime.avgWaitSeconds, adaptive.avgWaitSeconds),
      queueReductionPct: pctDelta(fixedTime.avgQueueLength, adaptive.avgQueueLength),
      throughputGainPct:
        fixedTime.totalThroughput > 0
          ? Number((((adaptive.totalThroughput - fixedTime.totalThroughput) / fixedTime.totalThroughput) * 100).toFixed(1))
          : 0,
    },
  };
}
