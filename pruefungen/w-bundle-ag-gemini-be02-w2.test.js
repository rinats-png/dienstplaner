/* ==========================================================================
   BE-02 WELLE 2 — GOOGLE GEMINI SERVER-VERDRAHTUNG, HILFE-GATEWAY,
   BETREIBER-ÜBERSICHT & KUNDEN-CREDITS (fail-closed)
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  GEMINI_FUNKTIONS_KATALOG_19,
  geminiBetriebsStatus,
  geminiKundenCreditStand,
  geminiBetreiberUebersicht,
  geminiLaufzeitFuerServer,
} from "../server/lib/intelligence/transport/gemini-server.mjs";
import { GEMINI_ENV_NAMEN } from "../server/lib/intelligence/transport/gemini-laufzeit.mjs";
import { LIVE_SCHLUESSEL_NAME } from "../server/lib/intelligence/gateway/anbieter-live.mjs";
import { hilfeGateway } from "../server/lib/intelligence/hilfe/gateway.mjs";
import { randomBytes } from "node:crypto";
import { erzeugeSchluesselbund, SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { KiGeminiStatusKarte } from "../src/komponenten/ki-gemini-status-karte.jsx";
import { KiCreditsKarte } from "../src/komponenten/ki-credits-karte.jsx";

const SOLL_IDS_19 = [
  "53",
  "54-F1", "54-F2", "54-F3", "54-F4", "54-F5", "54-F6",
  "54-F8", "54-F9", "54-F10", "54-F11", "54-F12", "54-F13",
  "54-F14", "54-F15", "54-F16", "54-F17", "54-F18",
  "55-F7A",
];

const TEST_KEY = "synth-gemini-w2-mock-key-0123456789abcdef";
const TEST_PROJEKT = "centric-prod-secret-id-99";
const BUND_ENV = {
  [SCHLUESSEL_NAMEN.alias]: randomBytes(32).toString("hex"),
  [SCHLUESSEL_NAMEN.mac]: randomBytes(32).toString("hex"),
};

function offenesEnv() {
  return {
    [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
    [LIVE_SCHLUESSEL_NAME]: TEST_KEY,
    [GEMINI_ENV_NAMEN.endpunkt]: "vertex_gemini",
    [GEMINI_ENV_NAMEN.projekt]: TEST_PROJEKT,
    [GEMINI_ENV_NAMEN.region]: "europe-west3",
    [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-20",
    [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "200",
    [GEMINI_ENV_NAMEN.eurJeUsd]: "1.0",
  };
}

function testDeps(overrides = {}) {
  return {
    env: offenesEnv(),
    ladeBestand: async () => ({ version: 9, mandanten: [{ id: "m1", personen: [], einheiten: [] }] }),
    schluesselbund: erzeugeSchluesselbund({ env: BUND_ENV }),
    audit: { pflicht: async () => true, melden: async () => true },
    versionen: { engine: "1.0", regelstand: "1.0", tarifstand: "2026-12" },
    tarifFuer: () => "intelligence",
    senke: async () => {},
    startStand: { betriebe: {}, gesamt: { tag: "2026-12-25", credits: 0, kostenTag: 0 } },
    jetzt: () => Date.parse("2026-12-25T00:00:00.000Z"),
    ...overrides,
  };
}

describe("BE-02 Welle 2: Funktionskatalog (exakt 19 IDs)", () => {
  it("enthält exakt die 19 BE-02-/UB-03-BE02-IDs ohne lokale 0-€-Wege", () => {
    expect(GEMINI_FUNKTIONS_KATALOG_19).toHaveLength(19);
    expect(GEMINI_FUNKTIONS_KATALOG_19.map((f) => f.id)).toEqual(SOLL_IDS_19);
    expect(GEMINI_FUNKTIONS_KATALOG_19.some((f) => f.id === "55-F7B" || f.id === "58")).toBe(false);
    expect(Object.isFrozen(GEMINI_FUNKTIONS_KATALOG_19)).toBe(true);
    for (const f of GEMINI_FUNKTIONS_KATALOG_19) {
      expect([1, 2, 3]).toContain(f.stufe);
      expect(typeof f.modell).toBe("string");
      expect(["deterministisch_plus_llm", "llm_erforderlich"]).toContain(f.modus);
    }
  });
});

describe("BE-02 Welle 2: Fail-closed Gate & hilfeGateway", () => {
  it("hilfeGateway() bleibt im Server strikt null (S9/S10/Strang C) und geminiLaufzeitFuerServer ist fail-closed", () => {
    expect(hilfeGateway()).toBeNull();
    expect(geminiLaufzeitFuerServer(null)).toBeNull();
    expect(geminiLaufzeitFuerServer({ env: offenesEnv() })).toBeNull();
    expect(geminiLaufzeitFuerServer(testDeps({ env: {} }))).toBeNull();
    expect(geminiLaufzeitFuerServer(testDeps({ env: { ...offenesEnv(), [GEMINI_ENV_NAMEN.liveSchalter]: "aus" } }))).toBeNull();
    expect(geminiLaufzeitFuerServer(testDeps({ env: { ...offenesEnv(), [GEMINI_ENV_NAMEN.avvDatum]: "" } }))).toBeNull();
    expect(geminiLaufzeitFuerServer(testDeps({ env: { ...offenesEnv(), [LIVE_SCHLUESSEL_NAME]: "" } }))).toBeNull();
    expect(geminiLaufzeitFuerServer(testDeps({ env: { ...offenesEnv(), [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "0" } }))).toBeNull();
  });

  it("liefert bei 5 offenen Gates eine gültige F9-Hilfe-Einhängung (mit Mock-fetchFn)", async () => {
    const fetchFn = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ text: "Kurze Antwort aus der Hilfe." }) }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 20 },
      }),
    }));
    const lz = geminiLaufzeitFuerServer(testDeps({ fetchFn }));
    expect(lz).not.toBeNull();
    const gw = lz.hilfeGateway();
    expect(gw).not.toBeNull();
    expect(typeof gw.ausfuehren).toBe("function");
    expect(geminiBetriebsStatus(offenesEnv()).bereit).toBe(true);
    expect(geminiBetriebsStatus({}).bereit).toBe(false);
  });
});

describe("BE-02 Welle 2: Vertraulichkeit (Kunden-Credits & Betreiber-Diagnose)", () => {
  it("geminiKundenCreditStand: korrekte Warnstufen (null/75/90/100) und 0 interne Budget-/USD-Leaks", () => {
    const s0 = geminiKundenCreditStand({ tarifId: "intelligence", verbrauchCredits: 100 });
    expect(s0.creditsGesamt).toBe(1000);
    expect(s0.creditsRest).toBe(900);
    expect(s0.warnstufe).toBeNull();
    expect(s0.gesperrt).toBe(false);

    const s75 = geminiKundenCreditStand({ tarifId: "intelligence", verbrauchCredits: 750 });
    expect(s75.warnstufe).toBe(75);
    expect(s75.gesperrt).toBe(false);

    const s90 = geminiKundenCreditStand({ tarifId: "plus", verbrauchCredits: 2250 });
    expect(s90.creditsGesamt).toBe(2500);
    expect(s90.warnstufe).toBe(90);
    expect(s90.gesperrt).toBe(false);

    const s100 = geminiKundenCreditStand({ tarifId: "intelligence", zusatzpakete: 1, verbrauchCredits: 1500 });
    expect(s100.creditsGesamt).toBe(1500);
    expect(s100.warnstufe).toBe(100);
    expect(s100.gesperrt).toBe(true);

    const raw = JSON.stringify([s0, s75, s90, s100]);
    expect(raw).not.toMatch(/apiBudget|budgetMikroEuro|restErloesEuro|usd|Usd|0\.30|1\.50|4\.00|8\.00/i);
    expect(geminiKundenCreditStand({ tarifId: "unbekannt" })).toBeNull();
  });

  it("geminiBetreiberUebersicht: zeigt Status/Modelle/19 Funktionen/Deckel, leakt NIE Schlüssel oder Projekt-ID", () => {
    const u = geminiBetreiberUebersicht({
      env: offenesEnv(),
      zaehlerStand: { betriebe: { m1: { credits: 120, aufrufe: 15 } } },
      mandanten: [{ id: "m1" }, { id: "m2" }],
    });
    const text = JSON.stringify(u);
    expect(text).not.toContain(TEST_KEY);
    expect(text).not.toContain(TEST_PROJEKT);
    expect(u.status.euDatenresidenz).toBe(true);
    expect(u.status.region).toBe("europe-west3");
    expect(u.funktionen19).toHaveLength(19);
    expect(u.tarifDeckel.intelligence.apiBudgetEuro).toBe(8);
    expect(u.tarifDeckel.plus.apiBudgetEuro).toBe(20);
    expect(u.tarifDeckel.max.apiBudgetEuro).toBe(35);
    expect(u.tarifDeckel.zusatzpaket.apiBudgetEuro).toBe(4);
    expect(u.auslastung).toEqual({
      aktiveBetriebe: 1,
      bekannteMandanten: 2,
      creditsVerbrauchtGesamt: 120,
      aufrufeGesamt: 15,
    });
  });

  it("UI-Karten rendern sicher per SSR ohne Geheimnisse oder interne Kunden-Budgets", () => {
    const betreiberHtml = renderToStaticMarkup(h(KiGeminiStatusKarte, {
      uebersicht: geminiBetreiberUebersicht({ env: offenesEnv() }),
    }));
    expect(betreiberHtml).toContain("Google Gemini API (BE-02)");
    expect(betreiberHtml).toContain("europe-west3");
    expect(betreiberHtml).toContain("19 / 19");
    expect(betreiberHtml).not.toContain(TEST_KEY);
    expect(betreiberHtml).not.toContain(TEST_PROJEKT);
    expect(renderToStaticMarkup(h(KiGeminiStatusKarte, { uebersicht: null }))).toBe("");

    const kundenHtml = renderToStaticMarkup(h(KiCreditsKarte, {
      credits: geminiKundenCreditStand({ tarifId: "intelligence", verbrauchCredits: 800 }),
    }));
    expect(kundenHtml).toContain("800 / 1000");
    expect(kundenHtml).toContain("200 Credits");
    expect(kundenHtml).toContain("75 %");
    expect(kundenHtml).not.toMatch(/apiBudget|budgetMikroEuro|restErloesEuro|8,00|<button|<input/i);
    expect(renderToStaticMarkup(h(KiCreditsKarte, { credits: null }))).toBe("");
  });
});

describe("BE-02 Welle 2: Endpunkte (ki-loeschkontrolle & governance)", () => {
  let wurzel, kiLkModul, govModul, leitungToken, betreiberToken;

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-25T00:00:00.000Z") });
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-be02-w2-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";

    const { getStore } = await import("../server/lib/ablage.mjs");
    const laden = () => getStore({ name: "centric", consistency: "strong" });
    const daten = (await import("../server/funktionen/daten.mjs")).default;
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    const B = await import("../server/lib/bestand.mjs");
    kiLkModul = await import("../server/funktionen/ki-loeschkontrolle.mjs");
    govModul = await import("../server/funktionen/governance.mjs");

    await B.bestandSchreiben(laden(), "be02w2", {
      version: 9,
      mandanten: [{
        id: "m-gem",
        name: "Synthetisch GmbH",
        einheiten: [{ id: "e1" }],
        intelligenceBuchung: { tarif: "plus", zusatzpakete: 0, verbrauchCredits: 1900 },
        einstellungen: { kiSteuerung: { betrieb: { an: true, am: "2026-12-20T00:00:00.000Z", vonRolle: "leitung" } } },
        personen: [{ id: "l1", vorname: "Test", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
        abweichungen: {},
        nachrichten: [],
        notrufe: [],
        anfragen: [],
      }],
    }, { durch: "Pruefung" });

    await kontoSchreiben(laden(), ablageSchluessel("BGW2-LLLL-0001"), {
      name: "leitung", bestand: "be02w2", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m-gem",
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const login = await daten(new Request("http://127.0.0.1:3000/api/anmelden", {
      method: "POST",
      headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json", "x-forwarded-for": "10.20.0.1" },
      body: JSON.stringify({ zugangscode: "BGW2-LLLL-0001" }),
    }), {});
    leitungToken = (await login.json()).token;
    betreiberToken = "mock-betreiber-token";
  }, 120000);

  afterAll(async () => {
    vi.useRealTimers();
    await rm(wurzel, { recursive: true, force: true });
  });

  it("GET /api/betreiber/ki-loeschkontrolle enthält geminiLaufzeit ohne Secrets/Projekt-ID", async () => {
    const req = new Request("http://127.0.0.1:3000/api/betreiber/ki-loeschkontrolle", {
      method: "GET",
      headers: { host: "127.0.0.1:3000", authorization: `Bearer ${betreiberToken}` },
    });
    const res = await kiLkModul.uebersichtHandler(req, {
      env: offenesEnv(),
      sitzungPruefen: async () => ({ sitzung: { rolle: "betreiber", zweifaktor: true, person: "b1", bestand: "be02w2" } }),
      bremsePruefen: false,
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain(TEST_KEY);
    expect(text).not.toContain(TEST_PROJEKT);
    const body = JSON.parse(text);
    expect(body.geminiLaufzeit.status.bereit).toBe(true);
    expect(body.geminiLaufzeit.funktionen19).toHaveLength(19);
  });

  it("GET /api/governance enthält kiAnbieterBereit und Kundencredits ohne interne Budgets", async () => {
    const req = new Request("http://127.0.0.1:3000/api/governance", {
      method: "GET",
      headers: { host: "127.0.0.1:3000", "x-forwarded-for": "10.20.0.2", authorization: `Bearer ${leitungToken}` },
    });
    const res = await govModul.governanceBehandeln(req, true);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toMatch(/\b(apiBudget|budgetMikroEuro|restErloesEuro|usd)\b/i);
    const body = JSON.parse(text);
    expect(body.kiAnbieterBereit).toBe(false);
    expect(body.credits).toMatchObject({
      tarifId: "plus",
      tarifName: "Intelligence Plus",
      preisversion: "2026-12-24",
      creditsGesamt: 2500,
      creditsVerbraucht: 1900,
      creditsRest: 600,
      auslastungProzent: 76,
      warnstufe: 75,
      gesperrt: false,
      nachbuchungHinweis: "Mehr als 75 % des monatlichen Credit-Kontingents sind verbraucht.",
      naechsteErneuerung: "2027-01-01",
      zusatzpakete: { anzahl: 0, credits: 0 },
      nachbuchungen: [],
      verlaufTage: [],
    });
    expect(Object.keys(body.credits)).toHaveLength(15);
    expect(body.credits.vorschauJeAktion).toHaveLength(12);
  });
});
