/* ==========================================================================
   W63-TARIFWECHSEL-KARTE — Crystal 1.5 Light & Midnight Amber
   Render- und Verhaltenstests für src/komponenten/tarifwechsel-karte.jsx:
   - Basis 2026-12-19: 99 / 100 / 101 MA, 1 kostenloser Betriebsleiter, Auslastungsbalken
   - Enterprise 2026-12-19: 499 / 500 / 501 MA & 4 / 5 Standorte -> Großkundengrenze
   - Interaktive Simulation: +1 MA, +2 MA, +1 Standort, Zurücksetzen
   - 2 frei wählbare Inklusivpakete inkl. Klinik + Pflege ohne Doppelberechnung
     und Paket ohne Abrechnungsgrund
   - Jahresvorauszahlung: 0 % Default-Hinweis (kein erfundener Rabatt) & konfigurierbar (15 %)
   - Rückgang unter Grenze: ehrlicher Hinweis ohne automatische Rückstufung
   - Historische Preisversion 2026-12-11: Bestandsschutz-Hinweis
   - Crystal 1.5 Token-Disziplin: 0 Farb-Literale, Light + Midnight Amber
   ========================================================================== */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const haken = vi.hoisted(() => ({ aktiv: false, werte: [], stelle: 0 }));
vi.mock("react", async (echt) => {
  const o = /** @type {any} */ (await echt());
  const useState = (start) => {
    if (!haken.aktiv) return o.useState(start);
    const i = haken.stelle++;
    if (!(i in haken.werte)) haken.werte[i] = typeof start === "function" ? start() : start;
    return [haken.werte[i], (x) => { haken.werte[i] = typeof x === "function" ? x(haken.werte[i]) : x; }];
  };
  const useCallback = (fn, deps) => (haken.aktiv ? fn : o.useCallback(fn, deps));
  const useEffect = (fn, deps) => (haken.aktiv ? undefined : o.useEffect(fn, deps));
  return { ...o, useState, useCallback, useEffect, default: { ...o, useState, useCallback, useEffect } };
});

import { TarifwechselKarte } from "../src/komponenten/tarifwechsel-karte.jsx";
import { PREISVERSION_1211, PREISVERSION_1219 } from "../server/lib/preise.mjs";
import { Btn } from "../src/ui/bausteine.jsx";

function findeAlle(knoten, bed, out = []) {
  if (!knoten || typeof knoten !== "object") return out;
  if (Array.isArray(knoten)) {
    for (const k of knoten) findeAlle(k, bed, out);
    return out;
  }
  if (bed(knoten)) out.push(knoten);
  if (knoten.props && knoten.props.children !== undefined) findeAlle(knoten.props.children, bed, out);
  return out;
}

const renderMitState = (props) => {
  haken.aktiv = true;
  haken.stelle = 0;
  try {
    return TarifwechselKarte(props);
  } finally {
    haken.aktiv = false;
  }
};

const render = (props) => {
  haken.aktiv = false;
  return renderToStaticMarkup(h(TarifwechselKarte, props));
};

const STICHTAG = "2026-12-19";

beforeEach(() => {
  haken.aktiv = false;
  haken.werte = [];
  haken.stelle = 0;
});

