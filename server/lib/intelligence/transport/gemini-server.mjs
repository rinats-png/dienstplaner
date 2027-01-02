/* ==========================================================================
   INTELLIGENCE — SERVER-VERDRAHTUNG GOOGLE GEMINI API (BE-02 Welle 2 / W14)

   Zentrale, strikt fail-closed Server-Fassade für die 19 UB-03-BE02-Funktionen:
   - Liest keine neuen `CENTRIC_*`-Literale (Namen stammen ausschließlich aus
     `GEMINI_ENV_NAMEN` in `gemini-status.mjs` bzw. dynamisch zusammengesetzten
     Konstanten in `gateway/`).
   - Trennt strikt zwischen:
       1. `geminiBetriebsStatus(env)`            — sichere Booleans/Region/Modelle
       2. `geminiKundenCreditStand(...)`         — NUR Kundencredits & Warnstufen
          (niemals interne API-Budgets, Rest-Erlöse oder USD-Modellpreise!)
       3. `geminiBetreiberUebersicht(...)`       — Betreiber-Diagnose (nur 2FA),
          niemals Schlüssel, Projekt-ID oder personenbezogene Prompts
       4. `geminiGatePruefen(env)`               — BE-02-Gate inkl. EU-Residenz
       5. `geminiLaufzeitFuerServer(deps)`       — baut `erzeugeGeminiLaufzeit` nur
          bei vollständig offenem Gate inkl. EU-Datenresidenz (oder explizitem
          Test-Trockenlauf mit injiziertem `fetchFn`)
       6. `erzeugeProduktivesGeminiGateway(opt)` — gemeinsame produktive Factory
          für F9 (Hilfe-Assistent) und alle 19 KI-Funktionen.
   ========================================================================== */

import {
  GEMINI_FUNKTIONS_KATALOG_19,
  geminiLaufzeitStatus,
  geminiBetriebsStatus,
  geminiKundenCreditStand,
  geminiBetreiberUebersicht,
} from "./gemini-status.mjs";
import { erzeugeGeminiLaufzeit } from "./gemini-laufzeit.mjs";
import { erzeugeSchluesselbund } from "../gateway/schluessel.mjs";
import { erzeugeAudit } from "../gateway/audit.mjs";
import { modusAusUmgebung } from "../gateway/schalter.mjs";
import {
  NAMENSPOLITIK_WERTE,
  KLARNAMEN_POLITIK_STANDARD,
  GOOGLE_MISSBRAUCH_AUSNAHME,
} from "../gateway/namenspolitik.mjs";
import { parallelJeBetriebAufloesen } from "../gateway/limits.mjs";
import { getStore } from "../../ablage.mjs";
import {
  pilotBudgetAktivPruefen,
  pilotBudgetReservieren,
  pilotBudgetAbrechnen,
} from "../monitoring/pilot-budget.mjs";

export {
  GEMINI_FUNKTIONS_KATALOG_19,
  geminiBetriebsStatus,
  geminiKundenCreditStand,
  geminiBetreiberUebersicht,
};

const NOTSCHALTER_ENV_NAME = "CENTRIC" + "_KI_NOTSCHALTER";
const STANDARD_VERSIONEN = Object.freeze({ engine: "1.0", regelstand: "2026-12", tarifstand: "2026-12" });

export const GEMINI_NAMENSPOLITIK_STANDARD = Object.freeze({
  version: "np-1",
  ...NAMENSPOLITIK_WERTE,
});

export const GEMINI_KLARNAMEN_POLITIK_STANDARD = KLARNAMEN_POLITIK_STANDARD;

export const GEMINI_KLARNAMEN_UEBERMITTLUNG_STANDARD = Object.freeze({
  anbieter: GOOGLE_MISSBRAUCH_AUSNAHME.anbieter,
  zeroTraining: true,
  loeschfristTage: 7,
  optionaleLogsAus: true,
  optionaleFristTage: 7,
  missbrauchsUeberwachungTage: GOOGLE_MISSBRAUCH_AUSNAHME.maxTage,
  missbrauchsUeberwachungZweck: GOOGLE_MISSBRAUCH_AUSNAHME.zweck,
  gesundheitEnthalten: false,
});

const eigen = (o, k) => (o && typeof o === "object" && Object.hasOwn(o, k) ? o[k] : undefined);

