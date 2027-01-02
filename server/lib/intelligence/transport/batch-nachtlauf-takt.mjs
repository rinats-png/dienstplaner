/* ==========================================================================
   INTELLIGENCE — SERVER-TAKT FÜR DEN NÄCHTLICHEN BATCH-LAUF F4/F11/F12

   Optionales, idempotentes, überlappungsgesperrtes Bindeglied um
   `./funktionen/batch-nachtlauf.mjs`. Im Standard vollständig INAKTIV:
     - Nur `CENTRIC_KI_NACHTLAUF_AN === "1"` schaltet den Takt frei
       ("true", "ja", "an", " 1", "1 ", leer und alles andere bleiben AUS).
     - Zusätzlich gelten `gatewayAn(schalter)` (Vorgabe: `CENTRIC_KI_MODUS === "an"`)
       und `geminiGatePruefen(env).offen === true` (BE-02-Live-Gate inkl. EU-Residenz).
     - Inaktiv oder Gate geschlossen → kein Timer, kein Lesen der Betriebsliste,
       kein Instanziieren des Batches, null externe/LLM-Aufrufe.
     - Überlappungssperre (`laeuft`): parallele Ticks starten keinen zweiten Lauf;
       bei `maxLaufzeitMs` gibt `einmal()` sofort kontrolliert zurück, die Sperre
       bleibt aber bis zum tatsächlichen Ende der laufenden Promise gehalten.
     - Tages-Idempotenz (optional `nurEinmalJeTag`, Vorgabe `true`): nach einem
       fehlerfreien Tagesabschluss (`abbruch === null && offen === 0`) überspringen
       weitere Ticks am selben Betriebstag; bei offenen Einheiten oder Abbruch
       greift das dauerhafte Hauptbuch von `batch-nachtlauf.mjs` für die Wiederaufnahme.
     - Keine PII, keine Schlüssel, keine Projekt-IDs und keine Ausnahmetexte in
       Rückgaben oder Protokollen.
   ========================================================================== */

import { getStore } from "../../ablage.mjs";
import { bestandLesen } from "../../bestand.mjs";
import { betriebstag } from "../../betriebszeit.mjs";
import { bestandFuerRolle } from "../../rechte.mjs";
import { kiNotschalterGreift } from "../../schalter.mjs";
import { vertragLaufendFuerHintergrund } from "../../vertragsstatus-ablage.mjs";
import { gatewayAn, modusAusUmgebung } from "../gateway/schalter.mjs";
import { sperrlisteBilden } from "../leckpruefung.mjs";
import { ladeNachtlaufBatchBasis, laufenderKiDispatcher } from "../hilfe/gateway.mjs";
import { geminiGatePruefen } from "./gemini-server.mjs";
import {
  erzeugeBatchNachtlauf,
  nachtlaufBetriebKey,
  EINHEIT_MUSTER,
  NACHTLAUF_FUNKTIONEN,
  NACHTLAUF_GRENZEN,
  NACHTLAUF_KENNUNG,
} from "../funktionen/batch-nachtlauf.mjs";

const NOTSCHALTER_ENV_NAME = "CENTRIC" + "_KI_NOTSCHALTER";

export const KI_NACHTLAUF_SCHALTER_NAME = "CENTRIC_KI_NACHTLAUF_AN";
export const KI_NACHTLAUF_FUNKTIONEN = NACHTLAUF_FUNKTIONEN;
export const KI_NACHTLAUF_START_MS = 5 * 60_000;
export const KI_NACHTLAUF_TAKT_MS = 60 * 60_000;
export const KI_NACHTLAUF_MAX_LAUFZEIT_MS = 10 * 60_000;
export const KI_NACHTLAUF_MAX_LAUFZEIT_MIN_MS = 50;
export const KI_NACHTLAUF_MAX_LAUFZEIT_GRENZE_MS = 60 * 60_000;

