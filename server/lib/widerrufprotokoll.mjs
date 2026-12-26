/* ==========================================================================
   WIDERRUFSTAND-PROTOKOLL: Lesen, Beschädigung erkennen, kontrolliert reparieren
   (Stabilisierung, Betreiberentscheidung 4 vom 15.12.2026)

   Die Datei `zustand/widerrufstand-protokoll.jsonl` hält fest, wann ein Lauf „ohne verlässlichen Widerrufstand“
   stattfand (werkzeug/ablage-sicherung.mjs schreibt, betreiber-wiedererteilung.mjs liest). Der Zeitpunkt entscheidet,
   welche Zugänge `entsperren` noch freigeben darf.

   Grundsätze:
   - Eine Zeile, die sich nicht als Eintrag lesen lässt, wird NIE still übergangen: Ohne gültigen Reparaturvermerk
     gilt sie als „eben erst“ (seit = Infinity), also bleibt `entsperren` für alles Bestehende gesperrt.
   - Repariert wird nur durch Anfügen eines gesiegelten Vermerks am Ende. Die beschädigte Zeile bleibt, wie sie ist;
     der Vermerk bindet sich an ihre Nummer und die Prüfsumme ihrer Bytes. Wer die Zeile danach ändert, löst den
     Vermerk. Ein Vermerk gilt nur für eine Zeile vor ihm.
   - Was ein Vermerk festhält, ist immer eine OBERGRENZE für den Zeitpunkt eines möglichen Laufs „ohne“ (Zugänge, die
     nach ihr angelegt wurden, sind unberührt; ältere bleiben gesperrt). Mehr Sperre als der echte Lauf, nie weniger:
       kopie         die Zeile steht heil in einer Kopie aus der Sicherung (alle heilen Zeilen stimmen byteweise überein,
                     lesbare Felder der beschädigten Zeile widersprechen nicht). Gilt nur, wenn die beschädigten Bytes der
                     Anfang der Kopiezeile sind (und die vollständige Zeit enthalten) oder ihr bei gleicher Länge gleichen
                     bis auf höchstens MAX_BYTEABWEICHUNG Bytes, die in zeit/befehl/weg nur an offensichtlich zerstörten
                     Stellen abweichen dürfen (die Kopie bestimmt dort nur diese Bytes). Sonst gilt sie nur mit einer Folgezeile und höchstens so mild wie diese; ohne Folgezeile
                     wird eine ungebundene Kopie nie verwendet (die Sperre bleibt).
       zeilenanfang  der abgerissene Anfang der Zeile ist gültiges JSON-Anfangsstück und nennt Weg und/oder Zeit. Eine
                     gelesene Zeit wird nie verworfen: Liegt sie später als die Nachbarzeilen, ist sie selbst die
                     Obergrenze (strenger); nur eine Zeit vor der Vorzeile zählt nicht (dann die Folgezeile).
       folgezeile    die Datei wird nur angehängt: Die Zeile entstand vor der nächsten heilen Zeile (nur bei geordneten
                     Zeiten; Obergrenze = Zeit der Folgezeile + Toleranz für zurückgesprungene Uhren)
       dateizeit     NUR auf ausdrückliche Angabe `--dateizeit` des Betreibers im Werkzeug (Vorgabe AUS; BE-E5 Variante A, lokal zu
                     prüfen; kein Umgebungsschalter, nie im laufenden Server): Die abgerissene
                     Zeile ist die letzte der Datei (kein Zeilenende dahinter), ihr Anfang nennt noch keine Zeit, und die Dateizeit
                     (mtime) ist glaubhaft. Obergrenze = max(mtime, Vorzeile) + TOLERANZ_MS. Glaubhaft heißt: nicht vor der
                     Vorzeile (minus Toleranz), nicht vor DATEIZEIT_FRUEHESTE, nicht nach Aufrufzeit plus Toleranz. Jede Uhrstörung,
                     die sich so zeigt, lässt die Sperre bestehen (nie milder). Bitfehler und Zukunftszeiten bleiben gesperrt.
     Lässt sich nichts davon nachweisen, wird kein Vermerk geschrieben: Die Sperre bleibt.
   - Das Siegel (HMAC mit dem Pfeffer des Servers) schützt NUR die Vermerke: Ohne den Pfeffer lässt sich kein Vermerk
     herstellen oder ändern, und ein Vermerk gilt nur für genau diese Zeile an genau dieser Stelle der Datei (Nummer,
     Prüfsumme der Zeile und des Dateianfangs bis dorthin).
   - Grenze der Nachweiskraft: Die Zeilen der Datei selbst sind nicht gesiegelt und nicht verkettet. Schreibzugriff auf die
     Ablage ist gleichbedeutend mit Betreiberrechten; der Zugriff auf zustand/ ist entsprechend zu beschränken, die Datei
     gehört mit zustand/ in die Sicherung. Eine HMAC-Kette über die Zeilen wäre eine spätere Betreiberentscheidung.
   - Laufzeit: Die Auswertung sucht je beschädigter Zeile ihren Vermerk; das betrifft nur die Offline-Werkzeuge (viele
     beschädigte Zeilen sind ohnehin ohne Kopie gesperrt, MAX_BESCHAEDIGT).
   - Nichts in dieser Datei gibt eine Berechtigung: Wer reparieren darf, regelt server/werkzeug/widerrufprotokoll-reparieren.mjs
     (Betreibercode und frischer zweiter Faktor).
   ========================================================================== */
