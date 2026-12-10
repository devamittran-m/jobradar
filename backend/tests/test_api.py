"""API-level tests through FastAPI's TestClient. External HTTP is mocked with respx."""
import asyncio
import re

import httpx
import pytest
import respx

from app.api import search as search_api
from app.services.ingest import ingest_job
from app.services.search_service import run_search
from app.sources.base import RESPONSE_CACHE, CompanyRef, NormalizedJob

PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"

GH = {"jobs": [
    {"id": 9001, "title": "Product Analyst", "absolute_url": "https://job-boards.greenhouse.io/airbnb/jobs/9001",
     "location": {"name": "Bengaluru, India"}, "content": "&lt;p&gt;Analyse product usage&lt;/p&gt;"},
    {"id": 9002, "title": "Senior Product Analyst", "absolute_url": "https://job-boards.greenhouse.io/airbnb/jobs/9002",
     "location": {"name": "San Francisco, CA"}, "content": "&lt;p&gt;Lead analytics&lt;/p&gt;"},
    {"id": 9003, "title": "Staff Software Engineer", "absolute_url": "https://job-boards.greenhouse.io/airbnb/jobs/9003",
     "location": {"name": "Remote"}},
]}


def test_health_and_sources(client):
    assert client.get("/api/health").json()["status"] == "ok"
    sources = client.get("/api/sources").json()
    keys = {s["key"] for s in sources}
    assert {"greenhouse", "lever", "ashby", "linkedin"} <= keys
    exp = client.get("/api/search/expand", params={"q": "Product Analyst"}).json()
    assert "Growth Analyst" in str(exp)


def test_companies_seeded(client):
    page = client.get("/api/companies", params={"q": "airbnb"}).json()
    assert page["total"] >= 1 and page["items"][0]["name"] == "Airbnb"


@pytest.fixture()
def finished_search(client, monkeypatch):
    """Start a search over Greenhouse only, then run it synchronously against mocked boards."""
    monkeypatch.setattr(search_api, "start_search_in_background", lambda _id: None)
    RESPONSE_CACHE._data.clear()
    body = {"query": "Product Analyst", "sources": ["greenhouse"]}
    run = client.post("/api/search", json=body)
    assert run.status_code == 202, run.text
    sid = run.json()["id"]

    def board(request):
        token = request.url.path.split("/")[3]
        if request.url.path.endswith("/jobs") and token == "airbnb":
            return httpx.Response(200, json=GH)
        if token == "airbnb":  # details endpoint
            job_id = int(request.url.path.rsplit("/", 1)[1])
            return httpx.Response(200, json=next(j for j in GH["jobs"] if j["id"] == job_id))
        if token == "asana":
            return httpx.Response(500)
        return httpx.Response(200, json={"jobs": []})

    with respx.mock(assert_all_called=False) as mock:
        mock.get(re.compile(r"https://boards-api\.greenhouse\.io/v1/boards/.*")).mock(side_effect=board)
        asyncio.run(run_search(sid))
    RESPONSE_CACHE._data.clear()
    return sid


def test_search_flow(client, finished_search):
    sid = finished_search
    run = client.get(f"/api/search/{sid}").json()
    assert run["status"] == "partial"
    assert run["unique_results"] == 2  # the engineer role is filtered out
    by_source = {s["source"]: s for s in run["source_runs"]}
    assert by_source["greenhouse"]["result_count"] == 2
    assert by_source["greenhouse"]["status"] == "partial" and by_source["greenhouse"]["boards_failed"] == 1
    assert "Asana" in by_source["greenhouse"]["message"]  # failing board named, not hidden
    assert by_source["linkedin"]["status"] == "unavailable"  # reported, not silently hidden
    results = client.get(f"/api/search/{sid}/results").json()
    titles = {r["title"] for r in results["items"]}
    assert titles == {"Product Analyst", "Senior Product Analyst"}
    india = client.get(f"/api/search/{sid}/results", params={"region": "india"}).json()
    assert [r["title"] for r in india["items"]] == ["Product Analyst"]
    hist = client.get("/api/search-history").json()
    assert any(h["id"] == sid for h in hist["items"])


