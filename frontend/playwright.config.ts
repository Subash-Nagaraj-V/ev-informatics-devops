import { tmpdir } from "node:os";
import { join } from "node:path";
import { env } from "node:process";
import { defineConfig, devices } from "@playwright/test";

const e2eDataDir = join(tmpdir(), "ev-informatics-e2e");

export default defineConfig({
  testDir: "./e2e",
  testIgnore: "**/shots/**",
  globalSetup: "./e2e/global-setup.ts",
  timeout: 30_000,
  retries: env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://localhost:8181",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 },
      },
      grepInvert: /@mobile/,
    },
    {
      name: "mobile",
      use: { ...devices["Pixel 5"] },
      grep: /@mobile/,
    },
  ],
  webServer: [
    {
      command:
        'sh -c "rm -rf $E2E_DATA && mkdir -p $E2E_DATA && cp src/db/ocm-raw-cache.json src/db/overpass-cache.json $E2E_DATA/ && node src/db/seed.js && node src/index.js"',
      cwd: "../server",
      env: {
        DATA_DIR: e2eDataDir,
        E2E_DATA: e2eDataDir,
        PORT: "5100",
        ENABLE_SIMULATOR: "false",
        OCM_API_KEY: "",
        HISTORY_DAYS: "1",
        NOMINATIM_CONTACT_EMAIL: "e2e@example.com",
      },
      url: "http://localhost:5100/api/ready",
      timeout: 120_000,
      reuseExistingServer: false,
    },
    {
      command: "npm run dev -- --port 8181 --strictPort",
      cwd: ".",
      env: { VITE_API_BASE: "http://localhost:5100" },
      url: "http://localhost:8181",
      timeout: 120_000,
      reuseExistingServer: false,
    },
  ],
});
