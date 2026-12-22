/* ==========================================================================
   INTELLIGENCE — CREDIT-SYSTEM (Betreiberentscheidung 03.12.2026, I-2/I-3; Stufe 1)

   Die Credits ersetzen die bisherigen Intelligence-Einheiten (IE): keine zweite
   Währung. Geprüft wird
     - Tarife (I-2) und Credits je Analyseart (I-3), Zusatzpaket nur vorbereitet;
     - STRENG: keine Überschreitung, auch nicht für Klasse A (Koordination
       03.12., B4 streng); lokale Funktionen (0 Credits) bleiben möglich;
     - hartes API-Budget in Mikroeuro je Betrieb und Monat (Reservierung des
       Höchstwerts, Abrechnung mit dem tatsächlichen Wert);
     - monatliche Erneuerung ohne Übertrag;
     - Warnungen bei 70/90/100 % je einmal im Monat, Vorabanzeige;
     - Persistenz der Zähler (Ereignisse mit Credits und Kosten) und die
       lesbare Migration der Altzähler (IE → Credits, 1:1);
     - Gateway: Credits nach der Stufe; ab 8 Credits ausdrückliche Freigabe;
       Eskalation nie über die Freigabe; Protokoll trägt Credits statt IE.
   Kein Netz, kein Anbieter: alles gegen die Attrappe.
   ========================================================================== */

import { describe, it, expect } from "vitest";
import {
  TARIFE, CREDITS_JE_ART, ART_JE_STUFE, WARNSTUFEN, ZUSATZPAKET, BESTAETIGUNG_AB_CREDITS, IE_ZU_CREDITS,
  creditsFuerStufe, warnstufe, vorabanzeige,
} from "../server/lib/intelligence/gateway/credits.mjs";
import * as CREDITS from "../server/lib/intelligence/gateway/credits.mjs";
import { Limits, eingabeTokenObergrenze, EINGABE_ZUSCHLAG_TOKEN, groesseAusTokens } from "../server/lib/intelligence/gateway/limits.mjs";
import * as LIMITS from "../server/lib/intelligence/gateway/limits.mjs";
import { erzeugeZaehlerSpeicher, ROLLUP_SCHLUESSEL } from "../server/lib/intelligence/gateway/zaehlerspeicher.mjs";
import { alarmeBerechnen } from "../server/lib/intelligence/gateway/alarme.mjs";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { AnbieterFehler } from "../server/lib/intelligence/gateway/anbieter.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { erzeugeAudit, ereignisBereinigen } from "../server/lib/intelligence/gateway/audit.mjs";
import { pruefeAnfrage } from "../server/lib/intelligence/schemas.mjs";
import { VERSIONEN, ZR, bestand, S, vollQuelle, schluesselbundTest, registryTest, NAMENSPOLITIK_TEST, KOSTEN_TEST, testLimits } from "./intelligence-gateway-fixture.mjs";
/* Nachtrag I-a/I-b (Review W10): Gateways nur mit Kostenrechner (KOSTEN_TEST) und bereiten Limits (testLimits: Senke + geladener Stand). */

const T0 = Date.UTC(2026, 10, 15, 10, 0, 0);
const MIO = 1_000_000;   // 1 € in Mikroeuro

const neu = (o = {}) => {
  const uhr = { t: T0 };
  const tarife = { b1: "intelligence", b2: "plus", b3: "max", ...(o.tarife || {}) };
  const l = new Limits({ jetzt: () => uhr.t, tarifFuer: (b) => tarife[b] ?? null, gesamtTagesCredits: 100000, gesamtHartTagesCredits: 200000,
    parallelJeBetrieb: 1000, tageslimitAnteil: 1, personJeStunde: { planer: 100000, leitung: 100000 }, personJeTag: { planer: 100000, leitung: 100000 },
    gleicheAnfrageJe10Min: 100000, ...(o.konfig || {}) });
  return { l, uhr };
};
let n = 0;
const R = (o = {}) => ({ betrieb: "b1", person: "p1", rolle: "planer", klasse: "B", tokens: 100, fingerprint: `f${++n}`, credits: 1, ...o });
const buchen = (l, o) => { const r = l.reservieren(R(o)); if (r.ok) l.abschliessen(r.beleg, { verbraucht: true, kostenMikroEuro: o && o.kosten }); return r; };

