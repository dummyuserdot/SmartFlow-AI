"""SmartFlow AI — Virtual Line & Region-Based Vehicle Counter."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Set, Tuple

from ai_engine.tracking.vehicle_tracker import TrackedObject


@dataclass
class CountingLine:
    line_id: str
    p1: Tuple[float, float]
    p2: Tuple[float, float]
    lane_id: str


def _ccw(a: Tuple[float, float], b: Tuple[float, float], c: Tuple[float, float]) -> float:
    return (c[1] - a[1]) * (b[0] - a[0]) - (b[1] - a[1]) * (c[0] - a[0])


def segments_intersect(
    a: Tuple[float, float], b: Tuple[float, float], c: Tuple[float, float], d: Tuple[float, float]
) -> bool:
    return (_ccw(a, c, d) * _ccw(b, c, d) < 0) and (_ccw(a, b, c) * _ccw(a, b, d) < 0)


class VehicleCounter:
    """Counts unique tracked vehicles crossing configured virtual lines without duplicate counts."""

    def __init__(self, lines: List[CountingLine]) -> None:
        self.lines = lines
        self.prev_centers: Dict[int, Tuple[float, float]] = {}
        self.counted_keys: Set[Tuple[int, str]] = set()
        self.class_totals: Dict[str, int] = {}

    def process(self, tracked: List[TrackedObject]) -> List[Dict[str, object]]:
        events: List[Dict[str, object]] = []
        for obj in tracked:
            prev = self.prev_centers.get(obj.track_id)
            self.prev_centers[obj.track_id] = obj.center
            if prev is None:
                continue
            for line in self.lines:
                key = (obj.track_id, line.line_id)
                if key in self.counted_keys:
                    continue
                if segments_intersect(prev, obj.center, line.p1, line.p2):
                    self.counted_keys.add(key)
                    self.class_totals[obj.class_name] = self.class_totals.get(obj.class_name, 0) + 1
                    direction = "entry" if obj.center[1] >= prev[1] else "exit"
                    events.append(
                        {
                            "track_id": obj.track_id,
                            "line_id": line.line_id,
                            "lane_id": line.lane_id,
                            "vehicle_class": obj.class_name,
                            "direction": direction,
                        }
                    )
        return events
