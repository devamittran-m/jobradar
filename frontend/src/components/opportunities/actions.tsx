"use client";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Bookmark, BookmarkCheck, ExternalLink, KanbanSquare, Check } from "lucide-react";
import { api, del, post, type Opportunity } from "@/lib/api";
import { appUrl } from "@/lib/base-path";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function SaveButton({ opp, onChange, size = "sm", withLabel = false }: { opp: Opportunity; onChange?: (o: Partial<Opportunity>) => void; size?: "sm" | "default" | "icon-sm"; withLabel?: boolean }) {
  const [busy, setBusy] = useState(false);
  async function toggle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setBusy(true);
    try {
      if (opp.is_saved) {
        await del(`/opportunities/${opp.id}/save`);
        onChange?.({ is_saved: false, is_shortlisted: false });
        toast("Removed from saved");
      } else {
        await post(`/opportunities/${opp.id}/save`, {});
        onChange?.({ is_saved: true });
        toast.success("Saved", { description: "A snapshot of the listing was stored." });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button
      variant={opp.is_saved ? "soft" : "outline"}
      size={withLabel ? size : "icon-sm"}
      onClick={toggle}
      disabled={busy}
      aria-label={opp.is_saved ? "Unsave" : "Save"}
      title={opp.is_saved ? "Saved — click to remove" : "Save opportunity"}
      data-testid="save-button"
    >
      {opp.is_saved ? <BookmarkCheck className="text-primary" /> : <Bookmark />}
      {withLabel && (opp.is_saved ? "Saved" : "Save")}
    </Button>
  );
}

export function TrackButton({ opp, onChange, size = "sm", label = "Add to tracker" }: { opp: Opportunity; onChange?: (o: Partial<Opportunity>) => void; size?: "sm" | "default"; label?: string }) {
  const [busy, setBusy] = useState(false);
  if (opp.application_id) {
    return (
      <Button variant="soft" size={size} asChild>
        <Link href={`/application/?id=${opp.application_id}`} onClick={(e) => e.stopPropagation()}>
          <Check /> Tracked
        </Link>
      </Button>
    );
  }
  async function track(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setBusy(true);
    try {
      const app = await post<{ id: number }>("/applications", { opportunity_id: opp.id, status: "saved" });
      onChange?.({ application_id: app.id, is_saved: true });
      toast.success("Added to My Applications", { action: { label: "Open", onClick: () => (window.location.href = appUrl(`/application/?id=${app.id}`)) } });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button variant="outline" size={size} onClick={track} disabled={busy} data-testid="track-button">
      <KanbanSquare /> {label}
    </Button>
  );
}

export function ApplyLink({ opp, size = "sm", className, compact = false }: { opp: Pick<Opportunity, "apply_url" | "listing_url">; size?: "sm" | "default" | "lg"; className?: string; compact?: boolean }) {
  if (opp.apply_url) {
    return (
      <Button size={size} asChild className={className}>
        <a href={opp.apply_url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
          Apply <ExternalLink />
        </a>
      </Button>
    );
  }
  if (opp.listing_url) {
    return (
      <Button size={size} variant="outline" asChild className={cn(className)} title="This source does not provide a direct application link — apply from the original listing.">
        <a href={opp.listing_url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
          {compact ? "Listing" : "View listing"} <ExternalLink />
        </a>
      </Button>
    );
  }
  return null;
}

export async function setShortlist(id: number, value: boolean) {
  return api(`/opportunities/${id}`, { method: "PATCH", body: JSON.stringify({ is_shortlisted: value }) });
}