/**
 * Standard-Anbindung der BE-24-Pilotbudget-Steuerung über den Hauptstore `centric`.
 * Löst den Store erst beim tatsächlichen Aufruf auf; ist Store/Umgebung in Unit-Tests
 * nicht konfiguriert, wird sauber durchgereicht (kein Abbruch beim Factory-Aufbau).
 * @param {{ storeHolen?: () => any, warnungHaken?: (warnungenNeu: any[]) => void | Promise<void> }} [opt]
 */
export function erzeugeStandardPilotBudgetSteuerung({ storeHolen, warnungHaken } = {}) {
  const holeStore = () => (typeof storeHolen === "function"
    ? storeHolen()
    : getStore({ name: "centric", consistency: "strong" }));
  const steuerung = {
    istPilot: async ({ raum, mandantId, jetzt } = {}) => {
      let s;
      try { s = holeStore(); } catch { return false; }
      if (!s || typeof s.get !== "function") return false;
      const pr = await pilotBudgetAktivPruefen(s, { raum, mandantId, jetzt });
      return pr.istPilot === true;
    },
    reservieren: async (eingabe = {}) => {
      let s;
      try { s = holeStore(); } catch {
        return { ok: false, code: "kein_pilot", grund: "store_nicht_verfuegbar", kundenHinweis: null };
      }
      if (!s || typeof s.get !== "function" || typeof s.setJSON !== "function") {
        return { ok: false, code: "kein_pilot", grund: "store_nicht_verfuegbar", kundenHinweis: null };
      }
      return pilotBudgetReservieren(s, eingabe);
    },
    abrechnen: async (eingabe = {}) => {
      let s;
      try { s = holeStore(); } catch {
        return { ok: false, grund: "store_nicht_verfuegbar", warnungenNeu: [] };
      }
      if (!s || typeof s.get !== "function" || typeof s.setJSON !== "function") {
        return { ok: false, grund: "store_nicht_verfuegbar", warnungenNeu: [] };
      }
      return pilotBudgetAbrechnen(s, eingabe);
    },
  };
  if (typeof warnungHaken === "function") steuerung.warnungHaken = warnungHaken;
  return Object.freeze(steuerung);
}

/**
 * Prüft das vollständige BE-02-Gate inkl. EU-Datenresidenz (`vertex_gemini` + `europe-*`).
 * Gibt niemals API-Schlüssel, Projekt-ID oder Rohwerte aus `env` zurück.
 * @param {Record<string, string | undefined>} [env]
 * @param {() => number} [jetzt]
 */
export function geminiGatePruefen(env = process.env, jetzt = Date.now) {
  const status = geminiLaufzeitStatus(env, jetzt);
  const fehlend = [...status.fehlend];
  const residenzOk = status.euDatenresidenz === true || status.globalPseudonymisiertFreigegeben === true;
  if (!residenzOk && !fehlend.includes("EU_RESIDENZ_FEHLT")) fehlend.push("EU_RESIDENZ_FEHLT");
  return Object.freeze({
    offen: fehlend.length === 0,
    fehlend: Object.freeze(fehlend),
    status,
  });
}

function notschalterListeAusEnv(env) {
  const roh = String(eigen(env, NOTSCHALTER_ENV_NAME) ?? "").trim();
  if (roh === "" || roh === "false") return { globalGesperrt: false, liste: null };
  const liste = roh.split(/[\s,]+/).filter(Boolean);
  if (!liste.length || !liste.every((e) => /^[^/=]+\/[^/=]+$/.test(e))) {
    return { globalGesperrt: true, liste: null };
  }
  return { globalGesperrt: false, liste };
}

function notschalterGreiftAusEnv(env, raum, betrieb) {
  const stand = notschalterListeAusEnv(env);
  if (stand.globalGesperrt) return true;
  if (!stand.liste) return false;
  if (typeof raum !== "string" || !raum.trim()
    || (typeof betrieb === "string" ? !betrieb.trim() : !(typeof betrieb === "number" && Number.isFinite(betrieb)))) {
    return true;
  }
  return stand.liste.includes(`${raum}/${betrieb}`);
}

/**
 * Fail-closed Server-Wrapper um `erzeugeGeminiLaufzeit`.
 * Liefert `null`, solange nicht alle BE-02-Voraussetzungen inkl. EU-Datenresidenz
 * erfüllt sind (Ausnahme: expliziter Test-Trockenlauf `erlaubeTrockenlauf: true` mit `fetchFn`,
 * wobei `erzeugeGeminiLaufzeit` selbst weiterhin strikt `status.bereit && euResidenzOk` erzwingt).
 * @param {any} deps
 */
