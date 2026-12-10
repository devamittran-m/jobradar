"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Radar, Briefcase, Bookmark, Star, Send, ClipboardCheck, CalendarClock, Trophy, XCircle, ArrowRight, Building2, BellRing, Search } from "lucide-react";
import { api, type Dashboard } from "@/lib/api";
import { appUrl } from "@/lib/base-path";
import { APPLICATION_STATUSES, statusColor, statusLabel, typeLabel } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, Skeleton } from "@/components/ui/misc";
import { CompanyLogo } from "@/components/shared/company-logo";
import { ErrorBox } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/applications/status-badge";
import { formatDate, formatDateTime, timeAgo, cn } from "@/lib/utils";

const METRICS: { key: string; label: string; icon: React.ComponentType<{ className?: string }>; href: string; tone: string }[] = [
  { key: "active_opportunities", label: "Active opportunities", icon: Briefcase, href: "/jobs", tone: "text-teal-700 bg-teal-50" },
  { key: "saved", label: "Saved", icon: Bookmark, href: "/saved", tone: "text-slate-700 bg-slate-100" },
  { key: "shortlisted", label: "Shortlisted", icon: Star, href: "/saved", tone: "text-violet-700 bg-violet-50" },
  { key: "applications_submitted", label: "Applications submitted", icon: Send, href: "/applications", tone: "text-sky-700 bg-sky-50" },
  { key: "assessments", label: "Assessments", icon: ClipboardCheck, href: "/applications", tone: "text-amber-700 bg-amber-50" },
  { key: "interviews_scheduled", label: "Upcoming interviews", icon: CalendarClock, href: "/applications", tone: "text-emerald-700 bg-emerald-50" },
  { key: "offers", label: "Offers received", icon: Trophy, href: "/applications", tone: "text-green-700 bg-green-50" },
  { key: "rejections", label: "Rejections", icon: XCircle, href: "/applications", tone: "text-rose-700 bg-rose-50" },
];

