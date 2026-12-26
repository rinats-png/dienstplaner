/* S24-23: Isolierte Playwright-Konfiguration für A11y, Tastatur, Fokus-Trap, Kontrast & prefers-reduced-motion.
   Desktop 1280x800 + Tablet 820x1180, eigener Loopback-Server auf freiem Port (e2e/freie-ports.mjs), --workers=1. */
import { defineConfig } from "@playwright/test";

process.env.CENTRIC_LAUSCHADRESSE = "127.0.0.1";

const LAUF_ID = (process.env.E2E_LAUF_ID ||= `${process.pid}-${Date.now()}`);
const OUTPUT_DIR = process.env.E2E_OUTPUT_DIR || `./e2e/ergebnisse/s24-23-${LAUF_ID}`;
const ERGEBNIS_DATEI = process.env.E2E_ERGEBNIS || `e2e/ergebnisse/ergebnis-s24-23-${LAUF_ID}.json`;

export default defineConfig({
  testDir: "./e2e",
  testMatch: ["**/s24-23-a11y-tastatur-fokus.spec.mjs"],
  outputDir: OUTPUT_DIR,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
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
    { name: "desktop-1280x800", use: { browserName: "chromium", viewport: { width: 1280, height: 800 }, hasTouch: false } },
    { name: "tablet-820x1180", use: { browserName: "chromium", viewport: { width: 820, height: 1180 }, hasTouch: true } },
  ],
});
