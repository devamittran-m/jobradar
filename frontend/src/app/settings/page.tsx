"use client";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, XCircle, KeyRound, Ban, Database, HardDrive, Mail, Search, ShieldCheck, Clock, ExternalLink } from "lucide-react";
import { api, put, API_URL, LOCAL_MODE, type SourceInfo } from "@/lib/api";
import { SyncCard } from "@/components/settings/sync-card";
import { SaveFromAnywhereHelp } from "@/components/opportunities/external-search";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { Skeleton, Switch } from "@/components/ui/misc";
import { ErrorBox, PageHeader } from "@/components/shared/page-header";
import { REGIONS } from "@/lib/constants";

interface SettingsResponse {
  preferences: { default_region: string | null; default_location: string | null; notify_new_opportunities: boolean; email_notifications: boolean; display_name: string | null };
  integrations: {
    database: string; file_storage: string; email_notifications: boolean; web_search: { brave: boolean; tavily: boolean };
    access_token_enabled: boolean; scheduled_monitoring_secret: boolean; max_upload_mb: number; last_monitoring_at?: string | null;
  };
  sources: SourceInfo[];
}

function Status({ ok, label }: { ok: boolean; label?: string }) {
  return ok ? <Badge variant="success"><CheckCircle2 /> {label ?? "Configured"}</Badge> : <Badge variant="outline"><XCircle /> {label ?? "Not configured"}</Badge>;
}

