"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { KanbanSquare, Table2, CalendarDays, History as HistoryIcon, Plus, Search, ChevronLeft, ChevronRight, ExternalLink, BellRing } from "lucide-react";
import { api, post, type Application, type CalendarItem, type Page } from "@/lib/api";
import { useDebounced } from "@/lib/hooks";
import { APPLICATION_STATUSES, OPPORTUNITY_TYPES, statusColor, statusLabel, typeLabel } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState, Skeleton } from "@/components/ui/misc";
import { CompanyLogo } from "@/components/shared/company-logo";
import { ErrorBox, PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/applications/status-badge";
import { NewApplicationDialog } from "@/components/applications/new-application";
import { cn, formatDate, formatDateTime, timeAgo } from "@/lib/utils";

const BOARD_COLUMNS = APPLICATION_STATUSES.filter((s) => s.value !== "discovered");

export default function ApplicationsPage() {
  const [apps, setApps] = useState<Application[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const q = useDebounced(text);
  const [type, setType] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [appliedFrom, setAppliedFrom] = useState("");
  const [appliedTo, setAppliedTo] = useState("");
  const [interviewFrom, setInterviewFrom] = useState("");
  const [interviewTo, setInterviewTo] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const [tab, setTab] = useState("board");

  const load = useCallback(() => {
    api<Page<Application>>("/applications", {
      params: {
        q, opportunity_type: type, status: statusFilter ? [statusFilter] : undefined, applied_from: appliedFrom, applied_to: appliedTo,
        interview_from: interviewFrom, interview_to: interviewTo, page_size: 500,
      },
    })
      .then((d) => { setApps(d.items); setError(null); })
      .catch((e) => setError(e.message));
  }, [q, type, statusFilter, appliedFrom, appliedTo, interviewFrom, interviewTo]);
  useEffect(() => {
    load();
    const saved = window.localStorage.getItem("jobradar.appsTab");
    if (saved) setTab(saved);
  }, [load]);

  async function move(app: Application, status: string) {
    if (app.status === status) return;
    setApps((list) => list?.map((a) => (a.id === app.id ? { ...a, status } : a)) ?? null);
    try {
      await post(`/applications/${app.id}/status`, { status });
      toast.success(`Moved to ${statusLabel(status)}`);
      load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
      load();
    }
  }

  return (
    <div>
      <PageHeader
        title="My Applications"
        description="Track every opportunity from saved to offer. Job Radar never submits applications for you."
        actions={<Button onClick={() => setNewOpen(true)} data-testid="new-application"><Plus /> Add application</Button>}
      />
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search title or company…" className="pl-9" />
        </div>
        <NativeSelect value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-auto" aria-label="Status filter">
          <option value="">All statuses</option>
          {APPLICATION_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </NativeSelect>
        <NativeSelect value={type} onChange={(e) => setType(e.target.value)} className="w-auto" aria-label="Type filter">
          <option value="">All types</option>
          {OPPORTUNITY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </NativeSelect>
        <details className="relative">
          <summary className="flex h-9 cursor-pointer list-none items-center rounded-md border bg-card px-3 text-sm">Dates{(appliedFrom || appliedTo || interviewFrom || interviewTo) ? " •" : ""}</summary>
          <div className="absolute right-0 z-20 mt-1 grid w-72 gap-2 rounded-xl border bg-card p-3 shadow-lg">
            <span className="text-xs font-medium text-muted-foreground">Applied between</span>
            <div className="flex gap-2"><Input type="date" value={appliedFrom} onChange={(e) => setAppliedFrom(e.target.value)} /><Input type="date" value={appliedTo} onChange={(e) => setAppliedTo(e.target.value)} /></div>
            <span className="text-xs font-medium text-muted-foreground">Interview between</span>
            <div className="flex gap-2"><Input type="date" value={interviewFrom} onChange={(e) => setInterviewFrom(e.target.value)} /><Input type="date" value={interviewTo} onChange={(e) => setInterviewTo(e.target.value)} /></div>
            <Button size="sm" variant="ghost" onClick={() => { setAppliedFrom(""); setAppliedTo(""); setInterviewFrom(""); setInterviewTo(""); }}>Clear dates</Button>
          </div>
        </details>
      </div>

      <Tabs value={tab} onValueChange={(v) => { setTab(v); window.localStorage.setItem("jobradar.appsTab", v); }}>
        <TabsList>
          <TabsTrigger value="board"><KanbanSquare /> <span className="hidden sm:inline">Board</span></TabsTrigger>
          <TabsTrigger value="table"><Table2 /> <span className="hidden sm:inline">Table</span></TabsTrigger>
          <TabsTrigger value="calendar"><CalendarDays /> <span className="hidden sm:inline">Calendar</span></TabsTrigger>
          <TabsTrigger value="history"><HistoryIcon /> <span className="hidden sm:inline">History</span></TabsTrigger>
        </TabsList>
        {error && <div className="mt-4"><ErrorBox message={error} onRetry={load} /></div>}
        {!apps && !error && <Skeleton className="mt-4 h-80" />}
        {apps && (
          <>
            <TabsContent value="board">
              {apps.length === 0 ? <Empty onAdd={() => setNewOpen(true)} /> : <Board apps={apps} onMove={move} />}
            </TabsContent>
            <TabsContent value="table">
              {apps.length === 0 ? <Empty onAdd={() => setNewOpen(true)} /> : <AppTable apps={apps} onMove={move} />}
            </TabsContent>
            <TabsContent value="calendar"><CalendarView /></TabsContent>
            <TabsContent value="history"><HistoryView /></TabsContent>
          </>
        )}
      </Tabs>
      <NewApplicationDialog open={newOpen} onOpenChange={setNewOpen} onCreated={load} />
    </div>
  );
}

function Empty({ onAdd }: { onAdd: () => void }) {
  return (
    <EmptyState
      icon={KanbanSquare}
      title="No applications tracked yet"
      description="Use “Track” on any opportunity, or add one manually — including roles you found on LinkedIn, Naukri, Internshala or elsewhere."
      action={<Button size="sm" onClick={onAdd}><Plus /> Add application</Button>}
    />
  );
}

function Board({ apps, onMove }: { apps: Application[]; onMove: (a: Application, s: string) => void }) {
  const [dragId, setDragId] = useState<number | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const byStatus = useMemo(() => {
    const m: Record<string, Application[]> = {};
    for (const a of apps) (m[a.status] ??= []).push(a);
    return m;
  }, [apps]);
  const columns = BOARD_COLUMNS.filter((c) => !["withdrawn", "no_response"].includes(c.value) || byStatus[c.value]?.length);
  if (byStatus.discovered?.length) columns.unshift(APPLICATION_STATUSES[0]);
  return (
    <div className="-mx-3 overflow-x-auto px-3 pb-3 sm:mx-0 sm:px-0">
      <div className="flex gap-3" style={{ minWidth: columns.length * 252 }}>
        {columns.map((col) => (
          <div
            key={col.value}
            onDragOver={(e) => { e.preventDefault(); setOver(col.value); }}
            onDragLeave={() => setOver((o) => (o === col.value ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              const a = apps.find((x) => x.id === dragId);
              if (a) onMove(a, col.value);
            }}
            className={cn("flex w-60 shrink-0 flex-col rounded-xl bg-muted/70 p-2 transition-colors", over === col.value && "bg-accent ring-2 ring-primary/30")}
            data-testid={`column-${col.value}`}
          >
            <div className="mb-2 flex items-center gap-2 px-1.5 pt-1">
              <span className="h-2 w-2 rounded-full" style={{ background: col.color }} />
              <span className="text-xs font-semibold">{col.label}</span>
              <span className="ml-auto rounded-full bg-card px-1.5 text-[11px] text-muted-foreground">{byStatus[col.value]?.length ?? 0}</span>
            </div>
            <div className="flex min-h-[60px] flex-col gap-2">
              {(byStatus[col.value] ?? []).map((a) => (
                <div
                  key={a.id}
                  draggable
                  onDragStart={() => setDragId(a.id)}
                  onDragEnd={() => setDragId(null)}
                  className={cn("cursor-grab rounded-lg border bg-card p-2.5 shadow-xs active:cursor-grabbing", dragId === a.id && "opacity-50")}
                  data-testid="kanban-card"
                >
                  <Link href={`/application/?id=${a.id}`} className="line-clamp-2 text-sm font-medium leading-snug hover:text-primary">{a.job_title}</Link>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">{a.company_name}</p>
                  <div className="mt-2 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                    {a.date_applied && <span>Applied {formatDate(a.date_applied, { day: "numeric", month: "short" })}</span>}
                    {a.next_event && <span className="font-medium text-teal-700">{a.next_event.kind === "interview" ? "Interview" : "Assessment"} {formatDate(a.next_event.scheduled_at, { day: "numeric", month: "short" })}</span>}
                    {a.follow_up_date && <span className={cn(new Date(a.follow_up_date) <= new Date() && "font-medium text-amber-600")}>Follow up {formatDate(a.follow_up_date, { day: "numeric", month: "short" })}</span>}
                  </div>
                  <NativeSelect value={a.status} onChange={(e) => onMove(a, e.target.value)} className="mt-2 h-7 text-xs" aria-label="Change status">
                    {APPLICATION_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </NativeSelect>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function AppTable({ apps, onMove }: { apps: Application[]; onMove: (a: Application, s: string) => void }) {
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full min-w-[900px] text-sm">
        <thead className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
          <tr>
            <th className="px-4 py-2.5 font-medium">Role</th>
            <th className="px-3 py-2.5 font-medium">Type</th>
            <th className="px-3 py-2.5 font-medium">Status</th>
            <th className="px-3 py-2.5 font-medium">Applied</th>
            <th className="px-3 py-2.5 font-medium">Next event</th>
            <th className="px-3 py-2.5 font-medium">Follow-up</th>
            <th className="px-3 py-2.5 font-medium">Resume</th>
            <th className="px-3 py-2.5 font-medium" />
          </tr>
        </thead>
        <tbody>
          {apps.map((a) => (
            <tr key={a.id} className="border-b last:border-0 hover:bg-muted/30" data-testid="application-row">
              <td className="px-4 py-2.5">
                <div className="flex items-center gap-2.5">
                  <CompanyLogo name={a.company_name} className="h-8 w-8 text-xs" />
                  <div className="min-w-0">
                    <Link href={`/application/?id=${a.id}`} className="line-clamp-1 font-medium hover:text-primary">{a.job_title}</Link>
                    <p className="text-xs text-muted-foreground">{a.company_name}</p>
                  </div>
                </div>
              </td>
              <td className="px-3 py-2.5 text-muted-foreground">{typeLabel(a.opportunity_type)}</td>
              <td className="px-3 py-2.5">
                <NativeSelect value={a.status} onChange={(e) => onMove(a, e.target.value)} className="h-8 w-44 text-xs" style={{ borderLeft: `3px solid ${statusColor(a.status)}` }} aria-label="Status">
                  {APPLICATION_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </NativeSelect>
              </td>
              <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">{formatDate(a.date_applied) ?? "—"}</td>
              <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">{a.next_event ? `${a.next_event.kind} · ${formatDateTime(a.next_event.scheduled_at)}` : "—"}</td>
              <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">{formatDate(a.follow_up_date) ?? "—"}</td>
              <td className="max-w-[10rem] px-3 py-2.5 text-muted-foreground"><span className="line-clamp-1">{a.resume_name ?? "—"}</span></td>
              <td className="px-3 py-2.5 text-right">
                {(a.apply_url || a.listing_url) && (
                  <a href={(a.apply_url || a.listing_url)!} target="_blank" rel="noopener noreferrer" className="inline-flex text-muted-foreground hover:text-primary" aria-label="Open listing">
                    <ExternalLink className="h-4 w-4" />
                  </a>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const KIND_STYLE: Record<string, string> = {
  interview: "bg-teal-100 text-teal-800",
  assessment: "bg-amber-100 text-amber-800",
  follow_up: "bg-violet-100 text-violet-800",
  applied: "bg-sky-100 text-sky-800",
  deadline: "bg-rose-100 text-rose-800",
  other: "bg-slate-100 text-slate-700",
};

function CalendarView() {
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [items, setItems] = useState<CalendarItem[]>([]);
  const start = new Date(month);
  start.setDate(1 - ((start.getDay() + 6) % 7)); // Monday-first grid
  const days = Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  useEffect(() => {
    api<CalendarItem[]>("/applications/calendar", { params: { start: iso(days[0]), end: iso(days[41]) } }).then(setItems).catch(() => setItems([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);
  const byDay = useMemo(() => {
    const m: Record<string, CalendarItem[]> = {};
    for (const it of items) {
      const d = new Date(it.date.endsWith("Z") || it.date.includes("+") ? it.date : it.kind === "interview" || it.kind === "assessment" || it.kind === "other" || it.kind === "deadline" ? `${it.date}Z` : it.date);
      (m[iso(d)] ??= []).push(it);
    }
    return m;
  }, [items]);
  const today = iso(new Date());
  const upcoming = items.filter((i) => new Date(i.date) >= new Date(new Date().toDateString()) && !i.completed).slice(0, 12);
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_300px]">
      <div className="rounded-xl border bg-card p-3 sm:p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-semibold">{month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</h3>
          <div className="flex gap-1">
            <Button variant="outline" size="icon-sm" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="Previous month"><ChevronLeft /></Button>
            <Button variant="outline" size="sm" onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); }}>Today</Button>
            <Button variant="outline" size="icon-sm" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="Next month"><ChevronRight /></Button>
          </div>
        </div>
        <div className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border bg-border text-xs">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="bg-muted px-2 py-1.5 font-medium text-muted-foreground">{d}</div>)}
          {days.map((d) => {
            const k = iso(d);
            const list = byDay[k] ?? [];
            return (
              <div key={k} className={cn("min-h-[64px] bg-card p-1 sm:min-h-[92px]", d.getMonth() !== month.getMonth() && "bg-muted/40 text-muted-foreground")}>
                <div className={cn("mb-1 flex h-5 w-5 items-center justify-center rounded-full text-[11px]", k === today && "bg-primary font-semibold text-white")}>{d.getDate()}</div>
                <div className="flex flex-col gap-0.5">
                  {list.slice(0, 3).map((it, i) => (
                    <Link key={i} href={it.application_id ? `/application/?id=${it.application_id}` : `/opportunity/?id=${it.opportunity_id}`} className={cn("truncate rounded px-1 py-0.5 text-[10px] font-medium sm:text-[11px]", KIND_STYLE[it.kind], it.completed && "line-through opacity-60")} title={`${it.title} — ${it.company_name ?? ""}`}>
                      {it.company_name ?? it.title}
                    </Link>
                  ))}
                  {list.length > 3 && <span className="px-1 text-[10px] text-muted-foreground">+{list.length - 3} more</span>}
                </div>
              </div>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
          {Object.entries({ interview: "Interview", assessment: "Assessment", follow_up: "Follow-up", applied: "Applied", deadline: "Deadline" }).map(([k, l]) => (
            <span key={k} className={cn("rounded px-1.5 py-0.5", KIND_STYLE[k])}>{l}</span>
          ))}
        </div>
      </div>
      <div className="rounded-xl border bg-card p-4">
        <h3 className="mb-3 flex items-center gap-2 font-semibold"><BellRing className="h-4 w-4 text-primary" /> Coming up this month</h3>
        {upcoming.length === 0 && <p className="text-sm text-muted-foreground">Nothing scheduled. Add interviews, assessments and follow-up dates on an application.</p>}
        <div className="space-y-2.5">
          {upcoming.map((it, i) => (
            <Link key={i} href={it.application_id ? `/application/?id=${it.application_id}` : `/opportunity/?id=${it.opportunity_id}`} className="block rounded-lg border p-2.5 hover:bg-muted/40">
              <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-medium", KIND_STYLE[it.kind])}>{it.kind.replace("_", "-")}</span>
              <p className="mt-1 line-clamp-1 text-sm font-medium">{it.title}</p>
              <p className="text-xs text-muted-foreground">{it.company_name} · {it.kind === "interview" || it.kind === "assessment" || it.kind === "other" ? formatDateTime(it.date) : formatDate(it.date)}</p>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}

function HistoryView() {
  const [items, setItems] = useState<{ id: number; application_id: number; from_status: string | null; to_status: string; note: string | null; changed_at: string; job_title: string; company_name: string }[] | null>(null);
  useEffect(() => {
    api<typeof items>("/applications/history", { params: { limit: 200 } }).then(setItems).catch(() => setItems([]));
  }, []);
  if (!items) return <Skeleton className="h-60" />;
  if (items.length === 0) return <EmptyState icon={HistoryIcon} title="No status changes yet" />;
  return (
    <div className="rounded-xl border bg-card p-4 sm:p-5">
      <ol className="relative border-l pl-5">
        {items.map((h) => (
          <li key={h.id} className="mb-4 last:mb-0">
            <span className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-card" style={{ background: statusColor(h.to_status) }} />
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <Link href={`/application/?id=${h.application_id}`} className="font-medium hover:text-primary">{h.job_title}</Link>
              <span className="text-muted-foreground">at {h.company_name}</span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {h.from_status ? <><StatusBadge status={h.from_status} /> →</> : <span>Added as</span>} <StatusBadge status={h.to_status} />
              <span>{timeAgo(h.changed_at)}</span>
              {h.note && <span className="italic">“{h.note}”</span>}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