describe("W63 TarifwechselKarte: Basis 2026-12-19 (99 / 100 / 101 MA)", () => {
  it("99 und 100 MA bleiben im Tarifrahmen mit 1 kostenlosem Betriebsleiter und 79,00 €", () => {
    for (const ma of [99, 100]) {
      const html = render({
        mandant: { tarif: "basis", preisversion: PREISVERSION_1219 },
        kennzahlen: { aktiveMitarbeiter: ma, standorte: 1, planer: 2 },
        stichtag: STICHTAG,
      });
      expect(html).toContain("Tarif &amp; Kapazität · Basis");
      expect(html).toContain("Preisversion 2026-12-19");
      expect(html).toContain("79,00\u00a0€");
      expect(html).toContain(`${ma} / 100`);
      expect(html).toContain("Im Tarifrahmen");
      expect(html).toContain("kostenloser Betriebsleiter zusätzlich enthalten");
      expect(html).toContain('role="progressbar"');
      expect(html).toContain('aria-label="Aktive Mitarbeitende"');
      expect(html).toContain('aria-label="Standorte"');
      expect(html).toContain('aria-label="Planer-Zugänge"');
      expect(html).toContain("01.01.2027");
    }
  });

  it("101 MA zeigt Hochstufung zum 1. des Folgemonats (+120,00 € netto/Monat)", () => {
    const html = render({
      mandant: { tarif: "basis", preisversion: PREISVERSION_1219 },
      kennzahlen: { aktiveMitarbeiter: 101, standorte: 1, planer: 2 },
      stichtag: STICHTAG,
    });
    expect(html).toContain("Hochstufung zum Folgemonat");
    expect(html).toContain("Business");
    expect(html).toContain("Mitarbeitergrenze");
    expect(html).toContain("01.01.2027");
    expect(html).toContain("+120,00\u00a0€ netto/Monat");
  });

  it("interaktive Simulation (+1 MA, +2 MA, +1 Standort, Zurücksetzen) schaltet 99→100→101→Standortgrenze", () => {
    const props = {
      mandant: { tarif: "basis", preisversion: PREISVERSION_1219 },
      kennzahlen: { aktiveMitarbeiter: 99, standorte: 1, planer: 2 },
      stichtag: STICHTAG,
    };
    const knopf = (tree, text) =>
      findeAlle(tree, (k) => k.type === Btn && k.props && k.props.children === text)[0];

    let tree = renderMitState(props);
    expect(renderToStaticMarkup(tree)).toContain("Im Tarifrahmen");

    /* +1 MA: 99 -> 100 (noch Basis!) */
    knopf(tree, "+1 MA").props.onClick();
    tree = renderMitState(props);
    let html = renderToStaticMarkup(tree);
    expect(html).toContain("100 / 100");
    expect(html).toContain("Im Tarifrahmen");

    /* +1 MA: 100 -> 101 (Hochstufung auf Business!) */
    knopf(tree, "+1 MA").props.onClick();
    tree = renderMitState(props);
    html = renderToStaticMarkup(tree);
    expect(html).toContain("101 / 100");
    expect(html).toContain("Hochstufung zum Folgemonat");
    expect(html).toContain("+120,00\u00a0€ netto/Monat");

    /* Zurücksetzen */
    knopf(tree, "Zurücksetzen").props.onClick();
    tree = renderMitState(props);
    html = renderToStaticMarkup(tree);
    expect(html).toContain("99 / 100");
    expect(html).toContain("Im Tarifrahmen");

    /* +2 MA: 99 -> 101 */
    knopf(tree, "+2 MA").props.onClick();
    tree = renderMitState(props);
    html = renderToStaticMarkup(tree);
    expect(html).toContain("101 / 100");
    expect(html).toContain("Hochstufung zum Folgemonat");

    /* Zurücksetzen & +1 Standort -> Standortgrenze */
    knopf(tree, "Zurücksetzen").props.onClick();
    tree = renderMitState(props);
    knopf(tree, "+1 Standort").props.onClick();
    tree = renderMitState(props);
    html = renderToStaticMarkup(tree);
    expect(html).toContain("2 / 1");
    expect(html).toContain("Standortgrenze");
    expect(html).toContain("Hochstufung zum Folgemonat");
  });
});

describe("W63 TarifwechselKarte: Enterprise 2026-12-19 (499 / 500 / 501 MA & 4 / 5 Standorte)", () => {
  it("499 und 500 MA bei 4 Standorten bleiben Enterprise mit 379,00 €", () => {
    for (const ma of [499, 500]) {
      const html = render({
        mandant: { tarif: "enterprise", preisversion: PREISVERSION_1219 },
        kennzahlen: { aktiveMitarbeiter: ma, standorte: 4, planer: 6 },
        stichtag: STICHTAG,
      });
      expect(html).toContain("Enterprise");
      expect(html).toContain("379,00\u00a0€");
      expect(html).toContain(`${ma} / 500`);
      expect(html).toContain("4 / 4");
      expect(html).toContain("Im Tarifrahmen");
      expect(html).toContain("2 frei wählbare Inklusivpakete");
    }
  });

  it("501 MA oder 5 Standorte zeigen Großkundengrenze mit individuelles Angebot & Folgemonat", () => {
    for (const kz of [
      { aktiveMitarbeiter: 501, standorte: 4, planer: 6 },
      { aktiveMitarbeiter: 500, standorte: 5, planer: 6 },
    ]) {
      const html = render({
        mandant: { tarif: "enterprise", preisversion: PREISVERSION_1219 },
        kennzahlen: kz,
        stichtag: STICHTAG,
      });
      expect(html).toContain("Großkundengrenze");
      expect(html).toContain("individuelles Angebot erforderlich");
      expect(html).toContain("01.01.2027");
    }
  });

  it("2 Inklusivpakete: Klinik + Pflege + Sicherheit + Industrie -> Klinik & Sicherheit frei, Pflege enthalten, Industrie 59,00 €", () => {
    const html = render({
      mandant: { tarif: "enterprise", preisversion: PREISVERSION_1219 },
      kennzahlen: { aktiveMitarbeiter: 200, standorte: 3, planer: 6 },
      pakete: ["klinik", "pflege", "sicherheit", "industrie"],
      stichtag: STICHTAG,
    });
    expect(html).toContain("2 frei wählbare Inklusivpakete");
    expect(html).toContain("Klinik enthält Pflege ohne Doppelberechnung");
    expect(html).toContain("in Klinik enthalten");
    expect(html).toContain("59,00\u00a0€");
  });

  it("Paket ohne Abrechnungsgrund verdrängt keinen Inklusivplatz", () => {
    const html = render({
      mandant: { tarif: "enterprise", preisversion: PREISVERSION_1219 },
      kennzahlen: { aktiveMitarbeiter: 200, standorte: 3, planer: 6 },
      pakete: ["klinik", "sicherheit", "industrie"],
      berechenbar: (id) => id !== "klinik",
      stichtag: STICHTAG,
    });
    expect(html).toContain("nicht berechnet");
    expect(html).toContain("Paketsumme: <strong");
    expect(html).toContain("0,00\u00a0€");
  });
});

