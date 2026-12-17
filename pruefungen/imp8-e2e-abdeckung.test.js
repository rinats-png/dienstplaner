/* IMP-8 Wächter: Die E2E-Spalte der Testmatrix (docs/acc45/IMP-8-TESTMATRIX.md) nennt nur Kennungen, die es als Testtitel in den
   Browser-Specs wirklich gibt (kein Papierbeleg), und alle 20 Fälle F01–F20 haben eine Zeile mit Unit, HTTP und E2E.
   Läuft ohne Browser, ohne Server, ohne Netz (liest nur Dateien). */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const MATRIX = lies("docs/acc45/IMP-8-TESTMATRIX.md");
const DATEI_SPECS = ["e2e/import-datei.spec.mjs", "e2e/import-datei-breite.spec.mjs"].map(lies).join("\n");
const SCHICHT_SPEC = lies("e2e/import-schichtzyklus.spec.mjs");
/** Kennungen der Testtitel: test("D1 …", test("B10 …"). */
const titel = (quelle) => new Set([...quelle.matchAll(/\btest\("([A-Z]\d{1,2}[a-c]?)[ :]/g)].map((m) => m[1]));
const zeilen = (abschnitt) => abschnitt.split("\n").filter((z) => z.startsWith("|"));

describe("IMP-8: Matrix und Browser-Specs", () => {
  const abschnitt2 = MATRIX.slice(MATRIX.indexOf("## 2. Matrix"), MATRIX.indexOf("## 3."));
  const faelle = zeilen(abschnitt2).filter((z) => /^\| F\d\d[b]? \|/.test(z)).map((z) => z.split("|").map((c) => c.trim()));

  it("alle 20 Fälle F01–F20 stehen in der Matrix, je mit Unit, HTTP und E2E „belegt“", () => {
    const ids = faelle.map((c) => c[1]);
    for (let n = 1; n <= 20; n++) expect(ids, `F${String(n).padStart(2, "0")}`).toContain(`F${String(n).padStart(2, "0")}`);
    for (const c of faelle) {
      const [, id, , , , , unit, http, e2e] = c;
      expect(unit, `${id} Unit`).toMatch(/^belegt/);
      expect(http, `${id} HTTP`).toMatch(/^belegt/);
      expect(e2e, `${id} E2E`).toMatch(/^belegt \(/);
    }
  });

  it("T2 (Telefonbreite der Zustände) ist ein Testtitel in e2e/import-datei-breite.spec.mjs und in der Matrix genannt", () => {
    expect(titel(DATEI_SPECS)).toContain("T2");
    expect(MATRIX).toMatch(/T2 in `e2e\/import-datei-breite\.spec\.mjs`/);
  });

  it("jede E2E-Kennung der Matrix ist ein Testtitel in e2e/import-datei*.spec.mjs", () => {
    const vorhanden = titel(DATEI_SPECS);
    expect(vorhanden.size, "Titel gefunden").toBeGreaterThan(15);
    for (const c of faelle) {
      const kennungen = [...c[8].matchAll(/\b([BDT]\d{1,2}[a-c]?)\b/g)].map((m) => m[1]);
      expect(kennungen.length, `${c[1]} nennt eine Kennung`).toBeGreaterThan(0);
      for (const k of kennungen) expect(vorhanden, `${c[1]}: ${k}`).toContain(k);
    }
  });

  it("jede Kennung der Schicht-Zeilen S01–S09 (§7) ist ein Testtitel in e2e/import-schichtzyklus.spec.mjs", () => {
    const abschnitt7 = MATRIX.slice(MATRIX.indexOf("## 7."), MATRIX.indexOf("## 8."));
    const vorhanden = titel(SCHICHT_SPEC);
    const s = zeilen(abschnitt7).filter((z) => /^\| S\d\d \|/.test(z));
    expect(s.length).toBe(9);
    for (const z of s) {
      const e2e = z.split("|").map((c) => c.trim())[5] || "";
      for (const m of e2e.matchAll(/\b(E\d{1,2}[a-c]?|Z\d[ab]?|T1)\b(?:\/([ab]))?/g)) {
        expect(vorhanden, `${z.slice(2, 5)}: ${m[1]}`).toContain(m[1]);
        if (m[2]) expect(vorhanden, `${z.slice(2, 5)}: ${m[1].replace(/[a-c]$/, "")}${m[2]}`).toContain(m[1].replace(/[a-c]$/, "") + m[2]);
      }
    }
  });

  it("S02 und S06 nennen die Fälle E9–E12; sie sind im Browser gelaufen (Nachtrag 2026-12-17), der Stand nennt keinen offenen Lauf mehr", () => {
    const vorhanden = titel(SCHICHT_SPEC);
    for (const k of ["E9", "E10", "E11", "E12", "E13"]) expect(vorhanden, k).toContain(k);
    expect(MATRIX).toMatch(/\| S02 \|[^\n]*E9\/E10 am 2026-12-17 im Browser gelaufen/);
    expect(MATRIX).toMatch(/\| S06 \|[^\n]*E11\/E12 am 2026-12-17 im Browser gelaufen[^\n]*E13/);
    expect(MATRIX, "kein offener Lauf in der Matrix").not.toMatch(/Lauf ausstehend|noch nicht gelaufen|nicht im Browser gelaufen/);
  });
});
