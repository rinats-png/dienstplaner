/* ==========================================================================
   PRÜFZUSTAND DER IST-ZEIT (P8, 14.12.2026)

   - Neu geschrieben trägt jede Ist-Zeit `pruefstand`: automatisch aus den
     Stempeln übernommen, durch eine Person bestätigt oder zur Prüfung.
   - Alteinträge ohne das Feld werden gelesen und gerechnet wie bisher und
     nicht nachträglich gedeutet.
   - Monatsabschluss, Prüfhinweis und Export-Rückfrage zählen dieselben Prüffälle.
   - „Automatisch“ ändert keine Summe.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PRUEFSTAND, pruefstandVon, istPrueffall, bestaetigtText, AUTOMATISCH_TEXT } from "../server/lib/pruefstand.mjs";
import { istZeitFuer, pruefHinweis, exportWarnung, erfassungenZurPruefung } from "../src/istdaten.js";
import { offenePunkte } from "../server/lib/monatsabschluss.mjs";
import { einsatzUebersicht } from "../server/lib/einsatz-uebersicht.mjs";
import { regelHinweise } from "../server/lib/zeitregeln.mjs";

const TAG = "2026-11-10", NACH = "2026-11-11", VOR = "2026-11-09";
const F = { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 0 };
const P = { id: "a1" };
const ALT = { start: "06:00", ende: "15:00", bestaetigt: true, grund: "" };
const AUTO = { ...ALT, pruefstand: PRUEFSTAND.AUTOMATISCH };

describe("eine Definition der Zustände", () => {
  it("gespeicherte und belegte Zustände; Alteintrag bleibt ohne Angabe", () => {
    expect(pruefstandVon(undefined)).toBe(null);
    expect(pruefstandVon(AUTO)).toBe("automatisch");
    expect(pruefstandVon(ALT)).toBe("ohne_angabe");
    expect(pruefstandVon({ ...ALT, pruefstand: "person" })).toBe("person");
    expect(pruefstandVon({ ...ALT, korrigiert: true })).toBe("person");
    expect(pruefstandVon({ ...AUTO, korrigiert: true })).toBe("person");
    expect(pruefstandVon({ ...ALT, selbstauskunft: { status: "genehmigt" } })).toBe("person");
    expect(pruefstandVon({ ...ALT, bestaetigt: false, grund: "LANGER_DIENST: 13" })).toBe("zur_pruefung");
    expect(pruefstandVon({ start: "06:00", ende: "14:00" })).toBe("zur_pruefung");           // ohne `bestaetigt`
    expect(pruefstandVon({ bestaetigt: false, selbstauskunft: { status: "offen" } })).toBe("beantragt");
    expect(pruefstandVon({ bestaetigt: false, selbstauskunft: { status: "abgelehnt" } })).toBe("nicht_uebernommen");
    /* Die Marke allein macht nichts gültig. */
    expect(pruefstandVon({ ...ALT, bestaetigt: false, pruefstand: "person" })).toBe("zur_pruefung");
    expect([bestaetigtText(AUTO), bestaetigtText(ALT), bestaetigtText({ bestaetigt: false })])
      .toEqual([AUTOMATISCH_TEXT, "bestätigt", "nicht bestätigt"]);
  });

  it("die Rechnung ist mit und ohne Zustand gleich", () => {
    for (const zusatz of [{}, { pruefstand: "automatisch" }, { pruefstand: "person" }]) {
      const m = { personen: [P], dienstarten: [F], erfassung: { [`a1|${TAG}`]: { ...ALT, ...zusatz } } };
      expect(istZeitFuer(m, P, TAG, F)).toEqual({ std: 9, erfasst: true, abweichung: 1 });
    }
  });

  it("Ruhezeit: eine automatisch übernommene Ist-Zeit des Vortags zählt wie ein Alteintrag", () => {
    const h = (e) => regelHinweise({ personen: [P], erfassung: { [`a1|${VOR}`]: e } }, "a1", TAG, { start: "06:00", ende: "14:00", pause: 30 })
      .filter((x) => x.code === "RUHEZEIT").length;
    const spaet = { start: "14:00", ende: "23:00", bestaetigt: true, grund: "" };
    expect([h(spaet), h({ ...spaet, pruefstand: "automatisch" })]).toEqual([1, 1]);
  });

  it("Abschluss, Prüfhinweis und Export-Rückfrage zählen dieselben Prüffälle — auch ohne das Feld `bestaetigt`", () => {
    const erfassung = {
      [`a1|2026-11-02`]: AUTO, [`a1|2026-11-03`]: ALT,
      [`a1|2026-11-04`]: { ...ALT, bestaetigt: false, grund: "LANGER_DIENST: 13 Stunden" },
      [`a1|2026-11-05`]: { start: "06:00", ende: "14:00" },
      [`a1|2026-11-06`]: { ...ALT, bestaetigt: false },
      [`a1|2026-11-09`]: { bestaetigt: false, selbstauskunft: { status: "abgelehnt" } },
    };
    const m = { personen: [P], dienstarten: [F], erfassung, einstempeln: {} };
    expect(Object.values(erfassung).filter(istPrueffall)).toHaveLength(3);
    expect(offenePunkte(m, "2026-11").zurPruefung).toBe(3);
    expect(pruefHinweis(m, "2026-11").faelle.map((f) => f.datum)).toEqual(["2026-11-04", "2026-11-05", "2026-11-06"]);
    expect(exportWarnung(m, "2026-11")).toContain("2026-11-05");
    /* Zum Bestätigen wird weiter nur angeboten, was die Stempeluhr zur Prüfung gestellt hat. */
    expect(erfassungenZurPruefung(m, "2026-11").map((f) => f.datum)).toEqual(["2026-11-04"]);
    /* Automatisch Übernommenes ist kein Prüffall: Abschluss und Export wie bisher. */
    const nurGueltig = { ...m, erfassung: { [`a1|2026-11-02`]: AUTO, [`a1|2026-11-03`]: ALT } };
    expect(offenePunkte(nurGueltig, "2026-11").zurPruefung).toBe(0);
    expect(exportWarnung(nurGueltig, "2026-11")).toBe(null);
  });

  it("Einsatzübersicht kennzeichnet nur automatisch Übernommenes; ein Alteintrag sieht aus wie bisher", () => {
    const m = { personen: [P], dienstarten: [F], einstempeln: {}, abweichungen: {}, abwesenheiten: [], einstellungen: {},
      erfassung: { [`a1|${TAG}`]: AUTO, [`a1|${VOR}`]: ALT } };
    const [alt, auto] = einsatzUebersicht(m, P, "2026-11").einsaetze;
    expect(auto).toMatchObject({ tag: TAG, bestaetigt: true, pruefstand: "automatisch" });
    expect(alt).toMatchObject({ tag: VOR, bestaetigt: true });
    expect("pruefstand" in JSON.parse(JSON.stringify(alt))).toBe(false);
  });
});

