// zeit-ok: Deterministische feste Systemzeit via vi.useFakeTimers({ toFake: ["Date"] }) + vi.setSystemTime.
/* ==========================================================================
   PROD-22 — Deep Server/Workflow Hardening for All 12 Branch Modules (PB-36-01..12)
   & BE-12 Modules (tourenplan, lagerwellen, revierkontrolle, wechselschicht)

   Prüft:
     1. modulAktiv-Allowlist, geplant-Schreibsperre (WP-19 B1/B4/B5) & § 87 Abs. 1 Nr. 6
        BetrVG-Gate bei Aktivierung (inkl. atomarer Aktivierung + Erstanlage über
        zusammenfuehren für alle 16 Module inkl. tourenplan & revierkontrolle).
     2. RO-1 / RO-2 / RO-3 tagesgenaue SV/OL/BR-Sicht, Einsatz-Überlagerung und
        Tageswechsel-Rückschreibung über die Jahresgrenze 2026-12-31 → 2027-01-01.
     3. Cross-Module-Isolation im selben Mandanten, Cross-Tenant-Isolation (m-a vs. m-b)
        und Zero-Cross-Branch-Bleed in demo-klinik.
     4. Jahreswechsel- & Grenzfall-Checks über alle 12 PB-36-Module (2026-12-31 → 2027-01-01).
   ========================================================================== */
import { describe, it, expect, afterEach, vi } from "vitest";
import {
  BRANCHENMODULE,
  WIRKSAME_STATUS,
  branchenmoduleZusammen,
  modulAktiv,
  modulZustand,
  statusWirksam,
} from "../server/lib/branchenmodule.mjs";
import { altmodulWache } from "../server/lib/modul-altwege.mjs";
import { modulSchreibwegeAnwenden } from "../server/lib/modulschreibwege.mjs";
import { bestandFuerRolle, zusammenfuehren } from "../server/lib/rechte.mjs";
import { betriebSichtSchicht, schichtKontext } from "../server/lib/sicht.mjs";
import { betriebMitEinsatz } from "../server/lib/einsatz-ueberlagerung.mjs";
import {
  einsatzUeberschreitetEinenMonat,
  rotationMitbestimmungVorlage,
  rotationVersetzungPruefen,
} from "../server/lib/modul-rotation.mjs";
import { wachbuchAnhaengen, WB } from "../server/lib/modul-wachbuchweg.mjs";
import { wachbuchTagGrund } from "../server/lib/modul-wachbuch.mjs";
import { objektberichtErzeugen, OB } from "../server/lib/modul-objektberichtweg.mjs";
import { geteilterdienstBefunde } from "../server/lib/modul-geteilterdienst.mjs";
import { bereitschaftRuheBefunde, wochenSchluessel } from "../server/lib/modul-bereitschaftsdienst.mjs";
import { anlageLaeuft } from "../server/lib/modul-anlagen.mjs";
import { kontiZeitraumStunden } from "../server/lib/modul-kontimodelle.mjs";
import { pflegeVerteilung } from "../server/lib/modul-pflegequal.mjs";
import { demoKlinikBestand, DEMO_KLINIK_MODULE, DEMO_KLINIK_FREMD_MODULE } from "../server/lib/demo-klinik.mjs";
import { VERSION } from "../src/migration.js";

const PB36_12 = Object.freeze([
  "posten",
  "wachbuch",
  "objektbericht",
  "bereichsplan",
  "pflegequal",
  "bereitschaftsdienst",
  "geteilterdienst",
  "funktionsdienst",
  "rotation",
  "anlagen",
  "maschinenqual",
  "kontimodelle",
]);
const BE12_4 = Object.freeze(["tourenplan", "lagerwellen", "revierkontrolle", "wechselschicht"]);
const ALLE_16 = Object.freeze([...PB36_12, ...BE12_4]);
const MITB_MODULE = Object.freeze(["wachbuch", "objektbericht", "revierkontrolle"]);

const kopie = (x) => JSON.parse(JSON.stringify(x));
const ALLE_PAKETE = [...new Set(BRANCHENMODULE.flatMap((m) => m.pakete))];

