import React, { useEffect, useState } from 'react';
import { Check, CheckCircle2, Search } from 'lucide-react';
import { apiFetch, type SessionUser } from '../lib/api';

interface AlertRow {
  id: number;
  camera_id: string | null;
  road_id: string | null;
  category: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  details: string;
  is_read: number;
  is_resolved: number;
  resolved_at: string | null;
  is_demo: number;
  created_at: string;
}

export const AlertsPage: React.FC<{ user: SessionUser; onChanged: () => void; refreshNonce: number }> = ({
  user,
  onChanged,
  refreshNonce,
}) => {
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [severity, setSeverity] = useState('all');
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const canResolve = user.role === 'admin' || user.role === 'operator';

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ severity, status, search });
      const res = await apiFetch<{ alerts: AlertRow[] }>(`/api/alerts?${qs.toString()}`);
      setAlerts(res.alerts);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [severity, status, search, refreshNonce]);

  const markRead = async (id: number) => {
    setError(null);
    try {
      await apiFetch(`/api/alerts/${id}/read`, { method: 'PATCH' });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const resolveAlert = async (id: number) => {
    setError(null);
    try {
      await apiFetch(`/api/alerts/${id}/resolve`, { method: 'PATCH' });
      await load();
      onChanged();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search alerts by title or details..."
            aria-label="Search alerts"
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
          />
        </div>
        <div className="flex items-center gap-3">
          <select
            aria-label="Filter by severity"
            value={severity}
            onChange={(e) => setSeverity(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
          >
            <option value="all">All Severities</option>
            <option value="critical">Critical</option>
            <option value="warning">Warning</option>
            <option value="info">Info</option>
          </select>
          <select
            aria-label="Filter by resolution status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
          >
            <option value="all">All Statuses</option>
            <option value="open">Unresolved</option>
            <option value="resolved">Resolved</option>
          </select>
        </div>
      </div>

      <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
        {loading ? (
          <div className="p-6 text-xs text-slate-500">Loading alerts...</div>
        ) : alerts.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">No alerts match your current filters.</div>
        ) : (
          alerts.map((a) => {
            const sevColor =
              a.severity === 'critical'
                ? 'text-red-600 dark:text-red-400'
                : a.severity === 'warning'
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-blue-600 dark:text-cyan-400';
            return (
              <div key={a.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`font-semibold uppercase ${sevColor}`}>{a.severity}</span>
                    <span aria-hidden="true" className="text-slate-400">·</span>
                    <span className="text-slate-600 dark:text-slate-300">{a.category}</span>
                    <span aria-hidden="true" className="text-slate-400">·</span>
                    <span className="font-mono text-slate-500">{new Date(a.created_at).toLocaleString()}</span>
                    {a.is_resolved ? (
                      <>
                        <span aria-hidden="true" className="text-slate-400">·</span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">Resolved</span>
                      </>
                    ) : null}
                  </div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">{a.title}</div>
                  <div className="text-xs text-slate-600 dark:text-slate-400">{a.details}</div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!a.is_read && (
                    <button
                      type="button"
                      onClick={() => markRead(a.id)}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Mark Read</span>
                    </button>
                  )}
                  {canResolve && !a.is_resolved && (
                    <button
                      type="button"
                      onClick={() => resolveAlert(a.id)}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Resolve</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
