/* W29-B1 (Live-Prüfung 2026-12-03, e2e/live/ablaeufe-2.live.mjs J10): Das Stundenkonto der Beschäftigten (Telefon,
   Anliegen › Mein Stundenkonto) zeigte bei −224,0 h und Grenze ± 40 h „Dein Konto liegt über der vereinbarten Grenze.
   Sprich mit der Planung über Freizeitausgleich.“ Freizeitausgleich baut Plusstunden ab; bei Minusstunden ist der Hinweis
   falsch. Die Grenze gilt in beide Richtungen (± Grenze), der Text muss dem Vorzeichen folgen. */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Kontoblatt } from "../src/ansichten/kontoblatt.jsx";

const m = { einstellungen: { ausgleichGrenze: 40 } };
const verlauf = (werte) => werte.map((kto, i) => ({ kto, label: `M${i + 1}` }));
const blatt = (jetzt, werte) => renderToStaticMarkup(h(Kontoblatt, { m, verlauf: verlauf(werte), jetzt, trend: jetzt - werte[0] }));

describe("W29-B1 Kontoblatt: Hinweis folgt dem Vorzeichen", () => {
  it("Minusstunden jenseits der Grenze: kein Freizeitausgleich, sondern Hinweis auf Minusstunden", () => {
    const x = blatt(-224, [-40, -120, -224]);
    expect(x).not.toContain("über der vereinbarten Grenze");
    expect(x).not.toContain("Freizeitausgleich");
    expect(x).toContain("unter der vereinbarten Grenze");
    expect(x).toContain("Minusstunden");
  });

  it("Plusstunden jenseits der Grenze: Freizeitausgleich wie bisher", () => {
    const x = blatt(60, [10, 30, 60]);
    expect(x).toContain("Dein Konto liegt über der vereinbarten Grenze. Sprich mit der Planung über Freizeitausgleich.");
    expect(x).not.toContain("Minusstunden");
  });

  it("innerhalb der Grenze (auch genau auf ihr): kein Hinweis", () => {
    for (const j of [-40, 0, 40]) {
      const x = blatt(j, [0, j]);
      expect(x, String(j)).not.toContain("vereinbarten Grenze");
    }
  });
});
