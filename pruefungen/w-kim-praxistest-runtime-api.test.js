/* ==========================================================================
   W-KIM PRAXISTEST — RUNTIME-ENFORCEMENT, FENSTER, ADAPTER & BETREIBER-API

   Prüft:
   1. `Limits` (`server/lib/intelligence/gateway/limits.mjs`):
      - Default `null` ohne Verhaltensänderung
      - Konstruktor-Validierung (fail-closed `GatewayFehler`)
      - Praxistest-Mandant erhält erhöhte Tages-/Monatsgrenzen (Standard 20 € / 40 €
        bzw. zurückgegebene Werte) statt regulärer Plattformgrenzen (2 € / 10 €)
      - Prüfung in `reservieren` UND `anheben`
      - Fail-closed bei `ok: false`, fehlendem Grund, Throw, ungültigen Grenzen
      - Reguläre Mandanten und beendete/abgelaufene Testmandanten unterliegen
        ausnahmslos den regulären Grenzen (Auto-Reset)
   2. `erzeugeGeminiLaufzeit` (`server/lib/intelligence/transport/gemini-laufzeit.mjs`):
      - Durchreichen von `deps.praxistestSteuerung` an `Limits`
      - Reguläres `kostenfenster` bleibt auf 0,50 €
      - Separates `praxistestKostenfenster` auf 2,00 € (nur mit Steuerung exponiert)
      - Transport-Routing: aktiver Testmandant (`mandantId` / `betrieb`) → 2,00 €,
        regulärer Mandant / fehlende Kennung / widersprüchliche Kennung /
        Throw / nach Ende → strikt 0,50 €
   3. `ki-kosten-dienst.mjs` (`budgetUeberwachungAuswerten` + `praxistestBudget`):
      - `praxistest` im `qaRaum` strikt `null`
      - Warnungen nur bei aktivem Praxistest oder Hard-Stop:
        `PRAXISTEST_WARN_50`, `PRAXISTEST_WARN_75`, `PRAXISTEST_WARN_90`,
        `PRAXISTEST_HARD_STOP` (40,00 €), `PRAXISTEST_RESERVE_SCHUTZ` (14,75 €)
      - Keine Doppelverrechnung / keine doppelten Warn-Codes
      - Alle 5 Aktionen (`vorbereiten`, `aktivieren`, `phase`, `beenden`, `zuruecksetzen`)
      - Strang-C-Importgrenzen gewahrt
   4. `server/funktionen/ki-kosten.mjs`:
      - `GET /api/betreiber/ki-kosten/uebersicht`: `praxistest` bereinigt,
        `null` im `qaRaum`, fail-safe `null` wenn Modul fehlt
      - `POST /api/betreiber/ki-kosten/praxistest-budget`:
        405, 403 CSRF, 401 unauth/ohne 2FA/veraltet, 403 Rolle/Sonderzugang/QA-Raum,
        415/413/400 (Tiefe, `__proto__`, verbotene Felder, ungültige Aktion,
        fehlende Phase, Geheimnis in `quelle`/`begruendung`),
        403 bei falschem frischen 2FA-Code, 200 für alle 5 Aktionen,
        0 Secrets in Antwort & Audit-Protokoll, 503 bei fehlendem Modul
   ========================================================================== */
// zeit-ok: Reproduzierbare UTC-/Berlin-Zeitschnitte über feste Zeitstempel
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Limits } from "../server/lib/intelligence/gateway/limits.mjs";
import { erzeugeGeminiLaufzeit } from "../server/lib/intelligence/transport/gemini-laufzeit.mjs";
import { erzeugeSchluesselbund } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { MIKRO_JE_EURO } from "../server/lib/intelligence/credits-vorgaben.mjs";
import { NAMENSPOLITIK_TEST } from "./intelligence-gateway-fixture.mjs";
import {
  KI_KOSTEN_BASIS,
  kiKostenBehandeln,
} from "../server/funktionen/ki-kosten.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";
const T0 = Date.UTC(2026, 11, 31, 10, 0, 0);
const T0_MONATS_MITTE = Date.UTC(2026, 11, 20, 10, 0, 0);
const SYNTH_KEY = ["AIza", "SyFakePraxistestKey0123456789abc"].join("");
const SYNTH_SK = ["sk-proj", "-", "FakePraxistestSecret0123456789"].join("");

function ohneKommentare(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

let fpSeq = 0;
const reqBasis = (over = {}) => ({
  betrieb: "reg-01",
  person: "p-1",
  rolle: "leitung",
  klasse: "B",
  tokens: 100,
  fingerprint: `fp-${++fpSeq}`,
  credits: 1,
  kostenMaxMikroEuro: 500_000,
  ...over,
});

function basisGeminiEnv(extra = {}) {
  return {
    CENTRIC_KI_ANBIETER_LIVE: "ja",
    CENTRIC_KI_ANBIETER_SCHLUESSEL: "SYNTH-KEY-PRAXISTEST-RUNTIME-0123456789abcdef",
    CENTRIC_GEMINI_ENDPUNKT: "vertex_gemini",
    CENTRIC_GEMINI_PROJEKT: "synth-projekt-w03b",
    CENTRIC_GEMINI_REGION: "europe-west3",
    CENTRIC_KI_AVV_DATUM: "2026-01-15",
    CENTRIC_KI_MONATSBUDGET_GESAMT: "10",
    CENTRIC_KI_TAGESBUDGET_GESAMT: "2",
    CENTRIC_KI_FENSTER_BUDGET_EURO: "0.50",
    CENTRIC_KI_PROJEKT_OBERGRENZE_EURO: "70",
    CENTRIC_KI_ALIAS_SCHLUESSEL: randomBytes(32).toString("hex"),
    CENTRIC_KI_MAC_SCHLUESSEL: randomBytes(32).toString("hex"),
    ...extra,
  };
}

function mkLaufzeitDeps(env, extra = {}) {
  return {
    env,
    jetzt: () => T0,
    ladeBestand: () => ({ mandanten: [] }),
    schluesselbund: erzeugeSchluesselbund({ env }),
    audit: erzeugeAudit({ senke: () => {}, jetzt: () => T0 }),
    versionen: { engine: "1.0", regelstand: "2026-12", tarifstand: "2026-12" },
    tarifFuer: () => "max",
    senke: () => {},
    startStand: { betriebe: {}, gesamt: { tag: "", credits: 0, kostenTag: 0 } },
    ...extra,
  };
}

function mkAnfrage(pfad, { methode = "GET", body, herkunft = true, extraKopf = {} } = {}) {
  const kopf = { host: WIRT, ...extraKopf };
  if (herkunft) kopf.origin = typeof herkunft === "string" ? herkunft : `http://${WIRT}`;
  if (methode !== "GET" && methode !== "HEAD" && !kopf["content-type"]) kopf["content-type"] = "application/json";
  const init = { method: methode, headers: kopf };
  if (methode !== "GET" && methode !== "HEAD" && body !== undefined) {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
  }
  return new Request(`http://${WIRT}${pfad}`, init);
}

function mkMapStore(entries = []) {
  const daten = new Map(entries);
  return {
    daten,
    async get(k, opts) {
      if (!daten.has(k)) return null;
      const v = daten.get(k);
      return opts?.type === "json" ? structuredClone(v) : structuredClone(v);
    },
    async getMetadata(k) { return daten.has(k) ? { etag: "1", metadata: { stand: 1 } } : null; },
    async getWithMetadata(k) { return daten.has(k) ? { data: structuredClone(daten.get(k)), etag: "1", metadata: { stand: 1 } } : null; },
    async setJSON(k, v) { daten.set(k, structuredClone(v)); },
    async delete(k) { daten.delete(k); },
    async list({ prefix = "" } = {}) {
      return { blobs: [...daten.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })) };
    },
  };
}

