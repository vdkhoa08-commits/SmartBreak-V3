"""Native Windows desktop toast notifications for SmartBreak V3.

Uses only the Python standard library and Windows PowerShell WinRT Toast APIs
(with automatic NotifyIcon balloon fallback) so SmartBreak can show corner
system notifications even when the browser window is minimized or hidden.
"""
from __future__ import annotations

import base64
import html
import os
import subprocess
import sys
import threading
import time
from pathlib import Path

IS_WINDOWS = sys.platform == "win32"


def _xml_escape(text: str) -> str:
    return html.escape(str(text or ""), quote=True)


class DesktopNotifier:
    """Thread-safe, non-blocking Windows Toast notification dispatcher."""

    def __init__(self, icon_path: Path | None = None) -> None:
        self._lock = threading.Lock()
        self._last_sent: dict[str, float] = {}
        self._icon_path = icon_path
        self._app_id = "SmartBreak.PostureMonitor.V3"

    def is_available(self) -> bool:
        return IS_WINDOWS

    def notify(
        self,
        title: str,
        message: str,
        category: str = "general",
        cooldown_sec: float = 0.0,
        urgent: bool = False,
    ) -> bool:
        """Dispatch a Windows corner toast asynchronously without blocking caller."""
        if not IS_WINDOWS:
            return False

        now = time.monotonic()
        with self._lock:
            last = self._last_sent.get(category, 0.0)
            if cooldown_sec > 0.0 and (now - last) < cooldown_sec:
                return False
            self._last_sent[category] = now

        t = threading.Thread(
            target=self._send_windows_toast,
            args=(str(title), str(message), bool(urgent)),
            daemon=True,
        )
        t.start()
        return True

    def _build_ps_script(self, title: str, message: str, urgent: bool) -> str:
        safe_title = _xml_escape(title)
        safe_msg = _xml_escape(message)
        scenario = ' scenario="reminder"' if urgent else ""
        icon_xml = ""
        if self._icon_path and self._icon_path.exists():
            icon_uri = self._icon_path.resolve().as_uri()
            icon_xml = f'<image placement="appLogoOverride" hint-crop="circle" src="{_xml_escape(icon_uri)}"/>'

        toast_xml = (
            f'<toast{scenario}>'
            f'<visual><binding template="ToastGeneric">'
            f'{icon_xml}'
            f'<text>{safe_title}</text>'
            f'<text>{safe_msg}</text>'
            f'</binding></visual>'
            f'<audio src="ms-winsoundevent:Notification.Default"/>'
            f'</toast>'
        )

        # Pass text via single-quoted PowerShell literals (escape ' as '')
        ps_xml = toast_xml.replace("'", "''")
        ps_title = title.replace("'", "''")
        ps_msg = message.replace("'", "''")

        return f"""
$ErrorActionPreference = 'Stop'
try {{
  [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
  [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
  $xml = New-Object Windows.Data.Xml.Dom.XmlDocument
  $xml.LoadXml('{ps_xml}')
  $toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
  $appId = '{{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}}\\WindowsPowerShell\\v1.0\\powershell.exe'
  $notifier = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId)
  $notifier.Show($toast)
}} catch {{
  try {{
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    $ni = New-Object System.Windows.Forms.NotifyIcon
    $ni.Icon = [System.Drawing.SystemIcons]::Information
    $ni.BalloonTipTitle = '{ps_title}'
    $ni.BalloonTipText = '{ps_msg}'
    $ni.Visible = $true
    $ni.ShowBalloonTip(5000)
    Start-Sleep -Milliseconds 5200
    $ni.Dispose()
  }} catch {{}}
}}
""".strip()

    def _send_windows_toast(self, title: str, message: str, urgent: bool) -> None:
        try:
            script = self._build_ps_script(title, message, urgent)
            encoded = base64.b64encode(script.encode("utf-16le")).decode("ascii")
            creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
            subprocess.run(
                [
                    "powershell.exe",
                    "-NoProfile",
                    "-NonInteractive",
                    "-WindowStyle",
                    "Hidden",
                    "-EncodedCommand",
                    encoded,
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=12,
                creationflags=creation_flags,
            )
        except Exception as exc:
            print(f"[Notifier] Windows toast failed: {exc}", file=sys.stderr)


desktop_notifier = DesktopNotifier(
    icon_path=Path(__file__).resolve().parent.parent / "WEB" / "logo.png"
)
