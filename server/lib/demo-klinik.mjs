/* ==========================================================================
   DEMO-KLINIK — Isoliertes, rein synthetisches Datenmodul (PB-36-07..09)

   Stellt einen deterministischen Demo-Klinikbetrieb mit ausschließlich dem
   Branchenpaket `klinik` (inkl. darin enthaltenem `pflege`-Umfang ohne
   Doppelbuchung, W54) bereit:
     - Pflegequalifikationen (Fachkraft / Assistenz / Betreuung § 43b SGB XI)
     - Bereichsplanung (Stationen mit Bereichen)
     - Bereitschaftsdienst & Rufbereitschaft (inkl. Inanspruchnahme und offener
       Tariffaktor-Kennzeichnung „ungeklärt“ nach R1 a / R4 a)
     - Geteilter Dienst (zwei Abschnitte, Lücke keine Arbeitszeit/Ruhezeit)
     - Funktionsdienste (OP, Anästhesie, Endoskopie)
     - Rotationen (Einsatz, bestätigter Zugehörigkeitswechsel, Pflichtziel)
     - Offene synthetische Krankmeldung am Stichtag (ohne Notiz/Diagnose, 25.02)
     - §-87-BetrVG-Metadaten (`mitbestimmungsnachweis` im Schema von
       `entwurfsmodell-aktivierung.mjs`, sowie strukturiertes Metadaten-Objekt
       und gültiges `avr-diakonie-rahmen`-Grundgerüst ohne erfundene Tarifwerte)

   Strikte Grenzen:
     - Rein synthetisch: 0 echte Personennamen, 0 PII, RFC-2606-Domain `.invalid`.
     - Deterministisch: keine Systemuhr (`Date.now()`/`new Date()`), kein Zufall;
       der Stichtag kommt explizit (Vorgabe: `DEMO_KLINIK_STICHTAG`).
     - Isoliert: `server/lib/erstbefuellung.mjs` (`DEMO_KENNUNGEN` mit genau 3
       Betrieben) und `server/funktionen/daten.mjs` bleiben unangetastet.
     - Keine Cross-Branch-Daten (`objekte`, `postenPlan`, `wachbuch`, `touren`,
       `tourenPlan`, `lagerbereiche`, `wellenPlan`, `reviere`, `revierPlan`,
       `wechselgruppen`, `wechselPlan`, Anlagen, §-34a-Nachweise).
   ========================================================================== */

import { isDeepStrictEqual } from "node:util";
import { addDays, montag } from "./regelwerk.mjs";
import { VERSION } from "./leerbetrieb.mjs";
import { MATRIX } from "./rechte.mjs";
import {
  einheitLabel,
  qualifikationenFuer,
  dienstartenFuer,
  quoteFuer,
} from "./branchen.mjs";
import { AKTUELLE_PREISVERSION } from "./preise.mjs";
import { kalendertagEcht } from "./betriebszeit.mjs";
import { vorlageKlonen } from "./branchenregelwerke.mjs";
import { vereinbarungenHash } from "./entwurfsmodell-aktivierung.mjs";
import { GENEHMIGT_DURCH_ZEITABLAUF } from "./mitbestimmung-workflow.mjs";
import {
  altBestandSchluessel,
  bestandLesenStreng,
  bestandSchreiben,
  geteilterStandLeeren,
  journalSchluessel,
} from "./bestand.mjs";
import { pruefeGestalt } from "./gestalt.mjs";
import { alleKontenStreng, kontoSchreiben } from "./konten.mjs";
import { KONTEN_SPERRE, unterRaumsperre } from "./raumsperre.mjs";
import { kernSchluessel } from "./scherben.mjs";

export const DEMO_KLINIK_RAUM = "demo-klinik";
export const DEMO_KLINIK_ID = "m-demo-klinik";
export const DEMO_KLINIK_STICHTAG = "2026-12-25";
export const DEMO_KLINIK_GRUPPE = "Klinik";
export const DEMO_KLINIK_PAKETE = Object.freeze(["klinik"]);
export const DEMO_KLINIK_MODULE = Object.freeze([
  "bereichsplan",
  "pflegequal",
  "bereitschaftsdienst",
  "geteilterdienst",
  "funktionsdienst",
  "rotation",
]);
export const DEMO_KLINIK_FREMD_MODULE = Object.freeze([
  "posten",
  "wachbuch",
  "objektbericht",
  "anlagen",
  "maschinenqual",
  "kontimodelle",
  "tourenplan",
  "lagerwellen",
  "revierkontrolle",
  "wechselschicht",
]);

/** Synthetische §-87-BetrVG-Metadaten (ersetzen keine reale Beteiligung oder Betriebsvereinbarung). */
export const DEMO_KLINIK_PARAGRAPH_87 = Object.freeze({
  normen: Object.freeze([
    Object.freeze({
      tatbestand: "§ 87 Abs. 1 Nr. 2 BetrVG",
      gegenstand: "monatsplan",
      titel: "Beginn, Ende und Verteilung der Arbeitszeit (Schichtfolge, Bereitschaft, geteilte Dienste)",
      status: "vorlaeufig",
      genehmigtDurchZeitablauf: GENEHMIGT_DURCH_ZEITABLAUF,
    }),
    Object.freeze({
      tatbestand: "§ 87 Abs. 1 Nr. 6 BetrVG",
      gegenstand: "branchenmodul",
      titel: "Einführung und Anwendung technischer Einrichtungen (Zeiterfassung und Planungsauswertung)",
      status: "vorlaeufig",
      genehmigtDurchZeitablauf: GENEHMIGT_DURCH_ZEITABLAUF,
    }),
  ]),
  hinweis: "Ausschließlich synthetische Demo-Metadaten; sie ersetzen keine Mitbestimmung des Betriebsrats und keine Betriebsvereinbarung.",
});

