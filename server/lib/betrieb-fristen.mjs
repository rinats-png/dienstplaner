/* ==========================================================================
   BETRIEB-FRISTEN — Kundenseitige Aufbewahrungsfristen (S-9 Blöcke 1, 3, 4 & §7)

   Reines, gemeinsam nutzbares Modul ohne node:*-Importe, damit Server und
   Oberfläche (src/) exakt dieselben Vorgaben, Grenzen, Prüfungen und
   Änderungsvorschauen verwenden.

   Grundsätze (Betreiberentscheidung 01.01.2027):
   - Jede Zahlklasse besitzt ein gesetzliches bzw. fachliches Minimum und eine
     harte Obergrenze — keine unbegrenzte Speicherung ohne Rechtsgrundlage.
   - `null`, `0`, leer oder „unbegrenzt“ gelten niemals als unbegrenzt.
     Einzige Ausnahme im Standard ist `lohnunterlagenMonate: null` mit der
     Bedeutung „Rechtsprüfung offen — bis zur Bestätigung wird nichts gelöscht“.
   - Vorläufige Regeln zählen und berichten, löschen aber niemals automatisch.
   - Friständerungen lösen niemals eine sofortige Massenlöschung aus.
   - Keine PII und keine Geheimnisse in der Änderungshistorie.
   ========================================================================== */

/** Gründe, die ausdrücklich KEIN Löschgrund sind (Vertrag/Zahlung/Nutzung). */
export const NICHT_LOESCHGRUENDE = Object.freeze([
  "zahlungsverzug",
  "tarifueberschreitung",
  "mitarbeiterueberschreitung",
  "vertragskuendigung",
  "vertragsende",
  "paketwechsel",
  "nichtnutzung",
]);

/**
 * Getrennte Lohnaufbewahrungsklassen — niemals zu einer einzigen Steuerfrist
 * zusammengefasst. Keine Klasse löscht ohne geprüfte Zuordnung.
 */
export const LOHN_AUFBEWAHRUNGSKLASSEN = Object.freeze({
  hgb_ao_handelsbuecher: Object.freeze({
    id: "hgb_ao_handelsbuecher",
    name: "Handelsbücher, Inventare, Jahresabschlüsse",
    gesetz: "§ 257 Abs. 1 Nr. 1, Abs. 4 HGB; § 147 Abs. 1 Nr. 1, Abs. 3 AO",
    mindestMonate: 120,
    mindestJahre: 10,
    einheit: "monate",
    startEreignis: "Schluss des Kalenderjahres der Aufstellung bzw. letzten Eintragung",
    anmerkung: "10 Jahre; getrennt von Buchungsbelegen, Arbeitszeitnachweisen und SGB-Prüfunterlagen.",
    pruefstatus: "vorlaeufig",
    loeschbarOhnePruefung: false,
  }),
  hgb_ao_buchungsbelege: Object.freeze({
    id: "hgb_ao_buchungsbelege",
    name: "Buchungsbelege und abrechnungsrelevante Belege",
    gesetz: "§ 257 Abs. 1 Nr. 4, Abs. 4 HGB; § 147 Abs. 1 Nr. 4, Abs. 3 AO (BEG IV beachten)",
    mindestMonate: 96,
    mindestJahre: 8,
    einheit: "monate",
    startEreignis: "Schluss des Kalenderjahres der Entstehung bzw. Buchung",
    anmerkung: "8 Jahre nach BEG IV; Übergangsfälle und Altjahre (bisher 10 Jahre / 120 Monate) rechtlich prüfen.",
    pruefstatus: "vorlaeufig",
    loeschbarOhnePruefung: false,
  }),
  hgb_ao_handelsbriefe_lohnkonten: Object.freeze({
    id: "hgb_ao_handelsbriefe_lohnkonten",
    name: "Handels-/Geschäftsbriefe und Lohnkonten",
    gesetz: "§ 257 Abs. 1 Nr. 2, 3 HGB; § 147 Abs. 1 Nr. 2, 3, 5 AO; § 41 EStG",
    mindestMonate: 72,
    mindestJahre: 6,
    einheit: "monate",
    startEreignis: "Schluss des Kalenderjahres bzw. Lohnzahlungszeitraums",
    anmerkung: "6 Jahre; sofern ein Dokument zugleich Buchungsbeleg ist, gilt die längere einschlägige Frist.",
    pruefstatus: "vorlaeufig",
    loeschbarOhnePruefung: false,
  }),
  arbzg_mehrarbeit: Object.freeze({
    id: "arbzg_mehrarbeit",
    name: "Mehrarbeitsnachweise (über 8 Stunden werktäglich)",
    gesetz: "§ 16 Abs. 2 ArbZG",
    mindestMonate: 24,
    mindestJahre: 2,
    einheit: "monate",
    startEreignis: "Tag der Aufzeichnung der über acht Stunden hinausgehenden Arbeitszeit",
    anmerkung: "Mindestens 2 Jahre; eigene Arbeitszeitklasse, nicht mit Steuer- oder Buchungsbelegen vermischen.",
    pruefstatus: "vorlaeufig",
    loeschbarOhnePruefung: false,
  }),
  milog_arbeitszeit: Object.freeze({
    id: "milog_arbeitszeit",
    name: "Tägliche Arbeitszeitaufzeichnungen (MiLoG / SchwarzArbG)",
    gesetz: "§ 17 Abs. 1 MiLoG i. V. m. § 2a SchwarzArbG",
    mindestMonate: 24,
    mindestJahre: 2,
    einheit: "monate",
    startEreignis: "Beginn der für die Aufzeichnung maßgeblichen Zeit",
    anmerkung: "Mindestens 2 Jahre für Beginn, Ende und Dauer der täglichen Arbeitszeit in einschlägigen Branchen.",
    pruefstatus: "vorlaeufig",
    loeschbarOhnePruefung: false,
  }),
  sgb_sozialversicherung: Object.freeze({
    id: "sgb_sozialversicherung",
    name: "Entgelt- und Sozialversicherungsunterlagen",
    gesetz: "§ 28f Abs. 1 SGB IV i. V. m. § 8 BVV; Betriebsprüfung § 28p SGB IV",
    mindestMonate: 60,
    mindestJahre: 5,
    einheit: "monate",
    startEreignis: "Ablauf des Kalenderjahres der letzten Betriebsprüfung (§ 28p SGB IV) bzw. Abrechnungsende",
    anmerkung: "Richtwert mindestens bis nach Abschluss der nächsten Betriebsprüfung; keine pauschale Einheitsfrist.",
    pruefstatus: "vorlaeufig",
    loeschbarOhnePruefung: false,
  }),
});

/**
 * Alle kundenseitig verwaltbaren Aufbewahrungsklassen (Kern §7, Block 3
 * Kommunikation mit 10 Klassen, Block 4 Branchen/Qualifikation/Lohn mit FN-32;
 * `lohnunterlagenMonate` im Kern bildet zusammen mit den 9 Block-4-Einträgen
 * die 10 Branchen-/Qualifikations-/Lohnklassen).
 */
