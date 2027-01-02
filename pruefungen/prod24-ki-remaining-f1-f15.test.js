/* ==========================================================================
   PROD-24 — KI-HÄRTUNG 53 (Gateway / Budget / W112-B) & 54-F1..F6, F10, F11, F14, F15

   Prüft alle nicht durch PROD-01..04 tiefgehärteten KI-Funktionen gegen:
     1. Router STARTSTUFE & Katalog-Parität (19 Einträge, F7B/58 ausgeschlossen)
     2. W112-B gemini_generate (store: false, x-goog-api-key, systemInstruction,
        responseMimeType, CENTRIC_GEMINI_GLOBAL_FREIGABE=ja, profil=qualitaet)
     3. Geschlossenes Default-Gate CENTRIC_KI_ANBIETER_LIVE=aus (0 Netzaufrufe,
        ehrliche deutsche deterministische Rückfälle, kein Fake-„KI aktiv“-Badge)
     4. Kosten-/Guthaben-Schranke, Prepaid-Deckel, keine Doppelverplanung,
        keine negativen/NaN-Kosten, Idempotenz bei parallelem Retry & Batch-Dach
     5. PII-Maskierung & leckpruefung fail-closed auf Ein- UND Ausgabe für alle
        10 Funktionen (F1..F6, F10, F11, F14, F15) inkl. batch-nachtlauf.mjs
     6. F5 Mehrsprachigkeit (en/pl/tr) ehrlich ungeprüft (geprueft: false)
     7. Post-Call-Revalidierung der HTTP-Routen (Notschalter während KI-Aufruf)
     8. Mandantenisolation & Strang-C-Importgrenzen

   Invarianten:
   - `globalThis.fetch` ist durchgehend gesperrt (0 echte Netzaufrufe).
   - 0 echte API-Schlüssel, 0 echte Personendaten, 0 Bestandsmutationen.
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { STARTSTUFE, startstufe, stufenKette } from "../server/lib/intelligence/gateway/router.mjs";
import { erzeugeSchluesselbund, SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { Limits } from "../server/lib/intelligence/gateway/limits.mjs";
import { erzeugeKostenfenster, kostenfensterTransport } from "../server/lib/intelligence/limits/kostenfenster.mjs";
import { GEMINI_ENV_NAMEN, GEMINI_FUNKTIONS_KATALOG_19, geminiProduktivBudgetAusEnv } from "../server/lib/intelligence/transport/gemini-status.mjs";
import { geminiKatalogParitaetPruefen, erzeugeProduktivenGeminiDispatcher } from "../server/lib/intelligence/transport/gemini-dispatcher.mjs";
import { erzeugeProduktivesGeminiGateway } from "../server/lib/intelligence/transport/gemini-server.mjs";
import { GEMINI_KLARNAMEN_SYSTEM_ANWEISUNG } from "../server/lib/intelligence/transport/http-transport.mjs";
import { geminiDeveloperApiBereitschaft } from "../server/lib/intelligence/konfig/developer-api.mjs";
import { geminiGuthabenPlan } from "../server/lib/intelligence/konfig/guthaben.mjs";
import { erklaeren, ERKLAERER_TEXT } from "../server/lib/intelligence/funktionen/erklaerer.mjs";
import { ausfallVorschlag, F3_TEXT } from "../server/lib/intelligence/funktionen/ausfallvorschlag.mjs";
import { leitstandMitDispatcher, leitstandFaktenquelle } from "../server/lib/intelligence/funktionen/leitstand-fakten.mjs";
import {
  nachrichtenEntwurf,
  NACHRICHTEN_SPRACHEN,
  UEBERSETZUNG_FREIGABE_HINWEIS,
} from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import { UEBERSETZUNG_PRUEFSTAND, sprachenStrukturPruefen } from "../server/lib/intelligence/funktionen/nachrichten-sprachen.mjs";
import { NACHRICHTEN_VORLAGEN } from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import { frageAnDaten, F6_TEXT_NICHT_VERFUEGBAR } from "../server/lib/intelligence/funktionen/fragen-an-daten.mjs";
import { personalansatzMitDispatcher, personalansatzFaktenquelle } from "../server/lib/intelligence/funktionen/personalansatz-fakten.mjs";
import { aenderungsuebersicht, meineAenderungen, F15_ZUSAMMENFASSUNG_TEXT } from "../server/lib/intelligence/funktionen/aenderungsuebersicht.mjs";
import { erzeugeBatchLauf, erzeugeBatchDispatcherAdapter } from "../server/lib/intelligence/funktionen/batch-lauf.mjs";
import { erzeugeBatchNachtlauf, nachtlaufBetriebKey } from "../server/lib/intelligence/funktionen/batch-nachtlauf.mjs";
import { sperrlisteBilden, bekannteAliasPlatzhalterEntfernen } from "../server/lib/intelligence/leckpruefung.mjs";
import { rechenkernGegenrechnungErzeugen } from "../server/lib/intelligence/funktionen/rechenkern-gegenrechnung.mjs";
import { vergleichImLauf } from "../server/lib/intelligence/funktionen/aenderungs-kontext.mjs";
import { betrieb, bestand, S, sitzung } from "./intelligence-gateway-fixture.mjs";
import { offenePersonenAm } from "../server/lib/klaerung.mjs";
import { planZellen } from "../server/lib/engine/aenderungen.mjs";
import { faktenquelleErzeugen } from "../server/lib/engine/rechenkern.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FESTE_ZEIT_MS = Date.parse("2026-12-26T10:00:00.000Z");
const HEUTE = "2026-11-02";
const SCHALTER_AN = Object.freeze({ prozess: () => "an", laufzeit: () => "an" });
const VERSIONEN = Object.freeze({ engine: "1.0", regelstand: "2026-12", tarifstand: "2026-12" });
const SYNTH_KEY = ["synth", "prod24", "mock", "lokal", "0123456789abcdef"].join("-");
const SYNTH_ALIAS_HEX = Array.from({ length: 32 }, (_, i) => ((i * 5 + 11) & 0xff).toString(16).padStart(2, "0")).join("");
const SYNTH_MAC_HEX = Array.from({ length: 32 }, (_, i) => ((251 - i * 5) & 0xff).toString(16).padStart(2, "0")).join("");
const PROD24_CODES = Object.freeze(["F1", "F2", "F3", "F4", "F5", "F6", "F10", "F11", "F14", "F15"]);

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

const geminiAntwort = (text, usage = { promptTokenCount: 120, candidatesTokenCount: 30, thoughtsTokenCount: 15 }) =>
  new Response(JSON.stringify({
    candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ text }) }] } }],
    usageMetadata: usage,
  }), { status: 200, headers: { "content-type": "application/json; charset=utf-8" } });

function erstelleMemStore() {
  const daten = new Map();
  return {
    daten,
    async get(key) {
      return daten.has(key) ? structuredClone(daten.get(key)) : null;
    },
    async setJSON(key, val) {
      daten.set(key, structuredClone(val));
    },
    async delete(key) {
      daten.delete(key);
    },
    async list({ prefix = "" } = {}) {
      const blobs = [];
      for (const k of daten.keys()) {
        if (k.startsWith(prefix)) blobs.push({ key: k });
      }
      return { blobs };
    },
  };
}

function baueW112Dispatcher(rawBestand, fetchFn, extraEnv = {}, extraOpt = {}) {
  const env = w112Env(extraEnv);
  const schluesselbund = erzeugeSchluesselbund({ env });
  const auditEreignisse = [];
  const audit = erzeugeAudit({ senke: (e) => auditEreignisse.push(e), jetzt: () => FESTE_ZEIT_MS });
  const kernQuelle = faktenquelleErzeugen({ heute: () => HEUTE, vergleich: vergleichImLauf });
  const lsQuelle = leitstandFaktenquelle(() => HEUTE);
  const paQuelle = personalansatzFaktenquelle(() => HEUTE, { imTarif: true, parameter: extraOpt.parameter });
  const faktenquelle = (a) => {
    if (a.funktion === "F4" || a.funktion === "F11") return lsQuelle(a);
    if (a.funktion === "F10" || a.funktion === "F14") return paQuelle(a);
    return kernQuelle(a);
  };
  const gegenrechnung = rechenkernGegenrechnungErzeugen({
    sichtFuer: () => rawBestand.mandanten[0],
    heute: () => HEUTE,
    vergleich: vergleichImLauf,
    personalansatz: () => ({ imTarif: true, parameter: extraOpt.parameter }),
  });
  const dispatcher = erzeugeProduktivenGeminiDispatcher({
    env,
    schluesselbund,
    audit,
    versionen: VERSIONEN,
    funktionenFreigegeben: PROD24_CODES,
    ladeBestand: async () => rawBestand,
    tarifFuer: () => "max",
    betriebAktiv: () => true,
    schalter: SCHALTER_AN,
    pilotBudgetStore: { get: async () => null, setJSON: async () => {}, list: async () => ({ blobs: [] }) },
    senke: () => {},
    startStand: { betriebe: {}, gesamt: { tag: "", credits: 0, kostenTag: 0 } },
    faktenquelle,
    gegenrechnung,
    fetchFn,
    jetzt: () => FESTE_ZEIT_MS,
    ...extraOpt,
  });
  return { dispatcher, auditEreignisse, env };
}

function baueRichBetrieb(id = "m1") {
  const b = betrieb(id);
  b.tarif = "enterprise";
  b.anker = "2026-11-02";
  b.dienstarten = b.dienstarten.map((d) => ({ ...d, mindest: { mo_do: 2, fr: 2, sa: 1, so: 1 } }));
  b.personen = b.personen.map((p) => ({ ...p, eintritt: "2026-01-01" }));
  const am = { am: "2026-11-01T00:00:00.000Z", von: "l1" };
  b.einstellungen = {
    ...b.einstellungen,
    kiSteuerung: {
      betrieb: { an: true, ...am },
      betriebsratFrage: { antwort: "nein", ...am },
      funktionen: Object.fromEntries(PROD24_CODES.map((c) => [c, { an: true, ...am }])),
    },
  };
  b.abwesenheiten = [
    ...b.abwesenheiten,
    { id: "ab5", personId: "a2", von: "2026-11-05", bis: "2026-11-06", art: "krank", grund: "Magen-Darm", anmerkung: "AU Dr. Klein" },
  ];
  b.krankmeldungen = [{ id: "k1", personId: "a3", von: "2026-11-04", bis: "2026-11-04", status: "eingegangen", notiz: "Grippe Fieber" }];
  return b;
}

let fetchSpy;
beforeEach(() => {
  fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => {
    throw new Error("NETZ_GESPERRT");
  });
});
afterEach(() => {
  fetchSpy.mockRestore();
});

/* ==========================================================================
   1. ROUTER, KATALOG-PARITÄT & W112-B DEFAULT-GATE (53)
   ========================================================================== */
