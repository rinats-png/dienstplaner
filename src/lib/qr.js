/* ==========================================================================
   QR-Code im Browser erzeugen (Geführte 2FA-Einrichtung, Nr. 47)

   Der Einrichtungsschlüssel für die Authenticator-App steckt in der
   otpauth-Adresse. Damit er den Rechner nie verlässt, entsteht der QR-Code
   hier, im Browser — kein Dienst im Netz, keine Bibliothek, keine Abhängigkeit.

   Umfang (bewusst klein): Bytemodus (UTF-8), Fehlerkorrektur M, ersatzweise L,
   Version 1 bis 10 (bis 213 Byte bei M, 271 bei L). Passt der Text nicht,
   liefert `qrMatrix` null; die Oberfläche zeigt dann nur den Schlüssel zum
   Abtippen. Aufbau nach ISO/IEC 18004 (Blockaufteilung, Reed-Solomon über
   GF(256) mit 0x11D, Maskenwahl nach den vier Strafregeln).

   Nichts hier schreibt, protokolliert oder speichert den Text.
   ========================================================================== */

/** Blöcke je Version und Stufe: [Anzahl, Gesamtwörter je Block, Datenwörter je Block, (Anzahl, Gesamt, Daten)…]. */
const BLOECKE = {
  L: [null, [1, 26, 19], [1, 44, 34], [1, 70, 55], [1, 100, 80], [1, 134, 108], [2, 86, 68], [2, 98, 78], [2, 121, 97],
    [2, 146, 116], [2, 86, 68, 2, 87, 69]],
  M: [null, [1, 26, 16], [1, 44, 28], [1, 70, 44], [2, 50, 32], [2, 67, 43], [4, 43, 27], [4, 49, 31],
    [2, 60, 38, 2, 61, 39], [3, 58, 36, 2, 59, 37], [4, 69, 43, 1, 70, 44]],
};
/** Formatbits der Stufe (Spezifikation: L = 01, M = 00). */
const STUFE_BITS = { L: 1, M: 0 };
/** Mittelpunkte der Ausrichtungsmuster je Version (leer bei Version 1). */
const AUSRICHTUNG = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

/* GF(256), Polynom x^8+x^4+x^3+x^2+1. */
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x; LOG[x] = i;
  x <<= 1; if (x & 0x100) x ^= 0x11d;
}
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const mal = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

/** Erzeugerpolynom vom Grad n (höchster Koeffizient zuerst, ohne führende 1). */
function erzeuger(n) {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const neu = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) {
      neu[j] ^= g[j];
      neu[j + 1] ^= mal(g[j], EXP[i]);
    }
    g = neu;
  }
  return g.slice(1);
}

/** Fehlerkorrekturwörter (Rest der Division durch das Erzeugerpolynom). */
function fehlerkorrektur(daten, n) {
  const g = erzeuger(n);
  const rest = new Array(n).fill(0);
  for (const d of daten) {
    const f = d ^ rest.shift();
    rest.push(0);
    if (f !== 0) for (let i = 0; i < n; i++) rest[i] ^= mal(g[i], f);
  }
  return rest;
}

/** Aufteilung einer Version/Stufe in Blöcke: [{ daten, gesamt }, …]. */
function bloecke(v, stufe) {
  const t = BLOECKE[stufe][v];
  const aus = [];
  for (let i = 0; i < t.length; i += 3) for (let k = 0; k < t[i]; k++) aus.push({ gesamt: t[i + 1], daten: t[i + 2] });
  return aus;
}
const datenWoerter = (v, stufe) => bloecke(v, stufe).reduce((s, b) => s + b.daten, 0);

/** Kleinste Version (1 bis 10), in der die Bytes passen; sonst null. */
function version(laenge, stufe) {
  for (let v = 1; v <= 10; v++) {
    const bits = 4 + (v < 10 ? 8 : 16) + 8 * laenge;
    if (bits <= datenWoerter(v, stufe) * 8) return v;
  }
  return null;
}

/** Datenwörter (Moduskennung, Länge, Bytes, Abschluss, Füllbytes), danach je Block mit Fehlerkorrektur verschränkt. */
function codewoerter(bytes, v, stufe) {
  const bits = [];
  const put = (wert, n) => { for (let i = n - 1; i >= 0; i--) bits.push((wert >>> i) & 1); };
  put(0b0100, 4);
  put(bytes.length, v < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  const gesamtBits = datenWoerter(v, stufe) * 8;
  for (let i = 0; i < 4 && bits.length < gesamtBits; i++) bits.push(0);
  while (bits.length % 8) bits.push(0);
  const woerter = [];
  for (let i = 0; i < bits.length; i += 8) woerter.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let f = 0xec; woerter.length < gesamtBits / 8; f = f === 0xec ? 0x11 : 0xec) woerter.push(f);

  const teile = [];
  const korrektur = [];
  let pos = 0;
  for (const b of bloecke(v, stufe)) {
    const d = woerter.slice(pos, pos + b.daten); pos += b.daten;
    teile.push(d);
    korrektur.push(fehlerkorrektur(d, b.gesamt - b.daten));
  }
  const aus = [];
  const maxDaten = Math.max(...teile.map((t) => t.length));
  for (let i = 0; i < maxDaten; i++) for (const t of teile) if (i < t.length) aus.push(t[i]);
  for (let i = 0; i < korrektur[0].length; i++) for (const k of korrektur) aus.push(k[i]);
  return aus;
}