const TAG_MUSTER = /^\d{4}-\d{2}-\d{2}$/;

function pruefeStichtag(stichtag) {
  if (typeof stichtag !== "string" || !TAG_MUSTER.test(stichtag) || !kalendertagEcht(stichtag)) {
    throw new RangeError(`demo-klinik: Ungültiger Stichtag „${String(stichtag)}“ (erwartet JJJJ-MM-TT).`);
  }
  return stichtag;
}

/**
 * Erzeugt die unveränderte, gültige Regelwerksvorlage `avr-diakonie-rahmen`
 * (alle nicht-gesetzlichen Tarifwerte bleiben strikt `null`).
 */
export function demoKlinikRegelwerkVorlage() {
  return vorlageKlonen("avr-diakonie-rahmen");
}

/**
 * Erzeugt die synthetischen Vereinbarungs-Eingangsdaten für `nachweisFehler`
 * (`server/lib/entwurfsmodell-aktivierung.mjs`).
 * @param {string} [stichtag]
 */
export function demoKlinikMitbestimmungsEingabe(stichtag = DEMO_KLINIK_STICHTAG) {
  const tag = pruefeStichtag(stichtag);
  const abgeschlossenAm = addDays(tag, -30);
  return {
    vertretung: "betriebsrat",
    hinweisGelesen: true,
    vereinbarungen: [
      {
        art: "betriebsvereinbarung",
        bezeichnung: "Demo-BV Arbeitszeit, Bereitschaft & geteilte Dienste (synthetisch)",
        abgeschlossenAm,
        gegenstand: "Schichtfolge, Bereitschafts- und Rufbereitschaftsgrenzen sowie geteilte Dienste (§ 87 Abs. 1 Nr. 2 BetrVG)",
        fundstelle: "Demo-Archiv Abschnitt 87.1.2 (synthetisch)",
      },
      {
        art: "betriebsvereinbarung",
        bezeichnung: "Demo-BV Zeiterfassung & Planungsmodule (synthetisch)",
        abgeschlossenAm,
        gegenstand: "Einsatz der technischen Einrichtungen und Auswertungen (§ 87 Abs. 1 Nr. 6 BetrVG)",
        fundstelle: "Demo-Archiv Abschnitt 87.1.6 (synthetisch)",
      },
    ],
  };
}

/**
 * Erzeugt den gespeicherten `einstellungen.mitbestimmungsnachweis`-Datensatz
 * im exakten Schema von `server/lib/entwurfsmodell-aktivierung.mjs`.
 * @param {string} [stichtag]
 */
export function demoKlinikMitbestimmungsnachweis(stichtag = DEMO_KLINIK_STICHTAG) {
  const tag = pruefeStichtag(stichtag);
  const eingabe = demoKlinikMitbestimmungsEingabe(tag);
  const am = `${tag}T08:00:00.000Z`;
  const von = "pk-lt-01";
  return {
    stand: 1,
    vertretung: eingabe.vertretung,
    vereinbarungen: eingabe.vereinbarungen.map((v) => ({ ...v })),
    am,
    von,
    verlauf: [
      {
        stand: 1,
        am,
        von,
        vertretung: eingabe.vertretung,
        vereinbarungenHash: vereinbarungenHash(eingabe.vereinbarungen),
      },
    ],
  };
}

function baueQualifikationen() {
  const basis = qualifikationenFuer("klinik");
  return [
    ...basis,
    {
      id: "q9",
      name: "Pflegeassistenz",
      kurz: "PA",
      ebene: "land",
      bezug: "person",
      gueltigMonate: null,
      nachweisPflicht: false,
      fachkraft: false,
      grundlage: "Landesrecht (Demo-Platzhalter)",
    },
    {
      id: "q10",
      name: "Betreuungskraft § 43b",
      kurz: "BK",
      ebene: "bund",
      bezug: "taetigkeit",
      gueltigMonate: null,
      nachweisPflicht: false,
      fachkraft: false,
      merkmal: "betreuung",
      grundlage: "§ 43b SGB XI (Demo-Platzhalter)",
    },
  ];
}

function bauePerson({
  id,
  nachname,
  rolle,
  bereich,
  einheitId,
  funktion,
  qualifikationen,
  qualsById,
  tag,
  eintritt,
  imSchichtdienst = true,
  springer = false,
}) {
  const ablauf = addDays(tag, 180);
  const qualNachweise = qualifikationen.map((qualId) => {
    const q = qualsById.get(qualId);
    return {
      qualId,
      ablauf: q && q.gueltigMonate ? ablauf : null,
      datei: null,
      vorhanden: true,
    };
  });
  return {
    id,
    vorname: "Demo",
    nachname,
    rolle,
    bereich,
    status: "aktiv",
    eintritt,
    einheitId,
    zugehoerigkeit: [{ ab: eintritt, einheitId }],
    funktion,
    qualifikationen: [...qualifikationen],
    qualNachweise,
    wochenstunden: 38.5,
    imSchichtdienst,
    springer,
    verfuegbarkeit: { aktiv: false, raster: Array(21).fill(true) },
    nachweise: [],
    kontrastmodus: false,
    einfuehrung: { erledigt: true, schritt: 0 },
    notiz: "",
    einarbeitung: null,
    rolleSeit: eintritt,
  };
}

