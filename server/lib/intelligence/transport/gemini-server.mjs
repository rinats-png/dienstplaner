/* ==========================================================================
   INTELLIGENCE — SERVER-VERDRAHTUNG GOOGLE GEMINI API (BE-02 Welle 2)

   Zentrale, strikt fail-closed Server-Fassade für die 19 UB-03-BE02-Funktionen:
   - Liest keine neuen `CENTRIC_*`-Literale (alle 8 Namen stammen ausschließlich
     aus `GEMINI_ENV_NAMEN` in `gemini-laufzeit.mjs`).
   - Trennt strikt zwischen:
       1. `geminiBetriebsStatus(env)`         — sichere Booleans/Region/Modelle
       2. `geminiKundenCreditStand(...)`      — NUR Kundencredits & Warnstufen
          (niemals interne API-Budgets, Rest-Erlöse oder USD-Modellpreise!)
       3. `geminiBetreiberUebersicht(...)`    — Betreiber-Diagnose (nur 2FA),
          niemals Schlüssel, Projekt-ID oder personenbezogene Prompts
       4. `geminiLaufzeitFuerServer(deps)`    — baut `erzeugeGeminiLaufzeit` nur
          bei vollständig offenem Gate (oder explizitem Test-Trockenlauf mit
          injiziertem `fetchFn`).
   - Verhindert jeden direkten Import von `intelligence/gateway` aus
     `server/funktionen/*` (Modulgrenze WP-I13).
   ========================================================================== */

import {
  GEMINI_FUNKTIONS_KATALOG_19,
  geminiLaufzeitStatus,
  geminiBetriebsStatus,
  geminiKundenCreditStand,
  geminiBetreiberUebersicht,
} from "./gemini-status.mjs";
import { erzeugeGeminiLaufzeit } from "./gemini-laufzeit.mjs";

export {
  GEMINI_FUNKTIONS_KATALOG_19,
  geminiBetriebsStatus,
  geminiKundenCreditStand,
  geminiBetreiberUebersicht,
};

/**
 * Fail-closed Server-Wrapper um `erzeugeGeminiLaufzeit`.
 * Liefert `null`, solange nicht alle Freigabe-Voraussetzungen erfüllt sind
 * (Ausnahme: expliziter Test-Trockenlauf `erlaubeTrockenlauf: true` mit `fetchFn`).
 * @param {any} deps
 */
export function geminiLaufzeitFuerServer(deps) {
  if (!deps || typeof deps !== "object") return null;
  if (typeof deps.ladeBestand !== "function" || !deps.schluesselbund || !deps.audit || !deps.versionen || typeof deps.tarifFuer !== "function") {
    return null;
  }
  const env = deps.env && typeof deps.env === "object" ? deps.env : process.env;
  const status = geminiLaufzeitStatus(env);
  const trockenTest = deps.erlaubeTrockenlauf === true && typeof deps.fetchFn === "function";
  if (!status.bereit && !trockenTest) return null;
  return erzeugeGeminiLaufzeit({ ...deps, env });
}
