/* ==========================================================================
   RAUM DER ANFRAGE FÜR DIE PLANWIRKUNG (W71, Opus-Review zu P6 (1))

   Die Planrechnung (fachpruefung.mjs) bekommt nur den Betrieb, nicht den Raum. Die Freigabe je Betrieb
   (CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE, „<raum>/<betrieb>=…“) gilt aber für Raum UND Betrieb: Eine gleiche
   Betriebskennung in einem anderen Raum (Rücksicherung, Raumkopie, Import) darf nicht mitwirken. Deshalb trägt jede
   Anfrage ihren Raum in einem AsyncLocalStorage (Muster wie schreibkontext.mjs, raumsperre.mjs):

   - server.mjs legt je Anfrage einen leeren Kontext an (imWirkungsRaum(null, …)).
   - Die Sitzungsprüfung (arbeitssitzung.mjs) und der Datenweg (daten.mjs) merken den Raum der Sitzung.
   - Merken ohne Kontext setzt nichts (kein enterWith); wer einen Handler ohne server.mjs ruft, legt den Kontext selbst an.
   - Ohne Kontext, ohne Raum oder mit zwei verschiedenen Räumen in einer Anfrage: kein Raum — die Planwirkung ist dann
     für jeden Betrieb gesperrt (fail-closed).
   ========================================================================== */
import { AsyncLocalStorage } from "node:async_hooks";

/** @type {AsyncLocalStorage<{ raum: string | null, widerspruch: boolean }>} */
const speicher = new AsyncLocalStorage();
const raumWert = (/** @type {any} */ r) => (typeof r === "string" && r ? r : null);

/** `fn` mit diesem Raum (oder leer) als Raum der Anfrage ausführen. */
export function imWirkungsRaum(/** @type {any} */ raum, /** @type {() => any} */ fn) {
  return speicher.run({ raum: raumWert(raum), widerspruch: false }, fn);
}

/** Den Raum der laufenden Anfrage merken. Ein zweiter, anderer Raum macht ihn unbrauchbar (kein Raum). */
export function wirkungsRaumMerken(/** @type {any} */ raum) {
  const r = raumWert(raum);
  const st = speicher.getStore();
  if (!st) return;                                    // ohne Kontext der Anfrage: nichts setzen (fail-closed, Opus)
  if (r === null) return;
  if (st.raum === null) st.raum = r;
  else if (st.raum !== r) st.widerspruch = true;
}

/** Der Raum der laufenden Anfrage, sonst null. */
export function wirkungsRaum() {
  const st = speicher.getStore();
  return st && !st.widerspruch ? st.raum : null;
}