/**
 * Erzeugt den vollständigen, deterministischen, rein synthetischen
 * Demo-Klinikbetrieb mit ausschließlich dem Paket `klinik`.
 *
 * @param {{ stichtag?: string }} [opt]
 */
export function demoKlinikMandant({ stichtag = DEMO_KLINIK_STICHTAG } = {}) {
  const tag = pruefeStichtag(stichtag);
  const folgetag = addDays(tag, 1);
  const jahr = Number(tag.slice(0, 4));
  const jahrStart = `${jahr}-01-01`;
  const eintritt = `${jahr - 1}-01-01`;
  const zeitpunkt = `${tag}T08:00:00.000Z`;
  const rotVon = addDays(tag, -3);
  const rotBis = addDays(tag, 10);
  const zugVon = addDays(tag, -14);
  const zugBestaetigt = addDays(tag, -15);
  const zielVon = addDays(tag, -30);

  const qualifikationen = baueQualifikationen();
  const qualsById = new Map(qualifikationen.map((q) => [q.id, q]));

  const standorte = [
    {
      id: "st-kl-1",
      name: "Klinikgebäude Nord (Demo)",
      bundesland: "HE",
      land: "HE",
      radius: 200,
    },
  ];

  const einheiten = [
    {
      id: "e-st-a",
      name: "Station A — Innere (Demo)",
      farbe: "#1D4ED8",
      versatz: 0,
      pool: false,
      standortId: "st-kl-1",
      bereiche: [
        { id: "b-a1", name: "Flügel Ost", soll: { F: 1, S: 1 } },
        { id: "b-a2", name: "Flügel West", soll: { F: 1 } },
      ],
    },
    {
      id: "e-st-b",
      name: "Station B — Chirurgie (Demo)",
      farbe: "#126369",
      versatz: 7,
      pool: false,
      standortId: "st-kl-1",
      bereiche: [
        { id: "b-b1", name: "Akutpflege", soll: { F: 1, S: 1 } },
      ],
    },
    {
      id: "e-pool",
      name: "Springerpool (Demo)",
      farbe: "#6B7280",
      versatz: 0,
      pool: true,
      standortId: "st-kl-1",
    },
  ];

  const standardDienste = dienstartenFuer("klinik").map((d) => ({
    ...d,
    faktor: 1,
    posten: false,
    quelle: null,
    ruhezeitNeutral: false,
    rufbereitschaft: false,
    mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 },
    mindestQual: { q1: 1 },
  }));
  const geteilterDienst = {
    id: "GD",
    name: "Geteilter Dienst (Demo)",
    kurz: "GD",
    start: "07:00",
    ende: "11:00",
    zweiterAbschnitt: { start: "16:00", ende: "20:00" },
    pause: 30,
    farbe: "#6D28D9",
    ort: "Station A",
    faktor: 1,
    posten: false,
    quelle: null,
    ruhezeitNeutral: false,
    rufbereitschaft: false,
    mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 },
    mindestQual: {},
  };
  const dienstarten = [...standardDienste, geteilterDienst];

  const personen = [
    bauePerson({
      id: "pk-lt-01",
      nachname: "Leitung 01",
      rolle: "leitung",
      bereich: "ALLE",
      einheitId: "e-st-a",
      funktion: "Klinikleitung",
      qualifikationen: ["q1", "q6", "q7", "q8"],
      qualsById,
      tag,
      eintritt,
      imSchichtdienst: false,
    }),
    bauePerson({
      id: "pk-pl-01",
      nachname: "Planung 01",
      rolle: "planer",
      bereich: "ALLE",
      einheitId: "e-st-b",
      funktion: "Dienstplanung",
      qualifikationen: ["q1", "q6", "q7"],
      qualsById,
      tag,
      eintritt,
      imSchichtdienst: false,
    }),
    bauePerson({
      id: "pk-br-01",
      nachname: "Betriebsrat 01",
      rolle: "betriebsrat",
      bereich: "ALLE",
      einheitId: "e-st-a",
      funktion: "Interessenvertretung",
      qualifikationen: ["q6", "q7"],
      qualsById,
      tag,
      eintritt,
      imSchichtdienst: false,
    }),
    bauePerson({
      id: "pk-ar-01",
      nachname: "Arzt 01",
      rolle: "mitarbeiter",
      bereich: "e-st-a",
      einheitId: "e-st-a",
      funktion: "Ärztlicher Dienst",
      qualifikationen: ["q2", "q3", "q5", "q6", "q7", "q8"],
      qualsById,
      tag,
      eintritt,
    }),
    bauePerson({
      id: "pk-pf-01",
      nachname: "Pflegefach 01",
      rolle: "subplaner",
      bereich: "e-st-a",
      einheitId: "e-st-a",
      funktion: "Fachkraft",
      qualifikationen: ["q1", "q4", "q5", "q6", "q7", "q8"],
      qualsById,
      tag,
      eintritt,
    }),
    bauePerson({
      id: "pk-pf-02",
      nachname: "Pflegefach 02",
      rolle: "mitarbeiter",
      bereich: "e-st-a",
      einheitId: "e-st-a",
      funktion: "Fachkraft",
      qualifikationen: ["q1", "q5", "q6", "q7"],
      qualsById,
      tag,
      eintritt,
    }),
    bauePerson({
      id: "pk-pf-03",
      nachname: "Pflegefach 03",
      rolle: "mitarbeiter",
      bereich: "e-st-b",
      einheitId: "e-st-b",
      funktion: "Fachkraft",
      qualifikationen: ["q1", "q4", "q6", "q7"],
      qualsById,
      tag,
      eintritt,
    }),
    bauePerson({
      id: "pk-pa-01",
      nachname: "Assistenz 01",
      rolle: "mitarbeiter",
      bereich: "e-st-b",
      einheitId: "e-st-b",
      funktion: "Pflegeassistenz",
      qualifikationen: ["q9", "q6", "q7"],
      qualsById,
      tag,
      eintritt,
    }),
    bauePerson({
      id: "pk-bk-01",
      nachname: "Betreuung 01",
      rolle: "mitarbeiter",
      bereich: "e-st-a",
      einheitId: "e-st-a",
      funktion: "Betreuungskraft",
      qualifikationen: ["q10", "q6", "q7"],
      qualsById,
      tag,
      eintritt,
    }),
    bauePerson({
      id: "pk-sp-01",
      nachname: "Springer 01",
      rolle: "mitarbeiter",
      bereich: "e-pool",
      einheitId: "e-pool",
      funktion: "Fachkraft",
      qualifikationen: ["q1", "q4", "q5", "q6", "q7", "q8"],
      qualsById,
      tag,
      eintritt,
      springer: true,
    }),
  ];

  const modulEintrag = (extra = {}) => ({
    an: true,
    geaendertAm: zeitpunkt,
    eingeschaltetAm: zeitpunkt,
    ...extra,
  });

  return {
    id: DEMO_KLINIK_ID,
    name: "Demo-Klinik Beispielstadt (Synthetisch)",
    branche: "klinik",
    einheitLabel: einheitLabel("klinik"),
    bundesland: "HE",
    tarif: "pro",
    preisversion: AKTUELLE_PREISVERSION,
    preisversionZustimmungen: [],
    paketZustimmungen: [],
    preisgestaltung: {},
    status: "test",
    seit: tag,
    stichtag: null,
    kontakt: "demo-klinik@example.invalid",
    anschrift: "Beispielallee 10\n00000 Beispielstadt",
    anker: montag(tag),
    zyklus: {
      wochen: 1,
      tage: ["F", "F", "S", "S", "N", "-", "-"],
      vorlage: null,
    },
    matrix: JSON.parse(JSON.stringify(MATRIX)),
    standorte,
    einheiten,
    dienstarten,
    qualifikationen,
    personen,
    abwesenheiten: [],
    krankmeldungen: [
      {
        id: "km-demo-klinik-01",
        personId: "pk-bk-01",
        von: tag,
        bis: tag,
        status: "eingegangen",
        verlauf: [
          {
            schritt: "eingegangen",
            von: "pk-bk-01",
            rolle: "mitarbeiter",
            zeit: zeitpunkt,
          },
        ],
      },
    ],
    abweichungen: {
      [`pk-ar-01|${tag}`]: "F",
      [`pk-pf-01|${tag}`]: "F",
      [`pk-pf-02|${tag}`]: "GD",
      [`pk-pf-03|${tag}`]: "F",
      [`pk-pa-01|${tag}`]: "S",
      [`pk-bk-01|${tag}`]: "F",
      [`pk-pf-01|${folgetag}`]: "F",
      [`pk-pf-02|${folgetag}`]: "F",
      [`pk-pf-03|${folgetag}`]: "S",
    },
    anfragen: [],
    nachrichten: [],
    aenderungen: [],
    protokoll: [],
    freigaben: {},
    einspruenge: [],
    kompetenzen: [],
    betriebsmittel: [],
    belegung: {},
    aufgaben: [],
    fahrzeiten: {},
    unterschreitungen: [],
    bestaetigungen: [],
    dienstbuch: [],
    erfassung: {},
    einstempeln: {},
    urlaubsrunde: null,
    uebergaben: [],
    zuschlaege: [
      { id: "z1", name: "Nachtarbeit", art: "nacht", prozent: 25, aktiv: true },
      { id: "z2", name: "Sonntagsarbeit", art: "sonntag", prozent: 50, aktiv: true },
      { id: "z3", name: "Feiertagsarbeit", art: "feiertag", prozent: 125, aktiv: true },
    ],
    pakete: [...DEMO_KLINIK_PAKETE],
    bereichsPlan: {
      [`pk-pf-01|${tag}`]: "b-a1",
      [`pk-pf-02|${tag}`]: "b-a2",
      [`pk-pf-03|${tag}`]: "b-b1",
      [`pk-pa-01|${tag}`]: "b-b1",
    },
    pflegeNiveaus: [
      {
        id: "pn-fk",
        name: "Pflege- & ärztliche Fachkraft",
        gruppe: "fachkraft",
        versorgung: "vollstationaer",
        qualifikationen: ["q1", "q2"],
      },
      {
        id: "pn-pa",
        name: "Pflegeassistenz",
        gruppe: "assistenz",
        versorgung: "vollstationaer",
        qualifikationen: ["q9"],
      },
      {
        id: "pn-bk",
        name: "Betreuungskraft § 43b SGB XI",
        gruppe: "betreuung",
        versorgung: "vollstationaer",
        qualifikationen: ["q10"],
      },
    ],
    bereitschaftStufen: [
      {
        id: "st-bd-1",
        name: "Bereitschaftsdienst Stufe I (Demo)",
        art: "bereitschaft",
        faktor: 0.75,
        quelle: "Demo-Beispiel (synthetisch, keine Tarifauskunft)",
      },
      {
        id: "st-rb-1",
        name: "Rufbereitschaft (Demo, Faktor offen)",
        art: "rufbereitschaft",
        faktor: null,
        quelle: "Demo-Beispiel (Faktor betrieblich zu pflegen)",
      },
    ],
    bereitschaft: {
      [`pk-ar-01|${tag}`]: {
        stufe: "st-bd-1",
        beginn: "18:00",
        ende: "06:00",
        inanspruchnahmen: [{ von: "21:00", bis: "22:30" }],
      },
      [`pk-pf-03|${folgetag}`]: {
        stufe: "st-rb-1",
        beginn: "22:00",
        ende: "06:00",
        inanspruchnahmen: [{ von: "23:00", bis: "00:30" }],
      },
    },
    funktionsbereiche: [
      { id: "fb-op1", name: "OP-Saal 1 (Demo)", soll: { F: 2, S: 1 }, qualifikationen: ["q4", "q5"] },
      { id: "fb-ana", name: "Anästhesie (Demo)", soll: { F: 1 }, qualifikationen: ["q2", "q4"] },
      { id: "fb-endo", name: "Endoskopie (Demo)", soll: { F: 1 }, qualifikationen: ["q1", "q6"] },
    ],
    funktionsPlan: {
      [`pk-pf-01|${tag}`]: "fb-op1",
      [`pk-ar-01|${tag}`]: "fb-ana",
      [`pk-pf-02|${tag}`]: "fb-endo",
    },
    rotationen: {
      [`rot-ein-01|${rotVon}`]: {
        id: "rot-ein-01",
        personId: "pk-sp-01",
        art: "einsatz",
        einheitId: "e-st-b",
        von: rotVon,
        bis: rotBis,
      },
      [`rot-zug-01|${zugVon}`]: {
        id: "rot-zug-01",
        personId: "pk-pf-02",
        art: "zugehoerigkeit",
        einheitId: "e-st-a",
        von: zugVon,
        bis: null,
        bestaetigt: zugBestaetigt,
        vermerk: "Demo-Bestaetigung (synthetisch)",
      },
      [`rot-ziel-01|${zielVon}`]: {
        id: "rot-ziel-01",
        personId: "pk-pf-03",
        art: "ziel",
        einheitId: "e-st-a",
        von: zielVon,
        pflicht: true,
      },
    },
    einstellungen: {
      geoPruefung: false,
      kontobeginn: tag,
      planFreigabePflicht: true,
      wochenstunden: 38.5,
      sollWochenstunden: 38.5,
      maxUrlaubJeEinheit: 2,
      ausgleichGrenze: 40,
      ausgleichFristMonate: 6,
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      urlaubsanspruch: 30,
      ausgleichWochen: 24,
      maxTagesstunden: 10,
      pausen: { ab6h: 30, ab9h: 45 },
      quote: quoteFuer("klinik"),
      branchenmodule: {
        bereichsplan: modulEintrag(),
        pflegequal: modulEintrag({
          parameter: { mindestFachkraefte: 1, mindestPflegekraefte: 2 },
        }),
        bereitschaftsdienst: modulEintrag({
          parameter: {
            hoechstArbeitszeitStunden: 48,
            optOutHoechstArbeitszeitStunden: 0,
            ausgleichsWochen: 1,
            ausgleichsKalendermonate: 0,
            kontoModus: "aus",
            ruhezeitNachEinsatzStunden: 11,
          },
          grundlagen: {
            hoechstArbeitszeitStunden: {
              art: "betriebsvereinbarung",
              bezeichnung: "Demo-BV Bereitschaft (synthetisch)",
              fundstelle: "Demo-Archiv Abschnitt 3.1",
              gueltigVon: jahrStart,
            },
          },
        }),
        geteilterdienst: modulEintrag({
          parameter: { hoechstSpanneStunden: 13 },
          grundlagen: {
            hoechstSpanneStunden: {
              art: "betriebsvereinbarung",
              bezeichnung: "Demo-BV Geteilte Dienste (synthetisch)",
              fundstelle: "Demo-Archiv Abschnitt 4.1",
              gueltigVon: jahrStart,
            },
          },
        }),
        funktionsdienst: modulEintrag(),
        rotation: modulEintrag(),
      },
      mitbestimmungsnachweis: demoKlinikMitbestimmungsnachweis(tag),
    },
    aufbewahrung: {
      plandatenMonate: 24,
      stammdatenMonate: 6,
      gruendeMonate: 3,
      zuletztGeraeumt: null,
    },
    selbstAngelegt: false,
    laeuftAb: null,
  };
}

