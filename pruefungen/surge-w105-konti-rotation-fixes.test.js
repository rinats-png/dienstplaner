// zeit-ok: Deterministische feste Systemzeit via vi.useFakeTimers({ toFake: ["Date"] }) + vi.setSystemTime.
/* ==========================================================================
   SURGE-W105 — Fixes für alle 3 echten Befunde aus SURGE-W82
     1. modul-kontimodelle.mjs: versatzVorschlag & kontiSchichtfolge fail-closed
        bei Infinity/NaN/<=0, negativen Teilern und reiner Freischicht-Folge ["-","-"].
     2. modul-kontimodelle.mjs: jahresabgleich fail-closed bei ungültigen
        kennzahlen.wochenstunden (Infinity/NaN/null/<0); dauerH zieht Pause
        analog dauerAm / dauer ab.
     3. modul-rotation.mjs & einsatz-ueberlagerung.mjs: identische Tie-Break-Regel
        bei taggleichem Überlappungsbeginn (a.von === b.von) über Bereichsrechnung
        (bereich.mjs), Lesesicht (sicht.mjs) und Schreibgrenzen (rechte.mjs).
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  KONTI_AUSGLEICH_TAGE_MAX,
  KONTI_GRENZEN,
  jahresabgleich,
  kontiKennzahlen,
  kontiSchichtfolge,
  kontiZeitraumStunden,
  versatzVorschlag,
} from "../server/lib/modul-kontimodelle.mjs";
import {
  UEBER_JE_PERSON_MAX,
  einheitAm as rotationEinheitAm,
  einsatzSegmente,
  rotationIndex,
} from "../server/lib/modul-rotation.mjs";
import { abschnitteUeberlagern, betriebMitEinsatz } from "../server/lib/einsatz-ueberlagerung.mjs";
import { besetzungEinheit, einsatzEinheitAm } from "../server/lib/engine/bereich.mjs";
import { zugehoerigkeitsAbschnitte } from "../server/lib/sicht.mjs";
import { bestandFuerRolle, schichtBereich, zusammenfuehren } from "../server/lib/rechte.mjs";
import { VERSION } from "../src/migration.js";

describe("SURGE-W105 (1): modul-kontimodelle — versatzVorschlag & kontiSchichtfolge fail-closed", () => {
  it("weist leere Freischicht-Folgen [\"-\",\"-\"] in versatzVorschlag fail-closed ab", () => {
    for (const freiFolge of [["-"], ["-", "-"], ["-", "-", "-", "-"], ["", "-"]]) {
      const res = versatzVorschlag(freiFolge, 2);
      expect(res, JSON.stringify(freiFolge)).toMatchObject({
        versatzTage: null,
        gleichmaessig: false,
      });
      expect(typeof res.grund).toBe("string");
      expect(res.grund.length).toBeGreaterThan(5);
    }
  });

  it("weist <= 0 (inkl. negativer Teiler), NaN, Nicht-Ganzzahlen, > gruppenMax und ±Infinity in versatzVorschlag ohne Endlosschleife/Negativversatz ab", () => {
    const folge4 = ["F", "S", "N", "-"];
    for (const badGruppen of [
      0, -1, -2, -4, -8, NaN, 1.5, 2.25,
      KONTI_GRENZEN.gruppenMax + 1,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      null, undefined, "4",
    ]) {
      const res = versatzVorschlag(folge4, /** @type {any} */ (badGruppen));
      expect(res, `gruppen=${String(badGruppen)}`).toMatchObject({
        versatzTage: null,
        gleichmaessig: false,
      });
      expect(typeof res.grund).toBe("string");
    }

    for (const badTage of [null, undefined, [], [123], ["ZU_LANGER_DIENSTCODE_13"], new Array(KONTI_GRENZEN.zyklusMax + 1).fill("F")]) {
      const res = versatzVorschlag(/** @type {any} */ (badTage), 2);
      expect(res).toMatchObject({ versatzTage: null, gleichmaessig: false });
    }
  });

  it("weist Infinity, NaN, <= 0, Überlängen und ungültige Modelle (negatives versatzTage) in kontiSchichtfolge fail-closed mit [] ab", () => {
    const gueltig = { tage: ["F", "S", "N", "-"], gruppen: 2, versatzTage: 2 };
    expect(kontiSchichtfolge(gueltig, 4)).toEqual([["F", "S", "N", "-"], ["N", "-", "F", "S"]]);
    expect(kontiSchichtfolge(gueltig, 366)).toHaveLength(2);
    expect(kontiSchichtfolge(gueltig, 366)[0]).toHaveLength(366);

    for (const badTageAnzahl of [
      0, -1, -30, 1.5, NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      KONTI_AUSGLEICH_TAGE_MAX + 1,
      null, undefined, "4",
    ]) {
      expect(kontiSchichtfolge(gueltig, /** @type {any} */ (badTageAnzahl)), `anzahlTage=${String(badTageAnzahl)}`).toEqual([]);
    }

    for (const badModell of [
      null,
      undefined,
      { ...gueltig, versatzTage: -1 },
      { ...gueltig, versatzTage: -4 },
      { ...gueltig, versatzTage: NaN },
      { ...gueltig, versatzTage: Number.POSITIVE_INFINITY },
      { ...gueltig, gruppen: 0 },
      { ...gueltig, gruppen: -2 },
      { ...gueltig, gruppen: Number.POSITIVE_INFINITY },
      { ...gueltig, tage: [] },
    ]) {
      expect(kontiSchichtfolge(/** @type {any} */ (badModell), 4)).toEqual([]);
    }
  });
});

