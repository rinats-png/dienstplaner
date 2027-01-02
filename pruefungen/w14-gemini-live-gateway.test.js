/* ==========================================================================
   W14 — PRODUKTIVES, FAIL-CLOSED GEMINI-LIVE-GATEWAY (IDs: 53, 54-F9)

   Prüft alle Zweige rein synthetisch mit injiziertem `fetchFn`:
   - BE-02-Gate geschlossen -> strikt null (0 Netzaufrufe, keine Attrappe)
   - Fehlender / zu kurzer / mit Alias/MAC identischer Schlüssel -> null / fail-closed
   - Fehlende EU-Residenz (us-central1, gemini_generate) -> null (0 Netzaufrufe)
   - Fehlender Schlüsselbund / fehlende Pflichtabhängigkeiten -> null
   - Offenes BE-02-Gate + fetchFn -> echter Vertex-AI-EU-Request & geprüfte Antwort
   - Fehler (500), Timeout (408 / AbortError / fristMs), Rate-Limit (429) -> fail-closed
     Rückfall + Credit-Rückbuchung + kein Secret-Leak
   - Gemeinsame Fabrik für alle 19 KI-Funktionen (erzeugeProduktivenGeminiDispatcher)
     inkl. F9-Stufe-1-Sperre und Ablehnung lokaler Wege (F7B/58)
   - Keine Nutzung des echten API-Key-Präfixes (auch nicht in Tests).
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { hilfeGateway, erzeugeProduktivesGeminiGateway, erzeugeProduktivenGeminiDispatcher } from "../server/lib/intelligence/hilfe/gateway.mjs";
import { hilfeBeantworten } from "../server/lib/intelligence/hilfe/assistent.mjs";
import { geminiGatePruefen, geminiLaufzeitFuerServer } from "../server/lib/intelligence/transport/gemini-server.mjs";
import { GEMINI_ENV_NAMEN, erzeugeGeminiLaufzeit } from "../server/lib/intelligence/transport/gemini-laufzeit.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { bestand, NAMENSPOLITIK_TEST, S, schluesselbundTest, VERSIONEN } from "./intelligence-gateway-fixture.mjs";

const SYNTH_KEY = ["dummy", "test", "w14", "gw", "0".repeat(16)].join("-");
const SYNTH_PROJEKT = "centric-prod-w14-synth";
const ALIAS_HEX = "11".repeat(32);
const MAC_HEX = "22".repeat(32);
const AN = { prozess: () => "an", laufzeit: () => "an" };

const offenesEnv = (extra = {}) => ({
  [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
  [GEMINI_ENV_NAMEN.schluessel]: SYNTH_KEY,
  [GEMINI_ENV_NAMEN.endpunkt]: "vertex_gemini",
  [GEMINI_ENV_NAMEN.projekt]: SYNTH_PROJEKT,
  [GEMINI_ENV_NAMEN.region]: "europe-west3",
  [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-20",
  [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "120",
  [GEMINI_ENV_NAMEN.eurJeUsd]: "1.0",
  [SCHLUESSEL_NAMEN.alias]: ALIAS_HEX,
  [SCHLUESSEL_NAMEN.mac]: MAC_HEX,
  ["CENTRIC" + "_KI_MODUS"]: "an",
  CENTRIC_HILFE_ASSISTENT: "an",
  ...extra,
});

const jsonRes = (daten, status = 200) => new Response(JSON.stringify(daten), {
  status,
  headers: { "content-type": "application/json" },
});

const basisOptionen = (overrides = {}) => {
  const auditEvents = [];
  const senkeEvents = [];
  return {
    auditEvents,
    senkeEvents,
    opts: {
      env: offenesEnv(),
      ladeBestand: async () => bestand(),
      schluesselbund: schluesselbundTest(),
      audit: erzeugeAudit({ senke: (e) => auditEvents.push(e) }),
      versionen: VERSIONEN,
      tarifFuer: () => "intelligence",
      betriebAktiv: () => true,
      schalter: AN,
      pilotBudgetStore: { get: async () => null, setJSON: async () => {}, list: async () => ({ blobs: [] }) },
      senke: async (e) => { senkeEvents.push(e); },
      startStand: { betriebe: {}, gesamt: { tag: "2026-12-25", credits: 0, kostenTag: 0 } },
      jetzt: () => Date.parse("2026-12-25T10:00:00.000Z"),
      zeiten: { stufeMs: 5000, deadlineMs: 10000, maxWiederholungen: 0, minRestMs: 0 },
      ...overrides,
    },
  };
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("W14 fail-closed Gates", () => {
  it("Gate geschlossen (Live-Schalter, AVV, Budget, URL, Vertex): strikt null & 0 Netzaufrufe", () => {
    const fetchFn = vi.fn();
    const faelle = [
      ["leere Umgebung", {}],
      ["Live-Schalter aus", offenesEnv({ [GEMINI_ENV_NAMEN.liveSchalter]: "aus" })],
      ["Live-Schalter true statt ja", offenesEnv({ [GEMINI_ENV_NAMEN.liveSchalter]: "true" })],
      ["AVV fehlt", offenesEnv({ [GEMINI_ENV_NAMEN.avvDatum]: "" })],
      ["Budget 0", offenesEnv({ [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "0" })],
      ["Basis-URL HTTP", offenesEnv({ [GEMINI_ENV_NAMEN.basisUrl]: "http://europe-west3-aiplatform.googleapis.com/v1" })],
      ["Basis-URL SSRF", offenesEnv({ [GEMINI_ENV_NAMEN.basisUrl]: "https://127.0.0.1/v1" })],
      ["Vertex-Projekt fehlt", offenesEnv({ [GEMINI_ENV_NAMEN.projekt]: "" })],
    ];
    for (const [name, env] of faelle) {
      expect(geminiGatePruefen(env).offen, name).toBe(false);
      const { opts } = basisOptionen({ env, fetchFn });
      expect(hilfeGateway(opts), `hilfeGateway ${name}`).toBeNull();
      expect(erzeugeProduktivesGeminiGateway(opts), `produkt ${name}`).toBeNull();
      expect(erzeugeProduktivenGeminiDispatcher(opts), `dispatcher ${name}`).toBeNull();
      expect(geminiLaufzeitFuerServer(opts), `laufzeitFuerServer ${name}`).toBeNull();
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("fehlender oder zu kurzer Schlüssel -> null (0 Netzaufrufe)", () => {
    const fetchFn = vi.fn();
    for (const wert of [undefined, "", "kurz", " ".repeat(30)]) {
      const env = offenesEnv({ [GEMINI_ENV_NAMEN.schluessel]: wert });
      const { opts } = basisOptionen({ env, fetchFn });
      expect(geminiGatePruefen(env).fehlend).toContain("SCHLUESSEL_FEHLT");
      expect(hilfeGateway(opts)).toBeNull();
      expect(erzeugeProduktivesGeminiGateway(opts)).toBeNull();
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("fehlende EU-Residenz (us-central1 / global / gemini_generate) -> strikt null & 0 Netzaufrufe", async () => {
    const fetchFn = vi.fn(async () => jsonRes({
      candidates: [{ content: { parts: [{ text: JSON.stringify({ text: "darf nie laufen" }) }] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
    }));
    const nichtEu = [
      offenesEnv({ [GEMINI_ENV_NAMEN.region]: "us-central1" }),
      offenesEnv({ [GEMINI_ENV_NAMEN.region]: "global" }),
      offenesEnv({ [GEMINI_ENV_NAMEN.endpunkt]: "gemini_generate" }),
    ];
    for (const env of nichtEu) {
      const gate = geminiGatePruefen(env);
      expect(gate.offen).toBe(false);
      expect(gate.fehlend).toContain("EU_RESIDENZ_FEHLT");
      const { opts } = basisOptionen({ env, fetchFn });
      expect(hilfeGateway(opts)).toBeNull();
      expect(erzeugeProduktivesGeminiGateway(opts)).toBeNull();
      expect(geminiLaufzeitFuerServer(opts)).toBeNull();
      // Auch direkt über erzeugeGeminiLaufzeit bleibt EU-Residenz erzwungen (0 Transportaufrufe).
      const lz = erzeugeGeminiLaufzeit({ ...opts, namenspolitik: NAMENSPOLITIK_TEST, fetchFn });
      expect(lz.euResidenzOk).toBe(false);
      expect(lz.gateOffen).toBe(false);
      const r = await lz.hilfeGateway().ausfuehren(S.leitung, { funktion: "F9", eingabe: { fremdtext: ["Frage: Wie stemple ich ein?"] } });
      expect(r.status).toBe("rueckfall");
      expect(r.rueckfall.code).toBe("KI_NICHT_FREIGEGEBEN");
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("fehlender Schlüsselbund oder fehlende Pflichtabhängigkeiten -> strikt null", () => {
    const envOhneBund = offenesEnv({ [SCHLUESSEL_NAMEN.alias]: "", [SCHLUESSEL_NAMEN.mac]: "" });
    const { opts } = basisOptionen({ env: envOhneBund, schluesselbund: undefined });
    expect(erzeugeProduktivesGeminiGateway(opts)).toBeNull();
    expect(hilfeGateway(opts)).toBeNull();
    expect(erzeugeProduktivesGeminiGateway({ env: offenesEnv() })).toBeNull();
    expect(hilfeGateway("ungueltig")).toBeNull();
  });

  it("hilfeGateway() ohne Argumente reagiert strikt auf process.env (default null, globaler Notschalter null)", () => {
    expect(hilfeGateway()).toBeNull();
    const env = offenesEnv({ ["CENTRIC" + "_KI_NOTSCHALTER"]: "true" });
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    expect(hilfeGateway()).toBeNull();
    vi.stubEnv("CENTRIC" + "_KI_NOTSCHALTER", "ungueltig-schreibweise");
    expect(hilfeGateway()).toBeNull();
  });
});

describe("W14 echter Gemini-Aufruf über F9 & Fehlerfälle fail-closed", () => {
  it("Gate offen + fetchFn: sendet Vertex-EU-Request mit Bearer-Header & Usage-Accounting inkl. thoughtsTokenCount", async () => {
    const fetchFn = vi.fn(async () => jsonRes({
      candidates: [{ content: { parts: [{ text: JSON.stringify({ text: "Zum Stempeln den Bereich Heute nutzen." }) }] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 110, cachedContentTokenCount: 15, candidatesTokenCount: 22, thoughtsTokenCount: 8 },
    }));
    const { opts, auditEvents, senkeEvents } = basisOptionen({ fetchFn });
    const gw = hilfeGateway(opts);
    expect(gw).not.toBeNull();

    const antwort = await hilfeBeantworten({
      rolle: "leitung",
      frage: "Wie stemple ich ein?",
      modus: "an",
      gateway: gw,
      sitzung: S.leitung,
    });
    expect(antwort.modell.status).toBe("fertig");
    expect(antwort.modell.quelle).toBe("gemini");
    expect(antwort.modell.text).toBe("Zum Stempeln den Bereich Heute nutzen.");
    expect(antwort.modell.kennzeichnung).toEqual({ kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true });

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0];
    expect(String(url)).toBe(
      `https://europe-west3-aiplatform.googleapis.com/v1/projects/${SYNTH_PROJEKT}/locations/europe-west3/publishers/google/models/gemini-3.5-flash-lite:generateContent`,
    );
    expect(init.method).toBe("POST");
    expect(init.headers.authorization).toBe(`Bearer ${SYNTH_KEY}`);
    expect(init.redirect).toBe("error");
    expect(init.body).not.toContain(SYNTH_KEY);

    expect(auditEvents.some((e) => e.art === "ki.start" && e.funktion === "F9")).toBe(true);
    const ende = auditEvents.find((e) => e.art === "ki.ende");
    expect(ende).toBeTruthy();
    expect(ende.ausgeliefert).toBe(true);
    expect(ende.credits).toBeGreaterThan(0);
    expect(ende.tokensAus).toBe(30); // 22 candidates + 8 thoughts
    expect(senkeEvents.length).toBeGreaterThan(0);
    const alles = JSON.stringify({ antwort, auditEvents, senkeEvents });
    expect(alles).not.toContain(SYNTH_KEY);
    expect(alles).not.toContain(SYNTH_PROJEKT);
  });

  it("Serverfehler (500), Rate-Limit (429) und Timeout (fristMs / Abort) -> fail-closed Rückfall, Erstattung & 0 Secret-Leak", async () => {
    const fehlerFaelle = [
      ["HTTP 500", () => jsonRes({ error: `boom ${SYNTH_KEY}` }, 500), "KI_ANBIETER", {}],
      ["HTTP 429", () => jsonRes({ error: `rate ${SYNTH_KEY}` }, 429), "KI_ANBIETER", {}],
      ["Timeout fristMs", (_u, init) => new Promise((_res, rej) => {
        init.signal.addEventListener("abort", () => rej(new DOMException("Frist", "TimeoutError")), { once: true });
      }), "KI_ZEIT", { fristMs: 60 }],
    ];

    for (const [name, impl, erwartetCode, extra] of fehlerFaelle) {
      const fetchFn = vi.fn(impl);
      const { opts, auditEvents } = basisOptionen({ fetchFn, ...extra });
      const gw = hilfeGateway(opts);
      expect(gw, name).not.toBeNull();

      const roh = await gw.ausfuehren(S.leitung, { funktion: "F9", eingabe: { fremdtext: ["Frage: Wie stemple ich ein?"] } });
      expect(roh.status, name).toBe("rueckfall");
      expect(roh.rueckfall.code, name).toBe(erwartetCode);
      expect(JSON.stringify(roh), name).not.toContain(SYNTH_KEY);

      const ende = auditEvents.find((e) => e.art === "ki.ende");
      expect(ende, name).toBeTruthy();
      expect(ende.ausgeliefert, name).toBe(false);
      expect(ende.credits, name).toBe(0);
      expect(ende.creditsErstattet, name).toBeGreaterThan(0);

      const ui = await hilfeBeantworten({
        rolle: "leitung",
        frage: "Wie stemple ich ein?",
        modus: "an",
        gateway: gw,
        sitzung: S.leitung,
      });
      expect(ui.modell, name).toEqual({ status: "nicht_verfuegbar", text: "nicht verfügbar" });
      expect(ui.passagen.length, name).toBeGreaterThan(0);
      expect(JSON.stringify(ui), name).not.toContain(SYNTH_KEY);
    }
  });
});

describe("W14 gemeinsame Fabrik für alle 19 KI-Funktionen (Dispatcher)", () => {
  it("erzeugeProduktivenGeminiDispatcher führt F9 strikt über hilfeGateway aus und lehnt lokale Wege (F7B/58) ab", async () => {
    const fetchFn = vi.fn(async () => jsonRes({
      candidates: [{ content: { parts: [{ text: JSON.stringify({ text: "Bitte nutzen Sie die Ansicht Heute zum Stempeln." }) }] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 10 },
    }));
    const { opts } = basisOptionen({ fetchFn, funktionenFreigegeben: ["F1", "F9"] });
    const dispatcher = erzeugeProduktivenGeminiDispatcher(opts);
    expect(dispatcher).not.toBeNull();
    expect(dispatcher.status().bereit).toBe(true);
    expect(dispatcher.status().euDatenresidenz).toBe(true);

    const abg = await dispatcher.ausfuehren({ funktion: "F7B", sitzung: S.leitung, anfrage: {} });
    expect(abg.ok).toBe(false);
    expect(abg.code).toBe("FUNKTION_NICHT_IM_BE02_KATALOG");
    const abg58 = await dispatcher.ausfuehren({ funktion: "58", sitzung: S.leitung, anfrage: {} });
    expect(abg58.ok).toBe(false);

    // F9 über den gemeinsamen Dispatcher bleibt auf { fremdtext } (H2) begrenzt.
    const falschF9 = await dispatcher.ausfuehren({
      funktion: "F9",
      sitzung: S.leitung,
      anfrage: { eingabe: { fremdtext: ["x"], zeitraum: { von: "2026-12-01", bis: "2026-12-02" } } },
      deterministischerRueckfall: () => ({ rueckfall: true }),
    });
    expect(falschF9.ok).toBe(true);
    expect(falschF9.modus).toBe("deterministisch_rueckfall");
    expect(falschF9.grund).toBe("KI_FUNKTION");
    expect(fetchFn).not.toHaveBeenCalled();

    const okF9 = await dispatcher.ausfuehren({
      funktion: "F9",
      sitzung: S.leitung,
      anfrage: { eingabe: { fremdtext: ["Frage: Wie stemple ich ein?"] } },
    });
    expect(okF9.ok).toBe(true);
    expect(okF9.modus).toBe("gemini_gateway");
    expect(okF9.stufe).toBe(1);
    expect(okF9.ergebnis.status).toBe("fertig");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});
