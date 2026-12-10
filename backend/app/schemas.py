"""Pydantic request/response schemas."""
from __future__ import annotations

from datetime import date, datetime
from typing import Any, Generic, Literal, TypeVar

from pydantic import BaseModel, ConfigDict, EmailStr, Field, HttpUrl, field_validator

from app.models import APPLICATION_STATUSES
from app.services.classify import OPPORTUNITY_TYPES

T = TypeVar("T")

OpportunityType = Literal["full_time", "part_time", "internship", "live_project", "apprenticeship", "graduate_programme", "research", "contract"]
ApplicationStatus = Literal[
    "discovered", "saved", "shortlisted", "prepared", "applied", "assessment", "interview_scheduled",
    "interview_completed", "offer", "rejected", "withdrawn", "no_response",
]
assert set(OpportunityType.__args__) == set(OPPORTUNITY_TYPES)  # type: ignore[attr-defined]
assert set(ApplicationStatus.__args__) == set(APPLICATION_STATUSES)  # type: ignore[attr-defined]


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


def _url_or_none(v: Any) -> Any:
    if v in ("", None):
        return None
    s = str(v).strip()
    if not s.startswith(("http://", "https://")):
        s = "https://" + s
    HttpUrl(s)  # validates
    return s


# ---------------------------------------------------------------- companies
class CompanyBrief(ORM):
    id: int
    name: str
    slug: str
    logo_url: str | None = None
    industry: str | None = None
    careers_url: str | None = None
    website: str | None = None
    ats_platform: str | None = None
    active_vacancies: int = 0
    last_checked_at: datetime | None = None
    is_tracked: bool = False
    india_presence: bool = False


class CompanyOut(CompanyBrief):
    linkedin_url: str | None = None
    domain: str | None = None
    headquarters: str | None = None
    locations: list[str] | None = None
    description: str | None = None
    ats_token: str | None = None
    discovered_via: str | None = None
    notes: str | None = None
    created_at: datetime
    saved_count: int = 0
    application_count: int = 0


class CompanyCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    website: str | None = None
    careers_url: str | None = None
    linkedin_url: str | None = None
    industry: str | None = Field(default=None, max_length=120)
    headquarters: str | None = Field(default=None, max_length=255)
    description: str | None = None
    notes: str | None = None
    is_tracked: bool = True
    auto_detect_board: bool = True

    _v = field_validator("website", "careers_url", "linkedin_url", mode="before")(_url_or_none)


class CompanyUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    website: str | None = None
    careers_url: str | None = None
    linkedin_url: str | None = None
    industry: str | None = None
    domain: str | None = None
    headquarters: str | None = None
    locations: list[str] | None = None
    description: str | None = None
    notes: str | None = None
    is_tracked: bool | None = None
    india_presence: bool | None = None

    _v = field_validator("website", "careers_url", "linkedin_url", mode="before")(_url_or_none)


class CompanyCheckOut(ORM):
    id: int
    checked_at: datetime
    status: str
    jobs_found: int
    new_jobs: int
    removed_jobs: int
    changed_jobs: int
    error: str | None = None


class ProbeRequest(BaseModel):
    name: str = Field(min_length=1, max_length=255)


# ---------------------------------------------------------------- opportunities
class OpportunityCard(ORM):
    id: int
    title: str
    company_id: int | None = None
    company_name: str
    logo_url: str | None = None
    location: str | None = None
    region: str | None = None
    is_remote: bool = False
    workplace_type: str | None = None
    opportunity_type: str
    employment_type: str | None = None
    experience_level: str
    salary_text: str | None = None
    salary_min: float | None = None
    salary_max: float | None = None
    salary_currency: str | None = None
    salary_period: str | None = None
    pay_status: str
    posted_at: datetime | None = None
    deadline: datetime | None = None
    source: str
    listing_url: str | None = None
    apply_url: str | None = None
    status: str
    industry: str | None = None
    department: str | None = None
    is_shortlisted: bool = False
    is_saved: bool = False
    application_id: int | None = None
    last_verified_at: datetime | None = None
    first_seen_at: datetime
    score: float | None = None
    is_new: bool | None = None


