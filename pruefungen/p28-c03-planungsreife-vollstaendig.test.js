/* ==========================================================================
   P28-C03 — Planungsreife vollständig fail-closed (18.01 / 19.02 / 20.01)

   Systematische Prüfung aller zwingenden und optional hinterlegten
   Planungsvorgaben auf undefined, null, NaN, Infinity, Zeichenketten,
   negative/invertierte Werte sowie fehlerhafte Bereichs- und
   Qualifikationszuordnungen — ohne stille Standardwerte (11/6/4) und mit
   kundenverständlichen Korrekturhinweisen/Sprungzielen.

   Aufruf: npx vitest run pruefungen/p28-c03-planungsreife-vollstaendig.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { planungsreife, REIFE_PUNKTE } from "../server/lib/engine/planungsreife.mjs";
import {
  pruefePlanungsKonfig,
  regelFeldBestandHinweis,
  zielFuerReifeLuecke,
  reifeUrteilMitKonfig,
} from "../src/lib/planungsreife-konfig.js";

const OPT = { von: "2027-03-01", bis: "2027-03-31", heute: "2026-12-20" };

const UNGUELTIGE_ZAHL = [undefined, null, "", "   ", "10", NaN, Infinity, -Infinity, -1, true, {}, []];
const UNGUELTIGE_POSITIV = [undefined, null, "", "   ", "8", NaN, Infinity, -Infinity, -5, 0, true, {}, []];
const UNGUELTIGE_FOLGE = [undefined, null, "", "6", NaN, Infinity, -Infinity, -1, 0, 2.5, 367, 1e9, true, {}, []];
const UNGUELTIGE_RUHE = [undefined, null, "", "11", NaN, Infinity, -Infinity, -1, 0, 10, 10.9, 24.1, 25, true, {}, []];

const tiefEinfrieren = (o) => {
  if (o && typeof o === "object") {
    Object.values(o).forEach(tiefEinfrieren);
    Object.freeze(o);
  }
  return o;
};

function betrieb(einstExtra = {}, extra = {}) {
  return {
    einheiten: [{ id: "e1", name: "Einheit 1" }, { id: "e2", name: "Einheit 2" }],
    personen: Array.from({ length: 4 }, (_, i) => ({
      id: `p${i + 1}`,
      status: "aktiv",
      eintritt: "2024-01-01",
      austritt: null,
      wochenstunden: 38.5,
      zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }],
      bereich: "e1",
      qualifikationen: i < 2 ? ["q-fk"] : [],
      einschraenkungen: {},
      imSchichtdienst: true,
    })),
    qualifikationen: [{ id: "q-fk", name: "Fachkraft" }],
    dienstarten: [
      { id: "F", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 }, mindestQual: { "q-fk": 1 } },
      { id: "N", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 }, mindestQual: {} },
    ],
    abwesenheiten: [],
    freigaben: {},
    vorgaben: [],
    /* Bewusst nicht 11/6/4, um stille Standardwerte auszuschließen. */
    einstellungen: {
      ruhezeit: 12,
      maxFolge: 5,
      maxNachtFolge: 3,
      wochenstunden: 38.5,
      sollWochenstunden: 38.5,
      maxTagesstunden: 10,
      ausgleichWochen: 24,
      ausgleichFristMonate: 6,
      urlaubsanspruch: 30,
      maxUrlaubJeEinheit: 2,
      maxVerschiebungMin: 60,
      pausen: { ab6h: 30, ab9h: 45 },
      ...einstExtra,
    },
    ...extra,
  };
}

