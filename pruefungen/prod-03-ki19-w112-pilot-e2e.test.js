/* ==========================================================================
   PROD-03 — KI-19 FREE-PILOT E2E-VERIFIKATION GEGEN DEN W112-B GEMINI
   DEVELOPER API MOCK-LAYER (`gemini_generate`, Profil `qualitaet`)

   Prüft ALLE 19 BE-02-KI-Funktionen (`53`, `54-F1..F6`, `54-F8..F18`, `55-F7A`)
   über die produktive W112-B-Factory (`erzeugeProduktivesGeminiGateway` +
   `erzeugeProduktivenGeminiDispatcher`) mit injiziertem Mock-`fetchFn`:
     1. 4-Schichten-Kostendeckel (Guthabenplan 111,06 − 41,06 = 70 €,
        Projekt-Obergrenze − 10-Min-Marge = 67,50 €, rollierendes 10-Min-Fenster
        2,50 €, persistente `Limits` Tag/Monat + §-2-Mandantengrenzen).
     2. Alle 19 KI-Funktionen E2E: `store: false`, `x-goog-api-key` nur im Header,
        `systemInstruction`, `responseMimeType: "application/json"`,
        Qualitätsprofil-Routing (`gemini-3.5-flash-lite` / `gemini-4-neon` /
        `gemini-4-carbon`), Pseudonymisierung & 0 PII-Lecks, Ist-Kostenbuchung.
     3. 55-F7A Maskierungspflicht (rohe Tabelle -> KI_FUNKTION bei 0 HTTP,
        maskiertes Paket -> fertig) + unveränderte harte Prod-Gates.
     4. Rollen- & Mandantenisolation sowie Betriebsrat (BR) strikt PII-frei
        (KI_ROLLE auf allen 18 Funktionen, 0 HTTP-Aufrufe, 0 PII).
     5. Deterministischer Fehler-Rückfall (429, 500, 503, 408 Timeout,
        Safety-Block, ungültiges JSON, erschöpftes 10-Min-Kostenfenster).
   ========================================================================== */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

