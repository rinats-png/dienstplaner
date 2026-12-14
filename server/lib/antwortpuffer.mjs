/* ==========================================================================
   OFFENE ANTWORTEN BEGRENZEN (je Prozess)

   Die Antwort auf das Lesen des Bestands liegt im Speicher, bis die Gegenstelle
   sie abgeholt hat — bei großen Betrieben über hundert Megabyte, außerhalb des
   Heaps und damit unsichtbar für die Lesegrenze. Wenige langsame Abrufe
   beendeten so den Prozess.

   Darum liegt eine große Antwort hier:
   - VERDICHTET, in Stücken; entpackt wird ein Stück erst, wenn die Gegenstelle
     es annehmen kann. Die gesendeten Bytes sind dieselben wie ohne.
   - ANGERECHNET auf ein Budget aus der Heapgrenze, bis das Stück gesendet ist
     oder der Abruf endet. Ist es belegt, kommt die Absage LESEN_BELEGT (503 mit
     Retry-After); laufende Abrufe werden dafür nie abgebrochen.
   - Eine Antwort allein läuft immer, wie in der Lesegrenze. Ein Raum belegt
     höchstens die Hälfte, solange er mehr als eine Antwort offen hat.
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
  /** Anteil der Heapgrenze, den offene Antworten belegen dürfen (bei 512 MiB rund 65 MB). */
  anteil: 0.25,
  /** Feste Anrechnung je offener Antwort (Sendepuffer, gerade entpacktes Stück). */
  sockel: 256 * 1024,
  /** Rückfall, falls niemand die Antwort je abholt oder abbricht — länger als die Höchstdauer des Sendens. */
  verfallMs: 16 * 60_000,
  /** Nur für Prüfungen: Budget in Bytes statt anteil × Heapgrenze. */
  grenze: /** @type {number | null} */ (null),
};

let gesamt = 0;
/** @type {Map<string, number>} */
const jeRaum = new Map();

const grenze = () => ANTWORTPUFFER.grenze ?? Math.round(v8.getHeapStatistics().heap_size_limit * ANTWORTPUFFER.anteil);
const raumBelegung = (raum) => jeRaum.get(raum) || 0;
const buchen = (raum, n) => {
  gesamt += n;
  const r = raumBelegung(raum) + n;
  if (r > 0) jeRaum.set(raum, r); else jeRaum.delete(raum);
};

/** Belegte Bytes offener Antworten (Prüfungen, Messung). */
export const offeneAntwortBytes = () => gesamt;

function belegtFehler() {
  return Object.assign(new Error("Offene Antworten ausgelastet"), { code: LESEN_BELEGT, wartet: 5 + Math.floor(Math.random() * 6) });
}

/** Vor dem Bauen: Ist für diesen Raum noch Platz? Sonst LESEN_BELEGT. */
export function antwortPlatzPruefen(raum) {
  if (gesamt === 0) return;
  const g = grenze();
  if (gesamt >= g || raumBelegung(raum) >= g / 2) throw belegtFehler();
}

/**
 * JSON.stringify(wert) als Strom (UTF-8), fertig gebaut vor der Rückgabe und verdichtet gehalten. Er hält `wert` nicht
 * fest. Wirft LESEN_BELEGT, wenn das Budget beim Bauen nicht reicht (dann ist nichts mehr belegt).
 * @param {any} wert @param {string} raum @param {{ stueckZeichen?: number }} [o]
 * @returns {Promise<ReadableStream<Uint8Array>>}
 */
export async function jsonGepuffert(wert, raum, { stueckZeichen = 65536 } = {}) {
  let eigen = 0;
  /** @type {Array<Uint8Array | null>} */
  const stuecke = [];
  /** @type {string[]} */
  let teile = [];
  let laenge = 0;
  let offen = true;
  /** @type {any} */
  let uhr = null;
  const nehmen = (n) => { eigen += n; buchen(raum, n); };
  const geben = (n) => { eigen -= n; buchen(raum, -n); };
  const ende = () => {
    if (!offen) return;
    offen = false;
    clearTimeout(uhr);
    geben(eigen);
    stuecke.length = 0;
  };
  /* Zu viel ist es nur, wenn noch andere halten — eine allein läuft immer. */
  const pruefen = () => {
    const g = grenze(), r = raumBelegung(raum);
    if ((gesamt > g && gesamt > eigen) || (r > g / 2 && r > eigen)) throw belegtFehler();
  };
  const abschliessen = () => {
    if (!laenge) return;
    const z = deflateRawSync(Buffer.from(teile.join(""), "utf8"), { level: 1 });
    teile = [];
    laenge = 0;
    /* Eigener, knapper Puffer: Der von zlib zurückgegebene kann an einem größeren Block hängen. */
    const knapp = Buffer.allocUnsafeSlow(z.length);
    z.copy(knapp);
    stuecke.push(knapp);
    nehmen(knapp.length);
    pruefen();
  };
  try {
    nehmen(ANTWORTPUFFER.sockel);
    pruefen();
    await inHaeppchen(jsonSchritte(wert, (s) => { teile.push(s); laenge += s.length; if (laenge >= stueckZeichen) abschliessen(); }));
    abschliessen();
  } catch (e) { ende(); throw e; }

  let i = 0;
  /** @type {ReadableStreamDefaultController<Uint8Array> | null} */
  let leitung = null;
  uhr = setTimeout(() => { ende(); leitung?.error(new Error("Antwort nicht abgeholt")); }, ANTWORTPUFFER.verfallMs);
  uhr.unref?.();
  return new ReadableStream({
    start(c) { leitung = c; },
    pull(c) {
      if (i >= stuecke.length) { ende(); c.close(); return; }
      const z = /** @type {Uint8Array} */ (stuecke[i]);
      stuecke[i++] = null;
      c.enqueue(inflateRawSync(z));
      geben(z.length);
    },
    cancel() { ende(); },
  }, { highWaterMark: 0 });
}
