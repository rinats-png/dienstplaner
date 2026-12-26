/* ==========================================================================
   P27-W08 — Tablet plan@820x1180 Touch-Ziele (>= 44 px, PB-49/78/79)

   Prueft, dass die in W26B gemessenen 29 Bedienelemente unter 44 px auf
   Tablet-Kompakt (Sprunglink, Monatsplan-Kopf/Zeitwahl, Wochenliste,
   Tourleiste inkl. Checkbox) in src/tablet/tablet-monatsplan.css strikt auf
   Tablet-Kompakt / groben Zeiger begrenzt auf >= 44 x 44 px gehoben werden,
   sodass Desktop 1440x900 unveraendert bleibt.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");
const ohneKommentare = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");

function spezifitaet(selektor) {
  let ids = 0;
  let klassen = 0;
  let typen = 0;
  const ohneNotIsHas = selektor.replace(/:(?:is|has|not)\(([^)]*)\)/g, (_, inner) => {
    const beste = inner.split(",").map((teil) => spezifitaet(teil.trim())).sort((a, b) => (
      b[0] - a[0] || b[1] - a[1] || b[2] - a[2]
    ))[0] || [0, 0, 0];
    ids += beste[0];
    klassen += beste[1];
    typen += beste[2];
    return " ";
  });
  const bereinigt = ohneNotIsHas.replace(/\[[^\]]+\]/g, () => { klassen += 1; return " "; });
  ids += (bereinigt.match(/#[a-zA-Z_-][\w-]*/g) || []).length;
  klassen += (bereinigt.match(/\.[a-zA-Z_-][\w-]*/g) || []).length;
  klassen += (bereinigt.match(/:[a-zA-Z-]+/g) || []).length;
  const nurTypen = bereinigt.replace(/[#.][a-zA-Z_-][\w-]*/g, " ").replace(/:[a-zA-Z-]+/g, " ");
  typen += (nurTypen.match(/\b[a-zA-Z][a-zA-Z0-9-]*\b/g) || []).length;
  return [ids, klassen, typen];
}

function striktGroesser(a, b) {
  return a[0] > b[0] || (a[0] === b[0] && (a[1] > b[1] || (a[1] === b[1] && a[2] > b[2])));
}

describe("P27-W08 — Tablet Monatsplan 44-px-Touch-Ziele (PB-49/78/79)", () => {
  const vollCss = lies("src/tablet/tablet-monatsplan.css");
  const startMarker = "/* --- Tablet-Kompakt & Grober Zeiger: 44-px-Touch-Ziele im Monatsplan (PB-49/78/79) --- */";
  const abschnitt = vollCss.includes(startMarker) ? vollCss.slice(vollCss.indexOf(startMarker)) : "";
  const css = ohneKommentare(abschnitt);

  it("definiert den Abschnitt token-/groessenrein ohne Farbliterale und strikt auf Tablet/Coarse begrenzt", () => {
    expect(abschnitt.length).toBeGreaterThan(0);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);

    const vorMedia = css.slice(0, css.indexOf("@media (pointer: coarse)"));
    const nachMedia = css.slice(css.indexOf("@media (pointer: coarse)"));
    expect(vorMedia.length).toBeGreaterThan(0);
    expect(nachMedia).toContain("@media (pointer: coarse)");

    for (const block of vorMedia.match(/[^{}]+\{[^}]*\}/g) || []) {
      const sel = block.slice(0, block.indexOf("{")).trim();
      for (const einzel of sel.split(/,(?![^(]*\))/).map((s) => s.trim())) {
        expect(einzel, einzel).toContain('[data-geraet="tablet-kompakt"]');
        expect(einzel, einzel).toContain('[data-layout="kompakt"]');
      }
    }

    const coarseBody = nachMedia.slice(nachMedia.indexOf("{") + 1, nachMedia.lastIndexOf("}"));
    for (const block of coarseBody.match(/[^{}]+\{[^}]*\}/g) || []) {
      const sel = block.slice(0, block.indexOf("{")).trim();
      for (const einzel of sel.split(/,(?![^(]*\))/).map((s) => s.trim())) {
        expect(einzel, einzel).toContain(".tc-shell");
      }
    }
  });

  it("hebt alle 29 W26B-Zielgruppen unter Tablet-Kompakt und pointer:coarse auf mindestens 44x44 px", () => {
    const erwarteteZiele = [
      "> .sprung",
      ".mp-kompakt > div:first-child :is(.btn, .sel, .seg button)",
      ".mp-kompakt :is(.btn-sm, .zeitwahl button, .c15-wtag-kopf)",
      '.tourleiste :is(button, input[type="checkbox"])',
    ];
    const [tabletTeil, coarseTeil] = css.split("@media (pointer: coarse)");
    for (const teil of [tabletTeil, coarseTeil]) {
      for (const ziel of erwarteteZiele) {
        expect(teil).toContain(ziel);
      }
      expect(teil).toContain("min-width: 44px;");
      expect(teil).toContain("min-height: 44px;");
      expect(teil).toContain("box-sizing: border-box;");
      expect(teil).toContain("height: auto;");
      expect(teil).toContain("flex-shrink: 0;");
      expect(teil).toContain("margin: 0;");
    }
  });

  it("uebertrifft die konkurrierenden Spezifitaeten aus start-stil, app-stil und crystal.css", () => {
    const konkurrenz = [
      [".mp-kompakt > div:first-child .btn", ':root[data-v4-app] .sw-root .tc-shell:is([data-geraet="tablet-kompakt"], [data-layout="kompakt"]) .mp-kompakt > div:first-child :is(.btn, .sel, .seg button)'],
      ["html[data-v4-app] .btn-sm", ':root[data-v4-app] .sw-root .tc-shell:is([data-geraet="tablet-kompakt"], [data-layout="kompakt"]) .mp-kompakt :is(.btn-sm, .zeitwahl button, .c15-wtag-kopf)'],
      [".mp-kompakt > div:first-child .zeitwahl button", ':root[data-v4-app] .sw-root .tc-shell:is([data-geraet="tablet-kompakt"], [data-layout="kompakt"]) .mp-kompakt :is(.btn-sm, .zeitwahl button, .c15-wtag-kopf)'],
      [':root[data-v4-app] .tourleiste div[style*="flex-direction: column"] > button:not(.btn)', ':root[data-v4-app] .sw-root .tc-shell:is([data-geraet="tablet-kompakt"], [data-layout="kompakt"]) .tourleiste :is(button, input[type="checkbox"])'],
      [':root[data-v4-app] .tourleiste div[style*="flex-direction: column"] > button:not(.btn)', ':root[data-v4-app] .sw-root .tc-shell .tourleiste :is(button, input[type="checkbox"])'],
      [".sprung", ':root[data-v4-app] .sw-root:has(.tc-shell[data-geraet="tablet-kompakt"], .tc-shell[data-layout="kompakt"]) > .sprung'],
    ];
    for (const [alt, neu] of konkurrenz) {
      expect(striktGroesser(spezifitaet(neu), spezifitaet(alt)), `${neu} vs ${alt}`).toBe(true);
    }
  });

  it("Zeitwahl und Wochenliste liefern die erwarteten CSS-Hooks", async () => {
    const { Zeitwahl } = await import("../src/gestalt/ansichten.jsx");
    const zwHtml = renderToStaticMarkup(h(Zeitwahl, {
      onZurueck: () => {},
      onHeute: () => {},
      onWeiter: () => {},
    }));
    expect(zwHtml).toContain('class="zeitwahl noprint"');
    expect((zwHtml.match(/<button\b/g) || []).length).toBe(3);

    const { Wochenliste } = await import("../src/ansichten/wochenliste.jsx");
    const m = {
      bundesland: "BE",
      dienstarten: [{ id: "f", name: "Frueh", kurz: "F", farbe: "#2a785d", start: "06:00", ende: "14:00" }],
    };
    const wlHtml = renderToStaticMarkup(h(Wochenliste, {
      sitz: { mandant: m },
      ym: "2026-12",
      oeffneTag: () => {},
      bes: {},
      lage: { tage: [] },
      stufe: true,
    }));
    expect(wlHtml).toContain('class="wl-kompakt"');
    expect(wlHtml).toContain("btn-sm");
    expect(wlHtml).toContain('class="c15-wtag-kopf"');
  });
});
