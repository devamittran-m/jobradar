"""Recruitee public Careers Site API (no key needed).

  GET https://{company}.recruitee.com/api/offers/
Note: each company has its own sub-domain; hosted deployments must allow outbound HTTPS to it.
"""
from __future__ import annotations

from app.services.text import html_to_text, parse_datetime, sanitize_html
from app.sources.base import CompanyRef, NormalizedJob, SourceAdapter, SourceContext


class RecruiteeAdapter(SourceAdapter):
    key = "recruitee"
    name = "Recruitee"
    kind = "ats"
    homepage = "https://recruitee.com"
    description = "Public careers-site API for companies hiring through Recruitee."
    coverage = "Every company in your directory whose careers page runs on Recruitee."

    def board_url(self, token: str) -> str:
        return f"https://{token}.recruitee.com/"

    async def discover_company_jobs(self, ctx: SourceContext, company: CompanyRef) -> list[NormalizedJob]:
        data = await ctx.get_json(f"https://{company.token}.recruitee.com/api/offers/")
        return [self.normalize_job(j, company) for j in data.get("offers", [])]

    def normalize_job(self, raw: dict, company: CompanyRef | None = None) -> NormalizedJob:
        html = (raw.get("description") or "") + (("<h3>Requirements</h3>" + raw["requirements"]) if raw.get("requirements") else "")
        salary = raw.get("salary") or {}
        smin, smax = salary.get("min"), salary.get("max")
        return NormalizedJob(
            source=self.key,
            external_id=str(raw.get("id")),
            title=(raw.get("title") or "").strip(),
            company_name=company.name if company else (raw.get("company_name") or ""),
            listing_url=raw.get("careers_url"),
            apply_url=raw.get("careers_apply_url") or raw.get("careers_url"),
            careers_url=company.careers_url if company else None,
            location=raw.get("location") or ", ".join(x for x in (raw.get("city"), raw.get("country")) if x) or None,
            is_remote=bool(raw.get("remote")),
            employment_type=raw.get("employment_type_code"),
            department=raw.get("department"),
            salary_min=float(smin) if smin else None,
            salary_max=float(smax) if smax else None,
            salary_currency=salary.get("currency"),
            salary_period=salary.get("period"),
            posted_at=parse_datetime(raw.get("published_at") or raw.get("created_at")),
            description_html=sanitize_html(html) or None,
            description_text=html_to_text(html),
            company=company,
            details_complete=bool(html),
        )
