/* ==========================================================================
   W18C-CR-REST-POLISH — Regressionstests für die 11 sicheren, pin-freien
   Crystal-Fixes und die Synchronisation von docs/kennzahlen/design.json
   (Stand 376/34/15/0, Basis 12e8805a9).
   Rein deterministisch: kein Browser, kein Netz, keine Uhr im Prüfwert.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");
const ohneKommentar = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");
const FARB_RE = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix)\s*\(/i;

describe("W18C crystal-formen.css (hin-br-geltung)", () => {
  it("erhöht die Spezifität von .c15f-leer-mulde gegenüber .c15f-einlass", () => {
    const cf = ohneKommentar(lies("src/crystal15/crystal-formen.css"));
    expect(cf).toMatch(/\.c15f-einlass\.c15f-leer-mulde\s*\{\s*display:\s*block;\s*\}/);
    expect(cf).not.toMatch(/(?<!\.c15f-einlass)\.c15f-leer-mulde\s*\{\s*display:\s*block;/);
    expect(FARB_RE.test(cf)).toBe(false);
  });
});

describe("W18C CSS-Block in src/crystal15/crystal.css", () => {
  const crystal = lies("src/crystal15/crystal.css");
  const start = crystal.indexOf("/* === W18C-CR-REST-POLISH === */");
  const block = start > -1 ? ohneKommentar(crystal.slice(start)) : "";

  it("enthält keine Farbliterale, Netzadressen, unzulässige Variablen oder 640-px-Kollisionen", () => {
    expect(start).toBeGreaterThan(-1);
    expect(block.length).toBeGreaterThan(400);
    expect(FARB_RE.test(block)).toBe(false);
    expect(block).not.toMatch(/\burl\s*\(|https?:|@import/i);
    expect(block).not.toMatch(/\b(?:black|white)\b(?!-space)/i);
    expect(block).not.toContain("--v4-ink");
    expect(block).not.toContain("@media (max-width: 640px)");
  });

  it("deckt alle 8 sicheren Crystal-Fixes exakt ab", () => {
    expect(block).toMatch(/:root \.v4-karte \+ div:has\(> button\[aria-expanded\]\)\s*\{[^}]*margin-left:\s*auto;[^}]*margin-right:\s*auto;/);
    expect(block).toMatch(/:root\[data-v4-app\] \.tourleiste div\[style\*="flex-direction: column"\] > button:not\(\.btn\)\s*\{[^}]*border:\s*1px solid var\(--v4-line\) !important;[^}]*border-radius:\s*var\(--v4-r-pille\);[^}]*padding:\s*6px 12px !important;[^}]*min-height:\s*36px;[^}]*text-align:\s*center !important;/);
    expect(block).toMatch(/:root\[data-v4-app\] \.altplan-formular input\[type="file"\]::file-selector-button\s*\{[^}]*border-radius:\s*var\(--v4-r-pille\);[^}]*background-color:\s*var\(--v4-flaeche\);[^}]*color:\s*var\(--v4-text\);/);
    expect(block).toMatch(/:root\[data-v4-app\] section\[aria-label\^="Datenschutz-Ausnahmeweg "\]\s*\{[^}]*border-color:\s*var\(--v4-line\) !important;/);
    expect(block).toMatch(/:root\[data-v4-app\] section\[aria-label\^="Datenschutz-Ausnahmeweg "\] :is\(input:not\(\[type="checkbox"\]\), select\)\s*\{[^}]*border:\s*1px solid var\(--v4-steuer\);/);
    expect(block).toMatch(/:root\[data-v4-app\] section\[aria-label\^="Datenschutz-Ausnahmeweg "\] input\[type="checkbox"\]\s*\{[^}]*accent-color:\s*var\(--v4-accent\);/);
    expect(block).toMatch(/:root\[data-v4-app\] section\[aria-label\^="Datenschutz-Ausnahmeweg "\] button\s*\{[^}]*min-height:\s*36px;[^}]*border-radius:\s*var\(--v4-r-pille\);/);
    expect(block).toMatch(/@media \(min-width: 720px\)\s*\{[\s\S]*:root\[data-v4-app\] section:has\(> div > label > input\[id\^="grenze-"\]\) > div\s*\{[^}]*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\);[^}]*gap:\s*10px 16px !important;/);
    expect(block).toMatch(/input\[id\^="grenze-"\]\s*\{[^}]*border:\s*1px solid var\(--v4-steuer\);[^}]*border-radius:\s*var\(--v4-r-klein\);[^}]*background-color:\s*var\(--v4-flaeche\);[^}]*color:\s*var\(--v4-text\);/);
    expect(block).toMatch(/:root\[data-v4-app\] div:has\(> div > \[role="slider"\]\)\s*\{\s*align-items:\s*start;\s*\}/);
    expect(block).toMatch(/:root\[data-v4-app\] \.th-zurueck\s*\{[^}]*border:\s*1px solid var\(--v4-line\);[^}]*border-radius:\s*var\(--v4-r-pille\);[^}]*padding:\s*0 12px;[^}]*background:\s*var\(--v4-flaeche-still\);/);
    expect(block).toMatch(/:root\[data-v4-app\]:has\(\.tourleiste:not\(\[style\*="display: none"\]\)\) div\[style\*="bottom: 26px"\]\[style\*="z-index: 998"\]\s*\{[^}]*bottom:\s*380px !important;/);
    expect(block).toMatch(/:root\[data-v4-app\]:has\(\.tourleiste\[aria-label\$="eingeklappt"\]:not\(\[style\*="display: none"\]\)\) div\[style\*="bottom: 26px"\]\[style\*="z-index: 998"\]\s*\{[^}]*bottom:\s*104px !important;/);
    expect(block).toMatch(/@media \(max-width: 1024px\)\s*\{[\s\S]*calc\(380px \+ 84px \+ env\(safe-area-inset-bottom\)\) !important;[\s\S]*calc\(176px \+ env\(safe-area-inset-bottom\)\) !important;/);
  });
});

