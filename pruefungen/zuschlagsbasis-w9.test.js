/* W9-Lohn 4 (Betreiberentscheidung 03.12. §5, Abgleich A-5 „Zuschläge nach Anwesenheit, Arbeitszeit oder belegter
   Tarifgrundlage“): Zuschlagsbasis je Zuschlagsart — dunkel hinter CENTRIC_LOHN_ZUSCHLAGSBASIS (nur genau "true").
   Ohne Eintrag und ohne Schalter: Anwesenheit wie bisher, ohne jede Umrechnung. „tarif“ nur mit Beleg (Quelle,
   Fundstelle) und der Angabe, was der Beleg vorschreibt — CENTRIC erfindet keine Tarifinhalte. Alle Daten erfunden. */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as ZB from "../server/lib/zuschlagsbasis.mjs";
import { zuschlagsbasisAn, lohnSchalterFuer } from "../server/lib/schalter.mjs";
import { zuschlagTagAddieren } from "../server/lib/isteinfrieren.mjs";

const JETZT = new Date("2026-12-03T10:00:00.000Z");
const WER = { personId: "l1", name: "Lea Leitung (erfunden)", rolle: "leitung" };
const TARIF = { basis: "tarif", rechnet: "arbeitszeit", quelle: "Haustarifvertrag Musterbetrieb (erfunden)", fundstelle: "§ 9 Abs. 2 (erfunden)" };
const ALT = process.env.CENTRIC_LOHN_ZUSCHLAGSBASIS;
afterEach(() => { if (ALT === undefined) delete process.env.CENTRIC_LOHN_ZUSCHLAGSBASIS; else process.env.CENTRIC_LOHN_ZUSCHLAGSBASIS = ALT; });

describe("Schalter CENTRIC_LOHN_ZUSCHLAGSBASIS", () => {
  it("nur genau „true“; GET meldet ihn nur dann", () => {
    for (const w of [undefined, "", "1", "TRUE", "true ", "yes"]) {
      if (w === undefined) delete process.env.CENTRIC_LOHN_ZUSCHLAGSBASIS; else process.env.CENTRIC_LOHN_ZUSCHLAGSBASIS = w;
      expect(zuschlagsbasisAn(), String(w)).toBe(false);
      expect((lohnSchalterFuer("leitung") || {}).zuschlagsbasis).toBeUndefined();
    }
    process.env.CENTRIC_LOHN_ZUSCHLAGSBASIS = "true";
    expect(zuschlagsbasisAn()).toBe(true);
    expect(lohnSchalterFuer("leitung")).toMatchObject({ zuschlagsbasis: true });
  });
  it("RELEASE-SCHALTER.json (schalter-aus), Betriebshandbuch, .env.example", () => {
    const j = JSON.parse(readFileSync(new URL("../docs/acc45/RELEASE-SCHALTER.json", import.meta.url), "utf8"));
    expect(j.variablen.CENTRIC_LOHN_ZUSCHLAGSBASIS.klasse).toBe("schalter-aus");
    expect(readFileSync(new URL("../docs/BETRIEBSHANDBUCH.md", import.meta.url), "utf8")).toContain("`CENTRIC_LOHN_ZUSCHLAGSBASIS`");
    expect(readFileSync(new URL("../.env.example", import.meta.url), "utf8")).toContain("# CENTRIC_LOHN_ZUSCHLAGSBASIS=true");
  });
});

