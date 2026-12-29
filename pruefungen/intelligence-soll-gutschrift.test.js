/* ==========================================================================
   SOLL, ABWESENHEITSGUTSCHRIFT UND FEIERTAG NACH EINEM ARBEITSZEITMODELL
   (Betreiberentscheidung 15.12.2026; server/lib/monatssoll.mjs, engine/abwesenheitsarten.mjs)

   1. Regel je Abwesenheitsart, offen gelegt: jede Art des Bestands steht hier mit ihrer Regel (tagessoll / keine / ungeklaert).
   2. Gutschrift = Tagessoll des Modells: bezahlte Abwesenheit lässt das Konto unverändert (Schichtfolge, Arbeitszeitverteilung,
      auch mit hinterlegten Stunden, die von den Vertragsstunden abweichen); unbezahlte senkt es genau um das Tagessoll; ungeklärte
      schreibt nichts gut und wird gezählt. Ohne Modell bleibt es beim bisherigen Verhalten.
   3. Feiertag: an einem Diensttag entfällt das Soll, eine Abwesenheit schreibt dort nichts zusätzlich gut (keine Doppelgutschrift);
      an einem freien Tag wirkt er nicht. Hinterlegte Regel des Betriebs („soll-bleibt“, „minderung“); ungültige Angabe = Standard.
   4. Vertragsstunden sind maßgeblich: Jede Folge verteilt genau die Wochenstunden, auch eine Vorlage mit langen Diensten;
      Gutschrift eines ganzen Zyklus = Wochenstunden je Woche.
   5. Keine rückwirkende Änderung: Ein abgeschlossener Monat behält Soll und Gutschrift (neue Abschlüsse halten das Tagessoll
      fest, alte rechnen mit der Altregel), auch wenn Folge, Wochenstunden oder Feiertagsregel sich danach ändern.
   6. Eine Rechenstelle: Engine, Einfrieren und Zeitnachweis lesen gutschriftTag; der Selbsttest (src/pruefung.jsx) trägt keine
      eigene Soll- oder Gutschriftrechnung mehr.
   Nur erfundene Daten. Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-soll-gutschrift.test.js
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { leererMandant } from "../src/lib/mandant-anlage.js";
import { sollMonat, sollZeitraum, sollTag, gutschriftTag, feiertagsregelVon, feiertagsregelFehler, FEIERTAGSREGEL_FELD, FEIERTAGSREGEL_STANDARD,
  vertragsstundenMonat } from "../server/lib/monatssoll.mjs";
import { ABW, sollStunden, istStunden, istTag, gutschriftStunden, istZeitraum } from "../server/lib/engine/plan.mjs";
import { gutschriftRegel, entgeltStatus } from "../server/lib/engine/abwesenheitsarten.mjs";
import { abwBezahlt } from "../server/lib/lohnrechnung.mjs";
import { istEinfrieren } from "../server/lib/isteinfrieren.mjs";
import { zeitnachweisZeilen } from "../src/lib/zeitnachweis.js";
import { bestandKontoregelnFehler } from "../server/lib/kontogrenzen.mjs";
import { feiertag } from "../server/lib/feiertage.mjs";
import { schichtmodellWirkungSetzen } from "../server/lib/fachpruefung.mjs";
import { addDays } from "../server/lib/regelwerk.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";

afterEach(() => schichtmodellWirkungSetzen(false));

/** V4-Folge der Demo-Vorlage: 21 Dienste in 28 Tagen (5,25 je Woche). */
const V4 = ["N", "-", "-", "F", "S", "S", "S", "-", "N", "N", "N", "N", "-", "-", "F", "F", "F", "S", "-", "F", "F", "S", "S", "S", "-", "F", "N", "N"];
/** Vorlage mit langen Diensten: 14 Dienste zu 12 h in 28 Tagen = 42 h je Woche, rund 182 h im Monat. */
const LANG = ["T", "T", "-", "-", "T", "T", "T", "-", "-", "T", "T", "-", "-", "-", "T", "T", "-", "-", "T", "T", "T", "-", "-", "T", "T", "-", "-", "-"];

