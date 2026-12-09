/* ==========================================================================
   INTELLIGENCE — F15: VERGLEICHSSTAND IM LAUF (WP-I24)

   Das Gateway baut sein Faktenpaket aus einer Faktenquelle, die nur Sicht und Zeitraum bekommt (faktenpaket.mjs). Für
   `aenderung.art` braucht sie zusätzlich den Vergleichsstand dieser einen Anfrage. Er wird nicht in einem gemeinsamen
   Feld gehalten (zwei gleichzeitige Anfragen würden sich überschreiben), sondern in einem Kontext, der genau an diesem
   Aufruf hängt (AsyncLocalStorage). Wer das Gateway verdrahtet, übergibt der Faktenquelle `vergleich: vergleichImLauf`.
   Außerhalb eines Laufs liefert `vergleichImLauf()` null (kein Vergleich, keine Änderungsfakten).
   ========================================================================== */
import { AsyncLocalStorage } from "node:async_hooks";

const speicher = new AsyncLocalStorage();

/** Führt `fn` mit diesem Vergleichsstand aus (Zellenschnappschuss oder Betrieb in Rollensicht). */
export const mitVergleichImLauf = (vergleich, fn) => speicher.run({ vergleich }, fn);

/** Der Vergleichsstand des laufenden Aufrufs — oder null. */
export const vergleichImLauf = () => {
  const s = speicher.getStore();
  return s && s.vergleich !== undefined ? s.vergleich : null;
};