describe("Tarife und Credits (I-2, I-3)", () => {
  it("Tarife: Credits und hartes API-Budget je Betrieb und Monat, Preise netto", () => {
    expect(TARIFE).toEqual({
      intelligence: { preisNettoEuro: 19, credits: 1000, budgetMikroEuro: 8 * MIO },
      plus: { preisNettoEuro: 39, credits: 2500, budgetMikroEuro: 20 * MIO },
      max: { preisNettoEuro: 89, credits: 5000, budgetMikroEuro: 35 * MIO },
    });
    expect(Object.isFrozen(TARIFE) && Object.isFrozen(TARIFE.plus)).toBe(true);
  });
  it("Credits je Analyseart: lokal 0, einfach 1, erweitert 8, Tiefenanalyse 40; Stufe 1/2/3 → einfach/erweitert/Tiefenanalyse", () => {
    expect(CREDITS_JE_ART).toEqual({ lokal: 0, einfach: 1, erweitert: 8, tiefenanalyse: 40 });
    expect(ART_JE_STUFE).toEqual({ 1: "einfach", 2: "erweitert", 3: "tiefenanalyse" });
    expect([1, 2, 3].map(creditsFuerStufe)).toEqual([1, 8, 40]);
    for (const x of [0, 4, "1", null, undefined, 1.5]) expect(creditsFuerStufe(x), String(x)).toBeNull();
    expect(BESTAETIGUNG_AB_CREDITS).toBe(8);
  });
  it("Warnstufen 70/90/100", () => {
    expect(WARNSTUFEN).toEqual([70, 90, 100]);
    expect([0, 0.699, 0.7, 0.899, 0.9, 0.999, 1, 1.2].map(warnstufe)).toEqual([0, 0, 70, 70, 90, 90, 100, 100]);
    for (const x of [NaN, -1, Infinity, "0.9"]) expect(warnstufe(x), String(x)).toBe(100);   // unlesbar → höchste Stufe (fail closed)
  });
  it("Zusatzpaket 500 Credits für 15 €: nur vorbereitet, nicht buchbar, keine Buchungsfunktion", () => {
    expect(ZUSATZPAKET).toMatchObject({ credits: 500, preisNettoEuro: 15, status: "vorbereitet", buchbar: false });
    expect(Number.isInteger(ZUSATZPAKET.budgetErhoehungMikroEuro) && ZUSATZPAKET.budgetErhoehungMikroEuro > 0
      && ZUSATZPAKET.budgetErhoehungMikroEuro <= 4 * MIO).toBe(true);   // begrenzt: höchstens anteilig zum kleinsten Tarif
    expect(Object.isFrozen(ZUSATZPAKET)).toBe(true);
    const namen = [...Object.keys(CREDITS), ...Object.keys(LIMITS), ...Object.getOwnPropertyNames(Limits.prototype)];
    expect(typeof CREDITS.NACHBUCHUNGEN_2027).not.toBe("function");
    expect(Object.isFrozen(CREDITS.NACHBUCHUNGEN_2027)).toBe(true);
    expect(CREDITS.NACHBUCHUNGEN_2027.every((p) => Object.isFrozen(p) && typeof p !== "function" && Object.values(p).every((v) => typeof v !== "function"))).toBe(true);
    expect(namen.filter((x) => /buch|kauf|zusatz.*(an|hinzu)|aufladen/i.test(x) && x !== "ZUSATZPAKET" && x !== "NACHBUCHUNGEN_2027")).toEqual([]);
  });
  it("Migration der Altzähler: 1 IE = 1 Credit; die IE-Größenklassen gibt es nicht mehr", () => {
    expect(IE_ZU_CREDITS).toBe(1);
    expect(LIMITS.IE_JE_GROESSE).toBeUndefined();
    expect(LIMITS.EINGABE_GRENZEN).toEqual({ klein: 20000, mittel: 60000, gross: 150000 });   // Größe bleibt Sicherheitsgrenze
  });
  it("Vorabanzeige: Verbrauch, Rest, Warnstufe danach; ab 8 Credits Bestätigung; unmöglich ohne Rest, Budget oder Tarif", () => {
    expect(vorabanzeige({ tarif: "intelligence", verbrauchtCredits: 670, verbrauchtMikroEuro: 0, credits: 40 }))
      .toEqual({ credits: 40, rest: 330, restNach: 290, warnstufeNach: 70, bestaetigen: true, moeglich: true, grund: null });
    expect(vorabanzeige({ tarif: "intelligence", verbrauchtCredits: 0, verbrauchtMikroEuro: 0, credits: 1 }))
      .toMatchObject({ credits: 1, rest: 1000, restNach: 999, warnstufeNach: 0, bestaetigen: false, moeglich: true });
    expect(vorabanzeige({ tarif: "intelligence", verbrauchtCredits: 990, verbrauchtMikroEuro: 0, credits: 40 }))
      .toMatchObject({ moeglich: false, grund: "credits", restNach: 0 });
    expect(vorabanzeige({ tarif: "intelligence", verbrauchtCredits: 0, verbrauchtMikroEuro: 8 * MIO - 10, credits: 1, kostenMaxMikroEuro: 11 }))
      .toMatchObject({ moeglich: false, grund: "budget" });
    expect(vorabanzeige({ tarif: null, verbrauchtCredits: 0, verbrauchtMikroEuro: 0, credits: 1 })).toMatchObject({ moeglich: false, grund: "kein_tarif" });
    expect(vorabanzeige({ tarif: null, verbrauchtCredits: 0, verbrauchtMikroEuro: 0, credits: 0 })).toMatchObject({ moeglich: true, bestaetigen: false });
  });
});

