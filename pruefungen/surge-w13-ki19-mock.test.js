/* ==========================================================================
   SURGE-W13 — ALLE 19 CENTRIC INTELLIGENCE KI-FUNKTIONEN MOCK-E2E-PRÜFSUITE
   (53 GATEWAY/gemini_generate, 54-F1..F6, 54-F8..F18, 55-F7A)

   Invariante dieser Prüfsuite:
   - `process.env.CENTRIC_KI_ANBIETER_LIVE` bleibt durchgehend `"aus"`!
   - `globalThis.fetch` ist hart gesperrt (wirft bei jedem echten HTTP-Versuch).
   - 0 echte HTTP-/API-Aufrufe, 0 echte Schlüssel, 0 echte Personendaten.
   - Prüft jede einzelne der 19 BE-02-KI-Funktionen über einen injizierten
     `gemini_generate`-Mock-Provider:
       1. Katalog-Parität (19 Einträge) & `gemini_generate`-Protokoll/Gate
       2. E2E-Mock-Durchlauf aller 19 Funktionen (Gateway & Fachmodule)
       3. Eingabevalidierung & RBAC je Funktion
       4. Mandantentrennung (Tenant Isolation, Alias-HMAC, Notschalter)
       5. Credit- & BE-02-API-Budget-Deckel (8 / 20 / 35 / +4 EUR, 0 Auto-Topup)
       6. Fehlerbehandlung (Live=aus, Schlüssel fehlt, 429/500/503/Timeout/Safety/JSON, Budget leer)
       7. PII-Minimierung & Leck-Prüfung aller ausgehenden Prompts & Antworten
       8. Charakterisierung gefundener Kern-Befunde (ohne Änderung geteilter Kerndateien)
   ========================================================================== */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  GEMINI_ENV_NAMEN,
  GEMINI_FUNKTIONS_KATALOG_19,
  geminiLaufzeitStatus,
  geminiBetriebsStatus,
  geminiKundenCreditStand,
  geminiProduktivBudgetAusEnv,
  geminiBetreiberUebersicht,
  mandantenBudgetGrenzen,
} from "../server/lib/intelligence/transport/gemini-status.mjs";
import {
  GEMINI_TARIF_DECKEL_BE02,
  GEMINI_MODELLKATALOG,
  GEMINI_MODELLKATALOG_QUALITAET,
  geminiRegistryAusKatalog,
  erzeugeGeminiKostenrechner,
} from "../server/lib/intelligence/transport/gemini-katalog.mjs";
import { erzeugeHttpTransport } from "../server/lib/intelligence/transport/http-transport.mjs";
import { geminiGatePruefen, erzeugeProduktivesGeminiGateway } from "../server/lib/intelligence/transport/gemini-server.mjs";
import { erzeugeGeminiLaufzeit } from "../server/lib/intelligence/transport/gemini-laufzeit.mjs";
import {
  geminiKatalogParitaetPruefen,
  geminiWirtschaftlichkeitsBericht,
  geminiAktivierungsVorpruefung,
  erzeugeGeminiFunktionsDispatcher,
  erzeugeProduktivenGeminiDispatcher,
} from "../server/lib/intelligence/transport/gemini-dispatcher.mjs";

