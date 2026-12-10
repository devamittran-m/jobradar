@echo off
REM One-time setup for the SERVER version of Job Radar on Windows: scripts\setup-server-windows.bat
REM Requires Python 3.11+ (python.org, tick "Add to PATH") and Node.js 20+ (nodejs.org, LTS).
setlocal
cd /d "%~dp0\.."

echo [1/2] Backend: creating virtual environment and installing packages...
cd backend
python -m venv .venv || goto :error
call .venv\Scripts\python -m pip install --upgrade pip
call .venv\Scripts\pip install -r requirements.txt || goto :error
if not exist .env copy .env.example .env >nul
cd ..

echo [2/2] Frontend: installing packages...
cd frontend
call npm install || goto :error

cd ..

echo.
echo Setup complete. Start the app with: scripts\start-server-windows.bat
exit /b 0

:error
echo Setup failed - see the messages above.
exit /b 1
