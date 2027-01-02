/* ==========================================================================
   GROSSE ANFRAGERÜMPFE BEGRENZEN (je Prozess, server.mjs)

   Ein großer Rumpf (Speichern eines ganzen Bestands, Datei) kostet Speicher,
   bevor die Lesegrenze (lesegrenze.mjs) greift: beim Einlesen und beim
   Zerlegen. Ab RUMPFGRENZE.schwelle und nur für gültige Sitzungen (ohne
   gültige Sitzung liest server.mjs nur kleine Rümpfe) gilt:

     Empfang       gezählt werden nur die wirklich angekommenen Bytes, je
                   Betrieb und insgesamt. Beim Kopf wird nichts belegt. Wer
                   STILLE_MS lang nichts sendet, verliert seinen Platz.
     Verarbeitung  nach dem Einlesen, vor dem Zerlegen: Anteil der Heapgrenze,
                   der Reihe nach, mit kurzer Wartezeit.

   Wer nicht passt, bekommt eine Absage (server.mjs: 503 mit Retry-After) —
   dann ist nichts verarbeitet und nichts geschrieben. Eine einzelne Anfrage
   läuft immer.

   Die Wartezeit hier, die der Lesegrenze (schreibend) und die der Raumsperre
   bleiben zusammen unter der Zeitgrenze der Oberfläche beim Speichern.
   ========================================================================== */
import v8 from "node:v8";

/** Stellschrauben; nur für Prüfungen verstellbar. */
export const RUMPFGRENZE = {
  /** Kleinere Rümpfe (Stempel, Teilspeichern, Formulare, leere Anfragen) laufen ungebremst. */
  schwelle: 256 * 1024,
  /** Angekommene Bytes großer Rümpfe, die zugleich gehalten werden: insgesamt und je Betrieb. */
  gesamtBytes: 30 * 1024 * 1024,
  betriebBytes: 18 * 1024 * 1024,
  /** Längste Pause beim Empfang eines großen Rumpfs. */
  stilleMs: 10_000,
  /** Verarbeitung: Anteil der Heapgrenze, geschätzter Heapbedarf je Byte Rumpf, längste Wartezeit. */
  heapAnteil: 0.25,
  faktor: 8,
  warteMs: 5_000,
  /** Nur für Prüfungen: Heapgrenze in Bytes statt v8. */
  heapGrenze: /** @type {null | number} */ (null),
};

let bytesGesamt = 0;
const bytesBetrieb = new Map();
/** @typedef {{kosten: number, start: () => void}} Eintrag */
/** @type {Eintrag[]} */
const reihe = [];
let rechnet = 0, laufend = 0;
const zaehlen = (k, d) => { const n = (bytesBetrieb.get(k) || 0) + d; if (n > 0) bytesBetrieb.set(k, n); else bytesBetrieb.delete(k); };
const budget = () => (RUMPFGRENZE.heapGrenze ?? v8.getHeapStatistics().heap_size_limit) * RUMPFGRENZE.heapAnteil;

/** Die Reihe der Verarbeitung abarbeiten, der Reihe nach. */
function weiter() {
  while (reihe.length && (laufend === 0 || rechnet + reihe[0].kosten <= budget())) /** @type {Eintrag} */ (reihe.shift()).start();
}

/**
 * Buchführung für einen großen Rumpf. Belegt selbst noch nichts.
 * @param {{betrieb: string, abbruch?: AbortSignal}} wer
 */
export function rumpfPlatz({ betrieb, abbruch }) {
  let da = 0, kosten = 0, rechnend = false, zu = false;
  /** @type {(() => void) | null} */
  let warteAbbruch = null;
  return {
    /** Angekommene Bytes vermerken; falsch = kein Platz mehr oder ungültige Länge. @param {number} n */
    empfangen(n) {
      if (zu || !Number.isFinite(n) || n < 0) return false;
      if (bytesGesamt > da && (bytesGesamt + n > RUMPFGRENZE.gesamtBytes
        || (bytesBetrieb.get(betrieb) || 0) + n > RUMPFGRENZE.betriebBytes)) return false;
      da += n;
      bytesGesamt += n;
      zaehlen(betrieb, n);
      return true;
    },
    /** Platz zum Zerlegen; falsch = Wartezeit um oder abgebrochen. @returns {Promise<boolean>} */
    verarbeiten() {
      return new Promise((fertig) => {
        if (zu || abbruch?.aborted) { fertig(false); return; }
        let uhr = null;
        const ende = (ok) => {
          warteAbbruch = null;
          clearTimeout(uhr);
          abbruch?.removeEventListener("abort", aufgeben);
          fertig(ok);
        };
        /** @type {Eintrag} */
        const e = { kosten: da * RUMPFGRENZE.faktor, start: () => {
          kosten = e.kosten; rechnend = true; rechnet += kosten; laufend += 1;
          ende(true);
        } };
        function aufgeben() {
          const i = reihe.indexOf(e);
          if (i < 0) return;
          reihe.splice(i, 1);
          ende(false);
          weiter();
        }
        warteAbbruch = aufgeben;
        abbruch?.addEventListener("abort", aufgeben, { once: true });
        reihe.push(e);
        weiter();
        if (!reihe.includes(e)) return;
        uhr = setTimeout(aufgeben, RUMPFGRENZE.warteMs);
        uhr.unref?.();
      });
    },
    /** Alles zurückgeben (mehrfach aufrufbar, wirkt einmal). */
    frei() {
      if (zu) return;
      zu = true;
      if (warteAbbruch) warteAbbruch();
      bytesGesamt -= da;
      zaehlen(betrieb, -da);
      if (rechnend) { rechnet -= kosten; laufend -= 1; weiter(); }
    },
  };
}

/** Stand für Prüfungen (nur Zahlen). */
export const rumpfgrenzeStand = () => ({ bytes: bytesGesamt, laufend, wartend: reihe.length });
