/* WP-I7/WP-I8-Abnahme (Betreiberentscheidung 2026-11-28): isolierte synthetische Testumgebung des Planers.

   Seit dem Betreiberauftrag 29./30.11.2026 ist PLANER_AN im Code AN; einen Test-Einstieg, Lade-Haken oder eigenen Testbau gibt es nicht
   mehr. Gestartet aus e2e/global-setup.mjs NEBEN dem regulären Testserver: eigener Prozess mit dem unveränderten Produktions-Einstieg
   `node server.mjs` (nur der Uhr-Vorlauf der Suite davor), eigener Port (E2E_PLANER_PORT, Vorgabe Port des Testservers + 1; angesprochen
   über 127.0.0.1, server.mjs bindet wie beim regulären Testserver 0.0.0.0 — nur synthetische Daten, Wegwerf-Zugänge), eigener
   Wegwerf-Datenordner, dieselbe Oberfläche wie der reguläre Testserver (Bau mit vite.config.js aus global-setup.mjs):
   1. (entfallen: eigener Testbau)
   2. Seed (e2e/planer-seed.mjs, Kindprozess): je Viewport-Projekt ein eigener Raum (keine Schreibkonflikte zwischen parallelen Arbeitern)
      mit Betrieb A und B, Zugänge je Rolle; dazu je Projekt ein zweiter Raum mit demselben Seed nur für
      e2e/intelligence-planer-monatswechsel.spec.mjs (planerRaumMonatswechsel, Review #710 B-1: verschiedene Spec-Dateien desselben
      Projekts laufen bei 2 Arbeitern parallel); dazu je Projekt ein dritter Raum OHNE Intelligence-Steuerung nur für
      e2e/intelligence-ki-grundlagen.spec.mjs (planerRaumGrundlagen: die Leitung richtet Frage, Hauptschalter und Pause in der Oberfläche ein;
      keine Aufbau-Übernahme, weil der Planer dort erst nach der Einrichtung rechnet).
   3. Server: node --import e2e/uhr-vorlauf.mjs server.mjs (Produktions-Einstieg, gemeinsame Zeitbasis der Suite).
   4. Je Raum EINE Übernahme über die echten Wege (Leitung A: Vorschlag, eine Einteilung übernommen), damit die Rücknahme-Liste
      etwas zeigt (der Rückgängig-Datensatz ist ein reines Serverfeld; nur die Server-Aktion schreibt ihn).
   Die Zugangscodes gehen nur über PLANER_UMGEBUNG_VAR an die Testprozesse und werden nie ausgegeben. Keine externen Dienste. */
import { spawn, execFileSync } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PORT } from "./umgebung.mjs";
import { UHR_VERSATZ_VAR } from "./zeitbasis.mjs";
import { DATEN_PRAEFIX } from "./planer-freigabe.mjs";
import { PLANER_YM, VERBESSERN_RAUM_PRAEFIX } from "./planer-seed.mjs";
import { TAUSCH_ARTEN } from "./tausch-seed.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PLANER_PORT = Number(process.env.E2E_PLANER_PORT || PORT + 1);
export const PLANER_BASIS = `http://127.0.0.1:${PLANER_PORT}`;
/** Umgebungsvariable mit { basis, raeume: { <Projekt>: { raum, codes } }, raeumeMonatswechsel: …, raeumeGrundlagen: … } für die
    Testprozesse (nie ausgegeben). */
export const PLANER_UMGEBUNG_VAR = "CENTRIC_E2E_PLANER";
/** Raumname je Viewport-Projekt. */
export const planerRaum = (projekt) => `e2e-planer-${String(projekt).toLowerCase().replace(/[^a-z0-9_-]/g, "-")}`;
/** Eigener Raum je Viewport-Projekt für e2e/intelligence-planer-monatswechsel.spec.mjs (Review #710 B-1): die Spec schreibt (Übernahme/
    Rücknahme) und läuft bei 2 Arbeitern parallel zu den übrigen Planer-Specs desselben Projekts — eigener Bestand mit demselben Seed,
    keine gemeinsame Rücknahme-Liste, kein gemeinsamer Vorschlags-Stand. */
export const planerRaumMonatswechsel = (projekt) => `e2e-planer-monat-${String(projekt).toLowerCase().replace(/[^a-z0-9_-]/g, "-")}`;

/** Eigener Raum je Viewport-Projekt für e2e/intelligence-ki-grundlagen.spec.mjs: geseedet OHNE Intelligence-Steuerung (Bedienweg der Leitung,
    docs/acc45/KI-STEUERUNG-BEDIENWEG.md); die Spec schreibt dort und läuft parallel zu den übrigen Planer-Specs desselben Projekts. */
export const planerRaumGrundlagen = (projekt) => `e2e-planer-grund-${String(projekt).toLowerCase().replace(/[^a-z0-9_-]/g, "-")}`;

