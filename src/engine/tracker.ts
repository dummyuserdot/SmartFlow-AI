import type { BoundingBox, CountEvent, CountingLine, Detection, TrackedVehicle } from './types';

export function computeIoU(a: BoundingBox, b: BoundingBox): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);

  const interW = Math.max(0, x2 - x1);
  const interH = Math.max(0, y2 - y1);
  const interArea = interW * interH;
  if (interArea <= 0) return 0;

  const areaA = Math.max(0, a.width) * Math.max(0, a.height);
  const areaB = Math.max(0, b.width) * Math.max(0, b.height);
  const unionArea = areaA + areaB - interArea;
  return unionArea > 0 ? interArea / unionArea : 0;
}

export function getCompassDirection(vx: number, vy: number): string {
  const speed = Math.hypot(vx, vy);
  if (speed < 0.0005) return 'STATIONARY';
  const angle = Math.atan2(vy, vx) * (180 / Math.PI);
  if (angle >= -22.5 && angle < 22.5) return 'E';
  if (angle >= 22.5 && angle < 67.5) return 'SE';
  if (angle >= 67.5 && angle < 112.5) return 'S';
  if (angle >= 112.5 && angle < 157.5) return 'SW';
  if (angle >= 157.5 || angle < -157.5) return 'W';
  if (angle >= -157.5 && angle < -112.5) return 'NW';
  if (angle >= -112.5 && angle < -67.5) return 'N';
  return 'NE';
}

function ccw(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (cy - ay) * (bx - ax) - (by - ay) * (cx - ax);
}

export function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  const d1 = ccw(cx, cy, dx, dy, ax, ay);
  const d2 = ccw(cx, cy, dx, dy, bx, by);
  const d3 = ccw(ax, ay, bx, by, cx, cy);
  const d4 = ccw(ax, ay, bx, by, dx, dy);

  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  return false;
}

export interface TrackerConfig {
  highConfidenceThreshold: number;
  lowConfidenceThreshold: number;
  iouMatchThreshold: number;
  maxMissedFrames: number;
  minHitsToConfirm: number;
}

const DEFAULT_TRACKER_CONFIG: TrackerConfig = {
  highConfidenceThreshold: 0.45,
  lowConfidenceThreshold: 0.2,
  iouMatchThreshold: 0.22,
  maxMissedFrames: 10,
  minHitsToConfirm: 2,
};

/**
 * ByteTrack-inspired Two-Stage Multi-Object Vehicle Tracker & Virtual Line Counter.
 * - Stage 1 associates high-confidence detections with Kalman-predicted track boxes.
 * - Stage 2 associates low-confidence detections with remaining active/lost tracks
 *   to preserve identity during brief occlusion.
 * - VirtualLineCounter records unique (trackId, lineId) crossings to eliminate duplicate counts.
 */
export class MultiObjectVehicleTracker {
  private config: TrackerConfig;
  private nextTrackId = 1;
  private tracks: Map<number, TrackedVehicle> = new Map();
  private countedCrossings: Set<string> = new Set();

  constructor(config?: Partial<TrackerConfig>) {
    this.config = { ...DEFAULT_TRACKER_CONFIG, ...config };
  }

  public reset(): void {
    this.nextTrackId = 1;
    this.tracks.clear();
    this.countedCrossings.clear();
  }

  public getActiveTracks(): TrackedVehicle[] {
    return Array.from(this.tracks.values()).filter((t) => t.state !== 'lost');
  }

  public getAllTracks(): TrackedVehicle[] {
    return Array.from(this.tracks.values());
  }

  public getUniqueCountedTotal(): number {
    return this.countedCrossings.size;
  }

  private predictBox(track: TrackedVehicle): BoundingBox {
    return {
      x: track.bbox.x + track.vx,
      y: track.bbox.y + track.vy,
      width: track.bbox.width,
      height: track.bbox.height,
    };
  }

  private associate(
    trackIds: number[],
    detections: Detection[],
    iouThreshold: number
  ): {
    matches: Array<{ trackId: number; detIdx: number; iou: number }>;
    unmatchedTracks: number[];
    unmatchedDetections: number[];
  } {
    const candidates: Array<{ trackId: number; detIdx: number; iou: number }> = [];
    for (const trackId of trackIds) {
      const track = this.tracks.get(trackId);
      if (!track) continue;
      const pred = this.predictBox(track);
      const predCx = pred.x + pred.width / 2;
      const predCy = pred.y + pred.height / 2;
      const diag = Math.max(0.02, Math.hypot(pred.width, pred.height));
      for (let detIdx = 0; detIdx < detections.length; detIdx++) {
        const detBox = detections[detIdx].bbox;
        const iou = computeIoU(pred, detBox);
        if (iou >= iouThreshold) {
          candidates.push({ trackId, detIdx, iou });
        } else {
          const detCx = detBox.x + detBox.width / 2;
          const detCy = detBox.y + detBox.height / 2;
          const distRatio = Math.hypot(detCx - predCx, detCy - predCy) / diag;
          if (distRatio <= 0.85) {
            candidates.push({ trackId, detIdx, iou: Math.max(0.05, iouThreshold * (1 - distRatio * 0.5)) });
          }
        }
      }
    }

    candidates.sort((a, b) => b.iou - a.iou);
    const usedTracks = new Set<number>();
    const usedDets = new Set<number>();
    const matches: Array<{ trackId: number; detIdx: number; iou: number }> = [];

    for (const cand of candidates) {
      if (!usedTracks.has(cand.trackId) && !usedDets.has(cand.detIdx)) {
        usedTracks.add(cand.trackId);
        usedDets.add(cand.detIdx);
        matches.push(cand);
      }
    }

    const unmatchedTracks = trackIds.filter((id) => !usedTracks.has(id));
    const unmatchedDetections = detections
      .map((_, idx) => idx)
      .filter((idx) => !usedDets.has(idx));

    return { matches, unmatchedTracks, unmatchedDetections };
  }

