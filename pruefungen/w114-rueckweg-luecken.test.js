/* W114 — Rückweglücken im W68-Werkzeug geschlossen (werkzeug/datenvertraeglichkeit.mjs).
   Der Lauf selbst braucht den Quellbaum des Live-Stands und startet Server; er läuft nicht in der Sammelprüfung, seine Zahlen
   stehen in docs/acc45/ABLAUF-E8-DEPLOY.md §13.3. Hier wird geprüft:
   1. Die Zusammenfassung zählt ein Rückweg-Risiko weder als bestanden noch verschweigt sie es; übersprungene Prüfungen
      stehen mit Grund in der Zahl „übersprungen“.
   2. Das Werkzeug deckt F1, F13/F15 (Rücksicherung über das Produkt), F16 (Sperrbuch und bereinigte Altlinks) und A-6 ab.
   3. Das Blatt nennt die Lücken nicht mehr als „nicht im W68-Werkzeug“, sondern die gemessenen Rückweg-Risiken, und die
      Zahlen aller vier Profile. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { zusammenfassung, PROFILE } from "../werkzeug/datenvertraeglichkeit.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const werkzeug = readFileSync(path.join(WURZEL, "werkzeug", "datenvertraeglichkeit.mjs"), "utf8");
const blatt = readFileSync(path.join(WURZEL, "docs", "acc45", "ABLAUF-E8-DEPLOY.md"), "utf8");
const abschnitt = (titel) => {
  const i = blatt.indexOf(titel);
  expect(i, titel).toBeGreaterThanOrEqual(0);
  const rest = blatt.slice(i + titel.length);
  const j = rest.search(/^#{2,3} /m);
  return j < 0 ? rest : rest.slice(0, j);
};

describe("W114 (1) Zusammenfassung", () => {
  const e = (ok, name = "x") => ({ phase: "P", name, ok, detail: "" });

  it("Risiken zählen nicht als bestanden und nicht als fehlgeschlagen, stehen aber mit Namen in der Zeile", () => {
    const z = zusammenfassung({ profil: "live", modus: "production", ergebnisse: [e(true), e(true), e(false, "kaputt")],
      risiken: [{ phase: "Phase 3 ALT", name: "F13 Ist-Zeit zurückgedreht" }], uebersprungen: [] });
    expect(z.text).toMatch(/bestanden 2 · fehlgeschlagen 1 \(P: kaputt\) · übersprungen 0/);
    expect(z.text).toMatch(/Rückweg-Risiken 1 \(Phase 3 ALT: F13 Ist-Zeit zurückgedreht\)/);
    expect(z.exit).toBe(1);
  });

  it("übersprungene Prüfungen werden mit Grund gezählt; ohne Fehlschlag Exit 0, auch mit Risiken", () => {
    const z = zusammenfassung({ profil: "aus", modus: "production", ergebnisse: [e(true)],
      risiken: [{ phase: "Phase 3 ALT", name: "R" }], uebersprungen: [{ phase: "Phase 2 NEU", name: "F1", grund: "ohne CENTRIC_SELBSTSTART kein Platzhalter" }] });
    expect(z.text).toMatch(/bestanden 1 · fehlgeschlagen 0 · übersprungen 1 \(Phase 2 NEU: F1 — ohne CENTRIC_SELBSTSTART kein Platzhalter\)/);
    expect(z.exit).toBe(0);
  });

  it("ohne Risiken steht „Rückweg-Risiken 0“ (nie weggelassen)", () => {
    expect(zusammenfassung({ profil: "live", modus: "production", ergebnisse: [e(true)], risiken: [], uebersprungen: [] }).text)
      .toMatch(/Rückweg-Risiken 0$/);
  });
});

describe("W114 (2) Abdeckung im Werkzeug", () => {
  it("F1: Platzhalter-Abschluss in NEU (403 ABSCHLUSS_PERSON_FEHLT), in ALT und wieder in NEU", () => {
    expect(werkzeug).toMatch(/ABSCHLUSS_PERSON_FEHLT/);
    expect(werkzeug).toMatch(/platzhalter/i);
  });
  it("F13/F15: Sicherung und Wiederherstellung über das Produkt in ALT und NEU", () => {
    for (const m of [/"\/api\/sicherung"/, /"\/api\/wiederherstellen"/, /WIEDERHERSTELLEN_BETRIEBSFOLGE/, /anker/]) expect(werkzeug).toMatch(m);
  });
  it("F16: Altfeed, Bereinigung mit den Bibliotheken des neuen Stands, Sperrbuch über ALT, Rücksicherung", () => {
    for (const m of [/altlinksBereinigen/, /\/kalender\/feed\//, /\/kalender\/einrichten/, /zugang-widerrufe\.json/]) expect(werkzeug).toMatch(m);
  });
  it("A-6: Mindestgruppe in NEU 422, ALT-Wert, Lesen in NEU fail-closed", () => {
    for (const m of [/KLEINGRUPPE_UNGUELTIG/, /kleingruppeK/]) expect(werkzeug).toMatch(m);
  });
  it("Profile unverändert", () => {
    expect(Object.keys(PROFILE).sort()).toEqual(["aus", "live", "vierAugen", "vollNeu"]);
  });
});

describe("W114 (3) Blatt §13.3", () => {
  it("keine Lücke mehr „nicht im W68-Werkzeug“; Zahlen aller vier Profile; Risiken benannt", () => {
    const s = abschnitt("### 13.3");
    expect(s).not.toMatch(/nicht im W68-Werkzeug/i);
    for (const p of ["live", "vierAugen", "vollNeu", "aus"])
      expect(s, p).toMatch(new RegExp("`" + p + "`[^\\n]*bestanden \\d+ · fehlgeschlagen \\d+ · übersprungen \\d+"));
    expect(s).toMatch(/Rückweg-Risik/);
    expect(s).toMatch(/W114/);
    expect(s).toMatch(/keine Rücksicherung über das Produkt/);
  });
});
