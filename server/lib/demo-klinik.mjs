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

export const DEMO_KLINIK_RAUM = "demo-klinik";
export const DEMO_KLINIK_ID = "m-demo-klinik";
export const DEMO_KLINIK_STICHTAG = "2026-12-25";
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
      [`pk-pf-03|${folgetag}`]: "N",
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
        beginn: "20:00",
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
