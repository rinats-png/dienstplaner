/* ==========================================================================
   B-10 / D-03 RESTLÜCKEN — FAIL-CLOSED-HÄRTUNG IM INTELLIGENCE-GATEWAY

   Prüft gezielte, lokal ohne echte Schlüssel oder Netz testbare Restlücken:
   1. Laufzeit-Pause im `klarnamenGate.pruefeFreigabe` eines offenen Live-Adapters
      bucht weder Kundeneinheiten noch interne Kosten / Tages-Kostendach
      (explizites `vorTransport: true`-Flag am AnbieterFehler); fehlt das Flag,
      bleiben Kosten fail-closed gebucht (`kostenUnbekannt: true`).
   2. `anbieter-live.mjs` weist unbekannte `daten.abbruch`-Gründe (z. B.
      "sicherheit", "content_filter", "refusal") fail-closed als nicht
      wiederholbares `ungueltig` ab (0 Cr, 1 Versuch, Kosten gebucht) und lehnt
      Whitespace-/Zero-Width-IDs sowie ungültige `parameter` in `bausteine` ab.
   3. `Limits`-Konstruktor sperrt fail-open-Konfigurationen (`NaN`, `0`, `< 0`,
      `> 1`, `Infinity`, `> 1_000_000`) mit Positivkontrolle für gültige Grenzen.
   4. `alarmeBerechnen()` + `gateway.alarmieren()` melden `GESAMT_KOSTEN_80`
      (`dringlich`) / `GESAMT_KOSTEN_HART` (`sperre`) auch bei 0 Kundencredits.
   5. `klarnamenGate.pruefeFreigabe` prüft `signal.aborted` vorab, reicht Abort
      während des Wartens sofort durch und begrenzt hängende Gate-Prüfungen
      über `fristMs` (`1..30_000`) fail-closed.
   6. `TARIFE_2027` hält `budgetMikroEuro` strikt auf `null` (fail-closed).
   ========================================================================== */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { AnbieterFehler, aufrufen } from "../server/lib/intelligence/gateway/anbieter.mjs";
