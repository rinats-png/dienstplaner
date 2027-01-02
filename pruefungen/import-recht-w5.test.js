/* ==========================================================================
   IMPORT-RECHT AUS EINER QUELLE (W5, Befund aus dem Import-Browsernachweis)

   Die Oberfläche zeigte „Importieren“, wenn die BETRIEBSMATRIX (m.matrix) der
   Rolle staff.edit gab. Der Server entscheidet aber nach der festen Matrix
   (rechte.mjs) und dem vollen Schreibumfang, mit der wirksamen Rolle der
   Person (wirksameRolle) — nur Leitung und Planung. Gibt die Leitung der
   Schichtverantwortung in der Rechtematrix staff.edit, sah sie den Knopf und
   bekam 403; nimmt sie es der Planung weg, verschwand der Knopf, obwohl der
   Server den Import erlaubte.

   Jetzt: eine Regel (server/lib/import-recht.mjs), die der Server-Handler
   (server/funktionen/import.mjs) und die Oberfläche (importErlaubt in
   src/lib/import-recht.js → personal.jsx, import.jsx) beide verwenden. Diese
   Prüfung hält die Regel deckungsgleich mit Matrix und Schreibumfang.
   ========================================================================== */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { darf, schreibumfang, SCHREIBEN_VOLL, BEKANNTE_ROLLEN } from "../server/lib/rechte.mjs";
import { importRolleErlaubt, schichtImportRolleErlaubt, IMPORT_ROLLEN } from "../server/lib/import-recht.mjs";
import { importErlaubt, schichtImportErlaubt } from "../src/lib/import-recht.js";
import { MATRIX_STD } from "../src/lib/rollen.js";

const ROLLEN = [...BEKANNTE_ROLLEN, "betreiber", "", null, undefined, "LEITUNG", "__proto__", "toString"];

describe("Regel: deckungsgleich mit fester Matrix und Schreibumfang", () => {
  it("Personalimport: staff.edit + voller Schreibumfang, nie Betreiber oder die Altrolle „kunde“", () => {
    for (const r of ROLLEN) {
      const erwartet = typeof r === "string" && BEKANNTE_ROLLEN.includes(r) && r !== "kunde"
        && darf(r, "staff.edit") && schreibumfang(r) === SCHREIBEN_VOLL;
      expect(importRolleErlaubt(r), String(r)).toBe(erwartet);
    }
    expect([...IMPORT_ROLLEN].sort()).toEqual(["leitung", "planer"]);
  });
  it("Schichtmodelle: zusätzlich org.edit oder pattern.edit", () => {
    for (const r of ROLLEN) {
      const erwartet = importRolleErlaubt(r) && (darf(r, "org.edit") || darf(r, "pattern.edit"));
      expect(schichtImportRolleErlaubt(r), String(r)).toBe(erwartet);
    }
  });
  it("der Server-Handler verwendet genau diese Regel (keine zweite Bedingung im Handler)", () => {
    const q = readFileSync(new URL("../server/funktionen/import.mjs", import.meta.url), "utf8");
    expect(q).toMatch(/from "\.\.\/lib\/import-recht\.mjs"/);
    expect(q).toMatch(/if \(!importRolleErlaubt\(s\.rolle\)\)/);
    expect(q.match(/!schichtImportRolleErlaubt\(s\.rolle\)/g)).toHaveLength(2);
    expect(q).not.toMatch(/darf\(s\.rolle, "staff\.edit"\)/);
  });
});

/* -------------------------------------------------------------- Oberfläche */
let A, Personal, schnellwege;
beforeAll(async () => {
  A = await import("../src/App.jsx");
  ({ Personal } = await import("../src/ansichten/personal.jsx"));
  ({ schnellwege } = await import("../src/komponenten/startkacheln.jsx"));
}, 120000);

function sitz(rolle, { matrix, zugangRolle, demo } = {}) {
  const m = A.leererMandant("Importrecht", "pflege");
  const e = m.einheiten[0].id;
  const p = { ...A.zugangsPerson(rolle, e, 1), id: "ich", rolle, vorname: "Ich", nachname: "Selbst" };
  m.personen = [p];
  if (matrix) m.matrix = { ...MATRIX_STD, ...matrix };
  return { rolle: "kunde", db: { mandanten: [m] }, mandant: m, person: p, zugangRolle: zugangRolle === undefined ? rolle : zugangRolle,
    ...(demo !== undefined ? { demo } : {}) };
}
const akt = new Proxy({}, { get: () => () => undefined });
const knoepfe = (s) => (renderToStaticMarkup(h(Personal, { sitz: s, ym: "2026-12", akt, oeffnePerson: () => {} })).match(/>Importieren</g) || []).length;

