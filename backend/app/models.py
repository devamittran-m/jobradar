"""SQLAlchemy ORM models for Job Radar.

Design notes
------------
* ``companies`` is a persistent directory: a company stays even with zero vacancies.
* ``opportunities`` holds one row per *unique* vacancy (deduplicated by ``dedupe_key``);
  ``opportunity_sources`` records every source/ID that pointed at it.
* Saving / tracking an opportunity stores an ``opportunity_snapshots`` row so the job
  description survives even if the original listing disappears.
"""
from __future__ import annotations

from datetime import date, datetime, timezone

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)


# --------------------------------------------------------------------------------------
# Companies
# --------------------------------------------------------------------------------------
class Company(TimestampMixin, Base):
    __tablename__ = "companies"
    __table_args__ = (
        UniqueConstraint("ats_platform", "ats_token", name="uq_company_ats"),
        Index("ix_companies_name", "name"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    slug: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    website: Mapped[str | None] = mapped_column(String(500))
    careers_url: Mapped[str | None] = mapped_column(String(500))
    linkedin_url: Mapped[str | None] = mapped_column(String(500))
    logo_url: Mapped[str | None] = mapped_column(String(500))
    industry: Mapped[str | None] = mapped_column(String(120))
    domain: Mapped[str | None] = mapped_column(String(255))
    headquarters: Mapped[str | None] = mapped_column(String(255))
    locations: Mapped[list | None] = mapped_column(JSON, default=list)
    description: Mapped[str | None] = mapped_column(Text)
    # Recruitment platform (greenhouse / lever / ashby / workable / smartrecruiters / recruitee)
    ats_platform: Mapped[str | None] = mapped_column(String(40))
    ats_token: Mapped[str | None] = mapped_column(String(255))
    discovered_via: Mapped[str | None] = mapped_column(String(80))
    is_tracked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    india_presence: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    last_checked_at: Mapped[datetime | None] = mapped_column(DateTime)
    active_vacancies: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)

    opportunities: Mapped[list[Opportunity]] = relationship(back_populates="company")
    checks: Mapped[list[CompanyCheck]] = relationship(back_populates="company", cascade="all, delete-orphan")


class CompanyCheck(Base):
    __tablename__ = "company_checks"

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"), index=True)
    checked_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False)  # success | failed | no_board
    jobs_found: Mapped[int] = mapped_column(Integer, default=0)
    new_jobs: Mapped[int] = mapped_column(Integer, default=0)
    removed_jobs: Mapped[int] = mapped_column(Integer, default=0)
    changed_jobs: Mapped[int] = mapped_column(Integer, default=0)
    error: Mapped[str | None] = mapped_column(Text)

    company: Mapped[Company] = relationship(back_populates="checks")


