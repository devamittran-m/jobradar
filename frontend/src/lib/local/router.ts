/**
 * Browser implementation of the Job Radar REST API. `handle()` takes the same method/path/body the
 * FastAPI backend accepts and returns the same JSON shapes, so the UI works unchanged.
 */
import {
  db, fileStore, newId, remove, touch,
  type Application, type AppEvent, type Company, type Doc, type Opportunity, type SavedSearch, type SearchRun,
} from "./store";
import { sourceInfo, sourceKind, sourceName, checkUrl, makeCtx, SEARCHABLE, type NormalizedJob } from "./sources";
import { displayKeywords, parseQuery } from "./roles";
import {
  applyCareersUrl, companyToRef, detectAts, findCompanyByName, ingestJob, newCompany, probeAtsBoards, refreshCompanyCounts, takeSnapshot,
} from "./domain";
import { createSearchRun, isRunning, refreshCompany, startSearch } from "./search";
import { normalizeText, nowIso, stableHash, todayStr } from "./text";
import { syncFiles } from "./sync";

export class LocalApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
const fail = (status: number, msg: string): never => {
  throw new LocalApiError(status, msg);
};
const need = <T>(v: T | undefined | null, what: string): T => (v === undefined || v === null ? fail(404, `${what} not found`) : v);

const STATUSES = ["discovered", "saved", "shortlisted", "prepared", "applied", "assessment", "interview_scheduled", "interview_completed", "offer", "rejected", "withdrawn", "no_response"];
const SUBMITTED = new Set(["applied", "assessment", "interview_scheduled", "interview_completed", "offer", "rejected", "no_response"]);
const TYPES = ["full_time", "part_time", "internship", "live_project", "apprenticeship", "graduate_programme", "research", "contract"];

// ---------------------------------------------------------------- serializers
const appByOpp = () => {
  const m = new Map<number, number>();
  for (const a of Object.values(db.applications)) if (a.opportunity_id) m.set(a.opportunity_id, a.id);
  return m;
};

function card(o: Opportunity, apps = appByOpp(), extra: Record<string, unknown> = {}) {
  return {
    id: o.id, title: o.title, company_id: o.company_id, company_name: o.company_name, logo_url: o.logo_url, location: o.location, region: o.region,
    is_remote: o.is_remote, workplace_type: o.workplace_type, opportunity_type: o.opportunity_type, employment_type: o.employment_type,
    experience_level: o.experience_level, salary_text: o.salary_text, salary_min: o.salary_min, salary_max: o.salary_max,
    salary_currency: o.salary_currency, salary_period: o.salary_period, pay_status: o.pay_status, posted_at: o.posted_at, deadline: o.deadline,
    source: o.source, listing_url: o.listing_url, apply_url: o.apply_url, status: o.status, industry: o.industry, department: o.department,
    is_shortlisted: o.is_shortlisted, is_saved: !!o.saved_at, application_id: apps.get(o.id) ?? null, last_verified_at: o.last_verified_at,
    first_seen_at: o.first_seen_at, ...extra,
  };
}

function companyBrief(c: Company) {
  return {
    id: c.id, name: c.name, slug: c.slug, logo_url: c.logo_url, industry: c.industry, careers_url: c.careers_url, website: c.website,
    ats_platform: c.ats_platform, active_vacancies: c.active_vacancies, last_checked_at: c.last_checked_at, is_tracked: c.is_tracked,
    india_presence: c.india_presence,
  };
}
function companyOut(c: Company) {
  const saved = Object.values(db.opportunities).filter((o) => o.company_id === c.id && o.saved_at).length;
  const apps = Object.values(db.applications).filter((a) => a.company_id === c.id).length;
  return {
    ...companyBrief(c), linkedin_url: c.linkedin_url, domain: c.domain, headquarters: c.headquarters, locations: c.locations,
    description: c.description, ats_token: c.ats_token, discovered_via: c.discovered_via, notes: c.notes, created_at: c.created_at,
    saved_count: saved, application_count: apps,
  };
}

function oppDetail(o: Opportunity) {
  const snaps = Object.values(db.snapshots).filter((s) => s.opportunity_id === o.id).sort((a, b) => b.captured_at.localeCompare(a.captured_at)).slice(0, 10);
  const c = o.company_id ? db.companies[o.company_id] : null;
  return {
    ...card(o), description_html: o.description_html, description_text: o.description_text, responsibilities: o.responsibilities,
    qualifications: o.qualifications, preferred_skills: o.preferred_skills, tags: o.tags, experience_text: o.experience_text,
    careers_url: o.careers_url, listing_url_ok: o.listing_url_ok, apply_url_ok: o.apply_url_ok, details_fetched: o.details_fetched,
    removed_at: o.removed_at, notes: o.notes, saved_at: o.saved_at, sources: o.sources, company: c ? companyBrief(c) : null,
    snapshots: snaps.map(({ id, reason, captured_at, data }) => ({ id, reason, captured_at, data })),
  };
}

const eventOut = (e: AppEvent) => ({ id: e.id, application_id: e.application_id, kind: e.kind, title: e.title, scheduled_at: e.scheduled_at, completed: e.completed, notes: e.notes });
const eventsOf = (id: number) => Object.values(db.events).filter((e) => e.application_id === id).sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));

function appOut(a: Application) {
  const cutoff = new Date(Date.now() - 12 * 3600_000).toISOString();
  const next = eventsOf(a.id).find((e) => !e.completed && e.scheduled_at >= cutoff);
  return {
    ...a, resume_name: a.resume_id ? db.docs[a.resume_id]?.name ?? null : null,
    cover_letter_name: a.cover_letter_id ? db.docs[a.cover_letter_id]?.name ?? null : null, next_event: next ? eventOut(next) : null,
  };
}
function appDetail(a: Application) {
  const history = Object.values(db.history).filter((h) => h.application_id === a.id).sort((x, y) => x.changed_at.localeCompare(y.changed_at));
  const snap = Object.values(db.snapshots).filter((s) => s.application_id === a.id).sort((x, y) => y.captured_at.localeCompare(x.captured_at))[0];
  return {
    ...appOut(a), history: history.map(({ id, from_status, to_status, note, changed_at }) => ({ id, from_status, to_status, note, changed_at })),
    events: eventsOf(a.id).map(eventOut), snapshot: snap ? { id: snap.id, reason: snap.reason, captured_at: snap.captured_at, data: snap.data } : null,
    company_logo_url: a.company_id ? db.companies[a.company_id]?.logo_url ?? null : null,
  };
}