function mkApiDeps({ sitzung, ptMod, budgetErgebnis, qaRaum = false, envExtra = {} } = {}) {
  const logs = [];
  const defaultSitzung = {
    rolle: "betreiber",
    person: "op-w03b",
    zweifaktor: true,
    seit: T0 - 60_000,
    demo: false,
    ...(qaRaum ? { bestand: "qa-raum-w03b" } : {}),
  };
  const monitoring = {
    verbrauchSpeicher: {
      verbrauchsUebersichtLesen: vi.fn(async () => ({ monat: "2026-12", aufrufeGesamt: 1, kostenIstMikro: 100_000 })),
    },
    kundenZuordnung: {
      kundenKostenListe: vi.fn(async () => ({ kunden: [] })),
    },
    wirtschaftlichkeit: {
      wirtschaftlichkeitBerechnen: vi.fn(async () => ({ kpis: {} })),
    },
    googleAbgleich: {
      googleAbgleichStatusLesen: vi.fn(async () => ({ googleSynchronisiert: false })),
    },
    guthabenStatus: {
      guthabenStatusLesen: vi.fn(async () => ({ verfuegbarGesichertEuro: 54.75, entwicklungsReserveEuro: 14.75 })),
    },
    budgetUeberwachung: {
      budgetUeberwachungAuswerten: vi.fn(async () => (
        budgetErgebnis !== undefined ? budgetErgebnis : { warnungen: [] }
      )),
    },
    ...(ptMod !== undefined ? { praxistestBudget: ptMod } : {}),
  };
  return {
    logs,
    sitzungStore: mkMapStore(qaRaum ? [["kern:qa-raum-w03b", { version: 9, mandanten: [] }]] : []),
    kiStore: mkMapStore(),
    sitzungPruefen: vi.fn(async () => ({ sitzung: sitzung === undefined ? defaultSitzung : sitzung })),
    sitzungBeendenFn: vi.fn(async () => {}),
    bremseFn: vi.fn(async () => ({ frei: true, wartet: 0 })),
    betreiberFaktorFrischFn: vi.fn(async ({ code }) => (
      code === "123456"
        ? { aktiv: true }
        : { antwort: new Response(JSON.stringify({ fehler: "Zweiter Faktor ungültig." }), { status: 403, headers: { "content-type": "application/json" } }) }
    )),
    unterSperre: async (_r, fn) => fn(),
    jetzt: () => T0,
    env: {
      CENTRIC_KI_MONATSBUDGET_GESAMT: "10",
      CENTRIC_KI_TAGESBUDGET_GESAMT: "2",
      CENTRIC_KI_FENSTER_BUDGET_EURO: "0.50",
      CENTRIC_KI_PROJEKT_OBERGRENZE_EURO: "70",
      CENTRIC_KI_ANBIETER_SCHLUESSEL: SYNTH_KEY,
      ...(qaRaum ? { CENTRIC_QA_MODUS: "1" } : {}),
      ...envExtra,
    },
    protokollFn: async (...args) => { logs.push(args); return true; },
    ...monitoring,
  };
}

afterEach(() => {
  vi.doUnmock("../server/lib/intelligence/monitoring/praxistest-budget.mjs");
  vi.doUnmock("../server/lib/intelligence/gateway/anbieter-live.mjs");
  vi.doUnmock("../server/lib/intelligence/transport/http-transport.mjs");
  vi.resetModules();
});

describe("W03b Limits: praxistestSteuerung (Fail-Closed & Mandanten-Isolation)", () => {
  const basisOpts = (extra = {}) => ({
    jetzt: () => T0,
    tarifFuer: () => "max",
    grenzenFuer: () => ({ credits: 10_000, budgetMikroEuro: 50 * MIKRO_JE_EURO }),
    gesamtTagesCredits: 50_000,
    gesamtHartTagesCredits: 100_000,
    gesamtHartTagesKostenMikroEuro: 2 * MIKRO_JE_EURO,
    gesamtHartMonatsKostenMikroEuro: 10 * MIKRO_JE_EURO,
    parallelJeBetrieb: 100,
    personJeStunde: { leitung: 1000 },
    personJeTag: { leitung: 1000 },
    ...extra,
  });

  it("lässt Default null unverändert und lehnt ungültige Steuerungen fail-closed ab", () => {
    const l = new Limits(basisOpts());
    expect(l.reservieren(reqBasis({ kostenMaxMikroEuro: 2 * MIKRO_JE_EURO })).ok).toBe(true);
    expect(l.reservieren(reqBasis({ kostenMaxMikroEuro: 1 }))).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "gesamt_hart_kosten" });

    for (const bad of [true, "invalid", 123, [], {}, { istTestMandant: () => true }, { pruefeUndGrenzen: () => ({ ok: true }) }]) {
      expect(() => new Limits(basisOpts({ praxistestSteuerung: bad }))).toThrow(/Praxistest-Steuerung/);
    }
  });

  it("gewährt nur aktivem Testmandanten erhöhte Praxistest-Grenzen (Standard 20 €/40 €) und sperrt reguläre weiter bei 2 €/10 €", () => {
    let aktiv = true;
    const pruefeCalls = [];
    const l = new Limits(basisOpts({
      praxistestSteuerung: {
        istTestMandant: (betrieb) => aktiv && betrieb === "pt-01",
        pruefeUndGrenzen: (betrieb, kostenMikro, jetztMs) => {
          pruefeCalls.push({ betrieb, kostenMikro, jetztMs });
          return { ok: true };
        },
      },
    }));

    // Regulärer Mandant scheitert bei > 2 € Tag trotz aktiver Praxistest-Steuerung
    expect(l.reservieren(reqBasis({ betrieb: "reg-01", kostenMaxMikroEuro: 2 * MIKRO_JE_EURO + 1 })))
      .toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "gesamt_hart_kosten" });
    expect(pruefeCalls).toHaveLength(0);

    // Testmandant darf über 2 € bis 20 € Tag (Default) buchen und auch per anheben erweitern
    const r1 = l.reservieren(reqBasis({ betrieb: "pt-01", kostenMaxMikroEuro: 15 * MIKRO_JE_EURO }));
    expect(r1.ok).toBe(true);
    expect(l.anheben(r1.beleg, { credits: 2, kostenMaxMikroEuro: 20 * MIKRO_JE_EURO })).toEqual({ ok: true });
    expect(pruefeCalls).toEqual([
      { betrieb: "pt-01", kostenMikro: 15 * MIKRO_JE_EURO, jetztMs: T0 },
      { betrieb: "pt-01", kostenMikro: 5 * MIKRO_JE_EURO, jetztMs: T0 },
    ]);
    // 20,00 € erreicht -> nächster € scheitert am Praxistest-Tagesdach
    expect(l.reservieren(reqBasis({ betrieb: "pt-01", kostenMaxMikroEuro: 1 })))
      .toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "gesamt_hart_kosten" });
    // Auch lokale 0/0-Funktion bleibt frei
    expect(l.reservieren(reqBasis({ betrieb: "pt-01", credits: 0, kostenMaxMikroEuro: 0 })).ok).toBe(true);

    // Auto-Reset nach Praxistest-Ende: Testmandant fällt sofort auf reguläre 2 €/10 € zurück
    aktiv = false;
    expect(l.reservieren(reqBasis({ betrieb: "pt-01", kostenMaxMikroEuro: 1 })))
      .toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "gesamt_hart_kosten" });
  });

  it("respektiert zurückgegebene Sondergrenzen und prüft Monatsdach sowie alle Fail-Closed-Fehlerpfade", () => {
    const uhr = { t: T0_MONATS_MITTE };
    const lMonat = new Limits(basisOpts({
      jetzt: () => uhr.t,
      praxistestSteuerung: {
        istTestMandant: (b) => b === "pt-02",
        pruefeUndGrenzen: () => ({ ok: true, tagesKostenMikro: 20 * MIKRO_JE_EURO, monatsKostenMikro: 25 * MIKRO_JE_EURO }),
      },
    }));
    const rTag1 = lMonat.reservieren(reqBasis({ betrieb: "pt-02", kostenMaxMikroEuro: 20 * MIKRO_JE_EURO }));
    expect(rTag1.ok).toBe(true);
    lMonat.abschliessen(rTag1.beleg, { verbraucht: true });
    uhr.t += 24 * 3600_000;
    expect(lMonat.reservieren(reqBasis({ betrieb: "pt-02", kostenMaxMikroEuro: 5 * MIKRO_JE_EURO })).ok).toBe(true);
    expect(lMonat.reservieren(reqBasis({ betrieb: "pt-02", kostenMaxMikroEuro: 1 })))
      .toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "gesamt_hart_monat" });

    // ok: false mit eigenem Grund und ohne Grund (Fallback praxistest_hard_stop)
    const lStop = new Limits(basisOpts({
      praxistestSteuerung: {
        istTestMandant: () => true,
        pruefeUndGrenzen: (b) => (b === "reserve" ? { ok: false, grund: "praxistest_reserve_schutz" } : { ok: false }),
      },
    }));
    expect(lStop.reservieren(reqBasis({ betrieb: "reserve" }))).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "praxistest_reserve_schutz" });
    expect(lStop.reservieren(reqBasis({ betrieb: "sonst" }))).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "praxistest_hard_stop" });

    // anheben wird bei gestopptem Praxistest ebenfalls gesperrt
    let stoppen = false;
    const lAnheben = new Limits(basisOpts({
      praxistestSteuerung: {
        istTestMandant: () => true,
        pruefeUndGrenzen: () => (stoppen ? { ok: false, grund: "praxistest_hard_stop" } : { ok: true }),
      },
    }));
    const ra = lAnheben.reservieren(reqBasis({ betrieb: "pt-03", kostenMaxMikroEuro: 100_000 }));
    expect(ra.ok).toBe(true);
    stoppen = true;
    expect(lAnheben.anheben(ra.beleg, { credits: 2, kostenMaxMikroEuro: 200_000 }))
      .toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "praxistest_hard_stop" });

    // Throw in istTestMandant / pruefeUndGrenzen / ungültige Grenzen -> fail-closed
    const lThrow1 = new Limits(basisOpts({
      praxistestSteuerung: {
        istTestMandant: () => { throw new Error("boom"); },
        pruefeUndGrenzen: () => ({ ok: true }),
      },
    }));
    expect(lThrow1.reservieren(reqBasis())).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "praxistest_fehler" });

    const lThrow2 = new Limits(basisOpts({
      praxistestSteuerung: {
        istTestMandant: () => true,
        pruefeUndGrenzen: () => { throw new Error("boom"); },
      },
    }));
    expect(lThrow2.reservieren(reqBasis())).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "praxistest_fehler" });

    const lBadGrenze = new Limits(basisOpts({
      praxistestSteuerung: {
        istTestMandant: () => true,
        pruefeUndGrenzen: () => ({ ok: true, tagesKostenMikro: -5, monatsKostenMikro: 40_000_000 }),
      },
    }));
    expect(lBadGrenze.reservieren(reqBasis())).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "praxistest_grenze_ungueltig" });

    // P3: Obergrenze 70 € (Google-Projektobergrenze) strikt durchsetzen
    const lZuHochTag = new Limits(basisOpts({
      praxistestSteuerung: {
        istTestMandant: () => true,
        pruefeUndGrenzen: () => ({ ok: true, tagesKostenMikro: 70_000_001, monatsKostenMikro: 40_000_000 }),
      },
    }));
    expect(lZuHochTag.reservieren(reqBasis())).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "praxistest_grenze_ungueltig" });

    const lZuHochMonat = new Limits(basisOpts({
      praxistestSteuerung: {
        istTestMandant: () => true,
        pruefeUndGrenzen: () => ({ ok: true, tagesKostenMikro: 20_000_000, monatsKostenMikro: 70_000_001 }),
      },
    }));
    expect(lZuHochMonat.reservieren(reqBasis())).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "praxistest_grenze_ungueltig" });
  });
});

