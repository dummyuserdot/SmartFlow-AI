import React, { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { apiFetch } from '../lib/api';

interface RiskRow {
  id: number;
  camera_id: string;
  camera_name: string;
  road_name: string;
  track_id: number;
  indicator_type: string;
  risk_score: number;
  risk_level: 'Low' | 'Medium' | 'High' | 'Critical';
  evidence: string;
  calibrated_speed: number;
  is_demo: number;
  created_at: string;
}

export const RiskAnalysisPage: React.FC = () => {
  const [events, setEvents] = useState<RiskRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ riskEvents: RiskRow[] }>('/api/risk/events')
      .then((d) => setEvents(d.riskEvents))
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      <div className="p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
        <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
          <div className="font-semibold text-slate-900 dark:text-white">
            Research-Oriented Risk Indicators (Advisory Only)
          </div>
          <p>
            This module identifies behavioral traffic risk indicators (sudden deceleration proxies, lateral trajectory shifts,
            converging Time-to-Collision proximity, and wrong-way motion). It does not claim guaranteed accident prediction
            and explicitly flags uncalibrated pixel-space displacement proxies where camera homography is absent.
          </p>
        </div>
      </div>

      <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-x-auto">
        {loading ? (
          <div className="p-6 text-xs text-slate-500">Loading risk events...</div>
        ) : events.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">No trajectory risk indicators recorded yet.</div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-3 px-4 font-medium">Track ID</th>
                <th className="py-3 px-4 font-medium">Indicator Type</th>
                <th className="py-3 px-4 font-medium">Risk Level</th>
                <th className="py-3 px-4 font-medium text-right">Score</th>
                <th className="py-3 px-4 font-medium">Camera & Road</th>
                <th className="py-3 px-4 font-medium">Supporting Evidence</th>
                <th className="py-3 px-4 font-medium text-right">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {events.map((ev) => {
                const lvlColor =
                  ev.risk_level === 'Critical'
                    ? 'text-red-600 dark:text-red-400'
                    : ev.risk_level === 'High'
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-blue-600 dark:text-cyan-400';
                return (
                  <tr key={ev.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono tabular-nums font-semibold">#{ev.track_id}</td>
                    <td className="py-3 px-4 capitalize">{ev.indicator_type.replace(/_/g, ' ')}</td>
                    <td className={`py-3 px-4 font-semibold ${lvlColor}`}>{ev.risk_level}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{ev.risk_score}/100</td>
                    <td className="py-3 px-4">
                      <div>{ev.camera_name}</div>
                      <div className="text-slate-500">{ev.road_name}</div>
                    </td>
                    <td className="py-3 px-4 max-w-md text-slate-600 dark:text-slate-300">
                      {ev.evidence}
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {ev.calibrated_speed ? 'Calibrated homography' : 'Uncalibrated pixel-space proxy'} · {ev.is_demo ? 'Demo seed' : 'Live CV'}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500">
                      {new Date(ev.created_at).toLocaleString()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
