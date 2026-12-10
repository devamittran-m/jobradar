# Local setup

Job Radar runs entirely on your computer with **no accounts or API keys**. It uses SQLite for data and a local folder for resumes.

## 1. Install the prerequisites (once)

| Tool | Where | Notes |
|---|---|---|
| Git | https://git-scm.com/downloads | Default options are fine |
| Python 3.11, 3.12 or 3.13 | https://www.python.org/downloads/ | **Windows: tick "Add python.exe to PATH"** in the installer |
| Node.js 20 or newer (LTS) | https://nodejs.org | Includes `npm` |

Check the installation in a new terminal (on Windows, use *Command Prompt* or *PowerShell*):

```bat
python --version
node --version
```

## 2. Get the code

```bat
git clone https://github.com/devamittran-m/jobradar.git
cd jobradar
```

## 3a. Windows: the easy way

```bat
scripts\setup-windows.bat
scripts\start-windows.bat
```

`setup-windows.bat` creates the Python virtual environment, installs the backend and frontend packages, and copies the
example config files. `start-windows.bat` opens two windows, one for the API on port 8000 and one for the web app on port 3000,
and then opens http://localhost:3000. To stop the app, close both windows.

## 3b. Windows: manual steps

Terminal 1 (backend):

```bat
cd backend
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
.venv\Scripts\uvicorn app.main:app --port 8000
```

Terminal 2 (frontend):

```bat
cd frontend
copy .env.example .env.local
npm install
npm run dev
```

Open **http://localhost:3000**.

> If PowerShell blocks `.venv\Scripts\activate`, you don't need it: the commands above call the venv programs directly.

## 3c. macOS / Linux

```bash
./scripts/dev.sh
```

Or run the same steps manually with `.venv/bin/...` in place of `.venv\Scripts\...`.

## 4. First use

1. Open **Discover**, type `Product Analyst` and press Enter.
2. Watch the per-source progress panel. Results appear while sources finish, usually within 20 to 40 seconds.
3. Open a result, then **Save**, **Track**, upload a resume in **Resume Library**, and set the status to **Applied**.

Your data is stored in `backend/jobradar.db` and resumes in `backend/uploads/`. Both are git-ignored. To start fresh, stop the
backend and delete both.

## Optional configuration

Copy `.env.example` to `backend/.env` and fill in only what you need, such as a Brave or Tavily key for web search, or SMTP for
e-mail. Restart the backend after making changes. Never commit `.env`.

## Running the tests

```bash
# Backend (from backend/). Install the test tools first:
.venv/bin/pip install -r requirements-dev.txt        # Windows: .venv\Scripts\pip ...
.venv/bin/python -m pytest -q
# To run against PostgreSQL instead of a temporary SQLite file:
TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/jobradar_test .venv/bin/python -m pytest -q

# Frontend end-to-end (from frontend/). This starts both servers itself and uses real job sources, so it needs internet:
npm run build
npx playwright install chromium   # first time only
npm run test:e2e
```

## Troubleshooting

| Problem | Fix |
|---|---|
| Pages show "Cannot reach the Job Radar backend…" | Make sure the backend window is running on port 8000 and `frontend/.env.local` has `NEXT_PUBLIC_API_URL=http://localhost:8000` |
| `python` is not recognised (Windows) | Reinstall Python with "Add to PATH" ticked, or use `py -3.12` in place of `python` |
| Port already in use | Close the other program, or run uvicorn with `--port 8001` and update `NEXT_PUBLIC_API_URL` to match |
| A source shows "failed" | It's usually a temporary network issue or rate limit at that site. The other sources still work, so retry later |
