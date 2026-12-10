"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, ExternalLink, Trash2, Plus, CalendarClock, CheckCircle2, Circle, FileText, Upload, Building2, Eye } from "lucide-react";
import { api, del, downloadFile, patch, post, type ApplicationDetail, type DocumentItem } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { APPLICATION_STATUSES, OPPORTUNITY_TYPES, statusColor } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Checkbox, Skeleton } from "@/components/ui/misc";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CompanyLogo } from "@/components/shared/company-logo";
import { ErrorBox } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/applications/status-badge";
import { UploadDialog } from "@/components/documents/upload-dialog";
import { cn, formatDate, formatDateTime, fromLocalInput, timeAgo, toLocalInput } from "@/lib/utils";

type Form = Record<string, string | boolean>;

const toForm = (a: ApplicationDetail): Form => ({
  company_name: a.company_name, job_title: a.job_title, opportunity_type: a.opportunity_type, location: a.location ?? "",
  listing_url: a.listing_url ?? "", apply_url: a.apply_url ?? "", date_discovered: a.date_discovered ?? "", date_saved: a.date_saved ?? "",
  date_applied: a.date_applied ?? "", follow_up_date: a.follow_up_date ?? "", resume_id: a.resume_id ? String(a.resume_id) : "",
  cover_letter_id: a.cover_letter_id ? String(a.cover_letter_id) : "", recruiter_name: a.recruiter_name ?? "", recruiter_email: a.recruiter_email ?? "",
  recruiter_contact: a.recruiter_contact ?? "", callback_received: a.callback_received, rejection_reason: a.rejection_reason ?? "",
  offer_details: a.offer_details ?? "", notes: a.notes ?? "",
});

