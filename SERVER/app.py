"""Smart Break V3 backend.

Provides:
- Real-time 50 Hz IMU ingestion (USB Serial, Wi-Fi UDP, or Showcase Demo Simulator)
- 51-feature window extraction + RandomForest activity classification (+ rule fallback)
- Streaming step detection with vibration-motor filtering and relaxed transition flush
- Server Policy Engine (profiles, custom thresholds, NOT_WORN pause, tiered physical recovery
  with auto-mute on standing/walking, anti-cheat grace timer, and disciplined snooze quota)
- Role-based User & Admin session security with rate limiting and optional Admin PIN verification
- Atomic dataset/settings persistence and thread-offloaded CSV/ML APIs
"""
import asyncio
import csv
import hashlib
import hmac
import json
import math
import os
import secrets
import sys
import threading
import time
from collections import deque
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from pathlib import Path

if not __package__:
    _root = str(Path(__file__).resolve().parent.parent)
    if _root not in sys.path:
        sys.path.insert(0, _root)

import joblib
import numpy as np
from fastapi import Body, FastAPI, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles

from SERVER.audio_guard import audio_guard
from SERVER.features import FEATURE_NAMES, FEATURE_VERSION, StepDetector, extract_features, rows_to_array
from SERVER.notifier import desktop_notifier
from SERVER.simulator import ImuSimulator, VALID_POSTURES
from SERVER.train_model import TrainingError, compute_diagnostics, train as run_training
from SERVER.transport import make_transport
from SERVER.user_auth import (
    AuthValidationError,
    GUEST_ID_COOKIE,
    GUEST_MODE_COOKIE,
    USER_PREF_KEYS,
    USER_SESSION_COOKIE,
    UserAuthStore,
)

BASE = Path(__file__).resolve().parent.parent
WEB_DIR = BASE / "WEB"
DATA_DIR = BASE / "DATA"
MODEL_DIR = BASE / "models"
DATA_DIR.mkdir(exist_ok=True)
MODEL_DIR.mkdir(exist_ok=True)
user_auth = UserAuthStore(DATA_DIR)

TRANSPORT_KIND = os.getenv("SB_TRANSPORT", "udp")
SERIAL_PORT = os.getenv("SB_PORT", "COM10")
UDP_PORT = int(os.getenv("SB_UDP_PORT", "5005"))
ENV_ADMIN_PIN = os.getenv("SB_ADMIN_PIN", "").strip()
ENV_ADMIN_PASSWORD = os.getenv("SB_ADMIN_PASSWORD", "").strip()
DEFAULT_ADMIN_PASSWORD = "admin123"
ADMIN_SESSION_COOKIE = "sb_admin_session"
ADMIN_SESSION_TTL = 24 * 3600
admin_sessions: dict[str, float] = {}
admin_sessions_lock = threading.Lock()
AUTH_RATE_MAX_FAILS = 5
AUTH_RATE_WINDOW_SEC = 300.0
auth_failures: dict[tuple[str, str], list[float]] = {}
auth_failures_lock = threading.Lock()

MODEL_PATH = MODEL_DIR / "activity_model.joblib"
CALIBRATION_PATH = MODEL_DIR / "calibration.json"
DATASET_PATH = DATA_DIR / "training_features.csv"
LOG_PATH = DATA_DIR / "activity_log.csv"
HISTORY_DIR = DATA_DIR / "history"
HISTORY_DIR.mkdir(exist_ok=True)
SETTINGS_PATH = DATA_DIR / "settings.json"

DATASET_COLUMNS = FEATURE_NAMES + ["label", "session_id", "window_ts"]
LOG_COLUMNS = ["timestamp", "event", "activity", "confidence", "sitting_seconds",
               "steps_total", "alert_level", "detail"]
LABELS = ("STANDING", "SITTING", "WALKING", "NOT_WORN")

WINDOW_SAMPLES = 100      # 2 s at 50 Hz
HOP_SAMPLES = 50          # classify every 1 s (50% overlap)
CONFIDENCE_THRESHOLD = 0.60
VOTES_TO_SWITCH = 2       # consecutive agreeing windows needed to change activity
PENDING_STEP_MAX_AGE = 8.0
LIVE_DECIMATION = 2       # 25 points/s to the browser

POLICY_PROFILES = {
    "standard_office": {
        "name_en": "Standard Office (30 / 45 / 60 min)",
        "name_vi": "Văn phòng chuẩn (30 / 45 / 60 phút)",
        "lvl1_sec": 1800,
        "lvl2_sec": 2700,
        "lvl3_sec": 3600,
        "enforcement": "gentle_modal",
        "max_snoozes": 2,
        "lvl1_break_sec": 60,
        "lvl2_break_sec": 90,
        "lvl2_break_steps": 10,
        "lvl3_break_sec": 120,
        "lvl3_break_steps": 20,
        "pause_on_not_worn": True,
        "sound_enabled": True,
        "hardware_alert_sync": True,
        "snooze_minutes": 5,
    },
    "pomodoro": {
        "name_en": "Pomodoro Ergonomic (20 / 25 / 30 min)",
        "name_vi": "Pomodoro Công thái học (20 / 25 / 30 phút)",
        "lvl1_sec": 1200,
        "lvl2_sec": 1500,
        "lvl3_sec": 1800,
        "enforcement": "gentle_modal",
        "max_snoozes": 2,
        "lvl1_break_sec": 60,
        "lvl2_break_sec": 90,
        "lvl2_break_steps": 10,
        "lvl3_break_sec": 120,
        "lvl3_break_steps": 20,
        "pause_on_not_worn": True,
        "sound_enabled": True,
        "hardware_alert_sync": True,
        "snooze_minutes": 5,
    },
    "strict_focus": {
        "name_en": "Strict Focus Lockdown (25 / 35 / 45 min)",
        "name_vi": "Tập trung nghiêm ngặt (25 / 35 / 45 phút)",
        "lvl1_sec": 1500,
        "lvl2_sec": 2100,
        "lvl3_sec": 2700,
        "enforcement": "lockdown",
        "max_snoozes": 1,
        "lvl1_break_sec": 60,
        "lvl2_break_sec": 90,
        "lvl2_break_steps": 10,
        "lvl3_break_sec": 120,
        "lvl3_break_steps": 20,
        "pause_on_not_worn": True,
        "sound_enabled": True,
        "hardware_alert_sync": True,
        "snooze_minutes": 5,
    },
    "showcase_demo": {
        "name_en": "Showcase / Bench Demo (10 / 15 / 20 s)",
        "name_vi": "Trình diễn nhanh (10 / 15 / 20 giây)",
        "lvl1_sec": 10,
        "lvl2_sec": 15,
        "lvl3_sec": 20,
        "enforcement": "gentle_modal",
        "max_snoozes": 1,
        "lvl1_break_sec": 5,
        "lvl2_break_sec": 8,
        "lvl2_break_steps": 3,
        "lvl3_break_sec": 20,
        "lvl3_break_steps": 5,
        "pause_on_not_worn": True,
        "sound_enabled": True,
        "hardware_alert_sync": True,
        "snooze_minutes": 1,
    },
    "custom": {
        "name_en": "Custom Policy",
        "name_vi": "Chính sách tùy chỉnh",
    },
}

DEFAULT_SETTINGS = {
    "profile": "standard_office",
    "lvl1_sec": 1800,
    "lvl2_sec": 2700,
    "lvl3_sec": 3600,
    "enforcement": "gentle_modal",       # passive_banner | gentle_modal | lockdown
    "max_snoozes": 2,
    "lvl1_break_sec": 60,
    "lvl2_break_sec": 90,
    "lvl2_break_steps": 10,
    "lvl3_break_sec": 120,
    "lvl3_break_steps": 20,
    "pause_on_not_worn": True,
    "sound_enabled": True,
    "force_system_volume": True,
    "desktop_notifications_enabled": True,
    "alarm_volume_pct": 100,
    "hardware_alert_sync": True,
    "snooze_minutes": 5,
    "rule_fallback_enabled": True,
    "admin_pin_enabled": bool(ENV_ADMIN_PIN),
    "admin_pin_salt": "",
    "admin_pin_hash": "",
    "admin_password_salt": "",
    "admin_password_hash": "",
    "transport_kind": TRANSPORT_KIND.lower(),
    "serial_port": SERIAL_PORT,
    "udp_port": UDP_PORT,
}

VALID_ENFORCEMENTS = ("passive_banner", "gentle_modal", "lockdown")
RECOVERY_SIT_GRACE_SEC = 5.0

state_lock = threading.Lock()
transport_lock = threading.Lock()
dataset_lock = threading.Lock()
log_lock = threading.Lock()
settings_lock = threading.Lock()
challenge_lock = threading.Lock()
pipeline_lock = threading.RLock()

settings = dict(DEFAULT_SETTINGS)

state = {
    "connected": False,
    "demo_mode": False,
    "transport": TRANSPORT_KIND.upper(),
    "transport_kind": TRANSPORT_KIND.lower(),
    "serial_port": SERIAL_PORT,
    "udp_port": UDP_PORT,
    "activity": "UNKNOWN",
    "raw_activity": "UNKNOWN",
    "confidence": 0.0,
    "probabilities": {},
    "inference_mode": "none",
    "sitting_seconds": 0,
    "not_worn_seconds": 0,
    "steps_total": 0,
    "steps_since_reset": 0,
    "steps_detected": 0,
    "alert_level": 0,
    "alert": False,
    "lockdown_suspended": False,
    "snooze_remaining_sec": 0,
    "snooze_used": 0,
    "snooze_max": 2,
    "snooze_remaining_count": 2,
    "recovery_active": False,
    "recovery_seconds": 0,
    "recovery_target_sec": 60,
    "recovery_target_steps": 0,
    "recovery_grace_sec": 0,
    "vibe": False,
    "vibe_guard_active": False,
    "acc_mag": 0.0,
    "gyro_mag": 0.0,
    "actual_hz": 0.0,
    "inference_ms": 0.0,
    "packet_age_ms": None,
    "gait_band_ratio": 0.0,
    "dom_freq_hz": 0.0,
    "pitch": None,
    "roll": None,
    "tilt": None,
    "last_update": None,
    "model_loaded": False,
    "model_info": None,
    "default_admin_password": False,
    "calibrated": False,
    "calibrating": False,
    "training_rows": 0,
    "collection_label": None,
    "session_id": None,
    "training": False,
    "message": "Connect ESP32 or start Demo Simulator to monitor posture.",
    "settings": {},
}

transport = None
transport_config = {"kind": TRANSPORT_KIND.lower(), "serial_port": SERIAL_PORT, "udp_port": UDP_PORT}
transport_reconfigure_requested = False
running = True
started_mono = time.monotonic()

model = None
model_bundle = None
_diag_cache: dict = {"key": None, "data": None}
calibration_ref = None
demo_calibration_ref = np.array([0.995377, -0.016891, -0.094546], dtype=float)
calib_buffer = None
collection = None
samples = deque(maxlen=WINDOW_SAMPLES)
hop_counter = 0
sample_counter = 0
sample_ts_ring = deque(maxlen=200)
last_sample_mono = 0.0
votes = deque(maxlen=VOTES_TO_SWITCH)
step_detector = StepDetector()
pending_steps = deque()
last_raw_prediction = None
last_activity_resend = 0.0
last_esp_reset_cmd = 0.0
live_points = deque(maxlen=750)
live_seq = 0
train_lock = asyncio.Lock()

# Policy timing state
sitting_acc_float = 0.0
not_worn_acc_float = 0.0
recovery_acc_float = 0.0
recovery_sit_grace_float = 0.0
snooze_used_count = 0
last_policy_tick = time.monotonic()
snooze_until_mono = 0.0
last_connected_flag = False

# Per-account / per-guest isolated activity history tracking
active_history_owner: str | None = None
history_owner_lock = threading.Lock()

# Demo simulator
simulator = ImuSimulator()
demo_step_detector = StepDetector()


