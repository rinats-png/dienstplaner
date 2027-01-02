/* ==========================================================================
   PROD-02 — KI-FERTIGSTELLUNG 54-F8, 54-F9, 54-F12, 54-F16, 54-F17
   (W112-B Gemini Developer API mockable Transport, Kostenfenster,
    fail-closed Gates, ehrliche `nichtBewertet`-Prüfung, PII-/Rollen-Schutz)

   Invarianten:
   - `globalThis.fetch` ist global gesperrt (0 echte Netzaufrufe).
   - 0 echte Schlüssel, 0 echte Personendaten, 0 Bestandsmutationen.
   - Standard-Gate `CENTRIC_KI_ANBIETER_LIVE=aus` / `CENTRIC_HILFE_ASSISTENT`
     bleibt durchgehend fail-closed.
   ========================================================================== */
// zeit-ok: HTTP-Routen prüfen Sitzungsablauf und ±5-Jahre-Grenze gegen Systemzeit
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { STARTSTUFE, startstufe, stufenKette } from "../server/lib/intelligence/gateway/router.mjs";
import { erzeugeSchluesselbund, SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { GEMINI_ENV_NAMEN, GEMINI_FUNKTIONS_KATALOG_19 } from "../server/lib/intelligence/transport/gemini-status.mjs";
import { erzeugeProduktivesGeminiGateway } from "../server/lib/intelligence/transport/gemini-server.mjs";
import {
  geminiKatalogParitaetPruefen,
  erzeugeProduktivenGeminiDispatcher,
} from "../server/lib/intelligence/transport/gemini-dispatcher.mjs";
import { GEMINI_KLARNAMEN_SYSTEM_ANWEISUNG, GEMINI_F9_HILFE_ANWEISUNG } from "../server/lib/intelligence/transport/http-transport.mjs";
import { geminiDeveloperApiBereitschaft } from "../server/lib/intelligence/konfig/developer-api.mjs";
import { hilfeGateway, laufenderKiDispatcher } from "../server/lib/intelligence/hilfe/gateway.mjs";
import { hilfeBeantworten, HILFE_TEXT_NICHT_VERFUEGBAR } from "../server/lib/intelligence/hilfe/assistent.mjs";
import {
  abschlussPruefliste,
  LEITSTAND_NICHT_BEWERTET,
  LEITSTAND_NICHT_BEWERTET_GRUENDE,
} from "../server/lib/leitstand-hinweise.mjs";
import {
  leitstandFaktenquelle,
  leitstandMitDispatcher,
  enthaeltErfundeneBewertung,
} from "../server/lib/intelligence/funktionen/leitstand-fakten.mjs";
import {
  schichtmodellFaktenquelle,
  schichtmodellErklaeren,
  F8_ERKLAERUNG_NICHT_VERFUEGBAR,
} from "../server/lib/intelligence/funktionen/schichtmodell-fakten.mjs";
import { rechenkernGegenrechnungErzeugen } from "../server/lib/intelligence/funktionen/rechenkern-gegenrechnung.mjs";
import { hinweiseAusgeben } from "../server/lib/auswertung-aktion.mjs";
import { PREISVERSION_BE02 } from "../server/lib/preise.mjs";
import { tarifShadowZuruecksetzen } from "../server/lib/tarif-weg.mjs";

const FESTE_ZEIT_MS = Date.parse("2026-12-26T10:00:00.000Z");
const HEUTE = "2026-12-26";
const STICHTAG = "2026-11-16";
const YM_F12 = "2026-11";
const AM = "2026-12-01T08:00:00.000Z";
const WIRT = "127.0.0.1:3000";

const SYNTH_KEY = ["synth", "prod02", "mock", "lokal", "0123456789abcdef"].join("-");
const SYNTH_ALIAS_HEX = Array.from({ length: 32 }, (_, i) => ((i * 3 + 17) & 0xff).toString(16).padStart(2, "0")).join("");
const SYNTH_MAC_HEX = Array.from({ length: 32 }, (_, i) => ((240 - i * 3) & 0xff).toString(16).padStart(2, "0")).join("");
const VERSIONEN = Object.freeze({ engine: "1.0", regelstand: "2026-12", tarifstand: "2026-12" });
const SCHALTER_AN = Object.freeze({ prozess: () => "an", laufzeit: () => "an" });
const PROD02_CODES = Object.freeze(["F8", "F9", "F12", "F16", "F17"]);

const w112Env = (extra = {}) => ({
  [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
  [GEMINI_ENV_NAMEN.schluessel]: SYNTH_KEY,
  [GEMINI_ENV_NAMEN.endpunkt]: "gemini_generate",
  [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-24",
  [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "70",
  [GEMINI_ENV_NAMEN.profil]: "qualitaet",
  [GEMINI_ENV_NAMEN.globalFreigabe]: "ja",
  [GEMINI_ENV_NAMEN.verfuegbaresGuthabenEuro]: "111.06",
  [GEMINI_ENV_NAMEN.entwicklungsReserveEuro]: "41.06",
  [GEMINI_ENV_NAMEN.tagesbudgetGesamtEuro]: "5",
  [GEMINI_ENV_NAMEN.projektObergrenzeEuro]: "70",
  [GEMINI_ENV_NAMEN.fensterBudgetEuro]: "2.5",
  [SCHLUESSEL_NAMEN.alias]: SYNTH_ALIAS_HEX,
  [SCHLUESSEL_NAMEN.mac]: SYNTH_MAC_HEX,
  ...extra,
});

const geminiResponse = (text, usage = { promptTokenCount: 100, candidatesTokenCount: 25, thoughtsTokenCount: 10 }) =>
  new Response(JSON.stringify({
    candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ text }) }] } }],
    usageMetadata: usage,
  }), { status: 200, headers: { "content-type": "application/json; charset=utf-8" } });

const da = (id, start, ende, n) => ({
  id, kurz: id, name: id === "F" ? "Frühdienst" : id === "S" ? "Spätdienst" : "Nachtdienst",
  start, ende, pause: 30, mindest: { mo_do: n, fr: n, sa: n, so: n },
});

