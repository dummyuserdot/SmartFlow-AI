import React, { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CloudRain, RefreshCw } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { PageId } from '../components/Layout';

interface OverviewResponse {
  kpis: {
    totalVehiclesDetected: number;
    uniqueCountEvents: number;
    activeCameras: number;
    totalCameras: number;
    avgTrafficDensityPct: number;
    congestedRoads: number;
    activeAlerts: number;
    avgVehicleSpeedKmh: number;
    avgWaitingTimeSeconds: number;
    systemProcessingFps: number;
  };
  weather: {
    city: string;
    temperatureC: number | null;
    rainMm: number | null;
    visibilityKm: number | null;
    windKmh: number | null;
    conditionLabel: string;
    isAvailable: boolean;
  };
}

interface SummaryResponse {
  timeSeries: Array<{ timeLabel: string; vehicleCount: number; avgDensity: number; avgSpeed: number }>;
  roadDensity: Array<{
    roadId: string;
    roadName: string;
    vehicleCount: number;
    densityPct: number;
    densityLevel: string;
    congestionSeverity: string;
    avgSpeedKmh: number;
    isDemo: number;
  }>;
  categoryDistribution: Array<{ vehicleClass: string; count: number }>;
  hourlyTrends: Array<{ hourLabel: string; avgVolume: number; avgDensity: number }>;
  congestionEvents: Array<{
    id: number;
    road_name: string;
    severity: string;
    vehicle_count: number;
    avg_speed_kmh: number;
    duration_minutes: number;
  }>;
  cameras: Array<{
    id: string;
    name: string;
    location: string;
    source_type: string;
    status: string;
    fps: number;
  }>;
  recentAlerts: Array<{
    id: number;
    title: string;
    severity: string;
    category: string;
    is_resolved: number;
    created_at: string;
  }>;
}

const CHART_COLORS = ['#3b82f6', '#06b6d4', '#16a34a', '#d97706', '#dc2626'];

