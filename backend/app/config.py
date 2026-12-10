"""Application configuration, loaded from environment variables / a local .env file.

Everything has a safe local default so the app runs with zero configuration.
"""
from functools import lru_cache
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=(BACKEND_DIR / ".env", BACKEND_DIR.parent / ".env"), extra="ignore")

    # --- Core -----------------------------------------------------------
    environment: str = "development"
    # SQLite file in backend/ by default. Use a postgresql:// URL (e.g. Supabase) in production.
    database_url: str = f"sqlite:///{(BACKEND_DIR / 'jobradar.db').as_posix()}"
    # Run Alembic migrations automatically on startup (safe & idempotent).
    auto_migrate: bool = True
    # Comma-separated list of allowed browser origins for CORS.
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    # Optional regex for extra origins, e.g. Vercel preview URLs: https://job-radar.*\.vercel\.app
    cors_origin_regex: str | None = None

    # --- Security -------------------------------------------------------
    # If set, every /api request must send "Authorization: Bearer <token>".
    # STRONGLY recommended for any internet-facing deployment (this is a personal app).
    app_access_token: str | None = None
    # Secret used by the scheduled monitoring job (GitHub Actions) to call /api/monitoring/run.
    cron_secret: str | None = None

    # --- Search behaviour ----------------------------------------------
    http_timeout_seconds: float = 20.0
    max_concurrent_requests: int = 12
    board_cache_minutes: int = 30
    user_agent: str = "JobRadar/1.0 (personal job search tool)"

    # --- Optional web search provider (discovers more company job boards) ---
    brave_search_api_key: str | None = None
    tavily_api_key: str | None = None

    # --- File storage ---------------------------------------------------
    upload_dir: str = str(BACKEND_DIR / "uploads")
    max_upload_mb: int = 10
    supabase_url: str | None = None
    supabase_service_key: str | None = None
    supabase_bucket: str = "resumes"

    # --- Optional e-mail notifications ---------------------------------
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_username: str | None = None
    smtp_password: str | None = None
    smtp_from: str | None = None
    notify_email_to: str | None = None

    @field_validator("database_url")
    @classmethod
    def _normalise_db_url(cls, v: str) -> str:
        # Supabase/Render/Heroku style URLs -> SQLAlchemy psycopg3 driver.
        if v.startswith("postgres://"):
            v = "postgresql://" + v[len("postgres://"):]
        if v.startswith("postgresql://"):
            v = "postgresql+psycopg://" + v[len("postgresql://"):]
        return v

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.cors_origins.split(",") if o.strip()]

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")

    @property
    def supabase_storage_enabled(self) -> bool:
        return bool(self.supabase_url and self.supabase_service_key)

    @property
    def email_enabled(self) -> bool:
        return bool(self.smtp_host and self.smtp_from and self.notify_email_to)


@lru_cache
def get_settings() -> Settings:
    return Settings()
