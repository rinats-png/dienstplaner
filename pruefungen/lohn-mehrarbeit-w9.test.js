/* W9-Lohn 3 (Betreiberentscheidung 03.12. §5, Abgleich A-5): Lohnart 1200 (Mehrarbeit) wahlweise als Kontostand oder als
   Monatszuwachs — dunkel hinter CENTRIC_LOHN_MEHRARBEIT_WAHL (nur genau "true"). Ohne Schalter bleibt alles beim
   Kontostand, auch wenn eine Wahl gespeichert ist. Der Zuwachs entsteht beim Abschluss aus dem eingefrorenen Konto des
   Vormonats (Januar: Übertrag); fehlt es, gibt es keine Zeile, sondern einen Prüffall — kein erfundener Wert.
   Alle Daten erfunden. */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as LA from "../server/lib/lohnarten.mjs";
import { LOHNARTEN_STD } from "../server/lib/lohnrechnung.mjs";
import { mehrarbeitWahlAn, lohnSchalterFuer } from "../server/lib/schalter.mjs";

const JETZT = new Date("2026-12-03T10:00:00.000Z");
const WER = { personId: "l1", name: "Lea Leitung (erfunden)", rolle: "leitung" };
const voll = (ueber = {}) => Object.fromEntries(Object.entries(LOHNARTEN_STD).map(([k, v]) =>
  [k, { nr: v.nr, text: v.text, quelle: "Lohnartenschlüssel des Lohnbüros (erfunden)", ...(ueber[k] || {}) }]));
const ALT = process.env.CENTRIC_LOHN_MEHRARBEIT_WAHL;
afterEach(() => { if (ALT === undefined) delete process.env.CENTRIC_LOHN_MEHRARBEIT_WAHL; else process.env.CENTRIC_LOHN_MEHRARBEIT_WAHL = ALT; });

describe("Schalter CENTRIC_LOHN_MEHRARBEIT_WAHL", () => {
  it("nur genau „true“ schaltet ein; GET meldet ihn nur dann (Leitung, Planung, Kunde)", () => {
    for (const w of [undefined, "", "1", "TRUE", "true ", "yes"]) {
      if (w === undefined) delete process.env.CENTRIC_LOHN_MEHRARBEIT_WAHL; else process.env.CENTRIC_LOHN_MEHRARBEIT_WAHL = w;
      expect(mehrarbeitWahlAn(), String(w)).toBe(false);
      expect((lohnSchalterFuer("leitung") || {}).mehrarbeitWahl).toBeUndefined();
    }
    process.env.CENTRIC_LOHN_MEHRARBEIT_WAHL = "true";
    expect(mehrarbeitWahlAn()).toBe(true);
    expect(lohnSchalterFuer("leitung")).toMatchObject({ mehrarbeitWahl: true });
    expect(lohnSchalterFuer("mitarbeiter")).toBeNull();
  });
  it("ist in RELEASE-SCHALTER.json als schalter-aus geführt, im Betriebshandbuch und in .env.example", () => {
    const j = JSON.parse(readFileSync(new URL("../docs/acc45/RELEASE-SCHALTER.json", import.meta.url), "utf8"));
    expect(j.variablen.CENTRIC_LOHN_MEHRARBEIT_WAHL.klasse).toBe("schalter-aus");
    expect(readFileSync(new URL("../docs/BETRIEBSHANDBUCH.md", import.meta.url), "utf8")).toContain("`CENTRIC_LOHN_MEHRARBEIT_WAHL`");
    expect(readFileSync(new URL("../.env.example", import.meta.url), "utf8")).toContain("# CENTRIC_LOHN_MEHRARBEIT_WAHL=true");
  });
});