export function geminiLaufzeitFuerServer(deps) {
  if (!deps || typeof deps !== "object") return null;
  if (typeof deps.ladeBestand !== "function" || !deps.schluesselbund || !deps.audit || !deps.versionen || typeof deps.tarifFuer !== "function") {
    return null;
  }
  let parallelJeBetrieb;
  try {
    parallelJeBetrieb = parallelJeBetriebAufloesen(deps.parallelJeBetrieb);
  } catch {
    return null;
  }
  const env = deps.env && typeof deps.env === "object" ? deps.env : process.env;
  const gate = geminiGatePruefen(env, deps.jetzt);
  const trockenTest = deps.erlaubeTrockenlauf === true && typeof deps.fetchFn === "function";
  if (!gate.offen && !trockenTest) return null;
  return erzeugeGeminiLaufzeit({ ...deps, env, parallelJeBetrieb });
}

/**
 * Gemeinsame produktive, strikt fail-closed Gemini-Gateway-Fabrik (W14)
 * für F9 (Hilfe-Assistent) und alle 19 KI-Funktionen.
 *
 * Gibt strikt `null` zurück, sobald das BE-02-Gate geschlossen ist
 * (Live-Schalter !== "ja", fehlender Schlüssel, fehlende AVV/Budget/Vertex-Konfig,
 * fehlende EU-Datenresidenz, fehlender Schlüsselbund oder fehlende Pflichtabhängigkeiten) —
 * 0 Netzaufrufe, keine Attrappe, kein Fake-Ergebnis.
 * @param {any} [optionen]
 */
