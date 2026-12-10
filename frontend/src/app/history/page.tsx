"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { History, Play, Trash2, Pencil, RotateCw, ExternalLink, BookmarkCheck, Bell, BellOff } from "lucide-react";
import { api, del, patch, post, type Page, type SavedSearch, type SearchFilters, type SearchRun } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input } from "@/components/ui/input";
import { EmptyState, Skeleton, Switch } from "@/components/ui/misc";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ErrorBox, PageHeader, Pagination } from "@/components/shared/page-header";
import { FiltersPanel, countActive } from "@/components/opportunities/filters";
import { formatDateTime, timeAgo } from "@/lib/utils";

const STATUS_VARIANT: Record<string, "success" | "warning" | "destructive" | "secondary"> = {
  completed: "success", partial: "warning", failed: "destructive", running: "secondary", pending: "secondary", interrupted: "warning",
};

export default function HistoryPage() {
  const router = useRouter();
  const [saved, setSaved] = useState<SavedSearch[] | null>(null);
  const [history, setHistory] = useState<Page<SearchRun> | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<SavedSearch | null>(null);

  const load = useCallback(() => {
    api<SavedSearch[]>("/saved-searches").then(setSaved).catch((e) => setError(e.message));
    api<Page<SearchRun>>("/search-history", { params: { page, page_size: 20 } }).then(setHistory).catch((e) => setError(e.message));
  }, [page]);
  useEffect(load, [load]);

  async function runSaved(s: SavedSearch) {
    const r = await post<SearchRun>(`/saved-searches/${s.id}/run`);
    router.push(`/discover?search=${r.id}`);
  }

  return (
    <div>
      <PageHeader title="Search History" description="Saved searches and every search you've run. Saved searches with auto-refresh are re-run by scheduled monitoring." />
      {error && <ErrorBox message={error} onRetry={load} />}

      <section className="mb-8">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground"><BookmarkCheck className="h-4 w-4" /> Saved searches</h2>
        {!saved && <Skeleton className="h-24" />}
        {saved && saved.length === 0 && <EmptyState title="No saved searches" description="Run a search on Discover and click “Save search”." />}
        {saved && saved.length > 0 && (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {saved.map((s) => (
              <div key={s.id} className="flex flex-col gap-2 rounded-xl border bg-card p-4" data-testid="saved-search">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{s.name}</p>
                    <p className="truncate text-sm text-muted-foreground">“{s.query}”{countActive(s.filters) ? ` · ${countActive(s.filters)} filter${countActive(s.filters) === 1 ? "" : "s"}` : ""}</p>
                  </div>
                  {s.auto_refresh ? <Badge variant="info"><RotateCw /> Auto</Badge> : <Badge variant="outline">Manual</Badge>}
                </div>
                <p className="text-xs text-muted-foreground">
                  {s.last_run_at ? `Last run ${timeAgo(s.last_run_at)} · ${s.last_result_count ?? 0} results` : "Never run"}
                </p>
                <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
                  <Button size="sm" onClick={() => runSaved(s)}><Play /> Refresh</Button>
                  {s.last_search_id && <Button size="sm" variant="outline" asChild><Link href={`/discover?search=${s.last_search_id}`}>Last results</Link></Button>}
                  <Button size="icon-sm" variant="ghost" onClick={() => setEditing(s)} aria-label="Edit"><Pencil /></Button>
                  <Button size="icon-sm" variant="ghost" aria-label={s.notify ? "Mute notifications" : "Enable notifications"} onClick={async () => { await patch(`/saved-searches/${s.id}`, { notify: !s.notify }); load(); }}>
                    {s.notify ? <Bell /> : <BellOff />}
                  </Button>
                  <Button size="icon-sm" variant="ghost" className="text-destructive" aria-label="Delete" onClick={async () => { if (confirm(`Delete saved search “${s.name}”?`)) { await del(`/saved-searches/${s.id}`); load(); } }}><Trash2 /></Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground"><History className="h-4 w-4" /> Recent searches</h2>
          {history && history.total > 0 && (
            <Button variant="ghost" size="sm" className="text-destructive" onClick={async () => { if (confirm("Clear all search history? Discovered opportunities are kept.")) { await del("/search-history"); load(); } }}>
              Clear history
            </Button>
          )}
        </div>
        {!history && <Skeleton className="h-40" />}
        {history && history.items.length === 0 && <EmptyState icon={History} title="No searches yet" action={<Button asChild size="sm"><Link href="/discover">Run your first search</Link></Button>} />}
        {history && history.items.length > 0 && (
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Query</th>
                  <th className="px-3 py-2.5 font-medium">When</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">Results</th>
                  <th className="px-3 py-2.5 font-medium">Sources</th>
                  <th className="px-3 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {history.items.map((r) => {
                  const searched = r.source_runs.filter((s) => s.kind !== "unavailable" && s.status !== "not_configured");
                  const failed = searched.filter((s) => s.status === "failed").length;
                  return (
                    <tr key={r.id} className="border-b last:border-0 hover:bg-muted/30" data-testid="history-row">
                      <td className="px-4 py-2.5">
                        <Link href={`/discover?search=${r.id}`} className="font-medium hover:text-primary">{r.query}</Link>
                        <p className="line-clamp-1 max-w-sm text-xs text-muted-foreground">{r.expanded_keywords.slice(1, 5).join(", ")}{countActive(r.filters) ? ` · filters: ${Object.keys(r.filters).join(", ")}` : ""}</p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">{formatDateTime(r.started_at)}{r.trigger === "scheduled" && <Badge variant="outline" className="ml-1.5">scheduled</Badge>}</td>
                      <td className="px-3 py-2.5"><Badge variant={STATUS_VARIANT[r.status] ?? "secondary"} className="capitalize">{r.status}</Badge></td>
                      <td className="px-3 py-2.5 tabular-nums">{r.unique_results} <span className="text-xs text-muted-foreground">({r.new_results} new, {r.duplicates_removed} dupes)</span></td>
                      <td className="px-3 py-2.5 text-muted-foreground">{searched.length}{failed ? <span className="text-amber-600"> · {failed} failed</span> : ""}</td>
                      <td className="px-3 py-2.5">
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="ghost" asChild><Link href={`/discover?search=${r.id}`}><ExternalLink /> Open</Link></Button>
                          <Button size="sm" variant="ghost" onClick={async () => { const n = await post<SearchRun>(`/search-history/${r.id}/repeat`); router.push(`/discover?search=${n.id}`); }}><RotateCw /> Repeat</Button>
                          <Button size="icon-sm" variant="ghost" className="text-destructive" aria-label="Delete" onClick={async () => { await del(`/search-history/${r.id}`); load(); }}><Trash2 /></Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {history && <Pagination page={page} pageSize={20} total={history.total} onPage={setPage} />}
      </section>
      {editing && <EditSavedDialog search={editing} onClose={() => setEditing(null)} onSaved={load} />}
    </div>
  );
}

function EditSavedDialog({ search, onClose, onSaved }: { search: SavedSearch; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(search.name);
  const [query, setQuery] = useState(search.query);
  const [filters, setFilters] = useState<SearchFilters>(search.filters ?? {});
  const [auto, setAuto] = useState(search.auto_refresh);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Edit saved search</DialogTitle></DialogHeader>
        <div className="grid gap-3">
          <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Search query"><Input value={query} onChange={(e) => setQuery(e.target.value)} /></Field>
          <label className="flex items-center justify-between rounded-lg border p-3 text-sm">
            <span>Refresh automatically (scheduled monitoring)</span>
            <Switch checked={auto} onCheckedChange={setAuto} />
          </label>
          <div className="rounded-lg border p-3">
            <p className="mb-2 text-xs font-medium text-muted-foreground">Filters</p>
            <FiltersPanel value={filters} onChange={setFilters} inline />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            onClick={async () => {
              try {
                await patch(`/saved-searches/${search.id}`, { name, query, filters, auto_refresh: auto });
                toast.success("Saved search updated");
                onSaved();
                onClose();
              } catch (e) {
                toast.error(e instanceof Error ? e.message : "Failed");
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
