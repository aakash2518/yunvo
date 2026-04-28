@echo off
:: Yunvo Admin Service - Starts silently with admin privileges
:: This runs the firewall helper on port 3002 in a hidden window

:: Check if already admin
net session >nul 2>&1
if %errorlevel% == 0 (
    goto :RUN
)

:: Not admin - re-launch as admin with hidden window
powershell -Command "Start-Process cmd -ArgumentList '/c cd /d \"%~dp0\" && node server/admin-service.js' -Verb RunAs -WindowStyle Minimized"
echo [Admin Service] Started in background (minimized). You can close this window.
exit /b

:RUN
cd /d "%~dp0"
node server/admin-service.js
