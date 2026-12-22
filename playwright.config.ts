import { defineConfig } from "@playwright/test";

// Needs a migrated database with imported data.
export default defineConfig({
  testDir: "e2e",
  use: { baseURL: "http://localhost:5173", launchOptions: { executablePath: process.env.CHROMIUM_PATH } },
  webServer: [
    { command: "npm run dev:api", url: "http://127.0.0.1:3001/api/health", reuseExistingServer: true },
    { command: "npm run dev:web", url: "http://localhost:5173", reuseExistingServer: true },
  ],
});
