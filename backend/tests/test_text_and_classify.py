from app.services.ats_detect import detect_ats
from app.services.classify import classify_experience, classify_opportunity_type, classify_region, parse_salary_text
from app.services.role_expansion import TitleMatcher, parse_query
from app.services.text import extract_sections, html_to_text, normalize_title, parse_datetime, sanitize_html


def test_role_expansion_product_analyst():
    p = parse_query("Product Analyst")
    kws = p.display_keywords
    assert kws[0] == "Product Analyst"
    for expected in ["Associate Product Analyst", "Growth Analyst", "Product Insights Analyst", "Product Operations Analyst"]:
        assert expected in kws
    m = TitleMatcher(p)
    assert m.score("Senior Product Analyst (m/w/d)")[0] == 100
    assert m.score("Growth Analyst, Monetization")[0] > 0
    assert m.score("Analyst, Product")[0] > 0  # token match in any order
    assert m.score("Product Manager")[0] == 0
    assert m.score("Software Engineer")[0] == 0


def test_type_words_are_parsed():
    p = parse_query("Management Intern")
    assert p.type_hint == "internship" and p.role == "management"
    p = parse_query("Live Projects")
    assert p.type_hint == "live_project" and p.role == ""
    assert TitleMatcher(p).score("Anything")[0] > 0  # pure type query: type filter decides
    p = parse_query("Project Manager")
    assert p.type_hint is None and p.role == "project manager"


def test_unknown_role_still_expands():
    p = parse_query("Supply Chain Analyst")
    assert "junior supply chain analyst" in p.keywords
    assert TitleMatcher(p).score("Senior Supply Chain Analyst")[0] == 100


def test_classify_types_and_levels():
    assert classify_opportunity_type("Product Analyst Intern") == "internship"
    assert classify_opportunity_type("Internal Audit Manager") == "full_time"
    assert classify_opportunity_type("Software Engineering Apprentice") == "apprenticeship"
    assert classify_opportunity_type("Graduate Programme 2027 - Finance") == "graduate_programme"
    assert classify_opportunity_type("Research Scientist, NLP") == "research"
    assert classify_opportunity_type("UX Researcher") == "full_time"
    assert classify_opportunity_type("Data Analyst", "Contract") == "contract"
    assert classify_opportunity_type("Data Analyst", "Part-time") == "part_time"
    assert classify_experience("Senior Data Analyst")[0] == "experienced"
    assert classify_experience("Associate Product Manager")[0] == "entry"
    assert classify_experience("Data Analyst", "Requires 5+ years of experience in SQL")[0] == "experienced"
    assert classify_experience("Data Analyst")[0] == "not_specified"


def test_region_and_salary():
    assert classify_region("Bengaluru, Karnataka") == "india"
    assert classify_region("Remote — India") == "india"
    assert classify_region("London, UK") == "international"
    assert classify_region(None) == "unknown"
    assert parse_salary_text("$90k - $120k") == (90000, 120000, "USD")
    assert parse_salary_text("₹25,000 / month")[2] == "INR"
    assert parse_salary_text(None) == (None, None, None)


def test_html_helpers():
    raw = "<h3>Responsibilities</h3><ul><li>Build dashboards</li><li>Own metrics</li></ul><h3>Requirements</h3><ul><li>Strong SQL</li></ul><script>alert(1)</script>"
    text = html_to_text(raw)
    assert "Build dashboards" in text and "alert" not in text
    sections = extract_sections(text)
    assert sections["responsibilities"] == ["Build dashboards", "Own metrics"]
    assert sections["qualifications"] == ["Strong SQL"]
    safe = sanitize_html('<p onclick="x()">Hi <a href="javascript:evil()">x</a> <a href="https://ok.example">y</a></p><img src=x onerror=1>')
    assert "onclick" not in safe and "javascript" not in safe and "<img" not in safe and 'href="https://ok.example"' in safe
    assert html_to_text("&lt;p&gt;Escaped &amp;amp; text&lt;/p&gt;") == "Escaped & text"
    assert normalize_title("Data Analyst (m/w/d)") == "data analyst"
    assert parse_datetime(1796896520).year == 2026
    assert parse_datetime(1788199939703).year == 2026
    assert parse_datetime("2026-11-10T04:49:33-05:00").hour == 9


def test_detect_ats():
    assert detect_ats("https://boards.greenhouse.io/airbnb/jobs/123") == ("greenhouse", "airbnb")
    assert detect_ats("https://job-boards.eu.greenhouse.io/groww/jobs/4970739101") == ("greenhouse", "groww")
    assert detect_ats("https://boards.greenhouse.io/embed/job_board?for=stripe") == ("greenhouse", "stripe")
    assert detect_ats("https://jobs.lever.co/palantir/abc") == ("lever", "palantir")
    assert detect_ats("https://jobs.ashbyhq.com/notion") == ("ashby", "notion")
    assert detect_ats("https://apply.workable.com/huggingface/j/ABC/") == ("workable", "huggingface")
    assert detect_ats("https://careers.smartrecruiters.com/BoschGroup") == ("smartrecruiters", "BoschGroup")
    assert detect_ats("https://acme.recruitee.com/o/analyst") == ("recruitee", "acme")
    assert detect_ats("https://www.linkedin.com/jobs/view/1") is None
    assert detect_ats(None) is None