/** W67 (R13): eigener Raum je Viewport-Projekt für e2e/intelligence-planer-verbessern-uebernahme.spec.mjs (Übernahme und Rücknahme der
    Planverbesserung): geseedet mit der Folge VERBESSERN_FOLGE (Präfix VERBESSERN_RAUM_PRAEFIX), schreibt und läuft parallel zu den übrigen
    Planer-Specs desselben Projekts — nie in deren Raum. In `alle` (Seed mit Steuerung, Aufbau-Übernahme des Planvorschlags wie im Hauptraum). */
export const planerRaumVerbessern = (projekt) => `${VERBESSERN_RAUM_PRAEFIX}${String(projekt).toLowerCase().replace(/[^a-z0-9_-]/g, "-")}`;

/** Die Umgebung im Testprozess (null: nicht gestartet, z. B. Staging-Gate mit fremdem Container). */
export function planerUmgebung(env = process.env) {
  try { const u = JSON.parse(env[PLANER_UMGEBUNG_VAR] || "null"); return u && typeof u === "object" && u.basis && u.raeume ? u : null; } catch { return null; }
}

/** Umgebung des Testservers: nur die genannten Werte; nichts aus dem Aufrufer, das einen Schalter öffnen könnte (Demo, Selbststart …). */
export function planerServerUmgebung({ daten, dist, admin, pfeffer, versatz, basis = process.env }) {
  const env = {};
  for (const k of ["PATH", "Path", "SystemRoot", "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE", "LANG", "TZ"]) if (basis[k] !== undefined) env[k] = basis[k];
  /* Genau die Schalter der Planer-Ausgabe, die eine Probe bewusst prüft (nur mit genau „true“; Lauf über e2e/produktiv-lauf.mjs): der Bericht mit Rang „Wünsche“. */
  for (const k of ["CENTRIC_BERICHT_WUNSCH"]) if (basis[k] === "true") env[k] = "true";
  return { ...env, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(PLANER_PORT), CENTRIC_STATIK: dist, CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien", CENTRIC_ADMIN: admin, CENTRIC_PFEFFER: pfeffer,
    CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1", NODE_ENV: "development", CENTRIC_AUFRAEUMEN: "aus", CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_UEBERWACHUNG: "aus",
    [UHR_VERSATZ_VAR]: String(versatz) };
}

/** Startargumente des Testservers: nur der Uhr-Vorlauf der Suite, dann der unveränderte Produktions-Einstieg server.mjs. */
export const planerServerArgumente = () => ["--import", pathToFileURL(path.join(WURZEL, "e2e", "uhr-vorlauf.mjs")).href, "server.mjs"];

/**
 * Seedet und startet die Testumgebung. Gibt { umgebung, aufraeumen } zurück; legt die Umgebung in process.env[PLANER_UMGEBUNG_VAR].
 * @param {{ projekte: string[], versatz: number, weg: string[], dist: string }} o  weg: Liste der Wegwerfordner (räumt der Aufrufer ab);
 *   dist: der Bau der Oberfläche des regulären Testservers (vite.config.js)
 */