describe("Prüfung und Setzen", () => {
  it("Basis je Art; Tarif nur mit Quelle, Fundstelle und vorgeschriebener Rechnung", () => {
    expect(ZB.zuschlagsbasisFehler({ nacht: { basis: "arbeitszeit" } })).toBeNull();
    expect(ZB.zuschlagsbasisFehler({ nacht: TARIF, sonntag: null })).toBeNull();
    expect(ZB.zuschlagsbasisFehler({ nacht: { basis: "brutto" } })).toMatch(/Anwesenheit, Arbeitszeit oder Tarif/);
    expect(ZB.zuschlagsbasisFehler({ schicht: { basis: "arbeitszeit" } })).toMatch(/unbekannte/);
    expect(ZB.zuschlagsbasisFehler({ nacht: { ...TARIF, quelle: "" } })).toMatch(/Quelle/);
    expect(ZB.zuschlagsbasisFehler({ nacht: { ...TARIF, fundstelle: " " } })).toMatch(/Fundstelle/);
    expect(ZB.zuschlagsbasisFehler({ nacht: { ...TARIF, rechnet: undefined } })).toMatch(/Was schreibt der Tarif vor/);
    expect(ZB.zuschlagsbasisFehler([])).toMatch(/Objekt/);
  });
  it("Verlauf vom Server; unverändert 409; zurück auf Anwesenheit nachvollziehbar", () => {
    const a = ZB.zuschlagsbasisSetzen({ id: "m1" }, { zuschlagsbasis: { sonntag: { basis: "arbeitszeit" } } }, WER, JETZT);
    expect(a.geaendert).toEqual(["sonntag"]);
    expect(a.mandant.zuschlagsbasis.sonntag).toEqual({ basis: "arbeitszeit", verlauf: [{ basis: "anwesenheit", bis: JETZT.toISOString(),
      geaendertVon: { personId: "l1", name: WER.name, rolle: "leitung" } }] });
    expect(ZB.zuschlagsbasisSetzen(a.mandant, { zuschlagsbasis: { sonntag: { basis: "arbeitszeit", verlauf: [] } } }, WER, JETZT).status).toBe(409);
    const b = ZB.zuschlagsbasisSetzen(a.mandant, { zuschlagsbasis: {} }, WER, JETZT);
    expect(b.mandant.zuschlagsbasis.sonntag.basis).toBe("anwesenheit");
    expect(b.mandant.zuschlagsbasis.sonntag.verlauf).toHaveLength(2);
    expect(ZB.zuschlagsbasisRechnung(b.mandant)).toBeNull();
    expect(ZB.zuschlagsbasisSetzen({ id: "m1" }, { zuschlagsbasis: { nacht: { basis: "tarif" } } }, WER, JETZT).status).toBe(422);
  });
  it("Rechnung: nur Arten mit Abzug; Tarif mit Anwesenheit zieht nichts ab", () => {
    const m = { zuschlagsbasis: { nacht: TARIF, sonntag: { ...TARIF, rechnet: "anwesenheit" }, samstag: { basis: "anwesenheit" } } };
    const zb = ZB.zuschlagsbasisRechnung(m);
    expect(Object.keys(zb)).toEqual(["nacht", "sonntag"]);
    expect([ZB.mitArbeitszeit(zb, "nacht"), ZB.mitArbeitszeit(zb, "sonntag"), ZB.mitArbeitszeit(zb, "samstag")]).toEqual([true, false, false]);
    expect(ZB.zuschlagsbasisZeilen(zb)).toEqual([
      /* W10 I-q: die Annahme zur Lage der Pause steht ausdrücklich im Satz. */
      "Nacht: Tarifgrundlage Haustarifvertrag Musterbetrieb (erfunden), § 9 Abs. 2 (erfunden) — gerechnet als Arbeitszeit. Annahme: Pause gleichmäßig über die Dienstzeit verteilt (Lage nicht erfasst).",
      "Sonntag: Tarifgrundlage Haustarifvertrag Musterbetrieb (erfunden), § 9 Abs. 2 (erfunden) — gerechnet als Anwesenheit."]);
    expect(ZB.zuschlagsbasisDunkel({ id: "x", zuschlagsbasis: {} })).toEqual({ id: "x" });
    const ohne = { id: "y" };
    expect(ZB.zuschlagsbasisDunkel(ohne)).toBe(ohne);
  });
});

describe("Rechenweg je Diensttag", () => {
  const m = { einstellungen: { nachtVon: "23:00", nachtBis: "06:00" }, bundesland: "BY", feiertage: [] };
  const p = { id: "x" };
  const DIENST = { start: "22:00", ende: "06:00", pause: 30 };
  const tag = (zb) => { const r = { nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 }; zuschlagTagAddieren(m, p, "2026-10-10", DIENST, r, undefined, zb); return r; };
  it("ohne Basis: Anwesenheit wie bisher (Samstag 2 h, Sonntag 6 h, Nacht 7 h)", () => {
    expect(tag(null)).toEqual(tag(undefined));
    expect(tag(null)).toEqual({ nacht: 7, sonntag: 6, feiertag: 0, samstag: 2 });
  });
  it("Arbeitszeit: Pause anteilig (450/480) nur bei den gewählten Arten", () => {
    const r = tag({ nacht: { basis: "arbeitszeit" } });
    expect(r.nacht).toBeCloseTo(7 * 450 / 480, 10);
    expect([r.sonntag, r.samstag]).toEqual([6, 2]);
    expect(ZB.arbeitszeitAnteil(480, 30)).toBe(450 / 480);
    expect([ZB.arbeitszeitAnteil(480, 0), ZB.arbeitszeitAnteil(480, undefined), ZB.arbeitszeitAnteil(0, 30), ZB.arbeitszeitAnteil(60, 90)])
      .toEqual([1, 1, 1, 0]);
    for (const falsch of [true, false, [30], {}, "", "   ", NaN, Infinity, -10])
      expect(ZB.arbeitszeitAnteil(480, falsch), String(falsch)).toBe(1);
    expect(ZB.arbeitszeitAnteil(Infinity, 30)).toBe(1);
    expect(ZB.arbeitszeitAnteil(480, "30")).toBe(450 / 480);
  });
});