function runOut(r: SearchRun) {
  const stale = ["pending", "running"].includes(r.status) && !isRunning(r.id) && Date.now() - new Date(r.started_at).getTime() > 24 * 3600_000;
  return {
    ...r, status: stale ? "interrupted" : r.status,
    source_runs: r.source_runs.map((sr) => ({ ...sr, name: sourceName(sr.source), kind: sourceKind(sr.source) })),
    results_available: (db.results[r.id]?.length ?? 0) > 0 || r.unique_results === 0,
  };
}
function savedOut(s: SavedSearch) {
  const last = Object.values(db.runs).filter((r) => r.saved_search_id === s.id).sort((a, b) => b.started_at.localeCompare(a.started_at))[0];
  return { ...s, last_search_id: last?.id ?? null };
}
const docOut = (d: Doc) => ({
  id: d.id, name: d.name, notes: d.notes, original_filename: d.original_filename, content_type: d.content_type, size_bytes: d.size_bytes,
  storage_backend: d.remote_path ? "github" : "browser", created_at: d.created_at,
  application_count: Object.values(db.applications).filter((a) => (d.kind === "resumes" ? a.resume_id : a.cover_letter_id) === d.id).length,
});

// ---------------------------------------------------------------- filtering
type Q = URLSearchParams;
const int = (q: Q, k: string, def: number, max = 500) => Math.min(max, Math.max(1, parseInt(q.get(k) || "", 10) || def));
const bool = (q: Q, k: string) => (q.get(k) === null ? null : q.get(k) === "true");

function filterOpps(list: Opportunity[], q: Q, defaultStatus: string | null = "active") {
  const status = q.get("status") ?? defaultStatus;
  const text = q.get("q");
  const loc = q.get("location")?.toLowerCase();
  const region = q.get("region");
  const exp = q.getAll("experience");
  const types = q.getAll("types");
  const companyId = q.get("company_id") ? Number(q.get("company_id")) : null;
  const company = q.get("company")?.toLowerCase();
  const industry = q.get("industry")?.toLowerCase();
  const days = q.get("posted_within_days") ? Number(q.get("posted_within_days")) : null;
  const deadline = q.get("deadline_before");
  const pay = q.get("pay");
  const sources = q.getAll("sources");
  const nt = text ? normalizeText(text) : "";
  const since = days ? new Date(Date.now() - days * 86400_000).toISOString() : null;
  return list.filter((o) => {
    if (status && status !== "all" && o.status !== status) return false;
    if (text && !(o.normalized_title.includes(nt) || o.company_name.toLowerCase().includes(text.toLowerCase()))) return false;
    if (loc && !(o.location || "").toLowerCase().includes(loc)) return false;
    if (region === "remote" && !o.is_remote) return false;
    if ((region === "india" || region === "international") && o.region !== region) return false;
    if (exp.length && !exp.includes(o.experience_level)) return false;
    if (types.length && !types.includes(o.opportunity_type)) return false;
    if (companyId ? o.company_id !== companyId : company && !o.company_name.toLowerCase().includes(company)) return false;
    if (industry && !(o.industry || "").toLowerCase().includes(industry)) return false;
    if (since && (o.posted_at || o.first_seen_at) < since) return false;
    if (deadline && !(o.deadline && o.deadline.slice(0, 10) <= deadline)) return false;
    if (pay === "paid" && o.pay_status !== "paid") return false;
    if (pay === "unpaid" && o.pay_status !== "unpaid") return false;
    if (pay === "disclosed" && !(o.salary_text || o.salary_min)) return false;
    if (sources.length && !sources.includes(o.source)) return false;
    if (bool(q, "saved") === true && !o.saved_at) return false;
    if (bool(q, "shortlisted") === true && !o.is_shortlisted) return false;
    return true;
  });
}

const posted = (o: Opportunity) => o.posted_at || o.first_seen_at;
function sortOpps(list: Opportunity[], sort: string | null, score?: Map<number, number>) {
  const by: Record<string, (a: Opportunity, b: Opportunity) => number> = {
    newest: (a, b) => posted(b).localeCompare(posted(a)) || b.id - a.id,
    company: (a, b) => a.company_name.localeCompare(b.company_name) || a.title.localeCompare(b.title),
    deadline: (a, b) => (a.deadline ? 0 : 1) - (b.deadline ? 0 : 1) || (a.deadline || "").localeCompare(b.deadline || ""),
    salary: (a, b) => (a.salary_max === null ? 1 : 0) - (b.salary_max === null ? 1 : 0) || (b.salary_max || 0) - (a.salary_max || 0),
  };
  const fn = (sort && by[sort]) || (score ? (a: Opportunity, b: Opportunity) => (score.get(b.id) || 0) - (score.get(a.id) || 0) || posted(b).localeCompare(posted(a)) : by.newest);
  return [...list].sort(fn);
}

function page<T>(items: T[], q: Q, defSize = 30, maxSize = 100) {
  const p = int(q, "page", 1, 100000);
  const size = int(q, "page_size", defSize, maxSize);
  return { items: items.slice((p - 1) * size, p * size), total: items.length, page: p, page_size: size };
}

// ---------------------------------------------------------------- applications helpers
function setStatus(a: Application, status: string, note: string | null = null) {
  const hasHistory = Object.values(db.history).some((h) => h.application_id === a.id);
  if (a.status === status && hasHistory) return;
  const now = nowIso();
  const h = { id: newId(), application_id: a.id, from_status: hasHistory ? a.status : null, to_status: status, note, changed_at: now, updated_at: now };
  db.history[h.id] = h;
  a.status = status;
  const today = todayStr();
  if (status === "applied" && !a.date_applied) a.date_applied = today;
  if ((status === "saved" || status === "shortlisted") && !a.date_saved) a.date_saved = today;
  if (["assessment", "interview_scheduled", "interview_completed", "offer"].includes(status)) a.callback_received = true;
  if (a.opportunity_id && status === "shortlisted" && db.opportunities[a.opportunity_id]) {
    db.opportunities[a.opportunity_id].is_shortlisted = true;
    db.opportunities[a.opportunity_id].updated_at = now;
  }
  a.updated_at = now;
}

