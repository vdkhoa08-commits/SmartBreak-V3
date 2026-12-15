"""Windows Core Audio system volume override & server-side alarm siren.

Uses only the Python standard library (ctypes + winsound + struct + math) so
Level 3 break alarms can unmute Windows, raise master volume, play a loud siren
even if the laptop was muted or the browser tab is hidden, and restore the
user's previous volume and mute state automatically once the break is completed.
"""
from __future__ import annotations

import ctypes
import math
import os
import struct
import sys
import tempfile
import threading
import time
import uuid

IS_WINDOWS = sys.platform == "win32"

if IS_WINDOWS:
    from ctypes import wintypes
    import winsound

    class _GUID(ctypes.Structure):
        _fields_ = [
            ("Data1", wintypes.DWORD),
            ("Data2", wintypes.WORD),
            ("Data3", wintypes.WORD),
            ("Data4", ctypes.c_ubyte * 8),
        ]

        @classmethod
        def from_str(cls, text: str) -> "_GUID":
            raw = uuid.UUID(text).bytes_le
            g = cls()
            ctypes.memmove(ctypes.byref(g), raw, 16)
            return g

    _CLSID_MMDeviceEnumerator = _GUID.from_str("{BCDE0395-E52F-467C-8E3D-C4579291692E}")
    _IID_IMMDeviceEnumerator = _GUID.from_str("{A95664D2-9614-4F35-A746-DE8DB63617E6}")
    _IID_IAudioEndpointVolume = _GUID.from_str("{5CDF2C82-841E-4546-9722-0CF74078229A}")
    _CLSCTX_ALL = 23
    _RPC_E_CHANGED_MODE = 0x80010106

    def _vtbl_fn(obj_ptr: ctypes.c_void_p, index: int, restype, *argtypes):
        vtbl = ctypes.cast(obj_ptr, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p))).contents
        return ctypes.WINFUNCTYPE(restype, ctypes.c_void_p, *argtypes)(vtbl[index])


def _build_siren_wav(sample_rate: int = 22050, duration_s: float = 0.72) -> bytes:
    """Build a looping 16-bit PCM WAV dual-tone high-SPL emergency siren in memory."""
    n_samples = int(sample_rate * duration_s)
    pcm = bytearray(n_samples * 2)
    phase1 = 0.0
    phase2 = 0.0
    two_pi = 2.0 * math.pi

    for i in range(n_samples):
        t_norm = i / n_samples
        # Sweep up during first 45%, down during next 45%, brief gap for urgency
        if t_norm < 0.45:
            u = t_norm / 0.45
            f1 = 960.0 + 1320.0 * u
            f2 = 1920.0 + 980.0 * u
            env = 1.0
        elif t_norm < 0.90:
            u = (t_norm - 0.45) / 0.45
            f1 = 2280.0 - 1180.0 * u
            f2 = 2900.0 - 880.0 * u
            env = 1.0
        else:
            f1 = 1100.0
            f2 = 2020.0
            env = max(0.0, 1.0 - (t_norm - 0.90) / 0.10) * 0.2

        # Smooth 4ms edges to avoid speaker click
        if i < 90:
            env *= i / 90.0
        elif i > n_samples - 90:
            env *= (n_samples - i) / 90.0

        phase1 += two_pi * f1 / sample_rate
        phase2 += two_pi * f2 / sample_rate

        # Sawtooth-like rich harmonic + square peak in 1-3 kHz maximum loudness band
        saw = 2.0 * ((phase1 / two_pi) % 1.0) - 1.0
        sq = 1.0 if math.sin(phase2) >= 0.0 else -1.0
        mixed = (0.58 * saw + 0.42 * sq) * env
        # Soft loudness maximizer
        sample = max(-0.98, min(0.98, mixed * 1.15))
        struct.pack_into("<h", pcm, i * 2, int(sample * 32767))

    data_size = len(pcm)
    header = struct.pack(
        "<4sI4s4sIHHIIHH4sI",
        b"RIFF",
        36 + data_size,
        b"WAVE",
        b"fmt ",
        16,
        1,  # PCM
        1,  # mono
        sample_rate,
        sample_rate * 2,
        2,
        16,
        b"data",
        data_size,
    )
    return header + bytes(pcm)


