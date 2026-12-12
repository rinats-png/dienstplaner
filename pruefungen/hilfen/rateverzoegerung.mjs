/* Feste Rateverzögerungen des Servers (`await new Promise((r) => setTimeout(r, 240|400))` nach einem falschen Code)
   in Prüfungen verkürzen, deren Gegenstand die Zählung und Sperre ist, nicht die Wartezeit. Nur Aufrufe mit genau
   dieser Dauer werden verkürzt; alle anderen Zeitgeber laufen unverändert. Der Produktwert bleibt, wie er ist. */

/**
 * @param {number} dauerMs die genaue Dauer der Verzögerung im Produktcode
 * @returns {{ anzahl: number, ende: () => void }} `anzahl`: wie oft verkürzt wurde (0 = Produktwert stimmt nicht mehr)
 */
export function rateverzoegerungVerkuerzen(dauerMs) {
  const echt = globalThis.setTimeout;
  const stand = { anzahl: 0, ende: () => { globalThis.setTimeout = echt; } };
  globalThis.setTimeout = /** @type {any} */ ((fn, ms, ...rest) => {
    if (ms !== dauerMs) return echt(fn, ms, ...rest);
    stand.anzahl += 1;
    return echt(fn, 1, ...rest);
  });
  return stand;
}
