@echo off
REM Starts Job Radar (browser-only version) on http://localhost:3000
setlocal
cd /d "%~dp0\..\frontend"
start "" cmd /c "timeout /t 8 /nobreak >nul && start http://localhost:3000"
npm run dev
