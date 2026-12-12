/* Import- und Exportdateien, wie sie aus Excel/LibreOffice kommen bzw. dorthin gehen. Nur erfundene Daten. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { parseKern } from "../server/lib/import/parser-kern.mjs";
import { analysieren } from "../server/lib/import/personen.mjs";
import { baueICS } from "../server/funktionen/kalender.mjs";
import { icsText } from "../src/lib/kalenderdatei.js";
import { csvDatei } from "../src/csvfeld.js";
import { objektberichtCsv } from "../server/lib/modul-objektbericht.mjs";
import * as XLSX from "../vendor/sheetjs/xlsx.mjs";

const lies = (buffer, name = "personen.csv") => parseKern({ buffer, name });

describe("Personalimport: Dateien aus Excel/LibreOffice", () => {
  it("Trennzeichen folgt der Kopfzeile, auch wenn die Datenzeilen viele Kommas tragen", () => {
    const r = lies(Buffer.from("Nachname;Vorname;Einheit;Qualifikationen\r\n"
      + "Muster;Mia;Nord;Ersthelfer, Brandschutz, Stapler, Sachkunde, Hygiene, Kran, Gabelstapler\r\n"
      + "Probe;Paul;Nord;Ersthelfer, Brandschutz, Stapler, Sachkunde, Hygiene, Kran, Gabelstapler\r\n", "utf8"));
    expect(r.ok).toBe(true);
    expect(r.blaetter[0].zeilen[1]).toEqual(["Muster", "Mia", "Nord", "Ersthelfer, Brandschutz, Stapler, Sachkunde, Hygiene, Kran, Gabelstapler"]);
  });

  it("Titelzeile mit Kommas und Semikolons ändert das Trennzeichen nicht", () => {
    const r = lies(Buffer.from("Plan, Nord, Süd;;\r\nA;B;C\r\nD;E;F\r\nG;H;I\r\nJ;K;L\r\n", "utf8"));
    expect(r.blaetter[0].zeilen[1]).toEqual(["A", "B", "C"]);
  });

  it("Excel-Zahlenformat 00000 behält die führenden Nullen der Personalnummer", () => {
    for (const bookType of ["xlsx", "xls"]) {
      const ws = XLSX.utils.aoa_to_sheet([["Personalnummer", "Stunden"], [42, 40]]);
      ws.A2.z = "00000";
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "P");
      const r = lies(Buffer.from(XLSX.write(wb, { type: "buffer", bookType })), `p.${bookType}`);
      expect(r.blaetter[0].zeilen[1]).toEqual(["00042", 40]);
    }
  });

  it("eine wiederholte Kopfzeile wird nie als Person angelegt", () => {
    const kopf = ["Nachname", "Vorname", "Einheit", "Personalnummer"];
    const a = analysieren({ mandant: { personen: [], einheiten: [{ id: "e1", name: "Nord" }] }, heute: "2026-12-12",
      zeilen: [kopf, ["Muster", "Mia", "Nord", "001"], [...kopf], ["Probe", "Paul", "Nord", "002"]] });
    expect(a.datensaetze[1].fehler).toContain("Wiederholte Kopfzeile");
    expect(a.datensaetze[1].erlaubt).toEqual(["ueberspringen"]);
    expect(a.datensaetze[1].vorgabe).toBe("ueberspringen");
    expect(a.datensaetze[0].fehler).toEqual([]);
    expect(a.datensaetze[2].fehler).toEqual([]);
  });

  it("Windows-1252 mit Semikolon, Dezimalkomma, Umbruch im Feld und Leerzeilen", () => {
    const r = lies(Buffer.from('Nachname;Vorname;Stunden;Notiz\r\n;;;\r\nMüller;Jörg;38,5;"erste ""Zeile""\r\nzweite; Zeile"\r\n\r\n', "latin1"));
    expect(r.blaetter[0].zeilen[1]).toEqual(["Müller", "Jörg", "38,5", 'erste "Zeile"\r\nzweite; Zeile']);
    expect(r.blaetter[0].zeilen).toHaveLength(2);
  });
});

describe("Exporte", () => {
  it("CSV-Datei beginnt mit BOM und nutzt CRLF (Umlaute in Excel)", () => {
    expect(csvDatei(["Einheit", "Süd"])).toBe("﻿Einheit\r\nSüd");
    expect(readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8")).toContain("lade(`auswertung-betriebsrat-${a.stand}.csv`, csvDatei(");
  });

  it("ICS-Download entfernt Steuerzeichen", () => {
    expect(icsText("Fr\u0000ü\u000Bh\u007F\tx")).toBe("Früh\tx");
  });

  it("ICS-Feed faltet nie mitten in einem Zeichen (Ersatzpaare bleiben ganz)", () => {
    for (let n = 0; n < 6; n++) {
      const titel = "x".repeat(60 + n) + "\u{1F319}".repeat(40);
      const ics = baueICS("B", [{ id: "t", titel, datum: "2026-12-02", von: "08:00", endDatum: "2026-12-02", bisZeit: "16:00" }],
        new Date("2026-12-01T10:00:00Z"));
      const gesendet = Buffer.from(ics, "utf8").toString("utf8");
      expect(gesendet).not.toContain("�"); // kollision-ok: Ersatzzeichen U+FFFD darf nirgends vorkommen
      expect(gesendet.replace(/\r\n /g, "")).toContain(`SUMMARY:${titel}`);
      for (const z of gesendet.split("\r\n")) expect(Buffer.byteLength(z)).toBeLessThanOrEqual(75);
    }
  });
});

describe("Objektbericht-CSV", () => {
  it("Text mit Komma oder Tabulator bleibt auch bei automatischer Trennzeichenerkennung eine Zelle", () => {
    const csv = objektberichtCsv({ objekt: "Lager,=1+1", von: "2026-12-01", bis: "2026-12-02", tage: [], ereignisse: [] });
    expect(csv).toContain('Objekt;"Lager,=1+1"');
  });
});
