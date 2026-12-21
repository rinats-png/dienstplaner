/* WP-33 Teil 3: Playwright-Suite (e2e/) — Browserabnahme mit axe an den acht Viewports der Gerätematrix WP-21.
   Nur Chromium, headless; der echte Server (server.mjs) mit Wegwerfdaten startet in e2e/global-setup.mjs.
   Keine Spuren, keine Videos, keine Bildschirmfotos (Zugangscodes stehen im Anmeldefeld). Anleitung:
   docs/acc45/WP-33-PLAYWRIGHT-AXE.md. Aufruf: npm run e2e (vorher einmal: npx playwright install chromium). */
import { defineConfig } from "@playwright/test";
import { freierPortBlock } from "./e2e/freie-ports.mjs";
import { ZONEN_PROJEKTE, ZONEN_SPEC, ZONEN_VIEWPORT } from "./e2e/zonen.mjs";
import { WEBSITE_SPEC } from "./e2e/website.mjs";
import { VISUELL_SPEC } from "./e2e/v4-visuell.mjs";
import { EIGENSERVER_SPECS, HL07_SPEC } from "./e2e/eigenserver.mjs";

/* W36-PLAYWRIGHT-ISOLATION: Bei E2E_PORT=auto vor dem Import von umgebung.mjs einen freien 10er-Block
   (PORT .. PORT + 8 für global-setup.mjs) auf 127.0.0.1 bestimmen; alle Kindprozesse erben ihn.
   Bei ungesetztem E2E_PORT bleibt der Standard zwingend 3231. */
if (process.env.E2E_PORT === "auto") {
  process.env.E2E_PORT = String(await freierPortBlock(10));
}
/* CI-2: Optionale E2E_LAUF_ID vor umgebung.mjs normieren und an Kindprozesse/Worker vererben.
   Bei ungesetzter E2E_LAUF_ID bleiben alle lokalen Standardpfade (artefakte, ergebnis.json, axe) unverändert. */
if (process.env.E2E_LAUF_ID) {
  process.env.E2E_LAUF_ID = String(process.env.E2E_LAUF_ID).replace(/[^a-zA-Z0-9._-]+/g, "-");
}
const { BASIS, E2E_MODUS, VIEWPORTS, RAEUME_HOECHSTENS, e2eAusgabePfade, e2eAxeDir } = await import("./e2e/umgebung.mjs");
const { outputDir, ergebnisDatei } = e2eAusgabePfade(process.env);
if (process.env.E2E_LAUF_ID && !process.env.E2E_AXE_DIR) {
  process.env.E2E_AXE_DIR = e2eAxeDir(process.env);
}

/* Der Standard bleibt lokal. Der Echtserver-Modus (E2E_BASIS_URL, bestätigt) läuft nur über `npm run e2e:echtserver`
   (playwright.echtserver.config.mjs); hier verweigert, damit die volle Suite nie gegen einen echten Server startet. */
if (E2E_MODUS !== "lokal") throw new Error("E2E_BASIS_URL gesetzt: Der Echtserver-Modus läuft nur über npm run e2e:echtserver, nicht über npm run e2e.");

/* W247: Jeder Prüfserver dieser Suite lauscht nur auf loopback (vererbt an globalSetup und Arbeiter). */
process.env.CENTRIC_LAUSCHADRESSE = "127.0.0.1";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.mjs",
  outputDir,
  globalSetup: "./e2e/global-setup.mjs",
  /* WP-48-GB: Mehrere Arbeiter, JE ARBEITER EIN EIGENER RAUM (e2e/global-setup.mjs, e2e/umgebung.mjs arbeiterRaumWaehlen).
     Früher workers: 1 als Notlösung: Parallel geöffnete Sitzungen lösten den Dialog „Gleichzeitig bearbeitet“ aus. Das
     bloße Öffnen schreibt seit #271/#365/#374 nicht mehr (pruefungen/wp48-gb-oeffnen.test.js, wp48-gb-lesen.test.js,
     e2e/oeffnen-parallel.spec.mjs). Was danach blieb, waren technisch korrekte 409: Praktisch alle Specs schreiben in den
     Raum (anmelden() schließt mit tourZu() eine offene Tour, dazu Abnahme A/B, Teilkonflikt, lokale Abnahme); zwei
     Arbeiter im selben Raum bearbeiten denselben Bestand. Dass schon das Tour-Schließen zweier Personen kollidiert, ist
     ein offener Produktbefund (WP-48-GB-T, ENTSCHEIDUNGSLISTE P2-32: Tourzustand liegt im Kern des Bestands), kein Fehler
     des Öffnens. Getrennte Räume trennen die Arbeiter; innerhalb eines Arbeiters laufen die Tests
     einer Datei nacheinander (fullyParallel: false). E2E_WORKERS (oder --workers) ändert die Zahl, höchstens
     RAEUME_HOECHSTENS Räume. */
  fullyParallel: false,
  workers: Math.min(RAEUME_HOECHSTENS, Math.max(1, Number(process.env.E2E_WORKERS) || 2)),
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 90_000,
  reporter: [["list"], ["json", { outputFile: ergebnisDatei }]],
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
  /* ZEIT-F (T-E2E-TZ): Die acht Viewport-Projekte laufen in der Zeitzone des Rechners (CI: UTC) und lassen die Zonen-Spec
     aus; die Zonenprojekte (e2e/zonen.mjs) fahren nur sie, mit festgelegter Browser-Zeitzone. */
  projects: [
    ...VIEWPORTS.map((v) => ({
      name: v.id,
      /* S24-21: Selbststartende Echtserver-Spec läuft ausschließlich über playwright.s24-21.config.mjs. */
      testIgnore: [ZONEN_SPEC, WEBSITE_SPEC, VISUELL_SPEC, EIGENSERVER_SPECS, HL07_SPEC, /s24-23-a11y-tastatur-fokus\.spec\.mjs$/, /s24-22-p0ab-ui-e2e\.spec\.mjs$/, /s24-20-mobil-kernablaeufe\.spec\.mjs$/, "**/s24-21-betreiberkonsole-e2e.spec.mjs", /p0c-ausfallkette-e2e\.spec\.mjs$/, /intelligence-karten-e2e\.spec\.mjs$/, /w3b-e2e2-a11y-startbild\.spec\.mjs$/, /w3b-e2e2-betreiber-kaufmaennisch\.spec\.mjs$/],
      use: { browserName: "chromium", viewport: { width: v.w, height: v.h }, hasTouch: v.w < 1000 },
    })),
    ...ZONEN_PROJEKTE.map((z) => ({
      name: z.name,
      testMatch: ZONEN_SPEC,
      use: { browserName: "chromium", viewport: { ...ZONEN_VIEWPORT }, hasTouch: true, timezoneId: z.timezoneId },
    })),
    /* WEBSITE-W2: Prüfsatz der statisch gebauten Website (e2e/website-pruefsatz.spec.mjs); die Breiten setzt die Spec selbst. */
    { name: "website", testMatch: WEBSITE_SPEC, use: { browserName: "chromium", viewport: { width: 1280, height: 800 } } },
    /* V4-4: visuelle QA der App in Hell und Dunkel (e2e/v4-visuell.spec.mjs); Breite und Thema setzt die Spec selbst. */
    { name: "v4-visuell", testMatch: VISUELL_SPEC, testIgnore: [ZONEN_SPEC, WEBSITE_SPEC], use: { browserName: "chromium", viewport: { width: 1280, height: 800 } } },
  ],
});
