/* ==========================================================================
   W69 — IMPORT- & CSV-/JSON-PARSER-HÄRTUNG (einrichtungszugriff.mjs)

   Prüft:
   - Deutsche Excel-CSV-Dateien (;, ,, UTF-8-BOM, Umlaute, CRLF, zitierte
     Felder mit Komma/Semikolon/Zeilenumbruch/""-Escape, Leerzeilen, ;;;,
     nicht geschlossene Anführungszeichen)
   - CSV-Formelschutz (=, +, -, @, \t, \r, \n, auch nach Leerzeichen/NBSP)
   - Groß-/Kleinschreibung, Whitespace, NBSP, NFC/NFD bei Dubletten +
     fehlender Vor-/Nachname
   - Datumsformate (YYYY-MM-DD, DD.MM.YYYY) & echte Kalenderprüfung
     (2025-02-29 / 31.02.2026 / 2026-04-31 / 01.02.26 abgewiesen; 2024-02-29 OK)
   - Prototyp-Schlüssel, Größenlimit (2 MB), Zeilenlimit (5000), leere/kaputte
     Uploads, BOM in JSON
   - Alle 8 synthetischen CSV-/JSON-Dateien aus werkzeug/qa-abnahme/testdaten/
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  csvParsen,
  formelSchuetzen,
  uploadParsen,
  konflikteErkennen,
  istGueltigesDatum,
  datumNormalisieren,
  MAX_UPLOAD_BYTES,
  MAX_ZEILEN,
} from "../server/funktionen/einrichtungszugriff.mjs";
import { parseAltplanKern, parseAltplanText } from "../server/lib/import/parser-kern.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TESTDATEN = path.join(WURZEL, "werkzeug", "qa-abnahme", "testdaten");

describe("W69 Import- & CSV-/JSON-Härtung (einrichtungszugriff.mjs)", () => {
  it("parst deutsche Excel-CSV mit BOM, CRLF, Umlauten, zitierten Feldern, Leerzeilen und Trennzeichen-Erkennung", () => {
    const csvSemi = [
      "\uFEFFPersonalnummer;Vorname;Nachname;E-Mail;Einheit;Notiz",
      "",
      'P-01;Jörg;Müller;"joerg@example.invalid";"Team A; Nord";"Zeile 1',
      'Zeile 2 mit ""Zitat"""',
      ";;;;;",
      "P-02;Åsa;Schäfer;asa@example.invalid;Team B;OK",
      "",
    ].join("\r\n");

    const zeilen = csvParsen(csvSemi);
    expect(zeilen).toHaveLength(2);
    expect(zeilen[0].personalnummer).toBe("P-01");
    expect(zeilen[0].vorname).toBe("Jörg");
    expect(zeilen[0].nachname).toBe("Müller");
    expect(zeilen[0].einheit).toBe("Team A; Nord");
    expect(zeilen[0].notiz).toContain('Zeile 2 mit "Zitat"');
    expect(zeilen[1].nachname).toBe("Schäfer");

    const csvKomma = 'personalnummer,vorname,nachname,einheit\nK-1,"Anna, Lena",Weiß,"Station, West"\n';
    const komZeilen = csvParsen(csvKomma);
    expect(komZeilen).toHaveLength(1);
    expect(komZeilen[0].vorname).toBe("Anna, Lena");
    expect(komZeilen[0].einheit).toBe("Station, West");

    // Nicht geschlossenes Anführungszeichen wird strikt abgelehnt
    expect(() => csvParsen('personalnummer;vorname\n1;"unterminated')).toThrow(/Anführungszeichen/);
    // Nur Trennzeichen-Leerzeilen ohne Daten werden abgelehnt
    expect(() => csvParsen("personalnummer;vorname\n;;\n   ;   \n")).toThrow(/keine Datenzeilen|Datenzeile/);
  });

  it("neutralisiert Tabellenformeln auch nach führenden Leer-, Tab-, Zeilenumbruch- und NBSP-Zeichen", () => {
    const gefaehrlich = [
      "=1+1",
      "   =CMD|' /C calc'!A0",
      "+2+3",
      "-4+5",
      "@SUM(A1:A2)",
      "\t=HYPERLINK(\"http://x\")",
      "\r=1+1",
      "\n=1+1",
      "\u00A0=1+1",
      " \u00A0 +cmd",
    ];
    for (const wert of gefaehrlich) {
      const res = formelSchuetzen(wert);
      expect(res.neutralisiert, `Formel nicht erkannt: ${JSON.stringify(wert)}`).toBe(true);
      expect(res.wert.startsWith("'"), `Fehlendes Apostroph bei: ${JSON.stringify(wert)}`).toBe(true);
    }
    expect(formelSchuetzen("-12.5", { negativZahlErlaubt: true })).toEqual({ wert: "-12.5", neutralisiert: false });
    expect(formelSchuetzen("Normaler Text")).toEqual({ wert: "Normaler Text", neutralisiert: false });
  });

  it("validiert YYYY-MM-DD und deutsches DD.MM.YYYY echt kalendarisch (Schaltjahr & ungültige Daten)", () => {
    expect(istGueltigesDatum("2024-02-29")).toBe(true);
    expect(istGueltigesDatum("2025-02-29")).toBe(false);
    expect(istGueltigesDatum("2026-04-31")).toBe(false);
    expect(istGueltigesDatum("2026-13-01")).toBe(false);
    expect(istGueltigesDatum("2026-12-20")).toBe(true);

    expect(datumNormalisieren("20.12.2026")).toBe("2026-12-20");
    expect(datumNormalisieren("29.02.2024")).toBe("2024-02-29");
    expect(datumNormalisieren("29.02.2025")).toBe("");
    expect(datumNormalisieren("31.02.2026")).toBe("");
    expect(datumNormalisieren("01.02.26")).toBe("");
    expect(datumNormalisieren("2026-12-20")).toBe("2026-12-20");
    expect(datumNormalisieren("2025-02-29")).toBe("");
  });

  it("erkennt Dubletten unabhängig von Groß-/Kleinschreibung, Whitespace, NBSP/NFC sowie fehlenden Nachnamen und kaputtem Datum", () => {
    const mandant = {
      personen: [
        { id: "m1", personalnummer: "P-100", vorname: "Klara", nachname: "Müller", email: "klara.mueller@example.invalid" },
      ],
    };
    const vorgang = {
      personal: [
        { key: "p1", personalnummer: " p-100 ", vorname: "Klara", nachname: "Mu\u0308ller", email: "KLARA.MUELLER@example.invalid", einheit: "Team A", rolle: "mitarbeiter", schichtmodell: "3S", ausgeschlossen: false },
        { key: "p2", personalnummer: "P-101", vorname: "OhneNachname", nachname: "", email: "ohne@example.invalid", einheit: "Team A", rolle: "mitarbeiter", schichtmodell: "3S", ausgeschlossen: false, eintrittUngueltig: "31.02.2026" },
        { key: "p3", personalnummer: "P-102", vorname: "Neu", nachname: "Person", email: "neu\u00A0@example.invalid", einheit: "Team A", rolle: "mitarbeiter", schichtmodell: "3S", ausgeschlossen: false },
      ],
      schichtplan: [
        { key: "s1", personalnummer: "p-102", datum: "2025-02-29", dienst: "F", schichtmodell: "3S", ausgeschlossen: false },
        { key: "s2", personalnummer: "p-102", datum: "2026-12-20", dienst: "F", schichtmodell: "3S", ausgeschlossen: false },
      ],
      rollenEntwurf: {},
    };
    const k = konflikteErkennen(vorgang, mandant);
    expect(k.some((x) => x.key === "p1" && x.typ === "doppelte_personalnummer" && x.schwere === "fehler")).toBe(true);
    expect(k.some((x) => x.key === "p1" && x.typ === "doppelte_email" && x.schwere === "fehler")).toBe(true);
    expect(k.some((x) => x.key === "p1" && x.typ === "doppelter_name" && x.schwere === "warnung")).toBe(true);
    expect(k.some((x) => x.key === "p2" && x.typ === "fehlende_zuordnung" && x.schwere === "fehler")).toBe(true);
    expect(k.some((x) => x.key === "p2" && x.typ === "ungueltiges_datum" && x.schwere === "warnung")).toBe(true);
    expect(k.some((x) => x.key === "s1" && x.typ === "fehlende_zuordnung" && x.schwere === "fehler")).toBe(true);
    expect(k.some((x) => x.key === "s2" && x.schwere === "fehler")).toBe(false);
  });

  it("schützt gegen Prototyp-Schlüssel, leere/kaputte Uploads, Größen- und Zeilenlimits sowie BOM in JSON", () => {
    const bomJson = '\uFEFF[{"__proto__":{"polluted":true},"constructor":"bad","prototype":"bad","personalnummer":"P-1","vorname":"A","nachname":"B"}]';
    expect(() => uploadParsen({ format: "json", dateiname: "test.json", inhalt: bomJson })).toThrow(/Unzulässiger Objektschlüssel/);
    expect(({}).polluted).toBeUndefined();

    const gueltigBom = '\uFEFF[{"personalnummer":"P-1","vorname":"A","nachname":"B"}]';
    const parsed = uploadParsen({ format: "json", dateiname: "test.json", inhalt: gueltigBom });
    expect(parsed.daten).toHaveLength(1);
    expect(Object.hasOwn(parsed.daten[0], "__proto__")).toBe(false);
    expect(Object.hasOwn(parsed.daten[0], "constructor")).toBe(false);
    expect(Object.hasOwn(parsed.daten[0], "prototype")).toBe(false);

    expect(() => uploadParsen({ format: "json", inhalt: "{kaputt" })).toThrow(/Ungültiges JSON/);
    expect(() => uploadParsen({ format: "json", inhalt: "[]" })).toThrow(/keine Datensätze/);
    expect(() => uploadParsen({ format: "xml", inhalt: "<a/>" })).toThrow(/Nur CSV und JSON/);
    expect(() => uploadParsen({ inhalt: null })).toThrow(/Fehlender Dateiinhalt/);

    // Größenlimit (> 2 MB)
    const zuGross = "a".repeat(MAX_UPLOAD_BYTES + 10);
    expect(() => uploadParsen({ format: "csv", inhalt: zuGross })).toThrow(/Dateigröße/);

    // Zeilenlimit (> 5000)
    const zuVieleZeilen = ["pnr;name", ...Array.from({ length: MAX_ZEILEN + 5 }, (_, i) => `P-${i};N`)].join("\n");
    expect(() => uploadParsen({ format: "csv", inhalt: zuVieleZeilen })).toThrow(/Zeilenanzahl/);
  });

  it("parst alle 8 synthetischen CSV-/JSON-Dateien aus werkzeug/qa-abnahme/testdaten/ fehlerfrei", () => {
    const dateien = [
      ["personal-basis-100-101.csv", "csv", 2],
      ["personal-basis-100-101.json", "json", 2],
      ["personal-enterprise-500-501.csv", "csv", 2],
      ["personal-enterprise-500-501.json", "json", 2],
      ["personal-einrichtung-mit-konflikten.csv", "csv", 12],
      ["personal-einrichtung-mit-konflikten.json", "json", 12],
      ["schichtplan-beispiel.csv", "csv", 18],
      ["schichtplan-beispiel.json", "json", 18],
    ];
    for (const [name, format, erwartet] of dateien) {
      const inhalt = readFileSync(path.join(TESTDATEN, name), "utf8");
      const erg = uploadParsen({ format, dateiname: name, inhalt });
      expect(erg.format, name).toBe(format);
      expect(erg.daten.length, name).toBe(erwartet);
    }
  });
});

describe("ALT-01 CSV/TSV/Copy-Paste Kodierung & Trennzeichen (parser-kern.mjs)", () => {
  it("erkennt UTF-8, UTF-8-BOM, Windows-1252 und Latin-1 automatisch inkl. Umlauten und €", () => {
    const utf8 = Buffer.from("Mitarbeiter,01.12,02.12\nJörg,F,S\n", "utf8");
    const r8 = parseAltplanKern({ buffer: utf8, name: "plan.txt" });
    expect(r8.ok).toBe(true);
    expect(r8.kodierung).toBe("utf-8");
    expect(r8.trenner).toBe(",");
    expect(r8.blaetter[0].zeilen[1]).toEqual(["Jörg", "F", "S"]);

    const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("PNr;Name;01.12\n00042;Schäfer;F\n", "utf8")]);
    const rBom = parseAltplanKern({ buffer: bom, name: "plan.csv" });
    expect(rBom.ok).toBe(true);
    expect(rBom.kodierung).toBe("utf-8-bom");
    expect(rBom.trenner).toBe(";");
    expect(rBom.blaetter[0].zeilen[1][0]).toBe("00042");

    // Windows-1252 mit € (0x80) und ü (0xFC)
    const cp1252 = Buffer.from([
      ...Buffer.from("Name;Wert;Hinweis\nM", "latin1"), 0xfc, ...Buffer.from("ller;100 ", "latin1"), 0x80, ...Buffer.from(";F\n", "latin1"),
    ]);
    const rCp = parseAltplanKern({ buffer: cp1252, name: "alt.csv" });
    expect(rCp.ok).toBe(true);
    expect(rCp.kodierung).toBe("windows-1252");
    expect(rCp.blaetter[0].zeilen[1][0]).toBe("Müller");
    expect(rCp.blaetter[0].zeilen[1][1]).toBe("100 €");
    expect(rCp.hinweise.some((h) => h.code === "ZEICHENSATZ_ERSATZ")).toBe(true);

    // ISO-8859-1 / Latin-1 (nur Bytes >= 0xA0, kein 0x80..0x9F)
    const latin1 = Buffer.from([...Buffer.from("Name;Tag\nSch", "latin1"), 0xe4, ...Buffer.from("fer;F\n", "latin1")]);
    const rL1 = parseAltplanKern({ buffer: latin1, name: "latin.csv" });
    expect(rL1.ok).toBe(true);
    expect(rL1.kodierung).toBe("iso-8859-1");
    expect(rL1.blaetter[0].zeilen[1][0]).toBe("Schäfer");
  });

  it("erkennt , ; Tab und | ohne Semikolon-Zwang und ohne feste Kopfzeilen + Copy-Paste neutralisiert Abwesenheiten", () => {
    const faelle = [
      ["komma", "Person,Tag1,Tag2\n00123,F,Frei\n", ",", "csv"],
      ["semi", "Person;Tag1;Tag2\n00123;F;Frei\n", ";", "csv"],
      ["tab", "Person\tTag1\tTag2\n00123\tF\tFrei\n", "\t", "tsv"],
      ["pipe", "Person|Tag1|Tag2\n00123|F|Frei\n", "|", "csv"],
    ];
    for (const [label, text, trenner, fmt] of faelle) {
      const rFile = parseAltplanKern({ buffer: Buffer.from(text, "utf8"), name: `ohne-zwang.${label}.txt` });
      expect(rFile.ok, label).toBe(true);
      expect(rFile.trenner, label).toBe(trenner);
      expect(rFile.format, label).toBe(fmt);
      expect(rFile.blaetter[0].zeilen[1][0], label).toBe("00123");

      const rPaste = parseAltplanText({ text });
      expect(rPaste.ok, `paste-${label}`).toBe(true);
      expect(rPaste.format, `paste-${label}`).toBe("copy_paste");
      expect(rPaste.trenner, `paste-${label}`).toBe(trenner);
    }

    // Copy-Paste mit Abwesenheit & Mehrfachzeile (Legitime Mehrfachschicht derselben Person)
    const paste = parseAltplanText({
      text: "Mitarbeiter|Datum|Schicht\nAnna|01.12.2026|F\nAnna|01.12.2026|B\nBen|01.12.2026|Schwanger / Mutterschutz\n",
    });
    expect(paste.ok).toBe(true);
    expect(paste.eintraege.filter((e) => e.quelle.zeile === 2 || e.quelle.zeile === 3)).toHaveLength(6);
    const benAbw = paste.eintraege.find((e) => e.quelle.zeile === 4 && e.quelle.spalte === 3);
    expect(benAbw.zustand).toBe("abwesenheit");
    expect(benAbw.anzeigeText).toBe("Abwesenheit (Art nicht übernommen)");
    expect(benAbw.quelle.originalText).toBeUndefined();
    expect(JSON.stringify(paste)).not.toMatch(/Schwanger|Mutterschutz/i);
    expect(paste.vollstaendigkeit.komplett).toBe(true);
  });
});
