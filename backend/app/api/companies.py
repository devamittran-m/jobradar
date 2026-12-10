"""Company directory endpoints."""
from __future__ import annotations

import asyncio

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_session
from app.models import Application, Company, CompanyCheck, Opportunity, SavedOpportunity
from app.schemas import (
    ApplicationOut,
    CompanyBrief,
    CompanyCheckOut,
    CompanyCreate,
    CompanyOut,
    CompanyUpdate,
    OpportunityCard,
    Page,
    ProbeRequest,
)
from app.services.companies import _unique_slug, apply_careers_url, find_company_by_name, probe_ats_boards
from app.services.monitoring import refresh_company
from app.services.queries import paginate, to_cards

router = APIRouter(tags=["companies"])


def _counts(db: Session, company_id: int) -> tuple[int, int]:
    saved = db.scalar(select(func.count()).select_from(SavedOpportunity).join(Opportunity)
                      .where(Opportunity.company_id == company_id)) or 0
    apps = db.scalar(select(func.count()).select_from(Application).where(Application.company_id == company_id)) or 0
    return saved, apps


def _out(db: Session, c: Company) -> CompanyOut:
    out = CompanyOut.model_validate(c)
    out.saved_count, out.application_count = _counts(db, c.id)
    return out


def _get(db: Session, company_id: int) -> Company:
    c = db.get(Company, company_id)
    if not c:
        raise HTTPException(404, "Company not found")
    return c


@router.get("/companies", response_model=Page[CompanyBrief], summary="Search the company directory")
def list_companies(q: str | None = None, industry: str | None = None, platform: str | None = None,
                   has_openings: bool | None = None, tracked: bool | None = None, india: bool | None = None,
                   sort: str = Query("openings", pattern="^(openings|name|recent|checked)$"),
                   page: int = Query(1, ge=1), page_size: int = Query(30, ge=1, le=200), db: Session = Depends(get_session)):
    stmt = select(Company)
    if q:
        stmt = stmt.where(or_(func.lower(Company.name).like(f"%{q.lower()}%"), func.lower(Company.industry).like(f"%{q.lower()}%")))
    if industry:
        stmt = stmt.where(Company.industry == industry)
    if platform == "none":
        stmt = stmt.where(Company.ats_platform.is_(None))
    elif platform:
        stmt = stmt.where(Company.ats_platform == platform)
    if has_openings is True:
        stmt = stmt.where(Company.active_vacancies > 0)
    elif has_openings is False:
        stmt = stmt.where(Company.active_vacancies == 0)
    if tracked is not None:
        stmt = stmt.where(Company.is_tracked.is_(tracked))
    if india:
        stmt = stmt.where(or_(Company.india_presence.is_(True),
                              Company.id.in_(select(Opportunity.company_id).where(Opportunity.region == "india"))))
    order = {
        "openings": [Company.active_vacancies.desc(), Company.name.asc()],
        "name": [Company.name.asc()],
        "recent": [Company.created_at.desc()],
        "checked": [Company.last_checked_at.desc().nullslast()],
    }[sort]
    rows, total = paginate(db, stmt.order_by(*order), page, page_size)
    return Page(items=[CompanyBrief.model_validate(r[0]) for r in rows], total=total, page=page, page_size=page_size)


@router.get("/companies/industries", summary="Industries present in the directory")
def industries(db: Session = Depends(get_session)):
    rows = db.execute(select(Company.industry, func.count()).where(Company.industry.is_not(None))
                      .group_by(Company.industry).order_by(Company.industry)).all()
    return [{"value": i, "count": c} for i, c in rows]


@router.post("/companies/probe", summary="Detect a company's careers board on supported ATS platforms")
def probe(body: ProbeRequest):
    return {"name": body.name, "boards": asyncio.run(probe_ats_boards(body.name))}


@router.post("/companies", response_model=CompanyOut, status_code=201, summary="Add a company to the directory")
def create_company(body: CompanyCreate, db: Session = Depends(get_session)):
    existing = find_company_by_name(db, body.name)
    if existing:
        raise HTTPException(409, f"'{existing.name}' is already in the directory (id {existing.id}).")
    c = Company(name=body.name.strip(), slug=_unique_slug(db, body.name), website=body.website, linkedin_url=body.linkedin_url,
                industry=body.industry, headquarters=body.headquarters, description=body.description, notes=body.notes,
                is_tracked=body.is_tracked, discovered_via="manual")
    if body.careers_url:
        apply_careers_url(c, body.careers_url)
    if not c.ats_platform and body.auto_detect_board:
        boards = asyncio.run(probe_ats_boards(body.name))
        if boards:
            b = boards[0]
            c.ats_platform, c.ats_token = b["platform"], b["token"]
            c.careers_url = c.careers_url or b["careers_url"]
    if c.ats_platform:
        clash = db.scalar(select(Company).where(Company.ats_platform == c.ats_platform, Company.ats_token == c.ats_token))
        if clash:
            raise HTTPException(409, f"That careers board already belongs to '{clash.name}' (id {clash.id}).")
    db.add(c)
    db.commit()
    return _out(db, c)


