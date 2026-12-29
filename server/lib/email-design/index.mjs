/* ==========================================================================
   CRYSTAL E-MAIL-DESIGN — ZENTRALE VORLAGEN-REGISTRY

   Vereint alle Vorlagen aus:
   - vorlagen-website.mjs (WEBSITE_VORLAGEN), vorlagen-konto.mjs (KONTO_VORLAGEN)
   - vorlagen-planung.mjs (PLANUNG_VORLAGEN), vorlagen-abrechnung.mjs
     (ABRECHNUNG_VORLAGEN), vorlagen-betrieb.mjs (BETRIEB_VORLAGEN)
   ========================================================================== */

import { LOGO_CID } from "./logo-cid.mjs";
import { emailKonfig } from "./konfig.mjs";
import { sicherRendern } from "./layout.mjs";
import { WEBSITE_VORLAGEN } from "./vorlagen-website.mjs";
import { KONTO_VORLAGEN } from "./vorlagen-konto.mjs";
import { PLANUNG_VORLAGEN } from "./vorlagen-planung.mjs";
import { ABRECHNUNG_VORLAGEN } from "./vorlagen-abrechnung.mjs";
import { BETRIEB_VORLAGEN, betreiberEmpfaengerErlaubt } from "./vorlagen-betrieb.mjs";

const GRUPPEN = Object.freeze({
  website: WEBSITE_VORLAGEN,
  konto: KONTO_VORLAGEN,
  planung: PLANUNG_VORLAGEN,
  abrechnung: ABRECHNUNG_VORLAGEN,
  betrieb: BETRIEB_VORLAGEN,
});

const WEBSITE_KONTO_GRUPPEN = new Set(["website", "konto"]);

function baueRegistry(gruppen) {
  const reg = Object.create(null);
  const gruppenZuId = Object.create(null);
  const doppelteIds = [];
  for (const [gruppenName, eintraege] of Object.entries(gruppen)) {
    if (!eintraege || typeof eintraege !== "object") continue;
    for (const id of Object.keys(eintraege)) {
      if (id in reg) {
        doppelteIds.push(id);
        continue;
      }
      reg[id] = eintraege[id];
      gruppenZuId[id] = gruppenName;
    }
  }
  return {
    reg: Object.freeze(reg),
    gruppenZuId: Object.freeze(gruppenZuId),
    doppelteIds: Object.freeze(doppelteIds),
  };
}

const { reg: VORLAGEN_REGISTRY, gruppenZuId: VORLAGEN_GRUPPE, doppelteIds: DOPPELTE_IDS } = baueRegistry(GRUPPEN);
const VORLAGEN_IDS = Object.freeze(Object.keys(VORLAGEN_REGISTRY));

/** Neutrale, datensparsame Klartext-Rückfälle ohne PII, Art. 9 oder Geheimnisse. */
function sichererFallbackText(vorlageId) {
  if (PLANUNG_VORLAGEN && Object.prototype.hasOwnProperty.call(PLANUNG_VORLAGEN, vorlageId)) {
    return "Es liegt eine neue Mitteilung in CENTRIC vor. Bitte melde dich in CENTRIC an, um die Details einzusehen.";
  }
  if (BETRIEB_VORLAGEN && Object.prototype.hasOwnProperty.call(BETRIEB_VORLAGEN, vorlageId)) {
    return "Es liegt eine neue Betriebsmeldung für CENTRIC vor. Bitte prüfen Sie die Details in der Betreiberkonsole.";
  }
  return "Es liegt eine neue Nachricht von CENTRIC vor. Bitte prüfen Sie die Details in der Anwendung.";
}

function sichererFallbackBetreff(vorlageId) {
  if (PLANUNG_VORLAGEN && Object.prototype.hasOwnProperty.call(PLANUNG_VORLAGEN, vorlageId)) {
    return "Neue Mitteilung — CENTRIC";
  }
  if (BETRIEB_VORLAGEN && Object.prototype.hasOwnProperty.call(BETRIEB_VORLAGEN, vorlageId)) {
    return "CENTRIC Betriebsmeldung";
  }
  return "Nachricht von CENTRIC";
}

/** Gibt eine unveränderliche Liste aller registrierten `vorlageId`s zurück. */
export function alleVorlagenIds() {
  return [...VORLAGEN_IDS];
}

/**
 * Rendert eine registrierte Vorlage mit `sicherRendern()`-Klartext-Fallback.
 * Unbekannte Kennungen werden fail-closed abgewiesen (kein stiller Versand
 * einer fremden Vorlage).
 *
 * @param {string} id
 * @param {Record<string, unknown>} [daten]
 * @param {Record<string, string | undefined>} [env]
 * @returns {{ vorlageId: string, betreff: string, html: string | undefined, text: string, inlineBilder: Array<{ cid: string, contentType: string, dateiname: string, daten: Buffer | Uint8Array }>, fallback?: boolean }}
 */