/** Nur der exakte String "1" aktiviert den Nachtlauf-Takt (fail-closed). */
export function kiNachtlaufSchalterAn(env = process.env) {
  return !!env && typeof env === "object" && Object.hasOwn(env, KI_NACHTLAUF_SCHALTER_NAME)
    && env[KI_NACHTLAUF_SCHALTER_NAME] === "1";
}

/** Fail-closed Gesamtgate für den Server-Start: Schalter==="1" && Modus==="an" && BE-02-Live-Gate offen. */
export function kiNachtlaufGateOffen(env = process.env) {
  try {
    return kiNachtlaufSchalterAn(env)
      && modusAusUmgebung(env) === "an"
      && geminiGatePruefen(env).offen === true;
  } catch {
    return false;
  }
}

function globalNotschalterGesperrt(env) {
  const roh = String(
    (env && typeof env === "object" && Object.hasOwn(env, NOTSCHALTER_ENV_NAME) ? env[NOTSCHALTER_ENV_NAME] : undefined) ?? "",
  ).trim();
  if (roh === "" || roh === "false") return false;
  const liste = roh.split(/[\s,]+/).filter(Boolean);
  return !liste.length || !liste.every((e) => /^[^/=]+\/[^/=]+$/.test(e));
}

function mandantGesperrt(mandant) {
  return !mandant || typeof mandant !== "object"
    || typeof mandant.id !== "string" || !mandant.id
    || mandant.demo === true
    || mandant.nurSicherung === true
    || mandant.intelligence === true
    || mandant.platzhalter === true;
}

function leererBericht(abbruch) {
  return Object.freeze({
    eingeplant: 0,
    uebersprungen: 0,
    fertig: 0,
    offen: 0,
    aufgegeben: 0,
    entfallen: 0,
    abbruch,
  });
}

/**
 * Erzeugt die produktiven, fail-closed Server-Verdrahtungsoptionen für den
 * nächtlichen Batch-Lauf (F4/F11/F12) ohne Seiteneffekte bei Konstruktion.
 *
 * @param {Record<string, string | undefined>} [env]
 */
