/* ==========================================================================
   P29-W13 — Abnahme & Härtung (IDs: 12.03, 12.04, 12.05, 13.02, PB-37)

   Schichtmodelle (Stichtag 2027-01-01), Zyklus-Import, Kontischichtmodelle,
   Dienstmodell-Simulator, Wechselschicht und Entwurfsveröffentlichung über:
   - DST-Zeitumstellung in Europe/Berlin (März 2027: 23 h am 2027-03-28,
     Oktober 2027: 25 h am 2027-10-31)
   - Schaltjahr-Grenzen (2027 kein Schaltjahr, 2028 Schaltjahr mit 29.02.)
   - Jahreswechsel 2026 -> 2027

   Lauf: flock /tmp/centric-local-test.lock npx vitest run --maxWorkers=1 pruefungen/p29-w13-schicht-dst-entwurf.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  gueltigesDatum,
  zwischen,
  plusTage,
  anzuwendendesModell,
  modellLage,
  modellTageAm,
} from "../server/lib/schichtmodell-kern.mjs";
import {
  wirkungsbeginnServer,
  wirkungsbeginnFestschreiben,
  wirkungsVorpruefungBetrieb,
  WIRKUNG_AB_FELD,
} from "../server/lib/schichtmodell-sperre.mjs";
import {
  WIRKUNG_FRUEHESTENS,
  stichtagZulaessig,
  wirkungsbeginn,
  historischeSperre,
  wirkungsVorpruefung,
  wiederherstellungGrenze,
  wiederherstellungGeschuetztBehalten,
} from "../server/lib/schichtzuordnung.mjs";
import { schichtmodellAnalyse } from "../server/lib/schichtmodell-analyse.mjs";
import {
  modelleLesen,
  zuordnungenLesen,
  schichtLage,
  ausrollen,
} from "../server/lib/import/schichtmodelle.mjs";
import { schichtmodelleAnalysieren } from "../server/lib/import/schichtpruefung.mjs";
import { schichtVorschauMitSpeicher } from "../server/lib/import/schichtvorschau.mjs";
import { schichtPlanen } from "../server/lib/import/schichtuebernahme.mjs";
import { planhistorieAnalysieren } from "../server/lib/import/planmuster.mjs";
import {
  ausgleichsZeitraum,
  kontiKennzahlen,
  kontiZeitraumStunden,
  jahresabgleich,
} from "../server/lib/modul-kontimodelle.mjs";
import { simuliereDienstmodell } from "../server/lib/engine/dienstmodell-simulator.mjs";
import {
  echterWechselschichtTag,
  wechselschichtSollDienstFuer,
} from "../server/lib/modul-wechselschicht.mjs";
import {
  ENTWURFSMODELL_AN,
  aufgeloesterMonat,
  planInhaltHash,
  entwurfZellenHash,
  laeuftNochVomVortag,
  versionNachWiederherstellung,
} from "../server/lib/entwurfsmodell.mjs";
import {
  direkteAenderungGesperrt,
  verfalleneEntfernen,
  entwurfSchreibenAktion,
} from "../server/lib/plan-entwurf.mjs";
import { veroeffentlichenAktion } from "../server/lib/plan-veroeffentlichen.mjs";
import { monatPlus, migrationsplan } from "../server/lib/entwurfsmodell-migration.mjs";
import { entwurfMarke } from "../server/lib/entwurfsmarke.mjs";

const DIENSTE = [
  { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 0, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
  { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 0, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
  { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 0, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
  { id: "FK", name: "Früh kurz", kurz: "FK", start: "09:00", ende: "17:00", pause: 0, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
];

const ZEITEN = {
  F: { start: "06:00", ende: "14:00" },
  S: { start: "14:00", ende: "22:00" },
  N: { start: "22:00", ende: "06:00" },
  S24: { start: "14:00", ende: "24:00" },
  F11: { start: "11:00", ende: "19:00" },
  F10: { start: "10:00", ende: "18:00" },
  D24: { start: "00:00", ende: "24:00" },
  N10: { start: "20:00", ende: "06:00" },
};

function basisBetrieb(extra = {}) {
  return {
    id: "b1",
    name: "Testbetrieb",
    bundesland: "HE",
    dienstarten: structuredClone(DIENSTE),
    zyklus: { tage: ["F", "S", "N", "-"], wochen: 1 },
    anker: "2026-01-05",
    einheiten: [{ id: "e1", name: "E1", versatzTage: 0 }],
    personen: [
      {
        id: "p1",
        personalnummer: "1001",
        vorname: "V1",
        nachname: "N1",
        rolle: "mitarbeiter",
        bereich: "e1",
        status: "aktiv",
        eintritt: "2020-01-01",
        austritt: null,
        geburtstag: "1990-05-10",
        wochenstunden: 40,
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
      },
      {
        id: "l1",
        personalnummer: "1002",
        vorname: "VL",
        nachname: "NL",
        rolle: "leitung",
        bereich: "e1",
        status: "aktiv",
        eintritt: "2020-01-01",
        austritt: null,
        geburtstag: "1985-03-15",
        wochenstunden: 40,
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
      },
    ],
    abweichungen: {},
    abwesenheiten: [],
    qualifikationen: [],
    schichtmodelle: [{ id: "m1", name: "FSN", tage: ["F", "S", "N", "-"], version: 1, geaendertAm: "2026-11-01T10:00:00.000Z" }],
    einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4, sollWochenstunden: 40 },
    ...extra,
  };
}

let wurzel;
let laden;
let B;
let envAlt;
let raumNr = 0;

beforeAll(async () => {
  envAlt = {
    daten: process.env.CENTRIC_DATEN,
    ablage: process.env.CENTRIC_ABLAGE,
    pfeffer: process.env.CENTRIC_PFEFFER,
  };
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p29-w13-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = ["test", "pfeffer", "p29", "w13", "nur", "pruefung", "0001"].join("-");
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
}, 60000);

afterAll(async () => {
  for (const [k, v] of [
    ["CENTRIC_DATEN", envAlt.daten],
    ["CENTRIC_ABLAGE", envAlt.ablage],
    ["CENTRIC_PFEFFER", envAlt.pfeffer],
  ]) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

async function neuerRaum(mandant) {
  const r = `p29-w13-raum-${++raumNr}`;
  await B.bestandSchreiben(laden(), r, { version: 9, mandanten: [mandant] }, { durch: "Pruefung" });
  return r;
}

describe("12.03 Schichtmodelle, Stichtag 2027-01-01, DST & Schaltjahr", () => {
  it("Stichtag-Grenze 2027-01-01, Jahreswechsel 2026->2027 & Schaltjahr-Kalenderprüfung", () => {
    expect(WIRKUNG_FRUEHESTENS).toBe("2027-01-01");
    for (const bad of ["2026-12-01", "2026-12-31", "2027-01-02", "2027-02-29", "2026-02-30"]) {
      expect(stichtagZulaessig(bad), bad).toBe(false);
    }
    for (const ok of ["2027-01-01", "2027-03-01", "2028-02-01", "2028-03-01"]) {
      expect(stichtagZulaessig(ok), ok).toBe(true);
    }

    expect(gueltigesDatum("2027-02-29")).toBe(false);
    expect(gueltigesDatum("2100-02-29")).toBe(false);
    expect(gueltigesDatum("2028-02-29")).toBe(true);
    expect(gueltigesDatum("2000-02-29")).toBe(true);

    expect(wirkungsbeginn(basisBetrieb(), "2026-12-31")).toBe("2027-01-01");
    expect(wirkungsbeginn(basisBetrieb(), "2027-01-01")).toBe("2027-02-01");
    expect(wirkungsbeginn(basisBetrieb(), "2027-12-15")).toBe("2028-01-01");
    expect(wirkungsbeginn(basisBetrieb({ veroeffentlichung: { "2027-01": { version: 1 } } }), "2026-12-20")).toBe("2027-02-01");
  });

  it("wirkungsbeginnFestschreiben & wirkungsbeginnServer bleiben über 2026->2027 fail-closed", () => {
    const alt = { mandanten: [basisBetrieb()] };
    const ohneFreigabe = wirkungsbeginnFestschreiben(alt, alt, {
      wirksam: true,
      stichtag: "2027-01-01",
      heute: "2026-12-31",
      raum: "r1",
      freigabe: () => null,
    });
    expect(ohneFreigabe.mandanten[0][WIRKUNG_AB_FELD]).toBeUndefined();
    expect(wirkungsbeginnServer(ohneFreigabe.mandanten[0], "2027-01-01", { raum: "r1", freigabe: () => "2027-01-01" })).toBe(false);

    const fest = wirkungsbeginnFestschreiben(alt, alt, {
      wirksam: true,
      stichtag: "2027-01-01",
      heute: "2026-12-31",
      durch: "erste Beobachtung",
      jetzt: "2026-12-31T22:59:00.000Z",
      raum: "r1",
      freigabe: (r, id) => (r === "r1" && id === "b1" ? "2027-01-01" : null),
    });
    expect(fest.mandanten[0][WIRKUNG_AB_FELD]).toBe("2027-01-01");
    expect(wirkungsbeginnServer(fest.mandanten[0], "2027-01-01", { raum: "r1", freigabe: () => "2027-01-01" })).toBe("2027-01-01");
    expect(wirkungsbeginnServer(fest.mandanten[0], "2027-01-01", { raum: "r1", freigabe: () => "2027-03-01" })).toBe("2027-03-01");

    const vp = wirkungsVorpruefungBetrieb(basisBetrieb(), { ab: "2027-01-01", heute: "2026-12-31" });
    expect(vp.passt).toBe(true);
    expect(vp.fruehester).toBe("2027-01-01");
  });

  it("zwischen, plusTage & modellLage bleiben über DST, Schaltjahr & Jahreswechsel exakt", () => {
    expect(zwischen("2026-12-31", "2027-01-01")).toBe(1);
    expect(plusTage("2026-12-31", 1)).toBe("2027-01-01");
    expect(zwischen("2027-03-27", "2027-03-29")).toBe(2);
    expect(plusTage("2027-03-27", 2)).toBe("2027-03-29");
    expect(zwischen("2027-10-30", "2027-11-01")).toBe(2);
    expect(plusTage("2027-10-30", 2)).toBe("2027-11-01");
    expect(zwischen("2027-02-28", "2027-03-01")).toBe(1);
    expect(zwischen("2028-02-28", "2028-03-01")).toBe(2);
    expect(plusTage("2028-02-28", 1)).toBe("2028-02-29");
    expect(plusTage("2028-02-29", 1)).toBe("2028-03-01");

    const m = basisBetrieb({
      schichtmodellFassungen: {
        m1: [{ gueltigAb: "2027-04-01", tage: ["N", "N", "-", "-"], version: 1, geaendertAm: "2026-12-20T10:00:00.000Z" }],
      },
    });
    const p = {
      ...m.personen[0],
      schichtmodellZuordnungen: [{ id: "z1", modellId: "m1", gueltigAb: "2026-12-30", gueltigBis: null, versatz: 0 }],
    };
    expect(anzuwendendesModell(m, p, "2027-02-29")).toEqual({ art: "ungueltig", grund: "datum" });
    expect(modellLage(m, anzuwendendesModell(m, p, "2027-03-28"), "2027-03-28").index).toBe(0); // 88 % 4
    expect(modellLage(m, anzuwendendesModell(m, p, "2027-10-31"), "2027-10-31").index).toBe(1); // 305 % 4
    expect(modellTageAm(m, "m1", "2027-03-31").tage).toBeUndefined();
    expect(modellTageAm(m, "m1", "2027-04-01").tage).toEqual(["N", "N", "-", "-"]);
    expect(modellLage(m, anzuwendendesModell(m, p, "2028-02-29"), "2028-02-29").index).toBe(2); // 426 % 4
  });

  it("historischeSperre, wirkungsVorpruefung & wiederherstellungGrenze schützen P18-veroeffentlichung ohne freigaben-Spiegelung", () => {
    const m = basisBetrieb({
      veroeffentlichung: { "2027-02": { version: 1, inhalt: "sha256:00" }, "2028-02": { version: 1, inhalt: "sha256:00" } },
      personen: [
        {
          ...basisBetrieb().personen[0],
          schichtmodellZuordnungen: [{ id: "z1", modellId: "m1", gueltigAb: "2027-01-01", gueltigBis: null, versatz: 0 }],
        },
      ],
    });
    expect(historischeSperre(m, [{ von: "2027-02-15", bis: "2027-02-20" }], "2026-12-31")?.code).toBe("MONAT_FREIGEGEBEN");
    expect(historischeSperre(m, [{ von: "2028-02-29", bis: "2028-02-29" }], "2026-12-31")?.code).toBe("MONAT_FREIGEGEBEN");
    expect(historischeSperre(m, [{ von: "2027-03-01", bis: "2027-03-31" }], "2026-12-31")).toBeNull();

    const vp = wirkungsVorpruefung(m, "2026-12-31", { ab: "2027-01-01" });
    expect(vp.personen).toHaveLength(1);
    expect(vp.personen[0].freigegeben).toEqual(["2027-02", "2028-02"]);
    expect(wiederherstellungGrenze(m, basisBetrieb(), "2026-12-31")).toBe("2028-03-01");

    const ohneFeb28 = basisBetrieb({ veroeffentlichung: { "2027-02": { version: 1, inhalt: "sha256:00" } } });
    expect(wiederherstellungGrenze(ohneFeb28, basisBetrieb(), "2026-12-31")).toBe("2027-03-01");
  });

  it("wiederherstellungGeschuetztBehalten erhält Zykluslage über Jahreswechsel 2026->2027 und Schaltjahr 2028-02-29", () => {
    const jetztM = basisBetrieb({
      monatsabschluss: { "2026-12": { abgeschlossen: true } },
      personen: [
        {
          ...basisBetrieb().personen[0],
          schichtmodellZuordnungen: [{ id: "z1", modellId: "m1", gueltigAb: "2026-12-01", gueltigBis: null, versatz: 0 }],
        },
      ],
    });
    const sicherM = basisBetrieb({
      personen: [
        {
          ...basisBetrieb().personen[0],
          schichtmodellZuordnungen: [{ id: "z-neu", modellId: "m1", gueltigAb: "2026-12-01", gueltigBis: null, versatz: 2 }],
        },
      ],
    });
    const res = wiederherstellungGeschuetztBehalten(jetztM, sicherM, "2026-12-31");
    expect(res.fehler).toBeUndefined();
    expect(res.grenze).toBe("2027-01-01");
    expect(modellLage(res.mandant, anzuwendendesModell(res.mandant, res.mandant.personen[0], "2026-12-31"), "2026-12-31").index).toBe(2);
    expect(modellLage(res.mandant, anzuwendendesModell(res.mandant, res.mandant.personen[0], "2027-01-01"), "2027-01-01").index).toBe(1);
  });

  it("schichtmodellAnalyse weist ungültiges Nicht-Schaltjahrdatum 2027-02-29 ab", () => {
    const m = basisBetrieb();
    expect(schichtmodellAnalyse(m, { stichtag: "2027-02-29" })).toEqual({ ok: false, grund: "kein-zyklus" });
    expect(schichtmodellAnalyse(m, { stichtag: "2027-01-01" }).ok).toBe(true);
    expect(schichtmodellAnalyse(m, { stichtag: "2027-03-28" }).ok).toBe(true);
    expect(schichtmodellAnalyse(m, { stichtag: "2027-10-31" }).ok).toBe(true);
    expect(schichtmodellAnalyse(m, { stichtag: "2028-02-29" }).ok).toBe(true);
  });
});

describe("12.04 Zyklus-Import, Planmuster & DST-Ruhezeit", () => {
  it("schichtLage & ausrollen über DST (23h/25h), Jahreswechsel, Schaltjahr & Fail-Closed bei 2027-02-29", () => {
    expect(schichtLage("2027-03-27", DIENSTE[2])).toMatchObject({
      beginn: "2027-03-27T22:00",
      ende: "2027-03-28T06:00",
      ueberMitternacht: true,
      minuten: 420,
      stunden: 7,
    });
    expect(schichtLage("2027-10-30", DIENSTE[2])).toMatchObject({
      beginn: "2027-10-30T22:00",
      ende: "2027-10-31T06:00",
      ueberMitternacht: true,
      minuten: 540,
      stunden: 9,
    });
    expect(schichtLage("2026-12-31", DIENSTE[2])).toMatchObject({
      beginn: "2026-12-31T22:00",
      ende: "2027-01-01T06:00",
      minuten: 480,
      stunden: 8,
    });

    const ml = modelleLesen({
      zeilen: [["Modell", "Tag", "Dienst"], ["Nacht", 1, "N"], ["Nacht", 2, "-"]],
      dienstarten: DIENSTE,
    });
    const mo = ml.modelle[0];
    expect(mo.pruefbar).toBe(true);

    // Fail-closed für ungültige Daten und nicht-ganzzahligen Versatz
    expect(ausrollen({ modell: mo, beginn: "2027-02-29", versatz: 0, von: "2027-02-28", bis: "2027-03-02", dienstarten: DIENSTE })).toEqual([]);
    expect(ausrollen({ modell: mo, beginn: "2027-01-01", versatz: 0, von: "2027-02-29", bis: "2027-03-02", dienstarten: DIENSTE })).toEqual([]);
    expect(ausrollen({ modell: mo, beginn: "2027-01-01", versatz: 0, von: "2027-02-28", bis: "2027-02-29", dienstarten: DIENSTE })).toEqual([]);
    expect(ausrollen({ modell: mo, beginn: "2027-01-01", versatz: 0, von: "2027-02-28", bis: "2027-03-02", ende: "2027-02-29", dienstarten: DIENSTE })).toEqual([]);
    expect(ausrollen({ modell: mo, beginn: "2027-01-01", versatz: Number.NaN, von: "2027-01-01", bis: "2027-01-02", dienstarten: DIENSTE })).toEqual([]);
    expect(ausrollen({ modell: mo, beginn: "2027-01-01", versatz: 0.5, von: "2027-01-01", bis: "2027-01-02", dienstarten: DIENSTE })).toEqual([]);

    const schalt = ausrollen({ modell: mo, beginn: "2028-02-28", versatz: 0, von: "2028-02-28", bis: "2028-03-01", dienstarten: DIENSTE });
    expect(schalt.map((x) => x.datum)).toEqual(["2028-02-28", "2028-02-29", "2028-03-01"]);

    const jahrwechsel = ausrollen({ modell: mo, beginn: "2026-12-30", versatz: 0, von: "2026-12-30", bis: "2027-01-02", dienstarten: DIENSTE });
    expect(jahrwechsel.map((x) => x.datum)).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  });

  it("zuordnungenLesen prüft Schaltjahr, schichtmodelleAnalysieren erkennt DST-Ruhezeitverstoß im März", () => {
    const m = basisBetrieb();
    const mo = modelleLesen({
      zeilen: [
        ["Modell", "Tag", "Dienst"],
        ["DST", 1, "-"], ["DST", 2, "-"], ["DST", 3, "-"], ["DST", 4, "-"],
        ["DST", 5, "-"], ["DST", 6, "S"], ["DST", 7, "FK"],
      ],
      dienstarten: DIENSTE,
    }).modelle;

    const zuBad = zuordnungenLesen({
      zeilen: [["Personalnummer", "Modell", "Beginn", "Versatz"], ["1001", "DST", "2027-02-29", 0]],
      personen: m.personen,
      modelle: mo,
    });
    expect(zuBad.datensaetze[0].fehler).toContain("Beginn ungültig");

    const zuOk = zuordnungenLesen({
      zeilen: [["Personalnummer", "Modell", "Beginn", "Versatz"], ["1001", "DST", "2028-02-29", 0]],
      personen: m.personen,
      modelle: mo,
    });
    expect(zuOk.datensaetze[0].fehler).toEqual([]);

    const modellZeilen = [
      ["Modell", "Tag", "Dienst"],
      ["DST", 1, "-"], ["DST", 2, "-"], ["DST", 3, "-"], ["DST", 4, "-"],
      ["DST", 5, "-"], ["DST", 6, "S"], ["DST", 7, "FK"],
    ];
    // 2027-03-22 ist Montag -> Tag 6 = Sa 2027-03-27 (S 14-22), Tag 7 = So 2027-03-28 (FK 09-17 -> 10 h echte Ruhe!)
    const maerz = schichtmodelleAnalysieren({
      mandant: m,
      modellZeilen,
      zuordnungZeilen: [["Personalnummer", "Modell", "Beginn", "Versatz"], ["1001", "DST", "2027-03-22", 0]],
      von: "2027-03-22",
      bis: "2027-03-28",
    });
    expect(maerz.ok).toBe(true);
    expect(maerz.befunde.some((b) => b.art === "ruhezeit" && b.datum === "2027-03-28")).toBe(true);

    // 2027-10-25 ist Montag -> Tag 6 = Sa 2027-10-30, Tag 7 = So 2027-10-31 (12 h echte Ruhe!)
    const oktober = schichtmodelleAnalysieren({
      mandant: m,
      modellZeilen,
      zuordnungZeilen: [["Personalnummer", "Modell", "Beginn", "Versatz"], ["1001", "DST", "2027-10-25", 0]],
      von: "2027-10-25",
      bis: "2027-10-31",
    });
    expect(oktober.ok).toBe(true);
    expect(oktober.befunde.some((b) => b.art === "ruhezeit")).toBe(false);
  });

  it("schichtVorschauMitSpeicher invalidiert bei P18-veroeffentlichung & schichtPlanen über 2026->2027", () => {
    const modellZeilen = [["Modell", "Tag", "Dienst"], ["Neu", 1, "F"], ["Neu", 2, "-"]];
    const zuordnungZeilen = [["Personalnummer", "Modell", "Beginn", "Versatz"], ["1001", "Neu", "2027-01-01", 0]];
    const pauseDienste = DIENSTE.map((d) => ({ ...d, pause: 30 }));
    const mFrei = basisBetrieb({
      dienstarten: pauseDienste,
      monatsabschluss: { "2026-12": { abgeschlossen: true } },
    });
    const mVer = basisBetrieb({
      dienstarten: pauseDienste,
      monatsabschluss: { "2026-12": { abgeschlossen: true } },
      veroeffentlichung: { "2027-01": { version: 1, inhalt: "sha256:00" } },
    });

    const v1 = schichtVorschauMitSpeicher({ raum: "p29-w13-cache", vorgang: "v1" }, {
      mandant: mFrei, modellZeilen, zuordnungZeilen, heute: "2026-12-31",
    });
    expect(v1.ok).toBe(true);
    expect(v1.zuordnungen.modellwechsel.uebernehmbar).toBe(1);

    const v2 = schichtVorschauMitSpeicher({ raum: "p29-w13-cache", vorgang: "v1" }, {
      mandant: mVer, modellZeilen, zuordnungZeilen, heute: "2026-12-31",
    });
    expect(v2.ok).toBe(true);
    expect(v2.zuordnungen.modellwechsel.rueckwirkend.anzahl).toBe(1);

    const pruefung = schichtmodelleAnalysieren({
      mandant: mFrei, modellZeilen, zuordnungZeilen, von: "2027-01-01", bis: "2027-01-14",
    });
    const plan = schichtPlanen({
      mandant: mFrei,
      pruefung: {
        ok: true,
        hash: pruefung.hash,
        modelle: pruefung.modelle,
        zuordnungen: pruefung.zuordnungTabelle.datensaetze,
      },
      von: "2027-01-01",
      bis: "2027-01-14",
      heute: "2026-12-31",
      modellWahl: { 1: "uebernehmen" },
      zuordnungWahl: { 1: "uebernehmen" },
    });
    expect(plan.ok).toBe(true);
    expect(plan.zaehler.zuordnungenNeu).toBe(1);

    const planGesperrt = schichtPlanen({
      mandant: mVer,
      pruefung: {
        ok: true,
        hash: pruefung.hash,
        modelle: pruefung.modelle,
        zuordnungen: pruefung.zuordnungTabelle.datensaetze,
      },
      von: "2027-01-01",
      bis: "2027-01-14",
      heute: "2026-12-31",
      modellWahl: { 1: "uebernehmen" },
      zuordnungWahl: { 1: "uebernehmen" },
    });
    expect(planGesperrt.ok).toBe(false);
    expect(planGesperrt.status).toBe(422);
    expect(planGesperrt.grund).toBe("MONAT_FREIGEGEBEN");

    const hist = planhistorieAnalysieren({
      mandant: mFrei,
      heute: "2028-03-02",
      zeilen: [
        ["Personalnummer", "Datum", "Dienst"],
        ["1001", "2028-02-27", "F"],
        ["1001", "2028-02-28", "-"],
        ["1001", "2028-02-29", "F"],
        ["1001", "2028-03-01", "-"],
      ],
    });
    expect(hist.ok).toBe(true);
    expect(hist.ergebnis.personen[0]).toMatchObject({ ergebnis: "muster", laenge: 2, exakt: true });
  });
});

describe("12.05 Kontischichtmodelle, Simulator & Wechselschicht", () => {
  it("ausgleichsZeitraum, kontiZeitraumStunden & jahresabgleich über 2027 DST und Schaltjahr 2028", () => {
    expect(ausgleichsZeitraum({ stichtag: "2027-02-29", monate: 12 })).toHaveProperty("fehler");
    expect(ausgleichsZeitraum({ jahr: 2027 })).toEqual({ von: "2027-01-01", bis: "2027-12-31", tage: 365 });
    expect(ausgleichsZeitraum({ jahr: 2028 })).toEqual({ von: "2028-01-01", bis: "2028-12-31", tage: 366 });
    expect(ausgleichsZeitraum({ stichtag: "2028-02-29", monate: 12 })).toEqual({ von: "2028-02-29", bis: "2029-02-27", tage: 365 });

    const nacht = { tage: ["N"], gruppen: 1, versatzTage: 0, vollkonti: true, dienste: ["N"] };
    expect(kontiZeitraumStunden(nacht, ZEITEN, { von: "2027-03-27", bis: "2027-03-28" })).toMatchObject({
      tage: 2, istStunden: 15, dstVersatzStunden: -1,
    });
    expect(kontiZeitraumStunden(nacht, ZEITEN, { von: "2027-10-30", bis: "2027-10-31" })).toMatchObject({
      tage: 2, istStunden: 17, dstVersatzStunden: 1,
    });
    expect(kontiZeitraumStunden(nacht, ZEITEN, { von: "2027-01-01", bis: "2027-12-31" })).toMatchObject({
      tage: 365, istStunden: 365 * 8, dstVersatzStunden: 0,
    });
    expect(kontiZeitraumStunden(nacht, ZEITEN, { von: "2028-01-01", bis: "2028-12-31" })).toMatchObject({
      tage: 366, istStunden: 366 * 8, dstVersatzStunden: 0,
    });

    // 24h-Dienst (00:00–24:00) auf DST-Sonntag
    const ganztag = { tage: ["D24"], gruppen: 1, versatzTage: 0, vollkonti: true, dienste: ["D24"] };
    expect(kontiZeitraumStunden(ganztag, ZEITEN, { von: "2027-03-28", bis: "2027-03-28" })).toMatchObject({
      tage: 1, istStunden: 23, dstVersatzStunden: -1,
    });
    expect(kontiZeitraumStunden(ganztag, ZEITEN, { von: "2027-10-31", bis: "2027-10-31" })).toMatchObject({
      tage: 1, istStunden: 25, dstVersatzStunden: 1,
    });

    // Regression: Ende „24:00“ darf in ruhezeitStunden nicht still zu NaN werden (inkl. März-DST).
    const dst24Maerz = { tage: ["S24", "F11"], gruppen: 1, versatzTage: 0, vollkonti: true, dienste: ["S24", "F11"] };
    expect(kontiZeitraumStunden(dst24Maerz, ZEITEN, { von: "2027-03-27", bis: "2027-03-28" }).ruheUnter11).toBe(1);
    expect(kontiKennzahlen(dst24Maerz, ZEITEN, { stichtag: "2027-03-27" }).ruheUnter11).toBe(1);

    const dst24Okt = { tage: ["S24", "F10"], gruppen: 1, versatzTage: 0, vollkonti: true, dienste: ["S24", "F10"] };
    expect(kontiZeitraumStunden(dst24Okt, ZEITEN, { von: "2027-10-30", bis: "2027-10-31" }).ruheUnter11).toBe(0);

    const abgl = jahresabgleich(kontiKennzahlen(nacht, ZEITEN, { stichtag: "2027-03-27" }), 40, 8, {
      jahr: 2027, modell: nacht, dienstzeiten: ZEITEN,
    });
    expect(abgl).toMatchObject({ offen: false, tageImJahr: 365, dstVersatzStunden: 0 });
  });

  it("simuliereDienstmodell & wechselschicht über DST, Schaltjahr & Jahreswechsel", () => {
    const m = basisBetrieb({
      dienstarten: [...DIENSTE, { id: "N10", name: "Nacht 10h", kurz: "N10", start: "20:00", ende: "06:00", pause: 0, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
    });
    const sim = simuliereDienstmodell(m, { id: "t-n10", name: "N10", tage: ["N10", "-", "-", "-"], gruppen: 1, versatzTage: 0, dienste: ["N10"] }, {
      stichtag: "2027-01-01",
      horizont: "jahr",
    });
    expect(sim.tage).toBe(365);
    expect(sim.besetzung.dstTage).toBe(2);

    const simOkt = simuliereDienstmodell(m, { id: "t-n10-okt", name: "N10", tage: ["N10"], gruppen: 1, versatzTage: 0, dienste: ["N10"] }, {
      stichtag: "2027-10-30",
      horizont: "vollzyklus",
    });
    expect(simOkt.legalitaet.tageUeberZehnStunden).toBeGreaterThan(0);

    const simSchalt = simuliereDienstmodell(m, { id: "t-schalt", name: "F", tage: ["F"], gruppen: 1, versatzTage: 0, dienste: ["F"] }, {
      stichtag: "2027-03-01",
      horizont: "jahr",
    });
    expect(simSchalt.tage).toBe(366);

    expect(echterWechselschichtTag("2027-02-29")).toBe(false);
    expect(echterWechselschichtTag("2028-02-29")).toBe(true);
    const gruppe = { id: "g1", zyklusfolge: ["F", "S", "N", "-"], anker: "2026-12-30" };
    expect(wechselschichtSollDienstFuer(gruppe, "2027-01-01")).toBe("N");
    expect(wechselschichtSollDienstFuer(gruppe, "2027-03-28")).toBe("F"); // 88 Tage % 4 === 0
    expect(wechselschichtSollDienstFuer(gruppe, "2028-02-29")).toBe("N"); // 426 Tage % 4 === 2
  });
});

describe("13.02 & PB-37 Entwurf, Veröffentlichung & Nachtdienst über DST/Schaltjahr/Jahreswechsel", () => {
  it("laeuftNochVomVortag & direkteAenderungGesperrt über März-Lücke, Oktober-Doppelstunde & Jahreswechsel", () => {
    const baueM = (ym, ende) => basisBetrieb({
      einstellungen: { entwurfsmodell: { aktiv: true, am: "2026-11-01T00:00:00Z", von: "l1" } },
      veroeffentlichung: {
        [ym]: {
          version: 1,
          inhalt: `sha256:${"0".repeat(64)}`,
          am: "2026-11-01T00:00:00Z",
          von: "l1",
          rolle: "leitung",
          art: "veroeffentlichung",
          dienstzeiten: { F: { start: "06:00", ende: "14:00" }, N: { start: "22:00", ende } },
          verlauf: [{ version: 1, art: "veroeffentlichung", am: "2026-11-01T00:00:00Z", von: "l1", inhalt: `sha256:${"0".repeat(64)}`, geaendert: 0 }],
        },
      },
      abweichungen: {},
    });

    // März 2027: 22:00–06:00 (05:59 CEST = 03:59Z läuft noch; 06:00 CEST = 04:00Z beendet)
    const mMaerz = baueM("2027-03", "06:00");
    expect(laeuftNochVomVortag(mMaerz, "N", "2027-03-27", new Date("2027-03-28T03:59:00Z"))).toBe(true);
    expect(laeuftNochVomVortag(mMaerz, "N", "2027-03-27", new Date("2027-03-28T04:00:00Z"))).toBe(false);

    // Frühjahrslücke 02:30 -> auf 03:30 CEST (01:30Z) verschoben
    const mMaerzLuecke = baueM("2027-03", "02:30");
    expect(laeuftNochVomVortag(mMaerzLuecke, "N", "2027-03-27", new Date("2027-03-28T01:00:00Z"))).toBe(true);
    expect(laeuftNochVomVortag(mMaerzLuecke, "N", "2027-03-27", new Date("2027-03-28T01:30:00Z"))).toBe(false);

    // Oktober 2027: 22:00–06:00 (05:59 CET = 04:59Z läuft noch; 06:00 CET = 05:00Z beendet)
    const mOkt = baueM("2027-10", "06:00");
    expect(laeuftNochVomVortag(mOkt, "N", "2027-10-30", new Date("2027-10-31T04:59:00Z"))).toBe(true);
    expect(laeuftNochVomVortag(mOkt, "N", "2027-10-30", new Date("2027-10-31T05:00:00Z"))).toBe(false);

    // Doppelte Herbststunde 02:30 -> fail-closed bis zweites 02:30 CET (01:30Z)
    const mOktDoppel = baueM("2027-10", "02:30");
    expect(laeuftNochVomVortag(mOktDoppel, "N", "2027-10-30", new Date("2027-10-31T00:30:00Z"))).toBe(true);
    expect(laeuftNochVomVortag(mOktDoppel, "N", "2027-10-30", new Date("2027-10-31T01:29:00Z"))).toBe(true);
    expect(laeuftNochVomVortag(mOktDoppel, "N", "2027-10-30", new Date("2027-10-31T01:30:00Z"))).toBe(false);

    // Jahreswechsel 2026->2027: PUT auf laufenden Nachtdienst vom 31.12.2026 gesperrt
    const mSyl = { ...baueM("2026-12", "06:00"), abweichungen: { "p1|2026-12-31": "N" } };
    const mSylNeu = { ...mSyl, abweichungen: { "p1|2026-12-31": "F" } };
    expect(direkteAenderungGesperrt(mSyl, mSylNeu, true, "2027-01-01", new Date("2027-01-01T04:59:00Z"))).toEqual({ code: "entwurf-noetig" });
    expect(direkteAenderungGesperrt(mSyl, mSylNeu, true, "2027-01-01", new Date("2027-01-01T05:00:00Z"))).toBeNull();
  });

  it("verfalleneEntfernen, aufgeloesterMonat, versionNachWiederherstellung & migrationsplan über 2026->2027 und 2028-02-29", () => {
    expect(monatPlus("2026-12", 1)).toBe("2027-01");
    expect(Object.keys(aufgeloesterMonat(basisBetrieb(), "2027-02")).length).toBe(28 * 2);
    expect(Object.keys(aufgeloesterMonat(basisBetrieb(), "2028-02")).length).toBe(29 * 2);

    const mitZellen = basisBetrieb({
      entwurfAbweichungen: {
        "p1|2026-12-31": { wert: "F", basis: "-", herkunft: "mensch", am: "2026-12-20T08:00:00Z", von: "l1" },
        "p1|2027-01-01": { wert: "S", basis: "-", herkunft: "mensch", am: "2026-12-20T08:00:00Z", von: "l1" },
      },
      entwuerfe: {
        "2026-12": { status: "offen", basisVersion: 1, entwurf: `sha256:${"0".repeat(64)}`, geaendertAm: "2026-12-20T08:00:00Z", zurPruefung: null },
        "2027-01": { status: "offen", basisVersion: 1, entwurf: `sha256:${"0".repeat(64)}`, geaendertAm: "2026-12-20T08:00:00Z", zurPruefung: null },
      },
    });
    const verf = verfalleneEntfernen(mitZellen, "2026-12-31");
    expect(verf.zahl).toBe(1);
    expect(verf.mandant.entwurfAbweichungen["p1|2026-12-31"]).toBeUndefined();
    expect(verf.mandant.entwurfAbweichungen["p1|2027-01-01"]).toBeDefined();
    expect(verf.mandant.entwuerfe["2026-12"]).toBeUndefined();

    const mp = migrationsplan(basisBetrieb({ einstellungen: { entwurfsmodell: { aktiv: true } } }), "2026-12-31");
    expect(mp.monate[0].ym).toBe("2026-12");
    expect(mp.monate[1].ym).toBe("2027-01");
    expect(mp.horizont.fensterBis).toBe("2027-12");

    const alt28 = basisBetrieb({
      einstellungen: { entwurfsmodell: { aktiv: true, am: "2028-01-01T00:00:00Z", von: "l1" } },
      veroeffentlichung: {},
    });
    const h28 = planInhaltHash(aufgeloesterMonat(alt28, "2028-02"));
    alt28.veroeffentlichung["2028-02"] = {
      version: 1, inhalt: h28, am: "2028-02-01T00:00:00Z", von: "l1", rolle: "leitung", art: "veroeffentlichung",
      verlauf: [{ version: 1, art: "veroeffentlichung", am: "2028-02-01T00:00:00Z", von: "l1", inhalt: h28, geaendert: 0 }],
    };
    const neu28 = { ...alt28, abweichungen: { "p1|2028-02-29": "N" } };
    const wh = versionNachWiederherstellung(alt28, neu28, {
      am: "2028-02-29T08:00:00Z",
      heute: "2028-02-29",
      sitzung: { person: "l1", rolle: "leitung" },
    });
    expect(wh.veroeffentlichung["2028-02"].version).toBe(2);
  });

  it("entwurfSchreibenAktion & veroeffentlichenAktion: 2027-01 veröffentlichen, 2026-12 & 2027-02-29 abweisen, 2028-02-29 & DST-Ruhezeit prüfen", async () => {
    expect(ENTWURFSMODELL_AN).toBe(true);
    const baueAktiv = (monate) => {
      const m = basisBetrieb({
        einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4, sollWochenstunden: 40, entwurfsmodell: { aktiv: true, am: "2026-11-01T00:00:00Z", von: "l1" } },
        veroeffentlichung: {},
        freigaben: {},
        entwuerfe: {},
        entwurfAbweichungen: {},
      });
      for (const ym of monate) {
        const h = planInhaltHash(aufgeloesterMonat(m, ym));
        m.veroeffentlichung[ym] = {
          version: 1, inhalt: h, am: "2026-11-01T00:00:00Z", von: "l1", rolle: "leitung", art: "veroeffentlichung",
          verlauf: [{ version: 1, art: "veroeffentlichung", am: "2026-11-01T00:00:00Z", von: "l1", inhalt: h, geaendert: 0 }],
        };
        m.freigaben[ym] = { stand: 1, zeit: "2026-11-01T00:00:00Z", durch: null };
      }
      return m;
    };

    const m = baueAktiv(["2026-12", "2027-01", "2027-02", "2027-03", "2028-02"]);
    const r = await neuerRaum(m);
    const sitz = { rolle: "leitung", person: "l1", bestand: r, betrieb: 0, mandantId: "b1" };
    const st = laden();

    // 2026-12 am 2026-12-31 ist vergangen
    const verg = await entwurfSchreibenAktion({
      store: st,
      sitzung: sitz,
      rumpf: { ym: "2026-12", basisVersion: 1, marke: null, zellen: [{ person: "p1", tag: "2026-12-31", wert: "F" }] },
      jetzt: new Date("2026-12-31T10:00:00Z"),
    }, true);
    expect(verg.daten.code).toBe("vergangen");

    // Nicht-Schaltjahr 2027-02-29 wird abgewiesen
    const schaltBad = await entwurfSchreibenAktion({
      store: st,
      sitzung: sitz,
      rumpf: { ym: "2027-02", basisVersion: 1, marke: null, zellen: [{ person: "p1", tag: "2027-02-29", wert: "F" }] },
      jetzt: new Date("2026-12-31T10:00:00Z"),
    }, true);
    expect(schaltBad.daten.code).toBe("anfrage-ungueltig");

    // 2027-01 am 2026-12-31 schreiben & veröffentlichen
    const e1 = await entwurfSchreibenAktion({
      store: st,
      sitzung: sitz,
      rumpf: { ym: "2027-01", basisVersion: 1, marke: null, zellen: [{ person: "p1", tag: "2027-01-01", wert: "F" }] },
      jetzt: new Date("2026-12-31T10:00:00Z"),
    }, true);
    expect(e1.status).toBe(200);
    const nachE1 = (await B.bestandLesen(st, r)).bestand.mandanten[0];
    const p1 = await veroeffentlichenAktion({
      store: st,
      sitzung: sitz,
      rumpf: { ym: "2027-01", basisVersion: 1, entwurf: nachE1.entwuerfe["2027-01"].entwurf, bestaetigt: true },
      jetzt: new Date("2026-12-31T10:05:00Z"),
    }, true);
    expect(p1.status).toBe(200);
    expect(p1.daten.version).toBe(2);

    // 2027-03 DST: Sa 2027-03-27 S (14-22) -> So 2027-03-28 FK (09-17) = 10 h echte Ruhe -> sperrt Veröffentlichung
    const eDst = await entwurfSchreibenAktion({
      store: st,
      sitzung: sitz,
      rumpf: {
        ym: "2027-03",
        basisVersion: 1,
        marke: null,
        zellen: [
          { person: "p1", tag: "2027-03-27", wert: "S" },
          { person: "p1", tag: "2027-03-28", wert: "FK" },
        ],
      },
      jetzt: new Date("2027-03-01T10:00:00Z"),
    }, true);
    expect(eDst.status).toBe(200);
    const nachEDst = (await B.bestandLesen(st, r)).bestand.mandanten[0];
    const prDst = await veroeffentlichenAktion({
      store: st,
      sitzung: sitz,
      rumpf: { ym: "2027-03", basisVersion: 1, entwurf: nachEDst.entwuerfe["2027-03"].entwurf, bestaetigt: true },
      jetzt: new Date("2027-03-01T10:05:00Z"),
    }, true);
    expect(prDst.status).toBe(409);
    expect(prDst.daten.code).toBe("befund-sperrt");

    // 2028-02-29 am 2028-02-28 schreiben & veröffentlichen
    const eSchalt = await entwurfSchreibenAktion({
      store: st,
      sitzung: sitz,
      rumpf: { ym: "2028-02", basisVersion: 1, marke: null, zellen: [{ person: "p1", tag: "2028-02-29", wert: "F" }] },
      jetzt: new Date("2028-02-28T10:00:00Z"),
    }, true);
    expect(eSchalt.status).toBe(200);
    const nachESchalt = (await B.bestandLesen(st, r)).bestand.mandanten[0];
    expect(entwurfMarke(nachESchalt, "2028-02")).toBe(eSchalt.daten.marke);
    expect(entwurfZellenHash(nachESchalt, "2028-02")).toBe(nachESchalt.entwuerfe["2028-02"].entwurf);
    const pSchalt = await veroeffentlichenAktion({
      store: st,
      sitzung: sitz,
      rumpf: { ym: "2028-02", basisVersion: 1, entwurf: nachESchalt.entwuerfe["2028-02"].entwurf, bestaetigt: true },
      jetzt: new Date("2028-02-28T10:05:00Z"),
    }, true);
    expect(pSchalt.status).toBe(200);
    expect(pSchalt.daten.version).toBe(2);
  });
});
