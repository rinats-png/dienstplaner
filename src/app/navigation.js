/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { kann } from "../lib/fachlogik.js";
import { darf, nurPruefzugang } from "../lib/berechtigung.js";
import { arbeitsplatzModule, planungsModule, sitzungsRolle } from "../module/zugriff.js";
import { betriebsratModuleSichtbar } from "../module/betriebsrat-sicht.js";

/* Navigation der Anwendung (aus dem Abschnitt ANWENDUNG in src/App.jsx). */
export const SPEICHER = "schichtwerk:v5";
export const NAV_BETREIBER = [
  ["mandanten", "Mandanten"], ["selbststarts", "Selbststarts"], ["demos", "Demozugänge"],
  ["neu", "Neuer Mandant"], ["einrichtungszugriff", "Einrichtungszugriff"], ["adressen", "Adressänderungen"],
  ["rechnungen", "Rechnungen"], ["kikosten", "KI-Kosten"], ["rabatte", "Rabatte"], ["tarife", "Tarife"], ["rechner", "Rechner"], ["grosskunden", "Großkunden"], ["pakete", "Pakete"],
  ["meldungen", "Meldungen"], ["sicherungen", "Sicherungen"], ["datenschutzbetreiber", "Datenschutz"], ["loeschbuch", "Löschbuch"],
  ["rueckmeldungen", "Rückmeldungen"], ["dienstmodelle", "Dienstmodelle"],
  ["zweifaktor", "Zwei-Faktor"]];
/**
 * Navigation in sechs Bereichen statt neunzehn Einzelpunkten.
 * Jeder Bereich hat Unterreiter — die Kopfzeile bleibt lesbar, nichts ist versteckt.
 * Beschriftung und Zuordnung nach der verbindlichen Designreferenz (design/referenz/README.md, 2026-12-03): Heute,
 * Planen, Entscheiden, Team, Prüfung, Verwaltung. Die Kennungen (heute, planung, …) und die Rechte blieben dabei gleich.
 */
