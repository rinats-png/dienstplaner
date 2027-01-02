/* ==========================================================================
   CR-04-LOGIN-FIX — Regressionstest für Ausrichtung & Trennlinie der
   Anmeldeseite (cr04-vis-befunde.json Befund 4 [MITTEL]).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");

describe("CR-04-LOGIN-FIX: Einstieg zentriert und ohne doppelten Trennstrich", () => {
  it("main.jsx behält das 680-px-<main> und richtet schmale Einstiegszustände über .c15-einstieg-schmal mittig aus", () => {
    const main = lies("src/main.jsx");
    expect(main).toContain('<main style={{ width: "min(680px, 100%)", margin: "0 auto" }}>');
    expect(main).toContain("const schmalEinstieg = verifizieren || kontoZuerst;");
    expect(main).toContain('<div className={schmalEinstieg ? "c15-einstieg-schmal" : "c16-einstieg-fluss"}>');
    expect(main).toContain('<div className="v4-karte c16-einstieg-karte" style={GLAS_KARTE}>');
  });

  it("crystal.css definiert .c15-einstieg-schmal mit 430-px-Achse und box-sizing: border-box ohne Farbliterale", () => {
    const css = lies("src/crystal15/crystal.css");
    const block = css.slice(css.indexOf(".c15-einstieg-schmal {"));
    expect(block).toContain("width: min(430px, 100%);");
    expect(block).toContain("margin: 0 auto;");
    expect(block).toContain(".c15-einstieg-schmal > .v4-karte,");
    expect(block).toContain(".c15-einstieg-schmal > [data-verifizieren],");
    expect(block).toContain(".c15-einstieg-schmal > [data-zuruecksetzen] {");
    expect(block).toContain("box-sizing: border-box;");
    expect(block.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|color-mix)\(/);
  });

  it("Betreiberkonsole-Einstieg hat keinen eigenen borderTop mehr; nur RechtLeiste behält die eine Fußzeilen-Trennlinie", () => {
    const main = lies("src/main.jsx");
    const betreiberBlock = main.match(
      /\{!begruessung && !verifizieren && !betreiber && \(\s*<div className="c16-betreiber-wrap">([\s\S]*?)<\/div>\)\}/,
    );
    expect(betreiberBlock).not.toBeNull();
    expect(betreiberBlock[1]).not.toContain("borderTop");
    expect(main).toContain(".c16-betreiber-wrap{max-width:430px;margin:6px auto 0;text-align:center;}");
    expect(main).toContain(
      "<RechtLeiste onOeffnen={setRecht} style={{ marginTop: 28, paddingTop: 18,\n      borderTop: `1px solid ${C.line}` }} />",
    );
  });

  it("Auth-, 2FA- und Sitzungsende-Anbindung in main.jsx bleibt unverändert", () => {
    const main = lies("src/main.jsx");
    for (const marker of [
      "{...CODEFELD}",
      "<ZweifaktorFeld wert={zfCode} setWert={setZfCode} senden={senden} F={C} />",
      "<ZugangZweifaktor key={zfVerlust} F={C}",
      "const lage = anmeldeFaktorLage(e);",
      "SP.anmelden(code.trim().toUpperCase(), merken, zfNoetig ? zfCode.trim() : undefined)",
      "verlustHalter.leeren();",
    ]) {
      expect(main, marker).toContain(marker);
    }
  });
});