function betrieb({ zyklus = V4, person = {}, abwesenheiten = [], einstellungen = {} } = {}) {
  const m = leererMandant("Erfunden", "sonstige");
  m.bundesland = "HE";
  const d0 = m.dienstarten[0];
  m.dienstarten = [...["F", "S", "N"].map((id) => ({ ...d0, id, kurz: id, name: id, start: "06:00", ende: "14:30", pause: 30 })),
    { ...d0, id: "T", kurz: "T", name: "Lang", start: "06:00", ende: "18:45", pause: 45 }];
  m.zyklus = zyklus ? { tage: zyklus } : null;
  m.anker = "2025-12-29";                                                     // ein Montag
  m.einheiten = [{ ...m.einheiten[0], versatzTage: 0 }];
  m.einstellungen = { ...m.einstellungen, sollWochenstunden: 38.5, ...einstellungen };
  const p = { id: "p1", vorname: "Erfundene", nachname: "Person", eintritt: "2025-01-01", wochenstunden: 38.5, imSchichtdienst: true,
    urlaubsanspruch: 30, urlaubsuebertrag: 0, stundenuebertrag: 0, bereich: m.einheiten[0].id,
    zugehoerigkeit: [{ ab: "2025-01-01", einheitId: m.einheiten[0].id }], ...person };
  m.personen = [p];
  m.abwesenheiten = abwesenheiten.map(([art, von, bis], i) => ({ id: `a${i}`, personId: "p1", art, von, bis }));
  m.abweichungen = {};
  return { m, p };
}
const r2 = (x) => Math.round(x * 100) / 100;
const HEUTE = "2026-12-17";
const am = (fn) => mitTagesdatum(HEUTE, fn);
/** Ist − Soll des Monats (die Veränderung des Kontos). */
const saldo = ({ m, p }, ym) => am(() => r2(istStunden(m, p, ym).gesamt - sollStunden(m, p, ym)));
const abschluss = (x, ym) => am(() => { x.m.monatsabschluss = { ...(x.m.monatsabschluss || {}), [ym]: { abgeschlossen: true } }; x.m.istEingefroren = { ...(x.m.istEingefroren || {}), ...istEinfrieren(x.m, ym) }; return x; });
/* März 2027, Hessen: Karfreitag 26.3. und Ostermontag 29.3. In der V4-Folge (Anker 29.12.2025) ist der 26.3. ein Diensttag (Spät),
   der 29.3. frei; der 1.3. (Mo) ist frei, der 4.3. (Do) ein Diensttag. */
const MRZ = "2027-03", GANZ = ["2027-03-01", "2027-03-31"];

/* --------------------------------- 1. Regel je Art --------------------------------- */
describe("1. Regel je Abwesenheitsart (offen gelegt)", () => {
  /** Jede Art des Bestands mit ihrer Regel. Eine neue Art ohne Eintrag hier macht die Prüfung rot. */
  const REGELN = {
    urlaub: "tagessoll",              // bezahlt: Gutschrift in Höhe des Tagessolls, zählt als Urlaubstag
    krank: "tagessoll",               // bezahlt (Entgeltfortzahlung): Gutschrift in Höhe des Tagessolls
    schulung: "tagessoll",            // bezahlt: Gutschrift in Höhe des Tagessolls
    sonst: "tagessoll",               // „Sonstiges“, bezahlt (dort auch bezahlter Sonderurlaub; eine eigene Art gibt es nicht)
    frei: "keine",                    // Freistellung, unbezahlt: keine Gutschrift, das Soll bleibt
    ausgleich: "keine",               // Freizeitausgleich: keine Gutschrift — das Konto sinkt um das Tagessoll (sein Zweck)
    elternzeit: "ungeklaert", pflegezeit: "ungeklaert", familienpflegezeit: "ungeklaert", arbeitsverhinderung: "ungeklaert",
    mutterschutz: "ungeklaert", ehrenamt: "ungeklaert", personalvertretung: "ungeklaert", berufsschule: "ungeklaert", atzfreistellung: "ungeklaert",
  };
  it("jede Art des Bestands hat genau eine festgelegte Regel", () => {
    expect(ABW.map((a) => a.id).sort()).toEqual(Object.keys(REGELN).sort());
    for (const a of ABW) expect(gutschriftRegel(a), a.id).toBe(REGELN[a.id]);
  });
  it("Regel, Entgeltstatus und die Rechnung des Abschlusses (lohnrechnung.mjs) sagen dasselbe", () => {
    for (const a of ABW) {
      expect(gutschriftRegel(a) === "tagessoll", a.id).toBe(entgeltStatus(a) === "bezahlt");
      expect(abwBezahlt(a.id), a.id).toBe(gutschriftRegel(a) === "tagessoll");
    }
    expect(gutschriftRegel(null)).toBe("ungeklaert");
    expect(gutschriftRegel({ bezahlt: "ja" })).toBe("ungeklaert");
  });
  it.each(Object.entries(REGELN))("%s (%s): ein ganzer Monat Abwesenheit in der Schichtfolge", (art, regel) => {
    const frei = betrieb(), x = betrieb({ abwesenheiten: [[art, ...GANZ]] });
    const soll = am(() => sollStunden(x.m, x.p, MRZ)), ist = am(() => istStunden(x.m, x.p, MRZ));
    expect(soll).toBe(am(() => sollStunden(frei.m, frei.p, MRZ)));              // die Abwesenheit ändert das Soll nie
    if (regel === "tagessoll") { expect(ist.gutgeschrieben).toBe(soll); expect(saldo(x, MRZ)).toBe(0); expect(ist.ungeklaert).toBe(0); }
    if (regel === "keine") { expect(ist.gutgeschrieben).toBe(0); expect(saldo(x, MRZ)).toBe(-soll); expect(ist.ungeklaert).toBe(0); }
    if (regel === "ungeklaert") { expect(ist.gutgeschrieben).toBe(0); expect(ist.ungeklaert).toBeGreaterThan(0); }
  });
});