/** BCH-Rest für Formatbits (15,5) und Versionsbits (18,6). */
function bch(wert, erzeugerPoly, grad) {
  const stellen = (x) => 32 - Math.clz32(x);
  let r = wert << grad;
  while (stellen(r) >= stellen(erzeugerPoly)) r ^= erzeugerPoly << (stellen(r) - stellen(erzeugerPoly));
  return (wert << grad) | r;
}
const formatBits = (stufe, maske) => bch((STUFE_BITS[stufe] << 3) | maske, 0x537, 10) ^ 0x5412;
const versionsBits = (v) => bch(v, 0x1f25, 12);

const MASKEN = [
  (i, j) => (i + j) % 2 === 0,
  (i) => i % 2 === 0,
  (i, j) => j % 3 === 0,
  (i, j) => (i + j) % 3 === 0,
  (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0,
  (i, j) => ((i * j) % 2) + ((i * j) % 3) === 0,
  (i, j) => (((i * j) % 2) + ((i * j) % 3)) % 2 === 0,
  (i, j) => ((((i + j) % 2) + ((i * j) % 3)) % 2) === 0,
];

/** Leeres Gitter mit Funktionsmustern; `fest` merkt die Module, die keine Daten tragen. */
function grundmuster(v) {
  const n = 17 + 4 * v;
  const m = Array.from({ length: n }, () => new Array(n).fill(false));
  const fest = Array.from({ length: n }, () => new Array(n).fill(false));
  const setze = (z, s, dunkel) => { m[z][s] = dunkel; fest[z][s] = true; };
  const sucher = (z0, s0) => {
    for (let z = -1; z <= 7; z++) for (let s = -1; s <= 7; s++) {
      const zz = z0 + z, ss = s0 + s;
      if (zz < 0 || zz >= n || ss < 0 || ss >= n) continue;
      const dunkel = z >= 0 && z <= 6 && s >= 0 && s <= 6 && (z === 0 || z === 6 || s === 0 || s === 6 || (z >= 2 && z <= 4 && s >= 2 && s <= 4));
      setze(zz, ss, dunkel);
    }
  };
  sucher(0, 0); sucher(0, n - 7); sucher(n - 7, 0);
  for (let i = 8; i < n - 8; i++) { setze(6, i, i % 2 === 0); setze(i, 6, i % 2 === 0); }
  const mitte = AUSRICHTUNG[v];
  const letzte = mitte[mitte.length - 1];
  for (const z of mitte) for (const s of mitte) {
    if ((z === 6 && s === 6) || (z === 6 && s === letzte) || (z === letzte && s === 6)) continue;   // liegt auf einem Suchmuster
    for (let dz = -2; dz <= 2; dz++) for (let ds = -2; ds <= 2; ds++)
      setze(z + dz, s + ds, Math.max(Math.abs(dz), Math.abs(ds)) !== 1);
  }
  // Formatbereiche und das feste dunkle Modul reservieren, Versionsbereiche (ab 7) ebenso.
  for (let i = 0; i < 9; i++) { fest[8][i] = true; fest[i][8] = true; }
  for (let i = 0; i < 8; i++) { fest[8][n - 1 - i] = true; fest[n - 1 - i][8] = true; }
  setze(n - 8, 8, true);
  if (v >= 7) for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) { fest[i][n - 11 + j] = true; fest[n - 11 + j][i] = true; }
  return { m, fest, n };
}

/** Datenbits in der Zickzackfolge von rechts unten setzen (Spalte 6 wird übersprungen). */
function datenSetzen(g, woerter) {
  const { m, fest, n } = g;
  const bits = [];
  for (const w of woerter) for (let i = 7; i >= 0; i--) bits.push((w >> i) & 1);
  let k = 0, richtung = -1, z = n - 1;
  for (let s = n - 1; s > 0; s -= 2) {
    if (s === 6) s--;
    for (;;) {
      for (let c = 0; c < 2; c++) if (!fest[z][s - c]) m[z][s - c] = k < bits.length ? bits[k++] === 1 : false;
      z += richtung;
      if (z < 0 || z >= n) { z -= richtung; richtung = -richtung; break; }
    }
  }
}

