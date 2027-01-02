/* ==========================================================================
   PREISQUELLE — eine gemeinsame, versionierte Quelle (Betreiberentscheidung 03.12.2026, Teil A P-1 … P-7,
   docs/acc45/ENTSCHEIDUNG-PREISE-INTELLIGENCE-2026-12-03.md)

   Website, Rechner, Betreiberkonsole, Kundenverwaltung, Paketverwaltung, Rechnungsausgang und Doku lesen die Zahlen
   nur von hier. Eine Preisversion wird nie geändert, nur eine neue angehängt: Ein Vertrag behält die Version, unter der
   er geschlossen wurde (P-7, keine Rückwirkung). Ein Bestand ohne Versionsangabe stammt aus der Zeit vor dem 03.12.2026
   und rechnet mit der alten Fassung.

   Was hier NICHT entschieden wird: ob ein Paket buchbar ist (Zustand 5, nur Betreiberfreigabe im Code,
   server/lib/paketstand.mjs) und ob für ein Paket ein Abrechnungsgrund vorliegt (ausdrückliche Zustimmung, Vertrag).
   Beides reicht der Aufrufer als `berechenbar` herein; Test- und Pilotbetrieb lösen nie Kosten aus.
   ========================================================================== */

import { tarifLeistungen, leistungFuerWebsite } from "./leistungen.mjs";
import { kanonischesPaket, paketZustand, paketTag, paketGekuendigtZum } from "./paketstand-basis.mjs";
import { TESTTAGE, PILOT_FREITAGE, testphaseRegel, testphaseZustand } from "./testbetrieb.mjs";

export { PILOT_FREITAGE, testphaseRegel, testphaseZustand };

const tief = (o) => {
  if (o && typeof o === "object") { for (const v of Object.values(o)) tief(v); Object.freeze(o); }
  return o;
};

/** Standortstaffel (P-5): Zuschlag je zusätzlichem Standort nach seiner eigenen Größe. `bis: null` = ohne Obergrenze. */
const STAFFEL = [
  { bis: 14, zuschlag: 0, label: "bis 14 Personen" },
  { bis: 40, zuschlag: 29, label: "15 – 40 Personen" },
  { bis: 80, zuschlag: 49, label: "41 – 80 Personen" },
  { bis: 150, zuschlag: 79, label: "81 – 150 Personen" },
  { bis: null, zuschlag: 119, label: "über 150 Personen" },
];

export const ALTE_PREISVERSION = "2026-11-24";
/** Preisversion vom 03.12.2026: historisch, bleibt unverändert bestehen (Bestandsregel 04.12.2026, keine Rückwirkung). */
export const PREISVERSION_1203 = "2026-12-03";
/** Preisversion vom 11.12.2026: historisch, bleibt bytegenau unverändert bestehen (Bestandsregel, keine Rückwirkung). */
export const PREISVERSION_1211 = "2026-12-11";
/** Verbindliche Preisversion vom 19.12.2026 (V3 § 11): Basis 79 €/100 MA/2 Planer/1 Standort, Business 199 €/200 MA (bei 2 Standorten max. 100 MA je Standort)/3 Planer/2 Standorte, Enterprise 379 €/500 MA/6 Planer/4 Standorte/2 Inklusivpakete. */
export const PREISVERSION_1219 = "2026-12-19";
/** Neue Preisversion 2026-12-21 (PREISARCHITEKTUR 2027, P27-1/P27-3): historisch ab BE-02 (2026-12-24), bleibt 100 % unverändert. */
export const PREISVERSION_2027 = "2026-12-21";
/** Verbindliche Preisversion 2026-12-24 (Betreiberentscheidung BE-02 vom 25.12.2026 13:32 CET): ersetzt ausschließlich die Intelligence-Tarife und das Zusatzpaket aus PREISVERSION_2027. */
export const PREISVERSION_BE02 = "2026-12-24";
/** Standard-Vorwarnfrist in Tagen vor Ablauf befristeter Rabatte / Zusatzvergünstigungen (EX-01). */
export const RABATT_ABLAUF_HINWEIS_TAGE = 14;
/** Verbindliche Freimonat-Varianten gemäß EX-02 Option C (24.12.2026). */
export const FREIMONATE_VARIANTEN = Object.freeze(["preisreduzierung", "laufzeitverlaengerung"]);

/**
 * Wendet Prozentrabatte sequenziell-multiplikativ in Ganzzahl-Cent mit BigInt (half-up) an.
 * Keine Addition von Prozentpunkten: z. B. 10000 ct -> -20 % = 8000 ct -> -10 % = 7200 ct.
 * @param {number} basisCent
 * @param {number[]} prozente
 */
export function prozentKaskadeCent(basisCent, prozente) {
  const basisInt = Math.max(0, Math.round(Number(basisCent) || 0));
  const basisBig = BigInt(basisInt);
  let rest = basisBig;
  /** @type {Array<{ prozent: number, basisCent: number, abzugCent: number, restCent: number }>} */
  const schritte = [];
  for (const roh of Array.isArray(prozente) ? prozente : []) {
    const p = Number(roh);
    if (!Number.isFinite(p) || p <= 0) continue;
    const gekappt = Math.min(100, p);
    const faktor = BigInt(Math.round(Number(gekappt.toPrecision(15)) * 10_000));
    const abzug = (rest * faktor + 500_000n) / 1_000_000n;
    const effAbzug = abzug > rest ? rest : abzug;
    const neuRest = rest - effAbzug;
    schritte.push({
      prozent: gekappt,
      basisCent: Number(rest),
      abzugCent: Number(effAbzug),
      restCent: Number(neuRest),
    });
    rest = neuRest;
  }
  return {
    basisCent: basisInt,
    rabattCent: Number(basisBig - rest),
    restCent: Number(rest),
    schritte,
  };
}

/** Die aktuell gültige Preisversion für neue Verträge und neue Angebote (BE-02 auf Basis PREISARCHITEKTUR 2027). */
export const AKTUELLE_PREISVERSION = PREISVERSION_BE02;

const HISTORISCHE_PREISVERSIONEN = new Set([ALTE_PREISVERSION, PREISVERSION_1203, PREISVERSION_1211, PREISVERSION_1219]);
/** Prüft, ob eine Preisversion historisch/unveränderlich eingefroren ist (`2026-12-19` und älter). */
export const istHistorischePreisversion = (versionId) => HISTORISCHE_PREISVERSIONEN.has(versionId);

const normalizeSupportSchluessel = (id) => (typeof id === "string"
  ? id.toLowerCase().replace(/[\s\u200b-\u200d\ufeff:._-]+/g, "")
  : "");

const GESPERRTE_PRIORITY_NORMALISIERT = Object.freeze(new Set([
  "priority",
  "prioritysupport",
  "supportpriority",
]));

/** Normalisiert Schlüssel case-, whitespace- und trennerunabhängig (gemeinsam genutzt von preise.mjs & tarifzugriff.mjs). */
export const normalisiereTarifSchluessel = normalizeSupportSchluessel;

/** Erkennt Priority-Support-IDs und -Aliase case-, whitespace- und trennerunabhängig (fail-closed Gate gem. § 19 / D-10). */
export const istPrioritySupportId = (id) => GESPERRTE_PRIORITY_NORMALISIERT.has(normalizeSupportSchluessel(id));

/** Liefert den schreibgeschützten Priority-Support-Status einer Preisversion (immer `aktiv: false`, `buchung_aktiv: false`; null falls nicht definiert). */
export function prioritySupportStatus(versionId = AKTUELLE_PREISVERSION) {
  const v = preisversion(versionId);
  if (!Array.isArray(v.support)) return null;
  const eintrag = v.support.find((s) => s && istPrioritySupportId(s.id));
  if (!eintrag) return null;
  return Object.freeze({
    id: eintrag.id,
    name: eintrag.name,
    preis: eintrag.preis,
    reaktionsziel: eintrag.reaktionsziel,
    aktiv: false,
    buchung_aktiv: false,
    vorbehalt: eintrag.vorbehalt || "leistungsfaehigkeit_offen",
  });
}

const PILOT_TESTPHASE_FREI_ARTEN = new Set(["grund", "planer", "betriebsleiter", "standort", "paket", "intelligence"]);
const REGULAER_TESTPHASE_FREI_ARTEN = new Set(["grund"]);
const TESTPHASE_SEPARAT_ARTEN = new Set(["creditNachbuchung", "creditZusatzpaket", "einrichtung", "migration", "services", "sonderposition", "addon", "support"]);

/**
 * Kompatibilitätskonstante für die abgeschlossene Preisversion 2026-12-19 (V3 § 11 — alle Werte verbindlich festgelegt).
 */
export const TODO_BETREIBERAUFTRAG_2026_12_19 = tief({
  proNeupreisNetto: 199,
  proMaxMitarbeiter: 200,
  proMaxMitarbeiterProStandort: 100,
  proPlanerInklusive: 3,
  proStandorteInklusive: 2,
  zusatzPlanerNetto: 25,
  standortStaffel: [],
  jahresvorauszahlungProzent: 10,
});
/** Verbindlicher Business/Pro-Monatspreis netto aus Preisversion 2026-12-19. */
export const PRO_NEUPREIS_AUS_AUFTRAG = TODO_BETREIBERAUFTRAG_2026_12_19.proNeupreisNetto;

/** Reihenfolge der Grundtarife (aufsteigend, Altversionen <= 2026-12-19); `pro` ist Business. */
export const TARIF_RANG = Object.freeze(["basis", "pro", "enterprise"]);
/** Vollständige Tarifreihenfolge inkl. Corporate und Individual (ab 2026-12-21; stets gegen tarifVon(v, id) filtern). */
export const TARIF_RANG_VOLL = Object.freeze(["basis", "pro", "enterprise", "corporate", "individual"]);
/** Modulbezogene Pflichtfunktionen je Branchenpaket (§ 13): schalten NIE pauschal Business/Pro frei. */
export const PAKET_BENOETIGTE_FUNKTIONEN = tief({
  pflege: ["qualifikationsmanagement", "qualifikation_ablauf", "fachkraftquote"],
  pflegeeinrichtungen: ["qualifikationsmanagement", "qualifikation_ablauf", "fachkraftquote"],
  ambulante_pflege: ["qualifikationsmanagement", "qualifikation_ablauf", "fachkraftquote"],
  klinik: ["qualifikationsmanagement", "qualifikation_ablauf", "fachkraftquote"],
  krankenhaus: ["qualifikationsmanagement", "qualifikation_ablauf", "fachkraftquote"],
});
/** Tarifunabhängige gesetzliche Sicherheits- und Besetzungsprüfungen (§ 13). */
export const GESETZLICHE_PFLICHTFUNKTIONEN = Object.freeze(new Set([
  "sperreGesetz", "arbzg", "ruhezeit", "pause", "besetzungspruefung",
]));
/** Zusätzliche 2027-Funktionszuordnung (Basis/Business-Trennung gem. § 5–§ 8, ohne bestehende funktionenDerVersion-Ausgaben zu ändern). */
export const FUNKTIONEN_2027_MINDESTTARIF = tief({
  qualifikationsmanagement: "pro",
  qualifikation_ablauf: "pro",
  fachkraftquote: "pro",
  betriebsmittel: "pro",
  belastungsanalyse: "pro",
  lohnvorbereitung: "pro",
  monatsabschluss_erweitert: "pro",
  T6: "pro",
  R7: "basis",
  R8: "basis",
  P6: "pro",
  P9: "pro",
  P10: "pro",
  P21: "pro",
  T3: "pro",
  T4: "pro",
  T5: "pro",
  T7: "pro",
  R4: "pro",
  R6: "pro",
  R12: "pro",
  R13: "pro",
  S4: "pro",
  S5: "pro",
  S6: "pro",
  S7: "pro",
  S8: "pro",
  R14: "enterprise",
  S11: "enterprise",
  F8: "enterprise",
});
/** Kanonische Funktionsnummern für semantische Schlüssel (damit explizite v.funktionen-Einträge nie über Aliase ausgehebelt werden). */
const FUNKTIONS_NR_ALIAS = Object.freeze({
  betriebsmittel: "T6",
  belastungsanalyse: "R4",
  lohnvorbereitung: "S6",
  lohnexport: "S6",
  monatsabschluss_erweitert: "S5",
});
/** Paketmodul-Funktionsnummern je kanonischem Branchenpaket für die 2026-12-21-Parität von funktionErlaubtFuerBetrieb. */
const PAKET_MODUL_FUNKTIONEN = tief({
  sicherheit: ["M1", "M2", "M3", "K1"],
  pflege: ["M4", "M5", "K2"],
  pflegeeinrichtungen: ["M4", "M5", "K2"],
  klinik: ["M4", "M5", "M6", "M7", "M8", "M9", "K2", "K3"],
  krankenhaus: ["M4", "M5", "M6", "M7", "M8", "M9", "K2", "K3"],
  industrie: ["M10", "M11", "M12", "K4"],
  ambulante_pflege: ["tourenplan", "M5", "M7"],
  logistik: ["lagerwellen", "M10", "M11", "M12"],
  werk_objektschutz: ["revierkontrolle", "M1", "M2", "M3"],
  komplexe_wechselschicht: ["wechselschicht", "M6", "M9", "M12"],
});
export function istVersionAb2027(versionId, vObj) {
  if (vObj && typeof vObj.gueltigAb === "string" && TAG.test(vObj.gueltigAb)) return vObj.gueltigAb >= PREISVERSION_2027;
  return typeof versionId === "string" && TAG.test(versionId) && versionId >= PREISVERSION_2027;
}
/** Zuordnung der Funktionen T6, R7, R8 (Nummern aus docs/kennzahlen/funktionen.json) in Versionen ohne eigenes Feld
 *  `funktionen`: die Koordinatorauslegung vom 03.12.2026 (Mindesttarif Business). */
const FUNKTIONEN_BIS_1203 = Object.freeze({ T6: "pro", R7: "pro", R8: "pro" });

const PREISVERSIONEN_ROH = {
  /* Vorläufiges Preismodell (P2-39, 24.11.2026): Grundlage aller Bestände ohne Versionsangabe. Unverändert übernommen. */
  [ALTE_PREISVERSION]: {
    id: ALTE_PREISVERSION, gueltigAb: "2026-11-24", quelle: "Betreiberentscheidung P2-39 (vorläufig)",
    tarife: [
      { id: "basis", name: "Basis", grund: 89, planerInklusive: 1, standorteInklusive: 1, paketeInklusive: 0 },
      { id: "pro", name: "Business", grund: 159, planerInklusive: 3, standorteInklusive: 2, paketeInklusive: 0 },
      { id: "enterprise", name: "Enterprise", grund: 279, planerInklusive: 8, standorteInklusive: 4, paketeInklusive: 2 },
    ],
    pakete: { sicherheit: 79, pflege: 89, klinik: 129, industrie: 59 },
    paketEnthaelt: {},
    zusatzPlaner: 25,
    standortStaffel: STAFFEL,
    individuellAb: { planer: 17, zuschlagspflichtigeStandorte: 10 },
    intelligence: [],
    creditZusatzpaket: null,
    rabatte: { jahresvorauszahlungProzent: 0, pilot: null, kumulierbar: false },
    einrichtung: null,
    testbetrieb: { tage: 30, zahlungsdaten: false, automatischeVerlaengerung: false, kosten: 0 },
  },
  /* Betreiberentscheidung 03.12.2026, Teil A. HISTORISCH und unverändert: Verträge, die unter dieser Version
     geschlossen wurden, behalten sie (keine Rückwirkung). Die Rabatte und die Tarifzuordnung vom 11.12.2026 stehen
     in der Version 2026-12-11. */
  [PREISVERSION_1203]: {
    id: PREISVERSION_1203, gueltigAb: "2026-12-03", quelle: "Betreiberentscheidung 03.12.2026, Teil A P-1 … P-7",
    tarife: [
      { id: "basis", name: "Basis", grund: 69, planerInklusive: 1, standorteInklusive: 1, paketeInklusive: 0 },
      { id: "pro", name: "Business", grund: 159, planerInklusive: 3, standorteInklusive: 2, paketeInklusive: 0 },
      { id: "enterprise", name: "Enterprise", grund: 299, planerInklusive: 8, standorteInklusive: 4, paketeInklusive: 1 },
    ],
    pakete: { sicherheit: 79, pflege: 39, klinik: 129, industrie: 59 },
    /* Klinik enthält Pflege ohne Doppelberechnung (P-4). */
    paketEnthaelt: { klinik: ["pflege"] },
    zusatzPlaner: 25,
    standortStaffel: STAFFEL,
    individuellAb: { planer: 16, zuschlagspflichtigeStandorte: 9 },
    intelligence: [
      { id: "intelligence", name: "Intelligence", preis: 19, credits: 1000, apiBudget: 8 },
      { id: "plus", name: "Intelligence Plus", preis: 39, credits: 2500, apiBudget: 20 },
      { id: "max", name: "Intelligence Max", preis: 89, credits: 5000, apiBudget: 35 },
    ],
    /* I-3: Zusatzpaket Credits (Stufe „geplant"; Credits baut W6b). */
    creditZusatzpaket: { credits: 500, preis: 15 },
    /* Rabatte (P-6). Koordinatorauslegung 03.12.2026, Bestätigung durch den Betreiber offen: nicht kumulierbar heißt, es
       gilt der höhere; Rabatte wirken auf Grundtarif, Planer, Standorte und Branchenpakete — nicht auf Intelligence-Tarife
       und Credit-Zusatzpakete (hartes API-Budget), nicht auf einmalige Leistungen. */
    rabatte: { jahresvorauszahlungProzent: 10, pilot: { prozent: 20, monate: 12, hoechstKunden: 10 }, kumulierbar: false,
      gilt: ["grund", "planer", "standort", "paket"] },
    einrichtung: { selbst: 0, persoenlichAb: 199, migration: "nach Angebot" },
    testbetrieb: { tage: TESTTAGE, zahlungsdaten: false, automatischeVerlaengerung: false, kosten: 0 },
  },
  /* Betreiberbeschluss 11.12.2026, Teil L Nr. 51–60 und Teil N Nr. 62/65/66. Gleich bleiben Grundpreise, Planer, Standorte,
     Zusatzstandortstaffel, Branchenpakete, Intelligence-Preise und Einrichtungspreise. Neu: Jahresrabatt 15 % (statt 10 %),
     Pilotrabatt 20 % für die ersten zwölf Vertragsmonate der ersten zehn Pilotunternehmen (nach 60 kostenlosen Pilottagen;
     der zwischenzeitlich diskutierte 10-%-Pilotrabatt gilt nicht), keine Kombination (der höhere gilt), Rabattumfang
     (Grundtarif, Planer, Standorte, Branchenpakete; nicht Intelligence, Zusatzcredits, Einrichtung, Migration), Zusatzpaket
     mit 4 € API-Budget (bestätigt) und die Tarifzuordnung T6 (ab Business) sowie R7/R8 (in allen Tarifen). */
  [PREISVERSION_1211]: {
    id: PREISVERSION_1211, gueltigAb: "2026-12-11", quelle: "Betreiberbeschluss 11.12.2026, Teil L Nr. 51–60",
    tarife: [
      { id: "basis", name: "Basis", grund: 69, planerInklusive: 1, standorteInklusive: 1, paketeInklusive: 0 },
      { id: "pro", name: "Business", grund: 159, planerInklusive: 3, standorteInklusive: 2, paketeInklusive: 0 },
      { id: "enterprise", name: "Enterprise", grund: 299, planerInklusive: 8, standorteInklusive: 4, paketeInklusive: 1 },
    ],
    pakete: { sicherheit: 79, pflege: 39, klinik: 129, industrie: 59 },
    paketEnthaelt: { klinik: ["pflege"] },
    zusatzPlaner: 25,
    standortStaffel: STAFFEL,
    individuellAb: { planer: 16, zuschlagspflichtigeStandorte: 9 },
    intelligence: [
      { id: "intelligence", name: "Intelligence", preis: 19, credits: 1000, apiBudget: 8 },
      { id: "plus", name: "Intelligence Plus", preis: 39, credits: 2500, apiBudget: 20 },
      { id: "max", name: "Intelligence Max", preis: 89, credits: 5000, apiBudget: 35 },
    ],
    /* Credits gelten je Betrieb; das Zusatzpaket erweitert Credits und internes API-Budget für den Monat der Buchung
       (kein Übertrag, keine automatische kostenpflichtige Nachbuchung). 4 € Budgeterhöhung: vom Betreiber bestätigt. */
    creditZusatzpaket: { credits: 500, preis: 15, apiBudgetErhoehung: 4 },
    rabatte: {
      jahresvorauszahlungProzent: 15, jahresMonate: 12,
      pilot: { prozent: 20, monate: 12, hoechstKunden: 10, kostenloseTage: 60, monatsgenau: true },
      kumulierbar: false,
      gilt: ["grund", "planer", "standort", "paket"],
      nichtRabattfaehig: ["intelligence", "creditZusatzpaket", "einrichtung", "migration"],
    },
    einrichtung: { selbst: 0, persoenlichAb: 199, migration: "nach Angebot" },
    testbetrieb: { tage: TESTTAGE, zahlungsdaten: false, automatischeVerlaengerung: false, kosten: 0 },
    /* Tarifentscheidung (keine Aktivierung noch ungeprüfter Funktionen): Mindesttarif je Funktion. */
    funktionen: { T6: "pro", R7: "basis", R8: "basis" },
  },
  /* Verbindliche Preisversion 2026-12-19 (V3 § 11): historische Versionen 2026-11-24, 2026-12-03 und 2026-12-11
     bleiben bytegenau unverändert (keine Rückwirkung auf bestehende Verträge und Rechnungen).
     Innerhalb der Standardtarife gibt es keine zusätzlichen Standortpauschalen; individuelles Angebot ab
     501 aktiven Beschäftigten, 5 Standorten oder 16 gezählten Planern (erster Betriebsleiter zusätzlich inklusive). */
  [PREISVERSION_1219]: {
    id: PREISVERSION_1219,
    gueltigAb: "2026-12-19",
    quelle: "Betreiberauftrag 2026-12-19 (V3 § 11 — verbindliches Tarifmodell)",
    tarife: [
      {
        id: "basis", name: "Basis", grund: 79,
        planerInklusive: 2, standorteInklusive: 1, paketeInklusive: 0,
        maxMitarbeiter: 100, kostenloseBetriebsleiter: 1,
      },
      {
        id: "pro", name: "Business", grund: 199,
        planerInklusive: 3, standorteInklusive: 2, paketeInklusive: 0,
        maxMitarbeiter: 200, maxMitarbeiterProStandort: 100, kostenloseBetriebsleiter: 1,
      },
      {
        id: "enterprise", name: "Enterprise", grund: 379,
        planerInklusive: 6, standorteInklusive: 4, paketeInklusive: 2,
        maxMitarbeiter: 500, kostenloseBetriebsleiter: 1,
      },
    ],
    pakete: { sicherheit: 79, pflege: 39, klinik: 129, industrie: 59 },
    paketEnthaelt: { klinik: ["pflege"] },
    zusatzPlaner: 25,
    standortStaffel: [],
    individuellAb: { planer: 16, standorte: 5, aktiveMitarbeiter: 501 },
    intelligence: [
      { id: "intelligence", name: "Intelligence", preis: 19, credits: 1000, apiBudget: 8 },
      { id: "plus", name: "Intelligence Plus", preis: 39, credits: 2500, apiBudget: 20 },
      { id: "max", name: "Intelligence Max", preis: 89, credits: 5000, apiBudget: 35 },
    ],
    creditZusatzpaket: { credits: 500, preis: 15, apiBudgetErhoehung: 4 },
    rabatte: {
      jahresvorauszahlungProzent: 10,
      jahresMonate: 12,
      pilot: { prozent: 20, monate: 12, hoechstKunden: 10, kostenloseTage: 60, monatsgenau: true },
      kumulierbar: false,
      gilt: ["grund", "planer", "standort", "paket"],
      nichtRabattfaehig: ["intelligence", "creditZusatzpaket", "einrichtung", "migration"],
    },
    einrichtung: { selbst: 0, persoenlichAb: 199, migration: "nach Angebot" },
    testbetrieb: { tage: TESTTAGE, zahlungsdaten: false, automatischeVerlaengerung: false, kosten: 0 },
    funktionen: { T6: "pro", R7: "basis", R8: "basis" },
  },
  /* PREISARCHITEKTUR 2027 (Verbindlicher Betreiberauftrag 2026-12-21): Basis 89/50, Business 249/150,
     Enterprise 599/300 (2 Inklusivpakete), Corporate 999/500 (3 Inklusivpakete), Individual ab 1.299 (auf Anfrage,
     OHNE interne Staffeln — diese werden strikt zur Laufzeit über server/lib/individual-staffeln.mjs geladen). */
  [PREISVERSION_2027]: {
    id: PREISVERSION_2027,
    gueltigAb: "2026-12-21",
    quelle: "Verbindlicher Betreiberauftrag 2026-12-21 (PREISARCHITEKTUR 2027)",
    waehrung: "EUR",
    netto: true,
    tarife: [
      {
        id: "basis", name: "Basis", grund: 89, grundCent: 8900,
        maxMitarbeiter: 50, wachstumsschutzToleranzProzent: 10, wachstumsschutzMaxMitarbeiter: 55,
        planerInklusive: 2, standorteInklusive: 1, kostenloseBetriebsleiter: 1,
        paketeInklusive: 0, standortuebergreifend: true,
        testTage: 30, wachstumsschutzTage: 69, selbsteinrichtungKostenlos: true,
        oeffentlich: true, buchbarInStandard: true,
      },
      {
        id: "pro", name: "Business", grund: 249, grundCent: 24900,
        maxMitarbeiter: 150, wachstumsschutzToleranzProzent: 10, wachstumsschutzMaxMitarbeiter: 165,
        planerInklusive: 3, standorteInklusive: 2, kostenloseBetriebsleiter: 1,
        paketeInklusive: 0, standortuebergreifend: true,
        testTage: 30, wachstumsschutzTage: 69, selbsteinrichtungKostenlos: true,
        oeffentlich: true, buchbarInStandard: true,
      },
      {
        id: "enterprise", name: "Enterprise", grund: 599, grundCent: 59900,
        maxMitarbeiter: 300, wachstumsschutzToleranzProzent: 10, wachstumsschutzMaxMitarbeiter: 330,
        planerInklusive: 6, standorteInklusive: 4, kostenloseBetriebsleiter: 1,
        paketeInklusive: 2, standortuebergreifend: true,
        testTage: 30, wachstumsschutzTage: 69, selbsteinrichtungKostenlos: true,
        oeffentlich: true, buchbarInStandard: true,
      },
      {
        id: "corporate", name: "Corporate", grund: 999, grundCent: 99900,
        maxMitarbeiter: 500, wachstumsschutzToleranzProzent: 10, wachstumsschutzMaxMitarbeiter: 550,
        planerInklusive: 10, standorteInklusive: 6, kostenloseBetriebsleiter: 1,
        paketeInklusive: 3, standortuebergreifend: true,
        testTage: 30, wachstumsschutzTage: 69, selbsteinrichtungKostenlos: true,
        oeffentlich: true, buchbarInStandard: true,
      },
      {
        id: "individual", name: "Individual", grund: 1299, grundCent: 129900, abPreis: true,
        maxMitarbeiter: null, wachstumsschutzToleranzProzent: null, wachstumsschutzMaxMitarbeiter: null,
        planerInklusive: null, standorteInklusive: null, kostenloseBetriebsleiter: 1,
        paketeInklusive: null, standortuebergreifend: true,
        testTage: 30, wachstumsschutzTage: 69, selbsteinrichtungKostenlos: true,
        oeffentlich: true, buchbarInStandard: false, aufAnfrage: true,
      },
    ],
    pakete: {
      gastronomie: 49, hotellerie: 49, einzelhandel: 49, reinigung: 49,
      veranstaltung: 49, freizeit_sport: 49, pflegeeinrichtungen: 49, ambulante_pflege: 49,
      pflege: 49,
      sicherheit: 99, industrie: 99, logistik: 99, transport_verkehr: 99,
      werk_objektschutz: 99, komplexe_wechselschicht: 99,
      krankenhaus: 149, klinik: 149, feuerwehr: 149, krankentransport: 149,
      leitstellen: 199, rettungsdienst: 199,
      luftrettung: 249, komplexe_bos: 249,
    },
    paketKategorien: {
      standard: {
        preis: 49,
        ids: ["gastronomie", "hotellerie", "einzelhandel", "reinigung", "veranstaltung", "freizeit_sport", "pflegeeinrichtungen", "ambulante_pflege"],
      },
      professional: {
        preis: 99,
        ids: ["sicherheit", "industrie", "logistik", "transport_verkehr", "werk_objektschutz", "komplexe_wechselschicht"],
      },
      specialized: {
        anrechnung: 99,
        preise: {
          krankenhaus: 149, feuerwehr: 149, krankentransport: 149,
          leitstellen: 199, rettungsdienst: 199,
          luftrettung: 249, komplexe_bos: 249,
        },
      },
    },
    paketAliase: { pflege: "pflegeeinrichtungen", klinik: "krankenhaus" },
    paketEnthaelt: {
      krankenhaus: ["pflegeeinrichtungen", "pflege"],
      klinik: ["pflegeeinrichtungen", "pflege"],
    },
    inklusivAnrechnung: 99,
    zusatzPlaner: 29,
    zusatzStandort: 49,
    zusatzBetriebsleiter: 39,
    standortStaffel: [],
    addons: {
      branding: { id: "branding", name: "Individuelles Unternehmensbranding", preis: 49, intervall: "monatlich" },
      spezialberichte: { id: "spezialberichte", name: "Zusätzliche Spezialberichte", preis: 49, intervall: "monatlich" },
      sso: { id: "sso", name: "Single Sign-On (SSO)", preis: 99, abPreis: true, intervall: "monatlich" },
      dediziert: { id: "dediziert", name: "Dedizierte Serverumgebung", preis: null, nachAngebot: true, intervall: "monatlich" },
    },
    individuellAb: {
      aktiveMitarbeiter: 501,
      planer: 16,
      standorte: null,
      zuschlagspflichtigeStandorte: null,
    },
    wachstumsschutz: {
      tage: 69,
      toleranzProzent: 10,
      rollierendeMonate: 12,
      jeTarif: true,
      hinweisTage: [1, 30, 55, 62, 68, 69, 70],
    },
    intelligence: [
      { id: "assist", name: "Intelligence Assist", kurz: "Verstehen", preis: 19, einheiten: 500, credits: 500, apiBudget: null },
      { id: "smart", name: "Intelligence Smart", kurz: "Analysieren", preis: 49, einheiten: 2000, credits: 2000, apiBudget: null },
      { id: "intel_pro", name: "Intelligence Pro", kurz: "Optimieren", preis: 99, einheiten: 5000, credits: 5000, apiBudget: null },
      { id: "advanced", name: "Intelligence Advanced", kurz: "Prognostizieren", preis: 199, einheiten: 12000, credits: 12000, apiBudget: null },
      { id: "intel_enterprise", name: "Intelligence Enterprise", kurz: "Individuell", preis: 399, abPreis: true, einheiten: null, credits: null, apiBudget: null, aufAnfrage: true },
    ],
    creditZusatzpaket: { einheiten: 500, credits: 500, preis: 15, apiBudgetErhoehung: null },
    creditNachbuchungen: [
      { id: "nach_500", einheiten: 500, credits: 500, preis: 15 },
      { id: "nach_1000", einheiten: 1000, credits: 1000, preis: 25 },
      { id: "nach_2500", einheiten: 2500, credits: 2500, preis: 49 },
      { id: "nach_5000", einheiten: 5000, credits: 5000, preis: 89 },
      { id: "nach_10000", einheiten: 10000, credits: 10000, preis: 159 },
    ],
    intelligenceWarnstufen: [75, 90, 100],
    intelligenceVerbrauchKalkulation: {
      regelbasierte_berechnung: 0,
      einfache_frage: 1,
      fehlermeldung_erklaeren: 1,
      nachricht_formulieren: 2,
      diensttausch_analysieren: 3,
      ersatzvorschlag_erlaeutern: 5,
      monatsplan_analysieren: 15,
      dienstplan_optimieren: 25,
      ki_dienstplanentwurf: { min: 50, max: 150 },
      unternehmensweite_simulation: { min: 100 },
    },
    support: [
      { id: "standard", name: "Standard", preis: 0, reaktionsziel: "2 Werktage", aktiv: true },
      { id: "premium", name: "Premium", preis: 149, reaktionsziel: "1 Werktag", aktiv: true },
      { id: "priority", name: "Priority", preis: 349, reaktionsziel: "4 Geschäftsstunden", aktiv: false, vorbehalt: "leistungsfaehigkeit_offen" },
    ],
    einrichtung: {
      selbst: 0,
      basis: 199,
      business: 499,
      enterpriseAb: 1499,
      corporateAb: 2499,
      individualAb: 3999,
      konzern: "nach Angebot",
      persoenlichAb: 199,
      migration: "nach Angebot",
    },
    services: [
      { id: "csv_selbstimport", name: "CSV-Selbstimport", preis: 0, abPreis: false, einheit: "pauschal" },
      { id: "begleiteter_import", name: "Begleiteter Datenimport", preis: 299, abPreis: true, einheit: "pauschal" },
      { id: "fremdsystem_migration", name: "Datenmigration aus Fremdsystem", preis: 799, abPreis: true, einheit: "pauschal" },
      { id: "historische_plaene", name: "Migration historischer Dienstpläne", preis: 999, abPreis: true, einheit: "pauschal" },
      { id: "komplexe_migration", name: "Komplexe Datenmigration", preis: 1999, abPreis: true, einheit: "pauschal" },
      { id: "anpassung_stunde", name: "Individuelle Softwareanpassungen", preis: 149, abPreis: false, einheit: "Stunde" },
      { id: "beratung_stunde", name: "Beratung und Konfiguration", preis: 119, abPreis: false, einheit: "Stunde" },
      { id: "schulung_2h", name: "Online-Schulung bis 2 Stunden", preis: 249, abPreis: false, einheit: "Termin" },
      { id: "schulung_halbtag", name: "Halbtagsschulung", preis: 599, abPreis: false, einheit: "Termin" },
      { id: "schulung_ganztag", name: "Ganztagsschulung", preis: 1099, abPreis: false, einheit: "Termin" },
      { id: "schulung_vorort", name: "Vor-Ort-Schulung", preis: null, zusatz: "zzgl. Reisekosten", nachAngebot: true },
    ],
    rabatte: {
      jahresvorauszahlungProzent: 10,
      jahresMonate: 12,
      pilot: { prozent: 20, monate: 12, hoechstKunden: 10, kostenloseTage: PILOT_FREITAGE, monatsgenau: true },
      kumulierbar: false,
      gilt: ["grund", "planer", "betriebsleiter", "standort", "paket", "addon", "support"],
      nichtRabattfaehig: ["intelligence", "creditZusatzpaket", "creditNachbuchung", "einrichtung", "migration", "services"],
    },
    entfernteOeffentlicheAngebote: [
      "erweiterter_api_zugang",
      "individuelle_schnittstellenentwicklung",
      "individuelle_schnittstellenbetreuung",
      "kostenpflichtige_mitarbeiterpakete",
      "kostenpflichtige_ki_nutzer",
    ],
    testbetrieb: { tage: 30, zahlungsdaten: false, automatischeVerlaengerung: false, kosten: 0 },
    funktionen: { T6: "pro", R7: "basis", R8: "basis" },
  },
};