/* ------------------------------ 2. Gutschrift = Tagessoll ------------------------------ */
describe("2. Gutschrift in Höhe des Tagessolls", () => {
  it("Schichtfolge 5,25 Dienste je Woche, 38,5 h: Urlaub an einem Diensttag 7,33 h (bisher 7,7 h = Wochenstunden / 5)", () => {
    const x = betrieb({ abwesenheiten: [["urlaub", "2027-03-04", "2027-03-04"]] });   // Do 4.3.: Diensttag der Folge
    expect(sollTag(x.m, x.p, "2027-03-04")).toMatchObject({ grundlage: "folge", arbeitstag: true });
    expect(gutschriftTag(x.m, x.p, "2027-03-04")).toEqual({ grundlage: "folge", stunden: 7.3333, offen: false });
    expect(am(() => istStunden(x.m, x.p, MRZ).gutgeschrieben)).toBe(7.33);
    expect(am(() => gutschriftStunden(istTag(x.m, x.p, "2027-03-04")))).toBe(7.3333);
  });
  it("Urlaub an einem freien Tag der Folge: keine Gutschrift, kein Soll", () => {
    const x = betrieb({ abwesenheiten: [["urlaub", "2027-03-01", "2027-03-01"]] });   // Mo 1.3.: frei nach der Folge
    expect(sollTag(x.m, x.p, "2027-03-01")).toMatchObject({ grundlage: "folge", arbeitstag: false, stunden: 0 });
    expect(gutschriftTag(x.m, x.p, "2027-03-01").stunden).toBe(0);
    expect(am(() => istStunden(x.m, x.p, MRZ).gutgeschrieben)).toBe(0);
  });
  it("lange Dienste (3,5 Dienste je Woche): Urlaub schreibt 11 h gut statt 7,7 h — der Urlaubstag kostet kein Konto mehr", () => {
    const x = betrieb({ zyklus: LANG, abwesenheiten: [["urlaub", "2027-03-03", "2027-03-03"]] });   // Mi 3.3.: Diensttag der Folge
    expect(gutschriftTag(x.m, x.p, "2027-03-03").stunden).toBe(11);              // 38,5 h / 3,5
    const ohne = betrieb({ zyklus: LANG });
    /* Der Dienst hätte 12 h gezählt, das Tagessoll ist 11 h: Der Urlaub ändert das Konto um den Unterschied zum Dienst, nicht mehr. */
    expect(r2(saldo(ohne, MRZ) - saldo(x, MRZ))).toBe(1);
  });
  it.each([["urlaub"], ["krank"], ["schulung"], ["sonst"]])("%s über ganze Monate: Ist = Soll auf den Cent, zwölf Monate, Folge und Verteilung", (art) => {
    for (const person of [{}, { teilzeit: { aktiv: true, modus: "wochentage", wochentage: [0, 1, 2] }, wochenstunden: 24 },
      { springer: true, wochenstunden: 24, arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [0, 1, 3] }] },
      { springer: true, wochenstunden: 30, arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [0, 2, 4], stunden: { 0: 10, 2: 10, 4: 4 } }] }]) {
      const x = betrieb({ person, abwesenheiten: [[art, "2027-01-01", "2027-12-31"]] });
      for (let mo = 1; mo <= 12; mo++) expect(saldo(x, `2027-${String(mo).padStart(2, "0")}`), `${JSON.stringify(person)} ${mo}`).toBe(0);
    }
  });
  it("Arbeitszeitverteilung mit Stunden, die von den Vertragsstunden abweichen: Gutschrift im Verhältnis (Vertrag 24 h, hinterlegt 9 h)", () => {
    const x = betrieb({ person: { springer: true, wochenstunden: 24, arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [0, 1], stunden: { 0: 6, 1: 3 } }] },
      abwesenheiten: [["krank", "2027-02-01", "2027-02-07"]] });
    expect(gutschriftTag(x.m, x.p, "2027-02-01")).toEqual({ grundlage: "verteilung", stunden: 16, offen: false });   // bisher 6 h
    expect(gutschriftTag(x.m, x.p, "2027-02-02").stunden).toBe(8);                                                // bisher 3 h
    expect(am(() => istZeitraum(x.m, x.p, "2027-02-01", "2027-02-07"))).toBe(24);                                 // eine Woche krank = Wochenstunden
    expect(sollZeitraum(x.m, x.p, "2027-02-01", "2027-02-07")).toBe(24);
  });
  it("Freizeitausgleich und Freistellung: das Konto sinkt genau um das Tagessoll", () => {
    for (const art of ["ausgleich", "frei"]) {
      const ohne = betrieb(), x = betrieb({ abwesenheiten: [[art, "2027-03-04", "2027-03-04"]] });
      /* Ohne Abwesenheit zählte der Dienst 8 h; mit ihr zählt nichts, das Soll bleibt. */
      expect(r2(saldo(ohne, MRZ) - saldo(x, MRZ))).toBe(8);
      expect(am(() => istStunden(x.m, x.p, MRZ).gutgeschrieben)).toBe(0);
    }
  });
  it("ohne Modell unverändert: ohne Schichtfolge und ohne Verteilung nichts gutgeschrieben, als ungeklärt gezählt", () => {
    const x = betrieb({ person: { springer: true }, abwesenheiten: [["urlaub", "2027-03-01", "2027-03-05"]] });
    expect(gutschriftTag(x.m, x.p, "2027-03-01")).toEqual({ grundlage: "werktage", stunden: null, offen: true });
    expect(am(() => istStunden(x.m, x.p, MRZ))).toMatchObject({ gutgeschrieben: 0, verteilungOffen: 5 });
    /* Folge nur aus freien Tagen ohne Verteilung (neu angelegter Betrieb): Altregel, kein Plantag ⇒ 0 h. */
    const leer = betrieb({ zyklus: ["-", "-", "-", "-", "-", "-", "-"], abwesenheiten: [["urlaub", "2027-03-01", "2027-03-05"]] });
    expect(gutschriftTag(leer.m, leer.p, "2027-03-01")).toEqual({ grundlage: "werktage", stunden: null, offen: false });
    expect(am(() => istStunden(leer.m, leer.p, MRZ).gutgeschrieben)).toBe(0);
  });
  it("der Zeitnachweis zeigt je Tag dieselbe Gutschrift; die Zeilen ergeben das Ist des Monats", () => am(() => {
    const x = betrieb({ person: { rolle: "mitarbeiter" }, abwesenheiten: [["urlaub", "2027-03-01", "2027-03-14"]] });
    const z = zeitnachweisZeilen(x.m, x.p, MRZ).zeilen;
    const urlaub = z.filter((y) => y.art === "abwesenheit" && y.zaehlt);
    expect(urlaub.length).toBe(10);                                              // zehn Diensttage der Folge in den zwei Wochen
    for (const y of urlaub) expect(y).toMatchObject({ status: "Gutschrift", zaehlt: 7.33 });
    expect(Math.abs(z.reduce((a, y) => a + (y.zaehlt || 0), 0) - istStunden(x.m, x.p, MRZ).gesamt)).toBeLessThanOrEqual(0.06);
  }));
});

