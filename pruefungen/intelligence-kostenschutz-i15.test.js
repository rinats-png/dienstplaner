/* ==========================================================================
   WP-I15 — Lücken im Kostenschutz: Stundenobergrenze je Betrieb, Ausgabegrenze,
   Zeitkonfiguration (fail closed), degradierter Modus bei Limit-Überschreitung.
   Alles gegen die Attrappe; keine Kosten, kein Anbieter.

   Nachtrag Stufe 1 (Credits, Koordination 03.12. „B4 streng“): `betriebJeStundeIE` heißt `betriebJeStundeCredits`;
   die Kosten einer Anfrage stehen als Credits im Aufruf (nicht mehr aus der Größenklasse). Klasse A wird durch
   Geschäftslimits jetzt ebenfalls gesperrt — keine Überschreitung für keine Klasse; frei bleibt nur 0 Credits / 0 €.
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { Limits } from "../server/lib/intelligence/gateway/limits.mjs";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { pruefeAntwort } from "../server/lib/intelligence/schemas.mjs";
import { VERSIONEN, ZR, S, bestand, vollQuelle, schluesselbundTest, registryTest, KOSTEN_TEST, testLimits } from "./intelligence-gateway-fixture.mjs";
/* Nachtrag I-a/I-b (Review W10): Gateways nur mit Kostenrechner (KOSTEN_TEST) und bereiten Limits (testLimits: Senke + geladener Stand). */

const T0 = Date.UTC(2026, 10, 15, 10, 0, 0);
const STD = 3600_000;
const neu = (o = {}) => {
  const uhr = { t: T0 };
  const l = testLimits({ jetzt: () => uhr.t, tarifFuer: () => "max", tageslimitAnteil: 1, gesamtTagesCredits: 50000, gesamtHartTagesCredits: 90000, parallelJeBetrieb: 1000,
    personJeStunde: { planer: 1000 }, personJeTag: { planer: 1000 }, klasseAJeStunde: 1000, ...o });
  return { l, uhr };
};
let n = 0;
const R = (o = {}) => ({ betrieb: "b1", person: "p1", rolle: "planer", klasse: "B", tokens: 30000, fingerprint: `f${++n}`, credits: 3, ...o });

describe("Stundenobergrenze je Betrieb (streng, alle Klassen)", () => {
  it("ohne Angabe: keine Stundenbegrenzung (bisheriges Verhalten)", () => {
    const { l } = neu();
    for (let i = 0; i < 20; i++) expect(l.reservieren(R()).ok).toBe(true);
  });
  it("Obergrenze 7 Credits/h: zwei Aufrufe à 3 Credits gehen, der dritte nicht; nach einer Stunde wieder", () => {
    const { l, uhr } = neu({ betriebJeStundeCredits: 7 });
    expect(l.reservieren(R()).ok).toBe(true);
    expect(l.reservieren(R()).ok).toBe(true);
    expect(l.reservieren(R())).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "betrieb_stunde" });
    expect(l.stand("b1").credits.verbraucht).toBe(6);
    uhr.t += STD + 1;
    expect(l.reservieren(R()).ok).toBe(true);
  });
  it("ein anderer Betrieb ist nicht betroffen", () => {
    const { l } = neu({ betriebJeStundeCredits: 3 });
    expect(l.reservieren(R()).ok).toBe(true);
    expect(l.reservieren(R()).ok).toBe(false);
    expect(l.reservieren(R({ betrieb: "b2" })).ok).toBe(true);
  });
  /* Nachtrag Stufe 1: früher „Klasse A wird dadurch nie gesperrt“ — jetzt streng (B4). Frei bleibt nur 0/0. */
  it("Klasse A wird ebenso gesperrt (B4 streng); eine lokale Funktion (0 Credits, 0 €) bleibt möglich", () => {
    const { l } = neu({ betriebJeStundeCredits: 3 });
    expect(l.reservieren(R()).ok).toBe(true);
    expect(l.reservieren(R({ klasse: "A" }))).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "betrieb_stunde" });
    expect(l.reservieren(R({ klasse: "A", credits: 0 })).ok).toBe(true);
  });
  it("nichts geliefert: die Einheiten gehen auch aus dem Stundenfenster zurück", () => {
    const { l } = neu({ betriebJeStundeCredits: 3 });
    const r = l.reservieren(R());
    l.abschliessen(r.beleg, { verbraucht: false });
    expect(l.reservieren(R()).ok).toBe(true);
  });
  /* Nachtrag Stufe 1: der Preis hängt an der Stufe (anheben), nicht mehr an der Größe (erweitern prüft nur die Grenze). */
  it("anheben zählt die angehobenen Credits im Stundenfenster mit", () => {
    const { l } = neu({ betriebJeStundeCredits: 5 });
    const r = l.reservieren(R({ credits: 1 }));
    expect(l.anheben(r.beleg, { credits: 8 })).toMatchObject({ ok: false, code: "KI_KONTINGENT" });   // 8 > 5
    expect(l.anheben(r.beleg, { credits: 3 })).toEqual({ ok: true });                                 // 3
    expect(l.reservieren(R({ credits: 1 })).ok).toBe(true);                                           // 3 + 1 <= 5
    expect(l.reservieren(R({ credits: 1 })).ok).toBe(true);                                           // 4 + 1 <= 5
    expect(l.reservieren(R({ credits: 1 })).ok).toBe(false);                                          // 5 + 1 > 5
  });
  it("ungültige Angabe (0, negativ, NaN, Text) → Konstruktor wirft (fail closed)", () => {
    for (const v of [0, -1, NaN, Infinity, "5", null]) expect(() => neu({ betriebJeStundeCredits: v }), String(v)).toThrow();
    expect(() => neu({ betriebJeStundeIE: 5 })).toThrow();   // alter Schlüssel wird abgelehnt
  });
  it("rückwärtslaufende Uhr sperrt wie bisher", () => {
    const { l, uhr } = neu({ betriebJeStundeCredits: 7 });
    expect(l.reservieren(R()).ok).toBe(true);
    uhr.t -= 5000;
    expect(l.reservieren(R()).ok).toBe(false);
  });
});

