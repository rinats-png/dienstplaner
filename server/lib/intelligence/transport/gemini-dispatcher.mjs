/* ==========================================================================
   INTELLIGENCE — BE-02 WELLE 3: 19-FUNKTIONS-DISPATCHER, PARITÄTSPRÜFUNG,
   §-2-WIRTSCHAFTLICHKEITSBERICHT & BETREIBER-AKTIVIERUNGSVORPRÜFUNG

   Strikt fail-closed:
   - Kein direkter Zugriff auf `process.env`, keine neuen `CENTRIC_*`-Literale,
     kein Netzaufruf ohne vollständig offenes BE-02-Gate (oder expliziten Test-
     Trockenlauf mit injiziertem `fetchFn`).
   - Keine Ausgabe von API-Schlüsseln, Zugangsdaten oder Projektkennungen.
   - Lokale 0-€-Wege (`55-F7B` und `58`) sind ausdrücklich ausgeschlossen.
   ========================================================================== */

import { STARTSTUFE, startstufe } from "../gateway/router.mjs";
import { FUNKTIONS_TOKEN_LIMITS } from "../gateway/limits.mjs";
import {
  GEMINI_FUNKTIONS_KATALOG_19,
  geminiLaufzeitStatus,
  mandantenBudgetGrenzen,
} from "./gemini-status.mjs";
import { geminiKatalogFuerProfil, pruefeCreditWirtschaftlichkeit } from "./gemini-katalog.mjs";
import {
  geminiGatePruefen,
  geminiLaufzeitFuerServer,
  erzeugeProduktivesGeminiGateway,
  erzeugeStandardPilotBudgetSteuerung,
} from "./gemini-server.mjs";

const TARIFE_BE02 = Object.freeze(["intelligence", "plus", "max", "zusatzpaket"]);

const tief = (o) => {
  if (!o || typeof o !== "object") return o;
  for (const v of Object.values(o)) if (v && typeof v === "object") tief(v);
  return Object.freeze(o);
};

/**
 * Prüft 1:1-Parität zwischen `GEMINI_FUNKTIONS_KATALOG_19` (1 Gateway + 18 Funktionen)
 * und `STARTSTUFE` im Router sowie den Ausschluss lokaler 0-€-Wege (`55-F7B`, `58`).
 */
export function geminiKatalogParitaetPruefen() {
  const funktionsEintraege = GEMINI_FUNKTIONS_KATALOG_19.filter((e) => e.code !== "GATEWAY");
  const katalogCodes = new Map();
  const doppelteCodes = [];
  for (const e of funktionsEintraege) {
    if (katalogCodes.has(e.code)) doppelteCodes.push(e.code);
    katalogCodes.set(e.code, e.stufe);
  }
  const routerCodes = Object.keys(STARTSTUFE);
  const fehlendImKatalog = routerCodes.filter((c) => !katalogCodes.has(c));
  const fehlendInStartstufe = [...katalogCodes.keys()].filter((c) => !Object.hasOwn(STARTSTUFE, c));
  const fehlendInTokenLimits = routerCodes.filter((c) => !Object.hasOwn(FUNKTIONS_TOKEN_LIMITS, c));
  const stufenAbweichungen = [];
  for (const c of routerCodes) {
    if (katalogCodes.has(c) && katalogCodes.get(c) !== STARTSTUFE[c]) {
      stufenAbweichungen.push({ code: c, katalog: katalogCodes.get(c), router: STARTSTUFE[c] });
    }
  }
  const lokaleWegeAusgeschlossen = !GEMINI_FUNKTIONS_KATALOG_19.some(
    (e) => e.id === "55-F7B" || e.id === "58" || e.code === "F7B",
  );
  const anzahlGesamt = GEMINI_FUNKTIONS_KATALOG_19.length;
  const anzahlFunktionen = funktionsEintraege.length;
  const ok =
    anzahlGesamt === 19 &&
    anzahlFunktionen === 18 &&
    doppelteCodes.length === 0 &&
    fehlendImKatalog.length === 0 &&
    fehlendInStartstufe.length === 0 &&
    fehlendInTokenLimits.length === 0 &&
    stufenAbweichungen.length === 0 &&
    lokaleWegeAusgeschlossen;

  return tief({
    ok,
    anzahlGesamt,
    anzahlFunktionen,
    doppelteCodes,
    fehlendImKatalog,
    fehlendInStartstufe,
    fehlendInTokenLimits,
    stufenAbweichungen,
    lokaleWegeAusgeschlossen,
  });
}

