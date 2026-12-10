/**
 * Sync between devices through a PRIVATE GitHub repository (GitHub Contents API).
 * - jobradar.json holds your personal data (applications, saved jobs, searches, companies, notes...).
 * - files/<id>.<ext> holds uploaded resumes / cover letters.
 * Search-result caches stay on each device; they can always be re-fetched.
 */
import { companyMatchKey, resetIndexes } from "./domain";
import { db, fileStore, onChange, remove, SYNCED_TABLES, touch, type Doc, type State, type Tombstone } from "./store";
import { nowIso } from "./text";

export interface SyncConfig { owner: string; repo: string; token: string; branch?: string }
export interface SyncStatus { configured: boolean; state: "idle" | "syncing" | "error" | "off"; last_sync_at: string | null; error: string | null; repo: string | null }

const CFG_KEY = "jobradar.sync";
const DATA_PATH = "jobradar.json";
let cfg: SyncConfig | null = null;
let status: SyncStatus = { configured: false, state: "off", last_sync_at: null, error: null, repo: null };
const statusListeners = new Set<(s: SyncStatus) => void>();

function setStatus(p: Partial<SyncStatus>) {
  status = { ...status, ...p };
  statusListeners.forEach((l) => l(status));
}
export const getSyncStatus = () => status;
export function onSyncStatus(fn: (s: SyncStatus) => void) {
  statusListeners.add(fn);
  return () => statusListeners.delete(fn);
}

export function loadSyncConfig(): SyncConfig | null {
  if (typeof localStorage === "undefined") return cfg;
  try {
    cfg = JSON.parse(localStorage.getItem(CFG_KEY) || "null");
  } catch {
    cfg = null;
  }
  setStatus({ configured: !!cfg, state: cfg ? "idle" : "off", repo: cfg ? `${cfg.owner}/${cfg.repo}` : null, last_sync_at: (db.meta.last_sync_at as string) || null });
  return cfg;
}
export function setSyncConfig(c: SyncConfig | null, persist = true) {
  cfg = c;
  if (persist && typeof localStorage !== "undefined") {
    if (c) localStorage.setItem(CFG_KEY, JSON.stringify(c));
    else localStorage.removeItem(CFG_KEY);
  }
  if (!c) delete db.meta.sync_sha;
  setStatus({ configured: !!c, state: c ? "idle" : "off", repo: c ? `${c.owner}/${c.repo}` : null, error: null });
}

// ---------------------------------------------------------------- GitHub API
async function gh(path: string, init: RequestInit = {}, accept = "application/vnd.github+json"): Promise<Response> {
  if (!cfg) throw new Error("Sync is not set up");
  return fetch(`https://api.github.com${path}`, {
    ...init, cache: "no-store",
    headers: { Accept: accept, Authorization: `Bearer ${cfg.token}`, "X-GitHub-Api-Version": "2022-11-28", ...(init.headers || {}) },
  });
}
const repoPath = (p: string) => `/repos/${cfg!.owner}/${cfg!.repo}/contents/${p.split("/").map(encodeURIComponent).join("/")}`;
const ref = () => (cfg?.branch ? `?ref=${encodeURIComponent(cfg.branch)}` : "");

