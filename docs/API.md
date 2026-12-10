# Job Radar REST API

Base URL: `http://localhost:8000` locally, or your Render URL in production. Every endpoint is under `/api`.
**Interactive docs with request and response schemas:** `/docs` (Swagger UI) and `/redoc`. The raw OpenAPI spec is at `/openapi.json`.

## Conventions

* **Auth:** if the server has `APP_ACCESS_TOKEN` set, send `Authorization: Bearer <token>` on every request except `/api/health`,
  `/api/auth/check` and `/api/monitoring/run`. Without the token, requests get `401`.
* **Pagination:** list endpoints take `page` (from 1) and `page_size` (usually max 100) and return `{items, total, page, page_size}`.
* **Errors:** JSON `{"detail": "..."}` with `404` (not found), `409` (conflict or duplicate), `422` (validation), `503` (database
  unavailable) or `500`.
* **Dates:** ISO 8601. Timestamps are UTC.
* **Enumerations**
  * Opportunity types: `full_time`, `part_time`, `internship`, `live_project`, `apprenticeship`, `graduate_programme`, `research`, `contract`
  * Experience: `fresher`, `entry`, `experienced`, `not_specified`
  * Application statuses: `discovered`, `saved`, `shortlisted`, `prepared`, `applied`, `assessment`, `interview_scheduled`,
    `interview_completed`, `offer`, `rejected`, `withdrawn`, `no_response`

## System

| Method | Path | Description |
|---|---|---|
| GET | `/api/health` | Liveness and database check: `{status, database, database_engine, auth_required}` |
| GET | `/api/auth/check` | Returns 200 if the bearer token is valid (or none is required) |
| POST | `/api/monitoring/run?max_companies=60` | Runs scheduled monitoring. Requires the `X-Cron-Secret` header (or the access token). Open without secrets only on local SQLite |
| GET / PUT | `/api/settings` | Preferences, plus integration status (never secret values) |
| GET | `/api/notifications` | Recent notifications (`?unread=true&limit=50`) |
| POST | `/api/notifications/{id}/read`, `/api/notifications/read-all` | Mark notifications as read |
| GET | `/api/storage/status` | Which file-storage backend is active |

## Search

| Method | Path | Description |
|---|---|---|
| GET | `/api/sources` | Every source with kind, configured or unavailable status, and reason |
| GET | `/api/search/expand?q=` | Preview role expansion and the detected type hint |
| POST | `/api/search` | Starts a search and returns **202** with the run (`id`, per-source status). Body below |
| GET | `/api/search/{id}` | Progress: overall status (`pending` / `running` / `completed` / `partial` / `failed` / `interrupted`), counts (raw, unique, duplicates, new, companies discovered), per-source runs |
| GET | `/api/search/{id}/results` | The run's opportunities, with the same filters as `/api/opportunities` and sorted by relevance by default |
| GET | `/api/search-history` | Past runs (`?q=` to filter) |
| POST | `/api/search-history/{id}/repeat` | Re-runs a past search (202) |
| DELETE | `/api/search-history/{id}`, `/api/search-history` | Deletes one entry, or clears all |
| GET / POST | `/api/saved-searches` | Lists or creates `{name, query, filters, sources, auto_refresh}` |
| PATCH / DELETE | `/api/saved-searches/{id}` | Renames, edits filters or toggles auto-refresh / deletes |
| POST | `/api/saved-searches/{id}/run` | Refreshes now (202) |

```json
POST /api/search
{
  "query": "Product Analyst",
  "sources": ["greenhouse", "lever", "ashby", "himalayas"],     // optional; default = every configured source
  "filters": {                                                  // optional; applied when viewing results
    "location": "Bengaluru", "region": "india",                 // region: india | international | remote
    "experience": ["fresher", "entry"], "types": ["internship"],
    "company": "Acme", "industry": "Fintech",
    "posted_within_days": 14, "deadline_before": "2027-01-31",
    "pay": "paid"                                               // paid | unpaid | disclosed
  }
}
```

Poll `GET /api/search/{id}` every 1–2 seconds until `finished_at` is set. Results can be read at any time.

## Opportunities

