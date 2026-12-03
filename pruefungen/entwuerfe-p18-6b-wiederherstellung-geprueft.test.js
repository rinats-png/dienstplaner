/* ==========================================================================
   P18-6 b — Wiederherstellung als neue geprüfte Fassung (ENTSCHEIDUNG-ABSCHLUSS-2026-12-03 §4; Koordinator E-1, M-13)

   Nur für Monate im Entwurfsmodell (mit `veroeffentlichung[ym]`); P2-21 bleibt für das alte Modell unverändert.
   - Die Befunde rechnet daten.mjs einmal, budgetiert und asynchron, vor der Raumsperre (wiederherstellungsPruefung,
     P2-21). Unter der Sperre gehen sie nur bei gleichem Stand als Parameter `befunde` an betriebWiederherstellen
     (M-13: keine zweite, synchrone Prüfung).
   - sperrend = 0: wie bisher eine neue Version `wiederherstellung` als gültiger Plan; die Befunde stehen im
     Verlaufseintrag.
   - sperrend > 0 (E-1): Der Restore wird nicht abgelehnt (Notweg, keine Daten verloren), aber die zurückgespielten
     künftigen Plandaten des Monats kommen als Entwurf (`entwurfAbweichungen`, Herkunft `wiederherstellung`, Basis = der
     heutige veröffentlichte Wert). Der veröffentlichte Plan bleibt der heutige. Veröffentlicht wird nur über den
     normalen Weg; dort gilt der Verstoß als neu und sperrt, bis er behoben ist.
   - Die Leitung sieht die Befunde und einen Hinweis auf die Nacharbeit (`entwurfsmodellPruefung` in der Antwort).
   Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { aufgeloesterMonat, planInhaltHash, pruefeEntwurfsmodell, entwurfZellenHash } from "../server/lib/entwurfsmodell.mjs";
import { betriebWiederherstellen, NACHARBEIT_HINWEIS } from "../server/lib/sicherungen.mjs";
import { veroeffentlichenAktion } from "../server/lib/plan-veroeffentlichen.mjs";
import { wiederherstellungsPruefung } from "../server/lib/schutzdurchsetzung.mjs";

const YM = "2099-05";
const HEUTE = new Date("2099-05-10T10:00:00Z");
const LT = { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" };
const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const URLAUB = [{ id: "w1", personId: "a1", typ: "urlaub", von: "2099-05-20", bis: "2099-05-20", status: "genehmigt" }];
/* Folge F F S frei ab 2099-05-01: am 20. hat a1 frei (Index 19 → „-“), am 18. F. */
const betrieb = (abweichungen, stand, { entwurfsmodell = true } = {}) => {
  const m = { id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" }],
    zyklus: { tage: ["F", "F", "S", "-"] }, anker: "2099-05-01",
    personen: [person("a1"), person("b1"), person("p1", "planer"), person("l1", "leitung")],
    abweichungen, abwesenheiten: URLAUB, erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [],
    einstellungen: entwurfsmodell ? { entwurfsmodell: { aktiv: true, am: "2099-01-01T08:00:00Z", von: "l1" } } : {},
    freigaben: { [YM]: { stand, zeit: "2099-05-01T08:00:00.000Z", durch: null } } };
  if (!entwurfsmodell) return m;
  m.entwurfAbweichungen = {};
  m.entwuerfe = {};
  const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
  m.veroeffentlichung = { [YM]: { version: stand, inhalt, am: "2099-05-01T08:00:00Z", von: "p1", rolle: "planer", art: "veroeffentlichung",
    verlauf: [{ version: stand, art: "veroeffentlichung", am: "2099-05-01T08:00:00Z", von: "p1", inhalt, geaendert: 0 }] } };
  return m;
};
const SICHERUNG = (d) => ({ centric: "sicherung", fassung: 2, umfang: "betrieb", mandantId: "m1", mandant: d });
const spielen = (jetzt, damals, befunde) => {
  const w = betriebWiederherstellen({ version: 9, stand: 1, session: null, mandanten: [jetzt] }, SICHERUNG(damals), LT,
    { marke: "2099-05-10-08-00-00", heute: HEUTE, datenschutz: "aus", ...(befunde ? { befunde } : {}) });
  expect(w.verweigert, w.verweigert).toBeFalsy();
  return w;
};
/* Wie daten.mjs: erst ohne Befunde zusammenstellen, prüfen (budgetiert, asynchron), dann mit den Befunden. */
async function wieDieRoute(jetzt, damals) {
  const roh = spielen(jetzt, damals).bestand.mandanten[0];
  const { bericht } = await wiederherstellungsPruefung(jetzt, roh, "2099-05-10");
  return spielen(jetzt, damals, { sperrend: bericht.sperrend, warnend: bericht.einteilungen - bericht.sperrend });
}