const EINHEITEN = [
  { id: "e1", name: "Station Innere" },
  { id: "e2", name: "Station Chirurgie" },
];
const DIENSTARTEN = [
  { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 0.5, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
  { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 0.5, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
];
const person = (id, rolle, einheit, extra = {}) => ({
  id,
  vorname: "V",
  nachname: `N${id}`,
  rolle,
  status: "aktiv",
  eintritt: "2024-01-01",
  austritt: null,
  bereich: rolle === "leitung" || rolle === "planer" || rolle === "betriebsrat" ? "ALLE" : einheit,
  zugehoerigkeit: [{ ab: "2024-01-01", einheitId: einheit }],
  qualifikationen: ["pfk"],
  ...extra,
});

function basisMandant(id = "m-a", { pakete = ALLE_PAKETE, branchenmodule = {}, extra = {} } = {}) {
  return {
    id,
    name: `Betrieb ${id}`,
    branche: "klinik",
    bundesland: "NW",
    status: "aktiv",
    tarif: "pro",
    pakete: [...pakete],
    einheiten: kopie(EINHEITEN),
    dienstarten: kopie(DIENSTARTEN),
    qualifikationen: [
      { id: "pfk", name: "Pflegefachkraft", fachkraft: true },
      { id: "b43", name: "Betreuungskraft § 43b SGB XI", fachkraft: false, grundlage: "§ 43b SGB XI" },
    ],
    personen: [
      person("lt", "leitung", "e1"),
      person("pl", "planer", "e1"),
      person("s1", "subplaner", "e1"),
      person("s2", "subplaner", "e2"),
      person("a1", "mitarbeiter", "e1"),
      person("b1", "mitarbeiter", "e2"),
      person("br", "betriebsrat", "e1"),
    ],
    zyklus: { wochen: 1, tage: [null, null, null, null, null, null, null] },
    anker: "2026-01-05",
    abweichungen: { "a1|2026-12-31": "F", "a1|2027-01-01": "F" },
    abwesenheiten: [],
    erfassung: {
      "a1|2026-12-31": { start: "06:00", ende: "14:00", bestaetigt: true },
      "a1|2027-01-01": { start: "06:00", ende: "14:00", bestaetigt: true },
    },
    einstempeln: {},
    nachrichten: [],
    protokoll: [],
    einstellungen: { ruhezeit: 11, branchenmodule: kopie(branchenmodule) },
    ...extra,
  };
}

function alleAktivKonfig(ids = ALLE_16) {
  const mitb = new Set(MITB_MODULE);
  return Object.fromEntries(ids.map((id) => [
    id,
    mitb.has(id)
      ? {
        an: true,
        eingeschaltetAm: "2026-12-01T08:00:00.000Z",
        mitbestimmung: { grundlage: `BV ${id} 2026`, bestaetigtAm: "2026-12-01T08:00:00.000Z", bestaetigtVon: "lt" },
      }
      : { an: true, eingeschaltetAm: "2026-12-01T08:00:00.000Z" },
  ]));
}

const GEPLANT_REG = BRANCHENMODULE.map((x) => Object.freeze({ ...x, status: "geplant" }));

afterEach(() => {
  vi.useRealTimers();
});

describe("PROD-22 (1): modulAktiv-Allowlist, geplant-Schreibsperre (WP-19 B1/B4/B5) & § 87 BetrVG-Gate", () => {
  it("erzwingt Allowlist (vorlaeufig/freigegeben) und blockiert geplant/unsinnige Status fail-closed über alle 16 Module", () => {
    expect([...WIRKSAME_STATUS]).toEqual(["vorlaeufig", "freigegeben"]);
    const m = basisMandant("m-allow", { branchenmodule: alleAktivKonfig() });
    for (const id of ALLE_16) {
      expect(modulAktiv(m, id), `${id} echt`).toBe(true);
      expect(modulAktiv(m, id, GEPLANT_REG), `${id} geplant`).toBe(false);
      expect(modulZustand(m, id, GEPLANT_REG), `${id} zustand geplant`).toBe("in-vorbereitung");
      for (const bad of ["aktiv", "AKTIV", "", null, undefined, "__proto__", "constructor"]) {
        expect(statusWirksam(bad)).toBe(false);
        const regBad = BRANCHENMODULE.map((x) => Object.freeze(x.id === id ? { ...x, status: bad } : x));
        expect(modulAktiv(m, id, regBad), `${id} bad=${String(bad)}`).toBe(false);
      }
    }
  });

  it("blockiert Schreibzugriffe bei Status geplant für Altmodule (B1), Schreibwege (MODUL_SCHREIBWEGE), Wachbuch-POST und Objektbericht", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-31T12:00:00.000Z"));
    const m = basisMandant("m-geplant", {
      branchenmodule: alleAktivKonfig(),
      extra: {
        objekte: [{ id: "o1", name: "Objekt 1", posten: [{ id: "po1", name: "Pforte", soll: { F: 1 }, qualifikationen: [] }] }],
        postenPlan: { "lt|2026-12-31": "po1", "a1|2026-12-31": "po1" },
        bereitschaftStufen: [{ id: "B1", name: "Stufe 1", art: "bereitschaft", faktor: 0.25, quelle: "TV 2026" }],
        funktionsbereiche: [{ id: "op", name: "OP", soll: { F: 1 }, qualifikationen: [] }],
      },
    });
    const ktxLt = { sitzung: { person: "lt", rolle: "leitung" }, rolle: "leitung", umfang: "voll", darfOrgEdit: true, liste: GEPLANT_REG };

    // Altmodule (B1): posten, bereichsplan, geteilterdienst, anlagen, maschinenqual
    expect(altmodulWache(m, { ...m, objekte: [...m.objekte, { id: "o2", name: "Obj 2", posten: [] }] }, { liste: GEPLANT_REG })).toBeTruthy();
    expect(altmodulWache(m, { ...m, bereichsPlan: { "a1|2026-12-31": "b1" } }, { liste: GEPLANT_REG })).toBeTruthy();
    expect(altmodulWache(m, { ...m, dienstarten: [{ ...DIENSTARTEN[0], zweiterAbschnitt: { start: "16:00", ende: "20:00" } }] }, { liste: GEPLANT_REG })).toBeTruthy();
    expect(altmodulWache(m, { ...m, betriebsmittel: [{ id: "an1", art: "anlage", name: "Presse" }] }, { liste: GEPLANT_REG })).toBeTruthy();
    expect(altmodulWache(m, { ...m, kompetenzen: [{ id: "k1", befaehigtePerson: true }] }, { liste: GEPLANT_REG })).toBeTruthy();

    // Schreibwege (MODUL_SCHREIBWEGE) bei Status geplant
    const faelle = [
      ["bereitschaft", { bereitschaft: { "a1|2026-12-31": { stufe: "B1", beginn: "16:00", ende: "08:00" } } }],
      ["funktionsPlan", { funktionsPlan: { "a1|2026-12-31": "op" } }],
      ["rotationen", { rotationen: { "r1|2026-12-31": { id: "r1", personId: "a1", art: "einsatz", einheitId: "e2", von: "2026-12-31", bis: "2027-01-05" } } }],
      ["pflegeNiveaus", { pflegeNiveaus: [{ id: "n1", name: "FK", gruppe: "fachkraft", versorgung: null, qualifikationen: ["pfk"] }] }],
      ["touren", { touren: [{ id: "t1", name: "Tour Nord", gebiet: "Nord", zeitfenster: { von: "07:00", bis: "11:00" }, fahrzeitpufferMinuten: 15, sollbesetzung: 1, pflichtqualifikationen: [] }] }],
      ["lagerbereiche", { lagerbereiche: [{ id: "lb1", name: "Halle A", rampen: 2, nachweise: [], wellen: [{ id: "w1", name: "Früh", von: "06:00", bis: "10:00", soll: 1, spitzenlast: false, qualifikationen: [] }] }] }],
      ["reviere", { reviere: [{ id: "rev1", bezeichnung: "Revier Nord", kontrollintervallMinuten: 60, sollbesetzung: 1, kontrollpunkte: [{ id: "kp1", bezeichnung: "Tor 1", pflicht: true }], qualifikationen: [] }] }],
      ["wechselgruppen", { wechselgruppen: [{ id: "wg1", name: "Gruppe A", zyklusfolge: ["F", "S", "N", "-"], sollGruppenstaerke: 1 }] }],
    ];
    for (const [label, patch] of faelle) {
      const r = modulSchreibwegeAnwenden(m, { ...m, ...patch }, ktxLt);
      expect(r.grund, `${label} geplant`).toMatch(/wirkt in diesem Betrieb nicht/);
    }

    // Wachbuch-POST und Objektbericht-GET bei Status geplant
    const wbRes = wachbuchAnhaengen(
      m,
      { personId: "lt", rolle: "leitung" },
      { datum: "2026-12-31", uhrzeit: "08:00", objektId: "o1", art: "vorkommnis", text: "Test" },
      { jetzt: "2026-12-31T08:00:00.000Z", id: "wb-123456", heute: "2026-12-31", liste: GEPLANT_REG },
    );
    expect(wbRes).toMatchObject({ status: 403, code: WB.MODUL });

    const obRes = objektberichtErzeugen({
      rolle: "leitung",
      roh: m,
      sicht: m,
      abfrage: { objekt: "o1", von: "2026-12-31", bis: "2026-12-31", format: "json" },
      liste: GEPLANT_REG,
    });
    expect(obRes).toMatchObject({ status: 403, code: OB.MODUL });
  });

  it("erzwingt § 87 Abs. 1 Nr. 6 BetrVG-Gate bei Aktivierung und erlaubt atomare Aktivierung + Erstanlage (inkl. tourenplan & revierkontrolle)", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-31T12:00:00.000Z"));
    const sitzLt = { rolle: "leitung", person: "lt", betrieb: 0 };

    // 1. Ohne Mitbestimmungsbestätigung abgelehnt für alle §-87-Module
    for (const id of MITB_MODULE) {
      const alt = basisMandant("m-mitb");
      const neu = kopie(alt);
      neu.einstellungen.branchenmodule[id] = { an: true };
      const erg = branchenmoduleZusammen(alt, neu, sitzLt, true);
      expect(erg.grund, `${id} ohne Bestätigung`).toMatch(/Mitbestimmung/);

      // Korrupter Altstand { an: true } ohne mitbestimmung wirkt dennoch nicht (fail-closed)
      const korrupt = basisMandant("m-mitb", { branchenmodule: { [id]: { an: true } } });
      expect(modulAktiv(korrupt, id), `${id} korrupt fail-closed`).toBe(false);
    }

    // 2. Re-Aktivierung nach Abschalten verlangt neue Bestätigung (altes bestaetigtAm abgelehnt)
    const warAn = basisMandant("m-reakt", {
      branchenmodule: {
        wachbuch: {
          an: false,
          eingeschaltetAm: "2026-11-01T08:00:00.000Z",
          mitbestimmung: { grundlage: "BV Alt", bestaetigtAm: "2026-11-01T08:00:00.000Z", bestaetigtVon: "lt" },
        },
      },
    });
    const reaktAlt = kopie(warAn);
    reaktAlt.einstellungen.branchenmodule.wachbuch = {
      an: true,
      mitbestimmung: { bestaetigt: true, grundlage: "BV Alt", bestaetigtAm: "2026-11-01T08:00:00.000Z" },
    };
    expect(branchenmoduleZusammen(warAn, reaktAlt, sitzLt, true).grund).toMatch(/Mitbestimmung/);

    // 3. Regression PROD-22: Atomare Aktivierung + Erstanlage über zusammenfuehren für tourenplan & revierkontrolle
    const altBestand = { version: VERSION, stand: 1, session: null, mandanten: [basisMandant("m-atom")] };

    // 3a. tourenplan: Aktivierung + Erstanlage touren in einem PUT
    const neuTour = kopie(altBestand);
    neuTour.mandanten[0].einstellungen.branchenmodule.tourenplan = { an: true };
    neuTour.mandanten[0].touren = [{
      id: "t-nord", name: "Tour Nord", gebiet: "Bezirk Nord",
      zeitfenster: { von: "07:00", bis: "11:00" }, fahrzeitpufferMinuten: 15, sollbesetzung: 1, pflichtqualifikationen: [],
    }];
    const ergTour = zusammenfuehren(altBestand, neuTour, sitzLt);
    expect(ergTour.verweigert, JSON.stringify(ergTour)).toBeUndefined();
    expect(ergTour.mandanten[0].touren).toHaveLength(1);

    // 3b. revierkontrolle: ohne § 87 BetrVG weiterhin abgewiesen, mit § 87 BetrVG atomar erlaubt
    const revierBeispiel = [{ id: "rev-1", bezeichnung: "Revier Nord", kontrollintervallMinuten: 60, sollbesetzung: 1, kontrollpunkte: [{ id: "kp1", bezeichnung: "Tor 1", pflicht: true }], qualifikationen: [] }];
    const neuRevOhne = kopie(altBestand);
    neuRevOhne.mandanten[0].einstellungen.branchenmodule.revierkontrolle = { an: true };
    neuRevOhne.mandanten[0].reviere = kopie(revierBeispiel);
    expect(zusammenfuehren(altBestand, neuRevOhne, sitzLt).verweigert).toMatch(/Mitbestimmung/);

    const neuRevMit = kopie(altBestand);
    neuRevMit.mandanten[0].einstellungen.branchenmodule.revierkontrolle = {
      an: true,
      mitbestimmung: { bestaetigt: true, grundlage: "BV Revierkontrolle 2026" },
    };
    neuRevMit.mandanten[0].reviere = kopie(revierBeispiel);
    const ergRev = zusammenfuehren(altBestand, neuRevMit, sitzLt);
    expect(ergRev.verweigert, JSON.stringify(ergRev)).toBeUndefined();
    expect(ergRev.mandanten[0].reviere).toHaveLength(1);
    expect(ergRev.mandanten[0].einstellungen.branchenmodule.revierkontrolle.mitbestimmung.grundlage).toBe("BV Revierkontrolle 2026");

    // 3c. Bei Status geplant weiterhin abgewiesen auch bei atomarer Aktivierung
    const ergRevGeplant = zusammenfuehren(altBestand, neuRevMit, sitzLt, { liste: GEPLANT_REG });
    expect(ergRevGeplant.verweigert).toMatch(/wirkt in diesem Betrieb nicht/);
  });
});

