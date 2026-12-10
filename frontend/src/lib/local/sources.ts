/**
 * Source adapters (port of backend/app/sources). Every adapter calls an official public endpoint
 * that allows cross-origin requests, so it works directly from the browser. Adapters never invent data.
 */
import { htmlToText, parseDate, sanitizeHtml } from "./text";
import { parseSalaryText } from "./classify";
import { TitleMatcher, type ParsedQuery } from "./roles";

export interface CompanyRef {
  name: string; platform?: string | null; token?: string | null; company_id?: number | null; careers_url?: string | null;
  website?: string | null; logo_url?: string | null; industry?: string | null; description?: string | null;
}

export interface NormalizedJob {
  source: string; external_id: string; title: string; company_name: string; listing_url?: string | null; apply_url?: string | null;
  careers_url?: string | null; logo_url?: string | null; location?: string | null; workplace_type?: string | null; is_remote?: boolean | null;
  employment_type?: string | null; department?: string | null; salary_text?: string | null; salary_min?: number | null;
  salary_max?: number | null; salary_currency?: string | null; salary_period?: string | null; posted_at?: string | null;
  deadline?: string | null; description_html?: string | null; description_text?: string | null; tags?: string[];
  experience_hint?: string | null; industry?: string | null; company?: CompanyRef | null; details_complete?: boolean;
}

export interface SourceResult {
  jobs: NormalizedJob[]; companies: CompanyRef[]; boards_checked: number; boards_failed: number; errors: string[];
  message: string | null; board_ids: Record<number, Set<string>>;
}
export const emptyResult = (): SourceResult => ({ jobs: [], companies: [], boards_checked: 0, boards_failed: 0, errors: [], message: null, board_ids: {} });

// ---------------------------------------------------------------- HTTP
export class HttpError extends Error {
  constructor(public status: number, msg: string) {
    super(msg);
  }
}

const cache = new Map<string, { at: number; data: unknown }>();
let active = 0;
const queue: (() => void)[] = [];
const MAX_CONCURRENT = 12;
async function limit<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENT) await new Promise<void>((r) => queue.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    queue.shift()?.();
  }
}

export async function getJson<T = any>(url: string, params?: Record<string, string | number>, cacheMinutes = 30): Promise<T> {
  const u = new URL(url);
  for (const [k, v] of Object.entries(params || {})) u.searchParams.set(k, String(v));
  const key = u.toString();
  const hit = cache.get(key);
  if (cacheMinutes > 0 && hit && Date.now() - hit.at < cacheMinutes * 60_000) return hit.data as T;
  return limit(async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20_000);
    let res: Response;
    try {
      res = await fetch(key, { headers: { Accept: "application/json" }, signal: ctrl.signal });
    } catch (e) {
      throw new HttpError(0, (e as Error).name === "AbortError" ? "timed out" : "network error (offline or blocked)");
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) throw new HttpError(res.status, `HTTP ${res.status}`);
    const data = (await res.json()) as T;
    if (cacheMinutes > 0) {
      if (cache.size > 2000) cache.clear();
      cache.set(key, { at: Date.now(), data });
    }
    return data;
  });
}

export const shortError = (e: unknown) => (e instanceof HttpError ? e.message : e instanceof Error ? e.message.slice(0, 120) : String(e));

/** True = reachable, false = 404/410, null = can't tell (browsers usually can't read other sites' status). */
export async function checkUrl(url: string | null | undefined): Promise<boolean | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { method: "GET", redirect: "follow" });
    if (res.ok) return true;
    if (res.status === 404 || res.status === 410) return false;
    return null;
  } catch {
    return null; // cross-origin pages without CORS headers cannot be checked from a browser
  }
}

// ---------------------------------------------------------------- adapters
export interface Ctx {
  parsed: ParsedQuery | null;
  matcher: TitleMatcher | null;
  boards: Record<string, CompanyRef[]>;
  useCache: boolean;
}
export const makeCtx = (parsed: ParsedQuery | null, boards: Record<string, CompanyRef[]> = {}, useCache = true): Ctx => ({
  parsed, matcher: parsed ? new TitleMatcher(parsed) : null, boards, useCache,
});

