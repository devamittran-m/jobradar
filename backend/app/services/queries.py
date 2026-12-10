"""Reusable query building for opportunity lists (used by /opportunities and search results)."""
from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import Select, and_, case, func, or_, select
from sqlalchemy.orm import Session

from app.models import Application, Opportunity, SavedOpportunity, SearchResult, utcnow
from app.schemas import OpportunityCard
from app.services.text import normalize_text


def apply_opportunity_filters(q: Select, *, text: str | None = None, location: str | None = None, region: str | None = None,
                              experience: list[str] | None = None, types: list[str] | None = None,
                              company: str | None = None, company_id: int | None = None, industry: str | None = None,
                              posted_within_days: int | None = None, deadline_before=None, pay: str | None = None,
                              sources: list[str] | None = None, status: str | None = "active",
                              saved: bool | None = None, shortlisted: bool | None = None) -> Select:
    if status and status != "all":
        q = q.where(Opportunity.status == status)
    if text:
        like = f"%{normalize_text(text)}%"
        q = q.where(or_(Opportunity.normalized_title.like(like), func.lower(Opportunity.company_name).like(f"%{text.lower()}%")))
    if location:
        q = q.where(func.lower(Opportunity.location).like(f"%{location.lower()}%"))
    if region == "remote":
        q = q.where(Opportunity.is_remote.is_(True))
    elif region in ("india", "international"):
        q = q.where(Opportunity.region == region)
    if experience:
        q = q.where(Opportunity.experience_level.in_(experience))
    if types:
        q = q.where(Opportunity.opportunity_type.in_(types))
    if company_id:
        q = q.where(Opportunity.company_id == company_id)
    elif company:
        q = q.where(func.lower(Opportunity.company_name).like(f"%{company.lower()}%"))
    if industry:
        q = q.where(func.lower(Opportunity.industry).like(f"%{industry.lower()}%"))
    if posted_within_days:
        since = utcnow() - timedelta(days=posted_within_days)
        q = q.where(func.coalesce(Opportunity.posted_at, Opportunity.first_seen_at) >= since)
    if deadline_before:
        q = q.where(Opportunity.deadline.is_not(None), Opportunity.deadline <= datetime.combine(deadline_before, datetime.max.time()))
    if pay == "paid":
        q = q.where(Opportunity.pay_status == "paid")
    elif pay == "unpaid":
        q = q.where(Opportunity.pay_status == "unpaid")
    elif pay == "disclosed":
        q = q.where(or_(Opportunity.salary_text.is_not(None), Opportunity.salary_min.is_not(None)))
    if sources:
        q = q.where(Opportunity.source.in_(sources))
    if saved is True:
        q = q.where(Opportunity.saved.has())
    if shortlisted is True:
        q = q.where(Opportunity.is_shortlisted.is_(True))
    return q


def sort_clause(sort: str | None, with_score: bool = False):
    posted = func.coalesce(Opportunity.posted_at, Opportunity.first_seen_at)
    if sort == "newest":
        return [posted.desc(), Opportunity.id.desc()]
    if sort == "company":
        return [Opportunity.company_name.asc(), Opportunity.title.asc()]
    if sort == "deadline":
        return [case((Opportunity.deadline.is_(None), 1), else_=0), Opportunity.deadline.asc()]
    if sort == "salary":
        return [case((Opportunity.salary_max.is_(None), 1), else_=0), Opportunity.salary_max.desc()]
    if with_score:
        return [SearchResult.score.desc(), posted.desc()]
    return [posted.desc(), Opportunity.id.desc()]


def paginate(db: Session, q: Select, page: int, page_size: int):
    total = db.scalar(select(func.count()).select_from(q.order_by(None).subquery())) or 0
    rows = db.execute(q.limit(page_size).offset((page - 1) * page_size)).all()
    return rows, total


def to_cards(db: Session, opps: list[Opportunity], extras: dict[int, dict] | None = None) -> list[OpportunityCard]:
    ids = [o.id for o in opps]
    saved_ids = set(db.scalars(select(SavedOpportunity.opportunity_id).where(SavedOpportunity.opportunity_id.in_(ids)))) if ids else set()
    app_map = dict(db.execute(select(Application.opportunity_id, Application.id).where(Application.opportunity_id.in_(ids))).all()) if ids else {}
    cards = []
    for o in opps:
        card = OpportunityCard.model_validate(o)
        card.is_saved = o.id in saved_ids
        card.application_id = app_map.get(o.id)
        if extras and o.id in extras:
            for k, v in extras[o.id].items():
                setattr(card, k, v)
        cards.append(card)
    return cards


def search_results_query(search_id: int) -> Select:
    return (select(Opportunity, SearchResult.score, SearchResult.is_new)
            .join(SearchResult, and_(SearchResult.opportunity_id == Opportunity.id, SearchResult.search_id == search_id)))