import { createHash, createHmac } from "node:crypto";
import { open, readFile, readdir, mkdir } from "node:fs/promises";
import path from "node:path";
import { gleich } from "./codes.mjs";

export const PROTOKOLL_DATEI = "widerrufstand-protokoll.jsonl";
/** Unterverzeichnis von CENTRIC_ZUSTAND mit den unverändert gesicherten Kopien der beschädigten Datei. */
export const ISOLIERT_VERZ = "widerrufprotokoll-isoliert";
/** Zeiten dürfen in der Datei so weit zurückspringen, ohne dass sie als „ungeordnet“ gelten (Uhrkorrektur). */
export const TOLERANZ_MS = 60_000;
/** Mehr beschädigte Zeilen ohne Kopie: kein selbsttätiger Weg (Datenträger, Verlauf prüfen). */
export const MAX_BESCHAEDIGT = 10;
/** Läufe gelten als derselbe, wenn ihre Zeiten so nah beieinanderliegen (Gegenprobe der Kennzeichen an Zugängen). */
export const GLEICHER_LAUF_MS = 15 * 60_000;
export const GRUNDLAGEN = ["kopie", "zeilenanfang", "folgezeile", "dateizeit"];
/** Frühestens glaubhafte Dateizeit (Uhr ohne Batterie: 1970; Entpacken ohne Zeitstempel: 1980). Eine frühere mtime nennt keine Grenze. */
export const DATEIZEIT_FRUEHESTE = Date.parse("2026-01-01T00:00:00.000Z");
/** So viele Bytes dürfen sich bei gleicher Länge unterscheiden (nie in zeit/weg/befehl), damit eine Kopiezeile als dieselbe Zeile gilt. */
export const MAX_BYTEABWEICHUNG = 4;
const GRENZE_VERKLEBT = 65_536;

const sha = (b) => createHash("sha256").update(b).digest("hex");
/** Wie bisher: unlesbare Zeit → null. */
const zeit = (w) => { const n = Date.parse(String(w || "")); return Number.isFinite(n) ? n : null; };
const iso = (ms) => new Date(ms).toISOString();

/* ------------------------------------------------------------------ Siegel ---------------------------------------- */

const schluessel = () => createHash("sha256").update(`centric-widerrufprotokoll-v1:${process.env.CENTRIC_PFEFFER || ""}`).digest();
const siegel = (rest) => createHmac("sha256", schluessel()).update(JSON.stringify(rest)).digest("hex");

/**
 * Eine gesiegelte Vermerkzeile (ohne Zeilenende). Reihenfolge der Felder ist Teil des Siegels.
 * @param {{zeit: string, bezug: {nr: number, sha256: string, praefixSha256: string, bytes: number, art: string}, wirkung: {ohneAm: string|null, grundlage: string, vorsorglich?: boolean, dateizeit?: string},
 *   aktenzeichen: string, betreiber: string, kopieSha256?: string}} v
 */
export function reparaturZeile(v) {
  const rest = { zeit: v.zeit, befehl: "reparatur", bezug: v.bezug, wirkung: v.wirkung, aktenzeichen: v.aktenzeichen,
    betreiber: v.betreiber, ...(v.kopieSha256 ? { kopieSha256: v.kopieSha256 } : {}) };
  return JSON.stringify({ ...rest, hmac: siegel(rest) });
}

/** Ein Vermerk, wenn Aufbau und Siegel stimmen; sonst null. */
function vermerkPruefen(x) {
  try {
    const { hmac, ...rest } = x;
    const b = rest.bezug, w = rest.wirkung;
    if (typeof hmac !== "string" || !gleich(hmac, siegel(rest))) return null;
    if (!b || !Number.isInteger(b.nr) || b.nr < 1 || typeof b.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(b.sha256)
      || typeof b.praefixSha256 !== "string" || !/^[0-9a-f]{64}$/.test(b.praefixSha256)) return null;
    if (!w || !GRUNDLAGEN.includes(w.grundlage)) return null;
    const am = w.ohneAm === null ? null : zeit(w.ohneAm);
    if (w.ohneAm !== null && am === null) return null;
    /* Grundlage „dateizeit“: Die verwendete Dateizeit steht im Siegel, die Grenze liegt mindestens eine Toleranz danach. */
    if (w.grundlage === "dateizeit") {
      const dz = typeof w.dateizeit === "string" ? zeit(w.dateizeit) : null;
      if (dz === null || am === null || am < dz + TOLERANZ_MS || !w.vorsorglich) return null;
    } else if (w.dateizeit !== undefined) return null;
    return { nr: b.nr, sha256: b.sha256, praefixSha256: b.praefixSha256, grundlage: w.grundlage, ohneAm: am, vorsorglich: !!w.vorsorglich,
      aktenzeichen: String(rest.aktenzeichen || ""), betreiber: String(rest.betreiber || "") };
  } catch { return null; }
}

