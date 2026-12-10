import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests. They expect the backend on :8000 and the frontend on :3000.
 * If they are not running, Playwright starts them (backend via the venv in ../backend).
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 240_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: "http://localhost:3000", trace: "off", screenshot: "only-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1400, height: 900 } }, testIgnore: /mobile/ },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /mobile/ },
  ],
  webServer: [
    {
      command: process.platform === "win32" ? "..\\backend\\.venv\\Scripts\\uvicorn app.main:app --port 8000" : "../backend/.venv/bin/uvicorn app.main:app --port 8000",
      cwd: "../backend",
      url: "http://localhost:8000/api/health",
      reuseExistingServer: true,
      timeout: 120_000,
    },
    { command: "npm run start", url: "http://localhost:3000", reuseExistingServer: true, timeout: 120_000 },
  ],
});
