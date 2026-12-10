"use client";
import { useState } from "react";
import { CheckCircle2, XCircle, MinusCircle, Loader2, Ban, KeyRound, ChevronDown, AlertTriangle, Circle } from "lucide-react";
import type { SearchRun, SourceRun } from "@/lib/api";
import { cn } from "@/lib/utils";

const STATUS: Record<string, { icon: React.ComponentType<{ className?: string }>; label: string; cls: string }> = {
  pending: { icon: Circle, label: "Waiting", cls: "text-muted-foreground" },
  running: { icon: Loader2, label: "Searching…", cls: "text-primary animate-spin" },
  success: { icon: CheckCircle2, label: "Results", cls: "text-emerald-600" },
  no_results: { icon: MinusCircle, label: "No matches", cls: "text-muted-foreground" },
  partial: { icon: AlertTriangle, label: "Partly failed", cls: "text-amber-600" },
  failed: { icon: XCircle, label: "Failed", cls: "text-destructive" },
  not_configured: { icon: KeyRound, label: "Not configured", cls: "text-muted-foreground" },
  unavailable: { icon: Ban, label: "No permitted access", cls: "text-muted-foreground/70" },
};

function Row({ s }: { s: SourceRun }) {
  const st = STATUS[s.status] ?? STATUS.pending;
  const Icon = st.icon;
  return (
    <div className="flex items-start gap-2.5 py-1.5" data-testid={`source-${s.source}`}>
      <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", st.cls)} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium">{s.name || s.source}</span>
          <span className="shrink-0 text-xs text-muted-foreground">
            {s.status === "success" || s.status === "partial" ? `${s.result_count} result${s.result_count === 1 ? "" : "s"}` : st.label}
          </span>
        </div>
        {(s.boards_checked > 1 || s.message) && (
          <p className="text-xs text-muted-foreground">
            {s.boards_checked > 1 && `${s.boards_checked} company boards checked${s.boards_failed ? `, ${s.boards_failed} failed` : ""}. `}
            {s.message}
          </p>
        )}
      </div>
    </div>
  );
}

export function SearchStatusPanel({ run }: { run: SearchRun }) {
  const [showAll, setShowAll] = useState(false);
  const searchable = run.source_runs.filter((s) => s.kind !== "unavailable");
  const unavailable = run.source_runs.filter((s) => s.kind === "unavailable");
  const done = searchable.filter((s) => !["pending", "running"].includes(s.status)).length;
  const running = run.status === "running" || run.status === "pending";
  const returned = searchable.filter((s) => s.result_count > 0);
  const failed = searchable.filter((s) => s.status === "failed" || s.status === "partial");
  const notConfigured = searchable.filter((s) => s.status === "not_configured");
  const searched = searchable.filter((s) => s.status !== "not_configured");

  const statusText = {
    pending: "Starting…",
    running: `Searching ${done}/${searched.length} sources…`,
    completed: "Search complete",
    partial: "Completed with some source failures",
    failed: "Search failed",
    interrupted: "Interrupted (server restarted) — run it again",
  }[run.status] ?? run.status;

  return (
    <div className="rounded-xl border bg-card" data-testid="search-status">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 p-4">
        <div className="flex items-center gap-2">
          {running ? <Loader2 className="h-4 w-4 animate-spin text-primary" /> : run.status === "completed" ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <AlertTriangle className="h-4 w-4 text-amber-600" />}
          <span className="text-sm font-semibold" data-testid="search-status-text">{statusText}</span>
        </div>
        <Stat label="Unique results" value={run.unique_results} />
        <Stat label="Duplicates removed" value={run.duplicates_removed} />
        <Stat label="Sources searched" value={searched.length} />
        <Stat label="Returned results" value={returned.length} />
        <Stat label="Failed" value={failed.length} warn={failed.length > 0} />
        {run.companies_discovered > 0 && <Stat label="New companies" value={run.companies_discovered} />}
        <button onClick={() => setShowAll((s) => !s)} className="ml-auto flex items-center gap-1 text-xs font-medium text-primary" data-testid="toggle-sources">
          {showAll ? "Hide" : "Show"} source details <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", showAll && "rotate-180")} />
        </button>
      </div>
      {running && (
        <div className="h-1 w-full overflow-hidden bg-muted">
          <div className="h-full bg-primary transition-all duration-500" style={{ width: `${Math.max(5, (done / Math.max(1, searched.length)) * 100)}%` }} />
        </div>
      )}
      {(showAll || failed.length > 0) && (
        <div className="grid gap-x-8 border-t px-4 py-3 md:grid-cols-2">
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Searched sources</p>
            {(showAll ? searchable : failed).map((s) => (
              <Row key={s.source} s={s} />
            ))}
          </div>
          {showAll && (
            <div>
              <p className="mb-1 mt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground md:mt-0">Not searched automatically</p>
              {notConfigured.map((s) => (
                <Row key={s.source} s={s} />
              ))}
              {unavailable.map((s) => (
                <Row key={s.source} s={s} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <span className={cn("text-base font-semibold tabular-nums", warn && "text-amber-600")}>{value.toLocaleString()}</span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </div>
  );
}
