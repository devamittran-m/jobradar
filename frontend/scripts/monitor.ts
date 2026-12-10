/**
 * Daily monitoring for the GitHub-only version of Job Radar (runs in GitHub Actions, see .github/workflows/monitor-pages.yml).
 *
 * 1. Pulls your data from the private sync repository (DATA_REPO + DATA_REPO_TOKEN secrets).
 * 2. Re-runs saved searches marked "auto-refresh" and refreshes tracked companies' career boards
 *    (the exact same code the web app runs, plus Himalayas, which browsers cannot reach).
 * 3. Pushes the results back, so they show up in the app on every device.
 * 4. Optionally e-mails a summary of new opportunities (SMTP_* secrets; skipped when not set).
 *
 * Run locally:  DATA_REPO=you/jobradar-data DATA_REPO_TOKEN=... npx tsx scripts/monitor.ts
 */
import { DOMParser } from "linkedom";
import { setDomParser } from "../src/lib/local/text";
import { db, emptyState, replaceState } from "../src/lib/local/store";
import { seedCompanies } from "../src/lib/local/domain";
import { runMonitoring } from "../src/lib/local/search";
import { setSyncConfig, syncNow } from "../src/lib/local/sync";

async function main() {
  const repoFull = (process.env.DATA_REPO || "").trim();
  const token = (process.env.DATA_REPO_TOKEN || "").trim();
  if (!repoFull.includes("/") || !token) {
    console.log("DATA_REPO (owner/name) and DATA_REPO_TOKEN are not set — nothing to monitor. See README → Daily monitoring.");
    return;
  }
  setDomParser(() => new DOMParser() as unknown as globalThis.DOMParser);
  replaceState(emptyState());
  seedCompanies();
  const [owner, repo] = repoFull.split("/");
  setSyncConfig({ owner, repo, token }, false);

  console.log(`Pulling data from ${repoFull}…`);
  await syncNow();
  const savedSearches = Object.values(db.savedSearches).filter((s) => s.auto_refresh).length;
  const tracked = Object.values(db.companies).filter((c) => c.is_tracked).length;
  console.log(`${savedSearches} auto-refresh saved search(es), ${tracked} tracked compan(ies).`);

  const before = new Set(Object.keys(db.notifications));
  const summary = await runMonitoring({ staleHours: Number(process.env.STALE_HOURS || 20), maxCompanies: 80 });
  for (const s of summary.saved_searches) console.log(`Saved search “${s.name}”: ${s.status}, ${s.new} new`);
  for (const c of summary.companies) console.log(`Company ${c.name}: ${c.status}, ${c.new} new`);
  console.log(`${summary.expired} listing(s) marked expired.`);

  console.log("Pushing results…");
  await syncNow();

  const fresh = Object.values(db.notifications).filter((n) => !before.has(String(n.id)));
  console.log(`${fresh.length} new notification(s).`);
  if (fresh.length) await sendEmail(fresh.map((n) => ({ title: n.title, body: n.body, link: n.link })));
}

async function sendEmail(items: { title: string; body: string | null; link: string | null }[]) {
  const host = process.env.SMTP_HOST;
  const to = process.env.NOTIFY_EMAIL_TO;
  if (!host || !to) {
    console.log("E-mail not configured (SMTP_HOST / NOTIFY_EMAIL_TO) — skipping.");
    return;
  }
  const nodemailer = await import("nodemailer");
  const port = Number(process.env.SMTP_PORT || 587);
  const transport = nodemailer.createTransport({
    host, port, secure: port === 465,
    auth: process.env.SMTP_USERNAME ? { user: process.env.SMTP_USERNAME, pass: process.env.SMTP_PASSWORD || "" } : undefined,
  });
  const site = (process.env.APP_URL || "").replace(/\/$/, "");
  const text = items.map((i) => `• ${i.title}\n${(i.body || "").split("\n").map((l) => `   ${l}`).join("\n")}${site && i.link ? `\n   ${site}${i.link}` : ""}`).join("\n\n");
  await transport.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USERNAME || to,
    to,
    subject: `Job Radar: ${items.length} update${items.length === 1 ? "" : "s"}`,
    text: `${text}\n\n— Job Radar daily monitor`,
  });
  console.log(`E-mail sent to ${to}.`);
}

main().catch((e) => {
  console.error("Monitoring failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
