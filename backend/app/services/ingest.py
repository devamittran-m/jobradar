"""Normalise, deduplicate and persist jobs coming from source adapters."""
from __future__ import annotations

from dataclasses import dataclass
from urllib.parse import urlparse, urlunparse

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.models import Company, Opportunity, OpportunitySnapshot, OpportunitySource, utcnow
from app.services import classify
from app.services.companies import company_match_key, get_or_create_company
from app.services.text import extract_sections, normalize_text, normalize_title, stable_hash
from app.sources.base import CompanyRef, NormalizedJob

# Higher = more authoritative. ATS data (the company's own board) wins over aggregators.
SOURCE_PRIORITY = {"greenhouse": 10, "lever": 10, "ashby": 10, "workable": 10, "smartrecruiters": 10, "recruitee": 10, "manual": 5}


def _priority(source: str) -> int:
    return SOURCE_PRIORITY.get(source, 1)


def canonical_url(url: str | None) -> str | None:
    if not url:
        return None
    try:
        p = urlparse(url.strip())
    except ValueError:
        return url
    # Drop tracking query strings but keep IDs that some boards put in the query (gh_jid)
    query = "&".join(q for q in p.query.split("&") if q.startswith(("gh_jid", "id=", "jobId", "jid")))
    return urlunparse((p.scheme.lower(), (p.hostname or "").lower(), p.path.rstrip("/"), "", query, ""))


def dedupe_key_for(company_name: str, title: str, location: str | None) -> str:
    return stable_hash(company_match_key(company_name), normalize_title(title), normalize_text(location or ""))[:64]


def content_hash_for(job: NormalizedJob) -> str:
    return stable_hash(job.title, job.location, (job.description_text or "")[:20000], job.salary_text, job.deadline, job.apply_url)


@dataclass
class IngestOutcome:
    opportunity: Opportunity
    created: bool
    changed: bool
    company_created: bool


def _find_existing(db: Session, job: NormalizedJob, company_name: str) -> Opportunity | None:
    src = db.scalar(select(OpportunitySource).where(OpportunitySource.source == job.source,
                                                    OpportunitySource.external_id == job.external_id))
    if src:
        return src.opportunity
    if job.listing_url:
        opp = db.scalar(select(Opportunity).where(Opportunity.listing_url == job.listing_url).limit(1))
        if opp:
            return opp
    opp = db.scalar(select(Opportunity).where(Opportunity.dedupe_key == dedupe_key_for(company_name, job.title, job.location)))
    if opp:
        return opp
    # Cross-source: remote aggregator listing that duplicates an active vacancy of the same company & title
    if job.is_remote:
        return db.scalar(select(Opportunity).where(
            Opportunity.normalized_title == normalize_title(job.title),
            Opportunity.company_name == company_name, Opportunity.is_remote.is_(True), Opportunity.status == "active",
        ).limit(1))
    return None


def _apply_fields(opp: Opportunity, job: NormalizedJob, company: Company | None, overwrite: bool):
    """Copy job fields onto the opportunity. With overwrite=False only empty fields are filled."""

    def put(attr, value):
        if value in (None, "", []):
            return
        if overwrite or getattr(opp, attr) in (None, "", []):
            setattr(opp, attr, value)

    is_remote = classify.detect_remote(job.location, job.workplace_type, job.is_remote)
    workplace = classify.normalize_workplace(job.workplace_type, is_remote)
    opp_type = classify.classify_opportunity_type(job.title, job.employment_type, " ".join(job.tags[:5]) if job.tags else None)
    level, exp_text = classify.classify_experience(job.title, job.description_text, opp_type)
    if level == "not_specified" and job.experience_hint:
        hint = job.experience_hint.lower()
        if any(w in hint for w in ("entry", "junior", "intern", "graduate")):
            level = "entry" if "intern" not in hint else "fresher"
        elif any(w in hint for w in ("senior", "mid", "lead", "director", "executive", "manager")):
            level = "experienced"
    sections = extract_sections(job.description_text)
    smin, smax, cur = job.salary_min, job.salary_max, job.salary_currency
    if job.salary_text and not (smin or smax):
        smin, smax, cur2 = classify.parse_salary_text(job.salary_text)
        cur = cur or cur2

    put("title", job.title[:500])
    if overwrite or not opp.normalized_title:
        opp.normalized_title = normalize_title(job.title)[:500]
    put("location", (job.location or "")[:500] or None)
    if overwrite or opp.region in (None, "unknown"):
        opp.region = classify.classify_region(job.location, is_remote)
    if is_remote:
        opp.is_remote = True
    put("workplace_type", workplace)
    put("department", (job.department or "")[:255] or None)
    put("industry", job.industry or (company.industry if company else None))
    if overwrite or opp.opportunity_type in (None, "full_time"):
        opp.opportunity_type = opp_type
    put("employment_type", (job.employment_type or "")[:80] or None)
    if overwrite or opp.experience_level in (None, "not_specified"):
        opp.experience_level = level
    put("experience_text", exp_text)
    put("salary_text", (job.salary_text or "")[:255] or None)
    put("salary_min", smin)
    put("salary_max", smax)
    put("salary_currency", cur)
    put("salary_period", job.salary_period)
    opp.pay_status = classify.pay_status(opp.opportunity_type, opp.salary_text, opp.salary_min, job.description_text)
    put("posted_at", job.posted_at)
    put("deadline", job.deadline)
    put("description_html", job.description_html)
    put("description_text", job.description_text)
    put("responsibilities", sections.get("responsibilities"))
    put("qualifications", sections.get("qualifications"))
    put("preferred_skills", sections.get("preferred_skills"))
    put("tags", job.tags[:15] if job.tags else None)
    put("listing_url", job.listing_url)
    put("apply_url", job.apply_url)
    put("careers_url", job.careers_url or (company.careers_url if company else None))
    put("logo_url", job.logo_url or (company.logo_url if company else None))
    if job.details_complete:
        opp.details_fetched = True


