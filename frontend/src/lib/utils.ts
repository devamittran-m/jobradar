import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDate(value?: string | null, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) {
  if (!value) return null;
  // Plain dates (and midnight date-only values) are calendar dates in local time; other datetimes are UTC.
  const dateOnly = value.length === 10 || value.endsWith("T00:00:00");
  const d = new Date(dateOnly ? `${value.slice(0, 10)}T00:00:00` : value.endsWith("Z") || value.includes("+") ? value : `${value}Z`);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, opts);
}

export function formatDateTime(value?: string | null) {
  if (!value) return null;
  const d = new Date(value.endsWith("Z") || value.includes("+") ? value : `${value}Z`);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function timeAgo(value?: string | null) {
  if (!value) return null;
  const d = new Date(value.endsWith("Z") || value.includes("+") ? value : `${value}Z`);
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  if (Number.isNaN(s)) return null;
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.round(h / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.round(months / 12)}y ago`;
}

/** Convert an ISO datetime (UTC, no tz) to a value for <input type="datetime-local"> in local time. */
export function toLocalInput(value?: string | null) {
  if (!value) return "";
  const d = new Date(value.endsWith("Z") || value.includes("+") ? value : `${value}Z`);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Convert a datetime-local input value (local time) to a naive UTC ISO string for the API. */
export function fromLocalInput(value: string) {
  return new Date(value).toISOString().replace("Z", "");
}

export function formatSalary(o: {
  salary_text?: string | null;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_currency?: string | null;
  salary_period?: string | null;
}) {
  if (o.salary_min || o.salary_max) {
    const fmt = (n?: number | null) =>
      n == null ? "" : n >= 1000 ? `${Math.round(n / 1000).toLocaleString()}k` : n.toLocaleString();
    const range = o.salary_min && o.salary_max && o.salary_min !== o.salary_max ? `${fmt(o.salary_min)}–${fmt(o.salary_max)}` : fmt(o.salary_max || o.salary_min);
    return `${o.salary_currency ? o.salary_currency + " " : ""}${range}${o.salary_period ? ` / ${o.salary_period.replace(/^per /, "")}` : ""}`;
  }
  return o.salary_text || null;
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
