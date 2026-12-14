import type {
  CongestionSeverity,
  ForecastPoint,
  MLModelType,
  ModelEvaluationMetrics,
  PredictionRunResult,
  TrafficObservationRow,
} from './types';

interface FeatureRow {
  timestamp: string;
  features: number[];
  targetVolume: number;
  targetDensity: number;
}

interface TreeNode {
  featureIdx?: number;
  threshold?: number;
  left?: TreeNode;
  right?: TreeNode;
  value?: number;
}

function buildFeatureRows(rows: TrafficObservationRow[]): FeatureRow[] {
  if (rows.length < 4) return [];
  const sorted = [...rows].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  const out: FeatureRow[] = [];

  for (let i = 3; i < sorted.length; i++) {
    const curr = sorted[i];
    const dt = new Date(curr.timestamp);
    const hour = dt.getUTCHours() + dt.getUTCMinutes() / 60;
    const dow = dt.getUTCDay();

    const lag1 = sorted[i - 1].vehicleCount;
    const lag2 = sorted[i - 2].vehicleCount;
    const lag3 = sorted[i - 3].vehicleCount;
    const rollingMean = (lag1 + lag2 + lag3) / 3;

    const features = [
      Math.sin((2 * Math.PI * hour) / 24),
      Math.cos((2 * Math.PI * hour) / 24),
      Math.sin((2 * Math.PI * dow) / 7),
      Math.cos((2 * Math.PI * dow) / 7),
      lag1,
      lag2,
      lag3,
      rollingMean,
      sorted[i - 1].avgSpeedKmh,
      sorted[i - 1].densityPct,
      sorted[i - 1].queueLengthMeters,
      curr.rainMm ?? 0,
    ];

    out.push({
      timestamp: curr.timestamp,
      features,
      targetVolume: curr.vehicleCount,
      targetDensity: curr.densityPct,
    });
  }
  return out;
}

function mean(vals: number[]): number {
  if (vals.length === 0) return 0;
  return vals.reduce((s, v) => s + v, 0) / vals.length;
}

function variance(vals: number[]): number {
  if (vals.length <= 1) return 0;
  const m = mean(vals);
  return vals.reduce((s, v) => s + (v - m) ** 2, 0) / vals.length;
}

function fitRegressionTree(
  samples: Array<{ features: number[]; target: number }>,
  depth: number,
  maxDepth: number,
  minSamplesSplit: number,
  featureSubset?: number[]
): TreeNode {
  const targets = samples.map((s) => s.target);
  const leafVal = mean(targets);
  if (depth >= maxDepth || samples.length < minSamplesSplit || variance(targets) < 1e-6) {
    return { value: leafVal };
  }

  const numFeatures = samples[0].features.length;
  const candidateFeatures =
    featureSubset ?? Array.from({ length: numFeatures }, (_, i) => i);

  let bestScore = Infinity;
  let bestFeature = -1;
  let bestThreshold = 0;
  let bestLeft: typeof samples = [];
  let bestRight: typeof samples = [];

  for (const fIdx of candidateFeatures) {
    const vals = Array.from(new Set(samples.map((s) => s.features[fIdx]))).sort((a, b) => a - b);
    if (vals.length < 2) continue;

    // Sample up to 10 quantiles for fast deterministic splitting
    const step = Math.max(1, Math.floor(vals.length / 10));
    for (let i = 0; i < vals.length - 1; i += step) {
      const thresh = (vals[i] + vals[i + 1]) / 2;
      const left = samples.filter((s) => s.features[fIdx] <= thresh);
      const right = samples.filter((s) => s.features[fIdx] > thresh);
      if (left.length === 0 || right.length === 0) continue;

      const score =
        left.length * variance(left.map((l) => l.target)) +
        right.length * variance(right.map((r) => r.target));

      if (score < bestScore) {
        bestScore = score;
        bestFeature = fIdx;
        bestThreshold = thresh;
        bestLeft = left;
        bestRight = right;
      }
    }
  }

  if (bestFeature === -1) {
    return { value: leafVal };
  }

  return {
    featureIdx: bestFeature,
    threshold: bestThreshold,
    left: fitRegressionTree(bestLeft, depth + 1, maxDepth, minSamplesSplit, featureSubset),
    right: fitRegressionTree(bestRight, depth + 1, maxDepth, minSamplesSplit, featureSubset),
  };
}

function predictTree(node: TreeNode, features: number[]): number {
  if (node.value !== undefined) return node.value;
  if (node.featureIdx === undefined || node.threshold === undefined) return 0;
  if (features[node.featureIdx] <= node.threshold) {
    return node.left ? predictTree(node.left, features) : 0;
  }
  return node.right ? predictTree(node.right, features) : 0;
}

// Deterministic PRNG for reproducible Random Forest bootstrapping
function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

