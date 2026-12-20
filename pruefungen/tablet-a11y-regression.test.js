/* ==========================================================================
   QA-2 — TABLET-BARRIEREFREIHEIT (WCAG 2.2 AA, 44/48 px) & REGRESSION

   Statische & mathematische Regressionsprüfung über:
     - alle 9 Bestands-Viewports (320×568 .. 2560×1440)
     - alle 14 Tablet-Viewports (600×960 .. 1200×1800, Hoch- & Querformat)
     - Touch-Zielgrößen (44×44 / 48×48 px, --v4-ziel, @media pointer:coarse)
     - Komposit-Kontrast-Helper auf Crystal-Light- & Midnight-Amber-Glasflächen
     - Nicht-Farb-Merkmale im Monatsplan (Kürzel, gestrichelter Rand, Zahlen/aria-label)
     - Fokus-Doppelring (:focus-visible >= 3,0:1 über allen Glasflächen)
     - Bildschirmtastatur-/Split-Screen-Verträge (Resize/Scroll-Padding/Container-Query)
     - Reduzierte Transparenz, reduzierter Kontrastverlust, forced-colors, Bewegung
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { V4_FARBEN, V4_CRYSTAL, V4_FOKUS, V4_BREAKPOINTS } from "../src/v4/tokens.js";
import { planGlasStil } from "../src/crystal15/PlanGlas.jsx";
import {
  parseFarbe,
  porterDuffUeber,
  kontrastVerhaeltnis,
  pruefeKompositKontrast,
  pruefeFokusKontrast,
  pruefeKomponentenA11yAudit,
} from "../werkzeug/crystal15-kontrast-komposit.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");

/** 9 verbindliche Bestands-Viewports (Smartphone 320 px bis Ultrawide 2560 px). */
const BESTANDS_VIEWPORTS = Object.freeze([
  { name: "phone-xs", w: 320, h: 568 },
  { name: "phone-s", w: 360, h: 740 },
  { name: "phone-m", w: 390, h: 844 },
  { name: "phone-l", w: 430, h: 932 },
  { name: "tablet-p", w: 768, h: 1024 },
  { name: "tablet-l", w: 1024, h: 768 },
  { name: "laptop", w: 1280, h: 800 },
  { name: "desktop-fhd", w: 1920, h: 1080 },
  { name: "desktop-qhd", w: 2560, h: 1440 },
]);

/** 14 verbindliche Tablet-Viewports (jeweils Hoch- und Querformat = 28 Orientierungen). */
const TABLET_VIEWPORTS = Object.freeze([
  [600, 960], [720, 1280], [744, 1133], [768, 1024], [800, 1280],
  [810, 1080], [820, 1180], [834, 1194], [834, 1210], [900, 1440],
  [960, 1536], [1024, 1366], [1032, 1376], [1200, 1800],
]);

/** Ermittelt die aktive Navigationsschale anhand des CSS-Breakpoints (rahmen-stil.js: 1024/1025 px). */
function schalenModusFuer(breite) {
  return breite <= V4_BREAKPOINTS.desktop ? "schublade-oder-tabbar" : "seitenleiste";
}

/** Berechnet den Porter-Duff-Komposit-Kontrast einer Textfarbe über einer Glasfläche auf dem Seitenhintergrund. */
function glasKontrast(vordergrund, glasRgba, grundHex) {
  const fg = parseFarbe(vordergrund);
  const glas = parseFarbe(glasRgba);
  const grund = parseFarbe(grundHex);
  const flaeche = porterDuffUeber(glas, grund);
  return kontrastVerhaeltnis(fg, flaeche);
}

