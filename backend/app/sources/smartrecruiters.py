"""SmartRecruiters public Posting API (no key needed).

Docs: https://developers.smartrecruiters.com/docs/posting-api
  GET https://api.smartrecruiters.com/v1/companies/{company}/postings?q=...
  GET https://api.smartrecruiters.com/v1/companies/{company}/postings/{id}
Large employers have thousands of postings, so we use the API's own keyword search.
"""
from __future__ import annotations

from app.services.text import html_to_text, parse_datetime, sanitize_html
from app.sources.base import CompanyRef, NormalizedJob, SourceAdapter, SourceContext

API = "https://api.smartrecruiters.com/v1/companies"


class SmartRecruitersAdapter(SourceAdapter):
    key = "smartrecruiters"
    name = "SmartRecruiters"
    kind = "ats"
    homepage = "https://www.smartrecruiters.com"
    description = "Official public Posting API for companies hiring through SmartRecruiters."
    coverage = "Every company in your directory whose careers page runs on SmartRecruiters (keyword search per company)."
    full_feed = False

    def board_url(self, token: str) -> str:
        return f"https://careers.smartrecruiters.com/{token}"

    def _queries(self, ctx: SourceContext) -> list[str | None]:
        if not ctx.parsed or not ctx.parsed.role:
            return [None]
        # The role itself plus a couple of the strongest related titles.
        return list(dict.fromkeys(ctx.parsed.keywords[:3]))

    async def discover_company_jobs(self, ctx: SourceContext, company: CompanyRef) -> list[NormalizedJob]:
        jobs: dict[str, NormalizedJob] = {}
        for q in self._queries(ctx):
            params = {"limit": 100}
            if q:
                params["q"] = q
            data = await ctx.get_json(f"{API}/{company.token}/postings", params=params)
            for raw in data.get("content", []):
                job = self.normalize_job(raw, company)
                jobs[job.external_id] = job
        return list(jobs.values())

    async def fetch_job_details(self, ctx: SourceContext, job: NormalizedJob) -> NormalizedJob:
        token = job.company.token if job.company else None
        if not token:
            return job
        raw = await ctx.get_json(f"{API}/{token}/postings/{job.external_id}")
        full = self.normalize_job(raw, job.company)
        sections = (raw.get("jobAd") or {}).get("sections") or {}
        html = "".join(
            f"<h3>{s.get('title', '')}</h3>{s.get('text', '')}"
            for key in ("jobDescription", "qualifications", "additionalInformation", "companyDescription")
            if (s := sections.get(key)) and s.get("text")
        )
        full.description_html = sanitize_html(html) or None
        full.description_text = html_to_text(html)
        full.listing_url = raw.get("postingUrl") or full.listing_url
        full.apply_url = raw.get("applyUrl") or full.apply_url
        full.details_complete = True
        return full

    def normalize_job(self, raw: dict, company: CompanyRef | None = None) -> NormalizedJob:
        loc = raw.get("location") or {}
        token = company.token if company else (raw.get("company") or {}).get("identifier")
        workplace = "remote" if loc.get("remote") else ("hybrid" if loc.get("hybrid") else None)
        exp = (raw.get("experienceLevel") or {}).get("label")
        return NormalizedJob(
            source=self.key,
            external_id=str(raw.get("id")),
            title=(raw.get("name") or "").strip(),
            company_name=(company.name if company else None) or (raw.get("company") or {}).get("name", ""),
            listing_url=raw.get("postingUrl") or f"https://jobs.smartrecruiters.com/{token}/{raw.get('id')}",
            apply_url=raw.get("applyUrl"),
            careers_url=company.careers_url if company else None,
            location=loc.get("fullLocation") or ", ".join(x for x in (loc.get("city"), loc.get("country", "").upper()) if x) or None,
            workplace_type=workplace,
            is_remote=bool(loc.get("remote")),
            employment_type=(raw.get("typeOfEmployment") or {}).get("label"),
            department=(raw.get("department") or {}).get("label") or (raw.get("function") or {}).get("label"),
            industry=(raw.get("industry") or {}).get("label"),
            experience_hint=exp,
            posted_at=parse_datetime(raw.get("releasedDate")),
            company=company,
        )
