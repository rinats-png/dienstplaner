/* ==========================================================================
   W18 — KI-CREDITS, KOSTENLIMITS & WIRTSCHAFTLICHKEIT (IDs 53, 54-*, 18.02)

   Prüft die gesamte Reservierungs-, Nachabrechnungs-, Rückbuchungs- und
   Kostenlimit-Kette über `credits-vorgaben.mjs`, `gateway/credits.mjs`,
   `gateway/limits.mjs`, `gateway/zaehlerspeicher.mjs` und
   `transport/gemini-katalog.mjs` — inkl. geschlossener Randfall-Lücken:
     - Verbindliche §-2-Werte (19 €/1000/8 €, 39 €/2500/20 €, 89 €/5000/35 €,
       Zusatzpaket 15 €/500/+4 €) & unverändertes TARIFE_2027 (apiBudget: null)
     - Letzter Credit & exakte 8/20/35/4-€-Budgetgrenzen (fail closed)
     - Parallele Reservierungen ohne Race-Overdraft (Limits & Gateway)
     - Exakte Nachabrechnung über Input-/Output-/Cache-/Thinking-Tokens
     - Vollständige Rückbuchung bei HTTP-, Timeout- & Parse-Fehlern ohne
       doppelte Abbuchung (inkl. Idempotenz & Pre- vs. Post-Transport)
     - Kombi-Rechnung mit Zusatzpaketen (z. B. Plus + 2 Zusatzpakete =
       3.500 Credits / max. 28 €) ohne Monatsübertrag
     - Kein Eviction-Bypass bei `betriebJeStundeCredits`, Sperre einseitiger
       0-Kosten-/0-Credit-Buchungen nach Budget-/Kontingenterschöpfung,
       fail-closed `vorabanzeige`, `ladeStand`, nicht-klonender Store im
       `zaehlerspeicher`, Safe-Integer-Prüfung im Gemini-Kostenrechner
     - Strang-C-Boundary: `gemini-status.mjs` ohne `gateway/`-Imports
   Rein synthetisch, 0 echte Netzaufrufe, 0 echte Schlüssel.
   ========================================================================== */

import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  MIKRO_JE_EURO,
  TARIFE,
  TARIFE_2027,
  ZUSATZPAKET,
  vorabanzeige,
} from "../server/lib/intelligence/credits-vorgaben.mjs";
import * as GW_CREDITS from "../server/lib/intelligence/gateway/credits.mjs";
import { Limits, betriebSchluessel } from "../server/lib/intelligence/gateway/limits.mjs";
import { erzeugeZaehlerSpeicher, ROLLUP_SCHLUESSEL } from "../server/lib/intelligence/gateway/zaehlerspeicher.mjs";
import {
  GEMINI_TARIF_DECKEL_BE02,
  GEMINI_PREISFAKTOREN,
  geminiRegistryAusKatalog,
  erzeugeGeminiKostenrechner,
  pruefeCreditWirtschaftlichkeit,
} from "../server/lib/intelligence/transport/gemini-katalog.mjs";
import { mandantenBudgetGrenzen } from "../server/lib/intelligence/transport/gemini-status.mjs";
import { erzeugeHttpTransport } from "../server/lib/intelligence/transport/http-transport.mjs";
import { erzeugeLiveAnbieter, LIVE_SCHALTER_NAME, LIVE_SCHLUESSEL_NAME } from "../server/lib/intelligence/gateway/anbieter-live.mjs";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { PREISVERSION_1219 } from "../server/lib/preise.mjs";
import { intelligenceGrenzen } from "../server/lib/intelligence-buchung.mjs";
import {
  VERSIONEN,
  ZR,
  bestand,
  S,
  vollQuelle,
  schluesselbundTest,
  registryTest,
  NAMENSPOLITIK_TEST,
  testLimits,
} from "./intelligence-gateway-fixture.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const T0 = Date.UTC(2027, 2, 15, 10, 0, 0); // 2027-03-15T10:00:00Z
const AN = { prozess: () => "an", laufzeit: () => "an" };
const TEST_KEY = "synth-w18-credits-mock-key-0123456789abcd";
const ZU = (datum) => ({ von: "Leitung (synthetisch)", datum });

const envLive = () => ({
  [LIVE_SCHALTER_NAME]: "ja",
  [LIVE_SCHLUESSEL_NAME]: TEST_KEY,
});
const konfigLive = () => ({
  freigabe: true,
  monatsbudget: 100,
  avv: { status: "bestaetigt", datum: "2026-12-01" },
});