describe("QA-2: Viewport-Matrix (9 Bestand + 14 Tablet Hoch/Quer)", () => {
  it("deckt alle 9 Bestands-Viewports von 320×568 bis 2560×1440 eindeutig und sortiert ab", () => {
    expect(BESTANDS_VIEWPORTS).toHaveLength(9);
    expect(BESTANDS_VIEWPORTS[0]).toMatchObject({ w: 320, h: 568 });
    expect(BESTANDS_VIEWPORTS.at(-1)).toMatchObject({ w: 2560, h: 1440 });
    for (let i = 1; i < BESTANDS_VIEWPORTS.length; i += 1) {
      expect(BESTANDS_VIEWPORTS[i].w).toBeGreaterThan(BESTANDS_VIEWPORTS[i - 1].w);
    }
    expect(V4_BREAKPOINTS).toMatchObject({ s: 360, m: 430, tablet: 768, desktop: 1024, breit: 1440 });
    expect(schalenModusFuer(320)).toBe("schublade-oder-tabbar");
    expect(schalenModusFuer(768)).toBe("schublade-oder-tabbar");
    expect(schalenModusFuer(1024)).toBe("schublade-oder-tabbar");
    expect(schalenModusFuer(1025)).toBe("seitenleiste");
    expect(schalenModusFuer(2560)).toBe("seitenleiste");
  });

  it("deckt alle 14 Tablet-Viewports in Hoch- und Querformat (28 Orientierungen) eindeutig ab", () => {
    expect(TABLET_VIEWPORTS).toHaveLength(14);
    const orientierungen = TABLET_VIEWPORTS.flatMap(([w, h]) => [
      { modus: "portrait", w: Math.min(w, h), h: Math.max(w, h) },
      { modus: "landscape", w: Math.max(w, h), h: Math.min(w, h) },
    ]);
    expect(orientierungen).toHaveLength(28);
    expect(orientierungen.every((o) => o.w >= 600 && o.h >= 600)).toBe(true);
    expect(orientierungen.filter((o) => o.modus === "portrait" && o.w <= 1024)).toHaveLength(12);
    expect(orientierungen.filter((o) => o.modus === "portrait" && o.w > 1024)).toHaveLength(2);
    expect(orientierungen.filter((o) => o.modus === "landscape" && o.w <= 1024)).toHaveLength(2);
    expect(orientierungen.filter((o) => o.modus === "landscape" && o.w > 1024)).toHaveLength(12);
  });

  it("verifiziert Breakpoint-Regeln in rahmen-stil.js und App.jsx (kein toter Zwischenbereich)", () => {
    const rahmen = lies("src/app/rahmen-stil.js");
    const app = lies("src/App.jsx");
    expect(rahmen).toContain("@media (min-width: 1025px)");
    expect(rahmen).toContain("@media (max-width: 1024px)");
    expect(rahmen).toContain("@media (max-width: 640px)");
    expect(rahmen).toContain("@media (max-width: 359px)");
    expect(rahmen).toContain("@media (max-height: 500px) and (orientation: landscape)");
    expect(app).toContain("@media (max-width: 900px)");
    expect(app).toContain("@media (max-width: 560px)");
  });
});

describe("QA-2: Touch-Zielgrößen (44×44 / 48×48 px)", () => {
  it("Basis-Token --v4-ziel ist 44px und Fokusbreite 3px", () => {
    expect(V4_FOKUS.ziel).toBe("44px");
    expect(V4_FOKUS.breite).toBe("3px");
    expect(V4_FOKUS.abstand).toBe("2px");
  });

  it("rahmen-stil.js, App.jsx und PlanGlas halten 44/48 px Touch-Ziele ein", () => {
    const rahmen = lies("src/app/rahmen-stil.js");
    const app = lies("src/App.jsx");
    const planStil = planGlasStil();
    expect(rahmen).toContain(".leiste-knopf{width:44px; height:44px;");
    expect(rahmen).toContain(".bpille{width:48px; min-height:48px;");
    expect(rahmen).toContain(".bpille{width:100%; min-height:44px;");
    expect(rahmen).toContain(".m-tabs button{flex:1 0 auto; min-width:56px; min-height:48px;");
    expect(rahmen).toContain(".tabbar button{flex:1 0 auto; min-width:54px; min-height:48px;");
    expect(rahmen).toContain(".kopfleiste .suchknopf{min-width:44px; min-height:44px; width:44px; height:44px;");
    expect(rahmen).toContain(".kopfleiste .avatarknopf{min-width:44px; min-height:44px; width:44px; height:44px;");
    expect(app).toContain(".planzelle{min-height:44px !important;}");
    expect(planStil).toContain("@media (pointer:coarse)");
    expect(planStil).toContain("min-height:var(--v4-ziel)");
    expect(lies("src/crystal15/crystal-formen.css")).toMatch(/width:\s*48px;\s*height:\s*48px;/);
  });
});

