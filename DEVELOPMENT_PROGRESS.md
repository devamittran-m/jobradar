# Development progress

Last updated: 2026-12-10

## Summary

Job Radar now runs **entirely on GitHub**:

* the app is a static site on GitHub Pages;
* searches run from the browser straight to the job boards' public APIs;
* data lives in the browser's IndexedDB, and syncs between devices through a private GitHub repository the owner creates;
* a daily GitHub Actions workflow refreshes saved searches and can send e-mail.

The original FastAPI + PostgreSQL server version is still in `backend/`, and it is used when `NEXT_PUBLIC_API_URL` is set at build
time. Both versions have the same features and are tested (see below).

**Deployment status:** the code is merged into `main`, and the *Deploy to GitHub Pages* workflow is in place. GitHub Pages must be
switched on **once** by the owner (Settings → Pages → Source: *GitHub Actions*). The build agent had no permission to do that, so
the first deploy run failed with "Pages not enabled". After that, re-run the workflow; the app will then be at
https://devamittran-m.github.io/jobradar/.

## Features

### Complete

- **Discovery:** role expansion (17 curated role families plus generic variants, with opportunity-type words detected), concurrent multi-source search
  in the background, progressive results, a per-source status panel (searched, results, partial with failing boards named, failed,
  not configured, unavailable), unique, duplicate and new counts, and relevance ranking
- **Filters:** location, India/International/Remote, experience (fresher/entry/experienced), opportunity type (8), company, industry,
  date posted, deadline, paid/unpaid/disclosed, source. Card and table views, sorting, pagination
- **Jobs / Internships / Live Projects** pages over everything discovered so far
- **Opportunity detail:** sanitized full description, extracted responsibilities, qualifications and preferred skills, the three separate URLs
  (listing, careers page, direct apply, or an explicit "not provided"), save, shortlist, track, notes, re-fetch details, verify links,
  and every source listing the vacancy. "Not disclosed" is shown for missing data
- **Company directory:** 152 verified boards preloaded, automatic additions from searches, profiles with openings, saved listings, applications,
  notes, tracking, refresh history, careers-board refresh, ATS board detection from a URL or by probing the name, and add, edit and delete
- **Application tracker:** 12 statuses with history, a drag-and-drop Kanban board (plus a status menu for touch screens), table, calendar (month grid of
  interviews, assessments, follow-ups and deadlines) and history timeline, filters, manual applications, recruiter, offer and rejection fields,
  resume and cover letter used, events, follow-up dates, and a job-description snapshot preserved when an opportunity is tracked or saved
- **Resume library:** PDF and DOCX upload with content (magic-number) checks and a 10 MB limit, unlimited versions (never overwritten), names, notes,
  download, and a list of the applications that used each file. Cover letters work the same way. Storage is local disk or a private Supabase bucket
- **Search history and saved searches:** repeat, save, rename, edit filters and sources, delete, refresh now, and an auto-refresh flag
- **Monitoring:** a `POST /api/monitoring/run` endpoint (secured with `CRON_SECRET`) that refreshes auto-refresh saved searches and tracked companies,
  detects new, changed and removed listings, expires listings past their deadline or unseen for 30 days, and sends in-app notifications and optional SMTP e-mail.
  A GitHub Actions daily schedule is included
- **Overview dashboard:** live metrics, status and type charts, applications per week, recent applications, upcoming interviews,
  follow-ups due, and recently saved and recently discovered listings
- **Security:** optional access token (`APP_ACCESS_TOKEN`) with a login screen, a cron secret, CORS allow-list, server-side-only keys,
  HTML sanitization of job descriptions, upload validation, security headers on the frontend, and no secrets in the repository
- **Responsive UI:** sidebar on desktop, drawer on mobile. Verified by Playwright on a Pixel 7 viewport

### Partially complete or limited

- **Coverage depends on the company directory.** ATS sources can only search boards Job Radar knows about. It starts with 152 and grows as you
  search and add companies, but it isn't a full index of every employer. The optional web-search source (Brave or Tavily key) widens discovery
- **Aggregators are remote-focused.** Himalayas, Remotive, RemoteOK, Jobicy and Arbeitnow mostly list remote or European roles. India-specific
  job boards (Naukri, Internshala, Unstop and others) have no permitted public API, so they're listed as unavailable
- **Relevance:** matching is rule-based. Broad queries can include loosely related titles (for example a "Product Manager, Analytics"
  role for "Product Analyst"), but these rank below exact matches
- **Experience and type classification** is heuristic (keywords in the title and description). When unclear, it's shown as *Not specified*
- **Kanban drag-and-drop** uses HTML5 drag events, which mobile browsers don't support. On phones, use the status menu on each card

