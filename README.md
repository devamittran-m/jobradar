# Job Radar

A personal opportunity discovery and application tracking web app. You type a role (for example *Product Analyst*), and Job Radar
expands it into related titles, searches company career boards and public job APIs at the same time, removes duplicates and
shows real listings with the source of each one. A built-in tracker then covers the rest: saving and shortlisting listings,
tracking applications on a Kanban board, uploading resumes, and following up.

* **No fake data.** Every listing comes from a real source and links back to it. Missing salaries, deadlines or experience levels show as *Not disclosed*.
* **No paid APIs required.** Core search uses free, public job-board endpoints (Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee and five public job APIs). Web search (Brave or Tavily) and e-mail are optional.
* **Transparent coverage.** Every search lists which sources were searched, which returned results, which failed and why, and which can't be searched (for example LinkedIn and Naukri, which have no permitted public API).
* **Single user.** No accounts, billing or multi-tenant features.
* **Runs entirely on GitHub, for free.** The app is hosted on GitHub Pages; searches run in your browser, straight to the job boards; your data stays in your browser and (optionally) syncs between your laptop and phone through a **private** GitHub repository of yours.
* **Responsive.** Works in a browser on a laptop, tablet or phone, and can be installed to an Android home screen.
* **Jobs from LinkedIn, Naukri, Internshala & co.** "Also search on…" buttons open the same search there with your own login, and a one-click **Save to Job Radar** button (bookmarklet / Android share) copies any job you're viewing into your tracker.

**Live app:** https://devamittran-m.github.io/jobradar/ (published automatically from `main` by GitHub Actions; see [docs/GITHUB_PAGES.md](docs/GITHUB_PAGES.md)).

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
frontend/                 Next.js 15 static export · React 19 · TypeScript · Tailwind CSS v4 · shadcn-style UI · Lucide · Recharts
frontend/src/lib/local/   the whole backend, in TypeScript, running in your browser:
                          source adapters, role expansion, dedup, tracker, resumes, monitoring, IndexedDB storage, GitHub sync
frontend/scripts/monitor.ts   the same code run daily by GitHub Actions (refreshes saved searches while the app is closed, optional e-mail)
backend/                  optional SERVER version: FastAPI · SQLAlchemy · Alembic · Postgres/Supabase (see docs/DEPLOYMENT.md)
```

**GitHub version (default).** GitHub Pages serves the app as static files. When you search, your browser calls the job boards'
public APIs directly (they allow this). Your data is kept in the browser's IndexedDB; connect a private GitHub repository in
Settings → *Sync between your devices* and it is synced there (`jobradar.json` + your resume files), so the same data appears on
every device. A scheduled GitHub Actions workflow re-runs your auto-refresh saved searches daily and can e-mail you new results.

**Server version (optional).** Set `NEXT_PUBLIC_API_URL` at build time and the same web app talks to the FastAPI backend instead
(Render + Supabase + Vercel). Both versions have the same features; see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Quick start

**Use it online:** open https://devamittran-m.github.io/jobradar/ on your laptop or phone. That's it. To have the same data on
all your devices, follow *Sync* in [docs/GITHUB_PAGES.md](docs/GITHUB_PAGES.md) (about 3 minutes, GitHub account only).

**Run it locally (Windows)**, needs Node.js 20+:

```bat
git clone https://github.com/devamittran-m/jobradar.git
cd jobradar
scripts\setup-windows.bat
scripts\start-windows.bat
```

Then open http://localhost:3000. On macOS / Linux run `./scripts/dev.sh`. Details and the server version: [docs/LOCAL_SETUP.md](docs/LOCAL_SETUP.md).

## Documentation

* [docs/GITHUB_PAGES.md](docs/GITHUB_PAGES.md): the GitHub-only version: hosting, sync between devices, daily monitoring and e-mail, "Save to Job Radar"
* [docs/LOCAL_SETUP.md](docs/LOCAL_SETUP.md): Windows, macOS and Linux setup, plus running the tests
* [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): the optional server version on Supabase, Render and Vercel
* [docs/DATABASE.md](docs/DATABASE.md): schema overview, migrations and deduplication rules
* [docs/SOURCES.md](docs/SOURCES.md): every source, how it's accessed, its limits, and how to add more
* [docs/API.md](docs/API.md): REST API reference (interactive version at `/docs`)
* [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md): what's done, what's partial, test results and known limitations
* [.env.example](.env.example) (reference), [backend/.env.example](backend/.env.example) and [frontend/.env.example](frontend/.env.example): all configuration, with placeholders only

## Tests

```bash
cd frontend && npm run build && npx playwright test  # end-to-end workflow (real live search) on desktop and mobile, browser version
cd frontend && npm run test:sync                     # two-device sync against a simulated GitHub API
cd backend && .venv/bin/python -m pytest -q          # server version: 23 API, adapter and unit tests
```

## Responsible use

Job Radar only uses official or documented public endpoints. It doesn't log in to sites, bypass CAPTCHAs or anti-bot
protection, or scrape sites whose terms prohibit it, and it never submits applications for you. The "Save to Job Radar"
button only reads the single page you are looking at, when you click it.
