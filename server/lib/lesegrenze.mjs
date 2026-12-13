/* ==========================================================================
   LESEZUGRIFFE BEGRENZEN (je Prozess)

   Eine angemeldete Anfrage liest den Bestand ihres Raums und baut daraus ihre
   Antwort. Wie viel Arbeitsspeicher das kostet, hängt an der Größe des Raums,
   nicht an der Größe der Antwort. Damit viele gleichzeitige Anfragen den
   Prozess nicht über seinen Speicher bringen, belegt jede solche Anfrage vor
   dem Lesen einen geschätzten Anteil eines Budgets und gibt ihn am Ende wieder
   frei. Das Budget ergibt sich zur Laufzeit aus der Heapgrenze des Prozesses
   (v8.getHeapStatistics) abzüglich der Grundlast — es passt sich also der
   Speichergrenze des Containers an, ohne feste Zahl.

   Reicht das Budget nicht, wartet die Anfrage kurz in einer Reihe (der Reihe
   nach, ohne Vordrängeln). Ist die Reihe voll oder die Wartezeit um, kommt eine
   klare Absage (Fehlercode LESEN_BELEGT, am Ende 503 mit Retry-After); gelesen
   oder geschrieben wurde dann nichts. Eine einzelne Anfrage läuft immer, auch
   wenn ihre Schätzung das Budget übersteigt — sonst wäre ein großer Raum gar
   nicht mehr lesbar.

   Die Begrenzung ändert keine Antwort, kein Recht und keine Reihenfolge von
   Schreibvorgängen (die regelt weiter die Raumsperre). Sie wird vor der
   Raumsperre belegt; wer die Raumsperre hält, hat seinen Anteil schon.
   ========================================================================== */
import v8 from "node:v8";

export const LESEN_BELEGT = "LESEN_BELEGT";

/** Stellschrauben; nur für Prüfungen verstellbar. */
export const LESEGRENZE = {
  /** Geschätzter Heapbedarf einer Anfrage je Byte Bestand (JSON). */
  faktor: 6,
  /** Mindestschätzung je Anfrage (Bytes). */
  mindest: 4 * 1024 * 1024,
  /** Anteil der Heapgrenze, der für solche Anfragen verplant werden darf (nach Abzug der Grundlast). */
  anteil: 0.7,
  /** Ab diesem Füllstand des Heaps wird nichts Neues begonnen, solange noch etwas läuft. */
  fuellstandMax: 0.8,
  /** Längste Wartezeit in der Reihe (ms): lesend, schreibend (Schreibende warten danach ohnehin an der Raumsperre). */
  warteMs: 10_000,
  warteSchreibenMs: 20_000,
  /** Längste Reihe. */
  reiheMax: 64,
  /** Wie lange eine gemessene Grundlast gilt, bevor sie neu gemessen wird (ms). */
  grundlastMs: 60_000,
  /** Nur für Prüfungen: Heapzahlen statt v8.getHeapStatistics(). */
  heap: /** @type {null | (() => {heap_size_limit: number, used_heap_size: number})} */ (null),
};

let belegt = 0;
let laufend = 0;
/** @type {{kosten: number, fertig: (frei: (() => void) | null) => void, uhr: any}[]} */
const reihe = [];
/** @type {number | null} */
let grundlast = null;
let grundlastAm = 0;

const heapJetzt = () => (LESEGRENZE.heap ? LESEGRENZE.heap() : v8.getHeapStatistics());

/** Budget in Bytes: Anteil der Heapgrenze abzüglich der Grundlast (gemessen, wenn nichts läuft). */
function budget(h = heapJetzt(), jetzt = Date.now()) {
  if (laufend === 0) {
    /* Die kleinste Messung im Leerlauf zählt (Müll, den die Speicherbereinigung noch nicht geholt hat, ist keine
       Grundlast); nach Ablauf wird neu gemessen, damit ein gewachsener Grundbedarf nicht übersehen wird. */
    if (grundlast === null || jetzt - grundlastAm > LESEGRENZE.grundlastMs) { grundlast = h.used_heap_size; grundlastAm = jetzt; }
    else grundlast = Math.min(grundlast, h.used_heap_size);
  }
  return Math.max(0, h.heap_size_limit * LESEGRENZE.anteil - (grundlast ?? h.used_heap_size));
}

/** Geschätzte Kosten einer Anfrage auf einem Bestand dieser Größe (Bytes); unbekannt = das ganze Budget. */
export function lesekosten(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return Math.max(LESEGRENZE.mindest, budget());
  return Math.max(LESEGRENZE.mindest, bytes * LESEGRENZE.faktor);
}

function passt(kosten) {
  if (laufend === 0) return true;
  const h = heapJetzt();
  if (h.used_heap_size + kosten > h.heap_size_limit * LESEGRENZE.fuellstandMax) return false;
  return belegt + kosten <= budget(h);
}

function belegen(kosten) {
  belegt += kosten;
  laufend += 1;
  let frei = false;
  return () => {
    if (frei) return;
    frei = true;
    belegt -= kosten;
    laufend -= 1;
    weiter();
  };
}

/** Die Reihe der Reihe nach abarbeiten, solange der Nächste passt. */
function weiter() {
  while (reihe.length && passt(reihe[0].kosten)) {
    const e = /** @type {any} */ (reihe.shift());
    clearTimeout(e.uhr);
    e.fertig(belegen(e.kosten));
  }
}

/**
 * Einen Anteil belegen. Gibt die Freigabe zurück (mehrfach aufrufbar, wirkt einmal) oder wirft LESEN_BELEGT
 * mit `wartet` (Sekunden für Retry-After).
 * @param {number} kosten  aus lesekosten()
 * @param {{schreibend?: boolean}} [opt]
 * @returns {Promise<() => void>}
 */
export async function lesenBelegen(kosten, { schreibend = false } = {}) {
  if (!reihe.length && passt(kosten)) return belegen(kosten);
  if (reihe.length >= LESEGRENZE.reiheMax) throw belegtFehler();
  const frei = await new Promise((fertig) => {
    const e = { kosten, fertig, uhr: /** @type {any} */ (null) };
    e.uhr = setTimeout(() => {
      const i = reihe.indexOf(e);
      if (i >= 0) reihe.splice(i, 1);
      fertig(null);
    }, schreibend ? LESEGRENZE.warteSchreibenMs : LESEGRENZE.warteMs);
    if (e.uhr && typeof e.uhr.unref === "function") e.uhr.unref();
    reihe.push(e);
  });
  if (!frei) throw belegtFehler();
  return frei;
}

function belegtFehler() {
  const e = /** @type {any} */ (new Error("Lesezugriffe ausgelastet"));
  e.code = LESEN_BELEGT;
  /* Etwas gestreut, damit nicht alle Abgewiesenen im selben Augenblick wiederkommen. */
  e.wartet = 2 + Math.floor(Math.random() * 3);
  return e;
}

/** Stand für Prüfungen und /gesund-ähnliche Auswertungen (nur Zahlen). */
export const lesegrenzeStand = () => ({ laufend, belegt, wartend: reihe.length });

/** Nur für Prüfungen: Zustand zurücksetzen. */
export function lesegrenzeZuruecksetzen() {
  for (const e of reihe.splice(0)) { clearTimeout(e.uhr); e.fertig(null); }
  belegt = 0; laufend = 0; grundlast = null; grundlastAm = 0;
}
