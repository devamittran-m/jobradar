"""Source adapters against mocked HTTP (no network)."""
import asyncio

import httpx
import respx

from app.services.role_expansion import parse_query
from app.sources.ashby import AshbyAdapter
from app.sources.base import RESPONSE_CACHE, CompanyRef, SourceContext
from app.sources.greenhouse import GreenhouseAdapter
from app.sources.lever import LeverAdapter
from app.sources.registry import SEARCHABLE, all_source_info
from app.config import get_settings

GH_JOBS = {"jobs": [
    {"id": 1, "title": "Product Analyst", "absolute_url": "https://job-boards.greenhouse.io/acme/jobs/1",
     "location": {"name": "Bengaluru, India"}, "updated_at": "2026-11-01T10:00:00-04:00",
     "content": "&lt;p&gt;Own &lt;b&gt;metrics&lt;/b&gt;&lt;/p&gt;"},
    {"id": 2, "title": "Software Engineer", "absolute_url": "https://job-boards.greenhouse.io/acme/jobs/2",
     "location": {"name": "Remote"}},
]}


def run(coro):
    return asyncio.run(coro)


def _ctx(client, query="Product Analyst", boards=None):
    return SourceContext(client, get_settings(), parsed=parse_query(query), boards=boards or {}, use_cache=False)


@respx.mock
def test_greenhouse_fetch_filters_and_normalizes():
    respx.get("https://boards-api.greenhouse.io/v1/boards/acme/jobs").mock(return_value=httpx.Response(200, json=GH_JOBS))
    company = CompanyRef(name="Acme", platform="greenhouse", token="acme", company_id=7)

    async def go():
        async with httpx.AsyncClient() as c:
            return await GreenhouseAdapter().fetch_jobs(_ctx(c, boards={"greenhouse": [company]}), parse_query("Product Analyst"))

    res = run(go())
    assert res.boards_checked == 1 and res.boards_failed == 0
    assert [j.title for j in res.jobs] == ["Product Analyst"]
    job = res.jobs[0]
    assert job.company_name == "Acme" and job.location == "Bengaluru, India"
    assert job.listing_url == job.apply_url == "https://job-boards.greenhouse.io/acme/jobs/1"
    assert "metrics" in (job.description_text or "")
    assert job.salary_text is None  # never invented
    assert res.board_ids[7] == {"1", "2"}  # full board recorded for removal detection


@respx.mock
def test_board_failure_is_reported_not_hidden():
    respx.get("https://boards-api.greenhouse.io/v1/boards/good/jobs").mock(return_value=httpx.Response(200, json=GH_JOBS))
    respx.get("https://boards-api.greenhouse.io/v1/boards/gone/jobs").mock(return_value=httpx.Response(404))
    boards = {"greenhouse": [CompanyRef(name="Good", token="good"), CompanyRef(name="Gone", token="gone")]}

    async def go():
        async with httpx.AsyncClient() as c:
            return await GreenhouseAdapter().fetch_jobs(_ctx(c, boards=boards), parse_query("Product Analyst"))

    res = run(go())
    assert res.boards_checked == 2 and res.boards_failed == 1
    assert any("Gone" in e for e in res.errors)
    assert len(res.jobs) == 1


@respx.mock
def test_lever_and_ashby_normalize():
    respx.get("https://api.lever.co/v0/postings/lv").mock(return_value=httpx.Response(200, json=[{
        "id": "abc", "text": "Growth Analyst", "hostedUrl": "https://jobs.lever.co/lv/abc",
        "applyUrl": "https://jobs.lever.co/lv/abc/apply", "categories": {"location": "Remote", "commitment": "Full-time"},
        "createdAt": 1788199939703, "descriptionPlain": "Analyse funnels", "workplaceType": "remote",
    }]))
    respx.get("https://api.ashbyhq.com/posting-api/job-board/ab").mock(return_value=httpx.Response(200, json={"jobs": [{
        "id": "x1", "title": "Product Data Analyst", "jobUrl": "https://jobs.ashbyhq.com/ab/x1",
        "applyUrl": "https://jobs.ashbyhq.com/ab/x1/application", "location": "London", "isRemote": False,
        "descriptionHtml": "<p>SQL and Python</p>", "publishedAt": "2026-10-10T00:00:00Z",
    }]}))

    async def go():
        async with httpx.AsyncClient() as c:
            ctx = _ctx(c)
            lv = await LeverAdapter().discover_company_jobs(ctx, CompanyRef(name="Lv", token="lv"))
            ab = await AshbyAdapter().discover_company_jobs(ctx, CompanyRef(name="Ab", token="ab"))
            return lv, ab

    lv, ab = run(go())
    assert lv[0].apply_url == "https://jobs.lever.co/lv/abc/apply" and lv[0].listing_url == "https://jobs.lever.co/lv/abc"
    assert lv[0].posted_at.year == 2026
    assert ab[0].apply_url.endswith("/application") and ab[0].location == "London"


@respx.mock
def test_check_url_states():
    respx.head("https://ok.example/").mock(return_value=httpx.Response(200))
    respx.head("https://gone.example/").mock(return_value=httpx.Response(404))
    respx.head("https://weird.example/").mock(side_effect=httpx.ConnectError("boom"))

    async def go():
        async with httpx.AsyncClient() as c:
            ctx = _ctx(c)
            a = GreenhouseAdapter()
            return (await a.validate_listing_url(ctx, "https://ok.example/"),
                    await a.validate_application_url(ctx, "https://gone.example/"),
                    await a.validate_listing_url(ctx, "https://weird.example/"),
                    await a.validate_listing_url(ctx, None))

    assert run(go()) == (True, False, None, None)


def test_registry_and_optional_web_search():
    keys = set(SEARCHABLE)
    assert {"greenhouse", "lever", "ashby", "workable", "smartrecruiters", "recruitee"} <= keys
    info = {s["key"]: s for s in all_source_info(get_settings())}
    # Without API keys the web-search providers are reported as not configured, never as searched
    for key in ("brave", "tavily"):
        if key in info:
            assert info[key]["configured"] is False
    assert info["linkedin"]["kind"] == "unavailable"
    RESPONSE_CACHE._data.clear()
