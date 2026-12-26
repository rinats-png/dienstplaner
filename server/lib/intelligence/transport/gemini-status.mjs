/* ==========================================================================
   INTELLIGENCE — REINES STATUS- & CREDIT-MODUL GOOGLE GEMINI API (BE-02)

   Strikt ohne Importe aus `gateway/`, `anbieter-live.mjs`, `http-transport.mjs`
   oder `gemini-laufzeit.mjs`, damit `server/funktionen/*` (Governance und
   Betreiber-KI-Löschkontrolle) den statischen Strang-C-Importgraphen wahren.
   ========================================================================== */

import {
  GEMINI_MODELLKATALOG,
  GEMINI_PREISFAKTOREN,
  GEMINI_TARIF_DECKEL_BE02,
  GEMINI_WECHSELKURS_VORGABE,
} from "./gemini-konstanten.mjs";
import { basisUrlPruefen } from "./url-pruefung.mjs";
import { MIKRO_JE_EURO, WARNSTUFEN_2027 } from "../credits-vorgaben.mjs";

export const GEMINI_ENV_NAMEN = Object.freeze({
  liveSchalter: "CENTRIC" + "_KI_ANBIETER_LIVE",
  schluessel: "CENTRIC" + "_KI_ANBIETER_SCHLUESSEL",
  endpunkt: "CENTRIC_GEMINI_ENDPUNKT",
  basisUrl: "CENTRIC_GEMINI_BASIS_URL",
  projekt: "CENTRIC_GEMINI_PROJEKT",
  region: "CENTRIC_GEMINI_REGION",
  avvDatum: "CENTRIC_KI_AVV_DATUM",
  monatsbudgetGesamtEuro: "CENTRIC_KI_MONATSBUDGET_GESAMT",
  eurJeUsd: "CENTRIC_KI_EUR_JE_USD",
});

const STANDARD_VERTEX_BASIS = "https://europe-west3-aiplatform.googleapis.com/v1";
const STANDARD_DEV_BASIS = "https://generativelanguage.googleapis.com/v1beta";
const VERTEX_OAUTH_TOKEN_URI = ["https://oauth2", "googleapis.com"].join(".") + "/token";
const SA_EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const SA_KEY_ID_RE = /^[A-Za-z0-9_-]{4,128}$/;
const MAX_ZUSATZPAKETE_JE_MONAT = 50;

const DATUM = /^(\d{4})-(\d{2})-(\d{2})$/;
const eigen = (o, k) => (o && typeof o === "object" && Object.hasOwn(o, k) ? o[k] : undefined);

/** Gültiges Kalenderdatum, nicht nach dem heutigen UTC-Tag (`jetztMs`); unbrauchbare Uhr → false (paritätisch zu `freigabeGate`). */
function avvDatumGueltig(s, jetztMs) {
  const m = typeof s === "string" ? DATUM.exec(s) : null;
  if (!m) return false;
  const jahr = Number(m[1]);
  const monat = Number(m[2]);
  const tag = Number(m[3]);
  const d = new Date(Date.UTC(jahr, monat - 1, tag));
  if (!(d.getUTCFullYear() === jahr && d.getUTCMonth() === monat - 1 && d.getUTCDate() === tag)) return false;
  if (typeof jetztMs !== "number" || !Number.isFinite(jetztMs)) return false;
  const n = new Date(jetztMs);
  return d.getTime() <= Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate());
}

