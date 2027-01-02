/* ==========================================================================
   INTELLIGENCE-GATEWAY — PERSISTENZ DER ZÄHLER, ALARME (WP-I15, Rest)

   Append-only Ereignisse + Rollup über das Ablage-Interface, race-sicher unter der Raumsperre
   (raumsperre.mjs), idempotent nach Absturz, Neustart lädt den Stand; fail closed für Nicht-A;
   Alarme als reine Funktion.

   Nachtrag Stufe 1 (Credits, Betreiberentscheidung 03.12.2026): Ereignisse v2 tragen Credits (cr) und Kosten in
   Mikroeuro (k) statt IE; der Rollup v2 summiert crMonat/crTag/kMonat. Ein Speicherausfall sperrt jetzt JEDE Klasse
   (auch A, streng). Betriebsalarme: CREDITS_/BUDGET_ 70/90/100 (keine 110 mehr). Die Überführung der Altzähler
   (v1/IE) prüft pruefungen/intelligence-credits.test.js.
   ========================================================================== */

import { describe, it, expect, afterAll, vi } from "vitest";

// Dateiablage mit fsync: unter Last (viele Prüfdateien parallel) braucht das Zeit.
vi.setConfig({ testTimeout: 30000 });
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { erzeugeZaehlerSpeicher, ROLLUP_SCHLUESSEL, SPERR_RAUM } from "../server/lib/intelligence/gateway/zaehlerspeicher.mjs";
import { alarmeBerechnen } from "../server/lib/intelligence/gateway/alarme.mjs";
import { Limits } from "../server/lib/intelligence/gateway/limits.mjs";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { unterRaumsperre } from "../server/lib/raumsperre.mjs";
import { SCHLUESSEL, VERSIONEN, ZR, bestand, S, vollQuelle, schluesselbundTest, registryTest, KOSTEN_TEST, testLimits } from "./intelligence-gateway-fixture.mjs";
/* Nachtrag I-a/I-b (Review W10): Gateways nur mit Kostenrechner (KOSTEN_TEST) und bereiten Limits (testLimits: Senke + geladener Stand). */

const T0 = Date.UTC(2026, 10, 15, 10, 0, 0);
const B = "0123456789abcdef";
const ev = (o = {}) => ({ t: T0, b: B, tag: "2026-11-15", monat: "2026-11", cr: 1, k: 0, ...o });

function speicherStore() {
  const m = new Map();
  return {
    m, ausfall: false, loeschenAusfall: false, zaehlerSchreiben: 0,
    async get(k) { if (this.ausfall) throw new Error("Platte"); return m.has(k) ? structuredClone(m.get(k)) : null; },
    async setJSON(k, v) { if (this.ausfall) throw new Error("Platte"); this.zaehlerSchreiben++; m.set(k, structuredClone(v)); },
    async delete(k) { if (this.ausfall || this.loeschenAusfall) throw new Error("Platte"); m.delete(k); },
    async list({ prefix = "" } = {}) { if (this.ausfall) throw new Error("Platte"); return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })), directories: [] }; },
  };
}
const ohneSperre = (raum, arbeit) => Promise.resolve().then(arbeit);

