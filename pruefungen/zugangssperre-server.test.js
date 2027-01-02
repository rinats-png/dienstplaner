/* ==========================================================================
   ZUGANGSSPERRE GEGEN DEN ECHTEN SERVER (BL-K1-15, Opus-Review B5)

   Die Erfolgskontrolle der Auslieferungsvorlage (werkzeug/ausliefern/ausliefern.sh.vorlage) wertet zwei Dinge aus: Logzeilen des Servers
   (SPERRMUSTER) und die Antwort von /gesund?detail=1 (SPERR_JS, im Container mit node -e). Die anderen Tests prüfen beides gegen Attrappen
   und Zeichenketten. Hier läuft beides gegen `node server.mjs` auf Loopback mit Wegwerf-Verzeichnissen (keine Produktivdaten, kein
   externes Netz): Normalzustand (mehrere Starts) und ein echter geschlossener Zustand (unlesbarer Höchststand-Spiegel: Rücksprung-Sperre).

   Geprüft wird die Vorlage selbst (Konstanten per Text herausgelöst), nicht eine Kopie. Mit SPERR_SERVERWURZEL=<Verzeichnis> läuft derselbe
   Test gegen einen anderen Quellstand (z. B. einen Auszug des Kandidaten 09b7ec13 ohne das Feld zugangssperre: Rückfallweg über die Prüftexte).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serverStarten } from "./hilfen/port.mjs";

const HIER = path.dirname(fileURLToPath(import.meta.url));
const WURZEL = path.resolve(HIER, "..");
const SERVERWURZEL = process.env.SPERR_SERVERWURZEL ? path.resolve(process.env.SPERR_SERVERWURZEL) : WURZEL;
const PFEFFER = "pfeffer-nur-zum-pruefen-zugangssperre-server-0123456789";
const SPERRZEILEN = /ALARM Widerrufstand|FEHLER Widerrufstand|WARNUNG Widerrufstand|FEHLER Rücksprung|WARNUNG Rücksprungprüfung|WARNUNG Widerrufbuch|WARNUNG Konto-Widerrufbuch|FEHLER Löschbuch/;

let SPERR_JS, SPERRMUSTER, daten;

const konstante = (text, name) => {
  const m = new RegExp(`^readonly ${name}='(.*)'$`, "m").exec(text);
  if (!m) throw new Error(`Konstante ${name} fehlt in der Vorlage`);
  return m[1];
};

/** Wie im Container: node -e <SPERR_JS> mit PORT. */
const sperrAbfrage = (port) => new Promise((ok) =>
  execFile(process.execPath, ["-e", SPERR_JS], { env: { ...process.env, PORT: String(port) }, timeout: 30_000 },
    (_f, aus) => ok(String(aus).trim().split("\n").pop())));

const umgebung = (d, dist) => ({ CENTRIC_STATIK: dist, CENTRIC_DATEN: path.join(d, "data"), CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER,
  NODE_ENV: "production", CENTRIC_AUFRAEUMEN: "aus", CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_UEBERWACHUNG: "aus", CENTRIC_ZUSTAND: path.join(d, "zustand"),
  CENTRIC_VERTRAUTE_PROXYS: undefined, CENTRIC_ADMIN: undefined, CENTRIC_TEILSPEICHERUNG: undefined, CENTRIC_IMPORT_AKTIV: undefined,
  CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: undefined, CENTRIC_LOESCHBUCH: undefined });

async function lauf(d, dist) {
  const s = await serverStarten({ cwd: SERVERWURZEL, env: umgebung(d, dist), wartenMs: 30_000 });
  // die Startprüfungen laufen vor server.listen; die laufende Prüfung (Takt) soll nicht stören: kurz warten, dann lesen
  await new Promise((r) => setTimeout(r, 500));
  const ergebnis = { log: s.log(), abfrage: await sperrAbfrage(s.port), detail: await fetch(`${s.basis}/gesund?detail=1`).then((r) => r.json()) };
  const ende = new Promise((r) => s.kind.once("exit", r));
  s.kind.kill("SIGTERM");
  await ende;
  return ergebnis;
}

beforeAll(async () => {
  const vorlage = await readFile(path.join(WURZEL, "werkzeug/ausliefern/ausliefern.sh.vorlage"), "utf8");
  SPERR_JS = konstante(vorlage, "SPERR_JS");
  SPERRMUSTER = new RegExp(konstante(vorlage, "SPERRMUSTER"));
});
afterAll(async () => { if (daten) await rm(daten, { recursive: true, force: true }); });

describe(`Zugangssperre gegen den echten Server (${SERVERWURZEL === WURZEL ? "dieser Zweig" : SERVERWURZEL})`, () => {
  it("Normalzustand (erster und zweiter Start, Bücher ohne Einträge): kein Logtreffer, Detail ZUGANG OFFEN", async () => {
    daten = await mkdtemp(path.join(tmpdir(), "centric-sperre-server-"));
    const dist = path.join(daten, "dist");
    await mkdir(dist); await writeFile(path.join(dist, "index.html"), "<!doctype html>");
    await mkdir(path.join(daten, "data")); await mkdir(path.join(daten, "zustand"));
    for (const start of [1, 2]) {
      const e = await lauf(daten, dist);
      expect(e.log, `Start ${start}`).toMatch(/läuft auf Port/);
      expect(e.log.split("\n").filter((z) => SPERRMUSTER.test(z)), `Start ${start}: Logzeilen mit SPERRMUSTER`).toEqual([]);
      expect(e.log, `Start ${start}: keine ALARM/FEHLER/WARNUNG-Zeile der Zugangsbücher`).not.toMatch(SPERRZEILEN);
      expect(e.abfrage, `Start ${start}: Auswertung im Container`).toBe("ZUGANG OFFEN");
      expect(e.detail.pruefungen.widerrufbuch.stufe).toBe("ok");
      expect(e.detail.pruefungen.kontowiderrufbuch.stufe).toBe("ok");
    }
  }, 90_000);

  it("geschlossener Zustand (Höchststand-Spiegel unlesbar = Rücksprung-Sperre): Logzeile trifft das Muster, Detail ZUGANG GESCHLOSSEN", async () => {
    const dist = path.join(daten, "dist");
    await writeFile(path.join(daten, "zustand", "widerrufstand-hoechststand.json"), "{kaputt");
    const e = await lauf(daten, dist);
    const treffer = e.log.split("\n").filter((z) => SPERRMUSTER.test(z));
    expect(treffer.length, `Log:\n${e.log}`).toBeGreaterThan(0);
    expect(treffer.join("\n")).toMatch(/ALARM Widerrufstand: Rücksprung erkannt/);
    expect(e.abfrage).toMatch(/^ZUGANG GESCHLOSSEN/);
    // das Detail zeigt den Zustand auf beiden Wegen: neues Feld (falls vorhanden) und Prüftext der Bücher (Rückfallweg)
    if (e.detail.zugangssperre) expect(e.detail.zugangssperre).toMatchObject({ geschlossen: true, arten: ["ruecksprung"] });
    expect(e.detail.pruefungen.widerrufbuch.text).toMatch(/Rücksprung des Widerrufstands/);
    expect(e.detail.stufe).not.toBe("ok");
  }, 90_000);
});