describe("Limits mit Credits: streng, ohne Überschreitung", () => {
  it("ohne Tarifquelle startet nichts; alte IE-Konfiguration wird abgelehnt", () => {
    expect(() => new Limits({ gesamtTagesCredits: 10, gesamtHartTagesCredits: 20 })).toThrow();
    expect(() => new Limits({ betriebKontingentIE: 100, gesamtTagesIE: 1000, gesamtHartTagesIE: 2000 })).toThrow();
    expect(() => new Limits({ tarifFuer: () => "plus", gesamtTagesCredits: 10, gesamtHartTagesCredits: 5 })).toThrow();
  });
  it("Credits sind Pflicht und eine ganze Zahl ≥ 0; Kosten ganze Mikroeuro ≥ 0", () => {
    const { l } = neu();
    for (const credits of [undefined, -1, 1.5, "1", NaN]) expect(l.reservieren(R({ credits })), String(credits)).toMatchObject({ ok: false, code: "KI_LIMIT" });
    for (const k of [-1, 0.5, "3", NaN]) expect(l.reservieren(R({ kostenMaxMikroEuro: k })), String(k)).toMatchObject({ ok: false, code: "KI_LIMIT" });
  });
  it("Betrieb ohne Tarif: KI_KONTINGENT kein_tarif; lokal (0 Credits) bleibt möglich", () => {
    const { l } = neu();
    expect(l.reservieren(R({ betrieb: "ohne" }))).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "kein_tarif" });
    const r = l.reservieren(R({ betrieb: "ohne", credits: 0 }));
    expect(r.ok).toBe(true);
  });
  it("genau bis zum Kontingent, danach nichts — auch Klasse A nicht; lokal bleibt", () => {
    const { l } = neu();
    for (let i = 0; i < 25; i++) expect(buchen(l, { credits: 40 }).ok, `#${i}`).toBe(true);
    expect(l.stand("b1").credits).toEqual({ verbraucht: 1000, gesamt: 1000, rest: 0, anteil: 1 });
    expect(l.reservieren(R({ credits: 1 }))).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "credits" });
    expect(l.reservieren(R({ credits: 1, klasse: "A" }))).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "credits" });
    expect(l.reservieren(R({ credits: 1, klasse: "D" }))).toMatchObject({ ok: false, code: "KI_KONTINGENT" });
    expect(l.reservieren(R({ credits: 0, klasse: "A" })).ok).toBe(true);
    expect(l.stand("b1").credits.verbraucht).toBe(1000);
  });
  it("eine Reservierung, die das Kontingent übersteigen würde, wird ganz abgelehnt (kein Teilverbrauch)", () => {
    const { l } = neu();
    for (let i = 0; i < 24; i++) buchen(l, { credits: 40 });   // 960
    buchen(l, { credits: 8 }); buchen(l, { credits: 8 }); buchen(l, { credits: 8 }); buchen(l, { credits: 8 });   // 992
    expect(l.reservieren(R({ credits: 40 }))).toMatchObject({ ok: false, grund: "credits" });
    expect(l.reservieren(R({ credits: 8 })).ok).toBe(true);    // 1000
    expect(l.stand("b1").credits.rest).toBe(0);
  });
  it("Tarife Plus und Max haben ihre eigenen Kontingente; Betriebe zählen getrennt", () => {
    const { l } = neu();
    expect(l.stand("b2").credits.gesamt).toBe(2500);
    expect(l.stand("b3").credits.gesamt).toBe(5000);
    buchen(l, { betrieb: "b2", credits: 40 });
    expect(l.stand("b2").credits.verbraucht).toBe(40);
    expect(l.stand("b1").credits.verbraucht).toBe(0);
  });
  it("nicht verbraucht (kein Anbieteraufruf) → Credits und Budgetreservierung zurück", () => {
    const { l } = neu();
    const r = l.reservieren(R({ credits: 8, kostenMaxMikroEuro: 500 }));
    expect(l.stand("b1").credits.verbraucht).toBe(8);
    expect(l.stand("b1").budget.verbrauchtMikroEuro).toBe(500);
    l.abschliessen(r.beleg, { verbraucht: false });
    expect(l.stand("b1").credits.verbraucht).toBe(0);
    expect(l.stand("b1").budget.verbrauchtMikroEuro).toBe(0);
  });
  it("hartes Budget: Reservierung des Höchstwerts; Abrechnung mit dem tatsächlichen Wert; unbekannt → Höchstwert bleibt", () => {
    const { l } = neu();
    const a = l.reservieren(R({ kostenMaxMikroEuro: 6 * MIO }));
    expect(a.ok).toBe(true);
    expect(l.reservieren(R({ kostenMaxMikroEuro: 2 * MIO + 1 }))).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "budget" });
    l.abschliessen(a.beleg, { verbraucht: true, kostenMikroEuro: 1 * MIO });
    expect(l.stand("b1").budget).toMatchObject({ verbrauchtMikroEuro: 1 * MIO, gesamtMikroEuro: 8 * MIO, restMikroEuro: 7 * MIO });
    const b = l.reservieren(R({ kostenMaxMikroEuro: 3 * MIO }));
    l.abschliessen(b.beleg, { verbraucht: true });   // Kosten unbekannt: der reservierte Höchstwert bleibt gebucht
    expect(l.stand("b1").budget.verbrauchtMikroEuro).toBe(4 * MIO);
    const c = l.reservieren(R({ kostenMaxMikroEuro: 1000 }));
    l.abschliessen(c.beleg, { verbraucht: true, kostenMikroEuro: 5000 });   // mehr als reserviert: der wirkliche Wert zählt
    expect(l.stand("b1").budget.verbrauchtMikroEuro).toBe(4 * MIO + 5000);
  });
  it("Budget erschöpft sperrt auch Klasse A (außer lokal)", () => {
    const { l } = neu();
    buchen(l, { kostenMaxMikroEuro: 8 * MIO, kosten: 8 * MIO });
    expect(l.reservieren(R({ klasse: "A", kostenMaxMikroEuro: 1 }))).toMatchObject({ ok: false, grund: "budget" });
    expect(l.reservieren(R({ klasse: "A", credits: 0, kostenMaxMikroEuro: 0 })).ok).toBe(true);
  });
  it("anheben (Eskalation) prüft streng und verringert nie; erweitern prüft nur noch die Größe", () => {
    const { l } = neu();
    for (let i = 0; i < 24; i++) buchen(l, { credits: 40 });   // 960
    buchen(l, { credits: 8 });                                   // 968
    const r = l.reservieren(R({ credits: 1 }));                  // 969
    expect(l.anheben(r.beleg, { credits: 8 })).toEqual({ ok: true });
    expect(l.stand("b1").credits.verbraucht).toBe(976);
    expect(l.anheben(r.beleg, { credits: 1 })).toEqual({ ok: true });
    expect(l.stand("b1").credits.verbraucht).toBe(976);
    expect(l.anheben(r.beleg, { credits: 40 })).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "credits" });   // 1008 > 1000
    expect(l.stand("b1").credits.verbraucht).toBe(976);
    expect(l.erweitern(r.beleg, 70000)).toEqual({ ok: true });
    expect(l.stand("b1").credits.verbraucht).toBe(976);
    expect(l.erweitern(r.beleg, 150001)).toMatchObject({ ok: false, code: "KI_GROESSE" });
    expect(l.reservieren(R({ tokens: 150001 }))).toMatchObject({ ok: false, code: "KI_GROESSE" });
  });
  it("monatliche Erneuerung ohne Übertrag", () => {
    const { l, uhr } = neu();
    buchen(l, { credits: 40, kostenMaxMikroEuro: 100, kosten: 100 });
    uhr.t = Date.UTC(2026, 11, 1, 0, 0, 1);
    expect(l.stand("b1")).toMatchObject({ credits: { verbraucht: 0, gesamt: 1000, rest: 1000, anteil: 0 },
      budget: { verbrauchtMikroEuro: 0, gesamtMikroEuro: 8 * MIO } });
    for (let i = 0; i < 25; i++) buchen(l, { credits: 40 });
    expect(l.reservieren(R({ credits: 1 })).ok).toBe(false);   // nichts aus November übertragen
  });
  it("Warnungen 70/90/100 je einmal im Monat (Credits oder Budget, der höhere Anteil zählt)", () => {
    const { l, uhr } = neu();
    expect(l.warnungen("b1")).toEqual([]);
    for (let i = 0; i < 17; i++) buchen(l, { credits: 40 });   // 680
    expect(l.warnungen("b1")).toEqual([]);
    buchen(l, { credits: 40 });                                  // 720
    expect(l.warnungen("b1")).toEqual([70]);
    expect(l.warnungen("b1")).toEqual([]);
    for (let i = 0; i < 7; i++) buchen(l, { credits: 40 });    // 1000
    expect(l.warnungen("b1")).toEqual([90, 100]);
    expect(l.stand("b1").warnstufe).toBe(100);
    uhr.t = Date.UTC(2026, 11, 2);
    buchen(l, { credits: 1, kostenMaxMikroEuro: 7_300_000, kosten: 7_300_000 });
    expect(l.warnungen("b1")).toEqual([70, 90]);
  });
  it("Vorabanzeige aus dem Stand des Betriebs", () => {
    const { l } = neu();
    for (let i = 0; i < 17; i++) buchen(l, { credits: 40 });   // 680
    expect(l.vorab("b1", 40)).toEqual({ credits: 40, rest: 320, restNach: 280, warnstufeNach: 70, bestaetigen: true, moeglich: true, grund: null });
  });
  it("Ereignisse an die Senke tragen Credits und Kosten, keine IE", async () => {
    const ev = [];
    const { l } = neu({ konfig: { senke: (e) => { ev.push(e); } } });
    const r = l.reservieren(R({ credits: 8, kostenMaxMikroEuro: 900 }));
    l.abschliessen(r.beleg, { verbraucht: true, kostenMikroEuro: 400 });
    await l.dauerhaft(r.beleg);
    expect(ev.map((e) => [e.cr, e.k])).toEqual([[8, 900], [0, -500]]);
    expect(ev.every((e) => !("ie" in e))).toBe(true);
  });
  it("Stand nach Neustart: ladeStand mit Credits und Kosten", () => {
    const { l } = neu();
    l.ladeStand({ betriebe: { [LIMITS.betriebSchluessel("b1")]: { monat: "2026-11", tag: "2026-11-15", creditsMonat: 990, creditsTag: 10, kostenMonat: 5 } },
      gesamt: { tag: "2026-11-15", credits: 10 } });
    expect(l.stand("b1").credits.verbraucht).toBe(990);
    expect(l.stand("b1").budget.verbrauchtMikroEuro).toBe(5);
    expect(l.reservieren(R({ credits: 40 })).ok).toBe(false);
  });
});