export default function SettingsPage() {
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<SettingsResponse["preferences"] | null>(null);
  useEffect(() => {
    api<SettingsResponse>("/settings").then((d) => { setData(d); setPrefs(d.preferences); }).catch((e) => setError(e.message));
  }, []);
  if (error) return <ErrorBox message={error} />;
  if (!data || !prefs) return <Skeleton className="h-96" />;
  const i = data.integrations;
  const groups = [
    { kind: "ats", title: "Company career boards (official public APIs)", icon: CheckCircle2 },
    { kind: "aggregator", title: "Public job feeds", icon: CheckCircle2 },
    { kind: "web_search", title: "Optional web search (discovers more company boards)", icon: KeyRound },
    { kind: "unavailable", title: "Investigated but not searchable automatically", icon: Ban },
  ];

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Settings" description="Preferences, integrations and the honest status of every opportunity source." />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Preferences</CardTitle><CardDescription>{LOCAL_MODE ? "Stored in this browser (and your sync repository, if connected)." : "Stored in your Job Radar database."}</CardDescription></CardHeader>
          <CardContent className="grid gap-3">
            <Field label="Your name (shown on the overview)"><Input value={prefs.display_name ?? ""} onChange={(e) => setPrefs({ ...prefs, display_name: e.target.value })} /></Field>
            <Field label="Default region">
              <NativeSelect value={prefs.default_region ?? ""} onChange={(e) => setPrefs({ ...prefs, default_region: e.target.value || null })}>
                <option value="">Anywhere</option>
                {REGIONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Default location"><Input value={prefs.default_location ?? ""} onChange={(e) => setPrefs({ ...prefs, default_location: e.target.value })} placeholder="e.g. Bengaluru" /></Field>
            <label className="flex items-center justify-between rounded-lg border p-3 text-sm">
              <span>In-app notifications for new opportunities</span>
              <Switch checked={prefs.notify_new_opportunities} onCheckedChange={(c) => setPrefs({ ...prefs, notify_new_opportunities: c })} />
            </label>
            <div className="flex justify-end">
              <Button onClick={async () => { await put("/settings", prefs); toast.success("Preferences saved"); }}>Save preferences</Button>
            </div>
          </CardContent>
        </Card>

        {LOCAL_MODE ? (
          <Card>
            <CardHeader><CardTitle>How this copy of Job Radar runs</CardTitle><CardDescription>No server: searches run from this browser, straight to the job boards.</CardDescription></CardHeader>
            <CardContent className="space-y-3 text-sm">
              <Row icon={Database} label="Data" value={<Badge variant="secondary">{i.database}</Badge>} />
              <Row icon={HardDrive} label="Resume storage" value={<Badge variant="secondary">{i.file_storage}</Badge>} />
              <Row icon={Clock} label="Daily refresh" value={<Badge variant="secondary">{i.last_monitoring_at ? `Last run ${new Date(i.last_monitoring_at).toLocaleString()}` : "Runs when you open the app"}</Badge>} />
              <p className="pt-1 text-xs text-muted-foreground">
                Saved searches marked “auto-refresh” and tracked companies are refreshed once a day when you open Job Radar. For refreshes and e-mail alerts while the app is closed, set up the
                optional GitHub Actions monitor described in the README (needs sync connected).
              </p>
            </CardContent>
          </Card>
        ) : (
        <Card>
            <CardHeader><CardTitle>Integrations</CardTitle><CardDescription>Configured with environment variables on the backend — secrets are never shown here.</CardDescription></CardHeader>
            <CardContent className="space-y-3 text-sm">
              <Row icon={Database} label="Database" value={<Badge variant="secondary">{i.database}</Badge>} />
              <Row icon={HardDrive} label="Resume storage" value={<Badge variant="secondary">{i.file_storage}</Badge>} />
              <Row icon={ShieldCheck} label="Access token (APP_ACCESS_TOKEN)" value={<Status ok={i.access_token_enabled} label={i.access_token_enabled ? "Enabled" : "Off (OK locally)"} />} />
              <Row icon={Clock} label="Scheduled monitoring (CRON_SECRET)" value={<Status ok={i.scheduled_monitoring_secret} />} />
              <Row icon={Mail} label="E-mail notifications (SMTP, optional)" value={<Status ok={i.email_notifications} />} />
              <Row icon={Search} label="Brave Search API (optional)" value={<Status ok={i.web_search.brave} />} />
              <Row icon={Search} label="Tavily API (optional)" value={<Status ok={i.web_search.tavily} />} />
              <p className="pt-2 text-xs text-muted-foreground">Backend: <a className="text-primary hover:underline" href={`${API_URL}/docs`} target="_blank" rel="noopener noreferrer">{API_URL}/docs <ExternalLink className="inline h-3 w-3" /></a></p>
            </CardContent>
          </Card>
        )}
      </div>

      {LOCAL_MODE && <div className="mt-5 grid gap-5 lg:grid-cols-2"><SyncCard /></div>}
      <SaveFromAnywhereHelp />

      <h2 className="mb-3 mt-8 text-lg font-semibold">Opportunity sources</h2>
      <div className="space-y-5">
        {groups.map((g) => {
          const list = data.sources.filter((s) => s.kind === g.kind);
          if (!list.length) return null;
          return (
            <Card key={g.kind}>
              <CardHeader><CardTitle>{g.title}</CardTitle></CardHeader>
              <CardContent className="divide-y">
                {list.map((s) => (
                  <div key={s.key} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:justify-between" data-testid={`source-info-${s.key}`}>
                    <div className="min-w-0">
                      <a href={s.homepage} target="_blank" rel="noopener noreferrer" className="font-medium hover:text-primary">{s.name}</a>
                      <p className="text-sm text-muted-foreground">{s.description}</p>
                      {s.coverage && <p className="text-xs text-muted-foreground">Coverage: {s.coverage}</p>}
                    </div>
                    <div className="shrink-0">
                      {s.kind === "unavailable" ? <Badge variant="outline"><Ban /> Not searched</Badge> : s.configured ? <Badge variant="success"><CheckCircle2 /> Active</Badge> : <Badge variant="warning"><KeyRound /> Needs API key</Badge>}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

function Row({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string }>; label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="flex items-center gap-2 text-muted-foreground"><Icon className="h-4 w-4" /> {label}</span>
      {value}
    </div>
  );
}
