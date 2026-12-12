/* ==========================================================================
   WP-16c — Befunde der unabhängigen Durchsicht 12.12.2026
   ========================================================================== */
import { describe, it, expect, beforeAll } from "vitest";
import { abschliessen, wiederoeffnen, lohnexportBestaetigen, korrekturBeginnen, korrekturFreigeben, korrekturVerwerfen,
  korrekturMitwirkendeEintragen, lohnexportVergleich, exportZeilenFuer } from "../server/lib/monatsabschluss.mjs";
import { raeumen } from "../server/lib/aufbewahrung.mjs";

const JETZT = new Date("2026-11-05T09:00:00Z");
const HEUTE = "2026-11-05";
const OKT = "2026-10";
const L1 = { personId: "l1", name: "L1", rolle: "leitung" };
const L2 = { personId: "l2", name: "L2", rolle: "leitung" };
const TROTZ = { trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start" };
let A, FL;
beforeAll(async () => {
  A = await import("../src/App.jsx");
  FL = await import("../src/lib/fachlogik.js");
}, 120000);

function betrieb() {
  const m = A.leererMandant("Durchsicht", "pflege");
  const e1 = m.einheiten[0].id;
  const F = { ...m.dienstarten[0], mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {}, id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel" };
  m.id = "m1"; m.bundesland = "BY"; m.dienstarten = [F]; m.lohnarten = undefined;
  m.zuschlaege = [{ id: "z-sa", art: "samstag", name: "Samstag", prozent: 10, aktiv: true }];
  m.personen = [["l1", "leitung"], ["l2", "leitung"], ["a1", "mitarbeiter"], ["a2", "mitarbeiter"]].map(([id, rolle], i) => ({
    ...A.zugangsPerson(rolle, e1, i + 1), id, vorname: "V", nachname: id.toUpperCase(), personalnummer: `P${i + 1}`, rolle,
    eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }], imSchichtdienst: false, wochenstunden: 39, geburtstag: "1985-01-01" }));
  m.abweichungen = {}; m.erfassung = {};
  for (const id of ["a1", "a2"]) for (const t of ["05", "31"]) {
    m.abweichungen[`${id}|${OKT}-${t}`] = "F";
    m.erfassung[`${id}|${OKT}-${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" };
  }
  m.einstempeln = {}; m.abwesenheiten = []; m.anfragen = []; m.nachrichten = []; m.monatsabschluss = {};
  return m;
}
const gut = (r) => { if ("status" in r) throw new Error(`${r.status} ${r.code || ""} ${r.grund}`); return r; };
const zu = (m, wer = L1, opt = {}, rumpf = {}, id = "ma-1") => gut(abschliessen(m, { monat: OKT, trotzPrueffaellen: true, ...rumpf }, wer, JETZT, id, HEUTE, opt)).mandant;
const exportiert = (m, id = "le-1") => gut(lohnexportBestaetigen(m, { monat: OKT, ...FL.lohnexportStand(m, OKT), ...TROTZ }, L1, JETZT, id)).mandant;
const beginnen = (m, anlass = "fehler", opt = {}, id = "kb-1") => korrekturBeginnen(m, { monat: OKT, anlass, grund: "Samstagsdienst falsch erfasst" }, L1, JETZT, id, opt);
const ohneSamstag = (m) => {
  const abweichungen = { ...m.abweichungen }, erfassung = { ...m.erfassung };
  delete abweichungen[`a1|${OKT}-31`]; delete erfassung[`a1|${OKT}-31`];
  return { ...m, abweichungen, erfassung };
};
const freigeben = (m) => {
  const d = korrekturFreigeben(m, { monat: OKT }, L2, JETZT, "kf-1", HEUTE).differenz.abdruck;
  return gut(korrekturFreigeben(m, { monat: OKT, differenz: d }, L2, JETZT, "kf-1", HEUTE)).mandant;
};

describe("Durchsicht WP-16c", { timeout: 120000 }, () => {
  it("Umbenennung nach bestätigtem Korrekturexport: die bestätigten Zeilen bleiben gleich, Revision 3 lässt sich beginnen", () => {
    const g = freigeben(ohneSamstag(gut(beginnen(exportiert(zu(betrieb())))).mandant));
    const m2 = exportiert(zu(g, L1, {}, {}, "ma-2"), "le-2");
    const um = { ...m2, personen: m2.personen.map((p) => (p.id === "a1" ? { ...p, nachname: "Neuname" } : p)) };
    expect(lohnexportVergleich(um, OKT).status).toBe("gleich");
    gut(beginnen(um, "fehler", {}, "kb-2"));
  });
  it("nach dem Löschlauf der Plandaten (Freeze bleibt Lohnunterlage): keine Korrektur, das Freeze bleibt", () => {
    /* Betrieb ohne Zeiterfassung: Ist = Plan, keine Erfassung, keine Stempel (dann deckt die Prüfsumme nur das Freeze). */
    const m = { ...exportiert(zu({ ...betrieb(), erfassung: {} })), aufbewahrung: { plandatenMonate: 24 } };
    const spaet = "2029-03-01";
    const g = raeumen(m, spaet).mandant;                        // setzt aufbewahrung.zuletztGeraeumt selbst
    expect(Object.keys(g.abweichungen)).toHaveLength(0);
    expect(Object.keys(g.erfassung)).toHaveLength(0);
    expect(Object.keys(g.istEingefroren).length).toBeGreaterThan(0);
    const r = beginnen(g, "gesetzlich");
    expect([r.status, r.code]).toEqual([409, "KORREKTUR_BASIS_FEHLT"]);
    /* ebenso das Wiederöffnen einer geschlossenen, noch nicht exportierten Korrekturrevision */
    const k = gut(beginnen(exportiert(zu({ ...betrieb(), erfassung: {} })))).mandant;
    const geschlossen = { ...zu(k, L1, {}, {}, "ma-2"), aufbewahrung: { plandatenMonate: 24 } };
    const w = wiederoeffnen(raeumen(geschlossen, spaet).mandant, { monat: OKT, grund: "Noch einmal prüfen" }, L1, JETZT, "w-1");
    expect([w.status, w.code]).toEqual([409, "KORREKTUR_BASIS_FEHLT"]);
  });
  it("Ausnahmeweg, dann wiedergeöffnet und ohne Ausnahme geschlossen: der Export trägt keinen Vermerk „ohne zweite Freigabe“", () => {
    const b = gut(beginnen(exportiert(zu(betrieb())), "gesetzlich", { freigabeBerechtigte: ["l1"] })).mandant;
    const mitAusnahme = zu(ohneSamstag(b), L1, { ausnahmeGesetzlich: { berechtigte: ["l1"] } },
      { ohneZweiteFreigabe: true, ohneZweiteFreigabeGrund: "Gesetzliche Berichtigung, keine zweite Leitung" }, "ma-2");
    const auf = gut(wiederoeffnen(mitAusnahme, { monat: OKT, grund: "Doch noch einmal prüfen" }, L1, JETZT, "w-1")).mandant;
    const neu = zu(freigeben(auf), L1, {}, {}, "ma-3");
    const ex = gut(lohnexportBestaetigen(neu, { monat: OKT, ...FL.lohnexportStand(neu, OKT), ...TROTZ }, L1, JETZT, "le-2"));
    expect(ex.eintrag.lohnexport.ohneZweiteFreigabe).toBeUndefined();
    expect(ex.ereignis.ohneZweiteFreigabe).toBeUndefined();
  });
  it("laufende Korrektur: die Ausgabe (vollständige Werte) warnt vor doppelter Abrechnung", () => {
    const b = gut(beginnen(exportiert(zu(betrieb())))).mandant;
    for (const m of [b, gut(korrekturVerwerfen(b, { monat: OKT, grund: "Irrtümlich begonnen" }, L1, JETZT, "kv-1")).mandant]) {
      expect(FL.lohnWarnung(m, OKT, null)).toMatch(/ACHTUNG: .*Revision 1.*bereits bestätigt/);
      expect(FL.lohnausgabeText(m, OKT)).toMatch(/ACHTUNG: .*Revision 1.*bereits bestätigt/);
    }
    expect(FL.lohnWarnung(betrieb(), OKT, null)).toBeNull();
  });
  it("Zugang ohne Person mitgewirkt: die Absage nennt einen Weg, der wirklich geht", () => {
    const b = gut(beginnen(exportiert(zu(betrieb())))).mandant;
    const g = korrekturMitwirkendeEintragen(ohneSamstag(b), null, [OKT]);
    const absage = korrekturFreigeben(g, { monat: OKT }, L2, JETZT, "kf-1", HEUTE);
    expect(absage.code).toBe("KORREKTUR_AUTOR_UNBEKANNT");
    const verworfen = gut(korrekturVerwerfen(g, { monat: OKT, grund: "Neu beginnen wegen Zugang" }, L1, JETZT, "kv-1")).mandant;
    /* Verwerfen und Neubeginn hebt die Sperre nicht auf, solange die Änderung wirkt: */
    const erneut = gut(beginnen(verworfen, "fehler", {}, "kb-2")).mandant;
    expect(korrekturFreigeben(erneut, { monat: OKT }, L2, JETZT, "kf-3", HEUTE).code).toBe("KORREKTUR_AUTOR_UNBEKANNT");
    expect(korrekturFreigeben(verworfen, { monat: OKT }, L2, JETZT, "kf-2", HEUTE).code).toBe("KORREKTUR_AUTOR_UNBEKANNT");
    expect(absage.grund).not.toMatch(/verwerfen und neu beginnen/);
    expect(absage.grund).toMatch(/zurücknehmen/);
    /* der genannte Weg: Änderungen zurücknehmen, ohne Differenz abschließen, bestätigen, neue Korrektur */
    const zurueck = { ...verworfen, abweichungen: betrieb().abweichungen, erfassung: betrieb().erfassung };
    const neu = exportiert(zu(zurueck, L1, {}, {}, "ma-2"), "le-2");
    const k = gut(beginnen(neu, "fehler", {}, "kb-3")).mandant;
    freigeben(ohneSamstag(k));                                       // die neue Korrektur ist freigebbar
  });
});
