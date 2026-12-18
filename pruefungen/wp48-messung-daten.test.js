/* ==========================================================================
   Prüfung des Lastgenerators werkzeug/wp48-messung.mjs:
   - erzeugte Abweichungen verwenden nur gültige Dienstkennungen oder „-" (kein „frei");
   - erzeugte Bestände tragen die aktuelle Schemaversion (kein Migrationsdialog).
   Aufruf: npx vitest run pruefungen/wp48-messung-daten.test.js
   ========================================================================== */
// zeit-ok: fester Stichtag LAUFEND im Generator, keine Systemuhr.
import { describe, it, expect } from "vitest";
import { bestandErzeugen, monateBis, LAUFEND, BESTAND_VERSION } from "../werkzeug/wp48-messung.mjs";
import { VERSION as MIGRATION_VERSION, pruefeBestand, migriere } from "../src/migration.js";
import { VERSION as LEERBETRIEB_VERSION } from "../server/lib/leerbetrieb.mjs";

describe("wp48-messung: monateBis", () => {
  it("liefert aufsteigende Monate inklusive Jahreswechsel bis einschließlich Endmonat", () => {
    expect(monateBis("2026-02", 4)).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(monateBis("2026-11", 1)).toEqual(["2026-11"]);
  });
});

describe("wp48-messung: bestandErzeugen", () => {
  it("schreibt nur gültige Abweichungen (kein „frei“, Dienstfrei als „-“)", () => {
    const b = bestandErzeugen(24, monateBis(LAUFEND, 3));
    const m = b.mandanten[0];
    const gueltig = new Set([...m.dienstarten.map((d) => d.id), "-"]);
    const werte = Object.values(m.abweichungen);
    expect(werte.length).toBeGreaterThan(0);
    expect(werte).not.toContain("frei");
    expect(werte).toContain("-");
    const ungueltig = werte.filter((w) => !gueltig.has(w));
    expect(ungueltig).toEqual([]);
  });

  it("trägt die aktuelle Bestands-Schemaversion ohne Migrationsbedarf", () => {
    expect(BESTAND_VERSION).toBe(MIGRATION_VERSION);
    expect(BESTAND_VERSION).toBe(LEERBETRIEB_VERSION);
    const b = bestandErzeugen(12, monateBis(LAUFEND, 2));
    expect(b.version).toBe(MIGRATION_VERSION);
    expect(pruefeBestand(b)).toEqual({ lage: "passend", version: MIGRATION_VERSION });
    const erg = migriere(b);
    expect(erg.ok).toBe(true);
    expect(erg.schritte).toBe(0);
    expect(erg.von).toBe(MIGRATION_VERSION);
    expect(erg.nach).toBe(MIGRATION_VERSION);
  });
});
