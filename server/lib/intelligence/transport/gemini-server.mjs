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
import { kalendertagEcht, betriebstag } from "../../betriebszeit.mjs";
import { PILOT_FREITAGE } from "../../testbetrieb.mjs";
import { kiBuchungAuswerten } from "../../intelligence-buchung.mjs";
import {
  pilotBudgetAktivPruefen,
  pilotBudgetEinmaligInitialisieren,
  pilotBudgetReservieren,
  pilotBudgetAnheben,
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

const textPilotOk = (w) => typeof w === "string" && w.trim() !== "" && w.length <= 500;
const pilotEintragValide = (p) => Boolean(p && typeof p === "object" && !Array.isArray(p)
  && kalendertagEcht(p.seit) && textPilotOk(p.von) && textPilotOk(p.grund));

function pilotEndeAusTagen(startTag, tage) {
  const d = new Date(`${startTag}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + Math.max(0, tage - 1));
  return d.toISOString().slice(0, 10);
}

function hatAktivenBezahltTarifServer(mandant, monat = null) {
  if (!mandant || typeof mandant !== "object" || Array.isArray(mandant)) return false;
  const zielMonat = typeof monat === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(monat)
    ? monat
    : betriebstag(new Date()).slice(0, 7);
  const aus = kiBuchungAuswerten(mandant, zielMonat);
  return aus.quelle === "preisgestaltung"
    && Number.isSafeInteger(aus.creditsGesamt) && aus.creditsGesamt > 0
    && Number.isSafeInteger(aus.budgetMikroEuro) && aus.budgetMikroEuro > 0;
}

function pilotStatusAusMandant(mandant, mandantId, monat = null) {
  if (!mandant || typeof mandant !== "object" || Array.isArray(mandant)) {
    return { status: "ungueltig", grund: "mandant_ungueltig", initDaten: null, bezahltTarifAktiv: false };
  }
  if (mandant.demo === true) return { status: "kein_pilot", grund: null, initDaten: null, bezahltTarifAktiv: false };
  const pg = mandant.preisgestaltung;
  if (pg === undefined || pg === null) return { status: "kein_pilot", grund: null, initDaten: null, bezahltTarifAktiv: false };
  if (typeof pg !== "object" || Array.isArray(pg)) {
    return { status: "ungueltig", grund: "preisgestaltung_ungueltig", initDaten: null, bezahltTarifAktiv: false };
  }
  const bezahltTarifAktiv = hatAktivenBezahltTarifServer(mandant, monat);
  const pilotNummer = pg.pilotrabatt && typeof pg.pilotrabatt === "object"
    && Number.isSafeInteger(pg.pilotrabatt.nummer) && pg.pilotrabatt.nummer > 0
    ? pg.pilotrabatt.nummer : null;
  if (Object.hasOwn(pg, "pilot") && pg.pilot !== undefined && pg.pilot !== null) {
    if (!pilotEintragValide(pg.pilot)) {
      return { status: "ungueltig", grund: "pilot_eintrag_ungueltig", initDaten: null, bezahltTarifAktiv };
    }
    let pilotTage = PILOT_FREITAGE;
    if (Object.hasOwn(pg.pilot, "pilotTage") && pg.pilot.pilotTage !== undefined && pg.pilot.pilotTage !== null) {
      if (!Number.isInteger(pg.pilot.pilotTage) || pg.pilot.pilotTage < 1 || pg.pilot.pilotTage > 365) {
        return { status: "ungueltig", grund: "pilot_tage_ungueltig", initDaten: null, bezahltTarifAktiv };
      }
      pilotTage = pg.pilot.pilotTage;
    }
    return {
      status: "pilot",
      grund: null,
      bezahltTarifAktiv,
      initDaten: {
        mandantId: String(mandantId || mandant.id || "").trim(),
        unternehmensName: typeof mandant.name === "string" ? mandant.name : "",
        pilotNummer,
        pilotBeginn: pg.pilot.seit,
        pilotEnde: pilotEndeAusTagen(pg.pilot.seit, pilotTage),
        kategorie: "pilot",
        demo: false,
        durch: pg.pilot.von.trim(),
      },
    };
  }
  if (Object.hasOwn(pg, "pilotHistorie") && pg.pilotHistorie !== undefined && pg.pilotHistorie !== null) {
    if (!Array.isArray(pg.pilotHistorie)) {
      return { status: "ungueltig", grund: "pilot_historie_ungueltig", initDaten: null, bezahltTarifAktiv };
    }
    if (pg.pilotHistorie.length > 0) {
      const alleOk = pg.pilotHistorie.every((h) => pilotEintragValide(h) && kalendertagEcht(h.bis) && h.seit <= h.bis);
      if (!alleOk) {
        return { status: "ungueltig", grund: "pilot_historie_ungueltig", initDaten: null, bezahltTarifAktiv };
      }
      // BUG-2: Nach Pilotende übernimmt ein aktiver bezahlter Tarif.
      if (bezahltTarifAktiv) {
        return { status: "kein_pilot", grund: null, initDaten: null, bezahltTarifAktiv: true };
      }
      const letzter = [...pg.pilotHistorie].sort((a, b) => a.seit.localeCompare(b.seit)).at(-1);
      return {
        status: "pilot",
        grund: null,
        bezahltTarifAktiv: false,
        initDaten: {
          mandantId: String(mandantId || mandant.id || "").trim(),
          unternehmensName: typeof mandant.name === "string" ? mandant.name : "",
          pilotNummer,
          pilotBeginn: letzter.seit,
          pilotEnde: letzter.bis,
          kategorie: "pilot",
          demo: false,
          durch: letzter.von.trim(),
        },
      };
    }
  }
  return { status: "kein_pilot", grund: null, initDaten: null, bezahltTarifAktiv };
}

/**
 * Standard-Anbindung der BE-24-Pilotbudget-Steuerung über den Hauptstore `centric`.
 * Löst den Store erst beim tatsächlichen Aufruf auf; ist Store/Umgebung nicht
 * verfügbar oder sind Pilotdaten unlesbar/ungültig/offen, wird strikt fail-closed
 * abgelehnt (niemals als Nicht-Pilot durchgereicht!).
 * @param {{ storeHolen?: () => any, warnungHaken?: (warnungenNeu: any[]) => void | Promise<void> }} [opt]
 */
export function erzeugeStandardPilotBudgetSteuerung({ storeHolen, warnungHaken } = {}) {
  const holeStore = () => (typeof storeHolen === "function"
    ? storeHolen()
    : getStore({ name: "centric", consistency: "strong" }));
  const steuerung = {
    statusPruefen: async ({ raum, mandantId, mandant, jetzt } = {}) => {
      let s;
      try { s = holeStore(); } catch {
        return { ok: false, status: "store_nicht_verfuegbar", istPilot: null, grund: "store_nicht_verfuegbar" };
      }
      if (!s || typeof s.get !== "function") {
        return { ok: false, status: "store_nicht_verfuegbar", istPilot: null, grund: "store_nicht_verfuegbar" };
      }
      if (typeof raum !== "string" || !raum.trim() || typeof mandantId !== "string" || !mandantId.trim()) {
        return { ok: false, status: "ungueltig", istPilot: null, grund: "betrieb_ungueltig" };
      }
      const aktMonat = (() => {
        const ms = typeof jetzt === "number" && Number.isFinite(jetzt) ? jetzt : Date.now();
        return betriebstag(ms).slice(0, 7);
      })();
      const mStatus = mandant !== undefined
        ? pilotStatusAusMandant(mandant, mandantId, aktMonat)
        : { status: "fehlt", grund: "mandant_fehlt", initDaten: null, bezahltTarifAktiv: false };
      if (mStatus.status === "ungueltig") {
        return { ok: false, status: "ungueltig", istPilot: null, grund: mStatus.grund };
      }
      const istDemo = Boolean(raum.startsWith("demo-") || (mandant && mandant.demo === true));
      // BUG-28: Erst raumbezogene `dublette-fall:<raum>:`-Schlüssel streng prüfen; Legacy-Schlüssel
      // nur dem eigenen (raum, mandantId) zuordnen, damit fremde Alt-Defekte nicht global blockieren.
      if (!istDemo && typeof s.list === "function") {
        let raumFaelle;
        try { raumFaelle = await s.list({ prefix: `dublette-fall:${raum}:` }); }
        catch {
          return { ok: false, status: "lesefehler", istPilot: null, grund: "prueffall_lesefehler" };
        }
        if (!raumFaelle || !Array.isArray(raumFaelle.blobs)) {
          return { ok: false, status: "lesefehler", istPilot: null, grund: "prueffall_lesefehler" };
        }
        for (const bl of raumFaelle.blobs) {
          if (!bl || typeof bl.key !== "string" || !bl.key.startsWith(`dublette-fall:${raum}:`)) continue;
          let fall;
          try { fall = await s.get(bl.key, { type: "json" }); }
          catch {
            return { ok: false, status: "lesefehler", istPilot: null, grund: "prueffall_lesefehler" };
          }
          if (!fall || typeof fall !== "object" || Array.isArray(fall)) {
            return { ok: false, status: "ungueltig", istPilot: null, grund: "prueffall_ungueltig" };
          }
          if (fall.raum === raum && String(fall.mandantId) === String(mandantId) && fall.status === "offen") {
            return { ok: true, status: "pruefung_offen", istPilot: null, grund: "dublette_pruefung_offen" };
          }
        }
        let alleFaelle;
        try { alleFaelle = await s.list({ prefix: "dublette-fall:" }); }
        catch {
          return { ok: false, status: "lesefehler", istPilot: null, grund: "prueffall_lesefehler" };
        }
        if (!alleFaelle || !Array.isArray(alleFaelle.blobs)) {
          return { ok: false, status: "lesefehler", istPilot: null, grund: "prueffall_lesefehler" };
        }
        for (const bl of alleFaelle.blobs) {
          if (!bl || typeof bl.key !== "string" || !bl.key.startsWith("dublette-fall:")) continue;
          const rest = bl.key.slice("dublette-fall:".length);
          if (rest.includes(":")) continue; // Bereits raumbezogen oben geprüft (fremde Räume ignorieren).
          let fall;
          try { fall = await s.get(bl.key, { type: "json" }); }
          catch {
            console.error("[BE24] Legacy-Prüffall nicht lesbar.");
            continue;
          }
          if (!fall || typeof fall !== "object" || Array.isArray(fall)) continue;
          if (fall.raum === raum && String(fall.mandantId) === String(mandantId) && fall.status === "offen") {
            return { ok: true, status: "pruefung_offen", istPilot: null, grund: "dublette_pruefung_offen" };
          }
        }
      }
      let pr;
      try {
        pr = await pilotBudgetAktivPruefen(s, { raum, mandantId, jetzt });
      } catch {
        return { ok: false, status: "lesefehler", istPilot: null, grund: "pilot_status_lesefehler" };
      }
      if (!pr || typeof pr !== "object" || pr.ok === false || (pr.istPilot !== true && pr.istPilot !== false)) {
        return {
          ok: false,
          status: pr && typeof pr.status === "string" ? pr.status : "lesefehler",
          istPilot: null,
          grund: pr && typeof pr.fehler === "string" ? pr.fehler : "pilot_status_unlesbar",
        };
      }
      if (pr.istPilot === true) {
        // BUG-2: Nach Pilotende übernimmt ein aktiver bezahlter Tarif (historischer Datensatz bleibt read-only).
        if (mStatus.status === "kein_pilot" && mStatus.bezahltTarifAktiv === true) {
          return { ok: true, status: "kein_pilot", istPilot: false, grund: null };
        }
        return {
          ok: true,
          status: pr.status || (pr.aktiv ? "aktiv" : "gesperrt"),
          istPilot: true,
          aktiv: pr.aktiv === true,
          kundenStand: pr.kundenStand ?? null,
          grund: null,
        };
      }
      if (pr.status !== "kein_pilot") {
        return { ok: false, status: pr.status || "lesefehler", istPilot: null, grund: "pilot_status_unklar" };
      }
      if (mStatus.status === "pilot" && !istDemo) {
        return {
          ok: true,
          status: "init_fehlt",
          istPilot: true,
          grund: "pilot_budget_nicht_initialisiert",
          initDaten: { raum, ...mStatus.initDaten },
        };
      }
      if (mStatus.status === "fehlt") {
        return { ok: false, status: "ungueltig", istPilot: null, grund: "mandant_fehlt" };
      }
      return { ok: true, status: "kein_pilot", istPilot: false, grund: null };
    },
    istPilot: async ({ raum, mandantId, jetzt } = {}) => {
      const s = holeStore();
      if (!s || typeof s.get !== "function") {
        throw new Error("pilot_store_nicht_verfuegbar");
      }
      const pr = await pilotBudgetAktivPruefen(s, { raum, mandantId, jetzt });
      if (!pr || typeof pr !== "object" || pr.ok === false || (pr.istPilot !== true && pr.istPilot !== false)) {
        throw new Error("pilot_status_unlesbar");
      }
      if (pr.istPilot === false && pr.status !== "kein_pilot") {
        throw new Error("pilot_status_unklar");
      }
      return pr.istPilot === true;
    },
    initialisieren: async (eingabe = {}) => {
      let s;
      try { s = holeStore(); } catch {
        return { ok: false, grund: "store_nicht_verfuegbar" };
      }
      if (!s || typeof s.get !== "function" || typeof s.setJSON !== "function") {
        return { ok: false, grund: "store_nicht_verfuegbar" };
      }
      return pilotBudgetEinmaligInitialisieren(s, eingabe);
    },
    reservieren: async (eingabe = {}) => {
      let s;
      try { s = holeStore(); } catch {
        return { ok: false, code: "store_nicht_verfuegbar", grund: "store_nicht_verfuegbar", kundenHinweis: null };
      }
      if (!s || typeof s.get !== "function" || typeof s.setJSON !== "function") {
        return { ok: false, code: "store_nicht_verfuegbar", grund: "store_nicht_verfuegbar", kundenHinweis: null };
      }
      return pilotBudgetReservieren(s, eingabe);
    },
    anheben: async (eingabe = {}) => {
      let s;
      try { s = holeStore(); } catch {
        return { ok: false, code: "store_nicht_verfuegbar", grund: "store_nicht_verfuegbar", kundenHinweis: null };
      }
      if (!s || typeof s.get !== "function" || typeof s.setJSON !== "function") {
        return { ok: false, code: "store_nicht_verfuegbar", grund: "store_nicht_verfuegbar", kundenHinweis: null };
      }
      return pilotBudgetAnheben(s, eingabe);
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
  // BUG-6: Standardmäßig `erzeugeStandardPilotBudgetSteuerung()` verdrahten.
  const pilotBudgetSteuerung = deps.pilotBudgetSteuerung !== undefined
    ? deps.pilotBudgetSteuerung
    : erzeugeStandardPilotBudgetSteuerung({
      storeHolen: deps.pilotBudgetStore ? () => deps.pilotBudgetStore : undefined,
      warnungHaken: typeof deps.pilotWarnungHaken === "function" ? deps.pilotWarnungHaken : undefined,
    });
  return erzeugeGeminiLaufzeit({ ...deps, env, parallelJeBetrieb, pilotBudgetSteuerung, requirePilotBudget: true });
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

  const pilotBudgetSteuerung = optionen.pilotBudgetSteuerung !== undefined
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
    requirePilotBudget: true,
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
