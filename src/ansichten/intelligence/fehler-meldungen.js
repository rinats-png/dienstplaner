/* ==========================================================================
   FEHLERMELDUNGEN DER AKTIVEN ANSICHTEN (W31-04)

   Reines Hilfsmodul ohne React, ohne Netz, ohne Konsole und ohne interne
   Details: bildet bekannte HTTP-Status sowie fest vorgegebene Server-Codes
   und -Gründe (`code`/`grund` in `r.daten`) auf verständliche, einheitliche
   deutsche Nutzermeldungen ab. Unbekannte Werte werden nie übernommen.
   ========================================================================== */

const KONTINGENT_GRUENDE = new Set([
  "credits",
  "budget",
  "betrieb_tag",
  "betrieb_stunde",
  "gesamt_tag",
  "gesamt_hart_kosten",
  "gesamt_hart_monat",
  "kosten",
]);

const AUS_CODES = new Set([
  "KI_AUS",
  "KI_FUNKTION",
  "KI_NICHT_GEFUNDEN",
  "KI_PAUSIERT",
  "KI_NICHT_FREIGEGEBEN",
]);

const PERSONEN_RATEN_GRUENDE = new Set([
  "person_stunde",
  "person_tag",
  "klasse_a_stunde",
]);

export const FEHLER_GRUENDE_TEXTE = Object.freeze({
  kontingent: "Das Kontingent ist ausgeschöpft. Es erfolgt keine automatische kostenpflichtige Nachbuchung. Bitte die Leitung oder Verwaltung prüfen lassen.",
  gateGeschlossen: "Diese Funktion ist derzeit noch nicht freigegeben.",
  parallel: "Es laufen bereits mehrere Anfragen für diesen Betrieb gleichzeitig. Bitte kurz warten und erneut versuchen.",
  kostenfenster: "Die kurzfristige Auslastungsgrenze ist erreicht. Bitte einige Minuten warten und erneut versuchen.",
  gleicheAnfrage: "Diese Anfrage wurde gerade mehrfach gestellt. Bitte einige Minuten warten, bevor du sie erneut abrufst.",
  personenRate: "Du hast in kurzer Zeit sehr viele Anfragen gestellt. Bitte kurz warten und erneut versuchen.",
  tageslimit: "Das tägliche Nutzungslimit ist erreicht. Bitte morgen erneut versuchen oder die Leitung informieren.",
  zuViele: "Zu viele Anfragen in kurzer Zeit. Bitte kurz warten.",
  verboten: "Diese Funktion steht für deine Rolle oder deinen Tarif derzeit nicht zur Verfügung.",
  aus: "Diese Funktion ist derzeit nicht freigeschaltet oder pausiert.",
});

const feldText = (daten, schluessel) => (
  daten && typeof daten === "object" && !Array.isArray(daten) && typeof daten[schluessel] === "string"
    ? daten[schluessel].trim()
    : ""
);

/** Erkennt Abbruch- und Zeitüberschreitungsfehler aus `fetch`. */
export const istZeitfehler = (err) => Boolean(err && (err.name === "AbortError" || err.name === "TimeoutError"));

/**
 * Liefert eine kuratierte Nutzermeldung für bekannte HTTP-Status (`402`, `403`,
 * `404`, `429`) sowie `GATE_GESCHLOSSEN` (auch bei `503`), sonst `null`.
 * Aktuelle Routen geben bei Credit-Sperre `404` und bei Bremse `429` ohne
 * `code`/`grund` zurück; strukturierte Codes/Gründe werden zusätzlich abgedeckt.
 */
export function strukturiertenFehlerText(antwort, status, texte = {}) {
  const daten = antwort && typeof antwort === "object" ? antwort.daten : null;
  const code = feldText(daten, "code");
  const grund = feldText(daten, "grund");
  const t = texte && typeof texte === "object" ? texte : {};

  if ((code === "GATE_GESCHLOSSEN" || grund === "GATE_GESCHLOSSEN") && (status === 403 || status === 404 || status === 503)) {
    return t.gateGeschlossen || FEHLER_GRUENDE_TEXTE.gateGeschlossen;
  }
  if (status === 402) {
    return t.kontingent || FEHLER_GRUENDE_TEXTE.kontingent;
  }
  if (status === 429) {
    if (code === "KI_KONTINGENT" || KONTINGENT_GRUENDE.has(grund)) {
      return t.kontingent || FEHLER_GRUENDE_TEXTE.kontingent;
    }
    if (grund === "parallel") return FEHLER_GRUENDE_TEXTE.parallel;
    if (grund === "kostenfenster") return FEHLER_GRUENDE_TEXTE.kostenfenster;
    if (grund === "gleiche_anfrage") return FEHLER_GRUENDE_TEXTE.gleicheAnfrage;
    if (PERSONEN_RATEN_GRUENDE.has(grund)) return FEHLER_GRUENDE_TEXTE.personenRate;
    if (grund === "tageslimit") return FEHLER_GRUENDE_TEXTE.tageslimit;
    return t.zuViele || FEHLER_GRUENDE_TEXTE.zuViele;
  }
  if (status === 403) {
    if (code === "KI_PAUSIERT" || code === "KI_NICHT_FREIGEGEBEN") {
      return t.aus || FEHLER_GRUENDE_TEXTE.aus;
    }
    return t.verboten || FEHLER_GRUENDE_TEXTE.verboten;
  }
  if (status === 404) {
    if (AUS_CODES.has(code)) return t.aus || FEHLER_GRUENDE_TEXTE.aus;
    return t.aus || FEHLER_GRUENDE_TEXTE.aus;
  }
  return null;
}
