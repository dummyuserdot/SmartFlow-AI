"""SmartFlow AI — Multi-Object Vehicle Tracker (ByteTrack / BoT-SORT integration)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Tuple

import numpy as np
from ultralytics import YOLO


@dataclass
class TrackedObject:
    track_id: int
    bbox_xyxy: Tuple[float, float, float, float]
    class_name: str
    confidence: float
    center: Tuple[float, float]


class VehicleTracker:
    """Maintains persistent vehicle IDs across frames using Ultralytics ByteTrack/BoT-SORT."""

    def __init__(self, model_path: str = "yolov8n.pt", tracker_cfg: str = "bytetrack.yaml", conf: float = 0.4) -> None:
        self.model = YOLO(model_path)
        self.tracker_cfg = tracker_cfg
        self.conf = conf
        self.track_history: Dict[int, List[Tuple[float, float]]] = {}

    def update(self, frame: np.ndarray, vehicle_class_ids: Tuple[int, ...] = (1, 2, 3, 5, 7)) -> List[TrackedObject]:
        results = self.model.track(
            source=frame,
            persist=True,
            tracker=self.tracker_cfg,
            conf=self.conf,
            classes=list(vehicle_class_ids),
            verbose=False,
        )
        tracked: List[TrackedObject] = []
        for r in results:
            if r.boxes is None or r.boxes.id is None:
                continue
            ids = r.boxes.id.int().cpu().tolist()
            boxes = r.boxes.xyxy.cpu().tolist()
            clss = r.boxes.cls.int().cpu().tolist()
            confs = r.boxes.conf.cpu().tolist()
            names = r.names

            for tid, box, cid, conf in zip(ids, boxes, clss, confs):
                x1, y1, x2, y2 = box
                cx, cy = (x1 + x2) / 2.0, (y1 + y2) / 2.0
                self.track_history.setdefault(tid, []).append((cx, cy))
                if len(self.track_history[tid]) > 60:
                    self.track_history[tid].pop(0)
                tracked.append(
                    TrackedObject(
                        track_id=tid,
                        bbox_xyxy=(x1, y1, x2, y2),
                        class_name=names.get(cid, "car"),
                        confidence=float(conf),
                        center=(cx, cy),
                    )
                )
        return tracked
