/* ==========================================================================
   ABLAGE — der Datenspeicher der Anwendung

   Die Anwendung ruft an sieben Stellen `getStore()` auf und benutzt davon
   genau sieben Methoden: get, getWithMetadata, getMetadata, set, setJSON,
   delete, list — dazu setJSONWennNeu für den Versand (Commit 4): anlegen
   nur, wenn der Schlüssel noch fehlt, atomar; getWithMetadata liest auf Wunsch
   geteilt (wiederholtes Lesen großer Werte, unten). Diese Datei stellt diese Schnittstelle bereit und legt die
   Werte als Dateien auf dem eigenen Server ab — keine Datenbank, kein
   Fremddienst, kein offener Port.

   Wo die Daten liegen

     <CENTRIC_DATEN>/<store>/<schlüssel>.json      Vorgabe: /data

   Ein Schlüssel wird zu einem Dateinamen, indem alles außer Buchstaben,
   Ziffern, `_` und `-` als %XX (UTF-8) geschrieben wird. `scherbe:raum:2026-08`
   wird so zu `scherbe%3Araum%3A2026-08.json`, `2026-09-11/anmelden/abc` zu
   `2026-09-11%2Fanmelden%2Fabc.json`. Damit kann kein Schlüssel das
   Verzeichnis verlassen, und `list({ prefix })` ist ein Vergleich der
   zurückübersetzten Namen.

   Jede Datei ist ein JSON-Umschlag:

     { "fassung": 1, "etag": "…", "typ": "json"|"text",
       "metadata": {…}, "daten": … }

   Schreiben ist atomar: erst in eine temporäre Datei im selben Verzeichnis,
   fsync, dann umbenennen. Ein Leser sieht entweder den alten oder den neuen
   Stand, nie einen halben. Die Standnummern und der Drei-Wege-Abgleich in
   bestand.mjs bleiben davon unberührt — sie leben oberhalb dieser Schicht.

   Umgebung

     CENTRIC_DATEN    Wurzel der Ablage, Vorgabe /data
     CENTRIC_ABLAGE   darf fehlen oder „dateien" lauten. Jeder andere Wert
                      ist ein Fehler in der Konfiguration und hält den Start
                      an — es gibt nur diese eine Ablage.
   ========================================================================== */

import { link, mkdir, open, readdir, readFile, rename, stat, unlink } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import path from "node:path";
import v8 from "node:v8";
import { schreibvorgang, FREMDE_TMP_ALTER_MS } from "./schreibhalt.mjs";
import { inHaeppchen, haeppchenUhr, eigenSetzen, tiefEinfrierenSchritte, istTiefGefroren, tiefGefrorenMerken, TAKT } from "./nachgeben.mjs";

const STORE_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
const FASSUNG = 1;

/** @returns {string} */
export function ablageWurzel() {
  return process.env.CENTRIC_DATEN || "/data";
}

/** Einmal je Prozess prüfen und melden, nicht bei jedem Store-Aufruf. */
let geprueft = false;
function ablagePruefen() {
  if (geprueft) return;
  const wahl = (process.env.CENTRIC_ABLAGE || "dateien").trim().toLowerCase();
  if (wahl !== "dateien")
    throw new Error(`Ablage: CENTRIC_ABLAGE=„${wahl}" ist unbekannt — nur „dateien" gibt es.`);
  geprueft = true;
  console.log(`Ablage: Dateien unter ${ablageWurzel()}`);
}

/* ---------------------------------------------------------------------------
   Schlüssel <-> Dateiname
   --------------------------------------------------------------------------- */

/* Ein Dateiname darf 255 Bytes lang sein; die Kodierung verdreifacht im
   schlimmsten Fall, dazu kommen Endung und der Anhang des Zwischennamens.
   Die Schlüssel der Anwendung sind höchstens rund 90 Zeichen lang. */
const NAME_MAX = 200;

/** Der Dateiname eines Schlüssels (exportiert für Werkzeuge, die eine Datei
    beiseitelegen müssen, die sich nicht mehr lesen lässt).
    @param {string} schluessel */
export function dateiname(schluessel) {
  if (typeof schluessel !== "string" || !schluessel.length)
    throw new Error("Ablage: leerer Schlüssel");
  let aus = "";
  for (const byte of Buffer.from(schluessel, "utf8")) {
    const z = String.fromCharCode(byte);
    aus += /[A-Za-z0-9_-]/.test(z) ? z : "%" + byte.toString(16).toUpperCase().padStart(2, "0");
  }
  if (aus.length > NAME_MAX) throw new Error(`Ablage: Schlüssel zu lang (${aus.length} > ${NAME_MAX})`);
  return aus + ".json";
}

/** @param {string} name */
function schluesselAus(name) {
  if (!name.endsWith(".json")) return null;
  const roh = name.slice(0, -5);
  try { return decodeURIComponent(roh); } catch { return null; }
}

/* ---------------------------------------------------------------------------
   Dateien
   --------------------------------------------------------------------------- */

