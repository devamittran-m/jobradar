"use client";
/**
 * Typed client for the Job Radar FastAPI backend.
 * The backend URL comes from NEXT_PUBLIC_API_URL (public, contains no secrets).
 * If the backend requires an access token, it is kept in localStorage and sent as a Bearer header.
 */

export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "");
/** Browser mode: no server configured, the whole backend runs in this browser (GitHub Pages build). */
export const LOCAL_MODE = !API_URL;
const TOKEN_KEY = "jobradar.token";

export function getToken() {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}
export function setToken(token: string | null) {
  if (token) window.localStorage.setItem(TOKEN_KEY, token);
  else window.localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Params = Record<string, string | number | boolean | null | undefined | (string | number)[]>;

export function qs(params?: Params) {
  if (!params) return "";
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v)) v.forEach((x) => sp.append(k, String(x)));
    else sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export async function api<T = unknown>(path: string, init: RequestInit & { params?: Params } = {}): Promise<T> {
  const { params, headers, ...rest } = init;
  if (LOCAL_MODE) {
    const { localRequest } = await import("./local");
    const { LocalApiError } = await import("./local/router");
    let body: unknown = rest.body ?? null;
    if (typeof body === "string") body = body ? JSON.parse(body) : null;
    try {
      return (await localRequest(rest.method || "GET", `${path}${qs(params)}`, body)) as T;
    } catch (e) {
      if (e instanceof LocalApiError) throw new ApiError(e.status, e.message);
      throw new ApiError(500, e instanceof Error ? e.message : String(e));
    }
  }
  const h = new Headers(headers);
  const token = getToken();
  if (token) h.set("Authorization", `Bearer ${token}`);
  if (rest.body && !(rest.body instanceof FormData) && !h.has("Content-Type")) h.set("Content-Type", "application/json");
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api${path}${qs(params)}`, { ...rest, headers: h, cache: "no-store" });
  } catch {
    throw new ApiError(0, `Cannot reach the Job Radar backend at ${API_URL}. Is it running?`);
  }
  if (res.status === 401 && typeof window !== "undefined" && !path.startsWith("/auth")) {
    window.dispatchEvent(new Event("jobradar:unauthorized"));
  }
  if (!res.ok) {
    let msg = res.statusText;
    try {
      const body = await res.json();
      msg = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
    } catch {
      /* ignore */
    }
    throw new ApiError(res.status, msg || `Request failed (${res.status})`);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const post = <T,>(path: string, body?: unknown) => api<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
export const patch = <T,>(path: string, body: unknown) => api<T>(path, { method: "PATCH", body: JSON.stringify(body) });
export const put = <T,>(path: string, body: unknown) => api<T>(path, { method: "PUT", body: JSON.stringify(body) });
export const del = <T = void,>(path: string) => api<T>(path, { method: "DELETE" });

async function fetchBlob(path: string, inline: boolean): Promise<Blob> {
  if (LOCAL_MODE) {
    const { initLocal } = await import("./local");
    const { db } = await import("./local/store");
    const { getDocBlob } = await import("./local/sync");
    await initLocal();
    const id = Number(path.split("/").filter(Boolean)[1]);
    const doc = db.docs[id];
    const blob = doc ? await getDocBlob(doc) : null;
    if (!blob) throw new ApiError(404, "File not available on this device. Connect sync in Settings to fetch it from your data repository.");
    return blob;
  }
  const token = getToken();
  const res = await fetch(`${API_URL}/api${path}${inline ? "?inline=true" : ""}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new ApiError(res.status, "Download failed");
  return res.blob();
}

