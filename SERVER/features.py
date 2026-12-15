"""Feature extraction and streaming step detection shared by the server and trainer.

Changes vs. the original V3:
- Orientation features: pitch, roll, gravity unit vector and the tilt angle relative
  to a calibrated STANDING reference vector. The tilt angle is largely independent of
  how the sensor is rotated inside the pocket (sitting ~ thigh rotated ~90 degrees).
- Frequency features (dominant frequency, gait band energy ratio) to separate WALKING.
- A per-sample streaming step detector (instead of one peak per 2-second window).
"""
import math
from collections import deque

import numpy as np

FEATURE_VERSION = 2
SAMPLE_RATE_HZ = 50
AXES = ("ax", "ay", "az", "gx", "gy", "gz")

FEATURE_NAMES = []
for _axis in AXES:
    FEATURE_NAMES += [
        f"{_axis}_mean", f"{_axis}_std", f"{_axis}_min",
        f"{_axis}_max", f"{_axis}_rms",
    ]
FEATURE_NAMES += [
    "acc_mag_mean", "acc_mag_std", "acc_mag_min", "acc_mag_max",
    "gyro_mag_mean", "gyro_mag_std", "gyro_mag_max",
    "acc_dynamic_std", "acc_dynamic_peak",
    "acc_xy_corr", "acc_xz_corr", "acc_yz_corr",
    # Orientation
    "pitch_deg", "roll_deg", "grav_x", "grav_y", "grav_z",
    "tilt_ref_mean_deg", "tilt_ref_std_deg",
    # Frequency domain
    "acc_dom_freq_hz", "acc_gait_band_ratio",
]


def _corr(a, b):
    if np.std(a) < 1e-8 or np.std(b) < 1e-8:
        return 0.0
    return float(np.corrcoef(a, b)[0, 1])


def rows_to_array(rows):
    return np.array([[r[k] for k in AXES] for r in rows], dtype=float)


def gravity_unit_vector(arr):
    """Mean acceleration direction of a still window (unit vector)."""
    mean_acc = np.mean(arr[:, :3], axis=0)
    norm = float(np.linalg.norm(mean_acc))
    if norm < 1e-6:
        return np.array([0.0, 0.0, 1.0])
    return mean_acc / norm


def orientation(arr, ref_vec):
    g = gravity_unit_vector(arr)
    pitch = math.degrees(math.atan2(-g[0], math.sqrt(g[1] ** 2 + g[2] ** 2)))
    roll = math.degrees(math.atan2(g[1], g[2]))
    ref = np.asarray(ref_vec, dtype=float)
    acc = arr[:, :3]
    norms = np.linalg.norm(acc, axis=1)
    norms[norms < 1e-6] = 1e-6
    cosines = np.clip((acc @ ref) / norms, -1.0, 1.0)
    tilt = np.degrees(np.arccos(cosines))
    return pitch, roll, g, float(np.mean(tilt)), float(np.std(tilt))


def frequency_features(signal):
    x = signal - np.mean(signal)
    if np.std(x) < 1e-6:
        return 0.0, 0.0
    spectrum = np.abs(np.fft.rfft(x * np.hanning(len(x)))) ** 2
    freqs = np.fft.rfftfreq(len(x), d=1.0 / SAMPLE_RATE_HZ)
    valid = (freqs >= 0.5) & (freqs <= 5.0)
    if not np.any(valid):
        return 0.0, 0.0
    dom = float(freqs[valid][np.argmax(spectrum[valid])])
    gait = (freqs >= 0.5) & (freqs <= 3.0)
    total = float(np.sum(spectrum[1:])) or 1e-9
    return dom, float(np.sum(spectrum[gait]) / total)