/* ------------------------------------------------------------------ Anfangsstück ---------------------------------- */

class Ende extends Error {}
class Falsch extends Error {}
const WS = " \t\n\r";
const ESC = { "\"": "\"", "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };
const ZAHL = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/;

/**
 * Ist `text` ein gültiges JSON-Objekt, ein Anfangsstück eines solchen (abgerissen) oder verletzt es die Grammatik?
 * `felder`: vollständig gelesene Zeichenketten der obersten Ebene (nur bei Anfangsstück oder vollständig sinnvoll).
 * @param {string} text
 * @returns {{status: "vollstaendig"|"abgerissen"|"ungueltig", felder: Record<string, string>}}
 */
export function praefixPruefen(text) {
  /** @type {Record<string, string>} */ const felder = {};
  let i = 0;
  const brauche = () => { if (i >= text.length) throw new Ende(); return text[i]; };
  const leer = () => { while (i < text.length && WS.includes(text[i])) i++; };
  const zeichenkette = () => {
    i++;
    let aus = "";
    for (;;) {
      const c = brauche(); i++;
      if (c === "\"") return aus;
      if (c === "\\") {
        const e = brauche(); i++;
        if (e === "u") {
          const h = text.slice(i, i + 4);
          if (!/^[0-9a-fA-F]*$/.test(h)) throw new Falsch();
          if (h.length < 4) throw new Ende();
          aus += String.fromCharCode(parseInt(h, 16)); i += 4;
        } else if (Object.hasOwn(ESC, e)) aus += ESC[e];
        else throw new Falsch();
      } else if (c < " ") throw new Falsch();
      else aus += c;
    }
  };
  const primitiv = () => {
    const start = i;
    while (i < text.length && !",]} \t\n\r".includes(text[i])) i++;
    const t = text.slice(start, i);
    if (!t) throw new Falsch();
    if (i >= text.length) {
      if (["true", "false", "null"].some((l) => l.startsWith(t)) || ZAHL.test(t) || ZAHL.test(`${t}0`)) throw new Ende();
      throw new Falsch();
    }
    if (!["true", "false", "null"].includes(t) && !ZAHL.test(t)) throw new Falsch();
  };
  const wert = (tiefe) => {
    if (tiefe > 20) throw new Falsch();
    leer();
    const c = brauche();
    if (c === "\"") return zeichenkette();
    if (c === "{") return objekt(tiefe);
    if (c === "[") return feld(tiefe);
    return primitiv();
  };
  const objekt = (tiefe) => {
    i++; leer();
    if (brauche() === "}") { i++; return undefined; }
    for (;;) {
      leer();
      if (brauche() !== "\"") throw new Falsch();
      const k = zeichenkette();
      leer();
      if (brauche() !== ":") throw new Falsch();
      i++;
      const v = wert(tiefe + 1);
      if (tiefe === 0 && typeof v === "string") felder[k] = v;
      leer();
      const c = brauche(); i++;
      if (c === "}") return undefined;
      if (c !== ",") throw new Falsch();
    }
  };
  const feld = (tiefe) => {
    i++; leer();
    if (brauche() === "]") { i++; return undefined; }
    for (;;) {
      wert(tiefe + 1);
      leer();
      const c = brauche(); i++;
      if (c === "]") return undefined;
      if (c !== ",") throw new Falsch();
    }
  };
  try {
    leer();
    if (brauche() !== "{") throw new Falsch();
    objekt(0);
    leer();
    if (i < text.length) throw new Falsch();
    return { status: "vollstaendig", felder };
  } catch (e) {
    if (e instanceof Ende) return { status: "abgerissen", felder };
    if (e instanceof Falsch) return { status: "ungueltig", felder };
    throw e;
  }
}

/* ------------------------------------------------------------------ Zeilen ---------------------------------------- */

const FELDER_ROH = ["zeit", "befehl", "weg"];
/** Die Wege, die `werkzeug/ablage-sicherung.mjs` in das Protokoll schreibt (`weg` fehlt bei Zeilen ohne Wirkung auf den Widerrufstand). */
const BEKANNTE_WEGE = ["ohne", "marke", "bisheriger-stand", "keine-alten-zugaenge", "freigegeben"];
/** Die Werte von zeit, befehl und weg, soweit sie unversehrt (nur druckbares ASCII) als `"name":"wert"` in den Rohbytes
    stehen (für Zeilen ohne lesbares JSON). Ein Wert mit zerstörten Bytes gilt als nicht gelesen. */
function felderAusBytes(roh) {
  const t = roh.toString("latin1");
  /** @type {Record<string, string>} */ const f = {};
  for (const n of FELDER_ROH) { const m = new RegExp(`"${n}":"([\\x20\\x21\\x23-\\x5b\\x5d-\\x7e]*)"`).exec(t); if (m) f[n] = m[1]; }
  return f;
}
/** Byte-Bereiche der Zeile, in denen zeit, befehl und weg samt Name und Wert stehen: Sie bestimmen die Wirkung. */
function wirkungsbereiche(roh) {
  const t = roh.toString("latin1");
  /** @type {Array<{von: number, bis: number, name: string}>} */ const aus = [];
  for (const n of FELDER_ROH) { const m = new RegExp(`"${n}":"[^"\\\\]*"`).exec(t); if (m) aus.push({ von: m.index, bis: m.index + m[0].length, name: n }); }
  return aus;
}
/** Welche Bytes der Zeile sind offensichtlich zerstört (Steuerzeichen, 0x7f, nicht zu einer gültigen UTF-8-Folge gehörend)? */
function zerstoerteBytes(roh) {
  const f = new Uint8Array(roh.length);
  const dek = new TextDecoder("utf-8", { fatal: true });
  for (let i = 0; i < roh.length;) {
    const b = roh[i];
    if (b < 0x80) { if (b < 0x20 || b === 0x7f) f[i] = 1; i++; continue; }
    const n = b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : b >= 0xc2 ? 2 : 0;
    let ok = false;
    if (n && i + n <= roh.length) { try { dek.decode(roh.subarray(i, i + n)); ok = true; } catch { /* ungültig */ } }
    if (ok) i += n; else { f[i] = 1; i++; }
  }
  return f;
}

/**
 * Eine Zeile (Bytes ohne Zeilenende) einordnen.
 * art: null (heil) | abgerissen | ungueltig | kodierung | form | zeit | siegel | verklebt
 * @param {Buffer} roh
 */
function zeileEinordnen(roh, verkleben = true) {
  const z = { art: /** @type {string|null} */ (null), eintrag: /** @type {any} */ (null), zeit: /** @type {number|null} */ (null),
    ohneAm: /** @type {number|null} */ (null), vermerk: /** @type {any} */ (null), teil: /** @type {any} */ (null),
    verklebt: /** @type {any} */ (null), rohFelder: /** @type {any} */ (null) };
  let text;
  try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(roh); }
  catch {
    /* Abriss mitten in einer Mehrbytefolge: nur dann ein Abriss, wenn der Rest davor ein Anfangsstück ist (nie heil). */
    try {
      const rest = praefixPruefen(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(roh, { stream: true }));
      if (rest.status === "abgerissen") { z.art = "abgerissen"; z.teil = { status: rest.status, felder: rest.felder }; return z; }
    } catch { /* ungültige Bytes mitten in der Zeile */ }
    z.art = "kodierung"; z.rohFelder = felderAusBytes(roh);
    return z;
  }
  let x, gelesen = true;
  try { x = JSON.parse(text); } catch { gelesen = false; }
  if (gelesen) {
    if (x === null || typeof x !== "object" || Array.isArray(x)) { z.art = "form"; z.rohFelder = felderAusBytes(roh); return z; }
    z.eintrag = x;
    z.zeit = zeit(x.zeit);
    if (x.befehl === "reparatur") {
      z.vermerk = vermerkPruefen(x);
      if (!z.vermerk) z.art = "siegel";
      return z;
    }
    if (x.weg === "ohne") {
      z.ohneAm = zeit(x.zeit);
      if (z.ohneAm === null) z.art = "zeit";
    }
    return z;
  }
  const p = praefixPruefen(text);
  z.teil = { status: p.status, felder: p.felder };
  if (p.status === "abgerissen") { z.art = "abgerissen"; return z; }
  z.art = "ungueltig";
  /* Verklebt: Auf einen Abriss folgte eine Zeile ohne Zeilenende dazwischen (früherer Schreiber). */
  if (verkleben && text.length <= GRENZE_VERKLEBT) {
    for (let k = 1, n = 0; k < text.length && n < 50; k++) {
      if (text[k] !== "{") continue;
      n++;
      const kopf = praefixPruefen(text.slice(0, k));
      if (kopf.status !== "abgerissen") continue;
      const ende = zeileEinordnen(Buffer.from(text.slice(k)), false);
      if (ende.art !== null || !ende.eintrag || ende.vermerk) continue;
      z.art = "verklebt";
      z.verklebt = { kopf: { felder: kopf.felder }, ende: { zeit: ende.zeit, ohneAm: ende.ohneAm } };
      break;
    }
  }
  return z;
}

