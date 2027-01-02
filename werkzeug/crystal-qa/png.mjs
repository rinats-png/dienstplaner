/* Crystal-QA: PNG lesen/schreiben und Pixelvergleich ohne fremde Bibliothek (node:zlib). Chromium-Bilder: 8 Bit, RGB oder RGBA, ohne Zeilensprung.
   Der Vergleich folgt dem Verfahren von pixelmatch (YIQ-Farbabstand, Schwelle 0..1, 35215 = größter YIQ-Abstand). */
import { inflateSync, deflateSync, crc32 } from "node:zlib";

const SIGNATUR = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** PNG -> { breite, hoehe, daten } (RGBA, 4 Byte je Pixel). */
export function pngLesen(puffer) {
  if (puffer.length < 8 || !puffer.subarray(0, 8).equals(SIGNATUR)) throw new Error("kein PNG");
  let pos = 8, kopf = null, palette = null; const idat = [];
  while (pos + 8 <= puffer.length) {
    const laenge = puffer.readUInt32BE(pos), art = puffer.toString("latin1", pos + 4, pos + 8);
    const inhalt = puffer.subarray(pos + 8, pos + 8 + laenge);
    if (art === "IHDR") kopf = { breite: inhalt.readUInt32BE(0), hoehe: inhalt.readUInt32BE(4), tiefe: inhalt[8], farbart: inhalt[9], zeilensprung: inhalt[12] };
    else if (art === "PLTE") palette = inhalt;
    else if (art === "IDAT") idat.push(inhalt);
    else if (art === "IEND") break;
    pos += 12 + laenge;
  }
  if (!kopf) throw new Error("PNG ohne IHDR");
  if (kopf.tiefe !== 8 || kopf.zeilensprung !== 0 || ![2, 3, 6].includes(kopf.farbart)) throw new Error(`PNG-Form nicht unterstützt (Tiefe ${kopf.tiefe}, Farbart ${kopf.farbart}, Zeilensprung ${kopf.zeilensprung})`);
  const kanaele = kopf.farbart === 6 ? 4 : kopf.farbart === 2 ? 3 : 1;
  const roh = inflateSync(Buffer.concat(idat));
  const zeile = kopf.breite * kanaele;
  if (roh.length < (zeile + 1) * kopf.hoehe) throw new Error("PNG-Daten zu kurz");
  const bild = Buffer.alloc(zeile * kopf.hoehe);
  for (let y = 0; y < kopf.hoehe; y++) {
    const filter = roh[y * (zeile + 1)], von = y * (zeile + 1) + 1, nach = y * zeile;
    for (let x = 0; x < zeile; x++) {
      const a = x >= kanaele ? bild[nach + x - kanaele] : 0;
      const b = y > 0 ? bild[nach - zeile + x] : 0;
      const c = x >= kanaele && y > 0 ? bild[nach - zeile + x - kanaele] : 0;
      let v = roh[von + x];
      if (filter === 1) v += a; else if (filter === 2) v += b; else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      else if (filter !== 0) throw new Error("PNG-Filter unbekannt");
      bild[nach + x] = v & 255;
    }
  }
  const daten = Buffer.alloc(kopf.breite * kopf.hoehe * 4);
  for (let i = 0, n = kopf.breite * kopf.hoehe; i < n; i++) {
    if (kanaele === 4) { bild.copy(daten, i * 4, i * 4, i * 4 + 4); }
    else if (kanaele === 3) { bild.copy(daten, i * 4, i * 3, i * 3 + 3); daten[i * 4 + 3] = 255; }
    else { const k = bild[i] * 3; daten[i * 4] = palette[k]; daten[i * 4 + 1] = palette[k + 1]; daten[i * 4 + 2] = palette[k + 2]; daten[i * 4 + 3] = 255; }
  }
  return { breite: kopf.breite, hoehe: kopf.hoehe, daten };
}

function block(art, inhalt) {
  const kopf = Buffer.alloc(8); kopf.writeUInt32BE(inhalt.length, 0); kopf.write(art, 4, "latin1");
  const ende = Buffer.alloc(4); ende.writeUInt32BE(crc32(Buffer.concat([kopf.subarray(4), inhalt])) >>> 0, 0);
  return Buffer.concat([kopf, inhalt, ende]);
}

