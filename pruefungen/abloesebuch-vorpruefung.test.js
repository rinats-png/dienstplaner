/* ==========================================================================
   Vorprüfung vor CENTRIC_ABLOESEBUCH=true und dem Verlustweg (nur lesend)

   Mit gesetztem Schalter antwortet jede Anmeldung mit zweitem Faktor 503, wenn das Ablösebuch nicht prüfbar ist.
   Die Vorprüfung beantwortet VOR dem Einschalten, ob es prüfbar wäre: gebunden (NODE_ENV), Statusvariable, Statusdatei,
   Kopie der letzten Buchsicherung ohne Rücksprung — und für den Verlustweg zusätzlich der Sicherungsnachweis.
   Sie schreibt nichts (auch nicht den Höchststand der Bücher). Echte Dateiablage im Temp-Verzeichnis, synthetisch.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { mkdtemp, rm, mkdir, copyFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

let wurzel, zustand, laden, KB, WS, H, hilfe;
const PROD = () => ({ ...process.env, NODE_ENV: "production" });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-vorpr-"));
  zustand = `${wurzel}-zustand`;
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-vorpruefung-0123456789abcdef";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  KB = await import("../server/lib/kontowiderrufbuch.mjs");
  WS = await import("../server/lib/widerrufbuchsicherung.mjs");
  H = await import("./hilfen/abloesebuch-wirksam.mjs");
});
afterAll(async () => { for (const d of [wurzel, zustand]) await rm(d, { recursive: true, force: true }); });
beforeEach(async () => { if (hilfe) { await hilfe.aufraeumen(); hilfe = null; } delete process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS; });

const punkt = (e, id) => e.punkte.find((p) => p.id === id);

describe("Vorprüfung Ablösebuch und Verlustweg", () => {
  it("ohne Statusvariable: nicht bereit, mit Grund je Punkt", async () => {
    const e = await WS.abloesebuchVorpruefung({ env: PROD() });
    expect(e.abloesebuchBereit).toBe(false);
    expect(e.verlustwegBereit).toBe(false);
    expect(punkt(e, "status-variable").ok).toBe(false);
    expect(punkt(e, "gebunden").ok).toBe(true);
  });

  it("außerhalb der Auslieferung (NODE_ENV) ist das Buch nicht gebunden", async () => {
    hilfe = await H.abloesebuchWirksam({ laden, wurzel });
    const e = await WS.abloesebuchVorpruefung({ env: { ...process.env, NODE_ENV: "development" } });
    expect(punkt(e, "gebunden").ok).toBe(false);
    expect(e.abloesebuchBereit).toBe(false);
  });

  it("alles eingerichtet: Ablösebuch und Verlustweg bereit; schreibt weder Höchststand noch Bücher", async () => {
    hilfe = await H.abloesebuchWirksam({ laden, wurzel });
    await KB.abloesungVermerken(laden(), ["faktor|vorpr-a|g:1"], "probe");   // Buch mit Einträgen: Höchststand wäre fällig
    await copyFile(path.join(zustand, KB.KONTOBUCH_DATEI), path.join(hilfe.status, WS.LETZTE_KOPIE, KB.KONTOBUCH_DATEI));
    const vorher = await laden().get(WS.HOECHSTSTAND, { type: "json" });
    const e = await WS.abloesebuchVorpruefung({ env: PROD() });
    expect(e.punkte.filter((p) => !p.ok)).toEqual([]);
    expect(e.abloesebuchBereit).toBe(true);
    expect(e.verlustwegBereit).toBe(true);
    expect(await laden().get(WS.HOECHSTSTAND, { type: "json" })).toEqual(vorher);
    const text = JSON.stringify(e);
    expect(text).not.toContain(wurzel);                      // keine Pfade nach außen
  });

  it("ohne Kopie der letzten Buchsicherung: nicht bereit (der Job muss einmal gelaufen sein)", async () => {
    hilfe = await H.abloesebuchWirksam({ laden, wurzel });
    await rm(path.join(hilfe.status, WS.LETZTE_KOPIE), { recursive: true, force: true });
    const e = await WS.abloesebuchVorpruefung({ env: PROD() });
    expect(punkt(e, "kopie").ok).toBe(false);
    expect(e.abloesebuchBereit).toBe(false);
    expect(e.verlustwegBereit).toBe(false);
  });

  it("Rücksprung des Zustands (Buch kürzer als die letzte Kopie): nicht bereit", async () => {
    hilfe = await H.abloesebuchWirksam({ laden, wurzel });
    const buch = path.join(zustand, KB.KONTOBUCH_DATEI);
    await KB.abloesungVermerken(laden(), ["faktor|vorpr-b|g:1"], "probe");
    const kurz = path.join(wurzel, "kurz.json");
    await copyFile(buch, kurz);
    await KB.abloesungVermerken(laden(), ["faktor|vorpr-c|g:1"], "probe");
    await copyFile(buch, path.join(hilfe.status, WS.LETZTE_KOPIE, KB.KONTOBUCH_DATEI));
    await copyFile(kurz, buch);
    const e = await WS.abloesebuchVorpruefung({ env: PROD() });
    expect(punkt(e, "kopie").ok).toBe(false);
    expect(e.abloesebuchBereit).toBe(false);
  });

  it("Ablösebuch bereit, aber ohne Sicherungsnachweis (Probe fehlt): Verlustweg nicht bereit", async () => {
    hilfe = await H.abloesebuchWirksam({ laden, wurzel });
    await rm(path.join(hilfe.status, WS.PROBE_STATUS_DATEI), { force: true });
    const e = await WS.abloesebuchVorpruefung({ env: PROD() });
    expect(e.abloesebuchBereit).toBe(true);
    expect(e.verlustwegBereit).toBe(false);
    expect(punkt(e, "sicherungsnachweis").ok).toBe(false);
    expect(punkt(e, "sicherungsnachweis").text).toMatch(/probe-fehlt/);
  });

  it("gescheiterter Lauf des Jobs oder veralteter Status: nicht bereit", async () => {
    hilfe = await H.abloesebuchWirksam({ laden, wurzel });
    await writeFile(process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS, JSON.stringify({ art: "widerrufbuch", ergebnis: "fehler",
      schritt: "restic", code: 4, zeit: new Date().toISOString(), /* zeit-ok: Alter des Status relativ zur Systemuhr, kein Tagesdatum */ letzte_erfolgreiche: "2026-01-01T00:00:00Z" }));
    const e = await WS.abloesebuchVorpruefung({ env: PROD() });
    expect(punkt(e, "status").ok).toBe(false);
    expect(e.abloesebuchBereit).toBe(false);
  });

  it("Kommandozeile: Ausgang 3 ohne Einrichtung, keine Pfade in der Ausgabe", async () => {
    const skript = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "werkzeug", "abloesebuch-vorpruefung.mjs");
    const lauf = (extra) => spawnSync(process.execPath, [skript], { encoding: "utf8", timeout: 60000,
      env: { ...process.env, NODE_ENV: "production", CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: "", ...extra } });
    const leer = lauf({});
    expect(leer.status).toBe(3);
    expect(leer.stdout).toMatch(/NEIN .*CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS fehlt/);
    expect(leer.stdout).not.toContain(wurzel);
  });
});
