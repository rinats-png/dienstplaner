/* ==========================================================================
   CRYSTAL-R7 (V3 § 15) — Automatisierte Vergleichsmessung & PNG-Mini-Encoder

   Reine, browserfreie Funktionen (0 neue Abhängigkeiten; nutzt bestehenden
   PNG-Decoder/Metriken aus werkzeug/crystal15-materialprobe.mjs):
   - SSIM über vergleichbare Bildbereiche
   - Pixelabweichung (%) + MAE RGB + Farbabstand (ΔRGB-Euklid) + Konturabstand
   - Bounding-Box-/Überlagerungsprüfung
   - Verfügbare Arbeitsfläche (%)
   - Sichtbare Monatsplan-Schichtzeilen @ 1440×900
   - Sichtbarkeit Tagesbesetzung vor Scroll @ 390×844
   - Reiner Node-zlib-PNG-Encoder für synthetische Dry-Runs/Tests
   ========================================================================== */
import { deflateSync } from "node:zlib";
import { kantenEnergie, maeRgb, ssimProxy } from "../crystal15-materialprobe.mjs";

const runde = (v, n = 4) => Number(v.toFixed(n));

/* ── Reiner Node-zlib-PNG-Encoder (8-Bit RGBA, Filter 0) ────────────────── */

const CRC_TAB = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TAB[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TAB[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(typ, daten) {
  const typBuf = Buffer.from(typ, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(daten.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typBuf, daten])), 0);
  return Buffer.concat([len, typBuf, daten, crc]);
}

/** Erzeugt einen gültigen 8-Bit-RGBA-PNG-Buffer aus einer Pixel-Funktion `(x, y) => [r, g, b, a]`. */
export function baueTestPngBuffer(breite, hoehe, pixelFn) {
  const roh = Buffer.alloc(hoehe * (1 + breite * 4));
  for (let y = 0; y < hoehe; y++) {
    const rowOff = y * (1 + breite * 4);
    roh[rowOff] = 0; // Filter: None
    for (let x = 0; x < breite; x++) {
      const [r, g, b, a = 255] = pixelFn(x, y);
      const off = rowOff + 1 + x * 4;
      roh[off] = r & 255;
      roh[off + 1] = g & 255;
      roh[off + 2] = b & 255;
      roh[off + 3] = a & 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(breite, 0);
  ihdr.writeUInt32BE(hoehe, 4);
  ihdr[8] = 8; // Bit-Tiefe
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([sig, pngChunk("IHDR", ihdr), pngChunk("IDAT", deflateSync(roh)), pngChunk("IEND", Buffer.alloc(0))]);
}

/* ── Bildvergleich (§ 15) ───────────────────────────────────────────────── */

/** Prozentualer Anteil Pixel mit Abweichung > `schwelle` in mindestens einem RGB-Kanal. */
export function pixelAbweichungPct(imgA, imgB, rect, schwelle = 2) {
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(imgA.breite, imgB.breite, Math.floor(rect.x + rect.w));
  const y1 = Math.min(imgA.hoehe, imgB.hoehe, Math.floor(rect.y + rect.h));
  let diff = 0;
  let total = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const iA = (y * imgA.breite + x) * 4;
      const iB = (y * imgB.breite + x) * 4;
      if (
        Math.abs(imgA.daten[iA] - imgB.daten[iB]) > schwelle
        || Math.abs(imgA.daten[iA + 1] - imgB.daten[iB + 1]) > schwelle
        || Math.abs(imgA.daten[iA + 2] - imgB.daten[iB + 2]) > schwelle
      ) diff++;
      total++;
    }
  }
  return total ? (diff / total) * 100 : 0;
}

/** Mittlerer euklidischer RGB-Farbabstand (0..441.67). */
export function farbAbstand(imgA, imgB, rect) {
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(imgA.breite, imgB.breite, Math.floor(rect.x + rect.w));
  const y1 = Math.min(imgA.hoehe, imgB.hoehe, Math.floor(rect.y + rect.h));
  let sum = 0;
  let total = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const iA = (y * imgA.breite + x) * 4;
      const iB = (y * imgB.breite + x) * 4;
      const dr = imgA.daten[iA] - imgB.daten[iB];
      const dg = imgA.daten[iA + 1] - imgB.daten[iB + 1];
      const db = imgA.daten[iA + 2] - imgB.daten[iB + 2];
      sum += Math.sqrt(dr * dr + dg * dg + db * db);
      total++;
    }
  }
  return total ? sum / total : 0;
}

/** Vergleicht zwei Bilder über eine oder mehrere benannte Regionen (SSIM, MAE, Pixel-%, Kontur, Farbe). */
export function vergleicheBilder(imgA, imgB, regionen = null, schwelle = 2) {
  const liste = regionen && regionen.length
    ? regionen
    : [{ name: "gesamt", x: 0, y: 0, w: Math.min(imgA.breite, imgB.breite), h: Math.min(imgA.hoehe, imgB.hoehe) }];
  const ergebnisse = {};
  for (const r of liste) {
    const kA = kantenEnergie(imgA, r);
    const kB = kantenEnergie(imgB, r);
    ergebnisse[r.name] = {
      ssim: runde(ssimProxy(imgA, imgB, r), 4),
      maeRgb: runde(maeRgb(imgA, imgB, r), 2),
      pixelAbwPct: runde(pixelAbweichungPct(imgA, imgB, r, schwelle), 2),
      farbAbstandRgb: runde(farbAbstand(imgA, imgB, r), 2),
      konturAbstand: runde(Math.abs(kA - kB), 2),
      kantenA: runde(kA, 2),
      kantenB: runde(kB, 2),
    };
  }
  return ergebnisse;
}

