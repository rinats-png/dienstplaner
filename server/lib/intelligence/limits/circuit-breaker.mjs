/* ==========================================================================
   INTELLIGENCE — CIRCUIT-BREAKER VOR EXTERNEN MODELL-TRANSPORTEN (53)

   Schützt vorgelagerte Gemini-Endpunkte sowie das rollierende 10-Minuten-
   Kostenfenster vor Kaskadenausfällen bei wiederholten transienten Fehlern
   (408 Zeitüberschreitung, 429 Ratenbegrenzung, 5xx Serverfehler, Netzfehler):
   - Zustände: "geschlossen" → "offen" → "halb_offen" → "geschlossen"|"offen".
   - Öffnet nach `schwelle` (Standard: 5) aufeinanderfolgenden transienten
     Upstream-Fehlern für `abkuehlungMs` (Standard: 30_000 ms, gedeckelt auf
     `maxAbkuehlungMs`, berücksichtigt ggf. `retryAfterMs`).
   - Im Zustand "halb_offen" ist genau EINE Prüf-Anfrage gleichzeitig erlaubt
     (kein Thundering Herd). Nur 2xx schließt den Breaker vollständig.
   - Im Zustand "offen" (oder bei laufender Probe / Uhr-Sperre) erfolgt ein
     sofortiger Fail-Fast-Rücklauf ohne Netzaufruf und ohne Kostenfenster-
     Reservierung; die Antwort wird nicht-enumerierbar als `vorTransport` und
     `nichtWiederholbar` markiert.
   - Rein funktional ohne `process.env`, ohne Netz und ohne `gateway/`-Importe
     (wahrt den Strang-C-Importgraphen).
   ========================================================================== */

const VOR_TRANSPORT_SYMBOL = Symbol.for("centric.ki.vorTransport");
const NICHT_WIEDERHOLBAR_SYMBOL = Symbol.for("centric.ki.nichtWiederholbar");

export const CIRCUIT_BREAKER_STANDARD = Object.freeze({
  schwelle: 5,
  abkuehlungMs: 30_000,
  maxAbkuehlungMs: 120_000,
});

const BREAKER_STOPPS = new WeakSet();
const ganzPositiv = (v) => Number.isSafeInteger(v) && v > 0;

function istTransienterFehlerStatus(status) {
  return status === 408 || status === 429 || (Number.isInteger(status) && status >= 500 && status <= 599);
}

function markiereBreakerStopp(res) {
  BREAKER_STOPPS.add(res);
  Object.defineProperty(res, VOR_TRANSPORT_SYMBOL, { value: true, enumerable: false });
  Object.defineProperty(res, NICHT_WIEDERHOLBAR_SYMBOL, { value: true, enumerable: false });
  return res;
}

/** Prüft, ob eine Transportantwort vom Circuit-Breaker vor dem Netzaufruf abgewiesen wurde. */
export function istCircuitBreakerStopp(res) {
  return Boolean(res && typeof res === "object" && BREAKER_STOPPS.has(res));
}

/**
 * Erzeugt eine fail-closed Circuit-Breaker-Instanz.
 * Ungültige Konfiguration oder Uhr-Rücklauf sperren dauerhaft.
 * @param {{ schwelle?: number, abkuehlungMs?: number, maxAbkuehlungMs?: number, jetzt?: () => number }} [opt]
 */
