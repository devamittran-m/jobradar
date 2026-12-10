"use client";
import Link from "next/link";
import { MapPin, Clock, Banknote, Sparkles, Globe2, AlertTriangle } from "lucide-react";
import type { Opportunity } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { CompanyLogo } from "@/components/shared/company-logo";
import { experienceLabel, sourceLabel, typeLabel } from "@/lib/constants";
import { formatDate, formatSalary, timeAgo, cn } from "@/lib/utils";
import { ApplyLink, SaveButton, TrackButton } from "./actions";

export function TypeBadge({ type }: { type: string }) {
  const variant = type === "internship" ? "violet" : type === "live_project" ? "warning" : type === "full_time" ? "secondary" : "info";
  return <Badge variant={variant as "violet"}>{typeLabel(type)}</Badge>;
}

export function OpportunityCard({ opp, onChange }: { opp: Opportunity; onChange?: (patch: Partial<Opportunity>) => void }) {
  const salary = formatSalary(opp);
  return (
    <div className="group relative flex flex-col gap-3 rounded-xl border bg-card p-4 transition-shadow hover:shadow-md" data-testid="opportunity-card">
      <div className="flex items-start gap-3">
        <CompanyLogo name={opp.company_name} src={opp.logo_url} />
        <div className="min-w-0 flex-1">
          <Link href={`/opportunity/?id=${opp.id}`} className="line-clamp-2 font-semibold leading-snug hover:text-primary after:absolute after:inset-0">
            {opp.title}
          </Link>
          <div className="mt-0.5 text-sm text-muted-foreground">
            {opp.company_id ? (
              <Link href={`/company/?id=${opp.company_id}`} className="relative z-10 hover:text-foreground hover:underline">
                {opp.company_name}
              </Link>
            ) : (
              opp.company_name
            )}
          </div>
        </div>
        <div className="relative z-10">
          <SaveButton opp={opp} onChange={onChange} />
        </div>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[0.8rem] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <MapPin className="h-3.5 w-3.5" />
          <span className="line-clamp-1 max-w-[16rem]">{opp.location || "Location not disclosed"}</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <Clock className="h-3.5 w-3.5" />
          {opp.posted_at ? `Posted ${timeAgo(opp.posted_at)}` : `Found ${timeAgo(opp.first_seen_at)}`}
        </span>
        <span className={cn("inline-flex items-center gap-1", !salary && "opacity-70")}>
          <Banknote className="h-3.5 w-3.5" />
          {salary || "Pay not disclosed"}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <TypeBadge type={opp.opportunity_type} />
        {opp.is_remote && (
          <Badge variant="success">
            <Globe2 /> Remote
          </Badge>
        )}
        {opp.workplace_type === "hybrid" && <Badge variant="outline">Hybrid</Badge>}
        {opp.experience_level !== "not_specified" && <Badge variant="outline">{experienceLabel(opp.experience_level)}</Badge>}
        {opp.is_new && (
          <Badge variant="warning">
            <Sparkles /> New
          </Badge>
        )}
        {opp.status !== "active" && (
          <Badge variant="destructive">
            <AlertTriangle /> {opp.status === "removed" ? "No longer listed" : "Expired"}
          </Badge>
        )}
        {opp.deadline && <Badge variant="destructive">Deadline {formatDate(opp.deadline)}</Badge>}
      </div>
      <div className="relative z-10 mt-auto flex flex-wrap items-center justify-between gap-2 border-t pt-3">
        <span className="whitespace-nowrap text-xs text-muted-foreground">
          via <span className="font-medium text-foreground/80">{sourceLabel(opp.source)}</span>
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          <TrackButton opp={opp} onChange={onChange} label="Track" />
          <ApplyLink opp={opp} compact />
        </div>
      </div>
    </div>
  );
}

export function OpportunityTable({ items, onChange }: { items: Opportunity[]; onChange?: (id: number, patch: Partial<Opportunity>) => void }) {
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full min-w-[820px] text-sm">
        <thead className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
          <tr>
            <th className="px-4 py-2.5 font-medium">Role</th>
            <th className="px-3 py-2.5 font-medium">Location</th>
            <th className="px-3 py-2.5 font-medium">Type</th>
            <th className="px-3 py-2.5 font-medium">Posted</th>
            <th className="px-3 py-2.5 font-medium">Pay</th>
            <th className="px-3 py-2.5 font-medium">Source</th>
            <th className="px-3 py-2.5 text-right font-medium">Actions</th>
          </tr>
        </thead>
        <tbody>
          {items.map((o) => (
            <tr key={o.id} className="border-b last:border-0 hover:bg-muted/30" data-testid="opportunity-row">
              <td className="max-w-[22rem] px-4 py-2.5">
                <Link href={`/opportunity/?id=${o.id}`} className="line-clamp-1 font-medium hover:text-primary">
                  {o.title}
                </Link>
                <div className="text-xs text-muted-foreground">
                  {o.company_id ? <Link href={`/company/?id=${o.company_id}`} className="hover:underline">{o.company_name}</Link> : o.company_name}
                  {o.is_new && <span className="ml-2 font-medium text-amber-600">New</span>}
                </div>
              </td>
              <td className="max-w-[12rem] px-3 py-2.5 text-muted-foreground"><span className="line-clamp-1">{o.location || "—"}</span></td>
              <td className="px-3 py-2.5"><TypeBadge type={o.opportunity_type} /></td>
              <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">{o.posted_at ? timeAgo(o.posted_at) : "—"}</td>
              <td className="max-w-[10rem] px-3 py-2.5 text-muted-foreground"><span className="line-clamp-1">{formatSalary(o) || "—"}</span></td>
              <td className="px-3 py-2.5 text-muted-foreground">{sourceLabel(o.source)}</td>
              <td className="px-3 py-2.5">
                <div className="flex justify-end gap-1.5">
                  <SaveButton opp={o} onChange={(p) => onChange?.(o.id, p)} />
                  <ApplyLink opp={o} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
