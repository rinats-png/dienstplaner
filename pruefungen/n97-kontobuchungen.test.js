/* Nr. 97: Buchungen im Stundenkonto von Hand (Korrektur, Überstundenauszahlung). Nur erfundene Daten; Uhr fest über mitTagesdatum. */
import { describe, it, expect } from "vitest";
import { stundenkonto, kontoPrognose, kontoZeitraum, kontoJahresAnfang } from "../server/lib/engine/plan.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { istEinfrieren } from "../server/lib/isteinfrieren.mjs";
import { abschliessen } from "../server/lib/monatsabschluss.mjs";
import { kontobuchungenZusammen, kontobuchungProtokollZeilen, kontobeginnZusammen } from "../server/lib/rechte.mjs";
import { betriebWiederherstellen } from "../server/lib/sicherungen.mjs";
import { kontobeginnVerwerfen } from "../server/lib/stundenkonto-beginn.mjs";
import { schichtPersonSicht, schichtKontext, vollPersonSicht } from "../server/lib/sicht.mjs";
import { anonymisiere } from "../server/lib/aufbewahrung.mjs";
import { kontoStandText } from "../src/lib/kontostand.js";
import { person, betrieb, plan, werktage } from "./hilfen/e-konto-bestand.mjs";

const r1 = (x) => Math.round(x * 10) / 10;
const JETZT = new Date("2026-12-09T10:00:00Z");
const L = { rolle: "leitung", person: "l1", name: "L" };
const mk = (extra = {}) => betrieb({ kontobeginn: "2026-11-01" },
  plan([...werktage("2026-11"), ...werktage("2026-12"), ...werktage("2027-01")]),
  [person("a1", { stundenuebertrag: 100, ...extra })]);
const B = (id, stunden, datum = "2026-12-01", art = "korrektur") => ({ id, datum, art, stunden, grund: "Nachtrag Übergabe" });
const mit = (m, ...b) => ({ ...m, personen: m.personen.map((p) => ({ ...p, kontobuchungen: [...(p.kontobuchungen || []), ...b] })) });
const buche = (alt, neu, rolle = "leitung") => kontobuchungenZusammen(alt, neu, L, rolle, JETZT);

describe("Rechnung", () => {
  it("ohne Einträge unverändert; Buchungen wirken ab ihrem Tag, im Jahreswechsel und im Abschluss", () => mitTagesdatum("2026-12-09", () => {
    const ohne = mk(), m = mit(mk(), B("b1", 5, "2026-12-01"), B("b2", -20, "2026-12-02", "auszahlung"));
    const p = m.personen[0], q = ohne.personen[0];
    expect(stundenkonto(mit(mk()), mit(mk()).personen[0], "2026-12")).toBe(stundenkonto(ohne, q, "2026-12"));
    expect(r1(stundenkonto(m, p, "2026-12") - stundenkonto(ohne, q, "2026-12"))).toBe(-15);
    expect(stundenkonto(m, p, "2026-11")).toBe(stundenkonto(ohne, q, "2026-11"));
    expect(kontoZeitraum(m, p, "2026-12").buchungen).toBe(-15);
    expect(kontoStandText(m, p, "2026-12")).toContain("mit Buchungen −15,0 h");
    expect(kontoStandText(ohne, q, "2026-12")).not.toContain("Buchungen");
    const e1 = istEinfrieren(m, "2026-12")["a1|2026-12"], e0 = istEinfrieren(ohne, "2026-12")["a1|2026-12"];
    expect(r1(e1.k - e0.k)).toBe(-15);
    expect([e1.ig, e1.s]).toEqual([e0.ig, e0.s]);           // Arbeitszeit bleibt
    mitTagesdatum("2027-01-20", () => {
      expect(r1(kontoJahresAnfang(m, p, 2027).anfang - kontoJahresAnfang(ohne, q, 2027).anfang)).toBe(-15);
    });
  }));
});

