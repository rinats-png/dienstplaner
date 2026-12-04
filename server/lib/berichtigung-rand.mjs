/* ==========================================================================
   W94: Nachträge nach Art. 16 DSGVO (modul-berichtigung.mjs) für Serveraufrufer der Engine bzw. Fachprüfung.

   Der Schalter CENTRIC_BERICHTIGUNG_NACHTRAG wird hier am Rand gelesen und als Wert weitergegeben (Option `nachtraege`
   von ersatzKandidaten/ersatzVorschlaege/hindernisBefunde → branchenBefunde). Die Engine-Kette selbst liest ihn nicht
   (Erlaubtlisten der Umgebung, Importzyklen). Ohne Schalter: undefined — die Befunde rechnen mit dem gespeicherten Wert.
   Nur lesend: Die Nachträge wirken auf die Befunde, nie auf gespeicherte Daten.
   ========================================================================== */
import { modulBerichtigungAn } from "./schalter.mjs";
import { berichtigungenWirken } from "./modul-berichtigung.mjs";

/** `berichtigungenWirken`, wenn der Schalter an ist — sonst undefined. */
export const nachtraegeAmRand = () => (modulBerichtigungAn() ? berichtigungenWirken : undefined);
