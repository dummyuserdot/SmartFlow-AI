import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch } from '../lib/api';

interface DensityRow {
  id: number;
  road_id: string;
  road_name: string;
  vehicle_count: number;
  pcu_load: number;
  density_pct: number;
  density_level: string;
  congestion_severity: string;
  avg_speed_kmh: number;
  queue_length_m: number;
  flow_rate_vph: number;
  recorded_at: string;
}

interface WeatherObsRow {
  id: number;
  city: string;
  condition_label: string;
  temperature_c: number | null;
  rain_mm: number | null;
  visibility_km: number | null;
  recorded_at: string;
}

export const AnalyticsPage: React.FC = () => {
  const [measurements, setMeasurements] = useState<DensityRow[]>([]);
  const [weatherHistory, setWeatherHistory] = useState<WeatherObsRow[]>([]);
  const [weather, setWeather] = useState<{
    city: string;
    conditionLabel: string;
    temperatureC: number | null;
    rainMm: number | null;
    visibilityKm: number | null;
    isAvailable: boolean;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiFetch<{ measurements: DensityRow[] }>('/api/traffic/density'),
      apiFetch<{ weather: typeof weather }>('/api/dashboard/overview'),
      apiFetch<{ observations: WeatherObsRow[] }>('/api/weather/history'),
    ])
      .then(([d, ov, wh]) => {
        setMeasurements(d.measurements);
        setWeather(ov.weather);
        setWeatherHistory(wh.observations);
      })
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="h-80 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />;
  }

  // Group latest metrics per road for heatmap matrix
  const byRoad = new Map<string, DensityRow[]>();
  for (const m of measurements) {
    const arr = byRoad.get(m.road_name) || [];
    arr.push(m);
    byRoad.set(m.road_name, arr);
  }

  const roadHeatmap = Array.from(byRoad.entries()).map(([roadName, rows]) => {
    const latest = rows[0];
    const avgSpeed = rows.reduce((s, r) => s + r.avg_speed_kmh, 0) / rows.length;
    const avgDensity = rows.reduce((s, r) => s + r.density_pct, 0) / rows.length;
    return {
      roadName,
      latestDensity: latest.density_pct,
      avgDensity: Number(avgDensity.toFixed(1)),
      avgSpeed: Number(avgSpeed.toFixed(1)),
      queueMeters: latest.queue_length_m,
      pcuLoad: latest.pcu_load,
      level: latest.density_level,
      severity: latest.congestion_severity,
      flowRate: latest.flow_rate_vph,
    };
  });

  const speedVsDensity = measurements
    .slice(0, 28)
    .reverse()
    .map((m) => ({
      time: new Date(m.recorded_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      densityPct: m.density_pct,
      speedKmh: m.avg_speed_kmh,
      flowRate: m.flow_rate_vph,
    }));

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {roadHeatmap.map((r) => {
          const levelColor =
            r.severity === 'Severe'
              ? 'text-red-600 dark:text-red-400'
              : r.severity === 'Heavy'
              ? 'text-amber-600 dark:text-amber-400'
              : 'text-emerald-600 dark:text-emerald-400';
          return (
            <div key={r.roadName} className="p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="text-xs font-medium text-slate-900 dark:text-white truncate">{r.roadName}</div>
              <div className="flex items-baseline justify-between">
                <span className="text-2xl font-display font-bold font-mono tabular-nums">{r.latestDensity}%</span>
                <span className={`text-xs font-medium ${levelColor}`}>{r.severity}</span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full ${
                    r.latestDensity > 75 ? 'bg-red-600' : r.latestDensity > 50 ? 'bg-amber-500' : 'bg-blue-600'
                  }`}
                  style={{ width: `${Math.min(100, r.latestDensity)}%` }}
                />
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                PCU {r.pcuLoad} · {r.avgSpeed} km/h · Queue {r.queueMeters}m
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-sm font-semibold mb-4">Speed vs Occupancy Correlation</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={speedVsDensity}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis dataKey="time" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: '12px', color: '#f8fafc' }} />
                <Line type="monotone" dataKey="densityPct" name="Density %" stroke="#f59e0b" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="speedKmh" name="Speed km/h" stroke="#06b6d4" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-sm font-semibold mb-4">Corridor Flow Rate (Vehicles / Hour)</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={roadHeatmap}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis dataKey="roadName" tick={{ fontSize: 10, fill: '#94a3b8' }} />
                <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: '12px', color: '#f8fafc' }} />
                <Bar dataKey="flowRate" name="Flow (veh/hr)" fill="#3b82f6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Weather-Based Traffic Analysis */}
      <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-sm font-semibold">Weather-Traffic Experimental Correlation</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Weather impact is tracked as an experimentally evaluated feature alongside occupancy and speed, without assuming rain always causes congestion.
            </p>
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
            {weather?.isAvailable
              ? `${weather.city}: ${weather.conditionLabel} · ${weather.temperatureC}°C · Visibility ${weather.visibilityKm} km · Rain ${weather.rainMm} mm`
              : 'Weather telemetry unavailable (provider unreachable)'}
          </div>
        </div>

        {weatherHistory.length > 0 && (
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 overflow-x-auto">
            <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
              Recorded Weather Observations ({weatherHistory.length})
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-4 font-medium">Timestamp</th>
                  <th className="py-2 pr-4 font-medium">City</th>
                  <th className="py-2 pr-4 font-medium">Condition</th>
                  <th className="py-2 pr-4 font-medium text-right">Temp</th>
                  <th className="py-2 pr-4 font-medium text-right">Rain</th>
                  <th className="py-2 font-medium text-right">Visibility</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {weatherHistory.slice(0, 8).map((obs) => (
                  <tr key={obs.id}>
                    <td className="py-2 pr-4 font-mono tabular-nums text-slate-500">{new Date(obs.recorded_at).toLocaleString()}</td>
                    <td className="py-2 pr-4">{obs.city}</td>
                    <td className="py-2 pr-4">{obs.condition_label}</td>
                    <td className="py-2 pr-4 text-right font-mono tabular-nums">{obs.temperature_c ?? '—'}°C</td>
                    <td className="py-2 pr-4 text-right font-mono tabular-nums">{obs.rain_mm ?? 0} mm</td>
                    <td className="py-2 text-right font-mono tabular-nums">{obs.visibility_km ?? '—'} km</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
