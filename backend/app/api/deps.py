"""Shared API dependencies: DB session and optional access-token authentication."""
from __future__ import annotations

import hmac

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db


def _token_ok(provided: str | None, expected: str | None) -> bool:
    return bool(provided and expected and hmac.compare_digest(provided.encode(), expected.encode()))


def require_auth(authorization: str | None = Header(default=None), x_access_token: str | None = Header(default=None)) -> None:
    """If APP_ACCESS_TOKEN is configured, require it as a Bearer token (or X-Access-Token header)."""
    expected = get_settings().app_access_token
    if not expected:
        return
    provided = None
    if authorization and authorization.lower().startswith("bearer "):
        provided = authorization[7:].strip()
    provided = provided or x_access_token
    if not _token_ok(provided, expected):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "A valid access token is required.", headers={"WWW-Authenticate": "Bearer"})


DB = Depends(get_db)


def get_session(db: Session = DB) -> Session:
    return db