function mkMemoryStore({ klonen = true } = {}) {
  const m = new Map();
  let failPrefix = null;
  const norm = (v) => (klonen ? structuredClone(v) : v);
  return {
    m,
    setFail(p) { failPrefix = p; },
    async get(k) {
      if (failPrefix && k.startsWith(failPrefix)) throw new Error("io");
      return m.has(k) ? norm(m.get(k)) : null;
    },
    async setJSON(k, v) { m.set(k, norm(v)); },
    async delete(k) { m.delete(k); },
    async list({ prefix = "" } = {}) {
      return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })) };
    },
  };
}
const ohneSperre = async (_r, fn) => fn();

let seq = 0;
function req(o = {}) {
  return {
    betrieb: "b1",
    person: "p1",
    rolle: "leitung",
    klasse: "B",
    tokens: 200,
    fingerprint: `w18-fp-${++seq}`,
    credits: 1,
    ...o,
  };
}

function gwBauen(o = {}) {
  const ereignisse = [];
  const store = o.store || mkMemoryStore();
  const zaehler = erzeugeZaehlerSpeicher({ store, unterSperre: ohneSperre });
  const uhr = { t: o.startMs ?? T0 };
  const limits = o.limits || testLimits({
    jetzt: () => uhr.t,
    tarifFuer: o.tarifFuer || (() => "intelligence"),
    grenzenFuer: o.grenzenFuer,
    gesamtTagesCredits: 50_000,
    gesamtHartTagesCredits: 100_000,
    gesamtHartTagesKostenMikroEuro: 100 * MIKRO_JE_EURO,
    parallelJeBetrieb: 10,
    tageslimitAnteil: 1,
    personJeStunde: { leitung: 1000, planer: 1000 },
    personJeTag: { leitung: 1000, planer: 1000 },
    gleicheAnfrageJe10Min: 1000,
    senke: zaehler.senke,
    ...(o.limitKonfig || {}),
  });
  const gw = erzeugeGateway({
    anbieter: o.anbieter,
    ladeBestand: () => bestand(),
    schluesselbund: schluesselbundTest(),
    registry: o.registry || registryTest(),
    versionen: VERSIONEN,
    limits,
    audit: erzeugeAudit({ senke: (e) => ereignisse.push(e), jetzt: () => uhr.t }),
    schalter: AN,
    betriebAktiv: () => true,
    funktionenFreigegeben: ["F1", "F2", "F3"],
    faktenquelle: vollQuelle,
    namenspolitik: NAMENSPOLITIK_TEST,
    zeiten: { stufeMs: 5000, deadlineMs: 20_000, maxWiederholungen: 0, minRestMs: 0, ...(o.zeiten || {}) },
    schlafen: () => Promise.resolve(),
    zufallId: () => `W18Auftrag${String(++seq).padStart(7, "0")}`,
    kostenMaxJeStufe: o.kostenMaxJeStufe,
    kostenIst: o.kostenIst,
    ausgabeTokenMax: o.ausgabeTokenMax ?? 8000,
  });
  return { gw, limits, zaehler, store, ereignisse, uhr };
}