describe("PROD-22 (2): RO-1/RO-2/RO-3 tagesgenaue SV/OL/BR-Sicht über 2026-12-31 → 2027-01-01", () => {
  const ROTATIONEN_JAHRESWECHSEL = {
    "ein-altjahr|2026-12-30": {
      id: "ein-altjahr", personId: "b1", art: "einsatz", einheitId: "e1", von: "2026-12-30", bis: "2026-12-31",
    },
    "ein-neujahr|2027-01-01": {
      id: "ein-neujahr", personId: "b1", art: "einsatz", einheitId: "e1", von: "2027-01-01", bis: "2027-01-10",
    },
    "zug-best-altjahr|2026-12-31": {
      id: "zug-best-altjahr", personId: "b1", art: "zugehoerigkeit", einheitId: "e1", von: "2026-12-31", bis: null,
      bestaetigt: "2026-12-20", vermerk: "Vertrauliche BV-Nummer 99",
    },
    "zug-unbest|2026-12-31": {
      id: "zug-unbest", personId: "a1", art: "zugehoerigkeit", einheitId: "e1", von: "2026-12-31", bis: null,
    },
  };

  it("RO-1/RO-2: § 99 BetrVG Monatsgrenze und PII-freie Vorlage über 2026-12-31 → 2027-01-01", () => {
    expect(einsatzUeberschreitetEinenMonat("2026-12-01", "2026-12-31")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("2026-12-01", "2027-01-01")).toBe(true);
    expect(einsatzUeberschreitetEinenMonat("2026-12-31", "2027-01-30")).toBe(false);
    expect(einsatzUeberschreitetEinenMonat("2026-12-31", "2027-01-31")).toBe(true);

    const lang = { id: "r-jw", personId: "b1", art: "einsatz", einheitId: "e1", von: "2026-12-31", bis: "2027-01-31" };
    expect(rotationVersetzungPruefen(lang)).toMatchObject({
      versetzungRelevant: true,
      grund: "dauer_ueber_ein_monat",
      paragraph: "§ 99 BetrVG",
    });
    const vorlage = rotationMitbestimmungVorlage(lang, { einheitName: "Station Innere" });
    expect(vorlage).toMatchObject({ rechtsgrundlage: "§ 99 BetrVG", geltung: "einheit:e1", genehmigtDurchZeitablauf: false });
    expect(JSON.stringify(vorlage)).not.toContain("b1"); // kollision-ok: deterministische Vorlagen-ID ohne Zufalls-Token
  });

  it("RO-3: SV/OL/BR Sicht & Rückschreibung über Mitternacht 2026-12-31 → 2027-01-01", () => {
    const g = {
      version: VERSION,
      stand: 1,
      session: null,
      mandanten: [basisMandant("m-ro", {
        branchenmodule: alleAktivKonfig(["rotation"]),
        extra: { rotationen: kopie(ROTATIONEN_JAHRESWECHSEL) },
      })],
    };
    const sv = { rolle: "subplaner", person: "s1", betrieb: 0 };
    const ol = { rolle: "leitung", person: "lt", betrieb: 0 };
    const br = { rolle: "betriebsrat", person: "br", betrieb: 0 };

    // 1. 2026-12-31 23:55 CET (22:55 UTC)
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-31T22:55:00.000Z"));

    const svAltjahr = bestandFuerRolle(g, sv);
    expect(Object.keys(svAltjahr.mandanten[0].rotationen).sort()).toEqual([
      "ein-altjahr|2026-12-30",
      "zug-best-altjahr|2026-12-31",
    ]);
    expect(JSON.stringify(svAltjahr.mandanten[0].rotationen)).not.toContain("Vertrauliche BV-Nummer 99");
    expect(bestandFuerRolle(g, ol).mandanten[0].rotationen).toEqual(ROTATIONEN_JAHRESWECHSEL);
    expect(bestandFuerRolle(g, br).mandanten[0].rotationen).toBeUndefined();

    // 2. Jahreswechsel: 2027-01-01 01:05 CET (00:05 UTC)
    vi.setSystemTime(new Date("2027-01-01T00:05:00.000Z"));

    const svNeujahr = bestandFuerRolle(g, sv);
    expect(Object.keys(svNeujahr.mandanten[0].rotationen).sort()).toEqual([
      "ein-neujahr|2027-01-01",
      "zug-best-altjahr|2026-12-31",
    ]);
    expect(JSON.stringify(svNeujahr.mandanten[0].rotationen)).not.toContain("Vertrauliche BV-Nummer 99");

    // 3. Stale 2026-12-31 abgelaufener Einsatz (mit gekürztem vermerk) im Neujahrs-Payload von SV -> erfolgreich & vermerk byte-gleich erhalten
    const mitAltVermerk = kopie(g);
    mitAltVermerk.mandanten[0].rotationen["ein-altjahr|2026-12-30"] = {
      ...ROTATIONEN_JAHRESWECHSEL["ein-altjahr|2026-12-30"],
    };
    const neujahrMitAltjahr = kopie(svNeujahr);
    neujahrMitAltjahr.mandanten[0].rotationen["ein-altjahr|2026-12-30"] = kopie(svAltjahr.mandanten[0].rotationen["ein-altjahr|2026-12-30"]);
    const gespeichert = zusammenfuehren(mitAltVermerk, neujahrMitAltjahr, sv);
    expect(gespeichert.verweigert, JSON.stringify(gespeichert)).toBeUndefined();
    expect(gespeichert.mandanten[0].rotationen).toEqual(ROTATIONEN_JAHRESWECHSEL);

    // Löschen eines am 2027-01-01 sichtbaren Eintrags bleibt für SV verweigert
    const svLoesch = kopie(svNeujahr);
    delete svLoesch.mandanten[0].rotationen["ein-neujahr|2027-01-01"];
    expect(zusammenfuehren(g, svLoesch, sv).verweigert).toBe("Änderungen an rotationen sind der Leitung vorbehalten.");

    // 4. Einsatz-Überlagerung über 2026-12-31 → 2027-01-01 (ohne offenen Wechsel)
    const mNurEinsatz = basisMandant("m-ueber", {
      branchenmodule: alleAktivKonfig(["rotation"]),
      extra: { rotationen: { "ein-altjahr|2026-12-30": ROTATIONEN_JAHRESWECHSEL["ein-altjahr|2026-12-30"] } },
    });
    const mUeber = betriebMitEinsatz(mNurEinsatz);
    const ctx31 = schichtKontext(mUeber, sv, "e1", "2026-12-31");
    const ctx01 = schichtKontext(mUeber, sv, "e1", "2027-01-01");
    expect(betriebSichtSchicht(mUeber, ctx31).rotationen["ein-altjahr|2026-12-30"]).toBeDefined();
    expect(betriebSichtSchicht(mUeber, ctx01).rotationen["ein-altjahr|2026-12-30"]).toBeUndefined();
  });
});

