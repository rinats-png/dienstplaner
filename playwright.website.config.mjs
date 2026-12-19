/* W36-PLAYWRIGHT-ISOLATION: Dauerhafte Playwright-Konfiguration für den statischen Website-Prüfsatz
   (e2e/website-pruefsatz.spec.mjs). KEIN globalSetup — die Spec baut die Website in ein Wegwerfverzeichnis
   und startet ihren eigenen statischen Server auf 127.0.0.1. Kann kollisionsfrei parallel zu anderen Läufen starten.
   Aufruf: npm run e2e:website */
import { defineConfig } from "@playwright/test";
import { WEBSITE_SPEC } from "./e2e/website.mjs";

/* W247: Jeder Prüfserver dieser Suite lauscht nur auf loopback. */
process.env.CENTRIC_LAUSCHADRESSE = "127.0.0.1";

/* W37: Laufkennung einmalig im Hauptprozess setzen, damit JSON-Bericht und Worker-Fehlerartefakte übereinstimmen. */
const LAUF_ID = (process.env.E2E_LAUF_ID ||= `${process.pid}-${Date.now()}`);
const OUTPUT_DIR = process.env.E2E_OUTPUT_DIR || `./e2e/ergebnisse/website-${LAUF_ID}`;
const ERGEBNIS_DATEI = process.env.E2E_ERGEBNIS || `e2e/ergebnisse/ergebnis-website-${LAUF_ID}.json`;

export default defineConfig({
  testDir: "./e2e",
  testMatch: WEBSITE_SPEC,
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
    { name: "website", testMatch: WEBSITE_SPEC, use: { browserName: "chromium", viewport: { width: 1280, height: 800 } } },
  ],
});
