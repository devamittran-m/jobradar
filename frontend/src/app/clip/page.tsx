"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { BookmarkPlus, KanbanSquare, Loader2 } from "lucide-react";
import { LOCAL_MODE, post } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/shared/page-header";
import { SaveFromAnywhereHelp } from "@/components/opportunities/external-search";

interface Clip { title: string; company: string; location: string; url: string; description: string; site: string; salary: string; posted: string; deadline: string; type: string }
const EMPTY: Clip = { title: "", company: "", location: "", url: "", description: "", site: "", salary: "", posted: "", deadline: "", type: "" };

const SITE_NAMES: Record<string, string> = {
  "linkedin.com": "LinkedIn", "naukri.com": "Naukri", "internshala.com": "Internshala", "indeed.com": "Indeed", "foundit.in": "Foundit",
  "wellfound.com": "Wellfound", "unstop.com": "Unstop", "aicte-india.org": "AICTE", "instahyre.com": "Instahyre", "glassdoor.co.in": "Glassdoor", "glassdoor.com": "Glassdoor",
};
const siteName = (host: string) => Object.entries(SITE_NAMES).find(([d]) => host === d || host.endsWith("." + d))?.[1] || host.replace(/^www\./, "");

/** Parse what the bookmarklet (URL hash) or Android share sheet (?title=&text=&url=) sent. */
function readClip(search: URLSearchParams): Clip {
  const c = { ...EMPTY };
  const hash = typeof window !== "undefined" ? window.location.hash.slice(1) : "";
  const h = new URLSearchParams(hash);
  const get = (k: string) => h.get(k) || search.get(k) || "";
  c.title = get("title");
  c.company = get("company");
  c.location = get("location");
  c.description = get("description");
  c.salary = get("salary");
  c.posted = get("posted");
  c.deadline = get("deadline");
  c.type = get("type");
  c.url = get("url");
  // Shared from an app: the link is often inside the text.
  const text = search.get("text") || "";
  if (!c.url) c.url = text.match(/https?:\/\/\S+/)?.[0] || "";
  if (text && !c.description) c.description = text.replace(c.url, "").trim();
  try {
    const host = c.url ? new URL(c.url).hostname : get("site");
    c.site = siteName(host);
  } catch {
    /* ignore */
  }
  // "Product Analyst - Acme | LinkedIn" / "Product Analyst at Acme" → title + company
  if (c.title && !c.company) {
    const t = c.title.replace(/\s*[|–-]\s*(LinkedIn|Naukri(\.com)?|Internshala|Indeed|Foundit|Wellfound|Unstop|Glassdoor)\s*$/i, "");
    const m = t.match(/^(.+?)\s+(?:at|@)\s+(.+)$/i) || t.match(/^(.+?)\s+[|–-]\s+(.+)$/);
    if (m) {
      c.title = m[1].trim();
      c.company = m[2].replace(/\s*[|–-].*$/, "").trim();
    } else c.title = t;
  }
  return c;
}

function ClipInner() {
  const sp = useSearchParams();
  const router = useRouter();
  const [c, setC] = useState<Clip>(EMPTY);
  const [busy, setBusy] = useState<"save" | "track" | null>(null);
  useEffect(() => setC(readClip(new URLSearchParams(sp.toString()))), [sp]);
  const set = (k: keyof Clip) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setC({ ...c, [k]: e.target.value });

  async function submit(track: boolean) {
    if (!c.title.trim() || !c.company.trim()) return toast.error("Title and company are required");
    setBusy(track ? "track" : "save");
    try {
      if (LOCAL_MODE) {
        const o = await post<{ id: number }>("/opportunities", {
          title: c.title, company_name: c.company, location: c.location || null, listing_url: c.url || null, description: c.description || null,
          salary_text: c.salary || null, posted_at: c.posted || null, deadline: c.deadline || null, employment_type: c.type || null, site: c.site || null, save: true,
        });
        if (track) {
          const app = await post<{ id: number }>("/applications", { opportunity_id: o.id, status: "saved" });
          router.push(`/application/?id=${app.id}`);
        } else router.push(`/opportunity/?id=${o.id}`);
      } else {
        const app = await post<{ id: number }>("/applications", {
          company_name: c.company, job_title: c.title, location: c.location || null, listing_url: c.url || null, apply_url: c.url || null,
          notes: [c.site && `Saved from ${c.site}`, c.description].filter(Boolean).join("\n\n") || null, status: "saved",
        });
        router.push(`/application/?id=${app.id}`);
      }
      toast.success(track ? "Saved and added to My Applications" : "Saved to Job Radar");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Save a job to Job Radar" description={c.site ? `From ${c.site} — check the details, then save.` : "Paste or check the details of a job you found elsewhere, then save it."} />
      <Card>
        <CardContent className="grid gap-3 pt-6 sm:grid-cols-2">
          <Field label="Job title *"><Input value={c.title} onChange={set("title")} data-testid="clip-title" /></Field>
          <Field label="Company *"><Input value={c.company} onChange={set("company")} data-testid="clip-company" /></Field>
          <Field label="Location"><Input value={c.location} onChange={set("location")} /></Field>
          <Field label="Salary / stipend"><Input value={c.salary} onChange={set("salary")} placeholder="Not disclosed" /></Field>
          <Field label="Listing URL" className="sm:col-span-2"><Input value={c.url} onChange={set("url")} placeholder="https://…" /></Field>
          <Field label="Description" className="sm:col-span-2"><Textarea rows={8} value={c.description} onChange={set("description")} placeholder="Paste the job description (optional, but kept as a snapshot if the listing disappears)" /></Field>
          <div className="flex flex-wrap justify-end gap-2 sm:col-span-2">
            <Button variant="outline" onClick={() => submit(false)} disabled={!!busy} data-testid="clip-save">{busy === "save" ? <Loader2 className="animate-spin" /> : <BookmarkPlus />} Save</Button>
            <Button onClick={() => submit(true)} disabled={!!busy} data-testid="clip-track">{busy === "track" ? <Loader2 className="animate-spin" /> : <KanbanSquare />} Save & add to My Applications</Button>
          </div>
        </CardContent>
      </Card>
      <SaveFromAnywhereHelp />
    </div>
  );
}

export default function ClipPage() {
  return (
    <Suspense fallback={null}>
      <ClipInner />
    </Suspense>
  );
}
