"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { FileText, Upload, Download, Eye, Trash2, Pencil, Check, X } from "lucide-react";
import { api, del, downloadFile, patch, type Application, type DocumentItem } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { EmptyState, Skeleton } from "@/components/ui/misc";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ErrorBox, PageHeader } from "@/components/shared/page-header";
import { UploadDialog } from "@/components/documents/upload-dialog";
import { StatusBadge } from "@/components/applications/status-badge";
import { formatBytes, formatDate } from "@/lib/utils";

function DocList({ kind }: { kind: "resumes" | "cover-letters" }) {
  const [docs, setDocs] = useState<DocumentItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState({ name: "", notes: "" });
  const [usage, setUsage] = useState<Record<number, Application[]>>({});
  const label = kind === "resumes" ? "resume" : "cover letter";

  const load = useCallback(() => {
    api<DocumentItem[]>(`/${kind}`).then((d) => { setDocs(d); setError(null); }).catch((e) => setError(e.message));
  }, [kind]);
  useEffect(load, [load]);

  async function showUsage(id: number) {
    if (usage[id]) return setUsage(({ [id]: _, ...rest }) => rest);
    const apps = await api<Application[]>(`/${kind}/${id}/applications`);
    setUsage((u) => ({ ...u, [id]: apps }));
  }

  return (
    <div>
      <div className="mb-4 flex justify-end">
        <Button onClick={() => setOpen(true)} data-testid={`upload-${kind}`}><Upload /> Upload {label}</Button>
      </div>
      {error && <ErrorBox message={error} onRetry={load} />}
      {!docs && !error && <Skeleton className="h-40" />}
      {docs && docs.length === 0 && (
        <EmptyState icon={FileText} title={`No ${label}s yet`} description={`Upload ${label} versions to keep track of exactly which one you sent to each application.`} action={<Button size="sm" onClick={() => setOpen(true)}><Upload /> Upload</Button>} />
      )}
      {docs && docs.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2">
          {docs.map((d) => (
            <div key={d.id} className="rounded-xl border bg-card p-4" data-testid="document-card">
              <div className="flex items-start gap-3">
                <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold text-white ${d.content_type.includes("pdf") ? "bg-rose-500" : "bg-sky-600"}`}>
                  {d.content_type.includes("pdf") ? "PDF" : "DOCX"}
                </div>
                <div className="min-w-0 flex-1">
                  {editing === d.id ? (
                    <div className="space-y-2">
                      <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                      <Textarea rows={2} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} placeholder="Notes" />
                      <div className="flex gap-2">
                        <Button size="sm" onClick={async () => { await patch(`/${kind}/${d.id}`, draft); setEditing(null); load(); toast.success("Saved"); }}><Check /> Save</Button>
                        <Button size="sm" variant="ghost" onClick={() => setEditing(null)}><X /> Cancel</Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="truncate font-semibold">{d.name}</p>
                      <p className="truncate text-xs text-muted-foreground">{d.original_filename} · {formatBytes(d.size_bytes)} · uploaded {formatDate(d.created_at)}</p>
                      {d.notes && <p className="mt-1.5 text-sm text-foreground/80">{d.notes}</p>}
                    </>
                  )}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-1 border-t pt-3">
                <button onClick={() => showUsage(d.id)} className="mr-auto text-xs font-medium text-primary hover:underline">
                  Used in {d.application_count} application{d.application_count === 1 ? "" : "s"}
                </button>
                <Button variant="ghost" size="icon-sm" onClick={() => downloadFile(`/${kind}/${d.id}/download`, d.original_filename, true)} aria-label="View"><Eye /></Button>
                <Button variant="ghost" size="icon-sm" onClick={() => downloadFile(`/${kind}/${d.id}/download`, d.original_filename)} aria-label="Download"><Download /></Button>
                <Button variant="ghost" size="icon-sm" onClick={() => { setEditing(d.id); setDraft({ name: d.name, notes: d.notes ?? "" }); }} aria-label="Edit"><Pencil /></Button>
                <Button variant="ghost" size="icon-sm" className="text-destructive" aria-label="Delete" onClick={async () => {
                  if (!confirm(`Delete “${d.name}”? Applications that used it will keep their record but lose the file link.`)) return;
                  await del(`/${kind}/${d.id}`);
                  toast.success("Deleted");
                  load();
                }}><Trash2 /></Button>
              </div>
              {usage[d.id] && (
                <div className="mt-2 space-y-1.5">
                  {usage[d.id].length === 0 && <p className="text-xs text-muted-foreground">Not used yet.</p>}
                  {usage[d.id].map((a) => (
                    <Link key={a.id} href={`/application/?id=${a.id}`} className="flex items-center justify-between gap-2 rounded-md bg-muted/60 px-2 py-1.5 text-xs hover:bg-muted">
                      <span className="truncate">{a.job_title} · {a.company_name}</span>
                      <StatusBadge status={a.status} />
                    </Link>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <UploadDialog kind={kind} open={open} onOpenChange={setOpen} onUploaded={load} />
    </div>
  );
}

export default function ResumesPage() {
  return (
    <div>
      <PageHeader title="Resume Library" description="Every version you upload is kept. Link the exact resume and cover letter you used to each application." />
      <Tabs defaultValue="resumes">
        <TabsList>
          <TabsTrigger value="resumes">Resumes</TabsTrigger>
          <TabsTrigger value="letters">Cover letters</TabsTrigger>
        </TabsList>
        <TabsContent value="resumes"><DocList kind="resumes" /></TabsContent>
        <TabsContent value="letters"><DocList kind="cover-letters" /></TabsContent>
      </Tabs>
    </div>
  );
}
