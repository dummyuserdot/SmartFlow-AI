import React, { useEffect, useRef, useState } from 'react';
import { Eye, Play, Sparkles, Square, Upload } from 'lucide-react';
import { apiFetch, fetchAuthorizedBlobUrl, type SessionUser } from '../lib/api';
import { MultiObjectVehicleTracker } from '../engine/tracker';
import { analyzeLaneDensity } from '../engine/density';
import { analyzeTrafficRiskIndicators } from '../engine/riskAnalyzer';
import { FrameMotionVehicleDetector, captureElementToDataUrl, drawTrackingOverlay } from '../cv/videoProcessor';
import type { VehicleClass } from '../engine/types';

interface VideoJob {
  id: string;
  camera_id: string | null;
  camera_name: string | null;
  filename: string;
  original_name: string;
  file_size: number;
  status: string;
  frames_processed: number;
  avg_fps: number;
  detections_count: number;
  unique_tracks: number;
  created_at: string;
}

interface VisionResult {
  vehicles: Array<{
    vehicleClass: VehicleClass;
    confidence: number;
    laneHint: string;
    bbox: { x: number; y: number; width: number; height: number };
  }>;
  summary: {
    totalDetected: number;
    estimatedDensity: string;
    sceneNotes: string;
  };
}

const SAMPLE_FRAMES = [
  { id: 'cam-01', label: 'Civic Junction North (Daylight)', url: '/src/assets/images/cam_intersection_north_1797226411779.jpg' },
  { id: 'cam-02', label: 'Expressway Feeder (Multi-Lane)', url: '/src/assets/images/cam_highway_express_1797226412686.jpg' },
  { id: 'cam-03', label: 'Downtown Avenue (Dusk)', url: '/src/assets/images/cam_downtown_avenue_1797226411563.jpg' },
];