class OpportunitySourceOut(ORM):
    source: str
    external_id: str
    listing_url: str | None = None
    apply_url: str | None = None
    first_seen_at: datetime
    last_seen_at: datetime


class SnapshotOut(ORM):
    id: int
    reason: str
    captured_at: datetime
    data: dict


class OpportunityDetail(OpportunityCard):
    description_html: str | None = None
    description_text: str | None = None
    responsibilities: list[str] | None = None
    qualifications: list[str] | None = None
    preferred_skills: list[str] | None = None
    tags: list[str] | None = None
    experience_text: str | None = None
    careers_url: str | None = None
    listing_url_ok: bool | None = None
    apply_url_ok: bool | None = None
    details_fetched: bool = False
    removed_at: datetime | None = None
    notes: str | None = None
    saved_at: datetime | None = None
    sources: list[OpportunitySourceOut] = []
    company: CompanyBrief | None = None
    snapshots: list[SnapshotOut] = []


class OpportunityUpdate(BaseModel):
    notes: str | None = None
    is_shortlisted: bool | None = None


class SaveRequest(BaseModel):
    notes: str | None = None
    shortlist: bool = False


# ---------------------------------------------------------------- search
class SearchFilters(BaseModel):
    model_config = ConfigDict(extra="ignore")
    location: str | None = None
    region: Literal["india", "international", "remote"] | None = None
    experience: list[Literal["fresher", "entry", "experienced", "not_specified"]] | None = None
    types: list[OpportunityType] | None = None
    company: str | None = None
    industry: str | None = None
    posted_within_days: int | None = Field(default=None, ge=1, le=365)
    deadline_before: date | None = None
    pay: Literal["paid", "unpaid", "disclosed"] | None = None
    sources: list[str] | None = None


class SearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=200)
    filters: SearchFilters = SearchFilters()
    sources: list[str] | None = None
    saved_search_id: int | None = None


class SourceRunOut(ORM):
    source: str
    status: str
    result_count: int
    boards_checked: int
    boards_failed: int
    message: str | None = None
    started_at: datetime | None = None
    finished_at: datetime | None = None
    name: str | None = None
    kind: str | None = None


class SearchRunOut(ORM):
    id: int
    query: str
    expanded_keywords: list[str]
    filters: dict
    sources: list[str] | None = None
    trigger: str
    status: str
    started_at: datetime
    finished_at: datetime | None = None
    raw_results: int
    unique_results: int
    duplicates_removed: int
    new_results: int
    companies_discovered: int
    saved_search_id: int | None = None
    error: str | None = None
    source_runs: list[SourceRunOut] = []