const angelegt = new Set();
const ANGELEGT_MAX = 5000;
/** Verzeichnisse, deren Anlegen gerade läuft — ein Promise je Verzeichnis. */
const imGang = new Map();

/* Eine Zwischendatei dieses Prozesses heißt <name>.json.<pid>.<zufall>.tmp.
   Die Schlüsselkodierung lässt keinen Punkt durch, also steht die
   Prozessnummer immer zwischen genau diesen beiden Punkten. */
const EIGENE_TMP = `.${process.pid}.`;

/* FREMDE_TMP_ALTER_MS (Altersgrenze fremder Zwischendateien) ist in schreibhalt.mjs definiert — dieselbe
   Aufräumregel gilt dort für den Halte-Kanal — und wird hier unverändert weitergegeben (kein Zirkelbezug). */
export { FREMDE_TMP_ALTER_MS };

/**
 * Legt das Verzeichnis an und räumt einmal je Prozess auf: Eine .tmp-Datei
 * stammt von einem Schreibvorgang, der vor dem Umbenennen abgebrochen wurde —
 * Stromausfall, Absturz. Sie enthält keinen gültigen Stand und wird nie
 * gelesen; hier verschwindet sie — aber nur, wenn sie nicht von diesem Prozess
 * stammt und seit FREMDE_TMP_ALTER_MS nicht mehr verändert wurde. Eine frische
 * fremde Zwischendatei kann zu einem Prozess gehören, der gerade schreibt
 * (je Ablage ist nicht garantiert nur ein Prozess aktiv); sie bleibt liegen
 * und wird beim nächsten Aufräumen entfernt, falls sie dann veraltet ist —
 * das ist der erste Schreibzugriff des nächsten Prozessstarts auf den Ordner
 * oder ein Wiederholen nach ENOENT.
 *
 * Läuft je Verzeichnis nur einmal zur Zeit. Vorher betraten fünfzig
 * gleichzeitige Erstschreiber diese Funktion alle vor dem ersten Abschluss,
 * und die Nachzügler räumten die halbfertigen Zwischendateien der Vorläufer
 * weg — deren rename() scheiterte dann mit ENOENT. Jetzt warten alle auf
 * dasselbe Promise, und Zwischendateien des eigenen Prozesses bleiben
 * ohnehin unangetastet.
 * @param {string} verzeichnis
 * @returns {Promise<void>}
 */
function sicherstellen(verzeichnis) {
  if (angelegt.has(verzeichnis)) return Promise.resolve();
  let lauf = imGang.get(verzeichnis);
  if (!lauf) {
    lauf = anlegen(verzeichnis)
      .then(() => {
        while (angelegt.size >= ANGELEGT_MAX) angelegt.delete(angelegt.values().next().value);
        angelegt.add(verzeichnis);
      })
      .finally(() => { imGang.delete(verzeichnis); });
    imGang.set(verzeichnis, lauf);
  }
  return lauf;
}

/** @param {string} verzeichnis */
async function anlegen(verzeichnis) {
  await mkdir(verzeichnis, { recursive: true, mode: 0o700 });
  try {
    const jetzt = Date.now();
    for (const n of await readdir(verzeichnis)) {
      if (!n.endsWith(".tmp") || n.includes(EIGENE_TMP)) continue;
      const datei = path.join(verzeichnis, n);
      try {
        const { mtimeMs } = await stat(datei);
        if (jetzt - mtimeMs < FREMDE_TMP_ALTER_MS) continue;  // könnte noch geschrieben werden
        await unlink(datei);
      } catch { /* verschwunden (der andere Prozess war fertig) oder nicht lesbar: weiter */ }
    }
  } catch { /* nicht lesbar? dann meldet sich der nächste Zugriff */ }
}

/**
 * Umbenennen über eine bestehende Datei. Unter Windows scheitert das mit
 * EPERM, EACCES oder EBUSY, solange ein Leser die Zieldatei gerade offen hat
 * — ein Leser ohne Sperre (bestand.mjs) liest jederzeit. Dann kurz warten
 * und erneut versuchen — aber nur wenige Male (zusammen rund 50 ms): Hält
 * ein Virenscanner eine frisch geschriebene Datei länger fest, würde ein
 * langes Warten jeden Schreibvorgang auf einen viel benutzten Schlüssel
 * (Bremszähler) um Sekunden verzögern. Unter Linux ersetzt rename() auch
 * eine offene Datei; dort greift das nie.
 * @param {string} von
 * @param {string} nach
 */
async function umbenennen(von, nach) {
  for (let versuch = 0; ; versuch++) {
    try { await rename(von, nach); return; }
    catch (e) {
      const voruebergehend = process.platform === "win32"
        && e && (e.code === "EPERM" || e.code === "EACCES" || e.code === "EBUSY");
      if (!voruebergehend || versuch >= 4) throw e;
      await new Promise((r) => setTimeout(r, 5 * (versuch + 1)));
    }
  }
}