describe("W03b gemini-laufzeit: separates 2,00-€-Praxistest-Fenster & 0,50-€-Standardfenster", () => {
  it("lässt kostenfenster ohne Steuerung unverändert und exponiert praxistestKostenfenster nur mit Steuerung", () => {
    const env = basisGeminiEnv();
    const lzOhne = erzeugeGeminiLaufzeit(mkLaufzeitDeps(env));
    expect(lzOhne.kostenfenster.stand().budgetMikroEuro).toBe(500_000);
    expect("praxistestKostenfenster" in lzOhne).toBe(false);

    const lzMit = erzeugeGeminiLaufzeit(mkLaufzeitDeps(env, {
      praxistestSteuerung: {
        istTestMandant: (b) => b === "pt-live-01",
        pruefeUndGrenzen: () => ({ ok: true }),
      },
    }));
    expect(lzMit.kostenfenster.stand().budgetMikroEuro).toBe(500_000);
    expect(lzMit.praxistestKostenfenster).toBeDefined();
    expect(lzMit.praxistestKostenfenster.stand().budgetMikroEuro).toBe(2_000_000);

    // Steuerung ist an Limits durchgereicht
    const rTest = lzMit.limits.reservieren(reqBasis({ betrieb: "pt-live-01", kostenMaxMikroEuro: 5 * MIKRO_JE_EURO }));
    expect(rTest.ok).toBe(true);
    expect(lzMit.limits.reservieren(reqBasis({ betrieb: "reg-01", kostenMaxMikroEuro: 5 * MIKRO_JE_EURO })))
      .toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "gesamt_hart_kosten" });

    // Ungültige Steuerung scheitert fail-closed beim Erzeugen
    expect(() => erzeugeGeminiLaufzeit(mkLaufzeitDeps(env, { praxistestSteuerung: {} }))).toThrow(/Praxistest-Steuerung/);
  });

  it("routet im Transport-Wrapper aktive Testmandanten (mandantId/betrieb) auf 2,00 € und alle anderen fail-closed auf 0,50 €", async () => {
    let erfassterTransport = null;
    vi.resetModules();
    vi.doMock("../server/lib/intelligence/gateway/anbieter-live.mjs", async () => {
      const orig = await vi.importActual("../server/lib/intelligence/gateway/anbieter-live.mjs");
      return {
        ...orig,
        erzeugeLiveAnbieter: (args) => {
          erfassterTransport = args.transport;
          return orig.erzeugeLiveAnbieter(args);
        },
      };
    });
    const { erzeugeGeminiLaufzeit: erzeugeGemockt } = await import("../server/lib/intelligence/transport/gemini-laufzeit.mjs");
    const { erzeugeSchluesselbund: erzeugeSbNeu } = await import("../server/lib/intelligence/gateway/schluessel.mjs");
    const { erzeugeAudit: erzeugeAuditNeu } = await import("../server/lib/intelligence/gateway/audit.mjs");
    const env = basisGeminiEnv();
    let aktiv = true;
    let werfen = false;
    const fetchFn = vi.fn(async () => ({
      status: 200,
      headers: new Headers({ "content-type": "application/json" }),
      text: async () => JSON.stringify({
        candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ text: "ok" }) }] } }],
        usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20, thoughtsTokenCount: 0 },
      }),
    }));

    const lz = erzeugeGemockt(mkLaufzeitDeps(env, {
      schluesselbund: erzeugeSbNeu({ env }),
      audit: erzeugeAuditNeu({ senke: () => {}, jetzt: () => T0 }),
      fetchFn,
      praxistestSteuerung: {
        istTestMandant: (id) => {
          if (werfen) throw new Error("kaputt");
          return aktiv && (id === "pt-01" || id === "pt-betrieb");
        },
        pruefeUndGrenzen: () => ({ ok: true }),
      },
    }));

    expect(typeof erfassterTransport).toBe("function");
    const modell = lz.registry.F4?.[1]?.modell || "gemini-3.5-flash-lite";
    // Basisaufruf mit großer maxAusgabeTokens (Worst-Case > 0,50 €? -> prüfe über direktes Belegen des regulären Fensters!)
    const regBeleg = lz.kostenfenster.reservieren(490_000);
    expect(regBeleg).not.toBeNull();

    // 1. Regulärer Mandant trifft auf das fast erschöpfte 0,50-€-Fenster -> lokales 429 ohne Netzaufruf!
    const schluessel = env.CENTRIC_KI_ANBIETER_SCHLUESSEL;
    const rReg = await erfassterTransport({ modell, funktion: "F4", stufe: 1, maxAusgabeTokens: 2000, schluessel, mandantId: "reg-01", paket: { a: "x".repeat(12000) } });
    expect(rReg.status).toBe(429);
    expect(fetchFn).toHaveBeenCalledTimes(0);

    // 2. Widersprüchliche Kennungen (beide Richtungen!) -> fail-closed reguläres Fenster!
    const rMix = await erfassterTransport({ modell, funktion: "F4", stufe: 1, maxAusgabeTokens: 2000, schluessel, mandantId: "reg-01", betrieb: "pt-betrieb", paket: { a: "x".repeat(12000) } });
    expect(rMix.status).toBe(429);
    const rMixGespiegelt = await erfassterTransport({ modell, funktion: "F4", stufe: 1, maxAusgabeTokens: 2000, schluessel, mandantId: "pt-01", betrieb: "reg-01", paket: { a: "x".repeat(12000) } });
    expect(rMixGespiegelt.status).toBe(429);
    expect(fetchFn).toHaveBeenCalledTimes(0);

    // 3. Ohne Kennung -> fail-closed reguläres Fenster!
    const rOhne = await erfassterTransport({ modell, funktion: "F4", stufe: 1, maxAusgabeTokens: 2000, schluessel, paket: { a: "x".repeat(12000) } });
    expect(rOhne.status).toBe(429);
    expect(fetchFn).toHaveBeenCalledTimes(0);

    // 4. Aktiver Testmandant über mandantId -> nutzt separates 2,00-€-Fenster!
    const rPt1 = await erfassterTransport({ modell, funktion: "F4", stufe: 1, maxAusgabeTokens: 2000, schluessel, mandantId: "pt-01", paket: { a: "x".repeat(12000) } });
    expect(rPt1.status).toBe(200);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(lz.kostenfenster.stand().belegtMikroEuro).toBe(490_000);
    expect(lz.praxistestKostenfenster.stand().belegtMikroEuro).toBeGreaterThan(0);

    // 5. Aktiver Testmandant über betrieb -> nutzt ebenfalls separates 2,00-€-Fenster!
    const rPt2 = await erfassterTransport({ modell, funktion: "F4", stufe: 1, maxAusgabeTokens: 2000, schluessel, betrieb: "pt-betrieb", paket: { a: "x".repeat(12000) } });
    expect(rPt2.status).toBe(200);
    expect(fetchFn).toHaveBeenCalledTimes(2);

    // 6. Throw in istTestMandant -> fail-closed reguläres 0,50-€-Fenster!
    werfen = true;
    const rErr = await erfassterTransport({ modell, funktion: "F4", stufe: 1, maxAusgabeTokens: 2000, schluessel, mandantId: "pt-01", paket: { a: "x".repeat(12000) } });
    expect(rErr.status).toBe(429);
    expect(fetchFn).toHaveBeenCalledTimes(2);

    // 7. Nach Praxistest-Ende (aktiv = false) -> automatisch zurück auf reguläres 0,50-€-Fenster!
    werfen = false;
    aktiv = false;
    const rEnde = await erfassterTransport({ modell, funktion: "F4", stufe: 1, maxAusgabeTokens: 2000, schluessel, mandantId: "pt-01", paket: { a: "x".repeat(12000) } });
    expect(rEnde.status).toBe(429);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("propagiert Mandantenkontext per AsyncLocalStorage nebenläufig ohne Leak an httpTransport/Google HTTP (inkl. F9 & Auto-Reset)", async () => {
    const geseheneHttpEingaben = [];
    const geseheneFetchAufrufe = [];
    vi.resetModules();
    vi.doMock("../server/lib/intelligence/transport/http-transport.mjs", async () => {
      const orig = await vi.importActual("../server/lib/intelligence/transport/http-transport.mjs");
      return {
        ...orig,
        erzeugeHttpTransport: (opt) => {
          const innen = orig.erzeugeHttpTransport(opt);
          return async (eingabe) => {
            geseheneHttpEingaben.push(eingabe);
            return innen(eingabe);
          };
        },
      };
    });
    const { erzeugeGeminiLaufzeit: erzeugeNeu } = await import("../server/lib/intelligence/transport/gemini-laufzeit.mjs");
    const { erzeugeSchluesselbund: erzeugeSbNeu } = await import("../server/lib/intelligence/gateway/schluessel.mjs");
    const { erzeugeAudit: erzeugeAuditNeu } = await import("../server/lib/intelligence/gateway/audit.mjs");

    const env = basisGeminiEnv();
    let aktiv = true;
    const bestaende = {
      "raum-pt": { version: 1, mandanten: [{ id: "pt-01", name: "Testbetrieb", personen: [{ id: "p-pt", vorname: "Testa", nachname: "Pruefung", rolle: "leitung" }] }] },
      "raum-reg": { version: 1, mandanten: [{ id: "reg-01", name: "Regelbetrieb", personen: [{ id: "p-reg", vorname: "Regula", nachname: "Normal", rolle: "leitung" }] }] },
      "raum-mix": { version: 1, mandanten: [{ id: "reg-01", name: "Falschbetrieb", personen: [{ id: "p-mix", vorname: "Mixa", nachname: "Kontrast", rolle: "leitung" }] }] },
      "raum-mix2": { version: 1, mandanten: [{ id: "pt-01", name: "Spiegelbetrieb", personen: [{ id: "p-mix2", vorname: "Spiegela", nachname: "Kontrast", rolle: "leitung" }] }] },
    };
    const fetchFn = vi.fn(async (url, init) => {
      geseheneFetchAufrufe.push({ url: String(url), headers: init.headers, body: String(init.body) });
      await new Promise((r) => setTimeout(r, 25));
      return {
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        text: async () => JSON.stringify({
          candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ text: "Hilfe ok" }) }] } }],
          usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30, thoughtsTokenCount: 0 },
        }),
      };
    });

    const lz = erzeugeNeu(mkLaufzeitDeps(env, {
      schluesselbund: erzeugeSbNeu({ env }),
      audit: erzeugeAuditNeu({ senke: () => {}, jetzt: () => T0 }),
      ladeBestand: async (raum) => bestaende[raum] || { version: 1, mandanten: [] },
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      betriebAktiv: () => true,
      namenspolitik: NAMENSPOLITIK_TEST,
      funktionenFreigegeben: ["F9"],
      hoechsteStufe: 1,
      fetchFn,
      praxistestSteuerung: {
        istTestMandant: (id) => aktiv && (id === "pt-01" || id === "raum-pt|0" || id === "raum-mix|0"),
        pruefeUndGrenzen: () => ({ ok: true }),
      },
    }));

    // Reguläres 0,50-€-Fenster füllen (1 µ€ frei) -> nur das 2,00-€-Praxistest-Fenster lässt F9 noch durch!
    const regBeleg = lz.kostenfenster.reservieren(499_999);
    expect(regBeleg).not.toBeNull();

    const sTest = { bestand: "raum-pt", betrieb: 0, mandantId: "pt-01", person: "p-pt", rolle: "leitung" };
    const sReg = { bestand: "raum-reg", betrieb: 0, mandantId: "reg-01", person: "p-reg", rolle: "leitung" };
    const sMix = { bestand: "raum-mix", betrieb: 0, mandantId: "reg-01", person: "p-mix", rolle: "leitung" };
    const sMixGespiegelt = { bestand: "raum-mix2", betrieb: 0, mandantId: "pt-01", person: "p-mix2", rolle: "leitung" };
    const f9Anfrage = { funktion: "F9", eingabe: { fremdtext: ["Frage ".repeat(200)] } };

    // Gleichzeitige Ausführung: Testmandant nutzt 2,00 €, Regelmandant & beide Widersprüche bleiben bei 0,50 €!
    const [ergTest, ergReg, ergMix, ergMix2] = await Promise.all([
      lz.gateway.ausfuehren(sTest, f9Anfrage),
      lz.gateway.ausfuehren(sReg, f9Anfrage),
      lz.gateway.ausfuehren(sMix, f9Anfrage),
      lz.gateway.ausfuehren(sMixGespiegelt, f9Anfrage),
    ]);
    expect(ergTest.status).toBe("fertig");
    expect(ergReg.status).toBe("rueckfall");
    expect(ergMix.status).toBe("rueckfall");
    expect(ergMix2.status).toBe("rueckfall");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(lz.kostenfenster.stand().belegtMikroEuro).toBe(499_999);
    expect(lz.praxistestKostenfenster.stand().belegtMikroEuro).toBeGreaterThan(0);

    // Auch über hilfeGateway (erzeugeHilfeEinhaengung) greift der AsyncLocalStorage-Kontext!
    const hilfeTest = await lz.hilfeGateway().ausfuehren(sTest, f9Anfrage);
    const hilfeReg = await lz.hilfeGateway().ausfuehren(sReg, f9Anfrage);
    expect(hilfeTest.status).toBe("fertig");
    expect(hilfeReg.status).toBe("rueckfall");
    expect(fetchFn).toHaveBeenCalledTimes(2);

    // Zero-Leak an httpTransport und Google HTTP (weder mandantId noch betrieb noch betriebKey noch Symbols!)
    expect(geseheneHttpEingaben).toHaveLength(2);
    for (const e of geseheneHttpEingaben) {
      expect(Object.hasOwn(e, "mandantId")).toBe(false);
      expect(Object.hasOwn(e, "betrieb")).toBe(false);
      expect(Object.hasOwn(e, "betriebKey")).toBe(false);
      expect(Object.getOwnPropertySymbols(e)).toHaveLength(0);
    }
    for (const call of geseheneFetchAufrufe) {
      const kombiniert = `${call.url}\n${call.body}`;
      for (const verboten of ["pt-01", "reg-01", "raum-pt", "raum-reg", "raum-mix", "raum-mix2", "mandantId", "betriebKey"]) {
        expect(kombiniert).not.toContain(verboten);
      }
    }

    // Auto-Reset nach Praxistest-Ende: pt-01 fällt sofort zurück auf das erschöpfte 0,50-€-Fenster!
    aktiv = false;
    const nachEnde = await lz.gateway.ausfuehren(sTest, f9Anfrage);
    expect(nachEnde.status).toBe("rueckfall");
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});