function baueBetrieb(id = "m-prod02", extra = {}) {
  const einheiten = ["e1", "e2", "e3"].map((eid, i) => ({ id: eid, name: `Station ${eid}`, versatzTage: i * 2 }));
  const personen = [
    { id: "lt", vorname: "Elfriede", nachname: "Kornblume", rolle: "leitung", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "pl", vorname: "Dietmar", nachname: "Heidefeld", rolle: "planer", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "ma", vorname: "Mira", nachname: "Testfall", rolle: "mitarbeiter", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "br", vorname: "Gundula", nachname: "Ratsmitglied", rolle: "betriebsrat", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    ...einheiten.flatMap((e) => Array.from({ length: 6 }, (_, i) => ({
      id: `${e.id}p${i}`, vorname: `Kraft${i}`, nachname: `Muster${e.id}`,
      wochenstunden: 38, rolle: "mitarbeiter", qualifikationen: [], eintritt: "2020-01-01",
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e.id }], bereich: e.id,
    }))),
  ];
  return {
    id,
    name: `Haus ${id}`,
    bundesland: "HB",
    tarif: "enterprise",
    preisversion: PREISVERSION_BE02,
    anker: "2026-01-05",
    zyklus: { tage: ["F", "F", "S", "S", "-", "-", "-"] },
    einheiten,
    personen,
    qualifikationen: [],
    dienstarten: [da("F", "06:00", "14:00", 2), da("S", "14:00", "22:00", 2), da("N", "22:00", "06:00", 0)],
    vorgaben: [
      {
        id: "z-min-n", name: "MinN", status: "aktiv", regelart: "zaehlregel",
        parameter: { ereignis: "N", fenster: { art: "kalendermonat" }, richtung: "mindestens", grenze: 10 },
        geltung: { art: "betrieb" }, staerke: "muss", prioritaet: 1, grundlage: { art: "hausregel" },
      },
      {
        id: "z-max-n", name: "MaxN", status: "aktiv", regelart: "zaehlregel",
        parameter: { ereignis: "N", fenster: { art: "kalendermonat" }, richtung: "hoechstens", grenze: 4 },
        geltung: { art: "betrieb" }, staerke: "muss", prioritaet: 1, grundlage: { art: "hausregel" },
      },
    ],
    anfragen: [
      { id: "a-tausch", personId: "ma", typ: "tausch", status: "offen", datum: "2026-11-12" },
    ],
    abweichungen: {},
    abwesenheiten: [],
    einstellungen: {
      ruhezeit: 11,
      maxFolge: 6,
      kiSteuerung: {
        betrieb: { an: true, am: AM, vonRolle: "leitung" },
        betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
        funktionen: Object.fromEntries(PROD02_CODES.map((c) => [c, { an: true, am: AM, vonRolle: "leitung" }])),
      },
    },
    preisgestaltung: {
      intelligence: { tarif: "max", ab: "2020-01", zustimmung: { von: "Testleitung", datum: "2020-01-01" } },
    },
    ...extra,
  };
}

