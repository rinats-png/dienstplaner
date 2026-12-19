/* ==========================================================================
   W205 Punkt 4 (A-8 „Gesundheitsdaten nur mit Grundlage“, Teil Schutz gegen Diagnosen in `notiz`): Die Anmerkung einer
   Krankmeldung soll keine Diagnose tragen. Erkennt die Oberfläche einen Diagnosebegriff oder einen ICD-Code, zeigt sie
   einen Hinweis — nur einen Hinweis, keine Sperre (gespeichert wird trotzdem). Der Nachweis der Rechtsgrundlage bleibt
   offen (Betreiberfrage).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { diagnoseHinweis, DIAGNOSE_HINWEIS_TEXT } from "../server/lib/krankmeldung.mjs";

describe("W205 Diagnosehinweis in der Anmerkung der Krankmeldung", () => {
  it("D1 erkennt Diagnosebegriffe (Groß/Klein, Wortanfang, Umlaute) und ICD-Codes", () => {
    for (const t of ["Grippe", "hat eine grippe", "Migräne seit gestern", "Bandscheibenvorfall", "Depression", "Burnout",
      "Corona positiv", "COVID", "Magen-Darm", "nach OP", "Operation am Knie", "ist schwanger", "J11.1", "Diagnose: F32"]) {
      expect(diagnoseHinweis(t), t).toBe(DIAGNOSE_HINWEIS_TEXT);
    }
  });
  it("D2 planungsnötige Angaben bleiben ohne Hinweis; nur Text, kein Wert", () => {
    for (const t of ["", "  ", "kommt Montag wieder", "AU folgt per Post", "Dienstwagen zurückgegeben", "Schlüssel bei Kollegin",
      "Topf", "Groppe", "Kopfhörer abgegeben", undefined, null, 42]) {
      expect(diagnoseHinweis(t), String(t)).toBeNull();
    }
  });
  it("D3 nur Hinweis in der Oberfläche: im Feld, keine Sperre des Knopfs", () => {
    const q = readFileSync(new URL("../src/ansichten/krankmeldung.jsx", import.meta.url), "utf8");
    expect(q).toMatch(/hint=\{diagnoseHinweis\(f\.notiz\) \|\| "Kein Grund, keine Diagnose/);
    expect(q).toContain('<Btn kind="primary" disabled={!f.personId || sendet} onClick={melden}>Krank melden</Btn>');
    expect(DIAGNOSE_HINWEIS_TEXT).toMatch(/Hinweis/);
  });
});