describe("Oberfläche", () => {
  it("Editor nur mit Lohnschalter und org.edit; Tarifspalten nur bei Tarif", async () => {
    const S = await import("../src/lib/lohn-schalter.js");
    const { ZuschlagsbasisEditor } = await import("../src/komponenten/lohnvorbereitung.jsx");
    const akt = new Proxy({}, { get: () => () => undefined });
    const m = { id: "m1", zuschlagsbasis: { nacht: TARIF } };
    const html = (darf) => renderToStaticMarkup(h(ZuschlagsbasisEditor, { m, akt, darf }));
    try {
      S.lohnSchalterSetzen({ lohnartenEditor: true });
      expect(html(true)).toBe("");
      S.lohnSchalterSetzen({ zuschlagsbasis: true });
      expect(html(false)).toBe("");
      const t = html(true);
      expect(t).toContain("Zuschlagsbasis je Zuschlagsart");
      expect(t).toContain("Nacht: Fundstelle");
      expect(t).not.toContain("Sonntag: Fundstelle");
    } finally { S.lohnSchalterSetzen(undefined); }
  });
  it("offener Monat: ohne Lohnschalter keine Basis, mit ihm die des Betriebs", async () => {
    const S = await import("../src/lib/lohn-schalter.js");
    const FL = await import("../src/lib/fachlogik.js");
    const m = { id: "m1", personen: [], monatsabschluss: {}, zuschlagsbasis: { sonntag: { basis: "arbeitszeit" } } };
    try {
      S.lohnSchalterSetzen(undefined);
      expect(FL.zuschlagsbasisFuer(m, "2026-10")).toBeNull();
      S.lohnSchalterSetzen({ zuschlagsbasis: true });
      expect(FL.zuschlagsbasisFuer(m, "2026-10")).toEqual({ sonntag: { basis: "arbeitszeit" } });
    } finally { S.lohnSchalterSetzen(undefined); }
  });
});

/* W10 M-14: Die Leitung sieht die gespeicherte Zuschlagsbasis (Sichtkatalog wie lohnarten) — sonst zeigten Vorschau, Editor
   und Export „Anwesenheit“, während der Abschluss mit der gespeicherten Basis rechnet. Beschäftigte und Betriebsrat nicht.
   Die Wiederherstellung nimmt das Feld aus dem heutigen Stand (es entsteht nur über POST /api/zuschlagsbasis). */
