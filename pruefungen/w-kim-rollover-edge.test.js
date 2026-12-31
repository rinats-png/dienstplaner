import { describe, it, expect } from "vitest";
import { erzeugeKiKostenDienst } from "../server/lib/intelligence/monitoring/ki-kosten-dienst.mjs";
import { berechneGuthabenStatus } from "../server/lib/intelligence/monitoring/guthaben-status.mjs";
import { geminiGuthabenPlan } from "../server/lib/intelligence/konfig/guthaben.mjs";
import { geminiProduktivBudgetAusEnv } from "../server/lib/intelligence/transport/gemini-status.mjs";
import { auditBetriebKennungFuer } from "../server/lib/intelligence/monitoring/kunden-zuordnung.mjs";

function speicherAus(eintraege = []) {
  const map = new Map(eintraege);
  return {
    map,
    async get(key) {
      return map.has(key) ? structuredClone(map.get(key)) : null;
    },
    async list({ prefix = "" } = {}) {
      return {
        blobs: [...map.keys()]
          .filter((k) => k.startsWith(prefix))
          .map((key) => ({ key })),
      };
    },
    async setJSON(key, value) {
      map.set(key, structuredClone(value));
    },
  };
}

function mkEv(aufrufId, zeitpunktIso, datumBerlin, abrechnungsMonat, kostenIstMikro) {
  return {
    v: 1,
    vorgangId: `v-${aufrufId}`,
    aufrufId,
    mandantId: "m-rollover",
    betriebHash: auditBetriebKennungFuer("raum-rollover", 0),
    vertragId: null,
    preisversion: "2026-12-24",
    tarifId: "intelligence",
    zusatzpaketeAnzahl: 0,
    kategorie: "kunde",
    funktionId: "F4",
    funktionCode: "F4",
    funktionTitel: "Leitungsbriefing",
    zeitpunktIso,
    datumBerlin,
    abrechnungsMonat,
    anbieter: "google_gemini",
    protokoll: "gemini_generate",
    modell: "gemini-3.5-flash-lite",
    modellVersion: null,
    stufe: 1,
    verarbeitungsArt: "synchron",
    tokens: {
      eingabeUncached: 100,
      cache: 0,
      toolUse: 0,
      eingabeGesamt: 100,
      ausgabeKandidaten: 50,
      thinking: 20,
      ausgabeGesamt: 70,
      gesamt: 170,
    },
    creditsReserviert: 1,
    creditsVerbraucht: 1,
    kostenReserviertMikro: kostenIstMikro,
    kostenIstMikro,
    kostenQuelle: "anbieter_usage",
    preisKatalogStand: "2026-12-01",
    wechselkursEuroJeUsd: 1.0,
    regionalFaktor: 1.0,
    status: "ok",
    httpStatus: 200,
    finishReason: "STOP",
    antwortzeitMs: 120,
    versuchNr: 1,
    wiederholungen: 0,
    abgleichStatus: "offen",
  };
}

const sofortSperre = async (_raum, fn) => fn();

