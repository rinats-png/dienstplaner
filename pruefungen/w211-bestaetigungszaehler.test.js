/* ==========================================================================
   W211 Teil 1 (N-09 b/c, Betreiberentscheidung 06.12.2026): Differenzlücke bei den Bestätigungszählern des Betriebsrats.
   Die Zähler (`bestaetigungenBetriebsrat`, sicht.mjs) zählten live: zwei Abrufe vor und nach einer Bestätigung ergaben deren
   Differenz. Geschlossen wird ohne Abfragebudget und ohne Leseprotokoll (F18 unverändert) durch die Form der Ausgabe:
   D1 Ein Monat, der nicht abschließend ist (nicht abgeschlossen oder noch in der Nachbestätigungsfrist), ergibt KEINE Zeile — auch keine
      neue Zelle. Eine neue Bestätigung ändert die Ausgabe nicht (Differenz leer).
   D2 Nach Abschluss UND Ablauf der Frist stehen die Zähler (k-unterdrückt, wie bisher).
   D3 Ein Monat, der je wiedergeöffnet wurde (Verlauf „wiederoeffnung“), bleibt dauerhaft ohne Zähler: ein früher ausgegebener Wert
      ließe sich sonst mit dem neuen differenzieren.
   D4 Komplementärunterdrückung: Ist in einer Gruppe (Monat, Regel) genau eine Zelle unter k, wird auch die kleinste Zahl der Gruppe unterdrückt.
   D5 Wiederholte Abfragen: die Ausgabe ist reine Funktion des Bestands (kein Zustand, kein Budget); 50 Abrufe ergeben dasselbe.
   D6 Ohne Sichtkontext mit Betrieb und Tag (reine Prüfungen) bleibt das alte Verhalten (datenschutz-schutz.test.js).
   D7 Über die Sicht (bestandFuerRolle) bekommt der Betriebsrat nur abschließende Monate.
   Synthetische Daten. Offen (N09-RUECKSCHLUSS.md): eine Bestätigung, die später für einen schon abschließenden Monat entsteht.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { bestaetigungenBetriebsrat } from "../server/lib/sicht.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";

const ruhe = { regel: "ruhezeitBetrieb", stufe: "achtung" };
const nacht = { regel: "ruhezeitGesetz", stufe: "recht" };
const eintrag = (n, monat, b = ruhe, stufe = "achtung") => Array.from({ length: n }, (_, i) =>
  ({ id: `${monat}-${b.regel}-${stufe}-${i}`, personId: "p1", datum: `${monat}-10`, dienstId: "F", aktion: "einteilen", stufe, befunde: [b] }));
const abschluss = (extra = {}) => ({ abgeschlossen: true, am: "2026-10-03T08:00:00.000Z", verlauf: [{ art: "abschluss" }], ...extra });
const betrieb = (ma = {}) => ({ id: "m1", einstellungen: {}, monatsabschluss: ma });
const ctx = (ma, tag) => ({ betrieb: betrieb(ma), laufenderTag: tag });
const HEUTE = "2026-12-06";

describe("W211 N-09: Differenzlücke der Bestätigungszähler", () => {
  it("D1 Monat nicht abschließend: keine Zeile, eine neue Bestätigung ändert die Ausgabe nicht", () => {
    const offen = ctx({}, HEUTE);                                                            // nicht abgeschlossen
    const vorher = bestaetigungenBetriebsrat(eintrag(7, "2026-11"), offen);
    const nachher = bestaetigungenBetriebsrat([...eintrag(7, "2026-11"), ...eintrag(1, "2026-11", nacht)], offen);
    expect(vorher).toEqual([]);
    expect(nachher).toEqual(vorher);                                                         // auch keine neue Zelle
    /* abgeschlossen, aber noch in der Nachbestätigungsfrist (14 Tage nach Monatsende) */
    const frist = ctx({ "2026-11": abschluss() }, "2026-12-10");
    expect(bestaetigungenBetriebsrat(eintrag(7, "2026-11"), frist)).toEqual([]);
    expect(bestaetigungenBetriebsrat([...eintrag(7, "2026-11"), ...eintrag(1, "2026-11", nacht)], frist)).toEqual([]);
  });
  it("D2 abgeschlossen und Frist vorbei: die Zähler stehen, k-unterdrückt", () => {
    const c = ctx({ "2026-11": abschluss() }, "2026-12-15");
    const zeilen = bestaetigungenBetriebsrat(eintrag(7, "2026-11"), c);
    expect(zeilen).toEqual([{ monat: "2026-11", regel: "ruhezeitBetrieb", stufe: "achtung", anzahl: 7 }]);
    expect(bestaetigungenBetriebsrat(eintrag(4, "2026-11"), c)[0].anzahl).toBe("<5");
  });
  it("D3 je wiedergeöffneter Monat bleibt dauerhaft ohne Zähler, auch nach erneutem Abschluss", () => {
    const wieder = abschluss({ verlauf: [{ art: "abschluss" }, { art: "wiederoeffnung" }, { art: "abschluss" }] });
    expect(bestaetigungenBetriebsrat(eintrag(7, "2026-11"), ctx({ "2026-11": wieder }, "2027-03-01"))).toEqual([]);
    const korrektur = abschluss({ revisionen: [{ nr: 1 }] });
    expect(bestaetigungenBetriebsrat(eintrag(7, "2026-11"), ctx({ "2026-11": korrektur }, "2027-03-01"))).toEqual([]);
  });
  it("D4 Komplementärunterdrückung: eine Zelle unter k verbirgt die kleinste Zahl der Gruppe", () => {
    const c = ctx({ "2026-11": abschluss() }, "2026-12-20");
    const z = bestaetigungenBetriebsrat([...eintrag(9, "2026-11", ruhe, "achtung"), ...eintrag(6, "2026-11", ruhe, "hinweis"), ...eintrag(2, "2026-11", ruhe, "recht")], c);
    const nach = Object.fromEntries(z.map((x) => [x.stufe, x.anzahl]));
    expect(nach).toEqual({ achtung: 9, hinweis: "unterdrückt", recht: "<5" });
    /* ohne unterdrückte Zelle bleibt alles stehen; eine einzelne Zahl neben einer unterdrückten ist die kleinste und wird verborgen */
    const alle = bestaetigungenBetriebsrat([...eintrag(9, "2026-11", ruhe, "achtung"), ...eintrag(6, "2026-11", ruhe, "hinweis")], c);
    expect(alle.map((x) => x.anzahl)).toEqual([9, 6]);
    /* eine andere Regel im selben Monat ist eine andere Gruppe */
    const getrennt = bestaetigungenBetriebsrat([...eintrag(2, "2026-11", ruhe, "recht"), ...eintrag(8, "2026-11", nacht, "achtung")], c);
    expect(getrennt.find((x) => x.regel === "ruhezeitGesetz").anzahl).toBe(8);
  });
  it("D5 wiederholte Abfragen: reine Funktion, kein Zustand, kein Budget", () => {
    const c = ctx({ "2026-11": abschluss() }, "2026-12-20");
    const quelle = [...eintrag(9, "2026-11"), ...eintrag(5, "2026-11", nacht)];
    const erste = JSON.stringify(bestaetigungenBetriebsrat(quelle, c));
    for (let i = 0; i < 50; i++) expect(JSON.stringify(bestaetigungenBetriebsrat(quelle, c))).toBe(erste);
  });
  it("D6 (G1) ohne Betrieb oder ohne Tag: fail-closed, keine Zählung", () => {
    expect(bestaetigungenBetriebsrat(eintrag(7, "2026-11"))).toEqual([]);
    expect(bestaetigungenBetriebsrat(eintrag(7, "2026-11"), { betrieb: betrieb({ "2026-11": abschluss() }) })).toEqual([]);
    expect(bestaetigungenBetriebsrat(eintrag(7, "2026-11"), { laufenderTag: "2026-12-20" })).toEqual([]);
  });
  it("D8 (M1) Einträge mit Serverzeit nach der Frist lassen die Ausgabe unverändert; Altbestand ohne zeit zählt", () => {
    const c = ctx({ "2026-11": abschluss() }, "2026-12-20");                      // Frist endet am 2026-12-14
    const spaet = (n, b = ruhe, stufe = "achtung") => eintrag(n, "2026-11", b, stufe).map((e, i) => ({ ...e, id: `${e.id}-s${i}`, zeit: "2026-12-16T09:00:00.000Z" }));
    const fruehe = eintrag(5, "2026-11").map((e) => ({ ...e, zeit: "2026-12-02T09:00:00.000Z" }));
    const basis = JSON.stringify(bestaetigungenBetriebsrat(fruehe, c));
    expect(JSON.parse(basis)).toEqual([{ monat: "2026-11", regel: "ruhezeitBetrieb", stufe: "achtung", anzahl: 5 }]);
    expect(JSON.stringify(bestaetigungenBetriebsrat([...fruehe, ...spaet(1)], c))).toBe(basis);               // Zählplus
    expect(JSON.stringify(bestaetigungenBetriebsrat([...fruehe, ...spaet(6, ruhe, "hinweis")], c))).toBe(basis); // neue Stufe
    expect(JSON.stringify(bestaetigungenBetriebsrat([...fruehe, ...spaet(2, nacht, "recht")], c))).toBe(basis);  // neue Regel
    expect(bestaetigungenBetriebsrat(eintrag(5, "2026-11"), c)[0].anzahl).toBe(5);                              // ohne zeit: zählt
    const amEnde = eintrag(1, "2026-11").map((e) => ({ ...e, id: "ende", zeit: "2026-12-14T23:59:00.000Z" }));
    expect(bestaetigungenBetriebsrat([...fruehe, ...amEnde], c)[0].anzahl).toBe(6);                             // letzter Fristtag zählt
  });
});