describe("PROD-24 §1: 53 Gateway, STARTSTUFE-Parität & geschlossenes W112-B Default-Gate", () => {
  it("ordnet F1..F6, F10, F11, F14, F15 exakt zu (F3 -> Stufe 2 Neon, Rest Stufe 1 Flash-Lite) und schließt F7B/58 aus", () => {
    expect(geminiKatalogParitaetPruefen().ok).toBe(true);
    expect(GEMINI_FUNKTIONS_KATALOG_19).toHaveLength(19);
    for (const code of PROD24_CODES) {
      const erwartet = code === "F3" ? 2 : 1;
      expect(STARTSTUFE[code], code).toBe(erwartet);
      expect(startstufe(code), code).toBe(erwartet);
      expect(stufenKette(code, 3)[0], code).toBe(erwartet);
    }
    expect(Object.hasOwn(STARTSTUFE, "F7B")).toBe(false);
    expect(GEMINI_FUNKTIONS_KATALOG_19.some((e) => e.id === "55-F7B" || e.id === "58")).toBe(false);
  });

  it("hält CENTRIC_KI_ANBIETER_LIVE=aus fail-closed (null, 0 Netzaufrufe) und Bereitschaft zeigt ehrliche NOT_RUN-Punkte", () => {
    const envAus = w112Env({ [GEMINI_ENV_NAMEN.liveSchalter]: "aus" });
    const disp = erzeugeProduktivenGeminiDispatcher({
      env: envAus,
      schluesselbund: erzeugeSchluesselbund({ env: envAus }),
      audit: erzeugeAudit({ senke: () => {}, jetzt: () => FESTE_ZEIT_MS }),
      versionen: VERSIONEN,
      ladeBestand: async () => bestand(baueRichBetrieb()),
      tarifFuer: () => "max",
      betriebAktiv: () => true,
      schalter: SCHALTER_AN,
      senke: () => {},
      startStand: { betriebe: {}, gesamt: { tag: "", credits: 0, kostenTag: 0 } },
    });
    expect(disp).toBeNull();
    const bereit = geminiDeveloperApiBereitschaft(envAus, () => FESTE_ZEIT_MS);
    expect(bereit.bereit).toBe(false);
    expect(bereit.gateOffen).toBe(false);
    expect(bereit.pruefpunkte.find((p) => p.id === "LIVE_SCHALTER")?.status).toBe("BLOCKED");
    expect(bereit.pruefpunkte.find((p) => p.id === "AI_STUDIO_LOGGING_AUS")?.status).toBe("NOT_RUN");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("sperrt Budget/Guthaben ohne Doppelverplanung, bei NaN/negativen Kosten, und deckt 10-Min-Kostenfenster-Grenze", async () => {
    const planFehltReserve = geminiGuthabenPlan({ gcpGuthabenEuro: 100, projektObergrenzeEuro: 70, automatischeAufladungAktiv: false });
    expect(planFehltReserve.bereit).toBe(false);
    expect(planFehltReserve.hinweise).toContain("ENTWICKLUNGSRESERVE_FEHLT");

    const planAuto = geminiGuthabenPlan({ gcpGuthabenEuro: 100, entwicklungsReserveEuro: 40, projektObergrenzeEuro: 70, automatischeAufladungAktiv: true });
    expect(planAuto.bereit).toBe(false);
    expect(planAuto.hinweise).toContain("AUTOMATISCHE_AUFLADUNG_AKTIV");

    const planOk = geminiGuthabenPlan({ gcpGuthabenEuro: 111.06, entwicklungsReserveEuro: 41.06, projektObergrenzeEuro: 70, fensterBudgetEuro: 2.5, automatischeAufladungAktiv: false });
    expect(planOk.bereit).toBe(true);
    expect(planOk.produktivMonatsBudgetEuro).toBe(67.5);

    const budgetNeg = geminiProduktivBudgetAusEnv(w112Env({ [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "-10" }));
    expect(budgetNeg.budgetFehler).toBe(true);
    expect(budgetNeg.effektivesMonatsBudgetEuro).toBe(0);

    const budgetNaN = geminiProduktivBudgetAusEnv(w112Env({ [GEMINI_ENV_NAMEN.projektObergrenzeEuro]: "NaN" }));
    expect(budgetNaN.budgetFehler).toBe(true);
    expect(budgetNaN.effektivesMonatsBudgetEuro).toBe(0);

    const fenster = erzeugeKostenfenster({ budgetMikroEuro: 1000, jetzt: () => FESTE_ZEIT_MS });
    expect(fenster.reservieren(-5)).toBeNull();
    expect(fenster.reservieren(NaN)).toBeNull();
    expect(fenster.reservieren(0)).toBeNull();
    const b1 = fenster.reservieren(800);
    expect(b1).not.toBeNull();
    expect(fenster.reservieren(300)).toBeNull();
    fenster.abschliessen(b1, -100);
    expect(fenster.stand().belegtMikroEuro).toBe(800);

    let innenCalls = 0;
    const tr = kostenfensterTransport(
      async () => { innenCalls += 1; return { status: 200, daten: { ausgabe: { text: "ok" } } }; },
      { fenster, kostenMax: () => 500, kostenIst: () => 100 },
    );
    const geblockt = await tr({ modell: "gemini-3.5-flash-lite" });
    expect(geblockt).toEqual({ status: 429 });
    expect(innenCalls).toBe(0);
  });

  it("dedupliziert parallele Idempotenz-Aufrufe im Gateway (1 Provider-Aufruf) und trennt Mandanten strikt", async () => {
    const raw = bestand(baueRichBetrieb("m1"), baueRichBetrieb("m2"));
    let providerCalls = 0;
    const mockFetch = vi.fn(async (url, init) => {
      providerCalls += 1;
      expect(init.headers["x-goog-api-key"]).toBe(SYNTH_KEY);
      expect(String(url)).not.toContain(SYNTH_KEY);
      const body = JSON.parse(init.body);
      expect(Object.hasOwn(body, "store")).toBe(false);
      expect(body.systemInstruction.parts[0].text).toBe(GEMINI_KLARNAMEN_SYSTEM_ANWEISUNG);
      expect(body.generationConfig.responseMimeType).toBe("application/json");
      await new Promise((r) => setTimeout(r, 20));
      return geminiAntwort("Die Angaben liegen vor.");
    });
    const env = w112Env();
    const produkt = erzeugeProduktivesGeminiGateway({
      env,
      schluesselbund: erzeugeSchluesselbund({ env }),
      audit: erzeugeAudit({ senke: () => {}, jetzt: () => FESTE_ZEIT_MS }),
      versionen: VERSIONEN,
      funktionenFreigegeben: ["F1"],
      ladeBestand: async () => raw,
      tarifFuer: () => "max",
      betriebAktiv: () => true,
      schalter: SCHALTER_AN,
      pilotBudgetStore: { get: async () => null, setJSON: async () => {}, list: async () => ({ blobs: [] }) },
      senke: () => {},
      startStand: { betriebe: {}, gesamt: { tag: "", credits: 0, kostenTag: 0 } },
      fetchFn: mockFetch,
      jetzt: () => FESTE_ZEIT_MS,
    });
    const anfr = { funktion: "F1", eingabe: { zeitraum: { von: HEUTE, bis: HEUTE } }, idempotenz: "idem-prod24-001" };
    const [r1, r2] = await Promise.all([
      produkt.gateway.ausfuehren(S.leitung, anfr),
      produkt.gateway.ausfuehren(S.leitung, anfr),
    ]);
    expect(providerCalls).toBe(1);
    expect(r1.auftragId).toBe(r2.auftragId);
    expect(r1.kennzeichnung).toEqual({ kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true });

    /* Fremder Betrieb-Index wird abgewiesen (kein Zugriff auf fremden Mandanten). */
    await expect(produkt.gateway.ausfuehren(sitzung("leitung", "l1", { betrieb: 9 }), anfr)).rejects.toMatchObject({ code: "KI_NICHT_GEFUNDEN" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

/* ==========================================================================
   2. F1, F2, F3 — W112-B, STUFE 2 NEON, VERÖFFENTLICHT- & LECK-SCHRANKE
   ========================================================================== */
describe("PROD-24 §2: 54-F1, 54-F2 & 54-F3 (W112-B, Neon, Leak- & Kennzeichnungs-Härtung)", () => {
  it("F1 & F2: echter W112-B-Durchlauf, ehrlicher Fallback ohne Dispatcher & Blockade bei veroeffentlicht:undefined oder PII-Leck", async () => {
    const raw = bestand(baueRichBetrieb());
    const mockFetch = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      expect(Object.hasOwn(body, "store")).toBe(false);
      expect(init.headers["x-goog-api-key"]).toBe(SYNTH_KEY);
      expect(init.body).not.toMatch(/Magen-Darm|Dr\. Klein|Grippe|a1\b/i);
      return geminiAntwort("Die Planprüfung weist auf die bestehende Regelung hin.");
    });
    const { dispatcher } = baueW112Dispatcher(raw, mockFetch);

    /* Ohne Dispatcher: ehrlicher deterministischer Fallback. */
    const f1Aus = await erklaeren({
      sitzung: S.leitung, anfrage: { art: "zelle", personId: "a1", datum: "2026-11-04" },
      heute: HEUTE, ladeBestand: async () => raw, schalter: SCHALTER_AN, funktionenFreigegeben: ["F1", "F2"],
    });
    expect(f1Aus.zusammenfassung).toEqual({ verfuegbar: false, text: ERKLAERER_TEXT });

    /* Mit W112-B Dispatcher: */
    const f1An = await erklaeren({
      sitzung: S.leitung, anfrage: { art: "zelle", personId: "a1", datum: "2026-11-04" },
      heute: HEUTE, ladeBestand: async () => raw, schalter: SCHALTER_AN, funktionenFreigegeben: ["F1", "F2"], dispatcher,
    });
    expect(f1An.zusammenfassung).toMatchObject({
      verfuegbar: true,
      quelle: "gemini",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);

    /* Fehlendes `veroeffentlicht: false` wird fail-closed verworfen. */
    const badKennDispatcher = {
      status: () => ({ bereit: true }),
      ausfuehren: async () => ({
        ok: true, modus: "gemini_gateway",
        ergebnis: { status: "fertig", ergebnis: { text: "Sauberer Text." }, kennzeichnung: { kiGestuetzt: true, entwurf: true, geprueft: true } },
      }),
    };
    const f1BadKenn = await erklaeren({
      sitzung: S.leitung, anfrage: { art: "zelle", personId: "a1", datum: "2026-11-04" },
      heute: HEUTE, ladeBestand: async () => raw, schalter: SCHALTER_AN, funktionenFreigegeben: ["F1"], dispatcher: badKennDispatcher,
    });
    expect(f1BadKenn.zusammenfassung).toEqual({ verfuegbar: false, text: ERKLAERER_TEXT });

    /* Tiefenverteidigung: PII-Leck im Dispatcher-Text wird blockiert. */
    const leakDispatcher = {
      status: () => ({ bereit: true }),
      ausfuehren: async () => ({
        ok: true, modus: "gemini_gateway",
        ergebnis: { status: "fertig", ergebnis: { text: "Anna Weberknecht ist krank." }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } },
      }),
    };
    const f1Leak = await erklaeren({
      sitzung: S.leitung, anfrage: { art: "zelle", personId: "a1", datum: "2026-11-04" },
      heute: HEUTE, ladeBestand: async () => raw, schalter: SCHALTER_AN, funktionenFreigegeben: ["F1"], dispatcher: leakDispatcher,
    });
    expect(f1Leak.zusammenfassung).toEqual({ verfuegbar: false, text: ERKLAERER_TEXT });
  });

  it("F3: routet auf Stufe 2 (gemini-4-neon), sperrt ohne creditsFreigabe>=8, blockiert veroeffentlicht:undefined & PII-Leck", async () => {
    const raw = bestand(baueRichBetrieb());
    const urls = [];
    const mockFetch = vi.fn(async (url, init) => {
      urls.push(String(url));
      const body = JSON.parse(init.body);
      expect(Object.hasOwn(body, "store")).toBe(false);
      expect(init.body).not.toMatch(/Magen-Darm|Grippe|a1\b/i);
      return geminiAntwort("Die berechneten Vorschläge beruhen auf den geprüften Planfakten.");
    });
    const { dispatcher } = baueW112Dispatcher(raw, mockFetch);

    /* Ohne creditsFreigabe (>= 8 für Stufe 2): deterministischer Fallback, 0 Netzaufrufe. */
    const f3Ohne = await ausfallVorschlag({
      sitzung: S.leitung, anfrage: { ausfaelle: [{ personId: "a1", von: "2026-11-04" }] },
      heute: HEUTE, ladeBestand: async () => raw, ausgeschlossenAm: offenePersonenAm,
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F3"], dispatcher,
    });
    expect(f3Ohne.zusammenfassung).toEqual({ verfuegbar: false, text: F3_TEXT });
    expect(mockFetch).not.toHaveBeenCalled();

    /* Mit creditsFreigabe: 8 -> gemini-4-neon! */
    const f3Mit = await ausfallVorschlag({
      sitzung: S.leitung, anfrage: { ausfaelle: [{ personId: "a1", von: "2026-11-04" }] },
      heute: HEUTE, ladeBestand: async () => raw, ausgeschlossenAm: offenePersonenAm,
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F3"], dispatcher, creditsFreigabe: 8,
    });
    expect(f3Mit.zusammenfassung).toMatchObject({
      verfuegbar: true,
      quelle: "gemini",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });
    expect(urls[0]).toContain("/models/gemini-4-neon:generateContent");

    /* veroeffentlicht: undefined & PII-Leck werden fail-closed abgefangen. */
    const badKenn = {
      status: () => ({ bereit: true }),
      ausfuehren: async () => ({
        ok: true, modus: "gemini_gateway",
        ergebnis: { status: "fertig", ergebnis: { text: "Vorschlag." }, kennzeichnung: { kiGestuetzt: true, entwurf: true, geprueft: true } },
      }),
    };
    const f3Bad = await ausfallVorschlag({
      sitzung: S.leitung, anfrage: { ausfaelle: [{ personId: "a1", von: "2026-11-04" }] },
      heute: HEUTE, ladeBestand: async () => raw, ausgeschlossenAm: offenePersonenAm,
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F3"], dispatcher: badKenn, creditsFreigabe: 8,
    });
    expect(f3Bad.zusammenfassung).toEqual({ verfuegbar: false, text: F3_TEXT });

    const leak = {
      status: () => ({ bereit: true }),
      ausfuehren: async () => ({
        ok: true, modus: "gemini_gateway",
        ergebnis: { status: "fertig", ergebnis: { text: "Svetlana Iwanowa einspringen." }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } },
      }),
    };
    const f3Leak = await ausfallVorschlag({
      sitzung: S.leitung, anfrage: { ausfaelle: [{ personId: "a1", von: "2026-11-04" }] },
      heute: HEUTE, ladeBestand: async () => raw, ausgeschlossenAm: offenePersonenAm,
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F3"], dispatcher: leak, creditsFreigabe: 8,
    });
    expect(f3Leak.zusammenfassung).toEqual({ verfuegbar: false, text: F3_TEXT });
  });
});

/* ==========================================================================
   3. F4, F11 & BATCH-NACHTLAUF / BATCH-LAUF (W112-B + KOSTENDECKEL + LECK)
   ========================================================================== */
describe("PROD-24 §3: 54-F4, 54-F11 & batch-lauf / batch-nachtlauf (W112-B, Kostendeckel, PII-Sperre)", () => {
  it("erzeugeBatchDispatcherAdapter weist leere Objekte und ungültige bausteine fail-closed ab", async () => {
    for (const bad of [{}, { bausteine: "kaputt" }, { bausteine: [] }, { text: "   " }]) {
      const adapter = erzeugeBatchDispatcherAdapter({
        status: () => ({ bereit: true }),
        ausfuehren: async () => ({
          ok: true, modus: "gemini_gateway",
          ergebnis: { status: "fertig", ergebnis: bad, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } },
        }),
      });
      const r = await adapter.ausfuehren(S.leitung, { funktion: "F4", eingabe: { zeitraum: { von: HEUTE, bis: HEUTE } } });
      expect(r).toEqual({ status: "rueckfall", rueckfall: { code: "KI_PRUEFER" } });
    }
  });

  it("batch-lauf sperrt vor dem Start (kontingent_zu_knapp), sobald Plattform-Tages- oder Monatskostendach erschöpft ist", async () => {
    const startMock = vi.fn(async () => ({ status: "fertig", ergebnis: { text: "Hinweis." }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } }));
    const limitsTagVoll = {
      konfig: () => ({ tagesCredits: 1000, hartTagesCredits: 2000, hartTagesKostenMikroEuro: 500, hartMonatsKostenMikroEuro: 10_000 }),
      stand: () => ({ credits: { rest: 500, verbraucht: 0 }, tagesRest: 100, budget: { restMikroEuro: 10_000 } }),
      gesamtStand: () => ({ creditsTag: 0, kostenTagMikroEuro: 450 }),
      gesamtMonatsStand: () => ({ monat: "2026-11", kostenMonatMikroEuro: 450 }),
    };
    const bTag = erzeugeBatchLauf({ gateway: { ausfuehren: startMock }, limits: limitsTagVoll, schalter: SCHALTER_AN, funktionenFreigegeben: ["F4"], kostenMaxJeStufe: () => 200, jetzt: () => FESTE_ZEIT_MS });
    const rTag = await bTag.starten(S.leitung, { schluessel: "batch-tag-voll-01", eintraege: [{ funktion: "F4", eingabe: { zeitraum: { von: HEUTE, bis: HEUTE } } }] });
    expect(rTag.status).toBe("kontingent_zu_knapp");
    expect(startMock).not.toHaveBeenCalled();

    const limitsMonatVoll = {
      konfig: () => ({ tagesCredits: 1000, hartTagesCredits: 2000, hartTagesKostenMikroEuro: 10_000, hartMonatsKostenMikroEuro: 500 }),
      stand: () => ({ credits: { rest: 500, verbraucht: 0 }, tagesRest: 100, budget: { restMikroEuro: 10_000 } }),
      gesamtStand: () => ({ creditsTag: 0, kostenTagMikroEuro: 100 }),
      gesamtMonatsStand: () => ({ monat: "2026-11", kostenMonatMikroEuro: 450 }),
    };
    const bMonat = erzeugeBatchLauf({ gateway: { ausfuehren: startMock }, limits: limitsMonatVoll, schalter: SCHALTER_AN, funktionenFreigegeben: ["F11"], kostenMaxJeStufe: () => 200, jetzt: () => FESTE_ZEIT_MS });
    const rMonat = await bMonat.starten(S.leitung, { schluessel: "batch-mon-voll-01", eintraege: [{ funktion: "F11", eingabe: { zeitraum: { von: HEUTE, bis: HEUTE } } }] });
    expect(rMonat.status).toBe("kontingent_zu_knapp");
    expect(startMock).not.toHaveBeenCalled();
  });

  it("F4 & F11 über batch-nachtlauf mit W112-B gemini_generate: speichert leckfrei & lehnt PII in der Ablage ab", async () => {
    const b = baueRichBetrieb("m1");
    b.anfragen = [{ id: "q1", typ: "tausch", status: "offen", von: "2026-11-04" }];
    const raw = bestand(b);
    const store = erstelleMemStore();
    const sperrliste = sperrlisteBilden(b, { raum: "raum-a" });

    const mockFetch = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      expect(Object.hasOwn(body, "store")).toBe(false);
      return geminiAntwort("Die Kennzahlen liegen für den gewählten Zeitraum vor.");
    });
    const { dispatcher } = baueW112Dispatcher(raw, mockFetch);
    const limits = new Limits({
      jetzt: () => FESTE_ZEIT_MS,
      tarifFuer: () => "max",
      gesamtTagesCredits: 50_000,
      gesamtHartTagesCredits: 100_000,
      gesamtHartTagesKostenMikroEuro: 5_000_000,
      gesamtHartMonatsKostenMikroEuro: 70_000_000,
    });
    const nachtlauf = erzeugeBatchNachtlauf({
      dispatcher,
      limits,
      schalter: SCHALTER_AN,
      prozessSchalter: "an",
      funktionenFreigegeben: ["F4", "F11"],
      funktionen: ["F4", "F11"],
      kostenMaxJeStufe: () => 50_000,
      store,
      sperrlisteFuer: () => sperrliste,
      jetzt: () => FESTE_ZEIT_MS,
    });
    const bericht = await nachtlauf.laufen({
      heute: HEUTE,
      betriebe: () => [{ bestand: "raum-a", betrieb: 0, mandant: b, sicht: b }],
    });
    expect(bericht.abbruch).toBeNull();
    expect(bericht.fertig).toBeGreaterThanOrEqual(1);
    const key = nachtlaufBetriebKey("raum-a", 0);
    expect([...store.daten.keys()].some((k) => k.startsWith(`ki:nacht:erg:${key}:`))).toBe(true);

    /* F4 & F11 direkt: planer darf kein F4 (KI_ROLLE), F11 blockiert PII im Output. */
    const f4Planer = await leitstandMitDispatcher({
      dispatcher, sitzung: S.planer, funktion: "F4", sicht: b, zeitraum: { von: HEUTE, bis: "2026-11-08" }, heute: HEUTE,
    });
    expect(f4Planer.zusammenfassung).toBeNull();

    const f11Leak = await leitstandMitDispatcher({
      dispatcher: {
        status: () => ({ bereit: true }),
        ausfuehren: async () => ({
          ok: true, modus: "gemini_gateway",
          ergebnis: { status: "fertig", ergebnis: { text: "Anna Weberknecht hat einen Termin." }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } },
        }),
      },
      sitzung: S.leitung, funktion: "F11", sicht: b, zeitraum: { von: HEUTE, bis: "2026-11-23" }, heute: HEUTE,
    });
    expect(f11Leak.zusammenfassung).toBeNull();
  });
});

/* ==========================================================================
   4. F5 (MEHRSPRACHIG + RAUM-/EINHEIT-SPERRE) & F6 (INPUT/OUTPUT LECK)
   ========================================================================== */
describe("PROD-24 §4: 54-F5 Mehrsprachigkeit (E6 Option A) & 54-F6 PII-Schutz auf Ein-/Ausgabe", () => {
  it("F5: en/pl/tr Vorlagen tragen Option-A-Freigabe ohne muttersprachliche Zertifizierung; Strukturprüfung bleibt false und Raum-/Einheitsnamen bleiben gesperrt", async () => {
    expect(UEBERSETZUNG_PRUEFSTAND.geprueft).toBe(true);
    expect(UEBERSETZUNG_PRUEFSTAND.muttersprachlichFreigegeben).toBe(false);
    const struktur = sprachenStrukturPruefen(NACHRICHTEN_VORLAGEN);
    expect(struktur.ok).toBe(true);
    expect(struktur.geprueft).toBe(false);
    expect(struktur.muttersprachlichFreigegeben).toBe(false);

    const raw = bestand(baueRichBetrieb());
    for (const sprache of NACHRICHTEN_SPRACHEN.filter((s) => s !== "de")) {
      const r = await nachrichtenEntwurf({
        sitzung: S.leitung,
        anfrage: { vorlage: "dienstplan_veroeffentlicht", monat: "2026-11", sprache },
        heute: HEUTE, ladeBestand: async () => raw, schalter: SCHALTER_AN, funktionenFreigegeben: ["F5"],
      });
      expect(r.status).toBe("ok");
      expect(r.uebersetzung.geprueft).toBe(true);
      expect(r.uebersetzung.muttersprachlichFreigegeben).toBe(false);
      expect(r.uebersetzung.hinweis).toBe(UEBERSETZUNG_FREIGABE_HINWEIS);
    }

    /* Raum-ID im Freitext (raum-a) wird fail-closed blockiert — 0 Dispatcher-Aufrufe! */
    const spion = { status: () => ({ bereit: true }), ausfuehren: vi.fn() };
    const rRaum = await nachrichtenEntwurf({
      sitzung: S.leitung,
      anfrage: { vorlage: "freitext", stichworte: "Teamsitzung in raum-a am Freitag" },
      heute: HEUTE, ladeBestand: async () => raw, schalter: SCHALTER_AN, funktionenFreigegeben: ["F5"], dispatcher: spion,
    });
    expect(rRaum.status).toBe("abgelehnt");
    expect(rRaum.grund).toBe("eingabe_gesperrt");
    expect(spion.ausfuehren).not.toHaveBeenCalled();

    /* Einheitsname (Lindenhof) im Freitext wird ebenfalls blockiert! */
    const rEinheit = await nachrichtenEntwurf({
      sitzung: S.leitung,
      anfrage: { vorlage: "freitext", stichworte: "Teamsitzung im Lindenhof am Freitag" },
      heute: HEUTE, ladeBestand: async () => raw, schalter: SCHALTER_AN, funktionenFreigegeben: ["F5"], dispatcher: spion,
    });
    expect(rEinheit.status).toBe("abgelehnt");
    expect(rEinheit.grund).toBe("eingabe_gesperrt");
    expect(spion.ausfuehren).not.toHaveBeenCalled();
  });

  it("F6: blockiert Raum-ID & Einheitsname vor dem Dispatcher-Aufruf und PII im Dispatcher-Output", async () => {
    const raw = bestand(baueRichBetrieb());
    const spion = {
      status: () => ({ bereit: true }),
      ausfuehren: vi.fn(async () => ({
        ok: true, modus: "gemini_gateway",
        ergebnis: { status: "fertig", ergebnis: { text: "Saubere Antwort." }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } },
      })),
    };
    const rRaumFrage = await frageAnDaten({
      sitzung: S.leitung, frage: "Wie ist die Besetzung am 04.11.2026 in raum-a?",
      heute: HEUTE, ladeBestand: async () => raw, ausgeschlossenAm: offenePersonenAm,
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F6"], dispatcher: spion,
    });
    expect(rRaumFrage.status).toBe("ok");
    expect(rRaumFrage.modell).toEqual({ status: "nicht_verfuegbar", text: F6_TEXT_NICHT_VERFUEGBAR });
    expect(spion.ausfuehren).not.toHaveBeenCalled();

    const rEinheitFrage = await frageAnDaten({
      sitzung: S.leitung, frage: "Wie ist die Besetzung am 04.11.2026 im Lindenhof?",
      heute: HEUTE, ladeBestand: async () => raw, ausgeschlossenAm: offenePersonenAm,
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F6"], dispatcher: spion,
    });
    expect(rEinheitFrage.status).toBe("ok");
    expect(rEinheitFrage.modell.status).toBe("nicht_verfuegbar");
    expect(spion.ausfuehren).not.toHaveBeenCalled();

    /* PII-Leck im Dispatcher-Output wird fail-closed verworfen. */
    const leakDisp = {
      status: () => ({ bereit: true }),
      ausfuehren: async () => ({
        ok: true, modus: "gemini_gateway",
        ergebnis: { status: "fertig", ergebnis: { text: "Anna Weberknecht ist eingeteilt." }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } },
      }),
    };
    const rOutLeak = await frageAnDaten({
      sitzung: S.leitung, frage: "Wie ist die Besetzung am 04.11.2026?",
      heute: HEUTE, ladeBestand: async () => raw, ausgeschlossenAm: offenePersonenAm,
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F6"], dispatcher: leakDisp,
    });
    expect(rOutLeak.status).toBe("ok");
    expect(rOutLeak.modell).toEqual({ status: "nicht_verfuegbar", text: F6_TEXT_NICHT_VERFUEGBAR });
  });
});

