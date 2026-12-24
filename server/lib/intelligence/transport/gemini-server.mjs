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
  GEMINI_MODELLKATALOG,
  GEMINI_PREISFAKTOREN,
  GEMINI_TARIF_DECKEL_BE02,
} from "./gemini-katalog.mjs";
import {
  GEMINI_ENV_NAMEN,
  erzeugeGeminiLaufzeit,
  geminiLaufzeitStatus,
  mandantenBudgetGrenzen,
} from "./gemini-laufzeit.mjs";
import { WARNSTUFEN_2027 } from "../credits-vorgaben.mjs";

const tief = (o) => {
  if (!o || typeof o !== "object") return o;
  for (const v of Object.values(o)) if (v && typeof v === "object") tief(v);
  return Object.freeze(o);
};

/**
 * Verbindliche Zuordnung aller 19 BE-02-/UB-03-BE02-Funktions-IDs.
 * Lokale 0-€-Wege (`55-F7B` und `58`) gehören ausdrücklich nicht hierher.
 */
export const GEMINI_FUNKTIONS_KATALOG_19 = tief([
  { id: "53", code: "GATEWAY", titel: "Zentrales Gemini-Gateway", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/intelligence/transport/gemini-laufzeit.mjs", modus: "llm_erforderlich" },
  { id: "54-F1", code: "F1", titel: "Plan-Erklärer", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/intelligence/funktionen/erklaerer.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F2", code: "F2", titel: "Regel- und Verstoß-Erklärer", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/intelligence/funktionen/erklaerer.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F3", code: "F3", titel: "Ausfall-Vorschlag", stufe: 2, modell: "gemini-4-hydrogen", modul: "server/lib/intelligence/funktionen/ausfallvorschlag.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F4", code: "F4", titel: "Leitungsbriefing", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/leitstand-hinweise.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F5", code: "F5", titel: "Nachrichten-Werkstatt", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/intelligence/funktionen/nachrichtenwerkstatt.mjs", modus: "llm_erforderlich" },
  { id: "54-F6", code: "F6", titel: "Fragen an Daten", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/intelligence/funktionen/fragen-an-daten.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F8", code: "F8", titel: "Schichtmodell-Analyse", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/intelligence/funktionen/schichtmodell.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F9", code: "F9", titel: "Hilfe-Assistent", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/intelligence/funktionen/hilfe-einhaengung.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F10", code: "F10", titel: "Personalansatz-Analyse", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/intelligence/funktionen/personalansatz.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F11", code: "F11", titel: "Frühwarnungen", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/leitstand-hinweise.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F12", code: "F12", titel: "Abschluss-Assistent", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/leitstand-hinweise.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F13", code: "F13", titel: "Planvorschlag-Erklärung", stufe: 2, modell: "gemini-4-hydrogen", modul: "server/lib/engine/erfuellungsbericht.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F14", code: "F14", titel: "Was-wäre-wenn", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/vorgaben-probelauf.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F15", code: "F15", titel: "Änderungsübersicht", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/intelligence/funktionen/aenderungsuebersicht.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F16", code: "F16", titel: "Regel-Übersetzer", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/intelligence/funktionen/regel-satz.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F17", code: "F17", titel: "Regel-Konflikte erklären", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/intelligence/funktionen/regel-erklaerer.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F18", code: "F18", titel: "Plan-Gutachten", stufe: 2, modell: "gemini-4-hydrogen", modul: "server/lib/intelligence/funktionen/gutachten.mjs", modus: "deterministisch_plus_llm" },
  { id: "55-F7A", code: "F7A", titel: "Altplan-Übernahme (maskiert)", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/intelligence/funktionen/altplan-maskierung.mjs", modus: "deterministisch_plus_llm" },
]);

/**
 * Sicherer Laufzeitstatus (ausschließlich Booleans, Region, Protokoll, Modellkennungen).
 * Niemals API-Schlüssel oder Projekt-IDs.
 * @param {Record<string, string | undefined>} [env]
 */
export function geminiBetriebsStatus(env = process.env) {
  return geminiLaufzeitStatus(env);
}

/**
 * Ausschließlich kundensichtbarer Credit-Stand (BE-02 § 2 & § 11).
 * Gibt NIEMALS `apiBudget`, `budgetMikroEuro`, `restErloesEuro` oder interne USD-Preise aus.
 * @param {{ tarifId: string | null | undefined, zusatzpakete?: number, verbrauchCredits?: number }} eingabe
 */
export function geminiKundenCreditStand(eingabe) {
  if (!eingabe || typeof eingabe !== "object") return null;
  const g = mandantenBudgetGrenzen({
    tarifId: eingabe.tarifId,
    zusatzpakete: eingabe.zusatzpakete === undefined ? 0 : eingabe.zusatzpakete,
  });
  if (!g) return null;
  const verbrauchRoh = eingabe.verbrauchCredits === undefined ? 0 : Number(eingabe.verbrauchCredits);
  const creditsVerbraucht = Number.isFinite(verbrauchRoh) && verbrauchRoh >= 0
    ? Math.min(g.credits, Math.round(verbrauchRoh))
    : g.credits;
  const creditsRest = Math.max(0, g.credits - creditsVerbraucht);
  const auslastungProzent = g.credits > 0
    ? Math.min(100, Math.round((creditsVerbraucht / g.credits) * 100))
    : 100;
  let warnstufe = null;
  for (const schwelle of WARNSTUFEN_2027) {
    if (auslastungProzent >= schwelle) warnstufe = schwelle;
  }
  const gesperrt = creditsRest <= 0;
  const nachbuchungHinweis = gesperrt
    ? "Das monatliche Credit-Kontingent ist ausgeschöpft. Es erfolgt keine automatische kostenpflichtige Nachbuchung."
    : warnstufe === 90
      ? "Mehr als 90 % des monatlichen Credit-Kontingents sind verbraucht. Zusatzpakete können nur aktiv gebucht werden."
      : warnstufe === 75
        ? "Mehr als 75 % des monatlichen Credit-Kontingents sind verbraucht."
        : null;
  return Object.freeze({
    tarifId: g.tarifId,
    creditsGesamt: g.credits,
    creditsVerbraucht,
    creditsRest,
    auslastungProzent,
    warnstufe,
    gesperrt,
    nachbuchungHinweis,
  });
}

function zaehlerAuswerten(zaehlerStand, mandanten) {
  const betriebe = zaehlerStand && typeof zaehlerStand === "object" && zaehlerStand.betriebe && typeof zaehlerStand.betriebe === "object"
    ? zaehlerStand.betriebe
    : {};
  const eintraege = Object.entries(betriebe);
  let creditsGesamt = 0;
  let aufrufeGesamt = 0;
  for (const [, wert] of eintraege) {
    if (!wert || typeof wert !== "object") continue;
    if (Number.isFinite(wert.credits) && wert.credits > 0) creditsGesamt += Math.round(wert.credits);
    if (Number.isFinite(wert.aufrufe) && wert.aufrufe > 0) aufrufeGesamt += Math.round(wert.aufrufe);
  }
  const liste = Array.isArray(mandanten) ? mandanten : [];
  return Object.freeze({
    aktiveBetriebe: eintraege.length,
    bekannteMandanten: liste.length,
    creditsVerbrauchtGesamt: creditsGesamt,
    aufrufeGesamt,
  });
}

/**
 * Betreiber-Diagnose (nur Rolle `betreiber` mit 2FA).
 * Niemals API-Schlüssel, Projekt-ID (`CENTRIC_GEMINI_PROJEKT`) oder Prompt-Inhalte.
 * @param {{ env?: Record<string, string | undefined>, zaehlerStand?: any, mandanten?: any[] }} [opt]
 */
export function geminiBetreiberUebersicht(opt = {}) {
  const env = opt && opt.env && typeof opt.env === "object" ? opt.env : process.env;
  const status = geminiLaufzeitStatus(env);
  const tarifDeckel = Object.freeze(
    Object.fromEntries(
      Object.entries(GEMINI_TARIF_DECKEL_BE02).map(([id, t]) => [
        id,
        Object.freeze({
          preisNettoEuro: t.preisNettoEuro,
          credits: t.credits,
          apiBudgetEuro: ("budgetMikroEuro" in t ? t.budgetMikroEuro : t.budgetErhoehungMikroEuro) / 1_000_000,
          restEuro: t.restEuro,
        }),
      ]),
    ),
  );
  return Object.freeze({
    status,
    euHinweis: status.euDatenresidenz
      ? `Vertex AI EU-Datenresidenz (${status.region}, Faktor ${GEMINI_PREISFAKTOREN.datenresidenzEu.faktor}).`
      : "Globaler Endpunkt aktiv — vor Produktivbetrieb Vertex AI (europe-west3) mit CDPA/AVV prüfen.",
    modellAnzahl: Object.keys(GEMINI_MODELLKATALOG).length,
    tarifDeckel,
    funktionen19: GEMINI_FUNKTIONS_KATALOG_19,
    auslastung: zaehlerAuswerten(opt ? opt.zaehlerStand : null, opt ? opt.mandanten : []),
    envNamenOhneWerte: Object.freeze(Object.values(GEMINI_ENV_NAMEN)),
  });
}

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
