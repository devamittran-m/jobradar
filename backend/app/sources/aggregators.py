"""Public job-board aggregator feeds (no key needed).

Each feed's terms ask that we credit the source and link back to the original listing,
which Job Radar always does (every result shows its source and original listing URL).
Feeds are cached so we stay well within the published rate guidance
(e.g. Remotive asks for at most ~4 requests per day).

These boards host the listing themselves, so the *direct application URL* is usually not
provided by the feed: Job Radar then says so and links to the original listing instead.
"""
from __future__ import annotations

from app.services.classify import parse_salary_text
from app.services.role_expansion import ParsedQuery
from app.services.text import html_to_text, parse_datetime, sanitize_html
from app.sources.base import RESPONSE_CACHE, CompanyRef, NormalizedJob, SourceAdapter, SourceContext, SourceResult


class AggregatorAdapter(SourceAdapter):
    kind = "aggregator"
    cache_minutes = 60

    async def _get(self, ctx: SourceContext, url: str, params: dict | None = None):
        key = f"agg:{url}?{sorted((params or {}).items())}"
        if ctx.use_cache:
            hit = RESPONSE_CACHE.get(key, self.cache_minutes * 60)
            if hit is not None:
                return hit
        data = await ctx.get_json(url, params=params, cache=False)
        RESPONSE_CACHE.set(key, data)
        return data

    async def fetch_raw(self, ctx: SourceContext, query: ParsedQuery) -> list[dict]:
        raise NotImplementedError

    async def discover_companies(self, ctx: SourceContext, query: ParsedQuery | None = None) -> list[CompanyRef]:
        res = await self.fetch_jobs(ctx, query) if query else SourceResult()
        return res.companies

    async def fetch_jobs(self, ctx: SourceContext, query: ParsedQuery) -> SourceResult:
        raws = await self.fetch_raw(ctx, query)
        result = SourceResult(boards_checked=1)
        seen_companies: dict[str, CompanyRef] = {}
        for raw in raws:
            job = self.normalize_job(raw)
            if not job.title or not job.company_name:
                continue
            if ctx.matcher is not None and ctx.matcher.score(job.title)[0] <= 0:
                continue
            result.jobs.append(job)
            if job.company and job.company_name.lower() not in seen_companies:
                seen_companies[job.company_name.lower()] = job.company
        result.companies = list(seen_companies.values())
        return result


class RemotiveAdapter(AggregatorAdapter):
    key = "remotive"
    name = "Remotive"
    homepage = "https://remotive.com"
    description = "Public remote-jobs API. Listings are delayed 24h by Remotive."
    coverage = "Remote roles worldwide (tech, product, data, marketing, sales...)."
    cache_minutes = 360  # Remotive asks for max ~4 calls/day

    async def fetch_raw(self, ctx, query):
        data = await self._get(ctx, "https://remotive.com/api/remote-jobs")
        return data.get("jobs", [])

    def normalize_job(self, raw, company=None):
        name = (raw.get("company_name") or "").strip()
        smin, smax, cur = parse_salary_text(raw.get("salary"))
        html = raw.get("description")
        return NormalizedJob(
            source=self.key, external_id=str(raw.get("id")), title=(raw.get("title") or "").strip(),
            company_name=name, listing_url=raw.get("url"), apply_url=None,
            logo_url=raw.get("company_logo_url") or raw.get("company_logo"),
            location=raw.get("candidate_required_location") or "Remote", is_remote=True, workplace_type="remote",
            employment_type=(raw.get("job_type") or "").replace("_", " ") or None, department=raw.get("category"),
            salary_text=raw.get("salary") or None, salary_min=smin, salary_max=smax, salary_currency=cur,
            posted_at=parse_datetime(raw.get("publication_date")),
            description_html=sanitize_html(html), description_text=html_to_text(html),
            tags=list(raw.get("tags") or []),
            company=CompanyRef(name=name, logo_url=raw.get("company_logo_url")), details_complete=True,
        )


class RemoteOKAdapter(AggregatorAdapter):
    key = "remoteok"
    name = "Remote OK"
    homepage = "https://remoteok.com"
    description = "Public Remote OK JSON feed of recent remote jobs."
    coverage = "Recent remote jobs worldwide."
    cache_minutes = 120

    async def fetch_raw(self, ctx, query):
        data = await self._get(ctx, "https://remoteok.com/api")
        return [d for d in data if isinstance(d, dict) and d.get("id")]

    def normalize_job(self, raw, company=None):
        name = (raw.get("company") or "").strip()
        smin = raw.get("salary_min") or None
        smax = raw.get("salary_max") or None
        html = raw.get("description")
        return NormalizedJob(
            source=self.key, external_id=str(raw.get("id")), title=(raw.get("position") or "").strip(),
            company_name=name, listing_url=raw.get("url"), apply_url=None,
            logo_url=raw.get("company_logo") or raw.get("logo") or None,
            location=raw.get("location") or "Remote", is_remote=True, workplace_type="remote",
            salary_min=float(smin) if smin else None, salary_max=float(smax) if smax else None,
            salary_currency="USD" if smin or smax else None, salary_period="year" if smin or smax else None,
            salary_text=f"USD {int(smin):,}–{int(smax):,} / year" if smin and smax else None,
            posted_at=parse_datetime(raw.get("date") or raw.get("epoch")),
            description_html=sanitize_html(html), description_text=html_to_text(html),
            tags=list(raw.get("tags") or []),
            company=CompanyRef(name=name, logo_url=raw.get("company_logo") or None), details_complete=True,
        )


