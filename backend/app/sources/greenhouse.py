"""Greenhouse public Job Board API (no key needed).

Docs: https://developers.greenhouse.io/job-board.html
  GET https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs
  GET https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs/{id}
"""
from __future__ import annotations

from app.services.text import html_to_text, parse_datetime, sanitize_html
from app.sources.base import CompanyRef, NormalizedJob, SourceAdapter, SourceContext

API = "https://boards-api.greenhouse.io/v1/boards"


class GreenhouseAdapter(SourceAdapter):
    key = "greenhouse"
    name = "Greenhouse"
    kind = "ats"
    homepage = "https://www.greenhouse.com"
    description = "Official public Job Board API used by thousands of company career pages."
    coverage = "Every company in your directory whose careers page runs on Greenhouse."

    def board_url(self, token: str) -> str:
        return f"https://job-boards.greenhouse.io/{token}"

    async def discover_company_jobs(self, ctx: SourceContext, company: CompanyRef) -> list[NormalizedJob]:
        data = await ctx.get_json(f"{API}/{company.token}/jobs")
        return [self.normalize_job(j, company) for j in data.get("jobs", [])]

    async def fetch_job_details(self, ctx: SourceContext, job: NormalizedJob) -> NormalizedJob:
        token = job.company.token if job.company else None
        if not token:
            return job
        data = await ctx.get_json(f"{API}/{token}/jobs/{job.external_id}")
        full = self.normalize_job(data, job.company)
        full.details_complete = True
        return full

    def normalize_job(self, raw: dict, company: CompanyRef | None = None) -> NormalizedJob:
        meta = {m.get("name", "").lower(): m.get("value") for m in raw.get("metadata") or [] if isinstance(m, dict)}
        workplace = None
        for k, v in meta.items():
            if "workplace" in k or "remote" in k or "location type" in k:
                workplace = v if isinstance(v, str) else None
        employment = None
        for k, v in meta.items():
            if "employment" in k or "job type" in k:
                employment = v if isinstance(v, str) else None
        content = raw.get("content")
        departments = raw.get("departments") or []
        url = raw.get("absolute_url")
        return NormalizedJob(
            source=self.key,
            external_id=str(raw.get("id")),
            title=(raw.get("title") or "").strip(),
            company_name=(company.name if company else None) or (raw.get("company_name") or "").strip(),
            listing_url=url,
            apply_url=url,  # Greenhouse hosts the application form on the posting page itself
            careers_url=company.careers_url if company else None,
            location=(raw.get("location") or {}).get("name"),
            workplace_type=workplace,
            employment_type=employment,
            department=departments[0].get("name") if departments else None,
            posted_at=parse_datetime(raw.get("first_published") or raw.get("updated_at")),
            deadline=parse_datetime(raw.get("application_deadline")),
            description_html=sanitize_html(content) if content else None,
            description_text=html_to_text(content) if content else None,
            company=company,
            details_complete=bool(content),
        )
