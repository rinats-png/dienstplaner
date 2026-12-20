/* FB4-18: Isolierte Echtserver-Playwright-Konfiguration für die 4 Intelligence-Karten UI-E2E.
   KEIN globalSetup — die Spec startet ihren eigenen server.mjs auf 127.0.0.1 mit
   Wegwerfdaten und kollisionsfreiem Port aus e2e/freie-ports.mjs.
   Aufruf:
     npx playwright test --config=playwright.intelligence-karten.config.mjs --workers=1 */
import { defineConfig } from "@playwright/test";

process.env.CENTRIC_LAUSCHADRESSE = "127.0.0.1";

const LAUF_ID = (process.env.E2E_LAUF_ID ||= `${process.pid}-${Date.now()}`);
const OUTPUT_DIR = process.env.E2E_OUTPUT_DIR || `./e2e/ergebnisse/intelligence-karten-${LAUF_ID}`;
const ERGEBNIS_DATEI = process.env.E2E_ERGEBNIS || `e2e/ergebnisse/ergebnis-intelligence-karten-${LAUF_ID}.json`;

export default defineConfig({
  testDir: "./e2e",
  testMatch: ["**/intelligence-karten-e2e.spec.mjs"],
  outputDir: OUTPUT_DIR,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: [["list"], ["json", { outputFile: ERGEBNIS_DATEI }]],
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
    { name: "1280x800", use: { browserName: "chromium", viewport: { width: 1280, height: 800 }, hasTouch: false } },
    { name: "390x844", use: { browserName: "chromium", viewport: { width: 390, height: 844 }, hasTouch: true } },
  ],
});
