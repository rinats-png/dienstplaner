/* Zwischenabnahme 11.12.2026, Nachbesserung (Befunde B-2, B-3, C-3): statische Prüfung der Regeln und Strukturen.
   Die Messung im Browser (Reflow bei 360 px, Zielgröße am Rechner) steht in docs/acc45/zwischenabnahme-2026-12-11.md und wird isoliert gefahren. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("Zwischenabnahme: Nachbesserung", () => {
  it("B-2: lange Wörter in Überschriften der Rechtstexte brechen um (Reflow 360 px)", () => {
    const css = lies("src/v4/app-stil.js");
    expect(css).toMatch(/\.rechtsinhalt h2, :root\[data-v4-app\] \.rechtsinhalt h3, :root\[data-v4-app\] \.rechtsinhalt h4\{overflow-wrap:break-word; hyphens:auto;\}/);
    /* Die Überschrift 28 px bleibt, die Rasterspalte bleibt: nur der Umbruch kommt hinzu. */
    expect(css).toContain(".rechtsinhalt h2:first-of-type{font-size:28px !important;");
    expect(css).toContain(".rechtsinhalt{min-width:0;");
  });

  it("B-3: .schalter ist in jeder Breite mindestens 24 px hoch (WCAG 2.5.8)", () => {
    const geraete = lies("src/ui/geraete.js");
    expect(geraete).toMatch(/^\.schalter\{height:24px;\} \.schalter i\{top:3px;\}$/m);
    expect(geraete).not.toMatch(/@media[^\n]*\.schalter/);
  });

  it("C-3: leere Spaltenköpfe tragen einen nur für Bildschirmleser lesbaren Namen", () => {
    expect(lies("src/ansichten/lagebild.jsx")).toContain('<th scope="col"><span className="nurLeser">Einheit</span></th>');
    expect(lies("src/ansichten/nachweise.jsx")).toContain('{h || <span className="nurLeser">Aktionen</span>}');
    expect(lies("src/ansichten/personal.jsx")).toContain('{h || <span className="nurLeser">Aktionen</span>}');
    expect(lies("src/App.jsx")).toMatch(/\.nurLeser\{position:absolute;/);
  });

  it("C-3: Betriebsrat-Ansichten Branchenmodule und Auswertung haben eine h1 (auch im Lade- und Leerzustand)", () => {
    expect(lies("src/module/betriebsrat-sicht.js")).toContain('h("h1", { style: { margin: 0, fontSize: 18 } }, "Branchenmodule")');
    const app = lies("src/App.jsx");
    expect(app).toContain('<div><H1>Auswertung</H1><Card><Leer titel="Die Auswertung wird berechnet"');
    expect(app).toContain('<div><H1>Auswertung</H1><Card><Leer titel="Keine Auswertung"');
  });

  it("C-3: die Anmeldeseite hat ein main-Element", () => {
    const main = lies("src/main.jsx");
    expect(main).toContain('<main style={{ width: "min(680px, 100%)", margin: "0 auto" }}>');
    expect(main.match(/<\/main>/g)).toHaveLength(1);
  });
});
