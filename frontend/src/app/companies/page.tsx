"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Building2, Plus, Search, Eye } from "lucide-react";
import { api, post, type Company, type CompanyBrief, type Page } from "@/lib/api";
import { useDebounced } from "@/lib/hooks";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Checkbox, EmptyState, Skeleton } from "@/components/ui/misc";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CompanyLogo } from "@/components/shared/company-logo";
import { ErrorBox, PageHeader, Pagination } from "@/components/shared/page-header";
import { sourceLabel } from "@/lib/constants";
import { timeAgo } from "@/lib/utils";

const PAGE_SIZE = 30;

export default function CompaniesPage() {
  const [text, setText] = useState("");
  const q = useDebounced(text);
  const [industry, setIndustry] = useState("");
  const [platform, setPlatform] = useState("");
  const [openings, setOpenings] = useState("");
  const [tracked, setTracked] = useState("");
  const [india, setIndia] = useState(false);
  const [sort, setSort] = useState("openings");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page<CompanyBrief> | null>(null);
  const [industries, setIndustries] = useState<{ value: string; count: number }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  useEffect(() => {
    api<{ value: string; count: number }[]>("/companies/industries").then(setIndustries).catch(() => {});
  }, []);
  useEffect(() => setPage(1), [q, industry, platform, openings, tracked, india, sort]);
  useEffect(() => {
    api<Page<CompanyBrief>>("/companies", {
      params: { q, industry, platform, has_openings: openings || undefined, tracked: tracked || undefined, india: india || undefined, sort, page, page_size: PAGE_SIZE },
    })
      .then((d) => { setData(d); setError(null); })
      .catch((e) => setError(e.message));
  }, [q, industry, platform, openings, tracked, india, sort, page]);

  return (
    <div>
      <PageHeader
        title="Companies"
        description="Your persistent company directory. Companies stay here even with zero openings; career boards are checked on every search."
        actions={<Button onClick={() => setAddOpen(true)} data-testid="add-company"><Plus /> Add company</Button>}
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search companies or industries…" className="pl-9" />
        </div>
        <NativeSelect value={industry} onChange={(e) => setIndustry(e.target.value)} className="w-auto">
          <option value="">All industries</option>
          {industries.map((i) => <option key={i.value} value={i.value}>{i.value} ({i.count})</option>)}
        </NativeSelect>
        <NativeSelect value={platform} onChange={(e) => setPlatform(e.target.value)} className="w-auto">
          <option value="">Any platform</option>
          {["greenhouse", "lever", "ashby", "workable", "smartrecruiters", "recruitee"].map((p) => <option key={p} value={p}>{sourceLabel(p)}</option>)}
          <option value="none">No board linked</option>
        </NativeSelect>
        <NativeSelect value={openings} onChange={(e) => setOpenings(e.target.value)} className="w-auto">
          <option value="">Any openings</option>
          <option value="true">Hiring now</option>
          <option value="false">No current openings</option>
        </NativeSelect>
        <NativeSelect value={tracked} onChange={(e) => setTracked(e.target.value)} className="w-auto">
          <option value="">All</option>
          <option value="true">Tracked (monitored)</option>
        </NativeSelect>
        <label className="flex items-center gap-2 rounded-md border bg-card px-3 py-2 text-sm">
          <Checkbox checked={india} onCheckedChange={(c) => setIndia(!!c)} /> India presence
        </label>
        <NativeSelect value={sort} onChange={(e) => setSort(e.target.value)} className="w-auto">
          <option value="openings">Most openings</option>
          <option value="name">Name A–Z</option>
          <option value="recent">Recently added</option>
          <option value="checked">Recently checked</option>
        </NativeSelect>
      </div>
      {error && <ErrorBox message={error} />}
      {!data && !error && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 9 }).map((_, i) => <Skeleton key={i} className="h-28" />)}</div>}
      {data && <p className="mb-3 text-sm text-muted-foreground">{data.total.toLocaleString()} companies</p>}
      {data && data.items.length === 0 && <EmptyState icon={Building2} title="No companies match" description="Try different filters, or add a company by name or careers-page URL." />}
      {data && data.items.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.items.map((c) => (
            <Link key={c.id} href={`/company/?id=${c.id}`} className="flex flex-col gap-3 rounded-xl border bg-card p-4 transition-shadow hover:shadow-md" data-testid="company-card">
              <div className="flex items-start gap-3">
                <CompanyLogo name={c.name} src={c.logo_url} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{c.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{c.industry || "Industry not set"}</p>
                </div>
                {c.is_tracked && <Badge variant="info"><Eye /> Tracked</Badge>}
              </div>
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span className={c.active_vacancies > 0 ? "font-semibold text-emerald-700" : ""}>
                  {c.active_vacancies > 0 ? `${c.active_vacancies} active opening${c.active_vacancies === 1 ? "" : "s"}` : "No known openings"}
                </span>
                <span>{c.ats_platform ? sourceLabel(c.ats_platform) : "No board"}{c.last_checked_at ? ` · checked ${timeAgo(c.last_checked_at)}` : ""}</span>
              </div>
            </Link>
          ))}
        </div>
      )}
      {data && <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />}
      <AddCompanyDialog open={addOpen} onOpenChange={setAddOpen} />
    </div>
  );
}

function AddCompanyDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const [form, setForm] = useState({ name: "", careers_url: "", website: "", linkedin_url: "", industry: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const c = await post<Company>("/companies", { ...form, is_tracked: true, auto_detect_board: true });
      toast.success(`${c.name} added`, { description: c.ats_platform ? `Careers board found on ${sourceLabel(c.ats_platform)}.` : "No supported careers board was detected — you can add the careers URL later." });
      onOpenChange(false);
      router.push(`/company/?id=${c.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add a company</DialogTitle>
          <DialogDescription>Job Radar will try to detect its careers board on Greenhouse, Lever, Ashby, Workable and SmartRecruiters so its openings are included in searches and monitoring.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <Field label="Company name *"><Input required value={form.name} onChange={set("name")} placeholder="e.g. Razorpay" data-testid="company-name-input" /></Field>
          <Field label="Careers page URL" hint="Optional. Paste a Greenhouse/Lever/Ashby/Workable/SmartRecruiters/Recruitee link for exact detection."><Input value={form.careers_url} onChange={set("careers_url")} placeholder="https://jobs.lever.co/company" /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Website"><Input value={form.website} onChange={set("website")} placeholder="https://…" /></Field>
            <Field label="Industry"><Input value={form.industry} onChange={set("industry")} placeholder="Fintech" /></Field>
          </div>
          <Field label="LinkedIn page"><Input value={form.linkedin_url} onChange={set("linkedin_url")} placeholder="https://www.linkedin.com/company/…" /></Field>
          <Field label="Notes"><Textarea rows={2} value={form.notes} onChange={set("notes")} /></Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy || !form.name.trim()}>{busy ? "Adding & detecting board…" : "Add company"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