async function verzeichnisSync(dir) {
  try {
    const dh = await open(dir, "r");
    try { await dh.sync(); } finally { await dh.close(); }
  } catch { /* nicht jedes Dateisystem erlaubt das; dann ohne */ }
}

const SCHLUSS_KLAMMER = Buffer.from("}", "utf8");

/** Schreibt einen Text oder eine Pufferliste (per writev, ohne Zusammenkopieren) vollständig in ein Dateihandle.
 * @param {import("node:fs/promises").FileHandle} fh
 * @param {string|Buffer[]} inhalt */
async function inhaltSchreiben(fh, inhalt) {
  if (!Array.isArray(inhalt)) { await fh.writeFile(inhalt, "utf8"); return; }
  let idx = 0;
  let off = 0;
  while (idx < inhalt.length) {
    const teile = off === 0 ? inhalt.slice(idx) : [inhalt[idx].subarray(off), ...inhalt.slice(idx + 1)];
    let { bytesWritten } = await fh.writev(teile);
    if (bytesWritten <= 0) throw new Error("Ablage: Schreibvorgang unvollständig");
    while (bytesWritten > 0 && idx < inhalt.length) {
      const rest = inhalt[idx].length - off;
      if (bytesWritten >= rest) { bytesWritten -= rest; idx++; off = 0; }
      else { off += bytesWritten; bytesWritten = 0; }
    }
  }
}

/**
 * Schreibt erst daneben, dann um. Niemand sieht eine halbe Datei.
 * @param {string} ziel
 * @param {string|Buffer[]} inhalt
 * @param {boolean} [ohneDirSync]  Nur intern für Sammel-Sync vor Journal-Löschung (P42); fh.sync() läuft immer.
 */
async function atomarSchreiben(ziel, inhalt, ohneDirSync = false) {
  const tmp = `${ziel}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  const fh = await open(tmp, "w", 0o600);
  try {
    await inhaltSchreiben(fh, inhalt);
    await fh.sync();
  } finally {
    await fh.close();
  }
  try {
    await umbenennen(tmp, ziel);
  } catch (e) {
    await unlink(tmp).catch(() => {});
    throw e;
  }
  /* Auch das Verzeichnis auf die Platte — sonst kann nach einem Stromausfall
     die Datei da sein, der Eintrag im Verzeichnis aber nicht. */
  if (!ohneDirSync) await verzeichnisSync(path.dirname(ziel));
}

/**
 * Legt die Datei nur an, wenn es sie noch nicht gibt — atomar, auch gegen
 * gleichzeitige Schreiber in anderen Prozessen. Erst vollständig in eine
 * Zwischendatei schreiben und auf die Platte bringen, dann per link() unter
 * dem Zielnamen eintragen: link() scheitert mit EEXIST, wenn das Ziel schon
 * da ist, und es entsteht nie eine halbe Zieldatei (anders als open("wx")
 * mit anschließendem Schreiben). Von vielen gleichzeitigen gewinnt genau einer.
 * @param {string} ziel
 * @param {string|Buffer[]} inhalt
 * @returns {Promise<boolean>} true, wenn diese Anlage gewonnen hat
 */
async function atomarAnlegen(ziel, inhalt) {
  const tmp = `${ziel}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  const fh = await open(tmp, "wx", 0o600);
  try {
    await inhaltSchreiben(fh, inhalt);
    await fh.sync();
  } finally {
    await fh.close();
  }
  try {
    await link(tmp, ziel);
  } catch (e) {
    if (e && e.code === "EEXIST") return false;
    throw e;
  } finally {
    await unlink(tmp).catch(() => {});
  }
  try {
    const dh = await open(path.dirname(ziel), "r");
    try { await dh.sync(); } finally { await dh.close(); }
  } catch { /* nicht jedes Dateisystem erlaubt das; dann ohne */ }
  return true;
}

/**
 * @param {string} datei
 * @returns {Promise<{fassung:number, etag:string, typ:string, metadata:object, daten:any}|null>}
 */
async function umschlagLesen(datei) {
  let text;
  try {
    text = await readFile(datei, "utf8");
  } catch (e) {
    if (e && e.code === "ENOENT") return null;
    throw e;
  }
  return umschlagAusText(text, datei);
}

/** @param {string} text @param {string} datei */
function umschlagAusText(text, datei) {
  let u;
  try {
    u = JSON.parse(text);
  } catch {
    throw new Error(`Ablage: ${datei} ist kein gültiger Umschlag (beschädigt?)`);
  }
  if (!u || u.fassung !== FASSUNG) throw new Error(`Ablage: unbekannte Fassung in ${datei}`);
  return u;
}

