/* ==========================================================================
   LESEZUGRIFFE BEGRENZEN (je Prozess)

   Eine angemeldete Anfrage liest den Bestand ihres Raums und baut daraus ihre
   Antwort. Wie viel Arbeitsspeicher das kostet, hängt an der Größe des Raums,
   nicht an der Größe der Antwort. Damit viele gleichzeitige Anfragen den
   Prozess nicht über seinen Speicher bringen, belegt jede solche Anfrage vor
   dem Lesen einen geschätzten Anteil eines Budgets und gibt ihn am Ende wieder
   frei. Das Budget ergibt sich zur Laufzeit aus der Heapgrenze des Prozesses
   (v8.getHeapStatistics) abzüglich der Grundlast — es passt sich also der
   Speichergrenze des Containers an, ohne feste Zahl. Die Schätzung je Anfrage
   folgt der Größe des Raums auf der Platte (raumGroesse).

   Reicht das Budget nicht, wartet die Anfrage kurz in einer Reihe. Eine
   kleinere Anfrage (anderer Raum) darf an einer großen vorbeiziehen, aber nur
   wenige Male: Danach geht die große vor, damit sie nicht verhungert. Je
   Sitzung laufen nur wenige zugleich (weitere warten), je Sitzung und je
   Betrieb ist die Zahl der Wartenden begrenzt, damit niemand allein die Reihe
   füllt. Ist die Grenze erreicht oder die Wartezeit
   um, kommt eine klare Absage (Fehlercode LESEN_BELEGT, am Ende 503 mit
   Retry-After); gelesen oder geschrieben wurde dann nichts. Eine einzelne
   Anfrage läuft immer, auch wenn ihre Schätzung das Budget übersteigt — sonst
   wäre ein großer Raum gar nicht mehr lesbar.

   Nachrangig (Kalender-Abrufe): Sie laufen nur, solange keine Anfrage der
   Oberfläche wartet, höchstens wenige zugleich, und ihre Reihe zählt getrennt —
   sie nehmen der Oberfläche weder Platz in der Reihe noch den Vortritt. Wer
   nicht an die Reihe kommt, bekommt 503 und fragt später wieder.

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
  /** Geschätzter Heapbedarf je Byte Antwort für eine Anfrage, die den Bestand nicht selbst liest (Sicht und Antworttext). */
  faktorAntwort: 4,
  /** Leichte Anfragen (nur Sicht und Antwort, kleiner Anteil): eigene, längere Reihe — gesamt und je Betrieb. Warten
      kostet keinen Speicher; ein Schichtbeginn eines großen Betriebs soll hineinpassen. */
  leichtReiheMax: 1024,
  leichtJeBetrieb: 512,
  /** Angenommene Bestandsgröße, wenn sie sich nicht ermitteln lässt (Bytes). */
  unbekanntBytes: 4 * 1024 * 1024,
  /** Anteil der Heapgrenze, der für solche Anfragen verplant werden darf (nach Abzug der Grundlast). */
  anteil: 0.7,
  /** Ab diesem Füllstand des Heaps wird nichts Neues begonnen, solange noch etwas läuft. */
  fuellstandMax: 0.8,
  /** Längste Wartezeit in der Reihe (ms): lesend, schreibend (Schreibende warten danach ohnehin an der Raumsperre). */
  warteMs: 10_000,
  warteSchreibenMs: 20_000,
  /** Längste Reihe; davon höchstens `jeBetrieb` Plätze für einen Betrieb. */
  reiheMax: 64,
  jeBetrieb: 24,
  /** Je Sitzung höchstens so viele zugleich LAUFEND; weitere warten in der Reihe. */
  jeSitzung: 3,
  /** Erst ab so vielen wartenden Anfragen einer Sitzung wird sofort abgesagt. */
  jeSitzungWartend: 24,
  /** So oft darf eine wartende Anfrage überholt werden; danach geht sie vor. */
  ueberholenMax: 3,
  /** So viele nachrangige Anfragen laufen höchstens zugleich. */
  nachrangigMax: 2,
  /** Ihre längste Reihe (gesamt wie je Betrieb): Warten kostet keinen Speicher, so bleibt eine Welle kleiner Abrufe ohne Absage. */
  nachrangigReiheMax: 64,
  /** Wie lange eine gemessene Grundlast gilt, bevor sie neu gemessen wird (ms). */
  grundlastMs: 60_000,
  /** Wie lange eine ermittelte Raumgröße gilt (ms). */
  groesseMs: 60_000,
  /** Nur für Prüfungen: Heapzahlen statt v8.getHeapStatistics(). */
  heap: /** @type {null | (() => {heap_size_limit: number, used_heap_size: number})} */ (null),
};

let belegt = 0;
let laufend = 0;
let laufendNachrangig = 0;
/** @typedef {{kosten: number, sitzung: string, betrieb: string, nachrangig: boolean, leicht: boolean, ueberholt: number, fertig: (frei: (() => void) | null) => void, uhr: any}} Eintrag */
/** @type {Eintrag[]} */
const reihe = [];
/** Laufende bzw. wartende Anfragen je Sitzung, wartende je Betrieb. */
const laufendJeSitzung = new Map();
const wartendJeSitzung = new Map();
const wartendJeBetrieb = new Map();
/** @type {number | null} */
let grundlast = null;
let grundlastAm = 0;