describe("W18: Verbindliche Wirtschaftlichkeitswerte & Strang-C-Boundary", () => {
  it("alle Quellen (TARIFE, GW_CREDITS, GEMINI_TARIF_DECKEL_BE02, mandantenBudgetGrenzen) stimmen exakt überein", () => {
    expect(TARIFE).toEqual({
      intelligence: { preisNettoEuro: 19, credits: 1000, budgetMikroEuro: 8 * MIKRO_JE_EURO },
      plus: { preisNettoEuro: 39, credits: 2500, budgetMikroEuro: 20 * MIKRO_JE_EURO },
      max: { preisNettoEuro: 89, credits: 5000, budgetMikroEuro: 35 * MIKRO_JE_EURO },
    });
    expect(GW_CREDITS.TARIFE).toBe(TARIFE);
    expect(ZUSATZPAKET).toMatchObject({
      preisNettoEuro: 15,
      credits: 500,
      budgetErhoehungMikroEuro: 4 * MIKRO_JE_EURO,
      buchbar: false,
    });
    expect(GEMINI_TARIF_DECKEL_BE02.intelligence).toMatchObject({ preisNettoEuro: 19, credits: 1000, budgetMikroEuro: 8 * MIKRO_JE_EURO });
    expect(GEMINI_TARIF_DECKEL_BE02.plus).toMatchObject({ preisNettoEuro: 39, credits: 2500, budgetMikroEuro: 20 * MIKRO_JE_EURO });
    expect(GEMINI_TARIF_DECKEL_BE02.max).toMatchObject({ preisNettoEuro: 89, credits: 5000, budgetMikroEuro: 35 * MIKRO_JE_EURO });
    expect(GEMINI_TARIF_DECKEL_BE02.zusatzpaket).toMatchObject({ preisNettoEuro: 15, credits: 500, budgetErhoehungMikroEuro: 4 * MIKRO_JE_EURO });
    for (const id of ["intelligence", "plus", "max", "zusatzpaket"]) {
      const w = pruefeCreditWirtschaftlichkeit(id, { euResidenz: true, euroJeUsd: 1.0 });
      expect(w.ok, id).toBe(true);
      expect(w.alleStufenDeckenVolleCredits, id).toBe(true);
    }
    /* TARIFE_2027 bleibt unverändert fail-closed (budgetMikroEuro === null). */
    for (const t of Object.values(TARIFE_2027)) {
      expect(t.budgetMikroEuro).toBeNull();
    }
  });

  it("Strang-C-Boundary: gemini-status.mjs enthält keinen Import aus gateway/", () => {
    const src = readFileSync(path.join(WURZEL, "server/lib/intelligence/transport/gemini-status.mjs"), "utf8");
    const ohneKommentare = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(ohneKommentare).not.toMatch(/from\s+["'][^"']*gateway\//);
  });
});

describe("W18: Letzter Credit, harte 8/20/35/4-€-Grenzen & Kombi-Zusatzpakete", () => {
  it("hält 8 €, 20 €, 35 € und 4 €/Zusatzpaket auf den Mikroeuro exakt durch (0 Minusbestand, 0 Fallback)", () => {
    const faelle = [
      { id: "intelligence", z: 0, credits: 1000, budget: 8 * MIKRO_JE_EURO },
      { id: "plus", z: 0, credits: 2500, budget: 20 * MIKRO_JE_EURO },
      { id: "max", z: 0, credits: 5000, budget: 35 * MIKRO_JE_EURO },
      { id: "intelligence", z: 1, credits: 1500, budget: 12 * MIKRO_JE_EURO },
      { id: "plus", z: 2, credits: 3500, budget: 28 * MIKRO_JE_EURO },
      { id: "max", z: 3, credits: 6500, budget: 47 * MIKRO_JE_EURO },
    ];
    for (const f of faelle) {
      const m = {
        id: "m1",
        preisgestaltung: {
          intelligence: {
            tarif: f.id,
            ab: "2027-03",
            zustimmung: ZU("2027-02-20"),
            ...(f.z > 0 ? { zusatzpakete: [{ monat: "2027-03", anzahl: f.z, zustimmung: ZU("2027-03-01") }] } : {}),
          },
        },
      };
      const mg = mandantenBudgetGrenzen({ tarifId: f.id, zusatzpakete: f.z });
      const ig = intelligenceGrenzen(PREISVERSION_1219, m, "2027-03");
      expect(mg).toMatchObject({ credits: f.credits, budgetMikroEuro: f.budget });
      expect(ig).toEqual({ credits: f.credits, budgetMikroEuro: f.budget });

      /* Credit-Grenze: letzter Credit ok, danach hart gesperrt */
      const lCr = new Limits({
        jetzt: () => T0,
        tarifFuer: () => null,
        grenzenFuer: (_b, monat) => intelligenceGrenzen(PREISVERSION_1219, m, monat),
        gesamtTagesCredits: 100_000,
        gesamtHartTagesCredits: 200_000,
        tageslimitAnteil: 1,
        parallelJeBetrieb: 100,
        personJeStunde: { leitung: 10_000 },
        personJeTag: { leitung: 10_000 },
        gleicheAnfrageJe10Min: 10_000,
      });
      const rVor = lCr.reservieren(req({ credits: 1, kostenMaxMikroEuro: 10 }));
      expect(rVor.ok).toBe(true);
      let rest = f.credits - 2;
      while (rest > 0) {
        const chunk = Math.min(1000, rest);
        const r = lCr.reservieren(req({ credits: chunk, kostenMaxMikroEuro: 0 }));
        expect(r.ok).toBe(true);
        lCr.abschliessen(r.beleg, { verbraucht: true });
        rest -= chunk;
      }
      /* Genau der letzte Credit */
      const rLetzt = lCr.reservieren(req({ credits: 1, kostenMaxMikroEuro: 1 }));
      expect(rLetzt.ok).toBe(true);
      expect(lCr.stand("b1").credits.rest).toBe(0);
      /* 1 Credit darüber und auch 0-Credit-kostenpflichtiger Aufruf gesperrt */
      expect(lCr.reservieren(req({ credits: 1, kostenMaxMikroEuro: 0 }))).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "credits" });
      expect(lCr.reservieren(req({ credits: 0, kostenMaxMikroEuro: 1 }))).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "credits" });
      /* Lokale 0/0-Funktion bleibt frei */
      expect(lCr.reservieren(req({ credits: 0, kostenMaxMikroEuro: 0 })).ok).toBe(true);
      expect(lCr.stand("b1").credits.verbraucht).toBe(f.credits);

      /* Budget-Grenze: 1 µ€ unter Limit ok, 1 µ€ darüber hart gesperrt */
      const lBud = new Limits({
        jetzt: () => T0,
        tarifFuer: () => null,
        grenzenFuer: (_b, monat) => intelligenceGrenzen(PREISVERSION_1219, m, monat),
        gesamtTagesCredits: 100_000,
        gesamtHartTagesCredits: 200_000,
        gesamtHartTagesKostenMikroEuro: 100 * MIKRO_JE_EURO,
        tageslimitAnteil: 1,
        parallelJeBetrieb: 100,
        personJeStunde: { leitung: 10_000 },
        personJeTag: { leitung: 10_000 },
        gleicheAnfrageJe10Min: 10_000,
      });
      const rBud = lBud.reservieren(req({ credits: 1, kostenMaxMikroEuro: f.budget - 1 }));
      expect(rBud.ok).toBe(true);
      /* +2 µ€ übersteigt Grenze → abgelehnt */
      expect(lBud.reservieren(req({ credits: 1, kostenMaxMikroEuro: 2 }))).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "budget" });
      /* +1 µ€ trifft genau 100 % → ok */
      expect(lBud.reservieren(req({ credits: 1, kostenMaxMikroEuro: 1 })).ok).toBe(true);
      expect(lBud.stand("b1").budget.restMikroEuro).toBe(0);
      /* Danach sogar credits:1 mit kostenMaxMikroEuro:0 hart gesperrt! */
      expect(lBud.reservieren(req({ credits: 1, kostenMaxMikroEuro: 1 }))).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "budget" });
      expect(lBud.reservieren(req({ credits: 1, kostenMaxMikroEuro: 0 }))).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "budget" });
      expect(lBud.reservieren(req({ credits: 0, kostenMaxMikroEuro: 0 })).ok).toBe(true);
    }
  });

  it("Plus + 2 Zusatzpakete (3.500 Cr / 28 €): Monatswechsel entfernt Zusatzpakete ohne Übertrag", () => {
    const uhr = { t: T0 };
    const m = {
      id: "m-plus",
      preisgestaltung: {
        intelligence: {
          tarif: "plus",
          ab: "2027-03",
          zustimmung: ZU("2027-02-20"),
          zusatzpakete: [{ monat: "2027-03", anzahl: 2, zustimmung: ZU("2027-03-05") }],
        },
      },
    };
    const l = new Limits({
      jetzt: () => uhr.t,
      tarifFuer: () => null,
      grenzenFuer: (_b, monat) => intelligenceGrenzen(PREISVERSION_1219, m, monat),
      gesamtTagesCredits: 100_000,
      gesamtHartTagesCredits: 200_000,
      tageslimitAnteil: 1,
    });
    expect(l.stand("b1").credits.gesamt).toBe(3500);
    expect(l.stand("b1").budget.gesamtMikroEuro).toBe(28 * MIKRO_JE_EURO);
    expect(mandantenBudgetGrenzen({ tarifId: "plus", zusatzpakete: 2 })).toMatchObject({
      preisNettoEuro: 69,
      credits: 3500,
      budgetMikroEuro: 28 * MIKRO_JE_EURO,
      restErloesEuro: 41,
    });
    uhr.t = Date.UTC(2027, 3, 1, 0, 0, 1); // April 2027
    expect(l.stand("b1").credits).toMatchObject({ gesamt: 2500, verbraucht: 0, rest: 2500 });
    expect(l.stand("b1").budget).toMatchObject({ gesamtMikroEuro: 20 * MIKRO_JE_EURO, verbrauchtMikroEuro: 0 });
  });
});