/* ---- Gateway: Ausgabegrenze, Zeitkonfiguration, degradierter Modus ---- */

const AN = { prozess: () => "an", laufzeit: () => "an" };
let zaehler = 0;
function bauen(o = {}) {
  const uhr = { t: T0 };
  const anbieter = o.anbieter || erzeugeAttrappe({ modus: o.modus || "ok", skript: o.skript });
  const limits = testLimits({ jetzt: () => uhr.t, tarifFuer: () => "intelligence", gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000, ...(o.limitKonfig || {}) });
  const ereignisse = [];
  const gw = erzeugeGateway({ ...KOSTEN_TEST,
    anbieter, ladeBestand: () => bestand(), schluesselbund: schluesselbundTest(), registry: registryTest(), versionen: VERSIONEN, limits,   // WP-I18: G19/G20/G21 Pflicht
    audit: erzeugeAudit({ senke: (e) => ereignisse.push(e), jetzt: () => uhr.t }),
    schalter: "schalter" in o ? o.schalter : AN, betriebAktiv: () => true, funktionenFreigegeben: ["F1", "F2"], faktenquelle: vollQuelle,
    /* Vorgabefristen großzügig (wie intelligence-gateway-kern, 45ced93a): Der Gateway misst mit echter Uhr; 250 ms je Stufe
       konnten unter Volllast reißen. Tests, die Zeitüberschreitung prüfen, setzen ihre Fristen selbst. */
    zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0, ...(o.zeiten || {}) }, schlafen: () => Promise.resolve(),
    zufallId: () => `Kostenauftrag${String(++zaehler).padStart(6, "0")}`,
    ...(o.gw || {}),
  });
  return { gw, anbieter, limits, ereignisse };
}
const anfrage = (funktion = "F2") => ({ funktion, eingabe: { zeitraum: ZR } });
const mitAusgabe = (tokens) => (nr, eingabe) => ({ ausgabe: { text: `Aus den Fakten: ${eingabe.paket.fakten[0].feld}.` }, nutzung: { eingabeToken: 100, ausgabeToken: tokens } });

