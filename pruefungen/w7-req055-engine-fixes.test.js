/* ==========================================================================
   W7-REQ055-ENGINE — Regressionstests für:
   1. BUG-REQ055-QUALSCORE-FELD (modul-qualscore.mjs: kanonisches Schema + Legacy-Fallback + Guard)
   2. BUG-REQ055-FUNKTION-SOLL (modul-funktionsdienst.mjs: FUNKTION-QUAL-01 auch bei soll <= 0)
   3. DRIFT-REQ042-KANDIDATEN-MAX (ersatzfakten.mjs & ausfallkette.mjs: FIFO-Sortierung vor Slice)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { modulQualScore } from "../server/lib/modul-qualscore.mjs";
import { funktionsBefunde, funktionsdienstIndex } from "../server/lib/modul-funktionsdienst.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { pruefeRegel } from "../server/lib/regelbaukasten.mjs";
import { ersatzKandidaten, KANDIDATEN_MAX } from "../server/lib/engine/ersatzfakten.mjs";
import { berechneKandidatenRangliste } from "../server/lib/ausfallkette.mjs";
import { simuliereDienstmodell } from "../server/lib/engine/dienstmodell-simulator.mjs";

const EIN = "2026-10-01T08:00:00.000Z";
const TAG = "2026-12-07";
const modulCfg = (an = true) => ({ an, eingeschaltetAm: EIN, geaendertAm: EIN, geaendertVon: "l1" });
const FUNKTION_AKTIV = BRANCHENMODULE.map((x) => (x.id === "funktionsdienst" ? { ...x, status: "vorlaeufig" } : x));

function industrieBetrieb({ betriebsmittel, kompetenzen }) {
  return {
    id: "m-ind",
    pakete: ["industrie"],
    einstellungen: { branchenmodule: { anlagen: modulCfg(true), maschinenqual: modulCfg(true) } },
    ...(betriebsmittel !== undefined ? { betriebsmittel } : {}),
    kompetenzen,
  };
}

describe("BUG-REQ055-QUALSCORE-FELD — modulQualScore Maschinenqualifikation", () => {
  const bm = [
    null,
    undefined,
    "kaputt",
    { id: "an1", art: "anlage", name: "Presse 1" },
    { id: "fz1", art: "fahrzeug", name: "Transporter 1" },
  ];

  it("bewertet kanonisches Schema (art: geraet, betriebsmittelId, befaehigtePerson !== true)", () => {
    const m = industrieBetrieb({
      betriebsmittel: bm,
      kompetenzen: [
        { id: "k-bed", art: "geraet", betriebsmittelId: "an1", befaehigtePerson: false, wiederholungMonate: 12 },
        { id: "k-bef", art: "geraet", betriebsmittelId: "an1", befaehigtePerson: true, wiederholungMonate: 12 },
      ],
    });
    const pMit = { id: "p1", kompetenzNachweise: [{ kompetenzId: "k-bed", ab: "2026-06-01" }] };
    const pNurBef = { id: "p2", kompetenzNachweise: [{ kompetenzId: "k-bef", ab: "2026-06-01" }] };
    const pAbgelaufen = { id: "p3", kompetenzNachweise: [{ kompetenzId: "k-bed", ab: "2024-01-01" }] };
    const pLeer = { id: "p4", kompetenzNachweise: [] };

    expect(modulQualScore(m, pMit, TAG, { id: "F" }, { heute: TAG }).punkte).toBe(16);
    // befähigte Person zählt nach modul-maschinenqual.mjs nicht als Bedienung
    expect(modulQualScore(m, pNurBef, TAG, { id: "F" }, { heute: TAG }).punkte).toBe(-16);
    expect(modulQualScore(m, pAbgelaufen, TAG, { id: "F" }, { heute: TAG }).punkte).toBe(-16);
    expect(modulQualScore(m, pLeer, TAG, { id: "F" }, { heute: TAG }).punkte).toBe(-16);
  });

  it("akzeptiert fehlendes befaehigtePerson als Bedienung, ignoriert alleinige befaehigtePerson, Nicht-Anlagen und falsche Art", () => {
    const mOhneFlag = industrieBetrieb({
      betriebsmittel: bm,
      kompetenzen: [{ id: "k1", art: "geraet", betriebsmittelId: "an1", wiederholungMonate: 12 }],
    });
    expect(modulQualScore(mOhneFlag, { id: "p1", kompetenzNachweise: [{ kompetenzId: "k1", ab: "2026-06-01" }] }, TAG, { id: "F" }, { heute: TAG }).punkte).toBe(16);

    const mNurBef = industrieBetrieb({
      betriebsmittel: bm,
      kompetenzen: [{ id: "k-bef", art: "geraet", betriebsmittelId: "an1", befaehigtePerson: true }],
    });
    expect(modulQualScore(mNurBef, { id: "p1", kompetenzNachweise: [{ kompetenzId: "k-bef", ab: "2026-06-01" }] }, TAG, { id: "F" }, { heute: TAG }).punkte).toBe(0);

    const mFahrzeug = industrieBetrieb({
      betriebsmittel: bm,
      kompetenzen: [
        { id: "k-fz", art: "geraet", betriebsmittelId: "fz1" },
        { id: "k-taet", art: "taetigkeit", betriebsmittelId: "an1" },
      ],
    });
    expect(modulQualScore(mFahrzeug, { id: "p1", kompetenzNachweise: [] }, TAG, { id: "F" }, { heute: TAG }).punkte).toBe(0);

    // Minimal-Fixture ohne betriebsmittel-Liste bewertet kanonische geraet/betriebsmittelId-Einträge ebenfalls
    const mMinimal = industrieBetrieb({
      kompetenzen: [{ id: "k1", art: "geraet", betriebsmittelId: "an1", wiederholungMonate: 12 }],
    });
    expect(modulQualScore(mMinimal, { id: "p1", kompetenzNachweise: [{ kompetenzId: "k1", ab: "2026-06-01" }] }, TAG, { id: "F" }, { heute: TAG }).punkte).toBe(16);
    expect(modulQualScore(mMinimal, { id: "p2", kompetenzNachweise: [] }, TAG, { id: "F" }, { heute: TAG }).punkte).toBe(-16);
  });

  it("erhält Altbestand-Fallback (k.anlageId) und Array.isArray(p.kompetenzNachweise)-Guard", () => {
    const mLegacy = industrieBetrieb({
      kompetenzen: [
        { id: "k-alt", anlageId: "an1", name: "CNC", wiederholungMonate: 12 },
        { id: "k-alt-bef", anlageId: "an1", art: "befaehigt", name: "Prüfer" },
      ],
    });
    expect(modulQualScore(mLegacy, { id: "p1", kompetenzNachweise: [{ kompetenzId: "k-alt", ab: "2026-06-01" }] }, TAG, { id: "F" }, { heute: TAG }).punkte).toBe(16);
    expect(modulQualScore(mLegacy, { id: "p2", kompetenzNachweise: [{ kompetenzId: "k-alt-bef", ab: "2026-06-01" }] }, TAG, { id: "F" }, { heute: TAG }).punkte).toBe(-16);

    // Rollen ohne ausgelieferte Nachweise dürfen nicht pauschal abgewertet werden
    for (const wert of [undefined, null, {}, "ungueltig"]) {
      expect(modulQualScore(mLegacy, { id: "p3", kompetenzNachweise: wert }, TAG, { id: "F" }, { heute: TAG }).punkte).toBe(0);
    }
  });
});

describe("BUG-REQ055-FUNKTION-SOLL — FUNKTION-QUAL-01 auch bei soll <= 0", () => {
  const QUALS = [{ id: "q-op", name: "OP-Fortbildung", fachkraft: false, gueltigMonate: null, nachweisPflicht: false }];
  const qualGueltig = (_m, p, qid) => (p.qualifikationen || []).includes(qid);
  const basis = ({ soll = { F: 2, S: 0 }, quals = QUALS } = {}) => ({
    id: "m-kl",
    pakete: ["klinik"],
    einstellungen: { branchenmodule: { funktionsdienst: { an: true } } },
    funktionsbereiche: [{ id: "op", name: "OP", soll, qualifikationen: ["q-op"] }],
    funktionsPlan: { [`p1|${TAG}`]: "op" },
    qualifikationen: quals,
    personen: [{ id: "p1", status: "aktiv", qualifikationen: [] }],
  });

  it("meldet fehlende Qualifikation bei soll === 0 und fehlendem Soll ohne Besetzungsbefund (mit und ohne Index)", () => {
    const pOhne = { id: "p1", status: "aktiv", qualifikationen: [] };
    const pMit = { id: "p1", status: "aktiv", qualifikationen: ["q-op"] };

    for (const soll of [{ F: 2, S: 0 }, { F: 2 }, { F: 2, S: -1 }]) {
      const m = basis({ soll });
      const idx = funktionsdienstIndex(m);
      const ohneIdx = funktionsBefunde(m, { id: "S" }, TAG, pOhne, [pOhne], { auswerten: pruefeRegel, qualGueltig, heute: TAG, module: FUNKTION_AKTIV });
      const mitIdx = funktionsBefunde(m, { id: "S" }, TAG, pOhne, [pOhne], { auswerten: pruefeRegel, qualGueltig, heute: TAG, module: FUNKTION_AKTIV, index: idx });
      expect(mitIdx).toEqual(ohneIdx);
      expect(ohneIdx.filter((b) => b.regelId === "FUNKTION-BESETZUNG-01")).toEqual([]);
      const q = ohneIdx.filter((b) => b.regelId === "FUNKTION-QUAL-01");
      expect(q).toHaveLength(1);
      expect(q[0]).toMatchObject({ regelId: "FUNKTION-QUAL-01", stufe: "hinweis", art: "branche" });
      expect(q[0].sperrt).not.toBe(true);
      expect(q[0].text).toMatch(/OP-Fortbildung/);

      expect(funktionsBefunde(m, { id: "S" }, TAG, pMit, [pMit], { auswerten: pruefeRegel, qualGueltig, heute: TAG, module: FUNKTION_AKTIV })).toEqual([]);
    }
  });

  it("kennzeichnet unbekannte Qualifikation bei soll === 0 als offen und behält beide Befunde bei soll > 0", () => {
    const pOhne = { id: "p1", status: "aktiv", qualifikationen: [] };
    const mUnbek = basis({ quals: [] });
    const bUnbek = funktionsBefunde(mUnbek, { id: "S" }, TAG, pOhne, [pOhne], { auswerten: pruefeRegel, qualGueltig, heute: TAG, module: FUNKTION_AKTIV });
    expect(bUnbek).toHaveLength(1);
    expect(bUnbek[0]).toMatchObject({ regelId: "FUNKTION-QUAL-01", offen: true, stufe: "hinweis" });

    const mPos = basis();
    const bPos = funktionsBefunde(mPos, { id: "F" }, TAG, pOhne, [pOhne], { auswerten: pruefeRegel, qualGueltig, heute: TAG, module: FUNKTION_AKTIV });
    expect(bPos.map((b) => b.regelId).sort()).toEqual(["FUNKTION-BESETZUNG-01", "FUNKTION-QUAL-01"]);
  });
});

describe("DRIFT-REQ042-KANDIDATEN-MAX — FIFO-Fairness vor Abschneiden auf KANDIDATEN_MAX", () => {
  const DATUM = "2099-05-15";
  const HEUTE = "2099-05-10";

  function grossBetrieb(anzahlKandidaten = 25) {
    const personen = [
      {
        id: "x01", vorname: "Aus", nachname: "Fall", rolle: "mitarbeiter", bereich: "e1",
        qualifikationen: [], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
      },
      ...Array.from({ length: anzahlKandidaten }, (_, i) => {
        const id = `k${String(i + 1).padStart(2, "0")}`;
        return {
          id, vorname: `Vor${id}`, nachname: `Nach${id}`, rolle: "mitarbeiter", bereich: "e1",
          qualifikationen: [], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
        };
      }),
    ];
    return {
      id: "m-gross",
      name: "Grossbetrieb",
      bundesland: "NW",
      einheiten: [{ id: "e1", name: "Einheit 1" }],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
      zyklus: { tage: ["-"] },
      anker: "2099-05-01",
      personen,
      abweichungen: { [`x01|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab1", personId: "x01", art: "krank", von: DATUM, bis: DATUM }],
      krankmeldungen: [],
      erfassung: {},
      einstempeln: {},
      aenderungen: [],
      nachrichten: [],
      einspruenge: [],
      anfragen: [],
      freigaben: {},
      einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 },
    };
  }

  it("berücksichtigt >10 qualifizierte Kandidaten per FIFO vor dem Abschneiden auf KANDIDATEN_MAX", () => {
    const m = grossBetrieb(25);
    const letzte = new Map();
    // k01..k10 wurden gestern angefragt, k11..k20 vor einer Woche, k21..k25 noch nie
    for (let i = 1; i <= 10; i++) letzte.set(`k${String(i).padStart(2, "0")}`, "2099-05-09T08:00:00.000Z");
    for (let i = 11; i <= 20; i++) letzte.set(`k${String(i).padStart(2, "0")}`, "2099-05-02T08:00:00.000Z");

    const erwartet = ["k21", "k22", "k23", "k24", "k25", "k11", "k12", "k13", "k14", "k15"];

    // Standardaufruf ohne internen Pool-Token bleibt (auch mit fremdem direktMax) bei KANDIDATEN_MAX = 10 gedeckelt
    const std = ersatzKandidaten(m, DATUM, "F", /** @type {any} */ ({ direktMax: Infinity }));
    expect(std.direkt).toHaveLength(KANDIDATEN_MAX);
    expect(std.direkt.map((x) => x.personId)).toEqual(["k01", "k02", "k03", "k04", "k05", "k06", "k07", "k08", "k09", "k10"]);

    // Mit FIFO-Map rotieren die noch nie / länger nicht angefragten Kandidaten (>10) nach vorn
    const ekFifo = ersatzKandidaten(m, DATUM, "F", { letzteAnfrageJePerson: letzte });
    expect(ekFifo.direkt).toHaveLength(KANDIDATEN_MAX);
    expect(ekFifo.direkt.map((x) => x.personId)).toEqual(erwartet);

    const rang = berechneKandidatenRangliste(m, DATUM, "F", {
      heute: HEUTE,
      ausfallPersonId: "x01",
      letzteAnfrageJePerson: letzte,
    });
    expect(rang.map((x) => x.personId)).toEqual(erwartet);

    // Unabhängig von der Array-Reihenfolge
    const mRev = { ...m, personen: [...m.personen].reverse() };
    const rangRev = berechneKandidatenRangliste(mRev, DATUM, "F", {
      heute: HEUTE,
      ausfallPersonId: "x01",
      letzteAnfrageJePerson: letzte,
    });
    expect(rangRev.map((x) => x.personId)).toEqual(erwartet);
  });

  it("rückt nach geblockten Top-Kandidaten aus dem Pool >10 bis KANDIDATEN_MAX nach", () => {
    const m = grossBetrieb(25);
    const geblockt = new Set(Array.from({ length: 12 }, (_, i) => `k${String(i + 1).padStart(2, "0")}`));
    const rang = berechneKandidatenRangliste(m, DATUM, "F", {
      heute: HEUTE,
      ausfallPersonId: "x01",
      geblocktePersonen: geblockt,
    });
    expect(rang.map((x) => x.personId)).toEqual(["k13", "k14", "k15", "k16", "k17", "k18", "k19", "k20", "k21", "k22"]);
  });
});

