/* ==========================================================================
   B-10 / D-03 RESTLÜCKEN — FAIL-CLOSED-HÄRTUNG IM INTELLIGENCE-GATEWAY

   Prüft 5 gezielte, lokal ohne echte API-Keys oder Netz testbare Restlücken:
   1. Laufzeit-Pause im `klarnamenGate.pruefeFreigabe` eines offenen Live-Adapters
      bucht weder Kundencredits noch interne API-Kosten / Tages-Kostendach
      (weil `transport()` nie aufgerufen wurde).
   2. `anbieter-live.mjs` weist unbekannte `daten.abbruch`-Gründe (z. B.
      "sicherheit", "content_filter", "refusal") fail-closed als nicht
      wiederholbares `ungueltig` ab (0 Cr, 1 Versuch) und lehnt Whitespace-IDs
      sowie Nicht-Array-`parameter` in `bausteine` ab.
   3. `Limits`-Konstruktor sperrt fail-open-Konfigurationen (`NaN`, `0`, `< 0`,
      `> 1`) für `tageslimitAnteil`, `parallelJeBetrieb`,
      `gleicheAnfrageJe10Min`, `haltenMaxMs` und `klasseAJeStunde`.
   4. `alarmeBerechnen()` + `gateway.alarmieren()` melden `GESAMT_KOSTEN_80` /
      `GESAMT_KOSTEN_HART` auch bei 0-Credit-Fehlerstürmen.
   5. `klarnamenGate.pruefeFreigabe` im Live-Adapter prüft `signal.aborted`
      vorab und begrenzt hängende Gate-Prüfungen über `fristMs` fail-closed.
   ========================================================================== */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import * as LIVE from "../server/lib/intelligence/gateway/anbieter-live.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { alarmeBerechnen } from "../server/lib/intelligence/gateway/alarme.mjs";
import { TARIFE_2027 } from "../server/lib/intelligence/gateway/credits.mjs";
import {
  VERSIONEN,
  ZR,
  bestand,
  S,
  vollQuelle,
  schluesselbundTest,
  registryTest,
  testLimits,
  NAMENSPOLITIK_TEST,
} from "./intelligence-gateway-fixture.mjs";

const AN = { prozess: () => "an", laufzeit: () => "an" };
const T0 = Date.UTC(2027, 2, 10, 10, 0, 0);
const KOSTEN_JE_STUFE = 500_000;
const ENV_LIVE = () => ({
  [LIVE.LIVE_SCHALTER_NAME]: "ja",
  [LIVE.LIVE_SCHLUESSEL_NAME]: "platzhalter-schluessel-" + "c".repeat(24),
});
const KONF_LIVE = () => ({
  freigabe: true,
  monatsbudget: 50,
  avv: { status: "bestaetigt", datum: "2026-11-01" },
});
const EIN_LIVE = (extra = {}) => ({
  funktion: "F2",
  stufe: 1,
  schemaVersion: "1.0",
  paket: { fakten: [] },
  fremdtext: null,
  modellKennung: "platzhalter-stufe-1",
  maxAusgabeTokens: 800,
  ...extra,
});

let seq = 0;
function bauen({ anbieter, limitKonfig = {}, alarmHaken } = {}) {
  const ereignisse = [];
  const limits = testLimits({
    jetzt: () => T0,
    tarifFuer: () => "intelligence",
    gesamtTagesCredits: 10000,
    gesamtHartTagesCredits: 20000,
    gesamtHartTagesKostenMikroEuro: 100_000_000,
    tageslimitAnteil: 1,
    ...limitKonfig,
  });
  const gw = erzeugeGateway({
    anbieter,
    ladeBestand: () => bestand(),
    schluesselbund: schluesselbundTest(),
    registry: registryTest(),
    versionen: VERSIONEN,
    limits,
    audit: erzeugeAudit({ senke: (e) => ereignisse.push(e), jetzt: () => T0 }),
    schalter: AN,
    betriebAktiv: () => true,
    funktionenFreigegeben: ["F2"],
    faktenquelle: vollQuelle,
    namenspolitik: NAMENSPOLITIK_TEST,
    zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 2, minRestMs: 0 },
    schlafen: () => Promise.resolve(),
    zufallId: () => `B10RestAuftrag${String(++seq).padStart(6, "0")}`,
    kostenMaxJeStufe: () => KOSTEN_JE_STUFE,
    kostenIst: () => 100_000,
    alarmHaken,
  });
  return { gw, limits, ereignisse };
}

