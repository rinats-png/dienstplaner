/* ==========================================================================
   IMPORT-RECHT — eine Regel für Server und Oberfläche (W5)

   Wer den Dateiimport (/api/import) verwenden darf, entscheidet der Server
   nach der wirksamen Rolle der Sitzung (rechte.mjs, wirksameRolle): Rollen
   mit staff.edit in der FESTEN Matrix und vollem Schreibumfang — Leitung und
   Planung. Nie der Betreiber, nie die Altrolle „kunde“. Die Betriebsmatrix
   (m.matrix) spielt dabei keine Rolle.

   Die Oberfläche las bis hierher die Betriebsmatrix (darf(sitz,
   "staff.edit")) und zeigte „Importieren“ auch dort, wo der Server 403
   antwortete (oder versteckte ihn, wo er annahm). Jetzt nehmen beide diese
   Datei. Sie ist rein und ohne Node-Abhängigkeit, damit die Oberfläche sie
   einbinden kann; pruefungen/import-recht-w5.test.js hält sie deckungsgleich
   mit MATRIX und schreibumfang aus rechte.mjs.
   ========================================================================== */

/** Rollen, die Personal aus einer Datei übernehmen dürfen. */
export const IMPORT_ROLLEN = Object.freeze(["leitung", "planer"]);
/** Rollen, die außerdem Schichtmodelle übernehmen dürfen (org.edit oder pattern.edit; beide haben pattern.edit). */
export const SCHICHT_IMPORT_ROLLEN = Object.freeze(["leitung", "planer"]);

const enthalten = (liste, rolle) => typeof rolle === "string" && liste.includes(rolle);

/** @param {unknown} rolle die wirksame Rolle der Sitzung */
export const importRolleErlaubt = (rolle) => enthalten(IMPORT_ROLLEN, rolle);
/** @param {unknown} rolle die wirksame Rolle der Sitzung */
export const schichtImportRolleErlaubt = (rolle) => importRolleErlaubt(rolle) && enthalten(SCHICHT_IMPORT_ROLLEN, rolle);