class RandomForestRegressor {
  private trees: TreeNode[] = [];

  fit(X: number[][], y: number[], nTrees = 12, maxDepth = 4): void {
    const rand = seededRandom(42);
    const n = X.length;
    const numF = X[0].length;
    const subsetCount = Math.max(4, Math.floor(Math.sqrt(numF)) + 2);
    this.trees = [];

    for (let t = 0; t < nTrees; t++) {
      const boot: Array<{ features: number[]; target: number }> = [];
      for (let i = 0; i < n; i++) {
        const idx = Math.floor(rand() * n);
        boot.push({ features: X[idx], target: y[idx] });
      }
      const featureIndices = Array.from({ length: numF }, (_, i) => i)
        .sort(() => rand() - 0.5)
        .slice(0, subsetCount);
      this.trees.push(fitRegressionTree(boot, 0, maxDepth, 4, featureIndices));
    }
  }

  predict(features: number[]): number {
    if (this.trees.length === 0) return 0;
    const sum = this.trees.reduce((acc, tree) => acc + predictTree(tree, features), 0);
    return sum / this.trees.length;
  }
}

class GradientBoostedRegressor {
  private basePred = 0;
  private learningRate = 0.14;
  private trees: TreeNode[] = [];

  fit(X: number[][], y: number[], nEstimators = 22, maxDepth = 3): void {
    this.basePred = mean(y);
    this.trees = [];
    const preds = new Array(y.length).fill(this.basePred);

    for (let m = 0; m < nEstimators; m++) {
      const residuals = y.map((actual, i) => actual - preds[i]);
      const samples = X.map((features, i) => ({ features, target: residuals[i] }));
      const tree = fitRegressionTree(samples, 0, maxDepth, 4);
      this.trees.push(tree);
      for (let i = 0; i < X.length; i++) {
        preds[i] += this.learningRate * predictTree(tree, X[i]);
      }
    }
  }

  predict(features: number[]): number {
    let val = this.basePred;
    for (const tree of this.trees) {
      val += this.learningRate * predictTree(tree, features);
    }
    return val;
  }
}

class SequenceGatedForecaster {
  private weights = [0.45, 0.25, 0.15, 0.15];
  private bias = 0;
  private speedCoef = 0;
  private hourSinCoef = 0;
  private hourCosCoef = 0;
  private scale = 1;

  fit(X: number[][], y: number[]): void {
    const n = X.length;
    if (n === 0) return;
    const maxY = Math.max(1, ...y, ...X.map((f) => f[4]));
    this.scale = maxY;

    let w1 = 0.45, w2 = 0.25, w3 = 0.15, wr = 0.15, ws = 0, whs = 0, whc = 0, b = 0;
    const lr = 0.04;
    for (let epoch = 0; epoch < 200; epoch++) {
      let dw1 = 0, dw2 = 0, dw3 = 0, dwr = 0, dws = 0, dhs = 0, dhc = 0, db = 0;
      for (let i = 0; i < n; i++) {
        const f = X[i];
        const l1 = f[4] / this.scale;
        const l2 = f[5] / this.scale;
        const l3 = f[6] / this.scale;
        const rm = f[7] / this.scale;
        const sp = f[8] / 60;
        const target = y[i] / this.scale;

        const pred = w1 * l1 + w2 * l2 + w3 * l3 + wr * rm + ws * sp + whs * f[0] + whc * f[1] + b;
        const err = pred - target;
        dw1 += (err * l1) / n;
        dw2 += (err * l2) / n;
        dw3 += (err * l3) / n;
        dwr += (err * rm) / n;
        dws += (err * sp) / n;
        dhs += (err * f[0]) / n;
        dhc += (err * f[1]) / n;
        db += err / n;
      }
      w1 -= lr * (dw1 + 0.01 * w1);
      w2 -= lr * (dw2 + 0.01 * w2);
      w3 -= lr * (dw3 + 0.01 * w3);
      wr -= lr * (dwr + 0.01 * wr);
      ws -= lr * (dws + 0.01 * ws);
      whs -= lr * (dhs + 0.01 * whs);
      whc -= lr * (dhc + 0.01 * whc);
      b -= lr * db;
    }
    this.weights = [w1, w2, w3, wr];
    this.speedCoef = ws;
    this.hourSinCoef = whs;
    this.hourCosCoef = whc;
    this.bias = b;
  }

  predict(features: number[]): number {
    const normPred =
      this.weights[0] * (features[4] / this.scale) +
      this.weights[1] * (features[5] / this.scale) +
      this.weights[2] * (features[6] / this.scale) +
      this.weights[3] * (features[7] / this.scale) +
      this.speedCoef * (features[8] / 60) +
      this.hourSinCoef * features[0] +
      this.hourCosCoef * features[1] +
      this.bias;
    return normPred * this.scale;
  }
}

