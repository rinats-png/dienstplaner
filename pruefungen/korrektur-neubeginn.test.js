/* ==========================================================================
   „Verwerfen + Neubeginn“ einer Korrektur (Betreiberentscheidung 12.12.2026 Nr. 5): vorläufige Zustände und Teilnehmer des
   verworfenen Vorgangs werden zurückgesetzt; Bestandsdaten, abgelegte Revisionen und Verlauf bleiben. Die Mitwirkenden
   bleiben, solange ihre Änderungen im Ist stehen (Zweitperson-Regel).
   ========================================================================== */
import { describe, it, expect, beforeAll } from "vitest";
import { abschliessen, lohnexportBestaetigen, korrekturBeginnen, korrekturFreigeben, korrekturVerwerfen,
  korrekturMitwirkendeEintragen } from "../server/lib/monatsabschluss.mjs";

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
  const m = A.leererMandant("Neubeginn", "pflege");
  const e1 = m.einheiten[0].id;
  const F = { ...m.dienstarten[0], mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {}, id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel" };
  m.id = "m1"; m.bundesland = "BY"; m.dienstarten = [F]; m.lohnarten = undefined;
  m.zuschlaege = [{ id: "z-sa", art: "samstag", name: "Samstag", prozent: 10, aktiv: true }];
  m.personen = [["l1", "leitung"], ["l2", "leitung"], ["a1", "mitarbeiter"]].map(([id, rolle], i) => ({
    ...A.zugangsPerson(rolle, e1, i + 1), id, vorname: "V", nachname: id.toUpperCase(), personalnummer: `P${i + 1}`, rolle,
    eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }], imSchichtdienst: false, wochenstunden: 39, geburtstag: "1985-01-01" }));
  m.abweichungen = {}; m.erfassung = {};
  for (const t of ["05", "31"]) {
    m.abweichungen[`a1|${OKT}-${t}`] = "F";
    m.erfassung[`a1|${OKT}-${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" };
  }
  m.einstempeln = {}; m.abwesenheiten = []; m.anfragen = []; m.nachrichten = []; m.monatsabschluss = {};
  return m;
}
const gut = (r) => { if ("status" in r) throw new Error(`${r.status} ${r.code || ""} ${r.grund}`); return r; };
const beginnen = (m, wer = L1, id = "kb-1", opt = {}, anlass = "fehler") =>
  korrekturBeginnen(m, { monat: OKT, anlass, grund: "Samstagsdienst falsch erfasst" }, wer, JETZT, id, opt);
const verwerfen = (m, id = "kv-1") => gut(korrekturVerwerfen(m, { monat: OKT, grund: "Vorgang falsch begonnen" }, L1, JETZT, id)).mandant;
const korrigierbar = () => {
  const z = gut(abschliessen(betrieb(), { monat: OKT, trotzPrueffaellen: true }, L1, JETZT, "ma-1", HEUTE)).mandant;
  return gut(lohnexportBestaetigen(z, { monat: OKT, ...FL.lohnexportStand(z, OKT), ...TROTZ }, L1, JETZT, "le-1")).mandant;
};
const ohneSamstag = (m) => {
  const abweichungen = { ...m.abweichungen }, erfassung = { ...m.erfassung };
  delete abweichungen[`a1|${OKT}-31`]; delete erfassung[`a1|${OKT}-31`];
  return { ...m, abweichungen, erfassung };
};
const zurueck = (m, vorher) => ({ ...m, abweichungen: vorher.abweichungen, erfassung: vorher.erfassung });
const kor = (m) => m.monatsabschluss[OKT].korrektur;
const freigabe = (m, wer) => korrekturFreigeben(m, { monat: OKT }, wer, JETZT, "kf-1", HEUTE);

describe("Verwerfen + Neubeginn", { timeout: 120000 }, () => {
  it("ohne verbleibende Wirkung: Teilnehmer, Freigabe und Vorläufiges neu; Revisionen, Verlauf und Bestand bleiben", () => {
    const start = korrigierbar();
    const b = gut(beginnen(start, L1, "kb-1", { freigabeBerechtigte: ["l1", "l2"] })).mandant;
    /* l2 und ein Zugang ohne Person ändern, die Änderung wird zurückgenommen */
    const geaendert = korrekturMitwirkendeEintragen(korrekturMitwirkendeEintragen(ohneSamstag(b), "l2", [OKT]), null, [OKT]);
    const v = verwerfen(zurueck(geaendert, b));
    expect(kor(v).autoren).toEqual(["l2", "?"]);
    const r = gut(beginnen(v, L2, "kb-2", { freigabeBerechtigte: ["l1"] }, "fehler"));
    expect(r.ereignis).toMatchObject({ neubeginn: true, mitwirkende: "zurueckgesetzt", revision: 2, vonRevision: 1 });
    expect(kor(r.mandant)).toEqual({ offen: true, id: "kb-2", am: JETZT.toISOString(), wer: r.ereignis.wer, anlass: "fehler",
      vonRevision: 1, freigabe: null, freigabeBerechtigte: ["l1"] });
    const e = r.mandant.monatsabschluss[OKT];
    expect(e.revision).toBe(2);
    expect(e.revisionen).toEqual(v.monatsabschluss[OKT].revisionen);
    expect(e.verlauf.slice(0, -1)).toEqual(v.monatsabschluss[OKT].verlauf);
    expect(r.mandant.personen).toBe(v.personen);
    expect(r.mandant.erfassung).toBe(v.erfassung);
    /* l1 (Beginn des verworfenen Vorgangs) darf jetzt freigeben */
    const f = freigabe(ohneSamstag(r.mandant), L1);
    expect(f.code).toBe("KORREKTUR_DIFFERENZ_FEHLT");
  });

  it("bleiben die Änderungen stehen, bleiben die Mitwirkenden gesperrt — auch über zwei Neubeginne", () => {
    const b = gut(beginnen(korrigierbar(), L1, "kb-1", { freigabeBerechtigte: ["l1", "l2"] }, "gesetzlich")).mandant;
    const v = verwerfen(korrekturMitwirkendeEintragen(ohneSamstag(b), "l2", [OKT]));
    const r = gut(beginnen(v, L1, "kb-2", { freigabeBerechtigte: ["l1"] }, "gesetzlich"));
    expect(r.ereignis.mitwirkende).toBe("uebernommen");
    expect(kor(r.mandant).autoren).toEqual(["l2"]);
    expect(freigabe(r.mandant, L2).code).toBe("KORREKTUR_ZWEITE_PERSON");
    const r2 = gut(beginnen(verwerfen(r.mandant, "kv-2"), L1, "kb-3", { freigabeBerechtigte: ["l1"] }, "gesetzlich")).mandant;
    expect(freigabe(r2, L2).code).toBe("KORREKTUR_ZWEITE_PERSON");
    /* Ausnahmeweg „ohne zweite Freigabe“ öffnet sich durch den Neubeginn nicht */
    const zu = abschliessen(r2, { monat: OKT, trotzPrueffaellen: true, ohneZweiteFreigabe: true,
      ohneZweiteFreigabeGrund: "Gesetzliche Berichtigung, keine zweite Leitung" }, L1, JETZT, "ma-2", HEUTE, { ausnahmeGesetzlich: { berechtigte: ["l1"] } });
    expect([zu.status, zu.code]).toEqual([409, "ZWEITE_FREIGABE_MOEGLICH"]);
  });

  it("Zugang ohne Person bleibt vermerkt, solange die Änderung wirkt", () => {
    const b = gut(beginnen(korrigierbar())).mandant;
    const v = verwerfen(korrekturMitwirkendeEintragen(ohneSamstag(b), null, [OKT]));
    const r = gut(beginnen(v, L1, "kb-2")).mandant;
    expect(freigabe(r, L2).code).toBe("KORREKTUR_AUTOR_UNBEKANNT");
  });

  it("Stempelkorrektur vor dem Neubeginn zählt weiter, obwohl der Beginn neu ist", () => {
    const b = ohneSamstag(gut(beginnen(korrigierbar())).mandant);
    const mitStempel = { ...b, einstempeln: { [`a1|${OKT}-05`]: { korrekturen: [{ wann: JETZT.toISOString(), wer: { personId: "l2" } }] } } };
    const r = gut(korrekturBeginnen(verwerfen(mitStempel), { monat: OKT, anlass: "fehler", grund: "Noch einmal von vorn" },
      L1, new Date("2026-11-06T09:00:00Z"), "kb-2")).mandant;
    expect(kor(r).autoren).toContain("l2");
  });

  it("eine laufende, nicht verworfene Korrektur lässt sich nicht neu beginnen; ohne Person kein Neubeginn", () => {
    const b = gut(beginnen(korrigierbar())).mandant;
    expect(beginnen(b, L2, "kb-2").status).toBe(409);
    expect(beginnen(verwerfen(b), { name: "Code" }, "kb-2").code).toBe("KORREKTUR_PERSON_NOETIG");
  });
});
