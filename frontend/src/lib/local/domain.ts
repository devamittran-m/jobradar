/** Company directory and ingest/deduplication (port of companies.py, ats_detect.py and ingest.py). */
import seeds from "./company_seeds.json";
import * as cls from "./classify";
import { db, newId, type Company, type Opportunity } from "./store";
import { ATS, type CompanyRef, type NormalizedJob, makeCtx } from "./sources";
import { extractSections, normalizeText, normalizeTitle, nowIso, slugify, stableHash } from "./text";

// ---------------------------------------------------------------- ATS detection
const PATTERNS: [string, RegExp][] = [
  ["greenhouse", /^(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io$/],
  ["greenhouse", /^boards-api\.greenhouse\.io$/],
  ["lever", /^jobs\.(?:eu\.)?lever\.co$/],
  ["ashby", /^jobs\.ashbyhq\.com$/],
  ["workable", /^apply\.workable\.com$/],
  ["smartrecruiters", /^(?:careers|jobs)\.smartrecruiters\.com$/],
];
const RESERVED = new Set(["embed", "api", "v1", "j", "jobs", "boards", "postings", "posting-api", "widget", "accounts"]);

export function detectAts(url: string | null | undefined): [string, string] | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url.includes("://") ? url : `https://${url}`);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  const parts = u.pathname.split("/").filter(Boolean);
  const m = /^([a-z0-9-]+)\.recruitee\.com$/.exec(host);
  if (m && !["www", "app", "api"].includes(m[1])) return ["recruitee", m[1]];
  for (const [platform, rx] of PATTERNS) {
    if (!rx.test(host)) continue;
    if (host.startsWith("boards-api.")) return parts.length >= 3 && parts[1] === "boards" ? [platform, parts[2]] : null;
    if (platform === "greenhouse" && parts[0] === "embed") {
      const f = u.searchParams.get("for");
      return f ? [platform, f] : null;
    }
    if (platform === "workable" && parts[0] === "api") return parts.length >= 5 ? [platform, parts[4]] : null;
    if (parts.length && !RESERVED.has(parts[0].toLowerCase())) return [platform, parts[0]];
  }
  return null;
}

// ---------------------------------------------------------------- companies
const SUFFIXES = /\b(inc|inc\.|llc|ltd|limited|gmbh|corp|corporation|co|plc|pvt|private|software private limited|technologies|labs?)\b\.?/gi;
export const companyMatchKey = (name: string) => normalizeText((name || "").replace(SUFFIXES, " "));
export const boardUrl = (platform: string, token: string) => ATS[platform]?.boardUrl(token) ?? null;

function uniqueSlug(name: string): string {
  const base = slugify(name);
  const taken = new Set(Object.values(db.companies).map((c) => c.slug));
  let slug = base;
  for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
  return slug;
}

export function newCompany(fields: Partial<Company> & { name: string }): Company {
  const now = nowIso();
  return {
    id: newId(), slug: uniqueSlug(fields.name), website: null, careers_url: null, linkedin_url: null, logo_url: null, industry: null,
    domain: null, headquarters: null, locations: null, description: null, ats_platform: null, ats_token: null, is_tracked: false,
    india_presence: false, discovered_via: null, notes: null, active_vacancies: 0, last_checked_at: null, created_at: now, updated_at: now,
    ...fields,
  };
}

/** Insert the verified seed boards (idempotent). Seed ids are fixed (1..n) so they match on every device. */
export function seedCompanies(): number {
  const existing = new Set(Object.values(db.companies).map((c) => `${c.ats_platform}:${c.ats_token}`));
  let added = 0;
  (seeds as { name: string; platform: string; token: string; industry?: string; india_presence?: boolean }[]).forEach((s, i) => {
    const id = i + 1;
    if (db.companies[id] || existing.has(`${s.platform}:${s.token}`)) return;
    const c = newCompany({
      name: s.name, ats_platform: s.platform, ats_token: s.token, careers_url: boardUrl(s.platform, s.token),
      industry: s.industry ?? null, india_presence: !!s.india_presence, discovered_via: "seed",
      created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z",
    });
    c.id = id;
    db.companies[id] = c;
    added++;
  });
  return added;
}

export function findCompanyByName(name: string): Company | null {
  const key = companyMatchKey(name);
  if (!key) return null;
  const slug = slugify(name);
  const all = Object.values(db.companies);
  return all.find((c) => c.slug === slug) ?? all.find((c) => companyMatchKey(c.name) === key) ?? null;
}