describe("P28-C03 — Basis & keine stillen Standardwerte", () => {
  it("vollständiger Betrieb ist bereit und verändert tief eingefrorene Eingaben nicht", () => {
    const b = tiefEinfrieren(betrieb());
    const r = planungsreife(b, OPT);
    expect(r).toMatchObject({ urteil: "bereit", bereit: true, luecken: [] });
    expect(r.punkte.map((p) => p.id).sort()).toEqual([...REIFE_PUNKTE].sort());
    expect(pruefePlanungsKonfig(b)).toEqual([]);
    expect(reifeUrteilMitKonfig(r, b)).toBe("bereit");
  });

  it("Array oder unlesbares daten-Objekt scheitern fail-closed", () => {
    for (const bad of [null, undefined, [], "kaputt", 42, true]) {
      const r = planungsreife(bad, OPT);
      expect(r.urteil, JSON.stringify(bad)).toBe("nicht_bereit");
      expect(r.bereit).toBe(false);
    }
  });

  it("unlesbare daten.einstellungen blockieren mit Korrekturhinweis und ohne stille 11/6/4-Defaults", () => {
    for (const bad of ["kaputt", 123, true, []]) {
      const b = betrieb({}, { einstellungen: bad });
      const r = planungsreife(b, OPT);
      expect(r.urteil, JSON.stringify(bad)).toBe("nicht_bereit");
      const l = r.luecken.find((x) => x.punkt === "regeln" && x.ids.includes("einstellungen"));
      expect(l, JSON.stringify(bad)).toBeTruthy();
      expect(l.behebung).toBeTruthy();
      expect(l.ziel).toEqual({ ansicht: "einstellungen", bereich: "einstellungen" });
      expect(r.luecken.filter((x) => x.punkt === "regeln").flatMap((x) => x.ids))
        .toEqual(expect.arrayContaining(["ruhezeit", "maxFolge", "maxNachtFolge"]));
    }
  });
});

