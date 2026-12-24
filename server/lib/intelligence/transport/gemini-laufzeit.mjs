/* ==========================================================================
   INTELLIGENCE — ZENTRALE PRODUKTIVE GOOGLE-GEMINI-LAUFZEIT (BE-02)

   Verdrahtet `gemini-katalog.mjs`, `http-transport.mjs`, `erzeugeLiveAnbieter`,
   `Limits`, `erzeugeGateway` und `erzeugeHilfeEinhaengung` (F9) zu einer
   einzigen, zentral wartbaren, mandantengetrennten Laufzeit-Factory.

   Invarianten:
   - Liest NIE `process.env` selbst (erhält `env` als Argument — wie `anbieter-live.mjs`).
   - Strikt fail-closed: ohne gesetztes `CENTRIC_KI_ANBIETER_LIVE=ja`, gültiges
     `CENTRIC_KI_AVV_DATUM`, gültigen Schlüssel, gültiges Monatsbudget und
     (bei Vertex AI) Projekt/Region wird kein Live-Aufruf ausgeführt.
   - Verbindliche §-2-Tarifdeckel je Kundenbetrieb (0 Querfinanzierung,
     0 Auto-Nachbuchung, atomare Reservierung über `Limits`).
   - Keine Schlüssel in Statusausgaben, Fehlermeldungen oder Protokollen.
   ========================================================================== */

import { erzeugeLiveAnbieter, LIVE_SCHALTER_NAME, LIVE_SCHLUESSEL_NAME } from "../gateway/anbieter-live.mjs";
import { erzeugeGateway } from "../gateway/gateway.mjs";
import { Limits } from "../gateway/limits.mjs";
import { erzeugeHilfeEinhaengung } from "../funktionen/hilfe-einhaengung.mjs";
import { MIKRO_JE_EURO } from "../credits-vorgaben.mjs";
import {
  GEMINI_MODELLKATALOG,
  GEMINI_PREISFAKTOREN,
  GEMINI_TARIF_DECKEL_BE02,
  GEMINI_WECHSELKURS_VORGABE,
  geminiRegistryAusKatalog,
  erzeugeGeminiKostenrechner,
} from "./gemini-katalog.mjs";
import { basisUrlPruefen, erzeugeHttpTransport } from "./http-transport.mjs";

