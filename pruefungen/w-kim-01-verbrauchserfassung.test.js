/* ==========================================================================
   W-KIM-01 — Provider-Call Consumption Ledger, Gemini usageMetadata
   Double-Count Fix, Google Billing Rules, AVV-Grenze & Backup-Allowlist
   ========================================================================== */

import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  KOSTEN_EV_PRAEFIX,
  KOSTEN_MONAT_PRAEFIX,
  KOSTEN_SPERR_RAUM,
  aufrufEreignisPruefen,
  erzeugeVerbrauchSpeicher,
} from "../server/lib/intelligence/monitoring/verbrauch-speicher.mjs";
import { erzeugeHttpTransport, AUFRUF_META_SYMBOL } from "../server/lib/intelligence/transport/http-transport.mjs";
import {
  geminiRegistryAusKatalog,
  erzeugeGeminiKostenrechner,
  GEMINI_PREISFAKTOREN,
} from "../server/lib/intelligence/transport/gemini-katalog.mjs";
import { GEMINI_ENV_NAMEN, geminiLaufzeitStatus } from "../server/lib/intelligence/transport/gemini-status.mjs";
import { erzeugeGeminiLaufzeit } from "../server/lib/intelligence/transport/gemini-laufzeit.mjs";
import { freigabeGate, LIVE_SCHALTER_NAME, LIVE_SCHLUESSEL_NAME } from "../server/lib/intelligence/gateway/anbieter-live.mjs";
import { wirdGesichert } from "../server/lib/schreibhalt.mjs";
import { STORES } from "../werkzeug/ablage-sicherung.mjs";
import { bestand, S, schluesselbundTest, VERSIONEN } from "./intelligence-gateway-fixture.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEST_KEY = "synth-kim01-key-" + "0".repeat(20);
const AN = { prozess: () => "an", laufzeit: () => "an" };

function speicherMem() {
  const m = new Map();
  return {
    m,
    async get(k, opt) {
      if (!m.has(k)) return null;
      const v = m.get(k);
      if (opt && opt.type === "json") return structuredClone(v);
      return structuredClone(v);
    },
    async setJSON(k, v) {
      m.set(k, structuredClone(v));
    },
    async delete(k) {
      m.delete(k);
    },
    async list({ prefix = "" } = {}) {
      const blobs = [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key }));
      return { blobs };
    },
  };
}

const unterSperreDirekt = (_raum, arbeit) => arbeit();