### Not implemented

- AI features (summaries, resume tailoring). These were intentionally left out because the core must work without paid APIs
- Push or SMS notifications. Only in-app notifications and optional e-mail exist
- Multi-user accounts (out of scope: single-user app)
- Automatic application submission (deliberately excluded)

## Sources

| Source | Status |
|---|---|
| Greenhouse, Lever, Ashby, SmartRecruiters, Workable | ✅ Working (verified against live APIs) |
| Recruitee | ✅ Adapter working. No preloaded boards; boards are added via the company directory |
| Himalayas, Remotive, RemoteOK, Jobicy, Arbeitnow | ✅ Working (public APIs, cached to respect rate limits) |
| Brave Search, Tavily | ⚙️ Optional. Each needs an API key from its provider; reported as "not configured" without one |
| LinkedIn, Indeed, Naukri, Foundit, Wellfound, Internshala, Unstop, AICTE | 🚫 Not searched: no permitted public API. Shown as unavailable with the reason |
| The Muse | 🚫 Not integrated: its public API returned HTTP 403 during development |

Details: [docs/SOURCES.md](docs/SOURCES.md).

## Tests and results

| Suite | Command | Result |
|---|---|---|
| Browser version, Playwright E2E full workflow (desktop): search *Product Analyst* live from the browser → open → company → save + shortlist → track → upload resume → link → Applied → follow-up → dashboard → tracker views | `npm run build && npm run test:e2e` | ✅ Passed against live sources |
| Browser version: every page loads, manual application, save via clip page / bookmarklet / "Also search on", mobile layout | (same) | ✅ Passed |
| Two-device sync (new records, newest edit wins, status kept, deletions, convergence) against a simulated GitHub API | `npm run test:sync` | ✅ 7/7 |
| Daily monitor in Node (as GitHub Actions runs it), saved search *Business Analyst* | `tsx scripts/monitor.ts` logic | ✅ 140 new results, incl. 64 from Himalayas |
| Data persists across full page reloads | E2E + manual | ✅ |
| Server version: backend unit, adapter and API tests on SQLite and PostgreSQL 16 | `pytest -q` | ✅ 23 passed |
| Server version: Playwright E2E | `E2E_MODE=server npm run test:e2e` | ✅ 5 passed |
| Type check and static build; GitHub CI (backend tests, typecheck, build, sync test) | `.github/workflows/ci.yml` | ✅ |

The backend tests cover role expansion, classification, HTML sanitization, ATS URL detection, adapters (Greenhouse, Lever and Ashby with
mocked HTTP, failure reporting, URL validation), a full search run (with a failing board reported as *partial*), re-run
idempotency, cross-source deduplication, save, shortlist and track, status history, events, calendar, dashboard metric changes, manual applications,
validation errors, resume validation, versioning, download and delete, Supabase Storage (mocked), saved searches, the auth token and
the cron secret.

The E2E workflow test runs: search *Product Analyst* with real results, open an opportunity, open its company, save it, track it,
upload a resume, link it, mark as Applied, set a follow-up, and confirm the dashboard metrics changed.

Live sample searches during development: *Product Analyst* returned 62 unique results from 7 sources (6 duplicates removed, 29 companies), and
*Data Analyst* returned 193 unique results (8 duplicates removed, 60 companies; 15 in India).

## Deployment status

- ✅ Merged into `main`. CI passes.
- ⏳ **GitHub Pages:** the owner needs to switch Pages on once (Settings → Pages → Source: **GitHub Actions**), then re-run
  *Actions → Deploy to GitHub Pages*. The build agent's GitHub access could not change repository settings.
- ✅ Prepared: `.github/workflows/pages.yml` (deploy) and `.github/workflows/monitor-pages.yml` (daily monitor; it does nothing
  until the `DATA_REPO` secret is set).
- Optional server version: `render.yaml`, `frontend/vercel.json`, `.github/workflows/monitoring-server.yml`, and
  [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Remaining steps (owner action needed)

1. Switch GitHub Pages on (above), then open https://devamittran-m.github.io/jobradar/.
2. Optional, recommended: create the private `jobradar-data` repository and a fine-grained token, then connect them in Settings on
   each device ([docs/GITHUB_PAGES.md](docs/GITHUB_PAGES.md)).
3. Optional: add the `DATA_REPO` and `DATA_REPO_TOKEN` secrets (plus SMTP secrets for e-mail) for daily monitoring while the app is
   closed.
4. Optional: drag **Save to Job Radar** to the bookmarks bar, or install the app on Android to share jobs into it.