export const BETRIEB_FRIST_KLASSEN = Object.freeze({
  /* --- Kern (§7) --- */
  plandatenMonate: Object.freeze({
    key: "plandatenMonate",
    titel: "Plan-, Zeit- und Stempeldaten",
    gruppe: "kern",
    einheit: "monate",
    standard: 24,
    min: 24,
    max: 120,
    startEreignis: "Ende des Einsatz-/Planungsmonats bzw. Tag des Eintrags",
    rechtsgrundlage: "§ 16 Abs. 2 ArbZG (Mehrarbeitsnachweise 2 Jahre); § 17 Abs. 1 MiLoG (2 Jahre in Branchen des § 2a SchwarzArbG)",
    editierbar: true,
    vorlaeufig: false,
    regelId: "AUFB-PLAN-01",
    felder: Object.freeze(["abweichungen", "erfassung", "einstempeln", "istEingefroren", "entwurfAbweichungen", "einsatzbereiche", "einsatzortAm", "aenderungen"]),
  }),
  stammdatenMonate: Object.freeze({
    key: "stammdatenMonate",
    titel: "Stammdaten Ausgeschiedener (Anonymisierung)",
    gruppe: "kern",
    einheit: "monate",
    standard: 6,
    min: 1,
    max: 120,
    startEreignis: "Austrittsdatum der Person",
    rechtsgrundlage: "Art. 5 Abs. 1 lit. e DSGVO (Speicherbegrenzung); Anonymisierung statt Löschung zum Erhalt alter Pläne",
    editierbar: true,
    vorlaeufig: false,
    regelId: "AUFB-STAMM-01",
    felder: Object.freeze(["personen"]),
  }),
  gruendeMonate: Object.freeze({
    key: "gruendeMonate",
    titel: "Abwesenheitsgründe und Standort-Ergebnisse",
    gruppe: "kern",
    einheit: "monate",
    standard: 3,
    min: 1,
    max: 36,
    startEreignis: "Ende der Abwesenheit bzw. Stempeltag",
    rechtsgrundlage: "Art. 5 Abs. 1 lit. c, e und Art. 9 DSGVO (kurze Speicherfrist für Gesundheits- und Standortdaten)",
    editierbar: true,
    vorlaeufig: false,
    regelId: "AUFB-GRUND-01",
    felder: Object.freeze(["abwesenheiten", "krankmeldungen", "einstempeln", "anfragen"]),
  }),
  lohnunterlagenMonate: Object.freeze({
    key: "lohnunterlagenMonate",
    titel: "Lohnunterlagen (nach Rechtsklasse getrennt)",
    gruppe: "kern",
    auchInGruppe: "branchen_lohn",
    einheit: "monate",
    standard: null,
    min: 24,
    max: 120,
    startEreignis: "Monats- bzw. Jahresende der jeweils einschlägigen Rechtsklasse (HGB/AO, ArbZG, MiLoG, SGB IV)",
    rechtsgrundlage: "Rechtsprüfung offen — getrennt nach LOHN_AUFBEWAHRUNGSKLASSEN; ohne Bestätigung keine Löschung",
    editierbar: true,
    vorlaeufig: true,
    requiresRechtspruefung: true,
    regelId: "AUFB-LOHN-01",
    felder: Object.freeze(["monatsabschluss", "istEingefroren"]),
  }),
  planhistorieMonate: Object.freeze({
    key: "planhistorieMonate",
    titel: "Historische Planfassungen (Prüffrist)",
    gruppe: "kern",
    einheit: "monate",
    standard: 24,
    min: 24,
    max: 120,
    startEreignis: "Ablagedatum der historischen Planfassung",
    rechtsgrundlage: "§ 16 Abs. 2 ArbZG / § 17 Abs. 1 MiLoG (Anlehnung an die Plandaten-Mindestfrist)",
    editierbar: true,
    vorlaeufig: true,
    regelId: "AUFB-PLANHISTORIE-01",
    felder: Object.freeze(["veroeffentlichung", "entwuerfe"]),
  }),

  /* --- Block 3: 10 betriebliche Kommunikationsklassen --- */
  mitteilungenMonate: Object.freeze({
    key: "mitteilungenMonate",
    titel: "Mitteilungen und Nachrichten",
    gruppe: "kommunikation",
    einheit: "monate",
    standard: 12,
    min: 1,
    max: 60,
    startEreignis: "Erstellungs- bzw. Versanddatum der Mitteilung",
    rechtsgrundlage: "Art. 5 Abs. 1 lit. e DSGVO (betriebliche Speicherbegrenzung; kein Wachbuch/Objektbericht)",
    editierbar: true,
    vorlaeufig: true,
    regelId: "AUFB-MITTEILUNG-01",
    felder: Object.freeze(["nachrichten", "mitteilungen"]),
  }),
  aushaengeTageNachAblauf: Object.freeze({
    key: "aushaengeTageNachAblauf",
    titel: "Aushänge nach Ablaufdatum",
    gruppe: "kommunikation",
    einheit: "tage",
    standard: 30,
    min: 7,
    max: 365,
    startEreignis: "Ablaufdatum des Aushangs",
    rechtsgrundlage: "Art. 5 Abs. 1 lit. e DSGVO (kurze Nachhaltefrist nach Ablauf)",
    editierbar: true,
    vorlaeufig: true,
    regelId: "AUFB-AUSHAENG-ABLAUF-01",
    felder: Object.freeze(["aushaenge"]),
  }),
  aushaengeOhneAblaufMonate: Object.freeze({
    key: "aushaengeOhneAblaufMonate",
    titel: "Aushänge ohne Ablaufdatum",
    gruppe: "kommunikation",
    einheit: "monate",
    standard: 12,
    min: 1,
    max: 60,
    startEreignis: "Veröffentlichungs- bzw. Erstellungsdatum des Aushangs",
    rechtsgrundlage: "Art. 5 Abs. 1 lit. e DSGVO (keine unbegrenzte Aufbewahrung ohne Ablaufdatum)",
    editierbar: true,
    vorlaeufig: true,
    regelId: "AUFB-AUSHAENG-OHNE-01",
    felder: Object.freeze(["aushaenge"]),
  }),
  wuenscheMonate: Object.freeze({
    key: "wuenscheMonate",
    titel: "Schichtwünsche",
    gruppe: "kommunikation",
    einheit: "monate",
    standard: 3,
    min: 1,
    max: 24,
    startEreignis: "Ende des gewünschten Tages bzw. Monats",
    rechtsgrundlage: "Art. 5 Abs. 1 lit. c, e DSGVO (Datenminimierung für Planungspräferenzen)",
    editierbar: true,
    vorlaeufig: true,
    regelId: "AUFB-WUENSCHE-01",
    felder: Object.freeze(["wuensche"]),
  }),
  schichttauschMonate: Object.freeze({
    key: "schichttauschMonate",
    titel: "Abgeschlossene Schichttausch-Vorgänge",
    gruppe: "kommunikation",
    einheit: "monate",
    standard: 6,
    min: 1,
    max: 36,
    startEreignis: "Abschluss- bzw. Entscheidungsdatum des Tauschvorgangs",
    rechtsgrundlage: "Art. 5 Abs. 1 lit. e DSGVO (Nachvollziehbarkeit abgeschlossener Schichttausche; offene geschützt)",
    editierbar: true,
    vorlaeufig: true,
    regelId: "AUFB-TAUSCH-01",
    felder: Object.freeze(["tausch", "anfragen"]),
  }),
  antraegeZurueckgezogenMonate: Object.freeze({
    key: "antraegeZurueckgezogenMonate",
    titel: "Zurückgezogene oder abgelehnte Anträge",
    gruppe: "kommunikation",
    einheit: "monate",
    standard: 3,
    min: 1,
    max: 24,
    startEreignis: "Datum der Rücknahme, Ablehnung oder Stornierung",
    rechtsgrundlage: "Art. 5 Abs. 1 lit. c, e DSGVO (nicht umgesetzte Anträge kurz aufbewahren)",
    editierbar: true,
    vorlaeufig: true,
    regelId: "AUFB-ANTRAG-ZURUECK-01",
    felder: Object.freeze(["anfragen"]),
  }),
  abwesenheitsantraegeMonate: Object.freeze({
    key: "abwesenheitsantraegeMonate",
    titel: "Abwesenheitsanträge (Rumpfdaten)",
    gruppe: "kommunikation",
    einheit: "monate",
    standard: 24,
    min: 1,
    max: 60,
    startEreignis: "Ende des beantragten Zeitraums (bis/von)",
    rechtsgrundlage: "Art. 5 Abs. 1 lit. e DSGVO; Gesundheits-Freitexte folgen der kürzeren Frist gruendeMonate (Art. 9 DSGVO)",
    editierbar: true,
    vorlaeufig: true,
    regelId: "AUFB-ABW-ANTRAG-01",
    felder: Object.freeze(["anfragen"]),
    hinweis: "Freitexte mit Gesundheitsbezug bleiben auf der kürzeren Frist gruendeMonate.",
  }),
  uebergabenMonate: Object.freeze({
    key: "uebergabenMonate",
    titel: "Schichtübergaben und Dienstbuch",
    gruppe: "kommunikation",
    einheit: "monate",
    standard: 24,
    min: 24,
    max: 120,
    startEreignis: "Tag des Übergabe- bzw. Dienstbucheintrags",
    rechtsgrundlage: "AUFB-UEBERGABE-01 (vorläufig; keine Löschung vor Regelbestätigung; Wachbuch/Objektbericht getrennt)",
    editierbar: true,
    vorlaeufig: true,
    regelId: "AUFB-UEBERGABE-01",
    felder: Object.freeze(["uebergaben", "dienstbuch"]),
  }),
  notrufeTageNachAbschluss: Object.freeze({
    key: "notrufeTageNachAbschluss",
    titel: "Abgeschlossene Notrufe",
    gruppe: "kommunikation",
    einheit: "tage",
    standard: 90,
    min: 30,
    max: 1095,
    startEreignis: "Bestätigungs-/Abschlussdatum des Notrufs (offene Notrufe nie fällig)",
    rechtsgrundlage: "Art. 5 Abs. 1 lit. e, Art. 6 Abs. 1 lit. f DSGVO (offene und gesperrte Notrufe geschützt)",
    editierbar: true,
    vorlaeufig: true,
    regelId: "AUFB-NOTRUF-01",
    felder: Object.freeze(["notrufe"]),
  }),
  systembenachrichtigungenTage: Object.freeze({
    key: "systembenachrichtigungenTage",
    titel: "Systembenachrichtigungen",
    gruppe: "kommunikation",
    einheit: "tage",
    standard: 90,
    min: 7,
    max: 365,
    startEreignis: "Erstellungsdatum der Systembenachrichtigung",
    rechtsgrundlage: "Art. 5 Abs. 1 lit. e DSGVO (betriebliche Hinweise kurz aufbewahren)",
    editierbar: true,
    vorlaeufig: true,
    regelId: "AUFB-SYSBENACHR-01",
    felder: Object.freeze(["benachrichtigungen", "systembenachrichtigungen"]),
  }),

  /* --- Block 4: Branchen-, Qualifikations- und Lohnklassen (FN-32) --- */
  moduldatenMonate: Object.freeze({
    key: "moduldatenMonate",
    titel: "Branchenmodul-Daten (Personenfelder)",
    gruppe: "branchen_lohn",
    einheit: "monate",
    standard: 24,
    min: 24,
    max: 120,
    startEreignis: "Einsatz-/Eintragstag bzw. Ende der Rotation (bis)",
    rechtsgrundlage: "FN-32 / AUFB-MODULDATEN-01 (vorläufig; § 16 Abs. 2 ArbZG / § 17 Abs. 1 MiLoG entsprechend)",
    editierbar: true,
    vorlaeufig: true,
    regelId: "AUFB-MODULDATEN-01",
    felder: Object.freeze(["postenPlan", "bereichsPlan", "bereitschaft", "funktionsPlan", "rotationen", "tourenPlan", "wellenPlan", "wechselPlan"]),
  }),
  modulprotokollMonate: Object.freeze({
    key: "modulprotokollMonate",
    titel: "Modulprotokoll und Bereichsprotokoll",
    gruppe: "branchen_lohn",
    einheit: "monate",
    standard: 24,
    min: 12,
    max: 120,
    startEreignis: "Protokollzeitpunkt des Moduleintrags",
    rechtsgrundlage: "FN-32 / AUFB-MODULPROTOKOLL-01 (vorläufig; erst nach Regelprüfung löschbar)",
    editierbar: true,
    vorlaeufig: true,
    regelId: "AUFB-MODULPROTOKOLL-01",
    felder: Object.freeze(["einstellungen.modulprotokoll"]),
  }),
  qualifikationenAbgelaufenMonate: Object.freeze({
    key: "qualifikationenAbgelaufenMonate",
    titel: "Abgelaufene Qualifikationsnachweise",
    gruppe: "branchen_lohn",
    einheit: "monate",
    standard: 24,
    min: 12,
    max: 120,
    startEreignis: "Ablaufdatum des Nachweises (gültige Qualifikationen nie fällig)",
    rechtsgrundlage: "Art. 5 Abs. 1 lit. e DSGVO (nur abgelaufene Nachweise; gültige Qualifikationen bleiben gesperrt)",
    editierbar: true,
    vorlaeufig: true,
    regelId: "AUFB-QUALI-01",
    felder: Object.freeze(["qualifikationsnachweise"]),
  }),
  unterweisungenMonate: Object.freeze({
    key: "unterweisungenMonate",
    titel: "Unterweisungsnachweise",
    gruppe: "branchen_lohn",
    einheit: "monate",
    standard: 36,
    min: 12,
    max: 120,
    startEreignis: "Datum der abgeschlossenen bzw. abgelösten Unterweisung",
    rechtsgrundlage: "ArbSchG / DGUV Vorschrift 1 (getrennt von Schulungsnachweisen und schriftlichen Beauftragungen)",
    editierbar: true,
    vorlaeufig: true,
    regelId: "AUFB-UNTERWEISUNG-01",
    felder: Object.freeze(["unterweisungen"]),
  }),
  beauftragungenMonate: Object.freeze({
    key: "beauftragungenMonate",
    titel: "Schriftliche Beauftragungen (nach Ende/Widerruf)",
    gruppe: "branchen_lohn",
    einheit: "monate",
    standard: 36,
    min: 12,
    max: 120,
    startEreignis: "Ende bzw. Widerruf der schriftlichen Beauftragung (aktive nie fällig)",
    rechtsgrundlage: "DGUV / betriebliche Pflichtenübertragung (getrennt von wiederkehrenden Unterweisungen)",
    editierbar: true,
    vorlaeufig: true,
    regelId: "AUFB-BEAUFTRAGUNG-01",
    felder: Object.freeze(["beauftragungen"]),
  }),
  wachbuchMonate: Object.freeze({
    key: "wachbuchMonate",
    titel: "Wachbuch (Bewachungsgewerbe)",
    gruppe: "branchen_lohn",
    einheit: "monate",
    standard: 24,
    min: 24,
    max: 120,
    startEreignis: "Sonderregel § 21 BewachV (Anknüpfung an Kalenderjahresschluss / Vertrags- oder Ereignisende zu prüfen)",
    rechtsgrundlage: "§ 21 BewachV (Sonderregeln beachten; niemals als gewöhnliche Nachricht löschen)",
    editierbar: true,
    vorlaeufig: true,
    bewachvSonderregel: true,
    regelId: "AUFB-WACHBUCH-01",
    felder: Object.freeze(["wachbuch"]),
  }),
  objektberichteMonate: Object.freeze({
    key: "objektberichteMonate",
    titel: "Objektberichte (Bewachungsgewerbe)",
    gruppe: "branchen_lohn",
    einheit: "monate",
    standard: 24,
    min: 24,
    max: 120,
    startEreignis: "Sonderregel § 21 BewachV (Ereignis-, Vertrags- oder Jahresabschlussanknüpfung zu prüfen)",
    rechtsgrundlage: "§ 21 BewachV (Sonderregeln beachten; niemals als gewöhnliche Nachricht löschen)",
    editierbar: true,
    vorlaeufig: true,
    bewachvSonderregel: true,
    regelId: "AUFB-OBJEKTBERICHT-01",
    felder: Object.freeze(["objektberichte", "objektbericht", "revierPlan"]),
  }),
  tarifversionenMonate: Object.freeze({
    key: "tarifversionenMonate",
    titel: "Abgelöste Tarifversionen",
    gruppe: "branchen_lohn",
    einheit: "monate",
    standard: 36,
    min: 24,
    max: 120,
    startEreignis: "Ende der Gültigkeit bzw. Ablösung der Tarifversion (Tarif-/Branchenwechsel löscht nie)",
    rechtsgrundlage: "Nachweispflicht für abgerechnete Tarifstände (kein Löschen durch Tarif- oder Branchenwechsel)",
    editierbar: true,
    vorlaeufig: true,
    regelId: "AUFB-TARIFVERSION-01",
    felder: Object.freeze(["tarifVerlauf", "tarifversionen"]),
  }),
  korrekturabrechnungenFolgtLohn: Object.freeze({
    key: "korrekturabrechnungenFolgtLohn",
    titel: "Korrekturabrechnungen folgen Lohnklasse",
    gruppe: "branchen_lohn",
    typ: "boolean_fix",
    einheit: "flag",
    standard: true,
    editierbar: false,
    vorlaeufig: true,
    folgtKlasse: "lohnunterlagenMonate",
    startEreignis: "Spiegelt stets die zugeordnete Lohnaufbewahrungsklasse",
    rechtsgrundlage: "Unauflösliche Bindung an die verknüpfte Lohnaufbewahrungsklasse (nie eigenständig kürzbar)",
    regelId: "AUFB-KORREKTUR-LOHN-01",
    felder: Object.freeze(["korrekturen", "korrekturabrechnungen", "monatsabschluss"]),
  }),
});