/* Verbindliche Betreiberentscheidung BE-02 (25.12.2026 13:32 CET): Ableitung von PREISVERSION_2027 (2026-12-21 bleibt
   100 % unverändert). Ersetzt ausschließlich id, gueltigAb, quelle, intelligence, creditZusatzpaket und creditNachbuchungen. */
PREISVERSIONEN_ROH[PREISVERSION_BE02] = {
  ...PREISVERSIONEN_ROH[PREISVERSION_2027],
  id: PREISVERSION_BE02,
  // BE27 betrifft die operative Neuanlage, keine Preis- oder Altvertragsänderung.
  tarife: PREISVERSIONEN_ROH[PREISVERSION_2027].tarife.map(t => ({ ...t, wachstumsschutzTage: 14 })),
  wachstumsschutz: { ...PREISVERSIONEN_ROH[PREISVERSION_2027].wachstumsschutz,
    tage: 14, hinweisTage: [1, 14, 15] },
  gueltigAb: "2026-12-24",
  quelle: "Verbindliche Betreiberentscheidung BE-02 (25.12.2026 13:32 CET) — Intelligence-Tarife auf Basis PREISARCHITEKTUR 2027",
  intelligence: [
    { id: "intelligence", name: "Intelligence", preis: 19, einheiten: 1000, credits: 1000, apiBudget: 8 },
    { id: "plus", name: "Intelligence Plus", preis: 39, einheiten: 2500, credits: 2500, apiBudget: 20 },
    { id: "max", name: "Intelligence Max", preis: 89, einheiten: 5000, credits: 5000, apiBudget: 35 },
  ],
  creditZusatzpaket: { id: "zusatz_500", einheiten: 500, credits: 500, preis: 15, apiBudgetErhoehung: 4 },
  creditNachbuchungen: [
    { id: "zusatz_500", einheiten: 500, credits: 500, preis: 15, apiBudget: 4 },
    { id: "nach_1000", einheiten: 1000, credits: 1000, preis: 25, apiBudget: 8 },
    { id: "nach_2500", einheiten: 2500, credits: 2500, preis: 49, apiBudget: 20 },
    { id: "nach_5000", einheiten: 5000, credits: 5000, preis: 89, apiBudget: 35 },
    { id: "nach_10000", einheiten: 10000, credits: 10000, preis: 159, apiBudget: 70 },
  ],
};

export const PREISVERSIONEN = tief(PREISVERSIONEN_ROH);

/* --------------------------------------------------------------------------
   DYNAMISCHER IN-MEMORY-PREISCACHE (P27-5 / L-P1-03)

   Browser-sicher (keine node:*-Imports): hält validierte, bereits aktive oder
   abgelöste Store-Preisversionen aus `preisverwaltung:versionen` /
   `preisverwaltung:aktiv`. Hardcodierte historische Code-Versionen in
   `PREISVERSIONEN` sind unveränderlich und werden NIEMALS überschrieben.
   Ohne aktive Store-Version bleibt der Rückfall byte-identisch bei
   `AKTUELLE_PREISVERSION` ("2026-12-24").
   -------------------------------------------------------------------------- */
const DYNAMISCHE_PREISVERSIONEN = new Map();
let DYNAMISCHE_AKTIVE_VERSION = null;
let DYNAMISCHER_CACHE_STAND = { aktualisiertAm: null, quelle: "code", anzahl: 0 };

const CACHE_PROTOTYP_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
function objektHatPrototypSchluessel(wert) {
  if (!wert || typeof wert !== "object") return false;
  const stapel = [wert];
  while (stapel.length) {
    const x = stapel.pop();
    if (Array.isArray(x)) {
      for (const el of x) if (el && typeof el === "object") stapel.push(el);
    } else {
      for (const k of Object.keys(x)) {
        if (CACHE_PROTOTYP_SCHLUESSEL.has(k)) return true;
        const v = x[k];
        if (v && typeof v === "object") stapel.push(v);
      }
    }
  }
  return false;
}

function dynamischeVersionValidieren(versionId, daten, gueltigAb = null) {
  if (typeof versionId !== "string" || !versionId.trim() || versionId.length > 64) return null;
  if (CACHE_PROTOTYP_SCHLUESSEL.has(versionId) || Object.hasOwn(PREISVERSIONEN, versionId)) return null;
  if (!daten || typeof daten !== "object" || Array.isArray(daten) || objektHatPrototypSchluessel(daten)) return null;
  if (!Array.isArray(daten.tarife) || daten.tarife.length === 0) return null;
  for (const t of daten.tarife) {
    if (!t || typeof t !== "object" || typeof t.id !== "string" || !t.id.trim() || typeof t.name !== "string" || !t.name.trim()) return null;
    if (typeof t.grund !== "number" || !Number.isFinite(t.grund) || t.grund <= 0) return null;
  }
  if (!daten.pakete || typeof daten.pakete !== "object" || Array.isArray(daten.pakete)) return null;
  for (const [pid, preis] of Object.entries(daten.pakete)) {
    if (CACHE_PROTOTYP_SCHLUESSEL.has(pid) || typeof preis !== "number" || !Number.isFinite(preis) || preis < 0) return null;
  }
  for (const fk of ["zusatzPlaner", "zusatzStandort", "zusatzBetriebsleiter"]) {
    if (daten[fk] !== undefined && (typeof daten[fk] !== "number" || !Number.isFinite(daten[fk]) || daten[fk] < 0)) {
      return null;
    }
  }
  if (daten.paketKategorien !== undefined) {
    const pk = daten.paketKategorien;
    if (!pk || typeof pk !== "object" || Array.isArray(pk)) return null;
    if (pk.standard !== undefined && (!pk.standard || !Array.isArray(pk.standard.ids) || pk.standard.ids.some((id) => typeof id !== "string" || !id.trim()))) return null;
    if (pk.professional !== undefined && (!pk.professional || !Array.isArray(pk.professional.ids) || pk.professional.ids.some((id) => typeof id !== "string" || !id.trim()))) return null;
    if (pk.specialized !== undefined) {
      if (!pk.specialized || !pk.specialized.preise || typeof pk.specialized.preise !== "object" || Array.isArray(pk.specialized.preise)) return null;
      for (const [pid, pr] of Object.entries(pk.specialized.preise)) {
        if (CACHE_PROTOTYP_SCHLUESSEL.has(pid) || typeof pr !== "number" || !Number.isFinite(pr) || pr < 0) return null;
      }
    }
  }
  if (daten.intelligence !== undefined) {
    if (!Array.isArray(daten.intelligence)) return null;
    for (const it of daten.intelligence) {
      if (!it || typeof it !== "object" || typeof it.id !== "string" || typeof it.preis !== "number" || !Number.isFinite(it.preis) || it.preis < 0) return null;
      /* Blocker 1 / BE-02: externes KI-Budget nur null oder exakt verbindlicher BE-02-Wert (8/20/35 €). */
      const be02Budget = PREISVERSIONEN[PREISVERSION_BE02].intelligence.find((b) => b.id === it.id)?.apiBudget ?? null;
      if (it.apiBudget !== undefined && it.apiBudget !== null && it.apiBudget !== be02Budget) return null;
    }
  }
  if (daten.creditZusatzpaket !== undefined && daten.creditZusatzpaket !== null) {
    const cz = daten.creditZusatzpaket;
    if (typeof cz !== "object" || Array.isArray(cz)) return null;
    if (typeof cz.preis !== "number" || !Number.isFinite(cz.preis) || cz.preis < 0) return null;
    const be02Cz = PREISVERSIONEN[PREISVERSION_BE02].creditZusatzpaket;
    if (cz.apiBudgetErhoehung !== undefined && cz.apiBudgetErhoehung !== null
      && !(cz.id === be02Cz.id && cz.apiBudgetErhoehung === be02Cz.apiBudgetErhoehung)) return null;
  }
  if (daten.creditNachbuchungen !== undefined) {
    if (!Array.isArray(daten.creditNachbuchungen)) return null;
    for (const nb of daten.creditNachbuchungen) {
      if (!nb || typeof nb !== "object") return null;
      const be02Nb = PREISVERSIONEN[PREISVERSION_BE02].creditNachbuchungen.find((b) => b.id === nb.id)?.apiBudget ?? null;
      if (nb.apiBudget !== undefined && nb.apiBudget !== null && nb.apiBudget !== be02Nb) return null;
    }
  }
  if (daten.support !== undefined) {
    if (!Array.isArray(daten.support)) return null;
    for (const sp of daten.support) {
      if (!sp || typeof sp !== "object" || typeof sp.id !== "string" || !sp.id.trim()) return null;
      if (typeof sp.preis !== "number" || !Number.isFinite(sp.preis) || sp.preis < 0) return null;
      /* Blocker 1 / D-10: Priority-Support-Gate bleibt hart geschlossen (inkl. Schreibvarianten & buchung_aktiv). */
      if (istPrioritySupportId(sp.id) && (sp.aktiv !== false || sp.buchung_aktiv === true || sp.buchungAktiv === true)) return null;
      if (sp.aktiv !== true && (sp.buchung_aktiv === true || sp.buchungAktiv === true)) return null;
    }
  }
  if (daten.services !== undefined) {
    if (!Array.isArray(daten.services)) return null;
    for (const sv of daten.services) {
      if (!sv || typeof sv !== "object" || typeof sv.id !== "string" || !sv.id.trim() || typeof sv.name !== "string" || !sv.name.trim()) return null;
      if (sv.preis !== null && sv.preis !== undefined && (typeof sv.preis !== "number" || !Number.isFinite(sv.preis) || sv.preis < 0)) return null;
    }
  }
  if (daten.rabatte !== undefined && daten.rabatte !== null) {
    if (typeof daten.rabatte !== "object" || Array.isArray(daten.rabatte)) return null;
    if (daten.rabatte.pilot !== undefined && daten.rabatte.pilot !== null) {
      const p = daten.rabatte.pilot;
      if (typeof p !== "object" || Array.isArray(p)) return null;
      if (typeof p.prozent !== "number" || !Number.isFinite(p.prozent) || p.prozent < 0 || p.prozent > 100) return null;
      if (!Number.isInteger(p.monate) || p.monate < 1 || p.monate > 120) return null;
    }
  }
  let klon;
  try {
    klon = JSON.parse(JSON.stringify(daten));
  } catch {
    return null;
  }
  klon.id = versionId;
  if (typeof gueltigAb === "string" && gueltigAb) klon.gueltigAb = gueltigAb;
  if (!klon.paketEnthaelt || typeof klon.paketEnthaelt !== "object" || Array.isArray(klon.paketEnthaelt)) klon.paketEnthaelt = {};
  if (!Array.isArray(klon.standortStaffel)) klon.standortStaffel = [];
  if (!Array.isArray(klon.intelligence)) klon.intelligence = [];
  else klon.intelligence = klon.intelligence.map((it) => ({ ...it, apiBudget: it.apiBudget ?? null }));
  if (klon.creditZusatzpaket && typeof klon.creditZusatzpaket === "object") {
    klon.creditZusatzpaket = { ...klon.creditZusatzpaket, apiBudgetErhoehung: klon.creditZusatzpaket.apiBudgetErhoehung ?? null };
  }
  if (!klon.individuellAb || typeof klon.individuellAb !== "object" || Array.isArray(klon.individuellAb)) klon.individuellAb = {};
  if (!klon.rabatte || typeof klon.rabatte !== "object" || Array.isArray(klon.rabatte)) {
    klon.rabatte = { jahresvorauszahlungProzent: 0, pilot: null, kumulierbar: false };
  }
  if (typeof klon.zusatzPlaner !== "number") klon.zusatzPlaner = PREISVERSIONEN[AKTUELLE_PREISVERSION].zusatzPlaner;
  if (Array.isArray(klon.support)) {
    klon.support = klon.support.map((s) => (istPrioritySupportId(s.id) ? { ...s, aktiv: false, buchung_aktiv: false } : s));
  }
  return tief(klon);
}

/** Aktualisiert den validierten In-Memory-Preiscache atomar aus Store-Daten (nur Status "aktiv" oder "abgeloest"). */
export function preisCacheAktualisieren({ versionen = null, aktivVersionId = null, aktualisiertAm = null } = {}) {
  const neueMap = new Map();
  const aktivIds = new Set();
  if (versionen && typeof versionen === "object" && !Array.isArray(versionen)) {
    for (const [vid, eintrag] of Object.entries(versionen)) {
      if (!eintrag || typeof eintrag !== "object" || Array.isArray(eintrag)) continue;
      if (eintrag.status !== "aktiv" && eintrag.status !== "abgeloest") continue;
      const validiert = dynamischeVersionValidieren(vid, eintrag.daten, eintrag.gueltigAb);
      if (validiert) {
        neueMap.set(vid, validiert);
        if (eintrag.status === "aktiv") aktivIds.add(vid);
      }
    }
  }
  const aktivKandidat = typeof aktivVersionId === "string" && aktivVersionId.trim() ? aktivVersionId.trim() : null;
  const aktivGueltig = aktivKandidat && aktivIds.has(aktivKandidat)
    ? aktivKandidat
    : null;
  DYNAMISCHE_PREISVERSIONEN.clear();
  for (const [k, v] of neueMap.entries()) DYNAMISCHE_PREISVERSIONEN.set(k, v);
  DYNAMISCHE_AKTIVE_VERSION = aktivGueltig;
  DYNAMISCHER_CACHE_STAND = {
    aktualisiertAm: typeof aktualisiertAm === "string" ? aktualisiertAm : new Date().toISOString(),
    quelle: aktivGueltig ? "store" : (neueMap.size > 0 ? "store_partial" : "code"),
    anzahl: neueMap.size,
  };
  return {
    ok: true,
    anzahl: DYNAMISCHE_PREISVERSIONEN.size,
    aktivVersionId: DYNAMISCHE_AKTIVE_VERSION || AKTUELLE_PREISVERSION,
    quelle: DYNAMISCHER_CACHE_STAND.quelle,
  };
}

let PREISCACHE_EPOCHE = 0;

/** Monotoner Zähler, der bei jedem `preisCacheInvalidieren()` steigt (abgeleitete TTL-Caches prüfen ihn, ohne Zirkelimport). */
export function preisCacheEpoche() {
  return PREISCACHE_EPOCHE;
}