export interface Adapter {
  key: string; name: string; kind: "ats" | "aggregator"; homepage: string; description: string; coverage: string;
  fullFeed: boolean; cacheMinutes: number;
  /** false = the provider blocks browser requests; only usable from the scheduled GitHub job (Node). */
  browser: boolean;
  boardUrl(token: string): string | null;
  discoverCompanyJobs(ctx: Ctx, company: CompanyRef): Promise<NormalizedJob[]>;
  fetchJobs(ctx: Ctx, q: ParsedQuery): Promise<SourceResult>;
  fetchJobDetails(ctx: Ctx, job: NormalizedJob): Promise<NormalizedJob>;
}

async function atsFetchJobs(this: Adapter, ctx: Ctx, _q: ParsedQuery): Promise<SourceResult> {
  const companies = ctx.boards[this.key] || [];
  const result = emptyResult();
  result.companies = companies;
  if (!companies.length) {
    result.message = "No company boards on this platform in the directory yet.";
    return result;
  }
  const outcomes = await Promise.all(companies.map(async (c) => {
    try {
      return { c, jobs: await this.discoverCompanyJobs(ctx, c), err: null as string | null };
    } catch (e) {
      return { c, jobs: [] as NormalizedJob[], err: `${c.name}: ${shortError(e)}` };
    }
  }));
  for (const { c, jobs, err } of outcomes) {
    result.boards_checked++;
    if (err) {
      result.boards_failed++;
      result.errors.push(err);
      continue;
    }
    if (this.fullFeed && c.company_id) result.board_ids[c.company_id] = new Set(jobs.map((j) => j.external_id));
    for (const j of jobs) if (!ctx.matcher || ctx.matcher.score(j.title)[0] > 0) result.jobs.push(j);
  }
  return result;
}

const base = {
  kind: "ats" as const, fullFeed: true, cacheMinutes: 30, browser: true, fetchJobs: atsFetchJobs,
  async fetchJobDetails(_c: Ctx, j: NormalizedJob) { return j; },
};
const cm = (ctx: Ctx, m: number) => (ctx.useCache ? m : 0);
const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

// Greenhouse --------------------------------------------------------------------------
const GH = "https://boards-api.greenhouse.io/v1/boards";
function ghNormalize(raw: any, company: CompanyRef | null): NormalizedJob {
  const meta: Record<string, unknown> = {};
  for (const m of raw.metadata || []) if (m && typeof m === "object") meta[String(m.name || "").toLowerCase()] = m.value;
  let workplace: string | null = null;
  let employment: string | null = null;
  for (const [k, v] of Object.entries(meta)) {
    if (/workplace|remote|location type/.test(k) && typeof v === "string") workplace = v;
    if (/employment|job type/.test(k) && typeof v === "string") employment = v;
  }
  const content = raw.content as string | undefined;
  return {
    source: "greenhouse", external_id: String(raw.id), title: (raw.title || "").trim(),
    company_name: company?.name || (raw.company_name || "").trim(), listing_url: raw.absolute_url, apply_url: raw.absolute_url,
    careers_url: company?.careers_url, location: raw.location?.name ?? null, workplace_type: workplace, employment_type: employment,
    department: raw.departments?.[0]?.name ?? null, posted_at: parseDate(raw.first_published || raw.updated_at),
    deadline: parseDate(raw.application_deadline), description_html: content ? sanitizeHtml(content) : null,
    description_text: content ? htmlToText(content) : null, company, details_complete: !!content,
  };
}
export const greenhouse: Adapter = {
  ...base, key: "greenhouse", name: "Greenhouse", homepage: "https://www.greenhouse.com",
  description: "Official public Job Board API used by thousands of company career pages.",
  coverage: "Every company in your directory whose careers page runs on Greenhouse.",
  boardUrl: (t) => `https://job-boards.greenhouse.io/${t}`,
  async discoverCompanyJobs(ctx, c) {
    const d = await getJson(`${GH}/${c.token}/jobs`, undefined, cm(ctx, 30));
    return (d.jobs || []).map((j: any) => ghNormalize(j, c));
  },
  async fetchJobDetails(ctx, job) {
    const t = job.company?.token;
    if (!t) return job;
    const full = ghNormalize(await getJson(`${GH}/${t}/jobs/${job.external_id}`, undefined, cm(ctx, 30)), job.company ?? null);
    full.details_complete = true;
    return full;
  },
};