export const VideoProcessingPage: React.FC<{ user: SessionUser; onIngested: () => void }> = ({
  user,
  onIngested,
}) => {
  const [jobs, setJobs] = useState<VideoJob[]>([]);
  const [cameras, setCameras] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedCameraId, setSelectedCameraId] = useState('cam-01');
  const [activeVideoUrl, setActiveVideoUrl] = useState<string | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [loadingStream, setLoadingStream] = useState(false);
  const [selectedSampleUrl, setSelectedSampleUrl] = useState(SAMPLE_FRAMES[0].url);
  const [uploading, setUploading] = useState(false);
  const [processingVideo, setProcessingVideo] = useState(false);
  const [visionLoading, setVisionLoading] = useState(false);
  const [visionResult, setVisionResult] = useState<VisionResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [videoMetrics, setVideoMetrics] = useState({ frames: 0, detections: 0, uniqueCrossed: 0, fps: 0 });
  const [cvConfig, setCvConfig] = useState<{ minConfidence: number; allowedClasses: VehicleClass[] }>({
    minConfidence: 0.45,
    allowedClasses: ['car', 'motorcycle', 'bus', 'truck', 'bicycle'],
  });

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sampleImgRef = useRef<HTMLImageElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const activeBlobUrlRef = useRef<string | null>(null);

  const canOperate = user.role === 'admin' || user.role === 'operator';

  const replaceActiveBlobUrl = (nextUrl: string | null) => {
    if (activeBlobUrlRef.current) {
      URL.revokeObjectURL(activeBlobUrlRef.current);
    }
    activeBlobUrlRef.current = nextUrl;
    setActiveVideoUrl(nextUrl);
  };

  const loadJobs = async () => {
    try {
      const [vRes, cRes, sRes] = await Promise.all([
        apiFetch<{ videos: VideoJob[] }>('/api/videos'),
        apiFetch<{ cameras: Array<{ id: string; name: string }> }>('/api/cameras'),
        apiFetch<{ settings: Record<string, unknown> }>('/api/settings'),
      ]);
      setJobs(vRes.videos);
      setCameras(cRes.cameras);
      const conf = Number(sRes.settings.confidence_threshold);
      const defaultClasses: VehicleClass[] = ['car', 'motorcycle', 'bus', 'truck', 'bicycle'];
      const classes = Array.isArray(sRes.settings.supported_classes)
        ? (sRes.settings.supported_classes as VehicleClass[])
        : defaultClasses;
      setCvConfig({
        minConfidence: Number.isFinite(conf) && conf > 0 ? conf : 0.45,
        allowedClasses: classes.length > 0 ? classes : defaultClasses,
      });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    loadJobs();
    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
      }
      if (activeBlobUrlRef.current) {
        URL.revokeObjectURL(activeBlobUrlRef.current);
      }
    };
  }, []);

  const loadJobStream = async (jobId: string, streamEndpoint: string) => {
    setError(null);
    setLoadingStream(true);
    try {
      const blobUrl = await fetchAuthorizedBlobUrl(streamEndpoint);
      replaceActiveBlobUrl(blobUrl);
      setActiveJobId(jobId);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoadingStream(false);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('cameraId', selectedCameraId);
      const res = await apiFetch<{ video: VideoJob; fileUrl: string }>('/api/videos/upload', {
        method: 'POST',
        body: fd,
      });
      await loadJobStream(res.video.id, res.fileUrl);
      await loadJobs();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const startUploadedVideoTracking = () => {
    const video = videoRef.current;
    const canvas = overlayCanvasRef.current;
    if (!video || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }

    setError(null);
    setProcessingVideo(true);
    const detector = new FrameMotionVehicleDetector();
    const tracker = new MultiObjectVehicleTracker();
    const line = { id: 'line-upload', label: 'Uploaded Stop Bar', x1: 0.1, y1: 0.58, x2: 0.9, y2: 0.58, entryDirection: 'southbound' as const, laneId: 'lane-1' };

    let frames = 0;
    let totalDetections = 0;
    let totalUnique = 0;
    let lastFps = 12;
    video.play().catch((err) => {
      setError(`Unable to start video playback: ${(err as Error).message}`);
    });

    timerRef.current = window.setInterval(async () => {
      if (video.paused || video.ended) {
        if (timerRef.current !== null) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setProcessingVideo(false);
        if (activeJobId && canOperate) {
          try {
            await apiFetch(`/api/videos/${activeJobId}/process`, {
              method: 'POST',
              body: JSON.stringify({
                status: video.ended ? 'completed' : 'processing',
                framesProcessed: frames,
                totalFrames: frames,
                avgFps: lastFps,
                detectionsCount: totalDetections,
                uniqueTracks: totalUnique,
              }),
            });
            await loadJobs();
          } catch (err) {
            setError((err as Error).message);
          }
        }
        return;
      }

      const t0 = performance.now();
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dets = detector.detectFromSource(video, cvConfig.minConfidence, cvConfig.allowedClasses);
      const { tracks, newCountEvents } = tracker.update(dets, Date.now(), [line]);
      drawTrackingOverlay(ctx, canvas.width, canvas.height, tracks, line);

      frames += 1;
      totalDetections += dets.length;
      totalUnique += newCountEvents.length;
      const elapsed = Math.max(8, performance.now() - t0);
      lastFps = Number(Math.min(60, 1000 / elapsed).toFixed(1));
      setVideoMetrics({ frames, detections: totalDetections, uniqueCrossed: totalUnique, fps: lastFps });

      if (canOperate && (newCountEvents.length > 0 || frames % 15 === 0)) {
        const classCounts: Record<VehicleClass, number> = { car: 0, motorcycle: 0, bus: 0, truck: 0, bicycle: 0 };
        tracks.forEach((t) => { classCounts[t.vehicleClass] += 1; });
        const density = analyzeLaneDensity({
          laneId: 'uploaded',
          laneName: 'Uploaded Feed',
          vehicleCount: tracks.length,
          vehicleClasses: classCounts,
          occupancyRatio: Math.min(0.95, tracks.length / 15),
          queueLengthMeters: tracks.length * 4.5,
          avgSpeedKmh: Math.max(12, 46 - tracks.length * 2),
          flowRateVehPerHour: Math.max(100, totalUnique * 40),
        });
        const risks = analyzeTrafficRiskIndicators(tracks, [], Date.now(), false);
        await apiFetch('/api/cv/ingest', {
          method: 'POST',
          body: JSON.stringify({
            cameraId: selectedCameraId,
            videoJobId: activeJobId,
            isDemo: false,
            detections: tracks.slice(0, 8),
            countEvents: newCountEvents,
            densitySummary: density,
            riskEvents: risks,
            processingFps: lastFps,
          }),
        }).catch(() => {});
        onIngested();
      }
    }, 80);
  };

  const runGeminiVisionOnSample = async () => {
    const source = sampleImgRef.current;
    if (!source) return;
    setError(null);
    setVisionLoading(true);
    try {
      const dataUrl = captureElementToDataUrl(source);
      const res = await apiFetch<VisionResult>('/api/cv/analyze-frame', {
        method: 'POST',
        body: JSON.stringify({
          imageDataUrl: dataUrl,
          mimeType: 'image/jpeg',
          cameraId: selectedCameraId,
        }),
      });
      setVisionResult(res);
      onIngested();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setVisionLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Upload & Real Pixel Motion Video Processing */}
        <div className="p-4 sm:p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Upload Traffic Video (MP4 / WebM / MOV)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Runs adaptive background subtraction + ByteTrack ID tracking directly on video frames
              </p>
            </div>
            <select
              aria-label="Target camera for ingested detections"
              value={selectedCameraId}
              onChange={(e) => setSelectedCameraId(e.target.value)}
              className="w-full sm:w-auto max-w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              {cameras.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>

          {canOperate ? (
            <label className="flex flex-col items-center justify-center p-5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 cursor-pointer transition-colors text-center">
              <Upload className="w-6 h-6 text-slate-400 mb-2" />
              <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                {uploading ? 'Uploading video...' : 'Choose traffic video file (max 100 MB)'}
              </span>
              <input
                type="file"
                accept=".mp4,.webm,.mov,.avi,.jpg,.jpeg,.png"
                onChange={handleUpload}
                className="hidden"
              />
            </label>
          ) : (
            <div className="p-4 rounded-lg bg-slate-100 dark:bg-slate-800/60 text-xs text-slate-500">
              Read-only Analyst accounts cannot upload or process new video streams.
            </div>
          )}

          {loadingStream && (
            <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-800/60 text-xs text-slate-500">
              Loading authenticated video stream...
            </div>
          )}

          {activeVideoUrl && (
            <div className="space-y-3">
              <div className="relative rounded-lg overflow-hidden bg-slate-950 aspect-video">
                <video ref={videoRef} src={activeVideoUrl} controls className="w-full h-full object-contain" muted playsInline />
                <canvas
                  ref={overlayCanvasRef}
                  width={640}
                  height={360}
                  className={`absolute inset-0 w-full h-full pointer-events-none ${processingVideo ? 'opacity-100' : 'opacity-0'}`}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-mono tabular-nums text-slate-500">
                  Frames: {videoMetrics.frames} · Detections: {videoMetrics.detections} · Crossed: {videoMetrics.uniqueCrossed} · {videoMetrics.fps} FPS
                </span>
                {canOperate && (
                  <button
                    type="button"
                    onClick={() => (processingVideo ? videoRef.current?.pause() : startUploadedVideoTracking())}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white font-medium whitespace-nowrap"
                  >
                    {processingVideo ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{processingVideo ? 'Pause Processing' : 'Run CV Tracking'}</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Multimodal Vision AI Frame Inspection */}
        <div className="p-4 sm:p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Vision AI Frame Inspection
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Inspect traffic surveillance frames with server-side Vision AI for bounding boxes & classes
              </p>
            </div>
            <select
              aria-label="Select sample CCTV frame"
              value={selectedSampleUrl}
              onChange={(e) => { setSelectedSampleUrl(e.target.value); setVisionResult(null); }}
              className="w-full sm:w-auto max-w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              {SAMPLE_FRAMES.map((s) => (
                <option key={s.id} value={s.url}>{s.label}</option>
              ))}
            </select>
          </div>

          <div className="relative rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950 aspect-[4/3]">
            <img
              ref={sampleImgRef}
              src={selectedSampleUrl}
              alt="Surveillance frame for Vision AI vehicle inspection"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            {visionResult?.vehicles?.map((v, i) => (
              <div
                key={i}
                style={{
                  left: `${(v.bbox?.x ?? 0) * 100}%`,
                  top: `${(v.bbox?.y ?? 0) * 100}%`,
                  width: `${(v.bbox?.width ?? 0.08) * 100}%`,
                  height: `${(v.bbox?.height ?? 0.08) * 100}%`,
                }}
                className="absolute border-2 border-cyan-400 pointer-events-none"
              >
                <span className="absolute -top-4 left-0 bg-slate-950/90 text-cyan-300 text-[10px] font-mono px-1 whitespace-nowrap">
                  {v.vehicleClass} {(v.confidence * 100).toFixed(0)}%
                </span>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-500 dark:text-slate-400 min-w-0">
              {visionResult ? (
                <span>
                  Detected <strong className="text-slate-900 dark:text-white font-mono">{visionResult.summary.totalDetected}</strong> vehicles · {visionResult.summary.estimatedDensity}
                </span>
              ) : (
                <span>Select a surveillance scene and run inspection</span>
              )}
            </div>
            {canOperate && (
              <button
                type="button"
                onClick={runGeminiVisionOnSample}
                disabled={visionLoading}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-medium whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{visionLoading ? 'Inspecting Frame...' : 'Inspect Frame with AI'}</span>
              </button>
            )}
          </div>
          {visionResult?.summary?.sceneNotes && (
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
              {visionResult.summary.sceneNotes}
            </div>
          )}
        </div>
      </div>

      {/* Upload & Processing Job History */}
      <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold">Uploaded Video Processing Jobs</h3>
          <span className="text-xs font-mono text-slate-500">{jobs.length} jobs</span>
        </div>
        {jobs.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">No uploaded video jobs yet. Upload a traffic video above to start.</div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2.5 px-4 font-medium">File</th>
                <th className="py-2.5 px-4 font-medium">Camera</th>
                <th className="py-2.5 px-4 font-medium">Status</th>
                <th className="py-2.5 px-4 font-medium text-right">Frames</th>
                <th className="py-2.5 px-4 font-medium text-right">Detections</th>
                <th className="py-2.5 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {jobs.map((j) => (
                <tr key={j.id}>
                  <td className="py-2.5 px-4 font-medium">{j.original_name}</td>
                  <td className="py-2.5 px-4">{j.camera_name || 'Unassigned'}</td>
                  <td className="py-2.5 px-4 capitalize">{j.status}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{j.frames_processed}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{j.detections_count}</td>
                  <td className="py-2.5 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => loadJobStream(j.id, `/api/videos/${j.id}/stream`)}
                      className="inline-flex items-center gap-1 py-1 px-2 text-blue-600 dark:text-cyan-400 hover:underline"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Load</span>
                    </button>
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

