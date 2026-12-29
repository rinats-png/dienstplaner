/* ==========================================================================
   F10 Personalansatz und F14 Was wäre, wenn — Rechnung, Anzeige und Fakten gegen die Attrappe.

   Fester Tag (Montag 16.11.2026). Die Rechnung ändert die Eingabe nicht; Ergebnisse tragen keine Person; Stunden kleiner
   Gruppen fehlen; Schalter aus: kein Aufruf.

   Aufruf: npx vitest run pruefungen/intelligence-personalansatz.test.js
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { personalansatz, szenarioVergleich, szenarioParameter } from "../server/lib/personalansatz.mjs";
import { personalansatzFaktenquelle, personalansatzGegenrechnung, ausgabeZahlenInMenge } from "../server/lib/intelligence/funktionen/personalansatz-fakten.mjs";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { Personalansatz } from "../src/ansichten/personalansatz.jsx";
import { VERSIONEN, S, schluesselbundTest, registryTest, KOSTEN_TEST, testLimits } from "./intelligence-gateway-fixture.mjs";

const HEUTE = "2026-11-16";
beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-11-16T09:00:00Z")); });
afterAll(() => { vi.useRealTimers(); });

const md = (n) => ({ mo_do: n, fr: n, sa: n, so: n });
const person = (i, einheit) => ({ id: `p${String(i).padStart(2, "0")}`, vorname: `Vorname${i}`, nachname: `Nachname${i}`, bereich: einheit,
  wochenstunden: 35, qualifikationen: [], rolle: i === 1 ? "leitung" : "mitarbeiter", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }] });

function betrieb(extra = {}) {
  return { id: "m1", name: "Haus Weide", bundesland: "HB", qualifikationen: [],
    einheiten: [{ id: "e1", name: "Station Linde", bedarf: { F: md(2) } }, { id: "e2", name: "Station Ahorn" }],
    dienstarten: [{ id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", pause: 0, mindest: md(2) }],
    personen: [1, 2, 3, 4, 5, 6].map((i) => person(i, "e1")),
    zyklus: { tage: ["F"] }, anker: HEUTE,
    abweichungen: {}, abwesenheiten: [], anfragen: [], nachrichten: [],
    einstellungen: { ruhezeit: 11, maxFolge: 40, maxUrlaubJeEinheit: 2 }, ...extra };
}
const einfrieren = (x) => { if (x && typeof x === "object") { Object.values(x).forEach(einfrieren); Object.freeze(x); } return x; };
const OPT = { von: HEUTE, tage: 7 };

describe("F10 Personalansatz", () => {
  it("Bedarf, Besetzung und Kapazität je Einheit; ohne Bedarf keine Zahl", () => {
    const r = personalansatz(betrieb(), OPT);
    /* 7 Tage × 2 Plätze × 8 h = 112 h; 6 Personen × 35 h = 210 h. */
    expect(r.gesamt).toMatchObject({ deckungsgrad: 100, unterbesetzt: 0, bedarfStunden: 112, kapazitaetStunden: 210, kapazitaetsgrad: 187.5 });
    expect(r.einheiten[0]).toMatchObject({ id: "e1", bedarfHinterlegt: true, bedarfStunden: 112, kapazitaetStunden: 210 });
    expect(r.einheiten[1]).toMatchObject({ id: "e2", bedarfHinterlegt: false, deckungsgrad: null, bedarfStunden: null });
    expect(JSON.stringify(r)).not.toMatch(/Vorname|Nachname|p0\d|krank|urlaub/);
  });

  it("kleine Gruppe: ihre Stunden lassen sich auch nicht aus der Summe zurückrechnen", () => {
    const m = betrieb({ personen: [...[1, 2, 3, 4, 5].map((i) => person(i, "e1")), person(6, "e2")] });
    const r = personalansatz(m, OPT);
    expect(r.einheiten.map((e) => [e.stundenVerdeckt, e.kapazitaetStunden])).toEqual([[true, null], [true, null]]);
    expect(r.gesamt.kapazitaetStunden).toBe(210);
    const wenige = personalansatz(betrieb({ personen: [1, 2].map((i) => person(i, "e1")) }), OPT);
    expect(wenige.gesamt.kapazitaetStunden).toBeNull();
  });
});

describe("F14 Was wäre, wenn", () => {
  it("rechnet reproduzierbar auf einer Kopie; der Plan bleibt unverändert", () => {
    const m = einfrieren(betrieb());
    const vorher = JSON.stringify(m);
    const p = { mindestbesetzung: 1, abwesenheitsquote: 20, schichtlaenge: 30, schichtbeginn: -30 };
    const a = szenarioVergleich(m, p, OPT);
    expect(a).toEqual(szenarioVergleich(m, p, OPT));
    expect(JSON.stringify(m)).toBe(vorher);
    const d = Object.fromEntries(a.unterschiede.map((u) => [u.kennzahl, u]));
    /* Bedarf 3 statt 2 je Tag, 8,5 h statt 8 h; eine von sechs Personen fehlt (20 % gerundet). */
    expect(d.bedarfStunden.variante).toBe(178.5);
    expect(d.kapazitaetStunden.variante).toBe(175);
    expect(d.unterbesetzt.variante).toBe(0);
    expect(JSON.stringify(a)).not.toMatch(/Vorname|Nachname|p0\d/);
  });

  it("Personalansatz: mehr und weniger gleich weit, nur die Kapazität", () => {
    const [mehr, weniger] = [1, -1].map((n) => szenarioVergleich(betrieb(), { personalansatz: n }, OPT));
    expect(mehr.variante.kapazitaetStunden - mehr.basis.kapazitaetStunden).toBe(35);
    expect(weniger.variante.kapazitaetStunden - weniger.basis.kapazitaetStunden).toBe(-35);
    expect(mehr.variante.deckungsgrad).toBe(mehr.basis.deckungsgrad);
  });

  it("nur Parameter der geprüften Liste in ihren Grenzen", () => {
    expect(szenarioParameter({ personalansatz: 0, schichtbeginn: 15 })).toEqual({ schichtbeginn: 15 });
    for (const p of [{ euro: 1 }, { personalansatz: 4 }, { abwesenheitsquote: -5 }, { schichtlaenge: 1.5 }, null])
      expect(szenarioVergleich(betrieb(), p, OPT).ok, JSON.stringify(p)).toBe(false);
    expect(szenarioVergleich(betrieb(), { schichtlaenge: 30, dienstartId: "X" }, OPT)).toEqual({ ok: false, grund: "nicht-bildbar" });
  });
});

