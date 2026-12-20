/* Nachpflege 09.12.: Fokusrahmen auf den dunklen Flächen (.th-heldknopf, .uv-k.dunkel) nimmt den Akzent auf Dunkel;
   Crystal 1.5 (16.12.): die Heldenkachel der Startseite (.st-held) ist Glas, keine dunkle Fläche mehr; ihr Fokus nimmt den
   Fokuston des Themas, dessen Kontrast zur Kartenfläche in beiden Themen mindestens 3:1 betragen muss (WCAG 1.4.11);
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
  it("Held-Knopf und dunkle Übersichtskarte setzen den Akzent auf Dunkel; die gläserne Heldenkachel den Fokuston", () => {
    const s = startStil();
    expect(s).toContain("html[data-v4-app] .th-heldknopf:focus-visible{outline-color:var(--v4-steuer);");
    expect(s).toMatch(/html\[data-v4-app\] \.st-held :focus-visible[^{]*\{outline-color:var\(--v4-focus\); box-shadow:0 0 0 var\(--v4-fokus-abstand\) var\(--v4-focus-innen\);\}/);
    expect(s).toContain("--st-hero:var(--st-kachel); --st-hero-ink:var(--v4-text");   /* Heldenkachel nicht mehr dunkel */
    expect(uebersichtStil()).toMatch(/html\[data-v4-app\] \.uv-k\.dunkel :focus-visible[^{]*\{outline-color:var\(--v4-akzent-auf-dunkel[,)]/);
  });
  it("Fokuston der Heldenkachel gegen die Kartenfläche mindestens 3:1 in beiden Themen", () => {
    for (const t of Object.keys(V4_FARBEN)) {
      expect(kontrast(V4_FARBEN[t].focus, V4_FARBEN[t].flaeche), t).toBeGreaterThanOrEqual(3);
      expect(kontrast(V4_FARBEN[t].steuer, V4_FARBEN[t].bg), `${t} steuer auf bg`).toBeGreaterThanOrEqual(3);
      expect(kontrast(V4_FARBEN[t].steuer, V4_FARBEN[t].sidebar), `${t} steuer auf sidebar`).toBeGreaterThanOrEqual(3);
    }
  });
  it("Fokus der Kacheln eigenständig: Doppelring, ≥ 3:1 gegen Kartenfläche, Farbton klar von Warn-Gelb und Akzent verschieden (QS-Opus B4)", () => {
    const farbton = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
      if (!d) return 0; const w = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return (w * 60 + 360) % 360; };
    const abstand = (a, b) => { const d = Math.abs(farbton(a) - farbton(b)); return Math.min(d, 360 - d); };
    for (const t of Object.keys(V4_FARBEN)) {
      const f = V4_FARBEN[t];
      expect(kontrast(f.focus, f.flaeche), `${t} Ring gegen Kachel`).toBeGreaterThanOrEqual(3);
      expect(Math.max(kontrast(f.focus, f.flaeche), kontrast(f.focusInnen, f.flaeche)), `${t} mindestens ein Ring`).toBeGreaterThanOrEqual(3);
      expect(kontrast(f.focus, f.warnLight), `${t} Ring gegen Gelb-Pille`).toBeGreaterThanOrEqual(3);
      expect(abstand(f.focus, f.warn), `${t} Farbton Fokus/Warn`).toBeGreaterThanOrEqual(60);
      expect(abstand(f.focus, f.accent), `${t} Farbton Fokus/Akzent`).toBeGreaterThanOrEqual(60);
      expect(f.focusInnen.toLowerCase(), `${t} zweiter Ring`).not.toBe(f.focus.toLowerCase());
    }
  });
  it("Kontrast Akzent auf Dunkel zur dunklen Fläche mindestens 5:1 in beiden Themen", () => {
    for (const t of Object.keys(V4_FARBEN)) expect(kontrast(V4_FARBEN[t].akzentAufDunkel, V4_FARBEN[t].sidebar)).toBeGreaterThanOrEqual(5);
  });
});