describe("Ausgabegrenze (Token)", () => {
  it("Ausgabe über der Grenze → Rückfall KI_GROESSE, keine Teilausgabe, § 4: 0 Kundencredits, interne Kosten bleiben", async () => {
    const t = bauen({ modus: "skript", skript: mitAusgabe(5000), gw: { ausgabeTokenMax: 1000, kostenMaxJeStufe: () => 500_000 } });
    const r = await t.gw.ausfuehren(S.leitung, anfrage());
    expect(r.status).toBe("rueckfall");
    expect(r.rueckfall.code).toBe("KI_GROESSE");
    expect(r.ergebnis).toBeUndefined();
    expect(pruefeAntwort(r).ok).toBe(true);
    expect(t.limits.stand("raum-a|0").credits.verbraucht).toBe(0);
    expect(t.limits.stand("raum-a|0").budget.verbrauchtMikroEuro).toBe(500_000);
  });
  it("Ausgabe genau an der Grenze besteht", async () => {
    const t = bauen({ modus: "skript", skript: mitAusgabe(1000), gw: { ausgabeTokenMax: 1000 } });
    expect((await t.gw.ausfuehren(S.leitung, anfrage())).status).toBe("fertig");
  });
  it("Vorgabe vorhanden: eine absurd lange Ausgabe wird auch ohne Angabe verworfen", async () => {
    const t = bauen({ modus: "skript", skript: mitAusgabe(10_000_000) });
    expect((await t.gw.ausfuehren(S.leitung, anfrage())).rueckfall.code).toBe("KI_GROESSE");
  });
  it("ungültige Grenze (0, negativ, NaN, Text) → Gateway wird nicht gebaut", () => {
    for (const v of [0, -5, NaN, Infinity, "100"]) expect(() => bauen({ gw: { ausgabeTokenMax: v } }), String(v)).toThrow();
  });
  /* Review-Befund 1: Überschreitung ist endgültig — keine weitere (teurere) Stufe, keine Teilausgabe. */
  it("Überschreitung → sofort Rückfall KI_GROESSE: KEIN Aufruf der nächsten Stufe", async () => {
    const t = bauen({ modus: "skript", skript: mitAusgabe(5000), gw: { ausgabeTokenMax: 1000 } });
    const r = await t.gw.ausfuehren(S.leitung, anfrage());
    expect(r.status).toBe("rueckfall");
    expect(r.rueckfall.code).toBe("KI_GROESSE");
    expect(t.anbieter.aufrufe.length).toBe(1);
    expect(r.ergebnis).toBeUndefined();
  });
  /* Review-Befund 2 (Stand nach WP-I18, G20): Die Anbieter-Schnittstelle kennt jetzt maxAusgabeTokens; der Adapter
     erhält genau die konfigurierte Grenze und die Registry-Kennung — und die Nachprüfung greift zusätzlich (oben). */
  it("Schnittstelle übergibt maxAusgabeTokens = Konfiguration (WP-I18); die Nachprüfung greift trotzdem", async () => {
    const t = bauen({ modus: "skript", skript: mitAusgabe(10), gw: { ausgabeTokenMax: 1000 } });
    await t.gw.ausfuehren(S.leitung, anfrage());
    expect(t.anbieter.aufrufe.length).toBeGreaterThan(0);
    expect(Object.keys(t.anbieter.aufrufe[0]).sort()).toEqual(["fremdtext", "funktion", "maxAusgabeTokens", "modellKennung", "paket", "schemaVersion", "signal", "stufe"]);
    expect(t.anbieter.aufrufe[0].maxAusgabeTokens).toBe(1000);
  });
});

/* Review-Befund 3: Das Stundenfenster wächst nie unbegrenzt. */
const stundenPuffer = (l) => Math.max(0, ...[...l.betrieb.values()].map((b) => b.stunde.length));
describe("Stundenfenster ist beschränkt", () => {
  it("ohne betriebJeStundeCredits wächst der Puffer nicht", () => {
    const { l, uhr } = neu();
    for (let i = 0; i < 50; i++) { l.reservieren(R({ person: `p${i}` })); uhr.t += 10; }
    expect(stundenPuffer(l)).toBe(0);
  });
  it("mit betriebJeStundeCredits bleibt der Puffer hart beschränkt (Grenze + kleine Reserve)", () => {
    const { l, uhr } = neu({ betriebJeStundeCredits: 7 });
    for (let i = 0; i < 500; i++) { l.reservieren(R({ person: `p${i}`, klasse: "A", credits: 1 })); uhr.t += 10; }   // gesperrte Versuche wachsen den Puffer nicht
    expect(stundenPuffer(l)).toBeLessThanOrEqual(7 + 16);
  });
});

