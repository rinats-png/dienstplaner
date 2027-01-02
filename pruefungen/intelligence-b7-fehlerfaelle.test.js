/* ==========================================================================
   § 4 B7-VERBRAUCHSLOGIK — ALLE 9 FEHLERFÄLLE, IDEMPOTENZ, TAGES-KOSTENDACH,
   REIHENFOLGE `abschliessen`, `vorab`/`alarme` WARNSTUFEN & `nachbuchungen`

   Verbindliche Regel (§ 4 Ergänzungsauftrag 22.12.2026):
   - Jeder fehlgeschlagene, abgebrochene oder nicht verwertbare Vorgang belastet
     den Kunden mit 0 Credits (Default `rueckbuchungBeiTechnischemFehler !== false`).
   - Interne tatsächliche / reservierte Providerkosten bleiben strikt getrennt
     gebucht und werden durch ein separates internes Tages-Kostendach
     (`gesamtHartTagesKostenMikroEuro`) gedeckelt.
   - HTTP 4xx (!== 429) und JSON-SyntaxError werden NICHT wiederholt.
   - `apiBudget` in `TARIFE_2027` bleibt strikt `null`.
   ========================================================================== */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { AnbieterFehler } from "../server/lib/intelligence/gateway/anbieter.mjs";
import * as LIVE from "../server/lib/intelligence/gateway/anbieter-live.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { alarmeBerechnen } from "../server/lib/intelligence/gateway/alarme.mjs";
import { TARIFE_2027 } from "../server/lib/intelligence/gateway/credits.mjs";
import { intelligenceImMonat } from "../server/lib/intelligence-buchung.mjs";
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
  [LIVE.LIVE_SCHLUESSEL_NAME]: "platzhalter-schluessel-" + "b".repeat(24),
});
const KONF_LIVE = () => ({
  freigabe: true,
  monatsbudget: 50,
  avv: { status: "bestaetigt", datum: "2026-11-01" },
});
const code = async (p) => { try { await p; return "ok"; } catch (e) { return e.code || String(e); } };

let seq = 0;
function bauen(o = {}) {
  const ereignisse = [];
  const limits = o.limits || testLimits({
    jetzt: () => T0,
    tarifFuer: () => "intelligence",
    gesamtTagesCredits: 10000,
    gesamtHartTagesCredits: 20000,
    gesamtHartTagesKostenMikroEuro: 100_000_000,
    tageslimitAnteil: 1,
    ...(o.limitKonfig || {}),
  });
  const anbieter = o.anbieter || erzeugeAttrappe({ modus: o.modus || "ok", skript: o.skript });
  const gw = erzeugeGateway({
    anbieter,
    ladeBestand: () => bestand(),
    schluesselbund: schluesselbundTest(),
    registry: registryTest(),
    versionen: VERSIONEN,
    limits,
    audit: erzeugeAudit({ senke: (e) => ereignisse.push(e), jetzt: () => T0 }),
    schalter: o.schalter || AN,
    betriebAktiv: o.betriebAktiv || (() => true),
    funktionenFreigegeben: ["F2", "F3"],
    faktenquelle: vollQuelle,
    namenspolitik: NAMENSPOLITIK_TEST,
    zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 2, minRestMs: 0, ...(o.zeiten || {}) },
    schlafen: () => Promise.resolve(),
    zufallId: () => `B7TestAuftrag${String(++seq).padStart(6, "0")}`,
    kostenMaxJeStufe: o.kostenMaxJeStufe || (() => KOSTEN_JE_STUFE),
    kostenIst: o.kostenIst || (() => 100_000),
    ...(o.extra || {}),
  });
  return { gw, anbieter, limits, ereignisse };
}

const anf = (extra = {}) => ({ funktion: "F2", eingabe: { zeitraum: ZR }, ...extra });

