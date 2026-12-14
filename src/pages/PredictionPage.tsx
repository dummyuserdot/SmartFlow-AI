import React, { useEffect, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Play } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { MLModelType, PredictionRunResult } from '../engine/types';

export const PredictionPage: React.FC = () => {
  const [roads, setRoads] = useState<Array<{ id: string; name: string }>>([]);
  const [roadId, setRoadId] = useState('all');
  const [horizonMinutes, setHorizonMinutes] = useState<5 | 15 | 30>(15);
  const [modelType, setModelType] = useState<MLModelType>('xgboost');
  const [result, setResult] = useState<PredictionRunResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runForecast = async (
    rId = roadId,
    horizon = horizonMinutes,
    mType = modelType
  ) => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<PredictionRunResult>('/api/predictions/run', {
        method: 'POST',
        body: JSON.stringify({ roadId: rId, horizonMinutes: horizon, modelType: mType }),
      });
      setResult(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    apiFetch<{ roads: Array<{ id: string; name: string }> }>('/api/roads')
      .then((d) => setRoads(d.roads))
      .catch((err) => setError((err as Error).message));
    runForecast('all', 15, 'xgboost');
  }, []);

  const chartData = [
    ...(result?.validationSeries ?? []).map((v) => ({
      label: new Date(v.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      actual: v.actualVolume,
      predicted: v.predictedVolume,
    })),
    ...(result?.forecasts ?? []).map((f) => ({
      label: `+${f.horizonMinutes}m`,
      actual: undefined,
      predicted: f.predictedVolume,
    })),
  ];

  return (
    <div className="space-y-6">
      <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 flex flex-wrap items-end gap-4">
        <div className="w-full sm:w-auto">
          <label htmlFor="pred-road" className="block text-xs font-medium mb-1">Target Corridor / Road</label>
          <select
            id="pred-road"
            value={roadId}
            onChange={(e) => setRoadId(e.target.value)}
            className="w-full sm:w-auto max-w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="all">All Roads Combined</option>
            {roads.map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
        </div>

        <div className="w-full sm:w-auto">
          <label htmlFor="pred-model" className="block text-xs font-medium mb-1">Forecasting Model</label>
          <select
            id="pred-model"
            value={modelType}
            onChange={(e) => setModelType(e.target.value as MLModelType)}
            className="w-full sm:w-auto max-w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="xgboost">XGBoost Gradient Boosted Trees</option>
            <option value="random_forest">Random Forest Regressor</option>
            <option value="lstm_sequence">Sequence AR-LSTM Model</option>
          </select>
        </div>

        <div>
          <span className="block text-xs font-medium mb-1">Horizon</span>
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {([5, 15, 30] as const).map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHorizonMinutes(h)}
                className={`px-3 py-2 text-xs font-mono rounded-md whitespace-nowrap ${
                  horizonMinutes === h
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {h} min
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => runForecast(roadId, horizonMinutes, modelType)}
          disabled={loading}
          className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-medium whitespace-nowrap"
        >
          <Play className="w-3.5 h-3.5" />
          <span>{loading ? 'Training & Evaluating...' : 'Train & Forecast'}</span>
        </button>
      </div>

      {error && <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 text-xs text-red-600">{error}</div>}

      {result && (
        <>
          {result.dataStatus === 'baseline_insufficient_data' && (
            <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300">
              Baseline mode: fewer than 24 chronological observations exist for this filter. Accuracy metrics are withheld instead of fabricated.
            </div>
          )}

          {/* Model Evaluation Comparison */}
          <div className="grid md:grid-cols-3 gap-4">
            {result.evaluations.map((ev) => (
              <div
                key={ev.modelType}
                className={`p-4 rounded-xl bg-white dark:bg-[#111827] border ${
                  ev.modelType === result.selectedModel
                    ? 'border-blue-500 dark:border-cyan-500'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">{ev.modelLabel}</div>
                  {ev.modelType === result.selectedModel && (
                    <span className="text-[11px] font-medium text-blue-600 dark:text-cyan-400">Active</span>
                  )}
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <div className="text-slate-500">MAE</div>
                    <div className="font-mono tabular-nums font-semibold text-sm">{ev.mae}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">RMSE</div>
                    <div className="font-mono tabular-nums font-semibold text-sm">{ev.rmse}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">R²</div>
                    <div className="font-mono tabular-nums font-semibold text-sm">{ev.r2}</div>
                  </div>
                </div>
                <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                  Split (chronological): {ev.trainSamples} train · {ev.valSamples} val · {ev.testSamples} test
                </div>
              </div>
            ))}
          </div>

          <div className="grid lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-sm font-semibold">Actual vs Predicted Traffic Volume (Held-Out Test + Horizon)</h2>
                <span className="text-xs text-slate-500">Zero-leakage chronological split</span>
              </div>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                    <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: '12px', color: '#f8fafc' }} />
                    <Line type="monotone" dataKey="actual" name="Actual Volume" stroke="#22c55e" strokeWidth={2} />
                    <Line type="monotone" dataKey="predicted" name="Predicted Volume" stroke="#3b82f6" strokeWidth={2} strokeDasharray="4 4" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
              <h3 className="font-display text-sm font-semibold">Short-Term Forecast ({result.horizonMinutes}m)</h3>
              <div className="space-y-2.5">
                {result.forecasts.map((f) => (
                  <div key={f.horizonMinutes} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold">+{f.horizonMinutes} min</span>
                      <span className="font-medium text-blue-600 dark:text-cyan-400">{f.predictedSeverity}</span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      <span>Volume: {f.predictedVolume} veh</span>
                      <span>Density: {f.predictedDensityPct}%</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 font-mono">
                      Congestion prob: {(f.congestionProbability * 100).toFixed(0)}%
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
