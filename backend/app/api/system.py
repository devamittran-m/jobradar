"""Health, settings, notifications and scheduled monitoring endpoints."""
from __future__ import annotations

import hmac

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from sqlalchemy import select, text, update
from sqlalchemy.orm import Session

from app.api.deps import get_session
from app.config import get_settings
from app.db import get_db
from app.models import Notification, UserSetting
from app.schemas import NotificationOut, UserSettingsIn
from app.services import storage
from app.services.monitoring import run_monitoring_sync
from app.sources.registry import all_source_info

public_router = APIRouter(tags=["system"])
router = APIRouter(tags=["system"])


@public_router.get("/health", summary="Liveness/readiness check (also checks the database)")
def health(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
        db_ok = True
    except Exception:  # noqa: BLE001
        db_ok = False
    s = get_settings()
    return {"status": "ok" if db_ok else "degraded", "database": "ok" if db_ok else "error",
            "database_engine": "sqlite" if s.is_sqlite else "postgresql", "auth_required": bool(s.app_access_token)}


@public_router.get("/auth/check", summary="Check whether a token is valid (used by the login screen)")
def auth_check(authorization: str | None = Header(default=None)):
    expected = get_settings().app_access_token
    if not expected:
        return {"auth_required": False, "valid": True}
    token = authorization[7:].strip() if authorization and authorization.lower().startswith("bearer ") else ""
    return {"auth_required": True, "valid": bool(token) and hmac.compare_digest(token.encode(), expected.encode())}


# ------------------------------------------------------------------ settings
DEFAULT_USER_SETTINGS = {"default_region": None, "default_location": None, "default_sources": None,
                         "notify_new_opportunities": True, "email_notifications": False, "display_name": None}


def _user_settings(db: Session) -> dict:
    stored = {s.key: s.value for s in db.scalars(select(UserSetting)).all()}
    return {**DEFAULT_USER_SETTINGS, **{k: v for k, v in stored.items() if k in DEFAULT_USER_SETTINGS}}


@router.get("/settings", summary="User preferences and (non-secret) integration status")
def get_app_settings(db: Session = Depends(get_session)):
    s = get_settings()
    return {
        "preferences": _user_settings(db),
        "integrations": {
            "database": "SQLite (local file)" if s.is_sqlite else "PostgreSQL",
            "file_storage": "Supabase Storage" if s.supabase_storage_enabled else "Local disk",
            "email_notifications": s.email_enabled,
            "web_search": {"brave": bool(s.brave_search_api_key), "tavily": bool(s.tavily_api_key)},
            "access_token_enabled": bool(s.app_access_token),
            "scheduled_monitoring_secret": bool(s.cron_secret),
            "max_upload_mb": s.max_upload_mb,
        },
        "sources": all_source_info(s),
    }


@router.put("/settings", summary="Update user preferences")
def put_app_settings(body: UserSettingsIn, db: Session = Depends(get_session)):
    for key, value in body.model_dump(exclude_unset=True).items():
        row = db.get(UserSetting, key)
        if row:
            row.value = value
        else:
            db.add(UserSetting(key=key, value=value))
    db.commit()
    return {"preferences": _user_settings(db)}


# ------------------------------------------------------------------ notifications
@router.get("/notifications", response_model=list[NotificationOut])
def list_notifications(unread: bool = False, limit: int = Query(50, ge=1, le=200), db: Session = Depends(get_session)):
    q = select(Notification)
    if unread:
        q = q.where(Notification.is_read.is_(False))
    return db.scalars(q.order_by(Notification.created_at.desc()).limit(limit)).all()


@router.post("/notifications/{nid}/read", response_model=NotificationOut)
def read_notification(nid: int, db: Session = Depends(get_session)):
    n = db.get(Notification, nid)
    if not n:
        raise HTTPException(404, "Notification not found")
    n.is_read = True
    db.commit()
    return n


@router.post("/notifications/read-all", status_code=204)
def read_all(db: Session = Depends(get_session)):
    db.execute(update(Notification).values(is_read=True))
    db.commit()


# ------------------------------------------------------------------ monitoring
@public_router.post("/monitoring/run", summary="Run scheduled monitoring (saved searches + tracked companies)")
def monitoring_run(x_cron_secret: str | None = Header(default=None), authorization: str | None = Header(default=None),
                   max_companies: int = Query(60, ge=0, le=500)):
    s = get_settings()
    token = authorization[7:].strip() if authorization and authorization.lower().startswith("bearer ") else None
    allowed = False
    if s.cron_secret and x_cron_secret and hmac.compare_digest(x_cron_secret.encode(), s.cron_secret.encode()):
        allowed = True
    if s.app_access_token and token and hmac.compare_digest(token.encode(), s.app_access_token.encode()):
        allowed = True
    if not s.cron_secret and not s.app_access_token and s.is_sqlite:
        allowed = True  # local SQLite development without any secrets configured
    if not allowed:
        raise HTTPException(401, "Valid X-Cron-Secret header (or access token) required. Set CRON_SECRET on the server.")
    return run_monitoring_sync(max_companies)


@router.get("/storage/status")
def storage_status():
    return {"backend": storage.backend_name()}
