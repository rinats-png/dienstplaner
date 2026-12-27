/* ==========================================================================
   TARIF- & RABATT-TAKT (FB2-15)

   Idempotenter, stoppbarer Server-Takt für:
     1. Rabatte-Ablaufprüfung (`ablaufBenachrichtigungenPruefen`, nur interne
        Benachrichtigungen in der App, kein E-Mail-Versand)
     2. Tarifwechsel-Stichtagsprüfung (`tarifwechselStichtagPruefen`),
        AUSSCHLIESSLICH solange `CENTRIC_TARIFWECHSEL_ZUSTIMMUNG` aus ist
        (`tarifwechselAn() === false`). Bei aktivem Zustimmungsschalter
        überspringt der Takt den Tarifwechsel vollständig (fail-closed).

   Schutzmaßnahmen:
     - Beide Timer (`setTimeout` + `setInterval`) sind `.unref()`'d und über
       `tarifRabattTaktStoppen()` beim Herunterfahren sofort stoppbar.
     - Keine doppelte/überlappende Ausführung (`TAKT_LAEUFT`-Merker + die
       Modul-Mutexe in `rabatte.mjs` und `tarifwechsel.mjs`).
     - Fehler eines Schritts lassen den Server weiterlaufen und werden
       fail-closed protokolliert (keine Teil-/Blindänderung).
     - Gekoppelt an `CENTRIC_AUFRAEUMEN` (Vorgabe `an`, `aus` schaltet ab),
       damit bestehende Prüfserver mit `CENTRIC_AUFRAEUMEN=aus` ruhig bleiben.
   ========================================================================== */

import { betriebstag } from "./betriebszeit.mjs";
import { tarifwechselAn } from "./schalter.mjs";

export const TARIF_RABATT_START_MS = 60_000;
export const TARIF_RABATT_TAKT_MS = 60 * 60 * 1000;

let TAKT_START_TIMER = null;
let TAKT_INTERVALL_TIMER = null;
let TAKT_LAEUFT = false;
let TAKT_GESTOPPT = false;
/** @type {Promise<void> | null} */
let TAKT_AKTIVER_LAUF = null;

/**
 * Führt genau einen idempotenten Durchgang für Rabatte-Ablaufprüfung und
 * (nur bei ausgeschaltetem `CENTRIC_TARIFWECHSEL_ZUSTIMMUNG`) Tarifwechsel-
 * Stichtagsprüfung aus. Wirft niemals; Fehler stehen getrennt im Ergebnis.
 *
 * @param {any} store
 * @param {{
 *   jetzt?: Date,
 *   jetztIso?: string,
 *   stichtag?: string,
 *   abbruch?: () => boolean,
 *   tarifwechselAnFn?: () => boolean,
 *   ablaufPruefenFn?: Function,
 *   stichtagPruefenFn?: Function,
 *   auditFn?: Function,
 *   bestandLesenFn?: Function,
 *   bestandSchreibenFn?: Function,
 *   logger?: { log?: Function, error?: Function },
 * }} [optionen]
 */