# --------------------------------------------------------------------------------------
# Opportunities
# --------------------------------------------------------------------------------------
class Opportunity(TimestampMixin, Base):
    __tablename__ = "opportunities"
    __table_args__ = (
        Index("ix_opp_status_type", "status", "opportunity_type"),
        Index("ix_opp_posted", "posted_at"),
        Index("ix_opp_norm_title", "normalized_title"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int | None] = mapped_column(ForeignKey("companies.id", ondelete="SET NULL"), index=True)
    company_name: Mapped[str] = mapped_column(String(255), nullable=False)
    title: Mapped[str] = mapped_column(String(500), nullable=False)
    normalized_title: Mapped[str] = mapped_column(String(500), nullable=False)
    dedupe_key: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)

    location: Mapped[str | None] = mapped_column(String(500))
    region: Mapped[str | None] = mapped_column(String(20))  # india | international | unknown
    is_remote: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    workplace_type: Mapped[str | None] = mapped_column(String(20))  # remote | hybrid | onsite
    department: Mapped[str | None] = mapped_column(String(255))
    industry: Mapped[str | None] = mapped_column(String(120))

    opportunity_type: Mapped[str] = mapped_column(String(30), default="full_time", nullable=False)
    employment_type: Mapped[str | None] = mapped_column(String(80))  # as stated by the source
    experience_level: Mapped[str] = mapped_column(String(20), default="not_specified", nullable=False)
    experience_text: Mapped[str | None] = mapped_column(String(255))

    salary_text: Mapped[str | None] = mapped_column(String(255))
    salary_min: Mapped[float | None] = mapped_column(Float)
    salary_max: Mapped[float | None] = mapped_column(Float)
    salary_currency: Mapped[str | None] = mapped_column(String(10))
    salary_period: Mapped[str | None] = mapped_column(String(20))
    pay_status: Mapped[str] = mapped_column(String(20), default="not_disclosed", nullable=False)  # paid|unpaid|not_disclosed

    posted_at: Mapped[datetime | None] = mapped_column(DateTime)
    deadline: Mapped[datetime | None] = mapped_column(DateTime)

    description_html: Mapped[str | None] = mapped_column(Text)
    description_text: Mapped[str | None] = mapped_column(Text)
    responsibilities: Mapped[list | None] = mapped_column(JSON)
    qualifications: Mapped[list | None] = mapped_column(JSON)
    preferred_skills: Mapped[list | None] = mapped_column(JSON)
    tags: Mapped[list | None] = mapped_column(JSON)

    source: Mapped[str] = mapped_column(String(40), nullable=False)
    external_id: Mapped[str | None] = mapped_column(String(255))
    listing_url: Mapped[str | None] = mapped_column(String(1000))
    apply_url: Mapped[str | None] = mapped_column(String(1000))
    careers_url: Mapped[str | None] = mapped_column(String(1000))
    logo_url: Mapped[str | None] = mapped_column(String(1000))

    status: Mapped[str] = mapped_column(String(20), default="active", nullable=False)  # active | removed | expired
    listing_url_ok: Mapped[bool | None] = mapped_column(Boolean)
    apply_url_ok: Mapped[bool | None] = mapped_column(Boolean)
    content_hash: Mapped[str | None] = mapped_column(String(64))
    details_fetched: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    first_seen_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    last_verified_at: Mapped[datetime | None] = mapped_column(DateTime)
    removed_at: Mapped[datetime | None] = mapped_column(DateTime)

    is_shortlisted: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)

    company: Mapped[Company | None] = relationship(back_populates="opportunities")
    sources: Mapped[list[OpportunitySource]] = relationship(back_populates="opportunity", cascade="all, delete-orphan")
    saved: Mapped[SavedOpportunity | None] = relationship(back_populates="opportunity", uselist=False)