const anf = (extra = {}) => ({ funktion: "F2", eingabe: { zeitraum: ZR }, ...extra });

describe("B-10 / D-03 Restlücken — fail-closed Härtung (0 externe Calls)", () => {
  let netz;
  beforeEach(() => { netz = vi.fn(() => { throw new Error("kein Netz"); }); vi.stubGlobal("fetch", netz); });
  afterEach(() => { expect(netz).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });

  it("1. Laufzeit-Pause im klarnamenGate.pruefeFreigabe eines offenen Live-Adapters verbucht 0 Cr und 0 €", async () => {
    const tr = vi.fn(async () => ({ status: 200, daten: { ausgabe: { text: "ok" } } }));
    const live = LIVE.erzeugeLiveAnbieter({
      env: ENV_LIVE(),
      konfig: KONF_LIVE(),
      transport: tr,
      klarnamenGate: {
        zeroTraining: true,
        loeschfristTage: 7,
        pruefeFreigabe: async () => ({ erlaubt: false }),
      },
    });
    const t = bauen({ anbieter: live });
    const r = await t.gw.ausfuehren(S.leitung, anf());
    expect(r).toMatchObject({ status: "rueckfall", rueckfall: { code: "KI_NICHT_FREIGEGEBEN" } });
    expect(tr).not.toHaveBeenCalled();
    expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(t.limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(0);
    expect(t.limits.gesamtStand().kostenTagMikroEuro).toBe(0);
    expect(t.ereignisse.find((e) => e.art === "ki.ende")).toMatchObject({
      credits: 0,
      kostenMaxMikroEuro: 0,
      kostenUnbekannt: false,
      ausgeliefert: false,
    });
  });

  it("2. Unbekannter daten.abbruch-Grund & fehlerhafte bausteine werden fail-closed ohne Retry abgewiesen (0 Cr)", async () => {
    for (const abbruch of ["sicherheit", "content_filter", "refusal", "fehler", ""]) {
      const tr = vi.fn(async () => ({ status: 200, daten: { ausgabe: { text: "Es liegen keine Fakten vor." }, abbruch } }));
      const t = bauen({ anbieter: LIVE.erzeugeLiveAnbieter({ env: ENV_LIVE(), konfig: KONF_LIVE(), transport: tr }) });
      const r = await t.gw.ausfuehren(S.leitung, anf());
      expect(r, String(abbruch)).toMatchObject({ status: "rueckfall", rueckfall: { code: "KI_ANBIETER" } });
      expect(tr, String(abbruch)).toHaveBeenCalledTimes(1);
      expect(t.limits.stand("raum-a|0").credits.verbraucht, String(abbruch)).toBe(0);
    }

    for (const ausgabe of [
      { bausteine: [{ id: "   " }] },
      { bausteine: [{ id: "b1", parameter: "kein-array" }] },
    ]) {
      const tr = vi.fn(async () => ({ status: 200, daten: { ausgabe } }));
      const live = LIVE.erzeugeLiveAnbieter({ env: ENV_LIVE(), konfig: KONF_LIVE(), transport: tr });
      await expect(live.erzeuge(EIN_LIVE())).rejects.toMatchObject({ klasse: "schema" });
    }

    const trStop = vi.fn(async () => ({ status: 200, daten: { ausgabe: { text: "ok" }, abbruch: "stop", nutzung: { eingabeToken: 1, ausgabeToken: 1 } } }));
    const liveStop = LIVE.erzeugeLiveAnbieter({ env: ENV_LIVE(), konfig: KONF_LIVE(), transport: trStop });
    expect((await liveStop.erzeuge(EIN_LIVE())).ausgabe).toEqual({ text: "ok" });
  });

  it("3. Limits-Konstruktor weist fail-open-Werte (NaN, 0, < 0, > 1) strikt ab", () => {
    const basis = { tarifFuer: () => "intelligence", gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000 };
    const ungueltig = [
      { tageslimitAnteil: Number.NaN },
      { tageslimitAnteil: 0 },
      { tageslimitAnteil: -0.25 },
      { tageslimitAnteil: 1.5 },
      { parallelJeBetrieb: Number.NaN },
      { parallelJeBetrieb: 0 },
      { parallelJeBetrieb: 1.5 },
      { gleicheAnfrageJe10Min: Number.NaN },
      { gleicheAnfrageJe10Min: 0 },
      { haltenMaxMs: 0 },
      { haltenMaxMs: 3_600_001 },
      { klasseAJeStunde: Number.NaN },
      { klasseAJeStunde: 0 },
    ];
    for (const extra of ungueltig) {
      expect(() => testLimits({ ...basis, ...extra }), JSON.stringify(extra)).toThrow(/Ungültig/);
    }
  });

  it("4. Plattform-Kostenalarm (GESAMT_KOSTEN_80 / GESAMT_KOSTEN_HART) feuert auch bei 0 Kundencredits", async () => {
    expect(alarmeBerechnen({ gesamt: { creditsTag: 0, tagesCredits: 1000, kostenTagMikroEuro: 800_000, hartTagesKostenMikroEuro: 1_000_000 } }))
      .toEqual([{ ebene: "gesamt", code: "GESAMT_KOSTEN_80", stufe: "warnung" }]);
    expect(alarmeBerechnen({ gesamt: { creditsTag: 0, tagesCredits: 1000, kostenTagMikroEuro: 1_000_000, hartTagesKostenMikroEuro: 1_000_000 } }))
      .toEqual([{ ebene: "gesamt", code: "GESAMT_KOSTEN_HART", stufe: "sperre" }]);

    const alarme = [];
    const tr = vi.fn(async () => ({ status: 400, daten: { fehler: "bad" } }));
    const t = bauen({
      anbieter: LIVE.erzeugeLiveAnbieter({ env: ENV_LIVE(), konfig: KONF_LIVE(), transport: tr }),
      limitKonfig: { gesamtHartTagesKostenMikroEuro: 2 * KOSTEN_JE_STUFE },
      alarmHaken: (a) => alarme.push(...a),
    });
    await t.gw.ausfuehren(S.leitung, anf({ eingabe: { zeitraum: { von: "2026-11-01", bis: ZR.bis } } }));
    await t.gw.ausfuehren(S.leitung, anf({ eingabe: { zeitraum: { von: "2026-11-02", bis: ZR.bis } } }));
    expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(t.limits.gesamtStand().kostenTagMikroEuro).toBe(2 * KOSTEN_JE_STUFE);
    expect(alarme.some((a) => a.code === "GESAMT_KOSTEN_HART" && a.stufe === "sperre")).toBe(true);
  });

  it("5. klarnamenGate.pruefeFreigabe prüft signal.aborted vorab und bricht hängende Gate-Checks nach fristMs ab", async () => {
    const tr = vi.fn(async () => ({ status: 200, daten: { ausgabe: { text: "ok" } } }));
    const pruefeAborted = vi.fn(async () => true);
    const ctrl = new AbortController();
    ctrl.abort();
    const liveAborted = LIVE.erzeugeLiveAnbieter({
      env: ENV_LIVE(),
      konfig: KONF_LIVE(),
      transport: tr,
      klarnamenGate: { zeroTraining: true, loeschfristTage: 7, pruefeFreigabe: pruefeAborted },
    });
    await expect(liveAborted.erzeuge(EIN_LIVE({ signal: ctrl.signal }))).rejects.toMatchObject({ klasse: "zeit" });
    expect(pruefeAborted).not.toHaveBeenCalled();
    expect(tr).not.toHaveBeenCalled();

    const liveHang = LIVE.erzeugeLiveAnbieter({
      env: ENV_LIVE(),
      konfig: KONF_LIVE(),
      transport: tr,
      klarnamenGate: { zeroTraining: true, loeschfristTage: 7, fristMs: 25, pruefeFreigabe: () => new Promise(() => {}) },
    });
    await expect(liveHang.erzeuge(EIN_LIVE())).rejects.toMatchObject({ klasse: "nicht_freigegeben" });
    expect(tr).not.toHaveBeenCalled();

    const liveBadFrist = LIVE.erzeugeLiveAnbieter({
      env: ENV_LIVE(),
      konfig: KONF_LIVE(),
      transport: tr,
      klarnamenGate: { zeroTraining: true, loeschfristTage: 7, fristMs: 0, pruefeFreigabe: async () => true },
    });
    await expect(liveBadFrist.erzeuge(EIN_LIVE())).rejects.toMatchObject({ klasse: "nicht_freigegeben" });
    expect(tr).not.toHaveBeenCalled();

    for (const tarif of Object.values(TARIFE_2027)) {
      expect(tarif.budgetMikroEuro).toBeNull();
    }
  });
});
