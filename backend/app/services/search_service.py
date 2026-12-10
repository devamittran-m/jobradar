"""Search orchestration.

A search runs in a background thread (its own asyncio loop) so the API can return
immediately; the frontend polls ``GET /api/search/{id}`` and shows results progressively
as each source finishes. Every selected source gets a ``SearchSourceRun`` row recording
success / failure / not-configured — failures are never hidden.
"""
from __future__ import annotations

import asyncio
import logging
import threading
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import session_scope
from app.models import Company, Opportunity, SavedSearch, SearchResult, SearchRun, SearchSourceRun, utcnow
from app.services.companies import boards_by_platform, company_to_ref, get_or_create_company
from app.services.ingest import ingest_job, reconcile_board, refresh_company_counts
from app.services.role_expansion import TitleMatcher, parse_query
from app.sources.base import NormalizedJob, SourceContext, SourceResult, _short_error, make_client
from app.sources.registry import ATS_ADAPTERS, SEARCHABLE, default_source_keys
from app.sources.unavailable import UNAVAILABLE_SOURCES

log = logging.getLogger("jobradar.search")

# Jobs whose list payload lacks a description get details fetched for up to this many per source.
DETAIL_FETCH_LIMIT = 40


def create_search_run(db: Session, query: str, filters: dict | None = None, sources: list[str] | None = None,
                      saved_search_id: int | None = None, trigger: str = "manual") -> SearchRun:
    settings = get_settings()
    parsed = parse_query(query)
    selected = [s for s in (sources or default_source_keys(settings)) if s in SEARCHABLE]
    run = SearchRun(
        query=query.strip(), expanded_keywords=parsed.display_keywords, filters=filters or {},
        sources=selected, saved_search_id=saved_search_id, trigger=trigger, status="pending",
    )
    db.add(run)
    db.flush()
    for key in selected:
        adapter = SEARCHABLE[key]
        configured, reason = adapter.is_configured(settings)
        db.add(SearchSourceRun(search_id=run.id, source=key, status="pending" if configured else "not_configured",
                               message=None if configured else reason))
    for u in UNAVAILABLE_SOURCES:
        db.add(SearchSourceRun(search_id=run.id, source=u.key, status="unavailable", message=u.info(settings)["status_reason"]))
    db.commit()
    return run


def start_search_in_background(search_id: int) -> threading.Thread:
    t = threading.Thread(target=lambda: asyncio.run(run_search(search_id)), name=f"search-{search_id}", daemon=True)
    t.start()
    return t


async def run_search(search_id: int) -> None:
    settings = get_settings()
    with session_scope() as db:
        run = db.get(SearchRun, search_id)
        if run is None:
            return
        run.status = "running"
        query = run.query
        selected = list(run.sources or [])
        pending = {sr.source for sr in run.source_runs if sr.status == "pending"}
    parsed = parse_query(query)
    lock = asyncio.Lock()
    stats = {"raw": 0, "unique": set(), "new": 0, "companies": 0}

    async with make_client(settings) as client:
        with session_scope() as db:
            boards = boards_by_platform(db, [k for k in selected if k in ATS_ADAPTERS])
        ctx = SourceContext(client, settings, parsed=parsed, boards=boards)

        async def run_source(key: str):
            adapter = SEARCHABLE[key]
            await _mark_source(search_id, key, status="running", started_at=utcnow())
            try:
                result: SourceResult = await adapter.fetch_jobs(ctx, parsed)
                if adapter.kind == "web_search" and result.companies:
                    result = await _follow_discovered_boards(ctx, result, lock, stats)
                await _enrich_details(ctx, adapter, result)
                async with lock:
                    count = _store_results(search_id, key, result, parsed, stats)
                status = "success" if count else "no_results"
                if result.boards_failed and result.boards_failed >= max(1, result.boards_checked):
                    status = "failed"
                elif result.boards_failed:
                    status = "partial"
                msg = result.message
                if result.errors:
                    shown = "; ".join(result.errors[:5])
                    more = f" (+{len(result.errors) - 5} more)" if len(result.errors) > 5 else ""
                    msg = f"{msg + ' ' if msg else ''}{result.boards_failed} of {result.boards_checked} boards failed: {shown}{more}"
                await _mark_source(search_id, key, status=status, result_count=count, boards_checked=result.boards_checked,
                                   boards_failed=result.boards_failed, message=msg, finished_at=utcnow())
            except Exception as exc:  # noqa: BLE001
                log.exception("source %s failed", key)
                await _mark_source(search_id, key, status="failed", message=_short_error(exc), finished_at=utcnow())

        await asyncio.gather(*(run_source(k) for k in selected if k in pending))

    with session_scope() as db:
        run = db.get(SearchRun, search_id)
        srs = [sr for sr in run.source_runs if sr.source in selected]
        failed = [sr for sr in srs if sr.status == "failed"]
        ok = [sr for sr in srs if sr.status in ("success", "no_results", "partial")]
        run.status = "failed" if srs and not ok else ("partial" if failed or any(sr.status == "partial" for sr in srs) else "completed")
        run.finished_at = utcnow()
        run.raw_results = stats["raw"]
        run.unique_results = len(stats["unique"])
        run.duplicates_removed = max(0, stats["raw"] - len(stats["unique"]))
        run.new_results = stats["new"]
        run.companies_discovered = stats["companies"]
        if run.saved_search_id:
            ss = db.get(SavedSearch, run.saved_search_id)
            if ss:
                ss.last_run_at = run.finished_at
                ss.last_result_count = run.unique_results
        refresh_company_counts(db)