export const BEREICHE = [
  { id: "heute", label: "Heute", views: [
    ["start", "Start", null],
    ["ablauf", "Ablauf", null],
    ["handbuch", "Handbuch", null],
    ["hilfe", "Hilfe", null],
    /* Übergaben, Dienstbuch und Belastbarkeit brauchen den vollständigen
       Betrieb. Beschäftigte und Betriebsrat bekommen ihn nicht (sicht.mjs) —
       die Ansichten wären für sie leer oder falsch gerechnet. */
    ["uebergabe", "Übergabe", "PAKET:uebergabe|plan.edit.unit"],
    ["meine", "Meine Schichten", "SCHICHT"],
    ["lage", "Lagebild", "plan.view.unit"],
    ["zeitachse", "Zeitachse", "plan.view.unit"],
    /* W3 (2026-12-03): Wachbuch und Bereiche für Beschäftigte und Schichtverantwortung (src/module/arbeitsplatz.js) — nur mit
       wirkendem Modul und nur im Umfang von zugriff.js und Server; Leitung und Planung arbeiten in „Betrieb“. */
    ["module", "Branchenmodule", "MODULARBEIT"],
  ]},
  { id: "planung", label: "Planen", views: [
    ["plan", "Monatsplan", "plan.view.all"],
    ["einsatz", "Personaleinsatz", "plan.view.unit"],
    ["jahr", "Jahresansicht", "plan.view.unit"],
    ["bereitschaft", "Bereitschaft", "plan.view.unit"],
    ["selbstplan", "Selbstplanung", "plan.edit.unit"],
    ["sonder", "Sondereinsätze", "OHNE_BR:plan.view.unit"],   // WP-27: Daten bekommt der Betriebsrat nicht — leer statt irreführend,
    ["folge", "Schichtfolge", "pattern.edit"],
    /* Die Moduloberflächen der Leitung und der Planung (Posten, Bereitschaft, Funktionsbereiche …) lagen nur unten in „Betrieb“.
       Hier stehen sie, sobald ein Modul im Betrieb wirkt (src/module/planung-ansicht.js). Kein neues Recht: der Server entscheidet. */
    ["modulplan", "Branchenmodule", "MODULPLAN"],
  ]},
  { id: "anliegen", label: "Entscheiden", views: [
    ["notrufe", "Notrufe", "plan.view.unit"],
    ["offene", "Offene Schichten", null],
    ["antraege", "Anträge", "req.approve.unit"],
    ["boerse", "Tauschbörse", "req.create"],
    ["wuensche", "Wunschdienste", "SCHICHT_WUNSCH"],
    ["aushang", "Schwarzes Brett", null],
    ["buch", "Dienstbuch", "plan.edit.unit"],
  ]},
  { id: "team", label: "Team", views: [
    ["personal", "Personal", "staff.view"],
    ["quals", "Qualifikationen", "staff.view"],
    ["nachweise", "Nachweise", "staff.view"],
    ["kompetenzen", "Kompetenzen", "staff.view"],
    ["einarbeitung", "Einarbeitung", "staff.view"],
    /* Belastungsverteilung je Person mit Namen, Rangfolge und Ausreißern (Betreiberentscheidung 2026-11-29, P1):
       nicht für den Betriebsrat — er bekommt Summen je Einheit mit Kleingruppenschutz („Auswertung (Betriebsrat)",
       br-auswertung.mjs) und den Plan selbst — und nicht für einen Zugang der Altrolle „kunde" (wie die
       Planer-Verteilung, planerRechte). Die Schichtverantwortung behält den Eintrag (Recht unverändert), sieht nach
       P1-A (entschieden 2026-11-29) aber nur Personen des eigenen Bereichs, nach Namen sortiert, ohne Rangfolge,
       Abweichung vom Mittel, Ausreißer und Warnfarbe (verteilung.jsx). */
    ["verteilung", "Verteilung", "OHNE_BR_KUNDE:staff.view"],
    ["mittel", "Betriebsmittel", "OHNE_BR:plan.view.unit"],
  ]},
  { id: "auswertung", label: "Prüfung", views: [
    ["pruef", "Prüfung", "plan.view.all"],
    /* WP-27: Auswertung für den Betriebsrat — nur Aggregate (audit.view). */
    ["brauswertung", "Auswertung (Betriebsrat)", "BR:audit.view"],
    /* W7: Branchenmodule für den Betriebsrat — nur lesen (Modulstand und Modulprotokoll, src/module/betriebsrat-sicht.js). */
    ["brmodule", "Branchenmodule", "BR_MODULE"],
    ["untergrenzen", "Untergrenzen", "plan.view.unit"],
    ["lenkzeiten", "Lenkzeiten", "OHNE_BR:plan.view.unit"],
    /* R-03: Belastung wie Belastbarkeit erst ab plan.edit.unit — ohne Beschäftigte und Betriebsrat. */
    ["belastung", "Belastung", "plan.edit.unit"],
    ["belastbarkeit", "Belastbarkeit", "plan.edit.unit"],
    ["planstand", "Planstand", "plan.view.unit"],
    /* WP-27 / R-03: Ohne Übergaben (die Betriebsrat und Beschäftigte nicht bekommen) wäre der Nachweis falsch — gesperrt. */
    ["nachweis", "Leistungsnachweis", "plan.edit.unit"],
    ["abrechnung", "Abrechnungsdaten", "account.view.all"],
  ]},
  { id: "verwaltung", label: "Verwaltung", views: [
    /* M-UI-3 (Betreiberentscheidung 2026-11-30 19:32): auch die Planung (eigene Betriebsansicht);
       PB-35: auch der Betriebsrat, ausschließlich für die personenfreie Nur-Lesen-Einsicht in Branchenregelwerke.
       Kein neues Recht: der Server entscheidet weiter (betriebAnsichtErlaubt). */
    ["betrieb", "Betrieb", "BETRIEB"],
    ["dienste", "Dienstarten", "org.edit"],
    ["einstellungen", "Einstellungen", null],
    ["einrichtung", "Einrichtung", "org.edit"],
    ["mitnahme", "Datenmitnahme", "org.edit"],
    /* Die Datenschutzansicht gab es als Baustein seit langem — sie war nur
       nirgends eingehängt und damit für niemanden erreichbar. Aufgefallen
       beim Einbau des Löschlaufs: Die Tour verweist auf „Verwaltung →
       Datenschutz", und dort war nichts. */
    ["datenschutz", "Datenschutz", "org.edit"],
    /* Ohne Recht davor: Impressum und Datenschutzerklärung stehen jeder
       Rolle zu, auch der Aushilfe mit dem Mitarbeiterzugang. */
    ["rechtliches", "Rechtliches", null],
  ]},
];
export const NAV_KUNDE = BEREICHE.flatMap((b) => b.views);

/**
 * Ansicht „Betrieb“ (M-UI-3): die Leitung (org.edit) wie bisher; dazu die Planung, für die App.jsx (Betrieb) eine eigene, schmalere
 * Ansicht zeigt — nur wenn Person UND Zugang die Planung sind (wie die Abzweigung in App.jsx nach der Rolle der Person; ein Zugang
 * einer anderen Rolle bekommt so keine Ansicht). Nur Anzeige und Navigation; Schalten bleibt org.edit, der Server prüft jeden Schreibweg.
 * @param {any} sitz
 */
