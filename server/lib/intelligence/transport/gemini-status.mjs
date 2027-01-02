/* ==========================================================================
   INTELLIGENCE — REINES STATUS- & CREDIT-MODUL GOOGLE GEMINI API (BE-02)

   Strikt ohne Importe aus `gateway/`, `anbieter-live.mjs`, `http-transport.mjs`
   oder `gemini-laufzeit.mjs`, damit `server/funktionen/*` (Governance und
   Betreiber-KI-Löschkontrolle) den statischen Strang-C-Importgraphen wahren.
   ========================================================================== */

import {
  geminiKatalogFuerProfil,
  GEMINI_PREISFAKTOREN,
  GEMINI_TARIF_DECKEL_BE02,
  GEMINI_WECHSELKURS_VORGABE,
} from "./gemini-konstanten.mjs";
import { basisUrlPruefen } from "./url-pruefung.mjs";
import { MIKRO_JE_EURO, PILOT_BUDGET_STANDARD_BE24, WARNSTUFEN_2027 } from "../credits-vorgaben.mjs";
import { KOSTENFENSTER_STANDARD } from "../limits/kostenfenster.mjs";
import { geminiGuthabenPlan } from "../konfig/guthaben.mjs";
import { betriebstag } from "../../betriebszeit.mjs";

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
  globalFreigabe: "CENTRIC_GEMINI_GLOBAL_FREIGABE",
  profil: "CENTRIC_GEMINI_PROFIL",
  verfuegbaresGuthabenEuro: "CENTRIC_KI_VERFUEGBARES_GUTHABEN_EURO",
  entwicklungsReserveEuro: "CENTRIC_KI_ENTWICKLUNG_RESERVE_EURO",
  tagesbudgetGesamtEuro: "CENTRIC_KI_TAGESBUDGET_GESAMT",
  projektObergrenzeEuro: "CENTRIC_KI_PROJEKT_OBERGRENZE_EURO",
  fensterBudgetEuro: "CENTRIC_KI_FENSTER_BUDGET_EURO",
});

export const GEMINI_SCHLUESSEL_STATUS = Object.freeze([
  "vorgesehen",
  "hinterlegt",
  "authentifiziert",
]);

const STANDARD_VERTEX_BASIS = "https://europe-west3-aiplatform.googleapis.com/v1";
const STANDARD_DEV_BASIS = "https://generativelanguage.googleapis.com/v1beta";
const VERTEX_EU_REGIONEN = new Set([
  "eu",
  "europe-west1",
  "europe-west2",
  "europe-west3",
  "europe-west4",
  "europe-west6",
  "europe-west8",
  "europe-west9",
  "europe-west10",
  "europe-west12",
  "europe-north1",
  "europe-central2",
  "europe-southwest1",
]);
function istVertexEuBasisUrl(urlOk, basisUrl, region) {
  if (!urlOk || !VERTEX_EU_REGIONEN.has(region)) return false;
  const erwarteterHost = region === "eu"
    ? "aiplatform.eu.rep.googleapis.com"
    : `${region}-aiplatform.googleapis.com`;
  try {
    return new URL(basisUrl).hostname.toLowerCase() === erwarteterHost;
  } catch {
    return false;
  }
}
const VERTEX_OAUTH_TOKEN_URI = ["https://oauth2", "googleapis.com"].join(".") + "/token";
const SA_EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const SA_KEY_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_ZUSATZPAKETE_JE_MONAT = 50;

const DATUM = /^(\d{4})-(\d{2})-(\d{2})$/;
const AVV_MIN_DATUM = "2024-01-01";
const eigen = (o, k) => (o && typeof o === "object" && Object.hasOwn(o, k) ? o[k] : undefined);

