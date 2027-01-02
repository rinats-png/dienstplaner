/* ==========================================================================
   W69-PERSONAL-URLAUB-AUDIT — Regressionstests für echte Bugs in
   urlaubsfristen.jsx, urlaubsrunde.jsx und personalakte.jsx.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8");

describe("W69-PERSONAL-URLAUB-AUDIT", () => {
  it("urlaubsfristen.jsx: useSenden nutzt Single-Flight-Ref und fängt abgelehnte Promises ab", () => {
    const q = lies("src/ansichten/urlaubsfristen.jsx");
    expect(q).toMatch(/useRef\(false\)/);
    expect(q).toMatch(/if \(laeuftRef\.current\) return;/);
    expect(q).toMatch(/try\s*\{[\s\S]*?await akt\.urlaubskonto\(aktion, angaben\)[\s\S]*?\}\s*catch[\s\S]*?\}\s*finally\s*\{\s*laeuftRef\.current = false;/);
    expect(q).toMatch(/if \(!e \|\| !EREIGNIS_FORMEN\[e\.typ\]\) return;/);
  });

  it("urlaubsrunde.jsx: Formulargrid & Konfliktzeilen umbrechen auf 320–390 px, Doppelklick-Schutz aktiv", () => {
    const q = lies("src/ansichten/urlaubsrunde.jsx");
    expect(q).not.toContain('gridTemplateColumns: "1fr 1fr auto auto"');
    expect(q).toContain('gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))"');
    expect(q).toMatch(/display: "flex", gap: 14, flexWrap: "wrap"/);
    expect(q).toMatch(/ev\.detail > 1[\s\S]*?eintragen\(\)/);
  });

  it("personalakte.jsx: Abwesenheits- und Versetzungsgrids umbrechen auf 320–390 px", () => {
    const q = lies("src/ansichten/personalakte.jsx");
    expect(q).not.toContain('gridTemplateColumns: "1.2fr 1fr 1fr auto"');
    expect(q).not.toContain('gridTemplateColumns: "1.4fr 1fr auto"');
    expect(q).toContain('gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))"');
    expect(q).toContain('gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))"');
  });
});
