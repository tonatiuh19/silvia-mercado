import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end: the real app + real API on the in-memory database (scripts/e2e-server.ts).
 * Fast, deterministic, never touches TiDB / Stripe / email. Run: npm run test:e2e
 */
const PORT = 5180;
export default defineConfig({
  testDir: "e2e",
  fullyParallel: false, // one shared in-memory server: tests reset it, so they run one at a time
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 8_000 },
  reporter: process.env.CI ? "list" : [["list"], ["html", { open: "never", outputFolder: "e2e-report" }]],
  use: { baseURL: `http://localhost:${PORT}`, actionTimeout: 10_000, navigationTimeout: 15_000, trace: "retain-on-failure", screenshot: "only-on-failure", locale: "es-MX", timezoneId: "America/Mexico_City" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 900 } } },
    { name: "mobile", use: { ...devices["Pixel 7"] }, grep: /@mobile/ },
  ],
  webServer: { command: "npx tsx scripts/e2e-server.ts", url: `http://localhost:${PORT}/api/health`, reuseExistingServer: !process.env.CI, timeout: 120_000, stdout: "ignore" },
});
