/* ==========================================================================
   FEST: Werte, die sich nie mehr ändern

   Der geteilte Stand eines Raums (bestand.mjs, bestandLesenGeteilt) ist tief
   eingefroren und gehört allen, die ihn lesen. Für solche Werte dürfen sich
   Sicht (sicht.mjs) und Versionen (teilweg.mjs) Zwischenergebnisse merken:
   Derselbe Wert ergibt immer dasselbe Ergebnis.

   „Eingefroren“ allein genügt dafür nicht — Object.isFrozen prüft nur die
   oberste Ebene. Deshalb gilt als fest nur, was hier ausdrücklich vermerkt
   wurde, und vermerken darf nur, wer den Wert selbst tief eingefroren hat.
   Vermerkt wird das Objekt, nie sein Inhalt; der Vermerk endet mit dem Objekt.
   ========================================================================== */

const FEST = new WeakSet();

/**
 * Vermerkt ein tief eingefrorenes Objekt als fest. Ein nicht eingefrorenes Objekt ist ein Fehler des Aufrufers.
 * @template T @param {T} x @returns {T}
 */
export function festMerken(x) {
  if (!x || typeof x !== "object") return x;
  if (!Object.isFrozen(x)) throw new TypeError("festMerken: Der Wert ist nicht eingefroren");
  FEST.add(x);
  return x;
}

/** Ist dieser Wert als fest vermerkt? */
export const istFest = (x) => !!x && typeof x === "object" && FEST.has(x);
