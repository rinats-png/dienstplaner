/* Bildabgleich Referenz ↔ App (W8-Verfahren, W36 mit Vergleichs-Seed). Nur lokal: eigener Wegwerfserver aus
   e2e/global-setup.mjs (Bau, server.mjs, synthetischer Demo-Bestand), nie gegen Staging oder Produktion.

   Aufruf (aus der Wurzel, Node 22):
     E2E_PORT=3561 W8_AUS=/tmp/abgleich W36_SEED=1 npx playwright test -c design/werkzeug/bildabgleich/pw.config.mjs
   Optional W8_NUR=00,15,36 (nur diese Ansichten). Ergebnis: W8_AUS/messung.json und je Ansicht ein Bild (außerhalb des
   Repos); nebeneinander.mjs legt Referenz und App zum Ansehen nebeneinander. */
import path from "node:path";
import { fileURLToPath } from "node:url";

const HIER = path.dirname(fileURLToPath(import.meta.url));
const WURZEL = path.resolve(HIER, "..", "..", "..");

export default {
  testDir: HIER,
  testMatch: /messen\.pw\.mjs$/, /* nicht *.spec.mjs: vitest sammelt sonst die Playwright-Messung ein (Volllauf 04.12.) */
  outputDir: path.join(process.env.W8_AUS || path.join(WURZEL, "e2e", "ergebnisse"), "artefakte"),
  globalSetup: path.join(WURZEL, "e2e", "global-setup.mjs"),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 900000,
  reporter: [["list"]],
  use: { baseURL: `http://127.0.0.1:${Number(process.env.E2E_PORT || 3231)}`, headless: true, serviceWorkers: "block",
    reducedMotion: "reduce", locale: "de-DE", trace: "off", video: "off", screenshot: "off", browserName: "chromium" },
};
