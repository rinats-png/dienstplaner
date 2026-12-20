/* Isolierte Echtserver-Playwright-Konfiguration für HL-W07-EINRICHTUNG-E2E.
   Kein globalSetup: Die Spec startet ihren eigenen server.mjs auf 127.0.0.1 mit
   Wegwerfdaten und kollisionsfreiem Port aus e2e/freie-ports.mjs.
   Desktop (1280x800) und Smartphone (390x844, Chromium-Touch-Emulation). */
import { defineConfig } from "@playwright/test";

process.env.CENTRIC_LAUSCHADRESSE = "127.0.0.1";

const LAUF_ID = (process.env.E2E_LAUF_ID ||= `${process.pid}-${Date.now()}`);
const OUTPUT_DIR = process.env.E2E_OUTPUT_DIR || `./e2e/ergebnisse/hl07-${LAUF_ID}`;
const ERGEBNIS_DATEI = process.env.E2E_ERGEBNIS || `e2e/ergebnisse/ergebnis-hl07-${LAUF_ID}.json`;

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/hl07-einrichtungszugriff-sicherheit.spec.mjs",
  outputDir: OUTPUT_DIR,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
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
    { name: "1280x800", use: { browserName: "chromium", viewport: { width: 1280, height: 800 }, hasTouch: false } },
    { name: "390x844", use: { browserName: "chromium", viewport: { width: 390, height: 844 }, hasTouch: true } },
  ],
});
