/* W3 (Navigationsinventur 2026-12-03): Jeder Navigationseintrag hat eine Darstellung in src/App.jsx, jede Darstellung einen
   Navigationseintrag, und jedes Sprungziel der Schnellsuche (BEFEHLE, „ganze Sätze“) ist eine Ansicht der Navigation.
   Befund: „Prüfung öffnen“ sprang auf „pruefung“ — die Ansicht heißt „pruef“; App.jsx fiel still auf die erste Ansicht zurück. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { BEREICHE, NAV_BETREIBER, NAV_KUNDE } from "../src/app/navigation.js";
import { BEFEHLE } from "../src/lib/fachlogik.js";

const APP = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
const gerendert = new Set([...APP.matchAll(/aktiveView === "([a-z]+)"/g)].map((m) => m[1]));
const kunde = new Set(NAV_KUNDE.map(([id]) => id));
const alle = new Set([...NAV_BETREIBER.map(([id]) => id), ...kunde]);

describe("Navigation und Sprungziele", () => {
  it("jeder Navigationseintrag wird in App.jsx dargestellt", () => {
    expect([...alle].filter((id) => !gerendert.has(id))).toEqual([]);
  });
  it("jede Darstellung in App.jsx hat einen Navigationseintrag", () => {
    expect([...gerendert].filter((id) => !alle.has(id))).toEqual([]);
  });
  it("Ansichten sind eindeutig (kein Eintrag in zwei Bereichen)", () => {
    const ids = BEREICHE.flatMap((b) => b.views.map(([id]) => id));
    expect(ids.length).toBe(new Set(ids).size);
  });
  it("jedes Ziel der Schnellsuche (BEFEHLE) ist eine Ansicht des Betriebs", () => {
    expect(BEFEHLE.filter((b) => !kunde.has(b.ziel)).map((b) => `${b.id} -> ${b.ziel}`)).toEqual([]);
  });
});
