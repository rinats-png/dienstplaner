/* ==========================================================================
   OFFENE ANTWORTEN BEGRENZEN (je Prozess)

   Die Antwort auf das Lesen des Bestands liegt im Speicher, bis die Gegenstelle
   sie abgeholt hat — außerhalb des Heaps und damit unsichtbar für die
   Lesegrenze. Darum wird der dafür belegte Speicher hier begrenzt.

   Darum liegt eine große Antwort hier, in Stücken, und wird angerechnet, bis
   das Stück gesendet ist oder der Abruf endet:
   - DIREKT (Betrieb bis direktBytes): ein JSON.stringify, die Stücke bleiben
     unverdichtet — so schnell wie ohne diesen Puffer. Zusammen nie mehr als
     direktBytes; was nach der Schonfrist noch nicht abgeholt ist, wird
     verdichtet und wie unten angerechnet.
   - VERDICHTET (große Betriebe, oder der Platz für Direktes ist belegt): ohne
     den ganzen Text gebaut; entpackt wird ein Stück erst, wenn die Gegenstelle
     es annehmen kann.
   Die gesendeten Bytes sind in beiden Fällen dieselben wie ohne Puffer.

   Ist das Budget belegt, kommt die Absage LESEN_BELEGT (503 mit Retry-After);
   laufende Abrufe werden dafür nie abgebrochen.
   - Ein Konto hält höchstens jeKonto Antworten offen und, ab der zweiten,
     nicht mehr als ein Viertel des Budgets.
   - Ein Raum belegt höchstens die Hälfte, solange er mehr als eine Antwort
     offen hat.
   - Ein Raum ohne offene Antwort bekommt eine auch dann, wenn andere Räume das
     Budget füllen — aus einer Reserve.
   Wie lange eine Gegenstelle brauchen darf, regelt lib/sendefrist.mjs.
   ========================================================================== */
import v8 from "node:v8";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { inHaeppchen, jsonSchritte } from "./nachgeben.mjs";
import { LESEN_BELEGT } from "./lesegrenze.mjs";

/** Stellschrauben; nur für Prüfungen verstellbar. */
export const ANTWORTPUFFER = {
  /** Ab dieser Größe des Raums auf der Platte wird die Antwort so gehalten. */
  abBytes: 1024 * 1024,
  /** Anteil der Heapgrenze, den offene Antworten belegen dürfen. */
  anteil: 0.25,
  /** Reserve für Räume ohne offene Antwort, als Anteil am Budget. */
  reserve: 0.25,
  /** Offene große Antworten je Konto. */
  jeKonto: 4,
  /** Feste Anrechnung je offener Antwort (Sendepuffer, gerade entpacktes Stück). */
  sockel: 256 * 1024,
  /** Bis zu dieser Summe (Größe auf der Platte) werden Antworten direkt gebaut und unverdichtet gehalten. */
  direktBytes: 32 * 1024 * 1024,
  /** So lange darf eine direkt gebaute Antwort unverdichtet auf die Gegenstelle warten. */
  schonfristMs: 500,
  /** Rückfall, falls niemand die Antwort je abholt oder abbricht — länger als die Höchstdauer des Sendens. */
  verfallMs: 16 * 60_000,
  /** Nur für Prüfungen: Budget in Bytes statt anteil × Heapgrenze. */
  grenze: /** @type {number | null} */ (null),
};

/** Angerechnet (verdichtete Stücke und Sockel). */
let gesamt = 0;
/** Unverdichtet gehaltene Bytes direkt gebauter Antworten. */
let roh = 0;
/** @type {Map<string, number>} */
const jeRaum = new Map();
/** @type {Map<string, { zahl: number, bytes: number }>} */
const jeKonto = new Map();

const grenze = () => ANTWORTPUFFER.grenze ?? Math.round(v8.getHeapStatistics().heap_size_limit * ANTWORTPUFFER.anteil);
const raumBelegung = (raum) => jeRaum.get(raum) || 0;
const buchen = (raum, konto, n, zahl = 0) => {
  gesamt += n;
  const r = raumBelegung(raum) + n;
  if (r > 0) jeRaum.set(raum, r); else jeRaum.delete(raum);
  const k = jeKonto.get(konto) || { zahl: 0, bytes: 0 };
  k.zahl += zahl;
  k.bytes += n;
  if (k.zahl > 0) jeKonto.set(konto, k); else jeKonto.delete(konto);
};

/** Belegte Bytes offener Antworten (Prüfungen, Messung). */
export const offeneAntwortBytes = () => gesamt;
/** Unverdichtet gehaltene Bytes (Prüfungen, Messung). */
export const offeneRohBytes = () => roh;

function belegtFehler() {
  return Object.assign(new Error("Offene Antworten ausgelastet"), { code: LESEN_BELEGT, wartet: 5 + Math.floor(Math.random() * 6) });
}

/** Vor dem Bauen: Ist für dieses Konto in diesem Raum noch Platz? Sonst LESEN_BELEGT. */
export function antwortPlatzPruefen(raum, konto = raum) {
  const g = grenze(), k = jeKonto.get(konto), r = raumBelegung(raum);
  if (k && (k.zahl >= ANTWORTPUFFER.jeKonto || k.bytes >= g / 4)) throw belegtFehler();
  if (r === 0 ? gesamt >= g * (1 + ANTWORTPUFFER.reserve) : gesamt >= g || r >= g / 2) throw belegtFehler();
}

/** Eigener, knapper Puffer: Der von zlib zurückgegebene kann an einem größeren Block hängen. */
function packen(puffer) {
  const z = deflateRawSync(puffer, { level: 1 });
  const knapp = Buffer.allocUnsafeSlow(z.length);
  z.copy(knapp);
  return knapp;
}