describe("Zeitkonfiguration (Deadline) fail closed", () => {
  it("unbrauchbare Werte (NaN, 0, negativ, Text) für Deadline oder Stufenfrist → Gateway wird nicht gebaut", () => {
    for (const z of [{ deadlineMs: NaN }, { deadlineMs: 0 }, { deadlineMs: -1 }, { stufeMs: "45000" }, { stufeMs: 0 }, { maxWiederholungen: -1 }, { minRestMs: NaN }])
      expect(() => bauen({ zeiten: z }), JSON.stringify(z)).toThrow();
  });
  it("die Stufenfrist darf die globale Deadline nicht übersteigen (sonst wäre die Deadline wirkungslos)", () => {
    expect(() => bauen({ zeiten: { stufeMs: 5000, deadlineMs: 2000 } })).toThrow();
  });
});

describe("Degradierter Modus bei Limit-Überschreitung", () => {
  const überschritten = { limitKonfig: { tarifFuer: () => "intelligence", gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000 } };
  it("ausfuehren wirft weiterhin (bisheriger Vertrag)", async () => {
    const t = bauen({ ...überschritten, limitKonfig: { ...überschritten.limitKonfig, personJeStunde: { leitung: 1 } } });
    await t.gw.ausfuehren(S.leitung, anfrage());
    await expect(t.gw.ausfuehren(S.leitung, anfrage("F1"))).rejects.toMatchObject({ code: "KI_LIMIT" });
  });
  it("ausfuehrenDegradiert: Limit → Rückfall-Antwort statt Ausnahme, schema-gültig, Anbieter nicht erneut gerufen", async () => {
    const t = bauen({ limitKonfig: { tarifFuer: () => "intelligence", gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000, personJeStunde: { leitung: 1 } } });
    await t.gw.ausfuehren(S.leitung, anfrage());
    const vorher = t.anbieter.aufrufe.length;
    const r = await t.gw.ausfuehrenDegradiert(S.leitung, anfrage("F1"));
    expect(r).toMatchObject({ status: "rueckfall", rueckfall: { code: "KI_LIMIT" }, kennzeichnung: { geprueft: false, veroeffentlicht: false } });
    expect(r.rueckfall.text.length).toBeGreaterThan(10);
    expect(r.ergebnis).toBeUndefined();
    expect(pruefeAntwort(r).ok).toBe(true);
    expect(Object.isFrozen(r)).toBe(true);
    expect(t.anbieter.aufrufe.length).toBe(vorher);
  });
  it("Kontingent erschöpft → Rückfall KI_KONTINGENT", async () => {
    const t = bauen({ limitKonfig: { tageslimitAnteil: 0.001 } });   // Tageslimit 1 Credit (0,1 % von 1.000)
    await t.gw.ausfuehren(S.leitung, anfrage());
    const r = await t.gw.ausfuehrenDegradiert(S.planer, anfrage("F1"));
    expect(r.rueckfall.code).toBe("KI_KONTINGENT");
  });
  it("Erfolg bleibt Erfolg", async () => {
    const t = bauen({});
    expect((await t.gw.ausfuehrenDegradiert(S.leitung, anfrage())).status).toBe("fertig");
  });
  it("Notschalter und Pausierung werden NICHT zum Rückfall umgedeutet (eigene Zustände), Fehler der Anfrage auch nicht", async () => {
    const aus = bauen({ schalter: { prozess: () => "aus", laufzeit: () => "an" } });
    await expect(aus.gw.ausfuehrenDegradiert(S.leitung, anfrage())).rejects.toMatchObject({ code: "KI_AUS" });
    expect(aus.anbieter.aufrufe.length).toBe(0);
    const t = bauen({});
    await expect(t.gw.ausfuehrenDegradiert(S.leitung, { funktion: "gibtEsNicht" })).rejects.toBeTruthy();
  });
  it("kein Personenbezug im Rückfalltext oder im Protokoll", async () => {
    const t = bauen({ limitKonfig: { tarifFuer: () => "intelligence", gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000, personJeStunde: { leitung: 1 } } });
    await t.gw.ausfuehren(S.leitung, anfrage());
    const r = await t.gw.ausfuehrenDegradiert(S.leitung, anfrage("F1"));
    expect(JSON.stringify([r, t.ereignisse])).not.toMatch(/Weberknecht|Brandt|Sonnenhof/);
  });
});
