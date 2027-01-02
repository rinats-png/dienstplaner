/* ==========================================================================
   W69-PERF-WEITERE-MODULE — Paritäts- und Skalierungstests
   (anlagen, maschinenqual, bereichsplan, rotation, regelbaukasten)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { pruefeRegel } from "../server/lib/regelbaukasten.mjs";
import { kompetenzStand } from "../server/lib/regelwerk.mjs";
import { anlagenIndex, anlagenBedarf, anlagenBefunde, anlagenPruefBefunde } from "../server/lib/modul-anlagen.mjs";
import { maschinenqualIndex, maschinenqualBefunde, qualifikationsMatrix } from "../server/lib/modul-maschinenqual.mjs";
import { bereichsplanIndex, bereichsplanBefunde, bereichsLage } from "../server/lib/modul-bereichsplan.mjs";
import { rotationIndex, einheitAm, rotationZiele, rotationUeberschneidungen, rotationBefunde, rotationZusammen } from "../server/lib/modul-rotation.mjs";
import {
  baueAnlagenBestand,
  baueMaschinenqualBestand,
  baueBereichsplanBestand,
  baueRotationBestand,
  kanonischJson,
  sha256,
} from "../werkzeug/perf-referenz/weitere-module-bench.mjs";

const aktivModul = (ids) => BRANCHENMODULE.map((x) => (ids.includes(x.id) ? { ...x, status: "vorlaeufig" } : x));

describe("W69 Performance & Parität: modul-anlagen", () => {
  it("anlagenIndex liefert identische Bedarfs- und Befund-Ergebnisse wie der Pfad ohne Index", () => {
    const module = aktivModul(["anlagen"]);
    const { mandant, personen, dienstarten } = baueAnlagenBestand(60, 31);
    const idx = anlagenIndex(mandant);
    const ohne = [];
    const mit = [];
    for (let t = 0; t < 31; t++) {
      const datum = `2026-12-${String(t + 1).padStart(2, "0")}`;
      for (const da of dienstarten) {
        ohne.push({ datum, da: da.id, bedarf: anlagenBedarf(mandant, datum, da.id) });
        mit.push({ datum, da: da.id, bedarf: anlagenBedarf(mandant, datum, da.id, idx) });
        const leute = personen.slice(0, 5);
        ohne.push(anlagenBefunde(mandant, datum, da.id, leute, { auswerten: pruefeRegel, module }));
        mit.push(anlagenBefunde(mandant, datum, da.id, leute, { auswerten: pruefeRegel, module, index: idx }));
        ohne.push(anlagenPruefBefunde(mandant, datum, da.id, da.name, leute, { auswerten: pruefeRegel, module }));
        mit.push(anlagenPruefBefunde(mandant, datum, da.id, da.name, leute, { auswerten: pruefeRegel, module, index: idx }));
      }
    }
    expect(sha256(kanonischJson(mit))).toBe(sha256(kanonischJson(ohne)));
  });

  it("berücksichtigt doppelte Ausnahmen und fehlende Laufzeit exakt gleich", () => {
    const m = {
      betriebsmittel: [
        {
          id: "a1",
          name: "Presse 1",
          art: "anlage",
          grundlage: "GB 1",
          mindestBesetzung: { F: 2 },
          laufzeit: {
            wochentage: [true, true, true, true, true, false, false],
            ausnahmen: [
              { datum: "2026-12-05", laeuft: true },
              { datum: "2026-12-05", laeuft: false },
            ],
          },
        },
        {
          id: "a2",
          name: "Presse 2",
          art: "anlage",
          mindestBesetzung: { F: 1 },
        },
      ],
    };
    const idx = anlagenIndex(m);
    expect(anlagenBedarf(m, "2026-12-05", "F", idx)).toEqual(anlagenBedarf(m, "2026-12-05", "F"));
    expect(anlagenBedarf(m, "2026-12-05", "F", idx).summe).toBe(3);
  });
});

describe("W69 Performance & Parität: modul-maschinenqual", () => {
  it("maschinenqualIndex liefert identische Befunde wie der Pfad ohne Index (inkl. ab/bis & unbekannt)", () => {
    const module = aktivModul(["anlagen", "maschinenqual"]);
    const { mandant, personen, dienstarten } = baueMaschinenqualBestand(45, 10);
    /* Reale ab/bis-Nachweise und unbekannte Person einbauen */
    for (let i = 0; i < mandant.personen.length; i++) {
      if (i % 7 === 0) {
        delete mandant.personen[i].kompetenzNachweise;
      } else {
        mandant.personen[i].kompetenzNachweise = mandant.personen[i].kompetenzNachweise.map((n, j) => ({
          kompetenzId: n.kompetenzId,
          ab: "2026-01-15",
          bis: j % 3 === 0 ? "2026-12-20" : j % 3 === 1 ? "2027-06-30" : "2026-10-01",
        }));
      }
    }
    const idx = maschinenqualIndex(mandant);
    const ohne = [];
    const mit = [];
    for (let t = 0; t < 10; t++) {
      const datum = `2026-12-${String(t + 1).padStart(2, "0")}`;
      for (const da of dienstarten) {
        ohne.push(maschinenqualBefunde(mandant, datum, da.id, personen, { auswerten: pruefeRegel, stand: kompetenzStand, module }));
        mit.push(maschinenqualBefunde(mandant, datum, da.id, personen, { auswerten: pruefeRegel, stand: kompetenzStand, module, index: idx }));
      }
    }
    expect(sha256(kanonischJson(mit))).toBe(sha256(kanonischJson(ohne)));

    /* qualifikationsMatrix bleibt konsistent */
    const mx = qualifikationsMatrix(mandant, "2026-12-01", kompetenzStand);
    expect(mx.zeilen.length).toBe(mandant.personen.length);
  });

  it("liefert identische Ergebnisse auch bei immer-gültigem Custom-Stand-Callback", () => {
    const module = aktivModul(["anlagen", "maschinenqual"]);
    const { mandant, personen } = baueMaschinenqualBestand(10, 1);
    const immerStand = () => ({ stand: "gueltig", bis: null });
    const idx = maschinenqualIndex(mandant);
    const ohne = maschinenqualBefunde(mandant, "2026-12-01", "F", personen, { auswerten: pruefeRegel, stand: immerStand, module });
    const mit = maschinenqualBefunde(mandant, "2026-12-01", "F", personen, { auswerten: pruefeRegel, stand: immerStand, module, index: idx });
    expect(mit).toEqual(ohne);
  });
});