describe("W211 N-09: über die Sicht des Betriebsrats", () => {
  beforeAll(() => { vi.useFakeTimers({ now: new Date("2026-12-20T10:00:00Z"), toFake: ["Date"] }); });
  afterAll(() => { vi.useRealTimers(); });
  const gesamt = () => ({ version: 1, stand: 1, mandanten: [{ id: "m1", einheiten: [{ id: "e1" }],
    personen: [{ id: "b1", vorname: "B", nachname: "R", rolle: "betriebsrat", status: "aktiv", bereich: "ALLE" }],
    einstellungen: {}, monatsabschluss: { "2026-10": abschluss(), "2026-11": abschluss() },
    bestaetigungen: [...eintrag(6, "2026-10"), ...eintrag(6, "2026-11"), ...eintrag(6, "2026-12")] }] });
  it("D7 der Betriebsrat sieht nur die abschließenden Monate (Oktober, November; Dezember läuft)", () => {
    const sicht = bestandFuerRolle(gesamt(), { rolle: "betriebsrat", person: "b1", betrieb: 0 });
    const z = sicht.mandanten[0].bestaetigungen;
    expect(z.map((x) => x.monat)).toEqual(["2026-10", "2026-11"]);
    expect(JSON.stringify(sicht.mandanten[0].bestaetigungen)).not.toContain("2026-12");
  });
});
