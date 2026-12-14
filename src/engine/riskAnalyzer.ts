import type { RiskIndicatorEvent, RiskLevel, TrackedVehicle } from './types';

export interface LaneExpectedHeading {
  laneId: string;
  expectedVx: number;
  expectedVy: number;
}

function classifyRiskLevel(score: number): RiskLevel {
  if (score >= 80) return 'Critical';
  if (score >= 60) return 'High';
  if (score >= 35) return 'Medium';
  return 'Low';
}

/**
 * Research-oriented Traffic Safety Risk Indicator Module.
 * Evaluates tracked trajectories for behavioral risk indicators—never claims
 * guaranteed accident prediction, and explicitly marks uncalibrated pixel-space
 * deceleration proxies where camera homography calibration is absent.
 */
export function analyzeTrafficRiskIndicators(
  tracks: TrackedVehicle[],
  expectedHeadings: LaneExpectedHeading[] = [],
  timestampMs: number = Date.now(),
  calibratedSpeedAvailable = false
): RiskIndicatorEvent[] {
  const events: RiskIndicatorEvent[] = [];
  const headingMap = new Map(expectedHeadings.map((h) => [h.laneId, h]));

  for (const track of tracks) {
    if (track.state !== 'active' || track.history.length < 4) continue;
    const h = track.history;
    const n = h.length;

    // 1. Sudden relative deceleration proxy (normalized by vehicle height scale)
    const p1 = h[n - 4];
    const p2 = h[n - 2];
    const p3 = h[n - 1];
    const dt1 = Math.max(1, (p2.timestampMs - p1.timestampMs) / 1000);
    const dt2 = Math.max(1, (p3.timestampMs - p2.timestampMs) / 1000);

    const vPrev = Math.hypot(p2.cx - p1.cx, p2.cy - p1.cy) / dt1;
    const vCurr = Math.hypot(p3.cx - p2.cx, p3.cy - p2.cy) / dt2;
    const normScale = Math.max(0.02, p3.height);

    if (vPrev > normScale * 0.45 && vCurr < vPrev * 0.3) {
      const dropPct = Math.round((1 - vCurr / vPrev) * 100);
      const score = Math.min(82, 42 + Math.round(dropPct * 0.4));
      events.push({
        trackId: track.trackId,
        indicatorType: 'sudden_braking_proxy',
        riskScore: score,
        riskLevel: classifyRiskLevel(score),
        evidence: `Normalized displacement speed dropped ${dropPct}% in ${dt2.toFixed(2)}s (uncalibrated pixel-space proxy).`,
        calibratedSpeedAvailable,
        timestampMs,
      });
    }

    // 2. Rapid trajectory change (heading swerve)
    const v1x = p2.cx - p1.cx;
    const v1y = p2.cy - p1.cy;
    const v2x = p3.cx - p2.cx;
    const v2y = p3.cy - p2.cy;
    const mag1 = Math.hypot(v1x, v1y);
    const mag2 = Math.hypot(v2x, v2y);
    if (mag1 > 0.008 && mag2 > 0.008) {
      const dot = (v1x * v2x + v1y * v2y) / (mag1 * mag2);
      const angleDeg = (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
      if (angleDeg > 42) {
        const score = Math.min(88, 38 + Math.round(angleDeg * 0.55));
        events.push({
          trackId: track.trackId,
          indicatorType: 'rapid_trajectory_change',
          riskScore: score,
          riskLevel: classifyRiskLevel(score),
          evidence: `Lateral heading shifted ${angleDeg.toFixed(1)}° across consecutive tracking window.`,
          calibratedSpeedAvailable,
          timestampMs,
        });
      }
    }

    // 3. Wrong-way movement check against configured lane direction
    const expected = headingMap.get(track.laneId);
    if (expected) {
      const vMag = Math.hypot(track.vx, track.vy);
      const eMag = Math.hypot(expected.expectedVx, expected.expectedVy);
      if (vMag > 0.002 && eMag > 0) {
        const cosSim = (track.vx * expected.expectedVx + track.vy * expected.expectedVy) / (vMag * eMag);
        if (cosSim < -0.55 && track.ageFrames >= 5) {
          const score = 86;
          events.push({
            trackId: track.trackId,
            indicatorType: 'wrong_way_movement',
            riskScore: score,
            riskLevel: classifyRiskLevel(score),
            evidence: `Vehicle #${track.trackId} heading opposes configured ${track.laneId} flow vector (cosine similarity ${cosSim.toFixed(2)}).`,
            calibratedSpeedAvailable,
            timestampMs,
          });
        }
      }
    }
  }

  // 4. Unsafe converging proximity (TTC proxy) — avoids flagging stationary queued traffic
  for (let i = 0; i < tracks.length; i++) {
    const a = tracks[i];
    if (a.state !== 'active') continue;
    for (let j = i + 1; j < tracks.length; j++) {
      const b = tracks[j];
      if (b.state !== 'active') continue;

      const relVx = b.vx - a.vx;
      const relVy = b.vy - a.vy;
      const relSpeed = Math.hypot(relVx, relVy);
      // Ignore normal queued / parallel slow traffic
      if (relSpeed < 0.004) continue;

      const dx = b.cx - a.cx;
      const dy = b.cy - a.cy;
      const dist = Math.hypot(dx, dy);
      const minScale = Math.max(0.03, (a.bbox.width + b.bbox.width) * 0.75);

      // Only trigger if actually closing in
      const closingRate = -(dx * relVx + dy * relVy) / Math.max(1e-5, dist);
      if (closingRate > 0.003 && dist < minScale * 1.45) {
        const ttcFrames = dist / closingRate;
        if (ttcFrames < 12) {
          const score = Math.min(92, Math.round(92 - ttcFrames * 3.5));
          events.push({
            trackId: a.trackId,
            secondaryTrackId: b.trackId,
            indicatorType: 'unsafe_proximity_ttc',
            riskScore: score,
            riskLevel: classifyRiskLevel(score),
            evidence: `Converging trajectories between #${a.trackId} and #${b.trackId} with closing TTC proxy of ${ttcFrames.toFixed(1)} frames.`,
            calibratedSpeedAvailable,
            timestampMs,
          });
        }
      }
    }
  }

  return events;
}