/* ------------------------------------ 3. Feiertag ------------------------------------ */
describe("3. Feiertag nach Schichtfolge und Regel des Betriebs", () => {
  const KARFR = "2027-03-26", OSTERMO = "2027-03-29";
  it("Standard ohne hinterlegte Regel: Soll entfällt am Diensttag, am freien Tag wirkt der Feiertag nicht", () => {
    const { m, p } = betrieb();
    expect(feiertagsregelVon(m)).toEqual(FEIERTAGSREGEL_STANDARD);
    expect(feiertag(KARFR, "HE")).toBeTruthy();
    expect(sollTag(m, p, KARFR)).toEqual({ grundlage: "folge", arbeitstag: true, feiertag: true, stunden: 0 });
    /* Ostermontag 2027: in dieser Folge frei ⇒ nichts entfällt, nichts wird gemindert. */
    expect(sollTag(m, p, OSTERMO)).toEqual({ grundlage: "folge", arbeitstag: false, feiertag: true, stunden: 0 });
  });
  it("keine Doppelgutschrift: Urlaub oder Krankheit am Feiertag-Diensttag schreibt nichts gut, das Soll ist schon entfallen", () => {
    for (const art of ["urlaub", "krank", "schulung", "sonst"]) {
      const ohne = betrieb(), x = betrieb({ abwesenheiten: [[art, KARFR, KARFR]] });
      expect(gutschriftTag(x.m, x.p, KARFR).stunden).toBe(0);
      expect(am(() => istStunden(x.m, x.p, MRZ).gutgeschrieben)).toBe(0);
      /* Gearbeitet zählte der Feiertagsdienst 8 h über dem Soll; abwesend zählt nichts — nie Sollabzug UND Gutschrift (bisher +7,7 h). */
      expect(r2(saldo(ohne, MRZ) - saldo(x, MRZ))).toBe(8);
    }
  });
  it("ein Monat Urlaub über Karfreitag (Diensttag) und Ostermontag (frei): Gutschrift = Soll, nicht Soll + Feiertag", () => {
    const x = betrieb({ abwesenheiten: [["urlaub", ...GANZ]] });
    const soll = sollMonat(x.m, x.p, MRZ);
    expect(V4_DIENSTTAGE_MRZ).toBe(23);
    expect(soll).toBe(r2(38.5 / 5.25 * (V4_DIENSTTAGE_MRZ - 1)));                // 22 Diensttage ohne den Karfreitag = 161,33 h
    expect(am(() => istStunden(x.m, x.p, MRZ).gutgeschrieben)).toBe(soll);
  });
  it("hinterlegte Regel „soll-bleibt“: der Feiertag ist ein gewöhnlicher Diensttag; Abwesenheit schreibt das Tagessoll gut (einmal)", () => {
    const std = betrieb(), x = betrieb({ einstellungen: { [FEIERTAGSREGEL_FELD]: { diensttag: "soll-bleibt" } }, abwesenheiten: [["krank", KARFR, KARFR]] });
    expect(feiertagsregelVon(x.m)).toEqual({ diensttag: "soll-bleibt", freierTag: "keine", hinterlegt: true });
    expect(sollTag(x.m, x.p, KARFR).stunden).toBeCloseTo(38.5 / 5.25, 10);
    expect(sollMonat(std.m, std.p, MRZ)).toBe(161.33);
    expect(sollMonat(x.m, x.p, MRZ)).toBe(r2(38.5 / 5.25 * V4_DIENSTTAGE_MRZ));   // der Karfreitag bleibt im Soll: 168,67 h statt 161,33 h
    expect(gutschriftTag(x.m, x.p, KARFR).stunden).toBe(7.3333);
    expect(am(() => istStunden(x.m, x.p, MRZ).gutgeschrieben)).toBe(7.33);
  });
  it("hinterlegte Regel „minderung“: Feiertag an einem Werktag, der nach der Folge frei ist, mindert das Soll um ein Tagessoll; Sonntag nicht", () => {
    const std = betrieb(), x = betrieb({ einstellungen: { [FEIERTAGSREGEL_FELD]: { freierTag: "minderung" } } });
    expect(sollTag(x.m, x.p, OSTERMO)).toMatchObject({ grundlage: "folge", arbeitstag: false, feiertag: true, minderung: true });
    expect(sollTag(x.m, x.p, OSTERMO).stunden).toBeCloseTo(-38.5 / 5.25, 10);
    expect(sollMonat(x.m, x.p, MRZ)).toBe(r2(38.5 / 5.25 * (V4_DIENSTTAGE_MRZ - 2)));   // 154 h statt 161,33 h
    /* Eine Abwesenheit am geminderten freien Tag schreibt nichts gut (nie negativ, nie doppelt). */
    expect(gutschriftTag(x.m, x.p, OSTERMO).stunden).toBe(0);
    /* Nur Werktage (Mo–Sa): Folge Mo–Fr, Weihnachten 2027 — der 25.12. (Sa, frei) mindert, der 26.12. (So, frei) nicht. */
    const woche = betrieb({ zyklus: ["F", "F", "F", "F", "F", "-", "-"], einstellungen: { [FEIERTAGSREGEL_FELD]: { freierTag: "minderung" } } });
    expect(sollTag(woche.m, woche.p, "2027-12-25").minderung).toBe(true);
    expect(sollTag(woche.m, woche.p, "2027-12-26")).toEqual({ grundlage: "folge", arbeitstag: false, feiertag: true, stunden: 0 });
    /* Diensttage bleiben beim Standard (Soll entfällt). */
    expect(sollTag(x.m, x.p, KARFR).stunden).toBe(0);
  });
  it("die Regel gilt nur für Schichtfolge und Verteilung: ohne Modell bleibt das Soll wie bisher", () => {
    for (const regel of [{ diensttag: "soll-bleibt" }, { freierTag: "minderung" }, { diensttag: "soll-bleibt", freierTag: "minderung" }]) {
      const std = betrieb({ person: { springer: true } }), x = betrieb({ person: { springer: true }, einstellungen: { [FEIERTAGSREGEL_FELD]: regel } });
      for (const ym of ["2027-01", "2027-03", "2027-05"]) expect(sollMonat(x.m, x.p, ym)).toBe(sollMonat(std.m, std.p, ym));
    }
  });
  it("Verteilung: „soll-bleibt“ wirkt am Arbeitstag, „minderung“ wirkt dort nicht (nur Schichtfolge)", () => {
    const person = { springer: true, wochenstunden: 24, arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [0, 1, 4] }] };
    const std = betrieb({ person });
    expect(sollTag(std.m, std.p, OSTERMO)).toMatchObject({ grundlage: "verteilung", feiertag: true, stunden: 0 });
    const bleibt = betrieb({ person, einstellungen: { [FEIERTAGSREGEL_FELD]: { diensttag: "soll-bleibt" } } });
    expect(sollTag(bleibt.m, bleibt.p, OSTERMO).stunden).toBe(8);
    const mind = betrieb({ person, einstellungen: { [FEIERTAGSREGEL_FELD]: { freierTag: "minderung" } } });
    expect(sollMonat(mind.m, mind.p, "2027-05")).toBe(sollMonat(std.m, std.p, "2027-05"));   // Christi Himmelfahrt (Do) ist frei: keine Minderung
  });
  it("ungültige Angabe wirkt nie (Standard) und wird vom Schreibweg abgewiesen; unverändert blockiert nicht", () => {
    for (const falsch of [{ diensttag: "nie" }, { freierTag: true }, { x: 1 }, "soll-bleibt", [], 3]) {
      expect(feiertagsregelFehler(falsch), JSON.stringify(falsch)).toBeTruthy();
      const { m } = betrieb({ einstellungen: { [FEIERTAGSREGEL_FELD]: falsch } });
      expect(feiertagsregelVon(m)).toEqual(FEIERTAGSREGEL_STANDARD);
      const pruefer = { [FEIERTAGSREGEL_FELD]: feiertagsregelFehler };
      expect(bestandKontoregelnFehler(null, { mandanten: [m] }, pruefer)).toMatchObject({ feld: `mandanten[0].einstellungen.${FEIERTAGSREGEL_FELD}` });
      expect(bestandKontoregelnFehler({ mandanten: [m] }, { mandanten: [m] }, pruefer)).toBeNull();
    }
    for (const gut of [undefined, null, {}, { diensttag: "soll-entfaellt" }, { diensttag: "soll-bleibt", freierTag: "minderung" }]) expect(feiertagsregelFehler(gut)).toBeNull();
  });
});
/** Diensttage der V4-Folge im März 2027 (gezählt aus der Folge, Anker 29.12.2025, ohne Feiertagsabzug). */
const V4_DIENSTTAGE_MRZ = (() => { let n = 0; for (let d = "2027-03-01"; d <= "2027-03-31"; d = addDays(d, 1)) { const i = (((Date.parse(d) - Date.parse("2025-12-29")) / 864e5) % 28 + 28) % 28; if (V4[i] !== "-") n++; } return n; })();