export function erzeugeCircuitBreaker(opt = {}) {
  const schwelle = opt && typeof opt === "object" && opt.schwelle !== undefined
    ? opt.schwelle
    : CIRCUIT_BREAKER_STANDARD.schwelle;
  const abkuehlungMs = opt && typeof opt === "object" && opt.abkuehlungMs !== undefined
    ? opt.abkuehlungMs
    : CIRCUIT_BREAKER_STANDARD.abkuehlungMs;
  const maxAbkuehlungMs = opt && typeof opt === "object" && opt.maxAbkuehlungMs !== undefined
    ? opt.maxAbkuehlungMs
    : CIRCUIT_BREAKER_STANDARD.maxAbkuehlungMs;
  const jetzt = opt && typeof opt === "object" && typeof opt.jetzt === "function" ? opt.jetzt : Date.now;

  const konfigOk = ganzPositiv(schwelle)
    && ganzPositiv(abkuehlungMs)
    && ganzPositiv(maxAbkuehlungMs)
    && maxAbkuehlungMs >= abkuehlungMs;

  /** @type {"geschlossen" | "offen" | "halb_offen"} */
  let zustand = "geschlossen";
  let fehlerInFolge = 0;
  let offenBisMs = 0;
  /** @type {number | null} */
  let geoeffnetDurchStatus = null;
  let probeLaeuft = false;
  let epoche = 0;
  let letzteZeitMs = null;
  let uhrSperre = false;

  function zeitLesen() {
    if (uhrSperre) return null;
    let t;
    try {
      t = jetzt();
    } catch {
      uhrSperre = true;
      return null;
    }
    if (typeof t !== "number" || !Number.isFinite(t)) {
      uhrSperre = true;
      return null;
    }
    if (letzteZeitMs !== null && t < letzteZeitMs) {
      uhrSperre = true;
      return null;
    }
    letzteZeitMs = t;
    return t;
  }

  function oeffnen(t, status, retryAfterMs) {
    epoche += 1;
    zustand = "offen";
    geoeffnetDurchStatus = Number.isInteger(status) ? status : 503;
    const warteMs = Number.isSafeInteger(retryAfterMs) && retryAfterMs > 0
      ? Math.min(maxAbkuehlungMs, Math.max(abkuehlungMs, retryAfterMs))
      : abkuehlungMs;
    offenBisMs = t + warteMs;
    probeLaeuft = false;
  }

  function schliessen() {
    epoche += 1;
    zustand = "geschlossen";
    fehlerInFolge = 0;
    offenBisMs = 0;
    geoeffnetDurchStatus = null;
    probeLaeuft = false;
  }

  /**
   * Prüft, ob ein Aufruf aktuell erlaubt ist.
   * @returns {{ erlaubt: true, probe: boolean, epoche: number } | { erlaubt: false, status: number }}
   */
  function erlaube() {
    if (!konfigOk || uhrSperre) return { erlaubt: false, status: 503 };
    const t = zeitLesen();
    if (t === null) return { erlaubt: false, status: 503 };
    if (zustand === "offen") {
      if (t < offenBisMs) {
        return { erlaubt: false, status: geoeffnetDurchStatus === 429 ? 429 : 503 };
      }
      zustand = "halb_offen";
      probeLaeuft = true;
      return { erlaubt: true, probe: true, epoche };
    }
    if (zustand === "halb_offen") {
      if (probeLaeuft) {
        return { erlaubt: false, status: geoeffnetDurchStatus === 429 ? 429 : 503 };
      }
      probeLaeuft = true;
      return { erlaubt: true, probe: true, epoche };
    }
    return { erlaubt: true, probe: false, epoche };
  }

  /** Meldet ein Ergebnis (status + optional retryAfterMs) oder einen Transportabbruch. */
  function erfassen({ status, fehler = false, lokal = false, retryAfterMs = null, probe = false, epoche: gemeldeteEpoche } = {}) {
    if (!konfigOk || uhrSperre) return;
    if (gemeldeteEpoche !== undefined && gemeldeteEpoche !== epoche) return;
    if (lokal) {
      if (probe && zustand === "halb_offen") probeLaeuft = false;
      return;
    }
    const t = zeitLesen();
    if (t === null) return;
    if (!fehler && Number.isInteger(status) && status >= 200 && status <= 299) {
      schliessen();
      return;
    }
    if (fehler || !Number.isInteger(status) || istTransienterFehlerStatus(status)) {
      fehlerInFolge += 1;
      if (probe || zustand === "halb_offen" || fehlerInFolge >= schwelle) {
        oeffnen(t, fehler || !Number.isInteger(status) ? 503 : status, retryAfterMs);
      }
      return;
    }
    /* Nicht-transiente 4xx (z. B. 400/401/413/422) sind anfragespezifisch:
       im geschlossenen Zustand kein Ausfall-Treffer; in der Probe konservativ wieder öffnen. */
    if (probe || zustand === "halb_offen") {
      oeffnen(t, geoeffnetDurchStatus ?? 503, retryAfterMs);
    }
  }

  /** Gibt den aktuellen Breaker-Status ohne Geheimnisse zurück. */
  function stand() {
    if (konfigOk && !uhrSperre) {
      const t = zeitLesen();
      if (t !== null && zustand === "offen" && t >= offenBisMs) {
        zustand = "halb_offen";
      }
    }
    return Object.freeze({
      zustand,
      fehlerInFolge,
      offenBisMs,
      geoeffnetDurchStatus,
      probeLaeuft,
      uhrSperre,
      konfigOk,
    });
  }

  return Object.freeze({ erlaube, erfassen, stand });
}

/**
 * Umschließt eine Transportfunktion (idealerweise AUSSEN um `kostenfensterTransport`).
 * Bei offenem Breaker wird sofort `{ status: 503|429 }` geliefert, ohne `innen` aufzurufen.
 * @param {Function} innen
 * @param {{ breaker: ReturnType<typeof erzeugeCircuitBreaker>, istLokaleSperre?: (res: any) => boolean }} opt
 */
export function circuitBreakerTransport(innen, opt) {
  if (typeof innen !== "function") {
    throw new TypeError("CIRCUIT_BREAKER_TRANSPORT_INNEN_FEHLT");
  }
  if (
    !opt || typeof opt !== "object"
    || !opt.breaker
    || typeof opt.breaker.erlaube !== "function"
    || typeof opt.breaker.erfassen !== "function"
  ) {
    throw new TypeError("CIRCUIT_BREAKER_TRANSPORT_OPTIONEN_UNGUELTIG");
  }
  const { breaker } = opt;
  const istLokaleSperre = typeof opt.istLokaleSperre === "function" ? opt.istLokaleSperre : () => false;

  return async function transportMitCircuitBreaker(eingabe) {
    const freigabe = breaker.erlaube();
    if (!freigabe.erlaubt) {
      return markiereBreakerStopp({ status: freigabe.status });
    }
    const istExternAbbruch = () => Boolean(
      eingabe && eingabe.signal && eingabe.signal.aborted
      && eingabe.signal.reason?.name !== "TimeoutError",
    );
    let res;
    try {
      res = await innen(eingabe);
    } catch (err) {
      const externAbgebrochen = istExternAbbruch();
      breaker.erfassen({ fehler: !externAbgebrochen, lokal: externAbgebrochen, probe: freigabe.probe, epoche: freigabe.epoche });
      throw err;
    }
    const status = res && typeof res === "object" ? res.status : undefined;
    const retryAfterMs = res && typeof res === "object" && Number.isSafeInteger(res.retryAfterMs)
      ? res.retryAfterMs
      : null;
    let lokaleSperre = false;
    try {
      lokaleSperre = Boolean(istLokaleSperre(res));
    } catch {
      lokaleSperre = false;
    }
    breaker.erfassen({
      status,
      lokal: istExternAbbruch() || lokaleSperre,
      retryAfterMs,
      probe: freigabe.probe,
      epoche: freigabe.epoche,
    });
    return res;
  };
}