/* ---------------------------------------------------------------------------
   Geteiltes Lesen (getWithMetadata mit { type: "json", geteilt: true })

   Wer denselben großen Wert immer wieder liest (die Monate eines Betriebs bei
   jedem Laden), deutete bisher jedes Mal denselben JSON-Text neu. Geteilt
   wird die Datei bei JEDEM Aufruf gelesen und ihr Inhalt (SHA-256 der
   gelesenen Bytes) mit dem zuletzt gedeuteten verglichen: Ist er gleich, kommt
   dasselbe Objekt zurück; sonst wird gedeutet wie bisher. Es gibt damit keinen
   veralteten Treffer — nicht nach einem Schreiben an der Ablage vorbei, nicht
   nach einem Wiederherstellen, nicht bei gleicher Größe oder Zeit.

   Das Objekt ist tief eingefroren: Es gehört allen, die es lesen. Wer es
   verändern wollte, scheitert laut. Wer einen eigenen, veränderbaren Wert
   braucht, liest ohne die Angabe wie bisher.

   Begrenzt auf einen Anteil der Heapgrenze (Größe der Dateien); der am längsten
   unbenutzte Eintrag fällt heraus, ein Wert über der halben Grenze wird nicht
   gemerkt. Nur JSON-Werte.
   --------------------------------------------------------------------------- */

/** Stellschrauben; nur für Prüfungen verstellbar. */
export const GETEILT = {
  /** Anteil der Heapgrenze für gemerkte Werte, gemessen an der Dateigröße (gedeutet belegt ein Wert knapp das Doppelte). */
  anteil: 0.05,
  /** Nur für Prüfungen: Grenze in Bytes statt anteil × Heapgrenze. */
  grenzeBytes: /** @type {number | null} */ (null),
};
/** datei → { inhalt, bytes, umschlag } in der Reihenfolge der letzten Benutzung. */
const geteilt = new Map();
const geteiltFolge = new Map();
let geteiltSeq = 0;
let geteiltBytes = 0;
let geteiltTreffer = 0;
const geteiltGrenze = () => GETEILT.grenzeBytes ?? Math.round(v8.getHeapStatistics().heap_size_limit * GETEILT.anteil);
/** Die Grenze in Bytes (Größe auf der Platte) — auch für den geteilten Stand in bestand.mjs. */
export const geteiltGrenzeBytes = geteiltGrenze;
const geteiltVergessen = (datei) => {
  geteiltFolge.delete(datei);
  const e = geteilt.get(datei);
  if (e) { geteilt.delete(datei); geteiltBytes -= e.bytes; }
};
const geteiltMerken = (datei, eintrag) => {
  const grenze = geteiltGrenze();
  if (eintrag.bytes * 2 > grenze) { geteiltVergessen(datei); return; }
  geteiltVergessen(datei);
  while (geteiltBytes + eintrag.bytes > grenze && geteilt.size) geteiltVergessen(geteilt.keys().next().value);
  geteilt.set(datei, eintrag);
  geteiltBytes += eintrag.bytes;
};
/** Nur für Prüfungen und Messung: Zahlen, nie Inhalte. */
export const geteiltStand = () => ({ eintraege: geteilt.size, bytes: geteiltBytes, treffer: geteiltTreffer });
/** Nur für Prüfungen: alles vergessen. */
export function geteiltLeeren() { geteilt.clear(); geteiltFolge.clear(); geteiltBytes = 0; geteiltTreffer = 0; }

const HASH_STUECK_BYTES = 262144;

async function sha256PufferAsync(buf) {
  if (buf.length <= HASH_STUECK_BYTES) return createHash("sha256").update(buf).digest("hex");
  const h = createHash("sha256");
  const weiter = haeppchenUhr();
  for (let i = 0; i < buf.length; i += HASH_STUECK_BYTES) {
    if (i > 0) await weiter();
    h.update(buf.subarray(i, Math.min(buf.length, i + HASH_STUECK_BYTES)));
  }
  return h.digest("hex");
}

async function sha256PufferListeAsync(teile) {
  const h = createHash("sha256");
  const weiter = haeppchenUhr();
  let bytes = 0;
  let gehasht = false;
  for (const buf of teile) {
    bytes += buf.length;
    for (let i = 0; i < buf.length; i += HASH_STUECK_BYTES) {
      if (gehasht) await weiter();
      h.update(i === 0 && buf.length <= HASH_STUECK_BYTES
        ? buf
        : buf.subarray(i, Math.min(buf.length, i + HASH_STUECK_BYTES)));
      gehasht = true;
    }
  }
  return { inhalt: h.digest("hex"), bytes };
}

const KOPIE_ABBRUCH = Symbol("kopie-abbruch");
const KOPIE_WEGLASSEN = Symbol("kopie-weglassen");
const KOPIE_MASKE = TAKT - 1;

function kopieAtom(v) {
  if (v === null || typeof v === "boolean" || typeof v === "string") return v;
  if (typeof v === "number") return Number.isFinite(v) ? (v === 0 ? 0 : v) : null;
  if (typeof v === "bigint") return KOPIE_ABBRUCH;
  if (typeof v !== "object") return KOPIE_WEGLASSEN;
  return undefined;
}