const APP_FIELDS = ["company_name", "job_title", "opportunity_type", "location", "listing_url", "apply_url", "date_discovered", "date_saved", "date_applied",
  "follow_up_date", "resume_id", "cover_letter_id", "recruiter_name", "recruiter_email", "recruiter_contact", "callback_received", "rejection_reason",
  "offer_details", "notes"] as const;

function cleanUrl(v: unknown): string | null {
  if (typeof v !== "string" || !v.trim()) return null;
  const s = v.trim();
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
}
function validateApp(body: Record<string, unknown>) {
  for (const k of ["listing_url", "apply_url"]) if (k in body) body[k] = cleanUrl(body[k]);
  if (body.recruiter_email === "") body.recruiter_email = null;
  if (body.recruiter_email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(body.recruiter_email))) fail(422, "recruiter_email: not a valid e-mail address");
  if (body.opportunity_type && !TYPES.includes(String(body.opportunity_type))) fail(422, "opportunity_type: invalid value");
  for (const k of ["resume_id", "cover_letter_id"] as const) {
    if (body[k] !== undefined && body[k] !== null && !db.docs[Number(body[k])]) fail(422, `${k === "resume_id" ? "Resume" : "Cover letter"} not found`);
  }
}

function makeOpportunityFromClip(b: Record<string, unknown>): Opportunity {
  const title = String(b.title || "").trim();
  const company = String(b.company_name || "").trim();
  if (!title || !company) fail(422, "Title and company are required.");
  const url = cleanUrl(b.listing_url);
  const desc = typeof b.description === "string" ? b.description : null;
  const job: NormalizedJob = {
    source: "manual", external_id: stableHash(url || `${company}|${title}|${b.location || ""}`), title, company_name: company, listing_url: url,
    apply_url: cleanUrl(b.apply_url) || url, location: (b.location as string) || null, description_text: desc,
    description_html: desc ? desc.split(/\n{2,}/).map((p) => `<p>${p.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c]!).replace(/\n/g, "<br>")}</p>`).join("") : null,
    salary_text: (b.salary_text as string) || null, posted_at: (b.posted_at as string) || null, deadline: (b.deadline as string) || null,
    employment_type: (b.employment_type as string) || null, details_complete: !!desc,
  };
  const out = ingestJob(job, { name: company });
  if (b.site) out.opportunity.tags = Array.from(new Set([...(out.opportunity.tags || []), String(b.site)]));
  out.opportunity.updated_at = nowIso();
  return out.opportunity;
}

function saveOpp(o: Opportunity) {
  if (!o.saved_at) {
    o.saved_at = nowIso();
    takeSnapshot(o, "saved");
  }
  o.updated_at = nowIso();
}

// ---------------------------------------------------------------- documents
const ALLOWED: Record<string, string> = { ".pdf": "application/pdf", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
async function uploadDoc(kind: Doc["kind"], form: FormData) {
  const file = form.get("file");
  if (!(file instanceof Blob)) fail(422, "No file uploaded.");
  const f = file as File;
  const name = f.name || "file";
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".")).toLowerCase() : "";
  if (!ALLOWED[ext]) fail(422, "Only PDF and DOCX files are allowed.");
  if (f.size === 0) fail(422, "The file is empty.");
  if (f.size > 10 * 1024 * 1024) fail(422, "File is larger than 10 MB.");
  const head = new Uint8Array(await f.slice(0, 5).arrayBuffer());
  if (ext === ".pdf" && String.fromCharCode(...head.slice(0, 4)) !== "%PDF") fail(422, "The file does not look like a valid PDF.");
  if (ext === ".docx" && !(head[0] === 0x50 && head[1] === 0x4b && head[2] === 3 && head[3] === 4)) fail(422, "The file does not look like a valid DOCX.");
  const now = nowIso();
  const display = String(form.get("name") || "").trim() || name.replace(/\.[^.]+$/, "");
  const d: Doc = {
    id: newId(), kind, name: display.slice(0, 255), notes: (form.get("notes") as string) || null, original_filename: name.slice(0, 255),
    content_type: ALLOWED[ext], size_bytes: f.size, remote_path: null, created_at: now, updated_at: now,
  };
  await fileStore.put(d.id, new Blob([await f.arrayBuffer()], { type: ALLOWED[ext] }));
  db.docs[d.id] = d;
  touch();
  syncFiles().catch(() => {});
  return docOut(d);
}