describe("W10 M-14: Sicht und Wiederherstellung", () => {
  const ZBW = { sonntag: { basis: "arbeitszeit", verlauf: [{ am: "2026-12-01T08:00:00.000Z", art: "arbeitszeit" }] } };
  const m = () => ({ id: "m1", name: "Haus (erfunden)", einheiten: [{ id: "e1" }], status: "aktiv", zuschlagsbasis: ZBW,
    personen: [{ id: "l1", vorname: "L", nachname: "Eins", rolle: "leitung", bereich: "e1", status: "aktiv",
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }] });
  it("Leitung und Planung bekommen das Feld; Beschäftigte, Betriebsrat und Schichtverantwortung nicht", async () => {
    const S = await import("../server/lib/sicht.mjs");
    expect(S.VOLL_BETRIEB).toContain("zuschlagsbasis");
    expect(S.betriebSichtVoll(m(), { rolle: "leitung", person: "l1", betrieb: 0 }).zuschlagsbasis).toEqual(ZBW);
    expect(S.betriebSichtVoll(m(), { rolle: "planer", person: "l1", betrieb: 0 }).zuschlagsbasis).toEqual(ZBW);
    for (const rolle of ["mitarbeiter", "betriebsrat"]) {
      const v = S.betriebSicht(m(), { rolle, person: "l1", betrieb: 0 });
      expect(v && "zuschlagsbasis" in v, rolle).toBe(false);
    }
  });
  it("Wiederherstellung: aus dem heutigen Stand, nicht aus der Sicherung; fehlt es heute, bleibt es weg", async () => {
    const { betriebWiederherstellen } = await import("../server/lib/sicherungen.mjs");
    const LT = { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" };
    const raum = (x) => ({ version: 9, stand: 1, session: null, mandanten: [x] });
    const sich = (x) => ({ centric: "sicherung", fassung: 2, umfang: "betrieb", mandantId: "m1", mandant: x });
    const alt = { ...m(), zuschlagsbasis: { nacht: { basis: "arbeitszeit", verlauf: [] } } };
    const w = betriebWiederherstellen(raum(m()), sich(alt), LT, { marke: "2026-12-01-08-00-00" });
    expect(w.verweigert, w.verweigert).toBeFalsy();
    expect(w.bestand.mandanten[0].zuschlagsbasis).toEqual(ZBW);
    const ohne = m(); delete ohne.zuschlagsbasis;
    const w2 = betriebWiederherstellen(raum(ohne), sich(alt), LT, { marke: "2026-12-01-08-00-00" });
    expect("zuschlagsbasis" in w2.bestand.mandanten[0]).toBe(false);
  });
});

/* W10 I-q: Die Annahme des Rechenwegs steht ausdrücklich in Editor, Blatt und Lohnausgabe. */
describe("W10 I-q: Annahme zur Lage der Pause", () => {
  const ANNAHME = "Annahme: Pause gleichmäßig über die Dienstzeit verteilt (Lage nicht erfasst)";
  it("eine Stelle für den Text; Blattzeilen nennen sie bei Arbeitszeit, nicht bei Anwesenheit", () => {
    expect(ZB.PAUSE_ANNAHME).toBe(ANNAHME);
    const zb = ZB.zuschlagsbasisRechnung({ zuschlagsbasis: { sonntag: { basis: "arbeitszeit" }, nacht: TARIF, samstag: { ...TARIF, rechnet: "anwesenheit" } } });
    const z = ZB.zuschlagsbasisZeilen(zb);
    expect(z.find((x) => x.startsWith("Sonntag:"))).toBe(`Sonntag: Arbeitszeit. ${ANNAHME}.`);
    expect(z.find((x) => x.startsWith("Nacht:"))).toContain(`gerechnet als Arbeitszeit. ${ANNAHME}.`);
    expect(z.find((x) => x.startsWith("Samstag:"))).not.toContain("Annahme");
  });
  it("Editor und Lohnausgabe zeigen sie", async () => {
    const S = await import("../src/lib/lohn-schalter.js");
    S.lohnSchalterSetzen({ zuschlagsbasis: true });
    const { ZuschlagsbasisEditor } = await import("../src/komponenten/lohnvorbereitung.jsx");
    const html = renderToStaticMarkup(h(ZuschlagsbasisEditor, { m: { id: "m1", zuschlagsbasis: null }, akt: {}, darf: true }));
    expect(html).toContain(ANNAHME);
    S.lohnSchalterSetzen(undefined);
    const quelle = readFileSync(new URL("../src/ansichten/lohnausgabe.jsx", import.meta.url), "utf8");
    expect(quelle).toMatch(/zuschlagsbasisZeilen\(zuschlagsbasisFuer\(m, ym\)\)/);
  });
});

/* W10 (Info): Pins der Arbeitszeit-Basis an Mitternacht, Zeitumstellung und geteiltem Dienst (Werte aus dem W10-Bericht). */
describe("W10: Pins Arbeitszeit mit Mitternacht, Zeitumstellung, geteiltem Dienst", () => {
  const m = { einstellungen: { nachtVon: "23:00", nachtBis: "06:00" }, bundesland: "BY", feiertage: [] };
  const p = { id: "x" };
  const AZ = { nacht: { basis: "arbeitszeit" }, sonntag: { basis: "arbeitszeit" }, samstag: { basis: "arbeitszeit" } };
  const tag = (d, dienst, zb) => { const r = { nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 }; zuschlagTagAddieren(m, p, d, dienst, r, undefined, zb); return r; };
  const r4 = (x) => Math.round(x * 10000) / 10000;
  it("Sa→So 22–06 mit 30 min: Nacht 6,5625 (Arbeitszeit) statt 7", () => {
    const d = { start: "22:00", ende: "06:00", pause: 30 };
    expect(tag("2026-10-10", d, null).nacht).toBe(7);
    expect(r4(tag("2026-10-10", d, AZ).nacht)).toBe(6.5625);
  });
  it("Zeitumstellung: März 6,5 / 7, Oktober 8,5 / 9 (Samstag + Sonntag, Arbeitszeit / Anwesenheit)", () => {
    const d = { start: "22:00", ende: "06:00", pause: 30 };
    const summe = (r) => r4(r.samstag + r.sonntag);
    expect([summe(tag("2026-03-28", d, AZ)), summe(tag("2026-03-28", d, null))]).toEqual([6.5, 7]);
    expect([summe(tag("2026-10-24", d, AZ)), summe(tag("2026-10-24", d, null))]).toEqual([8.5, 9]);
  });
  it("geteilter Dienst am Sonntag 06–10 und 14–19 mit 30 min: 8,5 / 9 (Pause einmal über beide Abschnitte)", () => {
    const d = { start: "06:00", ende: "10:00", pause: 30, zweiterAbschnitt: { start: "14:00", ende: "19:00" } };
    expect([r4(tag("2026-10-11", d, AZ).sonntag), r4(tag("2026-10-11", d, null).sonntag)]).toEqual([8.5, 9]);
  });
});