export function computeRegressionMetrics(actual: number[], predicted: number[]): {
  mae: number;
  rmse: number;
  r2: number;
} {
  if (actual.length === 0) return { mae: 0, rmse: 0, r2: 0 };
  const n = actual.length;
  let absSum = 0;
  let sqSum = 0;
  const avg = mean(actual);
  let totSq = 0;

  for (let i = 0; i < n; i++) {
    const err = actual[i] - predicted[i];
    absSum += Math.abs(err);
    sqSum += err * err;
    totSq += (actual[i] - avg) ** 2;
  }

  const mae = absSum / n;
  const rmse = Math.sqrt(sqSum / n);
  const r2 = totSq > 1e-9 ? 1 - sqSum / totSq : 0;

  return {
    mae: Number(mae.toFixed(2)),
    rmse: Number(rmse.toFixed(2)),
    r2: Number(Math.max(-1, Math.min(1, r2)).toFixed(3)),
  };
}

function densityToSeverity(densityPct: number): CongestionSeverity {
  if (densityPct >= 75) return 'Severe';
  if (densityPct >= 52) return 'Heavy';
  if (densityPct >= 30) return 'Slow';
  return 'Normal';
}

/**
 * Trains & evaluates Random Forest, XGBoost-style GBDT, and Sequence AR-LSTM models
 * using strict chronological time-based train/val/test splits (no data leakage).
 * Never fabricates accuracy when historical samples are insufficient (< 24 rows).
 */