/* Bekannte Begleitfelder in mandant.aufbewahrung (keine Tippfehler). */
const METADATEN_FELDER = new Set([
  "zuletztGeraeumt",
  "zuletztGesperrt",
  "fristenHistorie",
  "historie",
  "loeschsperren",
]);

const GEFAHR_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const ersetzeSteuerzeichen = (s) => {
  let out = "";
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    out += (c <= 0x1f || (c >= 0x7f && c <= 0x9f)) ? " " : s[i];
  }
  return out;
};
const EMAIL_MUSTER = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const GEHEIMNIS_MUSTER = /\b(?:bearer\s+\S+|sk_[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9]{10,}|token\s*[:=]\s*\S+|secret\s*[:=]\s*\S+|passwort\s*[:=]\s*\S+)\b/gi;
const ZWEI = (n) => String(n).padStart(2, "0");

const hatEigen = (obj, k) => Object.prototype.hasOwnProperty.call(obj, k);
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

function istKalenderTag(s) {
  if (typeof s !== "string") return false;
  const t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!t) return false;
  const j = Number(t[1]);
  const mo = Number(t[2]);
  const d = Number(t[3]);
  if (j < 1970 || j > 2999) return false;
  const dt = new Date(Date.UTC(j, mo - 1, d));
  return dt.getUTCFullYear() === j && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function kalenderTagAus(x) {
  if (typeof x !== "string") return null;
  const t = /^(\d{4}-\d{2}-\d{2})(?:$|T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?)$/.exec(x);
  return t && istKalenderTag(t[1]) ? t[1] : null;
}