describe("Zähler-Speicher: Credits, Kosten und Migration der Altzähler", () => {
  const store = () => {
    const m = new Map();
    return { m, async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; }, async setJSON(k, v) { m.set(k, structuredClone(v)); },
      async delete(k) { m.delete(k); }, async list({ prefix = "" } = {}) { return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })) }; } };
  };
  const ohneSperre = (raum, arbeit) => Promise.resolve().then(arbeit);
  const B = "0123456789abcdef";

  it("Ereignis v2 mit Credits und Kosten; Rollup v2 mit Summen je Monat", async () => {
    const s = store();
    const z = erzeugeZaehlerSpeicher({ store: s, unterSperre: ohneSperre });
    await z.senke({ t: T0, b: B, tag: "2026-11-15", monat: "2026-11", cr: 8, k: 900 });
    await z.senke({ t: T0 + 1, b: B, tag: "2026-11-15", monat: "2026-11", cr: 0, k: -500 });
    const roh = [...s.m.values()][0];
    expect(Object.keys(roh).sort()).toEqual(["b", "cr", "k", "monat", "t", "tag", "v"]);
    expect(roh.v).toBe(2);
    const st = await z.laden();
    expect(st.betriebe[B]).toMatchObject({ creditsMonat: 8, creditsTag: 8, kostenMonat: 400 });
    expect(st.gesamt).toEqual({ tag: "2026-11-15", credits: 8, kostenTag: 400 });
    expect((await s.get(ROLLUP_SCHLUESSEL)).v).toBe(2);
  });
  it("ungültige Ereignisse (IE-Feld bei v2, Bruchzahlen, zu große Werte) werden abgelehnt", async () => {
    const z = erzeugeZaehlerSpeicher({ store: store(), unterSperre: ohneSperre });
    const e = { t: T0, b: B, tag: "2026-11-15", monat: "2026-11", cr: 1, k: 0 };
    for (const schlecht of [{ ...e, cr: 1.5 }, { ...e, k: 0.5 }, { ...e, cr: 99999 }, { ...e, k: 1e12 }, { ...e, ie: 1 }, { ...e, cr: undefined }])
      await expect(z.senke(schlecht), JSON.stringify(schlecht)).rejects.toThrow();
  });
  it("Altzähler (Rollup v1, Ereignisse v1 mit IE) werden lesbar übernommen: 1 IE = 1 Credit, Kosten 0", async () => {
    const s = store();
    await s.setJSON(ROLLUP_SCHLUESSEL, { v: 1, betriebe: { [B]: { monat: "2026-11", tag: "2026-11-15", ieMonat: 12, ieTag: 3 } },
      gesamt: { tag: "2026-11-15", ie: 3 }, gefaltet: [] });
    await s.setJSON("ki:zaehler:ev:2026-11-15:0000000000001-000000-aa", { v: 1, t: 1, b: B, tag: "2026-11-15", monat: "2026-11", ie: 2 });
    const z = erzeugeZaehlerSpeicher({ store: s, unterSperre: ohneSperre });
    const st = await z.laden();
    expect(st.betriebe[B]).toMatchObject({ creditsMonat: 14, creditsTag: 5, kostenMonat: 0 });
    expect(st.gesamt).toEqual({ tag: "2026-11-15", credits: 5, kostenTag: 0 });
    const roll = await s.get(ROLLUP_SCHLUESSEL);
    expect(roll.v).toBe(2);
    expect(JSON.stringify(roll)).not.toMatch(/"ie/);
  });
  it("beschädigter Rollup (auch v1) wirft und ändert nichts", async () => {
    const s = store();
    await s.setJSON(ROLLUP_SCHLUESSEL, { v: 1, betriebe: { [B]: { monat: "2026-11", tag: "2026-11-15", ieMonat: 1.5, ieTag: 0 } }, gesamt: { tag: "", ie: 0 }, gefaltet: [] });
    const z = erzeugeZaehlerSpeicher({ store: s, unterSperre: ohneSperre });
    await expect(z.laden()).rejects.toThrow();
    expect((await s.get(ROLLUP_SCHLUESSEL)).v).toBe(1);
  });
});

describe("Alarme mit Credits", () => {
  it("Betrieb: CREDITS_/BUDGET_ 70/90/100, keine 110 mehr (keine Überschreitung)", () => {
    expect(alarmeBerechnen({ betrieb: { anteilCredits: 0.72, anteilBudget: 0.1 } })).toEqual([{ ebene: "betrieb", code: "CREDITS_70", stufe: "hinweis" }]);
    expect(alarmeBerechnen({ betrieb: { anteilCredits: 1, anteilBudget: 0.95 } })).toEqual([
      { ebene: "betrieb", code: "CREDITS_100", stufe: "erreicht" }, { ebene: "betrieb", code: "BUDGET_90", stufe: "dringlich" }]);
    expect(alarmeBerechnen({ betrieb: { anteilCredits: 0.5, anteilBudget: 0.5 } })).toEqual([]);
  });
  it("Plattform: Tages-Credits und hartes Dach", () => {
    expect(alarmeBerechnen({ gesamt: { creditsTag: 2000, tagesCredits: 1000, hartTagesCredits: 2000 } })).toEqual([{ ebene: "gesamt", code: "GESAMT_HART", stufe: "sperre" }]);
    expect(alarmeBerechnen({ gesamt: { creditsTag: 850, tagesCredits: 1000 } })[0].code).toBe("GESAMT_80");
  });
});

