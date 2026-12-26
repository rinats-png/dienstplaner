/* ==========================================================================
   Regressionstests W-BUG-D: FB3-19, FB3-09, FB3-11, FB3-18

   - FB3-19: modul-anlagen echte Kalenderdatumsprüfung (z. B. kein 2026-02-31)
             und modul-maschinenqual / maschinenqual-pflege sauberer ID-Vergleich.
   - FB3-09: modul-kontimodelle DST-Rechnung (Dauer, Nacht, Ruhezeit, Sonntag)
             und echter Ausgleichszeitraum (Schaltjahre, Monatsgrenzen, Jahreswechsel).
   - FB3-11: objektbericht-ausgabe.js an GET /api/objektbericht (mit sauberem
             Offline-/Demo-Rückfall, fail-closed bei HTTP-Absagen).
   - FB3-18: Konflikt- und Speicherstatus-Schutz (409 / veraltet / sichtbarer Status)
             in parameter-pflege, posten-pflege, posten-wechsel und bereichsplan-pflege.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";

const haken = vi.hoisted(() => ({ aktiv: false, werte: [], stelle: 0, dirty: false }));
vi.mock("react", async (echt) => {
  const actual = await echt();
  return {
    ...actual,
    useState: (start) => {
      if (!hookAktiv()) return actual.useState(start);
      const i = haken.stelle++;
      if (!(i in haken.werte)) haken.werte[i] = typeof start === "function" ? start() : start;
      return [haken.werte[i], (x) => { haken.dirty = true; haken.werte[i] = typeof x === "function" ? x(haken.werte[i]) : x; }];
    },
  };
});
function hookAktiv() { return haken.aktiv; }

import {
  ANLAGE_ART, pruefeAnlage, anlagenIndex, anlageLaeuft, anlagenBedarf, anlagenZusammen, anlageVerweise,
} from "../server/lib/modul-anlagen.mjs";
import {
  qualifikationsMatrix, anlagenMerkmale, maschinenqualBefunde, maschinenqualIndex, maschinenqualZusammen,
} from "../server/lib/modul-maschinenqual.mjs";
import { kompetenzenDerAnlage } from "../src/module/maschinenqual-pflege.js";
import {
  kontiKennzahlen, ausgleichsZeitraum, kontiZeitraumStunden, jahresabgleich,
} from "../server/lib/modul-kontimodelle.mjs";
import { kontiAusgleichsHinweis } from "../src/module/kontimodelle-uebernehmen.js";
import { pruefeRegel } from "../src/regelbaukasten.js";
import { kompetenzStand } from "../src/regelwerk.js";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { modulKontext } from "../src/module/zugriff.js";
import {
  objektberichtVorschauServer, objektberichtAusgabeServer, AUSGABE_TEXTE,
} from "../src/module/objektbericht-ausgabe.js";
import * as SP from "../src/speicher.js";
import { NICHT_GESPEICHERT, KONFLIKT_OFFEN } from "../src/module/modul-pflege.js";
import { ModulParameterPflege } from "../src/module/parameter-pflege.js";
import { PostenEinteilung, PostenPflege } from "../src/module/posten-pflege.js";
import { PostenWechsel } from "../src/module/posten-wechsel.js";
import { BereichsZuordnung, BereichsPflege } from "../src/module/bereichsplan-pflege.js";
import { AnlagenPflege } from "../src/module/anlagen-pflege.js";
import { FunktionsEinteilung, FunktionsbereichePflege } from "../src/module/funktionsdienst-pflege.js";
import { funktionsBefunde, funktionsdienstIndex } from "../server/lib/modul-funktionsdienst.mjs";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  SP.ausstehendVerwerfen();
  SP.konfliktLoesen();
  SP.abmelden(true);
  haken.aktiv = false;
  haken.dirty = false;
  haken.werte = [];
  haken.stelle = 0;
});

const antwort = (status, d, headers = {}) => ({
  ok: status < 300,
  status,
  headers: { get: (k) => headers[String(k).toLowerCase()] ?? null },
  json: async () => {
    if (d === undefined) throw new Error("leer");
    return d;
  },
  text: async () => "",
});

const elemente = (e) => (Array.isArray(e) ? e.flatMap(elemente) : e && e.props ? [e, ...elemente(e.props.children)] : []);
const texte = (e) => (Array.isArray(e) ? e.map(texte).join("") : typeof e === "string" || typeof e === "number" ? String(e)
  : e && e.props ? texte(e.props.children) : "");

const rendern = (fn) => {
  haken.aktiv = true;
  try {
    let baum;
    for (let i = 0; i < 4; i++) {
      haken.stelle = 0;
      haken.dirty = false;
      baum = elemente(fn());
      if (!haken.dirty) break;
    }
    return baum;
  } finally {
    haken.aktiv = false;
  }
};

/* ==========================================================================
   FB3-19 — modul-anlagen (Kalenderdatum) & modul-maschinenqual (ID-Vergleich)
   ========================================================================== */
