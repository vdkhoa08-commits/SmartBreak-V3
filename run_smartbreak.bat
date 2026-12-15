@echo off
chcp 65001 >nul
title SmartBreak V3 - Launcher
cd /d "%~dp0"

echo =========================================================
echo   SMARTBREAK V3 - TU DONG KHOI CHAY VA MO GIAO DIEN WEB
echo =========================================================
echo.

if exist ".venv\Scripts\python.exe" goto :has_venv
echo [LOI] Khong tim thay moi truong Python tai .venv\Scripts\python.exe
pause
exit /b 1

:has_venv
echo [1/4] Kiem tra va don dep cong 8080 cu...
powershell -NoProfile -Command "$c = Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue; if ($c) { $c | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue } }" >nul 2>&1

echo [2/4] Dang khoi dong SmartBreak Server tai http://127.0.0.1:8080 ...
start "SmartBreak V3 Server" /MIN cmd /c ".\.venv\Scripts\python.exe -m uvicorn SERVER.app:app --host 127.0.0.1 --port 8080"

echo [3/4] Dang cho Server san sang va tu dong mo trinh duyet...
powershell -NoProfile -Command "for ($i=0; $i -lt 30; $i++) { try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8080/api/health' -TimeoutSec 1; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; Start-Sleep -Milliseconds 500 }; exit 1"
if %errorlevel% equ 0 goto :server_ready

echo       Server khoi dong hoi cham, dang mo trinh duyet - hay bam F5 neu chua tai kip...
start "" "http://127.0.0.1:8080/"
goto :start_tunnel

:server_ready
echo       Server da san sang! Dang mo giao dien tren trinh duyet...
start "" "http://127.0.0.1:8080/"

:start_tunnel
echo.
echo [4/4] Dang mo Cloudflare Tunnel de dung tren dien thoai...
echo ---------------------------------------------------------
echo   * Link Laptop : http://127.0.0.1:8080/
echo   * Link Admin  : http://127.0.0.1:8080/admin
echo   * Link Dien thoai trycloudflare.com se hien ben duoi:
echo   * Giu cua so nay mo khi dang dung. Muon tat han hay chay stop_smartbreak.bat
echo ---------------------------------------------------------
echo.

if not exist "cloudflared.exe" goto :no_tunnel
.\cloudflared.exe tunnel --url http://127.0.0.1:8080
exit /b 0

:no_tunnel
echo [THONG BAO] Khong thay cloudflared.exe, giao dien noi bo van dang chay tai http://127.0.0.1:8080/
pause
