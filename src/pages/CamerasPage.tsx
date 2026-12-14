import React, { useEffect, useState } from 'react';
import { Plus, Power, Trash2 } from 'lucide-react';
import { apiFetch, type SessionUser } from '../lib/api';

interface CameraRow {
  id: string;
  name: string;
  road_id: string;
  road_name: string;
  location: string;
  source_type: 'demo_video' | 'uploaded_video' | 'simulated_feed' | 'rtsp_stream';
  source_url: string;
  status: string;
  enabled: number;
  lat: number;
  lng: number;
  fps: number;
  last_connected_at: string | null;
  error_message: string | null;
}

interface RoadRow {
  id: string;
  name: string;
}

export const CamerasPage: React.FC<{ user: SessionUser }> = ({ user }) => {
  const [cameras, setCameras] = useState<CameraRow[]>([]);
  const [roads, setRoads] = useState<RoadRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [name, setName] = useState('');
  const [roadId, setRoadId] = useState('road-a');
  const [location, setLocation] = useState('');
  const [sourceType, setSourceType] = useState<CameraRow['source_type']>('simulated_feed');
  const [sourceUrl, setSourceUrl] = useState('/src/assets/images/cam_intersection_north_1797226411779.jpg');
  const [lat, setLat] = useState('37.7755');
  const [lng, setLng] = useState('-122.4165');

  const canEdit = user.role === 'admin' || user.role === 'operator';
  const canDelete = user.role === 'admin';

  const load = async () => {
    setLoading(true);
    try {
      const [camRes, roadRes] = await Promise.all([
        apiFetch<{ cameras: CameraRow[] }>('/api/cameras'),
        apiFetch<{ roads: RoadRow[] }>('/api/roads'),
      ]);
      setCameras(camRes.cameras);
      setRoads(roadRes.roads);
      if (roadRes.roads.length > 0 && !roadId) setRoadId(roadRes.roads[0].id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/cameras', {
        method: 'POST',
        body: JSON.stringify({
          name,
          roadId,
          location,
          sourceType,
          sourceUrl,
          lat: Number(lat),
          lng: Number(lng),
        }),
      });
      setName('');
      setLocation('');
      setShowForm(false);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleToggle = async (cam: CameraRow) => {
    try {
      await apiFetch(`/api/cameras/${cam.id}`, {
        method: 'PUT',
        body: JSON.stringify({ enabled: !cam.enabled }),
      });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDelete = async (cam: CameraRow) => {
    try {
      await apiFetch(`/api/cameras/${cam.id}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="text-xs text-slate-500 dark:text-slate-400">
          Configure traffic camera sources, coordinates, and processing status. External RTSP streams remain offline until verified.
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => setShowForm((s) => !s)}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{showForm ? 'Cancel' : 'Add Camera'}</span>
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {showForm && canEdit && (
        <form onSubmit={handleAdd} className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 grid md:grid-cols-3 gap-4">
          <div>
            <label htmlFor="cam-name" className="block text-xs font-medium mb-1">Camera Name</label>
            <input
              id="cam-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="CAM-05 · Mission Corridor"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
          <div>
            <label htmlFor="cam-road" className="block text-xs font-medium mb-1">Assigned Road</label>
            <select
              id="cam-road"
              value={roadId}
              onChange={(e) => setRoadId(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              {roads.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="cam-loc" className="block text-xs font-medium mb-1">Intersection / Location</label>
            <input
              id="cam-loc"
              required
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Mission St & 9th St"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
          <div>
            <label htmlFor="cam-type" className="block text-xs font-medium mb-1">Source Type</label>
            <select
              id="cam-type"
              value={sourceType}
              onChange={(e) => setSourceType(e.target.value as CameraRow['source_type'])}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="simulated_feed">Simulated Feed</option>
              <option value="demo_video">Demo Video</option>
              <option value="uploaded_video">Uploaded Video</option>
              <option value="rtsp_stream">Authorized RTSP Stream</option>
            </select>
          </div>
          <div>
            <label htmlFor="cam-url" className="block text-xs font-medium mb-1">Source Path / RTSP URL</label>
            <input
              id="cam-url"
              required
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="cam-lat" className="block text-xs font-medium mb-1">Latitude</label>
              <input
                id="cam-lat"
                type="number"
                step="0.0001"
                value={lat}
                onChange={(e) => setLat(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label htmlFor="cam-lng" className="block text-xs font-medium mb-1">Longitude</label>
              <input
                id="cam-lng"
                type="number"
                step="0.0001"
                value={lng}
                onChange={(e) => setLng(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
          </div>
          <div className="md:col-span-3 flex justify-end">
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium">
              Save Camera Configuration
            </button>
          </div>
        </form>
      )}

      <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-x-auto">
        {loading ? (
          <div className="p-6 text-xs text-slate-500">Loading cameras...</div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-medium">Camera</th>
                <th className="py-3 px-4 font-medium">Road & Coordinates</th>
                <th className="py-3 px-4 font-medium">Source Type</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">FPS</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {cameras.map((cam) => (
                <tr key={cam.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-900 dark:text-white">{cam.name}</div>
                    <div className="text-slate-500 dark:text-slate-400">{cam.location}</div>
                  </td>
                  <td className="py-3 px-4">
                    <div>{cam.road_name}</div>
                    <div className="font-mono tabular-nums text-slate-500">{cam.lat.toFixed(4)}, {cam.lng.toFixed(4)}</div>
                  </td>
                  <td className="py-3 px-4 capitalize">{cam.source_type.replace('_', ' ')}</td>
                  <td className="py-3 px-4">
                    <div className={`font-medium capitalize ${cam.status === 'active' ? 'text-emerald-600 dark:text-emerald-400' : cam.status === 'offline' ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'}`}>
                      {cam.enabled ? cam.status : 'disabled'}
                    </div>
                    {cam.error_message && <div className="text-[11px] text-slate-500 max-w-xs truncate">{cam.error_message}</div>}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{cam.fps}</td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => handleToggle(cam)}
                          aria-label={`${cam.enabled ? 'Disable' : 'Enable'} ${cam.name}`}
                          className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Power className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDelete(cam)}
                          aria-label={`Delete ${cam.name}`}
                          className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