describe("FB3-19: modul-anlagen — echte Kalenderdatumsprüfung", () => {
  const woche = [true, true, true, true, true, false, false];
  const basisAnlage = (ausnahmen) => ({
    id: "anl1",
    art: ANLAGE_ART,
    name: "Presse 1",
    mindestBesetzung: { F: 2 },
    laufzeit: { wochentage: woche, ausnahmen },
  });

  it("weist unechte Kalenderdaten wie 2026-02-31 ab und erlaubt Schaltjahr-Tag 2028-02-29", () => {
    for (const falsch of ["2026-02-31", "2026-02-29", "2026-04-31", "2026-13-01", "2026-00-10", "2026-01-00"]) {
      expect(pruefeAnlage(basisAnlage([{ datum: falsch, laeuft: false }])), falsch).toBeTruthy();
      expect(anlagenZusammen({ betriebsmittel: [basisAnlage([{ datum: falsch, laeuft: false }])] }).grund, falsch).toBeTruthy();
    }
    expect(pruefeAnlage(basisAnlage([{ datum: "2028-02-29", laeuft: true }]))).toBeNull();
    expect(pruefeAnlage(basisAnlage([{ datum: "2024-02-29", laeuft: true }]))).toBeNull();
    expect(pruefeAnlage(basisAnlage([{ datum: "2026-02-30", laeuft: false }]))).toBeTruthy();
    expect(pruefeAnlage(basisAnlage([{ datum: "2026-12-31", laeuft: false }]))).toBeNull();
  });

  it("weist doppelte Ausnahmetage ab und behandelt Altbestand mit nicht-booleschen/widersprüchlichen Laufzeitdaten fail-closed", () => {
    const doppelt = basisAnlage([
      { datum: "2026-05-01", laeuft: true },
      { datum: "2026-05-01", laeuft: false },
    ]);
    expect(pruefeAnlage(doppelt)).toMatch(/doppelt/);
    expect(anlagenZusammen({ betriebsmittel: [doppelt] }).grund).toMatch(/doppelt/);

    expect(anlageLaeuft(doppelt, "2026-05-01")).toEqual({ laeuft: null, offen: true });
    const doppeltM = { betriebsmittel: [doppelt] };
    expect(anlagenBedarf(doppeltM, "2026-05-01", "F")).toMatchObject({ summe: 2, offen: true });
    expect(anlagenBedarf(doppeltM, "2026-05-01", "F", anlagenIndex(doppeltM))).toMatchObject({ summe: 2, offen: true });

    const kaputteWoche = {
      id: "anl-w",
      art: ANLAGE_ART,
      name: "Presse W",
      mindestBesetzung: { F: 2 },
      laufzeit: { wochentage: [true, "ja", true, true, true, false, false] },
    };
    expect(anlageLaeuft(kaputteWoche, "2026-11-03")).toEqual({ laeuft: null, offen: true });
    expect(anlagenBedarf({ betriebsmittel: [kaputteWoche] }, "2026-11-03", "F", anlagenIndex({ betriebsmittel: [kaputteWoche] })))
      .toMatchObject({ summe: 2, offen: true });

    const kaputteAusnahme = basisAnlage([{ datum: "2026-05-04", laeuft: "nein" }]);
    expect(anlageLaeuft(kaputteAusnahme, "2026-05-04")).toEqual({ laeuft: null, offen: true });
    expect(anlagenBedarf({ betriebsmittel: [kaputteAusnahme] }, "2026-05-04", "F", anlagenIndex({ betriebsmittel: [kaputteAusnahme] })))
      .toMatchObject({ summe: 2, offen: true });

    const gleichDoppelt = basisAnlage([
      { datum: "2026-05-05", laeuft: false },
      { datum: "2026-05-05", laeuft: false },
    ]);
    expect(anlageLaeuft(gleichDoppelt, "2026-05-05")).toEqual({ laeuft: false, offen: false });
    expect(anlagenBedarf({ betriebsmittel: [gleichDoppelt] }, "2026-05-05", "F", anlagenIndex({ betriebsmittel: [gleichDoppelt] })))
      .toMatchObject({ summe: 0, offen: false });
  });

  it("Altbestand mit unechtem Ausnahmedatum blockiert unverändert nicht; anlageLaeuft/anlagenBedarf sind fail-closed", () => {
    const kaputt = { betriebsmittel: [basisAnlage([{ datum: "2026-02-31", laeuft: false }])] };
    expect(anlagenZusammen(kaputt, kaputt).grund).toBeUndefined();
    expect(anlageLaeuft(kaputt.betriebsmittel[0], "2026-02-31")).toEqual({ laeuft: null, offen: true });

    const idx = anlagenIndex(kaputt);
    expect(idx.anlagen[0].ausnahmenMap.size).toBe(0);
    expect(anlagenBedarf(kaputt, "2026-02-31", "F", idx)).toMatchObject({ summe: 2, offen: true });
    expect(anlagenBedarf(kaputt, "2026-02-31", "F")).toMatchObject({ summe: 2, offen: true });
  });

  it("anlageVerweise vergleicht String/Zahl sauber und matcht niemals null/undefined/leer/NaN", () => {
    const m = {
      kompetenzen: [
        { id: "k1", name: "Presse", betriebsmittelId: "1" },
        { id: "k2", name: "Leer", betriebsmittelId: "" },
        { id: "k3", name: "Null", betriebsmittelId: null },
        { id: "k4", name: "Undef" },
      ],
    };
    expect(anlageVerweise(m, 1)).toEqual(["Presse"]);
    expect(anlageVerweise(m, "1")).toEqual(["Presse"]);
    expect(anlageVerweise(m, null)).toEqual([]);
    expect(anlageVerweise(m, undefined)).toEqual([]);
    expect(anlageVerweise(m, "")).toEqual([]);
    expect(anlageVerweise(m, Number.NaN)).toEqual([]);
  });
});