describe("W18: Parallele Reservierungen ohne Race-Overdraft & kein Eskalations-Fallback", () => {
  it("10 parallele Gateway-Aufrufe bei genau 1 Rest-Credit / engem 8-€-Budget: exakt 1 Aufruf erreicht den Anbieter", async () => {
    const anbieterZaehler = vi.fn(async (e) => {
      await new Promise((r) => setTimeout(r, 15));
      return { ausgabe: { text: `Aus den Fakten: ${e.paket.fakten[0].feld}.` }, nutzung: { eingabeToken: 100, ausgabeToken: 50 } };
    });
    const t = gwBauen({
      anbieter: { id: "race", modellOrt: "extern", erzeuge: anbieterZaehler },
      kostenMaxJeStufe: () => 5 * MIKRO_JE_EURO, // 2 parallel = 10 € > 8 € Budget!
      kostenIst: () => 1_000,
    });
    /* 999 Credits bereits verbraucht, 1 Credit übrig */
    const vorabRes = t.limits.reservieren(req({ betrieb: "raum-a|0", credits: 999, kostenMaxMikroEuro: 0 }));
    expect(vorabRes.ok).toBe(true);
    t.limits.abschliessen(vorabRes.beleg, { verbraucht: true });
    await t.limits.dauerhaft(vorabRes.beleg);

    const aufrufe = Array.from({ length: 10 }, (_, i) =>
      t.gw.ausfuehrenDegradiert(
        { ...S.leitung, person: `p-${i}` },
        { funktion: "F2", eingabe: { zeitraum: { von: `2026-11-${String(i + 1).padStart(2, "0")}`, bis: ZR.bis } } },
      ),
    );
    const ergebnisse = await Promise.all(aufrufe);
    expect(ergebnisse.filter((r) => r.status === "fertig")).toHaveLength(1);
    expect(ergebnisse.filter((r) => r.status === "rueckfall" && r.rueckfall.code === "KI_KONTINGENT")).toHaveLength(9);
    expect(anbieterZaehler).toHaveBeenCalledTimes(1);
    expect(t.limits.stand("raum-a|0").credits).toMatchObject({ verbraucht: 1000, rest: 0 });
    expect(t.limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(1_000);
  });

  it("budgetknappe Eskalation (Stufe 1 → 2) bricht fail-closed ab ohne Aufruf der teureren Stufe", async () => {
    const aufgerufeneStufen = [];
    const t = gwBauen({
      anbieter: {
        id: "esk",
        modellOrt: "extern",
        erzeuge: async (e) => {
          aufgerufeneStufen.push(e.stufe);
          return { ausgabe: { text: "Es fehlen 99 Personen." }, nutzung: { eingabeToken: 100, ausgabeToken: 50 } };
        },
      },
      kostenMaxJeStufe: (s) => (s === 1 ? 3 * MIKRO_JE_EURO : 6 * MIKRO_JE_EURO), // 3 + 6 = 9 € > 8 €
      kostenIst: () => 50_000,
    });
    const r = await t.gw.ausfuehren(S.leitung, { funktion: "F2", eingabe: { zeitraum: ZR }, creditsFreigabe: 40 });
    expect(r).toMatchObject({ status: "rueckfall", rueckfall: { code: "KI_KONTINGENT" } });
    expect(aufgerufeneStufen).toEqual([1]); // KEIN Aufruf von Stufe 2 oder 3!
    expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(t.limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(50_000);
  });
});

describe("W18: Exakte Nachabrechnung (Input/Output/Cache/Thinking), Rollup-Persistenz & Rückbuchung", () => {
  it("rechnet tatsächliche Input-, Cache-, Output- und Thinking-Tokens über HTTP-Transport → Gateway → Zählerspeicher ab", async () => {
    const registry = geminiRegistryAusKatalog();
    const rechner = erzeugeGeminiKostenrechner({
      registry,
      ausgabeTokenMax: 8000,
      aufschlag: GEMINI_PREISFAKTOREN.datenresidenzEu.faktor, // 1.10
      euroJeUsd: 1.0,
    });
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({
      candidates: [{
        content: { parts: [{ text: JSON.stringify({ text: "Es liegen keine Fakten vor." }) }] },
        finishReason: "STOP",
      }],
      usageMetadata: {
        promptTokenCount: 1000,
        cachedContentTokenCount: 500, // => 1500 Eingabe-Token ($0.30/MTok)
        candidatesTokenCount: 400,
        thoughtsTokenCount: 200, // => 600 Ausgabe-Token ($2.50/MTok)
      },
    }), { status: 200, headers: { "content-type": "application/json" } }));

    const transport = erzeugeHttpTransport({
      basisUrl: "https://europe-west3-aiplatform.googleapis.com/v1",
      protokoll: "vertex_gemini",
      projekt: "centric-synth-w18",
      region: "europe-west3",
      fetchFn,
    });
    const live = erzeugeLiveAnbieter({ env: envLive(), konfig: konfigLive(), transport });
    const t = gwBauen({
      anbieter: live,
      registry,
      kostenMaxJeStufe: (s) => rechner.kostenMaxJeStufe(s),
      kostenIst: (s, n) => rechner.kostenIst(s, n),
    });
    const erwarteteIstKosten = Math.ceil(((1500 * 0.30 + 600 * 2.50) * 1.10) - 1e-6); // 2145 µ€
    const r = await t.gw.ausfuehren(S.leitung, { funktion: "F2", eingabe: { zeitraum: ZR } });
    expect(r.status).toBe("fertig");
    expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(1);
    expect(t.limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(erwarteteIstKosten);

    await new Promise((res) => setTimeout(res, 20));
    const nachNeustart = await t.zaehler.laden();
    const bKey = betriebSchluessel("raum-a|0");
    expect(nachNeustart.betriebe[bKey]).toMatchObject({
      creditsMonat: 1,
      creditsTag: 1,
      kostenMonat: erwarteteIstKosten,
    });
    expect(nachNeustart.gesamt.kostenTag).toBe(erwarteteIstKosten);
  });

  it("erstattet bei HTTP-400/500, Timeout und Parse-Fehler 100 % Kundencredits ohne doppelte Abbuchung (Pre-Transport erstattet auch Budget)", async () => {
    const szenarien = [
      {
        name: "http-400",
        fetchFn: async () => new Response("bad request", { status: 400 }),
        erwartetCode: "KI_ANBIETER",
      },
      {
        name: "http-500",
        fetchFn: async () => new Response("server error", { status: 500 }),
        erwartetCode: "KI_ANBIETER",
      },
      {
        name: "timeout",
        fetchFn: async () => { throw Object.assign(new Error("timeout"), { name: "TimeoutError" }); },
        erwartetCode: "KI_ZEIT",
      },
      {
        name: "parse-error",
        fetchFn: async () => new Response("{kein-json", { status: 200, headers: { "content-type": "application/json" } }),
        erwartetCode: "KI_ANBIETER",
      },
    ];
    for (const s of szenarien) {
      const transport = erzeugeHttpTransport({
        basisUrl: "https://europe-west3-aiplatform.googleapis.com/v1",
        protokoll: "vertex_gemini",
        projekt: "centric-synth-w18",
        region: "europe-west3",
        fetchFn: s.fetchFn,
      });
      const live = erzeugeLiveAnbieter({ env: envLive(), konfig: konfigLive(), transport });
      const t = gwBauen({
        anbieter: live,
        kostenMaxJeStufe: () => 500_000,
        kostenIst: () => 10_000,
      });
      const r = await t.gw.ausfuehren(S.leitung, { funktion: "F2", eingabe: { zeitraum: ZR } });
      expect(r, s.name).toMatchObject({ status: "rueckfall", rueckfall: { code: s.erwartetCode } });
      expect(t.limits.stand("raum-a|0").credits.verbraucht, s.name).toBe(0);
      expect(t.limits.stand("raum-a|0").budget.verbrauchtMikroEuro, s.name).toBe(500_000);
      expect(t.limits.stand("raum-a|0").laufend, s.name).toBe(0);
    }

    /* Pre-Transport (geschlossenes Live-Gate): 0 Cr UND 0 € */
    const closed = erzeugeLiveAnbieter({ env: {}, konfig: konfigLive(), transport: async () => ({ status: 200 }) });
    const tClosed = gwBauen({ anbieter: closed, kostenMaxJeStufe: () => 500_000, kostenIst: () => 10_000 });
    const rClosed = await tClosed.gw.ausfuehren(S.leitung, { funktion: "F2", eingabe: { zeitraum: ZR } });
    expect(rClosed).toMatchObject({ status: "rueckfall", rueckfall: { code: "KI_NICHT_FREIGEGEBEN" } });
    expect(tClosed.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(tClosed.limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(0);

    /* Doppeltes abschliessen ist strikt idempotent */
    const l = new Limits({ jetzt: () => T0, tarifFuer: () => "intelligence", gesamtTagesCredits: 10_000, gesamtHartTagesCredits: 20_000 });
    const res = l.reservieren(req({ credits: 8, kostenMaxMikroEuro: 300_000 }));
    expect(res.ok).toBe(true);
    l.abschliessen(res.beleg, { verbraucht: false });
    l.abschliessen(res.beleg, { verbraucht: false });
    expect(l.stand("b1")).toMatchObject({ credits: { verbraucht: 0 }, budget: { verbrauchtMikroEuro: 0 }, laufend: 0 });
  });
});

describe("W18: Geschlossene Sicherheits- & Randfall-Lücken", () => {
  it("betriebJeStundeCredits kann NICHT durch 0-Credit- oder rückgebuchte Aufrufe verdrängt werden", () => {
    const l = new Limits({
      jetzt: () => T0,
      tarifFuer: () => "max",
      gesamtTagesCredits: 100_000,
      gesamtHartTagesCredits: 200_000,
      tageslimitAnteil: 1,
      betriebJeStundeCredits: 7,
      parallelJeBetrieb: 1000,
      personJeStunde: { leitung: 10_000 },
      personJeTag: { leitung: 10_000 },
      gleicheAnfrageJe10Min: 10_000,
    });
    const aktiv = l.reservieren(req({ credits: 5, kostenMaxMikroEuro: 100 }));
    expect(aktiv.ok).toBe(true);
    l.abschliessen(aktiv.beleg, { verbraucht: true });
    for (let i = 0; i < 100; i++) {
      const lokal = l.reservieren(req({ credits: 0, kostenMaxMikroEuro: 0 }));
      expect(lokal.ok).toBe(true);
      l.abschliessen(lokal.beleg, { verbraucht: true });
    }
    expect(l.reservieren(req({ credits: 3, kostenMaxMikroEuro: 100 }))).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "betrieb_stunde" });
    expect(l.reservieren(req({ credits: 2, kostenMaxMikroEuro: 100 })).ok).toBe(true);
  });

  it("tagesGrenze nutzt Math.floor konsistent zwischen reservieren() und stand() (z. B. 1000 * 0.2559 = 255)", () => {
    const l = new Limits({
      jetzt: () => T0,
      tarifFuer: () => "intelligence",
      gesamtTagesCredits: 100_000,
      gesamtHartTagesCredits: 200_000,
      tageslimitAnteil: 0.2559,
    });
    expect(l.stand("b1").tagesRest).toBe(255);
    const r = l.reservieren(req({ credits: 255 }));
    expect(r.ok).toBe(true);
    expect(l.stand("b1").tagesRest).toBe(0);
    expect(l.reservieren(req({ credits: 1 }))).toMatchObject({ ok: false, grund: "betrieb_tag" });
    expect(l.reservieren(req({ credits: 0, kostenMaxMikroEuro: 1 }))).toMatchObject({ ok: false, grund: "betrieb_tag" });
  });

  it("vorabanzeige ist fail-closed bei ungültigen/negativen/NaN-Eingaben und erschöpftem Budget", () => {
    expect(vorabanzeige(null)).toMatchObject({ moeglich: false, grund: "eingabe_ungueltig" });
    expect(vorabanzeige({ tarif: "intelligence", verbrauchtCredits: 0, verbrauchtMikroEuro: 0, credits: NaN })).toMatchObject({ moeglich: false, grund: "credits_ungueltig" });
    expect(vorabanzeige({ tarif: "intelligence", verbrauchtCredits: 0, verbrauchtMikroEuro: 0, credits: -1 })).toMatchObject({ moeglich: false, grund: "credits_ungueltig" });
    expect(vorabanzeige({ tarif: "intelligence", verbrauchtCredits: 0, verbrauchtMikroEuro: 0, credits: 1, kostenMaxMikroEuro: NaN })).toMatchObject({ moeglich: false, grund: "kosten_ungueltig" });
    expect(vorabanzeige({ tarif: null, verbrauchtCredits: 0, verbrauchtMikroEuro: 0, credits: 0, kostenMaxMikroEuro: -1 })).toMatchObject({ moeglich: false, grund: "kosten_ungueltig" });
    expect(vorabanzeige({ tarif: "intelligence", verbrauchtCredits: NaN, verbrauchtMikroEuro: 0, credits: 1 })).toMatchObject({ moeglich: false, grund: "credits", warnstufeNach: 100 });
    expect(vorabanzeige({ tarif: "intelligence", verbrauchtCredits: 0, verbrauchtMikroEuro: 8 * MIKRO_JE_EURO, credits: 1, kostenMaxMikroEuro: 0 })).toMatchObject({ moeglich: false, grund: "budget" });
  });

  it("ladeStand lehnt Überschreiben bei kostenTag > 0 sowie Floats/kaputte Daten ab", () => {
    const l1 = new Limits({ jetzt: () => T0, tarifFuer: () => "intelligence", gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000 });
    const r = l1.reservieren(req({ credits: 1, kostenMaxMikroEuro: 100 }));
    l1.abschliessen(r.beleg, { verbraucht: true, nurCreditsZurueck: 1 });
    expect(() => l1.ladeStand({ betriebe: {}, gesamt: { tag: "", credits: 0 } })).toThrow();

    const l2 = new Limits({ jetzt: () => T0, tarifFuer: () => "intelligence", gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000 });
    const B = betriebSchluessel("b1");
    l2.ladeStand({
      betriebe: {
        [B]: { monat: "2027-03", tag: "2027-03-15", creditsMonat: 1.5, creditsTag: 0, kostenMonat: 0 },
      },
      gesamt: { tag: "2027-03-15", credits: 0, kostenTag: 0 },
    });
    expect(l2.stand("b1").credits.verbraucht).toBe(0);
  });

  it("zaehlerspeicher verändert einen nicht-klonenden Store-Rollup bei E/A-Fehler nicht", async () => {
    const store = mkMemoryStore({ klonen: false });
    const B = "abcdef0123456789";
    store.m.set(ROLLUP_SCHLUESSEL, {
      v: 2,
      betriebe: { [B]: { monat: "2027-03", tag: "2027-03-15", crMonat: 10, crTag: 10, kMonat: 1000 } },
      gesamt: { tag: "2027-03-15", cr: 10, kTag: 1000 },
      gefaltet: [],
    });
    const z = erzeugeZaehlerSpeicher({ store, unterSperre: ohneSperre });
    await z.senke({ t: T0, b: B, tag: "2027-03-15", monat: "2027-03", cr: 5, k: 500, n: 1 });
    const origGet = store.get.bind(store);
    let evReads = 0;
    store.get = async (k) => {
      if (k.startsWith("ki:zaehler:ev:")) {
        evReads++;
        if (evReads === 2) throw new Error("io");
      }
      return origGet(k);
    };
    await z.senke({ t: T0 + 1, b: B, tag: "2027-03-15", monat: "2027-03", cr: 7, k: 700, n: 1 });
    await expect(z.zusammenfassen()).rejects.toThrow();
    expect(store.m.get(ROLLUP_SCHLUESSEL).betriebe[B].crMonat).toBe(10);
  });

  it("erzeugeGeminiKostenrechner lehnt unsichere Tokenwerte und unbestätigte Modelle fail-closed ab", async () => {
    const reg = geminiRegistryAusKatalog();
    const rechner = erzeugeGeminiKostenrechner({ registry: reg, ausgabeTokenMax: 8000 });
    expect(rechner.kostenIst(1, { eingabeToken: Number.MAX_SAFE_INTEGER + 1, ausgabeToken: 10 })).toBeNull();

    const unbestaetigt = {
      "test-1": { stufe: 1, eingabeUsdJeMTok: 0.3, ausgabeUsdJeMTok: 2.5, bestaetigt: false, quelle: { preis: "https://ai.google.dev/a", kennung: "https://ai.google.dev/b", abgerufen: "2026-12-24" } },
      "test-2": { stufe: 2, eingabeUsdJeMTok: 1.5, ausgabeUsdJeMTok: 7.5, bestaetigt: false, quelle: { preis: "https://ai.google.dev/a", kennung: "https://ai.google.dev/b", abgerufen: "2026-12-24" } },
      "test-3": { stufe: 3, eingabeUsdJeMTok: 4.0, ausgabeUsdJeMTok: 20.0, bestaetigt: false, quelle: { preis: "https://ai.google.dev/a", kennung: "https://ai.google.dev/b", abgerufen: "2026-12-24" } },
    };
    const rUnb = erzeugeGeminiKostenrechner({
      registry: geminiRegistryAusKatalog({ katalog: unbestaetigt, unbestaetigteZulassen: true }),
      katalog: unbestaetigt,
      ausgabeTokenMax: 8000,
    });
    expect(rUnb.kostenMaxJeStufe(1)).toBe(Infinity);

    const anbieter = vi.fn(async () => ({ ausgabe: { text: "soll nie laufen" } }));
    const t = gwBauen({
      anbieter: { id: "unb", modellOrt: "extern", erzeuge: anbieter },
      kostenMaxJeStufe: (s) => rUnb.kostenMaxJeStufe(s),
      kostenIst: (s, n) => rUnb.kostenIst(s, n),
    });
    await expect(t.gw.ausfuehren(S.leitung, { funktion: "F2", eingabe: { zeitraum: ZR } })).rejects.toMatchObject({ code: "KI_KONTINGENT" });
    expect(anbieter).not.toHaveBeenCalled();
  });
});
