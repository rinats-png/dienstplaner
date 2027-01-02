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

/* W112 (Opus-Nacharbeit): Kontrastmodell vollständig — Stufe b des Verlaufs und der Weichzeichner-Filter saturate(160%).
   Verlauf wie .inhalt::before (src/gestalt/stil.js): obere Schicht a → b (48 %) → durchsichtig, darunter c → durchsichtig;
   CSS-Farbverläufe mischen vormultipliziert, abgetastet in Zehntelschritten; Reihenfolge der Schichten beide Wege. Unter dem
   Glas (beim Scrollen) liegt der Hintergrund nach saturate(1.6) — gerechnet in sRGB und in linearRGB (der kleinere Wert
   zählt). Der Weichzeichner mittelt nur Punkte des Verlaufs, bleibt also innerhalb der abgetasteten Farben. */
const rgbaZahl = (s) => { const m = s.match(/rgba\((\d+),(\d+),(\d+),([\d.]+)\)/); return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])]; };
const hexZahl = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const zuHex = (c) => `#${c.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0")).join("")}`;
/** vormultipliziert mischen: p = Farbe·Alpha */
const vm = ([r, g, b, a]) => [r * a, g * a, b * a, a];
const mischVm = (x, y, t) => x.map((v, i) => v * (1 - t) + y[i] * t);
const ueberVm = (p, grund) => grund.map((g, k) => p[k] + g * (1 - p[3]));
const SAT = (s) => [[0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s], [0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s],
  [0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s]];
const zuLin = (v) => kanal(v), vonLin = (l) => 255 * (l <= 0.0031308 ? 12.92 * l : 1.055 * l ** (1 / 2.4) - 0.055);
const saturiert = (c, linear) => {
  const x = linear ? c.map(zuLin) : c.map((v) => v / 255);
  const y = SAT(1.6).map((z) => Math.max(0, Math.min(1, z[0] * x[0] + z[1] * x[1] + z[2] * x[2])));
  return linear ? y.map(vonLin) : y.map((v) => v * 255);
};
const STUFEN = Array.from({ length: 11 }, (_, i) => i / 10);
/** alle abgetasteten Farben des Verlaufs über dem Grund (Rückgabe: [Bezeichnung, rgb]) */
function verlaufPunkte(f, v) {
  const [a, b, c] = [v.a, v.b, v.c].map((x) => vm(rgbaZahl(x)));
  const leer = [0, 0, 0, 0];
  const oben = [...STUFEN.map((t) => [`a→b ${t}`, mischVm(a, b, t)]), ...STUFEN.map((t) => [`b→0 ${t}`, mischVm(b, leer, t)])];
  const unten = STUFEN.map((t) => [`c→0 ${t}`, mischVm(c, leer, t)]);
  const g = hexZahl(f.bg), r = [];
  for (const [no, o] of oben) for (const [nu, u] of unten) {
    r.push([`${no} über ${nu}`, ueberVm(o, ueberVm(u, g))]);
    r.push([`${nu} über ${no}`, ueberVm(u, ueberVm(o, g))]);
  }
  return r;
}

describe("W112 Kontrast im Kopf: Verlauf a/b/c vollständig, Glas mit saturate(160%)", () => {
  for (const t of ["hell", "dunkel"]) {
    const f = V4_FARBEN[t];
    const glas = vm(rgbaZahl(V4_GLAS[t].flaeche));
    const punkte = verlaufPunkte(f, V4_VERLAUF[t]);
    const kleinste = (farbe, wie) => punkte.map(([n, p]) => [n, verh(farbe, zuHex(wie(p)))]).reduce((x, y) => (y[1] < x[1] ? y : x));
    for (const [name, farbe] of [["text", f.text], ["dim", f.dim]]) {
      it(`${t}: ${name} auf dem durchsichtigen Kopf (Verlauf a, b, c) >= 4,5:1`, () => {
        const [wo, w] = kleinste(farbe, (p) => p);
        expect(w, `${name}/${t} am Punkt ${wo}: ${w.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
      });
      it(`${t}: ${name} auf dem Glas über dem saturierten Verlauf (sRGB und linearRGB) >= 4,5:1`, () => {
        for (const linear of [false, true]) {
          const [wo, w] = kleinste(farbe, (p) => ueberVm(glas, saturiert(p, linear)));
          expect(w, `${name}/${t}/${linear ? "linear" : "sRGB"} am Punkt ${wo}: ${w.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
        }
      });
    }
  }
  it("Modell rechnet: saturate(1) ist neutral, saturate(1.6) entsättigt nie", () => {
    expect(SAT(1).map((z) => z.map((x) => Math.round(x * 1000) / 1000))).toEqual([[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
    const grau = saturiert([128, 128, 128], false);
    expect(grau.map(Math.round)).toEqual([128, 128, 128]);
  });
});

/* W112 (Opus-Nacharbeit): Bildabgleich-Werkzeug (design/werkzeug/bildabgleich, nur lokal gegen den Wegwerfserver). Die
   Rücksetzung nach einer Situation bricht ab, wenn der Bestand danach nicht gleich dem Stand davor ist (sonst messen die
   folgenden Ansichten auf einem veränderten Bestand); die Seite der Beschäftigten lädt nach der Rücksetzung neu. */
describe("W112 Bildabgleich: Rücksetzung prüft und bricht ab", () => {
  const seite = (antwort) => {
    const p = { __w108Vorher: JSON.stringify({ mandanten: [{ id: "m1" }] }), neu: 0,
      evaluate: async () => antwort, reload: async () => { p.neu += 1; }, waitForSelector: async () => {}, waitForTimeout: async () => {} };
    return p;
  };
  it("gleich:false oder Fehlstatus → Abbruch (Fehler), gleich:true → Ergebnis", async () => {
    const { situationZurueck } = await import("../design/werkzeug/bildabgleich/seed.mjs");
    const log = console.log; console.log = () => {};
    try {
      await expect(situationZurueck(seite({ status: 200, gleich: false }))).rejects.toThrow(/nicht zurückgesetzt/);
      await expect(situationZurueck(seite({ status: 409, gleich: true }))).rejects.toThrow(/nicht zurückgesetzt/);
      const ok = seite({ status: 200, gleich: true });
      await expect(situationZurueck(ok)).resolves.toEqual({ status: 200, gleich: true });
      expect(ok.neu).toBe(1);
    } finally { console.log = log; }
  });
  it("messen.pw.mjs: nach der Rücksetzung lädt auch die Seite der Beschäftigten neu", async () => {
    const { readFileSync } = await import("node:fs");
    const q = readFileSync(new URL("../design/werkzeug/bildabgleich/messen.pw.mjs", import.meta.url), "utf8");
    expect(q).toMatch(/e\.zurueck = await situationZurueck\(leitung\.pages\(\)\[0\]\);[\s\S]{0,300}await page\.reload\(\);\s*await page\.waitForSelector\("\.m-tabs"/);
  });
});