describe("FB3-19: modul-maschinenqual — sauberer ID-Vergleich", () => {
  const laeuft = { wochentage: [true, true, true, true, true, false, false] };
  const mGemischt = () => ({
    pakete: ["industrie"],
    einstellungen: { branchenmodule: { anlagen: { an: true }, maschinenqual: { an: true } } },
    betriebsmittel: [
      { id: 1, art: "anlage", name: "Presse 1", mindestBesetzung: { F: 1 }, laufzeit: laeuft },
      { id: undefined, art: "anlage", name: "Ohne ID", mindestBesetzung: { F: 1 }, laufzeit: laeuft },
    ],
    kompetenzen: [
      { id: 10, name: "Bedienung Presse 1", art: "geraet", betriebsmittelId: "1", wiederholungMonate: 12, pflichtFuer: [], zugedacht: [] },
      { id: "k-undef", name: "Ohne BM", art: "geraet", pflichtFuer: [], zugedacht: [] },
    ],
    personen: [
      { id: "p1", vorname: "Anna", nachname: "Test", status: "aktiv", kompetenzNachweise: [{ kompetenzId: "10", ab: "2026-06-01" }] },
    ],
  });

  it("gleicht numerische und textuelle IDs in Matrix, Merkmalen, Befunden und Pflege ab", () => {
    const m = mGemischt();
    const mx = qualifikationsMatrix(m, "2026-11-02", kompetenzStand);
    expect(mx.zeilen[0].zellen["1"].stand).toBe("gueltig");
    expect(anlagenMerkmale(m, m.personen[0], "2026-11-02", kompetenzStand)).toEqual(["anlage:1"]);

    const opts = { auswerten: pruefeRegel, stand: kompetenzStand, module: BRANCHENMODULE };
    const bOhneIdx = maschinenqualBefunde(m, "2026-11-02", "F", m.personen, opts);
    const bMitIdx = maschinenqualBefunde(m, "2026-11-02", "F", m.personen, { ...opts, index: maschinenqualIndex(m) });
    expect(bOhneIdx.some((b) => b.text.includes("Presse 1") && !b.offen)).toBe(false);
    expect(bMitIdx.some((b) => b.text.includes("Presse 1") && !b.offen)).toBe(false);

    expect(kompetenzenDerAnlage(m, "1").map((k) => k.id)).toEqual([10]);
    expect(kompetenzenDerAnlage(m, 1).map((k) => k.id)).toEqual([10]);
    expect(kompetenzenDerAnlage(m, undefined)).toEqual([]);
    expect(kompetenzenDerAnlage(m, null)).toEqual([]);
    expect(kompetenzenDerAnlage(m, "")).toEqual([]);
  });

  it("maschinenqualZusammen erkennt Zahl/String-ID-Gleichheit und vermeidet undefined===undefined", () => {
    const m = mGemischt();
    const ungueltig = {
      ...m,
      kompetenzen: [{ id: "10", name: "Presse", art: "geraet", betriebsmittelId: "1", wiederholungMonate: 0 }],
    };
    expect(maschinenqualZusammen(ungueltig).grund).toMatch(/Wiederholung/);

    const fremdOhneId = {
      betriebsmittel: [{ id: undefined, art: "anlage", name: "Alt" }],
      kompetenzen: [{ id: "k9", name: "Andere", art: "sonstige", wiederholungMonate: 0 }],
    };
    expect(maschinenqualZusammen(fremdOhneId).grund).toBeUndefined();
  });
});

/* ==========================================================================
   FB3-09 — modul-kontimodelle: DST + echter Ausgleichszeitraum
   ========================================================================== */
