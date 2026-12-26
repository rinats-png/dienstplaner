/* S24-20: Isolierte Echtserver-Playwright-Konfiguration fuer mobile Kernablaeufe.
   Nur Chromium-Touch-Emulation (kein WebKit, kein Safari-Anspruch), ein Worker, freier Loopback-Port
   (von der Spec ueber e2e/freie-ports.mjs gestartet). Kein globalSetup, keine Aenderung an e2e/eigenserver.mjs. */
import { defineConfig } from "@playwright/test";

process.env.CENTRIC_LAUSCHADRESSE = "127.0.0.1";

const LAUF_ID = `${process.pid}-${Date.now()}`;

export default defineConfig({
  testDir: "./e2e",
  testMatch: ["**/s24-20-mobil-kernablaeufe.spec.mjs"],
  outputDir: `./e2e/ergebnisse/s24-20-${LAUF_ID}`,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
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
      name: "chromium-touch-390x844",
      use: {
        browserName: "chromium",
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      },
    },
    {
      name: "chromium-touch-360x740",
      use: {
        browserName: "chromium",
        viewport: { width: 360, height: 740 },
        hasTouch: true,
        isMobile: true,
      },
    },
  ],
});