describe("Zähler-Speicher: append-only + Rollup", () => {
  it("Z1 jedes Ereignis ist ein eigener Schlüssel (nie überschrieben), ohne Person und Raum im Klartext", async () => {
    const store = speicherStore();
    const z = erzeugeZaehlerSpeicher({ store, unterSperre: ohneSperre });
    await Promise.all([z.senke(ev()), z.senke(ev()), z.senke(ev())]);
    const keys = [...store.m.keys()];
    expect(keys.length).toBe(3);
    expect(new Set(keys).size).toBe(3);
    expect(keys.every((k) => k.startsWith("ki:zaehler:ev:2026-11-15:"))).toBe(true);
    expect(Object.keys(store.m.get(keys[0])).sort()).toEqual(["b", "cr", "k", "monat", "t", "tag", "v"]);
  });
  it("ungültige Ereignisse werden abgelehnt (Hash, Tag, Monat, Größe, Typ)", async () => {
    const z = erzeugeZaehlerSpeicher({ store: speicherStore(), unterSperre: ohneSperre });
    for (const schlecht of [ev({ b: "Anna Weberknecht" }), ev({ tag: "morgen" }), ev({ monat: "2026-12" }), ev({ cr: 1.5 }), ev({ cr: 99999 }), ev({ t: NaN }), ev({ cr: "1" }), ev({ k: 0.5 }), ev({ ie: 1 })])
      await expect(z.senke(schlecht), JSON.stringify(schlecht)).rejects.toThrow();
  });
  it("Zusammenfassen summiert, löscht die Ereignisse, ist wiederholbar (Idempotenz)", async () => {
    const store = speicherStore();
    const z = erzeugeZaehlerSpeicher({ store, unterSperre: ohneSperre });
    await z.senke(ev({ cr: 3, t: T0 })); await z.senke(ev({ cr: 7, t: T0 + 1 })); await z.senke(ev({ cr: -3, t: T0 + 2 }));
    const r = await z.zusammenfassen();
    expect(r.betriebe[B]).toMatchObject({ monat: "2026-11", tag: "2026-11-15", crMonat: 7, crTag: 7 });
    expect(r.gesamt).toEqual({ tag: "2026-11-15", cr: 7, kTag: 0 });
    expect([...store.m.keys()]).toEqual([ROLLUP_SCHLUESSEL]);
    const r2 = await z.zusammenfassen();
    expect(r2.betriebe[B].crMonat).toBe(7);
  });
  it("Z2 Absturz zwischen Rollup-Schreiben und Löschen: nichts wird doppelt gezählt", async () => {
    const store = speicherStore();
    const z = erzeugeZaehlerSpeicher({ store, unterSperre: ohneSperre });
    await z.senke(ev({ cr: 3 })); await z.senke(ev({ cr: 4, t: T0 + 1 }));
    store.loeschenAusfall = true;                                   // Rollup geschrieben, Ereignisse bleiben liegen
    await z.zusammenfassen();
    expect([...store.m.keys()].filter((k) => k.includes(":ev:")).length).toBe(2);
    await z.zusammenfassen();                                        // noch einmal, Löschen schlägt weiter fehl
    expect((await z.zusammenfassen()).betriebe[B].crMonat).toBe(7);
    store.loeschenAusfall = false;
    await z.senke(ev({ cr: 1, t: T0 + 2 }));
    expect((await z.zusammenfassen()).betriebe[B].crMonat).toBe(8);
    expect([...store.m.keys()]).toEqual([ROLLUP_SCHLUESSEL]);
  });
  it("Monats- und Tageswechsel: neuer Monat/Tag setzt den jeweiligen Zähler zurück; verspätete alte Ereignisse zählen nicht in den neuen", async () => {
    const z = erzeugeZaehlerSpeicher({ store: speicherStore(), unterSperre: ohneSperre });
    await z.senke(ev({ cr: 5 }));
    await z.senke(ev({ cr: 2, tag: "2026-11-16", t: T0 + 1 }));
    await z.senke(ev({ cr: 1, tag: "2026-12-01", monat: "2026-12", t: T0 + 2 }));
    await z.senke(ev({ cr: 9, tag: "2026-11-16", t: T0 + 3 }));     // verspätet, alter Monat
    const r = await z.zusammenfassen();
    expect(r.betriebe[B]).toMatchObject({ monat: "2026-12", tag: "2026-12-01", crMonat: 1, crTag: 1 });
  });
  it("Z3 beschädigte Ereignisse werden übersprungen und entfernt, nicht mitgezählt", async () => {
    const store = speicherStore();
    const z = erzeugeZaehlerSpeicher({ store, unterSperre: ohneSperre });
    await z.senke(ev({ cr: 2 }));
    store.m.set("ki:zaehler:ev:2026-11-15:0000000000001-bad", { v: 1, t: 1, b: "x", ie: 1e9 });
    store.m.set("ki:zaehler:ev:2026-11-15:0000000000002-bad", "kaputt");
    const r = await z.zusammenfassen();
    expect(r.betriebe[B].crMonat).toBe(2);
    expect([...store.m.keys()]).toEqual([ROLLUP_SCHLUESSEL]);
  });
  it("beschädigter Rollup → wirft und bleibt unangetastet (fail closed, Z5); die Ereignisse werden nicht gelöscht", async () => {
    const store = speicherStore();
    const z = erzeugeZaehlerSpeicher({ store, unterSperre: ohneSperre });
    store.m.set(ROLLUP_SCHLUESSEL, { v: 9, betriebe: 5 });
    await z.senke(ev({ cr: 2 }));
    await expect(z.zusammenfassen()).rejects.toThrow();
    expect(store.m.get(ROLLUP_SCHLUESSEL)).toEqual({ v: 9, betriebe: 5 });
    expect([...store.m.keys()].filter((k) => k.includes(":ev:")).length).toBe(1);
  });
  it("Konstruktor verlangt Store und Sperre", () => {
    expect(() => erzeugeZaehlerSpeicher({ store: speicherStore() })).toThrow();
    expect(() => erzeugeZaehlerSpeicher({ unterSperre: ohneSperre })).toThrow();
  });
  it("M1: gesamt.kTag überlebt Neustart (laden → Limits.ladeStand); Alt-Rollup v2 ohne kTag lädt als 0", async () => {
    const store = speicherStore();
    const z = erzeugeZaehlerSpeicher({ store, unterSperre: ohneSperre });
    await z.senke(ev({ cr: 0, k: 500_000, t: T0 }));
    await z.senke(ev({ cr: 1, k: 250_000, t: T0 + 1 }));
    await z.senke(ev({ cr: -1, k: 0, t: T0 + 2 }));
    const stand = await z.laden();
    expect(stand.gesamt).toEqual({ tag: "2026-11-15", credits: 0, kostenTag: 750_000 });
    const l2 = new Limits({
      jetzt: () => T0 + 10,
      tarifFuer: () => "intelligence",
      gesamtTagesCredits: 100,
      gesamtHartTagesCredits: 200,
      gesamtHartTagesKostenMikroEuro: 1_000_000,
      senke: z.senke,
    });
    l2.ladeStand(stand);
    expect(l2.gesamtStand()).toEqual({ creditsTag: 0, kostenTagMikroEuro: 750_000 });
    /* Alt-Rollup v2 ohne kTag bleibt lesbar und setzt kostenTag = 0 */
    const legacyStore = speicherStore();
    legacyStore.m.set(ROLLUP_SCHLUESSEL, { v: 2, betriebe: {}, gesamt: { tag: "2026-11-15", cr: 3 }, gefaltet: [] });
    const zLegacy = erzeugeZaehlerSpeicher({ store: legacyStore, unterSperre: ohneSperre });
    expect((await zLegacy.laden()).gesamt).toEqual({ tag: "2026-11-15", credits: 3, kostenTag: 0 });
  });
});