describe("Gateway mit Credits (gegen die Attrappe)", () => {
  const AN = { prozess: () => "an", laufzeit: () => "an" };
  let auftrag = 0;
  function bauen(o = {}) {
    const ereignisse = [];
    const uhr = { t: T0 };
    const anbieter = erzeugeAttrappe({ modus: o.skript ? "skript" : "ok", skript: o.skript });
    const limits = testLimits({ jetzt: () => uhr.t, tarifFuer: () => o.tarif === undefined ? "intelligence" : o.tarif, gesamtTagesCredits: 100000, gesamtHartTagesCredits: 200000,
      tageslimitAnteil: 1 });
    const alarme = [];
    const gw = erzeugeGateway({ ...KOSTEN_TEST,
      anbieter, ladeBestand: () => bestand(), schluesselbund: schluesselbundTest(), registry: registryTest(), versionen: VERSIONEN, limits,
      audit: erzeugeAudit({ senke: (e) => ereignisse.push(e), jetzt: () => uhr.t }), schalter: AN, betriebAktiv: o.betriebAktiv || (() => true),
      funktionenFreigegeben: ["F1", "F2", "F3"], faktenquelle: vollQuelle, namenspolitik: NAMENSPOLITIK_TEST,
      /* Vorgabefristen großzügig (wie intelligence-gateway-kern, 45ced93a): Der Gateway misst mit echter Uhr; 250 ms je Stufe
         konnten unter Volllast reißen. Tests, die Zeitüberschreitung prüfen, setzen ihre Fristen selbst. */
      zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0, ...(o.zeiten || {}) }, schlafen: () => Promise.resolve(),
      zufallId: () => `Credittest${String(++auftrag).padStart(6, "0")}`, alarmHaken: (a) => alarme.push(...a),
      ...(o.mitUhr ? { jetzt: () => uhr.t } : {}),
    });
    return { gw, anbieter, limits, ereignisse, alarme, uhr };
  }
  const anfrage = (funktion, extra = {}) => ({ funktion, eingabe: { zeitraum: ZR }, ...extra });
  const code = async (p) => { try { await p; return "ok"; } catch (e) { return e.code || String(e); } };
  const gut = (nr, eingabe) => ({ text: `Aus den Fakten: ${eingabe.paket.fakten[0].feld}.` });

  it("Anfrage-Schema kennt creditsFreigabe (ganze Zahl 0…40)", () => {
    expect(pruefeAnfrage(anfrage("F3", { creditsFreigabe: 8 })).ok).toBe(true);
    for (const x of [-1, 41, 1.5, "8"]) expect(pruefeAnfrage(anfrage("F3", { creditsFreigabe: x })).ok, String(x)).toBe(false);
  });
  it("F2 (Stufe 1) kostet 1 Credit ohne Bestätigung; das Protokoll trägt Credits statt IE", async () => {
    const t = bauen({ skript: gut });
    const a = await t.gw.ausfuehren(S.leitung, anfrage("F2"));
    expect(a.status).toBe("fertig");
    expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(1);
    const start = t.ereignisse.find((e) => e.art === "ki.start");
    const ende = t.ereignisse.find((e) => e.art === "ki.ende");
    expect([start.credits, ende.credits]).toEqual([1, 1]);
    expect(t.ereignisse.some((e) => "ie" in e || "ueberKontingent" in e)).toBe(false);
    expect(ereignisBereinigen({ ie: 3, credits: 3 }, T0)).toMatchObject({ credits: 3, verworfen: 1 });
  });
  it("F3 (Stufe 2 = erweitert, 8 Credits) nur mit ausdrücklicher Freigabe; ohne: KI_BESTAETIGUNG, nichts gebucht, kein Aufruf", async () => {
    const t = bauen({ skript: gut });
    expect(await code(t.gw.ausfuehren(S.leitung, anfrage("F3")))).toBe("KI_BESTAETIGUNG");
    expect(await code(t.gw.ausfuehren(S.leitung, anfrage("F3", { creditsFreigabe: 1 })))).toBe("KI_BESTAETIGUNG");
    expect(await code(t.gw.ausfuehrenDegradiert(S.leitung, anfrage("F3")))).toBe("KI_BESTAETIGUNG");
    expect(t.anbieter.aufrufe.length).toBe(0);
    expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    const a = await t.gw.ausfuehren(S.leitung, anfrage("F3", { creditsFreigabe: 8 }));
    expect(a.status).toBe("fertig");
    expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(8);
  });
  it("Eskalation nie über die Freigabe: ohne Freigabe bleibt F2 auf Stufe 1 (ein Aufruf, § 4: 0 Kundencredits bei Rückfall)", async () => {
    const t = bauen({ skript: () => ({ text: "Es fehlen 99 Personen." }) });   // Prüfer lehnt ab → Router möchte eskalieren
    const a = await t.gw.ausfuehren(S.leitung, anfrage("F2"));
    expect(a.status).toBe("rueckfall");
    expect(t.anbieter.aufrufe.map((x) => x.stufe)).toEqual([1]);
    expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(t.ereignisse.find((e) => e.art === "ki.ende")).toMatchObject({ credits: 0, creditsErstattet: 1, stufe: 1 });
  });
  it("mit Freigabe 40 eskaliert F2 bis Stufe 3; gebucht wird die höchste erreichte Stufe (40)", async () => {
    const t = bauen({ skript: (nr, e) => (nr < 3 ? { text: "Es fehlen 99 Personen." } : gut(nr, e)) });
    const a = await t.gw.ausfuehren(S.leitung, anfrage("F2", { creditsFreigabe: 40 }));
    expect(a.status).toBe("fertig");
    expect(t.anbieter.aufrufe.map((x) => x.stufe)).toEqual([1, 2, 3]);
    expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(40);
  });
  it("mit Freigabe 8 eskaliert F2 höchstens bis Stufe 2 (§ 4: 0 Kundencredits bei Rückfall, beide Stufen erstattet)", async () => {
    const t = bauen({ skript: () => ({ text: "Es fehlen 99 Personen." }) });
    await t.gw.ausfuehren(S.leitung, anfrage("F2", { creditsFreigabe: 8 }));
    expect(t.anbieter.aufrufe.map((x) => x.stufe)).toEqual([1, 2]);
    expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(t.ereignisse.find((e) => e.art === "ki.ende")).toMatchObject({ credits: 0, creditsErstattet: 8, stufe: 2 });
  });
  it("ohne Tarif: Rückfall KI_KONTINGENT (degradiert), kein Aufruf", async () => {
    const t = bauen({ tarif: null });
    const a = await t.gw.ausfuehrenDegradiert(S.leitung, anfrage("F2"));
    expect([a.status, a.rueckfall.code]).toEqual(["rueckfall", "KI_KONTINGENT"]);
    expect(t.anbieter.aufrufe.length).toBe(0);
  });
  it("vorab: Credits, Höchstwert der Kette, Rest und Bestätigungsbedarf — ohne Buchung, ohne Aufruf", async () => {
    const t = bauen();
    expect(await t.gw.vorab(S.leitung, { funktion: "F3" })).toMatchObject({ credits: 8, creditsHoechstens: 40, rest: 1000, restNach: 992, bestaetigen: true, moeglich: true });
    expect(await t.gw.vorab(S.leitung, { funktion: "F2" })).toMatchObject({ credits: 1, creditsHoechstens: 40, bestaetigen: false });
    expect(await code(t.gw.vorab(S.betriebsrat, { funktion: "F2" }))).toBe("KI_ROLLE");
    expect(t.anbieter.aufrufe.length).toBe(0);
    expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
  });
  /* L-26 (Review W10 zu 7fc13839): die Anhebung auf eine höhere Stufe wird erst im vorVersuch des Aufrufs dieser Stufe
     gebucht. Endet der Vorgang vorher (Pause, Frist, Notschalter), bleibt es bei der höchsten tatsächlich gerufenen Stufe. */
  describe("L-26: Anhebung erst beim tatsächlichen Aufruf der neuen Stufe", () => {
    const schlecht = { text: "Es fehlen 99 Personen." };
    it("Pause nach Stufe 1: KI_PAUSIERT, kein Stufe-2-Aufruf (§ 4: 0 Kundencredits)", async () => {
      let aktiv = true;
      const t = bauen({ skript: () => { aktiv = false; return schlecht; }, betriebAktiv: () => aktiv });
      expect(await code(t.gw.ausfuehren(S.leitung, anfrage("F2", { creditsFreigabe: 40 })))).toBe("KI_PAUSIERT");
      expect(t.anbieter.aufrufe.map((x) => x.stufe)).toEqual([1]);
      expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    });
    it("Frist nach Stufe 1 abgelaufen: Rückfall KI_ZEIT, nur Stufe 1 gerufen (§ 4: 0 Kundencredits)", async () => {
      /* Frist bewusst knapp (vorgetäuschte Uhr springt 5000 ms über die Frist von 2000 ms) — wie vor dem Anheben der Vorgaben. */
      const t = bauen({ mitUhr: true, zeiten: { stufeMs: 250, deadlineMs: 2000 }, skript: () => { t.uhr.t += 5000; return schlecht; } });
      const r = await t.gw.ausfuehren(S.leitung, anfrage("F2", { creditsFreigabe: 40 }));
      expect([r.status, r.rueckfall.code]).toEqual(["rueckfall", "KI_ZEIT"]);
      expect(t.anbieter.aufrufe.map((x) => x.stufe)).toEqual([1]);
      expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
      expect(t.ereignisse.find((e) => e.art === "ki.ende")).toMatchObject({ credits: 0, creditsErstattet: 1, stufe: 1 });
    });
    it("Wiederholung innerhalb einer Stufe hebt nur einmal an (8, nicht 15)", async () => {
      const t = bauen({ zeiten: { maxWiederholungen: 1 }, skript: (nr, e) => {
        if (nr === 1) return schlecht;
        if (nr === 2) throw new AnbieterFehler("begrenzt", "429");
        return gut(nr, e);
      } });
      const r = await t.gw.ausfuehren(S.leitung, anfrage("F2", { creditsFreigabe: 40 }));
      expect(r.status).toBe("fertig");
      expect(t.anbieter.aufrufe.map((x) => x.stufe)).toEqual([1, 2, 2]);
      expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(8);
    });
  });
  it("Warnungen gehen einmal an den Alarmhaken", async () => {
    const t = bauen({ skript: gut });
    for (let i = 0; i < 18; i++) {
      const r = t.limits.reservieren({ betrieb: "raum-a|0", person: `q${i}`, rolle: "planer", klasse: "B", tokens: 0, fingerprint: `x${i}`, credits: 40 });
      expect(r.ok).toBe(true);
      t.limits.abschliessen(r.beleg, { verbraucht: true });
    }   // 720
    await t.gw.ausfuehren(S.leitung, anfrage("F2"));
    await t.gw.ausfuehren(S.leitung, anfrage("F2"));
    expect(t.alarme.filter((a) => a.code === "CREDITS_70").length).toBe(1);
  });
});

