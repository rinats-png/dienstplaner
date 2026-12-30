/* ==========================================================================
   W11-09 — Altplan: Standorte/Gruppen, Qualifikationsmarker (FK, PPK, § 34a, SL)
   & Abwesenheits-/Frei-Codes (U, K, AU, FZA, FB, EZ, MS, BV)

   Rein deterministisch, keine I/O, kein Netz, nur synthetische Testdaten.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { norm as bezNorm, abwesend } from "../server/lib/bezeichnungen.mjs";
import {
  istAbwesenheitsHinweis,
  istDienstfreiHinweis,
  erkenneQualifikationsMarker,
  ABWESENHEIT_TEXT,
} from "../server/lib/import/altplan-modell.mjs";
import {
  altplanStrukturAusTabelle,
  altplanZeilenAusTabelle,
  zelleAnalysieren,
  legendeAusTabelle,
} from "../server/lib/intelligence/funktionen/altplan-tabelle.mjs";

const personen = [
  { id: "p1", vorname: "Anna", nachname: "Alt", personalnummer: "100001" },
  { id: "p2", vorname: "Berta", nachname: "Bunt", personalnummer: "100002" },
  { id: "p3", vorname: "Carla", nachname: "Claus", personalnummer: "100003" },
  { id: "p4", vorname: "Dirk", nachname: "Dorn", personalnummer: "100004" },
];

const dienstarten = [
  { id: "F", kurz: "F", name: "Frühdienst", start: "06:00", ende: "14:00" },
  { id: "N", kurz: "N", name: "Nachtdienst", start: "22:00", ende: "06:00" },
];

describe("W11-09: Abwesenheits- und Dienstfrei-Codes (U, K, AU, FZA, FB, EZ, MS, BV)", () => {
  it("erkennt MS (Mutterschutz) in bezeichnungen.mjs ohne Fehlalarme auf Teilwörter", () => {
    expect(abwesend(bezNorm("MS"))).toBe(true);
    expect(abwesend(bezNorm("MS."))).toBe(true);
    expect(abwesend(bezNorm("F (MS)"))).toBe(true);
    expect(abwesend(bezNorm("MS/F"))).toBe(true);
    // Keine Fehlalarme auf normale Wörter, die 'ms' enthalten
    expect(abwesend(bezNorm("Umsatz"))).toBe(false);
    expect(abwesend(bezNorm("Teamseite"))).toBe(false);
    expect(abwesend(bezNorm("Musterschicht"))).toBe(false);
    expect(abwesend(bezNorm("Frühdienst"))).toBe(false);
    expect(abwesend(bezNorm("FZA"))).toBe(false);

    // Flacher Parser darf Kombi-Abwesenheit mit MS nicht in Schicht "F" zerteilen
    const r = altplanZeilenAusTabelle([
      ["Personalnummer", "04.11.2026"],
      ["100001", "F/MS"],
    ]);
    expect(r.status).toBe("ok");
    expect(r.zeilen).toEqual([{ personalnummer: "100001", datum: "2026-11-04", kuerzel: "F/MS" }]);
  });

  it("hält FZA als dienstfrei (nie als Schicht, nie als Abwesenheit) inkl. Punkt/BOM/NBSP", () => {
    for (const tok of ["FZA", "fza", "FZA.", "\uFEFFFZA\u200B\u00A0"]) {
      expect(istDienstfreiHinweis(tok), `istDienstfreiHinweis ${JSON.stringify(tok)}`).toBe(true);
      expect(istAbwesenheitsHinweis(tok), `istAbwesenheitsHinweis ${JSON.stringify(tok)}`).toBe(false);
      expect(zelleAnalysieren(tok).zellZustand, `zelleAnalysieren ${JSON.stringify(tok)}`).toBe("dienstfrei");
    }
    expect(istDienstfreiHinweis("F")).toBe(false);
    expect(istDienstfreiHinweis("FZA/U")).toBe(false);

    // In Matrix, transponierter Matrix und Liste nie als Dienst klassifiziert
    const m = altplanStrukturAusTabelle(
      [["Personalnummer", "04.11.2026", "05.11.2026"], ["100001", "FZA", "FZA/U"]],
      { dienstarten, personen },
    );
    expect(m.eintraege.find((e) => e.datum === "2026-11-04")).toMatchObject({ zellZustand: "dienstfrei" });
    expect(m.eintraege.find((e) => e.datum === "2026-11-05")).toMatchObject({
      zellZustand: "abwesenheit",
      hinweis: ABWESENHEIT_TEXT,
    });
    expect(JSON.stringify(m)).not.toContain("FZA/U");

    const tr = altplanStrukturAusTabelle(
      [["Datum", "100001"], ["04.11.2026", "FZA"], ["05.11.2026", "MS"]],
      { dienstarten, personen },
    );
    expect(tr.eintraege.find((e) => e.datum === "2026-11-04")).toMatchObject({ zellZustand: "dienstfrei" });
    expect(tr.eintraege.find((e) => e.datum === "2026-11-05")).toMatchObject({ zellZustand: "abwesenheit", hinweis: ABWESENHEIT_TEXT });
    expect(JSON.stringify(tr)).not.toContain("\"MS\"");

    const li = altplanStrukturAusTabelle(
      [["Personalnummer", "Datum", "Dienst"], ["100001", "04.11.2026", "FZA"]],
      { dienstarten, personen },
    );
    expect(li.eintraege[0]).toMatchObject({ zellZustand: "dienstfrei" });
  });

  it("klassifiziert alle 7 Abwesenheitscodes (U, K, AU, FB, EZ, MS, BV) sowie angeglichene ABW_WORTE-Kurzcodes neutral ohne Leak", () => {
    const abwCodes = ["U", "K", "AU", "FB", "EZ", "MS", "BV"];
    for (const code of abwCodes) {
      expect(istAbwesenheitsHinweis(code), `modell ${code}`).toBe(true);
      const z = zelleAnalysieren(code);
      expect(z.zellZustand, `zelle ${code}`).toBe("abwesenheit");
      expect(z.hinweis).toBe(ABWESENHEIT_TEXT);
      expect(z.rohKuerzel).toBeUndefined();
      expect(z.schichten).toEqual([]);
    }
    // In altplanStrukturAusTabelle werden alle 7 Codes als abwesenheit ohne Rohcode ausgegeben
    const tAbw = [
      ["Personalnummer", "04.11.2026", "05.11.2026", "06.11.2026", "07.11.2026", "08.11.2026", "09.11.2026", "10.11.2026"],
      ["100001", ...abwCodes],
    ];
    const sAbw = altplanStrukturAusTabelle(tAbw, { dienstarten, personen });
    expect(sAbw.eintraege).toHaveLength(7);
    expect(sAbw.eintraege.every((e) => e.zellZustand === "abwesenheit" && e.hinweis === ABWESENHEIT_TEXT)).toBe(true);
    for (const code of abwCodes) {
      expect(JSON.stringify(sAbw.eintraege), `leak ${code}`).not.toContain(`"${code}"`);
    }
    // Fehlende ABW_WORTE-Kurzcodes in altplan-modell.mjs angeglichen (ohne "op": OP bleibt Schicht-/Bereichskürzel per import-datei-hinweise.test.js:371, in Personenzusätzen weiter via abwesend() geschützt)
    for (const kurz of ["kh", "gk", "uk", "ue", "ku", "mu", "bsch", "kvk", "ak", "sv"]) {
      expect(istAbwesenheitsHinweis(kurz), `ABW_WORTE ${kurz}`).toBe(true);
    }
    const leg = legendeAusTabelle([["Legende"], ["M1", "Mutterschutz"], ["B1", "BV"]]);
    expect(leg.eintraege).toHaveLength(2);
    expect(leg.eintraege.every((e) => e.rolle === "abwesenheit" && e.kuerzel === null && e.bedeutung === ABWESENHEIT_TEXT)).toBe(true);
    expect(JSON.stringify(leg.eintraege)).not.toContain("Mutterschutz");
  });
});

describe("W11-09: Multi-Standort- & Gruppen-Erkennung", () => {
  it("erkennt Umlaut-Bannerkeys (Betriebsstätte) sowie Objekt/Einsatzort/Wache/Revier und propagiert auf Matrix-Einträge", () => {
    const t = [
      ["Betriebsstätte: Süd | Bereich: Pflege"],
      ["Personalnummer", "04.11.2026", "05.11.2026"],
      ["100001", "F", "N"],
      ["Objekt: Werk 2 | Revier: Ost"],
      ["Personalnummer", "04.11.2026"],
      ["100002", "F"],
      ["Einsatzort: Halle A | Wache: Tor 1"],
      ["Datum", "100003"],
      ["04.11.2026", "F"],
    ];
    const s = altplanStrukturAusTabelle(t, { dienstarten, personen });
    expect(s.bloecke).toHaveLength(3);
    expect(s.bloecke[0]).toMatchObject({ standort: "Süd", gruppe: "Pflege" });
    expect(s.bloecke[1]).toMatchObject({ standort: "Werk 2", gruppe: "Ost" });
    expect(s.bloecke[2]).toMatchObject({ standort: "Halle A", gruppe: "Tor 1" });

    expect(s.eintraege.find((e) => e.blockId === "b1")).toMatchObject({ standort: "Süd", gruppe: "Pflege" });
    expect(s.eintraege.find((e) => e.blockId === "b2")).toMatchObject({ standort: "Werk 2", gruppe: "Ost" });
    expect(s.eintraege.find((e) => e.blockId === "b3")).toMatchObject({ standort: "Halle A", gruppe: "Tor 1" });

    // NFD-Umlaut im Bannerkey ("Betriebssta\u0308tte") und 3-Zellen-Banner trennen vertikal sauber
    const nfdUnd3Zellen = [
      ["Betriebssta\u0308tte: Su\u0308d | Bereich: Pflege"],
      ["Personalnummer", "04.11.2026"],
      ["100001", "F"],
      ["Standort: Nord", "Gruppe: A", "Schichtblock: Tag"],
      ["Personalnummer", "04.11.2026"],
      ["100002", "N"],
    ];
    const sNfd = altplanStrukturAusTabelle(nfdUnd3Zellen, { dienstarten, personen });
    expect(sNfd.bloecke).toHaveLength(2);
    expect(sNfd.bloecke[0]).toMatchObject({ standort: "Süd", gruppe: "Pflege" });
    expect(sNfd.bloecke[1]).toMatchObject({ standort: "Nord", gruppe: "A", schichtblock: "Tag" });
    expect(sNfd.eintraege.find((e) => e.blockId === "b2")).toMatchObject({ standort: "Nord", gruppe: "A", schichtblock: "Tag" });

    // 3-Zellen-Banner trennt auch in transponierter Matrix und Liste
    const sTr3 = altplanStrukturAusTabelle([
      ["Standort: Nord", "Gruppe: A", "Schichtblock: Tag"],
      ["Datum", "100001"],
      ["04.11.2026", "F"],
      ["Standort: Süd", "Gruppe: B", "Schichtblock: Nacht"],
      ["Datum", "100002"],
      ["04.11.2026", "N"],
    ], { dienstarten, personen });
    expect(sTr3.bloecke).toHaveLength(2);
    expect(sTr3.bloecke[1]).toMatchObject({ standort: "Süd", gruppe: "B", schichtblock: "Nacht" });

    const sLi3 = altplanStrukturAusTabelle([
      ["Standort: Nord", "Gruppe: A", "Schichtblock: Tag"],
      ["Personalnummer", "Datum", "Dienst"],
      ["100001", "04.11.2026", "F"],
      ["Standort: Süd", "Gruppe: B", "Schichtblock: Nacht"],
      ["Personalnummer", "Datum", "Dienst"],
      ["100002", "04.11.2026", "N"],
    ], { dienstarten, personen });
    expect(sLi3.bloecke).toHaveLength(2);
    expect(sLi3.bloecke[1]).toMatchObject({ standort: "Süd", gruppe: "B", schichtblock: "Nacht" });
  });

  it("lässt Standort zwischen vertikalen Blöcken ohne eigenes Standort-Banner fail-closed auf null", () => {
    const t = [
      ["Standort: Haus Nord"],
      ["Personalnummer", "04.11.2026"],
      ["100001", "F"],
      ["Gruppe: Station 2"],
      ["Personalnummer", "04.11.2026"],
      ["100002", "F"],
    ];
    const s = altplanStrukturAusTabelle(t, { dienstarten, personen });
    expect(s.bloecke).toHaveLength(2);
    expect(s.bloecke[0]).toMatchObject({ standort: "Haus Nord", gruppe: null });
    expect(s.bloecke[1]).toMatchObject({ standort: null, gruppe: "Station 2" });
    expect(s.eintraege.find((e) => e.blockId === "b2").standort).toBeUndefined();
  });

  it("schützt Block bei doppelten Standort-/Gruppen-Spalten in Liste & Matrix ohne Spalte 1 zu übernehmen", () => {
    const t = [
      ["Personalnummer", "Datum", "Dienst", "Standort", "Haus"],
      ["100001", "04.11.2026", "F", "Nord", "Süd"],
    ];
    const s = altplanStrukturAusTabelle(t, { dienstarten, personen });
    expect(s.status).toBe("klaeren");
    expect(s.bloecke[0].blockGeschuetzt).toBe(true);
    expect(s.bloecke[0].schutzGruende).toContain("spalten_mehrdeutig");
    expect(s.eintraege[0].quelle.status).toBe("klaeren");
    expect(s.eintraege[0].standort).toBeNull();

    const mx = altplanStrukturAusTabelle([
      ["Personalnummer", "Standort", "Haus", "04.11.2026"],
      ["100001", "Nord", "Süd", "F"],
    ], { dienstarten, personen });
    expect(mx.status).toBe("klaeren");
    expect(mx.bloecke[0].blockGeschuetzt).toBe(true);
    expect(mx.bloecke[0].schutzGruende).toContain("spalten_mehrdeutig");
    expect(mx.eintraege[0].standort).toBeUndefined();
  });

  it("übernimmt horizontale Segment-Standorte sauber ohne Kreuzkontamination und trennt wiederholte Voll-Daten", () => {
    const t = [
      ["", "Standort: Nord", "", "Standort: Süd", ""],
      ["Personalnummer", "04.11.2026", "05.11.2026", "04.11.2026", "05.11.2026"],
      ["100001", "F", "N", "F", "N"],
    ];
    const s = altplanStrukturAusTabelle(t, { dienstarten, personen });
    expect(s.bloecke).toHaveLength(2);
    expect(s.bloecke[0]).toMatchObject({ standort: "Nord", gruppe: null });
    expect(s.bloecke[1]).toMatchObject({ standort: "Süd", gruppe: null });
    expect(s.eintraege.filter((e) => e.blockId === "b1").every((e) => e.standort === "Nord" && e.gruppe === undefined)).toBe(true);
    expect(s.eintraege.filter((e) => e.blockId === "b2").every((e) => e.standort === "Süd" && e.gruppe === undefined)).toBe(true);

    // Keine Kreuzkontamination zwischen Geschwistersegmenten (Standort links, Gruppe rechts)
    const tKreuz = [
      ["", "Standort: Nord", "", "Gruppe: B", ""],
      ["Personalnummer", "04.11.2026", "05.11.2026", "04.11.2026", "05.11.2026"],
      ["100001", "F", "N", "F", "N"],
    ];
    const sKreuz = altplanStrukturAusTabelle(tKreuz, { dienstarten, personen });
    expect(sKreuz.bloecke).toHaveLength(2);
    expect(sKreuz.bloecke[0]).toMatchObject({ standort: "Nord", gruppe: null });
    expect(sKreuz.bloecke[1]).toMatchObject({ standort: null, gruppe: "B" });

    // Übergeordnetes Elternbanner oberhalb von gruppeBanner wird sauber vererbt
    const tElternDirekt = [
      ["Standort: Haus X | November 2026"],
      ["", "Gruppe: A", "", "Gruppe: B", ""],
      ["Personalnummer", 1, 2, 1, 2],
      ["100001", "F", "N", "F", "N"],
    ];
    const sElternDirekt = altplanStrukturAusTabelle(tElternDirekt, { dienstarten, personen });
    expect(sElternDirekt.bloecke).toHaveLength(2);
    expect(sElternDirekt.bloecke[0]).toMatchObject({ standort: "Haus X", gruppe: "A" });
    expect(sElternDirekt.bloecke[1]).toMatchObject({ standort: "Haus X", gruppe: "B" });

    const tSeg = [
      ["November 2026"],
      ["", "Standort: Nord | Gruppe: A", "", "Standort: Süd | Gruppe: B", ""],
      ["Personalnummer", 1, 2, 1, 2],
      ["100001", "F", "N", "F", "N"],
    ];
    const sSeg = altplanStrukturAusTabelle(tSeg, { dienstarten, personen });
    expect(sSeg.bloecke).toHaveLength(2);
    expect(sSeg.eintraege.filter((e) => e.blockId === "b1").every((e) => e.standort === "Nord" && e.gruppe === "A")).toBe(true);
    expect(sSeg.eintraege.filter((e) => e.blockId === "b2").every((e) => e.standort === "Süd" && e.gruppe === "B")).toBe(true);

    // Direkt benachbartes identisches Voll-Datum ohne Segmentbanner bleibt geschützt (datum_doppelt)
    const tDup = [
      ["Personalnummer", "04.11.2026", "04.11.2026"],
      ["100001", "F", "N"],
    ];
    const sDup = altplanStrukturAusTabelle(tDup, { dienstarten, personen });
    expect(sDup.bloecke).toHaveLength(1);
    expect(sDup.bloecke[0].schutzGruende).toContain("datum_doppelt");
  });
});

describe("W11-09: Qualifikationsmarker (FK, PPK, § 34a, SL) fail-closed & ohne Art.-9-Leaks", () => {
  it("erkennt FK, PPK, § 34a (inkl. Varianten) und SL immer unbestätigt (bestaetigt: false)", () => {
    expect(erkenneQualifikationsMarker("FK")).toEqual({
      marker: [{ code: "FK", label: "Fachkraft", status: "pruefen", mehrdeutig: false, bestaetigt: false }],
      abwesenheitOderSchutzEntfernt: false,
      unbekanntAnzahl: 0,
    });
    expect(erkenneQualifikationsMarker("PPK")).toEqual({
      marker: [{ code: "PPK", label: "PPK", status: "pruefen", mehrdeutig: true, bestaetigt: false }],
      abwesenheitOderSchutzEntfernt: false,
      unbekanntAnzahl: 0,
    });
    for (const v of ["§ 34a", "§34a", "§ 34a GewO", "34a", "34a GewO"]) {
      expect(erkenneQualifikationsMarker(v), v).toEqual({
        marker: [{ code: "S34A", label: "§ 34a", status: "pruefen", mehrdeutig: false, bestaetigt: false }],
        abwesenheitOderSchutzEntfernt: false,
        unbekanntAnzahl: 0,
      });
    }
    expect(erkenneQualifikationsMarker("SL")).toEqual({
      marker: [{ code: "SL", label: "SL", status: "klaeren", mehrdeutig: true, bestaetigt: false }],
      abwesenheitOderSchutzEntfernt: false,
      unbekanntAnzahl: 0,
    });
    expect(erkenneQualifikationsMarker("FK, § 34a GewO, FK")).toMatchObject({
      marker: [
        { code: "FK", bestaetigt: false },
        { code: "S34A", bestaetigt: false },
      ],
      abwesenheitOderSchutzEntfernt: false,
      unbekanntAnzahl: 0,
    });
  });

  it("erfindet keine Qualifikationen und verwirft Art.-9-/Abwesenheitszusätze spurlos", () => {
    const unk = erkenneQualifikationsMarker("Sonder-XYZ-123");
    expect(unk).toEqual({ marker: [], abwesenheitOderSchutzEntfernt: false, unbekanntAnzahl: 1 });
    expect(JSON.stringify(unk)).not.toContain("Sonder-XYZ-123");

    for (const leak of ["schwanger", "GdB 50", "Betriebsrat", "AU", "MS", "Migräne"]) {
      const res = erkenneQualifikationsMarker(`FK (${leak})`);
      expect(res.abwesenheitOderSchutzEntfernt, leak).toBe(true);
      expect(res.marker).toEqual([{ code: "FK", label: "Fachkraft", status: "pruefen", mehrdeutig: false, bestaetigt: false }]);
      expect(JSON.stringify(res), `leak ${leak}`).not.toContain(leak);
    }
  });

  it("übernimmt Qualifikationsspalte & Personenzusätze in Liste/Matrix/Transponiert ohne Art.-9-Leak und ohne Schichtverwechslung", () => {
    // 1) Liste mit Qualifikationsspalte (inkl. Art.-9-Text in einer Zeile und doppelte Spalte)
    const li = altplanStrukturAusTabelle([
      ["Personalnummer", "Datum", "Dienst", "Qualifikation"],
      ["100001", "04.11.2026", "F", "FK"],
      ["100002", "04.11.2026", "F", "§ 34a GewO"],
      ["100003", "04.11.2026", "F", "SL"],
      ["100004", "04.11.2026", "F", "schwanger / GdB 50"],
    ], { dienstarten, personen });
    expect(li.eintraege[0].qualifikationHinweis).toMatchObject({ status: "pruefen", bestaetigt: false });
    expect(li.eintraege[0].qualifikationHinweis.marker[0].code).toBe("FK");
    expect(li.eintraege[1].qualifikationHinweis.marker[0].code).toBe("S34A");
    expect(li.eintraege[2].qualifikationHinweis).toMatchObject({ status: "klaeren", bestaetigt: false });
    expect(li.eintraege[3].qualifikationHinweis).toEqual({
      marker: [],
      status: "ausgeschlossen",
      bestaetigt: false,
      geschuetzterZusatzEntfernt: true,
    });
    expect(JSON.stringify(li)).not.toContain("schwanger");
    expect(JSON.stringify(li)).not.toContain("GdB"); // kollision-ok: prueft explizit fehlendes Art.-9-Kuerzel GdB im Altplan-JSON

    // 2) Matrix mit Klammerzusatz im Personennamen (inkl. Abgleich auf p1/p2 und Art.-9-Streichung)
    const mx = altplanStrukturAusTabelle([
      ["Name", "04.11.2026"],
      ["Alt, Anna (FK)", "F"],
      ["Bunt, Berta (§ 34a)", "F"],
      ["Claus, Carla (PPK) (Migräne)", "F"],
      ["Dorn, Dirk (SL)", "F"],
    ], { dienstarten, personen });
    expect(mx.eintraege[0]).toMatchObject({
      personSchluessel: "name:alt|anna",
      personAbgleich: { art: "name", sicher: false, personId: "p1" },
      qualifikationHinweis: { status: "pruefen", bestaetigt: false, marker: [{ code: "FK" }] },
    });
    expect(mx.eintraege[1]).toMatchObject({
      personSchluessel: "name:bunt|berta",
      personAbgleich: { art: "name", sicher: false, personId: "p2" },
      qualifikationHinweis: { status: "pruefen", bestaetigt: false, marker: [{ code: "S34A" }] },
    });
    expect(mx.eintraege[2]).toMatchObject({
      personSchluessel: "name:claus|carla",
      personAbgleich: { art: "name", sicher: false, personId: "p3" },
      qualifikationHinweis: { status: "pruefen", bestaetigt: false, geschuetzterZusatzEntfernt: true, marker: [{ code: "PPK" }] },
    });
    expect(mx.eintraege[3]).toMatchObject({
      personSchluessel: "name:dorn|dirk",
      personAbgleich: { art: "name", sicher: false, personId: "p4" },
      qualifikationHinweis: { status: "klaeren", bestaetigt: false, marker: [{ code: "SL" }] },
    });
    expect(JSON.stringify(mx)).not.toContain("Migräne");

    // 2b) Matrix mit Personalnummer + Qualifikationsspalte löst sicher auf id:p1 auf
    const mxPnr = altplanStrukturAusTabelle([
      ["Personalnummer", "Name", "Qualifikation", "04.11.2026"],
      ["100001", "Alt, Anna", "FK", "F"],
    ], { dienstarten, personen });
    expect(mxPnr.eintraege[0]).toMatchObject({
      personSchluessel: "id:p1",
      qualifikationHinweis: { status: "pruefen", bestaetigt: false, marker: [{ code: "FK" }] },
    });

    // 3) Transponierte Matrix mit Personenzusatz + Art.-9-Streichung
    const tr = altplanStrukturAusTabelle([
      ["Datum", "Alt, Anna (FK)", "Bunt, Berta (MS)"],
      ["04.11.2026", "F", "F"],
    ], { dienstarten, personen });
    expect(tr.eintraege[0]).toMatchObject({
      personSchluessel: "name:alt|anna",
      personAbgleich: { art: "name", sicher: false },
      qualifikationHinweis: { marker: [{ code: "FK" }] },
    });
    expect(tr.eintraege[1]).toMatchObject({
      personSchluessel: "name:bunt|berta",
      personAbgleich: { art: "name", sicher: false },
      qualifikationHinweis: { marker: [], status: "ausgeschlossen", geschuetzterZusatzEntfernt: true },
    });
    expect(JSON.stringify(tr)).not.toContain("(MS)");

    // 4) Schichtzelle mit "FK" / "SL" ohne Dienstart bleibt fail-closed auf klaeren (nie erfundene Schicht/Qualifikation)
    const sc = altplanStrukturAusTabelle([
      ["Personalnummer", "04.11.2026", "05.11.2026"],
      ["100001", "FK", "SL"],
    ], { dienstarten, personen });
    expect(sc.eintraege[0].quelle).toMatchObject({ status: "klaeren", zuordnungsgrund: "kuerzel_unbekannt" });
    expect(sc.eintraege[0].qualifikationHinweis).toBeUndefined();
    expect(sc.eintraege[1].quelle).toMatchObject({ status: "klaeren", zuordnungsgrund: "kuerzel_unbekannt" });
  });

  it("entfernt mittige Art.-9-Tags vor legitimen Zusätzen, Kurz-Codes (OP/KH/BSch) und bewahrt Disambiguatoren (FK, Nord/Süd)", () => {
    const mx = altplanStrukturAusTabelle([
      ["Name", "04.11.2026"],
      ["Claus, Carla (Migräne) (Team A)", "F"],
      ["Alt, Anna (schwanger) [West]", "F"],
      ["Alt, Anna (OP)", "F"],
      ["Bunt, Berta (KH)", "F"],
      ["Dorn, Dirk (BSch)", "F"],
    ], { dienstarten, personen });
    expect(mx.eintraege[0].personSchluessel).toContain("team a");
    expect(mx.eintraege[0].personSchluessel).not.toContain("migr");
    expect(mx.eintraege[0].qualifikationHinweis).toEqual({
      marker: [],
      status: "ausgeschlossen",
      bestaetigt: false,
      geschuetzterZusatzEntfernt: true,
    });
    expect(mx.eintraege[1].personSchluessel).toContain("west");
    expect(mx.eintraege[1].personSchluessel).not.toContain("schwanger");
    expect(mx.eintraege[2].qualifikationHinweis).toMatchObject({ status: "ausgeschlossen", geschuetzterZusatzEntfernt: true });
    expect(mx.eintraege[3].qualifikationHinweis).toMatchObject({ status: "ausgeschlossen", geschuetzterZusatzEntfernt: true });
    expect(mx.eintraege[4].qualifikationHinweis).toMatchObject({ status: "ausgeschlossen", geschuetzterZusatzEntfernt: true });
    const raw = JSON.stringify(mx);
    for (const verboten of ["Migräne", "migrane", "schwanger", "(OP)", "(KH)", "(BSch)"]) {
      expect(raw, verboten).not.toContain(verboten);
    }

    // Disambiguator-Erhalt: (FK, Nord) vs (FK, Süd) kollidieren nicht
    const dis = altplanStrukturAusTabelle([
      ["Name", "04.11.2026"],
      ["Alt, Anna (FK, Nord)", "F"],
      ["Alt, Anna (FK, Süd)", "N"],
      ["Claus, Carla (FK, Migräne, Nord)", "F"],
    ], { dienstarten, personen });
    expect(dis.eintraege[0].personSchluessel).not.toBe(dis.eintraege[1].personSchluessel);
    expect(dis.eintraege[0].personSchluessel).toContain("nord");
    expect(dis.eintraege[1].personSchluessel).toContain("sud");
    expect(dis.rueckfragen.some((f) => f.typ === "person_doppelt")).toBe(false);
    expect(dis.eintraege[0].qualifikationHinweis).toMatchObject({ marker: [{ code: "FK" }], bestaetigt: false });
    expect(dis.eintraege[1].qualifikationHinweis).toMatchObject({ marker: [{ code: "FK" }], bestaetigt: false });
    expect(dis.eintraege[2].personSchluessel).toContain("nord");
    expect(dis.eintraege[2].qualifikationHinweis).toMatchObject({ marker: [{ code: "FK" }], geschuetzterZusatzEntfernt: true, bestaetigt: false });
    expect(JSON.stringify(dis)).not.toContain("Migräne");
  });

  it("schützt Block bei doppelter Qualifikationsspalte in Liste & Matrix ohne Spalte 1 zu übernehmen", () => {
    const t = [
      ["Personalnummer", "Datum", "Dienst", "Qualifikation", "Funktion"],
      ["100001", "04.11.2026", "F", "FK", "SL"],
    ];
    const s = altplanStrukturAusTabelle(t, { dienstarten, personen });
    expect(s.status).toBe("klaeren");
    expect(s.bloecke[0].blockGeschuetzt).toBe(true);
    expect(s.bloecke[0].schutzGruende).toContain("spalten_mehrdeutig");
    expect(s.eintraege[0].qualifikationHinweis).toBeUndefined();

    const mx = altplanStrukturAusTabelle([
      ["Personalnummer", "Qualifikation", "Funktion", "04.11.2026"],
      ["100001", "FK", "SL", "F"],
    ], { dienstarten, personen });
    expect(mx.status).toBe("klaeren");
    expect(mx.bloecke[0].blockGeschuetzt).toBe(true);
    expect(mx.bloecke[0].schutzGruende).toContain("spalten_mehrdeutig");
    expect(mx.eintraege[0].qualifikationHinweis).toBeUndefined();
  });
});
