import React, { useEffect, useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import { apiFetch, getStoredToken } from '../lib/api';

interface ReportRow {
  id: number;
  recorded_at: string;
  road_name: string;
  camera_name: string;
  vehicle_count: number;
  pcu_load: number;
  density_pct: number;
  congestion_severity: string;
  avg_speed_kmh: number;
  queue_length_m: number;
  flow_rate_vph: number;
  is_demo: number;
}

interface ReportSummary {
  totalRecords: number;
  avgVehicleCount: number;
  avgDensityPct: number;
  avgSpeedKmh: number;
  maxQueueMeters: number;
}

export const ReportsPage: React.FC = () => {
  const [roads, setRoads] = useState<Array<{ id: string; name: string }>>([]);
  const [roadId, setRoadId] = useState('all');
  const [severity, setSeverity] = useState('all');
  const [records, setRecords] = useState<ReportRow[]>([]);
  const [summary, setSummary] = useState<ReportSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ roadId, severity });
      const [rep, rRes] = await Promise.all([
        apiFetch<{ records: ReportRow[]; summary: ReportSummary }>(`/api/reports/traffic?${qs.toString()}`),
        apiFetch<{ roads: Array<{ id: string; name: string }> }>('/api/roads'),
      ]);
      setRecords(rep.records);
      setSummary(rep.summary);
      setRoads(rRes.roads);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [roadId, severity]);

  const handleDownloadCsv = async () => {
    setError(null);
    try {
      const token = getStoredToken();
      const qs = new URLSearchParams({ roadId, severity });
      const resp = await fetch(`/api/reports/export?${qs.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!resp.ok) {
        throw new Error(`CSV export failed (${resp.status})`);
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `smartflow-traffic-report-${Date.now()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDownloadPdf = async () => {
    setError(null);
    try {
      const { jsPDF } = await import('jspdf');
      const doc = new jsPDF();
      const pageWidth = doc.internal.pageSize.getWidth() - 28;
      doc.setFontSize(15);
      doc.text('SmartFlow AI — Traffic Operations & Analytics Report', 14, 18);
      doc.setFontSize(10);
      doc.text(`Generated: ${new Date().toISOString()}`, 14, 25);
      const summaryText = `Summary (${summary?.totalRecords ?? 0} records): Avg Vehicles=${summary?.avgVehicleCount ?? 0} | Avg Density=${summary?.avgDensityPct ?? 0}% | Avg Speed=${summary?.avgSpeedKmh ?? 0} km/h | Max Queue=${summary?.maxQueueMeters ?? 0}m`;
      const wrappedSummary = doc.splitTextToSize(summaryText, pageWidth) as string[];
      doc.text(wrappedSummary, 14, 32);

      let y = 34 + wrappedSummary.length * 5.5;
      doc.setFontSize(9);
      doc.text('Timestamp | Road | Vehicles | Density | Severity | Speed', 14, y);
      y += 6;
      for (const r of records.slice(0, 32)) {
        const line = `${new Date(r.recorded_at).toLocaleString()} | ${r.road_name.slice(0, 22)} | ${r.vehicle_count} | ${r.density_pct}% | ${r.congestion_severity} | ${r.avg_speed_kmh} km/h`;
        const wrappedLine = doc.splitTextToSize(line, pageWidth) as string[];
        if (y + wrappedLine.length * 5 > 280) {
          doc.addPage();
          y = 18;
        }
        doc.text(wrappedLine, 14, y);
        y += wrappedLine.length * 5;
      }
      doc.save(`smartflow-report-${Date.now()}.pdf`);
    } catch (err) {
      setError(`PDF export failed: ${(err as Error).message}`);
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
          <select
            aria-label="Filter report by road"
            value={roadId}
            onChange={(e) => setRoadId(e.target.value)}
            className="w-full sm:w-auto max-w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="all">All Roads</option>
            {roads.map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>

          <select
            aria-label="Filter report by severity"
            value={severity}
            onChange={(e) => setSeverity(e.target.value)}
            className="w-full sm:w-auto max-w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="all">All Severities</option>
            <option value="Normal">Normal</option>
            <option value="Slow">Slow</option>
            <option value="Heavy">Heavy</option>
            <option value="Severe">Severe</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>Export PDF Report</span>
          </button>
        </div>
      </div>

      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-4">
          <div className="p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500">Matched Records</div>
            <div className="mt-1 text-xl font-display font-bold font-mono tabular-nums">{summary.totalRecords}</div>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500">Avg Vehicle Count</div>
            <div className="mt-1 text-xl font-display font-bold font-mono tabular-nums">{summary.avgVehicleCount ?? 0}</div>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500">Avg Density</div>
            <div className="mt-1 text-xl font-display font-bold font-mono tabular-nums">{summary.avgDensityPct ?? 0}%</div>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500">Avg Speed</div>
            <div className="mt-1 text-xl font-display font-bold font-mono tabular-nums">{summary.avgSpeedKmh ?? 0} km/h</div>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500">Max Queue</div>
            <div className="mt-1 text-xl font-display font-bold font-mono tabular-nums">{summary.maxQueueMeters ?? 0} m</div>
          </div>
        </div>
      )}

      <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-x-auto">
        {loading ? (
          <div className="p-6 text-xs text-slate-500">Loading report records...</div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-3 px-4 font-medium">Timestamp</th>
                <th className="py-3 px-4 font-medium">Road</th>
                <th className="py-3 px-4 font-medium">Camera</th>
                <th className="py-3 px-4 font-medium text-right">Vehicles</th>
                <th className="py-3 px-4 font-medium text-right">Density</th>
                <th className="py-3 px-4 font-medium">Severity</th>
                <th className="py-3 px-4 font-medium text-right">Speed</th>
                <th className="py-3 px-4 font-medium text-right">Queue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {records.slice(0, 60).map((r) => (
                <tr key={r.id}>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500">{new Date(r.recorded_at).toLocaleString()}</td>
                  <td className="py-2.5 px-4">{r.road_name}</td>
                  <td className="py-2.5 px-4">{r.camera_name}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.vehicle_count}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.density_pct}%</td>
                  <td className="py-2.5 px-4">{r.congestion_severity}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.avg_speed_kmh} km/h</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.queue_length_m} m</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
