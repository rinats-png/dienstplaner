/* ==========================================================================
   W120: Raten von Zugangscodes im ungünstigsten Fall

   Die gewichtete Lastbremse `anmelden-code` greift erst nach einem GÜLTIGEN Code und bremst kein Raten. Geraten wird
   gegen die Bremse `anmelden` (je Herkunft, genau gezählt seit W118), die Sperrversuche (SPERRVERSUCHE) und die
   Gesamtgrenze. Diese Prüfung rechnet die Obergrenzen aus den Konstanten nach und verlangt, dass SICHERHEIT.md
   dieselben Zahlen nennt. Ändert sich eine Grenze, wird sie rot, und die Analyse muss neu gerechnet werden.

   Aufruf: npx vitest run pruefungen/w120-code-raten.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");
let S;

beforeAll(async () => {
  process.env.CENTRIC_PFEFFER = process.env.CENTRIC_PFEFFER || "pfeffer-nur-zum-pruefen-0123456789";
  S = await import("../server/lib/schutz.mjs");
});

/** Beginn jedes Sperrzyklus je Herkunft (Sekunden), solange er vor `bis` liegt: steigende Sperre ab GRENZEN.anmelden. */
function zyklen(bis) {
  const g = S.GRENZEN.anmelden;
  const starts = [];
  let t = 0, stufe = 0;
  while (t < bis) {
    starts.push(t);
    t += Math.min(g.max, g.sperre * 2 ** stufe);
    stufe++;
  }
  return starts;
}

const jeSperre = () => S.GRENZEN.anmelden.versuche + S.SPERRVERSUCHE.herkunft.versuche;

describe("Obergrenzen aus den Konstanten", () => {
  it("je Herkunft: 16 Rateversuche je Sperre, 64 in der ersten Stunde, danach 8 je Stunde", () => {
    expect(jeSperre()).toBe(16);
    expect(zyklen(3600).length * jeSperre()).toBe(64);
    expect(jeSperre() / (S.GRENZEN.anmelden.max / 3600)).toBe(8);
  });

  it("im ganzen Dienst: 400 Fehlversuche und 1200 Sperrversuche je 5 min, zusammen 19200 je Stunde", () => {
    const fehl = S.WEITERE.anmelden.gesamt, sperr = S.SPERRVERSUCHE.gesamt;
    expect([fehl.versuche, fehl.fenster, sperr.versuche, sperr.fenster]).toEqual([400, 300, 1200, 300]);
    expect((3600 / fehl.fenster) * fehl.versuche + (3600 / sperr.fenster) * sperr.versuche).toBe(19200);
  });

  it("Lastbremse anmelden-code: erst nach einem gültigen Code (bremst kein Raten)", () => {
    const q = lies("server/funktionen/daten.mjs");
    const code = q.indexOf('lastbremse("anmelden-code", kennungCode(fund.schluessel))');
    const bremse = q.indexOf('bremse("anmelden", k,');
    expect(code).toBeGreaterThan(0);
    expect(bremse).toBeGreaterThan(0);
    expect(code).toBeGreaterThan(bremse);
    expect(S.GRENZEN["anmelden-code"]).toMatchObject({ versuche: 20, fenster: 300 });
  });
});

describe("SICHERHEIT.md nennt dieselben Zahlen", () => {
  it("Abschnitt „Raten von Zugangscodes im ungünstigsten Fall“", () => {
    const d = lies("SICHERHEIT.md");
    const i = d.indexOf("Raten von Zugangscodes im ungünstigsten Fall");
    expect(i, "Abschnitt fehlt").toBeGreaterThan(0);
    const abschnitt = d.slice(i, i + 2500).replace(/\s+/g, " ");
    for (const satz of ["höchstens 16 Rateversuche je Sperre", "höchstens 64 in der ersten Stunde", "danach 8 je Stunde",
      "400 Fehlversuche je 5 min", "1200 Sperrversuche je 5 min", "höchstens 19 200 Rateversuche je Stunde",
      "`anmelden-code` (20 je 5 min)"])
      expect(abschnitt, satz).toContain(satz);
  });

  it("Erwartete Treffer im Jahr je gültigem Code: 19 200 · 8760 / 26^12 ≈ 1,8 · 10^-9", () => {
    const treffer = (19200 * 8760) / 26 ** 12;
    expect(treffer).toBeGreaterThan(1.7e-9);
    expect(treffer).toBeLessThan(1.8e-9);
    expect(lies("SICHERHEIT.md").replace(/\s+/g, " ")).toContain("etwa 1,8 · 10⁻⁹ je gültigem Code");
  });
});
