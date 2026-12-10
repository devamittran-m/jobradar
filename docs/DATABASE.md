# Database

* **Local:** SQLite file `backend/jobradar.db`, created automatically, using WAL mode with foreign keys on.
* **Production:** PostgreSQL (Supabase), via `DATABASE_URL`. Both `postgres://` and `postgresql://` URLs work, because the app switches them to the psycopg 3 driver.
* **ORM / migrations:** SQLAlchemy 2 models in `backend/app/models.py`, Alembic migrations in `backend/alembic/versions/`.

## Migrations

Migrations run **automatically at start-up** (`AUTO_MIGRATE=true`, the default). The 152 verified company boards are also
seeded on first start, and the seeding is idempotent.

To run them by hand:

```bash
cd backend
.venv/bin/alembic upgrade head                 # apply all migrations (uses DATABASE_URL or the local SQLite default)
.venv/bin/alembic current                      # show the current revision
```

After changing `models.py`, create a new migration:

```bash
.venv/bin/alembic revision --autogenerate -m "describe the change"
# review the generated file in alembic/versions/, then:
.venv/bin/alembic upgrade head
```

Migrations use batch mode, so `ALTER TABLE` also works on SQLite. The initial migration has been tested on SQLite and PostgreSQL 16
(`alembic check` reports no drift), and the backend test suite passes on both.

## Tables

| Table | Purpose |
|---|---|
| `companies` | Persistent company directory: website, careers page, LinkedIn, industry, HQ, locations, ATS platform and token (unique together), tracked flag, notes, cached counts (active vacancies, saved, applications), last checked |
| `company_checks` | Each careers-board refresh: status, jobs found, new or removed counts, error |
| `opportunities` | One row per unique vacancy: all normalized fields (title, location, workplace, type, experience, salary, dates, description, sections), the 3 URLs, status (`active` / `removed` / `expired`), first and last seen, last verified, `dedupe_key`, `content_hash`, shortlist flag, notes |
| `opportunity_sources` | Every source that lists the vacancy, with its own external ID and URLs. Unique on (`source`, `external_id`) |
| `opportunity_snapshots` | Frozen copies of a job's details, taken when it's saved, tracked, or changes |
| `saved_opportunities` | Saved listings |
| `applications` | The tracker: company, title, type, URLs, status, dates (discovered, saved, applied, follow-up), resume and cover letter used, recruiter details, callback, rejection reason, offer details, notes. It can exist without an opportunity (manual entry) |
| `application_status_history` | Every status change, with a timestamp and note |
| `application_events` | Interviews, assessments, follow-ups, calls and other dated events |
| `resumes`, `cover_letters` | Uploaded file metadata. The file itself lives on local disk or in Supabase Storage under a unique path |
| `saved_searches` | Name, query, filters, sources, auto-refresh flag, last run and count |
| `search_history` | Each search run: query, expanded keywords, filters, sources, status, raw, unique, duplicate, new and company counts, timing |
| `search_source_runs` | Per-source outcome of each search run (status, result count, boards checked and failed, message) |
| `search_results` | Which opportunities each search returned, with match score |
| `notifications` | In-app notifications (new opportunities, changes, monitoring summaries) |
| `user_settings` | Key/value preferences |

All tables have `created_at`, and mutable ones also have `updated_at`, stored in UTC. Foreign keys cascade or set null as appropriate,
so deleting a company keeps your applications and only unlinks them.

## Deduplication

When a job comes in from any source (`services/ingest.py → ingest_job`), Job Radar looks for an existing opportunity in this order:

1. **Same source and external ID**, the strongest match.
2. **Same original listing URL.**
3. **Same `dedupe_key`**, a hash of the normalized company name, normalized title (lower-case, punctuation removed, gender markers like *(m/w/d)* stripped) and normalized location.
4. **Cross-source remote match:** a remote listing with the same company and normalized title as an active remote vacancy.

If a match is found, the new source is attached in `opportunity_sources` and fields are merged. Company ATS data (priority 10) beats
manual entries (5), which beat job aggregators (1). An aggregator never overwrites a company board's apply URL or description.
Each search reports the raw count, the unique count and the number of duplicates removed.

## Change and removal detection

* **Changed:** when a fully fetched listing's content hash changes, the old version is stored in `opportunity_snapshots` (reason `changed`).
* **Removed:** after a complete board fetch (Greenhouse, Lever, Ashby, Workable, Recruitee), active listings from that board that are no longer present
  are marked `removed`, unless another source saw them more recently.
* **Expired:** monitoring marks listings `expired` when their deadline has passed, or when no source has seen them for 30 days.

Saved and tracked jobs keep their snapshot, so you can still read the description after the original listing disappears.
