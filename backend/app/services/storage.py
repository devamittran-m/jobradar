"""File storage for resumes / cover letters.

* Local disk (default, for development): files under UPLOAD_DIR.
* Supabase Storage (production): enabled when SUPABASE_URL and SUPABASE_SERVICE_KEY are set.
  Files go to a *private* bucket; the service key never leaves the backend.
"""
from __future__ import annotations

import uuid
from pathlib import Path

import httpx

from app.config import get_settings

ALLOWED_TYPES = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}


class StorageError(Exception):
    pass


def validate_upload(filename: str, data: bytes) -> tuple[str, str]:
    """Return (extension, content_type) or raise StorageError."""
    s = get_settings()
    ext = Path(filename or "").suffix.lower()
    if ext not in ALLOWED_TYPES:
        raise StorageError("Only PDF and DOCX files are allowed.")
    if len(data) == 0:
        raise StorageError("The file is empty.")
    if len(data) > s.max_upload_mb * 1024 * 1024:
        raise StorageError(f"File is larger than {s.max_upload_mb} MB.")
    # Magic-number check: PDF starts with %PDF, DOCX is a ZIP container (PK\x03\x04)
    if ext == ".pdf" and not data[:5].startswith(b"%PDF"):
        raise StorageError("The file does not look like a valid PDF.")
    if ext == ".docx" and not data[:4] == b"PK\x03\x04":
        raise StorageError("The file does not look like a valid DOCX.")
    return ext, ALLOWED_TYPES[ext]


def _auth_headers() -> dict[str, str]:
    """Supabase accepts new `sb_secret_...` keys only in the apikey header; legacy service_role JWTs also go in Authorization."""
    key = get_settings().supabase_service_key or ""
    headers = {"apikey": key}
    if key.startswith("eyJ"):
        headers["Authorization"] = f"Bearer {key}"
    return headers


def backend_name() -> str:
    return "supabase" if get_settings().supabase_storage_enabled else "local"


def save_file(folder: str, ext: str, data: bytes, content_type: str) -> tuple[str, str]:
    """Store bytes; return (backend, storage_path). Never overwrites: every upload gets a new UUID path."""
    s = get_settings()
    path = f"{folder}/{uuid.uuid4().hex}{ext}"
    if s.supabase_storage_enabled:
        url = f"{s.supabase_url.rstrip('/')}/storage/v1/object/{s.supabase_bucket}/{path}"
        r = httpx.post(url, content=data, headers={**_auth_headers(), "Content-Type": content_type, "x-upsert": "false"}, timeout=60)
        if r.status_code >= 300:
            raise StorageError(f"Supabase Storage upload failed (HTTP {r.status_code}). Check the bucket '{s.supabase_bucket}' exists.")
        return "supabase", path
    target = Path(s.upload_dir) / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    return "local", path


def read_file(backend: str, path: str) -> bytes:
    s = get_settings()
    if backend == "supabase":
        if not s.supabase_storage_enabled:
            raise StorageError("This file is stored in Supabase but Supabase is not configured.")
        url = f"{s.supabase_url.rstrip('/')}/storage/v1/object/{s.supabase_bucket}/{path}"
        r = httpx.get(url, headers=_auth_headers(), timeout=60)
        if r.status_code >= 300:
            raise StorageError(f"Could not download the file (HTTP {r.status_code}).")
        return r.content
    base = Path(s.upload_dir).resolve()
    target = (base / path).resolve()
    if base not in target.parents:
        raise StorageError("Invalid path.")
    if not target.exists():
        raise StorageError("File not found on disk.")
    return target.read_bytes()


def delete_file(backend: str, path: str) -> None:
    s = get_settings()
    try:
        if backend == "supabase" and s.supabase_storage_enabled:
            httpx.request("DELETE", f"{s.supabase_url.rstrip('/')}/storage/v1/object/{s.supabase_bucket}",
                          json={"prefixes": [path]},
                          headers=_auth_headers(), timeout=30)
        elif backend == "local":
            base = Path(s.upload_dir).resolve()
            target = (base / path).resolve()
            if base in target.parents and target.exists():
                target.unlink()
    except Exception:  # noqa: BLE001
        pass
