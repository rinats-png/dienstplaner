/* ==========================================================================
   GROSSE ANFRAGERÜMPFE BEGRENZEN (je Prozess, server.mjs)

   Ein großer Rumpf (Speichern eines ganzen Bestands, Datei) kostet Speicher,
   bevor die Lesegrenze (lesegrenze.mjs) greift: beim Einlesen und beim
   Zerlegen. Ab RUMPFGRENZE.schwelle und nur für gültige Sitzungen (ohne
   gültige Sitzung liest server.mjs nur kleine Rümpfe) gilt:

     Zulassung     beim Kopf, sofort: je Sitzung und je Betrieb nur wenige
                   zugleich — vom Einlesen über das Warten bis zur Antwort.
     Empfang       gezählt werden die wirklich angekommenen Bytes, je Betrieb
                   und insgesamt. Wer langsam oder gar nicht sendet, belegt
                   darum nichts, was anderen fehlt. Kein Warten.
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
  /** Kleinere Rümpfe (Stempel, Teilspeichern, Formulare) laufen ungebremst. */
  schwelle: 256 * 1024,
  /** Angekommene Bytes großer Rümpfe, die zugleich gehalten werden: insgesamt und je Betrieb. */
  gesamtBytes: 30 * 1024 * 1024,
  betriebBytes: 18 * 1024 * 1024,
  /** Große Anfragen zugleich (Einlesen bis Antwort). */
  jeSitzung: 2,
  jeBetrieb: 3,
  /** Verarbeitung: Anteil der Heapgrenze, geschätzter Heapbedarf je Byte Rumpf, längste Wartezeit. */
  heapAnteil: 0.25,
  faktor: 8,
  warteMs: 5_000,
  /** Nur für Prüfungen: Heapgrenze in Bytes statt v8. */
  heapGrenze: /** @type {null | number} */ (null),
};

const bytesGesamt = { n: 0 };
const bytesBetrieb = new Map(), anzahlBetrieb = new Map(), anzahlSitzung = new Map(), rechnetSitzung = new Set();
/** @typedef {{kosten: number, sitzung: string, fertig: (ok: boolean) => void, uhr: any}} Eintrag */
/** @type {Eintrag[]} */
const reihe = [];
let rechnet = 0;
const zaehlen = (m, k, d) => { const n = (m.get(k) || 0) + d; if (n > 0) m.set(k, n); else m.delete(k); };
const budget = () => (RUMPFGRENZE.heapGrenze ?? v8.getHeapStatistics().heap_size_limit) * RUMPFGRENZE.heapAnteil;

/** Die Reihe der Verarbeitung: der Reihe nach; nur wer auf die eigene Sitzung wartet, hält niemanden auf. */
function weiter() {
  for (let i = 0; i < reihe.length;) {
    const e = reihe[i];
    if (rechnetSitzung.has(e.sitzung)) { i += 1; continue; }
    if (rechnet > 0 && rechnet + e.kosten > budget()) return;
    reihe.splice(i, 1);
    clearTimeout(e.uhr);
    rechnet += e.kosten;
    rechnetSitzung.add(e.sitzung);
    e.fertig(true);
  }
}

/**
 * Zulassung für einen großen Rumpf; ohne Warten.
 * @param {{sitzung: string, betrieb: string, abbruch?: AbortSignal}} wer
 * @returns {null | {empfangen: (n: number) => boolean, verarbeiten: (bytes?: number) => Promise<boolean>, frei: () => void}}
 *   null = keine Zulassung
 */
export function rumpfPlatz({ sitzung, betrieb, abbruch }) {
  if (abbruch?.aborted || (anzahlSitzung.get(sitzung) || 0) >= RUMPFGRENZE.jeSitzung
    || (anzahlBetrieb.get(betrieb) || 0) >= RUMPFGRENZE.jeBetrieb) return null;
  zaehlen(anzahlSitzung, sitzung, 1);
  zaehlen(anzahlBetrieb, betrieb, 1);
  let da = 0, kosten = 0, zu = false;
  return {
    /** Angekommene Bytes vermerken; falsch = kein Platz mehr. */
    empfangen(n) {
      if (zu) return false;
      if (bytesGesamt.n > da && (bytesGesamt.n + n > RUMPFGRENZE.gesamtBytes
        || (bytesBetrieb.get(betrieb) || 0) + n > RUMPFGRENZE.betriebBytes)) return false;
      da += n;
      bytesGesamt.n += n;
      zaehlen(bytesBetrieb, betrieb, n);
      return true;
    },
    /** Platz zum Zerlegen; falsch = Wartezeit um oder abgebrochen. */
    verarbeiten() {
      return new Promise((fertig) => {
        if (zu || abbruch?.aborted) { fertig(false); return; }
        /** @type {Eintrag} */
        const e = { kosten: da * RUMPFGRENZE.faktor, sitzung, uhr: null, fertig: (ok) => {
          abbruch?.removeEventListener("abort", aufgeben);
          if (ok) kosten = e.kosten;
          fertig(ok);
        } };
        function aufgeben() {
          const i = reihe.indexOf(e);
          if (i < 0) return;
          reihe.splice(i, 1);
          clearTimeout(e.uhr);
          e.fertig(false);
          weiter();
        }
        abbruch?.addEventListener("abort", aufgeben, { once: true });
        reihe.push(e);
        weiter();
        if (!reihe.includes(e)) return;
        e.uhr = setTimeout(aufgeben, RUMPFGRENZE.warteMs);
        e.uhr.unref?.();
      });
    },
    /** Alles zurückgeben (mehrfach aufrufbar, wirkt einmal). */
    frei() {
      if (zu) return;
      zu = true;
      bytesGesamt.n -= da;
      zaehlen(bytesBetrieb, betrieb, -da);
      zaehlen(anzahlSitzung, sitzung, -1);
      zaehlen(anzahlBetrieb, betrieb, -1);
      if (kosten) { rechnet -= kosten; rechnetSitzung.delete(sitzung); weiter(); }
    },
  };
}

/** Stand und Zurücksetzen nur für Prüfungen. */
export const rumpfgrenzeStand = () => ({ bytes: bytesGesamt.n, anfragen: [...anzahlBetrieb.values()].reduce((a, b) => a + b, 0),
  rechnet, wartend: reihe.length });
export function rumpfgrenzeZuruecksetzen() {
  for (const e of reihe.splice(0)) { clearTimeout(e.uhr); e.fertig(false); }
  bytesGesamt.n = 0; rechnet = 0;
  bytesBetrieb.clear(); anzahlBetrieb.clear(); anzahlSitzung.clear(); rechnetSitzung.clear();
}