/** Verwirft den In-Memory-Preiscache explizit (z. B. nach Schreibzugriff / Rollback). */
export function preisCacheInvalidieren() {
  PREISCACHE_EPOCHE += 1;
  DYNAMISCHE_PREISVERSIONEN.clear();
  DYNAMISCHE_AKTIVE_VERSION = null;
  DYNAMISCHER_CACHE_STAND = { aktualisiertAm: null, quelle: "code", anzahl: 0 };
}

/** Liefert Diagnose-Metadaten zum aktuellen Preiscache-Zustand (ohne vertrauliche Inhalte). */
export function preisCacheStand() {
  return {
    ...DYNAMISCHER_CACHE_STAND,
    aktivVersionId: DYNAMISCHE_AKTIVE_VERSION || AKTUELLE_PREISVERSION,
    dynamischeIds: [...DYNAMISCHE_PREISVERSIONEN.keys()],
  };
}

/** Aktive Preisversion (dynamisch aus Cache, sonst byte-identisch `AKTUELLE_PREISVERSION`). */
export function aktivePreisversionId() {
  return DYNAMISCHE_AKTIVE_VERSION || AKTUELLE_PREISVERSION;
}

/** Prüft, ob eine Preisversion als Code- oder validierte dynamische Cache-Version bekannt ist. */
export function preisversionBekannt(id) {
  return typeof id === "string" && (Object.hasOwn(PREISVERSIONEN, id) || DYNAMISCHE_PREISVERSIONEN.has(id));
}

/** Eine Preisversion; eine unbekannte ist ein Programmfehler (wirft). */
export function preisversion(id) {
  if (typeof id !== "string") throw new Error(`Unbekannte Preisversion: ${id}`);
  if (Object.hasOwn(PREISVERSIONEN, id)) return PREISVERSIONEN[id];
  if (DYNAMISCHE_PREISVERSIONEN.has(id)) return DYNAMISCHE_PREISVERSIONEN.get(id);
  throw new Error(`Unbekannte Preisversion: ${id}`);
}

const TAG = /^\d{4}-\d{2}-\d{2}$/;
const MONAT = /^\d{4}-\d{2}$/;

/** Echtes Kalenderdatum JJJJ-MM-TT, nicht nach `heute` (W14 L-2). */
export function datumGueltig(tag, heute) {
  if (typeof tag !== "string" || !TAG.test(tag)) return false;
  const [j, mo, t] = tag.split("-").map(Number);
  const d = new Date(Date.UTC(j, mo - 1, t));
  if (d.getUTCFullYear() !== j || d.getUTCMonth() !== mo - 1 || d.getUTCDate() !== t) return false;
  return typeof heute !== "string" || tag <= heute;
}

const versionGueltig = (v) => preisversionBekannt(v);
const zustimmungGueltig = (z) => !!z && typeof z === "object" && typeof z.von === "string" && z.von.trim() !== ""
  && datumGueltig(z.datum) && versionGueltig(z.von_version) && versionGueltig(z.zu_version);

/**
 * Die Preisversion eines Vertrags (W14 M-2). Serverfelder des Betriebs: `preisversion` (gilt heute) und
 * `preisversionZustimmungen` (Liste der Wechsel { von, datum, von_version, zu_version }). Ein Betrieb ohne gültige
 * Version stammt aus der Zeit vor dem 03.12.2026: die alte — nie rückwirkend die neue. Kein Betrieb (Angebot): die
 * aktuelle.
 *
 * Mit `monat` (JJJJ-MM): die Version, die in diesem Monat galt. Ein Wechsel wirkt ab dem Monat NACH dem Datum der
 * Zustimmung; frühere und bereits abgerechnete Monate behalten ihre Version.
 * @param {any} m Betrieb oder null @param {string} [monat]
 */
export function preisversionFuer(m, monat) {
  if (!m || typeof m !== "object") return aktivePreisversionId();
  const heute = versionGueltig(m.preisversion) ? m.preisversion : ALTE_PREISVERSION;
  if (typeof monat !== "string" || !MONAT.test(monat)) return heute;
  const wechsel = (Array.isArray(m.preisversionZustimmungen) ? m.preisversionZustimmungen : []).filter(zustimmungGueltig)
    .sort((x, y) => x.datum.localeCompare(y.datum));
  if (!wechsel.length) return heute;
  let v = wechsel[0].von_version;
  for (const z of wechsel) if (z.datum.slice(0, 7) < monat) v = z.zu_version;
  return v;
}

/**
 * Die Preisversion für Abrechnung und Preisanzeige (W14 L-4): der Monat ist Pflicht, ohne ihn ein Fehler — sonst
 * rechnete der Wechselmonat schon mit der neuen Version. `preisversionFuer(m)` ohne Monat bleibt nur für den
 * Vertragsstand (Wechselweg).
 * @param {any} m Betrieb oder null @param {string} monat JJJJ-MM
 */
export function preisversionImMonat(m, monat) {
  if (typeof monat !== "string" || !MONAT.test(monat) || Number(monat.slice(5, 7)) < 1 || Number(monat.slice(5, 7)) > 12)
    throw new Error(`Preisversion: Monat JJJJ-MM fehlt oder ist ungültig (${String(monat)})`);
  return preisversionFuer(m, monat);
}

/**
 * Wechsel eines Bestands auf die aktuelle Preisversion — nur mit ausdrücklicher Zustimmung (wer), Datum vom Server.
 * Gibt nur die beiden Serverfelder zurück; geschrieben werden sie ausschließlich über den eigenen Weg
 * (POST /api/preisversion, nur Betreiber), nie über PUT, Teilweg, Wiederherstellen oder Import.
 * @param {any} m gespeicherter Betrieb @param {string} von wer zugestimmt hat @param {string} heute Servertag
 */
export function versionWechseln(m, von, heute) {
  const wer = typeof von === "string" ? von.trim() : "";
  if (!wer || wer.length > 200) return { ok: false, grund: "Es fehlt, wer dem Wechsel der Preisversion zugestimmt hat." };
  if (!datumGueltig(heute)) return { ok: false, grund: "Ungültiges Datum." };
  const aktivId = aktivePreisversionId();
  const alt = preisversionFuer(m);
  if (alt === aktivId) return { ok: false, grund: "Der Vertrag hat schon die aktuelle Preisversion." };
  const liste = (m && Array.isArray(m.preisversionZustimmungen) ? m.preisversionZustimmungen : []).filter(zustimmungGueltig);
  return { ok: true, felder: { preisversion: aktivId,
    preisversionZustimmungen: [...liste, { von: wer, datum: heute, von_version: alt, zu_version: aktivId }] } };
}

/** Die Serverfelder der Preisversion und der Neukunden-/Bestandskunden-Abgrenzung (PB-33). */
export const NEUKUNDE_FELD = "istNeukunde";
export const PREISVERSION_FELDER = Object.freeze(["preisversion", "preisversionZustimmungen", NEUKUNDE_FELD]);

/** Normalisiert `mandant.seit` auf einen gültigen UTC-Kalendertag (`JJJJ-MM-TT`), sonst `null`. */
function seitTagNormalisieren(wert) {
  if (typeof wert !== "string") return null;
  const s = wert.trim();
  if (datumGueltig(s)) return s;
  if (MONAT.test(s) && Number(s.slice(5, 7)) >= 1 && Number(s.slice(5, 7)) <= 12) return `${s}-01`;
  if (/^\d{4}-\d{2}-\d{2}T/.test(s) && datumGueltig(s.slice(0, 10))) return s.slice(0, 10);
  return null;
}

/**
 * Reine, deterministische Bestimmung von Neu- vs. Bestandskunde (`PB-33`).
 * - Persistiertes boolesches `mandant.istNeukunde` hat stets Vorrang (`quelle: "persistiert"`).
 * - Altbestände ohne gespeichertes Boolean werden konservativ und ohne rückwirkende Mutation abgeleitet
 *   (`quelle: "altbestand_abgeleitet"`, `altbestand: true`); im Zweifel gilt Bestandsschutz (`istNeukunde: false`).
 *
 * @param {any} mandant
 * @param {string} [stichtag]  UTC-Tag `JJJJ-MM-TT` (Standard: `gueltigAb` der aktiven Preisversion)
 * @returns {{ istNeukunde: boolean, quelle: "persistiert"|"altbestand_abgeleitet", altbestand: boolean, begruendung: string, stichtag: string|null }}
 */
export function neukundenStatusBestimmen(mandant, stichtag) {
  const stichAngegeben = stichtag !== undefined && stichtag !== null && stichtag !== "";
  const effStichtag = stichAngegeben
    ? (datumGueltig(stichtag) ? stichtag : null)
    : preisversion(aktivePreisversionId()).gueltigAb;
  if (!effStichtag) {
    return { istNeukunde: false, quelle: "altbestand_abgeleitet", altbestand: true, begruendung: "stichtag_ungueltig", stichtag: null };
  }
  if (!mandant || typeof mandant !== "object" || Array.isArray(mandant)) {
    return { istNeukunde: false, quelle: "altbestand_abgeleitet", altbestand: true, begruendung: "kein_mandant", stichtag: effStichtag };
  }
  if (typeof mandant.istNeukunde === "boolean") {
    return {
      istNeukunde: mandant.istNeukunde,
      quelle: "persistiert",
      altbestand: false,
      begruendung: mandant.istNeukunde ? "istNeukunde_true" : "istNeukunde_false",
      stichtag: effStichtag,
    };
  }
  const hatHistorischeVersion = versionGueltig(mandant.preisversion)
    && preisversion(mandant.preisversion).gueltigAb < effStichtag;
  if (hatHistorischeVersion) {
    return { istNeukunde: false, quelle: "altbestand_abgeleitet", altbestand: true, begruendung: "preisversion_vor_stichtag", stichtag: effStichtag };
  }
  if (Array.isArray(mandant.preisversionZustimmungen) && mandant.preisversionZustimmungen.length > 0) {
    return { istNeukunde: false, quelle: "altbestand_abgeleitet", altbestand: true, begruendung: "preisversion_zustimmungen", stichtag: effStichtag };
  }
  if (Array.isArray(mandant.tarifVerlauf) && mandant.tarifVerlauf.length > 0) {
    return { istNeukunde: false, quelle: "altbestand_abgeleitet", altbestand: true, begruendung: "tarifverlauf_vorhanden", stichtag: effStichtag };
  }
  const seitTag = seitTagNormalisieren(mandant.seit);
  if (seitTag && seitTag < effStichtag) {
    return { istNeukunde: false, quelle: "altbestand_abgeleitet", altbestand: true, begruendung: "seit_vor_stichtag", stichtag: effStichtag };
  }
  if (mandant.preisversion !== undefined && mandant.preisversion !== null && !versionGueltig(mandant.preisversion)) {
    return { istNeukunde: false, quelle: "altbestand_abgeleitet", altbestand: true, begruendung: "preisversion_unbekannt_bestandsschutz", stichtag: effStichtag };
  }
  if ((mandant.preisversion === undefined || mandant.preisversion === null) && seitTag && seitTag >= effStichtag) {
    return { istNeukunde: false, quelle: "altbestand_abgeleitet", altbestand: true, begruendung: "preisversion_fehlt_bestandsschutz", stichtag: effStichtag };
  }
  if (seitTag && seitTag >= effStichtag) {
    return { istNeukunde: true, quelle: "altbestand_abgeleitet", altbestand: true, begruendung: "seit_ab_stichtag", stichtag: effStichtag };
  }
  return { istNeukunde: false, quelle: "altbestand_abgeleitet", altbestand: true, begruendung: "ohne_historische_angaben_bestandsschutz", stichtag: effStichtag };
}

/** PUT, Teilweg, Wiederherstellen: beide Felder aus dem gespeicherten Stand (fehlen sie dort, fehlen sie). */
export function preisfelderAusGespeichert(altM, neuM) {
  if (!neuM || typeof neuM !== "object" || Array.isArray(neuM)) return neuM;
  const aus = { ...neuM };
  for (const f of PREISVERSION_FELDER) {
    if (altM && typeof altM === "object" && Object.hasOwn(altM, f) && altM[f] !== undefined) aus[f] = altM[f]; else delete aus[f];
  }
  return aus;
}

/** Neuer Betrieb (Anlage, neuer Raum, Import): die aktuelle Version, keine Wechsel, `istNeukunde: true` — was der Client schickt, zählt nicht. */
export function preisfelderNeu(m) {
  if (!m || typeof m !== "object" || Array.isArray(m)) return m;
  /* W85 F2: auch kein Tarifverlauf aus dem Client — ein neuer Vertrag hat seinen Tarif „seit jeher“. */
  const { [TARIF_VERLAUF_FELD]: _weg, ...ohne } = m; // eslint-disable-line no-unused-vars
  return { ...ohne, preisversion: aktivePreisversionId(), preisversionZustimmungen: [], [NEUKUNDE_FELD]: true };
}

/* --------------------------------------------------------------------------
   NEUE BUCHUNGEN NUR UNTER DER AKTUELLEN PREISVERSION (Betreiberentscheidung 04.12.2026 11:00 Nr. 2, W59)

   Eine neue Buchung ist ein Eintrag in `paketZustimmungen` oder `paketGrundlage`, der nicht inhaltsgleich (ohne Datum,
   das setzt der Server) schon gespeichert war. Sie gilt ab dem Folgemonat (src/paketlogik.js zustimmungErfassen) und
   ist nur zulässig, wenn der Vertrag dann unter der aktuell freigegebenen Preisversion rechnet und der Preis genau deren
   Paketpreis ist. Gespeicherte Einträge, die Preisversion 24.11.2026 und historische Abrechnungsnachweise bleiben
   unverändert und lesbar (keine Rückwirkung, P-7). Rein; die Wege (Betreiber-PUT, eigener Inhalt bei der Anlage,
   Selbststart) prüfen damit und weisen mit 422 PREISVERSION_NICHT_AKTUELL ab.
   -------------------------------------------------------------------------- */
export const PREISVERSION_CODE = "PREISVERSION_NICHT_AKTUELL";
const folgemonatVon = (tag) => {
  const j = Number(tag.slice(0, 4)), m = Number(tag.slice(5, 7));
  return m === 12 ? `${j + 1}-01` : `${j}-${String(m + 1).padStart(2, "0")}`;
};

/**
 * @param {any} neuM Betrieb nach der Paketregel (paketfelderGeprueft) @param {any} altM gespeicherter Betrieb oder null
 * @param {string} [heute] Servertag JJJJ-MM-TT
 * @returns {null | { grund: string, code: string }}
 */
export function buchungPreisversionPruefen(neuM, altM, heute = paketTag()) {
  if (!neuM || typeof neuM !== "object") return null;
  const alt = altM && typeof altM === "object" ? altM : {};
  const liste = (x) => (Array.isArray(x) ? x : []);
  /* inhaltsgleich: alle Felder außer dem Datum (das setzt der Server), wie paketstand.mjs eintraegeBereinigen */
  const gleich = (a, b) => a && typeof a === "object"
    && [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => k === "datum" || a[k] === b[k]);
  const neue = [];
  for (const feld of ["paketZustimmungen", "paketGrundlage"])
    for (const e of liste(neuM[feld])) if (e && typeof e === "object" && !liste(alt[feld]).some((a) => gleich(a, e))) neue.push(e);
  /* W62 (Nacharbeit W59 Nr. 2, konservative Auslegung): ein Tarifwechsel an einem gespeicherten Vertrag ist ebenfalls eine
     neue Buchung. Ein unveränderter Tarif berührt bestehende Verträge nicht; ein neuer Betrieb hat ohnehin die aktuelle Version. */
  const tarifWechsel = !!altM && typeof altM === "object" && Object.hasOwn(altM, "tarif") && neuM.tarif !== altM.tarif;
  if (!neue.length && !tarifWechsel) return null;
  const ab = folgemonatVon(heute);
  const aktivId = aktivePreisversionId();
  const v = preisversionFuer(neuM, ab);
  if (v !== aktivId && tarifWechsel)
    return { code: PREISVERSION_CODE, grund: `Tarifwechsel nur unter der aktuell freigegebenen Preisversion ${aktivId}. `
      + `Dieser Vertrag rechnet ab ${ab} mit der Preisversion ${v}; zuerst den Vertrag umstellen (Preisversion wechseln), dann den Tarif ändern.` };
  if (v !== aktivId)
    return { code: PREISVERSION_CODE, grund: `Neue Buchungen nur unter der aktuell freigegebenen Preisversion ${aktivId}. `
      + `Dieser Vertrag rechnet ab ${ab} mit der Preisversion ${v}; zuerst den Vertrag umstellen (Preisversion wechseln), dann buchen.` };
  const preise = preisversion(aktivId).pakete;
  const falsch = neue.find((e) => e.preis !== preise[e.paket]);
  if (falsch)
    return { code: PREISVERSION_CODE, grund: `Paket ${falsch.paket}: Der Preis ${falsch.preis} € gehört nicht zur aktuell freigegebenen `
      + `Preisversion ${aktivId} (${preise[falsch.paket]} €). Neue Buchungen nur zu deren Preisen.` };
  return null;
}

/* --------------------------------------------------------------------------
   TARIFWECHSEL MIT ZUSTIMMUNG (W85 F2; Betreiberentscheidung: „Ausdrückliche Zustimmung erforderlich. Keine rückwirkenden
   Änderungen bestehender Abrechnungen.“)

   `tarif` hält lediglich den zuletzt geschriebenen Basistarif — nicht zwingend den im laufenden Monat wirksamen Tarif,
   sobald ein vorgemerkter Wechsel aus `tarifVerlauf` fällig geworden ist. Aufrufer MÜSSEN für den wirksamen Tarif eines
   jeden Monats `tarifImMonat(m, monat)` verwenden. `tarifVerlauf` (nur der Server schreibt ihn, über POST /api/tarifwechsel,
   dunkel hinter CENTRIC_TARIFWECHSEL_ZUSTIMMUNG) hält jeden Wechsel mit Wirkungsbeginn (Monatserster, frühestens der
   Folgemonat), dem Tarif davor, der Zustimmung (Bezug auf die Zustimmung des Kunden: Freitext oder Aktenzeichen), Datum vom
   Server, wer, und der Preisversion. Bei einem künftigen Wirkungsbeginn (`ab > laufender Monat`) bleibt `tarif` unverändert
   auf dem zuletzt wirksamen Tarif; der geplante Wechsel steht ausschließlich in `tarifVerlauf`. Ein Bestand ohne Verlauf hat
   seinen Tarif „seit jeher“ (Lazy-Upgrade, nichts wird umgeschrieben). Gespeicherte Rechnungen bleiben unveränderlich
   (rechnungsausgang.mjs).
   Rückweg 5a1dca7b: Der alte Stand verwirft das Feld nicht (Beleg W85), kennt es aber nicht und liest den vereinbarten
   Tarif auch für den laufenden Monat.
   -------------------------------------------------------------------------- */
