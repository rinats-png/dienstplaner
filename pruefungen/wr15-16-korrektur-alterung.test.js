/* ==========================================================================
   W-R15 / W-R16 — Korrekturbeleg-USt-Ableitung, Überkorrekturschutz,
   Fälligkeitsalterung (BigInt), Ganzzahl-Cent-Parsing & dynamisches Exportjahr.

   Reine Tests mit festen ISO-Daten / Fake-Timers, 0 Netz, 0 Kundendaten.
   ========================================================================== */

import { describe, it, expect, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  AUTO_MAHNUNG_LIVE_FREIGEGEBEN,
  zustandErstellen,
  stornoErstellen,
  teilkorrekturErstellen,
  gutschriftErstellen,
  zahlungVerbuchen,
  offenePostenBerechnen,
  tageAddieren,
} from "../server/lib/abrechnung/korrektur-mahnwesen.mjs";
import {
  OffenePostenExportPanel,
  euroZuCent,
  bruttoZuNettoCent,
  postenAusApiNormalisieren,
} from "../src/komponenten/abrechnung/offene-posten-export-panel.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function basisRechnungZustand(rechnungen) {
  return zustandErstellen({ rechnungen });
}

describe("W-R15: Gutschrift / Teilkorrektur USt-Ableitung & Überkorrekturschutz", () => {
  it("hält AUTO_MAHNUNG_LIVE_FREIGEGEBEN geschlossen", () => {
    expect(AUTO_MAHNUNG_LIVE_FREIGEGEBEN).toBe(false);
  });

  it("berechnet Netto & USt exakt bei 19 % ohne explizites betragNettoCent (inkl. Rundungsrest)", () => {
    let z = basisRechnungZustand([
      {
        id: "r-19",
        mandantId: "m-1",
        rechnungsNummer: "RE-19-001",
        ausgestelltAm: "2027-01-01",
        nettoCent: 10000,
        bruttoCent: 11900,
      },
      {
        id: "r-19-drittel",
        mandantId: "m-1",
        rechnungsNummer: "RE-19-002",
        ausgestelltAm: "2027-01-01",
        nettoCent: 10000,
        bruttoCent: 11900,
      },
    ]);

    const gs1 = gutschriftErstellen(z, {
      ereignisId: "wr15-19-1",
      rechnungId: "r-19",
      korrekturNummer: "GS-19-1",
      betragBruttoCent: 5950,
      datum: "2027-01-10",
      grund: "Anteilige Gutschrift 19 Prozent ohne explizites Netto.",
      urheber: "betreiber:ops",
    });
    expect(gs1.ok).toBe(true);
    expect(gs1.beleg).toMatchObject({
      betragBruttoCent: -5950,
      betragNettoCent: -5000,
      betragUstCent: -950,
      ustSatzProzent: 19,
    });
    expect(gs1.beleg.betragNettoCent + gs1.beleg.betragUstCent).toBe(gs1.beleg.betragBruttoCent);
    z = gs1.zustand;

    // Rundungsfall 1,00 EUR brutto @ 19 % -> 84 Cent netto, 16 Cent USt
    const tk = teilkorrekturErstellen(z, {
      ereignisId: "wr15-19-2",
      rechnungId: "r-19",
      korrekturNummer: "TK-19-2",
      betragBruttoCent: 100,
      datum: "2027-01-11",
      grund: "Rundungsprüfung für 1,00 EUR brutto bei 19 Prozent.",
      urheber: "betreiber:ops",
    });
    expect(tk.ok).toBe(true);
    expect(tk.beleg).toMatchObject({
      betragBruttoCent: -100,
      betragNettoCent: -84,
      betragUstCent: -16,
      ustSatzProzent: 19,
    });
    expect(tk.beleg.betragNettoCent + tk.beleg.betragUstCent).toBe(tk.beleg.betragBruttoCent);

    // 3 Teilgutschriften 3967 + 3967 + 3966 = 11900 ohne Rest-Überkorrektur
    let zd = z;
    for (const [nr, betrag] of [[1, 3967], [2, 3967], [3, 3966]]) {
      const res = gutschriftErstellen(zd, {
        ereignisId: `wr15-dr-${nr}`,
        rechnungId: "r-19-drittel",
        korrekturNummer: `GS-DR-${nr}`,
        betragBruttoCent: betrag,
        datum: "2027-01-12",
        grund: "Drittel-Gutschrift zur Rundungsrestprüfung.",
        urheber: "betreiber:ops",
      });
      expect(res.ok).toBe(true);
      expect(res.beleg.betragNettoCent + res.beleg.betragUstCent).toBe(res.beleg.betragBruttoCent);
      zd = res.zustand;
      if (nr === 3) {
        expect(res.saldo.verbleibendKorrigierbarBruttoCent).toBe(0);
        expect(res.saldo.verbleibendKorrigierbarNettoCent).toBe(0);
        expect(res.saldo.offenerSaldoCent).toBe(0);
      }
    }
  });

  it("berechnet Netto & USt exakt bei 7 % und 0 % (inkl. explizitem Steuersatz, ohne -0)", () => {
    const z = basisRechnungZustand([
      {
        id: "r-7",
        mandantId: "m-1",
        rechnungsNummer: "RE-7-001",
        ausgestelltAm: "2027-01-01",
        nettoCent: 10000,
        bruttoCent: 10700,
      },
      {
        id: "r-0",
        mandantId: "m-1",
        rechnungsNummer: "RE-0-001",
        ausgestelltAm: "2027-01-01",
        nettoCent: 10000,
        bruttoCent: 10000,
      },
    ]);

    const gs7 = gutschriftErstellen(z, {
      ereignisId: "wr15-7-1",
      rechnungId: "r-7",
      korrekturNummer: "GS-7-1",
      betragBruttoCent: 5350,
      datum: "2027-01-10",
      grund: "Teilgutschrift 7 Prozent aus Rechnungsverhältnis.",
      urheber: "betreiber:ops",
    });
    expect(gs7.ok).toBe(true);
    expect(gs7.beleg).toMatchObject({
      betragBruttoCent: -5350,
      betragNettoCent: -5000,
      betragUstCent: -350,
      ustSatzProzent: 7,
    });
    expect(gs7.beleg.betragNettoCent + gs7.beleg.betragUstCent).toBe(gs7.beleg.betragBruttoCent);

    const tk7 = teilkorrekturErstellen(gs7.zustand, {
      ereignisId: "wr15-7-2",
      rechnungId: "r-7",
      korrekturNummer: "TK-7-2",
      betragBruttoCent: 1000,
      ustSatzProzent: 7,
      datum: "2027-01-11",
      grund: "Teilkorrektur 10,00 EUR brutto mit expliziten 7 Prozent.",
      urheber: "betreiber:ops",
    });
    expect(tk7.ok).toBe(true);
    expect(tk7.beleg).toMatchObject({
      betragBruttoCent: -1000,
      betragNettoCent: -935,
      betragUstCent: -65,
      ustSatzProzent: 7,
    });
    expect(tk7.beleg.betragNettoCent + tk7.beleg.betragUstCent).toBe(tk7.beleg.betragBruttoCent);

    const gs0 = gutschriftErstellen(tk7.zustand, {
      ereignisId: "wr15-0-1",
      rechnungId: "r-0",
      korrekturNummer: "GS-0-1",
      betragBruttoCent: 5000,
      datum: "2027-01-12",
      grund: "Steuerfreie Gutschrift mit 0 Prozent Umsatzsteuer.",
      urheber: "betreiber:ops",
    });
    expect(gs0.ok).toBe(true);
    expect(gs0.beleg).toMatchObject({
      betragBruttoCent: -5000,
      betragNettoCent: -5000,
      ustSatzProzent: 0,
    });
    expect(Object.is(gs0.beleg.betragUstCent, 0)).toBe(true);
    expect(gs0.beleg.betragNettoCent + gs0.beleg.betragUstCent).toBe(gs0.beleg.betragBruttoCent);

    // Vollstorno trägt ebenfalls betragUstCent & ustSatzProzent
    const st = stornoErstellen(z, {
      ereignisId: "wr15-st-7",
      rechnungId: "r-7",
      korrekturNummer: "ST-7-1",
      datum: "2027-01-12",
      grund: "Vollstorno mit exakter Umsatzsteuerausweisung.",
      urheber: "betreiber:ops",
    });
    expect(st.ok).toBe(true);
    expect(st.beleg).toMatchObject({
      betragBruttoCent: -10700,
      betragNettoCent: -10000,
      betragUstCent: -700,
      ustSatzProzent: 7,
    });
  });

  it("sperrt Brutto-, Netto- und Steuersatz-Überkorrekturen sowie ungültige Eingaben fail-closed", () => {
    let z = basisRechnungZustand([
      {
        id: "r-check",
        mandantId: "m-1",
        rechnungsNummer: "RE-CHK-1",
        ausgestelltAm: "2027-01-01",
        nettoCent: 10000,
        bruttoCent: 11900,
      },
    ]);

    // Brutto > maxBrutto
    expect(gutschriftErstellen(z, {
      ereignisId: "bad-br",
      rechnungId: "r-check",
      korrekturNummer: "GS-BAD-1",
      betragBruttoCent: 11901,
      datum: "2027-01-10",
      grund: "Brutto übersteigt offenen Rechnungsbetrag.",
      urheber: "ops",
    })).toMatchObject({ ok: false, code: "UEBERKORREKTUR_GESPERRT" });

    // Falscher expliziter Steuersatz 0 % auf 19 %-Rechnung bei vollem Bruttobetrag -> Netto 11900 > maxNetto 10000
    expect(gutschriftErstellen(z, {
      ereignisId: "bad-rate-over",
      rechnungId: "r-check",
      korrekturNummer: "GS-BAD-2",
      betragBruttoCent: 11900,
      ustSatzProzent: 0,
      datum: "2027-01-10",
      grund: "Falscher Steuersatz führt zu Netto-Überkorrektur.",
      urheber: "ops",
    })).toMatchObject({ ok: false, code: "UEBERKORREKTUR_GESPERRT" });

    // Nach Teilgutschrift 5950/5000 muss Netto 5001 blockiert werden
    z = gutschriftErstellen(z, {
      ereignisId: "ok-half",
      rechnungId: "r-check",
      korrekturNummer: "GS-OK-1",
      betragBruttoCent: 5950,
      datum: "2027-01-10",
      grund: "Erste zulässige Hälfte der Rechnung.",
      urheber: "ops",
    }).zustand;
    expect(gutschriftErstellen(z, {
      ereignisId: "bad-net",
      rechnungId: "r-check",
      korrekturNummer: "GS-BAD-3",
      betragBruttoCent: 5950,
      betragNettoCent: 5001,
      datum: "2027-01-11",
      grund: "Explizites Netto überschreitet Rest-Netto.",
      urheber: "ops",
    })).toMatchObject({ ok: false, code: "UEBERKORREKTUR_GESPERRT" });

    // Ungültige USt-Sätze und Netto > Brutto fail-closed
    for (const badSatz of [-1, 101, "19", Number.NaN]) {
      expect(teilkorrekturErstellen(z, {
        ereignisId: `bad-ust-${String(badSatz)}`,
        rechnungId: "r-check",
        korrekturNummer: "TK-BAD-UST",
        betragBruttoCent: 1000,
        ustSatzProzent: badSatz,
        datum: "2027-01-11",
        grund: "Ungültiger Steuersatz muss abgewiesen werden.",
        urheber: "ops",
      })).toMatchObject({ ok: false, code: "UST_SATZ_UNGUELTIG" });
    }
    expect(teilkorrekturErstellen(z, {
      ereignisId: "bad-nb",
      rechnungId: "r-check",
      korrekturNummer: "TK-BAD-NB",
      betragBruttoCent: 1000,
      betragNettoCent: 1001,
      datum: "2027-01-11",
      grund: "Netto größer Brutto muss abgewiesen werden.",
      urheber: "ops",
    })).toMatchObject({ ok: false, code: "BETRAG_UNGUELTIG" });

    // USt-Überkorrektur blockieren (z. B. brutto 5000 / netto 0 -> ust 5000 > maxUst 950)
    expect(gutschriftErstellen(z, {
      ereignisId: "bad-ust-over",
      rechnungId: "r-check",
      korrekturNummer: "GS-BAD-UST-OVER",
      betragBruttoCent: 5000,
      betragNettoCent: 0,
      datum: "2027-01-11",
      grund: "USt-Überkorrektur mit Netto 0 muss gesperrt werden.",
      urheber: "ops",
    })).toMatchObject({ ok: false, code: "UEBERKORREKTUR_GESPERRT" });

    // Auch auf frischer 10000/11900 Rechnung darf brutto 5000 / netto 0 (USt 5000 > 1900) nicht durchkommen
    const zFrisch = basisRechnungZustand([
      {
        id: "r-ust-frisch",
        mandantId: "m-1",
        rechnungsNummer: "RE-UST-FRISCH",
        ausgestelltAm: "2027-01-01",
        nettoCent: 10000,
        bruttoCent: 11900,
      },
      {
        id: "r-ust-null",
        mandantId: "m-1",
        rechnungsNummer: "RE-UST-NULL",
        ausgestelltAm: "2027-01-01",
        nettoCent: 10000,
        bruttoCent: 10000,
      },
    ]);
    expect(gutschriftErstellen(zFrisch, {
      ereignisId: "bad-ust-frisch",
      rechnungId: "r-ust-frisch",
      korrekturNummer: "GS-BAD-UST-F",
      betragBruttoCent: 5000,
      betragNettoCent: 0,
      datum: "2027-01-11",
      grund: "USt-Überkorrektur würde späteres Storno invertieren.",
      urheber: "ops",
    })).toMatchObject({ ok: false, code: "UEBERKORREKTUR_GESPERRT" });
    expect(gutschriftErstellen(zFrisch, {
      ereignisId: "bad-ust-satz-hoch",
      rechnungId: "r-ust-null",
      korrekturNummer: "GS-BAD-UST-H",
      betragBruttoCent: 5000,
      ustSatzProzent: 19,
      datum: "2027-01-11",
      grund: "Steuersatz 19 Prozent auf 0-Prozent-Rechnung überkorrigiert USt.",
      urheber: "ops",
    })).toMatchObject({ ok: false, code: "UEBERKORREKTUR_GESPERRT" });
  });
});