| Method | Path | Description |
|---|---|---|
| GET | `/api/opportunities` | Browse everything found. Filters: `q, location, region, experience[], types[], company, company_id, industry, posted_within_days, deadline_before, pay, sources[], status (active/removed/expired/all), saved, shortlisted, sort (newest/company/deadline/salary)` |
| GET | `/api/opportunities/facets` | Distinct companies, industries, sources and locations for filter dropdowns |
| GET | `/api/opportunities/{id}` | Full detail: description, sections, the 3 URLs, every source listing it, company, saved or tracked state |
| PATCH | `/api/opportunities/{id}` | `{notes, is_shortlisted}` |
| POST / DELETE | `/api/opportunities/{id}/save` | Saves (stores a snapshot) / un-saves |
| GET | `/api/saved` | Saved opportunities |
| POST | `/api/opportunities/{id}/refresh-details` | Re-fetches the listing from its source |
| POST | `/api/opportunities/{id}/verify-links` | Checks the listing and application URLs and updates `last_verified_at` |

## Companies

| Method | Path | Description |
|---|---|---|
| GET | `/api/companies` | Directory search: `q, industry, platform (or `none`), has_openings, tracked, india, sort (openings/name/recent/checked)` |
| GET | `/api/companies/industries` | Industries present |
| POST | `/api/companies/probe` | `{name}` returns the career boards found on supported ATS platforms (only boards that return jobs) |
| POST | `/api/companies` | Adds a company `{name, website?, careers_url?, linkedin_url?, industry?, headquarters?, description?, notes?, is_tracked?, auto_detect_board?}`. The ATS board is detected from `careers_url`, or probed by name |
| GET / PATCH / DELETE | `/api/companies/{id}` | Profile / edit (notes, tracked, links and more) / remove (applications are kept and unlinked) |
| POST | `/api/companies/{id}/refresh` | Re-checks the careers board now. Returns the check result (jobs found, new, removed) |
| POST | `/api/companies/{id}/detect-board` | Probes ATS platforms for this company |
| GET | `/api/companies/{id}/opportunities`, `/saved`, `/applications`, `/checks` | Current openings, saved listings, your applications, refresh history |

## Applications

| Method | Path | Description |
|---|---|---|
| GET | `/api/applications` | Filters: `q, status[], company, opportunity_type, applied_from, applied_to, interview_from, interview_to, sort (updated/applied/company/follow_up/created)` |
| POST | `/api/applications` | Tracks an application. Either `{opportunity_id, ...}` (details and a snapshot are copied from the listing; 409 if already tracked) or a manual entry `{company_name, job_title, ...}` |
| GET / PATCH / DELETE | `/api/applications/{id}` | Detail with history, events and snapshot / update any field / delete |
| POST | `/api/applications/{id}/status` | `{status, note?}`. Records history and sets `date_applied` the first time the status becomes `applied` |
| POST | `/api/applications/{id}/events` | `{kind: interview/assessment/other, title?, scheduled_at, notes?, completed?}` |
| PATCH / DELETE | `/api/applications/events/{event_id}` | Edit (e.g. `completed: true`) / delete |
| GET | `/api/applications/calendar?start=&end=` | Interviews, assessments, follow-ups and deadlines in a date range |
| GET | `/api/applications/history` | Status-change timeline across all applications |

Application fields: `company_name, job_title, opportunity_type, location, listing_url, apply_url, date_discovered, date_saved,
date_applied, follow_up_date, resume_id, cover_letter_id, recruiter_name, recruiter_email, recruiter_contact, callback_received,
rejection_reason, offer_details, notes`.

## Resumes and cover letters

Both use the same endpoints, under `/api/resumes` and `/api/cover-letters`.

| Method | Path | Description |
|---|---|---|
| GET | `/api/resumes` | All versions, newest first, with a usage count |
| POST | `/api/resumes` | `multipart/form-data`: `file` (PDF or DOCX, max `MAX_UPLOAD_MB`, content checked), `name?`, `notes?`. Always creates a new version |
| PATCH | `/api/resumes/{id}` | `{name, notes}` |
| GET | `/api/resumes/{id}/download` | Downloads the file |
| GET | `/api/resumes/{id}/applications` | Applications that used this file |
| DELETE | `/api/resumes/{id}` | Deletes the file. Applications keep their other data |

## Dashboard

`GET /api/dashboard` returns `metrics` (active opportunities, new this week, companies, saved, shortlisted, applications
submitted, assessments, interviews, offers, rejections, searches run, unread notifications), `status_breakdown`, `type_breakdown`, `applications_per_week`, recent
applications, upcoming interviews and events, follow-ups due, recently saved and recently discovered opportunities. All values are computed live from the database.
