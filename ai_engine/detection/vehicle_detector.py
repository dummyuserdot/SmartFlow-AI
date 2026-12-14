"""SmartFlow AI — Ultralytics YOLO Vehicle Detector (PyTorch / OpenCV)."""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import cv2
import numpy as np
import torch
from ultralytics import YOLO

logger = logging.getLogger(__name__)

COCO_VEHICLE_CLASSES: Dict[int, str] = {
    1: "bicycle",
    2: "car",
    3: "motorcycle",
    5: "bus",
    7: "truck",
}


@dataclass
class DetectionResult:
    bbox_xyxy: Tuple[float, float, float, float]
    class_id: int
    class_name: str
    confidence: float


class VehicleDetector:
    """Loads a pretrained Ultralytics YOLO model and runs vehicle inference on video frames."""

    def __init__(
        self,
        model_path: str = "yolov8n.pt",
        confidence_threshold: float = 0.45,
        allowed_classes: Optional[List[str]] = None,
        device: Optional[str] = None,
    ) -> None:
        self.model_path = Path(model_path)
        self.confidence_threshold = confidence_threshold
        self.allowed_classes = set(allowed_classes or ["car", "motorcycle", "bus", "truck", "bicycle"])
        self.device = device or ("cuda" if torch.cuda.is_available() else "cpu")
        self.model: Optional[YOLO] = None
        self._load_model()

    def _load_model(self) -> None:
        try:
            self.model = YOLO(str(self.model_path))
            self.model.to(self.device)
            logger.info("Loaded YOLO model %s on %s", self.model_path, self.device)
        except FileNotFoundError as exc:
            logger.error("Model weights not found at %s: %s", self.model_path, exc)
            raise
        except Exception as exc:
            logger.error("Failed to load YOLO model %s: %s", self.model_path, exc)
            raise

    def detect_frame(self, frame: np.ndarray) -> Tuple[List[DetectionResult], float]:
        if self.model is None:
            raise RuntimeError("YOLO model is not initialized.")
        if frame is None or frame.size == 0:
            raise ValueError("Invalid empty video frame provided.")

        t0 = time.perf_counter()
        results = self.model.predict(
            source=frame,
            conf=self.confidence_threshold,
            classes=list(COCO_VEHICLE_CLASSES.keys()),
            device=self.device,
            verbose=False,
        )
        latency_ms = (time.perf_counter() - t0) * 1000.0
        detections: List[DetectionResult] = []

        for r in results:
            if r.boxes is None:
                continue
            for box in r.boxes:
                cls_id = int(box.cls.item())
                cls_name = COCO_VEHICLE_CLASSES.get(cls_id, "unknown")
                if cls_name not in self.allowed_classes:
                    continue
                conf = float(box.conf.item())
                x1, y1, x2, y2 = [float(v) for v in box.xyxy[0].tolist()]
                detections.append(
                    DetectionResult(
                        bbox_xyxy=(x1, y1, x2, y2),
                        class_id=cls_id,
                        class_name=cls_name,
                        confidence=conf,
                    )
                )

        return detections, latency_ms

    @staticmethod
    def draw_annotations(frame: np.ndarray, detections: List[DetectionResult]) -> np.ndarray:
        annotated = frame.copy()
        for det in detections:
            x1, y1, x2, y2 = [int(v) for v in det.bbox_xyxy]
            cv2.rectangle(annotated, (x1, y1), (x2, y2), (34, 197, 94), 2)
            label = f"{det.class_name} {det.confidence:.2f}"
            cv2.putText(annotated, label, (x1, max(16, y1 - 6)), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (248, 250, 252), 1)
        return annotated
