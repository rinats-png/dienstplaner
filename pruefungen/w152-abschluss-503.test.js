/* ==========================================================================
   W152: Monatsabschluss bekommt unter Stempellast 503 (docs/acc45/TEILPUT-STUFE2.md Abschnitt 11)

   Steht der Abschluss länger als SPERRE_ZEITGRENZE_MS (15 s) in der Reihe der Raumsperre, antwortet der Server 503
   SPEICHERN_BELEGT. Hier festgehalten:
   1. Server, alle drei Wege (voll, Stufe a, Stufe b): Die Sperre hält ein anderer länger als die Zeitgrenze.
      - Die Antwort ist 503 SPEICHERN_BELEGT mit Retry-After.
      - Es wird nichts geschrieben: jede Datei des Raums ist wörtlich wie vorher, der Monat bleibt offen.
      - Die Wiederholung nach der Freigabe schließt den Monat genau einmal ab (200, eine Revision).
   2. Oberfläche (src/app/aktionen/plan.js): Bei 503 SPEICHERN_BELEGT sagt die Meldung ausdrücklich, dass der Monat NICHT
      abgeschlossen ist, nichts geändert wurde und wann es sich lohnt, es noch einmal zu versuchen. Das gilt auch nach der
      Rückfrage „trotz Prüffällen“. Andere Fehler zeigen unverändert den Text des Servers.
   Aufruf: npx vitest run pruefungen/w152-abschluss-503.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 });

const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, B, RS, sitzungAnlegen, dateiname;
let nr = 0;
const anfrage = async (pfad, { rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
    "x-forwarded-for": `10.152.${Math.floor(nr / 250) % 250}.${nr % 250}`, authorization: `Bearer ${token}` };
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: "POST", headers: kopf, body: JSON.stringify(rumpf || {}) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, retryAfter: a.headers.get("retry-after"), roh: text, ...d };
};

const MONAT = "2026-03";
const person = (id, pnr, rolle) => ({ id, vorname: "V", nachname: id.toUpperCase(), rolle, bereich: "e1", status: "aktiv",
  geburtstag: "1985-01-01", wochenstunden: 39, eintritt: "2024-01-01", personalnummer: pnr, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
function betrieb() {
  const abweichungen = {}, einstempeln = {}, erfassung = {};
  for (const mon of ["2025-12", "2026-01", "2026-02", "2026-03", "2026-04"]) {
    const t = `${mon}-10`;
    abweichungen[`a1|${t}`] = "F";
    einstempeln[`a1|${t}`] = { start: "06:00", startAm: `${t}T05:00:00.000Z`, ortStart: "Ohne Standortfreigabe erfasst", innerhalbStart: null,
      geprueftStart: false, ende: "14:00", endeAm: `${t}T13:00:00.000Z`, ortEnde: "Ohne Standortfreigabe erfasst", innerhalbEnde: null, geprueftEnde: false };
    erfassung[`a1|${t}`] = { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" };
  }
  return { id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB 1" }], einstellungen: { ruhezeit: 11 },
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
    personen: [person("l1", "9001", "leitung"), person("a1", "1001", "mitarbeiter")],
    abweichungen, abwesenheiten: [], erfassung, einstempeln, anfragen: [], nachrichten: [], monatsabschluss: {} };
}
const WEGE = {
  voll: {},
  stufeA: { CENTRIC_ABSCHLUSS_SEGMENTWEISE: "true" },
  stufeB: { CENTRIC_ABSCHLUSS_SEGMENTWEISE: "true", CENTRIC_ABSCHLUSS_OHNE_SPERRE: "true" },
};
const SCHALTER = ["CENTRIC_ABSCHLUSS_SEGMENTWEISE", "CENTRIC_ABSCHLUSS_OHNE_SPERRE"];
const schalten = (werte = {}) => { for (const k of SCHALTER) { if (k in werte) process.env[k] = werte[k]; else delete process.env[k]; } };

/** Alle Dateien eines Raums wörtlich (Kern, Scherben, Vermerke, Zeiger, Journal). */
async function roh(raum) {
  const verz = path.join(wurzel, "centric");
  const praefixe = [`scherbe:${raum}:`, `stand:${raum}:`, `kern:${raum}`, `journal:${raum}`].map((p) => dateiname(p).slice(0, -".json".length));
  const aus = {};
  for (const n of (await readdir(verz)).sort())
    if (praefixe.some((p) => n.startsWith(p))) aus[n] = await readFile(path.join(verz, n), "utf8");
  return aus;
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w152-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const ablage = await import("../server/lib/ablage.mjs");
  dateiname = ablage.dateiname;
  laden = () => ablage.getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  RS = await import("../server/lib/raumsperre.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-05T09:00:00Z"));
});
afterAll(async () => { schalten(); vi.useRealTimers(); if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

describe("W152 Server: 503 nach der Zeitgrenze der Raumsperre schreibt nichts, die Wiederholung schließt genau einmal ab", () => {
  it("voll, Stufe a, Stufe b", async () => {
    const faelle = [];
    for (const weg of Object.keys(WEGE)) {
      const raum = `w152-${weg}`;
      await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [betrieb()] }, { durch: "Pruefung" });
      const token = (await sitzungAnlegen({ bestand: raum, name: "V l1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", einheit: null },
        24 * 3600 * 1000)).token;
      faelle.push({ weg, raum, token, vorher: await roh(raum) });
    }
    expect(RS.SPERRE_ZEITGRENZE_MS).toBe(15_000);
    /* Ein anderer hält jede Sperre länger als die Zeitgrenze (wie 50 Stempel auf dem vollen Weg). */
    let loslassen;
    const halt = new Promise((r) => { loslassen = r; });
    const gehalten = faelle.map((f) => RS.unterRaumsperre(f.raum, () => halt));
    /* Nacheinander gestartet (Schalter gelten je Anfrage beim Lesen); jede Anfrage steht dann in ihrer Reihe. */
    const laufend = [];
    for (const f of faelle) {
      schalten(WEGE[f.weg]);
      laufend.push(anfrage("monatsabschluss", { token: f.token, rumpf: { aktion: "abschliessen", monat: MONAT, trotzPrueffaellen: true } }));
      await new Promise((r) => setTimeout(r, 200));
    }
    const antworten = await Promise.all(laufend);
    loslassen();
    await Promise.all(gehalten);
    for (const [i, f] of faelle.entries()) {
      const a = antworten[i];
      expect(a.status, `${f.weg}: ${a.roh}`).toBe(503);
      expect(a.code, f.weg).toBe("SPEICHERN_BELEGT");
      expect(a.retryAfter, f.weg).toBe("5");
      expect(a.ok, f.weg).not.toBe(true);
      expect(await roh(f.raum), `${f.weg}: Platte verändert`).toEqual(f.vorher);
      expect(((await B.bestandLesen(laden(), f.raum)).bestand.mandanten[0].monatsabschluss || {})[MONAT], f.weg).toBeUndefined();
    }
    for (const f of faelle) {
      schalten(WEGE[f.weg]);
      const w = await anfrage("monatsabschluss", { token: f.token, rumpf: { aktion: "abschliessen", monat: MONAT, trotzPrueffaellen: true } });
      expect(w.status, `${f.weg}: ${w.roh}`).toBe(200);
      const e = (await B.bestandLesen(laden(), f.raum)).bestand.mandanten[0].monatsabschluss[MONAT];
      expect(e.abgeschlossen, f.weg).toBe(true);
      expect(e.revision, f.weg).toBe(1);
      expect(e.verlauf.filter((v) => v.art === "abschluss").length, f.weg).toBe(1);
    }
    schalten();
  });
});