function kopieOeffnen(v, pfad) {
  if (istTiefGefroren(v)) return { fertig: v };
  if (pfad.has(v)) return { fertig: KOPIE_ABBRUCH };
  if (typeof v.toJSON === "function") return { fertig: KOPIE_ABBRUCH };
  const p = Object.getPrototypeOf(v);
  if (p !== Object.prototype && p !== Array.prototype && p !== null) return { fertig: KOPIE_ABBRUCH };
  pfad.add(v);
  if (Array.isArray(v)) {
    return { src: v, aus: new Array(v.length), istArr: true, ks: null, i: 0, len: v.length, zielIdx: 0, zielKey: "" };
  }
  const ks = Object.keys(v);
  return { src: v, aus: {}, istArr: false, ks, i: 0, len: ks.length, zielIdx: 0, zielKey: "" };
}

/**
 * Erzeugt eine tief eingefrorene JSON-Kopie iterativ in Häppchen für das Write-Through in `geteilt`.
 * Vermeidet rekursive Generator-Frames je Blattwert; nachweislich tief eingefrorene Teilbäume
 * (TIEF_GEFROREN) werden in O(1) geteilt. Bei Sonderfällen (toJSON, BigInt, Zyklus, Sondertyp) -> KOPIE_ABBRUCH.
 */
function* jsonKopieEingefrorenSchritte(wert) {
  const wurzelAtom = kopieAtom(wert);
  if (wurzelAtom !== undefined) return wurzelAtom;
  if (istTiefGefroren(wert)) return wert;
  const pfad = new Set();
  const wurzel = kopieOeffnen(wert, pfad);
  if ("fertig" in wurzel) return wurzel.fertig;
  const rahmen = [wurzel];
  let n = 0;
  while (rahmen.length) {
    const top = rahmen[rahmen.length - 1];
    if (top.i >= top.len) {
      pfad.delete(top.src);
      Object.freeze(top.aus);
      rahmen.pop();
      if (!rahmen.length) return top.aus;
      const elter = rahmen[rahmen.length - 1];
      if (elter.istArr) elter.aus[elter.zielIdx] = top.aus;
      else eigenSetzen(elter.aus, elter.zielKey, top.aus);
      continue;
    }
    const idx = top.i++;
    if (top.istArr) {
      if (!(idx in top.src)) { top.aus[idx] = null; }
      else {
        const val = top.src[idx];
        const atom = kopieAtom(val);
        if (atom !== undefined) {
          if (atom === KOPIE_ABBRUCH) return KOPIE_ABBRUCH;
          top.aus[idx] = atom === KOPIE_WEGLASSEN ? null : atom;
        } else {
          const kind = kopieOeffnen(val, pfad);
          if ("fertig" in kind) {
            if (kind.fertig === KOPIE_ABBRUCH) return KOPIE_ABBRUCH;
            top.aus[idx] = kind.fertig === KOPIE_WEGLASSEN ? null : kind.fertig;
          } else {
            top.zielIdx = idx;
            rahmen.push(kind);
          }
        }
      }
    } else {
      const k = top.ks[idx];
      const val = top.src[k];
      const atom = kopieAtom(val);
      if (atom !== undefined) {
        if (atom === KOPIE_ABBRUCH) return KOPIE_ABBRUCH;
        if (atom !== KOPIE_WEGLASSEN) eigenSetzen(top.aus, k, atom);
      } else {
        const kind = kopieOeffnen(val, pfad);
        if ("fertig" in kind) {
          if (kind.fertig === KOPIE_ABBRUCH) return KOPIE_ABBRUCH;
          if (kind.fertig !== KOPIE_WEGLASSEN) eigenSetzen(top.aus, k, kind.fertig);
        } else {
          top.zielKey = k;
          rahmen.push(kind);
        }
      }
    }
    if ((++n & KOPIE_MASKE) === 0) yield;
  }
  return KOPIE_ABBRUCH;
}

function umschlagGefrorenMerken(umschlag) {
  /* Freshly parsed JSON or freshly built jsonKopieEingefrorenSchritte contains only proven deeply frozen nodes. */
  tiefGefrorenMerken(umschlag);
  const d = umschlag.daten;
  if (d && typeof d === "object") {
    tiefGefrorenMerken(d);
    const felder = d.felder;
    if (felder && typeof felder === "object" && !Array.isArray(felder)) {
      tiefGefrorenMerken(felder);
      for (const v of Object.values(felder)) tiefGefrorenMerken(v);
    }
    const mandanten = d.mandanten;
    if (Array.isArray(mandanten) && mandanten.length <= 64) {
      tiefGefrorenMerken(mandanten);
      for (let i = 0; i < mandanten.length; i++) {
        const m = mandanten[i];
        if (!m || typeof m !== "object") continue;
        tiefGefrorenMerken(m);
        for (const v of Object.values(m)) tiefGefrorenMerken(v);
      }
    }
  }
}

