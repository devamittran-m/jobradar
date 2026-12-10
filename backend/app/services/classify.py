"""Rule-based classification of opportunities (type, experience, region, pay).

These are *inferences* from the title / employment type / location text supplied by the
source. They never invent data: when nothing can be inferred we return "not_specified".
"""
from __future__ import annotations

import re

OPPORTUNITY_TYPES = [
    "full_time",
    "part_time",
    "internship",
    "live_project",
    "apprenticeship",
    "graduate_programme",
    "research",
    "contract",
]

EXPERIENCE_LEVELS = ["fresher", "entry", "experienced", "not_specified"]

_INTERN = re.compile(r"\b(intern|interns|internship|praktikum|praktikant|stagiaire|werkstudent|working student|summer analyst|co-?op)\b", re.I)
_APPRENTICE = re.compile(r"\b(apprentice|apprenticeship|ausbildung|azubi)\b", re.I)
_GRADUATE = re.compile(r"\b(graduate program(me)?|grad program|new grad|graduate scheme|campus hire|university grad|early careers?|trainee|management trainee|graduate (analyst|engineer|trainee)|\bgraduate\b|residency program)", re.I)
_RESEARCH = re.compile(r"\b(research(er)?|fellowship|fellow|phd|postdoc|post-doctoral|scientist,? research)\b", re.I)
_CONTRACT = re.compile(r"\b(contract|contractor|freelance|freelancer|temporary|temp|fixed[- ]term|cdd)\b", re.I)
_PART_TIME = re.compile(r"\b(part[- ]time|teilzeit)\b", re.I)
_PROJECT = re.compile(r"\b(live project|project[- ]based|short[- ]term project|gig|project internship|capstone)\b", re.I)

_FRESHER = re.compile(r"\b(intern|internship|fresher|new grad|graduate|trainee|campus|entry[- ]level|0-1 years?|no experience|apprentice|working student|werkstudent)\b", re.I)
_ENTRY = re.compile(r"\b(junior|jr\.?|associate|entry|early career|analyst i\b|engineer i\b|level 1|l1)\b", re.I)
_SENIOR = re.compile(r"\b(senior|sr\.?|lead|principal|staff|head|director|vp|vice president|chief|architect|expert|ii|iii|iv|level [3-9]|l[3-9])\b", re.I)
_MANAGER = re.compile(r"\b(manager|management)\b", re.I)

_YEARS = re.compile(r"(\d{1,2})\s*(?:\+|-\s*\d{1,2})?\s*(?:\+)?\s*years?(?:\s+of)?\s+(?:relevant\s+|professional\s+|work\s+|industry\s+)?experience", re.I)

INDIA_TERMS = re.compile(
    r"\b(india|bengaluru|bangalore|mumbai|delhi|new delhi|gurgaon|gurugram|noida|hyderabad|pune|chennai|kolkata|ahmedabad|jaipur|kochi|cochin|chandigarh|indore|coimbatore|thiruvananthapuram|trivandrum|lucknow|nagpur|bhubaneswar|vadodara|mysore|mysuru|goa|ncr)\b",
    re.I,
)
REMOTE_TERMS = re.compile(r"\b(remote|anywhere|worldwide|work from home|wfh|distributed|global)\b", re.I)


def classify_opportunity_type(title: str, employment_type: str | None = None, extra: str | None = None) -> str:
    text = f"{title} | {employment_type or ''} | {extra or ''}"
    if _INTERN.search(text) and not re.search(r"\binternal\b", title, re.I) or re.search(r"\binternship\b", text, re.I):
        if _PROJECT.search(text):
            return "live_project"
        return "internship"
    if _APPRENTICE.search(text):
        return "apprenticeship"
    if _PROJECT.search(text):
        return "live_project"
    if _GRADUATE.search(title):
        return "graduate_programme"
    if _RESEARCH.search(title) and not re.search(r"\b(user research(er)?|ux research(er)?|market research)\b", title, re.I):
        return "research"
    if _CONTRACT.search(f"{title} | {employment_type or ''}"):
        return "contract"
    if _PART_TIME.search(f"{title} | {employment_type or ''}"):
        return "part_time"
    return "full_time"


def classify_experience(title: str, description: str | None = None, opportunity_type: str | None = None) -> tuple[str, str | None]:
    """Return (level, experience_text). experience_text is quoted from the description when found."""
    exp_text = None
    years = None
    if description:
        m = _YEARS.search(description)
        if m:
            years = int(m.group(1))
            start = max(0, m.start() - 10)
            exp_text = description[start : m.end() + 5].strip().replace("\n", " ")[:200]
    if opportunity_type in ("internship", "apprenticeship", "graduate_programme") or _FRESHER.search(title):
        return "fresher", exp_text
    if _SENIOR.search(title):
        return "experienced", exp_text
    if _ENTRY.search(title):
        return "entry", exp_text
    if _MANAGER.search(title):
        return "experienced", exp_text
    if years is not None:
        if years <= 1:
            return "fresher", exp_text
        if years <= 3:
            return "entry", exp_text
        return "experienced", exp_text
    return "not_specified", exp_text


def classify_region(location: str | None, is_remote: bool = False) -> str:
    loc = location or ""
    if INDIA_TERMS.search(loc):
        return "india"
    if not loc.strip():
        return "unknown"
    return "international"


def detect_remote(location: str | None, workplace_type: str | None = None, flag: bool | None = None) -> bool:
    if flag:
        return True
    if workplace_type and workplace_type.lower() == "remote":
        return True
    return bool(location and REMOTE_TERMS.search(location))


def normalize_workplace(value: str | None, is_remote: bool = False) -> str | None:
    if value:
        v = value.lower().replace("-", "").replace("_", "")
        if "remote" in v:
            return "remote"
        if "hybrid" in v:
            return "hybrid"
        if "onsite" in v or "office" in v or "inperson" in v:
            return "onsite"
    return "remote" if is_remote else None


_CURRENCY_SIGNS = {"$": "USD", "€": "EUR", "£": "GBP", "₹": "INR"}


def parse_salary_text(text: str | None) -> tuple[float | None, float | None, str | None]:
    """Best-effort parse of a free-text salary string like '$90k - $120k'."""
    if not text:
        return None, None, None
    currency = None
    for sign, code in _CURRENCY_SIGNS.items():
        if sign in text:
            currency = code
            break
    m = re.search(r"\b(USD|EUR|GBP|INR|CAD|AUD|SGD)\b", text, re.I)
    if m:
        currency = m.group(1).upper()
    nums = []
    for n, k in re.findall(r"(\d[\d,\.]*)\s*([kK])?", text):
        try:
            val = float(n.replace(",", ""))
        except ValueError:
            continue
        if k:
            val *= 1000
        if val >= 100:
            nums.append(val)
    if not nums:
        return None, None, currency
    return min(nums), max(nums), currency


def pay_status(opportunity_type: str, salary_text: str | None, salary_min: float | None, description: str | None = None) -> str:
    if salary_text or salary_min:
        return "paid"
    if description and re.search(r"\bunpaid\b", description, re.I):
        return "unpaid"
    if description and re.search(r"\b(stipend|paid internship)\b", description, re.I):
        return "paid"
    return "not_disclosed"
