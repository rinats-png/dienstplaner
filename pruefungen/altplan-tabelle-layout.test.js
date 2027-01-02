/* ==========================================================================
   Altplanimport: CSV/TSV/Copy-Paste, Zeichensätze, Layout-Achsen,
   Wochentags-Gegenprüfung, Zellzustände & Personen-/Kürzel-Unklarheiten.

   Rein deterministisch: kein Modell, kein Netz, keine Datei-I/O, feste Daten.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  tabelleAusText,
  altplanZeilenAusTabelle,
  altplanStrukturAusTabelle,
  zelleAnalysieren,
  legendeAusTabelle,
} from "../server/lib/intelligence/funktionen/altplan-tabelle.mjs";
import { ABWESENHEIT_HINWEIS } from "../server/lib/intelligence/funktionen/altplan.mjs";

const personen = [
  { id: "p1", vorname: "Anna", nachname: "Alt", personalnummer: "100001" },
  { id: "p2", vorname: "Berta", nachname: "Bunt", personalnummer: "100002" },
  { id: "p3", vorname: "Carla", nachname: "Alt", personalnummer: "100003" },
  { id: "p4", vorname: "Anna", nachname: "Alt", personalnummer: "100004" },
];

const dienstarten = [
  { id: "F", kurz: "F", name: "Frühdienst", start: "06:00", ende: "14:00" },
  { id: "FO", kurz: "FO", name: "Früh Objekt", start: "06:00", ende: "14:00" },
  { id: "S1", kurz: "S1", name: "Spät Team 1", start: "14:00", ende: "22:00" },
  { id: "N", kurz: "N", name: "Nachtdienst", start: "22:00", ende: "06:00" },
];

describe("tabelleAusText: Zeichensätze, Trennzeichen, Sonderzeichen & Copy-Paste", () => {
  it("dekodiert UTF-8 mit BOM und trennt Semikolon-CSV sauber inkl. NBSP/ZWSP", () => {
    const roh = Buffer.from(
      "\uFEFFName;04.\u00A011.\u00A02026;05.11.2026\r\n\"Alt, Anna\";F\u200B;N\r\n",
      "utf8",
    );
    const r = tabelleAusText(roh);
    expect(r.status).toBe("ok");
    expect(r.kodierung).toBe("utf-8-bom");
    expect(r.trenner).toBe(";");
    expect(r.zeilen).toEqual([
      ["Name", "04. 11. 2026", "05.11.2026"],
      ["Alt, Anna", "F", "N"],
    ]);
  });

  it("dekodiert Windows-1252-Bytes (ä, ö, ü, ß, –) mit explizitem Hinweis statt Datenverlust", () => {
    // "Name;04.11.2026\nMüller, Bärbel;Früh\n" in Windows-1252 (ü=0xfc, ä=0xe4, –=0x96)
    const win1252 = Uint8Array.from([
      ...Buffer.from("Name;04.11.2026\nM", "ascii"),
      0xfc, ...Buffer.from("ller, B", "ascii"), 0xe4, ...Buffer.from("rbel;06:00", "ascii"),
      0x96, ...Buffer.from("14:00\n", "ascii"),
    ]);
    const r = tabelleAusText(win1252);
    expect(r.status).toBe("ok");
    expect(r.kodierung).toBe("windows-1252");
    expect(r.hinweise).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "ZEICHENSATZ_ERSATZ" }),
    ]));
    expect(r.zeilen).toEqual([
      ["Name", "04.11.2026"],
      ["Müller, Bärbel", "06:00–14:00"],
    ]);
  });

  it("erkennt Tab-TSV (Copy-Paste) und Komma-CSV inkl. mehrzeiliger zitierter Zellen", () => {
    const tsv = "Personalnummer\t04.11.2026\t05.11.2026\n100001\t\"F\nN\"\tS1";
    const rTsv = tabelleAusText(tsv);
    expect(rTsv).toMatchObject({ status: "ok", trenner: "\t" });
    expect(rTsv.zeilen[1][1]).toBe("F\nN");

    const csv = "Personalnummer,Datum,Kürzel\n100001,04.11.2026,\"FO\"";
    const rCsv = tabelleAusText(csv);
    expect(rCsv).toMatchObject({ status: "ok", trenner: "," });
    expect(rCsv.zeilen[1]).toEqual(["100001", "04.11.2026", "FO"]);
  });

  it("weist ungeschlossene Anführungszeichen fail-closed ab", () => {
    const r = tabelleAusText("Name;04.11.2026\n\"Alt, Anna;F");
    expect(r).toEqual({ status: "nicht_erkannt", grund: "csv_anfuehrungszeichen" });
  });
});

describe("Unsichtbare Zeichen & deutsche Excel-Fehler in Zellen", () => {
  it("entfernt BOM, NBSP und Zero-Width-Zeichen, damit Abwesenheit nie umgangen wird", () => {
    const kZwsp = zelleAnalysieren("k\u200Brank\u00A0(Rücken)");
    expect(kZwsp).toMatchObject({ zellZustand: "abwesenheit", hinweis: ABWESENHEIT_HINWEIS });
    expect(JSON.stringify(kZwsp)).not.toContain("Rücken");

    const fBom = zelleAnalysieren("\uFEFFF\u200B");
    expect(fBom).toMatchObject({ zellZustand: "dienst", rohKuerzel: "F" });
  });

  it("trennt deutsche Excel-Fehlerzellen als nicht_lesbar von leer und nicht_sichtbar", () => {
    for (const fehler of ["#NV", "#BEZUG!", "#WERT!", "#ZAHL!", "#ÜBERLAUF!", "#KALK!", "?"]) {
      expect(zelleAnalysieren(fehler).zellZustand, fehler).toBe("nicht_lesbar");
    }
    expect(zelleAnalysieren("###").zellZustand).toBe("nicht_sichtbar");
    expect(zelleAnalysieren("   \u00A0\u200B ").zellZustand).toBe("leer");
    expect(zelleAnalysieren("RD").zellZustand).toBe("dienstfrei");
  });

  it("erkennt BOM-behafteten Tabellenkopf in altplanZeilenAusTabelle", () => {
    const r = altplanZeilenAusTabelle([
      ["\uFEFFPersonalnummer", "\u200B04.11.2026"],
      ["100001", "\u200BF\u00A0"],
    ]);
    expect(r.status).toBe("ok");
    expect(r.zeilen).toEqual([{ personalnummer: "100001", datum: "2026-11-04", kuerzel: "F" }]);
  });
});

describe("Achsen, kombinierte Datums-/Wochentagsköpfe, Duplikate & Monatswechsel", () => {
  it("erkennt doppelte Daten in transponierter Matrix (matrix_transponiert) und schützt den Block", () => {
    const t = [
      ["Datum", "100001", "100002"],
      ["04.11.2026", "F", "S1"],
      ["04.11.2026", "N", "F"],
    ];
    const s = altplanStrukturAusTabelle(t, { dienstarten, personen });
    expect(s.status).toBe("klaeren");
    expect(s.bloecke[0].blockGeschuetzt).toBe(true);
    expect(s.bloecke[0].schutzGruende).toContain("datum_doppelt");
    expect(s.rueckfragen.some((f) => f.typ === "datum_doppelt")).toBe(true);
    expect(s.eintraege.every((e) => e.quelle.status === "klaeren")).toBe(true);
  });

  it("löst kombinierte 'Mo 04.11.2026'-Köpfe auf und markiert Wochentags-Widerspruch ohne Datumsverschiebung", () => {
    // 04.11.2026 ist Mittwoch (Mi), nicht Montag (Mo)!
    const t = [
      ["Personalnummer", "Mo 04.11.2026", "Do 05.11.2026"],
      ["100001", "F", "N"],
    ];
    const s = altplanStrukturAusTabelle(t, { dienstarten, personen });
    expect(s.status).toBe("klaeren");
    expect(s.bloecke[0].blockGeschuetzt).toBe(true);
    expect(s.bloecke[0].schutzGruende).toContain("wochentag_konflikt");
    expect(s.eintraege.map((e) => e.datum)).toEqual(["2026-11-04", "2026-11-05"]);
    expect(s.eintraege.every((e) => e.quelle.status === "klaeren")).toBe(true);

    const z = altplanZeilenAusTabelle(t);
    expect(z).toEqual({ status: "nicht_erkannt", grund: "wochentag_konflikt" });
  });

  it("altplanZeilenAusTabelle prüft Wochentagszeile (Matrix), Wochentagsspalte (transponiert) und Liste", () => {
    const matrixFalsch = [
      ["Personalnummer", "04.11.2026", "05.11.2026"],
      ["", "Mo", "Di"], // 04.11.2026 = Mi, 05.11.2026 = Do
      ["100001", "F", "N"],
    ];
    expect(altplanZeilenAusTabelle(matrixFalsch)).toEqual({ status: "nicht_erkannt", grund: "wochentag_konflikt" });

    const matrixOk = [
      ["Personalnummer", "04.11.2026", "05.11.2026"],
      ["", "Mi", "Do"],
      ["100001", "F", "N"],
    ];
    const rOk = altplanZeilenAusTabelle(matrixOk);
    expect(rOk.status).toBe("ok");
    expect(rOk.uebersprungen).toEqual([]);
    expect(rOk.zeilen).toHaveLength(2);

    const transFalsch = [
      ["Datum", "Wochentag", "100001"],
      ["04.11.2026", "Fr", "F"],
    ];
    expect(altplanZeilenAusTabelle(transFalsch)).toEqual({ status: "nicht_erkannt", grund: "wochentag_konflikt" });

    const listeFalsch = [
      ["Personalnummer", "Datum", "Wochentag", "Dienst"],
      ["100001", "04.11.2026", "Mo", "F"],
    ];
    expect(altplanZeilenAusTabelle(listeFalsch)).toEqual({ status: "nicht_erkannt", grund: "wochentag_konflikt" });
  });

  it("horizontales Segment-Banner 'Dezember 2026' überschreibt 'November 2026' ohne falschen Monatskonflikt", () => {
    const t = [
      ["November 2026"],
      ["", "November 2026", "", "Dezember 2026", ""],
      ["Personalnummer", 1, 2, 1, 2],
      ["100001", "F", "N", "F", "S1"],
    ];
    const s = altplanStrukturAusTabelle(t, { dienstarten, personen });
    expect(s.bloecke).toHaveLength(2);
    expect(s.bloecke[0]).toMatchObject({ jahr: 2026, monat: 11, blockGeschuetzt: false });
    expect(s.bloecke[1]).toMatchObject({ jahr: 2026, monat: 12, blockGeschuetzt: false });
    expect(s.eintraege.map((e) => e.datum)).toEqual(["2026-11-01", "2026-11-02", "2026-12-01", "2026-12-02"]);
  });

  it("schützt unklaren Monatswechsel (30, 31 → 1, 2) ohne Banner-Monat statt falsch zuzuordnen", () => {
    const t = [
      ["November 2026"],
      ["Personalnummer", 29, 30, 1, 2],
      ["100001", "F", "N", "F", "S1"],
    ];
    const s = altplanStrukturAusTabelle(t, { dienstarten, personen });
    expect(s.bloecke).toHaveLength(2);
    expect(s.bloecke[0].blockGeschuetzt).toBe(false);
    expect(s.bloecke[1].blockGeschuetzt).toBe(true);
    expect(s.bloecke[1].schutzGruende).toContain("monat_wechsel_unklar");
  });

  it("Liste nutzt explizites Jahr für '04.11.' und übernimmt Jahr-/Monatskonflikte in den Blockschutz", () => {
    const t = [
      ["Personalnummer", "Datum", "Wochentag", "Dienst"],
      ["100001", "04.11.", "Mi", "F"],
    ];
    const s = altplanStrukturAusTabelle(t, { jahr: 2026, dienstarten, personen });
    expect(s.eintraege[0]).toMatchObject({ datum: "2026-11-04", quelle: { status: "sicher" } });

    const konflikt = altplanStrukturAusTabelle(t, { jahr: 2026, dateiname: "plan_2027.csv", dienstarten, personen });
    expect(konflikt.bloecke[0].blockGeschuetzt).toBe(true);
    expect(konflikt.bloecke[0].schutzGruende).toContain("jahr_konflikt");
  });
});

describe("Legitime Mehrfacheinsätze, doppelte Namen, O/0 / I/1 OCR-Mehrdeutigkeit & F", () => {
  it("erhält zwei legitime Dienste derselben Person am selben Tag (geteilt + Nacht über Mitternacht)", () => {
    const t = [
      ["Personalnummer", "Datum", "Dienst", "Beginn", "Ende"],
      ["100001", "04.11.2026", "F", "06:00", "10:00"],
      ["100001", "04.11.2026", "N", "22:00", "06:00"],
    ];
    const s = altplanStrukturAusTabelle(t, { dienstarten, personen });
    const gruppe = s.eintraegeProPersonTag["id:p1|2026-11-04"];
    expect(gruppe).toHaveLength(2);
    expect(gruppe[1]).toMatchObject({ beginn: "22:00", ende: "06:00", ueberMitternacht: true, endTagOffset: 1 });
  });

  it("kennzeichnet doppelte Personen-Zeilen in derselben Matrix als person_zeile_doppelt ohne Daten zu verlieren", () => {
    const t = [
      ["Name", "04.11.2026", "05.11.2026"],
      ["Müller, Maria", "F", ""],
      ["Müller, Maria", "N", "S1"],
    ];
    const s = altplanStrukturAusTabelle(t, { dienstarten, personen: [] });
    expect(s.eintraegeProPersonTag["name:muller|maria|2026-11-04"]).toHaveLength(2);
    expect(s.rueckfragen.some((f) => f.typ === "person_doppelt")).toBe(true);
    expect(s.eintraege.every((e) => e.quelle.status === "klaeren" && e.quelle.zuordnungsgrund === "person_zeile_doppelt")).toBe(true);
    expect(JSON.stringify(s.rueckfragen)).not.toContain("Müller");
  });

  it("kennzeichnet O/0- und I/1-OCR-Verwechslungen (F0↔FO, SI↔S1, 06:O0-14:00) ohne automatisch umzuschreiben", () => {
    const t = [
      ["Personalnummer", "04.11.2026", "05.11.2026", "06.11.2026"],
      ["100001", "F0", "SI", "06:O0-14:00"],
    ];
    const s = altplanStrukturAusTabelle(t, { dienstarten, personen });
    expect(s.eintraege.find((e) => e.datum === "2026-11-04").quelle).toMatchObject({
      status: "klaeren", zuordnungsgrund: "kuerzel_ocr_mehrdeutig",
    });
    expect(s.eintraege.find((e) => e.datum === "2026-11-05").quelle).toMatchObject({
      status: "klaeren", zuordnungsgrund: "kuerzel_ocr_mehrdeutig",
    });
    expect(s.eintraege.find((e) => e.datum === "2026-11-06").quelle).toMatchObject({
      status: "klaeren", zuordnungsgrund: "zeit_ocr_mehrdeutig",
    });
  });

  it("lässt mehrdeutiges 'F' ohne Dienstart/Legende auf klaeren (kuerzel_mehrdeutig_f) und maskiert Abwesenheits-Legende", () => {
    const s = altplanStrukturAusTabelle(
      [["Personalnummer", "04.11.2026"], ["100001", "F"]],
      { dienstarten: [], personen },
    );
    expect(s.eintraege[0].quelle).toMatchObject({ status: "klaeren", zuordnungsgrund: "kuerzel_mehrdeutig_f" });

    const leg = legendeAusTabelle([["Legende"], ["K\u200B1", "Krankheit (Migräne)"]]);
    expect(leg.eintraege[0]).toMatchObject({ kuerzel: null, normCode: null, rolle: "abwesenheit", bedeutung: ABWESENHEIT_HINWEIS });
    expect(JSON.stringify(leg.eintraege)).not.toContain("Migräne");
  });

  it("zelleAnalysieren gleicht istAbwesenheitsHinweis an; reines Kürzel 'N' übernimmt Zeiten aus eindeutiger Dienstart", () => {
    expect(zelleAnalysieren("Abwesenheit (Art nicht übernommen)")).toMatchObject({ zellZustand: "abwesenheit", hinweis: ABWESENHEIT_HINWEIS });
    expect(zelleAnalysieren("F (U)")).toMatchObject({ zellZustand: "abwesenheit", hinweis: ABWESENHEIT_HINWEIS });

    const sMatrix = altplanStrukturAusTabelle(
      [["Personalnummer", "04.11.2026"], ["100001", "N"]],
      { dienstarten, personen },
    );
    expect(sMatrix.eintraege[0]).toMatchObject({
      dienstId: "N", beginn: "22:00", ende: "06:00", ueberMitternacht: true, endTagOffset: 1,
    });

    const sListe = altplanStrukturAusTabelle(
      [["Personalnummer", "Datum", "Dienst"], ["100001", "04.11.2026", "N"]],
      { dienstarten, personen },
    );
    expect(sListe.eintraege[0]).toMatchObject({
      dienstId: "N", beginn: "22:00", ende: "06:00", ueberMitternacht: true, endTagOffset: 1,
    });

    // Inline-Farblegende bleibt sicher als prüfpflichtiger Hinweis (keine automatische Schichtzuweisung)
    const sFarbe = altplanStrukturAusTabelle(
      [["Legende"], [{ text: "N", farbe: "#dbeafe" }, "Nachtdienst 22:00-06:00"], [], ["Personalnummer", "04.11.2026"], ["100001", { text: "", farbe: "#dbeafe" }]],
      { dienstarten, personen },
    );
    expect(sFarbe.eintraege[0]).toMatchObject({
      zellZustand: "leer", farbHinweis: "#dbeafe", quelle: { status: "pruefen", zuordnungsgrund: "farbe_aus_legende_hinweis" },
    });
  });
});
