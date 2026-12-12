/* ==========================================================================
   Schalter der Auswertungskarten der Leitung (nur lesend bzw. probeweise)

   Quelle ist allein der Server: GET /api/bestand meldet der Leitung `vorgabenProbelauf`, `leitstandHinweise`,
   `einsatzAuswertung` bzw. `altplanVorschau` nur bei eingeschaltetem Schalter; src/speicher.js (lies) setzt die Merker. Fehlt die Angabe, bleibt
   die Karte verborgen (fail-closed). Die Merker steuern nur die Anzeige; die Rechte prüft jeder Weg selbst.
   ========================================================================== */
const an = { vorgabenProbelauf: false, leitstandHinweise: false, einsatzAuswertung: false, altplanVorschau: false };
/** Nur aus src/speicher.js (Antwort des Servers) und aus Prüfungen. @param {any} antwort */
export function auswertungSchalterSetzen(antwort) {
  for (const k of Object.keys(an)) an[k] = !!antwort && antwort[k] === true;
}
/** @param {"vorgabenProbelauf"|"leitstandHinweise"|"einsatzAuswertung"|"altplanVorschau"} name */
export const auswertungAn = (name) => an[name] === true;
