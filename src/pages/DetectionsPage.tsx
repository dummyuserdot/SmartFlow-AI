import React, { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

interface CountEventRow {
  id: number;
  camera_id: string;
  camera_name: string;
  road_name: string;
  track_id: number;
  line_id: string;
  lane_id: string;
  vehicle_class: string;
  direction: string;
  is_demo: number;
  created_at: string;
}

interface DetectionRow {
  id: number;
  camera_id: string;
  camera_name: string;
  vehicle_class: string;
  confidence: number;
  track_id: number;
  lane_id: string;
  is_demo: number;
  created_at: string;
}

export const DetectionsPage: React.FC = () => {
  const [counts, setCounts] = useState<CountEventRow[]>([]);
  const [detections, setDetections] = useState<DetectionRow[]>([]);
  const [cameras, setCameras] = useState<Array<{ id: string; name: string }>>([]);
  const [cameraId, setCameraId] = useState('all');
  const [vehicleClass, setVehicleClass] = useState('all');
  const [tab, setTab] = useState<'counts' | 'detections'>('counts');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, camRes] = await Promise.all([
        apiFetch<{ countEvents: CountEventRow[]; detections: DetectionRow[] }>(
          `/api/traffic/counts?cameraId=${encodeURIComponent(cameraId)}&vehicleClass=${encodeURIComponent(vehicleClass)}`
        ),
        apiFetch<{ cameras: Array<{ id: string; name: string }> }>('/api/cameras'),
      ]);
      setCounts(res.countEvents);
      setDetections(res.detections);
      setCameras(camRes.cameras);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [cameraId, vehicleClass]);

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg max-w-full">
          <button
            type="button"
            onClick={() => setTab('counts')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              tab === 'counts' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Unique Line Crossings ({counts.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('detections')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              tab === 'detections' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Frame Detections ({detections.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
          <select
            aria-label="Filter by camera"
            value={cameraId}
            onChange={(e) => setCameraId(e.target.value)}
            className="w-full sm:w-auto max-w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="all">All Cameras</option>
            {cameras.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <select
            aria-label="Filter by vehicle class"
            value={vehicleClass}
            onChange={(e) => setVehicleClass(e.target.value)}
            className="w-full sm:w-auto max-w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="all">All Classes</option>
            <option value="car">Car</option>
            <option value="motorcycle">Motorcycle</option>
            <option value="bus">Bus</option>
            <option value="truck">Truck</option>
            <option value="bicycle">Bicycle</option>
          </select>
        </div>
      </div>

      <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-x-auto">
        {loading ? (
          <div className="p-6 text-xs text-slate-500">Loading vehicle detection records...</div>
        ) : tab === 'counts' ? (
          counts.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">No unique vehicle crossing events match the selected filters.</div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-3 px-4 font-medium">Track ID</th>
                  <th className="py-3 px-4 font-medium">Vehicle Class</th>
                  <th className="py-3 px-4 font-medium">Direction</th>
                  <th className="py-3 px-4 font-medium">Camera & Road</th>
                  <th className="py-3 px-4 font-medium">Lane</th>
                  <th className="py-3 px-4 font-medium">Source</th>
                  <th className="py-3 px-4 font-medium text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {counts.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 font-mono tabular-nums font-semibold text-blue-600 dark:text-cyan-400">#{c.track_id}</td>
                    <td className="py-2.5 px-4 capitalize font-medium">{c.vehicle_class}</td>
                    <td className="py-2.5 px-4 capitalize">{c.direction}</td>
                    <td className="py-2.5 px-4">{c.camera_name} · {c.road_name}</td>
                    <td className="py-2.5 px-4 font-mono">{c.lane_id}</td>
                    <td className="py-2.5 px-4 text-slate-500">{c.is_demo ? 'Demo Seed' : 'Live CV'}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500">{new Date(c.created_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        ) : detections.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">No bounding box detections recorded.</div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-3 px-4 font-medium">Track ID</th>
                <th className="py-3 px-4 font-medium">Class</th>
                <th className="py-3 px-4 font-medium text-right">Confidence</th>
                <th className="py-3 px-4 font-medium">Camera</th>
                <th className="py-3 px-4 font-medium">Lane</th>
                <th className="py-3 px-4 font-medium">Origin</th>
                <th className="py-3 px-4 font-medium text-right">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {detections.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-2.5 px-4 font-mono tabular-nums font-semibold">#{d.track_id}</td>
                  <td className="py-2.5 px-4 capitalize">{d.vehicle_class}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{(d.confidence * 100).toFixed(1)}%</td>
                  <td className="py-2.5 px-4">{d.camera_name}</td>
                  <td className="py-2.5 px-4 font-mono">{d.lane_id}</td>
                  <td className="py-2.5 px-4 text-slate-500">{d.is_demo ? 'Demo Seed' : 'Live CV'}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500">{new Date(d.created_at).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
