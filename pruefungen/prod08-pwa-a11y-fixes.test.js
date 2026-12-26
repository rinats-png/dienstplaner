/* ==========================================================================
   PROD-08 Regressionstests: WCAG 2.2 AA (2.5.3 Label in Name, 2.5.8 Target Size)
   & Mobile Touch-Targets (>= 44 px) für SW-Update-Banner und Einstieg.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");

describe("PROD-08: WCAG 2.5.3 Label in Name & 2.5.8 / 44px Touch-Targets", () => {
  it("SwUpdateBanner: Später-Schaltfläche enthält sichtbaren Text im aria-label (WCAG 2.5.3)", () => {
    const src = lies("src/komponenten/sw-update-banner.jsx");
    const m = src.match(/aria-label="([^"]+)"[\s\S]{0,160}>\s*Später\s*<\/button>/);
    expect(m, "Später-Button mit aria-label gefunden").not.toBeNull();
    expect(m[1].toLowerCase().startsWith("später"), `aria-label "${m[1]}" muss mit "Später" beginnen`).toBe(true);
    expect(src).toContain('minHeight: "var(--v4-ziel, 44px)"');
  });

  it("Einstieg (src/main.jsx): Zugang-merken-Checkboxen >= 24x24px (WCAG 2.5.8) und Textknöpfe >= 44px", () => {
    const src = lies("src/main.jsx");
    const merkenBloecke = [...src.matchAll(/<input type="checkbox" checked=\{merken\}[\s\S]{0,220}?\/>/g)];
    expect(merkenBloecke.length).toBeGreaterThanOrEqual(2);
    for (const [block] of merkenBloecke) {
      expect(block).toContain("width: 24, height: 24");
    }
    expect(src).toMatch(/minHeight:\s*44[\s\S]{0,120}Ich habe einen Zugangscode/);
    expect(src).toMatch(/minHeight:\s*44[\s\S]{0,120}Gerät oder Wiederherstellungscodes verloren\?/);
    expect(src).toMatch(/minHeight:\s*44[\s\S]{0,120}Zurück zu den Testzugängen/);
  });
});