import {
  GEMINI_ENV_NAMEN,
  GEMINI_FUNKTIONS_KATALOG_19,
  geminiLaufzeitStatus,
  geminiProduktivBudgetAusEnv,
} from "../server/lib/intelligence/transport/gemini-status.mjs";
import { GEMINI_KLARNAMEN_SYSTEM_ANWEISUNG, GEMINI_F9_HILFE_ANWEISUNG } from "../server/lib/intelligence/transport/http-transport.mjs";
import { erzeugeProduktivesGeminiGateway } from "../server/lib/intelligence/transport/gemini-server.mjs";
import {
  geminiKatalogParitaetPruefen,
  erzeugeProduktivenGeminiDispatcher,
} from "../server/lib/intelligence/transport/gemini-dispatcher.mjs";
import { geminiGuthabenPlan } from "../server/lib/intelligence/konfig/guthaben.mjs";
import { geminiDeveloperApiBereitschaft } from "../server/lib/intelligence/konfig/developer-api.mjs";
import { KOSTENFENSTER_STANDARD } from "../server/lib/intelligence/limits/kostenfenster.mjs";
import { LIVE_SCHALTER_NAME, LIVE_SCHLUESSEL_NAME } from "../server/lib/intelligence/gateway/anbieter-live.mjs";
import { erzeugeSchluesselbund, SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { startstufe } from "../server/lib/intelligence/gateway/router.mjs";
import { MIKRO_JE_EURO } from "../server/lib/intelligence/credits-vorgaben.mjs";
import { funktionEintrag, FREISCHALTUNG_GESPERRT, FREMDTEXT_NUR_MASKIERT } from "../server/lib/intelligence/positivliste.mjs";
import { KI_GESPERRT } from "../server/lib/ki-steuerung.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";
import { faktenquelleErzeugen } from "../server/lib/engine/rechenkern.mjs";
import { leitstandFaktenquelle } from "../server/lib/intelligence/funktionen/leitstand-fakten.mjs";
import { schichtmodellFaktenquelle } from "../server/lib/intelligence/funktionen/schichtmodell-fakten.mjs";
import { personalansatzFaktenquelle } from "../server/lib/intelligence/funktionen/personalansatz-fakten.mjs";
import { altplanTabelleMaskieren, f7aPaketPruefen } from "../server/lib/intelligence/funktionen/altplan-maskierung.mjs";
import { altplanVorschau, F7A_TEXT } from "../server/lib/intelligence/funktionen/altplan.mjs";
import { mitVergleichImLauf, vergleichImLauf } from "../server/lib/intelligence/funktionen/aenderungs-kontext.mjs";
import { rechenkernGegenrechnungErzeugen } from "../server/lib/intelligence/funktionen/rechenkern-gegenrechnung.mjs";

const JETZT_MS = Date.parse("2026-12-26T12:00:00.000Z");
const HEUTE = "2026-12-26";
const VORTAG = "2026-12-27";
const TAG = "2026-12-28";
const AM = "2026-12-01T08:00:00.000Z";

/* Synthetische Platzhalter ohne echte Geheimnisse. */
const PILOT_MOCK_KEY = ["pilot", "w112b", "lokal", "mock", "0123456789abcdef"].join("-");
const PILOT_ALIAS_HEX = Array.from({ length: 32 }, (_, i) => ((i * 11 + 5) & 0xff).toString(16).padStart(2, "0")).join("");
const PILOT_MAC_HEX = Array.from({ length: 32 }, (_, i) => ((241 - i * 3) & 0xff).toString(16).padStart(2, "0")).join("");

const ALLE_18_CODES = Object.freeze([
  "F1", "F2", "F3", "F4", "F5", "F6", "F7A", "F8", "F9",
  "F10", "F11", "F12", "F13", "F14", "F15", "F16", "F17", "F18",
]);
const ALLE_19_IDS = Object.freeze([
  "53", "54-F1", "54-F2", "54-F3", "54-F4", "54-F5", "54-F6", "54-F8", "54-F9",
  "54-F10", "54-F11", "54-F12", "54-F13", "54-F14", "54-F15", "54-F16", "54-F17", "54-F18", "55-F7A",
]);

const PII_SONDEN = Object.freeze([
  "884421", "884422", "884423", "884477",
  "1984-05-19", "hildegard.schattenhofer@klinik-geheim.invalid",
  "DE89370400440532013000", "Lindenallee", "Nordkueste",
  "Influenza", "Schwangerschaft", "Mutterschutz", "Schwerbehinderung",
  "pers_geheim_77", PILOT_MOCK_KEY, PILOT_ALIAS_HEX, PILOT_MAC_HEX,
]);
const EIGENE_NAMEN_SONDEN = Object.freeze([
  "Hildegard", "Schattenhofer", "Korbinian", "Waldkirch", "Seraphina", "Tannenberg",
]);

function pilotEnv(extra = {}) {
  return {
    [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
    [GEMINI_ENV_NAMEN.schluessel]: PILOT_MOCK_KEY,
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
    [SCHLUESSEL_NAMEN.alias]: PILOT_ALIAS_HEX,
    [SCHLUESSEL_NAMEN.mac]: PILOT_MAC_HEX,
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

function mandant(id = "m-alpha", name = "Klinikum Nordkueste", extra = {}) {
  const team = Array.from({ length: 6 }, (_, i) => person(
    `t${i + 1}`, `Fachkraft${i + 1}`, `Musterteam${i + 1}`, "mitarbeiter", { personalnummer: `77010${i}` },
  ));
  return {
    id, name, bundesland: "HB", tarif: "enterprise", preisversion: "2026-12-24", anker: "2026-01-05",
    anschrift: { strasse: "Lindenallee 42", ort: "28195 Bremen" },
    zyklus: { tage: ["F", "F", "S", "S", "-", "-", "-"] },
    einheiten: [
      { id: "e1", name: "Intensivstation Sonnenblick", versatzTage: 0, pool: false, bedarf: { F: { mo_do: 2, fr: 2, sa: 2, so: 2 }, S: { mo_do: 1, fr: 1, sa: 1, so: 1 } } },
      { id: "e2", name: "Springerpool Westwind", versatzTage: 2, pool: true },
    ],
    qualifikationen: [{ id: "PFK", kurz: "PFK", name: "Pflegefachkraft" }],
    dienstarten: [
      { id: "F", kurz: "F", name: "Frühdienst", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } },
      { id: "S", kurz: "S", name: "Spätdienst", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "N", kurz: "N", name: "Nachtdienst", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    ],
    vorgaben: [],
    personen: [
      person("lt", "Hildegard", "Schattenhofer", "leitung", {
        imSchichtdienst: false, personalnummer: "884421", geburtsdatum: "1984-05-19",
        email: "hildegard.schattenhofer@klinik-geheim.invalid", iban: "DE89370400440532013000",
      }),
      person("pl", "Korbinian", "Waldkirch", "planer", { imSchichtdienst: false, personalnummer: "884422" }),
      person("br", "Seraphina", "Tannenberg", "betriebsrat", { imSchichtdienst: false, personalnummer: "884423" }),
      person("pers_geheim_77", "Wendelin", "Osterbrink", "mitarbeiter", {
        personalnummer: "884477", mutterschutz: { gemeldet: true }, schwerbehindert: true,
      }),
      person("ma2", "Friederike", "Moorbach", "mitarbeiter", { personalnummer: "884488" }),
      ...team,
    ],
    abweichungen: {
      [`pers_geheim_77|${TAG}`]: "F",
      [`ma2|${VORTAG}`]: "N",
      [`ma2|${TAG}`]: "F",
      [`t1|${TAG}`]: "F",
      [`t2|${TAG}`]: "S",
    },
    abwesenheiten: [{ id: "ab-1", personId: "t3", von: TAG, bis: TAG, art: "krank", grund: "Influenza" }],
    krankmeldungen: [{ id: "km-1", personId: "t4", von: TAG, bis: TAG, status: "eingegangen", verlauf: [], notiz: "Mutterschutz" }],
    anfragen: [], nachrichten: [], notrufe: [],
    einstellungen: {
      ruhezeit: 11, maxFolge: 6, veroeffentlichtBis: "2027-01-31",
      kiSteuerung: {
        betrieb: { an: true, am: AM, vonRolle: "leitung" },
        betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
        funktionen: Object.fromEntries(ALLE_18_CODES.map((c) => [c, { an: true, am: AM, vonRolle: "leitung" }])),
      },
    },
    ...extra,
  };
}

function jsonResp(daten, status = 200) {
  return new Response(JSON.stringify(daten), { status, headers: { "content-type": "application/json; charset=utf-8" } });
}

function sichereAntwortAusBody() {
  return "Gepruefter Pilot-Entwurf ohne erfundene Zahlen.";
}

function f7aMaskenPaket(m, raum = "raum-alpha") {
  const sp = sperrlisteBilden(m, { raum });
  const res = altplanTabelleMaskieren({
    tabelle: [["Personalnummer", "Datum", "Kuerzel"], ["884477", "28.12.2026", "F"]],
    sperrliste: sp, proben: 1,
  });
  expect(res.ok).toBe(true);
  return JSON.stringify(res.paket);
}

function anfrageFuer(code, m, raum = "raum-alpha") {
  const freigabe = startstufe(code) >= 2 ? { creditsFreigabe: 8 } : {};
  switch (code) {
    case "F5": return { funktion: "F5", eingabe: { fremdtext: ["Stichworte: Dienstbesprechung Freitag"] } };
    case "F6": return { funktion: "F6", eingabe: { zeitraum: { von: TAG, bis: TAG }, fremdtext: ["Frage: Wie ist die Besetzung?"] } };
    case "F7A": return { funktion: "F7A", eingabe: { zeitraum: { von: TAG, bis: TAG }, fremdtext: [f7aMaskenPaket(m, raum)] } };
    case "F9": return { funktion: "F9", eingabe: { fremdtext: ["Frage: Wie funktioniert Einstempeln?", "Hilfetext h1: Einstempeln im Dienstplan."] } };
    case "F16": return { funktion: "F16", eingabe: { zeitraum: { von: HEUTE, bis: HEUTE }, fremdtext: ["Nach Nachtdienst kein Frühdienst"] } };
    case "F1": return { funktion: "F1", eingabe: { zeitraum: { von: TAG, bis: TAG } }, bezug: { datum: TAG, personId: "pers_geheim_77" } };
    case "F2": return { funktion: "F2", eingabe: { zeitraum: { von: TAG, bis: TAG } }, bezug: { datum: TAG, einheitId: "e1" } };
    default: return { funktion: code, eingabe: { zeitraum: { von: HEUTE, bis: TAG } }, ...freigabe };
  }
}

function baueW112PilotStack(opts = {}) {
  const env = pilotEnv(opts.envExtra);
  const alpha = mandant("m-alpha", "Klinikum Nordkueste");
  const beta = mandant("m-beta", "Seniorenstift Alpenblick", {
    personen: [
      person("lt-b", "Benedikt", "Gipfelsturm", "leitung", { imSchichtdienst: false, personalnummer: "660001" }),
      person("only_in_beta", "Quirin", "Fremdmandant", "mitarbeiter", { personalnummer: "660099" }),
    ],
  });
  const raeume = new Map([
    ["raum-alpha", { version: 9, mandanten: [alpha] }],
    ["raum-beta", { version: 9, mandanten: [beta] }],
  ]);
  const httpAufrufe = [];
  const auditEvents = [];
  const vergleichStand = opts.vergleichStand || mandant("m-alpha", "Klinikum Nordkueste", { abweichungen: {} });
  const f14Param = { personalansatz: -1, abwesenheitsquote: 20 };

  const fetchFn = async (url, init = {}) => {
    const rec = { url: String(url), method: init.method, headers: { ...(init.headers || {}) }, bodyText: String(init.body ?? "") };
    httpAufrufe.push(rec);
    if (opts.fetchImpl) return opts.fetchImpl(url, init, rec);
    return jsonResp({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ text: sichereAntwortAusBody(rec.bodyText) }) }] } }],
      usageMetadata: { promptTokenCount: 150, candidatesTokenCount: 30, thoughtsTokenCount: 20 },
    });
  };

  let letzteSicht = alpha;
  const kernQ = faktenquelleErzeugen({ heute: () => HEUTE, vergleich: () => vergleichImLauf() || vergleichStand });
  const leitQ = leitstandFaktenquelle(() => HEUTE);
  const schichtQ = schichtmodellFaktenquelle(() => HEUTE);
  const paQ = personalansatzFaktenquelle(() => HEUTE, { parameter: f14Param, imTarif: true });
  const faktenquelle = (a) => {
    letzteSicht = a.sicht;
    if (a.funktion === "F4" || a.funktion === "F11" || a.funktion === "F12") return leitQ(a);
    if (a.funktion === "F8") return schichtQ(a);
    if (a.funktion === "F10" || a.funktion === "F14") return paQ(a);
    return kernQ(a);
  };
  const gegenrechnung = rechenkernGegenrechnungErzeugen({
    sichtFuer: () => letzteSicht,
    heute: () => HEUTE,
    vergleich: () => vergleichImLauf() || vergleichStand,
    personalansatz: () => ({ parameter: f14Param, imTarif: true }),
  });

  const gemeinsameOpt = {
    env,
    jetzt: () => JETZT_MS,
    ladeBestand: async (raum) => {
      const b = raeume.get(raum);
      if (!b) throw new Error("RAUM_UNBEKANNT");
      return structuredClone(b);
    },
    schluesselbund: erzeugeSchluesselbund({ env }),
    audit: erzeugeAudit({ senke: (e) => auditEvents.push(e), jetzt: () => JETZT_MS }),
    tarifFuer: () => "max",
    funktionenFreigegeben: ALLE_18_CODES,
    betriebAktiv: (s) => !(s && (s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true)),
    mandantIdFuer: (s) => (s && s.bestand === "raum-beta" ? "m-beta" : "m-alpha"),
    pilotBudgetStore: { get: async () => null, setJSON: async () => {}, list: async () => ({ blobs: [] }) },
    senke: async () => {},
    startStand: { betriebe: {}, gesamt: { tag: HEUTE, credits: 0, kostenTag: 0 } },
    personJeStunde: { leitung: 500, planer: 500, mitarbeiter: 500 },
    personJeTag: { leitung: 1000, planer: 1000, mitarbeiter: 1000 },
    gleicheAnfrageJe10Min: 500,
    faktenquelle,
    gegenrechnung,
    zeiten: { stufeMs: 2_000, deadlineMs: 5_000, maxWiederholungen: 0, minRestMs: 0 },
    schlafen: async () => {},
    fetchFn,
  };

  const produkt = erzeugeProduktivesGeminiGateway(gemeinsameOpt);
  const dispatcher = erzeugeProduktivenGeminiDispatcher(gemeinsameOpt);
  return { env, alpha, beta, vergleichStand, produkt, dispatcher, httpAufrufe, auditEvents };
}

