"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { LayoutGrid, List, Radar, Search } from "lucide-react";
import { api, type Opportunity, type Page, type SearchFilters } from "@/lib/api";
import { useDebounced } from "@/lib/hooks";
import { FiltersPanel } from "./filters";
import { OpportunityCard, OpportunityTable } from "./opportunity-card";
import { EmptyState, Skeleton } from "@/components/ui/misc";
import { Input, NativeSelect } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ErrorBox, PageHeader, Pagination } from "@/components/shared/page-header";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 24;

/** Browse every discovered opportunity in the database, optionally pre-filtered by type. */
export function OpportunityBrowser({ title, description, types, emptyHint }: { title: string; description: string; types?: string[]; emptyHint?: string }) {
  const [filters, setFilters] = useState<SearchFilters>({});
  const [text, setText] = useState("");
  const q = useDebounced(text);
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [view, setView] = useState<"cards" | "table">("cards");
  const [data, setData] = useState<Page<Opportunity> | null>(null);
  const [facets, setFacets] = useState<{ sources: { value: string; count: number }[]; industries: { value: string; count: number }[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<typeof facets>("/opportunities/facets").then(setFacets).catch(() => {});
    const v = window.localStorage.getItem("jobradar.view");
    if (v === "table" || v === "cards") setView(v);
  }, []);
  useEffect(() => setPage(1), [filters, q, sort]);
  useEffect(() => {
    let cancelled = false;
    setError(null);
    api<Page<Opportunity>>("/opportunities", {
      params: { ...filters, types: filters.types ?? types, q, sort, page, page_size: PAGE_SIZE } as Record<string, string | number | string[]>,
    })
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [filters, q, sort, page, types]);

  const patchItem = (id: number, p: Partial<Opportunity>) => setData((r) => (r ? { ...r, items: r.items.map((o) => (o.id === id ? { ...o, ...p } : o)) } : r));

  return (
    <div>
      <PageHeader
        title={title}
        description={description}
        actions={
          <Button asChild>
            <Link href="/discover">
              <Radar /> New search
            </Link>
          </Button>
        }
      />
      <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
        <FiltersPanel value={filters} onChange={setFilters} industries={facets?.industries} sources={facets?.sources} hideTypes={!!types && types.length === 1} />
        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Filter by title or company…" className="pl-9" />
            </div>
            <NativeSelect value={sort} onChange={(e) => setSort(e.target.value)} className="h-9 w-auto text-sm" aria-label="Sort">
              <option value="newest">Newest</option>
              <option value="company">Company A–Z</option>
              <option value="salary">Highest pay</option>
              <option value="deadline">Deadline soonest</option>
            </NativeSelect>
            <div className="flex rounded-md border bg-card p-0.5">
              {(["cards", "table"] as const).map((v) => (
                <button key={v} onClick={() => { setView(v); window.localStorage.setItem("jobradar.view", v); }} className={cn("rounded px-2 py-1.5", view === v ? "bg-muted" : "text-muted-foreground")} aria-label={v}>
                  {v === "cards" ? <LayoutGrid className="h-4 w-4" /> : <List className="h-4 w-4" />}
                </button>
              ))}
            </div>
          </div>
          {error && <ErrorBox message={error} />}
          {!data && !error && (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-48" />)}
            </div>
          )}
          {data && <p className="mb-3 text-sm text-muted-foreground">{data.total.toLocaleString()} active opportunit{data.total === 1 ? "y" : "ies"}</p>}
          {data && data.items.length === 0 && (
            <EmptyState
              icon={Radar}
              title="Nothing here yet"
              description={emptyHint ?? "Opportunities appear here after you run searches on the Discover page or refresh companies in your directory."}
              action={<Button asChild size="sm"><Link href="/discover">Discover opportunities</Link></Button>}
            />
          )}
          {data && data.items.length > 0 &&
            (view === "cards" ? (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {data.items.map((o) => <OpportunityCard key={o.id} opp={o} onChange={(p) => patchItem(o.id, p)} />)}
              </div>
            ) : (
              <OpportunityTable items={data.items} onChange={patchItem} />
            ))}
          {data && <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />}
        </div>
      </div>
    </div>
  );
}