describe("SURGE-W105 (2): modul-kontimodelle — jahresabgleich fail-closed & dauerH Pausenabzug", () => {
  it("weist Infinity, -Infinity, NaN, null, undefined und negative wochenstunden in jahresabgleich fail-closed ab", () => {
    const modell = { tage: ["F", "S", "N", "-"], gruppen: 4, versatzTage: 1, vollkonti: true };
    const zeiten = {
      F: { start: "06:00", ende: "14:00" },
      S: { start: "14:00", ende: "22:00" },
      N: { start: "22:00", ende: "06:00" },
    };

    for (const badKennzahlen of [
      null,
      undefined,
      {},
      { wochenstunden: Number.POSITIVE_INFINITY },
      { wochenstunden: Number.NEGATIVE_INFINITY },
      { wochenstunden: Number.NaN },
      { wochenstunden: null },
      { wochenstunden: undefined },
      { wochenstunden: -0.01 },
      { wochenstunden: -40 },
      { wochenstunden: "42" },
    ]) {
      const rStandard = jahresabgleich(/** @type {any} */ (badKennzahlen), 40, 8);
      expect(rStandard, JSON.stringify(badKennzahlen)).toMatchObject({ offen: true, eingetragen: false });
      expect(rStandard).not.toHaveProperty("differenzJahr");
      expect(rStandard).not.toHaveProperty("freischichtenVorschlag");

      const rJahr = jahresabgleich(/** @type {any} */ (badKennzahlen), 40, 8, { jahr: 2027 });
      expect(rJahr).toMatchObject({ offen: true, eingetragen: false });

      const rExakt = jahresabgleich(/** @type {any} */ (badKennzahlen), 40, 8, {
        jahr: 2027,
        modell,
        dienstzeiten: zeiten,
      });
      expect(rExakt).toMatchObject({ offen: true, eingetragen: false });
    }

    // 0 Wochenstunden (echte Zahl 0) bleibt als regulärer Grenzfall gültig
    expect(jahresabgleich({ wochenstunden: 0 }, 40, 8)).toEqual({
      offen: false,
      differenzJahr: -2080,
      freischichtenVorschlag: 0,
      eingetragen: false,
    });
  });

  it("zieht in kontiKennzahlen ohne stichtag (dauerH) die Pause analog dauerAm und kontiZeitraumStunden ab", () => {
    const modell5 = { tage: ["F", "F", "F", "F", "F", "-", "-"], gruppen: 1, versatzTage: 0, vollkonti: false };
    const zeitenMitPause = {
      F: { start: "06:00", ende: "14:30", pause: 30 }, // 8,5 h brutto -> 8,0 h netto
      K: { start: "06:00", ende: "14:00", pause: 30 }, // 8,0 h brutto -> 7,5 h netto
      GD: { start: "07:00", ende: "11:00", pause: 30, zweiterAbschnitt: { start: "16:00", ende: "20:00" } }, // 8,0 h brutto -> 7,5 h netto
    };

    const kOhneStichtag = kontiKennzahlen(modell5, zeitenMitPause);
    const kMitStichtag = kontiKennzahlen(modell5, zeitenMitPause, { stichtag: "2027-06-07" });
    expect(kOhneStichtag.wochenstunden).toBe(40);
    expect(kOhneStichtag.wochenstunden).toBe(kMitStichtag.wochenstunden);

    const modellK = { tage: ["K", "K", "K", "K", "K", "-", "-"], gruppen: 1, versatzTage: 0, vollkonti: false };
    expect(kontiKennzahlen(modellK, zeitenMitPause).wochenstunden).toBe(37.5);
    expect(kontiKennzahlen(modellK, zeitenMitPause, { stichtag: "2027-06-07" }).wochenstunden).toBe(37.5);
    expect(kontiZeitraumStunden(modellK, zeitenMitPause, { von: "2027-06-07", bis: "2027-06-13" }).istStunden).toBe(37.5);

    const modellGd = { tage: ["GD", "-", "-", "-", "-", "-", "-"], gruppen: 1, versatzTage: 0, vollkonti: false };
    expect(kontiKennzahlen(modellGd, zeitenMitPause).wochenstunden).toBe(7.5);
    expect(kontiKennzahlen(modellGd, zeitenMitPause, { stichtag: "2027-06-07" }).wochenstunden).toBe(7.5);

    // Korrupte oder überlange Pause erzeugt keine NaN- oder Negativstunden
    const korruptPause = {
      A: { start: "06:00", ende: "07:00", pause: 120 },
      B: { start: "06:00", ende: "14:00", pause: -30 },
      C: { start: "06:00", ende: "14:00", pause: Number.NaN },
      D: { start: "06:00", ende: "14:00", pause: Number.POSITIVE_INFINITY },
    };
    expect(kontiKennzahlen({ tage: ["A"], gruppen: 1, versatzTage: 0 }, korruptPause).wochenstunden).toBe(0);
    expect(kontiKennzahlen({ tage: ["B"], gruppen: 1, versatzTage: 0 }, korruptPause).wochenstunden).toBe(56);
    expect(kontiKennzahlen({ tage: ["C"], gruppen: 1, versatzTage: 0 }, korruptPause).wochenstunden).toBe(56);
    expect(kontiKennzahlen({ tage: ["D"], gruppen: 1, versatzTage: 0 }, korruptPause).wochenstunden).toBe(56);
  });
});

