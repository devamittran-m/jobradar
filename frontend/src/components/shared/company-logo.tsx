"use client";
import { useState } from "react";
import { cn } from "@/lib/utils";

const PALETTE = ["#0f766e", "#4338ca", "#b45309", "#be123c", "#0369a1", "#7c3aed", "#15803d", "#c2410c", "#334155"];

export function CompanyLogo({ name, src, className }: { name: string; src?: string | null; className?: string }) {
  const [failed, setFailed] = useState(false);
  const initials = (name || "?")
    .replace(/[^A-Za-z0-9 ]/g, "")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("") || "?";
  const color = PALETTE[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTE.length];
  if (src && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        onError={() => setFailed(true)}
        className={cn("h-10 w-10 shrink-0 rounded-lg border bg-white object-contain p-0.5", className)}
        referrerPolicy="no-referrer"
        loading="lazy"
      />
    );
  }
  return (
    <div className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-sm font-semibold text-white", className)} style={{ background: color }} aria-hidden>
      {initials}
    </div>
  );
}
