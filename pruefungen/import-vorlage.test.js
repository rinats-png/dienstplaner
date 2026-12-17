/* ==========================================================================
   PERSONALIMPORT AUS DATEI: VORLAGE ZUM HERUNTERLADEN (17.12.2026)

   Lücke in der Ersteinrichtung: Der Dateiimport verlangt bestimmte Überschriften, bot aber keine Vorlage; nur der Textweg hatte
   „Beispiel einfügen“. Die Vorlage (src/lib/import-vorlage.js, Knopf in src/komponenten/import-vorlage.jsx im Blatt
   „Personal aus Datei importieren“) trägt genau die Überschriften, die der Import sicher erkennt, und keine Beispielzeilen.
   Der Server ist unverändert; die Rechte des Imports (Leitung, Planung) gelten wie bisher
   (pruefungen/import-schalter.test.js, pruefungen/au3-rollen-matrix.test.js).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { parseKern } from "../server/lib/import/parser-kern.mjs";
import { analysieren, spaltenVorschlag, FELDER, PFLICHT_SPALTEN } from "../server/lib/import/personen.mjs";
import { importVorlage, VORLAGE_DATEINAME, VORLAGE_MIME, VORLAGE_REIHENFOLGE } from "../src/lib/import-vorlage.js";
import { ImportVorlage } from "../src/komponenten/import-vorlage.jsx";

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");

describe("Importvorlage: Datei", () => {
  it("UTF-8 mit Markierung, Semikolon, Windows-Zeilenende, genau eine Kopfzeile, keine Beispielperson", () => {
    const t = importVorlage();
    expect(t.charCodeAt(0)).toBe(0xFEFF);
    expect(t.endsWith("\r\n")).toBe(true);
    const zeilen = t.slice(1).split("\r\n").filter(Boolean);
    expect(zeilen).toHaveLength(1);
    expect(zeilen[0].split(";")).toHaveLength(FELDER.length);
    expect(VORLAGE_DATEINAME).toBe("personal-import-vorlage.csv");
    expect(VORLAGE_MIME).toMatch(/^text\/csv/);
  });

  it("alle Felder des Imports stehen genau einmal darin, in der Reihenfolge der Maske", () => {
    expect([...VORLAGE_REIHENFOLGE].sort()).toEqual([...FELDER].sort());
    expect(new Set(VORLAGE_REIHENFOLGE).size).toBe(FELDER.length);
    expect(VORLAGE_REIHENFOLGE.slice(0, 3)).toEqual(["nachname", "vorname", "einheit"]);
    for (const f of PFLICHT_SPALTEN) expect(VORLAGE_REIHENFOLGE.slice(0, 3)).toContain(f);
  });

  it("der Parser des Servers liest sie, und jede Überschrift wird als „sicher“ erkannt (kein Raten)", () => {
    const r = parseKern({ buffer: Buffer.from(importVorlage(), "utf8"), name: VORLAGE_DATEINAME });
    expect(r.ok).toBe(true);
    const kopf = r.blaetter[0].zeilen[0];
    expect(kopf).toHaveLength(FELDER.length);
    const v = spaltenVorschlag(kopf);
    for (const f of FELDER) expect(v.herkunft[f], f).toBe("genau");
    expect(Object.keys(v.zuordnung).sort()).toEqual([...FELDER].sort());
  });

  it("ausgefüllt (in Excel) ergibt die Vorlage eine fehlerfreie Analyse", () => {
    const text = importVorlage() + "Muster;Mia;Nord;P-001;mia@beispiel.invalid;Fachkraft;38,5;30;01.03.2021;;\r\n";
    const r = parseKern({ buffer: Buffer.from(text, "utf8"), name: VORLAGE_DATEINAME });
    const a = analysieren({ mandant: { personen: [], einheiten: [{ id: "e1", name: "Nord" }], qualifikationen: [] }, heute: "2026-12-17", zeilen: r.blaetter[0].zeilen });
    expect(a.ok).not.toBe(false);
    expect(a.datensaetze).toHaveLength(1);
    expect(a.datensaetze[0].fehler).toEqual([]);
  });
});

describe("Importvorlage: Oberfläche", () => {
  it("Knopf und Hinweis stehen im Blatt zur Dateiwahl", () => {
    const html = renderToStaticMarkup(h(ImportVorlage, { speichern: () => true }));
    expect(html).toContain("Vorlage herunterladen (CSV)");
    expect(html).toMatch(/Pflicht sind Nachname, Vorname und Einheit/);
    expect(html).not.toContain('role="alert"');
    expect(lies("src/ansichten/import-datei.jsx")).toContain("<ImportVorlage />");
  });

  it("die Vorlage braucht keinen Server und keine Daten des Betriebs", () => {
    const q = lies("src/komponenten/import-vorlage.jsx") + lies("src/lib/import-vorlage.js");
    expect(q).not.toMatch(/fetch\(|speicher\.js|mandant/);
  });
});
