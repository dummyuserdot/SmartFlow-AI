"""SmartFlow AI — Configurable Lane-Wise Traffic Density & Congestion Engine."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict

PCU_WEIGHTS = {"bicycle": 0.3, "motorcycle": 0.5, "car": 1.0, "bus": 2.5, "truck": 2.8}


@dataclass
class DensityThresholds:
    low_occ: float = 0.25
    med_occ: float = 0.50
    high_occ: float = 0.75
    slow_speed_kmh: float = 35.0
    heavy_speed_kmh: float = 20.0
    severe_speed_kmh: float = 10.0


def evaluate_lane_density(
    vehicle_counts: Dict[str, int],
    occupancy_ratio: float,
    avg_speed_kmh: float,
    queue_length_m: float,
    thresholds: DensityThresholds = DensityThresholds(),
) -> Dict[str, object]:
    pcu = sum(vehicle_counts.get(k, 0) * w for k, w in PCU_WEIGHTS.items())
    occ = max(0.0, min(1.0, occupancy_ratio))

    if occ > thresholds.high_occ or pcu > 30:
        density_label = "Critical Congestion"
    elif occ > thresholds.med_occ or pcu > 18:
        density_label = "High Traffic"
    elif occ > thresholds.low_occ or pcu > 8:
        density_label = "Medium Traffic"
    else:
        density_label = "Low Traffic"

    speed_drop = max(0.0, min(1.0, 1.0 - avg_speed_kmh / max(45.0, thresholds.slow_speed_kmh * 1.4)))
    queue_factor = min(1.0, queue_length_m / 120.0)
    score = round((min(1.0, occ / 0.85) * 0.4 + speed_drop * 0.35 + queue_factor * 0.25) * 100)

    if score >= 75 or (occ >= thresholds.high_occ and avg_speed_kmh <= thresholds.severe_speed_kmh):
        severity = "Severe"
    elif score >= 52 or (occ >= thresholds.med_occ and avg_speed_kmh <= thresholds.heavy_speed_kmh):
        severity = "Heavy"
    elif score >= 30 or avg_speed_kmh <= thresholds.slow_speed_kmh:
        severity = "Slow"
    else:
        severity = "Normal"

    return {
        "pcu_load": round(pcu, 2),
        "occupancy_pct": round(occ * 100, 1),
        "density_level": density_label,
        "congestion_severity": severity,
        "congestion_score": score,
    }