/**
 * Erzeugt den vollständigen, isolierten Bestand für `demo-klinik`
 * (verändert den 3-Betrieb-Vertrag `DEMO_KENNUNGEN` nicht).
 *
 * @param {{ stichtag?: string }} [opt]
 */
export function demoKlinikBestand({ stichtag = DEMO_KLINIK_STICHTAG } = {}) {
  return {
    version: VERSION,
    stand: 0,
    tarife: [],
    rechnungen: [],
    protokoll: [],
    mandanten: [demoKlinikMandant({ stichtag })],
    session: null,
  };
}

/**
 * Kanonische Demo-Kontovorlagen für `demo-klinik`:
 * OL, Planer, SV, BR (explizit `einheit: "ALLE"`) und MA.
 */
export const DEMO_KLINIK_KONTEN_VORLAGEN = Object.freeze([
  Object.freeze({
    kuerzel: "OL",
    schluessel: "demo-klinik:leitung",
    id: "demo-klinik-ol",
    rolle: "leitung",
    person: "pk-lt-01",
    einheit: null,
    name: "Demo-Klinik Beispielstadt — Leitung",
    hinweis: "Klinikleitung (synthetisch): Funktionsdienste, Rotationen, Bereitschaft & offene Krankmeldung",
  }),
  Object.freeze({
    kuerzel: "Planer",
    schluessel: "demo-klinik:planer",
    id: "demo-klinik-planer",
    rolle: "planer",
    person: "pk-pl-01",
    einheit: null,
    name: "Demo-Klinik Beispielstadt — Planung",
    hinweis: "Dienstplanung (synthetisch): Bereichs-, Funktions- und Rotationsplanung über alle Stationen",
  }),
  Object.freeze({
    kuerzel: "SV",
    schluessel: "demo-klinik:subplaner",
    id: "demo-klinik-sv",
    rolle: "subplaner",
    person: "pk-pf-01",
    einheit: "e-st-a",
    name: "Demo-Klinik Beispielstadt — Schichtverantwortung",
    hinweis: "Schichtverantwortung Station A (synthetisch): Einheits-, Bereichs- und Funktionssicht",
  }),
  Object.freeze({
    kuerzel: "BR",
    schluessel: "demo-klinik:betriebsrat",
    id: "demo-klinik-br",
    rolle: "betriebsrat",
    person: "pk-br-01",
    einheit: "ALLE",
    name: "Demo-Klinik Beispielstadt — Betriebsrat",
    hinweis: "Betriebsrat betriebsweit (synthetisch): §-87-BetrVG-Nachweis & personenfreie Auswertung",
  }),
  Object.freeze({
    kuerzel: "MA",
    schluessel: "demo-klinik:mitarbeiter",
    id: "demo-klinik-ma",
    rolle: "mitarbeiter",
    person: "pk-pf-02",
    einheit: "e-st-a",
    name: "Demo-Klinik Beispielstadt — Mitarbeitende",
    hinweis: "Pflegefachkraft Station A (synthetisch): eigene Dienste, Funktionsdienst & bestätigte Rotation",
  }),
]);

