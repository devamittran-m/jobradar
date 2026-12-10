/** Search runs and monitoring (port of search_service.py and monitoring.py). */
import { db, newId, touch, type CompanyCheck, type SearchRun, type SourceRun } from "./store";
import { ATS, SEARCHABLE, UNAVAILABLE, emptyResult, makeCtx, shortError, usable, type Adapter, type Ctx, type NormalizedJob, type SourceResult } from "./sources";
import { TitleMatcher, displayKeywords, parseQuery, type ParsedQuery } from "./roles";
import { boardsByPlatform, companyToRef, getOrCreateCompany, ingestJob, reconcileBoard, refreshCompanyCounts } from "./domain";
import { nowIso } from "./text";

const DETAIL_FETCH_LIMIT = 40;
const running = new Map<number, Promise<void>>();

export const defaultSources = () => Object.values(SEARCHABLE).filter(usable).map((a) => a.key);

export function createSearchRun(query: string, filters: Record<string, unknown> = {}, sources?: string[] | null,
                                savedSearchId: number | null = null, trigger = "manual"): SearchRun {
  const parsed = parseQuery(query);
  const selected = (sources?.length ? sources : defaultSources()).filter((s) => SEARCHABLE[s]);
  const now = nowIso();
  const sourceRuns: SourceRun[] = selected.map((key) => {
    const ok = usable(SEARCHABLE[key]);
    return { source: key, status: ok ? "pending" : "not_configured", result_count: 0, boards_checked: 0, boards_failed: 0,
      message: ok ? null : "Blocks direct browser access — searched by the daily GitHub monitoring job instead.", started_at: null, finished_at: null };
  });
  for (const u of UNAVAILABLE) sourceRuns.push({ source: u.key, status: "unavailable", result_count: 0, boards_checked: 0, boards_failed: 0, message: u.reason, started_at: null, finished_at: null });
  const run: SearchRun = {
    id: newId(), query: query.trim(), expanded_keywords: displayKeywords(parsed), filters, sources: selected, trigger, status: "pending",
    started_at: now, finished_at: null, raw_results: 0, unique_results: 0, duplicates_removed: 0, new_results: 0, companies_discovered: 0,
    saved_search_id: savedSearchId, source_runs: sourceRuns, error: null, updated_at: now,
  };
  db.runs[run.id] = run;
  db.results[run.id] = [];
  touch();
  return run;
}

export function isRunning(id: number) {
  return running.has(id);
}

/** Start (or resume) a run; resolves when every pending source has finished. */
export function startSearch(id: number): Promise<void> {
  const existing = running.get(id);
  if (existing) return existing;
  const p = runSearch(id).finally(() => running.delete(id));
  running.set(id, p);
  return p;
}

async function runSearch(id: number) {
  const run = db.runs[id];
  if (!run) return;
  run.status = "running";
  const parsed = parseQuery(run.query);
  const stats = { raw: run.raw_results, unique: new Set((db.results[id] || []).map((r) => r.opportunity_id)), new: run.new_results, companies: run.companies_discovered };
  const pending = run.source_runs.filter((sr) => (sr.status === "pending" || sr.status === "running") && SEARCHABLE[sr.source]);
  const ctx = makeCtx(parsed, boardsByPlatform(pending.map((p) => p.source).filter((k) => ATS[k])));
  touch(false);

  await Promise.all(pending.map(async (sr) => {
    const adapter = SEARCHABLE[sr.source];
    Object.assign(sr, { status: "running", started_at: nowIso(), result_count: 0, boards_checked: 0, boards_failed: 0, message: null });
    touch(false);
    try {
      const result = await adapter.fetchJobs(ctx, parsed);
      await enrichDetails(ctx, adapter, result);
      const count = storeResults(id, adapter, result, parsed, stats);
      let status = count ? "success" : "no_results";
      if (result.boards_failed && result.boards_failed >= Math.max(1, result.boards_checked)) status = "failed";
      else if (result.boards_failed) status = "partial";
      let msg = result.message;
      if (result.errors.length) {
        const shown = result.errors.slice(0, 5).join("; ");
        const more = result.errors.length > 5 ? ` (+${result.errors.length - 5} more)` : "";
        msg = `${msg ? msg + " " : ""}${result.boards_failed} of ${result.boards_checked} boards failed: ${shown}${more}`;
      }
      Object.assign(sr, { status, result_count: count, boards_checked: result.boards_checked, boards_failed: result.boards_failed, message: msg, finished_at: nowIso() });
    } catch (e) {
      Object.assign(sr, { status: "failed", message: shortError(e), finished_at: nowIso() });
    }
    syncStats(run, stats);
    touch(false);
  }));

  const srs = run.source_runs.filter((sr) => run.sources.includes(sr.source) && SEARCHABLE[sr.source] && sr.status !== "not_configured");
  const ok = srs.filter((sr) => ["success", "no_results", "partial"].includes(sr.status));
  const failed = srs.some((sr) => sr.status === "failed");
  run.status = srs.length && !ok.length ? "failed" : failed || srs.some((sr) => sr.status === "partial") ? "partial" : "completed";
  run.finished_at = nowIso();
  run.updated_at = run.finished_at;
  syncStats(run, stats);
  if (run.saved_search_id && db.savedSearches[run.saved_search_id]) {
    const ss = db.savedSearches[run.saved_search_id];
    ss.last_run_at = run.finished_at;
    ss.last_result_count = run.unique_results;
    ss.updated_at = run.finished_at;
  }
  refreshCompanyCounts();
  touch();
}