/**
 * Prüft die Wirtschaftlichkeit sämtlicher BE-02-§-2-Tarife (inkl. Zusatzpaket).
 * @param {{ euResidenz?: boolean, euroJeUsd?: number, profil?: string, katalog?: Record<string, any> }} [opt]
 */
export function geminiWirtschaftlichkeitsBericht(opt = {}) {
  const euResidenz = opt && opt.euResidenz === false ? false : true;
  const profil = opt && typeof opt.profil === "string" ? opt.profil : "standard";
  const katalog = opt && opt.katalog ? opt.katalog : geminiKatalogFuerProfil(profil);
  const euroJeUsd = opt && typeof opt.euroJeUsd === "number" && Number.isFinite(opt.euroJeUsd) && opt.euroJeUsd > 0
    ? opt.euroJeUsd
    : 1.0;
  /** @type {Record<string, any>} */
  const tarife = {};
  let ok = true;
  let alleTarifeDeckenCredits = true;
  for (const tarifId of TARIFE_BE02) {
    const erg = pruefeCreditWirtschaftlichkeit(tarifId, { euResidenz, euroJeUsd, katalog });
    const grenze = tarifId === "zusatzpaket" ? null : mandantenBudgetGrenzen({ tarifId, zusatzpakete: 0 });
    tarife[tarifId] = {
      ...erg,
      restErloesEuro: grenze ? grenze.restErloesEuro : erg.restEuroVorSonstigen ?? null,
    };
    if (!erg.ok) ok = false;
    if (!erg.ok || !erg.alleStufenDeckenVolleCredits) alleTarifeDeckenCredits = false;
  }
  return tief({
    ok,
    euResidenz,
    profil,
    euroJeUsd,
    alleTarifeDeckenCredits,
    tarife,
  });
}

/**
 * Rein lesende, netzfreie Betreiber-Vorprüfung gemäß BE-02 § 14.
 * Gibt niemals API-Schlüssel, Zugangsdaten oder GCP-Projektkennungen aus.
 * @param {Record<string, string | undefined>} [env]
 */
export function geminiAktivierungsVorpruefung(env = {}) {
  const status = geminiLaufzeitStatus(env);
  const paritaet = geminiKatalogParitaetPruefen();
  const wirtschaftlichkeit = geminiWirtschaftlichkeitsBericht({
    euResidenz: status.euDatenresidenz,
    euroJeUsd: status.wechselkursEuroJeUsd,
    profil: status.profil,
  });
  const hinweise = [];
  if (!status.bereit) {
    hinweise.push(`Aktivierung noch gesperrt: ${status.fehlend.join(", ")}.`);
  }
  if (status.schluesselStatus === "vorgesehen") {
    hinweise.push("API-Schlüssel ist nur vorgesehen (noch nicht gültig hinterlegt; keine Authentifizierung erfolgt).");
  } else if (!status.authentifiziert) {
    hinweise.push("API-Schlüssel ist formal hinterlegt, aber offline nicht authentifiziert (kein bezahlter Aufruf erfolgt).");
  }
  if (status.globalFreigabe) {
    hinweise.push("gemini_generate läuft im Modus global_klarnamen_ohne_gesundheit (Klarnamen-ID-Pfad np-kn-1 ohne Pseudonymisierung; Gesundheitsdaten gesperrt; Interactions-API-Speicherung aus; 55 Tage Missbrauchsüberwachung; API-Call-Logging in Google AI Studio deaktivieren).");
  } else if (!status.euDatenresidenz) {
    hinweise.push("Kein EU-regionaler Vertex-AI-Endpunkt konfiguriert (europe-west3 mit CDPA/AVV empfohlen).");
  }
  if (!paritaet.ok) {
    hinweise.push("Paritätsabweichung zwischen 19-Funktions-Katalog und Router-STARTSTUFE.");
  }
  if (!wirtschaftlichkeit.ok || !wirtschaftlichkeit.alleTarifeDeckenCredits) {
    hinweise.push("Mindestens ein §-2-Tarif deckt im Referenzprofil nicht alle zugesagten Credits.");
  }
  return tief({
    schema: "centric-be02-vorpruefung/v1",
    bereit: status.bereit && paritaet.ok && wirtschaftlichkeit.ok,
    status,
    paritaet,
    wirtschaftlichkeit,
    hinweise,
  });
}