export const TARIF_VERLAUF_FELD = "tarifVerlauf";
export const TARIFWECHSEL_CODE = Object.freeze({
  ANGABEN: "TARIFWECHSEL_ANGABEN", UNBEKANNT: "TARIF_UNBEKANNT", UNVERAENDERT: "TARIF_UNVERAENDERT",
  VORGEMERKT: "TARIFWECHSEL_VORGEMERKT", VERLAUF: "TARIFVERLAUF_UNLESBAR", EIGENER_WEG: "TARIFWECHSEL_EIGENER_WEG",
});
/** Wie weit ein Wirkungsbeginn höchstens in der Zukunft liegen darf (Monate nach dem Folgemonat). */
export const TARIFWECHSEL_VORLAUF_MONATE = 12;
const ZUSTIMMUNG_LAENGE = 120;
/** ohne Steuerzeichen und spitze Klammern */
const sauber = (x) => [...x].every((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127 && c !== "<" && c !== ">");
const monatGueltig = (x) => typeof x === "string" && MONAT.test(x) && Number(x.slice(5, 7)) >= 1 && Number(x.slice(5, 7)) <= 12;
const monatPlus = (monat, n) => {
  const z = Number(monat.slice(0, 4)) * 12 + Number(monat.slice(5, 7)) - 1 + n;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
};
const textGueltig = (x, max) => typeof x === "string" && x.trim() !== "" && x.length <= max && sauber(x);
const verlaufEintragGueltig = (e) => !!e && typeof e === "object" && !Array.isArray(e) && monatGueltig(e.ab)
  && (e.abDatum === undefined || (datumGueltig(e.abDatum) && e.abDatum.slice(0, 7) === e.ab))
  && (e.sofort === undefined || typeof e.sofort === "boolean")
  && typeof e.von_tarif === "string" && typeof e.zu_tarif === "string" && datumGueltig(e.datum)
  && typeof e.von === "string" && typeof e.zustimmung === "string";
/** Gültige Einträge, nach Wirkungsbeginn (taggenau bei abDatum, stabil). */
const verlaufVon = (m) => (Array.isArray(m && m[TARIF_VERLAUF_FELD]) ? m[TARIF_VERLAUF_FELD] : []).filter(verlaufEintragGueltig)
  .map((e, i) => [e, i])
  .sort((a, b) => a[0].ab.localeCompare(b[0].ab)
    || (a[0].abDatum || `${a[0].ab}-01`).localeCompare(b[0].abDatum || `${b[0].ab}-01`)
    || a[1] - b[1])
  .map(([e]) => e);

/** Prüft, ob ein Tarifwechsel ein echtes Upgrade auf einen höheren Standardtarif ist. */
export function istTarifUpgrade(versionId, vonTarif, zuTarif) {
  if (typeof vonTarif !== "string" || typeof zuTarif !== "string" || !zuTarif || zuTarif === "individual") return false;
  let v;
  try { v = preisversion(versionId); } catch { return false; }
  const rang = Array.isArray(v.tarife) ? v.tarife.map((t) => t.id) : [];
  const vonIdx = rang.indexOf(vonTarif);
  const zuIdx = rang.indexOf(zuTarif);
  if (vonIdx >= 0 && zuIdx > vonIdx) return true;
  const globalVon = TARIF_RANG_VOLL.indexOf(vonTarif);
  const globalZu = TARIF_RANG_VOLL.indexOf(zuTarif);
  return globalVon >= 0 && globalZu > globalVon && Boolean(tarifVon(v, zuTarif));
}

/**
 * Der Tarif eines Vertrags im Monat JJJJ-MM (Monat Pflicht, wie preisversionImMonat).
 * Optionaler dritter Parameter `stichtag` (JJJJ-MM-TT) löst untermonatige Sofort-Upgrades
 * mit `abDatum` taggenau auf.
 * @param {any} m @param {string} monat @param {string} [stichtag]
 */
export function tarifImMonat(m, monat, stichtag = undefined) {
  if (!monatGueltig(monat)) throw new Error(`Tarif: Monat JJJJ-MM fehlt oder ist ungültig (${String(monat)})`);
  const v = verlaufVon(m);
  if (!v.length) return m && typeof m === "object" ? m.tarif : undefined;
  const nutzeTag = datumGueltig(stichtag) && stichtag.slice(0, 7) === monat;
  if (nutzeTag) {
    const ersterStart = v[0].abDatum || `${v[0].ab}-01`;
    if (stichtag < ersterStart) return v[0].von_tarif;
    let i = 0;
    while (i + 1 < v.length && (v[i + 1].abDatum || `${v[i + 1].ab}-01`) <= stichtag) i++;
    return v[i].zu_tarif;
  }
  if (monat < v[0].ab) return v[0].von_tarif;
  let i = 0;
  while (i + 1 < v.length && v[i + 1].ab <= monat) i++;
  return v[i].zu_tarif; /* C08f: der Zieltarif des wirksamen Übergangs, nicht der (ggf. später geänderte) Vertragstarif */
}

/** @param {number} status @param {string} code @param {string} grund @returns {{ ok: false, status: number, code: string, grund: string }} */
const absage = (status, code, grund) => ({ ok: false, status, code, grund });
const ANGABE_FELDER = new Set(["zu", "zustimmung", "ab", "sofort"]);

/**
 * Prüft die Angaben eines Tarifwechsels (ohne Vertrag): Ziel, Zustimmung, Wirkungsbeginn. 422 vor jedem Code (der zweite
 * Faktor wird erst danach geprüft und verbraucht).
 * @param {any} r { zu, zustimmung, ab?, sofort? } @param {string} heute Servertag
 */
export function tarifwechselAngabenFehler(r, heute) {
  if (!r || typeof r !== "object" || Array.isArray(r)) return absage(422, TARIFWECHSEL_CODE.ANGABEN, "Die Angaben zum Tarifwechsel fehlen.");
  for (const k of Object.keys(r)) if (!ANGABE_FELDER.has(k)) return absage(422, TARIFWECHSEL_CODE.ANGABEN, `Unbekannte Angabe ${k.slice(0, 40)}.`);
  if (typeof r.zu !== "string" || !r.zu) return absage(422, TARIFWECHSEL_CODE.ANGABEN, "Der neue Tarif fehlt.");
  if (r.sofort !== undefined && typeof r.sofort !== "boolean") {
    return absage(422, TARIFWECHSEL_CODE.ANGABEN, "Die Angabe sofort muss ein Wahrheitswert (true/false) sein.");
  }
  if (!textGueltig(r.zustimmung, ZUSTIMMUNG_LAENGE))
    return absage(422, TARIFWECHSEL_CODE.ANGABEN, `Ein Tarifwechsel braucht den Bezug auf die Zustimmung des Kunden (Freitext oder Aktenzeichen, `
      + `höchstens ${ZUSTIMMUNG_LAENGE} Zeichen, ohne Steuerzeichen und spitze Klammern).`);
  const aktiveVersion = preisversion(aktivePreisversionId());
  if (!tarifVon(aktiveVersion, r.zu))
    return absage(422, TARIFWECHSEL_CODE.UNBEKANNT, `Unbekannter Tarif. Möglich sind: ${aktiveVersion.tarife.map((t) => t.id).join(", ")}.`);
  if (!datumGueltig(heute)) return absage(422, TARIFWECHSEL_CODE.ANGABEN, "Ungültiges Datum.");
  const laufend = heute.slice(0, 7);
  if (r.sofort === true) {
    if (r.ab !== undefined && r.ab !== laufend) {
      return absage(422, TARIFWECHSEL_CODE.ANGABEN, `Ein sofortiges Upgrade wirkt heute (${heute}, Monat ${laufend}).`);
    }
    return null;
  }
  const frueh = folgemonatVon(heute);
  if (r.ab !== undefined && (!monatGueltig(r.ab) || r.ab < frueh || r.ab > monatPlus(frueh, TARIFWECHSEL_VORLAUF_MONATE)))
    return absage(422, TARIFWECHSEL_CODE.ANGABEN, `Ein Tarifwechsel wirkt frühestens ab ${frueh} (Monatserster, nie rückwirkend) `
      + `und höchstens ${TARIFWECHSEL_VORLAUF_MONATE} Monate danach.`);
  return null;
}

/**
 * Tarifwechsel eines gespeicherten Vertrags. Rein; Datum und wer kommen vom Server.
 * Autorisierte Upgrades mit `sofort: true` wirken ab heute (`abDatum: heute`).
 * Aufrufer (`POST /api/tarifwechsel` in `server/funktionen/daten.mjs`, `buchungRechnen` in `server/lib/selbstbuchung.mjs`)
 * müssen den zweiten Faktor vorab prüfen und dürfen `zweiterFaktor` nicht auf `false` setzen (N01, fail-closed; Default
 * `true` erst nach Anpassung beider Aufrufer entfernen).
 * @param {any} m gespeicherter Betrieb @param {any} r Angaben { zu, zustimmung, ab?, sofort? }
 * @param {{ heute: string, von: string, zweiterFaktor?: boolean, idempotenzSchluessel?: string }} k
 * @returns {{ ok: false, status: number, code: string, grund: string } | { ok: true, felder: { tarif: string, tarifVerlauf: any[] }, eintrag: any }}
 */
export function tarifWechseln(m, r, { heute, von, zweiterFaktor = true, idempotenzSchluessel = undefined }) {
  const f = tarifwechselAngabenFehler(r, heute);
  if (f) return f;
  if (zweiterFaktor !== true) return absage(403, "ZWEITER_FAKTOR", "Ein Tarifwechsel verlangt einen geprüften zweiten Faktor.");
  if (!textGueltig(von, 200)) return absage(422, TARIFWECHSEL_CODE.ANGABEN, "Es fehlt, wer den Tarifwechsel erfasst.");
  if (!m || typeof m !== "object") return absage(404, TARIFWECHSEL_CODE.ANGABEN, "Kein Betrieb vorhanden.");
  const roh = m[TARIF_VERLAUF_FELD];
  /* fail-closed: einen unlesbaren Verlauf schreibt der Server nicht fort (er wäre sonst still verloren) */
  if (roh !== undefined && !(Array.isArray(roh) && roh.every(verlaufEintragGueltig)))
    return absage(409, TARIFWECHSEL_CODE.VERLAUF, "Der gespeicherte Tarifverlauf ist unlesbar. Es wurde nichts geändert.");
  const laufend = heute.slice(0, 7);
  const v = verlaufVon(m);
  if (v.some((e) => e.ab > laufend || (e.abDatum && e.abDatum > heute)))
    return absage(409, TARIFWECHSEL_CODE.VORGEMERKT, "Für diesen Vertrag ist schon ein Tarifwechsel vorgemerkt. Er muss erst wirksam sein.");
  /* Fehlender Tarif (null/undefined/"") wird als "" geführt, damit von_tarif immer ein String bleibt (kein 409 TARIFVERLAUF_UNLESBAR). */
  const aktuellerTarif = tarifImMonat(m, laufend, heute);
  const aktuellerTarifNorm = typeof aktuellerTarif === "string" ? aktuellerTarif : "";
  if (r.zu === aktuellerTarifNorm) return absage(422, TARIFWECHSEL_CODE.UNVERAENDERT, "Der Vertrag hat diesen Tarif schon.");
  const aktivId = aktivePreisversionId();
  const istSofort = r.sofort === true;
  if (istSofort && !istTarifUpgrade(aktivId, aktuellerTarifNorm, r.zu)) {
    return absage(422, TARIFWECHSEL_CODE.ANGABEN, "Sofortige Wirkung ist nur für ein Upgrade auf einen höheren Tarif zulässig; Herabstufungen gelten ab dem Folgemonat.");
  }
  const ab = istSofort ? laufend : (r.ab === undefined ? folgemonatVon(heute) : r.ab);
  const pv = preisversionFuer(m, ab);
  if (pv !== aktivId)
    return absage(422, PREISVERSION_CODE, `Tarifwechsel nur unter der aktuell freigegebenen Preisversion ${aktivId}. `
      + `Dieser Vertrag rechnet ab ${ab} mit der Preisversion ${pv}; zuerst den Vertrag umstellen (Preisversion wechseln), dann den Tarif ändern.`);
  const vorTarif = istSofort ? aktuellerTarifNorm : tarifImMonat(m, monatPlus(ab, -1));
  const eintrag = {
    ab,
    ...(istSofort ? { abDatum: heute, sofort: true } : {}),
    von_tarif: typeof vorTarif === "string" ? vorTarif : "",
    zu_tarif: r.zu,
    datum: heute,
    von: von.trim(),
    zustimmung: r.zustimmung.trim(),
    preisversion: aktivId,
    zweiterFaktor,
    ...(typeof idempotenzSchluessel === "string" && idempotenzSchluessel ? { idempotenzSchluessel } : {}),
  };
  return { ok: true, eintrag, felder: { tarif: ab > laufend ? aktuellerTarifNorm : r.zu, [TARIF_VERLAUF_FELD]: [...(Array.isArray(roh) ? roh : []), eintrag] } };
}

/**
 * Nimmt eine noch nicht wirksame Tarifwechsel-Vormerkung (`ab > laufend` oder `abDatum > heute`)
 * sauber zurück, ohne bereits aktive oder vergangene Verlaufseinträge zu verändern.
 * @param {any} m @param {{ heute: string, von: string, zweiterFaktor?: boolean }} k
 * @returns {{ ok: false, status: number, code: string, grund: string } | { ok: true, entfernt: any, felder: { tarif: string, tarifVerlauf: any[] } }}
 */
export function tarifVormerkungZuruecknehmen(m, { heute, von, zweiterFaktor = true }) {
  if (!datumGueltig(heute)) return absage(422, TARIFWECHSEL_CODE.ANGABEN, "Ungültiges Datum.");
  if (zweiterFaktor !== true) return absage(403, "ZWEITER_FAKTOR", "Das Zurücknehmen einer Vormerkung verlangt einen geprüften zweiten Faktor.");
  if (!textGueltig(von, 200)) return absage(422, TARIFWECHSEL_CODE.ANGABEN, "Es fehlt, wer die Vormerkung zurücknimmt.");
  if (!m || typeof m !== "object") return absage(404, TARIFWECHSEL_CODE.ANGABEN, "Kein Betrieb vorhanden.");
  const roh = m[TARIF_VERLAUF_FELD];
  if (roh !== undefined && !(Array.isArray(roh) && roh.every(verlaufEintragGueltig))) {
    return absage(409, TARIFWECHSEL_CODE.VERLAUF, "Der gespeicherte Tarifverlauf ist unlesbar. Es wurde nichts geändert.");
  }
  const laufend = heute.slice(0, 7);
  const listeV = Array.isArray(roh) ? roh : [];
  const zukunft = listeV.filter((e) => e.ab > laufend || (e.abDatum && e.abDatum > heute));
  if (!zukunft.length) {
    return absage(409, "KEINE_VORMERKUNG", "Für diesen Vertrag ist kein künftiger Tarifwechsel vorgemerkt.");
  }
  const verbleibend = listeV.filter((e) => !(e.ab > laufend || (e.abDatum && e.abDatum > heute)));
  const entfernt = zukunft[zukunft.length - 1];
  const restTarif = tarifImMonat({ ...m, [TARIF_VERLAUF_FELD]: verbleibend }, laufend, heute);
  const tarifAktuell = typeof restTarif === "string" ? restTarif : (typeof m.tarif === "string" ? m.tarif : "");
  return {
    ok: true,
    entfernt,
    felder: { tarif: tarifAktuell, [TARIF_VERLAUF_FELD]: verbleibend },
  };
}

/**
 * Betreiber-PUT mit Schalter: der Tarif eines gespeicherten Vertrags ändert sich nur über den eigenen Weg; ein neuer
 * Betrieb nur mit einem Tarif der aktuellen Preisversion. Rein.
 * @param {any} neuM @param {any} altM gespeicherter Betrieb oder null
 * @returns {null | { grund: string, code: string }}
 */
export function tarifPutPruefen(neuM, altM) {
  const istObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  if (istObj(altM)) {
    if (!istObj(neuM) || neuM.tarif !== altM.tarif) {
      return { code: TARIFWECHSEL_CODE.EIGENER_WEG, grund: "Ein Tarifwechsel geht nur über den eigenen Weg mit dokumentierter Zustimmung "
        + "und zweitem Faktor (Tarifwechsel); er wirkt frühestens ab dem Folgemonat." };
    }
    return null;
  }
  if (!istObj(neuM)) return null;
  if (neuM.tarif !== undefined && !tarifVon(preisversion(aktivePreisversionId()), neuM.tarif))
    return { code: TARIFWECHSEL_CODE.UNBEKANNT, grund: "Unbekannter Tarif." };
  return null;
}

export const tarifVon = (v, id) => v.tarife.find((t) => t.id === id) || null;

/** Zuschlag eines zusätzlichen Standorts nach seiner Größe. */
export function standortZuschlagFuer(v, personen) {
  if (typeof v.zusatzStandort === "number" && (!Array.isArray(v.standortStaffel) || v.standortStaffel.length === 0)) {
    return v.zusatzStandort;
  }
  const n = Math.max(0, Math.round(Number(personen) || 0));
  const b = v.standortStaffel.find((x) => x.bis === null || n <= x.bis);
  return b ? b.zuschlag : 0;
}

/** Pilotrabatt nur für die ersten zehn Pilotkunden (P-6); `nummer` ist die laufende Nummer ab 1. */
export const pilotrabattZulaessig = (nummer, v = preisversion(AKTUELLE_PREISVERSION)) =>
  !!v.rabatte.pilot && Number.isInteger(nummer) && nummer >= 1 && nummer <= v.rabatte.pilot.hoechstKunden;

/** Regeln des Testbetriebs (P-6): 30 Tage, ohne Zahlungsdaten, ohne automatische Verlängerung, ohne Kosten. */
export const testbetriebRegeln = (v = preisversion(AKTUELLE_PREISVERSION)) => ({ ...v.testbetrieb });

/** Exakte dezimale Rundung auf Ganzzahl-Cent (vermeidet EPSILON-Fehler bei |n| >= 4, z. B. 35.855 -> 3586). */
export function zuCent(euro) {
  const n = Number(euro);
  if (!Number.isFinite(n) || n === 0) return 0;
  const sign = n < 0 ? -1 : 1;
  const abs = Number(Math.abs(n).toPrecision(15));
  return sign * Math.floor(abs * 100 + 0.5 + 1e-12);
}
const runde = (x) => zuCent(x) / 100;
const monatePlus = (tag, n) => {
  const [j, mo] = tag.split("-").map(Number);
  const z = j * 12 + (mo - 1) + n;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}-${tag.slice(8, 10)}`;
};

/** Ist dieser Postenart in der Version rabattfähig? Nur `rabatte.gilt` (Betreiberbeschluss 11.12.2026 Nr. 59: Grundtarif,
 *  zusätzliche Planer, zusätzliche Standorte, Branchenpakete). Intelligence-Abos, Zusatzcredits, persönliche Einrichtung
 *  und Datenmigration sind es nie. */
export const rabattfaehig = (v, art) => (Array.isArray(v.rabatte && v.rabatte.gilt) ? v.rabatte.gilt : LEGACY_RABATTFAEHIG).includes(art);
/** Versionen ohne Angabe `gilt` (2026-11-24): der vereinbarte Nachlass wirkte auf den ganzen Tarifwert aus Grund, Planern, Standorten und Paketen. */
const LEGACY_RABATTFAEHIG = Object.freeze(["grund", "planer", "standort", "paket"]);

const PROTOTYP_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const inklusivWert = (obj) => {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  if (!Object.hasOwn(obj, "inklusivPaket")) return null;
  const v = obj.inklusivPaket;
  return typeof v === "string" && v !== "" && !PROTOTYP_SCHLUESSEL.has(v) ? v : null;
};

/**
 * Das gewählte Inklusivpaket eines Betriebs (`preisgestaltung.inklusivPaket` vor Top-Level `inklusivPaket`).
 * Schützt per `Object.hasOwn` und Schlüsselprüfung gegen Prototyp-Schlüssel (`__proto__`, `constructor`, `prototype`)
 * sowie Fehlwerte (leerer Text, Zahl, Array).
 * @param {any} m Betrieb
 * @returns {string|null}
 */
export function inklusivPaketVon(m) {
  if (!m || typeof m !== "object" || Array.isArray(m)) return null;
  const pg = Object.hasOwn(m, "preisgestaltung") ? m.preisgestaltung : null;
  return inklusivWert(pg) ?? inklusivWert(m);
}

/**
 * Die gewählten Inklusivpakete eines Betriebs — verbindliche, rückwärtskompatible Vorrangfolge:
 *   1. `preisgestaltung.inklusivPakete` (Array; leeres `[]` = ausdrücklich automatisch, verdeckt historische Einzelwahl)
 *   2. `preisgestaltung.inklusivPaket` (historische Einzelwahl)
 *   3. Top-Level `m.inklusivPakete` (Array; gleiche Regel wie 1.)
 *   4. Top-Level `m.inklusivPaket` (historische Einzelwahl)
 *   5. `null` (automatisch: die teuersten berechenbaren, eigenständigen Pakete)
 * Prototyp-Schlüssel (`__proto__`, `constructor`, `prototype`), Fehlwerte und Duplikate werden verworfen.
 * Enthält ein Array ausschließlich ungültige Werte, gilt es als ignoriert und die nächste Ebene wird geprüft.
 * @param {any} m Betrieb
 * @returns {string[]|null}
 */
export function inklusivPaketeVon(m) {
  if (!m || typeof m !== "object" || Array.isArray(m)) return null;
  const leseListe = (obj) => {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
    if (!Object.hasOwn(obj, "inklusivPakete") || !Array.isArray(obj.inklusivPakete)) return null;
    if (obj.inklusivPakete.length === 0) return [];
    const arr = [];
    for (const id of obj.inklusivPakete) {
      if (typeof id === "string" && id !== "" && !PROTOTYP_SCHLUESSEL.has(id) && !arr.includes(id)) arr.push(id);
    }
    return arr.length ? arr : null;
  };
  const pg = Object.hasOwn(m, "preisgestaltung") ? m.preisgestaltung : null;
  const ausPgListe = leseListe(pg);
  if (ausPgListe !== null) return ausPgListe;
  const ausPgEinzeln = inklusivWert(pg);
  if (ausPgEinzeln) return [ausPgEinzeln];
  const ausTopListe = leseListe(m);
  if (ausTopListe !== null) return ausTopListe;
  const ausTopEinzeln = inklusivWert(m);
  if (ausTopEinzeln) return [ausTopEinzeln];
  return null;
}

/** Kanonischer Alias-Äquivalenzschlüssel für Pakete einer Preisversion (bidirektional über paketstand + v.paketAliase). */
function paketAliasSchluessel(v, id) {
  if (typeof id !== "string") return id;
  const aliase = v && v.paketAliase && typeof v.paketAliase === "object" ? v.paketAliase : null;
  const schritt1 = kanonischesPaket(id);
  if (aliase && Object.hasOwn(aliase, schritt1) && typeof aliase[schritt1] === "string") {
    return kanonischesPaket(aliase[schritt1]);
  }
  return schritt1;
}

/**
 * Die Posten der Branchenpakete eines Betriebs (EINE Rechnung für Rechner, Betreiberkonsole und Abrechnung).
 * In einem anderen gebuchten Paket enthalten → 0; ohne Abrechnungsgrund → nicht berechnet, belegt keinen Inklusivplatz;
 * sonst nach Preis absteigend, die ersten `inklusive` (Vorgabe: die teuersten, auf Wunsch andere gebuchte) frei.
 * Ist `inklusivPakete` als Array übergeben (auch `[]` für „ausdrücklich automatisch“), hat es Vorrang vor dem
 * historischen Einzelfeld `inklusivPaket` — eine veraltete Einzelwahl verdrängt keine Mehrfachauswahl.
 * @param {any} v Preisversion @param {string[]} gebucht eindeutige Paketkennungen der Version
 * @param {{ inklusive?: number, inklPakete?: number, berechenbar?: (id: string) => boolean, inklusivPaket?: string|null, inklusivPakete?: string[]|null }} [o]
 */
export function paketPosten(v, gebucht, { inklusive = 0, inklPakete, berechenbar = () => true, inklusivPaket = null, inklusivPakete = null } = {}) {
  /** @type {any[]} */
  const posten = [];
  const rohEindeutig = [...new Set(gebucht || [])].filter((id) => typeof id === "string" && Object.hasOwn(v.pakete, id));
  const aliasGruppen = new Map();
  for (const id of rohEindeutig) {
    const gk = paketAliasSchluessel(v, id);
    if (!aliasGruppen.has(gk)) aliasGruppen.set(gk, id);
    else if (!berechenbar(aliasGruppen.get(gk)) && berechenbar(id)) aliasGruppen.set(gk, id);
  }
  const eindeutig = [...aliasGruppen.values()];
  const anzahlInklusive = Math.max(0, Number(inklPakete ?? inklusive) || 0);
  const maxAnrechnung = typeof v.inklusivAnrechnung === "number" ? v.inklusivAnrechnung : Infinity;
  const enthaeltObj = v && v.paketEnthaelt && typeof v.paketEnthaelt === "object" ? v.paketEnthaelt : {};
  const enthaeltListe = (g) => {
    const gk = paketAliasSchluessel(v, g);
    const out = [];
    for (const [k, liste] of Object.entries(enthaeltObj)) {
      if (Array.isArray(liste) && paketAliasSchluessel(v, k) === gk) out.push(...liste);
    }
    return out;
  };
  /* W14 L-1: enthalten nur in einem Paket, das selbst berechnet wird (inkl. Alias-Auflösung). */
  const enthaltenIn = (id) => {
    if (!berechenbar(id)) return null;
    const idGk = paketAliasSchluessel(v, id);
    return eindeutig.find((g) => g !== id && paketAliasSchluessel(v, g) !== idGk && berechenbar(g)
      && enthaeltListe(g).some((u) => paketAliasSchluessel(v, u) === idGk)) || null;
  };
  const zaehlend = eindeutig
    .filter((id) => !enthaltenIn(id) && berechenbar(id))
    .sort((a, b) => Math.min(v.pakete[b], maxAnrechnung) - Math.min(v.pakete[a], maxAnrechnung)
      || v.pakete[b] - v.pakete[a]
      || a.localeCompare(b));
  const wunschZuId = (id) => {
    if (typeof id !== "string") return null;
    if (zaehlend.includes(id)) return id;
    const gk = paketAliasSchluessel(v, id);
    return zaehlend.find((z) => paketAliasSchluessel(v, z) === gk) || null;
  };
  /** @type {string[]} */
  const wunschListe = [];
  if (Array.isArray(inklusivPakete)) {
    for (const id of inklusivPakete) {
      const treffer = wunschZuId(id);
      if (treffer && !wunschListe.includes(treffer)) wunschListe.push(treffer);
    }
  } else if (typeof inklusivPaket === "string") {
    const treffer = wunschZuId(inklusivPaket);
    if (treffer) wunschListe.push(treffer);
  }
  const reihe = wunschListe.length ? [...wunschListe, ...zaehlend.filter((x) => !wunschListe.includes(x))] : zaehlend;
  const frei = new Set(reihe.slice(0, anzahlInklusive));
  for (const id of zaehlend) {
    const listenPreis = v.pakete[id];
    if (frei.has(id)) {
      const anrechnung = Math.min(listenPreis, maxAnrechnung);
      const rest = Math.max(0, runde(listenPreis - anrechnung));
      if (rest === 0) {
        posten.push({
          art: "paket", id, preis: listenPreis, status: "inklusive", betrag: 0,
          ...(Number.isFinite(maxAnrechnung) ? { anrechnung } : {}),
        });
      } else {
        posten.push({
          art: "paket", id, preis: listenPreis, status: "angerechnet", anrechnung, betrag: rest,
          text: `Branchenpaket ${id} (${listenPreis} € − ${anrechnung} € Inklusanrechnung)`,
        });
      }
    } else {
      posten.push({ art: "paket", id, preis: listenPreis, status: "berechnet", betrag: listenPreis });
    }
  }
  for (const id of rohEindeutig.filter((x) => enthaltenIn(x))) {
    const quelle = enthaltenIn(id);
    const label = quelle === "klinik" ? "Klinik" : (quelle === "krankenhaus" ? "Krankenhaus" : quelle);
    posten.push({ art: "paket", id, preis: v.pakete[id], status: `in ${label} enthalten`, betrag: 0 });
  }
  for (const id of eindeutig.filter((x) => !enthaltenIn(x) && !berechenbar(x))) {
    posten.push({ art: "paket", id, preis: v.pakete[id], status: "nicht berechnet", betrag: 0 });
  }
  return posten;
}

/**
 * Generische Inklusivplatz-Auswahl für `inklPakete` (0 / 1 / 2): delegiert vollständig an `paketPosten`
 * (keine zweite Arithmetik). Wählt ohne Kundenwahl die `N` teuersten berechenbaren Pakete ohne Doppelberechnung
 * (`klinik` enthält `pflege`); Pakete ohne Abrechnungsgrund verdrängen keinen Inklusivplatz.
 * @param {any} v Preisversion @param {string[]} gebucht eindeutige Paketkennungen der Version
 * @param {{ inklPakete?: number, berechenbar?: (id: string) => boolean, inklusivPaket?: string|null, inklusivPakete?: string[]|null }} [o]
 */
export function inklusivPaketeAuswaehlen(v, gebucht, { inklPakete = 0, berechenbar = () => true, inklusivPaket = null, inklusivPakete = null } = {}) {
  const eindeutig = [...new Set(gebucht || [])];
  const maxFrei = Math.max(0, Number(inklPakete) || 0);
  const posten = paketPosten(v, eindeutig, { inklusive: maxFrei, berechenbar, inklusivPaket, inklusivPakete });
  const inklusive = posten.filter((p) => p.status === "inklusive" || p.status === "angerechnet").map((p) => p.id);
  const quelleWunsch = Array.isArray(inklusivPakete)
    ? [...new Set(inklusivPakete.filter((id) => typeof id === "string" && id !== ""))]
    : (typeof inklusivPaket === "string" && inklusivPaket !== "" ? [inklusivPaket] : []);
  const gewuenscht = inklusive.filter((id) => quelleWunsch.includes(id));
  const automatisch = inklusive.filter((id) => !gewuenscht.includes(id));
  return {
    inklusive,
    gewuenscht,
    automatisch,
    berechnet: posten.filter((p) => p.status === "berechnet").map((p) => p.id),
    enthalten: posten.filter((p) => p.status.startsWith("in ")).map((p) => p.id),
    nichtBerechnet: posten.filter((p) => p.status === "nicht berechnet").map((p) => p.id),
    summe: runde(posten.reduce((a, p) => a + p.betrag, 0)),
    posten,
  };
}

/**
 * Die Pakete eines Betriebs im Monat für den Doppelberechnungsschutz (P-4 / L1).
 * Nutzt `paketPosten` als einzige Quelle für berechenbare Pakete (inkl. gültigem `inklusivPakete`/`inklusivPaket`) und ergänzt
 * gebuchte, nicht berechenbare enthaltende Pakete `g` genau dann, wenn die Vergabe eines freien Inklusivplatzes
 * an `g` kein berechenbares eigenständiges Paket verdrängt.
 * @param {any} v Preisversion @param {string[]} gebucht eindeutige Paketkennungen der Version
 * @param {{ inklusive?: number, berechenbar?: (id: string) => boolean, inklusivPaket?: string|null, inklusivPakete?: string[]|null }} [o]
 * @returns {string[]}
 */
export function enthaltendePaketeImMonat(v, gebucht, { inklusive = 0, berechenbar = () => true, inklusivPaket = null, inklusivPakete = null } = {}) {
  const eindeutig = [...new Set(gebucht || [])];
  const maxFrei = Math.max(0, inklusive);
  const posten = paketPosten(v, eindeutig, { inklusive: maxFrei, berechenbar, inklusivPaket, inklusivPakete });
  const zaehlend = posten.filter((p) => p.status === "inklusive" || p.status === "angerechnet" || p.status === "berechnet").map((p) => p.id);
  const ergebnis = [...zaehlend];
  if (maxFrei <= 0) return ergebnis;
  const enthaelt = v && v.paketEnthaelt && typeof v.paketEnthaelt === "object" ? v.paketEnthaelt : {};
  const abgedeckt = new Set();
  let belegtOhneGrund = 0;
  const kandidaten = eindeutig
    .filter((g) => !berechenbar(g) && Array.isArray(enthaelt[g]) && enthaelt[g].some((u) => u !== g && eindeutig.includes(u)))
    .sort((a, b) => v.pakete[b] - v.pakete[a] || a.localeCompare(b));
  for (const g of kandidaten) {
    const unter = new Set(enthaelt[g].filter((u) => u !== g && eindeutig.includes(u)));
    const eigenstaendig = zaehlend.filter((id) => !abgedeckt.has(id) && !unter.has(id));
    if (eigenstaendig.length + belegtOhneGrund < maxFrei) {
      ergebnis.push(g);
      belegtOhneGrund++;
      for (const u of unter) abgedeckt.add(u);
    }
  }
  return ergebnis;
}

/**
 * Prüft fail-closed, ob ein Kunden-Override zum angegebenen Stichtag gültig ist.
 * Ungültiges `stichtag` (`undefined`/`null`/`""`/`"2027-02-30"`), ungültige
 * `gueltigAb`/`gueltigBis` oder `gueltigBis < gueltigAb` liefern strikt `false`.
 */
export function overrideImZeitraum(override, stichtag) {
  if (!override || typeof override !== "object" || Array.isArray(override)) return false;
  if (!datumGueltig(stichtag)) return false;
  if (override.gueltigAb !== undefined && override.gueltigAb !== null && !datumGueltig(override.gueltigAb)) return false;
  if (override.gueltigBis !== undefined && override.gueltigBis !== null && !datumGueltig(override.gueltigBis)) return false;
  if (datumGueltig(override.gueltigAb) && datumGueltig(override.gueltigBis) && override.gueltigBis < override.gueltigAb) return false;
  if (datumGueltig(override.gueltigAb) && stichtag < override.gueltigAb) return false;
  if (datumGueltig(override.gueltigBis) && stichtag > override.gueltigBis) return false;
  return true;
}

/**
 * Prüft fail-closed, ob befristete Override-Rabatte (`sonderrabattProzent`/`rabattProzent`)
 * zum angegebenen Stichtag gelten. Ohne `rabattGueltigBis` bleibt das allgemeine Override-Fenster
 * maßgeblich; mit `rabattGueltigBis` gelten nur gültige Stichtage `<= rabattGueltigBis` (und `>= gueltigAb`).
 */
export function overrideRabattImZeitraum(override, stichtag) {
  if (!override || typeof override !== "object" || Array.isArray(override)) return false;
  const bis = override.rabattGueltigBis;
  if (bis === undefined || bis === null) return true;
  if (!datumGueltig(stichtag) || !datumGueltig(bis)) return false;
  if (override.gueltigAb !== undefined && override.gueltigAb !== null) {
    if (!datumGueltig(override.gueltigAb) || bis < override.gueltigAb) return false;
    if (stichtag < override.gueltigAb) return false;
  }
  return stichtag <= bis;
}

/**
 * Die zulässigen Rabatte eines Monats (Betreiberbeschluss 11.12.2026 Nr. 58): Jahresvorauszahlung, Pilotrabatt und ein
 * individuell vereinbarter Nachlass. Sie werden NIE kombiniert; der Aufrufer nimmt den höchsten.
 */
function rabattKandidaten(v, e, ovAktiv = null) {
  const rb = v.rabatte;
  const k = [];
  const ovJahres = ovAktiv && typeof ovAktiv.jahresrabattProzent === "number" && Number.isFinite(ovAktiv.jahresrabattProzent)
    && ovAktiv.jahresrabattProzent >= 0 && ovAktiv.jahresrabattProzent <= 100
    ? ovAktiv.jahresrabattProzent
    : null;
  const jahresProzent = ovJahres !== null ? ovJahres : rb.jahresvorauszahlungProzent;
  if (e.zahlweise === "jahr" && jahresProzent) k.push({ art: "jahresvorauszahlung", prozent: jahresProzent });
  const pr = e.pilotrabatt;
  if (rb.pilot && pr && TAG.test(String(pr.seit)) && pilotrabattZulaessig(pr.nummer, v)) {
    /* W14 M-1: ohne gültigen Stichtag kein Pilotrabatt — sonst gälte er lebenslang. */
    const stichtag = datumGueltig(e.stichtag) ? e.stichtag : null;
    if (stichtag && rb.pilot.monatsgenau) {
      /* ab Version 2026-12-11: ganze Vertragsmonate; der Beginnmonat zählt als erster der zwölf */
      const m0 = String(pr.seit).slice(0, 7);
      const bis = monatePlus(`${m0}-01`, rb.pilot.monate).slice(0, 7);
      if (datumGueltig(pr.seit) && stichtag.slice(0, 7) >= m0 && stichtag.slice(0, 7) < bis)
        k.push({ art: "pilot", prozent: rb.pilot.prozent, bis: `${bis}-01` });
    } else if (stichtag && stichtag >= pr.seit && stichtag < monatePlus(pr.seit, rb.pilot.monate))
      k.push({ art: "pilot", prozent: rb.pilot.prozent, bis: monatePlus(pr.seit, rb.pilot.monate) });
  }
  const ind = Number(e.individuellerRabattProzent);
  if (Number.isFinite(ind) && ind > 0) k.push({ art: "individuell", prozent: Math.min(100, runde(ind)) });
  if (ovAktiv && overrideRabattImZeitraum(ovAktiv, e.stichtag)) {
    const ovRabatt = Number(ovAktiv.rabattProzent);
    if (Number.isFinite(ovRabatt) && ovRabatt > 0) k.push({ art: "individuell", prozent: Math.min(100, runde(ovRabatt)) });
    const ovSonder = Number(ovAktiv.sonderrabattProzent);
    if (Number.isFinite(ovSonder) && ovSonder > 0) k.push({ art: "individuell", prozent: Math.min(100, runde(ovSonder)) });
  }
  return k;
}

/**
 * Der Monatspreis (netto) aus einer Preisversion — die EINZIGE Preisrechnung: Rechner, Betreiberkonsole, Abrechnung
 * (src/lib/fachlogik.js preis) und Website-Ableitung rufen diese Funktion; es gibt keine zweite Arithmetik.
 *
 * @param {string} versionId Preisversion (des Vertrags; für ein Angebot die aktuelle)
 * @param {{ tarif: string, planer: number, betriebsleiter?: number, standortPersonen?: number[], standorte?: number, aktiveMitarbeiter?: number|null, pakete?: string[], inklusivPaket?: string, inklusivPakete?: string[],
 *   addons?: string[], support?: string|null, intelligence?: string|null, creditPakete?: number,
 *   creditNachbuchungen?: Array<{ id: string, menge: number }>, individuelleEinheiten?: number|null,
 *   einmalig?: Array<{ art?: string, id?: string, text?: string, betrag: number, menge?: number, einheit?: string }>,
 *   einmaligeOverrideEinbeziehen?: boolean, istFreimonat?: boolean, istVerlaengerungsFreimonat?: boolean,
 *   vertragsmonat?: number, bezahlteMonate?: number,
 *   zahlweise?: "monat"|"jahr", pilotrabatt?: { seit: string, nummer: number }|null,
 *   individuellerRabattProzent?: number,
 *   zusatzrabatt?: { prozent: number, gueltigAb?: string, gueltigBis: string, ablaufHinweisTage?: number }|null,
 *   stichtag?: string, berechenbar?: (paketId: string) => boolean,
 *   testbetrieb?: boolean, istPilot?: boolean, testphaseTag?: number, testphaseStartDatum?: string,
 *   testphase?: { istPilot?: boolean, modus?: "pilot"|"regulaer", tagNr?: number, startDatum?: string, stichtag?: string, ausdruecklicheUmwandlung?: boolean }|null,
 *   ausdruecklicheUmwandlung?: boolean, bestandsschutz?: boolean, override?: Record<string, any>|null }} e
 *   berechenbar: ob für ein gebuchtes Paket ein Abrechnungsgrund vorliegt (Zustand 5, ausdrückliche Zustimmung, kein
 *   Pilot). Vorgabe für ein Angebot ohne Betrieb: ja. testbetrieb: bis zur Preisversion 2026-12-19 alles 0 (P-6); danach gilt
 *   die Testphasenregel (§ 11 D-07: 30 Tage nur Grundtarif, Pilot 60 Tage komplett) und nur MIT Tag (`testphaseTag`) oder
 *   `testphaseStartDatum` + `stichtag` — ohne beides ist keine Gratisphase aktiv (fail-closed).
 *   creditPakete: Zahl der in diesem Monat ausdrücklich gebuchten Zusatzpakete (500 Credits); nur mit Intelligence-Tarif,
 *   nie rabattfähig. individuellerRabattProzent: vom Betreiber vereinbarter Nachlass; er konkurriert mit den
 *   Standardrabatten (der höchste gilt), wirkt nur auf rabattfähige Posten.
 */
export function preisRechnen(versionId, e) {
  const v = preisversion(versionId);
  const t = tarifVon(v, e && e.tarif);
  if (!t) throw new Error(`Unbekannter Tarif: ${e && e.tarif}`);
  const ovRoh = e && e.override && typeof e.override === "object" && !Array.isArray(e.override) ? e.override : null;
  const ovBefristet = Boolean(ovRoh && (
    (ovRoh.gueltigAb !== undefined && ovRoh.gueltigAb !== null)
    || (ovRoh.gueltigBis !== undefined && ovRoh.gueltigBis !== null)
  ));
  const ovAktiv = ovRoh && ((e.stichtag === undefined && !ovBefristet) || overrideImZeitraum(ovRoh, e.stichtag));
  const ov = ovAktiv ? ovRoh : null;
  const ovIgnoriert = Boolean(ovRoh && !ovAktiv);
  const zahlOder = (x, fallback) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : fallback);
  const gebucht = [...new Set(e.pakete || [])];
  for (const id of gebucht) if (!Object.hasOwn(v.pakete, id)) throw new Error(`Unbekanntes Paket: ${id}`);
  const intel = e.intelligence ? v.intelligence.find((x) => x.id === e.intelligence) : null;
  if (e.intelligence && !intel) throw new Error(`Unbekannter Intelligence-Tarif: ${e.intelligence}`);
  const creditPakete = Math.max(0, Math.round(Number(e.creditPakete) || 0));
  const nachbuchungenEingabe = Array.isArray(e.creditNachbuchungen) ? e.creditNachbuchungen : [];
  if ((creditPakete || nachbuchungenEingabe.length) && !intel) throw new Error("Zusatzcredits gibt es nur mit einem Intelligence-Tarif.");
  if (creditPakete && !v.creditZusatzpaket) throw new Error(`Die Preisversion ${v.id} kennt kein Zusatzpaket für Credits.`);
  const berechenbar = typeof e.berechenbar === "function" ? e.berechenbar : () => true;

  const effGrund = ov ? zahlOder(ov.grundpreis, t.grund) : t.grund;
  const effPlanerInkl = ov && ov.planerInklusive !== undefined ? zahlOder(ov.planerInklusive, t.planerInklusive ?? 0) : (t.planerInklusive ?? 0);
  const effStandorteInkl = ov && ov.standorteInklusive !== undefined ? zahlOder(ov.standorteInklusive, t.standorteInklusive) : t.standorteInklusive;
  const effPaketeInkl = ov && ov.paketeInklusive !== undefined ? zahlOder(ov.paketeInklusive, t.paketeInklusive ?? 0) : (t.paketeInklusive ?? 0);
  const effZusatzPlaner = ov ? zahlOder(ov.zusatzPlaner, v.zusatzPlaner) : v.zusatzPlaner;
  const effZusatzStandort = ov && ov.zusatzStandort !== undefined
    ? zahlOder(ov.zusatzStandort, v.zusatzStandort)
    : (typeof v.zusatzStandort === "number" ? v.zusatzStandort : undefined);
  const effZusatzBL = ov && ov.zusatzBetriebsleiter !== undefined
    ? zahlOder(ov.zusatzBetriebsleiter, v.zusatzBetriebsleiter)
    : (typeof v.zusatzBetriebsleiter === "number" ? v.zusatzBetriebsleiter : undefined);
  const kostenloseBL = ov && ov.betriebsleiterInklusive !== undefined
    ? zahlOder(ov.betriebsleiterInklusive, t.kostenloseBetriebsleiter || 0)
    : (t.kostenloseBetriebsleiter || 0);

  /** @type {any[]} */
  const posten = [{ art: "grund", id: t.id, text: `Grundtarif ${(ov && typeof ov.tarifName === "string" && ov.tarifName) || t.name}`, betrag: effGrund }];
  const planer = Math.max(0, Math.round(Number(e.planer) || 0));
  const betriebsleiter = Math.max(0, Math.round(Number(e.betriebsleiter) || 0));
  const zusatzBL = Math.max(0, betriebsleiter - kostenloseBL);
  let gezaehltePlaner;
  if (typeof effZusatzBL === "number") {
    gezaehltePlaner = planer + zusatzBL;
    const zusatzPlanerAnzahl = Math.max(0, planer - effPlanerInkl);
    if (zusatzPlanerAnzahl) posten.push({ art: "planer", text: "Zusätzliche Planer", menge: zusatzPlanerAnzahl, einzel: effZusatzPlaner, betrag: runde(zusatzPlanerAnzahl * effZusatzPlaner) });
    if (zusatzBL) posten.push({ art: "betriebsleiter", text: "Zusätzliche Betriebsleiter", menge: zusatzBL, einzel: effZusatzBL, betrag: runde(zusatzBL * effZusatzBL) });
  } else {
    gezaehltePlaner = planer + zusatzBL;
    const zusatz = Math.max(0, gezaehltePlaner - effPlanerInkl);
    if (zusatz) posten.push({ art: "planer", text: "Zusätzliche Planer", menge: zusatz, einzel: effZusatzPlaner, betrag: runde(zusatz * effZusatzPlaner) });
  }

  const sortiert = [...(e.standortPersonen || [])].map((n) => Math.max(0, Math.round(Number(n) || 0))).sort((a, b) => b - a);
  const anzahlStandorte = sortiert.length > 0
    ? sortiert.length
    : (typeof e.standorte === "number" && Number.isFinite(e.standorte) ? Math.max(0, Math.round(e.standorte)) : 0);
  const hatStandortStaffel = Array.isArray(v.standortStaffel) && v.standortStaffel.length > 0;
  if (typeof effZusatzStandort === "number" && !hatStandortStaffel) {
    if (typeof effStandorteInkl === "number" && anzahlStandorte > effStandorteInkl) {
      const zusatzStandorteAnzahl = anzahlStandorte - effStandorteInkl;
      posten.push({
        art: "standort",
        text: "Zusätzliche Standorte",
        menge: zusatzStandorteAnzahl,
        einzel: effZusatzStandort,
        betrag: runde(zusatzStandorteAnzahl * effZusatzStandort),
      });
    }
  } else {
    const zusatzStandorte = hatStandortStaffel ? sortiert.slice(effStandorteInkl ?? 0) : [];
    for (const n of zusatzStandorte) posten.push({ art: "standort", text: `Zusätzlicher Standort (${n} Personen)`, personen: n, betrag: standortZuschlagFuer(v, n) });
  }

  let versionFuerPakete = v;
  if (ov && ov.paketPreise && typeof ov.paketPreise === "object" && !Array.isArray(ov.paketPreise)) {
    const ueberschrieben = { ...v.pakete };
    const zielKeys = Object.keys(ueberschrieben);
    for (const [pid, preis] of Object.entries(ov.paketPreise)) {
      if (PROTOTYP_SCHLUESSEL.has(pid) || typeof preis !== "number" || !Number.isFinite(preis) || preis < 0) continue;
      const gk = paketAliasSchluessel(v, pid);
      for (const zk of zielKeys) {
        if (!PROTOTYP_SCHLUESSEL.has(zk) && zk !== pid && !Object.hasOwn(ov.paketPreise, zk) && paketAliasSchluessel(v, zk) === gk) {
          ueberschrieben[zk] = preis;
        }
      }
    }
    for (const [pid, preis] of Object.entries(ov.paketPreise)) {
      if (!PROTOTYP_SCHLUESSEL.has(pid) && Object.hasOwn(ueberschrieben, pid) && typeof preis === "number" && Number.isFinite(preis) && preis >= 0) {
        ueberschrieben[pid] = preis;
      }
    }
    versionFuerPakete = { ...v, pakete: ueberschrieben };
  }
  const effInklusivAuswahl = ov && Array.isArray(ov.inklusivAuswahl) ? ov.inklusivAuswahl : e.inklusivPakete;
  posten.push(...paketPosten(versionFuerPakete, gebucht, {
    inklusive: effPaketeInkl,
    berechenbar,
    inklusivPaket: e.inklusivPaket,
    inklusivPakete: effInklusivAuswahl,
  }));

  if (Array.isArray(e.addons) && v.addons && typeof v.addons === "object") {
    for (const aid of [...new Set(e.addons)]) {
      if (typeof aid !== "string" || PROTOTYP_SCHLUESSEL.has(aid) || !Object.hasOwn(v.addons, aid)) continue;
      const addon = v.addons[aid];
      if (addon && typeof addon.preis === "number") {
        posten.push({ art: "addon", id: addon.id, text: addon.name, betrag: addon.preis });
      }
    }
  }
  const effSupportId = e.support !== undefined && e.support !== null && e.support !== ""
    ? e.support
    : (ov && typeof ov.supportPaket === "string" && ov.supportPaket ? ov.supportPaket : null);
  if (effSupportId && Array.isArray(v.support)) {
    const sup = v.support.find((s) => s.id === effSupportId);
    /* Blocker 1 / D-10 (fail-closed): Priority-Support (inkl. Schreibvarianten) sowie jedes nicht aktive
       oder zur Buchung gesperrte Supportpaket dürfen NIE bepreist werden, auch nicht über `override.supportPreis`. */
    if (
      sup
      && !istPrioritySupportId(effSupportId)
      && !istPrioritySupportId(sup.id)
      && sup.aktiv === true
      && sup.buchung_aktiv !== false
      && sup.buchungAktiv !== false
    ) {
      const ovSupportPreis = ov && typeof ov.supportPreis === "number" && Number.isFinite(ov.supportPreis) && ov.supportPreis >= 0
        ? ov.supportPreis
        : null;
      const effSupPreis = ovSupportPreis !== null ? ovSupportPreis : sup.preis;
      if (typeof effSupPreis === "number" && (effSupPreis > 0 || ovSupportPreis !== null)) {
        posten.push({ art: "support", id: sup.id, text: `Support ${sup.name}`, betrag: runde(effSupPreis) });
      }
    }
  }

  if (intel) {
    const intelPreis = ov && typeof ov.intelligenceGrundpreis === "number" && Number.isFinite(ov.intelligenceGrundpreis) && ov.intelligenceGrundpreis >= 0
      ? ov.intelligenceGrundpreis
      : intel.preis;
    const intelCredits = ov && typeof ov.kiKontingent === "number" && Number.isInteger(ov.kiKontingent) && ov.kiKontingent >= 0
      ? ov.kiKontingent
      : (typeof e.individuelleEinheiten === "number" && Number.isInteger(e.individuelleEinheiten) && e.individuelleEinheiten >= 0
        ? e.individuelleEinheiten
        : intel.credits);
    posten.push({ art: "intelligence", id: intel.id, text: intel.name, credits: intelCredits, betrag: intelPreis });
  }
  if (ov && typeof ov.kostenfreieKiEinheiten === "number" && ov.kostenfreieKiEinheiten > 0) {
    posten.push({ art: "creditZusatzpaket", id: "kostenfreie_ki_einheiten", text: "Kostenfreie KI-Einheiten", credits: ov.kostenfreieKiEinheiten, betrag: 0, kostenlosDurchOverride: true });
  }
  if (creditPakete) posten.push({ art: "creditZusatzpaket", text: "Zusatzcredits", menge: creditPakete, einzel: v.creditZusatzpaket.preis,
    credits: creditPakete * v.creditZusatzpaket.credits, betrag: runde(creditPakete * v.creditZusatzpaket.preis) });
  if (nachbuchungenEingabe.length) {
    const katalog = Array.isArray(v.creditNachbuchungen) ? v.creditNachbuchungen : [];
    const ovNbPreise = ov && ov.kiNachbuchungPreise && typeof ov.kiNachbuchungPreise === "object" && !Array.isArray(ov.kiNachbuchungPreise)
      ? ov.kiNachbuchungPreise
      : null;
    for (const nb of nachbuchungenEingabe) {
      if (!nb || typeof nb !== "object") continue;
      const eintrag = katalog.find((x) => x.id === nb.id);
      if (!eintrag) throw new Error(`Unbekannte KI-Nachbuchung: ${String(nb.id)}`);
      const menge = Math.max(0, Math.round(Number(nb.menge) || 0));
      if (!menge) continue;
      const einzelPreis = ovNbPreise && Object.hasOwn(ovNbPreise, eintrag.id)
        && typeof ovNbPreise[eintrag.id] === "number" && Number.isFinite(ovNbPreise[eintrag.id]) && ovNbPreise[eintrag.id] >= 0
        ? ovNbPreise[eintrag.id]
        : eintrag.preis;
      posten.push({
        art: "creditNachbuchung",
        id: eintrag.id,
        text: `KI-Nachbuchung ${eintrag.einheiten} Einheiten`,
        menge,
        einzel: einzelPreis,
        credits: menge * eintrag.credits,
        betrag: runde(menge * einzelPreis),
      });
    }
  }
  if (Array.isArray(e.einmalig)) {
    const ovEinr = ov && typeof ov.einrichtungsgebuehr === "number" && Number.isFinite(ov.einrichtungsgebuehr) && ov.einrichtungsgebuehr >= 0
      ? runde(ov.einrichtungsgebuehr)
      : null;
    const ovMigr = ov && typeof ov.migrationskosten === "number" && Number.isFinite(ov.migrationskosten) && ov.migrationskosten >= 0
      ? runde(ov.migrationskosten)
      : null;
    const ovStd = ov && ov.stundensaetze && typeof ov.stundensaetze === "object" && !Array.isArray(ov.stundensaetze)
      ? ov.stundensaetze
      : null;
    for (const ein of e.einmalig) {
      if (!ein || typeof ein !== "object" || typeof ein.betrag !== "number" || !Number.isFinite(ein.betrag) || ein.betrag < 0) continue;
      const art = ["einrichtung", "migration", "services"].includes(ein.art) ? ein.art : "services";
      let effBetrag = runde(ein.betrag);
      if (art === "einrichtung" && ovEinr !== null) {
        effBetrag = ovEinr;
      } else if (art === "migration" && ovMigr !== null) {
        effBetrag = ovMigr;
      } else if (art === "services" && ovStd && ein.id && Object.hasOwn(ovStd, ein.id)
        && typeof ovStd[ein.id] === "number" && Number.isFinite(ovStd[ein.id]) && ovStd[ein.id] >= 0) {
        const menge = typeof ein.menge === "number" && Number.isFinite(ein.menge) && ein.menge > 0 ? ein.menge : 1;
        effBetrag = runde(ovStd[ein.id] * menge);
      }
      posten.push({ art, id: ein.id || art, text: ein.text || art, betrag: effBetrag, einmalig: true });
    }
  }
  if (ov && Array.isArray(ov.wiederkehrendeLeistungen) && ov.wiederkehrendeLeistungen.length) {
    for (const pos of ov.wiederkehrendeLeistungen) {
      if (!pos || typeof pos !== "object" || typeof pos.betrag !== "number" || !Number.isFinite(pos.betrag) || pos.betrag < 0) continue;
      if (pos.id && posten.some((p) => p.id === pos.id)) continue;
      const menge = typeof pos.menge === "number" && Number.isFinite(pos.menge) && pos.menge > 0 ? pos.menge : 1;
      posten.push({
        art: "sonderposition",
        ...(pos.id ? { id: pos.id } : {}),
        text: pos.text || "Sonderleistung",
        menge,
        einzel: runde(pos.betrag),
        betrag: runde(pos.betrag * menge),
      });
    }
  }
  if (e.einmaligeOverrideEinbeziehen === true && ov && Array.isArray(ov.einmaligeLeistungen) && ov.einmaligeLeistungen.length) {
    for (const pos of ov.einmaligeLeistungen) {
      if (!pos || typeof pos !== "object" || typeof pos.betrag !== "number" || !Number.isFinite(pos.betrag) || pos.betrag < 0) continue;
      if (pos.id && posten.some((p) => p.id === pos.id)) continue;
      const menge = typeof pos.menge === "number" && Number.isFinite(pos.menge) && pos.menge > 0 ? pos.menge : 1;
      posten.push({
        art: "services",
        ...(pos.id ? { id: pos.id } : {}),
        text: pos.text || "Einmalige Sonderleistung",
        menge,
        einzel: runde(pos.betrag),
        betrag: runde(pos.betrag * menge),
        einmalig: true,
      });
    }
  }

  /* Kostenlose Einzelleistungen über serverseitiges Override (§ 25 / Fall #42). */
  if (ov && Array.isArray(ov.kostenloseLeistungen) && ov.kostenloseLeistungen.length) {
    const freiMenge = new Set(ov.kostenloseLeistungen.filter((x) => typeof x === "string"));
    for (const p of posten) {
      if (freiMenge.has(p.art) || (p.id && freiMenge.has(p.id))) {
        p.listenBetrag = p.betrag;
        p.betrag = 0;
        p.kostenlosDurchOverride = true;
      }
    }
  }

  /* § 11 D-07: Testphase (30 Tage regulär nur Grundtarif) & Pilotfreiphase (60 Tage komplett inkl. Paketen + regulärem
     KI-Kontingent, ohne automatische Umwandlung). Historische Preisversionen (<= 2026-12-19) bleiben 100 % unverändert! */
  const hatTestphaseEingabe = Boolean(e.testphase && typeof e.testphase === "object" && !Array.isArray(e.testphase));
  const tpModus = !istHistorischePreisversion(v.id) && (hatTestphaseEingabe || e.testbetrieb === true);
  let tpErgebnis = null;
  let ausdruecklicheUmwandlung = false;
  if (tpModus) {
    const tpEingabe = hatTestphaseEingabe
      ? { ...e.testphase, stichtag: e.testphase.stichtag ?? e.stichtag }
      : (e.istPilot === true
        ? {
            istPilot: true,
            ...(Number.isInteger(e.testphaseTag) ? { tagNr: e.testphaseTag } : {}),
            ...(e.testphaseStartDatum !== undefined ? { startDatum: e.testphaseStartDatum } : {}),
            ...(e.stichtag !== undefined ? { stichtag: e.stichtag } : {}),
          }
        : {
            /* C08c fail-closed: Ohne Tag (`testphaseTag`) oder Start-/Stichtag gibt es KEINE Gratisphase (früher stillschweigend Tag 1). */
            istPilot: false,
            ...(Number.isInteger(e.testphaseTag) ? { tagNr: e.testphaseTag } : {}),
            ...(e.testphaseStartDatum !== undefined ? { startDatum: e.testphaseStartDatum } : {}),
            ...(e.stichtag !== undefined ? { stichtag: e.stichtag } : {}),
          });
    tpErgebnis = testphaseZustand(tpEingabe);
    ausdruecklicheUmwandlung = Boolean(
      (hatTestphaseEingabe && e.testphase.ausdruecklicheUmwandlung === true)
      || e.ausdruecklicheUmwandlung === true,
    );
    const istPilotModus = tpErgebnis.regel.modus === "pilot";
    const freiArten = istPilotModus ? PILOT_TESTPHASE_FREI_ARTEN : REGULAER_TESTPHASE_FREI_ARTEN;
    if (tpErgebnis.aktiv) {
      for (const p of posten) {
        if (freiArten.has(p.art)) {
          if (p.betrag > 0) {
            p.listenBetrag = p.listenBetrag ?? p.betrag;
            p.betrag = 0;
          }
          p.kostenlosDurchTestphase = tpErgebnis.regel.modus;
        }
      }
    } else if (tpErgebnis.abgelaufen && !ausdruecklicheUmwandlung) {
      const hinweis = istPilotModus
        ? "Pilotfreiphase nach 60 Tagen beendet — keine automatische kostenpflichtige Umwandlung."
        : "Reguläre Testphase nach 30 Tagen beendet — keine automatische kostenpflichtige Umwandlung.";
      for (const p of posten) {
        if (freiArten.has(p.art)) {
          if (p.betrag > 0) {
            p.listenBetrag = p.listenBetrag ?? p.betrag;
            p.betrag = 0;
          }
          p.nichtAutomatischUmgewandelt = true;
          p.testphaseHinweis = hinweis;
        }
      }
    }
  }

  const zwischensummeCent = posten.reduce((a, p) => a + zuCent(p.betrag), 0);
  const zwischensumme = zwischensummeCent / 100;

  /* Rabatte (P-6, Beschluss 11.12.2026 Nr. 58/59, PREISARCHITEKTUR 2027 § 23, EX-01 24.12.2026):
     Standardrabatte (Jahresvorauszahlung vs. Pilot) bleiben strikt nicht kumulativ (höchster Einzelsatz).
     NUR bei explizitem Zusatzrabatt mit festem Enddatum (gueltigBis/rabattGueltigBis) auf Versionen >= 2026-12-21
     wird multiplikativ-centgenau kaskadiert (keine Addition der Prozentpunkte; keine automatische Weiterbuchung). */
  const kandidaten = rabattKandidaten(v, e, ov).sort((a, b) => b.prozent - a.prozent);
  const basisCent = posten.filter((p) => rabattfaehig(v, p.art)).reduce((a, p) => a + zuCent(p.betrag), 0);
  const basis = basisCent / 100;
  let zusatzAktiv = null;
  if (!istHistorischePreisversion(v.id)) {
    const stich = datumGueltig(e.stichtag) ? e.stichtag : null;
    const ovZus = ov && typeof ov.zusatzrabattProzent === "number" && Number.isFinite(ov.zusatzrabattProzent)
      && ov.zusatzrabattProzent > 0 && ov.zusatzrabattProzent <= 100
      ? ov.zusatzrabattProzent
      : null;
    if (ovZus !== null) {
      const hatEigenesEnde = ov.zusatzrabattGueltigBis !== undefined && ov.zusatzrabattGueltigBis !== null;
      const ovEnd = hatEigenesEnde
        ? (datumGueltig(ov.zusatzrabattGueltigBis) ? ov.zusatzrabattGueltigBis : null)
        : (datumGueltig(ov.rabattGueltigBis) ? ov.rabattGueltigBis : (datumGueltig(ov.gueltigBis) ? ov.gueltigBis : null));
      const ovStart = datumGueltig(ov.gueltigAb) ? ov.gueltigAb : null;
      const fensterOk = hatEigenesEnde ? true : overrideRabattImZeitraum(ov, stich);
      if (ovEnd && stich && (!ovStart || (ovEnd >= ovStart && stich >= ovStart)) && stich <= ovEnd && fensterOk) {
        zusatzAktiv = {
          prozent: Math.min(100, runde(ovZus)),
          gueltigBis: ovEnd,
          ablaufHinweisTage: Number.isInteger(ov.ablaufHinweisTage) && ov.ablaufHinweisTage >= 0
            ? ov.ablaufHinweisTage
            : RABATT_ABLAUF_HINWEIS_TAGE,
        };
      }
    } else if (e.zusatzrabatt && typeof e.zusatzrabatt === "object" && !Array.isArray(e.zusatzrabatt)) {
      const zp = Number(e.zusatzrabatt.prozent);
      const zEnd = datumGueltig(e.zusatzrabatt.gueltigBis) ? e.zusatzrabatt.gueltigBis : null;
      const zStart = e.zusatzrabatt.gueltigAb === undefined || e.zusatzrabatt.gueltigAb === null
        ? null
        : (datumGueltig(e.zusatzrabatt.gueltigAb) ? e.zusatzrabatt.gueltigAb : false);
      if (Number.isFinite(zp) && zp > 0 && zp <= 100 && zEnd && zStart !== false && stich && (!zStart || (zEnd >= zStart && stich >= zStart)) && stich <= zEnd) {
        zusatzAktiv = {
          prozent: Math.min(100, runde(zp)),
          gueltigBis: zEnd,
          ablaufHinweisTage: Number.isInteger(e.zusatzrabatt.ablaufHinweisTage) && e.zusatzrabatt.ablaufHinweisTage >= 0
            ? e.zusatzrabatt.ablaufHinweisTage
            : RABATT_ABLAUF_HINWEIS_TAGE,
        };
      }
    }
  }
  let rabattCent;
  let rabatt;
  if (zusatzAktiv) {
    const basisRabatt = kandidaten.length ? kandidaten[0] : null;
    const prozente = basisRabatt && basisRabatt.prozent > 0
      ? [basisRabatt.prozent, zusatzAktiv.prozent]
      : [zusatzAktiv.prozent];
    const kaskade = prozentKaskadeCent(basisCent, prozente);
    rabattCent = kaskade.rabattCent;
    const effProzent = basisCent > 0 ? Math.round((rabattCent * 10_000) / basisCent) / 100 : 0;
    rabatt = {
      ...(basisRabatt ? basisRabatt : { art: "zusatzrabatt" }),
      prozent: effProzent,
      basis,
      betrag: rabattCent / 100,
      ...(basisRabatt && basisRabatt.prozent > 0 ? { kaskade: true, basisProzent: basisRabatt.prozent } : {}),
      zusatzrabattProzent: zusatzAktiv.prozent,
      schritte: kaskade.schritte,
      gueltigBis: zusatzAktiv.gueltigBis,
      ablaufHinweisTage: zusatzAktiv.ablaufHinweisTage,
      automatischeWeiterbuchung: false,
    };
  } else {
    rabattCent = kandidaten.length ? prozentKaskadeCent(basisCent, [kandidaten[0].prozent]).rabattCent : 0;
    rabatt = kandidaten.length ? { ...kandidaten[0], basis, betrag: rabattCent / 100 } : null;
  }

  const zuschlagspflichtig = posten.filter((p) => p.art === "standort" && p.betrag > 0).length;
  const gesamtMA = e.aktiveMitarbeiter !== undefined && e.aktiveMitarbeiter !== null
    ? Math.max(0, Math.round(Number(e.aktiveMitarbeiter) || 0))
    : sortiert.reduce((a, n) => a + n, 0);
  const ueberPlaner = typeof v.individuellAb.planer === "number" && gezaehltePlaner >= v.individuellAb.planer;
  const ueberStandorte = typeof v.individuellAb.standorte === "number"
    ? anzahlStandorte >= v.individuellAb.standorte
    : (typeof v.individuellAb.zuschlagspflichtigeStandorte === "number" && zuschlagspflichtig >= v.individuellAb.zuschlagspflichtigeStandorte);
  const ueberMA = typeof v.individuellAb.aktiveMitarbeiter === "number" && gesamtMA >= v.individuellAb.aktiveMitarbeiter;
  const bestandsschutzAktiv = e.bestandsschutz === true
    && typeof t.wachstumsschutzMaxMitarbeiter === "number"
    && gesamtMA <= t.wachstumsschutzMaxMitarbeiter;
  const individuellesAngebot = t.id === "individual" || (!bestandsschutzAktiv && (ueberPlaner || ueberStandorte || ueberMA));

  /* Nicht rabattfähige Posten (Intelligence, Zusatzcredits, Nachbuchungen, Einmaliges): bleiben auch neben einem Sonderpreis bestehen (Beschluss Nr. 56/60). */
  const festbetragCent = posten.filter((p) => !rabattfaehig(v, p.art)).reduce((a, p) => a + zuCent(p.betrag), 0);
  const festbetrag = festbetragCent / 100;
  const festpreisGesetzt = Boolean(ov && typeof ov.festpreis === "number" && Number.isFinite(ov.festpreis) && ov.festpreis >= 0);
  const kostenlosesKonto = Boolean(ov && ov.kostenlosesKonto === true);
  /* EX-02 Option C (24.12.2026): beide Freimonat-Varianten explizit unterstützt; doppelte Vergünstigung technisch ausgeschlossen.
     Standard ("preisreduzierung"): im vereinbarten Freimonat (`istFreimonat === true` oder `1 <= vertragsmonat <= freimonate`)
     ist der Monatsbetrag 0 € bei unveränderter Laufzeit (C08e / p27-5).
     "laufzeitverlaengerung": reguläre bezahlte Monate bleiben voll berechnet; erst die Verlängerungsmonate nach der
     bezahlten Vertragslaufzeit sind 0 € (`bezahlteMonate < vertragsmonat <= bezahlteMonate + freimonate` oder
     `istVerlaengerungsFreimonat === true`). */
  const ovFmAnzahl = ov && typeof ov.freimonate === "number" && Number.isInteger(ov.freimonate) && ov.freimonate > 0
    ? ov.freimonate
    : 0;
  const rohFmVariante = ov && ov.freimonateVariante !== undefined && ov.freimonateVariante !== null && ov.freimonateVariante !== ""
    ? ov.freimonateVariante
    : "preisreduzierung";
  if (!FREIMONATE_VARIANTEN.includes(rohFmVariante)) {
    throw new Error(`Ungültige freimonateVariante: ${String(rohFmVariante)}`);
  }
  const laufzeitMatch = ov && typeof ov.vertragslaufzeit === "string" ? /^(\d+)\s*Monate?$/i.exec(ov.vertragslaufzeit.trim()) : null;
  const bezahlteMonate = Number.isInteger(e.bezahlteMonate) && e.bezahlteMonate >= 1
    ? e.bezahlteMonate
    : (laufzeitMatch && Number(laufzeitMatch[1]) >= 1 ? Number(laufzeitMatch[1]) : null);
  if (ovFmAnzahl > 0 && rohFmVariante === "laufzeitverlaengerung" && e.istFreimonat === true) {
    throw new Error("Doppelte Vergünstigung ausgeschlossen: istFreimonat darf bei freimonateVariante 'laufzeitverlaengerung' nicht gesetzt werden.");
  }
  if (ovFmAnzahl > 0 && rohFmVariante === "preisreduzierung" && e.istVerlaengerungsFreimonat === true) {
    throw new Error("Doppelte Vergünstigung ausgeschlossen: istVerlaengerungsFreimonat darf bei freimonateVariante 'preisreduzierung' nicht gesetzt werden.");
  }
  const freimonatAngewendet = Boolean(
    ovFmAnzahl > 0 && (
      rohFmVariante === "laufzeitverlaengerung"
        ? (
            e.istVerlaengerungsFreimonat === true
            || (bezahlteMonate !== null && Number.isInteger(e.vertragsmonat)
              && e.vertragsmonat > bezahlteMonate && e.vertragsmonat <= bezahlteMonate + ovFmAnzahl)
          )
        : (e.istFreimonat === true || (Number.isInteger(e.vertragsmonat) && e.vertragsmonat >= 1 && e.vertragsmonat <= ovFmAnzahl))
    ),
  );
  const leistungszeitraumMonate = ovFmAnzahl > 0 && bezahlteMonate !== null
    ? (rohFmVariante === "laufzeitverlaengerung" ? bezahlteMonate + ovFmAnzahl : bezahlteMonate)
    : null;
  const tpSchuetztPreis = Boolean(tpErgebnis && (tpErgebnis.aktiv || (tpErgebnis.abgelaufen && !ausdruecklicheUmwandlung)));
  let gesamtCent = Math.max(0, zwischensummeCent - rabattCent);
  if ((!tpModus && e.testbetrieb) || kostenlosesKonto || freimonatAngewendet) gesamtCent = 0;
  else if (festpreisGesetzt && !tpSchuetztPreis) gesamtCent = zuCent(ov.festpreis) + festbetragCent;
  const gesamt = gesamtCent / 100;
  const separatePostenBetrag = tpErgebnis
    ? posten.filter((p) => TESTPHASE_SEPARAT_ARTEN.has(p.art) && p.betrag > 0).reduce((a, p) => a + zuCent(p.betrag), 0) / 100
    : 0;
  return {
    version: v.id,
    tarif: t.id,
    posten,
    zwischensumme,
    rabatt,
    festbetrag,
    gesamt,
    individuellesAngebot,
    testbetrieb: tpErgebnis ? tpErgebnis.aktiv : !!e.testbetrieb,
    ...(tpErgebnis ? {
      testphase: {
        ...tpErgebnis.regel,
        tagNr: tpErgebnis.tagNr,
        aktiv: tpErgebnis.aktiv,
        abgelaufen: tpErgebnis.abgelaufen,
        restTage: tpErgebnis.restTage,
        status: ausdruecklicheUmwandlung && tpErgebnis.abgelaufen
          ? "umgewandelt"
          : (tpErgebnis.aktiv ? "aktiv" : (tpErgebnis.abgelaufen ? "klaerung_erforderlich" : "inaktiv")),
        unbegrenzteKiNutzung: false,
        separatePostenBetrag,
      },
    } : {}),
    ...(festpreisGesetzt && !tpSchuetztPreis ? { festpreisAngewendet: true } : {}),
    ...(kostenlosesKonto ? { kostenlosesKonto: true } : {}),
    ...(freimonatAngewendet ? { freimonatAngewendet: true } : {}),
    ...(ov && typeof ov.freimonate === "number" ? { freimonate: ov.freimonate } : {}),
    ...(ovFmAnzahl > 0 ? { freimonateVariante: rohFmVariante } : {}),
    ...(leistungszeitraumMonate !== null ? { leistungszeitraumMonate } : {}),
    ...(ovIgnoriert ? { overrideIgnoriert: true } : {}),
    ...(ov && typeof ov.maxMitarbeiter === "number" ? { effektiveMaxMitarbeiter: ov.maxMitarbeiter } : {}),
  };
}

/**
 * Die Rabatteingaben eines Betriebs für einen Rechnungsmonat (JJJJ-MM) aus seiner Preisgestaltung (nur der Betreiber
 * schreibt sie): `preisgestaltung.jahresvorauszahlung = { ab: "JJJJ-MM-TT" }` — Jahresrabatt in den zwölf Monaten ab dem
 * Beginnmonat, danach gilt der reguläre Monatspreis (Beschluss Nr. 66, keine automatische erneute Jahresbindung);
 * `preisgestaltung.pilotrabatt = { nummer, seit }` — Nummer des Pilotunternehmens (1–10) und Beginn der Vertragsmonate nach
 * den kostenlosen Pilottagen. Unlesbares oder fehlendes ergibt keinen Rabatt (fail-closed). Der Rabatt selbst, sein
 * Zeitfenster und die Nicht-Kombination entscheidet preisRechnen.
 * @param {string} versionId @param {any} m Betrieb @param {string} monat JJJJ-MM
 * @returns {{ zahlweise?: "jahr", pilotrabatt?: { seit: string, nummer: number }, stichtag: string }}
 */
export function rabattEingaben(versionId, m, monat) {
  const v = preisversion(versionId);
  const pg = m && typeof m === "object" && m.preisgestaltung && typeof m.preisgestaltung === "object" ? m.preisgestaltung : {};
  const aus = { stichtag: `${monat}-01` };
  const j = pg.jahresvorauszahlung;
  if (j && typeof j === "object" && datumGueltig(j.ab) && MONAT.test(monat)) {
    const ab = j.ab.slice(0, 7);
    if (monat >= ab && monat < monatPlus(ab, v.rabatte.jahresMonate || 12)) aus.zahlweise = "jahr";
  }
  const p = pg.pilotrabatt;
  if (p && typeof p === "object" && typeof p.seit === "string" && Number.isInteger(p.nummer)) aus.pilotrabatt = { seit: p.seit, nummer: p.nummer };
  return aus;
}

/** Erster Vertragstag nach den kostenlosen Pilottagen (Beschluss Nr. 58: 60 Tage), `pilotBeginn` JJJJ-MM-TT; sonst null. */
export function pilotVertragsbeginn(versionId, pilotBeginn) {
  const tage = preisversion(versionId).rabatte.pilot && preisversion(versionId).rabatte.pilot.kostenloseTage;
  if (!tage || !datumGueltig(pilotBeginn)) return null;
  const d = new Date(`${pilotBeginn}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
}

