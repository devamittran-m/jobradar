"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { api, post, type ApplicationDetail, type DocumentItem } from "@/lib/api";
import { APPLICATION_STATUSES, OPPORTUNITY_TYPES } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const EMPTY = { company_name: "", job_title: "", opportunity_type: "full_time", status: "saved", location: "", listing_url: "", apply_url: "", date_applied: "", resume_id: "", notes: "" };

export function NewApplicationDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated?: () => void }) {
  const router = useRouter();
  const [f, setF] = useState(EMPTY);
  const [resumes, setResumes] = useState<DocumentItem[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setF(EMPTY);
      api<DocumentItem[]>("/resumes").then(setResumes).catch(() => {});
    }
  }, [open]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const body: Record<string, unknown> = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== ""));
      if (body.resume_id) body.resume_id = Number(body.resume_id);
      const app = await post<ApplicationDetail>("/applications", body);
      toast.success("Application added");
      onOpenChange(false);
      onCreated?.();
      router.push(`/application/?id=${app.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Add an application manually</DialogTitle>
          <DialogDescription>For opportunities found outside Job Radar — LinkedIn, Naukri, Internshala, referrals, campus drives…</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Company *"><Input required value={f.company_name} onChange={set("company_name")} data-testid="manual-company" /></Field>
            <Field label="Job title *"><Input required value={f.job_title} onChange={set("job_title")} data-testid="manual-title" /></Field>
            <Field label="Opportunity type">
              <NativeSelect value={f.opportunity_type} onChange={set("opportunity_type")}>
                {OPPORTUNITY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Status">
              <NativeSelect value={f.status} onChange={set("status")}>
                {APPLICATION_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Location"><Input value={f.location} onChange={set("location")} /></Field>
            <Field label="Date applied"><Input type="date" value={f.date_applied} onChange={set("date_applied")} /></Field>
          </div>
          <Field label="Listing URL"><Input value={f.listing_url} onChange={set("listing_url")} placeholder="https://…" /></Field>
          <Field label="Direct application URL"><Input value={f.apply_url} onChange={set("apply_url")} placeholder="https://…" /></Field>
          <Field label="Resume used">
            <NativeSelect value={f.resume_id} onChange={set("resume_id")}>
              <option value="">None selected</option>
              {resumes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Notes"><Textarea rows={2} value={f.notes} onChange={set("notes")} /></Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy}>Add application</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
