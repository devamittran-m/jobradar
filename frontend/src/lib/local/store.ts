/**
 * In-browser database. The whole state lives in memory and is persisted to IndexedDB
 * (debounced). Node scripts (GitHub Actions monitoring) use it purely in memory.
 */
import { nowIso } from "./text";

export type Json = Record<string, unknown>;

export interface Company {
  id: number; name: string; slug: string; website: string | null; careers_url: string | null; linkedin_url: string | null;
  logo_url: string | null; industry: string | null; domain: string | null; headquarters: string | null; locations: string[] | null;
  description: string | null; ats_platform: string | null; ats_token: string | null; is_tracked: boolean; india_presence: boolean;
  discovered_via: string | null; notes: string | null; active_vacancies: number; last_checked_at: string | null;
  created_at: string; updated_at: string;
}
export interface CompanyCheck {
  id: number; company_id: number; checked_at: string; status: string; jobs_found: number; new_jobs: number;
  removed_jobs: number; changed_jobs: number; error: string | null; updated_at: string;
}
export interface OppSource { source: string; external_id: string; listing_url: string | null; apply_url: string | null; first_seen_at: string; last_seen_at: string }
export interface Opportunity {
  id: number; company_id: number | null; company_name: string; title: string; normalized_title: string; dedupe_key: string;
  source: string; external_id: string | null; status: string; location: string | null; region: string | null; is_remote: boolean;
  workplace_type: string | null; opportunity_type: string; employment_type: string | null; experience_level: string;
  experience_text: string | null; department: string | null; industry: string | null; salary_text: string | null;
  salary_min: number | null; salary_max: number | null; salary_currency: string | null; salary_period: string | null;
  pay_status: string; posted_at: string | null; deadline: string | null; description_html: string | null;
  description_text: string | null; responsibilities: string[] | null; qualifications: string[] | null;
  preferred_skills: string[] | null; tags: string[] | null; listing_url: string | null; apply_url: string | null;
  careers_url: string | null; logo_url: string | null; listing_url_ok: boolean | null; apply_url_ok: boolean | null;
  details_fetched: boolean; first_seen_at: string; last_seen_at: string; last_verified_at: string | null;
  removed_at: string | null; content_hash: string | null; is_shortlisted: boolean; notes: string | null;
  saved_at: string | null; sources: OppSource[]; created_at: string; updated_at: string;
}
export interface Snapshot { id: number; opportunity_id: number; application_id: number | null; reason: string; captured_at: string; data: Json; updated_at: string }
export interface Application {
  id: number; opportunity_id: number | null; company_id: number | null; company_name: string; job_title: string;
  opportunity_type: string; location: string | null; listing_url: string | null; apply_url: string | null; status: string;
  date_discovered: string | null; date_saved: string | null; date_applied: string | null; follow_up_date: string | null;
  resume_id: number | null; cover_letter_id: number | null; recruiter_name: string | null; recruiter_email: string | null;
  recruiter_contact: string | null; callback_received: boolean; rejection_reason: string | null; offer_details: string | null;
  notes: string | null; created_at: string; updated_at: string;
}
export interface HistoryRow { id: number; application_id: number; from_status: string | null; to_status: string; note: string | null; changed_at: string; updated_at: string }
export interface AppEvent { id: number; application_id: number; kind: string; title: string | null; scheduled_at: string; completed: boolean; notes: string | null; created_at: string; updated_at: string }
export interface Doc {
  id: number; kind: "resumes" | "cover-letters"; name: string; notes: string | null; original_filename: string; content_type: string;
  size_bytes: number; remote_path: string | null; created_at: string; updated_at: string;
}
export interface SavedSearch {
  id: number; name: string; query: string; filters: Json; sources: string[] | null; auto_refresh: boolean; notify: boolean;
  last_run_at: string | null; last_result_count: number | null; created_at: string; updated_at: string;
}
export interface SourceRun {
  source: string; status: string; result_count: number; boards_checked: number; boards_failed: number; message: string | null;
  started_at: string | null; finished_at: string | null;
}
export interface SearchRun {
  id: number; query: string; expanded_keywords: string[]; filters: Json; sources: string[]; trigger: string; status: string;
  started_at: string; finished_at: string | null; raw_results: number; unique_results: number; duplicates_removed: number;
  new_results: number; companies_discovered: number; saved_search_id: number | null; source_runs: SourceRun[]; error: string | null;
  updated_at: string;
}
export interface SearchResult { opportunity_id: number; score: number; is_new: boolean }
export interface Notification { id: number; kind: string; title: string; body: string | null; link: string | null; is_read: boolean; created_at: string; updated_at: string }
export interface Tombstone { table: string; id: number; at: string }