function istZeitstempelIso(x) {
  if (typeof x !== "string") return false;
  return /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(x)
    && istKalenderTag(x.slice(0, 10));
}

function minusMonateLokal(isoTag, monate) {
  const tag = kalenderTagAus(isoTag);
  if (!tag) throw new RangeError(`Ungültiges Datum: ${isoTag}`);
  const [j, mo, t] = tag.split("-").map(Number);
  const gesamt = j * 12 + (mo - 1) - monate;
  if (!Number.isSafeInteger(gesamt)) throw new RangeError(`Ungültige Monatsfrist: ${monate}`);
  const jahr = Math.floor(gesamt / 12);
  const monat = gesamt - jahr * 12 + 1;
  const letzterTag = new Date(Date.UTC(jahr, monat, 0)).getUTCDate();
  const jahrText = jahr >= 0 ? String(jahr).padStart(4, "0") : String(jahr);
  return `${jahrText}-${ZWEI(monat)}-${ZWEI(Math.min(t, letzterTag))}`;
}

function minusTageLokal(isoTag, tage) {
  const tag = kalenderTagAus(isoTag);
  if (!tag) throw new RangeError(`Ungültiges Datum: ${isoTag}`);
  const [j, mo, t] = tag.split("-").map(Number);
  const dt = new Date(Date.UTC(j, mo - 1, t - tage));
  return `${String(dt.getUTCFullYear()).padStart(4, "0")}-${ZWEI(dt.getUTCMonth() + 1)}-${ZWEI(dt.getUTCDate())}`;
}

function minusFrist(isoTag, wert, einheit) {
  if (wert === null || wert === undefined) return null;
  return einheit === "tage" ? minusTageLokal(isoTag, wert) : minusMonateLokal(isoTag, wert);
}

function parseGanzzahl(roh) {
  if (typeof roh === "number") {
    return Number.isSafeInteger(roh) ? roh : NaN;
  }
  if (typeof roh === "string" && /^\d+$/.test(roh)) {
    const n = Number(roh);
    return Number.isSafeInteger(n) ? n : NaN;
  }
  return NaN;
}

function einheitText(einheit) {
  return einheit === "tage" ? "Tage" : "Monate";
}

