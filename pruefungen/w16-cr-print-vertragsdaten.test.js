/* ==========================================================================
   W16-CR-PRINT-VERTRAGSDATEN — Regressionstests für die 4 auf bd01b1a1e
   bestätigten CR425-Befunde:
     1. betr-vertragsdaten: beidseitige Scroll-Blende (.unterleiste)
     2. sys-druck-handbuch (a): .inhalt ol Abstand für zweistellige Ziffern
     3. sys-druck-handbuch (b): dunkle Knöpfe im @media print (Dark-Theme)
     4. zug-konto-2fa-einrichten: keine doppelte Überschrift in KontoEinstieg
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { handbuchDruck } from "../src/lib/handbuch.js";
import { FaktorEinrichten } from "../src/konto.jsx";
import { v4AlsAltePalette } from "../src/v4/tokens.js";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");
const ohneKommentar = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");
const FARB_RE = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|color-mix)\s*\(/i;
const NAV_SEL = 'html\\[data-v4-app\\] \\.unterleiste nav\\[aria-label="Ansichten in Betreiberkonsole"\\]';

describe("W16-CR-PRINT-VERTRAGSDATEN: Betreiber-.unterleiste Scroll-Blende", () => {
  it("blendet links und rechts symmetrisch per mask-image ohne Farbliterale/URLs und hält aktive Tabs klar", () => {
    const css = ohneKommentar(lies("src/crystal15/betreiber-mobil.css"));
    const blockMatch = css.match(new RegExp(`${NAV_SEL}\\s*\\{([^}]*)\\}`));
    expect(blockMatch).not.toBeNull();
    const block = blockMatch[1];

    expect(block).toMatch(/padding-left:\s*32px/);
    expect(block).toMatch(/padding-right:\s*48px/);
    expect(block).toMatch(/scroll-padding-inline:\s*32px 48px/);
    expect(block).toMatch(/-webkit-mask-image:\s*linear-gradient\(90deg,\s*transparent 0,\s*var\(--v4-text\) 24px,\s*var\(--v4-text\) calc\(100% - 36px\),\s*transparent 100%\)/);
    expect(block).toMatch(/(?<!-webkit-)mask-image:\s*linear-gradient\(90deg,\s*transparent 0,\s*var\(--v4-text\) 24px,\s*var\(--v4-text\) calc\(100% - 36px\),\s*transparent 100%\)/);

    expect(css).toMatch(/@supports \(animation-timeline:\s*scroll\(self inline\)\)/);
    expect(css).toMatch(/@keyframes c15-ul-scroll-fade/);
    expect(css).toMatch(/--c15-ul-fade-l:\s*24px/);
    expect(css).not.toMatch(/--c15-ul-fade-l:\s*(?:[3-9]\d|\d{3,})px/);
    expect(FARB_RE.test(css)).toBe(false);
    expect(css).not.toMatch(/url\s*\(/i);

    expect(css).toMatch(new RegExp(`@media \\(prefers-contrast:\\s*more\\),\\s*\\(prefers-reduced-transparency:\\s*reduce\\)\\s*\\{\\s*${NAV_SEL}\\s*\\{[^}]*mask-image:\\s*none`));
    expect(css).toMatch(new RegExp(`@media \\(forced-colors:\\s*active\\)\\s*\\{\\s*${NAV_SEL}\\s*\\{[^}]*mask-image:\\s*none`));
    expect(css).toMatch(new RegExp(`@media print\\s*\\{\\s*${NAV_SEL}\\s*\\{[^}]*mask-image:\\s*none`));
  });
});

describe("W16-CR-PRINT-VERTRAGSDATEN: Handbuch-Druck (Inhaltsverzeichnis & Dark-@media-print)", () => {
  it("lässt im Inhaltsverzeichnis mindestens 28px linken Einzug für zweistellige Kapitelnummern (10.–99.)", () => {
    const kapitel = Array.from({ length: 13 }, (_, i) => ({
      id: `k${i + 1}`,
      titel: `Kapitel ${i + 1}`,
      dauer: "5 Minuten",
      einleitung: "Einleitung",
      abschnitte: [{ titel: "Abschnitt", text: "Text" }],
    }));
    const html = handbuchDruck({ name: "Testbetrieb" }, kapitel);
    const olPad = html.match(/\.inhalt ol\{padding-left:(\d+)px\}/);
    expect(olPad).not.toBeNull();
    expect(Number(olPad[1])).toBeGreaterThanOrEqual(28);
    expect(html).toContain("<li>Kapitel 13 <span class=\"d\">5 Minuten</span></li>");
    expect(html).toContain(":root{color-scheme:light;");
  });

  it("setzt im Dark-Theme-@media-print alle Knöpfe (.btn, .btn-primary, .btn-ok, .btn.m-tinte) auf Canvas/CanvasText", () => {
    const css = ohneKommentar(lies("src/crystal15/crystal.css"));
    const printAb = css.indexOf("@media print {");
    expect(printAb).toBeGreaterThan(0);
    const block = css.slice(printAb, css.indexOf(".c15-stack-18"));

    expect(block).toMatch(/:root\[data-thema="dunkel"\] \.sw-root :is\(\.btn,\s*\.btn-primary,\s*\.btn-ok\),\s*:root\[data-thema="dunkel"\] \.sw-root \.btn\.m-tinte\s*\{[^}]*background:\s*Canvas !important;[^}]*background-image:\s*none !important;[^}]*color:\s*CanvasText !important;[^}]*border-color:\s*CanvasText !important;[^}]*box-shadow:\s*none !important;/);
    expect(block).toMatch(/:root\[data-thema="dunkel"\] \.sw-root \.btn\.btn-quiet\s*\{[^}]*border-color:\s*transparent !important;/);
    expect(FARB_RE.test(block)).toBe(false);
  });
});

describe("W16-CR-PRINT-VERTRAGSDATEN: Konto-2FA ohne doppelte Überschrift", () => {
  const F = v4AlsAltePalette("hell");
  const zaehleTitel = (html) => (html.match(/Zweiten Faktor einrichten/g) || []).length;

  it("FaktorEinrichten zeigt den Titel eigenständig genau einmal und unterdrückt ihn bei titelZeigen={false}", () => {
    const mitTitel = renderToStaticMarkup(h(FaktorEinrichten, { F, api: {}, email: "demo@example.invalid" }));
    expect(zaehleTitel(mitTitel)).toBe(1);

    const ohneTitel = renderToStaticMarkup(h(FaktorEinrichten, { F, api: {}, email: "demo@example.invalid", titelZeigen: false }));
    expect(zaehleTitel(ohneTitel)).toBe(0);
  });

  it("KontoAnmelden übergibt titelZeigen={!onTitel}, sodass KontoEinstieg die Überschrift nicht doppelt rendert", () => {
    const konto = lies("src/konto.jsx");
    expect(konto).toContain('titelZeigen={!onTitel}');
    expect(konto).toContain('<KontoAnmelden F={F} api={api} onTitel={setAnmeldeTitel} />');
    expect(konto).toContain('stand.art === "angemeldet" && faktor ? "Zweiten Faktor einrichten"');
  });
});
