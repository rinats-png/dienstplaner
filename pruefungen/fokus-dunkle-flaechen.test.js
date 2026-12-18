/* Nachpflege 09.12.: Fokusrahmen auf den dunklen Flächen (.th-heldknopf, .st-held, .uv-k.dunkel) nimmt den Akzent auf Dunkel;
   --v4-focus erreicht dort im hellen Thema nur 2,83:1 (WCAG 1.4.11), der Akzent auf Dunkel mindestens 5:1 zur Fläche. */
import { describe, it, expect } from "vitest";
import { startStil } from "../src/app/start-stil.js";
import { uebersichtStil } from "../src/komponenten/uebersichten-stil.js";
import { V4_FARBEN } from "../src/v4/tokens.js";

const lum = (h) => {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const kontrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

describe("Fokusrahmen auf dunklen Flächen", () => {
  it("Held-Knopf, Held-Karte und dunkle Übersichtskarte setzen den Akzent auf Dunkel", () => {
    const s = startStil();
    expect(s).toContain("html[data-v4-app] .th-heldknopf:focus-visible{outline-color:var(--v4-akzent-auf-dunkel);}");
    expect(s).toMatch(/html\[data-v4-app\] \.st-held :focus-visible[^{]*\{outline-color:var\(--v4-akzent-auf-dunkel\);\}/);
    expect(uebersichtStil()).toMatch(/html\[data-v4-app\] \.uv-k\.dunkel :focus-visible[^{]*\{outline-color:var\(--v4-akzent-auf-dunkel[,)]/);
  });
  it("Kontrast Akzent auf Dunkel zur dunklen Fläche mindestens 5:1 in beiden Themen", () => {
    for (const t of Object.keys(V4_FARBEN)) expect(kontrast(V4_FARBEN[t].akzentAufDunkel, V4_FARBEN[t].sidebar)).toBeGreaterThanOrEqual(5);
  });
});
