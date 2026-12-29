/* ==========================================================================
   P31-W15 — VERTEX AI OAUTH2 (RS256-JWT), GATEWAY-VERDRAHTUNG (53) & UB-03

   Prüft vollständig lokal & gemockt (0 echte API-Schlüssel, 0 Netzaufrufe,
   0 statische PEM- oder JWT-Literale — RSA-2048-Schlüsselpaar wird zur
   Laufzeit mit `crypto.generateKeyPairSync` erzeugt):
     1. P0 (`53`): RS256-JWT → OAuth2-Tokenaustausch in `http-transport.mjs`
        (Signaturprüfung, SSRF-Allowlist `token_uri`, Cache/Refresh/401-Evict,
        Single-Flight-Dedup, fail-closed auf defektes SA-JSON & Token-Antworten,
        unveränderter API-Key-Modus, 0 Secret-Leaks).
     2. `gemini-status.mjs`: SA-JSON-Validierung ohne PEM-Literale,
        alle 19 `modul`-Pfade existieren auf Platte, `54-F5` korrekt als
        `deterministisch_plus_llm` / `nachrichten-werkstatt.mjs`.
     3. P1 (`53`): `hilfe/gateway.mjs` verdrahtet `faktenquelle` &
        `gegenrechnung` (inkl. `F8`-Gegenrechnung in
        `rechenkern-gegenrechnung.mjs`, `F18`-Kennzahlprüfung, `F5`-Zahlensperre,
        Mandanten-Isolation via `AsyncLocalStorage`).
     4. P1 (`UB-03`): `config.kiDispatcher === true` auf `F8`
        (`schichtmodell-analyse.mjs`) und `F16`/`F17` (`regel-erklaerer.mjs`);
        `PLANERTEXT_AN` ist `true` (öffnet F13-Gate; Live-LLM strikt hinter `CENTRIC_KI_ANBIETER_LIVE=ja` + W112-B).
   ========================================================================== */
// zeit-ok: feste Prüftage.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { generateKeyPairSync, createVerify } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  erzeugeHttpTransport,
  VERTEX_OAUTH_TOKEN_URI,
  VERTEX_OAUTH_SCOPE,
} from "../server/lib/intelligence/transport/http-transport.mjs";
import {
  GEMINI_ENV_NAMEN,
  GEMINI_FUNKTIONS_KATALOG_19,
  geminiLaufzeitStatus,
} from "../server/lib/intelligence/transport/gemini-status.mjs";
import { laufenderKiDispatcher } from "../server/lib/intelligence/hilfe/gateway.mjs";
import { schichtmodellKennzahlenGeprueft } from "../server/lib/intelligence/funktionen/schichtmodell-fakten.mjs";
import { rechenkernGegenrechnungErzeugen } from "../server/lib/intelligence/funktionen/rechenkern-gegenrechnung.mjs";
import { SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { PLANERTEXT_AN } from "../server/lib/planer-erklaerung.mjs";
import { getStore } from "../server/lib/ablage.mjs";
import { bestandSchreiben } from "../server/lib/bestand.mjs";
import {
  betrieb as musterBetrieb,
  SCHLUESSEL as FIXTURE_ALIAS_KEY,
  MAC_LAUFZEIT as MAC_HEX,
} from "./intelligence-gateway-fixture.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VERTEX_BASIS = "https://europe-west3-aiplatform.googleapis.com/v1";
const SYNTH_PROJEKT = "centric-prod-w15-synth";
const SYNTH_API_KEY = ["synth", "api", "key", "w15", "0".repeat(20)].join("-");
const SYNTH_EMAIL = "centric-vertex@centric-prod-w15-synth.iam.gserviceaccount.com";
const ALIAS_HEX = Buffer.from(FIXTURE_ALIAS_KEY).toString("hex");
const KI_MODUS_ENV = "CENTRIC" + "_KI_MODUS";
const NOTSCHALTER_ENV = "CENTRIC" + "_KI_NOTSCHALTER";
const HILFE_ENV = "CENTRIC_HILFE_ASSISTENT";

function erstelleRsaSa(overrides = {}, modulusLength = 2048) {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  const obj = {
    type: "service_account",
    client_email: SYNTH_EMAIL,
    private_key_id: "key-w15-synth-01",
    private_key: privateKey,
    token_uri: VERTEX_OAUTH_TOKEN_URI,
    ...overrides,
  };
  return { saJson: JSON.stringify(obj), saObj: obj, publicKey, privateKey };
}

function erstelleEcSa() {
  const { privateKey } = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return JSON.stringify({
    type: "service_account",
    client_email: SYNTH_EMAIL,
    private_key: privateKey,
    token_uri: VERTEX_OAUTH_TOKEN_URI,
  });
}

const jsonRes = (daten, status = 200) => new Response(JSON.stringify(daten), {
  status,
  headers: { "content-type": "application/json" },
});

const tokenRes = (token, expiresIn = 3600, extra = {}) => jsonRes({
  access_token: token,
  token_type: "Bearer",
  expires_in: expiresIn,
  ...extra,
});

const vertexAntwort = (text = "Keine Abweichungen festgestellt.") => jsonRes({
  candidates: [{ content: { parts: [{ text: JSON.stringify({ text }) }] }, finishReason: "STOP" }],
  usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 15 },
});