/* ------------------------------ 4. Vertragsstunden maßgeblich ------------------------------ */
describe("4. Vertragsstunden sind maßgeblich, das Modell verteilt nur", () => {
  /* 28 Tage ohne gesetzlichen Feiertag in Hessen: 1.–28.2.2027. */
  it.each([["V4, 8-h-Dienste (rund 168 h Dienstzeit im Zyklus)", V4], ["lange Dienste (12 h, rund 182 h je Monat)", LANG]])
  ("%s: ein ganzer Zyklus ergibt genau 4 · Wochenstunden Soll — für 38,5 h, 30 h und 20 h", (_n, zyklus) => {
    for (const w of [38.5, 30, 20]) {
      const { m, p } = betrieb({ zyklus, person: { wochenstunden: w } });
      expect(sollZeitraum(m, p, "2027-02-01", "2027-02-28")).toBe(4 * w);
      /* Die Stunden der Dienste im Zyklus (12 h · 14 = 168 h bzw. 8 h · 21 = 168 h) erhöhen das Soll nicht. */
    }
  });
  it("die Gutschrift eines ganzen Zyklus Abwesenheit ist 4 · Wochenstunden, gleich welche Vorlage", () => {
    for (const zyklus of [V4, LANG]) {
      const x = betrieb({ zyklus, person: { wochenstunden: 30 }, abwesenheiten: [["krank", "2027-02-01", "2027-02-28"]] });
      expect(am(() => istZeitraum(x.m, x.p, "2027-02-01", "2027-02-28"))).toBe(120);
    }
  });
  it("das Jahressoll einer Folge weicht vom Jahressoll nach Vertrag (Mo–Fr) nur um die Lage der Feiertage ab", () => {
    for (const zyklus of [V4, LANG]) {
      const { m, p } = betrieb({ zyklus });
      let folge = 0, vertrag = 0;
      for (let mo = 1; mo <= 12; mo++) { const ym = `2027-${String(mo).padStart(2, "0")}`; folge += sollMonat(m, p, ym); vertrag += vertragsstundenMonat(m, p, ym); }
      /* 365 Tage = 52 Wochen + 1 Tag; Hessen 2027: zehn gesetzliche Feiertage. Der Unterschied bleibt unter zwei Wochen Arbeitszeit. */
      expect(Math.abs(folge - vertrag)).toBeLessThan(2 * 38.5);
      expect(folge).toBeLessThanOrEqual(38.5 * 365 / 7 + 0.01);
    }
  });
});

