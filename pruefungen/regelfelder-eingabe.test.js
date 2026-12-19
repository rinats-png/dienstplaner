/* Regelwerk-Zahlenfelder: ein leeres oder negatives Feld wird nicht in den Bestand übernommen. */
import { describe, it, expect } from "vitest";
import { REGEL_MIN, regelEingabeWert, REGELFELDER } from "../src/ansichten/regelwerk.jsx";

describe("Regelwerk: Eingabe der Zahlenfelder", () => {
  it("jedes Zahlenfeld hat einen Kleinstwert", () => {
    for (const [k] of REGELFELDER) if (k !== "ruhezeit") expect(Number.isFinite(REGEL_MIN[k]), k).toBe(true);
  });
  it("leer, Text und negative Werte werden nicht übernommen", () => {
    for (const roh of ["", " ", "abc", "-3"]) expect(regelEingabeWert("maxFolge", roh), roh).toBeNull();
    expect(regelEingabeWert("maxFolge", "0")).toBeNull();
    expect(regelEingabeWert("maxFolge", "6")).toBe(6);
    expect(regelEingabeWert("maxNachtFolge", "0")).toBe(0);
    expect(regelEingabeWert("sollWochenstunden", "38.5")).toBe(38.5);
  });
});