export async function tarifRabattLauf(store, optionen = {}) {
  const logger = optionen.logger || console;
  const abbruch = typeof optionen.abbruch === "function" ? optionen.abbruch : () => false;
  const jetzt = optionen.jetzt instanceof Date ? optionen.jetzt : new Date();
  const jetztIso = typeof optionen.jetztIso === "string" && optionen.jetztIso ? optionen.jetztIso : jetzt.toISOString();
  const stichtag = typeof optionen.stichtag === "string" && optionen.stichtag ? optionen.stichtag : betriebstag(jetzt);
  const twAktivFn = typeof optionen.tarifwechselAnFn === "function" ? optionen.tarifwechselAnFn : tarifwechselAn;

  /** @type {{ ok: boolean, abgebrochen: boolean, rabatte: any, tarifwechsel: any, rabatteFehler: string|null, tarifwechselFehler: string|null }} */
  const ergebnis = {
    ok: true,
    abgebrochen: false,
    rabatte: null,
    tarifwechsel: null,
    rabatteFehler: null,
    tarifwechselFehler: null,
  };

  if (abbruch()) {
    ergebnis.abgebrochen = true;
    return ergebnis;
  }

  /* 1. Rabatte-Ablaufprüfung (nur interne App-Benachrichtigungen, idempotent via dedupKey). */
  try {
    const ablaufFn = typeof optionen.ablaufPruefenFn === "function"
      ? optionen.ablaufPruefenFn
      : (await import("../funktionen/rabatte.mjs")).ablaufBenachrichtigungenPruefen;
    const r = await ablaufFn(jetztIso, { store, urheber: "system-takt" });
    ergebnis.rabatte = r;
    if (r && r.neuErzeugt > 0) {
      logger.log?.(`Rabatte-Ablaufprüfung: ${r.neuErzeugt} neue Hinweise (${r.gesamt} gesamt)`);
    }
  } catch (e) {
    ergebnis.ok = false;
    ergebnis.rabatteFehler = e && e.message ? e.message : String(e);
    logger.error?.(`Rabatte-Ablaufprüfung fehlgeschlagen: ${ergebnis.rabatteFehler}`);
  }

  if (abbruch()) {
    ergebnis.abgebrochen = true;
    return ergebnis;
  }

  /* 2. Tarifwechsel-Stichtagsprüfung (respektiert CENTRIC_TARIFWECHSEL_ZUSTIMMUNG strikt). */
  if (twAktivFn()) {
    ergebnis.tarifwechsel = {
      ok: true,
      uebersprungen: true,
      grund: "tarifwechsel_zustimmung_aktiv",
      stichtag,
      angewendet: [],
      klaerungErforderlich: [],
      verworfen: [],
      unveraendert: [],
    };
  } else {
    try {
      const stichtagFn = typeof optionen.stichtagPruefenFn === "function"
        ? optionen.stichtagPruefenFn
        : (await import("../funktionen/tarifwechsel.mjs")).tarifwechselStichtagPruefen;
      const t = await stichtagFn(store, {
        stichtag,
        systemLauf: true,
        ...(optionen.auditFn ? { auditFn: optionen.auditFn } : {}),
        ...(optionen.bestandLesenFn ? { bestandLesenFn: optionen.bestandLesenFn } : {}),
        ...(optionen.bestandSchreibenFn ? { bestandSchreibenFn: optionen.bestandSchreibenFn } : {}),
      });
      ergebnis.tarifwechsel = t;
      if (t && t.ok === false) {
        ergebnis.ok = false;
        ergebnis.tarifwechselFehler = t.fehler || "Stichtagsprüfung fehlgeschlagen";
        logger.error?.(`Tarifwechsel-Stichtagsprüfung fehlgeschlagen: ${ergebnis.tarifwechselFehler}`);
      } else if (t && !t.uebersprungen) {
        const angewendet = Array.isArray(t.angewendet) ? t.angewendet.length : 0;
        const klaerung = Array.isArray(t.klaerungErforderlich) ? t.klaerungErforderlich.length : 0;
        const verworfen = Array.isArray(t.verworfen) ? t.verworfen.length : 0;
        const fehler = Array.isArray(t.unveraendert)
          ? t.unveraendert.filter((u) => u && (u.grund === "bestand_unlesbar" || u.grund === "bestand_konflikt" || u.grund === "tarifverlauf_unlesbar")).length
          : 0;
        if (angewendet || klaerung || verworfen || fehler) {
          logger.log?.(
            `Tarifwechsel-Stichtag (${stichtag}): ${angewendet} angewendet, ${klaerung} Klärung, ${verworfen} verworfen`
            + `${fehler ? `, ${fehler} zurückgestellt` : ""}`,
          );
        }
      }
    } catch (e) {
      ergebnis.ok = false;
      ergebnis.tarifwechselFehler = e && e.message ? e.message : String(e);
      logger.error?.(`Tarifwechsel-Stichtagsprüfung fehlgeschlagen: ${ergebnis.tarifwechselFehler}`);
    }
  }

  return ergebnis;
}