describe("Schreibweg", () => {
  it("nur Leitung, Wann/Wer vom Server, nur anhängen; Ändern und Löschen wirken nicht", () => mitTagesdatum("2026-12-09", () => {
    const alt = mk();
    const r = buche(alt, mit(alt, { ...B("b1", 5.004), von: "x", am: "2000-01-01" }));
    expect(r.mandant.personen[0].kontobuchungen).toEqual([{ id: "b1", datum: "2026-12-01", art: "korrektur", stunden: 5,
      grund: "Nachtrag Übergabe", am: JETZT.toISOString(), von: "l1" }]);
    for (const rolle of ["planer", "subplaner", "mitarbeiter", "betriebsrat"])
      expect("kontobuchungen" in buche(alt, mit(alt, B("b1", 5)), rolle).mandant.personen[0]).toBe(false);
    const gespeichert = r.mandant, p = gespeichert.personen[0];
    for (const kontobuchungen of [[], [{ ...p.kontobuchungen[0], stunden: 500 }], undefined]) {
      const neu = { ...gespeichert, personen: [{ ...p, kontobuchungen }] };
      expect(buche(gespeichert, neu).mandant.personen[0].kontobuchungen).toEqual(p.kontobuchungen);
    }
    expect(kontobuchungProtokollZeilen({ mandanten: [{ ...alt, id: "m" }] }, { mandanten: [{ ...gespeichert, id: "m" }] }))
      .toEqual(["Stundenkonto a1: Korrektur +5 h zum 2026-12-01 gebucht (Betrieb m)"]);
  }));

  it("abgewiesen: Zukunft, vor Kontobeginn, ohne Grund, abgeschlossener Monat, Auszahlung über das Guthaben oder mit Plus", () => mitTagesdatum("2026-12-09", () => {
    const alt = mk();
    for (const b of [B("b", 1, "2026-12-10"), B("b", 1, "2026-10-31"), { ...B("b", 1), grund: " " }, B("b", 0), B("b", 1001),
      B("b", 1, "2026-12-01", "auszahlung"), B("b", -900, "2026-12-01", "auszahlung"), B("b", 1, "2026-12-01", "kappung")])
      expect(buche(alt, mit(alt, b)).grund).toMatch(/Buchung im Stundenkonto/);
    expect(buche(alt, mit(alt, B("b", -1, "2026-12-01", "auszahlung"))).grund).toBeUndefined();
    const zu = abschliessen(alt, { monat: "2026-11" }, { personId: "l1", name: "L", rolle: "leitung" }, JETZT, "ma-1", "2026-12-09");
    const m = zu.mandant || zu;
    expect(m.monatsabschluss["2026-11"].abgeschlossen).toBe(true);
    expect(buche(m, mit(m, B("b", 1, "2026-11-30"))).grund).toContain("2026-11");
    expect(buche(m, mit(m, B("b", 1, "2026-12-01"))).grund).toBeUndefined();
  }));
});

describe("Datenschutz", () => {
  it("Grund nur für Leitung und die Person; Anonymisierung leert ihn; neuer Betrieb bringt keine Buchungen mit", () => {
    const p = mit(mk({ bereich: "e1" }), B("b1", 5)).personen[0];
    expect(vollPersonSicht(p, "l1", "leitung").kontobuchungen[0].grund).toBe("Nachtrag Übergabe");
    expect("grund" in vollPersonSicht(p, "pl", "planer").kontobuchungen[0]).toBe(false);
    expect(vollPersonSicht(p, "a1", "planer").kontobuchungen[0].grund).toBe("Nachtrag Übergabe");
    const ctx = schichtKontext({ einheiten: [] }, { person: "s1" }, "e1", "2026-12-09");
    const s = schichtPersonSicht({ ...p, zugehoerigkeit: undefined }, ctx);
    expect(s.sichtbereich).toBe("bereich");
    expect(s.kontobuchungen).toEqual([{ id: "b1", datum: "2026-12-01", art: "korrektur", stunden: 5 }]);
    expect(anonymisiere(p).kontobuchungen).toEqual([{ ...B("b1", 5), grund: "" }]);
    expect("kontobuchungen" in kontobeginnVerwerfen({ personen: [p] }).personen[0]).toBe(false);
  });
});

