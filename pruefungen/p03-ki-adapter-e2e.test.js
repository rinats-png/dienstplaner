/* ==========================================================================
   P03 — KI-ADAPTER & INTELLIGENCE-KERN E2E GEGEN LOKALEN MOCK-GEMINI-HTTP-SERVER

   Funktions-IDs: 53, 54-F1..F6, 54-F8..F11
   - Startet einen echten `node:http`-Server auf `127.0.0.1:0` (kein externes
     Netz, keine echten API-Schlüssel, keine externen Audits, keine echten PII).
   - Behält `CENTRIC_KI_ANBIETER_LIVE` und `CENTRIC_GEMINI_GLOBAL_FREIGABE` im
     Standard strikt geschlossen und schwächt die HTTPS-/SSRF-Sperre in
     `url-pruefung.mjs` NICHT ab: der Test-`fetchFn` leitet die bereits durch
     `http-transport.mjs` validierte Anfrage exakt (Methode, Header, Körper,
     AbortSignal, `redirect: "error"`) auf `http://127.0.0.1:<port>` um.
   - Prüft:
     1. Default-Gates geschlossen (`CENTRIC_KI_ANBIETER_LIVE`, `CENTRIC_GEMINI_GLOBAL_FREIGABE`).
     2. F1–F6 & F8–F11 Ende-zu-Ende gegen den lokalen `node:http`-Mock-Server:
        gültiges JSON, `store: false`, `x-goog-api-key` nur im Header,
        `systemInstruction`, `responseMimeType: "application/json"`,
        strenge Pseudonymisierung (`0` PII-Lecks), Qualitäts-/Standard-Routing.
     3. 429 Retry mit `Retry-After` → Erfolg im 2. Versuch, sowie 429 Fallback.
     4. 500 Fallback & Opening des Circuit-Breakers (nach Schwelle: 0 HTTP-Aufrufe,
        0 Kostenfenster-Verbrauch, 0 Limits-Budgetverbrauch, Half-Open-Probe → Close).
     5. Timeout-Fallback (echte langsame Antwort auf `127.0.0.1:0` abgebrochen via
        `AbortController`).
     6. Budget-Cap-Stopp über alle 3 EUR-Schichten (10-Min-Kostenfenster, Tag, Monat):
        0 HTTP-Aufrufe, 0 Limits-Verbrauch bei vorTransport-Kostenfensterstopp.
     7. Request-/Response-Framing-Härtung (Header-Injection-Schutz, Array-JSON 422,
        ungültige Modellkennung 400, lokaler 429-Kostenfensterstopp trippt Breaker nicht).
   ========================================================================== */

import http from "node:http";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

