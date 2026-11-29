/* Echtserver-Modus der Playwright-Suite (docs/acc45/WP-33-PLAYWRIGHT-AXE.md „Echtserver-Modus“). Nur über
   `npm run e2e:echtserver` (werkzeug/e2e-echtserver.mjs): Die Basisadresse kommt aus E2E_BASIS_URL und gilt nur, wenn
   E2E_ECHTSERVER_BESTAETIGT genau dem Hostnamen entspricht (e2e/echtserver.mjs). Kein lokaler Server, kein Container, kein Bau.
   Ein Arbeiter, die Specs aus ECHT_SPECS und wenige Viewports (Anmeldebremsen des echten Servers). Wie der Standard: nur
   Chromium, headless, keine Spuren, keine Videos, keine Bildschirmfotos (Zugangscodes stehen im Anmeldefeld). */
import { defineConfig } from "@playwright/test";
import { BASIS, E2E_MODUS, VIEWPORTS } from "./e2e/umgebung.mjs";
import { ECHT_SPECS, ECHT_VIEWPORTS } from "./e2e/echtserver.mjs";

if (E2E_MODUS !== "echtserver") throw new Error("Echtserver-Konfiguration ohne E2E_BASIS_URL: Aufruf nur über npm run e2e:echtserver.");

export default defineConfig({
  testDir: "./e2e",
  testMatch: ECHT_SPECS.map((f) => `**/${f}`),
  outputDir: "./e2e/ergebnisse/artefakte-echtserver",
  globalSetup: "./e2e/global-setup.mjs",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 150_000,
  reporter: [["list"], ["json", { outputFile: "e2e/ergebnisse/ergebnis-echtserver.json" }]],
  use: {
    baseURL: BASIS,
    headless: true,
    serviceWorkers: "block",
    reducedMotion: "reduce",
    locale: "de-DE",
    trace: "off",
    video: "off",
    screenshot: "off",
  },
  projects: VIEWPORTS.filter((v) => ECHT_VIEWPORTS.includes(v.id)).map((v) => ({
    name: v.id,
    use: { browserName: "chromium", viewport: { width: v.w, height: v.h }, hasTouch: v.w < 1000 },
  })),
});
