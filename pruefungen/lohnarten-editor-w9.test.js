/* W9-Lohn 2 (Betreiberentscheidung 03.12. §5, Abgleich A-5 „Lohnarten je Betrieb konfigurierbar“, „Quellen, Gültigkeit,
   Änderungen nachvollziehbar“): Editor der Lohnarten je Betrieb mit Quelle, Gültigkeit und Änderungshistorie — dunkel
   hinter CENTRIC_LOHNARTEN_EDITOR (nur genau "true"). Der Verlauf entsteht auf dem Server; mitgeschickt wirkt er nicht.
   Keine erfundenen DATEV-Vorgaben: die Startwerte tragen keine Quelle. Alle Daten erfunden. */
import { describe, it, expect, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import * as LA from "../server/lib/lohnarten.mjs";
import { LOHNARTEN_STD } from "../server/lib/lohnrechnung.mjs";
import { lohnartenEditorAn } from "../server/lib/schalter.mjs";

const JETZT = new Date("2026-12-03T10:00:00.000Z");
const WER = { personId: "l1", name: "Lea Leitung (erfunden)", rolle: "leitung" };
const voll = (ueber = {}) => Object.fromEntries(Object.entries(LOHNARTEN_STD).map(([k, v]) =>
  [k, { nr: v.nr, text: v.text, quelle: "Lohnartenschlüssel des Lohnbüros (erfunden)", ...(ueber[k] || {}) }]));

describe("Schalter", () => {
  const alt = process.env.CENTRIC_LOHNARTEN_EDITOR;
  afterEach(() => { if (alt === undefined) delete process.env.CENTRIC_LOHNARTEN_EDITOR; else process.env.CENTRIC_LOHNARTEN_EDITOR = alt; });
  it("nur genau „true“ schaltet ein", () => {
    for (const w of [undefined, "", "1", "TRUE", "true ", "yes"]) {
      if (w === undefined) delete process.env.CENTRIC_LOHNARTEN_EDITOR; else process.env.CENTRIC_LOHNARTEN_EDITOR = w;
      expect(lohnartenEditorAn(), String(w)).toBe(false);
    }
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    expect(lohnartenEditorAn()).toBe(true);
  });
  it("ist in RELEASE-SCHALTER.json als schalter-aus geführt und im Betriebshandbuch beschrieben", () => {
    const j = JSON.parse(readFileSync(new URL("../docs/acc45/RELEASE-SCHALTER.json", import.meta.url), "utf8"));
    expect(j.variablen.CENTRIC_LOHNARTEN_EDITOR.klasse).toBe("schalter-aus");
    expect(readFileSync(new URL("../docs/BETRIEBSHANDBUCH.md", import.meta.url), "utf8")).toContain("`CENTRIC_LOHNARTEN_EDITOR`");
  });
});

describe("Prüfung der Eingabe", () => {
  it("vollständig, mit Quelle; Nummer, Text und Gültigkeit geprüft", () => {
    expect(LA.lohnartenFehler(voll())).toBeNull();
    expect(LA.lohnartenFehler({ ...voll(), extra: { nr: "1", text: "x", quelle: "abc" } })).toMatch(/unbekannt/);
    const { nacht: _n, ...ohne } = voll(); void _n;
    expect(LA.lohnartenFehler(ohne)).toMatch(/nacht/);
    expect(LA.lohnartenFehler(voll({ grund: { quelle: "" } }))).toMatch(/Quelle/);
    expect(LA.lohnartenFehler(voll({ grund: { nr: "12 34" } }))).toMatch(/Nummer/);
    expect(LA.lohnartenFehler(voll({ grund: { text: "" } }))).toMatch(/Bezeichnung/);
    expect(LA.lohnartenFehler(voll({ grund: { gueltigAb: "2026-02-30" } }))).toMatch(/gültig ab/);
    expect(LA.lohnartenFehler(voll({ grund: { gueltigAb: "2026-05-01", gueltigBis: "2026-04-30" } }))).toMatch(/gültig bis/);
    expect(LA.lohnartenFehler(voll({ grund: { gueltigAb: "2026-05-01", gueltigBis: "2026-05-01" } }))).toBeNull();
    expect(LA.lohnartenFehler(null)).toMatch(/Objekt/);
  });
  it("Startwerte tragen keine Quelle — sie sind keine DATEV- oder Gesetzesvorgabe", () => {
    const w = LA.lohnartenWirksam({});
    for (const k of Object.keys(LOHNARTEN_STD)) {
      expect(w[k].nr).toBe(LOHNARTEN_STD[k].nr);
      expect(w[k].quelle).toBeUndefined();
      expect(w[k].startwert).toBe(true);
    }
    expect(LA.STARTWERT_TEXT).toMatch(/keine Vorgabe/);
  });
});

describe("Setzen mit Verlauf (Server)", () => {
  it("die erste Änderung legt den alten Stand (Startwert) in den Verlauf; wer und wann vom Server", () => {
    const r = LA.lohnartenSetzen({ id: "m1" }, { lohnarten: voll({ grund: { nr: "2000" } }) }, WER, JETZT);
    expect(r.status).toBeUndefined();
    expect(r.mandant.lohnarten.grund).toMatchObject({ nr: "2000", text: "Gehalt", quelle: "Lohnartenschlüssel des Lohnbüros (erfunden)" });
    expect(r.mandant.lohnarten.grund.verlauf).toEqual([{ nr: "1000", text: "Gehalt", startwert: true,
      bis: JETZT.toISOString(), geaendertVon: { personId: "l1", name: WER.name, rolle: "leitung" } }]);
    /* Unveränderte Lohnarten: Quelle neu gesetzt zählt als Änderung, gleiche Werte nicht. */
    expect(r.geaendert.sort()).toEqual(Object.keys(LOHNARTEN_STD).sort());
    const r2 = LA.lohnartenSetzen(r.mandant, { lohnarten: voll({ grund: { nr: "2000" }, nacht: { gueltigAb: "2027-01-01" } }) }, WER, JETZT);
    expect(r2.geaendert).toEqual(["nacht"]);
    expect(r2.mandant.lohnarten.grund.verlauf).toHaveLength(1);
    expect(r2.mandant.lohnarten.nacht.verlauf).toHaveLength(2);
  });
  it("mitgeschickter Verlauf wirkt nicht; nichts geändert → 409 ohne Schreiben", () => {
    const r = LA.lohnartenSetzen({ id: "m1" }, { lohnarten: voll() }, WER, JETZT);
    const gefaelscht = voll();
    gefaelscht.grund.verlauf = [{ nr: "0000", text: "erfunden", bis: "2020-01-01T00:00:00.000Z" }];
    const r2 = LA.lohnartenSetzen(r.mandant, { lohnarten: gefaelscht }, WER, JETZT);
    expect(r2.status).toBe(409);
    expect(r2.mandant).toBeUndefined();
  });
  it("ungültige Eingabe → 422 mit Grund", () => {
    const r = LA.lohnartenSetzen({ id: "m1" }, { lohnarten: voll({ grund: { quelle: " " } }) }, WER, JETZT);
    expect(r.status).toBe(422);
    expect(r.grund).toMatch(/Quelle/);
  });
  it("Verlauf je Lohnart begrenzt: darüber 409, nichts geschrieben", () => {
    let m = { id: "m1" };
    for (let i = 0; i < LA.VERLAUF_MAX; i++) m = LA.lohnartenSetzen(m, { lohnarten: voll({ grund: { nr: String(3000 + i) } }) }, WER, JETZT).mandant;
    expect(m.lohnarten.grund.verlauf).toHaveLength(LA.VERLAUF_MAX);
    const r = LA.lohnartenSetzen(m, { lohnarten: voll({ grund: { nr: "9998" } }) }, WER, JETZT);
    expect(r.status).toBe(409);
  });
  it("Gültigkeit: Hinweis, wenn eine Lohnart im Monat (noch) nicht gilt — keine Umrechnung", () => {
    const la = LA.lohnartenWirksam({ lohnarten: voll({ nacht: { gueltigAb: "2027-01-01" }, ruf: { gueltigBis: "2026-10-31" } }) });
    expect(LA.gueltigkeitHinweise(la, "2026-12")).toEqual([
      "Lohnart 1400 (Nachtzuschlag steuerfrei) gilt erst ab 01.01.2027.",
      "Lohnart 1510 (Rufbereitschaft) gilt nur bis 31.10.2026."]);
    expect(LA.gueltigkeitHinweise(la, "2027-01")).toEqual(["Lohnart 1510 (Rufbereitschaft) gilt nur bis 31.10.2026."]);
  });
});

describe("Server-Weg und Oberfläche", () => {
  const daten = readFileSync(new URL("../server/funktionen/daten.mjs", import.meta.url), "utf8");
  it("POST /api/lohnarten: aus → 404 vor allem anderen; Recht wie der Lohnexport (org.edit); unter der Raumsperre", () => {
    const i = daten.indexOf('pfad === "lohnarten"');
    expect(i).toBeGreaterThan(0);
    const block = daten.slice(i, i + 2500);
    expect(block).toMatch(/if \(!lohnartenEditorAn\(\)\) return antwort\(\{ fehler: "Nicht gefunden\." \}, 404\);/);
    expect(block.indexOf("lohnartenEditorAn()")).toBeLessThan(block.indexOf('abschlussRecht(s.rolle, "lohnexport")'));
    expect(block).toContain("unterRaumsperre(s.bestand");
    expect(block).toContain("lohnartenSetzen(");
  });
  it("GET /api/bestand meldet den Schalter nur, wenn er an ist; die Oberfläche zeigt den Editor nur dann", async () => {
    /* W52: der Lohn-Standard gilt je Betrieb — lohnSchalterFuer bekommt den eigenen Betrieb der Sitzung; sonst gleich. */
    expect(daten).toMatch(/const eigenerBestandG = eigenerMandant\(angeglichenG, s\);/);
    expect(daten).toMatch(/\.\.\.\(lohnSchalterFuer\(s\.rolle, eigenerBestandG\) \? \{ lohn: lohnSchalterFuer\(s\.rolle, eigenerBestandG\) \} : \{\}\)/);
    const S = await import("../src/lib/lohn-schalter.js");
    const { LohnartenEditor } = await import("../src/komponenten/lohnvorbereitung.jsx");
    const akt = new Proxy({}, { get: () => () => undefined });
    const m = { id: "m1", lohnarten: null };
    S.lohnSchalterSetzen(undefined);
    expect(renderToStaticMarkup(h(LohnartenEditor, { m, akt, darf: true }))).toBe("");
    S.lohnSchalterSetzen({ lohnartenEditor: true });
    expect(renderToStaticMarkup(h(LohnartenEditor, { m, akt, darf: false }))).toBe("");
    const t = renderToStaticMarkup(h(LohnartenEditor, { m, akt, darf: true })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(t).toContain("Lohnarten des Betriebs");
    expect(t).toContain("1200");
    expect(t).toContain("Startwert, keine Vorgabe");
    S.lohnSchalterSetzen(undefined);
  });
});
