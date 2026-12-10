// Writes public/manifest.webmanifest for the configured base path (run before `next build`).
import { writeFileSync } from "node:fs";
const base = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/$/, "");
const manifest = {
  name: "Job Radar",
  short_name: "Job Radar",
  description: "Personal opportunity discovery and application tracking.",
  start_url: `${base}/`,
  scope: `${base}/`,
  display: "standalone",
  background_color: "#ffffff",
  theme_color: "#1b2333",
  icons: [{ src: `${base}/icon.svg`, sizes: "any", type: "image/svg+xml", purpose: "any" }],
  // Android: "Share" a job from the LinkedIn/Naukri/... app or browser straight into Job Radar.
  share_target: { action: `${base}/clip/`, method: "GET", params: { title: "title", text: "text", url: "url" } },
};
writeFileSync(new URL("../public/manifest.webmanifest", import.meta.url), JSON.stringify(manifest, null, 2) + "\n");
console.log(`manifest.webmanifest written (base path "${base || "/"}")`);