function syncStats(run: SearchRun, stats: { raw: number; unique: Set<number>; new: number; companies: number }) {
  run.raw_results = stats.raw;
  run.unique_results = stats.unique.size;
  run.duplicates_removed = Math.max(0, stats.raw - stats.unique.size);
  run.new_results = stats.new;
  run.companies_discovered = stats.companies;
  run.updated_at = nowIso();
}

async function enrichDetails(ctx: Ctx, adapter: Adapter, result: SourceResult) {
  const todo = result.jobs.filter((j) => !j.details_complete).slice(0, DETAIL_FETCH_LIMIT);
  if (!todo.length) return;
  const enriched = await Promise.all(todo.map((j) => adapter.fetchJobDetails(ctx, j).catch(() => j)));
  const byId = new Map(enriched.map((j) => [j.external_id, j]));
  result.jobs = result.jobs.map((j) => (j.details_complete ? j : byId.get(j.external_id) ?? j));
}

function storeResults(id: number, adapter: Adapter, result: SourceResult, parsed: ParsedQuery,
                      stats: { raw: number; unique: Set<number>; new: number; companies: number }): number {
  const matcher = new TitleMatcher(parsed);
  const results = (db.results[id] ||= []);
  const have = new Set(results.map((r) => r.opportunity_id));
  const touched = new Set<number>();
  let count = 0;
  if (adapter.kind !== "ats") {
    for (const ref of result.companies) {
      const [, created] = getOrCreateCompany(ref, adapter.key);
      stats.companies += created ? 1 : 0;
    }
  }
  for (const job of result.jobs) {
    const [score] = matcher.score(job.title);
    if (score <= 0) continue;
    const out = ingestJob(job);
    const o = out.opportunity;
    stats.raw++;
    if (stats.unique.has(o.id)) continue;
    stats.unique.add(o.id);
    stats.new += out.created ? 1 : 0;
    if (o.company_id) touched.add(o.company_id);
    if (!have.has(o.id)) {
      results.push({ opportunity_id: o.id, score, is_new: out.created });
      have.add(o.id);
      count++;
    }
  }
  for (const [cid, ids] of Object.entries(result.board_ids)) {
    const companyId = Number(cid);
    reconcileBoard(companyId, adapter.key, ids);
    touched.add(companyId);
    const c = db.companies[companyId];
    if (c) c.last_checked_at = nowIso();
  }
  if (touched.size) refreshCompanyCounts(touched);
  return count;
}

/** Resume searches that were cut off (tab closed). Older than 24h → marked interrupted. */
export function resumeInterrupted() {
  const now = Date.now();
  for (const run of Object.values(db.runs)) {
    if (!["pending", "running"].includes(run.status) || running.has(run.id)) continue;
    if (now - new Date(run.started_at).getTime() < 24 * 3600_000) startSearch(run.id);
    else {
      run.status = "interrupted";
      run.updated_at = nowIso();
    }
  }
}