describe("Oberfläche: „Importieren“ genau dann, wenn der Server den Import annimmt", () => {
  it("importErlaubt folgt der Rolle der Person, nicht der Betriebsmatrix", () => {
    expect(importErlaubt(sitz("leitung"))).toBe(true);
    expect(importErlaubt(sitz("planer"))).toBe(true);
    for (const r of ["subplaner", "mitarbeiter", "betriebsrat"]) expect(importErlaubt(sitz(r)), r).toBe(false);
    /* Die Betriebsmatrix gibt der Schichtverantwortung staff.edit — der Server bleibt bei 403. */
    expect(importErlaubt(sitz("subplaner", { matrix: { subplaner: [...MATRIX_STD.subplaner, "staff.edit"] } }))).toBe(false);
    /* Die Betriebsmatrix nimmt der Planung staff.edit — der Server nimmt den Import trotzdem an. */
    expect(importErlaubt(sitz("planer", { matrix: { planer: MATRIX_STD.planer.filter((r) => r !== "staff.edit") } }))).toBe(true);
    /* Zugang der Altrolle „kunde“ (Rollenwähler): der Server rechnet mit „kunde“ und lehnt ab. */
    expect(importErlaubt(sitz("leitung", { zugangRolle: "kunde" }))).toBe(false);
    expect(importErlaubt({ rolle: "betreiber" })).toBe(false);
    expect(importErlaubt(null)).toBe(false);
  });

  it("Schichtmodelle aus Datei: dieselbe Rollenbestimmung", () => {
    expect(schichtImportErlaubt(sitz("leitung"))).toBe(true);
    expect(schichtImportErlaubt(sitz("planer"))).toBe(true);
    for (const r of ["subplaner", "mitarbeiter", "betriebsrat"]) expect(schichtImportErlaubt(sitz(r)), r).toBe(false);
    expect(schichtImportErlaubt(sitz("leitung", { zugangRolle: "kunde" }))).toBe(false);
  });

  it("Personal zeigt den Knopf nur, wenn importErlaubt", () => {
    expect(knoepfe(sitz("leitung"))).toBeGreaterThan(0);
    expect(knoepfe(sitz("planer"))).toBeGreaterThan(0);
    expect(knoepfe(sitz("subplaner", { matrix: { subplaner: [...MATRIX_STD.subplaner, "staff.edit"] } }))).toBe(0);
    expect(knoepfe(sitz("betriebsrat"))).toBe(0);
    expect(knoepfe(sitz("leitung", { zugangRolle: "kunde" }))).toBe(0);
    expect(knoepfe(sitz("leitung", { demo: true }))).toBe(0);
    expect(knoepfe(sitz("planer", { demo: true }))).toBe(0);
  });

  it("Demo-Sitzungen (07.02/12.04): UI blendet Import & Schichtmodell-Import fail-closed aus; App.jsx reicht demo durch", () => {
    expect(importErlaubt(sitz("leitung", { demo: true }))).toBe(false);
    expect(importErlaubt(sitz("planer", { demo: true }))).toBe(false);
    expect(schichtImportErlaubt(sitz("leitung", { demo: true }))).toBe(false);
    expect(schichtImportErlaubt(sitz("planer", { demo: true }))).toBe(false);
    expect(importErlaubt(sitz("leitung", { demo: false }))).toBe(true);
    expect(schichtImportErlaubt(sitz("planer", { demo: false }))).toBe(true);
    const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
    expect(app).toMatch(/person: p, zugangRolle: \(SP\.zugangsdaten\(\) \|\| \{\}\)\.rolle \|\| null/);
    expect(app).toMatch(/\.\.\.\(\(SP\.zugangsdaten\(\) \|\| \{\}\)\.demo === true \? \{ demo: true \} : \{\}\)/);
  });

  it("Startseite (schnellwege) und Import-Dialog nutzen importErlaubt statt staff.edit (07.02)", () => {
    const nurImportAkt = { oeffneImport: () => {} };
    const hatImport = (s) => schnellwege(s, nurImportAkt, () => {}).some((x) => x.id === "import");
    expect(hatImport(sitz("leitung"))).toBe(true);
    expect(hatImport(sitz("planer"))).toBe(true);
    expect(hatImport(sitz("planer", { matrix: { planer: MATRIX_STD.planer.filter((r) => r !== "staff.edit") } }))).toBe(true);
    expect(hatImport(sitz("leitung", { demo: true }))).toBe(false);
    expect(hatImport(sitz("planer", { demo: true }))).toBe(false);
    expect(hatImport(sitz("subplaner", { matrix: { subplaner: [...MATRIX_STD.subplaner, "staff.edit"] } }))).toBe(false);
    expect(hatImport(sitz("leitung", { zugangRolle: "kunde" }))).toBe(false);
    const impSrc = readFileSync(new URL("../src/ansichten/import.jsx", import.meta.url), "utf8");
    expect(impSrc).toContain("if (datei && schnittstelle && importErlaubt(sitz))");
    expect(impSrc).toContain("if (schicht && schnittstelle && schichtImportErlaubt(sitz))");
    expect(impSrc).toContain("schnittstelle && importErlaubt(sitz) && <Btn kind=\"quiet\" onClick={() => setDatei(true)}>Datei hochladen</Btn>");
  });
});
