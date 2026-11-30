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

  it("eigene Rechteliste statt Leitungsrecht: nur pattern.edit genügt, nur org.edit genügt, keines nicht", () => {
    const m = demobestand().mandanten[0];
    const mit = (rechte) => zeige({ mandant: { ...m, matrix: { x: rechte } }, rolle: "kunde", person: { id: "p", rolle: "x", bereich: "ALLE" } });
    expect(mit(["pattern.edit"])).toContain(KNOPF);
    expect(mit(["org.edit"])).toContain(KNOPF);
    expect(mit(["staff.edit", "plan.edit.all"])).not.toContain(KNOPF);
  });

  it("Quelltext: Knopf nur mit schnittstelle und beiden Rechten; Dialog nur mit schnittstelle; Zeilenzahl 195 (Pin)", () => {
    expect(quelle).toContain('import { ImportSchicht } from "./import-schicht.jsx";');
    expect(quelle).toContain('{schnittstelle && (darf(sitz, "org.edit") || darf(sitz, "pattern.edit")) && <Btn kind="quiet" onClick={() => setSchicht(true)}>Schichtmodelle aus Datei</Btn>}');
    expect(quelle).toContain("if (schicht && schnittstelle) return <ImportSchicht schnittstelle={schnittstelle}");
    expect(quelle.replace(/\r\n/g, "\n").split("\n").length - 1).toBe(195);
  });
});
