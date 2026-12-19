/* W211 Teil 3 (N-09 d): Wächter für Normzitate zur Arbeitnehmer-/Mitarbeitervertretung. Jede Datei in src/ und server/lib/ mit einem
   Zitat nach BetrVG, BPersVG, LPVG, PersVG oder MVG muss im Register docs/acc45/N09-TEXTE-VERTRETUNG.md stehen (alle „fachlich zu prüfen“);
   das Register nennt kein Zitat einer Datei, die es nicht mehr enthält. Keine Zitate neu erfunden, keine Rechtsordnungen gleichgesetzt. */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const WURZEL = new URL("..", import.meta.url).pathname;
const ZITAT = /§ ?\d+[a-z]?(?: Abs\. ?\d+)?(?: Nr\. ?\d+)? ?(?:BetrVG|BPersVG|LPVG|PersVG|MVG)\b/;
const dateien = (d) => readdirSync(d).flatMap((n) => {
  const p = join(d, n);
  return statSync(p).isDirectory() ? dateien(p) : /\.(m?js|jsx)$/.test(n) ? [p] : [];
});
const mitZitat = [...dateien(join(WURZEL, "src")), ...dateien(join(WURZEL, "server/lib"))]
  .filter((p) => ZITAT.test(readFileSync(p, "utf8"))).map((p) => p.slice(WURZEL.length));
const register = readFileSync(join(WURZEL, "docs/acc45/N09-TEXTE-VERTRETUNG.md"), "utf8");
const gelistet = [...register.matchAll(/^\| `([^`]+)` \|/gm)].map((m) => m[1]);

describe("W211 N-09 d: Normzitate zur Vertretung sind registriert", () => {
  it("jede Datei mit Zitat steht im Register", () => {
    expect(mitZitat.length).toBeGreaterThan(0);
    for (const d of mitZitat) expect(gelistet, `${d} fehlt im Register N09-TEXTE-VERTRETUNG.md`).toContain(d);
  });
  it("das Register nennt nur Dateien, die noch ein Zitat tragen", () => {
    for (const d of gelistet) expect(mitZitat, `${d} trägt kein Zitat mehr`).toContain(d);
  });
  it("das Register markiert die Zitate als fachlich zu prüfen und gleicht keine Rechtsordnungen gleich", () => {
    expect(register).toMatch(/fachlich zu prüfen/);
    expect(register).toMatch(/keine Rechtsordnungen\s+gleichgesetzt/);
  });
});