describe("P28-C03 — Zwingende und optionale einstellungen fail-closed", () => {
  it("blockiert ungültige ruhezeit, maxFolge, maxNachtFolge sowie invertiertes maxNachtFolge > maxFolge", () => {
    for (const bad of UNGUELTIGE_RUHE) {
      expect(planungsreife(betrieb({ ruhezeit: bad }), OPT).urteil, `ruhezeit=${String(bad)}`).toBe("nicht_bereit");
    }
    for (const bad of UNGUELTIGE_FOLGE) {
      expect(planungsreife(betrieb({ maxFolge: bad }), OPT).urteil, `maxFolge=${String(bad)}`).toBe("nicht_bereit");
      expect(planungsreife(betrieb({ maxNachtFolge: bad }), OPT).urteil, `maxNachtFolge=${String(bad)}`).toBe("nicht_bereit");
    }
    /* Konflikt: mehr Nachtdienste in Folge als Dienste in Folge */
    const inv = betrieb({ maxFolge: 4, maxNachtFolge: 6 });
    const r = planungsreife(inv, OPT);
    expect(r.urteil).toBe("nicht_bereit");
    const l = r.luecken.find((x) => x.punkt === "regeln" && x.ids.includes("maxFolge") && x.ids.includes("maxNachtFolge"));
    expect(l).toBeTruthy();
    expect(l.behebung).toBeTruthy();
    expect(pruefePlanungsKonfig(inv).some((b) => b.feld === "maxNachtFolge")).toBe(true);
    expect(reifeUrteilMitKonfig(r, inv)).toBe("nicht_bereit");

    /* UI-Prüfung teilt Obergrenze 366 mit Regelwerk */
    expect(pruefePlanungsKonfig(betrieb({ maxFolge: 367 })).some((b) => b.feld === "maxFolge")).toBe(true);
    expect(pruefePlanungsKonfig(betrieb({ maxNachtFolge: 999 })).some((b) => b.feld === "maxNachtFolge")).toBe(true);
    expect(regelFeldBestandHinweis("maxFolge", 367)).toContain("366");
    expect(regelFeldBestandHinweis("maxNachtFolge", 999)).toContain("366");
  });

  it("blockiert ungültige pausen-Regeln (Typ, null, negativ, NaN, Infinity, String, unter ArbZG, invertiert)", () => {
    const kaputtePausen = [
      null,
      "30/45",
      [],
      30,
      { ab6h: null, ab9h: 45 },
      { ab6h: "30", ab9h: 45 },
      { ab6h: NaN, ab9h: 45 },
      { ab6h: Infinity, ab9h: 45 },
      { ab6h: -10, ab9h: 45 },
      { ab6h: 20, ab9h: 45 },
      { ab6h: 30, ab9h: 40 },
      { ab6h: 30, ab9h: -1 },
      { ab6h: 30, ab9h: NaN },
      { ab6h: 30, ab9h: Infinity },
      { ab6h: 30, ab9h: "45" },
      { ab6h: 60, ab9h: 45 }, /* invertiert: ab9h < ab6h */
      { ab6h: 800, ab9h: 850 },
    ];
    for (const pv of kaputtePausen) {
      const r = planungsreife(betrieb({ pausen: pv }), OPT);
      expect(r.urteil, `pausen=${String(JSON.stringify(pv))}`).toBe("nicht_bereit");
      const l = r.luecken.find((x) => x.punkt === "regeln" && x.ids.includes("pausen"));
      expect(l, `luecke pausen=${String(JSON.stringify(pv))}`).toBeTruthy();
      expect(l.behebung).toBeTruthy();
    }
    expect(planungsreife(betrieb({ pausen: undefined }), OPT).urteil).toBe("bereit");
  });

  it("blockiert ungültige wochenstunden, sollWochenstunden, maxTagesstunden, ausgleichWochen, ausgleichFristMonate, urlaubsanspruch, maxVerschiebungMin", () => {
    for (const bad of [...UNGUELTIGE_POSITIV.filter((x) => x !== undefined), 168.5]) {
      expect(planungsreife(betrieb({ wochenstunden: bad }), OPT).urteil, `wochenstunden=${String(bad)}`).toBe("nicht_bereit");
      expect(planungsreife(betrieb({ sollWochenstunden: bad }), OPT).urteil, `sollWochenstunden=${String(bad)}`).toBe("nicht_bereit");
    }
    for (const bad of [...UNGUELTIGE_POSITIV.filter((x) => x !== undefined), 24.5]) {
      expect(planungsreife(betrieb({ maxTagesstunden: bad }), OPT).urteil, `maxTagesstunden=${String(bad)}`).toBe("nicht_bereit");
    }
    for (const bad of [...UNGUELTIGE_POSITIV.filter((x) => x !== undefined), 2.5, 53]) {
      expect(planungsreife(betrieb({ ausgleichWochen: bad }), OPT).urteil, `ausgleichWochen=${String(bad)}`).toBe("nicht_bereit");
    }
    for (const bad of [...UNGUELTIGE_POSITIV.filter((x) => x !== undefined), 1.5, 25]) {
      expect(planungsreife(betrieb({ ausgleichFristMonate: bad }), OPT).urteil, `ausgleichFristMonate=${String(bad)}`).toBe("nicht_bereit");
    }
    for (const bad of [...UNGUELTIGE_ZAHL.filter((x) => x !== undefined), 367]) {
      expect(planungsreife(betrieb({ urlaubsanspruch: bad }), OPT).urteil, `urlaubsanspruch=${String(bad)}`).toBe("nicht_bereit");
    }
    for (const bad of ["60", NaN, Infinity, -Infinity, -1, 181, true, {}, []]) {
      expect(planungsreife(betrieb({ maxVerschiebungMin: bad }), OPT).urteil, `maxVerschiebungMin=${String(bad)}`).toBe("nicht_bereit");
    }
    /* Optionaler null-Wert für maxVerschiebungMin bleibt zulässig */
    expect(planungsreife(betrieb({ maxVerschiebungMin: null }), OPT).urteil).toBe("bereit");
  });

  it("blockiert ungültige nachtVon/nachtBis, nachtschichtAbStunden, ausgleichGrenze, kontoGrenzeHart, maxUrlaubJeEinheit", () => {
    expect(planungsreife(betrieb({ nachtVon: "22:00", nachtBis: "22:00" }), OPT).urteil).toBe("nicht_bereit");
    expect(planungsreife(betrieb({ nachtVon: "" }), OPT).urteil).toBe("nicht_bereit");
    expect(planungsreife(betrieb({ nachtBis: 600 }), OPT).urteil).toBe("nicht_bereit");
    expect(planungsreife(betrieb({ nachtschichtAbStunden: 0 }), OPT).urteil).toBe("nicht_bereit");
    expect(planungsreife(betrieb({ nachtschichtAbStunden: "2" }), OPT).urteil).toBe("nicht_bereit");
    expect(planungsreife(betrieb({ ausgleichGrenze: -5 }), OPT).urteil).toBe("nicht_bereit");
    expect(planungsreife(betrieb({ ausgleichGrenze: NaN }), OPT).urteil).toBe("nicht_bereit");
    expect(planungsreife(betrieb({ kontoGrenzeHart: 2001 }), OPT).urteil).toBe("nicht_bereit");
    expect(planungsreife(betrieb({ kontoGrenzeHart: "100" }), OPT).urteil).toBe("nicht_bereit");
    expect(planungsreife(betrieb({ maxUrlaubJeEinheit: 1.5 }), OPT).urteil).toBe("nicht_bereit");
    expect(planungsreife(betrieb({ maxUrlaubJeEinheit: "2" }), OPT).urteil).toBe("nicht_bereit");
  });
});

