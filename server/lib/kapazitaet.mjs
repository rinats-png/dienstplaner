/* ==========================================================================
   KAPAZITÄT: WARNSCHWELLEN AUS MESSUNGEN

   Keine zugesicherten Kapazitätswerte, nur Warnungen. Schwellen (Werte unten im Code):
     Bestand  zwei Stufen: darüber „warnung“, noch höher „kritisch“.
     Heap     80 % der Heapgrenze: ab hier beginnt lib/lesegrenze.mjs keine
              weitere Anfrage.
     Speicher 80 % der Containergrenze (cgroup).

   Ausgegeben werden nur Zahlen, nie Raumnamen oder Kennungen.
   ========================================================================== */
import { readFileSync } from "node:fs";
import v8 from "node:v8";

export const BESTAND_WARNUNG_BYTES = 16 * 1024 * 1024;
export const BESTAND_KRITISCH_BYTES = 40 * 1024 * 1024;
export const HEAP_WARNUNG_PROZENT = 80;
export const SPEICHER_WARNUNG_PROZENT = 80;

/** Speichergrenze des Containers in Bytes; null ohne cgroup-Grenze. */
export function containerGrenze(lesen = readFileSync) {
  for (const pfad of ["/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory/memory.limit_in_bytes"]) {
    try {
      const n = Number(String(lesen(pfad, "utf8")).trim());
      /* cgroup v1 meldet „unbegrenzt“ als riesige Zahl, v2 als „max“ (NaN). */
      if (Number.isFinite(n) && n > 0 && n < 2 ** 50) return n;
    } catch { /* Datei fehlt */ }
  }
  return null;
}

/**
 * @param {{groesstesByte: number, heapBelegt?: number, heapGrenze?: number, rss?: number, grenze?: number|null}} w
 */
export function kapazitaetBewerten({ groesstesByte, heapBelegt, heapGrenze, rss, grenze }) {
  const prozent = (a, b) => (a > 0 && b > 0 ? Math.round((a / b) * 100) : null);
  const heapProzent = prozent(heapBelegt, heapGrenze);
  const speicherProzent = prozent(rss, grenze);
  const ursachen = [
    groesstesByte >= BESTAND_WARNUNG_BYTES && "bestand",
    heapProzent !== null && heapProzent >= HEAP_WARNUNG_PROZENT && "heap",
    speicherProzent !== null && speicherProzent >= SPEICHER_WARNUNG_PROZENT && "speicher",
  ].filter(Boolean);
  const stufe = groesstesByte >= BESTAND_KRITISCH_BYTES ? "kritisch" : ursachen.length ? "warnung" : "ok";
  return { stufe, ursachen, groessterBestandMB: Math.round((groesstesByte / 1048576) * 10) / 10, heapProzent, speicherProzent };
}

export function kapazitaetPruefen(groesstesByte) {
  const h = v8.getHeapStatistics();
  return kapazitaetBewerten({ groesstesByte, heapBelegt: h.used_heap_size, heapGrenze: h.heap_size_limit,
    rss: process.memoryUsage().rss, grenze: containerGrenze() });
}