export function erzeugeServerNachtlaufOptionen(env = process.env) {
  const basisEnv = env && typeof env === "object" && !Array.isArray(env) ? env : process.env;
  /** @type {Map<string, { raum: string, betrieb: number, mandantId: string }>} */
  const betriebRefs = new Map();

  async function betriebe(aktEnv = basisEnv) {
    betriebRefs.clear();
    if (!kiNachtlaufSchalterAn(aktEnv) || modusAusUmgebung(aktEnv) !== "an"
      || globalNotschalterGesperrt(aktEnv) || globalNotschalterGesperrt(process.env)) {
      return [];
    }
    const hauptStore = getStore({ name: "centric", consistency: "strong" });
    let liste;
    try {
      liste = await hauptStore.list({ prefix: "kern:" });
    } catch {
      return [];
    }
    const blobs = liste && Array.isArray(liste.blobs) ? liste.blobs : [];
    const raeume = [...new Set(blobs.map((b) => String(b && b.key ? b.key : "").slice("kern:".length)).filter(Boolean))];
    const heuteTag = betriebstag(new Date());
    const aus = [];
    for (const raum of raeume) {
      if (aus.length >= NACHTLAUF_GRENZEN.betriebeMax) break;
      let gelesen;
      try {
        gelesen = await bestandLesen(hauptStore, raum);
      } catch {
        continue;
      }
      const bestand = gelesen && gelesen.bestand;
      if (!bestand || !Array.isArray(bestand.mandanten)) continue;
      for (let idx = 0; idx < bestand.mandanten.length; idx += 1) {
        if (aus.length >= NACHTLAUF_GRENZEN.betriebeMax) break;
        const mandant = bestand.mandanten[idx];
        if (mandantGesperrt(mandant)) continue;
        if (kiNotschalterGreift(raum, mandant.id)) continue;
        if (!(await vertragLaufendFuerHintergrund(hauptStore, raum, mandant.id, heuteTag))) continue;
        const sitzung = Object.freeze({
          rolle: "leitung",
          person: NACHTLAUF_KENNUNG,
          bestand: raum,
          betrieb: idx,
        });
        const sichtBestand = bestandFuerRolle(bestand, sitzung);
        const sicht = sichtBestand && Array.isArray(sichtBestand.mandanten) ? sichtBestand.mandanten[0] : null;
        if (!sicht || typeof sicht !== "object") continue;
        betriebRefs.set(nachtlaufBetriebKey(raum, idx), { raum, betrieb: idx, mandantId: mandant.id });
        aus.push({ bestand: raum, betrieb: idx, mandant, sicht });
      }
    }
    return aus;
  }

  async function sperrlisteFuer(einheit) {
    const m = typeof einheit === "string" ? EINHEIT_MUSTER.exec(einheit) : null;
    if (!m) return null;
    const ref = betriebRefs.get(m[3]);
    if (!ref) return null;
    if (kiNotschalterGreift(ref.raum, ref.mandantId)) return null;
    try {
      const hauptStore = getStore({ name: "centric", consistency: "strong" });
      if (!(await vertragLaufendFuerHintergrund(hauptStore, ref.raum, ref.mandantId, betriebstag(new Date())))) return null;
      const gelesen = await bestandLesen(hauptStore, ref.raum);
      const mandant = gelesen && gelesen.bestand && Array.isArray(gelesen.bestand.mandanten)
        ? gelesen.bestand.mandanten[ref.betrieb]
        : null;
      if (mandantGesperrt(mandant) || mandant.id !== ref.mandantId) return null;
      return sperrlisteBilden(mandant, { raum: ref.raum });
    } catch {
      return null;
    }
  }

  async function neuLesen(b) {
    if (!b || typeof b.bestand !== "string" || !Number.isInteger(b.betrieb) || b.betrieb < 0) return null;
    const ref = betriebRefs.get(nachtlaufBetriebKey(b.bestand, b.betrieb));
    if (!ref || ref.raum !== b.bestand || ref.betrieb !== b.betrieb) return null;
    if (kiNotschalterGreift(ref.raum, ref.mandantId)) return null;
    try {
      const hauptStore = getStore({ name: "centric", consistency: "strong" });
      if (!(await vertragLaufendFuerHintergrund(hauptStore, ref.raum, ref.mandantId, betriebstag(new Date())))) return null;
      const gelesen = await bestandLesen(hauptStore, ref.raum);
      const mandant = gelesen && gelesen.bestand && Array.isArray(gelesen.bestand.mandanten)
        ? gelesen.bestand.mandanten[ref.betrieb]
        : null;
      if (mandantGesperrt(mandant) || mandant.id !== ref.mandantId) return null;
      return mandant;
    } catch {
      return null;
    }
  }

  return Object.freeze({
    env: basisEnv,
    betriebe: () => betriebe(basisEnv),
    sperrlisteFuer,
    erzeugeNachtlaufFn: ({ env: laufEnv, schalter, prozessSchalter }) => ({
      async laufen({ heute, betriebe: betriebeFn }) {
        const aktEnv = laufEnv && typeof laufEnv === "object" && !Array.isArray(laufEnv) ? laufEnv : basisEnv;
        if (!kiNachtlaufSchalterAn(aktEnv) || !gatewayAn(schalter)
          || globalNotschalterGesperrt(aktEnv) || globalNotschalterGesperrt(process.env)) {
          return leererBericht("KI_AUS");
        }
        let gateOffen = false;
        try {
          gateOffen = geminiGatePruefen(aktEnv).offen === true;
        } catch {
          gateOffen = false;
        }
        if (!gateOffen) return leererBericht("KI_AUS");
        const basis = await ladeNachtlaufBatchBasis(aktEnv);
        const dispatcher = laufenderKiDispatcher(aktEnv);
        if (!basis || !dispatcher) return leererBericht("KI_AUS");
        const laufStore = getStore({ name: "centric-ki-lauf", consistency: "strong" });
        const nachtlauf = erzeugeBatchNachtlauf({
          dispatcher,
          limits: basis.limits,
          kostenMaxJeStufe: basis.kostenMaxJeStufe,
          funktionenFreigegeben: basis.funktionenFreigegeben,
          store: laufStore,
          sperrlisteFuer,
          schalter,
          prozessSchalter,
          neuLesen,
          ...(typeof basis.mitTarifKontext === "function" ? { mitEinheitKontext: basis.mitTarifKontext } : {}),
        });
        return nachtlauf.laufen({ heute, betriebe: betriebeFn });
      },
    }),
  });
}