const RAUM_PRAEFIXE = Object.freeze([
  `scherbe:${DEMO_KLINIK_RAUM}:`,
  `stand:${DEMO_KLINIK_RAUM}:`,
  `sicherung:${DEMO_KLINIK_RAUM}:`,
  `brist:${DEMO_KLINIK_RAUM}:`,
  `bragg:${DEMO_KLINIK_RAUM}:`,
  `veroeffentlicht:${DEMO_KLINIK_RAUM}:`,
  `teilanfrage:${DEMO_KLINIK_RAUM}:`,
  `mitbestimmung:${DEMO_KLINIK_RAUM}:`,
]);

function pruefeStore(store) {
  if (
    !store
    || typeof store !== "object"
    || typeof store.get !== "function"
    || typeof store.setJSON !== "function"
    || typeof store.delete !== "function"
    || typeof store.list !== "function"
  ) {
    throw new TypeError("demo-klinik: Gültiger Ablage-Store mit get/setJSON/delete/list erforderlich.");
  }
  return store;
}

function normalisiereBestandFuerVergleich(bestand) {
  if (!bestand || typeof bestand !== "object" || Array.isArray(bestand)) return null;
  const { stand: _stand, betriebsfolge: _folge, ...rest } = bestand;
  return { ...rest, session: null };
}