export async function planerTestumgebungStarten({ projekte, versatz, weg, dist }) {
  if (typeof dist !== "string" || !dist) throw new Error("Testumgebung des Planers: Bau der Oberfläche fehlt");
  const daten = await mkdtemp(path.join(tmpdir(), DATEN_PRAEFIX)); weg.push(daten);
  const zufall = () => Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  const admin = "e2e-planer-admin-" + zufall();
  const pfeffer = "e2e-planer-pfeffer-" + zufall();
  const raeume = Object.fromEntries(projekte.map((p) => [p, planerRaum(p)]));
  const raeumeMonat = Object.fromEntries(projekte.map((p) => [p, planerRaumMonatswechsel(p)]));
  const raeumeGrund = Object.fromEntries(projekte.map((p) => [p, planerRaumGrundlagen(p)]));
  const raeumeVerb = Object.fromEntries(projekte.map((p) => [p, planerRaumVerbessern(p)]));
  /** Alle Räume (Seed und Übernahme aus dem Aufbau in jedem): [Bezeichnung für Fehlermeldungen, Raum]. */
  const alle = [...Object.entries(raeume), ...Object.entries(raeumeMonat).map(([p, r]) => [`${p} (Monatswechsel)`, r]), ...Object.entries(raeumeVerb).map(([p, r]) => [`${p} (Verbessern)`, r])];
  const seedEnv = { ...planerServerUmgebung({ daten, dist, admin, pfeffer, versatz }) };
  const geheim = await mkdtemp(path.join(tmpdir(), "centric-e2e-planercodes-")); weg.push(geheim);
  const codedatei = path.join(geheim, "codes.json");
  execFileSync(process.execPath, [path.join(WURZEL, "e2e", "planer-seed.mjs"), codedatei, ...alle.map(([, r]) => r), "--ohne-steuerung", ...Object.values(raeumeGrund)],
    { cwd: WURZEL, env: seedEnv, stdio: "ignore" });
  const codes = JSON.parse(readFileSync(codedatei, "utf8"));
  const srv = spawn(process.execPath, planerServerArgumente(), { cwd: WURZEL, stdio: ["ignore", "ignore", "pipe"],
    env: planerServerUmgebung({ daten, dist, admin, pfeffer, versatz }) });
  let fehlerLog = "";
  srv.stderr.on("data", (d) => { fehlerLog = (fehlerLog + d).slice(-2000); });
  const aufraeumen = () => { try { srv.kill(); } catch { /* schon weg */ } };
  try {
    let da = false;
    for (let i = 0; i < 150 && !da && srv.exitCode === null; i++) {
      try { da = (await fetch(PLANER_BASIS + "/gesund")).ok; } catch { await new Promise((r) => setTimeout(r, 200)); }
    }
    if (!da) throw new Error("Testserver des Planers startet nicht" + (fehlerLog ? `: ${fehlerLog.split("\n").find((z) => /Error|Fehler/.test(z)) || ""}`.slice(0, 200) : ""));
    let xff = 0;
    const j = async (p, body, token) => {
      const a = await fetch(PLANER_BASIS + p, { method: body ? "POST" : "GET",
        headers: { "content-type": "application/json", origin: PLANER_BASIS, "x-forwarded-for": `10.77.250.${++xff % 250}`, ...(token ? { authorization: "Bearer " + token } : {}) },
        body: body ? JSON.stringify(body) : undefined });
      return { s: a.status, d: await a.json().catch(() => ({})) };
    };
    for (const [projekt, raum] of alle) {
      const an = await j("/api/anmelden", { zugangscode: codes[raum].leitung });
      if (!an.d.token) throw new Error(`Anmeldung der Leitung im Raum ${projekt} gescheitert (Status ${an.s})`);
      /* B-4 Schritt 2: der Vorschlag ist ein Auftrag (202 { auftragId }); wie in der E2E-Spec (auftragFertig) bis zum Ende abfragen und nur
         `fertig` mit dem bisherigen Datensatz (201) gelten lassen. */
      const start = await j("/api/planer-vorschlag", { ym: PLANER_YM }, an.d.token);
      if (start.s !== 202 || typeof start.d.auftragId !== "string") throw new Error(`Vorschlag im Raum ${projekt}: Status ${start.s} ${start.d.code || ""}`);
      let a = null;
      for (const bis = Date.now() + 120000; Date.now() < bis;) {
        a = await j(`/api/planer-auftrag/${start.d.auftragId}`, null, an.d.token);
        if ((a.s !== 200 && a.s !== 429) || ["fertig", "fehlgeschlagen", "abgebrochen", "veraltet"].includes(a.d.zustand)) break;
        await new Promise((r) => setTimeout(r, a.s === 429 ? 1000 : 250));
      }
      if (!a || a.s !== 200 || a.d.zustand !== "fertig" || a.d.code !== null || a.d.ergebnisStatus !== 201)
        throw new Error(`Vorschlag im Raum ${projekt}: Auftrag ${a ? `${a.s} ${a.d.zustand || ""} ${a.d.code || ""}` : "ohne Antwort"}`);
      const v = { s: a.d.ergebnisStatus, d: a.d.ergebnis || {} };
      if (v.s !== 201 || !Array.isArray(v.d.eintraege) || !v.d.eintraege.length) throw new Error(`Vorschlag im Raum ${projekt}: Status ${v.s} ${v.d.code || ""}`);
      const u = await j("/api/planer-uebernahme", { vorschlag: v.d.vorschlag, auswahl: [0], bestaetigt: true }, an.d.token);
      if (u.s !== 200 || u.d.geschrieben !== true) throw new Error(`Übernahme im Raum ${projekt}: Status ${u.s} ${u.d.code || ""}`);
      await j("/api/abmelden", {}, an.d.token).catch(() => {});
    }
    const umgebung = { basis: PLANER_BASIS, ym: PLANER_YM, raeume: Object.fromEntries(Object.entries(raeume).map(([p, r]) => [p, { raum: r, codes: codes[r] }])),
      raeumeMonatswechsel: Object.fromEntries(Object.entries(raeumeMonat).map(([p, r]) => [p, { raum: r, codes: codes[r] }])),
      raeumeGrundlagen: Object.fromEntries(Object.entries(raeumeGrund).map(([p, r]) => [p, { raum: r, codes: codes[r] }])),
      raeumeVerbessern: Object.fromEntries(Object.entries(raeumeVerb).map(([p, r]) => [p, { raum: r, codes: codes[r] }])),
      /* Begleiträume „Tauschen und Verschieben“: je Projekt und Art (e2e/tausch-seed.mjs), nur e2e/tauschen-verschieben.spec.mjs. */
      raeumeTausch: Object.fromEntries(Object.entries(raeumeVerb).map(([p, r]) => [p, Object.fromEntries(TAUSCH_ARTEN.map((art) => [art, codes[`${r}-${art}`]]))])) };
    process.env[PLANER_UMGEBUNG_VAR] = JSON.stringify(umgebung);
    return { umgebung, aufraeumen };
  } catch (x) {
    aufraeumen();
    throw x;
  }
}
