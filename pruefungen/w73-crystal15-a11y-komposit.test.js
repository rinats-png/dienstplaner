/* ==========================================================================
   W73 / WORKER 14 — CRYSTAL 1.5 COMPOSITED-CONTRAST (WCAG 2.2 AA, V3 § 13)

   Prüft:
     - Exaktes Porter-Duff Source-Over Alpha-Compositing & WCAG-2.2-Luminanz
     - Farbparser (Hex 3/4/6/8, rgb/rgba, color-mix, transparent, var(--v4-*))
     - Alle 3 Glasintensitäten (dezent, standard, intensiv), Light & Midnight Amber
     - Hellste & dunkelste Aurora-Lichtpunkte des Hintergrunds
     - Strukturelle Rückfälle in src/crystal15/crystal.css
     - Barrierefreiheitsmodi feldmodus & prefers-contrast: more: 0 Schwachpunkte!
     - Bekannte Transparenz-Schwachpunkte werden NICHT still weggerechnet, sondern
       als exakte Rückschritts-Obergrenze dokumentiert (Befundbericht:
       v3-a11y-komposit-befunde.md).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  parseFarbe,
  porterDuffUeber,
  relativeLuminanz,
  kontrastVerhaeltnis,
  hintergrundPunkteBestimmen,
  pruefeKompositKontrast,
  pruefeFokusKontrast,
  pruefeReflowTextabstand,
  pruefeKomponentenA11yAudit,
  pruefeWebsiteKontrast,
  pruefeRestCssReflow,
  berichtAlsMarkdown,
} from "../werkzeug/crystal15-kontrast-komposit.mjs";
import { V4_FARBEN, V4_CRYSTAL } from "../src/v4/tokens.js";

describe("W73 Composited Contrast — Mathematik & Farbparser", () => {
  it("parst Hex (3/4/6/8), rgb/rgba, color-mix und transparent korrekt", () => {
    expect(parseFarbe("#fff")).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseFarbe("#0000")).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(parseFarbe("#101b2c")).toEqual({ r: 16, g: 27, b: 44, a: 1 });
    expect(parseFarbe("rgba(255, 251, 245, 0.5)")).toEqual({ r: 255, g: 251, b: 245, a: 0.5 });
    expect(parseFarbe("transparent")).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    const cm = parseFarbe("color-mix(in srgb, #f5f1e9 58%, transparent)");
    expect(cm.r).toBe(0xf5);
    expect(cm.a).toBeCloseTo(0.58, 5);
    expect(parseFarbe("var(--v4-flaeche)", V4_FARBEN.hell)).toEqual(parseFarbe(V4_FARBEN.hell.flaeche));
  });

  it("rechnet Porter-Duff Source-Over & WCAG-2.2-Kontrast exakt", () => {
    const schwarz = { r: 0, g: 0, b: 0, a: 1 };
    const weiss = { r: 255, g: 255, b: 255, a: 1 };
    expect(relativeLuminanz(schwarz)).toBe(0);
    expect(relativeLuminanz(weiss)).toBeCloseTo(1, 5);
    expect(kontrastVerhaeltnis(schwarz, weiss)).toBeCloseTo(21, 5);

    /* 50 % Weiß über Schwarz -> exakt 127.5 (3.98:1); #808080 (128) -> 3.95:1 */
    const grau = porterDuffUeber({ r: 255, g: 255, b: 255, a: 0.5 }, schwarz);
    expect(grau.r).toBeCloseTo(127.5, 4);
    expect(grau.a).toBe(1);
    expect(kontrastVerhaeltnis(weiss, grau)).toBeCloseTo(3.977, 2);
    expect(kontrastVerhaeltnis(weiss, { r: 128, g: 128, b: 128, a: 1 })).toBeCloseTo(3.95, 2);
  });

  it("ermittelt hellste & dunkelste Aurora-Lichtpunkte für hell und dunkel", () => {
    for (const thema of ["hell", "dunkel"]) {
      const punkte = hintergrundPunkteBestimmen(thema, V4_FARBEN[thema], V4_CRYSTAL[thema].grund);
      expect(punkte.some((p) => p.label.startsWith("aurora-min("))).toBe(true);
      expect(punkte.some((p) => p.label.startsWith("aurora-max("))).toBe(true);
      expect(punkte.length).toBeGreaterThanOrEqual(4);
    }
  });
});