# ----------------------------------------------------------------- helpers
def atomic_write_text(path: Path, text: str) -> None:
    tmp = path.with_name(f"{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)


def atomic_write_df(path: Path, df) -> None:
    tmp = path.with_name(f"{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    df.to_csv(tmp, index=False)
    os.replace(tmp, path)


def _hash_pin(pin: str, salt: str) -> str:
    return hashlib.sha256(f"{salt}:{pin}".encode("utf-8")).hexdigest()


def verify_admin_pin(pin: str) -> bool:
    pin = (pin or "").strip()
    if not pin:
        return False
    if ENV_ADMIN_PIN:
        return hmac.compare_digest(pin, ENV_ADMIN_PIN)
    with settings_lock:
        salt = settings.get("admin_pin_salt", "")
        digest = settings.get("admin_pin_hash", "")
    if not salt or not digest:
        return False
    return hmac.compare_digest(_hash_pin(pin, salt), digest)


def verify_admin_password(password: str) -> bool:
    password = (password or "").strip()
    if not password:
        return False
    if ENV_ADMIN_PASSWORD:
        return hmac.compare_digest(password, ENV_ADMIN_PASSWORD)
    with settings_lock:
        salt = settings.get("admin_password_salt", "")
        digest = settings.get("admin_password_hash", "")
    if salt and digest:
        return hmac.compare_digest(_hash_pin(password, salt), digest)
    return hmac.compare_digest(password, DEFAULT_ADMIN_PASSWORD)


def is_default_admin_password_active() -> bool:
    if ENV_ADMIN_PASSWORD:
        return False
    with settings_lock:
        return not (settings.get("admin_password_salt") and settings.get("admin_password_hash"))


def create_admin_session() -> str:
    now = time.monotonic()
    token = secrets.token_urlsafe(32)
    with admin_sessions_lock:
        expired = [k for k, exp in admin_sessions.items() if exp <= now]
        for k in expired:
            admin_sessions.pop(k, None)
        admin_sessions[token] = now + ADMIN_SESSION_TTL
    return token


def is_admin_authenticated(request: Request) -> bool:
    token = request.cookies.get(ADMIN_SESSION_COOKIE, "")
    if not token:
        return False
    now = time.monotonic()
    with admin_sessions_lock:
        exp = admin_sessions.get(token)
        if exp is None or exp <= now:
            admin_sessions.pop(token, None)
            return False
        return True


def revoke_admin_session(token: str) -> None:
    if not token:
        return
    with admin_sessions_lock:
        admin_sessions.pop(token, None)


def _client_ip(request: Request) -> str:
    host = request.client.host if request.client else "unknown"
    if host in ("127.0.0.1", "::1", "localhost"):
        cf_ip = request.headers.get("cf-connecting-ip", "").strip()
        if cf_ip:
            return cf_ip[:64]
    return host


def _is_rate_limited(scope: str, ip: str) -> int:
    now = time.monotonic()
    cutoff = now - AUTH_RATE_WINDOW_SEC
    key = (scope, ip)
    with auth_failures_lock:
        recent = [ts for ts in auth_failures.get(key, []) if ts > cutoff]
        if recent:
            auth_failures[key] = recent
        else:
            auth_failures.pop(key, None)
        if len(recent) >= AUTH_RATE_MAX_FAILS:
            retry_after = max(1, int(math.ceil(recent[0] + AUTH_RATE_WINDOW_SEC - now)))
            return retry_after
    return 0


def _record_auth_failure(scope: str, ip: str) -> None:
    now = time.monotonic()
    cutoff = now - AUTH_RATE_WINDOW_SEC
    key = (scope, ip)
    with auth_failures_lock:
        recent = [ts for ts in auth_failures.get(key, []) if ts > cutoff]
        recent.append(now)
        auth_failures[key] = recent


def _clear_auth_failures(scope: str, ip: str) -> None:
    with auth_failures_lock:
        auth_failures.pop((scope, ip), None)


def sanitize_settings(raw_s: dict) -> dict:
    has_pin = bool(ENV_ADMIN_PIN or (raw_s.get("admin_pin_salt") and raw_s.get("admin_pin_hash")))
    return {
        "profile": raw_s["profile"],
        "lvl1_sec": int(raw_s["lvl1_sec"]),
        "lvl2_sec": int(raw_s["lvl2_sec"]),
        "lvl3_sec": int(raw_s["lvl3_sec"]),
        "enforcement": raw_s["enforcement"],
        "max_snoozes": int(raw_s.get("max_snoozes", 2)),
        "lvl1_break_sec": int(raw_s.get("lvl1_break_sec", 60)),
        "lvl2_break_sec": int(raw_s.get("lvl2_break_sec", 90)),
        "lvl2_break_steps": int(raw_s.get("lvl2_break_steps", 10)),
        "lvl3_break_sec": int(raw_s.get("lvl3_break_sec", 120)),
        "lvl3_break_steps": int(raw_s.get("lvl3_break_steps", 20)),
        "pause_on_not_worn": bool(raw_s["pause_on_not_worn"]),
        "sound_enabled": bool(raw_s["sound_enabled"]),
        "force_system_volume": bool(raw_s.get("force_system_volume", True)),
        "desktop_notifications_enabled": bool(raw_s.get("desktop_notifications_enabled", True)),
        "desktop_notifications_available": desktop_notifier.is_available(),
        "alarm_volume_pct": int(raw_s.get("alarm_volume_pct", 100)),
        "server_audio_available": audio_guard.is_available(),
        "hardware_alert_sync": bool(raw_s["hardware_alert_sync"]),
        "snooze_minutes": max(1, min(15, int(raw_s["snooze_minutes"]))),
        "rule_fallback_enabled": bool(raw_s["rule_fallback_enabled"]),
        "admin_pin_enabled": bool(raw_s["admin_pin_enabled"]) and has_pin,
        "admin_pin_configured": has_pin,
    }


def load_settings() -> None:
    global settings, transport_config
    with settings_lock:
        loaded = dict(DEFAULT_SETTINGS)
        if SETTINGS_PATH.exists():
            try:
                data = json.loads(SETTINGS_PATH.read_text(encoding="utf-8"))
                if isinstance(data, dict):
                    for k in DEFAULT_SETTINGS:
                        if k in data:
                            loaded[k] = data[k]
            except Exception:
                pass
        if ENV_ADMIN_PIN:
            loaded["admin_pin_enabled"] = True
        settings = loaded
        pub = sanitize_settings(settings)
        saved_kind = str(settings.get("transport_kind") or TRANSPORT_KIND).lower()
        if saved_kind not in ("serial", "udp"):
            saved_kind = "udp"
        saved_serial = str(settings.get("serial_port") or SERIAL_PORT).strip()
        try:
            saved_udp = int(settings.get("udp_port") or UDP_PORT)
        except (TypeError, ValueError):
            saved_udp = UDP_PORT
    if not os.getenv("SB_TRANSPORT"):
        transport_config = {
            "kind": saved_kind,
            "serial_port": saved_serial,
            "udp_port": saved_udp,
        }
    set_state(
        settings=pub,
        default_admin_password=is_default_admin_password_active(),
        snooze_max=pub["max_snoozes"],
        snooze_remaining_count=max(0, pub["max_snoozes"] - snooze_used_count),
        recovery_target_sec=pub["lvl1_break_sec"],
        recovery_target_steps=0,
        transport=f"{transport_config['kind'].upper()} {transport_config['serial_port'] if transport_config['kind'] == 'serial' else transport_config['udp_port']}",
        transport_kind=transport_config["kind"],
        serial_port=transport_config["serial_port"],
        udp_port=transport_config["udp_port"],
    )


def save_settings() -> dict:
    with settings_lock:
        payload = json.dumps(settings, indent=2)
        atomic_write_text(SETTINGS_PATH, payload)
        pub = sanitize_settings(settings)
    set_state(settings=pub)
    return pub


def set_state(**kwargs):
    with state_lock:
        state.update(kwargs)


def send_command(command: str) -> bool:
    with transport_lock:
        try:
            if transport is not None and transport.is_open():
                transport.write(command)
                return True
        except Exception as exc:
            set_state(message=f"Write error: {exc}")
    return False


def _sanitize_history_owner(owner_key: str) -> str:
    cleaned = "".join(ch for ch in str(owner_key or "") if ch.isalnum() or ch in ("_", "-"))
    return cleaned[:48] or "guest"


def _sanitize_guest_owner(guest_id: str) -> str:
    cleaned = "".join(ch for ch in str(guest_id or "") if ch.isalnum() or ch in ("_", "-"))
    if cleaned.startswith("guest_") and len(cleaned) >= 10:
        return cleaned[:40]
    return "guest"


def get_history_log_path(owner_key: str) -> Path:
    return HISTORY_DIR / f"{_sanitize_history_owner(owner_key)}.csv"


def get_active_history_owner() -> str | None:
    with history_owner_lock:
        return active_history_owner


def _today_max_steps_for_owner(owner_key: str) -> int:
    path = get_history_log_path(owner_key)
    if not path.exists():
        return 0
    today = datetime.now().date().isoformat()
    max_steps = 0
    try:
        with log_lock, path.open(encoding="utf-8") as f:
            for row in csv.DictReader(f):
                ts = row.get("timestamp", "")
                if ts.startswith(today):
                    try:
                        val = int(row.get("steps_total", 0) or 0)
                        if val > max_steps:
                            max_steps = val
                    except (TypeError, ValueError):
                        pass
    except Exception:
        return 0
    return max_steps


def _append_csv_row(path: Path, row: list) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    new_file = not path.exists()
    with path.open("a", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        if new_file:
            writer.writerow(LOG_COLUMNS)
        writer.writerow(row)


def log_event(event: str, detail: str = "", owner: str | None = None) -> None:
    with state_lock:
        row = [
            datetime.now().isoformat(timespec="seconds"),
            event,
            state["activity"],
            f"{state['confidence']:.3f}",
            state["sitting_seconds"],
            state["steps_total"],
            state["alert_level"],
            detail,
        ]
    target_owner = owner if owner is not None else get_active_history_owner()
    with log_lock:
        _append_csv_row(LOG_PATH, row)
        if target_owner:
            _append_csv_row(get_history_log_path(target_owner), row)


def _reset_live_counters_for_owner_switch(restored_steps_total: int = 0) -> None:
    """Silently reset live sitting/alert/recovery counters when switching accounts or guest sessions."""
    global sitting_acc_float, not_worn_acc_float, recovery_acc_float, recovery_sit_grace_float
    global snooze_used_count, snooze_until_mono, last_esp_reset_cmd
    with settings_lock:
        pub = sanitize_settings(settings)
    with state_lock:
        sitting_acc_float = 0.0
        not_worn_acc_float = 0.0
        recovery_acc_float = 0.0
        recovery_sit_grace_float = 0.0
        snooze_used_count = 0
        snooze_until_mono = 0.0
        req_l1, _ = _get_recovery_targets(1, pub)
        state["sitting_seconds"] = 0
        state["steps_total"] = int(max(0, restored_steps_total))
        state["steps_since_reset"] = 0
        state["alert_level"] = 0
        state["alert"] = False
        state["snooze_remaining_sec"] = 0
        state["snooze_used"] = 0
        state["snooze_max"] = int(pub.get("max_snoozes", 2))
        state["snooze_remaining_count"] = int(pub.get("max_snoozes", 2))
        state["recovery_active"] = False
        state["recovery_seconds"] = 0
        state["recovery_target_sec"] = req_l1
        state["recovery_target_steps"] = 0
        state["recovery_grace_sec"] = 0
        state["lockdown_suspended"] = False
        is_demo = bool(state["demo_mode"])
        is_conn = bool(state["connected"])
    audio_guard.disengage_alarm(reset_silence=True)
    if is_conn and not is_demo:
        send_command("RESET")
        last_esp_reset_cmd = time.monotonic()


def set_active_history_owner(new_owner: str | None, *, reset_cycle: bool = False) -> None:
    """Switch the active owner receiving hardware telemetry logs cleanly without cross-leakage."""
    global active_history_owner
    norm_new = _sanitize_history_owner(new_owner) if new_owner else None
    with history_owner_lock:
        prev_owner = active_history_owner
        if prev_owner == norm_new:
            return
        active_history_owner = norm_new

    if prev_owner:
        log_event("session_pause", f"switched_to={norm_new or 'none'}", owner=prev_owner)

    if reset_cycle:
        restored = _today_max_steps_for_owner(norm_new) if norm_new else 0
        _reset_live_counters_for_owner_switch(restored_steps_total=restored)

    if norm_new:
        with state_lock:
            is_live = bool(state["connected"] or state["demo_mode"])
            cur_act = state["activity"]
        if is_live and cur_act in LABELS:
            log_event("activity_change", cur_act, owner=norm_new)


def ensure_active_history_owner(owner_key: str | None) -> None:
    """Bind owner if no active owner is currently set (e.g., right after server restart)."""
    if not owner_key:
        return
    if get_active_history_owner() is None:
        set_active_history_owner(owner_key, reset_cycle=False)


def resolve_request_history_owner(conn) -> tuple[str, str]:
    """Return (owner_key, filename_label) strictly isolated per user account or guest session."""
    user = get_current_user(conn)
    if user:
        return f"user_{user['id']}", str(user.get("username") or f"user_{user['id']}")
    if conn.cookies.get(GUEST_MODE_COOKIE) == "1":
        g_owner = _sanitize_guest_owner(conn.cookies.get(GUEST_ID_COOKIE, ""))
        return g_owner, "guest"
    cur_active = get_active_history_owner()
    if cur_active:
        return cur_active, cur_active
    return "admin", "admin"


def load_model():
    global model, model_bundle, _diag_cache
    model = None
    model_bundle = None
    _diag_cache = {"key": None, "data": None}
    if not MODEL_PATH.exists():
        set_state(model_loaded=False, model_info=None)
        return
    try:
        bundle = joblib.load(MODEL_PATH)
        if not isinstance(bundle, dict) or bundle.get("feature_names") != FEATURE_NAMES:
            set_state(
                model_loaded=False,
                model_info=None,
                message="Saved model is from an older feature version. Re-collect data and retrain.",
            )
            return
        model = bundle["model"]
        model_bundle = bundle
        set_state(
            model_loaded=True,
            message="ML model loaded.",
            model_info={
                "trained_at": bundle.get("trained_at"),
                "accuracy": bundle.get("accuracy"),
                "macro_f1": bundle.get("macro_f1"),
                "evaluation": bundle.get("evaluation"),
            },
        )
    except Exception as exc:
        set_state(model_loaded=False, model_info=None, message=f"Model load error: {exc}")


def load_calibration():
    global calibration_ref
    if CALIBRATION_PATH.exists():
        try:
            data = json.loads(CALIBRATION_PATH.read_text(encoding="utf-8"))
            calibration_ref = np.array(data["ref"], dtype=float)
            set_state(calibrated=True)
        except Exception:
            calibration_ref = None


def count_dataset_rows() -> int:
    if not DATASET_PATH.exists():
        return 0
    with DATASET_PATH.open(encoding="utf-8") as f:
        return max(0, sum(1 for _ in f) - 1)


def check_dataset_schema():
    """Move an incompatible (older version) dataset aside instead of mixing schemas."""
    if not DATASET_PATH.exists():
        return
    with DATASET_PATH.open(encoding="utf-8") as f:
        header = f.readline().strip().split(",")
    if header != DATASET_COLUMNS:
        legacy = DATASET_PATH.parent / f"training_features_legacy_{datetime.now():%Y%m%d_%H%M%S}.csv"
        DATASET_PATH.rename(legacy)
        set_state(message=f"Old dataset format moved to {legacy.name}. Please re-collect data.")


def append_training_row(features, label, session_id):
    with dataset_lock:
        new_file = not DATASET_PATH.exists()
        with DATASET_PATH.open("a", newline="", encoding="utf-8") as f:
            writer = csv.writer(f)
            if new_file:
                writer.writerow(DATASET_COLUMNS)
            writer.writerow(features + [label, session_id, f"{time.time():.3f}"])
    with state_lock:
        state["training_rows"] += 1


# ----------------------------------------------------------------- policy engine
def compute_alert_level(sitting_sec: int, pub_settings: dict) -> int:
    if sitting_sec >= pub_settings["lvl3_sec"]:
        return 3
    if sitting_sec >= pub_settings["lvl2_sec"]:
        return 2
    if sitting_sec >= pub_settings["lvl1_sec"]:
        return 1
    return 0


def _desired_esp_activity(stable_activity: str, pub_settings: dict) -> str:
    if stable_activity == "NOT_WORN" and pub_settings.get("pause_on_not_worn", True):
        return "UNKNOWN"
    return stable_activity


def _get_recovery_targets(alert_level: int, pub_settings: dict) -> tuple[int, int]:
    """Return required (stand_seconds, min_steps) to reset sitting timer for a given alert level."""
    if pub_settings.get("profile") == "showcase_demo":
        if alert_level >= 3:
            return int(pub_settings.get("lvl3_break_sec", 20)), int(pub_settings.get("lvl3_break_steps", 5))
        if alert_level == 2:
            return int(pub_settings.get("lvl2_break_sec", 8)), int(pub_settings.get("lvl2_break_steps", 3))
        return int(pub_settings.get("lvl1_break_sec", 5)), 0
    if alert_level >= 3:
        return max(10, int(pub_settings.get("lvl3_break_sec", 120))), max(1, int(pub_settings.get("lvl3_break_steps", 20)))
    if alert_level == 2:
        return max(5, int(pub_settings.get("lvl2_break_sec", 90))), max(0, int(pub_settings.get("lvl2_break_steps", 10)))
    return max(5, int(pub_settings.get("lvl1_break_sec", 60))), 0


def _format_sync_cmd(
    sit_sec: int,
    hw_lvl: int,
    pub: dict,
    rec_sec: int,
    rec_target_sec: int,
    rec_steps: int,
    rec_target_steps: int,
) -> str:
    return (
        f"SYNC,{int(sit_sec)},{int(hw_lvl)},{pub['lvl1_sec']},{pub['lvl2_sec']},{pub['lvl3_sec']},"
        f"{int(rec_sec)},{int(rec_target_sec)},{int(rec_steps)},{int(rec_target_steps)}"
    )


def evaluate_policy_tick(force_advance: float = 0.0) -> None:
    """Update sitting, recovery, grace & alert timers using monotonic clock & policy."""
    global sitting_acc_float, not_worn_acc_float, recovery_acc_float, recovery_sit_grace_float, last_policy_tick
    now = time.monotonic()
    dt = max(0.0, min(2.0, now - last_policy_tick)) + max(0.0, float(force_advance))
    last_policy_tick = now

    with settings_lock:
        pub = sanitize_settings(settings)

    alert_changed_to = None
    esp_cmd = None
    completed_break_detail = None
    sync_payload = None

    with state_lock:
        active = bool(state["connected"] or state["demo_mode"])
        act = state["activity"]
        old_level = state["alert_level"]
        old_recovery_active = bool(state["recovery_active"])
        snoozed = now < snooze_until_mono
        snooze_rem = int(math.ceil(snooze_until_mono - now)) if snoozed else 0
        state["snooze_remaining_sec"] = snooze_rem
        max_snz = int(pub.get("max_snoozes", 2))
        state["snooze_used"] = snooze_used_count
        state["snooze_max"] = max_snz
        state["snooze_remaining_count"] = max(0, max_snz - snooze_used_count)

        if active:
            state["lockdown_suspended"] = False
            if act == "SITTING" and not snoozed:
                sitting_acc_float += dt
            elif act == "NOT_WORN":
                if pub["pause_on_not_worn"]:
                    not_worn_acc_float += dt
                elif not snoozed:
                    sitting_acc_float += dt

            state["sitting_seconds"] = int(sitting_acc_float)
            state["not_worn_seconds"] = int(not_worn_acc_float)
            new_level = 0 if snoozed else compute_alert_level(state["sitting_seconds"], pub)
            state["alert_level"] = new_level
            state["alert"] = new_level >= 1
            if new_level != old_level:
                alert_changed_to = new_level

            req_sec, req_steps = _get_recovery_targets(new_level, pub)
            state["recovery_target_sec"] = req_sec
            state["recovery_target_steps"] = req_steps

            has_sit_to_recover = (state["sitting_seconds"] > 0) or (new_level >= 1)
            if has_sit_to_recover and act in ("STANDING", "WALKING"):
                # Active recovery: silence alarms immediately while tracking physical rest/steps
                state["recovery_active"] = True
                recovery_sit_grace_float = 0.0
                state["recovery_grace_sec"] = 0
                recovery_acc_float += dt
                state["recovery_seconds"] = int(recovery_acc_float)
                if state["recovery_seconds"] >= req_sec and state["steps_since_reset"] >= req_steps:
                    completed_break_detail = f"lvl{new_level}_{state['recovery_seconds']}s_{state['steps_since_reset']}steps"
            else:
                state["recovery_active"] = False
                has_incomplete_recovery = (recovery_acc_float > 0.0) or (state["steps_since_reset"] > 0)
                if has_incomplete_recovery and act == "SITTING":
                    recovery_sit_grace_float += dt
                    state["recovery_grace_sec"] = int(math.ceil(max(0.0, RECOVERY_SIT_GRACE_SEC - recovery_sit_grace_float)))
                    if recovery_sit_grace_float > RECOVERY_SIT_GRACE_SEC:
                        recovery_acc_float = 0.0
                        recovery_sit_grace_float = 0.0
                        state["recovery_seconds"] = 0
                        state["recovery_grace_sec"] = 0
                        state["steps_since_reset"] = 0
                elif not has_incomplete_recovery:
                    recovery_sit_grace_float = 0.0
                    state["recovery_grace_sec"] = 0
        else:
            state["recovery_active"] = False
            if state["alert_level"] >= 3 or state["alert"]:
                state["lockdown_suspended"] = True
                state["alert_level"] = 0
                state["alert"] = False
                if old_level != 0:
                    alert_changed_to = 0

        if (
            act == "NOT_WORN"
            and pub["pause_on_not_worn"]
            and state["connected"]
            and not state["demo_mode"]
            and not (pub["enforcement"] == "lockdown" and state["alert_level"] >= 3)
        ):
            esp_cmd = "ACTIVITY,UNKNOWN"

        rec_active_now = bool(state["recovery_active"])
        should_force_audio = (
            active
            and state["alert_level"] >= 3
            and not state["lockdown_suspended"]
            and not rec_active_now
            and pub["sound_enabled"]
            and pub["force_system_volume"]
        )
        cur_alert_lvl = state["alert_level"]
        cur_sit_sec = state["sitting_seconds"]
        cur_rec_sec = state["recovery_seconds"]
        cur_rec_tsec = state["recovery_target_sec"]
        cur_rec_steps = state["steps_since_reset"]
        cur_rec_tsteps = state["recovery_target_steps"]
        is_hw_conn = bool(state["connected"] and not state["demo_mode"])
        if is_hw_conn and (alert_changed_to is not None or rec_active_now != old_recovery_active):
            hw_lvl = 0 if (snoozed or rec_active_now or not pub["hardware_alert_sync"]) else int(cur_alert_lvl)
            sync_payload = _format_sync_cmd(
                cur_sit_sec, hw_lvl, pub, cur_rec_sec, cur_rec_tsec, cur_rec_steps, cur_rec_tsteps
            )

    if completed_break_detail:
        perform_break_reset("break_confirmed", completed_break_detail)
        return

    if should_force_audio:
        audio_guard.engage_alarm(target_volume_pct=pub["alarm_volume_pct"], play_server_siren=True)
    else:
        audio_guard.disengage_alarm(reset_silence=(cur_alert_lvl < 3))

    if esp_cmd:
        send_command(esp_cmd)
    if sync_payload:
        send_command(sync_payload)
    if alert_changed_to is not None:
        log_event("alert_level", str(alert_changed_to))
        if pub.get("desktop_notifications_enabled", True) and alert_changed_to in (1, 2, 3):
            mins_txt = f"{cur_sit_sec // 60} phút" if cur_sit_sec >= 60 else f"{cur_sit_sec} giây"
            req_sec, req_steps = _get_recovery_targets(alert_changed_to, pub)
            goal_txt = f"Đứng vận động {req_sec} giây" + (f" & đi {req_steps} bước" if req_steps > 0 else "")
            if alert_changed_to == 1:
                desktop_notifier.notify(
                    "SmartBreak V3 - Nhắc nghỉ nhẹ (Mức 1)",
                    f"Bạn đã ngồi liên tục {mins_txt}. {goal_txt} để hoàn tất nghỉ ngơi nhé!",
                    category="alert_lvl_1",
                    cooldown_sec=15.0,
                )
            elif alert_changed_to == 2:
                desktop_notifier.notify(
                    "SmartBreak V3 - Cảnh báo ngồi lâu (Mức 2)",
                    f"Đã ngồi {mins_txt}! {goal_txt} để bảo vệ cột sống.",
                    category="alert_lvl_2",
                    cooldown_sec=15.0,
                )
            else:
                desktop_notifier.notify(
                    "SmartBreak V3 - Bắt buộc nghỉ vận động (Mức 3)",
                    f"Bạn đã ngồi {mins_txt}! {goal_txt} để mở khóa hệ thống.",
                    category="alert_lvl_3",
                    cooldown_sec=15.0,
                    urgent=True,
                )


def perform_break_reset(event_name: str, detail: str = "") -> dict:
    """Reset sitting timer, recovery progress, snooze quota, alert level, and notify ESP32."""
    global sitting_acc_float, recovery_acc_float, recovery_sit_grace_float, snooze_used_count, snooze_until_mono, last_esp_reset_cmd
    with settings_lock:
        pub = sanitize_settings(settings)
    with state_lock:
        old_level = state["alert_level"]
        sitting_acc_float = 0.0
        recovery_acc_float = 0.0
        recovery_sit_grace_float = 0.0
        snooze_used_count = 0
        snooze_until_mono = 0.0
        req_l1, _ = _get_recovery_targets(1, pub)
        state["sitting_seconds"] = 0
        state["steps_since_reset"] = 0
        state["alert_level"] = 0
        state["alert"] = False
        state["snooze_remaining_sec"] = 0
        state["snooze_used"] = 0
        state["snooze_max"] = int(pub.get("max_snoozes", 2))
        state["snooze_remaining_count"] = int(pub.get("max_snoozes", 2))
        state["recovery_active"] = False
        state["recovery_seconds"] = 0
        state["recovery_target_sec"] = req_l1
        state["recovery_target_steps"] = 0
        state["recovery_grace_sec"] = 0
        state["lockdown_suspended"] = False
        is_demo = bool(state["demo_mode"])
        is_conn = bool(state["connected"])
    audio_guard.disengage_alarm(reset_silence=True)
    hw_sent = False
    if is_conn and not is_demo:
        hw_sent = send_command("RESET")
        last_esp_reset_cmd = time.monotonic()
    if old_level != 0:
        log_event("alert_level", "0")
    log_event(event_name, detail)
    if pub.get("desktop_notifications_enabled", True) and event_name == "break_confirmed" and old_level >= 1:
        desktop_notifier.notify(
            "SmartBreak V3 - Hoàn thành nghỉ ngơi",
            "Tuyệt vời! Bạn đã hoàn thành vận động và đồng hồ ngồi đã được đặt lại.",
            category="break_done",
            cooldown_sec=5.0,
        )
    return {"hardware_sent": hw_sent, "demo_mode": is_demo}


# ----------------------------------------------------------------- signal path
def set_stable_activity(activity: str):
    with settings_lock:
        pub = sanitize_settings(settings)
    with state_lock:
        prev = state["activity"]
        state["activity"] = activity
        is_demo = bool(state["demo_mode"])
        is_conn = bool(state["connected"])
    if is_conn and not is_demo:
        esp_act = _desired_esp_activity(activity, pub)
        send_command(f"ACTIVITY,{esp_act}")
        if activity == "NOT_WORN" and pub["pause_on_not_worn"]:
            send_command("RESET")
    if activity != prev:
        log_event("activity_change", activity)


def _register_verified_step(send_hw: bool = True) -> None:
    """Increment authoritative server step counters and forward STEP to hardware if connected."""
    with state_lock:
        is_demo = bool(state["demo_mode"])
        has_sit = (state["sitting_seconds"] > 0) or (state["alert_level"] >= 1) or bool(state["recovery_active"])
        state["steps_total"] += 1
        if has_sit:
            state["steps_since_reset"] += 1
    if send_hw and not is_demo:
        send_command("STEP")


def flush_pending_steps(now):
    flushed = 0
    while pending_steps:
        t = pending_steps.popleft()
        if now - t <= PENDING_STEP_MAX_AGE:
            flushed += 1
            _register_verified_step(send_hw=True)
    if flushed > 0:
        evaluate_policy_tick()
    return flushed


def drop_old_pending_steps(now):
    while pending_steps and now - pending_steps[0] > PENDING_STEP_MAX_AGE:
        pending_steps.popleft()


def _register_demo_step():
    """Record a confirmed step in Demo Simulator mode and evaluate recovery completion."""
    _register_verified_step(send_hw=False)
    evaluate_policy_tick()


def handle_step(now):
    with state_lock:
        state["steps_detected"] += 1
        is_demo = bool(state["demo_mode"])
        stable_act = state["activity"]
    with settings_lock:
        rule_fb = bool(settings.get("rule_fallback_enabled", True))
    if (model is None and not rule_fb) or (
        calibration_ref is None and not is_demo
    ):
        _register_verified_step(send_hw=(not is_demo))
        evaluate_policy_tick()
        return

    pending_steps.append(now)
    # Flush immediately during verified walking OR once 2+ steps within 2.5 s form real gait.
    # Avoids flushing a single sit-to-stand acceleration spike as a walking step.
    recent_burst = len(pending_steps) >= 2 and (pending_steps[-1] - pending_steps[0]) <= 2.5
    if last_raw_prediction == "WALKING" or stable_act == "WALKING" or recent_burst:
        flush_pending_steps(now)


def finish_calibration(rows):
    global calibration_ref, calib_buffer
    calib_buffer = None
    arr = rows_to_array(rows)
    acc_mag = np.linalg.norm(arr[:, :3], axis=1)
    gyro_mag = np.linalg.norm(arr[:, 3:], axis=1)
    if np.mean(gyro_mag) > 15 or np.std(acc_mag) > 0.6:
        set_state(calibrating=False, message="Calibration failed: please stand completely still and retry.")
        return
    mean_acc = np.mean(arr[:, :3], axis=0)
    calibration_ref = mean_acc / np.linalg.norm(mean_acc)
    atomic_write_text(
        CALIBRATION_PATH,
        json.dumps({
            "ref": calibration_ref.tolist(),
            "at": datetime.now().isoformat(timespec="seconds"),
        }),
    )
    set_state(calibrating=False, calibrated=True, message="Calibration saved (standing reference).")
    log_event("calibration", ",".join(f"{v:.3f}" for v in calibration_ref))


def _rule_based_classify(features: list[float]) -> tuple[str, float, dict]:
    idx = {name: i for i, name in enumerate(FEATURE_NAMES)}
    tilt = features[idx["tilt_ref_mean_deg"]]
    acc_std = features[idx["acc_mag_std"]]
    gyro_mean = features[idx["gyro_mag_mean"]]
    gait_ratio = features[idx["acc_gait_band_ratio"]]

    if acc_std > 0.55 and gyro_mean > 20.0 and gait_ratio > 0.22:
        raw, conf = "WALKING", 0.78
    elif acc_std < 0.03 and gyro_mean < 2.2:
        raw, conf = "NOT_WORN", 0.75
    elif tilt >= 35.0:
        raw, conf = "SITTING", 0.74
    else:
        raw, conf = "STANDING", 0.74

    probs = {k: (conf if k == raw else round((1.0 - conf) / 3.0, 3)) for k in LABELS}
    return raw, conf, probs


def _tail_kinematics(rows, active_ref) -> tuple[float, float, float]:
    """Compute upright tilt, acc std, and mean gyro on the trailing 0.8 s (40 samples)."""
    tail = rows[-40:] if len(rows) >= 40 else rows
    arr = rows_to_array(tail)
    acc_mag = np.linalg.norm(arr[:, :3], axis=1)
    gyro_mag = np.linalg.norm(arr[:, 3:], axis=1)
    mean_acc = np.mean(arr[:, :3], axis=0)
    norm = float(np.linalg.norm(mean_acc))
    if norm < 1e-6:
        tail_tilt = 90.0
    else:
        cos_v = float(np.clip(np.dot(mean_acc / norm, np.asarray(active_ref, dtype=float)), -1.0, 1.0))
        tail_tilt = float(math.degrees(math.acos(cos_v)))
    return tail_tilt, float(np.std(acc_mag)), float(np.mean(gyro_mag))


def _reconcile_transition_and_gait(
    raw: str,
    conf: float,
    probabilities: dict[str, float],
    rows,
    active_ref,
    detector: StepDetector,
    t_now: float,
    vibe_fraction: float,
) -> tuple[str, float, dict[str, float], str | None]:
    """Separate sit-to-stand transitions and stationary upright posture from real walking."""
    probs = dict(probabilities)
    stand_p = float(probs.get("STANDING", 0.0))
    walk_p = float(probs.get("WALKING", 0.0))
    sit_p = float(probs.get("SITTING", 0.0))
    not_worn_p = float(probs.get("NOT_WORN", 0.0))

    tail_tilt, tail_acc_std, tail_gyro_mean = _tail_kinematics(rows, active_ref)
    steps_recent = detector.recent_step_count(t_now, window_s=2.6)
    steps_tail = detector.recent_step_count(t_now, window_s=0.9)
    last_step_age = t_now - detector.last_step_t

    upright_tail = tail_tilt < 35.0
    settled_tail = tail_acc_std < 0.38 and tail_gyro_mean < 16.0
    periodic_gait = steps_recent >= 2 and last_step_age <= 2.4

    # 1. Trailing 0.8 s is already upright & stationary without periodic stepping:
    # fold spurious orientation/transition WALKING probability into STANDING.
    if (
        upright_tail
        and settled_tail
        and steps_tail == 0
        and not periodic_gait
        and raw != "NOT_WORN"
        and not_worn_p < 0.40
        and (raw == "WALKING" or (stand_p + walk_p) >= max(sit_p, 0.55))
    ):
        merged_stand = min(1.0, round(stand_p + walk_p, 4))
        probs["STANDING"] = merged_stand
        probs["WALKING"] = 0.0
        raw = max(probs, key=probs.get)
        conf = float(probs[raw])

    # 2. Genuine indoor walking with 3+ recent steps and active leg motion may split RF
    # vote near calibration [0,-1,0]; promote confirmed gait only under strong cadence.
    elif (
        vibe_fraction == 0.0
        and steps_recent >= 3
        and last_step_age <= 1.2
        and tail_acc_std >= 0.50
        and tail_gyro_mean >= 18.0
        and raw in ("WALKING", "STANDING")
        and walk_p >= 0.35
    ):
        probs["WALKING"] = min(1.0, max(walk_p, round(walk_p + 0.5 * stand_p, 4)))
        probs["STANDING"] = round(max(0.0, stand_p - (probs["WALKING"] - walk_p)), 4)
        raw = "WALKING"
        conf = float(probs["WALKING"])

    accepted = raw if conf >= CONFIDENCE_THRESHOLD else None
    # 3. Never commit WALKING (live or vibrating) without verified repetitive steps.
    if accepted == "WALKING" and not periodic_gait:
        accepted = None
    return raw, conf, probs, accepted


def classify_window(rows):
    global last_raw_prediction
    now = time.monotonic()
    t_now = float(rows[-1]["_sim_t"]) if rows and rows[-1].get("_sim_t") is not None else now
    vibe_fraction = float(np.mean([1.0 if r.get("v") else 0.0 for r in rows]))

    with state_lock:
        is_demo = bool(state["demo_mode"])
    active_ref = calibration_ref if calibration_ref is not None else (demo_calibration_ref if is_demo else None)

    if active_ref is None:
        set_state(
            raw_activity="UNKNOWN",
            confidence=0.0,
            probabilities={},
            inference_mode="none",
            message="Not calibrated: press 'Calibrate (stand still)' first.",
        )
        return

    t_inf0 = time.perf_counter()
    features = extract_features(rows, active_ref)
    idx = {name: i for i, name in enumerate(FEATURE_NAMES)}
    set_state(
        pitch=features[idx["pitch_deg"]],
        roll=features[idx["roll_deg"]],
        tilt=features[idx["tilt_ref_mean_deg"]],
        gait_band_ratio=float(features[idx["acc_gait_band_ratio"]]),
        dom_freq_hz=float(features[idx["acc_dom_freq_hz"]]),
        vibe_guard_active=bool(vibe_fraction > 0.0),
    )

    # STRICT ISOLATION (SYS-04): NEVER record training data while in Demo/Simulator mode.
    if not is_demo and collection is not None and collection["fresh"] >= WINDOW_SAMPLES:
        if vibe_fraction == 0.0:
            append_training_row(features, collection["label"], collection["session_id"])

    with settings_lock:
        rule_fb = bool(settings.get("rule_fallback_enabled", True))
    if model is not None:
        try:
            proba = model.predict_proba(np.array([features]))[0]
        except Exception as exc:
            set_state(message=f"Inference error: {exc}")
            return
        best = int(np.argmax(proba))
        raw = str(model.classes_[best])
        conf = float(proba[best])
        probabilities = {str(c): float(p) for c, p in zip(model.classes_, proba)}
        inf_mode = "ml_model"
    elif rule_fb:
        raw, conf, probabilities = _rule_based_classify(features)
        inf_mode = "rule_fallback"
    else:
        set_state(inference_mode="none")
        return

    infer_ms = round((time.perf_counter() - t_inf0) * 1000.0, 2)
    detector = demo_step_detector if is_demo else step_detector
    raw, conf, probabilities, accepted = _reconcile_transition_and_gait(
        raw, conf, probabilities, rows, active_ref, detector, t_now, vibe_fraction
    )
    last_raw_prediction = raw

    if accepted:
        votes.append(accepted)
        with state_lock:
            current = state["activity"]
        if len(votes) == VOTES_TO_SWITCH and len(set(votes)) == 1 and accepted != current:
            set_stable_activity(accepted)

    if accepted == "WALKING":
        flush_pending_steps(t_now)
    else:
        drop_old_pending_steps(t_now)

    set_state(
        raw_activity=raw,
        confidence=conf,
        probabilities=probabilities,
        inference_mode=inf_mode,
        inference_ms=infer_ms,
    )


def process_sample(packet):
    global hop_counter, sample_counter, live_seq, last_sample_mono
    try:
        ax, ay, az = float(packet["ax"]), float(packet["ay"]), float(packet["az"])
        gx, gy, gz = float(packet["gx"]), float(packet["gy"]), float(packet["gz"])
    except (KeyError, TypeError, ValueError):
        return
    now = packet.get("_sim_t")
    is_warmup = now is not None
    if now is None:
        now = time.monotonic()
    vibe = bool(packet.get("v", 0))

    acc = (ax * ax + ay * ay + az * az) ** 0.5
    gyro = (gx * gx + gy * gy + gz * gz) ** 0.5

    now_mono = time.monotonic()
    if is_warmup:
        last_sample_mono = now_mono
        measured_hz = 50.0
    else:
        sample_ts_ring.append(now_mono)
        cutoff = now_mono - 2.0
        while sample_ts_ring and sample_ts_ring[0] < cutoff:
            sample_ts_ring.popleft()
        last_sample_mono = now_mono
        if len(sample_ts_ring) >= 2:
            span = max(0.5, now_mono - sample_ts_ring[0])
            measured_hz = round(len(sample_ts_ring) / span, 1)
        else:
            measured_hz = 0.0

    with pipeline_lock:
        with state_lock:
            is_demo = bool(state["demo_mode"])
            samples.append(packet)
            sample_counter += 1
            if sample_counter % LIVE_DECIMATION == 0:
                live_seq += 1
                live_points.append((live_seq, round(acc, 3), round(gyro, 2)))
            state["acc_mag"] = acc
            state["gyro_mag"] = gyro
            state["actual_hz"] = measured_hz
            state["packet_age_ms"] = 0
            state["vibe"] = vibe
            if vibe:
                state["vibe_guard_active"] = True
            if is_demo:
                state["last_update"] = datetime.now().isoformat(timespec="seconds")

        detector = demo_step_detector if is_demo else step_detector
        if detector.update(now, ax, ay, az, gx, gy, gz, vibe):
            handle_step(now)

        if not is_demo and calib_buffer is not None:
            calib_buffer.append(packet)
            if len(calib_buffer) >= WINDOW_SAMPLES:
                finish_calibration(list(calib_buffer))

        if not is_demo and collection is not None:
            collection["fresh"] += 1

        hop_counter += 1
        if len(samples) == WINDOW_SAMPLES and hop_counter >= HOP_SAMPLES:
            hop_counter = 0
            classify_window(list(samples))


def process_status(packet):
    global last_activity_resend, last_esp_reset_cmd
    with settings_lock:
        pub = sanitize_settings(settings)

    with state_lock:
        if state["demo_mode"]:
            return
        state["last_update"] = datetime.now().isoformat(timespec="seconds")
        stable = state["activity"]
        server_lvl = state["alert_level"]
        server_sit = state["sitting_seconds"]
        rec_active = bool(state["recovery_active"])
        rec_sec = int(state["recovery_seconds"])
        rec_tsec = int(state["recovery_target_sec"])
        rec_steps = int(state["steps_since_reset"])
        rec_tsteps = int(state["recovery_target_steps"])
        snoozed = time.monotonic() < snooze_until_mono

    esp_activity = packet.get("activity")
    esp_sit = int(packet.get("sitting_seconds", 0) or 0)
    esp_lvl = int(packet.get("alert_level", 0) or 0)
    now = time.monotonic()

    strict_l3_locked = (pub["enforcement"] == "lockdown" and server_lvl >= 3)
    desired = "SITTING" if (strict_l3_locked and stable == "NOT_WORN") else _desired_esp_activity(stable, pub)
    if desired != "UNKNOWN" and esp_activity != desired and now - last_activity_resend > 2.0:
        last_activity_resend = now
        send_command(f"ACTIVITY,{desired}")

    # Sync authoritative sitting seconds, alert level (0 when standing/snoozed), thresholds, & recovery progress to ESP32
    hw_lvl = 0 if (snoozed or rec_active or not pub["hardware_alert_sync"]) else int(server_lvl)
    send_command(
        _format_sync_cmd(server_sit, hw_lvl, pub, rec_sec, rec_tsec, rec_steps, rec_tsteps)
    )

    # Backwards-compatibility guard for older firmware without SYNC support:
    if hw_lvl == 0 and (esp_sit >= 8 or esp_lvl > 0) and not rec_active:
        if now - last_esp_reset_cmd > 2.0:
            last_esp_reset_cmd = now
            send_command("RESET")


# ----------------------------------------------------------------- workers
def serial_worker():
    global transport, transport_reconfigure_requested, last_connected_flag
    while running:
        with state_lock:
            is_demo = bool(state["demo_mode"])
        if is_demo:
            if last_connected_flag:
                last_connected_flag = False
            time.sleep(0.15)
            continue

        if transport_reconfigure_requested or transport is None:
            with transport_lock:
                if transport is not None:
                    try:
                        transport.close()
                    except Exception:
                        pass
                cfg = dict(transport_config)
                transport = make_transport(cfg["kind"], cfg["serial_port"], cfg["udp_port"])
                transport_reconfigure_requested = False
            set_state(
                transport=transport.name,
                transport_kind=cfg["kind"],
                serial_port=cfg["serial_port"],
                udp_port=cfg["udp_port"],
            )

        try:
            with transport_lock:
                is_open = transport.is_open()
            if not is_open:
                with transport_lock:
                    transport.open()
                set_state(message=f"Listening on {transport.name}")

            with transport_lock:
                alive = transport.is_alive()
                lines = transport.readlines()

            if alive != last_connected_flag:
                last_connected_flag = alive
                set_state(connected=alive)
                if not alive:
                    log_event("device_disconnected", "hardware_link_lost")
                    evaluate_policy_tick()
            else:
                set_state(connected=alive)

            for line in lines:
                try:
                    packet = json.loads(line)
                except json.JSONDecodeError:
                    continue
                kind = packet.get("type")
                if kind == "sample":
                    with pipeline_lock:
                        process_sample(packet)
                elif kind == "status":
                    process_status(packet)
                elif kind == "event" and packet.get("event") == "break_confirmed":
                    with state_lock:
                        can_confirm = (
                            state["sitting_seconds"] == 0
                            or (
                                state["recovery_seconds"] >= state["recovery_target_sec"]
                                and state["steps_since_reset"] >= state["recovery_target_steps"]
                            )
                        )
                    if can_confirm:
                        perform_break_reset("break_confirmed", "esp32_steps")
        except Exception as exc:
            was_conn = last_connected_flag
            last_connected_flag = False
            set_state(connected=False, message=f"Device disconnected: {exc}")
            if was_conn:
                log_event("device_disconnected", str(exc)[:80])
            evaluate_policy_tick()
            with transport_lock:
                try:
                    if transport:
                        transport.close()
                except Exception:
                    pass
            time.sleep(1.5)


def simulator_worker():
    """Streams 50 Hz synthetic IMU samples while demo_mode is active."""
    while running:
        with state_lock:
            is_demo = bool(state["demo_mode"])
        if not is_demo:
            time.sleep(0.1)
            continue
        with pipeline_lock:
            with state_lock:
                still_demo = bool(state["demo_mode"])
            if still_demo:
                pkt = simulator.next_sample()
                process_sample(pkt)
        time.sleep(0.02)


def policy_worker():
    """Ticks monotonic sitting/not_worn timers and deadlock watchdog every 0.25 s."""
    while running:
        evaluate_policy_tick()
        time.sleep(0.25)


# ----------------------------------------------------------------- app lifespan
@asynccontextmanager
async def lifespan(_app):
    global running
    running = True
    load_settings()
    user_auth.load()
    check_dataset_schema()
    load_model()
    load_calibration()
    set_state(training_rows=count_dataset_rows())
    log_event("server_start", "UNKNOWN")
    threading.Thread(target=serial_worker, daemon=True).start()
    threading.Thread(target=simulator_worker, daemon=True).start()
    threading.Thread(target=policy_worker, daemon=True).start()
    yield
    running = False
    audio_guard.disengage_alarm(reset_silence=True)
    log_event("server_stop", "shutdown")
    with transport_lock:
        try:
            if transport:
                transport.close()
        except Exception:
            pass


app = FastAPI(title="SmartBreak V3", lifespan=lifespan)


@app.get("/static/index.html")
async def block_direct_admin_static(request: Request):
    if not is_admin_authenticated(request):
        return FileResponse(WEB_DIR / "admin_login.html", headers={"Cache-Control": "no-store"})
    return FileResponse(WEB_DIR / "index.html", headers={"Cache-Control": "no-store"})


app.mount("/static", StaticFiles(directory=str(WEB_DIR)), name="static")


def get_current_user(request: Request) -> dict | None:
    token = request.cookies.get(USER_SESSION_COOKIE, "")
    return user_auth.get_user_by_session(token)


def apply_user_preferences(user: dict | None) -> None:
    """Apply a signed-in user's saved ergonomic preferences to active server settings."""
    if not user:
        return
    prefs = user.get("preferences") or {}
    if not isinstance(prefs, dict) or not prefs:
        return
    changed = False
    with settings_lock:
        candidate = dict(settings)
        for key in USER_PREF_KEYS:
            if key in prefs:
                candidate[key] = prefs[key]
                changed = True
        if changed:
            # Verify thresholds stay valid before applying
            try:
                l1 = int(candidate["lvl1_sec"])
                l2 = int(candidate["lvl2_sec"])
                l3 = int(candidate["lvl3_sec"])
                if 5 <= l1 < l2 < l3 <= 14400:
                    settings.update({k: candidate[k] for k in USER_PREF_KEYS if k in candidate})
            except (TypeError, ValueError):
                changed = False
    if changed:
        save_settings()
        evaluate_policy_tick()


@app.get("/login")
async def login_page(request: Request):
    user = get_current_user(request)
    if user and request.query_params.get("switch") != "1":
        return RedirectResponse(url="/", status_code=302, headers={"Cache-Control": "no-store"})
    return FileResponse(WEB_DIR / "login.html", headers={"Cache-Control": "no-store"})


@app.get("/")
@app.get("/user")
async def user_index(request: Request):
    admin_token = request.cookies.get(ADMIN_SESSION_COOKIE, "")
    if admin_token:
        revoke_admin_session(admin_token)
    user = get_current_user(request)
    is_guest = request.cookies.get(GUEST_MODE_COOKIE) == "1"
    if not user and not is_guest:
        resp = RedirectResponse(url="/login", status_code=302, headers={"Cache-Control": "no-store"})
        if admin_token:
            resp.delete_cookie(key=ADMIN_SESSION_COOKIE)
        return resp
    if user:
        ensure_active_history_owner(f"user_{user['id']}")
    elif is_guest:
        ensure_active_history_owner(_sanitize_guest_owner(request.cookies.get(GUEST_ID_COOKIE, "")))
    resp = FileResponse(WEB_DIR / "user.html", headers={"Cache-Control": "no-store"})
    if admin_token:
        resp.delete_cookie(key=ADMIN_SESSION_COOKIE)
    return resp


@app.get("/api/auth/me")
async def auth_me(request: Request):
    user = get_current_user(request)
    is_guest = (user is None) and (request.cookies.get(GUEST_MODE_COOKIE) == "1")
    if user:
        ensure_active_history_owner(f"user_{user['id']}")
    elif is_guest:
        ensure_active_history_owner(_sanitize_guest_owner(request.cookies.get(GUEST_ID_COOKIE, "")))
    return {
        "ok": True,
        "authenticated": user is not None,
        "guest": is_guest,
        "user": user,
        "user_count": user_auth.user_count(),
    }


@app.post("/api/auth/register")
async def auth_register(payload: dict = Body(...)):
    if not isinstance(payload, dict):
        return JSONResponse(status_code=400, content={"ok": False, "error": "Dữ liệu không hợp lệ."})
    with settings_lock:
        current_prefs = {k: settings[k] for k in USER_PREF_KEYS if k in settings}
    try:
        user, token, ttl = user_auth.register(
            display_name=str(payload.get("display_name", "")),
            username=str(payload.get("username", "")),
            email=str(payload.get("email", "")),
            password=str(payload.get("password", "")),
            confirm_password=str(payload.get("confirm_password", "")),
            initial_prefs=current_prefs,
        )
    except AuthValidationError as exc:
        return JSONResponse(
            status_code=exc.status_code,
            content={"ok": False, "error": exc.message, "errors": exc.errors},
        )
    owner_key = f"user_{user['id']}"
    set_active_history_owner(owner_key, reset_cycle=True)
    log_event("user_register", f"user={user['username']}", owner=owner_key)
    resp = JSONResponse(content={"ok": True, "user": user})
    resp.set_cookie(
        key=USER_SESSION_COOKIE,
        value=token,
        max_age=ttl,
        httponly=True,
        samesite="lax",
    )
    resp.delete_cookie(key=GUEST_MODE_COOKIE)
    resp.delete_cookie(key=GUEST_ID_COOKIE)
    return resp


@app.post("/api/auth/login")
async def auth_login(request: Request, payload: dict = Body(...)):
    if not isinstance(payload, dict):
        return JSONResponse(status_code=400, content={"ok": False, "error": "Dữ liệu không hợp lệ."})
    ip = _client_ip(request)
    retry_after = _is_rate_limited("user_login", ip)
    if retry_after > 0:
        return JSONResponse(
            status_code=429,
            headers={"Retry-After": str(retry_after)},
            content={"ok": False, "error": f"Quá nhiều lần đăng nhập sai. Vui lòng thử lại sau {retry_after} giây."},
        )
    try:
        user, token, ttl = user_auth.authenticate(
            identifier=str(payload.get("identifier", "")),
            password=str(payload.get("password", "")),
            remember=bool(payload.get("remember", False)),
        )
    except AuthValidationError as exc:
        if exc.status_code in (401, 403):
            _record_auth_failure("user_login", ip)
        return JSONResponse(
            status_code=exc.status_code,
            content={"ok": False, "error": exc.message, "errors": exc.errors},
        )
    _clear_auth_failures("user_login", ip)
    apply_user_preferences(user)
    owner_key = f"user_{user['id']}"
    set_active_history_owner(owner_key, reset_cycle=True)
    log_event("user_login", f"user={user['username']}", owner=owner_key)
    resp = JSONResponse(content={"ok": True, "user": user})
    resp.set_cookie(
        key=USER_SESSION_COOKIE,
        value=token,
        max_age=ttl,
        httponly=True,
        samesite="lax",
    )
    resp.delete_cookie(key=GUEST_MODE_COOKIE)
    resp.delete_cookie(key=GUEST_ID_COOKIE)
    return resp


@app.post("/api/auth/guest")
async def auth_guest(request: Request):
    old_tok = request.cookies.get(USER_SESSION_COOKIE, "")
    if old_tok:
        user_auth.logout(old_tok)
    guest_id = f"guest_{secrets.token_hex(6)}"
    set_active_history_owner(guest_id, reset_cycle=True)
    log_event("guest_session_start", guest_id, owner=guest_id)
    resp = JSONResponse(content={"ok": True, "guest": True})
    resp.delete_cookie(key=USER_SESSION_COOKIE)
    resp.set_cookie(
        key=GUEST_MODE_COOKIE,
        value="1",
        max_age=12 * 3600,
        httponly=True,
        samesite="lax",
    )
    resp.set_cookie(
        key=GUEST_ID_COOKIE,
        value=guest_id,
        max_age=12 * 3600,
        httponly=True,
        samesite="lax",
    )
    return resp


@app.post("/api/auth/logout")
async def auth_logout(request: Request):
    token = request.cookies.get(USER_SESSION_COOKIE, "")
    user = user_auth.get_user_by_session(token)
    departing_owner = None
    if user:
        departing_owner = f"user_{user['id']}"
    elif request.cookies.get(GUEST_MODE_COOKIE) == "1":
        departing_owner = _sanitize_guest_owner(request.cookies.get(GUEST_ID_COOKIE, ""))
    if token:
        user_auth.logout(token)
    if user:
        log_event("user_logout", f"user={user['username']}", owner=departing_owner)
    elif departing_owner:
        log_event("user_logout", f"guest={departing_owner}", owner=departing_owner)
    if departing_owner and get_active_history_owner() == departing_owner:
        set_active_history_owner(None, reset_cycle=True)
    resp = JSONResponse(content={"ok": True})
    resp.delete_cookie(key=USER_SESSION_COOKIE)
    resp.delete_cookie(key=GUEST_MODE_COOKIE)
    resp.delete_cookie(key=GUEST_ID_COOKIE)
    return resp


@app.put("/api/auth/profile")
async def auth_update_profile(request: Request, payload: dict = Body(...)):
    user = get_current_user(request)
    if not user:
        return JSONResponse(status_code=401, content={"ok": False, "error": "Bạn cần đăng nhập để cập nhật hồ sơ."})
    if not isinstance(payload, dict):
        return JSONResponse(status_code=400, content={"ok": False, "error": "Dữ liệu không hợp lệ."})
    try:
        updated = user_auth.update_profile(
            user_id=user["id"],
            display_name=str(payload.get("display_name", "")),
            email=str(payload.get("email", "")),
        )
    except AuthValidationError as exc:
        return JSONResponse(
            status_code=exc.status_code,
            content={"ok": False, "error": exc.message, "errors": exc.errors},
        )
    return {"ok": True, "user": updated}


@app.post("/api/auth/change-password")
async def auth_change_password(request: Request, payload: dict = Body(...)):
    user = get_current_user(request)
    if not user:
        return JSONResponse(status_code=401, content={"ok": False, "error": "Bạn cần đăng nhập để đổi mật khẩu."})
    if not isinstance(payload, dict):
        return JSONResponse(status_code=400, content={"ok": False, "error": "Dữ liệu không hợp lệ."})
    try:
        user_auth.change_password(
            user_id=user["id"],
            current_password=str(payload.get("current_password", "")),
            new_password=str(payload.get("new_password", "")),
            confirm_password=str(payload.get("confirm_password", "")),
        )
    except AuthValidationError as exc:
        return JSONResponse(
            status_code=exc.status_code,
            content={"ok": False, "error": exc.message, "errors": exc.errors},
        )
    log_event("user_password_changed", f"user={user['username']}")
    return {"ok": True}


@app.get("/admin")
@app.get("/dev")
async def admin_index(request: Request):
    if not is_admin_authenticated(request):
        return FileResponse(WEB_DIR / "admin_login.html", headers={"Cache-Control": "no-store"})
    return FileResponse(WEB_DIR / "index.html", headers={"Cache-Control": "no-store"})


@app.post("/api/admin/login")
async def admin_login(request: Request, payload: dict = Body(...)):
    ip = _client_ip(request)
    retry_after = _is_rate_limited("admin_login", ip)
    if retry_after > 0:
        return JSONResponse(
            status_code=429,
            headers={"Retry-After": str(retry_after)},
            content={"ok": False, "error": f"Quá nhiều lần thử mật khẩu sai. Vui lòng thử lại sau {retry_after} giây."},
        )
    password = str((payload or {}).get("password", ""))
    if not verify_admin_password(password):
        _record_auth_failure("admin_login", ip)
        return JSONResponse(
            status_code=401,
            content={"ok": False, "error": "Mật khẩu quản trị không đúng."},
        )
    _clear_auth_failures("admin_login", ip)
    token = create_admin_session()
    resp = JSONResponse(content={"ok": True})
    resp.set_cookie(
        key=ADMIN_SESSION_COOKIE,
        value=token,
        max_age=ADMIN_SESSION_TTL,
        httponly=True,
        samesite="lax",
    )
    return resp


@app.post("/api/admin/logout")
async def admin_logout(request: Request):
    token = request.cookies.get(ADMIN_SESSION_COOKIE, "")
    revoke_admin_session(token)
    resp = JSONResponse(content={"ok": True})
    resp.delete_cookie(key=ADMIN_SESSION_COOKIE)
    return resp


@app.post("/api/admin/password")
async def admin_change_password(request: Request, payload: dict = Body(...)):
    if not is_admin_authenticated(request):
        return JSONResponse(status_code=401, content={"ok": False, "error": "Chưa đăng nhập quản trị."})
    current_pw = str((payload or {}).get("current_password", "")).strip()
    new_pw = str((payload or {}).get("new_password", "")).strip()
    if not verify_admin_password(current_pw):
        return JSONResponse(status_code=401, content={"ok": False, "error": "Mật khẩu hiện tại không đúng."})
    if len(new_pw) < 4 or len(new_pw) > 64:
        return JSONResponse(status_code=400, content={"ok": False, "error": "Mật khẩu mới phải từ 4 đến 64 ký tự."})
    if ENV_ADMIN_PASSWORD:
        return JSONResponse(
            status_code=400,
            content={"ok": False, "error": "Mật khẩu đang bị khóa bởi biến môi trường SB_ADMIN_PASSWORD."},
        )
    salt = secrets.token_hex(8)
    digest = _hash_pin(new_pw, salt)
    with settings_lock:
        settings["admin_password_salt"] = salt
        settings["admin_password_hash"] = digest
        save_settings_unlocked(settings)
    set_state(default_admin_password=is_default_admin_password_active())
    return {"ok": True}


@app.get("/api/health")
async def health():
    with state_lock:
        return {
            "ok": True,
            "status": "healthy",
            "connected": state["connected"],
            "demo_mode": state["demo_mode"],
            "transport": state["transport"],
            "model_loaded": state["model_loaded"],
            "calibrated": state["calibrated"],
            "uptime_seconds": int(time.monotonic() - started_mono),
        }


def _has_valid_session(conn) -> bool:
    return (
        is_admin_authenticated(conn)
        or (get_current_user(conn) is not None)
        or (conn.cookies.get(GUEST_MODE_COOKIE) == "1")
    )


def _require_session(request: Request) -> JSONResponse | None:
    if not _has_valid_session(request):
        return JSONResponse(
            status_code=401,
            content={"ok": False, "error": "Yêu cầu đăng nhập hoặc phiên Khách (Guest) hợp lệ."},
        )
    return None


def _snapshot_state_unlocked() -> dict:
    snap = dict(state)
    if (snap.get("connected") or snap.get("demo_mode")) and last_sample_mono > 0.0:
        age_ms = max(0, int((time.monotonic() - last_sample_mono) * 1000))
        snap["packet_age_ms"] = age_ms
        if age_ms > 2500:
            snap["actual_hz"] = 0.0
    else:
        snap["packet_age_ms"] = None
        snap["actual_hz"] = 0.0
    return snap


@app.get("/api/state")
async def get_state(request: Request):
    denied = _require_session(request)
    if denied:
        return denied
    with state_lock:
        return _snapshot_state_unlocked()


@app.get("/api/settings")
async def get_settings(request: Request):
    denied = _require_session(request)
    if denied:
        return denied
    with settings_lock:
        pub = sanitize_settings(settings)
    return {"ok": True, "settings": pub, "profiles": POLICY_PROFILES}


def _require_admin(request: Request) -> JSONResponse | None:
    if not is_admin_authenticated(request):
        return JSONResponse(status_code=401, content={"ok": False, "error": "Yêu cầu đăng nhập Quản trị (Admin)."})
    return None


ADMIN_ONLY_SETTING_KEYS = {
    "admin_pin",
    "admin_pin_enabled",
    "hardware_alert_sync",
    "rule_fallback_enabled",
    "enforcement",
    "max_snoozes",
    "lvl1_break_sec",
    "lvl2_break_sec",
    "lvl2_break_steps",
    "lvl3_break_sec",
    "lvl3_break_steps",
}


@app.post("/api/settings")
async def update_settings(request: Request, payload: dict = Body(...)):
    global settings
    denied = _require_session(request)
    if denied:
        return denied
    if not isinstance(payload, dict):
        return JSONResponse(status_code=400, content={"ok": False, "error": "Invalid JSON body."})

    if not is_admin_authenticated(request):
        touches_admin_key = any(k in payload for k in ADMIN_ONLY_SETTING_KEYS)
        if touches_admin_key or payload.get("profile") == "showcase_demo":
            return JSONResponse(
                status_code=403,
                content={"ok": False, "error": "Chỉ Quản trị viên mới được phép thay đổi cấu hình bảo mật và chế độ demo."},
            )

    with settings_lock:
        candidate = dict(settings)
        profile = payload.get("profile")
        if profile is not None:
            if profile not in POLICY_PROFILES:
                return JSONResponse(status_code=400, content={"ok": False, "error": f"Unknown profile: {profile}"})
            candidate["profile"] = profile
            if profile != "custom":
                for k, v in POLICY_PROFILES[profile].items():
                    if not k.startswith("name_"):
                        candidate[k] = v

        for int_key in (
            "lvl1_sec",
            "lvl2_sec",
            "lvl3_sec",
            "max_snoozes",
            "lvl1_break_sec",
            "lvl2_break_sec",
            "lvl2_break_steps",
            "lvl3_break_sec",
            "lvl3_break_steps",
            "snooze_minutes",
            "alarm_volume_pct",
        ):
            if int_key in payload:
                try:
                    candidate[int_key] = int(payload[int_key])
                except (TypeError, ValueError):
                    return JSONResponse(status_code=400, content={"ok": False, "error": f"Invalid integer for {int_key}"})

        if "enforcement" in payload:
            if payload["enforcement"] not in VALID_ENFORCEMENTS:
                return JSONResponse(status_code=400, content={"ok": False, "error": "Invalid enforcement mode."})
            candidate["enforcement"] = payload["enforcement"]

        for bool_key in (
            "pause_on_not_worn",
            "sound_enabled",
            "force_system_volume",
            "desktop_notifications_enabled",
            "hardware_alert_sync",
            "rule_fallback_enabled",
            "admin_pin_enabled",
        ):
            if bool_key in payload:
                candidate[bool_key] = bool(payload[bool_key])

        if "admin_pin" in payload and str(payload["admin_pin"]).strip():
            new_pin = str(payload["admin_pin"]).strip()
            if len(new_pin) < 4 or len(new_pin) > 16:
                return JSONResponse(status_code=400, content={"ok": False, "error": "Admin PIN must be 4-16 characters."})
            salt = secrets.token_hex(8)
            candidate["admin_pin_salt"] = salt
            candidate["admin_pin_hash"] = _hash_pin(new_pin, salt)

        if candidate["admin_pin_enabled"] and not (ENV_ADMIN_PIN or (candidate["admin_pin_salt"] and candidate["admin_pin_hash"])):
            return JSONResponse(status_code=400, content={"ok": False, "error": "Set an Admin PIN before enabling PIN lock."})

        if not (5 <= candidate["lvl1_sec"] < candidate["lvl2_sec"] < candidate["lvl3_sec"] <= 14400):
            return JSONResponse(
                status_code=400,
                content={"ok": False, "error": "Thresholds must satisfy 5 <= L1 < L2 < L3 <= 14400 seconds."},
            )
        if not (0 <= candidate.get("max_snoozes", 2) <= 5):
            return JSONResponse(status_code=400, content={"ok": False, "error": "max_snoozes must be 0..5."})
        if not (5 <= candidate.get("lvl1_break_sec", 60) <= candidate.get("lvl2_break_sec", 90) <= candidate.get("lvl3_break_sec", 120) <= 600):
            return JSONResponse(status_code=400, content={"ok": False, "error": "Break durations must satisfy 5 <= L1 <= L2 <= L3 <= 600 s."})
        if not (0 <= candidate.get("lvl2_break_steps", 10) <= candidate.get("lvl3_break_steps", 20) <= 100):
            return JSONResponse(status_code=400, content={"ok": False, "error": "Break steps must satisfy 0 <= L2_steps <= L3_steps <= 100."})
        if not (1 <= candidate["snooze_minutes"] <= 15):
            return JSONResponse(status_code=400, content={"ok": False, "error": "snooze_minutes must be 1..15."})
        if not (10 <= candidate.get("alarm_volume_pct", 100) <= 100):
            return JSONResponse(status_code=400, content={"ok": False, "error": "alarm_volume_pct must be 10..100."})

        settings = candidate

    pub = await asyncio.to_thread(save_settings)
    cur_user = get_current_user(request)
    if cur_user:
        user_auth.save_user_preferences(cur_user["id"], pub)
    evaluate_policy_tick()
    with state_lock:
        is_hw_conn = bool(state["connected"] and not state["demo_mode"])
        cur_sit = int(state["sitting_seconds"])
        cur_lvl = int(state["alert_level"])
        rec_active = bool(state["recovery_active"])
        rec_sec = int(state["recovery_seconds"])
        rec_tsec = int(state["recovery_target_sec"])
        rec_steps = int(state["steps_since_reset"])
        rec_tsteps = int(state["recovery_target_steps"])
        snoozed = time.monotonic() < snooze_until_mono
    if is_hw_conn:
        hw_lvl = 0 if (snoozed or rec_active or not pub["hardware_alert_sync"]) else cur_lvl
        send_command(
            _format_sync_cmd(cur_sit, hw_lvl, pub, rec_sec, rec_tsec, rec_steps, rec_tsteps)
        )
    log_event("settings_updated", f"profile={pub['profile']}")
    return {"ok": True, "settings": pub}


@app.post("/api/calibrate")
async def calibrate(request: Request):
    denied = _require_admin(request)
    if denied:
        return denied
    global calib_buffer
    with state_lock:
        if state["demo_mode"]:
            return JSONResponse(
                status_code=409,
                content={"ok": False, "error": "Calibration requires physical ESP32 hardware (stop Demo Mode first)."},
            )
        if not state["connected"]:
            return JSONResponse(status_code=503, content={"ok": False, "error": "ESP32 is not connected."})
    calib_buffer = []
    set_state(calibrating=True, message="Calibrating... stand still for 2 seconds.")
    return {"ok": True}


@app.post("/api/collect/start/{label}")
async def start_collection(request: Request, label: str):
    denied = _require_admin(request)
    if denied:
        return denied
    global collection
    with state_lock:
        if state["demo_mode"]:
            return JSONResponse(
                status_code=409,
                content={"ok": False, "error": "Dataset collection is blocked during Demo/Simulator mode."},
            )
    label = label.upper()
    if label not in LABELS:
        return JSONResponse(status_code=400, content={"ok": False, "error": f"Label must be one of: {', '.join(LABELS)}"})
    if calibration_ref is None:
        return JSONResponse(status_code=409, content={"ok": False, "error": "Calibrate first (stand still, press Calibrate)."})
    session_id = f"{label}_{datetime.now():%Y%m%d_%H%M%S}"
    collection = {"label": label, "session_id": session_id, "fresh": 0}
    set_state(
        collection_label=label,
        session_id=session_id,
        message=f"Collecting {label} (session {session_id}). First window saved after 2 s.",
    )
    return {"ok": True, "label": label, "session_id": session_id}


@app.post("/api/collect/stop")
async def stop_collection(request: Request):
    denied = _require_admin(request)
    if denied:
        return denied
    global collection
    collection = None
    rows = await asyncio.to_thread(count_dataset_rows)
    set_state(collection_label=None, session_id=None, message="Data collection stopped.", training_rows=rows)
    return {"ok": True}


def _read_dataset_sync():
    if not DATASET_PATH.exists():
        return {"ok": True, "rows": 0, "counts": {}, "sessions": []}
    import pandas as pd
    with dataset_lock:
        df = pd.read_csv(DATASET_PATH, usecols=["label", "session_id", "window_ts"])
    if df.empty:
        return {"ok": True, "rows": 0, "counts": {}, "sessions": []}
    sessions = (
        df.groupby("session_id")
          .agg(label=("label", "first"), rows=("label", "size"), start=("window_ts", "min"))
          .reset_index()
          .sort_values("start", ascending=False)
    )
    return {
        "ok": True,
        "rows": int(len(df)),
        "counts": {k: int(v) for k, v in df["label"].value_counts().items()},
        "sessions": [
            {
                "session_id": str(r.session_id),
                "label": str(r.label),
                "rows": int(r.rows),
                "start": datetime.fromtimestamp(float(r.start)).isoformat(timespec="seconds"),
            }
            for r in sessions.itertuples()
        ],
    }


@app.get("/api/dataset")
async def dataset_info(request: Request):
    denied = _require_admin(request)
    if denied:
        return denied
    return await asyncio.to_thread(_read_dataset_sync)


def _delete_session_sync(session_id: str) -> tuple[int, int]:
    import pandas as pd
    with dataset_lock:
        df = pd.read_csv(DATASET_PATH)
        before = len(df)
        df = df[df["session_id"].astype(str) != session_id]
        atomic_write_df(DATASET_PATH, df)
        after = len(df)
    return before - after, after


@app.post("/api/dataset/session/{session_id}/delete")
async def delete_session(request: Request, session_id: str):
    denied = _require_admin(request)
    if denied:
        return denied
    if not DATASET_PATH.exists():
        return JSONResponse(status_code=404, content={"ok": False, "error": "No dataset found."})
    deleted, remaining = await asyncio.to_thread(_delete_session_sync, session_id)
    _diag_cache["key"] = None
    set_state(training_rows=remaining)
    return {"ok": True, "deleted": deleted, "rows": remaining}


@app.post("/api/dataset/clear")
async def clear_dataset(request: Request):
    denied = _require_admin(request)
    if denied:
        return denied
    def _clear():
        with dataset_lock:
            if DATASET_PATH.exists():
                backup = DATASET_PATH.parent / f"training_features_backup_{datetime.now():%Y%m%d_%H%M%S}.csv"
                DATASET_PATH.rename(backup)
    await asyncio.to_thread(_clear)
    _diag_cache["key"] = None
    set_state(training_rows=0, message="Dataset cleared (backup kept in DATA/).")
    return {"ok": True}


@app.get("/api/model/diagnostics")
async def model_diagnostics(request: Request):
    denied = _require_admin(request)
    if denied:
        return denied
    m_mtime = MODEL_PATH.stat().st_mtime if MODEL_PATH.exists() else 0.0
    d_mtime = DATASET_PATH.stat().st_mtime if DATASET_PATH.exists() else 0.0
    key = (m_mtime, d_mtime)
    if _diag_cache["key"] == key and _diag_cache["data"] is not None:
        return {"ok": True, "diagnostics": _diag_cache["data"]}
    with dataset_lock:
        diag = await asyncio.to_thread(compute_diagnostics, model_bundle)
    _diag_cache["key"] = key
    _diag_cache["data"] = diag
    return {"ok": True, "diagnostics": diag}


@app.post("/api/train")
async def train(request: Request):
    denied = _require_admin(request)
    if denied:
        return denied
    if train_lock.locked():
        return JSONResponse(status_code=409, content={"ok": False, "error": "Training already running."})
    async with train_lock:
        set_state(training=True, message="Training model...")
        try:
            report = await asyncio.to_thread(run_training)
        except TrainingError as exc:
            set_state(training=False, message=str(exc))
            return JSONResponse(status_code=400, content={"ok": False, "error": str(exc)})
        except Exception as exc:
            set_state(training=False, message=f"Training error: {exc}")
            return JSONResponse(status_code=500, content={"ok": False, "error": str(exc)})
        load_model()
        with pipeline_lock:
            votes.clear()
        set_state(training=False, message="Training completed. ML model loaded.")
        log_event("model_trained")
        return {"ok": True, "output": report}


# ----------------------------------------------------------------- admin reset, disciplined snooze, audio, notify
@app.post("/api/admin/verify")
async def admin_verify(request: Request, payload: dict = Body(...)):
    denied = _require_session(request)
    if denied:
        return denied
    ip = _client_ip(request)
    retry_after = _is_rate_limited("admin_verify", ip)
    if retry_after > 0:
        return JSONResponse(
            status_code=429,
            headers={"Retry-After": str(retry_after)},
            content={"ok": False, "valid": False, "error": f"Quá nhiều lần nhập sai mã PIN. Thử lại sau {retry_after} giây."},
        )
    pin = str((payload or {}).get("pin", ""))
    if not settings.get("admin_pin_enabled") and not ENV_ADMIN_PIN:
        _clear_auth_failures("admin_verify", ip)
        return {"ok": True, "valid": True, "pin_required": False}
    if verify_admin_pin(pin):
        _clear_auth_failures("admin_verify", ip)
        return {"ok": True, "valid": True, "pin_required": True}
    _record_auth_failure("admin_verify", ip)
    return JSONResponse(status_code=401, content={"ok": False, "valid": False, "error": "Invalid Admin PIN."})


@app.post("/api/reset")
async def reset_timer(request: Request, payload: dict | None = Body(default=None)):
    denied = _require_admin(request)
    if denied:
        return denied
    body = payload if isinstance(payload, dict) else {}
    reason = str(body.get("reason", "admin_reset"))[:40]
    pin = str(body.get("pin", ""))

    with settings_lock:
        pin_required = bool(settings.get("admin_pin_enabled")) or bool(ENV_ADMIN_PIN)

    if pin_required and not verify_admin_pin(pin):
        return JSONResponse(status_code=401, content={"ok": False, "error": "Valid Admin PIN required to reset."})

    res = perform_break_reset("manual_reset", reason)
    return {
        "ok": True,
        "hardware_sent": res["hardware_sent"],
        "demo_mode": res["demo_mode"],
        "message": "Timer reset by Admin" + (" and synced to ESP32." if res["hardware_sent"] else " (ESP32 not connected)."),
    }


@app.post("/api/snooze")
async def snooze(request: Request, payload: dict | None = Body(default=None)):
    global snooze_until_mono, snooze_used_count
    denied = _require_session(request)
    if denied:
        return denied
    body = payload if isinstance(payload, dict) else {}
    with settings_lock:
        pub = sanitize_settings(settings)
        default_min = int(pub["snooze_minutes"])
        max_snoozes = int(pub.get("max_snoozes", 2))
    with state_lock:
        cur_lvl = int(state["alert_level"])
        cur_sit = int(state["sitting_seconds"])
        cur_rec_sec = int(state["recovery_seconds"])
        cur_rec_tsec = int(state["recovery_target_sec"])
        cur_rec_steps = int(state["steps_since_reset"])
        cur_rec_tsteps = int(state["recovery_target_steps"])

    if cur_lvl == 0:
        return JSONResponse(
            status_code=400,
            content={"ok": False, "error": "Chỉ có thể hoãn khi hệ thống đang nhắc nhở ở Mức 1 hoặc Mức 2."},
        )
    if cur_lvl >= 3:
        return JSONResponse(
            status_code=403,
            content={"ok": False, "error": "Cảnh báo Mức 3: Cấm hoãn nhắc hoàn toàn. Hãy đứng dậy vận động đủ thời gian và bước chân."},
        )
    if snooze_used_count >= max_snoozes:
        return JSONResponse(
            status_code=403,
            content={"ok": False, "error": f"Đã hết lượt hoãn trong chu kỳ ngồi này ({snooze_used_count}/{max_snoozes}). Hãy đứng dậy vận động."},
        )
    try:
        minutes = int(body.get("minutes", default_min))
    except (TypeError, ValueError):
        return JSONResponse(status_code=400, content={"ok": False, "error": "Invalid snooze minutes."})
    if not (1 <= minutes <= 15):
        return JSONResponse(status_code=400, content={"ok": False, "error": "Snooze must be between 1 and 15 minutes."})

    snooze_sec = minutes * 60
    snooze_until_mono = time.monotonic() + snooze_sec
    snooze_used_count += 1
    rem_count = max(0, max_snoozes - snooze_used_count)
    with state_lock:
        state["alert_level"] = 0
        state["alert"] = False
        state["lockdown_suspended"] = False
        state["snooze_remaining_sec"] = snooze_sec
        state["snooze_used"] = snooze_used_count
        state["snooze_max"] = max_snoozes
        state["snooze_remaining_count"] = rem_count
        is_demo = bool(state["demo_mode"])
        is_conn = bool(state["connected"])
    audio_guard.disengage_alarm(reset_silence=True)
    hw_sent = False
    if is_conn and not is_demo:
        hw_sent = send_command(
            _format_sync_cmd(cur_sit, 0, pub, cur_rec_sec, cur_rec_tsec, cur_rec_steps, cur_rec_tsteps)
        )
    log_event("snooze", f"{minutes}m ({snooze_used_count}/{max_snoozes})")
    return {
        "ok": True,
        "snooze_seconds": snooze_sec,
        "snooze_used": snooze_used_count,
        "snooze_max": max_snoozes,
        "snooze_remaining_count": rem_count,
        "hardware_sent": hw_sent,
    }


@app.post("/api/audio/test")
async def audio_test(request: Request):
    denied = _require_session(request)
    if denied:
        return denied
    with settings_lock:
        vol_pct = int(settings.get("alarm_volume_pct", 100))
    ok = audio_guard.test_alarm_burst(target_volume_pct=vol_pct)
    return {"ok": True, "server_audio_played": ok, "volume_pct": vol_pct}


@app.post("/api/audio/silence")
async def audio_silence(request: Request):
    denied = _require_session(request)
    if denied:
        return denied
    with state_lock:
        cur_lvl = int(state["alert_level"])
        rec_active = bool(state["recovery_active"])
    if cur_lvl >= 3 and not rec_active:
        return JSONResponse(
            status_code=403,
            content={"ok": False, "error": "Hãy đứng dậy vận động để tự tắt còi; không thể tắt tiếng khi đang ngồi ở Mức 3."},
        )
    audio_guard.silence_current_cycle()
    return {"ok": True}


@app.post("/api/notify/test")
async def notify_test(request: Request, payload: dict | None = Body(default=None)):
    denied = _require_session(request)
    if denied:
        return denied
    body = payload if isinstance(payload, dict) else {}
    lang = str(body.get("lang", "vi")).lower()
    if lang == "en":
        title = "SmartBreak V3 - Notification Ready"
        msg = "Desktop alerts are active! You will receive sitting and break pop-ups right here."
    else:
        title = "SmartBreak V3 - Thông báo hệ thống sẵn sàng"
        msg = "Thông báo góc màn hình đang hoạt động! Bạn sẽ nhận cảnh báo ngồi lâu & nghỉ ngơi ngay tại đây."
    sent = desktop_notifier.notify(title, msg, category="test", cooldown_sec=0.0)
    return {"ok": True, "desktop_sent": sent, "available": desktop_notifier.is_available()}


# ----------------------------------------------------------------- Demo / Simulator APIs
def _warmup_demo_posture(posture: str) -> None:
    global hop_counter, last_raw_prediction
    with pipeline_lock:
        votes.clear()
        samples.clear()
        hop_counter = 0
        last_raw_prediction = None
        burst = simulator.generate_burst(posture, count=WINDOW_SAMPLES + HOP_SAMPLES)
        for pkt in burst:
            process_sample(pkt)


@app.post("/api/demo/start")
async def demo_start(request: Request, payload: dict | None = Body(default=None)):
    denied = _require_admin(request)
    if denied:
        return denied
    global collection, calib_buffer, last_connected_flag
    body = payload if isinstance(payload, dict) else {}
    initial_posture = str(body.get("posture", "STANDING")).upper()
    if initial_posture not in VALID_POSTURES:
        initial_posture = "STANDING"

    # Stop any ongoing real data collection to protect dataset integrity
    collection = None
    calib_buffer = None
    last_connected_flag = False

    with transport_lock:
        if transport is not None:
            try:
                transport.close()
            except Exception:
                pass

    set_state(
        demo_mode=True,
        connected=True,
        transport="DEMO SIMULATOR",
        transport_kind="demo",
        collection_label=None,
        session_id=None,
        calibrating=False,
        lockdown_suspended=False,
        message="Showcase Demo Simulator active (isolated from training dataset).",
    )
    await asyncio.to_thread(_warmup_demo_posture, initial_posture)
    log_event("demo_start", initial_posture)
    evaluate_policy_tick()
    with state_lock:
        return {"ok": True, "state": dict(state)}


@app.post("/api/demo/stop")
async def demo_stop(request: Request):
    denied = _require_admin(request)
    if denied:
        return denied
    global transport_reconfigure_requested, sitting_acc_float, not_worn_acc_float, snooze_until_mono, hop_counter, last_raw_prediction, last_sample_mono
    with state_lock:
        was_demo = bool(state["demo_mode"])
    if was_demo:
        log_event("demo_stop", "simulator_stopped")
    with pipeline_lock:
        votes.clear()
        samples.clear()
        pending_steps.clear()
        sample_ts_ring.clear()
        last_sample_mono = 0.0
        hop_counter = 0
        last_raw_prediction = None
    sitting_acc_float = 0.0
    not_worn_acc_float = 0.0
    snooze_until_mono = 0.0
    transport_reconfigure_requested = True
    audio_guard.disengage_alarm(reset_silence=True)
    set_state(
        demo_mode=False,
        connected=False,
        activity="UNKNOWN",
        raw_activity="UNKNOWN",
        confidence=0.0,
        probabilities={},
        actual_hz=0.0,
        inference_ms=0.0,
        packet_age_ms=None,
        sitting_seconds=0,
        not_worn_seconds=0,
        steps_since_reset=0,
        alert_level=0,
        alert=False,
        snooze_remaining_sec=0,
        lockdown_suspended=False,
        transport=transport_config["kind"].upper(),
        transport_kind=transport_config["kind"],
        message="Demo stopped. Waiting for ESP32 hardware.",
    )
    return {"ok": True}


@app.post("/api/demo/action")
async def demo_action(request: Request, payload: dict = Body(...)):
    denied = _require_admin(request)
    if denied:
        return denied
    global sitting_acc_float, not_worn_acc_float, snooze_until_mono
    if not isinstance(payload, dict):
        return JSONResponse(status_code=400, content={"ok": False, "error": "Invalid JSON body."})
    with state_lock:
        if not state["demo_mode"]:
            return JSONResponse(status_code=409, content={"ok": False, "error": "Demo Mode is not active."})

    if "set_posture" in payload and payload["set_posture"] is not None:
        posture = str(payload["set_posture"]).upper().strip()
        if posture not in VALID_POSTURES:
            return JSONResponse(status_code=400, content={"ok": False, "error": f"Invalid posture: {posture}"})
        await asyncio.to_thread(_warmup_demo_posture, posture)

    if "advance_seconds" in payload and payload["advance_seconds"] is not None:
        try:
            adv = float(payload["advance_seconds"])
        except (TypeError, ValueError):
            return JSONResponse(status_code=400, content={"ok": False, "error": "advance_seconds must be a number."})
        if adv < 0 or adv > 14400:
            return JSONResponse(status_code=400, content={"ok": False, "error": "advance_seconds out of range (0..14400)."})
        evaluate_policy_tick(force_advance=adv)

    if "jump_level" in payload and payload["jump_level"] is not None:
        try:
            lvl = int(payload["jump_level"])
        except (TypeError, ValueError):
            return JSONResponse(status_code=400, content={"ok": False, "error": "jump_level must be 0..3."})
        if lvl not in (0, 1, 2, 3):
            return JSONResponse(status_code=400, content={"ok": False, "error": "jump_level must be 0..3."})
        with settings_lock:
            pub = sanitize_settings(settings)
        if lvl == 0:
            perform_break_reset("demo_jump_level", "0")
        else:
            if state["activity"] != "SITTING":
                await asyncio.to_thread(_warmup_demo_posture, "SITTING")
            target_sec = {1: pub["lvl1_sec"], 2: pub["lvl2_sec"], 3: pub["lvl3_sec"]}[lvl]
            snooze_until_mono = 0.0
            with state_lock:
                sitting_acc_float = float(target_sec)
                state["sitting_seconds"] = target_sec
                state["snooze_remaining_sec"] = 0
            evaluate_policy_tick()

    if "add_steps" in payload and payload["add_steps"] is not None:
        try:
            n_steps = int(payload["add_steps"])
        except (TypeError, ValueError):
            return JSONResponse(status_code=400, content={"ok": False, "error": "add_steps must be an integer."})
        if not (1 <= n_steps <= 30):
            return JSONResponse(status_code=400, content={"ok": False, "error": "add_steps must be 1..30."})
        def _feed_steps():
            with pipeline_lock:
                before_total = state["steps_total"]
                burst = simulator.generate_step_burst(n_steps)
                for pkt in burst:
                    process_sample(pkt)
                # Ensure deterministic step count when user asks for exact N steps
                if state["steps_total"] == before_total:
                    for _ in range(n_steps):
                        _register_demo_step()
        await asyncio.to_thread(_feed_steps)

    evaluate_policy_tick()
    with state_lock:
        return {"ok": True, "state": dict(state)}


# ----------------------------------------------------------------- Transport Hot-Switch
def _list_serial_ports_sync() -> list[dict]:
    try:
        from serial.tools import list_ports
        return [
            {"device": p.device, "description": p.description or "", "hwid": p.hwid or ""}
            for p in list_ports.comports()
        ]
    except Exception:
        return []


@app.get("/api/ports")
async def list_ports_api(request: Request):
    denied = _require_admin(request)
    if denied:
        return denied
    ports = await asyncio.to_thread(_list_serial_ports_sync)
    return {"ok": True, "ports": ports}


@app.post("/api/transport")
async def switch_transport(request: Request, payload: dict = Body(...)):
    denied = _require_admin(request)
    if denied:
        return denied
    global transport_config, transport_reconfigure_requested
    if not isinstance(payload, dict):
        return JSONResponse(status_code=400, content={"ok": False, "error": "Invalid JSON body."})
    kind = str(payload.get("kind", "")).lower().strip()
    if kind not in ("serial", "udp", "demo"):
        return JSONResponse(status_code=400, content={"ok": False, "error": "kind must be serial, udp, or demo."})

    if kind == "demo":
        return await demo_start(request, payload)

    with state_lock:
        was_demo = bool(state["demo_mode"])
    if was_demo:
        await demo_stop(request)

    serial_port = str(payload.get("port") or transport_config["serial_port"]).strip()
    try:
        udp_port = int(payload.get("udp_port") or transport_config["udp_port"])
    except (TypeError, ValueError):
        return JSONResponse(status_code=400, content={"ok": False, "error": "Invalid udp_port."})
    if not (1 <= udp_port <= 65535):
        return JSONResponse(status_code=400, content={"ok": False, "error": "udp_port must be 1..65535."})

    transport_config = {"kind": kind, "serial_port": serial_port, "udp_port": udp_port}
    with settings_lock:
        settings["transport_kind"] = kind
        settings["serial_port"] = serial_port
        settings["udp_port"] = udp_port
    save_settings()
    transport_reconfigure_requested = True
    set_state(
        transport=f"{kind.upper()} {serial_port if kind == 'serial' else udp_port}",
        transport_kind=kind,
        serial_port=serial_port,
        udp_port=udp_port,
        message=f"Switching transport to {kind.upper()}...",
    )
    log_event("transport_switch", f"{kind}:{serial_port if kind == 'serial' else udp_port}")
    return {"ok": True, "transport_kind": kind, "serial_port": serial_port, "udp_port": udp_port}


# ----------------------------------------------------------------- History (SYS-07 fixed + 7-day trend & CSV export)
def _compute_day_durations(
    day_events: list[dict],
    boundary_types: set[str],
    is_today: bool,
    currently_active: bool,
    current_act: str,
    now_dt: datetime,
) -> dict[str, float]:
    durations = {"SITTING": 0.0, "STANDING": 0.0, "WALKING": 0.0, "NOT_WORN": 0.0}
    boundaries = [e for e in day_events if e.get("event") in boundary_types]
    for i, e in enumerate(boundaries):
        ev_type = e.get("event")
        detail = e.get("detail", "")
        if ev_type not in ("activity_change", "demo_start") or detail not in durations:
            continue
        try:
            start_dt = datetime.fromisoformat(e["timestamp"])
        except ValueError:
            continue
        if i + 1 < len(boundaries):
            try:
                end_dt = datetime.fromisoformat(boundaries[i + 1]["timestamp"])
            except ValueError:
                continue
        elif is_today and currently_active and detail == current_act:
            end_dt = now_dt
        else:
            continue
        durations[detail] += max(0.0, (end_dt - start_dt).total_seconds())
    return durations


def _read_history_sync(owner_key: str) -> dict:
    path = get_history_log_path(owner_key)
    events = []
    if path.exists():
        with log_lock, path.open(encoding="utf-8") as f:
            events = list(csv.DictReader(f))

    now_dt = datetime.now()
    today_date = now_dt.date()
    today = today_date.isoformat()
    boundary_types = {
        "activity_change",
        "server_start",
        "server_stop",
        "device_disconnected",
        "demo_start",
        "demo_stop",
        "session_pause",
        "user_logout",
    }

    with state_lock:
        currently_active = bool((state["connected"] or state["demo_mode"]) and (owner_key == get_active_history_owner()))
        current_act = state["activity"]

    by_day: dict[str, list[dict]] = {}
    for e in events:
        ts = e.get("timestamp", "")
        if len(ts) >= 10:
            by_day.setdefault(ts[:10], []).append(e)

    todays = by_day.get(today, [])
    durations = _compute_day_durations(todays, boundary_types, True, currently_active, current_act, now_dt)

    breaks_today = sum(1 for e in todays if e.get("event") in ("break_confirmed", "break_confirmed_manual"))
    alerts_today = sum(1 for e in todays if e.get("event") == "alert_level" and e.get("detail") == "1")
    if alerts_today > 0:
        compliance_pct = min(100, int(round(100.0 * breaks_today / alerts_today)))
    elif breaks_today > 0:
        compliance_pct = 100
    else:
        compliance_pct = None

    summary = {
        "durations": {k: int(v) for k, v in durations.items()},
        "breaks": breaks_today,
        "manual_resets": sum(1 for e in todays if e.get("event") == "manual_reset"),
        "snoozes": sum(1 for e in todays if e.get("event") == "snooze"),
        "alerts": alerts_today,
        "max_alert": max([int(e["detail"]) for e in todays if e.get("event") == "alert_level" and str(e.get("detail", "")).isdigit()] or [0]),
        "compliance_pct": compliance_pct,
    }

    daily_trend = []
    for offset in range(6, -1, -1):
        d = today_date - timedelta(days=offset)
        d_str = d.isoformat()
        d_ev = by_day.get(d_str, [])
        d_dur = _compute_day_durations(d_ev, boundary_types, d_str == today, currently_active, current_act, now_dt)
        sit_sec = d_dur["SITTING"]
        act_sec = d_dur["STANDING"] + d_dur["WALKING"]
        daily_trend.append({
            "date": d_str,
            "label": d.strftime("%d/%m"),
            "sitting_min": round(sit_sec / 60.0, 1),
            "active_min": round(act_sec / 60.0, 1),
            "breaks": sum(1 for e in d_ev if e.get("event") in ("break_confirmed", "break_confirmed_manual")),
            "alerts": sum(1 for e in d_ev if e.get("event") == "alert_level" and e.get("detail") == "1"),
        })

    return {
        "ok": True,
        "owner": owner_key,
        "summary": summary,
        "daily_trend": daily_trend,
        "events": list(reversed(events[-200:])),
    }


@app.get("/api/history")
async def history(request: Request):
    denied = _require_session(request)
    if denied:
        return denied
    owner_key, _ = resolve_request_history_owner(request)
    if get_current_user(request) is not None or request.cookies.get(GUEST_MODE_COOKIE) == "1":
        ensure_active_history_owner(owner_key)
    return await asyncio.to_thread(_read_history_sync, owner_key)


def _export_history_csv_sync(owner_key: str) -> bytes:
    path = get_history_log_path(owner_key)
    if path.exists():
        with log_lock:
            raw = path.read_text(encoding="utf-8")
    else:
        raw = ",".join(LOG_COLUMNS) + "\n"
    return ("\ufeff" + raw).encode("utf-8")


@app.get("/api/history/export")
async def export_history(request: Request):
    denied = _require_session(request)
    if denied:
        return denied
    owner_key, owner_label = resolve_request_history_owner(request)
    content = await asyncio.to_thread(_export_history_csv_sync, owner_key)
    today = datetime.now().date().isoformat()
    safe_label = _sanitize_history_owner(owner_label)
    return Response(
        content=content,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="smartbreak_report_{safe_label}_{today}.csv"'},
    )


# ----------------------------------------------------------------- WebSocket with 250-point preload
@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket):
    if not _has_valid_session(ws):
        await ws.close(code=4401)
        return
    if get_current_user(ws) is not None or ws.cookies.get(GUEST_MODE_COOKIE) == "1":
        ws_owner, _ = resolve_request_history_owner(ws)
        ensure_active_history_owner(ws_owner)
    await ws.accept()
    first_frame = True
    last_seq = 0
    try:
        while running:
            with state_lock:
                payload = _snapshot_state_unlocked()
                pts_snapshot = list(live_points)
            if first_frame:
                preload = pts_snapshot[-250:]
                first_frame = False
                if preload:
                    last_seq = preload[-1][0]
                payload["points"] = [[p[1], p[2]] for p in preload]
            else:
                points = [p for p in pts_snapshot if p[0] > last_seq]
                if points:
                    last_seq = points[-1][0]
                payload["points"] = [[p[1], p[2]] for p in points]
            await ws.send_json(payload)
            try:
                await asyncio.wait_for(ws.receive_text(), timeout=0.1)
            except asyncio.TimeoutError:
                pass
    except (WebSocketDisconnect, RuntimeError):
        pass


if __name__ == "__main__":
    import uvicorn

    host = os.getenv("SB_HOST", "127.0.0.1")
    port = int(os.getenv("SB_PORT_HTTP", "8080"))
    uvicorn.run(app, host=host, port=port)