describe("FB3-09: modul-kontimodelle — DST und echter Ausgleichszeitraum", () => {
  const DA = {
    N: { start: "22:00", ende: "06:00" },
    F: { start: "06:00", ende: "14:00" },
    S: { start: "17:00", ende: "01:00" },
    T: { start: "12:00", ende: "20:00" },
    NK: { start: "01:30", ende: "03:30" },
  };

  it("DST-Nachtstunden und Ruhezeit: Frühjahr −1 h, Herbst +1 h, kurzer Nachtdienst 1 h vs. 3 h", () => {
    const nachtKurz = { tage: ["NK"], gruppen: 1, versatzTage: 0, vollkonti: true, dienste: ["NK"] };
    expect(kontiKennzahlen(nachtKurz, DA, { stichtag: "2026-03-29" }).maxNacht).toBe(0);
    expect(kontiKennzahlen(nachtKurz, DA, { stichtag: "2026-10-25" }).maxNacht).toBe(1);

    const kRuhe = kontiKennzahlen({ tage: ["S", "T"], gruppen: 1, versatzTage: 0, dienste: ["S", "T"] }, DA, { stichtag: "2026-03-28" });
    expect(kRuhe.ruheUnter11).toBe(1);

    const saNacht = kontiKennzahlen({ tage: ["N", "-", "-", "-", "-", "-", "-"], gruppen: 1, versatzTage: 0, dienste: ["N"] }, DA, { stichtag: "2026-03-28" });
    expect(saNacht.sonntagsarbeit).toBe(true);
    expect(saNacht.wochenstunden).toBe(7); // 7 h (Frühjahrsumstellung) / (7/7)

    // Samstag-Dienst mit Ende genau 00:00 / 24:00 (inkl. 24-h-Dienst 00:00–00:00) reicht nicht in den Sonntag hinein.
    for (const [start, ende, erwartet] of [
      ["16:00", "00:00", false],
      ["16:00", "24:00", false],
      ["00:00", "00:00", false],
      ["22:00", "00:01", true],
      ["22:00", "06:00", true],
    ]) {
      const kSa = kontiKennzahlen(
        { tage: ["X", "-", "-", "-", "-", "-", "-"], gruppen: 1, versatzTage: 0, dienste: ["X"] },
        { X: { start, ende } },
        { stichtag: "2026-03-28" },
      );
      expect(kSa.sonntagsarbeit, `${start}-${ende}`).toBe(erwartet);
    }
  });

  it("ausgleichsZeitraum & kontiZeitraumStunden: Schaltjahr, Monatsgrenzen, Jahreswechsel, DST exakt einmal", () => {
    expect(ausgleichsZeitraum({ stichtag: "2027-03-01", monate: 12 })).toEqual({ von: "2027-03-01", bis: "2028-02-29", tage: 366 });
    expect(ausgleichsZeitraum({ stichtag: "2027-10-15", monate: 6 })).toEqual({ von: "2027-10-15", bis: "2028-04-14", tage: 183 });
    expect(ausgleichsZeitraum({ jahr: 2026 })).toEqual({ von: "2026-01-01", bis: "2026-12-31", tage: 365 });
    expect(ausgleichsZeitraum({ jahr: 2028 })).toEqual({ von: "2028-01-01", bis: "2028-12-31", tage: 366 });
    expect(ausgleichsZeitraum({ stichtag: "2026-02-31", monate: 6 })).toHaveProperty("fehler");
    expect(ausgleichsZeitraum({ von: "2026-05-01", bis: "2026-04-01" })).toHaveProperty("fehler");
    expect(ausgleichsZeitraum({ monate: 6 })).toHaveProperty("fehler");

    const taeglichN = { tage: ["N"], gruppen: 1, versatzTage: 0, vollkonti: true, dienste: ["N"] };
    const fruehjahr = kontiZeitraumStunden(taeglichN, DA, { von: "2026-03-01", bis: "2026-08-31" });
    expect(fruehjahr).toMatchObject({ tage: 184, istStunden: 184 * 8 - 1, dstVersatzStunden: -1 });
    const herbst = kontiZeitraumStunden(taeglichN, DA, { von: "2026-09-01", bis: "2027-02-28" });
    expect(herbst).toMatchObject({ tage: 181, istStunden: 181 * 8 + 1, dstVersatzStunden: 1 });
    const jahr2026 = kontiZeitraumStunden(taeglichN, DA, { von: "2026-01-01", bis: "2026-12-31" });
    expect(jahr2026).toMatchObject({ tage: 365, istStunden: 365 * 8, dstVersatzStunden: 0 });
    const jahr2024 = kontiZeitraumStunden(taeglichN, DA, { von: "2024-01-01", bis: "2024-12-31" });
    expect(jahr2024).toMatchObject({ tage: 366, istStunden: 366 * 8, dstVersatzStunden: 0 });

    // Leeres Modell, unbekannte Dienstart und ungültige Uhrzeit sind fail-closed statt still 0 h.
    expect(kontiZeitraumStunden({ tage: [], gruppen: 1, versatzTage: 0 }, DA, { von: "2026-01-01", bis: "2026-01-02" })).toHaveProperty("fehler");
    expect(kontiZeitraumStunden({ tage: ["UNBEKANNT"], gruppen: 1, versatzTage: 0 }, DA, { von: "2026-01-01", bis: "2026-01-02" })).toHaveProperty("fehler");
    expect(kontiZeitraumStunden({ tage: ["X"], gruppen: 1, versatzTage: 0 }, { X: { start: "25:00", ende: "06:00" } }, { von: "2026-01-01", bis: "2026-01-02" })).toHaveProperty("fehler");
    expect(jahresabgleich({ wochenstunden: 40 }, 40, 8, { jahr: 2026, modell: { tage: ["UNBEKANNT"], gruppen: 1, versatzTage: 0 }, dienstzeiten: DA }).offen).toBe(true);
    expect(jahresabgleich({ wochenstunden: 48 }, 40, Number.POSITIVE_INFINITY, { jahr: 2026, modell: taeglichN, dienstzeiten: DA }).freischichtenVorschlag).toBe(0);
    expect(jahresabgleich({ wochenstunden: 48 }, 40, Number.NaN, { jahr: 2026, modell: taeglichN, dienstzeiten: DA }).freischichtenVorschlag).toBe(0);
    expect(kontiZeitraumStunden({ tage: ["NK"], gruppen: 1, versatzTage: 0 }, DA, { von: "2026-03-29", bis: "2026-03-29" })).toMatchObject({ tage: 1, istStunden: 1, dstVersatzStunden: -1 });
    expect(kontiZeitraumStunden({ tage: ["NK"], gruppen: 1, versatzTage: 0 }, DA, { von: "2026-10-25", bis: "2026-10-25" })).toMatchObject({ tage: 1, istStunden: 3, dstVersatzStunden: 1 });
  });

  it("jahresabgleich extrapoliert keinen einzelnen DST-Sprung auf das ganze Jahr und erfindet keine Sollzeit", () => {
    const modell = { tage: ["N"], gruppen: 1, versatzTage: 0, vollkonti: true, dienste: ["N"] };
    const kFrueh = kontiKennzahlen(modell, DA, { stichtag: "2026-03-28" });
    expect(kFrueh.wochenstunden).toBe(49); // 1 Tag × 7 h × 7 = 49 h (nur als Tagesschnitt)
    const exakt = jahresabgleich(kFrueh, 40, 8, { stichtag: "2026-01-01", monate: 12, modell, dienstzeiten: DA });
    expect(exakt).toMatchObject({
      offen: false,
      von: "2026-01-01",
      bis: "2026-12-31",
      tageImJahr: 365,
      dstVersatzStunden: 0,
      differenzJahr: Math.round(((365 * 8) - (40 * 365 / 7)) * 100) / 100,
    });
    expect(jahresabgleich(kFrueh, null, 8, { stichtag: "2026-01-01", monate: 12, modell, dienstzeiten: DA }).offen).toBe(true);
    expect(jahresabgleich(kFrueh, 40, 8, { von: "2026-02-31", bis: "2026-03-10" }).offen).toBe(true);

    const hinweis = kontiAusgleichsHinweis(modell, DA, { sollWochenstunden: 40, stundenJeFreischicht: 8 }, "2027-03-01");
    expect(hinweis).toContain("2027-03-01 bis 2028-02-29 (366 Tage inkl. Zeitumstellung");
    expect(hinweis).toContain("Vorschlag, nicht eingetragen");
    expect(kontiAusgleichsHinweis(modell, DA, { sollWochenstunden: null, stundenJeFreischicht: 8 }, "2027-03-01")).toContain("Sollzeit nicht hinterlegt");
  });
});

/* ==========================================================================
   FB3-11 — objektbericht-ausgabe.js an GET /api/objektbericht
   ========================================================================== */
