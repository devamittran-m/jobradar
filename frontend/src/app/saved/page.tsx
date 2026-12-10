"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Bookmark, LayoutGrid, List } from "lucide-react";
import { api, type Opportunity, type Page } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { EmptyState, Skeleton } from "@/components/ui/misc";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ErrorBox, PageHeader } from "@/components/shared/page-header";
import { OpportunityCard, OpportunityTable } from "@/components/opportunities/opportunity-card";
import { cn } from "@/lib/utils";

export default function SavedPage() {
  const [filter, setFilter] = useState("all");
  const [data, setData] = useState<Page<Opportunity> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<"cards" | "table">("cards");
  const load = useCallback(() => {
    api<Page<Opportunity>>("/saved", { params: { shortlisted: filter === "shortlisted" ? true : undefined, page_size: 100 } })
      .then((d) => { setData(d); setError(null); })
      .catch((e) => setError(e.message));
  }, [filter]);
  useEffect(load, [load]);
  const patchItem = (id: number, p: Partial<Opportunity>) => {
    if (p.is_saved === false) setData((d) => (d ? { ...d, items: d.items.filter((o) => o.id !== id), total: d.total - 1 } : d));
    else setData((d) => (d ? { ...d, items: d.items.map((o) => (o.id === id ? { ...o, ...p } : o)) } : d));
  };
  return (
    <div>
      <PageHeader title="Saved Opportunities" description="Everything you've saved. A snapshot of each listing is stored, so details remain even if the original disappears." />
      <div className="mb-4 flex items-center justify-between gap-2">
        <Tabs value={filter} onValueChange={setFilter}>
          <TabsList>
            <TabsTrigger value="all">All saved</TabsTrigger>
            <TabsTrigger value="shortlisted">Shortlisted</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="flex rounded-md border bg-card p-0.5">
          {(["cards", "table"] as const).map((v) => (
            <button key={v} onClick={() => setView(v)} className={cn("rounded px-2 py-1.5", view === v ? "bg-muted" : "text-muted-foreground")} aria-label={v}>
              {v === "cards" ? <LayoutGrid className="h-4 w-4" /> : <List className="h-4 w-4" />}
            </button>
          ))}
        </div>
      </div>
      {error && <ErrorBox message={error} onRetry={load} />}
      {!data && !error && <Skeleton className="h-60" />}
      {data && data.items.length === 0 && (
        <EmptyState icon={Bookmark} title={filter === "shortlisted" ? "Nothing shortlisted yet" : "No saved opportunities yet"} description="Use the bookmark button on any opportunity to save it here." action={<Button asChild size="sm"><Link href="/discover">Discover opportunities</Link></Button>} />
      )}
      {data && data.items.length > 0 &&
        (view === "cards" ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{data.items.map((o) => <OpportunityCard key={o.id} opp={o} onChange={(p) => patchItem(o.id, p)} />)}</div>
        ) : (
          <OpportunityTable items={data.items} onChange={patchItem} />
        ))}
    </div>
  );
}
