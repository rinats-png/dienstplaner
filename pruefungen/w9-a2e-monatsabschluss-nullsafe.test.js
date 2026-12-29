/* ==========================================================================
   Lohnkorrektur & Lohn-Layouts — Fail-closed gegen stille null-/leer-/NaN-zu-0-Umwandlung
   in server/lib/monatsabschluss.mjs (Korrekturrevision) & src/lib/lohn-layouts.js
   ========================================================================== */
import { describe, expect, it, vi } from "vitest";
import { korrekturZeilen } from "../server/lib/monatsabschluss.mjs";

const m = {
  id: "m-lohn-null",
  personen: [{ id: "p1", personalnummer: "1001", nachname: "Test", vorname: "Anna" }],
  istEingefroren: {},
};
const MON = "2026-10";
const NEU_OK = [{ personalnummer: "1001", nachname: "Test", vorname: "Anna", lohnart: "1000", bezeichnung: "Grund", stunden: 10, monat: MON }];
const BASIS_OK = { revision: 1, bez: { 1000: "Grund" }, zeilen: [["1001", "1000", 10]] };

describe("Lohnkorrektur und Lohn-Layouts: Kein stilles null/leer/NaN -> 0", () => {
  it("weist beschädigte Stundenzahlen in korrekturZeilen (differenz & storno) fail-closed ab", () => {
    for (const form of ["differenz", "storno"]) {
      for (const bad of [null, undefined, "", " ", false, true, Number.NaN, Number.POSITIVE_INFINITY]) {
        const basisBad = { revision: 1, bez: { 1000: "Grund" }, zeilen: [["1001", "1000", bad]] };
        expect(() => korrekturZeilen(basisBad, NEU_OK, m, MON, 2, form), `${form} basis=${String(bad)}`).toThrow(RangeError);

        const neuBad = [{ ...NEU_OK[0], stunden: bad }];
        expect(() => korrekturZeilen(BASIS_OK, neuBad, m, MON, 2, form), `${form} neu=${String(bad)}`).toThrow(RangeError);
      }
    }

    // Gültige 0 und numerische Zeichenkette bleiben zulässig
    expect(korrekturZeilen({ revision: 1, bez: { 1000: "Grund" }, zeilen: [["1001", "1000", "10"]] }, NEU_OK, m, MON, 2, "differenz")).toEqual([]);
    const mitNull = korrekturZeilen({ revision: 1, bez: { 1000: "Grund" }, zeilen: [["1001", "1000", 0]] }, NEU_OK, m, MON, 2, "differenz");
    expect(mitNull).toHaveLength(1);
    expect(mitNull[0].stunden).toBe(10);
  });

  it("gibt in lohn-layouts bei ungültigen/null Stunden leere Zellen (nie 0,00) und Fehlerbefund stunden-ungueltig aus", async () => {
    vi.resetModules();
    vi.doMock("../src/lib/fachlogik.js", async () => {
      const echt = await vi.importActual("../src/lib/fachlogik.js");
      return {
        ...echt,
        datevSaetze: () => [
          { personalnummer: "1001", nachname: "Test", vorname: "Anna", lohnart: "1000", bezeichnung: "Nacht", stunden: null, monat: MON },
          { personalnummer: "1001", nachname: "Test", vorname: "Anna", lohnart: "1000", bezeichnung: "Nacht2", stunden: 8, monat: MON },
        ],
      };
    });
    const { lohnDateiPruefung } = await import("../src/lib/lohn-layouts.js");
    try {
      for (const layout of ["punkt", "ansi", "breit"]) {
        const res = lohnDateiPruefung(m, MON, layout);
        expect(res.befunde.some((b) => b.stufe === "fehler" && b.code === "stunden-ungueltig"), layout).toBe(true);
        const datenzeilen = res.datei.text.replace(/^\uFEFF/, "").split("\r\n").slice(1);
        expect(datenzeilen.join("\n"), layout).not.toContain("0,00");
        expect(datenzeilen.join("\n"), layout).not.toContain("0.00");
        if (layout === "breit") {
          expect(datenzeilen[0].split(";")[5]).toBe("");
        } else {
          expect(datenzeilen.some((z) => z.split(";")[5] === ""), layout).toBe(true);
        }
      }
    } finally {
      vi.doUnmock("../src/lib/fachlogik.js");
      vi.resetModules();
    }
  });
});
