"""SmartFlow AI — PyTorch LSTM Congestion & Volume Sequence Predictor."""

from __future__ import annotations

import torch
import torch.nn as nn


class TrafficLSTM(nn.Module):
    """Sequence-to-one LSTM forecaster for short-term traffic volume & density."""

    def __init__(self, input_size: int = 9, hidden_size: int = 64, num_layers: int = 2) -> None:
        super().__init__()
        self.lstm = nn.LSTM(input_size, hidden_size, num_layers=num_layers, batch_first=True, dropout=0.15)
        self.head = nn.Sequential(
            nn.Linear(hidden_size, 32),
            nn.ReLU(),
            nn.Linear(32, 1),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        out, _ = self.lstm(x)
        return self.head(out[:, -1, :]).squeeze(-1)
