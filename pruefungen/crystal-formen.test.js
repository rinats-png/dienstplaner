/* ==========================================================================
   CRYSTAL 1.5 — Charakteristische Formen & Startseiten-Hierarchie (V3 § 5/6)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CrystalKarte, CrystalStufenKarte, CrystalAussparung, CrystalEinlass,
  CrystalPfeil, CrystalKonturReflex, CrystalHinweisKompakt,
  stufenPfad, aussparungPfad, syncSquircleFallback,
} from "../src/crystal15/CrystalFormen.jsx";
import { naechsteUebergabe, HeuteErledigen } from "../src/komponenten/startkacheln.jsx";
import { ResturlaubBand } from "../src/ansichten/resturlaub-hinweise.jsx";

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");

describe("crystal-formen.css: reine Struktur, Barrierefreiheit, Druck", () => {
  const css = lies("src/crystal15/crystal-formen.css").replace(/\/\*[\s\S]*?\*\//g, " ");
  it("enthält keine Farbliterale, keine eigene Schrift und keine Netzadressen", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|color-mix\(/);
    expect(css.replace(/font-family:\s*inherit/g, "")).not.toMatch(/font-family/);
    expect(css).not.toMatch(/https?:\/\/|@import/);
  });
  it("alle Rückfälle für Barrierefreiheit, Druck, Bewegung und Touch vorhanden", () => {
    expect(css).toContain(".feldmodus");
    expect(css).toContain("prefers-reduced-transparency: reduce");
    expect(css).toContain("prefers-contrast: more");
    expect(css).toContain("forced-colors: active");
    expect(css).toContain("@media print");
    expect(css).toContain("@supports not ((backdrop-filter: blur(1px))");
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toContain("pointer: coarse");
  });
});

describe("CrystalFormen.jsx: Bausteine, Pfade, SSR-Sicherheit", () => {
  it("stufenPfad und aussparungPfad erzeugen gültige SVG-Pfade", () => {
    expect(stufenPfad(600, 300, 180, 420, 64)).toMatch(/^M[\d.]+ 0 H[\d.]+ C.+ Z$/);
    expect(stufenPfad(0, 0, 10, 20, 30)).toBe("");
    expect(aussparungPfad(400, 280, 140, 32)).toMatch(/^M[\d.]+ 0 H[\d.]+ .+a[\d.]+ [\d.]+ 0 0 0 0 [\d.]+.+ Z$/);
    expect(aussparungPfad(0, 0, 100)).toBe("");
    expect(() => syncSquircleFallback()()).not.toThrow();
  });

  it("alle Komponenten rendern barrierefrei und ohne Farbliterale im Markup", () => {
    const html = [
      renderToStaticMarkup(h(CrystalKarte, { asymmetrisch: true, "aria-label": "Test" }, "Inhalt")),
      renderToStaticMarkup(h(CrystalStufenKarte, { oben: [h("span", { key: "a" }, "Links"), h("span", { key: "b" }, "Rechts")] }, "Körper")),
      renderToStaticMarkup(h(CrystalAussparung, { aktiv: true }, h("button", { type: "button", "data-c15f-zeile": "" }, "Zeile"))),
      renderToStaticMarkup(h(CrystalEinlass, { als: "button" }, "Aktion")),
      renderToStaticMarkup(h(CrystalPfeil, { variante: "akzent", "aria-label": "Öffnen" })),
      renderToStaticMarkup(h(CrystalKonturReflex, { pfad: "M0 0 H10", breite: 10, hoehe: 10 })),
      renderToStaticMarkup(h(CrystalHinweisKompakt, { titel: "Hinweis", aktion: h("button", { type: "button" }, "OK") }, "Details-Text")),
    ].join("\n");
    expect(html).toContain("c15f-karte c15f-asym");
    expect(html).toContain("c15f-stufe");
    expect(html).toContain("c15f-aussparung");
    expect(html).toContain("c15f-einlass");
    expect(html).toContain("c15f-pfeil--akzent");
    expect(html).toContain("c15f-stufen-kante");
    expect(html).toContain("<details");
    expect(html).toContain("<summary>Details</summary>");
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  });
});

describe("Startseiten-Hierarchie & reale Übergabe", () => {
  it("prioritaeten.jsx zeigt StartBento vor StartAktionen", () => {
    const q = lies("src/ansichten/prioritaeten.jsx");
    expect(q.indexOf("<StartBento")).toBeGreaterThan(-1);
    expect(q.indexOf("<StartAktionen")).toBeGreaterThan(-1);
    expect(q.indexOf("<StartBento")).toBeLessThan(q.indexOf("<StartAktionen"));
  });

  it("naechsteUebergabe liest nur echte Schicht-Endzeiten (kein erfundener Wert)", () => {
    expect(naechsteUebergabe([])).toBeNull();
    expect(naechsteUebergabe([{ da: { name: "Ohne Zeit" } }])).toBeNull();
    expect(naechsteUebergabe([{ da: { ende: "14:00" } }, { da: { ende: "22:00" } }])).toMatch(/^\d{2}:\d{2}$/);
  });

  it("ResturlaubBand ist platzsparend aufklappbar, Inhalt & Aktion bleiben erhalten", () => {
    const html = renderToStaticMarkup(h(ResturlaubBand, { anzahl: 2, onVerschicken: () => {} }));
    expect(html).toContain("2 Hinweise zum Resturlaub fällig.");
    expect(html).toContain("Jetzt verschicken");
    expect(html).toContain("<details");
    expect(html).toContain("CENTRIC lässt keinen Urlaub automatisch verfallen.");
  });

  it("HeuteErledigen nutzt CrystalAussparung mit kreisförmigem Pfeilzeiger und data-c15f-zeile", () => {
    const html = renderToStaticMarkup(h(HeuteErledigen, {
      oben: [{ id: "luecke", zahl: 2, einheit: "Plätze", titel: "Heute fehlt Besetzung", ton: "danger", knopf: "Lücken schließen", weg: () => {} }],
    }));
    expect(html).toContain("c15f-aussparung");
    expect(html).toContain("c15f-pfeil--akzent");
    expect(html).toContain('data-c15f-zeile=""');
    expect(html).toContain("Heute fehlt Besetzung");
  });

  it("Lagebild, Offene Schichten und Dienstbuch nutzen charakteristische Crystal-Formklassen ohne Farbliterale", () => {
    const lage = lies("src/ansichten/lagebild.jsx");
    const offene = lies("src/ansichten/offeneschichten.jsx");
    const prio = lies("src/ansichten/prioritaeten.jsx");
    expect(lage).toContain("c15f-karte c15f-asym");
    expect(lage).toContain("c15f-achtung-zeile");
    expect(offene).toContain("c15f-karte c15f-asym");
    expect(offene).toContain("c15f-luecke-zeile");
    expect(prio).toContain("<CrystalKarte als=\"div\" asymmetrisch className=\"c15f-dienstbuch\">");
    for (const [name, q] of [["lagebild", lage], ["offeneschichten", offene], ["prioritaeten", prio]]) {
      const ohne = q.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, "");
      expect(ohne, name).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    }
  });
});
