"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  ArrowLeft, Building2, ExternalLink, Globe, MapPin, Briefcase, GraduationCap, Banknote, CalendarDays, Clock, ShieldCheck,
  RefreshCw, Star, CheckCircle2, XCircle, HelpCircle, Link2, Layers, AlertTriangle,
} from "lucide-react";
import { patch, post, type OpportunityDetail } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/input";
import { Skeleton, Spinner } from "@/components/ui/misc";
import { CompanyLogo } from "@/components/shared/company-logo";
import { ErrorBox } from "@/components/shared/page-header";
import { SaveButton, TrackButton } from "@/components/opportunities/actions";
import { TypeBadge } from "@/components/opportunities/opportunity-card";
import { experienceLabel, sourceLabel, typeLabel } from "@/lib/constants";
import { formatDate, formatDateTime, formatSalary, timeAgo } from "@/lib/utils";

const ND = <span className="text-muted-foreground">Not disclosed</span>;

function Info({ icon: Icon, label, children }: { icon: React.ComponentType<{ className?: string }>; label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="text-sm font-medium break-words">{children}</div>
      </div>
    </div>
  );
}

function UrlRow({ label, url, ok, help }: { label: string; url: string | null; ok?: boolean | null; help: string }) {
  return (
    <div className="flex items-start gap-3 py-2.5">
      <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {label}
          {ok === true && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-label="Verified reachable" />}
          {ok === false && <XCircle className="h-3.5 w-3.5 text-destructive" aria-label="Not reachable" />}
        </div>
        {url ? (
          <a href={url} target="_blank" rel="noopener noreferrer" className="block truncate text-sm text-primary hover:underline">
            {url}
          </a>
        ) : (
          <p className="text-sm text-muted-foreground">Not available — {help}</p>
        )}
      </div>
    </div>
  );
}