describe("P28-C03 — Dienstarten, Schichtsystem, Vertragsstunden & Einschränkungen", () => {
  it("blockiert fehlerhafte Dienstarteneinträge, ungültige Pausen (inkl. null / >= Schichtdauer) und defektes Zyklusmaß", () => {
    const mArr = betrieb();
    mArr.dienstarten.push(null);
    expect(planungsreife(mArr, OPT).urteil).toBe("nicht_bereit");

    for (const badPause of [null, "", "30", NaN, Infinity, -Infinity, -1, 480, 600, true, {}]) {
      const m = betrieb();
      m.dienstarten[0].pause = badPause;
      const r = planungsreife(m, OPT);
      expect(r.urteil, `d.pause=${String(badPause)}`).toBe("nicht_bereit");
      expect(r.luecken.some((l) => l.ziel && l.ziel.bereich === "pause" && l.behebung)).toBe(true);
    }

    const mZyk = betrieb({}, { zyklus: { wochen: 2, tage: ["F", "S"] } });
    expect(planungsreife(mZyk, { ...OPT, schichtsystemGenutzt: true }).urteil).toBe("nicht_bereit");
  });

  it("blockiert unplausible Wochenstunden (> 168), defekte Personeneinträge, ungültige/invertierte Ein-/Austrittsdaten", () => {
    for (const bad of [...UNGUELTIGE_POSITIV, 169, 1e9]) {
      const m = betrieb();
      m.personen[0].wochenstunden = bad;
      expect(planungsreife(m, OPT).urteil, `p.wochenstunden=${String(bad)}`).toBe("nicht_bereit");
    }
    const mKaputt = betrieb();
    mKaputt.personen.push("kein-objekt");
    expect(planungsreife(mKaputt, OPT).urteil).toBe("nicht_bereit");

    for (const [eintritt, austritt] of [["2024-99-99", null], [20240101, null], ["2024-01-01", "kaputt"], ["2027-06-01", "2025-01-01"]]) {
      const m = betrieb();
      m.personen[0].eintritt = eintritt;
      m.personen[0].austritt = austritt;
      const r = planungsreife(m, OPT);
      expect(r.urteil, `${String(eintritt)}/${String(austritt)}`).toBe("nicht_bereit");
      expect(r.luecken.some((l) => l.punkt === "personal" && !l.hinweis && l.behebung)).toBe(true);
    }
  });

  it("blockiert fehlerhafte Personeneinschränkungen (Typ, Bool-Flags, Wiedereingliederung mit invertiertem Zeitraum / > 168 h)", () => {
    const faelle = [
      "kaputt",
      [],
      { keineNacht: "ja" },
      { keinAlleindienst: 1 },
      { maxDiensteWoche: "5" },
      { maxDiensteWoche: 2.5 },
      { maxDiensteWoche: NaN },
      { wiedereingliederung: "aktiv" },
      { wiedereingliederung: { von: "2027-03-20", bis: "2027-03-10", maxStundenWoche: 20 } },
      { wiedereingliederung: { von: "kaputt", bis: "2027-03-31", maxStundenWoche: 20 } },
      { wiedereingliederung: { von: "2027-03-01", bis: "2027-03-31", maxStundenWoche: 200 } },
      { wiedereingliederung: { von: "2027-03-01", bis: "2027-03-31", maxStundenWoche: "20" } },
    ];
    for (const ein of faelle) {
      const m = betrieb();
      m.personen[0].einschraenkungen = ein;
      const r = planungsreife(m, OPT);
      expect(r.urteil, JSON.stringify(ein)).toBe("nicht_bereit");
      expect(r.luecken.some((l) => l.punkt === "regeln" && l.ziel && l.ziel.bereich === "einschraenkungen" && l.behebung)).toBe(true);
    }
  });
});

