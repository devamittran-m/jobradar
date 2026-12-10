"""Application tracker endpoints (CRUD, status changes, events, calendar)."""
from __future__ import annotations

from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_session
from app.models import (
    Application,
    ApplicationEvent,
    ApplicationStatusHistory,
    CoverLetter,
    Opportunity,
    OpportunitySnapshot,
    Resume,
    SavedOpportunity,
    utcnow,
)
from app.schemas import (
    ApplicationCreate,
    ApplicationDetail,
    ApplicationOut,
    ApplicationUpdate,
    CalendarItem,
    EventIn,
    EventOut,
    EventUpdate,
    HistoryOut,
    Page,
    SnapshotOut,
    StatusChange,
)
from app.services.companies import find_company_by_name
from app.services.ingest import take_snapshot
from app.services.queries import paginate

router = APIRouter(tags=["applications"])


def app_out(a: Application, cls=ApplicationOut):
    out = cls.model_validate(a)
    out.resume_name = a.resume.name if a.resume else None
    out.cover_letter_name = a.cover_letter.name if a.cover_letter else None
    upcoming = [e for e in a.events if not e.completed and e.scheduled_at >= utcnow() - timedelta(hours=12)]
    out.next_event = EventOut.model_validate(upcoming[0]) if upcoming else None
    return out


def _detail(db: Session, a: Application) -> ApplicationDetail:
    d = app_out(a, ApplicationDetail)
    d.history = [HistoryOut.model_validate(h) for h in a.history]
    d.events = [EventOut.model_validate(e) for e in a.events]
    snap = db.scalar(select(OpportunitySnapshot).where(OpportunitySnapshot.application_id == a.id)
                     .order_by(OpportunitySnapshot.captured_at.desc()).limit(1))
    d.snapshot = SnapshotOut.model_validate(snap) if snap else None
    d.company_logo_url = a.company.logo_url if a.company else None
    return d


def _get(db: Session, app_id: int) -> Application:
    a = db.get(Application, app_id)
    if not a:
        raise HTTPException(404, "Application not found")
    return a


def _check_docs(db: Session, resume_id: int | None, cover_letter_id: int | None):
    if resume_id is not None and not db.get(Resume, resume_id):
        raise HTTPException(422, "Resume not found")
    if cover_letter_id is not None and not db.get(CoverLetter, cover_letter_id):
        raise HTTPException(422, "Cover letter not found")


def _set_status(db: Session, a: Application, new_status: str, note: str | None = None):
    if a.status == new_status and a.history:
        return
    db.add(ApplicationStatusHistory(application_id=a.id, from_status=a.status if a.history else None, to_status=new_status, note=note))
    a.status = new_status
    today = date.today()
    if new_status == "applied" and not a.date_applied:
        a.date_applied = today
    if new_status in ("saved", "shortlisted") and not a.date_saved:
        a.date_saved = today
    if new_status in ("assessment", "interview_scheduled", "interview_completed", "offer"):
        a.callback_received = True
    if a.opportunity_id and new_status == "shortlisted":
        opp = db.get(Opportunity, a.opportunity_id)
        if opp:
            opp.is_shortlisted = True


@router.get("/applications", response_model=Page[ApplicationOut], summary="List tracked applications")
def list_applications(
    status: list[str] | None = Query(None), company: str | None = None, opportunity_type: str | None = None,
    q: str | None = None, applied_from: date | None = None, applied_to: date | None = None,
    interview_from: date | None = None, interview_to: date | None = None,
    sort: str = Query("updated", pattern="^(updated|applied|company|follow_up|created)$"),
    page: int = Query(1, ge=1), page_size: int = Query(200, ge=1, le=500), db: Session = Depends(get_session),
):
    stmt = select(Application)
    if status:
        stmt = stmt.where(Application.status.in_(status))
    if company:
        stmt = stmt.where(func.lower(Application.company_name).like(f"%{company.lower()}%"))
    if opportunity_type:
        stmt = stmt.where(Application.opportunity_type == opportunity_type)
    if q:
        like = f"%{q.lower()}%"
        stmt = stmt.where(or_(func.lower(Application.job_title).like(like), func.lower(Application.company_name).like(like)))
    if applied_from:
        stmt = stmt.where(Application.date_applied >= applied_from)
    if applied_to:
        stmt = stmt.where(Application.date_applied <= applied_to)
    if interview_from or interview_to:
        ev = select(ApplicationEvent.application_id).where(ApplicationEvent.kind == "interview")
        if interview_from:
            ev = ev.where(ApplicationEvent.scheduled_at >= datetime.combine(interview_from, datetime.min.time()))
        if interview_to:
            ev = ev.where(ApplicationEvent.scheduled_at <= datetime.combine(interview_to, datetime.max.time()))
        stmt = stmt.where(Application.id.in_(ev))
    order = {
        "updated": [Application.updated_at.desc()],
        "created": [Application.created_at.desc()],
        "applied": [Application.date_applied.desc().nullslast()],
        "company": [Application.company_name.asc()],
        "follow_up": [Application.follow_up_date.asc().nullslast()],
    }[sort]
    rows, total = paginate(db, stmt.order_by(*order), page, page_size)
    return Page(items=[app_out(r[0]) for r in rows], total=total, page=page, page_size=page_size)