/* ---------------------------------------------------------------- Server -- */

const WIRT = "127.0.0.1:3000";
const RAUM = "p8-pruefstand";
let wurzel, laden, daten, kontoSchreiben, ablageSchluessel, B, nr = 0;
const T = {};

/* Berliner Winterzeit: UTC + 1. */
const uhr = (tag, zeit) => vi.setSystemTime(new Date(`${tag}T${zeit}:00+01:00`));

const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.32.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const CODES = { leitung: ["P8PR-0001-LEIT", "l1"], subplaner: ["P8PR-0002-SUBP", "s1"], a1: ["P8PR-0003-AAAA", "a1"], a2: ["P8PR-0004-BBBB", "a2"] };
/** Neu anmelden: Die Uhr wird je Schritt weitergestellt, eine Sitzung überdauert das nicht. */
async function anmelden(wer) {
  const a = await anfrage("anmelden", { rumpf: { zugangscode: CODES[wer][0] } });
  expect(a.token, a.roh).toBeTruthy();
  T[wer] = a.token;
  return a.token;
}
const stempeln = async (wer, tag, zeit, art) => {
  uhr(tag, zeit);
  const r = await anfrage("stempeln", { token: await anmelden(wer), rumpf: { art, datum: tag } });
  expect(r.status, r.roh).toBe(200);
  return r;
};
const gespeichert = async () => (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0];
const person = (id, rolle) => ({ id, vorname: "V", nachname: id.toUpperCase(), rolle, bereich: "e1", eintritt: "2020-01-01",
  wochenstunden: 39, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });                                 // zeit-ok: feste Uhr der Prüfung
  uhr(VOR, "05:00");
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p8-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [{ id: "m1", name: "Haus",
    einheiten: [{ id: "e1", name: "WB 1" }], dienstarten: [F],
    personen: [person("l1", "leitung"), person("s1", "subplaner"), person("a1", "mitarbeiter"), person("a2", "mitarbeiter")],
    abweichungen: { [`a1|${VOR}`]: "F", [`a1|${TAG}`]: "F", [`a2|${VOR}`]: "F" }, abwesenheiten: [],
    /* Alteintrag ohne Zustand. */
    erfassung: { [`a2|2026-11-02`]: { ...ALT } }, einstempeln: {}, einstellungen: {} }] }, { durch: "Pruefung" });
  for (const [wer, [code, pid]] of Object.entries(CODES)) {
    await kontoSchreiben(laden(), ablageSchluessel(code), { name: `Probe ${wer}`, bestand: RAUM,
      rolle: wer === "a1" || wer === "a2" ? "mitarbeiter" : wer, person: pid, betrieb: 0, mandantId: "m1", angelegt: "2026-01-01T00:00:00.000Z" });
  }
});
afterAll(async () => { vi.useRealTimers(); await rm(wurzel, { recursive: true, force: true }); });