beforeEach(() => {
  vi.stubEnv(LIVE_SCHALTER_NAME, "aus");
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("ECHTER_NETZAUFRUF_VERBOTEN"); }));
});

afterEach(() => {
  expect(process.env[LIVE_SCHALTER_NAME]).toBe("aus");
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("PROD-03 · W112-B KI-19 Free-Pilot E2E (4-Schichten-Deckel, store:false, PII, RBAC/BR, Fallback)", () => {
  it("Schicht 1–4 Kostendeckel: 67,50 € Monat, 5 € Tag, 2,50 € rollierendes 10-Min-Fenster, 0 HTTP bei Erschöpfung", async () => {
    const plan = geminiGuthabenPlan({
      gcpGuthabenEuro: 91.06, prepaidEuro: 20, entwicklungsReserveEuro: 41.06,
      projektObergrenzeEuro: 70, fensterBudgetEuro: 2.5, automatischeAufladungAktiv: false,
    });
    expect(plan).toMatchObject({ bereit: true, verfuegbarEuro: 111.06, nachReserveEuro: 70, obergrenzeNettoEuro: 67.5, produktivMonatsBudgetEuro: 67.5 });

    const env = pilotEnv();
    const budget = geminiProduktivBudgetAusEnv(env);
    expect(budget).toMatchObject({
      budgetFehler: false, projektObergrenzeEuro: 70, fensterBudgetEuro: 2.5,
      effektivesMonatsBudgetEuro: 67.5, effektivesTagesBudgetEuro: 5,
    });
    const status = geminiLaufzeitStatus(env, () => JETZT_MS);
    expect(status.bereit).toBe(true);
    expect(status.datenschutzModus).toBe("global_klarnamen_ohne_gesundheit");
    expect(status.klarnamenGesperrt).toBe(false);
    expect(status.modelle).toEqual({ stufe1: "gemini-3.5-flash-lite", stufe2: "gemini-4-neon", stufe3: "gemini-4-carbon" });

    const bereit = geminiDeveloperApiBereitschaft(pilotEnv({ [LIVE_SCHALTER_NAME]: "aus" }), () => JETZT_MS);
    expect(bereit.bereit).toBe(false);
    expect(bereit.pruefpunkte.find((p) => p.id === "LIVE_SCHALTER")?.status).toBe("BLOCKED");
    expect(bereit.pruefpunkte.find((p) => p.id === "ANWENDUNG_STORE_FALSE")?.status).toBe("NOT_APPLICABLE");

    const stack = baueW112PilotStack();
    expect(stack.produkt.laufzeit.kostenfenster.stand().budgetMikroEuro).toBe(KOSTENFENSTER_STANDARD.budgetMikroEuro);

    /* Erschöpftes 10-Min-Kostenfenster (0,01 €) sperrt vor dem Transport mit 0 HTTP-Aufrufen. */
    const eng = baueW112PilotStack({ envExtra: { [GEMINI_ENV_NAMEN.fensterBudgetEuro]: "0.01" } });
    const res = await eng.dispatcher.ausfuehren({
      funktion: "F18",
      sitzung: { rolle: "leitung", person: "lt", bestand: "raum-alpha", betrieb: 0 },
      anfrage: anfrageFuer("F18", eng.alpha),
      deterministischerRueckfall: () => ({ deterministisch: "F18" }),
    });
    expect(res.ok).toBe(true);
    expect(res.ergebnis.status).toBe("rueckfall");
    expect(eng.httpAufrufe).toHaveLength(0);
  });

  it("Alle 19 KI-Funktionen (53 + 18 Fachfunktionen) laufen E2E gegen W112-B Mock mit store:false, Qualitäts-Routing & 0 PII-Lecks", async () => {
    expect(geminiKatalogParitaetPruefen().ok).toBe(true);
    expect(GEMINI_FUNKTIONS_KATALOG_19.map((e) => e.id)).toEqual(ALLE_19_IDS);
    expect(erzeugeProduktivenGeminiDispatcher({ env: { ...process.env } })).toBeNull();

    const stack = baueW112PilotStack();
    expect(stack.dispatcher.status().bereit).toBe(true);
    const sitzLt = { rolle: "leitung", person: "lt", bestand: "raum-alpha", betrieb: 0 };

    for (const code of ALLE_18_CODES) {
      const vor = stack.httpAufrufe.length;
      const ziel = code === "F9" ? stack.produkt.hilfeGateway() : stack.produkt.gateway;
      const ergebnis = await mitVergleichImLauf(stack.vergleichStand, () =>
        ziel.ausfuehren(sitzLt, anfrageFuer(code, stack.alpha)),
      );
      expect(ergebnis.status, code).toBe("fertig");
      expect(stack.httpAufrufe, code).toHaveLength(vor + 1);

      const call = stack.httpAufrufe[vor];
      const erwartetModell = startstufe(code) === 2 ? "gemini-4-neon" : "gemini-3.5-flash-lite";
      expect(call.url, code).toBe(`https://generativelanguage.googleapis.com/v1beta/models/${erwartetModell}:generateContent`);
      expect(call.headers["x-goog-api-key"], code).toBe(PILOT_MOCK_KEY);
      expect(call.url.includes(PILOT_MOCK_KEY), code).toBe(false);

      const body = JSON.parse(call.bodyText);
      expect(Object.hasOwn(body, "store"), `${code} ohne store`).toBe(false);
      expect(body.systemInstruction.parts[0].text, `${code} systemInstruction`).toBe(
        code === "F9" ? GEMINI_KLARNAMEN_SYSTEM_ANWEISUNG + GEMINI_F9_HILFE_ANWEISUNG : GEMINI_KLARNAMEN_SYSTEM_ANWEISUNG,
      );
      expect(body.generationConfig.responseMimeType, `${code} JSON`).toBe("application/json");

      for (const sonde of PII_SONDEN) {
        expect(call.bodyText, `${code} PII leak: ${sonde}`).not.toContain(sonde);
      }
      const eintrag = funktionEintrag(code);
      if (!eintrag.personenbezug) {
        for (const name of EIGENE_NAMEN_SONDEN) {
          expect(call.bodyText, `${code} unerwarteter Personen-/Einheitsname: ${name}`).not.toContain(name);
        }
      }
      const inner = JSON.parse(body.contents[0].parts[0].text);
      expect(call.bodyText, `${code} keine synthetischen P_-Aliase im KN-1-Pfad`).not.toMatch(/\bP_[BCDFGHJKLMNPQRSTVWXZ]{8}\b/);
      if (!eintrag.personenbezug) {
        for (const fakt of inner.paket.fakten) {
          expect(String(fakt.alias || ""), `${code} kein P_-Alias`).not.toMatch(/^P_/);
        }
      }
    }

    /* Kostenfenster hat die tatsächlichen Ist-Kosten aller 18 Aufrufe gebucht (> 0 und < 0,10 €). */
    const belegtMikro = stack.produkt.laufzeit.kostenfenster.stand().belegtMikroEuro;
    expect(belegtMikro).toBeGreaterThan(0);
    expect(belegtMikro).toBeLessThan(0.1 * MIKRO_JE_EURO);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("55-F7A: Maskierungspflicht erzwingt f7aPaketPruefen (0 HTTP bei Rohtext), unveränderte harte Sperren", async () => {
    expect(Object.keys(FREISCHALTUNG_GESPERRT)).toEqual([]);
    expect(Object.keys(KI_GESPERRT)).toEqual([]);
    expect(Object.keys(FREMDTEXT_NUR_MASKIERT)).toEqual(["F7A"]);
    expect(f7aPaketPruefen("Personalnummer;Datum;Kuerzel\n884477;28.12.2026;F")).toBe(false);

    const stack = baueW112PilotStack();
    const sitzLt = { rolle: "leitung", person: "lt", bestand: "raum-alpha", betrieb: 0 };
    const roh = await stack.dispatcher.ausfuehren({
      funktion: "F7A",
      sitzung: sitzLt,
      anfrage: { funktion: "F7A", eingabe: { zeitraum: { von: TAG, bis: TAG }, fremdtext: ["Hildegard;28.12.2026;F"] } },
    });
    expect(roh).toMatchObject({ ok: false, modus: "fehler", grund: "KI_FUNKTION" });
    expect(stack.httpAufrufe).toHaveLength(0);

    const vorschau = await altplanVorschau({
      sitzung: sitzLt,
      anfrage: { zeilen: [{ personalnummer: "884477", datum: TAG, kuerzel: "F" }] },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [stack.alpha] }),
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      funktionenFreigegeben: ["F7A"],
      dispatcher: stack.dispatcher,
      maskiertesPaket: f7aMaskenPaket(stack.alpha),
    });
    expect(vorschau.zusammenfassung).toMatchObject({
      verfuegbar: true,
      quelle: "gemini",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false },
    });
    expect(stack.httpAufrufe).toHaveLength(1);
    expect(Object.hasOwn(JSON.parse(stack.httpAufrufe[0].bodyText), "store")).toBe(false);
  });

  it("Rollen-, Mandantenisolation & Betriebsrat (BR) strikt PII-frei (0 HTTP für BR/Betreiber, Notschalter isoliert Alpha)", async () => {
    const stack = baueW112PilotStack();
    const sitzBr = { rolle: "betriebsrat", person: "br", bestand: "raum-alpha", betrieb: 0 };
    const sitzBetr = { rolle: "betreiber", person: "bt", bestand: "raum-alpha", betrieb: 0 };
    const sitzMa = { rolle: "mitarbeiter", person: "ma2", bestand: "raum-alpha", betrieb: 0 };
    const sitzPl = { rolle: "planer", person: "pl", bestand: "raum-alpha", betrieb: 0 };

    for (const code of ALLE_18_CODES) {
      const rBr = await stack.dispatcher.ausfuehren({ funktion: code, sitzung: sitzBr, anfrage: anfrageFuer(code, stack.alpha) });
      expect(rBr, `BR ${code}`).toMatchObject({ ok: false, modus: "fehler", grund: "KI_ROLLE" });
      const rBetr = await stack.dispatcher.ausfuehren({ funktion: code, sitzung: sitzBetr, anfrage: anfrageFuer(code, stack.alpha) });
      expect(rBetr, `Betreiber ${code}`).toMatchObject({ ok: false, modus: "fehler", grund: "KI_ROLLE" });
    }
    expect(stack.httpAufrufe).toHaveLength(0);

    /* Mitarbeiter darf seit BE-10A (28.12.2026) auch F9-KI nicht aufrufen (nur deterministische Hilfesuche); F1/F4/F7A/F18/F9 abgelehnt */
    for (const verboten of ["F1", "F4", "F7A", "F18", "F9"]) {
      const rMa = await stack.dispatcher.ausfuehren({ funktion: verboten, sitzung: sitzMa, anfrage: anfrageFuer(verboten, stack.alpha) });
      expect(rMa, `MA ${verboten}`).toMatchObject({ ok: false, modus: "fehler", grund: "KI_ROLLE" });
    }

    /* Planer darf nicht auf F4 / F8 (nur Leitung) */
    for (const nurLt of ["F4", "F8"]) {
      const rPl = await stack.dispatcher.ausfuehren({ funktion: nurLt, sitzung: sitzPl, anfrage: anfrageFuer(nurLt, stack.alpha) });
      expect(rPl, `PL ${nurLt}`).toMatchObject({ ok: false, modus: "fehler", grund: "KI_ROLLE" });
    }

    /* Mandanten-Notschalter isoliert Alpha, Beta läuft weiter */
    const notStack = baueW112PilotStack({ envExtra: { CENTRIC_KI_NOTSCHALTER: "raum-alpha/m-alpha" } });
    const rAlpha = await notStack.dispatcher.ausfuehren({
      funktion: "F5",
      sitzung: { rolle: "leitung", person: "lt", bestand: "raum-alpha", betrieb: 0 },
      anfrage: anfrageFuer("F5", notStack.alpha),
    });
    expect(rAlpha).toMatchObject({ ok: false, modus: "fehler", grund: "KI_PAUSIERT" });
    const rBeta = await notStack.dispatcher.ausfuehren({
      funktion: "F5",
      sitzung: { rolle: "leitung", person: "lt-b", bestand: "raum-beta", betrieb: 0 },
      anfrage: anfrageFuer("F5", notStack.beta, "raum-beta"),
    });
    expect(rBeta.ok).toBe(true);
    expect(rBeta.ergebnis.status).toBe("fertig");
  });

  it("Fehler-Rückfall auf deterministische Ausgabe bei 429, 500, 503, 408 Timeout, Safety-Block & kaputtem JSON", async () => {
    const fehlerFaelle = [
      ["HTTP 429", async () => jsonResp({ error: "rate" }, 429)],
      ["HTTP 500", async () => jsonResp({ error: "server" }, 500)],
      ["HTTP 503", async () => jsonResp({ error: "unavailable" }, 503)],
      ["HTTP 408", async () => jsonResp({ error: "timeout" }, 408)],
      ["Safety-Block", async () => jsonResp({ promptFeedback: { blockReason: "SAFETY" } }, 200)],
      ["Kaputtes JSON", async () => new Response("{ungueltig", { status: 200 })],
    ];
    const sitzLt = { rolle: "leitung", person: "lt", bestand: "raum-alpha", betrieb: 0 };

    for (const [label, impl] of fehlerFaelle) {
      const stack = baueW112PilotStack({ fetchImpl: impl });
      const rF1 = await stack.dispatcher.ausfuehren({
        funktion: "F1",
        sitzung: sitzLt,
        anfrage: anfrageFuer("F1", stack.alpha),
        deterministischerRueckfall: () => ({ deterministisch: true }),
      });
      expect(rF1.ok, label).toBe(true);
      expect(rF1.ergebnis.status, label).toBe("rueckfall");
      expect(JSON.stringify(rF1)).not.toContain(PILOT_MOCK_KEY);

      const rF7a = await altplanVorschau({
        sitzung: sitzLt,
        anfrage: { zeilen: [{ personalnummer: "884477", datum: TAG, kuerzel: "F" }] },
        heute: HEUTE,
        ladeBestand: async () => ({ version: 9, mandanten: [stack.alpha] }),
        schalter: { prozess: () => "an", laufzeit: () => "an" },
        funktionenFreigegeben: ["F7A"],
        dispatcher: stack.dispatcher,
        maskiertesPaket: f7aMaskenPaket(stack.alpha),
      });
      expect(rF7a.zusammenfassung, `F7A ${label}`).toEqual({ verfuegbar: false, text: F7A_TEXT });
    }
  });
});
