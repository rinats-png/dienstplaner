/* ==========================================================================
   INTELLIGENCE — F7A: TABELLE → ZEILEN DER VORSCHAU UND EINSTUFUNG (WP-I19 Teil 2)

   Deterministisch, ohne Modell, ohne Netz, nur erfundene Daten. Feste Daten über den Parameter `heute` (zeit-ok: feste Eingaben).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { altplanZeilenAusTabelle } from "../server/lib/intelligence/funktionen/altplan-tabelle.mjs";
import { altplanVorschau, ALTPLAN_GRENZEN } from "../server/lib/intelligence/funktionen/altplan.mjs";
import { bestand, S } from "./intelligence-gateway-fixture.mjs";

const lies = (t, o) => altplanZeilenAusTabelle(t, o);

describe("Liste: eine Zeile je Dienst", () => {
  it("eindeutige Spalten, auch „Nachn.“ und „Vorn.“; Titelzeile davor wird übergangen; Herkunft je Zeile", () => {
    const r = lies([["Dienstplan Station"], ["Nachn.", "Vorn.", "Datum", "Kürzel", "Von", "Bis"], ["Alt", "Anna", "04.11.2026", "F", "6:00", "14:00"],
      [null, null, null, null], ["Bunt", "Berta", "2026-11-05", "S", null, null]]);
    expect(r.status).toBe("ok");
    expect(r.aufbau).toBe("liste");
    expect(r.zeilen).toEqual([{ nachname: "Alt", vorname: "Anna", datum: "2026-11-04", kuerzel: "F", beginn: "06:00", ende: "14:00" },
      { nachname: "Bunt", vorname: "Berta", datum: "2026-11-05", kuerzel: "S" }]);
    expect(r.herkunft).toEqual([{ zeile: 3 }, { zeile: 5 }]);
    expect(r.uebersprungen).toEqual([]);
  });
  it("unlesbares Datum oder überlanges Feld: Zeile wird mit Grund gemeldet, nie geraten", () => {
    const r = lies([["Personalnummer", "Datum", "Dienst"], ["100001", "4.11.26", "F"], ["100001", "31.02.2026", "F"], ["100002", "04.11.2026", "x".repeat(65)], ["100002", "05.11.2026", "F"]]);
    expect(r.zeilen).toEqual([{ personalnummer: "100002", datum: "2026-11-05", kuerzel: "F" }]);
    expect(r.uebersprungen).toEqual([{ zeile: 2, grund: "datum" }, { zeile: 3, grund: "datum" }, { zeile: 4, grund: "zu_lang" }]);
  });
  it("Excel-Datumszelle wird gelesen", () => {
    const r = lies([["Persnr", "Datum", "Dienst"], [100001, { typ: "datum", roh: 46330, text: "x" }, "F"]]);
    expect(r.zeilen).toEqual([{ personalnummer: "100001", datum: "2026-11-04", kuerzel: "F" }]);
  });
});

describe("Matrix: eine Zeile je Person, eine Spalte je Tag", () => {
  it("Datumsspalten; leere Zellen erzeugen keine Zeile; „Nachname, Vorname“ wird getrennt", () => {
    const r = lies([["Name", "04.11.2026", "05.11.2026"], ["Alt, Anna", "F", null], ["Berta Bunt", "-", "S"]]);
    expect(r.aufbau).toBe("matrix");
    expect(r.zeilen).toEqual([{ nachname: "Alt", vorname: "Anna", datum: "2026-11-04", kuerzel: "F" }, { name: "Berta Bunt", datum: "2026-11-04", kuerzel: "-" },
      { name: "Berta Bunt", datum: "2026-11-05", kuerzel: "S" }]);
    expect(r.herkunft).toEqual([{ zeile: 2, spalte: 2 }, { zeile: 3, spalte: 2 }, { zeile: 3, spalte: 3 }]);
  });
  it("Tage ohne Jahr nur mit ausdrücklich genanntem Jahr", () => {
    const t = [["Personalnummer", "04.11.", "05.11."], ["100001", "F", "S"]];
    expect(lies(t)).toMatchObject({ status: "nicht_erkannt", grund: "jahr_fehlt" });
    expect(lies(t, { jahr: 2026 }).zeilen.map((z) => z.datum)).toEqual(["2026-11-04", "2026-11-05"]);
  });
  it("doppelte Tagesspalte: nicht erkannt", () => {
    expect(lies([["Name", "04.11.2026", "04.11.2026"], ["A B", "F", "S"]])).toMatchObject({ status: "nicht_erkannt", grund: "spalten_mehrdeutig" });
  });
});

describe("nichts raten, keine Teilergebnisse", () => {
  it("unbekannter oder mehrdeutiger Kopf: nicht erkannt, keine Zellinhalte in der Antwort", () => {
    for (const [t, grund] of [[[["Wer", "Wann", "Was"], ["Anna Alt", "04.11.2026", "F"]], "kopf"],
      [[["Name", "Datum", "Dienst", "Schicht"], ["Anna Alt", "04.11.2026", "F", "S"]], "spalten_mehrdeutig"],
      [[["Datum", "Dienst"], ["04.11.2026", "F"]], "kopf"], [[], "kopf"], ["kein Feld", "kopf"]]) {
      const r = lies(t);
      expect(r).toEqual({ status: "nicht_erkannt", grund });
    }
  });
  it("mehr Zeilen als die Vorschau nimmt: nicht erkannt statt abgeschnitten", () => {
    const t = [["Personalnummer", "Datum", "Dienst"], ...Array.from({ length: ALTPLAN_GRENZEN.zeilen + 1 }, () => ["1", "04.11.2026", "F"])];
    expect(lies(t)).toEqual({ status: "nicht_erkannt", grund: "zu_gross" });
  });
});

const P = (id, vn, nn, pnr) => ({ id, vorname: vn, nachname: nn, personalnummer: pnr, rolle: "mitarbeiter", bereich: "e1", wochenstunden: 38, qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = () => ({ id: "m1", name: "Testheim", einheiten: [{ id: "e1", name: "Station" }], bundesland: "HB", einstellungen: { ruhezeit: 11, maxFolge: 6 },
  qualifikationen: [], dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
  personen: [{ ...P("l1", "Lena", "Brandt"), rolle: "leitung" }, P("a1", "Anna", "Alt", "100001"), P("a2", "Berta", "Bunt", "100002")],
  abweichungen: {}, abwesenheiten: [], krankmeldungen: [], notizen: {} });
const vorschau = (zeilen) => altplanVorschau({ sitzung: S.leitung, anfrage: { zeilen }, heute: "2026-11-02", ladeBestand: async () => bestand(betrieb()),
  schalter: { prozess: () => "an", laufzeit: () => "an" }, funktionenFreigegeben: ["F7A"] });

describe("Einstufung sicher / bitte prüfen / nicht erkannt (nur Zeilennummern)", () => {
  it("Personalnummer ohne Befund ist sicher; Name, Zeitabweichung und Ruhezeit bitte prüfen; Unbekanntes und Doppeltes nicht erkannt", async () => {
    const r = await vorschau([
      { personalnummer: "100001", datum: "2026-11-04", kuerzel: "F" },                                     // 1 sicher
      { name: "Berta Bunt", datum: "2026-11-04", kuerzel: "F" },                                           // 2 nur Name
      { personalnummer: "100001", datum: "2026-11-09", kuerzel: "F", beginn: "07:00", ende: "14:00" },     // 3 Zeit weicht ab
      { personalnummer: "100002", datum: "2026-11-11", kuerzel: "S" },                                     // 4 Ruhezeit zum Folgetag
      { personalnummer: "100002", datum: "2026-11-12", kuerzel: "F" },                                     // 5 Ruhezeit
      { personalnummer: "100001", datum: "2026-11-16", kuerzel: "QQ" },                                    // 6 Kürzel unbekannt
      { personalnummer: "999999", datum: "2026-11-16", kuerzel: "F" },                                     // 7 Person unbekannt
      { personalnummer: "100001", datum: "2026-11-18", kuerzel: "F" }, { personalnummer: "100001", datum: "2026-11-18", kuerzel: "S" }, // 8, 9 doppelt
      { personalnummer: "100001", datum: "2026-11-20", kuerzel: "Urlaub" },                                // 10 Abwesenheit: nicht eingestuft
    ]);
    expect(r.einstufung).toEqual({ sicher: [1], bittePruefen: [2, 3, 4, 5], nichtErkannt: [6, 7, 8, 9] });
  });
  it("von der Tabelle bis zur Vorschau", async () => {
    const t = lies([["Personalnummer", "04.11.2026"], ["100001", "F"]]);
    const r = await vorschau(t.zeilen);
    expect(r.einstufung).toEqual({ sicher: [1], bittePruefen: [], nichtErkannt: [] });
  });
});