@router.post("/applications", response_model=ApplicationDetail, status_code=201,
             summary="Track an application (from a discovered opportunity or entered manually)")
def create_application(body: ApplicationCreate, db: Session = Depends(get_session)):
    _check_docs(db, body.resume_id, body.cover_letter_id)
    data = body.model_dump(exclude_unset=True, exclude={"opportunity_id", "status"})
    opp = None
    if body.opportunity_id:
        opp = db.get(Opportunity, body.opportunity_id)
        if not opp:
            raise HTTPException(404, "Opportunity not found")
        existing = db.scalar(select(Application).where(Application.opportunity_id == opp.id))
        if existing:
            raise HTTPException(409, f"This opportunity is already tracked (application {existing.id}).")
        a = Application(
            opportunity_id=opp.id, company_id=opp.company_id, company_name=opp.company_name, job_title=opp.title,
            opportunity_type=opp.opportunity_type, location=opp.location, listing_url=opp.listing_url, apply_url=opp.apply_url,
            date_discovered=opp.first_seen_at.date(), date_saved=date.today(),
        )
        for k, v in data.items():
            if v is not None:
                setattr(a, k, v)
    else:
        if not body.company_name or not body.job_title:
            raise HTTPException(422, "company_name and job_title are required for a manual application.")
        a = Application(**{k: v for k, v in data.items() if v is not None})
        a.opportunity_type = a.opportunity_type or "full_time"
        a.date_discovered = a.date_discovered or date.today()
        company = find_company_by_name(db, body.company_name)
        if company:
            a.company_id = company.id
    db.add(a)
    db.flush()
    _set_status(db, a, body.status)
    if opp is not None:
        take_snapshot(db, opp, "tracked", application_id=a.id)
        if opp.saved is None:
            db.add(SavedOpportunity(opportunity_id=opp.id))
            take_snapshot(db, opp, "saved")
    db.commit()
    db.refresh(a)
    return _detail(db, a)


@router.get("/applications/calendar", response_model=list[CalendarItem], summary="Interviews, assessments, follow-ups and deadlines")
def calendar(start: date, end: date, db: Session = Depends(get_session)):
    if end < start or (end - start).days > 400:
        raise HTTPException(422, "Invalid date range")
    s, e = datetime.combine(start, datetime.min.time()), datetime.combine(end, datetime.max.time())
    items: list[CalendarItem] = []
    for ev in db.scalars(select(ApplicationEvent).where(ApplicationEvent.scheduled_at.between(s, e))).all():
        a = ev.application
        items.append(CalendarItem(date=ev.scheduled_at, kind=ev.kind, title=ev.title or f"{ev.kind.title()}: {a.job_title}",
                                  application_id=a.id, company_name=a.company_name, completed=ev.completed, event_id=ev.id))
    for a in db.scalars(select(Application).where(Application.follow_up_date.between(start, end))).all():
        items.append(CalendarItem(date=datetime.combine(a.follow_up_date, datetime.min.time()), kind="follow_up",
                                  title=f"Follow up: {a.job_title}", application_id=a.id, company_name=a.company_name))
    for a in db.scalars(select(Application).where(Application.date_applied.between(start, end))).all():
        items.append(CalendarItem(date=datetime.combine(a.date_applied, datetime.min.time()), kind="applied",
                                  title=f"Applied: {a.job_title}", application_id=a.id, company_name=a.company_name))
    tracked = select(Application.opportunity_id).where(Application.opportunity_id.is_not(None))
    saved = select(SavedOpportunity.opportunity_id)
    for o in db.scalars(select(Opportunity).where(Opportunity.deadline.between(s, e),
                                                  or_(Opportunity.id.in_(tracked), Opportunity.id.in_(saved)))).all():
        items.append(CalendarItem(date=o.deadline, kind="deadline", title=f"Deadline: {o.title}", opportunity_id=o.id,
                                  company_name=o.company_name))
    return sorted(items, key=lambda i: i.date)