function uebersprungen(grund, ok = true) {
  return Object.freeze({
    ok,
    ausgefuehrt: false,
    uebersprungen: true,
    grund,
    zeitUeberschritten: false,
    bericht: null,
  });
}

function berichtSicher(roh) {
  if (!roh || typeof roh !== "object") return null;
  const zahl = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
  const abbruch = typeof roh.abbruch === "string" && /^[A-Z0-9_]{2,32}$/.test(roh.abbruch) ? roh.abbruch : null;
  return Object.freeze({
    eingeplant: zahl(roh.eingeplant),
    uebersprungen: zahl(roh.uebersprungen),
    fertig: zahl(roh.fertig),
    offen: zahl(roh.offen),
    aufgegeben: zahl(roh.aufgegeben),
    entfallen: zahl(roh.entfallen),
    abbruch,
  });
}

/**
 * Erzeugt eine isolierte, stoppbare Takt-Instanz für den nächtlichen Batch-Lauf (F4/F11/F12).
 *
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   envFn?: () => Record<string, string | undefined>,
 *   nachtlauf?: { laufen: (a: { heute: string, betriebe: Function }) => Promise<any> },
 *   erzeugeNachtlaufFn?: (ctx: { env: Record<string, string | undefined>, schalter: { prozess: () => unknown, laufzeit: () => unknown }, prozessSchalter: unknown, heute: string }) => any,
 *   nachtlaufOptionen?: any,
 *   betriebe?: () => Iterable<any> | Promise<Iterable<any>>,
 *   schalter?: { prozess: () => unknown, laufzeit: () => unknown },
 *   prozessSchalter?: unknown,
 *   gatePruefenFn?: (env: Record<string, string | undefined>) => { offen?: boolean },
 *   jetztFn?: () => Date,
 *   startMs?: number,
 *   taktMs?: number,
 *   maxLaufzeitMs?: number,
 *   nurEinmalJeTag?: boolean,
 *   logger?: { log?: Function, error?: Function },
 * }} [optionen]
 */