/**
 * Das Protokoll auswerten. Rein (keine Ein-/Ausgabe).
 * @param {Buffer} buf
 */
export function protokollAuswerten(buf) {
  const zeilen = [];
  let ab = 0, gehasht = 0;
  const lauf = createHash("sha256");
  for (let nr = 1; ab < buf.length; nr++) {
    let bis = buf.indexOf(0x0a, ab);
    const endet = bis >= 0;
    if (!endet) bis = buf.length;
    const roh = buf.subarray(ab, bis);
    if (roh.length) {
      const z = { nr, ab, bytes: roh.length, sha256: sha(roh), roh, ende: endet, ...zeileEinordnen(roh), praefixSha256: "" };
      /* Prüfsumme des Dateianfangs bis einschließlich dieser Zeile: Der Vermerk bindet sich daran (nur bei beschädigten). */
      if (z.art !== null) { lauf.update(buf.subarray(gehasht, bis)); gehasht = bis; z.praefixSha256 = lauf.copy().digest("hex"); }
      zeilen.push(z);
    }
    ab = bis + 1;
  }
  /* Geordnet: Die Zeiten der heilen Zeilen laufen (bis auf die Toleranz) nicht rückwärts. */
  let geordnet = true, hoechste = -Infinity;
  for (const z of zeilen) {
    if (z.art !== null || z.zeit === null) continue;
    if (z.zeit < hoechste - TOLERANZ_MS) geordnet = false;
    hoechste = Math.max(hoechste, z.zeit);
  }
  /* Vermerke binden: der erste gültige Vermerk NACH der Zeile mit gleicher Nummer und Prüfsumme. */
  const gebunden = [], offen = [];
  let seit = /** @type {number|null} */ (null);
  const mehr = (am) => { seit = seit === null ? am : Math.max(seit, am); };
  for (const z of zeilen) {
    if (z.art === null) { if (z.ohneAm !== null) mehr(z.ohneAm); continue; }
    const v = z.art === "siegel" ? null : zeilen.find((y) => y.nr > z.nr && y.vermerk && y.vermerk.nr === z.nr && y.vermerk.sha256 === z.sha256
      && y.vermerk.praefixSha256 === z.praefixSha256);
    if (v) {
      gebunden.push({ zeile: z, vermerk: v.vermerk });
      if (v.vermerk.ohneAm !== null) mehr(v.vermerk.ohneAm);
    } else { offen.push(z); mehr(Infinity); }
  }
  return { zeilen, geordnet, gebunden, offen, seit, bytes: buf.length, dateiSha256: sha(buf), endetOhneZeilenende: buf.length > 0 && buf[buf.length - 1] !== 0x0a };
}