// Lever -------------------------------------------------------------------------------
export const lever: Adapter = {
  ...base, key: "lever", name: "Lever", homepage: "https://www.lever.co",
  description: "Official public Postings API for companies hiring through Lever.",
  coverage: "Every company in your directory whose careers page runs on Lever.",
  boardUrl: (t) => `https://jobs.lever.co/${t}`,
  async discoverCompanyJobs(ctx, c) {
    const d = await getJson(`https://api.lever.co/v0/postings/${c.token}`, { mode: "json" }, cm(ctx, 30));
    if (!Array.isArray(d)) return [];
    return d.map((raw: any) => {
      const cats = raw.categories || {};
      let html = raw.description || raw.opening || "";
      for (const l of raw.lists || []) html += `<h3>${l.text || ""}</h3><ul>${l.content || ""}</ul>`;
      if (raw.additional) html += raw.additional;
      const sal = raw.salaryRange || {};
      const locs: string[] = cats.allLocations || (cats.location ? [cats.location] : []);
      return {
        source: "lever", external_id: String(raw.id), title: (raw.text || "").trim(), company_name: c.name,
        listing_url: raw.hostedUrl, apply_url: raw.applyUrl, careers_url: c.careers_url, location: locs.length ? locs.join(" / ") : null,
        workplace_type: raw.workplaceType, employment_type: cats.commitment, department: cats.department || cats.team,
        salary_text: sal.min || sal.max ? `${sal.currency || ""} ${sal.min || ""}–${sal.max || ""} ${sal.interval || ""}`.trim() : null,
        salary_min: sal.min ?? null, salary_max: sal.max ?? null, salary_currency: sal.currency ?? null, salary_period: sal.interval ?? null,
        posted_at: parseDate(raw.createdAt), description_html: sanitizeHtml(html), description_text: htmlToText(html), company: c,
        details_complete: true,
      } as NormalizedJob;
    });
  },
};

// Ashby -------------------------------------------------------------------------------
export const ashby: Adapter = {
  ...base, key: "ashby", name: "Ashby", homepage: "https://www.ashbyhq.com",
  description: "Official public Job Posting API for companies hiring through Ashby.",
  coverage: "Every company in your directory whose careers page runs on Ashby.",
  boardUrl: (t) => `https://jobs.ashbyhq.com/${t}`,
  async discoverCompanyJobs(ctx, c) {
    const d = await getJson(`https://api.ashbyhq.com/posting-api/job-board/${c.token}`, { includeCompensation: "true" }, cm(ctx, 30));
    return (d.jobs || []).filter((j: any) => j.isListed !== false).map((raw: any) => {
      const comp = raw.compensation || {};
      let smin = null, smax = null, cur = null, period: string | null = null;
      for (const x of comp.summaryComponents || []) {
        if (x.compensationType === "Salary") {
          smin = x.minValue ?? null; smax = x.maxValue ?? null; cur = x.currencyCode ?? null; period = x.interval ?? null;
          break;
        }
      }
      const locs = [raw.location, ...(raw.secondaryLocations || []).map((x: any) => x?.location)].filter(Boolean);
      return {
        source: "ashby", external_id: String(raw.id), title: (raw.title || "").trim(), company_name: c.name, listing_url: raw.jobUrl,
        apply_url: raw.applyUrl, careers_url: c.careers_url, location: locs.length ? Array.from(new Set(locs)).join(" / ") : null,
        workplace_type: raw.workplaceType, is_remote: !!raw.isRemote, employment_type: raw.employmentType,
        department: raw.department || raw.team, salary_text: comp.scrapeableCompensationSalarySummary || comp.compensationTierSummary || null,
        salary_min: smin, salary_max: smax, salary_currency: cur, salary_period: (period || "").replace("1 ", "").toLowerCase() || null,
        posted_at: parseDate(raw.publishedAt), description_html: sanitizeHtml(raw.descriptionHtml),
        description_text: raw.descriptionPlain || htmlToText(raw.descriptionHtml), company: c, details_complete: true,
      } as NormalizedJob;
    });
  },
};