const heapJetzt = () => (LESEGRENZE.heap ? LESEGRENZE.heap() : v8.getHeapStatistics());
const zaehlen = (m, k, d) => { const n = (m.get(k) || 0) + d; if (n > 0) m.set(k, n); else m.delete(k); };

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

/** Geschätzte Kosten einer Anfrage auf einem Bestand dieser Größe (Bytes); unbekannt = feste kleine Annahme. */
export function lesekosten(bytes) {
  const b = Number.isFinite(bytes) && bytes > 0 ? bytes : LESEGRENZE.unbekanntBytes;
  return Math.max(LESEGRENZE.mindest, b * LESEGRENZE.faktor);
}

/** Geschätzte Kosten einer Anfrage, die nur Sicht und Antwort baut (der Bestand kommt aus einem geteilten Lesen):
    nach der Größe der Antwort (Bytes). Unbekannt oder ungültig: wie lesekosten(unbekannt). */
export function lesekostenAntwort(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return lesekosten(undefined);
  return Math.max(LESEGRENZE.mindest, bytes * LESEGRENZE.faktorAntwort);
}
/** Bis zu diesen Kosten gilt eine solche Anfrage als leicht (eigene Reihe). */
export const leichtBis = () => LESEGRENZE.mindest * 4;

/* Größe eines Raums auf der Platte (Kern, Scherben, Altform) — ohne ihn zu lesen, über die Ablage (bytes), je Raum
   kurz gemerkt. null, wenn die Ablage sie nicht kennt. */
const GROESSE = new Map();
/** @param {any} store @param {string} raum @returns {Promise<number|null>} */
export async function raumGroesse(store, raum, jetzt = Date.now()) {
  const g = GROESSE.get(raum);
  if (g && jetzt - g.am < LESEGRENZE.groesseMs) return g.bytes;
  if (!store || typeof store.bytes !== "function") return null;
  /* Gleichzeitige Anfragen desselben Raums teilen eine Ermittlung. */
  const ermitteln = async () => {
    let n = 0;
    for (const p of [`kern:${raum}`, `scherbe:${raum}:`, `bestand:${raum}`, `journal:${raum}`]) n += await store.bytes({ prefix: p, genau: !p.endsWith(":") });
    return n;
  };
  if (GROESSE.size > 5000) GROESSE.clear();
  const eintrag = { bytes: /** @type {Promise<number|null>} */ (ermitteln().catch(() => null)), am: jetzt };
  GROESSE.set(raum, eintrag);
  const n = await eintrag.bytes;
  if (n === null && GROESSE.get(raum) === eintrag) GROESSE.delete(raum);
  return n;
}

function passt(kosten) {
  if (laufend === 0) return true;
  const h = heapJetzt();
  if (h.used_heap_size + kosten > h.heap_size_limit * LESEGRENZE.fuellstandMax) return false;
  return belegt + kosten <= budget(h);
}

/** @param {Eintrag} e */
function belegen(e) {
  zaehlen(laufendJeSitzung, e.sitzung, 1);
  belegt += e.kosten;
  laufend += 1;
  if (e.nachrangig) laufendNachrangig += 1;
  let frei = false;
  return () => {
    if (frei) return;
    frei = true;
    belegt -= e.kosten;
    laufend -= 1;
    if (e.nachrangig) laufendNachrangig -= 1;
    zaehlen(laufendJeSitzung, e.sitzung, -1);
    weiter();
  };
}

/** @param {Eintrag} e */
function austragen(e) {
  const i = reihe.indexOf(e);
  if (i >= 0) reihe.splice(i, 1);
  clearTimeout(e.uhr);
  zaehlen(wartendJeBetrieb, e.betrieb, -1);
  zaehlen(wartendJeSitzung, e.sitzung, -1);
}

/** Wartet diese Anfrage nur auf die eigene Sitzung? Dann hält sie niemanden auf. */
const sitzungVoll = (e) => (laufendJeSitzung.get(e.sitzung) || 0) >= LESEGRENZE.jeSitzung;

/** Die Reihe abarbeiten: der Reihe nach; wer nicht passt, darf überholt werden, bis er an der Reihe sein muss.
    Erst die Anfragen der Oberfläche, danach — nur wenn keine davon am Budget hängt — die nachrangigen. */
