/* ==========================================================================
   W29-11 — Regressionsprüfungen für Intelligence-Fixes (54-F13, 54-F9, 54-F5,
   54-F1, 54-F2, 55-F7A, hilfe/gateway Fehlerprotokoll & Vertex GAP-3)

   Ausschließlich synthetische Daten, 0 € Live-Kosten, 0 Netzaufrufe.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { erzeugeGeminiLaufzeit } from "../server/lib/intelligence/transport/gemini-laufzeit.mjs";
import { erzeugeHttpTransport } from "../server/lib/intelligence/transport/http-transport.mjs";
import { GEMINI_ENV_NAMEN } from "../server/lib/intelligence/transport/gemini-status.mjs";
import { EINGABE_GRENZEN, EINGABE_ZUSCHLAG_TOKEN, eingabeTokenObergrenze } from "../server/lib/intelligence/gateway/limits.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { ausgabePruefen } from "../server/lib/intelligence/gateway/pruefer.mjs";
import { hilfeBeantworten } from "../server/lib/intelligence/hilfe/assistent.mjs";
import { korpusFuerRolle } from "../server/lib/intelligence/hilfe/korpus.mjs";
import { nachrichtenEntwurf } from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";
import { planvorschlagMitDispatcher } from "../server/lib/intelligence/funktionen/planvorschlag-fakten.mjs";
import { BERICHT_RANGFOLGE } from "../server/lib/engine/erfuellungsbericht.mjs";
import { bestand, S, schluesselbundTest, VERSIONEN, NAMENSPOLITIK_TEST } from "./intelligence-gateway-fixture.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const AN = { prozess: () => "an", laufzeit: () => "an" };
const HEUTE = "2026-12-28";
const ZR_DEZ = { von: "2026-12-01", bis: "2026-12-31" };
const SYNTH_KEY = ["synth", "w2911", "test", "key", "0".repeat(16)].join("-");
const SPERR = sperrlisteBilden(bestand().mandanten[0], { raum: "raum-a" });

const qualitaetEnv = (extra = {}) => ({
  [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
  [GEMINI_ENV_NAMEN.schluessel]: SYNTH_KEY,
  [GEMINI_ENV_NAMEN.endpunkt]: "vertex_gemini",
  [GEMINI_ENV_NAMEN.profil]: "qualitaet",
  [GEMINI_ENV_NAMEN.projekt]: "centric-synth-w2911",
  [GEMINI_ENV_NAMEN.region]: "europe-west3",
  [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-20",
  [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "100",
  [GEMINI_ENV_NAMEN.tagesbudgetGesamtEuro]: "10",
  [GEMINI_ENV_NAMEN.fensterBudgetEuro]: "0.50",
  [GEMINI_ENV_NAMEN.eurJeUsd]: "1.0",
  ...extra,
});

function vertexJsonAntwort(text, promptTokens = 1200, candidateTokens = 120, thoughtTokens = 300) {
  return new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: JSON.stringify({ text }) }] }, finishReason: "STOP" }],
    usageMetadata: { promptTokenCount: promptTokens, candidatesTokenCount: candidateTokens, thoughtsTokenCount: thoughtTokens },
  }), { status: 200, headers: { "content-type": "application/json" } });
}

function baueF13Laufzeit({ faktenquelle, fetchFn, envExtra = {}, senke }) {
  const ereignisse = [];
  const runtime = erzeugeGeminiLaufzeit({
    env: qualitaetEnv(envExtra),
    ladeBestand: async () => bestand(),
    schluesselbund: schluesselbundTest(),
    audit: erzeugeAudit({ senke: (e) => ereignisse.push(e), jetzt: () => Date.parse("2026-12-28T10:00:00.000Z") }),
    versionen: VERSIONEN,
    tarifFuer: () => "max",
    betriebAktiv: () => true,
    schalter: AN,
    funktionenFreigegeben: ["F13"],
    faktenquelle,
    senke: senke || (async () => {}),
    startStand: { betriebe: {}, gesamt: { tag: "2026-12-28", credits: 0, kostenTag: 0 } },
    jetzt: () => Date.parse("2026-12-28T10:00:00.000Z"),
    zeiten: { stufeMs: 5000, deadlineMs: 10000, maxWiederholungen: 0, minRestMs: 0 },
    fetchFn,
  });
  return { runtime, ereignisse };
}

describe("54-F13: Konservative Payload-Reservierung <= 0,50 EUR & fail-closed bei Übergröße", () => {
  const f13Fakten = () => [
    { feld: "kennzahl.wert", ref: "f13.stellen_gesamt", wert: 2 },
    { feld: "kennzahl.wert", ref: "f13.stellen_offen", wert: 0 },
    { feld: "kennzahl.wert", ref: "f13.konflikte_gesamt", wert: 0 },
  ];

  it("lässt realistisches F13 unter fensterBudgetEuro=0.50 (EU 1.1x, gemini-4-neon) mit maxOutputTokens=4000 passieren", async () => {
    const fetchBodies = [];
    const fetchFn = vi.fn(async (_url, init) => {
      fetchBodies.push(JSON.parse(String(init.body)));
      return vertexJsonAntwort("Entwurf 2026-12-01 bis 2026-12-31: f13.stellen_gesamt: 2, f13.stellen_offen: 0.");
    });
    const senke = vi.fn(async () => {});
    const { runtime, ereignisse } = baueF13Laufzeit({ faktenquelle: f13Fakten, fetchFn, senke });
    const res = await runtime.gateway.ausfuehren(S.leitung, {
      funktion: "F13",
      eingabe: { zeitraum: ZR_DEZ },
      creditsFreigabe: 40,
    });

    expect(res.status).toBe("fertig");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchBodies[0].generationConfig.maxOutputTokens).toBe(4000);
    // Step 6 reserviert anfrage.eingabe (~8k tok + 4k out = ~0.093 EUR), Step 8 hebt auf paket (~0.095 EUR) an <= 0.50 EUR.
    const reserviertSumme = senke.mock.calls.map(([e]) => e.k).reduce((a, b) => a + b, 0);
    expect(reserviertSumme).toBeGreaterThan(0);
    expect(reserviertSumme).toBeLessThanOrEqual(500_000);
    expect(runtime.kostenfenster.stand().budgetMikroEuro).toBe(500_000);
    expect(runtime.kostenfenster.stand().belegtMikroEuro).toBeLessThanOrEqual(500_000);
    expect(ereignisse.some((e) => e.art === "ki.ende" && e.ergebnis === "ok")).toBe(true);
  });

  it("hebt Reservierung nach Faktenpaket-Bau konservativ an und sperrt fail-closed bei Budgetüberschreitung (0 Calls)", async () => {
    const grossesF13 = () => Array.from({ length: 180 }, (_, i) => ({
      feld: "kennzahl.wert",
      ref: `f13.bereich_${String(i).padStart(3, "0")}.summe.auswertung.monat`,
      wert: i,
    }));
    const fetchFn = vi.fn(async () => vertexJsonAntwort("Entwurf 2026-12-01 bis 2026-12-31."));
    const { runtime } = baueF13Laufzeit({
      faktenquelle: grossesF13,
      fetchFn,
      // Tagesbudget 0,10 EUR reicht für anfrage.eingabe (~0,093 EUR), aber nicht für das größere paket (~0,15 EUR).
      envExtra: { [GEMINI_ENV_NAMEN.tagesbudgetGesamtEuro]: "0.10", [GEMINI_ENV_NAMEN.fensterBudgetEuro]: "0.10" },
    });
    const resSpy = vi.spyOn(runtime.limits, "reservieren");

    await expect(runtime.gateway.ausfuehren(S.leitung, {
      funktion: "F13",
      eingabe: { zeitraum: ZR_DEZ },
      creditsFreigabe: 40,
    })).rejects.toMatchObject({ code: "KI_KONTINGENT" });
    expect(resSpy).toHaveBeenCalledTimes(1);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(runtime.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(runtime.limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(0);
  });

  it("lehnt übergroße Eingaben (> fLimit.maxEingabeTokens) und > FAKTEN_MAX fail-closed ab (0 Calls)", async () => {
    const fetchFn = vi.fn();
    const { runtime } = baueF13Laufzeit({ faktenquelle: f13Fakten, fetchFn });
    const resSpy = vi.spyOn(runtime.limits, "reservieren");
    expect(eingabeTokenObergrenze({ zeitraum: ZR_DEZ }) + EINGABE_ZUSCHLAG_TOKEN).toBeLessThan(EINGABE_GRENZEN.gross);

    // Unbekanntes Zusatzfeld in F13 wird bereits vor Reservierung abgelehnt (0 Cr, 0 €, 0 Calls).
    await expect(runtime.gateway.ausfuehren(S.leitung, {
      funktion: "F13",
      eingabe: { zeitraum: ZR_DEZ, extra: "x".repeat(EINGABE_GRENZEN.gross) },
      creditsFreigabe: 40,
    })).rejects.toMatchObject({ code: "KI_EINGABE" });
    expect(resSpy).not.toHaveBeenCalled();

    // > FAKTEN_MAX (500) im F13-Paket wird fail-closed abgelehnt (0 Calls, 0 Cr, 0 €).
    const zuVieleFakten = () => Array.from({ length: 501 }, (_, i) => ({
      feld: "kennzahl.wert",
      ref: `f13.m_${i}`,
      wert: i,
    }));
    const { runtime: rtMax } = baueF13Laufzeit({ faktenquelle: zuVieleFakten, fetchFn });
    await expect(rtMax.gateway.ausfuehren(S.leitung, {
      funktion: "F13",
      eingabe: { zeitraum: ZR_DEZ },
      creditsFreigabe: 40,
    })).rejects.toMatchObject({ code: "KI_EINGABE" });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(rtMax.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(rtMax.limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(0);

    // Direkte Übergröße > fLimit.maxEingabeTokens über F5 (erlaubt fremdtext) -> KI_GROESSE vor Reservierung.
    const ereignisse = [];
    const rtGross = erzeugeGeminiLaufzeit({
      env: qualitaetEnv(),
      ladeBestand: async () => bestand(),
      schluesselbund: schluesselbundTest(),
      audit: erzeugeAudit({ senke: (e) => ereignisse.push(e), jetzt: () => Date.parse("2026-12-28T10:00:00.000Z") }),
      versionen: VERSIONEN,
      tarifFuer: () => "max",
      betriebAktiv: () => true,
      schalter: AN,
      funktionenFreigegeben: ["F5"],
      namenspolitik: NAMENSPOLITIK_TEST,
      faktenquelle: () => [],
      senke: async () => {},
      startStand: { betriebe: {}, gesamt: { tag: "2026-12-28", credits: 0, kostenTag: 0 } },
      jetzt: () => Date.parse("2026-12-28T10:00:00.000Z"),
      zeiten: { stufeMs: 5000, deadlineMs: 10000, maxWiederholungen: 0, minRestMs: 0 },
      fetchFn,
    });
    const resGrossSpy = vi.spyOn(rtGross.limits, "reservieren");
    await expect(rtGross.gateway.ausfuehren(S.leitung, {
      funktion: "F5",
      eingabe: { fremdtext: Array.from({ length: 4 }, () => "x".repeat(3500)) },
    })).rejects.toMatchObject({ code: "KI_GROESSE" });
    expect(resGrossSpy).not.toHaveBeenCalled();
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("54-F9: Neutrale Anfragen mit schwachem modell:false-Treffer im Tail", () => {
  it("lässt neutrale Suche ('Eine Lücke besetzen, Ersatz finden' / 'Ersatz finden') durch, entfernt aber modell:false aus fremdtext", async () => {
    for (const q of ["Eine Lücke besetzen, Ersatz finden", "Ersatz finden"]) {
      const gateway = {
        ausfuehren: vi.fn(async () => ({
          status: "fertig",
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
          ergebnis: { text: "Öffne das Lagebild." },
        })),
      };
      const r = await hilfeBeantworten({ rolle: "leitung", frage: q, modus: "an", gateway, sitzung: S.leitung });
      expect(r.modell.status, q).toBe("fertig");
      expect(gateway.ausfuehren, q).toHaveBeenCalledTimes(1);
      const gesendet = gateway.ausfuehren.mock.calls[0][1].eingabe.fremdtext;
      expect(gesendet.some((b) => b.includes("h-ersatz-luecke")), q).toBe(true);
      expect(gesendet.some((b) => b.includes("h-krankmeldung")), q).toBe(false);
      // Deterministische Hilfe-Treffer bleiben in der Antwort erhalten.
      expect(r.passagen.some((p) => p.id === "h-ersatz-luecke"), q).toBe(true);
    }
  });

  it("hält Gesundheits-, Krankmeldungs- und starke Ausfallfragen weiter strikt gesperrt (0 Gateway-Aufrufe)", async () => {
    const gateway = { ausfuehren: vi.fn() };
    for (const q of [
      "Wie melde ich mich krank?",
      "Krankmeldung erfassen",
      "Ausfall ersetzen",
      "Wie erfasse ich eine Abwesenheit?",
    ]) {
      const r = await hilfeBeantworten({ rolle: "leitung", frage: q, modus: "an", gateway, sitzung: S.leitung });
      expect(r.modell.status, q).toBe("nicht_verfuegbar");
    }
    expect(gateway.ausfuehren).not.toHaveBeenCalled();
  });

  it("stellt sicher, dass 'Der erste Plan Schritt für Schritt' für Leitung keinen modell:false-Treffer erhält", () => {
    const korpus = korpusFuerRolle("leitung");
    expect(korpus.find((d) => d.id === "h-erster-plan")?.modell).toBe(true);
  });
});

describe("54-F5: Deterministisches Entfernen eines mitübersetzten Stichworte-Präfixes", () => {
  const f5Aufruf = async (stichworte, sprache, modellText) => {
    const gateway = {
      ausfuehren: vi.fn(async () => ({
        status: "fertig",
        kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
        ergebnis: { text: modellText },
      })),
    };
    return nachrichtenEntwurf({
      sitzung: S.leitung,
      anfrage: { vorlage: "freitext", stichworte, sprache },
      heute: HEUTE,
      ladeBestand: async () => bestand(),
      schalter: AN,
      funktionenFreigegeben: ["F5"],
      gateway,
    });
  };

  it("entfernt 'Keywords: ' / 'Słowa kluczowe: ' / 'Anahtar kelimeler: ' deterministisch", async () => {
    const en = await f5Aufruf("Bitte Dienstplan pruefen", "en", "Keywords: Please check the duty roster for the coming week.");
    expect(en.entwurf.text).toBe("Please check the duty roster for the coming week.");
    expect(en.modell.status).toBe("fertig");

    const pl = await f5Aufruf("Bitte Dienstplan pruefen", "pl", "Słowa kluczowe: Proszę sprawdzić grafik.");
    expect(pl.entwurf.text).toBe("Proszę sprawdzić grafik.");

    const tr = await f5Aufruf("Bitte Dienstplan pruefen", "tr", "Anahtar kelimeler: Lütfen çizelgeyi kontrol edin.");
    expect(tr.entwurf.text).toBe("Lütfen çizelgeyi kontrol edin.");
  });

  it("lässt echtes 'Keywords: ' in den ursprünglichen Stichworten unangetastet", async () => {
    const en = await f5Aufruf("Keywords: Dienstplan ansehen", "en", "Keywords: Please check the duty roster.");
    expect(en.entwurf.text).toBe("Keywords: Please check the duty roster.");
  });
});

describe("54-F1, 54-F2, 55-F7A: ISO- & deutsche Datums-/Alias-Regressionen im Prüfer", () => {
  it("akzeptiert paketbelegte F1/F2/F7A-Antworten (ISO & DD.MM.YYYY) und sperrt erfundene Daten/Zahlen als P-02", () => {
    const f1Paket = {
      schemaVersion: "1.0",
      funktion: "F1",
      zeitraum: { von: "2026-12-28", bis: "2026-12-28" },
      fakten: [{ feld: "schicht.dienst", art: "kennung", alias: "P_BCDFGHJK", datum: "2026-12-28", wert: "D_BCDFGHJK" }],
    };
    expect(ausgabePruefen({ ausgabe: { text: "Am 2026-12-28 ist P_BCDFGHJK in D_BCDFGHJK eingeteilt." }, paket: f1Paket, sperrliste: SPERR })).toMatchObject({ ok: true });
    expect(ausgabePruefen({ ausgabe: { text: "Am 28.12.2026 ist P_BCDFGHJK in D_BCDFGHJK eingeteilt." }, paket: f1Paket, sperrliste: SPERR })).toMatchObject({ ok: true });
    expect(ausgabePruefen({ ausgabe: { text: "Am 29.12.2026 ist P_BCDFGHJK in D_BCDFGHJK eingeteilt." }, paket: f1Paket, sperrliste: SPERR }).codes).toContain("P-02");

    const f2Paket = {
      schemaVersion: "1.0",
      funktion: "F2",
      zeitraum: { von: "2026-12-28", bis: "2026-12-28" },
      fakten: [{ feld: "kennzahl.wert", art: "zahl", ref: "ruhezeit", wert: 480, einheit: "min", datum: "2026-12-28", alias: "P_BCDFGHJK" }],
    };
    expect(ausgabePruefen({ ausgabe: { text: "Für P_BCDFGHJK am 2026-12-28 beträgt ruhezeit 480 min." }, paket: f2Paket, sperrliste: SPERR })).toMatchObject({ ok: true });
    expect(ausgabePruefen({ ausgabe: { text: "Für P_BCDFGHJK am 28.12.2026 beträgt ruhezeit 480 min." }, paket: f2Paket, sperrliste: SPERR })).toMatchObject({ ok: true });
    expect(ausgabePruefen({ ausgabe: { text: "Für P_BCDFGHJK am 28.12.2026 beträgt ruhezeit 490 min." }, paket: f2Paket, sperrliste: SPERR }).codes).toContain("P-02");

    const f7aPaket = {
      schemaVersion: "1.0",
      funktion: "F7A",
      zeitraum: null,
      fakten: [],
      fremdtext: [{ kapselId: "k0", text: "Spalte 1: Datum 2026-12-28, Dauer 480 min." }],
    };
    expect(ausgabePruefen({ ausgabe: { text: "Am 2026-12-28 beträgt die Dauer 480 min." }, paket: f7aPaket, sperrliste: SPERR })).toMatchObject({ ok: true });
    expect(ausgabePruefen({ ausgabe: { text: "Am 28.12.2026 beträgt die Dauer 480 min." }, paket: f7aPaket, sperrliste: SPERR })).toMatchObject({ ok: true });
    expect(ausgabePruefen({ ausgabe: { text: "Am 29.12.2026 beträgt die Dauer 480 min." }, paket: f7aPaket, sperrliste: SPERR }).codes).toContain("P-02");
  });
});

describe("GAP-3 (http-transport.mjs) & hilfe/gateway.mjs Fehlerprotokollierung", () => {
  it("setzt bei vertex_gemini für Nicht-JSON-API-Keys (AIza/AQ.) x-goog-api-key und bewahrt Bearer für OAuth-/Custom-Header", async () => {
    const gesehene = [];
    const transport = erzeugeHttpTransport({
      basisUrl: "https://europe-west3-aiplatform.googleapis.com/v1",
      protokoll: "vertex_gemini",
      projekt: "centric-synth-w2911",
      region: "europe-west3",
      fetchFn: async (_url, init) => {
        gesehene.push(init.headers);
        return vertexJsonAntwort("OK");
      },
    });
    const base = { modell: "gemini-3.5-flash-lite", maxAusgabeTokens: 256, funktion: "F4", stufe: 1, schemaVersion: "1.0", paket: { funktion: "F4", fakten: [] } };
    const aizaKey = ["AIza", "SynthKey000000000000000000"].join("");
    const aqKey = ["AQ.", "SynthKey000000000000000000"].join("");
    const oauthLike = ["ya29", "synth-oauth-token-000000"].join(".");

    await transport({ ...base, schluessel: aizaKey });
    await transport({ ...base, schluessel: aqKey });
    await transport({ ...base, schluessel: oauthLike });

    expect(gesehene[0]["x-goog-api-key"]).toBe(aizaKey);
    expect(gesehene[0].authorization).toBeUndefined();
    expect(gesehene[1]["x-goog-api-key"]).toBe(aqKey);
    expect(gesehene[1].authorization).toBeUndefined();
    expect(gesehene[2].authorization).toBe(`Bearer ${oauthLike}`);
    expect(gesehene[2]["x-goog-api-key"]).toBeUndefined();

    const customHeaderGesehen = [];
    const tCustom = erzeugeHttpTransport({
      basisUrl: "https://europe-west3-aiplatform.googleapis.com/v1",
      protokoll: "vertex_gemini",
      projekt: "centric-synth-w2911",
      region: "europe-west3",
      authKopf: "X-Custom-Auth",
      fetchFn: async (_url, init) => {
        customHeaderGesehen.push(init.headers);
        return vertexJsonAntwort("OK");
      },
    });
    await tCustom({ ...base, schluessel: aizaKey });
    expect(customHeaderGesehen[0]["x-custom-auth"]).toBe(aizaKey);
    expect(customHeaderGesehen[0]["x-goog-api-key"]).toBeUndefined();
  });

  it("hilfe/gateway.mjs verschluckt verbrauch.erfassen-Fehler nicht mehr stumm", () => {
    const src = readFileSync(path.join(WURZEL, "server/lib/intelligence/hilfe/gateway.mjs"), "utf8");
    expect(src).not.toMatch(/verbrauch\.erfassen\(ereignis\)\.catch\(\(\) => \{\}\)/);
    expect(src).toContain("verbrauch_erfassen_fehler");
  });
});

describe("54-F13 P-06: Neutralisierung gepunkteter Schema-Feldnamen nur bei Allowlist + paket.fakten", () => {
  const poolMandant = {
    ...bestand().mandanten[0],
    einheiten: [{ id: "pool", name: "pool" }],
  };
  const poolSperr = sperrlisteBilden(poolMandant, { raum: "raum-a" });
  const basisPaket = {
    schemaVersion: "1.0",
    funktion: "F13",
    zeitraum: ZR_DEZ,
    fakten: [{ feld: "einheit.pool", art: "wahr", wert: true }],
  };

  it("erlaubt F13-Ausgabe mit 'einheit.pool' bei Einheiten-ID 'pool' ohne P-06-Fehlalarm", () => {
    const r = ausgabePruefen({
      ausgabe: { text: "Hinweis zum Feld einheit.pool im Entwurf." },
      paket: basisPaket,
      sperrliste: poolSperr,
    });
    expect(r.ok).toBe(true);
    expect(r.ergebnis.text).toBe("Hinweis zum Feld einheit.pool im Entwurf.");
  });

  it("blockiert nacktes 'pool' in Prosa weiterhin mit P-06 (KENNUNG_ROH ungeschwächt)", () => {
    const r = ausgabePruefen({
      ausgabe: { text: "Hinweis zum Bereich pool im Entwurf." },
      paket: basisPaket,
      sperrliste: poolSperr,
    });
    expect(r.ok).toBe(false);
    expect(r.codes).toContain("P-06");
  });

  it("blockiert 'einheit.pool_secret', 'einheit.pool-secret' und gepunktete Keys außerhalb FELDNAMEN/paket.fakten", () => {
    const rSuffix = ausgabePruefen({
      ausgabe: { text: "Hinweis zu einheit.pool_secret im Entwurf." },
      paket: basisPaket,
      sperrliste: poolSperr,
    });
    expect(rSuffix.ok).toBe(false);
    expect(rSuffix.codes).toContain("P-02");

    const rBindestrich = ausgabePruefen({
      ausgabe: { text: "Hinweis zu einheit.pool-secret im Entwurf." },
      paket: basisPaket,
      sperrliste: poolSperr,
    });
    expect(rBindestrich.ok).toBe(false);
    expect(rBindestrich.codes).toContain("P-06");

    const rOhneAllowlist = ausgabePruefen({
      ausgabe: { text: "Hinweis zu fremd.pool im Entwurf." },
      paket: { schemaVersion: "1.0", funktion: "F13", zeitraum: ZR_DEZ, fakten: [{ feld: "fremd.pool", art: "wahr", wert: true }] },
      sperrliste: poolSperr,
    });
    expect(rOhneAllowlist.ok).toBe(false);
    expect(rOhneAllowlist.codes).toContain("P-06");

    const rOhneFakt = ausgabePruefen({
      ausgabe: { text: "Hinweis zu einheit.pool im Entwurf." },
      paket: { schemaVersion: "1.0", funktion: "F13", zeitraum: ZR_DEZ, fakten: [] },
      sperrliste: poolSperr,
    });
    expect(rOhneFakt.ok).toBe(false);
    expect(rOhneFakt.codes).toContain("P-06");
  });
});

describe("W29-03G: planvorschlagMitDispatcher nutzt shared schemaFelderNeutralisieren (Unicode-Grenzen, kein Gateway-Import)", () => {
  const ym = "2026-12";
  const kat = (name, extra) => ({ kategorie: name, rang: BERICHT_RANGFOLGE.indexOf(name), ...extra });
  const np = (name, status, extra = {}) => kat(name, { umfang: "vorschlag", bestandGeprueft: false, geprueft: 12, verletzt: 0, status, aussage: "Vorschlag geprüft", ...extra });
  const bericht = {
    ok: true,
    ym,
    startwert: 1,
    massgeblich: { kategorie: "besetzung", status: "offen" },
    erstesProblem: { kategorie: "besetzung", status: "offen" },
    zusammenfassung: {
      eigeneEinteilungen: 12,
      stellen: { gesamt: 20, voll: 18, offen: 2, bedarfOffen: 0 },
      konflikte: { gesamt: 2, gelistet: 2, abgeschnitten: false, mitWegen: 0, wegeUnvollstaendig: 0, ursacheUnvollstaendig: 0 },
    },
    kategorien: [
      np("gesetz", "erfuellt"),
      kat("qualifikation", { stellen: 2, offen: 0, status: "erfuellt" }),
      kat("besetzung", { stellen: 20, voll: 18, offen: 2, bedarf: 20, fehlt: 2, bedarfOffen: 0, status: "offen" }),
      np("muss", "erfuellt", { vorgaben: 2 }),
      np("soll", "erfuellt", { verletzt: 0, vorgaben: 1 }),
      kat("verteilung", { nachgelagert: true, status: "erfuellt", erfuellt: 1, verletzt: 0, nichtBewertbar: 0, vorgaben: [] }),
      kat("wunsch", { status: "erfuellt", vorgaben: [] }),
    ],
    konflikte: [],
  };
  const poolMandant = {
    ...bestand().mandanten[0],
    einheiten: [{ id: "pool", name: "pool" }],
  };
  const sitzung = { rolle: "leitung", person: "lt", bestand: "raum-a", betrieb: 0 };
  const stubDispatcher = (text) => ({
    status: () => ({ bereit: true }),
    ausfuehren: async () => ({
      ok: true,
      modus: "gemini_gateway",
      ergebnis: {
        status: "fertig",
        ergebnis: { text },
        kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
      },
    }),
  });

  it("akzeptiert 'einheit.pool' bei Einheiten-ID 'pool' und erhält den Originaltext", async () => {
    const text = "Feld einheit.pool: f13.stellen_gesamt: 20, f13.stellen_offen: 2.";
    const res = await planvorschlagMitDispatcher({
      sitzung,
      bericht,
      varianten: [],
      rohMandant: poolMandant,
      freigegeben: true,
      dispatcher: stubDispatcher(text),
    });
    expect(res.ok).toBe(true);
    expect(res.zusammenfassung).toMatchObject({ verfuegbar: true, text });
  });

  it("lehnt nacktes 'pool' in Prosa ab (zusammenfassung: null)", async () => {
    const res = await planvorschlagMitDispatcher({
      sitzung,
      bericht,
      varianten: [],
      rohMandant: poolMandant,
      freigegeben: true,
      dispatcher: stubDispatcher("Bereich pool: f13.stellen_gesamt: 20, f13.stellen_offen: 2."),
    });
    expect(res.ok).toBe(true);
    expect(res.zusammenfassung).toBeNull();
  });

  it("lehnt 'einheit.pool-secret' und 'äeinheit.pool' ab (Unicode-Wortgrenze, zusammenfassung: null)", async () => {
    const rBindestrich = await planvorschlagMitDispatcher({
      sitzung,
      bericht,
      varianten: [],
      rohMandant: poolMandant,
      freigegeben: true,
      dispatcher: stubDispatcher("Hinweis einheit.pool-secret: f13.stellen_gesamt: 20, f13.stellen_offen: 2."),
    });
    expect(rBindestrich.ok).toBe(true);
    expect(rBindestrich.zusammenfassung).toBeNull();

    const rUmlaut = await planvorschlagMitDispatcher({
      sitzung,
      bericht,
      varianten: [],
      rohMandant: poolMandant,
      freigegeben: true,
      dispatcher: stubDispatcher("Hinweis äeinheit.pool: f13.stellen_gesamt: 20, f13.stellen_offen: 2."),
    });
    expect(rUmlaut.ok).toBe(true);
    expect(rUmlaut.zusammenfassung).toBeNull();
  });

  it("akzeptiert 'einheit.pool.' am Satzende und vor Leerzeichen, lehnt 'einheit.pool.extra' weiter ab", async () => {
    for (const satz of [
      "f13.stellen_gesamt: 20, f13.stellen_offen: 2 bei einheit.pool.",
      "Feld einheit.pool. Weiter: f13.stellen_gesamt: 20, f13.stellen_offen: 2.",
    ]) {
      const rOk = await planvorschlagMitDispatcher({
        sitzung,
        bericht,
        varianten: [],
        rohMandant: poolMandant,
        freigegeben: true,
        dispatcher: stubDispatcher(satz),
      });
      expect(rOk.ok, satz).toBe(true);
      expect(rOk.zusammenfassung, satz).toMatchObject({ verfuegbar: true, text: satz });
    }
    const rSub = await planvorschlagMitDispatcher({
      sitzung,
      bericht,
      varianten: [],
      rohMandant: poolMandant,
      freigegeben: true,
      dispatcher: stubDispatcher("Hinweis einheit.pool.extra: f13.stellen_gesamt: 20, f13.stellen_offen: 2."),
    });
    expect(rSub.ok).toBe(true);
    expect(rSub.zusammenfassung).toBeNull();
  });
});

describe("W9-C2c: erzeugeGeminiLaufzeit Warnstufen-Default (BE-02/2027 vs. Legacy)", () => {
  it("nutzt WARNSTUFEN_2027 ([75, 90, 100]) als Default und bewahrt explizite Legacy-[70, 90, 100]", () => {
    const { runtime: rtDefault } = baueF13Laufzeit({
      faktenquelle: () => [],
      fetchFn: async () => vertexJsonAntwort("ok"),
    });
    const gesamt = rtDefault.limits.stand("betrieb-a").credits.gesamt;
    expect(gesamt).toBeGreaterThan(0);
    const c70 = Math.round(gesamt * 0.7);
    const c74 = Math.floor(gesamt * 0.74);
    const c75 = Math.ceil(gesamt * 0.75);
    const c90 = Math.ceil(gesamt * 0.9);
    expect(rtDefault.limits.vorab("betrieb-a", c70).warnstufeNach).toBe(0);
    expect(rtDefault.limits.vorab("betrieb-a", c74).warnstufeNach).toBe(0);
    expect(rtDefault.limits.vorab("betrieb-a", c75).warnstufeNach).toBe(75);
    expect(rtDefault.limits.vorab("betrieb-a", c90).warnstufeNach).toBe(90);
    expect(rtDefault.limits.vorab("betrieb-a", gesamt).warnstufeNach).toBe(100);

    const rtLegacy = erzeugeGeminiLaufzeit({
      env: qualitaetEnv(),
      ladeBestand: async () => bestand(),
      schluesselbund: schluesselbundTest(),
      audit: erzeugeAudit({ senke: () => {}, jetzt: () => Date.parse("2026-12-28T10:00:00.000Z") }),
      versionen: VERSIONEN,
      tarifFuer: () => "max",
      betriebAktiv: () => true,
      schalter: AN,
      funktionenFreigegeben: ["F13"],
      faktenquelle: () => [],
      senke: async () => {},
      startStand: { betriebe: {}, gesamt: { tag: "2026-12-28", credits: 0, kostenTag: 0 } },
      warnstufen: [70, 90, 100],
      fetchFn: async () => vertexJsonAntwort("ok"),
      jetzt: () => Date.parse("2026-12-28T10:00:00.000Z"),
      zeiten: { stufeMs: 5000, deadlineMs: 10000, maxWiederholungen: 0, minRestMs: 0 },
      namenspolitik: NAMENSPOLITIK_TEST,
    });
    expect(rtLegacy.limits.vorab("betrieb-a", c70).warnstufeNach).toBe(70);
    expect(rtLegacy.limits.vorab("betrieb-a", c90).warnstufeNach).toBe(90);
    expect(rtLegacy.limits.vorab("betrieb-a", gesamt).warnstufeNach).toBe(100);
  });
});
