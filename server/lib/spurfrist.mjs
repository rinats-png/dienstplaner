/* ==========================================================================
   SPURFRIST — die 30-Tage-Frist der Spur und des Herkunftskürzels, täglich (RECHT-1 R-06)

   Veröffentlicht ist: Die gekürzte Prüfsumme der IP-Adresse wird nach dreißig
   Tagen gelöscht. Durchgesetzt war das nicht:

   - Die Spur (Ablage „centric-spur“: Code-/Herkunftskürzel, Personenkennung,
     Art, Ausgang) räumte der Datenschutzlauf nur im Modus „an“ und nur bei
     bestätigter Regel AUFB-SPUR-01 auf (datenschutzlauf.mjs, Schritt 4). In
     der Produktion gilt „vorschau“, die Regel ist vorläufig.
   - Sonst räumte nur die Betreiber-Lage auf, mit 10 % Wahrscheinlichkeit je
     Aufruf (lage.mjs) — ohne Blick auf die Löschregel, und jeder Fehler
     endete still in `catch {}`.
   - Das Kürzel der Herkunft im Vermerk der Nachfassliste „selbststarts“ blieb
     bis zur Löschung des Testraums stehen (30 Tage Test + 90 Tage, aufraeumen.mjs).

   Dieser Lauf ist der eine Ort, an dem beide Fristen gelten: täglich im
   Löschlauf (server.mjs), unabhängig vom Modus des Datenschutzlaufs — der
   bleibt, wie er ist. Gelöscht wird nur, was an einer BESTÄTIGTEN Regel hängt
   (loeschregeln.mjs, S-8): AUFB-SPUR-01 für die Spur, AUFB-SELBSTSTART-HERKUNFT-01
   für das Feld `herkunft`. Solange eine Regel vorläufig ist, wird nur gezählt
   und im Vermerk `spurfrist:letzter` berichtet. Die Freigabe ist also eine
   Änderung der Regel auf „bestaetigt“ — kein Umgebungsschalter.

   Keine Fachdaten: Die Spur ist ein Zugriffsprotokoll; im Vermerk der
   Nachfassliste fällt nur das Feld `herkunft` weg, der Eintrag bleibt.
   Ein Eintrag ohne gültiges `angelegt` behält sein Kürzel (fail-closed) und
   wird als „ohne Datum“ gezählt.
   ========================================================================== */

import { spurAufraeumen, SPUR_TAGE } from "./schutz.mjs";
import { LOESCHREGELN, loeschtRegel } from "./loeschregeln.mjs";
import { unterRaumsperre, SELBSTSTARTS_SPERRE } from "./raumsperre.mjs";
import { heuteBerlin } from "./zeiterfassung.mjs";

export const VERMERK = "spurfrist:letzter";
const TAG_MS = 86400000;

/**
 * Das Feld `herkunft` aus Vermerken entfernen, die älter als SPUR_TAGE sind.
 * @param {any} store  Ablage „centric“
 * @param {{ jetzt: Date, trocken: boolean }} o
 * @returns {Promise<{ faellig: number, entfernt: number, ohneDatum: number, fehler: string|null }>}
 */
export async function herkunftKuerzen(store, { jetzt, trocken }) {
  const erg = { faellig: 0, entfernt: 0, ohneDatum: 0, fehler: /** @type {string|null} */ (null) };
  const grenze = jetzt.getTime() - SPUR_TAGE * TAG_MS;
  try {
    await unterRaumsperre(SELBSTSTARTS_SPERRE, async () => {
      const liste = await store.get("selbststarts", { type: "json" });
      if (!Array.isArray(liste)) return;
      let geaendert = false;
      const neu = liste.map((e) => {
        if (!e || typeof e !== "object" || !Object.prototype.hasOwnProperty.call(e, "herkunft")) return e;
        const t = new Date(e.angelegt).getTime();
        if (!Number.isFinite(t)) { erg.ohneDatum += 1; return e; }
        if (t >= grenze) return e;
        erg.faellig += 1;
        if (trocken) return e;
        geaendert = true;
        erg.entfernt += 1;
        const rest = { ...e };
        delete rest.herkunft;
        return rest;
      });
      if (geaendert) await store.setJSON("selbststarts", neu);
    });
  } catch (e) {
    erg.fehler = String((e && /** @type {any} */ (e).message) || e).slice(0, 160);
    erg.entfernt = 0;
  }
  return erg;
}

/**
 * Der tägliche Lauf. Wirft nie; Fehler stehen im Ergebnis und im Vermerk.
 * @param {any} store  Ablage „centric“ (für Nachfassliste und Vermerk)
 * @param {{ jetzt?: Date, regeln?: Record<string, any> }} [o]  regeln nur für Prüfungen
 */
export async function spurFristLauf(store, { jetzt = new Date(), regeln = LOESCHREGELN } = {}) {
  const heute = heuteBerlin(jetzt);
  const loeschtSpur = loeschtRegel(regeln, "spur", heute);
  const loeschtHerkunft = loeschtRegel(regeln, "selbststartHerkunft", heute);
  const spur = await spurAufraeumen({ jetzt, trocken: !loeschtSpur });
  const herkunft = await herkunftKuerzen(store, { jetzt, trocken: !loeschtHerkunft });
  const vermerk = { zeit: jetzt.toISOString(), tage: SPUR_TAGE,
    spur: { ...spur, loescht: loeschtSpur },
    herkunft: { ...herkunft, loescht: loeschtHerkunft } };
  try { await store.setJSON(VERMERK, vermerk); } catch { /* der Lauf darf daran nicht scheitern */ }
  return vermerk;
}