function weiter() {
  for (let i = 0; i < reihe.length;) {
    const e = reihe[i];
    /* Die Sitzung hat schon genug laufen: wartet auf ihre eigene Freigabe, hält niemanden auf. */
    if (e.nachrangig || sitzungVoll(e)) { i += 1; continue; }
    if (!passt(e.kosten)) {
      if (e.ueberholt >= LESEGRENZE.ueberholenMax) return;   // geht vor: niemand zieht mehr vorbei
      i += 1;
      continue;
    }
    /* Überholt zählt nur für Wartende, die am Budget hängen (nicht an der eigenen Sitzungsgrenze). */
    for (let k = 0; k < i; k++) if (!reihe[k].nachrangig && !sitzungVoll(reihe[k])) reihe[k].ueberholt += 1;
    austragen(e);
    e.fertig(belegen(e));
  }
  for (let i = 0; i < reihe.length;) {
    if (laufendNachrangig >= LESEGRENZE.nachrangigMax || reihe.some((x) => !x.nachrangig && !sitzungVoll(x))) return;
    const e = reihe[i];
    if (!e.nachrangig || sitzungVoll(e) || !passt(e.kosten)) { i += 1; continue; }
    austragen(e);
    e.fertig(belegen(e));
  }
}

/**
 * Einen Anteil belegen. Gibt die Freigabe zurück (mehrfach aufrufbar, wirkt einmal) oder wirft LESEN_BELEGT
 * mit `wartet` (Sekunden für Retry-After).
 * @param {number} kosten  aus lesekosten()
 * @param {{schreibend?: boolean, sitzung?: string, betrieb?: string, nachrangig?: boolean, leicht?: boolean}} [opt]
 * @returns {Promise<() => void>}
 */
export async function lesenBelegen(kosten, { schreibend = false, sitzung = "", betrieb: betriebRoh = "", nachrangig = false, leicht: leichtRoh = false } = {}) {
  /* Leicht (nur für Anfragen der Oberfläche): eigene Reihe, eigener Zähler je Betrieb — wartende leichte Anfragen nehmen
     den übrigen desselben Betriebs keinen Platz in ihrer Reihe und umgekehrt. Budget, Vortritt und Sitzungsgrenzen gelten gleich. */
  const leicht = leichtRoh === true && !nachrangig;
  const betrieb = leicht ? `${betriebRoh}|leicht` : betriebRoh;
  if ((wartendJeSitzung.get(sitzung) || 0) >= LESEGRENZE.jeSitzungWartend) throw belegtFehler();
  if (reihe.filter((x) => x.nachrangig === nachrangig && x.leicht === leicht).length >= (nachrangig ? LESEGRENZE.nachrangigReiheMax : leicht ? LESEGRENZE.leichtReiheMax : LESEGRENZE.reiheMax)
    || (wartendJeBetrieb.get(betrieb) || 0) >= (nachrangig ? LESEGRENZE.nachrangigReiheMax : leicht ? LESEGRENZE.leichtJeBetrieb : LESEGRENZE.jeBetrieb)) {
    /* Reihe (oder der Anteil des Betriebs) voll: nur noch, wer sofort passt und niemanden verdrängt, der vorgeht. */
    if (reihe.some((x) => x.ueberholt >= LESEGRENZE.ueberholenMax) || !passt(kosten)
      || (nachrangig && (laufendNachrangig >= LESEGRENZE.nachrangigMax || reihe.some((x) => !x.nachrangig)))) throw belegtFehler();
  }
  zaehlen(wartendJeSitzung, sitzung, 1);
  zaehlen(wartendJeBetrieb, betrieb, 1);
  const frei = await new Promise((fertig) => {
    /** @type {Eintrag} */
    const e = { kosten, sitzung, betrieb, nachrangig, leicht, ueberholt: 0, fertig, uhr: null };
    reihe.push(e);
    weiter();
    if (!reihe.includes(e)) return;
    e.uhr = setTimeout(() => {
      austragen(e);
      fertig(null);
      weiter();                                                   // wer dahinter wartete, kann jetzt passen
    }, schreibend ? LESEGRENZE.warteSchreibenMs : LESEGRENZE.warteMs);
    if (e.uhr && typeof e.uhr.unref === "function") e.uhr.unref();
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

/**
 * Ein Anteil je Anfrage für Handler außerhalb von daten.mjs: `belegen` vor dem ersten Lesen eines Raums (wirkt einmal
 * bis zur Freigabe), `frei` am Ende (immer aufrufen).
 * @param {any} store
 */
export function leseAnteil(store) {
  /** @type {null | (() => void)} */
  let halten = null;
  return {
    /** @param {string} raum  @param {Parameters<typeof lesenBelegen>[1]} [opt] */
    async belegen(raum, opt) {
      if (halten) return;
      halten = await lesenBelegen(lesekosten((await raumGroesse(store, String(raum))) ?? undefined), opt);
    },
    frei() { if (halten) halten(); halten = null; },
  };
}

/** Stand für Prüfungen (nur Zahlen). */
export const lesegrenzeStand = () => ({ laufend, belegt, wartend: reihe.length });

/** Nur für Prüfungen: Zustand zurücksetzen. */
export function lesegrenzeZuruecksetzen() {
  for (const e of reihe.splice(0)) { clearTimeout(e.uhr); e.fertig(null); }
  belegt = 0; laufend = 0; laufendNachrangig = 0; grundlast = null; grundlastAm = 0;
  laufendJeSitzung.clear(); wartendJeSitzung.clear(); wartendJeBetrieb.clear(); GROESSE.clear();
}
