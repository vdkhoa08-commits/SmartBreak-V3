@echo off
chcp 65001 >nul
title SmartBreak V3 - Stopper
echo Dang tat SmartBreak Server va Cloudflare Tunnel...
powershell -NoProfile -Command "$c = Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue; if ($c) { $c | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue } }" >nul 2>&1
taskkill /F /IM cloudflared.exe >nul 2>&1
echo Da tat xong toan bo tien trinh SmartBreak V3!
timeout /t 2 /nobreak >nul