/** Format- und Versionsmodule schreiben. */
function infoSchreiben(m, n, v, stufe, maske) {
  const f = formatBits(stufe, maske);
  for (let i = 0; i < 15; i++) {
    const d = ((f >> i) & 1) === 1;
    if (i < 6) m[i][8] = d; else if (i < 8) m[i + 1][8] = d; else m[n - 15 + i][8] = d;
    if (i < 8) m[8][n - 1 - i] = d; else if (i < 9) m[8][15 - i] = d; else m[8][14 - i] = d;
  }
  m[n - 8][8] = true;
  if (v >= 7) {
    const b = versionsBits(v);
    for (let i = 0; i < 18; i++) {
      const d = ((b >> i) & 1) === 1;
      m[Math.floor(i / 3)][(i % 3) + n - 11] = d;
      m[(i % 3) + n - 11][Math.floor(i / 3)] = d;
    }
  }
}

/** Strafpunkte nach den vier Regeln (Läufe, 2x2-Blöcke, Suchmuster-Folge, Ausgewogenheit). */
function strafe(m, n) {
  let p = 0;
  for (let r = 0; r < 2; r++) for (let a = 0; a < n; a++) {
    let lauf = 1;
    for (let b = 1; b < n; b++) {
      const gleich = (r === 0 ? m[a][b] === m[a][b - 1] : m[b][a] === m[b - 1][a]);
      if (gleich) lauf++; else { if (lauf >= 5) p += 3 + lauf - 5; lauf = 1; }
    }
    if (lauf >= 5) p += 3 + lauf - 5;
  }
  for (let z = 0; z < n - 1; z++) for (let s = 0; s < n - 1; s++) {
    const x = m[z][s];
    if (x === m[z][s + 1] && x === m[z + 1][s] && x === m[z + 1][s + 1]) p += 3;
  }
  const muster = [true, false, true, true, true, false, true];
  for (let r = 0; r < 2; r++) for (let a = 0; a < n; a++) for (let b = 0; b + 6 < n; b++) {
    const px = (k) => (r === 0 ? m[a][b + k] : m[b + k][a]);
    if (!muster.every((w, k) => px(k) === w)) continue;
    const hell = (von, bis) => {
      for (let k = von; k < bis; k++) { const i = b + k; if (i >= 0 && i < n && (r === 0 ? m[a][i] : m[i][a])) return false; }
      return true;
    };
    if (hell(-4, 0) || hell(7, 11)) p += 40;
  }
  let dunkel = 0;
  for (const zeile of m) for (const x of zeile) if (x) dunkel++;
  p += 10 * Math.floor(Math.abs((dunkel * 100) / (n * n) - 50) / 5);
  return p;
}

/**
 * Das Modulgitter für einen Text.
 * @param {string} text
 * @param {{ maske?: number }} [o]  `maske` (0–7) nur für Prüfungen: erzwingt eine Maske.
 * @returns {{ groesse: number, version: number, stufe: "L"|"M", modul: boolean[][] } | null}  null, wenn der Text nicht passt.
 */
export function qrMatrix(text, o = {}) {
  const bytes = new TextEncoder().encode(String(text));
  let stufe = "M";
  let v = version(bytes.length, "M");
  if (v === null) { stufe = "L"; v = version(bytes.length, "L"); }
  if (v === null) return null;
  const woerter = codewoerter(bytes, v, stufe);
  const g = grundmuster(v);
  datenSetzen(g, woerter);
  const { n } = g;
  const versuche = Number.isInteger(o.maske) ? [o.maske] : [0, 1, 2, 3, 4, 5, 6, 7];
  let bester = null;
  for (const maske of versuche) {
    const m = g.m.map((zeile, z) => zeile.map((x, s) => (g.fest[z][s] ? x : x !== MASKEN[maske](z, s))));
    infoSchreiben(m, n, v, stufe, maske);
    const kosten = strafe(m, n);
    if (!bester || kosten < bester.kosten) bester = { kosten, m, maske };
  }
  return { groesse: n, version: v, stufe, modul: bester.m, maske: bester.maske };
}

/**
 * Der QR-Code als Pfad für ein SVG (viewBox 0 0 größe größe, ein Modul = eine Einheit, mit Ruhezone von vier Modulen).
 * @returns {{ groesse: number, pfad: string } | null}
 */
export function qrSvgPfad(text, ruhezone = 4) {
  const q = qrMatrix(text);
  if (!q) return null;
  const teile = [];
  for (let z = 0; z < q.groesse; z++) {
    let s = 0;
    while (s < q.groesse) {
      if (!q.modul[z][s]) { s++; continue; }
      let e = s;
      while (e < q.groesse && q.modul[z][e]) e++;
      teile.push(`M${s + ruhezone} ${z + ruhezone}h${e - s}v1h${s - e}z`);
      s = e;
    }
  }
  return { groesse: q.groesse + 2 * ruhezone, pfad: teile.join("") };
}