describe("W-KIM Rollover-, Token- & Guthaben-Edge-Cases", () => {
  it("Silvester 2026-12-31T22:59:59Z -> 2026-12-31T23:00:00Z trennt Berlin-Tag/-Monat sauber und hält 10-Min-Fenster L3", async () => {
    const store = speicherAus([
      ["ki:kosten:ev:2026-12:ny1", mkEv("ny1", "2026-12-31T22:58:00.000Z", "2026-12-31", "2026-12", 200_000)],
      ["ki:kosten:ev:2027-01:ny2", mkEv("ny2", "2026-12-31T23:01:00.000Z", "2027-01-01", "2027-01", 100_000)],
    ]);
    const dienst = erzeugeKiKostenDienst();
    const budgetStatus = {
      effektivesMonatsBudgetEuro: 10,
      effektivesTagesBudgetEuro: 2,
      fensterBudgetEuro: 0.5,
      projektObergrenzeEuro: 70,
    };

    const vor = await dienst.budgetUeberwachung.budgetUeberwachungAuswerten({
      store,
      verbrauch: { kostenIstMikro: 200_000, aufrufeGesamt: 1, fehlgeschlageneAufrufe: 0, kostenReserviertMikro: 0 },
      kunden: null,
      guthaben: null,
      budgetStatus,
      jetzt: () => Date.parse("2026-12-31T22:59:59.000Z"),
    });
    expect(vor.budgetEbenen.find((e) => e.id === "L2")?.verbrauchtEuro).toBeCloseTo(0.2, 6);
    expect(vor.budgetEbenen.find((e) => e.id === "L3")?.verbrauchtEuro).toBeCloseTo(0.2, 6);

    const nach = await dienst.budgetUeberwachung.budgetUeberwachungAuswerten({
      store,
      verbrauch: { kostenIstMikro: 100_000, aufrufeGesamt: 1, fehlgeschlageneAufrufe: 0, kostenReserviertMikro: 0 },
      kunden: null,
      guthaben: null,
      budgetStatus,
      jetzt: () => Date.parse("2026-12-31T23:02:00.000Z"),
    });
    expect(nach.budgetEbenen.find((e) => e.id === "L2")?.verbrauchtEuro).toBeCloseTo(0.1, 6);
    expect(nach.budgetEbenen.find((e) => e.id === "L3")?.verbrauchtEuro).toBeCloseTo(0.3, 6);
  });

  it("März-1 lädt echten Vormonat Februar (kein Überspringen durch ms - 30 Tage)", async () => {
    const store = speicherAus([
      ["ki:kosten:ev:2027-02:f1", mkEv("f1", "2027-02-26T10:00:00.000Z", "2027-02-26", "2027-02", 100_000)],
      ["ki:kosten:ev:2027-02:f2", mkEv("f2", "2027-02-27T10:00:00.000Z", "2027-02-27", "2027-02", 100_000)],
      ["ki:kosten:ev:2027-02:f3", mkEv("f3", "2027-02-28T10:00:00.000Z", "2027-02-28", "2027-02", 100_000)],
      ["ki:kosten:ev:2027-03:m1", mkEv("m1", "2027-03-01T10:00:00.000Z", "2027-03-01", "2027-03", 1_000_000)],
    ]);
    const dienst = erzeugeKiKostenDienst();
    const erg = await dienst.budgetUeberwachung.budgetUeberwachungAuswerten({
      store,
      verbrauch: { kostenIstMikro: 1_000_000, aufrufeGesamt: 1, fehlgeschlageneAufrufe: 0, kostenReserviertMikro: 0 },
      kunden: null,
      guthaben: null,
      budgetStatus: { effektivesMonatsBudgetEuro: 10, effektivesTagesBudgetEuro: 2, fensterBudgetEuro: 0.5, projektObergrenzeEuro: 70 },
      jetzt: () => Date.parse("2027-03-01T12:00:00.000Z"),
    });
    expect(erg.warnungen.some((w) => w.originalCode === "KOSTENANSTIEG_UNGEWOEHNLICH")).toBe(true);
  });

  it("googleAbgleichStatusLesen verliert weder Kurzfeld- noch Thinking-Tokens bei fehlendem gesamt", async () => {
    const store = speicherAus();
    const dienst = erzeugeKiKostenDienst();
    const r1 = await dienst.googleAbgleich.googleAbgleichStatusLesen({
      store,
      zeitraum: "monat",
      verbrauch: {
        kostenIstMikro: 100_000,
        tokens: { eingabe: 100, ausgabe: 50, thinking: 20, gecacht: 5 },
      },
      jetzt: () => Date.parse("2026-12-28T12:00:00.000Z"),
    });
    expect(r1.buckets.A.wert.gesamt).toBe(170);

    const r2 = await dienst.googleAbgleich.googleAbgleichStatusLesen({
      store,
      zeitraum: "monat",
      verbrauch: {
        kostenIstMikro: 100_000,
        tokens: { eingabeToken: 100, ausgabeToken: 50, thinkingToken: 20 },
      },
      jetzt: () => Date.parse("2026-12-28T12:00:00.000Z"),
    });
    expect(r2.buckets.A.wert.gesamt).toBe(170);
  });

  it("guthabenStandAktualisieren weist null/negativ/NaN in gesamtGuthabenEuro oder verbrauchBisherEuro fail-closed ab", async () => {
    const store = speicherAus();
    const dienst = erzeugeKiKostenDienst();
    const jetzt = () => Date.parse("2026-12-28T12:00:00.000Z");
    const schlecht = [
      { gesamtGuthabenEuro: 20, verbrauchBisherEuro: null },
      { gesamtGuthabenEuro: 20, verbrauchBisherEuro: -5 },
      { gesamtGuthabenEuro: "20", verbrauchBisherEuro: 5 },
      { gesamtGuthabenEuro: Number.POSITIVE_INFINITY, verbrauchBisherEuro: 0 },
    ];
    for (const fall of schlecht) {
      await expect(
        dienst.guthabenStatus.guthabenStandAktualisieren({
          store,
          unterSperre: sofortSperre,
          jetzt,
          eingabe: { ...fall, quelle: "Billing Console" },
        }),
        JSON.stringify(fall),
      ).rejects.toMatchObject({ status: 400, code: "KI_KOSTEN_GUTHABEN_UNGUELTIG" });
    }
    expect(store.map.size).toBe(0);
  });

  it("hält 0,50 € Fenster, 20,00 € Prepaid, 70,00 € Projektcap und GCP-Guthaben strikt getrennt", () => {
    const gStatus = berechneGuthabenStatus(
      {
        prepaidEuro: 20,
        gcpGuthabenEuro: 100,
        anrechenbarkeitStatus: "ungeprueft",
        entwicklungsReserveEuro: 0,
        projektObergrenzeEuro: 70,
        quelle: "Billing Console",
        stichtagIso: "2026-12-28T10:00:00.000Z",
      },
      { jetzt: "2026-12-28T12:00:00.000Z" },
    );
    expect(gStatus.verfuegbarGesichertEuro).toBe(20);
    expect(gStatus.potentiellGesamtEuro).toBe(70);

    const plan = geminiGuthabenPlan({
      gcpGuthabenEuro: 100,
      prepaidEuro: 20,
      entwicklungsReserveEuro: 10,
      projektObergrenzeEuro: 70,
      fensterBudgetEuro: 0.5,
      automatischeAufladungAktiv: false,
    });
    expect(plan.produktivMonatsBudgetEuro).toBe(69.5);

    const envBudget = geminiProduktivBudgetAusEnv({
      CENTRIC_KI_MONATSBUDGET_GESAMT: "10",
      CENTRIC_KI_TAGESBUDGET_GESAMT: "2",
      CENTRIC_KI_FENSTER_BUDGET_EURO: "0.5",
      CENTRIC_KI_PROJEKT_OBERGRENZE_EURO: "70",
      CENTRIC_KI_VERFUEGBARES_GUTHABEN_EURO: "20",
      CENTRIC_KI_ENTWICKLUNG_RESERVE_EURO: "5",
    });
    expect(envBudget.effektivesMonatsBudgetEuro).toBe(10);
    expect(envBudget.effektivesTagesBudgetEuro).toBe(2);
    expect(envBudget.fensterBudgetEuro).toBe(0.5);
  });

  it("W19-06: 0 Live-Gemini-Calls / leerer Verlauf liefern keine NaN/Infinity und ehrliche null-Werte", async () => {
    const store = speicherAus();
    const hauptStore = speicherAus();
    const dienst = erzeugeKiKostenDienst({ unterSperre: sofortSperre, hauptStore });
    const jetzt = () => Date.parse("2026-12-30T10:00:00.000Z");

    const ueb = await dienst.verbrauchSpeicher.verbrauchsUebersichtLesen({
      store, zeitraum: "monat", von: null, bis: null, kategorie: null, jetzt,
    });
    const kunden = await dienst.kundenZuordnung.kundenKostenListe({
      store, verbrauch: ueb, zeitraum: "monat", jetzt,
    });
    const guthaben = await dienst.guthabenStatus.guthabenStatusLesen({ store, jetzt });
    const google = await dienst.googleAbgleich.googleAbgleichStatusLesen({
      store, zeitraum: "monat", verbrauch: ueb, jetzt,
    });
    const budgetStatus = {
      effektivesMonatsBudgetEuro: 10,
      effektivesTagesBudgetEuro: 2,
      fensterBudgetEuro: 0.5,
      projektObergrenzeEuro: 70,
    };
    const wirt = await dienst.wirtschaftlichkeit.wirtschaftlichkeitBerechnen({
      uebersicht: ueb, kunden, budgetStatus, guthaben, googleAbgleich: google, jetzt,
    });
    const budget = await dienst.budgetUeberwachung.budgetUeberwachungAuswerten({
      store, verbrauch: ueb, kunden, guthaben, budgetStatus, googleAbgleich: google, wirtschaftlichkeit: wirt, jetzt,
    });

    const pruefeEndlich = (wert, pfad = "root") => {
      if (typeof wert === "number") {
        expect(Number.isFinite(wert), `${pfad}=${wert}`).toBe(true);
      } else if (Array.isArray(wert)) {
        wert.forEach((item, idx) => pruefeEndlich(item, `${pfad}[${idx}]`));
      } else if (wert && typeof wert === "object") {
        for (const [k, v] of Object.entries(wert)) pruefeEndlich(v, `${pfad}.${k}`);
      }
    };
    pruefeEndlich({ ueb, kunden, guthaben, google, wirt, budget });

    expect(ueb.aufrufeGesamt).toBe(0);
    expect(ueb.kostenGesamtEuro).toBe(0);
    expect(ueb.durchschnittLatenzMs).toBeNull();
    expect(guthaben.verfuegbarGesichertEuro).toBeNull();
    expect(google.googleSynchronisiert).toBe(false);
    expect(google.buckets.D.wertMikro).toBeNull();
    expect(wirt.kpis.bestaetigteGoogleKostenEuro).toBeNull();
    expect(wirt.kpis.fehlerquoteProzent).toBeNull();
    expect(wirt.kpis.kostenProAufrufEuro).toBeNull();
    expect(wirt.kpis.kostenProKundeEuro).toBeNull();
    expect(wirt.kpis.apiKostenQuoteProzent).toBeNull();
    expect(wirt.kpis.monatsendPrognoseEuro).toBeNull();
    expect(budget.budgetEbenen.find((e) => e.id === "L1")?.verbrauchtEuro).toBe(0);
    expect(budget.budgetEbenen.find((e) => e.id === "L1")?.prozent).toBe(0);
    expect(budget.budgetEbenen.find((e) => e.id === "L8")?.verbrauchtEuro).toBeNull();
  });
});