// ---------------------------------------------------------------- monitoring
export async function refreshCompany(companyId: number): Promise<CompanyCheck> {
  const company = db.companies[companyId];
  const now = nowIso();
  const check: CompanyCheck = { id: newId(), company_id: companyId, checked_at: now, status: "success", jobs_found: 0, new_jobs: 0, removed_jobs: 0, changed_jobs: 0, error: null, updated_at: now };
  const hadSuccess = Object.values(db.checks).some((c) => c.company_id === companyId && c.status === "success");
  const adapter = company?.ats_platform ? ATS[company.ats_platform] : undefined;
  if (!company || !adapter || !company.ats_token) {
    check.status = "no_board";
    check.error = "No supported careers board (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee) is linked. Add the careers-page URL or use 'Detect board'.";
  } else {
    const ref = companyToRef(company);
    let jobs: NormalizedJob[] = [];
    try {
      jobs = await adapter.discoverCompanyJobs(makeCtx(null, {}, false), ref);
      const newTitles: string[] = [];
      for (const j of jobs) {
        const out = ingestJob(j, ref);
        if (out.created) newTitles.push(j.title);
        else if (out.changed) check.changed_jobs++;
      }
      check.jobs_found = jobs.length;
      check.new_jobs = newTitles.length;
      check.removed_jobs = adapter.fullFeed ? reconcileBoard(companyId, adapter.key, new Set(jobs.map((j) => j.external_id))) : 0;
      if (!adapter.fullFeed) check.error = "This platform is searched by keyword; only the latest 100 postings were checked.";
      refreshCompanyCounts(new Set([companyId]));
      if (company.is_tracked && newTitles.length && hadSuccess) {
        const preview = newTitles.slice(0, 5).join(", ") + (newTitles.length > 5 ? ` and ${newTitles.length - 5} more` : "");
        notify("company_new_jobs", `${newTitles.length} new opening(s) at ${company.name}`, preview, `/company/?id=${companyId}`);
      }
    } catch (e) {
      check.status = "failed";
      check.error = shortError(e);
    }
  }
  if (company) {
    company.last_checked_at = now;
    company.updated_at = now;
  }
  db.checks[check.id] = check;
  touch();
  return check;
}

export function notify(kind: string, title: string, body: string | null = null, link: string | null = null) {
  const now = nowIso();
  const n = { id: newId(), kind, title: title.slice(0, 255), body, link, is_read: false, created_at: now, updated_at: now };
  db.notifications[n.id] = n;
  return n;
}

export function expireListings(): number {
  const now = new Date();
  const cutoff = new Date(now.getTime() - 30 * 86400_000).toISOString();
  let n = 0;
  for (const o of Object.values(db.opportunities)) {
    if (o.status !== "active") continue;
    if ((o.deadline && o.deadline < now.toISOString()) || o.last_seen_at < cutoff) {
      o.status = "expired";
      o.updated_at = now.toISOString();
      n++;
    }
  }
  if (n) refreshCompanyCounts();
  return n;
}

/** Refresh auto-refresh saved searches not run in `staleHours`, plus tracked companies. Returns a summary. */
export async function runMonitoring(opts: { staleHours?: number; maxCompanies?: number } = {}) {
  const stale = (opts.staleHours ?? 20) * 3600_000;
  const summary = { saved_searches: [] as { id: number; name: string; status: string; new: number; titles: string[] }[], companies: [] as { id: number; name: string; status: string; new: number }[], expired: 0 };
  for (const ss of Object.values(db.savedSearches)) {
    if (!ss.auto_refresh) continue;
    if (ss.last_run_at && Date.now() - new Date(ss.last_run_at).getTime() < stale) continue;
    const run = createSearchRun(ss.query, ss.filters, ss.sources, ss.id, "scheduled");
    await startSearch(run.id);
    const fresh = (db.results[run.id] || []).filter((r) => r.is_new).map((r) => db.opportunities[r.opportunity_id]).filter(Boolean);
    const titles = fresh.slice(0, 5).map((o) => `${o.title} — ${o.company_name}`);
    summary.saved_searches.push({ id: ss.id, name: ss.name, status: run.status, new: run.new_results, titles });
    if (ss.notify && run.new_results) {
      notify("saved_search_new", `${run.new_results} new result(s) for “${ss.name}”`, titles.join("\n"), `/discover/?search=${run.id}`);
    }
  }
  const tracked = Object.values(db.companies).filter((c) => c.is_tracked)
    .sort((a, b) => (a.last_checked_at || "").localeCompare(b.last_checked_at || "")).slice(0, opts.maxCompanies ?? 60);
  for (const c of tracked) {
    const check = await refreshCompany(c.id);
    summary.companies.push({ id: c.id, name: c.name, status: check.status, new: check.new_jobs });
  }
  summary.expired = expireListings();
  db.meta.last_monitoring_at = nowIso();
  touch();
  return summary;
}

export { emptyResult };