/**
 * Leitet den kostenlosen 60-Tage-Pilotzeitraum und den Folgerabatt-Anspruch ausschließlich aus dem
 * einmalig gesetzten `preisgestaltung.pilot.seit` ab (ID 63, BE-22..25, BE-29).
 * Keine Zahlungsdatenpflicht, keine automatische Umwandlung, keine doppelte Rabattierung.
 * @param {string} versionId @param {any} m Betrieb @param {string} monat JJJJ-MM
 */
export function pilotFolgerabattAusPilot(versionId, m, monat) {
  const v = preisversion(versionId);
  const pg = m && typeof m === "object" && m.preisgestaltung && typeof m.preisgestaltung === "object"
    ? m.preisgestaltung : {};
  const pilot = pg.pilot && typeof pg.pilot === "object" ? pg.pilot : null;
  const pilotSeit = pilot && datumGueltig(pilot.seit) ? pilot.seit : null;
  if (!pilotSeit) return null;
  const vertragsbeginn = pilotVertragsbeginn(versionId, pilotSeit);
  if (!vertragsbeginn) return null;
  const pr = pg.pilotrabatt && typeof pg.pilotrabatt === "object" ? pg.pilotrabatt : null;
  const pilotNummer = pr && pilotrabattZulaessig(pr.nummer, v) ? pr.nummer : null;
  const rabatte = rabattEingaben(versionId, m, monat);
  return {
    pilotSeit,
    vertragsbeginn,
    pilotNummer,
    zahlungsdatenPflicht: false,
    automatischeUmwandlung: false,
    doppelteRabattierung: false,
    rabatte,
  };
}

