/* ==========================================================================
   HILFE-ASSISTENT — EINHÄNGEPUNKT FÜR DAS GATEWAY (WP-I23, BE-02 Welle 2)

   Der einzige Ort, an dem der Hilfe-Assistent ein Gateway (WP-I13) bekommt.
   Strikt fail-closed: ohne übergebene `deps` oder bei geschlossenem BE-02-Gate
   (Schalter, Schlüssel, CDPA/AVV-Datum, Monatsbudget, Vertex-Konfiguration)
   ist die Rückgabe `null` — die Hilfe zeigt dann die deterministischen
   Hilfetexte allein.

   Sind alle fünf Gates offen und `deps` vollständig übergeben, liefert
   `hilfeGateway(deps)` die F9-Einhängung aus `geminiLaufzeitFuerServer(deps)`.
   ========================================================================== */

import { geminiLaufzeitFuerServer } from "../transport/gemini-server.mjs";

/**
 * @param {any} [deps]
 * @returns {{ ausfuehren: (sitzung: any, anfrage: any) => Promise<any> } | null}
 */
export function hilfeGateway(deps = null) {
  if (!deps || typeof deps !== "object") return null;
  const laufzeit = geminiLaufzeitFuerServer(deps);
  if (!laufzeit || typeof laufzeit.hilfeGateway !== "function") return null;
  return laufzeit.hilfeGateway() || null;
}
