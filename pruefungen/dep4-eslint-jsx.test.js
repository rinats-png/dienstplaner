/* DEP-4 (ESLint 10): eslint-plugin-react ist entfallen. Seine beiden benutzten Regeln (jsx-uses-vars, jsx-no-undef) leisten seit
   ESLint 10 die Kernregeln selbst, weil ESLint Verweise aus JSX verfolgt. Diese Prüfung hält das mit der Projektkonfiguration fest:
   Ein fehlender Import im JSX ist ein Fehler, ein nur im JSX benutzter Import gilt als benutzt, die beiden Hook-Regeln bleiben. */
import { describe, it, expect } from "vitest";
import { ESLint } from "eslint";

const eslint = new ESLint({ cwd: new URL("..", import.meta.url).pathname });
const pruefe = async (code) => (await eslint.lintText(code, { filePath: "src/dep4-probe.jsx" }))[0].messages
  .map((m) => `${m.severity === 2 ? "Fehler" : "Warnung"} ${m.ruleId}: ${m.message}`);

describe("DEP-4: JSX-Prüfungen unter ESLint 10", () => {
  it("fehlende Komponente im JSX ist ein Fehler, auch als Elementname mit Punkt", async () => {
    const funde = await pruefe("export const A = () => <div><Fehlt /><Auch.Teil /></div>;\n");
    expect(funde.filter((f) => f.startsWith("Fehler no-undef"))).toHaveLength(2);
  }, 30000);

  it("nur im JSX benutzte Bezeichner gelten als benutzt, ungenutzte nicht", async () => {
    const funde = await pruefe('import { Karte, Liste, Ungenutzt } from "./x.js";\nexport const A = () => <Karte><Liste.Zeile /></Karte>;\n');
    expect(funde).toHaveLength(1);
    expect(funde[0]).toMatch(/^Warnung no-unused-vars: 'Ungenutzt'/);
  }, 30000);

  it("die Hook-Regeln gelten unverändert: rules-of-hooks als Fehler, exhaustive-deps als Warnung", async () => {
    const funde = await pruefe('import { useEffect, useState } from "react";\n'
      + "export function A({ an, wert }) {\n  if (an) useState(0);\n  useEffect(() => { document.title = wert; }, []);\n  return null;\n}\n");
    expect(funde.some((f) => f.startsWith("Fehler react-hooks/rules-of-hooks"))).toBe(true);
    expect(funde.some((f) => f.startsWith("Warnung react-hooks/exhaustive-deps"))).toBe(true);
  }, 30000);
});
