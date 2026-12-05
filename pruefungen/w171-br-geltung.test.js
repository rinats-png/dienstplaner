/* ==========================================================================
   W171 = F26 (Betreiberentscheidung 2026-12-05 07:00, B1 beheben): Geltungsbereich eines Betriebsratszugangs ohne
   Personenbindung.

   Eingeräumt wird er allein über den Zugang selbst:
   - server/funktionen/einrichten.mjs:74 und :723: Ein Code trägt `gruppe` (die Einheit), ausgestellt vom Verwalter;
   - server/funktionen/daten.mjs:1592: Die Code-Sitzung übernimmt sie als `einheit` (eintrag.einheit ?? eintrag.gruppe);
   - server/lib/betriebsauswahl.mjs:255: ebenso die Sitzung aus der Betriebsauswahl (Mitgliedschaft `einheit`).
   Der Server bestimmt daraus `sichtGeltung` (server/lib/sicht.mjs brGeltung, nur in der Antwort): eindeutig nur, wenn die
   Sitzungseinheit genau eine Einheit DIESES Betriebs nennt. Sonst `einheit: null`, nie der ganze Betrieb ("ALLE" zählt
   nicht als Einräumung). Der Personaleinsatz zeigt dann einen Hinweis statt einer leeren Tabelle.

   Unverändert (Belegtests): Die Daten jeder Rolle sind mit und ohne Sitzungseinheit gleich (bis auf das eine Feld beim
   Betriebsrat ohne Person); andere Rollen und der personengebundene Betriebsrat bekommen kein `sichtGeltung`; die
   Mandantentrennung bleibt (Einheit eines fremden Betriebs ist keine Einräumung, kein fremder Datensatz in der Antwort).
   Nur synthetische Daten (Demobestand, Temp-Ordner), feste Uhr.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { demobestand } from "../src/lib/fachlogik.js";
import { bestandFuerAntwort } from "../server/lib/rechte.mjs";
import { brGeltung } from "../server/lib/sicht.mjs";
import { Einsatzplan, GELTUNG_UNKLAR_TEXT } from "../src/ansichten/einsatzplan.jsx";
import { imWirkungsRaum } from "../server/lib/wirkungsraum.mjs";

beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-09-29T07:00:00Z")); });
afterAll(() => { vi.useRealTimers(); });

const kopie = (x) => JSON.parse(JSON.stringify(x));
const ROH = demobestand();
const M0 = ROH.mandanten[0];
const BR = M0.personen.find((p) => p.rolle === "betriebsrat" && p.status === "aktiv");
const E1 = M0.einheiten[1].id;            // nicht die Einheit der Betriebsratsperson
const FREMD_E = ROH.mandanten[1].einheiten[0].id;
const name = (p) => `${p.nachname}, ${p.vorname}`;
/** Personen, die im September 2026 nur in der Einheit e stehen. */
const nurIn = (e) => M0.personen.filter((p) => p.status === "aktiv" && Array.isArray(p.zugehoerigkeit)
  && p.zugehoerigkeit.length === 1 && p.zugehoerigkeit[0].einheitId === e);

const sicht = (sitzung) => bestandFuerAntwort(kopie(ROH), { betrieb: 0, ...sitzung });
const akt = new Proxy({}, { get: () => () => {} });
function zeige(sitzung) {
  const m = sicht({ rolle: "betriebsrat", person: null, ...sitzung }).mandanten[0];
  /* Sitzungsperson wie in der Oberfläche (zugangssitzung.js): die erste aktive Person der Rolle, ohne `bereich`. */
  const person = m.personen.find((p) => p.id === BR.id);
  return renderToStaticMarkup(h(Einsatzplan, { sitz: { rolle: "betriebsrat", mandant: m, person }, ym: "2026-09", setYm() {}, akt, oeffnePerson() {} }));
}