export function erzeugeBatchNachtlaufTakt(optionen = {}) {
  const logger = optionen.logger || console;
  const envLesen = () => {
    if (typeof optionen.envFn === "function") return optionen.envFn() || {};
    if (optionen.env && typeof optionen.env === "object") return optionen.env;
    return process.env;
  };
  const gatePruefenFn = typeof optionen.gatePruefenFn === "function" ? optionen.gatePruefenFn : geminiGatePruefen;
  const jetztFn = typeof optionen.jetztFn === "function" ? optionen.jetztFn : () => new Date();
  const startMs = Number.isInteger(optionen.startMs) && optionen.startMs >= 0
    ? optionen.startMs
    : KI_NACHTLAUF_START_MS;
  const taktMs = Number.isInteger(optionen.taktMs) && optionen.taktMs >= 50
    ? optionen.taktMs
    : KI_NACHTLAUF_TAKT_MS;
  const maxLaufzeitMs = Number.isInteger(optionen.maxLaufzeitMs)
    && optionen.maxLaufzeitMs >= KI_NACHTLAUF_MAX_LAUFZEIT_MIN_MS
    && optionen.maxLaufzeitMs <= KI_NACHTLAUF_MAX_LAUFZEIT_GRENZE_MS
    ? optionen.maxLaufzeitMs
    : KI_NACHTLAUF_MAX_LAUFZEIT_MS;
  const nurEinmalJeTag = optionen.nurEinmalJeTag !== false;

  /** @type {ReturnType<typeof setTimeout> | null} */
  let startTimer = null;
  /** @type {ReturnType<typeof setInterval> | null} */
  let intervallTimer = null;
  let gestoppt = false;
  let laeuft = false;
  /** @type {Promise<void> | null} */
  let aktiverLauf = null;
  /** @type {string | null} */
  let letzterErfolgstag = null;

  function schalterFuer(env) {
    if (optionen.schalter && typeof optionen.schalter === "object") return optionen.schalter;
    return {
      prozess: () => modusAusUmgebung(env),
      laufzeit: () => (kiNachtlaufSchalterAn(env) ? "an" : "aus"),
    };
  }

  function nachtlaufAufloesen(env, schalter, prozessSchalter, heute) {
    if (optionen.nachtlauf && typeof optionen.nachtlauf.laufen === "function") return optionen.nachtlauf;
    if (typeof optionen.erzeugeNachtlaufFn === "function") {
      const nl = optionen.erzeugeNachtlaufFn({ env, schalter, prozessSchalter, heute });
      return nl && typeof nl.laufen === "function" ? nl : null;
    }
    if (optionen.nachtlaufOptionen && typeof optionen.nachtlaufOptionen === "object" && !Array.isArray(optionen.nachtlaufOptionen)) {
      return erzeugeBatchNachtlauf({ ...optionen.nachtlaufOptionen, schalter, prozessSchalter });
    }
    return null;
  }

  /** Führt höchstens einen geschützten Nachtlauf-Tick aus. Wirft niemals. */
  async function einmal() {
    if (gestoppt) return uebersprungen("gestoppt");
    if (laeuft) return uebersprungen("laeuft_bereits");

    const env = envLesen();
    if (!kiNachtlaufSchalterAn(env)) return uebersprungen("schalter_aus");

    const schalter = schalterFuer(env);
    if (!gatewayAn(schalter)) return uebersprungen("gateway_aus");

    let gateOffen = false;
    try {
      const gate = gatePruefenFn(env);
      gateOffen = !!gate && gate.offen === true;
    } catch {
      gateOffen = false;
    }
    if (!gateOffen) return uebersprungen("live_gate_geschlossen");

    const jetzt = jetztFn();
    if (!(jetzt instanceof Date) || !Number.isFinite(jetzt.getTime())) return uebersprungen("zeit_ungueltig", false);
    const heute = betriebstag(jetzt);
    if (nurEinmalJeTag && letzterErfolgstag === heute) return uebersprungen("bereits_gelaufen");

    if (typeof optionen.betriebe !== "function") return uebersprungen("nicht_konfiguriert");
    const prozessSchalter = optionen.prozessSchalter !== undefined ? optionen.prozessSchalter : modusAusUmgebung(env);

    /** @type {{ laufen: (a: { heute: string, betriebe: Function }) => Promise<any> } | null} */
    let nl = null;
    try {
      nl = nachtlaufAufloesen(env, schalter, prozessSchalter, heute);
    } catch {
      nl = null;
    }
    if (!nl) return uebersprungen("nicht_konfiguriert");

    laeuft = true;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let fristTimer = null;
    let abgelaufen = false;
    /** @type {Promise<any>} */
    let laufPromise;
    try {
      laufPromise = Promise.resolve().then(() => nl.laufen({ heute, betriebe: optionen.betriebe }));
    } catch {
      laeuft = false;
      logger.error?.("KI-Nachtlauf fehlgeschlagen (fehler).");
      return Object.freeze({ ok: false, ausgefuehrt: true, uebersprungen: false, grund: "fehler", zeitUeberschritten: false, bericht: null });
    }

    /* Sperre erst freigeben, wenn der eigentliche Lauf tatsächlich beendet ist (kein Überlappen nach Timeout). */
    const laufGesichert = laufPromise.finally(() => { laeuft = false; });
    /** @type {Promise<void>} */
    let laufAufraeumen;
    laufAufraeumen = laufGesichert.then(() => undefined, () => undefined).finally(() => {
      if (aktiverLauf === laufAufraeumen) aktiverLauf = null;
    });
    aktiverLauf = laufAufraeumen;

    const fristPromise = new Promise((_, reject) => {
      fristTimer = setTimeout(() => {
        abgelaufen = true;
        reject(new Error("NACHTLAUF_MAX_LAUFZEIT"));
      }, maxLaufzeitMs);
      if (typeof fristTimer.unref === "function") fristTimer.unref();
    });

    try {
      const bericht = berichtSicher(await Promise.race([laufGesichert, fristPromise]));
      if (!bericht) {
        return Object.freeze({ ok: false, ausgefuehrt: true, uebersprungen: false, grund: "bericht_ungueltig", zeitUeberschritten: false, bericht: null });
      }
      if (bericht.abbruch === "KI_AUS" || bericht.abbruch === "KI_LIMIT" || bericht.abbruch === "KI_PAUSIERT") {
        logger.log?.(`KI-Nachtlauf (${heute}): vorzeitig beendet (${bericht.abbruch}), fertig=${bericht.fertig}, offen=${bericht.offen}`);
        return Object.freeze({ ok: true, ausgefuehrt: true, uebersprungen: false, grund: bericht.abbruch, zeitUeberschritten: false, bericht });
      }
      if (bericht.abbruch !== null) {
        logger.error?.(`KI-Nachtlauf (${heute}): abgebrochen (${bericht.abbruch})`);
        return Object.freeze({ ok: false, ausgefuehrt: true, uebersprungen: false, grund: bericht.abbruch, zeitUeberschritten: false, bericht });
      }
      if (bericht.offen === 0) {
        letzterErfolgstag = heute;
        logger.log?.(`KI-Nachtlauf (${heute}): fertig=${bericht.fertig}, uebersprungen=${bericht.uebersprungen}, entfallen=${bericht.entfallen}, aufgegeben=${bericht.aufgegeben}`);
        return Object.freeze({ ok: true, ausgefuehrt: true, uebersprungen: false, grund: null, zeitUeberschritten: false, bericht });
      }
      logger.log?.(`KI-Nachtlauf (${heute}): teilweise offen=${bericht.offen}, fertig=${bericht.fertig}`);
      return Object.freeze({ ok: false, ausgefuehrt: true, uebersprungen: false, grund: "teilweise_offen", zeitUeberschritten: false, bericht });
    } catch {
      if (abgelaufen) {
        logger.error?.(`KI-Nachtlauf (${heute}): maximale Laufzeit überschritten (${maxLaufzeitMs} ms).`);
        return Object.freeze({ ok: false, ausgefuehrt: true, uebersprungen: false, grund: "max_laufzeit", zeitUeberschritten: true, bericht: null });
      }
      logger.error?.(`KI-Nachtlauf (${heute}): fehlgeschlagen (fehler).`);
      return Object.freeze({ ok: false, ausgefuehrt: true, uebersprungen: false, grund: "fehler", zeitUeberschritten: false, bericht: null });
    } finally {
      if (fristTimer) clearTimeout(fristTimer);
    }
  }

  /** Startet Start- und Intervall-Timer (beide `.unref()`) nur bei explizit gesetztem Schalter === "1". */
  function starten() {
    if (startTimer || intervallTimer) return false;
    if (!kiNachtlaufSchalterAn(envLesen())) return false;
    gestoppt = false;
    const tick = () => { void einmal(); };
    startTimer = setTimeout(() => {
      startTimer = null;
      tick();
    }, startMs);
    if (typeof startTimer.unref === "function") startTimer.unref();
    intervallTimer = setInterval(tick, taktMs);
    if (typeof intervallTimer.unref === "function") intervallTimer.unref();
    return true;
  }

  /** Wartet auf einen ggf. noch laufenden Nachtlauf-Durchgang (wirft niemals). */
  function drain() {
    return aktiverLauf ?? Promise.resolve();
  }

  /** Stoppt alle Timer sofort (idempotent) und liefert ein Drain-Promise auf einen laufenden Durchgang. */
  function stoppen() {
    gestoppt = true;
    if (startTimer) { clearTimeout(startTimer); startTimer = null; }
    if (intervallTimer) { clearInterval(intervallTimer); intervallTimer = null; }
    return drain();
  }

  function istKonfiguriert() {
    if (typeof optionen.betriebe !== "function") return false;
    return Boolean(
      (optionen.nachtlauf && typeof optionen.nachtlauf.laufen === "function")
      || typeof optionen.erzeugeNachtlaufFn === "function"
      || (optionen.nachtlaufOptionen && typeof optionen.nachtlaufOptionen === "object" && !Array.isArray(optionen.nachtlaufOptionen)),
    );
  }

  /** Reiner, geheimnisfreier Status. */
  function status() {
    return Object.freeze({
      aktiv: kiNachtlaufSchalterAn(envLesen()),
      konfiguriert: istKonfiguriert(),
      gestartet: Boolean(startTimer || intervallTimer),
      gestoppt,
      laeuft,
      letzterErfolgstag,
      funktionen: KI_NACHTLAUF_FUNKTIONEN,
    });
  }

  return Object.freeze({ einmal, starten, stoppen, drain, status });
}