/**
 * Das Protokoll im Zustandsverzeichnis lesen und auswerten. Fehlt die Datei: leere Auswertung (`fehlt`).
 * Andere Lesefehler werfen (der Aufrufer weist ab).
 * @param {string} verz
 */
export async function protokollLesen(verz) {
  let buf, mtimeMs = null;
  try {
    /* Die Dateizeit wird vor dem Lesen am selben Dateihandle genommen (BE-E5: noch vor dem Isolieren und jedem Anfügen); auf ganze
    Millisekunden gerundet (die Toleranz von 60 Sekunden deckt die Rundung). */
    const f = await open(path.join(verz, PROTOKOLL_DATEI), "r");
    try { mtimeMs = Math.round((await f.stat()).mtimeMs); buf = await f.readFile(); } finally { await f.close(); }
  } catch (e) {
    if (/** @type {any} */ (e).code === "ENOENT") return { ...protokollAuswerten(Buffer.alloc(0)), buf: Buffer.alloc(0), fehlt: true, mtimeMs: null };
    throw e;
  }
  return { ...protokollAuswerten(buf), buf, fehlt: false, mtimeMs };
}

/* ------------------------------------------------------------------ Plan ------------------------------------------ */

/**
 * Passt die Kopie zur Datei? Alle Zeilen, die in beiden heil sind, müssen byteweise übereinstimmen; eine abgerissene
 * Zeile muss der Anfang der Zeile gleicher Nummer in der Kopie sein. Sonst gehört die Kopie nicht zu dieser Datei.
 * @returns {string|null} Fehlertext oder null
 */
export function kopiePruefen(a, k) {
  if (a.offen.some((z) => z.art === "verklebt"))
    return "Kopie nicht verwendbar: Die Datei enthält eine noch offene verklebte Zeile, ab ihr verschieben sich die Zeilennummern.";
  for (const z of a.zeilen) {
    const y = k.zeilen.find((x) => x.nr === z.nr);
    if (!y || y.art !== null) continue;
    if (z.art === null && !z.roh.equals(y.roh))
      return `Kopie passt nicht: Zeile ${z.nr} ist in der Datei und in der Kopie heil, aber verschieden.`;
    if (z.art === "abgerissen" && !(y.roh.length >= z.roh.length && y.roh.subarray(0, z.roh.length).equals(z.roh)))
      return `Kopie passt nicht: Zeile ${z.nr} der Datei ist nicht der Anfang der Zeile in der Kopie.`;
    /* Lesbare Felder der beschädigten Zeile dürfen der Kopie nie widersprechen (sonst wäre die Kopie milder als die Zeile). */
    if (z.art !== null && z.art !== "siegel") {
      const felder = z.art === "zeit" ? { befehl: z.eintrag.befehl, weg: z.eintrag.weg }
        : z.rohFelder ? z.rohFelder : (z.teil ? z.teil.felder : {});
      for (const feld of ["zeit", "befehl", "weg"])
        if (felder[feld] !== undefined && y.eintrag[feld] !== felder[feld])
          return `Kopie widerspricht der Datei in Zeile ${z.nr}: Das lesbare Feld „${feld}“ der beschädigten Zeile weicht ab.`;
    }
  }
  for (const y of k.zeilen) {
    if (y.art !== null) continue;
    const z = a.zeilen.find((x) => x.nr === y.nr);
    if (!z && a.zeilen.length && y.nr <= a.zeilen[a.zeilen.length - 1].nr)
      return `Kopie passt nicht: Zeile ${y.nr} der Kopie fehlt in der Datei.`;
  }
  return null;
}