describe("E-1: sperrend = 0 — neue Version `wiederherstellung` als gültiger Plan", () => {
  it("Befunde im Verlaufseintrag und in der Antwort; der Plan gilt", async () => {
    const w = await wieDieRoute(betrieb({}, 5), betrieb({ "b1|2099-05-18": "-" }, 2));
    const m = w.bestand.mandanten[0];
    const v = m.veroeffentlichung[YM];
    expect(v.version).toBe(6);
    expect(v.verlauf.at(-1)).toMatchObject({ art: "wiederherstellung", befunde: { sperrend: 0, warnend: expect.any(Number) } });
    expect(m.abweichungen["b1|2099-05-18"]).toBe("-");
    expect(m.entwurfAbweichungen).toEqual({});
    expect(w.pruefung).toMatchObject({ sperrend: 0, entwurf: 0 });
    expect(pruefeEntwurfsmodell(m)).toBeNull();
  });
});

describe("E-1: sperrend > 0 — zurückgespielte Plandaten als Entwurf, veröffentlicht bleibt der heutige Plan", () => {
  it("Pflicht-Mutation: kein Restore-Abbruch; künftige Zellen als Entwurf mit Herkunft wiederherstellung; keine neue Version", async () => {
    const jetzt = betrieb({}, 5);
    const w = await wieDieRoute(jetzt, betrieb({ "a1|2099-05-20": "F", "b1|2099-05-18": "-" }, 2));
    const m = w.bestand.mandanten[0];
    expect(m.veroeffentlichung[YM]).toEqual(jetzt.veroeffentlichung[YM]);
    expect(m.freigaben[YM]).toEqual(jetzt.freigaben[YM]);
    expect(m.abweichungen).toEqual({});
    expect(m.entwurfAbweichungen).toEqual({
      "a1|2099-05-20": { wert: "F", basis: "-", herkunft: "wiederherstellung", am: HEUTE.toISOString(), von: "l1" },
      "b1|2099-05-18": { wert: "-", basis: "F", herkunft: "wiederherstellung", am: HEUTE.toISOString(), von: "l1" },
    });
    expect(m.entwuerfe[YM]).toEqual({ status: "offen", basisVersion: 5, entwurf: entwurfZellenHash(m, YM), geaendertAm: HEUTE.toISOString(), zurPruefung: null });
    expect(w.pruefung).toEqual({ sperrend: expect.any(Number), warnend: expect.any(Number), entwurf: 2, hinweis: NACHARBEIT_HINWEIS });
    expect(w.pruefung.sperrend).toBeGreaterThan(0);
    expect(NACHARBEIT_HINWEIS).toMatch(/Entwurf/);
    expect(pruefeEntwurfsmodell(m)).toBeNull();
  });
  it("vorhandene Entwurfszellen anderer Tage bleiben; Tage bis heute kommen wie bisher zurück", async () => {
    const jetzt = betrieb({}, 5);
    jetzt.entwurfAbweichungen = { "b1|2099-05-25": { wert: "S", basis: "F", herkunft: "mensch", am: "2099-05-09T08:00:00Z", von: "p1" } };
    jetzt.entwuerfe = { [YM]: { status: "offen", basisVersion: 5, entwurf: entwurfZellenHash(jetzt, YM), geaendertAm: "2099-05-09T08:00:00Z", zurPruefung: null } };
    const w = spielen(jetzt, betrieb({ "a1|2099-05-20": "F", "a1|2099-05-03": "-" }, 2), { sperrend: 1, warnend: 0 });
    const m = w.bestand.mandanten[0];
    expect(Object.keys(m.entwurfAbweichungen).sort()).toEqual(["a1|2099-05-20", "b1|2099-05-25"]);
    expect(m.abweichungen).toEqual({ "a1|2099-05-03": "-" });
    /* Der vergangene Tag ändert den veröffentlichten Inhalt: Version wiederherstellung mit den Befunden, Basis des Entwurfs. */
    expect(m.veroeffentlichung[YM].version).toBe(6);
    expect(m.veroeffentlichung[YM].verlauf.at(-1).befunde).toEqual({ sperrend: 1, warnend: 0 });
    expect(m.entwuerfe[YM].basisVersion).toBe(6);
    expect(pruefeEntwurfsmodell(m)).toBeNull();
  });
  it("altes Modell (ohne veroeffentlichung): P2-21 unverändert, alles kommt zurück", () => {
    const w = spielen(betrieb({}, 5, { entwurfsmodell: false }), betrieb({ "a1|2099-05-20": "F" }, 2, { entwurfsmodell: false }), { sperrend: 1, warnend: 0 });
    const m = w.bestand.mandanten[0];
    expect(m.abweichungen).toEqual({ "a1|2099-05-20": "F" });
    expect("entwurfAbweichungen" in m).toBe(false);
    expect(w.pruefung).toBeUndefined();
  });
  it("mit Befunden, aber ohne Änderung am veröffentlichten Plan: keine Prüfungsangabe", () => {
    expect(spielen(betrieb({}, 5), betrieb({}, 2), { sperrend: 0, warnend: 3 }).pruefung).toBeUndefined();
  });
  it("ohne Befunde (erster Durchgang vor der Prüfung): wie bisher, ohne Feld", () => {
    const w = spielen(betrieb({}, 5), betrieb({ "a1|2099-05-20": "F" }, 2));
    expect(w.bestand.mandanten[0].veroeffentlichung[YM].verlauf.at(-1)).not.toHaveProperty("befunde");
    expect(w.pruefung).toBeUndefined();
  });
  it("Form: befunde nur bei wiederherstellung, mit ganzen Zahlen", () => {
    const m = betrieb({}, 5);
    const v = m.veroeffentlichung[YM];
    const mit = (art, befunde) => ({ ...m, veroeffentlichung: { [YM]: { ...v, art, verlauf: [{ ...v.verlauf[0], art, befunde }] } } });
    expect(pruefeEntwurfsmodell(mit("wiederherstellung", { sperrend: 0, warnend: 2 }))).toBeNull();
    for (const [art, b] of [["veroeffentlichung", { sperrend: 0, warnend: 0 }], ["wiederherstellung", { sperrend: -1, warnend: 0 }],
      ["wiederherstellung", { sperrend: 0 }], ["wiederherstellung", { sperrend: 0, warnend: 0, text: "x" }]])
      expect(pruefeEntwurfsmodell(mit(art, b)), JSON.stringify([art, b])).toEqual(expect.any(String));
  });
});