describe("PROD-22 (3): Cross-Module-, Cross-Tenant-Isolation (m-a vs. m-b) & demo-klinik Zero-Cross-Branch-Bleed", () => {
  it("Cross-Module-Isolation im selben Mandanten: Aktivierung eines Moduls öffnet kein anderes und Abhängigkeiten sind fail-closed", () => {
    const mNurPosten = basisMandant("m-iso", { branchenmodule: alleAktivKonfig(["posten"]) });
    expect(modulAktiv(mNurPosten, "posten")).toBe(true);
    for (const anderes of ALLE_16.filter((x) => x !== "posten")) {
      expect(modulAktiv(mNurPosten, anderes), `nur posten an, ${anderes} muss aus sein`).toBe(false);
    }

    // Abhängigkeit: objektbericht braucht posten; maschinenqual braucht anlagen
    const mOhneDep = basisMandant("m-dep", {
      branchenmodule: alleAktivKonfig(["objektbericht", "maschinenqual"]),
    });
    expect(modulAktiv(mOhneDep, "objektbericht")).toBe(false);
    expect(modulAktiv(mOhneDep, "maschinenqual")).toBe(false);
  });

  it("Cross-Tenant-Isolation (m-a vs. m-b): Null Sicht- und Schreib-Bleed zwischen Mandanten", () => {
    const mA = basisMandant("m-a", {
      branchenmodule: alleAktivKonfig(),
      extra: {
        objekte: [{ id: "o-a", name: "Objekt A", posten: [{ id: "p-a", name: "Pforte A", soll: { F: 1 }, qualifikationen: [] }] }],
        funktionsbereiche: [{ id: "op-a", name: "OP A", soll: { F: 1 }, qualifikationen: [] }],
        rotationen: { "rot-a|2026-12-31": { id: "rot-a", personId: "a1", art: "einsatz", einheitId: "e2", von: "2026-12-31", bis: "2027-01-05" } },
      },
    });
    const mB = basisMandant("m-b", { pakete: [], branchenmodule: {} });
    const bestand = { version: VERSION, stand: 1, session: null, mandanten: [mA, mB] };

    // Rolle in m-b (betrieb: 1) sieht ausschließlich m-b und keine Daten aus m-a
    const sichtB = bestandFuerRolle(bestand, { rolle: "leitung", person: "lt", betrieb: 1 });
    expect(sichtB.mandanten).toHaveLength(1);
    expect(sichtB.mandanten[0].id).toBe("m-b");
    expect(JSON.stringify(sichtB)).not.toMatch(/Objekt A|OP A|rot-a/);

    // Schreibversuch mit fremdem Mandanten im Payload wird abgewiesen (genau ein Betrieb)
    const neuZwei = kopie(bestand);
    expect(zusammenfuehren(bestand, neuZwei, { rolle: "leitung", person: "lt", betrieb: 1 }).verweigert).toMatch(/genau ein Betrieb/);

    // Schreibversuch in m-b auf Moduldaten scheitert, m-a bleibt unberührt
    const neuB = kopie(sichtB);
    neuB.mandanten[0].funktionsbereiche = [{ id: "op-b", name: "OP B", soll: { F: 1 }, qualifikationen: [] }];
    const ergB = zusammenfuehren(bestand, neuB, { rolle: "leitung", person: "lt", betrieb: 1 });
    expect(ergB.verweigert).toMatch(/wirkt in diesem Betrieb nicht/);

    // Objektbericht lehnt Mandanten-Mismatch (roh=m-a, sicht=m-b) mit 403 ab
    const obMismatch = objektberichtErzeugen({
      rolle: "leitung",
      roh: mA,
      sicht: mB,
      abfrage: { objekt: "o-a", von: "2026-12-31", bis: "2026-12-31", format: "json" },
    });
    expect(obMismatch).toMatchObject({ status: 403, code: OB.ROLLE });
  });

  it("demo-klinik: exakt 5 Klinik-Module aktiv, alle 11 Fremdbranchen-Module inaktiv, Null Cross-Branch-Bleed", () => {
    const b = demoKlinikBestand({ stichtag: "2026-12-31" });
    const m = b.mandanten[0];
    expect(m.pakete).toEqual(["klinik"]);
    for (const id of DEMO_KLINIK_MODULE) {
      expect(modulAktiv(m, id), `demo-klinik aktiv: ${id}`).toBe(true);
    }
    for (const id of DEMO_KLINIK_FREMD_MODULE) {
      expect(modulAktiv(m, id), `demo-klinik inaktiv: ${id}`).toBe(false);
    }
    for (const fremdFeld of ["objekte", "postenPlan", "wachbuch", "touren", "tourenPlan", "lagerbereiche", "wellenPlan", "reviere", "revierPlan", "wechselgruppen", "wechselPlan"]) {
      expect(m[fremdFeld], `demo-klinik kein Fremdfeld ${fremdFeld}`).toBeUndefined();
    }
  });
});

