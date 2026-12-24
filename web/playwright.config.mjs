import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const PORT = Number(process.env.E2E_PORT || 8799);
const venvPython = resolve("..", "backend", ".venv", "bin", "python");
const pythonBin = process.env.E2E_PYTHON || (existsSync(venvPython) ? venvPython : "python3");

export default defineConfig({
  testDir: "./e2e",
  timeout: 45_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    // Map genmed.lan -> 127.0.0.1 so Chromium treats it as a real insecure HTTP origin
    // (window.isSecureContext === false, crypto.randomUUID === undefined), matching LAN/Tailscale HTTP deploys.
    baseURL: `http://genmed.lan:${PORT}`,
    viewport: { width: 1280, height: 800 },
    trace: "on-first-retry",
    launchOptions: {
      args: ["--host-resolver-rules=MAP genmed.lan 127.0.0.1"],
    },
  },
  webServer: {
    command: `"${pythonBin}" e2e/start-server.py`,
    url: `http://127.0.0.1:${PORT}/health`,
    timeout: 30_000,
    reuseExistingServer: false,
    env: {
      ...process.env,
      E2E_PORT: String(PORT),
    },
  },
});
