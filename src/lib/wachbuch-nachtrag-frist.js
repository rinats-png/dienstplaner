/* ==========================================================================
   Nachtragsfrist des Wachbuchs für Einträge älter als gestern (2026-12-03)

   Quelle ist allein der Server: CENTRIC_WACHBUCH_NACHTRAG_ALT / _TAGE (server/lib/schalter.mjs, Vorgabe AUS). Ist er an,
   meldet GET /api/bestand `wachbuchNachtragTage` (2–31); src/speicher.js (lies) setzt diesen Merker, modulKontext
   (src/module/zugriff.js) reicht ihn an die Eintragsmaske. Fehlt die Angabe oder ist sie ungültig: 0 (fail-closed,
   bisheriger Stand — nur heute oder gestern). Maßgeblich bleibt der Server (POST /api/wachbuch).
   ========================================================================== */
let tage = 0;
/** Gültige Frist (ganze Zahl 2–31) oder 0. @param {unknown} wert @returns {number} */
export const wachbuchNachtragFristGueltig = (wert) => (Number.isInteger(wert) && /** @type {number} */ (wert) > 1 && /** @type {number} */ (wert) <= 31
  ? /** @type {number} */ (wert) : 0);
/** Nur aus src/speicher.js (Antwort des Servers) und aus Prüfungen. @param {unknown} wert */
export function wachbuchNachtragFristSetzen(wert) { tage = wachbuchNachtragFristGueltig(wert); }
/** Die zuletzt vom Server gemeldete Frist (0 = aus). */
export const wachbuchNachtragFrist = () => tage;
