/* ==========================================================================
   P27-W07 (ID 58) — DETERMINISTISCHE TEXT-SCHWÄRZUNG (schwaerzung.mjs)

   Prüft lückenlose, deterministische und ausfallsichere Text-Schwärzung mit
   ausschließlich synthetischen Platzhalterdaten:
     - IBAN (kompakt, gruppiert, Bindestrich, unregelmäßig; DE & EU/EWR/CH)
     - Deutsche SVNR (Sozialversicherungsnummer: kompakt, Leerzeichen, Strich)
     - Steuer-ID (11 Ziffern, kompakt & gruppiert, mit und ohne Etikett)
     - Geburtsdatum (dd.mm.yyyy, yyyy-mm-dd, d.m.yyyy; mit/ohne Etikett)
     - E-Mail-Adressen (Standard, mailto:, verschleiert)
     - Telefonnummern (+49, 0049, 0xxx mit Leerzeichen/Schrägstrich/Bindestrich)
     - Personalnummer (diverse Etiketten und Kurzpräfixe)
   Sowie:
     - Erhalt eindeutiger Dienstplan-Kürzel, Zeiten und aktueller Planungsdaten
     - Zero-Leak-Roundtrip (zweiter Lauf findet 0 Treffer, Idempotenz)
     - Umgehungsversuche (Vollbreite/NFKC, Nullbreiten-/Formatzeichen Cf)
     - Fail-closed bei fehlerhaften, zu langen oder bösartigen Eingaben/Optionen
     - Reines Modul (keine Importe, kein Netz, kein FS, kein DOM)
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  SCHWAERZUNG_GRENZEN,
  SCHWAERZUNG_TEXT_GRENZEN,
  SCHWAERZUNG_PLATZHALTER,
  schwaerzungsBoxenPruefen,
  textSchwaerzen,
} from "../server/lib/intelligence/upload/schwaerzung.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("Text-Schwärzung — IBAN (DE & EU, kompakt & getrennt)", () => {
  const IBAN_FAELLE = [
    ["DE kompakt", "DE89370400440532013000"],
    ["DE 4er-Gruppen", "DE89 3704 0044 0532 0130 00"],
    ["DE Bindestrich", "DE89-3704-0044-0532-0130-00"],
    ["DE kleingeschrieben", "de89 3704 0044 0532 0130 00"],
    ["DE unregelmäßig getrennt", "DE89 37040044 05320130 00"],
    ["DE Leerzeichen nach Land", "DE 89 3704 0044 0532 0130 00"],
    ["AT (EU)", "AT61 1904 3002 3457 3201"],
    ["AT kompakt", "AT611904300234573201"],
    ["BE (EU)", "BE68 5390 0754 7034"],
    ["FR (EU alphanumerisch)", "FR14 2004 1010 0505 0001 3M02 606"],
    ["FR kompakt", "FR1420041010050500013M02606"],
    ["NL (EU alphanumerisch)", "NL91 ABNA 0417 1643 00"],
    ["IT (EU alphanumerisch)", "IT60 X054 2811 1010 0000 0123 456"],
    ["ES (EU)", "ES91 2100 0418 4502 0005 1332"],
    ["PL (EU)", "PL61 1090 1014 0000 0712 1981 2874"],
    ["IE (EU alphanumerisch)", "IE29 AIBK 9311 5212 3456 78"],
    ["SE (EU)", "SE45 5000 0000 0583 9825 7466"],
    ["DK (EU)", "DK50 0040 0440 1162 43"],
    ["FI (EU)", "FI21 1234 5600 0007 85"],
    ["PT (EU)", "PT50 0002 0123 1234 5678 9015 4"],
    ["CH (SEPA)", "CH93 0076 2011 6238 5295 7"],
    ["NO (EWR, 15 Zeichen)", "NO93 8601 1117 947"],
    ["GB (SEPA)", "GB29 NWBK 6016 1331 9268 19"],
    ["DE synthetisch ohne MOD97", "DE00 1234 5678 9012 3456 78"],
  ];

  for (const [label, iban] of IBAN_FAELLE) {
    it(`schwärzt ${label}`, () => {
      const r = textSchwaerzen(`Konto: ${iban}, aktiv.`);
      expect(r.ok).toBe(true);
      expect(r.treffer.iban).toBe(1);
      expect(r.text).toBe(`Konto: ${SCHWAERZUNG_PLATZHALTER.iban}, aktiv.`);
      expect(r.text).not.toContain(iban);
      expect(r.text).not.toContain(iban.replace(/[\s-]+/g, ""));
    });
  }

  it("konsumiert nach der IBAN kein kurzes Folgewort", () => {
    const r = textSchwaerzen("DE89 3704 0044 0532 0130 00 ok im Plan");
    expect(r.ok).toBe(true);
    expect(r.text).toBe(`${SCHWAERZUNG_PLATZHALTER.iban} ok im Plan`);
  });
});

describe("Text-Schwärzung — Deutsche SVNR", () => {
  const SVNR_FAELLE = [
    ["Standard mit Leerzeichen", "65 140371 M 123"],
    ["kompakt", "65140371M123"],
    ["kleingeschrieben", "65140371m123"],
    ["Bindestriche", "65-140371-M-123"],
    ["Schrägstriche", "65/140371/M/123"],
    ["getrenntes Datum & Prüfziffer", "65 14 03 71 M 12 3"],
    ["synthetische Platzhalter-SVNR", "12 345678 A 001"],
  ];

  for (const [label, svnr] of SVNR_FAELLE) {
    it(`schwärzt ${label}`, () => {
      const r = textSchwaerzen(`SVNR: ${svnr}; Schicht F`);
      expect(r.ok).toBe(true);
      expect(r.treffer.svnr).toBe(1);
      expect(r.text).toBe(`SVNR: ${SCHWAERZUNG_PLATZHALTER.svnr}; Schicht F`);
      expect(r.text).not.toContain(svnr);
    });
  }
});

describe("Text-Schwärzung — Steuer-ID (11 Ziffern)", () => {
  const STEUER_FAELLE = [
    ["kompakt", "12345678901", "12345678901"],
    ["gruppiert 2-3-3-3", "12 345 678 901", "12 345 678 901"],
    ["Bindestrich 2-3-3-3", "12-345-678-901", "12-345-678-901"],
    ["gruppiert 3-3-3-2", "123 456 789 01", "123 456 789 01"],
    ["mit Etikett", "Steuer-ID: 12 345 678 901", "12 345 678 901"],
    ["Etikett mit führender 0", "St-IdNr.: 01 234 567 890", "01 234 567 890"],
    ["Etikett IdNr kompakt", "IdNr. 98765432101", "98765432101"],
    ["Etikett TIN", "TIN: 54 321 098 765", "54 321 098 765"],
    ["Etikett unregelmäßig gruppiert", "Steueridentifikationsnummer: 12 34 56 78 90 1", "12 34 56 78 90 1"],
  ];

  for (const [label, eingabe, geheim] of STEUER_FAELLE) {
    it(`schwärzt ${label}`, () => {
      const r = textSchwaerzen(`Beleg ${eingabe} ok`);
      expect(r.ok).toBe(true);
      expect(r.treffer.steuerId).toBe(1);
      expect(r.text).toContain(SCHWAERZUNG_PLATZHALTER.steuerId);
      expect(r.text).not.toContain(geheim);
      expect(r.text).not.toContain(geheim.replace(/[\s-]+/g, ""));
    });
  }
});

describe("Text-Schwärzung — Geburtsdatum (DOB)", () => {
  const DOB_FAELLE = [
    ["dd.mm.yyyy ohne Etikett", "14.03.1985", "14.03.1985"],
    ["yyyy-mm-dd ohne Etikett", "1990-07-04", "1990-07-04"],
    ["d.m.yyyy ohne Etikett", "3.5.1978", "3.5.1978"],
    ["dd.mm.yyyy 2001 ohne Etikett", "02.01.2001", "02.01.2001"],
    ["yyyy-mm-dd 2008 ohne Etikett", "2008-06-15", "2008-06-15"],
    ["dd.mm.yyyy mit Etikett Geb.", "Geb.: 14.03.2026", "14.03.2026"],
    ["yyyy-mm-dd mit Etikett Geburtsdatum", "Geburtsdatum: 2025-02-19", "2025-02-19"],
    ["d.m.yyyy mit geboren am", "geboren am 5.3.2024", "5.3.2024"],
    ["dd.mm.yy mit Etikett geb.", "geb. 14.03.85", "14.03.85"],
    ["DOB englisch", "DOB: 1995-11-22", "1995-11-22"],
    ["dd/mm/yyyy mit Etikett", "Date of birth: 07/09/1988", "07/09/1988"],
  ];

  for (const [label, eingabe, geheim] of DOB_FAELLE) {
    it(`schwärzt ${label}`, () => {
      const r = textSchwaerzen(`Zeile ${eingabe} Ende`);
      expect(r.ok).toBe(true);
      expect(r.treffer.geburtsdatum).toBe(1);
      expect(r.text).toContain(SCHWAERZUNG_PLATZHALTER.geburtsdatum);
      expect(r.text).not.toContain(geheim);
    });
  }

  it("Option dobAlleDaten schwärzt auch aktuelle Planungsdaten", () => {
    const r = textSchwaerzen("Einsatz 05.11.2026 und 2026-12-25", { dobAlleDaten: true });
    expect(r.ok).toBe(true);
    expect(r.treffer.geburtsdatum).toBe(2);
    expect(r.text).toBe(`Einsatz ${SCHWAERZUNG_PLATZHALTER.geburtsdatum} und ${SCHWAERZUNG_PLATZHALTER.geburtsdatum}`);
  });
});

describe("Text-Schwärzung — E-Mail-Adressen", () => {
  const EMAIL_FAELLE = [
    ["Standard", "max.mustermann@example.org", "max.mustermann@example.org"],
    ["Subdomain + Plus", "person.a+tag@team.example.com", "person.a+tag@team.example.com"],
    ["Ziffern-Lokalteil", "100234@example.invalid", "100234@example.invalid"],
    ["mailto-Schema", "mailto:dienst@example.org", "dienst@example.org"],
    ["Satzpunkt bleibt erhalten", "Kontakt: test.user@example.org.", "test.user@example.org"],
    ["verschleiert Klammern", "test (at) example (punkt) org", "example"],
    ["verschleiert eckig", "test[at]example.org", "example.org"],
    ["verschleiert Worte", "test at example dot org", "example"],
  ];

  for (const [label, eingabe, geheim] of EMAIL_FAELLE) {
    it(`schwärzt ${label}`, () => {
      const r = textSchwaerzen(`Mail ${eingabe} ok`);
      expect(r.ok).toBe(true);
      expect(r.treffer.email).toBe(1);
      expect(r.text).toContain(SCHWAERZUNG_PLATZHALTER.email);
      expect(r.text).not.toContain(geheim);
    });
  }

  it("erhält nachgestellten Satzpunkt", () => {
    const r = textSchwaerzen("Bitte an test.user@example.org.");
    expect(r.ok).toBe(true);
    expect(r.text).toBe(`Bitte an ${SCHWAERZUNG_PLATZHALTER.email}.`);
  });
});

describe("Text-Schwärzung — Telefonnummern", () => {
  const TELEFON_FAELLE = [
    ["+49 Leerzeichen", "+49 171 2345678"],
    ["+49 Bindestrich", "+49-171-2345678"],
    ["+49 Schrägstrich", "+49/171/2345678"],
    ["+49 mit (0)", "+49 (0) 30 12345678"],
    ["+49 kompakt", "+491712345678"],
    ["0049 Leerzeichen", "0049 151 98765432"],
    ["0049 Bindestrich", "0049-30-12345678"],
    ["0049 Schrägstrich", "0049/151/98765432"],
    ["0049 mit (0)", "0049 (0) 40 123456"],
    ["0049 kompakt", "00491712345678"],
    ["0xxx Leerzeichen", "030 1234567"],
    ["0xxx 9-stellig", "030 123456"],
    ["0xxx Schrägstrich", "0151/98765432"],
    ["0xxx Bindestrich", "0171-2345678"],
    ["0xxx mit Durchwahl", "030/123456-78"],
    ["(0xxx) geklammert", "(030) 1234567"],
    ["0xxx kompakt 11-stellig", "01712345678"],
    ["0xxx Leerzeichen-Strich", "040 - 12 34 56 - 0"],
  ];

  for (const [label, tel] of TELEFON_FAELLE) {
    it(`schwärzt ${label}`, () => {
      const r = textSchwaerzen(`Rufnummer: ${tel}, Schicht F`);
      expect(r.ok).toBe(true);
      expect(r.treffer.telefon).toBe(1);
      expect(r.text).toBe(`Rufnummer: ${SCHWAERZUNG_PLATZHALTER.telefon}, Schicht F`);
      expect(r.text).not.toContain(tel);
    });
  }

  it("stoppt sauber vor Schichtzeiten und Planungsdaten", () => {
    const r = textSchwaerzen("Kontakt 0171 2345678 06:00-14:30 am 05.11.2026 bzw 2026-11-05");
    expect(r.ok).toBe(true);
    expect(r.text).toBe(`Kontakt ${SCHWAERZUNG_PLATZHALTER.telefon} 06:00-14:30 am 05.11.2026 bzw 2026-11-05`);
  });

  it("schwärzt kurze Telefonnummer mit Etikett", () => {
    const r = textSchwaerzen("Tel.: 123456");
    expect(r.ok).toBe(true);
    expect(r.treffer.telefon).toBe(1);
    expect(r.text).not.toContain("123456");
  });
});

describe("Text-Schwärzung — Personalnummer", () => {
  const PNR_FAELLE = [
    ["Personalnummer:", "Personalnummer: 100234", "100234"],
    ["Personal-Nr.:", "Personal-Nr.: 004711", "004711"],
    ["Pers.-Nr.", "Pers.-Nr. AB-4711", "AB-4711"],
    ["PersNr:", "PersNr: 77812", "77812"],
    ["Mitarbeiternummer:", "Mitarbeiternummer: 987654", "987654"],
    ["MA-Nr:", "MA-Nr: 00815", "00815"],
    ["P-Nr.", "P-Nr. 100234", "100234"],
    ["PNr", "PNr 4711", "4711"],
    ["PNR:", "PNR: 100234", "100234"],
    ["PNR-Präfix", "PNR-100234", "100234"],
    ["PN-kompakt", "PN77812", "77812"],
    ["MA-Präfix", "MA-00421", "00421"],
    ["P-Präfix 5-stellig", "P-10023", "10023"],
    ["PERS-Präfix", "PERS-12345", "12345"],
  ];

  for (const [label, eingabe, geheim] of PNR_FAELLE) {
    it(`schwärzt ${label}`, () => {
      const r = textSchwaerzen(`Zeile ${eingabe} F`);
      expect(r.ok).toBe(true);
      expect(r.treffer.personalnummer).toBe(1);
      expect(r.text).toContain(SCHWAERZUNG_PLATZHALTER.personalnummer);
      expect(r.text).not.toContain(geheim);
      expect(r.text.endsWith(" F")).toBe(true);
    });
  }
});

describe("Erhalt von Dienstplan-Daten, Zero-Leak-Roundtrip und Umgehungsschutz", () => {
  it("lässt eindeutige Schichtkürzel, Zeiten, aktuelle Daten, Posten und Aliase unverändert", () => {
    const text = [
      "Dienstplan 01.11.2026 - 30.11.2026",
      "Stand: 5.1.2027 | ISO: 2026-12-25",
      "Schichten: F, S, N, FD, SD, ND, U, K, F1, S2, N3, T12",
      "Zeiten: 06:00-14:30, 14:00-22:30, 22:00-06:00, 0600-1430",
      "Alias: P_BCDFGHJK | Posten: P-1, P-2 | Soll: 38,5h (480 min) | PLZ: 01067",
    ].join("\n");
    const r = textSchwaerzen(text);
    expect(r.ok).toBe(true);
    expect(r.anzahl).toBe(0);
    expect(r.geaendert).toBe(false);
    expect(r.text).toBe(text);
  });

  it("liefert Zero-Leak-Roundtrip über alle sieben Kategorien in einem Dokument", () => {
    const empfindlich = [
      "DE89 3704 0044 0532 0130 00",
      "DE89370400440532013000",
      "FR14 2004 1010 0505 0001 3M02 606",
      "65 140371 M 123",
      "65140371M123",
      "12 345 678 901",
      "98765432101",
      "14.03.1985",
      "1990-07-04",
      "3.5.1978",
      "2025-08-11",
      "muster.person@example.org",
      "+49 171 2345678",
      "0049/151/98765432",
      "030-1234567",
      "100234",
      "77812",
    ];
    const dokument = [
      "Planung 01.11.2026 - 30.11.2026 | Schicht F 06:00-14:30",
      "IBAN DE: DE89 3704 0044 0532 0130 00 / DE89370400440532013000",
      "IBAN EU: FR14 2004 1010 0505 0001 3M02 606",
      "SVNR: 65 140371 M 123 und 65140371M123",
      "Steuer-ID: 12 345 678 901 / 98765432101",
      "Geb.: 14.03.1985 | 1990-07-04 | 3.5.1978 | Geburtsdatum: 2025-08-11",
      "Mail: muster.person@example.org",
      "Tel: +49 171 2345678 | 0049/151/98765432 | 030-1234567",
      "Personalnummer: 100234 | PN77812",
    ].join("\n");

    const lauf1 = textSchwaerzen(dokument);
    expect(lauf1.ok).toBe(true);
    expect(lauf1.geaendert).toBe(true);
    expect(lauf1.treffer.iban).toBe(3);
    expect(lauf1.treffer.svnr).toBe(2);
    expect(lauf1.treffer.steuerId).toBe(2);
    expect(lauf1.treffer.geburtsdatum).toBe(4);
    expect(lauf1.treffer.email).toBe(1);
    expect(lauf1.treffer.telefon).toBe(3);
    expect(lauf1.treffer.personalnummer).toBe(2);

    for (const wert of empfindlich) {
      expect(lauf1.text).not.toContain(wert);
    }
    expect(lauf1.text).toContain("01.11.2026 - 30.11.2026");
    expect(lauf1.text).toContain("06:00-14:30");

    const lauf2 = textSchwaerzen(lauf1.text);
    expect(lauf2.ok).toBe(true);
    expect(lauf2.anzahl).toBe(0);
    expect(lauf2.geaendert).toBe(false);
    expect(lauf2.text).toBe(lauf1.text);
  });

  it("wehrt Vollbreite-(NFKC)- und Nullbreiten-/Formatzeichen-Umgehungen ab", () => {
    const zwsp = String.fromCharCode(0x200b);
    const softHyphen = String.fromCharCode(0x00ad);
    const eingabe = `DE89${zwsp}3704 0044 0532 0130 00 | test${softHyphen}@example.org | １２３４５６７８９０１`;
    const r = textSchwaerzen(eingabe);
    expect(r.ok).toBe(true);
    expect(r.treffer.iban).toBe(1);
    expect(r.treffer.email).toBe(1);
    expect(r.treffer.steuerId).toBe(1);
    expect(r.text).not.toContain("3704");
    expect(r.text).not.toContain("example.org");
    expect(r.text).not.toContain("12345678901");
    expect(r.text).not.toContain(zwsp); // kollision-ok: exakte Prüfung auf entferntes Steuerzeichen U+200B
    expect(r.text).not.toContain(softHyphen); // kollision-ok: exakte Prüfung auf entferntes Zeichen U+00AD
  });

  it("arbeitet fail-closed bei fehlerhaften, zu langen oder manipulierten Eingaben und Optionen", () => {
    const ungueltig = [null, undefined, 42, {}, [], true, Symbol("x"), "ok\u0000versteckt", "a\uD800b"];
    for (const wert of ungueltig) {
      const r = textSchwaerzen(wert);
      expect(r.ok).toBe(false);
      expect(r.grund).toBe("SCHWAERZUNG_TEXT_EINGABE_UNGUELTIG");
      expect(r.text).toBe("");
      expect(r.anzahl).toBe(0);
    }

    const zuLang = textSchwaerzen("a".repeat(SCHWAERZUNG_TEXT_GRENZEN.maxZeichen + 1));
    expect(zuLang).toMatchObject({ ok: false, grund: "SCHWAERZUNG_TEXT_ZU_LANG", text: "", anzahl: 0 });

    const kurzLimit = textSchwaerzen("DE89370400440532013000", { maxZeichen: 10 });
    expect(kurzLimit).toMatchObject({ ok: false, grund: "SCHWAERZUNG_TEXT_ZU_LANG", text: "", anzahl: 0 });

    const mitGetter = { get dobAlleDaten() { return true; } };
    const mitProto = Object.create({ dobAlleDaten: true });
    const mitSymbol = { [Symbol("s")]: 1 };
    for (const opt of [null, [], { unbekannt: true }, { dobAlleDaten: "ja" }, { dobMaxJahr: 1800 }, { maxZeichen: 0 }, mitGetter, mitProto, mitSymbol]) {
      const r = textSchwaerzen("DE89 3704 0044 0532 0130 00", opt);
      expect(r.ok).toBe(false);
      expect(r.grund).toBe("SCHWAERZUNG_OPTIONEN_UNGUELTIG");
      expect(r.text).toBe("");
    }
  });

  it("lässt Geometrie-Validator unverändert und hält das Modul rein", () => {
    expect(SCHWAERZUNG_GRENZEN.maxBoxen).toBe(100);
    expect(schwaerzungsBoxenPruefen([{ x: 0.1, y: 0.1, breite: 0.2, hoehe: 0.2 }]).ok).toBe(true);
    const quelle = readFileSync(path.join(WURZEL, "server/lib/intelligence/upload/schwaerzung.mjs"), "utf8");
    const ohneKommentare = quelle.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/([^:\\])\/\/.*$/gm, "$1");
    expect(ohneKommentare).not.toMatch(/\bimport\b|\brequire\s*\(|\bfetch\s*\(|node:|process\.|\bwindow\b|\bdocument\b|HTMLCanvasElement|getContext|\beval\s*\(|new\s+Function|\.constructor\b/);
    expect(quelle).not.toMatch(/anthropic|openai|bedrock|azure|vertex|clamav|x-api-key|Bearer\s/i);
  });

  it("verarbeitet lange Ziffern- und Buchstabenläufe schnell ohne katastrophales Backtracking", () => {
    const start = Date.now(); // zeit-ok: reine Laufzeitmessung gegen katastrophales Backtracking
    const eingabe = [
      "a".repeat(5000) + "@" + "b-".repeat(200) + "x",
      "1".repeat(5000),
      "DE89 " + "1234 ".repeat(400),
      "0".repeat(5000),
      "PN-".repeat(500),
    ].join("\n");
    const r = textSchwaerzen(eingabe);
    expect(r.ok).toBe(true);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