export function erzeugeProduktivesGeminiGateway(optionen = {}) {
  if (!optionen || typeof optionen !== "object" || Array.isArray(optionen)) return null;
  let parallelJeBetrieb;
  try {
    parallelJeBetrieb = parallelJeBetriebAufloesen(optionen.parallelJeBetrieb);
  } catch {
    return null;
  }
  const env = optionen.env && typeof optionen.env === "object" ? optionen.env : process.env;
  const gate = geminiGatePruefen(env, optionen.jetzt);
  if (!gate.offen) return null;

  let schluesselbund = optionen.schluesselbund || null;
  if (!schluesselbund) {
    try {
      schluesselbund = erzeugeSchluesselbund({ env });
    } catch {
      return null;
    }
  }

  let audit = optionen.audit || null;
  if (!audit && typeof optionen.auditSenke === "function") {
    audit = erzeugeAudit({ senke: optionen.auditSenke, jetzt: optionen.jetzt });
  }
  if (!audit || typeof audit.pflicht !== "function" || typeof audit.melden !== "function") return null;
  if (typeof optionen.ladeBestand !== "function") return null;
  if (typeof optionen.tarifFuer !== "function") return null;
  if (typeof optionen.senke !== "function") return null;

  const schalter = optionen.schalter || {
    prozess: () => modusAusUmgebung(env),
    laufzeit: () => (notschalterListeAusEnv(env).globalGesperrt ? "aus" : "an"),
  };

  const aufruferAktiv = typeof optionen.betriebAktiv === "function" ? optionen.betriebAktiv : () => false;
  const mandantIdFuer = typeof optionen.mandantIdFuer === "function"
    ? optionen.mandantIdFuer
    : (sitzung) => (sitzung && typeof sitzung.mandantId === "string" ? sitzung.mandantId : "");
  const betriebAktiv = async (sitzung) => {
    const raum = sitzung && typeof sitzung.bestand === "string" ? sitzung.bestand : "";
    if (notschalterGreiftAusEnv(env, raum, mandantIdFuer(sitzung))) return false;
    return (await aufruferAktiv(sitzung)) === true;
  };

  const namenspolitik = Object.hasOwn(optionen, "namenspolitik")
    ? optionen.namenspolitik
    : GEMINI_NAMENSPOLITIK_STANDARD;

  const klarnamenPolitik = Object.hasOwn(optionen, "klarnamenPolitik")
    ? optionen.klarnamenPolitik
    : GEMINI_KLARNAMEN_POLITIK_STANDARD;
  const klarnamenUebermittlung = Object.hasOwn(optionen, "klarnamenUebermittlung")
    ? optionen.klarnamenUebermittlung
    : (klarnamenPolitik ? GEMINI_KLARNAMEN_UEBERMITTLUNG_STANDARD : undefined);

  const pilotBudgetSteuerung = Object.hasOwn(optionen, "pilotBudgetSteuerung")
    ? optionen.pilotBudgetSteuerung
    : erzeugeStandardPilotBudgetSteuerung({
      storeHolen: optionen.pilotBudgetStore ? () => optionen.pilotBudgetStore : undefined,
      warnungHaken: typeof optionen.pilotWarnungHaken === "function" ? optionen.pilotWarnungHaken : undefined,
    });

  const deps = {
    env,
    ladeBestand: optionen.ladeBestand,
    schluesselbund,
    audit,
    versionen: optionen.versionen || STANDARD_VERSIONEN,
    tarifFuer: optionen.tarifFuer,
    zusatzpaketeFuer: optionen.zusatzpaketeFuer,
    funktionenFreigegeben: optionen.funktionenFreigegeben,
    schalter,
    betriebAktiv,
    namenspolitik,
    ...(klarnamenPolitik !== null && klarnamenPolitik !== undefined ? { klarnamenPolitik } : {}),
    ...(klarnamenUebermittlung !== null && klarnamenUebermittlung !== undefined ? { klarnamenUebermittlung } : {}),
    ...(optionen.klarnamenGate !== undefined ? { klarnamenGate: optionen.klarnamenGate } : {}),
    ...(optionen.anbieterKlarnamenGate !== undefined ? { anbieterKlarnamenGate: optionen.anbieterKlarnamenGate } : {}),
    senke: optionen.senke,
    startStand: optionen.startStand,
    gesamtTagesCredits: optionen.gesamtTagesCredits,
    gesamtHartTagesCredits: optionen.gesamtHartTagesCredits,
    gesamtHartTagesKostenMikroEuro: optionen.gesamtHartTagesKostenMikroEuro,
    gesamtHartMonatsKostenMikroEuro: optionen.gesamtHartMonatsKostenMikroEuro,
    fensterBudgetMikroEuro: optionen.fensterBudgetMikroEuro,
    circuitBreaker: optionen.circuitBreaker,
    personJeStunde: optionen.personJeStunde,
    personJeTag: optionen.personJeTag,
    parallelJeBetrieb,
    gleicheAnfrageJe10Min: optionen.gleicheAnfrageJe10Min,
    tageslimitAnteil: optionen.tageslimitAnteil,
    tageslimitMinCredits: optionen.tageslimitMinCredits,
    ...(optionen.praxistestSteuerung !== undefined ? { praxistestSteuerung: optionen.praxistestSteuerung } : {}),
    ...(pilotBudgetSteuerung !== undefined ? { pilotBudgetSteuerung } : {}),
    ausgabeTokenMax: optionen.ausgabeTokenMax,
    fristMs: optionen.fristMs,
    zeiten: optionen.zeiten,
    schlafen: optionen.schlafen,
    alarmHaken: optionen.alarmHaken,
    bausteinKatalog: optionen.bausteinKatalog,
    faktenquelle: optionen.faktenquelle,
    gegenrechnung: optionen.gegenrechnung,
    hoechsteStufe: optionen.hoechsteStufe,
    fetchFn: optionen.fetchFn,
    jetzt: optionen.jetzt,
    katalog: optionen.katalog,
    aufrufProtokollSenke: optionen.aufrufProtokollSenke,
    aufrufMetaKontext: optionen.aufrufMetaKontext,
    kategorie: optionen.kategorie,
    verarbeitungsArt: optionen.verarbeitungsArt,
  };

  let laufzeit;
  try {
    laufzeit = geminiLaufzeitFuerServer(deps);
  } catch {
    return null;
  }
  if (!laufzeit || !laufzeit.gateOffen) return null;

  return Object.freeze({
    status: gate.status,
    gate,
    laufzeit,
    namensModus: laufzeit.namensModus,
    gateway: laufzeit.gateway,
    hilfeGateway: laufzeit.hilfeGateway,
    limits: laufzeit.limits,
    kostenfenster: laufzeit.kostenfenster,
    registry: laufzeit.registry,
    kostenrechner: laufzeit.kostenrechner,
  });
}