describe("Race-Sicherheit unter der echten Raumsperre und der echten Dateiablage", () => {
  const wurzel = mkdtempSync(path.join(tmpdir(), "centric-zaehler-"));
  afterAll(() => { rmSync(wurzel, { recursive: true, force: true }); });
  it("viele gleichzeitige Ereignisse und Zusammenfassungen: die Summe stimmt genau, Ereignisse bleiben keine liegen", async () => {
    const alt = process.env.CENTRIC_DATEN;
    process.env.CENTRIC_DATEN = wurzel;
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const store = getStore("centric-ki-lauf");
      const z = erzeugeZaehlerSpeicher({ store, unterSperre: unterRaumsperre });
      const arbeit = [];
      for (let i = 0; i < 24; i++) {
        arbeit.push(z.senke(ev({ cr: 1, t: T0 + i })));
        if (i % 7 === 0) arbeit.push(z.zusammenfassen());
      }
      await Promise.all(arbeit);
      const r = await z.zusammenfassen();
      expect(r.betriebe[B].crMonat).toBe(24);
      expect(r.gesamt.cr).toBe(24);
      expect((await store.list({ prefix: "ki:zaehler:ev:" })).blobs).toEqual([]);
      /* die Sperre ist ein Pseudo-Raum, kollidiert nie mit einem Betrieb */
      expect(SPERR_RAUM.startsWith("@")).toBe(true);
    } finally {
      if (alt === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = alt;
    }
  });
});