describe("W-R16: Fälligkeitsalterung (BigInt), Cent-Parsing & Panel-SSR", () => {
  it("ordnet 0/14/15/30/31/60/61/90 Überfälligkeitstage exakt in 0-14 / 15-30 / 31-60 / 60+", () => {
    const stichtag = "2027-06-30";
    const faelle = [
      { tage: 0, brutto: 1000 },
      { tage: 14, brutto: 2000 },
      { tage: 15, brutto: 3000 },
      { tage: 30, brutto: 4000 },
      { tage: 31, brutto: 5000 },
      { tage: 60, brutto: 6000 },
      { tage: 61, brutto: 7000 },
      { tage: 90, brutto: 8000 },
    ];
    let z = basisRechnungZustand([
      ...faelle.map((f) => ({
        id: `re-t-${f.tage}`,
        mandantId: "m-age",
        rechnungsNummer: `RE-AGE-${f.tage}`,
        ausgestelltAm: tageAddieren(stichtag, -(f.tage + 14)),
        faelligAm: tageAddieren(stichtag, -f.tage),
        nettoCent: f.brutto,
        bruttoCent: f.brutto,
      })),
      {
        id: "re-bezahlt",
        mandantId: "m-age",
        rechnungsNummer: "RE-AGE-PAID",
        ausgestelltAm: tageAddieren(stichtag, -100),
        faelligAm: tageAddieren(stichtag, -80),
        nettoCent: 9900,
        bruttoCent: 9900,
      },
      {
        id: "re-entwurf",
        mandantId: "m-age",
        rechnungsNummer: "ENT-AGE-1",
        ausgestelltAm: tageAddieren(stichtag, -100),
        faelligAm: tageAddieren(stichtag, -80),
        nettoCent: 50000,
        bruttoCent: 50000,
        istEntwurf: true,
      },
    ]);
    z = zahlungVerbuchen(z, {
      ereignisId: "pay-age-1",
      rechnungId: "re-bezahlt",
      betragCent: 9900,
      datum: tageAddieren(stichtag, -1),
      referenz: "BANK-AGE",
      urheber: "ops",
    }).zustand;

    const op = offenePostenBerechnen(z, { stichtag });
    expect(op.alterung).toEqual([
      { id: "0-14", label: "0–14 Tage", anzahl: 2, betragCent: 3000, betragEuro: 30 },
      { id: "15-30", label: "15–30 Tage", anzahl: 2, betragCent: 7000, betragEuro: 70 },
      { id: "31-60", label: "31–60 Tage", anzahl: 2, betragCent: 11000, betragEuro: 110 },
      { id: "60+", label: "> 60 Tage", anzahl: 2, betragCent: 15000, betragEuro: 150 },
    ]);
    expect(op.alterung.reduce((s, b) => s + b.anzahl, 0)).toBe(op.posten.length);
    expect(op.alterung.reduce((s, b) => s + b.betragCent, 0)).toBe(op.summeOffenCent);
    expect(op.summeOffenCent).toBe(36000);
    expect(op.summeUeberfaelligCent).toBe(35000);

    // Normalizer übernimmt echte Alterungsdaten ohne Null-Überschreibung
    const norm = postenAusApiNormalisieren(op);
    expect(norm.stichtag).toBe(stichtag);
    expect(norm.alterung).toEqual(op.alterung);

    // Fallback auf genullte Standard-Buckets nur wenn API keine Alterung liefert
    const ohneAlterung = postenAusApiNormalisieren({ posten: op.posten });
    expect(ohneAlterung.alterung.every((b) => b.anzahl === 0 && b.betragEuro === 0)).toBe(true);

    // SSR zeigt reale Summen und Stichtag-Jahr
    const html = renderToStaticMarkup(h(OffenePostenExportPanel, { demo: true, initialDaten: op }));
    expect(html).toContain("30,00");
    expect(html).toContain("70,00");
    expect(html).toContain("110,00");
    expect(html).toContain("150,00");
    expect(html).toContain("2 Posten");
    expect(html).toContain('value="2027"');
    // Standardart "storno" zeigt keinen Teilbetrags-/USt-Eingabeblock
    expect(html).not.toContain("Korrekturbetrag (EUR)");
    expect(html).not.toContain("Aus Originalrechnung");
  });

  it("parst Euro-Beträge exakt als Ganzzahl-Cent und nutzt dynamisches aktuelles Jahr ohne stichtag", () => {
    expect(euroZuCent("19,99")).toBe(1999);
    expect(euroZuCent("1.234,56")).toBe(123456);
    expect(euroZuCent("1,234.56")).toBe(123456);
    expect(euroZuCent("1234.56")).toBe(123456);
    expect(euroZuCent("50")).toBe(5000);
    expect(euroZuCent("50,5")).toBe(5050);
    expect(euroZuCent("0,01")).toBe(1);
    expect(euroZuCent(1.01)).toBe(101);
    for (const bad of ["", "0", "0,00", "-10,00", "1.005", "1,234", "abc"]) {
      expect(euroZuCent(bad), bad).toBeNull();
    }

    expect(bruttoZuNettoCent(5950, 19)).toBe(5000);
    expect(bruttoZuNettoCent(100, 19)).toBe(84);
    expect(bruttoZuNettoCent(5350, 7)).toBe(5000);
    expect(bruttoZuNettoCent(1000, 7)).toBe(935);
    expect(bruttoZuNettoCent(5000, 0)).toBe(5000);

    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2028-03-15T12:00:00Z"));
      const html = renderToStaticMarkup(h(OffenePostenExportPanel, { demo: true }));
      expect(html).toContain('value="2028"');
      expect(html).not.toContain('value="2026"');
    } finally {
      vi.useRealTimers();
    }

    const panelSrc = readFileSync(
      path.join(WURZEL, "src/komponenten/abrechnung/offene-posten-export-panel.jsx"),
      "utf8",
    );
    expect(panelSrc).not.toMatch(/[✓✕]/);
    expect(panelSrc).not.toMatch(/betragBruttoCent\s*:\s*Math\.round\(/);
    expect(panelSrc).not.toMatch(/Math\.round\(\s*betragNum\s*\*\s*100\s*\)/);
    expect(panelSrc).not.toContain("betragNettoCent = bruttoZuNettoCent");
    expect(panelSrc).not.toContain("betragNettoCent !== undefined");
  });
});