export async function downloadFile(path: string, filename: string, inline = false) {
  const blob = await fetchBlob(path, inline);
  const url = URL.createObjectURL(blob);
  if (inline) {
    window.open(url, "_blank", "noopener");
  } else {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// ------------------------------------------------------------------ types
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export interface CompanyBrief {
  id: number;
  name: string;
  slug: string;
  logo_url: string | null;
  industry: string | null;
  careers_url: string | null;
  website: string | null;
  ats_platform: string | null;
  active_vacancies: number;
  last_checked_at: string | null;
  is_tracked: boolean;
  india_presence: boolean;
}

export interface Company extends CompanyBrief {
  linkedin_url: string | null;
  domain: string | null;
  headquarters: string | null;
  locations: string[] | null;
  description: string | null;
  ats_token: string | null;
  discovered_via: string | null;
  notes: string | null;
  created_at: string;
  saved_count: number;
  application_count: number;
}

export interface CompanyCheck {
  id: number;
  checked_at: string;
  status: string;
  jobs_found: number;
  new_jobs: number;
  removed_jobs: number;
  changed_jobs: number;
  error: string | null;
}

export interface Opportunity {
  id: number;
  title: string;
  company_id: number | null;
  company_name: string;
  logo_url: string | null;
  location: string | null;
  region: string | null;
  is_remote: boolean;
  workplace_type: string | null;
  opportunity_type: string;
  employment_type: string | null;
  experience_level: string;
  salary_text: string | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  salary_period: string | null;
  pay_status: string;
  posted_at: string | null;
  deadline: string | null;
  source: string;
  listing_url: string | null;
  apply_url: string | null;
  status: string;
  industry: string | null;
  department: string | null;
  is_shortlisted: boolean;
  is_saved: boolean;
  application_id: number | null;
  last_verified_at: string | null;
  first_seen_at: string;
  score?: number | null;
  is_new?: boolean | null;
}

export interface Snapshot {
  id: number;
  reason: string;
  captured_at: string;
  data: Record<string, unknown>;
}

export interface OpportunityDetail extends Opportunity {
  description_html: string | null;
  description_text: string | null;
  responsibilities: string[] | null;
  qualifications: string[] | null;
  preferred_skills: string[] | null;
  tags: string[] | null;
  experience_text: string | null;
  careers_url: string | null;
  listing_url_ok: boolean | null;
  apply_url_ok: boolean | null;
  details_fetched: boolean;
  removed_at: string | null;
  notes: string | null;
  saved_at: string | null;
  sources: { source: string; external_id: string; listing_url: string | null; apply_url: string | null; first_seen_at: string; last_seen_at: string }[];
  company: CompanyBrief | null;
  snapshots: Snapshot[];
}

export interface SourceRun {
  source: string;
  name: string | null;
  kind: string | null;
  status: string;
  result_count: number;
  boards_checked: number;
  boards_failed: number;
  message: string | null;
  started_at: string | null;
  finished_at: string | null;
}

export interface SearchFilters {
  location?: string;
  region?: "india" | "international" | "remote";
  experience?: string[];
  types?: string[];
  company?: string;
  industry?: string;
  posted_within_days?: number;
  deadline_before?: string;
  pay?: "paid" | "unpaid" | "disclosed";
  sources?: string[];
}

export interface SearchRun {
  id: number;
  query: string;
  expanded_keywords: string[];
  filters: SearchFilters;
  sources: string[] | null;
  trigger: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  raw_results: number;
  unique_results: number;
  duplicates_removed: number;
  new_results: number;
  companies_discovered: number;
  saved_search_id: number | null;
  source_runs: SourceRun[];
}

export interface SavedSearch {
  id: number;
  name: string;
  query: string;
  filters: SearchFilters;
  sources: string[] | null;
  auto_refresh: boolean;
  notify: boolean;
  last_run_at: string | null;
  last_result_count: number | null;
  created_at: string;
  last_search_id: number | null;
}

export interface SourceInfo {
  key: string;
  name: string;
  kind: string;
  homepage: string;
  description: string;
  coverage: string;
  requires_credentials: boolean;
  configured: boolean;
  status_reason: string | null;
  default_enabled: boolean;
}

export interface AppEvent {
  id: number;
  application_id: number;
  kind: string;
  title: string | null;
  scheduled_at: string;
  completed: boolean;
  notes: string | null;
}

export interface Application {
  id: number;
  opportunity_id: number | null;
  company_id: number | null;
  company_name: string;
  job_title: string;
  opportunity_type: string;
  location: string | null;
  listing_url: string | null;
  apply_url: string | null;
  status: string;
  date_discovered: string | null;
  date_saved: string | null;
  date_applied: string | null;
  follow_up_date: string | null;
  resume_id: number | null;
  cover_letter_id: number | null;
  resume_name: string | null;
  cover_letter_name: string | null;
  recruiter_name: string | null;
  recruiter_email: string | null;
  recruiter_contact: string | null;
  callback_received: boolean;
  rejection_reason: string | null;
  offer_details: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  next_event: AppEvent | null;
}

export interface ApplicationDetail extends Application {
  history: { id: number; from_status: string | null; to_status: string; note: string | null; changed_at: string }[];
  events: AppEvent[];
  snapshot: Snapshot | null;
  company_logo_url: string | null;
}

export interface CalendarItem {
  date: string;
  kind: "interview" | "assessment" | "other" | "follow_up" | "applied" | "deadline";
  title: string;
  application_id: number | null;
  opportunity_id: number | null;
  company_name: string | null;
  completed: boolean;
  event_id: number | null;
}

export interface DocumentItem {
  id: number;
  name: string;
  notes: string | null;
  original_filename: string;
  content_type: string;
  size_bytes: number;
  storage_backend: string;
  created_at: string;
  application_count: number;
}

export interface NotificationItem {
  id: number;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  is_read: boolean;
  created_at: string;
}

export interface Dashboard {
  metrics: Record<string, number>;
  status_breakdown: { status: string; count: number }[];
  type_breakdown: { type: string; count: number }[];
  applications_per_week: { week: string; applied: number }[];
  recent_applications: Application[];
  upcoming_events: (AppEvent & { company_name: string; job_title: string })[];
  follow_ups_due: Application[];
  recent_saved: Opportunity[];
  recently_discovered: Opportunity[];
}