describe("REQ-055 / P0-B — Expliziter Posten-Ausschlussvertrag in simuliereDienstmodell", () => {
  const basisBetrieb = (extra = {}) => ({
    id: "m-posten-sim",
    name: "Objektschutz Test",
    bundesland: "HE",
    anker: "2026-12-07",
    zyklus: { wochen: 1, tage: ["F", "F", "F", "F", "F", "-", "-"] },
    einheiten: [{ id: "e1", name: "Team A", versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } }],
    personen: Array.from({ length: 6 }, (_, i) => ({
      id: `p${i + 1}`,
      vorname: `V${i + 1}`,
      nachname: `N${i + 1}`,
      rolle: "mitarbeiter",
      einheit: "e1",
      imSchichtdienst: true,
      eintritt: "2025-01-01",
      wochenstunden: 40,
      qualifikationen: [],
    })),
    abwesenheiten: [],
    abweichungen: {},
    einstellungen: { ruhezeit: 11, maxFolge: 6 },
    ...extra,
  });

  const modell = { id: "t-posten", name: "Posten-Test", gruppen: 1, versatzTage: 0, dienste: ["F"], tage: ["F", "-"] };

  it("meldet ohne Posten-Dienstarten und ohne Objektposten keinen Ausschlussgrund", () => {
    const sim = simuliereDienstmodell(basisBetrieb(), modell, { stichtag: "2026-12-07", horizont: "vollzyklus", seed: 42, subSeeds: 2 });
    expect(sim.besetzung.postenNichtSimuliert).toBe(0);
    expect(sim.besetzung.objektPostenNichtSimuliert).toBe(0);
    expect(sim.besetzung.postenNichtSimuliertGrund).toBeNull();
  });

  it("weist Legacy-Posten-Dienstarten, WP-19-Objektposten und Kombination ehrlich mit Grund aus und zählt keine Schein-Slots", () => {
    const mNurLegacy = basisBetrieb({
      dienstarten: [
        { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } },
        { id: "PO1", name: "Pforte", kurz: "PT", start: "06:00", ende: "14:00", pause: 30, posten: true, quelle: "F", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      ],
    });
    const simLegacy = simuliereDienstmodell(mNurLegacy, { ...modell, dienste: ["F", "PO1"], tage: ["PO1", "-"] }, { stichtag: "2026-12-07", horizont: "vollzyklus", seed: 42, subSeeds: 2 });
    expect(simLegacy.besetzung.postenNichtSimuliert).toBe(1);
    expect(simLegacy.besetzung.objektPostenNichtSimuliert).toBe(0);
    expect(simLegacy.besetzung.postenNichtSimuliertGrund).toMatch(/1 Posten-Dienstart\(en\)/);
    expect(simLegacy.besetzung.postenNichtSimuliertGrund).not.toMatch(/objektbezogene/);
    // PO1 darf keine Schein-Besetzungsslots erzeugen
    expect(simLegacy.besetzung.slotsGesamt).toBe(10);

    const mNurObjekt = basisBetrieb({
      objekte: [
        { id: "ob1", name: "Nord", posten: [{ id: "po1", name: "Tor", soll: { F: 2 } }, null, /** @type {any} */ ([]), { id: "po2", name: "Streife", soll: { F: 1 } }] },
        null,
      ],
    });
    const simObjekt = simuliereDienstmodell(mNurObjekt, modell, { stichtag: "2026-12-07", horizont: "vollzyklus", seed: 42, subSeeds: 2 });
    expect(simObjekt.besetzung.postenNichtSimuliert).toBe(0);
    expect(simObjekt.besetzung.objektPostenNichtSimuliert).toBe(2);
    expect(simObjekt.besetzung.postenNichtSimuliertGrund).toMatch(/2 objektbezogene\(r\) Posten/);
    expect(simObjekt.besetzung.postenNichtSimuliertGrund).not.toMatch(/Posten-Dienstart/);

    const mBeide = basisBetrieb({
      dienstarten: [
        { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } },
        { id: "PO1", name: "Pforte", kurz: "PT", start: "06:00", ende: "14:00", pause: 30, posten: true, quelle: "F" },
      ],
      objekte: [{ id: "ob1", name: "Nord", posten: [{ id: "po1", name: "Tor", soll: { F: 2 } }] }],
    });
    const simBeide = simuliereDienstmodell(mBeide, modell, { stichtag: "2026-12-07", horizont: "vollzyklus", seed: 42, subSeeds: 2 });
    expect(simBeide.besetzung.postenNichtSimuliert).toBe(1);
    expect(simBeide.besetzung.objektPostenNichtSimuliert).toBe(1);
    expect(simBeide.besetzung.postenNichtSimuliertGrund).toMatch(/1 Posten-Dienstart\(en\) .* 1 objektbezogene\(r\) Posten/);
  });
});