describe("W18C ungepinnte JSX-Fixes", () => {
  it("personalakte.jsx nutzt neutrale Pillen für Springer/Rolle und KpiRow min={190}", () => {
    const pa = lies("src/ansichten/personalakte.jsx");
    expect(pa).toContain("{p.springer && <Pill>Springer</Pill>}");
    expect(pa).toContain("<Pill>{rollenName(m, p.rolle)}</Pill><Pill>{n1(p.wochenstunden)} h/Woche</Pill>");
    expect(pa).not.toContain('tone="violet"');
    expect(pa).toContain("<KpiRow min={190}>");
    expect(pa).not.toContain("<KpiRow min={170}>");
  });

  it("einrichtungszugriff.jsx vermeidet das Waisenwort am Ende des Leertexts", () => {
    const ez = lies("src/ansichten/einrichtungszugriff.jsx");
    expect(ez).toContain("Derzeit liegt keine Anfrage des Betreibers für Ihren Betrieb\\u00a0vor.");
    expect(ez).not.toContain("Derzeit liegt keine Anfrage des Betreibers für Ihren Betrieb vor.");
  });
});

describe("W18C docs/kennzahlen/design.json Synchronisation", () => {
  it("ist einzeilig, ohne Privatpfade und summenkonsistent (376/34/15/0)", () => {
    const raw = lies("docs/kennzahlen/design.json");
    const zeilen = raw.split("\n");
    expect(zeilen[1].startsWith('"stand": {')).toBe(true);
    expect(zeilen[1]).not.toContain(["/home/", "p15/"].join(""));
    const dj = JSON.parse(raw);
    const ue = dj.stand.crystal15Uebergang;
    const cr = ue.cr425Zusammenfassung;
    expect(ue.basis).toBe("12e8805a9 (App #54 / Wave 18C; inkl. W17A/W17B/W17A-MOD/W17C/W17D/W18C-PRECHECK/W18C-CR-RECAP-5)");
    expect(cr.shardCommits["W17D-CR-RECAP"]).toBe("96dc13d61");
    expect(cr.shardCommits["W18C-PRECHECK"]).toBe("f35e58569");
    expect(cr.shardCommits["W18C-CR-RECAP-5"]).toBe("9c1f79b0d");
    expect(cr.befundStatus).toEqual({ abgenommen: 376, offen: 34, nicht_erreichbar: 15, behoben_lokal: 0 });
    expect(cr.offenSchweregradVerteilung).toEqual({ hoch: 0, mittel: 6, niedrig: 26, info: 2, ok: 0 });
    const statusSumme = cr.befundStatus.abgenommen + cr.befundStatus.offen + cr.befundStatus.nicht_erreichbar + cr.befundStatus.behoben_lokal;
    const offenSumme = cr.offenSchweregradVerteilung.hoch + cr.offenSchweregradVerteilung.mittel
      + cr.offenSchweregradVerteilung.niedrig + cr.offenSchweregradVerteilung.info + cr.offenSchweregradVerteilung.ok;
    expect(statusSumme).toBe(425);
    expect(offenSumme).toBe(cr.befundStatus.offen);
    expect(dj.stand.crystal15Hinweis).toContain("376 abgenommen, 34 offen [0 hoch, 6 mittel (alle 6 bewusste WCAG-1.4.11-Fokusring-Tokens), 26 niedrig, 2 info, 0 ok], 0 behoben_lokal, 15 nicht_erreichbar");
    expect(dj.stand.crystal15Hinweis).toContain("W18C-CR-RECAP-5 auf 12e8805a9");
    expect(ue.hinweis).toContain("App #54 @ 12e8805a9");
    expect(ue.hinweis).toContain("376 abgenommen, 34 offen [0 hoch, 6 mittel (alle 6 bewusste WCAG-1.4.11-Fokusring-Tokens), 26 niedrig, 2 info, 0 ok], 0 behoben_lokal, 15 nicht_erreichbar");
  });
});