function jsonRes(daten, status = 200) {
  return new Response(JSON.stringify(daten), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function offenesVertexEnv(extra = {}) {
  return {
    [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
    [GEMINI_ENV_NAMEN.schluessel]: TEST_KEY,
    [GEMINI_ENV_NAMEN.endpunkt]: "vertex_gemini",
    [GEMINI_ENV_NAMEN.projekt]: "centric-prod-synth-01",
    [GEMINI_ENV_NAMEN.region]: "europe-west3",
    [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-20",
    [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "100",
    [GEMINI_ENV_NAMEN.eurJeUsd]: "1.0",
    ...extra,
  };
}

function beispielEreignis(override = {}) {
  return {
    v: 1,
    vorgangId: "vrg-001",
    aufrufId: "vrg-001-1",
    mandantId: "m-synth-1",
    betriebHash: "abcdef012345",
    vertragId: "vt-synth-1",
    preisversion: "2026-12-01",
    tarifId: "intelligence",
    zusatzpaketeAnzahl: 0,
    kategorie: "kunde",
    funktionId: "54-F2",
    funktionCode: "F2",
    funktionTitel: "Regel- und Verstoß-Erklärer",
    zeitpunktIso: "2026-12-25T10:15:00.000Z",
    datumBerlin: "2026-12-25",
    abrechnungsMonat: "2026-12",
    anbieter: "google_gemini",
    protokoll: "vertex_gemini",
    modell: "gemini-3.5-flash-lite",
    modellVersion: "gemini-3.5-flash-lite-001",
    stufe: 1,
    verarbeitungsArt: "synchron",
    tokens: {
      eingabeUncached: 900,
      cache: 300,
      toolUse: 50,
      eingabeGesamt: 1250,
      ausgabeKandidaten: 400,
      thinking: 250,
      ausgabeGesamt: 650,
      gesamt: 1900,
    },
    creditsReserviert: 1,
    creditsVerbraucht: 1,
    kostenReserviertMikro: 50_000,
    kostenIstMikro: 2_200,
    kostenQuelle: "anbieter_usage",
    preisKatalogStand: "2026-12-24",
    wechselkursEuroJeUsd: 1.0,
    regionalFaktor: 1.1,
    status: "ok",
    httpStatus: 200,
    finishReason: "STOP",
    antwortzeitMs: 420,
    versuchNr: 1,
    wiederholungen: 0,
    abgleichStatus: "offen",
    ...override,
  };
}

function laufzeitMitSpeicher({ fetchFn, maxWiederholungen = 0, striktZeit = false, envExtra = {}, kategorie = "kunde" }) {
  const store = speicherMem();
  const verbrauch = erzeugeVerbrauchSpeicher({
    store,
    unterSperre: unterSperreDirekt,
    jetzt: () => Date.parse("2026-12-25T10:00:00.000Z"),
  });
  const laufzeit = erzeugeGeminiLaufzeit({
    env: offenesVertexEnv(envExtra),
    ladeBestand: async () => bestand(),
    schluesselbund: schluesselbundTest(),
    audit: { pflicht: () => true, melden: () => true },
    versionen: VERSIONEN,
    tarifFuer: () => "intelligence",
    funktionenFreigegeben: ["F2", "F9"],
    schalter: AN,
    betriebAktiv: () => true,
    senke: async () => {},
    startStand: { betriebe: {}, gesamt: { tag: "2026-12-25", credits: 0, kostenTag: 0 } },
    jetzt: () => Date.parse("2026-12-25T10:00:00.000Z"),
    schlafen: async () => {},
    zeiten: striktZeit
      ? { stufeMs: 80, deadlineMs: 200, maxWiederholungen, minRestMs: 0 }
      : { stufeMs: 5000, deadlineMs: 15000, maxWiederholungen, minRestMs: 0 },
    kategorie,
    aufrufProtokollSenke: (ev) => verbrauch.erfassen(ev),
    aufrufMetaKontext: (sitzung) => ({
      mandantId: sitzung.mandantId || "m-synth-1",
      vertragId: "vt-synth-1",
      preisversion: "2026-12-01",
      tarifId: "intelligence",
      zusatzpaketeAnzahl: 0,
      kategorie,
    }),
    fetchFn,
  });
  return { store, verbrauch, laufzeit };
}

describe("W-KIM-01: Gemini usageMetadata ohne Doppelzählung & Kostenrechner", () => {
  it("rechnet promptTokenCount inkl. cachedContentTokenCount + toolUse + thoughtsTokenCount exakt ohne Doppelzählung", async () => {
    const transport = erzeugeHttpTransport({
      basisUrl: "https://europe-west3-aiplatform.googleapis.com/v1",
      protokoll: "vertex_gemini",
      projekt: "centric-prod-synth-01",
      region: "europe-west3",
      fetchFn: async () => jsonRes({
        modelVersion: "gemini-4-hydrogen-001",
        candidates: [{ content: { parts: [{ text: JSON.stringify({ text: "Vertex OK" }) }] }, finishReason: "STOP" }],
        usageMetadata: {
          promptTokenCount: 1200,
          cachedContentTokenCount: 300,
          toolUsePromptTokenCount: 50,
          candidatesTokenCount: 400,
          thoughtsTokenCount: 250,
          totalTokenCount: 1900,
        },
      }),
    });

    const erg = await transport({
      modell: "gemini-4-hydrogen",
      maxAusgabeTokens: 2000,
      funktion: "F3",
      stufe: 2,
      schemaVersion: "1",
      paket: {},
      schluessel: TEST_KEY,
    });

    expect(erg.status).toBe(200);
    expect(erg.daten.modellVersion).toBe("gemini-4-hydrogen-001");
    expect(erg.daten.finishReason).toBe("STOP");
    expect(erg.daten.promptBlockReason).toBeNull();
    expect(erg.daten.nutzung).toEqual({
      eingabeToken: 1250,
      ausgabeToken: 650,
      eingabeUncached: 900,
      cache: 300,
      toolUse: 50,
      eingabeGesamt: 1250,
      ausgabeKandidaten: 400,
      thinking: 250,
      ausgabeGesamt: 650,
      gesamt: 1900,
    });
    expect(erg[AUFRUF_META_SYMBOL].kostenQuelle).toBe("anbieter_usage");

    const registry = geminiRegistryAusKatalog();
    const rechner = erzeugeGeminiKostenrechner({
      registry,
      ausgabeTokenMax: 8000,
      aufschlag: GEMINI_PREISFAKTOREN.datenresidenzEu.faktor,
      euroJeUsd: 1.0,
    });
    expect(rechner.promptCaching).toBe(false);
    // gemini-4-hydrogen: $1.50/MTok in, $7.50/MTok out, EU 1.10
    const erwartet = Math.ceil(((1250 * 1.50 + 650 * 7.50) * 1.10) - 1e-6); // 7425 µ€
    expect(rechner.kostenIst(2, erg.daten.nutzung)).toBe(erwartet);
    expect(rechner.kostenIst(2, { eingabeToken: 1250, ausgabeToken: 650 })).toBe(erwartet);
    // Batch-API 50 % Rabatt
    expect(rechner.kostenIst(2, { ...erg.daten.nutzung, batch: true })).toBe(Math.ceil((erwartet * 0.5) - 1e-6));
    // Expliziter cacheFaktor
    const rechnerMitCache = erzeugeGeminiKostenrechner({
      registry,
      ausgabeTokenMax: 8000,
      aufschlag: 1.0,
      euroJeUsd: 1.0,
      cacheFaktor: 0.25,
    });
    expect(rechnerMitCache.kostenIst(2, erg.daten.nutzung)).toBe(
      Math.ceil(((900 + 50 + 300 * 0.25) * 1.50 + 650 * 7.50) - 1e-6),
    );
  });

  it("L-02: lehnt Markdown-Codeblöcke ab und erzwingt JSON bei striktJson: true", async () => {
    const fenced = erzeugeHttpTransport({
      basisUrl: "https://generativelanguage.googleapis.com/v1beta",
      protokoll: "gemini_generate",
      fetchFn: async () => jsonRes({
        candidates: [{ content: { parts: [{ text: "```json\n{\"text\":\"ok\"}\n```" }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
      }),
    });
    const rFenced = await fenced({ modell: "gemini-3.5-flash-lite", maxAusgabeTokens: 200, schluessel: TEST_KEY });
    expect(rFenced).toEqual({ status: 422 });

    const strikt = erzeugeHttpTransport({
      basisUrl: "https://generativelanguage.googleapis.com/v1beta",
      protokoll: "gemini_generate",
      striktJson: true,
      fetchFn: async () => jsonRes({
        candidates: [{ content: { parts: [{ text: "Reiner Text ohne JSON" }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
      }),
    });
    const rStrikt = await strikt({ modell: "gemini-3.5-flash-lite", maxAusgabeTokens: 200, schluessel: TEST_KEY });
    expect(rStrikt).toEqual({ status: 422 });
    expect(rStrikt[AUFRUF_META_SYMBOL].tokens.eingabeGesamt).toBe(10);
  });
});

describe("W-KIM-01: Google-Abrechnungsregeln & Retries über Gateway → Verbrauchsspeicher", () => {
  it("Prompt-Block = 0 µ€, 0 Tokens, 0 Credits (nicht_abgerechnet_prompt_block)", async () => {
    const fetchFn = vi.fn(async () => jsonRes({
      modelVersion: "gemini-3.5-flash-lite-001",
      promptFeedback: { blockReason: "SAFETY" },
      candidates: [],
      usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 0 },
    }));
    const { store, laufzeit } = laufzeitMitSpeicher({ fetchFn });
    const res = await laufzeit.gateway.ausfuehren(S.leitung, { funktion: "F2", eingabe: { zeitraum: { von: "2026-12-01", bis: "2026-12-31" } } });
    expect(res.status).toBe("rueckfall");
    const keys = [...store.m.keys()].filter((k) => k.startsWith(KOSTEN_EV_PRAEFIX));
    expect(keys).toHaveLength(1);
    const ev = store.m.get(keys[0]);
    expect(ev.status).toBe("prompt_block");
    expect(ev.kostenQuelle).toBe("nicht_abgerechnet_prompt_block");
    expect(ev.kostenIstMikro).toBe(0);
    expect(ev.creditsVerbraucht).toBe(0);
    expect(ev.tokens.eingabeGesamt).toBe(0);
    expect(ev.tokens.gesamt).toBe(0);
  });

  it("Candidate-SAFETY = Input + Output + Thinking getrackt, Inhalt verworfen, Kundencredits erstattet", async () => {
    const geheimText = "VERBOTENER_INHALTS_MARKER_XYZ";
    const fetchFn = vi.fn(async () => jsonRes({
      modelVersion: "gemini-3.5-flash-lite-001",
      candidates: [{
        content: { parts: [{ text: JSON.stringify({ text: geheimText }) }] },
        finishReason: "SAFETY",
      }],
      usageMetadata: {
        promptTokenCount: 1000,
        cachedContentTokenCount: 200,
        candidatesTokenCount: 150,
        thoughtsTokenCount: 50,
        totalTokenCount: 1200,
      },
    }));
    const { store, laufzeit } = laufzeitMitSpeicher({ fetchFn });
    const res = await laufzeit.gateway.ausfuehren(S.leitung, { funktion: "F2", eingabe: { zeitraum: { von: "2026-12-01", bis: "2026-12-31" } } });
    expect(res.status).toBe("rueckfall");
    const keys = [...store.m.keys()].filter((k) => k.startsWith(KOSTEN_EV_PRAEFIX));
    expect(keys).toHaveLength(1);
    const ev = store.m.get(keys[0]);
    expect(ev.status).toBe("safety_block");
    expect(ev.finishReason).toBe("SAFETY");
    expect(ev.kostenQuelle).toBe("anbieter_usage");
    expect(ev.tokens.eingabeUncached).toBe(800);
    expect(ev.tokens.cache).toBe(200);
    expect(ev.tokens.eingabeGesamt).toBe(1000);
    expect(ev.tokens.ausgabeGesamt).toBe(200);
    expect(ev.creditsVerbraucht).toBe(0);
    // 1000 * 0.30 + 200 * 2.50 = 800 * 1.10 = 880 µ€
    expect(ev.kostenIstMikro).toBe(880);
    expect(JSON.stringify(ev)).not.toContain(geheimText);
  });

  it("HTTP 503 Retry → HTTP 200: 2 Provider-Einträge, 0 µ€ für 503, genau 1x Kundencredit belastet", async () => {
    let aufruf = 0;
    const fetchFn = vi.fn(async () => {
      aufruf += 1;
      if (aufruf === 1) return jsonRes({ error: { message: "transient" } }, 503);
      return jsonRes({
        modelVersion: "gemini-3.5-flash-lite-001",
        candidates: [{
          content: { parts: [{ text: JSON.stringify({ text: "Es liegen keine Fakten vor." }) }] },
          finishReason: "STOP",
        }],
        usageMetadata: {
          promptTokenCount: 1000,
          cachedContentTokenCount: 400,
          candidatesTokenCount: 200,
          thoughtsTokenCount: 100,
          totalTokenCount: 1300,
        },
      });
    });

    const { store, verbrauch, laufzeit } = laufzeitMitSpeicher({ fetchFn, maxWiederholungen: 1 });
    const res = await laufzeit.gateway.ausfuehren(S.leitung, { funktion: "F2", eingabe: { zeitraum: { von: "2026-12-01", bis: "2026-12-31" } } });
    expect(res.status).toBe("fertig");
    expect(fetchFn).toHaveBeenCalledTimes(2);

    const keys = [...store.m.keys()].filter((k) => k.startsWith(KOSTEN_EV_PRAEFIX)).sort();
    expect(keys).toHaveLength(2);
    const e1 = store.m.get(keys[0]);
    const e2 = store.m.get(keys[1]);
    expect(e1.vorgangId).toBe(e2.vorgangId);
    expect(e1.aufrufId).not.toBe(e2.aufrufId);
    expect(e1.versuchNr).toBe(1);
    expect(e1.wiederholungen).toBe(0);
    expect(e1.httpStatus).toBe(503);
    expect(e1.kostenQuelle).toBe("nicht_abgerechnet_fehler");
    expect(e1.kostenIstMikro).toBe(0);
    expect(e1.creditsVerbraucht).toBe(0);

    expect(e2.versuchNr).toBe(2);
    expect(e2.wiederholungen).toBe(1);
    expect(e2.httpStatus).toBe(200);
    expect(e2.kostenQuelle).toBe("anbieter_usage");
    expect(e2.tokens.eingabeUncached).toBe(600);
    expect(e2.tokens.cache).toBe(400);
    expect(e2.tokens.eingabeGesamt).toBe(1000);
    expect(e2.tokens.ausgabeGesamt).toBe(300);
    // (1000 * 0.30 + 300 * 2.50) * 1.10 = 1050 * 1.10 = 1155 µ€
    expect(e2.kostenIstMikro).toBe(1155);
    expect(e2.creditsVerbraucht).toBe(1);
    expect(e2.creditsReserviert).toBe(0);
    expect(e1.creditsReserviert + e2.creditsReserviert).toBe(1);

    const f = await verbrauch.zusammenfassen();
    expect(f.neuGefaltet).toBe(2);
    expect(f.monate["2026-12"].summen.kostenIstMikro).toBe(1155);
    expect(f.monate["2026-12"].summen.creditsVerbraucht).toBe(1);
    expect(f.monate["2026-12"].summen.aufrufe).toBe(2);
  });

  it("HTTP 400 = 0 µ€ (nicht_abgerechnet_fehler) und kein Retry", async () => {
    const fetchFn = vi.fn(async () => jsonRes({ error: { message: "bad request" } }, 400));
    const { store, laufzeit } = laufzeitMitSpeicher({ fetchFn, maxWiederholungen: 2 });
    const res = await laufzeit.gateway.ausfuehren(S.leitung, { funktion: "F2", eingabe: { zeitraum: { von: "2026-12-01", bis: "2026-12-31" } } });
    expect(res.status).toBe("rueckfall");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const keys = [...store.m.keys()].filter((k) => k.startsWith(KOSTEN_EV_PRAEFIX));
    expect(keys).toHaveLength(1);
    const ev = store.m.get(keys[0]);
    expect(ev.httpStatus).toBe(400);
    expect(ev.kostenQuelle).toBe("nicht_abgerechnet_fehler");
    expect(ev.kostenIstMikro).toBe(0);
    expect(ev.creditsVerbraucht).toBe(0);
  });
});

describe("W-KIM-01: Verbrauchsspeicher — Unveränderlichkeit, Idempotenz, Monatswechsel, PII-Sperre", () => {
  it("erfassen ist append-only & idempotent; fremde aufrufId auf gleichem Schlüssel wird abgelehnt", async () => {
    const store = speicherMem();
    const vs = erzeugeVerbrauchSpeicher({ store, unterSperre: unterSperreDirekt });
    const ev = beispielEreignis();

    const r1 = await vs.erfassen(ev);
    expect(r1.duplikat).toBe(false);
    expect(r1.key).toMatch(/^ki:kosten:ev:2026-12:\d{13}-vrg-001-01$/);

    const r2 = await vs.erfassen(ev);
    expect(r2.duplikat).toBe(true);
    expect(r2.key).toBe(r1.key);
    expect(r2.ereignis.kostenIstMikro).toBe(ev.kostenIstMikro);

    const mutiert = beispielEreignis({ kostenIstMikro: ev.kostenIstMikro + 999_999, creditsVerbraucht: ev.creditsVerbraucht + 50 });
    const rMut = await vs.erfassen(mutiert);
    expect(rMut.ok).toBe(true);
    expect(rMut.duplikat).toBe(true);
    expect(rMut.ereignis.kostenIstMikro).toBe(ev.kostenIstMikro);
    expect(rMut.ereignis.creditsVerbraucht).toBe(ev.creditsVerbraucht);
    expect((await store.get(r1.key, { type: "json" })).kostenIstMikro).toBe(ev.kostenIstMikro);

    await expect(vs.erfassen(beispielEreignis({ aufrufId: "vrg-001-ANDERS" }))).rejects.toThrow(/bereits/);
  });

  it("zusammenfassen ist idempotent (kein Doppelzählen) und bewahrt alle historischen Monate dauerhaft", async () => {
    const store = speicherMem();
    const vs = erzeugeVerbrauchSpeicher({ store, unterSperre: unterSperreDirekt });

    await vs.erfassen(beispielEreignis({
      vorgangId: "vrg-nov",
      aufrufId: "vrg-nov-1",
      zeitpunktIso: "2026-11-28T09:00:00.000Z",
      datumBerlin: "2026-11-28",
      abrechnungsMonat: "2026-11",
      kostenIstMikro: 1_500,
    }));
    await vs.erfassen(beispielEreignis({
      vorgangId: "vrg-dez",
      aufrufId: "vrg-dez-1",
      zeitpunktIso: "2026-12-28T09:00:00.000Z",
      datumBerlin: "2026-12-28",
      abrechnungsMonat: "2026-12",
      kategorie: "pilot",
      modell: "gemini-4-hydrogen",
      stufe: 2,
      kostenIstMikro: 5_000,
    }));
    await vs.erfassen(beispielEreignis({
      vorgangId: "vrg-jan",
      aufrufId: "vrg-jan-1",
      zeitpunktIso: "2027-01-02T09:00:00.000Z",
      datumBerlin: "2027-01-02",
      abrechnungsMonat: "2027-01",
      mandantId: "m-synth-2",
      kostenIstMikro: 3_000,
    }));

    const f1 = await vs.zusammenfassen({
      historischeLuecken: { "2026-11": "Vorlauf vor Einführung der Einzelaufruf-Erfassung." },
    });
    expect(f1.neuGefaltet).toBe(3);

    // Doppeltes Falten darf nichts verdoppeln
    const f2 = await vs.zusammenfassen();
    expect(f2.neuGefaltet).toBe(0);
    expect(f2.duplikate).toBe(3);

    // Alle historischen Monate bleiben erhalten
    expect(await vs.verfuegbareMonate()).toEqual(["2026-11", "2026-12", "2027-01"]);
    const nov = await vs.monatLaden("2026-11");
    expect(nov.summen.kostenIstMikro).toBe(1_500);
    expect(nov.historischeLuecken.vorhanden).toBe(true);
    expect(nov.historischeLuecken.hinweise[0]).toContain("Vorlauf");
    expect(store.m.has(`${KOSTEN_MONAT_PRAEFIX}2026-11`)).toBe(true);
    expect(store.m.has(`${KOSTEN_MONAT_PRAEFIX}2026-12`)).toBe(true);
    expect(store.m.has(`${KOSTEN_MONAT_PRAEFIX}2027-01`)).toBe(true);
    expect(KOSTEN_SPERR_RAUM).toBe("@ki-kosten");

    const gesamt = await vs.zeitraumAuswerten({ von: "2026-11", bis: "2027-01" });
    expect(gesamt.summen.aufrufe).toBe(3);
    expect(gesamt.summen.kostenIstMikro).toBe(9_500);
    expect(gesamt.historischeLuecken).toHaveLength(1);

    const pilot = await vs.zeitraumAuswerten({ von: "2026-11", bis: "2027-01", filter: { kategorie: "pilot" } });
    expect(pilot.summen.kostenIstMikro).toBe(5_000);

    const kombi = await vs.zeitraumAuswerten({
      von: "2026-11-01",
      bis: "2027-01-31",
      filter: { mandantId: "m-synth-2", modell: "gemini-3.5-flash-lite" },
    });
    expect(kombi.summen.aufrufe).toBe(1);
    expect(kombi.summen.kostenIstMikro).toBe(3_000);
  });

  it("lehnt Prompts, Antworttexte, Klarnamen, Personen-IDs, Secrets und inkonsistente Tokens fail-closed ab", () => {
    expect(aufrufEreignisPruefen(beispielEreignis()).ok).toBe(true);
    const verboten = [
      ["prompt", { prompt: "Hallo" }],
      ["response", { response: "Welt" }],
      ["antwort", { antwort: "Geheim" }],
      ["personName", { personName: "Max Mustermann" }],
      ["klarnamen", { klarnamen: ["Erika"] }],
      ["personId", { personId: "p-123" }],
      ["apiKey", { apiKey: "abc" }],
      ["fremdtext", { fremdtext: "Benutzereingabe" }],
      ["secret_in_titel", { funktionTitel: ["AIza", "Sy", "1234567890abcdef"].join("") }],
      ["secret_in_modellVersion", { modellVersion: ["sk", "-", "1234567890abcdef"].join("") }],
      ["sk_proj_in_titel", { funktionTitel: ["sk", "-proj-", "FakeKey0123456789abcdef"].join("") }],
      ["sk_ant_in_titel", { funktionTitel: ["sk", "-ant-", "FakeKey0123456789abcdef"].join("") }],
      ["prefixed_sk_in_titel", { funktionTitel: ["FOO_", "sk", "-proj-", "FakeKey0123456789abcdef"].join("") }],
      ["colon_sk_in_titel", { funktionTitel: ["key:", "sk", "-", "0123456789abcdef"].join("") }],
      ["ghp_in_titel", { funktionTitel: ["ghp", "_", "FakeToken0123456789abcdef"].join("") }],
      ["gho_in_titel", { funktionTitel: ["gho", "_", "FakeToken0123456789abcdef"].join("") }],
      ["ghu_in_titel", { funktionTitel: ["ghu", "_", "FakeToken0123456789abcdef"].join("") }],
      ["ghs_in_titel", { funktionTitel: ["ghs", "_", "FakeToken0123456789abcdef"].join("") }],
      ["ghr_in_titel", { funktionTitel: ["ghr", "_", "FakeToken0123456789abcdef"].join("") }],
      ["github_pat_in_titel", { funktionTitel: ["github_pat", "_", "FakeToken0123456789abcdef"].join("") }],
      ["akia_in_titel", { funktionTitel: ["AK", "IA", "0123456789ABCDEF"].join("") }],
      ["asia_in_titel", { funktionTitel: ["AS", "IA", "0123456789ABCDEF"].join("") }],
      ["bearer_b64_in_titel", { funktionTitel: ["Bea", "rer", " ", "abc123def456~+/=-"].join("") }],
      ["bearer_lower_b64_in_titel", { funktionTitel: ["bea", "rer", " ", "abc123def456~+/=-"].join("") }],
      ["pem_in_titel", { funktionTitel: ["-----", "BEGIN ", "RSA ", "PRIVATE ", "KEY-----"].join("") }],
      ["pem_lower_in_titel", { funktionTitel: ["-----", "begin ", "private ", "key-----"].join("") }],
      ["private_key_lower_in_titel", { funktionTitel: ["hinweis ", "private ", "key"].join("") }],
      ["control_lf_in_titel", { funktionTitel: "ok\nzeile2" }],
      ["control_nul_in_titel", { funktionTitel: "ok\0ende" }],
      ["kategorie_unbekannt", { kategorie: "sonstiges" }],
      ["monat_inkonsistent", { abrechnungsMonat: "2026-11" }],
      ["kosten_float", { kostenIstMikro: 12.5 }],
      ["tokens_inkonsistent", { tokens: { ...beispielEreignis().tokens, eingabeGesamt: 9999 } }],
    ];
    for (const [label, extra] of verboten) {
      const r = aufrufEreignisPruefen(beispielEreignis(extra));
      expect(r.ok, label).toBe(false);
    }
    expect(aufrufEreignisPruefen(beispielEreignis({ funktionTitel: "risk-assessment-matrix" })).ok).toBe(true);
    expect(aufrufEreignisPruefen(beispielEreignis({ funktionTitel: "task-beschreibung-neu", modellVersion: "task-beschreibung-neu" })).ok).toBe(true);
  });

  it("filtert Geheimnisse in historischen Lücken-Hinweisen linear O(n) ohne ReDoS und ohne Fehlalarme", async () => {
    const store = speicherMem();
    const vs = erzeugeVerbrauchSpeicher({ store, unterSperre: unterSperreDirekt, jetztIso: () => "2026-12-29T14:00:00Z" });
    const geheimHinweise = [
      ["AIza", "Sy", "0123456789abcdef0123"].join(""),
      ["sk", "-", "0123456789abcdef"].join(""),
      ["ghr", "_", "FakeToken0123456789abcdef"].join(""),
      ["github_pat", "_", "FakeToken0123456789abcdef"].join(""),
      ["AK", "IA", "0123456789ABCDEF"].join(""),
      ["bea", "rer", " ", "abc123def456~+/=-"].join(""),
      ["-----", "begin ", "private ", "key-----"].join(""),
    ];
    const sauberHinweise = [
      "risk-assessment-matrix ausgewertet",
      "task-beschreibung-neu nachgetragen",
    ];
    const advLang = [
      ["Bea", "rer "].join("").repeat(8_000) + "!",
      "a".repeat(50_000) + ["sk", "-"].join(""),
      "ask-".repeat(12_000),
      (["github_pat", "_", "a".repeat(15), " "].join("")).repeat(1_800),
    ];

    const start = performance.now();
    await vs.zusammenfassen({
      monat: "2026-12",
      historischeLuecken: { "2026-12": [...geheimHinweise, ...sauberHinweise, ...advLang] },
    });
    const dauerMs = performance.now() - start;

    const monat = await vs.monatLaden("2026-12");
    expect(monat.historischeLuecken.hinweise).toEqual([
      ...sauberHinweise,
      ...advLang.map((s) => s.trim().slice(0, 160)),
    ]);
    expect(dauerMs).toBeLessThan(1_000);
  });
});

describe("W-KIM-01: AVV-Datum-Untergrenze (L-01), Backup-Allowlist & Strang-C-Importgrenzen", () => {
  it("lehnt implausibel alte AVV-Daten (< 2024-01-01) in anbieter-live und gemini-status ab", () => {
    const jetzt = () => Date.UTC(2026, 11, 25, 12, 0, 0);
    for (const alt of ["1999-01-01", "2020-01-01", "2023-12-31"]) {
      expect(freigabeGate({ freigabe: true, monatsbudget: 50, avv: { status: "bestaetigt", datum: alt } }, jetzt).avv, alt).toBe(false);
      expect(geminiLaufzeitStatus(offenesVertexEnv({ [GEMINI_ENV_NAMEN.avvDatum]: alt }), jetzt).fehlend, alt).toContain("AVV_DATUM_FEHLT");
    }
    expect(freigabeGate({ freigabe: true, monatsbudget: 50, avv: { status: "bestaetigt", datum: "2024-01-01" } }, jetzt).avv).toBe(true);
    expect(geminiLaufzeitStatus(offenesVertexEnv({ [GEMINI_ENV_NAMEN.avvDatum]: "2024-01-01" }), jetzt).bereit).toBe(true);
    expect(LIVE_SCHALTER_NAME).toBe("CENTRIC_KI_ANBIETER_LIVE");
    expect(LIVE_SCHLUESSEL_NAME).toBe("CENTRIC_KI_ANBIETER_SCHLUESSEL");
  });

  it("schreibhalt.mjs und ablage-sicherung.mjs sichern ki:kosten: paritätisch (ohne flüchtige KI-Caches)", () => {
    expect(STORES["centric-ki-lauf"].klasse).toBe("B");
    expect(STORES["centric-ki-lauf"].nur).toContain("ki:kosten:");
    expect(wirdGesichert("centric-ki-lauf", "ki:kosten:ev:2026-12:0000000000001-a-01")).toBe(true);
    expect(wirdGesichert("centric-ki-lauf", "ki:kosten:monat:2026-12")).toBe(true);
    expect(wirdGesichert("centric-ki-lauf", "ki:erg:abc")).toBe(false);
    expect(wirdGesichert("centric-ki-lauf", "ki:ktx:abc")).toBe(false);
    expect(wirdGesichert("centric-ki-lauf", "ki:nacht:erg:abc")).toBe(false);
  });

  it("Strang-C: monitoring/verbrauch-speicher.mjs importiert nichts aus gateway/, anbieter-live, http-transport oder gemini-laufzeit", () => {
    const src = readFileSync(path.join(WURZEL, "server/lib/intelligence/monitoring/verbrauch-speicher.mjs"), "utf8");
    const ohneKommentare = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(ohneKommentare).not.toMatch(/gateway\/|anbieter-live\.mjs|http-transport\.mjs|gemini-laufzeit\.mjs|ablage\.mjs|raumsperre\.mjs/);
    expect(ohneKommentare).not.toMatch(/process\.env|\bfetch\s*\(/);
  });
});
