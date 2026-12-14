import type { Detection, VehicleClass } from '../engine/types';

/**
 * Pixel-level adaptive background subtraction & connected-component vehicle detector
 * for real uploaded HTML5 <video> streams (no random/fabricated detections).
 */
export class FrameMotionVehicleDetector {
  private bgGray: Float32Array | null = null;
  private procWidth = 160;
  private procHeight = 90;
  private offscreen: HTMLCanvasElement;
  private offCtx: CanvasRenderingContext2D;

  constructor() {
    this.offscreen = document.createElement('canvas');
    this.offscreen.width = this.procWidth;
    this.offscreen.height = this.procHeight;
    const ctx = this.offscreen.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Unable to initialize offscreen 2D context.');
    this.offCtx = ctx;
  }

  public reset(): void {
    this.bgGray = null;
  }

  public detectFromSource(
    source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
    minConfidence = 0.45,
    allowedClasses: VehicleClass[] = ['car', 'motorcycle', 'bus', 'truck', 'bicycle']
  ): Detection[] {
    const w = this.procWidth;
    const h = this.procHeight;
    this.offCtx.drawImage(source, 0, 0, w, h);
    const frame = this.offCtx.getImageData(0, 0, w, h).data;
    const totalPixels = w * h;
    const gray = new Float32Array(totalPixels);

    for (let i = 0; i < totalPixels; i++) {
      const idx = i * 4;
      gray[i] = 0.299 * frame[idx] + 0.587 * frame[idx + 1] + 0.114 * frame[idx + 2];
    }

    if (!this.bgGray) {
      this.bgGray = gray;
      return [];
    }

    // Binary foreground mask using adaptive EMA background subtraction
    const fg = new Uint8Array(totalPixels);
    const alpha = 0.04;
    for (let i = 0; i < totalPixels; i++) {
      const diff = Math.abs(gray[i] - this.bgGray[i]);
      if (diff > 24) {
        fg[i] = 1;
      } else {
        this.bgGray[i] = (1 - alpha) * this.bgGray[i] + alpha * gray[i];
      }
    }

    // Simple 4-connected component labeling to extract bounding boxes
    const visited = new Uint8Array(totalPixels);
    const detections: Detection[] = [];
    const stack: number[] = [];

    for (let y = 2; y < h - 2; y++) {
      for (let x = 2; x < w - 2; x++) {
        const start = y * w + x;
        if (fg[start] !== 1 || visited[start]) continue;

        let minX = x, maxX = x, minY = y, maxY = y, area = 0;
        stack.length = 0;
        stack.push(start);
        visited[start] = 1;

        while (stack.length > 0) {
          const cur = stack.pop()!;
          const cx = cur % w;
          const cy = Math.floor(cur / w);
          area++;
          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;

          const neighbors = [cur - 1, cur + 1, cur - w, cur + w];
          for (const nb of neighbors) {
            if (nb >= 0 && nb < totalPixels && fg[nb] === 1 && !visited[nb]) {
              visited[nb] = 1;
              stack.push(nb);
            }
          }
        }

        const bw = maxX - minX + 1;
        const bh = maxY - minY + 1;
        const boxArea = bw * bh;
        if (area < 14 || boxArea < 24 || boxArea > totalPixels * 0.35) continue;

        const normW = bw / w;
        const normH = bh / h;
        const fillRatio = area / boxArea;
        const conf = Number(Math.min(0.95, 0.42 + fillRatio * 0.45 + Math.min(0.15, area / 600)).toFixed(2));
        if (conf < minConfidence) continue;

        let vClass: VehicleClass = 'car';
        if (normW * normH > 0.045) vClass = bw > bh ? 'bus' : 'truck';
        else if (normW * normH < 0.0055) vClass = normH > normW ? 'motorcycle' : 'bicycle';

        if (!allowedClasses.includes(vClass)) continue;

        const cxNorm = (minX + bw / 2) / w;
        const laneIdx = Math.min(4, Math.max(1, Math.floor(cxNorm * 4) + 1));

        detections.push({
          bbox: {
            x: Number((minX / w).toFixed(4)),
            y: Number((minY / h).toFixed(4)),
            width: Number(normW.toFixed(4)),
            height: Number(normH.toFixed(4)),
          },
          vehicleClass: vClass,
          confidence: conf,
          laneId: `lane-${laneIdx}`,
        });
      }
    }

    return detections;
  }
}

export interface SimulatedVehicleActor {
  id: number;
  laneIdx: number; // 0..3
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  vy: number; // normalized per tick
  width: number;
  height: number;
  vehicleClass: VehicleClass;
  color: string;
}

/**
 * Deterministic Multi-Lane Simulated Traffic Feed Renderer.
 * Clearly labeled as 'Simulated Feed' in UI; generates realistic moving vehicles
 * across 4 lanes and emits clean detection boxes synchronized to the rendered canvas.
 */
export class SimulatedTrafficScene {
  private actors: SimulatedVehicleActor[] = [];
  private tickCount = 0;
  private nextActorId = 1;
  private laneConfigs = [
    { laneId: 'lane-1', xCenter: 0.22, dir: 1, baseSpeed: 0.009 },
    { laneId: 'lane-2', xCenter: 0.40, dir: 1, baseSpeed: 0.011 },
    { laneId: 'lane-3', xCenter: 0.60, dir: -1, baseSpeed: 0.010 },
    { laneId: 'lane-4', xCenter: 0.78, dir: -1, baseSpeed: 0.008 },
  ];

  constructor(seedOffset = 0) {
    this.tickCount = seedOffset * 17;
    // Populate initial traffic deterministically
    for (let i = 0; i < 8; i++) {
      this.spawnActor(i % 4, 0.1 + ((i * 0.19 + seedOffset * 0.11) % 0.78));
    }
  }

