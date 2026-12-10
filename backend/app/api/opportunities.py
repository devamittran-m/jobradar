"""Opportunity listing, details, saving, shortlisting, link verification."""
from __future__ import annotations

import asyncio
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_session
from app.models import Application, Opportunity, OpportunitySnapshot, SavedOpportunity, utcnow
from app.schemas import CompanyBrief, OpportunityCard, OpportunityDetail, OpportunityUpdate, Page, SaveRequest, SnapshotOut
from app.services.companies import company_to_ref
from app.services.ingest import ingest_job, take_snapshot
from app.services.queries import apply_opportunity_filters, paginate, sort_clause, to_cards
from app.sources.base import NormalizedJob, SourceContext, make_client
from app.sources.registry import SEARCHABLE

router = APIRouter(tags=["opportunities"])


@router.get("/opportunities", response_model=Page[OpportunityCard], summary="Browse all discovered opportunities")
def list_opportunities(
    q: str | None = None, location: str | None = None, region: str | None = None,
    experience: list[str] | None = Query(None), types: list[str] | None = Query(None),
    company: str | None = None, company_id: int | None = None, industry: str | None = None,
    posted_within_days: int | None = Query(None, ge=1, le=365), deadline_before: date | None = None,
    pay: str | None = None, sources: list[str] | None = Query(None),
    status: str = Query("active", pattern="^(active|removed|expired|all)$"),
    saved: bool | None = None, shortlisted: bool | None = None,
    sort: str | None = Query(None, pattern="^(newest|company|deadline|salary)$"),
    page: int = Query(1, ge=1), page_size: int = Query(30, ge=1, le=100),
    db: Session = Depends(get_session),
):
    stmt = apply_opportunity_filters(select(Opportunity), text=q, location=location, region=region, experience=experience,
                                     types=types, company=company, company_id=company_id, industry=industry,
                                     posted_within_days=posted_within_days, deadline_before=deadline_before, pay=pay,
                                     sources=sources, status=status, saved=saved, shortlisted=shortlisted)
    stmt = stmt.order_by(*sort_clause(sort))
    rows, total = paginate(db, stmt, page, page_size)
    return Page(items=to_cards(db, [r[0] for r in rows]), total=total, page=page, page_size=page_size)


@router.get("/opportunities/facets", summary="Distinct values for filter dropdowns")
def facets(db: Session = Depends(get_session)):
    active = Opportunity.status == "active"
    sources = db.execute(select(Opportunity.source, func.count()).where(active).group_by(Opportunity.source)).all()
    industries = db.execute(select(Opportunity.industry, func.count()).where(active, Opportunity.industry.is_not(None))
                            .group_by(Opportunity.industry).order_by(func.count().desc()).limit(40)).all()
    types = db.execute(select(Opportunity.opportunity_type, func.count()).where(active).group_by(Opportunity.opportunity_type)).all()
    return {
        "sources": [{"value": s, "count": c} for s, c in sources],
        "industries": [{"value": s, "count": c} for s, c in industries],
        "types": [{"value": s, "count": c} for s, c in types],
    }


def _detail(db: Session, opp: Opportunity) -> OpportunityDetail:
    d = OpportunityDetail.model_validate(opp)
    d.is_saved = opp.saved is not None
    d.saved_at = opp.saved.saved_at if opp.saved else None
    d.application_id = db.scalar(select(Application.id).where(Application.opportunity_id == opp.id).limit(1))
    d.company = CompanyBrief.model_validate(opp.company) if opp.company else None
    snaps = db.scalars(select(OpportunitySnapshot).where(OpportunitySnapshot.opportunity_id == opp.id)
                       .order_by(OpportunitySnapshot.captured_at.desc()).limit(10)).all()
    d.snapshots = [SnapshotOut.model_validate(s) for s in snaps]
    return d


def _get(db: Session, opp_id: int) -> Opportunity:
    opp = db.get(Opportunity, opp_id)
    if not opp:
        raise HTTPException(404, "Opportunity not found")
    return opp


@router.get("/opportunities/{opp_id}", response_model=OpportunityDetail)
def get_opportunity(opp_id: int, db: Session = Depends(get_session)):
    return _detail(db, _get(db, opp_id))


