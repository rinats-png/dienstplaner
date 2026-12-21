/* ==========================================================================
   W17B-CR-NIEDRIG-REST — Schlanke Regressionstests für die pin-freien
   Crystal-1.5-/A11y-/Format-Patches ohne Konflikt zu PR #781.
   Rein deterministisch: kein Browser, kein Netz.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PostenWechsel } from "../src/module/posten-wechsel.js";
import { Einteilungsfrage } from "../src/app/einteilungsfrage.jsx";
import { ruheWarnungen } from "../src/lib/ruhewarnung.js";
import { TarifwechselKarte } from "../src/komponenten/tarifwechsel-karte.jsx";
import { PlanerSteuerungAnsicht } from "../src/ansichten/planer-steuerung.jsx";
import { rahmenStil } from "../src/app/rahmen-stil.js";
import { PREISVERSION_1219 } from "../server/lib/preise.mjs";
import { planerZustand, planerMehrarbeitZustand } from "../src/lib/planer-oberflaeche.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");
const ohneKommentar = (s) => s.replace(/\/\*[\s\S]*?\*\//g, " ");
const FARB_RE = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix)\s*\(/i;

describe("W17B-CR-NIEDRIG-REST: JSX- & Format-Patches", () => {
  it("kalender-umstellung.jsx hüllt {hinweis} im Card-Kontext in gepolstertes div", () => {
    const q = lies("src/komponenten/kalender-umstellung.jsx");
    expect(q).toContain('<Card><CardHead>{titel}</CardHead><div style={{ padding: "2px var(--pad-x) 12px" }}>{hinweis}</div></Card>');
  });

  it("posten-wechsel.js nutzt var(--v4-line) statt currentColor und deutsches Datum fDatum(datum)", () => {
    const q = lies("src/module/posten-wechsel.js");
    expect(q).toContain('import { fDatum } from "../lib/datum.js";');
    expect(q).toContain('border: "1px solid var(--v4-line)"');
    expect(q).not.toContain('border: "1px solid currentColor"');
    const m = {
      personen: [{ id: "a", vorname: "Vera", nachname: "Muster" }],
      objekte: [{ id: "o1", name: "Objekt Nord", posten: [{ id: "pf", name: "Pforte" }, { id: "st", name: "Streife" }] }],
      dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 0 }],
      postenPlan: { "a|2026-12-09": [{ posten: "pf" }, { ab: "10:00", posten: "st" }] },
    };
    const html = renderToStaticMarkup(h(PostenWechsel, {
      m,
      datum: "2026-12-09",
      dienstId: "F",
      personenImDienst: m.personen,
      schreibe: null,
    }));
    expect(html).toContain('aria-label="Postenwechsel am 2026-12-09"');
    expect(html).toContain(">Postenwechsel am 09.12.2026</h3>");
    expect(html).toContain("border:1px solid var(--v4-line)");
  });

  it("einteilungsfrage.jsx vermeidet doppelten Punkt nach fKurz(frage.bis)", () => {
    const m = {
      personen: [{ id: "p1", vorname: "Anna", nachname: "Muster" }],
      dienstarten: [{ id: "F", name: "Früh" }],
    };
    const frage = {
      schluessel: "k1",
      pid: "p1",
      art: "urlaub",
      von: "2026-12-08",
      bis: "2026-12-10",
      zellen: [{ tag: "2026-12-09", dienstId: "F", hindernis: null }],
    };
    const html = renderToStaticMarkup(h(Einteilungsfrage, { frage, m, akt: {}, onSchliessen: () => {} }));
    expect(html).toContain("vom 08.12. bis 10.12. In diesem Zeitraum");
    expect(html).not.toContain("10.12..");
  });

  it("ruhewarnung.js wahrt den historischen tempo-1212-Vertrag (fKurz(d2) + Punkt)", () => {
    const G = { id: "GZ", name: "Geteilt", kurz: "GT", start: "06:00", ende: "10:00", pause: 0, zweiterAbschnitt: { start: "17:00", ende: "22:00" } };
    const F = { id: "FZ", name: "Früh", kurz: "FZ", start: "06:00", ende: "12:00", pause: 0 };
    const m = {
      personen: [{ id: "p1", vorname: "V", nachname: "N", wochenstunden: 40, qualifikationen: [], bereich: "e1" }],
      einheiten: [{ id: "e1", name: "E1" }],
      dienstarten: [G, F],
      abwesenheiten: [],
      qualifikationen: [],
      anfragen: [],
      einstellungen: { maxFolge: 6, ruhezeit: 11 },
      erfassung: {},
      zuschlaege: [],
      abweichungen: { "p1|2026-12-08": "GZ" },
    };
    const w = ruheWarnungen(m, [{ pid: "p1", d: "2026-12-09", wert: "FZ" }]);
    expect(w).toHaveLength(1);
    expect(w[0].text).toContain("Dienst am 09.12.");
  });

  it("tarifwechsel-karte.jsx formatiert Beträge über eur() inkl. Tausenderpunkt und geschütztem Leerzeichen", () => {
    const q = lies("src/komponenten/tarifwechsel-karte.jsx");
    expect(q).toContain('import { eur } from "../lib/format.js";');
    const html = renderToStaticMarkup(h(TarifwechselKarte, {
      mandant: { tarif: "enterprise", preisversion: PREISVERSION_1219 },
      kennzahlen: { aktiveMitarbeiter: 300, standorte: 3, planer: 6 },
      jahresvorauszahlungProzent: 15,
      stichtag: "2026-12-19",
    }));
    expect(html).toContain("4.548,00\u00a0€");
    expect(html).toContain("3.865,80\u00a0€");
    const diffHtml = renderToStaticMarkup(h(TarifwechselKarte, {
      mandant: { tarif: "basis", preisversion: PREISVERSION_1219 },
      kennzahlen: { aktiveMitarbeiter: 101, standorte: 1, planer: 2 },
      stichtag: "2026-12-19",
    }));
    expect(diffHtml).toContain("+120,00\u00a0€ netto/Monat");
  });

  it("planer-steuerung.jsx setzt CSS-Klassen ohne Inline-Stile oder Radien", () => {
    const q = lies("src/ansichten/planer-steuerung.jsx");
    expect(q).not.toMatch(/style=\{\{/);
    expect(q).not.toMatch(/borderRadius|#[0-9a-fA-F]{3,8}\b|\brgba?\(/i);
    const z = planerZustand({}, { freigegeben: true, reife: { bereit: true, luecken: [] } });
    const mehr = planerMehrarbeitZustand({ einstellungen: {} });
    const html = renderToStaticMarkup(h(PlanerSteuerungAnsicht, { z, mehr, steuern: true }));
    expect(html).toContain('class="c15-planer-liste"');
    expect(html).toContain('class="c15-planer-modus-zeile"');
    expect(html).toContain('class="c15-planer-werte"');
  });
});

describe("W17B-CR-NIEDRIG-REST: CSS-only Patches ohne Farbliterale", () => {
  it("betreiber-mobil.css, rabatte.css, zahlungsstatus.css und crystal-formen.css setzen alle Zielregeln sauber um", () => {
    const bm = ohneKommentar(lies("src/crystal15/betreiber-mobil.css"));
    expect(bm).toMatch(/\.c15-einr-anfrage-grid\s*\{[^}]*minmax\(min\(100%, 300px\), 1fr\)/);
    expect(FARB_RE.test(bm)).toBe(false);

    const tmb = ohneKommentar(lies("src/tablet/tablet-module-betreiber.css"));
    expect(tmb).toMatch(/html\[data-v4-app\] \.c15-einr-anfrage-grid\s*\{[^}]*minmax\(min\(100%, 300px\), 1fr\)/);
    expect(tmb).not.toMatch(/\.c15-einr-anfrage-grid\s*\{[^}]*220px/);
    expect(FARB_RE.test(tmb)).toBe(false);

    const rab = ohneKommentar(lies("src/crystal15/rabatte.css"));
    expect(rab).toMatch(/\.c15-rab-form-reihe\s*\{[^}]*minmax\(min\(100%, 260px\), 1fr\)/);
    expect(rab).toMatch(/\.c15-rab-form-reihe\s*\{[^}]*align-items:\s*start;/);
    expect(rab).toMatch(/\.c15-rab-form-reihe\s*\{[^}]*min-width:\s*0;/);
    expect(rab).toMatch(/\.c15-rab-form-reihe \.c15-rab-meta\s*\{[^}]*min-height:\s*38px;[^}]*display:\s*flex;[^}]*align-items:\s*center;/);
    expect(FARB_RE.test(rab)).toBe(false);

    const zahl = ohneKommentar(lies("src/crystal15/zahlungsstatus.css"));
    expect(zahl).toMatch(/\.c15-zahl-aktionen\s*\{[^}]*gap:\s*12px 16px;/);
    expect(FARB_RE.test(zahl)).toBe(false);

    const cf = ohneKommentar(lies("src/crystal15/crystal-formen.css"));
    expect(cf).toMatch(/\.c15f-leer-mulde \.st-mittel\s*\{[^}]*font-size:\s*clamp\(18px, 2vw, 24px\);[^}]*line-height:\s*1\.2;[^}]*max-width:\s*100%;[^}]*text-wrap:\s*balance;/);
    expect(cf).toMatch(/:root\[data-v4-app\] \.c15f-hinweis-details\s*\{[^}]*border-bottom:\s*0;/);
    expect(cf).toMatch(/:root\[data-v4-app\] \.c15f-hinweis-details\[open\] > summary\s*\{[^}]*border-bottom:\s*0;/);
    expect(FARB_RE.test(cf)).toBe(false);
  });

  it("rahmen-stil.js weicht Schubladen-Abdunkelung unter <= 1024 px weich (mit Barrierefreiheits-Rückfällen)", () => {
    const css = ohneKommentar(rahmenStil());
    expect(css).toContain(".seiten-abdunkelung{-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);}");
    expect(css).toContain(".feldmodus .seiten-abdunkelung{-webkit-backdrop-filter:none;backdrop-filter:none;}");
    expect(css).toMatch(/@media \(prefers-reduced-transparency: reduce\), \(prefers-contrast: more\)\{[\s\S]*?\.seiten-abdunkelung\{-webkit-backdrop-filter:none;backdrop-filter:none;\}/);
    expect(css).toMatch(/@media \(forced-colors: active\)\{[\s\S]*?\.seiten-abdunkelung\{-webkit-backdrop-filter:none;backdrop-filter:none;\}/);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  });

  it("arbeitsflaechen.css enthält Toast-Radius, LohnfreigabeRechtEditor-Abstände und Planer-Klassen (0 Farbliterale, 0 neue Radien)", () => {
    const css = ohneKommentar(lies("src/crystal15/arbeitsflaechen.css"));
    const w17b = css.slice(css.indexOf(":root[data-v4-app] [data-lohnfreigabe-recht-editor] > p.leise:first-of-type"));
    expect(css).toContain(":root[data-v4-app] .toast-hinweis {\n    border-radius: var(--v4-r-mittel) !important;\n  }");
    expect(w17b).toContain("padding: 12px var(--pad-x) 0;");
    expect(w17b).toContain("padding: 0 var(--pad-x);");
    expect(w17b).toContain(".c15-planer-liste");
    expect(w17b).toContain(".c15-planer-modus-zeile");
    expect(w17b).toContain(".c15-planer-werte");
    expect(w17b).not.toContain("border-radius");
    expect(FARB_RE.test(w17b)).toBe(false);
  });
});
