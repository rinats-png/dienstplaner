/* W3B-E2E-2 (FB2-20 & FB6-18): Isolierte Echtserver-Playwright-Konfiguration.
   Startet eigene lokale server.mjs-Instanzen auf 127.0.0.1 mit Wegwerfdaten und freien Ports (e2e/freie-ports.mjs). */
import { defineConfig } from "@playwright/test";

process.env.CENTRIC_LAUSCHADRESSE = "127.0.0.1";

const LAUF_ID = (process.env.E2E_LAUF_ID ||= `${process.pid}-${Date.now()}`);
const OUTPUT_DIR = process.env.E2E_OUTPUT_DIR || `./e2e/ergebnisse/w3b-e2e2-${LAUF_ID}`;
const ERGEBNIS_DATEI = process.env.E2E_ERGEBNIS || `e2e/ergebnisse/ergebnis-w3b-e2e2-${LAUF_ID}.json`;

export default defineConfig({
  testDir: "./e2e",
  testMatch: ["**/w3b-e2e2-betreiber-kaufmaennisch.spec.mjs"],
  outputDir: OUTPUT_DIR,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 120_000,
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
    {
      name: "desktop-1440x900",
      use: {
        browserName: "chromium",
        viewport: { width: 1440, height: 900 },
        hasTouch: false,
      },
    },
  ],
});