async function geteiltNachSchreiben(datei, etag, metadata, daten, inhaltTeile, folge) {
  if (geteiltFolge.get(datei) !== folge) return;
  let gesamtBytes = 0;
  for (let i = 0; i < inhaltTeile.length; i++) gesamtBytes += inhaltTeile[i].length;
  if (gesamtBytes * 2 > geteiltGrenze()) { geteiltVergessen(datei); return; }
  const { inhalt, bytes } = await sha256PufferListeAsync(inhaltTeile);
  if (geteiltFolge.get(datei) !== folge) return;
  const datenKopie = istTiefGefroren(daten) ? daten : await inHaeppchen(jsonKopieEingefrorenSchritte(daten));
  if (geteiltFolge.get(datei) !== folge) return;
  const metaKopie = istTiefGefroren(metadata) ? metadata : await inHaeppchen(jsonKopieEingefrorenSchritte(metadata));
  if (geteiltFolge.get(datei) !== folge) return;
  if (datenKopie === KOPIE_ABBRUCH || datenKopie === KOPIE_WEGLASSEN
      || metaKopie === KOPIE_ABBRUCH || metaKopie === KOPIE_WEGLASSEN) {
    geteiltVergessen(datei);
    return;
  }
  const umschlag = Object.freeze({ fassung: FASSUNG, etag, typ: "json", metadata: metaKopie, daten: datenKopie });
  umschlagGefrorenMerken(umschlag);
  geteiltMerken(datei, { inhalt, bytes, umschlag });
}

/**
 * @param {string} datei
 * @returns {Promise<{umschlag: any, inhalt: string, bytes: number}|null>}
 */
async function umschlagLesenGeteilt(datei) {
  let roh;
  try {
    roh = await readFile(datei);
  } catch (e) {
    if (e && e.code === "ENOENT") { geteiltVergessen(datei); return null; }
    throw e;
  }
  const inhalt = await sha256PufferAsync(roh);
  const alt = geteilt.get(datei);
  if (alt && alt.inhalt === inhalt) {
    geteilt.delete(datei);
    geteilt.set(datei, alt);
    geteiltTreffer += 1;
    return alt;
  }
  geteiltVergessen(datei);
  const umschlag = umschlagAusText(roh.toString("utf8"), datei);
  if (umschlag.typ !== "json") return { umschlag, inhalt, bytes: roh.length };
  await inHaeppchen(tiefEinfrierenSchritte(umschlag));
  umschlagGefrorenMerken(umschlag);
  const eintrag = { inhalt, bytes: roh.length, umschlag };
  geteiltMerken(datei, eintrag);
  return eintrag;
}

/** @param {Buffer} buf */
async function etagFuerPuffer(buf) {
  return `"${(await sha256PufferAsync(buf)).slice(0, 32)}"`;
}

/* ---------------------------------------------------------------------------
   Der Store
   --------------------------------------------------------------------------- */

/**
 * @param {string} name
 */