function ApplicationPageInner() {
  const id = useSearchParams().get("id") ?? "";
  const router = useRouter();
  const { data: a, error, loading, reload, setData } = useApi<ApplicationDetail>(id ? `/applications/${id}` : null);
  const [form, setForm] = useState<Form>({});
  const [resumes, setResumes] = useState<DocumentItem[]>([]);
  const [letters, setLetters] = useState<DocumentItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [statusNote, setStatusNote] = useState("");
  const [eventOpen, setEventOpen] = useState(false);
  const [upload, setUpload] = useState<null | "resumes" | "cover-letters">(null);
  const [showSnapshot, setShowSnapshot] = useState(false);

  const loadDocs = () => {
    api<DocumentItem[]>("/resumes").then(setResumes).catch(() => {});
    api<DocumentItem[]>("/cover-letters").then(setLetters).catch(() => {});
  };
  useEffect(loadDocs, []);
  useEffect(() => { if (a) setForm(toForm(a)); }, [a]);

  if (loading && !a) return <Skeleton className="h-96" />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!a) return null;

  const original = toForm(a);
  const dirty = JSON.stringify(original) !== JSON.stringify(form);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  async function save() {
    setSaving(true);
    try {
      const body: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(form)) {
        if (v === original[k]) continue;
        if (k === "resume_id" || k === "cover_letter_id") body[k] = v ? Number(v) : null;
        else body[k] = v === "" ? null : v;
      }
      setData(await patch<ApplicationDetail>(`/applications/${id}`, body));
      toast.success("Application saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(status: string) {
    try {
      setData(await post<ApplicationDetail>(`/applications/${id}/status`, { status, note: statusNote || undefined }));
      setStatusNote("");
      toast.success("Status updated");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  async function toggleEvent(eid: number, completed: boolean) {
    await patch(`/applications/events/${eid}`, { completed });
    reload();
  }

  const snap = a.snapshot?.data as Record<string, string | null> | undefined;

  return (
    <div className="mx-auto max-w-6xl">
      <Link href="/applications" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> My Applications
      </Link>
      <div className="rounded-2xl border bg-card p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <CompanyLogo name={a.company_name} src={a.company_logo_url} className="h-14 w-14" />
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl" data-testid="application-title">{a.job_title}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              {a.company_id ? <Link href={`/company/?id=${a.company_id}`} className="font-medium text-foreground hover:underline">{a.company_name}</Link> : <span className="font-medium text-foreground">{a.company_name}</span>}
              {a.location && <span>{a.location}</span>}
              <StatusBadge status={a.status} />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {a.apply_url && <Button asChild><a href={a.apply_url} target="_blank" rel="noopener noreferrer">Application page <ExternalLink /></a></Button>}
            {a.listing_url && a.listing_url !== a.apply_url && <Button variant="outline" asChild><a href={a.listing_url} target="_blank" rel="noopener noreferrer">Listing <ExternalLink /></a></Button>}
            {a.opportunity_id && <Button variant="outline" asChild><Link href={`/opportunity/?id=${a.opportunity_id}`}><Eye /> Opportunity</Link></Button>}
          </div>
        </div>
        {/* Status stepper */}
        <div className="mt-5 border-t pt-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {APPLICATION_STATUSES.map((s) => (
              <button
                key={s.value}
                onClick={() => changeStatus(s.value)}
                className={cn("rounded-full border px-2.5 py-1 text-xs font-medium transition-colors", a.status === s.value ? "border-transparent text-white" : "bg-card text-muted-foreground hover:text-foreground")}
                style={a.status === s.value ? { background: s.color } : undefined}
                data-testid={`status-${s.value}`}
              >
                {s.label}
              </button>
            ))}
          </div>
          <Input value={statusNote} onChange={(e) => setStatusNote(e.target.value)} placeholder="Optional note for the next status change (e.g. 'Referred by Priya')" className="mt-2 h-8 max-w-lg text-xs" />
        </div>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-5">
          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>Application details</CardTitle>
              <Button size="sm" onClick={save} disabled={!dirty || saving} data-testid="save-application">{saving ? "Saving…" : "Save changes"}</Button>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              <Field label="Company"><Input value={form.company_name as string ?? ""} onChange={set("company_name")} /></Field>
              <Field label="Job title"><Input value={form.job_title as string ?? ""} onChange={set("job_title")} /></Field>
              <Field label="Opportunity type">
                <NativeSelect value={form.opportunity_type as string ?? ""} onChange={set("opportunity_type")}>
                  {OPPORTUNITY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </NativeSelect>
              </Field>
              <Field label="Location"><Input value={form.location as string ?? ""} onChange={set("location")} /></Field>
              <Field label="Date discovered"><Input type="date" value={form.date_discovered as string ?? ""} onChange={set("date_discovered")} /></Field>
              <Field label="Date saved"><Input type="date" value={form.date_saved as string ?? ""} onChange={set("date_saved")} /></Field>
              <Field label="Date applied"><Input type="date" value={form.date_applied as string ?? ""} onChange={set("date_applied")} data-testid="date-applied" /></Field>
              <Field label="Follow-up date"><Input type="date" value={form.follow_up_date as string ?? ""} onChange={set("follow_up_date")} data-testid="follow-up-date" /></Field>
              <Field label="Listing URL" className="sm:col-span-2"><Input value={form.listing_url as string ?? ""} onChange={set("listing_url")} /></Field>
              <Field label="Direct application URL" className="sm:col-span-2"><Input value={form.apply_url as string ?? ""} onChange={set("apply_url")} /></Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Documents used</CardTitle></CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              {([["resume_id", "Resume", resumes, "resumes"], ["cover_letter_id", "Cover letter", letters, "cover-letters"]] as const).map(([key, label, docs, kind]) => {
                const chosen = docs.find((d) => String(d.id) === form[key]);
                return (
                  <div key={key} className="space-y-2">
                    <Field label={label}>
                      <NativeSelect value={form[key] as string ?? ""} onChange={set(key)} data-testid={`select-${key}`}>
                        <option value="">None</option>
                        {docs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                      </NativeSelect>
                    </Field>
                    <div className="flex flex-wrap gap-2">
                      {chosen && (
                        <Button variant="ghost" size="sm" onClick={() => downloadFile(`/${kind}/${chosen.id}/download`, chosen.original_filename, true)}>
                          <FileText /> View
                        </Button>
                      )}
                      <Button variant="ghost" size="sm" onClick={() => setUpload(kind)}><Upload /> Upload new</Button>
                    </div>
                  </div>
                );
              })}
              {dirty && <p className="text-xs text-amber-700 sm:col-span-2">Remember to “Save changes” above.</p>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Recruiter & outcome</CardTitle></CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              <Field label="Recruiter name"><Input value={form.recruiter_name as string ?? ""} onChange={set("recruiter_name")} /></Field>
              <Field label="Recruiter email"><Input type="email" value={form.recruiter_email as string ?? ""} onChange={set("recruiter_email")} /></Field>
              <Field label="Other contact details" className="sm:col-span-2"><Input value={form.recruiter_contact as string ?? ""} onChange={set("recruiter_contact")} placeholder="Phone, LinkedIn…" /></Field>
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <Checkbox checked={!!form.callback_received} onCheckedChange={(c) => setForm({ ...form, callback_received: !!c })} /> Callback received
              </label>
              <Field label="Rejection reason"><Textarea rows={2} value={form.rejection_reason as string ?? ""} onChange={set("rejection_reason")} /></Field>
              <Field label="Offer details"><Textarea rows={2} value={form.offer_details as string ?? ""} onChange={set("offer_details")} /></Field>
              <Field label="Personal notes" className="sm:col-span-2"><Textarea rows={4} value={form.notes as string ?? ""} onChange={set("notes")} /></Field>
            </CardContent>
          </Card>

          {snap && (
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <div>
                  <CardTitle>Saved job snapshot</CardTitle>
                  <p className="text-xs text-muted-foreground">Captured {formatDateTime(a.snapshot!.captured_at)} — kept even if the listing is removed.</p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => setShowSnapshot((s) => !s)}>{showSnapshot ? "Hide" : "Show"}</Button>
              </CardHeader>
              {showSnapshot && (
                <CardContent>
                  {snap.description_html ? <div className="prose-job" dangerouslySetInnerHTML={{ __html: snap.description_html }} /> : <p className="whitespace-pre-line text-sm">{snap.description_text || "No description was available."}</p>}
                </CardContent>
              )}
            </Card>
          )}
        </div>

        <div className="space-y-5">
          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>Interviews & assessments</CardTitle>
              <Button size="sm" variant="outline" onClick={() => setEventOpen(true)} data-testid="add-event"><Plus /> Add</Button>
            </CardHeader>
            <CardContent className="space-y-2">
              {a.events.length === 0 && <p className="text-sm text-muted-foreground">None scheduled.</p>}
              {a.events.map((ev) => (
                <div key={ev.id} className="flex items-start gap-2 rounded-lg border p-2.5">
                  <button onClick={() => toggleEvent(ev.id, !ev.completed)} aria-label="Toggle completed" className="mt-0.5">
                    {ev.completed ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <Circle className="h-4 w-4 text-muted-foreground" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className={cn("text-sm font-medium capitalize", ev.completed && "line-through opacity-60")}>{ev.title || ev.kind}</p>
                    <p className="text-xs text-muted-foreground"><CalendarClock className="mr-1 inline h-3 w-3" />{formatDateTime(ev.scheduled_at)} · <span className="capitalize">{ev.kind}</span></p>
                    {ev.notes && <p className="mt-1 text-xs text-muted-foreground">{ev.notes}</p>}
                  </div>
                  <button onClick={async () => { await del(`/applications/events/${ev.id}`); reload(); }} className="text-muted-foreground hover:text-destructive" aria-label="Delete event">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Status history</CardTitle></CardHeader>
            <CardContent>
              <ol className="relative border-l pl-4">
                {[...a.history].reverse().map((h) => (
                  <li key={h.id} className="mb-3 last:mb-0">
                    <span className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-card" style={{ background: statusColor(h.to_status) }} />
                    <StatusBadge status={h.to_status} />
                    <p className="mt-0.5 text-xs text-muted-foreground">{formatDateTime(h.changed_at)} · {timeAgo(h.changed_at)}</p>
                    {h.note && <p className="text-xs italic text-muted-foreground">“{h.note}”</p>}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-2 p-4 text-xs text-muted-foreground">
              <p>Added {formatDate(a.created_at)} · Updated {timeAgo(a.updated_at)}</p>
              {a.company_id && <Link href={`/company/?id=${a.company_id}`} className="inline-flex items-center gap-1 text-primary hover:underline"><Building2 className="h-3.5 w-3.5" /> Company profile</Link>}
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start text-destructive"
                onClick={async () => {
                  if (!confirm("Delete this application and its history?")) return;
                  await del(`/applications/${id}`);
                  toast.success("Application deleted");
                  router.push("/applications");
                }}
              >
                <Trash2 /> Delete application
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      <EventDialog open={eventOpen} onOpenChange={setEventOpen} appId={a.id} onSaved={setData} />
      {upload && (
        <UploadDialog
          kind={upload}
          open={!!upload}
          onOpenChange={(o) => !o && setUpload(null)}
          onUploaded={(doc) => {
            loadDocs();
            setForm((f) => ({ ...f, [upload === "resumes" ? "resume_id" : "cover_letter_id"]: String(doc.id) }));
          }}
        />
      )}
    </div>
  );
}

function EventDialog({ open, onOpenChange, appId, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; appId: number; onSaved: (a: ApplicationDetail) => void }) {
  const [kind, setKind] = useState("interview");
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState("");
  const [notes, setNotes] = useState("");
  useEffect(() => {
    if (open) {
      setKind("interview");
      setTitle("");
      setNotes("");
      const d = new Date(Date.now() + 86400000);
      d.setHours(10, 0, 0, 0);
      setWhen(toLocalInput(d.toISOString()));
    }
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Add interview or assessment</DialogTitle></DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              onSaved(await post<ApplicationDetail>(`/applications/${appId}/events`, { kind, title: title || null, scheduled_at: fromLocalInput(when), notes: notes || null }));
              toast.success("Added to calendar");
              onOpenChange(false);
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Failed");
            }
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Type">
              <NativeSelect value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="interview">Interview</option>
                <option value="assessment">Assessment</option>
                <option value="other">Other</option>
              </NativeSelect>
            </Field>
            <Field label="Date & time"><Input type="datetime-local" required value={when} onChange={(e) => setWhen(e.target.value)} /></Field>
          </div>
          <Field label="Title"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Round 1 — Hiring manager" /></Field>
          <Field label="Notes"><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit">Add</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function ApplicationPage() {
  return (
    <Suspense fallback={null}>
      <ApplicationPageInner />
    </Suspense>
  );
}
