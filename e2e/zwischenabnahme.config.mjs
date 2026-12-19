/* Zwischenabnahme 11.12.2026: eigene Konfiguration für e2e/zwischenabnahme-flaechen.mjs (vier Viewports, Projekte „za-<Größe>“).
   Wie playwright.config.mjs: derselbe Prüfserver (e2e/global-setup.mjs), nur loopback, Wegwerfdaten. Aufruf nur isoliert:
   werkzeug/isoliert.sh --zeit 3000 -- npx playwright test -c e2e/zwischenabnahme.config.mjs --trace off --workers=1 */
import { defineConfig } from "@playwright/test";
import { BASIS, E2E_MODUS } from "./umgebung.mjs";
import { ZA_VIEWPORTS, ZA_PROJEKT_PRAEFIX } from "./zwischenabnahme-konstanten.mjs";

if (E2E_MODUS !== "lokal") throw new Error("Zwischenabnahme nur lokal.");
process.env.CENTRIC_LAUSCHADRESSE = "127.0.0.1";

/* Vorhandene Ablaufspecs (Schicht ändern, Antrag, Ruhezeit-Hinweis, Branchenmodule, Intelligence, Stempeln, Krankmeldung) an
   Viewports, die ihre Projekte nicht vorsehen: Das Projekt trägt den NAMEN eines vorhandenen Projekts (die Specs wählen darüber ihre
   eigenen Räume der Testumgebungen), aber die ABMESSUNG 1280x800 bzw. 360x740. Die Specs bleiben unverändert. */
const FLOW_1280 = [/anw-t03-1-ablehnung/, /hauptfunktionen-personal-plan/, /hauptfunktionen-zeit-abrechnung/, /lokale-abnahme-luecken/, /branchenmodule-ablauf/,
  /branchenmodule-rest/, /intelligence-planer\.spec/, /intelligence-planer-verbessern\.spec/, /persoenliche-wirkung/, /telefon-bedienung/];
const FLOW_360 = [/anw-t03-1-ablehnung/, /branchenmodule-ablauf/, /branchenmodule-rest/, /abnahme-b-ablaeufe/, /telefon-bedienung/, /bp1-eigener-bereich/];

export default defineConfig({
  testDir: ".",
  testMatch: /zwischenabnahme-(flaechen|zustaende)\.mjs$/,
  outputDir: "./ergebnisse/artefakte-za",
  globalSetup: "./global-setup.mjs",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 900_000,
  reporter: [["list"], ["json", { outputFile: "ergebnisse/ergebnis-za.json" }]],
  use: { baseURL: BASIS, headless: true, serviceWorkers: "block", reducedMotion: "reduce", locale: "de-DE", trace: "off", video: "off", screenshot: "off" },
  projects: [
    { name: "1024x768", testMatch: FLOW_1280, use: { browserName: "chromium", viewport: { width: 1280, height: 800 } } },
    { name: "390x844", testMatch: FLOW_360, use: { browserName: "chromium", viewport: { width: 360, height: 740 }, hasTouch: true } },
    ...ZA_VIEWPORTS.map((v) => ({ name: ZA_PROJEKT_PRAEFIX + v.id, use: { browserName: "chromium", viewport: { width: v.w, height: v.h }, hasTouch: v.w < 1000 } }))],
});
