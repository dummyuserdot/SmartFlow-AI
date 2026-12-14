"""SmartFlow AI — ML Training Pipeline (Random Forest & XGBoost) with Chronological Splits."""

from __future__ import annotations

from pathlib import Path
from typing import Dict, Tuple

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from xgboost import XGBRegressor


def engineer_features(df: pd.DataFrame) -> Tuple[pd.DataFrame, pd.Series]:
    data = df.sort_values("timestamp").copy()
    ts = pd.to_datetime(data["timestamp"])
    hour = ts.dt.hour + ts.dt.minute / 60.0
    data["hour_sin"] = np.sin(2 * np.pi * hour / 24.0)
    data["hour_cos"] = np.cos(2 * np.pi * hour / 24.0)
    data["dow"] = ts.dt.dayofweek
    data["lag_1"] = data["vehicle_count"].shift(1)
    data["lag_2"] = data["vehicle_count"].shift(2)
    data["lag_3"] = data["vehicle_count"].shift(3)
    data["rolling_mean_3"] = data[["lag_1", "lag_2", "lag_3"]].mean(axis=1)
    data = data.dropna()

    feature_cols = [
        "hour_sin",
        "hour_cos",
        "dow",
        "lag_1",
        "lag_2",
        "lag_3",
        "rolling_mean_3",
        "avg_speed_kmh",
        "density_pct",
    ]
    return data[feature_cols], data["vehicle_count"]


def train_and_evaluate(df: pd.DataFrame, model_out: str = "trained_models/xgb_traffic.joblib") -> Dict[str, Dict[str, float]]:
    if len(df) < 30:
        raise ValueError("Insufficient historical observations (minimum 30 chronological rows required).")

    X, y = engineer_features(df)
    split_idx = int(len(X) * 0.8)
    X_train, X_test = X.iloc[:split_idx], X.iloc[split_idx:]
    y_train, y_test = y.iloc[:split_idx], y.iloc[split_idx:]

    rf = RandomForestRegressor(n_estimators=150, max_depth=8, random_state=42)
    rf.fit(X_train, y_train)
    rf_pred = rf.predict(X_test)

    xgb = XGBRegressor(n_estimators=180, max_depth=5, learning_rate=0.08, random_state=42)
    xgb.fit(X_train, y_train)
    xgb_pred = xgb.predict(X_test)

    out_path = Path(model_out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(xgb, out_path)

    return {
        "random_forest": {
            "mae": float(mean_absolute_error(y_test, rf_pred)),
            "rmse": float(np.sqrt(mean_squared_error(y_test, rf_pred))),
            "r2": float(r2_score(y_test, rf_pred)),
        },
        "xgboost": {
            "mae": float(mean_absolute_error(y_test, xgb_pred)),
            "rmse": float(np.sqrt(mean_squared_error(y_test, xgb_pred))),
            "r2": float(r2_score(y_test, xgb_pred)),
        },
    }