def extract_features(rows, ref_vec):
    """Return a feature list matching FEATURE_NAMES. ref_vec = calibrated standing gravity."""
    arr = rows_to_array(rows)
    feats = []
    for i in range(6):
        v = arr[:, i]
        feats.extend([
            float(np.mean(v)), float(np.std(v)),
            float(np.min(v)), float(np.max(v)),
            float(np.sqrt(np.mean(v * v))),
        ])

    acc_mag = np.linalg.norm(arr[:, :3], axis=1)
    gyro_mag = np.linalg.norm(arr[:, 3:], axis=1)
    dynamic = acc_mag - np.mean(acc_mag)

    feats.extend([
        float(np.mean(acc_mag)), float(np.std(acc_mag)),
        float(np.min(acc_mag)), float(np.max(acc_mag)),
        float(np.mean(gyro_mag)), float(np.std(gyro_mag)),
        float(np.max(gyro_mag)), float(np.std(dynamic)),
        float(np.max(np.abs(dynamic))),
        _corr(arr[:, 0], arr[:, 1]), _corr(arr[:, 0], arr[:, 2]),
        _corr(arr[:, 1], arr[:, 2]),
    ])

    pitch, roll, g, tilt_mean, tilt_std = orientation(arr, ref_vec)
    feats.extend([pitch, roll, float(g[0]), float(g[1]), float(g[2]), tilt_mean, tilt_std])

    dom, gait_ratio = frequency_features(acc_mag)
    feats.extend([dom, gait_ratio])
    return feats


class StepDetector:
    """Streaming step detector, fed one sample at a time (50 Hz).

    A step is a local maximum of the low-passed dynamic acceleration magnitude that:
      * exceeds an adaptive threshold (fraction of recent step peaks, with a floor),
      * coincides with leg rotation (gyro magnitude) - a vibration motor shakes the
        sensor but barely rotates it, so this rejects most motor-induced false steps,
      * is at least MIN_INTERVAL_S after the previous step (max ~4 steps/s).
    When the ESP32 reports the vibration motor is on, thresholds are raised.
    """

    MIN_INTERVAL_S = 0.25
    MIN_PEAK = 1.0            # m/s^2 (dynamic, low-passed)
    MIN_PEAK_VIBE = 1.6
    MIN_GYRO = 20.0           # deg/s
    MIN_GYRO_VIBE = 35.0
    PEAK_FRACTION = 0.4

    def __init__(self):
        self.gravity = None
        self.lp = 0.0
        self.prev_lp = 0.0
        self.rising = False
        self.gyro_lp = 0.0
        self.peak_avg = 0.0
        self.last_step_t = -1e9
        self.recent_steps = deque(maxlen=16)

    def recent_step_count(self, now: float, window_s: float = 2.6) -> int:
        """Return count of detected steps within `[now - window_s, now]`."""
        return sum(1 for ts in self.recent_steps if (now - window_s) <= ts <= (now + 0.05))

    def update(self, t, ax, ay, az, gx, gy, gz, vibe=False):
        """Return True if a step is detected at this sample. t in seconds."""
        mag = math.sqrt(ax * ax + ay * ay + az * az)
        gyro = math.sqrt(gx * gx + gy * gy + gz * gz)
        if self.gravity is None:
            self.gravity = mag
        self.gravity += 0.02 * (mag - self.gravity)          # ~1 s gravity tracker
        dyn = mag - self.gravity
        self.prev_lp = self.lp
        self.lp += 0.35 * (dyn - self.lp)                     # ~4-5 Hz low-pass
        self.gyro_lp = max(gyro, self.gyro_lp * 0.9)          # peak-hold with decay

        # Let the adaptive peak level decay when no steps for a while.
        if t - self.last_step_t > 2.0:
            self.peak_avg *= 0.995

        step = False
        if self.lp > self.prev_lp:
            self.rising = True
        elif self.rising and self.lp < self.prev_lp:
            self.rising = False
            peak = self.prev_lp
            floor = self.MIN_PEAK_VIBE if vibe else self.MIN_PEAK
            gyro_min = self.MIN_GYRO_VIBE if vibe else self.MIN_GYRO
            threshold = max(floor, self.PEAK_FRACTION * self.peak_avg)
            if (peak > threshold and self.gyro_lp > gyro_min
                    and t - self.last_step_t >= self.MIN_INTERVAL_S):
                self.last_step_t = t
                self.recent_steps.append(t)
                self.peak_avg = peak if self.peak_avg == 0 else 0.8 * self.peak_avg + 0.2 * peak
                step = True
        return step
