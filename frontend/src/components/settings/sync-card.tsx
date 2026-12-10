"use client";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, CloudOff, Download, ExternalLink, FolderGit2, Loader2, RefreshCw, Upload, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { timeAgo } from "@/lib/utils";
import type { SyncStatus } from "@/lib/local/sync";

type LocalModule = typeof import("@/lib/local");

/** Settings → sync your data between devices through a private GitHub repository. */
export function SyncCard() {
  const mod = useRef<LocalModule | null>(null);
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [owner, setOwner] = useState("");
  const [repo, setRepo] = useState("jobradar-data");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let off: (() => void) | undefined;
    import("@/lib/local").then(async (m) => {
      mod.current = m;
      await m.initLocal();
      setStatus(m.getSyncStatus());
      const unsub = m.onSyncStatus(setStatus);
      off = () => { unsub(); };
    });
    if (typeof window !== "undefined" && window.location.hostname.endsWith(".github.io")) setOwner(window.location.hostname.split(".")[0]);
    return () => off?.();
  }, []);

  const connect = async () => {
    if (!mod.current) return;
    setBusy(true);
    try {
      await mod.current.connectSync({ owner, repo, token });
      setToken("");
      toast.success("Sync connected — your data is now saved to your private repository");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="lg:col-span-2" data-testid="sync-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><FolderGit2 className="h-5 w-5" /> Sync between your devices</CardTitle>
        <CardDescription>
          Your data is stored in this browser. Connect a <strong>private</strong> GitHub repository to back it up and use the same data on your laptop and phone.
          Nothing is sent anywhere else.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {!status ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : status.configured ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {status.state === "error" ? <Badge variant="destructive"><XCircle /> Sync error</Badge> : status.state === "syncing" ? <Badge variant="secondary"><Loader2 className="animate-spin" /> Syncing…</Badge> : <Badge variant="success"><CheckCircle2 /> Connected</Badge>}
              <span className="text-muted-foreground">to <a className="text-primary hover:underline" href={`https://github.com/${status.repo}`} target="_blank" rel="noopener noreferrer">{status.repo}</a></span>
              {status.last_sync_at && <span className="text-muted-foreground">· last synced {timeAgo(status.last_sync_at)}</span>}
            </div>
            {status.error && <p className="rounded-md bg-destructive/10 p-2 text-destructive">{status.error}</p>}
            <p className="text-muted-foreground">Changes sync automatically a few seconds after you make them, when you return to the app, and every few minutes.</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={status.state === "syncing"} onClick={() => mod.current?.syncNow().then(() => toast.success("Synced")).catch((e) => toast.error(e.message))}><RefreshCw /> Sync now</Button>
              <Button variant="ghost" onClick={() => { mod.current?.disconnectSync(); toast.success("Sync disconnected on this device (your repository is untouched)"); }}><CloudOff /> Disconnect this device</Button>
            </div>
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            <ol className="list-decimal space-y-2 pl-5 text-muted-foreground">
              <li>
                <a className="text-primary hover:underline" href="https://github.com/new?name=jobradar-data&visibility=private" target="_blank" rel="noopener noreferrer">Create a new repository <ExternalLink className="inline h-3 w-3" /></a>{" "}
                named <code>jobradar-data</code>, set to <strong>Private</strong>.
              </li>
              <li>
                <a className="text-primary hover:underline" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">Create a fine-grained token <ExternalLink className="inline h-3 w-3" /></a>:
                Repository access → <em>Only select repositories</em> → <code>jobradar-data</code>; Permissions → <em>Contents: Read and write</em>. Pick an expiry (e.g. 1 year).
              </li>
              <li>Paste it here once on each device. It stays in this browser only and is only ever sent to api.github.com.</li>
            </ol>
            <div className="grid gap-3">
              <Field label="GitHub username"><Input value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="your-username" autoComplete="off" /></Field>
              <Field label="Private repository"><Input value={repo} onChange={(e) => setRepo(e.target.value)} autoComplete="off" /></Field>
              <Field label="Fine-grained token"><Input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="github_pat_…" autoComplete="off" /></Field>
              <div className="flex justify-end"><Button onClick={connect} disabled={busy || !owner || !repo || !token}>{busy ? <Loader2 className="animate-spin" /> : <FolderGit2 />} Connect</Button></div>
            </div>
          </div>
        )}
        <BackupRow mod={mod} />
      </CardContent>
    </Card>
  );
}

function BackupRow({ mod }: { mod: React.MutableRefObject<LocalModule | null> }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
      <p className="text-muted-foreground">Backup file: everything on this device, including resumes.</p>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={async () => {
          const blob = await mod.current!.exportBackup();
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = `jobradar-backup-${new Date().toISOString().slice(0, 10)}.json`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
        }}><Download /> Export</Button>
        <Button variant="outline" size="sm" onClick={() => input.current?.click()}><Upload /> Import</Button>
        <input ref={input} type="file" accept="application/json,.json" className="hidden" onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          try {
            const n = await mod.current!.importBackup(await f.text());
            toast.success(`Backup imported${n ? ` (${n} file${n === 1 ? "" : "s"})` : ""}`);
            setTimeout(() => window.location.reload(), 800);
          } catch (err) {
            toast.error((err as Error).message);
          }
        }} />
      </div>
    </div>
  );
}