function pruefeKeineFremddaten(gelesen, alleKontenMap) {
  const mandanten = gelesen && gelesen.bestand && Array.isArray(gelesen.bestand.mandanten)
    ? gelesen.bestand.mandanten
    : [];
  const fremdMandant = mandanten.find((m) => !m || typeof m !== "object" || m.id !== DEMO_KLINIK_ID);
  if (fremdMandant) {
    throw new Error(
      `demo-klinik: Fremdmandant „${String((fremdMandant && fremdMandant.id) || "unbekannt")}“ im Raum ${DEMO_KLINIK_RAUM} gefunden (Abbruch fail-closed).`,
    );
  }
  for (const [schluessel, k] of Object.entries(alleKontenMap || {})) {
    if (!k || typeof k !== "object" || k.bestand !== DEMO_KLINIK_RAUM) continue;
    if (k.rolle === "betreiber") continue;
    if (k.demo !== true) {
      throw new Error(
        `demo-klinik: Nicht-Demo-Konto (${schluessel}) im Raum ${DEMO_KLINIK_RAUM} gefunden (Abbruch fail-closed).`,
      );
    }
    if (k.mandantId && k.mandantId !== DEMO_KLINIK_ID) {
      throw new Error(
        `demo-klinik: Fremd-Mandantenzuordnung „${String(k.mandantId)}“ am Konto (${schluessel}) gefunden (Abbruch fail-closed).`,
      );
    }
  }
}

async function sammleRaumSchluessel(store) {
  const gefunden = [];
  for (const praefix of RAUM_PRAEFIXE) {
    const { blobs } = await store.list({ prefix: praefix });
    for (const b of blobs || []) {
      if (b && typeof b.key === "string") gefunden.push(b.key);
    }
  }
  for (const einzel of [
    journalSchluessel(DEMO_KLINIK_RAUM),
    altBestandSchluessel(DEMO_KLINIK_RAUM),
    kernSchluessel(DEMO_KLINIK_RAUM),
  ]) {
    const vorhanden = await store.get(einzel, { type: "json" });
    if (vorhanden !== null && vorhanden !== undefined) gefunden.push(einzel);
  }
  return gefunden;
}