@router.patch("/opportunities/{opp_id}", response_model=OpportunityDetail, summary="Update notes / shortlist flag")
def update_opportunity(opp_id: int, body: OpportunityUpdate, db: Session = Depends(get_session)):
    opp = _get(db, opp_id)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(opp, k, v)
    if body.is_shortlisted and opp.saved is None:
        db.add(SavedOpportunity(opportunity_id=opp.id))
        take_snapshot(db, opp, "saved")
    db.commit()
    db.refresh(opp)
    return _detail(db, opp)


@router.post("/opportunities/{opp_id}/save", response_model=OpportunityDetail, summary="Save an opportunity (stores a snapshot)")
def save_opportunity(opp_id: int, body: SaveRequest | None = None, db: Session = Depends(get_session)):
    opp = _get(db, opp_id)
    if opp.saved is None:
        db.add(SavedOpportunity(opportunity_id=opp.id, notes=body.notes if body else None))
        take_snapshot(db, opp, "saved")
    if body and body.shortlist:
        opp.is_shortlisted = True
    db.commit()
    db.refresh(opp)
    return _detail(db, opp)


@router.delete("/opportunities/{opp_id}/save", response_model=OpportunityDetail, summary="Un-save an opportunity")
def unsave_opportunity(opp_id: int, db: Session = Depends(get_session)):
    opp = _get(db, opp_id)
    if opp.saved is not None:
        db.delete(opp.saved)
    opp.is_shortlisted = False
    db.commit()
    db.refresh(opp)
    return _detail(db, opp)


@router.get("/saved", response_model=Page[OpportunityCard], summary="Saved opportunities")
def list_saved(shortlisted: bool | None = None, status: str = Query("all", pattern="^(active|removed|expired|all)$"),
               page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=100), db: Session = Depends(get_session)):
    stmt = select(Opportunity).join(SavedOpportunity, SavedOpportunity.opportunity_id == Opportunity.id)
    stmt = apply_opportunity_filters(stmt, status=status, shortlisted=shortlisted)
    stmt = stmt.order_by(SavedOpportunity.saved_at.desc())
    rows, total = paginate(db, stmt, page, page_size)
    return Page(items=to_cards(db, [r[0] for r in rows]), total=total, page=page, page_size=page_size)


async def _fetch_details(opp: Opportunity) -> NormalizedJob | None:
    adapter = SEARCHABLE.get(opp.source)
    if not adapter or not opp.external_id:
        return None
    ref = company_to_ref(opp.company) if opp.company else None
    job = NormalizedJob(source=opp.source, external_id=opp.external_id, title=opp.title, company_name=opp.company_name,
                        listing_url=opp.listing_url, apply_url=opp.apply_url, company=ref)
    async with make_client() as client:
        return await adapter.fetch_job_details(SourceContext(client, use_cache=False), job)


@router.post("/opportunities/{opp_id}/refresh-details", response_model=OpportunityDetail,
             summary="Fetch the full job description from the source again")
def refresh_details(opp_id: int, db: Session = Depends(get_session)):
    opp = _get(db, opp_id)
    try:
        job = asyncio.run(_fetch_details(opp))
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(502, f"Could not fetch details from {opp.source}: {exc.__class__.__name__}") from exc
    if job is not None and job.details_complete:
        ingest_job(db, job, job.company)
        opp.details_fetched = True
        db.commit()
        db.refresh(opp)
    return _detail(db, opp)


@router.post("/opportunities/{opp_id}/verify-links", response_model=OpportunityDetail,
             summary="Check that the listing and application URLs still respond")
def verify_links(opp_id: int, db: Session = Depends(get_session)):
    opp = _get(db, opp_id)
    adapter = SEARCHABLE.get(opp.source)

    async def check():
        async with make_client() as client:
            ctx = SourceContext(client, use_cache=False)
            if adapter:
                return await asyncio.gather(adapter.validate_listing_url(ctx, opp.listing_url),
                                            adapter.validate_application_url(ctx, opp.apply_url))
            return await asyncio.gather(ctx.check_url(opp.listing_url), ctx.check_url(opp.apply_url))

    listing_ok, apply_ok = asyncio.run(check())
    opp.listing_url_ok, opp.apply_url_ok = listing_ok, apply_ok
    if listing_ok is not False:
        opp.last_verified_at = utcnow()
    if listing_ok is False and opp.status == "active":
        opp.status, opp.removed_at = "removed", utcnow()
    db.commit()
    db.refresh(opp)
    return _detail(db, opp)