import {
  GEMINI_ENV_NAMEN,
  geminiLaufzeitStatus,
} from "../server/lib/intelligence/transport/gemini-status.mjs";
import {
  GEMINI_KLARNAMEN_SYSTEM_ANWEISUNG,
  GEMINI_F9_HILFE_ANWEISUNG,
  erzeugeHttpTransport,
} from "../server/lib/intelligence/transport/http-transport.mjs";
import { erzeugeProduktivesGeminiGateway, geminiGatePruefen } from "../server/lib/intelligence/transport/gemini-server.mjs";
import { erzeugeProduktivenGeminiDispatcher } from "../server/lib/intelligence/transport/gemini-dispatcher.mjs";
import { erzeugeKostenfenster, kostenfensterTransport, istKostenfensterStopp } from "../server/lib/intelligence/limits/kostenfenster.mjs";
import { erzeugeCircuitBreaker, circuitBreakerTransport, istCircuitBreakerStopp, CIRCUIT_BREAKER_STANDARD } from "../server/lib/intelligence/limits/circuit-breaker.mjs";
import { erzeugeSchluesselbund, SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { LIVE_SCHALTER_NAME, freigabeGate } from "../server/lib/intelligence/gateway/anbieter-live.mjs";
import { startstufe } from "../server/lib/intelligence/gateway/router.mjs";
import { funktionEintrag } from "../server/lib/intelligence/positivliste.mjs";
import { MIKRO_JE_EURO } from "../server/lib/intelligence/credits-vorgaben.mjs";
import { faktenquelleErzeugen } from "../server/lib/engine/rechenkern.mjs";
import { leitstandFaktenquelle } from "../server/lib/intelligence/funktionen/leitstand-fakten.mjs";
import { schichtmodellFaktenquelle } from "../server/lib/intelligence/funktionen/schichtmodell-fakten.mjs";
import { personalansatzFaktenquelle } from "../server/lib/intelligence/funktionen/personalansatz-fakten.mjs";
import { rechenkernGegenrechnungErzeugen } from "../server/lib/intelligence/funktionen/rechenkern-gegenrechnung.mjs";
import { vergleichImLauf } from "../server/lib/intelligence/funktionen/aenderungs-kontext.mjs";

const ECHTER_FETCH = globalThis.fetch;
const JETZT_MS = Date.parse("2026-12-27T10:00:00.000Z");
const HEUTE = "2026-12-27";
const VORTAG = "2026-12-26";
const TAG = "2026-12-28";
const AM = "2026-12-01T08:00:00.000Z";

/* Synthetische Testwerte — keine echten Schlüssel oder personenbezogenen Daten. */
const MOCK_KEY = ["p03", "probe", "0000", "0000", "0000"].join("-");
const MOCK_ALIAS_HEX = Array.from({ length: 32 }, (_, i) => ((i * 7 + 3) & 0xff).toString(16).padStart(2, "0")).join("");
const MOCK_MAC_HEX = Array.from({ length: 32 }, (_, i) => ((251 - i * 5) & 0xff).toString(16).padStart(2, "0")).join("");

const ZIEL_FUNKTIONEN = Object.freeze(["F1", "F2", "F3", "F4", "F5", "F6", "F8", "F9", "F10", "F11"]);

const PII_SONDEN = Object.freeze([
  "992101", "992102", "992103", "992177",
  "1982-04-11", "gertrud.birkenthal@klinik-p03.invalid",
  "DE89370400440532013000", "Ahornweg", "Weserland",
  "Bronchitis", "Mutterschutz", "Schwangerschaft", "pers_p03_geheim",
  MOCK_KEY, MOCK_ALIAS_HEX, MOCK_MAC_HEX,
]);
const EIGENE_NAMEN_SONDEN = Object.freeze([
  "Gertrud", "Birkenthal", "Thorsten", "Haselbach", "Marlene", "Kieferstein",
]);

function mockEnv(extra = {}) {
  return {
    [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
    [GEMINI_ENV_NAMEN.schluessel]: MOCK_KEY,
    [GEMINI_ENV_NAMEN.endpunkt]: "gemini_generate",
    [GEMINI_ENV_NAMEN.profil]: "qualitaet",
    [GEMINI_ENV_NAMEN.globalFreigabe]: "ja",
    [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-24",
    [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "70",
    [GEMINI_ENV_NAMEN.verfuegbaresGuthabenEuro]: "111.06",
    [GEMINI_ENV_NAMEN.entwicklungsReserveEuro]: "41.06",
    [GEMINI_ENV_NAMEN.tagesbudgetGesamtEuro]: "5",
    [GEMINI_ENV_NAMEN.projektObergrenzeEuro]: "70",
    [GEMINI_ENV_NAMEN.fensterBudgetEuro]: "2.5",
    [SCHLUESSEL_NAMEN.alias]: MOCK_ALIAS_HEX,
    [SCHLUESSEL_NAMEN.mac]: MOCK_MAC_HEX,
    CENTRIC_KI_MODUS: "an",
    ...extra,
  };
}

function person(id, vorname, nachname, rolle = "mitarbeiter", extra = {}) {
  return {
    id, vorname, nachname,
    kuerzel: `${vorname.slice(0, 2)}${nachname.slice(0, 2)}`.toUpperCase(),
    rolle, bereich: "e1", wochenstunden: 38, teilzeit: false, springer: false,
    imSchichtdienst: rolle === "mitarbeiter", qualifikationen: ["PFK"],
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    ...extra,
  };
}

function bestandP03() {
  const team = Array.from({ length: 6 }, (_, i) => person(
    `t${i + 1}`, `Synthetik${i + 1}`, `Kollege${i + 1}`, "mitarbeiter", { personalnummer: `78010${i}` },
  ));
  const mandant = {
    id: "m-p03", name: "Klinik Weserland", bundesland: "HB", tarif: "enterprise", preisversion: "2026-12-24", anker: "2026-01-05",
    anschrift: { strasse: "Ahornweg 17", ort: "28195 Bremen" },
    zyklus: { tage: ["F", "F", "S", "S", "-", "-", "-"] },
    einheiten: [
      { id: "e1", name: "Station Waldlichtung", versatzTage: 0, pool: false, bedarf: { F: { mo_do: 2, fr: 2, sa: 2, so: 2 }, S: { mo_do: 1, fr: 1, sa: 1, so: 1 } } },
      { id: "e2", name: "Springerpool Nord", versatzTage: 2, pool: true },
    ],
    qualifikationen: [{ id: "PFK", kurz: "PFK", name: "Pflegefachkraft" }],
    dienstarten: [
      { id: "F", kurz: "F", name: "Frühdienst", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } },
      { id: "S", kurz: "S", name: "Spätdienst", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "N", kurz: "N", name: "Nachtdienst", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    ],
    vorgaben: [],
    personen: [
      person("lt", "Gertrud", "Birkenthal", "leitung", {
        imSchichtdienst: false, personalnummer: "992101", geburtsdatum: "1982-04-11",
        email: "gertrud.birkenthal@klinik-p03.invalid", iban: "DE89370400440532013000",
      }),
      person("pl", "Thorsten", "Haselbach", "planer", { imSchichtdienst: false, personalnummer: "992102" }),
      person("br", "Marlene", "Kieferstein", "betriebsrat", { imSchichtdienst: false, personalnummer: "992103" }),
      person("pers_p03_geheim", "Ewald", "Flussufer", "mitarbeiter", {
        personalnummer: "992177", mutterschutz: { gemeldet: true },
      }),
      person("ma2", "Inge", "Moorfeld", "mitarbeiter", { personalnummer: "992188" }),
      ...team,
    ],
    abweichungen: {
      [`pers_p03_geheim|${TAG}`]: "F",
      [`ma2|${VORTAG}`]: "N",
      [`ma2|${TAG}`]: "F",
      [`t1|${TAG}`]: "F",
      [`t2|${TAG}`]: "S",
    },
    abwesenheiten: [{ id: "ab-1", personId: "t3", von: TAG, bis: TAG, art: "krank", grund: "Bronchitis" }],
    krankmeldungen: [{ id: "km-1", personId: "t4", von: TAG, bis: TAG, status: "eingegangen", verlauf: [], notiz: "Schwangerschaft" }],
    anfragen: [], nachrichten: [], notrufe: [],
    einstellungen: {
      ruhezeit: 11, maxFolge: 6, veroeffentlichtBis: "2027-01-31",
      kiSteuerung: {
        betrieb: { an: true, am: AM, vonRolle: "leitung" },
        betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
        funktionen: Object.fromEntries(ZIEL_FUNKTIONEN.map((c) => [c, { an: true, am: AM, vonRolle: "leitung" }])),
      },
    },
  };
  return { version: 9, mandanten: [mandant] };
}

function anfrageFuer(code) {
  const freigabe = startstufe(code) >= 2 ? { creditsFreigabe: 8 } : {};
  switch (code) {
    case "F5": return { funktion: "F5", eingabe: { fremdtext: ["Stichworte: Dienstbesprechung Freitag"] } };
    case "F6": return { funktion: "F6", eingabe: { zeitraum: { von: TAG, bis: TAG }, fremdtext: ["Frage: Wie ist die Besetzung?"] } };
    case "F9": return { funktion: "F9", eingabe: { fremdtext: ["Frage: Wie funktioniert Einstempeln?", "Hilfetext h1: Einstempeln im Dienstplan."] } };
    case "F1": return { funktion: "F1", eingabe: { zeitraum: { von: TAG, bis: TAG } }, bezug: { datum: TAG, personId: "pers_p03_geheim" } };
    case "F2": return { funktion: "F2", eingabe: { zeitraum: { von: TAG, bis: TAG } }, bezug: { datum: TAG, einheitId: "e1" } };
    default: return { funktion: code, eingabe: { zeitraum: { von: HEUTE, bis: TAG } }, ...freigabe };
  }
}

/** Startet einen echten lokalen `node:http`-Server auf `127.0.0.1:0` und liefert die Redirect-`fetchFn`. */
async function starteMockGeminiServer(handler) {
  const anfragen = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const bodyText = Buffer.concat(chunks).toString("utf8");
    const rec = {
      nr: anfragen.length + 1,
      method: req.method,
      path: req.url,
      headers: { ...req.headers },
      bodyText,
      bodyJson: (() => { try { return JSON.parse(bodyText); } catch { return null; } })(),
    };
    anfragen.push(rec);
    await handler(req, res, rec);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const baseLocal = `http://127.0.0.1:${addr.port}`;

  const fetchFn = async (url, init = {}) => {
    const parsed = new URL(String(url));
    expect(parsed.protocol).toBe("https:");
    expect(parsed.hostname).toBe("generativelanguage.googleapis.com");
    expect(parsed.search).toBe("");
    expect(parsed.hash).toBe("");
    expect(init.redirect).toBe("error");
    return ECHTER_FETCH(`${baseLocal}${parsed.pathname}${parsed.search}`, {
      method: init.method,
      headers: init.headers,
      body: init.body,
      redirect: "error",
      signal: init.signal,
    });
  };

  const close = () => new Promise((resolve) => {
    if (typeof server.closeAllConnections === "function") server.closeAllConnections();
    server.close(resolve);
  });
  return { server, baseLocal, anfragen, fetchFn, close };
}

function sendeJson(res, status, payload, extraHeaders = {}) {
  const text = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(text, "utf8"),
    ...extraHeaders,
  });
  res.end(text);
}

function geminiOkPayload(text = "Gepruefter Entwurf ohne erfundene Zahlen.") {
  return {
    candidates: [{
      finishReason: "STOP",
      content: {
        parts: [
          { thought: true, text: "Interner Gedanke nicht ausgeben" },
          { text: JSON.stringify({ text }) },
        ],
      },
    }],
    usageMetadata: {
      promptTokenCount: 140,
      cachedContentTokenCount: 10,
      candidatesTokenCount: 25,
      thoughtsTokenCount: 15,
    },
  };
}

function baueStack(fetchFn, opts = {}) {
  let uhrMs = opts.startZeitMs ?? JETZT_MS;
  const env = mockEnv(opts.envExtra);
  const bestand = bestandP03();
  const vergleichStand = bestandP03();
  vergleichStand.mandanten[0].abweichungen = {};
  const auditEvents = [];
  const schlafenAufrufe = [];
  let letzteSicht = bestand.mandanten[0];
  const kernQ = faktenquelleErzeugen({ heute: () => HEUTE, vergleich: () => vergleichImLauf() || vergleichStand });
  const leitQ = leitstandFaktenquelle(() => HEUTE);
  const schichtQ = schichtmodellFaktenquelle(() => HEUTE);
  const paQ = personalansatzFaktenquelle(() => HEUTE, { imTarif: true });
  const faktenquelle = (a) => {
    letzteSicht = a.sicht;
    if (a.funktion === "F4" || a.funktion === "F11") return leitQ(a);
    if (a.funktion === "F8") return schichtQ(a);
    if (a.funktion === "F10") return paQ(a);
    return kernQ(a);
  };
  const gegenrechnung = rechenkernGegenrechnungErzeugen({
    sichtFuer: () => letzteSicht,
    heute: () => HEUTE,
    vergleich: () => vergleichImLauf() || vergleichStand,
    personalansatz: () => ({ imTarif: true }),
  });

  const gemeinsameOpt = {
    env,
    jetzt: () => uhrMs,
    ladeBestand: async () => structuredClone(bestand),
    schluesselbund: erzeugeSchluesselbund({ env }),
    audit: erzeugeAudit({ senke: (e) => auditEvents.push(e), jetzt: () => uhrMs }),
    tarifFuer: () => "max",
    funktionenFreigegeben: ZIEL_FUNKTIONEN,
    betriebAktiv: () => true,
    mandantIdFuer: () => "m-p03",
    pilotBudgetStore: { get: async () => null, setJSON: async () => {}, list: async () => ({ blobs: [] }) },
    senke: async () => {},
    startStand: { betriebe: {}, gesamt: { tag: HEUTE, credits: 0, kostenTag: 0 } },
    personJeStunde: { leitung: 500, planer: 500, mitarbeiter: 500 },
    personJeTag: { leitung: 1000, planer: 1000, mitarbeiter: 1000 },
    gleicheAnfrageJe10Min: 500,
    faktenquelle,
    gegenrechnung,
    zeiten: { stufeMs: 2_000, deadlineMs: 5_000, maxWiederholungen: 1, minRestMs: 0, ...(opts.zeiten || {}) },
    ...(opts.gesamtHartTagesKostenMikroEuro !== undefined ? { gesamtHartTagesKostenMikroEuro: opts.gesamtHartTagesKostenMikroEuro } : {}),
    ...(opts.gesamtHartMonatsKostenMikroEuro !== undefined ? { gesamtHartMonatsKostenMikroEuro: opts.gesamtHartMonatsKostenMikroEuro } : {}),
    ...(opts.fristMs !== undefined ? { fristMs: opts.fristMs } : {}),
    ...(opts.circuitBreaker !== undefined ? { circuitBreaker: opts.circuitBreaker } : {}),
    schlafen: opts.schlafen || (async (ms) => { schlafenAufrufe.push(ms); }),
    fetchFn,
  };

  const produkt = erzeugeProduktivesGeminiGateway(gemeinsameOpt);
  const dispatcher = erzeugeProduktivenGeminiDispatcher(gemeinsameOpt);
  return {
    produkt,
    dispatcher,
    auditEvents,
    schlafenAufrufe,
    setZeit: (ms) => { uhrMs = ms; },
    getZeit: () => uhrMs,
  };
}

const aktiveServer = [];
afterEach(async () => {
  while (aktiveServer.length) {
    const s = aktiveServer.pop();
    await s.close().catch(() => {});
  }
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.stubEnv(LIVE_SCHALTER_NAME, "aus");
  vi.stubEnv(GEMINI_ENV_NAMEN.globalFreigabe, "aus");
});

describe("P03 · Gemini-HTTP-Adapter & Intelligence-Kern E2E (127.0.0.1:0)", () => {
  it("hält CENTRIC_KI_ANBIETER_LIVE und CENTRIC_GEMINI_GLOBAL_FREIGABE im Standard fail-closed geschlossen", () => {
    const stVertex = geminiLaufzeitStatus({}, () => JETZT_MS);
    expect(stVertex.bereit).toBe(false);
    expect(stVertex.fehlend).toContain("LIVE_SCHALTER_AUS");
    const stDev = geminiLaufzeitStatus({ [GEMINI_ENV_NAMEN.endpunkt]: "gemini_generate" }, () => JETZT_MS);
    expect(stDev.bereit).toBe(false);
    expect(stDev.fehlend).toContain("LIVE_SCHALTER_AUS");
    expect(stDev.fehlend).toContain("EU_RESIDENZ_FEHLT");
    expect(geminiGatePruefen({
      [GEMINI_ENV_NAMEN.endpunkt]: "gemini_generate",
      [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
      [GEMINI_ENV_NAMEN.schluessel]: MOCK_KEY,
      [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-24",
      [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "50",
    }, () => JETZT_MS).offen).toBe(false);
    expect(erzeugeProduktivesGeminiGateway({ env: {} })).toBeNull();
    expect(erzeugeProduktivenGeminiDispatcher({ env: {} })).toBeNull();
  });

  it("F1–F6 & F8–F11 E2E gegen node:http-Mock: gültiges JSON, store:false, Thought-Filter & 0 PII-Lecks", async () => {
    const mock = await starteMockGeminiServer(async (_req, res) => {
      sendeJson(res, 200, geminiOkPayload());
    });
    aktiveServer.push(mock);

    const stack = baueStack(mock.fetchFn);
    expect(stack.dispatcher.status().bereit).toBe(true);
    const sitzLt = { rolle: "leitung", person: "lt", bestand: "raum-p03", betrieb: 0 };

    for (const code of ZIEL_FUNKTIONEN) {
      const vor = mock.anfragen.length;
      const ziel = code === "F9" ? stack.produkt.hilfeGateway() : stack.produkt.gateway;
      const ergebnis = await ziel.ausfuehren(sitzLt, anfrageFuer(code));
      expect(ergebnis.status, code).toBe("fertig");
      expect(JSON.stringify(ergebnis), code).not.toContain("Interner Gedanke");
      expect(mock.anfragen, code).toHaveLength(vor + 1);

      const req = mock.anfragen[vor];
      const erwartetesModell = startstufe(code) === 2 ? "gemini-4-neon" : "gemini-3.5-flash-lite";
      expect(req.method, code).toBe("POST");
      expect(req.path, code).toBe(`/v1beta/models/${erwartetesModell}:generateContent`);
      expect(req.headers["x-goog-api-key"], code).toBe(MOCK_KEY);
      expect(req.path.includes(MOCK_KEY), code).toBe(false);
      expect(Object.hasOwn(req.bodyJson, "store"), `${code} ohne store`).toBe(false);
      expect(req.bodyJson.systemInstruction.parts[0].text, code).toBe(
        code === "F9" ? GEMINI_KLARNAMEN_SYSTEM_ANWEISUNG + GEMINI_F9_HILFE_ANWEISUNG : GEMINI_KLARNAMEN_SYSTEM_ANWEISUNG,
      );
      expect(req.bodyJson.generationConfig.responseMimeType, code).toBe("application/json");

      for (const sonde of PII_SONDEN) {
        expect(req.bodyText, `${code} PII-Leck: ${sonde}`).not.toContain(sonde);
      }
      const eintrag = funktionEintrag(code);
      if (!eintrag.personenbezug) {
        for (const name of EIGENE_NAMEN_SONDEN) {
          expect(req.bodyText, `${code} unerwarteter Personen-/Einheitsname: ${name}`).not.toContain(name);
        }
      }
      expect(req.bodyText, `${code} keine P_-Aliase im KN-1-Pfad`).not.toMatch(/\bP_[BCDFGHJKLMNPQRSTVWXZ]{8}\b/);
      const inner = JSON.parse(req.bodyJson.contents[0].parts[0].text);
      if (!eintrag.personenbezug) {
        for (const fakt of inner.paket.fakten) {
          expect(String(fakt.alias || ""), `${code} kein P_-Alias`).not.toMatch(/^P_/);
        }
      }
    }

    const dispRes = await stack.dispatcher.ausfuehren({
      funktion: "F5",
      sitzung: sitzLt,
      anfrage: { funktion: "F5", eingabe: { fremdtext: ["Stichworte: Dispatcher Pruefung"] } },
      deterministischerRueckfall: () => ({ lokal: "F5" }),
    });
    expect(dispRes).toMatchObject({ ok: true, modus: "gemini_gateway" });
    expect(dispRes.ergebnis.status).toBe("fertig");

    expect(stack.produkt.laufzeit.kostenfenster.stand().belegtMikroEuro).toBeGreaterThan(0);
    expect(stack.produkt.laufzeit.circuitBreaker.stand().zustand).toBe("geschlossen");
  });

  it("429 Retry-After: wartet nach Server-Header und liefert Erfolg beim 2. Versuch; dauerhaftes 429 fällt zurück", async () => {
    let modus = "einmal_429";
    const mock = await starteMockGeminiServer(async (_req, res, rec) => {
      if (modus === "einmal_429" && rec.nr === 1) {
        sendeJson(res, 429, { error: "rate_limited" }, { "retry-after": "1" });
        return;
      }
      if (modus === "immer_429") {
        sendeJson(res, 429, { error: "rate_limited" }, { "retry-after": "1" });
        return;
      }
      sendeJson(res, 200, geminiOkPayload());
    });
    aktiveServer.push(mock);

    const stack = baueStack(mock.fetchFn, { zeiten: { maxWiederholungen: 1, deadlineMs: 5_000, minRestMs: 0 } });
    const sitzLt = { rolle: "leitung", person: "lt", bestand: "raum-p03", betrieb: 0 };

    const erfolg = await stack.produkt.gateway.ausfuehren(sitzLt, anfrageFuer("F5"));
    expect(erfolg.status).toBe("fertig");
    expect(mock.anfragen).toHaveLength(2);
    expect(stack.schlafenAufrufe).toEqual([1000]);
    expect(stack.produkt.laufzeit.circuitBreaker.stand().fehlerInFolge).toBe(0);

    modus = "immer_429";
    const rueckfall = await stack.produkt.gateway.ausfuehren(sitzLt, {
      funktion: "F5", eingabe: { fremdtext: ["Stichworte: Andere Info"] },
    });
    expect(rueckfall.status).toBe("rueckfall");
    expect(rueckfall.rueckfall.code).toBe("KI_ANBIETER");
    expect(mock.anfragen).toHaveLength(4);
    expect(JSON.stringify(rueckfall)).not.toContain(MOCK_KEY);
  });

  it("500 Fallback & Circuit-Breaker: öffnet nach Schwelle (0 HTTP, 0 Fenster-/Limits-Verbrauch), Half-Open-Probe schließt wieder", async () => {
    let kaputt = true;
    const mock = await starteMockGeminiServer(async (_req, res) => {
      if (kaputt) {
        sendeJson(res, 500, { error: `internal ${MOCK_KEY}` });
        return;
      }
      sendeJson(res, 200, geminiOkPayload());
    });
    aktiveServer.push(mock);

    const stack = baueStack(mock.fetchFn, {
      zeiten: { maxWiederholungen: 0, stufeMs: 2_000, deadlineMs: 5_000, minRestMs: 0 },
      circuitBreaker: { schwelle: 2, abkuehlungMs: 30_000, maxAbkuehlungMs: 60_000 },
    });
    const sitzLt = { rolle: "leitung", person: "lt", bestand: "raum-p03", betrieb: 0 };

    const r1 = await stack.produkt.gateway.ausfuehren(sitzLt, anfrageFuer("F5"));
    expect(r1.status).toBe("rueckfall");
    expect(r1.rueckfall.code).toBe("KI_ANBIETER");
    expect(stack.produkt.laufzeit.circuitBreaker.stand().zustand).toBe("geschlossen");
    expect(stack.produkt.laufzeit.circuitBreaker.stand().fehlerInFolge).toBe(1);

    const r2 = await stack.produkt.gateway.ausfuehren(sitzLt, {
      funktion: "F5", eingabe: { fremdtext: ["Stichworte: Zweiter Ausfall"] },
    });
    expect(r2.status).toBe("rueckfall");
    expect(mock.anfragen).toHaveLength(2);
    expect(stack.produkt.laufzeit.circuitBreaker.stand().zustand).toBe("offen");

    const fensterVor = stack.produkt.laufzeit.kostenfenster.stand().belegtMikroEuro;
    const limitsVor = stack.produkt.limits.stand("raum-p03|0").budget.verbrauchtMikroEuro;
    const r3 = await stack.produkt.gateway.ausfuehren(sitzLt, {
      funktion: "F5", eingabe: { fremdtext: ["Stichworte: Bei offenem Breaker"] },
    });
    expect(r3.status).toBe("rueckfall");
    expect(mock.anfragen).toHaveLength(2);
    expect(stack.produkt.laufzeit.kostenfenster.stand().belegtMikroEuro).toBe(fensterVor);
    expect(stack.produkt.limits.stand("raum-p03|0").budget.verbrauchtMikroEuro).toBe(limitsVor);
    expect(JSON.stringify([r1, r2, r3])).not.toContain(MOCK_KEY);

    // Nach Ablauf der Abkühlzeit: genau 1 Half-Open-Probe schließt den Breaker wieder.
    kaputt = false;
    stack.setZeit(stack.getZeit() + 30_001);
    const r4 = await stack.produkt.gateway.ausfuehren(sitzLt, {
      funktion: "F5", eingabe: { fremdtext: ["Stichworte: Erholung"] },
    });
    expect(r4.status).toBe("fertig");
    expect(mock.anfragen).toHaveLength(3);
    expect(stack.produkt.laufzeit.circuitBreaker.stand()).toMatchObject({ zustand: "geschlossen", fehlerInFolge: 0 });
  });

  it("Timeout-Fallback: langsamer Mock-Server wird via AbortController abgebrochen → KI_ZEIT ohne Retry", async () => {
    const mock = await starteMockGeminiServer(async (req, res) => {
      const timer = setTimeout(() => {
        if (!res.writableEnded) sendeJson(res, 200, geminiOkPayload("Zu spaet."));
      }, 600);
      req.on("close", () => clearTimeout(timer));
    });
    aktiveServer.push(mock);

    const stack = baueStack(mock.fetchFn, {
      fristMs: 80,
      zeiten: { stufeMs: 2_000, deadlineMs: 3_000, maxWiederholungen: 2, minRestMs: 0 },
    });
    const res = await stack.dispatcher.ausfuehren({
      funktion: "F5",
      sitzung: { rolle: "leitung", person: "lt", bestand: "raum-p03", betrieb: 0 },
      anfrage: anfrageFuer("F5"),
      deterministischerRueckfall: () => ({ lokal: true }),
    });
    expect(res.ok).toBe(true);
    expect(res.ergebnis.status).toBe("rueckfall");
    expect(res.ergebnis.rueckfall.code).toBe("KI_ZEIT");
    expect(mock.anfragen).toHaveLength(1);

    // P1: Versuch-Timeout (stufeMs < fristMs) trippt den Breaker und öffnet ihn aus halb_offen wieder.
    const stufeStack = baueStack(mock.fetchFn, {
      fristMs: 2_000,
      zeiten: { stufeMs: 60, deadlineMs: 1_000, maxWiederholungen: 0, minRestMs: 0 },
      circuitBreaker: { schwelle: 1, abkuehlungMs: 30_000, maxAbkuehlungMs: 120_000 },
    });
    const sitzLt = { rolle: "leitung", person: "lt", bestand: "raum-p03", betrieb: 0 };
    const t1 = await stufeStack.produkt.gateway.ausfuehren(sitzLt, anfrageFuer("F5"));
    expect(t1.status).toBe("rueckfall");
    expect(t1.rueckfall.code).toBe("KI_ZEIT");
    expect(stufeStack.produkt.laufzeit.circuitBreaker.stand()).toMatchObject({ zustand: "offen", fehlerInFolge: 1 });

    // Nach Abkühlung: Probe läuft wieder in stufeMs-Timeout → erneut offen.
    stufeStack.setZeit(stufeStack.getZeit() + 30_001);
    const t2 = await stufeStack.produkt.gateway.ausfuehren(sitzLt, {
      funktion: "F5", eingabe: { fremdtext: ["Stichworte: Zweiter Stufen-Timeout"] },
    });
    expect(t2.status).toBe("rueckfall");
    expect(t2.rueckfall.code).toBe("KI_ZEIT");
    expect(stufeStack.produkt.laufzeit.circuitBreaker.stand()).toMatchObject({ zustand: "offen", fehlerInFolge: 2 });
  });

  it("Budget-Cap-Stopp (10-Min-Fenster, Tag, Monat): 0 HTTP-Aufrufe, 0 Limits-Verbrauch, Breaker bleibt geschlossen", async () => {
    const mock = await starteMockGeminiServer(async (_req, res) => {
      sendeJson(res, 200, geminiOkPayload());
    });
    aktiveServer.push(mock);

    const sitzLt = { rolle: "leitung", person: "lt", bestand: "raum-p03", betrieb: 0 };

    // 1. 10-Min-Kostenfenster zu eng (0,01 €): 0 HTTP, 0 Limits-Budgetverbrauch, Breaker bleibt geschlossen.
    const fensterStack = baueStack(mock.fetchFn, {
      envExtra: { [GEMINI_ENV_NAMEN.fensterBudgetEuro]: "0.01" },
      zeiten: { maxWiederholungen: 2 },
    });
    const rFenster = await fensterStack.produkt.gateway.ausfuehren(sitzLt, anfrageFuer("F3"));
    expect(rFenster.status).toBe("rueckfall");
    expect(rFenster.rueckfall.code).toBe("KI_ANBIETER");
    expect(mock.anfragen).toHaveLength(0);
    expect(fensterStack.schlafenAufrufe).toEqual([]);
    expect(fensterStack.produkt.limits.stand("raum-p03|0").budget.verbrauchtMikroEuro).toBe(0);
    expect(fensterStack.produkt.laufzeit.circuitBreaker.stand()).toMatchObject({ zustand: "geschlossen", fehlerInFolge: 0 });

    // 2. Tages-Kostendach erschöpft: Gateway sperrt mit KI_KONTINGENT vor dem Transport.
    const tagStack = baueStack(mock.fetchFn, {
      envExtra: { [GEMINI_ENV_NAMEN.tagesbudgetGesamtEuro]: "0.01" },
    });
    const rTag = await tagStack.dispatcher.ausfuehren({
      funktion: "F5",
      sitzung: sitzLt,
      anfrage: anfrageFuer("F5"),
      deterministischerRueckfall: () => ({ lokal: "tag" }),
    });
    expect(rTag).toMatchObject({ ok: true, modus: "deterministisch_rueckfall", grund: "KI_KONTINGENT" });
    expect(mock.anfragen).toHaveLength(0);

    // 3. Monatsdeckel isoliert prüfen (Tagesbudget > Monatsbudget): KI_KONTINGENT mit grund gesamt_hart_monat, 0 HTTP.
    const monatStack = baueStack(mock.fetchFn, {
      gesamtHartTagesKostenMikroEuro: 10 * MIKRO_JE_EURO,
      gesamtHartMonatsKostenMikroEuro: 100,
    });
    const rMonat = await monatStack.dispatcher.ausfuehren({
      funktion: "F5",
      sitzung: sitzLt,
      anfrage: anfrageFuer("F5"),
      deterministischerRueckfall: () => ({ lokal: "monat" }),
    });
    expect(rMonat).toMatchObject({ ok: true, modus: "deterministisch_rueckfall", grund: "KI_KONTINGENT" });
    expect(monatStack.auditEvents.some((e) => e.art === "ki.abgelehnt" && e.grund === "gesamt_hart_monat")).toBe(true);
    expect(mock.anfragen).toHaveLength(0);
    expect(MIKRO_JE_EURO).toBe(1_000_000);
  });

  it("Framing-Härtung: CR/LF im Key (401), ungültiges Modell (400), JSON-Array (422) und lokaler 429 trippt Breaker nicht", async () => {
    const mock = await starteMockGeminiServer(async (_req, res) => {
      sendeJson(res, 200, {
        candidates: [{ finishReason: "STOP", content: { parts: [{ text: "[1,2,3]" }] } }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
      });
    });
    aktiveServer.push(mock);

    const transport = erzeugeHttpTransport({
      basisUrl: "https://generativelanguage.googleapis.com/v1beta",
      protokoll: "gemini_generate",
      fetchFn: mock.fetchFn,
    });
    expect(await transport({ modell: "gemini-3.5-flash-lite", maxAusgabeTokens: 50, schluessel: `${MOCK_KEY}\r\nX-Inject: 1` })).toEqual({ status: 401 });
    expect(await transport({ modell: "gemini-3.5-flash-lite", maxAusgabeTokens: 50, schluessel: `  ${MOCK_KEY}\r\n` })).toEqual({ status: 401 });
    expect(await transport({ modell: "gemini-3.5-flash-lite", maxAusgabeTokens: 50, schluessel: `\t${MOCK_KEY}` })).toEqual({ status: 401 });
    expect(await transport({ modell: "../evil", maxAusgabeTokens: 50, schluessel: MOCK_KEY })).toEqual({ status: 400 });
    expect(mock.anfragen).toHaveLength(0);
    expect(await transport({ modell: "gemini-3.5-flash-lite", maxAusgabeTokens: 50, schluessel: MOCK_KEY })).toEqual({ status: 422 });
    expect(mock.anfragen).toHaveLength(1);

    const fenster = erzeugeKostenfenster({ budgetMikroEuro: 10, jetzt: () => JETZT_MS });
    const breaker = erzeugeCircuitBreaker({ schwelle: 1, abkuehlungMs: 10_000, jetzt: () => JETZT_MS });
    const innen = kostenfensterTransport(async () => ({ status: 200, daten: { ausgabe: { text: "x" }, nutzung: { eingabeToken: 1, ausgabeToken: 1 } } }), {
      fenster,
      kostenMax: () => 100,
      kostenIst: () => 1,
    });
    const ummantelt = circuitBreakerTransport(innen, { breaker, istLokaleSperre: istKostenfensterStopp });
    const stoppRes = await ummantelt({});
    expect(stoppRes).toEqual({ status: 429 });
    expect(istKostenfensterStopp(stoppRes)).toBe(true);
    expect(istCircuitBreakerStopp(stoppRes)).toBe(false);
    expect(breaker.stand()).toMatchObject({ zustand: "geschlossen", fehlerInFolge: 0 });

    // Externes AbortSignal (z. B. Notschalter/BR-Pause) darf den Upstream-Breaker nicht öffnen.
    const abortCtrl = new AbortController();
    const abbruchTransport = circuitBreakerTransport(async () => {
      abortCtrl.abort();
      return { status: 408 };
    }, { breaker });
    expect(await abbruchTransport({ signal: abortCtrl.signal })).toEqual({ status: 408 });
    expect(breaker.stand()).toMatchObject({ zustand: "geschlossen", fehlerInFolge: 0 });
  });

  it("Circuit-Breaker-Invarianten: Standardwerte, Epochen-Schutz, parallele halb_offen-Probe, Retry-After-Deckel, 429-Status & Uhr-Sperre", async () => {
    expect(CIRCUIT_BREAKER_STANDARD).toEqual({ schwelle: 5, abkuehlungMs: 30_000, maxAbkuehlungMs: 120_000 });

    // Retry-After-Deckel + 429-Status bei durch 429 geöffnetem Breaker.
    let zeit = JETZT_MS;
    const b429 = erzeugeCircuitBreaker({ schwelle: 1, abkuehlungMs: 10_000, maxAbkuehlungMs: 25_000, jetzt: () => zeit });
    const t429 = circuitBreakerTransport(async () => ({ status: 429, retryAfterMs: 60_000 }), { breaker: b429 });
    expect((await t429({})).status).toBe(429);
    expect(b429.stand()).toMatchObject({ zustand: "offen", geoeffnetDurchStatus: 429, offenBisMs: zeit + 25_000 });
    const blockiert = await t429({});
    expect(blockiert).toEqual({ status: 429 });
    expect(istCircuitBreakerStopp(blockiert)).toBe(true);

    // Parallele halb_offen-Aufrufe: genau 1 Probe erreicht innen; zweiter Aufrufer bekommt sofort 429.
    zeit += 25_001;
    let loeseProbe;
    let innenAufrufe = 0;
    const tProbe = circuitBreakerTransport(async () => {
      innenAufrufe += 1;
      await new Promise((resolve) => { loeseProbe = resolve; });
      return { status: 200 };
    }, { breaker: b429 });
    const p1 = tProbe({});
    const p2 = await tProbe({});
    expect(innenAufrufe).toBe(1);
    expect(p2).toEqual({ status: 429 });
    expect(istCircuitBreakerStopp(p2)).toBe(true);
    loeseProbe();
    expect((await p1).status).toBe(200);
    expect(b429.stand()).toMatchObject({ zustand: "geschlossen", fehlerInFolge: 0, probeLaeuft: false });

    // Epochen-Schutz: verspätete Altantwort aus vorangegangener Epoche überschreibt offenen Zustand nicht.
    let zeitE = JETZT_MS;
    const bE = erzeugeCircuitBreaker({ schwelle: 1, abkuehlungMs: 10_000, maxAbkuehlungMs: 30_000, jetzt: () => zeitE });
    let loeseAlt;
    const alt = bE.erlaube();
    const verspaetet = new Promise((resolve) => { loeseAlt = resolve; });
    const neu = bE.erlaube();
    bE.erfassen({ status: 500, probe: neu.probe, epoche: neu.epoche });
    expect(bE.stand().zustand).toBe("offen");
    loeseAlt();
    await verspaetet;
    bE.erfassen({ status: 200, probe: alt.probe, epoche: alt.epoche });
    expect(bE.stand().zustand).toBe("offen");

    // Nicht-ganzzahliger Status zählt als Ausfall; werfendes istLokaleSperre blockiert probeLaeuft nicht.
    const bP3 = erzeugeCircuitBreaker({ schwelle: 1, abkuehlungMs: 5_000, maxAbkuehlungMs: 10_000, jetzt: () => zeitE });
    const tP3 = circuitBreakerTransport(async () => ({ status: undefined }), {
      breaker: bP3,
      istLokaleSperre: () => { throw new Error("defekt"); },
    });
    await tP3({});
    expect(bP3.stand()).toMatchObject({ zustand: "offen", probeLaeuft: false, geoeffnetDurchStatus: 503 });

    // Uhr-Rücklauf löst dauerhafte uhrSperre aus (fail-closed 503).
    zeitE -= 1;
    const gesperrt = await tP3({});
    expect(gesperrt).toEqual({ status: 503 });
    expect(istCircuitBreakerStopp(gesperrt)).toBe(true);
    expect(bP3.stand().uhrSperre).toBe(true);
  });

  it("gleicht AVV-Datumsprüfung in freigabeGate exakt an Europe/Berlin (CET/CEST) wie geminiLaufzeitStatus an", () => {
    const faelle = [
      // CET (+1h): UTC 2026-12-27 23:30 ist in Europe/Berlin bereits 2026-12-28
      { name: "CET-heute", zeit: "2026-12-27T23:30:00.000Z", datum: "2026-12-28", erwartet: true },
      { name: "CET-morgen", zeit: "2026-12-27T23:30:00.000Z", datum: "2026-12-29", erwartet: false },
      // CEST (+2h): UTC 2026-07-15 22:30 ist in Europe/Berlin bereits 2026-07-16
      { name: "CEST-heute", zeit: "2026-07-15T22:30:00.000Z", datum: "2026-07-16", erwartet: true },
      { name: "CEST-morgen", zeit: "2026-07-15T22:30:00.000Z", datum: "2026-07-17", erwartet: false },
    ];
    for (const f of faelle) {
      const uhr = () => Date.parse(f.zeit);
      const gate = freigabeGate({ freigabe: true, monatsbudget: 70, avv: { status: "bestaetigt", datum: f.datum } }, uhr);
      const status = geminiLaufzeitStatus(mockEnv({ [GEMINI_ENV_NAMEN.avvDatum]: f.datum }), uhr);
      expect(gate.avv, f.name).toBe(f.erwartet);
      expect(gate.offen, f.name).toBe(f.erwartet);
      expect(status.fehlend.includes("AVV_DATUM_FEHLT"), f.name).toBe(!f.erwartet);
    }
  });
});