export default function OverviewPage() {
  const [d, setD] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const load = () => api<Dashboard>("/dashboard").then((x) => { setD(x); setError(null); }).catch((e) => setError(e.message));
  useEffect(() => {
    load();
    api<{ preferences: { display_name: string | null } }>("/settings").then((s) => setName(s.preferences.display_name)).catch(() => {});
  }, []);

  if (error) return <ErrorBox message={error} onRetry={load} />;
  if (!d) return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>;
  const m = d.metrics;
  const statusData = d.status_breakdown.filter((s) => s.count > 0);
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl border bg-sidebar p-5 text-white sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{greet}{name ? `, ${name}` : ""}</h1>
          <p className="mt-1 text-sm text-slate-300">
            {m.new_this_week.toLocaleString()} opportunities discovered this week · {m.companies_hiring} of {m.companies} companies hiring
            {m.unread_notifications ? ` · ${m.unread_notifications} unread notification${m.unread_notifications === 1 ? "" : "s"}` : ""}
          </p>
        </div>
        <form className="flex w-full gap-2 sm:w-auto" onSubmit={(e) => { e.preventDefault(); const q = new FormData(e.currentTarget).get("q")?.toString().trim(); if (q) window.location.href = appUrl(`/discover/?q=${encodeURIComponent(q)}`); }}>
          <div className="relative flex-1 sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input name="q" placeholder="Search a role…" className="h-10 w-full rounded-lg bg-white pl-9 pr-3 text-sm text-foreground outline-none" />
          </div>
          <Button type="submit" className="h-10"><Radar /> Search</Button>
        </form>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="metrics">
        {METRICS.map(({ key, label, icon: Icon, href, tone }) => (
          <Link key={key} href={href} className="rounded-xl border bg-card p-4 transition-shadow hover:shadow-md" data-testid={`metric-${key}`}>
            <div className="flex items-center justify-between">
              <span className={cn("rounded-lg p-2", tone)}><Icon className="h-4 w-4" /></span>
            </div>
            <div className="mt-3 text-2xl font-semibold tabular-nums">{(m[key] ?? 0).toLocaleString()}</div>
            <div className="text-xs text-muted-foreground">{label}</div>
          </Link>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between"><CardTitle>Recent applications</CardTitle><Link href="/applications" className="text-xs font-medium text-primary hover:underline">View all</Link></CardHeader>
          <CardContent>
            {d.recent_applications.length === 0 ? (
              <EmptyState className="py-8" title="No applications yet" description="Track opportunities from search results or add one manually." action={<Button size="sm" asChild><Link href="/discover">Find opportunities</Link></Button>} />
            ) : (
              <div className="divide-y">
                {d.recent_applications.map((a) => (
                  <Link key={a.id} href={`/application/?id=${a.id}`} className="flex items-center gap-3 py-2.5 hover:bg-muted/30">
                    <CompanyLogo name={a.company_name} className="h-9 w-9 text-xs" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{a.job_title}</p>
                      <p className="truncate text-xs text-muted-foreground">{a.company_name} · updated {timeAgo(a.updated_at)}</p>
                    </div>
                    <StatusBadge status={a.status} />
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Application status</CardTitle></CardHeader>
          <CardContent>
            {statusData.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">Status breakdown appears once you track applications.</p>
            ) : (
              <>
                <div className="h-44">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={statusData} dataKey="count" nameKey="status" innerRadius={45} outerRadius={70} paddingAngle={2} stroke="none">
                        {statusData.map((s) => <Cell key={s.status} fill={statusColor(s.status)} />)}
                      </Pie>
                      <Tooltip formatter={(v, n) => [v as number, statusLabel(n as string)]} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-1.5 text-xs">
                  {APPLICATION_STATUSES.filter((s) => d.status_breakdown.find((x) => x.status === s.value)?.count).map((s) => (
                    <div key={s.value} className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
                      <span className="truncate text-muted-foreground">{s.label}</span>
                      <span className="ml-auto font-medium tabular-nums">{d.status_breakdown.find((x) => x.status === s.value)?.count}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><CalendarClock className="h-4 w-4 text-primary" /> Upcoming interviews & assessments</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {d.upcoming_events.length === 0 && <p className="text-sm text-muted-foreground">Nothing scheduled.</p>}
            {d.upcoming_events.map((e) => (
              <Link key={e.id} href={`/application/?id=${e.application_id}`} className="block rounded-lg border p-2.5 hover:bg-muted/30">
                <p className="text-sm font-medium">{e.title || `${e.kind[0].toUpperCase()}${e.kind.slice(1)}`} <span className="font-normal text-muted-foreground">· {e.company_name}</span></p>
                <p className="text-xs text-muted-foreground">{formatDateTime(e.scheduled_at)} · {e.job_title}</p>
              </Link>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><BellRing className="h-4 w-4 text-amber-600" /> Follow-ups due</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {d.follow_ups_due.length === 0 && <p className="text-sm text-muted-foreground">No follow-ups due in the next 7 days.</p>}
            {d.follow_ups_due.map((a) => {
              const overdue = a.follow_up_date && new Date(a.follow_up_date) < new Date(new Date().toDateString());
              return (
                <Link key={a.id} href={`/application/?id=${a.id}`} className="flex items-center justify-between gap-2 rounded-lg border p-2.5 hover:bg-muted/30">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{a.job_title}</p>
                    <p className="truncate text-xs text-muted-foreground">{a.company_name}</p>
                  </div>
                  <span className={cn("shrink-0 text-xs font-medium", overdue ? "text-destructive" : "text-amber-700")}>{overdue ? "Overdue · " : ""}{formatDate(a.follow_up_date, { day: "numeric", month: "short" })}</span>
                </Link>
              );
            })}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Applications per week</CardTitle></CardHeader>
          <CardContent>
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={d.applications_per_week} margin={{ left: -24, right: 4, top: 4 }}>
                  <XAxis dataKey="week" tickFormatter={(w) => formatDate(w, { day: "numeric", month: "short" }) ?? ""} fontSize={10} tickLine={false} axisLine={false} />
                  <YAxis allowDecimals={false} fontSize={10} tickLine={false} axisLine={false} />
                  <Tooltip labelFormatter={(w) => `Week of ${formatDate(w as string)}`} />
                  <Bar dataKey="applied" fill="#0f9488" radius={[4, 4, 0, 0]} name="Applied" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between"><CardTitle>Recently discovered</CardTitle><Link href="/jobs" className="text-xs font-medium text-primary hover:underline">Browse all</Link></CardHeader>
          <CardContent>
            {d.recently_discovered.length === 0 ? (
              <EmptyState className="py-8" icon={Radar} title="Nothing discovered yet" description="Run your first search to pull real listings from company career boards and job feeds." action={<Button size="sm" asChild><Link href="/discover">Start searching <ArrowRight /></Link></Button>} />
            ) : (
              <OppList items={d.recently_discovered} />
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex-row items-center justify-between"><CardTitle>Recently saved</CardTitle><Link href="/saved" className="text-xs font-medium text-primary hover:underline">View saved</Link></CardHeader>
          <CardContent>
            {d.recent_saved.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">Bookmark opportunities to see them here.</p> : <OppList items={d.recent_saved} />}
          </CardContent>
        </Card>
      </div>

      {d.type_breakdown.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Building2 className="h-4 w-4" /> Active opportunities by type</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {d.type_breakdown.sort((a, b) => b.count - a.count).map((t) => (
              <span key={t.type} className="rounded-lg border px-3 py-1.5 text-sm"><span className="font-semibold tabular-nums">{t.count}</span> <span className="text-muted-foreground">{typeLabel(t.type)}</span></span>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function OppList({ items }: { items: Dashboard["recent_saved"] }) {
  return (
    <div className="divide-y">
      {items.map((o) => (
        <Link key={o.id} href={`/opportunity/?id=${o.id}`} className="flex items-center gap-3 py-2.5 hover:bg-muted/30">
          <CompanyLogo name={o.company_name} src={o.logo_url} className="h-9 w-9 text-xs" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{o.title}</p>
            <p className="truncate text-xs text-muted-foreground">{o.company_name} · {o.location || "Location n/a"}</p>
          </div>
          <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(o.posted_at || o.first_seen_at)}</span>
        </Link>
      ))}
    </div>
  );
}
