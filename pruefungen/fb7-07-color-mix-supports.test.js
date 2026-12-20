/* ==========================================================================
   FB7-07 — Regressionstest: color-mix() in src/app/rahmen-stil.js steht
   hinter einem gültigen @supports-Wächter mit deckendem Fallback für
   Browser ohne color-mix() (z. B. Safari < 16.2).
   Crystal-1.5-Farben (Soft Apricot & Midnight Amber) bleiben unverändert.
   Verdrahtet in package.json → pruefung:crystal-designsystem.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { rahmenStil } from "../src/app/rahmen-stil.js";
import { V4_FARBEN, V4_GLAS } from "../src/v4/tokens.js";

const ohneKommentare = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** Extrahiert alle offenen At-Rule-Kontexte an jeder Zeichenposition. */
function extrahiereSupportsBloecke(css) {
  const bereinigt = ohneKommentare(css);
  const bloecke = [];
  const stapel = [];
  let kopfStart = 0;

  for (let i = 0; i < bereinigt.length; i += 1) {
    const ch = bereinigt[i];
    if (ch === "{") {
      const kopf = bereinigt.slice(kopfStart, i).trim();
      const istSupports = /^@supports\b/i.test(kopf);
      const eintrag = { kopf, kopfStart, istSupports, start: i + 1, ende: -1 };
      stapel.push(eintrag);
      if (istSupports) bloecke.push(eintrag);
      kopfStart = i + 1;
    } else if (ch === "}") {
      const oben = stapel.pop();
      if (oben) oben.ende = i;
      kopfStart = i + 1;
    } else if (ch === ";") {
      kopfStart = i + 1;
    }
  }

  expect(stapel, "unausgeglichene geschweifte Klammern in rahmenStil()").toHaveLength(0);
  return {
    bereinigt,
    bloecke: bloecke.map((b) => ({
      ...b,
      inhalt: bereinigt.slice(b.start, b.ende),
    })),
  };
}

const COLOR_MIX_GUARD = "@supports (color: color-mix(in srgb, red 50%, blue))";
const OPAK_HEX6 = /^#[0-9a-f]{6}$/i;

describe("FB7-07: color-mix()-@supports-Wächter und deckende Rückfälle in rahmen-stil.js", () => {
  const css = rahmenStil();
  const { bereinigt, bloecke } = extrahiereSupportsBloecke(css);
  const colorMixWaechter = bloecke.filter((b) => b.kopf === COLOR_MIX_GUARD);

  it("jedes color-mix() in rahmenStil() steht innerhalb von @supports (color: color-mix(in srgb, red 50%, blue))", () => {
    expect(colorMixWaechter).toHaveLength(2);
    const treffer = [...bereinigt.matchAll(/color-mix\(/g)];
    expect(treffer.length).toBeGreaterThanOrEqual(5);
    for (const m of treffer) {
      const geschuetzt = colorMixWaechter.some((b) => m.index >= b.start && m.index < b.ende);
      const imEigenenKopf = colorMixWaechter.some((b) => m.index >= b.kopfStart && m.index < b.start);
      expect(geschuetzt || imEigenenKopf, `ungeschütztes color-mix() bei Zeichen ${m.index}`).toBe(true);
    }
    expect(bereinigt).not.toMatch(/@supports\s*\(\s*color-mix\(/i);
  });

  it("Kopfzeile, Statusband und Mobil-Tableisten haben deckende Fallbacks vor dem color-mix()-Override", () => {
    const kopfFallback = ".sw-root:not(.feldmodus) .kopfblock.c15-kopf{background-color:var(--v4-glas-grund); background-image:var(--c15-kopf-flaeche);}";
    const statusFallback = ':root[data-v4-app] .sw-root:not(.feldmodus) [role="status"][style*="background"]{background-color:var(--v4-warn-light) !important;';
    const tabFallback = ".sw-root:not(.feldmodus) .tabbar{background-color:var(--v4-glas-grund);";

    const iKopfFb = bereinigt.indexOf(kopfFallback);
    const iKopfCm = bereinigt.indexOf(".sw-root:not(.feldmodus) .kopfblock.c15-kopf{background-color:color-mix(");
    expect(iKopfFb).toBeGreaterThan(-1);
    expect(iKopfCm).toBeGreaterThan(iKopfFb);

    const iStatusFb = bereinigt.indexOf(statusFallback);
    const iStatusCm = bereinigt.indexOf(':root[data-v4-app] .sw-root:not(.feldmodus) [role="status"][style*="background"]{background-color:transparent !important;');
    expect(iStatusFb).toBeGreaterThan(-1);
    expect(iStatusCm).toBeGreaterThan(iStatusFb);
    expect(bereinigt.slice(iStatusFb, iStatusCm)).toContain("border-color:var(--v4-warn);");
    expect(bereinigt.slice(iStatusFb, iStatusCm)).not.toContain("background-color:transparent");

    const iTabFb = bereinigt.indexOf(tabFallback);
    const iTabCm = bereinigt.indexOf(".sw-root:not(.feldmodus) .tabbar{background-color:transparent;");
    expect(iTabFb).toBeGreaterThan(-1);
    expect(iTabCm).toBeGreaterThan(iTabFb);
    expect(bereinigt.slice(iTabFb, iTabCm)).toContain("background-image:var(--c15-kopf-flaeche);");
    expect(bereinigt.slice(iTabFb, iTabCm)).not.toContain("background-color:transparent");

    for (const pos of [iKopfFb, iStatusFb, iTabFb]) {
      const imWaechter = colorMixWaechter.some((b) => pos >= b.start && pos < b.ende);
      expect(imWaechter, `Fallback bei ${pos} darf nicht im color-mix()-Wächter stehen`).toBe(false);
    }
  });

  it("Rückfall-Tokens beider Crystal-1.5-Varianten (Soft Apricot & Midnight Amber) sind deckende 6-stellige Hex-Farben", () => {
    for (const variante of ["hell", "dunkel"]) {
      expect(V4_GLAS[variante].grund, `${variante}.glasGrund`).toMatch(OPAK_HEX6);
      expect(V4_FARBEN[variante].warnLight, `${variante}.warnLight`).toMatch(OPAK_HEX6);
      expect(V4_FARBEN[variante].warn, `${variante}.warn`).toMatch(OPAK_HEX6);
    }
    expect(bereinigt).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  });
});
