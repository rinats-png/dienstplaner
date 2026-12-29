/* ==========================================================================
   IMPORT-RECHT DER OBERFLÄCHE (W5) — dieselbe Regel wie der Server

   Die Regel selbst steht in server/lib/import-recht.mjs; der Handler
   /api/import nimmt sie mit der wirksamen Rolle der Sitzung. Hier wird nur
   die Rolle bestimmt, mit der der Server rechnet:
   - die Rolle der angemeldeten Person im Betrieb (rechte.mjs, wirksameRolle),
   - beim Zugang der Altrolle „kunde“ (Rollenwähler) „kunde“: der Server
     kennt die gewählte Person nicht und lehnt ab,
   - der Betreiber nie.
   Die Betriebsmatrix (m.matrix) zählt nicht — der Server liest sie nicht.
   ========================================================================== */
import { importRolleErlaubt, schichtImportRolleErlaubt } from "../../server/lib/import-recht.mjs";

/** Die Rolle, mit der /api/import rechnet, oder null. */
function importRolle(sitz) {
  if (!sitz || sitz.rolle === "betreiber" || sitz.demo === true || !sitz.person) return null;
  return sitz.zugangRolle === "kunde" ? "kunde" : sitz.person.rolle;
}

/** Darf diese Sitzung Personal importieren (Knopf „Importieren“)? */
export const importErlaubt = (sitz) => importRolleErlaubt(importRolle(sitz));
/** Darf diese Sitzung Schichtmodelle aus einer Datei übernehmen? */
export const schichtImportErlaubt = (sitz) => schichtImportRolleErlaubt(importRolle(sitz));
