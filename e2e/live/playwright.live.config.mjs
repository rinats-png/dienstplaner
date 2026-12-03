/* Live-Prüfsuite gegen die echte Produktion (e2e/live/live-umgebung.mjs). NIE in CI-Pflichtläufen: eigene Konfiguration,
   Dateien *.live.mjs (von playwright.config.mjs nicht gesammelt), kein package.json-Skript, kein Workflow.

   Aufruf (ein Arbeiter, keine Wiederholung, Bremsen des Servers werden respektiert):
     CENTRIC_LIVE_BESTAETIGT=app.centric-dienstplanung.de \
     CENTRIC_LIVE_AUSGABE=/absoluter/ordner/ausserhalb/des/repos \
     npx playwright test -c e2e/live/playwright.live.config.mjs
   Optional: CENTRIC_LIVE_BASIS (Vorgabe https://app.centric-dienstplanung.de), CENTRIC_LIVE_NEU=1 (neue Prüfbetriebe statt
   der zwischengespeicherten; der Selbststart erlaubt drei je Stunde und Herkunft), CENTRIC_LIVE_ABSTAND_MS (Vorgabe 1500).
   Ergebnis: <AUSGABE>/befunde.md und befunde.jsonl, Bilder unter <AUSGABE>/bilder.
   Dateien: produktion.live.mjs (L0–L10), funktionen.live.mjs (F1–F12), querschnitt.live.mjs (Q1–Q11) und
   ablaeufe.live.mjs (A1–A10, zwei Rollen: R7–R9, B2, S4/S5, P9–P11, P20; W9); die drei letzten arbeiten nur im
   Prüfbetrieb A aus der Zugangsdatei (nie Selbststart), Regeln: docs/acc45/LIVEPRUEFLISTE.md.
   Lokal (ohne Produktion): CENTRIC_LIVE_BASIS=http://127.0.0.1:<port> CENTRIC_LIVE_BESTAETIGT=127.0.0.1 gegen server.mjs mit
   eigenem CENTRIC_DATEN; Anleitung und Vorbedingungen in docs/acc45/W9-BEFUNDE-2026-12-03.md.
   Einzeln: Dateinamen anhängen, etwa „… e2e/live/funktionen.live.mjs e2e/live/querschnitt.live.mjs“ mit
   CENTRIC_LIVE_OHNE_SELBSTSTART=1. */
import { defineConfig } from "@playwright/test";
import path from "node:path";
import { BASIS, vorbedingungen } from "./live-umgebung.mjs";

const AUSGABE = vorbedingungen();
/* Beginn des Laufs, einmal im Hauptprozess: Mit CENTRIC_LIVE_NEU=1 verwirft ein nach einem Fehlschlag neu gestarteter
   Arbeiter nur Prüfbetriebe von FRÜHEREN Läufen, nicht die eben angelegten. */
process.env.CENTRIC_LIVE_LAUFSTART ||= new Date().toISOString();

export default defineConfig({
  testDir: ".",
  testMatch: "**/*.live.mjs",
  outputDir: path.join(AUSGABE, "artefakte"),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 20 * 60_000,
  reporter: [["list"]],
  use: {
    baseURL: BASIS,
    headless: true,
    serviceWorkers: "block",
    reducedMotion: "reduce",
    locale: "de-DE",
    timezoneId: "Europe/Berlin",
    /* Keine Spuren/Videos: das Anmeldefeld trüge den Zugangscode. Bilder macht die Suite selbst, erst nach der Anmeldung. */
    trace: "off",
    video: "off",
    screenshot: "off",
    acceptDownloads: true,
  },
  projects: [{ name: "chromium-live", use: { browserName: "chromium" } }],
});
