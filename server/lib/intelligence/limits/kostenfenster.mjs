/* ==========================================================================
   INTELLIGENCE — ROLLIERENDES 10-MINUTEN-KOSTENFENSTER (SURGE-W112)

   Anwendungsseitige Kostenbremse direkt vor jedem Gemini-Transport:
   - Google setzt Projekt-Ausgabenobergrenzen erst mit ca. 10 Minuten Verzug
     durch. Dieses rollierende 10-Minuten-Fenster begrenzt den maximalen
     Abfluss innerhalb eines Verzögerungsfensters (Standard: 2,50 EUR / 10 min).
   - Vorab-Reservierung mit konservativem Worst-Case (Mikroeuro, Integer),
     Abrechnung auf Ist-Kosten nach 2xx, Erstattung auf 0 bei abgelehnten
     4xx-Antworten (außer 408 Zeitüberschreitung), Beibehaltung Worst-Case bei
     Fehler, Auswurf, Zeitüberschreitung, 5xx oder unbekannter Nutzung.
   - Fail-closed bei ungültigem Budget, ungültigen Kosten, unlesbarer Uhr oder
     Uhr-Rücklauf (dauerhafte Uhr-Sperre).
   - Rein funktional ohne Umgebungszugriff, ohne Netz und ohne `gateway/`-Importe
     (wahrt den Strang-C-Importgraphen).
   ========================================================================== */

import { MIKRO_JE_EURO } from "../credits-vorgaben.mjs";

export const KOSTENFENSTER_STANDARD = Object.freeze({
  fensterMs: 600_000,
  budgetEuro: 2.5,
  budgetMikroEuro: 2.5 * MIKRO_JE_EURO,
});

const VOR_TRANSPORT_SYMBOL = Symbol.for("centric.ki.vorTransport");
const NICHT_WIEDERHOLBAR_SYMBOL = Symbol.for("centric.ki.nichtWiederholbar");
const AUFRUF_META_SYMBOL = Symbol.for("centric.ki.aufrufMeta");
const KOSTENFENSTER_STOPPS = new WeakSet();

function markiereKostenfensterStopp(res) {
  KOSTENFENSTER_STOPPS.add(res);
  Object.defineProperty(res, VOR_TRANSPORT_SYMBOL, { value: true, enumerable: false });
  Object.defineProperty(res, NICHT_WIEDERHOLBAR_SYMBOL, { value: true, enumerable: false });
  return res;
}

/** Prüft, ob eine 429-Antwort lokal vom Kostenfenster (ohne Netzaufruf) stammt. */
export function istKostenfensterStopp(res) {
  return Boolean(res && typeof res === "object" && KOSTENFENSTER_STOPPS.has(res));
}

const ganzPositiv = (v) => Number.isSafeInteger(v) && v > 0;
const ganzNichtNegativ = (v) => Number.isSafeInteger(v) && v >= 0;

/**
 * Erzeugt ein rollierendes Kostenfenster in ganzzahligen Mikroeuro.
 * Ungültige Konfiguration sperrt fail-closed (keine Reservierung möglich).
 * @param {{ budgetMikroEuro?: number, fensterMs?: number, jetzt?: () => number }} [opt]
 */
export function erzeugeKostenfenster(opt = {}) {
  const budgetRoh = opt && typeof opt === "object" ? opt.budgetMikroEuro : undefined;
  const fensterRoh = opt && typeof opt === "object" && opt.fensterMs !== undefined
    ? opt.fensterMs
    : KOSTENFENSTER_STANDARD.fensterMs;
  const jetzt = opt && typeof opt === "object" && typeof opt.jetzt === "function" ? opt.jetzt : Date.now;

  const konfigOk = ganzPositiv(budgetRoh) && ganzPositiv(fensterRoh);
  const budgetMikroEuro = konfigOk ? budgetRoh : 0;
  const fensterMs = konfigOk ? fensterRoh : 0;

  /** @type {Map<number, { zeitMs: number, maxMikroEuro: number, betragMikroEuro: number, abgeschlossen: boolean }>} */
  const eintraege = new Map();
  let naechsteId = 1;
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

  function bereinigen(jetztMs) {
    for (const [id, e] of eintraege) {
      if (e.abgeschlossen && (jetztMs - e.zeitMs >= fensterMs || e.betragMikroEuro === 0)) {
        eintraege.delete(id);
      }
    }
  }

  function belegtSumme() {
    let summe = 0;
    for (const e of eintraege.values()) {
      summe += e.betragMikroEuro;
    }
    return summe;
  }

  /**
   * Reserviert `maxMikroEuro` im aktuellen Fenster.
   * @param {number} maxMikroEuro
   * @returns {number | null} Beleg-Kennung oder `null` bei Sperre/Erschöpfung.
   */
  function reservieren(maxMikroEuro) {
    if (!konfigOk || uhrSperre) return null;
    if (!ganzPositiv(maxMikroEuro)) return null;
    const t = zeitLesen();
    if (t === null) return null;
    bereinigen(t);
    const belegt = belegtSumme();
    if (belegt + maxMikroEuro > budgetMikroEuro) return null;
    const id = naechsteId;
    naechsteId += 1;
    eintraege.set(id, {
      zeitMs: t,
      maxMikroEuro,
      betragMikroEuro: maxMikroEuro,
      abgeschlossen: false,
    });
    return id;
  }

  /**
   * Rechnet eine Reservierung idempotent ab.
   * Gültige `istMikroEuro >= 0` ersetzen den Worst-Case-Betrag (`0` gibt frei);
   * `null`/ungültige Werte belassen den Worst-Case-Betrag im Fenster.
   * @param {number} beleg
   * @param {number | null | undefined} istMikroEuro
   */
  function abschliessen(beleg, istMikroEuro) {
    const e = eintraege.get(beleg);
    if (!e || e.abgeschlossen) return;
    e.abgeschlossen = true;
    if (ganzNichtNegativ(istMikroEuro)) {
      e.betragMikroEuro = istMikroEuro;
      if (istMikroEuro === 0) {
        eintraege.delete(beleg);
      }
    } else {
      e.betragMikroEuro = e.maxMikroEuro;
    }
  }

  /** Gibt den aktuellen Fensterstand ohne Geheimnisse zurück. */
  function stand() {
    const t = zeitLesen();
    if (t !== null && konfigOk) bereinigen(t);
    const belegtMikroEuro = belegtSumme();
    return Object.freeze({
      budgetMikroEuro,
      fensterMs,
      belegtMikroEuro,
      freiMikroEuro: Math.max(0, budgetMikroEuro - belegtMikroEuro),
      uhrSperre,
      konfigOk,
    });
  }

  return Object.freeze({ reservieren, abschliessen, stand });
}