  private spawnActor(laneIdx: number, initialY?: number): void {
    const lane = this.laneConfigs[laneIdx];
    const seq = this.nextActorId++;
    const classes: VehicleClass[] = ['car', 'car', 'car', 'motorcycle', 'bus', 'truck', 'car'];
    const vClass = classes[seq % classes.length];
    const dims: Record<VehicleClass, { w: number; h: number; color: string }> = {
      car: { w: 0.075, h: 0.105, color: '#38bdf8' },
      motorcycle: { w: 0.038, h: 0.068, color: '#fbbf24' },
      bicycle: { w: 0.032, h: 0.058, color: '#34d399' },
      bus: { w: 0.095, h: 0.165, color: '#f97316' },
      truck: { w: 0.098, h: 0.155, color: '#a78bfa' },
    };
    const d = dims[vClass];
    const y = initialY ?? (lane.dir > 0 ? -0.14 : 1.04);

    this.actors.push({
      id: seq,
      laneIdx,
      x: lane.xCenter - d.w / 2,
      y,
      vy: lane.dir * (lane.baseSpeed + (seq % 3) * 0.0014),
      width: d.w,
      height: d.h,
      vehicleClass: vClass,
      color: d.color,
    });
  }

  public stepAndDraw(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    allowedClasses: VehicleClass[] = ['car', 'motorcycle', 'bus', 'truck', 'bicycle']
  ): Detection[] {
    this.tickCount += 1;

    // Draw asphalt road & lane geometry
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(width * 0.1, 0, width * 0.8, height);

    // Center median divider
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(width * 0.5, 0);
    ctx.lineTo(width * 0.5, height);
    ctx.stroke();

    // Dashed lane markers
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
    ctx.setLineDash([14, 12]);
    for (const xFrac of [0.31, 0.69]) {
      ctx.beginPath();
      ctx.moveTo(width * xFrac, 0);
      ctx.lineTo(width * xFrac, height);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Spawn periodic arrivals
    if (this.tickCount % 26 === 0 && this.actors.length < 14) {
      const laneIdx = (this.tickCount / 26) % 4;
      const lane = this.laneConfigs[laneIdx];
      const spawnY = lane.dir > 0 ? -0.12 : 1.02;
      const blocked = this.actors.some(
        (a) => a.laneIdx === laneIdx && Math.abs(a.y - spawnY) < 0.22
      );
      if (!blocked) {
        this.spawnActor(laneIdx, spawnY);
      }
    }

    const detections: Detection[] = [];

    for (const actor of this.actors) {
      // Check forward vehicle spacing to simulate realistic braking / car-following
      const lane = this.laneConfigs[actor.laneIdx];
      let effectiveVy = actor.vy;
      for (const other of this.actors) {
        if (other.id === actor.id || other.laneIdx !== actor.laneIdx) continue;
        const aheadDist = lane.dir > 0 ? other.y - (actor.y + actor.height) : actor.y - (other.y + other.height);
        if (aheadDist > -0.02 && aheadDist < 0.08) {
          effectiveVy *= 0.25;
        }
      }
      actor.y += effectiveVy;

      // Render vehicle body
      const px = actor.x * width;
      const py = actor.y * height;
      const pw = actor.width * width;
      const ph = actor.height * height;

      ctx.fillStyle = actor.color;
      ctx.fillRect(px + 2, py + 2, pw - 4, ph - 4);
      // Windshield cue
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      const windY = lane.dir > 0 ? py + ph * 0.62 : py + ph * 0.16;
      ctx.fillRect(px + 5, windY, pw - 10, ph * 0.22);

      if (actor.y > -0.05 && actor.y < 0.98 && allowedClasses.includes(actor.vehicleClass)) {
        detections.push({
          bbox: {
            x: actor.x,
            y: actor.y,
            width: actor.width,
            height: actor.height,
          },
          vehicleClass: actor.vehicleClass,
          confidence: Number((0.84 + ((actor.id % 12) * 0.01)).toFixed(2)),
          laneId: lane.laneId,
        });
      }
    }

    this.actors = this.actors.filter((a) => a.y > -0.25 && a.y < 1.25);
    return detections;
  }
}

export function drawTrackingOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  tracks: Array<{
    trackId: number;
    bbox: { x: number; y: number; width: number; height: number };
    vehicleClass: VehicleClass;
    confidence: number;
    direction: string;
  }>,
  countingLine: { x1: number; y1: number; x2: number; y2: number; label: string }
): void {
  // Draw virtual counting line
  ctx.strokeStyle = '#06b6d4';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(countingLine.x1 * width, countingLine.y1 * height);
  ctx.lineTo(countingLine.x2 * width, countingLine.y2 * height);
  ctx.stroke();

  ctx.fillStyle = 'rgba(6, 182, 212, 0.9)';
  ctx.font = '600 11px JetBrains Mono, monospace';
  ctx.fillText(countingLine.label, countingLine.x1 * width + 6, countingLine.y1 * height - 6);

  // Draw bounding boxes & tracking IDs
  for (const t of tracks) {
    const x = t.bbox.x * width;
    const y = t.bbox.y * height;
    const w = t.bbox.width * width;
    const h = t.bbox.height * height;

    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, w, h);

    const label = `#${t.trackId} ${t.vehicleClass}`;
    ctx.font = '500 10px JetBrains Mono, monospace';
    const textW = ctx.measureText(label).width + 6;
    const labelY = Math.max(13, y - 4);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(x, Math.max(0, labelY - 11), textW, 13);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(label, x + 3, labelY);
  }
}

export function captureElementToDataUrl(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement
): string {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 480;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(source, 0, 0, 640, 480);
  return canvas.toDataURL('image/jpeg', 0.85);
}
