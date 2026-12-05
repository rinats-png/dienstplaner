/* ==========================================================================
   W197 (F33, Opus „ja nach X“): B4 und „ALLE“.

   B4 (mittel, unbewusst): Der Betriebsratscode ohne Person bekam die geführte Tour bei jedem Start von selbst. Die
   Sitzungsperson ist eine fremde Person der Rolle (nur Planfelder, kein `tour`, sicht.mjs EIGENE_PERSON gilt nur für „ich“),
   also galt die Tour immer als „noch nie gesehen“ (tour.js tourStartet), und was die Tour schrieb, hielt nicht. Jetzt:
   Ohne Personenbezug (Antwortfeld `sichtGeltung`, nur beim Betriebsrat ohne Person) startet die Tour nicht von selbst;
   ausdrücklich gestartet läuft sie in der Sitzung. Der Schalter „Tour beim Anmelden“ hat dort nichts zu merken und steht
   nicht da; „Starten“ bleibt.

   „ALLE“ (F32-Wortlaut, Betreiber): Eine ausdrücklich betriebsweite Einräumung muss funktionieren. Der Server liefert bei
   „ALLE“ wie bisher ungefiltert; `brGeltung` meldet jetzt `{ einheit: "ALLE" }` statt `{ einheit: null }`. Personaleinsatz
   und Jahresansicht bieten dann alle Einheiten an. Unklar bleibt unklar (Hinweis), eine Einheit bleibt eine Einheit.
   Keine Änderung an Serverdaten oder Sichtregeln (Gegenprobe unten).
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { demobestand } from "../src/lib/fachlogik.js";
import { bestandFuerAntwort } from "../server/lib/rechte.mjs";
import { brGeltung, BR_BETRIEBSWEIT } from "../server/lib/sicht.mjs";
import { Einsatzplan, GELTUNG_UNKLAR_TEXT } from "../src/ansichten/einsatzplan.jsx";
import { Jahresansicht, GELTUNG_UNKLAR_JAHR_TEXT } from "../src/ansichten/jahresansicht.jsx";
import { TourLeiste } from "../src/ansichten/tourleiste.jsx";
import { tourLaden, tourSelbststart, ohnePersonenbezug } from "../src/lib/tour.js";

beforeAll(async () => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-09-29T07:00:00Z")); await tourLaden(); });
afterAll(() => { vi.useRealTimers(); });

const akt = new Proxy({}, { get: () => () => {} });
let roh = null;
const grund = () => (roh = roh || demobestand());
const M0 = () => grund().mandanten[0];
const BR = () => M0().personen.find((p) => p.rolle === "betriebsrat" && p.status === "aktiv");
const sicht = (sitzung) => bestandFuerAntwort(JSON.parse(JSON.stringify(grund())), { betrieb: 0, ...sitzung });
function sitzOhne(einheit) {
  const m = sicht({ rolle: "betriebsrat", person: null, ...(einheit === undefined ? {} : { einheit }) }).mandanten[0];
  return { m, sitz: { rolle: "betriebsrat", mandant: m, person: m.personen.find((p) => p.id === BR().id) } };
}
const knoepfe = (html) => new Set([...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((x) => x[1].trim()));
const kurz = (m, e) => e.name.replace(m.einheitLabel, "").trim() || e.name;
const einsatz = (sitz) => renderToStaticMarkup(h(Einsatzplan, { sitz, ym: "2026-09", setYm() {}, akt, oeffnePerson() {} }));
const jahr = (sitz) => renderToStaticMarkup(h(Jahresansicht, { sitz, ym: "2026-09", oeffnePerson() {} }));
const ersteIn = (m, eid) => m.personen.find((p) => p.status === "aktiv" && p.zugehoerigkeit && p.zugehoerigkeit[0].einheitId === eid);

describe("W197 „ALLE“: betriebsweit eingeräumt ist nicht „unklar“", () => {
  it("brGeltung: „ALLE“ → ALLE, eigene Einheit → Einheit, sonst unklar", () => {
    const m = M0();
    expect(BR_BETRIEBSWEIT).toBe("ALLE");
    expect(brGeltung(m, { einheit: "ALLE" })).toEqual({ einheit: "ALLE" });
    expect(brGeltung(m, { einheit: m.einheiten[1].id })).toEqual({ einheit: m.einheiten[1].id });
    for (const e of [undefined, null, "", "alle", "e_gibt_es_nicht", ["ALLE"], { id: "ALLE" }])
      expect(brGeltung(m, { einheit: e }), JSON.stringify(e)).toEqual({ einheit: null });
  });

  it("Serverdaten bei „ALLE“ unverändert: gleich der Antwort ohne Einheit, nur das Anzeigefeld unterscheidet sich", () => {
    const alle = sicht({ rolle: "betriebsrat", person: null, einheit: "ALLE" }).mandanten[0];
    const ohne = sicht({ rolle: "betriebsrat", person: null }).mandanten[0];
    expect(alle.sichtGeltung).toEqual({ einheit: "ALLE" });
    expect(ohne.sichtGeltung).toEqual({ einheit: null });
    const { sichtGeltung: _a, ...restAlle } = alle; const { sichtGeltung: _o, ...restOhne } = ohne;
    expect(restAlle).toEqual(restOhne);
  });

  it("Personaleinsatz: „ALLE“ bietet alle Einheiten an und zeigt Personen, kein Hinweis", () => {
    const { m, sitz } = sitzOhne("ALLE");
    const html = einsatz(sitz);
    expect(html).not.toContain(GELTUNG_UNKLAR_TEXT);
    for (const e of m.einheiten) expect(knoepfe(html).has(kurz(m, e)), e.id).toBe(true);
    expect(html).toContain(ersteIn(m, m.einheiten[0].id).nachname);
  });

  it("Personaleinsatz: Einheit E nur E; unklar Hinweis ohne Einheit", () => {
    const E = M0().einheiten[1].id;
    const { m, sitz } = sitzOhne(E);
    const html = einsatz(sitz);
    for (const e of m.einheiten) expect(knoepfe(html).has(kurz(m, e)), e.id).toBe(e.id === E);
    const u = sitzOhne(undefined);
    const hu = einsatz(u.sitz);
    expect(hu).toContain(GELTUNG_UNKLAR_TEXT);
    for (const e of u.m.einheiten) expect(knoepfe(hu).has(kurz(u.m, e)), e.id).toBe(false);
  });

  it("Jahresansicht: „ALLE“ alle Einheiten und Personen; E nur E; unklar Hinweis", () => {
    const a = sitzOhne("ALLE");
    const ha = jahr(a.sitz);
    expect(ha).not.toContain(GELTUNG_UNKLAR_JAHR_TEXT);
    for (const e of a.m.einheiten) expect(knoepfe(ha).has(kurz(a.m, e)), e.id).toBe(true);
    expect(ha).toContain(ersteIn(a.m, a.m.einheiten[0].id).nachname);
    const E = M0().einheiten[1].id;
    const b = sitzOhne(E);
    const hb = jahr(b.sitz);
    for (const e of b.m.einheiten) expect(knoepfe(hb).has(kurz(b.m, e)), e.id).toBe(e.id === E);
    expect(jahr(sitzOhne(undefined).sitz)).toContain(GELTUNG_UNKLAR_JAHR_TEXT);
  });
});

describe("W197 B4: geführte Tour ohne Personenbezug startet nicht von selbst", () => {
  const tourHtml = (sitz) => renderToStaticMarkup(h(TourLeiste, { sitz, akt, gehZu() {} }));

  it("ohnePersonenbezug erkennt nur den Betriebsratszugang ohne Person (sichtGeltung)", () => {
    expect(ohnePersonenbezug(sitzOhne(undefined).sitz)).toBe(true);
    expect(ohnePersonenbezug(sitzOhne("ALLE").sitz)).toBe(true);
    const mit = sicht({ rolle: "betriebsrat", person: BR().id }).mandanten[0];
    expect(ohnePersonenbezug({ rolle: "betriebsrat", mandant: mit, person: mit.personen.find((p) => p.id === BR().id) })).toBe(false);
    expect(ohnePersonenbezug(null)).toBe(false);
  });

  it("Betriebsrat ohne Person: kein Selbststart, auch ohne jeden Tourzustand", () => {
    for (const e of [undefined, "ALLE", M0().einheiten[1].id]) {
      const { sitz } = sitzOhne(e);
      expect(sitz.person.tour, String(e)).toBeUndefined();
      expect(tourSelbststart(sitz), String(e)).toBe(false);
      expect(tourHtml(sitz), String(e)).toBe("");
    }
  });

  it("ausdrücklich gestartet (Einstellungen: Starten) läuft sie auch ohne Person, in der Sitzung", () => {
    const { sitz } = sitzOhne(undefined);
    const offen = { ...sitz, person: { ...sitz.person, tour: { offen: true, schritt: 0, gesehen: [] } } };
    expect(tourHtml(offen)).not.toBe("");
  });

  it("Gegenprobe: mit Personenbindung startet die Tour wie bisher von selbst", () => {
    const mit = sicht({ rolle: "betriebsrat", person: BR().id }).mandanten[0];
    const sitz = { rolle: "betriebsrat", mandant: mit, person: { ...mit.personen.find((p) => p.id === BR().id), tour: undefined } };
    expect(tourSelbststart(sitz)).toBe(true);
    expect(tourHtml(sitz)).not.toBe("");
    const lt = M0().personen.find((p) => p.rolle === "leitung" && p.status === "aktiv");
    expect(tourSelbststart({ rolle: "kunde", mandant: M0(), person: { ...lt, tour: undefined } })).toBe(true);
  });

  it("Einstellungen: ohne Personenbezug kein Schalter „Tour beim Anmelden“, Starten bleibt; mit Person wie bisher", async () => {
    const { Einstellungen, TOUR_OHNE_PERSON_TEXT } = await import("../src/ansichten/einstellungen.jsx");
    const zeig = (sitz) => renderToStaticMarkup(h(Einstellungen, { sitz, akt, gehZu() {} }));
    const ohne = zeig(sitzOhne(undefined).sitz);
    expect(ohne).toContain(TOUR_OHNE_PERSON_TEXT);
    expect(ohne).not.toContain("Tour beim Anmelden");
    expect(ohne).toContain(">Starten<");
    const mit = sicht({ rolle: "betriebsrat", person: BR().id }).mandanten[0];
    const html = zeig({ rolle: "betriebsrat", mandant: mit, person: mit.personen.find((p) => p.id === BR().id) });
    expect(html).toContain("Tour beim Anmelden");
    expect(html).not.toContain(TOUR_OHNE_PERSON_TEXT);
  });
});
