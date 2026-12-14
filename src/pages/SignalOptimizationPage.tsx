import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Play, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { ApproachInput, ApproachRecommendation, SignalSimulationResult } from '../engine/types';

export const SignalOptimizationPage: React.FC = () => {
  const [approaches, setApproaches] = useState<ApproachInput[]>([]);
  const [recommendations, setRecommendations] = useState<ApproachRecommendation[]>([]);
  const [proposedNextPhase, setProposedNextPhase] = useState('');
  const [cycleSeconds, setCycleSeconds] = useState(0);
  const [durationMinutes, setDurationMinutes] = useState(15);
  const [simulation, setSimulation] = useState<SignalSimulationResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [simulating, setSimulating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runSimulation = async (inputApproaches: ApproachInput[], mins = durationMinutes) => {
    setSimulating(true);
    setError(null);
    try {
      const res = await apiFetch<{
        recommendation: { cycleSeconds: number; proposedNextPhase: string; recommendations: ApproachRecommendation[] };
        simulation: SignalSimulationResult;
      }>('/api/signals/simulate', {
        method: 'POST',
        body: JSON.stringify({ approaches: inputApproaches, durationMinutes: mins }),
      });
      setRecommendations(res.recommendation.recommendations);
      setProposedNextPhase(res.recommendation.proposedNextPhase);
      setCycleSeconds(res.recommendation.cycleSeconds);
      setSimulation(res.simulation);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSimulating(false);
    }
  };

  useEffect(() => {
    apiFetch<{
      approaches: ApproachInput[];
      cycleSeconds: number;
      proposedNextPhase: string;
      recommendations: ApproachRecommendation[];
    }>('/api/signals/recommendations')
      .then((d) => {
        setApproaches(d.approaches);
        setRecommendations(d.recommendations);
        setProposedNextPhase(d.proposedNextPhase);
        setCycleSeconds(d.cycleSeconds);
        return runSimulation(d.approaches, 15);
      })
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }, []);

  const updateApproachField = (idx: number, field: keyof ApproachInput, value: number) => {
    setApproaches((prev) =>
      prev.map((a, i) => (i === idx ? { ...a, [field]: value } : a))
    );
  };

  if (loading) {
    return <div className="h-96 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />;
  }

  const timelineChartData =
    simulation?.fixedTime.timeline.map((f, i) => ({
      minute: `${f.minute}m`,
      fixedQueue: f.avgQueue,
      adaptiveQueue: simulation.adaptive.timeline[i]?.avgQueue ?? f.avgQueue,
      fixedWait: f.avgWait,
      adaptiveWait: simulation.adaptive.timeline[i]?.avgWait ?? f.avgWait,
    })) ?? [];

  const phaseComparisonData = recommendations.map((r) => ({
    road: r.roadId.toUpperCase(),
    fixedGreen: r.fixedBaselineGreenSeconds,
    adaptiveGreen: r.recommendedGreenSeconds,
  }));

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      <div className="p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
        <div className="text-xs text-slate-600 dark:text-slate-300">
          <span className="font-semibold text-slate-900 dark:text-white">Advisory Recommendation & Simulation Mode: </span>
          SmartFlow AI computes fairness-constrained signal timings (min 12s, max 60s, anti-starvation cap 90s) and never directly actuates real-world field controllers without certified hardware interlocks and human supervision.
        </div>
      </div>

      {/* Approach Demand Editor */}
      <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-sm font-semibold">Intersection Approach Demand & Constraints</h2>
            <p className="text-xs text-slate-500">
              Proposed Next Phase: <strong className="text-emerald-600 dark:text-emerald-400">{proposedNextPhase}</strong> · Total Cycle: <span className="font-mono">{cycleSeconds}s</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Simulation duration"
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value))}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value={10}>10 min Simulation</option>
              <option value={15}>15 min Simulation</option>
              <option value={30}>30 min Simulation</option>
            </select>
            <button
              type="button"
              onClick={() => runSimulation(approaches, durationMinutes)}
              disabled={simulating}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-medium whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5 shrink-0" />
              <span>{simulating ? 'Simulating...' : 'Run Simulation'}</span>
            </button>
          </div>
        </div>

        <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          {approaches.map((app, idx) => {
            const rec = recommendations.find((r) => r.roadId === app.roadId);
            return (
              <div key={app.roadId} className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900/70 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold truncate">{app.roadName}</div>
                  <span className={`text-[11px] font-mono font-bold ${rec?.currentState === 'GREEN' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
                    {rec?.currentState ?? 'RED'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Waiting Veh</label>
                    <input
                      type="number"
                      min={0}
                      max={150}
                      value={app.waitingVehicles}
                      onChange={(e) => updateApproachField(idx, 'waitingVehicles', Number(e.target.value))}
                      className="w-full px-2 py-1 font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Avg Wait (s)</label>
                    <input
                      type="number"
                      min={0}
                      max={180}
                      value={app.avgWaitSeconds}
                      onChange={(e) => updateApproachField(idx, 'avgWaitSeconds', Number(e.target.value))}
                      className="w-full px-2 py-1 font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>

                {rec && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Recommended Green:</span>
                      <span className="font-mono font-bold text-blue-600 dark:text-cyan-400">
                        {rec.recommendedGreenSeconds}s (vs {rec.fixedBaselineGreenSeconds}s fixed)
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">{rec.reason}</div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {simulation && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500">Avg Wait Reduction</div>
              <div className="mt-1 text-2xl font-display font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {simulation.improvements.waitReductionPct}%
              </div>
              <div className="text-xs text-slate-500 font-mono">
                {simulation.fixedTime.avgWaitSeconds}s → {simulation.adaptive.avgWaitSeconds}s
              </div>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500">Queue Length Reduction</div>
              <div className="mt-1 text-2xl font-display font-bold font-mono tabular-nums text-blue-600 dark:text-cyan-400">
                {simulation.improvements.queueReductionPct}%
              </div>
              <div className="text-xs text-slate-500 font-mono">
                {simulation.fixedTime.avgQueueLength} → {simulation.adaptive.avgQueueLength} veh
              </div>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500">Throughput Gain</div>
              <div className="mt-1 text-2xl font-display font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                +{simulation.improvements.throughputGainPct}%
              </div>
              <div className="text-xs text-slate-500 font-mono">
                {simulation.fixedTime.totalThroughput} → {simulation.adaptive.totalThroughput} veh
              </div>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500">Max Starvation Wait</div>
              <div className="mt-1 text-2xl font-display font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {simulation.adaptive.maxWaitSeconds}s
              </div>
              <div className="text-xs text-slate-500 font-mono">
                Fixed max: {simulation.fixedTime.maxWaitSeconds}s
              </div>
            </div>
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <h3 className="font-display text-sm font-semibold mb-4">Fixed-Time vs Adaptive Queue Length Over Time</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={timelineChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                    <XAxis dataKey="minute" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                    <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: '12px', color: '#f8fafc' }} />
                    <Legend />
                    <Line type="monotone" dataKey="fixedQueue" name="Fixed-Time Queue" stroke="#f59e0b" strokeWidth={2} />
                    <Line type="monotone" dataKey="adaptiveQueue" name="Adaptive Queue" stroke="#06b6d4" strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <h3 className="font-display text-sm font-semibold mb-4">Recommended Green Split vs Fixed Baseline (Seconds)</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={phaseComparisonData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                    <XAxis dataKey="road" tick={{ fontSize: 10, fill: '#94a3b8' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                    <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: '12px', color: '#f8fafc' }} />
                    <Legend />
                    <Bar dataKey="fixedGreen" name="Fixed Baseline (s)" fill="#64748b" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="adaptiveGreen" name="Adaptive Green (s)" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
