"use client";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { UploadCloud } from "lucide-react";
import { api, type DocumentItem } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatBytes } from "@/lib/utils";

export function UploadDialog({ kind, open, onOpenChange, onUploaded }: { kind: "resumes" | "cover-letters"; open: boolean; onOpenChange: (o: boolean) => void; onUploaded: (d: DocumentItem) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const label = kind === "resumes" ? "resume" : "cover letter";
  useEffect(() => {
    if (open) { setFile(null); setName(""); setNotes(""); }
  }, [open]);

  function pick(f: File | undefined) {
    if (!f) return;
    if (!/\.(pdf|docx)$/i.test(f.name)) return toast.error("Only PDF and DOCX files are allowed.");
    if (f.size > 10 * 1024 * 1024) return toast.error("File is larger than 10 MB.");
    setFile(f);
    if (!name) setName(f.name.replace(/\.(pdf|docx)$/i, ""));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("name", name);
    if (notes) fd.append("notes", notes);
    try {
      const doc = await api<DocumentItem>(`/${kind}`, { method: "POST", body: fd });
      toast.success(`${doc.name} uploaded`);
      onUploaded(doc);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Upload a {label}</DialogTitle>
          <DialogDescription>PDF or DOCX, up to 10 MB. Every upload is stored as a new version — older versions are never overwritten.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <div
            onClick={() => input.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files?.[0]); }}
            className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed p-6 text-center hover:border-primary hover:bg-accent/40"
          >
            <UploadCloud className="h-7 w-7 text-primary" />
            {file ? (
              <p className="text-sm font-medium">{file.name} <span className="font-normal text-muted-foreground">({formatBytes(file.size)})</span></p>
            ) : (
              <p className="text-sm text-muted-foreground">Drop a file here or <span className="font-medium text-primary">browse</span></p>
            )}
            <input ref={input} type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="hidden" onChange={(e) => pick(e.target.files?.[0])} data-testid="file-input" />
          </div>
          <Field label="Version name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Product Analyst — v3 (SQL focus)" data-testid="doc-name" /></Field>
          <Field label="Notes"><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What's different in this version?" /></Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={!file || busy} data-testid="upload-submit">{busy ? "Uploading…" : "Upload"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
