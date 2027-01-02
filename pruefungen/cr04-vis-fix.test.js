/* ==========================================================================
   CR-04-VIS-FIX — Regressionstests für die 6 pixel-belegten Befunde aus
   cr04-vis-befunde.json (Basis ea5e745c5).
   1. [HOCH]   personal.jsx: plusSumme im return-Objekt (kein „+– h“).
   2. [HOCH]   bausteine.jsx: leere Planzelle nutzt C.flaecheStill statt C.bg.
   3. [MITTEL] tauschboerse.jsx & mobil.jsx: !da nutzt Icon „tausch“ statt „·“.
   4. [MITTEL] rahmen-stil.js & crystal.css: .kopfblock.c15-kopf deckender.
   5. [MITTEL] GlasSchicht.jsx: data-thema schlägt data-v4-thema in data-v4-app.
   6. [NIEDRIG] uebersichten-3.jsx Fortsetzungs-Label, tourleiste.jsx schmal,
                PlanGlas.jsx kompaktere Filterleiste.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Planzelle } from "../src/ui/bausteine.jsx";
import { C } from "../src/farben.js";
import { rahmenStil } from "../src/app/rahmen-stil.js";
import { planGlasStil } from "../src/crystal15/PlanGlas.jsx";
import { leseDomKonfiguration } from "../src/crystal15/GlasSchicht.jsx";
import { ZeitachseWoche } from "../src/komponenten/uebersichten-3.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");

const dokMock = (attrs) => ({
  documentElement: {
    hasAttribute: (k) => k in attrs && attrs[k] !== null && attrs[k] !== undefined,
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
  },
});

describe("CR-04-VIS-FIX: Befunde 1–6", () => {
  it("1 [HOCH]: personal.jsx liefert plusSumme in kennzahlen zurück (kein +– h)", () => {
    const q = lies("src/ansichten/personal.jsx");
    expect(q).toMatch(/const plusSumme = plus\.reduce/);
    expect(q).toMatch(/return\s*\{[^}]*\bplusSumme\b[^}]*\};/);
    expect(q).toContain("kennzahlen.plusSumme");
  });

  it("2 [HOCH]: leere Planzelle nutzt C.flaecheStill statt C.bg", () => {
    const html = renderToStaticMarkup(h(Planzelle, { da: null }));
    expect(html).toContain(C.flaecheStill);
    expect(html).not.toContain(`background:${C.bg}`);
  });

  it("3 [MITTEL]: tauschboerse.jsx und mobil.jsx nutzen Token-Platzhalter mit Icon „tausch“ bei !da", () => {
    const tb = lies("src/ansichten/tauschboerse.jsx");
    const mb = lies("src/ansichten/mobil.jsx");
    expect(tb).toContain('da ? <Zelle da={da} size={40} /> : <span className="tausch-platzhalter gross" aria-hidden="true"><Icon n="tausch" size={18} /></span>');
    expect(mb).toContain('da ? <Zelle da={da} size={36} /> : <span className="tausch-platzhalter klein" aria-hidden="true"><Icon n="tausch" size={16} /></span>');
    const rs = rahmenStil();
    expect(rs).toContain(".tausch-platzhalter{");
    expect(rs).toContain("var(--v4-flaeche-still)");
    expect(rs).toContain("var(--v4-r-mittel)");
  });

  it("4 [MITTEL]: .kopfblock.c15-kopf und .c15-kopf besitzen deckenden Rückhalt gegen Scroll-Durchscheinen", () => {
    const rs = rahmenStil();
    expect(rs).toContain(".sw-root:not(.feldmodus) .kopfblock.c15-kopf{background-color:color-mix(in srgb, var(--v4-bg) 82%, transparent);");
    const css = lies("src/crystal15/crystal.css");
    expect(css).toMatch(/\.c15-kopf\s*\{[^}]*background-color:\s*var\(--c15-kopf\);/);
  });

  it("5 [MITTEL]: GlasSchicht bevorzugt in der App data-thema vor data-v4-thema und beobachtet data-v4-app", () => {
    expect(leseDomKonfiguration(dokMock({ "data-v4-app": "", "data-v4-thema": "hell", "data-thema": "dunkel" }), null, false).thema).toBe("dunkel");
    expect(leseDomKonfiguration(dokMock({ "data-v4-app": "", "data-v4-thema": "dunkel", "data-thema": "hell" }), null, false).thema).toBe("hell");
    expect(leseDomKonfiguration(dokMock({ "data-v4-thema": "dunkel", "data-thema": "hell" }), null, false).thema).toBe("dunkel");
    expect(leseDomKonfiguration(dokMock({ "data-v4-app": "", "data-v4-thema": "dunkel" }), null, false).thema).toBe("dunkel");
    const gs = lies("src/crystal15/GlasSchicht.jsx");
    expect(gs).toMatch(/attributeFilter:\s*\[[^\]]*"data-v4-app"[^\]]*\]/);
  });

  it("6a [NIEDRIG]: ZeitachseWoche beschriftet Fortsetzungsbänder sichtbar statt leer", () => {
    const html = renderToStaticMarkup(h(ZeitachseWoche, {
      heuteD: "2026-12-20",
      jetztMin: null,
      oeffneTag: () => {},
      zeilen: [{
        datum: "2026-12-20",
        lagen: 1,
        teile: [{
          key: "n1-v",
          da: { id: "n1", name: "Nachtdienst", kurz: "N", farbe: "#334466", start: "22:00", ende: "06:00" },
          von: 0,
          bis: 360,
          lage: 0,
          fortsetzung: true,
          text: "",
        }],
      }],
    }));
    expect(html).toContain(">N (Forts.)</button>");
  });

  it("6b [NIEDRIG]: tourleiste.jsx blendet abgeschnittenen Titel auf <= 420px aus", () => {
    const tl = lies("src/ansichten/tourleiste.jsx");
    expect(tl).toContain('className="tour-titel"');
    const rs = rahmenStil();
    expect(rs).toMatch(/@media \(max-width:\s*420px\)\{[\s\S]*\.tourleiste \.tour-titel\{display:none;\}/);
  });

  it("6c [NIEDRIG]: PlanGlas.jsx nutzt kompaktere Filterleiste", () => {
    const css = planGlasStil();
    expect(css).toContain(".c15-stufe-inhalt .filterleiste .suchfeld{flex:1 1 160px; max-width:240px; min-width:0;}");
  });
});