/** { breite, hoehe, daten (RGBA) } -> PNG-Puffer. */
export function pngSchreiben({ breite, hoehe, daten }) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(breite, 0); ihdr.writeUInt32BE(hoehe, 4); ihdr[8] = 8; ihdr[9] = 6;
  const zeile = breite * 4, roh = Buffer.alloc((zeile + 1) * hoehe);
  for (let y = 0; y < hoehe; y++) daten.copy(roh, y * (zeile + 1) + 1, y * zeile, (y + 1) * zeile);
  return Buffer.concat([SIGNATUR, block("IHDR", ihdr), block("IDAT", deflateSync(roh, { level: 6 })), block("IEND", Buffer.alloc(0))]);
}

const MAX_DELTA = 35215;
function mischen(c, a) { return 255 + (c - 255) * a; }   // gegen Weiß mischen (Alpha)
function delta(a, i, b, j, nurHelligkeit = false) {
  let r1 = a[i], g1 = a[i + 1], b1 = a[i + 2]; const a1 = a[i + 3];
  let r2 = b[j], g2 = b[j + 1], b2 = b[j + 2]; const a2 = b[j + 3];
  if (a1 === a2 && r1 === r2 && g1 === g2 && b1 === b2) return 0;
  if (a1 < 255) { const f = a1 / 255; r1 = mischen(r1, f); g1 = mischen(g1, f); b1 = mischen(b1, f); }
  if (a2 < 255) { const f = a2 / 255; r2 = mischen(r2, f); g2 = mischen(g2, f); b2 = mischen(b2, f); }
  const y = r1 * 0.29889531 + g1 * 0.58662247 + b1 * 0.11448223 - (r2 * 0.29889531 + g2 * 0.58662247 + b2 * 0.11448223);
  if (nurHelligkeit) return y;
  const iq = r1 * 0.59597799 - g1 * 0.2741761 - b1 * 0.32180189 - (r2 * 0.59597799 - g2 * 0.2741761 - b2 * 0.32180189);
  const q = r1 * 0.21147017 - g1 * 0.52261711 + b1 * 0.31114694 - (r2 * 0.21147017 - g2 * 0.52261711 + b2 * 0.31114694);
  return 0.5053 * y * y + 0.299 * iq * iq + 0.1957 * q * q;
}

/**
 * Pixelvergleich zweier Bilder (RGBA). Verschiedene Maße: Beide werden auf die größere Fläche gelegt (links oben); Fläche, die nur
 * eines der Bilder hat, zählt als abweichend. Rückgabe: Kennzahl in Prozent (abweichende Pixel / Gesamtfläche), Anzahl, Differenzbild
 * (abweichend = rot, übereinstimmend = abgeblendetes Referenzbild, nur einseitige Fläche = gelb).
 * @param {{breite:number,hoehe:number,daten:Buffer}} a Referenz
 * @param {{breite:number,hoehe:number,daten:Buffer}} b Implementierung
 * @param {{schwelle?:number}} [opt] schwelle 0..1 (Vorgabe 0,1 wie pixelmatch): 0 = jede Abweichung zählt
 */
export function bilderVergleichen(a, b, { schwelle = 0.1 } = {}) {
  const breite = Math.max(a.breite, b.breite), hoehe = Math.max(a.hoehe, b.hoehe);
  const grenze = MAX_DELTA * schwelle * schwelle;
  const aus = Buffer.alloc(breite * hoehe * 4);
  let abweichend = 0, einseitig = 0;
  for (let y = 0; y < hoehe; y++) for (let x = 0; x < breite; x++) {
    const o = (y * breite + x) * 4;
    const inA = x < a.breite && y < a.hoehe, inB = x < b.breite && y < b.hoehe;
    if (!inA || !inB) {
      aus[o] = 255; aus[o + 1] = 214; aus[o + 2] = 0; aus[o + 3] = 255; abweichend++; einseitig++; continue;
    }
    const ia = (y * a.breite + x) * 4, ib = (y * b.breite + x) * 4;
    const d = delta(a.daten, ia, b.daten, ib);
    if (d > grenze || (schwelle === 0 && d > 0)) {
      aus[o] = 255; aus[o + 1] = 0; aus[o + 2] = 0; aus[o + 3] = 255; abweichend++;
    } else {
      const grau = 255 + (a.daten[ia] * 0.299 + a.daten[ia + 1] * 0.587 + a.daten[ia + 2] * 0.114 - 255) * 0.15;
      aus[o] = aus[o + 1] = aus[o + 2] = grau; aus[o + 3] = 255;
    }
  }
  const flaeche = breite * hoehe;
  return { breite, hoehe, abweichend, einseitig, prozent: flaeche ? (abweichend / flaeche) * 100 : 0,
    gleicheMasse: a.breite === b.breite && a.hoehe === b.hoehe, diff: { breite, hoehe, daten: aus } };
}