describe("SURGE-W105 (3): modul-rotation vs. einsatz-ueberlagerung — Tie-Break-Parität bei a.von === b.von", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-04-15T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const EINHEITEN = [
    { id: "e1", name: "Innere", bedarf: { F: { mo_do: 1, fr: 1, sa: 1, so: 1 } } },
    { id: "e2", name: "Chirurgie", bedarf: { F: { mo_do: 1, fr: 1, sa: 1, so: 1 } } },
    { id: "e3", name: "Intensiv", bedarf: { F: { mo_do: 1, fr: 1, sa: 1, so: 1 } } },
  ];

  const bauePerson = (id, rolle, einheitId) => ({
    id,
    vorname: `V${id}`,
    nachname: `N${id}`,
    rolle,
    status: "aktiv",
    eintritt: "2024-01-01",
    austritt: null,
    wochenstunden: 40,
    imSchichtdienst: true,
    bereich: rolle === "leitung" ? "ALLE" : einheitId,
    zugehoerigkeit: [{ ab: "2024-01-01", einheitId }],
  });

  function baueBestand(rotListe, probeTage) {
    const rotationen = Object.fromEntries(rotListe.map((e) => [`${e.id}|${e.von}`, e]));
    const abweichungen = Object.fromEntries(probeTage.map((t) => [`ae|${t}`, "F"]));
    const wuensche = probeTage.map((t) => ({ id: `w-${t}`, personId: "ae", datum: t, art: "moechte" }));
    const m = {
      id: "m1",
      name: "Klinik",
      pakete: ["klinik"],
      bundesland: "NW",
      einheiten: structuredClone(EINHEITEN),
      dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 0, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
      einstellungen: { branchenmodule: { rotation: { an: true } } },
      personen: [
        bauePerson("lt", "leitung", "e1"),
        bauePerson("s1", "subplaner", "e1"),
        bauePerson("s2", "subplaner", "e2"),
        bauePerson("s3", "subplaner", "e3"),
        bauePerson("ae", "mitarbeiter", "e1"),
      ],
      zyklus: { wochen: 1, tage: [null, null, null, null, null, null, null] },
      anker: "2026-01-05",
      rotationen,
      abweichungen,
      abwesenheiten: [],
      erfassung: {},
      wuensche,
      einstempeln: {},
      nachrichten: [],
      protokoll: [],
    };
    return { version: VERSION, stand: 1, session: null, mandanten: [m] };
  }

  function pruefeVolleParitaet(rotListe, probeTage) {
    const bestand = baueBestand(rotListe, probeTage);
    const m = bestand.mandanten[0];
    const idx = rotationIndex(m.rotationen);
    const ae = m.personen.find((p) => p.id === "ae");
    const aeUeberlagert = betriebMitEinsatz(m).personen.find((p) => p.id === "ae");
    const abschnitte = zugehoerigkeitsAbschnitte(aeUeberlagert);

    const svSicht = {
      e1: bestandFuerRolle(bestand, { rolle: "subplaner", person: "s1", betrieb: 0 }).mandanten[0],
      e2: bestandFuerRolle(bestand, { rolle: "subplaner", person: "s2", betrieb: 0 }).mandanten[0],
      e3: bestandFuerRolle(bestand, { rolle: "subplaner", person: "s3", betrieb: 0 }).mandanten[0],
    };
    const svSchreib = {
      e1: schichtBereich(m, { person: "s1" }),
      e2: schichtBereich(m, { person: "s2" }),
      e3: schichtBereich(m, { person: "s3" }),
    };

    for (const tag of probeTage) {
      const ausRotOhneIdx = rotationEinheitAm(m.rotationen, "ae", tag);
      const ausRotMitIdx = rotationEinheitAm(m.rotationen, "ae", tag, idx);
      expect(ausRotMitIdx, `Index-Parität am ${tag}`).toBe(ausRotOhneIdx);

      const erwartet = ausRotOhneIdx || "e1";
      // 1. Bereichsrechnung (bereich.mjs)
      expect(einsatzEinheitAm(m, ae, tag), `bereich.mjs einsatzEinheitAm am ${tag}`).toBe(erwartet);
      for (const eid of ["e1", "e2", "e3"]) {
        expect(besetzungEinheit(m, eid, tag).F.anzahl, `besetzungEinheit ${eid} am ${tag}`).toBe(eid === erwartet ? 1 : 0);
      }

      // 2. Überlagerungsabschnitte & Lesesicht (einsatz-ueberlagerung.mjs + sicht.mjs)
      const treffer = abschnitte.find((a) => a.von <= tag && tag <= a.bis);
      expect(treffer ? treffer.einheitId : null, `zugehoerigkeitsAbschnitte am ${tag}`).toBe(erwartet);
      for (const eid of ["e1", "e2", "e3"]) {
        const siehtWunsch = svSicht[eid].wuensche.some((w) => w.id === `w-${tag}`);
        expect(siehtWunsch, `Lesesicht ${eid} am ${tag}`).toBe(eid === erwartet);
      }

      // 3. Schreibgrenzen (rechte.mjs schichtBereich + zusammenfuehren)
      for (const [eid, svId] of [["e1", "s1"], ["e2", "s2"], ["e3", "s3"]]) {
        expect(svSchreib[eid]("ae", tag), `schichtBereich ${eid} am ${tag}`).toBe(eid === erwartet);
        const leer = { ...bestand, mandanten: [{ ...m, abweichungen: {} }] };
        const sitz = { rolle: "subplaner", person: svId, betrieb: 0 };
        const entwurf = JSON.parse(JSON.stringify(bestandFuerRolle(leer, sitz)));
        entwurf.mandanten[0].abweichungen[`ae|${tag}`] = "F";
        const res = zusammenfuehren(leer, entwurf, sitz);
        expect(!res.verweigert, `zusammenfuehren ${eid} am ${tag}`).toBe(eid === erwartet);
      }
    }
  }

  it("hält Bereichsrechnung, Lesesicht und Schreibgrenzen bei taggleichem Einsatz-Beginn (a.von === b.von) exakt synchron", () => {
    const rLangE2 = { id: "r1", personId: "ae", art: "einsatz", einheitId: "e2", von: "2027-04-01", bis: "2027-04-15" };
    const rKurzE3 = { id: "r2", personId: "ae", art: "einsatz", einheitId: "e3", von: "2027-04-01", bis: "2027-04-10" };
    const tage = ["2027-03-31", "2027-04-01", "2027-04-05", "2027-04-10", "2027-04-11", "2027-04-15", "2027-04-16"];

    // Beide Einfügereihenfolgen prüfen (inkl. Rückfall auf den noch laufenden längeren Einsatz ab 11.04.)
    pruefeVolleParitaet([rLangE2, rKurzE3], tage);
    pruefeVolleParitaet([rKurzE3, rLangE2], tage);
  });

  it("hält Bereichsrechnung, Lesesicht und Schreibgrenzen bei taggleichem bestätigtem Zugehörigkeitswechsel synchron", () => {
    const w1 = {
      id: "w1", personId: "ae", art: "zugehoerigkeit", einheitId: "e2",
      von: "2027-05-01", bis: "2027-05-20", bestaetigt: "2027-04-20", vermerk: "Wechsel Chirurgie",
    };
    const w2 = {
      id: "w2", personId: "ae", art: "zugehoerigkeit", einheitId: "e3",
      von: "2027-05-01", bis: "2027-05-10", bestaetigt: "2027-04-21", vermerk: "Korrektur Intensiv",
    };
    const tage = ["2027-04-30", "2027-05-01", "2027-05-05", "2027-05-10", "2027-05-11", "2027-05-20", "2027-05-21"];

    pruefeVolleParitaet([w1, w2], tage);
    pruefeVolleParitaet([w2, w1], tage);
  });

  it("erhält die Tie-Break-Reihenfolge auch bei > UEBER_JE_PERSON_MAX Einträgen und direktem abschnitteUeberlagern-Aufruf", () => {
    const basis = [{ von: "2024-01-01", bis: "9999-12-31", einheitId: "e1" }];
    const direkt = abschnitteUeberlagern(basis, "e1", [
      { art: "einsatz", von: "2027-04-01", bis: "2027-04-10", einheitId: "e2" },
      { art: "einsatz", von: "2027-04-01", bis: "2027-04-10", einheitId: "e3" },
    ]);
    expect(direkt.find((a) => a.von <= "2027-04-05" && "2027-04-05" <= a.bis)?.einheitId).toBe("e3");

    // > 400 Einträge: ältere historische Einsätze + zwei taggleiche aktuelle Einsätze am Ende
    const viele = [];
    for (let i = 0; i < UEBER_JE_PERSON_MAX + 5; i++) {
      const m = String((i % 9) + 1).padStart(2, "0");
      const d = String((i % 27) + 1).padStart(2, "0");
      const tag = `2025-${m}-${d}`;
      viele.push({ id: `alt-${i}`, personId: "ae", art: "einsatz", einheitId: "e2", von: tag, bis: tag });
    }
    viele.push({ id: "aktuell-1", personId: "ae", art: "einsatz", einheitId: "e2", von: "2027-06-01", bis: "2027-06-10" });
    viele.push({ id: "aktuell-2", personId: "ae", art: "einsatz", einheitId: "e3", von: "2027-06-01", bis: "2027-06-10" });

    const rotationen = Object.fromEntries(viele.map((e) => [`${e.id}|${e.von}`, e]));
    const m = {
      pakete: ["klinik"],
      einstellungen: { branchenmodule: { rotation: { an: true } } },
      rotationen,
    };
    const segs = einsatzSegmente(m).get("ae");
    const ueber = abschnitteUeberlagern(basis, "e1", segs);
    expect(ueber.find((a) => a.von <= "2027-06-05" && "2027-06-05" <= a.bis)?.einheitId)
      .toBe(rotationEinheitAm(rotationen, "ae", "2027-06-05"));
  });
});