/* --------------------------------------------------------------------------
   TARIFZUORDNUNG DER FUNKTIONEN (Beschluss 11.12.2026 Nr. 55): Mindesttarif je Funktion, versioniert. `tarifHatFunktion`
   ist die serverseitig nutzbare Prüfung; ob ein Schreibweg sie anwendet, entscheidet der jeweilige Weg (heute sperrt
   keiner nach Tarif — docs/acc45/TARIFZUORDNUNG-VORSCHLAG.md). Unbekannt (Tarif, Version, Funktion) → false (fail-closed).
   -------------------------------------------------------------------------- */
/** @param {string} versionId @param {string} tarifId @param {string} nr Funktionsnummer aus docs/kennzahlen/funktionen.json */
export function tarifHatFunktion(versionId, tarifId, nr) {
  const v = preisversion(versionId);
  if (typeof nr !== "string" || !nr || PROTOTYP_SCHLUESSEL.has(nr) || !tarifVon(v, tarifId)) return false;
  const ab2027 = istVersionAb2027(versionId, v);
  const ist = TARIF_RANG_VOLL.indexOf(tarifId);
  if (ist < 0) return false;
  const explizit = v.funktionen && typeof v.funktionen === "object" ? v.funktionen : null;
  if (!ab2027) {
    const zuordnung = explizit || FUNKTIONEN_BIS_1203;
    if (!Object.hasOwn(zuordnung, nr)) return false;
    const soll = TARIF_RANG_VOLL.indexOf(zuordnung[nr]);
    return soll >= 0 && ist >= soll;
  }
  let sollTarif = null;
  if (explizit && Object.hasOwn(explizit, nr)) {
    sollTarif = explizit[nr];
  } else {
    const aliasNr = Object.hasOwn(FUNKTIONS_NR_ALIAS, nr) ? FUNKTIONS_NR_ALIAS[nr] : null;
    if (aliasNr && explizit && Object.hasOwn(explizit, aliasNr)) {
      sollTarif = explizit[aliasNr];
    } else if (Object.hasOwn(FUNKTIONEN_2027_MINDESTTARIF, nr)) {
      sollTarif = FUNKTIONEN_2027_MINDESTTARIF[nr];
    } else if (aliasNr && Object.hasOwn(FUNKTIONEN_2027_MINDESTTARIF, aliasNr)) {
      sollTarif = FUNKTIONEN_2027_MINDESTTARIF[aliasNr];
    }
  }
  if (typeof sollTarif !== "string") return false;
  const soll = TARIF_RANG_VOLL.indexOf(sollTarif);
  return soll >= 0 && ist >= soll;
}

/**
 * Modulbezogene Funktionsberechtigung (§ 13):
 * Erlaubt eine Funktion, wenn:
 *   (a) gesetzlich zwingende Sicherheits-/Besetzungsprüfung (tarifunabhängig),
 *   (b) der Tarif der Version sie umfasst, ODER
 *   (c) ein gebuchtes, wirksames Branchenpaket sie in PAKET_BENOETIGTE_FUNKTIONEN benötigt.
 * Schaltet NIEMALS pauschal Business/Pro-Funktionen frei!
 * @param {string} versionId
 * @param {{ tarif?: string, pakete?: string[], preisgestaltung?: any }} betrieb
 * @param {string} funktionsNr
 * @param {{ stichtag?: string }} [opts]
 * @returns {boolean}
 */
