/* ==========================================================================
   W16-05 — Regressionsschutz für Altplanimport-Kette (F7A + F7B lokal)
   Deckt reale Defekte über Klinik, Pflege, Sicherheit, Produktion & Gastro ab:
   1. datumAusZelle: NFD-Umlaute ("Ma\u0308rz"), "Mrz.", "Mar.", "Jänner" (2-stelliges Jahr bleibt abgelehnt)
   2. altplan-tabelle.mjs: "&" als Mehrfachschicht-Trenner ("M & A") & Mehrfachschichten im Listenaufbau
   3. src/lib/altplan-datei.js: Wochentags-Präfix/-Suffix in altplanStelle ("Mo 02.11.2026", "03.11.2026 (Di)")
   4. lokal-dokument/pipeline.mjs + tabellen.mjs: deutsche Monatsnamen ("Sept.", "März", "Mrz.", "Jänner", NFD),
      Klammer-Tags "(FK, OP)" / "(§ 34a)" ohne Art.-9-Leck, Pipe-Trenner "|" & Titelzeilen-Skip
   ========================================================================== */
import { describe, it, expect } from "vitest";
import * as XLSX from "../vendor/sheetjs/xlsx.mjs";
import { datumAusZelle } from "../server/lib/import/personen.mjs";
import { altplanZeilenAusTabelle } from "../server/lib/intelligence/funktionen/altplan-tabelle.mjs";
import { altplanVorschau } from "../server/lib/intelligence/funktionen/altplan.mjs";
import { altplanStelle } from "../src/lib/altplan-datei.js";
import {
  extrahiereLokalDokument,
  zuordnenDienstplanEntwurf,
  pruefeAltplanPlausibilitaet,
  uebernehmeAltplanVorschau,
  verarbeiteAltplanDokumentLokal,
} from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import { personTag } from "../server/lib/engine/plan.mjs";

const makeXlsx = (name, rows) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  return new Uint8Array(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
};