export function getOrCreateCompany(ref: CompanyRef, discoveredVia: string | null = null): [Company, boolean] {
  let c: Company | null = ref.company_id ? db.companies[ref.company_id] ?? null : null;
  if (!c && ref.platform && ref.token) c = Object.values(db.companies).find((x) => x.ats_platform === ref.platform && x.ats_token === ref.token) ?? null;
  if (!c) {
    c = findCompanyByName(ref.name);
    if (c && ref.platform && ref.token && !c.ats_platform) {
      c.ats_platform = ref.platform;
      c.ats_token = ref.token;
      c.careers_url = c.careers_url || boardUrl(ref.platform, ref.token);
      c.updated_at = nowIso();
    }
  }
  let created = false;
  if (!c) {
    c = newCompany({
      name: ref.name.trim().slice(0, 255), ats_platform: ref.platform ?? null, ats_token: ref.token ?? null,
      careers_url: ref.careers_url || (ref.platform && ref.token ? boardUrl(ref.platform, ref.token) : null),
      website: ref.website ?? null, logo_url: ref.logo_url ?? null, industry: ref.industry ?? null, description: ref.description ?? null,
      discovered_via: discoveredVia,
    });
    db.companies[c.id] = c;
    created = true;
  } else {
    let changed = false;
    for (const k of ["logo_url", "description", "industry", "careers_url"] as const) {
      if (ref[k] && !c[k]) {
        c[k] = ref[k]!;
        changed = true;
      }
    }
    if (changed) c.updated_at = nowIso();
  }
  ref.company_id = c.id;
  return [c, created];
}

export const companyToRef = (c: Company): CompanyRef => ({
  name: c.name, platform: c.ats_platform, token: c.ats_token, company_id: c.id, careers_url: c.careers_url, website: c.website,
  logo_url: c.logo_url, industry: c.industry,
});

export function boardsByPlatform(platforms?: string[]): Record<string, CompanyRef[]> {
  const out: Record<string, CompanyRef[]> = {};
  for (const c of Object.values(db.companies)) {
    if (!c.ats_platform || !c.ats_token) continue;
    if (platforms && !platforms.includes(c.ats_platform)) continue;
    (out[c.ats_platform] ||= []).push(companyToRef(c));
  }
  return out;
}

export async function probeAtsBoards(name: string) {
  const words = companyMatchKey(name).split(" ").filter(Boolean);
  const cands = Array.from(new Set([words.join(""), words.join("-"), words[0]].filter(Boolean)));
  const ctx = makeCtx(null, {}, false);
  const tries = cands.flatMap((token) => ["greenhouse", "lever", "ashby", "workable", "smartrecruiters"].map(async (platform) => {
    try {
      const jobs = await ATS[platform].discoverCompanyJobs(ctx, { name, platform, token });
      if (jobs.length) return { platform, token, jobs: jobs.length, careers_url: ATS[platform].boardUrl(token), company_name: jobs[0].company_name || name };
    } catch {
      /* not found */
    }
    return null;
  }));
  const found: { platform: string; token: string; jobs: number; careers_url: string | null; company_name: string }[] = [];
  for (const r of await Promise.all(tries)) if (r && !found.some((f) => f.platform === r.platform)) found.push(r);
  return found;
}

