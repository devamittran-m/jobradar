import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests.
 * Default (browser mode, the GitHub Pages version): run `npm run build` first; the static site is served on :3000
 * and searches go straight from the test browser to the job boards.
 * E2E_MODE=server: tests the server version instead (FastAPI on :8000 + a build made with NEXT_PUBLIC_API_URL set).
 */
const server = process.env.E2E_MODE === "server";
const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } : undefined;

export default defineConfig({
  testDir: "./e2e",
  timeout: 240_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: "http://localhost:3000", trace: "off", screenshot: "only-on-failure", proxy },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1400, height: 900 } }, testIgnore: /mobile/ },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /mobile/ },
  ],
  webServer: [
    ...(server
      ? [{
          command: process.platform === "win32" ? "..\\backend\\.venv\\Scripts\\uvicorn app.main:app --port 8000" : "../backend/.venv/bin/uvicorn app.main:app --port 8000",
          cwd: "../backend",
          url: "http://localhost:8000/api/health",
          reuseExistingServer: true,
          timeout: 120_000,
        }]
      : []),
    { command: "npm run start", url: "http://localhost:3000", reuseExistingServer: true, timeout: 120_000 },
  ],
});
