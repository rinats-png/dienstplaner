/* ==========================================================================
   FELDBEZEICHNUNGEN DER KERNFELDER (WP-48.5 Teil 2)

   Das Konfliktfenster der Teilspeicherung nennt ein streitiges Kernfeld mit
   seinem deutschen Namen („Stammdaten: Dienstarten"). Die Schlüssel sind
   die Kernfelder des Teilwegs (server/lib/teilweg.mjs KERNFELDER, Katalog
   BETRIEB in server/lib/sicht.mjs). Ein Schlüssel ohne Eintrag hier wird
   lesbar aus sich selbst gebildet (erster Buchstabe groß) — so bleibt auch
   ein künftiges Feld verständlich, und Felder, deren Name ohnehin ein
   deutsches Hauptwort ist, brauchen keinen Eintrag.
   ========================================================================== */

const BEZEICHNUNG = Object.freeze({
  name: "Name des Betriebs", branche: "Branche", bundesland: "Bundesland", einheitLabel: "Bezeichnung der Einheiten",
  einheiten: "Einheiten", dienstarten: "Dienstarten", zyklus: "Schichtfolge", anker: "Beginn der Schichtfolge",
  zyklusLaenge: "Länge der Schichtfolge", gruppen: "Gruppen", versatzTageVon: "Versatz der Schichtfolge",
  zuschlaege: "Zuschläge", rollennamen: "Rollennamen", einstellungen: "Einstellungen", matrix: "Rechte",
  briefing: "Übergabe", aufgaben: "Aufgaben", qualifikationen: "Qualifikationen", genehmigungsstufen: "Genehmigungsstufen",
  tarifwerk: "Tarifwerk", planstaende: "Planstände", freigaben: "Planfreigaben", unterschreitungen: "Unterschreitungen",
  belegung: "Belegung", therapie: "Therapie", aushang: "Aushang", standorte: "Standorte", einsatzorte: "Einsatzorte",
  einsatzortAm: "Einsatzorte je Tag",
  einsatzorteGeaendertAm: "Einsatzorte (Änderungsdatum)", einsatzorteGeaendertVon: "Einsatzorte (geändert von)",
  personen: "Personal", abwesenheiten: "Abwesenheiten", anfragen: "Anträge", wuensche: "Wünsche",
  einspruenge: "Einsprünge", ausschreibungen: "Ausschreibungen", urlaubsrunde: "Urlaubsrunde", selbstplanung: "Selbstplanung",
  nachrichten: "Mitteilungen", notrufe: "Notrufe", fahrzeiten: "Fahrzeiten", checks: "Prüfpunkte", ansichten: "Ansichten",
  kompetenzen: "Kompetenzen", einarbeitung: "Einarbeitung", objekte: "Objekte", postenPlan: "Postenplan",
  bereichsPlan: "Bereichsplan", wachbuch: "Wachbuch", bereitschaftStufen: "Bereitschaftsstufen", bereitschaft: "Bereitschaft",
  funktionsbereiche: "Funktionsbereiche", funktionsPlan: "Funktionsplan", rotationen: "Rotationen",
  pflegeNiveaus: "Pflegeniveaus", vorgaben: "Vorgaben", schichtmodelle: "Schichtmodelle",
  schichtmodellFassungen: "Schichtmodelle (Fassungen)", betriebsmittel: "Betriebsmittel",
  sondereinsaetze: "Sondereinsätze", aenderungen: "Änderungsvermerke", bestaetigungen: "Bestätigungen",
  dienstbuch: "Dienstbuch", uebergaben: "Übergaben", notizen: "Notizen", tagesnotizen: "Tagesnotizen",
  lohnarten: "Lohnarten", aufbewahrung: "Aufbewahrungsfristen", aushaenge: "Aushänge", checklisten: "Checklisten",
  listeneintraege: "Listeneinträge",
  touren: "Touren", tourenPlan: "Tourenplan", lagerbereiche: "Lagerbereiche", wellenPlan: "Wellenplan",
  reviere: "Reviere", revierPlan: "Revierplan", wechselgruppen: "Wechselgruppen", wechselPlan: "Wechselschichtplan",
});

/* Eigenschaften einer Person (Fragen je Person × Eigenschaft, docs/acc45/WP48-KONFLIKT-ARCHITEKTUR.md). Die
   Anzeigeeinstellungen heißen wie in den Einstellungen. */
const PERSONENEIGENSCHAFT = Object.freeze({
  vorname: "Vorname", nachname: "Nachname", funktion: "Funktion", rolle: "Rolle", status: "Status", eintritt: "Eintritt",
  austritt: "Austritt", wochenstunden: "Wochenstunden", bereich: "Bereich", zugehoerigkeit: "Zugehörigkeit",
  qualifikationen: "Qualifikationen", qualNachweise: "Nachweise", kompetenzNachweise: "Kompetenznachweise",
  einschraenkungen: "Einsatzeinschränkungen", verfuegbarkeit: "Verfügbarkeit", wunschfrei: "Wunschfrei",
  email: "E-Mail", telefon: "Telefon", mobil: "Mobilnummer", anschrift: "Anschrift", notfallkontakt: "Notfallkontakt",
  personalnummer: "Personalnummer", urlaubsanspruch: "Urlaubsanspruch", urlaubsuebertrag: "Urlaubsübertrag",
  stundenuebertrag: "Stundenübertrag", startsaldo: "Startsaldo Stundenkonto", kontobuchungen: "Buchungen im Stundenkonto", beschaeftigungsmodell: "Beschäftigungsmodell", stundenGrenzeMonat: "Monatsstundengrenze",
  notiz: "Notiz", springer: "Springer", arbeitszeitverteilung: "Arbeitszeitverteilung",
  dichte: "Dichte", thema: "Farbstimmung", glasIntensitaet: "Glasintensität", kontrastmodus: "Erhöhter Kontrast", wenigerBewegung: "Bewegung reduzieren",
  startansicht: "Startansicht", feldmodus: "Feldmodus", tour: "Einführungstour", einfuehrung: "Einführung", handbuch: "Handbuch",
  weckzeit: "Weckruf zur Schicht", benachrichtigung: "Hinweise",
});

/**
 * Deutscher Anzeigename eines Kernfelds (für frageText in src/app/teilkonflikt.js) — oder, mit `prop`, einer
 * Eigenschaft eines Eintrags dieses Felds (heute: Personen).
 * @param {string} feld
 * @param {string|null} [prop]
 * @returns {string}
 */
export function bezeichne(feld, prop) {
  if (typeof prop === "string" && prop) {
    if (feld === "personen" && Object.prototype.hasOwnProperty.call(PERSONENEIGENSCHAFT, prop)) return PERSONENEIGENSCHAFT[prop];
    return prop.charAt(0).toUpperCase() + prop.slice(1);
  }
  if (typeof feld !== "string" || !feld) return "Angaben";
  if (Object.prototype.hasOwnProperty.call(BEZEICHNUNG, feld)) return BEZEICHNUNG[feld];
  return feld.charAt(0).toUpperCase() + feld.slice(1);
}

/** Nur für Prüfungen: die ausdrücklich benannten Felder. */
export const BENANNTE_FELDER = Object.freeze(Object.keys(BEZEICHNUNG));
