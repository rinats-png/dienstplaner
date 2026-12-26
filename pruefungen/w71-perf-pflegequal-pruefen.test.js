/* ==========================================================================
   W71-PERF-PFLEGEQUAL-PRUEFEN — Paritäts- & Regressions-Tests
   (pflegequalIndex, nachtTageImJahr-Schnellpfad, pruefen-Fast-Path & Edge-Cases)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { pruefeRegel } from "../server/lib/regelbaukasten.mjs";
import { pflegequalIndex, pflegequalBefunde } from "../server/lib/modul-pflegequal.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { nachtTageImJahr, personTag } from "../server/lib/engine/plan.mjs";
import { bauePflegeBestand, kanonischJson, sha256 } from "../werkzeug/perf-referenz/pflegequal-bench.mjs";
import { bauePruefenBestand } from "../werkzeug/perf-referenz/weitere-module-bench.mjs";

const aktivPflege = BRANCHENMODULE.map((x) => (x.id === "pflegequal" ? { ...x, status: "vorlaeufig" } : x));

describe("W71 Performance & Parität: modul-pflegequal", () => {
  it("pflegequalIndex liefert identische Befunde wie der Pfad ohne Index (inkl. fehlender Person & Duplikaten)", () => {
    const { mandant, personen, dienstarten } = bauePflegeBestand(60);
    const qualGueltig = (_m, p, qid) => (p.qualifikationen || []).includes(qid);
    const idx = pflegequalIndex(mandant);
    const ohne = [];
    const mit = [];
    const schicht = personen.slice(1, 20);
    const mitDuplikat = [...schicht, schicht[0]];
    for (let t = 0; t < 5; t++) {
      const datum = `2026-12-${String(t + 1).padStart(2, "0")}`;
      for (const da of dienstarten) {
        for (const p of [personen[0], ...schicht]) {
          ohne.push(pflegequalBefunde(mandant, da, datum, p, mitDuplikat, { auswerten: pruefeRegel, qualGueltig, heute: datum, module: aktivPflege }));
          mit.push(pflegequalBefunde(mandant, da, datum, p, mitDuplikat, { auswerten: pruefeRegel, qualGueltig, heute: datum, module: aktivPflege, index: idx }));
        }
      }
    }
    expect(sha256(kanonischJson(mit))).toBe(sha256(kanonischJson(ohne)));
  });

  it("liefert bei fehlenden Pflegeniveaus weiterhin 'offen' (mit und ohne Index)", () => {
    const { mandant, personen, dienstarten } = bauePflegeBestand(10);
    const ohneN = { ...mandant, pflegeNiveaus: [] };
    const qualGueltig = () => true;
    const idx = pflegequalIndex(ohneN);
    const a = pflegequalBefunde(ohneN, dienstarten[0], "2026-12-01", personen[0], personen, { auswerten: pruefeRegel, qualGueltig, heute: "2026-12-01", module: aktivPflege });
    const b = pflegequalBefunde(ohneN, dienstarten[0], "2026-12-01", personen[0], personen, { auswerten: pruefeRegel, qualGueltig, heute: "2026-12-01", module: aktivPflege, index: idx });
    expect(b).toEqual(a);
    expect(b[0].offen).toBe(true);
  });
});

describe("W71 Performance & Parität: pruefen() & nachtTageImJahr()", () => {
  it("nachtTageImJahr liefert mit und ohne abwVonPerson identische Ergebnisse (ohne & mit Zyklus)", () => {
    const { mandant } = bauePruefenBestand(30, 31);
    mandant.abweichungen["p-00001|2026-03-10"] = "N";
    mandant.abweichungen["p-00001|2026-03-11"] = "N";
    mandant.abweichungen["p-00001|2026-03-12"] = "-";
    const abwP1 = new Map([["2026-03-10", "N"], ["2026-03-11", "N"], ["2026-03-12", "-"]]);
    expect(nachtTageImJahr(mandant, mandant.personen[0], 2026, 48, abwP1)).toBe(2);
    expect(nachtTageImJahr({ ...mandant }, mandant.personen[0], 2026, 48)).toBe(2);

    const mitZyklus = {
      ...mandant,
      anker: "2026-01-01",
      zyklus: { tage: ["N", "N", "-", "-", "F", "F", "S"] },
    };
    const p1 = mitZyklus.personen[0];
    expect(nachtTageImJahr(mitZyklus, p1, 2026, 48, abwP1)).toBe(nachtTageImJahr({ ...mitZyklus }, p1, 2026, 48));
  });

  it("personTag bleibt bei In-Place-Mutation von m.abweichungen weiterhin aktuell", () => {
    const { mandant } = bauePruefenBestand(5, 31);
    const p = mandant.personen[0];
    const d = "2026-12-10";
    delete mandant.abweichungen[`${p.id}|${d}`];
    expect(personTag(mandant, p, d).dienstId).toBeNull();
    mandant.abweichungen[`${p.id}|${d}`] = "F";
    expect(personTag(mandant, p, d).dienstId).toBe("F");
    mandant.abweichungen[`${p.id}|${d}`] = "-";
    expect(personTag(mandant, p, d).dienstId).toBeNull();
  });

  it("pruefen() liefert auf Beständen mit Zyklus & ohne Zyklus stabile SHA-256-Ergebnisse", () => {
    /* P0-A H1 (693dd7c86): fachkraftQuote ist ein Anteil 0..1; bauePruefenBestand hatte 50 (ungültig → fail-closed),
       auf 0.5 korrigiert (280 → 277 Befunde, stabiler SHA-256). */
    const { mandant: m1 } = bauePruefenBestand(100, 31);
    const out1 = pruefen(m1, "2026-12-01", "2026-12-31");
    expect(out1.length).toBe(277);
    const kompakt = out1.map((b) => ({
      id: b.id, art: b.art, schwere: b.schwere, datum: b.datum, ref: b.ref || null, titel: b.titel || "",
    })).sort((a, b) => a.id.localeCompare(b.id) || a.titel.localeCompare(b.titel));
    expect(sha256(kanonischJson(kompakt)).slice(0, 12)).toBe("6f054c8550e8");

    const m2 = {
      ...bauePruefenBestand(40, 31).mandant,
      anker: "2026-11-01",
      zyklus: { tage: ["F", "F", "S", "S", "N", "N", "-", "-"] },
    };
    const out2 = pruefen(m2, "2026-12-01", "2026-12-31");
    expect(Array.isArray(out2)).toBe(true);
    expect(out2.length).toBeGreaterThan(0);
  });
});