// Workable ----------------------------------------------------------------------------
export const workable: Adapter = {
  ...base, key: "workable", name: "Workable", homepage: "https://www.workable.com",
  description: "Public careers-widget endpoint for companies hiring through Workable.",
  coverage: "Every company in your directory whose careers page runs on Workable.",
  boardUrl: (t) => `https://apply.workable.com/${t}/`,
  async discoverCompanyJobs(ctx, c) {
    const d = await getJson(`https://apply.workable.com/api/v1/widget/accounts/${c.token}`, { details: "true" }, cm(ctx, 30));
    if (d.name && c.name.toLowerCase() === (c.token || "").toLowerCase()) c.name = d.name;
    return (d.jobs || []).map((raw: any) => {
      let locs: string[] = (raw.locations || []).map((l: any) => [l.city, l.region, l.country].filter(Boolean).join(", "));
      if (!locs.length) locs = [[raw.city, raw.state, raw.country].filter(Boolean).join(", ")];
      locs = locs.filter(Boolean);
      const url = raw.url || raw.shortlink;
      return {
        source: "workable", external_id: String(raw.shortcode || raw.id), title: (raw.title || "").trim(), company_name: c.name,
        listing_url: url, apply_url: raw.application_url || url, careers_url: c.careers_url, location: locs.length ? locs.join(" / ") : null,
        is_remote: !!raw.telecommuting, employment_type: raw.employment_type, department: raw.department,
        posted_at: parseDate(raw.published_on || raw.created_at), description_html: sanitizeHtml(raw.description),
        description_text: htmlToText(raw.description), company: c, details_complete: !!raw.description,
      } as NormalizedJob;
    });
  },
};

// SmartRecruiters ---------------------------------------------------------------------
const SR = "https://api.smartrecruiters.com/v1/companies";
function srNormalize(raw: any, c: CompanyRef | null): NormalizedJob {
  const loc = raw.location || {};
  const token = c?.token || raw.company?.identifier;
  return {
    source: "smartrecruiters", external_id: String(raw.id), title: (raw.name || "").trim(),
    company_name: c?.name || raw.company?.name || "", listing_url: raw.postingUrl || `https://jobs.smartrecruiters.com/${token}/${raw.id}`,
    apply_url: raw.applyUrl ?? null, careers_url: c?.careers_url,
    location: loc.fullLocation || [loc.city, (loc.country || "").toUpperCase()].filter(Boolean).join(", ") || null,
    workplace_type: loc.remote ? "remote" : loc.hybrid ? "hybrid" : null, is_remote: !!loc.remote,
    employment_type: raw.typeOfEmployment?.label ?? null, department: raw.department?.label || raw.function?.label || null,
    industry: raw.industry?.label ?? null, experience_hint: raw.experienceLevel?.label ?? null, posted_at: parseDate(raw.releasedDate), company: c,
  };
}
export const smartrecruiters: Adapter = {
  ...base, key: "smartrecruiters", name: "SmartRecruiters", homepage: "https://www.smartrecruiters.com", fullFeed: false,
  description: "Official public Posting API for companies hiring through SmartRecruiters.",
  coverage: "Every company in your directory whose careers page runs on SmartRecruiters (keyword search per company).",
  boardUrl: (t) => `https://careers.smartrecruiters.com/${t}`,
  async discoverCompanyJobs(ctx, c) {
    const qs = ctx.parsed?.role ? Array.from(new Set(ctx.parsed.keywords.slice(0, 3))) : [null];
    const jobs = new Map<string, NormalizedJob>();
    for (const q of qs) {
      const params: Record<string, string | number> = { limit: 100 };
      if (q) params.q = q;
      const d = await getJson(`${SR}/${c.token}/postings`, params, cm(ctx, 30));
      for (const raw of d.content || []) {
        const j = srNormalize(raw, c);
        jobs.set(j.external_id, j);
      }
    }
    return [...jobs.values()];
  },
  async fetchJobDetails(ctx, job) {
    const t = job.company?.token;
    if (!t) return job;
    const raw = await getJson(`${SR}/${t}/postings/${job.external_id}`, undefined, cm(ctx, 30));
    const full = srNormalize(raw, job.company ?? null);
    const sec = raw.jobAd?.sections || {};
    const html = ["jobDescription", "qualifications", "additionalInformation", "companyDescription"]
      .map((k) => sec[k]).filter((x) => x?.text).map((x) => `<h3>${x.title || ""}</h3>${x.text}`).join("");
    full.description_html = sanitizeHtml(html) || null;
    full.description_text = htmlToText(html);
    full.listing_url = raw.postingUrl || full.listing_url;
    full.apply_url = raw.applyUrl || full.apply_url;
    full.details_complete = true;
    return full;
  },
};

