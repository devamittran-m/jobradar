/** Two-device sync test against an in-memory fake of the GitHub Contents API.  Run: npm run test:sync */
import { db, emptyState, replaceState, type State } from "../src/lib/local/store";
import { seedCompanies } from "../src/lib/local/domain";
import { handle } from "../src/lib/local/router";
import { setSyncConfig, syncNow } from "../src/lib/local/sync";

const files = new Map<string, { sha: string; content: string }>();
let n = 0;
(globalThis as { fetch: unknown }).fetch = async (url: string, init: RequestInit = {}) => {
  const path = decodeURIComponent(new URL(url).pathname.split("/contents/")[1] || "");
  const m = (init.method || "GET").toUpperCase();
  const json = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s });
  if (m === "GET") { const f = files.get(path); return f ? json(200, { sha: f.sha, content: f.content, encoding: "base64" }) : json(404, {}); }
  if (m === "PUT") {
    const b = JSON.parse(String(init.body));
    const f = files.get(path);
    if (f && b.sha !== f.sha) return json(409, {});
    const sha = `s${++n}`;
    files.set(path, { sha, content: b.content });
    return json(200, { content: { sha } });
  }
  if (m === "DELETE") { files.delete(path); return json(200, {}); }
  return json(400, {});
};
const clone = (s: State) => JSON.parse(JSON.stringify(s)) as State;
const tick = () => new Promise((r) => setTimeout(r, 5));
let failed = false;
const check = (c: unknown, msg: string) => { console.log(c ? "ok  " : "FAIL", msg); if (!c) failed = true; };

(async () => {
  setSyncConfig({ owner: "me", repo: "data", token: "x" }, false);
  replaceState(emptyState()); seedCompanies();
  const a = (await handle("POST", "/applications", { company_name: "Acme", job_title: "Product Analyst", status: "saved" })) as { id: number };
  await syncNow();
  let A = clone(db);

  replaceState(emptyState()); seedCompanies();
  await syncNow();
  check(db.applications[a.id]?.job_title === "Product Analyst", "a second device receives the application");
  check(Object.keys(db.companies).length === Object.keys(A.companies).length, "no duplicate companies after merge");
  await tick();
  await handle("POST", `/applications/${a.id}/status`, { status: "applied" });
  const b = (await handle("POST", "/applications", { company_name: "Beta", job_title: "Data Analyst", status: "saved" })) as { id: number };
  await syncNow();
  const B = clone(db);

  replaceState(A); await tick();
  await handle("PATCH", `/applications/${a.id}`, { notes: "call recruiter" }); // edit made on a device that had not synced yet
  await syncNow();
  check(db.applications[a.id].notes === "call recruiter", "the newer edit (notes) is kept");
  check(db.applications[a.id].status === "applied", "the status set on the other device is not lost");
  check(!!db.applications[b.id], "new records from the other device arrive");
  await handle("DELETE", `/applications/${b.id}`, null);
  await syncNow();
  A = clone(db);

  replaceState(B);
  await syncNow();
  check(!db.applications[b.id], "a deletion reaches the other device");
  check(db.applications[a.id].notes === "call recruiter" && db.applications[a.id].status === "applied", "both devices converge");
  process.exit(failed ? 1 : 0);
})();
