"use client";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Search, Radar, LayoutGrid, List, BookmarkPlus, Settings2, Sparkles } from "lucide-react";
import { api, post, type Opportunity, type Page, type SearchFilters, type SearchRun, type SourceInfo } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Checkbox, EmptyState, Skeleton } from "@/components/ui/misc";
import { Input, NativeSelect } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FiltersPanel } from "@/components/opportunities/filters";
import { OpportunityCard, OpportunityTable } from "@/components/opportunities/opportunity-card";
import { SearchStatusPanel } from "@/components/opportunities/search-status";
import { AlsoSearchOn } from "@/components/opportunities/external-search";
import { ErrorBox, Pagination } from "@/components/shared/page-header";
import { cn } from "@/lib/utils";

const EXAMPLES = ["Product Analyst", "Data Analyst", "Business Analyst", "Product Manager", "Data Scientist", "AI/ML Engineer", "Strategy Analyst", "Finance Analyst", "Management Intern", "Business Operations Intern", "Live Projects", "Research Internships"];
const PAGE_SIZE = 24;

function DiscoverInner() {
  const router = useRouter();
  const params = useSearchParams();
  const searchId = params.get("search") ? Number(params.get("search")) : null;
  const initialQ = params.get("q") ?? "";

  const [query, setQuery] = useState(initialQ);
  const [run, setRun] = useState<SearchRun | null>(null);
  const [results, setResults] = useState<Page<Opportunity> | null>(null);
  const [filters, setFilters] = useState<SearchFilters>({});
  const [sort, setSort] = useState("relevance");
  const [page, setPage] = useState(1);
  const [view, setView] = useState<"cards" | "table">("cards");
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [sources, setSources] = useState<SourceInfo[]>([]);
  const [selectedSources, setSelectedSources] = useState<string[] | null>(null);
  const [showSources, setShowSources] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const autoStarted = useRef(false);

  useEffect(() => {
    api<SourceInfo[]>("/sources").then(setSources).catch(() => {});
    const v = window.localStorage.getItem("jobradar.view");
    if (v === "table" || v === "cards") setView(v);
  }, []);

  const start = useCallback(
    async (q: string) => {
      if (!q.trim()) return;
      setStarting(true);
      setError(null);
      setResults(null);
      setPage(1);
      try {
        const r = await post<SearchRun>("/search", { query: q.trim(), filters: {}, sources: selectedSources ?? undefined });
        setRun(r);
        setFilters(r.filters ?? {});
        router.replace(`/discover?search=${r.id}`, { scroll: false });
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setStarting(false);
      }
    },
    [router, selectedSources],
  );

  // Auto-start from ?q=
  useEffect(() => {
    if (initialQ && !searchId && !autoStarted.current) {
      autoStarted.current = true;
      start(initialQ);
    }
  }, [initialQ, searchId, start]);

  // Load an existing search (?search=id)
  useEffect(() => {
    if (!searchId) return;
    if (run?.id === searchId) return;
    api<SearchRun>(`/search/${searchId}`)
      .then((r) => {
        setRun(r);
        setQuery(r.query);
        setFilters(r.filters ?? {});
      })
      .catch((e) => setError(e.message));
  }, [searchId, run?.id]);

  const loadResults = useCallback(async () => {
    if (!run) return;
    try {
      const r = await api<Page<Opportunity>>(`/search/${run.id}/results`, {
        params: { ...filters, sort, page, page_size: PAGE_SIZE } as Record<string, string | number | string[]>,
      });
      setResults(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [run, filters, sort, page]);

  useEffect(() => {
    loadResults();
  }, [loadResults]);

  // Poll while the search runs — results appear progressively as each source finishes.
  const running = run && (run.status === "running" || run.status === "pending");
  useEffect(() => {
    if (!running || !run) return;
    const t = setInterval(async () => {
      try {
        const r = await api<SearchRun>(`/search/${run.id}`);
        setRun(r);
      } catch {
        /* keep polling */
      }
    }, 1500);
    return () => clearInterval(t);
  }, [running, run]);

  useEffect(() => {
    setPage(1);
  }, [filters, sort]);

  const patchItem = (id: number, p: Partial<Opportunity>) =>
    setResults((r) => (r ? { ...r, items: r.items.map((o) => (o.id === id ? { ...o, ...p } : o)) } : r));

  const searchable = sources.filter((s) => s.kind !== "unavailable");
  const activeSourceKeys = selectedSources ?? searchable.filter((s) => s.default_enabled).map((s) => s.key);

  return (
    <div>
      {/* Hero search */}
      <div className={cn("relative overflow-hidden rounded-2xl border bg-sidebar px-4 text-white sm:px-8", run ? "py-6" : "py-10 sm:py-14")}>
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full border border-teal-400/20" />
        <div className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full border border-teal-400/25" />
        <div className="relative mx-auto max-w-3xl">
          {!run && (
            <div className="mb-5 text-center">
              <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs text-teal-200">
                <Radar className="h-3.5 w-3.5" /> Searches company career boards & public job feeds
              </div>
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">What opportunity are you looking for?</h1>
              <p className="mt-2 text-sm text-slate-300">Type a role, internship or project and press Enter. Related titles are included automatically.</p>
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              start(query);
            }}
            className="flex gap-2"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="e.g. Product Analyst, Data Science Intern, Live Projects"
                className="h-12 w-full rounded-xl border-0 bg-white pl-12 pr-4 text-[0.95rem] text-foreground shadow-lg outline-none ring-teal-400 focus:ring-2"
                aria-label="Search opportunities"
                data-testid="search-input"
              />
            </div>
            <Button type="submit" size="lg" className="h-12 rounded-xl px-5" disabled={starting || !query.trim()} data-testid="search-submit">
              {starting ? "Starting…" : "Search"}
            </Button>
          </form>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {!run &&
              EXAMPLES.map((ex) => (
                <button key={ex} onClick={() => { setQuery(ex); start(ex); }} className="rounded-full bg-white/10 px-2.5 py-1 text-xs text-slate-200 hover:bg-white/20">
                  {ex}
                </button>
              ))}
            <button onClick={() => setShowSources((s) => !s)} className="ml-auto inline-flex items-center gap-1 text-xs text-teal-200 hover:text-white">
              <Settings2 className="h-3.5 w-3.5" /> Sources ({activeSourceKeys.length})
            </button>
          </div>
          {showSources && (
            <div className="mt-3 grid gap-2 rounded-xl bg-white/5 p-3 sm:grid-cols-2 lg:grid-cols-3">
              {searchable.map((s) => (
                <label key={s.key} className={cn("flex items-start gap-2 text-sm", !s.configured && "opacity-50")}>
                  <Checkbox
                    className="mt-0.5 border-white/40"
                    disabled={!s.configured}
                    checked={activeSourceKeys.includes(s.key)}
                    onCheckedChange={(c) => {
                      const next = new Set(activeSourceKeys);
                      if (c) next.add(s.key);
                      else next.delete(s.key);
                      setSelectedSources([...next]);
                    }}
                  />
                  <span>
                    {s.name}
                    <span className="block text-[11px] text-slate-400">{s.configured ? s.coverage : s.status_reason}</span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      {error && <div className="mt-4"><ErrorBox message={error} /></div>}

      {run && (
        <div className="mt-5 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted-foreground">
              Results for <span className="font-semibold text-foreground">“{run.query}”</span>, including:
            </span>
            {run.expanded_keywords.slice(1, 12).map((k) => (
              <span key={k} className="rounded-md bg-accent px-2 py-0.5 text-xs text-accent-foreground">
                {k}
              </span>
            ))}
          </div>
          <SearchStatusPanel run={run} />
          <AlsoSearchOn query={run.query} location={filters.location} region={filters.region} />
        </div>
      )}

      {run && (
        <div className="mt-5 grid gap-5 lg:grid-cols-[260px_1fr]">
          <FiltersPanel value={filters} onChange={setFilters} sources={(run.sources ?? []).map((s) => ({ value: s }))} />
          <div className="min-w-0">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <p className="mr-auto text-sm text-muted-foreground" data-testid="results-count">
                {results ? `${results.total.toLocaleString()} matching opportunit${results.total === 1 ? "y" : "ies"}` : "Loading…"}
              </p>
              <NativeSelect value={sort} onChange={(e) => setSort(e.target.value)} className="h-8 w-auto text-xs" aria-label="Sort">
                <option value="relevance">Most relevant</option>
                <option value="newest">Newest</option>
                <option value="company">Company A–Z</option>
                <option value="salary">Highest pay</option>
                <option value="deadline">Deadline soonest</option>
              </NativeSelect>
              <div className="flex rounded-md border bg-card p-0.5">
                {(["cards", "table"] as const).map((v) => (
                  <button
                    key={v}
                    onClick={() => {
                      setView(v);
                      window.localStorage.setItem("jobradar.view", v);
                    }}
                    className={cn("rounded px-2 py-1", view === v ? "bg-muted text-foreground" : "text-muted-foreground")}
                    aria-label={v === "cards" ? "Card view" : "Table view"}
                  >
                    {v === "cards" ? <LayoutGrid className="h-4 w-4" /> : <List className="h-4 w-4" />}
                  </button>
                ))}
              </div>
              <Button variant="outline" size="sm" onClick={() => setSaveOpen(true)}>
                <BookmarkPlus /> Save search
              </Button>
            </div>

            {!results && (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-48" />)}
              </div>
            )}
            {results && results.items.length === 0 && !running && (
              <EmptyState
                icon={Search}
                title="No matching opportunities"
                description={
                  <>
                    {run.source_runs.filter((s) => s.kind !== "unavailable" && s.status !== "not_configured").length} sources were searched
                    {run.source_runs.some((s) => s.status === "failed") ? ", but some failed (see source details above)" : ""}. Try a broader role, remove filters, or add companies to your directory so their career boards are included.
                  </>
                }
              />
            )}
            {results && results.items.length === 0 && running && (
              <EmptyState icon={Radar} title="Searching…" description="Results will appear here as each source responds." />
            )}
            {results && results.items.length > 0 &&
              (view === "cards" ? (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {results.items.map((o) => (
                    <OpportunityCard key={o.id} opp={o} onChange={(p) => patchItem(o.id, p)} />
                  ))}
                </div>
              ) : (
                <OpportunityTable items={results.items} onChange={patchItem} />
              ))}
            {results && <Pagination page={page} pageSize={PAGE_SIZE} total={results.total} onPage={setPage} />}
          </div>
        </div>
      )}

      {!run && !starting && (
        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          {[
            { t: "Company career boards", d: "Greenhouse, Lever, Ashby, Workable and SmartRecruiters boards of every company in your directory — official public APIs, no keys." },
            { t: "Public job feeds", d: "Remotive, Remote OK, Himalayas, Jobicy and Arbeitnow. New companies found here are added to your directory." },
            { t: "Honest coverage", d: "Every search shows which sources answered, which failed and which (LinkedIn, Naukri, Internshala…) can't be searched automatically." },
          ].map((x) => (
            <div key={x.t} className="rounded-xl border bg-card p-4">
              <Sparkles className="mb-2 h-4 w-4 text-primary" />
              <p className="text-sm font-semibold">{x.t}</p>
              <p className="mt-1 text-sm text-muted-foreground">{x.d}</p>
            </div>
          ))}
        </div>
      )}

      {run && <SaveSearchDialog open={saveOpen} onOpenChange={setSaveOpen} run={run} filters={filters} />}
    </div>
  );
}

function SaveSearchDialog({ open, onOpenChange, run, filters }: { open: boolean; onOpenChange: (o: boolean) => void; run: SearchRun; filters: SearchFilters }) {
  const [name, setName] = useState(run.query);
  const [busy, setBusy] = useState(false);
  useEffect(() => setName(run.query), [run.query]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Save this search</DialogTitle>
          <DialogDescription>Saved searches can be re-run in one click and refreshed automatically by scheduled monitoring.</DialogDescription>
        </DialogHeader>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" aria-label="Saved search name" />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            disabled={!name.trim() || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await post("/saved-searches", { name: name.trim(), query: run.query, filters, sources: run.sources });
                toast.success("Search saved", { description: "Find it under Search History." });
                onOpenChange(false);
              } catch (e) {
                toast.error(e instanceof Error ? e.message : "Failed");
              } finally {
                setBusy(false);
              }
            }}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function DiscoverPage() {
  return (
    <Suspense fallback={null}>
      <DiscoverInner />
    </Suspense>
  );
}