def ingest_job(db: Session, job: NormalizedJob, company_ref: CompanyRef | None = None) -> IngestOutcome:
    """Insert or update one job. Caller commits."""
    now = utcnow()
    ref = company_ref or job.company or CompanyRef(name=job.company_name)
    if not ref.name:
        ref.name = job.company_name
    company, company_created = get_or_create_company(db, ref, discovered_via=job.source)
    company_name = company.name

    opp = _find_existing(db, job, company_name)
    created = changed = False
    new_hash = content_hash_for(job)
    if opp is None:
        opp = Opportunity(
            company_id=company.id, company_name=company_name, title=job.title[:500],
            normalized_title=normalize_title(job.title)[:500],
            dedupe_key=dedupe_key_for(company_name, job.title, job.location), source=job.source,
            external_id=job.external_id, status="active", first_seen_at=now, last_seen_at=now,
            last_verified_at=now, content_hash=new_hash,
        )
        _apply_fields(opp, job, company, overwrite=True)
        db.add(opp)
        db.flush()
        created = True
    else:
        overwrite = _priority(job.source) >= _priority(opp.source)
        if overwrite and opp.source == job.source and opp.content_hash and opp.content_hash != new_hash and job.details_complete:
            changed = True
            db.add(OpportunitySnapshot(opportunity_id=opp.id, reason="changed", data=snapshot_data(opp)))
        _apply_fields(opp, job, company, overwrite=overwrite)
        if overwrite:
            if _priority(job.source) > _priority(opp.source):
                opp.source, opp.external_id = job.source, job.external_id
            if job.details_complete:
                opp.content_hash = new_hash
        if opp.company_id is None:
            opp.company_id = company.id
        opp.last_seen_at = now
        opp.last_verified_at = now
        if opp.status != "active":
            opp.status, opp.removed_at = "active", None
            changed = True

    src = db.scalar(select(OpportunitySource).where(OpportunitySource.source == job.source,
                                                    OpportunitySource.external_id == job.external_id))
    if src is None:
        db.add(OpportunitySource(opportunity_id=opp.id, source=job.source, external_id=job.external_id,
                                 listing_url=job.listing_url, apply_url=job.apply_url, first_seen_at=now, last_seen_at=now))
    else:
        src.last_seen_at = now
        src.listing_url = job.listing_url or src.listing_url
        src.apply_url = job.apply_url or src.apply_url
    return IngestOutcome(opp, created, changed, company_created)


def reconcile_board(db: Session, company_id: int, source: str, seen_external_ids: set[str]) -> int:
    """Mark active opportunities from a full company board that are no longer listed as removed."""
    now = utcnow()
    stale = db.scalars(
        select(Opportunity).join(OpportunitySource, OpportunitySource.opportunity_id == Opportunity.id).where(
            Opportunity.company_id == company_id, Opportunity.status == "active",
            OpportunitySource.source == source, OpportunitySource.external_id.not_in(seen_external_ids or {"__none__"}),
        )
    ).unique().all()
    removed = 0
    for opp in stale:
        # Only remove if no *other* source still lists it recently
        other = db.scalar(select(OpportunitySource.id).where(
            OpportunitySource.opportunity_id == opp.id, OpportunitySource.source != source,
            OpportunitySource.last_seen_at > opp.last_seen_at,
        ).limit(1))
        if other:
            continue
        opp.status = "removed"
        opp.removed_at = now
        removed += 1
    return removed


def refresh_company_counts(db: Session, company_ids: set[int] | None = None):
    from sqlalchemy import func

    q = select(Opportunity.company_id, func.count()).where(Opportunity.status == "active", Opportunity.company_id.is_not(None))
    if company_ids:
        q = q.where(Opportunity.company_id.in_(company_ids))
    counts = dict(db.execute(q.group_by(Opportunity.company_id)).all())
    target = company_ids if company_ids else None
    if target is None:
        db.execute(update(Company).values(active_vacancies=0))
        target = set(counts)
    for cid in target:
        db.execute(update(Company).where(Company.id == cid).values(active_vacancies=counts.get(cid, 0)))


def snapshot_data(opp: Opportunity) -> dict:
    fields = [
        "title", "company_name", "location", "workplace_type", "opportunity_type", "employment_type", "experience_level",
        "experience_text", "salary_text", "salary_min", "salary_max", "salary_currency", "salary_period", "pay_status",
        "description_html", "description_text", "responsibilities", "qualifications", "preferred_skills", "source",
        "listing_url", "apply_url", "careers_url", "department", "status",
    ]
    data = {f: getattr(opp, f) for f in fields}
    for f in ("posted_at", "deadline", "last_verified_at"):
        v = getattr(opp, f)
        data[f] = v.isoformat() if v else None
    return data


def take_snapshot(db: Session, opp: Opportunity, reason: str, application_id: int | None = None) -> OpportunitySnapshot:
    snap = OpportunitySnapshot(opportunity_id=opp.id, application_id=application_id, reason=reason, data=snapshot_data(opp))
    db.add(snap)
    return snap
