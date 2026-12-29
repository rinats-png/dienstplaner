/* ==========================================================================
   W-KIM-05 — 8-Ebenen-Budgetüberwachung, 11 Anomalie-/Risikoalarme,
   Kapazitätsanalyse/-simulation & Buchungsdeckungsschutz
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { MIKRO_JE_EURO, WARNSTUFEN_2027 } from "../server/lib/intelligence/credits-vorgaben.mjs";
import { GEMINI_TARIF_DECKEL_BE02 } from "../server/lib/intelligence/transport/gemini-konstanten.mjs";
import { meldungsText } from "../server/lib/alarm-kanaele.mjs";
import {
  BUDGET_EBENEN_DEFINITION,
  WARNUNG_CODES,
  SIMULATIONS_SCHRITTE,
  STANDARD_TARIF_MIX_PROFILE,
  achtEbenenBewerten,
  betreiberWarnungenBerechnen,
  kapazitaetsAnalyse,
  kapazitaetsSimulation,
  buchungsDeckungPruefen,
  alarmNachrichtenErzeugen,
} from "../server/lib/intelligence/monitoring/budget-ueberwachung.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MODUL_PFAD = path.join(WURZEL, "server/lib/intelligence/monitoring/budget-ueberwachung.mjs");
const EUR = (n) => Math.round(n * MIKRO_JE_EURO);

const gesundeBasisWarnungsEingabe = () => ({
  jetztMs: "2026-04-15T10:00:00.000Z",
  kostenTrend: { aktuellMikroEuro: EUR(2), basisMittelMikroEuro: EUR(1.5), basisTage: 7 },
  aufrufeTrend: { aktuell: 50, basisMittel: 40, basisTage: 7 },
  wiederholungen: { gesamtAufrufe: 100, wiederholungen: 3, duplikate: 1, maxProSchluessel: 2 },
  fehler: { gesamtAufrufe: 100, fehlerAufrufe: 2 },
  modellwahl: {
    gesamtKostenMikroEuro: EUR(5),
    stufe2Und3KostenMikroEuro: EUR(1),
    aufrufe: 100,
    erwartetKostenJeAufrufMikroEuro: 50_000,
  },
  prognose: {
    verbrauchtMikroEuro: EUR(10),
    limitMikroEuro: EUR(30),
    jetztMs: "2026-04-15T10:00:00.000Z",
  },
  deckungsbeitrag: {
    kunden: [
      { mandantId: "m-1", erloesMikroEuro: EUR(19), kostenMikroEuro: EUR(5) },
      { mandantId: "m-2", erloesMikroEuro: EUR(39), kostenMikroEuro: EUR(12) },
    ],
  },
  googleAbgleich: { centricMikroEuro: EUR(10), googleBestaetigtMikroEuro: EUR(10.2) },
  projektDeckung: {
    summeGebuchteKundenBudgetsMikroEuro: EUR(63),
    globalesMonatsbudgetMikroEuro: EUR(100),
    googleProjektobergrenzeMikroEuro: EUR(100),
  },
  abrechnungsdaten: { vorhanden: true, standIso: "2026-04-15T06:00:00.000Z" },
  guthabenDeckung: {
    verfuegbarMikroEuro: EUR(150),
    bestaetigt: true,
    maxRestRisikoMikroEuro: EUR(50),
    entwicklungsReserveMikroEuro: EUR(20),
    entwicklungsReserveVerbrauchtMikroEuro: 0,
  },
});

const volleAchtEbenenEingabe = () => ({
  kundencredits: { verbraucht: 500, limit: 1000 },
  kundenApiBudget: { verbrauchtMikroEuro: EUR(4), limitMikroEuro: EUR(8) },
  globalesTagesbudget: { verbrauchtMikroEuro: EUR(5), limitMikroEuro: EUR(20) },
  globalesMonatsbudget: { verbrauchtMikroEuro: EUR(40), limitMikroEuro: EUR(100) },
  rollierendes10MinBudget: { verbrauchtMikroEuro: EUR(0.5), limitMikroEuro: EUR(2.5) },
  googleProjektobergrenze: { verbrauchtMikroEuro: EUR(35), limitMikroEuro: EUR(100), quelle: "google_billing" },
  verfuegbaresGuthaben: { verfuegbarMikroEuro: EUR(120), benoetigtMikroEuro: EUR(60), bestaetigt: true },
  entwicklungsreserve: { verbrauchtMikroEuro: 0, limitMikroEuro: EUR(20), getrenntVonKundenpool: true },
  standIso: "2026-04-15T10:00:00.000Z",
});

describe("Strang-C-Modulgrenzen & Sicherheitsinvarianten", () => {
  it("keine verbotenen Importe, kein Netz, kein process.env, keine node:-Abhängigkeiten", () => {
    const quelltext = readFileSync(MODUL_PFAD, "utf8");
    const ohneKommentare = quelltext.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(ohneKommentare).not.toMatch(/gateway\/|anbieter-live|http-transport|gemini-laufzeit/);
    expect(ohneKommentare).not.toMatch(/process\.env|import\.meta\.env|node:|fetch\s*\(|https?:\/\//);
    expect(BUDGET_EBENEN_DEFINITION).toHaveLength(8);
    expect(WARNUNG_CODES).toHaveLength(11);
    expect(WARNSTUFEN_2027).toEqual([75, 90, 100]);
  });

  it("verwendet explizit WARNSTUFEN_2027 und GEMINI_TARIF_DECKEL_BE02", () => {
    const quelltext = readFileSync(MODUL_PFAD, "utf8");
    expect(quelltext).toMatch(/from\s+"\.\.\/credits-vorgaben\.mjs"/);
    expect(quelltext).toMatch(/WARNSTUFEN_2027/);
    expect(quelltext).toMatch(/from\s+"\.\.\/transport\/gemini-konstanten\.mjs"/);
    expect(quelltext).toMatch(/GEMINI_TARIF_DECKEL_BE02/);
  });
});

describe("achtEbenenBewerten (8 Ebenen, 75/90/100 %, ehrlich null)", () => {
  it("bewertet alle 8 getrennten Ebenen im gesunden Zustand als ok", () => {
    const r = achtEbenenBewerten(volleAchtEbenenEingabe());
    expect(r.ebenen).toHaveLength(8);
    expect(r.ebenen.map((e) => e.ebene)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(r.gesamtStatus).toBe("ok");
    expect(r.hoechsteWarnstufe).toBeNull();
    expect(r.fehlendeEbenen).toEqual([]);
    expect(r.finanzdeckelUnveraendert).toBe(true);
    expect(r.uebersteuerungIgnoriert).toBe(false);
    expect(r.ebenen[4].fensterMs).toBe(600_000);
    expect(r.ebenen[7].angetastet).toBe(false);
    expect(r.ebenen[7].getrenntVonKundenpool).toBe(true);
  });

  it("setzt exakte BigInt-Grenzen bei 74,99 %, 75 %, 89,99 %, 90 %, 99,99 %, 100 % und >100 %", () => {
    const basis = volleAchtEbenenEingabe();
    const limit = EUR(10);

    const pruefe = (verbraucht, erwStufe, erwStatus, erwErreicht) => {
      const r = achtEbenenBewerten({ ...basis, kundenApiBudget: { verbrauchtMikroEuro: verbraucht, limitMikroEuro: limit } });
      const e2 = r.ebenen[1];
      expect(e2.warnstufe).toBe(erwStufe);
      expect(e2.status).toBe(erwStatus);
      expect(e2.erreichteStufen).toEqual(erwErreicht);
      return e2;
    };

    const u75 = pruefe(7_500_000 - 1, null, "ok", []);
    expect(u75.auslastungProzent).toBe(74.99);

    const a75 = pruefe(7_500_000, 75, "hinweis", [75]);
    expect(a75.auslastungProzent).toBe(75);

    const u90 = pruefe(9_000_000 - 1, 75, "hinweis", [75]);
    expect(u90.auslastungProzent).toBe(89.99);

    const a90 = pruefe(9_000_000, 90, "warnung", [75, 90]);
    expect(a90.auslastungProzent).toBe(90);

    const u100 = pruefe(10_000_000 - 1, 90, "warnung", [75, 90]);
    expect(u100.auslastungProzent).toBe(99.99);

    const a100 = pruefe(10_000_000, 100, "kritisch", [75, 90, 100]);
    expect(a100.auslastungProzent).toBe(100);
    expect(a100.rest).toBe(0);
    expect(a100.ueberschreitung).toBe(0);

    const ueber = pruefe(11_500_000, 100, "kritisch", [75, 90, 100]);
    expect(ueber.auslastungProzent).toBe(115);
    expect(ueber.rest).toBe(0);
    expect(ueber.ueberschreitung).toBe(1_500_000);
  });

  it("gibt bei fehlenden Google-/Guthaben-Quellen ehrlich null statt 0 zurück", () => {
    const r = achtEbenenBewerten({
      kundencredits: { verbraucht: 100, limit: 1000 },
      googleProjektobergrenze: null,
      verfuegbaresGuthaben: undefined,
      entwicklungsreserve: { verbrauchtMikroEuro: 0, limitMikroEuro: null },
    });
    expect(r.gesamtStatus).toBe("unvollstaendig");
    expect(r.fehlendeEbenen).toEqual([2, 3, 4, 5, 6, 7, 8]);
    for (const nr of [6, 7, 8]) {
      const eb = r.ebenen[nr - 1];
      expect(eb.verfuegbar).toBe(false);
      expect(eb.status).toBe("unbekannt");
      expect(eb.verbraucht).toBeNull();
      expect(eb.limit).toBeNull();
      expect(eb.rest).toBeNull();
      expect(eb.auslastungProzent).toBeNull();
      expect(eb.warnstufe).toBeNull();
    }
  });

  it("behandelt unbestätigtes Guthaben fail-closed als unbestaetigt (null)", () => {
    const r = achtEbenenBewerten({
      ...volleAchtEbenenEingabe(),
      verfuegbaresGuthaben: { verfuegbarMikroEuro: EUR(200), benoetigtMikroEuro: EUR(50), bestaetigt: false },
    });
    const e7 = r.ebenen[6];
    expect(e7.verfuegbar).toBe(false);
    expect(e7.status).toBe("unbestaetigt");
    expect(e7.auslastungProzent).toBeNull();
    expect(e7.warnstufe).toBeNull();
    expect(r.fehlendeEbenen).toEqual([7]);
  });

  it("weist Gleitkomma-Mikroeuro als ungültig zurück und setzt niemals 0 ein", () => {
    const r = achtEbenenBewerten({
      ...volleAchtEbenenEingabe(),
      globalesMonatsbudget: { verbrauchtMikroEuro: 10.5, limitMikroEuro: EUR(100) },
    });
    const e4 = r.ebenen[3];
    expect(e4.verfuegbar).toBe(false);
    expect(e4.verbraucht).toBeNull();
    expect(e4.status).toBe("unbekannt");
  });

  it("ignoriert BE-10B-Übersteuerungsflags strikt — Finanzdeckel bleiben unverändert", () => {
    const r = achtEbenenBewerten({
      ...volleAchtEbenenEingabe(),
      kundenApiBudget: { verbrauchtMikroEuro: EUR(8.5), limitMikroEuro: EUR(8) },
      planungswarnungUebersteuern: true,
      be10bOverride: true,
      deckelLockern: true,
    });
    expect(r.finanzdeckelUnveraendert).toBe(true);
    expect(r.uebersteuerungIgnoriert).toBe(true);
    expect(r.ebenen[1].warnstufe).toBe(100);
    expect(r.ebenen[1].status).toBe("kritisch");
    expect(r.gesamtStatus).toBe("kritisch");
  });

  it("meldet 0 € Guthaben oder 0 € Entwicklungsreserve fail-closed als kritisch", () => {
    const r = achtEbenenBewerten({
      ...volleAchtEbenenEingabe(),
      verfuegbaresGuthaben: { verfuegbarMikroEuro: 0, benoetigtMikroEuro: EUR(10), bestaetigt: true },
      entwicklungsreserve: { verbrauchtMikroEuro: EUR(5), limitMikroEuro: EUR(5), getrenntVonKundenpool: false },
    });
    expect(r.ebenen[6].status).toBe("kritisch");
    expect(r.ebenen[6].warnstufe).toBe(100);
    expect(r.ebenen[7].status).toBe("kritisch");
    expect(r.ebenen[7].angetastet).toBe(true);
    expect(r.ebenen[7].getrenntVonKundenpool).toBe(false);
  });
});

describe("betreiberWarnungenBerechnen (alle 11 Alarmtypen positiv & negativ)", () => {
  it("liefert im vollständig gesunden Zustand 0 Warnungen", () => {
    expect(betreiberWarnungenBerechnen(gesundeBasisWarnungsEingabe())).toEqual([]);
  });

  it("1. KOSTENANSTIEG_UNGEWOEHNLICH (warnung/kritisch/negativ)", () => {
    const b = gesundeBasisWarnungsEingabe();
    const wWarn = betreiberWarnungenBerechnen({
      ...b,
      kostenTrend: { aktuellMikroEuro: EUR(4), basisMittelMikroEuro: EUR(2), basisTage: 7, betroffeneMandanten: ["m-a"] },
    });
    const trefferWarn = wWarn.find((x) => x.code === "KOSTENANSTIEG_UNGEWOEHNLICH");
    expect(trefferWarn).toMatchObject({ stufe: "warnung", wert: 2, schwelle: 2, betroffeneMandanten: ["m-a"] });

    const wKrit = betreiberWarnungenBerechnen({
      ...b,
      kostenTrend: { aktuellMikroEuro: EUR(7), basisMittelMikroEuro: EUR(2), basisTage: 7 },
    });
    expect(wKrit.find((x) => x.code === "KOSTENANSTIEG_UNGEWOEHNLICH")?.stufe).toBe("kritisch");

    const wKurz = betreiberWarnungenBerechnen({
      ...b,
      kostenTrend: { aktuellMikroEuro: EUR(10), basisMittelMikroEuro: EUR(2), basisTage: 2 },
    });
    expect(wKurz.find((x) => x.code === "KOSTENANSTIEG_UNGEWOEHNLICH")).toBeUndefined();
  });

  it("2. AUFRUFE_SPRUNG (warnung/kritisch/negativ)", () => {
    const b = gesundeBasisWarnungsEingabe();
    expect(
      betreiberWarnungenBerechnen({ ...b, aufrufeTrend: { aktuell: 100, basisMittel: 40, basisTage: 5 } })
        .find((x) => x.code === "AUFRUFE_SPRUNG")?.stufe,
    ).toBe("warnung");
    expect(
      betreiberWarnungenBerechnen({ ...b, aufrufeTrend: { aktuell: 150, basisMittel: 40, basisTage: 5 } })
        .find((x) => x.code === "AUFRUFE_SPRUNG")?.stufe,
    ).toBe("kritisch");
    expect(
      betreiberWarnungenBerechnen({ ...b, aufrufeTrend: { aktuell: 10, basisMittel: 2, basisTage: 5 } })
        .find((x) => x.code === "AUFRUFE_SPRUNG"),
    ).toBeUndefined();
  });

  it("3. WIEDERHOLUNGSSCHLEIFE (Quote & Duplikate je Schlüssel)", () => {
    const b = gesundeBasisWarnungsEingabe();
    expect(
      betreiberWarnungenBerechnen({ ...b, wiederholungen: { gesamtAufrufe: 100, wiederholungen: 18, duplikate: 0 } })
        .find((x) => x.code === "WIEDERHOLUNGSSCHLEIFE")?.stufe,
    ).toBe("warnung");
    expect(
      betreiberWarnungenBerechnen({ ...b, wiederholungen: { gesamtAufrufe: 100, wiederholungen: 20, duplikate: 15 } })
        .find((x) => x.code === "WIEDERHOLUNGSSCHLEIFE")?.stufe,
    ).toBe("kritisch");
    expect(
      betreiberWarnungenBerechnen({ ...b, wiederholungen: { gesamtAufrufe: 20, wiederholungen: 0, maxProSchluessel: 10 } })
        .find((x) => x.code === "WIEDERHOLUNGSSCHLEIFE")?.stufe,
    ).toBe("kritisch");
  });

  it("4. FEHLERQUOTE_HOCH (warnung/kritisch/Mindestanzahl)", () => {
    const b = gesundeBasisWarnungsEingabe();
    expect(
      betreiberWarnungenBerechnen({ ...b, fehler: { gesamtAufrufe: 100, fehlerAufrufe: 8 } })
        .find((x) => x.code === "FEHLERQUOTE_HOCH")?.stufe,
    ).toBe("warnung");
    expect(
      betreiberWarnungenBerechnen({ ...b, fehler: { gesamtAufrufe: 100, fehlerAufrufe: 15 } })
        .find((x) => x.code === "FEHLERQUOTE_HOCH")?.stufe,
    ).toBe("kritisch");
    expect(
      betreiberWarnungenBerechnen({ ...b, fehler: { gesamtAufrufe: 4, fehlerAufrufe: 4 } })
        .find((x) => x.code === "FEHLERQUOTE_HOCH"),
    ).toBeUndefined();
  });

  it("5. MODELLWAHL_UNWIRTSCHAFTLICH (Stufe-2/3-Anteil & Kosten je Aufruf)", () => {
    const b = gesundeBasisWarnungsEingabe();
    expect(
      betreiberWarnungenBerechnen({
        ...b,
        modellwahl: { gesamtKostenMikroEuro: EUR(10), stufe2Und3KostenMikroEuro: EUR(6.5) },
      }).find((x) => x.code === "MODELLWAHL_UNWIRTSCHAFTLICH")?.stufe,
    ).toBe("warnung");
    expect(
      betreiberWarnungenBerechnen({
        ...b,
        modellwahl: { gesamtKostenMikroEuro: EUR(10), stufe2Und3KostenMikroEuro: EUR(8.5) },
      }).find((x) => x.code === "MODELLWAHL_UNWIRTSCHAFTLICH")?.stufe,
    ).toBe("kritisch");
    expect(
      betreiberWarnungenBerechnen({
        ...b,
        modellwahl: {
          gesamtKostenMikroEuro: EUR(10),
          stufe2Und3KostenMikroEuro: EUR(1),
          aufrufe: 100,
          erwartetKostenJeAufrufMikroEuro: 30_000,
        },
      }).find((x) => x.code === "MODELLWAHL_UNWIRTSCHAFTLICH")?.stufe,
    ).toBe("kritisch");
  });

  it("6. ERSCHOEPFUNG_VOR_MONATSENDE (Berlin-Monatskalender inkl. Schaltjahr & Negativfall)", () => {
    const b = gesundeBasisWarnungsEingabe();
    // April hat 30 Tage; an Tag 10 erst 12 € von 30 € -> Rate 1,2 €/Tag -> Erschöpfung Tag 25 (> 7 Tage Restlaufzeit -> warnung)
    const warn = betreiberWarnungenBerechnen({
      ...b,
      prognose: { verbrauchtMikroEuro: EUR(12), limitMikroEuro: EUR(30), jetztMs: "2026-04-10T12:00:00.000Z" },
    }).find((x) => x.code === "ERSCHOEPFUNG_VOR_MONATSENDE");
    expect(warn).toMatchObject({ stufe: "warnung", wert: 25, schwelle: 30 });

    // Tag 10, 20 € von 30 € -> Rate 2 €/Tag -> Erschöpfung Tag 15 (nur 5 Tage Restlaufzeit <= 7 -> kritisch)
    const krit = betreiberWarnungenBerechnen({
      ...b,
      prognose: { verbrauchtMikroEuro: EUR(20), limitMikroEuro: EUR(30), jetztMs: "2026-04-10T12:00:00.000Z" },
    }).find((x) => x.code === "ERSCHOEPFUNG_VOR_MONATSENDE");
    expect(krit).toMatchObject({ stufe: "kritisch", wert: 15, schwelle: 30 });

    // Schaltjahr Februar (29 Tage): 2024-02-15, 16 € von 29 € -> Erschöpfung vor Tag 29
    const schalt = betreiberWarnungenBerechnen({
      ...b,
      prognose: { verbrauchtMikroEuro: EUR(16), limitMikroEuro: EUR(29), jetztMs: "2024-02-15T12:00:00.000Z" },
    }).find((x) => x.code === "ERSCHOEPFUNG_VOR_MONATSENDE");
    expect(schalt).toMatchObject({ schwelle: 29 });
    expect(schalt?.wert).toBeLessThan(29);

    // Exakt Berlin-Monatsgrenze: 2024-02-29T23:30:00Z ist in Europe/Berlin bereits 2024-03-01 (31 Tage)
    const neg = betreiberWarnungenBerechnen({
      ...b,
      prognose: { verbrauchtMikroEuro: EUR(1), limitMikroEuro: EUR(31), jetztMs: "2024-02-29T23:30:00.000Z" },
    }).find((x) => x.code === "ERSCHOEPFUNG_VOR_MONATSENDE");
    expect(neg).toBeUndefined();
  });

  it("7. DECKUNGSBEITRAG_NEGATIV (Einzelmandant warnung, Portfolio kritisch)", () => {
    const b = gesundeBasisWarnungsEingabe();
    const einzeln = betreiberWarnungenBerechnen({
      ...b,
      deckungsbeitrag: {
        kunden: [
          { mandantId: "m-gewinn", erloesMikroEuro: EUR(89), kostenMikroEuro: EUR(10) },
          { mandantId: "m-verlust", erloesMikroEuro: EUR(19), kostenMikroEuro: EUR(22) },
        ],
      },
    }).find((x) => x.code === "DECKUNGSBEITRAG_NEGATIV");
    expect(einzeln).toMatchObject({ stufe: "warnung", wert: EUR(-3), schwelle: 0, betroffeneMandanten: ["m-verlust"] });

    const portfolio = betreiberWarnungenBerechnen({
      ...b,
      deckungsbeitrag: {
        kunden: [
          { mandantId: "m-1", erloesMikroEuro: EUR(19), kostenMikroEuro: EUR(25) },
          { mandantId: "m-2", erloesMikroEuro: EUR(19), kostenMikroEuro: EUR(21) },
        ],
      },
    }).find((x) => x.code === "DECKUNGSBEITRAG_NEGATIV");
    expect(portfolio).toMatchObject({ stufe: "kritisch", wert: EUR(-8), schwelle: 0, betroffeneMandanten: ["m-1", "m-2"] });
  });

  it("8. GOOGLE_ABWEICHUNG_ERHEBLICH (warnung/kritisch/Bagatelle)", () => {
    const b = gesundeBasisWarnungsEingabe();
    expect(
      betreiberWarnungenBerechnen({ ...b, googleAbgleich: { centricMikroEuro: EUR(10), googleBestaetigtMikroEuro: EUR(10.8) } })
        .find((x) => x.code === "GOOGLE_ABWEICHUNG_ERHEBLICH"),
    ).toMatchObject({ stufe: "warnung", wert: EUR(0.8), schwelle: 5 });

    expect(
      betreiberWarnungenBerechnen({ ...b, googleAbgleich: { centricMikroEuro: EUR(10), googleBestaetigtMikroEuro: EUR(12) } })
        .find((x) => x.code === "GOOGLE_ABWEICHUNG_ERHEBLICH")?.stufe,
    ).toBe("kritisch");

    expect(
      betreiberWarnungenBerechnen({ ...b, googleAbgleich: { centricMikroEuro: EUR(0), googleBestaetigtMikroEuro: EUR(1) } })
        .find((x) => x.code === "GOOGLE_ABWEICHUNG_ERHEBLICH")?.stufe,
    ).toBe("kritisch");

    const wDe = betreiberWarnungenBerechnen({ ...b, googleAbgleich: { centricMikroEuro: EUR(1.1), googleBestaetigtMikroEuro: EUR(3.1) } })
      .find((x) => x.code === "GOOGLE_ABWEICHUNG_ERHEBLICH");
    expect(wDe?.beschreibung).toContain("2,00 €");
    expect(wDe?.beschreibung).toContain("181,81 %");
    expect(wDe?.beschreibung).not.toContain("Mikroeuro");
    expect(wDe?.beschreibung).not.toContain("181.81 %");

    // Bagatellgrenze unter 0,50 €
    expect(
      betreiberWarnungenBerechnen({ ...b, googleAbgleich: { centricMikroEuro: EUR(1), googleBestaetigtMikroEuro: EUR(1.2) } })
        .find((x) => x.code === "GOOGLE_ABWEICHUNG_ERHEBLICH"),
    ).toBeUndefined();
  });

  it("9. PROJEKTBUDGET_UNZUREICHEND (global oder Google-Obergrenze inkl. Fensterreserve)", () => {
    const b = gesundeBasisWarnungsEingabe();
    const treffer = betreiberWarnungenBerechnen({
      ...b,
      projektDeckung: {
        summeGebuchteKundenBudgetsMikroEuro: EUR(63),
        globalesMonatsbudgetMikroEuro: EUR(100),
        googleProjektobergrenzeMikroEuro: EUR(65),
        fensterReserveMikroEuro: EUR(5),
      },
    }).find((x) => x.code === "PROJEKTBUDGET_UNZUREICHEND");
    expect(treffer).toMatchObject({ stufe: "kritisch", wert: EUR(63), schwelle: EUR(60) });
  });

  it("10. ABRECHNUNGSDATEN_FEHLEN_ODER_ALT (fehlend, veraltet, stark veraltet, fail-closed)", () => {
    const b = gesundeBasisWarnungsEingabe();
    expect(
      betreiberWarnungenBerechnen({ ...b, abrechnungsdaten: null })
        .find((x) => x.code === "ABRECHNUNGSDATEN_FEHLEN_ODER_ALT"),
    ).toMatchObject({ stufe: "kritisch", wert: null, schwelle: 24 });

    expect(
      betreiberWarnungenBerechnen({ ...b, abrechnungsdaten: { vorhanden: true, alterStunden: 30 } })
        .find((x) => x.code === "ABRECHNUNGSDATEN_FEHLEN_ODER_ALT"),
    ).toMatchObject({ stufe: "warnung", wert: 30, schwelle: 24 });

    expect(
      betreiberWarnungenBerechnen({ ...b, abrechnungsdaten: { vorhanden: true, alterStunden: 80 } })
        .find((x) => x.code === "ABRECHNUNGSDATEN_FEHLEN_ODER_ALT")?.stufe,
    ).toBe("kritisch");

    // Komplette Auslassung löst fail-closed aus
    expect(
      betreiberWarnungenBerechnen({}).map((x) => x.code),
    ).toEqual(expect.arrayContaining(["ABRECHNUNGSDATEN_FEHLEN_ODER_ALT", "GUTHABENDECKUNG_UNZUREICHEND"]));
  });

  it("11. GUTHABENDECKUNG_UNZUREICHEND (unter Restrisiko, Eingriff in Reserve, Reserve angetastet)", () => {
    const b = gesundeBasisWarnungsEingabe();
    expect(
      betreiberWarnungenBerechnen({
        ...b,
        guthabenDeckung: { verfuegbarMikroEuro: EUR(40), bestaetigt: true, maxRestRisikoMikroEuro: EUR(50) },
      }).find((x) => x.code === "GUTHABENDECKUNG_UNZUREICHEND")?.stufe,
    ).toBe("kritisch");

    // Restrisiko 50 € greift bei 65 € Guthaben in 20 € Entwicklungsreserve ein (nur 45 € Kundenpool)
    expect(
      betreiberWarnungenBerechnen({
        ...b,
        guthabenDeckung: {
          verfuegbarMikroEuro: EUR(65),
          bestaetigt: true,
          maxRestRisikoMikroEuro: EUR(50),
          entwicklungsReserveMikroEuro: EUR(20),
          entwicklungsReserveVerbrauchtMikroEuro: 0,
        },
      }).find((x) => x.code === "GUTHABENDECKUNG_UNZUREICHEND"),
    ).toMatchObject({ stufe: "kritisch", wert: EUR(45), schwelle: EUR(50) });

    // Entwicklungsreserve leicht angetastet -> warnung
    expect(
      betreiberWarnungenBerechnen({
        ...b,
        guthabenDeckung: {
          verfuegbarMikroEuro: EUR(100),
          bestaetigt: true,
          maxRestRisikoMikroEuro: EUR(40),
          entwicklungsReserveMikroEuro: EUR(20),
          entwicklungsReserveVerbrauchtMikroEuro: EUR(3),
        },
      }).find((x) => x.code === "GUTHABENDECKUNG_UNZUREICHEND"),
    ).toMatchObject({ stufe: "warnung", wert: EUR(3), schwelle: EUR(20) });

    // Unbestätigtes Guthaben -> kritisch
    expect(
      betreiberWarnungenBerechnen({
        ...b,
        guthabenDeckung: { verfuegbarMikroEuro: EUR(500), bestaetigt: false, maxRestRisikoMikroEuro: EUR(10) },
      }).find((x) => x.code === "GUTHABENDECKUNG_UNZUREICHEND")?.stufe,
    ).toBe("kritisch");
  });

  it("emittiert alle 11 Codes gleichzeitig mit Pflichtstruktur und ohne E-Mail-PII in Mandantenliste", () => {
    const alle = betreiberWarnungenBerechnen({
      jetztMs: "2026-04-10T12:00:00.000Z",
      kostenTrend: { aktuellMikroEuro: EUR(10), basisMittelMikroEuro: EUR(2), basisTage: 7, betroffeneMandanten: ["m-1", "a@example.com"] },
      aufrufeTrend: { aktuell: 200, basisMittel: 40, basisTage: 7 },
      wiederholungen: { gesamtAufrufe: 100, wiederholungen: 40 },
      fehler: { gesamtAufrufe: 100, fehlerAufrufe: 20 },
      modellwahl: { gesamtKostenMikroEuro: EUR(10), stufe2Und3KostenMikroEuro: EUR(9) },
      prognose: { verbrauchtMikroEuro: EUR(25), limitMikroEuro: EUR(30), jetztMs: "2026-04-10T12:00:00.000Z" },
      deckungsbeitrag: { kunden: [{ mandantId: "m-1", erloesMikroEuro: EUR(19), kostenMikroEuro: EUR(25) }] },
      googleAbgleich: { centricMikroEuro: EUR(10), googleBestaetigtMikroEuro: EUR(15) },
      projektDeckung: { summeGebuchteKundenBudgetsMikroEuro: EUR(80), googleProjektobergrenzeMikroEuro: EUR(60) },
      abrechnungsdaten: { vorhanden: false },
      guthabenDeckung: { verfuegbarMikroEuro: EUR(20), bestaetigt: true, maxRestRisikoMikroEuro: EUR(50) },
    });
    expect(alle.map((w) => w.code).sort()).toEqual([...WARNUNG_CODES].sort());
    for (const w of alle) {
      expect(["hinweis", "warnung", "kritisch"]).toContain(w.stufe);
      expect(typeof w.titel).toBe("string");
      expect(typeof w.beschreibung).toBe("string");
      expect(typeof w.empfehlung).toBe("string");
      expect(Array.isArray(w.betroffeneMandanten)).toBe(true);
      expect(w.betroffeneMandanten).not.toContain("a@example.com");
      expect("wert" in w && "schwelle" in w).toBe(true);
    }
  });
});

describe("kapazitaetsAnalyse, kapazitaetsSimulation & buchungsDeckungPruefen", () => {
  const bestand = () => ({
    kunden: [
      { mandantId: "k1", tarifId: "intelligence", verbrauchtMikroEuro: EUR(2) }, // 8 €
      { mandantId: "k2", tarifId: "plus", verbrauchtMikroEuro: EUR(10) }, // 20 €
      { mandantId: "k3", tarifId: "max", zusatzpakete: 1, verbrauchtMikroEuro: EUR(18) }, // 35 + 4 = 39 €
    ],
    globalesMonatsbudgetMikroEuro: EUR(200),
    googleProjektobergrenzeMikroEuro: EUR(150),
    fensterBudgetMikroEuro: EUR(2.5),
    verfuegbaresGuthabenMikroEuro: EUR(160),
    guthabenBestaetigt: true,
    entwicklungsReserveMikroEuro: EUR(20),
    jetztMs: "2026-04-15T12:00:00.000Z", // Tag 15 von 30
  });

  it("rechnet Bestandsbudgets, Verbrauch, Restrisiko, Prognose, Deltas und noch buchbare Tarife exakt", () => {
    const a = kapazitaetsAnalyse(bestand());
    expect(a.datenVollstaendig).toBe(true);
    expect(a.anzahlKunden).toBe(3);
    expect(a.summeGebuchteBudgetsMikroEuro).toBe(EUR(67));
    expect(a.summeVerbrauchtMikroEuro).toBe(EUR(30));
    expect(a.summeRestBudgetsMikroEuro).toBe(EUR(37));
    expect(a.maxRestRisikoMikroEuro).toBe(EUR(37));
    expect(a.durchschnittsVerbrauchJeKundeMikroEuro).toBe(EUR(10));
    expect(a.realistischeMonatsendPrognoseMikroEuro).toBe(EUR(60));
    expect(a.googleProjektobergrenzeEffektivMikroEuro).toBe(EUR(147.5));
    expect(a.deltaZuGlobalemBudgetMikroEuro).toBe(EUR(133));
    expect(a.deltaZuGoogleObergrenzeMikroEuro).toBe(EUR(80.5));
    expect(a.guthabenNachReserveMikroEuro).toBe(EUR(140));
    // Engste Grenze: Guthaben nach Reserve (140 €) -> 140 - 67 = 73 € frei
    expect(a.begrenztDurch).toBe("guthaben_nach_reserve");
    expect(a.effektiverFreierSpielraumMikroEuro).toBe(EUR(73));
    expect(a.nochBuchbareTarife).toEqual({
      intelligence: Math.floor(73 / (GEMINI_TARIF_DECKEL_BE02.intelligence.budgetMikroEuro / MIKRO_JE_EURO)),
      plus: Math.floor(73 / (GEMINI_TARIF_DECKEL_BE02.plus.budgetMikroEuro / MIKRO_JE_EURO)),
      max: Math.floor(73 / (GEMINI_TARIF_DECKEL_BE02.max.budgetMikroEuro / MIKRO_JE_EURO)),
      zusatzpaket: Math.floor(73 / (GEMINI_TARIF_DECKEL_BE02.zusatzpaket.budgetErhoehungMikroEuro / MIKRO_JE_EURO)),
    });
  });

  it("simuliert +1 / +5 / +10 / +25 / +50 / +100 / +250 Kunden über alle Standardprofile und benutzerdefinierten Mix", () => {
    const sim = kapazitaetsSimulation(bestand());
    expect(sim.schritte).toEqual([1, 5, 10, 25, 50, 100, 250]);
    expect(sim.schritte).toEqual(SIMULATIONS_SCHRITTE);
    expect(sim.szenarien.map((s) => s.id)).toEqual(Object.keys(STANDARD_TARIF_MIX_PROFILE));
    expect(sim.autoErhoehungErlaubt).toBe(false);
    expect(sim.autoAufladungErlaubt).toBe(false);

    for (const sz of sim.szenarien) {
      expect(sz.gueltig).toBe(true);
      expect(sz.stufen).toHaveLength(7);
      for (const stufe of sz.stufen) {
        const summe = stufe.verteilung.intelligence + stufe.verteilung.plus + stufe.verteilung.max;
        expect(summe).toBe(stufe.zusaetzlicheKunden);
        expect(stufe.sofortFreischaltbar).toBe(stufe.gedeckt === true);
      }
      // +250 Kunden übersteigt 73 € freien Spielraum deutlich -> niemals sofort freischaltbar
      expect(sz.stufen[6].gedeckt).toBe(false);
      expect(sz.stufen[6].sofortFreischaltbar).toBe(false);
      expect(sz.stufen[6].engpass).toBe("guthaben_nach_reserve");
    }

    const eigen = kapazitaetsSimulation(bestand(), [{ id: "nur_max", mix: { intelligence: 0, plus: 0, max: 1 } }]);
    expect(eigen.szenarien[0].stufen[0].zusaetzlichesBudgetMikroEuro).toBe(EUR(35));
    expect(eigen.szenarien[0].stufen[0].gedeckt).toBe(true);
    expect(eigen.szenarien[0].stufen[1].zusaetzlichesBudgetMikroEuro).toBe(EUR(175));
    expect(eigen.szenarien[0].stufen[1].gedeckt).toBe(false);
  });

  it("buchungsDeckungPruefen sperrt ungedeckte Buchungen und fehlende Deckungsnachweise", () => {
    const ok = buchungsDeckungPruefen(bestand(), { tarifId: "max", anzahl: 2 }); // 70 € <= 73 €
    expect(ok.gedeckt).toBe(true);
    expect(ok.sofortAktivierungZulaessig).toBe(true);
    expect(ok.restSpielraumNachBuchungMikroEuro).toBe(EUR(3));
    expect(ok.autoErhoehungErlaubt).toBe(false);
    expect(ok.autoAufladungErlaubt).toBe(false);

    const zuGross = buchungsDeckungPruefen(bestand(), { tarifId: "max", anzahl: 3 }); // 105 € > 73 €
    expect(zuGross.gedeckt).toBe(false);
    expect(zuGross.sofortAktivierungZulaessig).toBe(false);
    expect(zuGross.status).toBe("nicht_gedeckt");
    expect(zuGross.fehlbetragMikroEuro).toBe(EUR(32));
    expect(zuGross.warnung).toMatch(/Keine sofortige Live-Aktivierung/i);

    const ohneReserve = buchungsDeckungPruefen(
      { ...bestand(), entwicklungsReserveMikroEuro: null },
      { tarifId: "intelligence" },
    );
    expect(ohneReserve.gedeckt).toBe(false);
    expect(ohneReserve.sofortAktivierungZulaessig).toBe(false);
    expect(ohneReserve.status).toBe("deckung_unklar");
  });

  it("verhindert Doppelzählung bei unbestätigtem Guthaben und fehlender Kundenverbrauchszahl", () => {
    const unvollst = kapazitaetsAnalyse({
      kunden: [{ mandantId: "k1", tarifId: "intelligence" }],
      globalesMonatsbudgetMikroEuro: EUR(50),
    });
    expect(unvollst.datenVollstaendig).toBe(false);
    expect(unvollst.summeGebuchteBudgetsMikroEuro).toBeNull();
    expect(unvollst.nochBuchbareTarife.intelligence).toBeNull();
  });
});

describe("alarmNachrichtenErzeugen (kompatibel mit alarm-kanaele.mjs, null PII)", () => {
  it("erzeugt sichere interne Meldungen ohne Mandantennamen, E-Mails oder Geheimnisse", () => {
    const warnungen = [
      {
        code: "PROJEKTBUDGET_UNZUREICHEND",
        stufe: "kritisch",
        titel: "Geheimtitel Pflegedienst Müller",
        beschreibung: "Prompt mit max@example.com und AIzaFakeSecret1234567890",
        wert: EUR(80),
        schwelle: EUR(60),
        betroffeneMandanten: ["pflegedienst-mueller", "klinik-nord"],
        empfehlung: "Prüfen.",
      },
      {
        code: "ABRECHNUNGSDATEN_FEHLEN_ODER_ALT",
        stufe: "warnung",
        wert: 30,
        schwelle: 24,
        betroffeneMandanten: ["m-1"],
      },
      {
        code: "KOSTENANSTIEG_UNGEWOEHNLICH",
        stufe: "hinweis",
        wert: 1.5,
        schwelle: 1.4,
        betroffeneMandanten: [],
      },
      {
        code: "geheim@example.com AIzaFake",
        stufe: "kritisch",
        wert: 1,
        schwelle: 0,
        betroffeneMandanten: ["secret-tenant"],
      },
    ];

    const msgs = alarmNachrichtenErzeugen(warnungen, { zeitIso: "2026-04-15T10:00:00.000Z" });
    expect(msgs).toHaveLength(3); // hinweis wird standardmäßig nicht weitergeleitet
    expect(msgs[0].stufe).toBe("kritisch");
    expect(msgs[0].code).toBe("PROJEKTBUDGET_UNZUREICHEND");
    expect(msgs[0].kanal).toBe("intern");
    expect(msgs[0].metriken.betroffeneMandantenAnzahl).toBe(2);

    // Unbekannter/manipulierter Code wird auf UNBEKANNT reduziert
    expect(msgs[1].code).toBe("UNBEKANNT");
    expect(msgs[1].betroffen).toEqual(["ki-budget:UNBEKANNT"]);

    const serialisiert = JSON.stringify(msgs);
    expect(serialisiert).not.toMatch(/mueller|klinik-nord|max@example\.com|geheim@example\.com|AIzaFake|secret-tenant/i);

    // Kompatibel mit existing server/lib/alarm-kanaele.mjs -> meldungsText()
    const formatiert = meldungsText(msgs[0]);
    expect(formatiert.betreff).toBe("CENTRIC ki-budget-alarm: kritisch");
    expect(formatiert.text).toContain("ki-budget:PROJEKTBUDGET_UNZUREICHEND");
    expect(formatiert.text).not.toContain("undefined");
  });
});