describe("W171 F26: Geltungsbereich aus der eingeräumten Einheit (Server)", () => {
  it("Vorbedingung: Testdaten tragen den Fall (andere Einheit, Personen nur dort, fremder Betrieb)", () => {
    expect(BR.zugehoerigkeit.map((z) => z.einheitId)).not.toContain(E1);
    expect(nurIn(E1).length).toBeGreaterThan(1);
    expect(nurIn(M0.einheiten[0].id).length).toBeGreaterThan(1);
    expect(M0.einheiten.map((e) => e.id)).not.toContain(FREMD_E);
  });
  it("Einheit des eigenen Betriebs im Zugang: eindeutig", () => {
    expect(sicht({ rolle: "betriebsrat", person: null, einheit: E1 }).mandanten[0].sichtGeltung).toEqual({ einheit: E1 });
  });
  it("ohne eingeräumte Einheit, mit „ALLE“, unbekannt, leer oder aus einem fremden Betrieb: nicht eindeutig, keine Erweiterung", () => {
    for (const einheit of [undefined, null, "", "ALLE", "e_gibt_es_nicht", FREMD_E, ["x"], { id: E1 }]) {
      const g = sicht({ rolle: "betriebsrat", person: null, einheit }).mandanten[0].sichtGeltung;
      expect(g, JSON.stringify(einheit)).toEqual({ einheit: null });
    }
  });
  it("brGeltung: doppelt vergebene Kennung ist nicht eindeutig", () => {
    const m = { einheiten: [{ id: "eA" }, { id: "eA" }, { id: "eB" }] };
    expect(brGeltung(m, { einheit: "eA" })).toEqual({ einheit: null });
    expect(brGeltung(m, { einheit: "eB" })).toEqual({ einheit: "eB" });
  });
  it("Betriebsrat mit Personenbindung: kein sichtGeltung, Antwort wie bisher", () => {
    const a = sicht({ rolle: "betriebsrat", person: BR.id, einheit: E1 });
    expect(a.mandanten[0]).not.toHaveProperty("sichtGeltung");
    expect(a).toEqual(sicht({ rolle: "betriebsrat", person: BR.id }));
  });
  it("Sichtregeln unverändert: die eingeräumte Einheit öffnet keine Daten (Betriebsrat ohne Person)", () => {
    const mit = sicht({ rolle: "betriebsrat", person: null, einheit: E1 });
    const ohne = sicht({ rolle: "betriebsrat", person: null });
    delete mit.mandanten[0].sichtGeltung; delete ohne.mandanten[0].sichtGeltung;
    expect(mit).toEqual(ohne);
  });
  it("andere Rollen: kein sichtGeltung, Antwort mit und ohne Sitzungseinheit gleich", () => {
    const mit = (p) => M0.personen.find((x) => x.rolle === p && x.status === "aktiv").id;
    for (const s of [{ rolle: "mitarbeiter", person: mit("mitarbeiter") }, { rolle: "subplaner", person: mit("subplaner") },
      { rolle: "planer", person: mit("planer") }, { rolle: "leitung", person: mit("leitung") }, { rolle: "kunde", person: null }]) {
      const a = sicht({ ...s, einheit: E1 });
      for (const m of a.mandanten) expect(m, s.rolle).not.toHaveProperty("sichtGeltung");
      expect(a, s.rolle).toEqual(sicht(s));
    }
  });
  it("Mandantentrennung: nur der eigene Betrieb, keine Person eines fremden Betriebs; fremde Einheit wirkt nicht", () => {
    const a = sicht({ rolle: "betriebsrat", person: null, einheit: E1 });
    expect(a.mandanten.map((m) => m.id)).toEqual([M0.id]);
    const text = JSON.stringify(a);
    for (const m of ROH.mandanten.slice(1)) for (const p of m.personen.slice(0, 5)) expect(text).not.toContain(`"${p.id}"`);
    const b1 = sicht({ rolle: "betriebsrat", person: null, betrieb: 1, einheit: E1 });
    expect(b1.mandanten.map((m) => m.id)).toEqual([ROH.mandanten[1].id]);
    expect(b1.mandanten[0].sichtGeltung).toEqual({ einheit: null });
  });
});

