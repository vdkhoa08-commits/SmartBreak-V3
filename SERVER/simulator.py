"""Synthetic 50 Hz IMU telemetry generator for Smart Break V3 Showcase / Demo mode.

Produces realistic accelerometer (m/s^2) and gyroscope (deg/s) streams for each
posture (STANDING, SITTING, WALKING, NOT_WORN) and feeds them through the exact
same feature extraction, ML classifier, and StepDetector pipeline used for live
ESP32 hardware, while staying strictly isolated from DATA/training_features.csv.
"""
import math
import threading
import time

import numpy as np

VALID_POSTURES = ("STANDING", "SITTING", "WALKING", "NOT_WORN")


class ImuSimulator:
    """Thread-safe 50 Hz synthetic IMU generator."""

    def __init__(self, seed: int = 2026):
        self._lock = threading.Lock()
        self._rng = np.random.default_rng(seed)
        self._posture = "STANDING"
        self._t = 0.0
        self._dt = 0.02  # 50 Hz
        self._ms = 0
        self._vibe = False

    @property
    def posture(self) -> str:
        with self._lock:
            return self._posture

    def set_posture(self, posture: str) -> str:
        p = str(posture).upper().strip()
        if p not in VALID_POSTURES:
            raise ValueError(f"Posture must be one of: {', '.join(VALID_POSTURES)}")
        with self._lock:
            self._posture = p
        return p

    def set_vibe(self, vibe: bool) -> None:
        with self._lock:
            self._vibe = bool(vibe)

    def next_sample(self, posture_override: str | None = None) -> dict:
        with self._lock:
            p = posture_override if posture_override in VALID_POSTURES else self._posture
            t = self._t
            self._t += self._dt
            self._ms += 20
            ms = self._ms
            vibe = 1 if self._vibe else 0
            rng = self._rng

            if p == "NOT_WORN":
                ax = 10.40 + float(rng.normal(0.0, 0.008))
                ay = -0.18 + float(rng.normal(0.0, 0.008))
                az = -0.99 + float(rng.normal(0.0, 0.008))
                gx = float(rng.normal(0.0, 0.6))
                gy = float(rng.normal(0.0, 0.6))
                gz = float(rng.normal(0.0, 0.6))
            elif p == "SITTING":
                ax = 3.55 + 0.12 * math.sin(2.0 * math.pi * 0.4 * t) + float(rng.normal(0.0, 0.08))
                ay = 0.70 + 0.10 * math.cos(2.0 * math.pi * 0.3 * t) + float(rng.normal(0.0, 0.08))
                az = 8.85 + 0.12 * math.sin(2.0 * math.pi * 0.5 * t) + float(rng.normal(0.0, 0.08))
                gx = float(rng.normal(0.0, 2.5))
                gy = float(rng.normal(0.0, 2.5))
                gz = float(rng.normal(0.0, 2.5))
            elif p == "STANDING":
                ax = 0.55 + 0.08 * math.sin(2.0 * math.pi * 0.5 * t) + float(rng.normal(0.0, 0.06))
                ay = -9.10 + 0.08 * math.cos(2.0 * math.pi * 0.4 * t) + float(rng.normal(0.0, 0.06))
                az = 2.60 + 0.08 * math.sin(2.0 * math.pi * 0.3 * t) + float(rng.normal(0.0, 0.06))
                gx = float(rng.normal(0.0, 4.0))
                gy = float(rng.normal(0.0, 4.0))
                gz = float(rng.normal(0.0, 4.0))
            else:  # WALKING (2 Hz gait cadence)
                phase = 2.0 * math.pi * 2.0 * t
                ax = 0.55 + 1.40 * math.sin(phase) + float(rng.normal(0.0, 0.20))
                ay = -9.75 + 2.20 * math.sin(phase) + 0.60 * math.cos(2.0 * phase) + float(rng.normal(0.0, 0.25))
                az = -0.90 + 1.10 * math.cos(phase) + float(rng.normal(0.0, 0.20))
                gx = 35.0 * math.sin(phase) + float(rng.normal(0.0, 5.0))
                gy = 25.0 * math.cos(phase) + float(rng.normal(0.0, 5.0))
                gz = 30.0 * math.sin(phase + 0.7) + float(rng.normal(0.0, 5.0))

        return {
            "type": "sample",
            "ms": ms,
            "ax": round(ax, 4),
            "ay": round(ay, 4),
            "az": round(az, 4),
            "gx": round(gx, 4),
            "gy": round(gy, 4),
            "gz": round(gz, 4),
            "v": vibe,
            "_sim_t": t,
        }

    def generate_burst(self, posture: str, count: int = 150) -> list[dict]:
        """Generate `count` consecutive 50 Hz samples for immediate pipeline warm-up."""
        p = self.set_posture(posture)
        return [self.next_sample(posture_override=p) for _ in range(count)]

    def generate_step_burst(self, steps: int = 1) -> list[dict]:
        """Generate synthetic walking samples sufficient for `steps` step cycles (~0.5 s/step)."""
        samples_needed = max(25, int(steps) * 26)
        return [self.next_sample(posture_override="WALKING") for _ in range(samples_needed)]
