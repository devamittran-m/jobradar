"""Lever public Postings API (no key needed).

Docs: https://github.com/lever/postings-api
  GET https://api.lever.co/v0/postings/{site}?mode=json
"""
from __future__ import annotations

from app.services.text import html_to_text, parse_datetime, sanitize_html
from app.sources.base import CompanyRef, NormalizedJob, SourceAdapter, SourceContext

API = "https://api.lever.co/v0/postings"


class LeverAdapter(SourceAdapter):
    key = "lever"
    name = "Lever"
    kind = "ats"
    homepage = "https://www.lever.co"
    description = "Official public Postings API for companies hiring through Lever."
    coverage = "Every company in your directory whose careers page runs on Lever."

    def board_url(self, token: str) -> str:
        return f"https://jobs.lever.co/{token}"

    async def discover_company_jobs(self, ctx: SourceContext, company: CompanyRef) -> list[NormalizedJob]:
        data = await ctx.get_json(f"{API}/{company.token}", params={"mode": "json"})
        if not isinstance(data, list):
            return []
        return [self.normalize_job(j, company) for j in data]

    def normalize_job(self, raw: dict, company: CompanyRef | None = None) -> NormalizedJob:
        cats = raw.get("categories") or {}
        parts = [raw.get("description") or raw.get("opening") or ""]
        for lst in raw.get("lists") or []:
            parts.append(f"<h3>{lst.get('text', '')}</h3><ul>{lst.get('content', '')}</ul>")
        if raw.get("additional"):
            parts.append(raw["additional"])
        html = "".join(parts) or None
        salary = raw.get("salaryRange") or {}
        smin, smax = salary.get("min"), salary.get("max")
        salary_text = None
        if smin or smax:
            salary_text = f"{salary.get('currency', '')} {smin or ''}–{smax or ''} {salary.get('interval', '')}".strip()
        locs = cats.get("allLocations") or ([cats["location"]] if cats.get("location") else [])
        return NormalizedJob(
            source=self.key,
            external_id=str(raw.get("id")),
            title=(raw.get("text") or "").strip(),
            company_name=company.name if company else "",
            listing_url=raw.get("hostedUrl"),
            apply_url=raw.get("applyUrl"),
            careers_url=company.careers_url if company else None,
            location=" / ".join(locs) if locs else None,
            workplace_type=raw.get("workplaceType"),
            employment_type=cats.get("commitment"),
            department=cats.get("department") or cats.get("team"),
            salary_text=salary_text,
            salary_min=smin,
            salary_max=smax,
            salary_currency=salary.get("currency"),
            salary_period=salary.get("interval"),
            posted_at=parse_datetime(raw.get("createdAt")),
            description_html=sanitize_html(html),
            description_text=html_to_text(html),
            company=company,
            details_complete=True,
        )