function schluesselWertOk(schluessel, protokoll) {
  if (typeof schluessel !== "string") return false;
  const trimmed = schluessel.trim();
  if (trimmed.replace(/\s+/g, "").length < 20) return false;
  if (!trimmed.startsWith("{")) return true;
  if (protokoll !== "vertex_gemini") return false;
  if (trimmed.length > 32_768) return false;
  let obj;
  try {
    obj = JSON.parse(trimmed);
  } catch {
    return false;
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
  if (obj.type !== undefined && obj.type !== "service_account") return false;
  if (typeof obj.client_email !== "string" || obj.client_email.length > 254 || !SA_EMAIL_RE.test(obj.client_email.trim())) return false;
  if (typeof obj.token_uri !== "string" || obj.token_uri.trim() !== VERTEX_OAUTH_TOKEN_URI) return false;
  if (obj.private_key_id !== undefined && obj.private_key_id !== null && obj.private_key_id !== "") {
    if (typeof obj.private_key_id !== "string" || !SA_KEY_ID_RE.test(obj.private_key_id)) return false;
  }
  if (typeof obj.private_key !== "string" || obj.private_key.length > 16_384) return false;
  const pk = obj.private_key.trim();
  if (pk.length < 64 || !pk.includes("-----BEGIN") || !pk.includes("PRIVATE KEY-----")) return false;
  return true;
}

/**
 * Berechnet die verbindlichen §-2-Grenzen eines einzelnen Kundenbetriebs
 * (keine Querfinanzierung, keine automatische Nachbuchung).
 * @param {{ tarifId: string | null | undefined, zusatzpakete?: number }} eingabe
 */
export function mandantenBudgetGrenzen(eingabe) {
  if (!eingabe || typeof eingabe !== "object") return null;
  const id = eingabe.tarifId;
  if (id !== "intelligence" && id !== "plus" && id !== "max") return null;
  const zusatz = eingabe.zusatzpakete === undefined ? 0 : eingabe.zusatzpakete;
  if (!Number.isInteger(zusatz) || zusatz < 0 || zusatz > MAX_ZUSATZPAKETE_JE_MONAT) return null;
  const basis = GEMINI_TARIF_DECKEL_BE02[id];
  const z = GEMINI_TARIF_DECKEL_BE02.zusatzpaket;
  const credits = basis.credits + zusatz * z.credits;
  const budgetMikroEuro = basis.budgetMikroEuro + zusatz * z.budgetErhoehungMikroEuro;
  const preisNettoEuro = basis.preisNettoEuro + zusatz * z.preisNettoEuro;
  return Object.freeze({
    tarifId: id,
    zusatzpakete: zusatz,
    credits,
    budgetMikroEuro,
    preisNettoEuro,
    restErloesEuro: preisNettoEuro - budgetMikroEuro / MIKRO_JE_EURO,
  });
}

export function endpunktAusEnv(env, jetzt = Date.now) {
  const roh = String(eigen(env, GEMINI_ENV_NAMEN.endpunkt) || "vertex_gemini").trim().toLowerCase();
  const protokoll = roh === "gemini_generate" ? "gemini_generate" : "vertex_gemini";
  const region = String(eigen(env, GEMINI_ENV_NAMEN.region) || "europe-west3").trim();
  const projekt = String(eigen(env, GEMINI_ENV_NAMEN.projekt) || "").trim();
  const basisStandard = protokoll === "vertex_gemini"
    ? (region === "europe-west3" ? STANDARD_VERTEX_BASIS : `https://${region}-aiplatform.googleapis.com/v1`)
    : STANDARD_DEV_BASIS;
  const basisUrl = String(eigen(env, GEMINI_ENV_NAMEN.basisUrl) || basisStandard).trim();
  const eurJeUsdRoh = Number(eigen(env, GEMINI_ENV_NAMEN.eurJeUsd));
  const eurJeUsd = Number.isFinite(eurJeUsdRoh) && eurJeUsdRoh > 0 && eurJeUsdRoh <= 5
    ? eurJeUsdRoh
    : GEMINI_WECHSELKURS_VORGABE.euroJeUsd;
  const budgetRoh = Number(eigen(env, GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro));
  const monatsbudgetGesamtEuro = Number.isFinite(budgetRoh) && budgetRoh > 0 ? budgetRoh : 0;
  const avvDatum = String(eigen(env, GEMINI_ENV_NAMEN.avvDatum) || "").trim();
  const liveAktiv = eigen(env, GEMINI_ENV_NAMEN.liveSchalter) === "ja";
  const schluessel = eigen(env, GEMINI_ENV_NAMEN.schluessel);
  const schluesselOk = schluesselWertOk(schluessel, protokoll);
  const urlOk = basisUrlPruefen(basisUrl).ok;
  const vertexOk = protokoll !== "vertex_gemini" || (/^[a-z][a-z0-9-]{4,62}$/.test(projekt) && /^[a-z0-9-]{2,32}$/.test(region));
  let jetztMs;
  try { jetztMs = typeof jetzt === "function" ? jetzt() : undefined; } catch { jetztMs = undefined; }
  const avvOk = avvDatumGueltig(avvDatum, jetztMs);
  const euResidenz = protokoll === "vertex_gemini" && region.startsWith("europe-");
  return { protokoll, region, projekt, basisUrl, eurJeUsd, monatsbudgetGesamtEuro, avvDatum, liveAktiv, schluesselOk, urlOk, vertexOk, avvOk, euResidenz };
}

/**
 * Gibt ausschließlich sichere Booleans, Modellkennungen und Statuscodes zurück —
 * niemals Schlüssel, Projektkennungen oder Zugangsdaten.
 * @param {Record<string, string | undefined>} [env]
 * @param {() => number} [jetzt]
 */
export function geminiLaufzeitStatus(env = {}, jetzt = Date.now) {
  const e = endpunktAusEnv(env, jetzt);
  const fehlend = [];
  if (!e.liveAktiv) fehlend.push("LIVE_SCHALTER_AUS");
  if (!e.schluesselOk) fehlend.push("SCHLUESSEL_FEHLT");
  if (!e.avvOk) fehlend.push("AVV_DATUM_FEHLT");
  if (e.monatsbudgetGesamtEuro <= 0) fehlend.push("MONATSBUDGET_FEHLT");
  if (!e.urlOk) fehlend.push("BASIS_URL_UNGUELTIG");
  if (!e.vertexOk) fehlend.push("VERTEX_KONFIG_FEHLT");
  return Object.freeze({
    anbieter: "google_gemini",
    protokoll: e.protokoll,
    region: e.protokoll === "vertex_gemini" ? e.region : "global",
    euDatenresidenz: e.euResidenz,
    bereit: fehlend.length === 0,
    fehlend: Object.freeze(fehlend),
    modelle: Object.freeze({
      stufe1: "gemini-3.5-flash-lite",
      stufe2: "gemini-4-hydrogen",
      stufe3: "gemini-4-carbon",
    }),
    wechselkursEuroJeUsd: e.eurJeUsd,
    regionalFaktor: e.euResidenz ? GEMINI_PREISFAKTOREN.datenresidenzEu.faktor : GEMINI_PREISFAKTOREN.global.faktor,
  });
}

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
  { id: "54-F5", code: "F5", titel: "Nachrichten-Werkstatt", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F6", code: "F6", titel: "Fragen an Daten", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/intelligence/funktionen/fragen-an-daten.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F8", code: "F8", titel: "Schichtmodell-Analyse", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/schichtmodell-analyse.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F9", code: "F9", titel: "Hilfe-Assistent", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/intelligence/funktionen/hilfe-einhaengung.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F10", code: "F10", titel: "Personalansatz-Analyse", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/personalansatz.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F11", code: "F11", titel: "Frühwarnungen", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/leitstand-hinweise.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F12", code: "F12", titel: "Abschluss-Assistent", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/leitstand-hinweise.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F13", code: "F13", titel: "Planvorschlag-Erklärung", stufe: 2, modell: "gemini-4-hydrogen", modul: "server/lib/engine/erfuellungsbericht.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F14", code: "F14", titel: "Was-wäre-wenn", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/vorgaben-probelauf.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F15", code: "F15", titel: "Änderungsübersicht", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/intelligence/funktionen/aenderungsuebersicht.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F16", code: "F16", titel: "Regel-Übersetzer", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/regel-satz.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F17", code: "F17", titel: "Regel-Konflikte erklären", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/vorgaben-konflikte.mjs", modus: "deterministisch_plus_llm" },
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
