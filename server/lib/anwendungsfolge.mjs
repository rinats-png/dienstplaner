/* Löschbuch (nur bei CENTRIC_LOESCHBUCH=true wirksam): Folgezähler der Anwendungen je Raum.
   Eine Anfrage merkt sich den Zähler, BEVOR sie Sitzung und Bestand liest, und vergleicht ihn am Tor mit der letzten Anwendung des
   Raums. Wurde in der Zwischenzeit angewandt (auch von einem anderen Aufruf), ist der gelesene Bestand veraltet und die Anfrage
   wird nicht mit ihm bedient. Reiner Prozessspeicher ohne Ablage; ein Neustart setzt ihn zurück (dann gibt es keine laufende Anfrage). */

let folge = 0;
const marken = /** @type {Map<string, number>} */ (new Map());
const lesefolgen = /** @type {WeakMap<object, number>} */ (new WeakMap());

/** Der aktuelle Zähler (vor dem Lesen von Sitzung und Bestand merken). */
export const anwendungsFolgeJetzt = () => folge;

/** Ein Raum hat Löschungen angewandt. */
export function anwendungVermerken(/** @type {string} */ raum) { marken.set(raum, ++folge); }

/** Hat der Raum seit `seit` Löschungen angewandt? Ohne Zahl: nein (kein Vergleich möglich). */
export const angewandtSeit = (/** @type {string} */ raum, /** @type {unknown} */ seit) =>
  typeof seit === "number" && (marken.get(raum) ?? 0) > seit;

/** Den Zähler vom Beginn des Lesens an der Sitzung festhalten (WeakMap: kein Feld an der Sitzung, nichts wird gespeichert oder ausgegeben). */
export function leseFolgeMerken(/** @type {any} */ sitzung, /** @type {number} */ seit) {
  if (sitzung && typeof sitzung === "object") lesefolgen.set(sitzung, seit);
}
export const leseFolgeVon = (/** @type {any} */ sitzung) => (sitzung && typeof sitzung === "object" ? lesefolgen.get(sitzung) : undefined);
