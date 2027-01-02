/* ==========================================================================
   W26 / W09 — Google Gemini API & Intelligence-Gateway (Funktion 53)

   Prüft `laufenderKiDispatcher()` in `server/lib/intelligence/hilfe/gateway.mjs`
   und die Verdrahtung `kiDispatcherHolen()` in `server/funktionen/hilfe.mjs`
   (Option (a): kein `gateway/*`-Import in `server.mjs`):
   1. Strikt fail-closed `null` bei geschlossenem BE-02-Gate, fehlender
      EU-Datenresidenz, fehlendem/ungültigem Schlüsselbund oder geschlossenen
      Prozess-/Notschaltern (0 Netzaufrufe, keine Attrappe).
   2. Echtes E2E-Routing über `getStore`/`bestandLesen`/`unterRaumsperre`/
      `erzeugeAudit`/`erzeugeZaehlerSpeicher`/`intelligenceErlaubt`/
      `intelligenceImMonat` mit injiziertem `globalThis.fetch` bei offenem
      synthetischem Test-Gate (F1, F5, F9, F18; F7B/58 abgelehnt;
      Persistenz in `centric-ki-lauf`; kein Secret-Leak).
   3. Mandanten-Kontext-Isolation (gleichzeitige Aufrufe zweier Betriebe,
      mandantenspezifischer Notschalter, `CENTRIC_HILFE_ASSISTENT="aus"` nur
      für F9, fremde `mandantId`, fehlende Freigabe) & dynamisches Schließen
      des Gates.
   4. §-2-Budget-Deckel (ungebuchter Betrieb, fehlende Zustimmung, ausgeschöpftes
      Monatskontingent im Rollup ohne Querfinanzierung zwischen Betrieben).
   5. Strang-C-Importgrenze (Test D / Option (a)).
   ========================================================================== */