/** @type {ReturnType<typeof erzeugeBatchNachtlaufTakt> | null} */
let STANDARD_TAKT = null;
/** @type {Set<Promise<void>>} */
const LAUFENDE_INSTANZ_DRAINS = new Set();

/** Startet den globalen Nachtlauf-Takt nur bei `CENTRIC_KI_NACHTLAUF_AN === "1"` (idempotent). */
export function batchNachtlaufTaktStarten(optionen = {}) {
  if (STANDARD_TAKT) return STANDARD_TAKT.starten();
  const opt = optionen && typeof optionen === "object" && !Array.isArray(optionen) ? optionen : {};
  const env = typeof opt.envFn === "function"
    ? (opt.envFn() || {})
    : (opt.env && typeof opt.env === "object" ? opt.env : process.env);
  if (!kiNachtlaufSchalterAn(env)) return false;
  const hatVerdrahtung = opt.betriebe !== undefined
    || opt.nachtlauf !== undefined
    || opt.erzeugeNachtlaufFn !== undefined
    || opt.nachtlaufOptionen !== undefined;
  if (!hatVerdrahtung && (globalNotschalterGesperrt(env) || globalNotschalterGesperrt(process.env))) return false;
  const wirksam = hatVerdrahtung ? opt : { ...erzeugeServerNachtlaufOptionen(env), ...opt };
  const takt = erzeugeBatchNachtlaufTakt(wirksam);
  const gestartet = takt.starten();
  if (gestartet) STANDARD_TAKT = takt;
  return gestartet;
}

/** Wartet auf alle laufenden globalen Nachtlauf-Durchgänge (auch nach Stopp, wirft niemals). */
export function batchNachtlaufTaktDrain() {
  const liste = [...LAUFENDE_INSTANZ_DRAINS];
  if (STANDARD_TAKT) liste.push(STANDARD_TAKT.drain());
  return liste.length ? Promise.all(liste).then(() => undefined) : Promise.resolve();
}

/** Stoppt den globalen Nachtlauf-Takt sofort (idempotent) und liefert ein Drain-Promise auf laufende Durchgänge. */
export function batchNachtlaufTaktStoppen() {
  if (STANDARD_TAKT) {
    const takt = STANDARD_TAKT;
    STANDARD_TAKT = null;
    const d = takt.stoppen();
    LAUFENDE_INSTANZ_DRAINS.add(d);
    d.finally(() => { LAUFENDE_INSTANZ_DRAINS.delete(d); });
  }
  return batchNachtlaufTaktDrain();
}
