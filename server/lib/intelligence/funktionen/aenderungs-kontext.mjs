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

/** Brückenadapter um einen injizierten Funktions-Dispatcher für F15 (nur Planung/Leitung; ohne offenes Gate null). */
export function dispatcherBruecke(d) {
  if (!d || typeof d.status !== "function" || typeof d.ausfuehren !== "function") return null;
  try { if (d.status().bereit !== true) return null; } catch { return null; }
  return {
    async ausfuehren(sitz, anfr) {
      const r = await d.ausfuehren({ funktion: "F15", sitzung: sitz, anfrage: anfr });
      if (r && r.ok === true && r.modus === "gemini_gateway" && r.ergebnis && typeof r.ergebnis === "object") {
        const k = r.ergebnis.kennzeichnung;
        if (k && k.kiGestuetzt === true && k.entwurf === true && k.veroeffentlicht === false) return r.ergebnis;
      }
      return { status: "rueckfall", rueckfall: { code: (r && (r.grund || r.code)) || "KI_AUS" } };
    },
  };
}