// Recruitee ---------------------------------------------------------------------------
export const recruitee: Adapter = {
  ...base, key: "recruitee", name: "Recruitee", homepage: "https://recruitee.com",
  description: "Public careers-site API for companies hiring through Recruitee.",
  coverage: "Every company in your directory whose careers page runs on Recruitee.",
  boardUrl: (t) => `https://${t}.recruitee.com/`,
  async discoverCompanyJobs(ctx, c) {
    const d = await getJson(`https://${c.token}.recruitee.com/api/offers/`, undefined, cm(ctx, 30));
    return (d.offers || []).map((raw: any) => {
      const html = (raw.description || "") + (raw.requirements ? `<h3>Requirements</h3>${raw.requirements}` : "");
      const sal = raw.salary || {};
      return {
        source: "recruitee", external_id: String(raw.id), title: (raw.title || "").trim(), company_name: c.name,
        listing_url: raw.careers_url, apply_url: raw.careers_apply_url || raw.careers_url, careers_url: c.careers_url,
        location: raw.location || [raw.city, raw.country].filter(Boolean).join(", ") || null, is_remote: !!raw.remote,
        employment_type: raw.employment_type_code, department: raw.department,
        salary_min: sal.min ? Number(sal.min) : null, salary_max: sal.max ? Number(sal.max) : null,
        salary_currency: sal.currency ?? null, salary_period: sal.period ?? null, posted_at: parseDate(raw.published_at || raw.created_at),
        description_html: sanitizeHtml(html) || null, description_text: htmlToText(html), company: c, details_complete: !!html,
      } as NormalizedJob;
    });
  },
};

// Aggregators ---------------------------------------------------------------------------
type Agg = Omit<Adapter, "fetchJobs" | "discoverCompanyJobs" | "boardUrl" | "fetchJobDetails"> & {
  fetchRaw(ctx: Ctx, q: ParsedQuery): Promise<any[]>;
  normalize(raw: any): NormalizedJob;
};
function aggregator(a: Agg): Adapter {
  return {
    ...a,
    boardUrl: () => null,
    async discoverCompanyJobs() { return []; },
    async fetchJobDetails(_c, j) { return j; },
    async fetchJobs(ctx, q) {
      const result = emptyResult();
      result.boards_checked = 1;
      const seen = new Map<string, CompanyRef>();
      for (const raw of await a.fetchRaw(ctx, q)) {
        const job = a.normalize(raw);
        if (!job.title || !job.company_name) continue;
        if (ctx.matcher && ctx.matcher.score(job.title)[0] <= 0) continue;
        result.jobs.push(job);
        if (job.company && !seen.has(job.company_name.toLowerCase())) seen.set(job.company_name.toLowerCase(), job.company);
      }
      result.companies = [...seen.values()];
      return result;
    },
  };
}
const aggBase = { kind: "aggregator" as const, fullFeed: false, browser: true };

