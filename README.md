# Job Radar

A personal opportunity discovery and application tracking web app. You type a role (for example *Product Analyst*), and Job Radar
expands it into related titles, searches company career boards and public job APIs at the same time, removes duplicates and
shows real listings with the source of each one. A built-in tracker then covers the rest: saving and shortlisting listings,
tracking applications on a Kanban board, uploading resumes, and following up.

* **No fake data.** Every listing comes from a real source and links back to it. Missing salaries, deadlines or experience levels show as *Not disclosed*.
* **No paid APIs required.** Core search uses free, public job-board endpoints (Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee and five public job APIs). Web search (Brave or Tavily) and e-mail are optional.
* **Transparent coverage.** Every search lists which sources were searched, which returned results, which failed and why, and which can't be searched (for example LinkedIn and Naukri, which have no permitted public API).
* **Single user.** No accounts, billing or multi-tenant features. Once deployed, an optional access password protects it.
* **Responsive.** Works in a browser on a laptop, tablet or phone.

## Features

| Area | What you get |
|---|---|
| Discover | Search with role expansion, live per-source progress, filters (location, India/International/Remote, experience, type, company, industry, date posted, deadline, pay, source), card and table views |
| Jobs / Internships / Live Projects | Pre-filtered views of every opportunity found so far |
| Opportunity detail | Full description, responsibilities and qualifications when the source provides them; three separate links (original listing, company careers page, direct application); save, shortlist, track, notes, re-verify links |
| Companies | A persistent directory (152 verified career boards preloaded; it grows with every search) with company profiles, current openings, saved listings, your applications, notes, a "refresh careers page" action, and automatic detection of a company's careers board on supported platforms |
| My Applications | 12 statuses with full history, a Kanban board (drag and drop), table, calendar (interviews, assessments, follow-ups, deadlines) and history views, recruiter details, the resume and cover letter used, offer and rejection details, and manual entries. A snapshot of the job description is kept |
| Resume Library | Versioned PDF and DOCX uploads (never overwritten), notes, and a list of which applications used each file. Cover letters work the same way |
| Search History & Saved Searches | Repeat, save, rename, edit, delete, refresh, and an optional daily auto-refresh |
| Monitoring | A daily scheduled job that refreshes saved searches and tracked companies, detects new, changed and removed listings, and sends in-app notifications (plus optional e-mail) |
| Overview | Dashboard metrics computed live from the database, recent activity, upcoming interviews, follow-ups due, and a status breakdown |

## Architecture

```
frontend/   Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS v4 · shadcn-style UI · Lucide · Recharts
backend/    FastAPI · Pydantic v2 · SQLAlchemy 2 · Alembic · httpx (async source adapters)
database    SQLite locally (zero setup) · PostgreSQL (Supabase) in production
storage     Local disk locally · Supabase Storage (private bucket) in production
```

The browser talks only to the FastAPI backend (`NEXT_PUBLIC_API_URL`). The backend calls job sources server-side, so the
browser never sees API keys. A search runs in the background, and the UI polls for progress, which lets results appear while
slower sources are still running.

## Quick start (local)

Prerequisites: **Python 3.11+** and **Node.js 20+**.

### Windows

```bat
git clone https://github.com/devamittran-m/jobradar.git
cd jobradar
scripts\setup-windows.bat
scripts\start-windows.bat
```

Then open http://localhost:3000. Detailed manual steps are in [docs/LOCAL_SETUP.md](docs/LOCAL_SETUP.md).

### macOS / Linux

```bash
git clone https://github.com/devamittran-m/jobradar.git
cd jobradar
./scripts/dev.sh
```

No `.env` file is needed for local use. The backend creates `backend/jobradar.db` (SQLite) and runs migrations automatically.
API docs: http://localhost:8000/docs.

## Documentation

* [docs/LOCAL_SETUP.md](docs/LOCAL_SETUP.md): Windows, macOS and Linux setup, plus running the tests
* [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): a beginner, step-by-step guide to Supabase, Render and Vercel, with scheduled monitoring
* [docs/DATABASE.md](docs/DATABASE.md): schema overview, migrations and deduplication rules
* [docs/SOURCES.md](docs/SOURCES.md): every source, how it's accessed, its limits, and how to add more
* [docs/API.md](docs/API.md): REST API reference (interactive version at `/docs`)
* [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md): what's done, what's partial, test results and known limitations
* [.env.example](.env.example) (reference), [backend/.env.example](backend/.env.example) and [frontend/.env.example](frontend/.env.example): all configuration, with placeholders only

## Tests

```bash
cd backend && .venv/bin/python -m pytest -q          # 23 API, adapter and unit tests (SQLite or TEST_DATABASE_URL=postgres…)
cd frontend && npm run build && npx playwright test  # end-to-end workflow on desktop and mobile
```

## Responsible use

Job Radar only uses official or documented public endpoints. It doesn't log in to sites, bypass CAPTCHAs or anti-bot
protection, or scrape sites whose terms prohibit it, and it never submits applications for you.
