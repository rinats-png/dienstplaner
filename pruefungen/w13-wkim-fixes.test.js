import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { erzeugeVerbrauchSpeicher } from "../server/lib/intelligence/monitoring/verbrauch-speicher.mjs";
import { erzeugeKiKostenDienst } from "../server/lib/intelligence/monitoring/ki-kosten-dienst.mjs";
import { kiKostenBehandeln } from "../server/funktionen/ki-kosten.mjs";
import { bestandSchreiben } from "../server/lib/bestand.mjs";
import { BetreiberKiKostenAnsicht } from "../src/ansichten/betreiber-ki-kosten.jsx";

const h = React.createElement;
const WURZEL = join(import.meta.dirname, "..");
const NOW_ISO = "2026-12-30T10:00:00.000Z";
const NOW_MS = Date.parse(NOW_ISO);
const TAG = "2026-12-30";
const MONAT = "2026-12";
const noLock = (_r, fn) => Promise.resolve().then(() => fn());

function memStore() {
  const m = new Map();
  return {
    async get(k, opt) {
      if (!m.has(k)) return null;
      const v = m.get(k);
      return opt?.type === "json" ? structuredClone(v) : (typeof v === "string" ? v : JSON.stringify(v));
    },
    async getMetadata(k) { return m.has(k) ? { etag: "1", metadata: { stand: 1 } } : null; },
    async getWithMetadata(k) { return m.has(k) ? { data: structuredClone(m.get(k)), etag: "1", metadata: { stand: 1 } } : null; },
    async set(k, v) { m.set(k, typeof v === "string" ? v : structuredClone(v)); },
    async setJSON(k, v) { m.set(k, structuredClone(v)); },
    async delete(k) { m.delete(k); },
    async list({ prefix = "" } = {}) {
      return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })) };
    },
  };
}

function baseEvent(overrides) {
  return {
    v: 1,
    vertragId: null,
    preisversion: "2026-12-19",
    zusatzpaketeAnzahl: 0,
    anbieter: "google_gemini",
    protokoll: "gemini_generate",
    modell: "gemini-3.5-flash-lite",
    modellVersion: null,
    stufe: 1,
    verarbeitungsArt: "synchron",
    preisKatalogStand: "2026-12-24",
    wechselkursEuroJeUsd: 1.0,
    regionalFaktor: 1.0,
    versuchNr: 1,
    wiederholungen: 0,
    abgleichStatus: "offen",
    zeitpunktIso: NOW_ISO,
    datumBerlin: TAG,
    abrechnungsMonat: MONAT,
    ...overrides,
  };
}

const betreiberSitzung = {
  rolle: "betreiber",
  zweifaktor: true,
  zweifaktorAm: NOW_MS,
  seit: NOW_MS,
  angemeldet: NOW_MS,
  person: null,
  bestand: "raum-w13",
  name: "W13 Betreiber",
};

function makeDeps(kiStore, dienst, extra = {}) {
  return {
    kiStore,
    sitzungStore: memStore(),
    sitzungPruefen: async () => ({ sitzung: betreiberSitzung }),
    betreiberFaktorFrischFn: async () => ({ aktiv: true }),
    bremsePruefen: false,
    auditFn: async () => {},
    unterSperre: noLock,
    jetzt: () => NOW_MS,
    env: {},
    budgetStatus: { effektivesMonatsBudgetEuro: 100 },
    ...dienst,
    ...extra,
  };
}