describe("QA-2: Komposit-Kontrast (Crystal Light & Midnight Amber)", () => {
  it("Helper misst Porter-Duff-Kontrast >= 4,5:1 für Primär- und Sekundärtext über Glas", () => {
    const light = V4_FARBEN.hell;
    const dark = V4_FARBEN.dunkel;
    expect(glasKontrast(light.text, "rgba(255,251,245,0.78)", light.bg)).toBeGreaterThanOrEqual(4.5);
    expect(glasKontrast(light.dim, "rgba(255,251,245,0.78)", light.bg)).toBeGreaterThanOrEqual(4.5);
    expect(glasKontrast(dark.text, "rgba(16,27,44,0.78)", dark.bg)).toBeGreaterThanOrEqual(4.5);
    expect(glasKontrast(dark.dim, "rgba(16,27,44,0.78)", dark.bg)).toBeGreaterThanOrEqual(4.5);
    expect(V4_CRYSTAL.hell.grund).toBeTruthy();
    expect(V4_CRYSTAL.dunkel.grund).toBeTruthy();
  });

  it("vollständige Matrix (2 Themes × 3 Intensitäten × 5 Modi) hat 0 AA-Verfehlungen", () => {
    const erg = pruefeKompositKontrast();
    expect(erg.gruppen).toHaveLength(30);
    expect(erg.eindeutigeSchwachpunkte).toBe(0);
    expect(erg.verfehlt).toBe(0);
  });
});

describe("QA-2: Nicht-Farb-Merkmale, Fokus-Doppelring & Zustands-/Medien-Rückfälle", () => {
  it("Monatsplan und PlanGlas kodieren Status nicht allein über Farbe", () => {
    const mp = lies("src/ansichten/monatsplan.jsx");
    const pg = lies("src/crystal15/PlanGlas.jsx");
    expect(mp).toContain("da.kurz");
    expect(mp).toContain("fehlt > 0 ? `${fehlt} ab` : null");
    expect(mp).toContain("${fehlt} abwesend");
    expect(mp).toContain("fontWeight: b.status === \"ok\" ? 500 : 700");
    expect(mp).toContain("sollAnzeige(b)");
    expect(pg).toContain("1.5px dashed");
    expect(pg).toContain('role: "img", "aria-label": a.label');
    expect(pg).toContain('role: "img", "aria-label": `${da.name} ${zeitText(da)}`');
  });

  it("Fokus-Doppelring besteht zu 100 % (>= 3,0:1) über allen Glasflächen", () => {
    const fokus = pruefeFokusKontrast();
    expect(fokus.gesamt).toBeGreaterThan(2000);
    expect(fokus.doppelVerfehlt).toBe(0);
    const crystal = lies("src/crystal15/crystal.css");
    expect(crystal).toContain(".c15-knopf:focus-visible");
    expect(crystal).toContain("outline: var(--v4-fokus-breite) solid var(--v4-focus)");
    expect(crystal).toContain("box-shadow: 0 0 0 var(--v4-fokus-abstand) var(--v4-focus-innen)");
  });

  it("Bildschirmtastatur-/Split-Screen-Verträge (viewport-fit, scroll-padding, container-query, iOS-16px)", () => {
    const html = lies("index.html");
    const rahmen = lies("src/app/rahmen-stil.js");
    const app = lies("src/App.jsx");
    const planStil = planGlasStil();
    expect(html).toContain("width=device-width, initial-scale=1, viewport-fit=cover");
    expect(rahmen).toContain("scroll-padding-bottom:calc(76px + env(safe-area-inset-bottom))");
    expect(app).toContain(".inp,.sel,textarea{font-size:16px !important;}");
    expect(planStil).toContain("container-type:inline-size");
    expect(planStil).toContain("@container c15plan (min-width: 970px)");
    expect(planStil).toContain("@container c15kompakt (min-width: 420px)");
  });

  it("reduzierte Transparenz, erhöhter Kontrast, forced-colors und reduzierte Bewegung sind vollständig verdrahtet", () => {
    const crystal = lies("src/crystal15/crystal.css");
    const app = lies("src/App.jsx");
    const rahmen = lies("src/app/rahmen-stil.js");
    const audit = pruefeKomponentenA11yAudit();
    expect(crystal).toContain("@media (prefers-reduced-transparency: reduce)");
    expect(crystal).toContain("@media (prefers-contrast: more)");
    expect(crystal).toContain("@media (forced-colors: active)");
    expect(crystal).toContain(".sw-root.feldmodus");
    expect(app).toContain("@media (prefers-reduced-motion: reduce)");
    expect(app).toContain("transition-property:none !important");
    expect(rahmen).toContain("@media (prefers-reduced-motion: reduce){ .seitenleiste, .inhalt{transition:none !important;} }");
    expect(rahmen).toContain("@media (prefers-reduced-transparency: reduce), (prefers-contrast: more)");
    expect(audit.glasSchicht.reducedMotionImRenderer).toBe(true);
    expect(audit.glasSchicht.canvasAriaHidden).toBe(true);
    expect(audit.planGlas.touchZielMindest44).toBe(true);
  });
});
