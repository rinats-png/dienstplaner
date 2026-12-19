/* ==========================================================================
   W158 Oberflächenvergleich: Ansichtenliste aus dem heutigen Quelltext (Koordinator 05.12.2026).
   `npm run pruefung:vergleich` suchte `const BEREICHE` in src/App.jsx. Seit WP-39 (f6ef7f2c, 2026-11-09) steht es in
   src/app/navigation.js, also brach das Skript ab. Es hängt bewusst nicht in `npm run pruefung` und nicht in der CI,
   weil es einen Browser braucht, deshalb fiel das nicht auf. Diese Prüfung hält den Teil ohne Browser in der
   Sammelprüfung.
   Gegenproben, damit die Prüfung nicht entschärft ist: Fehlt ein Block, ein Bereich oder die Zuordnung einer Ansicht,
   wird es rot.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { ansichtenAusQuelltext, ansichtenLesen, fehltGegenBasis } from "./vergleich-quelltext.mjs";
import { BEREICHE, NAV_BETREIBER } from "../src/app/navigation.js";

const wurzel = new URL("..", import.meta.url).pathname;
const navigation = readFileSync(new URL("../src/app/navigation.js", import.meta.url), "utf8");
const mobil = readFileSync(new URL("../src/ansichten/mobil.jsx", import.meta.url), "utf8");
/* W197 (F33): geprüft wird die aktive Basis; die alte bleibt als Datei erhalten (w197-basis-neu.test.js). */
const basis = JSON.parse(readFileSync(new URL("./basis/vergleich-2026-12-05.json", import.meta.url), "utf8"));
const einmal = (q, alt, neu) => { expect(q.split(alt).length - 1, alt).toBe(1); return q.replace(alt, neu); };
/* Den Bereich „Team“ samt Ansichten herausnehmen (wie ein verlorener Bereich). */
const ohneTeam = () => {
  const a = navigation.indexOf('  { id: "team", label: "Team", views: [');
  const b = navigation.indexOf("\n  ]},", a) + "\n  ]},".length;
  expect(a).toBeGreaterThan(0);
  return navigation.slice(0, a) + navigation.slice(b + 1);
};

describe("W158 vergleich.mjs liest die Ansichten aus navigation.js und mobil.jsx", () => {
  it("liest alle Bereiche, Ansichten, Betreiber- und Telefonreiter so, wie die Anwendung sie hat", () => {
    const ans = ansichtenLesen(wurzel);
    expect(ans.kunde.map(([id]) => id)).toEqual(BEREICHE.flatMap((b) => b.views.map((v) => v[0])));
    expect(ans.betreiber.map(([id]) => id)).toEqual(NAV_BETREIBER.map(([id]) => id));
    expect(ans.tabs.map(([id]) => id)).toEqual(["heute", "plan", "anliegen", "mehr"]);
    expect(ans.bereiche.filter((b) => b !== "Betreiberkonsole")).toEqual(BEREICHE.map((b) => b.label));
    for (const b of BEREICHE) for (const [id] of b.views) expect(ans.bereichVon[id], id).toBe(b.label);
  });

  it("jede Ansicht der Basis steht noch im Quelltext", () => {
    expect(fehltGegenBasis(ansichtenLesen(wurzel), basis)).toEqual([]);
  });

  it("Gegenprobe: fehlt BEREICHE, NAV_BETREIBER oder M_TABS, wird es rot", () => {
    expect(() => ansichtenAusQuelltext({ navigation: einmal(navigation, "export const BEREICHE = [", "export const GEBIETE = ["), mobil }))
      .toThrow(/Im Quelltext fehlt export const BEREICHE/);
    expect(() => ansichtenAusQuelltext({ navigation: einmal(navigation, "export const NAV_BETREIBER = [", "export const NAV_B = ["), mobil }))
      .toThrow(/Im Quelltext fehlt export const NAV_BETREIBER/);
    expect(() => ansichtenAusQuelltext({ navigation, mobil: einmal(mobil, "export const M_TABS = [", "export const TABS = [") }))
      .toThrow(/Im Quelltext fehlt export const M_TABS/);
  });

  it("Gegenprobe: fehlt ein ganzer Bereich, meldet der Abgleich gegen die Basis seine Ansichten", () => {
    const ans = ansichtenAusQuelltext({ navigation: ohneTeam(), mobil });
    expect(ans.bereiche).not.toContain("Team");
    const fehlt = fehltGegenBasis(ans, basis);
    for (const id of ["personal", "quals", "nachweise", "kompetenzen", "einarbeitung"]) {
      expect(fehlt).toContain(`leitung: ${id}`);
      expect(fehlt).toContain(`betriebsrat: ${id}`);
    }
  });

  it("Gegenprobe: ein Bereich, der nicht lesbar ist, oder eine Ansicht ohne Bereich wird rot", () => {
    expect(() => ansichtenAusQuelltext({ navigation: einmal(navigation, '\n  ]},\n  { id: "team"', '\n   ]},\n  { id: "team"'), mobil }))
      .toThrow(/Bereiche im Quelltext nicht vollständig lesbar/);
    expect(() => ansichtenAusQuelltext({ navigation: einmal(navigation, 'export const NAV_KUNDE', '["verwaist", "Verwaist", null];\nexport const NAV_KUNDE'), mobil }))
      .toThrow(/Ansicht ohne Bereich: verwaist/);
  });
});