describe("Nachbesserung nach unabhängiger Prüfung", () => {
  const PAY = (id, stunden, datum) => B(id, stunden, datum, "auszahlung");
  it.each(["neustart", "grenzen"])("ins Vorjahr datiert (Jahresregel %s): dasselbe Guthaben nur einmal", (art) => mitTagesdatum("2027-01-20", () => {
    const alt = mit(mk(), B("k", 500, "2027-01-04"));       // das laufende Jahr ist für sich im Plus
    alt.einstellungen.stundenkontoUebertrag = { 2027: art === "neustart" ? { art } : { art, plus: 1, minus: null } };
    const guthaben = Math.floor(kontoPrognose(alt, alt.personen[0], "2026-12"));
    expect(guthaben).toBeGreaterThan(10);
    const jetzt = new Date("2027-01-20T10:00:00Z");
    const einmal = kontobuchungenZusammen(alt, mit(alt, PAY("p1", -guthaben, "2026-12-31")), L, "leitung", jetzt);
    expect(einmal.grund).toBeUndefined();
    for (const datum of ["2026-12-31", "2026-12-01"])
      expect(kontobuchungenZusammen(einmal.mandant, mit(einmal.mandant, PAY("p2", -guthaben, datum)), L, "leitung", jetzt).grund).toMatch(/Guthaben/);
  }));

  it("Guthaben muss schon am Buchungstag und an späteren Auszahlungstagen da sein", () => mitTagesdatum("2026-12-09", () => {
    const alt = mit(mk({ stundenuebertrag: 0 }), B("k", 500, "2026-12-07"));
    expect(buche(alt, mit(alt, PAY("p1", -400, "2026-12-01"))).grund).toMatch(/Guthaben/);
    const ok = buche(alt, mit(alt, PAY("p1", -400, "2026-12-08")));
    expect(ok.grund).toBeUndefined();
  }));

  it("vor einen Wiedereintritt wird nicht gebucht", () => mitTagesdatum("2026-12-09", () => {
    const alt = mk({ unterbrechungen: [{ von: "2026-12-03", ab: "2026-12-07" }] });
    expect(buche(alt, mit(alt, PAY("p1", -5, "2026-12-01"))).grund).toMatch(/Wiedereintritt/);
    expect(buche(alt, mit(alt, B("k", 5, "2026-12-08"))).grund).toBeUndefined();
  }));

  it("Rückspielen einer Sicherung von vor der Buchung behält die Buchungen (nach Kennung vereinigt)", () => {
    const bestand = (m) => ({ mandanten: [{ ...m, id: "m1" }] });
    const jetzt = bestand(mit(mk(), B("b1", 5), PAY("p1", -3, "2026-12-02")));
    const damals = bestand(mit(mk(), B("b0", 1)));
    const w = betriebWiederherstellen(jetzt, { centric: "sicherung", fassung: 2, umfang: "betrieb", mandantId: "m1", mandant: damals.mandanten[0] },
      { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" }, { marke: "t1", datenschutz: "aus", heute: JETZT });
    expect(w.verweigert, w.verweigert).toBeFalsy();
    expect(w.bestand.mandanten[0].personen[0].kontobuchungen.map((b) => b.id).sort()).toEqual(["b0", "b1", "p1"]);
    /* Sicherung mit späterem Kontobeginn als die älteste Buchung: der jetzige Kontobeginn bleibt. */
    damals.mandanten[0].einstellungen.kontobeginn = "2026-12-15";
    const w2 = betriebWiederherstellen(jetzt, { centric: "sicherung", fassung: 2, umfang: "betrieb", mandantId: "m1", mandant: damals.mandanten[0] },
      { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" }, { marke: "t2", datenschutz: "aus", heute: JETZT });
    expect(w2.bestand.mandanten[0].einstellungen.kontobeginn).toBe("2026-11-01");
  });

  it("der Kontobeginn lässt sich nicht hinter eine Buchung verschieben", () => {
    const alt = mit(mk(), B("b1", 5, "2026-12-01"));
    const neu = (kontobeginn) => ({ ...alt, einstellungen: { ...alt.einstellungen, kontobeginn } });
    expect(kontobeginnZusammen(alt, neu("2026-12-15"), L, "leitung", JETZT).grund).toMatch(/gebucht/);
    expect(kontobeginnZusammen(alt, neu("2026-12-01"), L, "leitung", JETZT).grund).toBeUndefined();
  });
});
