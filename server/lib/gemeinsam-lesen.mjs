/* ==========================================================================
   EIN LESEVORGANG FÜR VIELE (je Prozess)

   Stempeln viele Menschen eines Betriebs im selben Augenblick, prüfte bisher
   jede Anfrage ihre Sitzung mit einem eigenen Lesen desselben Kerns. Jede
   belegte dafür einen Platz in der Lesegrenze (lib/lesegrenze.mjs); deren
   Reihe je Betrieb ist begrenzt, und ein Teil der Stempel wurde abgewiesen,
   obwohl alle dasselbe lesen wollten.

   Hier teilen sich gleichzeitige Anfragen einen Lesevorgang. Es gilt:
   - Jede Anfrage bekommt nur, was NACH ihrem Eintreffen gelesen wurde. Wer
     dazukommt, während schon gelesen wird, wartet auf den NÄCHSTEN Durchgang
     — nie auf den laufenden. Eine Sperre oder ein Rollenwechsel vor dem
     Eintreffen ist damit immer sichtbar.
   - Nichts wird aufgehoben: Nach dem Durchgang ist das Gelesene vergessen.
   - Das Ergebnis ist tief eingefroren; wer es verändern wollte, scheitert laut.
   - Gelesen wird im Ablauf einer wartenden Anfrage, nie in dem der vorigen.
   - Ein Fehler (nicht lesbar, ausgelastet) trifft alle desselben Durchgangs.
   - Die Zahl der Wartenden je Schlüssel ist begrenzt; darüber hinaus gilt die
     Absage der Lesegrenze (503, nichts gelesen, nichts gespeichert).
   ========================================================================== */
import { LESEN_BELEGT } from "./lesegrenze.mjs";

export const WARTEND_JE_SCHLUESSEL = 300;

/** schluessel → { naechste: Array<{ok, nein, lesen}> } — vorhanden, solange ein Durchgang läuft. */
const laufend = new Map();

/** Tief einfrieren (gelesenes JSON: keine Zyklen). */
function einfrieren(x) {
  if (!x || typeof x !== "object" || Object.isFrozen(x)) return x;
  Object.freeze(x);
  for (const k of Object.keys(x)) einfrieren(x[k]);
  return x;
}

function weiter(schluessel) {
  const tor = laufend.get(schluessel);
  if (!tor) return;
  const los = tor.naechste.splice(0);
  if (!los.length) { laufend.delete(schluessel); return; }
  los[0].ok({ fuehren: los });
}

/**
 * @template T
 * @param {string} schluessel  wer dasselbe lesen will, nennt denselben Schlüssel
 * @param {() => Promise<T>} lesen
 * @returns {Promise<T>}
 */
export async function gemeinsamLesen(schluessel, lesen) {
  const tor = laufend.get(schluessel);
  let gruppe = [];
  if (tor) {
    if (tor.naechste.length >= WARTEND_JE_SCHLUESSEL)
      throw Object.assign(new Error("Lesezugriffe ausgelastet"), { code: LESEN_BELEGT, wartet: 3 });
    const zug = await new Promise((ok, nein) => { tor.naechste.push({ ok, nein }); });
    if (!zug.fuehren) return zug.wert;
    gruppe = zug.fuehren.slice(1);
  } else {
    laufend.set(schluessel, { naechste: [] });
  }
  try {
    const wert = einfrieren(await lesen());
    for (const x of gruppe) x.ok({ wert });
    return wert;
  } catch (e) {
    for (const x of gruppe) x.nein(e);
    throw e;
  } finally { weiter(schluessel); }
}
