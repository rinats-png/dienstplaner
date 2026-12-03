/* ==========================================================================
   W7 (2026-12-03, Modulprüfung Ende zu Ende): Branchenmodule in der V4-Gestalt

   Befund W7-2 (lokal gegen server.mjs, Hell/Dunkel, 1440 und 390 px; Vergleich mit design/referenz/ansichten, 37_Betrieb und 28_Betriebsmittel):
   Die Masken der Branchenmodule (Betrieb → Branchenmodule; Branchenmodule der Beschäftigten und der Schichtverantwortung) zeigten
   unformatierte Systemsteuerelemente — graue Systemknöpfe in Systemschrift, Eingaben und Auswahlfelder im Browserstil — und Rahmen in
   der Textfarbe (currentColor: im Dunkeln weiße Linien). Alle übrigen Bereiche nutzen Kacheln, Pillenknöpfe und Felder der V4-Tokens.
   Ursache: Die Moduldateien setzen keine Klassen der App (.btn, .inp, .karte) und sind byte-gepinnt (v4-3b-branchenmodule).
   Behebung ohne Eingriff in die gepinnten Dateien: eine Stilschicht nur für die Region „Branchenmodule“ (src/module/stil.js), die
   ausschließlich var(--v4-…) nutzt (keine eigenen Farben, keine eigenen Radien), eingehängt beim Laden der Einhängepunkte (index.js).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MODUL_STIL, MODUL_STIL_ID, modulStilEinhaengen } from "../src/module/stil.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8");
const BEREICH = 'html[data-v4-app] section[aria-label="Branchenmodule"]';
const ohneKommentare = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
/** Die Regeln (Selektor, Block) der Stilschicht. */
const regeln = () => [...ohneKommentare(MODUL_STIL).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), block: m[2] }));

describe("W7-2: Stilschicht der Branchenmodule", () => {
  it("jede Regel gilt nur in der Region „Branchenmodule“ der Anwendung", () => {
    const r = regeln();
    expect(r.length).toBeGreaterThanOrEqual(6);
    /* Komma nur auf oberster Ebene trennt Selektoren (nicht innerhalb von :is(…)). */
    const teile = (sel) => { const aus = [""]; let tiefe = 0; for (const z of sel) { if (z === "(") tiefe++; if (z === ")") tiefe--; if (z === "," && !tiefe) aus.push(""); else aus[aus.length - 1] += z; } return aus; };
    for (const { sel } of r) for (const teil of teile(sel)) expect(teil.trim().startsWith(BEREICH), teil).toBe(true);
  });
  it("Farben, Radien, Schatten und Abstände nur aus V4-Tokens; keine Farbliterale", () => {
    const css = ohneKommentare(MODUL_STIL);
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/\b(rgb|rgba|hsl|hsla|oklch|color-mix)\(/i);
    expect(css).not.toMatch(/:\s*(white|black|gray|grey|red|blue|green)\b/i);
    for (const { block } of regeln()) for (const d of block.split(";").map((x) => x.trim()).filter(Boolean)) {
      const [eig, ...rest] = d.split(":"); const wert = rest.join(":").trim();
      if (/^(color|background|background-color|border-color|outline-color|box-shadow|border-radius|padding|gap|min-height|font-size)$/.test(eig.trim()))
        expect(wert.replace(/\s*!important$/, ""), d).toMatch(/^((var\(--v4-[a-z0-9-]+\)|0)( (var\(--v4-[a-z0-9-]+\)|0))*|inherit|transparent|none)$/);
      if (eig.trim() === "border") expect(wert, d).toMatch(/^1px solid var\(--v4-(line|steuer)\)$/);
    }
  });
  it("trägt Kachel, Knopf, Feld und Rahmen der Moduloberflächen", () => {
    const css = ohneKommentare(MODUL_STIL);
    expect(css).toContain(`${BEREICH}{`);
    expect(css).toMatch(/button:not\(\[class\]\)\{[^}]*border-radius:var\(--v4-r-pille\)/);
    expect(css).toMatch(/select[^{]*\{[^}]*border:1px solid var\(--v4-steuer\)/);
    expect(css).toMatch(/\[style\*="border-radius: var\(--v4-r-klein\)"\]\{[^}]*border-color:var\(--v4-line\) !important/);
    expect(css).toMatch(/:disabled\{[^}]*color:var\(--v4-aus\)/);
  });
  it("wird genau einmal eingehängt; ohne Dokument nichts", () => {
    const angehaengt = [];
    const doc = { getElementById: (id) => angehaengt.find((e) => e.id === id) || null, createElement: () => ({ id: "", textContent: "" }),
      head: { appendChild: (e) => angehaengt.push(e) } };
    modulStilEinhaengen(doc); modulStilEinhaengen(doc);
    expect(angehaengt).toHaveLength(1);
    expect(angehaengt[0].id).toBe(MODUL_STIL_ID);
    expect(angehaengt[0].textContent).toBe(MODUL_STIL);
    expect(() => modulStilEinhaengen(undefined)).not.toThrow();
  });
  it("index.js hängt die Schicht beim Laden ein (kern.jsx und arbeitsplatz.js laden index.js)", () => {
    const idx = lies("src/module/index.js");
    expect(idx).toMatch(/import \{ modulStilEinhaengen \} from "\.\/stil\.js";/);
    expect(idx).toMatch(/modulStilEinhaengen\(typeof document === "undefined" \? undefined : document\);/);
    expect(lies("src/module/kern.jsx")).toMatch(/from "\.\/index\.js"/);
    expect(lies("src/module/arbeitsplatz.js")).toMatch(/from "\.\/index\.js"/);
  });
});
