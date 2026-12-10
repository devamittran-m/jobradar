"""Text helpers: HTML cleaning, title normalisation, section extraction."""
from __future__ import annotations

import hashlib
import html as html_lib
import re
import unicodedata
from datetime import datetime, timezone

from bs4 import BeautifulSoup

_WS = re.compile(r"\s+")
_NON_ALNUM = re.compile(r"[^a-z0-9+#]+")

# Common gender / formatting suffixes in European postings
_TITLE_NOISE = re.compile(r"\((?:m|f|w|d|x|h|nb|all genders?|m/w/d|m/f/d|f/m/d|w/m/d|h/f|f/h|m/f/x|f/h/nb)[^)]*\)", re.I)


def slugify(value: str) -> str:
    value = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode()
    value = re.sub(r"[^a-zA-Z0-9]+", "-", value).strip("-").lower()
    return value or "company"


def normalize_text(value: str | None) -> str:
    if not value:
        return ""
    value = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode().lower()
    value = value.replace("&", " and ")
    return _WS.sub(" ", _NON_ALNUM.sub(" ", value)).strip()


def normalize_title(title: str) -> str:
    title = _TITLE_NOISE.sub(" ", title or "")
    return normalize_text(title)


def html_to_text(raw: str | None) -> str | None:
    """Convert (possibly entity-escaped) HTML to readable plain text."""
    if not raw:
        return None
    if "&lt;" in raw and "<" not in raw[:200]:
        raw = html_lib.unescape(raw)
    soup = BeautifulSoup(raw, "html.parser")
    for tag in soup(["script", "style"]):
        tag.decompose()
    for br in soup.find_all("br"):
        br.replace_with("\n")
    for li in soup.find_all("li"):
        li.insert_before("\n• ")
    for block in soup.find_all(["p", "div", "h1", "h2", "h3", "h4", "h5", "ul", "ol", "tr"]):
        block.insert_after("\n")
    text = soup.get_text()
    lines = [_WS.sub(" ", ln).strip() for ln in text.splitlines()]
    out: list[str] = []
    for ln in lines:
        if ln or (out and out[-1]):
            out.append(ln)
    return "\n".join(out).strip() or None


def sanitize_html(raw: str | None) -> str | None:
    """Keep a safe subset of HTML for rendering job descriptions."""
    if not raw:
        return None
    if "&lt;" in raw and "<" not in raw[:200]:
        raw = html_lib.unescape(raw)
    allowed = {"p", "br", "ul", "ol", "li", "strong", "b", "em", "i", "h1", "h2", "h3", "h4", "h5", "a", "span", "div", "table", "tr", "td", "th", "tbody", "thead"}
    soup = BeautifulSoup(raw, "html.parser")
    for tag in soup.find_all(True):
        if tag.name in ("script", "style", "iframe", "object", "embed", "form", "input", "img"):
            tag.decompose()
            continue
        if tag.name not in allowed:
            tag.unwrap()
            continue
        href = tag.get("href") if tag.name == "a" else None
        tag.attrs = {}
        if href and re.match(r"^https?://", href):
            tag.attrs = {"href": href, "target": "_blank", "rel": "noopener noreferrer nofollow"}
    return str(soup)


_SECTION_PATTERNS = {
    "responsibilities": re.compile(
        r"(responsibilit|what you.?ll do|what you will do|the role|your role|in this role|day to day|duties|you will|key tasks|deine aufgaben|ihre aufgaben)",
        re.I,
    ),
    "qualifications": re.compile(
        r"(qualification|requirement|what you.?ll need|what we.?re looking for|who you are|you have|must have|minimum|about you|what you bring|skills and experience|dein profil|ihr profil)",
        re.I,
    ),
    "preferred_skills": re.compile(r"(preferred|nice to have|bonus|plus if|good to have|desired|ideally)", re.I),
}


def extract_sections(text: str | None) -> dict[str, list[str]]:
    """Heuristically pull bullet lists under common headings. Returns only what is found."""
    result: dict[str, list[str]] = {}
    if not text:
        return result
    current: str | None = None
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        is_bullet = stripped.startswith(("•", "-", "*", "·"))
        if not is_bullet and len(stripped) < 90:
            matched = None
            # Preferred must be checked first ("preferred qualifications")
            for key in ("preferred_skills", "responsibilities", "qualifications"):
                if _SECTION_PATTERNS[key].search(stripped):
                    matched = key
                    break
            current = matched
            continue
        if current and is_bullet:
            item = stripped.lstrip("•-*· ").strip()
            if 3 < len(item) < 400:
                result.setdefault(current, [])
                if len(result[current]) < 25:
                    result[current].append(item)
    return result


def stable_hash(*parts: object) -> str:
    joined = "␟".join("" if p is None else str(p) for p in parts)
    return hashlib.sha256(joined.encode("utf-8")).hexdigest()


def parse_datetime(value) -> datetime | None:
    """Parse ISO strings, epoch seconds or epoch milliseconds into naive UTC datetimes."""
    if value in (None, "", 0):
        return None
    try:
        if isinstance(value, (int, float)) or (isinstance(value, str) and value.isdigit()):
            num = float(value)
            if num > 1e12:
                num /= 1000.0
            return datetime.fromtimestamp(num, tz=timezone.utc).replace(tzinfo=None)
        s = str(value).strip().replace("Z", "+00:00")
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is not None:
            dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
        return dt
    except (ValueError, OverflowError, OSError):
        return None