// ---------------------------------------------------------------- dashboard
function dashboard() {
  const apps = Object.values(db.applications);
  const opps = Object.values(db.opportunities);
  const byStatus: Record<string, number> = {};
  for (const a of apps) byStatus[a.status] = (byStatus[a.status] || 0) + 1;
  const ever = (st: string[]) => new Set(Object.values(db.history).filter((h) => st.includes(h.to_status) && db.applications[h.application_id]).map((h) => h.application_id)).size;
  const now = new Date();
  const nowS = now.toISOString();
  const weekAgo = new Date(now.getTime() - 7 * 86400_000).toISOString();
  const active = opps.filter((o) => o.status === "active");
  const events = Object.values(db.events).filter((e) => db.applications[e.application_id]);
  const metrics = {
    active_opportunities: active.length,
    new_this_week: active.filter((o) => o.first_seen_at >= weekAgo).length,
    companies: Object.keys(db.companies).length,
    companies_hiring: Object.values(db.companies).filter((c) => c.active_vacancies > 0).length,
    saved: opps.filter((o) => o.saved_at).length,
    shortlisted: opps.filter((o) => o.is_shortlisted).length,
    applications_total: apps.length,
    applications_submitted: apps.filter((a) => SUBMITTED.has(a.status)).length,
    assessments: ever(["assessment"]),
    interviews_scheduled: events.filter((e) => e.kind === "interview" && !e.completed && e.scheduled_at >= nowS).length,
    interviews_total: ever(["interview_scheduled", "interview_completed"]),
    offers: byStatus.offer || 0,
    rejections: byStatus.rejected || 0,
    searches_run: Object.keys(db.runs).length,
    unread_notifications: Object.values(db.notifications).filter((n) => !n.is_read).length,
  };
  const typeCounts: Record<string, number> = {};
  for (const o of active) typeCounts[o.opportunity_type] = (typeCounts[o.opportunity_type] || 0) + 1;
  const in7 = new Date(now.getTime() + 7 * 86400_000);
  const in7s = `${in7.getFullYear()}-${String(in7.getMonth() + 1).padStart(2, "0")}-${String(in7.getDate()).padStart(2, "0")}`;
  const cutoff = new Date(now.getTime() - 12 * 3600_000).toISOString();
  const weeks = [];
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7) - 49);
  for (let i = 0; i < 8; i++) {
    const ws = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i * 7);
    const we = new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + 7);
    const f = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    weeks.push({ week: f(ws), applied: apps.filter((a) => a.date_applied && a.date_applied >= f(ws) && a.date_applied < f(we)).length });
  }
  const apMap = appByOpp();
  return {
    metrics,
    status_breakdown: STATUSES.map((s) => ({ status: s, count: byStatus[s] || 0 })),
    type_breakdown: Object.entries(typeCounts).map(([type, count]) => ({ type, count })),
    applications_per_week: weeks,
    recent_applications: [...apps].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 6).map(appOut),
    upcoming_events: events.filter((e) => !e.completed && e.scheduled_at >= cutoff).sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at)).slice(0, 8)
      .map((e) => ({ ...eventOut(e), company_name: db.applications[e.application_id].company_name, job_title: db.applications[e.application_id].job_title })),
    follow_ups_due: apps.filter((a) => a.follow_up_date && a.follow_up_date <= in7s && !["offer", "rejected", "withdrawn"].includes(a.status))
      .sort((a, b) => a.follow_up_date!.localeCompare(b.follow_up_date!)).slice(0, 8).map(appOut),
    recent_saved: opps.filter((o) => o.saved_at).sort((a, b) => b.saved_at!.localeCompare(a.saved_at!)).slice(0, 6).map((o) => card(o, apMap)),
    recently_discovered: active.sort((a, b) => b.first_seen_at.localeCompare(a.first_seen_at) || posted(b).localeCompare(posted(a))).slice(0, 8).map((o) => card(o, apMap)),
  };
}

// ---------------------------------------------------------------- settings
const DEFAULT_PREFS = { default_region: null, default_location: null, default_sources: null, notify_new_opportunities: true, email_notifications: false, display_name: null };
let integrationInfo: () => Record<string, unknown> = () => ({});
export function setIntegrationInfo(fn: () => Record<string, unknown>) {
  integrationInfo = fn;
}

// ---------------------------------------------------------------- router
type Body = Record<string, any> | FormData | null;

