/* HL-W17-FIX-TCKOPF: Regressionstest gegen vergessene Tablet-Schale (.tc-kopf) in E2E-waitForSelector-Aufrufen. */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const E2E_DIR = path.join(WURZEL, "e2e");

/** Explizit einzel-schalige Sonderprüfungen (testen nur Telefon .m-tabs oder nur Desktop .kopfleiste). */
const EINZEL_SCHALE_ERLAUBT = new Set([
  "e2e/crystal-schale.spec.mjs|.kopfleiste",
  "e2e/v4-3b-telefonschale-form.spec.mjs|.m-tabs",
  "e2e/w49-schicht-kalender-mobil.spec.mjs|.m-tabs",
  "e2e/telefon-bedienung.spec.mjs|.m-tabs",
  "e2e/modul-nutzerablaeufe.spec.mjs|.m-tabs",
]);

function sammleMjs(dir, aus = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const voll = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "ergebnisse" || e.name === "node_modules") continue;
      sammleMjs(voll, aus);
    } else if (e.name.endsWith(".mjs")) {
      aus.push(voll);
    }
  }
  return aus;
}

describe("E2E Tablet-Schalen-Selektor (.tc-kopf)", () => {
  it("e2e/hilfen.mjs exportiert APP_SCHALE_SELEKTOR und warteAufAppSchale", () => {
    const quelle = readFileSync(path.join(E2E_DIR, "hilfen.mjs"), "utf8");
    expect(quelle).toContain('export const APP_SCHALE_SELEKTOR = ".m-tabs, .kopfleiste, .tc-kopf";');
    expect(quelle).toContain("export function warteAufAppSchale(");
  });

  it("kein App-Schalen-waitForSelector auf .m-tabs/.kopfleiste lässt .tc-kopf aus", () => {
    const re = /waitForSelector\s*\(\s*(["'])([^"']*(?:\.m-tabs|\.kopfleiste)[^"']*)\1/g;
    const verstoesse = [];
    for (const datei of sammleMjs(E2E_DIR)) {
      const rel = path.relative(WURZEL, datei).split(path.sep).join("/");
      const zeilen = readFileSync(datei, "utf8").split(/\r?\n/);
      zeilen.forEach((zeile, idx) => {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(zeile)) !== null) {
          const sel = m[2].trim();
          if (sel.includes(".tc-kopf")) continue;
          if (EINZEL_SCHALE_ERLAUBT.has(`${rel}|${sel}`)) continue;
          verstoesse.push(`${rel}:${idx + 1} -> "${sel}"`);
        }
      });
    }
    expect(verstoesse, `Fehlendes .tc-kopf in:\n${verstoesse.join("\n")}`).toEqual([]);
  });
});
