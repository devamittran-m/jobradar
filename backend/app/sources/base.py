"""Common interface for every opportunity source.

Each source is an independent adapter implementing:

* ``discover_companies(ctx, query)``      -> companies this source knows about / surfaced
* ``discover_company_jobs(ctx, company)`` -> all jobs on one company's board (ATS sources)
* ``fetch_jobs(ctx, query)``              -> jobs relevant to a search
* ``fetch_job_details(ctx, job)``         -> enrich one job (full description etc.)
* ``normalize_job(raw, company)``         -> convert a raw payload into ``NormalizedJob``
* ``validate_listing_url(ctx, url)`` / ``validate_application_url(ctx, url)``

Adapters never fabricate data: missing fields stay ``None``.
"""
from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, ClassVar

import httpx

from app.config import Settings, get_settings
from app.services.role_expansion import ParsedQuery, TitleMatcher

log = logging.getLogger("jobradar.sources")


@dataclass
class CompanyRef:
    name: str
    platform: str | None = None
    token: str | None = None
    company_id: int | None = None
    careers_url: str | None = None
    website: str | None = None
    logo_url: str | None = None
    industry: str | None = None
    description: str | None = None


@dataclass
class NormalizedJob:
    source: str
    external_id: str
    title: str
    company_name: str
    listing_url: str | None = None
    apply_url: str | None = None
    careers_url: str | None = None
    company_website: str | None = None
    logo_url: str | None = None
    location: str | None = None
    workplace_type: str | None = None
    is_remote: bool | None = None
    employment_type: str | None = None
    department: str | None = None
    salary_text: str | None = None
    salary_min: float | None = None
    salary_max: float | None = None
    salary_currency: str | None = None
    salary_period: str | None = None
    posted_at: datetime | None = None
    deadline: datetime | None = None
    description_html: str | None = None
    description_text: str | None = None
    tags: list[str] = field(default_factory=list)
    experience_hint: str | None = None
    industry: str | None = None
    company: CompanyRef | None = None
    details_complete: bool = False
    raw: dict[str, Any] | None = None


@dataclass
class SourceResult:
    jobs: list[NormalizedJob] = field(default_factory=list)
    companies: list[CompanyRef] = field(default_factory=list)
    boards_checked: int = 0
    boards_failed: int = 0
    errors: list[str] = field(default_factory=list)
    message: str | None = None
    # company_id -> every external id on that board (full-feed ATS only; used to detect removed listings)
    board_ids: dict[int, set[str]] = field(default_factory=dict)


class _TTLCache:
    def __init__(self):
        self._data: dict[str, tuple[float, Any]] = {}

    def get(self, key: str, ttl: float):
        item = self._data.get(key)
        if item and time.monotonic() - item[0] < ttl:
            return item[1]
        return None

    def set(self, key: str, value: Any):
        if len(self._data) > 2000:
            self._data.clear()
        self._data[key] = (time.monotonic(), value)


RESPONSE_CACHE = _TTLCache()


class SourceContext:
    """Shared HTTP client, concurrency limit and response cache for one search run."""

    def __init__(self, client: httpx.AsyncClient, settings: Settings | None = None,
                 parsed: ParsedQuery | None = None, boards: dict[str, list[CompanyRef]] | None = None,
                 use_cache: bool = True):
        self.client = client
        self.settings = settings or get_settings()
        self.semaphore = asyncio.Semaphore(self.settings.max_concurrent_requests)
        self.parsed = parsed
        self.matcher = TitleMatcher(parsed) if parsed else None
        self.boards = boards or {}
        self.use_cache = use_cache

    async def get_json(self, url: str, params: dict | None = None, cache: bool = True, headers: dict | None = None) -> Any:
        key = url + "?" + "&".join(f"{k}={v}" for k, v in sorted((params or {}).items()))
        ttl = self.settings.board_cache_minutes * 60
        if cache and self.use_cache:
            hit = RESPONSE_CACHE.get(key, ttl)
            if hit is not None:
                return hit
        async with self.semaphore:
            resp = await self.client.get(url, params=params, headers=headers)
        resp.raise_for_status()
        data = resp.json()
        if cache:
            RESPONSE_CACHE.set(key, data)
        return data

    async def check_url(self, url: str | None) -> bool | None:
        """HEAD/GET a URL. True = reachable (2xx/3xx), False = 404/410, None = could not tell."""
        if not url:
            return None
        try:
            async with self.semaphore:
                resp = await self.client.head(url, follow_redirects=True)
                if resp.status_code in (405, 403, 400, 501):
                    resp = await self.client.get(url, follow_redirects=True)
            if resp.status_code < 400:
                return True
            if resp.status_code in (404, 410):
                return False
            return None
        except httpx.HTTPError:
            return None