@router.get("/companies/{company_id}", response_model=CompanyOut)
def get_company(company_id: int, db: Session = Depends(get_session)):
    return _out(db, _get(db, company_id))


@router.patch("/companies/{company_id}", response_model=CompanyOut)
def update_company(company_id: int, body: CompanyUpdate, db: Session = Depends(get_session)):
    c = _get(db, company_id)
    data = body.model_dump(exclude_unset=True)
    careers = data.pop("careers_url", None) if "careers_url" in data else None
    for k, v in data.items():
        setattr(c, k, v)
    if "careers_url" in body.model_fields_set:
        if careers:
            from app.services.ats_detect import detect_ats

            det = detect_ats(careers)
            if det:
                clash = db.scalar(select(Company).where(Company.ats_platform == det[0], Company.ats_token == det[1], Company.id != c.id))
                if clash:
                    raise HTTPException(409, f"That careers board already belongs to '{clash.name}'.")
            apply_careers_url(c, careers)
        else:
            c.careers_url = None
    db.commit()
    return _out(db, c)


@router.delete("/companies/{company_id}", status_code=204)
def delete_company(company_id: int, db: Session = Depends(get_session)):
    c = _get(db, company_id)
    db.delete(c)
    db.commit()


@router.post("/companies/{company_id}/refresh", response_model=CompanyCheckOut, summary="Re-check the company's careers board now")
def refresh(company_id: int, db: Session = Depends(get_session)):
    _get(db, company_id)
    return asyncio.run(refresh_company(company_id))


@router.post("/companies/{company_id}/detect-board", response_model=CompanyOut, summary="Probe ATS platforms for this company's board")
def detect_board(company_id: int, db: Session = Depends(get_session)):
    c = _get(db, company_id)
    boards = asyncio.run(probe_ats_boards(c.name))
    for b in boards:
        clash = db.scalar(select(Company).where(Company.ats_platform == b["platform"], Company.ats_token == b["token"]))
        if clash is None or clash.id == c.id:
            c.ats_platform, c.ats_token = b["platform"], b["token"]
            c.careers_url = c.careers_url or b["careers_url"]
            break
    else:
        raise HTTPException(404, "No careers board found on Greenhouse, Lever, Ashby, Workable or SmartRecruiters for this name. "
                                 "You can paste the careers-page URL instead.")
    db.commit()
    return _out(db, c)


@router.get("/companies/{company_id}/opportunities", response_model=Page[OpportunityCard])
def company_opportunities(company_id: int, status: str = Query("active", pattern="^(active|removed|expired|all)$"),
                          page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=200), db: Session = Depends(get_session)):
    _get(db, company_id)
    stmt = select(Opportunity).where(Opportunity.company_id == company_id)
    if status != "all":
        stmt = stmt.where(Opportunity.status == status)
    rows, total = paginate(db, stmt.order_by(func.coalesce(Opportunity.posted_at, Opportunity.first_seen_at).desc()), page, page_size)
    return Page(items=to_cards(db, [r[0] for r in rows]), total=total, page=page, page_size=page_size)


@router.get("/companies/{company_id}/saved", response_model=list[OpportunityCard])
def company_saved(company_id: int, db: Session = Depends(get_session)):
    opps = db.scalars(select(Opportunity).join(SavedOpportunity).where(Opportunity.company_id == company_id)).all()
    return to_cards(db, list(opps))


@router.get("/companies/{company_id}/applications", response_model=list[ApplicationOut])
def company_applications(company_id: int, db: Session = Depends(get_session)):
    from app.api.applications import app_out

    apps = db.scalars(select(Application).where(Application.company_id == company_id).order_by(Application.created_at.desc())).all()
    return [app_out(a) for a in apps]


@router.get("/companies/{company_id}/checks", response_model=list[CompanyCheckOut])
def company_checks(company_id: int, db: Session = Depends(get_session)):
    return db.scalars(select(CompanyCheck).where(CompanyCheck.company_id == company_id).order_by(CompanyCheck.checked_at.desc()).limit(20)).all()