export async function handle(method: string, url: string, body: Body): Promise<unknown> {
  const u = new URL(url, "http://local");
  const q = u.searchParams;
  const p = u.pathname.replace(/\/+$/, "").split("/").filter(Boolean);
  const b = (body && !(body instanceof FormData) ? body : {}) as Record<string, any>;
  const id = (i: number) => {
    const n = Number(p[i]);
    return Number.isFinite(n) ? n : fail(404, "Not found");
  };
  const M = method.toUpperCase();
  const [a0, a1, a2, a3] = p;

  // ---- system
  if (a0 === "health") return { status: "ok", database: "ok", database_engine: "browser", auth_required: false };
  if (a0 === "auth") return { auth_required: false, valid: true };
  if (a0 === "sources") return sourceInfo();
  if (a0 === "settings") {
    if (M === "PUT") {
      for (const [k, v] of Object.entries(b)) if (k in DEFAULT_PREFS) db.settings.values[k] = v;
      db.settings.updated_at = nowIso();
      touch();
    }
    const preferences = { ...DEFAULT_PREFS, ...db.settings.values };
    return M === "PUT" ? { preferences } : { preferences, integrations: integrationInfo(), sources: sourceInfo() };
  }
  if (a0 === "notifications") {
    const all = Object.values(db.notifications).sort((x, y) => y.created_at.localeCompare(x.created_at));
    if (a1 === "read-all" && M === "POST") {
      for (const n of all) if (!n.is_read) Object.assign(n, { is_read: true, updated_at: nowIso() });
      touch();
      return undefined;
    }
    if (a1 && a2 === "read") {
      const n = need(db.notifications[id(1)], "Notification");
      Object.assign(n, { is_read: true, updated_at: nowIso() });
      touch();
      return n;
    }
    return (q.get("unread") === "true" ? all.filter((n) => !n.is_read) : all).slice(0, int(q, "limit", 50, 200));
  }
  if (a0 === "dashboard") return dashboard();

  // ---- search
  if (a0 === "search" && a1 === "expand") {
    const parsed = parseQuery(q.get("q") || "");
    return { query: parsed.original, role: parsed.role, type_hint: parsed.type_hint, keywords: displayKeywords(parsed) };
  }
  if (a0 === "search" && !a1 && M === "POST") {
    const query = String(b.query || "").trim();
    if (!query) fail(422, "query: must not be empty");
    const filters: Record<string, unknown> = Object.fromEntries(Object.entries(b.filters || {}).filter(([, v]) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && !v.length)));
    const parsed = parseQuery(query);
    if (parsed.type_hint && !filters.types) filters.types = [parsed.type_hint];
    const unknown = (b.sources || []).filter((s: string) => !SEARCHABLE[s]);
    if (unknown.length) fail(422, `Unknown sources: ${unknown.join(", ")}`);
    const run = createSearchRun(query, filters, b.sources, b.saved_search_id ?? null);
    startSearch(run.id);
    return runOut(run);
  }
  if (a0 === "search" && a1) {
    const run = need(db.runs[id(1)], "Search");
    if (a2 !== "results") return runOut(run);
    const res = db.results[run.id] || [];
    const score = new Map(res.map((r) => [r.opportunity_id, r.score]));
    const isNew = new Map(res.map((r) => [r.opportunity_id, r.is_new]));
    const opps = res.map((r) => db.opportunities[r.opportunity_id]).filter(Boolean);
    const sorted = sortOpps(filterOpps(opps, q, null), q.get("sort") === "relevance" ? null : q.get("sort"), score);
    const pg = page(sorted, q);
    const ap = appByOpp();
    return { ...pg, items: pg.items.map((o) => card(o, ap, { score: score.get(o.id) ?? null, is_new: isNew.get(o.id) ?? null })) };
  }
  if (a0 === "search-history") {
    if (M === "DELETE" && !a1) {
      for (const rid of Object.keys(db.runs).map(Number)) {
        remove("runs", rid);
        delete db.results[rid];
      }
      touch();
      return undefined;
    }
    if (M === "DELETE") {
      const rid = need(db.runs[id(1)], "Search").id;
      remove("runs", rid);
      delete db.results[rid];
      touch();
      return undefined;
    }
    if (a2 === "repeat") {
      const old = need(db.runs[id(1)], "Search");
      const run = createSearchRun(old.query, old.filters, old.sources, old.saved_search_id);
      startSearch(run.id);
      return runOut(run);
    }
    const text = q.get("q")?.toLowerCase();
    const runs = Object.values(db.runs).filter((r) => !text || r.query.toLowerCase().includes(text)).sort((x, y) => y.started_at.localeCompare(x.started_at));
    const pg = page(runs, q, 20);
    return { ...pg, items: pg.items.map(runOut) };
  }
  if (a0 === "saved-searches") {
    if (!a1 && M === "GET") return Object.values(db.savedSearches).sort((x, y) => y.created_at.localeCompare(x.created_at)).map(savedOut);
    if (!a1 && M === "POST") {
      if (!String(b.name || "").trim() || !String(b.query || "").trim()) fail(422, "name and query are required");
      const now = nowIso();
      const s: SavedSearch = {
        id: newId(), name: String(b.name).trim().slice(0, 255), query: String(b.query).trim(), filters: b.filters || {}, sources: b.sources ?? null,
        auto_refresh: b.auto_refresh ?? true, notify: b.notify ?? true, last_run_at: null, last_result_count: null, created_at: now, updated_at: now,
      };
      db.savedSearches[s.id] = s;
      touch();
      return savedOut(s);
    }
    const s = need(db.savedSearches[id(1)], "Saved search");
    if (a2 === "run") {
      const run = createSearchRun(s.query, s.filters, s.sources, s.id);
      startSearch(run.id);
      return runOut(run);
    }
    if (M === "DELETE") {
      remove("savedSearches", s.id);
      touch();
      return undefined;
    }
    if (M === "PATCH") {
      for (const k of ["name", "query", "filters", "sources", "auto_refresh", "notify"] as const) if (k in b) (s as any)[k] = b[k];
      s.updated_at = nowIso();
      touch();
      return savedOut(s);
    }
  }

  // ---- opportunities
  if (a0 === "opportunities" && !a1) {
    if (M === "POST") {
      const o = makeOpportunityFromClip(b);
      if (b.save !== false) saveOpp(o);
      touch();
      return oppDetail(o);
    }
    const list = sortOpps(filterOpps(Object.values(db.opportunities), q), q.get("sort"));
    const pg = page(list, q);
    const ap = appByOpp();
    return { ...pg, items: pg.items.map((o) => card(o, ap)) };
  }
  if (a0 === "opportunities" && a1 === "facets") {
    const count = (f: (o: Opportunity) => string | null) => {
      const m = new Map<string, number>();
      for (const o of Object.values(db.opportunities)) if (o.status === "active") { const v = f(o); if (v) m.set(v, (m.get(v) || 0) + 1); }
      return [...m.entries()].sort((x, y) => y[1] - x[1]).map(([value, count]) => ({ value, count }));
    };
    return { sources: count((o) => o.source), industries: count((o) => o.industry).slice(0, 40), types: count((o) => o.opportunity_type) };
  }
  if (a0 === "opportunities") {
    const o = need(db.opportunities[id(1)], "Opportunity");
    if (!a2 && M === "GET") return oppDetail(o);
    if (!a2 && M === "PATCH") {
      if ("notes" in b) o.notes = b.notes;
      if ("is_shortlisted" in b) o.is_shortlisted = !!b.is_shortlisted;
      if (b.is_shortlisted && !o.saved_at) saveOpp(o);
      o.updated_at = nowIso();
      touch();
      return oppDetail(o);
    }
    if (a2 === "save" && M === "POST") {
      saveOpp(o);
      if (b.shortlist) o.is_shortlisted = true;
      touch();
      return oppDetail(o);
    }
    if (a2 === "save" && M === "DELETE") {
      o.saved_at = null;
      o.is_shortlisted = false;
      o.updated_at = nowIso();
      touch();
      return oppDetail(o);
    }
    if (a2 === "refresh-details") {
      const adapter = SEARCHABLE[o.source];
      if (adapter && o.external_id) {
        const c = o.company_id ? db.companies[o.company_id] : null;
        try {
          const job = await adapter.fetchJobDetails(makeCtx(null, {}, false), {
            source: o.source, external_id: o.external_id, title: o.title, company_name: o.company_name, listing_url: o.listing_url,
            apply_url: o.apply_url, company: c ? companyToRef(c) : null,
          });
          if (job.details_complete) {
            ingestJob(job, job.company);
            o.details_fetched = true;
            o.updated_at = nowIso();
            touch();
          }
        } catch (e) {
          fail(502, `Could not fetch details from ${o.source}: ${(e as Error).message}`);
        }
      }
      return oppDetail(o);
    }
    if (a2 === "verify-links") {
      const [l, ap] = await Promise.all([checkUrl(o.listing_url), checkUrl(o.apply_url)]);
      o.listing_url_ok = l;
      o.apply_url_ok = ap;
      if (l !== false) o.last_verified_at = nowIso();
      if (l === false && o.status === "active") {
        o.status = "removed";
        o.removed_at = nowIso();
      }
      o.updated_at = nowIso();
      touch();
      return oppDetail(o);
    }
  }
  if (a0 === "saved") {
    const list = filterOpps(Object.values(db.opportunities).filter((o) => o.saved_at), q, "all").sort((x, y) => y.saved_at!.localeCompare(x.saved_at!));
    const pg = page(list, q, 50);
    const ap = appByOpp();
    return { ...pg, items: pg.items.map((o) => card(o, ap)) };
  }

  // ---- companies
  if (a0 === "companies" && !a1 && M === "GET") {
    const text = q.get("q")?.toLowerCase();
    const platform = q.get("platform");
    const industry = q.get("industry");
    const openings = bool(q, "has_openings");
    const tracked = bool(q, "tracked");
    const india = q.get("india") === "true";
    const indiaIds = india ? new Set(Object.values(db.opportunities).filter((o) => o.region === "india").map((o) => o.company_id)) : null;
    let list = Object.values(db.companies).filter((c) => {
      if (text && !(c.name.toLowerCase().includes(text) || (c.industry || "").toLowerCase().includes(text))) return false;
      if (industry && c.industry !== industry) return false;
      if (platform === "none" ? c.ats_platform : platform && c.ats_platform !== platform) return false;
      if (openings === true && !(c.active_vacancies > 0)) return false;
      if (openings === false && c.active_vacancies > 0) return false;
      if (tracked !== null && c.is_tracked !== tracked) return false;
      if (indiaIds && !(c.india_presence || indiaIds.has(c.id))) return false;
      return true;
    });
    const sort = q.get("sort") || "openings";
    const cmp: Record<string, (x: Company, y: Company) => number> = {
      openings: (x, y) => y.active_vacancies - x.active_vacancies || x.name.localeCompare(y.name),
      name: (x, y) => x.name.localeCompare(y.name),
      recent: (x, y) => y.created_at.localeCompare(x.created_at),
      checked: (x, y) => (y.last_checked_at || "").localeCompare(x.last_checked_at || ""),
    };
    list = list.sort(cmp[sort] || cmp.openings);
    const pg = page(list, q, 30, 200);
    return { ...pg, items: pg.items.map(companyBrief) };
  }
  if (a0 === "companies" && a1 === "industries") {
    const m = new Map<string, number>();
    for (const c of Object.values(db.companies)) if (c.industry) m.set(c.industry, (m.get(c.industry) || 0) + 1);
    return [...m.entries()].sort((x, y) => x[0].localeCompare(y[0])).map(([value, count]) => ({ value, count }));
  }
  if (a0 === "companies" && a1 === "probe") return { name: b.name, boards: await probeAtsBoards(String(b.name || "")) };
  if (a0 === "companies" && !a1 && M === "POST") {
    const name = String(b.name || "").trim();
    if (!name) fail(422, "name is required");
    const existing = findCompanyByName(name);
    if (existing) fail(409, `'${existing.name}' is already in the directory (id ${existing.id}).`);
    const c = newCompany({
      name, website: cleanUrl(b.website), linkedin_url: cleanUrl(b.linkedin_url), industry: b.industry || null, headquarters: b.headquarters || null,
      description: b.description || null, notes: b.notes || null, is_tracked: !!b.is_tracked, discovered_via: "manual",
    });
    if (b.careers_url) applyCareersUrl(c, cleanUrl(b.careers_url)!);
    if (!c.ats_platform && b.auto_detect_board !== false) {
      const boards = await probeAtsBoards(name);
      if (boards.length) {
        c.ats_platform = boards[0].platform;
        c.ats_token = boards[0].token;
        c.careers_url = c.careers_url || boards[0].careers_url;
      }
    }
    if (c.ats_platform) {
      const clash = Object.values(db.companies).find((x) => x.ats_platform === c.ats_platform && x.ats_token === c.ats_token);
      if (clash) fail(409, `That careers board already belongs to '${clash.name}' (id ${clash.id}).`);
    }
    db.companies[c.id] = c;
    touch();
    return companyOut(c);
  }
  if (a0 === "companies") {
    const c = need(db.companies[id(1)], "Company");
    if (!a2 && M === "GET") return companyOut(c);
    if (!a2 && M === "PATCH") {
      for (const k of ["name", "website", "linkedin_url", "industry", "headquarters", "description", "notes", "is_tracked", "locations", "domain"] as const) {
        if (k in b) (c as any)[k] = ["website", "linkedin_url"].includes(k) ? cleanUrl(b[k]) : b[k];
      }
      if ("careers_url" in b) {
        if (b.careers_url) {
          const url = cleanUrl(b.careers_url)!;
          const det = detectAts(url);
          if (det) {
            const clash = Object.values(db.companies).find((x) => x.ats_platform === det[0] && x.ats_token === det[1] && x.id !== c.id);
            if (clash) fail(409, `That careers board already belongs to '${clash.name}'.`);
          }
          applyCareersUrl(c, url);
        } else c.careers_url = null;
      }
      c.updated_at = nowIso();
      touch();
      return companyOut(c);
    }
    if (!a2 && M === "DELETE") {
      for (const o of Object.values(db.opportunities)) if (o.company_id === c.id) Object.assign(o, { company_id: null, updated_at: nowIso() });
      for (const a of Object.values(db.applications)) if (a.company_id === c.id) Object.assign(a, { company_id: null, updated_at: nowIso() });
      for (const ch of Object.values(db.checks)) if (ch.company_id === c.id) remove("checks", ch.id);
      remove("companies", c.id);
      touch();
      return undefined;
    }
    if (a2 === "refresh") return refreshCompany(c.id);
    if (a2 === "detect-board") {
      const boards = await probeAtsBoards(c.name);
      const pick = boards.find((x) => {
        const clash = Object.values(db.companies).find((y) => y.ats_platform === x.platform && y.ats_token === x.token);
        return !clash || clash.id === c.id;
      });
      if (!pick) fail(404, "No careers board found on Greenhouse, Lever, Ashby, Workable or SmartRecruiters for this name. You can paste the careers-page URL instead.");
      c.ats_platform = pick!.platform;
      c.ats_token = pick!.token;
      c.careers_url = c.careers_url || pick!.careers_url;
      c.updated_at = nowIso();
      touch();
      return companyOut(c);
    }
    if (a2 === "opportunities") {
      const st = q.get("status") || "active";
      const list = Object.values(db.opportunities).filter((o) => o.company_id === c.id && (st === "all" || o.status === st)).sort((x, y) => posted(y).localeCompare(posted(x)));
      const pg = page(list, q, 50, 200);
      const ap = appByOpp();
      return { ...pg, items: pg.items.map((o) => card(o, ap)) };
    }
    if (a2 === "saved") return Object.values(db.opportunities).filter((o) => o.company_id === c.id && o.saved_at).map((o) => card(o));
    if (a2 === "applications") return Object.values(db.applications).filter((a) => a.company_id === c.id).sort((x, y) => y.created_at.localeCompare(x.created_at)).map(appOut);
    if (a2 === "checks") return Object.values(db.checks).filter((x) => x.company_id === c.id).sort((x, y) => y.checked_at.localeCompare(x.checked_at)).slice(0, 20);
  }

  // ---- applications
  if (a0 === "applications" && a1 === "calendar") {
    const start = q.get("start") || "", end = q.get("end") || "";
    if (!start || !end || end < start) fail(422, "Invalid date range");
    const s = new Date(`${start}T00:00:00`).toISOString(), e = new Date(`${end}T23:59:59.999`).toISOString();
    const items: Record<string, unknown>[] = [];
    for (const ev of Object.values(db.events)) {
      const a = db.applications[ev.application_id];
      if (!a || ev.scheduled_at < s || ev.scheduled_at > e) continue;
      items.push({ date: ev.scheduled_at, kind: ev.kind, title: ev.title || `${ev.kind[0].toUpperCase()}${ev.kind.slice(1)}: ${a.job_title}`, application_id: a.id, opportunity_id: null, company_name: a.company_name, completed: ev.completed, event_id: ev.id });
    }
    for (const a of Object.values(db.applications)) {
      if (a.follow_up_date && a.follow_up_date >= start && a.follow_up_date <= end) items.push({ date: `${a.follow_up_date}T00:00:00`, kind: "follow_up", title: `Follow up: ${a.job_title}`, application_id: a.id, opportunity_id: null, company_name: a.company_name, completed: false, event_id: null });
      if (a.date_applied && a.date_applied >= start && a.date_applied <= end) items.push({ date: `${a.date_applied}T00:00:00`, kind: "applied", title: `Applied: ${a.job_title}`, application_id: a.id, opportunity_id: null, company_name: a.company_name, completed: false, event_id: null });
    }
    const tracked = new Set(Object.values(db.applications).map((a) => a.opportunity_id));
    for (const o of Object.values(db.opportunities)) {
      if (o.deadline && o.deadline >= s && o.deadline <= e && (o.saved_at || tracked.has(o.id))) items.push({ date: o.deadline, kind: "deadline", title: `Deadline: ${o.title}`, application_id: null, opportunity_id: o.id, company_name: o.company_name, completed: false, event_id: null });
    }
    return items.sort((x, y) => String(x.date).localeCompare(String(y.date)));
  }
  if (a0 === "applications" && a1 === "history") {
    return Object.values(db.history).filter((h) => db.applications[h.application_id]).sort((x, y) => y.changed_at.localeCompare(x.changed_at)).slice(0, int(q, "limit", 100))
      .map((h) => ({ id: h.id, from_status: h.from_status, to_status: h.to_status, note: h.note, changed_at: h.changed_at, application_id: h.application_id, job_title: db.applications[h.application_id].job_title, company_name: db.applications[h.application_id].company_name }));
  }
  if (a0 === "applications" && a1 === "events") {
    const ev = need(db.events[id(2)], "Event");
    if (M === "DELETE") {
      remove("events", ev.id);
      touch();
      return undefined;
    }
    for (const k of ["kind", "title", "scheduled_at", "completed", "notes"] as const) if (k in b && (b[k] !== null || k === "title" || k === "notes")) (ev as any)[k] = b[k];
    ev.updated_at = nowIso();
    touch();
    return eventOut(ev);
  }
  if (a0 === "applications" && !a1 && M === "GET") {
    const statuses = q.getAll("status");
    const company = q.get("company")?.toLowerCase();
    const type = q.get("opportunity_type");
    const text = q.get("q")?.toLowerCase();
    const af = q.get("applied_from"), at = q.get("applied_to"), inf = q.get("interview_from"), int2 = q.get("interview_to");
    let ivIds: Set<number> | null = null;
    if (inf || int2) {
      const lo = inf ? new Date(`${inf}T00:00:00`).toISOString() : "", hi = int2 ? new Date(`${int2}T23:59:59.999`).toISOString() : "￿";
      ivIds = new Set(Object.values(db.events).filter((e) => e.kind === "interview" && e.scheduled_at >= lo && e.scheduled_at <= hi).map((e) => e.application_id));
    }
    const list = Object.values(db.applications).filter((a) =>
      (!statuses.length || statuses.includes(a.status)) && (!company || a.company_name.toLowerCase().includes(company)) && (!type || a.opportunity_type === type)
      && (!text || a.job_title.toLowerCase().includes(text) || a.company_name.toLowerCase().includes(text))
      && (!af || (a.date_applied && a.date_applied >= af)) && (!at || (a.date_applied && a.date_applied <= at)) && (!ivIds || ivIds.has(a.id)));
    const sort = q.get("sort") || "updated";
    const nl = (v: string | null) => v ?? "";
    const cmp: Record<string, (x: Application, y: Application) => number> = {
      updated: (x, y) => y.updated_at.localeCompare(x.updated_at),
      created: (x, y) => y.created_at.localeCompare(x.created_at),
      applied: (x, y) => nl(y.date_applied).localeCompare(nl(x.date_applied)),
      company: (x, y) => x.company_name.localeCompare(y.company_name),
      follow_up: (x, y) => (x.follow_up_date ? 0 : 1) - (y.follow_up_date ? 0 : 1) || nl(x.follow_up_date).localeCompare(nl(y.follow_up_date)),
    };
    const pg = page(list.sort(cmp[sort] || cmp.updated), q, 200, 500);
    return { ...pg, items: pg.items.map(appOut) };
  }
  if (a0 === "applications" && !a1 && M === "POST") {
    validateApp(b);
    if (b.status && !STATUSES.includes(b.status)) fail(422, "status: invalid value");
    const now = nowIso();
    const blank: Application = {
      id: newId(), opportunity_id: null, company_id: null, company_name: "", job_title: "", opportunity_type: "full_time", location: null, listing_url: null,
      apply_url: null, status: "saved", date_discovered: todayStr(), date_saved: null, date_applied: null, follow_up_date: null, resume_id: null,
      cover_letter_id: null, recruiter_name: null, recruiter_email: null, recruiter_contact: null, callback_received: false, rejection_reason: null,
      offer_details: null, notes: null, created_at: now, updated_at: now,
    };
    let opp: Opportunity | null = null;
    if (b.opportunity_id) {
      opp = need(db.opportunities[Number(b.opportunity_id)], "Opportunity");
      const existing = Object.values(db.applications).find((x) => x.opportunity_id === opp!.id);
      if (existing) fail(409, `This opportunity is already tracked (application ${existing.id}).`);
      Object.assign(blank, {
        opportunity_id: opp.id, company_id: opp.company_id, company_name: opp.company_name, job_title: opp.title, opportunity_type: opp.opportunity_type,
        location: opp.location, listing_url: opp.listing_url, apply_url: opp.apply_url, date_discovered: opp.first_seen_at.slice(0, 10), date_saved: todayStr(),
      });
    } else if (!String(b.company_name || "").trim() || !String(b.job_title || "").trim()) {
      fail(422, "company_name and job_title are required for a manual application.");
    } else {
      blank.company_id = findCompanyByName(String(b.company_name))?.id ?? null;
    }
    for (const k of APP_FIELDS) if (b[k] !== undefined && b[k] !== null && b[k] !== "") (blank as any)[k] = b[k];
    db.applications[blank.id] = blank;
    setStatus(blank, b.status || "saved");
    if (opp) {
      takeSnapshot(opp, "tracked", blank.id);
      saveOpp(opp);
    }
    touch();
    return appDetail(blank);
  }
  if (a0 === "applications" && a1) {
    const a = need(db.applications[id(1)], "Application");
    if (!a2 && M === "GET") return appDetail(a);
    if (!a2 && M === "PATCH") {
      validateApp(b);
      for (const k of APP_FIELDS) {
        if (!(k in b)) continue;
        if (["company_name", "job_title", "opportunity_type"].includes(k) && !b[k]) continue;
        if (k === "callback_received" && b[k] === null) continue;
        (a as any)[k] = b[k] === "" ? null : b[k];
      }
      a.updated_at = nowIso();
      touch();
      return appDetail(a);
    }
    if (!a2 && M === "DELETE") {
      for (const h of Object.values(db.history)) if (h.application_id === a.id) remove("history", h.id);
      for (const e of Object.values(db.events)) if (e.application_id === a.id) remove("events", e.id);
      remove("applications", a.id);
      touch();
      return undefined;
    }
    if (a2 === "status") {
      if (!STATUSES.includes(b.status)) fail(422, "status: invalid value");
      setStatus(a, b.status, b.note ?? null);
      touch();
      return appDetail(a);
    }
    if (a2 === "events" && M === "POST") {
      if (!["interview", "assessment", "other"].includes(b.kind)) fail(422, "kind: invalid value");
      if (!b.scheduled_at || Number.isNaN(new Date(b.scheduled_at).getTime())) fail(422, "scheduled_at: invalid date");
      const now = nowIso();
      const ev: AppEvent = { id: newId(), application_id: a.id, kind: b.kind, title: b.title || null, scheduled_at: new Date(b.scheduled_at).toISOString(), completed: !!b.completed, notes: b.notes || null, created_at: now, updated_at: now };
      db.events[ev.id] = ev;
      if (b.kind === "interview" && !b.completed && ["discovered", "saved", "shortlisted", "prepared", "applied", "assessment", "no_response"].includes(a.status)) setStatus(a, "interview_scheduled", "Interview added");
      else if (b.kind === "assessment" && ["discovered", "saved", "shortlisted", "prepared", "applied", "no_response"].includes(a.status)) setStatus(a, "assessment", "Assessment added");
      a.updated_at = now;
      touch();
      return appDetail(a);
    }
  }

  // ---- resumes / cover letters
  if (a0 === "resumes" || a0 === "cover-letters") {
    const kind = a0 as Doc["kind"];
    if (!a1 && M === "GET") return Object.values(db.docs).filter((d) => d.kind === kind).sort((x, y) => y.created_at.localeCompare(x.created_at)).map(docOut);
    if (!a1 && M === "POST") return uploadDoc(kind, body as FormData);
    const d = need(db.docs[id(1)], kind === "resumes" ? "Resume" : "Cover letter");
    if (d.kind !== kind) fail(404, "Not found");
    if (!a2 && M === "PATCH") {
      if ("name" in b && b.name) d.name = String(b.name).slice(0, 255);
      if ("notes" in b) d.notes = b.notes;
      d.updated_at = nowIso();
      touch();
      return docOut(d);
    }
    if (a2 === "applications") return Object.values(db.applications).filter((x) => (kind === "resumes" ? x.resume_id : x.cover_letter_id) === d.id).map(appOut);
    if (!a2 && M === "DELETE") {
      for (const x of Object.values(db.applications)) {
        if (x.resume_id === d.id) Object.assign(x, { resume_id: null, updated_at: nowIso() });
        if (x.cover_letter_id === d.id) Object.assign(x, { cover_letter_id: null, updated_at: nowIso() });
      }
      remove("docs", d.id);
      await fileStore.del(d.id).catch(() => {});
      touch();
      syncFiles().catch(() => {});
      return undefined;
    }
  }
  if (a0 === "storage") return { backend: "browser" };
  void a3;
  return fail(404, `Not found: ${method} ${u.pathname}`);
}

export { refreshCompanyCounts };