async function raumSchluesselLoeschen(store) {
  await unterRaumsperre(DEMO_KLINIK_RAUM, async () => {
    await store.delete(journalSchluessel(DEMO_KLINIK_RAUM));
    for (const praefix of RAUM_PRAEFIXE) {
      const { blobs } = await store.list({ prefix: praefix });
      for (const b of blobs || []) {
        if (b && typeof b.key === "string") await store.delete(b.key);
      }
    }
    await store.delete(altBestandSchluessel(DEMO_KLINIK_RAUM));
    await store.delete(kernSchluessel(DEMO_KLINIK_RAUM));
  });
  geteilterStandLeeren();
}

/**
 * Erzeugt deterministisch die fünf synthetischen öffentlichen Demo-Konten
 * für `demo-klinik` (OL, Planer, SV, BR mit `einheit: "ALLE"`, MA).
 *
 * @param {{ stichtag?: string }} [opt]
 */
export function demoKlinikKonten({ stichtag = DEMO_KLINIK_STICHTAG } = {}) {
  const tag = pruefeStichtag(stichtag);
  const angelegt = `${tag}T08:00:00.000Z`;
  return DEMO_KLINIK_KONTEN_VORLAGEN.map((vorlage) => ({
    kuerzel: vorlage.kuerzel,
    schluessel: vorlage.schluessel,
    konto: {
      id: vorlage.id,
      name: vorlage.name,
      bestand: DEMO_KLINIK_RAUM,
      rolle: vorlage.rolle,
      person: vorlage.person,
      betrieb: 0,
      mandantId: DEMO_KLINIK_ID,
      einheit: vorlage.einheit,
      gruppe: DEMO_KLINIK_GRUPPE,
      hinweis: vorlage.hinweis,
      demo: true,
      gesperrt: false,
      angelegt,
    },
  }));
}

/**
 * Prüft streng und rein lesend (0 Schreibzugriffe), ob Raum `demo-klinik`
 * und alle fünf Demo-Konten vollständig und stichtagsgenau vorliegen.
 *
 * @param {any} store
 * @param {{ stichtag?: string }} [opt]
 */
export async function demoKlinikPruefen(store, { stichtag = DEMO_KLINIK_STICHTAG } = {}) {
  const tag = pruefeStichtag(stichtag);
  pruefeStore(store);

  const sollBestand = demoKlinikBestand({ stichtag: tag });
  const sollKonten = demoKlinikKonten({ stichtag: tag });
  const gelesen = await bestandLesenStreng(store, DEMO_KLINIK_RAUM);
  const alleKontenMap = await alleKontenStreng(store);

  const bestandVorhanden = !!(gelesen && gelesen.bestand);
  const gestaltOk = bestandVorhanden ? pruefeGestalt(gelesen.bestand).ok === true : false;
  const bestandAktuell = bestandVorhanden
    && gestaltOk
    && isDeepStrictEqual(
      normalisiereBestandFuerVergleich(gelesen.bestand),
      normalisiereBestandFuerVergleich(sollBestand),
    );

  const fehlend = [];
  const abweichend = [];
  if (!bestandVorhanden) fehlend.push(`bestand:${DEMO_KLINIK_RAUM}`);
  else if (!bestandAktuell) abweichend.push(`bestand:${DEMO_KLINIK_RAUM}`);

  let kontenAktuell = 0;
  const sollSchluessel = new Set();
  for (const { schluessel, konto } of sollKonten) {
    sollSchluessel.add(schluessel);
    const istKonto = alleKontenMap[schluessel];
    if (!istKonto) {
      fehlend.push(`konto:${schluessel}`);
    } else if (!isDeepStrictEqual(istKonto, konto)) {
      abweichend.push(`konto:${schluessel}`);
    } else {
      kontenAktuell += 1;
    }
  }

  const fremde = Object.entries(alleKontenMap)
    .filter(([s, k]) => k && typeof k === "object" && k.bestand === DEMO_KLINIK_RAUM && k.rolle !== "betreiber" && !sollSchluessel.has(s))
    .map(([s]) => s);

  return {
    ok: bestandAktuell && kontenAktuell === sollKonten.length && fremde.length === 0,
    raum: DEMO_KLINIK_RAUM,
    mandantId: DEMO_KLINIK_ID,
    stichtag: tag,
    bestandVorhanden,
    bestandAktuell,
    kontenSoll: sollKonten.length,
    kontenAktuell,
    fehlend,
    abweichend,
    fremde,
  };
}

/**
 * Legt den isolierten Leseraum `demo-klinik` (`m-demo-klinik`) und die fünf
 * öffentlichen Demo-Konten idempotent, atomar und fail-closed an.
 * Bestehende Räume (`demo-schau`, Kundenräume) und `DEMO_KENNUNGEN` bleiben unberührt.
 *
 * @param {any} store
 * @param {{ stichtag?: string, dryRun?: boolean }} [opt]
 */