def test_rerunning_search_does_not_duplicate(client, finished_search, monkeypatch):
    first = client.get("/api/opportunities", params={"q": "Product Analyst", "page_size": 100}).json()["total"]
    monkeypatch.setattr(search_api, "start_search_in_background", lambda _id: None)
    rerun = client.post(f"/api/search-history/{finished_search}/repeat")
    assert rerun.status_code == 202
    with respx.mock(assert_all_called=False) as mock:
        mock.get(re.compile(r"https://boards-api\.greenhouse\.io/v1/boards/airbnb/jobs$")).mock(return_value=httpx.Response(200, json=GH))
        mock.get(re.compile(r"https://boards-api\.greenhouse\.io/.*")).mock(return_value=httpx.Response(200, json={"jobs": []}))
        asyncio.run(run_search(rerun.json()["id"]))
    RESPONSE_CACHE._data.clear()
    again = client.get("/api/opportunities", params={"q": "Product Analyst", "page_size": 100}).json()["total"]
    assert again == first


def test_dedup_across_sources(db):
    a = NormalizedJob(source="greenhouse", external_id="dd-1", title="Data Analyst", company_name="Dedup Co",
                      listing_url="https://example.org/jobs/1", location="Pune, India")
    b = NormalizedJob(source="himalayas", external_id="h-77", title="Data Analyst", company_name="Dedup Co",
                      listing_url="https://himalayas.app/x/77", location="Pune, India")
    first = ingest_job(db, a, CompanyRef(name="Dedup Co"))
    db.flush()
    second = ingest_job(db, b, CompanyRef(name="Dedup Co"))
    db.commit()
    assert first.created and not second.created
    assert first.opportunity.id == second.opportunity.id
    assert {s.source for s in second.opportunity.sources} == {"greenhouse", "himalayas"}
    # higher-priority ATS keeps ownership of the listing URL
    assert second.opportunity.listing_url == "https://example.org/jobs/1"


def test_opportunity_save_shortlist_track_and_dashboard(client, finished_search):
    items = client.get(f"/api/search/{finished_search}/results").json()["items"]
    opp = next(i for i in items if i["title"] == "Product Analyst")
    detail = client.get(f"/api/opportunities/{opp['id']}").json()
    assert detail["apply_url"] and detail["company_id"]
    assert detail["salary_text"] is None
    before = client.get("/api/dashboard").json()["metrics"]

    assert client.post(f"/api/opportunities/{opp['id']}/save").status_code == 200
    r = client.patch(f"/api/opportunities/{opp['id']}", json={"is_shortlisted": True, "notes": "Looks great"})
    assert r.status_code == 200 and r.json()["notes"] == "Looks great"
    saved = client.get("/api/saved").json()
    assert any(s["id"] == opp["id"] for s in saved["items"])

    company = client.get(f"/api/companies/{detail['company_id']}").json()
    assert company["name"] == "Airbnb"
    assert client.get(f"/api/companies/{detail['company_id']}/saved").json()

    up = client.post("/api/resumes", files={"file": ("cv.pdf", PDF, "application/pdf")}, data={"name": "PA resume v1"})
    assert up.status_code == 201, up.text
    resume_id = up.json()["id"]

    app_r = client.post("/api/applications", json={"opportunity_id": opp["id"], "resume_id": resume_id})
    assert app_r.status_code == 201, app_r.text
    app_id = app_r.json()["id"]
    assert app_r.json()["snapshot"] is not None  # job details preserved
    dup = client.post("/api/applications", json={"opportunity_id": opp["id"]})
    assert dup.status_code == 409

    st = client.post(f"/api/applications/{app_id}/status", json={"status": "applied", "note": "Applied via site"})
    assert st.status_code == 200
    body = st.json()
    assert body["status"] == "applied" and body["date_applied"]
    assert [h["to_status"] for h in body["history"]][-1] == "applied"
    fu = client.patch(f"/api/applications/{app_id}", json={"follow_up_date": "2030-01-15"})
    assert fu.json()["follow_up_date"] == "2030-01-15"
    ev = client.post(f"/api/applications/{app_id}/events",
                     json={"kind": "interview", "title": "Hiring manager", "scheduled_at": "2030-01-20T10:00:00"})
    assert ev.status_code == 201, ev.text
    cal = client.get("/api/applications/calendar", params={"start": "2030-01-01", "end": "2030-02-01"}).json()
    assert {c["kind"] for c in cal} >= {"follow_up", "interview"}

    after = client.get("/api/dashboard").json()["metrics"]
    assert after["applications_submitted"] == before["applications_submitted"] + 1
    assert after["saved"] >= before["saved"] + 1
    assert after["interviews_scheduled"] == before["interviews_scheduled"] + 1
    assert client.get(f"/api/resumes/{resume_id}/applications").json()[0]["id"] == app_id
    hist = client.get("/api/applications/history").json()
    assert any(h.get("application_id") == app_id for h in (hist["items"] if isinstance(hist, dict) else hist))