class OpportunitySource(Base):
    __tablename__ = "opportunity_sources"
    __table_args__ = (UniqueConstraint("source", "external_id", name="uq_oppsource_ext"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    opportunity_id: Mapped[int] = mapped_column(ForeignKey("opportunities.id", ondelete="CASCADE"), index=True)
    source: Mapped[str] = mapped_column(String(40), nullable=False)
    external_id: Mapped[str] = mapped_column(String(255), nullable=False)
    listing_url: Mapped[str | None] = mapped_column(String(1000))
    apply_url: Mapped[str | None] = mapped_column(String(1000))
    first_seen_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    opportunity: Mapped[Opportunity] = relationship(back_populates="sources")


class OpportunitySnapshot(Base):
    __tablename__ = "opportunity_snapshots"

    id: Mapped[int] = mapped_column(primary_key=True)
    opportunity_id: Mapped[int | None] = mapped_column(ForeignKey("opportunities.id", ondelete="SET NULL"), index=True)
    application_id: Mapped[int | None] = mapped_column(ForeignKey("applications.id", ondelete="CASCADE"), index=True)
    reason: Mapped[str] = mapped_column(String(40), nullable=False)  # saved | tracked | changed
    data: Mapped[dict] = mapped_column(JSON, nullable=False)
    captured_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class SavedOpportunity(Base):
    __tablename__ = "saved_opportunities"

    id: Mapped[int] = mapped_column(primary_key=True)
    opportunity_id: Mapped[int] = mapped_column(
        ForeignKey("opportunities.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    saved_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)

    opportunity: Mapped[Opportunity] = relationship(back_populates="saved")


# --------------------------------------------------------------------------------------
# Resume library
# --------------------------------------------------------------------------------------
class DocumentMixin(TimestampMixin):
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    storage_backend: Mapped[str] = mapped_column(String(20), nullable=False)  # local | supabase
    storage_path: Mapped[str] = mapped_column(String(500), nullable=False, unique=True)
    content_type: Mapped[str] = mapped_column(String(120), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)


class Resume(DocumentMixin, Base):
    __tablename__ = "resumes"


class CoverLetter(DocumentMixin, Base):
    __tablename__ = "cover_letters"


# --------------------------------------------------------------------------------------
# Applications
# --------------------------------------------------------------------------------------
APPLICATION_STATUSES = [
    "discovered",
    "saved",
    "shortlisted",
    "prepared",
    "applied",
    "assessment",
    "interview_scheduled",
    "interview_completed",
    "offer",
    "rejected",
    "withdrawn",
    "no_response",
]


class Application(TimestampMixin, Base):
    __tablename__ = "applications"
    __table_args__ = (Index("ix_app_status", "status"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    opportunity_id: Mapped[int | None] = mapped_column(ForeignKey("opportunities.id", ondelete="SET NULL"), index=True)
    company_id: Mapped[int | None] = mapped_column(ForeignKey("companies.id", ondelete="SET NULL"), index=True)
    company_name: Mapped[str] = mapped_column(String(255), nullable=False)
    job_title: Mapped[str] = mapped_column(String(500), nullable=False)
    opportunity_type: Mapped[str] = mapped_column(String(30), default="full_time", nullable=False)
    location: Mapped[str | None] = mapped_column(String(500))
    listing_url: Mapped[str | None] = mapped_column(String(1000))
    apply_url: Mapped[str | None] = mapped_column(String(1000))

    status: Mapped[str] = mapped_column(String(30), default="saved", nullable=False)
    date_discovered: Mapped[date | None] = mapped_column(Date)
    date_saved: Mapped[date | None] = mapped_column(Date)
    date_applied: Mapped[date | None] = mapped_column(Date)
    follow_up_date: Mapped[date | None] = mapped_column(Date)

    resume_id: Mapped[int | None] = mapped_column(ForeignKey("resumes.id", ondelete="SET NULL"))
    cover_letter_id: Mapped[int | None] = mapped_column(ForeignKey("cover_letters.id", ondelete="SET NULL"))

    recruiter_name: Mapped[str | None] = mapped_column(String(255))
    recruiter_email: Mapped[str | None] = mapped_column(String(255))
    recruiter_contact: Mapped[str | None] = mapped_column(String(500))
    callback_received: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    rejection_reason: Mapped[str | None] = mapped_column(Text)
    offer_details: Mapped[str | None] = mapped_column(Text)
    notes: Mapped[str | None] = mapped_column(Text)

    opportunity: Mapped[Opportunity | None] = relationship()
    company: Mapped[Company | None] = relationship()
    resume: Mapped[Resume | None] = relationship()
    cover_letter: Mapped[CoverLetter | None] = relationship()
    history: Mapped[list[ApplicationStatusHistory]] = relationship(
        back_populates="application", cascade="all, delete-orphan", order_by="ApplicationStatusHistory.changed_at"
    )
    events: Mapped[list[ApplicationEvent]] = relationship(
        back_populates="application", cascade="all, delete-orphan", order_by="ApplicationEvent.scheduled_at"
    )


class ApplicationStatusHistory(Base):
    __tablename__ = "application_status_history"

    id: Mapped[int] = mapped_column(primary_key=True)
    application_id: Mapped[int] = mapped_column(ForeignKey("applications.id", ondelete="CASCADE"), index=True)
    from_status: Mapped[str | None] = mapped_column(String(30))
    to_status: Mapped[str] = mapped_column(String(30), nullable=False)
    note: Mapped[str | None] = mapped_column(Text)
    changed_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    application: Mapped[Application] = relationship(back_populates="history")


class ApplicationEvent(Base):
    """Interviews, assessments and other dated events for an application."""

    __tablename__ = "application_events"

    id: Mapped[int] = mapped_column(primary_key=True)
    application_id: Mapped[int] = mapped_column(ForeignKey("applications.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)  # interview | assessment | other
    title: Mapped[str | None] = mapped_column(String(255))
    scheduled_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, index=True)
    completed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    application: Mapped[Application] = relationship(back_populates="events")


# --------------------------------------------------------------------------------------
# Searches
# --------------------------------------------------------------------------------------
class SavedSearch(TimestampMixin, Base):
    __tablename__ = "saved_searches"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    query: Mapped[str] = mapped_column(String(255), nullable=False)
    filters: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    sources: Mapped[list | None] = mapped_column(JSON)
    auto_refresh: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    notify: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    last_run_at: Mapped[datetime | None] = mapped_column(DateTime)
    last_result_count: Mapped[int | None] = mapped_column(Integer)


class SearchRun(Base):
    """One execution of a search (= search history entry)."""

    __tablename__ = "search_history"

    id: Mapped[int] = mapped_column(primary_key=True)
    saved_search_id: Mapped[int | None] = mapped_column(ForeignKey("saved_searches.id", ondelete="SET NULL"), index=True)
    query: Mapped[str] = mapped_column(String(255), nullable=False)
    expanded_keywords: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    filters: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    sources: Mapped[list | None] = mapped_column(JSON)
    trigger: Mapped[str] = mapped_column(String(20), default="manual", nullable=False)  # manual | scheduled
    status: Mapped[str] = mapped_column(String(20), default="pending", nullable=False)  # pending|running|completed|partial|failed
    started_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False, index=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime)
    raw_results: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    unique_results: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    duplicates_removed: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    new_results: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    companies_discovered: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    error: Mapped[str | None] = mapped_column(Text)

    source_runs: Mapped[list[SearchSourceRun]] = relationship(
        back_populates="search", cascade="all, delete-orphan", order_by="SearchSourceRun.id"
    )


class SearchSourceRun(Base):
    __tablename__ = "search_source_runs"

    id: Mapped[int] = mapped_column(primary_key=True)
    search_id: Mapped[int] = mapped_column(ForeignKey("search_history.id", ondelete="CASCADE"), index=True)
    source: Mapped[str] = mapped_column(String(40), nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="pending", nullable=False)
    # pending | running | success | no_results | failed | partial | not_configured | unavailable
    result_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    boards_checked: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    boards_failed: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    message: Mapped[str | None] = mapped_column(Text)
    started_at: Mapped[datetime | None] = mapped_column(DateTime)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime)

    search: Mapped[SearchRun] = relationship(back_populates="source_runs")


class SearchResult(Base):
    __tablename__ = "search_results"
    __table_args__ = (UniqueConstraint("search_id", "opportunity_id", name="uq_search_result"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    search_id: Mapped[int] = mapped_column(ForeignKey("search_history.id", ondelete="CASCADE"), index=True)
    opportunity_id: Mapped[int] = mapped_column(ForeignKey("opportunities.id", ondelete="CASCADE"), index=True)
    score: Mapped[float] = mapped_column(Float, default=0, nullable=False)
    matched_keyword: Mapped[str | None] = mapped_column(String(255))
    is_new: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    opportunity: Mapped[Opportunity] = relationship()


# --------------------------------------------------------------------------------------
# Notifications & settings
# --------------------------------------------------------------------------------------
class Notification(Base):
    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(40), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    body: Mapped[str | None] = mapped_column(Text)
    link: Mapped[str | None] = mapped_column(String(500))
    is_read: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    emailed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False, index=True)


class UserSetting(Base):
    __tablename__ = "user_settings"

    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    value: Mapped[dict | list | str | int | bool | None] = mapped_column(JSON)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)