describe("Eingabe und Setzen der Wahl", () => {
  it("form nur an der Mehrarbeit, nur kontostand oder zuwachs", () => {
    expect(LA.lohnartenFehler(voll({ mehrarbeit: { form: "kontostand" } }))).toBeNull();
    expect(LA.lohnartenFehler(voll({ mehrarbeit: { form: "zuwachs" } }))).toBeNull();
    expect(LA.lohnartenFehler(voll({ mehrarbeit: { form: "differenz" } }))).toMatch(/Kontostand oder Zuwachs/);
    expect(LA.lohnartenFehler(voll({ nacht: { form: "zuwachs" } }))).toMatch(/nur die Mehrarbeit/);
  });
  it("ohne Freischaltung: Zuwachs → 422, nichts gesetzt; Kontostand ausdrücklich bleibt erlaubt", () => {
    const r = LA.lohnartenSetzen({ id: "m1" }, { lohnarten: voll({ mehrarbeit: { form: "zuwachs" } }) }, WER, JETZT);
    expect(r.status).toBe(422);
    expect(r.grund).toMatch(/nicht freigeschaltet/);
    const k = LA.lohnartenSetzen({ id: "m1" }, { lohnarten: voll({ mehrarbeit: { form: "kontostand" } }) }, WER, JETZT);
    expect(k.status).toBeUndefined();
    expect(k.mandant.lohnarten.mehrarbeit.form).toBeUndefined();
  });
  it("mit Freischaltung: Zuwachs gespeichert, im Verlauf nachvollziehbar; zurück auf Kontostand entfernt die Wahl", () => {
    const a = LA.lohnartenSetzen({ id: "m1" }, { lohnarten: voll() }, WER, JETZT).mandant;
    const z = LA.lohnartenSetzen(a, { lohnarten: voll({ mehrarbeit: { form: "zuwachs" } }) }, WER, JETZT, { mehrarbeitWahl: true });
    expect(z.geaendert).toEqual(["mehrarbeit"]);
    expect(z.mandant.lohnarten.mehrarbeit.form).toBe("zuwachs");
    expect(z.mandant.lohnarten.mehrarbeit.verlauf.at(-1).form).toBeUndefined();
    const k = LA.lohnartenSetzen(z.mandant, { lohnarten: voll() }, WER, JETZT, { mehrarbeitWahl: true });
    expect(k.geaendert).toEqual(["mehrarbeit"]);
    expect(k.mandant.lohnarten.mehrarbeit.form).toBeUndefined();
    expect(k.mandant.lohnarten.mehrarbeit.verlauf.at(-1).form).toBe("zuwachs");
    /* Schalter aus und gespeicherter Zuwachs: Wer weiter speichert, setzt die Wahl auf Kontostand zurück (fail-safe). */
    const n = LA.lohnartenSetzen(z.mandant, { lohnarten: voll({ mehrarbeit: { form: "zuwachs" }, grund: { nr: "2000" } }) }, WER, JETZT);
    expect(n.status).toBe(422);
  });
  it("mehrarbeitFormDunkel: ohne Schalter rechnet der Abschluss mit dem Kontostand, ohne den Betrieb zu ändern", () => {
    const m = { id: "m1", lohnarten: voll({ mehrarbeit: { form: "zuwachs" } }) };
    const d = LA.mehrarbeitFormDunkel(m);
    expect(d.lohnarten.mehrarbeit.form).toBeUndefined();
    expect(d.lohnarten.mehrarbeit.nr).toBe("1200");
    expect(m.lohnarten.mehrarbeit.form).toBe("zuwachs");
    const ohne = { id: "m2" };
    expect(LA.mehrarbeitFormDunkel(ohne)).toBe(ohne);
  });
});

describe("Oberfläche: die Wahl nur mit beiden Lohnschaltern", () => {
  it("ohne mehrarbeitWahl keine Auswahl, Text Kontostand; mit ihr Auswahl Kontostand/Zuwachs", async () => {
    const S = await import("../src/lib/lohn-schalter.js");
    const { LohnartenEditor } = await import("../src/komponenten/lohnvorbereitung.jsx");
    const akt = new Proxy({}, { get: () => () => undefined });
    const m = { id: "m1", lohnarten: voll({ mehrarbeit: { form: "zuwachs" } }) };
    const text = () => renderToStaticMarkup(h(LohnartenEditor, { m, akt, darf: true }));
    try {
      S.lohnSchalterSetzen({ lohnartenEditor: true });
      expect(text()).not.toContain("Mehrarbeit: Form");
      expect(text()).toContain("der Kontostand zum Monatsende");
      S.lohnSchalterSetzen({ lohnartenEditor: true, mehrarbeitWahl: true });
      expect(text()).toContain("Mehrarbeit: Form");
      expect(text()).toContain("Zuwachs im Monat");
      expect(text()).toContain("der Zuwachs des Kontos im Monat");
    } finally { S.lohnSchalterSetzen(undefined); }
  });
});