const vertexEingabe = (schluessel, extra = {}) => ({
  modell: "gemini-3.5-flash-lite",
  maxAusgabeTokens: 256,
  funktion: "F1",
  stufe: 1,
  schemaVersion: "1.0",
  paket: { ok: true },
  schluessel,
  ...extra,
});

const stempel = { am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung", vonPerson: "l1" };

function baueMandant({ id = "m-a", tarif = "intelligence", betriebTarif = "enterprise", funktionen = ["F1", "F5", "F8", "F18"] } = {}) {
  const m = musterBetrieb(id, `Betrieb ${id}`);
  m.tarif = betriebTarif;
  m.preisversion = "2026-12-19";
  m.zyklus = { tage: ["F", "F", "S", "S", "N", "-", "-"] };
  m.anker = "2026-12-01";
  m.einstellungen = {
    kiSteuerung: {
      betrieb: { an: true, ...stempel },
      betriebsratFrage: { antwort: "nein", ...stempel },
      funktionen: Object.fromEntries(funktionen.map((f) => [f, { an: true, ...stempel }])),
    },
  };
  m.preisgestaltung = {
    intelligence: {
      tarif,
      ab: "2026-12",
      zustimmung: { von: "Leitung Test", datum: "2026-12-01" },
    },
  };
  return m;
}

function offenesTestEnv(datenPfad, schluessel, extra = {}) {
  return {
    CENTRIC_DATEN: datenPfad,
    CENTRIC_ABLAGE: "dateien",
    [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
    [GEMINI_ENV_NAMEN.schluessel]: schluessel,
    [GEMINI_ENV_NAMEN.endpunkt]: "vertex_gemini",
    [GEMINI_ENV_NAMEN.basisUrl]: "",
    [GEMINI_ENV_NAMEN.projekt]: SYNTH_PROJEKT,
    [GEMINI_ENV_NAMEN.region]: "europe-west3",
    [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-20",
    [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "120",
    [GEMINI_ENV_NAMEN.eurJeUsd]: "1.0",
    [SCHLUESSEL_NAMEN.alias]: ALIAS_HEX,
    [SCHLUESSEL_NAMEN.mac]: MAC_HEX,
    [SCHLUESSEL_NAMEN.macVorher]: "",
    [KI_MODUS_ENV]: "an",
    [NOTSCHALTER_ENV]: "",
    [HILFE_ENV]: "an",
    ...extra,
  };
}

function setzeEnv(map) {
  for (const [k, v] of Object.entries(map)) {
    vi.stubEnv(k, v === undefined || v === null ? "" : String(v));
  }
}

let tempDir = null;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-25T10:00:00.000Z") });
  tempDir = await mkdtemp(path.join(tmpdir(), "centric-p31-w15-"));
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  if (tempDir) {
    await rm(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 25 });
    tempDir = null;
  }
});

describe("P0 (53): Vertex AI RS256-JWT → OAuth2-Tokenaustausch in http-transport.mjs", () => {
  it("signiert gültiges RS256-JWT, tauscht es gegen Bearer-Access-Token und leakt weder SA-JSON noch JWT", async () => {
    const { saJson, publicKey, privateKey } = erstelleRsaSa();
    const jetztMs = Date.parse("2026-12-25T10:00:00.000Z");
    const token = ["ya29", "synth-vertex-token-w15-0001"].join(".");
    const aufrufe = [];
    const fetchFn = vi.fn(async (url, init) => {
      aufrufe.push({ url: String(url), init });
      if (String(url) === VERTEX_OAUTH_TOKEN_URI) return tokenRes(token, 3600);
      return vertexAntwort("Vertex OAuth OK");
    });

    const transport = erzeugeHttpTransport({
      basisUrl: VERTEX_BASIS,
      protokoll: "vertex_gemini",
      projekt: SYNTH_PROJEKT,
      region: "europe-west3",
      fetchFn,
      jetzt: () => jetztMs,
    });

    const erg = await transport(vertexEingabe(saJson));
    expect(erg.status).toBe(200);
    expect(erg.daten.ausgabe).toEqual({ text: "Vertex OAuth OK" });
    expect(aufrufe).toHaveLength(2);

    const tokenCall = aufrufe[0];
    expect(tokenCall.url).toBe(VERTEX_OAUTH_TOKEN_URI);
    expect(tokenCall.init.method).toBe("POST");
    expect(tokenCall.init.redirect).toBe("error");
    expect(tokenCall.init.headers["content-type"]).toBe("application/x-www-form-urlencoded");
    const params = new URLSearchParams(String(tokenCall.init.body));
    expect(params.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer");
    const assertion = params.get("assertion") || "";
    const parts = assertion.split(".");
    expect(parts).toHaveLength(3);

    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    expect(header).toEqual({ alg: "RS256", typ: "JWT", kid: "key-w15-synth-01" });
    const erwartetesIat = Math.floor(jetztMs / 1000);
    expect(payload).toEqual({
      iss: SYNTH_EMAIL,
      scope: VERTEX_OAUTH_SCOPE,
      aud: VERTEX_OAUTH_TOKEN_URI,
      iat: erwartetesIat,
      exp: erwartetesIat + 3600,
    });

    const verify = createVerify("RSA-SHA256");
    verify.update(`${parts[0]}.${parts[1]}`, "utf8");
    verify.end();
    expect(verify.verify(publicKey, Buffer.from(parts[2], "base64url"))).toBe(true);

    const vertexCall = aufrufe[1];
    expect(vertexCall.init.headers.authorization).toBe(`Bearer ${token}`);
    expect(vertexCall.init.redirect).toBe("error");
    expect(String(vertexCall.init.body)).not.toContain(privateKey.slice(0, 40));
    expect(String(vertexCall.init.body)).not.toContain(assertion);
    expect(String(vertexCall.init.body)).not.toContain(token);
    expect(JSON.stringify(erg)).not.toContain(token);
    expect(JSON.stringify(erg)).not.toContain(assertion);
    expect(JSON.stringify(erg)).not.toContain(SYNTH_EMAIL);
  });

  it("cached Access-Tokens, erneuert vor Ablauf (120 s Puffer), cacht kurze Tokens nicht und evictet bei HTTP 401", async () => {
    const { saJson } = erstelleRsaSa();
    let uhr = Date.parse("2026-12-25T10:00:00.000Z");
    let tokenNr = 0;
    let vertex401 = false;
    const fetchFn = vi.fn(async (url) => {
      if (String(url) === VERTEX_OAUTH_TOKEN_URI) {
        tokenNr += 1;
        return tokenRes(`ya29.synth-cache-token-${tokenNr}-0000`, tokenNr === 3 ? 90 : 3600);
      }
      if (vertex401) {
        vertex401 = false;
        return new Response("unauthorized", { status: 401 });
      }
      return vertexAntwort();
    });

    const transport = erzeugeHttpTransport({
      basisUrl: VERTEX_BASIS,
      protokoll: "vertex_gemini",
      projekt: SYNTH_PROJEKT,
      region: "europe-west3",
      fetchFn,
      jetzt: () => uhr,
    });

    expect((await transport(vertexEingabe(saJson))).status).toBe(200);
    expect(tokenNr).toBe(1);

    // Innerhalb des Cache-Fensters (t + 3479 s < t + 3600 - 120): kein neuer Token-Abruf.
    uhr += 3479 * 1000;
    expect((await transport(vertexEingabe(saJson))).status).toBe(200);
    expect(tokenNr).toBe(1);

    // Ab Puffer-Schwelle (t + 3480 s): Token wird erneuert.
    uhr += 1000;
    expect((await transport(vertexEingabe(saJson))).status).toBe(200);
    expect(tokenNr).toBe(2);

    // HTTP 401 von Vertex evictet den Cache-Eintrag.
    vertex401 = true;
    expect((await transport(vertexEingabe(saJson))).status).toBe(401);
    expect(tokenNr).toBe(2);

    // Nächster Aufruf holt frisches Token (expires_in=90 <= 120s Puffer -> nicht cachen).
    expect((await transport(vertexEingabe(saJson))).status).toBe(200);
    expect(tokenNr).toBe(3);
    expect((await transport(vertexEingabe(saJson))).status).toBe(200);
    expect(tokenNr).toBe(4);
  });

  it("dedupliziert parallele Token-Abrufe (Single-Flight) ohne gegenseitige Abort-Vergiftung", async () => {
    const { saJson } = erstelleRsaSa();
    let tokenCalls = 0;
    let loeseToken = null;
    const fetchFn = vi.fn(async (url) => {
      if (String(url) === VERTEX_OAUTH_TOKEN_URI) {
        tokenCalls += 1;
        await new Promise((r) => { loeseToken = r; });
        return tokenRes("ya29.synth-singleflight-0001", 3600);
      }
      return vertexAntwort();
    });

    const transport = erzeugeHttpTransport({
      basisUrl: VERTEX_BASIS,
      protokoll: "vertex_gemini",
      projekt: SYNTH_PROJEKT,
      region: "europe-west3",
      fetchFn,
    });

    const ctrlA = new AbortController();
    const pA = transport(vertexEingabe(saJson, { signal: ctrlA.signal }));
    const pB = transport(vertexEingabe(saJson));
    await Promise.resolve();
    ctrlA.abort();
    loeseToken();

    const [rA, rB] = await Promise.all([pA, pB]);
    expect(tokenCalls).toBe(1);
    expect(rA).toEqual({ status: 408 });
    expect(rB.status).toBe(200);
  });

  it("blockiert SSRF-token_uri und ungültige SA-JSONs strikt fail-closed (0 Netzaufrufe)", async () => {
    const { saJson } = erstelleRsaSa();
    const fetchFn = vi.fn(async () => { throw new Error("Darf nicht gerufen werden"); });
    const transport = erzeugeHttpTransport({
      basisUrl: VERTEX_BASIS,
      protokoll: "vertex_gemini",
      projekt: SYNTH_PROJEKT,
      region: "europe-west3",
      fetchFn,
    });

    const schlechteUris = [
      undefined,
      "",
      "http://oauth2.googleapis.com/token",
      "https://evil.example/token",
      "https://oauth2.googleapis.com/token/",
      "https://oauth2.googleapis.com/token?x=1",
      "https://oauth2.googleapis.com/token#frag",
      ["https://", "u", ":", "p", "@oauth2.googleapis.com/token"].join(""),
      "https://169.254.169.254/latest/meta-data",
      "https://127.0.0.1/token",
    ];
    for (const uri of schlechteUris) {
      const sa = erstelleRsaSa({ token_uri: uri }).saJson;
      expect(await transport(vertexEingabe(sa)), String(uri)).toEqual({ status: 401 });
    }

    const schlechteSas = [
      "{kaputt-json-mit-genug-laenge-0000000}",
      erstelleRsaSa({ type: "authorized_user" }).saJson,
      erstelleRsaSa({ client_email: "kein-email-wert" }).saJson,
      erstelleRsaSa({ private_key: "kein-schluessel-aber-lang-genug-" + "x".repeat(64) }).saJson,
      erstelleRsaSa({ private_key_id: "bad id mit leerzeichen" }).saJson,
      erstelleEcSa(),
      erstelleRsaSa({}, 1024).saJson,
      JSON.stringify({ type: "service_account", pad: "a".repeat(33_000) }),
    ];
    for (const sa of schlechteSas) {
      expect(await transport(vertexEingabe(sa)), sa.slice(0, 60)).toEqual({ status: 401 });
    }

    // SA-JSON darf auf keinem Nicht-Vertex-Protokoll als Bearer-Key durchrutschen.
    for (const protokoll of ["anbieter_neutral", "openai_kompatibel", "anthropic_messages", "gemini_generate"]) {
      const t = erzeugeHttpTransport({ basisUrl: "https://beispiel.example/v1", protokoll, fetchFn });
      expect(await t(vertexEingabe(saJson)), protokoll).toEqual({ status: 401 });
    }

    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("weist defekte Token-Antworten, CRLF-Injection und Fehlerstatus fail-closed ab", async () => {
    const { saJson } = erstelleRsaSa();
    const antworten = [
      { name: "http-400", fn: async () => new Response("bad", { status: 400 }), erwartet: 401 },
      { name: "http-403", fn: async () => new Response("denied", { status: 403 }), erwartet: 401 },
      { name: "http-429", fn: async () => new Response("rate", { status: 429 }), erwartet: 429 },
      { name: "http-500", fn: async () => new Response("err", { status: 500 }), erwartet: 503 },
      { name: "netz-throw", fn: async () => { throw new Error("secret-kaputt"); }, erwartet: 503 },
      { name: "timeout", fn: async () => { throw Object.assign(new Error("t"), { name: "TimeoutError" }); }, erwartet: 408 },
      { name: "kein-json", fn: async () => new Response("not-json", { status: 200 }), erwartet: 502 },
      { name: "crlf-token", fn: async () => tokenRes("ya29.evil\r\nX-Injected: 1", 3600), erwartet: 502 },
      { name: "kurz-token", fn: async () => tokenRes("kurz", 3600), erwartet: 502 },
      { name: "falscher-typ", fn: async () => tokenRes("ya29.synth-token-0001", 3600, { token_type: "MAC" }), erwartet: 502 },
      { name: "ohne-expires", fn: async () => jsonRes({ access_token: ["ya29", "synth-token-0001"].join("."), token_type: "Bearer" }), erwartet: 502 },
      { name: "neg-expires", fn: async () => tokenRes("ya29.synth-token-0001", -10), erwartet: 502 },
      { name: "zu-gross", fn: async () => jsonRes({ access_token: ["ya29", "synth-token-0001"].join("."), expires_in: 3600, pad: "x".repeat(17_000) }), erwartet: 502 },
    ];

    for (const f of antworten) {
      const t = erzeugeHttpTransport({
        basisUrl: VERTEX_BASIS,
        protokoll: "vertex_gemini",
        projekt: SYNTH_PROJEKT,
        region: "europe-west3",
        fetchFn: f.fn,
      });
      expect(await t(vertexEingabe(saJson)), f.name).toEqual({ status: f.erwartet });
    }
  });

  it("lässt den bestehenden Klartext-API-Key-Modus ohne Tokenaustausch unberührt", async () => {
    const urls = [];
    const auths = [];
    const transport = erzeugeHttpTransport({
      basisUrl: VERTEX_BASIS,
      protokoll: "vertex_gemini",
      projekt: SYNTH_PROJEKT,
      region: "europe-west3",
      fetchFn: async (url, init) => {
        urls.push(String(url));
        auths.push(init.headers.authorization);
        return vertexAntwort("API-Key OK");
      },
    });
    const erg = await transport(vertexEingabe(SYNTH_API_KEY));
    expect(erg.status).toBe(200);
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain("/publishers/google/models/gemini-3.5-flash-lite:generateContent");
    expect(auths[0]).toBe(`Bearer ${SYNTH_API_KEY}`);
  });

  it("erholt sich nach synchron werfendem fetchFn im Token-Abruf ohne Stale-Promise-Deadlock", async () => {
    const { saJson } = erstelleRsaSa();
    const token = ["ya29", "synth-sync-recover-0001"].join(".");
    let aufrufNr = 0;
    const fetchFn = (url) => {
      aufrufNr += 1;
      if (aufrufNr === 1) {
        throw new Error("sync-token-fehler");
      }
      if (String(url) === VERTEX_OAUTH_TOKEN_URI) {
        return Promise.resolve(tokenRes(token, 3600));
      }
      return Promise.resolve(vertexAntwort("Erholt OK"));
    };

    const transport = erzeugeHttpTransport({
      basisUrl: VERTEX_BASIS,
      protokoll: "vertex_gemini",
      projekt: SYNTH_PROJEKT,
      region: "europe-west3",
      fetchFn,
    });

    const erster = await transport(vertexEingabe(saJson));
    expect(erster).toEqual({ status: 503 });

    const zweiter = await transport(vertexEingabe(saJson));
    expect(zweiter.status).toBe(200);
    expect(zweiter.daten.ausgabe).toEqual({ text: "Erholt OK" });
    expect(aufrufNr).toBe(3);
  });

  it("begrenzt chunked Responses ohne Content-Length per ReadableStream und bricht vorzeitig ab", async () => {
    const { saJson } = erstelleRsaSa();
    const encoder = new TextEncoder();

    let vertexAbgebrochen = false;
    let vertexChunksGesendet = 0;
    const erzeugeGrossenStream = (onCancel, onChunk) => new ReadableStream({
      pull(controller) {
        onChunk();
        if (vertexChunksGesendet >= 50) {
          controller.close();
          return;
        }
        controller.enqueue(encoder.encode("A".repeat(128)));
      },
      cancel() {
        onCancel();
      },
    });

    const tVertex = erzeugeHttpTransport({
      basisUrl: VERTEX_BASIS,
      protokoll: "vertex_gemini",
      projekt: SYNTH_PROJEKT,
      region: "europe-west3",
      antwortBytesMax: 200,
      fetchFn: async () => new Response(erzeugeGrossenStream(
        () => { vertexAbgebrochen = true; },
        () => { vertexChunksGesendet += 1; },
      ), { status: 200 }),
    });
    const rVertex = await tVertex(vertexEingabe(SYNTH_API_KEY));
    expect(rVertex).toEqual({ status: 413 });
    expect(vertexAbgebrochen).toBe(true);
    expect(vertexChunksGesendet).toBeLessThan(10);

    let tokenAbgebrochen = false;
    let tokenChunksGesendet = 0;
    const tToken = erzeugeHttpTransport({
      basisUrl: VERTEX_BASIS,
      protokoll: "vertex_gemini",
      projekt: SYNTH_PROJEKT,
      region: "europe-west3",
      fetchFn: async (url) => {
        if (String(url) === VERTEX_OAUTH_TOKEN_URI) {
          return new Response(new ReadableStream({
            pull(controller) {
              tokenChunksGesendet += 1;
              if (tokenChunksGesendet >= 20) {
                controller.close();
                return;
              }
              controller.enqueue(encoder.encode("T".repeat(4096)));
            },
            cancel() {
              tokenAbgebrochen = true;
            },
          }), { status: 200 });
        }
        return vertexAntwort();
      },
    });
    const rToken = await tToken(vertexEingabe(saJson));
    expect(rToken).toEqual({ status: 502 });
    expect(tokenAbgebrochen).toBe(true);
    expect(tokenChunksGesendet).toBeLessThan(10);
  });

  it("prüft authKopf strikt gegen Sperrliste und verhindert rohe Token-Weitergabe bei vertex_gemini + SA-JSON", async () => {
    const { saJson } = erstelleRsaSa();
    const fetchFn = vi.fn(async () => vertexAntwort("Custom Header OK"));

    for (const verboten of [
      "host",
      "Host",
      "content-type",
      "content-length",
      "transfer-encoding",
      "connection",
      "cookie",
      "origin",
      "referer",
      "x-forwarded-for",
      "X-Forwarded-Host",
      "authorization",
      "proxy-authorization",
      "sec-fetch-mode",
      "bad\r\nheader",
      123,
    ]) {
      expect(() => erzeugeHttpTransport({
        basisUrl: VERTEX_BASIS,
        protokoll: "vertex_gemini",
        projekt: SYNTH_PROJEKT,
        region: "europe-west3",
        authKopf: verboten,
        fetchFn,
      }), String(verboten)).toThrow("TRANSPORT_AUTH_KOPF_UNGUELTIG");
    }

    const geseheneHeader = [];
    const tCustom = erzeugeHttpTransport({
      basisUrl: VERTEX_BASIS,
      protokoll: "vertex_gemini",
      projekt: SYNTH_PROJEKT,
      region: "europe-west3",
      authKopf: "X-Custom-Auth",
      fetchFn: async (_url, init) => {
        geseheneHeader.push(init.headers);
        return vertexAntwort("Custom Header OK");
      },
    });

    // API-Key-Modus darf einen erlaubten eigenen Auth-Header (kleingeschrieben) nutzen.
    expect((await tCustom(vertexEingabe(SYNTH_API_KEY))).status).toBe(200);
    expect(geseheneHeader[0]["x-custom-auth"]).toBe(SYNTH_API_KEY);
    expect(geseheneHeader[0].authorization).toBeUndefined();

    // SA-JSON-Modus darf kein OAuth-Token roh in fremde Header geben (fail-closed vor Token-Abruf).
    const fetchSa = vi.fn(async () => { throw new Error("Darf nicht gerufen werden"); });
    const tSaCustom = erzeugeHttpTransport({
      basisUrl: VERTEX_BASIS,
      protokoll: "vertex_gemini",
      projekt: SYNTH_PROJEKT,
      region: "europe-west3",
      authKopf: "x-custom-auth",
      fetchFn: fetchSa,
    });
    expect(await tSaCustom(vertexEingabe(saJson))).toEqual({ status: 400 });
    expect(fetchSa).not.toHaveBeenCalled();
  });
});

describe("gemini-status.mjs: SA-JSON-Prüfung, 19 Katalog-Pfade & F5-Einstufung", () => {
  it("akzeptiert gültiges SA-JSON und API-Key, sperrt defektes/SSRF-SA-JSON ohne Secret-Leak", () => {
    const { saJson } = erstelleRsaSa();
    const basis = {
      [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
      [GEMINI_ENV_NAMEN.endpunkt]: "vertex_gemini",
      [GEMINI_ENV_NAMEN.projekt]: SYNTH_PROJEKT,
      [GEMINI_ENV_NAMEN.region]: "europe-west3",
      [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-20",
      [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "120",
    };
    const okSa = geminiLaufzeitStatus({ ...basis, [GEMINI_ENV_NAMEN.schluessel]: saJson });
    expect(okSa.bereit).toBe(true);
    expect(JSON.stringify(okSa)).not.toContain(SYNTH_EMAIL);

    const okKey = geminiLaufzeitStatus({ ...basis, [GEMINI_ENV_NAMEN.schluessel]: SYNTH_API_KEY });
    expect(okKey.bereit).toBe(true);

    const kaputt = geminiLaufzeitStatus({ ...basis, [GEMINI_ENV_NAMEN.schluessel]: erstelleRsaSa({ token_uri: ["https://evil.example", "/token"].join("") }).saJson });
    expect(kaputt.bereit).toBe(false);
    expect(kaputt.fehlend).toContain("SCHLUESSEL_FEHLT");

    const globalSa = geminiLaufzeitStatus({ ...basis, [GEMINI_ENV_NAMEN.endpunkt]: "gemini_generate", [GEMINI_ENV_NAMEN.schluessel]: saJson });
    expect(globalSa.bereit).toBe(false);
    expect(globalSa.fehlend).toContain("SCHLUESSEL_FEHLT");
  });

  it("alle 19 GEMINI_FUNKTIONS_KATALOG_19 modul-Pfade existieren und F5 ist deterministisch_plus_llm", () => {
    expect(GEMINI_FUNKTIONS_KATALOG_19).toHaveLength(19);
    for (const eintrag of GEMINI_FUNKTIONS_KATALOG_19) {
      expect(existsSync(path.join(WURZEL, eintrag.modul)), `${eintrag.id}: ${eintrag.modul}`).toBe(true);
    }
    const f5 = GEMINI_FUNKTIONS_KATALOG_19.find((e) => e.id === "54-F5");
    expect(f5.modul).toBe("server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs");
    expect(f5.modus).toBe("deterministisch_plus_llm");
    const f14 = GEMINI_FUNKTIONS_KATALOG_19.find((e) => e.id === "54-F14");
    expect(f14.modul).toBe("server/lib/personalansatz.mjs");
  });
});

describe("P1 (53): faktenquelle & gegenrechnung in hilfe/gateway.mjs (+ F8-Gegenrechnung)", () => {
  it("injiziert echte faktenquelle & gegenrechnung in laufenderKiDispatcher (F18, F8, F5-Zahlensperre, Multi-Tenant)", async () => {
    const { saJson } = erstelleRsaSa();
    const token = ["ya29", "synth-gw-e2e-token-0001"].join(".");
    const paylodsNachFunktion = new Map();
    const fetchFn = vi.fn(async (url, init) => {
      if (String(url) === VERTEX_OAUTH_TOKEN_URI) return tokenRes(token, 3600);
      const parsed = JSON.parse(String(init.body));
      const inhalt = JSON.parse(parsed.contents[0].parts[0].text);
      paylodsNachFunktion.set(inhalt.funktion, inhalt);
      if (inhalt.funktion === "F5") {
        // Unbelegte Zahl in F5 muss von P-10 (rechenkernGegenrechnungErzeugen) abgewiesen werden.
        return vertexAntwort("Bitte erscheinen Sie um 14 Uhr.");
      }
      return vertexAntwort("Das Planbild zeigt keine kritischen Abweichungen.");
    });
    vi.stubGlobal("fetch", fetchFn);
    setzeEnv(offenesTestEnv(tempDir, saJson));

    const store = getStore({ name: "centric", consistency: "strong" });
    await bestandSchreiben(store, "raum-w15", {
      version: 9,
      mandanten: [
        baueMandant({ id: "m-ent", tarif: "intelligence", betriebTarif: "enterprise" }),
        baueMandant({ id: "m-pro", tarif: "intelligence", betriebTarif: "pro" }),
      ],
    }, { durch: "Test" });

    const dispatcher = laufenderKiDispatcher();
    expect(dispatcher).not.toBeNull();
    const sitzEnt = { bestand: "raum-w15", betrieb: 0, mandantId: "m-ent", rolle: "leitung", person: "l1" };
    const sitzPro = { bestand: "raum-w15", betrieb: 1, mandantId: "m-pro", rolle: "leitung", person: "l1" };

    // F18 bekommt echte berechnete kennzahl.wert-Fakten aus faktenquelleErzeugen und besteht P-10.
    const rF18 = await dispatcher.ausfuehren({
      funktion: "F18",
      sitzung: sitzEnt,
      anfrage: { eingabe: { zeitraum: { von: "2026-12-01", bis: "2026-12-14" } }, creditsFreigabe: 8 },
    });
    expect(rF18.ok, JSON.stringify(rF18)).toBe(true);
    expect(rF18.ergebnis.status).toBe("fertig");
    const f18Fakten = paylodsNachFunktion.get("F18").paket.fakten;
    expect(f18Fakten.some((f) => f.feld === "kennzahl.wert" && f.ref === "plan.dienste")).toBe(true);

    // F8 (Enterprise) bekommt echte schichtmodellKennzahlenGeprueft-Fakten und besteht P-10;
    // Pro-Betrieb bekommt keine F8-Schichtmodell-Kennzahlen (Tarifgrenze).
    const [rF8Ent, rF8Pro] = await Promise.all([
      dispatcher.ausfuehren({ funktion: "F8", sitzung: sitzEnt, anfrage: { eingabe: { zeitraum: { von: "2026-12-25", bis: "2026-12-25" } } } }),
      dispatcher.ausfuehren({ funktion: "F8", sitzung: sitzPro, anfrage: { eingabe: { zeitraum: { von: "2026-12-25", bis: "2026-12-25" } } } }),
    ]);
    expect(rF8Ent.ok, JSON.stringify(rF8Ent)).toBe(true);
    expect(rF8Ent.ergebnis.status).toBe("fertig");
    expect(rF8Pro.ok, JSON.stringify(rF8Pro)).toBe(true);

    // F5 mit erfundener Zahl wird durch P-10 (rechenkernGegenrechnungErzeugen) abgefangen -> rueckfall KI_PRUEFER.
    const rF5 = await dispatcher.ausfuehren({
      funktion: "F5",
      sitzung: sitzEnt,
      anfrage: { eingabe: { fremdtext: ["Bitte an die Übergabe erinnern."] } },
    });
    expect(rF5.ok).toBe(true);
    expect(rF5.ergebnis.status).toBe("rueckfall");
    expect(rF5.ergebnis.rueckfall.code).toBe("KI_PRUEFER");

    // Nur 1 OAuth2-Tokenaustausch über alle Aufrufe hinweg.
    const tokenAufrufe = fetchFn.mock.calls.filter(([u]) => String(u) === VERTEX_OAUTH_TOKEN_URI);
    expect(tokenAufrufe).toHaveLength(1);
  });

  it("rechenkernGegenrechnungErzeugen weist manipulierte F8-Kennzahlen fail-closed ab", () => {
    const m = baueMandant({ id: "m-f8", betriebTarif: "enterprise" });
    const echt = schichtmodellKennzahlenGeprueft(m, "2026-12-25");
    expect(Array.isArray(echt) && echt.length > 0).toBe(true);

    const pruefer = rechenkernGegenrechnungErzeugen({ sichtFuer: () => m, heute: "2026-12-25" });
    const zr = { von: "2026-12-25", bis: "2026-12-25" };
    expect(pruefer({ ausgabe: { text: "OK" }, paket: { funktion: "F8", zeitraum: zr, fakten: echt } })).toEqual({ ok: true });

    const manipuliert = echt.map((f, i) => (i === 0 ? { ...f, wert: f.wert + 99 } : f));
    expect(pruefer({ ausgabe: { text: "OK" }, paket: { funktion: "F8", zeitraum: zr, fakten: manipuliert } })).toEqual({ ok: false });
  });
});

describe("P1 (UB-03): kiDispatcher-Metadaten auf F8/F16/F17 & Sicherheits-Gate PLANERTEXT_AN", () => {
  it("exportiert kiDispatcher: true auf schichtmodell-analyse.mjs und regel-erklaerer.mjs; PLANERTEXT_AN ist für den deterministischen Pfad true", async () => {
    const f8Mod = await import("../server/funktionen/schichtmodell-analyse.mjs");
    const f1617Mod = await import("../server/funktionen/regel-erklaerer.mjs");
    expect(f8Mod.config.kiDispatcher).toBe(true);
    expect(f1617Mod.config.kiDispatcher).toBe(true);
    expect(PLANERTEXT_AN).toBe(true);
  });
});
