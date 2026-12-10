/** Boots the in-browser backend: loads data, seeds companies, resumes searches, starts sync and daily refresh. */
import { db, fileStore, flush, indexedDbPersistence, replaceState, setPersistence, emptyState, touch, type State } from "./store";
import { seedCompanies } from "./domain";
import { handle, setIntegrationInfo } from "./router";
import { resumeInterrupted, runMonitoring } from "./search";
import { exportPayload, getSyncStatus, loadSyncConfig, mergePayload, setSyncConfig, startAutoSync, syncNow, verifyRepo, type SyncConfig } from "./sync";
export { getSyncStatus, onSyncStatus, syncNow, type SyncStatus } from "./sync";
import { nowIso } from "./text";

let ready: Promise<void> | null = null;

function migrate(s: State): State {
  const base = emptyState();
  return { ...base, ...s, settings: s.settings || base.settings, meta: s.meta || {}, tombstones: s.tombstones || [] };
}

export function initLocal(): Promise<void> {
  if (ready) return ready;
  ready = (async () => {
    let loaded: State | null = null;
    try {
      loaded = await indexedDbPersistence.load();
    } catch (e) {
      console.warn("Job Radar: browser storage unavailable — data will not persist", e);
    }
    replaceState(loaded ? migrate(loaded) : emptyState());
    setPersistence(indexedDbPersistence);
    if (seedCompanies()) touch(false);
    if (!db.meta.created_at) db.meta.created_at = nowIso();

    setIntegrationInfo(() => {
      const s = getSyncStatus();
      return {
        mode: "browser",
        database: "This browser (IndexedDB)",
        file_storage: s.configured ? "This browser + private GitHub repo" : "This browser only",
        sync: s,
        email_notifications: false,
        web_search: { brave: false, tavily: false },
        access_token_enabled: false,
        scheduled_monitoring_secret: false,
        max_upload_mb: 10,
        last_monitoring_at: db.meta.last_monitoring_at ?? null,
      };
    });

    // Another tab may have saved newer data: reload it when this tab regains focus.
    const reloadIfNewer = async () => {
      try {
        const v = await indexedDbPersistence.loadVersion!();
        if (v !== null && v > db.version) {
          const fresh = await indexedDbPersistence.load();
          if (fresh) replaceState(migrate(fresh));
        }
      } catch {
        /* ignore */
      }
    };
    window.addEventListener("focus", reloadIfNewer);
    window.addEventListener("pagehide", () => {
      flush().catch(() => {});
    });

    loadSyncConfig();
    startAutoSync();
    const afterSync = () => {
      resumeInterrupted();
      // Daily refresh of auto-refresh saved searches + tracked companies while the app is open.
      const last = db.meta.last_monitoring_at as string | undefined;
      if (!last || Date.now() - new Date(last).getTime() > 20 * 3600_000) {
        setTimeout(() => runMonitoring({ staleHours: 20 }).catch((e) => console.warn("Job Radar: refresh failed", e)), 8000);
      }
    };
    if (getSyncStatus().configured) {
      syncNow().catch(() => {}).finally(afterSync);
    } else afterSync();
  })();
  return ready;
}

export async function localRequest(method: string, url: string, body: unknown): Promise<unknown> {
  await initLocal();
  return handle(method, url, body as Record<string, unknown> | FormData | null);
}

// ---------------------------------------------------------------- sync setup & backups (used by Settings)
export async function connectSync(c: SyncConfig) {
  await initLocal();
  const cfg = { owner: c.owner.trim(), repo: c.repo.trim(), token: c.token.trim() };
  if (!cfg.owner || !cfg.repo || !cfg.token) throw new Error("Fill in the owner, repository and token.");
  await verifyRepo(cfg);
  setSyncConfig(cfg);
  await syncNow();
}

export function disconnectSync() {
  setSyncConfig(null);
}

const toB64 = async (blob: Blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** Everything on this device (including resume files) as one JSON backup. */
export async function exportBackup(): Promise<Blob> {
  await initLocal();
  await flush();
  const files: Record<string, string> = {};
  for (const d of Object.values(db.docs)) {
    const b = await fileStore.get(d.id).catch(() => undefined);
    if (b) files[d.id] = await toB64(b);
  }
  const payload = { ...exportPayload(), opportunities: Object.values(db.opportunities), backup: true, files };
  return new Blob([JSON.stringify(payload)], { type: "application/json" });
}

/** Merge a backup file into this device's data (nothing is deleted that the backup does not delete). */
export async function importBackup(text: string): Promise<number> {
  await initLocal();
  const data = JSON.parse(text);
  if (!data || data.format !== 1) throw new Error("This is not a Job Radar backup file.");
  mergePayload(data);
  let n = 0;
  for (const [id, b64] of Object.entries((data.files || {}) as Record<string, string>)) {
    const d = db.docs[Number(id)];
    if (!d) continue;
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    await fileStore.put(d.id, new Blob([bytes], { type: d.content_type }));
    n++;
  }
  touch();
  await flush();
  return n;
}