/* ------------------------------ 5. keine rückwirkende Änderung ------------------------------ */
describe("5. abgeschlossene Monate bleiben unberührt", () => {
  it("neuer Abschluss hält die Gutschrift fest (gt): spätere Änderung von Folge, Wochenstunden und Feiertagsregel ändert nichts", () => {
    const x = abschluss(betrieb({ abwesenheiten: [["urlaub", "2027-03-01", "2027-03-14"]] }), MRZ);
    const vorher = am(() => ({ soll: sollStunden(x.m, x.p, MRZ), ist: istStunden(x.m, x.p, MRZ), tag: gutschriftStunden(istTag(x.m, x.p, "2027-03-04")) }));
    expect(x.m.istEingefroren["p1|2027-03-04"]).toMatchObject({ a: ["urlaub"], pl: 1, gt: 7.3333 });
    expect(vorher.tag).toBe(7.3333);
    const p2 = { ...x.p, wochenstunden: 20 };
    const m2 = { ...x.m, personen: [p2], zyklus: { tage: LANG }, einstellungen: { ...x.m.einstellungen, [FEIERTAGSREGEL_FELD]: { diensttag: "soll-bleibt", freierTag: "minderung" } } };
    expect(am(() => ({ soll: sollStunden(m2, p2, MRZ), ist: istStunden(m2, p2, MRZ), tag: gutschriftStunden(istTag(m2, p2, "2027-03-04")) }))).toEqual(vorher);
    /* Der offene Folgemonat rechnet dagegen mit dem neuen Stand. */
    expect(am(() => sollStunden(m2, p2, "2027-04"))).not.toBe(am(() => sollStunden(x.m, x.p, "2027-04")));
  });
  it("alter Abschluss ohne festgehaltene Gutschrift: weiter Wochenstunden / 5 je Plantag, auch am Feiertag (wie damals gerechnet)", () => {
    const x = abschluss(betrieb({ abwesenheiten: [["urlaub", "2027-03-22", "2027-03-28"]] }), MRZ);
    /* So sah ein Abschluss vor der Änderung aus: Tage ohne gt, Monatssumme nach der Altregel. */
    for (const [k, e] of Object.entries(x.m.istEingefroren)) if (e && typeof e === "object" && "gt" in e) { const { gt: _gt, ...rest } = e; x.m.istEingefroren[k] = rest; }
    am(() => {
      expect(gutschriftStunden(istTag(x.m, x.p, "2027-03-22"))).toBe(7.7);
      expect(gutschriftStunden(istTag(x.m, x.p, "2027-03-26"))).toBe(7.7);       // Karfreitag: damals gutgeschrieben, bleibt so
    });
  });
  it("offener Monat: die neue Regel gilt sofort (kein Abschluss, kein Bestandsschutz)", () => {
    const x = betrieb({ abwesenheiten: [["urlaub", "2027-03-22", "2027-03-28"]] });
    am(() => {
      expect(gutschriftStunden(istTag(x.m, x.p, "2027-03-22"))).toBe(7.3333);
      expect(gutschriftStunden(istTag(x.m, x.p, "2027-03-26"))).toBe(0);
    });
  });
});

