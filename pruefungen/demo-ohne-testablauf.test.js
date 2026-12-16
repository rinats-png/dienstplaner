/* Live-Befund 16.12.2026: In den öffentlichen Demobetrieben stand „Der Testzeitraum ist am 24.08.2026 abgelaufen“.
   Die Demo ist ein Schaufenster und läuft nie ab; die Leiste gilt nur für echte, selbst angelegte Testbetriebe. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const app = readFileSync(resolve(import.meta.dirname, "../src/App.jsx"), "utf8");

describe("Testablauf-Leiste und Demozugang", () => {
  it("wird für Demozugänge nicht gerendert", () => {
    const zeile = app.split("\n").find((z) => z.includes("<Testablauf "));
    expect(zeile).toBeTruthy();
    expect(zeile).toMatch(/zugangsdaten\(\)\?\.demo !== true/);
    expect(zeile).toMatch(/!istBetreiber/);
  });
  it("wird weiterhin für echte Betriebe gerendert (genau eine Verwendung)", () => {
    expect(app.split("<Testablauf ").length - 1).toBe(1);
  });
});