describe("PROD-22 (4): Jahreswechsel- & Fach-Checks 2026-12-31 → 2027-01-01 über die PB-36-Module", () => {
  it("Wachbuch, Objektbericht, Bereitschaft, Geteilter Dienst, Anlagen, Kontimodelle & Pflegequal über 2026-12-31 → 2027-01-01", () => {
    // Wachbuch: am 2027-01-01 ist 2026-12-31 (gestern) erlaubt, 2027-01-02 (Zukunft) abgewiesen
    expect(wachbuchTagGrund({ datum: "2026-12-31" }, { heute: "2027-01-01", rolle: "mitarbeiter" })).toBeNull();
    expect(wachbuchTagGrund({ datum: "2027-01-02" }, { heute: "2027-01-01", rolle: "mitarbeiter" })).toBeTruthy();

    // Bereitschaftsdienst: ISO-Woche & Ruhezeit über Jahreswechsel 2026-12-31 → 2027-01-01
    expect(wochenSchluessel("2026-12-31")).toBe("2026-12-28");
    expect(wochenSchluessel("2027-01-01")).toBe("2026-12-28");
    const mBd = basisMandant("m-bd", {
      branchenmodule: { bereitschaftsdienst: { an: true, parameter: { ruhezeitNachEinsatzStunden: 11 } } },
      extra: {
        bereitschaftStufen: [{ id: "B1", name: "B1", art: "bereitschaft", faktor: 0.25, quelle: "TV 2026" }],
        bereitschaft: {
          "a1|2026-12-31": { stufe: "B1", beginn: "20:00", ende: "06:00", inanspruchnahmen: [{ von: "23:00", bis: "02:00" }] },
        },
      },
    });
    const ruhe = bereitschaftRuheBefunde(mBd, {
      personId: "a1",
      von: "2026-12-31",
      bis: "2027-01-01",
      dienstStart: (t) => (t === "2027-01-01" ? "08:00" : null),
    });
    expect(ruhe).toHaveLength(1);
    expect(ruhe[0].tag).toBe("2027-01-01");

    // Geteilter Dienst: Ruhezeit ab Ende des 2. Abschnitts über 2026-12-31 → 2027-01-01
    const gd = { id: "GD", name: "Geteilt", start: "07:00", ende: "11:00", zweiterAbschnitt: { start: "17:00", ende: "21:00" } };
    const mGd = basisMandant("m-gd", {
      branchenmodule: { geteilterdienst: { an: true } },
      extra: { dienstarten: [...DIENSTARTEN, gd] },
    });
    const gdBefunde = geteilterdienstBefunde(mGd, gd, "2026-12-31", {
      person: mGd.personen[4],
      dienstAm: (_p, d) => (d === "2027-01-01" ? "F" : null),
      auswerten: (_r, { wert }) => ({ status: wert < 11 ? "verletzt" : "erfuellt" }),
    });
    expect(gdBefunde.length).toBeGreaterThan(0);

    // Anlagen: Laufzeitkalender über Do 2026-12-31 (Index 3) → Fr 2027-01-01 (Index 4) mit Ausnahme
    const anlage = {
      id: "an1", art: "anlage", name: "Linie 1",
      laufzeit: { wochentage: [true, true, true, true, true, false, false], ausnahmen: [{ datum: "2027-01-01", laeuft: false }] },
    };
    expect(anlageLaeuft(anlage, "2026-12-31")).toEqual({ laeuft: true, offen: false });
    expect(anlageLaeuft(anlage, "2027-01-01")).toEqual({ laeuft: false, offen: false });

    // Kontimodelle: Zeitraumstunden über Jahreswechsel 2026-12-31 → 2027-01-01
    const konti = kontiZeitraumStunden(
      { tage: ["F", "S"], gruppen: 2, versatzTage: 1 },
      { F: { start: "06:00", ende: "14:00" }, S: { start: "14:00", ende: "22:00" } },
      { von: "2026-12-31", bis: "2027-01-01" },
    );
    expect(konti).toMatchObject({ tage: 2, istStunden: 16 });

    // Pflegequal: § 43b SGB XI Betreuungskraft zählt nie als Pflegekraft
    const mPq = basisMandant("m-pq", {
      branchenmodule: { pflegequal: { an: true } },
      extra: {
        pflegeNiveaus: [
          { id: "n-fk", name: "Fachkraft", gruppe: "fachkraft", versorgung: null, qualifikationen: ["pfk"] },
          { id: "n-bt", name: "Betreuung", gruppe: "betreuung", versorgung: null, qualifikationen: ["b43"] },
        ],
      },
    });
    const vert = pflegeVerteilung(
      mPq,
      [{ id: "p1", qualifikationen: ["pfk"] }, { id: "p2", qualifikationen: ["b43"] }],
      { qualGueltig: () => true, heute: "2027-01-01" },
    );
    expect(vert).toMatchObject({ fachkraefte: 1, pflegekraefte: 1, betreuung: 1, ohneNiveau: 0 });
  });
});
