/* ==========================================================================
   MODUL-ZUGRIFF NACH ZUGANGSROLLE (Befund M-UI-2, Rollenmatrix Review-C-2)

   In der App trägt sitz.rolle für jede Betriebssitzung „kunde“; die Rolle des Zugangs steht in sitz.zugangRolle.
   Die Moduloberflächen müssen nach der Zugangsrolle entscheiden (wie der Server), nicht nach sitz.rolle und nie nach der
   Rollenangabe der Person. Keine Befugnis über das Rollenmodell hinaus: die Abbildungen (wachbuchZugriffFuer,
   berichtZugriffFuer, postenSchreibenFuer, bereichSchreibenFuer, protokollArchivFuer) sind unverändert; der Server entscheidet weiter.
   Rein deterministisch. Aufruf: npx vitest run pruefungen/modul-zugriff-zugangsrolle.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { modulKontext, sitzungsRolle } from "../src/module/zugriff.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (p) => readFileSync(path.join(WURZEL, p), "utf8");

/* Form der App (src/App.jsx): rolle immer „kunde“, Zugangsrolle in zugangRolle, Personenrolle absichtlich abweichend. */
const app = (zugangRolle, personRolle = "mitarbeiter") =>
  ({ rolle: "kunde", zugangRolle, mandant: { personen: [] }, person: { id: "x", rolle: personRolle, bereich: "e1" } });

const gesperrt = { wachbuchZugriff: "keiner", berichtZugriff: "keiner", postenSchreiben: false, postenWechsel: false, bereichSchreiben: null, protokollArchiv: false };
/* Erwartung je Zugangsrolle, abgeleitet aus zugriff.js und WACHBUCH_ZUGRIFF (modul-wachbuch.mjs). */
const MATRIX = {
  leitung:     { wachbuchZugriff: "voll",    berichtZugriff: "voll",   postenSchreiben: true,  postenWechsel: true,  bereichSchreiben: "voll",    protokollArchiv: true },
  planer:      { wachbuchZugriff: "voll",    berichtZugriff: "voll",   postenSchreiben: true,  postenWechsel: true,  bereichSchreiben: "voll",    protokollArchiv: false },
  subplaner:   { wachbuchZugriff: "einheit", berichtZugriff: "keiner", postenSchreiben: false, postenWechsel: false, bereichSchreiben: "einheit", protokollArchiv: false },
  mitarbeiter: { wachbuchZugriff: "eigene",  berichtZugriff: "keiner", postenSchreiben: false, postenWechsel: false, bereichSchreiben: null,      protokollArchiv: false },
  betriebsrat: { ...gesperrt },
};
const sicht = (k) => ({ wachbuchZugriff: k.wachbuchZugriff, berichtZugriff: k.berichtZugriff, postenSchreiben: k.postenSchreiben,
  postenWechsel: k.postenWechsel, bereichSchreiben: k.bereichSchreiben, protokollArchiv: k.protokollArchiv });

describe("Rollenmatrix der Moduloberflächen nach Zugangsrolle", () => {
  for (const [rolle, erwartet] of Object.entries(MATRIX)) {
    it(`${rolle}: Zugangsrolle gilt, die Personenrolle „leitung“ zählt nicht`, () => {
      expect(sitzungsRolle(app(rolle))).toBe(rolle);
      expect(sicht(modulKontext({ sitz: app(rolle) }))).toEqual(erwartet);
      expect(sicht(modulKontext({ sitz: app(rolle, "leitung") }))).toEqual(erwartet);
    });
  }
  it("Demo-Sitzung: kein Postenwechsel, sonst unverändert", () => {
    const k = modulKontext({ sitz: { ...app("leitung"), demo: true } });
    expect(k.postenSchreiben).toBe(true);
    expect(k.postenWechsel).toBe(false);
  });
  it("Altrolle „kunde“, Betreiber, fehlende und unbekannte Rolle bleiben gesperrt (fail closed)", () => {
    const faelle = [app("kunde"), app(null), app(""), app("gast"), app("Leitung"), { rolle: "betreiber" }, { rolle: "kunde" }, { rolle: "kunde", zugangRolle: 7 },
      { rolle: 5 }, {}, null, undefined];
    for (const s of faelle) expect(sicht(modulKontext({ sitz: s })), JSON.stringify(s)).toEqual(gesperrt);
  });
  it("Personenrolle allein gibt nie Zugriff", () => {
    for (const r of ["leitung", "planer", "subplaner"]) {
      const s = { rolle: "kunde", mandant: {}, person: { id: "x", rolle: r } };
      expect(sicht(modulKontext({ sitz: s })), r).toEqual(gesperrt);
    }
  });
  it("ohne Zugangsrolle gilt sitz.rolle (Betreiber, Prüfungen)", () => {
    expect(sitzungsRolle({ rolle: "leitung" })).toBe("leitung");
    expect(sitzungsRolle({ rolle: "kunde", zugangRolle: "planer" })).toBe("planer");
  });
  it("Mutationsprobe: das frühere Lesen von sitz.rolle hätte der Leitung der App nichts gegeben", () => {
    const alt = (sitz) => (sitz && typeof sitz.rolle === "string" ? sitz.rolle : null);
    expect(alt(app("leitung"))).toBe("kunde");
  });
  it("Quellen: modulKontext und Objektbericht-Dienstzeit nehmen sitzungsRolle, nicht sitz.rolle", () => {
    for (const p of ["src/module/zugriff.js", "src/module/dienstzeit.js"]) {
      expect(lies(p), p).not.toMatch(/const rolle = sitz && typeof sitz\.rolle === "string"/);
    }
    expect(lies("src/module/zugriff.js")).toContain("const rolle = sitzungsRolle(sitz);");
    expect(lies("src/module/dienstzeit.js")).toContain("const rolle = sitzungsRolle(sitz);");
  });
});
