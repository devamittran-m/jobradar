"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Bell, Menu, X, Search, LogOut } from "lucide-react";
import { Toaster } from "sonner";
import { cn, timeAgo } from "@/lib/utils";
import { api, getToken, setToken, type NotificationItem } from "@/lib/api";
import { NAV } from "./nav";
import { Logo } from "./logo";
import { LoginScreen } from "./login";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const raw = (usePathname() || "/").replace(/\/+$/, "") || "/";
  const pathname = raw === "/company" ? "/companies" : raw === "/application" ? "/applications" : raw;
  return (
    <nav className="flex flex-col gap-0.5 px-3">
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            className={cn(
              "group flex items-center gap-3 rounded-lg px-3 py-2 text-[0.85rem] font-medium transition-colors",
              active ? "bg-sidebar-active text-white" : "text-sidebar-muted hover:bg-white/5 hover:text-sidebar-foreground",
            )}
          >
            <Icon className={cn("h-4 w-4 shrink-0", active ? "text-teal-300" : "text-sidebar-muted group-hover:text-sidebar-foreground")} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

function Notifications() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const router = useRouter();
  const load = useCallback(() => {
    api<NotificationItem[]>("/notifications", { params: { limit: 15 } }).then(setItems).catch(() => {});
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);
  const unread = items.filter((n) => !n.is_read).length;
  return (
    <DropdownMenu onOpenChange={(o) => o && load()}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Notifications" className="relative">
          <Bell className="h-[18px] w-[18px]" />
          {unread > 0 && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-card" />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <div className="flex items-center justify-between px-2 py-1">
          <DropdownMenuLabel className="px-0">Notifications</DropdownMenuLabel>
          {unread > 0 && (
            <button className="text-xs text-primary hover:underline" onClick={() => api("/notifications/read-all", { method: "POST" }).then(load)}>
              Mark all read
            </button>
          )}
        </div>
        <DropdownMenuSeparator />
        {items.length === 0 && <p className="px-2 py-6 text-center text-sm text-muted-foreground">No notifications yet. Saved searches and tracked companies notify you about new openings.</p>}
        <div className="max-h-96 overflow-y-auto">
          {items.map((n) => (
            <DropdownMenuItem
              key={n.id}
              className="flex-col items-start gap-0.5"
              onSelect={() => {
                api(`/notifications/${n.id}/read`, { method: "POST" }).then(load);
                if (n.link) router.push(n.link);
              }}
            >
              <span className={cn("text-sm", !n.is_read && "font-semibold")}>{n.title}</span>
              {n.body && <span className="line-clamp-2 text-xs text-muted-foreground">{n.body}</span>}
              <span className="text-[11px] text-muted-foreground">{timeAgo(n.created_at)}</span>
            </DropdownMenuItem>
          ))}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [authState, setAuthState] = useState<"checking" | "ok" | "login">("checking");
  const [authRequired, setAuthRequired] = useState(false);
  const router = useRouter();
  const pathname = usePathname();

  const checkAuth = useCallback(async () => {
    try {
      const r = await api<{ auth_required: boolean; valid: boolean }>("/auth/check");
      setAuthRequired(r.auth_required);
      setAuthState(r.valid ? "ok" : "login");
    } catch {
      setAuthState("ok"); // backend unreachable: pages show their own errors
    }
  }, []);

  useEffect(() => {
    checkAuth();
    const onUnauthorized = () => setAuthState("login");
    window.addEventListener("jobradar:unauthorized", onUnauthorized);
    return () => window.removeEventListener("jobradar:unauthorized", onUnauthorized);
  }, [checkAuth]);

  useEffect(() => setOpen(false), [pathname]);

  if (authState === "login") {
    return (
      <>
        <LoginScreen onSuccess={() => setAuthState("ok")} />
        <Toaster richColors position="top-center" />
      </>
    );
  }

  return (
    <div className="min-h-screen lg:pl-64">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col bg-sidebar lg:flex">
        <Link href="/" className="flex items-center gap-2.5 px-6 pb-6 pt-6">
          <Logo />
          <div>
            <div className="text-[0.95rem] font-semibold tracking-tight text-white">Job Radar</div>
            <div className="text-[11px] text-sidebar-muted">Opportunity discovery</div>
          </div>
        </Link>
        <div className="flex-1 overflow-y-auto scrollbar-thin pb-4">
          <NavLinks />
        </div>
        {authRequired && getToken() && (
          <button
            onClick={() => {
              setToken(null);
              setAuthState("login");
            }}
            className="mx-3 mb-4 flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-sidebar-muted hover:bg-white/5 hover:text-white"
          >
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        )}
      </aside>

      {/* Mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 flex-col bg-sidebar shadow-xl">
            <div className="flex items-center justify-between px-5 py-5">
              <div className="flex items-center gap-2.5">
                <Logo />
                <span className="font-semibold text-white">Job Radar</span>
              </div>
              <button onClick={() => setOpen(false)} className="text-sidebar-muted" aria-label="Close menu">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto pb-6">
              <NavLinks onNavigate={() => setOpen(false)} />
            </div>
          </aside>
        </div>
      )}

      {/* Top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-card/85 px-3 backdrop-blur sm:px-6">
        <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
          <Menu className="h-5 w-5" />
        </Button>
        <Link href="/" className="flex items-center gap-2 lg:hidden">
          <Logo className="h-7 w-7" />
          <span className="font-semibold">Job Radar</span>
        </Link>
        <form
          className="ml-auto hidden max-w-md flex-1 md:flex"
          onSubmit={(e) => {
            e.preventDefault();
            const q = new FormData(e.currentTarget).get("q")?.toString().trim();
            if (q) router.push(`/discover?q=${encodeURIComponent(q)}`);
          }}
        >
          <div className="relative w-full">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              name="q"
              placeholder="Quick search: e.g. Product Analyst"
              className="h-9 w-full rounded-lg border bg-muted/60 pl-9 pr-3 text-sm outline-none focus:border-primary focus:bg-card"
            />
          </div>
        </form>
        <div className="ml-auto flex items-center gap-1 md:ml-2">
          <Button variant="ghost" size="icon" className="md:hidden" asChild aria-label="Search">
            <Link href="/discover">
              <Search className="h-[18px] w-[18px]" />
            </Link>
          </Button>
          <Notifications />
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1400px] px-3 py-5 sm:px-6 sm:py-7">{authState === "checking" ? null : children}</main>
      <Toaster richColors position="top-right" closeButton />
    </div>
  );
}