def make_client(settings: Settings | None = None) -> httpx.AsyncClient:
    s = settings or get_settings()
    return httpx.AsyncClient(
        timeout=httpx.Timeout(s.http_timeout_seconds),
        headers={"User-Agent": s.user_agent, "Accept": "application/json"},
        follow_redirects=True,
    )


class SourceAdapter:
    key: ClassVar[str] = ""
    name: ClassVar[str] = ""
    kind: ClassVar[str] = "ats"  # ats | aggregator | web_search | unavailable
    homepage: ClassVar[str] = ""
    description: ClassVar[str] = ""
    requires_credentials: ClassVar[bool] = False
    default_enabled: ClassVar[bool] = True
    coverage: ClassVar[str] = ""
    # True when discover_company_jobs returns the company's complete board
    full_feed: ClassVar[bool] = True

    # ---- configuration ------------------------------------------------------------
    def is_configured(self, settings: Settings) -> tuple[bool, str | None]:
        return True, None

    # ---- interface ------------------------------------------------------------------
    async def discover_companies(self, ctx: SourceContext, query: ParsedQuery | None = None) -> list[CompanyRef]:
        return list(ctx.boards.get(self.key, []))

    async def discover_company_jobs(self, ctx: SourceContext, company: CompanyRef) -> list[NormalizedJob]:
        raise NotImplementedError

    async def fetch_jobs(self, ctx: SourceContext, query: ParsedQuery) -> SourceResult:
        """Default ATS behaviour: scan every known board on this platform and keep matching titles."""
        companies = await self.discover_companies(ctx, query)
        result = SourceResult(companies=companies)
        if not companies:
            result.message = "No company boards on this platform in the directory yet."
            return result

        async def one(company: CompanyRef):
            try:
                jobs = await self.discover_company_jobs(ctx, company)
                return company, jobs, None
            except Exception as exc:  # noqa: BLE001 - one bad board must not break the search
                return company, [], f"{company.name}: {_short_error(exc)}"

        outcomes = await asyncio.gather(*(one(c) for c in companies))
        for company, jobs, err in outcomes:
            result.boards_checked += 1
            if err:
                result.boards_failed += 1
                result.errors.append(err)
                continue
            if self.full_feed and company.company_id:
                result.board_ids[company.company_id] = {j.external_id for j in jobs}
            for job in jobs:
                if ctx.matcher is None or ctx.matcher.score(job.title)[0] > 0:
                    result.jobs.append(job)
        return result

    async def fetch_job_details(self, ctx: SourceContext, job: NormalizedJob) -> NormalizedJob:
        return job

    def normalize_job(self, raw: dict, company: CompanyRef | None = None) -> NormalizedJob:
        raise NotImplementedError

    async def validate_listing_url(self, ctx: SourceContext, url: str | None) -> bool | None:
        return await ctx.check_url(url)

    async def validate_application_url(self, ctx: SourceContext, url: str | None) -> bool | None:
        return await ctx.check_url(url)

    # ---- helpers --------------------------------------------------------------------
    def board_url(self, token: str) -> str | None:
        return None

    def info(self, settings: Settings) -> dict:
        configured, reason = self.is_configured(settings)
        return {
            "key": self.key,
            "name": self.name,
            "kind": self.kind,
            "homepage": self.homepage,
            "description": self.description,
            "coverage": self.coverage,
            "requires_credentials": self.requires_credentials,
            "configured": configured,
            "status_reason": reason,
            "default_enabled": self.default_enabled and configured,
        }


def _short_error(exc: Exception) -> str:
    if isinstance(exc, httpx.HTTPStatusError):
        return f"HTTP {exc.response.status_code}"
    if isinstance(exc, httpx.TimeoutException):
        return "timed out"
    if isinstance(exc, httpx.HTTPError):
        return f"network error ({exc.__class__.__name__})"
    return f"{exc.__class__.__name__}: {str(exc)[:120]}"