export const GEMINI_ENV_NAMEN = Object.freeze({
  liveSchalter: LIVE_SCHALTER_NAME,
  schluessel: LIVE_SCHLUESSEL_NAME,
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
const MAX_ZUSATZPAKETE_JE_MONAT = 50;

const eigen = (o, k) => (o && typeof o === "object" && Object.hasOwn(o, k) ? o[k] : undefined);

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

function endpunktAusEnv(env) {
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
  const schluesselOk = typeof schluessel === "string" && schluessel.replace(/\s+/g, "").length >= 20;
  const urlOk = basisUrlPruefen(basisUrl).ok;
  const vertexOk = protokoll !== "vertex_gemini" || (/^[a-z][a-z0-9-]{4,62}$/.test(projekt) && /^[a-z0-9-]{2,32}$/.test(region));
  const avvOk = /^\d{4}-\d{2}-\d{2}$/.test(avvDatum);
  const euResidenz = protokoll === "vertex_gemini" && region.startsWith("europe-");
  return { protokoll, region, projekt, basisUrl, eurJeUsd, monatsbudgetGesamtEuro, avvDatum, liveAktiv, schluesselOk, urlOk, vertexOk, avvOk, euResidenz };
}

/**
 * Gibt ausschließlich sichere Booleans, Modellkennungen und Statuscodes zurück —
 * niemals Schlüssel, Projektkennungen oder Zugangsdaten.
 * @param {Record<string, string | undefined>} [env]
 */
export function geminiLaufzeitStatus(env = {}) {
  const e = endpunktAusEnv(env);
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

/**
 * Baut die vollständige, mandantengetrennte Gemini-Gateway-Laufzeit (inkl. F9-Einhängung).
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   ladeBestand: (raum: string) => any | Promise<any>,
 *   schluesselbund: any,
 *   audit: any,
 *   versionen: { engine: string, regelstand: string, tarifstand: string },
 *   tarifFuer: (betrieb: string) => "intelligence"|"plus"|"max"|null,
 *   zusatzpaketeFuer?: (betrieb: string) => number,
 *   funktionenFreigegeben?: Iterable<string>,
 *   schalter?: { prozess: () => unknown, laufzeit: () => unknown },
 *   betriebAktiv?: (sitzung: any) => boolean | Promise<boolean>,
 *   namenspolitik?: any,
 *   senke?: any,
 *   startStand?: { betriebe: Record<string, any>, gesamt: { tag?: string, credits?: number, kostenTag?: number } },
 *   gesamtTagesCredits?: number,
 *   gesamtHartTagesCredits?: number,
 *   gesamtHartTagesKostenMikroEuro?: number,
 *   ausgabeTokenMax?: number,
 *   fetchFn?: typeof fetch,
 *   jetzt?: () => number,
 *   katalog?: Record<string, any>,
 * }} deps
 */
export function erzeugeGeminiLaufzeit(deps) {
  const env = deps && deps.env && typeof deps.env === "object" ? deps.env : {};
  const e = endpunktAusEnv(env);
  const status = geminiLaufzeitStatus(env);
  const registry = geminiRegistryAusKatalog({ katalog: deps.katalog ?? GEMINI_MODELLKATALOG });
  const ausgabeTokenMax = deps.ausgabeTokenMax ?? 8_000;
  const kostenrechner = erzeugeGeminiKostenrechner({
    registry,
    katalog: deps.katalog ?? GEMINI_MODELLKATALOG,
    ausgabeTokenMax,
    aufschlag: e.euResidenz ? GEMINI_PREISFAKTOREN.datenresidenzEu.faktor : GEMINI_PREISFAKTOREN.global.faktor,
    euroJeUsd: e.eurJeUsd,
  });

  const zusatzFn = typeof deps.zusatzpaketeFuer === "function" ? deps.zusatzpaketeFuer : () => 0;
  const grenzenFuer = (betrieb) => {
    const tarifId = deps.tarifFuer(betrieb);
    if (!tarifId) return null;
    const g = mandantenBudgetGrenzen({ tarifId, zusatzpakete: zusatzFn(betrieb) });
    return g ? { credits: g.credits, budgetMikroEuro: g.budgetMikroEuro } : null;
  };

  const tagesKostenDach = Number.isSafeInteger(deps.gesamtHartTagesKostenMikroEuro) && deps.gesamtHartTagesKostenMikroEuro > 0
    ? deps.gesamtHartTagesKostenMikroEuro
    : Math.max(1, Math.round(Math.max(e.monatsbudgetGesamtEuro, 8) * MIKRO_JE_EURO));

  const limits = new Limits({
    jetzt: deps.jetzt,
    tarifFuer: deps.tarifFuer,
    grenzenFuer,
    gesamtTagesCredits: deps.gesamtTagesCredits ?? 50_000,
    gesamtHartTagesCredits: deps.gesamtHartTagesCredits ?? 100_000,
    gesamtHartTagesKostenMikroEuro: tagesKostenDach,
    senke: deps.senke,
  });
  if (deps.startStand !== undefined) limits.ladeStand(deps.startStand);

  let transport = null;
  if (e.urlOk && e.vertexOk && (typeof deps.fetchFn === "function" || status.bereit)) {
    transport = erzeugeHttpTransport({
      basisUrl: e.basisUrl,
      protokoll: e.protokoll,
      projekt: e.protokoll === "vertex_gemini" ? e.projekt : undefined,
      region: e.protokoll === "vertex_gemini" ? e.region : undefined,
      fetchFn: deps.fetchFn,
      netzFreigabe: status.bereit,
    });
  }

  const anbieter = erzeugeLiveAnbieter({
    env,
    konfig: {
      freigabe: status.bereit,
      monatsbudget: e.monatsbudgetGesamtEuro,
      avv: e.avvOk ? { status: "bestaetigt", datum: e.avvDatum } : undefined,
    },
    transport: transport || undefined,
    jetzt: deps.jetzt,
  });

  const gateway = erzeugeGateway({
    anbieter,
    ladeBestand: deps.ladeBestand,
    schluesselbund: deps.schluesselbund,
    registry,
    ausgabeTokenMax,
    versionen: deps.versionen,
    limits,
    audit: deps.audit,
    schalter: deps.schalter,
    betriebAktiv: deps.betriebAktiv,
    funktionenFreigegeben: deps.funktionenFreigegeben,
    namenspolitik: deps.namenspolitik,
    jetzt: deps.jetzt,
    requireHartTagesKosten: true,
    kostenMaxJeStufe: (stufe) => kostenrechner.kostenMaxJeStufe(stufe),
    kostenIst: (stufe, nutzung) => kostenrechner.kostenIst(stufe, nutzung),
  });

  const hilfeEinhaengung = erzeugeHilfeEinhaengung({
    anbieter,
    ladeBestand: deps.ladeBestand,
    schluesselbund: deps.schluesselbund,
    registry,
    ausgabeTokenMax,
    versionen: deps.versionen,
    limits,
    audit: deps.audit,
    schalter: deps.schalter,
    betriebAktiv: deps.betriebAktiv,
    namenspolitik: deps.namenspolitik,
    jetzt: deps.jetzt,
    requireHartTagesKosten: true,
    kostenMaxJeStufe: (stufe) => kostenrechner.kostenMaxJeStufe(stufe),
    kostenIst: (stufe, nutzung) => kostenrechner.kostenIst(stufe, nutzung),
  });

  return Object.freeze({
    status,
    registry,
    kostenrechner,
    anbieter,
    limits,
    gateway,
    hilfeGateway: hilfeEinhaengung.hilfeGateway,
  });
}
