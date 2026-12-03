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
      "Nacht: Tarifgrundlage Haustarifvertrag Musterbetrieb (erfunden), § 9 Abs. 2 (erfunden) — gerechnet als Arbeitszeit (Pause anteilig).",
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