describe("W13 W-KIM P1/P2 Fixes", () => {
  it("P1: erhält kostenUnbekanntAnzahl/kostenReserviertBeiUnbekanntMikro und fälscht null nie zu 0 € (API + CSV + UI)", async () => {
    const kiStore = memStore();
    const vs = erzeugeVerbrauchSpeicher({ store: kiStore, unterSperre: noLock, jetzt: () => NOW_MS });
    await vs.erfassen(baseEvent({
      vorgangId: "unk-1",
      aufrufId: "unk-1-1",
      mandantId: "m-dev",
      betriebHash: "1111222233334444",
      tarifId: "max",
      kategorie: "entwicklung",
      funktionId: "54-F2",
      funktionCode: "F2",
      funktionTitel: "Regel-Erklärer",
      tokens: { eingabeUncached: 0, cache: 0, toolUse: 0, eingabeGesamt: 0, ausgabeKandidaten: 0, thinking: 0, ausgabeGesamt: 0, gesamt: 0 },
      creditsReserviert: 1,
      creditsVerbraucht: 0,
      kostenReserviertMikro: 500_000,
      kostenIstMikro: null,
      kostenQuelle: "unbekannt",
      status: "zeit",
      httpStatus: null,
      finishReason: null,
      antwortzeitMs: 30000,
    }));
    await vs.zusammenfassen({ monat: MONAT });

    const dienst = erzeugeKiKostenDienst({ unterSperre: noLock, hauptStore: memStore() });

    // Nur unbekannter Aufruf -> Kosten & abgeleitete KPIs sind ehrlich null
    const ueb = await dienst.verbrauchSpeicher.verbrauchsUebersichtLesen({
      store: kiStore, zeitraum: "monat", von: null, bis: null, kategorie: null, jetzt: () => NOW_MS,
    });
    expect(ueb.kostenUnbekanntAnzahl).toBe(1);
    expect(ueb.kostenReserviertBeiUnbekanntMikro).toBe(500_000);
    expect(ueb.kostenUnvollstaendig).toBe(true);
    expect(ueb.kostenGesamtEuro).toBeNull();

    const mandantUeb = await dienst.verbrauchSpeicher.verbrauchsEintraegeFuerMandant({
      store: kiStore, mandantId: "m-dev", zeitraum: "monat", von: null, bis: null, jetzt: () => NOW_MS,
    });
    expect(mandantUeb.kostenUnbekanntAnzahl).toBe(1);
    expect(mandantUeb.kostenReserviertBeiUnbekanntMikro).toBe(500_000);
    expect(mandantUeb.kostenUnvollstaendig).toBe(true);
    expect(mandantUeb.kostenEuro).toBeNull();

    const wirt = await dienst.wirtschaftlichkeit.wirtschaftlichkeitBerechnen({
      uebersicht: ueb,
      kunden: { kunden: [], gesamt: { erwarteterNettoUmsatzMikro: 89_000_000, fakturierterNettoUmsatzMikro: null, creditsGebucht: 5000 } },
      budgetStatus: { effektivesMonatsBudgetEuro: 100 },
      jetzt: () => NOW_MS,
    });
    expect(wirt.kpis.kalkulierteApiKostenEuro).toBeNull();
    expect(wirt.kpis.kostenUnbekanntAnzahl).toBe(1);
    expect(wirt.kpis.kostenReserviertBeiUnbekanntEuro).toBe(0.5);
    expect(wirt.kpis.kostenUnvollstaendig).toBe(true);
    expect(wirt.kpis.deckungsbeitragEuro).toBeNull();
    expect(wirt.kpis.apiKostenQuoteProzent).toBeNull();
    expect(wirt.kpis.kostenProAufrufEuro).toBeNull();
    expect(wirt.kpis.globalBudgetRestEuro).toBeNull();
    expect(wirt.kpis.monatsendPrognoseEuro).toBeNull();
    expect(wirt.diagramme.prognoseMonatsende).toEqual([]);
    expect(wirt.diagramme.umsatzVsApi[0].apiKostenEuro).toBeNull();

    const wirtGoogle = await dienst.wirtschaftlichkeit.wirtschaftlichkeitBerechnen({
      uebersicht: ueb,
      kunden: { kunden: [], gesamt: { erwarteterNettoUmsatzMikro: 89_000_000, fakturierterNettoUmsatzMikro: null, creditsGebucht: 5000 } },
      budgetStatus: { effektivesMonatsBudgetEuro: 100 },
      googleAbgleich: { googleSynchronisiert: true, googleKostenMikro: 1_000_000 },
      jetzt: () => NOW_MS,
    });
    expect(wirtGoogle.diagramme.centricVsGoogle).toEqual([]);

    // Unzugeordnete Ledger-Zeile + Detail mit ausschließlich unbekannten Kosten -> null statt 0,00 €
    const kListeUnk = await dienst.kundenZuordnung.kundenKostenListe({
      store: kiStore, verbrauch: ueb, zeitraum: "monat", jetzt: () => NOW_MS,
    });
    const unkRow = kListeUnk.kunden.find((k) => k.mandantId === "m-dev");
    expect(unkRow?.kostenUnbekanntAnzahl).toBe(1);
    expect(unkRow?.kostenReserviertBeiUnbekanntMikro).toBe(500_000);
    expect(unkRow?.kostenUnvollstaendig).toBe(true);
    expect(unkRow?.kalkulierteKostenEuro).toBeNull();
    expect(unkRow?.kostenEuro).toBeNull();

    const kDetUnk = await dienst.kundenZuordnung.kundenKostenDetail({
      store: kiStore, mandantId: "m-dev", verbrauch: mandantUeb, zeitraum: "monat", jetzt: () => NOW_MS,
    });
    expect(kDetUnk?.kunde?.kostenUnbekanntAnzahl).toBe(1);
    expect(kDetUnk?.kunde?.kostenReserviertBeiUnbekanntMikro).toBe(500_000);
    expect(kDetUnk?.kunde?.kostenUnvollstaendig).toBe(true);
    expect(kDetUnk?.kunde?.kalkulierteKostenEuro).toBeNull();
    expect(kDetUnk?.kunde?.kostenEuro).toBeNull();

    // JSON & CSV Export: null bzw. leere Zelle statt 0
    const exp = await dienst.verbrauchSpeicher.verbrauchsExportLesen({
      store: kiStore, zeitraum: "monat", von: null, bis: null, kategorie: null, jetzt: () => NOW_MS,
    });
    expect(exp.zeilen[0].kostenEuro).toBeNull();

    const csvRes = await kiKostenBehandeln(
      new Request("http://localhost/api/betreiber/ki-kosten/export?format=csv&zeitraum=monat"),
      makeDeps(kiStore, dienst),
    );
    expect(csvRes.status).toBe(200);
    const csvLines = (await csvRes.text()).trim().split("\n");
    const header = csvLines[0].split(",");
    const kostenIdx = header.indexOf("kostenEuro");
    expect(kostenIdx).toBeGreaterThan(-1);
    expect(csvLines[1].split(",")[kostenIdx]).toBe("");

    // Gemischter Fall: bekannter + unbekannter Aufruf -> bekannte Teilsumme bleibt sichtbar, aber Marge/Quote bleiben null
    await vs.erfassen(baseEvent({
      vorgangId: "ok-1",
      aufrufId: "ok-1-1",
      mandantId: "m-kunde",
      betriebHash: "aaaabbbbccccdddd",
      tarifId: "max",
      kategorie: "kunde",
      funktionId: "54-F1",
      funktionCode: "F1",
      funktionTitel: "Plan-Erklärer",
      tokens: { eingabeUncached: 1000, cache: 0, toolUse: 0, eingabeGesamt: 1000, ausgabeKandidaten: 500, thinking: 0, ausgabeGesamt: 500, gesamt: 1500 },
      creditsReserviert: 5,
      creditsVerbraucht: 5,
      kostenReserviertMikro: 2_000_000,
      kostenIstMikro: 2_000_000,
      kostenQuelle: "anbieter_usage",
      status: "ok",
      httpStatus: 200,
      finishReason: "STOP",
      antwortzeitMs: 300,
    }));
    await vs.zusammenfassen({ monat: MONAT });
    const uebMix = await dienst.verbrauchSpeicher.verbrauchsUebersichtLesen({
      store: kiStore, zeitraum: "monat", von: null, bis: null, kategorie: null, jetzt: () => NOW_MS,
    });
    expect(uebMix.kostenIstMikro).toBe(2_000_000);
    expect(uebMix.kostenGesamtEuro).toBe(2);
    expect(uebMix.kostenUnbekanntAnzahl).toBe(1);
    expect(uebMix.kostenReserviertBeiUnbekanntMikro).toBe(500_000);
    expect(uebMix.kostenUnvollstaendig).toBe(true);
    const wirtMix = await dienst.wirtschaftlichkeit.wirtschaftlichkeitBerechnen({
      uebersicht: uebMix,
      kunden: { kunden: [{ mandantId: "m-kunde", kategorie: "kunde", tarif: "max" }], gesamt: { erwarteterNettoUmsatzMikro: 89_000_000, fakturierterNettoUmsatzMikro: null, creditsGebucht: 5000 } },
      budgetStatus: { effektivesMonatsBudgetEuro: 100 },
      jetzt: () => NOW_MS,
    });
    expect(wirtMix.kpis.deckungsbeitragEuro).toBeNull();
    expect(wirtMix.kpis.apiKostenQuoteProzent).toBeNull();
    expect(wirtMix.kpis.kostenProAufrufEuro).toBeNull();
    expect(wirtMix.kpis.kostenProKundeEuro).toBeNull();
    expect(wirtMix.kpis.globalBudgetRestEuro).toBeNull();
    expect(wirtMix.kpis.monatsendPrognoseEuro).toBeNull();
    expect(wirtMix.diagramme.prognoseMonatsende).toEqual([]);

    // UI-Hinweis bei unbekannten Kosten
    const html = renderToStaticMarkup(h(BetreiberKiKostenAnsicht, {
      aktiverTab: "uebersicht",
      uebersicht: { kpis: wirt.kpis },
    }));
    expect(html).toContain("1 Aufruf(e) mit unbekannten Kosten");
    expect(html).toContain("Unvollständig: unbekannte Kosten vorhanden");
    expect(html).not.toContain("0,00 €");
  });

  it("P1: UI zeigt Feld für anrechenbares GCP-Guthaben bei 'eingeschraenkt' und POST wird mit 200 angenommen", async () => {
    const htmlUngeprueft = renderToStaticMarkup(h(BetreiberKiKostenAnsicht, {
      aktiverTab: "google",
      guthabenForm: {
        prepaidEuro: "100",
        gcpGuthabenEuro: "50",
        gcpGuthabenAnrechenbarEuro: "",
        anrechenbarkeitStatus: "ungeprueft",
        ablaufDatum: "",
        entwicklungsReserveEuro: "",
        reserviertAnderweitigEuro: "",
        quelle: "Beleg 1",
        projektObergrenzeEuro: "",
        zweifaktor: "123456",
      },
    }));
    expect(htmlUngeprueft).not.toContain('id="kik-gcp-guthaben-anrechenbar"');

    const htmlEingeschraenkt = renderToStaticMarkup(h(BetreiberKiKostenAnsicht, {
      aktiverTab: "google",
      guthabenForm: {
        prepaidEuro: "100",
        gcpGuthabenEuro: "50",
        gcpGuthabenAnrechenbarEuro: "20",
        anrechenbarkeitStatus: "eingeschraenkt",
        ablaufDatum: "",
        entwicklungsReserveEuro: "",
        reserviertAnderweitigEuro: "",
        quelle: "Beleg 1",
        projektObergrenzeEuro: "",
        zweifaktor: "123456",
      },
    }));
    expect(htmlEingeschraenkt).toContain('id="kik-gcp-guthaben-anrechenbar"');
    expect(htmlEingeschraenkt).toContain("Anrechenbares GCP-Guthaben (EUR)");

    const uiSrc = readFileSync(join(WURZEL, "src/ansichten/betreiber-ki-kosten.jsx"), "utf8");
    expect(uiSrc).toContain("gcpGuthabenAnrechenbarEuro: gcpAnrechenbar");

    const kiStore = memStore();
    const dienst = erzeugeKiKostenDienst({ unterSperre: noLock, hauptStore: memStore() });
    const req = new Request("http://localhost/api/betreiber/ki-kosten/guthaben-stand", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost" },
      body: JSON.stringify({
        prepaidEuro: 100,
        gcpGuthabenEuro: 50,
        gcpGuthabenAnrechenbarEuro: 20,
        anrechenbarkeitStatus: "eingeschraenkt",
        quelle: "W13 Testbeleg",
        zweifaktor: "123456",
      }),
    });
    const res = await kiKostenBehandeln(req, makeDeps(kiStore, dienst));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.guthaben?.anrechenbarkeitStatus || body.anrechenbarkeitStatus).toBe("teilweise");
  });

  it("P2: simulationBerechnen liefert 0-Werte bei zusatzKunden=0 statt 1-Kunden-Werte", async () => {
    const dienst = erzeugeKiKostenDienst({ unterSperre: noLock, hauptStore: memStore() });
    const sim0 = await dienst.wirtschaftlichkeit.simulationBerechnen({
      eingabe: { zusatzKunden: 0, mix: { intelligence: 50, plus: 35, max: 15 } },
      basisDaten: { effektivesMonatsBudgetEuro: 100, projektObergrenzeEuro: 100, kundenListe: [] },
    });
    expect(sim0.zusatzKunden).toBe(0);
    expect(sim0.zusatzApiBudgetEuro).toBe(0);
    expect(sim0.zusatzUmsatzNettoEuro).toBe(0);
    expect(sim0.zusatzDeckungsbeitragEuro).toBe(0);
    expect(sim0.gedeckt).toBeNull();
    expect(sim0.deckungStatus).toBe("Kein Zusatzbedarf");
    expect(sim0.stufen).toEqual([]);

    const sim0Verified = await dienst.wirtschaftlichkeit.simulationBerechnen({
      eingabe: { zusatzKunden: 0, mix: { intelligence: 50, plus: 35, max: 15 } },
      basisDaten: {
        effektivesMonatsBudgetEuro: 100,
        projektObergrenzeEuro: 100,
        guthaben: { verfuegbarGesichertMikro: 10_000_000 },
        kundenListe: [],
      },
    });
    expect(sim0Verified.gedeckt).toBe(true);
    expect(sim0Verified.deckungStatus).toBe("Kein Zusatzbedarf");

    const sim1 = await dienst.wirtschaftlichkeit.simulationBerechnen({
      eingabe: { zusatzKunden: 1, mix: { intelligence: 50, plus: 35, max: 15 } },
      basisDaten: { effektivesMonatsBudgetEuro: 100, projektObergrenzeEuro: 100, kundenListe: [] },
    });
    expect(sim1.zusatzKunden).toBe(1);
    expect(sim1.zusatzApiBudgetEuro).toBeGreaterThan(0);
    expect(sim1.zusatzUmsatzNettoEuro).toBeGreaterThan(0);

    // Ungültige / negative zusatzKunden werden strikt mit 400 abgelehnt (nicht zu 0 geclampt)
    const kiStore = memStore();
    const deps = makeDeps(kiStore, dienst);
    for (const badBody of [
      { zusatzKunden: -1 },
      { zusatzKunden: 1.5 },
      { zusatzKunden: "5" },
      { zusatzKunden: 10_001 },
      {},
    ]) {
      const badRes = await kiKostenBehandeln(
        new Request("http://localhost/api/betreiber/ki-kosten/simulation", {
          method: "POST",
          headers: { "content-type": "application/json", origin: "http://localhost" },
          body: JSON.stringify(badBody),
        }),
        deps,
      );
      expect(badRes.status).toBe(400);
    }
  });

  it("P2: /api/betreiber/ki-kosten/kunden filtert strikt nach kategorie (Server + UI-Query)", async () => {
    const kiStore = memStore();
    const hauptStore = memStore();
    await bestandSchreiben(hauptStore, "w13-test", {
      version: 9,
      mandanten: [
        { id: "m-kunde", name: "Kunde GmbH", status: "aktiv", kategorie: "kunde", tarif: "pro", personen: [], einheiten: [], dienstarten: [], qualifikationen: [], abweichungen: {} },
        { id: "m-dev", name: "Entwicklung Intern", status: "aktiv", kategorie: "entwicklung", tarif: "pro", personen: [], einheiten: [], dienstarten: [], qualifikationen: [], abweichungen: {} },
      ],
    }, { durch: "W13 Test" });
    const dienst = erzeugeKiKostenDienst({ unterSperre: noLock, hauptStore });
    const deps = makeDeps(kiStore, dienst);

    const resDev = await kiKostenBehandeln(
      new Request("http://localhost/api/betreiber/ki-kosten/kunden?zeitraum=monat&kategorie=entwicklung"),
      deps,
    );
    expect(resDev.status).toBe(200);
    const bodyDev = await resDev.json();
    expect(bodyDev.kunden.map((k) => k.mandantId)).toEqual(["m-dev"]);

    const resKunde = await kiKostenBehandeln(
      new Request("http://localhost/api/betreiber/ki-kosten/kunden?zeitraum=monat&kategorie=kunde"),
      deps,
    );
    expect(resKunde.status).toBe(200);
    const bodyKunde = await resKunde.json();
    expect(bodyKunde.kunden.map((k) => k.mandantId)).toEqual(["m-kunde"]);

    const resBad = await kiKostenBehandeln(
      new Request("http://localhost/api/betreiber/ki-kosten/kunden?zeitraum=monat&kategorie=!!bad!!"),
      deps,
    );
    expect(resBad.status).toBe(400);

    const uiSrc = readFileSync(join(WURZEL, "src/ansichten/betreiber-ki-kosten.jsx"), "utf8");
    const qKundenBlock = uiSrc.match(/const qKunden = baueQuery\(\{[\s\S]*?\}\);/);
    expect(qKundenBlock?.[0] || "").toContain("kategorie,");
  });
});