describe("P28-C03 — bereich / zugehoerigkeit / qualifikationen fail-closed", () => {
  it("blockiert unlesbare oder fehlerhafte daten.einheiten sowie unbekannte/kaputte bereich- und zugehoerigkeit-Werte", () => {
    expect(planungsreife(betrieb({}, { einheiten: "kaputt" }), OPT).urteil).toBe("nicht_bereit");
    expect(planungsreife(betrieb({}, { einheiten: [{ id: "   ", name: "Leer" }] }), OPT).urteil).toBe("nicht_bereit");

    const bereichFaelle = ["   ", 123, true, {}, [], "e-unbekannt"];
    for (const bereich of bereichFaelle) {
      const m = betrieb();
      m.personen[0].bereich = bereich;
      const r = planungsreife(m, OPT);
      expect(r.urteil, `bereich=${JSON.stringify(bereich)}`).toBe("nicht_bereit");
      expect(r.luecken.some((l) => l.punkt === "personal" && !l.hinweis && l.behebung)).toBe(true);
    }

    const zugFaelle = [
      "e1",
      {},
      [null],
      [{ ab: "2024-99-99", einheitId: "e1" }],
      [{ ab: "2024-01-01", einheitId: "   " }],
      [{ ab: "2024-01-01", einheitId: 123 }],
      [{ ab: "2024-01-01", einheitId: "e-gibt-es-nicht" }],
    ];
    for (const zug of zugFaelle) {
      const m = betrieb();
      m.personen[0].zugehoerigkeit = zug;
      const r = planungsreife(m, OPT);
      expect(r.urteil, `zug=${JSON.stringify(zug)}`).toBe("nicht_bereit");
      expect(r.luecken.some((l) => l.punkt === "personal" && !l.hinweis && l.behebung)).toBe(true);
    }
  });

  it("blockiert unlesbaren Qualifikationskatalog sowie fehlerhafte oder unbekannte Personen-Qualifikationen", () => {
    expect(planungsreife(betrieb({}, { qualifikationen: "kaputt" }), OPT).urteil).toBe("nicht_bereit");
    expect(planungsreife(betrieb({}, { qualifikationen: [{ id: "   " }] }), OPT).urteil).toBe("nicht_bereit");

    for (const pq of ["q-fk", 42, {}, [""], ["   "], [null], ["q-unbekannt"]]) {
      const m = betrieb();
      m.personen[2].qualifikationen = pq;
      const r = planungsreife(m, OPT);
      expect(r.urteil, `pq=${JSON.stringify(pq)}`).toBe("nicht_bereit");
      expect(r.luecken.some((l) => l.punkt === "qualifikationen" && !l.hinweis && l.behebung)).toBe(true);
    }
  });
});

describe("P28-C03 — Kundenverständliche Sprungziele (zielFuerReifeLuecke)", () => {
  it("ordnet alle Einstellungs-, Dienstart- und Einschränkungsbereiche präzisen Feldlabels zu", () => {
    const felder = [
      "ruhezeit",
      "maxFolge",
      "maxNachtFolge",
      "maxUrlaubJeEinheit",
      "nachtFenster",
      "nachtschichtAbStunden",
      "ausgleichGrenze",
      "kontoGrenzeHart",
      "wochenstunden",
      "sollWochenstunden",
      "maxTagesstunden",
      "ausgleichWochen",
      "ausgleichFristMonate",
      "urlaubsanspruch",
      "maxVerschiebungMin",
      "pausen",
      "einstellungen",
    ];
    for (const bereich of felder) {
      const z = zielFuerReifeLuecke({ ziel: { ansicht: "einstellungen", bereich } });
      expect(z.view, bereich).toBe("betrieb");
      expect(z.feld, bereich).toBe(bereich);
      expect(z.label, bereich).toBe("Jetzt festlegen");
      expect(z.recht, bereich).toBe("org.edit");
      expect(z.feldLabel.length, bereich).toBeGreaterThan(3);
    }
    expect(zielFuerReifeLuecke({ ziel: { ansicht: "dienstarten", bereich: "pause" } }).feld).toBe("pause");
    expect(zielFuerReifeLuecke({ ziel: { ansicht: "dienstarten", bereich: "fachkraftQuote" } }).feld).toBe("fachkraftQuote");
    expect(zielFuerReifeLuecke({ ziel: { ansicht: "dienstarten", bereich: "mindestQual" } }).feld).toBe("mindestQual");
    expect(zielFuerReifeLuecke({ ziel: { ansicht: "personal", bereich: "einschraenkungen" } }).feld).toBe("einschraenkungen");
  });
});