def test_manual_application_and_validation(client):
    r = client.post("/api/applications", json={"company_name": "Offline Startup", "job_title": "Strategy Intern",
                                               "opportunity_type": "internship", "status": "applied"})
    assert r.status_code == 201 and r.json()["opportunity_id"] is None
    assert client.post("/api/applications", json={"job_title": "No company"}).status_code == 422
    assert client.post(f"/api/applications/{r.json()['id']}/status", json={"status": "bogus"}).status_code == 422
    listed = client.get("/api/applications", params={"status": "applied"}).json()
    assert any(a["company_name"] == "Offline Startup" for a in listed["items"])
    assert client.delete(f"/api/applications/{r.json()['id']}").status_code == 204


def test_resume_uploads_validated_and_versioned(client):
    bad = client.post("/api/resumes", files={"file": ("cv.pdf", b"not really a pdf", "application/pdf")})
    assert bad.status_code == 422
    exe = client.post("/api/resumes", files={"file": ("cv.exe", b"MZ....", "application/octet-stream")})
    assert exe.status_code == 422
    big = client.post("/api/resumes", files={"file": ("big.pdf", PDF + b"0" * (11 * 1024 * 1024), "application/pdf")})
    assert big.status_code == 422
    a = client.post("/api/resumes", files={"file": ("cv.pdf", PDF, "application/pdf")}, data={"name": "Same name"}).json()
    b = client.post("/api/resumes", files={"file": ("cv.pdf", PDF, "application/pdf")}, data={"name": "Same name"}).json()
    assert a["id"] != b["id"]  # never overwrites an older version
    dl = client.get(f"/api/resumes/{a['id']}/download")
    assert dl.status_code == 200 and dl.content == PDF
    assert client.patch(f"/api/resumes/{a['id']}", json={"notes": "For analytics roles"}).json()["notes"] == "For analytics roles"
    assert client.delete(f"/api/resumes/{b['id']}").status_code == 204
    assert client.get(f"/api/resumes/{b['id']}/download").status_code == 404


def test_saved_searches_crud(client):
    s = client.post("/api/saved-searches", json={"name": "PA India", "query": "Product Analyst",
                                                  "filters": {"region": "india"}, "auto_refresh": True})
    assert s.status_code == 201, s.text
    sid = s.json()["id"]
    r = client.patch(f"/api/saved-searches/{sid}", json={"name": "PA – India"})
    assert r.json()["name"] == "PA – India"
    assert any(x["id"] == sid for x in client.get("/api/saved-searches").json())
    assert client.delete(f"/api/saved-searches/{sid}").status_code == 204


def test_errors_and_auth(client, monkeypatch):
    assert client.get("/api/opportunities/999999").status_code == 404
    assert client.get("/api/companies/999999").status_code == 404
    assert client.post("/api/search", json={"query": ""}).status_code == 422
    from app.config import get_settings
    monkeypatch.setattr(get_settings(), "cron_secret", "cron-xyz")
    assert client.post("/api/monitoring/run").status_code == 401
    assert client.post("/api/monitoring/run", headers={"X-Cron-Secret": "wrong"}).status_code == 401
    monkeypatch.setattr(get_settings(), "app_access_token", "s3cret")
    assert client.get("/api/dashboard").status_code == 401
    assert client.get("/api/dashboard", headers={"Authorization": "Bearer s3cret"}).status_code == 200
    assert client.get("/api/health").status_code == 200  # health stays public


def test_supabase_storage_backend(client, monkeypatch):
    from app.config import get_settings
    s = get_settings()
    monkeypatch.setattr(s, "supabase_url", "https://proj.supabase.co")
    monkeypatch.setattr(s, "supabase_service_key", "sb_secret_test")
    stored = {}

    def put(request):
        assert request.headers["apikey"] == "sb_secret_test" and "authorization" not in request.headers
        stored[request.url.path] = request.content
        return httpx.Response(200, json={"Key": "ok"})

    with respx.mock(assert_all_called=False) as mock:
        mock.post(re.compile(r"https://proj\.supabase\.co/storage/v1/object/resumes/.*")).mock(side_effect=put)
        mock.get(re.compile(r"https://proj\.supabase\.co/storage/v1/object/resumes/.*")).mock(
            side_effect=lambda req: httpx.Response(200, content=stored[req.url.path]))
        up = client.post("/api/resumes", files={"file": ("cv.pdf", PDF, "application/pdf")})
        assert up.status_code == 201, up.text
        assert len(stored) == 1
        dl = client.get(f"/api/resumes/{up.json()['id']}/download")
        assert dl.status_code == 200 and dl.content == PDF
