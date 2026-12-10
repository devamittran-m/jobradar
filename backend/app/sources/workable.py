"""Workable public job widget API (no key needed).

  GET https://apply.workable.com/api/v1/widget/accounts/{account}?details=true
"""
from __future__ import annotations

from app.services.text import html_to_text, parse_datetime, sanitize_html
from app.sources.base import CompanyRef, NormalizedJob, SourceAdapter, SourceContext

API = "https://apply.workable.com/api/v1/widget/accounts"


class WorkableAdapter(SourceAdapter):
    key = "workable"
    name = "Workable"
    kind = "ats"
    homepage = "https://www.workable.com"
    description = "Public job widget feed published by companies hiring through Workable."
    coverage = "Every company in your directory whose careers page runs on Workable."

    def board_url(self, token: str) -> str:
        return f"https://apply.workable.com/{token}/"

    async def discover_company_jobs(self, ctx: SourceContext, company: CompanyRef) -> list[NormalizedJob]:
        data = await ctx.get_json(f"{API}/{company.token}", params={"details": "true"})
        if data.get("name") and company.name.lower() == (company.token or "").lower():
            company.name = data["name"]
        if data.get("description") and not company.description:
            company.description = data["description"]
        return [self.normalize_job(j, company) for j in data.get("jobs", [])]

    def normalize_job(self, raw: dict, company: CompanyRef | None = None) -> NormalizedJob:
        locs = []
        for l in raw.get("locations") or []:
            locs.append(", ".join(x for x in (l.get("city"), l.get("region"), l.get("country")) if x))
        if not locs:
            locs = [", ".join(x for x in (raw.get("city"), raw.get("state"), raw.get("country")) if x)]
        locs = [l for l in locs if l]
        html = raw.get("description")
        url = raw.get("url") or raw.get("shortlink")
        return NormalizedJob(
            source=self.key,
            external_id=str(raw.get("shortcode") or raw.get("id")),
            title=(raw.get("title") or "").strip(),
            company_name=company.name if company else "",
            listing_url=url,
            apply_url=raw.get("application_url") or url,
            careers_url=company.careers_url if company else None,
            location=" / ".join(locs) if locs else None,
            is_remote=bool(raw.get("telecommuting")),
            employment_type=raw.get("employment_type"),
            department=raw.get("department"),
            posted_at=parse_datetime(raw.get("published_on") or raw.get("created_at")),
            description_html=sanitize_html(html),
            description_text=html_to_text(html),
            company=company,
            details_complete=bool(html),
        )
