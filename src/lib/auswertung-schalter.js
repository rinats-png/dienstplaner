/* ==========================================================================
   Schalter der Auswertungskarten der Leitung (nur lesend bzw. probeweise)

   Quelle ist allein der Server: GET /api/bestand meldet der Leitung `vorgabenProbelauf`,
   `einsatzAuswertung`, `altplanVorschau`, `importAktiv` (Leitung und Planung bei CENTRIC_IMPORT_AKTIV=true) bzw. (Leitung und Planung) `leitstandHinweise` und `planmusterImport` nur bei eingeschaltetem Schalter; src/speicher.js (lies) setzt die Merker. Fehlt die Angabe, bleibt
   die Karte bzw. der Dateiimport verborgen/deaktiviert (fail-closed). `einsatzNachweis` (selber Schalter) geht an jede Sitzung mit eigener Person.
   `ausfallketteMaster` (21.01, Leitung und Planung) meldet nur, ob der Server-Master CENTRIC_AUSFALLKETTE_AN an ist; die Karte der Ausfallkette
   zeigt damit den Stand, der Betriebs-Opt-in bleibt unabhängig davon.
   `qaTestausgang` (FB6-15) geht nur an nicht-Demo-Betreibersitzungen bei aktivem CENTRIC_QA_MODUS=1.
   Die Merker steuern nur die Anzeige; die Rechte prüft jeder Weg selbst.
   ========================================================================== */
const an = { vorgabenProbelauf: false, leitstandHinweise: false, leitstandNachtlauf: false, leitstandNachtlaufF11: false, leitstandNachtlaufF4: false, einsatzAuswertung: false, einsatzAuswertungSchalter: false, einsatzNachweis: false, altplanVorschau: false, importAktiv: false, planmusterImport: false, planhistorieArchiv: false, loeschlaufKategorien: false, klaerungsbericht: false, qaTestausgang: false, einladungStapel: false, vertragsunterlagen: false, selbstbuchung: false, slaWartung: false, preiswiedervorlage: false, ausfallketteMaster: false, kiNotschalterAktiv: false, mitbestimmungWorkflow: false, lohnfreigabeWartend: false };
/** Nur aus src/speicher.js (Antwort des Servers) und aus Prüfungen. @param {any} antwort */
export function auswertungSchalterSetzen(antwort) {
  for (const k of Object.keys(an)) an[k] = !!antwort && antwort[k] === true;
}
/** @param {"vorgabenProbelauf"|"leitstandHinweise"|"leitstandNachtlauf"|"leitstandNachtlaufF11"|"leitstandNachtlaufF4"|"einsatzAuswertung"|"einsatzAuswertungSchalter"|"einsatzNachweis"|"altplanVorschau"|"importAktiv"|"planmusterImport"|"planhistorieArchiv"|"loeschlaufKategorien"|"klaerungsbericht"|"qaTestausgang"|"einladungStapel"|"vertragsunterlagen"|"selbstbuchung"|"slaWartung"|"preiswiedervorlage"|"ausfallketteMaster"|"kiNotschalterAktiv"|"mitbestimmungWorkflow"|"lohnfreigabeWartend"} name */
export const auswertungAn = (name) => an[name] === true;