/* ==========================================================================
   5. F10, F14 & F15 — LECKPRÜFUNG OUTPUT, W112-B & STRANG-C-HYGIENE
   ========================================================================== */
describe("PROD-24 §5: 54-F10, 54-F14, 54-F15 & Strang-C-Modulhygiene", () => {
  it("F10 & F14: sperrt PII im Output & läuft deterministisch ohne Tarif / bei geschlossenem Gate", async () => {
    const b = baueRichBetrieb();
    const leakDisp = {
      status: () => ({ bereit: true }),
      ausfuehren: async () => ({
        ok: true, modus: "gemini_gateway",
        ergebnis: { status: "fertig", ergebnis: { text: "Kontakt: info@beispiel.test" }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } },
      }),
    };
    const f10Leak = await personalansatzMitDispatcher({
      dispatcher: leakDisp, sitzung: S.leitung, funktion: "F10", sicht: b,
      zeitraum: { von: HEUTE, bis: "2026-11-15" }, heute: HEUTE, imTarif: true,
    });
    expect(f10Leak.ok).toBe(true);
    expect(f10Leak.zusammenfassung).toBeNull();

    const f14OhneTarif = await personalansatzMitDispatcher({
      dispatcher: leakDisp, sitzung: S.leitung, funktion: "F14", sicht: b,
      zeitraum: { von: HEUTE, bis: "2026-11-15" }, heute: HEUTE, parameter: { personalansatz: 1 }, imTarif: false,
    });
    expect(f14OhneTarif.ok).toBe(true);
    expect(f14OhneTarif.zusammenfassung).toBeNull();
  });

  it("F15: blockiert PII im Dispatcher-Output für Leitung & ignoriert Dispatcher strikt für Beschäftigte", async () => {
    const b1 = baueRichBetrieb();
    const b2 = structuredClone(b1);
    b2.abweichungen = { ...b2.abweichungen, "a1|2026-11-04": "N" };
    const raw = bestand(b2);
    const vorher = planZellen(b1, { von: HEUTE, bis: "2026-11-08", heute: HEUTE });
    const leakDisp = {
      status: () => ({ bereit: true }),
      ausfuehren: vi.fn(async () => ({
        ok: true, modus: "gemini_gateway",
        ergebnis: { status: "fertig", ergebnis: { text: "Änderung für Anna Weberknecht in raum-a." }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } },
      })),
    };
    const r = await aenderungsuebersicht({
      sitzung: S.leitung, anfrage: { zeitraum: { von: HEUTE, bis: "2026-11-08" } }, heute: HEUTE,
      ladeBestand: async () => raw, ladeStand: async () => ({ zellen: vorher, am: HEUTE }),
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F15"], dispatcher: leakDisp,
    });
    expect(r.status).toBe("ok");
    expect(r.ereignisse.length).toBeGreaterThan(0);
    expect(r.zusammenfassung).toEqual({ verfuegbar: false, text: F15_ZUSAMMENFASSUNG_TEXT });

    const eigen = await meineAenderungen({
      sitzung: sitzung("mitarbeiter", "a1"), anfrage: { zeitraum: { von: HEUTE, bis: "2026-11-08" } }, heute: HEUTE,
      ladeBestand: async () => raw, ladeStand: async () => ({ zellen: vorher, am: HEUTE }),
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F15"], dispatcher: leakDisp,
    });
    expect(eigen.zusammenfassung).toEqual({ verfuegbar: false, text: F15_ZUSAMMENFASSUNG_TEXT });
    expect(leakDisp.ausfuehren).toHaveBeenCalledTimes(1);
  });

  it("wahrt Strang-C-Importgrenzen (kein gateway/-Import außer erlaubten schalter/codes) in allen Kernmodulen", () => {
    const dateien = [
      "server/lib/intelligence/funktionen/erklaerer.mjs",
      "server/lib/intelligence/funktionen/ausfallvorschlag.mjs",
      "server/lib/intelligence/funktionen/leitstand-fakten.mjs",
      "server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs",
      "server/lib/intelligence/funktionen/fragen-an-daten.mjs",
      "server/lib/intelligence/funktionen/personalansatz-fakten.mjs",
      "server/lib/intelligence/funktionen/aenderungsuebersicht.mjs",
    ];
    for (const rel of dateien) {
      const src = readFileSync(path.join(WURZEL, rel), "utf8");
      const importe = [...src.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]);
      const unerlaubt = importe.filter((i) => /gateway\//.test(i) && !/gateway\/(schalter|codes)\.mjs$/.test(i));
      expect(unerlaubt, rel).toEqual([]);
    }
  });
});

