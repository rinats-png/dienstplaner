/* ==========================================================================
   CR-05-VIS-FIX — Fokussierte Regressionstests für die 6 pixel-belegten
   Crystal-1.5-Layout-/Textbefunde (0 Farbliterale, 0 Geschäftslogikänderung).
   Verdrahtet in package.json → pruefung:crystal-designsystem.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { demobestand } from "../src/lib/fachlogik.js";
import { BetreiberDetail } from "../src/ansichten/betreiberdetail.jsx";
import { BetreiberMandanten } from "../src/ansichten/betreibermandanten.jsx";
import { ZeitFormular } from "../src/ansichten/korrekturen.jsx";
import { BereitschaftStufenPflege } from "../src/module/bereitschaft-pflege.js";
import { uebersichtStil } from "../src/komponenten/uebersichten-stil.js";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");
const ohneKommentar = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const FARB_RE = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/;

describe("CR-05-VIS-FIX: Befund 1 — Modellvergleich-Clipping (0 Farbliterale)", () => {
  const css = lies("src/crystal15/automatisierung-ui.css");

  it("p0-raster bricht auf >= 390 px Kachelbreite um; Rechtskonformität & 5 Stufen sind umbruch-/kantenfest", () => {
    expect(css).toMatch(/\.p0-raster\s*\{[^}]*minmax\(min\(100%,\s*390px\),\s*1fr\)/);
    expect(css).toMatch(/\.p0-wert\s*\{[^}]*box-sizing:\s*border-box/);
    expect(css).toMatch(/\.p0-wert small\s*\{[^}]*overflow-wrap:\s*break-word/);
    expect(css).toMatch(/\.p0-stufe\s*\{[^}]*padding:\s*7px 6px/);
    expect(css).toMatch(/\.p0-stufe b\s*\{[^}]*overflow-wrap:\s*anywhere/);
    expect(FARB_RE.test(ohneKommentar(css))).toBe(false);
  });
});

describe("CR-05-VIS-FIX: Befund 2 — Lagebild-Überlagerung, Plural & Datum-Abstand", () => {
  it("Schichtkarten-Kopf bricht sauber um, Plural „1 Befund“ / „n Befunde“, .c15f-einlass.c15f-achtung-zeile schlägt .achtungszeile", () => {
    const lage = lies("src/ansichten/lagebild.jsx");
    expect(lage).toContain('className="kopf" style={{ flexWrap: "wrap", alignItems: "flex-start", gap: "8px 10px" }}');
    expect(lage).toContain('flex: "1 1 130px"');
    expect(lage).toContain('overflowWrap: "break-word"');
    expect(lage).toContain('{kommend.length} {kommend.length === 1 ? "Befund" : "Befunde"}');
    expect(lage).toContain('style={{ ...NUM, flexShrink: 0 }}');

    const formen = lies("src/crystal15/crystal-formen.css");
    expect(formen).toMatch(/\.c15f-einlass\.c15f-achtung-zeile\s*\{[^}]*padding:\s*8px 14px/);
    expect(formen).toMatch(/\.c15f-einlass\.c15f-achtung-zeile \.d\s*\{[^}]*flex-shrink:\s*0/);
    expect(FARB_RE.test(ohneKommentar(formen))).toBe(false);
  });
});

describe("CR-05-VIS-FIX: Befund 3 — Betreiberdetail & Preisgestaltung", () => {
  it("2×2-Raster, zweizeilige Paketzeilen mit rechtsbündigem Betrag und einspaltige Inklusivpaket-Auswahl", () => {
    const db = demobestand();
    const m = db.mandanten[0];
    const html = renderToStaticMarkup(h(BetreiberDetail, { db, akt: {}, mandantId: m.id, zurueck: () => {} }));
    expect(html).toContain("minmax(min(100%,420px),1fr)");
    expect(html).toContain("grid-template-columns:24px minmax(0, 1fr)");
    expect(html).toContain("white-space:nowrap");
    expect(html).toContain("Aktuelle Abrechnung");

    const pg = lies("src/ansichten/preisgestaltung.jsx");
    expect(pg).toContain('gridTemplateColumns: "minmax(0, 1fr)", gap: 12');
    expect(FARB_RE.test(ohneKommentar(lies("src/ansichten/betreiberdetail.jsx")))).toBe(false);
  });
});

describe("CR-05-VIS-FIX: Befund 4 — Betreiber-Mandanten & kompakte 15-Punkt-Unterleiste", () => {
  it("4 Top-KPIs mit min={150} (2×2 auf 390 px), 7 Kacheln als 5+2 ohne Waise, kompakte Unterleiste ohne Farbliterale", () => {
    const db = demobestand();
    const html = renderToStaticMarkup(h(BetreiberMandanten, { db, akt: {}, oeffne: () => {} }));
    expect(html).toContain('class="c15-bm-seite"');
    expect(html).toContain("minmax(150px,1fr)");
    expect(html).toContain("minmax(min(100%, 220px),1fr)");
    expect(html).toContain("Jahreswert");
    expect(html).toContain("Monatspreis");

    const css = lies("src/crystal15/betreiber-mobil.css");
    expect(css).toContain('.unterleiste nav[aria-label="Ansichten in Betreiberkonsole"]');
    expect(css).toContain("padding-bottom: calc(92px + env(safe-area-inset-bottom))");
    expect(FARB_RE.test(ohneKommentar(css))).toBe(false);
  });
});

describe("CR-05-VIS-FIX: Befund 5 — Einstellungen 2-Spalten-Ausgleich", () => {
  it("uv-spalten3-rest spannt unter 1440 px über beide Spalten und blendet sich leer aus", () => {
    expect(lies("src/ansichten/einstellungen.jsx")).toContain('<div className="uv-spalten3-rest">');
    const css = uebersichtStil();
    expect(css).toContain(".uv-spalten3 > .uv-spalten3-rest:empty{display:none;}");
    expect(css).toContain(".uv-spalten3 > .uv-spalten3-rest{grid-column:1 / -1; display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 420px), 1fr));");
    expect(FARB_RE.test(ohneKommentar(css))).toBe(false);
  });
});

describe("CR-05-VIS-FIX: Befund 6 — Pluralformen, doppeltes Präfix & Platzhalter", () => {
  it("Einrichtungszugriff nutzt korrekte Singular-/Pluralform für Vorgänge", () => {
    expect(lies("src/ansichten/einrichtungszugriff.jsx")).toContain('{liste.length} {liste.length === 1 ? "Vorgang" : "Vorgänge"}');
  });

  it("Bereitschaftsstufen verdoppeln „Stufe“ nicht (Stufe I statt Stufe Stufe I)", () => {
    const html = renderToStaticMarkup(h(BereitschaftStufenPflege, {
      m: {
        bereitschaftStufen: [{ id: "st1", name: "Stufe I (60 %)", art: "bereitschaft" }],
        bereitschaft: {},
      },
      heute: "2026-12-20",
      schreibe: () => {},
    }));
    expect(html).not.toContain("Stufe Stufe");
    expect(html).toContain('aria-label="Stufe I (60 %)"');
    expect(html).toContain("Stufe I (60 %) entfernen");
  });

  it("ZeitFormular nutzt den kurzen Mobil-Platzhalter „Mindestens 10 Zeichen“", () => {
    const html = renderToStaticMarkup(h(ZeitFormular, {
      datum: "2026-12-20",
      start: "06:00",
      ende: "14:00",
      knopf: "Antrag stellen",
      onSenden: () => {},
    }));
    expect(html).toContain('placeholder="Mindestens 10 Zeichen"');
  });
});