/**
 * Startet den periodischen Tarif-/Rabatt-Takt (beide Timer unref'd).
 * @param {any} store
 * @param {{
 *   startMs?: number,
 *   taktMs?: number,
 *   env?: NodeJS.ProcessEnv,
 *   jetztFn?: () => Date,
 *   tarifwechselAnFn?: () => boolean,
 *   ablaufPruefenFn?: Function,
 *   stichtagPruefenFn?: Function,
 *   auditFn?: Function,
 *   bestandLesenFn?: Function,
 *   bestandSchreibenFn?: Function,
 *   logger?: { log?: Function, error?: Function },
 * }} [optionen]
 */
export function tarifRabattTaktStarten(store, optionen = {}) {
  const env = optionen.env || process.env;
  if (TAKT_START_TIMER || TAKT_INTERVALL_TIMER) return false;
  if (String(env.CENTRIC_AUFRAEUMEN || "an").trim().toLowerCase() === "aus") return false;

  const startMs = Number.isInteger(optionen.startMs) && optionen.startMs >= 0
    ? optionen.startMs
    : TARIF_RABATT_START_MS;
  const taktMs = Number.isInteger(optionen.taktMs) && optionen.taktMs >= 50
    ? optionen.taktMs
    : TARIF_RABATT_TAKT_MS;

  TAKT_GESTOPPT = false;

  const tick = () => {
    if (TAKT_LAEUFT || TAKT_GESTOPPT) return Promise.resolve();
    TAKT_LAEUFT = true;
    /** @type {Promise<void>} */
    let lauf;
    lauf = (async () => {
      try {
        const jetzt = typeof optionen.jetztFn === "function" ? optionen.jetztFn() : undefined;
        await tarifRabattLauf(store, {
          ...(jetzt instanceof Date ? { jetzt } : {}),
          abbruch: () => TAKT_GESTOPPT,
          ...(optionen.tarifwechselAnFn ? { tarifwechselAnFn: optionen.tarifwechselAnFn } : {}),
          ...(optionen.ablaufPruefenFn ? { ablaufPruefenFn: optionen.ablaufPruefenFn } : {}),
          ...(optionen.stichtagPruefenFn ? { stichtagPruefenFn: optionen.stichtagPruefenFn } : {}),
          ...(optionen.auditFn ? { auditFn: optionen.auditFn } : {}),
          ...(optionen.bestandLesenFn ? { bestandLesenFn: optionen.bestandLesenFn } : {}),
          ...(optionen.bestandSchreibenFn ? { bestandSchreibenFn: optionen.bestandSchreibenFn } : {}),
          ...(optionen.logger ? { logger: optionen.logger } : {}),
        });
      } catch (e) {
        (optionen.logger || console).error?.(`Tarif-/Rabatt-Takt fehlgeschlagen: ${e && e.message ? e.message : String(e)}`);
      } finally {
        TAKT_LAEUFT = false;
        if (TAKT_AKTIVER_LAUF === lauf) TAKT_AKTIVER_LAUF = null;
      }
    })();
    TAKT_AKTIVER_LAUF = lauf;
    return lauf;
  };

  TAKT_START_TIMER = setTimeout(() => {
    TAKT_START_TIMER = null;
    tick();
  }, startMs);
  TAKT_START_TIMER.unref();

  TAKT_INTERVALL_TIMER = setInterval(tick, taktMs);
  TAKT_INTERVALL_TIMER.unref();

  return true;
}

/** Wartet auf einen ggf. noch laufenden Tarif-/Rabatt-Durchgang (wirft niemals). */
export function tarifRabattTaktDrain() {
  return TAKT_AKTIVER_LAUF ?? Promise.resolve();
}

/** Stoppt alle Timer des Tarif-/Rabatt-Takts sofort (idempotent) und liefert ein Drain-Promise auf einen laufenden Durchgang. */
export function tarifRabattTaktStoppen() {
  TAKT_GESTOPPT = true;
  if (TAKT_START_TIMER) {
    clearTimeout(TAKT_START_TIMER);
    TAKT_START_TIMER = null;
  }
  if (TAKT_INTERVALL_TIMER) {
    clearInterval(TAKT_INTERVALL_TIMER);
    TAKT_INTERVALL_TIMER = null;
  }
  return tarifRabattTaktDrain();
}
