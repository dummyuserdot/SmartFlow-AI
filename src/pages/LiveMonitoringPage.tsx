import React, { useEffect, useRef, useState } from 'react';
import { Play, Square, WifiOff } from 'lucide-react';
import { apiFetch, type SessionUser } from '../lib/api';
import { MultiObjectVehicleTracker } from '../engine/tracker';
import { analyzeLaneDensity } from '../engine/density';
import { analyzeTrafficRiskIndicators } from '../engine/riskAnalyzer';
import { SimulatedTrafficScene, drawTrackingOverlay } from '../cv/videoProcessor';
import type { CountingLine, VehicleClass } from '../engine/types';

interface CameraRecord {
  id: string;
  name: string;
  road_id: string;
  road_name: string;
  location: string;
  source_type: 'demo_video' | 'uploaded_video' | 'simulated_feed' | 'rtsp_stream';
  source_url: string;
  status: string;
  enabled: number;
  counting_line_json: string;
  fps: number;
  error_message: string | null;
}

interface LiveCameraTileProps {
  camera: CameraRecord;
  canOperate: boolean;
  allowedClasses: VehicleClass[];
  minConfidence: number;
  onIngested: () => void;
}

const LiveCameraTile: React.FC<LiveCameraTileProps> = ({
  camera,
  canOperate,
  allowedClasses,
  minConfidence,
  onIngested,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [running, setRunning] = useState(false);
  const [stats, setStats] = useState({
    activeTracks: 0,
    uniqueCounted: 0,
    densityLevel: 'Idle',
    severity: 'Normal',
    fps: 0,
    occupancyPct: 0,
  });

  useEffect(() => {
    if (!running || camera.source_type === 'rtsp_stream' || !camera.enabled) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let countingLines: CountingLine[] = [];
    try {
      countingLines = JSON.parse(camera.counting_line_json);
    } catch {
      countingLines = [
        { id: 'line-1', label: 'Count Line', x1: 0.1, y1: 0.56, x2: 0.9, y2: 0.56, entryDirection: 'southbound', laneId: 'lane-1' },
      ];
    }

    const tracker = new MultiObjectVehicleTracker();
    const seed = camera.id.charCodeAt(camera.id.length - 1) || 1;
    const scene = new SimulatedTrafficScene(seed);
    let frameIdx = 0;
    let totalUnique = 0;
    let lastTickMs = performance.now();

    const interval = window.setInterval(async () => {
      const dets = scene
        .stepAndDraw(ctx, canvas.width, canvas.height, allowedClasses)
        .filter((d) => d.confidence >= minConfidence);
      const { tracks, newCountEvents } = tracker.update(dets, Date.now(), countingLines);
      totalUnique += newCountEvents.length;

      drawTrackingOverlay(ctx, canvas.width, canvas.height, tracks, {
        x1: countingLines[0]?.x1 ?? 0.1,
        y1: countingLines[0]?.y1 ?? 0.56,
        x2: countingLines[0]?.x2 ?? 0.9,
        y2: countingLines[0]?.y2 ?? 0.56,
        label: countingLines[0]?.label ?? 'Count Line',
      });

      const elapsed = Math.max(1, performance.now() - lastTickMs);
      lastTickMs = performance.now();
      const measuredFps = Number(Math.min(60, 1000 / Math.max(16, elapsed)).toFixed(1));
      const classCounts: Record<VehicleClass, number> = { car: 0, motorcycle: 0, bus: 0, truck: 0, bicycle: 0 };
      tracks.forEach((t) => { classCounts[t.vehicleClass] += 1; });

      const density = analyzeLaneDensity({
        laneId: 'corridor',
        laneName: camera.road_name,
        vehicleCount: tracks.length,
        vehicleClasses: classCounts,
        occupancyRatio: Math.min(0.95, tracks.length / 16),
        queueLengthMeters: tracks.length * 4.8,
        avgSpeedKmh: Math.max(12, 48 - tracks.length * 2.2),
        flowRateVehPerHour: Math.max(120, totalUnique * 45),
      });

      setStats({
        activeTracks: tracks.length,
        uniqueCounted: totalUnique,
        densityLevel: density.densityLevel,
        severity: density.congestionSeverity,
        fps: measuredFps,
        occupancyPct: density.occupancyPct,
      });

      frameIdx++;
      if (canOperate && (newCountEvents.length > 0 || frameIdx % 25 === 0)) {
        const riskEvents = analyzeTrafficRiskIndicators(tracks, [], Date.now(), false);
        try {
          await apiFetch('/api/cv/ingest', {
            method: 'POST',
            body: JSON.stringify({
              cameraId: camera.id,
              isDemo: camera.source_type !== 'uploaded_video',
              detections: tracks.slice(0, 6).map((t) => ({
                vehicleClass: t.vehicleClass,
                confidence: t.confidence,
                trackId: t.trackId,
                bbox: t.bbox,
                laneId: t.laneId,
              })),
              countEvents: newCountEvents,
              densitySummary: density,
              riskEvents,
              processingFps: measuredFps,
            }),
          });
          onIngested();
        } catch {
          // Non-fatal telemetry ingest skip
        }
      }
    }, 85);

    return () => {
      window.clearInterval(interval);
    };
  }, [running, camera, canOperate, allowedClasses, minConfidence]);

  const sourceLabel: Record<CameraRecord['source_type'], string> = {
    demo_video: 'Demo Feed',
    uploaded_video: 'Uploaded Video',
    simulated_feed: 'Simulated Feed',
    rtsp_stream: 'RTSP Hardware',
  };

  return (
    <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">{camera.name}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
            {sourceLabel[camera.source_type]} · {camera.location}
          </div>
        </div>
        {camera.source_type !== 'rtsp_stream' && camera.enabled ? (
          <button
            type="button"
            onClick={() => setRunning((r) => !r)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 ${
              running
                ? 'bg-red-600 hover:bg-red-700 text-white'
                : 'bg-blue-600 hover:bg-blue-700 text-white'
            }`}
          >
            {running ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{running ? 'Stop Tracker' : 'Start Tracker'}</span>
          </button>
        ) : (
          <span className="text-xs font-medium text-red-600 dark:text-red-400 whitespace-nowrap">
            {camera.enabled ? 'Offline' : 'Disabled'}
          </span>
        )}
      </div>

      <div className="relative bg-slate-950 aspect-[4/3] flex items-center justify-center">
        {camera.source_type === 'rtsp_stream' ? (
          <div className="p-6 text-center space-y-2 max-w-xs">
            <WifiOff className="w-8 h-8 text-red-400 mx-auto" />
            <div className="text-xs font-medium text-slate-200">External RTSP Stream Disconnected</div>
            <div className="text-xs text-slate-400">
              {camera.error_message || 'Hardware camera not reachable on this host. SmartFlow never fakes live RTSP video.'}
            </div>
          </div>
        ) : running ? (
          <canvas
            ref={canvasRef}
            width={480}
            height={360}
            data-testid={`cv-canvas-${camera.id}`}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="relative w-full h-full">
            <img
              src={camera.source_url.startsWith('/') ? camera.source_url : '/src/assets/images/cam_intersection_north_1797226411779.jpg'}
              alt={`${camera.name} surveillance reference frame`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover opacity-85"
            />
            <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/85 via-black/40 to-transparent text-xs text-slate-200 flex items-center justify-between">
              <span>Ready · Click Start Tracker for live ByteTrack overlay</span>
              <span className="font-mono tabular-nums">{camera.fps} FPS</span>
            </div>
          </div>
        )}
      </div>

      <div className="px-4 py-3 grid grid-cols-3 gap-2 text-xs border-t border-slate-200 dark:border-slate-800">
        <div>
          <div className="text-slate-500 dark:text-slate-400">Tracked / Crossed</div>
          <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
            {stats.activeTracks} / {stats.uniqueCounted}
          </div>
        </div>
        <div>
          <div className="text-slate-500 dark:text-slate-400">Density</div>
          <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
            {stats.occupancyPct}% · {stats.severity}
          </div>
        </div>
        <div className="text-right">
          <div className="text-slate-500 dark:text-slate-400">Processing</div>
          <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
            {running ? `${stats.fps} FPS` : `${camera.fps} FPS`}
          </div>
        </div>
      </div>
    </div>
  );
};

export const LiveMonitoringPage: React.FC<{ user: SessionUser; onIngested: () => void }> = ({
  user,
  onIngested,
}) => {
  const [cameras, setCameras] = useState<CameraRecord[]>([]);
  const [allowedClasses, setAllowedClasses] = useState<VehicleClass[]>(['car', 'motorcycle', 'bus', 'truck', 'bicycle']);
  const [minConfidence, setMinConfidence] = useState(0.45);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiFetch<{ cameras: CameraRecord[] }>('/api/cameras'),
      apiFetch<{ settings: Record<string, unknown> }>('/api/settings'),
    ])
      .then(([camRes, setRes]) => {
        setCameras(camRes.cameras);
        const conf = Number(setRes.settings.confidence_threshold);
        if (Number.isFinite(conf) && conf > 0) setMinConfidence(conf);
        if (Array.isArray(setRes.settings.supported_classes) && setRes.settings.supported_classes.length > 0) {
          setAllowedClasses(setRes.settings.supported_classes as VehicleClass[]);
        }
      })
      .catch((e) => setError((e as Error).message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="grid md:grid-cols-2 gap-6">{[1, 2, 3, 4].map((i) => <div key={i} className="h-80 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />)}</div>;
  }
  if (error) {
    return <div role="alert" className="p-4 rounded-xl border border-red-200 text-sm text-red-600">{error}</div>;
  }

  return (
    <div className="space-y-5">
      <div className="text-xs text-slate-500 dark:text-slate-400">
        Multi-camera grid with real-time ByteTrack ID assignment, virtual line counting, and honest hardware RTSP status reporting.
      </div>
      <div className="grid md:grid-cols-2 gap-6">
        {cameras.map((cam) => (
          <LiveCameraTile
            key={cam.id}
            camera={cam}
            canOperate={user.role !== 'analyst'}
            allowedClasses={allowedClasses}
            minConfidence={minConfidence}
            onIngested={onIngested}
          />
        ))}
      </div>
    </div>
  );
};
