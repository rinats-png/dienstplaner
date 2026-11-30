/* ==========================================================================
   G3-Sollwerte der Branchenmodule (Betreiberentscheidung 2026-11-30 19:32).
   Geprüft: Jede der zwölf Statuskonstanten MODULSTATUS_<ID> (server/lib/branchenmodule.mjs) bestimmt den Status ihres Moduls in der
   Registry; RELEASE-UNFERTIG.json (Eintrag „branchenmodule-status“) bindet jede an ihren Sollwert; Konstante, Sollwert und Registry
   stimmen überein. Damit braucht ein Statuswechsel die bewusste Änderung der Konstante UND des Sollwerts (sonst G3 NO-GO, geprüft in
   pruefungen/release-pruefung.test.js). Mutationsprobe: ein abweichender Wert fällt mit der G3-Regel auf.
   Aufruf: npx vitest run pruefungen/modul-status-g3.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as R from "../server/lib/branchenmodule.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (p) => readFileSync(path.join(WURZEL, p), "utf8");
const UNFERTIG = JSON.parse(lies("docs/acc45/RELEASE-UNFERTIG.json"));
const QUELLE = lies("server/lib/branchenmodule.mjs");
const name = (id) => `MODULSTATUS_${id.toUpperCase()}`;
/** Dieselbe Lesart wie G3 (werkzeug/release-pruefung.mjs g3Schalter). */
const g3Wert = (text, n) => { const m = new RegExp(`\\b${n}\\s*=\\s*([^;\\n]+)`).exec(text); return m ? m[1].trim() : null; };

describe("G3-Sollwerte der Branchenmodule", () => {
  const eintrag = UNFERTIG.funktionen.find((f) => f.id === "branchenmodule-status");
  it("je Modul genau eine Konstante, sie bestimmt den Status in der Registry", () => {
    expect(R.BRANCHENMODULE).toHaveLength(12);
    for (const m of R.BRANCHENMODULE) {
      expect(Object.hasOwn(R, name(m.id)), m.id).toBe(true);
      expect(m.status, m.id).toBe(R[name(m.id)]);
      expect(QUELLE.split(`export const ${name(m.id)} = `).length, m.id).toBe(2);
      expect(QUELLE.split(`modul({ status: ${name(m.id)}, id: "${m.id}",`).length, m.id).toBe(2);
    }
  });
  it("RELEASE-UNFERTIG bindet jede Konstante an ihren Sollwert; Sollwert = Konstante = Registry (heute „geplant“)", () => {
    expect(eintrag).toBeTruthy();
    expect(eintrag.quelltextKonstanten.map((k) => k.name).sort()).toEqual(R.BRANCHENMODULE.map((m) => name(m.id)).sort());
    for (const k of eintrag.quelltextKonstanten) {
      expect(k.datei).toBe("server/lib/branchenmodule.mjs");
      expect(g3Wert(QUELLE, k.name), k.name).toBe(k.sollWert);
      expect(JSON.parse(k.sollWert), k.name).toBe("geplant");
    }
  });
  it("Mutationsprobe: eine abweichende Konstante liest G3 anders als den Sollwert", () => {
    const k = eintrag.quelltextKonstanten[0];
    const mutiert = QUELLE.replace(`export const ${k.name} = "geplant";`, `export const ${k.name} = "vorlaeufig";`);
    expect(mutiert).not.toBe(QUELLE);
    expect(g3Wert(mutiert, k.name)).not.toBe(k.sollWert);
  });
});