function b64encode(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64");
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64decode(str: string): Uint8Array {
  if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(str, "base64"));
  const bin = atob(str.replace(/\s/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function explain(res: Response, what: string): Promise<never> {
  let msg = `${what} failed (HTTP ${res.status})`;
  if (res.status === 401) msg = "GitHub rejected the token (expired or wrong). Create a new one and reconnect.";
  else if (res.status === 403) msg = "The token has no permission for this repository. It needs Contents: Read and write.";
  else if (res.status === 404) msg = "Repository not found, or the token can't access it.";
  throw new Error(msg);
}

async function getFile(path: string): Promise<{ sha: string; bytes: Uint8Array } | null> {
  const meta = await gh(repoPath(path) + ref());
  if (meta.status === 404) return null;
  if (!meta.ok) return explain(meta, "Reading from GitHub");
  const m = await meta.json();
  if (m.content && m.encoding === "base64") return { sha: m.sha, bytes: b64decode(m.content) };
  const raw = await gh(repoPath(path) + ref(), {}, "application/vnd.github.raw");
  if (!raw.ok) return explain(raw, "Reading from GitHub");
  return { sha: m.sha, bytes: new Uint8Array(await raw.arrayBuffer()) };
}

async function putFile(path: string, bytes: Uint8Array, sha: string | null, message: string): Promise<string | "conflict"> {
  const res = await gh(repoPath(path), {
    method: "PUT",
    body: JSON.stringify({ message, content: b64encode(bytes), ...(sha ? { sha } : {}), ...(cfg?.branch ? { branch: cfg.branch } : {}) }),
  });
  if (res.status === 409 || res.status === 422) return "conflict";
  if (!res.ok) return explain(res, "Saving to GitHub");
  return (await res.json()).content.sha;
}

async function deleteFile(path: string) {
  const meta = await gh(repoPath(path) + ref());
  if (!meta.ok) return;
  const { sha } = await meta.json();
  await gh(repoPath(path), { method: "DELETE", body: JSON.stringify({ message: `Delete ${path}`, sha, ...(cfg?.branch ? { branch: cfg.branch } : {}) }) });
}

/** Check the repository exists, is private and writable. */
export async function verifyRepo(c: SyncConfig): Promise<void> {
  const prev = cfg;
  cfg = c;
  try {
    const res = await gh(`/repos/${c.owner}/${c.repo}`);
    if (!res.ok) await explain(res, "Opening the repository");
    const r = await res.json();
    if (!r.private) throw new Error("This repository is PUBLIC. Your data must go in a private repository — create a private one (e.g. jobradar-data).");
    if (r.permissions && !r.permissions.push) throw new Error("The token can read but not write this repository. Give it Contents: Read and write.");
  } finally {
    cfg = prev;
  }
}

// ---------------------------------------------------------------- export / merge
type Rec = { id: number; updated_at: string };

export function exportPayload(): Record<string, unknown> {
  const tracked = new Set(Object.values(db.applications).map((a) => a.opportunity_id).filter(Boolean));
  // Latest run of each saved search travels with its results, so monitoring results are visible everywhere.
  const latest = new Map<number, number>();
  for (const r of Object.values(db.runs)) {
    if (!r.saved_search_id) continue;
    const cur = latest.get(r.saved_search_id);
    if (!cur || db.runs[cur].started_at < r.started_at) latest.set(r.saved_search_id, r.id);
  }
  const results: Record<number, unknown> = {};
  const fromResults = new Set<number>();
  for (const rid of latest.values()) {
    const rs = (db.results[rid] || []).slice(0, 150);
    results[rid] = rs;
    rs.forEach((r) => fromResults.add(r.opportunity_id));
  }
  const opps = Object.values(db.opportunities).filter((o) => o.saved_at || o.is_shortlisted || o.notes || tracked.has(o.id) || fromResults.has(o.id));
  const oppIds = new Set(opps.map((o) => o.id));
  const notifications = Object.values(db.notifications).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 300);
  const pick = <T extends Rec>(t: Record<number, T>, keep?: (r: T) => boolean) => Object.values(t).filter((r) => !keep || keep(r));
  return {
    format: 1, exported_at: nowIso(), settings: db.settings, tombstones: db.tombstones,
    companies: pick(db.companies), checks: pick(db.checks), opportunities: opps,
    snapshots: pick(db.snapshots, (s) => oppIds.has(s.opportunity_id) || (s.application_id !== null && !!db.applications[s.application_id])),
    applications: pick(db.applications), history: pick(db.history), events: pick(db.events), docs: pick(db.docs),
    savedSearches: pick(db.savedSearches), runs: pick(db.runs), notifications, results,
  };
}

/** Merge a remote payload into the local database. Newer `updated_at` wins; deletions travel as tombstones. */
export function mergePayload(remote: Record<string, any>) {
  const tomb = new Map<string, Tombstone>();
  for (const t of [...db.tombstones, ...((remote.tombstones as Tombstone[]) || [])]) {
    const k = `${t.table}:${t.id}`;
    if (!tomb.has(k) || tomb.get(k)!.at < t.at) tomb.set(k, t);
  }
  db.tombstones = [...tomb.values()];
  for (const table of SYNCED_TABLES) {
    const local = db[table] as unknown as Record<number, Rec>;
    for (const rec of (remote[table] as Rec[]) || []) {
      const t = tomb.get(`${table}:${rec.id}`);
      if (t && t.at >= rec.updated_at) continue;
      const mine = local[rec.id];
      if (!mine || rec.updated_at > mine.updated_at) local[rec.id] = rec;
    }
    for (const rec of Object.values(local)) {
      const t = tomb.get(`${table}:${rec.id}`);
      if (t && t.at >= rec.updated_at) delete local[rec.id];
    }
  }
  if (remote.settings && remote.settings.updated_at > db.settings.updated_at) db.settings = remote.settings;
  for (const [rid, rs] of Object.entries((remote.results as Record<string, any[]>) || {})) {
    if (db.runs[Number(rid)] && !(db.results[Number(rid)] || []).length) db.results[Number(rid)] = rs;
  }
  dedupeAfterMerge();
  // Status changes are recorded as history rows (which never conflict), so the latest one is authoritative:
  // a status set on one device survives an unrelated edit (e.g. notes) made on another device before syncing.
  const latest = new Map<number, { to: string; at: string }>();
  for (const h of Object.values(db.history)) {
    const cur = latest.get(h.application_id);
    if (!cur || h.changed_at > cur.at) latest.set(h.application_id, { to: h.to_status, at: h.changed_at });
  }
  for (const a of Object.values(db.applications)) {
    const l = latest.get(a.id);
    if (l && a.status !== l.to) a.status = l.to as typeof a.status;
  }
}

/** Two devices may discover the same company / job independently: fold duplicates into one record. */
function dedupeAfterMerge() {
  const now = nowIso();
  const keepCompany = new Map<string, number>();
  const remapC = new Map<number, number>();
  for (const c of Object.values(db.companies).sort((a, b) => a.id - b.id)) {
    const keys = [`n:${companyMatchKey(c.name)}`, ...(c.ats_platform && c.ats_token ? [`b:${c.ats_platform}:${c.ats_token}`] : [])];
    const hit = keys.map((k) => keepCompany.get(k)).find((x) => x !== undefined);
    if (hit !== undefined && hit !== c.id) {
      const keeper = db.companies[hit];
      keeper.is_tracked ||= c.is_tracked;
      keeper.notes ||= c.notes;
      keeper.updated_at = now;
      remapC.set(c.id, hit);
      remove("companies", c.id);
    } else keys.forEach((k) => keepCompany.set(k, c.id));
  }
  const keepOpp = new Map<string, number>();
  const remapO = new Map<number, number>();
  for (const o of Object.values(db.opportunities).sort((a, b) => a.id - b.id)) {
    if (o.company_id && remapC.has(o.company_id)) o.company_id = remapC.get(o.company_id)!;
    const keys = o.sources.map((s) => `${s.source}:${s.external_id}`);
    const hit = keys.map((k) => keepOpp.get(k)).find((x) => x !== undefined);
    if (hit !== undefined && hit !== o.id) {
      const k = db.opportunities[hit];
      k.saved_at ||= o.saved_at;
      k.is_shortlisted ||= o.is_shortlisted;
      k.notes ||= o.notes;
      for (const s of o.sources) if (!k.sources.some((x) => x.source === s.source && x.external_id === s.external_id)) k.sources.push(s);
      k.updated_at = now;
      remapO.set(o.id, hit);
      remove("opportunities", o.id);
    } else keys.forEach((key) => keepOpp.set(key, o.id));
  }
  if (remapC.size || remapO.size) {
    for (const a of Object.values(db.applications)) {
      if (a.company_id && remapC.has(a.company_id)) Object.assign(a, { company_id: remapC.get(a.company_id), updated_at: now });
      if (a.opportunity_id && remapO.has(a.opportunity_id)) Object.assign(a, { opportunity_id: remapO.get(a.opportunity_id), updated_at: now });
    }
    for (const ch of Object.values(db.checks)) if (remapC.has(ch.company_id)) ch.company_id = remapC.get(ch.company_id)!;
    for (const s of Object.values(db.snapshots)) if (remapO.has(s.opportunity_id)) s.opportunity_id = remapO.get(s.opportunity_id)!;
    for (const rs of Object.values(db.results)) for (const r of rs) if (remapO.has(r.opportunity_id)) r.opportunity_id = remapO.get(r.opportunity_id)!;
  }
  resetIndexes();
}

// ---------------------------------------------------------------- sync
let inFlight: Promise<void> | null = null;
let again = false;

export function syncNow(): Promise<void> {
  if (!cfg) return Promise.resolve();
  if (inFlight) {
    again = true;
    return inFlight;
  }
  inFlight = (async () => {
    setStatus({ state: "syncing", error: null });
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const remote = await getFile(DATA_PATH);
        if (remote) mergePayload(JSON.parse(new TextDecoder().decode(remote.bytes)));
        const bytes = new TextEncoder().encode(JSON.stringify(exportPayload()));
        const sha = await putFile(DATA_PATH, bytes, remote?.sha ?? null, "Job Radar sync");
        if (sha !== "conflict") break;
        if (attempt === 3) throw new Error("Another device kept changing the data; will retry shortly.");
      }
      db.meta.last_sync_at = nowIso();
      touch(false);
      await syncFiles();
      setStatus({ state: "idle", last_sync_at: db.meta.last_sync_at as string, error: null });
    } catch (e) {
      setStatus({ state: "error", error: (e as Error).message });
      throw e;
    } finally {
      inFlight = null;
      if (again) {
        again = false;
        setTimeout(() => syncNow().catch(() => {}), 1500);
      }
    }
  })();
  return inFlight;
}