describe("W73 Composited Contrast — Crystal 1.5 Matrix & Berichtsausgabe", () => {
  const ergebnis = pruefeKompositKontrast();

  it("alle strukturellen Rückfälle in src/crystal15/crystal.css sind vorhanden", () => {
    expect(ergebnis.crystalCssPruefung).toEqual({
      hatFeldmodus: true,
      hatReducedTransparency: true,
      hatForcedColors: true,
      hatOhneBackdropFilter: true,
      hatBackdropNoneImRueckfall: true,
    });
  });

  it("deckt alle 2 Themes × 3 Glasintensitäten × 5 Modi vollständig ab", () => {
    expect(ergebnis.gruppen).toHaveLength(30);
    expect(ergebnis.gesamt).toBeGreaterThan(20_000);
  });

  it("feldmodus und prefers-contrast: more bestehen zu 100 % (0 Schwachpunkte)", () => {
    const kontrastGruppen = ergebnis.gruppen.filter(
      (g) => g.modus === "feldmodus" || g.modus === "prefers-contrast:more",
    );
    expect(kontrastGruppen).toHaveLength(12);
    for (const g of kontrastGruppen) {
      expect(g.verfehlt, `${g.thema}/${g.intensitaet}/${g.modus}`).toBe(0);
    }
  });

  it("dokumentiert verbleibende Transparenz-Schwachpunkte ohne Verschleierung (Rückschrittssperre)", () => {
    /* Bekannter Stand (Basis 9ac59089b): 107 eindeutige Paare (1186 Einzelkombinationen) unter AA,
       v. a. `steuer` über warmen Aurora-Spitzen & `knopf` über `akzentFlaeche`-Glow in Midnight Amber.
       Ziel für R1/R2/R3: diesen Wert schrittweise auf 0 senken (nie erhöhen!). */
    expect(ergebnis.eindeutigeSchwachpunkte).toBeLessThanOrEqual(107);
    expect(ergebnis.verfehlt).toBeLessThanOrEqual(1186);

    const md = berichtAlsMarkdown(ergebnis);
    expect(md).toContain("Crystal 1.5 — Composited-Contrast-Befundbericht");
    expect(md).toContain("Porter-Duff Source-Over");
    expect(md).toContain("akzentFlaeche");
    expect(md).toContain("steuer");
    expect(md).toContain("Fokus-Kontrast & 200%-Reflow-/Textabstand-Audit");
  });

  it("Fokusindikator-Doppelring besteht zu 100 % (>= 3,0:1 über allen Glasflächen)", () => {
    const fokus = pruefeFokusKontrast();
    expect(fokus.gesamt).toBeGreaterThan(2000);
    expect(fokus.doppelVerfehlt).toBe(0);
    expect(fokus.einfachEindeutig).toBeLessThanOrEqual(45);
  });

  it("WCAG 1.4.12 Reflow-Statik & Komponenten-A11y-Audit melden bekannte Befunde ehrlich", () => {
    const reflow = pruefeReflowTextabstand();
    expect(reflow.dateien).toBe(7);
    expect(reflow.gepruefteRegeln).toBeGreaterThan(500);
    /* R4 (fd2f4bf50) hat die feste 36px-Höhe in PlanGlas.jsx behoben — Regressionsprüfung auf Abwesenheit. */
    expect(reflow.befunde.some((b) => b.datei === "src/crystal15/PlanGlas.jsx" && b.wert === "36px")).toBe(false);

    const audit = pruefeKomponentenA11yAudit();
    expect(audit.glasSchicht.canvasAriaHidden).toBe(true);
    expect(audit.glasSchicht.reducedMotionImRenderer).toBe(true);
    expect(audit.glasSchicht.cleanupListenerVorhanden).toBe(true);
    expect(audit.glasSchicht.keineDauerSchleife).toBe(true);
    expect(audit.startkacheln.nichtNativeKlickziele).toBe(0);
    expect(audit.startkacheln.meterMitAria).toBe(true);
    expect(audit.startkacheln.tabelleMitAriaRollen).toBe(true);
    expect(audit.startkacheln.gaugeMitAriaLabel).toBe(true);
    expect(audit.planGlas.filterGruppeBenannt).toBe(true);
    expect(audit.planGlas.touchZielMindest44).toBe(true);
    expect(audit.hinweise.length).toBeLessThanOrEqual(2);
  });

  it("Website-Composited-Contrast & Rest-CSS-Reflow-Scan laufen vollständig und dokumentieren Schwachpunkte", () => {
    const web = pruefeWebsiteKontrast();
    expect(web.gesamt).toBeGreaterThan(1000);
    /* Bekannter Stand (Basis 42fb1f31c): 16 eindeutige Paare (46 Kombinationen) unter AA. */
    expect(web.eindeutigeSchwachpunkte).toBeLessThanOrEqual(16);
    expect(web.verfehlt).toBeLessThanOrEqual(46);

    const rest = pruefeRestCssReflow();
    expect(rest.dateien).toBeGreaterThanOrEqual(50);
    expect(rest.counts.overflowHiddenHeight).toBe(0);
    expect(rest.befunde.length).toBeLessThanOrEqual(5);
  });
});
