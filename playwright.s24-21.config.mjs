/* S24-21: Isolierte Echtserver-Playwright-Konfiguration für die Betreiberkonsole.
   Kein globalSetup — die Spec startet ihren eigenen server.mjs auf 127.0.0.1 mit
   Wegwerfdaten und kollisionsfreiem Port aus e2e/freie-ports.mjs.
   Aufruf:
     npx playwright test --config=playwright.s24-21.config.mjs --workers=1 */
import { defineConfig } from "@playwright/test";

process.env.CENTRIC_LAUSCHADRESSE = "127.0.0.1";

const LAUF_ID = (process.env.E2E_LAUF_ID ||= `${process.pid}-${Date.now()}`);

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/s24-21-betreiberkonsole-e2e.spec.mjs",
  outputDir: `./e2e/ergebnisse/s24-21-${LAUF_ID}`,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  reporter: [["list"]],
  use: {
    headless: true,
    serviceWorkers: "block",
    reducedMotion: "reduce",
    locale: "de-DE",
    trace: "off",
    video: "off",
    screenshot: "off",
  },
  projects: [
    {
      name: "desktop-1440x900",
      use: {
        browserName: "chromium",
        viewport: { width: 1440, height: 900 },
        hasTouch: false,
      },
    },
    {
      name: "tablet-820x1180",
      use: {
        browserName: "chromium",
        viewport: { width: 820, height: 1180 },
        hasTouch: true,
      },
    },
  ],
});