class SavedSearchIn(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    query: str = Field(min_length=1, max_length=200)
    filters: SearchFilters = SearchFilters()
    sources: list[str] | None = None
    auto_refresh: bool = True
    notify: bool = True


class SavedSearchUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    query: str | None = Field(default=None, min_length=1, max_length=200)
    filters: SearchFilters | None = None
    sources: list[str] | None = None
    auto_refresh: bool | None = None
    notify: bool | None = None


class SavedSearchOut(ORM):
    id: int
    name: str
    query: str
    filters: dict
    sources: list[str] | None = None
    auto_refresh: bool
    notify: bool
    last_run_at: datetime | None = None
    last_result_count: int | None = None
    created_at: datetime
    last_search_id: int | None = None


# ---------------------------------------------------------------- documents
class DocumentOut(ORM):
    id: int
    name: str
    notes: str | None = None
    original_filename: str
    content_type: str
    size_bytes: int
    storage_backend: str
    created_at: datetime
    application_count: int = 0


class DocumentUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    notes: str | None = None


# ---------------------------------------------------------------- applications
class EventIn(BaseModel):
    kind: Literal["interview", "assessment", "other"]
    title: str | None = Field(default=None, max_length=255)
    scheduled_at: datetime
    notes: str | None = None
    completed: bool = False


class EventUpdate(BaseModel):
    kind: Literal["interview", "assessment", "other"] | None = None
    title: str | None = None
    scheduled_at: datetime | None = None
    notes: str | None = None
    completed: bool | None = None


class EventOut(ORM):
    id: int
    application_id: int
    kind: str
    title: str | None = None
    scheduled_at: datetime
    completed: bool
    notes: str | None = None


class HistoryOut(ORM):
    id: int
    from_status: str | None = None
    to_status: str
    note: str | None = None
    changed_at: datetime


class ApplicationBase(BaseModel):
    company_name: str | None = Field(default=None, max_length=255)
    job_title: str | None = Field(default=None, max_length=500)
    opportunity_type: OpportunityType | None = None
    location: str | None = None
    listing_url: str | None = None
    apply_url: str | None = None
    date_discovered: date | None = None
    date_saved: date | None = None
    date_applied: date | None = None
    follow_up_date: date | None = None
    resume_id: int | None = None
    cover_letter_id: int | None = None
    recruiter_name: str | None = None
    recruiter_email: EmailStr | None = None
    recruiter_contact: str | None = None
    callback_received: bool | None = None
    rejection_reason: str | None = None
    offer_details: str | None = None
    notes: str | None = None

    _v = field_validator("listing_url", "apply_url", mode="before")(_url_or_none)

    @field_validator("recruiter_email", mode="before")
    @classmethod
    def _empty_email(cls, v):
        return None if v == "" else v


class ApplicationCreate(ApplicationBase):
    opportunity_id: int | None = None
    status: ApplicationStatus = "saved"


class ApplicationUpdate(ApplicationBase):
    pass


class StatusChange(BaseModel):
    status: ApplicationStatus
    note: str | None = None


class ApplicationOut(ORM):
    id: int
    opportunity_id: int | None = None
    company_id: int | None = None
    company_name: str
    job_title: str
    opportunity_type: str
    location: str | None = None
    listing_url: str | None = None
    apply_url: str | None = None
    status: str
    date_discovered: date | None = None
    date_saved: date | None = None
    date_applied: date | None = None
    follow_up_date: date | None = None
    resume_id: int | None = None
    cover_letter_id: int | None = None
    resume_name: str | None = None
    cover_letter_name: str | None = None
    recruiter_name: str | None = None
    recruiter_email: str | None = None
    recruiter_contact: str | None = None
    callback_received: bool
    rejection_reason: str | None = None
    offer_details: str | None = None
    notes: str | None = None
    created_at: datetime
    updated_at: datetime
    next_event: EventOut | None = None


class ApplicationDetail(ApplicationOut):
    history: list[HistoryOut] = []
    events: list[EventOut] = []
    snapshot: SnapshotOut | None = None
    company_logo_url: str | None = None


class CalendarItem(BaseModel):
    date: datetime
    kind: Literal["interview", "assessment", "other", "follow_up", "applied", "deadline"]
    title: str
    application_id: int | None = None
    opportunity_id: int | None = None
    company_name: str | None = None
    completed: bool = False
    event_id: int | None = None


# ---------------------------------------------------------------- notifications / settings
class NotificationOut(ORM):
    id: int
    kind: str
    title: str
    body: str | None = None
    link: str | None = None
    is_read: bool
    created_at: datetime


class UserSettingsIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    default_region: Literal["india", "international", "remote"] | None = None
    default_location: str | None = None
    default_sources: list[str] | None = None
    notify_new_opportunities: bool | None = None
    email_notifications: bool | None = None
    display_name: str | None = Field(default=None, max_length=80)