/* ── Geometrie- & Layout-Messungen (§ 15) ───────────────────────────────── */

/** Prüft ob zwei Bounding-Boxen in einer Eltern-Kind-Beziehung stehen (kein Geschwister-Konflikt). */
function sindVerschachtelt(a, b) {
  if (a.elPfad && b.elPfad) {
    return a.elPfad.startsWith(`${b.elPfad}/`) || b.elPfad.startsWith(`${a.elPfad}/`);
  }
  if (Array.isArray(a.vorfahren) && a.vorfahren.includes(b.id)) return true;
  if (Array.isArray(b.vorfahren) && b.vorfahren.includes(a.id)) return true;
  return false;
}

/** Prüft ob Box `innen` vollständig innerhalb von `aussen` liegt. */
function istEnthaltenIn(innen, aussen, toleranzPx = 1) {
  return (
    innen.x >= aussen.x - toleranzPx
    && innen.y >= aussen.y - toleranzPx
    && innen.x + innen.w <= aussen.x + aussen.w + toleranzPx
    && innen.y + innen.h <= aussen.y + aussen.h + toleranzPx
  );
}

/**
 * Prüft Bounding-Boxes auf echte Geschwister-Überlagerungen (> `toleranzPx`).
 * Eltern-Kind-Verschachtelungen (über `vorfahren`/`elPfad`, optional `ignoriereEnthalten`)
 * werden ignoriert, sodass verschachtelte `.karte`-Container keine Fehlalarme erzeugen.
 */
export function pruefeBoundingBoxUeberlagerung(boxen = [], toleranzPx = 1, { ignoriereEnthalten = false } = {}) {
  const konflikte = [];
  for (let i = 0; i < boxen.length; i++) {
    for (let j = i + 1; j < boxen.length; j++) {
      const a = boxen[i];
      const b = boxen[j];
      if (sindVerschachtelt(a, b)) continue;
      if (ignoriereEnthalten && (istEnthaltenIn(a, b, toleranzPx) || istEnthaltenIn(b, a, toleranzPx))) continue;
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox > toleranzPx && oy > toleranzPx) {
        konflikte.push({ a: a.id, b: b.id, breitePx: runde(ox, 1), hoehePx: runde(oy, 1), flaechePx2: runde(ox * oy, 1) });
      }
    }
  }
  return konflikte;
}

/** Berechnet die tatsächlich verfügbare Arbeitsfläche abzüglich fixierter Chrom-Boxen (Seitenleiste, Kopf, Fuß). */
export function berechneArbeitsflaeche(viewport, chromBoxen = []) {
  const gesamt = viewport.width * viewport.height;
  let seite = 0;
  let kopf = 0;
  let fuss = 0;
  for (const b of chromBoxen) {
    if (b.art === "seite") seite = Math.max(seite, b.w);
    else if (b.art === "kopf") kopf = Math.max(kopf, b.h);
    else if (b.art === "fuss") fuss = Math.max(fuss, b.h);
  }
  const nutzBreite = Math.max(0, viewport.width - seite);
  const nutzHoehe = Math.max(0, viewport.height - kopf - fuss);
  const nutzFlaeche = nutzBreite * nutzHoehe;
  return {
    viewportPx2: gesamt,
    arbeitsflaechePx2: nutzFlaeche,
    anteilPct: gesamt ? runde((nutzFlaeche / gesamt) * 100, 2) : 0,
    abzugPx: { seite, kopf, fuss },
  };
}

/** Zählt vollständig und teilweise sichtbare Monatsplan-Schichtzeilen im Viewport (z. B. 1440×900). */
export function monatsplanKennzahlen({ zeilenBoxen = [], viewportHeight = 900, kopfEndeY = 0 } = {}) {
  let vollstaendig = 0;
  let teilweise = 0;
  for (const z of zeilenBoxen) {
    const oben = z.y;
    const unten = z.y + z.h;
    if (oben >= kopfEndeY && unten <= viewportHeight) vollstaendig++;
    else if (unten > kopfEndeY && oben < viewportHeight) teilweise++;
  }
  return { gesamt: zeilenBoxen.length, vollstaendigSichtbar: vollstaendig, teilweiseSichtbar: teilweise };
}

/** Prüft, ob die Tagesbesetzung bei 390×844 vor dem Scrollen sichtbar ist. */
export function mobilSichtbarkeitVorScroll({ tagesbesetzungBox, viewportHeight = 844 } = {}) {
  if (!tagesbesetzungBox) return { status: "nicht-vorhanden", sichtbarPct: 0 };
  const oben = Math.max(0, tagesbesetzungBox.y);
  const unten = Math.min(viewportHeight, tagesbesetzungBox.y + tagesbesetzungBox.h);
  const sichtbarH = Math.max(0, unten - oben);
  const pct = tagesbesetzungBox.h > 0 ? runde((sichtbarH / tagesbesetzungBox.h) * 100, 1) : 0;
  return {
    status: pct >= 99 ? "vollstaendig" : pct > 0 ? "teilweise" : "nicht-sichtbar",
    sichtbarPct: pct,
  };
}