class HimalayasAdapter(AggregatorAdapter):
    key = "himalayas"
    name = "Himalayas"
    homepage = "https://himalayas.app"
    description = "Public Himalayas remote-jobs search API."
    coverage = "Remote jobs with salary data, searchable by keyword."
    cache_minutes = 60

    async def fetch_raw(self, ctx, query):
        terms = list(dict.fromkeys(query.keywords[:3])) if query.role else ["intern"]
        out: dict[str, dict] = {}
        for term in terms:
            for page in (1, 2):
                data = await self._get(ctx, "https://himalayas.app/jobs/api/search", {"q": term, "page": page})
                jobs = data.get("jobs", [])
                for j in jobs:
                    out[j.get("guid") or j.get("applicationLink")] = j
                if len(jobs) < 20:
                    break
        return list(out.values())

    def normalize_job(self, raw, company=None):
        name = (raw.get("companyName") or "").strip()
        smin, smax = raw.get("minSalary"), raw.get("maxSalary")
        cur = raw.get("currency")
        locs = raw.get("locationRestrictions") or []
        seniority = raw.get("seniority") or []
        html = raw.get("description")
        return NormalizedJob(
            source=self.key, external_id=str(raw.get("guid")), title=(raw.get("title") or "").strip(),
            company_name=name, listing_url=raw.get("guid") or raw.get("applicationLink"), apply_url=None,
            logo_url=raw.get("companyLogo"),
            location=("Remote — " + ", ".join(locs)) if locs else "Remote (worldwide)", is_remote=True, workplace_type="remote",
            employment_type=raw.get("employmentType"),
            salary_min=smin, salary_max=smax, salary_currency=cur if (smin or smax) else None,
            salary_period=raw.get("salaryPeriod") if (smin or smax) else None,
            salary_text=f"{cur} {smin:,.0f}–{smax:,.0f} / {raw.get('salaryPeriod') or 'year'}" if smin and smax and cur else None,
            posted_at=parse_datetime(raw.get("pubDate")), deadline=None,
            description_html=sanitize_html(html), description_text=html_to_text(html),
            tags=list(raw.get("categories") or [])[:10], experience_hint=", ".join(seniority) or None,
            company=CompanyRef(name=name, logo_url=raw.get("companyLogo"),
                               careers_url=f"https://himalayas.app/companies/{raw['companySlug']}/jobs" if raw.get("companySlug") else None),
            details_complete=True,
        )


class JobicyAdapter(AggregatorAdapter):
    key = "jobicy"
    name = "Jobicy"
    homepage = "https://jobicy.com"
    description = "Public Jobicy remote-jobs feed (latest 100 listings)."
    coverage = "Recent remote jobs, many in EMEA/APAC."
    cache_minutes = 60

    async def fetch_raw(self, ctx, query):
        data = await self._get(ctx, "https://jobicy.com/api/v2/remote-jobs", {"count": 100})
        return data.get("jobs", [])

    def normalize_job(self, raw, company=None):
        name = (raw.get("companyName") or "").strip()
        html = raw.get("jobDescription")
        smin, smax = raw.get("salaryMin") or raw.get("annualSalaryMin"), raw.get("salaryMax") or raw.get("annualSalaryMax")
        cur = raw.get("salaryCurrency")
        jt = raw.get("jobType")
        return NormalizedJob(
            source=self.key, external_id=str(raw.get("id")), title=(raw.get("jobTitle") or "").strip(),
            company_name=name, listing_url=raw.get("url"), apply_url=None, logo_url=raw.get("companyLogo"),
            location=f"Remote — {raw['jobGeo']}" if raw.get("jobGeo") else "Remote", is_remote=True, workplace_type="remote",
            employment_type=", ".join(jt) if isinstance(jt, list) else jt,
            salary_min=float(smin) if smin else None, salary_max=float(smax) if smax else None,
            salary_currency=cur if (smin or smax) else None,
            posted_at=parse_datetime(raw.get("pubDate")), deadline=None,
            description_html=sanitize_html(html), description_text=html_to_text(html),
            industry=(raw.get("jobIndustry") or [None])[0] if isinstance(raw.get("jobIndustry"), list) else None,
            experience_hint=raw.get("jobLevel") if raw.get("jobLevel") not in (None, "Any") else None,
            company=CompanyRef(name=name, logo_url=raw.get("companyLogo")), details_complete=True,
        )


class ArbeitnowAdapter(AggregatorAdapter):
    key = "arbeitnow"
    name = "Arbeitnow"
    homepage = "https://www.arbeitnow.com"
    description = "Free public job-board API (Europe-focused, many Germany-based roles)."
    coverage = "Latest ~600 jobs, mostly Europe; includes visa-sponsorship and remote roles."
    cache_minutes = 60

    async def fetch_raw(self, ctx, query):
        out = []
        for page in (1, 2):
            data = await self._get(ctx, "https://www.arbeitnow.com/api/job-board-api", {"page": page})
            out.extend(data.get("data", []))
            if not (data.get("links") or {}).get("next"):
                break
        return out

    def normalize_job(self, raw, company=None):
        name = (raw.get("company_name") or "").strip()
        html = raw.get("description")
        remote = bool(raw.get("remote"))
        return NormalizedJob(
            source=self.key, external_id=str(raw.get("slug")), title=(raw.get("title") or "").strip(),
            company_name=name, listing_url=raw.get("url"), apply_url=None,
            location=raw.get("location") or ("Remote" if remote else None), is_remote=remote,
            workplace_type="remote" if remote else None,
            employment_type=", ".join(raw.get("job_types") or []) or None,
            posted_at=parse_datetime(raw.get("created_at")),
            description_html=sanitize_html(html), description_text=html_to_text(html),
            tags=list(raw.get("tags") or []),
            company=CompanyRef(name=name), details_complete=True,
        )