/**
 * Interne Dispatcher-Hülle über eine bereits geprüfte `erzeugeGeminiLaufzeit`-Instanz.
 * @param {any} laufzeit
 * @param {Record<string, string | undefined>} env
 */
function dispatcherAusLaufzeit(laufzeit, env, jetzt) {
  const paritaet = geminiKatalogParitaetPruefen();
  const gate = geminiGatePruefen(env, jetzt);
  const basisStatus = gate.status;
  const laufzeitAktiv = Boolean(laufzeit && laufzeit.gateOffen);

  function status() {
    return Object.freeze({
      bereit: Boolean(laufzeitAktiv && paritaet.ok),
      fehlend: gate.fehlend,
      schluesselStatus: basisStatus.schluesselStatus,
      authentifiziert: basisStatus.authentifiziert,
      authentifizierungStatus: basisStatus.authentifizierungStatus,
      anbieter: basisStatus.anbieter,
      protokoll: basisStatus.protokoll,
      region: basisStatus.region,
      euDatenresidenz: basisStatus.euDatenresidenz,
      namensModus: basisStatus.namensModus,
      klarnamenAktiv: basisStatus.klarnamenAktiv,
      paritaetOk: paritaet.ok,
    });
  }

  function hilfeGateway() {
    return laufzeitAktiv && paritaet.ok ? laufzeit.hilfeGateway() : null;
  }

  /**
   * @param {{ funktion?: string, sitzung?: any, anfrage?: any, deterministischerRueckfall?: () => any }} eingabe
   */
  async function ausfuehren(eingabe) {
    const funktion = eingabe && typeof eingabe.funktion === "string" ? eingabe.funktion.trim() : "";
    const rueckfall = eingabe && typeof eingabe.deterministischerRueckfall === "function"
      ? eingabe.deterministischerRueckfall
      : null;

    if (!funktion || !Object.hasOwn(STARTSTUFE, funktion)) {
      return Object.freeze({
        ok: false,
        modus: "abgelehnt",
        code: "FUNKTION_NICHT_IM_BE02_KATALOG",
        ergebnis: null,
      });
    }

    if (eingabe.anfrage !== undefined && (!eingabe.anfrage || typeof eingabe.anfrage !== "object" || Array.isArray(eingabe.anfrage))) {
      return Object.freeze({
        ok: false,
        modus: "abgelehnt",
        code: "ANFRAGE_UNGUELTIG",
        ergebnis: null,
      });
    }

    if (!laufzeitAktiv || !paritaet.ok) {
      const grund = !laufzeitAktiv ? "GATE_GESCHLOSSEN" : "KATALOG_PARITAET_FEHLER";
      if (rueckfall) {
        const ergebnis = await rueckfall();
        return Object.freeze({
          ok: true,
          modus: "deterministisch_rueckfall",
          grund,
          fehlend: gate.fehlend,
          ergebnis,
        });
      }
      return Object.freeze({
        ok: false,
        modus: "gesperrt",
        grund,
        fehlend: gate.fehlend,
        ergebnis: null,
      });
    }

    try {
      const anfrage = eingabe.anfrage ? eingabe.anfrage : {};
      const ziel = funktion === "F9" ? laufzeit.hilfeGateway() : laufzeit.gateway;
      const ergebnis = await ziel.ausfuehren(eingabe.sitzung, { ...anfrage, funktion });
      return Object.freeze({
        ok: true,
        modus: "gemini_gateway",
        funktion,
        stufe: startstufe(funktion),
        ergebnis,
      });
    } catch (err) {
      const grund = err && typeof err === "object" && typeof err.code === "string" && err.code
        ? err.code
        : "GATEWAY_FEHLER";
      if (rueckfall) {
        const ergebnis = await rueckfall();
        return Object.freeze({
          ok: true,
          modus: "deterministisch_rueckfall",
          grund,
          ergebnis,
        });
      }
      return Object.freeze({
        ok: false,
        modus: "fehler",
        grund,
        ergebnis: null,
      });
    }
  }

  return Object.freeze({ status, ausfuehren, hilfeGateway });
}

