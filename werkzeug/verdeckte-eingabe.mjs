/* ==========================================================================
   VERDECKTE EINGABE FÜR WERKZEUGE (W191 = F34, Betreiberentscheidung 2026-12-05 11:00)

   Fragt Geheimnisse (Verwalterschlüssel, Code des zweiten Faktors, Betreibercode) so ab, dass sie nie in einem Argument,
   einer URL, einer Umgebungsvariable, der Shell-Historie, einer Ausgabe oder einem Protokoll stehen:
   - am Terminal im Rohmodus ohne Echo; die Aufforderung geht auf stderr, die Eingabe erscheint nirgends;
   - ohne Terminal (Pipe aus dem Passwortmanager, Dateideskriptor `0<&3`) die ersten Zeilen von stdin, je Abfrage eine.
   Ergebnis sind Puffer (Buffer), keine Zeichenketten: Der Aufrufer wandelt sie erst im Moment des Gebrauchs um und
   überschreibt sie danach mit `ueberschreiben`. Eine JavaScript-Zeichenkette lässt sich nicht gezielt überschreiben;
   der Aufrufer hält deshalb so kurz wie möglich eine Referenz darauf (Grenze, docs/acc45/MODULPRUEFUNG-ABLAUF.md §3).
   ========================================================================== */

/** Puffer mit Nullen überschreiben (null/undefined werden übergangen). @param {...(Buffer|null|undefined)} puffer */
export function ueberschreiben(...puffer) {
  for (const p of puffer) if (p && typeof p.fill === "function") p.fill(0);
}

/** Puffer aus Bytes, ohne Zwischenzeichenkette. @param {number[]} bytes */
const alsPuffer = (bytes) => { const b = Buffer.from(bytes); bytes.fill(0); return b; };

/**
 * Am Terminal: eine Abfrage im Rohmodus. Enter beendet, Rücktaste löscht, Strg-C/Strg-D bricht ab (Fehler mit code 130).
 * @param {any} ein @param {{ write: (s: string) => any }} aus @param {string} frage @returns {Promise<Buffer>}
 */
function eineAmTerminal(ein, aus, frage) {
  return new Promise((fertig, abbruch) => {
    /** @type {number[]} */
    const bytes = [];
    aus.write(`${frage}: `);
    ein.setRawMode(true);
    ein.resume();
    const ende = () => { ein.setRawMode(false); ein.pause(); ein.removeListener("data", zeichen); aus.write("\n"); };
    /** @param {Buffer} puffer */
    const zeichen = (puffer) => {
      for (let i = 0; i < puffer.length; i++) {
        const b = puffer[i];
        if (b === 0x0d || b === 0x0a) { puffer.fill(0); ende(); return fertig(alsPuffer(bytes)); }
        if (b === 0x03 || b === 0x04) {
          puffer.fill(0); bytes.fill(0); ende();
          return abbruch(Object.assign(new Error("Eingabe abgebrochen"), { code: 130 }));
        }
        if (b === 0x7f || b === 0x08) { if (bytes.length) { bytes[bytes.length - 1] = 0; bytes.pop(); } continue; }
        if (b >= 0x20) bytes.push(b);
      }
      puffer.fill(0);
    };
    ein.on("data", zeichen);
  });
}

/**
 * Ohne Terminal: alles von stdin lesen und in Zeilen teilen (\n bzw. \r\n). Der Lesepuffer wird danach überschrieben.
 * @param {any} ein @param {number} anzahl @returns {Promise<Buffer[]>}
 */
async function zeilenVonStdin(ein, anzahl) {
  /** @type {Buffer[]} */
  const teile = [];
  for await (const t of ein) teile.push(Buffer.isBuffer(t) ? t : Buffer.from(String(t)));
  const alles = Buffer.concat(teile);
  ueberschreiben(...teile);
  /** @type {Buffer[]} */
  const aus = [];
  let start = 0;
  for (let i = 0; i <= alles.length && aus.length < anzahl; i++) {
    if (i === alles.length || alles[i] === 0x0a) {
      let ende = i;
      if (ende > start && alles[ende - 1] === 0x0d) ende--;
      aus.push(Buffer.from(alles.subarray(start, ende)));
      start = i + 1;
      if (i === alles.length) break;
    }
  }
  ueberschreiben(alles);
  while (aus.length < anzahl) aus.push(Buffer.alloc(0));
  return aus;
}

/**
 * Fragt nacheinander `fragen` verdeckt ab. Am Terminal je Frage eine Eingabe ohne Echo, sonst je Frage eine Zeile von stdin.
 * @param {string[]} fragen
 * @param {{ ein?: any, aus?: { write: (s: string) => any } }} [o]
 * @returns {Promise<Buffer[]>} je Frage ein Puffer (leer, wenn nichts kam) — nach Gebrauch `ueberschreiben`
 */
export async function verdecktLesen(fragen, { ein = process.stdin, aus = process.stderr } = {}) {
  if (!ein.isTTY) return zeilenVonStdin(ein, fragen.length);
  /** @type {Buffer[]} */
  const werte = [];
  try {
    for (const f of fragen) werte.push(await eineAmTerminal(ein, aus, f));
  } catch (e) { ueberschreiben(...werte); throw e; }
  return werte;
}
