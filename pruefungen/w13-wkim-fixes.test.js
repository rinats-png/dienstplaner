import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { erzeugeVerbrauchSpeicher } from "../server/lib/intelligence/monitoring/verbrauch-speicher.mjs";
import { erzeugeKiKostenDienst } from "../server/lib/intelligence/monitoring/ki-kosten-dienst.mjs";
import { zuordnungErstellen, auditBetriebKennungFuer } from "../server/lib/intelligence/monitoring/kunden-zuordnung.mjs";
import { kiKostenBehandeln } from "../server/funktionen/ki-kosten.mjs";
import { bestandSchreiben } from "../server/lib/bestand.mjs";
import { BetreiberKiKostenAnsicht, baueGuthabenSnapshotPayload } from "../src/ansichten/betreiber-ki-kosten.jsx";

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
    expect(body.guthaben?.automatischeAufladungAktiv).toBe(false);

    // W22-08: automatischeAufladungAktiv darf nicht still als false verschluckt werden (Kostenrisiko-Warnung!).
    const badAuto = await kiKostenBehandeln(
      new Request("http://localhost/api/betreiber/ki-kosten/guthaben-stand", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost" },
        body: JSON.stringify({ prepaidEuro: 5, quelle: "Beleg Auto", automatischeAufladungAktiv: "ja", zweifaktor: "123456" }),
      }),
      makeDeps(kiStore, dienst),
    );
    expect(badAuto.status).toBe(400);

    const trueAuto = await kiKostenBehandeln(
      new Request("http://localhost/api/betreiber/ki-kosten/guthaben-stand", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost" },
        body: JSON.stringify({ prepaidEuro: 5, quelle: "Beleg Auto", automatischeAufladungAktiv: true, zweifaktor: "123456" }),
      }),
      makeDeps(kiStore, dienst),
    );
    expect(trueAuto.status).toBe(200);
    const autoBody = await trueAuto.json();
    expect(autoBody.guthaben?.automatischeAufladungAktiv).toBe(true);
    expect(autoBody.guthaben?.warnungen).toContain("Automatische Aufladung ist aktiv — Kostenrisiko beachten.");
  });

  it("W23-06: UI zeigt automatischeAufladungAktiv (true/false), Kostenrisiko-Warnung und sendet exaktes Boolean im POST-Payload", () => {
    const htmlUnset = renderToStaticMarkup(h(BetreiberKiKostenAnsicht, {
      aktiverTab: "google",
      uebersicht: {
        guthaben: {
          konfiguriert: false,
          automatischeAufladungAktiv: false,
          warnungen: [],
        },
      },
    }));
    expect(htmlUnset).toContain('id="kik-auto-aufladung"');
    expect(htmlUnset).toContain("Automatische Aufladung aktiv (Google AI Studio / Billing)");
    expect(htmlUnset).not.toContain("checked=");
    expect(htmlUnset).not.toContain('data-testid="ki-auto-aufladung-risiko"');
    expect(htmlUnset).toContain("Nicht erfasst");
    expect(htmlUnset).not.toContain('data-testid="ki-guthaben-auto-warnung"');

    const htmlFalse = renderToStaticMarkup(h(BetreiberKiKostenAnsicht, {
      aktiverTab: "google",
      uebersicht: {
        guthaben: {
          konfiguriert: true,
          automatischeAufladungAktiv: false,
          warnungen: [],
        },
      },
      guthabenForm: {
        prepaidEuro: "100",
        gcpGuthabenEuro: "",
        gcpGuthabenAnrechenbarEuro: "",
        anrechenbarkeitStatus: "ungeprueft",
        ablaufDatum: "",
        entwicklungsReserveEuro: "",
        reserviertAnderweitigEuro: "",
        quelle: "Beleg False",
        projektObergrenzeEuro: "",
        automatischeAufladungAktiv: false,
        zweifaktor: "123456",
      },
    }));
    expect(htmlFalse).toContain("Deaktiviert");
    expect(htmlFalse).not.toContain("checked=");
    expect(htmlFalse).not.toContain('data-testid="ki-guthaben-auto-warnung"');
    expect(htmlFalse).not.toContain('data-testid="ki-auto-aufladung-risiko"');

    const htmlTrue = renderToStaticMarkup(h(BetreiberKiKostenAnsicht, {
      aktiverTab: "google",
      uebersicht: {
        guthaben: {
          konfiguriert: true,
          automatischeAufladungAktiv: true,
          warnungen: ["Automatische Aufladung ist aktiv — Kostenrisiko beachten."],
        },
      },
      guthabenForm: {
        prepaidEuro: "100",
        gcpGuthabenEuro: "",
        gcpGuthabenAnrechenbarEuro: "",
        anrechenbarkeitStatus: "ungeprueft",
        ablaufDatum: "",
        entwicklungsReserveEuro: "",
        reserviertAnderweitigEuro: "",
        quelle: "Beleg True",
        projektObergrenzeEuro: "",
        automatischeAufladungAktiv: true,
        zweifaktor: "123456",
      },
    }));
    expect(htmlTrue).toContain("Aktiv");
    expect(htmlTrue).toContain("checked=\"\"");
    expect(htmlTrue).toContain('aria-describedby="kik-auto-aufladung-hinweis"');
    expect(htmlTrue).toContain('data-testid="ki-guthaben-auto-warnung"');
    expect(htmlTrue).toContain("Automatische Aufladung ist aktiv — Kostenrisiko beachten.");
    expect(htmlTrue).toContain('data-testid="ki-auto-aufladung-risiko"');
    expect(htmlTrue).toContain("Kostenrisiko:");

    // Übersicht-KPI darf bei automatischeAufladungAktiv=true niemals "keine automatische Aufladung" behaupten.
    const htmlKpiZeroAuto = renderToStaticMarkup(h(BetreiberKiKostenAnsicht, {
      aktiverTab: "uebersicht",
      uebersicht: {
        guthaben: {
          konfiguriert: true,
          verfuegbarEuro: 0,
          entwicklungsReserveEuro: 0,
          deckungUnterReserve: false,
          automatischeAufladungAktiv: true,
          quelle: "Google Billing",
        },
        kpis: {
          verfuegbaresGuthabenEuro: 0,
          entwicklungsReserveEuro: 0,
          guthabenQuelle: "Google Billing",
        },
      },
    }));
    expect(htmlKpiZeroAuto).toContain("Automatische Aufladung aktiv — Kostenrisiko beachten");
    expect(htmlKpiZeroAuto).not.toContain("keine automatische Aufladung");

    const htmlKpiPosAuto = renderToStaticMarkup(h(BetreiberKiKostenAnsicht, {
      aktiverTab: "uebersicht",
      uebersicht: {
        guthaben: {
          konfiguriert: true,
          verfuegbarEuro: 50,
          automatischeAufladungAktiv: true,
          quelle: "Google Billing",
        },
        kpis: {
          verfuegbaresGuthabenEuro: 50,
          guthabenQuelle: "Google Billing",
        },
      },
    }));
    expect(htmlKpiPosAuto).toContain("Automatische Aufladung aktiv — Kostenrisiko beachten");
    expect(htmlKpiPosAuto).toContain("c15-kik-kpi--warn");

    // POST-Payload enthält stets ein exaktes Boolean (streng === true, Default false).
    const payloadTrue = baueGuthabenSnapshotPayload({
      prepaidEuro: "100",
      quelle: " Beleg True ",
      anrechenbarkeitStatus: "ungeprueft",
      automatischeAufladungAktiv: true,
      zweifaktor: " 123456 ",
    });
    expect(payloadTrue.automatischeAufladungAktiv).toBe(true);
    expect(typeof payloadTrue.automatischeAufladungAktiv).toBe("boolean");

    const payloadFalse = baueGuthabenSnapshotPayload({
      prepaidEuro: "100",
      quelle: "Beleg False",
      anrechenbarkeitStatus: "ungeprueft",
      automatischeAufladungAktiv: false,
      zweifaktor: "123456",
    });
    expect(payloadFalse.automatischeAufladungAktiv).toBe(false);

    const payloadDefault = baueGuthabenSnapshotPayload({
      prepaidEuro: "100",
      quelle: "Beleg Default",
    });
    expect(payloadDefault.automatischeAufladungAktiv).toBe(false);

    const payloadString = baueGuthabenSnapshotPayload({
      prepaidEuro: "100",
      quelle: "Beleg String",
      automatischeAufladungAktiv: "ja",
    });
    expect(payloadString.automatischeAufladungAktiv).toBe(false);

    const uiSrc = readFileSync(join(WURZEL, "src/ansichten/betreiber-ki-kosten.jsx"), "utf8");
    expect(uiSrc).toContain("body: JSON.stringify(baueGuthabenSnapshotPayload(guthabenForm))");
    expect(uiSrc).toContain("uRes?.guthaben?.automatischeAufladungAktiv === true");

    const htmlLaeuft = renderToStaticMarkup(h(BetreiberKiKostenAnsicht, {
      aktiverTab: "google",
      guthabenLaeuft: true,
    }));
    const inputIdle = htmlUnset.match(/<input[^>]*id="kik-auto-aufladung"[^>]*>/)?.[0] || "";
    const inputBusy = htmlLaeuft.match(/<input[^>]*id="kik-auto-aufladung"[^>]*>/)?.[0] || "";
    expect(inputIdle).toContain('id="kik-auto-aufladung"');
    expect(inputIdle).not.toContain("disabled=");
    expect(inputBusy).toContain('disabled=""');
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

  it("P3 (#1089): uebersicht leitet kategorie weiter, zuordnungErstellen/kundenKostenListe propagieren unbekannte Kosten für zugeordnete Kunden, UI erzwingt Ganzzahlen", async () => {
    const kiStore = memStore();
    const hauptStore = memStore();
    await bestandSchreiben(hauptStore, "w15-test", {
      version: 9,
      mandanten: [
        {
          id: "m-kunde-unk",
          name: "Unbekannt GmbH",
          status: "aktiv",
          kategorie: "kunde",
          preisversion: "2026-12-24",
          preisgestaltung: { intelligence: { tarif: "max", ab: "2026-12", zustimmung: { von: "Leitung", datum: "2026-12-01" } } },
          personen: [],
          einheiten: [],
          dienstarten: [],
          qualifikationen: [],
          abweichungen: {},
        },
        {
          id: "m-dev-w15",
          name: "Dev Intern",
          status: "aktiv",
          kategorie: "entwicklung",
          tarif: "pro",
          personen: [],
          einheiten: [],
          dienstarten: [],
          qualifikationen: [],
          abweichungen: {},
        },
      ],
    }, { durch: "W15 Test" });

    const vs = erzeugeVerbrauchSpeicher({ store: kiStore, unterSperre: noLock, jetzt: () => NOW_MS });
    const realHash = auditBetriebKennungFuer("w15-test", 0);
    await vs.erfassen(baseEvent({
      vorgangId: "m-unk-1",
      aufrufId: "m-unk-1-1",
      mandantId: "m-kunde-unk",
      betriebHash: realHash,
      tarifId: "max",
      kategorie: "kunde",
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

    // Direkter Test von zuordnungErstellen
    const zRes = zuordnungErstellen({
      monat: MONAT,
      heuteTagBerlin: TAG,
      jetztMs: NOW_MS,
      mandanten: [{
        id: "m-kunde-unk",
        raum: "w15-test",
        kategorie: "kunde",
        preisversion: "2026-12-24",
        preisgestaltung: { intelligence: { tarif: "max", ab: "2026-12", zustimmung: { von: "Leitung", datum: "2026-12-01" } } },
      }],
      kostenRollup: {
        monat: MONAT,
        betriebe: {
          "m-kunde-unk": {
            kostenIstMikro: 0,
            kostenReserviertMikro: 500_000,
            kostenUnbekanntAnzahl: 1,
            kostenReserviertBeiUnbekanntMikro: 500_000,
            creditsVerbraucht: 0,
            aufrufe: 1,
          },
        },
      },
    });
    expect(zRes.betriebe[0].kostenUnbekanntAnzahl).toBe(1);
    expect(zRes.betriebe[0].kostenReserviertBeiUnbekanntMikro).toBe(500_000);
    expect(zRes.betriebe[0].kostenUnvollstaendig).toBe(true);
    expect(zRes.gesamt.kostenUnbekanntAnzahl).toBe(1);
    expect(zRes.gesamt.kostenReserviertBeiUnbekanntMikro).toBe(500_000);
    expect(zRes.gesamt.kostenUnvollstaendig).toBe(true);
    expect(zRes.gesamtAlle.kostenUnbekanntAnzahl).toBe(1);

    // Zugeordneter Kunde über kundenKostenListe & kundenKostenDetail darf nie 0,00 € vollständig erscheinen
    const dienst = erzeugeKiKostenDienst({ unterSperre: noLock, hauptStore });
    const ueb = await dienst.verbrauchSpeicher.verbrauchsUebersichtLesen({
      store: kiStore, zeitraum: "monat", von: null, bis: null, kategorie: null, jetzt: () => NOW_MS,
    });
    const kListe = await dienst.kundenZuordnung.kundenKostenListe({
      store: kiStore, verbrauch: ueb, zeitraum: "monat", jetzt: () => NOW_MS,
    });
    const kundeRow = kListe.kunden.find((k) => k.mandantId === "m-kunde-unk");
    expect(kundeRow).toBeTruthy();
    expect(kundeRow.kostenUnbekanntAnzahl).toBe(1);
    expect(kundeRow.kostenReserviertBeiUnbekanntMikro).toBe(500_000);
    expect(kundeRow.kostenUnvollstaendig).toBe(true);
    expect(kundeRow.kalkulierteKostenEuro).toBeNull();
    expect(kundeRow.kostenEuro).toBeNull();
    expect(kundeRow.deckungsbeitragEuro).toBeNull();
    expect(kundeRow.margeProzent).toBeNull();
    expect(kundeRow.prognoseEuro).toBeNull();

    const mUeb = await dienst.verbrauchSpeicher.verbrauchsEintraegeFuerMandant({
      store: kiStore, mandantId: "m-kunde-unk", zeitraum: "monat", von: null, bis: null, jetzt: () => NOW_MS,
    });
    const kDetail = await dienst.kundenZuordnung.kundenKostenDetail({
      store: kiStore, mandantId: "m-kunde-unk", verbrauch: mUeb, zeitraum: "monat", jetzt: () => NOW_MS,
    });
    expect(kDetail?.kunde?.kostenUnbekanntAnzahl).toBe(1);
    expect(kDetail?.kunde?.kostenReserviertBeiUnbekanntMikro).toBe(500_000);
    expect(kDetail?.kunde?.kostenUnvollstaendig).toBe(true);
    expect(kDetail?.kunde?.kalkulierteKostenEuro).toBeNull();
    expect(kDetail?.kunde?.kostenEuro).toBeNull();

    // GET /api/betreiber/ki-kosten/uebersicht übergibt param.kategorie an kundenKostenListe
    let gesendeteKategorie = null;
    const origListe = dienst.kundenZuordnung.kundenKostenListe;
    const spyDeps = makeDeps(kiStore, {
      ...dienst,
      kundenZuordnung: {
        ...dienst.kundenZuordnung,
        async kundenKostenListe(args) {
          gesendeteKategorie = args.kategorie;
          return origListe(args);
        },
      },
    });
    const resUeb = await kiKostenBehandeln(
      new Request("http://localhost/api/betreiber/ki-kosten/uebersicht?zeitraum=monat&kategorie=entwicklung"),
      spyDeps,
    );
    expect(resUeb.status).toBe(200);
    expect(gesendeteKategorie).toBe("entwicklung");
    const bodyUeb = await resUeb.json();
    expect(bodyUeb.kpis?.aktiveBetriebe).toBe(1);

    // UI: Zusätzliche Kunden <Inp type="number"> nutzt step=1 und Ganzzahl-Clamping
    const uiSrc = readFileSync(join(WURZEL, "src/ansichten/betreiber-ki-kosten.jsx"), "utf8");
    const htmlSim = renderToStaticMarkup(h(BetreiberKiKostenAnsicht, {
      aktiverTab: "budget",
      simZusatzKunden: 5,
    }));
    expect(htmlSim).toMatch(/type="number"[^>]*step="1"/);
    expect(uiSrc).toContain("Math.max(0, Math.min(10000, Math.trunc(Number(e.target.value) || 0)))");
  });

  it("P3: setzt kostenUnvollstaendig=true bei ungültigem kostenUnbekanntAnzahl/unbekannteKostenAnzahl im Rollup", () => {
    const zRes = zuordnungErstellen({
      monat: MONAT,
      heuteTagBerlin: TAG,
      jetztMs: NOW_MS,
      mandanten: [
        {
          id: "m-invalid-a",
          raum: "w16-test",
          kategorie: "kunde",
          preisversion: "2026-12-24",
          preisgestaltung: { intelligence: { tarif: "max", ab: "2026-12", zustimmung: { von: "Leitung", datum: "2026-12-01" } } },
        },
        {
          id: "m-invalid-b",
          raum: "w16-test",
          kategorie: "kunde",
          preisversion: "2026-12-24",
          preisgestaltung: { intelligence: { tarif: "max", ab: "2026-12", zustimmung: { von: "Leitung", datum: "2026-12-01" } } },
        },
      ],
      kostenRollup: {
        monat: MONAT,
        betriebe: {
          "m-invalid-a": {
            kostenIstMikro: 0,
            kostenReserviertMikro: 250_000,
            kostenUnbekanntAnzahl: -1,
            creditsVerbraucht: 0,
            aufrufe: 1,
          },
          "m-invalid-b": {
            kostenIstMikro: 0,
            kostenReserviertMikro: 250_000,
            unbekannteKostenAnzahl: "kaputt",
            creditsVerbraucht: 0,
            aufrufe: 1,
          },
        },
      },
    });
    const rowA = zRes.betriebe.find((b) => b.mandantId === "m-invalid-a");
    const rowB = zRes.betriebe.find((b) => b.mandantId === "m-invalid-b");
    expect(rowA?.datenQualitaetFehler).toContain("kosten_rollup_ungueltig:kostenUnbekanntAnzahl");
    expect(rowA?.kostenUnvollstaendig).toBe(true);
    expect(rowA?.kostenpflichtigerAufrufErlaubt).toBe(false);
    expect(rowB?.datenQualitaetFehler).toContain("kosten_rollup_ungueltig:unbekannteKostenAnzahl");
    expect(rowB?.kostenUnvollstaendig).toBe(true);
    expect(rowB?.kostenpflichtigerAufrufErlaubt).toBe(false);
    expect(zRes.gesamt.kostenUnvollstaendig).toBe(true);
    expect(zRes.gesamtAlle.kostenUnvollstaendig).toBe(true);
    expect(zRes.kundengruppen.every((g) => g.kostenUnvollstaendig === true)).toBe(true);
  });

  it("W19-06: unbekannte Kosten bleiben in Diagrammen, Detailansichten, Google-Abgleich, Zuordnung und Budget-Ebenen ehrlich null", async () => {
    const kiStore = memStore();
    const hauptStore = memStore();
    const realHash = auditBetriebKennungFuer("w19-test", 0);
    await bestandSchreiben(hauptStore, "w19-test", {
      version: 9,
      mandanten: [
        {
          id: "m-w19-unk",
          name: "W19 Unbekannt GmbH",
          status: "aktiv",
          kategorie: "kunde",
          preisversion: "2026-12-24",
          preisgestaltung: { intelligence: { tarif: "max", ab: "2026-12", zustimmung: { von: "Leitung", datum: "2026-12-01" } } },
          personen: [],
          einheiten: [],
          dienstarten: [],
          qualifikationen: [],
          abweichungen: {},
        },
      ],
    }, { durch: "W19 Test" });

    const vs = erzeugeVerbrauchSpeicher({ store: kiStore, unterSperre: noLock, jetzt: () => NOW_MS });
    await vs.erfassen(baseEvent({
      vorgangId: "w19-unk-1",
      aufrufId: "w19-unk-1-1",
      mandantId: "m-w19-unk",
      betriebHash: realHash,
      tarifId: "max",
      kategorie: "kunde",
      funktionId: "54-F2",
      funktionCode: "F2",
      funktionTitel: "Regel-Erklärer",
      tokens: { eingabeUncached: 0, cache: 0, toolUse: 0, eingabeGesamt: 0, ausgabeKandidaten: 0, thinking: 0, ausgabeGesamt: 0, gesamt: 0 },
      creditsReserviert: 1,
      creditsVerbraucht: 0,
      kostenReserviertMikro: 400_000,
      kostenIstMikro: null,
      kostenQuelle: "unbekannt",
      status: "zeit",
      httpStatus: null,
      finishReason: null,
      antwortzeitMs: 12000,
    }));
    await vs.zusammenfassen({ monat: MONAT });

    const dienst = erzeugeKiKostenDienst({ unterSperre: noLock, hauptStore });
    const ueb = await dienst.verbrauchSpeicher.verbrauchsUebersichtLesen({
      store: kiStore, zeitraum: "monat", von: null, bis: null, kategorie: null, jetzt: () => NOW_MS,
    });
    const kListe = await dienst.kundenZuordnung.kundenKostenListe({
      store: kiStore, verbrauch: ueb, zeitraum: "monat", jetzt: () => NOW_MS,
    });
    expect(kListe.gesamt.deckungsbeitragMikro).toBeNull();
    expect(kListe.gesamt.apiKostenQuoteProzent).toBeNull();

    const mUeb = await dienst.verbrauchSpeicher.verbrauchsEintraegeFuerMandant({
      store: kiStore, mandantId: "m-w19-unk", zeitraum: "monat", von: null, bis: null, jetzt: () => NOW_MS,
    });
    const kDet = await dienst.kundenZuordnung.kundenKostenDetail({
      store: kiStore, mandantId: "m-w19-unk", verbrauch: mUeb, zeitraum: "monat", jetzt: () => NOW_MS,
    });
    expect(kDet.kostenVerlaufTaeglich[0].kostenEuro).toBeNull();
    expect(kDet.kostenVerlaufMonatlich[0].kostenEuro).toBeNull();
    expect(kDet.nachFunktion[0].kostenEuro).toBeNull();
    expect(kDet.nachModell[0].kostenEuro).toBeNull();

    const wirt = await dienst.wirtschaftlichkeit.wirtschaftlichkeitBerechnen({
      uebersicht: ueb,
      kunden: kListe,
      budgetStatus: { effektivesMonatsBudgetEuro: 10 },
      jetzt: () => NOW_MS,
    });
    expect(wirt.diagramme.taeglicheKosten[0].kostenEuro).toBeNull();
    expect(wirt.diagramme.monatlicheKosten[0].kostenEuro).toBeNull();
    expect(wirt.diagramme.kostenNachTarif[0].kostenEuro).toBeNull();
    expect(wirt.diagramme.kostenNachFunktion[0].kostenEuro).toBeNull();
    expect(wirt.diagramme.kostenNachModell[0].kostenEuro).toBeNull();
    expect(wirt.diagramme.entwicklungVsKunden[0].kostenEuro).toBeNull();

    const google = await dienst.googleAbgleich.googleAbgleichStatusLesen({
      store: kiStore, zeitraum: "monat", verbrauch: ueb, jetzt: () => NOW_MS,
    });
    expect(google.buckets.B.wertMikro).toBeNull();
    expect(google.buckets.G.wertMikro).toBeNull();

    const budget = await dienst.budgetUeberwachung.budgetUeberwachungAuswerten({
      store: kiStore,
      verbrauch: ueb,
      kunden: kListe,
      guthaben: { verfuegbarGesichertMikro: 20_000_000, entwicklungsReserveEuro: 5, quelle: "Beleg" },
      budgetStatus: {
        effektivesMonatsBudgetEuro: 10,
        effektivesTagesBudgetEuro: 2,
        fensterBudgetEuro: 0.5,
        projektObergrenzeEuro: 70,
      },
      jetzt: () => NOW_MS,
    });
    for (const id of ["L1", "L2", "L3", "L4", "L5"]) {
      expect(budget.budgetEbenen.find((e) => e.id === id)?.verbrauchtEuro, id).toBeNull();
    }
    expect(budget.kapazitaet.datenVollstaendig).toBe(false);
    expect(budget.kapazitaet.summeVerbrauchtMikroEuro).toBeNull();
  });
});
