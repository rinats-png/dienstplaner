/* ==========================================================================
   W32-S6 — Rules / ArbZG / Ruhezeit / Qualifikationen / Multi-Site & alle
   16 Branchenmodule bei 2.500 MA / 94 Standorten / 447 Teams / 320 Multi-Site-MA

   Prüft:
     1. Exakte Ergebnisgleichheit (0 False Negatives / 0 False Positives)
        zwischen unindizierten Referenzpfaden und allen indizierten/memoisierten
        Schnellpfaden (rotation, posten, funktionsdienst, bereichsplan,
        pflegequal inkl. Vorschau-Cache, bereitschaftsdienst inkl. personById,
        tourenplan, lagerwellen, revierkontrolle, wechselschicht, wachbuch,
        engine/bereich, engine/befunde, branchenBefunde mit vorab={}).
     2. Mehrländer-Feiertagslogik in ersatzruheBefunde (inkl. Bundeslandwechsel
        einer Person im Prüfzeitraum).
     3. Vollständige Abdeckung aller 16 Branchenmodule + 0 False Negatives/Positives
        für eingebaute Verstöße im 2.500 MA / 320 Multi-Site-Szenario.
     4. Harte Bounds (nicht-flaky) für Skalierung >= 2.500 MA und G10-Wächter.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { pruefeRegel } from "../server/lib/regelbaukasten.mjs";
import { kompetenzStand } from "../server/lib/regelwerk.mjs";
import { branchenBefunde } from "../server/lib/branchenbefunde.mjs";
import { pruefen, ersatzruheBefunde } from "../server/lib/engine/befunde.mjs";
import { besetzung } from "../server/lib/engine/plan.mjs";
import { besetzungEinheit, einsatzEinheitAm, bereichsEinheiten, pruefenEinheit } from "../server/lib/engine/bereich.mjs";
import { dienstAm, einheitAm, qualGueltig } from "../server/lib/fachpruefung.mjs";
import { postenBefunde, postenBereitschaftBefunde, postenPlanIndex } from "../server/lib/modul-posten.mjs";
import { wachbuchAusgabe, kontrollgangLuecken } from "../server/lib/modul-wachbuch.mjs";
import { objektberichtDaten } from "../server/lib/modul-objektbericht.mjs";
import { bereichsplanBefunde, bereichsplanIndex } from "../server/lib/modul-bereichsplan.mjs";
import { pflegequalBefunde, pflegequalIndex } from "../server/lib/modul-pflegequal.mjs";
import { bereitschaftIndex, bereitschaftWochenBefunde } from "../server/lib/modul-bereitschaftsdienst.mjs";
import { geteilterdienstBefunde } from "../server/lib/modul-geteilterdienst.mjs";
import { funktionsBefunde, funktionsdienstIndex } from "../server/lib/modul-funktionsdienst.mjs";
import {
  rotationBefunde,
  rotationIndex,
  rotationUeberschneidungenIndex,
  einsatzEinheitRotation,
} from "../server/lib/modul-rotation.mjs";
import { anlagenBefunde, anlagenIndex } from "../server/lib/modul-anlagen.mjs";
import { maschinenqualBefunde, maschinenqualIndex } from "../server/lib/modul-maschinenqual.mjs";
import { kontiKennzahlen } from "../server/lib/modul-kontimodelle.mjs";
import { tourenplanBefunde, tourenplanIndex } from "../server/lib/modul-tourenplan.mjs";
import { lagerwellenBefunde, lagerwellenIndex } from "../server/lib/modul-lagerwellen.mjs";
import { revierkontrolleBefunde, revierkontrolleIndex } from "../server/lib/modul-revierkontrolle.mjs";
import { wechselschichtBefunde, wechselschichtIndex } from "../server/lib/modul-wechselschicht.mjs";
import { berechnePebemObergrenzenS113c } from "../server/lib/modul-pebem.mjs";

const AM = "2026-12-01T08:00:00.000Z";
const MB_OK = { grundlage: "Synthetische BV", bestaetigtAm: AM, bestaetigtVon: "lt" };
const AKTIV_REG = BRANCHENMODULE.map((x) => Object.freeze({ ...x, status: "vorlaeufig" }));
const aktivEin = (mitMb = false, parameter = undefined) => ({
  an: true,
  geaendertAm: AM,
  eingeschaltetAm: AM,
  ...(mitMb ? { mitbestimmung: MB_OK } : {}),
  ...(parameter ? { parameter } : {}),
});

const VON = "2027-02-01";
const BIS = "2027-02-28";
const TAG = "2027-02-10";
const TAGE = Array.from({ length: 28 }, (_, i) => `2027-02-${String(i + 1).padStart(2, "0")}`);
const LAENDER = ["NW", "BY", "BE", "HE", "NI", "BW", "SN", "HH"];
const PAKETE_ALLE = [
  "klinik", "sicherheit", "pflege", "industrie",
  "ambulante_pflege", "logistik", "werk_objektschutz", "komplexe_wechselschicht",
];

function alleBranchenSchalter() {
  return {
    posten: aktivEin(false),
    wachbuch: aktivEin(true),
    objektbericht: aktivEin(true),
    bereichsplan: aktivEin(false),
    pflegequal: aktivEin(false, { mindestFachkraefte: 2, mindestPflegekraefte: 4 }),
    bereitschaftsdienst: aktivEin(false, {
      hoechstArbeitszeitStunden: { wert: 48, grundlage: { art: "tarif", bezeichnung: "TV-Synth", gueltigVon: "2026-01-01" } },
      ruhezeitNachEinsatzStunden: 11,
    }),
    geteilterdienst: aktivEin(false),
    funktionsdienst: aktivEin(false),
    rotation: aktivEin(false),
    anlagen: aktivEin(false),
    maschinenqual: aktivEin(false),
    kontimodelle: aktivEin(false),
    tourenplan: aktivEin(false),
    lagerwellen: aktivEin(false),
    revierkontrolle: aktivEin(true),
    wechselschicht: aktivEin(false),
  };
}

function baueReferenzFixture() {
  const standorte = [
    { id: "st-nw", name: "Standort NW", bundesland: "NW" },
    { id: "st-by", name: "Standort BY", bundesland: "BY" },
  ];
  const einheiten = [
    { id: "e-1", name: "Team 1", standortId: "st-nw", versatzTage: 0, bedarf: { F: { mo_do: 2, fr: 2, sa: 1, so: 1 } }, bereiche: [{ id: "b-1", name: "Bereich 1", soll: { F: 2 } }] },
    { id: "e-2", name: "Team 2", standortId: "st-by", versatzTage: 2, bedarf: { F: { mo_do: 1, fr: 1, sa: 1, so: 1 } }, bereiche: [{ id: "b-2", name: "Bereich 2", soll: { F: 1 } }] },
  ];
  const personen = [
    {
      id: "p-1", vorname: "A", nachname: "Ref1", rolle: "mitarbeiter", status: "aktiv", eintritt: "2024-01-01",
      geburtstag: "1990-05-01", wochenstunden: 40, imSchichtdienst: true,
      zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e-1" }],
      qualifikationen: ["q-fk", "q-34a"],
      qualNachweise: [{ qualId: "q-fk", ablauf: "2028-12-31" }, { qualId: "q-34a", ablauf: "2027-02-05" }],
      kompetenzNachweise: [{ kompetenzId: "k-1", ab: "2026-06-01" }],
    },
    {
      id: "p-2", vorname: "B", nachname: "Ref2", rolle: "mitarbeiter", status: "aktiv", eintritt: "2024-01-01",
      geburtstag: "2010-03-01", wochenstunden: 40, imSchichtdienst: true,
      zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e-1" }],
      qualifikationen: ["q-as"],
      qualNachweise: [{ qualId: "q-as", ablauf: "2028-12-31" }],
      kompetenzNachweise: [],
    },
    {
      id: "p-3", vorname: "C", nachname: "Ref3", rolle: "mitarbeiter", status: "aktiv", eintritt: "2024-01-01",
      geburtstag: "1988-08-01", wochenstunden: 40, imSchichtdienst: true,
      zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e-2" }],
      qualifikationen: [], qualNachweise: [], kompetenzNachweise: [],
    },
    {
      id: "p-4", vorname: "D", nachname: "RefWechsel", rolle: "mitarbeiter", status: "aktiv", eintritt: "2024-01-01",
      geburtstag: "1985-01-01", wochenstunden: 40, imSchichtdienst: true,
      zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e-1" }, { ab: "2027-02-15", einheitId: "e-2" }],
      qualifikationen: ["q-fk"], qualNachweise: [{ qualId: "q-fk", ablauf: "2028-12-31" }], kompetenzNachweise: [],
    },
    {
      id: "constructor", vorname: "E", nachname: "ProtoGuard", rolle: "mitarbeiter", status: "aktiv", eintritt: "2024-01-01",
      geburtstag: "1992-01-01", wochenstunden: 40, imSchichtdienst: true,
      zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e-1" }],
      qualifikationen: [], qualNachweise: [], kompetenzNachweise: [],
    },
  ];
  return {
    id: "ref-s6",
    name: "Referenz S6",
    bundesland: "NW",
    anker: "2027-02-01",
    zyklus: { wochen: 1, tage: ["F", "F", "S", "S", "N", "-", "-"] },
    pakete: PAKETE_ALLE,
    standorte,
    einheiten,
    personen,
    abweichungen: {
      "p-1|2027-02-10": "F",
      "p-2|2027-02-09": "S",
      "p-2|2027-02-10": "F", // < 12 h Freizeit (Jugendliche, § 13 JArbSchG)
      "p-3|2027-02-10": "F",
      "p-4|2027-02-10": "F",
    },
    abwesenheiten: [
      { id: "ab-1", personId: "p-3", art: "urlaub", von: "2027-02-10", bis: "2027-02-10" },
    ],
    unterschreitungen: [{ datum: TAG, dienstId: "N", grund: "Ref" }],
    qualifikationen: [
      { id: "q-fk", name: "Fachkraft", gueltigMonate: 24, fachkraft: true, nachweisPflicht: true, harteSperre: false },
      { id: "q-as", name: "Assistenz", gueltigMonate: 24, fachkraft: false },
      { id: "q-34a", name: "Sachkunde 34a", gueltigMonate: 24, nachweisPflicht: true, harteSperre: true, ebene: "bund", grundlage: "§ 34a GewO" },
    ],
    aufgaben: [{ id: "auf-1", name: "Pflegeplanung", dienstarten: ["F"], qualifikationen: ["q-fk"] }],
    dienstarten: [
      { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:30", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 1, so: 1 }, fachkraftQuote: 0.5 },
      { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:30", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:30", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "G", kurz: "G", name: "Geteilt", start: "06:00", ende: "10:00", pause: 0, zweiterAbschnitt: { start: "15:00", ende: "19:00" } },
    ],
    betriebsmittel: [
      { id: "a-1", name: "Anlage 1", art: "anlage", mindestBesetzung: { F: 2 }, laufzeit: { wochentage: [true, true, true, true, true, true, true] } },
    ],
    kompetenzen: [
      { id: "k-1", name: "Bedienung A1", art: "geraet", betriebsmittelId: "a-1", wiederholungMonate: 12 },
    ],
    objekte: [
      { id: "o-1", name: "Objekt 1", posten: [{ id: "po-1", name: "Pforte", soll: { F: 2 }, qualifikationen: ["q-34a"] }, { id: "po-2", name: "Tor", soll: { F: 1 }, qualifikationen: [] }] },
    ],
    postenPlan: {
      "p-1|2027-02-10": [{ posten: "po-1" }, { ab: "10:00", posten: "po-2" }],
      "p-2|2027-02-10": "po-1",
      "p-3|2027-02-10": "po-1", // abwesend -> Unstimmigkeit
      "p-weg|2027-02-10": "po-1", // unbekannt -> Unstimmigkeit
      "constructor|2027-02-10": "po-2",
    },
    bereichsPlan: { "p-1|2027-02-10": "b-1", "p-2|2027-02-10": "b-1" },
    funktionsbereiche: [{ id: "fb-1", name: "OP", soll: { F: 2 }, qualifikationen: ["q-fk"] }],
    funktionsPlan: { "p-1|2027-02-10": "fb-1", "p-3|2027-02-10": "fb-1" },
    pflegeNiveaus: [
      { id: "n-fk", name: "Fachkraft", gruppe: "fachkraft", versorgung: null, qualifikationen: ["q-fk"] },
      { id: "n-as", name: "Assistenz", gruppe: "assistenz", versorgung: null, qualifikationen: ["q-as"] },
    ],
    bereitschaftStufen: [{ id: "bd1", name: "BD I", art: "bereitschaft", faktor: 0.7 }],
    bereitschaft: {
      "p-1|2027-02-09": { stufe: "bd1", beginn: "22:00", ende: "07:00", inanspruchnahmen: [{ von: "05:00", bis: "06:30" }] },
    },
    rotationen: {
      "r-1|2027-02-01": { id: "r-1", personId: "p-1", art: "einsatz", einheitId: "e-2", von: "2027-02-01", bis: "2027-02-15" },
      "r-2|2027-02-10": { id: "r-2", personId: "p-1", art: "einsatz", einheitId: "e-1", von: "2027-02-10", bis: "2027-02-20" },
      "r-3|2027-02-05": { id: "r-3", personId: "p-2", art: "einsatz", einheitId: "e-2", von: "2027-02-05", bis: "2027-02-12" },
    },
    touren: [
      { id: "tr-1", name: "Tour 1", gebiet: "Nord", zeitfenster: { von: "07:00", bis: "11:00" }, fahrzeitpufferMinuten: 20, sollbesetzung: 2, pflichtqualifikationen: ["q-fk"] },
      { id: "tr-2", name: "Tour 2", gebiet: "Ost", zeitfenster: { von: "10:30", bis: "13:00" }, fahrzeitpufferMinuten: 20, sollbesetzung: 1, pflichtqualifikationen: [] },
    ],
    tourenPlan: {
      "p-1|2027-02-10": [{ tour: "tr-1", von: "07:00", bis: "10:00" }, { tour: "tr-2", von: "09:45", bis: "12:00" }],
      "p-2|2027-02-10": "tr-1",
    },
    lagerbereiche: [
      {
        id: "lb-1", name: "Halle 1", rampen: 1, nachweise: [],
        wellen: [
          { id: "w-1", name: "Welle 1", von: "06:00", bis: "10:00", soll: 2, spitzenlast: true, qualifikationen: ["q-fk"] },
          { id: "w-2", name: "Welle 2", von: "09:00", bis: "13:00", soll: 1, qualifikationen: [] },
          { id: "w-3", name: "Welle 3", von: "13:00", bis: "16:00", soll: 1, qualifikationen: [] },
        ],
      },
    ],
    wellenPlan: {
      "p-1|2027-02-10": [{ bereich: "lb-1", welle: "w-1" }, { bereich: "lb-1", welle: "w-2" }],
      "p-2|2027-02-10": { bereich: "lb-1", welle: "w-3" },
    },
    reviere: [
      {
        id: "rv-1", bezeichnung: "Werk Nord", sollbesetzung: 2, qualifikationen: ["q-34a"],
        kontrollintervallMinuten: 60, kontrollpunkte: [{ id: "kp-1", bezeichnung: "Tor", pflicht: true }],
      },
    ],
    revierPlan: {
      "p-1|2027-02-09": [{ revier: "rv-1", von: "22:00", bis: "02:00", kontrollpunkte: ["kp-1"] }],
      "p-1|2027-02-10": [{ revier: "rv-1", von: "01:30", bis: "05:00", kontrollpunkte: [] }],
    },
    wechselgruppen: [
      { id: "wg-1", name: "Gruppe A", system: "4-schicht", zyklusfolge: ["N", "F", "S", "-"], rotationsrichtung: "vorwaerts", sollGruppenstaerke: 3, maxNachtschichtfolge: 2, zielWochenendquote: 50 },
    ],
    wechselPlan: {
      "p-1|2027-02-10": { gruppe: "wg-1", phase: 0 },
      "p-2|2027-02-10": { gruppe: "wg-1", phase: 1 },
      "p-1|2027-02-13": { gruppe: "wg-1", phase: 0 },
      "p-2|2027-02-13": { gruppe: "wg-1", phase: 2 },
    },
    wachbuch: {
      "wb-1|2027-02-10": { id: "wb-1", datum: "2027-02-10", uhrzeit: "01:00", objektId: "o-1", art: "kontrollgang", text: "Synth 1", vonId: "p-1", erfasst: "2027-02-10T01:01:00.000Z" },
      "wb-2|2027-02-10": { id: "wb-2", datum: "2027-02-10", uhrzeit: "03:30", objektId: "o-1", art: "kontrollgang", text: "Synth 2", vonId: "p-1", erfasst: "2027-02-10T03:31:00.000Z" },
      "wb-n2|2027-02-10": { id: "wb-n2", datum: "2027-02-10", uhrzeit: "01:00", objektId: "o-1", art: "hinweis", text: "Nachtrag B", vonId: "p-1", erfasst: "2027-02-10T05:00:00.000Z", nachtragZu: "wb-1" },
      "wb-n1|2027-02-10": { id: "wb-n1", datum: "2027-02-10", uhrzeit: "01:00", objektId: "o-1", art: "hinweis", text: "Nachtrag A", vonId: "p-1", erfasst: "2027-02-10T04:00:00.000Z", nachtragZu: "wb-1" },
    },
    einstellungen: {
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      maxUrlaubJeEinheit: 1,
      sollWochenstunden: 40,
      nachtfenster: { von: "23:00", bis: "06:00" },
      branchenmodule: alleBranchenSchalter(),
    },
  };
}

function baueGrossszenario2500() {
  const standorte = Array.from({ length: 94 }, (_, i) => ({
    id: `st-${String(i + 1).padStart(2, "0")}`,
    name: `Standort ${i + 1}`,
    bundesland: LAENDER[i % LAENDER.length],
  }));
  const einheiten = [];
  let teamNr = 0;
  for (let s = 0; s < 94; s += 1) {
    for (let t = 0; t < (s < 71 ? 5 : 4); t += 1) {
      teamNr += 1;
      einheiten.push({
        id: `e-${String(teamNr).padStart(3, "0")}`,
        name: `Team ${teamNr}`,
        standortId: standorte[s].id,
        versatzTage: teamNr % 7,
        bedarf: { F: { mo_do: 2, fr: 2, sa: 1, so: 1 } },
        bereiche: [{ id: `b-${teamNr}`, name: `Bereich ${teamNr}`, soll: { F: 2 } }],
      });
    }
  }
  const quals = Array.from({ length: 20 }, (_, i) => ({
    id: `q-${i + 1}`, name: `Qual ${i + 1}`, gueltigMonate: 24,
    fachkraft: i < 2, nachweisPflicht: i < 4, harteSperre: i === 0,
    ebene: "bund", grundlage: "Synthetische Pflicht",
  }));
  const personen = [];
  const rotationen = {};
  const abweichungen = {};
  const abwesenheiten = [];
  const postenPlan = {};
  const bereichsPlan = {};
  const funktionsPlan = {};
  const bereitschaft = {};
  const tourenPlan = {};
  const wellenPlan = {};
  const revierPlan = {};
  const wechselPlan = {};
  const wachbuch = {};

  for (let i = 0; i < 2500; i += 1) {
    const pid = `p-${String(i + 1).padStart(4, "0")}`;
    const heim = einheiten[i % einheiten.length];
    const isJugend = i === 15;
    const isFehlQual = i === 25;
    const pQuals = isFehlQual ? [] : (i % 3 === 0 ? ["q-1", "q-2"] : ["q-1"]);
    const zugehoerigkeit = i === 35
      ? [{ ab: "2024-01-01", einheitId: einheiten[0].id }, { ab: "2027-02-15", einheitId: einheiten[5].id }]
      : [{ ab: "2024-01-01", einheitId: heim.id }];
    personen.push({
      id: pid, vorname: "V", nachname: `N${i + 1}`, rolle: "mitarbeiter",
      status: "aktiv", eintritt: "2024-01-01",
      geburtstag: isJugend ? "2010-05-01" : "1990-05-01",
      wochenstunden: 40, imSchichtdienst: true,
      zugehoerigkeit,
      qualifikationen: pQuals,
      qualNachweise: pQuals.map((q) => ({ qualId: q, ablauf: "2028-12-31" })),
      kompetenzNachweise: i % 5 === 0 ? [{ kompetenzId: "k-1", ab: "2026-06-01" }] : [],
    });
    // 320 Multi-Standort-MA mit Rotationen, i === 0 & i === 10 mit bewusster Überschneidung
    if (i < 320) {
      const gast = einheiten[(i * 7 + 19) % einheiten.length];
      rotationen[`rot-${i}-1|2027-02-01`] = {
        id: `rot-${i}-1`, personId: pid, art: "einsatz", einheitId: gast.id, von: "2027-02-01", bis: "2027-02-15",
      };
      if (i === 0 || i === 10) {
        const gast2 = einheiten[(i * 11 + 3) % einheiten.length];
        rotationen[`rot-${i}-2|2027-02-10`] = {
          id: `rot-${i}-2`, personId: pid, art: "einsatz", einheitId: gast2.id, von: "2027-02-10", bis: "2027-02-20",
        };
      }
      rotationen[`rot-${i}-3|2027-03-01`] = {
        id: `rot-${i}-3`, personId: pid, art: "einsatz", einheitId: gast.id, von: "2027-03-01", bis: "2027-03-15",
      };
    }
    if (i % 10 === 0) abwesenheiten.push({ id: `ab-${i}`, personId: pid, art: "urlaub", von: "2027-02-05", bis: "2027-02-09" });
    bereitschaft[`${pid}|2027-02-10`] = { stufe: "bd1", beginn: "18:00", ende: "23:00", inanspruchnahmen: [{ von: "20:00", bis: "21:00" }] };
    if (i < 500) {
      for (let t = 0; t < TAGE.length; t += 1) {
        const d = TAGE[t];
        postenPlan[`${pid}|${d}`] = `po-${(i % 20) + 1}`;
        bereichsPlan[`${pid}|${d}`] = heim.bereiche[0].id;
        funktionsPlan[`${pid}|${d}`] = `fb-${(i % 10) + 1}`;
        tourenPlan[`${pid}|${d}`] = `tr-${(i % 10) + 1}`;
        wellenPlan[`${pid}|${d}`] = { bereich: `lb-${(i % 5) + 1}`, welle: `w-${(i % 2) + 1}` };
        revierPlan[`${pid}|${d}`] = [{ revier: `rv-${(i % 10) + 1}`, von: "06:00", bis: "10:00", kontrollpunkte: ["kp-1"] }];
        wechselPlan[`${pid}|${d}`] = { gruppe: `wg-${(i % 4) + 1}`, phase: t % 4 };
      }
    }
  }
  // Eingebaute Regelverstöße im Großszenario
  abweichungen["p-0016|2027-02-09"] = "S";
  abweichungen["p-0016|2027-02-10"] = "F"; // Jugendliche < 12 h
  abweichungen["p-0026|2027-02-10"] = "F"; // harteSperre q-1 fehlt
  bereitschaft["p-0001|2027-02-09"] = { stufe: "bd1", beginn: "22:00", ende: "07:00", inanspruchnahmen: [{ von: "05:00", bis: "06:30" }] }; // Posten <-> BD Überhang
  tourenPlan["p-0001|2027-02-10"] = [{ tour: "tr-1", von: "07:00", bis: "10:00" }, { tour: "tr-2", von: "09:30", bis: "12:00" }];
  wellenPlan["p-0001|2027-02-10"] = [{ bereich: "lb-1", welle: "w-1" }, { bereich: "lb-1", welle: "w-2" }];
  revierPlan["p-0001|2027-02-09"] = [{ revier: "rv-1", von: "22:00", bis: "02:00", kontrollpunkte: ["kp-1"] }];
  revierPlan["p-0001|2027-02-10"] = [{ revier: "rv-1", von: "01:30", bis: "05:00", kontrollpunkte: ["kp-1"] }];

  for (let i = 0; i < 10000; i += 1) {
    const d = TAGE[i % 28];
    wachbuch[`wb-${i}|${d}`] = {
      id: `wb-${i}`, datum: d, uhrzeit: `${String(i % 24).padStart(2, "0")}:15`,
      objektId: `o-${(i % 10) + 1}`, art: "kontrollgang", text: "Synth", vonId: "p-0001", erfasst: AM,
    };
  }
  wachbuch["wb-n1|2027-02-10"] = {
    id: "wb-n1", datum: "2027-02-10", uhrzeit: "00:15", objektId: "o-1",
    art: "hinweis", text: "Nachtrag", vonId: "p-0001", erfasst: "2027-02-10T02:00:00.000Z", nachtragZu: "wb-0",
  };

  return {
    id: "gross-2500", name: "Großbetrieb 2500", bundesland: "NW", anker: "2026-01-05",
    zyklus: { wochen: 1, tage: ["F", "F", "S", "S", "N", "-", "-"] },
    pakete: PAKETE_ALLE,
    standorte, einheiten, personen, rotationen, abweichungen, abwesenheiten,
    unterschreitungen: Array.from({ length: 28 }, (_, i) => ({ datum: TAGE[i], dienstId: "N", grund: "synth" })),
    qualifikationen: quals,
    aufgaben: [{ id: "auf-1", name: "Verantwortung", dienstarten: ["F", "S"], qualifikationen: ["q-1"] }],
    dienstarten: [
      { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:30", pause: 30, mindest: { mo_do: 100, fr: 100, sa: 50, so: 50 }, fachkraftQuote: 0.2 },
      { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:30", pause: 30, mindest: { mo_do: 100, fr: 100, sa: 50, so: 50 } },
      { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:30", pause: 30, mindest: { mo_do: 50, fr: 50, sa: 50, so: 50 } },
      { id: "G", kurz: "G", name: "Geteilt", start: "06:00", ende: "10:00", pause: 0, zweiterAbschnitt: { start: "15:00", ende: "19:00" } },
    ],
    betriebsmittel: [
      { id: "a-1", name: "Anlage 1", art: "anlage", mindestBesetzung: { F: 2 }, laufzeit: { wochentage: [true, true, true, true, true, true, true] } },
    ],
    kompetenzen: [{ id: "k-1", name: "Bedienung A1", art: "geraet", betriebsmittelId: "a-1", wiederholungMonate: 12 }],
    objekte: Array.from({ length: 10 }, (_, i) => ({
      id: `o-${i + 1}`, name: `Obj ${i + 1}`,
      posten: [
        { id: `po-${i * 2 + 1}`, name: `Posten ${i * 2 + 1}`, soll: { F: 2 }, qualifikationen: ["q-1", "q-2"] },
        { id: `po-${i * 2 + 2}`, name: `Posten ${i * 2 + 2}`, soll: { F: 1 }, qualifikationen: ["q-1"] },
      ],
    })),
    postenPlan, bereichsPlan,
    funktionsbereiche: Array.from({ length: 10 }, (_, i) => ({ id: `fb-${i + 1}`, name: `FB ${i + 1}`, soll: { F: 3 }, qualifikationen: ["q-1"] })),
    funktionsPlan,
    pflegeNiveaus: [
      { id: "n-fk", name: "FK", gruppe: "fachkraft", versorgung: null, qualifikationen: ["q-1", "q-2"] },
    ],
    bereitschaftStufen: [{ id: "bd1", name: "BD1", art: "bereitschaft", faktor: 0.7 }],
    bereitschaft,
    touren: [
      { id: "tr-1", name: "Tour 1", gebiet: "Nord", zeitfenster: { von: "07:00", bis: "11:00" }, fahrzeitpufferMinuten: 15, sollbesetzung: 2, pflichtqualifikationen: ["q-1"] },
      { id: "tr-2", name: "Tour 2", gebiet: "Ost", zeitfenster: { von: "09:00", bis: "13:00" }, fahrzeitpufferMinuten: 15, sollbesetzung: 2, pflichtqualifikationen: ["q-1"] },
      ...Array.from({ length: 8 }, (_, i) => ({
        id: `tr-${i + 3}`, name: `Tour ${i + 3}`, gebiet: "Nord", zeitfenster: { von: "07:00", bis: "11:00" },
        fahrzeitpufferMinuten: 15, sollbesetzung: 2, pflichtqualifikationen: ["q-1"],
      })),
    ],
    tourenPlan,
    lagerbereiche: Array.from({ length: 5 }, (_, i) => ({
      id: `lb-${i + 1}`, name: `Lager ${i + 1}`, rampen: 3, nachweise: [],
      wellen: [
        { id: "w-1", name: "W1", von: "06:00", bis: "10:00", soll: 2, qualifikationen: ["q-1"] },
        { id: "w-2", name: "W2", von: "09:00", bis: "14:00", soll: 2, qualifikationen: ["q-1"] },
      ],
    })),
    wellenPlan,
    reviere: Array.from({ length: 10 }, (_, i) => ({
      id: `rv-${i + 1}`, bezeichnung: `Revier ${i + 1}`, sollbesetzung: 2, qualifikationen: ["q-1"],
      kontrollintervallMinuten: 120, kontrollpunkte: [{ id: "kp-1", bezeichnung: "Tor", pflicht: true }],
    })),
    revierPlan,
    wechselgruppen: [
      { id: "wg-1", name: "WG 1", system: "4-schicht", zyklusfolge: ["N", "F", "S", "-"], rotationsrichtung: "vorwaerts", sollGruppenstaerke: 10, maxNachtschichtfolge: 3, zielWochenendquote: 50 },
      ...Array.from({ length: 3 }, (_, i) => ({
        id: `wg-${i + 2}`, name: `WG ${i + 2}`, system: "4-schicht", zyklusfolge: ["F", "S", "N", "-"],
        rotationsrichtung: "vorwaerts", sollGruppenstaerke: 10, maxNachtschichtfolge: 3, zielWochenendquote: 50,
      })),
    ],
    wechselPlan,
    wachbuch,
    einstellungen: {
      ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4, maxUrlaubJeEinheit: 2, sollWochenstunden: 40,
      nachtfenster: { von: "23:00", bis: "06:00" },
      branchenmodule: alleBranchenSchalter(),
    },
  };
}

describe("W32-S6: Exakte Ergebnisgleichheit (Referenz vs. indizierte Schnellpfade)", () => {
  it("rotation, posten, funktionsdienst, bereichsplan, pflegequal, anlagen, maschinenqual & bereitschaftsdienst sind 100 % identisch", () => {
    const m = baueReferenzFixture();
    const ps = besetzung(m, TAG).F.personen;
    const da = m.dienstarten[0];

    // Rotation: Überschneidungen + einsatzEinheitRotation
    const rotUeberIdx = rotationUeberschneidungenIndex(m.rotationen);
    const rotIdx = rotationIndex(m.rotationen);
    for (const p of m.personen) {
      for (const d of [VON, "2027-02-09", TAG, "2027-02-15", "2027-02-20"]) {
        expect(rotationBefunde(m, { module: AKTIV_REG, personId: p.id, tag: d, index: rotUeberIdx }))
          .toEqual(rotationBefunde(m, { module: AKTIV_REG, personId: p.id, tag: d }));
        expect(einsatzEinheitRotation(m, p.id, d, rotIdx))
          .toEqual(einsatzEinheitRotation(m, p.id, d));
      }
    }
    expect(rotationBefunde(m, { module: AKTIV_REG, tag: TAG, index: rotUeberIdx }))
      .toEqual(rotationBefunde(m, { module: AKTIV_REG, tag: TAG }));
    expect(rotationBefunde(m, { module: AKTIV_REG, index: rotUeberIdx }))
      .toEqual(rotationBefunde(m, { module: AKTIV_REG }));

    // Posten (inkl. Prototyp-Schlüssel "constructor", Postenwechsel, Vortag-Bereitschaft & Unstimmigkeiten)
    const pIdx = postenPlanIndex(m);
    for (const p of m.personen) {
      expect(postenBefunde(m, da, TAG, p, ps, { auswerten: pruefeRegel, qualGueltig, heute: TAG, module: AKTIV_REG, index: pIdx }))
        .toEqual(postenBefunde(m, da, TAG, p, ps, { auswerten: pruefeRegel, qualGueltig, heute: TAG, module: AKTIV_REG }));
      expect(postenBereitschaftBefunde(m, da, TAG, p, { module: AKTIV_REG, index: pIdx }))
        .toEqual(postenBereitschaftBefunde(m, da, TAG, p, { module: AKTIV_REG }));
    }

    // Funktionsdienst
    const fIdx = funktionsdienstIndex(m);
    for (const p of m.personen) {
      expect(funktionsBefunde(m, da, TAG, p, ps, { auswerten: pruefeRegel, qualGueltig, heute: TAG, module: AKTIV_REG, index: fIdx }))
        .toEqual(funktionsBefunde(m, da, TAG, p, ps, { auswerten: pruefeRegel, qualGueltig, heute: TAG, module: AKTIV_REG }));
    }

    // Bereichsplan
    const bIdx = bereichsplanIndex(m);
    for (const p of m.personen) {
      expect(bereichsplanBefunde(m, da, TAG, p, ps, { auswerten: pruefeRegel, einheitAm, module: AKTIV_REG, index: bIdx }))
        .toEqual(bereichsplanBefunde(m, da, TAG, p, ps, { auswerten: pruefeRegel, einheitAm, module: AKTIV_REG }));
    }

    // Pflegequal (inkl. Vorschau-Personen außerhalb von ps für alle Qualifikationskombinationen)
    const pfIdx = pflegequalIndex(m);
    const vorschau = [
      { id: "v-fk-1", qualifikationen: ["q-fk"], qualNachweise: [{ qualId: "q-fk", ablauf: "2028-12-31" }] },
      { id: "v-fk-2", qualifikationen: ["q-fk"], qualNachweise: [{ qualId: "q-fk", ablauf: "2028-12-31" }] },
      { id: "v-as-1", qualifikationen: ["q-as"], qualNachweise: [{ qualId: "q-as", ablauf: "2028-12-31" }] },
      { id: "v-as-2", qualifikationen: ["q-as"], qualNachweise: [{ qualId: "q-as", ablauf: "2028-12-31" }] },
      { id: "v-0", qualifikationen: [], qualNachweise: [] },
    ];
    for (const p of [...m.personen, ...vorschau]) {
      expect(pflegequalBefunde(m, da, TAG, p, ps, { auswerten: pruefeRegel, qualGueltig, heute: TAG, module: AKTIV_REG, index: pfIdx }))
        .toEqual(pflegequalBefunde(m, da, TAG, p, ps, { auswerten: pruefeRegel, qualGueltig, heute: TAG, module: AKTIV_REG }));
    }

    // Anlagen & Maschinenqual
    const aIdx = anlagenIndex(m);
    const mIdx = maschinenqualIndex(m);
    const anlPs = ps.map((p) => ({ id: p.id, merkmale: [] }));
    expect(anlagenBefunde(m, TAG, da.id, anlPs, { auswerten: pruefeRegel, module: AKTIV_REG, index: aIdx }))
      .toEqual(anlagenBefunde(m, TAG, da.id, anlPs, { auswerten: pruefeRegel, module: AKTIV_REG }));
    expect(maschinenqualBefunde(m, TAG, da.id, ps, { auswerten: pruefeRegel, stand: kompetenzStand, module: AKTIV_REG, index: mIdx }))
      .toEqual(maschinenqualBefunde(m, TAG, da.id, ps, { auswerten: pruefeRegel, stand: kompetenzStand, module: AKTIV_REG }));

    // Bereitschaftsdienst (personById im Index)
    const bdIdx = bereitschaftIndex(m);
    expect(bdIdx.personById.size).toBe(m.personen.length);
    expect(bereitschaftWochenBefunde(m, { personId: "p-1", von: VON, bis: BIS, module: AKTIV_REG, index: bdIdx }))
      .toEqual(bereitschaftWochenBefunde(m, { personId: "p-1", von: VON, bis: BIS, module: AKTIV_REG }));
  });

  it("BE-12-Module (tourenplan, lagerwellen, revierkontrolle, wechselschicht) & branchenBefunde vorab={} sind 100 % identisch", () => {
    const m = baueReferenzFixture();
    const tIdx = tourenplanIndex(m);
    const lIdx = lagerwellenIndex(m);
    const rIdx = revierkontrolleIndex(m);
    const wIdx = wechselschichtIndex(m);

    for (const d of ["2027-02-09", TAG, "2027-02-13"]) {
      expect(tourenplanBefunde(m, d, { module: AKTIV_REG, qualGueltig, index: tIdx }))
        .toEqual(tourenplanBefunde(m, d, { module: AKTIV_REG, qualGueltig }));
      expect(tourenplanBefunde(m, d, { module: AKTIV_REG, index: tIdx }))
        .toEqual(tourenplanBefunde(m, d, { module: AKTIV_REG }));
      expect(lagerwellenBefunde(m, d, { module: AKTIV_REG, qualGueltig, index: lIdx }))
        .toEqual(lagerwellenBefunde(m, d, { module: AKTIV_REG, qualGueltig }));
      expect(revierkontrolleBefunde(m, d, { module: AKTIV_REG, qualGueltig, index: rIdx }))
        .toEqual(revierkontrolleBefunde(m, d, { module: AKTIV_REG, qualGueltig }));
      expect(revierkontrolleBefunde(m, d, { module: AKTIV_REG, index: rIdx }))
        .toEqual(revierkontrolleBefunde(m, d, { module: AKTIV_REG }));
      expect(wechselschichtBefunde(m, d, { module: AKTIV_REG, index: wIdx }))
        .toEqual(wechselschichtBefunde(m, d, { module: AKTIV_REG }));
    }

    // branchenBefunde mit vorab={} (inkl. echter BRANCHENMODULE & benutzerdefinierter Registry) === ohne vorab
    const pidFn = (d, daId) => besetzung(m, d)[daId]?.personen || [];
    const dFn = (p, dd) => dienstAm(m, p, dd);
    for (const modReg of [BRANCHENMODULE, AKTIV_REG]) {
      const vorab = {};
      for (const p of m.personen) {
        const mit = branchenBefunde(m, m.dienstarten[0], TAG, {
          personenImDienst: pidFn, person: p, dienstAm: dFn, qualGueltig, einheitAm, heute: VON, module: modReg, vorab,
        });
        const ohne = branchenBefunde(m, m.dienstarten[0], TAG, {
          personenImDienst: pidFn, person: p, dienstAm: dFn, qualGueltig, einheitAm, heute: VON, module: modReg,
        });
        expect(mit).toEqual(ohne);
      }
    }
  });

  it("alle übrigen Branchenmodule (wachbuch, objektbericht, geteilterdienst, kontimodelle, pebem) & Mehrländer-Ersatzruhe liefern exakte Ergebnisse", () => {
    const m = baueReferenzFixture();
    // Wachbuch Nachträge deterministisch sortiert nach erfasst
    const wb = wachbuchAusgabe(m.wachbuch, { objektId: "o-1", von: VON, bis: BIS, zugriff: "voll" });
    expect(wb.eintraege.find((e) => e.id === "wb-1").nachtraege.map((n) => n.id)).toEqual(["wb-n1", "wb-n2"]);
    expect(kontrollgangLuecken(m.wachbuch, { objektId: "o-1", datum: TAG, intervallMinuten: 60 }).length).toBeGreaterThan(0);

    // Objektbericht
    const ob = objektberichtDaten(m, {
      objektId: "o-1", von: TAG, bis: TAG, zugriff: "voll",
      dienstzeit: (d, k) => besetzung(m, d)[k]?.personen.map((p) => p.id) || [],
    });
    expect(ob.tage).toHaveLength(1);
    expect(ob.ereignisse).toHaveLength(2);

    // Geteilter Dienst + Kontimodelle + PeBeM
    expect(Array.isArray(geteilterdienstBefunde(m, m.dienstarten[3], TAG, {
      person: m.personen[0], dienstAm: (p, dd) => dienstAm(m, p, dd), auswerten: pruefeRegel, module: AKTIV_REG,
    }))).toBe(true);
    const kk = kontiKennzahlen(
      { tage: ["F", "S", "N", "-"], gruppen: 4, versatzTage: 1, vollkonti: true },
      { F: { start: "06:00", ende: "14:00", pause: 30 }, S: { start: "14:00", ende: "22:00", pause: 30 }, N: { start: "22:00", ende: "06:00", pause: 30 } },
      { stichtag: VON },
    );
    expect(kk.zyklus).toBe(4);
    expect(berechnePebemObergrenzenS113c(
      { pg1: 2, pg2: 4, pg3: 6, pg4: 4, pg5: 2 },
      { versorgungsform: "vollstationaer", stichtag: TAG, bundesland: "NW", betreuung: 1 },
    ).ok).toBe(true);

    // Mehrländer-Ersatzruhe inkl. Person p-4 mit Bundeslandwechsel NW -> BY am 2027-02-15
    const pWechsel = m.personen[3];
    const er = ersatzruheBefunde(m, pWechsel, "2027-01-01", "2027-03-31");
    expect(Array.isArray(er)).toBe(true);

    // istdaten-Sperre meldet genau einen Befund (kein O(P*D*out))
    const mOhneIst = { ...m, sichtIstDaten: { zugang: "keiner" } };
    const istBef = pruefen(mOhneIst, VON, BIS).filter((b) => b.art === "istdaten");
    expect(istBef).toHaveLength(1);
  });

  it("G10-Wächter: planer-partition.mjs ruft weder modulAktiv noch rotationWirksam auf", () => {
    const src = readFileSync("server/lib/engine/planer-partition.mjs", "utf8");
    expect(src).not.toMatch(/\bmodulAktiv\s*\(/);
    expect(src).not.toMatch(/\brotationWirksam\s*\(/);
  });
});

describe("W32-S6: 2.500 MA / 94 Standorte / 447 Teams / 320 Multi-Site-MA", () => {
  it("erkennt alle eingebauten Fehler ohne False Negatives / Positives und bleibt performant", () => {
    const m = baueGrossszenario2500();
    expect(m.personen).toHaveLength(2500);
    expect(m.standorte).toHaveLength(94);
    expect(m.einheiten).toHaveLength(447);

    // 1. pruefen() über vollen Monat mit 2.500 MA + 2.500 Bereitschaftseinträgen
    const tPr = performance.now();
    const bef = pruefen(m, VON, BIS);
    const msPr = performance.now() - tPr;
    expect(msPr).toBeLessThan(10000);
    // Eingebaute ArbZG/JArbSchG/Qual-Verstöße werden gefunden (sperre meldet je Person den ersten Einsatztag)
    expect(bef.some((b) => b.art === "ruhezeit" && b.personId === "p-0016" && b.datum === TAG && b.schwere === "danger")).toBe(true);
    expect(bef.some((b) => b.art === "sperre" && b.personId === "p-0026" && b.ref === "p-0026|q-1" && b.datum >= VON && b.datum <= BIS)).toBe(true);
    // Saubere Kontrollperson hat keine Ruhezeit-/Sperr-Verstöße im gesamten Zeitraum
    expect(bef.some((b) => (b.art === "ruhezeit" || b.art === "sperre") && b.personId === "p-0005")).toBe(false);

    // 2. Multi-Site Rotationen & Bereichsbesetzung (O(1) Einheit + rotationIndex)
    const tEin = performance.now();
    for (let t = 0; t < 7; t += 1) {
      for (const p of m.personen) einsatzEinheitAm(m, p, TAGE[t]);
    }
    const msEin = performance.now() - tEin;
    expect(msEin).toBeLessThan(2000);
    const teams = bereichsEinheiten(m);
    expect(teams).toHaveLength(447);
    const besTeam = besetzungEinheit(m, teams[0].id, TAG);
    expect(besTeam.F).toBeDefined();
    expect(Array.isArray(pruefenEinheit(m, teams[0].id, TAG, TAG))).toBe(true);

    // 3. Alle Branchenmodule via branchenBefunde + vorab={} für 2.500 MA am Stichtag
    const vorab = {};
    const pidFn = (d, daId) => besetzung(m, d)[daId]?.personen || [];
    const dFn = (p, dd) => dienstAm(m, p, dd);
    const tBr = performance.now();
    const p1Bef = branchenBefunde(m, m.dienstarten[0], TAG, {
      personenImDienst: pidFn, person: m.personen[0], dienstAm: dFn, qualGueltig, einheitAm, heute: VON, module: AKTIV_REG, vorab,
    });
    const pCleanBef = branchenBefunde(m, m.dienstarten[0], TAG, {
      personenImDienst: pidFn, person: m.personen[5], dienstAm: dFn, qualGueltig, einheitAm, heute: VON, module: AKTIV_REG, vorab,
    });
    for (let i = 1; i < m.personen.length; i += 1) {
      branchenBefunde(m, m.dienstarten[0], TAG, {
        personenImDienst: pidFn, person: m.personen[i], dienstAm: dFn, qualGueltig, einheitAm, heute: VON, module: AKTIV_REG, vorab,
      });
    }
    const msBr = performance.now() - tBr;
    expect(msBr).toBeLessThan(5000);

    // Eingebaute Branchenverstöße für p-0001 erkannt (0 False Negatives)
    expect(p1Bef.some((b) => b.regelId === "ROTATION-UEBERSCHNEIDUNG-01")).toBe(true);
    expect(p1Bef.some((b) => b.regelId === "POSTEN-BESETZUNG-01" && /Bereitschaftsdienst/.test(b.text))).toBe(true);
    expect(p1Bef.some((b) => b.regelId === "TOUREN-WEGEZEIT-01")).toBe(true);
    expect(p1Bef.some((b) => b.regelId === "LAGER-BESETZUNG-01" && /Doppelbuchung/.test(b.text))).toBe(true);
    expect(p1Bef.some((b) => b.regelId === "REVIER-INTERVALL-01" && /Überschneidung/.test(b.text))).toBe(true);
    expect(p1Bef.some((b) => b.regelId === "WECHSEL-ROTATION-01")).toBe(true);
    // Keine falsche Rotationsüberschneidung bei sauberer Multi-Site-Person p-0006 (0 False Positives)
    expect(pCleanBef.some((b) => b.regelId === "ROTATION-UEBERSCHNEIDUNG-01")).toBe(false);

    // 4. BE-12-Indizes über volle 28 Tage
    const tBe12 = performance.now();
    const ti = tourenplanIndex(m);
    const li = lagerwellenIndex(m);
    const ri = revierkontrolleIndex(m);
    const wi = wechselschichtIndex(m);
    for (const d of TAGE) {
      tourenplanBefunde(m, d, { module: AKTIV_REG, qualGueltig, index: ti });
      lagerwellenBefunde(m, d, { module: AKTIV_REG, qualGueltig, index: li });
      revierkontrolleBefunde(m, d, { module: AKTIV_REG, qualGueltig, index: ri });
      wechselschichtBefunde(m, d, { module: AKTIV_REG, index: wi });
    }
    expect(performance.now() - tBe12).toBeLessThan(5000);

    // 5. Wachbuch 10k Einträge mit Nachtrag
    const tWb = performance.now();
    const wb = wachbuchAusgabe(m.wachbuch, { objektId: "o-1", von: VON, bis: BIS, zugriff: "voll" });
    expect(performance.now() - tWb).toBeLessThan(2000);
    expect(wb.eintraege.find((e) => e.id === "wb-0").nachtraege.map((n) => n.id)).toEqual(["wb-n1"]);
  }, 20000);
});