const extOf = (d: Doc) => (d.original_filename.toLowerCase().endsWith(".docx") ? ".docx" : ".pdf");

/** Upload resumes that only exist on this device; delete remote copies of deleted documents. */
export async function syncFiles() {
  if (!cfg || typeof indexedDB === "undefined") return;
  let changed = false;
  for (const d of Object.values(db.docs)) {
    if (d.remote_path) continue;
    const blob = await fileStore.get(d.id);
    if (!blob) continue;
    const path = `files/${d.id}${extOf(d)}`;
    const sha = await putFile(path, new Uint8Array(await blob.arrayBuffer()), null, `Add ${d.kind === "resumes" ? "resume" : "cover letter"} ${d.name}`);
    if (sha !== "conflict") {
      d.remote_path = path;
      d.updated_at = nowIso();
      changed = true;
    } else {
      d.remote_path = path; // already uploaded by an earlier attempt
      changed = true;
    }
  }
  const done = new Set((db.meta.deleted_files as string[]) || []);
  for (const t of db.tombstones) {
    if (t.table !== "docs") continue;
    for (const ext of [".pdf", ".docx"]) {
      const p = `files/${t.id}${ext}`;
      if (done.has(p)) continue;
      await deleteFile(p).catch(() => {});
      done.add(p);
    }
  }
  db.meta.deleted_files = [...done].slice(-500);
  if (changed) {
    touch();
  }
}

/** A document's file: from this device, or downloaded from the sync repository. */
export async function getDocBlob(d: Doc): Promise<Blob | null> {
  const local = await fileStore.get(d.id).catch(() => undefined);
  if (local) return local;
  if (!d.remote_path || !cfg) return null;
  const f = await getFile(d.remote_path);
  if (!f) return null;
  const blob = new Blob([f.bytes.slice().buffer as ArrayBuffer], { type: d.content_type });
  await fileStore.put(d.id, blob).catch(() => {});
  return blob;
}

// ---------------------------------------------------------------- automatic sync (browser)
let timer: ReturnType<typeof setTimeout> | null = null;
export function startAutoSync() {
  onChange(() => {
    if (!cfg) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => syncNow().catch(() => {}), 5000);
  });
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && cfg) syncNow().catch(() => {});
    });
    setInterval(() => {
      if (cfg && document.visibilityState === "visible") syncNow().catch(() => {});
    }, 3 * 60_000);
  }
}

export type { State };
