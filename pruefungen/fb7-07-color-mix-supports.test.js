/* ==========================================================================
   FB7-07 — Regressionstest: color-mix() in src/app/rahmen-stil.js steht
   hinter einem gültigen @supports-Wächter mit deckendem Fallback für
   Browser ohne color-mix() (z. B. Safari < 16.2).
   Crystal-1.5-Farben (Soft Apricot & Midnight Amber) bleiben unverändert.
   Verdrahtet in package.json → pruefung:crystal-designsystem.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rahmenStil } from "../src/app/rahmen-stil.js";
import { gestaltStil } from "../src/gestalt/stil.js";
import { uebersichtStil } from "../src/komponenten/uebersichten-stil.js";
import { V4_FARBEN, V4_GLAS } from "../src/v4/tokens.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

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

  expect(stapel, "unausgeglichene geschweifte Klammern im CSS").toHaveLength(0);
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

function pruefeAlleColorMixGeschuetzt(bereinigt, colorMixWaechter, erwarteteWaechter, mindestTreffer) {
  expect(colorMixWaechter).toHaveLength(erwarteteWaechter);
  const treffer = [...bereinigt.matchAll(/color-mix\(/g)];
  expect(treffer.length).toBeGreaterThanOrEqual(mindestTreffer);
  for (const m of treffer) {
    const geschuetzt = colorMixWaechter.some((b) => m.index >= b.start && m.index < b.ende);
    const imEigenenKopf = colorMixWaechter.some((b) => m.index >= b.kopfStart && m.index < b.start);
    expect(geschuetzt || imEigenenKopf, `ungeschütztes color-mix() bei Zeichen ${m.index}`).toBe(true);
  }
  expect(bereinigt).not.toMatch(/@supports\s*\(\s*color-mix\(/i);
}

describe("FC-P2-COLORMIX-REST: color-mix()-@supports-Wächter in gestalt/stil.js und uebersichten-stil.js", () => {
  it("jedes color-mix() in gestaltStil() steht innerhalb von @supports mit deckendem Signalrand-Fallback davor", () => {
    const { bereinigt, bloecke } = extrahiereSupportsBloecke(gestaltStil());
    const waechter = bloecke.filter((b) => b.kopf === COLOR_MIX_GUARD);
    pruefeAlleColorMixGeschuetzt(bereinigt, waechter, 2, 5);

    const paare = [
      [".kachel.hervor-warn{border-color:var(--v4-warn);}", ".kachel.hervor-warn{border-color:color-mix("],
      [".kachel.hervor-danger{border-color:var(--v4-danger);}", ".kachel.hervor-danger{border-color:color-mix("],
      [".schichtkarte.luecke{border-color:var(--v4-danger);}", ".schichtkarte.luecke{border-color:color-mix("],
    ];
    for (const [fb, cm] of paare) {
      const iFb = bereinigt.indexOf(fb);
      const iCm = bereinigt.indexOf(cm);
      expect(iFb, `Fallback fehlt: ${fb}`).toBeGreaterThan(-1);
      expect(iCm, `color-mix()-Regel fehlt: ${cm}`).toBeGreaterThan(iFb);
      expect(waechter.some((b) => iFb >= b.start && iFb < b.ende), `Fallback darf nicht im Wächter stehen: ${fb}`).toBe(false);
    }
    const rohStil = ohneKommentare(readFileSync(path.join(WURZEL, "src/gestalt/stil.js"), "utf8"));
    expect(rohStil).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  });

  it("jedes color-mix() in uebersichtStil() steht innerhalb von @supports mit deckendem Token-Fallback davor", () => {
    const { bereinigt, bloecke } = extrahiereSupportsBloecke(uebersichtStil());
    const waechter = bloecke.filter((b) => b.kopf === COLOR_MIX_GUARD);
    pruefeAlleColorMixGeschuetzt(bereinigt, waechter, 2, 6);

    const bandFb = bereinigt.indexOf("background:var(--st-kachel); box-shadow:inset 0 0 0 1px var(--f);");
    const bandCm = bereinigt.indexOf(".uv-za-band{background:color-mix(");
    const weiterFb = bereinigt.indexOf(".uv-za-band.weiter{background:var(--st-kachel); border:1px dashed var(--f); box-shadow:none;}");
    const weiterCm = bereinigt.indexOf(".uv-za-band.weiter{background:color-mix(");
    const rotRegel = bereinigt.indexOf(".uv-za-band.rot{");
    const pwFb = bereinigt.indexOf(".uv-pw-dienst{padding:6px 12px; border-radius:var(--v4-r-pille); font-size:13px; font-weight:650;\n  background:var(--st-still);}");
    const pwCm = bereinigt.indexOf(".uv-pw-dienst{background:color-mix(");

    for (const [label, iFb, iCm] of [
      [".uv-za-band", bandFb, bandCm],
      [".uv-za-band.weiter", weiterFb, weiterCm],
      [".uv-pw-dienst", pwFb, pwCm],
    ]) {
      expect(iFb, `Fallback fehlt: ${label}`).toBeGreaterThan(-1);
      expect(iCm, `color-mix()-Regel fehlt: ${label}`).toBeGreaterThan(iFb);
      expect(waechter.some((b) => iFb >= b.start && iFb < b.ende), `Fallback darf nicht im Wächter stehen: ${label}`).toBe(false);
    }
    expect(rotRegel, ".uv-za-band.rot muss nach .uv-za-band.weiter-@supports stehen (Kaskade)").toBeGreaterThan(weiterCm);
    expect(bereinigt).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  });

  it("zusätzliche Rückfall-Tokens (danger, flaeche, flaecheStill) sind in beiden Crystal-1.5-Varianten deckend", () => {
    for (const variante of ["hell", "dunkel"]) {
      expect(V4_FARBEN[variante].danger, `${variante}.danger`).toMatch(OPAK_HEX6);
      expect(V4_FARBEN[variante].flaeche, `${variante}.flaeche`).toMatch(OPAK_HEX6);
      expect(V4_FARBEN[variante].flaecheStill, `${variante}.flaecheStill`).toMatch(OPAK_HEX6);
    }
  });
});
