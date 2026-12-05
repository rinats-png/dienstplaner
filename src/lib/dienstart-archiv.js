/* ==========================================================================
   Archivierte Dienstarten in der Oberfläche (W189, F31 a; Server: server/lib/dienstart-archiv.mjs)

   Eine archivierte Dienstart (`archiviert: true`) wird für neue Einteilungen nicht mehr angeboten; historische
   Anzeigen nennen sie weiter, mit dem Zusatz „archiviert“. Archivieren und Reaktivieren: Leitung und Planung
   (org.edit oder pattern.edit), den Verlauf setzt der Server.
   ========================================================================== */

/** @param {any} d */
export const istArchiviert = (d) => !!d && typeof d === "object" && d.archiviert === true;

/** Die Dienstarten, die für eine neue Einteilung angeboten werden. @param {any[]} liste */
export const waehlbareDienstarten = (liste) => (Array.isArray(liste) ? liste : []).filter((d) => !istArchiviert(d));

/** Name für historische Anzeigen, mit dem Zusatz „archiviert“. @param {any} d */
export const dienstartAnzeige = (d) => (d && typeof d === "object" ? `${d.name || d.id}${istArchiviert(d) ? " (archiviert)" : ""}` : "");

/**
 * Nur noch vergangene Verwendungen (keine Schichtfolge, keine Einteilung ab heute)? Dann ist Archivieren der Weg.
 * @param {any} m @param {string} id @param {string} heute
 */
export function nurVergangenVerwendet(m, id, heute) {
  const inFolge = (m && m.zyklus && Array.isArray(m.zyklus.tage) ? m.zyklus.tage : []).some((t) => t === id);
  if (inFolge) return false;
  let vergangen = false;
  for (const [k, v] of Object.entries((m && m.abweichungen) || {})) {
    if (v !== id) continue;
    if ((String(k).split("|")[1] || "") >= heute) return false;
    vergangen = true;
  }
  return vergangen;
}
