"""Company directory helpers: seeding, lookup/creation, ATS board probing."""
from __future__ import annotations

import asyncio
import json
import logging
import re
from pathlib import Path

import httpx
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Company, utcnow
from app.services.ats_detect import detect_ats
from app.services.text import normalize_text, slugify
from app.sources.base import CompanyRef, SourceContext, make_client

log = logging.getLogger("jobradar.companies")

SEED_FILE = Path(__file__).resolve().parent.parent / "data" / "company_seeds.json"

_SUFFIXES = re.compile(r"\b(inc|inc\.|llc|ltd|limited|gmbh|corp|corporation|co|plc|pvt|private|software private limited|technologies|labs?)\b\.?", re.I)


def company_match_key(name: str) -> str:
    return normalize_text(_SUFFIXES.sub(" ", name or ""))


def board_url(platform: str, token: str) -> str | None:
    from app.sources.registry import ATS_ADAPTERS

    adapter = ATS_ADAPTERS.get(platform)
    return adapter.board_url(token) if adapter else None


def _unique_slug(db: Session, name: str) -> str:
    base = slugify(name)
    slug, i = base, 2
    while db.scalar(select(Company.id).where(Company.slug == slug)):
        slug = f"{base}-{i}"
        i += 1
    return slug


def seed_companies(db: Session) -> int:
    """Insert the verified seed boards (idempotent). Returns number inserted."""
    if not SEED_FILE.exists():
        return 0
    seeds = json.loads(SEED_FILE.read_text(encoding="utf-8"))
    existing = {(c.ats_platform, c.ats_token) for c in db.execute(select(Company.ats_platform, Company.ats_token)).all()}
    added = 0
    for s in seeds:
        if (s["platform"], s["token"]) in existing:
            continue
        # Merge with a same-named company that has no board yet
        match = find_company_by_name(db, s["name"])
        if match and not match.ats_platform:
            match.ats_platform, match.ats_token = s["platform"], s["token"]
            match.careers_url = match.careers_url or board_url(s["platform"], s["token"])
            continue
        db.add(Company(
            name=s["name"], slug=_unique_slug(db, s["name"]), ats_platform=s["platform"], ats_token=s["token"],
            careers_url=board_url(s["platform"], s["token"]), industry=s.get("industry"),
            india_presence=bool(s.get("india_presence")), discovered_via="seed", is_tracked=False,
        ))
        db.flush()
        added += 1
    db.commit()
    return added


def find_company_by_name(db: Session, name: str) -> Company | None:
    key = company_match_key(name)
    if not key:
        return None
    slug = slugify(name)
    c = db.scalar(select(Company).where(Company.slug == slug))
    if c:
        return c
    # Fallback: compare normalised names (directory is small enough for an indexed LIKE prefix)
    first = key.split()[0]
    for cand in db.scalars(select(Company).where(func.lower(Company.name).like(f"{first}%"))).all():
        if company_match_key(cand.name) == key:
            return cand
    return None


def get_or_create_company(db: Session, ref: CompanyRef, discovered_via: str | None = None) -> tuple[Company, bool]:
    company = None
    if ref.company_id:
        company = db.get(Company, ref.company_id)
    if company is None and ref.platform and ref.token:
        company = db.scalar(select(Company).where(Company.ats_platform == ref.platform, Company.ats_token == ref.token))
    if company is None:
        company = find_company_by_name(db, ref.name)
        if company is not None and ref.platform and ref.token and not company.ats_platform:
            company.ats_platform, company.ats_token = ref.platform, ref.token
            company.careers_url = company.careers_url or board_url(ref.platform, ref.token)
    created = False
    if company is None:
        company = Company(
            name=ref.name.strip()[:255], slug=_unique_slug(db, ref.name), ats_platform=ref.platform, ats_token=ref.token,
            careers_url=ref.careers_url or (board_url(ref.platform, ref.token) if ref.platform and ref.token else None),
            website=ref.website, logo_url=ref.logo_url, industry=ref.industry, description=ref.description,
            discovered_via=discovered_via,
        )
        db.add(company)
        db.flush()
        created = True
    else:
        if ref.logo_url and not company.logo_url:
            company.logo_url = ref.logo_url
        if ref.description and not company.description:
            company.description = ref.description
        if ref.industry and not company.industry:
            company.industry = ref.industry
        if ref.careers_url and not company.careers_url:
            company.careers_url = ref.careers_url
    ref.company_id = company.id
    return company, created


def company_to_ref(c: Company) -> CompanyRef:
    return CompanyRef(name=c.name, platform=c.ats_platform, token=c.ats_token, company_id=c.id,
                      careers_url=c.careers_url, website=c.website, logo_url=c.logo_url, industry=c.industry)


def boards_by_platform(db: Session, platforms: list[str] | None = None) -> dict[str, list[CompanyRef]]:
    q = select(Company).where(Company.ats_platform.is_not(None), Company.ats_token.is_not(None))
    if platforms is not None:
        q = q.where(Company.ats_platform.in_(platforms))
    out: dict[str, list[CompanyRef]] = {}
    for c in db.scalars(q).all():
        out.setdefault(c.ats_platform, []).append(company_to_ref(c))
    return out


def _token_candidates(name: str) -> list[str]:
    key = company_match_key(name)
    words = key.split()
    cands = ["".join(words), "-".join(words)]
    if words:
        cands.append(words[0])
    return list(dict.fromkeys(c for c in cands if c))


async def probe_ats_boards(name: str, client: httpx.AsyncClient | None = None) -> list[dict]:
    """Try likely board tokens for a company name on each supported ATS. Returns verified boards."""
    from app.sources.registry import ATS_ADAPTERS

    own = client is None
    client = client or make_client()
    ctx = SourceContext(client, use_cache=False)
    found: list[dict] = []

    async def try_one(platform: str, token: str):
        adapter = ATS_ADAPTERS[platform]
        try:
            jobs = await adapter.discover_company_jobs(ctx, CompanyRef(name=name, platform=platform, token=token))
        except Exception:  # noqa: BLE001
            return None
        # Accept boards with jobs; empty boards are ambiguous (APIs often 200 with [] for unknown tokens)
        if jobs:
            return {"platform": platform, "token": token, "jobs": len(jobs), "careers_url": adapter.board_url(token),
                    "company_name": jobs[0].company_name or name}
        return None

    try:
        tasks = [try_one(p, t) for t in _token_candidates(name) for p in ("greenhouse", "lever", "ashby", "workable", "smartrecruiters")]
        for r in await asyncio.gather(*tasks):
            if r and not any(f["platform"] == r["platform"] for f in found):
                found.append(r)
    finally:
        if own:
            await client.aclose()
    return found


def apply_careers_url(company: Company, url: str) -> bool:
    """Set careers URL and detect the ATS from it. Returns True if an ATS board was recognised."""
    company.careers_url = url
    det = detect_ats(url)
    if det:
        company.ats_platform, company.ats_token = det
        return True
    return False


def touch_checked(company: Company, active: int):
    company.last_checked_at = utcnow()
    company.active_vacancies = active
