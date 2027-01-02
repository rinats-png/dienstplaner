/* ==========================================================================
   W69-PERF-LETZTE-4-MODULE — Paritäts- und Skalierungstests
   (postenPlanIndex & funktionsdienstIndex gegen den Pfad ohne Index)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { pruefeRegel } from "../server/lib/regelbaukasten.mjs";
import { postenPlanIndex, postenBefunde } from "../server/lib/modul-posten.mjs";
import { funktionsdienstIndex, funktionsBefunde, funktionsPlanUnstimmigkeiten, funktionsBereitschaftBefunde } from "../server/lib/modul-funktionsdienst.mjs";
import {
  bauePostenBestand,
  baueFunktionsdienstBestand,
  kanonischJson,
  sha256,
} from "../werkzeug/perf-referenz/letzte4-module-bench.mjs";

const aktivModul = (ids) => BRANCHENMODULE.map((x) => (ids.includes(x.id) ? { ...x, status: "vorlaeufig" } : x));

describe("W69 Performance & Parität: modul-posten", () => {
  it("postenPlanIndex liefert identische Befunde wie der Pfad ohne Index (inkl. Postenwechsel & fehlende Person)", () => {
    const module = aktivModul(["posten"]);
    const { mandant, personen, dienstarten } = bauePostenBestand(60, 10);
    const qualGueltig = (_m, p, qid) => (p.qualifikationen || []).includes(qid);
    const idx = postenPlanIndex(mandant);
    const ohne = [];
    const mit = [];
    const teil = personen.slice(1, 30);
    for (let t = 0; t < 10; t++) {
      const datum = `2026-12-${String(t + 1).padStart(2, "0")}`;
      for (const da of dienstarten) {
        for (const p of [personen[0], ...teil]) {
          ohne.push(postenBefunde(mandant, da, datum, p, teil, { auswerten: pruefeRegel, qualGueltig, heute: datum, module }));
          mit.push(postenBefunde(mandant, da, datum, p, teil, { auswerten: pruefeRegel, qualGueltig, heute: datum, module, index: idx }));
        }
      }
    }
    expect(sha256(kanonischJson(mit))).toBe(sha256(kanonischJson(ohne)));
  });

  it("postenPlanIndex behandelt ungültige Postenwechsel identisch wie der Pfad ohne Index", () => {
    const module = aktivModul(["posten"]);
    const m = {
      pakete: ["sicherheit"],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
      qualifikationen: [],
      objekte: [{ id: "o1", name: "Objekt 1", posten: [{ id: "p1", name: "P1", soll: { F: 1 } }, { id: "p2", name: "P2", soll: { F: 1 } }] }],
      personen: [{ id: "a1" }],
      postenPlan: { "a1|2026-12-01": [{ posten: "p1" }, { ab: "15:00", posten: "p2" }] },
      einstellungen: { branchenmodule: { posten: { an: true } } },
    };
    const qualGueltig = () => true;
    const idx = postenPlanIndex(m);
    const ohne = postenBefunde(m, m.dienstarten[0], "2026-12-01", m.personen[0], m.personen, { auswerten: pruefeRegel, qualGueltig, heute: "2026-12-01", module });
    const mit = postenBefunde(m, m.dienstarten[0], "2026-12-01", m.personen[0], m.personen, { auswerten: pruefeRegel, qualGueltig, heute: "2026-12-01", module, index: idx });
    expect(mit).toEqual(ohne);
    expect(mit.length).toBeGreaterThan(0);
    expect(mit[0].offen).toBe(true);
  });
});

describe("W69 Performance & Parität: modul-funktionsdienst", () => {
  it("funktionsdienstIndex liefert identische Befunde & Unstimmigkeiten wie der Pfad ohne Index", () => {
    const module = aktivModul(["funktionsdienst", "bereitschaftsdienst"]);
    const { mandant, personen, dienstarten } = baueFunktionsdienstBestand(60, 10);
    /* Verwaiste Person im Plan einbauen */
    mandant.funktionsPlan["p-geloescht|2026-12-01"] = mandant.funktionsbereiche[0].id;
    const qualGueltig = (_m, p, qid) => (p.qualifikationen || []).includes(qid);
    const idx = funktionsdienstIndex(mandant);
    const ohne = [];
    const mit = [];
    const teil = personen.slice(1, 30);
    for (let t = 0; t < 10; t++) {
      const datum = `2026-12-${String(t + 1).padStart(2, "0")}`;
      for (const fb of mandant.funktionsbereiche) {
        ohne.push(funktionsPlanUnstimmigkeiten(mandant, datum, fb.id));
        mit.push(funktionsPlanUnstimmigkeiten(mandant, datum, fb.id, idx));
      }
      for (const da of dienstarten) {
        for (const p of [personen[0], ...teil]) {
          ohne.push(funktionsBereitschaftBefunde(mandant, da, datum, p, { module }));
          mit.push(funktionsBereitschaftBefunde(mandant, da, datum, p, { module, index: idx }));
          ohne.push(funktionsBefunde(mandant, da, datum, p, teil, { auswerten: pruefeRegel, qualGueltig, heute: datum, module }));
          mit.push(funktionsBefunde(mandant, da, datum, p, teil, { auswerten: pruefeRegel, qualGueltig, heute: datum, module, index: idx }));
        }
      }
    }
    expect(sha256(kanonischJson(mit))).toBe(sha256(kanonischJson(ohne)));
  });
});
