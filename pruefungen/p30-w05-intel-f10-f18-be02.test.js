/* ==========================================================================
   P30-W05 — 54-F10..F18 Gemini BE-02 Adapter & Determinism Parity
   Prüft:
   - Determinismus <-> Gemini-Adapter-Parität (Katalog, STARTSTUFE, Kernfelder)
   - Schema-Validierung der LLM-Antworten (thought-Filter, finishReason, Extra-Felder,
     Batch-Adapter, Nachtlauf-Speicher, F15-Brücke, 4000-Zeichen-Grenze)
   - PII-Redaktion (F7A f7aPaketPruefen, Faktenpaket/Leckprüfung, Gegenrechnung,
     kein Schlüssel-/Projekt-Leak)
   - STARTSTUFE-Gating (nur aufwärts, F7B ausgeschlossen, hoechsteStufe-Sperre)
   - Fail-Closed bei Budget-Erschöpfung/defekter Buchung, BR-Pause, Leitungspause
     und Notschalter (inkl. Race während req.json()).
   Rein synthetische Daten, 0 echte Netzaufrufe, feste Zeitwerte.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import {
  geminiKatalogParitaetPruefen,
  erzeugeGeminiFunktionsDispatcher,
} from "../server/lib/intelligence/transport/gemini-dispatcher.mjs";
import { GEMINI_FUNKTIONS_KATALOG_19, GEMINI_ENV_NAMEN } from "../server/lib/intelligence/transport/gemini-status.mjs";
import { erzeugeHttpTransport } from "../server/lib/intelligence/transport/http-transport.mjs";
import { erzeugeLiveAnbieter, LIVE_SCHLUESSEL_NAME } from "../server/lib/intelligence/gateway/anbieter-live.mjs";
import { erzeugeSchluesselbund, SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { STARTSTUFE, startstufe, stufenKette } from "../server/lib/intelligence/gateway/router.mjs";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { funktionEintrag, FUNKTIONEN } from "../server/lib/intelligence/positivliste.mjs";
import { faktenpaketBilden } from "../server/lib/intelligence/faktenpaket.mjs";
import { aenderungsuebersicht } from "../server/lib/intelligence/funktionen/aenderungsuebersicht.mjs";
import { dispatcherBruecke } from "../server/lib/intelligence/funktionen/aenderungs-kontext.mjs";
import { begutachten, S1_SPEZIFIKATIONEN_F13_F18 } from "../server/lib/intelligence/funktionen/gutachten.mjs";
import { altplanVorschau } from "../server/lib/intelligence/funktionen/altplan.mjs";
import { altplanTabelleMaskieren, f7aPaketPruefen } from "../server/lib/intelligence/funktionen/altplan-maskierung.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";
import { erzeugeBatchDispatcherAdapter } from "../server/lib/intelligence/funktionen/batch-lauf.mjs";
import { erzeugeNachtlaufSpeicher, nachtlaufBetriebKey } from "../server/lib/intelligence/funktionen/batch-nachtlauf.mjs";
import { rechenkernGegenrechnungErzeugen } from "../server/lib/intelligence/funktionen/rechenkern-gegenrechnung.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { registryTest, VERSIONEN, KOSTEN_TEST, testLimits } from "./intelligence-gateway-fixture.mjs";

vi.setConfig({ testTimeout: 30000 });

const WIRT = "127.0.0.1:3000";
const FIX_MS = Date.parse("2026-12-25T10:00:00.000Z");
const AM = "2026-12-01T08:00:00.000Z";
const HEUTE = "2026-11-16";
const ZR = { von: "2099-03-01", bis: "2099-03-31" };
const YM = "2099-03";
const AN = { prozess: () => "an", laufzeit: () => "an" };
const TEST_KEY = "synth-p30w05-mock-key-0123456789abcdef";
const TEST_PROJEKT = "synth-p30w05-vertex-eu-01";
const BUND_ENV = {
  [SCHLUESSEL_NAMEN.alias]: randomBytes(32).toString("hex"),
  [SCHLUESSEL_NAMEN.mac]: randomBytes(32).toString("hex"),
};
const md = (n) => ({ mo_do: n, fr: n, sa: n, so: n });

const offenesEnv = (extra = {}) => ({
  [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
  [LIVE_SCHLUESSEL_NAME]: TEST_KEY,
  [GEMINI_ENV_NAMEN.endpunkt]: "vertex_gemini",
  [GEMINI_ENV_NAMEN.projekt]: TEST_PROJEKT,
  [GEMINI_ENV_NAMEN.region]: "europe-west3",
  [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-20",
  [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "200",
  [GEMINI_ENV_NAMEN.eurJeUsd]: "1.0",
  ...extra,
});

const kiAn = (fnIds, extra = {}) => ({
  betrieb: { an: true, am: AM },
  betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
  funktionen: Object.fromEntries(fnIds.map((f) => [f, { an: true, am: AM }])),
  ...extra,
});

const person = (id, rolle = "mitarbeiter", extra = {}) => ({
  id,
  vorname: `Vor${id}`,
  nachname: `Nach${id}`,
  rolle,
  bereich: "e1",
  wochenstunden: 35,
  imSchichtdienst: rolle === "mitarbeiter",
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  ...extra,
});

const betrieb = (id, einstellungen = {}, extra = {}) => ({
  id,
  name: `Betrieb ${id}`,
  bundesland: "HB",
  einheiten: [{ id: "e1", name: "Station Eins", bedarf: { F: md(2) } }],
  dienstarten: [
    { id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", pause: 0, mindest: md(2) },
  ],
  qualifikationen: [],
  personen: [
    person("lt", "leitung"),
    person("pl", "planer"),
    person("br", "betriebsrat"),
    person("m1", "mitarbeiter", { personalnummer: "920001", email: "m1@example.invalid" }),
    person("m2", "mitarbeiter", { personalnummer: "920002" }),
    person("m3", "mitarbeiter", { personalnummer: "920003" }),
    person("m4", "mitarbeiter", { personalnummer: "920004" }),
    person("m5", "mitarbeiter", { personalnummer: "920005" }),
  ],
  zyklus: { tage: ["F"] },
  anker: HEUTE,
  abweichungen: { "m1|2099-03-04": "F", "m2|2099-03-04": "F" },
  abwesenheiten: [],
  anfragen: [],
  nachrichten: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6, ...einstellungen },
  ...extra,
});

const fertig = (text, extraKz = {}) => ({
  ok: true,
  modus: "gemini_gateway",
  ergebnis: {
    status: "fertig",
    auftragId: "synthp30w05",
    ergebnis: { text },
    kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true, ...extraKz },
  },
});

const fakeDispatcher = (ausfuehren) => ({
  status: vi.fn(() => ({ bereit: true })),
  ausfuehren: vi.fn(ausfuehren || (async () => fertig("Synthetischer Entwurf."))),
});

const jsonRes = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json" },
});

const gueltigesF7aPaket = () => {
  const m = betrieb("m-f7a-mask");
  const sp = sperrlisteBilden(m, { raum: "r-f7a" });
  const erg = altplanTabelleMaskieren({
    tabelle: [["Personalnummer", "Datum", "Kuerzel"], ["920001", "04.03.2099", "F"]],
    sperrliste: sp,
    proben: 1,
  });
  expect(erg.ok).toBe(true);
  return JSON.stringify(erg.paket);
};

afterEach(() => {
  delete process.env.CENTRIC_ALTPLAN_VORSCHAU;
  delete process.env.CENTRIC_KI_NOTSCHALTER;
});

describe("P30-W05: Determinismus <-> Gemini-Adapter-Parität (F10..F18 & BE-02)", () => {
  it("Katalog, STARTSTUFE, S1-Spezifikationen und Positivliste stimmen 1:1 für F10..F18 überein", () => {
    const paritaet = geminiKatalogParitaetPruefen();
    expect(paritaet.ok).toBe(true);
    expect(paritaet.lokaleWegeAusgeschlossen).toBe(true);

    const soll = {
      F10: [1, "gemini-3.5-flash-lite"],
      F11: [1, "gemini-3.5-flash-lite"],
      F12: [1, "gemini-3.5-flash-lite"],
      F13: [2, "gemini-4-hydrogen"],
      F14: [1, "gemini-3.5-flash-lite"],
      F15: [1, "gemini-3.5-flash-lite"],
      F16: [1, "gemini-3.5-flash-lite"],
      F17: [1, "gemini-3.5-flash-lite"],
      F18: [2, "gemini-4-hydrogen"],
    };
    for (const [code, [stufe, modell]] of Object.entries(soll)) {
      const kat = GEMINI_FUNKTIONS_KATALOG_19.find((e) => e.id === `54-${code}`);
      expect(kat, code).toBeDefined();
      expect(kat.code, code).toBe(code);
      expect(kat.stufe, code).toBe(stufe);
      expect(kat.modell, code).toBe(modell);
      expect(startstufe(code), code).toBe(stufe);
      expect(STARTSTUFE[code], code).toBe(stufe);
      expect(funktionEintrag(code), code).toBe(FUNKTIONEN[code]);
      if (code in S1_SPEZIFIKATIONEN_F13_F18) {
        expect(S1_SPEZIFIKATIONEN_F13_F18[code].stufe, code).toBe(stufe);
        expect(S1_SPEZIFIKATIONEN_F13_F18[code].modell, code).toBe(modell);
      }
    }
    expect(startstufe("F7B")).toBeNull();
    expect(stufenKette("F18", 3)).toEqual([2, 3]);
    expect(stufenKette("F18", 1)).toEqual([]);
    expect(stufenKette("F10", 2)).toEqual([1, 2]);
  });

  it("F15, F18 und F7A liefern mit und ohne Dispatcher identische deterministische Kernfelder", async () => {
    const sitz = { rolle: "leitung", person: "lt", bestand: "r-par", betrieb: 0 };
    const alt = betrieb("m-par", { kiSteuerung: kiAn(["F15", "F18", "F7A"]) }, { abweichungen: { "m1|2099-03-04": "F" } });
    const neu = betrieb("m-par", { kiSteuerung: kiAn(["F15", "F18", "F7A"]) }, { abweichungen: { "m1|2099-03-04": "" } });

    const r15Ohne = await aenderungsuebersicht({
      sitzung: sitz,
      anfrage: { zeitraum: ZR },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [neu] }),
      ladeVergleich: async () => ({ version: 9, mandanten: [alt] }),
      schalter: AN,
      funktionenFreigegeben: ["F15"],
    });
    const r15Mit = await aenderungsuebersicht({
      sitzung: sitz,
      anfrage: { zeitraum: ZR },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [neu] }),
      ladeVergleich: async () => ({ version: 9, mandanten: [alt] }),
      schalter: AN,
      funktionenFreigegeben: ["F15"],
      dispatcher: fakeDispatcher(async () => fertig("Eine Änderung erkannt.")),
    });
    const { zusammenfassung: z15a, ...kern15a } = r15Ohne;
    const { zusammenfassung: z15b, ...kern15b } = r15Mit;
    expect(kern15b).toEqual(kern15a);
    expect(z15a.verfuegbar).toBe(false);
    expect(z15b).toEqual({
      verfuegbar: true,
      quelle: "gemini",
      text: "Eine Änderung erkannt.",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });

    const r18Ohne = await begutachten({
      sitzung: sitz,
      anfrage: { ym: YM },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [alt] }),
      freigegeben: true,
    });
    const r18Mit = await begutachten({
      sitzung: sitz,
      anfrage: { ym: YM },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [alt] }),
      freigegeben: true,
      dispatcher: fakeDispatcher(async () => fertig("Entwurf Gutachten.")),
    });
    const { zusammenfassung: z18b, ...kern18b } = r18Mit;
    expect(kern18b).toEqual(r18Ohne);
    expect(z18b).toEqual({
      verfuegbar: true,
      quelle: "gemini",
      text: "Entwurf Gutachten.",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });

    const paket = gueltigesF7aPaket();
    const zeilen = [{ personalnummer: "920001", datum: "2099-03-04", kuerzel: "F" }];
    const r7aOhne = await altplanVorschau({
      sitzung: sitz,
      anfrage: { zeilen },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [alt] }),
      schalter: AN,
      funktionenFreigegeben: ["F7A"],
    });
    const r7aMit = await altplanVorschau({
      sitzung: sitz,
      anfrage: { zeilen },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [alt] }),
      schalter: AN,
      funktionenFreigegeben: ["F7A"],
      dispatcher: fakeDispatcher(async () => fertig("Spalten geprüft.")),
      maskiertesPaket: paket,
    });
    const { zusammenfassung: z7aA, ...kern7aA } = r7aOhne;
    const { zusammenfassung: z7aB, ...kern7aB } = r7aMit;
    expect(kern7aB).toEqual(kern7aA);
    expect(z7aA.verfuegbar).toBe(false);
    expect(z7aB.verfuegbar).toBe(true);
    expect(z7aB.kennzeichnung).toEqual({ kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true });
  });

  it("Dispatcher lehnt Array-Anfragen ab und delegiert F18 (Stufe 2) an gemini-4-hydrogen", async () => {
    const fetchFn = vi.fn(async () => jsonRes({
      candidates: [{ content: { parts: [{ text: JSON.stringify({ text: "Bericht ohne Zusatzwerte." }) }] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 100, cachedContentTokenCount: 20, candidatesTokenCount: 40, thoughtsTokenCount: 10 },
    }));
    const d = erzeugeGeminiFunktionsDispatcher({
      env: offenesEnv(),
      ladeBestand: async () => ({ version: 9, mandanten: [betrieb("m-disp")] }),
      schluesselbund: erzeugeSchluesselbund({ env: BUND_ENV }),
      audit: { pflicht: async () => true, melden: async () => true },
      versionen: VERSIONEN,
      tarifFuer: () => "intelligence",
      senke: async () => {},
      startStand: { betriebe: {}, gesamt: { tag: "2026-12-25", credits: 0, kostenTag: 0 } },
      schalter: AN,
      betriebAktiv: () => true,
      funktionenFreigegeben: ["F10", "F18"],
      jetzt: () => FIX_MS,
      fetchFn,
    });

    const arrErg = await d.ausfuehren({ funktion: "F18", anfrage: ["ungueltig"] });
    expect(arrErg).toEqual({
      ok: false,
      modus: "abgelehnt",
      code: "ANFRAGE_UNGUELTIG",
      ergebnis: null,
    });
    expect(fetchFn).not.toHaveBeenCalled();

    const ohneFreigabe = await d.ausfuehren({
      funktion: "F18",
      sitzung: { rolle: "leitung", person: "lt", bestand: "r-disp", betrieb: 0 },
      anfrage: { eingabe: { zeitraum: { von: "2099-03-01", bis: "2099-03-02" } } },
    });
    expect(ohneFreigabe.ok).toBe(false);
    expect(ohneFreigabe.grund).toBe("KI_BESTAETIGUNG");
    expect(fetchFn).not.toHaveBeenCalled();

    const okErg = await d.ausfuehren({
      funktion: "F18",
      sitzung: { rolle: "leitung", person: "lt", bestand: "r-disp", betrieb: 0 },
      anfrage: { eingabe: { zeitraum: { von: "2099-03-01", bis: "2099-03-02" } }, creditsFreigabe: 8 },
    });
    expect(okErg.ok).toBe(true);
    expect(okErg.stufe).toBe(2);
    expect(okErg.ergebnis.status).toBe("fertig");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(String(fetchFn.mock.calls[0][0])).toContain("/models/gemini-4-hydrogen:generateContent");
    expect(JSON.stringify(okErg)).not.toContain(TEST_KEY);
    expect(JSON.stringify(okErg)).not.toContain(TEST_PROJEKT);
  });
});

describe("P30-W05: Schema-Validierung der LLM-Antworten & Adapter-Härtung", () => {
  const bauenLive = (fetchFn) => {
    const transport = erzeugeHttpTransport({
      basisUrl: "https://europe-west3-aiplatform.googleapis.com/v1",
      protokoll: "vertex_gemini",
      projekt: TEST_PROJEKT,
      region: "europe-west3",
      fetchFn,
    });
    return erzeugeLiveAnbieter({
      env: offenesEnv(),
      konfig: { freigabe: true, monatsbudget: 200, avv: { status: "bestaetigt", datum: "2026-12-20" } },
      transport,
      jetzt: () => FIX_MS,
    });
  };

  it("filtert thought:true Parts aus Gemini-Antworten, rechnet thoughtsTokenCount aber voll ab", async () => {
    const anbieter = bauenLive(async () => jsonRes({
      candidates: [{
        content: {
          parts: [
            { thought: true, text: "Interne Überlegung geheim." },
            { text: JSON.stringify({ text: "Freigegebener Entwurf." }) },
          ],
        },
        finishReason: "STOP",
      }],
      usageMetadata: { promptTokenCount: 100, cachedContentTokenCount: 25, candidatesTokenCount: 30, thoughtsTokenCount: 70 },
    }));
    const erg = await anbieter.erzeuge({
      modellKennung: "gemini-3.5-flash-lite",
      maxAusgabeTokens: 512,
      funktion: "F10",
      stufe: 1,
      schemaVersion: "1.0",
      paket: {},
    });
    expect(erg.ausgabe).toEqual({ text: "Freigegebener Entwurf." });
    expect(erg.nutzung).toEqual({ eingabeToken: 100, ausgabeToken: 100 });
  });

  it("weist unsichere finishReason-Werte und unerlaubte Extra-Felder im JSON fail-closed ab", async () => {
    for (const finishReason of ["SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "OTHER"]) {
      const anbieter = bauenLive(async () => jsonRes({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ text: "Abgeschnitten" }) }] }, finishReason }],
      }));
      await expect(anbieter.erzeuge({
        modellKennung: "gemini-3.5-flash-lite",
        maxAusgabeTokens: 512,
        funktion: "F15",
        stufe: 1,
        schemaVersion: "1.0",
        paket: {},
      }), finishReason).rejects.toMatchObject({ klasse: "ungueltig", wiederholbar: false });
    }

    const extraFeldAnbieter = bauenLive(async () => jsonRes({
      candidates: [{
        content: { parts: [{ text: JSON.stringify({ text: "Sieht normal aus", veroeffentlicht: true }) }] },
        finishReason: "STOP",
      }],
    }));
    await expect(extraFeldAnbieter.erzeuge({
      modellKennung: "gemini-4-hydrogen",
      maxAusgabeTokens: 512,
      funktion: "F18",
      stufe: 2,
      schemaVersion: "1.0",
      paket: {},
    })).rejects.toMatchObject({ klasse: "schema", wiederholbar: false });
  });

  it("Batch-Dispatcher-Adapter, Nachtlauf-Speicher und F15-Brücke prüfen Kennzeichnung und Länge strikt", async () => {
    for (const badErg of [
      [],
      { status: "fertig", ergebnis: { text: "ok" }, kennzeichnung: { kiGestuetzt: true, entwurf: true } },
      { status: "fertig", ergebnis: { text: "ok" }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: true } },
      { status: "fertig", ergebnis: { text: "x".repeat(4001) }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false } },
      { status: "fertig", ergebnis: { text: "ok", fremd: 1 }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false } },
      { status: "wartet", ergebnis: { text: "ok" }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false } },
    ]) {
      const adapter = erzeugeBatchDispatcherAdapter({
        status: () => ({ bereit: true }),
        ausfuehren: async () => ({ ok: true, modus: "gemini_gateway", ergebnis: badErg }),
      });
      expect(await adapter.ausfuehren({}, { funktion: "F11" }), JSON.stringify(badErg)).toEqual({
        status: "rueckfall",
        rueckfall: { code: "KI_PRUEFER" },
      });
    }

    const speicher = erzeugeNachtlaufSpeicher({
      store: { get: async () => null, setJSON: async () => {}, delete: async () => {}, list: async () => ({ blobs: [] }) },
      jetzt: () => FIX_MS,
      sperrlisteFuer: () => sperrlisteBilden(betrieb("m-nl"), { raum: "r-nl" }),
    });
    const einheit = `n${HEUTE}-F11-${nachtlaufBetriebKey("r-nl", 0)}`;
    for (const badKz of [
      { kiGestuetzt: true, entwurf: true },
      { kiGestuetzt: true, entwurf: true, veroeffentlicht: "false" },
      { kiGestuetzt: true, entwurf: true, veroeffentlicht: true },
    ]) {
      await expect(speicher.ablage.speichern(einheit, {
        funktion: "F11",
        antwort: { text: "Kurzbericht." },
        kennzeichnung: badKz,
      })).rejects.toThrow();
    }

    const brueckeLang = dispatcherBruecke(fakeDispatcher(async () => fertig("f".repeat(4001))));
    expect(await brueckeLang.ausfuehren({}, { funktion: "F15" })).toEqual({
      status: "rueckfall",
      rueckfall: { code: "KI_PRUEFER" },
    });

    const alt = betrieb("m-f15-lang", { kiSteuerung: kiAn(["F15"]) }, { abweichungen: { "m1|2099-03-04": "F" } });
    const neu = betrieb("m-f15-lang", { kiSteuerung: kiAn(["F15"]) }, { abweichungen: { "m1|2099-03-04": "" } });
    const rLang = await aenderungsuebersicht({
      sitzung: { rolle: "leitung", person: "lt", bestand: "r-f15-lang", betrieb: 0 },
      anfrage: { zeitraum: ZR },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [neu] }),
      ladeVergleich: async () => ({ version: 9, mandanten: [alt] }),
      schalter: AN,
      funktionenFreigegeben: ["F15"],
      gateway: {
        ausfuehren: async () => ({
          status: "fertig",
          ergebnis: { text: "z".repeat(4001) },
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
        }),
      },
    });
    expect(rLang.zusammenfassung.verfuegbar).toBe(false);
  });
});

describe("P30-W05: PII-Redaktion & STARTSTUFE-Gating", () => {
  it("altplanVorschau weist unmaskierte F7A-Pakete über f7aPaketPruefen mit 0 Dispatcher-Aufrufen ab", async () => {
    const m = betrieb("m-f7a-unmask", { kiSteuerung: kiAn(["F7A"]) });
    const unmasked = JSON.stringify({
      schemaVersion: "1",
      funktion: "F7A",
      aufbau: "liste",
      spalten: [
        { index: 0, ueberschrift: "Vorname", art: "feldname", personenSpalte: true, proben: ["Vorm1"] },
        { index: 1, ueberschrift: "Krankmeldung", art: "feldname", personenSpalte: false, proben: ["Grippe"] },
      ],
    });
    expect(f7aPaketPruefen(unmasked)).toBe(false);

    const d = fakeDispatcher();
    const r = await altplanVorschau({
      sitzung: { rolle: "leitung", person: "lt", bestand: "r-f7a", betrieb: 0 },
      anfrage: { zeilen: [{ personalnummer: "920001", datum: "2099-03-04", kuerzel: "F" }] },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [m] }),
      schalter: AN,
      funktionenFreigegeben: ["F7A"],
      dispatcher: d,
      maskiertesPaket: unmasked,
    });
    expect(r.zusammenfassung.verfuegbar).toBe(false);
    expect(d.ausfuehren).not.toHaveBeenCalled();
  });

  it("Faktenpaket pseudonymisiert F15/F18 ohne Klarnamen/Kontaktdaten; Gegenrechnung lehnt Personenbezug ab", async () => {
    const m = betrieb("m-pii");
    const { paket } = await faktenpaketBilden({
      sitzung: { rolle: "leitung", person: "lt", bestand: "r-pii", betrieb: 0 },
      ladeBestand: async () => ({ version: 9, mandanten: [m] }),
      funktion: "F18",
      eingabe: { zeitraum: { von: "2099-03-01", bis: "2099-03-02" } },
      kontext: "p30w05_pii_check",
      aliasSchluessel: randomBytes(32),
      versionen: VERSIONEN,
      modellOrt: "extern",
    });
    const text = JSON.stringify(paket);
    expect(text).not.toContain("Vorm1");
    expect(text).not.toContain("Nachm1");
    expect(text).not.toContain("920001");
    expect(text).not.toContain("example.invalid");

    const gr = rechenkernGegenrechnungErzeugen({ sichtFuer: () => m, heute: HEUTE });
    expect(gr({
      ausgabe: { text: "Kennzahl 1." },
      paket: {
        funktion: "F10",
        zeitraum: { von: "2099-03-01", bis: "2099-03-02" },
        fakten: [{ feld: "kennzahl.wert", ref: "custom.x", wert: 1, alias: "P_BCDFGHJK" }],
      },
    })).toEqual({ ok: false });
  });

  it("hoechsteStufe: 1 sperrt Stufe-2-Funktionen (F13, F18) mit 0 Adapter-Aufrufen", async () => {
    const erzeuge = vi.fn(async () => ({ ausgabe: { text: "ok" }, nutzung: { eingabeToken: 10, ausgabeToken: 5 } }));
    const gw = erzeugeGateway({
      anbieter: { ...erzeugeAttrappe(), erzeuge },
      ladeBestand: async () => ({ version: 9, mandanten: [betrieb("m-st")] }),
      schluesselbund: erzeugeSchluesselbund({ env: BUND_ENV }),
      registry: registryTest(),
      versionen: VERSIONEN,
      limits: testLimits({ tarifFuer: () => "intelligence", gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000 }),
      audit: erzeugeAudit({ senke: () => {}, jetzt: () => FIX_MS }),
      schalter: AN,
      betriebAktiv: () => true,
      funktionenFreigegeben: ["F10", "F13", "F18"],
      hoechsteStufe: 1,
      jetzt: () => FIX_MS,
      ...KOSTEN_TEST,
    });
    const sitz = { rolle: "leitung", person: "lt", bestand: "r-st", betrieb: 0 };
    for (const fn of ["F13", "F18"]) {
      await expect(gw.ausfuehren(sitz, {
        funktion: fn,
        eingabe: { zeitraum: { von: "2099-03-01", bis: "2099-03-02" } },
      }), fn).rejects.toMatchObject({ code: "KI_FUNKTION" });
    }
    expect(erzeuge).not.toHaveBeenCalled();
  });
});

describe("P30-W05: HTTP Fail-Closed (defekte Buchung, BR-/Leitungspause, Notschalter-Race)", () => {
  let wurzel, laden, daten, gutachtenMod, aenderungenMod, altplanMod, B, kontoSchreiben, ablageSchluessel, schutz, standMod;
  let gutGrenze, aenGrenze, altGrenze;
  let seq = 0;
  const T = {};

  const reqSenden = async (handler, pfad, { rumpf, token, reqOverrides } = {}) => {
    seq += 1;
    const headers = {
      host: WIRT,
      origin: `http://${WIRT}`,
      "content-type": "application/json",
      "x-forwarded-for": `10.91.${Math.floor(seq / 250)}.${seq % 250}`,
    };
    if (token) headers.authorization = `Bearer ${token}`;
    const req = new Request(`http://${WIRT}${pfad}`, {
      method: "POST",
      headers,
      body: JSON.stringify(rumpf ?? {}),
    });
    if (reqOverrides) reqOverrides(req);
    const res = await handler(req, {});
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { /* leer */ }
    return { status: res.status, json, text };
  };

  async function sitzung(code, rolle, personId, mandantId, raum) {
    await kontoSchreiben(laden(), ablageSchluessel(code), {
      name: `${rolle} ${personId}`,
      bestand: raum,
      rolle,
      person: personId,
      betrieb: 0,
      mandantId,
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const r = await reqSenden(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
    expect(r.json.token, JSON.stringify(r)).toBeTruthy();
    return r.json.token;
  }

  const schreiben = (raum, m) => B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m] }, { durch: "Test" });
  const vorStand = {
    version: "aenderungen-0.1",
    von: ZR.von,
    bis: ZR.bis,
    personen: ["m1", "m2"],
    dienste: { F: { kurz: "F", beginn: "06:00", ende: "14:00" } },
    zellen: {
      m1: Array.from({ length: 31 }, () => ""),
      m2: Array.from({ length: 31 }, () => "F"),
    },
  };

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-p30-w05-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = ["pfeffer", "nur", "fuer", "pruefung", "0123456789"].join("-");
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    schutz = await import("../server/lib/schutz.mjs");
    gutGrenze = { ...schutz.GRENZEN.gutachten };
    aenGrenze = { ...schutz.GRENZEN.planaenderungen };
    altGrenze = { ...schutz.GRENZEN.altplanvorschau };
    schutz.GRENZEN.gutachten = { ...gutGrenze, versuche: 10000 };
    schutz.GRENZEN.planaenderungen = { ...aenGrenze, versuche: 10000 };
    schutz.GRENZEN.altplanvorschau = { ...altGrenze, versuche: 10000 };
    daten = (await import("../server/funktionen/daten.mjs")).default;
    gutachtenMod = await import("../server/funktionen/gutachten.mjs");
    aenderungenMod = await import("../server/funktionen/planaenderungen.mjs");
    altplanMod = await import("../server/funktionen/altplan.mjs");
    B = await import("../server/lib/bestand.mjs");
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    standMod = await import("../server/lib/aenderungsstand.mjs");

    const fns = ["F15", "F18", "F7A"];
    await schreiben("r-ok", betrieb("m-ok", { kiSteuerung: kiAn(fns) }));
    await schreiben("r-bad-buch", betrieb("m-bad-buch", { kiSteuerung: kiAn(fns) }, {
      intelligenceBuchung: { tarif: "unbekannt", zusatzpakete: 0, verbrauchCredits: 0 },
    }));
    await schreiben("r-neg-cr", betrieb("m-neg-cr", { kiSteuerung: kiAn(fns) }, {
      intelligenceBuchung: { tarif: "intelligence", zusatzpakete: 0, verbrauchCredits: -5 },
    }));
    await schreiben("r-lpause", betrieb("m-lpause", {
      kiSteuerung: kiAn(fns, { leitungPause: { aktiv: true, nr: 1, am: AM, vonRolle: "leitung" } }),
    }));
    await schreiben("r-brpause", betrieb("m-brpause", {
      kiSteuerung: kiAn(fns, { pause: { aktiv: true, nr: 1, am: AM, vonRolle: "betriebsrat" } }),
    }));

    for (const [raum, mid] of [["r-ok", "m-ok"], ["r-bad-buch", "m-bad-buch"], ["r-neg-cr", "m-neg-cr"]]) {
      expect(await standMod.standSchreiben(laden(), { raum, person: "lt", betrieb: mid, art: "voll" }, vorStand)).toBe(true);
    }

    T.ok = await sitzung("P30W-OK00-0001", "leitung", "lt", "m-ok", "r-ok");
    T.badBuch = await sitzung("P30W-BB00-0002", "leitung", "lt", "m-bad-buch", "r-bad-buch");
    T.negCr = await sitzung("P30W-NC00-0003", "leitung", "lt", "m-neg-cr", "r-neg-cr");
    T.lpause = await sitzung("P30W-LP00-0004", "leitung", "lt", "m-lpause", "r-lpause");
    T.brpause = await sitzung("P30W-BR00-0005", "leitung", "lt", "m-brpause", "r-brpause");
  });

  afterAll(async () => {
    if (schutz && gutGrenze) schutz.GRENZEN.gutachten = gutGrenze;
    if (schutz && aenGrenze) schutz.GRENZEN.planaenderungen = aenGrenze;
    if (schutz && altGrenze) schutz.GRENZEN.altplanvorschau = altGrenze;
    delete process.env.CENTRIC_ALTPLAN_VORSCHAU;
    delete process.env.CENTRIC_KI_NOTSCHALTER;
    delete process.env.CENTRIC_DATEN;
    delete process.env.CENTRIC_ABLAGE;
    delete process.env.CENTRIC_PFEFFER;
    if (wurzel) await rm(wurzel, { recursive: true, force: true }).catch(() => {});
  });

  it("defekte intelligenceBuchung (unbekannter Tarif / negative Credits) sperrt Dispatcher fail-closed", async () => {
    process.env.CENTRIC_ALTPLAN_VORSCHAU = "true";
    const d = fakeDispatcher();
    const tab = [["Personalnummer", "Datum", "Kuerzel"], ["920001", "04.03.2099", "F"]];

    for (const tok of [T.badBuch, T.negCr]) {
      const r15 = await reqSenden((req) => aenderungenMod.planaenderungenBehandeln(req, true, { dispatcher: d }), "/api/planaenderungen", {
        token: tok, rumpf: { zeitraum: ZR },
      });
      expect(r15.status).toBe(200);
      expect(r15.json.zusammenfassung.verfuegbar).toBe(false);

      const r18 = await reqSenden((req) => gutachtenMod.gutachtenBehandeln(req, true, { dispatcher: d }), "/api/gutachten", {
        token: tok, rumpf: { ym: YM },
      });
      expect(r18.status).toBe(200);
      expect(r18.json.zusammenfassung).toBeUndefined();

      const r7a = await reqSenden((req) => altplanMod.altplanBehandeln(req, { dispatcher: d }), "/api/altplan-vorschau", {
        token: tok, rumpf: { tabelle: tab },
      });
      expect(r7a.status).toBe(200);
      expect(r7a.json.vorschau.zusammenfassung.verfuegbar).toBe(false);
    }
    expect(d.ausfuehren).not.toHaveBeenCalled();
  });

  it("BR-Pause, Leitungspause und bereichsbezogener Notschalter sperren F15/F18/F7A mit 0 Dispatcher-Aufrufen", async () => {
    process.env.CENTRIC_ALTPLAN_VORSCHAU = "true";
    const d = fakeDispatcher();
    const tab = [["Personalnummer", "Datum", "Kuerzel"], ["920001", "04.03.2099", "F"]];

    for (const tok of [T.brpause, T.lpause]) {
      expect((await reqSenden((req) => aenderungenMod.planaenderungenBehandeln(req, true, { dispatcher: d }), "/api/planaenderungen", {
        token: tok, rumpf: { zeitraum: ZR },
      })).status).toBe(404);
      expect((await reqSenden((req) => gutachtenMod.gutachtenBehandeln(req, true, { dispatcher: d }), "/api/gutachten", {
        token: tok, rumpf: { ym: YM },
      })).status).toBe(404);
    }

    process.env.CENTRIC_KI_NOTSCHALTER = "r-ok/m-ok";
    expect((await reqSenden((req) => aenderungenMod.planaenderungenBehandeln(req, true, { dispatcher: d }), "/api/planaenderungen", {
      token: T.ok, rumpf: { zeitraum: ZR },
    })).status).toBe(404);
    expect((await reqSenden((req) => gutachtenMod.gutachtenBehandeln(req, true, { dispatcher: d }), "/api/gutachten", {
      token: T.ok, rumpf: { ym: YM },
    })).status).toBe(404);
    expect((await reqSenden((req) => altplanMod.altplanBehandeln(req, { dispatcher: d }), "/api/altplan-vorschau", {
      token: T.ok, rumpf: { tabelle: tab },
    })).status).toBe(404);
    expect(d.ausfuehren).not.toHaveBeenCalled();
  });

  it("Notschalter während req.json() bricht F15 und F7A mit 404 und 0 Dispatcher-Aufrufen ab", async () => {
    process.env.CENTRIC_ALTPLAN_VORSCHAU = "true";
    const d = fakeDispatcher();
    const tab = [["Personalnummer", "Datum", "Kuerzel"], ["920001", "04.03.2099", "F"]];

    let ausgeloest15 = false;
    const r15 = await reqSenden((req) => aenderungenMod.planaenderungenBehandeln(req, true, { dispatcher: d }), "/api/planaenderungen", {
      token: T.ok,
      rumpf: { zeitraum: ZR },
      reqOverrides: (req) => {
        const origText = req.text.bind(req);
        const origJson = req.json.bind(req);
        req.text = async () => {
          ausgeloest15 = true;
          process.env.CENTRIC_KI_NOTSCHALTER = "true";
          return origText();
        };
        req.json = async () => {
          ausgeloest15 = true;
          process.env.CENTRIC_KI_NOTSCHALTER = "true";
          return origJson();
        };
      },
    });
    expect(ausgeloest15).toBe(true);
    expect(r15.status).toBe(404);
    delete process.env.CENTRIC_KI_NOTSCHALTER;

    let ausgeloest7a = false;
    const r7a = await reqSenden((req) => altplanMod.altplanBehandeln(req, { dispatcher: d }), "/api/altplan-vorschau", {
      token: T.ok,
      rumpf: { tabelle: tab },
      reqOverrides: (req) => {
        const origText = req.text.bind(req);
        const origJson = req.json.bind(req);
        req.text = async () => {
          ausgeloest7a = true;
          process.env.CENTRIC_KI_NOTSCHALTER = "true";
          return origText();
        };
        req.json = async () => {
          ausgeloest7a = true;
          process.env.CENTRIC_KI_NOTSCHALTER = "true";
          return origJson();
        };
      },
    });
    expect(ausgeloest7a).toBe(true);
    expect(r7a.status).toBe(404);
    expect(d.ausfuehren).not.toHaveBeenCalled();
  });
});