import * as LIVE from "../server/lib/intelligence/gateway/anbieter-live.mjs";
import * as LIMITS from "../server/lib/intelligence/gateway/limits.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { alarmeBerechnen } from "../server/lib/intelligence/gateway/alarme.mjs";
import { TARIFE_2027 } from "../server/lib/intelligence/gateway/credits.mjs";
import { FUNKTIONEN } from "../server/lib/intelligence/positivliste.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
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

  it("1. vorTransport-Marker: Laufzeit-Pause im klarnamenGate verbucht 0 €; fehlendes Flag bleibt fail-closed gebucht", async () => {
    const tr = vi.fn(async () => ({ status: 200, daten: { ausgabe: { text: "ok" } } }));
    const live = LIVE.erzeugeLiveAnbieter({
      env: ENV_LIVE(),
      konfig: KONF_LIVE(),
      jetzt: () => T0,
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

    /* Negativprobe: Adapter mit id="live", aber OHNE vorTransport-Flag (z. B. nach echtem Aufruf) → Kosten bleiben gebucht! */
    const liveOhneFlag = {
      id: "live",
      modellOrt: "extern",
      erzeuge: async () => { throw new AnbieterFehler("nicht_freigegeben", "post-transport"); },
    };
    const t2 = bauen({ anbieter: liveOhneFlag });
    const r2 = await t2.gw.ausfuehren(S.leitung, anf());
    expect(r2).toMatchObject({ status: "rueckfall", rueckfall: { code: "KI_NICHT_FREIGEGEBEN" } });
    expect(t2.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(t2.limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(KOSTEN_JE_STUFE);
    expect(t2.limits.gesamtStand().kostenTagMikroEuro).toBe(KOSTEN_JE_STUFE);
    expect(t2.ereignisse.find((e) => e.art === "ki.ende")).toMatchObject({
      credits: 0,
      kostenMaxMikroEuro: KOSTEN_JE_STUFE,
      kostenUnbekannt: true,
      ausgeliefert: false,
    });
  });

  it("2. Unbekannter daten.abbruch-Grund & fehlerhafte bausteine werden fail-closed ohne Retry abgewiesen (0 Cr, Kosten gebucht)", async () => {
    for (const abbruch of ["sicherheit", "content_filter", "refusal", "fehler", ""]) {
      const tr = vi.fn(async () => ({ status: 200, daten: { ausgabe: { text: "Es liegen keine Fakten vor." }, abbruch } }));
      const t = bauen({ anbieter: LIVE.erzeugeLiveAnbieter({ env: ENV_LIVE(), konfig: KONF_LIVE(), jetzt: () => T0, transport: tr }) });
      const r = await t.gw.ausfuehren(S.leitung, anf());
      expect(r, String(abbruch)).toMatchObject({ status: "rueckfall", rueckfall: { code: "KI_ANBIETER" } });
      expect(tr, String(abbruch)).toHaveBeenCalledTimes(1);
      expect(t.limits.stand("raum-a|0").credits.verbraucht, String(abbruch)).toBe(0);
      expect(t.limits.stand("raum-a|0").budget.verbrauchtMikroEuro, String(abbruch)).toBe(KOSTEN_JE_STUFE);
      expect(t.ereignisse.find((e) => e.art === "ki.ende"), String(abbruch)).toMatchObject({
        credits: 0,
        kostenMaxMikroEuro: KOSTEN_JE_STUFE,
        kostenUnbekannt: true,
        ausgeliefert: false,
      });
    }

    for (const ausgabe of [
      { bausteine: [{ id: "   " }] },
      { bausteine: [{ id: "\u200Babc" }] },
      { bausteine: [{ id: "b1/../../x" }] },
      { bausteine: [{ id: "b1", parameter: "kein-array" }] },
      { bausteine: [{ id: "b1", parameter: [null] }] },
      { bausteine: [{ id: "b1", parameter: [{ name: "a" }] }] },
    ]) {
      const tr = vi.fn(async () => ({ status: 200, daten: { ausgabe } }));
      const live = LIVE.erzeugeLiveAnbieter({ env: ENV_LIVE(), konfig: KONF_LIVE(), jetzt: () => T0, transport: tr });
      await expect(live.erzeuge(EIN_LIVE()), JSON.stringify(ausgabe)).rejects.toMatchObject({ klasse: "schema" });
    }

    const trStop = vi.fn(async () => ({
      status: 200,
      daten: { ausgabe: { bausteine: [{ id: "b_1", parameter: [{ name: "k", wert: 1 }] }] }, abbruch: "stop", nutzung: { eingabeToken: 1, ausgabeToken: 1 } },
    }));
    const liveStop = LIVE.erzeugeLiveAnbieter({ env: ENV_LIVE(), konfig: KONF_LIVE(), jetzt: () => T0, transport: trStop });
    expect((await liveStop.erzeuge(EIN_LIVE())).ausgabe).toEqual({ bausteine: [{ id: "b_1", parameter: [{ name: "k", wert: 1 }] }] });
  });

  it("3. Limits-Konstruktor akzeptiert gültige Grenzwerte (Positivkontrolle) und weist fail-open-Werte strikt ab", () => {
    const basis = { tarifFuer: () => "intelligence", gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000 };
    expect(() => testLimits(basis)).not.toThrow();
    expect(() => testLimits({
      ...basis,
      tageslimitAnteil: 1,
      haltenMaxMs: 3_600_000,
      parallelJeBetrieb: 1,
      gleicheAnfrageJe10Min: 1,
      klasseAJeStunde: 1,
    })).not.toThrow();

    const ungueltig = [
      [{ tageslimitAnteil: Number.NaN }, /Tageslimit-Anteil/],
      [{ tageslimitAnteil: 0 }, /Tageslimit-Anteil/],
      [{ tageslimitAnteil: -0.25 }, /Tageslimit-Anteil/],
      [{ tageslimitAnteil: 1.5 }, /Tageslimit-Anteil/],
      [{ parallelJeBetrieb: Number.NaN }, /Parallelitätsgrenze/],
      [{ parallelJeBetrieb: 0 }, /Parallelitätsgrenze/],
      [{ parallelJeBetrieb: 1.5 }, /Parallelitätsgrenze/],
      [{ parallelJeBetrieb: 1_000_001 }, /Parallelitätsgrenze/],
      [{ gleicheAnfrageJe10Min: Number.NaN }, /Wiederholungsgrenze/],
      [{ gleicheAnfrageJe10Min: 0 }, /Wiederholungsgrenze/],
      [{ gleicheAnfrageJe10Min: -1 }, /Wiederholungsgrenze/],
      [{ gleicheAnfrageJe10Min: 1_000_001 }, /Wiederholungsgrenze/],
      [{ haltenMaxMs: 0 }, /Haltefrist/],
      [{ haltenMaxMs: -10 }, /Haltefrist/],
      [{ haltenMaxMs: Number.NaN }, /Haltefrist/],
      [{ haltenMaxMs: 3_600_001 }, /Haltefrist/],
      [{ klasseAJeStunde: Number.NaN }, /Klasse-A-Stundengrenze/],
      [{ klasseAJeStunde: 0 }, /Klasse-A-Stundengrenze/],
      [{ klasseAJeStunde: 1.5 }, /Klasse-A-Stundengrenze/],
      [{ klasseAJeStunde: Number.POSITIVE_INFINITY }, /Klasse-A-Stundengrenze/],
    ];
    for (const [extra, muster] of ungueltig) {
      expect(() => testLimits({ ...basis, ...extra }), JSON.stringify(extra)).toThrow(muster);
    }
  });

  it("4. Plattform-Kostenalarm (GESAMT_KOSTEN_80 / GESAMT_KOSTEN_HART) feuert auch bei 0 Kundencredits", async () => {
    expect(alarmeBerechnen({ gesamt: { creditsTag: 0, tagesCredits: 1000, kostenTagMikroEuro: 800_000, hartTagesKostenMikroEuro: 1_000_000 } }))
      .toEqual([{ ebene: "gesamt", code: "GESAMT_KOSTEN_80", stufe: "dringlich" }]);
    expect(alarmeBerechnen({ gesamt: { creditsTag: 0, tagesCredits: 1000, kostenTagMikroEuro: 1_000_000, hartTagesKostenMikroEuro: 1_000_000 } }))
      .toEqual([{ ebene: "gesamt", code: "GESAMT_KOSTEN_HART", stufe: "sperre" }]);

    const alarme = [];
    const tr = vi.fn(async () => ({ status: 400, daten: { fehler: "bad" } }));
    const t = bauen({
      anbieter: LIVE.erzeugeLiveAnbieter({ env: ENV_LIVE(), konfig: KONF_LIVE(), jetzt: () => T0, transport: tr }),
      limitKonfig: { gesamtHartTagesKostenMikroEuro: 2 * KOSTEN_JE_STUFE },
      alarmHaken: (a) => alarme.push(...a),
    });
    await t.gw.ausfuehren(S.leitung, anf({ eingabe: { zeitraum: { von: "2026-11-01", bis: ZR.bis } } }));
    await t.gw.ausfuehren(S.leitung, anf({ eingabe: { zeitraum: { von: "2026-11-02", bis: ZR.bis } } }));
    expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(t.limits.gesamtStand().kostenTagMikroEuro).toBe(2 * KOSTEN_JE_STUFE);
    expect(alarme.some((a) => a.code === "GESAMT_KOSTEN_HART" && a.stufe === "sperre")).toBe(true);
  });

  it("5. klarnamenGate.pruefeFreigabe prüft signal.aborted vorab, bricht im Warten sofort ab und begrenzt fristMs", async () => {
    const tr = vi.fn(async () => ({ status: 200, daten: { ausgabe: { text: "ok" } } }));
    const pruefeAborted = vi.fn(async () => true);
    const ctrl = new AbortController();
    ctrl.abort();
    const liveAborted = LIVE.erzeugeLiveAnbieter({
      env: ENV_LIVE(),
      konfig: KONF_LIVE(),
      jetzt: () => T0,
      transport: tr,
      klarnamenGate: { zeroTraining: true, loeschfristTage: 7, pruefeFreigabe: pruefeAborted },
    });
    await expect(liveAborted.erzeuge(EIN_LIVE({ signal: ctrl.signal }))).rejects.toMatchObject({ klasse: "zeit" });
    expect(pruefeAborted).not.toHaveBeenCalled();
    expect(tr).not.toHaveBeenCalled();

    /* Abort WÄHREND des Wartens auf das Gate muss sofort abbrechen (kein Warten bis fristMs=5000). */
    const ctrlMid = new AbortController();
    const tStart = performance.now();
    const liveMidAbort = LIVE.erzeugeLiveAnbieter({
      env: ENV_LIVE(),
      konfig: KONF_LIVE(),
      jetzt: () => T0,
      transport: tr,
      klarnamenGate: { zeroTraining: true, loeschfristTage: 7, fristMs: 5000, pruefeFreigabe: () => new Promise(() => {}) },
    });
    setTimeout(() => ctrlMid.abort(), 15);
    await expect(liveMidAbort.erzeuge(EIN_LIVE({ signal: ctrlMid.signal }))).rejects.toMatchObject({ klasse: "zeit" });
    expect(performance.now() - tStart).toBeLessThan(1000);
    expect(tr).not.toHaveBeenCalled();

    const liveHang = LIVE.erzeugeLiveAnbieter({
      env: ENV_LIVE(),
      konfig: KONF_LIVE(),
      jetzt: () => T0,
      transport: tr,
      klarnamenGate: { zeroTraining: true, loeschfristTage: 7, fristMs: 25, pruefeFreigabe: () => new Promise(() => {}) },
    });
    await expect(liveHang.erzeuge(EIN_LIVE())).rejects.toMatchObject({ klasse: "nicht_freigegeben" });
    expect(tr).not.toHaveBeenCalled();

    for (const badFrist of [0, 30_001, 1.5, Number.NaN]) {
      const liveBadFrist = LIVE.erzeugeLiveAnbieter({
        env: ENV_LIVE(),
        konfig: KONF_LIVE(),
        jetzt: () => T0,
        transport: tr,
        klarnamenGate: { zeroTraining: true, loeschfristTage: 7, fristMs: badFrist, pruefeFreigabe: async () => true },
      });
      await expect(liveBadFrist.erzeuge(EIN_LIVE()), String(badFrist)).rejects.toMatchObject({ klasse: "nicht_freigegeben" });
    }
    expect(tr).not.toHaveBeenCalled();
  });

  it("6. TARIFE_2027 hält budgetMikroEuro strikt null (fail-closed vor BE-02)", () => {
    const werte = Object.values(TARIFE_2027);
    expect(werte.length).toBeGreaterThan(0);
    for (const tarif of werte) {
      expect(tarif.budgetMikroEuro).toBeNull();
    }
  });

  it("7. FUNKTIONS_TOKEN_LIMITS deckt F1..F18, F7A und F7B tiefgefroren & gestaffelt ab; unbekannte/Prototyp-Schlüssel → null", () => {
    const limitsMap = LIMITS.FUNKTIONS_TOKEN_LIMITS;
    expect(limitsMap).toBeTruthy();
    expect(Object.isFrozen(limitsMap)).toBe(true);
    const erwartet = [...Object.keys(FUNKTIONEN), "F7B"];
    expect(Object.keys(limitsMap).sort()).toEqual([...erwartet].sort());
    for (const id of erwartet) {
      const eintrag = LIMITS.funktionsTokenLimit(id);
      expect(eintrag, id).not.toBeNull();
      expect(Object.isFrozen(eintrag), id).toBe(true);
      expect(Number.isSafeInteger(eintrag.maxEingabeTokens), id).toBe(true);
      expect(Number.isSafeInteger(eintrag.maxAusgabeTokens), id).toBe(true);
      expect(eintrag.maxEingabeTokens, id).toBeGreaterThan(0);
      expect(eintrag.maxEingabeTokens, id).toBeLessThanOrEqual(LIMITS.EINGABE_GRENZEN.gross);
      expect(eintrag.maxAusgabeTokens, id).toBeGreaterThan(0);
      expect(eintrag.maxAusgabeTokens, id).toBeLessThanOrEqual(8000);
    }
    /* W11-01/W11-05: F18 (Plan-Gutachten, Stufe 2 gemini-4-neon) nach Live-Messung 1562/2000 (78,1 %) auf mittel (4000 Out). */
    const leicht = ["F4", "F5", "F6", "F9", "F11", "F12", "F15", "F16", "F17"];
    const mittel = ["F3", "F7A", "F7B", "F8", "F10", "F14", "F18"];
    const gross = ["F1", "F2", "F13"];
    const alleGruppen = [...leicht, ...mittel, ...gross];
    expect(new Set(alleGruppen).size).toBe(alleGruppen.length);
    expect([...alleGruppen].sort()).toEqual([...erwartet].sort());
    for (const id of leicht) {
      expect(LIMITS.funktionsTokenLimit(id).maxEingabeTokens, id).toBeLessThan(LIMITS.funktionsTokenLimit("F3").maxEingabeTokens);
      expect(LIMITS.funktionsTokenLimit(id).maxAusgabeTokens, id).toBeLessThan(LIMITS.funktionsTokenLimit("F3").maxAusgabeTokens);
    }
    for (const id of mittel) {
      expect(LIMITS.funktionsTokenLimit(id).maxEingabeTokens, id).toBeLessThan(LIMITS.funktionsTokenLimit("F2").maxEingabeTokens);
      expect(LIMITS.funktionsTokenLimit(id).maxAusgabeTokens, id).toBeLessThan(LIMITS.funktionsTokenLimit("F2").maxAusgabeTokens);
    }
    for (const id of gross) {
      expect(LIMITS.funktionsTokenLimit(id).maxEingabeTokens, id).toBe(LIMITS.EINGABE_GRENZEN.gross);
      expect(LIMITS.funktionsTokenLimit(id).maxAusgabeTokens, id).toBe(8000);
    }
    for (const bad of ["F99", "F7", "__proto__", "constructor", "toString", "hasOwnProperty", null, undefined, "", 42, {}]) {
      expect(LIMITS.funktionsTokenLimit(bad), String(bad)).toBeNull();
    }
  });

  it("8. Gateway lehnt zu große funktionsspezifische Eingaben vor Reservierung/Aufruf ab (0 Cr, 0 €, 0 Calls) und deckelt maxAusgabeTokens", async () => {
    const attrappe = erzeugeAttrappe({ modus: "ok" });
    const senkeEvents = [];
    const limits = testLimits({
      jetzt: () => T0,
      tarifFuer: () => "intelligence",
      gesamtTagesCredits: 10000,
      gesamtHartTagesCredits: 20000,
      gesamtHartTagesKostenMikroEuro: 100_000_000,
      tageslimitAnteil: 1,
      senke: (e) => { senkeEvents.push(e); },
    });
    const ereignisse = [];
    const gw = erzeugeGateway({
      anbieter: attrappe,
      ladeBestand: () => bestand(),
      schluesselbund: schluesselbundTest(),
      registry: registryTest(),
      versionen: VERSIONEN,
      limits,
      audit: erzeugeAudit({ senke: (e) => ereignisse.push(e), jetzt: () => T0 }),
      schalter: AN,
      betriebAktiv: () => true,
      funktionenFreigegeben: ["F4", "F5"],
      faktenquelle: vollQuelle,
      namenspolitik: NAMENSPOLITIK_TEST,
      zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0 },
      schlafen: () => Promise.resolve(),
      zufallId: () => `B10TokAuftrag${String(++seq).padStart(6, "0")}`,
      kostenMaxJeStufe: () => KOSTEN_JE_STUFE,
      kostenIst: () => 100_000,
    });
    /* F5 hat maxEingabeTokens = 20000 und erlaubt fremdtext; 4 × 3500 Byte + 8000 Zuschlag > 20000 (aber < 150000). */
    const resSpy = vi.spyOn(limits, "reservieren");
    const zuGrossEingabe = { funktion: "F5", eingabe: { zeitraum: ZR, fremdtext: Array.from({ length: 4 }, () => "x".repeat(3500)) } };
    await expect(gw.ausfuehren(S.leitung, zuGrossEingabe)).rejects.toMatchObject({ code: "KI_GROESSE" });
    expect(resSpy).not.toHaveBeenCalled();
    expect(attrappe.aufrufe).toHaveLength(0);
    expect(senkeEvents).toHaveLength(0);
    expect(limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(0);
    expect(limits.gesamtStand().kostenTagMikroEuro).toBe(0);
    expect(ereignisse.some((e) => e.art === "ki.abgelehnt" && e.ergebnis === "KI_GROESSE")).toBe(true);
    expect(ereignisse.some((e) => e.art === "ki.start")).toBe(false);

    /* T-2: eingabe: undefined (kein KI_GROESSE), zirkuläre und BigInt-Eingaben (fail-closed, 0 Calls). */
    await expect(gw.ausfuehren(S.leitung, { funktion: "F4", eingabe: undefined })).rejects.toMatchObject({ code: "KI_EINGABE" });
    const zyklisch = {};
    zyklisch.self = zyklisch;
    expect(LIMITS.eingabeTokenObergrenze(zyklisch)).toBe(Number.POSITIVE_INFINITY);
    expect(LIMITS.eingabeTokenObergrenze({ n: 1n })).toBe(Number.POSITIVE_INFINITY);
    await expect(gw.ausfuehren(S.leitung, { funktion: "F4", eingabe: zyklisch })).rejects.toMatchObject({ code: "KI_EINGABE" });
    await expect(gw.ausfuehren(S.leitung, { funktion: "F4", eingabe: { n: 1n } })).rejects.toMatchObject({ code: "KI_EINGABE" });
    expect(attrappe.aufrufe).toHaveLength(0);

    /* Über ausfuehrenDegradiert: schema-gültiger Rückfall KI_GROESSE ohne Aufruf. */
    const degr = await gw.ausfuehrenDegradiert(S.leitung, zuGrossEingabe);
    expect(degr).toMatchObject({ status: "rueckfall", rueckfall: { code: "KI_GROESSE" } });
    expect(attrappe.aufrufe).toHaveLength(0);

    /* Zusammengebautes Faktenpaket > F4.maxEingabeTokens (20000), aber <= EINGABE_GRENZEN.gross (150000) → 0 Cr, 0 €, 0 Calls. */
    const grosseQuelle = () => Array.from({ length: 220 }, (_, i) => ({
      feld: "kennzahl.wert",
      wert: i,
      ref: `kennzahl.bereich.${String(i).padStart(3, "0")}.auswertung.wert`,
    }));
    const attrappePaket = erzeugeAttrappe({ modus: "ok" });
    const ereignissePaket = [];
    const limitsPaket = testLimits({
      jetzt: () => T0,
      tarifFuer: () => "intelligence",
      gesamtTagesCredits: 10000,
      gesamtHartTagesCredits: 20000,
      gesamtHartTagesKostenMikroEuro: 100_000_000,
      tageslimitAnteil: 1,
    });
    const gwPaket = erzeugeGateway({
      anbieter: attrappePaket,
      ladeBestand: () => bestand(),
      schluesselbund: schluesselbundTest(),
      registry: registryTest(),
      versionen: VERSIONEN,
      limits: limitsPaket,
      audit: erzeugeAudit({ senke: (e) => ereignissePaket.push(e), jetzt: () => T0 }),
      schalter: AN,
      betriebAktiv: () => true,
      funktionenFreigegeben: ["F4", "F5"],
      faktenquelle: grosseQuelle,
      namenspolitik: NAMENSPOLITIK_TEST,
      zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0 },
      schlafen: () => Promise.resolve(),
      zufallId: () => `B10PkgAuftrag${String(++seq).padStart(6, "0")}`,
      kostenMaxJeStufe: () => KOSTEN_JE_STUFE,
      kostenIst: () => 100_000,
    });
    await expect(gwPaket.ausfuehren(S.leitung, { funktion: "F4", eingabe: { zeitraum: ZR } })).rejects.toMatchObject({ code: "KI_GROESSE" });
    expect(attrappePaket.aufrufe).toHaveLength(0);
    expect(limitsPaket.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(limitsPaket.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(0);
    expect(limitsPaket.stand("raum-a|0").laufend).toBe(0);
    expect(ereignissePaket.some((e) => e.art === "ki.abgelehnt" && e.ergebnis === "KI_GROESSE")).toBe(true);
    expect(ereignissePaket.some((e) => e.art === "ki.start")).toBe(false);

    /* Normalgroßes F4: maxAusgabeTokens wird auf F4-Limit (2000) gedeckelt, auch bei globaler Vorgabe 8000. */
    const f4Ok = await gw.ausfuehren(S.leitung, { funktion: "F4", eingabe: { zeitraum: ZR } });
    expect(f4Ok.status).toBe("fertig");
    expect(attrappe.aufrufe).toHaveLength(1);
    expect(attrappe.aufrufe[0].maxAusgabeTokens).toBe(LIMITS.funktionsTokenLimit("F4").maxAusgabeTokens);

    /* Ausgabe exakt an der Grenze (2000) und ohne Nutzungsangabe (kurz vs. zu lang). */
    const bauF4 = (skript) => {
      const a = erzeugeAttrappe({ modus: "skript", skript });
      const l = testLimits({
        jetzt: () => T0,
        tarifFuer: () => "intelligence",
        gesamtTagesCredits: 10000,
        gesamtHartTagesCredits: 20000,
        gesamtHartTagesKostenMikroEuro: 100_000_000,
        tageslimitAnteil: 1,
      });
      const g = erzeugeGateway({
        anbieter: a,
        ladeBestand: () => bestand(),
        schluesselbund: schluesselbundTest(),
        registry: registryTest(),
        versionen: VERSIONEN,
        limits: l,
        audit: erzeugeAudit({ senke: () => {}, jetzt: () => T0 }),
        schalter: AN,
        betriebAktiv: () => true,
        funktionenFreigegeben: ["F4", "F5"],
        faktenquelle: vollQuelle,
        namenspolitik: NAMENSPOLITIK_TEST,
        zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0 },
        schlafen: () => Promise.resolve(),
        zufallId: () => `B10OutAuftrag${String(++seq).padStart(6, "0")}`,
        kostenMaxJeStufe: () => KOSTEN_JE_STUFE,
        kostenIst: () => 100_000,
      });
      return { a, l, g };
    };
    const t2000 = bauF4(() => ({ ausgabe: { text: "Es liegen keine Fakten vor." }, nutzung: { eingabeToken: 10, ausgabeToken: 2000 } }));
    expect((await t2000.g.ausfuehren(S.leitung, { funktion: "F4", eingabe: { zeitraum: ZR } })).status).toBe("fertig");
    expect(t2000.a.aufrufe[0].maxAusgabeTokens).toBe(2000);
    expect(t2000.l.stand("raum-a|0").credits.verbraucht).toBe(1);

    const tNullKurz = bauF4(() => ({ ausgabe: { text: "Es liegen keine Fakten vor." }, nutzung: { eingabeToken: 10, ausgabeToken: null } }));
    expect((await tNullKurz.g.ausfuehren(S.leitung, { funktion: "F4", eingabe: { zeitraum: ZR } })).status).toBe("fertig");

    const tNullLang = bauF4(() => ({ ausgabe: { text: "x".repeat(2001) }, nutzung: { eingabeToken: 10, ausgabeToken: null } }));
    expect(await tNullLang.g.ausfuehren(S.leitung, { funktion: "F4", eingabe: { zeitraum: ZR } }))
      .toMatchObject({ status: "rueckfall", rueckfall: { code: "KI_GROESSE" } });
    expect(tNullLang.l.stand("raum-a|0").credits.verbraucht).toBe(0);

    /* Ausgabe knapp über F4-Limit (2001 > 2000) wird trotz globaler Vorgabe 8000 verworfen (KI_GROESSE, 0 Cr). */
    const tLang = bauF4(() => ({ ausgabe: { text: "Es liegen keine Fakten vor." }, nutzung: { eingabeToken: 10, ausgabeToken: 2001 } }));
    const rLang = await tLang.g.ausfuehren(S.leitung, { funktion: "F4", eingabe: { zeitraum: ZR } });
    expect(rLang).toMatchObject({ status: "rueckfall", rueckfall: { code: "KI_GROESSE" } });
    expect(tLang.a.aufrufe[0].maxAusgabeTokens).toBe(2000);
    expect(tLang.l.stand("raum-a|0").credits.verbraucht).toBe(0);

    /* Adapter-Rahmen anbieter.mjs blockiert ausgabeToken: 2001 bei maxAusgabeTokens: 2000 ohne Retry. */
    const spyAnbieter = {
      id: "probe",
      modellOrt: "extern",
      erzeuge: vi.fn(async () => ({ ausgabe: { text: "Es liegen keine Fakten vor." }, nutzung: { eingabeToken: 10, ausgabeToken: 2001 } })),
    };
    await expect(aufrufen({
      anbieter: spyAnbieter,
      eingabe: { funktion: "F4", stufe: 1, schemaVersion: "1.0", paket: { fakten: [] }, fremdtext: null, modellKennung: "platzhalter-stufe-1", maxAusgabeTokens: 2000 },
      zeitJeVersuchMs: 1000,
      maxWiederholungen: 2,
      deadline: T0 + 5000,
      jetzt: () => T0,
      schlafen: () => Promise.resolve(),
    })).rejects.toMatchObject({ klasse: "zu_gross" });
    expect(spyAnbieter.erzeuge).toHaveBeenCalledTimes(1);
  });

  it("9. tageslimitCredits & Limits({ tageslimitMinCredits }): Default 0 unverändert, Assist-Floor 150 erlaubt 150 E bei 500 Cr, deckelt bei Monatslimit & weist ungültige Werte ab", () => {
    expect(LIMITS.ASSIST_TAGESLIMIT_MIN_CREDITS).toBe(150);
    expect(LIMITS.tageslimitCredits(500)).toBe(125);
    expect(LIMITS.tageslimitCredits(500, 0.25, 0)).toBe(125);
    expect(LIMITS.tageslimitCredits(500, 0.25, LIMITS.ASSIST_TAGESLIMIT_MIN_CREDITS)).toBe(150);
    expect(LIMITS.tageslimitCredits(100, 0.25, 150)).toBe(100);
    expect(LIMITS.tageslimitCredits(0, 0.25, 150)).toBe(0);
    expect(LIMITS.tageslimitCredits(1000, 0.25, 150)).toBe(250);

    let zeit = T0;
    const basis = {
      jetzt: () => zeit,
      tarifFuer: () => "intelligence",
      grenzenFuer: () => ({ credits: 500, budgetMikroEuro: 10_000_000 }),
      gesamtTagesCredits: 10000,
      gesamtHartTagesCredits: 20000,
      parallelJeBetrieb: 10,
      personJeStunde: { leitung: 100 },
      personJeTag: { leitung: 100 },
    };

    /* Default tageslimitMinCredits = 0 → 500 * 0.25 = 125 sperrt 150. */
    const legacy = testLimits(basis);
    expect(legacy.stand("b-assist").tagesRest).toBe(125);
    expect(legacy.reservieren({ betrieb: "b-assist", person: "p1", rolle: "leitung", klasse: "B", tokens: 0, fingerprint: "leg-1", credits: 150 }))
      .toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "betrieb_tag" });

    /* Explizit konfiguriert: ASSIST_TAGESLIMIT_MIN_CREDITS (150) erlaubt 150 E bei 500 Cr, sperrt danach am selben Tag, und > 500 monatlich. */
    const assist = testLimits({ ...basis, tageslimitMinCredits: LIMITS.ASSIST_TAGESLIMIT_MIN_CREDITS });
    expect(assist.stand("b-assist").tagesRest).toBe(150);
    const r1 = assist.reservieren({ betrieb: "b-assist", person: "p1", rolle: "leitung", klasse: "B", tokens: 0, fingerprint: "ass-1", credits: 150 });
    expect(r1.ok).toBe(true);
    assist.abschliessen(r1.beleg, { verbraucht: true });
    expect(assist.stand("b-assist").tagesRest).toBe(0);
    expect(assist.reservieren({ betrieb: "b-assist", person: "p1", rolle: "leitung", klasse: "B", tokens: 0, fingerprint: "ass-2", credits: 1 }))
      .toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "betrieb_tag" });

    zeit += 24 * 3600_000;
    const r2 = assist.reservieren({ betrieb: "b-assist", person: "p1", rolle: "leitung", klasse: "B", tokens: 0, fingerprint: "ass-3", credits: 150 });
    expect(r2.ok).toBe(true);
    assist.abschliessen(r2.beleg, { verbraucht: true });
    zeit += 24 * 3600_000;
    const r3 = assist.reservieren({ betrieb: "b-assist", person: "p1", rolle: "leitung", klasse: "B", tokens: 0, fingerprint: "ass-4", credits: 150 });
    expect(r3.ok).toBe(true);
    assist.abschliessen(r3.beleg, { verbraucht: true });
    zeit += 24 * 3600_000;
    /* 450 verbraucht, 50 übrig im Monat → 51 scheitert am Monatslimit (nie > 500). */
    expect(assist.reservieren({ betrieb: "b-assist", person: "p1", rolle: "leitung", klasse: "B", tokens: 0, fingerprint: "ass-5", credits: 51 }))
      .toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "credits" });
    expect(assist.reservieren({ betrieb: "b-assist", person: "p1", rolle: "leitung", klasse: "B", tokens: 0, fingerprint: "ass-6", credits: 50 }).ok).toBe(true);

    /* T-4: Deckelung bei credits=100 & tageslimitMinCredits=150 in stand() und reservieren(), Randwerte -0 / MAX_SAFE_INTEGER / 2**53. */
    const klein = testLimits({
      ...basis,
      grenzenFuer: () => ({ credits: 100, budgetMikroEuro: 10_000_000 }),
      tageslimitMinCredits: LIMITS.ASSIST_TAGESLIMIT_MIN_CREDITS,
    });
    expect(klein.stand("b-klein").tagesRest).toBe(100);
    expect(klein.reservieren({ betrieb: "b-klein", person: "p1", rolle: "leitung", klasse: "B", tokens: 0, fingerprint: "kl-1", credits: 101 }))
      .toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "credits" });
    expect(klein.reservieren({ betrieb: "b-klein", person: "p1", rolle: "leitung", klasse: "B", tokens: 0, fingerprint: "kl-2", credits: 100 }).ok).toBe(true);

    expect(LIMITS.tageslimitCredits(-0, 0.25, 0)).toBe(0);
    expect(LIMITS.tageslimitCredits(500, 0.25, -0)).toBe(125);
    expect(LIMITS.tageslimitCredits(Number.MAX_SAFE_INTEGER, 0.25, 0)).toBe(Math.floor(Number.MAX_SAFE_INTEGER * 0.25));
    expect(LIMITS.tageslimitCredits(Number.MAX_SAFE_INTEGER, 1, 0)).toBe(Number.MAX_SAFE_INTEGER);
    expect(() => LIMITS.tageslimitCredits(2 ** 53, 0.25, 0)).toThrow(expect.objectContaining({ code: "KI_LIMIT" }));
    expect(() => LIMITS.tageslimitCredits(500, 0.25, 2 ** 53)).toThrow(expect.objectContaining({ code: "KI_LIMIT" }));
    expect(() => testLimits({ ...basis, tageslimitMinCredits: 2 ** 53 })).toThrow(expect.objectContaining({ code: "KI_LIMIT" }));

    /* Ungültiges tarif.credits → kein Wurf in reservieren() ({ ok: false, code: "KI_LIMIT", grund: "tageslimit" }) und tagesRest=0 in stand(). */
    const defektTarif = testLimits({ ...basis, tageslimitMinCredits: LIMITS.ASSIST_TAGESLIMIT_MIN_CREDITS });
    vi.spyOn(defektTarif, "_tarif").mockReturnValue({ credits: 2 ** 53, budgetMikroEuro: 10_000_000 });
    expect(defektTarif.stand("b-defekt").tagesRest).toBe(0);
    expect(defektTarif.reservieren({ betrieb: "b-defekt", person: "p1", rolle: "leitung", klasse: "B", tokens: 0, fingerprint: "def-1", credits: 1 }))
      .toMatchObject({ ok: false, code: "KI_LIMIT", grund: "tageslimit" });

    /* Fail-closed Validierung: NaN, < 0, 1.5, Infinity, String, null. */
    for (const bad of [Number.NaN, -1, 1.5, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "150", null]) {
      expect(() => testLimits({ ...basis, tageslimitMinCredits: bad }), String(bad)).toThrow(expect.objectContaining({ code: "KI_LIMIT" }));
      expect(() => LIMITS.tageslimitCredits(500, 0.25, bad), String(bad)).toThrow(expect.objectContaining({ code: "KI_LIMIT" }));
    }
    for (const badMonat of [Number.NaN, -1, 1.5, Number.POSITIVE_INFINITY, "500", null, undefined]) {
      expect(() => LIMITS.tageslimitCredits(badMonat, 0.25, 0), String(badMonat)).toThrow(expect.objectContaining({ code: "KI_LIMIT" }));
    }
    for (const badAnteil of [Number.NaN, 0, -0.1, 1.1, Number.POSITIVE_INFINITY, "0.25", null]) {
      expect(() => LIMITS.tageslimitCredits(500, badAnteil, 0), String(badAnteil)).toThrow(expect.objectContaining({ code: "KI_LIMIT" }));
    }
  });

  it("10. TARIFE_2027 bleibt unverändert (assist=500 Cr, apiBudget nicht gesetzt, budgetMikroEuro strikt null)", () => {
    expect(TARIFE_2027.assist.credits).toBe(500);
    for (const tarif of Object.values(TARIFE_2027)) {
      expect(tarif.budgetMikroEuro).toBeNull();
      expect(Object.hasOwn(tarif, "apiBudget")).toBe(false);
    }
  });
});