export function betriebAnsichtErlaubt(sitz) {
  if (!sitz || !sitz.person) return false;
  if (darf(sitz, "org.edit")) return true;
  const zugang = typeof sitz.zugangRolle === "string" && sitz.zugangRolle ? sitz.zugangRolle : sitz.person.rolle;
  return (sitz.person.rolle === "planer" && zugang === "planer")
    || (sitz.person.rolle === "betriebsrat" && zugang === "betriebsrat");
}

/** Darf diese Sitzung die Ansicht öffnen? Die dritte Spalte in BEREICHE. */
/**
 * Beschriftung des Telefon-Eintrags „module“ (Mehr-Zeile und Blatttitel) aus arbeitsplatzModule(sitz) — W7-Bitte:
 * nur Wachbuch → „Wachbuch“, nur Bereichsplan → „Bereiche“, beides → „Wachbuch und Bereiche“. Unterzeile je Rolle
 * wie die Erklärtexte in src/module/arbeitsplatz.js (Beschäftigte tragen ein, Schichtverantwortung liest).
 * @param {any} sitz @returns {{ titel: string, unten: string }}
 */
export function modulArbeitBeschriftung(sitz) {
  const ids = arbeitsplatzModule(sitz);
  const wb = ids.includes("wachbuch"), bp = ids.includes("bereichsplan");
  const ma = ids.length > 0 && sitzungsRolle(sitz) === "mitarbeiter";
  const wbText = ma ? "Deine Einträge, Eintragen am eingeteilten Posten" : "Einträge deiner Einheit (nur lesen)";
  if (wb && bp) return { titel: "Wachbuch und Bereiche", unten: ma ? wbText : "Wachbuch lesen, Bereiche deiner Einheit zuordnen" };
  if (bp) return { titel: "Bereiche", unten: "Zuordnung deiner Einheit" };
  return { titel: "Wachbuch", unten: wbText };
}

export function ansichtErlaubt(sitz, recht) {
  /* WP-27: „BR:recht" nur für den Betriebsrat mit dem Recht; „OHNE_BR:recht"
     nicht für ihn — dort fehlen ihm die Daten, die Ansicht wäre falsch oder leer. */
  if (recht && recht.startsWith("BR:")) {
    const zugang = typeof sitz.zugangRolle === "string" && sitz.zugangRolle ? sitz.zugangRolle : null;
    return sitz.person.rolle === "betriebsrat" && (!zugang || zugang === "betriebsrat") && darf(sitz, recht.slice(3));
  }
  if (recht && recht.startsWith("OHNE_BR:")) return sitz.person.rolle !== "betriebsrat" && darf(sitz, recht.slice(8));
  /* P1 (2026-11-29): zusätzlich nicht für einen Zugang der Altrolle „kunde" — auch nicht mit gewählter Leitungsperson. */
  if (recht && recht.startsWith("OHNE_BR_KUNDE:"))
    return sitz.person.rolle !== "betriebsrat" && sitz.zugangRolle !== "kunde" && darf(sitz, recht.slice(14));
  if (recht === "SCHICHT") return sitz.person.imSchichtdienst !== false;   // Geschäftszimmer fährt keine Schicht
  /* Wünsche speichert der Prüfzugang nicht (Server: 403). */
  if (recht === "SCHICHT_WUNSCH") return sitz.person.imSchichtdienst !== false && !nurPruefzugang(sitz);
  if (recht === "BETRIEB") return betriebAnsichtErlaubt(sitz);
  if (recht === "MODULARBEIT") return arbeitsplatzModule(sitz).length > 0;
  if (recht === "MODULPLAN") return planungsModule(sitz).length > 0;
  if (recht === "BR_MODULE") return betriebsratModuleSichtbar(sitz);
  if (recht && recht.startsWith("PAKET:")) {
    const [paket, zusatz] = recht.slice(6).split("|");
    return kann(sitz.mandant, paket) && (!zusatz || darf(sitz, zusatz));
  }
  return !recht || darf(sitz, recht);
}


/**
 * Darf diese Sitzung die Urlaubshinweise anlegen? Der Lauf ändert fremde
 * Personen (`urlaubshinweis`) und legt Mitteilungen an — das darf nur, wem
 * der Server den vollen Schreibumfang meldet (`zugang.schreiben`, aus
 * GET /api/bestand: Leitung, Planung). Vorher genügte das Recht
 * req.approve.unit; damit lief der Lauf auch bei der Schichtverantwortung
 * (Schreibumfang „einheit"), und jede ihrer Anmeldungen endete mit
 * 403 „Keine Schreibberechtigung" — der Server lehnte zu Recht ab.
 */
export function urlaubshinweiseAnlegen(sitz, zugang) {
  if (!sitz || sitz.rolle === "betreiber" || !zugang || zugang.schreiben !== "voll") return false;
  return darf(sitz, "req.approve.unit") || darf(sitz, "org.edit");
}
