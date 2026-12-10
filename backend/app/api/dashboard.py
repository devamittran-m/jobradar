"""Dashboard metrics — computed live from the database (nothing hard-coded)."""
from __future__ import annotations

from datetime import date, timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.applications import app_out
from app.api.deps import get_session
from app.models import (
    APPLICATION_STATUSES,
    Application,
    ApplicationEvent,
    ApplicationStatusHistory,
    Company,
    Notification,
    Opportunity,
    SavedOpportunity,
    SearchRun,
    utcnow,
)
from app.schemas import EventOut
from app.services.queries import to_cards

router = APIRouter(tags=["dashboard"])

# Statuses that imply the application was actually submitted
SUBMITTED = {"applied", "assessment", "interview_scheduled", "interview_completed", "offer", "rejected", "no_response"}


@router.get("/dashboard", summary="Overview metrics and lists")
def dashboard(db: Session = Depends(get_session)):
    now = utcnow()
    by_status = dict(db.execute(select(Application.status, func.count()).group_by(Application.status)).all())
    ever = lambda statuses: db.scalar(  # noqa: E731
        select(func.count(func.distinct(ApplicationStatusHistory.application_id))).where(ApplicationStatusHistory.to_status.in_(statuses))
    ) or 0
    interviews_upcoming = db.scalar(select(func.count()).select_from(ApplicationEvent).where(
        ApplicationEvent.kind == "interview", ApplicationEvent.completed.is_(False), ApplicationEvent.scheduled_at >= now)) or 0
    metrics = {
        "active_opportunities": db.scalar(select(func.count()).select_from(Opportunity).where(Opportunity.status == "active")) or 0,
        "new_this_week": db.scalar(select(func.count()).select_from(Opportunity).where(
            Opportunity.status == "active", Opportunity.first_seen_at >= now - timedelta(days=7))) or 0,
        "companies": db.scalar(select(func.count()).select_from(Company)) or 0,
        "companies_hiring": db.scalar(select(func.count()).select_from(Company).where(Company.active_vacancies > 0)) or 0,
        "saved": db.scalar(select(func.count()).select_from(SavedOpportunity)) or 0,
        "shortlisted": db.scalar(select(func.count()).select_from(Opportunity).where(Opportunity.is_shortlisted.is_(True))) or 0,
        "applications_total": sum(by_status.values()),
        "applications_submitted": sum(v for k, v in by_status.items() if k in SUBMITTED),
        "assessments": ever(["assessment"]),
        "interviews_scheduled": interviews_upcoming,
        "interviews_total": ever(["interview_scheduled", "interview_completed"]),
        "offers": by_status.get("offer", 0),
        "rejections": by_status.get("rejected", 0),
        "searches_run": db.scalar(select(func.count()).select_from(SearchRun)) or 0,
        "unread_notifications": db.scalar(select(func.count()).select_from(Notification).where(Notification.is_read.is_(False))) or 0,
    }
    status_breakdown = [{"status": s, "count": by_status.get(s, 0)} for s in APPLICATION_STATUSES]
    type_breakdown = [{"type": t, "count": c} for t, c in db.execute(
        select(Opportunity.opportunity_type, func.count()).where(Opportunity.status == "active").group_by(Opportunity.opportunity_type)).all()]

    recent_apps = db.scalars(select(Application).order_by(Application.updated_at.desc()).limit(6)).all()
    upcoming = db.scalars(select(ApplicationEvent).where(ApplicationEvent.completed.is_(False), ApplicationEvent.scheduled_at >= now - timedelta(hours=12))
                          .order_by(ApplicationEvent.scheduled_at.asc()).limit(8)).all()
    follow_ups = db.scalars(select(Application).where(Application.follow_up_date.is_not(None),
                                                      Application.follow_up_date <= date.today() + timedelta(days=7),
                                                      Application.status.not_in(["offer", "rejected", "withdrawn"]))
                            .order_by(Application.follow_up_date.asc()).limit(8)).all()
    recent_saved = db.scalars(select(Opportunity).join(SavedOpportunity).order_by(SavedOpportunity.saved_at.desc()).limit(6)).all()
    recent_found = db.scalars(select(Opportunity).where(Opportunity.status == "active")
                              .order_by(Opportunity.first_seen_at.desc(), Opportunity.posted_at.desc()).limit(8)).all()
    # Applications per week (last 8 weeks) from status history
    weeks = []
    start = date.today() - timedelta(days=date.today().weekday()) - timedelta(weeks=7)
    for i in range(8):
        ws = start + timedelta(weeks=i)
        we = ws + timedelta(days=7)
        cnt = db.scalar(select(func.count()).select_from(Application).where(Application.date_applied >= ws, Application.date_applied < we)) or 0
        weeks.append({"week": ws.isoformat(), "applied": cnt})

    return {
        "metrics": metrics,
        "status_breakdown": status_breakdown,
        "type_breakdown": type_breakdown,
        "applications_per_week": weeks,
        "recent_applications": [app_out(a) for a in recent_apps],
        "upcoming_events": [{**EventOut.model_validate(e).model_dump(), "company_name": e.application.company_name,
                             "job_title": e.application.job_title} for e in upcoming],
        "follow_ups_due": [app_out(a) for a in follow_ups],
        "recent_saved": to_cards(db, list(recent_saved)),
        "recently_discovered": to_cards(db, list(recent_found)),
    }
