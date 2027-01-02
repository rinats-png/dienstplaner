/* ==========================================================================
   INTELLIGENCE — F7A: TABELLE → ZEILEN DER VORSCHAU UND EINSTUFUNG (WP-I19 Teil 2)

   Deterministisch, ohne Modell, ohne Netz, nur erfundene Daten. Feste Daten über den Parameter `heute` (zeit-ok: feste Eingaben).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  altplanZeilenAusTabelle,
  altplanStrukturAusTabelle,
  KOPF_SUCHE,
  legendeAusTabelle,
  zelleAnalysieren,
  schichtEintraegeAusText,
  mappingSammlungErstellen,
  mappingBestaetigen,
  mappingBearbeiten,
  mappingWiderrufen,
  mappingAufloesen,
  zuordnungScopeSchluessel,
  isoWocheTage,
} from "../server/lib/intelligence/funktionen/altplan-tabelle.mjs";
import { istAbwesenheitsHinweis, istDienstfreiHinweis } from "../server/lib/import/altplan-modell.mjs";
import { klassifiziereZellenStatus, zuordnenDienstplanEntwurf } from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import { parseAltplanText } from "../server/lib/import/parser-kern.mjs";
import { altplanVorschau, ALTPLAN_GRENZEN, ABWESENHEIT_HINWEIS } from "../server/lib/intelligence/funktionen/altplan.mjs";
import { altplanStrukturVorschau } from "../server/lib/import/schichtvorschau.mjs";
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

describe("ALT-04: Transponierte Matrix, Mehrfachschichten, Blöcke, Wochenpläne & Wochentagsschutz", () => {
  it("transponierte Matrix (Tage × Personen): altplanZeilenAusTabelle liest beide Kopfvarianten und schützt Duplikate / fehlendes Jahr", () => {
    const t = [
      ["Datum", "Alt, Anna", "100002"],
      ["04.11.2026", "F", "S"],
      ["05.11.2026", "N", null],
    ];
    const r = lies(t);
    expect(r.status).toBe("ok");
    expect(r.aufbau).toBe("matrix");
    expect(r.zeilen).toEqual([
      { nachname: "Alt", vorname: "Anna", datum: "2026-11-04", kuerzel: "F" },
      { personalnummer: "100002", datum: "2026-11-04", kuerzel: "S" },
      { nachname: "Alt", vorname: "Anna", datum: "2026-11-05", kuerzel: "N" },
    ]);
    expect(r.herkunft).toEqual([{ zeile: 2, spalte: 2 }, { zeile: 2, spalte: 3 }, { zeile: 3, spalte: 2 }]);
    expect(lies([["Datum", "Anna Alt", "Anna Alt"], ["04.11.2026", "F", "S"]])).toEqual({ status: "nicht_erkannt", grund: "spalten_mehrdeutig" });
    expect(lies([["Datum", "Anna Alt"], ["04.11.", "F"]])).toEqual({ status: "nicht_erkannt", grund: "jahr_fehlt" });
    expect(lies([["Datum", "Anna Alt"], ["04.11.2026", "F"], ["04.11.2026", "S"]])).toEqual({ status: "nicht_erkannt", grund: "spalten_mehrdeutig" });
    /* Kopf ohne Wort „Datum“ (direkte Datumszeile ab Zeile 2) */
    const ohneDatumWort = [["", "100001", "100002"], ["04.11.2026", "F+S", "N"]];
    expect(lies(ohneDatumWort).zeilen).toEqual([
      { personalnummer: "100001", datum: "2026-11-04", kuerzel: "F" },
      { personalnummer: "100001", datum: "2026-11-04", kuerzel: "S" },
      { personalnummer: "100002", datum: "2026-11-04", kuerzel: "N" },
    ]);
  });

  it("Matrix-Mehrfachschichten (F+S, F/S) bleiben als Array erhalten; Abwesenheitstexte mit Schrägstrich bleiben ungeteilt", () => {
    const r = lies([["Personalnummer", "04.11.2026", "05.11.2026"], ["100001", "F+S", "F/S"], ["100002", "Krank/AU", "N"]]);
    expect(r.zeilen).toEqual([
      { personalnummer: "100001", datum: "2026-11-04", kuerzel: "F" },
      { personalnummer: "100001", datum: "2026-11-04", kuerzel: "S" },
      { personalnummer: "100001", datum: "2026-11-05", kuerzel: "F" },
      { personalnummer: "100001", datum: "2026-11-05", kuerzel: "S" },
      { personalnummer: "100002", datum: "2026-11-04", kuerzel: "Krank/AU" },
      { personalnummer: "100002", datum: "2026-11-05", kuerzel: "N" },
    ]);
    const s = altplanStrukturAusTabelle(
      [["Personalnummer", "04.11.2026"], ["100001", "06:00-10:00 / 16:00-20:00"], ["100002", "22:00-06:00"]],
      { format: "xlsx", blatt: "Plan", dienstarten: betrieb().dienstarten, personen: betrieb().personen },
    );
    expect(s.eintraegeProPersonTag["id:a1|2026-11-04"]).toHaveLength(2);
    expect(s.eintraegeProPersonTag["id:a1|2026-11-04"].every((e) => e.geteilt === true)).toBe(true);
    expect(s.eintraegeProPersonTag["id:a2|2026-11-04"][0]).toMatchObject({ beginn: "22:00", ende: "06:00", ueberMitternacht: true, endTagOffset: 1 });
    expect(s.eintraegeProPersonTag["id:a1|2026-11-04"][0].quelle).toMatchObject({ format: "xlsx", blatt: "Plan", zeile: 2, spalte: 2, zelle: "B2", erkannteRolle: "dienst" });
  });

  it("Offset-/Mehrzeilenkopf, Standort/Gruppe/Schichtblock, wiederholte Tagesnummern & Wochenplan KW 45/2026", () => {
    const t = [
      [],
      ["", "Standort: Nord | Gruppe: Station B | Schichtblock: Tag | November 2026"],
      ["", "Personalnummer", 1, 2, 1, 2],
      ["", "100001", "F", "S", "S", "F"],
    ];
    const s = altplanStrukturAusTabelle(t, { dienstarten: betrieb().dienstarten, personen: betrieb().personen });
    expect(s.bloecke).toHaveLength(2);
    expect(s.bloecke[0]).toMatchObject({ standort: "Nord", gruppe: "Station B", schichtblock: "Tag", jahr: 2026, monat: 11, blockGeschuetzt: false });
    expect(s.eintraege.map((e) => e.datum)).toEqual(["2026-11-01", "2026-11-02", "2026-11-01", "2026-11-02"]);

    expect(isoWocheTage(2026, 45)).toEqual(["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08"]);
    const wMitJahr = altplanStrukturAusTabelle(
      [["KW 45/2026"], ["Personalnummer", "Mo", "Di", "Mi"], ["100001", "F", "S", "-"]],
      { dienstarten: betrieb().dienstarten, personen: betrieb().personen },
    );
    expect(wMitJahr.bloecke[0].blockGeschuetzt).toBe(false);
    expect(wMitJahr.eintraege.map((e) => e.datum)).toEqual(["2026-11-02", "2026-11-03", "2026-11-04"]);

    const wOhneJahr = altplanStrukturAusTabelle(
      [["KW 45"], ["Personalnummer", "Mo", "Di"], ["100001", "F", "S"]],
      { dienstarten: betrieb().dienstarten, personen: betrieb().personen },
    );
    expect(wOhneJahr.bloecke[0].blockGeschuetzt).toBe(true);
    expect(wOhneJahr.rueckfragen).toHaveLength(1);
    expect(wOhneJahr.rueckfragen[0].typ).toBe("wochenplan_zeitraum_fehlt");
  });

  it("Wochentags-Widerspruch: genau EINE Rückfrage je Block, kein stilles Verschieben, ganzer Block geschützt", () => {
    const t = [
      ["Personalnummer", "04.11.2026", "05.11.2026", "06.11.2026"],
      ["", "Mo", "Di", "Fr"], // 04.11.2026 ist Mi, 05.11.2026 ist Do, 06.11.2026 ist Fr
      ["100001", "F", "S", "F"],
    ];
    const s = altplanStrukturAusTabelle(t, { dienstarten: betrieb().dienstarten, personen: betrieb().personen });
    expect(s.status).toBe("klaeren");
    expect(s.bloecke[0].blockGeschuetzt).toBe(true);
    expect(s.rueckfragen.filter((f) => f.typ === "wochentag_konflikt")).toHaveLength(1);
    expect(s.rueckfragen[0].anzahlKonflikte).toBe(2);
    expect(s.eintraege.map((e) => e.datum)).toEqual(["2026-11-04", "2026-11-05", "2026-11-06"]);
    expect(s.eintraege.every((e) => e.quelle.status === "klaeren")).toBe(true);
  });

  it("Zellzustände strikt getrennt; Abwesenheit ohne Art/Diagnose; Farbe ohne Legende nur Hinweis; F mehrdeutig", () => {
    const t = [
      ["Personalnummer", "04.11.2026", "05.11.2026", "06.11.2026", "07.11.2026", "08.11.2026", "09.11.2026"],
      ["100001", "", "###", "#REF!", "-", "krank (Grippe)", { text: "", farbe: "#00ff00", bbox: [1, 2, 3, 4] }],
      ["100002", "F", { versteckt: true }, { unlesbar: true }, "frei", "QQ-Geheim", "x".repeat(70)],
    ];
    const s = altplanStrukturAusTabelle(t, { personen: betrieb().personen, dienstarten: [] });
    const raw = JSON.stringify(s);
    expect(raw).not.toContain("Grippe");
    expect(raw).not.toContain("krank (");
    expect(raw).not.toContain("QQ-Geheim");
    expect(s.eintraege.find((e) => e.datum === "2026-11-05" && e.personSchluessel === "id:a1")).toMatchObject({ zellZustand: "nicht_sichtbar" });
    expect(s.eintraege.find((e) => e.datum === "2026-11-06" && e.personSchluessel === "id:a1")).toMatchObject({ zellZustand: "nicht_lesbar" });
    expect(s.eintraege.find((e) => e.datum === "2026-11-07" && e.personSchluessel === "id:a1")).toMatchObject({ zellZustand: "dienstfrei" });
    expect(s.eintraege.find((e) => e.datum === "2026-11-08" && e.personSchluessel === "id:a1")).toMatchObject({ zellZustand: "abwesenheit", hinweis: ABWESENHEIT_HINWEIS });
    expect(s.eintraege.find((e) => e.datum === "2026-11-09" && e.personSchluessel === "id:a1")).toMatchObject({
      zellZustand: "leer", farbHinweis: "#00ff00", quelle: { status: "pruefen", zuordnungsgrund: "farbe_ohne_legende_nur_hinweis", bbox: [1, 2, 3, 4] },
    });
    expect(s.eintraege.find((e) => e.datum === "2026-11-04" && e.personSchluessel === "id:a2").quelle).toMatchObject({
      status: "klaeren", zuordnungsgrund: "kuerzel_mehrdeutig_f",
    });
    expect(s.eintraege.find((e) => e.datum === "2026-11-09" && e.personSchluessel === "id:a2")).toMatchObject({ zellZustand: "nicht_lesbar" });

    const prev = altplanStrukturVorschau({ tabelle: t, mandant: { ...betrieb(), dienstarten: [] } });
    expect(prev.abwesenheit).toEqual({ hinweis: ABWESENHEIT_HINWEIS, anzahl: 1 });
    expect(JSON.stringify(prev)).not.toContain("Grippe");
    expect(JSON.stringify(prev)).not.toContain("QQ-Geheim");
  });

  it("Legende mit Hash, Konflikt (F = Früh UND Frei) & strikt mandanten-/standort-/vorlagengebundene Mappings", () => {
    const legKonflikt = legendeAusTabelle([["Legende"], ["F", "Frühdienst 06:00-14:00"], ["F", "Frei"]]);
    expect(legKonflikt.legendeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(legKonflikt.konflikte).toHaveLength(1);
    expect(zuordnungScopeSchluessel({ mandantId: "m1", standortId: "s1" })).toBeNull();

    const s0 = mappingSammlungErstellen();
    expect(mappingBestaetigen(s0, { mandantId: "m1", rohCode: "F", typ: "kuerzel", ziel: { rolle: "dienst", dienstId: "F" }, bestaetigtVon: "l1", zeitpunkt: "2026-11-02T08:00:00Z" })).toMatchObject({ ok: false, code: "SCOPE_FEHLT" });

    const hashA = "a".repeat(64), hashB = "b".repeat(64);
    const angelegt = mappingBestaetigen(s0, {
      mandantId: "m1", standortId: "s1", vorlageId: "v1",
      typ: "kuerzel", rohCode: "F", ziel: { rolle: "dienst", dienstId: "F" },
      legendeHash: hashA, bestaetigtVon: "l1", zeitpunkt: "2026-11-02T08:00:00Z",
    });
    expect(angelegt.ok).toBe(true);
    /* Treffer nur im exakten Scope + unveränderter Legende. */
    expect(mappingAufloesen(angelegt.sammlung, { mandantId: "m1", standortId: "s1", vorlageId: "v1", typ: "kuerzel", rohCode: "F", aktLegendeHash: hashA })).toMatchObject({ status: "treffer", ziel: { rolle: "dienst", dienstId: "F" } });
    expect(mappingAufloesen(angelegt.sammlung, { mandantId: "m2", standortId: "s1", vorlageId: "v1", typ: "kuerzel", rohCode: "F", aktLegendeHash: hashA })).toEqual({ status: "kein_treffer" });
    expect(mappingAufloesen(angelegt.sammlung, { mandantId: "m1", standortId: "s2", vorlageId: "v1", typ: "kuerzel", rohCode: "F", aktLegendeHash: hashA })).toEqual({ status: "kein_treffer" });
    expect(mappingAufloesen(angelegt.sammlung, { mandantId: "m1", standortId: "s1", vorlageId: "v2", typ: "kuerzel", rohCode: "F", aktLegendeHash: hashA })).toEqual({ status: "kein_treffer" });
    /* Legendenänderung oder -konflikt erzwingt Neubestätigung. */
    expect(mappingAufloesen(angelegt.sammlung, { mandantId: "m1", standortId: "s1", vorlageId: "v1", typ: "kuerzel", rohCode: "F", aktLegendeHash: hashB })).toMatchObject({ status: "neu_bestaetigen", grund: "legende_geaendert" });
    expect(mappingAufloesen(angelegt.sammlung, { mandantId: "m1", standortId: "s1", vorlageId: "v1", typ: "kuerzel", rohCode: "F", aktLegendeHash: hashA, konfliktRollen: ["dienstfrei"] })).toMatchObject({ status: "neu_bestaetigen", grund: "legende_konflikt" });

    /* Bearbeiten (cross-scope gesperrt) & Widerrufen. */
    expect(mappingBearbeiten(angelegt.sammlung, { mandantId: "m2", standortId: "s1", vorlageId: "v1", id: angelegt.eintrag.id, ziel: { rolle: "dienstfrei" }, geaendertVon: "l2" })).toMatchObject({ ok: false, code: "NICHT_GEFUNDEN" });
    const bearbeitet = mappingBearbeiten(angelegt.sammlung, { mandantId: "m1", standortId: "s1", vorlageId: "v1", id: angelegt.eintrag.id, ziel: { rolle: "dienstfrei" }, geaendertVon: "l1", zeitpunkt: "2026-11-02T09:00:00Z" });
    expect(bearbeitet.ok).toBe(true);
    expect(bearbeitet.eintrag.version).toBe(2);
    const widerrufen = mappingWiderrufen(bearbeitet.sammlung, { mandantId: "m1", standortId: "s1", vorlageId: "v1", id: angelegt.eintrag.id, widerrufenVon: "l1", zeitpunkt: "2026-11-02T10:00:00Z" });
    expect(widerrufen.ok).toBe(true);
    expect(mappingAufloesen(widerrufen.sammlung, { mandantId: "m1", standortId: "s1", vorlageId: "v1", typ: "kuerzel", rohCode: "F", aktLegendeHash: hashA })).toEqual({ status: "kein_treffer" });
  });

  it("REV-938 P1/P2: kein Standort-Spoofing per Banner/Zelle, wtKonflikte erhält Abwesenheit/Unlesbar, Legendenkürzel maskiert & rückwirkender Blockschutz", () => {
    /* 1) P1: Untrusted Standort-Banner „s2“ bzw. Listenzelle „s2“ darf Mapping von s2 nicht unter o.standortId="s1" ziehen. */
    const mapS2 = mappingBestaetigen(mappingSammlungErstellen(), {
      mandantId: "m1", standortId: "s2", vorlageId: "v1",
      typ: "kuerzel", rohCode: "XF", ziel: { rolle: "dienstfrei" },
      legendeHash: null, bestaetigtVon: "l1", zeitpunkt: "2026-11-02T08:00:00Z",
    });
    const bannerTab = [
      ["Standort: s2"],
      ["Personalnummer", "04.11.2026"],
      ["100001", "XF"],
    ];
    const bannerRes = altplanStrukturAusTabelle(bannerTab, {
      mandantId: "m1", standortId: "s1", vorlageId: "v1", mappings: mapS2.sammlung,
      dienstarten: betrieb().dienstarten, personen: betrieb().personen,
    });
    expect(bannerRes.eintraege[0].quelle).toMatchObject({ status: "klaeren", zuordnungsgrund: "kuerzel_unbekannt" });

    const listeTab = [
      ["Personalnummer", "Datum", "Dienst", "Standort"],
      ["100001", "04.11.2026", "XF", "s2"],
    ];
    const listeS1 = altplanStrukturAusTabelle(listeTab, {
      mandantId: "m1", standortId: "s1", vorlageId: "v1", mappings: mapS2.sammlung,
      dienstarten: betrieb().dienstarten, personen: betrieb().personen,
    });
    expect(listeS1.eintraege[0].quelle).toMatchObject({ status: "klaeren", zuordnungsgrund: "kuerzel_unbekannt" });
    expect(listeS1.eintraege[0].standort).toBe("s2"); // rein beschreibend erhalten
    const listeS2 = altplanStrukturAusTabelle(listeTab, {
      mandantId: "m1", standortId: "s2", vorlageId: "v1", mappings: mapS2.sammlung,
      dienstarten: betrieb().dienstarten, personen: betrieb().personen,
    });
    expect(listeS2.eintraege[0].quelle).toMatchObject({ status: "sicher", zuordnungsgrund: "bestaetigte_zuordnung_scope" });

    /* 2) P2: wtKonflikte in matrix_transponiert und liste stuft nur sicher/pruefen herab. */
    const transWt = [
      ["Datum", "Wochentag", "100001", "100002"],
      ["04.11.2026", "Mo", "F", "krank (Grippe)"], // Mi != Mo
      ["05.11.2026", "Do", "#REF!", "###"],
    ];
    const rTrans = altplanStrukturAusTabelle(transWt, { dienstarten: betrieb().dienstarten, personen: betrieb().personen });
    expect(rTrans.bloecke[0].blockGeschuetzt).toBe(true);
    expect(rTrans.eintraege.find((e) => e.datum === "2026-11-04" && e.zellZustand === "dienst").quelle.status).toBe("klaeren");
    expect(rTrans.eintraege.find((e) => e.datum === "2026-11-04" && e.zellZustand === "abwesenheit").quelle.status).toBe("ausgeschlossen");
    expect(rTrans.eintraege.find((e) => e.datum === "2026-11-05" && e.zellZustand === "nicht_lesbar").quelle.status).toBe("nicht_lesbar");
    expect(rTrans.eintraege.find((e) => e.datum === "2026-11-05" && e.zellZustand === "nicht_sichtbar").quelle.status).toBe("nicht_sichtbar");

    const listeWt = [
      ["Personalnummer", "Datum", "Wochentag", "Dienst"],
      ["100001", "04.11.2026", "Mo", "F"],
      ["100001", "05.11.2026", "Do", "krank (Test)"],
      ["100001", "06.11.2026", "Fr", "#REF!"],
    ];
    const rListe = altplanStrukturAusTabelle(listeWt, { dienstarten: betrieb().dienstarten, personen: betrieb().personen });
    expect(rListe.bloecke[0].blockGeschuetzt).toBe(true);
    expect(rListe.eintraege[0].quelle.status).toBe("klaeren");
    expect(rListe.eintraege[1].quelle.status).toBe("ausgeschlossen");
    expect(rListe.eintraege[2].quelle.status).toBe("nicht_lesbar");

    /* 3) P2: Legendenkürzel bei Abwesenheit vollständig maskiert (kein Rohkürzel / keine Diagnose). */
    const leg = legendeAusTabelle([["Legende"], ["AU-GRIPPE", "Krankmeldung (Grippe)"], ["F", "Frühdienst 06:00-14:00"]]);
    expect(leg.eintraege[0]).toMatchObject({ kuerzel: null, normCode: null, rolle: "abwesenheit", bedeutung: ABWESENHEIT_HINWEIS });
    expect(leg.eintraege[1]).toMatchObject({ kuerzel: "F", rolle: "dienst" });
    expect(JSON.stringify(leg.eintraege)).not.toContain("AU-GRIPPE");
    expect(JSON.stringify(leg.eintraege)).not.toContain("Grippe");

    /* 4) P2: matrix_transponiert schützt frühere sicher/pruefen-Zeilen rückwirkend bei spätem jahr_fehlt. */
    const transRetro = [
      ["Datum", "100001", "100002"],
      ["04.11.2026", "F", "krank (Test)"],
      ["05.11.", "S", "F"],
    ];
    const rRetro = altplanStrukturAusTabelle(transRetro, { dienstarten: betrieb().dienstarten, personen: betrieb().personen });
    expect(rRetro.bloecke[0].blockGeschuetzt).toBe(true);
    expect(rRetro.bloecke[0].schutzGruende).toContain("jahr_fehlt");
    expect(rRetro.eintraege.find((e) => e.datum === "2026-11-04" && e.zellZustand === "dienst").quelle.status).toBe("klaeren");
    expect(rRetro.eintraege.find((e) => e.datum === "2026-11-04" && e.zellZustand === "abwesenheit").quelle.status).toBe("ausgeschlossen");
  });

  it("übernimmt SheetJS-Füllfarben aus o.zellFarben als prüfpflichtige Hinweise ohne stillen Verlust oder Raten (PR #955)", () => {
    const tab = [
      ["Personalnummer", "Name", "11.01.2027", "12.01.2027", "13.01.2027"],
      ["100001", "Eins, Anna", "F", "", ""],
    ];
    const s = altplanStrukturAusTabelle(tab, {
      format: "xlsx",
      personen: betrieb().personen,
      dienstarten: betrieb().dienstarten,
      zellFarben: {
        D2: { patternType: "solid", rgb: "DBEAFE" },
        E2: { patternType: "none", rgb: "00FFFFFF" },
      },
    });
    const d2 = s.eintraege.find((e) => e.datum === "2027-01-12");
    expect(d2).toMatchObject({
      zellZustand: "leer",
      farbHinweis: "#dbeafe",
      quelle: { status: "pruefen", zuordnungsgrund: "farbe_ohne_legende_nur_hinweis" },
    });
    expect(s.eintraege.find((e) => e.datum === "2027-01-13")).toBeUndefined();
  });

  it("Wave 8 P2-1/P2-2: 3-Wege-Angleichung der dienstfrei-/Feiertags-Marker und Kombi-Zellen (F/FT, FT+N, F (FT), U/FT, K/F)", () => {
    const freiTokens = ["FT", "Feiertag", "RT", "RD", "FZA", "GLZ", "WO", "WE"];
    for (const tok of freiTokens) {
      expect(istDienstfreiHinweis(tok), `altplan-modell ${tok}`).toBe(true);
      expect(zelleAnalysieren(tok).zellZustand, `altplan-tabelle ${tok}`).toBe("dienstfrei");
      expect(klassifiziereZellenStatus(tok).status, `pipeline ${tok}`).toBe("dienstfrei");
    }

    // Kombi-Zellen: Abwesenheit überlagert Feiertag/Dienst auch in altplan-modell / parseAltplanText
    for (const abw of ["U/FT", "K/F", "F (K)"]) {
      expect(istAbwesenheitsHinweis(abw), `istAbwesenheitsHinweis ${abw}`).toBe(true);
      expect(zelleAnalysieren(abw).zellZustand, `zelleAnalysieren ${abw}`).toBe("abwesenheit");
      expect(klassifiziereZellenStatus(abw).status, `pipeline ${abw}`).toBe("abwesenheit");
    }
    const holText = parseAltplanText({
      text: "Name;25.12.2026;26.12.2026;27.12.2026\nAlt, Anna;U/FT;K/F;RD",
      name: "hol.csv",
    });
    const datenZeile = holText.eintraege.filter((e) => e.quelle.zeile === 2 && e.quelle.spalte >= 2);
    expect(datenZeile.map((e) => e.zustand)).toEqual(["abwesenheit", "abwesenheit", "dienstfrei"]);
    expect(datenZeile.slice(0, 2).every((e) => e.anzeigeText === ABWESENHEIT_HINWEIS)).toBe(true);

    // Feiertags-Überlagerung ohne Phantom-Schicht "FT"
    expect(schichtEintraegeAusText("F/FT")).toEqual([
      expect.objectContaining({ kuerzel: "F", feiertagsMarker: true, geteilt: false }),
    ]);
    expect(schichtEintraegeAusText("FT+N")).toEqual([
      expect.objectContaining({ kuerzel: "N", feiertagsMarker: true, geteilt: false }),
    ]);
    expect(schichtEintraegeAusText("F (FT)")).toEqual([
      expect.objectContaining({ kuerzel: "F", feiertagsMarker: true, geteilt: false }),
    ]);
    // Echte Mehrfachschicht ohne FT bleibt geteilt: true
    expect(schichtEintraegeAusText("F+S").map((s) => [s.kuerzel, s.geteilt])).toEqual([["F", true], ["S", true]]);

    // Pipeline ordnet F/FT, FT+N, F (FT) auf F/N mit feiertagsMarker zu (ohne unbekannte Dienste)
    const entwurf = zuordnenDienstplanEntwurf(
      {
        kopfzeile: ["Name", "25.12.2026", "26.12.2026", "27.12.2026", "28.12.2026"],
        zeilen: [["Alt, Anna", "F/FT", "FT+N", "F (FT)", "U/FT"]],
      },
      {
        personen: [{ id: "p1", vorname: "Anna", nachname: "Alt" }],
        dienstarten: [
          { id: "F", kurz: "F", name: "Frühdienst" },
          { id: "N", kurz: "N", name: "Nachtdienst" },
        ],
      },
      { monat: "2026-12" },
    );
    expect(entwurf.unbekannteDienste).toEqual([]);
    expect(entwurf.zellenStatusZaehler.abwesenheit).toBe(1);
    expect(entwurf.zuordnungen.map((z) => [z.dienstId, z.feiertagsMarker])).toEqual([
      ["F", true],
      ["N", true],
      ["F", true],
    ]);
  });

  it("Wave 8 P2-5/P2-6/P3-2: KOPF_SUCHE=40, Hinweis bei leerer Spaltenüberschrift und Leerzeile vor transponierten Daten", () => {
    expect(KOPF_SUCHE).toBe(40);
    const meta17 = Array.from({ length: 17 }, (_, i) => [`Titel ${i + 1}`]);
    const t18 = [...meta17, ["Name", "01.12.2026", "02.12.2026"], ["Alt, Anna", "F", "S"]];
    expect(altplanZeilenAusTabelle(t18)).toMatchObject({ status: "ok", aufbau: "matrix" });
    expect(altplanStrukturAusTabelle(t18)).toMatchObject({ status: "ok" });

    const meta40 = Array.from({ length: 40 }, (_, i) => [`Titel ${i + 1}`]);
    const t41 = [...meta40, ["Name", "01.12.2026"], ["Alt, Anna", "F"]];
    expect(altplanZeilenAusTabelle(t41)).toEqual({ status: "nicht_erkannt", grund: "kopf" });
    expect(altplanStrukturAusTabelle(t41).status).toBe("nicht_erkannt");

    const leereSpalte = [
      ["Name", "01.12.2026", "", "03.12.2026"],
      ["Alt, Anna", "F", "S", "N"],
    ];
    const zLeer = altplanZeilenAusTabelle(leereSpalte);
    expect(zLeer.status).toBe("ok");
    expect(zLeer.hinweise).toEqual([
      expect.objectContaining({ code: "LEERE_SPALTENUEBERSCHRIFT", spalte: 3 }),
    ]);
    const sLeer = altplanStrukturAusTabelle(leereSpalte);
    expect(sLeer.rueckfragen).toEqual(expect.arrayContaining([
      expect.objectContaining({ typ: "leere_spaltenueberschrift", spalte: 3 }),
    ]));

    const transLeerzeile = [
      ["Datum", "100001", "100002"],
      ["", "", ""],
      ["03.03.2099", "F", "S"],
    ];
    expect(altplanZeilenAusTabelle(transLeerzeile)).toMatchObject({ status: "ok", aufbau: "matrix" });
  });

  it("Wave 8 C4: maxZeilen=20_000 (5.001 Zeilen akzeptiert) und zeilenOffset/spaltenOffset in tabelleMitZellFarben", () => {
    const gross = [
      ["Personalnummer", "Name", "11.01.2027"],
      ...Array.from({ length: 5000 }, (_, i) => [`P${i}`, `Test ${i}`, i === 0 ? "F" : ""]),
    ];
    expect(gross).toHaveLength(5001);
    const rGross = altplanStrukturAusTabelle(gross, {
      format: "xlsx",
      personen: betrieb().personen,
      dienstarten: betrieb().dienstarten,
    });
    expect(rGross.status).not.toBe("nicht_erkannt");

    // Chunk startet ab Zeile 11 (zeilenOffset=10) und Spalte C (spaltenOffset=2) -> Zelle E12 entspricht [1][2]
    const tab = [
      ["Personalnummer", "Name", "11.01.2027"],
      ["100001", "Eins, Anna", ""],
    ];
    const rOff = altplanStrukturAusTabelle(tab, {
      format: "xlsx",
      personen: betrieb().personen,
      dienstarten: betrieb().dienstarten,
      zeilenOffset: 10,
      spaltenOffset: 2,
      zellFarben: { E12: { patternType: "solid", rgb: "DBEAFE" } },
    });
    const dOff = rOff.eintraege.find((e) => e.datum === "2027-01-11");
    expect(dOff).toMatchObject({
      zellZustand: "leer",
      farbHinweis: "#dbeafe",
      quelle: { status: "pruefen", zuordnungsgrund: "farbe_ohne_legende_nur_hinweis" },
    });
  });

  it("legendeHash erkennt Bedeutungsänderung ohne Uhrzeiten und maskiert Art.-9-Abwesenheitstexte", () => {
    const lFrueh = legendeAusTabelle([["Legende"], ["X", "Fruehdienst"]]);
    const lNacht = legendeAusTabelle([["Legende"], ["X", "Nachtdienst"]]);
    expect(lFrueh.legendeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(lNacht.legendeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(lFrueh.legendeHash).not.toBe(lNacht.legendeHash);

    const lAbw1 = legendeAusTabelle([["Legende"], ["AU", "Krankmeldung (Grippe)"]]);
    const lAbw2 = legendeAusTabelle([["Legende"], ["AU", "Krankmeldung (Reha)"]]);
    expect(lAbw1.legendeHash).toBe(lAbw2.legendeHash);
  });
});