describe("Limits mit Persistenz", () => {
  const konf = { tarifFuer: () => "intelligence", gesamtTagesCredits: 100000, gesamtHartTagesCredits: 200000, personJeStunde: { planer: 1000, leitung: 1000 }, parallelJeBetrieb: 1000 };
  const R = (i, o = {}) => ({ betrieb: "b1", person: "p1", rolle: "planer", klasse: "B", tokens: 100, fingerprint: `f${i}`, credits: 1, ...o });

  it("Buchung, Anhebung und Rückbuchung werden als Ereignisse geschrieben; Neustart lädt denselben Stand", async () => {
    const store = speicherStore(); const uhr = { t: T0 };
    const z = erzeugeZaehlerSpeicher({ store, unterSperre: ohneSperre });
    const l = new Limits({ ...konf, jetzt: () => uhr.t, senke: z.senke });
    const a = l.reservieren(R(1)); expect(l.anheben(a.beleg, { credits: 40 })).toEqual({ ok: true });
    expect(await l.dauerhaft(a.beleg)).toBe(true);
    const b = l.reservieren(R(2, { credits: 40 })); l.abschliessen(b.beleg, { verbraucht: false });
    l.abschliessen(a.beleg, { verbraucht: true });
    await new Promise((r) => setTimeout(r, 10));
    expect(l.stand("b1")).toMatchObject({ credits: { verbraucht: 40 }, creditsTag: 40 });
    /* „Neustart“: neues Limits-Objekt, Stand aus dem Rollup */
    const l2 = new Limits({ ...konf, jetzt: () => uhr.t, senke: z.senke });
    l2.ladeStand(await z.laden());
    expect(l2.stand("b1")).toMatchObject({ credits: { verbraucht: 40 }, creditsTag: 40, laufend: 0 });
    expect(l2.gesamtStand().creditsTag).toBe(40);
    /* das Tageslimit (250 von 1.000 Credits) gilt nach dem Neustart weiter */
    for (let i = 0; i < 5; i++) expect(l2.reservieren(R(100 + i, { credits: 40 })).ok).toBe(true);
    expect(l2.reservieren(R(999, { credits: 40 }))).toMatchObject({ ok: false, grund: "betrieb_tag" });
  });
  it("Neustart mitten im Monat hebt Zähler nicht auf (Kontingent bleibt verbraucht), neuer Tag setzt den Tageszähler zurück", async () => {
    const store = speicherStore(); const uhr = { t: T0 };
    const z = erzeugeZaehlerSpeicher({ store, unterSperre: ohneSperre });
    const l = new Limits({ ...konf, jetzt: () => uhr.t, senke: z.senke });
    for (let i = 0; i < 20; i++) { const r = l.reservieren(R(i)); l.abschliessen(r.beleg, { verbraucht: true }); }
    await new Promise((r) => setTimeout(r, 10));
    uhr.t += 24 * 3600_000;
    const l2 = new Limits({ ...konf, jetzt: () => uhr.t });
    l2.ladeStand(await z.laden());
    const r = l2.reservieren(R(500));
    expect(r.ok).toBe(true);
    expect(l2.stand("b1")).toMatchObject({ credits: { verbraucht: 21 }, creditsTag: 1 });
  });
  it("ladeStand: nur vor dem Gebrauch, ungültige Einträge werden ignoriert", () => {
    const l = new Limits({ ...konf });
    l.ladeStand({ betriebe: { "nicht-hash": { monat: "2026-11", tag: "2026-11-15", creditsMonat: 5, creditsTag: 5, kostenMonat: 0 },
      [B]: { monat: "2026-11", tag: "2026-11-15", creditsMonat: -5, creditsTag: 5, kostenMonat: 0 } }, gesamt: { tag: "x", credits: -1 } });
    expect(l.stand("b1").credits.verbraucht).toBe(0);
    l.reservieren(R(1));
    expect(() => l.ladeStand({ betriebe: {} })).toThrow();
  });
  it("Senke fällt aus: dauerhaft() liefert false, ohne den Vorgang zu stören; Kein Speicher: immer true", async () => {
    const l = new Limits({ ...konf, senke: () => { throw new Error("Platte"); } });
    const r = l.reservieren(R(1));
    expect(r.ok).toBe(true);
    expect(await l.dauerhaft(r.beleg)).toBe(false);
    const k = new Limits({ ...konf });
    expect(await k.dauerhaft(k.reservieren(R(1)).beleg)).toBe(true);
  });

  describe("im Gateway: Zähler muss dauerhaft sein, bevor der Anbieter gerufen wird", () => {
    const bauen = (store, o = {}) => {
      const uhr = { t: T0 };
      const z = erzeugeZaehlerSpeicher({ store, unterSperre: ohneSperre });
      const limits = testLimits({ ...konf, jetzt: () => uhr.t, senke: z.senke });
      const anbieter = erzeugeAttrappe();
      const alarme = [];
      const gw = erzeugeGateway({ ...KOSTEN_TEST, anbieter, ladeBestand: () => bestand(), schluesselbund: schluesselbundTest(), registry: registryTest(), versionen: VERSIONEN, limits,
        audit: erzeugeAudit({ senke: () => {} }), schalter: { prozess: () => "an", laufzeit: () => "an" }, betriebAktiv: () => true, funktionenFreigegeben: ["F1", "F2"],
        /* Vorgabefristen großzügig (wie intelligence-gateway-kern, 45ced93a): Der Gateway misst mit echter Uhr; 250 ms je Stufe
           konnten unter Volllast reißen. Tests, die Zeitüberschreitung prüfen, setzen ihre Fristen selbst. */
        faktenquelle: vollQuelle, alarmHaken: o.alarmHaken || ((a) => alarme.push(a)), zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0 } });
      return { gw, anbieter, limits, z, alarme };
    };
    const anf = (f, von = "2026-11-01") => ({ funktion: f, eingabe: { zeitraum: { von, bis: ZR.bis } } });
    /* Nachtrag Stufe 1 (streng): auch Klasse A läuft ohne dauerhafte Buchung nicht mehr „im Speicher weiter“. */
    it("Speicher ausgefallen: Klasse B (F1) UND Klasse A (F2) werden abgelehnt, KEIN Anbieteraufruf", async () => {
      const store = speicherStore(); store.ausfall = true;
      const t = bauen(store);
      await expect(t.gw.ausfuehren(S.leitung, anf("F1"))).rejects.toMatchObject({ code: "KI_LIMIT" });
      expect(t.anbieter.aufrufe.length).toBe(0);
      expect(t.limits.stand("raum-a|0").laufend).toBe(0);
      await expect(t.gw.ausfuehren(S.leitung, anf("F2"))).rejects.toMatchObject({ code: "KI_LIMIT" });
      expect(t.anbieter.aufrufe.length).toBe(0);
    });
    it("Speicher in Ordnung: Ereignisse liegen vor dem Anbieteraufruf im Speicher", async () => {
      const store = speicherStore();
      let davor = -1;
      const t = bauen(store);
      const orig = t.anbieter.erzeuge.bind(t.anbieter);
      t.anbieter.erzeuge = async (e) => { davor = [...store.m.keys()].filter((k) => k.includes(":ev:")).length; return orig(e); };
      await t.gw.ausfuehren(S.leitung, anf("F2"));
      expect(davor).toBeGreaterThanOrEqual(1);
    });
    it("Alarmhaken: wird mit reinen Codes aufgerufen, ein werfender Haken stört nicht", async () => {
      const t = bauen(speicherStore(), { alarmHaken: () => { throw new Error("Mail kaputt"); } });
      expect((await t.gw.ausfuehren(S.leitung, anf("F2"))).status).toBe("fertig");
    });
  });
});