function textOhnePii(wert, maxLen, ersatz = "") {
  if (typeof wert !== "string") return ersatz;
  const sauber = ersetzeSteuerzeichen(wert)
    .replace(/\s+/g, " ")
    .replace(EMAIL_MUSTER, "[redigiert]")
    .replace(GEHEIMNIS_MUSTER, "[redigiert]")
    .replace(/@/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
  return sauber || ersatz;
}

/**
 * Setzt eine einzelne Klasse, eine Gruppe („kern“, „kommunikation“,
 * „branchen_lohn“) oder alle Klassen auf die freigegebenen Vorgaben zurück.
 * @param {string} [kategorie]
 * @returns {Record<string, number | boolean | null>}
 */
export function fristenAufStandard(kategorie = "alle") {
  /** @type {Record<string, number | boolean | null>} */
  const aus = {};
  if (kategorie === undefined || kategorie === null || kategorie === "alle") {
    for (const [k, def] of Object.entries(BETRIEB_FRIST_KLASSEN)) aus[k] = def.standard;
    return aus;
  }
  if (typeof kategorie !== "string" || GEFAHR_SCHLUESSEL.has(kategorie)) {
    throw new RangeError("Ungültige Fristenkategorie.");
  }
  if (kategorie === "kern" || kategorie === "kommunikation" || kategorie === "branchen_lohn") {
    for (const [k, def] of Object.entries(BETRIEB_FRIST_KLASSEN)) {
      if (def.gruppe === kategorie) aus[k] = def.standard;
    }
    return aus;
  }
  if (hatEigen(BETRIEB_FRIST_KLASSEN, kategorie)) {
    aus[kategorie] = BETRIEB_FRIST_KLASSEN[kategorie].standard;
    return aus;
  }
  throw new RangeError(`Unbekannte Fristenkategorie: ${kategorie}`);
}

/**
 * Prüft eine Fristeneingabe streng gegen Minima, Obergrenzen und feste Regeln.
 * Verkürzungen unter das gesetzliche/fachliche Minimum werden abgewiesen.
 * `null`, `0`, leer oder „unbegrenzt“ gelten niemals als unbegrenzt.
 * @param {any} eingabe
 * @param {{ bisher?: any, mandant?: any }} [optionen]
 * @returns {{ ok: boolean, werte: Record<string, number | boolean | null> | null, fehler: string[], verkuerzungen: Array<object> }}
 */
export function validiereBetriebsFristen(eingabe, { bisher = null, mandant = null } = {}) {
  if (!istObjekt(eingabe)) {
    return {
      ok: false,
      werte: null,
      fehler: ["Fristeneingabe muss ein Objekt sein."],
      verkuerzungen: [],
    };
  }
  const bisherObj = istObjekt(bisher) ? bisher : (istObjekt(mandant && mandant.aufbewahrung) ? mandant.aufbewahrung : {});
  /** @type {Record<string, number | boolean | null>} */
  const werte = {};
  /** @type {string[]} */
  const fehler = [];
  /** @type {Array<object>} */
  const verkuerzungen = [];

  for (const k of Object.keys(eingabe)) {
    if (GEFAHR_SCHLUESSEL.has(k)) {
      fehler.push(`Unzulässiger Schlüssel in Fristeneingabe: ${k}.`);
      continue;
    }
    if (!hatEigen(BETRIEB_FRIST_KLASSEN, k) && !METADATEN_FELDER.has(k)) {
      fehler.push(`Unbekannte Fristenklasse: ${k}.`);
    }
  }

  for (const [k, def] of Object.entries(/** @type {Record<string, any>} */ (BETRIEB_FRIST_KLASSEN))) {
    if (def.typ === "boolean_fix") {
      if (hatEigen(eingabe, k) && eingabe[k] !== undefined && eingabe[k] !== true) {
        fehler.push(`${k}: Diese Bindung ist fest aktiviert und darf nicht abgeschaltet werden.`);
      }
      werte[k] = true;
      continue;
    }

    const hatInEingabe = hatEigen(eingabe, k);
    const hatInBisher = hatEigen(bisherObj, k);
    const roh = hatInEingabe ? eingabe[k] : (hatInBisher ? bisherObj[k] : undefined);
    const eLabel = einheitText(def.einheit);

    if (roh === undefined) {
      werte[k] = def.standard;
    } else if (roh === null || (roh === "" && def.standard === null)) {
      if (def.standard === null) {
        werte[k] = null;
      } else {
        fehler.push(`${k}: „null“ oder leer ist nicht zulässig (keine unbegrenzte Aufbewahrung; erlaubt sind ${def.min} bis ${def.max} ${eLabel}).`);
        werte[k] = def.standard;
      }
    } else {
      const n = parseGanzzahl(roh);
      if (!Number.isSafeInteger(n)) {
        fehler.push(`${k}: Muss eine ganze Zahl von ${def.min} bis ${def.max} ${eLabel} sein (keine unbegrenzte Speicherung).`);
        werte[k] = def.standard;
      } else if (n < def.min) {
        fehler.push(`${k}: ${n} ${eLabel} unterschreitet die Mindestfrist von ${def.min} ${eLabel} (${def.rechtsgrundlage}).`);
        werte[k] = n;
      } else if (n > def.max) {
        fehler.push(`${k}: ${n} ${eLabel} überschreitet die Obergrenze von ${def.max} ${eLabel} (keine unbegrenzte Speicherung ohne Rechtsgrundlage).`);
        werte[k] = n;
      } else {
        werte[k] = n;
      }
    }

    const altRoh = hatInBisher ? parseGanzzahl(bisherObj[k]) : NaN;
    const vergleichAlt = Number.isSafeInteger(altRoh) && altRoh >= def.min && altRoh <= def.max
      ? altRoh
      : (typeof def.standard === "number" ? def.standard : null);
    if (typeof werte[k] === "number" && Number.isSafeInteger(werte[k]) && typeof vergleichAlt === "number" && werte[k] < vergleichAlt) {
      verkuerzungen.push({
        klasse: k,
        titel: def.titel,
        gruppe: def.gruppe,
        einheit: def.einheit,
        vorher: vergleichAlt,
        nachher: werte[k],
        differenz: vergleichAlt - werte[k],
        vorlaeufig: Boolean(def.vorlaeufig),
      });
    }
  }

  return {
    ok: fehler.length === 0,
    werte,
    fehler,
    verkuerzungen,
  };
}

function aktiveSperrenFuerVorschau(mandant, klasse, felder, heute) {
  const liste = hatEigen(mandant || {}, "loeschsperren")
    ? (Array.isArray(mandant.loeschsperren) ? mandant.loeschsperren : [])
    : (istObjekt(mandant && mandant.aufbewahrung) && Array.isArray(mandant.aufbewahrung.loeschsperren)
      ? mandant.aufbewahrung.loeschsperren
      : []);
  const mandantId = mandant && mandant.id !== undefined ? String(mandant.id) : null;
  return liste.filter((s) => {
    if (!istObjekt(s) || s.status !== "aktiv") return false;
    if (mandantId && s.mandantId !== undefined && String(s.mandantId) !== mandantId) return false;
    const ab = kalenderTagAus(s.gueltigAb);
    if (ab && ab > heute) return false;
    const bis = s.gueltigBis ? kalenderTagAus(s.gueltigBis) : null;
    if (bis && heute > bis) return false;
    if (s.umfang === "betrieb") return true;
    const dk = Array.isArray(s.datenklassen) ? s.datenklassen.map(String) : [];
    if (dk.includes("*") || dk.includes("alle") || dk.includes(klasse)) return true;
    if (Array.isArray(felder) && felder.some((f) => dk.includes(f))) return true;
    return (s.umfang === "person" || s.umfang === "vorgang") && dk.length === 0;
  });
}

function datumAusObjekt(e, feldListe) {
  if (!istObjekt(e)) return null;
  for (const f of feldListe) {
    const tag = kalenderTagAus(e[f]);
    if (tag) return tag;
  }
  return null;
}

function zaehleEintraegeBisStichtag(klasse, mandant, stichtag, heute) {
  if (!stichtag || !istObjekt(mandant)) return { faellig: 0, offen: 0 };
  const listeVon = (feld) => (Array.isArray(mandant[feld]) ? mandant[feld] : []);
  const schluesselTag = (k) => {
    const teil = String(k).split("|")[1] || "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(teil)) return istKalenderTag(teil) ? teil : null;
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(teil)) {
      const [j, mo] = teil.split("-").map(Number);
      return new Date(Date.UTC(j, mo, 0)).toISOString().slice(0, 10);
    }
    return null;
  };
  let faellig = 0;
  let offen = 0;

  switch (klasse) {
    case "plandatenMonate": {
      for (const f of ["abweichungen", "erfassung", "einstempeln", "istEingefroren", "entwurfAbweichungen", "einsatzbereiche", "einsatzortAm"]) {
        const obj = mandant[f];
        if (!istObjekt(obj)) continue;
        for (const k of Object.keys(obj)) {
          const tag = schluesselTag(k);
          if (tag && tag < stichtag) faellig++;
        }
      }
      for (const c of listeVon("aenderungen")) {
        const tag = datumAusObjekt(c, ["datum", "zeit"]);
        if (tag && tag < stichtag) faellig++;
      }
      return { faellig, offen };
    }
    case "stammdatenMonate": {
      for (const p of listeVon("personen")) {
        if (!istObjekt(p) || !p.austritt || p.anonym === true) continue;
        const tag = kalenderTagAus(p.austritt);
        if (tag && tag <= stichtag) faellig++;
      }
      return { faellig, offen };
    }
    case "gruendeMonate": {
      for (const a of listeVon("abwesenheiten")) {
        if (!istObjekt(a) || !(String(a.notiz || "").trim() || String(a.grund || "").trim())) continue;
        const tag = datumAusObjekt(a, ["bis", "von"]);
        if (tag && tag < stichtag) faellig++;
      }
      for (const a of listeVon("anfragen")) {
        if (!istObjekt(a) || (a.typ || "abwesenheit") !== "abwesenheit" || !String(a.text || "").trim()) continue;
        const tag = datumAusObjekt(a, ["bis", "von"]);
        if (tag && tag < stichtag) faellig++;
      }
      return { faellig, offen };
    }
    case "lohnunterlagenMonate": {
      const ma = mandant.monatsabschluss;
      if (istObjekt(ma)) {
        for (const [mon, e] of Object.entries(ma)) {
          if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mon) || !istObjekt(e)) continue;
          const ende = `${mon}-31`;
          if (ende < stichtag && Array.isArray(e.revisionen)) {
            faellig += e.revisionen.filter((r) => istObjekt(r) && Array.isArray(r.zeilen)).length;
          }
        }
      }
      return { faellig, offen };
    }
    case "planhistorieMonate": {
      for (const f of ["veroeffentlichung", "entwuerfe"]) {
        const obj = mandant[f];
        if (!istObjekt(obj)) continue;
        for (const k of Object.keys(obj)) {
          const tag = schluesselTag(`x|${k}`);
          if (tag && tag < stichtag) faellig++;
        }
      }
      return { faellig, offen };
    }
    case "mitteilungenMonate": {
      for (const f of ["nachrichten", "mitteilungen"]) {
        for (const e of listeVon(f)) {
          if (!istObjekt(e)) continue;
          const art = String(e.art || e.typ || e.kategorie || "").toLowerCase();
          if (art === "wachbuch" || art === "objektbericht" || art === "objektberichte") { offen++; continue; }
          const tag = datumAusObjekt(e, ["zeit", "erstelltAm", "datum"]);
          if (tag && tag < stichtag) faellig++;
        }
      }
      return { faellig, offen };
    }
    case "aushaengeTageNachAblauf": {
      for (const e of listeVon("aushaenge")) {
        if (!istObjekt(e)) continue;
        const ablauf = datumAusObjekt(e, ["gueltigBis", "ablauf", "ablaufAm"]);
        if (!ablauf) continue;
        if (ablauf >= heute) { offen++; continue; }
        if (ablauf < stichtag) faellig++;
      }
      return { faellig, offen };
    }
    case "aushaengeOhneAblaufMonate": {
      for (const e of listeVon("aushaenge")) {
        if (!istObjekt(e)) continue;
        if (datumAusObjekt(e, ["gueltigBis", "ablauf", "ablaufAm"])) continue;
        const start = datumAusObjekt(e, ["veroeffentlichtAm", "erstelltAm", "zeit", "datum", "von"]);
        if (start && start < stichtag) faellig++;
      }
      return { faellig, offen };
    }
    case "wuenscheMonate": {
      for (const e of listeVon("wuensche")) {
        if (!istObjekt(e)) continue;
        const tag = datumAusObjekt(e, ["bis", "datum", "zeit", "von"]) || (e.monat ? schluesselTag(`x|${e.monat}`) : null);
        if (tag && tag < stichtag) faellig++;
      }
      return { faellig, offen };
    }
    case "schichttauschMonate": {
      for (const e of listeVon("tausch")) {
        if (!istObjekt(e)) continue;
        if (e.status === "offen" || !e.status) { offen++; continue; }
        const tag = datumAusObjekt(e, ["entschiedenAm", "abgeschlossenAm", "bis", "datum", "zeit"]);
        if (tag && tag < stichtag) faellig++;
      }
      for (const e of listeVon("anfragen")) {
        if (!istObjekt(e) || e.typ !== "tausch") continue;
        if (!e.status || e.status === "offen" || e.status === "ausstehend") { offen++; continue; }
        const tag = datumAusObjekt(e, ["entschiedenAm", "abgeschlossenAm", "bis", "datum", "zeit", "von"]);
        if (tag && tag < stichtag) faellig++;
      }
      return { faellig, offen };
    }
    case "antraegeZurueckgezogenMonate": {
      for (const e of listeVon("anfragen")) {
        if (!istObjekt(e)) continue;
        if (e.status !== "zurueckgezogen" && e.status !== "abgelehnt" && e.status !== "storniert") continue;
        const tag = datumAusObjekt(e, ["zurueckgezogenAm", "abgelehntAm", "entschiedenAm", "zeit", "bis", "von"]);
        if (tag && tag < stichtag) faellig++;
      }
      return { faellig, offen };
    }
    case "abwesenheitsantraegeMonate": {
      for (const e of listeVon("anfragen")) {
        if (!istObjekt(e) || (e.typ || "abwesenheit") !== "abwesenheit") continue;
        if (e.status === "zurueckgezogen" || e.status === "abgelehnt" || e.status === "storniert") continue;
        if (e.status === "offen" || e.status === "ausstehend") { offen++; continue; }
        const tag = datumAusObjekt(e, ["bis", "von"]);
        if (tag && tag < stichtag) faellig++;
      }
      return { faellig, offen };
    }
    case "uebergabenMonate": {
      for (const f of ["uebergaben", "dienstbuch"]) {
        for (const e of listeVon(f)) {
          if (!istObjekt(e)) continue;
          if (e.offen === true || e.status === "offen") { offen++; continue; }
          const tag = datumAusObjekt(e, ["datum", "zeit"]);
          if (tag && tag < stichtag) faellig++;
        }
      }
      return { faellig, offen };
    }
    case "notrufeTageNachAbschluss": {
      for (const e of listeVon("notrufe")) {
        if (!istObjekt(e)) continue;
        const abschluss = datumAusObjekt(e, ["bestaetigt"]);
        if (!abschluss || e.offen === true || e.status === "offen" || e.sperre === true) { offen++; continue; }
        if (abschluss < stichtag) faellig++;
      }
      return { faellig, offen };
    }
    case "systembenachrichtigungenTage": {
      for (const f of ["benachrichtigungen", "systembenachrichtigungen"]) {
        for (const e of listeVon(f)) {
          if (!istObjekt(e)) continue;
          const tag = datumAusObjekt(e, ["zeit", "erstelltAm", "datum"]);
          if (tag && tag < stichtag) faellig++;
        }
      }
      return { faellig, offen };
    }
    case "moduldatenMonate": {
      for (const f of ["postenPlan", "bereichsPlan", "bereitschaft", "funktionsPlan", "rotationen", "tourenPlan", "wellenPlan", "wechselPlan"]) {
        const obj = mandant[f];
        if (!istObjekt(obj)) continue;
        for (const [k, v] of Object.entries(obj)) {
          const tag = f === "rotationen" && istObjekt(v) ? kalenderTagAus(v.bis) : schluesselTag(k);
          if (f === "rotationen" && istObjekt(v) && !tag) { offen++; continue; }
          if (tag && tag < stichtag) faellig++;
        }
      }
      return { faellig, offen };
    }
    case "modulprotokollMonate": {
      const prot = mandant.einstellungen && Array.isArray(mandant.einstellungen.modulprotokoll)
        ? mandant.einstellungen.modulprotokoll
        : [];
      for (const e of prot) {
        const tag = datumAusObjekt(e, ["am", "zeit", "datum"]);
        if (tag && tag < stichtag) faellig++;
      }
      return { faellig, offen };
    }
    case "qualifikationenAbgelaufenMonate": {
      const pruefe = (e) => {
        if (!istObjekt(e)) return;
        const ablauf = datumAusObjekt(e, ["ablauf", "gueltigBis"]);
        if (!ablauf || ablauf >= heute) { offen++; return; }
        if (ablauf < stichtag) faellig++;
      };
      for (const e of listeVon("qualifikationsnachweise")) pruefe(e);
      for (const p of listeVon("personen")) {
        if (!istObjekt(p)) continue;
        for (const e of (Array.isArray(p.qualifikationsnachweise) ? p.qualifikationsnachweise : [])) pruefe(e);
        for (const e of (Array.isArray(p.nachweise) ? p.nachweise : [])) pruefe(e);
      }
      return { faellig, offen };
    }
    case "unterweisungenMonate": {
      const pruefe = (e) => {
        if (!istObjekt(e)) return;
        const gueltigBis = datumAusObjekt(e, ["gueltigBis", "ablauf"]);
        if (e.status === "aktiv" || (gueltigBis && gueltigBis >= heute)) { offen++; return; }
        const tag = gueltigBis || datumAusObjekt(e, ["abgeloestAm", "datum", "durchgefuehrtAm"]);
        if (tag && tag < stichtag) faellig++;
      };
      for (const e of listeVon("unterweisungen")) pruefe(e);
      for (const p of listeVon("personen")) {
        if (!istObjekt(p)) continue;
        for (const e of (Array.isArray(p.unterweisungen) ? p.unterweisungen : [])) pruefe(e);
      }
      return { faellig, offen };
    }
    case "beauftragungenMonate": {
      const pruefe = (e) => {
        if (!istObjekt(e)) return;
        const ende = datumAusObjekt(e, ["widerrufenAm", "beendetAm", "ende", "gueltigBis"]);
        if (!ende || ende >= heute || e.status === "aktiv") { offen++; return; }
        if (ende < stichtag) faellig++;
      };
      for (const e of listeVon("beauftragungen")) pruefe(e);
      for (const p of listeVon("personen")) {
        if (!istObjekt(p)) continue;
        for (const e of (Array.isArray(p.beauftragungen) ? p.beauftragungen : [])) pruefe(e);
      }
      return { faellig, offen };
    }
    case "wachbuchMonate": {
      const w = mandant.wachbuch;
      if (istObjekt(w)) {
        for (const [k, v] of Object.entries(w)) {
          const tag = datumAusObjekt(v, ["datum", "zeit"]) || schluesselTag(k);
          if (tag && tag < stichtag) faellig++;
        }
      } else if (Array.isArray(w)) {
        for (const e of w) {
          const tag = datumAusObjekt(e, ["datum", "zeit"]);
          if (tag && tag < stichtag) faellig++;
        }
      }
      return { faellig, offen };
    }
    case "objektberichteMonate": {
      for (const f of ["objektberichte", "objektbericht", "revierPlan"]) {
        const w = mandant[f];
        if (Array.isArray(w)) {
          for (const e of w) {
            const tag = datumAusObjekt(e, ["datum", "zeit"]);
            if (tag && tag < stichtag) faellig++;
          }
        } else if (istObjekt(w)) {
          for (const [k, v] of Object.entries(w)) {
            const tag = datumAusObjekt(v, ["datum", "zeit"]) || schluesselTag(k);
            if (tag && tag < stichtag) faellig++;
          }
        }
      }
      return { faellig, offen };
    }
    case "tarifversionenMonate": {
      for (const f of ["tarifVerlauf", "tarifversionen"]) {
        for (const e of listeVon(f)) {
          if (!istObjekt(e)) continue;
          const ende = datumAusObjekt(e, ["gueltigBis", "abgeloestAm", "ende"]);
          if (!ende || ende >= heute || e.aktiv === true) { offen++; continue; }
          if (ende < stichtag) faellig++;
        }
      }
      return { faellig, offen };
    }
    default:
      return { faellig: 0, offen: 0 };
  }
}