describe("§ 4 B7 — Alle 9 Fehlerfälle: 0 Kundencredits, interne Kosten getrennt gebucht", () => {
  let netz;
  beforeEach(() => { netz = vi.fn(() => { throw new Error("kein Netz"); }); vi.stubGlobal("fetch", netz); });
  afterEach(() => { expect(netz).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });

  it("Fall 1: Anbieterfehler 4xx (!== 429) ohne Retry (1 Versuch!) & 429/500/503 mit Retry → 0 Cr, interne Kosten gebucht", async () => {
    for (const status of [400, 401, 403, 404, 422]) {
      const tr = vi.fn(async () => ({ status, daten: { fehler: "secret" } }));
      const t = bauen({ anbieter: LIVE.erzeugeLiveAnbieter({ env: ENV_LIVE(), konfig: KONF_LIVE(), transport: tr }) });
      const r = await t.gw.ausfuehren(S.leitung, anf());
      expect(r.status, String(status)).toBe("rueckfall");
      expect(tr, String(status)).toHaveBeenCalledTimes(1); // KEIN 3×-Kosten-Retry!
      expect(t.limits.stand("raum-a|0").credits.verbraucht, String(status)).toBe(0);
      expect(t.limits.stand("raum-a|0").budget.verbrauchtMikroEuro, String(status)).toBe(KOSTEN_JE_STUFE);
      expect(t.ereignisse.find((e) => e.art === "ki.ende")).toMatchObject({
        credits: 0,
        creditsErstattet: 1,
        kostenMaxMikroEuro: KOSTEN_JE_STUFE,
        kostenUnbekannt: true,
        ausgeliefert: false,
      });
    }
    for (const status of [429, 500, 503]) {
      const tr = vi.fn(async () => ({ status, daten: { fehler: "busy" } }));
      const t = bauen({ anbieter: LIVE.erzeugeLiveAnbieter({ env: ENV_LIVE(), konfig: KONF_LIVE(), transport: tr }) });
      const r = await t.gw.ausfuehren(S.leitung, anf());
      expect(r.status, String(status)).toBe("rueckfall");
      expect(tr, String(status)).toHaveBeenCalledTimes(3);
      expect(t.limits.stand("raum-a|0").credits.verbraucht, String(status)).toBe(0);
      expect(t.limits.stand("raum-a|0").budget.verbrauchtMikroEuro, String(status)).toBe(3 * KOSTEN_JE_STUFE);
    }
  });

  it("Fall 2: Zeitüberschreitung (Timeout) → 0 Cr, interne Kosten gebucht, separates Tages-Kostendach sperrt 3. Versuch", async () => {
    const t = bauen({
      modus: "zeitueberschreitung",
      zeiten: { stufeMs: 25, deadlineMs: 1000, maxWiederholungen: 0 },
      limitKonfig: { gesamtHartTagesKostenMikroEuro: 2 * KOSTEN_JE_STUFE },
    });
    for (const tag of ["2026-11-01", "2026-11-02"]) {
      const r = await t.gw.ausfuehren(S.leitung, anf({ eingabe: { zeitraum: { von: tag, bis: ZR.bis } } }));
      expect(r).toMatchObject({ status: "rueckfall", rueckfall: { code: "KI_ZEIT" } });
    }
    expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(t.limits.gesamtStand().kostenTagMikroEuro).toBe(2 * KOSTEN_JE_STUFE);
    expect(await code(t.gw.ausfuehren(S.leitung, anf({ eingabe: { zeitraum: { von: "2026-11-03", bis: ZR.bis } } }))))
      .toBe("KI_KONTINGENT");
  });

  it("Fall 3: Technischer Abbruch (Pause vor Aufruf, während Retry, nach Prüfer-OK, AnhebungAbgelehnt) → 0 Cr", async () => {
    /* (a) vor Aufruf → 0 Cr, 0 € */
    const vor = bauen({ betriebAktiv: () => false });
    expect(await code(vor.gw.ausfuehren(S.leitung, anf()))).toBe("KI_PAUSIERT");
    expect(vor.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(vor.limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(0);

    /* (b) Abbruch während Retry → 0 Cr, 1× kostenMax bleibt */
    let schalterAn = true;
    const retry = bauen({
      schalter: { prozess: () => (schalterAn ? "an" : "aus"), laufzeit: () => "an" },
      modus: "skript",
      skript: () => { schalterAn = false; throw new AnbieterFehler("nicht_verfuegbar", "temp"); },
    });
    expect(await code(retry.gw.ausfuehren(S.leitung, anf()))).toBe("KI_AUS");
    expect(retry.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(retry.limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(KOSTEN_JE_STUFE);

    /* (c) Pause nach Prüfer-OK (vor Auslieferung) → 0 Cr (Aufrufe 1: Einstieg, 2: vor Schleife, 3: vorVersuch, 4: nach Prüfer-OK!) */
    let aktivZaehler = 0;
    const nachPruef = bauen({
      betriebAktiv: () => { aktivZaehler++; return aktivZaehler <= 3; },
      modus: "ok",
    });
    expect(await code(nachPruef.gw.ausfuehren(S.leitung, anf()))).toBe("KI_PAUSIERT");
    expect(nachPruef.anbieter.aufrufe).toHaveLength(1);
    expect(nachPruef.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(nachPruef.limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBeGreaterThan(0);

    /* (d) AnhebungAbgelehnt bei Eskalation → 0 Cr, ungedeckter Teil zurückgebucht (Stufe 1 Istkosten 100_000 µ€ bleiben) */
    const anh = bauen({
      modus: "falsche_zahl",
      zeiten: { maxWiederholungen: 0 },
      kostenMaxJeStufe: (stufe) => (stufe === 1 ? 3_000_000 : 6_000_000), // 3 + 6 = 9 > 8 € Budget!
    });
    const r = await anh.gw.ausfuehren(S.leitung, anf({ creditsFreigabe: 8 }));
    expect(r).toMatchObject({ status: "rueckfall", rueckfall: { code: "KI_KONTINGENT" } });
    expect(anh.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(anh.limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(100_000);
    expect(anh.ereignisse.find((e) => e.art === "ki.ende")).toMatchObject({
      credits: 0,
      creditsErstattet: 1,
      kostenIstMikroEuro: 100_000,
      kostenMaxMikroEuro: 3_000_000,
      kostenUnbekannt: false,
      ausgeliefert: false,
    });
  });

  it("Fall 4: Ungültige Modellantwort (schema, kaputt, leer, Array, inhaltlicher Prüferfehler über alle 3 Stufen) → 0 Cr", async () => {
    for (const opts of [
      { modus: "skript", skript: () => { throw new AnbieterFehler("schema", "bad"); } },
      { modus: "kaputt" },
      { modus: "leer" },
      { modus: "skript", skript: () => ({ ausgabe: ["kein-objekt"] }) },
      { modus: "falsche_zahl" },
    ]) {
      const t = bauen({ ...opts, zeiten: { maxWiederholungen: 0 } });
      const r = await t.gw.ausfuehren(S.leitung, anf({ creditsFreigabe: 40 }));
      expect(r.status).toBe("rueckfall");
      expect(t.limits.stand("raum-a|0").credits.verbraucht, JSON.stringify(opts)).toBe(0);
      expect(t.limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBeGreaterThan(0);
      if (opts.modus === "falsche_zahl") {
        expect(t.ereignisse.find((e) => e.art === "ki.ende")).toMatchObject({ credits: 0, creditsErstattet: 40, ausgeliefert: false });
      }
    }
  });

  it("Fall 5: Nicht auswertbare Antwort (JSON-SyntaxError ohne Retry, daten: null, abbruch: laenge, zu groß) → 0 Cr", async () => {
    const syntaxTr = vi.fn(async () => { throw new SyntaxError("Unexpected token < in JSON"); });
    const tSyntax = bauen({ anbieter: LIVE.erzeugeLiveAnbieter({ env: ENV_LIVE(), konfig: KONF_LIVE(), transport: syntaxTr }) });
    const rSyntax = await tSyntax.gw.ausfuehren(S.leitung, anf());
    expect(rSyntax.status).toBe("rueckfall");
    expect(syntaxTr).toHaveBeenCalledTimes(1); // KEIN Retry bei JSON-SyntaxError!
    expect(tSyntax.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(tSyntax.limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(KOSTEN_JE_STUFE);

    for (const roh of [
      { status: 200, daten: null },
      { status: 200, daten: { ausgabe: { text: "abgeschnitten" }, abbruch: "laenge" } },
      { status: 200, daten: { ausgabe: { text: "Es liegen keine Fakten vor." }, nutzung: { ausgabeToken: 999999 } } },
    ]) {
      const tr = vi.fn(async () => roh);
      const t = bauen({ anbieter: LIVE.erzeugeLiveAnbieter({ env: ENV_LIVE(), konfig: KONF_LIVE(), transport: tr }) });
      const r = await t.gw.ausfuehren(S.leitung, anf());
      expect(r.status).toBe("rueckfall");
      expect(t.limits.stand("raum-a|0").credits.verbraucht, JSON.stringify(roh)).toBe(0);
      expect(t.limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(KOSTEN_JE_STUFE);
    }
  });

  it("Fall 6: Wiederholungsversuche — Erfolg bucht 1× Stufe; kompletter Fehlschlag bucht 0 Cr & 3× kostenMax", async () => {
    let n = 0;
    const okNachRetry = bauen({
      modus: "skript",
      skript: () => {
        n++;
        if (n === 1) throw new AnbieterFehler("begrenzt", "429");
        return { ausgabe: { text: "Es liegen keine Fakten vor." }, nutzung: { eingabeToken: 10, ausgabeToken: 5 } };
      },
    });
    const rOk = await okNachRetry.gw.ausfuehren(S.leitung, anf());
    expect(rOk.status).toBe("fertig");
    expect(okNachRetry.limits.stand("raum-a|0").credits.verbraucht).toBe(1);
    expect(okNachRetry.ereignisse.find((e) => e.art === "ki.ende")).toMatchObject({ credits: 1, ausgeliefert: true });

    const failRetry = bauen({ modus: "begrenzt" });
    const rFail = await failRetry.gw.ausfuehren(S.leitung, anf());
    expect(rFail.status).toBe("rueckfall");
    expect(failRetry.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(failRetry.limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(3 * KOSTEN_JE_STUFE);
  });

  it("Fall 7: Idempotenz bei parallelen identischen Requests mit idempotenz-Key → 1 Aufruf, 1 Buchung", async () => {
    let loese;
    const zaehler = vi.fn(() => new Promise((r) => { loese = r; }));
    const t = bauen({ anbieter: { id: "slow", modellOrt: "extern", erzeuge: zaehler } });
    const a1 = t.gw.ausfuehren(S.leitung, anf({ idempotenz: "req-dup-001" }));
    const a2 = t.gw.ausfuehren(S.leitung, anf({ idempotenz: "req-dup-001" }));
    await new Promise((r) => setTimeout(r, 15));
    loese({ ausgabe: { text: "Es liegen keine Fakten vor." }, nutzung: { eingabeToken: 10, ausgabeToken: 5 } });
    const [r1, r2] = await Promise.all([a1, a2]);
    expect(r1.status).toBe("fertig");
    expect(r2).toEqual(r1);
    expect(zaehler).toHaveBeenCalledTimes(1);
    expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(1);
  });

  it("Fall 8: Netzwerkunterbrechung (TypeError fetch failed / ECONNRESET) → 0 Cr, 3× kostenMax, kein Leak", async () => {
    const tr = vi.fn(async () => { throw new TypeError("fetch failed: ECONNRESET Anna Weberknecht"); });
    const t = bauen({ anbieter: LIVE.erzeugeLiveAnbieter({ env: ENV_LIVE(), konfig: KONF_LIVE(), transport: tr }) });
    const r = await t.gw.ausfuehren(S.leitung, anf());
    expect(r.status).toBe("rueckfall");
    expect(tr).toHaveBeenCalledTimes(3);
    expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(t.limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(3 * KOSTEN_JE_STUFE);
    expect(JSON.stringify(r) + JSON.stringify(t.ereignisse)).not.toMatch(/ECONNRESET|Weberknecht|Anna/);
  });

  it("Fall 9: Serverseitige Exception nach vorVersuch (z. B. Ergebnis-Speicher wirft) → Exception propagiert, 0 Cr, Kosten bleiben", async () => {
    const kaputtSpeicher = {
      modus: "an",
      macKennung: schluesselbundTest().stand().mac.kennung,
      async lesen() { return null; },
      async verwerfen() {},
      async schreiben() { throw new Error("Speicher voll"); },
      async kontextSchreiben() { return "ctx-1"; },
    };
    const t = bauen({
      extra: {
        ergebnisSpeicher: kaputtSpeicher,
        kiVersionen: { prompt: "p1", pruefer: "v1", bausteinKatalog: "k1", routerRegistry: "rr1" },
      },
    });
    await expect(t.gw.ausfuehren(S.leitung, anf())).rejects.toThrow("Speicher voll");
    expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(t.limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(100_000);
  });
});

describe("§ 4 Begleitfixes: limits.abschliessen-Reihenfolge, vorab/alarme Warnstufen, nachbuchungen-Budget", () => {
  it("abschliessen wendet gedeckt VOR nurCreditsZurueck an (kein negativer Drift bei gekürzter Stufenanhebung)", () => {
    const l = testLimits({
      jetzt: () => T0,
      tarifFuer: () => "intelligence",
      gesamtTagesCredits: 1000,
      gesamtHartTagesCredits: 2000,
      tageslimitAnteil: 1,
    });
    const res = l.reservieren({ betrieb: "b1", person: "p1", rolle: "leitung", klasse: "B", tokens: 0, fingerprint: "fp1", credits: 1, kostenMaxMikroEuro: 500_000 });
    expect(res.ok).toBe(true);
    expect(l.anheben(res.beleg, { credits: 8, kostenMaxMikroEuro: 1_500_000 }).ok).toBe(true);
    /* Nur Stufe 1 (1 Cr, 500_000 µ€) war gedeckt, Stufe 2 (8 Cr, 1_500_000 µ€) wurde angehoben aber nicht gerufen */
    l.abschliessen(res.beleg, {
      verbraucht: true,
      gedeckt: { credits: 1, kostenMax: 500_000 },
      nurCreditsZurueck: 1,
    });
    expect(l.stand("b1").credits.verbraucht).toBe(0);
    expect(l.stand("b1").budget.verbrauchtMikroEuro).toBe(500_000);
    expect(l.gesamtStand().creditsTag).toBe(0);
    expect(l.gesamtStand().kostenTagMikroEuro).toBe(500_000);
  });

  it("vorab() & alarmeBerechnen() respektieren warnstufen [75, 90, 100]", () => {
    const l = testLimits({
      jetzt: () => T0,
      tarifFuer: () => "intelligence",
      gesamtTagesCredits: 10000,
      gesamtHartTagesCredits: 20000,
      tageslimitAnteil: 1,
      warnstufen: [75, 90, 100],
    });
    const res = l.reservieren({ betrieb: "b2", person: "p1", rolle: "leitung", klasse: "B", tokens: 0, fingerprint: "fp2", credits: 720, kostenMaxMikroEuro: 0 });
    expect(res.ok).toBe(true);
    expect(l.vorab("b2", 1, 0).warnstufeNach).toBe(0);
    expect(l.vorab("b2", 30, 0).warnstufeNach).toBe(75);
    expect(alarmeBerechnen({ betrieb: { anteilCredits: 0.72 }, warnstufen: [75, 90, 100] })).toEqual([]);
    expect(alarmeBerechnen({ betrieb: { anteilCredits: 0.75 }, warnstufen: [75, 90, 100] })).toEqual([
      { ebene: "betrieb", code: "CREDITS_75", stufe: "hinweis" },
    ]);
  });

  it("TARIFE_2027 hält budgetMikroEuro strikt null; intelligenceImMonat bleibt fail-closed null bis Freigabe", () => {
    for (const t of Object.values(TARIFE_2027)) {
      expect(t.budgetMikroEuro).toBeNull();
    }
    const m = {
      id: "b-nb",
      preisgestaltung: {
        intelligence: {
          tarif: "assist",
          ab: "2027-01",
          zustimmung: { von: "GF", datum: "2027-01-01" },
          nachbuchungen: [{ monat: "2027-01", paketId: "nach_500", anzahl: 1, zustimmung: { von: "GF", datum: "2027-01-02" } }],
        },
      },
    };
    const g = intelligenceImMonat("2026-12-21", m, "2027-01");
    expect(g).toMatchObject({ creditsGesamt: 1000, budgetMikroEuro: null });
  });

  it("M1: offener Live-Adapter bzw. requireHartTagesKosten startet nicht ohne gesamtHartTagesKostenMikroEuro", () => {
    const limitsOhneDach = testLimits({
      jetzt: () => T0,
      tarifFuer: () => "intelligence",
      gesamtTagesCredits: 1000,
      gesamtHartTagesCredits: 2000,
    });
    expect(() => bauen({ limits: limitsOhneDach, extra: { requireHartTagesKosten: true } })).toThrow(/Tages-Kostendach|gesamtHartTagesKostenMikroEuro/);
    expect(() => bauen({
      limits: limitsOhneDach,
      anbieter: LIVE.erzeugeLiveAnbieter({ env: ENV_LIVE(), konfig: KONF_LIVE(), transport: async () => ({ status: 200, daten: { ausgabe: { text: "ok" } } }) }),
    })).toThrow(/Tages-Kostendach|gesamtHartTagesKostenMikroEuro/);
  });

  it("M1/Minor: idempotenz-Key kollidiert nicht bei unterschiedlichem Payload", async () => {
    const zaehler = vi.fn(async () => ({ ausgabe: { text: "Es liegen keine Fakten vor." }, nutzung: { eingabeToken: 10, ausgabeToken: 5 } }));
    const t = bauen({ anbieter: { id: "dup", modellOrt: "extern", erzeuge: zaehler } });
    const [r1, r2] = await Promise.all([
      t.gw.ausfuehren(S.leitung, anf({ idempotenz: "req-same", eingabe: { zeitraum: { von: "2026-11-01", bis: "2026-11-10" } } })),
      t.gw.ausfuehren(S.leitung, anf({ idempotenz: "req-same", eingabe: { zeitraum: { von: "2026-11-02", bis: "2026-11-11" } } })),
    ]);
    expect(r1.status).toBe("fertig");
    expect(r2.status).toBe("fertig");
    expect(zaehler).toHaveBeenCalledTimes(2);
  });
});

describe("E22-B7-AUDIT: Lückenfixes für alle 9 Fehlerfälle, ZDR/Klarnamen-Pause & Null-Budget", () => {
  const KN_POLITIK = Object.freeze({
    version: "np-kn-1",
    modus: "klarnamen_mit_id",
    identitaet: "interne_id_pflicht",
    namensgleichheit: "nur_id_aufloesung",
    mandantentrennung: "raum_und_betrieb",
    gesundheit: "strikt_sperren",
    training: "verboten",
    loeschfristTageMax: 7,
  });
  let netz;
  beforeEach(() => { netz = vi.fn(() => { throw new Error("kein Netz"); }); vi.stubGlobal("fetch", netz); });
  afterEach(() => { expect(netz).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });

  it("Timeout-Abarten (AbortError, TimeoutError, HTTP 408) → 1 Versuch (kein Retry), KI_ZEIT, 0 Cr, kein Leak", async () => {
    const abortErr = Object.assign(new Error("aborted Anna Weberknecht"), { name: "AbortError" });
    const timeoutErr = Object.assign(new Error("timed out Anna Weberknecht"), { name: "TimeoutError" });
    for (const trFn of [
      async () => { throw abortErr; },
      async () => { throw timeoutErr; },
      async () => ({ status: 408, daten: { fehler: "Anna Weberknecht" } }),
    ]) {
      const tr = vi.fn(trFn);
      const t = bauen({ anbieter: LIVE.erzeugeLiveAnbieter({ env: ENV_LIVE(), konfig: KONF_LIVE(), transport: tr }) });
      const r = await t.gw.ausfuehren(S.leitung, anf());
      expect(r).toMatchObject({ status: "rueckfall", rueckfall: { code: "KI_ZEIT" } });
      expect(tr).toHaveBeenCalledTimes(1);
      expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
      expect(JSON.stringify(r) + JSON.stringify(t.ereignisse)).not.toMatch(/Weberknecht|Anna/);
    }
  });

  it("HTTP 413 (Größenlimit) → 1 Versuch, KI_GROESSE, 0 Cr; 502/504 → KI_ANBIETER, 0 Cr, kein Leak", async () => {
    const tr413 = vi.fn(async () => ({ status: 413, daten: { fehler: "Anna Weberknecht" } }));
    const t413 = bauen({ anbieter: LIVE.erzeugeLiveAnbieter({ env: ENV_LIVE(), konfig: KONF_LIVE(), transport: tr413 }) });
    const r413 = await t413.gw.ausfuehren(S.leitung, anf());
    expect(r413).toMatchObject({ status: "rueckfall", rueckfall: { code: "KI_GROESSE" } });
    expect(tr413).toHaveBeenCalledTimes(1);
    expect(t413.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(JSON.stringify(r413) + JSON.stringify(t413.ereignisse)).not.toMatch(/Weberknecht|Anna/);

    for (const status of [502, 504]) {
      const tr = vi.fn(async () => ({ status, daten: { fehler: "Anna Weberknecht" } }));
      const t = bauen({ anbieter: LIVE.erzeugeLiveAnbieter({ env: ENV_LIVE(), konfig: KONF_LIVE(), transport: tr }) });
      const r = await t.gw.ausfuehren(S.leitung, anf());
      expect(r, String(status)).toMatchObject({ status: "rueckfall", rueckfall: { code: "KI_ANBIETER" } });
      expect(tr, String(status)).toHaveBeenCalledTimes(3);
      expect(t.limits.stand("raum-a|0").credits.verbraucht, String(status)).toBe(0);
      expect(JSON.stringify(r) + JSON.stringify(t.ereignisse)).not.toMatch(/Weberknecht|Anna/);
    }
  });

  it("Leere/ungültige Schema-Antworten ({ text: '   ' }, { bausteine: [] }, { bausteine: [null] }, { bausteine: [{ id: 1 }] }) → 1 Versuch, keine Eskalation, 0 Cr", async () => {
    for (const ausgabe of [{ text: "" }, { text: "   \n\t " }, { bausteine: [] }, { bausteine: [null] }, { bausteine: [{ id: 1 }] }]) {
      const tr = vi.fn(async () => ({ status: 200, daten: { ausgabe, nutzung: { eingabeToken: 10, ausgabeToken: 5 } } }));
      const t = bauen({ anbieter: LIVE.erzeugeLiveAnbieter({ env: ENV_LIVE(), konfig: KONF_LIVE(), transport: tr }) });
      const r = await t.gw.ausfuehren(S.leitung, anf({ creditsFreigabe: 40 }));
      expect(r, JSON.stringify(ausgabe)).toMatchObject({ status: "rueckfall", rueckfall: { code: "KI_ANBIETER" } });
      expect(tr, JSON.stringify(ausgabe)).toHaveBeenCalledTimes(1);
      expect(t.limits.stand("raum-a|0").credits.verbraucht, JSON.stringify(ausgabe)).toBe(0);
    }
  });

  it("Auth-Fehler (statisch geschlossener Live-Adapter ohne gültigen Schlüssel) → 0 Cr, 0 € Budgetverbrauch, kein Transportaufruf", async () => {
    const tr = vi.fn(async () => ({ status: 200, daten: { ausgabe: { text: "Es liegen keine Fakten vor." } } }));
    const a = LIVE.erzeugeLiveAnbieter({ env: { [LIVE.LIVE_SCHALTER_NAME]: "ja", [LIVE.LIVE_SCHLUESSEL_NAME]: "kurz" }, konfig: KONF_LIVE(), transport: tr });
    const t = bauen({ anbieter: a });
    const r = await t.gw.ausfuehren(S.leitung, anf());
    expect(r).toMatchObject({ status: "rueckfall", rueckfall: { code: "KI_NICHT_FREIGEGEBEN" } });
    expect(tr).not.toHaveBeenCalled();
    expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(t.limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(0);
    expect(t.limits.gesamtStand().kostenTagMikroEuro).toBe(0);
  });

  it("Budget-/Abo-Erschöpfung (kein Tarif, Monatsbudget erschöpft, ausfuehrenDegradiert) → 0 Cr, 0 €, kein Aufruf", async () => {
    const ohneAbo = bauen({ limitKonfig: { tarifFuer: () => null } });
    const rOhne = await ohneAbo.gw.ausfuehrenDegradiert(S.leitung, anf());
    expect(rOhne).toMatchObject({ status: "rueckfall", rueckfall: { code: "KI_KONTINGENT" } });
    expect(ohneAbo.anbieter.aufrufe).toHaveLength(0);
    expect(ohneAbo.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(ohneAbo.limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(0);

    const budgetVoll = bauen({
      limitKonfig: { grenzenFuer: () => ({ credits: 1000, budgetMikroEuro: KOSTEN_JE_STUFE - 1 }) },
    });
    const rVoll = await budgetVoll.gw.ausfuehrenDegradiert(S.leitung, anf());
    expect(rVoll).toMatchObject({ status: "rueckfall", rueckfall: { code: "KI_KONTINGENT" } });
    expect(budgetVoll.anbieter.aufrufe).toHaveLength(0);
    expect(budgetVoll.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(budgetVoll.limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(0);
  });

  it("Abbruch während klarnamenGate.pruefeFreigabe im Live-Adapter verhindert Transportaufruf; laufender Call wird bei Klarnamen-Pause abgebrochen", async () => {
    const ctrl = new AbortController();
    const tr = vi.fn(async () => ({ status: 200, daten: { ausgabe: { text: "Es liegen keine Fakten vor." } } }));
    const live = LIVE.erzeugeLiveAnbieter({
      env: ENV_LIVE(),
      konfig: KONF_LIVE(),
      transport: tr,
      klarnamenGate: {
        zeroTraining: true,
        loeschfristTage: 7,
        pruefeFreigabe: async () => { ctrl.abort(); return true; },
      },
    });
    await expect(live.erzeuge({
      funktion: "F2",
      stufe: 1,
      schemaVersion: "1.0",
      paket: { fakten: [] },
      fremdtext: null,
      modellKennung: "platzhalter-stufe-1",
      maxAusgabeTokens: 800,
      signal: ctrl.signal,
    })).rejects.toMatchObject({ klasse: "zeit" });
    expect(tr).not.toHaveBeenCalled();

    let gateFrei = true;
    const t = bauen({
      modus: "zeitueberschreitung",
      zeiten: { stufeMs: 5000, deadlineMs: 5000, schalterTaktMs: 15, maxWiederholungen: 0 },
      extra: {
        klarnamenPolitik: KN_POLITIK,
        klarnamenGate: async () => ({ erlaubt: gateFrei }),
      },
    });
    setTimeout(() => { gateFrei = false; }, 20);
    expect(await code(t.gw.ausfuehren(S.leitung, anf()))).toBe("KI_PAUSIERT");
    expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
  });
});
