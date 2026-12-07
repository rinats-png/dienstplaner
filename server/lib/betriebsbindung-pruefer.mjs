/* W246: Gilt eine Bindung an einen Betrieb noch? Für Leser, die vom gespeicherten Bestand selbst nichts sehen sollen
   (verlustbenachrichtigung.mjs: Adressen nie aus der Personalliste) — heraus kommt nur Ja oder Nein. */

import { bestandLesenStreng } from "./bestand.mjs";
import { betriebMitKennung, bindungGilt } from "./betriebsfolge.mjs";

/**
 * null: ohne Kennung, ohne Bestand oder Betrieb nicht (eindeutig) vorhanden. Sonst die Prüfung „seit damals nicht
 * entfernt". Ein Lesefehler wirft.
 * @param {any} store @param {string} raum @param {string} mandantId
 * @returns {Promise<((seit: any) => boolean)|null>}
 */
export async function betriebsbindungPruefer(store, raum, mandantId) {
  const g = await bestandLesenStreng(store, raum);
  const stand = g && g.bestand;
  if (!betriebMitKennung(stand, mandantId)) return null;
  return (seit) => bindungGilt(stand, mandantId, seit);
}