describe("Schreibwege setzen den Zustand, Gespeichertes bleibt", () => {
  it("Stempeluhr: ohne Prüfanlass „automatisch“, sonst „zur Prüfung“; der Alteintrag bleibt ohne Feld", async () => {
    await stempeln("a1", VOR, "06:00", "start");
    const r = await stempeln("a1", VOR, "14:00", "ende");
    expect(r.erfassung).toEqual({ start: "06:00", ende: "14:00", bestaetigt: true, grund: "", pruefstand: "automatisch" });
    /* Ungeplant (an TAG+1 ist für a1 nichts geplant). */
    await stempeln("a1", NACH, "08:00", "start");
    await stempeln("a1", NACH, "12:00", "ende");
    const m = await gespeichert();
    expect(m.erfassung[`a1|${VOR}`].pruefstand).toBe("automatisch");
    expect(m.erfassung[`a1|${NACH}`]).toMatchObject({ bestaetigt: false, ungeplant: true, pruefstand: "zur_pruefung" });
    expect(m.erfassung["a2|2026-11-02"]).toEqual(ALT);
  });

  it("Lesen und unverändert Speichern geht durch; der Zustand eines gestempelten Tages ändert sich nicht über das Speichern", async () => {
    uhr(NACH, "13:00");
    const sv = await anfrage("bestand", { methode: "GET", token: await anmelden("subplaner") });
    expect(sv.bestand.mandanten[0].erfassung[`a1|${VOR}`].pruefstand, sv.roh).toBe("automatisch");
    await anmelden("leitung");
    const speichern = async (aendern) => {
      const g = await anfrage("bestand", { methode: "GET", token: T.leitung });
      const b = JSON.parse(JSON.stringify(g.bestand));
      aendern(b.mandanten[0].erfassung[`a1|${VOR}`]);
      return anfrage("bestand", { methode: "PUT", token: T.leitung, rumpf: { bestand: b, etag: g.etag, durch: "Test" } });
    };
    const gleich = await speichern(() => {});
    expect(gleich.status, gleich.roh).toBe(200);
    for (const aendern of [(e) => { e.pruefstand = "person"; }, (e) => { delete e.pruefstand; }]) {
      const w = await speichern(aendern);
      expect([w.status, w.code], w.roh).toEqual([403, "STEMPEL_UNVERAENDERLICH"]);
    }
    const m = await gespeichert();
    expect(m.erfassung[`a1|${VOR}`].pruefstand).toBe("automatisch");
    expect(m.erfassung["a2|2026-11-02"]).toEqual(ALT);
  });

  it("Korrektur der Leitung: „durch eine Person bestätigt“", async () => {
    uhr(NACH, "14:00");
    const r = await anfrage("stempel-korrektur", { token: await anmelden("leitung"),
      rumpf: { personId: "a1", datum: VOR, start: "06:00", ende: "14:30", grund: "Übergabe dauerte länger" } });
    expect(r.status, r.roh).toBe(200);
    expect((await gespeichert()).erfassung[`a1|${VOR}`]).toMatchObject({ bestaetigt: true, korrigiert: true, pruefstand: "person" });
  });

  it("Selbstauskunft: beantragt ohne Zustand „gilt“, nach der Freigabe „durch eine Person bestätigt“", async () => {
    uhr(NACH, "15:00");
    const a = await anfrage("zeit-bestaetigen", { token: await anmelden("a2"), rumpf: { datum: VOR, start: null, ende: null, grund: "" } });
    expect(a.status, a.roh).toBe(200);
    expect(pruefstandVon((await gespeichert()).erfassung[`a2|${VOR}`])).toBe("beantragt");
    const antragId = (await gespeichert()).erfassung[`a2|${VOR}`].selbstauskunft.id;
    const e = await anfrage("selbstauskunft-entscheiden", { token: await anmelden("leitung"),
      rumpf: { personId: "a2", datum: VOR, antragId, entscheidung: "genehmigt", begruendung: "" } });
    expect(e.status, e.roh).toBe(200);
    expect((await gespeichert()).erfassung[`a2|${VOR}`]).toMatchObject({ bestaetigt: true, pruefstand: "person" });
  });

  it("Offline-Nachzügler: spät eingegangen ist „zur Prüfung“, nicht „automatisch“", async () => {
    uhr(TAG, "20:00");
    const token = await anmelden("a1");
    const ereignis = (art, zeit, n) => ({ art, datum: TAG, clientEventId: `00000000-0000-4000-8000-00000000000${n}`,
      erfasstAm: new Date(`${TAG}T${zeit}:00+01:00`).toISOString(), gesendetAm: new Date().toISOString() });
    for (const [art, zeit, n] of [["start", "06:00", 1], ["ende", "14:00", 2]]) {
      const r = await anfrage("stempeln", { token, rumpf: ereignis(art, zeit, n) });
      expect(r.status, r.roh).toBe(200);
    }
    expect((await gespeichert()).erfassung[`a1|${TAG}`]).toMatchObject({ bestaetigt: false, pruefstand: "zur_pruefung" });
  });
});
