/* W70-Auftrag d (CSS-A11y-Mobil-Audit): Absicherung der realen A11y- und Mobile-Fixes in src/crystal15/*.css
   ohne Farb-Literale und ohne Änderung an Crystal-1.5-Design oder V4-Tokens. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("W70 CSS A11y & Mobile Audit (src/crystal15/*.css)", () => {
  it("rabatte.css: minmax(min(100%, 300px), 1fr), min-width: 0 in Form-Grids, overflow-wrap auf Titel", () => {
    const css = lies("src/crystal15/rabatte.css");
    expect(css).toContain("minmax(min(100%, 300px), 1fr)");
    expect(css).not.toContain("minmax(300px, 1fr)");
    expect(css).toMatch(/\.c15-rab-form\s*\{[^}]*min-width:\s*0/);
    expect(css).toMatch(/\.c15-rab-form-reihe\s*\{[^}]*min-width:\s*0/);
    expect(css).toMatch(/\.c15-rab-titel\s*\{[^}]*overflow-wrap:\s*anywhere/);
  });

  it("zahlungsstatus.css: .c15-zahl-rl-box mit box-sizing: border-box, min-width: 0 und Umbruch auf Hinweisen", () => {
    const css = lies("src/crystal15/zahlungsstatus.css");
    expect(css).toMatch(/\.c15-zahl-rl-box\s*\{[^}]*box-sizing:\s*border-box/);
    expect(css).toMatch(/\.c15-zahl-rl-box\s*\{[^}]*min-width:\s*0/);
    expect(css).toMatch(/\.c15-zahl-form\s*\{[^}]*min-width:\s*0/);
    expect(css).toMatch(/\.c15-zahl-form-reihe\s*\{[^}]*min-width:\s*0/);
    for (const sel of [".c15-zahl-warnung", ".c15-zahl-ok", ".c15-zahl-fehler"]) {
      expect(css, sel).toMatch(new RegExp(`\\${sel}\\s*\\{[^}]*overflow-wrap:\\s*anywhere`));
    }
  });

  it("crystal.css: .c15-knopf respektiert prefers-reduced-transparency und prefers-contrast wie Primärknöpfe", () => {
    const css = lies("src/crystal15/crystal.css");
    const reduced = css.slice(css.indexOf("@media (prefers-reduced-transparency: reduce)"), css.indexOf("@media (prefers-contrast: more)"));
    const contrast = css.slice(css.indexOf("@media (prefers-contrast: more)"), css.indexOf("@media (forced-colors: active)"));
    expect(reduced).toMatch(/\.c15-knopf,[\s\S]*background-color:\s*var\(--v4-accent\);\s*background-image:\s*none;\s*color:\s*var\(--v4-auf-akzent\)/);
    expect(contrast).toMatch(/\.c15-knopf,[\s\S]*background-color:\s*var\(--v4-accent\);\s*background-image:\s*none;\s*color:\s*var\(--v4-auf-akzent\)/);
  });
});