describe("E-1: die anschließende Veröffentlichung prüft gegen den veröffentlichten Plan", () => {
  let wurzel, laden, B, nr = 0;
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-6b-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    B = await import("../server/lib/bestand.mjs");
  }, 60000);
  afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });
  const los = async (m, bestaetigt = true) => {
    const r = `p18-6b-raum-${++nr}`;
    await B.bestandSchreiben(laden(), r, { version: 9, mandanten: [m] }, { durch: "Pruefung" });
    return veroeffentlichenAktion({ store: laden(), sitzung: { rolle: "planer", person: "p1", bestand: r, betrieb: 0, mandantId: "m1" },
      rumpf: { ym: YM, basisVersion: m.entwuerfe[YM].basisVersion, entwurf: m.entwuerfe[YM].entwurf, ...(bestaetigt ? { bestaetigt: true } : {}) },
      jetzt: HEUTE }, true);
  };
  it("Pflicht-Mutation: ohne Behebung gesperrt (befund-sperrt, Prüfmodus sperrend); nach Behebung veröffentlicht", async () => {
    const m = (await wieDieRoute(betrieb({}, 5), betrieb({ "a1|2099-05-20": "F", "b1|2099-05-18": "-" }, 2))).bestand.mandanten[0];
    expect((await los(m)).daten.code).toBe("befund-sperrt");
    expect((await los(m, false)).daten.befunde.sperrend).toBe(1);
    /* Behebung: die Zelle mit dem Verstoß verwerfen (wie POST /api/plan-entwurf mit wert null). */
    const rest = { ...m.entwurfAbweichungen };
    delete rest["a1|2099-05-20"];
    const behoben = { ...m, entwurfAbweichungen: rest };
    behoben.entwuerfe = { [YM]: { ...m.entwuerfe[YM], entwurf: entwurfZellenHash(behoben, YM) } };
    const e = await los(behoben);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect(e.daten.version).toBe(6);
  });
});

describe("M-13 und Antwort an die Leitung (daten.mjs)", () => {
  const q = readFileSync(path.join(path.resolve(import.meta.dirname, ".."), "server/funktionen/daten.mjs"), "utf8");
  it("Befunde aus der einen Prüfung vor der Sperre, unter der Sperre als Parameter; Antwort mit Befunden und Hinweis", () => {
    expect(q).toContain("const befundeW = { sperrend: berichtW.sperrend, warnend: Math.max(0, berichtW.einteilungen - berichtW.sperrend) };");
    expect(q).toContain("const unter = await vorbereiten(jetztGelesen, befundeW);");
    expect(q).toContain("...(w.pruefung ? { entwurfsmodellPruefung: w.pruefung } : {})");
    expect(readFileSync(path.join(path.resolve(import.meta.dirname, ".."), "server/lib/sicherungen.mjs"), "utf8")).not.toMatch(/fachpruefungUebermittlung/);
  });
});
