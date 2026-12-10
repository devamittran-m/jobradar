import { statusColor, statusLabel } from "@/lib/constants";

export function StatusBadge({ status }: { status: string }) {
  const color = statusColor(status);
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border bg-card px-2 py-0.5 text-xs font-medium" data-testid="status-badge">
      <span className="h-2 w-2 rounded-full" style={{ background: color }} />
      {statusLabel(status)}
    </span>
  );
}
