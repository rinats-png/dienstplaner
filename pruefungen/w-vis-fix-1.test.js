/* ==========================================================================
   W-VIS-FIX-1 — Regressionstests für Crystal-1.5 visuelle HOCH- & B1-MITTEL-Fixes
   (B1-F01, B1-F02, B1-F03, B3-F01, B1-F04..B1-F07).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { V4_FARBEN } from "../src/v4/tokens.js";
import { kontrastVon } from "../src/gestalt/lesbar.js";
import { v4Variablen, v4AppVariablen } from "../src/v4/stil.js";
import { Offlineleiste } from "../src/ansichten/speicherlage.jsx";
import { ResturlaubBand, BestandGroesseHinweis } from "../src/ansichten/resturlaub-hinweise.jsx";
import { SicherungenVerwalten } from "../src/ansichten/sicherungenverwalten.jsx";
import { CodeAktionen, EinladungAnnehmen } from "../src/ansichten/einladungen.jsx";
import { VerifizierenSeite, ZuruecksetzenSeite } from "../src/konto.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");
const h = React.createElement;

describe("W-VIS-FIX-1: B1-F01 ZBtn/ZCard Dark- & Light-Kontrast", () => {
  it("betreiber-2fa.jsx nutzt --v4-flaeche-still/--v4-steuer/--v4-line-soft statt --c15-knopf/--c15-kante/--c15-glasfuellung", () => {
    const q = lies("src/betreiber-2fa.jsx");
    expect(q).not.toContain("var(--c15-knopf");
    expect(q).not.toContain("var(--c15-kante");
    expect(q).not.toContain("var(--c15-glasfuellung");
    expect(q).toContain("var(--v4-line-soft,");
    expect(q).toContain("var(--v4-flaeche-still,");
    expect(q).toContain("var(--v4-steuer,");
    expect(q).toContain("var(--v4-text,");
  });

  it("ZBtn-Sekundär- und Disabled-Submit-Tokenpaare erfüllen AA-Kontrast in Light und Dark", () => {
    for (const thema of ["hell", "dunkel"]) {
      const f = V4_FARBEN[thema];
      expect(kontrastVon(f.text, f.flaecheStill), `${thema} text/flaecheStill`).toBeGreaterThanOrEqual(4.5);
      expect(kontrastVon(f.dim, f.flaecheStill), `${thema} dim/flaecheStill`).toBeGreaterThanOrEqual(4.5);
      expect(kontrastVon(f.steuer, f.flaecheStill), `${thema} steuer/flaecheStill`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("W-VIS-FIX-1: B1-F02 & B1-F03 Druckausgabe (Light & Dark)", () => {
  it("TourLeiste, Offlineleiste, ResturlaubBand und BestandGroesseHinweis tragen noprint", () => {
    const tour = lies("src/ansichten/tourleiste.jsx");
    expect(tour).toContain('className="tourleiste noprint"');
    expect(tour.split('className="tourleiste noprint"').length - 1).toBe(2);

    expect(renderToStaticMarkup(h(Offlineleiste, { lage: { geholt: null } }))).toContain('class="noprint"');
    expect(renderToStaticMarkup(h(ResturlaubBand, { anzahl: 3, onVerschicken: () => {} }))).toMatch(/class="[^"]*\bnoprint\b/);
    expect(renderToStaticMarkup(h(BestandGroesseHinweis, { groesse: { warnung: true, prozent: 90 } }))).toMatch(/class="[^"]*\bnoprint\b/);
  });

  it("v4/stil.js setzt im @media print helle Tokens und color-scheme:light für beide Themen", () => {
    for (const [name, css] of [["v4Variablen", v4Variablen()], ["v4AppVariablen", v4AppVariablen()]]) {
      expect(css, name).toContain("@media print{");
      expect(css, name).toContain("color-scheme:light !important;");
      expect(css, name).toContain(`--v4-bg:${V4_FARBEN.hell.bg};`);
    }
    expect(v4Variablen()).toContain(':root,:root[data-v4-thema="dunkel"]{');
    expect(v4AppVariablen()).toContain(':root[data-v4-app],:root[data-v4-app][data-thema="dunkel"]{');
  });

  it("crystal.css @media print blendet .tourleiste aus und erzwingt Canvas/CanvasText ohne Farbliterale", () => {
    const css = lies("src/crystal15/crystal.css");
    const printAb = css.indexOf("@media print {");
    expect(printAb).toBeGreaterThan(0);
    const block = css.slice(printAb, css.indexOf(".c15-stack-18"));
    expect(block).toContain(".tourleiste { display: none !important; }");
    expect(block).toContain("color-scheme: light !important;");
    expect(block).toContain("background: Canvas !important;");
    expect(block).toContain("color: CanvasText !important;");
    expect(block).toContain(':root[data-thema="dunkel"] .sw-root');
    expect(block.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|color-mix)\(/);
  });
});

describe("W-VIS-FIX-1: B3-F01 SicherungenVerwalten rendert Sheet außerhalb <Card>", () => {
  it("nutzt createPortal(sheet, document.body) und platziert den Dialog auch im SSR außerhalb von <Card>", () => {
    const q = lies("src/ansichten/sicherungenverwalten.jsx");
    expect(q).toContain('import { createPortal } from "react-dom";');
    expect(q).toContain('createPortal(sheet, document.body)');

    const liste = [{ marke: "2026-12-20T18-00-00Z", zeit: "2026-12-20T18:00:00Z", groesse: 12000 }];
    const html = renderToStaticMarkup(h(SicherungenVerwalten, { rolle: "leitung", vorgabe: { liste, auswahl: liste[0] } }));
    const karteEnde = html.indexOf("</div></div>");
    const dialogStart = html.indexOf('role="dialog"');
    expect(dialogStart).toBeGreaterThan(karteEnde);
    expect(html).toContain("Sicherung zurückspielen?");
    expect(html).toContain("Abbrechen");
    expect(html).toContain("Ja, zurückspielen");
  });
});

describe("W-VIS-FIX-1: B1-F04..B1-F07 Einstieg, Disabled-Kontrast, Überschrift & CodeAktionen", () => {
  it("B1-F04: VerifizierenSeite und ZuruecksetzenSeite sind eigenständig per margin: 0 auto zentriert", () => {
    const v = renderToStaticMarkup(h(VerifizierenSeite, { onFertig: () => {} }));
    const z = renderToStaticMarkup(h(ZuruecksetzenSeite, { onFertig: () => {} }));
    expect(v).toContain("margin:0 auto");
    expect(v).toContain("box-sizing:border-box");
    expect(z).toContain("margin:0 auto");
    expect(z).toContain("box-sizing:border-box");
  });

  it("B1-F05: deaktivierte Submit-Pillen in konto.jsx und einladungen.jsx nutzen --v4-flaeche-still / --v4-dim / --v4-line", () => {
    const konto = lies("src/konto.jsx");
    expect(konto).toContain("var(--v4-flaeche-still,");
    expect(konto).toContain("var(--v4-dim,");
    expect(konto).not.toContain("background: aktiv ? F.accent : F.lineStark");

    const einlHtml = renderToStaticMarkup(h(EinladungAnnehmen, { api: {} }));
    expect(einlHtml).toContain("disabled=");
    expect(einlHtml).toContain("var(--v4-flaeche-still,");
    expect(einlHtml).toContain("var(--v4-dim,");
    expect(einlHtml).toContain("var(--v4-line,");
    expect(einlHtml).toContain("cursor:not-allowed");
  });

  it("B1-F06: KontoEinstieg erhält dynamischen anmeldeTitel aus KontoAnmelden", () => {
    const konto = lies("src/konto.jsx");
    expect(konto).toContain('onTitel = null');
    expect(konto).toContain('"Passwort vergessen"');
    expect(konto).toContain('"Zweiten Faktor einrichten"');
    expect(konto).toContain('"Arbeitsbereich wählen"');
    expect(konto).toContain('modus === "anmelden" ? anmeldeTitel');
    expect(konto).toContain('<KontoAnmelden F={F} api={api} onTitel={setAnmeldeTitel} />');
  });

  it("B1-F07: CodeAktionen nutzt Crystal-1.5 v4-knopf-Klassen statt im Einstieg undefinierter .btn-Klassen", () => {
    const html = renderToStaticMarkup(h(CodeAktionen, { code: "SYNT-HETA-CODE", onAnmelden: () => {} }));
    expect(html).toContain('class="v4-knopf v4-knopf-sekundaer"');
    expect(html).toContain('class="v4-knopf v4-knopf-primaer"');
    expect(html).toContain("Code kopieren");
    expect(html).toContain("Zur Anmeldung");
  });
});