describe("FB3-11: objektbericht-ausgabe.js Server-Anbindung & Offline-/Demo-Fallback", () => {
  const TAG = "2026-11-02";
  const BESTAETIGT = { grundlage: "BV 4/2026", bestaetigtAm: "2026-11-01T10:00:00.000Z" };
  const betrieb = () => ({
    id: "m1",
    name: "Betrieb",
    pakete: ["sicherheit"],
    einstellungen: { branchenmodule: { posten: { an: true }, objektbericht: { an: true, mitbestimmung: BESTAETIGT } } },
    personen: [{ id: "l1", vorname: "Lea", nachname: "Leitung", rolle: "leitung" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
    objekte: [{ id: "o1", name: "Objekt Nord", posten: [{ id: "po1", name: "Pforte", soll: { F: 2 }, qualifikationen: [] }] }],
    postenPlan: { [`p1|${TAG}`]: "po1" },
    wachbuch: {},
  });
  const kFuer = (rolle = "leitung", extra = {}) => {
    const m = betrieb();
    return {
      m,
      heute: TAG,
      ...modulKontext({ sitz: { rolle, mandant: m, person: null, demo: !!extra.demo }, kontext: { dienstzeit: () => ["p1"] } }),
      ...extra,
    };
  };
  const WAHL = { objektId: "o1", von: TAG, bis: TAG };

  it("Vorschau und CSV-Ausgabe nutzen die Serverantwort bei Erfolg", async () => {
    const aufrufe = [];
    const lesen = async (arg) => {
      aufrufe.push(arg);
      if (arg.format === "csv") {
        return { csv: { name: "server.csv", inhalt: "\uFEFFCSV", typ: "text/csv;charset=utf-8" }, hinweise: ["H1"] };
      }
      return {
        bericht: { objekt: "Objekt Nord (Server)", von: TAG, bis: TAG, ereignisse: [{ art: "kontrollgang" }] },
        verdichtung: { zeilen: 1, ungeklaert: 0, posten: [{ posten: "po1", name: "Pforte", sollBewertet: 2, ist: 1, fehlt: 1, ungeklaert: 0 }], hinweise: [] },
      };
    };
    const v = await objektberichtVorschauServer(kFuer(), WAHL, { lesen });
    expect(v).toMatchObject({ quelle: "server", objekt: "Objekt Nord (Server)", zeilen: 1, ereignisse: [{ art: "kontrollgang", anzahl: 1 }] });

    const downloads = [];
    const r = await objektberichtAusgabeServer(kFuer(), WAHL, { lesen, laden: (...a) => { downloads.push(a); return true; } });
    expect(r).toMatchObject({ status: AUSGABE_TEXTE.gespeichertServer, quelle: "server", hinweise: ["H1"] });
    expect(downloads).toEqual([["server.csv", "\uFEFFCSV", "text/csv;charset=utf-8"]]);
    expect(aufrufe).toEqual([
      { objektId: "o1", von: TAG, bis: TAG, format: "json" },
      { objektId: "o1", von: TAG, bis: TAG, format: "csv" },
    ]);
  });

  it("Demo-Modus und Offline-Fehler fallen sauber und gekennzeichnet lokal zurück", async () => {
    const nieAufrufen = vi.fn(async () => { throw new Error("soll nicht aufgerufen werden"); });
    const vDemo = await objektberichtVorschauServer(kFuer("leitung", { demo: true }), WAHL, { lesen: nieAufrufen });
    expect(nieAufrufen).not.toHaveBeenCalled();
    expect(vDemo).toMatchObject({ quelle: "lokal", quelleHinweis: AUSGABE_TEXTE.vorschauLokalDemo });

    const offlineErr = Object.assign(new Error("Offline"), { status: 0, offline: true });
    const vOff = await objektberichtVorschauServer(kFuer(), WAHL, { lesen: async () => { throw offlineErr; } });
    expect(vOff).toMatchObject({ quelle: "lokal", quelleHinweis: AUSGABE_TEXTE.vorschauLokalOffline });

    const downloads = [];
    const rOff = await objektberichtAusgabeServer(kFuer(), WAHL, {
      lesen: async () => { throw offlineErr; },
      laden: (...a) => { downloads.push(a); return true; },
    });
    expect(rOff).toMatchObject({ status: AUSGABE_TEXTE.gespeichertLokal, quelle: "lokal" });
    expect(downloads).toHaveLength(1);
  });

  it("ungültige Zeiträume werden vor dem Serveraufruf abgewiesen (kein unnötiges 400)", async () => {
    const nieAufrufen = vi.fn(async () => { throw new Error("soll nicht aufgerufen werden"); });
    const faelle = [
      [{ objektId: "o1", von: "2026-11-16", bis: "2026-11-14" }, "Zeitraum: Datum im Format JJJJ-MM-TT, der Anfang vor dem Ende."],
      [{ objektId: "o1", von: "2026-11-14", bis: "" }, "Zeitraum: Datum im Format JJJJ-MM-TT, der Anfang vor dem Ende."],
      [{ objektId: "o1", von: "2026-11-14", bis: "2027-03-01" }, "Zeitraum: höchstens 62 Tage."],
    ];
    for (const [w, text] of faelle) {
      expect(await objektberichtVorschauServer(kFuer(), w, { lesen: nieAufrufen })).toEqual({ grund: text });
      expect(await objektberichtAusgabeServer(kFuer(), w, { lesen: nieAufrufen, laden: () => true })).toEqual({ fehler: text });
    }
    expect(nieAufrufen).not.toHaveBeenCalled();
  });

  it("HTTP-Absagen (401/403/400/404/422/429/500) und unvollständige Antworten werden NIE lokal umgangen", async () => {
    for (const status of [400, 401, 403, 404, 422, 429, 500]) {
      const err = Object.assign(new Error(`Server ${status}`), { status });
      const v = await objektberichtVorschauServer(kFuer(), WAHL, { lesen: async () => { throw err; } });
      expect(v, String(status)).toEqual({ grund: `Server ${status}` });
      const r = await objektberichtAusgabeServer(kFuer(), WAHL, { lesen: async () => { throw err; }, laden: () => true });
      expect(r, String(status)).toEqual({ fehler: `Server ${status}` });
    }
    expect(await objektberichtVorschauServer(kFuer(), WAHL, { lesen: async () => ({ ok: true }) })).toEqual({ grund: AUSGABE_TEXTE.serverUnvollstaendig });
    expect(await objektberichtVorschauServer(kFuer(), WAHL, { lesen: async () => ({ bericht: { objekt: "O" }, verdichtung: { zeilen: "1", ungeklaert: 0, posten: [] } }) })).toEqual({ grund: AUSGABE_TEXTE.serverUnvollstaendig });
    expect(await objektberichtAusgabeServer(kFuer(), WAHL, { lesen: async () => ({ csv: {} }) })).toEqual({ fehler: AUSGABE_TEXTE.serverUnvollstaendig });
    expect(await objektberichtVorschauServer(kFuer("mitarbeiter"), WAHL)).toEqual({ grund: AUSGABE_TEXTE.keinZugriff });

    const nieLesen = vi.fn(async () => { throw new Error("soll nicht aufgerufen werden"); });
    for (const badId of ["", null, "x".repeat(101)]) {
      expect(await objektberichtVorschauServer(kFuer(), { ...WAHL, objektId: badId }, { lesen: nieLesen })).toHaveProperty("grund");
      expect(await objektberichtAusgabeServer(kFuer(), { ...WAHL, objektId: badId }, { lesen: nieLesen, laden: () => true })).toHaveProperty("fehler");
    }
    expect(nieLesen).not.toHaveBeenCalled();
  });

  it("ohne Sitzungstoken (online, kein Demo): fail-closed, kein lokaler Rückfall nach 401", async () => {
    SP.abmelden(true);
    vi.stubGlobal("navigator", { onLine: true });
    let geladen = false;
    expect(await objektberichtVorschauServer(kFuer(), WAHL)).toEqual({ grund: AUSGABE_TEXTE.nichtAngemeldet });
    expect(await objektberichtAusgabeServer(kFuer(), WAHL, { laden: () => { geladen = true; return true; } }))
      .toEqual({ fehler: AUSGABE_TEXTE.nichtAngemeldet });
    expect(geladen).toBe(false);

    // Ein fachfremder TypeError darf nicht still als Offline-Fehler behandelt werden; echte Fetch-TypeErrors schon.
    const progErr = new TypeError("Cannot read properties of null");
    expect(await objektberichtVorschauServer(kFuer(), WAHL, { lesen: async () => { throw progErr; } }))
      .toEqual({ grund: progErr.message });
    const fetchErr = new TypeError("Failed to fetch");
    expect(await objektberichtVorschauServer(kFuer(), WAHL, { lesen: async () => { throw fetchErr; } }))
      .toMatchObject({ quelle: "lokal", quelleHinweis: AUSGABE_TEXTE.vorschauLokalOffline });

    // Bei navigator.onLine === false greift weiter der gekennzeichnete Offline-Rückfall.
    vi.stubGlobal("navigator", { onLine: false });
    expect(await objektberichtVorschauServer(kFuer(), WAHL))
      .toMatchObject({ quelle: "lokal", quelleHinweis: AUSGABE_TEXTE.vorschauLokalOffline });
  });

  it("SP.objektberichtLesen markiert x-centric-offline: ja als offline und gibt 403 ohne offline zurück", async () => {
    vi.stubGlobal("fetch", async () => antwort(200, { bericht: {} }, { "x-centric-offline": "ja" }));
    await expect(SP.objektberichtLesen(WAHL)).rejects.toMatchObject({ status: 0, offline: true });

    vi.stubGlobal("fetch", async () => antwort(403, { fehler: "Gesperrt", code: "OBJEKTBERICHT_ROLLE" }));
    await expect(SP.objektberichtLesen(WAHL)).rejects.toMatchObject({ status: 403, code: "OBJEKTBERICHT_ROLLE" });
  });
});

/* ==========================================================================
   FB3-18 — Konflikt- & Speicherstatus-Schutz (parameter, posten, bereichsplan)
   ========================================================================== */
describe("FB3-18: Konflikt- (409 / veraltet) und Speicherstatus-Schutz", () => {
  it("ModulParameterPflege: Speichern → Gespeichert, 409-Konflikt sperrt, Komma-Speichern nicht fälschlich veraltet, Verwerfen bei Fremdänderung", async () => {
    vi.useFakeTimers();
    let statusCode = 200;
    vi.stubGlobal("fetch", async () => (statusCode === 200 ? antwort(200, { etag: "2" }) : antwort(409, { fehler: "Gleichzeitig bearbeitet.", etag: "9" })));

    const lage = {
      m: {
        id: "m1",
        pakete: ["industrie"],
        einstellungen: { branchenmodule: { kontimodelle: { an: true, parameter: { sollWochenstunden: 40, stundenJeFreischicht: 8 } } } },
      },
    };
    const k = () => ({
      m: lage.m,
      darf: (r) => r === "org.edit",
      akt: {
        branchenmoduleSetzen: (v) => {
          lage.m = { ...lage.m, einstellungen: { ...lage.m.einstellungen, branchenmodule: v } };
          SP.schreib({ session: { mandantId: "m1" }, mandanten: [lage.m] }, { durch: "Test" });
        },
      },
    });
    const zeichne = () => rendern(() => ModulParameterPflege({ k: k(), modul: "kontimodelle" }));

    let baum = zeichne();
    const speichernKnopf = () => baum.find((e) => e.type === "button" && texte(e) === "Einstellungen speichern");
    expect(speichernKnopf().props.disabled).toBe(true);

    // Komma-Eingabe -> Speichern -> 200 -> "Gespeichert." und nicht veraltet
    baum.find((e) => e.type === "input").props.onChange({ target: { value: "38,5" } });
    baum = zeichne();
    expect(speichernKnopf().props.disabled).toBe(false);
    speichernKnopf().props.onClick();
    baum = zeichne();
    expect(baum.filter((e) => e.props.role === "status").map(texte).join("|")).toContain("werden gespeichert");
    await vi.advanceTimersByTimeAsync(2000);
    baum = zeichne();
    expect(baum.filter((e) => e.props.role === "status").map(texte).join("|")).toBe("Gespeichert.");
    expect(baum.filter((e) => e.props.role === "alert")).toHaveLength(0);

    // Fremdänderung bei schmutzigem Entwurf -> VERALTET + Verwerfen
    baum.find((e) => e.type === "input").props.onChange({ target: { value: "37" } });
    lage.m = {
      ...lage.m,
      einstellungen: { branchenmodule: { kontimodelle: { an: true, parameter: { sollWochenstunden: 39, stundenJeFreischicht: 8 } } } },
    };
    baum = zeichne();
    expect(baum.filter((e) => e.props.role === "alert").map(texte).join("|")).toContain("inzwischen geändert");
    expect(speichernKnopf().props.disabled).toBe(true);
    baum.find((e) => e.type === "button" && texte(e) === "Verwerfen").props.onClick();
    baum = zeichne();
    expect(baum.filter((e) => e.props.role === "alert")).toHaveLength(0);

    // 409-Konflikt -> sichtbarer Status + Konfliktmeldung + Save gesperrt
    statusCode = 409;
    baum.find((e) => e.type === "input").props.onChange({ target: { value: "36" } });
    baum = zeichne();
    speichernKnopf().props.onClick();
    await vi.advanceTimersByTimeAsync(2000);
    baum = zeichne();
    expect(baum.filter((e) => e.props.role === "status").map(texte).join("|")).toContain("Konflikt (409)");
    expect(baum.filter((e) => e.props.role === "status").map(texte).join("|")).toContain(NICHT_GESPEICHERT);
    expect(baum.filter((e) => e.props.role === "alert").map(texte).join("|")).toContain(KONFLIKT_OFFEN);
    expect(speichernKnopf().props.disabled).toBe(true);
  });

  it("PostenEinteilung, PostenWechsel & BereichsZuordnung zeigen Speicherstatus und blockieren bei 409", async () => {
    const TAG = "2026-11-10";
    const objekte = [{ id: "o1", name: "Nord", posten: [{ id: "po1", name: "Pforte", soll: { F: 1 } }, { id: "po2", name: "Streife", soll: { F: 1 } }] }];
    const einheiten = [{ id: "e1", name: "E1", bereiche: [{ id: "b1", name: "Bereich 1", soll: { F: 1 } }, { id: "b2", name: "Bereich 2", soll: { F: 1 } }] }];
    const dienstarten = [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }];
    const personen = [{ id: "a1", vorname: "Anna", nachname: "Test" }];

    for (const [name, bauen, ausloesen, gesperrtPruefen] of [
      [
        "PostenEinteilung",
        (lage, schreibe) => PostenEinteilung({ m: lage.m, datum: TAG, personenImDienst: personen, schreibe }),
        (b, wert = "po1") => b.find((e) => e.type === "select").props.onChange({ target: { value: wert } }),
        (b) => expect(b.find((e) => e.type === "select").props.disabled).toBe(true),
      ],
      [
        "PostenWechsel",
        (lage, schreibe) => PostenWechsel({ m: lage.m, datum: TAG, dienstId: "F", personenImDienst: personen, schreibe }),
        (b) => {
          b.find((e) => e.props.type === "time").props.onChange({ target: { value: "10:00" } });
          return "add";
        },
        (b) => expect(b.find((e) => e.type === "button" && texte(e) === "Wechsel hinzufügen").props.disabled).toBe(true),
      ],
      [
        "BereichsZuordnung",
        (lage, schreibe) => BereichsZuordnung({ m: lage.m, einheitId: "e1", datum: TAG, personenImDienst: personen, schreibe }),
        (b, wert = "b1") => b.find((e) => e.type === "select").props.onChange({ target: { value: wert } }),
        (b) => expect(b.find((e) => e.type === "select").props.disabled).toBe(true),
      ],
    ]) {
      vi.useFakeTimers();
      SP.ausstehendVerwerfen();
      SP.konfliktLoesen();
      haken.werte = [];
      haken.stelle = 0;

      let statusCode = 200;
      vi.stubGlobal("fetch", async () => (statusCode === 200 ? antwort(200, { etag: "2" }) : antwort(409, { fehler: "Gleichzeitig bearbeitet.", etag: "9" })));
      const lage = {
        m: {
          id: "m1",
          objekte,
          einheiten,
          dienstarten,
          postenPlan: name === "PostenWechsel" ? { [`a1|${TAG}`]: "po1" } : {},
          bereichsPlan: {},
        },
      };
      const schreibe = (feld, wert) => {
        lage.m = { ...lage.m, [feld]: wert };
        SP.schreib({ session: { mandantId: "m1" }, mandanten: [lage.m] }, { durch: "Test" });
      };
      const zeichne = () => rendern(() => bauen(lage, schreibe));

      let baum = zeichne();
      if (name === "PostenWechsel") {
        ausloesen(baum);
        baum = zeichne();
        baum.find((e) => e.type === "select").props.onChange({ target: { value: "po2" } });
        baum = zeichne();
        baum.find((e) => e.type === "button" && texte(e) === "Wechsel hinzufügen").props.onClick();
      } else {
        ausloesen(baum);
      }
      baum = zeichne();
      expect(baum.filter((e) => e.props.role === "status").map(texte).join("|"), name).toContain("wird gespeichert");
      await vi.advanceTimersByTimeAsync(2000);
      baum = zeichne();
      expect(baum.filter((e) => e.props.role === "status").map(texte).join("|"), name).toBe("Gespeichert.");

      statusCode = 409;
      if (name === "PostenWechsel") {
        baum.find((e) => e.props.type === "time").props.onChange({ target: { value: "11:00" } });
        baum = zeichne();
        baum.find((e) => e.type === "select").props.onChange({ target: { value: "po1" } });
        baum = zeichne();
        baum.find((e) => e.type === "button" && texte(e) === "Wechsel hinzufügen").props.onClick();
      } else {
        ausloesen(baum, name === "PostenEinteilung" ? "po2" : "b2");
      }
      await vi.advanceTimersByTimeAsync(2000);
      baum = zeichne();
      expect(baum.filter((e) => e.props.role === "status").map(texte).join("|"), name).toContain("Konflikt (409)");
      expect(baum.filter((e) => e.props.role === "alert").map(texte).join("|"), name).toContain(KONFLIKT_OFFEN);
      gesperrtPruefen(baum);
      vi.useRealTimers();
    }
  });

  it("PostenPflege & BereichsPflege zeigen 409-Konflikt und deaktivieren „Änderungen übernehmen“", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", async () => antwort(409, { fehler: "Gleichzeitig bearbeitet.", etag: "9" }));
    SP.schreib({ session: { mandantId: "m1" }, mandanten: [{ id: "m1", objekte: [] }] }, { durch: "Test" });
    await vi.advanceTimersByTimeAsync(2000);

    const postenBaum = rendern(() => PostenPflege({ m: { id: "m1", objekte: [] }, schreibe: () => {} }));
    expect(postenBaum.filter((e) => e.props.role === "alert").map(texte).join("|")).toContain(KONFLIKT_OFFEN);
    expect(postenBaum.find((e) => e.type === "button" && texte(e) === "Änderungen übernehmen").props.disabled).toBe(true);

    haken.werte = [];
    haken.stelle = 0;
    const bereichBaum = rendern(() => BereichsPflege({ m: { id: "m1", einheiten: [{ id: "e1", name: "E1", bereiche: [] }] }, einheitId: "e1", schreibe: () => {} }));
    expect(bereichBaum.filter((e) => e.props.role === "alert").map(texte).join("|")).toContain(KONFLIKT_OFFEN);
    expect(bereichBaum.find((e) => e.type === "button" && texte(e) === "Änderungen übernehmen").props.disabled).toBe(true);
  });

  it("FunktionsEinteilung, FunktionsbereichePflege & AnlagenPflege zeigen Speicherstatus und blockieren bei 409", async () => {
    const TAG = "2026-11-10";
    vi.useFakeTimers();
    let statusCode = 200;
    vi.stubGlobal("fetch", async () => (statusCode === 200 ? antwort(200, { etag: "2" }) : antwort(409, { fehler: "Gleichzeitig bearbeitet.", etag: "9" })));
    const lage = {
      m: {
        id: "m1",
        dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
        funktionsbereiche: [{ id: "fb1", name: "OP", soll: { F: 1 } }],
        funktionsPlan: {},
        betriebsmittel: [{ id: "an1", art: ANLAGE_ART, name: "Presse 1" }],
      },
    };
    const schreibe = (feld, wert) => {
      lage.m = { ...lage.m, [feld]: wert };
      SP.schreib({ session: { mandantId: "m1" }, mandanten: [lage.m] }, { durch: "Test" });
    };
    const zeichneFE = () => rendern(() => FunktionsEinteilung({
      m: lage.m,
      datum: TAG,
      personenImDienst: [{ id: "a1", vorname: "Ada", nachname: "Muster" }],
      schreibe,
    }));

    let feBaum = zeichneFE();
    feBaum.find((e) => e.type === "select").props.onChange({ target: { value: "fb1" } });
    feBaum = zeichneFE();
    expect(feBaum.filter((e) => e.props.role === "status").map(texte).join("|")).toContain("wird gespeichert");
    await vi.advanceTimersByTimeAsync(2000);
    feBaum = zeichneFE();
    expect(feBaum.filter((e) => e.props.role === "status").map(texte).join("|")).toBe("Gespeichert.");

    statusCode = 409;
    feBaum.find((e) => e.type === "select").props.onChange({ target: { value: "" } });
    await vi.advanceTimersByTimeAsync(2000);
    feBaum = zeichneFE();
    expect(feBaum.filter((e) => e.props.role === "status").map(texte).join("|")).toContain("Konflikt (409)");
    expect(feBaum.filter((e) => e.props.role === "alert").map(texte).join("|")).toContain(KONFLIKT_OFFEN);
    expect(feBaum.find((e) => e.type === "select").props.disabled).toBe(true);

    haken.werte = [];
    haken.stelle = 0;
    const fpBaum = rendern(() => FunktionsbereichePflege({ m: lage.m, schreibe }));
    expect(fpBaum.filter((e) => e.props.role === "alert").map(texte).join("|")).toContain(KONFLIKT_OFFEN);
    expect(fpBaum.find((e) => e.type === "button" && texte(e) === "Funktionsbereiche übernehmen").props.disabled).toBe(true);

    haken.werte = [];
    haken.stelle = 0;
    const anlBaum = rendern(() => AnlagenPflege({ m: lage.m, datum: TAG, schreibe }));
    expect(anlBaum.filter((e) => e.props.role === "alert").map(texte).join("|")).toContain(KONFLIKT_OFFEN);
    expect(anlBaum.find((e) => e.type === "button" && texte(e) === "Anlagen übernehmen").props.disabled).toBe(true);
  });

  it("funktionsBefunde weist unechtes Kalenderdatum fail-closed ab (kein Überlauf in den März)", () => {
    const m = {
      pakete: ["klinik"],
      einstellungen: { branchenmodule: { funktionsdienst: { an: true }, bereitschaftsdienst: { an: true } } },
      funktionsbereiche: [{ id: "fb1", name: "OP", soll: { F: 1 } }],
      funktionsPlan: { "a1|2026-02-31": "fb1", "a1|2026-03-02": "fb1" },
      bereitschaftStufen: [{ id: "s1", name: "BD", art: "bereitschaft" }],
      bereitschaft: { "a1|2026-03-01": { stufe: "s1", beginn: "22:00", ende: "08:00" } },
      personen: [{ id: "a1", vorname: "Ada", nachname: "Muster", status: "aktiv" }],
    };
    const da = { id: "F", start: "06:00", ende: "14:00" };
    const opts = { auswerten: pruefeRegel, qualGueltig: () => false, heute: "2026-03-02", module: BRANCHENMODULE };
    expect(funktionsBefunde(m, da, "2026-02-31", m.personen[0], m.personen, { ...opts, index: funktionsdienstIndex(m) })).toEqual([]);
    expect(funktionsBefunde(m, da, "2026-02-31", m.personen[0], m.personen, opts)).toEqual([]);
    expect(funktionsBefunde(m, da, "2026-03-02", m.personen[0], m.personen, { ...opts, index: funktionsdienstIndex(m) }).length).toBeGreaterThan(0);
  });
});