describe("Alarme (reine Funktion)", () => {
  it("Betrieb: 70 / 90 / 100 % der Credits — höchste Stufe; keine 110 mehr (Nachtrag Stufe 1)", () => {
    const stufe = (cr) => alarmeBerechnen({ betrieb: { anteilCredits: cr / 100 } }).map((a) => a.code);
    expect(stufe(69)).toEqual([]);
    expect(stufe(70)).toEqual(["CREDITS_70"]);
    expect(stufe(90)).toEqual(["CREDITS_90"]);
    expect(stufe(100)).toEqual(["CREDITS_100"]);
    expect(stufe(110)).toEqual(["CREDITS_100"]);
    expect(stufe(500)).toEqual(["CREDITS_100"]);
  });
  it("Plattform: 80 % und 100 % des Tagesbudgets, hartes Dach, Dreifaches des 7-Tage-Mittels", () => {
    const g = (creditsTag, extra = {}) => alarmeBerechnen({ gesamt: { creditsTag, tagesCredits: 100, hartTagesCredits: 200 }, ...extra }).map((a) => a.code);
    expect(g(79)).toEqual([]);
    expect(g(80)).toEqual(["GESAMT_80"]);
    expect(g(100)).toEqual(["GESAMT_100"]);
    expect(g(200)).toEqual(["GESAMT_HART"]);
    expect(g(50, { tageswerte7: [10, 10, 10, 10, 10, 10, 10] })).toEqual(["KOSTEN_DREIFACH"]);
    expect(g(30, { tageswerte7: [10, 10, 10, 10, 10, 10, 10] })).toEqual([]);
    expect(g(50, { tageswerte7: [10, 10] })).toEqual([]);       // zu wenig Vergleichswerte
    expect(g(50, { tageswerte7: [0, 0, 0, 0, 0, 0, 0] })).toEqual([]);
  });
  it("kein Klartext: nur Ebene, Code, Stufe; robust gegen Unsinn", () => {
    const a = alarmeBerechnen({ betrieb: { anteilCredits: 1, anteilBudget: 1 }, gesamt: { creditsTag: 100, tagesCredits: 100 } });
    expect(a.length).toBe(3);
    expect(a.every((x) => Object.keys(x).sort().join() === "code,ebene,stufe")).toBe(true);
    for (const x of [null, undefined, 5, {}, { betrieb: { anteilCredits: NaN, anteilBudget: -1 } }, { gesamt: { creditsTag: -1, tagesCredits: "x" } }, { betrieb: { anteilCredits: "1" } }])
      expect(alarmeBerechnen(x)).toEqual([]);
  });
});