/**
 * Berechnet eine rein lesende Auswirkungsvorschau für geänderte Fristen.
 * Keine Veränderung am Mandanten und keine automatische Massenlöschung.
 * @param {any} mandant
 * @param {any} neuFristen
 * @param {string} heuteIso
 */
export function fristenAenderungVorschau(mandant, neuFristen, heuteIso) {
  const heute = kalenderTagAus(heuteIso);
  if (!heute) {
    return {
      ok: false,
      fehler: [`Ungültiges Bezugsdatum: ${String(heuteIso)}`],
      stichtagHeute: null,
      verkuerzungen: [],
      klassen: {},
      gesamtZusaetzlichFaellig: 0,
      gesamtGesperrt: 0,
      keineMassenloeschung: true,
      warnungen: [],
    };
  }
  const altRoh = istObjekt(mandant && mandant.aufbewahrung) ? mandant.aufbewahrung : {};
  const pruefungNeu = validiereBetriebsFristen(neuFristen, { bisher: altRoh, mandant });
  if (!pruefungNeu.ok || !pruefungNeu.werte) {
    return {
      ok: false,
      fehler: pruefungNeu.fehler,
      stichtagHeute: heute,
      verkuerzungen: pruefungNeu.verkuerzungen,
      klassen: {},
      gesamtZusaetzlichFaellig: 0,
      gesamtGesperrt: 0,
      keineMassenloeschung: true,
      warnungen: [],
    };
  }

  /** @type {Record<string, any>} */
  const klassen = {};
  /** @type {string[]} */
  const warnungen = [];
  let gesamtZusaetzlichFaellig = 0;
  let gesamtGesperrt = 0;

  for (const [k, def] of Object.entries(/** @type {Record<string, any>} */ (BETRIEB_FRIST_KLASSEN))) {
    if (def.typ === "boolean_fix") {
      klassen[k] = {
        klasse: k,
        titel: def.titel,
        gruppe: def.gruppe,
        einheit: def.einheit,
        vorherFrist: true,
        nachherFrist: true,
        folgtKlasse: def.folgtKlasse,
        neuFaellig: 0,
        gesperrtDurchSperre: 0,
        gesperrtDurchOffen: 0,
        loeschbarSofort: 0,
      };
      continue;
    }

    const altZahl = hatEigen(altRoh, k) ? parseGanzzahl(altRoh[k]) : NaN;
    const vorherFrist = Number.isSafeInteger(altZahl) && altZahl >= def.min && altZahl <= def.max
      ? altZahl
      : def.standard;
    const nachherFrist = pruefungNeu.werte[k];
    const vorherStichtag = typeof vorherFrist === "number" ? minusFrist(heute, vorherFrist, def.einheit) : null;
    const nachherStichtag = typeof nachherFrist === "number" ? minusFrist(heute, nachherFrist, def.einheit) : null;

    const altStand = zaehleEintraegeBisStichtag(k, mandant, vorherStichtag, heute);
    const neuStand = zaehleEintraegeBisStichtag(k, mandant, nachherStichtag, heute);
    const sperren = aktiveSperrenFuerVorschau(mandant, k, def.felder, heute);
    const neuFaellig = Math.max(0, neuStand.faellig - altStand.faellig);
    const gesperrtDurchSperre = sperren.length > 0 ? neuStand.faellig : 0;

    klassen[k] = {
      klasse: k,
      titel: def.titel,
      gruppe: def.gruppe,
      einheit: def.einheit,
      vorherFrist,
      nachherFrist,
      vorherStichtag,
      nachherStichtag,
      faelligVorher: altStand.faellig,
      faelligNachher: neuStand.faellig,
      neuFaellig,
      gesperrtDurchSperre,
      gesperrtDurchOffen: neuStand.offen,
      aktiveSperren: sperren.length,
      vorlaeufig: Boolean(def.vorlaeufig),
      loeschbarSofort: 0,
    };

    gesamtZusaetzlichFaellig += neuFaellig;
    gesamtGesperrt += gesperrtDurchSperre;
  }

  if (pruefungNeu.verkuerzungen.length > 0) {
    warnungen.push("Verkürzungen erfordern eine ausdrückliche Bestätigung und lösen keine sofortige Massenlöschung aus.");
  }
  if (gesamtGesperrt > 0) {
    warnungen.push("Aktive Löschsperren halten betroffene Datensätze unabhängig von der geänderten Frist zurück.");
  }
  if (pruefungNeu.verkuerzungen.some((v) => v.vorlaeufig)) {
    warnungen.push("Mindestens eine verkürzte Klasse ist vorläufig oder rechtlich offen — sie löscht vor Bestätigung nichts.");
  }

  return {
    ok: true,
    fehler: [],
    stichtagHeute: heute,
    verkuerzungen: pruefungNeu.verkuerzungen,
    klassen,
    gesamtZusaetzlichFaellig,
    gesamtGesperrt,
    keineMassenloeschung: true,
    warnungen,
  };
}