describe("W63 Jahresvorauszahlung, Rückgang unter Grenze & historisch 2026-12-11", () => {
  it("2026-12-19 Jahresvorauszahlung zeigt 10 % Rabatt, Ersparnis und effektiven Monatsbetrag", () => {
    const html = render({
      mandant: { tarif: "basis", preisversion: PREISVERSION_1219 },
      kennzahlen: { aktiveMitarbeiter: 50, standorte: 1, planer: 1 },
      stichtag: STICHTAG,
    });
    expect(html).toContain("10 % Rabatt");
    expect(html).toContain("948,00\u00a0€");
    expect(html).toContain("94,80\u00a0€");
    expect(html).toContain("853,20\u00a0€");
    expect(html).toContain("71,10\u00a0€");
  });

  it("konfigurierter Rabatt (15 %) zeigt Ersparnis und effektiven Monatsbetrag", () => {
    const html = render({
      mandant: { tarif: "enterprise", preisversion: PREISVERSION_1219 },
      kennzahlen: { aktiveMitarbeiter: 300, standorte: 3, planer: 6 },
      jahresvorauszahlungProzent: 15,
      stichtag: STICHTAG,
    });
    expect(html).toContain("15 % Rabatt");
    expect(html).toContain("4.548,00\u00a0€");
    expect(html).toContain("682,20\u00a0€");
    expect(html).toContain("3.865,80\u00a0€");
    expect(html).toContain("322,15\u00a0€");
  });

  it("Rückgang unter Grenze: ehrlicher Hinweis ohne automatische Rückstufung", () => {
    const html = render({
      mandant: { tarif: "pro", preisversion: PREISVERSION_1219 },
      kennzahlen: { aktiveMitarbeiter: 80, standorte: 1, planer: 2 },
      stichtag: STICHTAG,
    });
    expect(html).toContain("Rückgang unter Grenze");
    expect(html).toContain("Keine automatische Rückstufung ohne Bestätigung");
    expect(html).toContain("Basis");
    expect(html).toContain("−120,00\u00a0€ netto/Monat");
  });

  it("historische Preisversion 2026-12-11 zeigt Bestandsschutz-Hinweis und 15 % Jahresrabatt", () => {
    const html = render({
      mandant: { tarif: "enterprise", preisversion: PREISVERSION_1211 },
      kennzahlen: { aktiveMitarbeiter: 120, standorte: 2, planer: 5 },
      stichtag: STICHTAG,
    });
    expect(html).toContain("Preisversion 2026-12-11");
    expect(html).toContain("Bestandsschutz");
    expect(html).toContain("299,00\u00a0€");
    expect(html).toContain("1 frei wählbares Inklusivpaket");
    expect(html).toContain("15 % Rabatt");
  });
});

describe("W63 Crystal 1.5 Token-Disziplin", () => {
  it("enthält keine Farb-Literale (#hex, rgb, rgba, hsl) und keine direkten Systemuhr-Aufrufe", () => {
    const quelle = readFileSync(new URL("../src/komponenten/tarifwechsel-karte.jsx", import.meta.url), "utf8");
    expect(quelle).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(quelle).not.toMatch(/\brgba?\s*\(/i);
    expect(quelle).not.toMatch(/\bhsla?\s*\(/i);
    expect(quelle).not.toMatch(/\bnew\s+Date\s*\(/);
    expect(quelle).not.toMatch(/\bDate\.now\s*\(/);
  });
});