/**
 * Gehört die beschädigte Zeile `z` zur Kopiezeile `k`?
 *   - Anfangsstück: die beschädigten Bytes sind der Anfang der Kopiezeile UND enthalten das vollständige Feld zeit
 *     (ein kürzeres Anfangsstück passte zu jeder fremden Zeile).
 *   - oder gleiche Länge, höchstens MAX_BYTEABWEICHUNG Unterschiede, und die Kopiezeile trägt zeit, befehl und weg (sonst
 *     könnte eine Kopie ein Feld durch Umbenennen verschwinden lassen). Ein Unterschied innerhalb von zeit/befehl/weg
 *     (Name oder Wert) zählt nur an einem offensichtlich zerstörten Byte der beschädigten Zeile: Gültige Bytes dort
 *     binden nie. Außerhalb dieser Felder (Aktenzeichen, Marke, Zahlen) ändert die Kopie die Wirkung nicht.
 */
function nahe(z, k, { unten = -Infinity } = {}) {
  const x = z.roh, y = k.roh;
  if (y.length >= x.length && y.subarray(0, x.length).equals(x) && felderAusBytes(x).zeit !== undefined) return true;
  if (x.length !== y.length) return false;
  if (!k.eintrag || !FELDER_ROH.every((n) => typeof k.eintrag[n] === "string")) return false;
  const kaputt = zerstoerteBytes(x), bereiche = wirkungsbereiche(y);
  let n = 0;
  const geaendert = new Set();
  for (let i = 0; i < x.length; i++) {
    if (x[i] === y[i]) continue;
    if (++n > MAX_BYTEABWEICHUNG) return false;
    const b = bereiche.find((r) => i >= r.von && i < r.bis);
    if (b) { if (!kaputt[i]) return false; geaendert.add(b.name); }
  }
  /* D1: Wo die Kopie ein zerstörtes Byte in weg ergänzt, muss sie einen bekannten Weg tragen (sonst bestimmte sie frei, wie
     mild die Zeile wirkt); die Länge legt dann den Weg fest (kein bekannter Weg hat die Länge eines anderen), „ohne“ ist
     der strengste. Wo sie ein Byte in zeit ergänzt, darf die Kopiezeit nicht vor der Vorzeile (minus Toleranz) liegen. */
  if (geaendert.has("weg") && !BEKANNTE_WEGE.includes(k.eintrag.weg)) return false;
  if (geaendert.has("zeit")) { const t = zeit(k.eintrag.zeit); if (t === null || (unten !== -Infinity && t < unten - TOLERANZ_MS)) return false; }
  return true;
}

/** Die nächste heile Zeile mit lesbarer Zeit nach `nr`, sonst null. */
const folgezeit = (a, nr) => a.zeilen.find((y) => y.nr > nr && y.art === null && y.zeit !== null)?.zeit ?? null;
/** Die späteste heile Zeit vor `nr`, sonst null. */
const vorzeit = (a, nr) => a.zeilen.filter((y) => y.nr < nr && y.art === null && y.zeit !== null).reduce((m, y) => Math.max(m, y.zeit), -Infinity);

/**
 * Was das lesbare Anfangsstück einer abgerissenen Zeile hergibt.
 * @returns {{ohneAm: number|null, vorsorglich?: boolean}|null}  null: nichts Belastbares
 */
function anfangAuswerten(felder, { unten }) {
  const gelesen = zeit(felder.zeit);
  if (felder.befehl === "reparatur") return { ohneAm: null };
  if (felder.weg !== undefined && felder.weg !== "ohne") return { ohneAm: null };
  /* Zu spät gelesen (nach den Nachbarzeilen) wird nicht verworfen: Die Zeit der Zeile selbst ist die Obergrenze. Nur eine Zeit
     vor der Vorzeile kann nicht stimmen (der Lauf kam danach). Keine Uhr des Aufrufers: der Abdruck bleibt zeitfest. */
  if (gelesen === null || (unten !== -Infinity && gelesen < unten - TOLERANZ_MS)) return null;
  return felder.weg === "ohne" ? { ohneAm: gelesen } : { ohneAm: gelesen, vorsorglich: true };
}