describe("W03b ki-kosten-dienst.mjs: budgetUeberwachungAuswerten, Warnungen, praxistestBudget & Strang-C", () => {
  it("hält Strang-C-Importgrenzen in limits.mjs, gemini-laufzeit.mjs, ki-kosten-dienst.mjs und ki-kosten.mjs ein", () => {
    const dienstSrc = readFileSync(path.join(WURZEL, "server/lib/intelligence/monitoring/ki-kosten-dienst.mjs"), "utf8");
    const dienstCode = ohneKommentare(dienstSrc);
    expect(dienstCode).not.toMatch(/gateway\/|anbieter-live\.mjs|http-transport\.mjs|gemini-laufzeit\.mjs|gemini-katalog\.mjs|gemini-status\.mjs/);
    expect(dienstCode).not.toMatch(/process\.env|\bfetch\s*\(|node:fs|node:https?|node:net|node:child_process/);
    expect(dienstCode).toMatch(/from\s+"\.\/praxistest-budget\.mjs"/);
    for (const sym of ["ladePraxistestStatus", "praxistestVorbereiten", "praxistestAktivieren", "praxistestPhaseWechseln", "praxistestAbschliessen"]) {
      expect(dienstCode).toContain(sym);
    }

    const handlerSrc = readFileSync(path.join(WURZEL, "server/funktionen/ki-kosten.mjs"), "utf8");
    expect(ohneKommentare(handlerSrc)).not.toContain(["intelligence", "gateway"].join("/"));
    expect((handlerSrc.match(/import\s*\(/g) || [])).toHaveLength(2);
  });

  it("liefert Praxistest-Status & Warnungen (W03a-Vertrag, 50/75/90/40€/14,75€) ohne Doppelverrechnung, null im qaRaum & Sperrpflicht", async () => {
    let aktuellerStatus = null;
    const ladeMock = vi.fn(async () => aktuellerStatus);
    const vorbMock = vi.fn(async () => ({ ok: true, status: { effektiverStatus: "bereit" } }));
    const aktMock = vi.fn(async (_s, _sp, arg) => ({ ok: true, arg, status: { effektiverStatus: "aktiv" } }));
    const phaseMock = vi.fn(async (_s, _sp, arg) => ({ ok: true, arg, status: { effektiverStatus: "aktiv" } }));
    const abschlussMock = vi.fn(async (_s, _sp, arg) => ({ ok: true, arg, status: { effektiverStatus: arg.status } }));

    vi.resetModules();
    vi.doMock("../server/lib/intelligence/monitoring/praxistest-budget.mjs", () => ({
      ladePraxistestStatus: ladeMock,
      praxistestVorbereiten: vorbMock,
      praxistestAktivieren: aktMock,
      praxistestPhaseWechseln: phaseMock,
      praxistestAbschliessen: abschlussMock,
    }));
    const { erzeugeKiKostenDienst } = await import("../server/lib/intelligence/monitoring/ki-kosten-dienst.mjs");
    const dienst = erzeugeKiKostenDienst();
    const store = mkMapStore();
    const sperre = async (_r, fn) => fn();

    // 1. Inaktiv ohne Hard-Stop -> keine Praxistest-Warnungen
    aktuellerStatus = {
      aktiv: false,
      status: "bereit",
      effektiverStatus: "bereit",
      hardStopErreicht: false,
      gesamtVerbrauchtMikro: 30_000_000,
      gesamtBudgetMikro: 40_000_000,
    };
    const rInaktiv = await dienst.budgetUeberwachung.budgetUeberwachungAuswerten({
      store,
      verbrauch: { aufrufeGesamt: 0, kostenIstMikro: 0, kostenGesamtEuro: 0 },
      kunden: { kunden: [], gesamt: null },
      guthaben: null,
      budgetStatus: { effektivesMonatsBudgetEuro: 10, effektivesTagesBudgetEuro: 2, fensterBudgetEuro: 0.5, projektObergrenzeEuro: 70 },
      jetzt: () => T0,
    });
    expect(rInaktiv.praxistest).toEqual(aktuellerStatus);
    expect(rInaktiv.warnungen.filter((w) => w.originalCode.startsWith("PRAXISTEST_"))).toHaveLength(0);

    // 2. Aktiv + 40,00 € Hard-Stop + 14,75 € Reserve (exakte W03a-Feldnamen) -> alle 5 Warnungen exakt einmal
    aktuellerStatus = {
      aktiv: true,
      status: "hard_stop",
      effektiverStatus: "hard_stop",
      hardStopErreicht: true,
      hardStopGrund: "restreserve_erreicht",
      gesamtVerbrauchtMikro: 40_000_000,
      gesamtBudgetMikro: 40_000_000,
      restPrepaidMikro: 14_750_000,
      erreichteWarnstufen: [50, 75, 90, 90],
      konfig: { geschuetzteRestreserveMikro: 14_750_000 },
    };
    const rAktiv = await dienst.budgetUeberwachung.budgetUeberwachungAuswerten({
      store,
      verbrauch: { aufrufeGesamt: 10, kostenIstMikro: 1_000_000, kostenGesamtEuro: 1 },
      kunden: { kunden: [], gesamt: null },
      guthaben: { verfuegbarGesichertMikro: 54_750_000, entwicklungsReserveEuro: 14.75, quelle: "snapshot" },
      budgetStatus: { effektivesMonatsBudgetEuro: 10, effektivesTagesBudgetEuro: 2, fensterBudgetEuro: 0.5, projektObergrenzeEuro: 70 },
      jetzt: () => T0,
    });
    const ptCodes = rAktiv.warnungen.filter((w) => w.originalCode.startsWith("PRAXISTEST_")).map((w) => w.originalCode);
    expect(ptCodes.sort()).toEqual([
      "PRAXISTEST_HARD_STOP",
      "PRAXISTEST_RESERVE_SCHUTZ",
      "PRAXISTEST_WARN_50",
      "PRAXISTEST_WARN_75",
      "PRAXISTEST_WARN_90",
    ]);
    // Keine Doppelverrechnung in den regulären Ebenen!
    expect(rAktiv.budgetEbenen.find((e) => e.id === "L1").limitEuro).toBe(10);
    expect(rAktiv.budgetEbenen.find((e) => e.id === "L2").limitEuro).toBe(2);
    expect(rAktiv.budgetEbenen.find((e) => e.id === "L1").verbrauchtEuro).toBe(1);

    // 3. qaRaum -> praxistest strikt null und kein Aufruf von ladePraxistestStatus
    const callsVorQa = ladeMock.mock.calls.length;
    const rQa = await dienst.budgetUeberwachung.budgetUeberwachungAuswerten({
      store,
      verbrauch: { aufrufeGesamt: 0, kostenIstMikro: 0, kostenGesamtEuro: 0 },
      kunden: { kunden: [], gesamt: null },
      guthaben: null,
      budgetStatus: { effektivesMonatsBudgetEuro: 10, effektivesTagesBudgetEuro: 2, fensterBudgetEuro: 0.5, projektObergrenzeEuro: 70 },
      qaRaum: "qa-raum-1",
      hauptStore: mkMapStore([["kern:qa-raum-1", { version: 9, mandanten: [] }]]),
      jetzt: () => T0,
    });
    expect(rQa.praxistest).toBeNull();
    expect(ladeMock.mock.calls.length).toBe(callsVorQa);
    expect(await dienst.praxistestBudget.praxistestStatusLesen({ store, qaRaum: "qa-raum-1", jetzt: () => T0 })).toBeNull();

    // 4. P2: Fehlende unterSperre wird fail-closed abgewiesen (kein noOpSperre!)
    await expect(dienst.praxistestBudget.praxistestAktionAusfuehren({
      store, aktion: "aktivieren", eingabe: { laufId: "lauf-1" }, jetzt: () => T0,
    })).rejects.toMatchObject({ status: 503, code: "SPERRE_FEHLT" });

    // 5. Alle 5 Aktionen mit exaktem W03a-3-Argument-Vertrag (jetzt im 3. Objekt, status abgeschlossen/bereit)
    expect((await dienst.praxistestBudget.praxistestAktionAusfuehren({ store, unterSperre: sperre, aktion: "vorbereiten", eingabe: {}, jetzt: () => T0 })).ok).toBe(true);
    const aktErg = await dienst.praxistestBudget.praxistestAktionAusfuehren({
      store, unterSperre: sperre, aktion: "aktivieren",
      eingabe: { laufId: "lauf-1", phase: "erstlauf", erlaubteTestMandanten: ["pt-alpha-01"], maxDauerStunden: 24 },
      jetzt: () => T0,
    });
    expect(typeof aktErg.arg.jetzt).toBe("function");
    expect(aktMock.mock.calls[0]).toHaveLength(3);
    const phErg = await dienst.praxistestBudget.praxistestAktionAusfuehren({
      store, unterSperre: sperre, aktion: "phase", eingabe: { phase: "wiederholung" }, jetzt: () => T0,
    });
    expect(phErg.arg.phase).toBe("wiederholung");
    expect(typeof phErg.arg.jetzt).toBe("function");
    expect(phaseMock.mock.calls[0]).toHaveLength(3);
    const endErg = await dienst.praxistestBudget.praxistestAktionAusfuehren({
      store, unterSperre: sperre, aktion: "beenden", eingabe: { abschlussGrund: "fertig" }, jetzt: () => T0,
    });
    expect(endErg.arg.status).toBe("abgeschlossen");
    expect(endErg.arg.grund).toBe("fertig");
    expect(typeof endErg.arg.jetzt).toBe("function");
    expect(abschlussMock.mock.calls[0]).toHaveLength(3);
    const rstErg = await dienst.praxistestBudget.praxistestAktionAusfuehren({
      store, unterSperre: sperre, aktion: "zuruecksetzen", eingabe: { abschlussGrund: "reset" }, jetzt: () => T0,
    });
    expect(rstErg.arg.status).toBe("bereit");
    expect(rstErg.arg.grund).toBe("reset");
    await expect(dienst.praxistestBudget.praxistestAktionAusfuehren({ store, unterSperre: sperre, aktion: "unbekannt", jetzt: () => T0 })).rejects.toMatchObject({ status: 400 });
  });
});

describe("W03b HTTP-API: GET /uebersicht & POST /praxistest-budget", () => {
  it("liefert praxistest sanitized in GET /uebersicht, null im qaRaum und null fail-safe bei fehlendem Modul", async () => {
    const ptMod = {
      praxistestStatusLesen: vi.fn(async () => ({ aktiv: true, phase: "phase_1", apiKey: SYNTH_KEY, prompt: "GEHEIM", hinweis: `Leck ${SYNTH_SK}` })),
      praxistestAktionAusfuehren: vi.fn(async () => ({ ok: true })),
    };

    const resOk = await kiKostenBehandeln(mkAnfrage(`${KI_KOSTEN_BASIS}/uebersicht`), mkApiDeps({ ptMod }));
    expect(resOk.status).toBe(200);
    const txtOk = await resOk.text();
    expect(txtOk).not.toContain(SYNTH_KEY);
    expect(txtOk).not.toContain(SYNTH_SK);
    expect(txtOk).not.toContain("GEHEIM");
    const jsonOk = JSON.parse(txtOk);
    expect(jsonOk.praxistest).toMatchObject({ aktiv: true, phase: "phase_1", hinweis: "[ENTFERNT]" });

    // QA-Raum: strikt null, kein Aufruf von praxistestStatusLesen
    const ptQa = { praxistestStatusLesen: vi.fn(async () => ({ aktiv: true })) };
    const resQa = await kiKostenBehandeln(
      mkAnfrage(`${KI_KOSTEN_BASIS}/uebersicht`),
      mkApiDeps({ qaRaum: true, ptMod: ptQa, budgetErgebnis: { warnungen: [], praxistest: { aktiv: true } } }),
    );
    expect(resQa.status).toBe(200);
    expect((await resQa.json()).praxistest).toBeNull();
    expect(ptQa.praxistestStatusLesen).not.toHaveBeenCalled();

    // Modul fehlt (null) -> fail-safe null statt 503
    const resNull = await kiKostenBehandeln(mkAnfrage(`${KI_KOSTEN_BASIS}/uebersicht`), mkApiDeps({ ptMod: null }));
    expect(resNull.status).toBe(200);
    expect((await resNull.json()).praxistest).toBeNull();

    // Wiederverwendung von budgetErgebnis.praxistest ohne doppeltes Laden
    const ptReuse = { praxistestStatusLesen: vi.fn(async () => ({ aktiv: false })) };
    const resReuse = await kiKostenBehandeln(
      mkAnfrage(`${KI_KOSTEN_BASIS}/uebersicht`),
      mkApiDeps({ ptMod: ptReuse, budgetErgebnis: { warnungen: [], praxistest: { aktiv: true, phase: "phase_2" } } }),
    );
    expect(resReuse.status).toBe(200);
    expect((await resReuse.json()).praxistest).toEqual({ aktiv: true, phase: "phase_2" });
    expect(ptReuse.praxistestStatusLesen).not.toHaveBeenCalled();
  });

  it("härtet POST /praxistest-budget fail-closed (405/403/401/415/413/400/503) und erlaubt alle 5 Aktionen mit frischer 2FA", async () => {
    const pfad = `${KI_KOSTEN_BASIS}/praxistest-budget`;
    const ptMod = {
      praxistestStatusLesen: vi.fn(async () => null),
      praxistestAktionAusfuehren: vi.fn(async ({ aktion, eingabe }) => ({ ok: true, aktion, eingabe, apiKey: SYNTH_KEY })),
    };

    // 405 GET
    expect((await kiKostenBehandeln(mkAnfrage(pfad, { methode: "GET" }), mkApiDeps({ ptMod }))).status).toBe(405);
    // 403 CSRF
    expect((await kiKostenBehandeln(mkAnfrage(pfad, { methode: "POST", herkunft: "https://evil.example", body: { aktion: "vorbereiten", zweifaktor: "123456" } }), mkApiDeps({ ptMod }))).status).toBe(403);
    // 401 unangemeldet
    expect((await kiKostenBehandeln(mkAnfrage(pfad, { methode: "POST", body: { aktion: "vorbereiten", zweifaktor: "123456" } }), mkApiDeps({ ptMod, sitzung: null }))).status).toBe(401);
    // 401 ohne 2FA in Sitzung (wird beendet)
    const depsNo2fa = mkApiDeps({ ptMod, sitzung: { rolle: "betreiber", person: "op", zweifaktor: false, seit: T0 - 10_000 } });
    expect((await kiKostenBehandeln(mkAnfrage(pfad, { methode: "POST", body: { aktion: "vorbereiten" } }), depsNo2fa)).status).toBe(401);
    expect(depsNo2fa.sitzungBeendenFn).toHaveBeenCalledTimes(1);
    // 403 Nicht-Betreiber / Sonderzugang / QA-Raum
    expect((await kiKostenBehandeln(mkAnfrage(pfad, { methode: "POST", body: { aktion: "vorbereiten", zweifaktor: "123456" } }), mkApiDeps({ ptMod, sitzung: { rolle: "leitung", person: "p", zweifaktor: true, seit: T0 - 10_000 } }))).status).toBe(403);
    expect((await kiKostenBehandeln(mkAnfrage(pfad, { methode: "POST", body: { aktion: "vorbereiten", zweifaktor: "123456" } }), mkApiDeps({ ptMod, sitzung: { rolle: "betreiber", person: "p", zweifaktor: true, seit: T0 - 10_000, support: true } }))).status).toBe(403);
    const resQa = await kiKostenBehandeln(mkAnfrage(pfad, { methode: "POST", body: { aktion: "aktivieren", zweifaktor: "123456" } }), mkApiDeps({ ptMod, qaRaum: true }));
    expect(resQa.status).toBe(403);
    expect((await resQa.json()).code).toBe("QA_RAUM_SCHREIBGESPERRT");
    // 401 Sitzung nicht frisch
    expect((await kiKostenBehandeln(mkAnfrage(pfad, { methode: "POST", body: { aktion: "vorbereiten", zweifaktor: "123456" } }), mkApiDeps({ ptMod, sitzung: { rolle: "betreiber", person: "p", zweifaktor: true, seit: T0 - 21 * 60_000 } }))).status).toBe(401);
    // 415 Content-Type & 413 Byte-Limit (> 8 KB)
    expect((await kiKostenBehandeln(mkAnfrage(pfad, { methode: "POST", extraKopf: { "content-type": "text/plain" }, body: "{}" }), mkApiDeps({ ptMod }))).status).toBe(415);
    expect((await kiKostenBehandeln(mkAnfrage(pfad, { methode: "POST", body: JSON.stringify({ aktion: "vorbereiten", zweifaktor: "123456", pad: "x".repeat(9000) }) }), mkApiDeps({ ptMod }))).status).toBe(413);
    // 400 __proto__ / verbotene Felder
    expect((await kiKostenBehandeln(mkAnfrage(pfad, { methode: "POST", body: '{"__proto__":{"a":1}}' }), mkApiDeps({ ptMod }))).status).toBe(400);
    expect((await kiKostenBehandeln(mkAnfrage(pfad, { methode: "POST", body: { aktion: "vorbereiten", rolle: "betreiber", zweifaktor: "123456" } }), mkApiDeps({ ptMod }))).status).toBe(400);
    // 403 falscher frischer 2FA-Code
    expect((await kiKostenBehandeln(mkAnfrage(pfad, { methode: "POST", body: { aktion: "aktivieren", zweifaktor: "000000" } }), mkApiDeps({ ptMod }))).status).toBe(403);
    expect(ptMod.praxistestAktionAusfuehren).not.toHaveBeenCalled();

    // 400 ungültige Eingaben (exaktes W03a-Schema)
    for (const badBody of [
      { aktion: "loeschen", zweifaktor: "123456" },
      { aktion: "aktivieren", zweifaktor: "123456" },
      { aktion: "phase", zweifaktor: "123456" },
      { aktion: "phase", phase: "phase_2", zweifaktor: "123456" },
      { aktion: "aktivieren", laufId: "lauf-1", maxDauerStunden: 73, zweifaktor: "123456" },
      { aktion: "aktivieren", laufId: "lauf-1", maxDauerStunden: 0, zweifaktor: "123456" },
      { aktion: "vorbereiten", automatischeAufladungAktiv: true, zweifaktor: "123456" },
      { aktion: "vorbereiten", erlaubteTestMandanten: ["reg-01"], zweifaktor: "123456" },
      { aktion: "vorbereiten", gesamtBudgetMikro: 70_000_001, zweifaktor: "123456" },
      { aktion: "vorbereiten", phasenMikro: { erstlauf: 10 }, zweifaktor: "123456" },
      { aktion: "vorbereiten", gueltigBisIso: "2026-02-30T10:00:00Z", zweifaktor: "123456" },
      { aktion: "beenden", abschlussGrund: SYNTH_SK, zweifaktor: "123456" },
    ]) {
      expect((await kiKostenBehandeln(mkAnfrage(pfad, { methode: "POST", body: badBody }), mkApiDeps({ ptMod }))).status, JSON.stringify(badBody)).toBe(400);
    }

    // 503 wenn Modul fehlt
    expect((await kiKostenBehandeln(mkAnfrage(pfad, { methode: "POST", body: { aktion: "vorbereiten", zweifaktor: "123456" } }), mkApiDeps({ ptMod: null }))).status).toBe(503);

    // 200 für alle 5 erlaubten Aktionen, 0 Secrets / kein 2FA-Code im Audit-Log
    const depsOk = mkApiDeps({ ptMod });
    for (const aktion of ["vorbereiten", "aktivieren", "phase", "beenden", "zuruecksetzen"]) {
      const payload = {
        aktion,
        zweifaktor: "123456",
        ...(aktion === "vorbereiten" ? {
          erlaubteTestMandanten: ["pt-alpha-01"],
          phasenMikro: { erstlauf: 20_000_000, wiederholung: 10_000_000, belastungstest: 10_000_000 },
          gesamtBudgetMikro: 40_000_000,
          tagesGrenzeMikro: 20_000_000,
          fenster10MinGrenzeMikro: 2_000_000,
          automatischeAufladungAktiv: false,
        } : {}),
        ...(aktion === "aktivieren" ? { laufId: "pt-lauf-2026-12-31", phase: "erstlauf", maxDauerStunden: 72, erlaubteTestMandanten: ["pt-alpha-01"] } : {}),
        ...(aktion === "phase" ? { phase: "wiederholung" } : {}),
        ...(aktion === "beenden" || aktion === "zuruecksetzen" ? { abschlussGrund: "Planmaessiger Abschluss" } : {}),
      };
      const res = await kiKostenBehandeln(mkAnfrage(pfad, { methode: "POST", body: payload }), depsOk);
      expect(res.status, aktion).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      const txt = await res.text();
      expect(txt).not.toContain(SYNTH_KEY);
      expect(txt).not.toContain("123456");
    }
    expect(ptMod.praxistestAktionAusfuehren).toHaveBeenCalledTimes(5);
    expect(JSON.stringify(depsOk.logs)).not.toContain("123456");
    expect(depsOk.logs.filter((l) => l[0] === "ki-kosten" && l[2] === "ok")).toHaveLength(5);
  });
});

describe("W03-Integration (ungemockt): kiKostenBehandeln -> ki-kosten-dienst -> praxistest-budget & K-1", () => {
  it("durchläuft vorbereiten -> aktivieren -> phase -> 40€ Hard-Stop -> beenden -> zuruecksetzen ohne Mocks", async () => {
    vi.doUnmock("../server/lib/intelligence/monitoring/praxistest-budget.mjs");
    vi.resetModules();
    const { erzeugeKiKostenDienst } = await import("../server/lib/intelligence/monitoring/ki-kosten-dienst.mjs");
    const { aufrufEreignisPruefen } = await import("../server/lib/intelligence/monitoring/verbrauch-speicher.mjs");
    const store = mkMapStore();
    const sperre = async (_r, fn) => fn();
    const dienst = erzeugeKiKostenDienst({ unterSperre: sperre, hauptStore: store });
    const deps = {
      sitzungStore: store,
      kiStore: store,
      sitzungPruefen: async () => ({
        sitzung: { rolle: "betreiber", person: "op-int", zweifaktor: true, seit: T0_MONATS_MITTE - 60_000, demo: false },
      }),
      betreiberFaktorFrischFn: async ({ code }) => (
        code === "123456"
          ? { aktiv: true }
          : { antwort: new Response(JSON.stringify({ fehler: "Zweiter Faktor ungültig." }), { status: 403, headers: { "content-type": "application/json" } }) }
      ),
      bremsePruefen: false,
      protokollFn: async () => true,
      unterSperre: sperre,
      jetzt: () => T0_MONATS_MITTE,
      env: {
        CENTRIC_KI_MONATSBUDGET_GESAMT: "10",
        CENTRIC_KI_TAGESBUDGET_GESAMT: "2",
        CENTRIC_KI_FENSTER_BUDGET_EURO: "0.50",
        CENTRIC_KI_PROJEKT_OBERGRENZE_EURO: "70",
      },
      ...dienst,
    };

    const postAktion = (body) => kiKostenBehandeln(
      mkAnfrage(`${KI_KOSTEN_BASIS}/praxistest-budget`, {
        methode: "POST",
        body: { zweifaktor: "123456", ...body },
      }),
      deps,
    );

    const rVorb = await postAktion({
      aktion: "vorbereiten",
      erlaubteTestMandanten: ["pt-alpha-01"],
      gesamtBudgetMikro: 40_000_000,
      phasenMikro: { erstlauf: 20_000_000, wiederholung: 10_000_000, belastungstest: 10_000_000 },
      tagesGrenzeMikro: 20_000_000,
      fenster10MinGrenzeMikro: 2_000_000,
      automatischeAufladungAktiv: false,
    });
    expect(rVorb.status).toBe(200);
    expect((await rVorb.json()).praxistest.status.effektiverStatus).toBe("bereit");

    const rAkt = await postAktion({
      aktion: "aktivieren",
      laufId: "pt-e2e-vitest",
      phase: "erstlauf",
      maxDauerStunden: 24,
    });
    expect(rAkt.status).toBe(200);
    expect((await rAkt.json()).praxistest.status.aktiv).toBe(true);

    const rPhase = await postAktion({ aktion: "phase", phase: "wiederholung" });
    expect(rPhase.status).toBe(200);
    expect((await rPhase.json()).praxistest.status.konfig.aktivePhase).toBe("wiederholung");

    // Echtes 40-€-Ereignis mit praxistestLaufId + praxistestPhase (durch verbrauch-speicher validiert)
    const ev = {
      v: 1,
      vorgangId: "v-pt-vitest",
      aufrufId: "pt-aufruf-vitest-1",
      mandantId: "pt-alpha-01",
      betriebHash: "a".repeat(16),
      vertragId: null,
      preisversion: "2026-12-24",
      tarifId: "max",
      zusatzpaketeAnzahl: 0,
      kategorie: "test",
      praxistestLaufId: "pt-e2e-vitest",
      praxistestPhase: "wiederholung",
      zeitpunktIso: new Date(T0_MONATS_MITTE).toISOString(),
      datumBerlin: "2026-12-20",
      abrechnungsMonat: "2026-12",
      funktionId: "F9",
      funktionCode: "F9",
      funktionTitel: "Hilfe",
      anbieter: "google_gemini",
      protokoll: "vertex_gemini",
      modell: "gemini-3.5-flash-lite",
      modellVersion: null,
      stufe: 1,
      verarbeitungsArt: "synchron",
      tokens: {
        eingabeUncached: 100,
        cache: 0,
        toolUse: 0,
        eingabeGesamt: 100,
        ausgabeKandidaten: 50,
        thinking: 0,
        ausgabeGesamt: 50,
        gesamt: 150,
      },
      creditsReserviert: 1,
      creditsVerbraucht: 1,
      kostenReserviertMikro: 40_000_000,
      kostenIstMikro: 40_000_000,
      kostenQuelle: "anbieter_usage",
      preisKatalogStand: "2026-12-20",
      wechselkursEuroJeUsd: 1,
      regionalFaktor: 1,
      status: "ok",
      httpStatus: 200,
      finishReason: "STOP",
      antwortzeitMs: 100,
      versuchNr: 1,
      wiederholungen: 0,
      abgleichStatus: "offen",
    };
    expect(aufrufEreignisPruefen(ev).ok).toBe(true);
    await store.setJSON("ki:kosten:ev:2026-12:pt-vitest-1", ev);

    const rUeb = await kiKostenBehandeln(mkAnfrage(`${KI_KOSTEN_BASIS}/uebersicht`), deps);
    expect(rUeb.status).toBe(200);
    const jUeb = await rUeb.json();
    expect(jUeb.praxistest.hardStopErreicht).toBe(true);
    expect(jUeb.praxistest.gesamtVerbrauchtMikro).toBe(40_000_000);
    expect(jUeb.praxistest.restPrepaidMikro).toBe(14_750_000);
    expect(jUeb.praxistest.proPhase.wiederholung.verbrauchtMikro).toBe(40_000_000);
    expect(jUeb.warnungen.filter((w) => w.originalCode.startsWith("PRAXISTEST_")).map((w) => w.originalCode).sort()).toEqual([
      "PRAXISTEST_HARD_STOP",
      "PRAXISTEST_RESERVE_SCHUTZ",
      "PRAXISTEST_WARN_50",
      "PRAXISTEST_WARN_75",
      "PRAXISTEST_WARN_90",
    ]);

    const rEnde = await postAktion({ aktion: "beenden", abschlussGrund: "Integrationstest abgeschlossen" });
    expect(rEnde.status).toBe(200);
    const jEnde = await rEnde.json();
    expect(jEnde.praxistest.status.effektiverStatus).toBe("abgeschlossen");
    expect(jEnde.praxistest.status.konfig.abschlussGrund).toBe("Integrationstest abgeschlossen");

    const rReset = await postAktion({ aktion: "zuruecksetzen", abschlussGrund: "Zurueck auf bereit" });
    expect(rReset.status).toBe(200);
    expect((await rReset.json()).praxistest.status.effektiverStatus).toBe("bereit");
  });

  it("K-1: klassifiziert pt-*-Mandanten fail-safe als test und hält sie aus Kunden-gesamt/Deckungsbeitrag heraus", async () => {
    const { ermittleKategorie, zuordnungErstellen } = await import("../server/lib/intelligence/monitoring/kunden-zuordnung.mjs");
    expect(ermittleKategorie({ id: "pt-alpha-01" })).toBe("test");
    expect(ermittleKategorie({ id: "pt-alpha-01", kategorie: "kunde" })).toBe("test");
    expect(ermittleKategorie({ id: "pt-alpha-01", istTest: false })).toBe("test");
    expect(ermittleKategorie({ id: "reg-alpha-01" })).toBe("kunde");
    expect(ermittleKategorie({ id: "pt-demo-01", kategorie: "demo" })).toBe("demo");

    const zuo = zuordnungErstellen({
      monat: "2026-12",
      heuteTagBerlin: "2026-12-20",
      jetztMs: T0_MONATS_MITTE,
      mandanten: [
        {
          id: "pt-alpha-01",
          preisversion: "2026-12-24",
          preisgestaltung: {
            version: "2026-12-24",
            intelligence: { tarif: "max", ab: "2026-12", zustimmung: { von: "Test", datum: "2026-12-01" } },
          },
        },
        {
          id: "reg-kunde-01",
          preisversion: "2026-12-24",
          preisgestaltung: {
            version: "2026-12-24",
            intelligence: { tarif: "intelligence", ab: "2026-12", zustimmung: { von: "Kunde", datum: "2026-12-01" } },
          },
        },
      ],
    });
    const ptRow = zuo.betriebe.find((b) => b.mandantId === "pt-alpha-01");
    expect(ptRow.kategorie).toBe("test");
    expect(zuo.gesamt.anzahlBetriebe).toBe(1);
    expect(zuo.gesamt.erwarteterNettoUmsatzMikro).toBe(19 * MIKRO_JE_EURO);
  });
});