/** Bidirektionale Alias-Kündigungsprüfung (z. B. pflegeeinrichtungen ↔ pflege, krankenhaus ↔ klinik). */
export function paketIstGekuendigt(betrieb, pid, vObj, stichtag) {
  const aliase = vObj && vObj.paketAliase && typeof vObj.paketAliase === "object" ? vObj.paketAliase : {};
  const kanonPid = kanonischesPaket(pid);
  const kandidaten = new Set([pid, kanonPid]);
  if (Object.hasOwn(aliase, pid) && typeof aliase[pid] === "string") {
    kandidaten.add(aliase[pid]);
    kandidaten.add(kanonischesPaket(aliase[pid]));
  }
  for (const [aliasKey, aliasVal] of Object.entries(aliase)) {
    if (PROTOTYP_SCHLUESSEL.has(aliasKey) || typeof aliasVal !== "string") continue;
    if (aliasVal === pid || aliasVal === kanonPid || kanonischesPaket(aliasVal) === kanonPid) {
      kandidaten.add(aliasKey);
    }
  }
  for (const k of kandidaten) {
    if (!PROTOTYP_SCHLUESSEL.has(k) && paketGekuendigtZum(betrieb, k, stichtag)) return true;
  }
  return false;
}

export function funktionErlaubtFuerBetrieb(versionId, betrieb, funktionsNr, opts = {}) {
  if (typeof funktionsNr !== "string" || !funktionsNr || PROTOTYP_SCHLUESSEL.has(funktionsNr)) return false;
  if (GESETZLICHE_PFLICHTFUNKTIONEN.has(funktionsNr)) return true;
  const v = preisversion(versionId);
  if (!betrieb || typeof betrieb !== "object" || typeof betrieb.tarif !== "string") return false;
  const neu = istVersionAb2027(versionId, v);
  const pruefTag = opts.stichtag || paketTag();

  if (!neu) {
    if (!tarifVon(v, betrieb.tarif)) return false;
    if (tarifHatFunktion(versionId, betrieb.tarif, funktionsNr)) return true;
    const paketeAlt = Array.isArray(betrieb.pakete) ? betrieb.pakete : [];
    for (const pid of paketeAlt) {
      if (typeof pid !== "string" || PROTOTYP_SCHLUESSEL.has(pid)) continue;
      if (!Object.hasOwn(v.pakete, pid)) continue;
      if (paketIstGekuendigt(betrieb, pid, v, pruefTag)) continue;
      if (Object.hasOwn(PAKET_BENOETIGTE_FUNKTIONEN, pid) && PAKET_BENOETIGTE_FUNKTIONEN[pid].includes(funktionsNr)) {
        return true;
      }
    }
    return false;
  }

  let effTarif = betrieb.tarif;
  if (Array.isArray(betrieb.tarifVerlauf) && betrieb.tarifVerlauf.length && datumGueltig(pruefTag)) {
    try {
      const tMonat = tarifImMonat(betrieb, pruefTag.slice(0, 7), pruefTag);
      if (typeof tMonat === "string") effTarif = tMonat;
    } catch { /* Rückfall auf betrieb.tarif */ }
  }
  if (!tarifVon(v, effTarif)) return false;
  if (tarifHatFunktion(versionId, effTarif, funktionsNr)) return true;

  const pakete = Array.isArray(betrieb.pakete) ? betrieb.pakete : [];
  const aliase = v.paketAliase && typeof v.paketAliase === "object" ? v.paketAliase : {};
  const enthaelt = v.paketEnthaelt && typeof v.paketEnthaelt === "object" ? v.paketEnthaelt : {};
  for (const pid of pakete) {
    if (typeof pid !== "string" || PROTOTYP_SCHLUESSEL.has(pid)) continue;
    const kanonPid = kanonischesPaket(pid);
    if (!Object.hasOwn(v.pakete, pid) && !Object.hasOwn(v.pakete, kanonPid)) continue;
    if (paketIstGekuendigt(betrieb, pid, v, pruefTag) || paketIstGekuendigt(betrieb, kanonPid, v, pruefTag)) continue;
    const aliasZiel = Object.hasOwn(aliase, pid) && typeof aliase[pid] === "string" && !PROTOTYP_SCHLUESSEL.has(aliase[pid])
      ? aliase[pid]
      : null;
    if (aliasZiel && (paketIstGekuendigt(betrieb, aliasZiel, v, pruefTag) || paketIstGekuendigt(betrieb, kanonischesPaket(aliasZiel), v, pruefTag))) {
      continue;
    }
    const kandidaten = new Set([pid, kanonPid]);
    if (aliasZiel) {
      kandidaten.add(aliasZiel);
      kandidaten.add(kanonischesPaket(aliasZiel));
    }
    const unter = Object.hasOwn(enthaelt, pid) && Array.isArray(enthaelt[pid])
      ? enthaelt[pid]
      : (Object.hasOwn(enthaelt, kanonPid) && Array.isArray(enthaelt[kanonPid]) ? enthaelt[kanonPid] : []);
    for (const u of unter) {
      if (typeof u === "string" && !PROTOTYP_SCHLUESSEL.has(u)) {
        kandidaten.add(u);
        kandidaten.add(kanonischesPaket(u));
      }
    }
    for (const k of kandidaten) {
      if (PROTOTYP_SCHLUESSEL.has(k) || paketIstGekuendigt(betrieb, k, v, pruefTag)) continue;
      if (Object.hasOwn(PAKET_BENOETIGTE_FUNKTIONEN, k) && PAKET_BENOETIGTE_FUNKTIONEN[k].includes(funktionsNr)) {
        return true;
      }
      if (Object.hasOwn(PAKET_MODUL_FUNKTIONEN, k) && PAKET_MODUL_FUNKTIONEN[k].includes(funktionsNr)) {
        return true;
      }
    }
  }
  return false;
}

/** Die Funktionen mit Mindesttarif einer Version (Kopie). */
export const funktionenDerVersion = (versionId) => ({ ...(preisversion(versionId).funktionen || FUNKTIONEN_BIS_1203) });

/* --------------------------------------------------------------------------
   STUFEN DER DARSTELLUNG (P-7): geplant, technisch verfügbar, freigegeben, buchbar — aus dem Paketzustand 1–5
   (server/lib/paketstand.mjs). Zustand 2 (technisch implementiert, nicht im Testbetrieb freischaltbar) ist für Kunden
   noch „geplant".
   -------------------------------------------------------------------------- */
export const PREISSTUFEN = Object.freeze(["geplant", "technisch verfügbar", "freigegeben", "buchbar"]);
export function preisstufe(zustand) {
  if (zustand >= 5) return "buchbar";
  if (zustand === 4) return "freigegeben";
  if (zustand === 3) return "technisch verfügbar";
  return "geplant";
}

/** Ab dieser Stufe zeigt die Website einen Betrag als Preis; darunter nur mit Stufenhinweis (Koordinator 03.12.2026). */
const ALS_PREIS = ["freigegeben", "buchbar"];
const STUFENHINWEIS = {
  "geplant": "Geplanter Preis — noch nicht freigegeben und nicht buchbar.",
  "technisch verfügbar": "Technisch verfügbar, Preis noch nicht freigegeben — nicht buchbar.",
  "freigegeben": "Preis freigegeben — noch nicht buchbar.",
};
const mitStufe = (stufe, inhalt) => ({ stufe, alsPreis: ALS_PREIS.includes(stufe),
  ...(STUFENHINWEIS[stufe] ? { hinweis: STUFENHINWEIS[stufe] } : {}), ...inhalt });
const stufeOder = (x) => (PREISSTUFEN.includes(x) ? x : "geplant");

/**
 * Heutiger Freigabestand der öffentlichen Preisanzeigen (Website und App-Rechner) — die eine zentrale Konstante
 * (Koordinator 03.12.2026): Die Preise der Version 2026-12-11 (Rabatte und Tarifzuordnung vom 11.12.2026 auf der Grundlage der Version 2026-12-03) sind umgesetzt, aber noch nicht rechtlich freigegeben
 * (Vertrag und AGB in der Rechtsprüfung) — „technisch verfügbar“, also mit Stufenhinweis und alsPreis false; das gilt für
 * Grundtarife, Zusatzplaner, Standortstaffel, Rabatte, Einrichtung und Testbetrieb. Intelligence und das Credit-
 * Zusatzpaket sind „geplant“ (W14 Info). Branchenpakete: Stufe aus paketZustand (server/lib/paketstand.mjs).
 * „freigegeben“ setzt erst der Betreiber nach der Rechtsprüfung — diese eine Zeile. Bestandskunden rechnen davon
 * unabhängig mit ihrer Vertragsversion.
 */
export const FREIGABE_STAND = Object.freeze({ grundtarife: "technisch verfügbar", intelligence: "geplant", creditZusatzpaket: "geplant" });

/**
 * Ableitung für die Website (W4): nur Daten, JSON-fest, aus der aktuellen Version; jeder Block trägt seine Stufe (W14 L-3),
 * `alsPreis` (erst ab „freigegeben") und darunter einen Stufenhinweis.
 * Grundtarife und alles Übrige bleiben „geplant", bis der Betreiber die Vertrags- und AGB-Texte freigibt
 * (`freigabe.grundtarife`); Intelligence und das Credit-Zusatzpaket haben eigene Stufen (`freigabe.intelligence`,
 * `freigabe.creditZusatzpaket`, Vorgabe „geplant"). Pakete: Stufe aus dem Paketzustand.
 * Interne Größen gehen nicht hinaus: API-Budget, Rabattauslegung (gilt), Zahl der Pilotplätze.
 * Leistungen je Tarif (Koordinator 03.12.): `{ text, inVorbereitung }` — beworben wird nur, was nach
 * docs/kennzahlen/funktionen.json nachgewiesen ist (server/lib/leistungen.mjs); die Paketzeile folgt dem Paketzustand.
 * @param {string | { grundtarife?: string, intelligence?: string, creditZusatzpaket?: string }} [freigabeOrVersion] Preisversion-ID oder FREIGABE_STAND
 * @param {((paketId: string) => number) | { grundtarife?: string, intelligence?: string, creditZusatzpaket?: string }} [maybeFreigabeOrZustand]
 * @param {(paketId: string) => number} [maybeZustand] Vorgabe: paketZustand (heutiger Paketstand)
 */
export function websitePreise(freigabeOrVersion = FREIGABE_STAND, maybeFreigabeOrZustand = undefined, maybeZustand = undefined) {
  const istVersionString = typeof freigabeOrVersion === "string";
  const versionId = istVersionString ? /** @type {string} */ (freigabeOrVersion) : /** @type {string} */ (AKTUELLE_PREISVERSION);
  const freigabe = istVersionString
    ? (maybeFreigabeOrZustand && typeof maybeFreigabeOrZustand === "object" ? maybeFreigabeOrZustand : FREIGABE_STAND)
    : (freigabeOrVersion && typeof freigabeOrVersion === "object" ? freigabeOrVersion : FREIGABE_STAND);
  const zustand = istVersionString
    ? (typeof maybeZustand === "function" ? maybeZustand : (id) => paketZustand(id))
    : (typeof maybeFreigabeOrZustand === "function" ? maybeFreigabeOrZustand : (id) => paketZustand(id));
  const v = preisversion(versionId);
  const stufe = stufeOder(freigabe.grundtarife);
  const block = (inhalt) => mitStufe(stufe, inhalt);

  const ist2027Schema = versionId === PREISVERSION_2027 || versionId === PREISVERSION_BE02
    || Boolean(v.paketKategorien && v.addons && Array.isArray(v.creditNachbuchungen) && Array.isArray(v.intelligenceWarnstufen));
  if (ist2027Schema) {
    const standardTarife = v.tarife
      .filter((t) => t.id !== "individual")
      .map((t) => ({
        id: t.id,
        name: t.name,
        grund: t.grund,
        grundCent: t.grundCent,
        maxMitarbeiter: t.maxMitarbeiter,
        wachstumsschutzToleranzProzent: t.wachstumsschutzToleranzProzent,
        wachstumsschutzMaxMitarbeiter: t.wachstumsschutzMaxMitarbeiter,
        planerInklusive: t.planerInklusive,
        standorteInklusive: t.standorteInklusive,
        kostenloseBetriebsleiter: t.kostenloseBetriebsleiter,
        paketeInklusive: t.paketeInklusive,
        standortuebergreifend: t.standortuebergreifend,
        testTage: t.testTage,
        wachstumsschutzTage: t.wachstumsschutzTage,
        selbsteinrichtungKostenlos: t.selbsteinrichtungKostenlos,
      }));
    const katMap = new Map();
    for (const pid of v.paketKategorien.standard.ids) katMap.set(pid, "standard");
    for (const pid of v.paketKategorien.professional.ids) katMap.set(pid, "professional");
    for (const pid of Object.keys(v.paketKategorien.specialized.preise)) katMap.set(pid, "specialized");
    return JSON.parse(JSON.stringify({
      version: v.id,
      gueltigAb: v.gueltigAb,
      tarife: block({ liste: standardTarife }),
      individual: {
        id: "individual",
        name: "Individual",
        grund: 1299,
        abPreis: true,
        aufAnfrage: true,
        text: "ab 1.299 €/Mon., Preis auf Anfrage",
      },
      leistungen: Object.fromEntries(standardTarife.map((t) => [
        t.id,
        tarifLeistungen(t.id, t.paketeInklusive, Object.keys(v.pakete).some((id) => zustand(id) >= 5), undefined, v.funktionen).map((z) => leistungFuerWebsite(z)),
      ])),
      pakete: {
        liste: Object.entries(v.pakete).map(([id, preis]) => {
          const kat = katMap.get(id) || (v.paketAliase && katMap.get(v.paketAliase[id])) || "standard";
          const aliasFuer = v.paketAliase && Object.hasOwn(v.paketAliase, id) ? v.paketAliase[id] : null;
          const aliasVon = v.paketAliase
            ? Object.entries(v.paketAliase).find(([, ziel]) => ziel === id)?.[0] || null
            : null;
          const effektivZustand = aliasVon ? Math.max(zustand(id), zustand(aliasVon)) : zustand(id);
          return mitStufe(preisstufe(effektivZustand), {
            id,
            preis,
            kategorie: kat,
            anrechnung: kat === "specialized" ? v.inklusivAnrechnung : null,
            enthaelt: v.paketEnthaelt[id] || [],
            ...(aliasFuer ? { aliasFuer } : {}),
            ...(aliasVon ? { aliasVon } : {}),
          });
        }),
      },
      zusatzPlaner: block({ preis: v.zusatzPlaner }),
      zusatzStandort: block({ preis: v.zusatzStandort }),
      zusatzBetriebsleiter: block({ preis: v.zusatzBetriebsleiter }),
      standortStaffel: block({ liste: v.standortStaffel }),
      addons: block({ ...v.addons }),
      support: block({ liste: v.support.map((s) => ({ id: s.id, name: s.name, preis: s.preis, reaktionsziel: s.reaktionsziel, aktiv: istPrioritySupportId(s.id) ? false : s.aktiv === true })) }),
      individuellAb: block({ ...v.individuellAb }),
      wachstumsschutz: block({ ...v.wachstumsschutz }),
      intelligence: mitStufe(stufeOder(freigabe.intelligence), {
        liste: v.intelligence.map((t) => ({
          id: t.id, name: t.name, ...(t.kurz ? { kurz: t.kurz } : {}), preis: t.preis,
          einheiten: t.einheiten ?? t.credits, credits: t.credits,
          ...(t.abPreis ? { abPreis: true } : {}),
          ...(t.aufAnfrage ? { aufAnfrage: true } : {}),
        })),
      }),
      creditZusatzpaket: mitStufe(stufeOder(freigabe.creditZusatzpaket), {
        ...(v.creditZusatzpaket.id ? { id: v.creditZusatzpaket.id } : {}),
        einheiten: v.creditZusatzpaket.einheiten,
        credits: v.creditZusatzpaket.credits,
        preis: v.creditZusatzpaket.preis,
      }),
      creditNachbuchungen: mitStufe(stufeOder(freigabe.creditZusatzpaket), {
        liste: v.creditNachbuchungen.map((n) => ({ id: n.id, einheiten: n.einheiten, credits: n.credits, preis: n.preis })),
      }),
      intelligenceWarnstufen: [...v.intelligenceWarnstufen],
      rabatte: block({
        jahresvorauszahlungProzent: v.rabatte.jahresvorauszahlungProzent,
        pilot: v.rabatte.pilot ? { prozent: v.rabatte.pilot.prozent, monate: v.rabatte.pilot.monate } : null,
        kumulierbar: v.rabatte.kumulierbar,
      }),
      einrichtung: block({ ...v.einrichtung }),
      services: block({ liste: v.services.map((s) => ({ ...s })) }),
      testbetrieb: block({ ...v.testbetrieb }),
    }));
  }

  return JSON.parse(JSON.stringify({
    version: v.id, gueltigAb: v.gueltigAb,
    tarife: block({ liste: v.tarife }),
    leistungen: Object.fromEntries(v.tarife.map((t) => [t.id,
      tarifLeistungen(t.id, t.paketeInklusive, Object.keys(v.pakete).some((id) => zustand(id) >= 5), undefined, v.funktionen).map((z) => leistungFuerWebsite(z))])),
    pakete: { liste: Object.entries(v.pakete).map(([id, preis]) => mitStufe(preisstufe(zustand(id)), { id, preis, enthaelt: v.paketEnthaelt[id] || [] })) },
    zusatzPlaner: block({ preis: v.zusatzPlaner }),
    standortStaffel: block({ liste: v.standortStaffel }),
    individuellAb: block({ ...v.individuellAb }),
    intelligence: mitStufe(stufeOder(freigabe.intelligence), { liste: v.intelligence.map((t) => ({ id: t.id, name: t.name, preis: t.preis, credits: t.credits })) }),
    creditZusatzpaket: mitStufe(stufeOder(freigabe.creditZusatzpaket), { credits: v.creditZusatzpaket.credits, preis: v.creditZusatzpaket.preis }),
    rabatte: block({ jahresvorauszahlungProzent: v.rabatte.jahresvorauszahlungProzent,
      pilot: v.rabatte.pilot ? { prozent: v.rabatte.pilot.prozent, monate: v.rabatte.pilot.monate } : null, kumulierbar: v.rabatte.kumulierbar }),
    einrichtung: block({ ...v.einrichtung }),
    testbetrieb: block({ ...v.testbetrieb }),
  }));
}

/* --------------------------------------------------------------------------
   AUTOMATISCHER TARIFWECHSEL-MOTOR (W62)

   Rein funktional, deterministisch, ohne globale Nebenwirkungen — die Zeit (`stichtag` JJJJ-MM-TT)
   wird immer explizit injiziert (kein versteckter Zugriff auf die Systemuhr).
   Wechsel wirken grundsätzlich zum 1. des Folgemonats (`wirksamAb`).
   -------------------------------------------------------------------------- */

const folgemonatErster = (stichtag) => {
  if (!datumGueltig(stichtag)) throw new Error(`Ungültiger Stichtag (JJJJ-MM-TT erwartet): ${String(stichtag)}`);
  return `${folgemonatVon(stichtag)}-01`;
};

const zahlNichtNegativGanz = (wert) => {
  if (wert === undefined || wert === null) return 0;
  const n = Number(wert);
  if (!Number.isFinite(n)) throw new Error(`Ungültige Kennzahl: ${String(wert)}`);
  return Math.max(0, Math.round(n));
};

/**
 * Vorschau für einen automatischen Tarifwechsel auf Basis der aktiven Mitarbeitenden und Standorte.
 * Rein funktional, deterministisch, Zeit injizierbar über `options.stichtag` (Pflicht, JJJJ-MM-TT).
 *
 * @param {{ tarif: string, preisversion?: string }} mandant
 * @param {{ aktiveMitarbeiter?: number, standorte?: number }} kennzahlen
 * @param {{ stichtag?: string, versionId?: string, proMaxMitarbeiter?: number|null }} [options]
 * @returns {{
 *   version: string,
 *   aktuellerTarif: string,
 *   zielTarif: string,
 *   wechselErforderlich: boolean,
 *   grund: "ma_grenze"|"standort_grenze"|"grosskundengrenze"|"rueckgang"|null,
 *   wirksamAb: string,
 *   monatlichePreisdifferenz: number|null,
 *   istGrosskunde: boolean,
 *   kennzahlen: { aktiveMitarbeiter: number, standorte: number },
 *   hinweis: string|null,
 * }}
 */
/**
 * Ermittelt den kleinsten passenden Tarif einer Preisversion anhand von Planern (zzgl. gezählter Betriebsleiter),
 * Standorten und aktiven Beschäftigten (inkl. standortbezogener Grenze `maxMitarbeiterProStandort` ab 2 Standorten).
 * @param {string} [versionId]
 * @param {{ planer?: number, betriebsleiter?: number, standorte?: number, standortPersonen?: number[], aktiveMitarbeiter?: number, bestandsschutz?: boolean }} [eingabe]
 */
export function passenderTarif(versionId = AKTUELLE_PREISVERSION, eingabe = {}) {
  const v = preisversion(versionId);
  const standortListe = Array.isArray(eingabe.standortPersonen)
    ? eingabe.standortPersonen.map((n) => Math.max(0, Math.round(Number(n) || 0)))
    : null;
  const anzahlStandorte = standortListe
    ? standortListe.length
    : Math.max(0, Math.round(Number(eingabe.standorte ?? 1) || 0));
  const gesamtMA = eingabe.aktiveMitarbeiter !== undefined && eingabe.aktiveMitarbeiter !== null
    ? Math.max(0, Math.round(Number(eingabe.aktiveMitarbeiter) || 0))
    : (standortListe ? standortListe.reduce((a, n) => a + n, 0) : 0);
  const maxEinzelStandort = standortListe && standortListe.length
    ? Math.max(...standortListe)
    : (anzahlStandorte > 0 ? Math.ceil(gesamtMA / anzahlStandorte) : 0);
  const planer = Math.max(0, Math.round(Number(eingabe.planer) || 0));
  const betriebsleiter = Math.max(0, Math.round(Number(eingabe.betriebsleiter) || 0));

  const zaehlPlanerFuer = (t) => planer + Math.max(0, betriebsleiter - (t && t.kostenloseBetriebsleiter ? t.kostenloseBetriebsleiter : 0));
  const hatTarifGrenzen = v.tarife.some((t) => typeof t.maxMitarbeiter === "number");

  if (!hatTarifGrenzen) {
    const t = v.tarife.find((x) => planer <= x.planerInklusive) || v.tarife[v.tarife.length - 1];
    const zuschlagspflichtig = standortListe ? Math.max(0, standortListe.length - t.standorteInklusive) : 0;
    const ind = planer >= v.individuellAb.planer || zuschlagspflichtig >= v.individuellAb.zuschlagspflichtigeStandorte;
    return { tarif: ind ? "individuell" : t.id, individuellesAngebot: ind, gezaehltePlaner: planer, anzahlStandorte, aktiveMitarbeiter: gesamtMA };
  }

  const refPlaner = zaehlPlanerFuer(v.tarife[v.tarife.length - 1]);
  const ueberPlaner = typeof v.individuellAb.planer === "number" && refPlaner >= v.individuellAb.planer;
  const ueberStandorte = typeof v.individuellAb.standorte === "number" && anzahlStandorte >= v.individuellAb.standorte;
  const ueberMA = typeof v.individuellAb.aktiveMitarbeiter === "number" && gesamtMA >= v.individuellAb.aktiveMitarbeiter;
  const ist2027 = versionId === PREISVERSION_2027 || v.tarife.some((t) => t.id === "individual");
  const maxBestandsschutzMA = v.tarife.reduce(
    (max, t) => (t.id !== "individual" && typeof t.wachstumsschutzMaxMitarbeiter === "number" ? Math.max(max, t.wachstumsschutzMaxMitarbeiter) : max),
    0,
  );
  const bestandsschutzAktiv = eingabe.bestandsschutz === true && maxBestandsschutzMA > 0 && gesamtMA <= maxBestandsschutzMA;
  if (!bestandsschutzAktiv && (ueberPlaner || ueberStandorte || ueberMA)) {
    return { tarif: ist2027 ? "individual" : "individuell", individuellesAngebot: true, gezaehltePlaner: refPlaner, anzahlStandorte, aktiveMitarbeiter: gesamtMA };
  }

  for (const t of v.tarife) {
    if (t.id === "individual") continue;
    const grenzeMA = eingabe.bestandsschutz === true && typeof t.wachstumsschutzMaxMitarbeiter === "number"
      ? t.wachstumsschutzMaxMitarbeiter
      : t.maxMitarbeiter;
    const maOk = grenzeMA === null || grenzeMA === undefined || gesamtMA <= grenzeMA;
    const standorteOk = typeof v.zusatzStandort === "number" || anzahlStandorte <= t.standorteInklusive;
    const jeStandortOk = !(anzahlStandorte >= 2 && typeof t.maxMitarbeiterProStandort === "number")
      || maxEinzelStandort <= t.maxMitarbeiterProStandort;
    if (maOk && standorteOk && jeStandortOk) {
      return { tarif: t.id, individuellesAngebot: false, gezaehltePlaner: zaehlPlanerFuer(t), anzahlStandorte, aktiveMitarbeiter: gesamtMA };
    }
  }
  return { tarif: ist2027 ? "individual" : "individuell", individuellesAngebot: true, gezaehltePlaner: refPlaner, anzahlStandorte, aktiveMitarbeiter: gesamtMA };
}

