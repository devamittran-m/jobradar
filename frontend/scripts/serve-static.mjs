// Tiny zero-dependency static server for the exported site in ./out (used by `npm start` and the E2E tests).
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const root = new URL("../out/", import.meta.url).pathname;
const port = Number(process.env.PORT || 3000);
const base = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/$/, "");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml",
  ".txt": "text/plain", ".webmanifest": "application/manifest+json", ".png": "image/png", ".ico": "image/x-icon", ".woff2": "font/woff2" };

createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://x");
  let p = decodeURIComponent(url.pathname);
  if (base && p.startsWith(base)) p = p.slice(base.length) || "/";
  const file = normalize(join(root, p));
  if (!file.startsWith(root)) return res.writeHead(403).end();
  try {
    let f = file;
    const s = await stat(f).catch(() => null);
    if (s?.isDirectory()) {
      if (!url.pathname.endsWith("/")) return res.writeHead(301, { Location: url.pathname + "/" + url.search }).end();
      f = join(f, "index.html");
    }
    const body = await readFile(f);
    res.writeHead(200, { "Content-Type": TYPES[extname(f)] || "application/octet-stream" }).end(body);
  } catch {
    const nf = await readFile(join(root, "404.html")).catch(() => "Not found");
    res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" }).end(nf);
  }
}).listen(port, () => console.log(`Job Radar: http://localhost:${port}${base}/`));