/**
 * Fail-closed Funktions-Dispatcher für alle 18 LLM-Funktionscodes im BE-02-Katalog.
 * Ohne offenes Gate (inkl. EU-Datenresidenz) oder bei Gateway-Fehler wird ausschließlich
 * der deterministische Rückfall genutzt — niemals ein unautorisierter Netzaufruf.
 * Optionale `pilotBudgetSteuerung` wird unverändert an `geminiLaufzeitFuerServer` durchgereicht.
 * @param {any} [deps]
 */
export function erzeugeGeminiFunktionsDispatcher(deps = null) {
  const env = deps && deps.env && typeof deps.env === "object" ? deps.env : {};
  // BUG-6: Standardmäßig BE-24-Pilotbudget-Steuerung anhängen, sofern nicht explizit übergeben.
  const mitPilot = deps && typeof deps === "object"
    ? {
      ...deps,
      pilotBudgetSteuerung: deps.pilotBudgetSteuerung !== undefined
        ? deps.pilotBudgetSteuerung
        : erzeugeStandardPilotBudgetSteuerung({
          storeHolen: deps.pilotBudgetStore ? () => deps.pilotBudgetStore : undefined,
          warnungHaken: typeof deps.pilotWarnungHaken === "function" ? deps.pilotWarnungHaken : undefined,
        }),
    }
    : deps;
  const laufzeit = geminiLaufzeitFuerServer(mitPilot);
  return dispatcherAusLaufzeit(laufzeit, env, deps && deps.jetzt);
}

/**
 * Produktiver Dispatcher über `erzeugeProduktivesGeminiGateway` (W14).
 * Gibt strikt `null` zurück, solange BE-02-Gate (inkl. EU-Residenz),
 * Schlüsselbund oder Pflichtabhängigkeiten fehlen.
 * Optionale `pilotBudgetSteuerung` / `pilotBudgetStore` / `pilotWarnungHaken` werden
 * an `erzeugeProduktivesGeminiGateway` durchgereicht (Standard: Hauptstore `centric`).
 * @param {any} [optionen]
 */
export function erzeugeProduktivenGeminiDispatcher(optionen = {}) {
  if (!optionen || typeof optionen !== "object" || Array.isArray(optionen)) return null;
  const env = optionen.env && typeof optionen.env === "object" ? optionen.env : process.env;
  const produkt = erzeugeProduktivesGeminiGateway({ ...optionen, env });
  if (!produkt) return null;
  return dispatcherAusLaufzeit(produkt.laufzeit, env, optionen.jetzt);
}