/** Gültiges Kalenderdatum (>= 2024-01-01), nicht nach dem heutigen Betriebstag (Europe/Berlin, `jetztMs`); unbrauchbare Uhr → false (paritätisch zu `freigabeGate`). */
function avvDatumGueltig(s, jetztMs) {
  const m = typeof s === "string" ? DATUM.exec(s) : null;
  if (!m) return false;
  const jahr = Number(m[1]);
  const monat = Number(m[2]);
  const tag = Number(m[3]);
  const d = new Date(Date.UTC(jahr, monat - 1, tag));
  if (!(d.getUTCFullYear() === jahr && d.getUTCMonth() === monat - 1 && d.getUTCDate() === tag)) return false;
  if (typeof jetztMs !== "number" || !Number.isFinite(jetztMs)) return false;
  return s >= AVV_MIN_DATUM && s <= betriebstag(new Date(jetztMs));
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

const DEZIMAL_RE = /^\d+(?:\.\d{1,6})?$/;

function optionalZahlAusEnv(env, key) {
  const roh = eigen(env, key);
  if (roh === undefined || roh === null || roh === "") {
    return { gesetzt: false, ok: true, wert: null };
  }
  if (typeof roh !== "string" && typeof roh !== "number") {
    return { gesetzt: true, ok: false, wert: null };
  }
  const text = String(roh).trim();
  if (text === "" || !DEZIMAL_RE.test(text)) return { gesetzt: true, ok: false, wert: null };
  const n = Number(text);
  if (!Number.isFinite(n)) return { gesetzt: true, ok: false, wert: null };
  return { gesetzt: true, ok: true, wert: n };
}

const zuMikro = (v) => Math.round(v * MIKRO_JE_EURO);
const abrundenCentEuro = (mikro) => Math.floor(Math.max(0, mikro) / 10_000) / 100;
const PILOT_BETRIEBS_LIMIT_EURO = PILOT_BUDGET_STANDARD_BE24.gesamtBetriebsLimitMikroEuro / MIKRO_JE_EURO;
const EUR_JE_USD_MIN = 0.1;
const EUR_JE_USD_MAX = 5;

function eurJeUsdAusEnv(env) {
  const opt = optionalZahlAusEnv(env, GEMINI_ENV_NAMEN.eurJeUsd);
  if (!opt.gesetzt) {
    return { ok: true, wert: GEMINI_WECHSELKURS_VORGABE.euroJeUsd };
  }
  if (!opt.ok || opt.wert === null || opt.wert < EUR_JE_USD_MIN || opt.wert > EUR_JE_USD_MAX) {
    return { ok: false, wert: GEMINI_WECHSELKURS_VORGABE.euroJeUsd };
  }
  return { ok: true, wert: opt.wert };
}

/**
 * Berechnet das effektive Produktivbudget (EUR) ohne Doppelverplanung von
 * Entwicklungs- und Produktivguthaben. Strikte Dezimalsyntax, Abrundung auf
 * ganze Cent in Integer-Mikroeuro; ungültige gesetzte Werte oder fehlende
 * Entwicklungsreserve bei gesetztem Guthaben → fail-closed 0.
 * @param {Record<string, string | undefined>} env
 */
export function geminiProduktivBudgetAusEnv(env = {}) {
  const monatOpt = optionalZahlAusEnv(env, GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro);
  const monatsbudgetGesamtEuro = monatOpt.ok && monatOpt.wert !== null && monatOpt.wert > 0 ? monatOpt.wert : 0;
  const verfuegbarOpt = optionalZahlAusEnv(env, GEMINI_ENV_NAMEN.verfuegbaresGuthabenEuro);
  const reserveOpt = optionalZahlAusEnv(env, GEMINI_ENV_NAMEN.entwicklungsReserveEuro);
  const tagOpt = optionalZahlAusEnv(env, GEMINI_ENV_NAMEN.tagesbudgetGesamtEuro);
  const obergrenzeOpt = optionalZahlAusEnv(env, GEMINI_ENV_NAMEN.projektObergrenzeEuro);
  const fensterOpt = optionalZahlAusEnv(env, GEMINI_ENV_NAMEN.fensterBudgetEuro);
  const kursOpt = eurJeUsdAusEnv(env);
  const reserveFehltBeiGuthaben = verfuegbarOpt.gesetzt && !reserveOpt.gesetzt;
  const guthabenHinweise = [];
  if (!verfuegbarOpt.gesetzt) guthabenHinweise.push("VERFUEGBARES_GUTHABEN_FEHLT");
  if (!reserveOpt.gesetzt) guthabenHinweise.push("ENTWICKLUNGSRESERVE_FEHLT");
  if (!obergrenzeOpt.gesetzt) guthabenHinweise.push("PROJEKT_OBERGRENZE_FEHLT");
  const guthabenMeta = {
    verfuegbaresGuthabenGesetzt: verfuegbarOpt.gesetzt,
    entwicklungsReserveGesetzt: reserveOpt.gesetzt,
    guthabenHinweise: Object.freeze(guthabenHinweise),
  };

  const ungueltig =
    (monatOpt.gesetzt && (!monatOpt.ok || (monatOpt.wert ?? 0) < 0))
    || (verfuegbarOpt.gesetzt && (!verfuegbarOpt.ok || (verfuegbarOpt.wert ?? -1) < 0))
    || (reserveOpt.gesetzt && (!reserveOpt.ok || (reserveOpt.wert ?? -1) < 0))
    || reserveFehltBeiGuthaben
    || (tagOpt.gesetzt && (!tagOpt.ok || (tagOpt.wert ?? 0) <= 0))
    || (obergrenzeOpt.gesetzt && (!obergrenzeOpt.ok || (obergrenzeOpt.wert ?? 0) <= 0))
    || (fensterOpt.gesetzt && (!fensterOpt.ok || (fensterOpt.wert ?? 0) <= 0))
    || !kursOpt.ok;

  if (ungueltig) {
    return Object.freeze({
      monatsbudgetGesamtEuro,
      verfuegbaresGuthabenEuro: verfuegbarOpt.ok ? verfuegbarOpt.wert : null,
      entwicklungsReserveEuro: reserveOpt.ok && reserveOpt.wert !== null ? reserveOpt.wert : 0,
      tagesbudgetGesamtEuro: tagOpt.ok ? tagOpt.wert : null,
      projektObergrenzeEuro: obergrenzeOpt.ok ? obergrenzeOpt.wert : null,
      pilotBetriebsLimitEuro: PILOT_BETRIEBS_LIMIT_EURO,
      fensterBudgetEuro: 0,
      effektivesMonatsBudgetEuro: 0,
      effektivesTagesBudgetEuro: 0,
      budgetFehler: true,
      ...guthabenMeta,
    });
  }

  const verfuegbaresGuthabenEuro = verfuegbarOpt.wert;
  const entwicklungsReserveEuro = reserveOpt.wert ?? 0;
  const tagesbudgetGesamtEuro = tagOpt.wert;
  const projektObergrenzeEuro = obergrenzeOpt.wert;
  const fensterBasisEuro = fensterOpt.wert !== null ? fensterOpt.wert : KOSTENFENSTER_STANDARD.budgetEuro;

  let effektivesMonatsBudgetEuro;
  if (verfuegbaresGuthabenEuro !== null && projektObergrenzeEuro !== null) {
    /* Env-Pfad kennt weder getrennte Prepaid-/GCP-Felder noch einen Auto-Aufladungs-Schalter:
       - `prepaidEuro: 0` bündelt das Gesamtguthaben konservativ unter `gcpGuthabenEuro`
         (strikte Trennung erfolgt in `monitoring/guthaben-status.mjs`, OP-11/12).
       - `automatischeAufladungAktiv: false` darf nicht auf `null` geändert werden, ohne dass
         `geminiGuthabenPlan()` mit `AUTOMATISCHE_AUFLADUNG_UNGEKLAERT` (`bereit: false`)
         alle bestehenden Env-Kombinationen sperrt; der echte Kontostatus bleibt im Billing-Portal zu prüfen. */
    const plan = geminiGuthabenPlan({
      gcpGuthabenEuro: verfuegbaresGuthabenEuro,
      prepaidEuro: 0,
      entwicklungsReserveEuro,
      projektObergrenzeEuro,
      fensterBudgetEuro: fensterBasisEuro,
      automatischeAufladungAktiv: false,
    });
    if (plan.fehler || !plan.bereit) {
      return Object.freeze({
        monatsbudgetGesamtEuro,
        verfuegbaresGuthabenEuro,
        entwicklungsReserveEuro,
        tagesbudgetGesamtEuro,
        projektObergrenzeEuro,
        pilotBetriebsLimitEuro: PILOT_BETRIEBS_LIMIT_EURO,
        fensterBudgetEuro: 0,
        effektivesMonatsBudgetEuro: 0,
        effektivesTagesBudgetEuro: 0,
        budgetFehler: true,
        ...guthabenMeta,
      });
    }
    effektivesMonatsBudgetEuro = Math.min(monatsbudgetGesamtEuro, plan.produktivMonatsBudgetEuro);
  } else {
    if (verfuegbaresGuthabenEuro !== null) {
      const restMikro = zuMikro(verfuegbaresGuthabenEuro) - zuMikro(entwicklungsReserveEuro);
      effektivesMonatsBudgetEuro = Math.min(monatsbudgetGesamtEuro, abrundenCentEuro(restMikro));
    } else if (entwicklungsReserveEuro > 0) {
      const restMikro = zuMikro(monatsbudgetGesamtEuro) - zuMikro(entwicklungsReserveEuro);
      if (monatsbudgetGesamtEuro > 0 && restMikro <= 0) {
        return Object.freeze({
          monatsbudgetGesamtEuro,
          verfuegbaresGuthabenEuro,
          entwicklungsReserveEuro,
          tagesbudgetGesamtEuro,
          projektObergrenzeEuro,
          pilotBetriebsLimitEuro: PILOT_BETRIEBS_LIMIT_EURO,
          fensterBudgetEuro: 0,
          effektivesMonatsBudgetEuro: 0,
          effektivesTagesBudgetEuro: 0,
          budgetFehler: true,
          ...guthabenMeta,
        });
      }
      effektivesMonatsBudgetEuro = abrundenCentEuro(restMikro);
    } else {
      effektivesMonatsBudgetEuro = monatsbudgetGesamtEuro;
    }

    if (projektObergrenzeEuro !== null) {
      const obergrenzeNettoMikro = zuMikro(projektObergrenzeEuro) - zuMikro(fensterBasisEuro);
      if (obergrenzeNettoMikro <= 0) {
        return Object.freeze({
          monatsbudgetGesamtEuro,
          verfuegbaresGuthabenEuro,
          entwicklungsReserveEuro,
          tagesbudgetGesamtEuro,
          projektObergrenzeEuro,
          pilotBetriebsLimitEuro: PILOT_BETRIEBS_LIMIT_EURO,
          fensterBudgetEuro: 0,
          effektivesMonatsBudgetEuro: 0,
          effektivesTagesBudgetEuro: 0,
          budgetFehler: true,
          ...guthabenMeta,
        });
      }
      effektivesMonatsBudgetEuro = Math.min(effektivesMonatsBudgetEuro, abrundenCentEuro(obergrenzeNettoMikro));
    }
  }

  /* BE-24 Sicherheitsreferenz: niemals über das globale Pilot-Betriebslimit (400 EUR/Monat),
     ohne niedrigere konfigurierte Obergrenzen anzuheben. */
  effektivesMonatsBudgetEuro = Math.min(effektivesMonatsBudgetEuro, PILOT_BETRIEBS_LIMIT_EURO);

  const effektivesTagesBudgetEuro = tagesbudgetGesamtEuro !== null
    ? Math.min(effektivesMonatsBudgetEuro, tagesbudgetGesamtEuro)
    : effektivesMonatsBudgetEuro;
  const fensterBudgetEuro = Math.min(fensterBasisEuro, effektivesTagesBudgetEuro);

  return Object.freeze({
    monatsbudgetGesamtEuro,
    verfuegbaresGuthabenEuro,
    entwicklungsReserveEuro,
    tagesbudgetGesamtEuro,
    projektObergrenzeEuro,
    pilotBetriebsLimitEuro: PILOT_BETRIEBS_LIMIT_EURO,
    fensterBudgetEuro,
    effektivesMonatsBudgetEuro,
    effektivesTagesBudgetEuro,
    budgetFehler: false,
    ...guthabenMeta,
  });
}

export function endpunktAusEnv(env, jetzt = Date.now) {
  const roh = String(eigen(env, GEMINI_ENV_NAMEN.endpunkt) || "").trim().toLowerCase();
  const endpunktUngueltig = roh !== "" && roh !== "gemini_generate" && roh !== "vertex_gemini";
  const protokoll = roh === "gemini_generate" ? "gemini_generate" : "vertex_gemini";
  const profilRoh = String(eigen(env, GEMINI_ENV_NAMEN.profil) || "standard").trim().toLowerCase();
  const profil = profilRoh === "qualitaet" ? "qualitaet" : "standard";
  const region = String(eigen(env, GEMINI_ENV_NAMEN.region) || "europe-west3").trim();
  const projekt = String(eigen(env, GEMINI_ENV_NAMEN.projekt) || "").trim();
  const basisStandard = protokoll === "vertex_gemini"
    ? (region === "eu"
      ? "https://aiplatform.eu.rep.googleapis.com/v1"
      : (region === "europe-west3" ? STANDARD_VERTEX_BASIS : `https://${region}-aiplatform.googleapis.com/v1`))
    : STANDARD_DEV_BASIS;
  const basisUrl = String(eigen(env, GEMINI_ENV_NAMEN.basisUrl) || basisStandard).trim();
  const kurs = eurJeUsdAusEnv(env);
  const eurJeUsd = kurs.wert;
  const budget = geminiProduktivBudgetAusEnv(env);
  const avvDatum = String(eigen(env, GEMINI_ENV_NAMEN.avvDatum) || "").trim();
  const liveAktiv = eigen(env, GEMINI_ENV_NAMEN.liveSchalter) === "ja";
  const schluessel = eigen(env, GEMINI_ENV_NAMEN.schluessel);
  const schluesselGesetzt = schluessel !== undefined && schluessel !== null
    && (typeof schluessel !== "string" || schluessel.trim() !== "");
  const schluesselOk = schluesselWertOk(schluessel, protokoll);
  const schluesselStatus = schluesselOk ? "hinterlegt" : "vorgesehen";
  const schluesselFormatFehler = schluesselGesetzt && !schluesselOk;
  const urlOk = basisUrlPruefen(basisUrl).ok;
  const vertexOk = protokoll !== "vertex_gemini" || (/^[a-z][a-z0-9-]{4,62}$/.test(projekt) && /^[a-z0-9-]{2,32}$/.test(region));
  let jetztMs;
  try { jetztMs = typeof jetzt === "function" ? jetzt() : undefined; } catch { jetztMs = undefined; }
  const avvOk = avvDatumGueltig(avvDatum, jetztMs);
  const euResidenz = protokoll === "vertex_gemini" && istVertexEuBasisUrl(urlOk, basisUrl, region);
  const globalFreigabe = protokoll === "gemini_generate" && eigen(env, GEMINI_ENV_NAMEN.globalFreigabe) === "ja";
  const datenschutzModus = euResidenz ? "eu_datenresidenz" : (globalFreigabe ? "global_klarnamen_ohne_gesundheit" : "gesperrt");
  return {
    protokoll,
    endpunktUngueltig,
    profil,
    region,
    projekt,
    basisUrl,
    eurJeUsd,
    eurJeUsdOk: kurs.ok,
    monatsbudgetGesamtEuro: budget.monatsbudgetGesamtEuro,
    verfuegbaresGuthabenEuro: budget.verfuegbaresGuthabenEuro,
    verfuegbaresGuthabenGesetzt: budget.verfuegbaresGuthabenGesetzt,
    entwicklungsReserveEuro: budget.entwicklungsReserveEuro,
    entwicklungsReserveGesetzt: budget.entwicklungsReserveGesetzt,
    guthabenHinweise: budget.guthabenHinweise,
    tagesbudgetGesamtEuro: budget.tagesbudgetGesamtEuro,
    projektObergrenzeEuro: budget.projektObergrenzeEuro,
    pilotBetriebsLimitEuro: budget.pilotBetriebsLimitEuro,
    fensterBudgetEuro: budget.fensterBudgetEuro,
    effektivesMonatsBudgetEuro: budget.effektivesMonatsBudgetEuro,
    effektivesTagesBudgetEuro: budget.effektivesTagesBudgetEuro,
    budgetFehler: budget.budgetFehler,
    avvDatum,
    liveAktiv,
    schluesselOk,
    schluesselStatus,
    schluesselFormatFehler,
    authentifiziert: false,
    authentifizierungStatus: "nicht_geprueft",
    urlOk,
    vertexOk,
    avvOk,
    euResidenz,
    globalFreigabe,
    datenschutzModus,
  };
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
  if (e.endpunktUngueltig) fehlend.push("ENDPUNKT_UNGUELTIG");
  if (!e.liveAktiv) fehlend.push("LIVE_SCHALTER_AUS");
  if (!e.schluesselOk) fehlend.push("SCHLUESSEL_FEHLT");
  if (!e.avvOk) fehlend.push("AVV_DATUM_FEHLT");
  if (e.monatsbudgetGesamtEuro <= 0) fehlend.push("MONATSBUDGET_FEHLT");
  else if (e.budgetFehler || e.effektivesMonatsBudgetEuro <= 0 || e.effektivesTagesBudgetEuro <= 0 || e.fensterBudgetEuro <= 0) {
    fehlend.push("PRODUKTIV_BUDGET_ERSCHOEPFT");
  }
  if (!e.eurJeUsdOk) fehlend.push("EUR_JE_USD_UNGUELTIG");
  if (!e.urlOk) fehlend.push("BASIS_URL_UNGUELTIG");
  if (!e.vertexOk) fehlend.push("VERTEX_KONFIG_FEHLT");
  if (!(e.euResidenz || e.globalFreigabe)) fehlend.push("EU_RESIDENZ_FEHLT");
  const katalog = geminiKatalogFuerProfil(e.profil);
  const stufeId = (s) => Object.entries(katalog).find(([, v]) => v.stufe === s)?.[0] || "";
  const klarnamenAktiv = Boolean(e.avvOk && (e.euResidenz || e.globalFreigabe) && !e.endpunktUngueltig);
  return Object.freeze({
    anbieter: "google_gemini",
    protokoll: e.protokoll,
    profil: e.profil,
    region: e.protokoll === "vertex_gemini" ? e.region : "global",
    euDatenresidenz: e.euResidenz,
    datenschutzModus: e.datenschutzModus,
    globalFreigabe: e.globalFreigabe,
    globalPseudonymisiertFreigegeben: e.globalFreigabe,
    klarnamenGesperrt: !klarnamenAktiv,
    klarnamenAktiv,
    namensModus: klarnamenAktiv ? "klarnamen" : "alias",
    namensPolitikVersion: klarnamenAktiv ? "np-kn-1" : "np-1",
    gesundheitsdatenGesperrt: true,
    interactionsSpeicherungAus: true,
    missbrauchsUeberwachungTage: 55,
    bereit: fehlend.length === 0,
    fehlend: Object.freeze(fehlend),
    schluesselStatus: e.schluesselStatus,
    schluesselFormatFehler: e.schluesselFormatFehler,
    authentifiziert: e.authentifiziert,
    authentifizierungStatus: e.authentifizierungStatus,
    modelle: Object.freeze({
      stufe1: stufeId(1),
      stufe2: stufeId(2),
      stufe3: stufeId(3),
    }),
    wechselkursEuroJeUsd: e.eurJeUsd,
    regionalFaktor: (e.protokoll === "vertex_gemini" && e.region !== "global")
      ? GEMINI_PREISFAKTOREN.datenresidenzEu.faktor
      : GEMINI_PREISFAKTOREN.global.faktor,
    budgetSchutz: Object.freeze({
      monatsbudgetGesamtEuro: e.monatsbudgetGesamtEuro,
      verfuegbaresGuthabenEuro: e.verfuegbaresGuthabenEuro,
      entwicklungsReserveEuro: e.entwicklungsReserveEuro,
      projektObergrenzeEuro: e.projektObergrenzeEuro,
      pilotBetriebsLimitEuro: e.pilotBetriebsLimitEuro,
      fensterBudgetEuro: e.fensterBudgetEuro,
      effektivesMonatsBudgetEuro: e.effektivesMonatsBudgetEuro,
      effektivesTagesBudgetEuro: e.effektivesTagesBudgetEuro,
    }),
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
  { id: "54-F14", code: "F14", titel: "Was-wäre-wenn", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/personalansatz.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F15", code: "F15", titel: "Änderungsübersicht", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/intelligence/funktionen/aenderungsuebersicht.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F16", code: "F16", titel: "Regel-Übersetzer", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/regel-satz.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F17", code: "F17", titel: "Regel-Konflikte erklären", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/vorgaben-konflikte.mjs", modus: "deterministisch_plus_llm" },
  { id: "54-F18", code: "F18", titel: "Plan-Gutachten", stufe: 2, modell: "gemini-4-hydrogen", modul: "server/lib/intelligence/funktionen/gutachten.mjs", modus: "deterministisch_plus_llm" },
  { id: "55-F7A", code: "F7A", titel: "Altplan-Übernahme (maskiert)", stufe: 1, modell: "gemini-3.5-flash-lite", modul: "server/lib/intelligence/funktionen/altplan-maskierung.mjs", modus: "deterministisch_plus_llm" },
]);

/**
 * Löst die Modellkennungen im 19-Funktions-Katalog für ein Profil (`"standard"` / `"qualitaet"`) auf.
 * `GEMINI_FUNKTIONS_KATALOG_19` bleibt der unveränderte Standard-Katalog für Paritäts- und Spezifikationstests.
 * @param {string} [profil]
 */
export function geminiFunktionsKatalogFuerProfil(profil = "standard") {
  const p = typeof profil === "string" ? profil.trim().toLowerCase() : "standard";
  if (p !== "qualitaet") return GEMINI_FUNKTIONS_KATALOG_19;
  const katalog = geminiKatalogFuerProfil(p);
  const stufeId = (s) => Object.entries(katalog).find(([, v]) => v.stufe === s)?.[0] || "";
  return Object.freeze(
    GEMINI_FUNKTIONS_KATALOG_19.map((e) => Object.freeze({ ...e, modell: stufeId(e.stufe) || e.modell })),
  );
}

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
    zdrClaim: false,
    euHinweis: status.euDatenresidenz
      ? `Vertex AI EU-Datenresidenz (${status.region}, Faktor ${GEMINI_PREISFAKTOREN.datenresidenzEu.faktor}): Klarnamen-ID-Modus (np-kn-1) ohne Pseudonymisierung; Gesundheitsdaten strikt gesperrt; Interactions-API-Speicherung aus; bis 55 Tage Missbrauchsüberwachung, kein ZDR.`
      : status.globalFreigabe
        ? "Gemini Developer API (Paid Tier, global, EU-US DPF/SCCs, Zero Training, 55 Tage Missbrauchsüberwachung, kein ZDR): Klarnamen-ID-Modus (np-kn-1) ohne Pseudonymisierung; Gesundheitsdaten strikt gesperrt; Interactions-API-Speicherung aus; API-Call-Logging in Google AI Studio deaktivieren."
        : "Globaler Endpunkt aktiv — vor Produktivbetrieb Vertex AI (europe-west3) mit CDPA/AVV prüfen oder explizit CENTRIC_GEMINI_GLOBAL_FREIGABE=ja setzen (Klarnamen-ID-Modus np-kn-1 ohne Gesundheitsdaten; API-Call-Logging in Google AI Studio deaktivieren).",
    budgetSchutz: status.budgetSchutz,
    modellAnzahl: Object.keys(geminiKatalogFuerProfil(status.profil)).length,
    tarifDeckel,
    funktionen19: geminiFunktionsKatalogFuerProfil(status.profil),
    auslastung: zaehlerAuswerten(opt ? opt.zaehlerStand : null, opt ? opt.mandanten : []),
    envNamenOhneWerte: Object.freeze(Object.values(GEMINI_ENV_NAMEN)),
  });
}
