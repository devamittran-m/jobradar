"use client";
import { useState } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import type { SearchFilters } from "@/lib/api";
import { EXPERIENCE_LEVELS, OPPORTUNITY_TYPES, PAY_OPTIONS, POSTED_WITHIN, REGIONS, sourceLabel } from "@/lib/constants";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function Chips({ options, value, onChange }: { options: { value: string; label: string }[]; value: string[] | undefined; onChange: (v: string[] | undefined) => void }) {
  const set = new Set(value ?? []);
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = set.has(o.value);
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => {
              const next = new Set(set);
              if (on) next.delete(o.value);
              else next.add(o.value);
              onChange(next.size ? [...next] : undefined);
            }}
            className={cn(
              "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
              on ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:border-foreground/30 hover:text-foreground",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function countActive(f: SearchFilters) {
  return Object.entries(f).filter(([, v]) => v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0)).length;
}

export function FiltersPanel({
  value,
  onChange,
  industries = [],
  sources = [],
  hideTypes = false,
  className,
  inline = false,
}: {
  value: SearchFilters;
  onChange: (f: SearchFilters) => void;
  industries?: { value: string; count: number }[];
  sources?: { value: string; count?: number }[];
  hideTypes?: boolean;
  className?: string;
  inline?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const set = <K extends keyof SearchFilters>(k: K, v: SearchFilters[K] | undefined) => {
    const next = { ...value };
    if (v === undefined || v === "" || (Array.isArray(v) && v.length === 0)) delete next[k];
    else next[k] = v;
    onChange(next);
  };
  const active = countActive(value);

  const body = (
    <div className="flex flex-col gap-4">
      <Field label="Location">
        <Input placeholder="City or country, e.g. Bengaluru" value={value.location ?? ""} onChange={(e) => set("location", e.target.value || undefined)} />
      </Field>
      <Field label="Region">
        <NativeSelect value={value.region ?? ""} onChange={(e) => set("region", (e.target.value || undefined) as SearchFilters["region"])}>
          <option value="">Anywhere</option>
          {REGIONS.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </NativeSelect>
      </Field>
      {!hideTypes && (
        <Field label="Opportunity type">
          <Chips options={OPPORTUNITY_TYPES} value={value.types} onChange={(v) => set("types", v)} />
        </Field>
      )}
      <Field label="Experience level">
        <Chips options={EXPERIENCE_LEVELS} value={value.experience} onChange={(v) => set("experience", v)} />
      </Field>
      <Field label="Date posted">
        <NativeSelect value={value.posted_within_days ?? ""} onChange={(e) => set("posted_within_days", e.target.value ? Number(e.target.value) : undefined)}>
          <option value="">Any time</option>
          {POSTED_WITHIN.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Pay">
        <NativeSelect value={value.pay ?? ""} onChange={(e) => set("pay", (e.target.value || undefined) as SearchFilters["pay"])}>
          <option value="">Any</option>
          {PAY_OPTIONS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Company">
        <Input placeholder="Company name" value={value.company ?? ""} onChange={(e) => set("company", e.target.value || undefined)} />
      </Field>
      {industries.length > 0 && (
        <Field label="Industry">
          <NativeSelect value={value.industry ?? ""} onChange={(e) => set("industry", e.target.value || undefined)}>
            <option value="">All industries</option>
            {industries.map((i) => (
              <option key={i.value} value={i.value}>
                {i.value}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}
      <Field label="Application deadline before" hint="Only listings that publish a deadline">
        <Input type="date" value={value.deadline_before ?? ""} onChange={(e) => set("deadline_before", e.target.value || undefined)} />
      </Field>
      {sources.length > 0 && (
        <Field label="Source platform">
          <Chips options={sources.map((s) => ({ value: s.value, label: `${sourceLabel(s.value)}${s.count != null ? ` (${s.count})` : ""}` }))} value={value.sources} onChange={(v) => set("sources", v)} />
        </Field>
      )}
      {active > 0 && (
        <Button variant="ghost" size="sm" onClick={() => onChange({})} className="self-start">
          <X /> Clear all filters
        </Button>
      )}
    </div>
  );

  if (inline) return body;

  return (
    <>
      <div className="lg:hidden">
        <Button variant="outline" size="sm" onClick={() => setOpen((o) => !o)} className="w-full justify-between" data-testid="filters-toggle">
          <span className="flex items-center gap-2">
            <SlidersHorizontal /> Filters {active > 0 && <span className="rounded-full bg-primary px-1.5 text-[10px] text-white">{active}</span>}
          </span>
          <span className="text-xs text-muted-foreground">{open ? "Hide" : "Show"}</span>
        </Button>
        {open && <div className="mt-3 rounded-xl border bg-card p-4">{body}</div>}
      </div>
      <aside className={cn("hidden lg:block", className)}>
        <div className="sticky top-20 rounded-xl border bg-card p-4">
          <div className="mb-4 flex items-center gap-2 text-sm font-semibold">
            <SlidersHorizontal className="h-4 w-4" /> Filters
            {active > 0 && <span className="rounded-full bg-primary px-1.5 text-[10px] text-white">{active}</span>}
          </div>
          {body}
        </div>
      </aside>
    </>
  );
}