  public update(
    detections: Detection[],
    timestampMs: number,
    countingLines: CountingLine[] = []
  ): {
    tracks: TrackedVehicle[];
    newCountEvents: CountEvent[];
  } {
    const highDets: Detection[] = [];
    const lowDets: Detection[] = [];

    for (const det of detections) {
      if (det.confidence >= this.config.highConfidenceThreshold) {
        highDets.push(det);
      } else if (det.confidence >= this.config.lowConfidenceThreshold) {
        lowDets.push(det);
      }
    }

    const existingIds = Array.from(this.tracks.keys());
    // Stage 1: High-confidence association
    const stage1 = this.associate(existingIds, highDets, this.config.iouMatchThreshold);

    // Stage 2: Low-confidence recovery for remaining tracks (ByteTrack core step)
    const stage2 = this.associate(stage1.unmatchedTracks, lowDets, this.config.iouMatchThreshold * 0.85);

    const newCountEvents: CountEvent[] = [];

    const applyUpdate = (trackId: number, det: Detection) => {
      const track = this.tracks.get(trackId);
      if (!track) return;

      const prevCx = track.cx;
      const prevCy = track.cy;
      const newCx = det.bbox.x + det.bbox.width / 2;
      const newCy = det.bbox.y + det.bbox.height / 2;

      // Exponentially smoothed constant-velocity Kalman-style update
      const alpha = 0.6;
      const measuredVx = newCx - prevCx;
      const measuredVy = newCy - prevCy;
      track.vx = alpha * measuredVx + (1 - alpha) * track.vx;
      track.vy = alpha * measuredVy + (1 - alpha) * track.vy;
      track.bbox = { ...det.bbox };
      track.cx = newCx;
      track.cy = newCy;
      track.confidence = det.confidence;
      if (det.confidence >= this.config.highConfidenceThreshold) {
        track.vehicleClass = det.vehicleClass;
      }
      if (det.laneId) {
        track.laneId = det.laneId;
      }
      track.ageFrames += 1;
      track.missedFrames = 0;
      track.state = track.ageFrames >= this.config.minHitsToConfirm ? 'active' : 'tentative';
      track.direction = getCompassDirection(track.vx, track.vy);
      track.history.push({
        cx: newCx,
        cy: newCy,
        timestampMs,
        width: det.bbox.width,
        height: det.bbox.height,
      });
      if (track.history.length > 60) {
        track.history.shift();
      }

      // Check virtual counting line intersections only for confirmed active tracks
      if (track.state === 'active') {
        for (const line of countingLines) {
          const crossingKey = `${track.trackId}:${line.id}`;
          if (this.countedCrossings.has(crossingKey)) continue;

          if (segmentsIntersect(prevCx, prevCy, newCx, newCy, line.x1, line.y1, line.x2, line.y2)) {
            this.countedCrossings.add(crossingKey);
            const direction = this.inferLineDirection(track.vx, track.vy, line.entryDirection);
            newCountEvents.push({
              trackId: track.trackId,
              lineId: line.id,
              lineLabel: line.label,
              laneId: line.laneId || track.laneId,
              vehicleClass: track.vehicleClass,
              direction,
              compassDirection: track.direction,
              timestampMs,
            });
          }
        }
      }
    };

    for (const m of stage1.matches) {
      applyUpdate(m.trackId, highDets[m.detIdx]);
    }
    for (const m of stage2.matches) {
      applyUpdate(m.trackId, lowDets[m.detIdx]);
    }

    // Age unmatched tracks
    for (const trackId of stage2.unmatchedTracks) {
      const track = this.tracks.get(trackId);
      if (!track) continue;
      track.missedFrames += 1;
      const pred = this.predictBox(track);
      track.bbox = pred;
      track.cx = pred.x + pred.width / 2;
      track.cy = pred.y + pred.height / 2;
      if (track.missedFrames > this.config.maxMissedFrames) {
        this.tracks.delete(trackId);
      } else {
        track.state = 'lost';
      }
    }

    // Spawn new tracks from unmatched high-confidence detections
    for (const detIdx of stage1.unmatchedDetections) {
      const det = highDets[detIdx];
      const cx = det.bbox.x + det.bbox.width / 2;
      const cy = det.bbox.y + det.bbox.height / 2;
      const id = this.nextTrackId++;
      this.tracks.set(id, {
        trackId: id,
        bbox: { ...det.bbox },
        cx,
        cy,
        vx: 0,
        vy: 0,
        vehicleClass: det.vehicleClass,
        confidence: det.confidence,
        ageFrames: 1,
        missedFrames: 0,
        state: this.config.minHitsToConfirm <= 1 ? 'active' : 'tentative',
        direction: 'STATIONARY',
        history: [{ cx, cy, timestampMs, width: det.bbox.width, height: det.bbox.height }],
        laneId: det.laneId || 'lane-1',
      });
    }

    return {
      tracks: this.getActiveTracks(),
      newCountEvents,
    };
  }

  private inferLineDirection(
    vx: number,
    vy: number,
    entryDir: CountingLine['entryDirection']
  ): 'entry' | 'exit' {
    switch (entryDir) {
      case 'southbound':
        return vy >= 0 ? 'entry' : 'exit';
      case 'northbound':
        return vy <= 0 ? 'entry' : 'exit';
      case 'eastbound':
        return vx >= 0 ? 'entry' : 'exit';
      case 'westbound':
        return vx <= 0 ? 'entry' : 'exit';
    }
  }
}