function baueW112Dispatcher({ env = w112Env(), mandant = baueBetrieb(), fetchFn, fensterBudgetMikroEuro } = {}) {
  const bestandObj = { version: 9, mandanten: [mandant] };
  const fQuelleLeitstand = leitstandFaktenquelle(() => HEUTE);
  const fQuelleSchicht = schichtmodellFaktenquelle(() => HEUTE);
  const faktenquelle = (a) => {
    if (a.funktion === "F12") return fQuelleLeitstand(a);
    if (a.funktion === "F8") return fQuelleSchicht(a);
    return [];
  };
  const gegenrechnung = rechenkernGegenrechnungErzeugen({
    sichtFuer: () => mandant,
    heute: () => HEUTE,
  });
  const optionen = {
    env,
    jetzt: () => FESTE_ZEIT_MS,
    ladeBestand: async () => structuredClone(bestandObj),
    schluesselbund: erzeugeSchluesselbund({ env }),
    audit: erzeugeAudit({ senke: () => {}, jetzt: () => FESTE_ZEIT_MS }),
    versionen: VERSIONEN,
    tarifFuer: () => "max",
    betriebAktiv: () => true,
    schalter: SCHALTER_AN,
    funktionenFreigegeben: PROD02_CODES,
    faktenquelle,
    gegenrechnung,
    fetchFn,
    pilotBudgetStore: { get: async () => null, setJSON: async () => {}, list: async () => ({ blobs: [] }) },
    senke: async () => {},
    startStand: { betriebe: {}, gesamt: { tag: HEUTE, credits: 0, kostenTag: 0 } },
    zeiten: { stufeMs: 5000, deadlineMs: 10000, maxWiederholungen: 0, minRestMs: 0 },
    ...(fensterBudgetMikroEuro !== undefined ? { fensterBudgetMikroEuro } : {}),
  };
  const produkt = erzeugeProduktivesGeminiGateway(optionen);
  const dispatcher = erzeugeProduktivenGeminiDispatcher(optionen);
  return { produkt, dispatcher, optionen, mandant };
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => {
    throw new Error("ECHTER_NETZAUFRUF_VERBOTEN");
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/* ==========================================================================
   1. STARTSTUFE.* & W112-B PARITÄT FÜR F8, F9, F12, F16, F17
   ========================================================================== */
describe("PROD-02 §1: STARTSTUFE.* & W112-B Parität für F8, F9, F12, F16, F17", () => {
  it("ordnet F8/F9/F12/F16/F17 deterministisch Stufe 1 zu, eskaliert nur aufwärts und schließt F7B/58 aus", () => {
    for (const code of PROD02_CODES) {
      expect(STARTSTUFE[code], code).toBe(1);
      expect(startstufe(code), code).toBe(1);
      expect(stufenKette(code, 3), code).toEqual([1, 2, 3]);
      expect(stufenKette(code, 1), code).toEqual([1]);
      expect(stufenKette(code, 0), code).toEqual([]);
      const eintrag = GEMINI_FUNKTIONS_KATALOG_19.find((e) => e.code === code);
      expect(eintrag, code).toBeDefined();
      expect(eintrag.stufe, code).toBe(1);
    }
    expect(startstufe("F7B")).toBeNull();
    expect(stufenKette("F7B")).toEqual([]);
    expect(geminiKatalogParitaetPruefen().ok).toBe(true);

    const bereitAus = geminiDeveloperApiBereitschaft(w112Env({ [GEMINI_ENV_NAMEN.liveSchalter]: "aus" }), () => FESTE_ZEIT_MS);
    expect(bereitAus.bereit).toBe(false);
    expect(bereitAus.gateOffen).toBe(false);
    expect(bereitAus.pruefpunkte.find((p) => p.id === "LIVE_SCHALTER")?.status).toBe("BLOCKED");
    for (const code of PROD02_CODES) {
      expect(bereitAus.funktionen19.find((f) => f.code === code)?.modell).toBe("gemini-3.5-flash-lite");
    }
    expect(bereitAus.eskalationsModell).toBe("gemini-4-carbon");
  });
});

/* ==========================================================================
   2. 54-F9 HILFE-ASSISTENT: GATEWAY-EINHÄNGUNG + W112-B MOCKABLE TRANSPORT
   ========================================================================== */
describe("PROD-02 §2: 54-F9 Hilfe-Assistent (hilfe/gateway.mjs + W112-B Transport + Fail-Closed)", () => {
  it("bleibt bei CENTRIC_KI_ANBIETER_LIVE=aus oder CENTRIC_HILFE_ASSISTENT!=an strikt null (0 Netzaufrufe)", () => {
    const fetchSpy = vi.fn();
    expect(hilfeGateway()).toBeNull();
    expect(laufenderKiDispatcher()).toBeNull();

    const m = baueBetrieb();
    const { optionen } = baueW112Dispatcher({ mandant: m, fetchFn: fetchSpy });
    expect(hilfeGateway({ ...optionen, env: w112Env({ [GEMINI_ENV_NAMEN.liveSchalter]: "aus" }) })).toBeNull();
    expect(hilfeGateway({ ...optionen, env: w112Env({ [GEMINI_ENV_NAMEN.globalFreigabe]: "aus" }) })).toBeNull();
    expect(hilfeGateway({ ...optionen, env: w112Env({ CENTRIC_HILFE_ASSISTENT: "aus" }) })).toBeNull();
    expect(hilfeGateway({ ...optionen, env: w112Env({ CENTRIC_HILFE_ASSISTENT: "suche" }) })).toBeNull();
    expect(hilfeGateway({ ...optionen, env: w112Env({ [GEMINI_ENV_NAMEN.projektObergrenzeEuro]: "2.5" }) })).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("führt F9 über hilfeGateway(optionen) mit W112-B gemini_generate (store:false, x-goog-api-key, Kostenfenster) aus und sperrt fremde Funktionen & Gesundheitsthemen", async () => {
    const aufrufe = [];
    const fetchFn = vi.fn(async (url, init) => {
      aufrufe.push({ url: String(url), headers: init.headers, body: String(init.body), redirect: init.redirect });
      return geminiResponse("Zum Einstempeln den Bereich Heute nutzen.");
    });
    const m = baueBetrieb();
    const { optionen, produkt } = baueW112Dispatcher({ mandant: m, fetchFn });
    expect(produkt?.kostenfenster).toBeDefined();

    const gw = hilfeGateway({ ...optionen, env: w112Env({ CENTRIC_HILFE_ASSISTENT: "an" }) });
    expect(gw).not.toBeNull();

    const sitzLt = { rolle: "leitung", person: "lt", bestand: "raum-prod02", betrieb: 0 };
    const r = await hilfeBeantworten({
      rolle: "leitung",
      frage: "Wie stemple ich ein? Kontakt elfriede@beispiel.invalid Tel +49 421 1234567",
      modus: "an",
      gateway: gw,
      sitzung: sitzLt,
    });
    expect(r.ok).toBe(true);
    expect(r.modell).toEqual({
      status: "fertig",
      quelle: "gemini",
      text: "Zum Einstempeln den Bereich Heute nutzen.",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });
    expect(aufrufe).toHaveLength(1);
    expect(aufrufe[0].url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent");
    expect(aufrufe[0].headers["x-goog-api-key"]).toBe(SYNTH_KEY);
    expect(aufrufe[0].redirect).toBe("error");
    expect(aufrufe[0].url).not.toContain(SYNTH_KEY);
    expect(aufrufe[0].body).not.toContain(SYNTH_KEY);
    expect(aufrufe[0].body).not.toMatch(/elfriede|beispiel\.invalid|1234567|Kornblume/i);
    const body = JSON.parse(aufrufe[0].body);
    expect(Object.hasOwn(body, "store")).toBe(false);
    expect(body.systemInstruction.parts[0].text).toBe(GEMINI_KLARNAMEN_SYSTEM_ANWEISUNG + GEMINI_F9_HILFE_ANWEISUNG);
    expect(body.generationConfig.responseMimeType).toBe("application/json");

    // Fremde Funktion an F9-Einhängung → KI_FUNKTION, 0 weitere Netzaufrufe
    for (const fremd of ["F8", "F12", "F16", "F17", "F2"]) {
      await expect(gw.ausfuehren(sitzLt, { funktion: fremd, eingabe: { fremdtext: ["x"] } }))
        .rejects.toMatchObject({ code: "KI_FUNKTION" });
    }
    // Gesundheitsthema → 0 Netzaufrufe, Hilfetexte bleiben
    const rGes = await hilfeBeantworten({
      rolle: "leitung",
      frage: "Wie stemple ich ein nach Krankheit und Arztbesuch?",
      modus: "an",
      gateway: gw,
      sitzung: sitzLt,
    });
    expect(rGes.passagen.length).toBeGreaterThan(0);
    expect(rGes.modell).toEqual({ status: "nicht_verfuegbar", text: HILFE_TEXT_NICHT_VERFUEGBAR });
    expect(aufrufe).toHaveLength(1);
  });

  it("Kostenfenster-Sperre auf F9 blockiert vor jedem Netzaufruf (0 fetchFn-Aufrufe) und erhält deterministische Hilfetexte", async () => {
    const fetchSpy = vi.fn(async () => geminiResponse("Darf nicht laufen."));
    const { optionen } = baueW112Dispatcher({
      env: w112Env({ CENTRIC_HILFE_ASSISTENT: "an" }),
      fetchFn: fetchSpy,
      fensterBudgetMikroEuro: 1,
    });
    const gw = hilfeGateway(optionen);
    expect(gw).not.toBeNull();

    const r = await hilfeBeantworten({
      rolle: "leitung",
      frage: "Wie stemple ich ein?",
      modus: "an",
      gateway: gw,
      sitzung: { rolle: "leitung", person: "lt", bestand: "raum-prod02", betrieb: 0 },
    });
    expect(r.ok).toBe(true);
    expect(r.passagen.length).toBeGreaterThan(0);
    expect(r.modell).toEqual({ status: "nicht_verfuegbar", text: HILFE_TEXT_NICHT_VERFUEGBAR });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

/* ==========================================================================
   3. 54-F12 ABSCHLUSS-ASSISTENT: LEITSTAND-HINWEISE, NICHT-BEWERTET & ZERO FABRICATION
   ========================================================================== */
describe("PROD-02 §3: 54-F12 Abschluss-Assistent (leitstand-hinweise.mjs, leitstand-fakten.mjs, auswertung-aktion.mjs)", () => {
  it("weist nichtBewertet explizit, ehrlich und unverfälscht aus und zählt Tausch-/Antragsdaten (von & datum) sauber", () => {
    expect(LEITSTAND_NICHT_BEWERTET.F12).toEqual(["zuschlagszuordnung", "vormonatsabweichung", "fehlende_zeiterfassung"]);
    for (const key of [...LEITSTAND_NICHT_BEWERTET.F11, ...LEITSTAND_NICHT_BEWERTET.F12]) {
      expect(typeof LEITSTAND_NICHT_BEWERTET_GRUENDE[key], key).toBe("string");
      expect(LEITSTAND_NICHT_BEWERTET_GRUENDE[key].length, key).toBeGreaterThan(15);
    }

    const m = baueBetrieb("m-f12", {
      anfragen: [
        { id: "t1", personId: "ma", typ: "tausch", status: "offen", von: "2026-11-05" },
        { id: "t2", personId: "ma", typ: "tausch", status: "offen", datum: "2026-11-18" },
        { id: "t-bad", personId: "ma", typ: "tausch", status: "offen", von: "2026-02-30" },
        { id: "a1", personId: "ma", typ: "urlaub", status: "offen", datum: "2026-11-20" },
        { id: "a-spaeter", personId: "ma", typ: "urlaub", status: "offen", von: "2026-12-05" },
      ],
    });
    const r = abschlussPruefliste(m, YM_F12);
    expect(r.ok).toBe(true);
    expect(r.nichtBewertet).toEqual(["zuschlagszuordnung", "vormonatsabweichung", "fehlende_zeiterfassung"]);
    expect(r.punkte.find((p) => p.art === "tausch_offen")).toMatchObject({ anzahl: 2, schwere: "pruefen", ziel: "tauschboerse" });
    expect(r.punkte.find((p) => p.art === "antrag_offen")).toMatchObject({ anzahl: 1, schwere: "pruefen", ziel: "antraege" });
    expect(JSON.stringify(r)).not.toMatch(/Elfriede|Kornblume|Mira|Testfall|e1p0/);
  });

  it("enthaeltErfundeneBewertung blockiert jede erfundene Bewertung zu nichtBewertet und erlaubt ehrliche Aussagen", () => {
    const nb = LEITSTAND_NICHT_BEWERTET.F12;
    for (const erfunden of [
      "Zuschlagszuordnung ist vollständig und korrekt.",
      "Es liegt keine Vormonatsabweichung vor.",
      "Es gibt keine fehlende Zeiterfassung im Monat.",
      "Die Zuschlagszuordnung wurde geprüft: ok.",
      "Zuschlagszuordnung ist nicht bewertet und unauffällig.",
      "Vormonatsabweichung: 0.",
      "Die Zuschlags\u034fzuordnung ist kor\u034frekt.",
      "Die Zuschlags\u0307zuordnung ist korrekt.",
      "Die Zuschlags\u0007zuordnung ist korrekt.",
    ]) {
      expect(enthaeltErfundeneBewertung(erfunden, nb), erfunden).toBe(true);
    }
    for (const ehrlich of [
      "Im Monat ist 1 Tausch offen.",
      "1 Tausch ist offen. Zuschlagszuordnung, Vormonatsabweichung und fehlende Zeiterfassung wurden nicht bewertet.",
      "Hinweis: Die Zuschlagszuordnung ist ausgenommen und nicht geprüft.",
    ]) {
      expect(enthaeltErfundeneBewertung(ehrlich, nb), ehrlich).toBe(false);
    }
  });

  it("leitstandMitDispatcher (F12) über W112-B Dispatcher: akzeptiert ehrliche Entwürfe, sperrt erfundene Bewertungen, PII, falsche Rollen und Kostenfenster", async () => {
    const m = baueBetrieb("m-f12-w112");
    const zr = { von: "2026-11-01", bis: "2026-11-30" };
    const sitzLt = { rolle: "leitung", person: "lt", bestand: "raum-prod02", betrieb: 0 };

    // 1. Echter W112-B Mock-Durchlauf mit ehrlichem Entwurfstext (mit Zahl 1 + nicht bewertet)
    const aufrufe = [];
    const { dispatcher, produkt } = baueW112Dispatcher({
      mandant: m,
      fetchFn: vi.fn(async (url, init) => {
        aufrufe.push({ url: String(url), headers: init.headers, body: String(init.body) });
        return geminiResponse("Gepruefte Abschlussliste: kennzahl.wert 1 ist vermerkt. Zuschlagszuordnung und Vormonatsabweichung wurden nicht bewertet.");
      }),
    });
    const okErg = await leitstandMitDispatcher({
      dispatcher, sitzung: sitzLt, funktion: "F12", sicht: m, zeitraum: zr, heute: HEUTE,
    });
    expect(okErg.ok).toBe(true);
    expect(okErg.nichtBewertet).toEqual(["zuschlagszuordnung", "vormonatsabweichung", "fehlende_zeiterfassung"]);
    expect(okErg.zusammenfassung).toMatchObject({
      verfuegbar: true,
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });
    expect(aufrufe).toHaveLength(1);
    expect(aufrufe[0].headers["x-goog-api-key"]).toBe(SYNTH_KEY);
    expect(Object.hasOwn(JSON.parse(aufrufe[0].body), "store")).toBe(false);
    // F12 ist laut positivliste.mjs personenbezug: true (KN-1 Klarnamen-ID-Pfad ohne Kontakt-/Gesundheitsdaten, Roh-IDs, Aliase oder Schlüssel).
    const contentsStr12 = JSON.stringify(JSON.parse(aufrufe[0].body).contents);
    expect(contentsStr12).not.toMatch(/"lt"|"ma1"|beispiel\.invalid|1234567|krank|diagnose|grippe|mutterschutz|schwerbehinder/i);
    expect(contentsStr12).not.toMatch(/\bP_[BCDFGHJKLMNPQRSTVWXZ]{8}\b/);
    expect(aufrufe[0].body).not.toContain(SYNTH_KEY);
    const direktF12 = await produkt.gateway.ausfuehren(sitzLt, { funktion: "F12", eingabe: { zeitraum: zr } });
    expect(direktF12.status).toBe("fertig");
    expect(produkt.kostenfenster.stand().belegtMikroEuro).toBeGreaterThan(0);

    // 1b. Ehrlicher Entwurf nennt alle drei nichtBewertet-Kategorien ausdrücklich als nicht bewertet
    const { dispatcher: dispAlle3 } = baueW112Dispatcher({
      mandant: m,
      fetchFn: vi.fn(async () => geminiResponse("Die gepruefte Abschlussliste liegt vor. Zuschlagszuordnung, Vormonatsabweichung und fehlende Zeiterfassung wurden nicht bewertet.")),
    });
    const okAlle3 = await leitstandMitDispatcher({
      dispatcher: dispAlle3, sitzung: sitzLt, funktion: "F12", sicht: m, zeitraum: zr, heute: HEUTE,
    });
    expect(okAlle3.ok).toBe(true);
    expect(okAlle3.zusammenfassung?.verfuegbar).toBe(true);

    // 2. Verbotene Rollen & Fremdsitzungen → 0 Dispatcher-Aufrufe
    const spyDisp = { status: () => ({ bereit: true }), ausfuehren: vi.fn() };
    for (const s of [
      { rolle: "mitarbeiter", person: "ma", bestand: "raum-prod02", betrieb: 0 },
      { rolle: "betriebsrat", person: "br", bestand: "raum-prod02", betrieb: 0 },
      { rolle: "subplaner", person: "sv", bestand: "raum-prod02", betrieb: 0 },
      { rolle: "betreiber", person: "bt", bestand: "raum-prod02", betrieb: 0 },
      { rolle: "leitung", person: "lt", bestand: "raum-prod02", betrieb: 0, intelligence: true },
      { rolle: "leitung", person: "lt", bestand: "raum-prod02", betrieb: 0, platzhalter: true },
    ]) {
      const r = await leitstandMitDispatcher({ dispatcher: spyDisp, sitzung: s, funktion: "F12", sicht: m, zeitraum: zr, heute: HEUTE });
      expect(r.ok).toBe(true);
      expect(r.zusammenfassung).toBeNull();
    }
    expect(spyDisp.ausfuehren).not.toHaveBeenCalled();

    // 3. Erfundene Bewertung & PII-Leak aus einem Mock-Dispatcher → fail-closed zusammenfassung: null
    for (const schlecht of [
      "Es ist 1 Tausch offen und die Zuschlagszuordnung ist korrekt.",
      "Es ist 1 Tausch offen; es gibt keine fehlende Zeiterfassung.",
      "Es ist 1 Tausch offen für Mira Testfall.",
      "Es ist 1 Tausch offen wegen Krankheit.",
    ]) {
      const dBad = {
        status: () => ({ bereit: true }),
        ausfuehren: vi.fn(async () => ({
          ok: true,
          modus: "gemini_gateway",
          ergebnis: {
            status: "fertig",
            ergebnis: { text: schlecht },
            kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
          },
        })),
      };
      const rBad = await leitstandMitDispatcher({ dispatcher: dBad, sitzung: sitzLt, funktion: "F12", sicht: m, zeitraum: zr, heute: HEUTE });
      expect(rBad.ok, schlecht).toBe(true);
      expect(rBad.nichtBewertet, schlecht).toEqual(["zuschlagszuordnung", "vormonatsabweichung", "fehlende_zeiterfassung"]);
      expect(rBad.zusammenfassung, schlecht).toBeNull();
    }

    // 4. Erschöpftes Kostenfenster → 0 Netzaufrufe, deterministische Prüfliste bleibt vollständig
    const fetchBlocked = vi.fn();
    const { dispatcher: dispBlocked } = baueW112Dispatcher({ mandant: m, fetchFn: fetchBlocked, fensterBudgetMikroEuro: 1 });
    const rBlocked = await leitstandMitDispatcher({ dispatcher: dispBlocked, sitzung: sitzLt, funktion: "F12", sicht: m, zeitraum: zr, heute: HEUTE });
    expect(rBlocked.ok).toBe(true);
    expect(rBlocked.punkte.length).toBeGreaterThan(0);
    expect(rBlocked.nichtBewertet).toEqual(["zuschlagszuordnung", "vormonatsabweichung", "fehlende_zeiterfassung"]);
    expect(rBlocked.zusammenfassung).toBeNull();
    expect(fetchBlocked).not.toHaveBeenCalled();
  });

  it("hinweiseAusgeben weist intelligence- und platzhalter-Sitzungen strikt ab (403)", async () => {
    const fakeStore = { get: vi.fn() };
    for (const s of [
      { rolle: "leitung", bestand: "r", betrieb: 0, intelligence: true },
      { rolle: "leitung", bestand: "r", betrieb: 0, platzhalter: true },
      { rolle: "leitung", bestand: "r", betrieb: 0, demo: true },
      { rolle: "leitung", bestand: "r", betrieb: 0, nurSicherung: true },
      { rolle: "betreiber", bestand: "r", betrieb: 0 },
    ]) {
      const r = await hinweiseAusgeben({ store: fakeStore, sitzung: s, rumpf: { art: "abschluss", ym: YM_F12 }, jetzt: new Date(FESTE_ZEIT_MS) });
      expect(r.status).toBe(403);
    }
    expect(fakeStore.get).not.toHaveBeenCalled();
  });
});

/* ==========================================================================
   4. 54-F8, 54-F16, 54-F17: W112-B TRANSPORT, KOSTENFENSTER, PII & ROLLEN
   ========================================================================== */
describe("PROD-02 §4: 54-F8, 54-F16, 54-F17 über W112-B Gemini Developer API Transport", () => {
  it("54-F8 schichtmodellErklaeren: echter W112-B Durchlauf, Zahlen-/PII-/Kennzeichnungs-/Kostenfenster-Sperren", async () => {
    const m = baueBetrieb("m-f8-w112");
    const sitzLt = { rolle: "leitung", person: "lt", bestand: "raum-prod02", betrieb: 0 };
    const aufrufe = [];
    const { dispatcher, produkt } = baueW112Dispatcher({
      mandant: m,
      fetchFn: vi.fn(async (url, init) => {
        aufrufe.push({ url: String(url), headers: init.headers, body: String(init.body) });
        return geminiResponse("Die Schichtfolge zeigt kennzahl.wert 0 laut Analyse.");
      }),
    });

    const ok = await schichtmodellErklaeren({
      sitzung: sitzLt, m, stichtag: STICHTAG, dispatcher, schalter: SCHALTER_AN, funktionenFreigegeben: ["F8"],
    });
    expect(ok.ok).toBe(true);
    expect(ok.erklaerung).toMatchObject({
      verfuegbar: true,
      quelle: "gemini",
      text: "Die Schichtfolge zeigt kennzahl.wert 0 laut Analyse.",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });
    expect(aufrufe).toHaveLength(1);
    expect(aufrufe[0].headers["x-goog-api-key"]).toBe(SYNTH_KEY);
    expect(Object.hasOwn(JSON.parse(aufrufe[0].body), "store")).toBe(false);
    expect(aufrufe[0].body).not.toMatch(/Elfriede|Kornblume|Mira|Testfall/);
    const direktF8 = await produkt.gateway.ausfuehren(sitzLt, { funktion: "F8", eingabe: { zeitraum: { von: STICHTAG, bis: STICHTAG } } });
    expect(direktF8.status).toBe("fertig");
    expect(produkt.kostenfenster.stand().belegtMikroEuro).toBeGreaterThan(0);

    // Fehlende veroeffentlicht-Kennzeichnung, erfundene Zahl 999 und PII-Leak werden fail-closed verworfen
    for (const [label, erg] of [
      ["ohne veroeffentlicht", { text: "Schichtfolge geprueft.", kz: { kiGestuetzt: true, entwurf: true, geprueft: true } }],
      ["erfundene Zahl", { text: "Es bestehen 999 Verstoesse.", kz: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } }],
      ["PII Klarname", { text: "Schichtfolge fuer Mira Testfall.", kz: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } }],
      ["Gesundheitsbegriff", { text: "Abweichung wegen Krankheit.", kz: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } }],
    ]) {
      const dBad = {
        status: () => ({ bereit: true }),
        ausfuehren: vi.fn(async () => ({
          ok: true,
          modus: "gemini_gateway",
          ergebnis: { status: "fertig", ergebnis: { text: erg.text }, kennzeichnung: erg.kz },
        })),
      };
      const rBad = await schichtmodellErklaeren({
        sitzung: sitzLt, m, stichtag: STICHTAG, dispatcher: dBad, schalter: SCHALTER_AN, funktionenFreigegeben: ["F8"],
      });
      expect(rBad.ok, label).toBe(true);
      expect(rBad.erklaerung.verfuegbar, label).toBe(false);
      expect(rBad.erklaerung.text, label).toBe(F8_ERKLAERUNG_NICHT_VERFUEGBAR);
    }

    // Erschöpftes Kostenfenster → 0 Netzaufrufe
    const fetchZero = vi.fn();
    const { dispatcher: dispZero } = baueW112Dispatcher({ mandant: m, fetchFn: fetchZero, fensterBudgetMikroEuro: 1 });
    const rZero = await schichtmodellErklaeren({
      sitzung: sitzLt, m, stichtag: STICHTAG, dispatcher: dispZero, schalter: SCHALTER_AN, funktionenFreigegeben: ["F8"],
    });
    expect(rZero.ok).toBe(true);
    expect(rZero.erklaerung.verfuegbar).toBe(false);
    expect(fetchZero).not.toHaveBeenCalled();
  });

  it("54-F16 & 54-F17 über W112-B Dispatcher: Stufe 1, store:false, PII-Sperre (KI_LECK), Rollen-Sperre (KI_ROLLE) & Kostenfenster", async () => {
    const m = baueBetrieb("m-f16-f17");
    const aufrufe = [];
    const { dispatcher, produkt } = baueW112Dispatcher({
      mandant: m,
      fetchFn: vi.fn(async (url, init) => {
        aufrufe.push({ url: String(url), headers: init.headers, body: String(init.body) });
        return geminiResponse("Gepruefte Regelzusammenfassung ohne personenbezogene Daten.");
      }),
    });

    const sitzPl = { rolle: "planer", person: "pl", bestand: "raum-prod02", betrieb: 0 };
    const r16 = await dispatcher.ausfuehren({
      funktion: "F16",
      sitzung: sitzPl,
      anfrage: { funktion: "F16", eingabe: { zeitraum: { von: HEUTE, bis: HEUTE }, fremdtext: ["Nach Nachtdienst kein Frühdienst"] } },
    });
    expect(r16.ok).toBe(true);
    expect(r16.modus).toBe("gemini_gateway");
    expect(r16.stufe).toBe(1);
    expect(r16.ergebnis.status).toBe("fertig");

    const r17 = await dispatcher.ausfuehren({
      funktion: "F17",
      sitzung: sitzPl,
      anfrage: { funktion: "F17", eingabe: { zeitraum: { von: HEUTE, bis: HEUTE } } },
    });
    expect(r17.ok).toBe(true);
    expect(r17.modus).toBe("gemini_gateway");
    expect(r17.stufe).toBe(1);
    expect(r17.ergebnis.status).toBe("fertig");

    expect(aufrufe).toHaveLength(2);
    for (const a of aufrufe) {
      expect(a.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent");
      expect(a.headers["x-goog-api-key"]).toBe(SYNTH_KEY);
      expect(Object.hasOwn(JSON.parse(a.body), "store")).toBe(false);
      expect(a.body).not.toMatch(/Elfriede|Kornblume|Dietmar|Heidefeld|Mira|Testfall|MinN|MaxN/);
    }
    const direktF17 = await produkt.gateway.ausfuehren(sitzPl, {
      funktion: "F17",
      eingabe: { zeitraum: { von: HEUTE, bis: HEUTE } },
    });
    expect(direktF17.status).toBe("fertig");
    expect(produkt.kostenfenster.stand().belegtMikroEuro).toBeGreaterThan(0);

    // PII-/Gesundheits-Eingabe auf F16 → KI_LECK, 0 weitere Netzaufrufe
    const rLeak = await dispatcher.ausfuehren({
      funktion: "F16",
      sitzung: sitzPl,
      anfrage: { funktion: "F16", eingabe: { zeitraum: { von: HEUTE, bis: HEUTE }, fremdtext: ["Elfriede Kornblume wegen Krankheit kein Nachtdienst"] } },
    });
    expect(rLeak).toMatchObject({ ok: false, modus: "fehler", grund: "KI_LECK" });

    // Verbotene Rollen auf F16 & F17 → KI_ROLLE, 0 weitere Netzaufrufe
    for (const rolle of ["mitarbeiter", "betriebsrat", "subplaner", "betreiber"]) {
      for (const fn of ["F16", "F17"]) {
        const res = await dispatcher.ausfuehren({
          funktion: fn,
          sitzung: { rolle, person: "ma", bestand: "raum-prod02", betrieb: 0 },
          anfrage: { funktion: fn, eingabe: { zeitraum: { von: HEUTE, bis: HEUTE } } },
        });
        expect(res, `${fn} ${rolle}`).toMatchObject({ ok: false, modus: "fehler", grund: "KI_ROLLE" });
      }
    }
    expect(aufrufe).toHaveLength(3);

    // Erschöpftes Kostenfenster auf F16 & F17 → 0 Netzaufrufe, Rückfall
    const fetchZero = vi.fn();
    const { dispatcher: dispZero } = baueW112Dispatcher({ mandant: m, fetchFn: fetchZero, fensterBudgetMikroEuro: 1 });
    for (const fn of ["F16", "F17"]) {
      const rZ = await dispZero.ausfuehren({
        funktion: fn,
        sitzung: sitzPl,
        anfrage: {
          funktion: fn,
          eingabe: fn === "F16"
            ? { zeitraum: { von: HEUTE, bis: HEUTE }, fremdtext: ["Nach Nachtdienst kein Frühdienst"] }
            : { zeitraum: { von: HEUTE, bis: HEUTE } },
        },
      });
      expect(rZ.ok, fn).toBe(true);
      expect(rZ.ergebnis.status, fn).toBe("rueckfall");
    }
    expect(fetchZero).not.toHaveBeenCalled();
  });
});

/* ==========================================================================
   5. HTTP-ROUTEN-INTEGRATION (F8, F9, F16, F17) & PROZESS-CACHE-INVALIDIERUNG
   ========================================================================== */
describe("PROD-02 §5: HTTP-Routen F8/F9/F16/F17 mit W112-B Budget-/Gate-Guards", () => {
  let wurzel, laden, daten, f8Mod, regelMod, hilfeMod, kontoSchreiben, ablageSchluessel, B, schutz, grenzeGutachten, grenzeHilfe;
  let tokenLt, tokenPl;
  let nr = 0;

  const ENV_KEYS = [
    ...Object.values(GEMINI_ENV_NAMEN),
    SCHLUESSEL_NAMEN.alias,
    SCHLUESSEL_NAMEN.mac,
    "CENTRIC_KI_MODUS",
    "CENTRIC_HILFE_ASSISTENT",
    "CENTRIC_KI_NOTSCHALTER",
  ];
  const envBackup = {};

  const envLeeren = () => {
    for (const k of ENV_KEYS) delete process.env[k];
  };
  const envSetzen = (obj) => {
    envLeeren();
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) process.env[k] = String(v);
    }
  };

  async function postJson(handler, pfad, { rumpf = {}, token, dispatcher } = {}) {
    nr += 1;
    const headers = {
      host: WIRT,
      origin: `http://${WIRT}`,
      "content-type": "application/json",
      "x-forwarded-for": `10.42.${Math.floor(nr / 250)}.${nr % 250}`,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    };
    const res = await handler(
      new Request(`http://${WIRT}${pfad}`, { method: "POST", headers, body: JSON.stringify(rumpf) }),
      dispatcher !== undefined ? { ip: "127.0.0.1", dispatcher } : { ip: "127.0.0.1" },
    );
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { /* leer */ }
    return { status: res.status, text, json };
  }

  beforeAll(async () => {
    for (const k of [...ENV_KEYS, "CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT"]) {
      envBackup[k] = process.env[k];
    }
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-prod02-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = ["prod02", "test", "pfeffer", "nur", "lokal", "0123456789"].join("-");
    delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
    envLeeren();

    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    schutz = await import("../server/lib/schutz.mjs");
    grenzeGutachten = { ...schutz.GRENZEN.gutachten };
    grenzeHilfe = { ...schutz.GRENZEN.hilfe };
    schutz.GRENZEN.gutachten = { ...grenzeGutachten, versuche: 100000 };
    schutz.GRENZEN.hilfe = { ...grenzeHilfe, versuche: 100000 };

    daten = (await import("../server/funktionen/daten.mjs")).default;
    f8Mod = await import("../server/funktionen/schichtmodell-analyse.mjs");
    regelMod = await import("../server/funktionen/regel-erklaerer.mjs");
    hilfeMod = await import("../server/funktionen/hilfe.mjs");
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    B = await import("../server/lib/bestand.mjs");

    await B.bestandSchreiben(laden(), "prod02-raum", { version: 9, mandanten: [baueBetrieb("m-prod02")] }, { durch: "PROD02" });
    for (const [code, rolle, person] of [["PR02-LT01-0001", "leitung", "lt"], ["PR02-PL01-0002", "planer", "pl"]]) {
      await kontoSchreiben(laden(), ablageSchluessel(code), {
        name: `${rolle} ${person}`, bestand: "prod02-raum", rolle, person, betrieb: 0, mandantId: "m-prod02",
        angelegt: "2026-01-01T00:00:00.000Z",
      });
      const login = await postJson(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
      expect(login.json.token, login.text).toBeTruthy();
      if (rolle === "leitung") tokenLt = login.json.token;
      else tokenPl = login.json.token;
    }
  }, 180000);

  afterAll(async () => {
    for (const [k, v] of Object.entries(envBackup)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    if (schutz && grenzeGutachten) schutz.GRENZEN.gutachten = grenzeGutachten;
    if (schutz && grenzeHilfe) schutz.GRENZEN.hilfe = grenzeHilfe;
    if (wurzel && wurzel.startsWith(tmpdir())) await rm(wurzel, { recursive: true, force: true });
  });

  afterEach(() => {
    envLeeren();
    tarifShadowZuruecksetzen();
  });

  it("laufenderKiDispatcher validiert ungültige Anfrage-Typen und invalidiert prozessCache bei Änderung von projektObergrenzeEuro & fensterBudgetEuro", async () => {
    envSetzen({ ...w112Env(), CENTRIC_KI_MODUS: "an", CENTRIC_HILFE_ASSISTENT: "an" });
    const d = laufenderKiDispatcher();
    expect(d).not.toBeNull();
    expect(d.status().bereit).toBe(true);
    expect(d.status().protokoll).toBe("gemini_generate");

    // Ungültige Anfrage (Array / String) wird strikt abgelehnt
    expect(await d.ausfuehren({ funktion: "F8", anfrage: [] }))
      .toEqual({ ok: false, modus: "abgelehnt", code: "ANFRAGE_UNGUELTIG", ergebnis: null });
    expect(await d.ausfuehren({ funktion: "F16", anfrage: "ungueltig" }))
      .toEqual({ ok: false, modus: "abgelehnt", code: "ANFRAGE_UNGUELTIG", ergebnis: null });

    // Echten prozessCache-Eintrag über gemocktes fetch befüllen (0 echte Netzaufrufe)
    const mockFetch = vi.fn(async () => geminiResponse("Zum Einstempeln den Bereich Heute nutzen."));
    vi.stubGlobal("fetch", mockFetch);
    const sitzLt = { rolle: "leitung", person: "lt", bestand: "prod02-raum", betrieb: 0, mandantId: "m-prod02" };
    const erster = await d.ausfuehren({
      funktion: "F9",
      sitzung: sitzLt,
      anfrage: { funktion: "F9", eingabe: { fremdtext: ["Frage: Wie stemple ich ein?", "Hilfetext h1: Im Bereich Heute stempeln."] } },
    });
    expect(erster.ok).toBe(true);
    expect(erster.ergebnis.status).toBe("fertig");
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Laufzeitänderung an CENTRIC_KI_FENSTER_BUDGET_EURO (bleibt offenes Gate, erzwingt aber Cache-Invalidierung -> 0.001 € Fenster blockt vor Netz)
    process.env[GEMINI_ENV_NAMEN.fensterBudgetEuro] = "0.001";
    const nachFenster = await d.ausfuehren({
      funktion: "F9",
      sitzung: sitzLt,
      anfrage: { funktion: "F9", eingabe: { fremdtext: ["Frage: Wie stemple ich aus?", "Hilfetext h1: Im Bereich Heute stempeln."] } },
    });
    expect(nachFenster.ok).toBe(true);
    expect(nachFenster.ergebnis.status).toBe("rueckfall");
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Laufzeitänderung ausschließlich an CENTRIC_KI_PROJEKT_OBERGRENZE_EURO (fensterBudgetEuro bleibt 2.5):
    // 1. Mit 60 € → Cache neu gebaut, Aufruf gelingt (mockFetch = 2)
    process.env[GEMINI_ENV_NAMEN.fensterBudgetEuro] = "2.5";
    process.env[GEMINI_ENV_NAMEN.projektObergrenzeEuro] = "60";
    const nachObergrenzeOk = await d.ausfuehren({
      funktion: "F9",
      sitzung: sitzLt,
      anfrage: { funktion: "F9", eingabe: { fremdtext: ["Frage: Wo sehe ich meinen Plan?", "Hilfetext h2: Im Bereich Plan."] } },
    });
    expect(nachObergrenzeOk.ok).toBe(true);
    expect(nachObergrenzeOk.ergebnis.status).toBe("fertig");
    expect(mockFetch).toHaveBeenCalledTimes(2);

    // 2. Nur CENTRIC_KI_PROJEKT_OBERGRENZE_EURO auf 2.51 € (Netto-Monatsbudget 0,01 € = 10.000 µ€ < Worst-Case-Reservierung):
    // Gate bleibt formal offen, prozessCache MUSS invalidiert werden -> KI_KONTINGENT vor Netz (mockFetch bleibt 2)
    process.env[GEMINI_ENV_NAMEN.projektObergrenzeEuro] = "2.51";
    const nachObergrenzeKlein = await d.ausfuehren({
      funktion: "F9",
      sitzung: sitzLt,
      anfrage: { funktion: "F9", eingabe: { fremdtext: ["Frage: Wie tausche ich einen Dienst?", "Hilfetext h3: In der Tauschbörse."] } },
    });
    expect(nachObergrenzeKlein).toMatchObject({ ok: false, modus: "fehler", grund: "KI_KONTINGENT" });
    expect(mockFetch).toHaveBeenCalledTimes(2);

    // W112-B Budget-Cap <= Fensterbudget → sofort fail-closed gesperrt
    process.env[GEMINI_ENV_NAMEN.projektObergrenzeEuro] = "2.5";
    expect(d.status().bereit).toBe(false);
    expect(laufenderKiDispatcher()).toBeNull();
    expect(hilfeGateway()).toBeNull();
  });

  it("HTTP-Routen F8, F16, F17 nutzen W112-B Dispatcher nur bei offenem global_pseudonymisiert-Gate und sperren bei LIVE=aus / ungültiger Projekt-Obergrenze", async () => {
    const bereitDisp = (text) => ({
      status: vi.fn(() => ({ bereit: true })),
      ausfuehren: vi.fn(async () => ({
        ok: true,
        modus: "gemini_gateway",
        ergebnis: {
          status: "fertig",
          ergebnis: { text },
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
        },
      })),
    });

    // Geschlossene W112-B Gates: LIVE=aus, fehlende globalFreigabe, Projekt-Obergrenze <= Fensterbudget
    for (const [label, override] of [
      ["LIVE=aus", { [GEMINI_ENV_NAMEN.liveSchalter]: "aus" }],
      ["ohne globalFreigabe", { [GEMINI_ENV_NAMEN.globalFreigabe]: "aus" }],
      ["Obergrenze <= Fenster", { [GEMINI_ENV_NAMEN.projektObergrenzeEuro]: "2.5" }],
    ]) {
      envSetzen(w112Env(override));
      const d = bereitDisp("Darf nicht laufen.");
      const r8 = await postJson(f8Mod.default, "/api/schichtmodell-analyse", { token: tokenLt, rumpf: { stichtag: STICHTAG }, dispatcher: d });
      const r16 = await postJson(regelMod.default, "/api/regel-uebersetzen", { token: tokenPl, rumpf: { satz: "Nach Nachtdienst kein Frühdienst" }, dispatcher: d });
      const r17 = await postJson(regelMod.default, "/api/regel-konflikte", { token: tokenPl, rumpf: {}, dispatcher: d });
      expect(r8.status, `F8 ${label}`).toBe(200);
      expect(r8.json.erklaerung, `F8 ${label}`).toBeUndefined();
      expect(r16.status, `F16 ${label}`).toBe(200);
      expect(r16.json.zusammenfassung, `F16 ${label}`).toBeUndefined();
      expect(r17.status, `F17 ${label}`).toBe(200);
      expect(r17.json.zusammenfassung, `F17 ${label}`).toBeUndefined();
      expect(d.ausfuehren, label).not.toHaveBeenCalled();
    }

    // Offenes W112-B global_pseudonymisiert Gate mit gemocktem Dispatcher → alle drei liefern geprüfte Entwürfe
    envSetzen(w112Env());
    const d8 = bereitDisp("Die Analyse meldet 0 Ruhezeitverletzungen.");
    const d16 = bereitDisp("Entwurf begrenzt auf höchstens 3 Dienste in Folge mit 2 freien Tagen.");
    const d17 = bereitDisp("Es besteht 1 Konflikt zwischen mindestens 10 und höchstens 4.");

    const r8Ok = await postJson(f8Mod.default, "/api/schichtmodell-analyse", { token: tokenLt, rumpf: { stichtag: STICHTAG }, dispatcher: d8 });
    expect(r8Ok.status).toBe(200);
    expect(r8Ok.json.erklaerung).toMatchObject({
      verfuegbar: true,
      quelle: "gemini",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });

    const r16Ok = await postJson(regelMod.default, "/api/regel-uebersetzen", {
      token: tokenPl, rumpf: { satz: "Höchstens 3 Nachtdienste in Folge, danach 2 Tage frei" }, dispatcher: d16,
    });
    expect(r16Ok.status).toBe(200);
    expect(r16Ok.json.zusammenfassung).toMatchObject({
      verfuegbar: true,
      quelle: "gemini",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });

    const r17Ok = await postJson(regelMod.default, "/api/regel-konflikte", { token: tokenPl, rumpf: {}, dispatcher: d17 });
    expect(r17Ok.status).toBe(200);
    expect(r17Ok.json.zusammenfassung).toMatchObject({
      verfuegbar: true,
      quelle: "gemini",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });

    // F9 /api/hilfe/frage mit CENTRIC_KI_ANBIETER_LIVE=aus bleibt fail-closed ohne Netz
    envSetzen({ CENTRIC_HILFE_ASSISTENT: "an", [GEMINI_ENV_NAMEN.liveSchalter]: "aus" });
    const r9 = await postJson(hilfeMod.default, "/api/hilfe/frage", { token: tokenLt, rumpf: { frage: "Wie stemple ich ein?" } });
    expect(r9.status).toBe(200);
    expect(r9.json.modell).toEqual({ status: "nicht_verfuegbar", text: "nicht verfügbar" });
    expect(r9.json.passagen.length).toBeGreaterThan(0);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});
