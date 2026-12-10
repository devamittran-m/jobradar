"""Detect which ATS (if any) a careers/job URL belongs to, and its board token."""
from __future__ import annotations

import re
from urllib.parse import urlparse

_PATTERNS: list[tuple[str, re.Pattern]] = [
    ("greenhouse", re.compile(r"^(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io$")),
    ("greenhouse", re.compile(r"^boards-api\.greenhouse\.io$")),
    ("lever", re.compile(r"^jobs\.(?:eu\.)?lever\.co$")),
    ("ashby", re.compile(r"^jobs\.ashbyhq\.com$")),
    ("workable", re.compile(r"^apply\.workable\.com$")),
    ("smartrecruiters", re.compile(r"^(?:careers|jobs)\.smartrecruiters\.com$")),
]

_RESERVED = {"embed", "api", "v1", "j", "jobs", "boards", "postings", "posting-api", "widget", "accounts"}


def detect_ats(url: str | None) -> tuple[str, str] | None:
    """Return (platform, token) for a recognised ATS URL, else None."""
    if not url:
        return None
    try:
        parsed = urlparse(url if "://" in url else f"https://{url}")
    except ValueError:
        return None
    host = (parsed.hostname or "").lower()
    parts = [p for p in parsed.path.split("/") if p]
    m = re.match(r"^([a-z0-9-]+)\.recruitee\.com$", host)
    if m and m.group(1) not in ("www", "app", "api"):
        return "recruitee", m.group(1)
    for platform, rx in _PATTERNS:
        if rx.match(host):
            if host.startswith("boards-api."):
                # /v1/boards/{token}/jobs
                if len(parts) >= 3 and parts[1] == "boards":
                    return platform, parts[2]
                return None
            if platform == "greenhouse" and parts and parts[0] == "embed":
                q = dict(p.split("=", 1) for p in parsed.query.split("&") if "=" in p)
                return (platform, q["for"]) if q.get("for") else None
            if platform == "workable" and parts[:1] == ["api"]:
                # /api/v1/widget/accounts/{token}
                return (platform, parts[4]) if len(parts) >= 5 else None
            if parts and parts[0].lower() not in _RESERVED:
                return platform, parts[0]
    return None