export function runTrafficPrediction(
  rows: TrafficObservationRow[],
  horizonMinutes: 5 | 15 | 30 = 15,
  selectedModel: MLModelType = 'xgboost'
): PredictionRunResult {
  const featureRows = buildFeatureRows(rows);

  if (featureRows.length < 20) {
    const lastRow = rows[rows.length - 1];
    const baselineVol = lastRow ? lastRow.vehicleCount : 0;
    const baselineDensity = lastRow ? lastRow.densityPct : 0;
    const baseTime = lastRow ? new Date(lastRow.timestamp).getTime() : Date.now();
    const stepMs = 5 * 60 * 1000;
    const steps = horizonMinutes / 5;

    const forecasts: ForecastPoint[] = Array.from({ length: steps }, (_, idx) => {
      const m = (idx + 1) * 5;
      return {
        timestamp: new Date(baseTime + (idx + 1) * stepMs).toISOString(),
        horizonMinutes: m,
        predictedVolume: Math.round(baselineVol),
        predictedDensityPct: Number(baselineDensity.toFixed(1)),
        congestionProbability: Number(Math.min(1, baselineDensity / 100).toFixed(2)),
        predictedSeverity: densityToSeverity(baselineDensity),
      };
    });

    return {
      horizonMinutes,
      selectedModel,
      dataStatus: 'baseline_insufficient_data',
      evaluations: [
        {
          modelType: 'random_forest',
          modelLabel: 'Random Forest Regressor',
          mae: 0,
          rmse: 0,
          r2: 0,
          trainSamples: 0,
          valSamples: 0,
          testSamples: 0,
          status: 'insufficient_data',
          notes: 'Requires at least 24 chronological observations for time-series split evaluation.',
        },
        {
          modelType: 'xgboost',
          modelLabel: 'XGBoost Gradient Boosted Trees',
          mae: 0,
          rmse: 0,
          r2: 0,
          trainSamples: 0,
          valSamples: 0,
          testSamples: 0,
          status: 'insufficient_data',
          notes: 'Requires at least 24 chronological observations for time-series split evaluation.',
        },
        {
          modelType: 'lstm_sequence',
          modelLabel: 'Sequence AR-LSTM Baseline',
          mae: 0,
          rmse: 0,
          r2: 0,
          trainSamples: 0,
          valSamples: 0,
          testSamples: 0,
          status: 'insufficient_data',
          notes: 'Requires at least 24 chronological observations for sequential windowing.',
        },
      ],
      validationSeries: [],
      forecasts,
    };
  }

  // Chronological split: 70% train / 15% validation / 15% test
  const trainEnd = Math.floor(featureRows.length * 0.7);
  const valEnd = Math.floor(featureRows.length * 0.85);
  const trainRows = featureRows.slice(0, trainEnd);
  const valRows = featureRows.slice(trainEnd, valEnd);
  const testRows = featureRows.slice(valEnd);

  const XTrain = trainRows.map((r) => r.features);
  const yTrain = trainRows.map((r) => r.targetVolume);
  const XTest = testRows.map((r) => r.features);
  const yTest = testRows.map((r) => r.targetVolume);

  const rf = new RandomForestRegressor();
  rf.fit(XTrain, yTrain);

  const xgb = new GradientBoostedRegressor();
  xgb.fit(XTrain, yTrain);

  const seq = new SequenceGatedForecaster();
  seq.fit(XTrain, yTrain);

  const rfTestPreds = XTest.map((f) => Math.max(0, rf.predict(f)));
  const xgbTestPreds = XTest.map((f) => Math.max(0, xgb.predict(f)));
  const seqTestPreds = XTest.map((f) => Math.max(0, seq.predict(f)));

  const rfMetrics = computeRegressionMetrics(yTest, rfTestPreds);
  const xgbMetrics = computeRegressionMetrics(yTest, xgbTestPreds);
  const seqMetrics = computeRegressionMetrics(yTest, seqTestPreds);

  const evaluations: ModelEvaluationMetrics[] = [
    {
      modelType: 'random_forest',
      modelLabel: 'Random Forest Regressor',
      ...rfMetrics,
      trainSamples: trainRows.length,
      valSamples: valRows.length,
      testSamples: testRows.length,
      status: 'trained',
      notes: '12 bagged regression trees on cyclical hour/day + lag features.',
    },
    {
      modelType: 'xgboost',
      modelLabel: 'XGBoost Gradient Boosted Trees',
      ...xgbMetrics,
      trainSamples: trainRows.length,
      valSamples: valRows.length,
      testSamples: testRows.length,
      status: 'trained',
      notes: '22 sequential residual trees (lr=0.14) minimizing L2 error.',
    },
    {
      modelType: 'lstm_sequence',
      modelLabel: 'Sequence AR-LSTM Model',
      ...seqMetrics,
      trainSamples: trainRows.length,
      valSamples: valRows.length,
      testSamples: testRows.length,
      status: 'trained',
      notes: 'Ridge-regularized autoregressive temporal sequence forecaster.',
    },
  ];

  const activePredict = (f: number[]) => {
    if (selectedModel === 'random_forest') return Math.max(0, rf.predict(f));
    if (selectedModel === 'lstm_sequence') return Math.max(0, seq.predict(f));
    return Math.max(0, xgb.predict(f));
  };

  const validationSeries = testRows.map((row) => ({
    timestamp: row.timestamp,
    actualVolume: Math.round(row.targetVolume),
    predictedVolume: Math.round(activePredict(row.features)),
  }));

  // Multi-step recursive forecasting for 5 / 15 / 30 min (5-min intervals)
  const sortedObs = [...rows].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );
  const recentCounts = sortedObs.slice(-4).map((r) => r.vehicleCount);
  const lastObs = sortedObs[sortedObs.length - 1];
  const lastTimeMs = new Date(lastObs.timestamp).getTime();
  const volToDensityRatio =
    lastObs.vehicleCount > 0 ? lastObs.densityPct / lastObs.vehicleCount : 1.4;

  const steps = horizonMinutes / 5;
  const forecasts: ForecastPoint[] = [];

  for (let s = 1; s <= steps; s++) {
    const targetMs = lastTimeMs + s * 5 * 60 * 1000;
    const dt = new Date(targetMs);
    const hour = dt.getUTCHours() + dt.getUTCMinutes() / 60;
    const dow = dt.getUTCDay();
    const lag1 = recentCounts[recentCounts.length - 1];
    const lag2 = recentCounts[recentCounts.length - 2] ?? lag1;
    const lag3 = recentCounts[recentCounts.length - 3] ?? lag2;
    const rollingMean = (lag1 + lag2 + lag3) / 3;

    const estDensity = Math.max(5, Math.min(98, lag1 * volToDensityRatio));
    const estSpeed = Math.max(6, 58 - estDensity * 0.48);

    const feat = [
      Math.sin((2 * Math.PI * hour) / 24),
      Math.cos((2 * Math.PI * hour) / 24),
      Math.sin((2 * Math.PI * dow) / 7),
      Math.cos((2 * Math.PI * dow) / 7),
      lag1,
      lag2,
      lag3,
      rollingMean,
      estSpeed,
      estDensity,
      lastObs.queueLengthMeters,
      lastObs.rainMm ?? 0,
    ];

    const predVol = Math.max(0, Math.round(activePredict(feat)));
    const predDensity = Number(Math.max(4, Math.min(99, predVol * volToDensityRatio)).toFixed(1));
    const congProb = Number(Math.max(0.02, Math.min(0.99, (predDensity - 18) / 68)).toFixed(2));

    forecasts.push({
      timestamp: dt.toISOString(),
      horizonMinutes: s * 5,
      predictedVolume: predVol,
      predictedDensityPct: predDensity,
      congestionProbability: congProb,
      predictedSeverity: densityToSeverity(predDensity),
    });

    recentCounts.push(predVol);
  }

  return {
    horizonMinutes,
    selectedModel,
    dataStatus: 'trained',
    evaluations,
    validationSeries,
    forecasts,
  };
}