// zeit-ok: feste Prüftage.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  laufenderKiDispatcher,
  hilfeGateway,
  erzeugeProduktivenGeminiDispatcher,
} from "../server/lib/intelligence/hilfe/gateway.mjs";
import { kiDispatcherHolen } from "../server/funktionen/hilfe.mjs";
import { GEMINI_ENV_NAMEN } from "../server/lib/intelligence/transport/gemini-status.mjs";
import { SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { betriebSchluessel } from "../server/lib/intelligence/gateway/limits.mjs";
import { ROLLUP_SCHLUESSEL } from "../server/lib/intelligence/gateway/zaehlerspeicher.mjs";
import { getStore } from "../server/lib/ablage.mjs";
import { bestandSchreiben } from "../server/lib/bestand.mjs";
import {
  betrieb as musterBetrieb,
  SCHLUESSEL as FIXTURE_ALIAS_KEY,
  MAC_LAUFZEIT as MAC_HEX,
} from "./intelligence-gateway-fixture.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SYNTH_KEY = ["dummy", "test", "w26", "w09", "0".repeat(16)].join("-");
const SYNTH_PROJEKT = "centric-prod-w09-synth";
const ALIAS_HEX = Buffer.from(FIXTURE_ALIAS_KEY).toString("hex");
const KI_MODUS_ENV = "CENTRIC" + "_KI_MODUS";
const NOTSCHALTER_ENV = "CENTRIC" + "_KI_NOTSCHALTER";
const HILFE_ENV = "CENTRIC_HILFE_ASSISTENT";

const jsonRes = (daten, status = 200) => new Response(JSON.stringify(daten), {
  status,
  headers: { "content-type": "application/json" },
});

const geminiAntwort = (text, promptTokens = 80, outTokens = 20) => jsonRes({
  candidates: [{ content: { parts: [{ text: JSON.stringify({ text }) }] }, finishReason: "STOP" }],
  usageMetadata: { promptTokenCount: promptTokens, candidatesTokenCount: outTokens },
});

const stempel = { am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung", vonPerson: "l1" };

function baueMandant({
  id = "m-a",
  name = "Standort Nord",
  tarif = "intelligence",
  preisversion = "2026-12-19",
  zustimmung = { von: "Leitung Test", datum: "2026-12-01" },
  funktionen = ["F1", "F5", "F9", "F18"],
  betriebAn = true,
  pauseAktiv = false,
  mitBuchung = true,
} = {}) {
  const m = musterBetrieb(id, name);
  m.preisversion = preisversion;
  m.einstellungen = {
    kiSteuerung: {
      betrieb: { an: betriebAn, ...stempel },
      betriebsratFrage: { antwort: "nein", ...stempel },
      ...(pauseAktiv ? { leitungPause: { aktiv: true, nr: 1, ...stempel } } : {}),
      funktionen: Object.fromEntries(funktionen.map((f) => [f, { an: true, ...stempel }])),
    },
  };
  if (mitBuchung) {
    m.preisgestaltung = {
      intelligence: {
        tarif,
        ab: "2026-12",
        ...(zustimmung ? { zustimmung } : {}),
      },
    };
  }
  return m;
}

function setzeEnv(map) {
  for (const [k, v] of Object.entries(map)) {
    if (v === undefined || v === null) vi.stubEnv(k, "");
    else vi.stubEnv(k, String(v));
  }
}

function offenesTestEnv(datenPfad, extra = {}) {
  return {
    CENTRIC_DATEN: datenPfad,
    CENTRIC_ABLAGE: "dateien",
    [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
    [GEMINI_ENV_NAMEN.schluessel]: SYNTH_KEY,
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

let tempDir = null;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-25T10:00:00.000Z") });
  tempDir = await mkdtemp(path.join(tmpdir(), "centric-w09-gw-"));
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

describe("W09 fail-closed bei geschlossenem Gate / Schlüsselbund / Schaltern", () => {
  it("liefert strikt null (0 Netzaufrufe) für alle geschlossenen Zustände", () => {
    const fetchSpy = vi.fn(() => { throw new Error("Darf nicht aufgerufen werden"); });
    vi.stubGlobal("fetch", fetchSpy);

    const faelle = [
      ["leere Umgebung", {
        CENTRIC_DATEN: tempDir,
        CENTRIC_ABLAGE: "dateien",
        [GEMINI_ENV_NAMEN.liveSchalter]: "",
        [GEMINI_ENV_NAMEN.schluessel]: "",
        [KI_MODUS_ENV]: "",
        [NOTSCHALTER_ENV]: "",
      }],
      ["Live-Schalter aus", offenesTestEnv(tempDir, { [GEMINI_ENV_NAMEN.liveSchalter]: "aus" })],
      ["Live-Schalter true statt ja", offenesTestEnv(tempDir, { [GEMINI_ENV_NAMEN.liveSchalter]: "true" })],
      ["Schlüssel zu kurz", offenesTestEnv(tempDir, { [GEMINI_ENV_NAMEN.schluessel]: "kurz" })],
      ["AVV fehlt", offenesTestEnv(tempDir, { [GEMINI_ENV_NAMEN.avvDatum]: "" })],
      ["Budget 0", offenesTestEnv(tempDir, { [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "0" })],
      ["Nicht-EU-Region us-central1", offenesTestEnv(tempDir, { [GEMINI_ENV_NAMEN.region]: "us-central1" })],
      ["Endpunkt gemini_generate (global)", offenesTestEnv(tempDir, { [GEMINI_ENV_NAMEN.endpunkt]: "gemini_generate" })],
      ["HTTP-Basis-URL", offenesTestEnv(tempDir, { [GEMINI_ENV_NAMEN.basisUrl]: "http://europe-west3-aiplatform.googleapis.com/v1" })],
      ["SSRF-Loopback-URL", offenesTestEnv(tempDir, { [GEMINI_ENV_NAMEN.basisUrl]: "https://127.0.0.1/v1" })],
      ["Alias-Schlüssel fehlt", offenesTestEnv(tempDir, { [SCHLUESSEL_NAMEN.alias]: "" })],
      ["MAC-Schlüssel fehlt", offenesTestEnv(tempDir, { [SCHLUESSEL_NAMEN.mac]: "" })],
      ["Alias und MAC identisch", offenesTestEnv(tempDir, { [SCHLUESSEL_NAMEN.mac]: ALIAS_HEX })],
      ["Prozessschalter aus", offenesTestEnv(tempDir, { [KI_MODUS_ENV]: "aus" })],
      ["Globaler Notschalter aktiv", offenesTestEnv(tempDir, { [NOTSCHALTER_ENV]: "alle" })],
      ["Ungültiger Notschalter-Eintrag", offenesTestEnv(tempDir, { [NOTSCHALTER_ENV]: "kein-slash" })],
    ];

    for (const [name, env] of faelle) {
      setzeEnv(env);
      expect(laufenderKiDispatcher(), `laufenderKiDispatcher: ${name}`).toBeNull();
      expect(kiDispatcherHolen(), `kiDispatcherHolen: ${name}`).toBeNull();
      expect(hilfeGateway(), `hilfeGateway: ${name}`).toBeNull();
    }

    expect(kiDispatcherHolen(null)).toBeNull();
    expect(kiDispatcherHolen("ungueltig")).toBeNull();
    expect(kiDispatcherHolen([])).toBeNull();
    expect(erzeugeProduktivenGeminiDispatcher({ env: {}, fetchFn: fetchSpy })).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("W09 echtes E2E-Routing über laufenderKiDispatcher() & kiDispatcherHolen()", () => {
  it("routet F1, F5, F9 und F18 bei offenem Test-Gate mit echtem Store, Persistenz und EU-Endpunkt", async () => {
    const aufrufe = [];
    const fetchFn = vi.fn(async (url, init) => {
      aufrufe.push({ url: String(url), headers: init?.headers || {}, body: String(init?.body || "") });
      if (String(url).includes("gemini-4-hydrogen")) {
        return geminiAntwort("Das Planbild ist ausgewogen und zeigt keine kritischen Verstöße.");
      }
      if (aufrufe.length === 2) {
        return geminiAntwort("Entwurf zur Übergabe: Bitte den aktuellen Stand gemeinsam abstimmen.");
      }
      if (aufrufe.length === 3) {
        return geminiAntwort("Bitte nutzen Sie den Bereich Heute zum Stempeln.");
      }
      return geminiAntwort("Dieser Planabschnitt zeigt keine kritischen Abweichungen.");
    });
    vi.stubGlobal("fetch", fetchFn);
    setzeEnv(offenesTestEnv(tempDir));

    const store = getStore({ name: "centric", consistency: "strong" });
    await bestandSchreiben(store, "raum-w09", {
      version: 9,
      mandanten: [baueMandant({ id: "m-a", tarif: "intelligence" })],
    }, { durch: "Test" });

    const dispatcher = kiDispatcherHolen();
    expect(dispatcher).not.toBeNull();
    expect(dispatcher.status()).toMatchObject({
      bereit: true,
      anbieter: "google_gemini",
      protokoll: "vertex_gemini",
      region: "europe-west3",
      euDatenresidenz: true,
      paritaetOk: true,
    });

    const sitzung = { bestand: "raum-w09", betrieb: 0, mandantId: "m-a", rolle: "leitung", person: "l1" };

    // Lokale 0-EUR-Wege bleiben strikt ausgeschlossen.
    const abgF7B = await dispatcher.ausfuehren({ funktion: "F7B", sitzung, anfrage: {} });
    expect(abgF7B).toMatchObject({ ok: false, modus: "abgelehnt", code: "FUNKTION_NICHT_IM_BE02_KATALOG", ergebnis: null });
    const abg58 = await dispatcher.ausfuehren({ funktion: "58", sitzung, anfrage: {} });
    expect(abg58).toMatchObject({ ok: false, modus: "abgelehnt", code: "FUNKTION_NICHT_IM_BE02_KATALOG", ergebnis: null });
    expect(fetchFn).not.toHaveBeenCalled();

    // F1 (Stufe 1)
    const rF1 = await dispatcher.ausfuehren({
      funktion: "F1",
      sitzung,
      anfrage: { eingabe: { zeitraum: { von: "2026-12-01", bis: "2026-12-07" } } },
    });
    expect(rF1.grund, JSON.stringify(rF1)).toBeUndefined();
    expect(rF1).toMatchObject({ ok: true, modus: "gemini_gateway", stufe: 1 });
    expect(rF1.ergebnis.status).toBe("fertig");
    expect(rF1.ergebnis.kennzeichnung).toMatchObject({ kiGestuetzt: true, entwurf: true, veroeffentlicht: false });

    // F5 (Stufe 1, Freitext mit Namenspolitik)
    const rF5 = await dispatcher.ausfuehren({
      funktion: "F5",
      sitzung,
      anfrage: { eingabe: { fremdtext: ["Bitte erinnern Sie freundlich an die Übergabe."] } },
    });
    expect(rF5.ok).toBe(true);
    expect(rF5.modus).toBe("gemini_gateway");
    expect(rF5.stufe).toBe(1);
    expect(rF5.ergebnis.status).toBe("fertig");

    // F9 (Stufe 1, über hilfeEinhaengung inkl. H2-Schutz)
    const falschF9 = await dispatcher.ausfuehren({
      funktion: "F9",
      sitzung,
      anfrage: { eingabe: { fremdtext: ["Frage"], zeitraum: { von: "2026-12-01", bis: "2026-12-02" } } },
      deterministischerRueckfall: () => ({ lokal: true }),
    });
    expect(falschF9).toMatchObject({ ok: true, modus: "deterministisch_rueckfall", grund: "KI_FUNKTION", ergebnis: { lokal: true } });

    const rF9 = await dispatcher.ausfuehren({
      funktion: "F9",
      sitzung,
      anfrage: { eingabe: { fremdtext: ["Wie stemple ich ein?"] } },
    });
    expect(rF9.ok).toBe(true);
    expect(rF9.modus).toBe("gemini_gateway");
    expect(rF9.stufe).toBe(1);
    expect(rF9.ergebnis.status).toBe("fertig");

    // F18 (Stufe 2, gemini-4-hydrogen): ohne Freigabe KI_BESTAETIGUNG (8 Credits), mit Freigabe ok.
    const rF18Ohne = await dispatcher.ausfuehren({
      funktion: "F18",
      sitzung,
      anfrage: { eingabe: { zeitraum: { von: "2026-12-01", bis: "2026-12-31" } } },
    });
    expect(rF18Ohne).toMatchObject({ ok: false, modus: "fehler", grund: "KI_BESTAETIGUNG", ergebnis: null });

    const rF18 = await dispatcher.ausfuehren({
      funktion: "F18",
      sitzung,
      anfrage: { eingabe: { zeitraum: { von: "2026-12-01", bis: "2026-12-31" } }, creditsFreigabe: 8 },
    });
    expect(rF18.grund, JSON.stringify(rF18)).toBeUndefined();
    expect(rF18).toMatchObject({ ok: true, modus: "gemini_gateway", stufe: 2 });
    expect(rF18.ergebnis.status).toBe("fertig");

    expect(fetchFn).toHaveBeenCalledTimes(4);
    expect(aufrufe[0].url).toBe(`https://europe-west3-aiplatform.googleapis.com/v1/projects/${SYNTH_PROJEKT}/locations/europe-west3/publishers/google/models/gemini-3.5-flash-lite:generateContent`);
    expect(aufrufe[3].url).toBe(`https://europe-west3-aiplatform.googleapis.com/v1/projects/${SYNTH_PROJEKT}/locations/europe-west3/publishers/google/models/gemini-4-hydrogen:generateContent`);
    for (const a of aufrufe) {
      expect(a.headers.authorization).toBe(`Bearer ${SYNTH_KEY}`);
      expect(a.url).not.toContain(SYNTH_KEY);
      expect(a.body).not.toContain(SYNTH_KEY);
    }
    expect(JSON.stringify([rF1, rF5, rF9, rF18])).not.toContain(SYNTH_KEY);

    // Echter Zählspeicher wurde append-only beschrieben.
    const laufStore = getStore({ name: "centric-ki-lauf", consistency: "strong" });
    const evListe = await laufStore.list({ prefix: "ki:zaehler:ev:" });
    expect((evListe.blobs || []).length).toBeGreaterThanOrEqual(4);
  });

  it("isoliert Mandanten-Kontexte bei gleichzeitigen Aufrufen, Notschalter und F9-Schalter", async () => {
    const fetchFn = vi.fn(async () => geminiAntwort("Dieser Planabschnitt zeigt keine kritischen Abweichungen."));
    vi.stubGlobal("fetch", fetchFn);
    setzeEnv(offenesTestEnv(tempDir, {
      [HILFE_ENV]: "aus",
      [NOTSCHALTER_ENV]: "raum-iso/m-b",
    }));

    const store = getStore({ name: "centric", consistency: "strong" });
    await bestandSchreiben(store, "raum-iso", {
      version: 9,
      mandanten: [
        baueMandant({ id: "m-a", name: "Betrieb A", tarif: "intelligence" }),
        baueMandant({ id: "m-b", name: "Betrieb B", tarif: "plus" }),
        baueMandant({ id: "m-c", name: "Betrieb C", tarif: "max", pauseAktiv: true }),
      ],
    }, { durch: "Test" });

    const dispatcher = laufenderKiDispatcher();
    expect(dispatcher).not.toBeNull();
    // F9-Hilfe-Gateway bleibt bei CENTRIC_HILFE_ASSISTENT=aus strikt null, F1..F18 laufen.
    expect(dispatcher.hilfeGateway()).toBeNull();

    const sitzA = { bestand: "raum-iso", betrieb: 0, mandantId: "m-a", rolle: "leitung", person: "l1" };
    const sitzB = { bestand: "raum-iso", betrieb: 1, mandantId: "m-b", rolle: "leitung", person: "l1" };
    const sitzC = { bestand: "raum-iso", betrieb: 2, mandantId: "m-c", rolle: "leitung", person: "l1" };
    const sitzMismatch = { bestand: "raum-iso", betrieb: 0, mandantId: "m-b", rolle: "leitung", person: "l1" };

    const [rA, rAF9, rB, rC, rMismatch] = await Promise.all([
      dispatcher.ausfuehren({ funktion: "F1", sitzung: sitzA, anfrage: { eingabe: { zeitraum: { von: "2026-12-01", bis: "2026-12-07" } } } }),
      dispatcher.ausfuehren({ funktion: "F9", sitzung: sitzA, anfrage: { eingabe: { fremdtext: ["Hilfe?"] } } }),
      dispatcher.ausfuehren({ funktion: "F1", sitzung: sitzB, anfrage: { eingabe: { zeitraum: { von: "2026-12-01", bis: "2026-12-07" } } } }),
      dispatcher.ausfuehren({ funktion: "F1", sitzung: sitzC, anfrage: { eingabe: { zeitraum: { von: "2026-12-01", bis: "2026-12-07" } } } }),
      dispatcher.ausfuehren({ funktion: "F1", sitzung: sitzMismatch, anfrage: { eingabe: { zeitraum: { von: "2026-12-01", bis: "2026-12-07" } } } }),
    ]);

    expect(rA.grund, JSON.stringify(rA)).toBeUndefined();
    expect(rA).toMatchObject({ ok: true, modus: "gemini_gateway" });
    expect(rAF9).toMatchObject({ ok: false, modus: "fehler", grund: "KI_AUS", ergebnis: null });
    expect(rB).toMatchObject({ ok: false, modus: "fehler", grund: "KI_AUS", ergebnis: null });
    expect(rC).toMatchObject({ ok: false, modus: "fehler", grund: "KI_PAUSIERT", ergebnis: null });
    expect(rMismatch).toMatchObject({ ok: false, modus: "fehler", grund: "KI_PAUSIERT", ergebnis: null });
    expect(fetchFn).toHaveBeenCalledTimes(1);

    // Dynamisches Schließen des Gates sperrt sofort weitere Aufrufe (0 zusätzliche Netzaufrufe).
    vi.stubEnv(GEMINI_ENV_NAMEN.liveSchalter, "aus");
    expect(dispatcher.status().bereit).toBe(false);
    const nachAus = await dispatcher.ausfuehren({
      funktion: "F1",
      sitzung: sitzA,
      anfrage: { eingabe: { zeitraum: { von: "2026-12-01", bis: "2026-12-07" } } },
    });
    expect(nachAus).toMatchObject({ ok: false, modus: "gesperrt", grund: "GATE_GESCHLOSSEN", ergebnis: null });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("setzt §-2-Budget-Deckel strikt je Betrieb durch (keine Querfinanzierung, keine Auto-Nachbuchung)", async () => {
    const fetchFn = vi.fn(async () => geminiAntwort("Dieser Planabschnitt zeigt keine kritischen Abweichungen."));
    vi.stubGlobal("fetch", fetchFn);
    setzeEnv(offenesTestEnv(tempDir));

    const store = getStore({ name: "centric", consistency: "strong" });
    await bestandSchreiben(store, "raum-budget", {
      version: 9,
      mandanten: [
        baueMandant({ id: "m-voll", name: "Betrieb Voll", tarif: "intelligence" }),
        baueMandant({ id: "m-frei", name: "Betrieb Frei", tarif: "plus" }),
        baueMandant({ id: "m-ohne", name: "Betrieb Ohne", mitBuchung: false }),
        baueMandant({ id: "m-unbest", name: "Betrieb Unbest", tarif: "intelligence", zustimmung: null }),
      ],
    }, { durch: "Test" });

    // Betrieb 0 (`raum-budget|0`) hat sein Monatskontingent (1.000 Credits / 8 EUR) ausgeschöpft.
    const laufStore = getStore({ name: "centric-ki-lauf", consistency: "strong" });
    const keyVoll = betriebSchluessel("raum-budget|0");
    await laufStore.setJSON(ROLLUP_SCHLUESSEL, {
      v: 2,
      betriebe: {
        [keyVoll]: { monat: "2026-12", tag: "2026-12-25", crMonat: 1000, crTag: 100, kMonat: 8_000_000 },
      },
      gesamt: { tag: "2026-12-25", cr: 100, kTag: 100_000 },
      gefaltet: [],
    });

    const dispatcher = laufenderKiDispatcher();
    expect(dispatcher).not.toBeNull();
    const anfrage = { eingabe: { zeitraum: { von: "2026-12-01", bis: "2026-12-07" } } };

    const rVoll = await dispatcher.ausfuehren({
      funktion: "F1",
      sitzung: { bestand: "raum-budget", betrieb: 0, mandantId: "m-voll", rolle: "leitung", person: "l1" },
      anfrage,
    });
    expect(rVoll).toMatchObject({ ok: false, modus: "fehler", grund: "KI_KONTINGENT", ergebnis: null });

    const rOhne = await dispatcher.ausfuehren({
      funktion: "F1",
      sitzung: { bestand: "raum-budget", betrieb: 2, mandantId: "m-ohne", rolle: "leitung", person: "l1" },
      anfrage,
    });
    expect(rOhne).toMatchObject({ ok: false, modus: "fehler", grund: "KI_KONTINGENT", ergebnis: null });

    const rUnbest = await dispatcher.ausfuehren({
      funktion: "F1",
      sitzung: { bestand: "raum-budget", betrieb: 3, mandantId: "m-unbest", rolle: "leitung", person: "l1" },
      anfrage,
    });
    expect(rUnbest).toMatchObject({ ok: false, modus: "fehler", grund: "KI_KONTINGENT", ergebnis: null });

    // Betrieb 1 (`m-frei`, plus) bleibt vollständig unabhängig nutzbar.
    const rFrei = await dispatcher.ausfuehren({
      funktion: "F1",
      sitzung: { bestand: "raum-budget", betrieb: 1, mandantId: "m-frei", rolle: "leitung", person: "l1" },
      anfrage,
    });
    expect(rFrei.grund, JSON.stringify(rFrei)).toBeUndefined();
    expect(rFrei).toMatchObject({ ok: true, modus: "gemini_gateway" });
    expect(rFrei.ergebnis.status).toBe("fertig");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("bewahrt Option (a): server.mjs importiert kein gateway/* direkt, hilfe.mjs delegiert an laufenderKiDispatcher()", async () => {
    const serverQuelle = await readFile(path.join(WURZEL, "server.mjs"), "utf8");
    const hilfeQuelle = await readFile(path.join(WURZEL, "server", "funktionen", "hilfe.mjs"), "utf8");
    expect(serverQuelle).not.toMatch(/from\s+["'][^"']*intelligence\/gateway\//);
    expect(serverQuelle).not.toMatch(/anbieter-live|erzeugeGateway/);
    expect(hilfeQuelle).toMatch(/if \(optionen === undefined\) return laufenderKiDispatcher\(\);/);
  });
});