async def _mark_source(search_id: int, key: str, **values):
    with session_scope() as db:
        sr = db.scalar(select(SearchSourceRun).where(SearchSourceRun.search_id == search_id, SearchSourceRun.source == key))
        if sr:
            for k, v in values.items():
                setattr(sr, k, v)


async def _enrich_details(ctx: SourceContext, adapter, result: SourceResult):
    """Fetch full descriptions for jobs whose listing payload did not include them (bounded)."""
    todo = [j for j in result.jobs if not j.details_complete][:DETAIL_FETCH_LIMIT]
    if not todo:
        return

    async def one(job: NormalizedJob):
        try:
            return await adapter.fetch_job_details(ctx, job)
        except Exception:  # noqa: BLE001 - keep the summary version
            return job

    enriched = await asyncio.gather(*(one(j) for j in todo))
    by_id = {j.external_id: j for j in enriched}
    result.jobs = [by_id.get(j.external_id, j) if not j.details_complete else j for j in result.jobs]


async def _follow_discovered_boards(ctx: SourceContext, result: SourceResult, lock: asyncio.Lock, stats: dict) -> SourceResult:
    """Web-search discovered new ATS boards: add companies, then fetch their jobs via the ATS adapter."""
    merged = SourceResult(boards_checked=result.boards_checked, message=result.message)
    async with lock:
        with session_scope() as db:
            refs = []
            for ref in result.companies:
                company, created = get_or_create_company(db, ref, discovered_via="web_search")
                stats["companies"] += int(created)
                refs.append(company_to_ref(company))
    for ref in refs:
        adapter = ATS_ADAPTERS.get(ref.platform or "")
        if not adapter:
            continue
        try:
            jobs = await adapter.discover_company_jobs(ctx, ref)
            merged.jobs.extend(j for j in jobs if ctx.matcher is None or ctx.matcher.score(j.title)[0] > 0)
        except Exception as exc:  # noqa: BLE001
            merged.boards_failed += 1
            merged.errors.append(f"{ref.name}: {_short_error(exc)}")
    merged.companies = refs
    return merged


def _store_results(search_id: int, source_key: str, result: SourceResult, parsed, stats: dict) -> int:
    matcher = TitleMatcher(parsed)
    count = 0
    touched_companies: set[int] = set()
    with session_scope() as db:
        for ref in result.companies:
            if source_key in ATS_ADAPTERS:
                continue  # ATS companies already exist
            _, created = get_or_create_company(db, ref, discovered_via=source_key)
            stats["companies"] += int(created)
        for job in result.jobs:
            score, kw = matcher.score(job.title)
            if score <= 0:
                continue
            outcome = ingest_job(db, job)
            opp = outcome.opportunity
            stats["raw"] += 1
            if opp.id in stats["unique"]:
                continue
            stats["unique"].add(opp.id)
            stats["new"] += int(outcome.created)
            if opp.company_id:
                touched_companies.add(opp.company_id)
            exists = db.scalar(select(SearchResult.id).where(SearchResult.search_id == search_id, SearchResult.opportunity_id == opp.id))
            if not exists:
                db.add(SearchResult(search_id=search_id, opportunity_id=opp.id, score=score, matched_keyword=kw, is_new=outcome.created))
                count += 1
        db.flush()
        for company_id, ids in result.board_ids.items():
            reconcile_board(db, company_id, source_key, ids)
            touched_companies.add(company_id)
            c = db.get(Company, company_id)
            if c:
                c.last_checked_at = utcnow()
        refresh_company_counts(db, touched_companies) if touched_companies else None
    return count


def recent_identical_run(db: Session, query: str, sources: list[str] | None, minutes: int = 2) -> SearchRun | None:
    since = utcnow() - timedelta(minutes=minutes)
    run = db.scalar(select(SearchRun).where(SearchRun.query == query.strip(), SearchRun.started_at >= since,
                                            SearchRun.status.in_(["pending", "running"])).order_by(SearchRun.id.desc()))
    return run


def is_stale(run: SearchRun, now: datetime | None = None) -> bool:
    """A run stuck in running for >15 minutes (e.g. the server restarted mid-search)."""
    now = now or utcnow()
    return run.status in ("pending", "running") and (now - run.started_at) > timedelta(minutes=15)


def opportunity_query_for_run(search_id: int):
    return select(Opportunity).join(SearchResult, SearchResult.opportunity_id == Opportunity.id).where(SearchResult.search_id == search_id)
