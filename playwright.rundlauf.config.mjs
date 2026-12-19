/* Rundlauf über alle Ansichten mit dem synthetischen Pflegebetrieb (e2e/ansichten-rundlauf-200.spec.mjs). Nur über
   `npm run pruefung:ansichten-rundlauf` (e2e/ansichten-rundlauf-lauf.mjs unter werkzeug/isoliert.sh). Kein globalSetup: Die Spec startet
   ihren eigenen Wegwerfserver auf 127.0.0.1. Ein Arbeiter, nur Chromium, keine Spuren, Videos oder Bildschirmfotos. */
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/ansichten-rundlauf-200.spec.mjs",
  outputDir: "./e2e/ergebnisse/artefakte-rundlauf",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 240_000,
  reporter: [["list"]],
  use: { headless: true, serviceWorkers: "block", reducedMotion: "reduce", locale: "de-DE", trace: "off", video: "off", screenshot: "off" },
  projects: [{ name: "rundlauf", use: { browserName: "chromium" } }],
});
