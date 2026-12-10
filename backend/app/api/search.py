"""Search endpoints: start a search, poll progress, read results, history, saved searches."""
from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.api.deps import get_session
from app.config import get_settings
from app.models import SavedSearch, SearchResult, SearchRun
from app.schemas import (
    OpportunityCard,
    Page,
    SavedSearchIn,
    SavedSearchOut,
    SavedSearchUpdate,
    SearchRequest,
    SearchRunOut,
    SourceRunOut,
)
from app.services.queries import apply_opportunity_filters, paginate, search_results_query, sort_clause, to_cards
from app.services.role_expansion import parse_query
from app.services.search_service import create_search_run, is_stale, start_search_in_background
from app.sources.registry import SEARCHABLE, all_source_info
from app.sources.unavailable import UNAVAILABLE_SOURCES

router = APIRouter(tags=["search"])

_NAMES = {**{k: (a.name, a.kind) for k, a in SEARCHABLE.items()}, **{u.key: (u.name, "unavailable") for u in UNAVAILABLE_SOURCES}}


def run_out(run: SearchRun) -> SearchRunOut:
    out = SearchRunOut.model_validate(run)
    srs = []
    for sr in run.source_runs:
        s = SourceRunOut.model_validate(sr)
        s.name, s.kind = _NAMES.get(sr.source, (sr.source, None))
        srs.append(s)
    out.source_runs = srs
    if is_stale(run):
        out.status = "interrupted"
    return out


@router.get("/sources", summary="All opportunity sources and their configuration status")
def list_sources():
    return all_source_info(get_settings())


@router.get("/search/expand", summary="Preview how a query is expanded into related titles")
def expand(q: str = Query(min_length=1, max_length=200)):
    p = parse_query(q)
    return {"query": q, "role": p.role, "type_hint": p.type_hint, "keywords": p.display_keywords}


@router.post("/search", response_model=SearchRunOut, status_code=status.HTTP_202_ACCEPTED,
             summary="Start a search across all selected sources (runs in background)")
def start_search(body: SearchRequest, db: Session = Depends(get_session)):
    filters = body.filters.model_dump(exclude_none=True, mode="json")
    parsed = parse_query(body.query)
    if parsed.type_hint and not filters.get("types"):
        filters["types"] = [parsed.type_hint]
    unknown = [s for s in (body.sources or []) if s not in SEARCHABLE]
    if unknown:
        raise HTTPException(422, f"Unknown sources: {', '.join(unknown)}")
    run = create_search_run(db, body.query, filters, body.sources, body.saved_search_id)
    start_search_in_background(run.id)
    db.refresh(run)
    return run_out(run)


@router.get("/search/{search_id}", response_model=SearchRunOut, summary="Search progress & per-source status")
def get_search(search_id: int, db: Session = Depends(get_session)):
    run = db.get(SearchRun, search_id)
    if not run:
        raise HTTPException(404, "Search not found")
    db.refresh(run)
    return run_out(run)


@router.get("/search/{search_id}/results", response_model=Page[OpportunityCard], summary="Results of a search, filterable")
def search_results(
    search_id: int,
    location: str | None = None, region: str | None = None,
    experience: list[str] | None = Query(None), types: list[str] | None = Query(None),
    company: str | None = None, industry: str | None = None,
    posted_within_days: int | None = Query(None, ge=1, le=365), deadline_before: date | None = None,
    pay: str | None = None, sources: list[str] | None = Query(None),
    sort: str | None = Query(None, pattern="^(relevance|newest|company|deadline|salary)$"),
    page: int = Query(1, ge=1), page_size: int = Query(30, ge=1, le=100),
    db: Session = Depends(get_session),
):
    if not db.get(SearchRun, search_id):
        raise HTTPException(404, "Search not found")
    q = search_results_query(search_id)
    q = apply_opportunity_filters(q, location=location, region=region, experience=experience, types=types, company=company,
                                  industry=industry, posted_within_days=posted_within_days, deadline_before=deadline_before,
                                  pay=pay, sources=sources, status=None)
    q = q.order_by(*sort_clause(sort, with_score=True))
    rows, total = paginate(db, q, page, page_size)
    extras = {o.id: {"score": s, "is_new": n} for o, s, n in rows}
    return Page(items=to_cards(db, [r[0] for r in rows], extras), total=total, page=page, page_size=page_size)