/* ------------------------------------ 6. eine Rechenstelle ------------------------------------ */
describe("6. eine Rechenstelle", () => {
  const wurzel = path.resolve(import.meta.dirname, "..");
  const quelle = (d) => readFileSync(path.join(wurzel, d), "utf8");
  const ohneKommentar = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  it("Engine und Einfrieren lesen gutschriftTag; die alte Grundlage nach der Verteilung allein wird nicht mehr gerechnet", () => {
    for (const d of ["server/lib/engine/plan.mjs", "server/lib/isteinfrieren.mjs"]) {
      const q = ohneKommentar(quelle(d));
      expect(q, d).toMatch(/gutschriftTag\(/);
      expect(q, d).not.toMatch(/gutschriftGrundlage\(/);
    }
  });
  it("Selbsttest (src/pruefung.jsx): Soll und Gutschrift kommen aus monatssoll.mjs, keine eigene Rechnung nach Werktagen", () => {
    const q = ohneKommentar(quelle("src/pruefung.jsx"));
    expect(q).toMatch(/import \{[^}]*\bsollMonat\b[^}]*\} from "\.\.\/server\/lib\/monatssoll\.mjs"/);
    expect(q).not.toMatch(/wochenstunden\s*\/\s*5/);
    expect(q).not.toMatch(/dow\(d\) < 5 && !feiertagFuer\(m, d, p\)\) t\+\+/);
  });

  it("vertragsstundenMonat und sollTag weisen Booleans, Arrays und Leerstrings bei wochenstunden ab", () => {
    const x = betrieb({});
    for (const falsch of [true, false, [40], {}, "", "   "]) {
      const p = { ...x.p, wochenstunden: falsch };
      expect(vertragsstundenMonat(x.m, p, "2027-02"), String(falsch)).toBe(0);
      expect(sollTag(x.m, p, "2027-02-01").stunden, String(falsch)).toBe(0);
    }
    expect(vertragsstundenMonat(x.m, { ...x.p, wochenstunden: "40" }, "2027-02")).toBe(160);
    for (const falsch of [undefined, null, true, false, [40], {}, "", "   ", -5]) {
      const p = { ...x.p, wochenstunden: falsch };
      expect(Number.isNaN(sollMonat(x.m, p, "2027-02")), `sollMonat ${String(falsch)}`).toBe(true);
      expect(Number.isNaN(sollZeitraum(x.m, p, "2027-02-01", "2027-02-07")), `sollZeitraum ${String(falsch)}`).toBe(true);
    }
    expect(sollMonat(x.m, { ...x.p, wochenstunden: 0 }, "2027-02")).toBe(0);
  });
});
