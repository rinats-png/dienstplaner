/* ==========================================================================
   W69 — HAUPT-IMPORT-AUDIT (parser-kern.mjs, personen.mjs, csvfeld.js)

   Prüft gezielt dieselben Kantenfälle wie in einrichtungszugriff.mjs:
   - UTF-8-BOM, ; / , / \t, führende Leerzeilen mit Leerraum, CRLF,
     zitierte Felder mit Trennzeichen/Zeilenumbruch/""-Escape, offene Quotes
   - CSV-Formelschutz (csvText inkl. \n, \u00A0, \t, \r vor = + - @)
   - Unicode-NFC/NFD (Kopfzeilen & Dubletten), NBSP, Groß-/Kleinschreibung
   - Datumsformate (YYYY-MM-DD, DD.MM.YYYY) & echte Kalenderprüfung
     (2024-02-29 OK; 2025-02-29, 31.02.2026, 01.02.26 abgewiesen)
   - Zeilen-/Spaltenlimits, Prototyp-Schlüssel in zuordnungPruefen,
     keine Stacktraces in Fehlermeldungen
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { parseKern } from "../server/lib/import/parser-kern.mjs";
import {
  analysieren,
  datumAusZelle,
  kopfNormalisieren,
  spaltenVorschlag,
  zuordnungPruefen,
} from "../server/lib/import/personen.mjs";
import { csvText } from "../src/csvfeld.js";

const utf8 = (s) => Buffer.from(s, "utf8");

describe("W69 Haupt-Import-Audit", () => {
  it("parst UTF-8-BOM, führende Leerzeile, CRLF, zitierte Trennzeichen, Zeilenumbrüche und \"\"-Escapes", () => {
    const csv = [
      "\uFEFF   ",
      'Nachname;Vorname;Personalnummer;"Einheit";Notiz',
      'Müller;Jörg;P-01;"Team A; Nord";"Zeile 1',
      'Zeile 2 mit ""Zitat"" und Komma, hier"',
      "Schäfer;Åsa;P-02;Team B;OK",
    ].join("\r\n");

    const erg = parseKern({ buffer: utf8(csv), name: "personal.csv" });
    expect(erg.ok).toBe(true);
    expect(erg.format).toBe("csv");
    const zeilen = erg.blaetter[0].zeilen;
    expect(zeilen).toHaveLength(3);
    expect(zeilen[1][3]).toBe("Team A; Nord");
    expect(zeilen[1][4]).toContain('Zeile 2 mit "Zitat" und Komma, hier');
    expect(zeilen[2][0]).toBe("Schäfer");

    const tsv = parseKern({ buffer: utf8("Nachname\tVorname\tEinheit\nWeiß\tAnna\tNord\n"), name: "liste.tsv" });
    expect(tsv.ok).toBe(true);
    expect(tsv.format).toBe("tsv");
    expect(tsv.blaetter[0].zeilen[1][0]).toBe("Weiß");

    const komma = parseKern({ buffer: utf8('Nachname,Vorname,Einheit\n"Groß, Eva",Lena,"Station, Ost"\n'), name: "liste.csv" });
    expect(komma.ok).toBe(true);
    expect(komma.blaetter[0].zeilen[1][0]).toBe("Groß, Eva");
    expect(komma.blaetter[0].zeilen[1][2]).toBe("Station, Ost");
  });

  it("weist ungeschlossene Anführungszeichen und Limitüberschreitungen ohne Stacktrace ab", () => {
    const kaputt = parseKern({ buffer: utf8('Nachname;Vorname\n"Offen;Anna'), name: "kaputt.csv" });
    expect(kaputt.ok).toBe(false);
    expect(kaputt.code).toBe("BESCHAEDIGT");
    expect(kaputt.nachricht).not.toMatch(/at\s+\w+\s+\(/);

    const zuVieleZeilen = parseKern({ buffer: utf8("A;B\n1;2\n3;4\n5;6\n"), name: "zuviel.csv", grenzen: { zeilen: 2 } });
    expect(zuVieleZeilen.ok).toBe(false);
    expect(zuVieleZeilen.code).toBe("ZU_VIELE_ZEILEN");
    expect(zuVieleZeilen.nachricht).not.toMatch(/at\s+\w+\s+\(/);

    const zuVieleSpalten = parseKern({ buffer: utf8("A;B;C;D\n1;2;3;4\n"), name: "spalten.csv", grenzen: { spalten: 2 } });
    expect(zuVieleSpalten.ok).toBe(false);
    expect(zuVieleSpalten.code).toBe("ZU_VIELE_SPALTEN");
  });

  it("schützt CSV-Ausgaben (csvText) gegen Formel-Injection inkl. \\n, \\u00A0, \\t, \\r", () => {
    for (const gefahr of ["=1+1", " =1+1", "+cmd", "-2+3", "@SUM(A1)", "\t=1", "\r=1", "\n=1", "\u00A0=1"]) {
      const out = csvText(gefahr);
      expect(out.startsWith("'") || out.startsWith("\"'"), `Nicht entschärft: ${JSON.stringify(gefahr)} -> ${out}`).toBe(true);
    }
  });

  it("normalisiert NFC/NFD in Spaltenköpfen sowie NBSP & Case bei Dublettenerkennung", () => {
    // macOS-NFD-Umlaut in Kopfzeile muss auf "taetigkeit" (funktion) mappen
    expect(kopfNormalisieren("Ta\u0308tigkeit")).toBe("taetigkeit");
    const vorschlag = spaltenVorschlag(["Nachname", "Vorname", "Einheit", "Ta\u0308tigkeit"]);
    expect(vorschlag.zuordnung.funktion).toBe(3);

    const mandant = {
      id: "m1",
      einheiten: [{ id: "e1", name: "Team A" }],
      standorte: [],
      qualifikationen: [],
      personen: [
        { id: "p1", vorname: "Klara", nachname: "Müller", personalnummer: "P\u00A0100", einheitId: "e1" },
      ],
    };
    const zeilen = [
      ["Nachname", "Vorname", "Personalnummer", "Einheit"],
      ["Mu\u0308ller", "Klara", "p 100", "Team A"],
      ["Mu\u0308ller", "Klara", "P-200", "Team A"],
    ];
    const erg = analysieren({ mandant, zeilen, heute: "2026-12-20" });
    expect(erg.ok).toBe(true);
    expect(erg.datensaetze[0].dublette?.art).toBe("personalnummer");
    expect(erg.datensaetze[0].dublette?.personId).toBe("p1");
    expect(erg.datensaetze[1].dublette?.art).toBe("name");
  });

  it("prüft Datumsformate (YYYY-MM-DD / DD.MM.YYYY) echt kalendarisch und blockt Prototyp-Schlüssel in zuordnungPruefen", () => {
    expect(datumAusZelle("2024-02-29")).toEqual({ wert: "2024-02-29" });
    expect(datumAusZelle("20.12.2026")).toEqual({ wert: "2026-12-20" });
    expect(datumAusZelle("2025-02-29").ungueltig).toBe(true);
    expect(datumAusZelle("31.02.2026").ungueltig).toBe(true);
    expect(datumAusZelle("01.02.26")).toEqual({ ungueltig: true, grund: "jahr-zweistellig" });

    const protoObj = JSON.parse('{"__proto__":0,"nachname":0}');
    expect(zuordnungPruefen(protoObj, 3).ok).toBe(false);
    expect(zuordnungPruefen({ constructor: 0 }, 3).ok).toBe(false);
    expect(zuordnungPruefen({ prototype: 0 }, 3).ok).toBe(false);
  });
});