function OpportunityPageInner() {
  const id = useSearchParams().get("id") ?? "";
  const { data, error, loading, reload, setData } = useApi<OpportunityDetail>(id ? `/opportunities/${id}` : null);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => setNotes(data?.notes ?? ""), [data?.notes]);

  if (loading && !data) return <Skeleton className="h-96" />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data) return null;
  const o = data;
  const salary = formatSalary(o);
  const change = (p: Partial<OpportunityDetail>) => setData({ ...o, ...p });

  async function action(name: string, fn: () => Promise<OpportunityDetail>, msg: string) {
    setBusy(name);
    try {
      setData(await fn());
      toast.success(msg);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto max-w-6xl">
      <Link href="/discover" onClick={(e) => { if (window.history.length > 1) { e.preventDefault(); window.history.back(); } }} className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Back
      </Link>

      {o.status !== "active" && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            This listing is <b>{o.status === "removed" ? "no longer listed by the source" : "expired"}</b>
            {o.removed_at ? ` (since ${formatDate(o.removed_at)})` : ""}. The details below are the last version Job Radar saw.
          </div>
        </div>
      )}

      <div className="rounded-2xl border bg-card p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <CompanyLogo name={o.company_name} src={o.logo_url || o.company?.logo_url} className="h-14 w-14 text-base" />
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold leading-tight tracking-tight sm:text-2xl" data-testid="opportunity-title">{o.title}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              {o.company_id ? (
                <Link href={`/company/?id=${o.company_id}`} className="font-medium text-foreground hover:text-primary hover:underline" data-testid="company-link">
                  {o.company_name}
                </Link>
              ) : (
                <span className="font-medium text-foreground">{o.company_name}</span>
              )}
              <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{o.location || "Location not disclosed"}</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <TypeBadge type={o.opportunity_type} />
              {o.is_remote && <Badge variant="success">Remote</Badge>}
              {o.workplace_type && o.workplace_type !== "remote" && <Badge variant="outline" className="capitalize">{o.workplace_type}</Badge>}
              {o.is_shortlisted && <Badge variant="violet"><Star /> Shortlisted</Badge>}
              <Badge variant="outline">via {sourceLabel(o.source)}</Badge>
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2 border-t pt-4">
          {o.apply_url ? (
            <Button size="lg" asChild data-testid="apply-button">
              <a href={o.apply_url} target="_blank" rel="noopener noreferrer">
                Apply on company site <ExternalLink />
              </a>
            </Button>
          ) : (
            <div className="flex flex-col">
              <Button size="lg" variant="outline" asChild disabled={!o.listing_url}>
                <a href={o.listing_url ?? "#"} target="_blank" rel="noopener noreferrer">Apply via original listing <ExternalLink /></a>
              </Button>
              <span className="mt-1 text-xs text-muted-foreground">{sourceLabel(o.source)} does not provide a direct application link.</span>
            </div>
          )}
          {o.listing_url && o.apply_url !== o.listing_url && (
            <Button variant="outline" asChild>
              <a href={o.listing_url} target="_blank" rel="noopener noreferrer">Original listing <ExternalLink /></a>
            </Button>
          )}
          <SaveButton opp={o} onChange={change} withLabel size="default" />
          <Button
            variant={o.is_shortlisted ? "soft" : "outline"}
            onClick={() => action("shortlist", () => patch(`/opportunities/${o.id}`, { is_shortlisted: !o.is_shortlisted }), o.is_shortlisted ? "Removed from shortlist" : "Shortlisted")}
            disabled={busy === "shortlist"}
            data-testid="shortlist-button"
          >
            <Star className={o.is_shortlisted ? "fill-current text-violet-600" : ""} /> {o.is_shortlisted ? "Shortlisted" : "Shortlist"}
          </Button>
          <TrackButton opp={o} onChange={change} size="default" />
        </div>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-5">
          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>Job description</CardTitle>
              <Button variant="ghost" size="sm" onClick={() => action("refresh", () => post(`/opportunities/${o.id}/refresh-details`), "Description refreshed from source")} disabled={busy === "refresh"}>
                {busy === "refresh" ? <Spinner /> : <RefreshCw />} Refresh from source
              </Button>
            </CardHeader>
            <CardContent>
              {o.description_html ? (
                <div className="prose-job" dangerouslySetInnerHTML={{ __html: o.description_html }} />
              ) : o.description_text ? (
                <div className="prose-job whitespace-pre-line">{o.description_text}</div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  The source did not include a description in its listing feed. Use “Refresh from source” to fetch it, or open the original listing.
                </p>
              )}
            </CardContent>
          </Card>

          {(o.responsibilities?.length || o.qualifications?.length || o.preferred_skills?.length) ? (
            <Card>
              <CardHeader>
                <CardTitle>Key points</CardTitle>
                <p className="text-xs text-muted-foreground">Automatically extracted from the description headings.</p>
              </CardHeader>
              <CardContent className="grid gap-5 md:grid-cols-2">
                {[["Responsibilities", o.responsibilities], ["Required qualifications", o.qualifications], ["Preferred skills", o.preferred_skills]].map(([label, items]) =>
                  items && (items as string[]).length ? (
                    <div key={label as string}>
                      <p className="mb-1.5 text-sm font-semibold">{label as string}</p>
                      <ul className="list-disc space-y-1 pl-5 text-sm text-foreground/85">
                        {(items as string[]).slice(0, 10).map((x, i) => <li key={i}>{x}</li>)}
                      </ul>
                    </div>
                  ) : null,
                )}
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader><CardTitle>Personal notes</CardTitle></CardHeader>
            <CardContent>
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Why this role is interesting, people to contact, prep ideas…" rows={4} data-testid="opportunity-notes" />
              <div className="mt-2 flex justify-end">
                <Button size="sm" disabled={notes === (o.notes ?? "") || busy === "notes"} onClick={() => action("notes", () => patch(`/opportunities/${o.id}`, { notes }), "Notes saved")}>
                  Save notes
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHeader><CardTitle>Details</CardTitle></CardHeader>
            <CardContent className="space-y-3.5">
              <Info icon={Briefcase} label="Opportunity type">{typeLabel(o.opportunity_type)}{o.employment_type ? <span className="font-normal text-muted-foreground"> · {o.employment_type}</span> : null}</Info>
              <Info icon={GraduationCap} label="Experience">
                {o.experience_level !== "not_specified" ? experienceLabel(o.experience_level) : ND}
                {o.experience_text && <span className="mt-0.5 block text-xs font-normal text-muted-foreground">“…{o.experience_text}…”</span>}
              </Info>
              <Info icon={Banknote} label="Salary / stipend">{salary ?? ND}</Info>
              <Info icon={Globe} label="Workplace">{o.is_remote ? "Remote" : o.workplace_type ? <span className="capitalize">{o.workplace_type}</span> : ND}</Info>
              <Info icon={CalendarDays} label="Posted">{o.posted_at ? `${formatDate(o.posted_at)} (${timeAgo(o.posted_at)})` : ND}</Info>
              <Info icon={Clock} label="Application deadline">{o.deadline ? formatDate(o.deadline) : ND}</Info>
              {o.department && <Info icon={Layers} label="Department">{o.department}</Info>}
              <Info icon={ShieldCheck} label="Last verified">
                {o.last_verified_at ? formatDateTime(o.last_verified_at) : "Never"}
                <span className="block text-xs font-normal text-muted-foreground">Seen in the source&apos;s live feed. First found {formatDate(o.first_seen_at)}.</span>
              </Info>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>Links</CardTitle>
              <Button variant="ghost" size="sm" onClick={() => action("verify", () => post(`/opportunities/${o.id}/verify-links`), "Links checked")} disabled={busy === "verify"}>
                {busy === "verify" ? <Spinner /> : <ShieldCheck />} Verify
              </Button>
            </CardHeader>
            <CardContent className="divide-y pt-0">
              <UrlRow label="Direct application URL" url={o.apply_url} ok={o.apply_url_ok} help="this source only links to its own listing page" />
              <UrlRow label="Original source listing" url={o.listing_url} ok={o.listing_url_ok} help="no listing URL was provided" />
              <UrlRow label="Official careers page" url={o.careers_url || o.company?.careers_url || null} help="add it on the company profile" />
            </CardContent>
          </Card>

          {o.company && (
            <Card>
              <CardContent className="flex items-center gap-3 p-4">
                <CompanyLogo name={o.company.name} src={o.company.logo_url} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{o.company.name}</p>
                  <p className="text-xs text-muted-foreground">{o.company.active_vacancies} active opening{o.company.active_vacancies === 1 ? "" : "s"}{o.company.industry ? ` · ${o.company.industry}` : ""}</p>
                </div>
                <Button variant="outline" size="sm" asChild>
                  <Link href={`/company/?id=${o.company.id}`}><Building2 /> Profile</Link>
                </Button>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader><CardTitle>Seen on</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {o.sources.map((s) => (
                <div key={`${s.source}-${s.external_id}`} className="flex items-center justify-between gap-2">
                  <span className="font-medium">{sourceLabel(s.source)}</span>
                  <span className="text-xs text-muted-foreground">last seen {timeAgo(s.last_seen_at)}</span>
                </div>
              ))}
              {o.snapshots.length > 0 && (
                <p className="pt-2 text-xs text-muted-foreground">
                  <HelpCircle className="mr-1 inline h-3 w-3" />
                  {o.snapshots.length} snapshot{o.snapshots.length === 1 ? "" : "s"} stored (latest {formatDate(o.snapshots[0].captured_at)}), so details survive if the listing disappears.
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}


export default function OpportunityPage() {
  return (
    <Suspense fallback={null}>
      <OpportunityPageInner />
    </Suspense>
  );
}