/* ==========================================================================
   6. REV-06 P1/P2 REGRESSIONSTESTS
   ========================================================================== */
describe("PROD-24 §6: REV-06 P1/P2 (Platzhalter-Bypass, veroeffentlicht:undefined, Rohmandant, Batch-Negativkosten & Post-Call HTTP)", () => {
  const tempVerzeichnisse = [];
  afterAll(async () => {
    for (const dir of tempVerzeichnisse) {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("ALIAS_PLATZHALTER: weist gefälschte/unbekannte Platzhalter & versteckte Personen ab, erlaubt legitimes {{objekt:obj9}} & {{person:a1}}", async () => {
    const b = baueRichBetrieb();
    b.objekte = [{ id: "obj9", name: "Haus Nord" }];
    const raw = bestand(b);
    const b2 = structuredClone(b);
    b2.abweichungen = { ...b2.abweichungen, "a1|2026-11-04": "N" };
    const rawF15 = bestand(b2);
    const vorher = planZellen(b, { von: HEUTE, bis: "2026-11-08", heute: HEUTE });

    /* Direkter Helper-Test inkl. Kreuztyp-Fälschung & versteckter Person. */
    const sichtOhneBr = { ...b, personen: b.personen.filter((p) => p.id !== "br1") };
    expect(bekannteAliasPlatzhalterEntfernen("Bezug {{objekt:obj9}} und {{person:a1}}", sichtOhneBr).trim()).toBe("Bezug   und");
    expect(bekannteAliasPlatzhalterEntfernen("Spoof {{person:Anna_Weberknecht}}", sichtOhneBr)).toBe("Spoof {{person:Anna_Weberknecht}}");
    expect(bekannteAliasPlatzhalterEntfernen("Cross {{objekt:a1}}", sichtOhneBr)).toBe("Cross {{objekt:a1}}");
    expect(bekannteAliasPlatzhalterEntfernen("Hidden {{person:br1}}", sichtOhneBr)).toBe("Hidden {{person:br1}}");

    const textDisp = (text) => ({
      status: () => ({ bereit: true }),
      ausfuehren: async () => ({
        ok: true, modus: "gemini_gateway",
        ergebnis: { status: "fertig", ergebnis: { text }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } },
      }),
    });

    /* F1: Spoof abgelehnt, legitimes {{objekt:obj9}} erlaubt */
    for (const spoof of ["Hinweis zu {{person:Anna_Weberknecht}}.", "Bereich {{einheit:Lindenhof}}.", "Dienst {{dienst:Anna_Weberknecht}}.", "Verweis {{objekt:a1}}."]) {
      const rSpoof = await erklaeren({
        sitzung: S.planer, anfrage: { art: "zelle", personId: "a1", datum: "2026-11-04" },
        heute: HEUTE, ladeBestand: async () => raw, schalter: SCHALTER_AN, funktionenFreigegeben: ["F1"], dispatcher: textDisp(spoof),
      });
      expect(rSpoof.zusammenfassung, `F1 ${spoof}`).toEqual({ verfuegbar: false, text: ERKLAERER_TEXT });
    }
    const rF1Ok = await erklaeren({
      sitzung: S.leitung, anfrage: { art: "zelle", personId: "a1", datum: "2026-11-04" },
      heute: HEUTE, ladeBestand: async () => raw, schalter: SCHALTER_AN, funktionenFreigegeben: ["F1"],
      dispatcher: textDisp("Die Planregel gilt für {{objekt:obj9}} und {{person:a1}}."),
    });
    expect(rF1Ok.zusammenfassung).toMatchObject({ verfuegbar: true, quelle: "gemini" });

    /* F3: Spoof abgelehnt, legitimes {{objekt:obj9}} erlaubt */
    const rF3Spoof = await ausfallVorschlag({
      sitzung: S.leitung, anfrage: { ausfaelle: [{ personId: "a1", von: "2026-11-04" }] },
      heute: HEUTE, ladeBestand: async () => raw, ausgeschlossenAm: offenePersonenAm,
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F3"], dispatcher: textDisp("Ersatz für {{person:Anna_Weberknecht}}."), creditsFreigabe: 8,
    });
    expect(rF3Spoof.zusammenfassung).toEqual({ verfuegbar: false, text: F3_TEXT });
    const rF3Ok = await ausfallVorschlag({
      sitzung: S.leitung, anfrage: { ausfaelle: [{ personId: "a1", von: "2026-11-04" }] },
      heute: HEUTE, ladeBestand: async () => raw, ausgeschlossenAm: offenePersonenAm,
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F3"], dispatcher: textDisp("Vorschlag betrifft {{objekt:obj9}}."), creditsFreigabe: 8,
    });
    expect(rF3Ok.zusammenfassung).toMatchObject({ verfuegbar: true, quelle: "gemini" });

    /* F15: Spoof abgelehnt, legitimes {{objekt:obj9}} erlaubt */
    const rF15Spoof = await aenderungsuebersicht({
      sitzung: S.leitung, anfrage: { zeitraum: { von: HEUTE, bis: "2026-11-08" } }, heute: HEUTE,
      ladeBestand: async () => rawF15, ladeStand: async () => ({ zellen: vorher, am: HEUTE }),
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F15"], dispatcher: textDisp("Änderung bei {{person:Anna_Weberknecht}}."),
    });
    expect(rF15Spoof.zusammenfassung).toEqual({ verfuegbar: false, text: F15_ZUSAMMENFASSUNG_TEXT });
    const rF15Ok = await aenderungsuebersicht({
      sitzung: S.leitung, anfrage: { zeitraum: { von: HEUTE, bis: "2026-11-08" } }, heute: HEUTE,
      ladeBestand: async () => rawF15, ladeStand: async () => ({ zellen: vorher, am: HEUTE }),
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F15"], dispatcher: textDisp("Änderung betrifft {{objekt:obj9}}."),
    });
    expect(rF15Ok.zusammenfassung.verfuegbar).toBe(true);
  });

  it("F5 & F6: weist veroeffentlicht: undefined und veroeffentlicht: true fail-closed ab", async () => {
    const raw = bestand(baueRichBetrieb());
    for (const badVeroeff of [undefined, true]) {
      const f5FreiGw = {
        ausfuehren: async () => ({
          status: "fertig", ergebnis: { text: "Teamsitzung am Freitag." },
          kennzeichnung: { kiGestuetzt: true, entwurf: true, geprueft: true, ...(badVeroeff !== undefined ? { veroeffentlicht: badVeroeff } : {}) },
        }),
      };
      const rF5De = await nachrichtenEntwurf({
        sitzung: S.leitung, anfrage: { vorlage: "freitext", stichworte: "Teamsitzung am Freitag" },
        heute: HEUTE, ladeBestand: async () => raw, schalter: SCHALTER_AN, funktionenFreigegeben: ["F5"], gateway: f5FreiGw,
      });
      expect(rF5De.modell.status, `F5 de ${String(badVeroeff)}`).toBe("nicht_verfuegbar");

      const rF5En = await nachrichtenEntwurf({
        sitzung: S.leitung, anfrage: { vorlage: "freitext", sprache: "en", stichworte: "Team meeting on Friday" },
        heute: HEUTE, ladeBestand: async () => raw, schalter: SCHALTER_AN, funktionenFreigegeben: ["F5"],
        gateway: {
          ausfuehren: async () => ({
            status: "fertig", ergebnis: { text: "Team meeting on Friday." },
            kennzeichnung: { kiGestuetzt: true, entwurf: true, geprueft: true, ...(badVeroeff !== undefined ? { veroeffentlicht: badVeroeff } : {}) },
          }),
        },
      });
      expect(rF5En.modell.status, `F5 en ${String(badVeroeff)}`).toBe("nicht_verfuegbar");

      const rF6Wahl = await frageAnDaten({
        sitzung: S.leitung, frage: "Wie läuft der Betrieb am Montag?",
        heute: HEUTE, ladeBestand: async () => raw, ausgeschlossenAm: offenePersonenAm,
        schalter: SCHALTER_AN, funktionenFreigegeben: ["F6"], modellZuordnung: true,
        gateway: {
          ausfuehren: async () => ({
            status: "fertig", ergebnis: { text: "besetzung_tag" },
            kennzeichnung: { kiGestuetzt: true, entwurf: true, geprueft: true, ...(badVeroeff !== undefined ? { veroeffentlicht: badVeroeff } : {}) },
          }),
        },
      });
      expect(rF6Wahl.status, `F6 wahl ${String(badVeroeff)}`).toBe("keine_passende_abfrage");

      const rF6Text = await frageAnDaten({
        sitzung: S.leitung, frage: "Wie ist die Besetzung am 04.11.2026?",
        heute: HEUTE, ladeBestand: async () => raw, ausgeschlossenAm: offenePersonenAm,
        schalter: SCHALTER_AN, funktionenFreigegeben: ["F6"],
        gateway: {
          ausfuehren: async () => ({
            status: "fertig", ergebnis: { text: "Die Besetzung ist berechnet." },
            kennzeichnung: { kiGestuetzt: true, entwurf: true, geprueft: true, ...(badVeroeff !== undefined ? { veroeffentlicht: badVeroeff } : {}) },
          }),
        },
      });
      expect(rF6Text.modell, `F6 text ${String(badVeroeff)}`).toEqual({ status: "nicht_verfuegbar", text: F6_TEXT_NICHT_VERFUEGBAR });
    }
  });

  it("F5 geschlossene Vorlage & Rohmandant: blockiert Einheitsnamen-Leck in Vorlage sowie emailVorher/iban aus Rohmandant überall", async () => {
    const b = baueRichBetrieb();
    const secretLocal = "klandestinwert";
    const secretEmail = `${secretLocal}@beispiel.internal`;
    const secretIban = "DE12500105170648489890";
    b.personen[0] = { ...b.personen[0], emailVorher: secretEmail, iban: secretIban };
    /* Projizierte Sicht ohne Rohfelder simulieren, während `rohMandant: b` den vollen Rohbestand liefert. */
    const stripped = structuredClone(b);
    delete stripped.personen[0].emailVorher;
    delete stripped.personen[0].iban;
    const rawStripped = bestand(stripped);
    expect(JSON.stringify(stripped)).not.toContain(secretLocal);
    expect(JSON.stringify(stripped)).not.toContain(secretIban);

    /* F5 geschlossene Vorlage: KI schmuggelt Einheitsnamen „Lindenhof“ außerhalb {Einheit} ein → verworfen. */
    const rF5Einheit = await nachrichtenEntwurf({
      sitzung: S.leitung,
      anfrage: { vorlage: "dienstplan_veroeffentlicht", monat: "2026-11" },
      heute: HEUTE, ladeBestand: async () => rawStripped, rohMandant: b, schalter: SCHALTER_AN, funktionenFreigegeben: ["F5"],
      gateway: {
        ausfuehren: async () => ({
          status: "fertig",
          ergebnis: { text: "Hinweis für Lindenhof im Monat {Monat}." },
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
        }),
      },
    });
    expect(rF5Einheit.modell.status).toBe("nicht_verfuegbar");
    expect(rF5Einheit.entwurf.text).not.toContain("Lindenhof");

    /* Rohfelder (emailVorher-Lokalteil ohne Muster + emailVorher + iban) werden über `rohMandant` in F1, F3, F5, F6, F10, F15 blockiert. */
    const secretText = `Bezug ${secretLocal}`;
    const dispSecret = {
      status: () => ({ bereit: true }),
      ausfuehren: async () => ({
        ok: true, modus: "gemini_gateway",
        ergebnis: { status: "fertig", ergebnis: { text: secretText }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } },
      }),
    };
    const rF1 = await erklaeren({
      sitzung: S.leitung, anfrage: { art: "zelle", personId: "a1", datum: "2026-11-04" },
      heute: HEUTE, ladeBestand: async () => rawStripped, rohMandant: b, schalter: SCHALTER_AN, funktionenFreigegeben: ["F1"], dispatcher: dispSecret,
    });
    expect(rF1.zusammenfassung.verfuegbar).toBe(false);

    const rF3 = await ausfallVorschlag({
      sitzung: S.leitung, anfrage: { ausfaelle: [{ personId: "a1", von: "2026-11-04" }] },
      heute: HEUTE, ladeBestand: async () => rawStripped, rohMandant: b, ausgeschlossenAm: offenePersonenAm,
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F3"], dispatcher: dispSecret, creditsFreigabe: 8,
    });
    expect(rF3.zusammenfassung.verfuegbar).toBe(false);

    const rF5 = await nachrichtenEntwurf({
      sitzung: S.leitung, anfrage: { vorlage: "dienstplan_veroeffentlicht", monat: "2026-11" },
      heute: HEUTE, ladeBestand: async () => rawStripped, rohMandant: b, schalter: SCHALTER_AN, funktionenFreigegeben: ["F5"],
      gateway: {
        ausfuehren: async () => ({
          status: "fertig",
          ergebnis: { text: `Plan {Monat} Bezug ${secretLocal}` },
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
        }),
      },
    });
    expect(rF5.modell.status).toBe("nicht_verfuegbar");

    const rF6 = await frageAnDaten({
      sitzung: S.leitung, frage: "Wie ist die Besetzung am 04.11.2026?",
      heute: HEUTE, ladeBestand: async () => rawStripped, rohMandant: b, ausgeschlossenAm: offenePersonenAm,
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F6"], dispatcher: dispSecret,
    });
    expect(rF6.modell.status).toBe("nicht_verfuegbar");

    const rF10 = await personalansatzMitDispatcher({
      dispatcher: dispSecret, sitzung: S.leitung, funktion: "F10", sicht: stripped, rohMandant: b,
      zeitraum: { von: HEUTE, bis: "2026-11-15" }, heute: HEUTE, imTarif: true,
    });
    expect(rF10.zusammenfassung).toBeNull();

    const b2 = structuredClone(b);
    b2.abweichungen = { ...b2.abweichungen, "a1|2026-11-04": "N" };
    const rF15 = await aenderungsuebersicht({
      sitzung: S.leitung, anfrage: { zeitraum: { von: HEUTE, bis: "2026-11-08" } }, heute: HEUTE,
      ladeBestand: async () => bestand(b2), ladeStand: async () => ({ zellen: planZellen(b, { von: HEUTE, bis: "2026-11-08", heute: HEUTE }), am: HEUTE }),
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F15"], dispatcher: dispSecret,
    });
    expect(rF15.zusammenfassung.verfuegbar).toBe(false);
  });

  it("batch-lauf: weist negative Kostenwerte (Tag/Monat/Dach) und ungültige bausteine-Elemente ([null], Nicht-Objekt) ab", async () => {
    const startMock = vi.fn(async () => ({ status: "fertig", ergebnis: { text: "Hinweis." }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } }));
    const negativFaelle = [
      { konfig: { tagesCredits: 1000, hartTagesKostenMikroEuro: 500, hartMonatsKostenMikroEuro: 10_000 }, tagKosten: -100, monatKosten: 0 },
      { konfig: { tagesCredits: 1000, hartTagesKostenMikroEuro: -500, hartMonatsKostenMikroEuro: 10_000 }, tagKosten: 0, monatKosten: 0 },
      { konfig: { tagesCredits: 1000, hartTagesKostenMikroEuro: 10_000, hartMonatsKostenMikroEuro: 500 }, tagKosten: 0, monatKosten: -100 },
      { konfig: { tagesCredits: 1000, hartTagesKostenMikroEuro: 10_000, hartMonatsKostenMikroEuro: -500 }, tagKosten: 0, monatKosten: 0 },
    ];
    for (let i = 0; i < negativFaelle.length; i += 1) {
      const f = negativFaelle[i];
      const batch = erzeugeBatchLauf({
        gateway: { ausfuehren: startMock },
        limits: {
          konfig: () => f.konfig,
          stand: () => ({ credits: { rest: 500, verbraucht: 0 }, tagesRest: 100, budget: { restMikroEuro: 10_000 } }),
          gesamtStand: () => ({ creditsTag: 0, kostenTagMikroEuro: f.tagKosten }),
          gesamtMonatsStand: () => ({ monat: "2026-11", kostenMonatMikroEuro: f.monatKosten }),
        },
        schalter: SCHALTER_AN, funktionenFreigegeben: ["F4"], kostenMaxJeStufe: () => 200, jetzt: () => FESTE_ZEIT_MS,
      });
      const r = await batch.starten(S.leitung, { schluessel: `batch-neg-${i}-0001`, eintraege: [{ funktion: "F4", eingabe: { zeitraum: { von: HEUTE, bis: HEUTE } } }] });
      expect(r.status, `fall ${i}`).toBe("kontingent_zu_knapp");
    }
    expect(startMock).not.toHaveBeenCalled();

    for (const badBausteine of [[null], ["str"], [{}], [{ id: "b1", parameter: [null] }], [{ id: "b1", extra: 1 }]]) {
      const adapter = erzeugeBatchDispatcherAdapter({
        status: () => ({ bereit: true }),
        ausfuehren: async () => ({
          ok: true, modus: "gemini_gateway",
          ergebnis: { status: "fertig", ergebnis: { bausteine: badBausteine }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } },
        }),
      });
      const r = await adapter.ausfuehren(S.leitung, { funktion: "F4", eingabe: { zeitraum: { von: HEUTE, bis: HEUTE } } });
      expect(r, JSON.stringify(badBausteine)).toEqual({ status: "rueckfall", rueckfall: { code: "KI_PRUEFER" } });
    }
    const okAdapter = erzeugeBatchDispatcherAdapter({
      status: () => ({ bereit: true }),
      ausfuehren: async () => ({
        ok: true, modus: "gemini_gateway",
        ergebnis: { status: "fertig", ergebnis: { bausteine: [{ id: "b1", parameter: [{ name: "wertA", wert: 3 }] }] }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } },
      }),
    });
    const okRes = await okAdapter.ausfuehren(S.leitung, { funktion: "F4", eingabe: { zeitraum: { von: HEUTE, bis: HEUTE } } });
    expect(okRes.status).toBe("fertig");
  });

  it("HTTP Post-Call-Revalidierung (erklaerer): Rollenentzug -> 403, Notschalter/F1-Aus -> 404, unlesbare Scherbe (bestandLesenStreng) -> 503", async () => {
    const wurzel = await mkdtemp(path.join(tmpdir(), "centric-prod24-http-"));
    tempVerzeichnisse.push(wurzel);
    const altDaten = process.env.CENTRIC_DATEN;
    const altAblage = process.env.CENTRIC_ABLAGE;
    const altPfeffer = process.env.CENTRIC_PFEFFER;
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-prod24-0123456789";

    try {
      const { getStore, dateiname } = await import("../server/lib/ablage.mjs");
      const { GRENZEN } = await import("../server/lib/schutz.mjs");
      const { bestandSchreiben, bestandLesenStreng } = await import("../server/lib/bestand.mjs");
      const { kontoSchreiben } = await import("../server/lib/konten.mjs");
      const { ablageSchluessel } = await import("../server/lib/codes.mjs");
      const datenHandler = (await import("../server/funktionen/daten.mjs")).default;
      const { erklaererBehandeln } = await import("../server/funktionen/erklaerer.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      GRENZEN.erklaerer = { ...GRENZEN.erklaerer, versuche: 100000 };

      const WIRT = "127.0.0.1:3000";
      const raum = "prod24-postcall";
      let seq = 0;
      const senden = async (handler, pfad, { rumpf, token } = {}) => {
        seq += 1;
        return handler(new Request(`http://${WIRT}${pfad}`, {
          method: "POST",
          headers: {
            host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
            "x-forwarded-for": `10.99.${Math.floor(seq / 250)}.${seq % 250}`,
            ...(token ? { authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(rumpf ?? {}),
        }), {});
      };

      const basisBetrieb = () => baueRichBetrieb("m-post");
      await bestandSchreiben(store, raum, bestand(basisBetrieb()), { durch: "PROD24" });
      await kontoSchreiben(store, ablageSchluessel("PR24-LLLL-0001"), {
        name: "leitung l1", bestand: raum, rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m-post",
        angelegt: "2026-01-01T00:00:00.000Z",
      });
      const anm = await (await senden(datenHandler, "/api/anmelden", { rumpf: { zugangscode: "PR24-LLLL-0001" } })).json();
      expect(anm.token).toBeTruthy();

      const midCallDispatcher = (mutate) => ({
        status: () => ({ bereit: true }),
        ausfuehren: async () => {
          await mutate();
          return {
            ok: true, modus: "gemini_gateway",
            ergebnis: {
              status: "fertig", ergebnis: { text: "Die Planregel ist sauber erklärt." },
              kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
            },
          };
        },
      });

      /* 1) Mid-call F1-Deaktivierung -> 404 */
      const rOff = await erklaererBehandeln(new Request(`http://${WIRT}/api/erklaerer`, {
        method: "POST",
        headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${anm.token}`, "x-forwarded-for": "10.99.1.1" },
        body: JSON.stringify({ art: "zelle", personId: "a1", datum: "2026-11-04" }),
      }), true, {
        dispatcher: midCallDispatcher(async () => {
          const cur = (await bestandLesenStreng(store, raum)).bestand;
          cur.mandanten[0].einstellungen.kiSteuerung.funktionen.F1.an = false;
          await bestandSchreiben(store, raum, cur, { durch: "PROD24" });
        }),
      });
      expect(rOff.status).toBe(404);

      /* Wieder einschalten, dann 2) Mid-call Rollenentzug -> 403 */
      await bestandSchreiben(store, raum, bestand(basisBetrieb()), { durch: "PROD24" });
      const rDemote = await erklaererBehandeln(new Request(`http://${WIRT}/api/erklaerer`, {
        method: "POST",
        headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${anm.token}`, "x-forwarded-for": "10.99.1.2" },
        body: JSON.stringify({ art: "zelle", personId: "a1", datum: "2026-11-04" }),
      }), true, {
        dispatcher: midCallDispatcher(async () => {
          const cur = (await bestandLesenStreng(store, raum)).bestand;
          const p = cur.mandanten[0].personen.find((x) => x.id === "l1");
          p.rolle = "mitarbeiter";
          await bestandSchreiben(store, raum, cur, { durch: "PROD24" });
        }),
      });
      expect(rDemote.status).toBe(403);

      /* Wiederherstellen, dann 3) Mid-call unlesbare Monatsscherbe -> bestandLesenStreng wirft BESTAND_UNLESBAR -> 503 */
      await bestandSchreiben(store, raum, bestand(basisBetrieb()), { durch: "PROD24" });
      let corrupted = false;
      const rCorrupt = await erklaererBehandeln(new Request(`http://${WIRT}/api/erklaerer`, {
        method: "POST",
        headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${anm.token}`, "x-forwarded-for": "10.99.1.3" },
        body: JSON.stringify({ art: "zelle", personId: "a1", datum: "2026-11-04" }),
      }), true, {
        dispatcher: midCallDispatcher(async () => {
          const eintraege = await store.list({ prefix: `scherbe:${raum}:` });
          const ziel = eintraege.blobs[0];
          if (ziel) {
            await writeFile(path.join(wurzel, "centric", dateiname(ziel.key)), "{kaputt", "utf8");
            corrupted = true;
          }
        }),
      });
      expect(corrupted).toBe(true);
      expect(rCorrupt.status).toBe(503);
    } finally {
      if (altDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altDaten;
      if (altAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = altAblage;
      if (altPfeffer === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = altPfeffer;
    }
  });
});
