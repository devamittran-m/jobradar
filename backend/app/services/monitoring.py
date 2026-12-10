"""Monitoring: refresh company boards and saved searches, detect new/changed/removed listings.

Designed to be triggered by an external scheduler (GitHub Actions cron calling
``POST /api/monitoring/run``) so no always-on worker is needed.
"""
from __future__ import annotations

import asyncio
import logging
from datetime import timedelta

from sqlalchemy import select

from app.config import get_settings
from app.db import session_scope
from app.models import Company, CompanyCheck, Opportunity, SavedSearch, SearchRun, utcnow
from app.services.companies import company_to_ref
from app.services.ingest import ingest_job, reconcile_board, refresh_company_counts
from app.services.notifications import notify
from app.services.search_service import create_search_run, run_search
from app.sources.base import SourceContext, _short_error, make_client
from app.sources.registry import ATS_ADAPTERS

log = logging.getLogger("jobradar.monitoring")


async def refresh_company(company_id: int, client=None) -> CompanyCheck:
    """Fetch a company's full careers board and reconcile it with the database."""
    with session_scope() as db:
        company = db.get(Company, company_id)
        if company is None:
            raise ValueError("company not found")
        ref = company_to_ref(company)
        tracked = company.is_tracked
        name = company.name
        had_successful_check = db.scalar(select(CompanyCheck.id).where(
            CompanyCheck.company_id == company_id, CompanyCheck.status == "success").limit(1)) is not None

    adapter = ATS_ADAPTERS.get(ref.platform or "")
    if adapter is None or not ref.token:
        with session_scope() as db:
            check = CompanyCheck(company_id=company_id, status="no_board", error=(
                "No supported careers board (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee) is linked. "
                "Add the careers-page URL or use 'Detect board'."))
            db.add(check)
            db.get(Company, company_id).last_checked_at = utcnow()
            db.flush()
            db.expunge(check)
            return check

    own = client is None
    client = client or make_client()
    try:
        ctx = SourceContext(client, use_cache=False)
        jobs = await adapter.discover_company_jobs(ctx, ref)
    except Exception as exc:  # noqa: BLE001
        with session_scope() as db:
            check = CompanyCheck(company_id=company_id, status="failed", error=_short_error(exc))
            db.add(check)
            db.get(Company, company_id).last_checked_at = utcnow()
            db.flush()
            db.expunge(check)
            return check
    finally:
        if own:
            await client.aclose()

    with session_scope() as db:
        new = changed = 0
        new_titles = []
        for job in jobs:
            outcome = ingest_job(db, job, ref)
            new += int(outcome.created)
            changed += int(outcome.changed and not outcome.created)
            if outcome.created:
                new_titles.append(job.title)
        db.flush()
        removed = reconcile_board(db, company_id, adapter.key, {j.external_id for j in jobs}) if adapter.full_feed else 0
        company = db.get(Company, company_id)
        company.last_checked_at = utcnow()
        refresh_company_counts(db, {company_id})
        msg = None if adapter.full_feed else "This platform is searched by keyword; only the latest 100 postings were checked."
        check = CompanyCheck(company_id=company_id, status="success", jobs_found=len(jobs), new_jobs=new,
                             removed_jobs=removed, changed_jobs=changed, error=msg)
        db.add(check)
        if tracked and new_titles and had_successful_check:
            preview = ", ".join(new_titles[:5]) + (f" and {len(new_titles) - 5} more" if len(new_titles) > 5 else "")
            notify(db, "company_new_jobs", f"{len(new_titles)} new opening(s) at {name}", preview, f"/company/?id={company_id}")
        db.flush()
        db.expunge(check)
        return check


async def run_monitoring(max_companies: int = 60) -> dict:
    """Refresh saved searches (auto_refresh) and tracked companies. Returns a summary."""
    settings = get_settings()
    summary = {"saved_searches": [], "companies": [], "expired": 0, "started_at": utcnow().isoformat()}

    with session_scope() as db:
        searches = [(s.id, s.name, s.query, s.filters, s.sources, s.notify)
                    for s in db.scalars(select(SavedSearch).where(SavedSearch.auto_refresh.is_(True))).all()]
    for sid, name, query, filters, sources, should_notify in searches:
        with session_scope() as db:
            run = create_search_run(db, query, filters, sources, sid, trigger="scheduled")
            run_id = run.id
        await run_search(run_id)
        with session_scope() as db:
            run = db.get(SearchRun, run_id)
            summary["saved_searches"].append({"id": sid, "name": name, "status": run.status, "new": run.new_results,
                                              "unique": run.unique_results})
            if should_notify and run.new_results:
                notify(db, "saved_search_new", f"{run.new_results} new result(s) for “{name}”",
                       f"Saved search '{query}' found {run.new_results} new opportunities.", f"/discover?search={run_id}")

    with session_scope() as db:
        ids = list(db.scalars(select(Company.id).where(Company.is_tracked.is_(True)).order_by(Company.last_checked_at.asc().nullsfirst())
                              .limit(max_companies)))
    async with make_client(settings) as client:
        for cid in ids:
            try:
                check = await refresh_company(cid, client)
                summary["companies"].append({"id": cid, "status": check.status, "new": check.new_jobs, "removed": check.removed_jobs})
            except Exception as exc:  # noqa: BLE001
                summary["companies"].append({"id": cid, "status": "failed", "error": _short_error(exc)})

    # Expire listings whose deadline has passed, and stale aggregator listings not seen for 30 days.
    with session_scope() as db:
        now = utcnow()
        for opp in db.scalars(select(Opportunity).where(Opportunity.status == "active", Opportunity.deadline.is_not(None),
                                                        Opportunity.deadline < now)).all():
            opp.status = "expired"
            summary["expired"] += 1
        for opp in db.scalars(select(Opportunity).where(Opportunity.status == "active",
                                                        Opportunity.last_seen_at < now - timedelta(days=30))).all():
            opp.status = "expired"
            summary["expired"] += 1
        refresh_company_counts(db)
    summary["finished_at"] = utcnow().isoformat()
    return summary


def run_monitoring_sync(max_companies: int = 60) -> dict:
    return asyncio.run(run_monitoring(max_companies))
