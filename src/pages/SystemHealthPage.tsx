import React, { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

interface HealthPayload {
  uptimeSeconds: number;
  nodeVersion: string;
  memoryMb: { rss: number; heapUsed: number };
  websocketClients: number;
  tableCounts: Record<string, number>;
  logs: Array<{
    id: number;
    actor_email: string;
    action: string;
    resource: string;
    status: string;
    details: string;
    created_at: string;
  }>;
}

export const SystemHealthPage: React.FC = () => {
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [tab, setTab] = useState<'health' | 'fyp'>('health');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<HealthPayload>('/api/system/health')
      .then(setHealth)
      .catch((err) => setError((err as Error).message));
  }, []);

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg w-full sm:w-fit">
        <button
          type="button"
          onClick={() => setTab('health')}
          className={`flex-1 sm:flex-initial px-3 py-1.5 text-xs font-medium rounded-md ${
            tab === 'health' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Runtime Telemetry & Audit Logs
        </button>
        <button
          type="button"
          onClick={() => setTab('fyp')}
          className={`flex-1 sm:flex-initial px-3 py-1.5 text-xs font-medium rounded-md ${
            tab === 'fyp' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          FYP Architecture & Methodology
        </button>
      </div>

      {tab === 'health' && health && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
            <div className="p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500">Server Uptime</div>
              <div className="mt-1 text-xl font-display font-bold font-mono tabular-nums">{health.uptimeSeconds}s</div>
              <div className="text-xs text-slate-500 font-mono">{health.nodeVersion}</div>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500">Memory Footprint</div>
              <div className="mt-1 text-xl font-display font-bold font-mono tabular-nums">{health.memoryMb.rss} MB</div>
              <div className="text-xs text-slate-500 font-mono">Heap {health.memoryMb.heapUsed} MB</div>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500">Active WebSockets</div>
              <div className="mt-1 text-xl font-display font-bold font-mono tabular-nums">{health.websocketClients}</div>
              <div className="text-xs text-slate-500">/ws/traffic & /ws/alerts</div>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500">Database Records</div>
              <div className="mt-1 text-xl font-display font-bold font-mono tabular-nums">
                {Object.values(health.tableCounts).reduce((a, b) => a + b, 0)}
              </div>
              <div className="text-xs text-slate-500">Measurements: {health.tableCounts.measurements}</div>
            </div>
          </div>

          <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-x-auto">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-display text-sm font-semibold">
              Security & System Audit Log
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Timestamp</th>
                  <th className="py-2.5 px-4 font-medium">Actor</th>
                  <th className="py-2.5 px-4 font-medium">Action</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {health.logs.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500">{new Date(l.created_at).toLocaleString()}</td>
                    <td className="py-2.5 px-4">{l.actor_email}</td>
                    <td className="py-2.5 px-4 font-mono">{l.action}</td>
                    <td className={`py-2.5 px-4 font-medium capitalize ${l.status === 'denied' || l.status === 'error' ? 'text-red-500' : 'text-emerald-600 dark:text-emerald-400'}`}>
                      {l.status}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{l.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'fyp' && (
        <div className="p-6 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            SmartFlow AI — Final Year Project Technical Specification
          </h2>
          <p>
            <strong>Architecture:</strong> Full-stack intelligent traffic operations platform combining real-time Computer Vision
            vehicle detection & ByteTrack two-stage IoU/Kalman tracking, virtual counting-line deduplication, PCU-weighted lane density
            classification, chronological ML traffic volume forecasting (Random Forest, Gradient Boosted Trees, Sequence AR-LSTM),
            evidence-based risk indicator scoring, and fairness-constrained adaptive traffic signal optimization with discrete-time simulation.
          </p>
          <p>
            <strong>Repository Deliverables:</strong> Complete Python/PyTorch/Ultralytics YOLO/FastAPI/SUMO reference modules reside under
            <code className="mx-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono">ai_engine/</code> and full 24-section
            academic thesis documentation resides in <code className="mx-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono">docs/FYP_DOCUMENTATION.md</code>.
          </p>
          <p>
            <strong>Scientific & Safety Honesty:</strong> Disconnected RTSP endpoints report explicit offline status; uncalibrated camera
            trajectories flag braking indicators as pixel-space proxies; ML evaluation enforces chronological train/val/test splits without data
            leakage; and adaptive signal optimization operates strictly in advisory/simulation mode.
          </p>
        </div>
      )}
    </div>
  );
};
