@echo off
REM Starts the Job Radar API (port 8000) and web app (port 3000) in two windows.
setlocal
cd /d "%~dp0\.."
start "Job Radar API" cmd /k "cd backend && .venv\Scripts\uvicorn app.main:app --port 8000"
start "Job Radar Web" cmd /k "cd frontend && set NEXT_PUBLIC_API_URL=http://localhost:8000&& npm run dev"
echo Waiting for the servers to start...
timeout /t 8 /nobreak >nul
start http://localhost:3000