# ------------------------------------------------------------------ history
@router.get("/search-history", response_model=Page[SearchRunOut], summary="Past searches")
def history(page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100), q: str | None = None,
            db: Session = Depends(get_session)):
    stmt = select(SearchRun)
    if q:
        stmt = stmt.where(func.lower(SearchRun.query).like(f"%{q.lower()}%"))
    stmt = stmt.order_by(SearchRun.started_at.desc())
    rows, total = paginate(db, stmt, page, page_size)
    return Page(items=[run_out(r[0]) for r in rows], total=total, page=page, page_size=page_size)


@router.delete("/search-history/{search_id}", status_code=204, summary="Delete a search history entry")
def delete_history(search_id: int, db: Session = Depends(get_session)):
    run = db.get(SearchRun, search_id)
    if not run:
        raise HTTPException(404, "Search not found")
    db.delete(run)
    db.commit()


@router.delete("/search-history", status_code=204, summary="Clear all search history")
def clear_history(db: Session = Depends(get_session)):
    db.execute(delete(SearchResult))
    for run in db.scalars(select(SearchRun)).all():
        db.delete(run)
    db.commit()


@router.post("/search-history/{search_id}/repeat", response_model=SearchRunOut, status_code=202, summary="Run a past search again")
def repeat(search_id: int, db: Session = Depends(get_session)):
    old = db.get(SearchRun, search_id)
    if not old:
        raise HTTPException(404, "Search not found")
    run = create_search_run(db, old.query, old.filters, old.sources, old.saved_search_id)
    start_search_in_background(run.id)
    db.refresh(run)
    return run_out(run)


# ------------------------------------------------------------------ saved searches
def _saved_out(db: Session, s: SavedSearch) -> SavedSearchOut:
    out = SavedSearchOut.model_validate(s)
    out.last_search_id = db.scalar(select(SearchRun.id).where(SearchRun.saved_search_id == s.id).order_by(SearchRun.id.desc()).limit(1))
    return out


@router.get("/saved-searches", response_model=list[SavedSearchOut])
def list_saved(db: Session = Depends(get_session)):
    return [_saved_out(db, s) for s in db.scalars(select(SavedSearch).order_by(SavedSearch.created_at.desc())).all()]


@router.post("/saved-searches", response_model=SavedSearchOut, status_code=201)
def create_saved(body: SavedSearchIn, db: Session = Depends(get_session)):
    s = SavedSearch(name=body.name, query=body.query, filters=body.filters.model_dump(exclude_none=True, mode="json"),
                    sources=body.sources, auto_refresh=body.auto_refresh, notify=body.notify)
    db.add(s)
    db.commit()
    return _saved_out(db, s)


@router.patch("/saved-searches/{saved_id}", response_model=SavedSearchOut)
def update_saved(saved_id: int, body: SavedSearchUpdate, db: Session = Depends(get_session)):
    s = db.get(SavedSearch, saved_id)
    if not s:
        raise HTTPException(404, "Saved search not found")
    data = body.model_dump(exclude_unset=True)
    if "filters" in data and body.filters is not None:
        data["filters"] = body.filters.model_dump(exclude_none=True, mode="json")
    for k, v in data.items():
        setattr(s, k, v)
    db.commit()
    return _saved_out(db, s)


@router.delete("/saved-searches/{saved_id}", status_code=204)
def delete_saved(saved_id: int, db: Session = Depends(get_session)):
    s = db.get(SavedSearch, saved_id)
    if not s:
        raise HTTPException(404, "Saved search not found")
    db.delete(s)
    db.commit()


@router.post("/saved-searches/{saved_id}/run", response_model=SearchRunOut, status_code=202, summary="Refresh a saved search now")
def run_saved(saved_id: int, db: Session = Depends(get_session)):
    s = db.get(SavedSearch, saved_id)
    if not s:
        raise HTTPException(404, "Saved search not found")
    run = create_search_run(db, s.query, s.filters, s.sources, s.id)
    start_search_in_background(run.id)
    db.refresh(run)
    return run_out(run)