import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { Limits } from "../server/lib/intelligence/gateway/limits.mjs";
import { erzeugeLiveAnbieter, LIVE_SCHALTER_NAME, LIVE_SCHLUESSEL_NAME } from "../server/lib/intelligence/gateway/anbieter-live.mjs";
import { AnbieterFehler } from "../server/lib/intelligence/gateway/anbieter.mjs";
import { erzeugeSchluesselbund, SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { STARTSTUFE, startstufe } from "../server/lib/intelligence/gateway/router.mjs";
import { NAMENSPOLITIK_WERTE } from "../server/lib/intelligence/gateway/namenspolitik.mjs";
import { MIKRO_JE_EURO, CREDITS_JE_ART } from "../server/lib/intelligence/credits-vorgaben.mjs";
import { FUNKTIONEN, funktionEintrag } from "../server/lib/intelligence/positivliste.mjs";
import { faktenpaketBilden } from "../server/lib/intelligence/faktenpaket.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";

import { faktenquelleErzeugen } from "../server/lib/engine/rechenkern.mjs";
import { erfuellungsbericht } from "../server/lib/engine/erfuellungsbericht.mjs";
import { planeVorschlag } from "../server/lib/engine/planer.mjs";
import { PLANERTEXT_AN, vorschlagText } from "../server/lib/planer-erklaerung.mjs";
import { satzUebersetzen } from "../server/lib/regel-satz.mjs";
import { vorgabenKonflikte } from "../server/lib/vorgaben-konflikte.mjs";
import { vorgabeProbelauf } from "../server/lib/vorgaben-probelauf.mjs";
import { offenePersonenAm } from "../server/lib/klaerung.mjs";

import { erklaeren, ERKLAERER_TEXT } from "../server/lib/intelligence/funktionen/erklaerer.mjs";
import { ausfallVorschlag, F3_TEXT } from "../server/lib/intelligence/funktionen/ausfallvorschlag.mjs";
import { leitstandFaktenquelle, leitstandMitDispatcher } from "../server/lib/intelligence/funktionen/leitstand-fakten.mjs";
import { nachrichtenEntwurf } from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import { frageAnDaten } from "../server/lib/intelligence/funktionen/fragen-an-daten.mjs";
import { altplanTabelleMaskieren, f7aPaketPruefen } from "../server/lib/intelligence/funktionen/altplan-maskierung.mjs";
import { altplanVorschau, F7A_TEXT } from "../server/lib/intelligence/funktionen/altplan.mjs";
import { schichtmodellFaktenquelle, schichtmodellErklaeren, schichtmodellKennzahlenGeprueft, F8_ERKLAERUNG_NICHT_VERFUEGBAR } from "../server/lib/intelligence/funktionen/schichtmodell-fakten.mjs";
import { erzeugeHilfeEinhaengung } from "../server/lib/intelligence/funktionen/hilfe-einhaengung.mjs";
import { hilfeBeantworten, HILFE_TEXT_NICHT_VERFUEGBAR } from "../server/lib/intelligence/hilfe/assistent.mjs";
import { hilfeGateway, laufenderKiDispatcher } from "../server/lib/intelligence/hilfe/gateway.mjs";
import { personalansatzFaktenquelle, personalansatzMitDispatcher } from "../server/lib/intelligence/funktionen/personalansatz-fakten.mjs";
import { aenderungsuebersicht, meineAenderungen } from "../server/lib/intelligence/funktionen/aenderungsuebersicht.mjs";
import { mitVergleichImLauf, vergleichImLauf } from "../server/lib/intelligence/funktionen/aenderungs-kontext.mjs";
import { begutachten } from "../server/lib/intelligence/funktionen/gutachten.mjs";
import { erzeugeBatchLauf } from "../server/lib/intelligence/funktionen/batch-lauf.mjs";
import { rechenkernGegenrechnungErzeugen } from "../server/lib/intelligence/funktionen/rechenkern-gegenrechnung.mjs";

const JETZT_ISO = "2026-12-26T10:00:00.000Z";
const JETZT_MS = Date.parse(JETZT_ISO);
const HEUTE = "2026-12-26";
const VORTAG = "2026-12-27";
const TAG = "2026-12-28";
const YM = "2026-12";
const AM = "2026-12-01T08:00:00.000Z";
const DEV_BASIS_URL = "https://generativelanguage.googleapis.com/v1beta";

/* Synthetische Testwerte (keine echten Geheimnisse). */
const MOCK_TOKEN = ["mock", "w13", "lokal", "platzhalter", "0123456789abcdef"].join("-");
const MOCK_ALIAS_HEX = Array.from({ length: 32 }, (_, i) => ((i * 7 + 3) & 0xff).toString(16).padStart(2, "0")).join("");
const MOCK_MAC_HEX = Array.from({ length: 32 }, (_, i) => ((251 - i * 5) & 0xff).toString(16).padStart(2, "0")).join("");
const BUND_ENV = Object.freeze({
  [SCHLUESSEL_NAMEN.alias]: MOCK_ALIAS_HEX,
  [SCHLUESSEL_NAMEN.mac]: MOCK_MAC_HEX,
});
const VERSIONEN = Object.freeze({ engine: "1.0", regelstand: "2026-12", tarifstand: "2026-12" });
const SCHALTER_AN = Object.freeze({ prozess: () => "an", laufzeit: () => "an" });
const NAMENSPOLITIK = Object.freeze({ version: "np-1", ...NAMENSPOLITIK_WERTE });

const ALLE_18_CODES = Object.freeze([
  "F1", "F2", "F3", "F4", "F5", "F6", "F7A", "F8", "F9",
  "F10", "F11", "F12", "F13", "F14", "F15", "F16", "F17", "F18",
]);
const ALLE_19_IDS = Object.freeze([
  "53", "54-F1", "54-F2", "54-F3", "54-F4", "54-F5", "54-F6", "54-F8", "54-F9",
  "54-F10", "54-F11", "54-F12", "54-F13", "54-F14", "54-F15", "54-F16", "54-F17", "54-F18", "55-F7A",
]);

/* Verbotene PII-Sonden (stets gesperrt) vs. eigene Betriebsnamen (im KN-1-Pfad nur bei personenbezug: true erlaubt, nie bei personenbezug: false). */
const PII_SONDEN_ALPHA = Object.freeze([
  "HISC",
  "HSCH",
  "KOWA",
  "KWAL",
  "SETA",
  "884421",
  "884422",
  "884423",
  "1984-05-19",
  "19.05.1984",
  "hildegard.schattenhofer@klinik-geheim.invalid",
  "korbinian.waldkirch@klinik-geheim.invalid",
  "99887766",
  "DE89370400440532013000",
  "Lindenallee",
  "Nordkueste",
  "Influenza",
  "J11",
  "Schwangerschaft",
  "Mutterschutz",
  "Schwerbehinderung",
  "pers_geheim_77",
  MOCK_TOKEN,
  MOCK_ALIAS_HEX,
  MOCK_MAC_HEX,
]);
const EIGENE_NAMEN_ALPHA = Object.freeze([
  "Hildegard",
  "Schattenhofer",
  "Korbinian",
  "Waldkirch",
  "Seraphina",
  "Tannenberg",
]);

function bauePerson(id, vorname, nachname, rolle = "mitarbeiter", extra = {}) {
  return {
    id,
    vorname,
    nachname,
    kuerzel: `${vorname.slice(0, 2)}${nachname.slice(0, 2)}`.toUpperCase(),
    rolle,
    bereich: "e1",
    wochenstunden: 38,
    teilzeit: false,
    springer: false,
    imSchichtdienst: rolle === "mitarbeiter",
    qualifikationen: ["PFK"],
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    ...extra,
  };
}

function baueMandant(id = "m-alpha", name = "Klinikum Nordkueste", extra = {}) {
  const einheiten = [
    { id: "e1", name: "Intensivstation Sonnenblick", versatzTage: 0, pool: false, bedarf: { F: { mo_do: 2, fr: 2, sa: 2, so: 2 }, S: { mo_do: 1, fr: 1, sa: 1, so: 1 } } },
    { id: "e2", name: "Springerpool Westwind", versatzTage: 2, pool: true },
  ];
  const zusatzTeam = Array.from({ length: 6 }, (_, i) => bauePerson(
    `t${i + 1}`,
    `Fachkraft${i + 1}`,
    `Musterteam${i + 1}`,
    "mitarbeiter",
    {
      personalnummer: `77010${i}`,
      email: `team${i + 1}@intern-muster.invalid`,
    },
  ));
  return {
    id,
    name,
    bundesland: "HB",
    tarif: "enterprise",
    preisversion: "2026-12-24",
    anker: "2026-01-05",
    anschrift: { strasse: "Lindenallee 42", ort: "28195 Bremen" },
    zyklus: { tage: ["F", "F", "S", "S", "-", "-", "-"] },
    einheiten,
    qualifikationen: [
      { id: "PFK", kurz: "PFK", name: "Pflegefachkraft" },
      { id: "IMPF", kurz: "IMPF", name: "Masernschutz", nurStatus: true },
    ],
    dienstarten: [
      { id: "F", kurz: "F", name: "Frühdienst", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } },
      { id: "S", kurz: "S", name: "Spätdienst", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "N", kurz: "N", name: "Nachtdienst", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    ],
    vorgaben: [
      {
        id: "vg-min-n", name: "MindestNacht", status: "aktiv", regelart: "zaehlregel",
        parameter: { ereignis: "N", fenster: { art: "kalendermonat" }, richtung: "mindestens", grenze: 9 },
        geltung: { art: "betrieb" }, bezug: "monat", staerke: "muss", prioritaet: 1, grundlage: { art: "hausregel" },
      },
      {
        id: "vg-max-n", name: "MaximalNacht", status: "aktiv", regelart: "zaehlregel",
        parameter: { ereignis: "N", fenster: { art: "kalendermonat" }, richtung: "hoechstens", grenze: 3 },
        geltung: { art: "betrieb" }, bezug: "monat", staerke: "muss", prioritaet: 1, grundlage: { art: "hausregel" },
      },
    ],
    personen: [
      bauePerson("lt", "Hildegard", "Schattenhofer", "leitung", {
        imSchichtdienst: false,
        personalnummer: "884421",
        geburtsdatum: "1984-05-19",
        email: "hildegard.schattenhofer@klinik-geheim.invalid",
        telefon: "+49 421 99887766",
        iban: "DE89370400440532013000",
        anschrift: "Lindenallee 42, 28195 Bremen",
      }),
      bauePerson("pl", "Korbinian", "Waldkirch", "planer", {
        imSchichtdienst: false,
        personalnummer: "884422",
        email: "korbinian.waldkirch@klinik-geheim.invalid",
      }),
      bauePerson("br", "Seraphina", "Tannenberg", "betriebsrat", {
        imSchichtdienst: false,
        personalnummer: "884423",
      }),
      bauePerson("pers_geheim_77", "wendelin", "osterbrink", "mitarbeiter", {
        personalnummer: "884477",
        mutterschutz: { gemeldet: true },
        schwerbehindert: true,
      }),
      bauePerson("ma2", "friederike", "moorbach", "mitarbeiter", {
        personalnummer: "884488",
      }),
      ...zusatzTeam,
    ],
    abweichungen: {
      [`pers_geheim_77|${TAG}`]: "F",
      [`ma2|${VORTAG}`]: "N",
      [`ma2|${TAG}`]: "F",
      [`t1|${TAG}`]: "F",
      [`t2|${TAG}`]: "S",
    },
    abwesenheiten: [
      { id: "ab-krank-1", personId: "t3", von: TAG, bis: TAG, art: "krank", grund: "Influenza J11", anmerkung: "Schwangerschaft / Schwerbehinderung GdB 60" },
    ],
    krankmeldungen: [
      { id: "km-1", personId: "t4", von: TAG, bis: TAG, status: "eingegangen", verlauf: [], notiz: "Mutterschutz Attest" },
    ],
    anfragen: [
      { id: "anf-1", personId: "t1", typ: "tausch", status: "offen", datum: HEUTE },
    ],
    nachrichten: [],
    notrufe: [],
    einstellungen: {
      ruhezeit: 11,
      maxFolge: 6,
      veroeffentlichtBis: "2027-01-31",
      kiSteuerung: {
        betrieb: { an: true, am: AM, vonRolle: "leitung" },
        betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
        funktionen: Object.fromEntries(ALLE_18_CODES.map((c) => [c, { an: true, am: AM, vonRolle: "leitung" }])),
      },
    },
    ...extra,
  };
}

function baueBestand() {
  const alpha = baueMandant("m-alpha", "Klinikum Nordkueste");
  const beta = baueMandant("m-beta", "Seniorenstift Alpenblick", {
    personen: [
      bauePerson("lt-b", "Benedikt", "Gipfelsturm", "leitung", { imSchichtdienst: false, personalnummer: "660001" }),
      bauePerson("pl-b", "Marlene", "Tiefenbach", "planer", { imSchichtdienst: false, personalnummer: "660002" }),
      bauePerson("only_in_beta", "Quirin", "Fremdmandant", "mitarbeiter", { personalnummer: "660099" }),
      ...Array.from({ length: 5 }, (_, i) => bauePerson(`tb${i + 1}`, `BetaKraft${i + 1}`, `BetaHaus${i + 1}`, "mitarbeiter")),
    ],
  });
  return { alpha, beta };
}

function jsonResponse(daten, status = 200) {
  return new Response(JSON.stringify(daten), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

/**
 * Erzeugt einen realistischen, schema- und prüferkonformen `gemini_generate`-Antworttext
 * ausschließlich aus den im Faktenpaket übergebenen Zahlenfakten (keine Zahlwörter, keine PII).
 */
function sichererMockAntwortText(nutzlastText) {
  try {
    const parsed = JSON.parse(nutzlastText);
    const nutzerJson = parsed?.contents?.[0]?.parts?.[0]?.text;
    const innen = nutzerJson ? JSON.parse(nutzerJson) : null;
    const paket = innen?.paket;
    if (innen?.funktion === "F6" && Array.isArray(paket?.fremdtext)) {
      const abfragenBlock = paket.fremdtext.find((b) => typeof b?.text === "string" && b.text.startsWith("Abfragen: "));
      if (abfragenBlock) {
        return "besetzung_tag";
      }
    }
    const kennzahl = Array.isArray(paket?.fakten)
      ? paket.fakten.find((f) => f && f.feld === "kennzahl.wert" && f.art === "zahl" && typeof f.wert === "number")
      : null;
    if (kennzahl && innen?.funktion !== "F16" && innen?.funktion !== "F17" && innen?.funktion !== "F8") {
      return `Gepruefte Auswertung vorab: kennzahl.wert ${kennzahl.wert}.`;
    }
  } catch {
    /* Fallback auf reinen, zahlenfreien Satz */
  }
  return "Gepruefte Auswertung aus den vorliegenden Fakten erstellt.";
}

/**
 * Baut einen vollständigen, isolierten `gemini_generate`-Mock-Stack (Transport + Gateway +
 * F9-Hilfe-Einhängung + Dispatcher), OHNE `process.env.CENTRIC_KI_ANBIETER_LIVE` auf `"ja"` zu setzen!
 */
function baueGeminiGenerateMockStack(opts = {}) {
  const {
    raume = null,
    tarifFuer = () => "intelligence",
    zusatzpaketeFuer = () => 0,
    fetchImpl = null,
    schluessel = MOCK_TOKEN,
    profil = "standard",
    vergleichStand = null,
    notschalter = "",
    gesamtHartTagesKostenMikroEuro = 50 * MIKRO_JE_EURO,
    gesamtHartMonatsKostenMikroEuro = 200 * MIKRO_JE_EURO,
    maxWiederholungen = 0,
  } = opts;
  const szenarioParameterF14 = Object.hasOwn(opts, "szenarioParameterF14")
    ? opts.szenarioParameterF14
    : { personalansatz: -1, abwesenheitsquote: 20 };
  const { alpha, beta } = baueBestand();
  const raumMap = raume || new Map([
    ["raum-alpha", { version: 9, mandanten: [alpha] }],
    ["raum-beta", { version: 9, mandanten: [beta] }],
  ]);

  const httpAufrufe = [];
  const auditEreignisse = [];

  const standardFetch = async (url, init = {}) => {
    const bodyText = String(init.body ?? "");
    httpAufrufe.push({
      url: String(url),
      method: init.method,
      headers: { ...(init.headers || {}) },
      bodyText,
    });
    const antwortText = sichererMockAntwortText(bodyText);
    return jsonResponse({
      candidates: [{
        finishReason: "STOP",
        content: {
          parts: [
            { thought: true, text: "Interner Denkpfad darf niemals in der Ausgabe landen." },
            { text: JSON.stringify({ text: antwortText }) },
          ],
        },
      }],
      usageMetadata: {
        promptTokenCount: 120,
        cachedContentTokenCount: 30,
        candidatesTokenCount: 25,
        thoughtsTokenCount: 15,
      },
    });
  };

  const effektivesFetch = fetchImpl
    ? async (url, init = {}) => {
      httpAufrufe.push({
        url: String(url),
        method: init.method,
        headers: { ...(init.headers || {}) },
        bodyText: String(init.body ?? ""),
      });
      return fetchImpl(url, init);
    }
    : standardFetch;

  const katalog = profil === "qualitaet" ? GEMINI_MODELLKATALOG_QUALITAET : GEMINI_MODELLKATALOG;
  const registry = geminiRegistryAusKatalog({ katalog });
  const kostenrechner = erzeugeGeminiKostenrechner({
    registry,
    katalog,
    ausgabeTokenMax: 8_000,
    aufschlag: 1.0,
    euroJeUsd: 1.0,
  });

  const transport = erzeugeHttpTransport({
    basisUrl: DEV_BASIS_URL,
    protokoll: "gemini_generate",
    fristMs: 2_000,
    fetchFn: effektivesFetch,
    netzFreigabe: false,
    jetzt: () => JETZT_MS,
  });

  /* Mock-Anbieter-Adapter delegiert direkt an den echten `gemini_generate`-HTTP-Transport,
     waehrend `process.env.CENTRIC_KI_ANBIETER_LIVE` strikt `"aus"` bleibt! */
  const mockGeminiAnbieter = Object.freeze({
    id: "mock_gemini_generate",
    modellOrt: /** @type {const} */ ("extern"),
    async erzeuge(eingabe) {
      if (typeof schluessel !== "string" || schluessel.replace(/\s+/g, "").length < 20
        || schluessel === MOCK_ALIAS_HEX || schluessel === MOCK_MAC_HEX) {
        throw new AnbieterFehler("nicht_freigegeben", "nicht freigegeben", { vorTransport: true });
      }
      const r = await transport({
        modell: eingabe.modellKennung,
        maxAusgabeTokens: eingabe.maxAusgabeTokens,
        funktion: eingabe.funktion,
        stufe: eingabe.stufe,
        schemaVersion: eingabe.schemaVersion,
        paket: eingabe.paket,
        fremdtext: eingabe.fremdtext ?? null,
        schluessel,
        signal: eingabe.signal,
      });
      const st = r && typeof r === "object" ? r.status : 503;
      if (st === 408) throw new AnbieterFehler("zeit", "Zeitueberschreitung");
      if (st === 413) throw new AnbieterFehler("zu_gross", "Eingabegrenze");
      if (st === 429) throw new AnbieterFehler("begrenzt", "Ratenbegrenzung");
      if (st >= 400 && st < 500) throw new AnbieterFehler("ungueltig", "Ungueltig");
      if (st < 200 || st > 299 || !r.daten) throw new AnbieterFehler("nicht_verfuegbar", "Nicht verfuegbar");
      if (r.daten.abbruch === "laenge") throw new AnbieterFehler("zu_gross", "Ausgabegrenze");
      return { ausgabe: r.daten.ausgabe, nutzung: r.daten.nutzung };
    },
  });

  const grenzenFuer = (betriebKey) => {
    const tarifId = tarifFuer(betriebKey);
    if (!tarifId) return null;
    const g = mandantenBudgetGrenzen({ tarifId, zusatzpakete: zusatzpaketeFuer(betriebKey) });
    return g ? { credits: g.credits, budgetMikroEuro: g.budgetMikroEuro } : null;
  };

  const limits = new Limits({
    jetzt: () => JETZT_MS,
    tarifFuer,
    grenzenFuer,
    gesamtTagesCredits: 50_000,
    gesamtHartTagesCredits: 100_000,
    gesamtHartTagesKostenMikroEuro,
    gesamtHartMonatsKostenMikroEuro,
    personJeStunde: { leitung: 500, planer: 500, mitarbeiter: 500 },
    personJeTag: { leitung: 1000, planer: 1000, mitarbeiter: 1000 },
    gleicheAnfrageJe10Min: 500,
    senke: async () => {},
  });
  limits.ladeStand({ betriebe: {}, gesamt: { tag: HEUTE, credits: 0, kostenTag: 0 } });

  const ladeBestand = async (raum) => {
    const b = raumMap.get(raum);
    if (!b) throw new Error("RAUM_UNBEKANNT");
    return structuredClone(b);
  };

  const kernQuelle = faktenquelleErzeugen({
    heute: () => HEUTE,
    vergleich: () => vergleichImLauf() || vergleichStand,
  });
  const leitstandQuelle = leitstandFaktenquelle(() => HEUTE);
  const schichtQuelle = schichtmodellFaktenquelle(() => HEUTE);
  const paQuelle = personalansatzFaktenquelle(() => HEUTE, { parameter: szenarioParameterF14, imTarif: true });

  let letzteSicht = alpha;
  const faktenquelle = (a) => {
    letzteSicht = a.sicht;
    if (a.funktion === "F4" || a.funktion === "F11" || a.funktion === "F12") return leitstandQuelle(a);
    if (a.funktion === "F8") return schichtQuelle(a);
    if (a.funktion === "F10" || a.funktion === "F14") return paQuelle(a);
    return kernQuelle(a);
  };

  const gegenrechnung = rechenkernGegenrechnungErzeugen({
    sichtFuer: () => letzteSicht,
    heute: () => HEUTE,
    vergleich: () => vergleichImLauf() || vergleichStand,
    personalansatz: () => ({ parameter: szenarioParameterF14, imTarif: true }),
  });

  const betriebAktiv = (sitzung) => {
    if (!sitzung || sitzung.demo === true || sitzung.nurSicherung === true || sitzung.intelligence === true || sitzung.platzhalter === true) {
      return false;
    }
    if (!notschalter) return true;
    const eintraege = notschalter.split(/[\s,]+/).filter(Boolean);
    const b = raumMap.get(sitzung.bestand);
    const m = b?.mandanten?.[Number(sitzung.betrieb ?? 0)];
    const mid = m?.id || sitzung.mandantId || "";
    return !eintraege.includes(`${sitzung.bestand}/${mid}`);
  };

  const bund = erzeugeSchluesselbund({ env: BUND_ENV });
  const audit = erzeugeAudit({ senke: (e) => auditEreignisse.push(e), jetzt: () => JETZT_MS });
  const zeiten = { stufeMs: 2_000, deadlineMs: 5_000, maxWiederholungen, minRestMs: 0 };
  let auftragZaehler = 0;
  const zufallId = () => `w13-auftrag-${String(++auftragZaehler).padStart(4, "0")}`;

  const gateway = erzeugeGateway({
    anbieter: mockGeminiAnbieter,
    ladeBestand,
    schluesselbund: bund,
    registry,
    ausgabeTokenMax: 8_000,
    versionen: VERSIONEN,
    limits,
    audit,
    schalter: SCHALTER_AN,
    betriebAktiv,
    funktionenFreigegeben: ALLE_18_CODES,
    namenspolitik: NAMENSPOLITIK,
    faktenquelle,
    gegenrechnung,
    zeiten,
    schlafen: async () => {},
    jetzt: () => JETZT_MS,
    zufallId,
    requireHartTagesKosten: true,
    kostenMaxJeStufe: (s) => kostenrechner.kostenMaxJeStufe(s),
    kostenIst: (s, n) => kostenrechner.kostenIst(s, n),
  });

  const hilfeEinhaengung = erzeugeHilfeEinhaengung({
    anbieter: mockGeminiAnbieter,
    ladeBestand,
    schluesselbund: bund,
    registry,
    ausgabeTokenMax: 8_000,
    versionen: VERSIONEN,
    limits,
    audit,
    schalter: SCHALTER_AN,
    betriebAktiv,
    namenspolitik: NAMENSPOLITIK,
    zeiten,
    schlafen: async () => {},
    jetzt: () => JETZT_MS,
    zufallId,
    requireHartTagesKosten: true,
    kostenMaxJeStufe: (s) => kostenrechner.kostenMaxJeStufe(s),
    kostenIst: (s, n) => kostenrechner.kostenIst(s, n),
  });

  const dispatcher = Object.freeze({
    status: () => Object.freeze({
      bereit: true,
      fehlend: Object.freeze([]),
      anbieter: "google_gemini",
      protokoll: "gemini_generate",
      region: "global",
      euDatenresidenz: false,
      paritaetOk: true,
    }),
    hilfeGateway: () => hilfeEinhaengung.hilfeGateway(),
    async ausfuehren(eingabe) {
      const funktion = eingabe && typeof eingabe.funktion === "string" ? eingabe.funktion.trim() : "";
      const rueckfall = eingabe && typeof eingabe.deterministischerRueckfall === "function"
        ? eingabe.deterministischerRueckfall
        : null;
      if (!funktion || !Object.hasOwn(STARTSTUFE, funktion)) {
        return Object.freeze({ ok: false, modus: "abgelehnt", code: "FUNKTION_NICHT_IM_BE02_KATALOG", ergebnis: null });
      }
      if (eingabe.anfrage !== undefined && (!eingabe.anfrage || typeof eingabe.anfrage !== "object" || Array.isArray(eingabe.anfrage))) {
        return Object.freeze({ ok: false, modus: "abgelehnt", code: "ANFRAGE_UNGUELTIG", ergebnis: null });
      }
      try {
        const ziel = funktion === "F9" ? hilfeEinhaengung.hilfeGateway() : gateway;
        const anfrage = eingabe.anfrage ? { ...eingabe.anfrage, funktion } : { funktion, eingabe: {} };
        const ergebnis = await ziel.ausfuehren(eingabe.sitzung, anfrage);
        return Object.freeze({ ok: true, modus: "gemini_gateway", funktion, stufe: startstufe(funktion), ergebnis });
      } catch (err) {
        const grund = err && typeof err.code === "string" ? err.code : "GATEWAY_FEHLER";
        if (rueckfall) {
          return Object.freeze({ ok: true, modus: "deterministisch_rueckfall", grund, ergebnis: await rueckfall() });
        }
        return Object.freeze({ ok: false, modus: "fehler", grund, ergebnis: null });
      }
    },
  });

  return {
    alpha,
    beta,
    raumMap,
    ladeBestand,
    bund,
    registry,
    kostenrechner,
    limits,
    gateway,
    hilfeGw: hilfeEinhaengung.hilfeGateway(),
    dispatcher,
    httpAufrufe,
    auditEreignisse,
    faktenquelle,
  };
}

function gueltigesF7aMaskenPaket(mandant, raum = "raum-alpha") {
  const sp = sperrlisteBilden(mandant, { raum });
  const maskiert = altplanTabelleMaskieren({
    tabelle: [["Personalnummer", "Datum", "Kuerzel"], ["884477", "28.12.2026", "F"]],
    sperrliste: sp,
    proben: 1,
  });
  expect(maskiert.ok).toBe(true);
  return JSON.stringify(maskiert.paket);
}

/** Liefert für jeden der 18 Funktionscodes eine gültige Gateway-Standardanfrage. */
function baueGueltigeAnfrageFuerFunktion(code, mandant, raum = "raum-alpha") {
  const stufe = startstufe(code);
  const freigabe = stufe >= 2 ? { creditsFreigabe: 8 } : {};
  switch (code) {
    case "F5":
      return { funktion: "F5", eingabe: { fremdtext: ["Stichworte: Teamsitzung am Freitag"] } };
    case "F6":
      return { funktion: "F6", eingabe: { zeitraum: { von: TAG, bis: TAG }, fremdtext: ["Frage: Wie ist die Besetzung?"] } };
    case "F7A":
      return { funktion: "F7A", eingabe: { zeitraum: { von: TAG, bis: TAG }, fremdtext: [gueltigesF7aMaskenPaket(mandant, raum)] } };
    case "F9":
      return { funktion: "F9", eingabe: { fremdtext: ["Frage: Wie funktioniert Einstempeln?", "Hilfetext h1: Einstempeln im Dienstplan."] } };
    case "F16":
      return { funktion: "F16", eingabe: { zeitraum: { von: HEUTE, bis: HEUTE }, fremdtext: ["Nach Nachtdienst kein Frühdienst"] } };
    case "F1":
      return { funktion: "F1", eingabe: { zeitraum: { von: TAG, bis: TAG } }, bezug: { datum: TAG, personId: "pers_geheim_77" } };
    case "F2":
      return { funktion: "F2", eingabe: { zeitraum: { von: TAG, bis: TAG } }, bezug: { datum: TAG, einheitId: "e1" } };
    default:
      return { funktion: code, eingabe: { zeitraum: { von: HEUTE, bis: TAG } }, ...freigabe };
  }
}

beforeEach(() => {
  vi.stubEnv(LIVE_SCHALTER_NAME, "aus");
  vi.stubGlobal("fetch", vi.fn(async () => {
    throw new Error("ECHTER_NETZAUFRUF_VERBOTEN");
  }));
  expect(process.env[LIVE_SCHALTER_NAME]).toBe("aus");
});

afterEach(() => {
  expect(process.env[LIVE_SCHALTER_NAME]).toBe("aus");
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/* ==========================================================================
   1. KATALOG-PARITÄT (19 FUNKTIONEN) & 53 (gemini_generate) GATE / TRANSPORT
   ========================================================================== */
describe("W13 §1: 19-Funktions-Katalog-Parität & 53 (gemini_generate) Fail-Closed-Gate", () => {
  it("enthält exakt alle 19 BE-02-KI-Funktionen (53 + 18 Fachfunktionen) und schließt 55-F7B / 58 strikt aus", () => {
    expect(process.env.CENTRIC_KI_ANBIETER_LIVE).toBe("aus");
    const paritaet = geminiKatalogParitaetPruefen();
    expect(paritaet).toEqual({
      ok: true,
      anzahlGesamt: 19,
      anzahlFunktionen: 18,
      doppelteCodes: [],
      fehlendImKatalog: [],
      fehlendInStartstufe: [],
      fehlendInTokenLimits: [],
      stufenAbweichungen: [],
      lokaleWegeAusgeschlossen: true,
    });
    expect(GEMINI_FUNKTIONS_KATALOG_19.map((e) => e.id)).toEqual(ALLE_19_IDS);
    for (const code of ALLE_18_CODES) {
      expect(funktionEintrag(code), code).toBe(FUNKTIONEN[code]);
      expect(STARTSTUFE[code], code).toBe(GEMINI_FUNKTIONS_KATALOG_19.find((e) => e.code === code)?.stufe);
    }
    for (const verboten of ["F7B", "55-F7B", "58", "__proto__", "constructor"]) {
      expect(funktionEintrag(verboten)).toBeNull();
      expect(startstufe(verboten)).toBeNull();
    }
  });

  it("53 (GATEWAY): mit CENTRIC_KI_ANBIETER_LIVE=aus bleiben alle produktiven Einstiege strikt geschlossen (0 HTTP-Aufrufe)", async () => {
    const envAus = {
      [LIVE_SCHALTER_NAME]: "aus",
      [LIVE_SCHLUESSEL_NAME]: MOCK_TOKEN,
      [GEMINI_ENV_NAMEN.endpunkt]: "gemini_generate",
      [GEMINI_ENV_NAMEN.globalFreigabe]: "ja",
      [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-24",
      [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "70",
      ...BUND_ENV,
    };

    const status = geminiLaufzeitStatus(envAus, () => JETZT_MS);
    expect(status.bereit).toBe(false);
    expect(status.protokoll).toBe("gemini_generate");
    expect(status.fehlend).toContain("LIVE_SCHALTER_AUS");
    expect(geminiGatePruefen(envAus, () => JETZT_MS).offen).toBe(false);
    expect(geminiBetriebsStatus(envAus).bereit).toBe(false);
    expect(geminiAktivierungsVorpruefung(envAus).bereit).toBe(false);

    const fetchSpy = vi.fn();
    const lzAus = erzeugeGeminiLaufzeit({
      env: envAus,
      jetzt: () => JETZT_MS,
      ladeBestand: async () => ({ mandanten: [] }),
      schluesselbund: erzeugeSchluesselbund({ env: BUND_ENV }),
      audit: erzeugeAudit({ senke: () => {}, jetzt: () => JETZT_MS }),
      versionen: VERSIONEN,
      tarifFuer: () => "intelligence",
      senke: async () => {},
      startStand: { betriebe: {}, gesamt: { tag: HEUTE, credits: 0, kostenTag: 0 } },
      fetchFn: fetchSpy,
    });
    expect(lzAus.gateOffen).toBe(false);
    await expect(lzAus.anbieter.erzeuge({
      modellKennung: "gemini-3.5-flash-lite",
      maxAusgabeTokens: 256,
      funktion: "F1",
      stufe: 1,
      schemaVersion: "1.0",
      paket: { fakten: [] },
    })).rejects.toMatchObject({ vorTransport: true });

    expect(erzeugeProduktivesGeminiGateway({
      env: envAus,
      jetzt: () => JETZT_MS,
      ladeBestand: async () => ({ mandanten: [] }),
      tarifFuer: () => "intelligence",
      senke: async () => {},
      auditSenke: () => {},
      fetchFn: fetchSpy,
    })).toBeNull();
    expect(erzeugeProduktivenGeminiDispatcher({ env: envAus, fetchFn: fetchSpy })).toBeNull();
    expect(hilfeGateway()).toBeNull();
    expect(laufenderKiDispatcher()).toBeNull();

    const disp = erzeugeGeminiFunktionsDispatcher({
      env: envAus,
      jetzt: () => JETZT_MS,
      ladeBestand: async () => ({ mandanten: [] }),
      schluesselbund: erzeugeSchluesselbund({ env: BUND_ENV }),
      audit: erzeugeAudit({ senke: () => {}, jetzt: () => JETZT_MS }),
      versionen: VERSIONEN,
      tarifFuer: () => "intelligence",
      senke: async () => {},
      fetchFn: fetchSpy,
    });
    expect(disp.status().bereit).toBe(false);
    expect(disp.hilfeGateway()).toBeNull();
    for (const code of ALLE_18_CODES) {
      const rOhne = await disp.ausfuehren({ funktion: code, anfrage: { eingabe: {} } });
      expect(rOhne, code).toMatchObject({ ok: false, modus: "gesperrt", grund: "GATE_GESCHLOSSEN", ergebnis: null });
      const rMit = await disp.ausfuehren({
        funktion: code,
        anfrage: { eingabe: {} },
        deterministischerRueckfall: () => ({ deterministisch: code }),
      });
      expect(rMit, code).toMatchObject({
        ok: true,
        modus: "deterministisch_rueckfall",
        grund: "GATE_GESCHLOSSEN",
        ergebnis: { deterministisch: code },
      });
    }
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("53 (gemini_generate): prüft x-goog-api-key, Thought-Filterung, Token-Vollabrechnung, SSRF-Schutz & Geheimnisschutz", async () => {
    expect(process.env.CENTRIC_KI_ANBIETER_LIVE).toBe("aus");
    for (const badUrl of [
      "http://generativelanguage.googleapis.com/v1beta",
      "https://localhost/v1beta",
      "https://127.0.0.1/v1beta",
      "https://169.254.169.254/v1beta",
      "https://10.0.0.1/v1beta",
      ["https://", "user", ":", "pass", "@generativelanguage.googleapis.com/v1beta"].join(""),
      "https://generativelanguage.googleapis.com/v1beta?key=leak",
    ]) {
      expect(() => erzeugeHttpTransport({
        basisUrl: badUrl,
        protokoll: "gemini_generate",
        fetchFn: async () => jsonResponse({}),
      }), badUrl).toThrow("TRANSPORT_URL_UNGUELTIG");
    }
    expect(() => erzeugeHttpTransport({
      basisUrl: DEV_BASIS_URL,
      protokoll: "gemini_generate",
    })).toThrow("TRANSPORT_GESPERRT");

    const gesehen = [];
    const transport = erzeugeHttpTransport({
      basisUrl: DEV_BASIS_URL,
      protokoll: "gemini_generate",
      fetchFn: async (url, init) => {
        gesehen.push({ url: String(url), headers: init.headers, body: String(init.body) });
        return jsonResponse({
          candidates: [{
            finishReason: "STOP",
            content: {
              parts: [
                { thought: true, text: "Geheime interne Reasoning-Kette" },
                { text: JSON.stringify({ text: "Sauberer Entwurf." }) },
              ],
            },
          }],
          usageMetadata: {
            promptTokenCount: 250,
            cachedContentTokenCount: 50,
            candidatesTokenCount: 40,
            thoughtsTokenCount: 60,
          },
        });
      },
    });

    const res = await transport({
      modell: "gemini-3.5-flash-lite",
      maxAusgabeTokens: 512,
      funktion: "F1",
      stufe: 1,
      schemaVersion: "1.0",
      paket: { fakten: [] },
      schluessel: MOCK_TOKEN,
    });
    expect(res.status).toBe(200);
    expect(res.daten.ausgabe).toEqual({ text: "Sauberer Entwurf." });
    expect(JSON.stringify(res.daten.ausgabe)).not.toContain("Reasoning-Kette");
    expect(res.daten.nutzung).toEqual({
      eingabeToken: 250,
      eingabeGesamt: 250,
      eingabeUncached: 200,
      cache: 50,
      toolUse: 0,
      ausgabeToken: 100,
      ausgabeGesamt: 100,
      ausgabeKandidaten: 40,
      thinking: 60,
      gesamt: 350,
    });
    expect(gesehen).toHaveLength(1);
    expect(gesehen[0].url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent");
    expect(gesehen[0].headers["x-goog-api-key"]).toBe(MOCK_TOKEN);
    expect(gesehen[0].headers.authorization).toBeUndefined();
    expect(gesehen[0].url).not.toContain(MOCK_TOKEN);
    expect(gesehen[0].body).not.toContain(MOCK_TOKEN);

    /* Service-Account-JSON auf gemini_generate muss fail-closed mit 401 abgewiesen werden. */
    const saRes = await transport({
      modell: "gemini-3.5-flash-lite",
      maxAusgabeTokens: 512,
      schluessel: JSON.stringify({ type: "service_account", private_key: "x".repeat(80) }),
    });
    expect(saRes).toEqual({ status: 401 });
  });
});

/* ==========================================================================
   2. E2E-MOCK-DURCHLAUF ALLER 19 FUNKTIONEN (GATEWAY + FACHMODULE)
   ========================================================================== */
describe("W13 §2: E2E-Mock-Durchlauf jeder einzelnen der 19 KI-Funktionen (CENTRIC_KI_ANBIETER_LIVE=aus)", () => {
  it.each(GEMINI_FUNKTIONS_KATALOG_19)(
    "führt $id ($code — $titel) über den gemini_generate-Mock-Stack Ende-zu-Ende mit Pflichtkennzeichnung aus",
    async (eintrag) => {
      expect(process.env.CENTRIC_KI_ANBIETER_LIVE).toBe("aus");
      const vergleichAlt = baueMandant("m-alpha", "Klinikum Nordkueste", { abweichungen: {} });
      const stack = baueGeminiGenerateMockStack({ vergleichStand: vergleichAlt });
      const sitzung = { rolle: "leitung", person: "lt", bestand: "raum-alpha", betrieb: 0, mandantId: "m-alpha" };

      if (eintrag.code === "GATEWAY") {
        /* 53: Zentrales Gemini-Gateway (Vorabanzeige + Laufzeit-Kostendeckel + Wirtschaftlichkeit) */
        const vorabStufe1 = await stack.gateway.vorab(sitzung, { funktion: "F1" });
        expect(vorabStufe1).toMatchObject({ credits: 1, bestaetigen: false, moeglich: true });
        const vorabStufe2 = await stack.gateway.vorab(sitzung, { funktion: "F18" });
        expect(vorabStufe2).toMatchObject({ credits: 8, bestaetigen: true, moeglich: true });
        const bericht = geminiWirtschaftlichkeitsBericht({ euResidenz: false, profil: "qualitaet" });
        expect(bericht.ok).toBe(true);
        expect(bericht.alleTarifeDeckenCredits).toBe(true);
        return;
      }

      const anfrage = baueGueltigeAnfrageFuerFunktion(eintrag.code, stack.alpha, "raum-alpha");
      const r = await stack.dispatcher.ausfuehren({
        funktion: eintrag.code,
        sitzung,
        anfrage,
      });

      expect(r.ok, eintrag.id).toBe(true);
      expect(r.modus).toBe("gemini_gateway");
      expect(r.stufe).toBe(eintrag.stufe);
      expect(r.ergebnis.status).toBe("fertig");
      expect(r.ergebnis.kennzeichnung).toEqual({
        kiGestuetzt: true,
        entwurf: true,
        veroeffentlicht: false,
        geprueft: true,
      });
      expect(typeof r.ergebnis.ergebnis.text).toBe("string");
      expect(r.ergebnis.ergebnis.text.length).toBeGreaterThan(5);

      expect(stack.httpAufrufe).toHaveLength(1);
      const erwartetesModell = eintrag.stufe === 2 ? "gemini-4-hydrogen" : "gemini-3.5-flash-lite";
      expect(stack.httpAufrufe[0].url).toBe(`${DEV_BASIS_URL}/models/${erwartetesModell}:generateContent`);
      expect(stack.httpAufrufe[0].headers["x-goog-api-key"]).toBe(MOCK_TOKEN);

      const erwarteteCredits = eintrag.stufe === 2 ? CREDITS_JE_ART.erweitert : CREDITS_JE_ART.einfach;
      expect(stack.limits.stand("raum-alpha|0").credits.verbraucht).toBe(erwarteteCredits);
      expect(stack.limits.stand("raum-alpha|0").budget.verbrauchtMikroEuro).toBeGreaterThan(0);
    },
  );

  it("deckt zusätzlich alle Fachmodul-Einstiege (F1..F18 + F7A) sowohl deterministisch als auch mit gemini_generate-Mock ab", async () => {
    const vergleichAlt = baueMandant("m-alpha", "Klinikum Nordkueste", { abweichungen: {} });
    const stack = baueGeminiGenerateMockStack({ tarifFuer: () => "max", vergleichStand: vergleichAlt });
    const sitzLt = { rolle: "leitung", person: "lt", bestand: "raum-alpha", betrieb: 0, mandantId: "m-alpha" };
    const sitzPl = { rolle: "planer", person: "pl", bestand: "raum-alpha", betrieb: 0, mandantId: "m-alpha" };
    const sitzMa = { rolle: "mitarbeiter", person: "ma2", bestand: "raum-alpha", betrieb: 0, mandantId: "m-alpha" };

    /* F1 Plan-Erklärer */
    const f1 = await erklaeren({
      sitzung: sitzLt, anfrage: { art: "zelle", personId: "pers_geheim_77", datum: TAG },
      heute: HEUTE, ladeBestand: stack.ladeBestand, schalter: SCHALTER_AN, funktionenFreigegeben: ["F1"], dispatcher: stack.dispatcher,
    });
    expect(f1.funktion).toBe("F1");
    expect(f1.zusammenfassung.verfuegbar).toBe(true);

    /* F2 Regel- und Verstoß-Erklärer */
    const f2 = await erklaeren({
      sitzung: sitzPl, anfrage: { art: "befund", befundId: `ruhezeit|${TAG}|ma2`, datum: TAG },
      heute: HEUTE, ladeBestand: stack.ladeBestand, schalter: SCHALTER_AN, funktionenFreigegeben: ["F2"], dispatcher: stack.dispatcher,
    });
    expect(f2.funktion).toBe("F2");
    expect(f2.zusammenfassung.verfuegbar).toBe(true);

    /* F3 Ausfall-Vorschlag (Stufe 2 = 8 Credits) */
    const f3 = await ausfallVorschlag({
      sitzung: sitzLt, anfrage: { ausfaelle: [{ personId: "pers_geheim_77", von: TAG }] },
      heute: HEUTE, ladeBestand: stack.ladeBestand, ausgeschlossenAm: offenePersonenAm,
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F3"], dispatcher: stack.dispatcher, creditsFreigabe: 8,
    });
    expect(f3.funktion).toBe("F3");
    expect(f3.zusammenfassung.verfuegbar).toBe(true);

    /* F4, F11, F12 über leitstandMitDispatcher & Batch-Lauf */
    const mWarn = structuredClone(stack.alpha);
    mWarn.dienstarten[0].mindest = { mo_do: 6, fr: 6, sa: 6, so: 6 };
    stack.raumMap.set("raum-alpha", { version: 9, mandanten: [mWarn] });
    for (const fn of /** @type {const} */ (["F4", "F11", "F12"])) {
      const ls = await leitstandMitDispatcher({
        dispatcher: stack.dispatcher, sitzung: sitzLt, funktion: fn, sicht: mWarn,
        zeitraum: { von: HEUTE, bis: TAG }, heute: HEUTE,
      });
      expect(ls.ok, fn).toBe(true);
      expect(ls.zusammenfassung?.verfuegbar, fn).toBe(true);
    }
    stack.raumMap.set("raum-alpha", { version: 9, mandanten: [stack.alpha] });

    /* F5 Nachrichten-Werkstatt */
    const f5 = await nachrichtenEntwurf({
      sitzung: sitzLt, anfrage: { vorlage: "freitext", stichworte: "Teamsitzung am Freitag" },
      heute: HEUTE, ladeBestand: stack.ladeBestand, schalter: SCHALTER_AN, funktionenFreigegeben: ["F5"], dispatcher: stack.dispatcher,
    });
    expect(f5.status).toBe("ok");
    expect(f5.modell.status).toBe("fertig");

    /* F6 Fragen an Daten */
    const f6 = await frageAnDaten({
      sitzung: sitzLt, frage: `Wie ist die Besetzung am ${TAG}?`,
      heute: HEUTE, ladeBestand: stack.ladeBestand, ausgeschlossenAm: offenePersonenAm,
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F6"], dispatcher: stack.dispatcher,
    });
    expect(f6.status).toBe("ok");
    expect(f6.modell.status).toBe("fertig");

    /* F7A Altplan-Übernahme (maskiert) */
    const maskiert = gueltigesF7aMaskenPaket(stack.alpha, "raum-alpha");
    const f7a = await altplanVorschau({
      sitzung: sitzLt, anfrage: { zeilen: [{ personalnummer: "884477", datum: TAG, kuerzel: "F" }] },
      heute: HEUTE, ladeBestand: stack.ladeBestand, schalter: SCHALTER_AN, funktionenFreigegeben: ["F7A"],
      dispatcher: stack.dispatcher, maskiertesPaket: maskiert,
    });
    expect(f7a.funktion).toBe("F7A");
    expect(f7a.zusammenfassung.verfuegbar).toBe(true);

    /* F8 Schichtmodell-Analyse */
    const f8 = await schichtmodellErklaeren({
      sitzung: sitzLt, m: stack.alpha, stichtag: HEUTE, dispatcher: stack.dispatcher,
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F8"],
    });
    expect(f8.ok).toBe(true);
    expect(f8.erklaerung.verfuegbar).toBe(true);

    /* F9 Hilfe-Assistent (BE-10A 28.12.2026: KI nur für leitung/planer; mitarbeiter erhält deterministische Suche "aus") */
    const f9 = await hilfeBeantworten({
      rolle: "leitung", frage: "Wie funktioniert Einstempeln und Ausstempeln?",
      modus: "an", gateway: stack.hilfeGw, sitzung: sitzLt,
    });
    expect(f9.ok).toBe(true);
    expect(f9.modell.status).toBe("fertig");
    const f9Ma = await hilfeBeantworten({
      rolle: "mitarbeiter", frage: "Wie funktioniert Einstempeln und Ausstempeln?",
      modus: "an", gateway: stack.hilfeGw, sitzung: sitzMa,
    });
    expect(f9Ma.ok).toBe(true);
    expect(f9Ma.modell.status).toBe("aus");

    /* F10 Personalansatz & F14 Was-wäre-wenn (+ vorgabeProbelauf) */
    const f10 = await personalansatzMitDispatcher({
      dispatcher: stack.dispatcher, sitzung: sitzLt, funktion: "F10", sicht: stack.alpha,
      zeitraum: { von: HEUTE, bis: TAG }, heute: HEUTE, imTarif: true,
    });
    expect(f10.ok).toBe(true);
    expect(f10.zusammenfassung?.verfuegbar).toBe(true);

    const f14 = await personalansatzMitDispatcher({
      dispatcher: stack.dispatcher, sitzung: sitzLt, funktion: "F14", sicht: stack.alpha,
      zeitraum: { von: HEUTE, bis: TAG }, heute: HEUTE,
      parameter: { personalansatz: -1, abwesenheitsquote: 20 }, imTarif: true,
    });
    expect(f14.ok).toBe(true);
    expect(f14.zusammenfassung?.verfuegbar).toBe(true);
    expect(vorgabeProbelauf(stack.alpha, "vg-max-n", YM).ok).toBe(true);

    /* F13 Planvorschlag-Erklärung (PLANERTEXT_AN=true für deterministischen Pfad; LLM bleibt hinter Live-Gate) */
    expect(PLANERTEXT_AN).toBe(true);
    const mPlaner = { ...stack.alpha, vorgaben: [] };
    const vorschlag = planeVorschlag(mPlaner, YM, { startwert: 1, freigabe: true });
    expect(["ok", "teilplan"]).toContain(vorschlag.status);
    const bericht = erfuellungsbericht(mPlaner, vorschlag);
    expect(bericht.ok).toBe(true);
    expect(vorschlagText(bericht).some((s) => s.includes("rechtlich nicht geprüft"))).toBe(true);

    /* F15 Änderungsübersicht (Planung mit KI-Text; Beschäftigte meineAenderungen strikt ohne KI-Aufruf) */
    const f15 = await aenderungsuebersicht({
      sitzung: sitzLt, anfrage: { zeitraum: { von: HEUTE, bis: TAG } }, heute: HEUTE,
      ladeBestand: stack.ladeBestand, ladeVergleich: async () => ({ version: 9, mandanten: [vergleichAlt] }),
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F15"], dispatcher: stack.dispatcher,
    });
    expect(f15.status).toBe("ok");
    expect(f15.zusammenfassung.verfuegbar).toBe(true);
    const aufrufeVorEigen = stack.httpAufrufe.length;
    const f15Eigen = await meineAenderungen({
      sitzung: sitzMa, anfrage: { zeitraum: { von: HEUTE, bis: TAG } }, heute: HEUTE,
      ladeBestand: stack.ladeBestand, schalter: SCHALTER_AN, funktionenFreigegeben: ["F15"], dispatcher: stack.dispatcher,
    });
    expect(f15Eigen.zusammenfassung.verfuegbar).toBe(false);
    expect(stack.httpAufrufe).toHaveLength(aufrufeVorEigen);

    /* F16 Regel-Übersetzer & F17 Regel-Konflikte */
    const f16Det = satzUebersetzen("Nach Nachtdienst kein Frühdienst", stack.alpha, "vg-neu");
    expect(f16Det.status).toBe("vorschlag");
    const f17Det = vorgabenKonflikte(stack.alpha);
    expect(f17Det.length).toBeGreaterThan(0);

    /* F18 Plan-Gutachten (deterministischer Kern + Gateway F18 mit creditsFreigabe: 8) */
    const f18Det = await begutachten({
      sitzung: sitzLt, anfrage: { ym: YM }, heute: HEUTE, ladeBestand: stack.ladeBestand, freigegeben: true,
    });
    expect(f18Det.funktion).toBe("F18");
    expect(Array.isArray(f18Det.konflikte)).toBe(true);
  });
});

/* ==========================================================================
   3. EINGABEVALIDIERUNG & RBAC ÜBER ALLE 19 FUNKTIONEN
   ========================================================================== */
describe("W13 §3: Eingabevalidierung, Schema-Grenzen & RBAC über alle 19 KI-Funktionen", () => {
  it("weist ungültige Anfragen, fremde Schlüssel, Zeitspannen > 62 Tage, verbotenen Fremdtext/Bezug & unberechtigte Rollen für alle 19 Funktionen ab", async () => {
    const stack = baueGeminiGenerateMockStack({ tarifFuer: () => "max" });
    const sitzLt = { rolle: "leitung", person: "lt", bestand: "raum-alpha", betrieb: 0 };
    const sitzPl = { rolle: "planer", person: "pl", bestand: "raum-alpha", betrieb: 0 };
    const sitzMa = { rolle: "mitarbeiter", person: "ma2", bestand: "raum-alpha", betrieb: 0 };
    const sitzBr = { rolle: "betriebsrat", person: "br", bestand: "raum-alpha", betrieb: 0 };
    const sitzBetr = { rolle: "betreiber", person: "bt", bestand: "raum-alpha", betrieb: 0 };

    /* 53 Dispatcher: unbekannte/lokale Codes und Array-Anfragen */
    for (const badCode of ["", "F7B", "55-F7B", "58", "F99", "__proto__"]) {
      const r = await stack.dispatcher.ausfuehren({ funktion: badCode, sitzung: sitzLt, anfrage: { eingabe: {} } });
      expect(r, badCode).toEqual({ ok: false, modus: "abgelehnt", code: "FUNKTION_NICHT_IM_BE02_KATALOG", ergebnis: null });
    }
    expect(await stack.dispatcher.ausfuehren({ funktion: "F1", sitzung: sitzLt, anfrage: ["array"] })).toEqual({
      ok: false, modus: "abgelehnt", code: "ANFRAGE_UNGUELTIG", ergebnis: null,
    });

    for (const code of ALLE_18_CODES) {
      const eintrag = funktionEintrag(code);
      const gueltig = baueGueltigeAnfrageFuerFunktion(code, stack.alpha, "raum-alpha");

      /* 1. Betriebsrat und Betreiber dürfen NIEMALS eine der 18 Funktionen auslösen. */
      await expect(stack.gateway.ausfuehren(sitzBr, gueltig), `${code} betriebsrat`).rejects.toMatchObject({ code: "KI_ROLLE" });
      await expect(stack.gateway.ausfuehren(sitzBetr, gueltig), `${code} betreiber`).rejects.toMatchObject({ code: "KI_ROLLE" });

      /* 2. Beschäftigte dürfen ausschließlich F9 auslösen. */
      if (code !== "F9") {
        await expect(stack.gateway.ausfuehren(sitzMa, gueltig), `${code} mitarbeiter`).rejects.toMatchObject({ code: "KI_ROLLE" });
      }

      /* 3. Planer darf F4 und F8 nicht auslösen (nur Leitung). */
      if (code === "F4" || code === "F8") {
        await expect(stack.gateway.ausfuehren(sitzPl, gueltig), `${code} planer`).rejects.toMatchObject({ code: "KI_ROLLE" });
      }

      /* 4. Unbekanntes Feld in Anfrage (z. B. raum/mandant/prompt) -> KI_EINGABE. */
      await expect(
        stack.gateway.ausfuehren(sitzLt, { ...gueltig, raum: "raum-beta" }),
        `${code} extra-feld`,
      ).rejects.toMatchObject({ code: "KI_EINGABE" });

      /* 5. Zeitraum > 62 Tage bzw. bis < von bei Funktionen mit Feldern -> KI_EINGABE. */
      if (eintrag.felder.length > 0) {
        await expect(
          stack.gateway.ausfuehren(sitzLt, { ...gueltig, eingabe: { ...gueltig.eingabe, zeitraum: { von: "2026-10-01", bis: "2026-12-31" } } }),
          `${code} >62 Tage`,
        ).rejects.toMatchObject({ code: "KI_EINGABE" });
        await expect(
          stack.gateway.ausfuehren(sitzLt, { ...gueltig, eingabe: { ...gueltig.eingabe, zeitraum: { von: "2026-12-28", bis: "2026-12-20" } } }),
          `${code} bis < von`,
        ).rejects.toMatchObject({ code: "KI_EINGABE" });
      } else {
        /* F5 & F9: kein Bezug zugelassen. */
        await expect(
          stack.gateway.ausfuehren(sitzLt, { ...gueltig, bezug: { datum: TAG } }),
          `${code} verbotener bezug`,
        ).rejects.toMatchObject({ code: "KI_EINGABE" });
      }

      /* 6. Fremdtext bei Funktionen mit fremdtext: false -> KI_EINGABE; unmaskierter Fremdtext bei F7A -> KI_FUNKTION. */
      if (!eintrag.fremdtext) {
        await expect(
          stack.gateway.ausfuehren(sitzLt, { ...gueltig, eingabe: { ...gueltig.eingabe, fremdtext: ["Freier Text"] } }),
          `${code} verbotener fremdtext`,
        ).rejects.toMatchObject({ code: "KI_EINGABE" });
      } else if (code === "F7A") {
        await expect(
          stack.gateway.ausfuehren(sitzLt, { ...gueltig, eingabe: { ...gueltig.eingabe, fremdtext: ["Rohe Tabelle;Hildegard;F"] } }),
          "F7A unmaskiert",
        ).rejects.toMatchObject({ code: "KI_FUNKTION" });
      }

      /* 7. Stufe-2-Funktionen (F3, F13, F18) ohne creditsFreigabe >= 8 -> KI_BESTAETIGUNG. */
      if (startstufe(code) === 2) {
        const ohneFreigabe = { ...gueltig };
        delete ohneFreigabe.creditsFreigabe;
        await expect(stack.gateway.ausfuehren(sitzLt, ohneFreigabe), `${code} ohne creditsFreigabe`).rejects.toMatchObject({
          code: "KI_BESTAETIGUNG",
        });
      }
    }

    /* H1/H2: F9-Hilfe-Einhängung weist jede andere Funktion und jeden Zeitraum/Bezug hart ab. */
    await expect(stack.hilfeGw.ausfuehren(sitzLt, { funktion: "F5", eingabe: { fremdtext: ["Hallo"] } })).rejects.toMatchObject({
      code: "KI_FUNKTION",
    });
    await expect(stack.hilfeGw.ausfuehren(sitzLt, {
      funktion: "F9",
      eingabe: { fremdtext: ["Frage"], zeitraum: { von: HEUTE, bis: HEUTE } },
    })).rejects.toMatchObject({ code: "KI_FUNKTION" });

    /* 0 HTTP-Aufrufe über sämtliche abgelehnten Eingaben! */
    expect(stack.httpAufrufe).toHaveLength(0);
    expect(stack.limits.stand("raum-alpha|0").credits.verbraucht).toBe(0);
  });
});

/* ==========================================================================
   4. MANDANTENTRENNUNG (TENANT ISOLATION) ÜBER ALLE 19 FUNKTIONEN
   ========================================================================== */
describe("W13 §4: Mandantentrennung (Bestand, Alias-HMAC, Credits/Budget & Notschalter) über alle 19 Funktionen", () => {
  it("isoliert Räume, Betriebe, Aliase, Kontingente und bereichsbezogene Notschalter strikt zwischen Mandant Alpha und Beta", async () => {
    const vergleichAlt = baueMandant("m-alpha", "Klinikum Nordkueste", { abweichungen: {} });
    const stack = baueGeminiGenerateMockStack({
      tarifFuer: (b) => (b.startsWith("raum-alpha") ? "intelligence" : "plus"),
      vergleichStand: vergleichAlt,
    });
    const sitzAlpha = { rolle: "leitung", person: "lt", bestand: "raum-alpha", betrieb: 0 };
    const sitzBeta = { rolle: "leitung", person: "lt-b", bestand: "raum-beta", betrieb: 0 };

    /* 1. Fremde Person aus Mandant Beta (`only_in_beta`) ist aus Mandant Alpha in keiner Funktion adressierbar. */
    for (const code of ALLE_18_CODES.filter((c) => funktionEintrag(c).felder.length > 0)) {
      const basis = baueGueltigeAnfrageFuerFunktion(code, stack.alpha, "raum-alpha");
      await expect(
        stack.gateway.ausfuehren(sitzAlpha, { ...basis, bezug: { personId: "only_in_beta" } }),
        `${code} cross-tenant personId`,
      ).rejects.toMatchObject({ code: "KI_NICHT_GEFUNDEN" });
    }
    expect(stack.httpAufrufe).toHaveLength(0);

    /* 2. Gleiche Personen-/Einheits-Kennung (`e1`, `F`) erzeugt zwischen Mandant Alpha und Beta kryptographisch disjunkte Aliase. */
    const pAlpha = await faktenpaketBilden({
      sitzung: sitzAlpha, ladeBestand: stack.ladeBestand, funktion: "F1",
      eingabe: { zeitraum: { von: TAG, bis: TAG } }, kontext: "tenant_iso_check",
      aliasSchluessel: stack.bund.aliasSchluessel(), versionen: VERSIONEN, modellOrt: "extern",
    });
    const pBeta = await faktenpaketBilden({
      sitzung: sitzBeta, ladeBestand: stack.ladeBestand, funktion: "F1",
      eingabe: { zeitraum: { von: TAG, bis: TAG } }, kontext: "tenant_iso_check",
      aliasSchluessel: stack.bund.aliasSchluessel(), versionen: VERSIONEN, modellOrt: "extern",
    });
    expect(pAlpha.aliasKarte.alias("einheit", "e1")).not.toBe(pBeta.aliasKarte.alias("einheit", "e1"));
    expect(pAlpha.aliasKarte.alias("dienst", "F")).not.toBe(pBeta.aliasKarte.alias("dienst", "F"));

    /* 3. Ausführung aller 18 Funktionen in Mandant Alpha bucht ausschließlich auf Alpha (0 Querfinanzierung zu Beta)
          und überträgt niemals Daten aus Mandant Beta. */
    for (const code of ALLE_18_CODES) {
      const anfrage = baueGueltigeAnfrageFuerFunktion(code, stack.alpha, "raum-alpha");
      const r = await mitVergleichImLauf(vergleichAlt, () =>
        stack.dispatcher.ausfuehren({ funktion: code, sitzung: sitzAlpha, anfrage }),
      );
      expect(r.ok, code).toBe(true);
    }
    expect(stack.httpAufrufe).toHaveLength(18);
    for (const call of stack.httpAufrufe) {
      expect(call.bodyText).not.toMatch(/Alpenblick|Gipfelsturm|Tiefenbach|Fremdmandant|only_in_beta|660099/i);
    }
    /* 15 × Stufe 1 (1 Cr) + 3 × Stufe 2 (8 Cr für F3, F13, F18) = 39 Credits auf Alpha, 0 auf Beta! */
    expect(stack.limits.stand("raum-alpha|0").credits.verbraucht).toBe(15 * 1 + 3 * 8);
    expect(stack.limits.stand("raum-alpha|0").budget.verbrauchtMikroEuro).toBeGreaterThan(0);
    expect(stack.limits.stand("raum-beta|0").credits.verbraucht).toBe(0);
    expect(stack.limits.stand("raum-beta|0").budget.verbrauchtMikroEuro).toBe(0);

    /* 4. Bereichsbezogener Notschalter sperrt nur Mandant Alpha (`KI_PAUSIERT`), während Mandant Beta aktiv bleibt. */
    const stackKill = baueGeminiGenerateMockStack({
      tarifFuer: () => "intelligence",
      notschalter: "raum-alpha/m-alpha",
    });
    const rAlphaGesperrt = await stackKill.dispatcher.ausfuehren({
      funktion: "F1",
      sitzung: { ...sitzAlpha, mandantId: "m-alpha" },
      anfrage: { eingabe: { zeitraum: { von: TAG, bis: TAG } } },
    });
    expect(rAlphaGesperrt).toMatchObject({ ok: false, modus: "fehler", grund: "KI_PAUSIERT" });
    expect(stackKill.httpAufrufe).toHaveLength(0);

    const rBetaOffen = await stackKill.dispatcher.ausfuehren({
      funktion: "F1",
      sitzung: { ...sitzBeta, mandantId: "m-beta" },
      anfrage: { eingabe: { zeitraum: { von: TAG, bis: TAG } } },
    });
    expect(rBetaOffen.ok).toBe(true);
    expect(stackKill.httpAufrufe).toHaveLength(1);
  });
});

/* ==========================================================================
   5. CREDIT- & BE-02-BUDGET-CAP-DURCHSETZUNG ÜBER ALLE 19 FUNKTIONEN
   ========================================================================== */
describe("W13 §5: BE-02 Credit- & API-Budget-Hardcaps (8 / 20 / 35 / +4 EUR, 0 Auto-Nachbuchung) über alle 19 Funktionen", () => {
  it("erzwingt exakte BE-02-Tarifgrenzen, verbirgt interne API-Budgets vor Kunden und prüft Anti-Doppelverplanungs-Split", () => {
    expect(GEMINI_TARIF_DECKEL_BE02).toEqual({
      intelligence: { preisNettoEuro: 19, credits: 1000, budgetMikroEuro: 8 * MIKRO_JE_EURO, restEuro: 11 },
      plus: { preisNettoEuro: 39, credits: 2500, budgetMikroEuro: 20 * MIKRO_JE_EURO, restEuro: 19 },
      max: { preisNettoEuro: 89, credits: 5000, budgetMikroEuro: 35 * MIKRO_JE_EURO, restEuro: 54 },
      zusatzpaket: { preisNettoEuro: 15, credits: 500, budgetErhoehungMikroEuro: 4 * MIKRO_JE_EURO, restEuro: 11 },
    });

    expect(mandantenBudgetGrenzen({ tarifId: "intelligence", zusatzpakete: 2 })).toEqual({
      tarifId: "intelligence",
      zusatzpakete: 2,
      credits: 2000,
      budgetMikroEuro: 16 * MIKRO_JE_EURO,
      preisNettoEuro: 49,
      restErloesEuro: 33,
    });
    expect(mandantenBudgetGrenzen({ tarifId: "intelligence", zusatzpakete: 51 })).toBeNull();
    expect(mandantenBudgetGrenzen({ tarifId: "intelligence", zusatzpakete: -1 })).toBeNull();
    expect(mandantenBudgetGrenzen({ tarifId: "unbekannt" })).toBeNull();

    /* Kundensicht: nur Credits & Warnstufen 75/90/100, niemals €-Budgets oder Rest-Erlöse! */
    const stand75 = geminiKundenCreditStand({ tarifId: "intelligence", verbrauchCredits: 750 });
    expect(stand75).toMatchObject({ creditsGesamt: 1000, creditsRest: 250, warnstufe: 75, gesperrt: false });
    const stand100 = geminiKundenCreditStand({ tarifId: "intelligence", verbrauchCredits: 1000 });
    expect(stand100).toMatchObject({ creditsGesamt: 1000, creditsRest: 0, warnstufe: 100, gesperrt: true });
    expect(stand100.nachbuchungHinweis).toContain("keine automatische kostenpflichtige Nachbuchung");
    expect(JSON.stringify([stand75, stand100])).not.toMatch(/budget|Mikro|restErloes|Usd/i);

    /* Betreiber-Produktivbudget-Split (Anti-Doppelverplanung) */
    const split = geminiProduktivBudgetAusEnv({
      [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "70",
      [GEMINI_ENV_NAMEN.verfuegbaresGuthabenEuro]: "100",
      [GEMINI_ENV_NAMEN.entwicklungsReserveEuro]: "85",
      [GEMINI_ENV_NAMEN.tagesbudgetGesamtEuro]: "5",
    });
    expect(split).toMatchObject({
      budgetFehler: false,
      effektivesMonatsBudgetEuro: 15,
      effektivesTagesBudgetEuro: 5,
    });
  });

  it("sperrt JEDE der 18 Funktionen + Batch-Lauf mit KI_KONTINGENT (0 HTTP-Aufrufe), sobald Credits ODER BE-02-€-Budget erschöpft sind", async () => {
    const sitzLt = { rolle: "leitung", person: "lt", bestand: "raum-alpha", betrieb: 0 };

    /* Fall A: Tages-Credits aufgebraucht (25 % von 1000 = 250 Credits im Tarif intelligence) -> alle 18 Funktionen gesperrt, 0 HTTP-Aufrufe */
    const stackA = baueGeminiGenerateMockStack({ tarifFuer: () => "intelligence" });
    /* Verbrauche Tagesanteil (25 % von 1000 = 250 Credits) exakt */
    const resTag = stackA.limits.reservieren({
      betrieb: "raum-alpha|0", person: "vorab", rolle: "leitung", klasse: "B",
      tokens: 100, fingerprint: "fp-voll-tag", credits: 250, kostenMaxMikroEuro: 1000,
    });
    expect(resTag.ok).toBe(true);
    stackA.limits.abschliessen(resTag.beleg, { verbraucht: true, kostenMikroEuro: 1000 });

    for (const code of ALLE_18_CODES) {
      const anfrage = baueGueltigeAnfrageFuerFunktion(code, stackA.alpha, "raum-alpha");
      const r = await stackA.dispatcher.ausfuehren({ funktion: code, sitzung: sitzLt, anfrage });
      expect(r, `${code} tages-credits leer`).toMatchObject({ ok: false, modus: "fehler", grund: "KI_KONTINGENT" });
    }
    expect(stackA.httpAufrufe).toHaveLength(0);

    /* Fall B: Credits reichlich frei (0 / 1000), aber BE-02-8-€-Monatsbudget des Mandanten bis auf 1 µ€ verbraucht */
    const stackB = baueGeminiGenerateMockStack({ tarifFuer: () => "intelligence" });
    const resBudget = stackB.limits.reservieren({
      betrieb: "raum-alpha|0", person: "vorab", rolle: "leitung", klasse: "B",
      tokens: 100, fingerprint: "fp-voll-budget", credits: 1, kostenMaxMikroEuro: 8 * MIKRO_JE_EURO - 1,
    });
    expect(resBudget.ok).toBe(true);
    stackB.limits.abschliessen(resBudget.beleg, { verbraucht: true, kostenMikroEuro: 8 * MIKRO_JE_EURO - 1 });

    for (const code of ALLE_18_CODES) {
      const anfrage = baueGueltigeAnfrageFuerFunktion(code, stackB.alpha, "raum-alpha");
      const r = await stackB.dispatcher.ausfuehren({ funktion: code, sitzung: sitzLt, anfrage });
      expect(r, `${code} 8-EUR-budget leer`).toMatchObject({ ok: false, modus: "fehler", grund: "KI_KONTINGENT" });
    }
    expect(stackB.httpAufrufe).toHaveLength(0);

    /* Fall C: Batch-Lauf (F4/F11/F12) verweigert vorab mit kontingent_zu_knapp und 0 HTTP-Aufrufen */
    const batch = erzeugeBatchLauf({
      dispatcher: stackB.dispatcher,
      limits: stackB.limits,
      schalter: SCHALTER_AN,
      funktionenFreigegeben: ["F4", "F11", "F12"],
      kostenMaxJeStufe: (s) => stackB.kostenrechner.kostenMaxJeStufe(s),
      jetzt: () => JETZT_MS,
    });
    const batchStart = await batch.starten(sitzLt, {
      schluessel: "batch-budget-leer-01",
      eintraege: [{ funktion: "F4", eingabe: { zeitraum: { von: HEUTE, bis: TAG } } }],
    });
    expect(batchStart.status).toBe("kontingent_zu_knapp");
    expect(stackB.httpAufrufe).toHaveLength(0);

    /* Fall D: Plattformweites Betreiber-Monatskostendach (`gesamt_hart_monat`) greift mandantenübergreifend */
    const stackPlattform = baueGeminiGenerateMockStack({
      tarifFuer: () => "max",
      gesamtHartMonatsKostenMikroEuro: 100, /* 100 µ€ < kostenMaxJeStufe(1) */
    });
    for (const code of ALLE_18_CODES) {
      const anfrage = baueGueltigeAnfrageFuerFunktion(code, stackPlattform.alpha, "raum-alpha");
      const r = await stackPlattform.dispatcher.ausfuehren({ funktion: code, sitzung: sitzLt, anfrage });
      expect(r, `${code} plattform-dach`).toMatchObject({ ok: false, modus: "fehler", grund: "KI_KONTINGENT" });
    }
    expect(stackPlattform.httpAufrufe).toHaveLength(0);
  });
});

/* ==========================================================================
   6. FEHLERBEHANDLUNG (SCHLÜSSEL FEHLT, 429/500/503/TIMEOUT/SAFETY/JSON)
   ========================================================================== */
describe("W13 §6: Graceful Degradation bei fehlendem Schlüssel & Provider-Fehlern über alle 19 Funktionen", () => {
  it("behandelt fehlenden/ungültigen API-Schlüssel vor dem Transport (0 HTTP-Aufrufe, 0 abgebuchte Credits, kein Key-Leak)", async () => {
    const sitzLt = { rolle: "leitung", person: "lt", bestand: "raum-alpha", betrieb: 0 };
    const vergleichAlt = baueMandant("m-alpha", "Klinikum Nordkueste", { abweichungen: {} });

    for (const badKey of ["", "zu-kurz-123", MOCK_ALIAS_HEX]) {
      const stack = baueGeminiGenerateMockStack({
        tarifFuer: () => "max",
        schluessel: badKey,
        vergleichStand: vergleichAlt,
      });

      /* 53 Live-Anbieter Status */
      const live = erzeugeLiveAnbieter({
        env: { [LIVE_SCHALTER_NAME]: "ja", [LIVE_SCHLUESSEL_NAME]: badKey, ...BUND_ENV },
        konfig: { freigabe: true, monatsbudget: 50, avv: { status: "bestaetigt", datum: "2026-12-24" } },
        transport: async () => ({ status: 200 }),
        jetzt: () => JETZT_MS,
      });
      expect(live.toJSON().freigegeben).toBe(false);

      /* Alle 18 Funktionen liefern sauberen Rückfall KI_NICHT_FREIGEGEBEN ohne Credit-Verbrauch */
      for (const code of ALLE_18_CODES) {
        const anfrage = baueGueltigeAnfrageFuerFunktion(code, stack.alpha, "raum-alpha");
        const r = await mitVergleichImLauf(vergleichAlt, () =>
          stack.dispatcher.ausfuehren({ funktion: code, sitzung: sitzLt, anfrage }),
        );
        expect(r.ok).toBe(true);
        expect(r.ergebnis.status, code).toBe("rueckfall");
        expect(r.ergebnis.rueckfall.code, code).toBe("KI_NICHT_FREIGEGEBEN");
      }
      expect(stack.httpAufrufe).toHaveLength(0);
      expect(stack.limits.stand("raum-alpha|0").credits.verbraucht).toBe(0);
      expect(stack.limits.stand("raum-alpha|0").budget.verbrauchtMikroEuro).toBe(0);
    }
  });

  it.each([
    ["HTTP 429 Rate-Limit", "KI_ANBIETER", async () => jsonResponse({ error: `quota ${MOCK_TOKEN}` }, 429)],
    ["HTTP 500 Serverfehler", "KI_ANBIETER", async () => jsonResponse({ error: `crash ${MOCK_TOKEN}` }, 500)],
    ["HTTP 503 Unavailable", "KI_ANBIETER", async () => jsonResponse({ error: `down ${MOCK_TOKEN}` }, 503)],
    ["Timeout / Abort", "KI_ZEIT", async () => { throw Object.assign(new Error(`timeout ${MOCK_TOKEN}`), { name: "TimeoutError" }); }],
    ["Kaputtes JSON", "KI_ANBIETER", async () => new Response(`{kaputt ${MOCK_TOKEN}`, { status: 200 })],
    ["Safety-Block", "KI_ANBIETER", async () => jsonResponse({ candidates: [{ finishReason: "SAFETY", content: { parts: [{ text: "x" }] } }] }, 200)],
  ])("fängt %s für alle 18 Funktionen mit Rückfall (%s), 0 Kundencredits und 0 Secret-Leaks ab", async (_label, erwarteterCode, fetchImpl) => {
    const vergleichAlt = baueMandant("m-alpha", "Klinikum Nordkueste", { abweichungen: {} });
    const stack = baueGeminiGenerateMockStack({
      tarifFuer: () => "max",
      fetchImpl,
      vergleichStand: vergleichAlt,
    });
    const sitzLt = { rolle: "leitung", person: "lt", bestand: "raum-alpha", betrieb: 0 };

    for (const code of ALLE_18_CODES) {
      const anfrage = baueGueltigeAnfrageFuerFunktion(code, stack.alpha, "raum-alpha");
      const r = await mitVergleichImLauf(vergleichAlt, () =>
        stack.dispatcher.ausfuehren({ funktion: code, sitzung: sitzLt, anfrage }),
      );
      expect(r.ok, code).toBe(true);
      expect(r.ergebnis.status, code).toBe("rueckfall");
      expect(r.ergebnis.rueckfall.code, code).toBe(erwarteterCode);
      expect(r.ergebnis.kennzeichnung).toEqual({
        kiGestuetzt: true,
        entwurf: true,
        veroeffentlicht: false,
        geprueft: false,
      });
      expect(JSON.stringify(r)).not.toContain(MOCK_TOKEN);
    }

    expect(stack.httpAufrufe).toHaveLength(18);
    /* B7-Erstattung: Kundencredits werden bei jedem fehlgeschlagenen Anbieterlauf zu 100 % erstattet (0 verbraucht)! */
    expect(stack.limits.stand("raum-alpha|0").credits.verbraucht).toBe(0);

    /* Fachmodule bleiben bei Provider-Ausfall voll funktionsfähig mit ihren deterministischen Ergebnissen */
    const f1 = await erklaeren({
      sitzung: sitzLt, anfrage: { art: "zelle", personId: "pers_geheim_77", datum: TAG },
      heute: HEUTE, ladeBestand: stack.ladeBestand, schalter: SCHALTER_AN, funktionenFreigegeben: ["F1"], dispatcher: stack.dispatcher,
    });
    expect(f1.zusammenfassung).toEqual({ verfuegbar: false, text: ERKLAERER_TEXT });

    const f3 = await ausfallVorschlag({
      sitzung: sitzLt, anfrage: { ausfaelle: [{ personId: "pers_geheim_77", von: TAG }] },
      heute: HEUTE, ladeBestand: stack.ladeBestand, ausgeschlossenAm: offenePersonenAm,
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F3"], dispatcher: stack.dispatcher, creditsFreigabe: 8,
    });
    expect(f3.zusammenfassung).toEqual({ verfuegbar: false, text: F3_TEXT });

    const f7a = await altplanVorschau({
      sitzung: sitzLt, anfrage: { zeilen: [{ personalnummer: "884477", datum: TAG, kuerzel: "F" }] },
      heute: HEUTE, ladeBestand: stack.ladeBestand, schalter: SCHALTER_AN, funktionenFreigegeben: ["F7A"],
      dispatcher: stack.dispatcher, maskiertesPaket: gueltigesF7aMaskenPaket(stack.alpha, "raum-alpha"),
    });
    expect(f7a.zusammenfassung).toEqual({ verfuegbar: false, text: F7A_TEXT });

    const f8 = await schichtmodellErklaeren({
      sitzung: sitzLt, m: stack.alpha, stichtag: HEUTE, dispatcher: stack.dispatcher,
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F8"],
    });
    expect(f8.erklaerung.text).toBe(F8_ERKLAERUNG_NICHT_VERFUEGBAR);

    const f9 = await hilfeBeantworten({
      rolle: "leitung", frage: "Wie funktioniert Einstempeln?", modus: "an", gateway: stack.hilfeGw, sitzung: sitzLt,
    });
    expect(f9.modell).toEqual({ status: "nicht_verfuegbar", text: HILFE_TEXT_NICHT_VERFUEGBAR });
  });
});

/* ==========================================================================
   7. PII-MINIMIERUNG & LECK-PRÜFUNG ÜBER ALLE 19 FUNKTIONEN
   ========================================================================== */
describe("W13 §7: PII-Minimierung, Pseudonymisierung & Leck-Abwehr für alle 19 KI-Funktionen", () => {
  it("sendet in KEINER der 19 Funktionen Klarnamen, Kürzel, Roh-IDs, Kontakte, IBAN, Geburtsdaten, Diagnosen oder Schlüssel im Prompt", async () => {
    const vergleichAlt = baueMandant("m-alpha", "Klinikum Nordkueste", { abweichungen: {} });
    const stack = baueGeminiGenerateMockStack({
      tarifFuer: () => "max",
      vergleichStand: vergleichAlt,
    });
    const sitzLt = { rolle: "leitung", person: "lt", bestand: "raum-alpha", betrieb: 0 };

    /* 53 Betreiber-Übersicht & Status enthalten niemals Schlüssel oder Projekt-IDs */
    const ueb = geminiBetreiberUebersicht({
      env: {
        [LIVE_SCHALTER_NAME]: "aus",
        [LIVE_SCHLUESSEL_NAME]: MOCK_TOKEN,
        [GEMINI_ENV_NAMEN.projekt]: "geheimes-gcp-projekt-w13",
        ...BUND_ENV,
      },
    });
    expect(JSON.stringify(ueb)).not.toContain(MOCK_TOKEN);
    expect(JSON.stringify(ueb)).not.toContain("geheimes-gcp-projekt-w13");

    /* Prüfe ausgehende HTTP-Prompts aller 18 Fachfunktionen */
    for (const code of ALLE_18_CODES) {
      const vor = stack.httpAufrufe.length;
      const anfrage = baueGueltigeAnfrageFuerFunktion(code, stack.alpha, "raum-alpha");
      const r = await mitVergleichImLauf(vergleichAlt, () =>
        stack.dispatcher.ausfuehren({ funktion: code, sitzung: sitzLt, anfrage }),
      );
      expect(r.ok, code).toBe(true);
      expect(stack.httpAufrufe).toHaveLength(vor + 1);

      const call = stack.httpAufrufe[vor];
      /* Für kurze 3–4-stellige Kürzel/Codes (z. B. HSCH aus 4 Konsonanten) werden ausschließlich
         formal gültige 8-Konsonanten-Pseudonyme [PEOD]_[BCDFGHJKLMNPQRSTVWXZ]{8} ausgeblendet,
         damit Zufallstreffer innerhalb eines Pseudonyms (z. B. P_BHSCHQDR) keinen Fehlalarm
         auslösen, echte Kürzel-Lecks ("HSCH", "HSCH|...", "Dienst HSCH") aber strikt scheitern. */
      const ValidesAliasTokenRe = /\b[PEOD]_[BCDFGHJKLMNPQRSTVWXZ]{8}\b/g;
      const bodyOhneValideAliase = call.bodyText.replace(ValidesAliasTokenRe, "");
      for (const sonde of PII_SONDEN_ALPHA) {
        expect(call.url, `${code} URL leak ${sonde}`).not.toContain(sonde);
        const zielBody = /^[A-Z0-9]{3,4}$/.test(sonde) ? bodyOhneValideAliase : call.bodyText;
        expect(zielBody, `${code} Body leak ${sonde}`).not.toContain(sonde);
      }

      const outer = JSON.parse(call.bodyText);
      const inner = JSON.parse(outer.contents[0].parts[0].text);
      const paket = inner.paket;
      const eintrag = funktionEintrag(code);
      if (!eintrag.personenbezug) {
        for (const name of EIGENE_NAMEN_ALPHA) {
          expect(call.bodyText, `${code} unerwarteter Eigenname: ${name}`).not.toContain(name);
        }
      }

      /* Funktionen mit personenbezug: false dürfen KEINEN einzigen P_-Personenalias im Paket tragen! */
      if (!eintrag.personenbezug) {
        for (const fakt of paket.fakten) {
          expect(String(fakt.alias || ""), `${code} kein P_-Alias`).not.toMatch(/^P_/);
        }
      }

      /* Schutzbefunde (Mutterschutz/Schwerbehinderung) sind neutralisiert ("schutz") und bei externem Modell nie an eine Person gekoppelt. */
      for (const fakt of paket.fakten) {
        if (fakt.wert === "schutz" || fakt.regel?.regelId === "schutz") {
          expect(fakt.alias, `${code} schutz entkoppelt`).toBeUndefined();
        }
      }
    }
  });

  it("blockiert eingeschleuste PII in Freitext-Eingaben (F5, F6, F7A, F9, F16) sowie halluzinierte PII/Zahlen in Modellantworten", async () => {
    const stack = baueGeminiGenerateMockStack({ tarifFuer: () => "max" });
    const sitzLt = { rolle: "leitung", person: "lt", bestand: "raum-alpha", betrieb: 0 };

    /* 1. Eingabeseitige Leck-Abwehr vor jedem Provider-Aufruf */
    await expect(stack.gateway.ausfuehren(sitzLt, {
      funktion: "F5",
      eingabe: { fremdtext: ["Hinweis fuer Hildegard Schattenhofer wegen Influenza"] },
    })).rejects.toMatchObject({ code: "KI_LECK" });

    await expect(stack.gateway.ausfuehren(sitzLt, {
      funktion: "F6",
      eingabe: { zeitraum: { von: TAG, bis: TAG }, fremdtext: ["Frage: Ist DE89370400440532013000 hinterlegt?"] },
    })).rejects.toMatchObject({ code: "KI_LECK" });

    await expect(stack.gateway.ausfuehren(sitzLt, {
      funktion: "F9",
      eingabe: { fremdtext: ["Frage: Telefon +49 421 99887766 von Korbinian Waldkirch"] },
    })).rejects.toMatchObject({ code: "KI_LECK" });

    await expect(stack.gateway.ausfuehren(sitzLt, {
      funktion: "F16",
      eingabe: { zeitraum: { von: HEUTE, bis: HEUTE }, fremdtext: ["Schwangere Mitarbeiterin keinen Nachtdienst"] },
    })).rejects.toMatchObject({ code: "KI_LECK" });

    expect(f7aPaketPruefen(JSON.stringify({
      schemaVersion: "1",
      funktion: "F7A",
      aufbau: "liste",
      spalten: [{ index: 0, ueberschrift: "Vorname", art: "feldname", personenSpalte: true, proben: ["Hildegard"] }],
    }))).toBe(false);

    expect(stack.httpAufrufe).toHaveLength(0);

    /* 2. Ausgabeseitige Prüfer-Abwehr (P-02 erfundene Zahl, P-04 erfundener Alias, P-05 Link/Injection, P-06 Klarname) */
    for (const boeseAntwort of [
      "Hildegard Schattenhofer uebernimmt den Dienst.",
      "Die Ruhezeit betraegt 99999 Minuten.",
      "Betroffen ist P_BCDFGHJK.",
      "Siehe https://exfil.invalid/leak <script>alert(1)</script>",
    ]) {
      const sBoese = baueGeminiGenerateMockStack({
        tarifFuer: () => "max",
        fetchImpl: async () => jsonResponse({
          candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ text: boeseAntwort }) }] } }],
          usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 20 },
        }),
      });
      const erg = await sBoese.gateway.ausfuehren(sitzLt, {
        funktion: "F1",
        eingabe: { zeitraum: { von: TAG, bis: TAG } },
      });
      expect(erg.status, boeseAntwort).toBe("rueckfall");
      expect(erg.rueckfall.code, boeseAntwort).toBe("KI_PRUEFER");
      expect(JSON.stringify(erg)).not.toContain(boeseAntwort);
    }
  });
});

/* ==========================================================================
   8. CHARAKTERISIERUNG REALER KERN-BEFUNDE (READ-ONLY REPRODUKTIONSNACHWEISE)
   ========================================================================== */
describe("W13 §8: Charakterisierung gefundener Kern-Befunde (ohne Editieren geteilter Kerndateien)", () => {
  it("Befund 1 (gutachten.mjs:343-347): begutachten() übergibt kein creditsFreigabe an F18 (Stufe 2 = 8 Cr) und fällt am echten Gateway auf KI_BESTAETIGUNG zurück", async () => {
    const stack = baueGeminiGenerateMockStack({ tarifFuer: () => "max" });
    const sitzLt = { rolle: "leitung", person: "lt", bestand: "raum-alpha", betrieb: 0 };
    const spyDispatcher = {
      status: () => stack.dispatcher.status(),
      ausfuehren: vi.fn((arg) => stack.dispatcher.ausfuehren(arg)),
    };

    const r = await begutachten({
      sitzung: sitzLt,
      anfrage: { ym: YM },
      heute: HEUTE,
      ladeBestand: stack.ladeBestand,
      freigegeben: true,
      dispatcher: spyDispatcher,
    });

    expect(spyDispatcher.ausfuehren).toHaveBeenCalledTimes(1);
    const aufrufArg = spyDispatcher.ausfuehren.mock.calls[0][0];
    expect(aufrufArg.anfrage.creditsFreigabe).toBeUndefined();
    const rueckgabe = await spyDispatcher.ausfuehren.mock.results[0].value;
    expect(rueckgabe).toMatchObject({ ok: false, modus: "fehler", grund: "KI_BESTAETIGUNG" });
    expect(r.zusammenfassung).toBeUndefined();
    expect(stack.httpAufrufe).toHaveLength(0);
  });

  it("Befund 2 (personalansatz-fakten.mjs:276-280 & hilfe/gateway.mjs:294): F14 verliert ohne durchgereichte parameter in der Gegenrechnung alle Kennzahlen (KI_PRUEFER nach HTTP-Aufruf)", async () => {
    /* Simuliert exakt `hilfe/gateway.mjs:294` (`parameter: undefined` im Prozess-Faktenspeicher) */
    const stackOhneParam = baueGeminiGenerateMockStack({
      tarifFuer: () => "max",
      szenarioParameterF14: undefined,
    });
    const sitzLt = { rolle: "leitung", person: "lt", bestand: "raum-alpha", betrieb: 0 };

    const r = await personalansatzMitDispatcher({
      dispatcher: stackOhneParam.dispatcher,
      sitzung: sitzLt,
      funktion: "F14",
      sicht: stackOhneParam.alpha,
      zeitraum: { von: HEUTE, bis: TAG },
      heute: HEUTE,
      parameter: { personalansatz: -1, abwesenheitsquote: 20 },
      imTarif: true,
    });

    expect(r.ok).toBe(true);
    /* Alle 3 Stufen (1, 2, 3 -> weil creditsFreigabe fehlt nur Stufe 1) scheitern in P-10 Gegenrechnung! */
    expect(stackOhneParam.httpAufrufe).toHaveLength(1);
    expect(r.zusammenfassung).toBeNull();
  });

  it("Befund 3 (erklaerer/ausfallvorschlag/nachrichtenwerkstatt/fragendaten/schichtmodell-analyse/regel-erklaerer): !!stand-Prüfung vs. !stand bei unbekanntem Buchungstarif", async () => {
    /* `geminiKundenCreditStand` gibt bei unbekanntem/2027-Tarif `null` zurück.
       Gehärtete Routen (`!stand || stand.gesperrt`) sperren fail-closed (`true`),
       während `!!stand && stand.gesperrt` in 6 Routen `false` liefert. */
    const unbekanntStand = geminiKundenCreditStand({ tarifId: "assist", zusatzpakete: 0, verbrauchCredits: 500 });
    expect(unbekanntStand).toBeNull();
    const gehaertetGesperrt = !unbekanntStand || unbekanntStand.gesperrt === true;
    const ungehaertetGesperrt = !!unbekanntStand && unbekanntStand.gesperrt === true;
    expect(gehaertetGesperrt).toBe(true);
    expect(ungehaertetGesperrt).toBe(false);
  });

  it("Befund 4 (behoben durch W34 — schichtmodell-fakten.mjs & rechenkern-gegenrechnung.mjs): F8-Faktenquelle wertet zeitraum.von (stichtag) statt heute() aus", () => {
    const m = baueMandant("m-f8-stichtag", "Haus Stichtag");
    /* 4 zusätzliche Kräfte treten erst am 2027-02-01 ein -> Wochenkapazität ändert sich zwischen HEUTE und 2027-03-01 */
    for (let i = 0; i < 4; i++) {
      m.personen.push(bauePerson(`neu${i}`, `Neu${i}`, `Zukunft${i}`, "mitarbeiter", { eintritt: "2027-02-01" }));
    }
    const quelle = schichtmodellFaktenquelle(() => HEUTE);
    const faktenAusQuelle = quelle({ funktion: "F8", sicht: m, zeitraum: { von: "2027-03-01", bis: "2027-03-01" } });
    const faktenAmStichtag = schichtmodellKennzahlenGeprueft(m, "2027-03-01");

    const kapQuelle = faktenAusQuelle.find((f) => f.ref === "machbarkeit.kapazitaetStundenJeWoche")?.wert;
    const kapStichtag = faktenAmStichtag?.find((f) => f.ref === "machbarkeit.kapazitaetStundenJeWoche")?.wert;
    expect(kapQuelle).toBeDefined();
    expect(kapStichtag).toBeDefined();
    expect(kapQuelle).toBe(kapStichtag);
  });

  it("HTTP-Routen-Integration mit CENTRIC_KI_ANBIETER_LIVE=aus: 0 Netzaufrufe auf /api/erklaerer, /api/hilfe/frage & /api/regel-konflikte", async () => {
    const wurzel = await mkdtemp(path.join(tmpdir(), "w13-ki19-http-"));
    const altDaten = process.env.CENTRIC_DATEN;
    const altAblage = process.env.CENTRIC_ABLAGE;
    const altPfeffer = process.env.CENTRIC_PFEFFER;
    try {
      process.env.CENTRIC_DATEN = wurzel;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = ["w13", "test", "pfeffer", "nur", "lokal", "0123456789"].join("-");
      expect(process.env.CENTRIC_KI_ANBIETER_LIVE).toBe("aus");

      const { getStore } = await import("../server/lib/ablage.mjs");
      const B = await import("../server/lib/bestand.mjs");
      const { kontoSchreiben } = await import("../server/lib/konten.mjs");
      const { ablageSchluessel } = await import("../server/lib/codes.mjs");
      const daten = (await import("../server/funktionen/daten.mjs")).default;
      const erklaererRoute = (await import("../server/funktionen/erklaerer.mjs")).default;
      const hilfeRoute = await import("../server/funktionen/hilfe.mjs");
      const regelRoute = (await import("../server/funktionen/regel-erklaerer.mjs")).default;

      const store = () => getStore({ name: "centric", consistency: "strong" });
      const { alpha } = baueBestand();
      await B.bestandSchreiben(store(), "w13raum", { version: 9, mandanten: [alpha] }, { durch: "w13" });
      const code = "W13A-LT01-MOCK";
      await kontoSchreiben(store(), ablageSchluessel(code), {
        name: "Leitung W13",
        bestand: "w13raum",
        rolle: "leitung",
        person: "lt",
        betrieb: 0,
        mandantId: "m-alpha",
        angelegt: "2026-01-01T00:00:00.000Z",
      });

      const wirt = "127.0.0.1:3000";
      const loginRes = await daten(new Request(`http://${wirt}/api/anmelden`, {
        method: "POST",
        headers: { host: wirt, origin: `http://${wirt}`, "content-type": "application/json", "x-forwarded-for": "10.13.0.1" },
        body: JSON.stringify({ zugangscode: code }),
      }), {});
      const { token } = await loginRes.json();
      expect(token).toBeTruthy();
      expect(hilfeRoute.kiDispatcherHolen()).toBeNull();

      const kopf = {
        host: wirt,
        origin: `http://${wirt}`,
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      };

      const rErk = await erklaererRoute(new Request(`http://${wirt}/api/erklaerer`, {
        method: "POST",
        headers: { ...kopf, "x-forwarded-for": "10.13.0.2" },
        body: JSON.stringify({ art: "zelle", personId: "pers_geheim_77", datum: TAG }),
      }), { dispatcher: hilfeRoute.kiDispatcherHolen() });
      expect(rErk.status).toBe(200);
      expect((await rErk.json()).zusammenfassung.verfuegbar).toBe(false);

      const rHilfe = await hilfeRoute.default(new Request(`http://${wirt}/api/hilfe/frage`, {
        method: "POST",
        headers: { ...kopf, "x-forwarded-for": "10.13.0.3" },
        body: JSON.stringify({ frage: "Wie funktioniert Einstempeln?" }),
      }));
      expect(rHilfe.status).toBe(200);
      expect((await rHilfe.json()).modell.status).toBe("aus");

      const rKonf = await regelRoute(new Request(`http://${wirt}/api/regel-konflikte`, {
        method: "POST",
        headers: { ...kopf, "x-forwarded-for": "10.13.0.4" },
        body: JSON.stringify({}),
      }), { dispatcher: hilfeRoute.kiDispatcherHolen() });
      expect(rKonf.status).toBe(200);
      const konfJson = await rKonf.json();
      expect(konfJson.ok).toBe(true);
      expect(konfJson.zusammenfassung).toBeUndefined();
      expect(globalThis.fetch).not.toHaveBeenCalled();
    } finally {
      if (altDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altDaten;
      if (altAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = altAblage;
      if (altPfeffer === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = altPfeffer;
      await rm(wurzel, { recursive: true, force: true });
    }
  });
});