@router.get("/applications/history", summary="Timeline of status changes across all applications")
def history_feed(limit: int = Query(100, ge=1, le=500), db: Session = Depends(get_session)):
    rows = db.execute(
        select(ApplicationStatusHistory, Application.job_title, Application.company_name)
        .join(Application, Application.id == ApplicationStatusHistory.application_id)
        .order_by(ApplicationStatusHistory.changed_at.desc()).limit(limit)
    ).all()
    return [{**HistoryOut.model_validate(h).model_dump(), "application_id": h.application_id, "job_title": t, "company_name": c}
            for h, t, c in rows]


@router.get("/applications/{app_id}", response_model=ApplicationDetail)
def get_application(app_id: int, db: Session = Depends(get_session)):
    return _detail(db, _get(db, app_id))


@router.patch("/applications/{app_id}", response_model=ApplicationDetail)
def update_application(app_id: int, body: ApplicationUpdate, db: Session = Depends(get_session)):
    a = _get(db, app_id)
    data = body.model_dump(exclude_unset=True)
    _check_docs(db, data.get("resume_id"), data.get("cover_letter_id"))
    for k in ("company_name", "job_title", "opportunity_type"):
        if k in data and not data[k]:
            data.pop(k)
    if "callback_received" in data and data["callback_received"] is None:
        data.pop("callback_received")
    for k, v in data.items():
        setattr(a, k, v)
    db.commit()
    db.refresh(a)
    return _detail(db, a)


@router.post("/applications/{app_id}/status", response_model=ApplicationDetail, summary="Change status (recorded in history)")
def change_status(app_id: int, body: StatusChange, db: Session = Depends(get_session)):
    a = _get(db, app_id)
    _set_status(db, a, body.status, body.note)
    db.commit()
    db.refresh(a)
    return _detail(db, a)


@router.delete("/applications/{app_id}", status_code=204)
def delete_application(app_id: int, db: Session = Depends(get_session)):
    a = _get(db, app_id)
    db.delete(a)
    db.commit()


@router.post("/applications/{app_id}/events", response_model=ApplicationDetail, status_code=201,
             summary="Add an interview / assessment")
def add_event(app_id: int, body: EventIn, db: Session = Depends(get_session)):
    a = _get(db, app_id)
    db.add(ApplicationEvent(application_id=a.id, **body.model_dump()))
    if body.kind == "interview" and not body.completed and a.status in ("discovered", "saved", "shortlisted", "prepared", "applied", "assessment", "no_response"):
        _set_status(db, a, "interview_scheduled", "Interview added")
    elif body.kind == "assessment" and a.status in ("discovered", "saved", "shortlisted", "prepared", "applied", "no_response"):
        _set_status(db, a, "assessment", "Assessment added")
    db.commit()
    db.refresh(a)
    return _detail(db, a)


@router.patch("/applications/events/{event_id}", response_model=EventOut)
def update_event(event_id: int, body: EventUpdate, db: Session = Depends(get_session)):
    ev = db.get(ApplicationEvent, event_id)
    if not ev:
        raise HTTPException(404, "Event not found")
    for k, v in body.model_dump(exclude_unset=True).items():
        if v is not None or k in ("title", "notes"):
            setattr(ev, k, v)
    db.commit()
    return ev


@router.delete("/applications/events/{event_id}", status_code=204)
def delete_event(event_id: int, db: Session = Depends(get_session)):
    ev = db.get(ApplicationEvent, event_id)
    if not ev:
        raise HTTPException(404, "Event not found")
    db.delete(ev)
    db.commit()
