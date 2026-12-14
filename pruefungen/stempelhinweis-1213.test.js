/* Stempel, die warten oder abgelehnt sind, stehen auf jeder Ansicht (Rechner und Telefon) — nicht nur an der Stempeluhr. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StempelHinweis, stempelHinweisText } from "../src/ansichten/stempelpuffer.jsx";

const ev = (zustand) => ({ zustand });
const quelle = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");

describe("Hinweis auf wartende und abgelehnte Stempel", () => {
  it("zählt nur Wartendes und Abgelehntes; sonst kein Text", () => {
    expect(stempelHinweisText([])).toBe("");
    expect(stempelHinweisText([ev("bestaetigt")])).toBe("");
    expect(stempelHinweisText([ev("wartet")])).toBe("1 Stempel wartet noch auf das Senden");
    expect(stempelHinweisText([ev("wartet"), ev("wartet"), ev("abgelehnt"), ev("bestaetigt")]))
      .toBe("2 Stempel warten noch auf das Senden · 1 Stempel abgelehnt");
    expect(renderToStaticMarkup(createElement(StempelHinweis))).toBe("");
  });

  it("hängt in beiden Schalen über der Ansicht", () => {
    const app = quelle("src/App.jsx");
    expect(app).toContain("{!istBetreiber && <StempelHinweis />}");
    expect(quelle("src/ansichten/mobil.jsx")).toContain("{hinweise}\n        <StempelHinweis />\n");
  });
});