export function applyCareersUrl(c: Company, url: string): boolean {
  c.careers_url = url;
  const det = detectAts(url);
  if (det) {
    [c.ats_platform, c.ats_token] = det;
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- ingest
const PRIORITY: Record<string, number> = { greenhouse: 10, lever: 10, ashby: 10, workable: 10, smartrecruiters: 10, recruitee: 10, manual: 5 };
const prio = (s: string) => PRIORITY[s] ?? 1;
export const dedupeKey = (company: string, title: string, location: string | null | undefined) =>
  stableHash(companyMatchKey(company), normalizeTitle(title), normalizeText(location || ""));
const contentHash = (j: NormalizedJob) => stableHash(j.title, j.location, (j.description_text || "").slice(0, 20000), j.salary_text, j.deadline, j.apply_url);

/** Lookup indexes over opportunities, rebuilt lazily when the table changes size. */
let idx: { size: number; bySrc: Map<string, Opportunity>; byUrl: Map<string, Opportunity>; byKey: Map<string, Opportunity> } | null = null;
function indexes() {
  const all = Object.values(db.opportunities);
  if (!idx || idx.size !== all.length) {
    idx = { size: all.length, bySrc: new Map(), byUrl: new Map(), byKey: new Map() };
    for (const o of all) addToIndex(o);
  }
  return idx;
}
function addToIndex(o: Opportunity) {
  if (!idx) return;
  for (const s of o.sources) idx.bySrc.set(`${s.source}:${s.external_id}`, o);
  if (o.listing_url && !idx.byUrl.has(o.listing_url)) idx.byUrl.set(o.listing_url, o);
  if (!idx.byKey.has(o.dedupe_key)) idx.byKey.set(o.dedupe_key, o);
}
export function resetIndexes() {
  idx = null;
}

function findExisting(job: NormalizedJob, companyName: string): Opportunity | null {
  const ix = indexes();
  const hit = ix.bySrc.get(`${job.source}:${job.external_id}`) || (job.listing_url ? ix.byUrl.get(job.listing_url) : undefined) || ix.byKey.get(dedupeKey(companyName, job.title, job.location));
  if (hit && db.opportunities[hit.id]) return hit;
  if (job.is_remote) {
    const nt = normalizeTitle(job.title);
    return Object.values(db.opportunities).find((o) => o.normalized_title === nt && o.company_name === companyName && o.is_remote && o.status === "active") ?? null;
  }
  return null;
}

const empty = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);

function applyFields(o: Opportunity, job: NormalizedJob, company: Company | null, overwrite: boolean) {
  const put = <K extends keyof Opportunity>(k: K, v: Opportunity[K] | undefined) => {
    if (empty(v)) return;
    if (overwrite || empty(o[k])) o[k] = v as Opportunity[K];
  };
  const isRemote = cls.detectRemote(job.location, job.workplace_type, job.is_remote);
  const workplace = cls.normalizeWorkplace(job.workplace_type, isRemote);
  const type = cls.classifyOpportunityType(job.title, job.employment_type, job.tags?.length ? job.tags.slice(0, 5).join(" ") : null);
  let [level, expText] = cls.classifyExperience(job.title, job.description_text, type);
  if (level === "not_specified" && job.experience_hint) {
    const h = job.experience_hint.toLowerCase();
    if (["entry", "junior", "intern", "graduate"].some((w) => h.includes(w))) level = h.includes("intern") ? "fresher" : "entry";
    else if (["senior", "mid", "lead", "director", "executive", "manager"].some((w) => h.includes(w))) level = "experienced";
  }
  const sections = extractSections(job.description_text);
  let smin = job.salary_min ?? null, smax = job.salary_max ?? null, cur = job.salary_currency ?? null;
  if (job.salary_text && !(smin || smax)) {
    const [a, b, c2] = cls.parseSalaryText(job.salary_text);
    smin = a; smax = b; cur = cur || c2;
  }
  put("title", job.title.slice(0, 500));
  if (overwrite || !o.normalized_title) o.normalized_title = normalizeTitle(job.title);
  put("location", (job.location || "").slice(0, 500) || null);
  if (overwrite || !o.region || o.region === "unknown") o.region = cls.classifyRegion(job.location);
  if (isRemote) o.is_remote = true;
  put("workplace_type", workplace);
  put("department", job.department ? job.department.slice(0, 255) : null);
  put("industry", job.industry || company?.industry || null);
  if (overwrite || !o.opportunity_type || o.opportunity_type === "full_time") o.opportunity_type = type;
  put("employment_type", job.employment_type ? job.employment_type.slice(0, 80) : null);
  if (overwrite || !o.experience_level || o.experience_level === "not_specified") o.experience_level = level;
  put("experience_text", expText);
  put("salary_text", job.salary_text ? job.salary_text.slice(0, 255) : null);
  put("salary_min", smin);
  put("salary_max", smax);
  put("salary_currency", cur);
  put("salary_period", job.salary_period ?? null);
  o.pay_status = cls.payStatus(o.salary_text, o.salary_min, job.description_text);
  put("posted_at", job.posted_at ?? null);
  put("deadline", job.deadline ?? null);
  put("description_html", job.description_html ?? null);
  put("description_text", job.description_text ?? null);
  put("responsibilities", sections.responsibilities ?? null);
  put("qualifications", sections.qualifications ?? null);
  put("preferred_skills", sections.preferred_skills ?? null);
  put("tags", job.tags?.length ? job.tags.slice(0, 15) : null);
  put("listing_url", job.listing_url ?? null);
  put("apply_url", job.apply_url ?? null);
  put("careers_url", job.careers_url || company?.careers_url || null);
  put("logo_url", job.logo_url || company?.logo_url || null);
  if (job.details_complete) o.details_fetched = true;
}

export interface IngestOutcome { opportunity: Opportunity; created: boolean; changed: boolean; companyCreated: boolean }

export function ingestJob(job: NormalizedJob, ref?: CompanyRef | null): IngestOutcome {
  const now = nowIso();
  const r: CompanyRef = ref || job.company || { name: job.company_name };
  if (!r.name) r.name = job.company_name;
  const [company, companyCreated] = getOrCreateCompany(r, job.source);
  let o = findExisting(job, company.name);
  let created = false, changed = false;
  const hash = contentHash(job);
  if (!o) {
    o = {
      id: newId(), company_id: company.id, company_name: company.name, title: job.title.slice(0, 500), normalized_title: normalizeTitle(job.title),
      dedupe_key: dedupeKey(company.name, job.title, job.location), source: job.source, external_id: job.external_id, status: "active",
      location: null, region: null, is_remote: false, workplace_type: null, opportunity_type: "full_time", employment_type: null,
      experience_level: "not_specified", experience_text: null, department: null, industry: null, salary_text: null, salary_min: null,
      salary_max: null, salary_currency: null, salary_period: null, pay_status: "not_disclosed", posted_at: null, deadline: null,
      description_html: null, description_text: null, responsibilities: null, qualifications: null, preferred_skills: null, tags: null,
      listing_url: null, apply_url: null, careers_url: null, logo_url: null, listing_url_ok: null, apply_url_ok: null, details_fetched: false,
      first_seen_at: now, last_seen_at: now, last_verified_at: now, removed_at: null, content_hash: hash, is_shortlisted: false, notes: null,
      saved_at: null, sources: [], created_at: now, updated_at: now,
    };
    applyFields(o, job, company, true);
    db.opportunities[o.id] = o;
    created = true;
  } else {
    const overwrite = prio(job.source) >= prio(o.source);
    if (overwrite && o.source === job.source && o.content_hash && o.content_hash !== hash && job.details_complete) {
      changed = true;
      takeSnapshot(o, "changed");
    }
    applyFields(o, job, company, overwrite);
    if (overwrite) {
      if (prio(job.source) > prio(o.source)) {
        o.source = job.source;
        o.external_id = job.external_id;
      }
      if (job.details_complete) o.content_hash = hash;
    }
    if (o.company_id === null) o.company_id = company.id;
    o.last_seen_at = now;
    o.last_verified_at = now;
    if (o.status !== "active") {
      o.status = "active";
      o.removed_at = null;
      changed = true;
    }
    if (changed || o.saved_at) o.updated_at = now;
  }
  const src = o.sources.find((s) => s.source === job.source && s.external_id === job.external_id);
  if (!src) o.sources.push({ source: job.source, external_id: job.external_id, listing_url: job.listing_url ?? null, apply_url: job.apply_url ?? null, first_seen_at: now, last_seen_at: now });
  else {
    src.last_seen_at = now;
    src.listing_url = job.listing_url || src.listing_url;
    src.apply_url = job.apply_url || src.apply_url;
  }
  addToIndex(o);
  return { opportunity: o, created, changed, companyCreated };
}

/** Mark active listings from a complete board that are no longer present as removed. */
export function reconcileBoard(companyId: number, source: string, seen: Set<string>): number {
  const now = nowIso();
  let removed = 0;
  for (const o of Object.values(db.opportunities)) {
    if (o.company_id !== companyId || o.status !== "active") continue;
    const mine = o.sources.find((s) => s.source === source);
    if (!mine || seen.has(mine.external_id)) continue;
    if (o.sources.some((s) => s.source !== source && s.last_seen_at > o.last_seen_at)) continue;
    o.status = "removed";
    o.removed_at = now;
    o.updated_at = now;
    removed++;
  }
  return removed;
}

export function refreshCompanyCounts(ids?: Set<number>) {
  const counts = new Map<number, number>();
  for (const o of Object.values(db.opportunities)) if (o.status === "active" && o.company_id) counts.set(o.company_id, (counts.get(o.company_id) || 0) + 1);
  for (const c of Object.values(db.companies)) if (!ids || ids.has(c.id)) c.active_vacancies = counts.get(c.id) || 0;
}

const SNAP_FIELDS = ["title", "company_name", "location", "workplace_type", "opportunity_type", "employment_type", "experience_level", "experience_text",
  "salary_text", "salary_min", "salary_max", "salary_currency", "salary_period", "pay_status", "description_html", "description_text",
  "responsibilities", "qualifications", "preferred_skills", "source", "listing_url", "apply_url", "careers_url", "department", "status",
  "posted_at", "deadline", "last_verified_at"] as const;

export function takeSnapshot(o: Opportunity, reason: string, applicationId: number | null = null) {
  const data: Record<string, unknown> = {};
  for (const f of SNAP_FIELDS) data[f] = o[f];
  const now = nowIso();
  const s = { id: newId(), opportunity_id: o.id, application_id: applicationId, reason, captured_at: now, data, updated_at: now };
  db.snapshots[s.id] = s;
  return s;
}