export function vorlageRendern(id, daten = {}, env = process.env) {
  if (typeof id !== "string" || !Object.prototype.hasOwnProperty.call(VORLAGEN_REGISTRY, id)) {
    throw new RangeError("Unbekannte E-Mail-Vorlage.");
  }
  const fn = VORLAGEN_REGISTRY[id];
  if (typeof fn !== "function") {
    throw new TypeError("E-Mail-Vorlage ist nicht aufrufbar.");
  }
  const sichereDaten = daten && typeof daten === "object" ? daten : {};
  const fallbackText = sichererFallbackText(id);
  const fallbackBetreff = sichererFallbackBetreff(id);

  /* Sicherheits-Gate (fail-closed vor sicherRendern): Interne KI-Kostenwarnung
     darf niemals — auch nicht als Klartext-Fallback — an nicht freigegebene
     Empfänger gerendert werden. */
  if (id === "ki_kostenwarnung") {
    const ziel = sichereDaten.empfaenger ?? sichereDaten.an;
    if (ziel !== undefined && ziel !== null && String(ziel).trim() !== "") {
      if (!betreiberEmpfaengerErlaubt(ziel, emailKonfig(env), env)) {
        throw new RangeError("Empfänger ist nicht für interne KI-Kostenwarnungen freigegeben.");
      }
    }
  }

  let roh;
  const gruppe = VORLAGEN_GRUPPE[id];
  const mitOptKonfig = WEBSITE_KONTO_GRUPPEN.has(gruppe);
  try {
    roh = sicherRendern(() => {
      const konfig = emailKonfig(env);
      /* Website-/Konto-Vorlagen erwarten (daten, { konfig }), die übrigen (daten, konfig[, env]). */
      return mitOptKonfig
        ? fn(sichereDaten, { konfig })
        : (gruppe === "betrieb" ? fn(sichereDaten, konfig, env) : fn(sichereDaten, konfig));
    }, fallbackText);
  } catch {
    return {
      vorlageId: id,
      betreff: fallbackBetreff,
      html: undefined,
      text: fallbackText,
      inlineBilder: [],
      fallback: true,
    };
  }

  if (typeof roh === "string") {
    return {
      vorlageId: id,
      betreff: fallbackBetreff,
      html: undefined,
      text: roh || fallbackText,
      inlineBilder: [],
      fallback: true,
    };
  }

  if (!roh || typeof roh !== "object") {
    return {
      vorlageId: id,
      betreff: fallbackBetreff,
      html: undefined,
      text: fallbackText,
      inlineBilder: [],
      fallback: true,
    };
  }

  const betreffSauber = typeof roh.betreff === "string" && roh.betreff.trim()
    ? roh.betreff.replace(/[\r\n\0]+/g, " ").trim().slice(0, 180)
    : fallbackBetreff;
  const textSauber = typeof roh.text === "string" && roh.text.trim() ? roh.text : fallbackText;
  const htmlSauber = typeof roh.html === "string" && roh.html.trim() ? roh.html : undefined;
  const bilder = Array.isArray(roh.inlineBilder) ? roh.inlineBilder : [];

  return {
    vorlageId: id,
    betreff: betreffSauber,
    html: htmlSauber,
    text: textSauber,
    inlineBilder: bilder,
    ...(roh.fallback || !htmlSauber ? { fallback: true } : {}),
  };
}

/**
 * Liefert einen geheimnisfreien Gesundheitsbericht über Registry, Gruppen und
 * Konfiguration (ohne Umgebungswerte, Passwörter oder Schlüssel offenzulegen).
 *
 * @param {Record<string, string | undefined>} [env]
 */
export function emailDesignGesundheit(env = process.env) {
  const konfigFehler = [];
  let konfigOk = false;
  try {
    const k = emailKonfig(env);
    konfigOk = !!k && typeof k === "object";
  } catch {
    konfigFehler.push("EMAIL_KONFIG_FEHLER");
  }

  const defekteIds = VORLAGEN_IDS.filter((id) => typeof VORLAGEN_REGISTRY[id] !== "function");
  const gruppenZaehler = Object.fromEntries(
    Object.entries(GRUPPEN).map(([name, obj]) => [
      name,
      obj && typeof obj === "object" ? Object.keys(obj).length : 0,
    ]),
  );

  return {
    ok: konfigOk && DOPPELTE_IDS.length === 0 && defekteIds.length === 0 && VORLAGEN_IDS.length > 0,
    vorlagenAnzahl: VORLAGEN_IDS.length,
    gruppen: gruppenZaehler,
    vorlagenIds: [...VORLAGEN_IDS],
    doppelteIds: [...DOPPELTE_IDS],
    defekteIds,
    konfigFehler,
    logoCid: typeof LOGO_CID === "string" && LOGO_CID.length > 0 ? LOGO_CID : null,
  };
}

export {
  WEBSITE_VORLAGEN,
  KONTO_VORLAGEN,
  PLANUNG_VORLAGEN,
  ABRECHNUNG_VORLAGEN,
  BETRIEB_VORLAGEN,
};