/**
 * Umschließt eine anbieterneutrale Transportfunktion mit dem rollierenden
 * Kostenfenster. Bei Erschöpfung oder unbekannten Kosten wird sofort
 * `{ status: 429 }` geliefert, ohne `innen` aufzurufen.
 * @param {Function} innen
 * @param {{ fenster: { reservieren: Function, abschliessen: Function }, kostenMax: Function, kostenIst: Function }} opt
 */
export function kostenfensterTransport(innen, opt) {
  if (typeof innen !== "function") {
    throw new TypeError("KOSTENFENSTER_TRANSPORT_INNEN_FEHLT");
  }
  if (
    !opt || typeof opt !== "object"
    || !opt.fenster || typeof opt.fenster.reservieren !== "function" || typeof opt.fenster.abschliessen !== "function"
    || typeof opt.kostenMax !== "function"
    || typeof opt.kostenIst !== "function"
  ) {
    throw new TypeError("KOSTENFENSTER_TRANSPORT_OPTIONEN_UNGUELTIG");
  }
  const { fenster, kostenMax, kostenIst } = opt;

  return async function transportMitKostenfenster(eingabe) {
    let maxMikro;
    try {
      maxMikro = kostenMax(eingabe);
    } catch {
      maxMikro = null;
    }
    const beleg = fenster.reservieren(maxMikro);
    if (beleg === null) {
      return markiereKostenfensterStopp({ status: 429 });
    }
    let res;
    try {
      res = await innen(eingabe);
    } catch (err) {
      fenster.abschliessen(beleg, null);
      throw err;
    }
    const status = res && typeof res === "object" ? res.status : undefined;
    const rawMeta = res && typeof res === "object" ? res[AUFRUF_META_SYMBOL] : null;
    const ursprungHttp2xx = Boolean(
      rawMeta && Number.isInteger(rawMeta.httpStatus) && rawMeta.httpStatus >= 200 && rawMeta.httpStatus <= 299,
    );
    if (Number.isInteger(status) && status >= 200 && status <= 299) {
      let istMikro = null;
      try {
        istMikro = kostenIst(eingabe, res);
      } catch {
        istMikro = null;
      }
      fenster.abschliessen(beleg, istMikro);
    } else if (Number.isInteger(status) && status >= 400 && status <= 499 && status !== 408) {
      if (ursprungHttp2xx) {
        /* Synthetisches 422 aus HTTP 2xx (z. B. MAX_TOKENS-Abbruch, SAFETY-Block, defektes JSON):
           nur ein nicht abgerechneter Prompt-Block darf auf 0 erstattet werden; belegte Nutzung
           wird abgerechnet, unbekannte Kosten behalten fail-closed den Worst-Case. */
        if (
          rawMeta.kostenQuelle === "nicht_abgerechnet_prompt_block"
          && typeof rawMeta.promptBlockReason === "string"
          && rawMeta.promptBlockReason.trim() !== ""
          && rawMeta.promptBlockReason.trim() !== "BLOCK_REASON_UNSPECIFIED"
        ) {
          fenster.abschliessen(beleg, 0);
        } else if (rawMeta.kostenQuelle === "anbieter_usage" && rawMeta.tokens && typeof rawMeta.tokens === "object") {
          let istMikro = null;
          try {
            istMikro = kostenIst(eingabe, { ...res, daten: { nutzung: rawMeta.tokens } });
          } catch {
            istMikro = null;
          }
          fenster.abschliessen(beleg, istMikro);
        } else {
          fenster.abschliessen(beleg, null);
        }
      } else {
        fenster.abschliessen(beleg, 0);
      }
    } else {
      fenster.abschliessen(beleg, null);
    }
    return res;
  };
}
