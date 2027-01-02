/* ==========================================================================
   P30-W04 — GEMINI BE-02 ADAPTER, F1–F9 PARITÄT, PII-REDAKTION &
   API-BUDGET-HARDCAP (8 / 20 / 35 / 4 EUR) — IDs 53, 54-F1..F9

   Rein synthetisch, 0 echte Netzaufrufe, 0 echte Schlüssel, 0 echte PII.
   ========================================================================== */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { erzeugeGeminiFunktionsDispatcher, geminiKatalogParitaetPruefen } from "../server/lib/intelligence/transport/gemini-dispatcher.mjs";
import { GEMINI_ENV_NAMEN, geminiLaufzeitStatus, mandantenBudgetGrenzen } from "../server/lib/intelligence/transport/gemini-status.mjs";
import { geminiGatePruefen } from "../server/lib/intelligence/transport/gemini-server.mjs";
import { erzeugeGeminiLaufzeit } from "../server/lib/intelligence/transport/gemini-laufzeit.mjs";
import { GEMINI_TARIF_DECKEL_BE02 } from "../server/lib/intelligence/transport/gemini-katalog.mjs";
import { erzeugeHttpTransport } from "../server/lib/intelligence/transport/http-transport.mjs";
import { erzeugeLiveAnbieter, LIVE_SCHALTER_NAME, LIVE_SCHLUESSEL_NAME } from "../server/lib/intelligence/gateway/anbieter-live.mjs";
import { erzeugeSchluesselbund, SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { STARTSTUFE } from "../server/lib/intelligence/gateway/router.mjs";
import { MIKRO_JE_EURO, TARIFE, ZUSATZPAKET } from "../server/lib/intelligence/credits-vorgaben.mjs";
import { NAMENSPOLITIK_WERTE } from "../server/lib/intelligence/gateway/namenspolitik.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";
import { offenePersonenAm } from "../server/lib/klaerung.mjs";
import { erklaeren, ERKLAERER_TEXT } from "../server/lib/intelligence/funktionen/erklaerer.mjs";
import { ausfallVorschlag, F3_TEXT } from "../server/lib/intelligence/funktionen/ausfallvorschlag.mjs";
import { nachrichtenEntwurf } from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import { frageAnDaten } from "../server/lib/intelligence/funktionen/fragen-an-daten.mjs";
import { altplanVorschau, F7A_TEXT } from "../server/lib/intelligence/funktionen/altplan.mjs";
import { altplanTabelleMaskieren } from "../server/lib/intelligence/funktionen/altplan-maskierung.mjs";
import { schichtmodellFaktenquelle, schichtmodellErklaeren, F8_ERKLAERUNG_NICHT_VERFUEGBAR } from "../server/lib/intelligence/funktionen/schichtmodell-fakten.mjs";
import { hilfeBeantworten, HILFE_TEXT_NICHT_VERFUEGBAR } from "../server/lib/intelligence/hilfe/assistent.mjs";
import { hilfeGateway, laufenderKiDispatcher } from "../server/lib/intelligence/hilfe/gateway.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const JETZT_ISO = "2026-12-25T10:00:00.000Z";
const JETZT_MS = Date.parse(JETZT_ISO);
const HEUTE = "2026-12-25";
const TAG = "2026-12-28";
const VORTAG = "2026-12-27";
const AM = "2026-12-01T08:00:00.000Z";
const SYNTH_KEY = ["dummy", "test", "p30w04", "0".repeat(16)].join("-");
const SYNTH_PROJEKT = "synth-p30w04-gcp-proj-01";
const SCHALTER_AN = { prozess: () => "an", laufzeit: () => "an" };
const NAMENSPOLITIK = { version: "np-1", ...NAMENSPOLITIK_WERTE };
const BUND_ENV = {
  [SCHLUESSEL_NAMEN.alias]: randomBytes(32).toString("hex"),
  [SCHLUESSEL_NAMEN.mac]: randomBytes(32).toString("hex"),
};
const SITZUNG_LT = { rolle: "leitung", person: "lt", bestand: "p30-raum", betrieb: 0, mandantId: "m1" };
const SITZUNG_PL = { rolle: "planer", person: "pl", bestand: "p30-raum", betrieb: 0, mandantId: "m1" };
const SYNTH_JWT = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiIxMjM0NTY3ODkwIn0", "synthsig1234"].join(".");
const SYNTH_SK = ["sk", "proj", "synth9876543210abc"].join("-");

const offenesEnv = (extra = {}) => ({
  [LIVE_SCHALTER_NAME]: "ja",
  [LIVE_SCHLUESSEL_NAME]: SYNTH_KEY,
  [GEMINI_ENV_NAMEN.endpunkt]: "vertex_gemini",
  [GEMINI_ENV_NAMEN.projekt]: SYNTH_PROJEKT,
  [GEMINI_ENV_NAMEN.region]: "europe-west3",
  [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-20",
  [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "200",
  [GEMINI_ENV_NAMEN.eurJeUsd]: "1.0",
  ...extra,
});

const jsonRes = (daten, status = 200) => new Response(JSON.stringify(daten), {
  status,
  headers: { "content-type": "application/json" },
});

const geminiOk = (text, extra = {}) => jsonRes({
  candidates: [{
    content: { parts: [{ text: JSON.stringify({ text }) }] },
    finishReason: "STOP",
    ...extra.candidate,
  }],
  usageMetadata: {
    promptTokenCount: 100,
    cachedContentTokenCount: 20,
    candidatesTokenCount: 30,
    thoughtsTokenCount: 10,
    ...extra.usageMetadata,
  },
  ...(extra.root || {}),
});

const person = (id, vn, nn, rolle = "mitarbeiter", extra = {}) => ({
  id,
  vorname: vn,
  nachname: nn,
  rolle,
  bereich: "e1",
  wochenstunden: 38,
  imSchichtdienst: rolle === "mitarbeiter",
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  ...extra,
});

function synthBestand(extra = {}) {
  const einheiten = [
    { id: "e1", name: "Wohnbereich Nord", versatzTage: 0 },
    { id: "e2", name: "Wohnbereich Sued", versatzTage: 2 },
  ];
  const team = Array.from({ length: 6 }, (_, i) => person(`t${i}`, `Kraft${i}`, `Muster${i}`, "mitarbeiter", {
    personalnummer: `200${i}`,
    email: `kraft${i}@example.test`,
  }));
  const mandant = {
    id: "m1",
    name: "Synthetik P30 Haus",
    bundesland: "HB",
    tarif: "enterprise",
    anker: "2026-01-05",
    zyklus: { tage: ["F", "F", "S", "S", "-", "-", "-"] },
    einheiten,
    qualifikationen: [],
    dienstarten: [
      { id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "S", kurz: "S", name: "Spaet", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    ],
    personen: [
      person("lt", "Alina", "Vorsitzende", "leitung", { personalnummer: "9101", email: "alina.vorsitz@example.test" }),
      person("pl", "Bastian", "Einteiler", "planer", { personalnummer: "9102", email: "bastian.einteiler@example.test" }),
      person("x1", "Klara", "Beispielname", "mitarbeiter", { personalnummer: "9103", email: "klara.beispiel@example.test" }),
      person("pers4", "Kurt", "Nachbar", "mitarbeiter", { personalnummer: "9104", email: "kurt.nachbar@example.test" }),
      ...team,
    ],
    abweichungen: { [`x1|${TAG}`]: "F", [`pers4|${VORTAG}`]: "S", [`pers4|${TAG}`]: "F" },
    abwesenheiten: [{ id: "ab1", personId: "t0", von: TAG, bis: TAG, art: "krank", grund: "Influenza", anmerkung: "Diagnose J11" }],
    krankmeldungen: [{ id: "km1", personId: "t1", von: TAG, bis: TAG, status: "eingegangen", verlauf: [], notiz: "Magen-Darm" }],
    nachrichten: [],
    notrufe: [],
    anfragen: [],
    einstellungen: {
      ruhezeit: 11,
      maxFolge: 6,
      kiSteuerung: {
        betrieb: { an: true, am: AM },
        betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
        funktionen: Object.fromEntries(["F1", "F2", "F3", "F4", "F5", "F6", "F7A", "F8", "F9"].map((f) => [f, { an: true, am: AM }])),
      },
    },
    ...extra,
  };
  return { version: 9, mandanten: [mandant] };
}

function testUmgebung({ env = offenesEnv(), bestand = synthBestand(), fetchFn, tarifFuer = () => "intelligence", zusatzpaketeFuer, faktenquelle, maxWiederholungen = 1, fristMs = 3000, circuitBreaker } = {}) {
  const auditEvents = [];
  const f = fetchFn || vi.fn(async () => geminiOk("Die gepruefte Uebersicht liegt vor."));
  const deps = {
    env,
    ladeBestand: async () => bestand,
    schluesselbund: erzeugeSchluesselbund({ env: BUND_ENV }),
    audit: erzeugeAudit({ senke: (e) => auditEvents.push(e), jetzt: () => JETZT_MS }),
    versionen: { engine: "1.0", regelstand: "1.0", tarifstand: "2026-12" },
    tarifFuer,
    zusatzpaketeFuer,
    senke: async () => {},
    startStand: { betriebe: {}, gesamt: { tag: HEUTE, credits: 0, kostenTag: 0 } },
    jetzt: () => JETZT_MS,
    schalter: SCHALTER_AN,
    betriebAktiv: () => true,
    funktionenFreigegeben: ["F1", "F2", "F3", "F4", "F5", "F6", "F7A", "F8", "F9"],
    namenspolitik: NAMENSPOLITIK,
    faktenquelle,
    fristMs,
    ...(circuitBreaker !== undefined ? { circuitBreaker } : {}),
    zeiten: { stufeMs: 2000, deadlineMs: 5000, maxWiederholungen, minRestMs: 0 },
    schlafen: async () => {},
    fetchFn: f,
  };
  return { dispatcher: erzeugeGeminiFunktionsDispatcher(deps), laufzeit: erzeugeGeminiLaufzeit(deps), fetchFn: f, auditEvents };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: JETZT_MS });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("P30-W04: Default fail-closed & AVV-Datum-Parität", () => {
  it("CENTRIC_KI_ANBIETER_LIVE bleibt in .env.example auskommentiert auf 'aus' und Laufzeit-Einstiege bleiben ohne Gate null", () => {
    const envExample = readFileSync(path.join(WURZEL, ".env.example"), "utf8");
    expect(envExample).toMatch(/^#\s*CENTRIC_KI_ANBIETER_LIVE=aus\s*$/m);
    expect(envExample).not.toMatch(/^\s*CENTRIC_KI_ANBIETER_LIVE\s*=/m);
    expect(geminiLaufzeitStatus({}).bereit).toBe(false);
    expect(geminiGatePruefen({}).offen).toBe(false);
    expect(hilfeGateway()).toBeNull();
    expect(laufenderKiDispatcher()).toBeNull();
  });

  it("lehnt ungültige Kalenderdaten, künftige AVV-Daten und defekte Uhr paritätisch zu freigabeGate ab", () => {
    const fetchFn = vi.fn();
    for (const [label, avv, jetzt] of [
      ["31. Februar", "2026-02-31", () => JETZT_MS],
      ["Monat 13", "2026-13-01", () => JETZT_MS],
      ["morgen (Zukunft)", "2026-12-26", () => JETZT_MS],
      ["weit in der Zukunft", "2099-01-01", () => JETZT_MS],
      ["defekte Uhr NaN", "2026-12-20", () => NaN],
    ]) {
      const env = offenesEnv({ [GEMINI_ENV_NAMEN.avvDatum]: avv });
      expect(geminiLaufzeitStatus(env, jetzt).bereit, label).toBe(false);
      expect(geminiLaufzeitStatus(env, jetzt).fehlend, label).toContain("AVV_DATUM_FEHLT");
      expect(geminiGatePruefen(env, jetzt).offen, label).toBe(false);
      const lz = erzeugeGeminiLaufzeit({
        env,
        ladeBestand: async () => synthBestand(),
        schluesselbund: erzeugeSchluesselbund({ env: BUND_ENV }),
        audit: erzeugeAudit({ senke: () => {}, jetzt: () => JETZT_MS }),
        versionen: { engine: "1.0", regelstand: "1.0", tarifstand: "2026-12" },
        tarifFuer: () => "intelligence",
        senke: async () => {},
        startStand: { betriebe: {}, gesamt: { tag: HEUTE, credits: 0, kostenTag: 0 } },
        jetzt,
        fetchFn,
      });
      expect(lz.gateOffen, label).toBe(false);
    }
    expect(fetchFn).not.toHaveBeenCalled();

    const heuteEnv = offenesEnv({ [GEMINI_ENV_NAMEN.avvDatum]: HEUTE });
    expect(geminiGatePruefen(heuteEnv, () => JETZT_MS).offen).toBe(true);
  });
});

describe("P30-W04: HTTP-Transport-Härtung (Thought-Filter, Safety, ungültiges JSON ohne Retry)", () => {
  it("filtert thought:true-Teile aus dem Ausgabetext, rechnet thoughtsTokenCount + cachedContentTokenCount voll ab", async () => {
    const transport = erzeugeHttpTransport({
      basisUrl: "https://europe-west3-aiplatform.googleapis.com/v1",
      protokoll: "vertex_gemini",
      projekt: SYNTH_PROJEKT,
      region: "europe-west3",
      fetchFn: async () => jsonRes({
        candidates: [{
          content: {
            parts: [
              { thought: true, text: "Interner Gedankengang mit geheimem Hinweis" },
              { text: JSON.stringify({ text: "Die gepruefte Antwort lautet." }) },
            ],
          },
          finishReason: "STOP",
        }],
        usageMetadata: { promptTokenCount: 100, cachedContentTokenCount: 25, candidatesTokenCount: 15, thoughtsTokenCount: 40 },
      }),
    });
    const live = erzeugeLiveAnbieter({
      env: offenesEnv(),
      konfig: { freigabe: true, monatsbudget: 100, avv: { status: "bestaetigt", datum: "2026-12-20" } },
      transport,
      jetzt: () => JETZT_MS,
    });
    const erg = await live.erzeuge({
      modellKennung: "gemini-3.5-flash-lite",
      maxAusgabeTokens: 512,
      funktion: "F1",
      stufe: 1,
      schemaVersion: "1",
      paket: {},
    });
    expect(erg.ausgabe).toEqual({ text: "Die gepruefte Antwort lautet." });
    expect(JSON.stringify(erg.ausgabe)).not.toContain("Gedankengang");
    expect(erg.nutzung).toEqual({ eingabeToken: 100, ausgabeToken: 55 });
  });

  it("weist blockierte finishReason/promptFeedback und kaputte JSON-Objekte sofort mit Status 422 (ohne Retry) ab", async () => {
    const schlecht = [
      ["promptFeedback SAFETY", { promptFeedback: { blockReason: "SAFETY" }, candidates: [] }],
      ["finishReason SAFETY", { candidates: [{ content: { parts: [{ text: JSON.stringify({ text: "Unsicher" }) }] }, finishReason: "SAFETY" }] }],
      ["finishReason RECITATION", { candidates: [{ content: { parts: [{ text: JSON.stringify({ text: "Zitat" }) }] }, finishReason: "RECITATION" }] }],
      ["finishReason PROHIBITED_CONTENT", { candidates: [{ content: { parts: [{ text: JSON.stringify({ text: "Verboten" }) }] }, finishReason: "PROHIBITED_CONTENT" }] }],
      ["kaputtes JSON-Objekt", { candidates: [{ content: { parts: [{ text: "{text: kaputt" }] }, finishReason: "STOP" }] }],
      ["schemafremdes JSON-Objekt", { candidates: [{ content: { parts: [{ text: JSON.stringify({ foo: "bar" }) }] }, finishReason: "STOP" }] }],
    ];
    for (const [label, body] of schlecht) {
      const fetchFn = vi.fn(async () => jsonRes(body, 200));
      const transport = erzeugeHttpTransport({
        basisUrl: "https://europe-west3-aiplatform.googleapis.com/v1",
        protokoll: "vertex_gemini",
        projekt: SYNTH_PROJEKT,
        region: "europe-west3",
        fetchFn,
      });
      const res = await transport({ modell: "gemini-3.5-flash-lite", maxAusgabeTokens: 200, schluessel: SYNTH_KEY });
      expect(res, label).toEqual({ status: 422 });
      expect(fetchFn, label).toHaveBeenCalledTimes(1);
    }

    // Rohtext-Antwort (ohne führendes "{") bleibt kompatibel.
    const plain = erzeugeHttpTransport({
      basisUrl: "https://beispiel.example/v1",
      protokoll: "gemini_generate",
      fetchFn: async () => jsonRes({
        candidates: [{ content: { parts: [{ text: "Klare Antwort ohne Klammern." }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
      }),
    });
    const plainRes = await plain({ modell: "gemini-3.5-flash-lite", maxAusgabeTokens: 200, schluessel: SYNTH_KEY });
    expect(plainRes.status).toBe(200);
    expect(plainRes.daten.ausgabe).toEqual({ text: "Klare Antwort ohne Klammern." });
  });

  it("liefert bei ungültigem HTTP-200-JSON sofort KI_ANBIETER nach genau 1 Versuch (0 Retry-Verschwendung) und erstattet Credits", async () => {
    const fetchFn = vi.fn(async () => new Response("{kein-json", { status: 200, headers: { "content-type": "application/json" } }));
    const { dispatcher, auditEvents } = testUmgebung({ fetchFn, maxWiederholungen: 2 });
    const res = await erklaeren({
      sitzung: SITZUNG_LT,
      anfrage: { art: "zelle", personId: "x1", datum: TAG },
      heute: HEUTE,
      ladeBestand: async () => synthBestand(),
      schalter: SCHALTER_AN,
      funktionenFreigegeben: ["F1"],
      dispatcher,
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(res.zusammenfassung).toEqual({ verfuegbar: false, text: ERKLAERER_TEXT });
    const ende = auditEvents.find((e) => e.art === "ki.ende");
    expect(ende.ergebnis).toBe("KI_ANBIETER");
    expect(ende.credits).toBe(0);
    expect(ende.creditsErstattet).toBe(1);
  });
});

describe("P30-W04: Determinismus <-> Gemini-Parität bei Timeout, 429, 5xx, ungültigem JSON & veroeffentlicht:true (F1–F9)", () => {
  const fehlerSzenarien = [
    ["Timeout", () => Promise.reject(Object.assign(new Error(`timeout ${SYNTH_KEY}`), { name: "TimeoutError" }))],
    ["HTTP 429", async () => jsonRes({ error: `limit ${SYNTH_KEY}` }, 429)],
    ["HTTP 500", async () => jsonRes({ error: `boom ${SYNTH_KEY}` }, 500)],
    ["HTTP 503", async () => jsonRes({ error: `down ${SYNTH_KEY}` }, 503)],
    ["ungueltiges JSON", async () => new Response(`{defekt ${SYNTH_KEY}`, { status: 200 })],
  ];

  it("alle Fehlerklassen fallen bei F1, F2, F3, F4-Dispatcher, F5, F6, F7A, F8 und F9 deterministisch & ohne Secret-Leak zurück", async () => {
    const bestand = synthBestand();
    const m = bestand.mandanten[0];
    const maskiert = altplanTabelleMaskieren({
      tabelle: [["Personalnummer", "Datum", "Dienst"], ["9103", "28.12.2026", "F"]],
      sperrliste: sperrlisteBilden(m, { raum: "p30-raum" }),
      proben: 0,
    });
    expect(maskiert.ok).toBe(true);
    const maskiertesPaket = JSON.stringify(maskiert.paket);

    for (const [label, impl] of fehlerSzenarien) {
      const { dispatcher, laufzeit, fetchFn } = testUmgebung({ bestand, fetchFn: vi.fn(impl), maxWiederholungen: 0, circuitBreaker: { schwelle: 20 } });
      const f1 = await erklaeren({ sitzung: SITZUNG_LT, anfrage: { art: "zelle", personId: "x1", datum: TAG }, heute: HEUTE, ladeBestand: async () => bestand, schalter: SCHALTER_AN, funktionenFreigegeben: ["F1"], dispatcher });
      expect(f1.zusammenfassung, `F1 ${label}`).toEqual({ verfuegbar: false, text: ERKLAERER_TEXT });

      const f2 = await erklaeren({ sitzung: SITZUNG_PL, anfrage: { art: "befund", befundId: `ruhezeit|${TAG}|pers4`, datum: TAG }, heute: HEUTE, ladeBestand: async () => bestand, schalter: SCHALTER_AN, funktionenFreigegeben: ["F2"], dispatcher });
      expect(f2.zusammenfassung, `F2 ${label}`).toEqual({ verfuegbar: false, text: ERKLAERER_TEXT });

      const f3 = await ausfallVorschlag({ sitzung: SITZUNG_LT, anfrage: { ausfaelle: [{ personId: "x1", von: TAG }] }, heute: HEUTE, ladeBestand: async () => bestand, ausgeschlossenAm: offenePersonenAm, schalter: SCHALTER_AN, funktionenFreigegeben: ["F3"], dispatcher, creditsFreigabe: 8 });
      expect(f3.zusammenfassung, `F3 ${label}`).toEqual({ verfuegbar: false, text: F3_TEXT });
      expect(f3.ergebnisse[0].status, `F3 ${label}`).toBe("ok");

      const f4 = await dispatcher.ausfuehren({ funktion: "F4", sitzung: SITZUNG_LT, anfrage: { eingabe: { zeitraum: { von: HEUTE, bis: HEUTE } } }, deterministischerRueckfall: () => ({ lokal: true }) });
      expect(f4.ergebnis.status, `F4 ${label}`).toBe("rueckfall");

      const f5 = await nachrichtenEntwurf({ sitzung: SITZUNG_LT, anfrage: { vorlage: "freitext", stichworte: "Teamsitzung am Freitag" }, heute: HEUTE, ladeBestand: async () => bestand, schalter: SCHALTER_AN, funktionenFreigegeben: ["F5"], dispatcher });
      expect(f5.status, `F5 ${label}`).toBe("ok");
      expect(f5.modell.status, `F5 ${label}`).toBe("nicht_verfuegbar");

      const f6 = await frageAnDaten({ sitzung: SITZUNG_LT, frage: `Wie ist die Besetzung am ${TAG}?`, heute: HEUTE, ladeBestand: async () => bestand, ausgeschlossenAm: offenePersonenAm, schalter: SCHALTER_AN, funktionenFreigegeben: ["F6"], dispatcher });
      expect(f6.status, `F6 ${label}`).toBe("ok");
      expect(f6.modell.status, `F6 ${label}`).toBe("nicht_verfuegbar");

      const f7a = await altplanVorschau({ sitzung: SITZUNG_LT, anfrage: { zeilen: [{ personalnummer: "9103", datum: TAG, kuerzel: "F" }] }, heute: HEUTE, ladeBestand: async () => bestand, schalter: SCHALTER_AN, funktionenFreigegeben: ["F7A"], dispatcher, maskiertesPaket });
      expect(f7a.zusammenfassung, `F7A ${label}`).toEqual({ verfuegbar: false, text: F7A_TEXT });

      const f8 = await schichtmodellErklaeren({ sitzung: SITZUNG_LT, m, stichtag: HEUTE, dispatcher, schalter: SCHALTER_AN, funktionenFreigegeben: ["F8"] });
      expect(f8.ok, `F8 ${label}`).toBe(true);
      expect(f8.erklaerung, `F8 ${label}`).toMatchObject({ verfuegbar: false, quelle: "berechnet", text: F8_ERKLAERUNG_NICHT_VERFUEGBAR });

      const f9 = await hilfeBeantworten({ rolle: "leitung", frage: "Wie stemple ich ein?", modus: "an", gateway: laufzeit.hilfeGateway(), sitzung: SITZUNG_LT });
      expect(f9.ok, `F9 ${label}`).toBe(true);
      expect(f9.passagen.length, `F9 ${label}`).toBeGreaterThan(0);
      expect(f9.modell, `F9 ${label}`).toEqual({ status: "nicht_verfuegbar", text: HILFE_TEXT_NICHT_VERFUEGBAR });

      expect(fetchFn).toHaveBeenCalledTimes(9);
      const gesamt = JSON.stringify([f1, f2, f3, f4, f5, f6, f7a, f8, f9]);
      expect(gesamt, label).not.toContain(SYNTH_KEY);
      expect(gesamt, label).not.toContain(SYNTH_PROJEKT);
    }
  });

  it("alle F1–F9-Funktionen verwerfen Modellantworten mit veroeffentlicht: true fail-closed", async () => {
    const bestand = synthBestand();
    const m = bestand.mandanten[0];
    const maskiert = altplanTabelleMaskieren({
      tabelle: [["Personalnummer", "Datum", "Dienst"], ["9103", "28.12.2026", "F"]],
      sperrliste: sperrlisteBilden(m, { raum: "p30-raum" }),
      proben: 0,
    });
    const fakeDispatcher = {
      status: () => ({ bereit: true }),
      ausfuehren: vi.fn(async () => ({
        ok: true,
        modus: "gemini_gateway",
        ergebnis: {
          status: "fertig",
          ergebnis: { text: "VERBOTEN_VEROEFFENTLICHT" },
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: true, geprueft: true },
        },
      })),
    };
    const fakeHilfeGw = {
      ausfuehren: vi.fn(async () => ({
        status: "fertig",
        ergebnis: { text: "VERBOTEN_VEROEFFENTLICHT" },
        kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: true, geprueft: true },
      })),
    };

    const r1 = await erklaeren({ sitzung: SITZUNG_LT, anfrage: { art: "zelle", personId: "x1", datum: TAG }, heute: HEUTE, ladeBestand: async () => bestand, schalter: SCHALTER_AN, funktionenFreigegeben: ["F1"], dispatcher: fakeDispatcher });
    const r2 = await erklaeren({ sitzung: SITZUNG_PL, anfrage: { art: "befund", befundId: `ruhezeit|${TAG}|pers4`, datum: TAG }, heute: HEUTE, ladeBestand: async () => bestand, schalter: SCHALTER_AN, funktionenFreigegeben: ["F2"], dispatcher: fakeDispatcher });
    const r3 = await ausfallVorschlag({ sitzung: SITZUNG_LT, anfrage: { ausfaelle: [{ personId: "x1", von: TAG }] }, heute: HEUTE, ladeBestand: async () => bestand, ausgeschlossenAm: offenePersonenAm, schalter: SCHALTER_AN, funktionenFreigegeben: ["F3"], dispatcher: fakeDispatcher, creditsFreigabe: 8 });
    const r5 = await nachrichtenEntwurf({ sitzung: SITZUNG_LT, anfrage: { vorlage: "freitext", stichworte: "Teamsitzung am Freitag" }, heute: HEUTE, ladeBestand: async () => bestand, schalter: SCHALTER_AN, funktionenFreigegeben: ["F5"], dispatcher: fakeDispatcher });
    const r6 = await frageAnDaten({ sitzung: SITZUNG_LT, frage: `Wie ist die Besetzung am ${TAG}?`, heute: HEUTE, ladeBestand: async () => bestand, ausgeschlossenAm: offenePersonenAm, schalter: SCHALTER_AN, funktionenFreigegeben: ["F6"], dispatcher: fakeDispatcher });
    const r7a = await altplanVorschau({ sitzung: SITZUNG_LT, anfrage: { zeilen: [{ personalnummer: "9103", datum: TAG, kuerzel: "F" }] }, heute: HEUTE, ladeBestand: async () => bestand, schalter: SCHALTER_AN, funktionenFreigegeben: ["F7A"], dispatcher: fakeDispatcher, maskiertesPaket: JSON.stringify(maskiert.paket) });
    const r8 = await schichtmodellErklaeren({ sitzung: SITZUNG_LT, m, stichtag: HEUTE, dispatcher: fakeDispatcher, schalter: SCHALTER_AN, funktionenFreigegeben: ["F8"] });
    const r9 = await hilfeBeantworten({ rolle: "leitung", frage: "Wie stemple ich ein?", modus: "an", gateway: fakeHilfeGw, sitzung: SITZUNG_LT });

    expect(r1.zusammenfassung.verfuegbar).toBe(false);
    expect(r2.zusammenfassung.verfuegbar).toBe(false);
    expect(r3.zusammenfassung.verfuegbar).toBe(false);
    expect(r5.modell.status).toBe("nicht_verfuegbar");
    expect(r6.modell.status).toBe("nicht_verfuegbar");
    expect(r7a.zusammenfassung.verfuegbar).toBe(false);
    expect(r8.erklaerung.verfuegbar).toBe(false);
    expect(r9.modell.status).toBe("nicht_verfuegbar");
    expect(JSON.stringify([r1, r2, r3, r5, r6, r7a, r8, r9])).not.toContain("VERBOTEN_VEROEFFENTLICHT");
  });
});

describe("P30-W04: PII-Redaktion vor Prompt-Versand & F7A-Maskierungszwang", () => {
  it("F1, F3 und F8 senden keine Klarnamen, E-Mails, Diagnosen, Personalnummern oder Tokens im Prompt", async () => {
    const bestand = synthBestand();
    const { dispatcher, fetchFn } = testUmgebung({
      bestand,
      faktenquelle: schichtmodellFaktenquelle(() => HEUTE),
      fetchFn: vi.fn(async () => geminiOk("Die gepruefte Auswertung liegt vor.")),
    });

    await erklaeren({ sitzung: SITZUNG_LT, anfrage: { art: "zelle", personId: "x1", datum: TAG }, heute: HEUTE, ladeBestand: async () => bestand, schalter: SCHALTER_AN, funktionenFreigegeben: ["F1"], dispatcher });
    await ausfallVorschlag({ sitzung: SITZUNG_LT, anfrage: { ausfaelle: [{ personId: "x1", von: TAG }] }, heute: HEUTE, ladeBestand: async () => bestand, ausgeschlossenAm: offenePersonenAm, schalter: SCHALTER_AN, funktionenFreigegeben: ["F3"], dispatcher, creditsFreigabe: 8 });
    await schichtmodellErklaeren({ sitzung: SITZUNG_LT, m: bestand.mandanten[0], stichtag: HEUTE, dispatcher, schalter: SCHALTER_AN, funktionenFreigegeben: ["F8"] });

    expect(fetchFn).toHaveBeenCalledTimes(3);
    for (const [, init] of fetchFn.mock.calls) {
      expect(init.body).not.toMatch(/Klara|Beispielname|Alina|Vorsitzende|Bastian|Einteiler|example\.test|Influenza|J11|Magen-Darm|9103|SYNTH|dummy-test/i);
      expect(init.body).not.toContain(SYNTH_KEY);
    }
  });

  it("F5, F6 und F9 blockieren Klarnamen, Diagnosen, E-Mails (redigiert/gesperrt) und Tokens vor Prompt-Versand", async () => {
    const bestand = synthBestand();
    const { dispatcher, laufzeit, fetchFn } = testUmgebung({ bestand });

    for (const schlecht of [
      "Hinweis fuer Klara Beispielname",
      "Mail an test.user@example.test senden",
      "Diagnose Grippe beachten",
      `Bearer ${SYNTH_JWT}`,
      `Token ${SYNTH_SK}`,
    ]) {
      const f5 = await nachrichtenEntwurf({ sitzung: SITZUNG_LT, anfrage: { vorlage: "freitext", stichworte: schlecht }, heute: HEUTE, ladeBestand: async () => bestand, schalter: SCHALTER_AN, funktionenFreigegeben: ["F5"], dispatcher });
      expect(f5.status, `F5: ${schlecht}`).toBe("abgelehnt");
    }

    for (const schlecht of [
      `Wie ist die Besetzung am ${TAG} fuer Klara Beispielname?`,
      `Wie ist die Besetzung am ${TAG} Diagnose Krebs?`,
      `Wie ist die Besetzung am ${TAG} ${SYNTH_JWT}?`,
      `Wie ist die Besetzung am ${TAG} ${SYNTH_SK}?`,
    ]) {
      const f6 = await frageAnDaten({ sitzung: SITZUNG_LT, frage: schlecht, heute: HEUTE, ladeBestand: async () => bestand, ausgeschlossenAm: offenePersonenAm, schalter: SCHALTER_AN, funktionenFreigegeben: ["F6"], dispatcher });
      expect(f6.modell.status, `F6: ${schlecht}`).toBe("nicht_verfuegbar");
    }

    const f9Diag = await hilfeBeantworten({ rolle: "leitung", frage: "Wie stemple ich bei Diagnose Grippe?", modus: "an", gateway: laufzeit.hilfeGateway(), sitzung: SITZUNG_LT });
    expect(f9Diag.modell.status).toBe("nicht_verfuegbar");
    const f9Tok = await hilfeBeantworten({ rolle: "leitung", frage: `Wie stemple ich? ${SYNTH_JWT}`, modus: "an", gateway: laufzeit.hilfeGateway(), sitzung: SITZUNG_LT });
    expect(f9Tok.modell.status).toBe("nicht_verfuegbar");
    expect(fetchFn).not.toHaveBeenCalled();

    // E-Mail in F6 und F9 wird vor Versand durch "[entfernt]" redigiert.
    const f6Mail = await frageAnDaten({ sitzung: SITZUNG_LT, frage: `Wie ist die Besetzung am ${TAG}? max@example.test`, heute: HEUTE, ladeBestand: async () => bestand, ausgeschlossenAm: offenePersonenAm, schalter: SCHALTER_AN, funktionenFreigegeben: ["F6"], dispatcher });
    expect(f6Mail.modell.status).toBe("fertig");
    const f9Mail = await hilfeBeantworten({ rolle: "leitung", frage: "Wie funktioniert Einstempeln und Ausstempeln? max@example.test", modus: "an", gateway: laufzeit.hilfeGateway(), sitzung: SITZUNG_LT });
    expect(f9Mail.modell.status).toBe("fertig");
    for (const [, init] of fetchFn.mock.calls) {
      expect(init.body).not.toContain("max@example.test");
      expect(init.body).toContain("[entfernt]");
    }
  });

  it("F7A erzwingt strikt f7aPaketPruefen auch vor einem gemockten Dispatcher (keine unmaskierten Spalten/Proben)", async () => {
    const bestand = synthBestand();
    const mockDispatcher = { status: () => ({ bereit: true }), ausfuehren: vi.fn() };
    const gefaelscht = JSON.stringify({
      schemaVersion: "1",
      funktion: "F7A",
      aufbau: "liste",
      spalten: [{ index: 0, ueberschrift: "Klara Beispielname", art: "feldname", personenSpalte: true, proben: ["klara@example.test"] }],
    });
    const res = await altplanVorschau({
      sitzung: SITZUNG_LT,
      anfrage: { zeilen: [{ personalnummer: "9103", datum: TAG, kuerzel: "F" }] },
      heute: HEUTE,
      ladeBestand: async () => bestand,
      schalter: SCHALTER_AN,
      funktionenFreigegeben: ["F7A"],
      dispatcher: mockDispatcher,
      maskiertesPaket: gefaelscht,
    });
    expect(res.zusammenfassung).toEqual({ verfuegbar: false, text: F7A_TEXT });
    expect(mockDispatcher.ausfuehren).not.toHaveBeenCalled();
  });

  it("laufenderKiDispatcher blockiert Demo-, Sicherungs-, Intelligence- und Platzhalter-Sitzungen ohne Netzaufruf", async () => {
    const fetchFn = vi.fn();
    vi.stubGlobal("fetch", fetchFn);
    const env = {
      ...offenesEnv(),
      [SCHLUESSEL_NAMEN.alias]: BUND_ENV[SCHLUESSEL_NAMEN.alias],
      [SCHLUESSEL_NAMEN.mac]: BUND_ENV[SCHLUESSEL_NAMEN.mac],
      ["CENTRIC" + "_KI_MODUS"]: "an",
    };
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    const dispatcher = laufenderKiDispatcher();
    expect(dispatcher).not.toBeNull();
    for (const flag of ["demo", "nurSicherung", "intelligence", "platzhalter"]) {
      const r = await dispatcher.ausfuehren({
        funktion: "F1",
        sitzung: { ...SITZUNG_LT, [flag]: true },
        anfrage: { eingabe: { zeitraum: { von: HEUTE, bis: HEUTE } } },
      });
      expect(r, flag).toMatchObject({ ok: false, modus: "fehler", grund: "KI_PAUSIERT", ergebnis: null });
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("P30-W04: STARTSTUFE-Gating & API-Budget-Hardcap (8 / 20 / 35 / 4 EUR)", () => {
  it("STARTSTUFE und 19-Funktions-Katalog sind 1:1 paritätisch; F3 (Stufe 2 / 8 Cr) bleibt ohne Freigabe gesperrt", async () => {
    expect(geminiKatalogParitaetPruefen().ok).toBe(true);
    for (const f of ["F1", "F2", "F4", "F5", "F6", "F7A", "F8", "F9"]) expect(STARTSTUFE[f], f).toBe(1);
    expect(STARTSTUFE.F3).toBe(2);
    expect(Object.hasOwn(STARTSTUFE, "F7B")).toBe(false);

    const bestand = synthBestand();
    const { dispatcher, laufzeit, fetchFn } = testUmgebung({ bestand });
    const f3Ohne = await ausfallVorschlag({
      sitzung: SITZUNG_LT,
      anfrage: { ausfaelle: [{ personId: "x1", von: TAG }] },
      heute: HEUTE,
      ladeBestand: async () => bestand,
      ausgeschlossenAm: offenePersonenAm,
      schalter: SCHALTER_AN,
      funktionenFreigegeben: ["F3"],
      dispatcher,
    });
    expect(f3Ohne.zusammenfassung).toEqual({ verfuegbar: false, text: F3_TEXT });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(laufzeit.limits.stand("p30-raum|0").credits.verbraucht).toBe(0);
    expect(laufzeit.limits.stand("p30-raum|0").budget.verbrauchtMikroEuro).toBe(0);
  });

  it("hält 8/20/35/4 EUR auf den Mikroeuro hart ein (0 stille Überschreitung, 0 Querfinanzierung)", () => {
    expect(GEMINI_TARIF_DECKEL_BE02.intelligence.budgetMikroEuro).toBe(8 * MIKRO_JE_EURO);
    expect(GEMINI_TARIF_DECKEL_BE02.plus.budgetMikroEuro).toBe(20 * MIKRO_JE_EURO);
    expect(GEMINI_TARIF_DECKEL_BE02.max.budgetMikroEuro).toBe(35 * MIKRO_JE_EURO);
    expect(GEMINI_TARIF_DECKEL_BE02.zusatzpaket.budgetErhoehungMikroEuro).toBe(4 * MIKRO_JE_EURO);
    expect(TARIFE.intelligence.budgetMikroEuro).toBe(8 * MIKRO_JE_EURO);
    expect(TARIFE.plus.budgetMikroEuro).toBe(20 * MIKRO_JE_EURO);
    expect(TARIFE.max.budgetMikroEuro).toBe(35 * MIKRO_JE_EURO);
    expect(ZUSATZPAKET.budgetErhoehungMikroEuro).toBe(4 * MIKRO_JE_EURO);

    const tarife = [
      ["intelligence", 0, 8],
      ["plus", 0, 20],
      ["max", 0, 35],
      ["intelligence", 1, 12],
    ];
    for (const [tarifId, zusatz, euro] of tarife) {
      expect(mandantenBudgetGrenzen({ tarifId, zusatzpakete: zusatz }).budgetMikroEuro).toBe(euro * MIKRO_JE_EURO);
      const { laufzeit } = testUmgebung({
        tarifFuer: (b) => (b === "mandant-voll" ? tarifId : b === "mandant-frei" ? "max" : null),
        zusatzpaketeFuer: (b) => (b === "mandant-voll" ? zusatz : 0),
      });
      const ok = laufzeit.limits.reservieren({
        betrieb: "mandant-voll", person: "p1", rolle: "leitung", klasse: "B", tokens: 100,
        fingerprint: `fp-ok-${tarifId}-${zusatz}`, credits: 1, kostenMaxMikroEuro: euro * MIKRO_JE_EURO,
      });
      expect(ok.ok, `${tarifId}+${zusatz}`).toBe(true);
      const ueber = laufzeit.limits.reservieren({
        betrieb: "mandant-voll", person: "p2", rolle: "leitung", klasse: "B", tokens: 100,
        fingerprint: `fp-ueber-${tarifId}-${zusatz}`, credits: 1, kostenMaxMikroEuro: 1,
      });
      expect(ueber, `${tarifId}+${zusatz}`).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "budget" });
      expect(laufzeit.limits.stand("mandant-voll").budget.verbrauchtMikroEuro).toBe(euro * MIKRO_JE_EURO);
      expect(laufzeit.limits.stand("mandant-frei").budget.verbrauchtMikroEuro).toBe(0);
    }
  });
});
