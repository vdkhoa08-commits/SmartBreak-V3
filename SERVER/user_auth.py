"""Persistent local user account & session management for SmartBreak V3.

Uses only Python's standard library (PBKDF2-HMAC-SHA256 password hashing,
constant-time digest comparison, and atomic JSON persistence).
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import secrets
import threading
import time
from datetime import datetime
from pathlib import Path
from typing import Any

USER_SESSION_COOKIE = "sb_user_session"
GUEST_MODE_COOKIE = "sb_guest_mode"
GUEST_ID_COOKIE = "sb_guest_id"
DEFAULT_SESSION_TTL = 7 * 24 * 3600      # 7 days
REMEMBER_SESSION_TTL = 30 * 24 * 3600    # 30 days
PBKDF2_ITERATIONS = 120_000

USERNAME_RE = re.compile(r"^[a-zA-Z0-9._-]{3,32}$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

USER_PREF_KEYS = (
    "profile",
    "lvl1_sec",
    "lvl2_sec",
    "lvl3_sec",
    "enforcement",
    "max_snoozes",
    "pause_on_not_worn",
    "sound_enabled",
    "force_system_volume",
    "desktop_notifications_enabled",
    "alarm_volume_pct",
    "snooze_minutes",
)


class AuthValidationError(Exception):
    def __init__(self, message: str, errors: dict[str, str] | None = None, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.errors = errors or {}
        self.status_code = status_code


def _atomic_write_json(path: Path, payload: Any) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, path)


def _hash_password(password: str, salt: str) -> str:
    dk = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        PBKDF2_ITERATIONS,
    )
    return dk.hex()


def _now_iso() -> str:
    return datetime.now().isoformat(timespec="seconds")


def _sanitize_user(raw: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": raw["id"],
        "username": raw["username"],
        "display_name": raw["display_name"],
        "email": raw.get("email", ""),
        "role": raw.get("role", "user"),
        "created_at": raw.get("created_at", ""),
        "last_login_at": raw.get("last_login_at", ""),
        "preferences": dict(raw.get("preferences") or {}),
    }


class UserAuthStore:
    """Thread-safe local user registry and session store."""

    def __init__(self, data_dir: Path) -> None:
        self._data_dir = data_dir
        self._users_path = data_dir / "users.json"
        self._sessions_path = data_dir / "user_sessions.json"
        self._lock = threading.Lock()
        self._users: dict[str, dict[str, Any]] = {}
        self._sessions: dict[str, dict[str, Any]] = {}
        self.load()

    def load(self) -> None:
        with self._lock:
            self._users = {}
            if self._users_path.exists():
                try:
                    raw = json.loads(self._users_path.read_text(encoding="utf-8"))
                    if isinstance(raw, dict):
                        for uid, u in raw.items():
                            if isinstance(u, dict) and u.get("username") and u.get("password_hash"):
                                self._users[uid] = u
                except Exception:
                    self._users = {}

            self._sessions = {}
            now = time.time()
            if self._sessions_path.exists():
                try:
                    raw_s = json.loads(self._sessions_path.read_text(encoding="utf-8"))
                    if isinstance(raw_s, dict):
                        for tok, info in raw_s.items():
                            if (
                                isinstance(info, dict)
                                and info.get("user_id") in self._users
                                and float(info.get("expires_at", 0)) > now
                            ):
                                self._sessions[tok] = info
                except Exception:
                    self._sessions = {}

    def _persist_users_unlocked(self) -> None:
        self._data_dir.mkdir(parents=True, exist_ok=True)
        _atomic_write_json(self._users_path, self._users)

    def _persist_sessions_unlocked(self) -> None:
        self._data_dir.mkdir(parents=True, exist_ok=True)
        now = time.time()
        expired = [t for t, info in self._sessions.items() if float(info.get("expires_at", 0)) <= now]
        for t in expired:
            self._sessions.pop(t, None)
        _atomic_write_json(self._sessions_path, self._sessions)

    def _create_session_unlocked(self, user_id: str, remember: bool = False) -> tuple[str, int]:
        ttl = REMEMBER_SESSION_TTL if remember else DEFAULT_SESSION_TTL
        token = secrets.token_urlsafe(32)
        self._sessions[token] = {
            "user_id": user_id,
            "created_at": _now_iso(),
            "expires_at": time.time() + ttl,
        }
        self._persist_sessions_unlocked()
        return token, ttl

    def user_count(self) -> int:
        with self._lock:
            return len(self._users)

    def register(
        self,
        display_name: str,
        username: str,
        email: str,
        password: str,
        confirm_password: str,
        initial_prefs: dict[str, Any] | None = None,
    ) -> tuple[dict[str, Any], str, int]:
        display_name = (display_name or "").strip()
        username_raw = (username or "").strip()
        username_norm = username_raw.lower()
        email_norm = (email or "").strip().lower()
        password = password or ""
        confirm_password = confirm_password or ""

        errors: dict[str, str] = {}
        if len(display_name) < 2 or len(display_name) > 50:
            errors["display_name"] = "Họ tên hiển thị phải từ 2 đến 50 ký tự."
        if not USERNAME_RE.match(username_raw):
            errors["username"] = "Tên đăng nhập gồm 3 đến 32 ký tự (chữ cái, số, dấu chấm, gạch dưới hoặc gạch ngang)."
        if email_norm and not EMAIL_RE.match(email_norm):
            errors["email"] = "Định dạng email không hợp lệ."
        if len(password) < 6 or len(password) > 72:
            errors["password"] = "Mật khẩu phải từ 6 đến 72 ký tự."
        if password != confirm_password:
            errors["confirm_password"] = "Mật khẩu xác nhận không khớp."

        if errors:
            raise AuthValidationError("Vui lòng kiểm tra lại thông tin đăng ký.", errors=errors, status_code=400)

        with self._lock:
            for existing in self._users.values():
                if existing["username"].lower() == username_norm:
                    errors["username"] = "Tên đăng nhập này đã được sử dụng."
                if email_norm and existing.get("email", "").lower() == email_norm:
                    errors["email"] = "Email này đã được đăng ký cho tài khoản khác."
            if errors:
                raise AuthValidationError("Thông tin đăng ký đã tồn tại.", errors=errors, status_code=409)

            uid = secrets.token_hex(8)
            salt = secrets.token_hex(16)
            now = _now_iso()
            prefs = {}
            if isinstance(initial_prefs, dict):
                for k in USER_PREF_KEYS:
                    if k in initial_prefs:
                        prefs[k] = initial_prefs[k]

            record = {
                "id": uid,
                "username": username_norm,
                "display_name": display_name,
                "email": email_norm,
                "role": "user",
                "password_salt": salt,
                "password_hash": _hash_password(password, salt),
                "created_at": now,
                "last_login_at": now,
                "preferences": prefs,
            }
            self._users[uid] = record
            self._persist_users_unlocked()
            token, ttl = self._create_session_unlocked(uid, remember=True)
            return _sanitize_user(record), token, ttl

    def authenticate(
        self,
        identifier: str,
        password: str,
        remember: bool = False,
    ) -> tuple[dict[str, Any], str, int]:
        ident = (identifier or "").strip().lower()
        password = password or ""
        errors: dict[str, str] = {}
        if not ident:
            errors["identifier"] = "Vui lòng nhập tên đăng nhập hoặc email."
        if not password:
            errors["password"] = "Vui lòng nhập mật khẩu."
        if errors:
            raise AuthValidationError("Vui lòng điền đầy đủ thông tin đăng nhập.", errors=errors, status_code=400)

        with self._lock:
            matched: dict[str, Any] | None = None
            for u in self._users.values():
                if u["username"].lower() == ident or (u.get("email") and u["email"].lower() == ident):
                    matched = u
                    break

            if matched is None:
                raise AuthValidationError(
                    "Tên đăng nhập/email hoặc mật khẩu không đúng.",
                    errors={"identifier": "Không tìm thấy tài khoản hoặc mật khẩu sai."},
                    status_code=401,
                )

            digest = _hash_password(password, matched["password_salt"])
            if not hmac.compare_digest(digest, matched["password_hash"]):
                raise AuthValidationError(
                    "Tên đăng nhập/email hoặc mật khẩu không đúng.",
                    errors={"password": "Mật khẩu không chính xác."},
                    status_code=401,
                )

            matched["last_login_at"] = _now_iso()
            self._persist_users_unlocked()
            token, ttl = self._create_session_unlocked(matched["id"], remember=remember)
            return _sanitize_user(matched), token, ttl

    def get_user_by_session(self, token: str) -> dict[str, Any] | None:
        if not token:
            return None
        now = time.time()
        with self._lock:
            info = self._sessions.get(token)
            if not info:
                return None
            if float(info.get("expires_at", 0)) <= now:
                self._sessions.pop(token, None)
                self._persist_sessions_unlocked()
                return None
            user = self._users.get(info.get("user_id", ""))
            if not user:
                return None
            return _sanitize_user(user)

    def logout(self, token: str) -> None:
        if not token:
            return
        with self._lock:
            if token in self._sessions:
                self._sessions.pop(token, None)
                self._persist_sessions_unlocked()

    def update_profile(self, user_id: str, display_name: str, email: str) -> dict[str, Any]:
        display_name = (display_name or "").strip()
        email_norm = (email or "").strip().lower()
        errors: dict[str, str] = {}
        if len(display_name) < 2 or len(display_name) > 50:
            errors["display_name"] = "Họ tên hiển thị phải từ 2 đến 50 ký tự."
        if email_norm and not EMAIL_RE.match(email_norm):
            errors["email"] = "Định dạng email không hợp lệ."
        if errors:
            raise AuthValidationError("Thông tin hồ sơ chưa hợp lệ.", errors=errors, status_code=400)

        with self._lock:
            user = self._users.get(user_id)
            if not user:
                raise AuthValidationError("Không tìm thấy tài khoản.", status_code=404)
            if email_norm:
                for uid, other in self._users.items():
                    if uid != user_id and other.get("email", "").lower() == email_norm:
                        raise AuthValidationError(
                            "Email này đã được dùng bởi tài khoản khác.",
                            errors={"email": "Email này đã được sử dụng."},
                            status_code=409,
                        )
            user["display_name"] = display_name
            user["email"] = email_norm
            self._persist_users_unlocked()
            return _sanitize_user(user)

    def change_password(
        self,
        user_id: str,
        current_password: str,
        new_password: str,
        confirm_password: str,
    ) -> None:
        current_password = current_password or ""
        new_password = new_password or ""
        confirm_password = confirm_password or ""
        errors: dict[str, str] = {}
        if not current_password:
            errors["current_password"] = "Vui lòng nhập mật khẩu hiện tại."
        if len(new_password) < 6 or len(new_password) > 72:
            errors["new_password"] = "Mật khẩu mới phải từ 6 đến 72 ký tự."
        if new_password != confirm_password:
            errors["confirm_password"] = "Mật khẩu xác nhận không khớp."
        if errors:
            raise AuthValidationError("Vui lòng kiểm tra lại thông tin đổi mật khẩu.", errors=errors, status_code=400)

        with self._lock:
            user = self._users.get(user_id)
            if not user:
                raise AuthValidationError("Không tìm thấy tài khoản.", status_code=404)
            cur_hash = _hash_password(current_password, user["password_salt"])
            if not hmac.compare_digest(cur_hash, user["password_hash"]):
                raise AuthValidationError(
                    "Mật khẩu hiện tại không đúng.",
                    errors={"current_password": "Mật khẩu hiện tại không chính xác."},
                    status_code=401,
                )
            new_salt = secrets.token_hex(16)
            user["password_salt"] = new_salt
            user["password_hash"] = _hash_password(new_password, new_salt)
            self._persist_users_unlocked()

    def save_user_preferences(self, user_id: str, raw_settings: dict[str, Any]) -> None:
        if not user_id or not isinstance(raw_settings, dict):
            return
        with self._lock:
            user = self._users.get(user_id)
            if not user:
                return
            prefs = dict(user.get("preferences") or {})
            for k in USER_PREF_KEYS:
                if k in raw_settings:
                    prefs[k] = raw_settings[k]
            user["preferences"] = prefs
            self._persist_users_unlocked()
