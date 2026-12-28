/* ==========================================================================
   W-BUNDLE-AE — GOOGLE GEMINI API PRODUKTIVINTEGRATION (BE-02, WELLE 1)
   Rein synthetische Tests mit injiziertem `fetchFn`. 0 echte Netzaufrufe,
   0 echte API-Schlüssel, 0 echte Kundendaten.
   ========================================================================== */
import { describe, it, expect } from "vitest";

import {
  GEMINI_MODELLKATALOG,
  GEMINI_TARIF_DECKEL_BE02,
  GEMINI_PREISFAKTOREN,
  geminiKatalogPruefen,
  geminiRegistryAusKatalog,
  erzeugeGeminiKostenrechner,
  pruefeCreditWirtschaftlichkeit,
} from "../server/lib/intelligence/transport/gemini-katalog.mjs";
import { erzeugeHttpTransport } from "../server/lib/intelligence/transport/http-transport.mjs";
import {
  GEMINI_ENV_NAMEN,
  geminiLaufzeitStatus,
  mandantenBudgetGrenzen,
  erzeugeGeminiLaufzeit,
} from "../server/lib/intelligence/transport/gemini-laufzeit.mjs";
import { erzeugeSchluesselbund, SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { MIKRO_JE_EURO } from "../server/lib/intelligence/credits-vorgaben.mjs";

const TEST_KEY = "synth-gemini-prod-schluessel-nur-pruefung-2026";
const TEST_ALIAS_HEX = "0123456789abcdef1032547698badcfe21436587a9cbed0f32547698badcfe10";
const TEST_MAC_HEX = "fedcba9876543210efcdab8967452301dcba9876543210fe9988776655443322";

const vertexEnv = (extra = {}) => ({
  [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
  [GEMINI_ENV_NAMEN.schluessel]: TEST_KEY,
  [GEMINI_ENV_NAMEN.endpunkt]: "vertex_gemini",
  [GEMINI_ENV_NAMEN.projekt]: "centric-prod-synth-01",
  [GEMINI_ENV_NAMEN.region]: "europe-west3",
  [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-24",
  [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "100",
  ...extra,
});

const jsonRes = (daten, status = 200) => new Response(JSON.stringify(daten), {
  status,
  headers: { "content-type": "application/json" },
});

const dummyAudit = () => ({
  pflicht: async () => true,
  melden: async () => true,
});

const dummyBund = () => erzeugeSchluesselbund({
  env: {
    [SCHLUESSEL_NAMEN.alias]: TEST_ALIAS_HEX,
    [SCHLUESSEL_NAMEN.mac]: TEST_MAC_HEX,
  },
});

describe("BE-02 Gemini-Modellkatalog & Wirtschaftlichkeit", () => {
  it("enthält exakt die 3 bestätigten Produktionsmodelle und erfüllt alle §-2-Tarifdeckel", () => {
    const stufen = geminiKatalogPruefen(GEMINI_MODELLKATALOG);
    expect([...stufen.entries()]).toEqual([
      [1, "gemini-3.5-flash-lite"],
      [2, "gemini-4-hydrogen"],
      [3, "gemini-4-carbon"],
    ]);
    expect(GEMINI_TARIF_DECKEL_BE02.intelligence).toMatchObject({ preisNettoEuro: 19, credits: 1000, budgetMikroEuro: 8 * MIKRO_JE_EURO, restEuro: 11 });
    expect(GEMINI_TARIF_DECKEL_BE02.plus).toMatchObject({ preisNettoEuro: 39, credits: 2500, budgetMikroEuro: 20 * MIKRO_JE_EURO, restEuro: 19 });
    expect(GEMINI_TARIF_DECKEL_BE02.max).toMatchObject({ preisNettoEuro: 89, credits: 5000, budgetMikroEuro: 35 * MIKRO_JE_EURO, restEuro: 54 });
    expect(GEMINI_TARIF_DECKEL_BE02.zusatzpaket).toMatchObject({ preisNettoEuro: 15, credits: 500, budgetErhoehungMikroEuro: 4 * MIKRO_JE_EURO, restEuro: 11 });

    for (const id of ["intelligence", "plus", "max", "zusatzpaket"]) {
      const w = pruefeCreditWirtschaftlichkeit(id, { euResidenz: true, euroJeUsd: 1.0 });
      expect(w.ok, id).toBe(true);
      expect(w.alleStufenDeckenVolleCredits, id).toBe(true);
    }
  });

  it("rechnet EU-Regionalzuschlag (1,10x) und Aufrundung auf ganze Mikroeuro konservativ", () => {
    const registry = geminiRegistryAusKatalog();
    const rechner = erzeugeGeminiKostenrechner({
      registry,
      ausgabeTokenMax: 8000,
      aufschlag: GEMINI_PREISFAKTOREN.datenresidenzEu.faktor,
      euroJeUsd: 1.0,
    });
    // Stufe 1: 1M Ein ($0.30) + 1M Aus ($2.50) = $2.80 * 1.10 = 3.08 EUR = 3_080_000 Mikroeuro
    expect(rechner.kostenIst(1, { eingabeToken: 1_000_000, ausgabeToken: 1_000_000 })).toBe(3_080_000);
    // Stufe 3: 1M Ein ($4.00) + 1M Aus ($20.00) = $24.00 * 1.10 = 26.40 EUR
    expect(rechner.kostenIst(3, { eingabeToken: 1_000_000, ausgabeToken: 1_000_000 })).toBe(26_400_000);
    expect(rechner.promptCaching).toBe(false);
    expect(rechner.kostenIst(1, { eingabeToken: -1, ausgabeToken: 10 })).toBeNull();
  });

  it("mandantenBudgetGrenzen berechnet Credits + API-Budget exakt und sperrt ungültige Werte", () => {
    expect(mandantenBudgetGrenzen({ tarifId: "intelligence", zusatzpakete: 2 })).toEqual({
      tarifId: "intelligence",
      zusatzpakete: 2,
      credits: 2000,
      budgetMikroEuro: 16 * MIKRO_JE_EURO,
      preisNettoEuro: 49,
      restErloesEuro: 33,
    });
    expect(mandantenBudgetGrenzen({ tarifId: "unbekannt", zusatzpakete: 0 })).toBeNull();
    expect(mandantenBudgetGrenzen({ tarifId: "plus", zusatzpakete: -1 })).toBeNull();
    expect(mandantenBudgetGrenzen({ tarifId: "plus", zusatzpakete: 51 })).toBeNull();
  });
});

describe("Vertex AI EU & Reasoning-Token-Abrechnung (thoughtsTokenCount)", () => {
  it("baut europe-west3-URL und rechnet thoughtsTokenCount + cachedContentTokenCount voll ein", async () => {
    let aufrufUrl = "";
    let aufrufAuth = "";
    const transport = erzeugeHttpTransport({
      basisUrl: "https://europe-west3-aiplatform.googleapis.com/v1",
      protokoll: "vertex_gemini",
      projekt: "centric-prod-synth-01",
      region: "europe-west3",
      fetchFn: async (url, init) => {
        aufrufUrl = url;
        aufrufAuth = init.headers.authorization;
        return jsonRes({
          candidates: [{ content: { parts: [{ text: JSON.stringify({ text: "Vertex OK" }) }] }, finishReason: "STOP" }],
          usageMetadata: {
            promptTokenCount: 1200,
            cachedContentTokenCount: 300,
            candidatesTokenCount: 400,
            thoughtsTokenCount: 250,
          },
        });
      },
    });
    const erg = await transport({
      modell: "gemini-4-hydrogen",
      maxAusgabeTokens: 2000,
      funktion: "F3",
      stufe: 2,
      schemaVersion: "1",
      paket: {},
      schluessel: TEST_KEY,
    });
    expect(aufrufUrl).toBe(
      "https://europe-west3-aiplatform.googleapis.com/v1/projects/centric-prod-synth-01/locations/europe-west3/publishers/google/models/gemini-4-hydrogen:generateContent",
    );
    expect(aufrufAuth).toBe(`Bearer ${TEST_KEY}`);
    expect(erg.status).toBe(200);
    expect(erg.daten.nutzung).toEqual({
      eingabeToken: 1200,
      eingabeGesamt: 1200,
      eingabeUncached: 900,
      cache: 300,
      toolUse: 0,
      ausgabeToken: 650,
      ausgabeGesamt: 650,
      ausgabeKandidaten: 400,
      thinking: 250,
      gesamt: 1850,
    });
  });
});

describe("erzeugeGeminiLaufzeit — fail-closed, Status, Mandantentrennung & F9", () => {
  it("meldet fehlende Produktiv-Voraussetzungen ohne Schlüssel-Leaks (fail-closed)", () => {
    const leer = geminiLaufzeitStatus({});
    expect(leer.bereit).toBe(false);
    expect(leer.fehlend).toEqual(expect.arrayContaining(["LIVE_SCHALTER_AUS", "SCHLUESSEL_FEHLT", "AVV_DATUM_FEHLT", "MONATSBUDGET_FEHLT", "VERTEX_KONFIG_FEHLT"]));

    const bereit = geminiLaufzeitStatus(vertexEnv());
    expect(bereit.bereit).toBe(true);
    expect(bereit.euDatenresidenz).toBe(true);
    expect(bereit.region).toBe("europe-west3");
    expect(JSON.stringify(bereit)).not.toContain(TEST_KEY);
    expect(JSON.stringify(bereit)).not.toContain("centric-prod-synth-01");
  });

  it("baut Gateway + F9-Hilfe-Einhängung und hält atomare Mandantengrenzen ohne Querfinanzierung ein", async () => {
    const laufzeit = erzeugeGeminiLaufzeit({
      env: vertexEnv(),
      ladeBestand: async () => ({ version: 1, mandanten: [] }),
      schluesselbund: dummyBund(),
      audit: dummyAudit(),
      versionen: { engine: "1.0", regelstand: "2026-12", tarifstand: "2026-12" },
      tarifFuer: (betrieb) => (betrieb === "mandant-alpha-2026" ? "intelligence" : betrieb === "mandant-beta-2026" ? "plus" : null),
      zusatzpaketeFuer: (betrieb) => (betrieb === "mandant-beta-2026" ? 1 : 0),
      senke: async () => {},
      startStand: { betriebe: {}, gesamt: { tag: "2026-12-24", credits: 0, kostenTag: 0 } },
      jetzt: () => Date.parse("2026-12-24T12:00:00Z"),
      fetchFn: async () => jsonRes({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ text: "Antwort OK" }) }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50, thoughtsTokenCount: 25 },
      }),
    });
    expect(laufzeit.status.bereit).toBe(true);
    expect(typeof laufzeit.hilfeGateway).toBe("function");
    expect(laufzeit.hilfeGateway()).toBeTruthy();

    // Mandant Alpha: 1000 Cr / 8 EUR. Mandant Beta: 3000 Cr / 24 EUR (2500 + 500 Zusatz).
    const rAlpha = laufzeit.limits.reservieren({
      betrieb: "mandant-alpha-2026",
      person: "person-alpha-01",
      rolle: "leitung",
      klasse: "B",
      tokens: 500,
      fingerprint: "fp-alpha-0001",
      credits: 1,
      kostenMaxMikroEuro: 8 * MIKRO_JE_EURO,
    });
    expect(rAlpha.ok).toBe(true);
    // Zweite Anfrage für Alpha übersteigt 8,00 EUR -> atomar blockiert!
    const rAlpha2 = laufzeit.limits.reservieren({
      betrieb: "mandant-alpha-2026",
      person: "person-alpha-02",
      rolle: "leitung",
      klasse: "B",
      tokens: 500,
      fingerprint: "fp-alpha-0002",
      credits: 1,
      kostenMaxMikroEuro: 1,
    });
    expect(rAlpha2.ok).toBe(false);
    if (!rAlpha2.ok) expect(rAlpha2.grund).toBe("budget");
    // Mandant Beta ist komplett unabhängig und erhält sein eigenes 24-EUR-Budget!
    const rBeta = laufzeit.limits.reservieren({
      betrieb: "mandant-beta-2026",
      person: "person-beta-01",
      rolle: "leitung",
      klasse: "B",
      tokens: 500,
      fingerprint: "fp-beta-0001",
      credits: 1,
      kostenMaxMikroEuro: 24 * MIKRO_JE_EURO,
    });
    expect(rBeta.ok).toBe(true);

    // Nach Abschluss wird ungenutzte Reservierung für Alpha freigegeben!
    if (rAlpha.ok) laufzeit.limits.abschliessen(rAlpha.beleg, { verbraucht: false });
    const rAlpha3 = laufzeit.limits.reservieren({
      betrieb: "mandant-alpha-2026",
      person: "person-alpha-03",
      rolle: "leitung",
      klasse: "B",
      tokens: 500,
      fingerprint: "fp-alpha-0003",
      credits: 1,
      kostenMaxMikroEuro: 1_000,
    });
    expect(rAlpha3.ok).toBe(true);
  });
});
