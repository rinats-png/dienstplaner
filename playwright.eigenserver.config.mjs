/* W36-PLAYWRIGHT-ISOLATION: Dauerhafte Playwright-Konfiguration für selbst-startende Eigenserver-Specs
   (e2e/eigenserver.mjs). KEIN globalSetup — jede Spec startet ihren eigenen server.mjs auf 127.0.0.1 mit
   Wegwerfdaten und kollisionsfreiem Port aus e2e/freie-ports.mjs.
   Aufruf: npm run e2e:eigenserver -- e2e/w34-pakete-kanten-pflege-industrie.spec.mjs */
import { defineConfig } from "@playwright/test";
import { EIGENSERVER_DATEIEN } from "./e2e/eigenserver.mjs";

/* W247: Jeder Prüfserver dieser Suite lauscht nur auf loopback (vererbt an alle Spec-Kindprozesse). */
process.env.CENTRIC_LAUSCHADRESSE = "127.0.0.1";

/* W37: Laufkennung einmalig im Hauptprozess setzen, damit JSON-Bericht und Worker-Fehlerartefakte übereinstimmen. */
const LAUF_ID = (process.env.E2E_LAUF_ID ||= `${process.pid}-${Date.now()}`);
const OUTPUT_DIR = process.env.E2E_OUTPUT_DIR || `./e2e/ergebnisse/eigenserver-${LAUF_ID}`;
const ERGEBNIS_DATEI = process.env.E2E_ERGEBNIS || `e2e/ergebnisse/ergebnis-eigenserver-${LAUF_ID}.json`;

export default defineConfig({
  testDir: "./e2e",
  testMatch: EIGENSERVER_DATEIEN.map((f) => `**/${f}`),
  outputDir: OUTPUT_DIR,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 240_000,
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
    { name: "1024x768", use: { browserName: "chromium", viewport: { width: 1024, height: 768 }, hasTouch: false } },
    { name: "390x844", use: { browserName: "chromium", viewport: { width: 390, height: 844 }, hasTouch: true } },
  ],
});
