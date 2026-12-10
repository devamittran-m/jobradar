"""Optional web-search providers (Brave Search / Tavily).

They are used ONLY to discover more company job boards: a query like
``"product analyst" site:boards.greenhouse.io`` returns links such as
``https://boards.greenhouse.io/acme/jobs/123``; we extract the board token (``acme``),
add the company to the directory, and fetch its jobs through the official ATS API.
This keeps all listing data structured and verifiable. Needs an API key; the app works
fully without one.
"""
from __future__ import annotations

from app.config import Settings
from app.services.ats_detect import detect_ats
from app.services.role_expansion import ParsedQuery
from app.sources.base import CompanyRef, SourceAdapter, SourceContext, SourceResult

ATS_SITES = ["boards.greenhouse.io", "job-boards.greenhouse.io", "jobs.lever.co", "jobs.ashbyhq.com", "apply.workable.com"]


class WebSearchAdapter(SourceAdapter):
    kind = "web_search"
    requires_credentials = True
    setting_name = ""

    def _key(self, settings: Settings) -> str | None:
        return getattr(settings, self.setting_name, None)

    def is_configured(self, settings: Settings):
        if self._key(settings):
            return True, None
        return False, f"Optional. Set {self.setting_name.upper()} in the backend environment to enable."

    async def search_urls(self, ctx: SourceContext, q: str) -> list[str]:
        raise NotImplementedError

    async def discover_companies(self, ctx: SourceContext, query: ParsedQuery | None = None) -> list[CompanyRef]:
        if not query or not query.role:
            return []
        found: dict[tuple[str, str], CompanyRef] = {}
        for site in ATS_SITES:
            urls = await self.search_urls(ctx, f'"{query.role}" site:{site}')
            for url in urls:
                det = detect_ats(url)
                if det:
                    platform, token = det
                    found.setdefault((platform, token), CompanyRef(name=token.replace("-", " ").title(), platform=platform, token=token))
        return list(found.values())

    async def fetch_jobs(self, ctx: SourceContext, query: ParsedQuery) -> SourceResult:
        companies = await self.discover_companies(ctx, query)
        return SourceResult(
            companies=companies, boards_checked=len(ATS_SITES),
            message=f"Discovered {len(companies)} company job boards; their jobs are fetched via the ATS sources.",
        )


class BraveSearchAdapter(WebSearchAdapter):
    key = "brave"
    name = "Brave Search (optional)"
    homepage = "https://brave.com/search/api/"
    description = "Discovers additional company career boards via web search. Requires a Brave Search API key."
    coverage = "Finds Greenhouse/Lever/Ashby/Workable boards not yet in your directory."
    setting_name = "brave_search_api_key"

    async def search_urls(self, ctx, q):
        data = await ctx.get_json(
            "https://api.search.brave.com/res/v1/web/search", params={"q": q, "count": 20},
            headers={"X-Subscription-Token": self._key(ctx.settings) or "", "Accept": "application/json"},
        )
        return [r.get("url") for r in (data.get("web") or {}).get("results", []) if r.get("url")]


class TavilyAdapter(WebSearchAdapter):
    key = "tavily"
    name = "Tavily (optional)"
    homepage = "https://tavily.com"
    description = "Discovers additional company career boards via web search. Requires a Tavily API key."
    coverage = "Finds Greenhouse/Lever/Ashby/Workable boards not yet in your directory."
    setting_name = "tavily_api_key"

    async def search_urls(self, ctx, q):
        async with ctx.semaphore:
            resp = await ctx.client.post(
                "https://api.tavily.com/search",
                json={"query": q, "max_results": 20},
                headers={"Authorization": f"Bearer {self._key(ctx.settings)}"},
            )
        resp.raise_for_status()
        return [r.get("url") for r in resp.json().get("results", []) if r.get("url")]
