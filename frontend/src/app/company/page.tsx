"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, RefreshCw, Radar, Eye, EyeOff, Pencil, Trash2, Globe, Users, Briefcase, Clock } from "lucide-react";
import { api, del, patch, post, type Application, type Company, type CompanyCheck, type Opportunity, type Page } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/input";
import { EmptyState, Skeleton, Spinner } from "@/components/ui/misc";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CompanyLogo } from "@/components/shared/company-logo";
import { ErrorBox } from "@/components/shared/page-header";
import { OpportunityTable } from "@/components/opportunities/opportunity-card";
import { StatusBadge } from "@/components/applications/status-badge";
import { sourceLabel } from "@/lib/constants";
import { formatDate, formatDateTime, timeAgo } from "@/lib/utils";

function CompanyPageInner() {
  const id = useSearchParams().get("id") ?? "";
  const router = useRouter();
  const { data: c, error, loading, reload, setData } = useApi<Company>(id ? `/companies/${id}` : null);
  const [openings, setOpenings] = useState<Page<Opportunity> | null>(null);
  const [saved, setSaved] = useState<Opportunity[]>([]);
  const [apps, setApps] = useState<Application[]>([]);
  const [checks, setChecks] = useState<CompanyCheck[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [editOpen, setEditOpen] = useState(false);
  const [showRemoved, setShowRemoved] = useState(false);

  const loadLists = () => {
    api<Page<Opportunity>>(`/companies/${id}/opportunities`, { params: { page_size: 200, status: showRemoved ? "all" : "active" } }).then(setOpenings).catch(() => {});
    api<Opportunity[]>(`/companies/${id}/saved`).then(setSaved).catch(() => {});
    api<Application[]>(`/companies/${id}/applications`).then(setApps).catch(() => {});
    api<CompanyCheck[]>(`/companies/${id}/checks`).then(setChecks).catch(() => {});
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(loadLists, [id, showRemoved]);
  useEffect(() => setNotes(c?.notes ?? ""), [c?.notes]);

  if (loading && !c) return <Skeleton className="h-96" />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!c) return null;

  async function refresh() {
    setBusy("refresh");
    try {
      const check = await post<CompanyCheck>(`/companies/${id}/refresh`);
      if (check.status === "success") toast.success(`Checked careers board: ${check.jobs_found} openings`, { description: `${check.new_jobs} new, ${check.removed_jobs} removed, ${check.changed_jobs} changed` });
      else toast.error(check.error || "Check failed");
      reload();
      loadLists();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(null);
    }
  }
  async function detect() {
    setBusy("detect");
    try {
      const updated = await post<Company>(`/companies/${id}/detect-board`);
      setData(updated);
      toast.success(`Careers board found on ${sourceLabel(updated.ats_platform)}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Not found");
    } finally {
      setBusy(null);
    }
  }
  async function update(body: Partial<Company>, msg?: string) {
    try {
      const updated = await patch<Company>(`/companies/${id}`, body);
      setData(updated);
      if (msg) toast.success(msg);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  return (
    <div className="mx-auto max-w-6xl">
      <Link href="/companies" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Companies
      </Link>
      <div className="rounded-2xl border bg-card p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <CompanyLogo name={c.name} src={c.logo_url} className="h-16 w-16 text-lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight" data-testid="company-name">{c.name}</h1>
              {c.is_tracked && <Badge variant="info"><Eye /> Tracked</Badge>}
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {[c.industry, c.headquarters].filter(Boolean).join(" · ") || "Add industry and headquarters with Edit"}
            </p>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
              {c.website && <a href={c.website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline"><Globe className="h-3.5 w-3.5" /> Website</a>}
              {c.careers_url && <a href={c.careers_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline"><Briefcase className="h-3.5 w-3.5" /> Careers page</a>}
              {c.linkedin_url && <a href={c.linkedin_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline"><Users className="h-3.5 w-3.5" /> LinkedIn</a>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={refresh} disabled={busy === "refresh"} data-testid="refresh-company">
              {busy === "refresh" ? <Spinner /> : <RefreshCw />} Refresh careers page
            </Button>
            <Button variant="outline" onClick={() => update({ is_tracked: !c.is_tracked }, c.is_tracked ? "Stopped monitoring" : "Company will be monitored by scheduled refreshes")}>
              {c.is_tracked ? <EyeOff /> : <Eye />} {c.is_tracked ? "Untrack" : "Track"}
            </Button>
            <Button variant="outline" size="icon" onClick={() => setEditOpen(true)} aria-label="Edit company"><Pencil /></Button>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3 border-t pt-4 sm:grid-cols-4">
          {[
            ["Active vacancies", c.active_vacancies],
            ["Saved opportunities", c.saved_count],
            ["My applications", c.application_count],
            ["Last checked", c.last_checked_at ? timeAgo(c.last_checked_at) : "Never"],
          ].map(([l, v]) => (
            <div key={l as string}>
              <div className="text-lg font-semibold">{v}</div>
              <div className="text-xs text-muted-foreground">{l}</div>
            </div>
          ))}
        </div>
        {!c.ats_platform && (
          <div className="mt-4 flex flex-col gap-2 rounded-xl bg-muted/60 p-3 text-sm sm:flex-row sm:items-center">
            <p className="flex-1 text-muted-foreground">No supported careers board is linked, so this company&apos;s openings can only come from job feeds. Detect it automatically or paste its careers URL via Edit.</p>
            <Button size="sm" variant="outline" onClick={detect} disabled={busy === "detect"}>{busy === "detect" ? <Spinner /> : <Radar />} Detect board</Button>
          </div>
        )}
      </div>

      <Tabs defaultValue="openings" className="mt-5">
        <TabsList className="flex w-full justify-start overflow-x-auto sm:w-auto">
          <TabsTrigger value="openings">Openings ({openings?.total ?? c.active_vacancies})</TabsTrigger>
          <TabsTrigger value="saved">Saved ({saved.length})</TabsTrigger>
          <TabsTrigger value="applications">Applications ({apps.length})</TabsTrigger>
          <TabsTrigger value="about">About & notes</TabsTrigger>
        </TabsList>
        <TabsContent value="openings">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-sm text-muted-foreground">{c.ats_platform ? `From the company's ${sourceLabel(c.ats_platform)} board and job feeds.` : "From public job feeds."}</p>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input type="checkbox" checked={showRemoved} onChange={(e) => setShowRemoved(e.target.checked)} /> Include removed
            </label>
          </div>
          {openings && openings.items.length > 0 ? (
            <OpportunityTable items={openings.items} onChange={(oid, p) => setOpenings((o) => (o ? { ...o, items: o.items.map((x) => (x.id === oid ? { ...x, ...p } : x)) } : o))} />
          ) : (
            <EmptyState icon={Briefcase} title="No current openings known" description={c.ats_platform ? "Click “Refresh careers page” to load every opening from the company's board." : "Run a search or link a careers board."} />
          )}
        </TabsContent>
        <TabsContent value="saved">
          {saved.length ? <OpportunityTable items={saved} /> : <EmptyState title="No saved opportunities at this company" />}
        </TabsContent>
        <TabsContent value="applications">
          {apps.length ? (
            <div className="divide-y rounded-xl border bg-card">
              {apps.map((a) => (
                <Link key={a.id} href={`/application/?id=${a.id}`} className="flex items-center justify-between gap-3 p-3 hover:bg-muted/40">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{a.job_title}</p>
                    <p className="text-xs text-muted-foreground">{a.date_applied ? `Applied ${formatDate(a.date_applied)}` : `Added ${formatDate(a.created_at)}`}</p>
                  </div>
                  <StatusBadge status={a.status} />
                </Link>
              ))}
            </div>
          ) : (
            <EmptyState title="No applications yet" />
          )}
        </TabsContent>
        <TabsContent value="about" className="grid gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle>Company information</CardTitle></CardHeader>
            <CardContent className="space-y-2.5 text-sm">
              {c.description ? <p className="whitespace-pre-line text-foreground/85">{c.description}</p> : <p className="text-muted-foreground">No description yet.</p>}
              <dl className="grid grid-cols-[140px_1fr] gap-y-1.5 pt-2">
                <dt className="text-muted-foreground">Recruitment platform</dt><dd>{c.ats_platform ? `${sourceLabel(c.ats_platform)} (${c.ats_token})` : "Not identified"}</dd>
                <dt className="text-muted-foreground">Domain</dt><dd>{c.domain || "—"}</dd>
                <dt className="text-muted-foreground">Headquarters</dt><dd>{c.headquarters || "—"}</dd>
                <dt className="text-muted-foreground">Locations</dt><dd>{c.locations?.length ? c.locations.join(", ") : "—"}</dd>
                <dt className="text-muted-foreground">Discovered via</dt><dd className="capitalize">{c.discovered_via ? sourceLabel(c.discovered_via) : "—"}</dd>
                <dt className="text-muted-foreground">Added</dt><dd>{formatDate(c.created_at)}</dd>
              </dl>
            </CardContent>
          </Card>
          <div className="space-y-5">
            <Card>
              <CardHeader><CardTitle>Personal notes</CardTitle></CardHeader>
              <CardContent>
                <Textarea rows={5} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Contacts, culture notes, referral ideas…" />
                <div className="mt-2 flex justify-end">
                  <Button size="sm" disabled={notes === (c.notes ?? "")} onClick={() => update({ notes }, "Notes saved")}>Save notes</Button>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Careers page checks</CardTitle></CardHeader>
              <CardContent className="space-y-2 text-sm">
                {checks.length === 0 && <p className="text-muted-foreground">Not checked yet.</p>}
                {checks.slice(0, 8).map((ch) => (
                  <div key={ch.id} className="flex items-start justify-between gap-3">
                    <span className="flex items-center gap-1.5 text-muted-foreground"><Clock className="h-3.5 w-3.5" />{formatDateTime(ch.checked_at)}</span>
                    <span className="text-right">
                      {ch.status === "success" ? `${ch.jobs_found} found · ${ch.new_jobs} new · ${ch.removed_jobs} removed` : <span className="text-destructive">{ch.status === "no_board" ? "No board linked" : `Failed: ${ch.error}`}</span>}
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      <EditCompanyDialog open={editOpen} onOpenChange={setEditOpen} company={c} onSaved={(u) => { setData(u); loadLists(); }} onDeleted={() => router.push("/companies")} />
    </div>
  );
}

function EditCompanyDialog({ open, onOpenChange, company, onSaved, onDeleted }: { open: boolean; onOpenChange: (o: boolean) => void; company: Company; onSaved: (c: Company) => void; onDeleted: () => void }) {
  const [f, setF] = useState({ name: "", website: "", careers_url: "", linkedin_url: "", industry: "", headquarters: "", domain: "", locations: "", description: "" });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open)
      setF({
        name: company.name, website: company.website ?? "", careers_url: company.careers_url ?? "", linkedin_url: company.linkedin_url ?? "",
        industry: company.industry ?? "", headquarters: company.headquarters ?? "", domain: company.domain ?? "",
        locations: (company.locations ?? []).join(", "), description: company.description ?? "",
      });
  }, [open, company]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { ...f, locations: f.locations.split(",").map((s) => s.trim()).filter(Boolean) };
      const u = await patch<Company>(`/companies/${company.id}`, Object.fromEntries(Object.entries(body).map(([k, v]) => [k, v === "" ? null : v])));
      onSaved(u);
      toast.success("Company updated");
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader><DialogTitle>Edit company</DialogTitle></DialogHeader>
        <form onSubmit={save} className="grid gap-3">
          <Field label="Name"><Input required value={f.name} onChange={set("name")} /></Field>
          <Field label="Careers page URL" hint="A Greenhouse, Lever, Ashby, Workable, SmartRecruiters or Recruitee URL links the board automatically."><Input value={f.careers_url} onChange={set("careers_url")} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Website"><Input value={f.website} onChange={set("website")} /></Field>
            <Field label="LinkedIn"><Input value={f.linkedin_url} onChange={set("linkedin_url")} /></Field>
            <Field label="Industry"><Input value={f.industry} onChange={set("industry")} /></Field>
            <Field label="Domain"><Input value={f.domain} onChange={set("domain")} placeholder="example.com" /></Field>
            <Field label="Headquarters"><Input value={f.headquarters} onChange={set("headquarters")} /></Field>
            <Field label="Operating locations"><Input value={f.locations} onChange={set("locations")} placeholder="Comma separated" /></Field>
          </div>
          <Field label="Description"><Textarea rows={3} value={f.description} onChange={set("description")} /></Field>
          <DialogFooter className="sm:justify-between">
            <Button
              type="button"
              variant="ghost"
              className="text-destructive"
              onClick={async () => {
                if (!confirm(`Delete ${company.name} from the directory? Its opportunities stay but lose the company link.`)) return;
                await del(`/companies/${company.id}`);
                toast.success("Company deleted");
                onDeleted();
              }}
            >
              <Trash2 /> Delete
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button type="submit" disabled={busy}>Save</Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}


export default function CompanyPage() {
  return (
    <Suspense fallback={null}>
      <CompanyPageInner />
    </Suspense>
  );
}
