/* ==========================================================================
   MANDANTEN-SCHLÜSSEL — Reine Schlüssel-Hilfsfunktionen ohne Abhängigkeiten

   Kapselt Präfixe und Schlüsselbildung für mandantengebundene operative
   Ablageeinträge (Quarantäne-Präfix `f7b:` sowie Altplan-Zuordnungen
   `altplan-mappings:`), damit Kernmodule wie `loeschvorschau.mjs` keine
   Seitenpfade außerhalb des Kern-Typgraphen importieren müssen.
   ========================================================================== */

export const F7B_QUARANTAENE_PRAEFIX = "f7b:";
export const ALTPLAN_MAPPINGS_PRAEFIX = "altplan-mappings:";

const ALTPLAN_MAPPINGS_KEY_MAX = 160;
const ALTPLAN_MAPPINGS_ID_MUSTER = /^[A-Za-z0-9._-]{1,64}$/;

const istGueltigeAltplanId = (wert) =>
  typeof wert === "string" && ALTPLAN_MAPPINGS_ID_MUSTER.test(wert) && !wert.includes("..");

/**
 * Liefert das Ablage-Präfix für die F7B-Quarantäne eines Mandanten-Hashes.
 * @param {string} mandantHash
 */
export const f7bQuarantaenePraefix = (mandantHash) =>
  `${F7B_QUARANTAENE_PRAEFIX}${mandantHash}:`;

/**
 * Erzeugt den Ablage-Schlüssel für Altplan-Zuordnungen eines Mandanten eines Raums (fail-closed).
 * @param {string} raum
 * @param {string} mandantId
 */
export function altplanMappingsSchluesselRein(raum, mandantId) {
  if (!istGueltigeAltplanId(raum) || !istGueltigeAltplanId(mandantId)) {
    throw new Error("Raum oder Mandantenkennung ungültig.");
  }
  const schluessel = `${ALTPLAN_MAPPINGS_PRAEFIX}${raum}:${mandantId}`;
  if (schluessel.length > ALTPLAN_MAPPINGS_KEY_MAX) {
    throw new Error("Ablageschlüssel zu lang.");
  }
  return schluessel;
}
