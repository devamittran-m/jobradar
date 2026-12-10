@echo off
REM One-time setup for Job Radar on Windows (browser-only version). Needs Node.js 20+ from nodejs.org (LTS).
setlocal
cd /d "%~dp0\..\frontend"
call npm install || goto :error
echo.
echo Setup complete. Start the app with: scripts\start-windows.bat
exit /b 0
:error
echo Setup failed - see the messages above.
exit /b 1
