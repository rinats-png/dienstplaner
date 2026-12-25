/* ==========================================================================
   P28-C14 — Fail-closed Randfälle: 16.02 Rotationen, 16.03 Objektposten/
   Objektbericht/Anlagenbindung und 10.03 Funktionsdienste.

   Prüft leere/nur-Leerraum-IDs, NaN/null/undefined-Kennungen, ungültige
   Kalenderdaten, fehlende/unbekannte Qualifikationen, fehlende Stichtage,
   Cross-Standort-/Cross-Betrieb-Schutz sowie Waisenschutz ohne Änderungen an
   Bestandsdaten. Ausschließlich synthetische Daten.
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  pruefeRotationEintrag, rotationWirksam, rotationIndex, rotationUnbestaetigt,
  rotationZusammen, rotationEinheitenSchutz, rotationVerweise, einheitAm,
  einsatzSegmente, rotationUeberschneidungen, rotationBefunde, rotationZiele,
} from "../server/lib/modul-rotation.mjs";
import {
  pruefeObjekte, pruefePostenPlan, postenBesetzung, postenBefunde,
  postenZusammen, objektEinheitenSchutz, einteilungSetzen,
} from "../server/lib/modul-posten.mjs";
import {
  objektberichtDaten, objektberichtCsv, objektberichtVerdichtung,
} from "../server/lib/modul-objektbericht.mjs";
import {
  bestaetigteDienstzeit, dienstzeitImBetrieb, kontext, DIENSTZEIT_GRUND,
} from "../server/lib/modul-objektbericht-dienstzeit.mjs";
import {
  objektberichtAbfrage, objektberichtErzeugen, OB,
} from "../server/lib/modul-objektberichtweg.mjs";
import {
  ANLAGE_ART, pruefeAnlage, anlagenIndex, anlagenBedarf,
  anlagenPruefBefunde, anlagenZusammen, anlagenWaisenschutz,
} from "../server/lib/modul-anlagen.mjs";
import {
  pruefeFunktionsbereiche, pruefeFunktionsPlan, funktionsdienstIndex,
  funktionsLage, funktionsPlanUnstimmigkeiten, funktionsBereitschaftBefunde,
  funktionsBefunde, funktionsZusammen,
} from "../server/lib/modul-funktionsdienst.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { pruefeRegel } from "../server/lib/regelbaukasten.mjs";

const TAG = "2026-11-02";
const TAG_VOR = "2026-11-01";
const TAG_NACH = "2026-11-05";
const UNGUELTIG_TAG = "2026-02-31";
const MB = { grundlage: "BV (synthetisch)", bestaetigtAm: "2026-11-01T08:00:00.000Z", bestaetigtVon: "pers-lt" };
const AKTIV_ALLE = BRANCHENMODULE.map((x) => (
  ["rotation", "posten", "objektbericht", "anlagen", "funktionsdienst", "bereitschaftsdienst"].includes(x.id)
    ? { ...x, status: "vorlaeufig" } : x
));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-02T12:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("16.02 Rotationen (modul-rotation.mjs)", () => {
  const einheiten = [{ id: "u-a", name: "Einheit A" }, { id: "u-b", name: "Einheit B" }];
  const ein = (extra = {}) => ({
    id: "rot-1", personId: "pers-1", art: "einsatz", einheitId: "u-b", von: TAG, bis: TAG_NACH, ...extra,
  });

  it("weist leere, nur aus Leerraum bestehende oder Trennzeichen-IDs sowie nicht-Array-Einheiten ab", () => {
    expect(pruefeRotationEintrag(ein({ id: "   " }), { einheiten })).toBeTruthy();
    expect(pruefeRotationEintrag(ein({ id: "rot|1" }), { einheiten })).toBeTruthy();
    expect(pruefeRotationEintrag(ein({ personId: "   " }), { einheiten })).toBeTruthy();
    expect(pruefeRotationEintrag(ein({ einheitId: "   " }), { einheiten })).toBeTruthy();
    expect(pruefeRotationEintrag(ein(), { einheiten: null })).toMatch(/Einheit unbekannt/);
  });

  it("weist Bestätigung/Vermerk an Zielen ab", () => {
    expect(pruefeRotationEintrag({
      id: "ziel-1", personId: "pers-1", art: "ziel", einheitId: "u-a", von: TAG, bestaetigt: "kaputt",
    }, { einheiten })).toMatch(/Bestätigung/);
    expect(pruefeRotationEintrag({
      id: "ziel-2", personId: "pers-1", art: "ziel", einheitId: "u-a", von: TAG, vermerk: 123,
    }, { einheiten })).toMatch(/Bestätigung/);
  });

  it("rotationWirksam, rotationIndex, einheitAm und einsatzSegmente sind fail-closed bei korrupten Daten", () => {
    expect(rotationWirksam({ art: "einsatz" })).toBe(false);
    expect(rotationWirksam(ein({ bis: UNGUELTIG_TAG }))).toBe(false);
    expect(rotationWirksam(ein({ von: TAG_NACH, bis: TAG }))).toBe(false);
    expect(rotationWirksam(ein({ personId: "   " }))).toBe(false);
    expect(rotationWirksam({
      id: "z-1", personId: "pers-1", art: "zugehoerigkeit", einheitId: "u-a",
      von: TAG, bis: TAG_VOR, bestaetigt: TAG_VOR, vermerk: "OK OK",
    })).toBe(false);

    const korrupt = {
      "bad-1": { id: "bad-1", personId: null, art: "einsatz", einheitId: "u-a", von: TAG, bis: TAG_NACH },
      "bad-2": { id: "bad-2", personId: "pers-1", art: "einsatz", einheitId: "u-a", von: TAG, bis: "kaputt" },
      "bad-3": { id: "bad-3", personId: "pers-1", art: "zugehoerigkeit", einheitId: "u-a", von: TAG, bis: null, bestaetigt: TAG_VOR },
      "ok-1": ein(),
    };
    const idx = rotationIndex(korrupt);
    expect(einheitAm(korrupt, "pers-1", UNGUELTIG_TAG)).toBeNull();
    expect(einheitAm(korrupt, "pers-1", UNGUELTIG_TAG, idx)).toBeNull();
    expect(einheitAm(korrupt, "   ", TAG)).toBeNull();
    expect(einheitAm(korrupt, Number.NaN, TAG)).toBeNull();
    expect(einheitAm(korrupt, null, TAG)).toBeNull();
    expect(einheitAm(korrupt, "pers-1", TAG)).toBe("u-b");
    expect(einheitAm(korrupt, "pers-1", TAG, idx)).toBe("u-b");

    const m = { pakete: ["klinik"], einstellungen: { branchenmodule: { rotation: { an: true } } }, rotationen: korrupt };
    const seg = einsatzSegmente(m, { module: AKTIV_ALLE });
    expect(seg.get("pers-1")).toHaveLength(2);
    expect(seg.has("null")).toBe(false);
  });

  it("rotationZusammen und Einheiten-Löschschutz koerzieren fehlende/NaN-IDs nicht", () => {
    const neuM = {
      einheiten,
      personen: [{ id: undefined }, { id: Number.NaN }, { id: "   " }],
      rotationen: { [`rot-1|${TAG}`]: ein({ personId: "NaN" }) },
    };
    expect(rotationZusammen(neuM).grund).toMatch(/Person/);

    const wKorrupt = { "k1": { id: "k1", personId: "pers-1", art: "einsatz", einheitId: "NaN", von: TAG, bis: TAG_NACH } };
    expect(rotationVerweise(wKorrupt, Number.NaN)).toBe(0);
    expect(rotationVerweise(wKorrupt, "   ")).toBe(0);
    expect(rotationEinheitenSchutz(
      { einheiten: [], rotationen: wKorrupt },
      { einheiten: [{ id: Number.NaN, name: "Kaputt" }] },
    )).toEqual({});
  });

  it("rotationUnbestaetigt, rotationUeberschneidungen, rotationBefunde und rotationZiele blocken ungültige Filter und leeres bis", () => {
    const w = {
      "r1": ein({ bis: "" }),
      "r2": ein({ id: "rot-2", einheitId: "u-a", von: TAG, bis: TAG_NACH }),
      "z1": { id: "ziel-1", personId: "pers-1", art: "ziel", einheitId: "u-b", von: TAG_VOR },
      "u1": { id: "zug-1", personId: "pers-1", art: "zugehoerigkeit", einheitId: "u-a", von: "ungueltig" },
      "u2": { id: "zug-2", personId: "pers-1", art: "zugehoerigkeit", einheitId: "u-a", von: TAG },
    };
    expect(rotationUnbestaetigt(w, UNGUELTIG_TAG)).toEqual([]);
    expect(rotationUnbestaetigt(w, TAG).map((e) => e.id)).toEqual(["zug-2"]);
    expect(rotationUeberschneidungen(w)).toEqual([]);
    expect(rotationZiele(w, "pers-1", UNGUELTIG_TAG)).toEqual([]);
    expect(rotationZiele(w, "   ", TAG_NACH)).toEqual([]);
    expect(rotationZiele(w, "pers-1", "2026-12-01")[0].erfuellt).toBe(false);

    const m = {
      pakete: ["klinik"],
      einstellungen: { branchenmodule: { rotation: { an: true } } },
      rotationen: {
        "a": ein(),
        "b": ein({ id: "rot-2", einheitId: "u-a" }),
      },
    };
    expect(rotationBefunde(m, { module: AKTIV_ALLE, personId: Number.NaN, tag: TAG })).toEqual([]);
    expect(rotationBefunde(m, { module: AKTIV_ALLE, personId: "   ", tag: TAG })).toEqual([]);
    expect(rotationBefunde(m, { module: AKTIV_ALLE, personId: "pers-1", tag: UNGUELTIG_TAG })).toEqual([]);
    expect(rotationBefunde(m, { module: AKTIV_ALLE, personId: "pers-1", tag: TAG })).toHaveLength(1);
  });
});

describe("16.03 Objektposten (modul-posten.mjs)", () => {
  const standorte = [{ id: "st-1", name: "Nord" }];
  const einheiten = [{ id: "u-1", name: "Team 1", standortId: "st-1" }];
  const objekte = [{
    id: "obj-1", name: "Objekt Nord", standortId: "st-1", einheitId: "u-1",
    posten: [{ id: "po-1", name: "Pforte", soll: { F: 2 }, qualifikationen: ["q-34a"] }],
  }];

  it("schützt gegen Leerraum-IDs, Cross-Standort-Verweise und fehlendes postenPlan beim Löschen", () => {
    expect(pruefeObjekte([{ id: "   ", name: "Leer", posten: [] }])).toBeTruthy();
    expect(pruefePostenPlan({ [`   |${TAG}`]: "po-1" })).toBeTruthy();
    expect(einteilungSetzen({ objekte, postenPlan: {} }, "   ", TAG, "po-1").grund).toMatch(/Person/);

    const fremdStandort = [{ id: "obj-1", name: "Objekt Fremd", standortId: "st-fremd", posten: [] }];
    expect(postenZusammen({ standorte, einheiten, objekte: fremdStandort }).grund).toMatch(/Standort unbekannt/);
    expect(postenZusammen({ standorte, einheiten, objekte }).grund).toBeUndefined();

    const alt = { objekte, postenPlan: { [`pers-1|${TAG}`]: "po-1" } };
    expect(postenZusammen({ objekte: [] }, alt).grund).toMatch(/entfernter Posten/);

    expect(objektEinheitenSchutz(
      { einheiten: [], objekte: [{ id: "obj-x", name: "X", einheitId: Number.NaN, posten: [] }] },
      { einheiten: [{ id: Number.NaN, name: "Kaputt" }] },
    )).toEqual({});
  });

  it("postenBesetzung und postenBefunde sind fail-closed bei ungültigem Datum, NaN-Person, leerer Qualifikation und falschem Stichtag", () => {
    const m = {
      pakete: ["sicherheit"],
      einstellungen: { branchenmodule: { posten: { an: true } } },
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
      qualifikationen: [{ id: "q-34a", name: "Sachkunde" }, {}],
      objekte: [{
        id: "obj-1", name: "Objekt Nord",
        posten: [{ id: "po-1", name: "Pforte", soll: { F: 2 }, qualifikationen: ["q-34a", undefined] }],
      }],
      postenPlan: {
        [`undefined|${TAG}`]: "po-1",
        [`pers-1|${TAG}`]: "po-1",
        [`pers-1|${UNGUELTIG_TAG}`]: "po-1",
      },
    };
    const besUngueltig = postenBesetzung(m, UNGUELTIG_TAG, "F", [{ id: "pers-1" }]);
    expect(besUngueltig.nachPosten.size).toBe(0);
    const besKorrupt = postenBesetzung(m, TAG, "F", [{}, { id: Number.NaN }, { id: "   " }]);
    expect(besKorrupt.nachPosten.size).toBe(0);

    const da = { id: "F", start: "06:00", ende: "14:00" };
    const qualGueltig = () => true;
    expect(postenBefunde(m, da, UNGUELTIG_TAG, { id: "pers-1" }, [{ id: "pers-1" }], {
      auswerten: pruefeRegel, qualGueltig, heute: TAG, module: AKTIV_ALLE,
    })).toEqual([]);
    expect(postenBefunde(m, da, TAG, { id: Number.NaN }, [{ id: Number.NaN }], {
      auswerten: pruefeRegel, qualGueltig, heute: TAG, module: AKTIV_ALLE,
    })).toEqual([]);

    const b = postenBefunde(m, da, TAG, { id: "pers-1" }, [{ id: "pers-1" }], {
      auswerten: pruefeRegel, qualGueltig, heute: UNGUELTIG_TAG, module: AKTIV_ALLE,
    });
    expect(b.filter((x) => x.regelId === "POSTEN-QUAL-01")).toHaveLength(2);
    expect(b.filter((x) => x.regelId === "POSTEN-QUAL-01").every((x) => x.offen === true)).toBe(true);
  });
});

describe("16.03 Objektbericht, Dienstzeit und Weg", () => {
  const basisM = (extra = {}) => ({
    id: "bet-1",
    pakete: ["sicherheit"],
    einstellungen: { branchenmodule: { posten: { an: true }, objektbericht: { an: true, mitbestimmung: MB } } },
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
    personen: [{ id: "pers-1", rolle: "leitung", status: "aktiv", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "u-1" }] }, {}],
    objekte: [{ id: "obj-1", name: "Nord", posten: [{ id: "po-1", name: "Pforte", soll: { F: 3 }, qualifikationen: [] }] }, {}],
    postenPlan: { [`pers-1|${TAG}`]: "po-1" },
    erfassung: { [`pers-1|${TAG}`]: { start: "06:00", ende: "14:00", bestaetigt: true } },
    abweichungen: { [`pers-1|${TAG}`]: "F" },
    wachbuch: { "w1": { id: "wb-1", datum: TAG, uhrzeit: null, objektId: "obj-1", art: "kontrollgang" } },
    ...extra,
  });

  it("objektberichtDaten, CSV und Verdichtung bleiben fail-closed bei fehlenden/NaN-Werten", () => {
    const m = basisM();
    expect(objektberichtDaten(m, { objektId: undefined, von: TAG, bis: TAG, zugriff: "voll", dienstzeit: () => [] }).code).toBe("objekt");
    expect(objektberichtDaten(m, { objektId: "   ", von: TAG, bis: TAG, zugriff: "voll", dienstzeit: () => [] }).code).toBe("objekt");

    const rNichtArray = objektberichtDaten(m, { objektId: "obj-1", von: TAG, bis: TAG, zugriff: "voll", dienstzeit: () => "kaputt" });
    expect(rNichtArray.tage[0].zeilen[0]).toMatchObject({ status: "ungeklärt", ist: null, fehlt: null });
    expect(rNichtArray.ereignisse).toEqual([]);

    const rNaN = objektberichtDaten(m, { objektId: "obj-1", von: TAG, bis: TAG, zugriff: "voll", dienstzeit: () => [Number.NaN] });
    expect(rNaN.tage[0].zeilen[0]).toMatchObject({ status: "ungeklärt", ist: null, fehlt: null });

    expect(objektberichtCsv({})).toBe("");
    const v = objektberichtVerdichtung({
      tage: [{ datum: TAG, zeilen: [{ posten: "po-1", name: "Pforte", soll: 3, ist: Number.NaN, fehlt: 0, status: "ok" }] }],
    });
    expect(v.ungeklaert).toBe(1);
    expect(v.posten[0].ist).toBe(0);
  });

  it("bestaetigteDienstzeit und dienstzeitImBetrieb blocken NaN/Leer-IDs und Nicht-String-Uhrzeiten", () => {
    const m = basisM();
    expect(bestaetigteDienstzeit(null, "pers-1", TAG).grund).toBe(DIENSTZEIT_GRUND.KEIN_ZUGRIFF);
    const ctx = kontext();
    for (const badId of [undefined, null, "", "   ", Number.NaN]) {
      expect(bestaetigteDienstzeit(m, badId, TAG).grund).toBe(DIENSTZEIT_GRUND.PERSON_UNBEKANNT);
      expect(bestaetigteDienstzeit(m, badId, TAG, ctx).grund).toBe(DIENSTZEIT_GRUND.PERSON_UNBEKANNT);
    }
    const mSpoof = basisM({
      erfassung: { [`pers-1|${TAG}`]: { start: { toString: () => "06:00" }, ende: "14:00", bestaetigt: true } },
    });
    expect(bestaetigteDienstzeit(mSpoof, "pers-1", TAG).grund).toBe(DIENSTZEIT_GRUND.ZEITEN_UNVOLLSTAENDIG);
    expect(dienstzeitImBetrieb(m, TAG, undefined).grund).toBe(DIENSTZEIT_GRUND.DIENST_UNBEKANNT);
    expect(dienstzeitImBetrieb(m, TAG, "F", kontext(), Number.NaN).grund).toBe(DIENSTZEIT_GRUND.OBJEKT_UNBEKANNT);
  });

  it("objektberichtAbfrage und objektberichtErzeugen prüfen Leerraum-Objekt, Format und Betriebsgleichheit", () => {
    expect(objektberichtAbfrage(new URLSearchParams(`objekt=%20%20&von=${TAG}&bis=${TAG}`))).toHaveProperty("fehler");
    const m = basisM();
    expect(objektberichtErzeugen({ rolle: "leitung", roh: m, sicht: m, abfrage: null, liste: AKTIV_ALLE })).toMatchObject({ status: 400, code: OB.ANGABE });
    expect(objektberichtErzeugen({
      rolle: "leitung", roh: m, sicht: m, abfrage: { objekt: "obj-1", von: TAG, bis: TAG, format: "pdf" }, liste: AKTIV_ALLE,
    })).toMatchObject({ status: 400, code: OB.ANGABE });
    expect(objektberichtErzeugen({
      rolle: "leitung", roh: m, sicht: { ...m, id: "bet-2" }, abfrage: { objekt: "obj-1", von: TAG, bis: TAG, format: "json" }, liste: AKTIV_ALLE,
    })).toMatchObject({ status: 403, code: OB.ROLLE });
  });
});

describe("16.03 Anlagenbindung (modul-anlagen.mjs)", () => {
  const presse = {
    id: "anl-1", art: ANLAGE_ART, name: "Presse",
    mindestBesetzung: { F: 2 },
    laufzeit: { wochentage: [true, true, true, true, true, false, false] },
  };

  it("weist leere Dienstart-Schlüssel ab und schützt gegen NaN/Prototype-DienstIDs, null-Personen und korrupte Bestands-IDs", () => {
    expect(pruefeAnlage({ ...presse, mindestBesetzung: { "   ": 1 } })).toMatch(/Dienstart-Kennung/);
    const m = {
      pakete: ["industrie"],
      einstellungen: { branchenmodule: { anlagen: { an: true } } },
      betriebsmittel: [presse],
    };
    const idx = anlagenIndex(m);
    for (const bad of [null, undefined, "", "   ", Number.NaN, "toString"]) {
      expect(anlagenBedarf(m, TAG, bad)).toEqual({ summe: 0, offen: false, anlagen: [] });
      expect(anlagenBedarf(m, TAG, bad, idx)).toEqual({ summe: 0, offen: false, anlagen: [] });
    }
    expect(anlagenPruefBefunde(m, TAG, "F", "Früh", [null, { id: "pers-1" }], { auswerten: pruefeRegel, module: AKTIV_ALLE })).toHaveLength(1);

    const alt = { betriebsmittel: [{ art: ANLAGE_ART, name: "Kaputt", mindestBesetzung: { F: -1 } }] };
    const neu = { betriebsmittel: [{ id: Number.NaN, art: ANLAGE_ART, name: "Kaputt", mindestBesetzung: { F: -1 } }] };
    expect(anlagenZusammen(neu, alt).grund).toMatch(/Mindestbesetzung/);

    expect(anlagenWaisenschutz(
      { betriebsmittel: [], kompetenzen: [{ id: "k1", name: "K1", betriebsmittelId: Number.NaN }] },
      { betriebsmittel: [{ id: Number.NaN, art: ANLAGE_ART, name: "Kaputt" }] },
    )).toEqual({});
  });
});

describe("10.03 Funktionsdienste (modul-funktionsdienst.mjs)", () => {
  const bereiche = [{ id: "op", name: "OP", soll: { F: 2 }, qualifikationen: ["q-op", undefined] }];
  const mBasis = (extra = {}) => ({
    pakete: ["klinik"],
    einstellungen: { branchenmodule: { funktionsdienst: { an: true }, bereitschaftsdienst: { an: true } } },
    funktionsbereiche: bereiche,
    qualifikationen: [{ id: "q-op", name: "OP-Schein" }, {}],
    personen: [{ id: "pers-1", status: "aktiv", eintritt: "2020-01-01" }, {}],
    funktionsPlan: { [`pers-1|${TAG}`]: "op", [`undefined|${TAG}`]: "op", [`pers-1|${UNGUELTIG_TAG}`]: "op" },
    bereitschaft: { [`pers-1|${TAG}`]: { beginn: "06:00", ende: "14:00" } },
    ...extra,
  });

  it("weist Leerraum-IDs, leere Soll-Schlüssel und korrupte Verweise ab", () => {
    expect(pruefeFunktionsbereiche([{ id: "   ", name: "Leer" }])).toBeTruthy();
    expect(pruefeFunktionsbereiche([{ id: "op", name: "OP", soll: { "   ": 1 } }])).toBeTruthy();
    expect(pruefeFunktionsPlan({ [`   |${TAG}`]: "op" })).toBeTruthy();
    expect(funktionsZusammen({
      funktionsbereiche: [{ id: "op", name: "OP", soll: { F: 2 }, qualifikationen: ["q-op"] }],
      personen: [{ id: Number.NaN }, { id: "   " }],
      funktionsPlan: { [`NaN|${TAG}`]: "op" },
    }).grund).toMatch(/Person/);
  });

  it("funktionsLage, Unstimmigkeiten, Bereitschafts- und Funktionsbefunde bleiben fail-closed", () => {
    const m = mBasis();
    const idx = funktionsdienstIndex(m);
    expect(funktionsLage(m, TAG, Number.NaN, [{ id: "pers-1" }])).toEqual([]);
    expect(funktionsLage(m, UNGUELTIG_TAG, "F", [{ id: "pers-1" }])[0].status).toBe("ungeklaert");
    expect(funktionsLage(m, TAG, "F", [{ id: Number.NaN }, { id: "   " }, { id: "pers-1" }])[0].ist).toEqual(["pers-1"]);

    expect(funktionsPlanUnstimmigkeiten(m, TAG, Number.NaN)).toEqual({ unbekannt: 0, nichtImDienst: 0, abwesend: 0 });
    expect(funktionsPlanUnstimmigkeiten(m, TAG, "op", idx)).toEqual(funktionsPlanUnstimmigkeiten(m, TAG, "op"));

    const da = { id: "F", start: "06:00", ende: "14:00" };
    expect(funktionsBereitschaftBefunde(m, da, TAG, { id: Number.NaN }, { module: AKTIV_ALLE, index: idx })).toEqual([]);
    expect(funktionsBefunde(m, { id: "   " }, TAG, { id: "pers-1" }, [{ id: "pers-1" }], {
      auswerten: pruefeRegel, qualGueltig: () => true, heute: TAG, module: AKTIV_ALLE, index: idx,
    })).toEqual([]);

    const b = funktionsBefunde(m, da, TAG, { id: "pers-1" }, [{ id: "pers-1" }, { id: Number.NaN }], {
      auswerten: pruefeRegel, qualGueltig: () => true, heute: UNGUELTIG_TAG, module: AKTIV_ALLE, index: idx,
    });
    expect(b.some((x) => x.regelId === "FUNKTION-BESETZUNG-01" && /1 von 2/.test(x.text))).toBe(true);
    expect(b.filter((x) => x.regelId === "FUNKTION-QUAL-01")).toHaveLength(2);
    expect(b.filter((x) => x.regelId === "FUNKTION-QUAL-01").every((x) => x.offen === true)).toBe(true);
  });
});
