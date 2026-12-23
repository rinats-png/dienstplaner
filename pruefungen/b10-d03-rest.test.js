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
import { AnbieterFehler } from "../server/lib/intelligence/gateway/anbieter.mjs";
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
});