/**
 * Hängt einen versionierten, PII- und geheimnisfreien Änderungseintrag an
 * `mandant.aufbewahrung.fristenHistorie` an (rein, ohne Seiteneffekte).
 * @param {any} mandant
 * @param {{ vorher?: any, nachher?: any, durch?: string, rolle?: string, grundlage?: string, bestaetigt?: boolean, zeitIso?: string }} eintrag
 */
export function fristenHistorieAnhaengen(mandant, {
  vorher = null,
  nachher = null,
  durch = "system",
  rolle = "unbekannt",
  grundlage = "",
  bestaetigt = false,
  zeitIso = "",
} = {}) {
  if (!istObjekt(mandant)) {
    return { ok: false, fehler: ["Mandant muss ein Objekt sein."], mandant: null, eintrag: null };
  }
  if (!istZeitstempelIso(zeitIso)) {
    return { ok: false, fehler: ["zeitIso muss ein gültiger ISO-Zeitstempel sein."], mandant: null, eintrag: null };
  }
  const altAufb = istObjekt(mandant.aufbewahrung) ? mandant.aufbewahrung : {};
  const altHist = Array.isArray(altAufb.fristenHistorie) && altAufb.fristenHistorie.length > 0
    ? altAufb.fristenHistorie
    : (Array.isArray(mandant.aufbewahrungHistorie)
      ? mandant.aufbewahrungHistorie
      : (Array.isArray(altAufb.fristenHistorie) ? altAufb.fristenHistorie : []));
  const vorherObj = istObjekt(vorher) ? vorher : altAufb;
  const nachherObj = istObjekt(nachher) ? nachher : {};

  let maxVersion = 0;
  for (const h of altHist) {
    if (istObjekt(h) && Number.isSafeInteger(h.version) && h.version > maxVersion) maxVersion = h.version;
  }

  /** @type {Array<{ klasse: string, einheit: string, vorher: number | boolean | null, nachher: number | boolean | null }>} */
  const aenderungen = [];
  for (const [k, def] of Object.entries(BETRIEB_FRIST_KLASSEN)) {
    const v = hatEigen(vorherObj, k) ? vorherObj[k] : def.standard;
    const n = hatEigen(nachherObj, k) ? nachherObj[k] : v;
    if (v !== n) {
      aenderungen.push({ klasse: k, einheit: def.einheit, vorher: v ?? null, nachher: n ?? null });
    }
  }

  const eintrag = Object.freeze({
    version: maxVersion + 1,
    zeitIso,
    durch: textOhnePii(durch, 120, "system"),
    rolle: textOhnePii(rolle, 60, "unbekannt"),
    grundlage: textOhnePii(grundlage, 300, "keine Angabe"),
    bestaetigt: bestaetigt === true,
    aenderungen: Object.freeze(aenderungen.map((a) => Object.freeze(a))),
  });

  const neuMandant = {
    ...mandant,
    aufbewahrung: {
      ...altAufb,
      fristenHistorie: [...altHist, eintrag],
    },
  };
  return { ok: true, fehler: [], mandant: neuMandant, eintrag };
}
