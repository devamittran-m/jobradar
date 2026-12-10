# Local setup

You don't have to install anything to use Job Radar: it runs online at https://devamittran-m.github.io/jobradar/.
Run it locally only if you want to change the code or test it. Locally, it also needs **no accounts or API keys**.

## 1. Install the prerequisites (once)

| Tool | Where | Notes |
|---|---|---|
| Git | https://git-scm.com/downloads | The default options are fine |
| Node.js 20 or newer (LTS) | https://nodejs.org | Includes `npm` |
| Python 3.11–3.13 | https://www.python.org/downloads/ | **Only for the optional server version.** On Windows, tick "Add python.exe to PATH" |

## 2. Get the code

```bat
git clone https://github.com/devamittran-m/jobradar.git
cd jobradar
```

## 3. Start Job Radar (browser-only version, the same as the online app)

Windows:

```bat
scripts\setup-windows.bat
scripts\start-windows.bat
```

macOS / Linux: `./scripts/dev.sh`.

The manual steps are `cd frontend`, `npm install` and `npm run dev`. Then open **http://localhost:3000**.

Your data is stored in this browser, under `localhost:3000`, which is separate from the online app's data. To move data between
them, connect both to the same sync repository, or use **Settings → Export / Import**.

To produce exactly what GitHub Pages serves: run `npm run build` (output in `frontend/out/`), then `npm start` to serve it on port 3000.

## 4. First use

1. Open **Discover**, type `Product Analyst` and press Enter.
2. Watch the per-source progress panel. Results appear as each source finishes, usually within 20–40 seconds.
3. Open a result, then **Save** it and **Add to tracker**. Upload a resume in **Resume Library**, and set the status to **Applied**.

## Optional: the server version (FastAPI + SQLite/PostgreSQL)

```bat
scripts\setup-server-windows.bat
scripts\start-server-windows.bat
```

On macOS / Linux, run `./scripts/dev-server.sh`.

These scripts start the API on port 8000 and the web app with `NEXT_PUBLIC_API_URL=http://localhost:8000`. Data goes in
`backend/jobradar.db` and resumes in `backend/uploads/`. Optional settings, such as Brave or Tavily search keys and SMTP, are
read from `backend/.env`; copy it from `.env.example`. Never commit `.env`.

## Running the tests

```bash
cd frontend
npx playwright install chromium   # first time only
npm run build                      # browser version
npm run test:e2e                   # full workflow with real live search, desktop + mobile (needs internet)
npm run test:sync                  # two-device sync against a simulated GitHub API

# Server version
cd backend
.venv/bin/pip install -r requirements-dev.txt        # Windows: .venv\Scripts\pip ...
.venv/bin/python -m pytest -q                         # TEST_DATABASE_URL=postgresql://... to use PostgreSQL
cd ../frontend && NEXT_PUBLIC_API_URL=http://localhost:8000 npm run build && E2E_MODE=server npm run test:e2e
```

## Troubleshooting

| Problem | Fix |
|---|---|
| A source shows "failed" | Usually a temporary network problem or a rate limit at that site (for example Workable's *HTTP 429*). The other sources still work. Try again later |
| Sync says the token was rejected | The token expired or is for a different repository. Create a new fine-grained token with **Contents: Read and write** on your data repository (see [GITHUB_PAGES.md](GITHUB_PAGES.md)) |
| "Cannot reach the Job Radar backend…" | Only in the server version: start the backend on port 8000 |
| Port 3000 already in use | Close the other program, or run `npx next dev -p 3001` |
