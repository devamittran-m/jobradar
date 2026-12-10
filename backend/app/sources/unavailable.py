"""Sources that were investigated but cannot be searched automatically.

They are listed in the UI (and in every search summary) so coverage is never overstated.
"""
from __future__ import annotations

from app.sources.base import SourceAdapter, SourceResult


class UnavailableSource(SourceAdapter):
    kind = "unavailable"
    default_enabled = False

    def __init__(self, key: str, name: str, homepage: str, reason: str):
        self._key, self._name, self._homepage, self._reason = key, name, homepage, reason

    @property
    def key(self):  # type: ignore[override]
        return self._key

    @property
    def name(self):  # type: ignore[override]
        return self._name

    def info(self, settings):
        return {
            "key": self._key, "name": self._name, "kind": "unavailable", "homepage": self._homepage,
            "description": self._reason, "coverage": "", "requires_credentials": False,
            "configured": False, "status_reason": self._reason, "default_enabled": False,
        }

    def is_configured(self, settings):
        return False, self._reason

    async def fetch_jobs(self, ctx, query):
        return SourceResult(message=self._reason)


UNAVAILABLE_SOURCES = [
    UnavailableSource("linkedin", "LinkedIn", "https://www.linkedin.com/jobs/",
                      "No public jobs API; LinkedIn's terms prohibit scraping. Its job APIs are restricted to approved partners."),
    UnavailableSource("indeed", "Indeed", "https://www.indeed.com",
                      "Indeed retired its public Job Search API; scraping is prohibited by its terms."),
    UnavailableSource("naukri", "Naukri", "https://www.naukri.com",
                      "No public API; listings require browsing naukri.com (terms prohibit automated access)."),
    UnavailableSource("foundit", "Foundit (Monster India)", "https://www.foundit.in",
                      "No public API available for job search."),
    UnavailableSource("wellfound", "Wellfound (AngelList Talent)", "https://wellfound.com",
                      "No public API; protected by login and anti-bot measures. Many startups listed there also use Greenhouse/Lever/Ashby, which Job Radar does search."),
    UnavailableSource("internshala", "Internshala", "https://internshala.com",
                      "No public API; terms prohibit scraping. Search it manually and add opportunities to the tracker with 'Add application'."),
    UnavailableSource("unstop", "Unstop", "https://unstop.com",
                      "No documented public API for listings."),
    UnavailableSource("aicte", "AICTE Internship Portal", "https://internship.aicte-india.org",
                      "No public API; requires student login."),
]