function dateiStore(name) {
  const verzeichnis = path.join(ablageWurzel(), name);
  const pfad = (/** @type {string} */ schluessel) => path.join(verzeichnis, dateiname(schluessel));

  /**
   * Gibt den Wert in der gewünschten Form zurück: ohne Angabe als Text,
   * mit { type: "json" } als Objekt.
   * @param {any} u
   * @param {{type?: string}|undefined} opts
   */
  const inForm = (u, opts) => {
    const typ = opts && opts.type ? opts.type : "text";
    if (typ === "json") return u.typ === "json" ? u.daten : JSON.parse(u.daten);
    if (typ === "text") return u.typ === "json" ? JSON.stringify(u.daten) : u.daten;
    throw new Error(`Ablage: Form „${typ}" wird nicht unterstützt`);
  };

  /**
   * @param {string} schluessel
   * @param {"json"|"text"} typ
   * @param {any} daten
   * @param {{metadata?: object}|undefined} opts
   * @param {(ziel: string, inhalt: string) => Promise<any>} [art]
   */
  const schreiben = (schluessel, typ, daten, opts, art = atomarSchreiben) =>
    /* Jeder Schreibvorgang, der in die Sicherung gehört, ist ein Vorgang des Schreib-Halts (schreibhalt.mjs, WP-28c):
       Während eines Halts beginnt er erst danach, innerhalb eines zugelassenen Vorgangs sofort. */
    schreibvorgang(name, schluessel, () => schreibenJetzt(schluessel, typ, daten, opts, art));

  /**
   * @param {string} schluessel
   * @param {"json"|"text"} typ
   * @param {any} daten
   * @param {{metadata?: object, rohJson?: string, rohJsonVon?: any, etag?: string, ohneDirSync?: boolean}|undefined} opts
   * @param {(ziel: string, inhalt: string|Buffer[], ohneDirSync?: boolean) => Promise<any>} art
   */
  const schreibenJetzt = async (schluessel, typ, daten, opts, art) => {
    await sicherstellen(verzeichnis);
    const metadata = opts && opts.metadata && typeof opts.metadata === "object" ? opts.metadata : {};
    /* P42: Vorserialisiertes JSON gilt nur für genau das Objekt, aus dem es entstand (Identität). Kommt ein anderer
       Wert an (z. B. über eine Hülle um setJSON), zählt der übergebene Wert — nie still abweichende Bytes. */
    const rohGilt = typ === "json" && !!opts && typeof opts.rohJson === "string"
      && daten !== null && typeof daten === "object" && opts.rohJsonVon === daten;
    const serialisiert = typ === "json"
      ? (rohGilt ? opts.rohJson : JSON.stringify(daten))
      : String(daten);
    if (serialisiert === undefined) throw new TypeError("Ablage: Wert lässt sich nicht als JSON ablegen");
    const serBuf = Buffer.from(serialisiert, "utf8");
    const etag = rohGilt && typeof opts.etag === "string" ? opts.etag : await etagFuerPuffer(serBuf);
    const ohneDirSync = !!(opts && opts.ohneDirSync === true && art === atomarSchreiben);
    /* P2027-W2 / W30: Einmalige UTF-8-Kodierung und writev ohne Umschlag-String-Konkatenation — byte-identisch. */
    const inhalt = typ === "json"
      ? [
          Buffer.from(`{"fassung":${FASSUNG},"etag":${JSON.stringify(etag)},"typ":"json","metadata":${JSON.stringify(metadata)},"daten":`, "utf8"),
          serBuf,
          SCHLUSS_KLAMMER,
        ]
      : [Buffer.from(JSON.stringify({ fassung: FASSUNG, etag, typ, metadata, daten: serialisiert }), "utf8")];
    const ziel = pfad(schluessel);
    let ergebnis;
    try {
      ergebnis = await art(ziel, inhalt, ohneDirSync);
    } catch (e) {
      /* Verzeichnis unter uns weggeräumt? Einmal neu anlegen, dann nochmal. */
      if (!e || e.code !== "ENOENT") throw e;
      angelegt.delete(verzeichnis);
      await sicherstellen(verzeichnis);
      ergebnis = await art(ziel, inhalt, ohneDirSync);
    }
    /* Write-through nur für bereits geteilt gelesene JSON-Einträge (nie Journal/Vermerk/Sicherung in `geteilt`).
       Leser prüfen weiterhin readFile + SHA-256 der Datei; Fehler/Sonderfälle vergessen den Eintrag sauber. */
    if (typ === "json" && art === atomarSchreiben && geteilt.has(ziel)) {
      const folge = ++geteiltSeq;
      geteiltFolge.set(ziel, folge);
      await geteiltNachSchreiben(ziel, etag, metadata, daten, inhalt, folge).catch(() => {
        if (geteiltFolge.get(ziel) === folge) geteiltVergessen(ziel);
      });
    }
    return ergebnis;
  };

  const store = {
    /**
     * @param {string} schluessel
     * @param {{type?: string}} [opts]
     */
    async get(schluessel, opts) {
      const u = await umschlagLesen(pfad(schluessel));
      return u ? inForm(u, opts) : null;
    },

    /**
     * Mit { type: "json", geteilt: true } geteilt gelesen (siehe oben): bei unverändertem Inhalt der Datei dasselbe, tief
     * eingefrorene Objekt, dazu `inhalt` (SHA-256 der gelesenen Bytes; gleich = gleicher Wert samt Metadaten) und `bytes`
     * (Größe der Datei). Ohne die Angabe wie bisher ein eigener, veränderbarer Wert.
     * @param {string} schluessel
     * @param {{type?: string, geteilt?: boolean}} [opts]
     * @returns {Promise<{data:any, metadata:object, etag:string, inhalt?:string, bytes?:number}|null>}
     */
    async getWithMetadata(schluessel, opts) {
      if (opts && opts.geteilt === true && opts.type === "json") {
        const g = await umschlagLesenGeteilt(pfad(schluessel));
        if (!g) return null;
        const ug = g.umschlag;
        return { data: inForm(ug, opts), metadata: ug.metadata || {}, etag: ug.etag, inhalt: g.inhalt, bytes: g.bytes };
      }
      const u = await umschlagLesen(pfad(schluessel));
      return u ? { data: inForm(u, opts), metadata: u.metadata || {}, etag: u.etag } : null;
    },

    /**
     * Nur die Metadaten — ohne den Wert zu übergeben. Bei Dateien wird die
     * Datei trotzdem gelesen; sie ist klein genug, und ein zweites Format
     * nur dafür wäre eine zweite Fehlerquelle.
     * @param {string} schluessel
     * @returns {Promise<{metadata:object, etag:string}|null>}
     */
    async getMetadata(schluessel) {
      const datei = pfad(schluessel);
      if (geteilt.has(datei)) {
        let roh;
        try {
          roh = await readFile(datei);
        } catch (e) {
          if (e && e.code === "ENOENT") { geteiltVergessen(datei); return null; }
          throw e;
        }
        const inhalt = await sha256PufferAsync(roh);
        const alt = geteilt.get(datei);
        if (alt && alt.inhalt === inhalt) {
          return { metadata: alt.umschlag.metadata ? { ...alt.umschlag.metadata } : {}, etag: alt.umschlag.etag };
        }
        geteiltVergessen(datei);
        const u = umschlagAusText(roh.toString("utf8"), datei);
        return { metadata: u.metadata || {}, etag: u.etag };
      }
      const u = await umschlagLesen(datei);
      return u ? { metadata: u.metadata || {}, etag: u.etag } : null;
    },

    /**
     * @param {string} schluessel
     * @param {string} daten
     * @param {{metadata?: object}} [opts]
     */
    async set(schluessel, daten, opts) {
      if (typeof daten !== "string")
        throw new TypeError("Ablage: set() nimmt Text — für Objekte setJSON()");
      await schreiben(schluessel, "text", daten, opts);
    },

    /**
     * @param {string} schluessel
     * @param {any} daten
     * @param {{metadata?: object}} [opts]
     */
    async setJSON(schluessel, daten, opts) {
      await schreiben(schluessel, "json", daten, opts);
    },

    /**
     * Wie setJSON, aber nur, wenn der Schlüssel noch fehlt — atomar (siehe
     * atomarAnlegen). Für Versand-Claims: genau ein Aufrufer bekommt true.
     * @param {string} schluessel
     * @param {any} daten
     * @param {{metadata?: object}} [opts]
     * @returns {Promise<boolean>}
     */
    async setJSONWennNeu(schluessel, daten, opts) {
      return !!(await schreiben(schluessel, "json", daten, opts, atomarAnlegen));
    },

    /** @param {string} schluessel */
    async delete(schluessel) {
      await schreibvorgang(name, schluessel, async () => {
        const ziel = pfad(schluessel);
        geteiltVergessen(ziel);
        try {
          await unlink(ziel);
        } catch (e) {
          if (!e || e.code !== "ENOENT") throw e;
        }
      });
    },

    /**
     * Alle Schlüssel, wahlweise mit Präfix, als flache Liste. Einen ETag
     * gäbe es nur mit einem zweiten Lesen — kein Aufrufer verlangt ihn.
     * @param {{prefix?: string}} [opts]
     * @returns {Promise<{blobs: Array<{key: string}>, directories: string[]}>}
     */
    /**
     * Summe der Dateigrößen (Bytes) aller Schlüssel mit diesem Anfang (genau: nur dieser Schlüssel) — ohne Inhalt zu
     * lesen. Für die Schätzung in lib/lesegrenze.mjs.
     * @param {{prefix: string, genau?: boolean}} opts
     */
    async bytes({ prefix, genau = false }) {
      let namen;
      try { namen = await readdir(verzeichnis); } catch (e) { if (e && e.code === "ENOENT") return 0; throw e; }
      let n = 0;
      for (const name of namen) {
        if (name.endsWith(".tmp")) continue;
        const key = schluesselAus(name);
        if (key === null || (genau ? key !== prefix : !key.startsWith(prefix))) continue;
        try { n += (await stat(path.join(verzeichnis, name))).size; } catch { /* gerade ersetzt */ }
      }
      return n;
    },
    async list(opts) {
      const prefix = opts && opts.prefix ? String(opts.prefix) : "";
      let namen;
      try {
        namen = await readdir(verzeichnis);
      } catch (e) {
        if (e && e.code === "ENOENT") return { blobs: [], directories: [] };
        throw e;
      }
      const blobs = [];
      for (const n of namen) {
        if (n.endsWith(".tmp")) continue;
        const key = schluesselAus(n);
        if (key !== null && key.startsWith(prefix)) blobs.push({ key });
      }
      blobs.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
      return { blobs, directories: [] };
    },
  };
  STORE_VERZEICHNIS.set(store, verzeichnis);
  return store;
}

const STORE_VERZEICHNIS = new WeakMap();
/** true, wenn dieser Store ein echter dateiStore ist und Sammel-Verzeichnis-Sync unterstützt (P42). */
export const kannSammelSync = (store) => !!store && STORE_VERZEICHNIS.has(store);
/** Synchronisiert das Verzeichnis dieses dateiStore einmalig auf die Platte (P42: vor Journal-Löschung). */
export async function verzeichnisSynchronisieren(store) {
  const dir = store ? STORE_VERZEICHNIS.get(store) : null;
  if (dir) await verzeichnisSync(dir);
}

/**
 * Der Zugang zur Ablage. Nimmt einen Namen oder `{ name, consistency }`
 * entgegen; `consistency` ist bei Dateien ohne Bedeutung — eine Platte ist
 * immer „strong".
 * @param {string|{name: string, consistency?: string}} angabe
 */
export function getStore(angabe) {
  /** @type {{name?: string, consistency?: string}} */
  const opts = typeof angabe === "string" ? { name: angabe } : angabe || {};
  const name = String(opts.name || "");
  if (!STORE_NAME.test(name)) throw new Error(`Ablage: unzulässiger Store-Name „${name}"`);
  ablagePruefen();
  return dateiStore(name);
}