describe("W171 F26: Personaleinsatz des Betriebsrats ohne Personenbindung (Oberfläche)", () => {
  it("eingeräumte Einheit: deren Personen stehen in der Tabelle, Personen nur anderer Einheiten nicht", () => {
    const html = zeige({ einheit: E1 });
    for (const p of nurIn(E1)) expect(html).toContain(name(p));
    for (const p of nurIn(M0.einheiten[0].id)) expect(html).not.toContain(name(p));
    expect(html).not.toContain(GELTUNG_UNKLAR_TEXT);
  });
  it("Auswahl der Einheiten: nur die eingeräumte (keine Erweiterung)", () => {
    const html = zeige({ einheit: E1 });
    const kurz = (e) => e.name.replace(M0.einheitLabel, "").trim() || e.name;
    expect(html).toContain(`>${kurz(M0.einheiten[1])}<`);
    for (const e of M0.einheiten.filter((x) => x.id !== E1)) expect(html).not.toContain(`>${kurz(e)}<`);
  });
  it("nicht eindeutig: verständlicher Hinweis statt einer leeren Tabelle", () => {
    for (const einheit of [undefined, "ALLE", FREMD_E]) {
      const html = zeige({ einheit });
      expect(html, String(einheit)).toContain(GELTUNG_UNKLAR_TEXT);
      expect(html).not.toContain("<table");
      for (const p of [...nurIn(E1), ...nurIn(M0.einheiten[0].id)]) expect(html).not.toContain(name(p));
    }
  });
  it("Hinweistext: nennt den Grund und den Weg", () => {
    expect(GELTUNG_UNKLAR_TEXT).toMatch(/keine Einheit/);
    expect(GELTUNG_UNKLAR_TEXT).toMatch(/Person oder einer Einheit zuordnen/);
  });
  it("personengebundener Betriebsrat: wie bisher (eigene Person in der Tabelle, kein Hinweis)", () => {
    const m = sicht({ rolle: "betriebsrat", person: BR.id }).mandanten[0];
    const person = m.personen.find((p) => p.id === BR.id);
    const html = renderToStaticMarkup(h(Einsatzplan, { sitz: { rolle: "betriebsrat", mandant: m, person }, ym: "2026-09", setYm() {}, akt, oeffnePerson() {} }));
    expect(html).toContain(name(BR));
    expect(html).not.toContain(GELTUNG_UNKLAR_TEXT);
  });
});

/* Über HTTP: dieselbe Antwort aus einer echten Sitzung (Temp-Ordner, synthetischer Raum). */
describe("W171 F26: über GET /api/bestand", () => {
  const WIRT = "127.0.0.1:3000";
  let wurzel, daten, token = {};
  let nr = 0;
  async function lese(t) {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.71.0.${nr % 250}`, authorization: `Bearer ${t}` };
    const a = await imWirkungsRaum(null, () => daten(new Request(`http://${WIRT}/api/bestand`, { method: "GET", headers: kopf }), {}));
    return { status: a.status, ...(await a.json()) };
  }
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w171-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    const { getStore } = await import("../server/lib/ablage.mjs");
    const B = await import("../server/lib/bestand.mjs");
    const G = await import("../server/lib/gestalt.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    daten = (await import("../server/funktionen/daten.mjs")).default;
    const raum = "w171-br-geltung";
    await B.bestandSchreiben(getStore({ name: "centric", consistency: "strong" }), raum, G.personenAngleichen(kopie(ROH)), { durch: "Pruefung" });
    const leitung = M0.personen.find((p) => p.rolle === "leitung" && p.status === "aktiv").id;
    const S = { BR_E: { rolle: "betriebsrat", person: null, einheit: E1 }, BR_OHNE: { rolle: "betriebsrat", person: null, einheit: null },
      BR_FREMD: { rolle: "betriebsrat", person: null, einheit: FREMD_E }, BR_P: { rolle: "betriebsrat", person: BR.id, einheit: E1 },
      LT: { rolle: "leitung", person: leitung, einheit: E1 } };
    for (const [k, s] of Object.entries(S))
      token[k] = (await sitzungAnlegen({ bestand: raum, name: k, betrieb: 0, mandantId: M0.id, ...s }, 2 * 3600 * 1000)).token;
  });
  afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

  it("Betriebsrat ohne Person: Geltung aus der Sitzungseinheit; ohne oder fremd: nicht eindeutig", async () => {
    const e = await lese(token.BR_E);
    expect(e.status).toBe(200);
    expect(e.bestand.mandanten.map((m) => m.id)).toEqual([M0.id]);
    expect(e.bestand.mandanten[0].sichtGeltung).toEqual({ einheit: E1 });
    expect((await lese(token.BR_OHNE)).bestand.mandanten[0].sichtGeltung).toEqual({ einheit: null });
    expect((await lese(token.BR_FREMD)).bestand.mandanten[0].sichtGeltung).toEqual({ einheit: null });
  });
  it("personengebundener Betriebsrat und Leitung: kein sichtGeltung", async () => {
    for (const k of ["BR_P", "LT"]) {
      const a = await lese(token[k]);
      expect(a.status, k).toBe(200);
      for (const m of a.bestand.mandanten) expect(m, k).not.toHaveProperty("sichtGeltung");
    }
  });
});