export async function demoKlinikSeed(store, { stichtag = DEMO_KLINIK_STICHTAG, dryRun = false } = {}) {
  const tag = pruefeStichtag(stichtag);
  pruefeStore(store);

  const sollBestand = demoKlinikBestand({ stichtag: tag });
  const gestalt = pruefeGestalt(sollBestand);
  if (!gestalt.ok) {
    throw new Error(`demo-klinik: Ungültige Soll-Gestalt (${String(gestalt.fehler || "unbekannt")}).`);
  }
  const sollKonten = demoKlinikKonten({ stichtag: tag });

  const gelesen = await bestandLesenStreng(store, DEMO_KLINIK_RAUM);
  const alleKontenMap = await alleKontenStreng(store);
  pruefeKeineFremddaten(gelesen, alleKontenMap);

  const bestandVorhanden = !!(gelesen && gelesen.bestand);
  const bestandGleich = bestandVorhanden
    && isDeepStrictEqual(
      normalisiereBestandFuerVergleich(gelesen.bestand),
      normalisiereBestandFuerVergleich(sollBestand),
    );
  const bestandAktion = !bestandVorhanden ? "anlegen" : bestandGleich ? "unveraendert" : "aktualisieren";

  const anzulegen = [];
  const zuAktualisieren = [];
  let kontenUnveraendert = 0;

  for (const eintrag of sollKonten) {
    const alt = alleKontenMap[eintrag.schluessel];
    if (!alt) anzulegen.push(eintrag);
    else if (!isDeepStrictEqual(alt, eintrag.konto)) zuAktualisieren.push({ ...eintrag, alt });
    else kontenUnveraendert += 1;
  }

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      raum: DEMO_KLINIK_RAUM,
      mandantId: DEMO_KLINIK_ID,
      stichtag: tag,
      bestandAktion,
      bestandGeschrieben: false,
      kontenAngelegt: anzulegen.length,
      kontenAktualisiert: zuAktualisieren.length,
      kontenUnveraendert,
      kontenIds: sollKonten.map((e) => e.konto.id),
    };
  }

  let bestandGeschrieben = false;
  const neuAngelegteKonten = [];
  const aktualisierteKonten = [];

  try {
    if (bestandAktion !== "unveraendert") {
      const schreibErg = await bestandSchreiben(store, DEMO_KLINIK_RAUM, sollBestand, {
        durch: "demo-klinik-seed",
        neueEpoche: true,
      });
      if (!schreibErg || schreibErg.ok !== true) {
        throw new Error(`demo-klinik: Bestandsschreiben abgewiesen (${String((schreibErg && schreibErg.grund) || "konflikt")}).`);
      }
      bestandGeschrieben = true;
    }

    for (const eintrag of anzulegen) {
      await kontoSchreiben(store, eintrag.schluessel, eintrag.konto);
      neuAngelegteKonten.push(eintrag.schluessel);
    }
    for (const eintrag of zuAktualisieren) {
      await kontoSchreiben(store, eintrag.schluessel, eintrag.konto);
      aktualisierteKonten.push(eintrag);
    }
  } catch (err) {
    for (const schluessel of neuAngelegteKonten) {
      await store.delete(`konto:${schluessel}`).catch(() => {});
    }
    for (const eintrag of aktualisierteKonten) {
      await kontoSchreiben(store, eintrag.schluessel, eintrag.alt).catch(() => {});
    }
    if (!bestandVorhanden && bestandGeschrieben) {
      await raumSchluesselLoeschen(store).catch(() => {});
    }
    throw err;
  }

  return {
    ok: true,
    dryRun: false,
    raum: DEMO_KLINIK_RAUM,
    mandantId: DEMO_KLINIK_ID,
    stichtag: tag,
    bestandAktion,
    bestandGeschrieben,
    kontenAngelegt: neuAngelegteKonten.length,
    kontenAktualisiert: aktualisierteKonten.length,
    kontenUnveraendert,
    kontenIds: sollKonten.map((e) => e.konto.id),
  };
}

/**
 * Entfernt ausschließlich den synthetischen Raum `demo-klinik` und seine
 * Demo-Konten idempotent und fail-closed (ohne Widerrufbuch-/Löschbuch-Sperre,
 * sodass ein späteres erneutes Seeden jederzeit möglich bleibt).
 *
 * @param {any} store
 * @param {{ dryRun?: boolean }} [opt]
 */
export async function demoKlinikEntfernen(store, { dryRun = false } = {}) {
  pruefeStore(store);

  const gelesen = await bestandLesenStreng(store, DEMO_KLINIK_RAUM);
  const alleKontenMap = await alleKontenStreng(store);
  pruefeKeineFremddaten(gelesen, alleKontenMap);

  const zielKonten = Object.entries(alleKontenMap)
    .filter(([, k]) => k && typeof k === "object" && k.bestand === DEMO_KLINIK_RAUM && k.demo === true)
    .map(([schluessel]) => schluessel);
  const zielRaumSchluessel = await sammleRaumSchluessel(store);
  const bestandVorhanden = !!(gelesen && gelesen.bestand) || zielRaumSchluessel.length > 0;

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      raum: DEMO_KLINIK_RAUM,
      entfernt: false,
      bestandVorhanden,
      kontenEntfernt: zielKonten.length,
      raumSchluesselEntfernt: zielRaumSchluessel.length,
    };
  }

  if (zielKonten.length > 0) {
    await unterRaumsperre(KONTEN_SPERRE, async () => {
      const sammel = await store.get("konten", { type: "json" });
      if (sammel && typeof sammel === "object" && !Array.isArray(sammel)) {
        let geaendert = false;
        const kopie = { ...sammel };
        for (const [schluessel, k] of Object.entries(kopie)) {
          if (k && typeof k === "object" && k.bestand === DEMO_KLINIK_RAUM && k.demo === true) {
            delete kopie[schluessel];
            geaendert = true;
          }
        }
        if (geaendert) await store.setJSON("konten", kopie);
      }
    });
    for (const schluessel of zielKonten) {
      await store.delete(`konto:${schluessel}`);
    }
  }

  if (zielRaumSchluessel.length > 0) {
    await raumSchluesselLoeschen(store);
  }

  return {
    ok: true,
    dryRun: false,
    raum: DEMO_KLINIK_RAUM,
    entfernt: zielKonten.length > 0 || zielRaumSchluessel.length > 0,
    bestandVorhanden,
    kontenEntfernt: zielKonten.length,
    raumSchluesselEntfernt: zielRaumSchluessel.length,
  };
}
