/* W4 Designabnahme 24–46 (lokal gegen den Live-Codestand, 2026-12-03): kleine Abweichungen zur Designreferenz,
   test-first behoben. Je Fall die Stelle der Referenz (design/referenz/ansichten/hell/NN_*.png). */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");

describe("W4 Abnahme 24–46", () => {
  it("27 Verteilung: Leitung und Planung sehen zuerst das Diagramm (Referenz 27), die Tabelle bleibt umschaltbar", () => {
    const q = lies("src/ansichten/verteilung.jsx");
    expect(q).toContain('useState("diagramm")');
    expect(q).toContain('{ id: "tabelle", label: "Tabelle" }');
    /* Die Schichtverantwortung bekommt weiterhin kein Abweichungsdiagramm (P1-A). */
    expect(q).toContain('haupt={!sv && darstellung === "diagramm" ?');
  });
  it("32 Belastung: „Was die Stufen bedeuten“ als dunkle Karte (Referenz 32)", () => {
    const q = lies("src/ansichten/belastung.jsx");
    const i = q.indexOf("Was die Stufen bedeuten");
    expect(i).toBeGreaterThan(0);
    expect(q.slice(Math.max(0, i - 400), i)).toContain('className="uv-k dunkel"');
  });
  it("35 Leistungsnachweis: „Abgeleitet, nicht geschrieben“ als dunkle Karte (Referenz 35), Aussage unverändert", () => {
    const q = lies("src/ansichten/auftraggeberbericht.jsx");
    const i = q.indexOf("Der Nachweis wird nicht geschrieben, sondern abgeleitet.");
    expect(i).toBeGreaterThan(0);
    expect(q.slice(Math.max(0, i - 600), i)).toContain('className="uv-k dunkel"');
    expect(q).toContain("keine einzige Übergabe");
  });
  /* Design-Abgleich 35 (W4, 2026-12-03): Kopieren/Herunterladen im Seitenkopf (Herunterladen als Kopfpille mit Symbol),
     Vorschau als Blatt mit Titelzeile; Inhalt bleibt alsText (dieselbe Datei wie beim Herunterladen). */
  /* Design-Abgleich 40 (W4, 2026-12-03, Koordinator: nur Ansichtsdatei und app-stil.js, kein W8-Bausatz):
     Sicherung unter der dunklen Karte über ein eigenes Raster um DatenKacheln; „Alles herunterladen“ im Akzent. */
  it("40 Datenmitnahme: Sicherung im Raster unter „Alles auf einmal“, W8-Bausatz unverändert eingebunden", () => {
    const q = lies("src/ansichten/datenmitnahme.jsx");
    expect(q).toMatch(/<div className="dm-raster">\s*<DatenKacheln tabellen=\{tabellen\} namen=\{namen\} akt=\{akt\} \/>\s*<div className="dm-sicherung"><SicherungAusserHaus/);
    expect(q).not.toContain("Leitraster");
    const stil = lies("src/v4/app-stil.js");
    expect(stil).toContain(":root[data-v4-app] .dm-raster > .uv-daten{display:contents;}");
    expect(stil).toContain(":root[data-v4-app] .dm-raster .uv-k.dunkel .uv-knopf.voll{background:var(--v4-accent); color:var(--v4-auf-akzent);}");
  });
  /* Design-Abgleich 37 (W4, 2026-12-03, mit W3 abgestimmt: nur die Tarifwerk-Karte, Betriebskarte und Einheiten
     unverändert): Kopf mit Symbolfeld und Unterzeile, Vorlagen als getönte Zeilen, aktive mit Akzentrand. */
  it("37 Betrieb: Tarifwerk-Karte wie Referenz, Anwenden-Weg unverändert", () => {
    const q = lies("src/ansichten/tarifwerk.jsx");
    expect(q).toContain('<span className="symbolfeld klein a3"><Icon n="tarif" size={17} /></span>');
    expect(q).toContain('className={`tarif-zeile${aktuell && aktuell.id === v.id ? " an" : ""}`}');
    expect(q).toContain("akt.tarifwerkAnwenden(t.id)");
    expect(q).not.toContain('className="karte"');
    const stil = lies("src/v4/app-stil.js");
    expect(stil).toContain(":root[data-v4-app] .tarif-zeile.an{border-color:var(--v4-accent);}");
  });
  /* W9-Befund zu 41 (2026-12-03): In V4 löschte die Kurzschreibweise `background:` der Feldregel das Pfeilbild aus
     App.jsx, also hatte jede Sel-Auswahl keinen Aufklapppfeil. Der Pfeil muss nach dieser Regel wieder gesetzt sein. */
  it("Sel: Aufklapppfeil auch in V4 (nach der Feldregel gesetzt, themenfähig)", () => {
    const stil = lies("src/v4/app-stil.js");
    const feld = stil.indexOf("html[data-v4-app] textarea.inp{background:var(--v4-flaeche);");
    const pfeil = stil.indexOf("html[data-v4-app] .sel{padding-right:34px;");
    expect(feld).toBeGreaterThan(0);
    expect(pfeil).toBeGreaterThan(feld);
    expect(stil.slice(pfeil, pfeil + 400)).toContain("linear-gradient(45deg, transparent 50%, var(--v4-dim) 50%)");
    expect(stil).toContain(":root[data-v4-app] .ds-zwei .sel{background-color:var(--v4-flaeche-still);}");
    expect(lies("src/ui/bausteine.jsx")).toContain("className={`sel ${p.className || \"\"}`}");
  });
  it("35 Leistungsnachweis: Aktionen im Kopf, Vorschau als Blatt aus demselben Text", () => {
    const q = lies("src/ansichten/auftraggeberbericht.jsx");
    const h1 = q.slice(q.indexOf("<H1"), q.indexOf("</H1>"));
    expect(h1).toContain("<Btn onClick={kopieren}>Kopieren</Btn>");
    expect(h1).toContain('<Btn kind="primary" onClick={herunterladen}><Icon n="export" size={16} />Herunterladen</Btn>');
    expect(q).toContain('const blatt = b ? alsText().split("\\n") : [];');
    expect(q).toContain('<div className="nachweis-blatt">');
    expect(q).toContain("navigator.clipboard.writeText(alsText())");
    expect(lies("src/v4/app-stil.js")).toContain(":root[data-v4-app] .nachweis-blatt{");
  });
});
