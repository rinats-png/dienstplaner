/* ==========================================================================
   Personalimport aus Datei: Vorlage zum Herunterladen (17.12.2026)

   Wer einen Betrieb einrichtet, hat die Liste meist in einer Tabelle und trifft die Überschriften nicht. Die Vorlage ist eine
   CSV-Datei (Semikolon, UTF-8 mit Markierung, Excel öffnet sie ohne Nachfrage) NUR mit den Überschriften, die der Import
   sicher erkennt (server/lib/import/personen.mjs: Überschrift = Name des Feldes, Stufe „sicher“). Keine Beispielzeilen: Sie
   würden sonst als Personen übernommen.
   ========================================================================== */
/* Kein Import aus server/lib/import/personen.mjs: Die Datei zieht node:crypto nach und bricht den Browserbau. Dass Vorlage und
   Felder des Imports zusammenpassen, prüft pruefungen/import-vorlage.test.js (VORLAGE_REIHENFOLGE gegen FELDER). */

/** Überschrift je Feld des Imports, in der Reihenfolge der Importmaske. */
export const VORLAGE_UEBERSCHRIFTEN = Object.freeze({
  nachname: "Nachname", vorname: "Vorname", einheit: "Einheit", personalnummer: "Personalnummer", email: "E-Mail",
  funktion: "Funktion", wochenstunden: "Wochenstunden", urlaubsanspruch: "Urlaubsanspruch", eintritt: "Eintritt",
  standort: "Standort", qualifikationen: "Qualifikationen",
});
export const VORLAGE_REIHENFOLGE = Object.freeze(["nachname", "vorname", "einheit", "personalnummer", "email", "funktion",
  "wochenstunden", "urlaubsanspruch", "eintritt", "standort", "qualifikationen"]);
export const VORLAGE_DATEINAME = "personal-import-vorlage.csv";
export const VORLAGE_MIME = "text/csv;charset=utf-8";

/** Inhalt der Vorlage: eine Kopfzeile, nichts sonst. */
export function importVorlage() {
  return "﻿" + VORLAGE_REIHENFOLGE.map((f) => VORLAGE_UEBERSCHRIFTEN[f]).join(";") + "\r\n";
}
