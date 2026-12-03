/* W4 Designabnahme 24–46 (lokal gegen den Live-Codestand, 2026-12-03): kleine Abweichungen zur Designreferenz,
   test-first behoben. Je Fall die Stelle der Referenz (design/referenz/ansichten/hell/NN_*.png). */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");

describe("W4 Abnahme 24–46", () => {
  it("27 Verteilung: Leitung und Planung sehen zuerst das Diagramm (Referenz 27), die Tabelle bleibt umschaltbar", () => {
    const q = lies("src/ansichten/verteilung.jsx");
    expect(q).toContain('useState("diagramm")');
    expect(q).toContain('{ id: "tabelle", label: "Tabelle" }');
    /* Die Schichtverantwortung bekommt weiterhin kein Abweichungsdiagramm (P1-A). */
    expect(q).toContain('haupt={!sv && darstellung === "diagramm" ?');
  });
  it("32 Belastung: „Was die Stufen bedeuten“ als dunkle Karte (Referenz 32)", () => {
    const q = lies("src/ansichten/belastung.jsx");
    const i = q.indexOf("Was die Stufen bedeuten");
    expect(i).toBeGreaterThan(0);
    expect(q.slice(Math.max(0, i - 400), i)).toContain('className="uv-k dunkel"');
  });
  it("35 Leistungsnachweis: „Abgeleitet, nicht geschrieben“ als dunkle Karte (Referenz 35), Aussage unverändert", () => {
    const q = lies("src/ansichten/auftraggeberbericht.jsx");
    const i = q.indexOf("Der Nachweis wird nicht geschrieben, sondern abgeleitet.");
    expect(i).toBeGreaterThan(0);
    expect(q.slice(Math.max(0, i - 600), i)).toContain('className="uv-k dunkel"');
    expect(q).toContain("keine einzige Übergabe");
  });
});