/**
 * JSON.stringify(wert) als Strom (UTF-8), fertig gebaut vor der Rückgabe. Er hält `wert` nicht fest. Wirft LESEN_BELEGT,
 * wenn für diese Antwort kein Platz ist (dann ist nichts mehr belegt).
 * @param {any} wert @param {string} raum
 * @param {{ konto?: string, groesse?: number, stueckZeichen?: number, gebaut?: (bytes: number) => void }} [o]  `groesse`:
 *   Größe des Raums auf der Platte bzw. die erwartete Größe der Antwort; ohne Angabe wird immer verdichtet gebaut.
 *   `gebaut`: bekommt nach dem Bauen die Größe der Antwort in Bytes (nur die Zahl).
 * @returns {Promise<ReadableStream<Uint8Array>>}
 */
export async function jsonGepuffert(wert, raum, { konto = raum, groesse, stueckZeichen = 65536, gebaut } = {}) {
  let bytes = 0;
  let eigen = 0;
  let eigenRoh = 0;
  /** @type {Array<{ b: Buffer, dicht: boolean } | null>} */
  const stuecke = [];
  let i = 0;
  let offen = true;
  /** @type {any} */
  let uhr = null;
  /** @type {any} */
  let frist = null;
  const nehmen = (n) => { eigen += n; buchen(raum, konto, n); };
  const geben = (n) => { eigen -= n; buchen(raum, konto, -n); };
  const rohBuchen = (n) => { eigenRoh += n; roh += n; };
  const ende = () => {
    if (!offen) return;
    offen = false;
    clearTimeout(uhr);
    clearTimeout(frist);
    rohBuchen(-eigenRoh);
    buchen(raum, konto, -eigen, -1);
    eigen = 0;
    stuecke.length = 0;
  };
  /* Beim Bauen, mit dem eigenen Anteil eingerechnet: Zu viel ist es nur, wenn noch andere halten. */
  const pruefen = () => {
    const g = grenze(), r = raumBelegung(raum);
    const k = /** @type {{ zahl: number, bytes: number }} */ (jeKonto.get(konto));
    if (k.zahl > ANTWORTPUFFER.jeKonto || (k.zahl > 1 && k.bytes - eigen >= g / 4)) throw belegtFehler();
    if (r > eigen ? gesamt > g || r > g / 2 : gesamt > eigen && gesamt > g * (1 + ANTWORTPUFFER.reserve)) throw belegtFehler();
  };
  const verdichtetes = (puffer) => {
    const z = packen(puffer);
    stuecke.push({ b: z, dicht: true });
    nehmen(z.length);
    pruefen();
  };

  buchen(raum, konto, 0, 1);
  try {
    nehmen(ANTWORTPUFFER.sockel);
    pruefen();
    if (groesse !== undefined && groesse + roh <= ANTWORTPUFFER.direktBytes) {
      /* Ohne Unterbrechung, also prüft niemand dazwischen denselben freien Platz. */
      /* Ein Puffer in einem Zug, wie ohne diesen Weg; die Stücke sind Ausschnitte darin. */
      const alles = Buffer.from(JSON.stringify(wert), "utf8");
      for (let a = 0; a < alles.length; a += stueckZeichen) stuecke.push({ b: alles.subarray(a, a + stueckZeichen), dicht: false });
      rohBuchen(alles.length);
      bytes = alles.length;
    } else {
      /** @type {string[]} */
      let teile = [];
      let laenge = 0;
      const abschliessen = () => {
        if (!laenge) return;
        const puffer = Buffer.from(teile.join(""), "utf8");
        bytes += puffer.length;
        teile = [];
        laenge = 0;
        verdichtetes(puffer);
      };
      await inHaeppchen(jsonSchritte(wert, (s) => { teile.push(s); laenge += s.length; if (laenge >= stueckZeichen) abschliessen(); }));
      abschliessen();
    }
  } catch (e) { ende(); throw e; }
  if (gebaut) gebaut(bytes);

  /* Wer bis zur Schonfrist nicht alles abgeholt hat: den Rest verdichten, in Häppchen, und anrechnen. */
  const nachpacken = () => inHaeppchen((function* () {
    for (let j = i; offen && j < stuecke.length; j++) {
      const s = stuecke[j];
      if (s && !s.dicht) {
        const z = packen(s.b);
        rohBuchen(-s.b.length);
        stuecke[j] = { b: z, dicht: true };
        nehmen(z.length);
      }
      yield;
    }
  })());

  /** @type {ReadableStreamDefaultController<Uint8Array> | null} */
  let leitung = null;
  uhr = setTimeout(() => { ende(); leitung?.error(new Error("Antwort nicht abgeholt")); }, ANTWORTPUFFER.verfallMs);
  uhr.unref?.();
  if (eigenRoh) {
    frist = setTimeout(() => { nachpacken().catch((e) => { ende(); leitung?.error(e); }); }, ANTWORTPUFFER.schonfristMs);
    frist.unref?.();
  }
  return new ReadableStream({
    start(c) { leitung = c; },
    pull(c) {
      if (i >= stuecke.length) { ende(); c.close(); return; }
      const s = /** @type {{ b: Buffer, dicht: boolean }} */ (stuecke[i]);
      stuecke[i++] = null;
      if (s.dicht) {
        c.enqueue(inflateRawSync(s.b));
        geben(s.b.length);
      } else {
        /* Kopie: Ein Ausschnitt, der noch auf dem Weg ist, hielte sonst den ganzen Puffer fest. */
        c.enqueue(Buffer.from(s.b));
        rohBuchen(-s.b.length);
      }
    },
    cancel() { ende(); },
  }, { highWaterMark: 0 });
}
