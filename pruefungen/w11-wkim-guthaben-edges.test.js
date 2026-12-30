/* ==========================================================================
   W-KIM Guthaben-Grenzfälle, Reserve-Doppelabzug, de-DE & 0-Call-Pfad

   Deckt alle 5 geforderten Guthaben-Szenarien (§ 5) ohne Live-Calls ab:
   1. 0,00 € Prepaid (erschöpft / Hard Stop, mit & ohne Entwicklungsreserve)
   2. 0,50 € Prepaid vs. 1,50 € Reserve (`deckungUnterReserve`, 0,00 € — nie negativ!)
   3. 5,00 € Prepaid / 1,50 € Reserve -> 3,50 € effektives Monats-/Kundenbudget (kein Doppelabzug!)
   4. 20,00 € Prepaid / 1,50 € Reserve -> durch 10,00 € `monatsbudgetGesamtEuro` gedeckelt
   5. 70,00 € Google-Projektobergrenze (abzgl. 0,50 € Fenster = 69,50 €)
   + `de-DE` EUR/%-Formatierung, `nachBetriebHash`-Kundenzuordnung, 0-Call-Pfad (`kiBlobCount=1`).
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  berechneGuthabenStatus,
  GUTHABEN_SCHLUESSEL,
} from "../server/lib/intelligence/monitoring/guthaben-status.mjs";
import {
  kapazitaetsAnalyse,
  betreiberWarnungenBerechnen,
} from "../server/lib/intelligence/monitoring/budget-ueberwachung.mjs";
import {
  erzeugeKiKostenDienst,
} from "../server/lib/intelligence/monitoring/ki-kosten-dienst.mjs";
import {
  geminiProduktivBudgetAusEnv,
} from "../server/lib/intelligence/transport/gemini-status.mjs";
import {
  BetreiberKiKostenAnsicht,
  formatEuro,
  formatProzent,
} from "../src/ansichten/betreiber-ki-kosten.jsx";

const JETZT_ISO = "2026-12-30T10:00:00.000Z";
const JETZT_MS = Date.parse(JETZT_ISO);
const EUR = (x) => Math.round(x * 1_000_000);

function memStore(initial = {}) {
  const map = new Map(Object.entries(initial).map(([k, v]) => [k, structuredClone(v)]));
  return {
    size: () => map.size,
    async get(k) {
      return map.has(k) ? structuredClone(map.get(k)) : null;
    },
    async getWithMetadata(k) {
      return map.has(k) ? { data: structuredClone(map.get(k)), etag: "1", metadata: { stand: 1 } } : null;
    },
    async getMetadata(k) {
      return map.has(k) ? { etag: "1", metadata: { stand: 1 } } : null;
    },
    async setJSON(k, v) {
      map.set(k, structuredClone(v));
    },
    async setJSONWennNeu(k, v) {
      if (map.has(k)) return false;
      map.set(k, structuredClone(v));
      return true;
    },
    async delete(k) {
      map.delete(k);
    },
    async list({ prefix = "" } = {}) {
      const blobs = [...map.keys()]
        .filter((k) => k.startsWith(prefix))
        .sort()
        .map((key) => ({ key }));
      return { blobs };
    },
  };
}

function snap(prepaidEuro, entwicklungsReserveEuro, projektObergrenzeEuro = 70) {
  return berechneGuthabenStatus(
    {
      prepaidEuro,
      gcpGuthabenEuro: null,
      anrechenbarkeitStatus: "ungeprueft",
      entwicklungsReserveEuro,
      reserviertAnderweitigEuro: 0,
      projektObergrenzeEuro,
      quelle: "Google Billing Export (Test)",
      stichtagIso: JETZT_ISO,
    },
    { jetzt: () => JETZT_MS },
  );
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT_ISO));
});

afterAll(() => {
  vi.useRealTimers();
});

describe("W-KIM Guthaben-Grenzfälle & Reserve-Trennung", () => {
  it("Szenarien 1–5 in geminiProduktivBudgetAusEnv (inkl. 5€/1,50€ -> 3,50€, 20€/1,50€ -> 10€, 70€ Projekt)", () => {
    const s0 = geminiProduktivBudgetAusEnv({
      CENTRIC_KI_MONATSBUDGET_GESAMT: "10",
      CENTRIC_KI_TAGESBUDGET_GESAMT: "2",
      CENTRIC_KI_FENSTER_BUDGET_EURO: "0.50",
      CENTRIC_KI_PROJEKT_OBERGRENZE_EURO: "70",
      CENTRIC_KI_VERFUEGBARES_GUTHABEN_EURO: "0",
      CENTRIC_KI_ENTWICKLUNG_RESERVE_EURO: "1.50",
    });
    expect(s0.effektivesMonatsBudgetEuro).toBe(0);
    expect(s0.budgetFehler).toBe(true);

    const s050 = geminiProduktivBudgetAusEnv({
      CENTRIC_KI_MONATSBUDGET_GESAMT: "10",
      CENTRIC_KI_TAGESBUDGET_GESAMT: "2",
      CENTRIC_KI_FENSTER_BUDGET_EURO: "0.50",
      CENTRIC_KI_PROJEKT_OBERGRENZE_EURO: "70",
      CENTRIC_KI_VERFUEGBARES_GUTHABEN_EURO: "0.50",
      CENTRIC_KI_ENTWICKLUNG_RESERVE_EURO: "1.50",
    });
    expect(s050.effektivesMonatsBudgetEuro).toBe(0);
    expect(s050.budgetFehler).toBe(true);

    const s5 = geminiProduktivBudgetAusEnv({
      CENTRIC_KI_MONATSBUDGET_GESAMT: "10",
      CENTRIC_KI_TAGESBUDGET_GESAMT: "2",
      CENTRIC_KI_FENSTER_BUDGET_EURO: "0.50",
      CENTRIC_KI_PROJEKT_OBERGRENZE_EURO: "70",
      CENTRIC_KI_VERFUEGBARES_GUTHABEN_EURO: "5",
      CENTRIC_KI_ENTWICKLUNG_RESERVE_EURO: "1.50",
    });
    expect(s5.budgetFehler).toBe(false);
    expect(s5.effektivesMonatsBudgetEuro).toBe(3.5);
    expect(s5.effektivesTagesBudgetEuro).toBe(2);

    const s20 = geminiProduktivBudgetAusEnv({
      CENTRIC_KI_MONATSBUDGET_GESAMT: "10",
      CENTRIC_KI_TAGESBUDGET_GESAMT: "2",
      CENTRIC_KI_FENSTER_BUDGET_EURO: "0.50",
      CENTRIC_KI_PROJEKT_OBERGRENZE_EURO: "70",
      CENTRIC_KI_VERFUEGBARES_GUTHABEN_EURO: "20",
      CENTRIC_KI_ENTWICKLUNG_RESERVE_EURO: "1.50",
    });
    expect(s20.budgetFehler).toBe(false);
    expect(s20.effektivesMonatsBudgetEuro).toBe(10);

    const s70 = geminiProduktivBudgetAusEnv({
      CENTRIC_KI_MONATSBUDGET_GESAMT: "100",
      CENTRIC_KI_TAGESBUDGET_GESAMT: "20",
      CENTRIC_KI_FENSTER_BUDGET_EURO: "0.50",
      CENTRIC_KI_PROJEKT_OBERGRENZE_EURO: "70",
      CENTRIC_KI_VERFUEGBARES_GUTHABEN_EURO: "100",
      CENTRIC_KI_ENTWICKLUNG_RESERVE_EURO: "1.50",
    });
    expect(s70.budgetFehler).toBe(false);
    expect(s70.effektivesMonatsBudgetEuro).toBe(69.5);
  });

  it("5,00 € Prepaid / 1,50 € Reserve -> KEIN Doppelabzug in kapazitaetsAnalyse, guthabenDeckung & simulationBerechnen", async () => {
    const g5 = snap(5, 1.5, 70);
    expect(g5.verfuegbarGesichertEuro).toBe(3.5);
    expect(g5.deckungUnterReserve).toBe(false);

    const dienst = erzeugeKiKostenDienst();
    const store = memStore({ [GUTHABEN_SCHLUESSEL]: g5 });
    const bs = { effektivesMonatsBudgetEuro: 10, effektivesTagesBudgetEuro: 2, fensterBudgetEuro: 0.5, projektObergrenzeEuro: 70 };
    const kunden3Eur = {
      kunden: [{ mandantId: "m1", kategorie: "kunde", tarif: "intelligence", apiBudgetEuro: 3, kalkulierteKostenEuro: 0, preisNettoEuro: 19 }],
      gesamt: { creditsVerbraucht: 0, creditsGebucht: 1000, kostenIstMikro: 0, apiBudgetMikro: EUR(3) },
    };

    const erg = await dienst.budgetUeberwachung.budgetUeberwachungAuswerten({
      store,
      verbrauch: { kostenIstMikro: 0, kostenReserviertMikro: 0, aufrufeGesamt: 0, fehlgeschlageneAufrufe: 0 },
      kunden: kunden3Eur,
      guthaben: g5,
      budgetStatus: bs,
      googleAbgleich: { googleSynchronisiert: true, letzteAktualisierungIso: JETZT_ISO, googleKostenMikro: 0 },
      jetzt: () => JETZT_MS,
    });

    // Nach Abzug der Reserve bleiben exakt 3,50 € (nicht 2,00 €!).
    expect(erg.kapazitaet.guthabenNachReserveMikroEuro).toBe(EUR(3.5));
    expect(erg.kapazitaet.effektiverFreierSpielraumMikroEuro).toBe(EUR(0.5));
    // 3,00 € Restrisiko ist durch 3,50 € voll gedeckt -> KEINE falsche GUTHABENDECKUNG_UNZUREICHEND-Warnung!
    expect(erg.warnungen.filter((w) => w.originalCode === "GUTHABENDECKUNG_UNZUREICHEND")).toEqual([]);

    // Simulation darf die Reserve ebenfalls nicht doppelt abziehen.
    const sim = await dienst.wirtschaftlichkeit.simulationBerechnen({
      eingabe: { zusatzKunden: 0, mix: { intelligence: 100, plus: 0, max: 0 } },
      basisDaten: { budgetSchutz: bs, guthaben: g5, kundenListe: [] },
    });
    expect(sim.deckungPruefung ?? null).toBeNull();
    const simK = await dienst.wirtschaftlichkeit.simulationBerechnen({
      eingabe: { zusatzKunden: 1, mix: { intelligence: 100, plus: 0, max: 0 } },
      basisDaten: { budgetSchutz: bs, guthaben: g5, kundenListe: [] },
    });
    expect(simK.deckungPruefung.verfuegbarerSpielraumMikroEuro).toBe(EUR(3.5));

    // Keine Mischquellen: guthaben.entwicklungsReserveEuro === null darf nicht auf basisDaten.entwicklungsReserveEuro zurückfallen.
    const simMisch = await dienst.wirtschaftlichkeit.simulationBerechnen({
      eingabe: { zusatzKunden: 1, mix: { intelligence: 100, plus: 0, max: 0 } },
      basisDaten: {
        budgetSchutz: bs,
        entwicklungsReserveEuro: 1.5,
        guthaben: { ...g5, entwicklungsReserveEuro: null },
        kundenListe: [],
      },
    });
    expect(simMisch.deckungPruefung.status).toBe("deckung_unklar");
    expect(simMisch.deckungPruefung.verfuegbarerSpielraumMikroEuro).toBeNull();
  });

  it("0,50 € Prepaid vs. 1,50 € Reserve & 0,00 € Prepaid: ehrliche kritische Warnung, 0,00 € (nie negativ!)", async () => {
    const g050 = snap(0.5, 1.5, 70);
    expect(g050.verfuegbarGesichertEuro).toBe(0);
    expect(g050.deckungUnterReserve).toBe(true);

    const g000OhneRes = snap(0, 0, 70);
    expect(g000OhneRes.verfuegbarGesichertEuro).toBe(0);
    expect(g000OhneRes.deckungUnterReserve).toBe(false);

    const dienst = erzeugeKiKostenDienst();
    const bs = { effektivesMonatsBudgetEuro: 10, effektivesTagesBudgetEuro: 2, fensterBudgetEuro: 0.5, projektObergrenzeEuro: 70 };
    const leereKunden = { kunden: [], gesamt: { creditsVerbraucht: 0, creditsGebucht: 0, kostenIstMikro: 0, apiBudgetMikro: 0 } };
    const leerVerbrauch = { kostenIstMikro: 0, kostenReserviertMikro: 0, aufrufeGesamt: 0, fehlgeschlageneAufrufe: 0 };

    // 0,50 € < 1,50 € Reserve (0 Kunden) -> klare Warnung "unter der Entwicklungsreserve", nie negativ!
    const erg050 = await dienst.budgetUeberwachung.budgetUeberwachungAuswerten({
      store: memStore({ [GUTHABEN_SCHLUESSEL]: g050 }),
      verbrauch: leerVerbrauch,
      kunden: leereKunden,
      guthaben: g050,
      budgetStatus: bs,
      googleAbgleich: { googleSynchronisiert: true, letzteAktualisierungIso: JETZT_ISO, googleKostenMikro: 0 },
      jetzt: () => JETZT_MS,
    });
    const w050 = erg050.warnungen.find((w) => w.originalCode === "GUTHABENDECKUNG_UNZUREICHEND");
    expect(w050?.schweregrad).toBe("kritisch");
    expect(w050?.titel).toMatch(/unter der Entwicklungsreserve/i);
    expect(w050?.text).toContain("1,50 €");
    expect(w050?.text).not.toMatch(/-\d/);
    expect(erg050.kapazitaet.guthabenNachReserveMikroEuro).toBe(0);

    // 0,00 € Prepaid ohne Reserve -> kritisch "erschöpft" (Hard Stop)
    const erg000 = await dienst.budgetUeberwachung.budgetUeberwachungAuswerten({
      store: memStore({ [GUTHABEN_SCHLUESSEL]: g000OhneRes }),
      verbrauch: leerVerbrauch,
      kunden: leereKunden,
      guthaben: g000OhneRes,
      budgetStatus: bs,
      googleAbgleich: { googleSynchronisiert: true, letzteAktualisierungIso: JETZT_ISO, googleKostenMikro: 0 },
      jetzt: () => JETZT_MS,
    });
    const w000 = erg000.warnungen.find((w) => w.originalCode === "GUTHABENDECKUNG_UNZUREICHEND");
    expect(w000?.schweregrad).toBe("kritisch");
    expect(w000?.titel).toMatch(/erschöpft/i);

    // Abwärtskompatibilität: direkter Aufruf von kapazitaetsAnalyse/betreiberWarnungenBerechnen ohne Flag zieht Reserve weiter ab.
    const kGross = kapazitaetsAnalyse({
      kunden: [],
      globalesMonatsbudgetMikroEuro: EUR(10),
      googleProjektobergrenzeMikroEuro: EUR(70),
      fensterBudgetMikroEuro: EUR(0.5),
      verfuegbaresGuthabenMikroEuro: EUR(5),
      guthabenBestaetigt: true,
      entwicklungsReserveMikroEuro: EUR(1.5),
    });
    expect(kGross.guthabenNachReserveMikroEuro).toBe(EUR(3.5));

    const wGross = betreiberWarnungenBerechnen({
      jetztMs: JETZT_MS,
      guthabenDeckung: {
        bestaetigt: true,
        verfuegbarMikroEuro: EUR(5),
        maxRestRisikoMikroEuro: EUR(4),
        entwicklungsReserveMikroEuro: EUR(1.5),
      },
    }).find((w) => w.code === "GUTHABENDECKUNG_UNZUREICHEND");
    expect(wGross?.stufe).toBe("kritisch");
    expect(wGross?.wert).toBe(EUR(3.5));
  });

  it("0 Calls mit einzigem Blob ki:kosten:guthaben (kiBlobCount=1) & 20€/70€ Grenzen & de-DE Format", async () => {
    const g20 = snap(20, 1.5, 70);
    const kiStore = memStore({ [GUTHABEN_SCHLUESSEL]: g20 });
    expect(kiStore.size()).toBe(1);

    const dienst = erzeugeKiKostenDienst();
    const ueb = await dienst.verbrauchSpeicher.verbrauchsUebersichtLesen({
      store: kiStore,
      zeitraum: "2026-12",
      jetzt: () => JETZT_MS,
    });
    expect(ueb.aufrufeGesamt).toBe(0);
    expect(ueb.kostenIstMikro).toBe(0);
    expect(ueb.kostenGesamtEuro).toBe(0);
    expect(ueb.nachBetriebHash).toEqual({});
    expect(ueb.historischeLuecken).toEqual([]);

    const k20 = kapazitaetsAnalyse({
      kunden: [],
      globalesMonatsbudgetMikroEuro: EUR(10),
      googleProjektobergrenzeMikroEuro: EUR(70),
      fensterBudgetMikroEuro: EUR(0.5),
      verfuegbaresGuthabenMikroEuro: g20.verfuegbarGesichertMikro,
      guthabenBereitsNachReserve: true,
      guthabenBestaetigt: true,
      entwicklungsReserveMikroEuro: EUR(1.5),
    });
    expect(k20.guthabenNachReserveMikroEuro).toBe(EUR(18.5));
    expect(k20.effektiverFreierSpielraumMikroEuro).toBe(EUR(10));
    expect(k20.begrenztDurch).toBe("globales_monatsbudget");

    const k70 = kapazitaetsAnalyse({
      kunden: [],
      globalesMonatsbudgetMikroEuro: EUR(100),
      googleProjektobergrenzeMikroEuro: EUR(70),
      fensterBudgetMikroEuro: EUR(0.5),
      verfuegbaresGuthabenMikroEuro: EUR(90),
      guthabenBereitsNachReserve: true,
      guthabenBestaetigt: true,
      entwicklungsReserveMikroEuro: EUR(1.5),
    });
    expect(k70.effektiverFreierSpielraumMikroEuro).toBe(EUR(69.5));
    expect(k70.begrenztDurch).toBe("google_projektobergrenze");

    // de-DE Formatierung
    expect(formatEuro(3.5)).toBe("3,50 €");
    expect(formatEuro(0)).toBe("0,00 €");
    expect(formatProzent(35)).toBe("35,0 %");
  });

  it("nachBetriebHash ordnet Verbrauch exakt dem jeweiligen Kunden zu", async () => {
    const hStore = memStore({
      "kern:raum-a": {
        version: 9,
        mandanten: [
          { id: "m-alpha", name: "Alpha GmbH", status: "aktiv", tarif: "basis", kategorie: "kunde", kiAktiv: true, pakete: ["intelligence"] },
          { id: "m-beta", name: "Beta GmbH", status: "aktiv", tarif: "basis", kategorie: "kunde", kiAktiv: true, pakete: ["intelligence"] },
        ],
      },
    });
    const dienst = erzeugeKiKostenDienst({ hauptStore: hStore });
    const alphaHash = (await import("../server/lib/intelligence/monitoring/kunden-zuordnung.mjs")).betriebHashFuer("raum-a:m-alpha");
    const liste = await dienst.kundenZuordnung.kundenKostenListe({
      store: memStore({}),
      hauptStore: hStore,
      verbrauch: {
        nachMandant: {},
        nachBetriebHash: {
          [alphaHash]: { aufrufe: 7, creditsVerbraucht: 42, kostenIstMikro: EUR(0.21), kostenReserviertMikro: 0, letzteNutzung: JETZT_ISO },
        },
      },
      zeitraum: "2026-12",
      jetzt: () => JETZT_MS,
    });
    const alpha = liste.kunden.find((k) => k.mandantId === "m-alpha");
    const beta = liste.kunden.find((k) => k.mandantId === "m-beta");
    expect(alpha?.aufrufe).toBe(7);
    expect(alpha?.creditsVerbraucht).toBe(42);
    expect(alpha?.kalkulierteKostenEuro).toBeCloseTo(0.21, 6);
    expect(beta?.aufrufe).toBe(0);
    expect(beta?.creditsVerbraucht).toBe(0);
  });

  it("UI: zeigt bei deckungUnterReserve (0,50 € vs. 1,50 €) 0,00 € mit Danger-Ton & Klartext, nie negativ", () => {
    const htmlUnter = renderToStaticMarkup(h(BetreiberKiKostenAnsicht, {
      aktiverTab: "uebersicht",
      uebersicht: {
        guthaben: {
          verfuegbarEuro: 0,
          entwicklungsReserveEuro: 1.5,
          deckungUnterReserve: true,
          quelle: "Google Billing",
        },
        kpis: {
          verfuegbaresGuthabenEuro: 0,
          entwicklungsReserveEuro: 1.5,
          guthabenQuelle: "Google Billing",
        },
      },
    }));
    expect(htmlUnter).toContain("0,00 €");
    expect(htmlUnter).toContain("Unter Entwicklungsreserve");
    expect(htmlUnter).toContain("c15-kik-kpi--danger");
    expect(htmlUnter).not.toContain("-1,00");

    const htmlLeer = renderToStaticMarkup(h(BetreiberKiKostenAnsicht, {
      aktiverTab: "uebersicht",
      uebersicht: {
        guthaben: {
          verfuegbarEuro: 0,
          entwicklungsReserveEuro: 0,
          deckungUnterReserve: false,
          quelle: "Google Billing",
        },
        kpis: {
          verfuegbaresGuthabenEuro: 0,
          entwicklungsReserveEuro: 0,
          guthabenQuelle: "Google Billing",
        },
      },
    }));
    expect(htmlLeer).toContain("Aufgebraucht (0,00 €)");
    expect(htmlLeer).toContain("c15-kik-kpi--danger");

    // Exaktgrenze 1,50 € Prepaid / 1,50 € Reserve (deckungUnterReserve: false, verfügbar: 0,00 €)
    const gExakt = snap(1.5, 1.5, 70);
    expect(gExakt.verfuegbarGesichertEuro).toBe(0);
    expect(gExakt.deckungUnterReserve).toBe(false);
    const htmlExakt = renderToStaticMarkup(h(BetreiberKiKostenAnsicht, {
      aktiverTab: "uebersicht",
      uebersicht: {
        guthaben: {
          verfuegbarEuro: 0,
          entwicklungsReserveEuro: 1.5,
          deckungUnterReserve: false,
          quelle: "Google Billing",
        },
        kpis: {
          verfuegbaresGuthabenEuro: 0,
          entwicklungsReserveEuro: 1.5,
          guthabenQuelle: "Google Billing",
        },
      },
    }));
    expect(htmlExakt).toContain("Für Kunden 0,00 € verfügbar (Entwicklungsreserve unangetastet) — keine automatische Aufladung");
    expect(htmlExakt).toContain("c15-kik-kpi--danger");
  });
});
