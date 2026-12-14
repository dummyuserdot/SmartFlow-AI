import React, { useEffect, useState } from 'react';
import { MapPin, ZoomIn, ZoomOut } from 'lucide-react';
import { apiFetch } from '../lib/api';

interface MapCamera {
  id: string;
  name: string;
  road_id: string;
  road_name: string;
  location: string;
  source_type: string;
  status: string;
  lat: number;
  lng: number;
  fps: number;
}

interface RoadDensityItem {
  roadId: string;
  roadName: string;
  densityPct: number;
  congestionSeverity: string;
  avgSpeedKmh: number;
  vehicleCount: number;
}

export const TrafficMapPage: React.FC = () => {
  const [cameras, setCameras] = useState<MapCamera[]>([]);
  const [roads, setRoads] = useState<RoadDensityItem[]>([]);
  const [selectedCamera, setSelectedCamera] = useState<MapCamera | null>(null);
  const [zoom, setZoom] = useState(1);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiFetch<{ cameras: MapCamera[] }>('/api/cameras'),
      apiFetch<{ roadDensity: RoadDensityItem[] }>('/api/dashboard/traffic-summary'),
    ])
      .then(([cRes, sRes]) => {
        setCameras(cRes.cameras);
        setRoads(sRes.roadDensity);
        if (cRes.cameras.length > 0) setSelectedCamera(cRes.cameras[0]);
      })
      .catch((err) => setError((err as Error).message));
  }, []);

  // Project real configured lat/lng onto normalized 800x460 geospatial canvas
  const lats = cameras.map((c) => c.lat);
  const lngs = cameras.map((c) => c.lng);
  const minLat = Math.min(...lats, 37.771);
  const maxLat = Math.max(...lats, 37.778);
  const minLng = Math.min(...lngs, -122.422);
  const maxLng = Math.max(...lngs, -122.413);

  const project = (lat: number, lng: number) => {
    const x = 110 + ((lng - minLng) / Math.max(0.001, maxLng - minLng)) * 580;
    const y = 380 - ((lat - minLat) / Math.max(0.001, maxLat - minLat)) * 300;
    return { x, y };
  };

  const selectedRoadStats = selectedCamera
    ? roads.find((r) => r.roadId === selectedCamera.road_id)
    : undefined;

  return (
    <div className="space-y-4">
      {error && (
        <div role="alert" className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
    <div className="grid lg:grid-cols-3 gap-6">
      <div className="lg:col-span-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="font-display text-sm font-semibold">Corridor Spatial Map (Configured Coordinates)</h2>
            <p className="text-xs text-slate-500">Click any camera node to inspect road density and status</p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.8, Number((z - 0.15).toFixed(2))))}
              aria-label="Zoom out map"
              className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
              aria-label="Zoom in map"
              className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="bg-slate-950 relative overflow-hidden h-[440px] flex items-center justify-center">
          <svg
            viewBox="0 0 800 460"
            className="w-full h-full transition-transform duration-150"
            style={{ transform: `scale(${zoom})` }}
            role="img"
            aria-label="Interactive traffic corridor map"
          >
            {/* Coordinate grid */}
            <defs>
              <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
                <path d="M 40 0 L 0 0 0 40" fill="none" stroke="rgba(148,163,184,0.12)" strokeWidth="1" />
              </pattern>
            </defs>
            <rect width="800" height="460" fill="url(#grid)" />

            {/* Corridor links connecting configured intersection nodes */}
            {cameras.length >= 2 &&
              cameras.map((cam, idx) => {
                const next = cameras[(idx + 1) % cameras.length];
                const p1 = project(cam.lat, cam.lng);
                const p2 = project(next.lat, next.lng);
                const roadStat = roads.find((r) => r.roadId === cam.road_id);
                const stroke =
                  roadStat?.congestionSeverity === 'Severe'
                    ? '#dc2626'
                    : roadStat?.congestionSeverity === 'Heavy'
                    ? '#d97706'
                    : '#06b6d4';
                return (
                  <line
                    key={`${cam.id}-${next.id}`}
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke={stroke}
                    strokeWidth="4"
                    strokeOpacity="0.6"
                  />
                );
              })}

            {/* Camera Markers */}
            {cameras.map((cam) => {
              const { x, y } = project(cam.lat, cam.lng);
              const roadStat = roads.find((r) => r.roadId === cam.road_id);
              const isSelected = selectedCamera?.id === cam.id;
              const fill =
                cam.status === 'offline'
                  ? '#ef4444'
                  : roadStat?.congestionSeverity === 'Heavy' || roadStat?.congestionSeverity === 'Severe'
                  ? '#f59e0b'
                  : '#22c55e';
              return (
                <g
                  key={cam.id}
                  onClick={() => setSelectedCamera(cam)}
                  className="cursor-pointer"
                  tabIndex={0}
                  role="button"
                  aria-label={`Inspect ${cam.name}`}
                  onKeyDown={(e) => e.key === 'Enter' && setSelectedCamera(cam)}
                >
                  {isSelected && <circle cx={x} cy={y} r="18" fill="none" stroke="#38bdf8" strokeWidth="2" />}
                  <circle cx={x} cy={y} r="9" fill={fill} stroke="#0f172a" strokeWidth="2" />
                  <text x={x + 14} y={y - 4} fill="#f8fafc" fontSize="11" fontWeight="600">
                    {cam.id.toUpperCase()}
                  </text>
                  <text x={x + 14} y={y + 10} fill="#94a3b8" fontSize="10">
                    {roadStat ? `${roadStat.densityPct}% · ${roadStat.congestionSeverity}` : cam.status}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex items-center gap-2">
          <MapPin className="w-4 h-4 text-blue-500" />
          <h3 className="font-display text-sm font-semibold">Selected Camera & Road Details</h3>
        </div>
        {selectedCamera ? (
          <div className="space-y-3 text-xs">
            <div>
              <div className="text-base font-semibold text-slate-900 dark:text-white">{selectedCamera.name}</div>
              <div className="text-slate-500">{selectedCamera.location}</div>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div>
                <div className="text-slate-500">Coordinates</div>
                <div className="font-mono tabular-nums">{selectedCamera.lat.toFixed(4)}, {selectedCamera.lng.toFixed(4)}</div>
              </div>
              <div>
                <div className="text-slate-500">Camera Status</div>
                <div className="capitalize font-medium">{selectedCamera.status} ({selectedCamera.source_type.replace('_', ' ')})</div>
              </div>
              <div>
                <div className="text-slate-500">Road Density</div>
                <div className="font-mono tabular-nums font-semibold">
                  {selectedRoadStats ? `${selectedRoadStats.densityPct}% (${selectedRoadStats.congestionSeverity})` : 'N/A'}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Avg Speed</div>
                <div className="font-mono tabular-nums font-semibold">
                  {selectedRoadStats ? `${selectedRoadStats.avgSpeedKmh} km/h` : 'N/A'}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="text-xs text-slate-500">Select a camera marker on the map to inspect telemetry.</div>
        )}
      </div>
    </div>
    </div>
  );
};
