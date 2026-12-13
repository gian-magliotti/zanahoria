// End-to-end tests of the three portals against the mock chain (L4 DoD).
// Starts a fresh API (in-memory PGlite, demo event seeded) and the built web.
// E2E_DATABASE_URL runs the API against a real Postgres instead.
// Run: just -f web/Justfile e2e   (needs `just build` first).
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  // The long flows drive three browsers; a busy machine needs more than the default 30 s.
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: "http://localhost:3000", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "node ../backend/dist/main.js",
      url: "http://localhost:4000/api/health",
      env: { CARROT_SEED_DEMO: "1", CARDANO_NETWORK: "preprod", BACKEND_PORT: "4000", PGLITE_DIR: "", DATABASE_URL: process.env.E2E_DATABASE_URL ?? "" },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: "npx next start -p 3000",
      url: "http://localhost:3000",
      env: { NEXT_TELEMETRY_DISABLED: "1" },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