describe("W152 Oberfläche: ehrliche Meldung bei 503 SPEICHERN_BELEGT", () => {
  const BELEGT = "Der Monat ist nicht abgeschlossen: Gerade wird sehr viel gespeichert (etwa viele Stempel zum Schichtwechsel). "
    + "Es wurde nichts geändert. Bitte in ein bis zwei Minuten noch einmal abschließen.";
  const fehler = (text, code) => Object.assign(new Error(text), { code });
  const mitAntworten = async (antworten, arbeit) => {
    vi.resetModules();
    vi.doMock("../src/speicher.js", async (original) => ({ ...(await original()),
      monatsabschluss: async () => { const x = antworten.shift(); if (x instanceof Error) throw x; return x; } }));
    const altWindow = globalThis.window;
    try {
      const { aktionenPlan } = await import("../src/app/aktionen/plan.js");
      /* Erst nach dem Laden: Die Rückfrage „trotz Prüffällen“ wird bejaht. */
      globalThis.window = { confirm: () => true };
      const meldungen = [];
      const k = { melde: (t) => meldungen.push(t), upd: () => {}, serverstandNachladen: async () => {}, sitz: { person: { id: "l1" } } };
      return await arbeit(aktionenPlan(k), meldungen);
    } finally {
      vi.doUnmock("../src/speicher.js"); vi.resetModules();
      if (altWindow === undefined) delete globalThis.window; else globalThis.window = altWindow;
    }
  };
  const SERVER_TEXT = "Es wurde nichts gespeichert. Bitte in einigen Sekunden noch einmal versuchen.";

  it("direkt: Monat nicht abgeschlossen, nichts geändert, später noch einmal", async () => {
    await mitAntworten([fehler(SERVER_TEXT, "SPEICHERN_BELEGT")], async (akt, meldungen) => {
      expect(await akt.monatAbschliessen(MONAT)).toBe(false);
      expect(meldungen).toEqual([BELEGT]);
    });
  });
  it("nach der Rückfrage „trotz Prüffällen“ ebenso", async () => {
    await mitAntworten([fehler("2 offene Prüffälle. Trotzdem abschließen?", "ABSCHLUSS_PRUEFFAELLE"), fehler(SERVER_TEXT, "SPEICHERN_BELEGT")],
      async (akt, meldungen) => {
        expect(await akt.monatAbschliessen(MONAT)).toBe(false);
        expect(meldungen).toEqual([BELEGT]);
      });
  });
  it("andere Fehler: unverändert der Text des Servers", async () => {
    await mitAntworten([fehler("Keine Schreibberechtigung.", null)], async (akt, meldungen) => {
      expect(await akt.monatAbschliessen(MONAT)).toBe(false);
      expect(meldungen).toEqual(["Keine Schreibberechtigung."]);
    });
  });
});