export const remotive = aggregator({
  ...aggBase, key: "remotive", name: "Remotive", homepage: "https://remotive.com", cacheMinutes: 360,
  description: "Public remote-jobs API. Listings are delayed 24h by Remotive.", coverage: "Remote roles worldwide (tech, product, data, marketing, sales...).",
  async fetchRaw(ctx) { return (await getJson("https://remotive.com/api/remote-jobs", undefined, cm(ctx, 360))).jobs || []; },
  normalize(raw) {
    const name = (raw.company_name || "").trim();
    const [smin, smax, cur] = parseSalaryText(raw.salary);
    return {
      source: "remotive", external_id: String(raw.id), title: (raw.title || "").trim(), company_name: name, listing_url: raw.url, apply_url: null,
      logo_url: raw.company_logo_url || raw.company_logo || null, location: raw.candidate_required_location || "Remote", is_remote: true,
      workplace_type: "remote", employment_type: (raw.job_type || "").replace(/_/g, " ") || null, department: raw.category,
      salary_text: s(raw.salary), salary_min: smin, salary_max: smax, salary_currency: cur, posted_at: parseDate(raw.publication_date),
      description_html: sanitizeHtml(raw.description), description_text: htmlToText(raw.description), tags: raw.tags || [],
      company: { name, logo_url: raw.company_logo_url || null }, details_complete: true,
    };
  },
});

export const remoteok = aggregator({
  ...aggBase, key: "remoteok", name: "Remote OK", homepage: "https://remoteok.com", cacheMinutes: 120,
  description: "Public Remote OK JSON feed of recent remote jobs.", coverage: "Recent remote jobs worldwide.",
  async fetchRaw(ctx) { return ((await getJson("https://remoteok.com/api", undefined, cm(ctx, 120))) as any[]).filter((d) => d && typeof d === "object" && d.id); },
  normalize(raw) {
    const name = (raw.company || "").trim();
    const smin = raw.salary_min || null, smax = raw.salary_max || null;
    return {
      source: "remoteok", external_id: String(raw.id), title: (raw.position || "").trim(), company_name: name, listing_url: raw.url, apply_url: null,
      logo_url: raw.company_logo || raw.logo || null, location: raw.location || "Remote", is_remote: true, workplace_type: "remote",
      salary_min: smin ? Number(smin) : null, salary_max: smax ? Number(smax) : null, salary_currency: smin || smax ? "USD" : null,
      salary_period: smin || smax ? "year" : null,
      salary_text: smin && smax ? `USD ${Number(smin).toLocaleString("en-US")}–${Number(smax).toLocaleString("en-US")} / year` : null,
      posted_at: parseDate(raw.date || raw.epoch), description_html: sanitizeHtml(raw.description), description_text: htmlToText(raw.description),
      tags: raw.tags || [], company: { name, logo_url: raw.company_logo || null }, details_complete: true,
    };
  },
});