export const DashboardPage: React.FC<{ onNavigate: (page: PageId) => void; refreshNonce: number }> = ({
  onNavigate,
  refreshNonce,
}) => {
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, sum] = await Promise.all([
        apiFetch<OverviewResponse>('/api/dashboard/overview'),
        apiFetch<SummaryResponse>('/api/dashboard/traffic-summary'),
      ]);
      setOverview(ov);
      setSummary(sum);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [refreshNonce]);

  if (loading && !overview) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />
          ))}
        </div>
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="h-72 rounded-xl bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />
          <div className="h-72 rounded-xl bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-sm text-red-700 dark:text-red-300 flex items-center justify-between">
        <span>Failed to load dashboard telemetry: {error}</span>
        <button
          type="button"
          onClick={loadData}
          className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-medium whitespace-nowrap"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!overview || !summary) return null;

  const { kpis, weather } = overview;

  const kpiCards = [
    { label: 'Total Vehicles Detected', value: kpis.totalVehiclesDetected.toLocaleString(), sub: `${kpis.uniqueCountEvents} unique line crossings` },
    { label: 'Active Cameras', value: `${kpis.activeCameras} / ${kpis.totalCameras}`, sub: 'Configured & demo feeds' },
    { label: 'Average Traffic Density', value: `${kpis.avgTrafficDensityPct}%`, sub: 'Corridor occupancy mean' },
    { label: 'Congested Roads', value: String(kpis.congestedRoads), sub: 'Heavy or severe severity' },
    { label: 'Active Alerts', value: String(kpis.activeAlerts), sub: 'Unresolved operational events' },
    { label: 'Average Vehicle Speed', value: `${kpis.avgVehicleSpeedKmh} km/h`, sub: 'Latest corridor sample' },
    { label: 'Average Waiting Time', value: `${kpis.avgWaitingTimeSeconds} s`, sub: 'Estimated intersection delay' },
    { label: 'System Processing FPS', value: `${kpis.systemProcessingFps}`, sub: 'Measured CV frame throughput' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="text-xs text-slate-500 dark:text-slate-400">
          Database-backed corridor telemetry · Demo baseline records clearly tagged alongside live video runs
        </div>
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] max-w-full min-w-0">
            <CloudRain className="w-4 h-4 text-blue-500 shrink-0" />
            {weather.isAvailable ? (
              <span className="truncate">
                {weather.city} · {weather.conditionLabel} · {weather.temperatureC}°C · Rain {weather.rainMm} mm
              </span>
            ) : (
              <span className="truncate">{weather.city} · Weather Provider Unavailable</span>
            )}
          </div>
          <button
            type="button"
            onClick={loadData}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* 8 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
        {kpiCards.map((card) => (
          <div
            key={card.label}
            className="p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 min-w-0"
          >
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{card.label}</div>
            <div className="mt-2 text-2xl font-display font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {card.value}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">{card.sub}</div>
          </div>
        ))}
      </div>

      {summary.timeSeries.length === 0 ? (
        <div className="p-10 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-center space-y-3">
          <p className="text-sm font-medium text-slate-900 dark:text-white">No traffic measurements recorded yet.</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">Upload a traffic video or run a live camera feed to generate real measurements.</p>
          <button
            type="button"
            onClick={() => onNavigate('video-upload')}
            className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium"
          >
            Process Video
          </button>
        </div>
      ) : (
        <>
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 min-w-0">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Vehicle Count Over Time
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400">15-min corridor totals</span>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={summary.timeSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                    <XAxis dataKey="timeLabel" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: '12px', color: '#f8fafc' }}
                    />
                    <Area type="monotone" dataKey="vehicleCount" name="Vehicles" stroke="#3b82f6" fill="#3b82f6" fillOpacity={0.18} strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 min-w-0">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Traffic Density Comparison by Road
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400">Current occupancy %</span>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={summary.roadDensity} layout="vertical" margin={{ left: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                    <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11, fill: '#94a3b8' }} />
                    <YAxis dataKey="roadId" type="category" tick={{ fontSize: 11, fill: '#94a3b8' }} width={58} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: '12px', color: '#f8fafc' }}
                    />
                    <Bar dataKey="densityPct" name="Density %" fill="#06b6d4" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="grid lg:grid-cols-3 gap-6">
            <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 min-w-0">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Vehicle Category Distribution
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400">Detected classes</span>
              </div>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={summary.categoryDistribution}
                      dataKey="count"
                      nameKey="vehicleClass"
                      cx="50%"
                      cy="50%"
                      innerRadius={45}
                      outerRadius={78}
                      paddingAngle={2}
                    >
                      {summary.categoryDistribution.map((entry, idx) => (
                        <Cell key={entry.vehicleClass} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: '12px', color: '#f8fafc' }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                {summary.categoryDistribution.map((c, idx) => (
                  <span key={c.vehicleClass} className="flex items-center gap-1.5 capitalize">
                    <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }} />
                    <span>{c.vehicleClass}:</span>
                    <span className="font-mono tabular-nums font-medium">{c.count}</span>
                  </span>
                ))}
              </div>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 min-w-0">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Hourly Traffic Trends
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400">Mean volume by hour</span>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={summary.hourlyTrends}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                    <XAxis dataKey="hourLabel" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: '12px', color: '#f8fafc' }}
                    />
                    <Line type="monotone" dataKey="avgVolume" name="Avg Volume" stroke="#22c55e" strokeWidth={2} dot={false} />
                    <Line type="monotone" dataKey="avgDensity" name="Avg Density %" stroke="#f59e0b" strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 flex flex-col min-w-0">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Camera Health & Active Alerts
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('alerts')}
                  className="inline-flex items-center py-2 px-2.5 -mr-2.5 text-xs font-medium text-blue-600 dark:text-cyan-400 hover:underline whitespace-nowrap"
                >
                  View All
                </button>
              </div>
              <div className="space-y-2.5 text-xs flex-1">
                {summary.cameras.map((cam) => (
                  <div key={cam.id} className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/80 last:border-0">
                    <div className="min-w-0 pr-2">
                      <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{cam.name}</div>
                      <div className="text-slate-500 dark:text-slate-400 truncate">
                        {cam.source_type.replace('_', ' ')} · {cam.location}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className={`font-medium capitalize ${cam.status === 'active' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                        {cam.status}
                      </div>
                      <div className="font-mono tabular-nums text-slate-500">{cam.fps} FPS</div>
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