/**
 * BE-E5 Variante A: Obergrenze aus der Dateizeit für die abgerissene LETZTE Zeile, deren Anfang noch keine Zeit nennt.
 * Jede Bedingung ist eine Prüfung gegen eine fehlerhafte Systemzeit; ist eine nicht erfüllt, gibt es keine Grenze (die Sperre
 * bleibt, nie milder als ohne diese Grundlage):
 *   - letzte Zeile der Datei ohne Zeilenende (der abgerissene Schreibvorgang war der letzte; kein späterer Schreiber);
 *   - keine halb gelesene Zeit (ein Bitfehler auf gültigen Zeichen ist von einer Veränderung nicht zu unterscheiden);
 *   - mtime nicht vor DATEIZEIT_FRUEHESTE (Uhr ohne Batterie, Entpacken ohne Zeitstempel);
 *   - mtime nicht nach Aufrufzeit plus Toleranz (Uhr lief vor oder wurde zurückgestellt; Zukunft nie verwenden);
 *   - mtime nicht vor der Vorzeile (minus Toleranz): die Uhr lief zurück, die Grenze läge zu früh.
 * Die Grenze ist max(mtime, Vorzeile) + TOLERANZ_MS. Alles in Epochenmillisekunden; die Zeitzone geht nie ein.
 * @returns {{ohneAm: number, grundlage: "dateizeit", vorsorglich: true, dateizeit: number}|null}
 */
function dateizeitGrenze(a, z, unten, mtimeMs, jetzt) {
  const letzte = a.zeilen[a.zeilen.length - 1];
  if (!letzte || z.nr !== letzte.nr || z.ende || !z.teil || z.teil.felder.zeit !== undefined) return null;
  if (typeof mtimeMs !== "number" || !Number.isFinite(mtimeMs) || mtimeMs < DATEIZEIT_FRUEHESTE) return null;
  const jetztMs = jetzt instanceof Date ? jetzt.getTime() : NaN;
  if (!Number.isFinite(jetztMs) || mtimeMs > jetztMs + TOLERANZ_MS) return null;
  if (unten !== -Infinity && mtimeMs < unten - TOLERANZ_MS) return null;
  return { ohneAm: Math.max(mtimeMs, unten) + TOLERANZ_MS, grundlage: "dateizeit", vorsorglich: true, dateizeit: mtimeMs };
}

/**
 * Was lässt sich zu jeder offenen Zeile nachweisen?
 * @param {ReturnType<typeof protokollAuswerten>} a
 * @param {{kopie?: ReturnType<typeof protokollAuswerten>|null, jetzt?: Date, dateizeit?: number|null}} o
 *   jetzt: nur zur Glaubhaftigkeitsprüfung der Dateizeit (sonst geht die Uhr nie in den Plan ein);
 *   dateizeit: die Dateizeit (mtime, ms) der Protokolldatei, NUR auf ausdrückliche Angabe `--dateizeit` des Betreibers übergeben
 *   (BE-E5 Variante A); null (Vorgabe): die Grundlage „dateizeit“ gibt es nicht.
 * @returns {{eintraege: any[], ohneNachweis: any[], unreparierbar: any[], zuViele: boolean}}
 */
export function reparaturPlanen(a, { kopie = null, jetzt = undefined, dateizeit = null } = {}) {
  const eintraege = [], ohneNachweis = [], unreparierbar = [];
  const offen = a.offen;
  const nachKopie = (z) => (kopie ? kopie.zeilen.find((y) => y.nr === z.nr && y.art === null) : undefined);
  const zuViele = offen.filter((z) => !nachKopie(z)).length > MAX_BESCHAEDIGT;
  for (const z of offen) {
    const fuer = { nr: z.nr, sha256: z.sha256, praefixSha256: z.praefixSha256, bytes: z.bytes, art: z.art };
    if (z.art === "siegel") { unreparierbar.push(fuer); continue; }
    const unten = vorzeit(a, z.nr), oben = folgezeit(a, z.nr);
    /* Obergrenze aus der Folgezeile: Rücksprünge der Uhr bis TOLERANZ_MS gelten noch als „geordnet“. */
    const folge = a.geordnet && oben !== null ? oben + TOLERANZ_MS : null;
    const k = nachKopie(z);
    /* Genau nur, wenn die Bytes zur Kopiezeile gehören; sonst nur mit Folgezeile und nie milder als sie; sonst gar nicht. */
    const gebunden = !!k && nahe(z, k, { unten });
    if (k && (gebunden || folge !== null)) {
      const ohneAm = gebunden ? k.ohneAm : Math.max(k.ohneAm ?? -Infinity, /** @type {number} */ (folge));
      eintraege.push({ ...fuer, grundlage: "kopie", ohneAm, kopieSha256: k.sha256, ...(gebunden ? {} : { vorsorglich: true }) });
      continue;
    }
    let wirkung = null;
    if (z.art === "abgerissen") {
      const r = anfangAuswerten(z.teil.felder, { unten });
      if (r) wirkung = { ...r, grundlage: "zeilenanfang" };
      else if (dateizeit !== null) wirkung = dateizeitGrenze(a, z, unten, dateizeit, jetzt);
    } else if (z.art === "verklebt") {
      const ende = z.verklebt.ende;
      const r = anfangAuswerten(z.verklebt.kopf.felder, { unten });
      const kopf = r ?? (ende.zeit !== null ? { ohneAm: ende.zeit + TOLERANZ_MS, vorsorglich: true } : folge !== null ? { ohneAm: folge, vorsorglich: true } : null);
      if (kopf) {
        const am = [kopf.ohneAm, ende.ohneAm].filter((w) => w !== null);
        wirkung = { ohneAm: am.length ? Math.max(...am) : null, grundlage: "zeilenanfang", ...(kopf.vorsorglich ? { vorsorglich: true } : {}) };
      }
    }
    if (!wirkung && folge !== null) wirkung = { ohneAm: folge, grundlage: "folgezeile", vorsorglich: true };
    if (wirkung) eintraege.push({ ...fuer, ...wirkung });
    else ohneNachweis.push(fuer);
  }
  return { eintraege: zuViele || unreparierbar.length ? [] : eintraege, ohneNachweis, unreparierbar, zuViele };
}

