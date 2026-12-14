"""SmartFlow AI — Fairness-Constrained Adaptive Traffic Signal Optimizer."""

from __future__ import annotations

from dataclasses import dataclass
from typing import List, Dict


@dataclass
class ApproachDemand:
    road_id: str
    waiting_vehicles: int
    queue_length_m: float
    density_pct: float
    avg_wait_s: float
    priority_weight: float = 1.0


def recommend_signal_timings(
    approaches: List[ApproachDemand],
    min_green: int = 12,
    max_green: int = 60,
    clearance: int = 5,
    max_starvation_wait: int = 90,
    target_cycle: int = 140,
) -> List[Dict[str, object]]:
    """Computes advisory green-light splits respecting safety minimums and anti-starvation caps."""
    if not approaches:
        return []

    scored = []
    for app in approaches:
        demand = max(1, app.waiting_vehicles) * 0.55 + (app.queue_length_m / 5.0) * 0.25 + (app.density_pct / 10.0) * 0.2
        starvation_ratio = app.avg_wait_s / max(1, max_starvation_wait)
        fairness_boost = starvation_ratio >= 0.75
        wait_factor = 1.0 + starvation_ratio * (0.85 if fairness_boost else 0.25)
        scored.append((app, demand * app.priority_weight * wait_factor, fairness_boost))

    total_score = sum(s[1] for s in scored)
    pool = max(len(approaches) * min_green, target_cycle - len(approaches) * clearance)

    results: List[Dict[str, object]] = []
    for app, score, boost in scored:
        raw = (score / total_score) * pool if total_score > 0 else pool / len(approaches)
        green = max(min_green, min(max_green, round(raw)))
        results.append(
            {
                "road_id": app.road_id,
                "recommended_green_s": green,
                "priority_score": round(score, 2),
                "fairness_boost_applied": boost,
                "advisory_only": True,
            }
        )
    return results
