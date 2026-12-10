"""Role expansion and title matching.

``expand_query("Product Analyst")`` returns related job titles (Associate Product Analyst,
Growth Analyst, ...). ``TitleMatcher`` scores a job title against the expanded query so
results are not limited to the exact phrase.

No AI / API key is needed: the expansion uses a curated dictionary of role families plus
generic rules (seniority prefixes, token matching, synonyms), and works for any query.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

from app.services.text import normalize_text, normalize_title

# Curated role families. Keys and values are written in normalised form (lowercase, no punctuation).
ROLE_FAMILIES: dict[str, list[str]] = {
    "product analyst": [
        "associate product analyst", "junior product analyst", "senior product analyst",
        "product data analyst", "product operations analyst", "product insights analyst",
        "product strategy analyst", "growth analyst", "business analyst product",
        "product analytics", "product analytics analyst", "product intelligence analyst",
    ],
    "data analyst": [
        "junior data analyst", "associate data analyst", "business intelligence analyst", "bi analyst",
        "analytics analyst", "reporting analyst", "insights analyst", "data analytics",
        "data analytics associate", "marketing data analyst", "product data analyst", "analytics associate",
    ],
    "business analyst": [
        "associate business analyst", "junior business analyst", "business systems analyst",
        "business analysis", "it business analyst", "functional analyst", "requirements analyst",
        "business operations analyst", "business intelligence analyst",
    ],
    "product manager": [
        "associate product manager", "apm", "product owner", "technical product manager",
        "product management", "rotational product manager", "product lead", "group product manager",
        "senior product manager", "product manager intern",
    ],
    "data scientist": [
        "junior data scientist", "associate data scientist", "data science", "applied scientist",
        "decision scientist", "machine learning scientist", "data scientist analytics",
        "quantitative analyst", "product data scientist",
    ],
    "machine learning engineer": [
        "ml engineer", "ai engineer", "ai ml engineer", "applied ai engineer", "applied machine learning",
        "deep learning engineer", "mlops engineer", "machine learning", "llm engineer", "nlp engineer",
        "computer vision engineer", "ai research engineer", "research engineer machine learning",
    ],
    "strategy analyst": [
        "strategy associate", "strategy and operations", "corporate strategy", "business strategy",
        "strategic planning", "strategy and planning", "bizops", "strategy manager", "strategy consultant",
        "chief of staff", "strategic initiatives",
    ],
    "finance analyst": [
        "financial analyst", "fp and a", "fpanda", "finance associate", "corporate finance",
        "financial planning", "investment analyst", "treasury analyst", "accounting analyst",
        "finance business partner", "strategic finance",
    ],
    "business operations": [
        "bizops", "business operations", "strategy and operations", "operations analyst",
        "operations associate", "revenue operations", "sales operations", "business operations associate",
        "business operations analyst",
    ],
    "management": [
        "management trainee", "management associate", "general management", "operations management",
        "business management", "management consultant", "management intern",
    ],
    "software engineer": [
        "software developer", "software development engineer", "sde", "backend engineer", "frontend engineer",
        "full stack engineer", "fullstack engineer", "web developer", "application developer",
    ],
    "data engineer": ["analytics engineer", "etl developer", "big data engineer", "data platform engineer", "data infrastructure engineer"],
    "marketing": ["growth marketing", "product marketing", "digital marketing", "performance marketing", "content marketing", "brand marketing", "marketing associate"],
    "consultant": ["consulting", "associate consultant", "business consultant", "management consultant", "analyst consulting"],
    "ux designer": ["product designer", "ui designer", "ui ux designer", "interaction designer", "user experience designer", "ux researcher"],
    "research": ["research associate", "research assistant", "research analyst", "research scientist", "research fellow", "research engineer"],
    "operations": ["operations associate", "operations analyst", "business operations", "operations manager", "program operations"],
}

# Map alternative spellings to a family key.
ALIASES: dict[str, str] = {
    "pm": "product manager",
    "apm": "product manager",
    "product management": "product manager",
    "ai ml engineer": "machine learning engineer",
    "ai engineer": "machine learning engineer",
    "ml engineer": "machine learning engineer",
    "ai and ml engineer": "machine learning engineer",
    "ai ml": "machine learning engineer",
    "machine learning": "machine learning engineer",
    "financial analyst": "finance analyst",
    "fp and a": "finance analyst",
    "fpanda": "finance analyst",
    "bizops": "business operations",
    "business operations analyst": "business operations",
    "strategy": "strategy analyst",
    "strategy and operations": "strategy analyst",
    "data science": "data scientist",
    "bi analyst": "data analyst",
    "analytics": "data analyst",
    "sde": "software engineer",
    "software developer": "software engineer",
    "product designer": "ux designer",
    "researcher": "research",
}

# Words that describe the *kind* of opportunity rather than the role.
_TYPE_WORDS = {
    "internship": ["intern", "interns", "internship", "internships"],
    "live_project": ["live project", "live projects", "project based", "freelance project", "freelance projects"],
    "apprenticeship": ["apprentice", "apprenticeship", "apprenticeships"],
    "graduate_programme": ["graduate programme", "graduate program", "graduate programmes", "graduate programs", "new grad"],
    "research": ["research opportunity", "research opportunities"],
    "contract": ["contract role", "contract roles", "contract jobs", "freelance"],
    "part_time": ["part time"],
}

_STOPWORDS = {"and", "or", "the", "a", "an", "of", "for", "in", "at", "to", "with", "role", "roles", "job", "jobs", "position", "positions", "opening", "openings", "opportunity", "opportunities"}

_TOKEN_SYNONYMS = {
    "ml": {"ml", "machine", "learning"},
    "ai": {"ai", "artificial", "intelligence"},
    "analyst": {"analyst", "analytics"},
    "analytics": {"analyst", "analytics"},
    "engineer": {"engineer", "engineering", "developer"},
    "developer": {"developer", "engineer"},
    "ops": {"ops", "operations"},
    "operations": {"operations", "ops"},
    "finance": {"finance", "financial"},
    "financial": {"finance", "financial"},
    "manager": {"manager", "management"},
    "management": {"management", "manager"},
    "strategy": {"strategy", "strategic"},
}

_SENIORITY_PREFIXES = ["junior", "associate", "senior", "lead", "graduate", "trainee"]


@dataclass
class ParsedQuery:
    original: str
    role: str  # normalised role part (may be empty, e.g. "internships")
    type_hint: str | None
    keywords: list[str] = field(default_factory=list)  # normalised expanded titles (incl. role)

    @property
    def display_keywords(self) -> list[str]:
        return [_titlecase(k) for k in self.keywords]


def _titlecase(s: str) -> str:
    small = {"and", "of", "for", "the", "in"}
    up = {"ai", "ml", "bi", "ux", "ui", "it", "apm", "sde", "llm", "nlp", "mlops", "fp"}
    words = []
    for i, w in enumerate(s.split()):
        if w in up:
            words.append(w.upper())
        elif w in small and i > 0:
            words.append(w)
        else:
            words.append(w.capitalize())
    return " ".join(words).replace("FP and A", "FP&A").replace("Fpanda", "FP&A")


def parse_query(query: str) -> ParsedQuery:
    norm = normalize_text(query)
    type_hint = None
    role = f" {norm} "
    # Longest type phrases first
    phrases = sorted(((p, t) for t, ps in _TYPE_WORDS.items() for p in ps), key=lambda x: -len(x[0]))
    for phrase, t in phrases:
        if re.search(rf"\s{re.escape(phrase)}\s", role):
            type_hint = type_hint or t
            role = re.sub(rf"\s{re.escape(phrase)}\s", " ", role)
    role = " ".join(w for w in role.split() if w not in _STOPWORDS)
    return ParsedQuery(original=query, role=role, type_hint=type_hint, keywords=expand_role(role) if role else [])


def expand_role(role: str) -> list[str]:
    role = normalize_text(role)
    if not role:
        return []
    keywords: list[str] = [role]
    family_key = ALIASES.get(role, role if role in ROLE_FAMILIES else None)
    if family_key is None:
        # Partial match: e.g. "senior product analyst" -> "product analyst"
        for key in sorted(ROLE_FAMILIES, key=len, reverse=True):
            if re.search(rf"\b{re.escape(key)}\b", role):
                family_key = key
                break
    if family_key:
        if family_key not in keywords:
            keywords.append(family_key)
        keywords.extend(ROLE_FAMILIES[family_key])
    else:
        keywords.extend(f"{p} {role}" for p in _SENIORITY_PREFIXES[:2])
    seen: set[str] = set()
    out = []
    for k in keywords:
        if k not in seen:
            seen.add(k)
            out.append(k)
    return out


class TitleMatcher:
    """Scores job titles against a parsed query. Score 0 means no match."""

    def __init__(self, parsed: ParsedQuery):
        self.parsed = parsed
        self.phrases = [(k, re.compile(rf"(?:^|\s){re.escape(k)}(?:\s|$)")) for k in parsed.keywords]
        tokens = [t for t in parsed.role.split() if t not in _STOPWORDS]
        self.token_groups = [_TOKEN_SYNONYMS.get(t, {t}) for t in tokens]

    def score(self, title: str) -> tuple[float, str | None]:
        if not self.parsed.role:
            # Pure type query ("internships", "live projects"): the type filter decides.
            return 50.0, None
        t = normalize_title(title)
        if not t:
            return 0.0, None
        for i, (kw, rx) in enumerate(self.phrases):
            if rx.search(t):
                return (100.0 if i == 0 else 85.0 - min(i, 15) * 0.5), kw
        title_tokens = set(t.split())
        if self.token_groups and all(group & title_tokens for group in self.token_groups):
            return 65.0, None
        return 0.0, None