/* ------------------------------------------------------------------ Schreiben ------------------------------------- */

/**
 * Die Datei unverändert sichern: neue Datei, nur lesbar, Inhalt danach zurückgelesen und verglichen. Gleicher Inhalt
 * ergibt dieselbe Datei. Aufrufer: nur unter der Prozesssperre.
 * @returns {Promise<string>} Dateiname im Isolierverzeichnis
 */
export async function isolieren(verz, buf, jetzt = new Date()) {
  const dir = path.join(verz, ISOLIERT_VERZ);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const kurz = sha(buf).slice(0, 16);
  for (const n of await readdir(dir)) {
    if (!n.endsWith(`-${kurz}.jsonl`)) continue;
    if (sha(await readFile(path.join(dir, n))) === sha(buf)) return n;
  }
  const name = `${jetzt.toISOString().replace(/[:.]/g, "-")}-${kurz}.jsonl`;
  const f = await open(path.join(dir, name), "wx", 0o400);
  try { await f.writeFile(buf); await f.sync(); } finally { await f.close(); }
  if (sha(await readFile(path.join(dir, name))) !== sha(buf)) throw new Error("Die isolierte Kopie stimmt nicht mit der Datei überein.");
  return name;
}

/**
 * Vermerke ans Ende der Datei anfügen (nur anfügen). Endet die Datei ohne Zeilenende, wird zuerst eines geschrieben.
 * Weicht die Datei vom erwarteten Stand ab, wird nichts geschrieben. Aufrufer: nur unter der Prozesssperre.
 * @param {string} verz
 * @param {string} erwartetSha  Prüfsumme der Datei, auf die sich der Plan bezieht
 * @param {Array<{nr: number, sha256: string, praefixSha256: string, bytes: number, art: string, grundlage: string, ohneAm: number|null, vorsorglich?: boolean, dateizeit?: number, kopieSha256?: string}>} eintraege
 * @param {{betreiber: string, aktenzeichen: string, jetzt?: Date}} o
 * @returns {Promise<{neueSha: string, angefuegt: number}>}
 */
export async function reparaturAnhaengen(verz, erwartetSha, eintraege, { betreiber, aktenzeichen, jetzt = new Date() }) {
  const datei = path.join(verz, PROTOKOLL_DATEI);
  const f = await open(datei, "a+", 0o600);
  try {
    const vorher = await f.readFile();
    if (sha(vorher) !== erwartetSha) throw new Error("Das Protokoll hat sich seit der Vorschau verändert. Nichts angefügt.");
    const zeilen = eintraege.map((e) => reparaturZeile({ zeit: jetzt.toISOString(),
      bezug: { nr: e.nr, sha256: e.sha256, praefixSha256: e.praefixSha256, bytes: e.bytes, art: e.art },
      wirkung: { ohneAm: e.ohneAm === null ? null : iso(e.ohneAm), grundlage: e.grundlage, ...(e.vorsorglich ? { vorsorglich: true } : {}),
        ...(e.grundlage === "dateizeit" ? { dateizeit: iso(e.dateizeit) } : {}) },
      aktenzeichen, betreiber, ...(e.kopieSha256 ? { kopieSha256: e.kopieSha256 } : {}) }));
    const vor = vorher.length && vorher[vorher.length - 1] !== 0x0a ? "\n" : "";
    await f.appendFile(`${vor}${zeilen.join("\n")}\n`);
    await f.sync();
  } finally { await f.close(); }
  const nachher = await readFile(datei);
  return { neueSha: sha(nachher), angefuegt: eintraege.length };
}

/** Der Abdruck einer Vorschau: Datei, Kopie und Plan (nie die Uhrzeit des Aufrufs). */
export function reparaturAbdruck({ dateiSha256, kopieSha256 = null, plan }) {
  return sha(JSON.stringify({ dateiSha256, kopieSha256, eintraege: plan.eintraege.map((e) => [e.nr, e.sha256, e.grundlage, e.ohneAm, ...(e.grundlage === "dateizeit" ? [e.dateizeit] : [])]),
    ohneNachweis: plan.ohneNachweis.map((e) => e.nr) })).slice(0, 16);
}