const klinik = {
  id: "m-klinik",
  einheiten: [{ id: "e1", name: "Station Innere" }],
  dienstarten: [
    { id: "dF", kurz: "F", name: "Frühdienst", start: "06:00", ende: "14:00", pause: 30, nacht: false },
    { id: "dS", kurz: "S", name: "Spätdienst", start: "14:00", ende: "22:00", pause: 30, nacht: false },
    { id: "dOP", kurz: "OP", name: "OP-Dienst", start: "07:00", ende: "15:30", pause: 30, nacht: false },
  ],
  personen: [
    { id: "p1", vorname: "Anna", nachname: "Müller", personalnummer: "1001", rolle: "leitung", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "p2", vorname: "Jürgen", nachname: "Schäfer", personalnummer: "1002", rolle: "mitarbeiter", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
  ],
  abwesenheiten: [], abweichungen: {}, einspruenge: [], qualifikationen: [],
  einstellungen: { maxFolge: 6, maxNachtFolge: 3, ruhezeit: 11 },
};

const gastro = {
  id: "m-gastro",
  einheiten: [{ id: "e1", name: "Service" }],
  dienstarten: [
    { id: "dM", kurz: "M", name: "Mittag", start: "10:00", ende: "14:00", pause: 0, nacht: false },
    { id: "dA", kurz: "A", name: "Abend", start: "17:00", ende: "22:00", pause: 30, nacht: false },
  ],
  personen: [
    { id: "p1", vorname: "Lisa", nachname: "Süß", personalnummer: "5001", rolle: "leitung", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "p2", vorname: "Tobias", nachname: "Jäger", personalnummer: "5002", rolle: "mitarbeiter", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
  ],
  abwesenheiten: [], abweichungen: {}, einspruenge: [], qualifikationen: [],
  einstellungen: { maxFolge: 6, maxNachtFolge: 2, ruhezeit: 11 },
};

describe("W16-05 Altplanimport F7A/F7B Regressionen", () => {
  it("datumAusZelle akzeptiert NFD-Umlaute, Mrz., Mar. & Jänner mit 4-stelligem Jahr (2-stellig bleibt abgelehnt)", () => {
    expect(datumAusZelle("15. Ma\u0308rz 2026")).toEqual({ wert: "2026-03-15" });
    expect(datumAusZelle("15. Mrz. 2026")).toEqual({ wert: "2026-03-15" });
    expect(datumAusZelle("15. Mar. 2026")).toEqual({ wert: "2026-03-15" });
    expect(datumAusZelle("15. Jänner 2026")).toEqual({ wert: "2026-01-15" });
    expect(datumAusZelle("15. Ja\u0308nner 2026")).toEqual({ wert: "2026-01-15" });
    expect(datumAusZelle("15. Jän. 2026")).toEqual({ wert: "2026-01-15" });
    expect(datumAusZelle("15. Ja\u0308n. 2026")).toEqual({ wert: "2026-01-15" });
    expect(datumAusZelle("15. Sept. 2026")).toEqual({ wert: "2026-09-15" });
    expect(datumAusZelle("15. Mrz. 26").ungueltig).toBe(true);
    expect(datumAusZelle("15. Jän. 26").ungueltig).toBe(true);
  });

  it("altplanZeilenAusTabelle splittet Mehrfachschichten mit ' & ' (behält F&B/B&B/R&D) und alle Trenner in Listen", async () => {
    const mat = altplanZeilenAusTabelle([
      ["Personalnummer", "01.11.2026", "02.11.2026", "03.11.2026", "04.11.2026", "05.11.2026"],
      ["5001", "M & A", "M/A", "F&B", "B&B", "R&D"],
    ]);
    expect(mat.status).toBe("ok");
    expect(mat.zeilen.map((z) => z.kuerzel)).toEqual(["M", "A", "M", "A", "F&B", "B&B", "R&D"]);

    const liste = altplanZeilenAusTabelle([
      ["Personalnummer", "Datum", "Kürzel", "Beginn", "Ende"],
      ["5001", "01.11.2026", "M/A", "10:00", "22:00"],
      ["5002", "02.11.2026", "M, A", "", ""],
      ["5002", "03.11.2026", "", "", ""],
    ]);
    expect(liste.status).toBe("ok");
    expect(liste.zeilen).toEqual([
      { personalnummer: "5001", datum: "2026-11-01", kuerzel: "M" },
      { personalnummer: "5001", datum: "2026-11-01", kuerzel: "A" },
      { personalnummer: "5002", datum: "2026-11-02", kuerzel: "M" },
      { personalnummer: "5002", datum: "2026-11-02", kuerzel: "A" },
      { personalnummer: "5002", datum: "2026-11-03", kuerzel: "" },
    ]);

    const v = await altplanVorschau({
      sitzung: { rolle: "leitung", person: "p1", bestand: "r-w16", betrieb: 0 },
      anfrage: { zeilen: [...mat.zeilen, ...liste.zeilen.slice(2, 4)] },
      heute: "2026-10-25",
      ladeBestand: async () => ({ mandanten: [gastro] }),
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      funktionenFreigegeben: ["F7A"],
    });
    expect(v.zahlen.zugeordnet).toBe(6);
    expect(v.zahlen.unbekanntKuerzel).toBe(3);
  });

  it("altplanStelle erkennt Wochentags-Präfix/-Suffix und NFD-Umlaute in Tagesköpfen und weist unbalancierte/überlange Köpfe ab", () => {
    const tab = [
      ["Name", "Mo 02.11.2026", "03.11.2026 (Di)", "15. Ma\u0308rz 2026", "15. Jän. 2026"],
      ["Müller, Anna", "F", "S", "F", "S"],
    ];
    expect(altplanStelle(tab, { zeile: 2, spalte: 2 })).toEqual({ person: "Müller, Anna", datum: "Mo 02.11.2026" });
    expect(altplanStelle(tab, { zeile: 2, spalte: 3 })).toEqual({ person: "Müller, Anna", datum: "03.11.2026 (Di)" });
    expect(altplanStelle(tab, { zeile: 2, spalte: 4 })).toEqual({ person: "Müller, Anna", datum: "15. Ma\u0308rz 2026" });
    expect(altplanStelle(tab, { zeile: 2, spalte: 5 })).toEqual({ person: "Müller, Anna", datum: "15. Jän. 2026" });

    const schlecht = [
      ["Name", "03.11.2026 (Di", "03.11.2026 Di)", `03.11.2026 ${" ".repeat(80)}x`],
      ["Müller, Anna", "F", "S", "F"],
    ];
    expect(altplanStelle(schlecht, { zeile: 2, spalte: 2 }).datum).toBe("");
    expect(altplanStelle(schlecht, { zeile: 2, spalte: 3 }).datum).toBe("");
    expect(altplanStelle(schlecht, { zeile: 2, spalte: 4 }).datum).toBe("");
  });

  it("lokal-dokument verarbeitet deutsche Monatsnamen (Sept./März/NFD), (FK, OP)-Köpfe ohne Art.-9-Leck, Titelzeilen & Pipe-CSV bis zum nutzbaren Plan", () => {
    const csv = "Dienstplan September 2026\r\nName;15. Sept. 2026;16. September 2026\r\nMüller, Anna (FK, OP);F;OP\r\nSchäfer, Jürgen;S;F\r\n";
    const extr = extrahiereLokalDokument({ mime: "text/csv", bytes: new TextEncoder().encode(csv) });
    expect(extr.art).toBe("tabelle");
    expect(extr.ergebnis.uebersprungeneTitelZeilen).toBe(1);
    const entwurf = zuordnenDienstplanEntwurf(extr.ergebnis, klinik, { monat: "2026-09" });
    expect(entwurf.zuordnungen).toHaveLength(4);
    expect(entwurf.unbekanntePersonen).toEqual([]);
    expect(entwurf.ungueltigeDaten).toEqual([]);
    expect(pruefeAltplanPlausibilitaet(entwurf, klinik).plausibel).toBe(true);
    const ueber = uebernehmeAltplanVorschau(entwurf, klinik, {
      bestaetigt: true,
      vorschauHash: entwurf.vorschauHash,
      rolle: "leitung",
    });
    expect(ueber.ok).toBe(true);
    const mNeu = { ...klinik, abweichungen: ueber.abweichungenNeu };
    expect(personTag(mNeu, mNeu.personen[0], "2026-09-15").dienstId).toBe("dF");
    expect(personTag(mNeu, mNeu.personen[0], "2026-09-16").dienstId).toBe("dOP");
    expect(personTag(mNeu, mNeu.personen[1], "2026-09-15").dienstId).toBe("dS");

    // Unbekannte Person mit (OP)-Marker darf "(OP)" nie in unbekanntePersonen leaken
    const unbek = zuordnenDienstplanEntwurf({
      format: "csv",
      kopfzeile: ["Name", "15. Sept. 2026"],
      zeilen: [["Unbekannt, Clara (FK, OP)", "F"]],
    }, klinik, { monat: "2026-09" });
    expect(unbek.unbekanntePersonen).toEqual(["Unbekannt, Clara"]);

    // Transponierte Tabelle mit (FK, OP) im Kopf
    const trans = zuordnenDienstplanEntwurf({
      format: "csv",
      kopfzeile: ["Datum", "Müller, Anna (FK, OP)"],
      zeilen: [["15. Sept. 2026", "F"], ["16. Sept. 2026", "OP"]],
    }, klinik, { monat: "2026-09" });
    expect(trans.zuordnungen).toHaveLength(2);
    expect(trans.unbekanntePersonen).toEqual([]);

    // Pipe-CSV
    const pipe = "Name|01.11.2026|02.11.2026\nSüß, Lisa|M|A\nJäger, Tobias|A|-\n";
    const pipeExtr = extrahiereLokalDokument({ mime: "text/csv", bytes: new TextEncoder().encode(pipe) });
    expect(pipeExtr.ergebnis.trennzeichen).toBe("|");
    expect(zuordnenDienstplanEntwurf(pipeExtr.ergebnis, gastro, { monat: "2026-11" }).zuordnungen).toHaveLength(3);

    // Breite XLSX (>= 48 Spalten) mit deutschen Monatsnamen (Sept./Okt.)
    const tage50 = ["Personalnummer", ...Array.from({ length: 50 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 8, 1 + i));
      return `${d.getUTCDate()}. ${d.getUTCMonth() === 8 ? "Sept." : "Okt."} ${d.getUTCFullYear()}`;
    })];
    const wideXlsx = makeXlsx("Quartal", [tage50, ["1001", ...Array.from({ length: 50 }, () => "F")]]);
    const wideRes = verarbeiteAltplanDokumentLokal({
      mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      bytes: wideXlsx,
      mandant: klinik,
      monat: "2026-09",
    });
    expect(wideRes.zuordnungenAnzahl).toBe(50);
    expect(wideRes.ungueltigeDatenAnzahl).toBe(0);
    expect(wideRes.plausibel).toBe(true);
  });

  it("lokal-dokument überspringt Summenzeilen (Summe/Gesamt) ohne reale Nachnamen wie Gesamtbach zu verlieren", () => {
    const csv = "Name;15. Sept. 2026;16. Sept. 2026\r\nMüller, Anna (FK, OP);F;OP\r\nGesamt;1;1\r\nSumme;1;1\r\nGesamtbach, Tom;F;S\r\n";
    const extr = extrahiereLokalDokument({ mime: "text/csv", bytes: new TextEncoder().encode(csv) });
    const entwurf = zuordnenDienstplanEntwurf(extr.ergebnis, klinik, { monat: "2026-09" });
    expect(entwurf.zuordnungen).toHaveLength(2);
    expect(entwurf.unbekanntePersonen).toEqual(["Gesamtbach, Tom"]);
    expect(pruefeAltplanPlausibilitaet(entwurf, klinik).plausibel).toBe(false);

    const ohneUnbekannt = "Name;15. Sept. 2026;16. Sept. 2026\r\nMüller, Anna (FK, OP);F;OP\r\nSumme;1;1\r\n";
    const extrOk = extrahiereLokalDokument({ mime: "text/csv", bytes: new TextEncoder().encode(ohneUnbekannt) });
    const eOk = zuordnenDienstplanEntwurf(extrOk.ergebnis, klinik, { monat: "2026-09" });
    expect(eOk.zuordnungen).toHaveLength(2);
    expect(eOk.unbekanntePersonen).toEqual([]);
    expect(pruefeAltplanPlausibilitaet(eOk, klinik).plausibel).toBe(true);

    // Transponiert: Summenspalte überspringen, echte Person bleibt zugeordnet
    const transSum = zuordnenDienstplanEntwurf({
      format: "csv",
      kopfzeile: ["Datum", "Müller, Anna ((FK))", "Summe"],
      zeilen: [["Mon 02.11.2026", "F", "1"], ["03.11.2026 (Die)", "S", "1"]],
    }, klinik, { monat: "2026-11" });
    expect(transSum.zuordnungen).toHaveLength(2);
    expect(transSum.unbekanntePersonen).toEqual([]);
    expect(transSum.ungueltigeDaten).toEqual([]);

    // Gemischte Klammern "(FK]" werden nicht gefälscht; doppelte "((FK))" hinterlassen kein "()"
    const klammern = zuordnenDienstplanEntwurf({
      format: "csv",
      kopfzeile: ["Name", "02.11.2026"],
      zeilen: [["Müller, Anna ((FK))", "F"], ["Unbekannt, Clara (FK]", "F"]],
    }, klinik, { monat: "2026-11" });
    expect(klammern.zuordnungen).toHaveLength(1);
    expect(klammern.unbekanntePersonen).toEqual(["Unbekannt, Clara (FK]"]);

    // Multiline-Quoted-CSV: ";" und "," innerhalb mehrzeiliger Anführungszeichen dürfen Trennzeichen nicht kippen
    const multiQuoted = 'Name,Notiz,01.11.2026\r\n"Müller, Anna","Bemerkung;\r\nTeil A, Teil B",F\r\n"Schäfer, Jürgen","X;Y",S\r\n';
    const mqExtr = extrahiereLokalDokument({ mime: "text/csv", bytes: new TextEncoder().encode(multiQuoted) });
    expect(mqExtr.ergebnis.trennzeichen).toBe(",");
    expect(mqExtr.ergebnis.kopfzeile).toEqual(["Name", "Notiz", "01.11.2026"]);
    expect(mqExtr.ergebnis.zeilen).toHaveLength(2);
    const mqEntw = zuordnenDienstplanEntwurf(mqExtr.ergebnis, klinik, { monat: "2026-11" });
    expect(mqEntw.zuordnungen).toHaveLength(2);

    // tabellen.mjs: unbalancierte/überlange Datumsangaben werden nicht als Matrix-Kopf fehlgedeutet
    const badHeaderCsv = `Name;03.11.2026 (Di;03.11.2026 Di);03.11.2026 ${" ".repeat(80)}x\r\nMüller, Anna;F;S;F\r\n`;
    const bhExtr = extrahiereLokalDokument({ mime: "text/csv", bytes: new TextEncoder().encode(badHeaderCsv) });
    expect(bhExtr.ergebnis.tabellenLayout).not.toBe("matrix");
  });
});