/* I-a/I-b (Review W10 zu 7fc13839): Pflicht vor jeder echten Anbieter-Verdrahtung.
   I-a  Das Gateway startet nicht ohne kostenMaxJeStufe (und ohne kostenIst); die Istkosten gehen an abschliessen.
   I-b  Zählersenke und geladener Stand sind Pflicht; ist der Rollup nicht lesbar, startet kein Gateway. */
describe("I-a/I-b: Kosten und Zählerstand sind Pflicht", () => {
  const AN = { prozess: () => "an", laufzeit: () => "an" };
  let nr = 0;
  const konf = (k = {}) => ({ jetzt: () => T0, tarifFuer: () => "intelligence", gesamtTagesCredits: 100000, gesamtHartTagesCredits: 200000, tageslimitAnteil: 1, ...k });
  const basis = (o = {}) => ({ anbieter: o.anbieter || erzeugeAttrappe({ modus: o.skript ? "skript" : "ok", skript: o.skript }), ladeBestand: () => bestand(),
    schluesselbund: schluesselbundTest(), registry: registryTest(), versionen: VERSIONEN, audit: erzeugeAudit({ senke: () => {}, jetzt: () => T0 }), schalter: AN,
    betriebAktiv: () => true, funktionenFreigegeben: ["F2", "F3"], faktenquelle: vollQuelle, namenspolitik: NAMENSPOLITIK_TEST, schlafen: () => Promise.resolve(),
    /* Vorgabefristen großzügig (wie intelligence-gateway-kern, 45ced93a): Der Gateway misst mit echter Uhr; 250 ms je Stufe
       konnten unter Volllast reißen. Tests, die Zeitüberschreitung prüfen, setzen ihre Fristen selbst. */
    zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0, ...(o.zeiten || {}) }, zufallId: () => `Pflichttest${String(++nr).padStart(6, "0")}` });
  const anf = (funktion = "F2", extra = {}) => ({ funktion, eingabe: { zeitraum: ZR }, ...extra });
  const fehlerCode = (f) => { try { f(); return "ok"; } catch (e) { return e.code || String(e); } };

  it("I-a: ohne kostenMaxJeStufe oder ohne kostenIst (oder kein Funktionswert) startet das Gateway nicht", () => {
    for (const k of [{}, { kostenMaxJeStufe: () => 0 }, { kostenIst: () => 0 }, { kostenMaxJeStufe: 0, kostenIst: () => 0 }, { kostenMaxJeStufe: () => 0, kostenIst: "0" }])
      expect(fehlerCode(() => erzeugeGateway({ ...basis(), limits: testLimits(konf()), ...k })), JSON.stringify(Object.keys(k))).toBe("KI_INTERN");
    expect(fehlerCode(() => erzeugeGateway({ ...basis(), limits: testLimits(konf()), ...KOSTEN_TEST }))).toBe("ok");
  });
  it("I-a: die Istkosten gehen an abschliessen — gebucht bleibt die tatsächliche Summe, nicht der Höchstwert", async () => {
    const limits = testLimits(konf());
    const gw = erzeugeGateway({ ...basis(), limits, kostenMaxJeStufe: () => MIO, kostenIst: (stufe, n) => (n && n.ausgabeToken !== null ? 250_000 * stufe : null) });
    expect((await gw.ausfuehren(S.leitung, anf())).status).toBe("fertig");
    expect(limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(250_000);
  });
  it("I-a: über mehrere Stufen wird die Summe der Istkosten gebucht", async () => {
    const limits = testLimits(konf());
    const gut = (i, e) => ({ ausgabe: { text: `Aus den Fakten: ${e.paket.fakten[0].feld}.` }, nutzung: { eingabeToken: 10, ausgabeToken: 10 } });
    const skript = (i, e) => (i === 1 ? { ausgabe: { text: "Es fehlen 99 Personen." }, nutzung: { eingabeToken: 10, ausgabeToken: 10 } } : gut(i, e));
    const gw = erzeugeGateway({ ...basis({ skript }), limits, kostenMaxJeStufe: () => MIO, kostenIst: (stufe) => 100_000 * stufe });
    expect((await gw.ausfuehren(S.leitung, anf("F2", { creditsFreigabe: 8 }))).status).toBe("fertig");
    expect(limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(300_000);   // 100.000 (Stufe 1) + 200.000 (Stufe 2)
    /* Nachtrag L-30a: ohne Istkosten bleibt je tatsächlichem Aufruf ein Höchstwert gebucht (1 + 1), nicht nur der der höchsten Stufe. */
    const l2 = testLimits(konf());
    const gw2 = erzeugeGateway({ ...basis({ skript }), limits: l2, kostenMaxJeStufe: () => MIO, kostenIst: () => null });
    expect((await gw2.ausfuehren(S.leitung, anf("F2", { creditsFreigabe: 8 }))).status).toBe("fertig");
    expect(l2.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(2 * MIO);
  });
  it("I-a: Istkosten unbekannt (Anbieterfehler nach dem Aufruf, unbrauchbarer Wert) → der reservierte Höchstwert bleibt gebucht", async () => {
    for (const [skript, ist] of [[() => { throw new AnbieterFehler("nicht_verfuegbar", "x"); }, () => 1], [undefined, () => null], [undefined, () => { throw new Error("x"); }], [undefined, () => -5]]) {
      const limits = testLimits(konf());
      const gw = erzeugeGateway({ ...basis({ skript }), limits, kostenMaxJeStufe: () => MIO, kostenIst: ist });
      await gw.ausfuehren(S.leitung, anf());
      expect(limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(MIO);
    }
  });
  it("I-b: ohne Senke oder ohne geladenen Stand startet das Gateway nicht", () => {
    const ohneSenke = new Limits(konf());
    ohneSenke.ladeStand({ betriebe: {}, gesamt: { tag: "", credits: 0 } });
    expect(fehlerCode(() => erzeugeGateway({ ...basis(), limits: ohneSenke, ...KOSTEN_TEST }))).toBe("KI_INTERN");
    const ungeladen = new Limits(konf({ senke: () => {} }));
    expect(fehlerCode(() => erzeugeGateway({ ...basis(), limits: ungeladen, ...KOSTEN_TEST }))).toBe("KI_INTERN");
    for (const kaputt of [null, undefined, 5, {}, { betriebe: {} }, { gesamt: {} }, { betriebe: [], gesamt: {} }]) {
      const l = new Limits(konf({ senke: () => {} }));
      expect(() => l.ladeStand(/** @type {any} */ (kaputt)), JSON.stringify(kaputt)).toThrow();
      expect(l.bereit()).toBe(false);
    }
    const gut = new Limits(konf({ senke: () => {} }));
    gut.ladeStand({ betriebe: {}, gesamt: { tag: "", credits: 0 } });
    expect(gut.bereit()).toBe(true);
  });
  it("I-b: Rollup nicht lesbar → laden wirft, kein Stand, kein Gateway; lesbarer Rollup → Gateway startet", async () => {
    const store = { m: new Map(), async get(k) { return this.m.get(k) ?? null; }, async setJSON(k, v) { this.m.set(k, structuredClone(v)); },
      async delete(k) { this.m.delete(k); }, async list({ prefix }) { return { blobs: [...this.m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; } };
    store.m.set(ROLLUP_SCHLUESSEL, { v: 9, kaputt: true });
    const z = erzeugeZaehlerSpeicher({ store, unterSperre: (raum, arbeit) => Promise.resolve().then(arbeit) });
    const l = new Limits(konf({ senke: z.senke }));
    await expect(z.laden().then((s) => l.ladeStand(s))).rejects.toThrow();
    expect(fehlerCode(() => erzeugeGateway({ ...basis(), limits: l, ...KOSTEN_TEST }))).toBe("KI_INTERN");
    store.m.delete(ROLLUP_SCHLUESSEL);
    const l2 = new Limits(konf({ senke: z.senke }));
    l2.ladeStand(await z.laden());
    expect(fehlerCode(() => erzeugeGateway({ ...basis(), limits: l2, ...KOSTEN_TEST }))).toBe("ok");
  });
  /* L-29 (Review W10 zu Stufe 2): gelingt anheben, scheitert danach aber dauerhaft, wird die Stufe nicht gerufen — dann
     dürfen ihre Credits und ihr Höchstwert nicht gebucht bleiben (Probe ergab 8 statt 1). */
  it("L-29: Anhebung gebucht, aber nicht dauerhaft → Stufe nicht gerufen, gebucht bleibt die höchste gerufene Stufe", async () => {
    let n = 0;
    const geschrieben = [];
    const senke = (e) => { n++; if (n === 2) throw new Error("Platte"); geschrieben.push(e); };   // 2. Ereignis = Anhebung auf Stufe 2
    const limits = testLimits(konf({ senke }));
    const skript = (i) => ({ ausgabe: { text: "Es fehlen 99 Personen." }, nutzung: { eingabeToken: 10, ausgabeToken: 10 } });
    const anbieter = erzeugeAttrappe({ modus: "skript", skript });
    const gw = erzeugeGateway({ ...basis({ anbieter }), limits, kostenMaxJeStufe: () => MIO, kostenIst: () => null });
    const r = await gw.ausfuehren(S.leitung, anf("F2", { creditsFreigabe: 8 }));
    expect(r.status).toBe("rueckfall");
    expect(r.rueckfall.code).toBe("KI_LIMIT");
    expect(anbieter.aufrufe.map((x) => x.stufe)).toEqual([1]);
    const st = limits.stand("raum-a|0");
    expect(st.credits.verbraucht).toBe(0);
    expect(st.budget.verbrauchtMikroEuro).toBe(MIO);
    await limits.dauerhaft({ dauer: [] });
    await new Promise((r2) => setTimeout(r2, 20));
    /* Z9: die Anhebung ist nie dauerhaft geworden — also auch keine Rückbuchung im Speicher (nur die Startbuchung). */
    expect(geschrieben.map((e) => [e.cr, e.k])).toEqual([[1, MIO]]);
  });
  /* L-30a (Review W10 zu Stufe 2): jeder weitere Anbieterversuch kostet; der Höchstwert wird je Versuch nachreserviert. */
  it("L-30a: jede Wiederholung reserviert den Höchstwert nach; ohne Istkosten bleibt er je Versuch gebucht", async () => {
    const limits = testLimits(konf());
    const skript = (i) => { if (i < 3) throw new AnbieterFehler("begrenzt", "429"); return { ausgabe: { text: "ok" }, nutzung: { eingabeToken: 10, ausgabeToken: 10 } }; };
    const anbieter = erzeugeAttrappe({ modus: "skript", skript });
    const gw = erzeugeGateway({ ...basis({ anbieter, zeiten: { maxWiederholungen: 2 } }), limits, kostenMaxJeStufe: () => MIO, kostenIst: () => 1 });
    await gw.ausfuehren(S.leitung, anf());
    expect(anbieter.aufrufe.length).toBe(3);
    expect(limits.stand("raum-a|0").credits.verbraucht).toBe(1);              // Credits je Stufe, nicht je Versuch
    expect(limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(3 * MIO);   // Wiederholung → Istkosten unbekannt
  });
  it("L-30a: reicht das Budget für die Nachreservierung nicht, gibt es keinen weiteren Versuch (streng)", async () => {
    const limits = testLimits(konf());                                       // Tarif intelligence: 8 € Budget
    const skript = () => { throw new AnbieterFehler("begrenzt", "429"); };
    const anbieter = erzeugeAttrappe({ modus: "skript", skript });
    const gw = erzeugeGateway({ ...basis({ anbieter, zeiten: { maxWiederholungen: 5 } }), limits, kostenMaxJeStufe: () => 3 * MIO, kostenIst: () => 0 });
    const r = await gw.ausfuehren(S.leitung, anf());
    expect(anbieter.aufrufe.length).toBe(2);                                 // 3 + 3 = 6 €; ein dritter Versuch bräuchte 9 €
    expect(r.rueckfall.code).toBe("KI_KONTINGENT");
    expect(limits.stand("raum-a|0").credits.verbraucht).toBe(0);             // § 4: 0 Kundencredits bei fehlgeschlagenem Vorgang
    expect(limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(6 * MIO);
  });
  /* L-30b (Review W10 zu Stufe 2): die Eingabegröße ist eine echte Obergrenze (UTF-8-Bytes + fester Zuschlag für System,
     Schema und Fremdtext-Kapsel), keine Schätzung Länge/4. */
  it("L-30b: Eingabe-Obergrenze in UTF-8-Bytes plus Zuschlag; Mehrbyte-Text zählt voll; Unserialisierbares sperrt", async () => {
    const text = "€".repeat(40_000);                                        // Länge 40.000, aber 120.000 Bytes
    expect(eingabeTokenObergrenze({ text })).toBe(Buffer.byteLength(JSON.stringify({ text }), "utf8") + EINGABE_ZUSCHLAG_TOKEN);
    expect(groesseAusTokens(eingabeTokenObergrenze({ text: "€".repeat(50_000) }))).toBe(null);   // alt: 12.500 „Token“ → klein
    const zyklisch = {}; zyklisch.selbst = zyklisch;
    expect(eingabeTokenObergrenze(zyklisch)).toBe(Infinity);
    expect(eingabeTokenObergrenze(undefined)).toBe(Infinity);
    expect(EINGABE_ZUSCHLAG_TOKEN > 0 && Number.isInteger(EINGABE_ZUSCHLAG_TOKEN)).toBe(true);
    const ereignisse = [];
    const gw = erzeugeGateway({ ...basis(), audit: erzeugeAudit({ senke: (e) => ereignisse.push(e), jetzt: () => T0 }), limits: testLimits(konf()), ...KOSTEN_TEST });
    await gw.ausfuehren(S.leitung, anf());
    const start = ereignisse.find((e) => e.art === "ki.start");
    expect(start.tokensEin).toBeGreaterThan(EINGABE_ZUSCHLAG_TOKEN);
  });
});
