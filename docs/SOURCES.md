# Opportunity sources

> **Two implementations, same behaviour.** The browser/GitHub version uses TypeScript adapters in
> `frontend/src/lib/local/sources.ts`. The browser calls each source's public API directly, and every source listed below
> allows it (`Access-Control-Allow-Origin: *`), except **Himalayas**, which browsers can't reach. Himalayas is therefore searched
> only by the daily GitHub Actions monitor and by the server version; in the browser it shows as *Not configured*. The server
> version uses the Python adapters in `backend/app/sources/` described below.
>
> LinkedIn, Naukri, Internshala, Indeed, Foundit, Wellfound, Unstop and AICTE are never accessed automatically. Each search
> offers **Also search on…** links to them, and the **Save to Job Radar** bookmarklet / share target copies a job you are viewing
> into your tracker ([GITHUB_PAGES.md](GITHUB_PAGES.md#4-jobs-from-linkedin-naukri-internshala-and-other-sites)).

Every source is an independent adapter in `backend/app/sources/` that implements the same interface
(`app/sources/base.py → SourceAdapter`):

| Method | Purpose |
|---|---|
| `discover_companies(ctx, query)` | Companies this source knows about (for ATS sources: the boards in the company directory) |
| `discover_company_jobs(ctx, company)` | All jobs on one company's board |
| `fetch_jobs(ctx, query)` | Jobs relevant to a search, returned as a `SourceResult` with jobs, companies, boards checked and failed, and errors |
| `fetch_job_details(ctx, job)` | Enriches one job (full description, apply URL) |
| `normalize_job(raw, company)` | Converts the source payload into the common `NormalizedJob` |
| `validate_listing_url` / `validate_application_url` | Checks whether a URL is reachable (True), returns 404 or 410 (False), or is unknown (None) |

Adapters **never invent data**. Fields a source doesn't provide stay empty and the UI shows *Not disclosed*.

## Status of each source

### Company career boards (official public ATS APIs, free, no key)

| Source | Endpoint | Boards preloaded | Notes |
|---|---|---|---|
| **Greenhouse** | `boards-api.greenhouse.io/v1/boards/{token}/jobs` | 95 | Full board feed, used for removed-listing detection. The apply form is on the listing page |
| **Lever** | `api.lever.co/v0/postings/{token}?mode=json` | 12 | Separate `applyUrl` |
| **Ashby** | `api.ashbyhq.com/posting-api/job-board/{token}` | 33 | Includes compensation when the company publishes it |
| **SmartRecruiters** | `api.smartrecruiters.com/v1/companies/{id}/postings?q=` | 11 | Searched by keyword (large boards), so not a full feed |
| **Workable** | `apply.workable.com/api/v1/widget/accounts/{token}` | 1 | The public widget endpoint is rate-limited, so add boards sparingly |
| **Recruitee** | `{token}.recruitee.com/api/offers/` | 0 | The adapter works. Boards are added when you add a company whose careers page is on Recruitee |

The **152 preloaded boards** (`backend/app/data/company_seeds.json`) were each verified to exist and return jobs when they
were added. They're a starting point, not a hard limit. The directory grows in these ways:

* **Add a company** (Companies → Add). Paste its careers URL, and if the URL is on a supported ATS the board is detected automatically. If you
  enter only a name, Job Radar probes Greenhouse, Lever, Ashby, Workable and SmartRecruiters for likely board names
  (`POST /api/companies/probe`) and only accepts boards that actually return jobs.
* **Job APIs** (below) surface new companies with every search. They're added to the directory even when they have no current vacancy
  in your search.
* **Web search** (optional) finds career pages hosted on supported ATS platforms and adds those boards.

### Public job APIs (free, no key)

These are remote-focused job boards with documented public feeds. They don't provide a direct application URL, so Job Radar
links to their listing page and marks the direct application link as unavailable.

| Source | Endpoint | Caching | Terms worth knowing |
|---|---|---|---|
| **Himalayas** | `himalayas.app/jobs/api/search?q=` | 60 min | Searched per expanded keyword (2 pages each) |
| **Remotive** | `remotive.com/api/remote-jobs` | 6 h | Remotive asks API users to fetch only a few times a day and to link back to the listing, which Job Radar always does |
| **RemoteOK** | `remoteok.com/api` | 2 h | Requires a link back to RemoteOK on each listing (done via the listing URL and source badge) |
| **Jobicy** | `jobicy.com/api/v2/remote-jobs?count=100` | 60 min | Latest remote jobs |
| **Arbeitnow** | `www.arbeitnow.com/api/job-board-api` | 60 min | Mostly Europe (Germany); first 2 pages |

### Optional web search (needs a key, off by default)

| Source | Variable | What it does |
|---|---|---|
| **Brave Search API** | `BRAVE_SEARCH_API_KEY` | Searches `site:boards.greenhouse.io`, `jobs.lever.co`, `jobs.ashbyhq.com` and similar for your role. Found boards are added to the directory and searched immediately |
| **Tavily** | `TAVILY_API_KEY` | Same as Brave, using a different provider |

Without a key these sources show **"Needs API key"** in Settings and **"not configured"** in every search's status panel. They're
never counted as searched. Both providers are third-party services with their own pricing and free allowances, so check their sites.

### Not searched (reported in every search)

| Source | Why |
|---|---|
| LinkedIn | No public jobs API (partner-only); its terms prohibit scraping |
| Indeed | Public job search API retired; scraping prohibited |
| Naukri | No public API; automated access prohibited |
| Foundit (Monster India) | No public job search API |
| Wellfound | No public API; login and anti-bot protection |
| Internshala | No public API; no permitted automated access |
| Unstop | No public API for opportunities |
| AICTE Internship Portal | No public API; listings require login |

These appear in the search status panel as **Unavailable** with the reason, so coverage is never overstated. Many companies
that post on these sites also run their own Greenhouse, Lever or Ashby boards, which Job Radar *does* search, so add those companies
to the directory.

## How a search works

1. **Role expansion** (`services/role_expansion.py`): curated families (product, data, business analyst, PM, data science, AI/ML, strategy,
   finance, operations, consulting, marketing, software, design, research and others) plus generic seniority variants. Words like *intern*,
   *internship*, *live project*, *apprenticeship*, *graduate programme* and *research* set an opportunity-type hint.
2. **Fetch** all selected sources concurrently (shared HTTP client, max 12 concurrent requests, response cache).
3. **Match** titles with `TitleMatcher`: exact phrase scores 100, related title about 85, all words in any order 65. Results are ranked by score.
4. **Enrich**: fetch full details for up to 40 jobs per source that lack a description.
5. **Normalize and classify** (`services/classify.py`): opportunity type, experience level (fresher/entry/experienced), India or International,
   remote/hybrid/on-site, pay status (paid, unpaid, or not disclosed), salary parsing. Rule-based, no AI needed.
6. **Deduplicate and store** (`services/ingest.py`): see [DATABASE.md](DATABASE.md#deduplication).
7. **Report** per-source status: success, no results, partial (some boards failed, with names), failed, not configured, or unavailable.

## Adding a new source

1. Create `backend/app/sources/mysource.py` with a subclass of `SourceAdapter` (copy `lever.py` for an ATS or `aggregators.py` for a job API).
   Set `key`, `name`, `kind` (`ats` | `aggregator` | `web_search`), `description`, and `homepage`.
2. Implement `discover_company_jobs` (ATS) or `fetch_jobs` (aggregator), plus `normalize_job`. Leave unknown fields as `None`.
3. Register it in `app/sources/registry.py`.
4. For an ATS, add URL detection to `services/ats_detect.py` and probing to `services/companies.py → probe_ats_boards`.
5. Add a test with mocked HTTP in `backend/tests/test_sources.py`.

Only integrate sources through official APIs or endpoints the site documents or permits. Respect rate limits by setting
`cache_minutes`, and don't add sources that require logging in, solving CAPTCHAs or evading bot protection.
