"""Job Radar API — FastAPI application entry point.

Run locally:  uvicorn app.main:app --reload --port 8000
API docs:     http://localhost:8000/docs
"""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError, OperationalError

from app.api import applications, companies, dashboard, documents, opportunities, search, system
from app.api.deps import require_auth
from app.config import BACKEND_DIR, get_settings
from app.db import SessionLocal, engine

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("jobradar")


def run_migrations() -> None:
    from alembic import command
    from alembic.config import Config

    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    cfg.attributes["skip_logging"] = True
    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, "head")


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    if settings.is_sqlite:
        Path(settings.database_url.replace("sqlite:///", "")).parent.mkdir(parents=True, exist_ok=True)
    if settings.auto_migrate:
        run_migrations()
        log.info("database migrations applied")
    from app.services.companies import seed_companies

    with SessionLocal() as db:
        added = seed_companies(db)
        if added:
            log.info("seeded %s verified company job boards", added)
    if not settings.app_access_token and settings.environment == "production":
        log.warning("APP_ACCESS_TOKEN is not set: anyone with the URL can use this API. Set it for production!")
    yield


app = FastAPI(
    title="Job Radar API",
    version="1.0.0",
    description="Personal opportunity discovery and application tracking. "
                "If APP_ACCESS_TOKEN is configured, send it as `Authorization: Bearer <token>`.",
    lifespan=lifespan,
)

_settings = get_settings()
app.add_middleware(
    CORSMiddleware,
    allow_origins=_settings.cors_origin_list,
    allow_origin_regex=_settings.cors_origin_regex,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(IntegrityError)
async def integrity_handler(request: Request, exc: IntegrityError):
    log.warning("integrity error on %s: %s", request.url.path, exc.orig)
    return JSONResponse(status_code=409, content={"detail": "This conflicts with an existing record."})


@app.exception_handler(OperationalError)
async def db_handler(request: Request, exc: OperationalError):
    log.error("database error on %s: %s", request.url.path, exc)
    return JSONResponse(status_code=503, content={"detail": "Database temporarily unavailable. Please retry."})


@app.exception_handler(RequestValidationError)
async def validation_handler(request: Request, exc: RequestValidationError):
    errors = []
    for e in exc.errors():
        loc = ".".join(str(p) for p in e.get("loc", []) if p not in ("body", "query"))
        errors.append(f"{loc}: {e.get('msg')}" if loc else e.get("msg"))
    return JSONResponse(status_code=422, content={"detail": "; ".join(errors), "errors": jsonable(exc.errors())})


def jsonable(obj):
    from fastapi.encoders import jsonable_encoder

    try:
        return jsonable_encoder(obj)
    except Exception:  # noqa: BLE001
        return str(obj)


@app.exception_handler(Exception)
async def unhandled(request: Request, exc: Exception):
    log.exception("unhandled error on %s", request.url.path)
    return JSONResponse(status_code=500, content={"detail": "Internal server error."})


protected = [Depends(require_auth)]
app.include_router(system.public_router, prefix="/api")
for r in (search.router, opportunities.router, companies.router, applications.router, dashboard.router, system.router,
          documents.resumes_router, documents.cover_letters_router):
    app.include_router(r, prefix="/api", dependencies=protected)


@app.get("/", include_in_schema=False)
def root():
    return {"name": "Job Radar API", "docs": "/docs", "health": "/api/health"}


@app.get("/health", include_in_schema=False)
def health_alias():
    return {"status": "ok"}
