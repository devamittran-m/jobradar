"use client";
import { useState } from "react";
import { KeyRound } from "lucide-react";
import { api, setToken } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Logo } from "./logo";

export function LoginScreen({ onSuccess }: { onSuccess: () => void }) {
  const [token, setTok] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setToken(token.trim());
    try {
      const r = await api<{ valid: boolean }>("/auth/check");
      if (r.valid) onSuccess();
      else {
        setToken(null);
        setError("That access token is not correct.");
      }
    } catch (err) {
      setToken(null);
      setError(err instanceof Error ? err.message : "Could not verify the token.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-sidebar p-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl bg-card p-7 shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <Logo className="h-10 w-10" />
          <div>
            <h1 className="text-lg font-semibold">Job Radar</h1>
            <p className="text-sm text-muted-foreground">Enter your access token to continue</p>
          </div>
        </div>
        <div className="relative">
          <KeyRound className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="password" autoFocus value={token} onChange={(e) => setTok(e.target.value)} placeholder="Access token" className="h-10 pl-9" />
        </div>
        {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
        <Button type="submit" className="mt-4 w-full" disabled={!token || busy}>
          {busy ? "Checking…" : "Unlock"}
        </Button>
        <p className="mt-4 text-xs text-muted-foreground">This is the APP_ACCESS_TOKEN value configured on your backend. It is stored only in this browser.</p>
      </form>
    </div>
  );
}