describe("W69 Performance & Parität: modul-bereichsplan", () => {
  it("bereichsplanIndex liefert identische Befunde wie der Pfad ohne Index (inkl. fehlender Person & falscher Einheit)", () => {
    const module = aktivModul(["bereichsplan"]);
    const { mandant, personen, dienstarten } = baueBereichsplanBestand(60, 10);
    const eMap = new Map(personen.map((p) => [p.id, p.einheitId]));
    const einheitAm = (p) => (p.id === personen[0].id ? "e-falsch" : eMap.get(p.id) || null);
    const idx = bereichsplanIndex(mandant);
    const ohne = [];
    const mit = [];
    const teil = personen.slice(1, 30);
    for (let t = 0; t < 10; t++) {
      const datum = `2026-12-${String(t + 1).padStart(2, "0")}`;
      for (const da of dienstarten) {
        for (const p of [personen[0], ...teil]) {
          ohne.push(bereichsplanBefunde(mandant, da, datum, p, teil, { auswerten: pruefeRegel, einheitAm, module }));
          mit.push(bereichsplanBefunde(mandant, da, datum, p, teil, { auswerten: pruefeRegel, einheitAm, module, index: idx }));
        }
      }
    }
    expect(sha256(kanonischJson(mit))).toBe(sha256(kanonischJson(ohne)));

    /* bereichsLage bleibt konsistent */
    const lage = bereichsLage(mandant, mandant.einheiten[0].id, "2026-12-01", "F", teil);
    expect(Array.isArray(lage.bereiche)).toBe(true);
    expect(Array.isArray(lage.nichtZugeordnet)).toBe(true);
  });
});

describe("W69 Performance & Parität: modul-rotation", () => {
  it("rotationIndex liefert identische Ergebnisse für einheitAm und rotationZiele", () => {
    const { mandant, personenIds } = baueRotationBestand(80, 31);
    const idx = rotationIndex(mandant.rotationen);
    const ohne = [];
    const mit = [];
    for (const pid of personenIds) {
      for (const tag of ["2026-12-01", "2026-12-10", "2026-12-20", "2026-12-31"]) {
        ohne.push(einheitAm(mandant.rotationen, pid, tag));
        mit.push(einheitAm(mandant.rotationen, pid, tag, idx));
      }
      ohne.push(rotationZiele(mandant.rotationen, pid, "2026-12-31"));
      mit.push(rotationZiele(mandant.rotationen, pid, "2026-12-31", idx));
    }
    expect(sha256(kanonischJson(mit))).toBe(sha256(kanonischJson(ohne)));
  });

  it("rotationUeberschneidungen entspricht exakt der paarweisen Referenz (inkl. Randfälle)", () => {
    const w = {
      "a|2026-12-05": { id: "a", personId: "p1", art: "einsatz", einheitId: "e2", von: "2026-12-05", bis: "2026-12-10" },
      "b|2026-12-01": { id: "b", personId: "p1", art: "einsatz", einheitId: "e1", von: "2026-12-01", bis: "2026-12-07" },
      "c|2026-12-05": { id: "c", personId: "p1", art: "einsatz", einheitId: "e2", von: "2026-12-05", bis: "2026-12-06" },
      "d|2026-12-11": { id: "d", personId: "p1", art: "einsatz", einheitId: "e3", von: "2026-12-11", bis: "2026-12-15" },
      "e|2026-12-01": { id: "e", personId: "p2", art: "einsatz", einheitId: "e1", von: "2026-12-01", bis: "2026-12-20" },
    };
    const res = rotationUeberschneidungen(w);
    expect(res).toEqual([
      { personId: "p1", datum: "2026-12-05", einheiten: ["e1", "e2"] },
      { personId: "p1", datum: "2026-12-05", einheiten: ["e1", "e2"] },
      { personId: "p1", datum: "2026-12-05", einheiten: ["e2", "e2"] },
    ]);
    const bef = rotationBefunde({ pakete: ["klinik"], rotationen: w, einstellungen: { branchenmodule: { rotation: { an: true } } } }, { module: aktivModul(["rotation"]) });
    expect(bef.length).toBe(3);
  });

  it("rotationZusammen prüft unbekannte Personen weiterhin zuverlässig", () => {
    const m = {
      einheiten: [{ id: "e1", name: "E1" }],
      personen: [{ id: "p1" }],
      rotationen: {
        "r1|2026-12-01": { id: "r1", personId: "p-unbekannt", art: "einsatz", einheitId: "e1", von: "2026-12-01", bis: "2026-12-05" },
      },
    };
    expect(rotationZusammen(m).grund).toContain("Person");
  });
});