export const himalayas = aggregator({
  ...aggBase, browser: false, key: "himalayas", name: "Himalayas", homepage: "https://himalayas.app", cacheMinutes: 60,
  description: "Public Himalayas remote-jobs search API.", coverage: "Remote jobs with salary data, searchable by keyword.",
  async fetchRaw(ctx, q) {
    const terms = q.role ? Array.from(new Set(q.keywords.slice(0, 3))) : ["intern"];
    const out = new Map<string, any>();
    for (const term of terms) {
      for (const page of [1, 2]) {
        const d = await getJson("https://himalayas.app/jobs/api/search", { q: term, page }, cm(ctx, 60));
        const jobs = d.jobs || [];
        for (const j of jobs) out.set(j.guid || j.applicationLink, j);
        if (jobs.length < 20) break;
      }
    }
    return [...out.values()];
  },
  normalize(raw) {
    const name = (raw.companyName || "").trim();
    const smin = raw.minSalary ?? null, smax = raw.maxSalary ?? null, cur = raw.currency ?? null;
    const locs: string[] = raw.locationRestrictions || [];
    return {
      source: "himalayas", external_id: String(raw.guid), title: (raw.title || "").trim(), company_name: name,
      listing_url: raw.guid || raw.applicationLink, apply_url: null, logo_url: raw.companyLogo ?? null,
      location: locs.length ? `Remote — ${locs.join(", ")}` : "Remote (worldwide)", is_remote: true, workplace_type: "remote",
      employment_type: raw.employmentType ?? null, salary_min: smin, salary_max: smax, salary_currency: smin || smax ? cur : null,
      salary_period: smin || smax ? raw.salaryPeriod ?? null : null,
      salary_text: smin && smax && cur ? `${cur} ${Math.round(smin).toLocaleString("en-US")}–${Math.round(smax).toLocaleString("en-US")} / ${raw.salaryPeriod || "year"}` : null,
      posted_at: parseDate(raw.pubDate), description_html: sanitizeHtml(raw.description), description_text: htmlToText(raw.description),
      tags: (raw.categories || []).slice(0, 10), experience_hint: (raw.seniority || []).join(", ") || null,
      company: { name, logo_url: raw.companyLogo ?? null, careers_url: raw.companySlug ? `https://himalayas.app/companies/${raw.companySlug}/jobs` : null },
      details_complete: true,
    };
  },
});

export const jobicy = aggregator({
  ...aggBase, key: "jobicy", name: "Jobicy", homepage: "https://jobicy.com", cacheMinutes: 60,
  description: "Public Jobicy remote-jobs feed (latest 100 listings).", coverage: "Recent remote jobs, many in EMEA/APAC.",
  async fetchRaw(ctx) { return (await getJson("https://jobicy.com/api/v2/remote-jobs", { count: 100 }, cm(ctx, 60))).jobs || []; },
  normalize(raw) {
    const name = (raw.companyName || "").trim();
    const smin = raw.salaryMin || raw.annualSalaryMin, smax = raw.salaryMax || raw.annualSalaryMax;
    const jt = raw.jobType;
    return {
      source: "jobicy", external_id: String(raw.id), title: (raw.jobTitle || "").trim(), company_name: name, listing_url: raw.url, apply_url: null,
      logo_url: raw.companyLogo ?? null, location: raw.jobGeo ? `Remote — ${raw.jobGeo}` : "Remote", is_remote: true, workplace_type: "remote",
      employment_type: Array.isArray(jt) ? jt.join(", ") : jt ?? null, salary_min: smin ? Number(smin) : null, salary_max: smax ? Number(smax) : null,
      salary_currency: smin || smax ? raw.salaryCurrency ?? null : null, posted_at: parseDate(raw.pubDate),
      description_html: sanitizeHtml(raw.jobDescription), description_text: htmlToText(raw.jobDescription),
      industry: Array.isArray(raw.jobIndustry) ? raw.jobIndustry[0] ?? null : null,
      experience_hint: raw.jobLevel && raw.jobLevel !== "Any" ? raw.jobLevel : null, company: { name, logo_url: raw.companyLogo ?? null },
      details_complete: true,
    };
  },
});