class WindowsAudioGuard:
    """Manages Windows master volume override + looping server siren safely."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._saved_state: tuple[float, bool] | None = None
        self._override_active = False
        self._siren_playing = False
        self._silenced_for_cycle = False
        self._test_running = False
        self._siren_wav = _build_siren_wav() if IS_WINDOWS else b""
        self._siren_path: str | None = None
        if IS_WINDOWS and self._siren_wav:
            self._ensure_siren_file()

    def _ensure_siren_file(self) -> str | None:
        if not IS_WINDOWS or not self._siren_wav:
            return None
        if self._siren_path and os.path.isfile(self._siren_path):
            return self._siren_path
        try:
            path = os.path.join(tempfile.gettempdir(), "smartbreak_siren_v3.wav")
            with open(path, "wb") as f:
                f.write(self._siren_wav)
            self._siren_path = path
            return path
        except Exception as exc:
            print(f"[AudioGuard] Failed to write siren wav: {exc}", file=sys.stderr)
            return None

    def is_available(self) -> bool:
        return IS_WINDOWS

    def _with_endpoint(self, fn):
        if not IS_WINDOWS:
            return None
        ole32 = ctypes.windll.ole32
        hr_init = ole32.CoInitializeEx(None, 0)  # COINIT_MULTITHREADED
        need_uninit = hr_init in (0, 1)
        if hr_init not in (0, 1) and (hr_init & 0xFFFFFFFF) != _RPC_E_CHANGED_MODE:
            return None

        p_enum = ctypes.c_void_p()
        p_dev = ctypes.c_void_p()
        p_vol = ctypes.c_void_p()
        try:
            hr = ole32.CoCreateInstance(
                ctypes.byref(_CLSID_MMDeviceEnumerator),
                None,
                _CLSCTX_ALL,
                ctypes.byref(_IID_IMMDeviceEnumerator),
                ctypes.byref(p_enum),
            )
            if hr != 0 or not p_enum.value:
                return None

            get_default = _vtbl_fn(
                p_enum, 4, ctypes.c_long, ctypes.c_int, ctypes.c_int, ctypes.POINTER(ctypes.c_void_p)
            )
            if get_default(p_enum, 0, 0, ctypes.byref(p_dev)) != 0 or not p_dev.value:
                return None

            activate = _vtbl_fn(
                p_dev,
                3,
                ctypes.c_long,
                ctypes.POINTER(_GUID),
                wintypes.DWORD,
                ctypes.c_void_p,
                ctypes.POINTER(ctypes.c_void_p),
            )
            if activate(p_dev, ctypes.byref(_IID_IAudioEndpointVolume), _CLSCTX_ALL, None, ctypes.byref(p_vol)) != 0 or not p_vol.value:
                return None

            return fn(p_vol)
        except Exception:
            return None
        finally:
            for ptr in (p_vol, p_dev, p_enum):
                if ptr and ptr.value:
                    try:
                        _vtbl_fn(ptr, 2, wintypes.ULONG)(ptr)
                    except Exception:
                        pass
            if need_uninit:
                try:
                    ole32.CoUninitialize()
                except Exception:
                    pass

    def get_system_volume(self) -> tuple[float, bool] | None:
        """Return (volume_scalar 0.0..1.0, is_muted) or None if unavailable."""
        def _read(p_vol):
            get_vol = _vtbl_fn(p_vol, 9, ctypes.c_long, ctypes.POINTER(ctypes.c_float))
            get_mute = _vtbl_fn(p_vol, 15, ctypes.c_long, ctypes.POINTER(wintypes.BOOL))
            v = ctypes.c_float()
            m = wintypes.BOOL()
            if get_vol(p_vol, ctypes.byref(v)) != 0:
                return None
            if get_mute(p_vol, ctypes.byref(m)) != 0:
                return None
            return (float(v.value), bool(m.value))

        return self._with_endpoint(_read)

    def set_system_volume(self, volume_scalar: float, muted: bool) -> bool:
        vol_clamped = max(0.0, min(1.0, float(volume_scalar)))

        def _write(p_vol):
            set_vol = _vtbl_fn(p_vol, 7, ctypes.c_long, ctypes.c_float, ctypes.c_void_p)
            set_mute = _vtbl_fn(p_vol, 14, ctypes.c_long, wintypes.BOOL, ctypes.c_void_p)
            r1 = set_mute(p_vol, 1 if muted else 0, None)
            r2 = set_vol(p_vol, ctypes.c_float(vol_clamped), None)
            return r1 == 0 and r2 == 0

        return bool(self._with_endpoint(_write))

    def engage_alarm(self, target_volume_pct: int = 100, play_server_siren: bool = True) -> bool:
        """Unmute Windows, push volume to target_volume_pct, and loop the siren."""
        if not IS_WINDOWS:
            return False
        target = max(0.1, min(1.0, float(target_volume_pct) / 100.0))
        with self._lock:
            if self._silenced_for_cycle:
                return False
            current = self.get_system_volume()
            if not self._override_active:
                if current is not None:
                    self._saved_state = current
                self._override_active = True

            # Enforce unmute and minimum target volume even if user tries to mute Windows
            if current is None or current[1] or current[0] < target - 0.02:
                self.set_system_volume(target, muted=False)

            if play_server_siren and not self._siren_playing:
                wav_path = self._ensure_siren_file()
                if wav_path:
                    try:
                        winsound.PlaySound(
                            wav_path,
                            winsound.SND_FILENAME | winsound.SND_ASYNC | winsound.SND_LOOP,
                        )
                        self._siren_playing = True
                    except Exception as exc:
                        print(f"[AudioGuard] PlaySound loop error: {exc}", file=sys.stderr)
            return True

    def disengage_alarm(self, reset_silence: bool = True) -> None:
        """Stop the server siren and restore previous Windows volume & mute state."""
        if not IS_WINDOWS:
            return
        with self._lock:
            if self._siren_playing:
                try:
                    winsound.PlaySound(None, 0)
                except Exception:
                    pass
                self._siren_playing = False

            if self._override_active:
                saved = self._saved_state
                self._override_active = False
                self._saved_state = None
                if saved is not None:
                    self.set_system_volume(saved[0], muted=saved[1])

            if reset_silence:
                self._silenced_for_cycle = False

    def silence_current_cycle(self) -> None:
        """Silence alarm for the remainder of the current Level 3 cycle and restore volume."""
        with self._lock:
            self._silenced_for_cycle = True
        self.disengage_alarm(reset_silence=False)

    def test_alarm_burst(self, target_volume_pct: int = 100) -> bool:
        """Briefly unmute Windows, blast a 1.5s siren burst, and restore previous volume."""
        wav_path = self._ensure_siren_file()
        if not IS_WINDOWS or not wav_path:
            return False
        with self._lock:
            if self._test_running:
                return True
            self._test_running = True

        def _worker():
            saved = None
            should_restore = False
            try:
                target = max(0.1, min(1.0, float(target_volume_pct) / 100.0))
                with self._lock:
                    if not self._override_active:
                        saved = self.get_system_volume()
                        should_restore = saved is not None
                    self.set_system_volume(target, muted=False)
                winsound.PlaySound(
                    wav_path,
                    winsound.SND_FILENAME | winsound.SND_ASYNC | winsound.SND_LOOP,
                )
                time.sleep(1.5)
                with self._lock:
                    if not self._siren_playing:
                        winsound.PlaySound(None, 0)
                    if should_restore and not self._override_active and saved is not None:
                        self.set_system_volume(saved[0], muted=saved[1])
            except Exception as exc:
                print(f"[AudioGuard] test_alarm_burst error: {exc}", file=sys.stderr)
            finally:
                with self._lock:
                    self._test_running = False

        threading.Thread(target=_worker, daemon=True).start()
        return True


audio_guard = WindowsAudioGuard()