export interface State {
  version: number;
  companies: Record<number, Company>;
  checks: Record<number, CompanyCheck>;
  opportunities: Record<number, Opportunity>;
  snapshots: Record<number, Snapshot>;
  applications: Record<number, Application>;
  history: Record<number, HistoryRow>;
  events: Record<number, AppEvent>;
  docs: Record<number, Doc>;
  savedSearches: Record<number, SavedSearch>;
  runs: Record<number, SearchRun>;
  results: Record<number, SearchResult[]>;
  notifications: Record<number, Notification>;
  settings: { values: Json; updated_at: string };
  tombstones: Tombstone[];
  meta: Json;
}

export const SYNCED_TABLES = ["companies", "checks", "opportunities", "snapshots", "applications", "history", "events", "docs", "savedSearches", "runs", "notifications"] as const;
export type TableName = (typeof SYNCED_TABLES)[number];

export function emptyState(): State {
  return {
    version: 0, companies: {}, checks: {}, opportunities: {}, snapshots: {}, applications: {}, history: {}, events: {}, docs: {},
    savedSearches: {}, runs: {}, results: {}, notifications: {}, settings: { values: {}, updated_at: "1970-01-01T00:00:00.000Z" },
    tombstones: [], meta: {},
  };
}

export let db: State = emptyState();
export function replaceState(s: State) {
  db = s;
}

// ---------------------------------------------------------------- ids
let lastId = 0;
/** Globally unique numeric ids (timestamp-based) so records created on different devices never collide. */
export function newId(): number {
  lastId = Math.max(Date.now() * 1000 + Math.floor(Math.random() * 1000), lastId + 1);
  return lastId;
}

// ---------------------------------------------------------------- change tracking & persistence
type Listener = () => void;
const listeners = new Set<Listener>();
export function onChange(fn: Listener) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export interface Persistence {
  load(): Promise<State | null>;
  save(state: State): Promise<void>;
  loadVersion?(): Promise<number | null>;
}
let persistence: Persistence | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

export function setPersistence(p: Persistence | null) {
  persistence = p;
}

/** Call after every mutation. `userChange` = false for cache-only updates that need no sync. */
export function touch(userChange = true) {
  db.version += 1;
  if (persistence) {
    if (saveTimer) clearTimeout(saveTimer);
    // Your own changes are written right away (so closing the tab can't lose them); bulk search updates are batched.
    saveTimer = setTimeout(() => {
      saveTimer = null;
      persistence?.save(db).catch((e) => console.error("Job Radar: could not save data", e));
    }, userChange ? 0 : 400);
  }
  if (userChange) listeners.forEach((l) => l());
}

export async function flush() {
  if (saveTimer && persistence) {
    clearTimeout(saveTimer);
    saveTimer = null;
    await persistence.save(db);
  }
}

export function remove(table: TableName, id: number) {
  const t = db[table] as Record<number, unknown>;
  if (t[id] !== undefined) delete t[id];
  db.tombstones.push({ table, id, at: nowIso() });
  if (db.tombstones.length > 5000) db.tombstones = db.tombstones.slice(-4000);
}

// ---------------------------------------------------------------- IndexedDB (browser)
const DB_NAME = "jobradar";
let conn: Promise<IDBDatabase> | null = null;
function idb(): Promise<IDBDatabase> {
  // One shared connection, so a save starts writing immediately (important when the page is about to unload).
  if (conn) return conn;
  conn = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("kv");
      req.result.createObjectStore("files");
    };
    req.onsuccess = () => {
      req.result.onclose = () => (conn = null);
      req.result.onversionchange = () => { req.result.close(); conn = null; };
      resolve(req.result);
    };
    req.onerror = () => { conn = null; reject(req.error); };
  });
  return conn;
}
async function kv<T>(store: "kv" | "files", mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await idb();
  return new Promise<T>((resolve, reject) => {
    const tx = d.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result as T);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const indexedDbPersistence: Persistence = {
  async load() {
    return (await kv<State | undefined>("kv", "readonly", (s) => s.get("state"))) ?? null;
  },
  async save(state) {
    await kv("kv", "readwrite", (s) => {
      s.put(state, "state");
      return s.put(state.version, "version");
    });
  },
  async loadVersion() {
    return (await kv<number | undefined>("kv", "readonly", (s) => s.get("version"))) ?? null;
  },
};

export const fileStore = {
  get: (id: number) => kv<Blob | undefined>("files", "readonly", (s) => s.get(id)),
  put: (id: number, blob: Blob) => kv("files", "readwrite", (s) => s.put(blob, id)),
  del: (id: number) => kv("files", "readwrite", (s) => s.delete(id)),
};