export const arbeitnow = aggregator({
  ...aggBase, key: "arbeitnow", name: "Arbeitnow", homepage: "https://www.arbeitnow.com", cacheMinutes: 60,
  description: "Free public job-board API (Europe-focused, many Germany-based roles).", coverage: "Latest jobs, mostly Europe; includes visa-sponsorship and remote roles.",
  async fetchRaw(ctx) {
    const out: any[] = [];
    for (const page of [1, 2]) {
      const d = await getJson("https://www.arbeitnow.com/api/job-board-api", { page }, cm(ctx, 60));
      out.push(...(d.data || []));
      if (!d.links?.next) break;
    }
    return out;
  },
  normalize(raw) {
    const name = (raw.company_name || "").trim();
    const remote = !!raw.remote;
    return {
      source: "arbeitnow", external_id: String(raw.slug), title: (raw.title || "").trim(), company_name: name, listing_url: raw.url, apply_url: null,
      location: raw.location || (remote ? "Remote" : null), is_remote: remote, workplace_type: remote ? "remote" : null,
      employment_type: (raw.job_types || []).join(", ") || null, posted_at: parseDate(raw.created_at),
      description_html: sanitizeHtml(raw.description), description_text: htmlToText(raw.description), tags: raw.tags || [],
      company: { name }, details_complete: true,
    };
  },
});

// Registry --------------------------------------------------------------------------------
export const ATS: Record<string, Adapter> = Object.fromEntries([greenhouse, lever, ashby, workable, smartrecruiters, recruitee].map((a) => [a.key, a]));
export const AGGREGATORS: Record<string, Adapter> = Object.fromEntries([remotive, remoteok, himalayas, jobicy, arbeitnow].map((a) => [a.key, a]));
export const SEARCHABLE: Record<string, Adapter> = { ...ATS, ...AGGREGATORS };

export interface Unavailable { key: string; name: string; homepage: string; reason: string }
export const UNAVAILABLE: Unavailable[] = [
  { key: "linkedin", name: "LinkedIn", homepage: "https://www.linkedin.com/jobs/", reason: "No public jobs API; LinkedIn's terms prohibit scraping. Use “Also search on LinkedIn” and the “Save to Job Radar” button instead." },
  { key: "indeed", name: "Indeed", homepage: "https://in.indeed.com", reason: "Indeed retired its public Job Search API; scraping is prohibited by its terms." },
  { key: "naukri", name: "Naukri", homepage: "https://www.naukri.com", reason: "No public API; terms prohibit automated access. Use “Also search on Naukri” and “Save to Job Radar”." },
  { key: "foundit", name: "Foundit (Monster India)", homepage: "https://www.foundit.in", reason: "No public API available for job search." },
  { key: "wellfound", name: "Wellfound (AngelList Talent)", homepage: "https://wellfound.com", reason: "No public API; protected by login and anti-bot measures. Many startups listed there also use Greenhouse/Lever/Ashby, which Job Radar does search." },
  { key: "internshala", name: "Internshala", homepage: "https://internshala.com", reason: "No public API; terms prohibit scraping. Use “Also search on Internshala” and “Save to Job Radar”." },
  { key: "unstop", name: "Unstop", homepage: "https://unstop.com", reason: "No documented public API for listings." },
  { key: "aicte", name: "AICTE Internship Portal", homepage: "https://internship.aicte-india.org", reason: "No public API; requires student login." },
];

export const isNode = () => typeof window === "undefined";
/** Adapters usable in the current runtime (browser or Node). */
export function usable(a: Adapter) {
  return a.browser || isNode();
}

export function sourceInfo() {
  const list = Object.values(SEARCHABLE).map((a) => ({
    key: a.key, name: a.name, kind: a.kind, homepage: a.homepage, description: a.description, coverage: a.coverage,
    requires_credentials: false, configured: usable(a),
    status_reason: usable(a) ? null : "Blocks direct browser access — searched by the daily GitHub monitoring job instead.",
    default_enabled: usable(a),
  }));
  return [
    ...list,
    ...UNAVAILABLE.map((u) => ({ key: u.key, name: u.name, kind: "unavailable", homepage: u.homepage, description: u.reason, coverage: "",
      requires_credentials: false, configured: false, status_reason: u.reason, default_enabled: false })),
  ];
}
export const sourceName = (key: string) => SEARCHABLE[key]?.name ?? UNAVAILABLE.find((u) => u.key === key)?.name ?? (key === "manual" ? "Saved manually" : key);
export const sourceKind = (key: string) => SEARCHABLE[key]?.kind ?? (UNAVAILABLE.some((u) => u.key === key) ? "unavailable" : null);
