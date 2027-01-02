/* Gemeinsame Sperre für Änderungen der Intelligence-/Planer-Steuerung auf derselben Seite (W31-B1):
   Weder src/lib/planer-aktionen.js noch src/lib/ki-steuerung-aktionen.js dürfen überlappend schreiben. */

/** Obergrenze für das Warten auf eine Rückmeldung des Speicherwegs oder der Rücklesung (ms). */
export const STEUERUNG_WARTEZEIT = 45000;

/** Einheitliche Meldung bei bereits laufender Änderung der Steuerung. */
export const STEUERUNG_NOCH_UNTERWEGS =
  "Eine andere Änderung der Steuerung wird noch gespeichert. Bitte warten, bis sie bestätigt ist, und dann erneut versuchen.";

let steuerungUnterwegs = false;

/** Belegt die seitenweite Steuerungssperre. Liefert false, solange bereits eine Änderung läuft. */
export function steuerungSperreBelegen() {
  if (steuerungUnterwegs) return false;
  steuerungUnterwegs = true;
  return true;
}

/** Gibt die seitenweite Steuerungssperre wieder frei. */
export function steuerungSperreFreigeben() {
  steuerungUnterwegs = false;
}