describe("Anzeige", () => {
  it("zeigt Summen und Hinweis, keine Personen", () => {
    const html = renderToStaticMarkup(React.createElement(Personalansatz, { sitz: { mandant: betrieb() } }));
    expect(html).toContain("Personalansatz: Bedarf gegen Besetzung");
    expect(html).toContain("Was wäre, wenn?");
    expect(html).toContain("keine Empfehlung zu Personalmaßnahmen");
    expect(html).not.toMatch(/Vorname|Nachname/);
  });
});

describe("F10 und F14 gegen die Attrappe", () => {
  function bauen(schalter = "an", opt = {}, anbieterOpt = { modus: "ok" }) {
    const anbieter = erzeugeAttrappe(anbieterOpt);
    const limits = testLimits({ jetzt: () => Date.UTC(2026, 10, 16, 10), tarifFuer: () => "intelligence", gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000 });
    const gw = erzeugeGateway({ ...KOSTEN_TEST, anbieter, ladeBestand: () => ({ version: 9, mandanten: [betrieb()] }), schluesselbund: schluesselbundTest(),
      registry: registryTest(), versionen: VERSIONEN, limits, audit: erzeugeAudit({ senke: () => {}, jetzt: () => 0 }),
      schalter: { prozess: () => schalter, laufzeit: () => "an" }, betriebAktiv: () => true, funktionenFreigegeben: ["F10", "F14"],
      faktenquelle: personalansatzFaktenquelle(() => HEUTE, opt), gegenrechnung: personalansatzGegenrechnung,
      zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0 }, schlafen: () => Promise.resolve(),
      zufallId: () => "Testauftrag000001", kostenMaxJeStufe: () => 0, kostenIst: () => 0 });
    const fragen = (funktion) => gw.ausfuehren({ ...S.leitung, person: "p01" }, { funktion, eingabe: { zeitraum: { von: HEUTE, bis: "2026-11-22" } } });
    return { fragen, anbieter };
  }

  it("die Attrappe sieht nur Summen, keine Person und keine Einheit", async () => {
    const t = bauen("an", { imTarif: true, parameter: { personalansatz: -1 } });
    for (const f of ["F10", "F14"]) expect((await t.fragen(f)).status, f).toBe("fertig");
    for (const a of t.anbieter.aufrufe) {
      const zahlen = a.paket.fakten.filter((f) => f.feld === "kennzahl.wert");
      expect(zahlen.length, a.paket.funktion).toBeGreaterThan(3);
      for (const f of zahlen) expect([f.alias, f.datum]).toEqual([undefined, undefined]);
      expect(JSON.stringify(a.paket)).not.toMatch(/Vorname|Nachname|Haus Weide|Station/);
    }
  });

  it("Tarif ohne: keine Kennzahlen an die Attrappe", async () => {
    const t = bauen();
    await t.fragen("F10");
    for (const a of t.anbieter.aufrufe) expect(a.paket.fakten.filter((f) => f.feld === "kennzahl.wert")).toEqual([]);
  });

  it("Sperrwort im Text: verworfen; Schalter aus: kein Aufruf", async () => {
    const prueft = (text) => personalansatzGegenrechnung({ ausgabe: { text }, paket: { funktion: "F14" } }).ok;
    expect([prueft("Zwei Stellen weniger."), prueft("Das lässt sich einsparen."), prueft("Die Variante erstellen.")]).toEqual([false, false, true]);
    expect(prueft("Personalab\u034fbau ist nötig.")).toBe(false);
    expect(prueft("Spart eu\u0307ro.")).toBe(false);
    expect(prueft("U\u034f\u0308berflüssig im Bereich.")).toBe(false);
    expect(prueft("Prüfung für Änderungen läuft.")).toBe(true);
    expect(ausgabeZahlenInMenge({ text: "Es sind 9\u034f9 Stunden." }, new Set([9]))).toBe(false);
    expect(ausgabeZahlenInMenge({ text: "Es sind 9\u03079 Stunden." }, new Set([9]))).toBe(false);
    expect(ausgabeZahlenInMenge({ text: "Es sind 9\u0307\u0308 Stunden." }, new Set([9]))).toBe(false);
    expect(ausgabeZahlenInMenge({ text: "İstanbul: 9 Stunden.".toLocaleLowerCase("tr-TR") }, new Set([9]))).toBe(true);
    expect(ausgabeZahlenInMenge({ text: "İzmir: 9 Stunden.".toLowerCase() }, new Set([9]))).toBe(true);
    const t = bauen("an", { imTarif: true }, { modus: "skript", skript: () => ({ text: "Hier lässt sich Personal abbauen." }) });
    expect((await t.fragen("F10")).status).not.toBe("fertig");
    const aus = bauen("aus", { imTarif: true });
    await aus.fragen("F10").catch(() => null);
    expect(aus.anbieter.aufrufe).toHaveLength(0);
  });
});