export function tarifWechselVorschau(mandant, kennzahlen, options = {}) {
  if (!mandant || typeof mandant !== "object") throw new Error("Mandant fehlt.");
  const wirksamAb = folgemonatErster(options && options.stichtag);
  const versionId = options && options.versionId !== undefined
    ? options.versionId
    : (versionGueltig(mandant.preisversion) ? mandant.preisversion : preisversionFuer(mandant));
  const v = preisversion(versionId);
  const aktuell = tarifVon(v, mandant.tarif);
  if (!aktuell) throw new Error(`Unbekannter Tarif in Version ${v.id}: ${String(mandant.tarif)}`);

  const standortListe = Array.isArray(kennzahlen && kennzahlen.standortPersonen)
    ? kennzahlen.standortPersonen.map((n) => zahlNichtNegativGanz(n))
    : null;
  const aktiveMitarbeiter = standortListe && (kennzahlen.aktiveMitarbeiter === undefined || kennzahlen.aktiveMitarbeiter === null)
    ? standortListe.reduce((a, n) => a + n, 0)
    : zahlNichtNegativGanz(kennzahlen && kennzahlen.aktiveMitarbeiter);
  const standorte = standortListe && (kennzahlen.standorte === undefined || kennzahlen.standorte === null)
    ? standortListe.length
    : zahlNichtNegativGanz(kennzahlen && kennzahlen.standorte);
  const maxEinzelStandort = standortListe && standortListe.length ? Math.max(...standortListe) : null;
  const proTarif = tarifVon(v, "pro");
  const enterprise = tarifVon(v, "enterprise");
  const proMaxMA = options && options.proMaxMitarbeiter !== undefined
    ? options.proMaxMitarbeiter
    : (proTarif && proTarif.maxMitarbeiter !== undefined ? proTarif.maxMitarbeiter : null);

  const maxMAVon = (t) => (t.id === "pro" ? proMaxMA : (t.maxMitarbeiter !== undefined ? t.maxMitarbeiter : null));
  const hatTarifGrenzen = v.tarife.some((t) => typeof t.maxMitarbeiter === "number")
    || typeof (options && options.proMaxMitarbeiter) === "number";
  if (!hatTarifGrenzen) {
    /* Bestandsschutz: Altversionen (z. B. 2026-12-11) rechnen Zusatzstandorte über standortStaffel ab
       und kennen keine harten MA-/Standort-Zwangsgrenzen in tarifWechselVorschau. */
    return {
      version: v.id,
      aktuellerTarif: aktuell.id,
      zielTarif: aktuell.id,
      wechselErforderlich: false,
      grund: null,
      wirksamAb,
      monatlichePreisdifferenz: 0,
      istGrosskunde: false,
      kennzahlen: { aktiveMitarbeiter, standorte },
      hinweis: null,
    };
  }
  const rangListe = TARIF_RANG_VOLL.filter((id) => id !== "individual" && !!tarifVon(v, id));
  const zusatzStandortAktiv = typeof v.zusatzStandort === "number";
  const passtIn = (t) => {
    const maxMA = maxMAVon(t);
    const maOk = maxMA === null || maxMA === undefined || aktiveMitarbeiter <= maxMA;
    const standorteOk = zusatzStandortAktiv || standorte <= t.standorteInklusive;
    const jeStandortOk = !(standorte >= 2 && typeof t.maxMitarbeiterProStandort === "number" && maxEinzelStandort !== null)
      || maxEinzelStandort <= t.maxMitarbeiterProStandort;
    return maOk && standorteOk && jeStandortOk;
  };
  const passtSicher = (t) => (t.id === "pro" && (proMaxMA === null || proMaxMA === undefined) ? false : passtIn(t));

  const hoechsterTarif = rangListe.length ? tarifVon(v, rangListe[rangListe.length - 1]) : enterprise;
  const maxGrenzeTarif = hoechsterTarif ? maxMAVon(hoechsterTarif) : null;
  const maxStandorteTarif = !zusatzStandortAktiv && hoechsterTarif ? hoechsterTarif.standorteInklusive : Infinity;
  const maUeberMax = maxGrenzeTarif !== null && maxGrenzeTarif !== undefined && aktiveMitarbeiter > maxGrenzeTarif;
  const standorteUeberMax = standorte > maxStandorteTarif;
  const istGrosskunde = aktuell.id !== "individual" && (maUeberMax || standorteUeberMax);

  const basisAntwort = {
    version: v.id,
    aktuellerTarif: aktuell.id,
    wirksamAb,
    istGrosskunde,
    kennzahlen: { aktiveMitarbeiter, standorte },
  };

  if (istGrosskunde) {
    const gruende = [];
    if (maUeberMax) gruende.push(`${aktiveMitarbeiter} aktive Mitarbeitende (Grenze ${maxGrenzeTarif})`);
    if (standorteUeberMax) gruende.push(`${standorte} Standorte (Grenze ${maxStandorteTarif})`);
    return {
      ...basisAntwort,
      zielTarif: "grosskunde",
      wechselErforderlich: true,
      grund: "grosskundengrenze",
      monatlichePreisdifferenz: null,
      hinweis: `Großkundengrenze überschritten (${gruende.join(", ")}). Ab ${wirksamAb} ist ein individuelles Angebot erforderlich.`,
    };
  }

  const aktuellerRang = rangListe.indexOf(aktuell.id);
  if (aktuellerRang >= 0 && !passtIn(aktuell)) {
    const maxMA = maxMAVon(aktuell);
    const maUeber = maxMA !== null && maxMA !== undefined && aktiveMitarbeiter > maxMA;
    const standorteUeber = !zusatzStandortAktiv && standorte > aktuell.standorteInklusive;
    const jeStandortUeber = standorte >= 2 && typeof aktuell.maxMitarbeiterProStandort === "number"
      && maxEinzelStandort !== null && maxEinzelStandort > aktuell.maxMitarbeiterProStandort;
    const grund = standorteUeber && !maUeber && !jeStandortUeber ? "standort_grenze" : "ma_grenze";
    const ziel = rangListe
      .slice(aktuellerRang + 1)
      .map((id) => tarifVon(v, id))
      .find((t) => t && passtIn(t)) || hoechsterTarif;
    const diff = runde(ziel.grund - aktuell.grund);
    const ursache = grund === "standort_grenze"
      ? `${standorte} Standorte überschreiten die Grenze von ${aktuell.standorteInklusive}`
      : jeStandortUeber && !maUeber
        ? `${maxEinzelStandort} aktive Mitarbeitende an einem Standort überschreiten die Grenze von ${aktuell.maxMitarbeiterProStandort} je Standort`
        : `${aktiveMitarbeiter} aktive Mitarbeitende überschreiten die Grenze von ${maxMA}`;
    return {
      ...basisAntwort,
      zielTarif: ziel.id,
      wechselErforderlich: true,
      grund,
      monatlichePreisdifferenz: diff,
      hinweis: `${ursache} im Tarif ${aktuell.name}. Hochstufung auf ${ziel.name} zum ${wirksamAb} (${diff >= 0 ? "+" : ""}${diff} € netto/Monat).`,
    };
  }

  const niedriger = rangListe
    .slice(0, Math.max(0, aktuellerRang))
    .map((id) => tarifVon(v, id))
    .find((t) => t && passtSicher(t));
  if (niedriger) {
    const diff = runde(niedriger.grund - aktuell.grund);
    return {
      ...basisAntwort,
      zielTarif: niedriger.id,
      wechselErforderlich: false,
      grund: "rueckgang",
      monatlichePreisdifferenz: diff,
      hinweis: `Nutzung liegt unter der Grenze von ${niedriger.name} (${aktiveMitarbeiter} MA, ${standorte} Standorte). Rückstufung auf ${niedriger.name} frühestens ab ${wirksamAb} möglich (${diff} € netto/Monat).`,
    };
  }

  return {
    ...basisAntwort,
    zielTarif: aktuell.id,
    wechselErforderlich: false,
    grund: null,
    monatlichePreisdifferenz: 0,
    hinweis: null,
  };
}

/**
 * Prüft auf automatische Hochstufung zum 1. des Folgemonats (nie automatische Rückstufung).
 * Deckt u. a. 99→100→101 MA im Basisbetrieb (100 = noch Basis, 101 = Wechselvorschlag/Hochstufung zum Folgemonat)
 * sowie 499→500→501 MA & 5. Standort im Enterprisebetrieb (→ Großkundengrenze) ab.
 *
 * @param {{ tarif: string, preisversion?: string }} mandant
 * @param {{ aktiveMitarbeiter?: number, standorte?: number }} kennzahlen
 * @param {string} stichtag JJJJ-MM-TT (injizierbare Testzeit)
 * @param {{ versionId?: string, proMaxMitarbeiter?: number|null }} [options]
 */
export function automatischeHochstufungZumFolgemonat(mandant, kennzahlen, stichtag, options = {}) {
  const vorschau = tarifWechselVorschau(mandant, kennzahlen, { ...options, stichtag });
  const istGrosskundengrenze = vorschau.grund === "grosskundengrenze";
  const istUpgrade = vorschau.grund === "ma_grenze" || vorschau.grund === "standort_grenze";
  if (!istUpgrade && !istGrosskundengrenze) {
    return {
      ...vorschau,
      zielTarif: vorschau.aktuellerTarif,
      wechselErforderlich: false,
      grund: null,
      monatlichePreisdifferenz: 0,
      hinweis: null,
      hochstufung: false,
      automatischWirksam: false,
      klaerungErforderlich: false,
    };
  }
  const ist2027 = vorschau.version === PREISVERSION_2027 || vorschau.version === PREISVERSION_BE02
    || istVersionAb2027(vorschau.version, preisversion(vorschau.version));
  return {
    ...vorschau,
    hochstufung: true,
    automatischWirksam: ist2027 ? false : istUpgrade,
    klaerungErforderlich: ist2027 ? true : istGrosskundengrenze,
  };
}

/**
 * Erkennt einen Rückgang unter die Grenze eines niedrigeren Tarifs inkl. Hinweis und frühestem Folgezeitpunkt.
 * Keine stille automatische Rückstufung ohne Bestätigung.
 *
 * @param {{ tarif: string, preisversion?: string }} mandant
 * @param {{ aktiveMitarbeiter?: number, standorte?: number }} kennzahlen
 * @param {string} stichtag JJJJ-MM-TT (injizierbare Testzeit)
 * @param {{ versionId?: string, proMaxMitarbeiter?: number|null }} [options]
 */
export function rueckgangUnterGrenze(mandant, kennzahlen, stichtag, options = {}) {
  const vorschau = tarifWechselVorschau(mandant, kennzahlen, { ...options, stichtag });
  const unterGrenze = vorschau.grund === "rueckgang";
  return {
    unterGrenze,
    version: vorschau.version,
    aktuellerTarif: vorschau.aktuellerTarif,
    empfohlenerTarif: unterGrenze ? vorschau.zielTarif : vorschau.aktuellerTarif,
    wirksamAb: vorschau.wirksamAb,
    monatlichePreisdifferenz: unterGrenze ? vorschau.monatlichePreisdifferenz : 0,
    kennzahlen: vorschau.kennzahlen,
    hinweis: unterGrenze ? vorschau.hinweis : null,
  };
}

/**
 * Berechnet die Jahresvorauszahlung (12 Monate netto) mit explizit konfigurierbarem Rabattsatz.
 * Default ist der historische Satz der Preisversion 2026-12-19 (10 %) — bewusst NICHT der Satz der aktiven Version (C08g):
 * Verträge und Vertragstests (hl06, w62, p27) hängen daran. Aktuelle Aufrufer übergeben den Satz ihrer Preisversion
 * ausdrücklich (`preisversion(id).rabatte.jahresvorauszahlungProzent`).
 *
 * @param {number} monatsNetto Monatlicher Nettobetrag (>= 0)
 * @param {number} [rabattProzent] Rabattsatz in Prozent (0..100)
 */
export function jahresVorauszahlungBerechnen(
  monatsNetto,
  rabattProzent = PREISVERSIONEN[PREISVERSION_1219].rabatte.jahresvorauszahlungProzent,
) {
  const monats = Number(monatsNetto);
  if (!Number.isFinite(monats) || monats < 0) {
    throw new Error(`Ungültiger Monatsnettobetrag: ${String(monatsNetto)}`);
  }
  const rabatt = Number(rabattProzent);
  if (!Number.isFinite(rabatt) || rabatt < 0 || rabatt > 100) {
    throw new Error(`Ungültiger Rabattsatz (0–100 erwartet): ${String(rabattProzent)}`);
  }
  const monate = 12;
  const monatsCent = zuCent(monats);
  const jahresOhneCent = monatsCent * monate;
  const rabattCent = Math.round(jahresOhneCent * rabatt / 100);
  const jahresCent = jahresOhneCent - rabattCent;
  const effektivCent = Math.round(jahresCent / monate);
  return {
    monatsNetto: monatsCent / 100,
    monate,
    rabattProzent: runde(rabatt),
    jahresNettoOhneRabatt: jahresOhneCent / 100,
    rabattBetrag: rabattCent / 100,
    jahresNetto: jahresCent / 100,
    effektiverMonatsNetto: effektivCent / 100,
  };
}

/**
 * Berechnet die anteilige Upgrade-Differenz bei Jahresvorauszahlung exakt in Ganzzahl-Cent
 * (vermeidet Gleitkomma-Rundungsfehler wie 647.9999999999999 statt 64800 ct).
 * Optional mit `optionen` für taggenaue Abrechnung (B05: `restTage / gesamtTagePeriode`,
 * Anrechnung der Vorauszahlung, Erhalt von Rabatt und Vertragsende, keine Doppelberechnung).
 *
 * @param {number} altMonatsNetto Bisheriger Monatsnettobetrag (>= 0)
 * @param {number} neuMonatsNetto Neuer Monatsnettobetrag (>= 0)
 * @param {number} restmonate Volle verbleibende Monate (0..12)
 * @param {number} [rabattProzent] Rabattsatz in Prozent (Default: historisch 10 % aus 2026-12-19, siehe C08g; Aufrufer mit aktueller Version übergeben ihn)
 * @param {{ zeitraumVon?: string, zeitraumBis?: string, wechselAm?: string, restTage?: number, gesamtTagePeriode?: number, vorauszahlungCent?: number, bereitsAbgerechnetCent?: number }} [optionen]
 */
export function jahresUpgradeDifferenzBerechnen(
  altMonatsNetto,
  neuMonatsNetto,
  restmonate,
  rabattProzent = undefined,
  optionen = undefined,
) {
  if (optionen && typeof optionen === "object") {
    const erlaubt = {};
    for (const k of ["zeitraumVon", "zeitraumBis", "wechselAm", "restTage", "gesamtTagePeriode", "vorauszahlungCent", "bereitsAbgerechnetCent"]) {
      if (Object.hasOwn(optionen, k)) erlaubt[k] = optionen[k];
    }
    return jahresUpgradeDifferenzTaggenau({
      ...erlaubt,
      altMonatsNetto,
      neuMonatsNetto,
      ...(rabattProzent !== undefined ? { rabattProzent } : {}),
    });
  }
  const effRabatt = rabattProzent === undefined
    ? PREISVERSIONEN[PREISVERSION_1219].rabatte.jahresvorauszahlungProzent
    : rabattProzent;
  const alt = Number(altMonatsNetto);
  const neu = Number(neuMonatsNetto);
  const monate = Number(restmonate);
  const rabatt = Number(effRabatt);
  if (!Number.isFinite(alt) || alt < 0 || !Number.isFinite(neu) || neu < 0) {
    throw new Error("Ungültiger Monatsnettobetrag für Upgrade-Differenz.");
  }
  if (!Number.isInteger(monate) || monate < 0 || monate > 12) {
    throw new Error(`Ungültige Restmonate (ganzzahlig 0–12 erwartet): ${String(restmonate)}`);
  }
  if (!Number.isFinite(rabatt) || rabatt < 0 || rabatt > 100) {
    throw new Error(`Ungültiger Rabattsatz (0–100 erwartet): ${String(rabattProzent)}`);
  }
  const altCent = zuCent(alt);
  const neuCent = zuCent(neu);
  const diffMonatOhneRabattCent = neuCent - altCent;
  const diffMonatCent = Math.round(diffMonatOhneRabattCent * (100 - rabatt) / 100);
  const differenzCent = diffMonatCent * monate;
  return {
    altCent,
    neuCent,
    restmonate: monate,
    rabattProzent: runde(rabatt),
    monatlicheDifferenzCent: diffMonatCent,
    differenzCent,
    differenzEuro: differenzCent / 100,
  };
}

function tageInklusiv(vonTag, bisTag) {
  const von = Date.parse(`${vonTag}T00:00:00Z`);
  const bis = Date.parse(`${bisTag}T00:00:00Z`);
  return Math.round((bis - von) / 86_400_000) + 1;
}

function anteilHalfUpCent(betragCent, zaehler, nenner) {
  if (zaehler <= 0 || betragCent <= 0) return 0;
  const z = BigInt(zaehler);
  const n = BigInt(nenner);
  const b = BigInt(Math.round(betragCent));
  return Number((b * z + n / 2n) / n);
}

/**
 * Taggenaue Upgrade-Differenz für laufende Jahresvorauszahlungen (B05) in Ganzzahl-Cent (BigInt half-up).
 * Rechnet `restTage / gesamtTagePeriode` (inklusive Schaltjahre), rechnet die geleistete Vorauszahlung an,
 * erhält Rabatt und Vertragsende und verhindert negative Rechnungen sowie Doppelberechnungen.
 *
 * @param {{
 *   altMonatsNetto: number,
 *   neuMonatsNetto: number,
 *   zeitraumVon?: string,
 *   zeitraumBis?: string,
 *   wechselAm?: string,
 *   restTage?: number,
 *   gesamtTagePeriode?: number,
 *   rabattProzent?: number,
 *   vorauszahlungCent?: number,
 *   bereitsAbgerechnetCent?: number,
 * }} eingabe
 */
export function jahresUpgradeDifferenzTaggenau(eingabe) {
  if (!eingabe || typeof eingabe !== "object") {
    throw new Error("Eingabe für taggenaue Upgrade-Differenz fehlt.");
  }
  const alt = Number(eingabe.altMonatsNetto);
  const neu = Number(eingabe.neuMonatsNetto);
  const rabatt = eingabe.rabattProzent === undefined
    ? PREISVERSIONEN[AKTUELLE_PREISVERSION].rabatte.jahresvorauszahlungProzent
    : Number(eingabe.rabattProzent);
  if (!Number.isFinite(alt) || alt < 0 || !Number.isFinite(neu) || neu < 0) {
    throw new Error("Ungültiger Monatsnettobetrag für taggenaue Upgrade-Differenz.");
  }
  if (!Number.isFinite(rabatt) || rabatt < 0 || rabatt > 100) {
    throw new Error(`Ungültiger Rabattsatz (0–100 erwartet): ${String(eingabe.rabattProzent)}`);
  }

  let gesamtTagePeriode;
  let restTage;
  let zeitraumVon = null;
  let zeitraumBis = null;
  let wechselAm = null;

  if (eingabe.zeitraumVon !== undefined || eingabe.zeitraumBis !== undefined || eingabe.wechselAm !== undefined) {
    if (!datumGueltig(eingabe.zeitraumVon) || !datumGueltig(eingabe.zeitraumBis) || !datumGueltig(eingabe.wechselAm)) {
      throw new Error("zeitraumVon, zeitraumBis und wechselAm müssen gültige Kalenderdaten (JJJJ-MM-TT) sein.");
    }
    if (eingabe.zeitraumBis < eingabe.zeitraumVon) {
      throw new Error("zeitraumBis darf nicht vor zeitraumVon liegen.");
    }
    if (eingabe.wechselAm < eingabe.zeitraumVon || eingabe.wechselAm > eingabe.zeitraumBis) {
      throw new Error("wechselAm muss innerhalb des laufenden Vorauszahlungszeitraums liegen.");
    }
    zeitraumVon = eingabe.zeitraumVon;
    zeitraumBis = eingabe.zeitraumBis;
    wechselAm = eingabe.wechselAm;
    gesamtTagePeriode = tageInklusiv(zeitraumVon, zeitraumBis);
    if (!Number.isInteger(gesamtTagePeriode) || gesamtTagePeriode < 1 || gesamtTagePeriode > 366) {
      throw new Error("gesamtTagePeriode muss zwischen 1 und 366 Tagen liegen.");
    }
    restTage = tageInklusiv(wechselAm, zeitraumBis);
  } else {
    gesamtTagePeriode = Number(eingabe.gesamtTagePeriode ?? 365);
    restTage = Number(eingabe.restTage);
    if (!Number.isInteger(gesamtTagePeriode) || gesamtTagePeriode < 1 || gesamtTagePeriode > 366) {
      throw new Error("gesamtTagePeriode muss ganzzahlig zwischen 1 und 366 liegen.");
    }
    if (!Number.isInteger(restTage) || restTage < 0 || restTage > gesamtTagePeriode) {
      throw new Error("restTage muss ganzzahlig zwischen 0 und gesamtTagePeriode liegen.");
    }
  }

  const altCent = zuCent(alt);
  const neuCent = zuCent(neu);
  if (neuCent < altCent) {
    throw new Error("Downgrade ist über jahresUpgradeDifferenzTaggenau nicht zulässig (neuMonatsNetto < altMonatsNetto).");
  }
  const rabattFaktor = BigInt(Math.round((100 - Number(rabatt.toPrecision(15))) * 10_000));
  const altJahrCent = Number((BigInt(altCent) * 12n * rabattFaktor + 500_000n) / 1_000_000n);
  const neuJahrCent = Number((BigInt(neuCent) * 12n * rabattFaktor + 500_000n) / 1_000_000n);

  const altRestAnteilCent = anteilHalfUpCent(altJahrCent, restTage, gesamtTagePeriode);
  const neuRestAnteilCent = anteilHalfUpCent(neuJahrCent, restTage, gesamtTagePeriode);

  const vorauszahlungRaw = eingabe.vorauszahlungCent;
  let vorauszahlungCent;
  if (vorauszahlungRaw === undefined || vorauszahlungRaw === null) {
    vorauszahlungCent = altJahrCent;
  } else if (typeof vorauszahlungRaw !== "number" || !Number.isSafeInteger(vorauszahlungRaw) || vorauszahlungRaw < 0) {
    throw new Error("vorauszahlungCent muss eine nicht-negative ganze Zahl (Cent) sein.");
  } else {
    vorauszahlungCent = vorauszahlungRaw;
  }
  const anrechnungCent = anteilHalfUpCent(vorauszahlungCent, restTage, gesamtTagePeriode);

  const bereitsRaw = eingabe.bereitsAbgerechnetCent;
  const bereitsGeprueft = bereitsRaw !== undefined && bereitsRaw !== null;
  let bereitsAbgerechnetCent;
  if (!bereitsGeprueft) {
    bereitsAbgerechnetCent = 0;
  } else if (typeof bereitsRaw !== "number" || !Number.isSafeInteger(bereitsRaw) || bereitsRaw < 0) {
    throw new Error("bereitsAbgerechnetCent muss eine nicht-negative ganze Zahl (Cent) sein.");
  } else {
    bereitsAbgerechnetCent = bereitsRaw;
  }

  const bruttoDifferenzCent = Math.max(0, neuRestAnteilCent - anrechnungCent);
  const differenzCent = Math.max(0, bruttoDifferenzCent - bereitsAbgerechnetCent);

  return {
    berechnungsart: "taggenau",
    altCent,
    neuCent,
    altJahrCent,
    neuJahrCent,
    zeitraumVon,
    zeitraumBis,
    wechselAm,
    gesamtTagePeriode,
    restTage,
    rabattProzent: runde(rabatt),
    vorauszahlungCent,
    altRestAnteilCent,
    anrechnungCent,
    neuRestAnteilCent,
    bereitsAbgerechnetCent,
    differenzCent,
    differenzEuro: differenzCent / 100,
    vertragsendeErhalten: zeitraumBis,
    doppelberechnungAusgeschlossen: bereitsGeprueft,
  };
}
