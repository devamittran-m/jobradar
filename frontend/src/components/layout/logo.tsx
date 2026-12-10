export function Logo({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <rect width="64" height="64" rx="14" fill="#0f766e" />
      <circle cx="32" cy="32" r="20" fill="none" stroke="#99f6e4" strokeWidth="3" opacity=".45" />
      <circle cx="32" cy="32" r="11" fill="none" stroke="#99f6e4" strokeWidth="3" opacity=".75" />
      <path d="M32 32 L48 18" stroke="#ccfbf1" strokeWidth="4" strokeLinecap="round" />
      <circle cx="32" cy="32" r="4" fill="#ccfbf1" />
      <circle cx="43" cy="40" r="3" fill="#fbbf24" />
    </svg>
  );
}
