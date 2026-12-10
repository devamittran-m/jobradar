"""Ashby public Job Posting API (no key needed).

Docs: https://developers.ashbyhq.com/docs/public-job-posting-api
  GET https://api.ashbyhq.com/posting-api/job-board/{board}?includeCompensation=true
"""
from __future__ import annotations

from app.services.text import html_to_text, parse_datetime, sanitize_html
from app.sources.base import CompanyRef, NormalizedJob, SourceAdapter, SourceContext

API = "https://api.ashbyhq.com/posting-api/job-board"


class AshbyAdapter(SourceAdapter):
    key = "ashby"
    name = "Ashby"
    kind = "ats"
    homepage = "https://www.ashbyhq.com"
    description = "Official public Job Posting API for companies hiring through Ashby."
    coverage = "Every company in your directory whose careers page runs on Ashby."

    def board_url(self, token: str) -> str:
        return f"https://jobs.ashbyhq.com/{token}"

    async def discover_company_jobs(self, ctx: SourceContext, company: CompanyRef) -> list[NormalizedJob]:
        data = await ctx.get_json(f"{API}/{company.token}", params={"includeCompensation": "true"})
        return [self.normalize_job(j, company) for j in data.get("jobs", []) if j.get("isListed", True)]

    def normalize_job(self, raw: dict, company: CompanyRef | None = None) -> NormalizedJob:
        comp = raw.get("compensation") or {}
        salary_text = comp.get("scrapeableCompensationSalarySummary") or comp.get("compensationTierSummary")
        smin = smax = cur = period = None
        for c in comp.get("summaryComponents") or []:
            if c.get("compensationType") == "Salary":
                smin, smax = c.get("minValue"), c.get("maxValue")
                cur, period = c.get("currencyCode"), c.get("interval")
                break
        locs = [raw.get("location")] + [s.get("location") for s in raw.get("secondaryLocations") or [] if isinstance(s, dict)]
        locs = [l for l in locs if l]
        html = raw.get("descriptionHtml")
        return NormalizedJob(
            source=self.key,
            external_id=str(raw.get("id")),
            title=(raw.get("title") or "").strip(),
            company_name=company.name if company else "",
            listing_url=raw.get("jobUrl"),
            apply_url=raw.get("applyUrl"),
            careers_url=company.careers_url if company else None,
            location=" / ".join(dict.fromkeys(locs)) if locs else None,
            workplace_type=raw.get("workplaceType"),
            is_remote=bool(raw.get("isRemote")),
            employment_type=raw.get("employmentType"),
            department=raw.get("department") or raw.get("team"),
            salary_text=salary_text,
            salary_min=smin,
            salary_max=smax,
            salary_currency=cur,
            salary_period=(period or "").replace("1 ", "").lower() or None,
            posted_at=parse_datetime(raw.get("publishedAt")),
            description_html=sanitize_html(html),
            description_text=raw.get("descriptionPlain") or html_to_text(html),
            company=company,
            details_complete=True,
        )
