import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against the real stack: FastAPI on :8000 (SQLite dev DB, auto-seeded) and
 * Next.js on :3000. Already-running dev servers are reused. Set E2E_BASE_URL to test a deployed
 * site instead (no local servers are started).
 */
const remote = process.env.E2E_BASE_URL;
// Local Windows checkouts use the backend virtualenv; CI (Linux) uses the job's Python.
const python = process.platform === "win32" ? "..\\backend\\.venv\\Scripts\\python.exe" : "python";

export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: remote ?? "http://localhost:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } }, testIgnore: /mobile\.spec/ },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /mobile\.spec/ },
  ],
  webServer: remote ? undefined : [
    {
      command: `${python} -m uvicorn app.main:create_app --factory --app-dir ../backend --port 8000`,
      url: "http://127.0.0.1:8000/api/health",
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      command: "npm run dev",
      url: "http://localhost:3000",
      reuseExistingServer: true,
      timeout: 180_000,
    },
  ],
});
