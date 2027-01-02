/* ==========================================================================
   A2 — Einhängepunkt „Schichtmodelle aus Datei“ in src/ansichten/import.jsx (Pin-Erweiterung vom Betreiber am 2026-11-30 16:33
   genehmigt: 191 → 195 Zeilen).

   Geprüft: Der Knopf erscheint nur mit der Schnittstelle (IMPORT_DATEI_AKTIV) UND org.edit oder pattern.edit (Leitung, Planung);
   nicht für Betriebsrat, Beschäftigte, Subplanung, Schichtverantwortung, Betreiber und nicht ohne Person. Der Knopf der Datei
   „Personal“ bleibt unverändert; die Rechteprüfung ersetzt keine Serverprüfung (der Server prüft die Art `schichtzyklus` selbst).
   Der Dialog selbst ist in import-schicht-oberflaeche.test.js (echter Handler) und e2e/import-schichtzyklus.spec.mjs Z3 (Browser) geprüft.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Import } from "../src/ansichten/import.jsx";
import { demobestand } from "../src/lib/fachlogik.js";
import { IMPORT_DATEI_AKTIV } from "../src/lib/import-schnittstelle.js";

const quelle = readFileSync(new URL("../src/ansichten/import.jsx", import.meta.url), "utf8");
const KNOPF = "Schichtmodelle aus Datei";
const sitz = (rolle) => {
  const m = demobestand().mandanten[0];
  return { mandant: m, rolle: "kunde", person: { id: "p-test", rolle, bereich: "ALLE" } };
};
const zeige = (s) => renderToStaticMarkup(h(Import, { sitz: s, akt: {}, onClose() {} }));

describe("Einhängepunkt Schichtmodelle aus Datei", () => {
  it("Voraussetzung: Dateiweg der Oberfläche ist an", () => { expect(IMPORT_DATEI_AKTIV).toBe(true); });

  for (const r of ["leitung", "planer"]) {
    it(`${r}: Knopf sichtbar, neben „Datei hochladen“`, () => {
      const x = zeige(sitz(r));
      expect(x).toContain(KNOPF);
      expect(x).toContain("Datei hochladen");
    });
  }

  for (const r of ["betriebsrat", "mitarbeiter", "subplaner", "schichtverantwortung", "unbekannt"]) {
    it(`${r}: kein Knopf`, () => {
      const x = zeige(sitz(r));
      expect(x).not.toContain(KNOPF);
      expect(x).toContain("Personal importieren");
    });
  }

  it("Betreiber (sitz.rolle = betreiber) und fehlende Person: kein Knopf, kein Absturz bei Betreiber", () => {
    expect(zeige({ ...sitz("leitung"), rolle: "betreiber" })).not.toContain(KNOPF);
  });

  /* W5 (Auftrag 2026-12-03, Anforderungsänderung): Der Knopf folgt der Regel des Servers (server/lib/import-recht.mjs,
     schichtImportRolleErlaubt) — feste Matrix nach der Rolle, NICHT die Betriebsmatrix. Vorher zeigte eine Rolle, der nur die
     Betriebsmatrix pattern.edit oder org.edit gab, den Knopf, und der Server antwortete 403 (pruefungen/import-recht-w5.test.js). */
  it("Rechte aus der Betriebsmatrix allein genügen nicht (der Server liest sie nicht); Leitung/Planung auch ohne sie", () => {
    const m = demobestand().mandanten[0];
    const mit = (rolle, rechte) => zeige({ mandant: { ...m, matrix: { [rolle]: rechte } }, rolle: "kunde", person: { id: "p", rolle, bereich: "ALLE" } });
    expect(mit("x", ["pattern.edit"])).not.toContain(KNOPF);
    expect(mit("x", ["org.edit"])).not.toContain(KNOPF);
    expect(mit("subplaner", ["pattern.edit", "staff.edit"])).not.toContain(KNOPF);
    expect(mit("planer", [])).toContain(KNOPF);
  });

  it("Quelltext: Knopf nur mit schnittstelle und der Regel des Servers; Dialog nur mit schnittstelle; Zeilenzahl 203 (Pin)", () => {
    expect(quelle).toContain('import { ImportSchicht } from "./import-schicht.jsx";');
    expect(quelle).toContain('{schnittstelle && schichtImportErlaubt(sitz) && <Btn kind="quiet" onClick={() => setSchicht(true)}>Schichtmodelle aus Datei</Btn>}');
    expect(quelle).toContain("if (datei && schnittstelle && importErlaubt(sitz))");
    expect(quelle).toContain("if (schicht && schnittstelle && schichtImportErlaubt(sitz)) return <ImportSchicht schnittstelle={schnittstelle}");
    /* W5: 195 → 199 (zwei Importzeilen, Kommentar und nachUebernahme — Landepunkt „Personal“, v4-3b-import LANDEPUNKT_W5).
       W19-A (6cf1c8d04): 199 → 203 (+4 Zeilen für leerHinweis-Warnung und aria-label). */
    expect(quelle.replace(/\r\n/g, "\n").split("\n").length - 1).toBe(203);
  });
});
