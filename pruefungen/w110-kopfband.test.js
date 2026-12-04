/* ==========================================================================
   W110 Kopfband: Die Designreferenz (design/referenz, CENTRIC _ Neues Design.html, je Ansicht: `.kopf` und `.unter`
   ohne Hintergrund, nur `.hauptnav` trägt Glas rgba(255,255,255,.82); `.app::before` legt den Verlauf
   --verlauf-a/b/c ab y = 0 hinter Kopf und Titelzone) zeigt den Seitenkopf durchsichtig über dem Verlauf. Die App
   legte .kopfblock (src/gestalt/stil.js) immer mit Glas (--c-kopf-grund) darüber; dadurch war das Kopfband heller
   als die Referenz (Bildabgleich W108: Helligkeit 239 statt 217).

   Zentral, ohne neuen Baustein: Am Seitenanfang ist der klebende Kopf durchsichtig, sobald gescrollt wird, trägt er
   das Glas (scroll-getriebene Animation, nur CSS); eine Seite, die nicht scrollt, bleibt durchsichtig. Ohne
   Unterstützung dafür, ohne Weichzeichner oder bei reduzierter Transparenz bleibt es wie bisher (Glas bzw. opake Fläche).
   Kontrast: Was im Kopf ohne eigene Fläche liegt (Wortmarke text, Betrieb dim, Unterreiter dim/text), steht jetzt auf
   dem Verlauf über dem Grund — geprüft am dunkelsten Punkt (Verlauf a und c übereinander) hell und dunkel, >= 4,5:1.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { gestaltStil } from "../src/gestalt/stil.js";
import { V4_FARBEN, V4_VERLAUF, V4_GLAS } from "../src/v4/tokens.js";

const kanal = (v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const leucht = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return 0.2126 * kanal(r) + 0.7152 * kanal(g) + 0.0722 * kanal(b); };
const verh = (a, b) => { const [x, y] = [leucht(a), leucht(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const ueber = (rgba, grund) => {
  const m = rgba.match(/rgba\((\d+),(\d+),(\d+),([\d.]+)\)/);
  const g = [1, 3, 5].map((i) => parseInt(grund.slice(i, i + 2), 16));
  return `#${[1, 2, 3].map((i, k) => Math.round(Number(m[i]) * Number(m[4]) + g[k] * (1 - Number(m[4])))).map((x) => x.toString(16).padStart(2, "0")).join("")}`;
};
const css = gestaltStil().replace(/\s+/g, " ");

describe("W110 Kopfband wie die Referenz", () => {
  it("am Seitenanfang durchsichtig, beim Scrollen Glas (scroll-getrieben, ohne JavaScript)", () => {
    expect(css).toMatch(/@keyframes kopfblock-glas\{to\{background:var\(--c-kopf-grund\);\}\}/);
    /* Grund durchsichtig, die Animation legt das Glas auf: eine Seite ohne Scrollen (inaktive Zeitleiste) bleibt durchsichtig. */
    expect(css).toMatch(/@supports \(animation-timeline: scroll\(\)\)\{ ?\.kopfblock\{background:transparent; ?animation:kopfblock-glas linear both; ?animation-timeline:scroll\(root block\); ?animation-range:0 24px;\}/);
  });

  it("Grundregel unverändert: klebend, Glas mit Weichzeichner (gilt ohne Scroll-Animation)", () => {
    expect(css).toContain(".kopfblock{position:sticky; top:0; z-index:30; background:var(--c-kopf-grund); backdrop-filter:saturate(160%) blur(12px);");
  });

  it("ohne Weichzeichner und bei reduzierter Transparenz: keine Animation, opake Fläche wie bisher", () => {
    const ohneBlur = css.slice(css.indexOf("@supports not ((backdrop-filter"));
    expect(ohneBlur).toMatch(/^@supports not \(\(backdrop-filter: blur\(1px\)\) or \(-webkit-backdrop-filter: blur\(1px\)\)\)\{ ?\.kopfblock, \.tabbar, \.m-kopf, \.m-tabs\{background:var\(--c-flaeche\);\} ?\.kopfblock\{animation:none;\}/);
    const reduziert = css.slice(css.indexOf("@media (prefers-reduced-transparency: reduce)"));
    expect(reduziert).toMatch(/^@media \(prefers-reduced-transparency: reduce\)\{ ?\.kopfblock, \.tabbar, \.m-kopf, \.m-tabs\{background:var\(--c-flaeche\); ?backdrop-filter:none; ?-webkit-backdrop-filter:none;\} ?\.kopfblock\{animation:none;\}/);
    /* Die Rückfallregeln stehen nach der Animation (spätere Regel gewinnt). */
    expect(css.indexOf("@supports not ((backdrop-filter")).toBeGreaterThan(css.indexOf("@keyframes kopfblock-glas"));
  });

  for (const t of ["hell", "dunkel"]) {
    it(`${t}: Text im Kopf ohne eigene Fläche >= 4,5:1 auf dem Verlauf (dunkelster Punkt) und auf dem Glas`, () => {
      const f = V4_FARBEN[t], v = V4_VERLAUF[t];
      const punkte = { grund: f.bg, a: ueber(v.a, f.bg), ac: ueber(v.c, ueber(v.a, f.bg)), c: ueber(v.c, f.bg),
        glas: ueber(V4_GLAS[t].flaeche, f.bg) };
      for (const [wo, grund] of Object.entries(punkte)) {
        expect(verh(f.text, grund), `text/${wo}`).toBeGreaterThanOrEqual(4.5);
        expect(verh(f.dim, grund), `dim/${wo}`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});
