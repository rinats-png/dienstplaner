#!/usr/bin/env node
/* ==========================================================================
   REGELREGISTER-ANKER — Export & Prüfer der externen Hashkette (W210 M1, ID 72)

   Exportiert die kryptografisch geprüfte Kettenspitze von `regelregister-anker.json`
   (aus CENTRIC_ZUSTAND) in ein separates, überlappungsfreies Zielverzeichnis
   außerhalb von CENTRIC_DATEN und CENTRIC_ZUSTAND (z. B. ~/sicherung/regelregister-anker),
   damit sie ohne bezahltes S3 und ohne neuen Server über die bestehende
   Acronis- und (optional per --restic-konfig) restic-Sicherung mitläuft.

   Schutzregeln (fail-closed):
   - Überlappende Pfade (ziel ↔ daten, ziel ↔ zustand, zustand ↔ daten),
     Pfadtraversale (`..`, NUL) oder Symlinks → Exit 2 / Exit 1
   - Fehlender/leerer CENTRIC_PFEFFER bei `exportieren` oder `pruefen --zustand` → Exit 2
   - Ungültige Dateirechte (erwartet 0600/0400 auf Anker, Verlauf & Tip) → Exit 1
   - Beschädigtes Regelregister, ungültiges HMAC-Siegel, manipulierte oder
     auseinanderlaufende Tip-/Verlaufsdatei → Exit 1
   - Anker-ID-Wechsel, Kürzung, Rücksprung oder Hash-Fork → Exit 3 (nie überschrieben)
   - Keine Klartext-Raum-/Betriebskennungen, keine Begründungstexte, kein Pfeffer
     und kein rohes HMAC-Siegel (nur SHA-256 des Siegels) im Export oder in Logs

   Aufruf:
     CENTRIC_PFEFFER=... node werkzeug/regelregister-anker.mjs exportieren \
       --zustand <pfad> --ziel <pfad> [--daten <pfad>] [--erlaube-leer] [--json]
     CENTRIC_PFEFFER=... node werkzeug/regelregister-anker.mjs pruefen \
       --ziel <pfad> [--zustand <pfad>] [--daten <pfad>] [--erlaube-leer] [--json]
     node werkzeug/regelregister-anker.mjs pruefen \
       --ziel <pfad> --ohne-schluessel [--erlaube-leer] [--json]

   Ändert weder server/lib/regelregister.mjs noch den Zustand von
   Freigabeschaltern. Meldet den aktuellen Laufzeitstatus über
   `regelregisterWirksam()` / `loeschwirkungFreigegeben()` /
   `regelregisterFreigabeStatus()` (vor deren Einführung rückwärtskompatibel
   über die Fail-Closed-Konstanten `REGELREGISTER_WIRKSAM` und
   `LOESCHWIRKUNG_FREIGEGEBEN`; Not-Aus erzwingt jederzeit `false`).

   Exit-Codes:
     0 = OK (exportiert, bereits aktuell, leer erlaubt oder Prüfung bestanden)
     1 = Prüffehler (Integrität, Siegel, Rechte, Symlink, IO, fehlender Anker)
     2 = Konfigurationsfehler (Argumente, Pfadüberlappung, Traversale, Pfeffer fehlt)
     3 = Abweichung (Rücksprung, Kürzung, Fork, Anker-ID-Wechsel, Drift)
   ========================================================================== */

import { createHash, randomBytes } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { lstat, mkdir, open, realpath, rename, rm } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as regelregisterMod from "../server/lib/regelregister.mjs";
import {
  REGISTER_ANKER_DATEI,
  registerAnkerPruefen,
  registerAnkerValidieren,
} from "../server/lib/regelregister.mjs";
import { registerLesen } from "../server/lib/regelregister-ablage.mjs";
import { ueberlappen } from "../server/lib/schluesselepoche.mjs";
import { getStore } from "../server/lib/ablage.mjs";

export const TIP_FORMAT = 1;
export const TIP_TYP = "regelregister-anker-tip";
export const TIP_DATEI = "regelregister-anker-tip.json";
export const VERLAUF_DATEI = "regelregister-anker-verlauf.jsonl";
export const NULL_HASH = "0".repeat(64);
export const MAX_DATEI_BYTES = 16 * 1024 * 1024;

export const AUSGANG = Object.freeze({
  OK: 0,
  PRUEF_FEHLER: 1,
  KONFIG_FEHLER: 2,
  ABWEICHUNG: 3,
});

const ID_FORM = /^[0-9a-f]{32}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const ISO_ZEIT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const TIP_SCHLUESSEL = [
  "nr",
  "format",
  "typ",
  "erstelltAm",
  "ankerId",
  "anzahl",
  "kopfHash",
  "wurzelHash",
  "kettenPruefsumme",
  "ankerSiegelSha256",
  "ankerAktualisiert",
  "registerPruefung",
  "vorherTipHash",
  "tipHash",
];

/**
 * Liest den aktuellen Laufzeitstatus der Regelregister-Freigaben über
 * `server/lib/regelregister.mjs` (0 Importfehler vor #219, 100 % dynamisch ab #219).
 * Fail-closed: ohne explizite aktive Freigabe oder bei Not-Aus immer `false`.
 */
export function regelregisterFreigabeSpiegel() {
  const rr = /** @type {Record<string, any>} */ (regelregisterMod);
  if (typeof rr.regelregisterFreigabeStatus === "function") {
    const st = rr.regelregisterFreigabeStatus();
    const notAusRegelregister = Boolean(st && st.notAusRegelregister === true);
    const notAusLoeschwirkung = Boolean(st && st.notAusLoeschwirkung === true);
    return Object.freeze({
      regelregisterWirksam: !notAusRegelregister && Boolean(st && st.regelregisterWirksam === true),
      loeschwirkungFreigegeben: !notAusLoeschwirkung && Boolean(st && st.loeschwirkungFreigegeben === true),
      notAusRegelregister,
      notAusLoeschwirkung,
      quelleRegelregister: st && typeof st.quelleRegelregister === "string" ? st.quelleRegelregister : "default",
      quelleLoeschwirkung: st && typeof st.quelleLoeschwirkung === "string" ? st.quelleLoeschwirkung : "default",
      dynamisch: true,
    });
  }
  const hatDynamik = typeof rr.regelregisterWirksam === "function" || typeof rr.loeschwirkungFreigegeben === "function";
  const wirksam = typeof rr.regelregisterWirksam === "function"
    ? rr.regelregisterWirksam() === true
    : rr.REGELREGISTER_WIRKSAM === true;
  const loesch = typeof rr.loeschwirkungFreigegeben === "function"
    ? rr.loeschwirkungFreigegeben() === true
    : rr.LOESCHWIRKUNG_FREIGEGEBEN === true;
  return Object.freeze({
    regelregisterWirksam: wirksam,
    loeschwirkungFreigegeben: loesch,
    notAusRegelregister: false,
    notAusLoeschwirkung: false,
    quelleRegelregister: hatDynamik ? "dynamisch" : "statisch",
    quelleLoeschwirkung: hatDynamik ? "dynamisch" : "statisch",
    dynamisch: hatDynamik,
  });
}

const HILFETEXT = [
  "Nutzung:",
  "  node werkzeug/regelregister-anker.mjs exportieren --zustand <pfad> --ziel <pfad> [--daten <pfad>] [--erlaube-leer] [--json]",
  "  node werkzeug/regelregister-anker.mjs pruefen --ziel <pfad> [--zustand <pfad>] [--daten <pfad>] [--ohne-schluessel] [--erlaube-leer] [--json]",
  "",
  "Exit-Codes: 0 = ok, 1 = Prüffehler, 2 = Konfigurationsfehler, 3 = Abweichung/Rücksprung.",
].join("\n");

/** @param {any} x */
function kanonisch(x) {
  if (x === undefined) return "null";
  if (x === null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(kanonisch).join(",")}]`;
  return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${kanonisch(x[k])}`).join(",")}}`;
}

/** @param {any} x */
const sha256Hex = (x) => createHash("sha256").update(typeof x === "string" ? x : kanonisch(x)).digest("hex");

/** @param {unknown} wert */
const nichtLeer = (wert) => typeof wert === "string" && wert.trim().length > 0;

/** @param {unknown} x */
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** @param {unknown} o @param {string[]} soll */
const gleichSchluessel = (o, soll) => objekt(o) && Object.keys(o).sort().join(",") === [...soll].sort().join(",");

/**
 * Prüft auf leeren Pfad, NUL-Bytes oder `..`-Pfadtraversale.
 * @param {unknown} pfad
 */
export function hatPfadTraversale(pfad) {
  if (typeof pfad !== "string") return true;
  const roh = pfad.trim();
  if (roh === "" || roh.includes("\0") || /%2e%2e/i.test(roh)) return true;
  return roh.split(/[\\/]+/).includes("..");
}

/**
 * Löst einen Pfad über den tiefsten existierenden Vorfahren via `realpath` auf,
 * um Symlink-Umgehungen bei der Überlappungsprüfung abzufangen.
 * @param {string} eingabe
 */
async function kanonischerPfad(eingabe) {
  let aktuell = path.resolve(eingabe);
  const rest = [];
  for (;;) {
    try {
      const echt = await realpath(aktuell);
      return rest.length ? path.join(echt, ...rest.reverse()) : echt;
    } catch (e) {
      if (/** @type {any} */ (e).code !== "ENOENT") {
        throw new Error(`Pfad nicht auflösbar (${/** @type {any} */ (e).code || "IO"}).`);
      }
      const eltern = path.dirname(aktuell);
      if (eltern === aktuell) return path.resolve(eingabe);
      rest.push(path.basename(aktuell));
      aktuell = eltern;
    }
  }
}

/**
 * Liest eine reguläre Datei ohne Symlink-Verfolgung mit strenger Rechte- und Größenprüfung.
 * Gibt `null` bei ENOENT zurück.
 * @param {string} datei
 * @param {string} bezeichnung
 */
async function dateiSicherLesen(datei, bezeichnung) {
  let fh;
  try {
    const lst = await lstat(datei);
    if (lst.isSymbolicLink() || !lst.isFile()) {
      throw new Error(`${bezeichnung} ist keine reguläre Datei (Symlink oder Sondertyp abgewiesen).`);
    }
    fh = await open(datei, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0));
    const st = await fh.stat();
    if (!st.isFile() || st.dev !== lst.dev || st.ino !== lst.ino) {
      throw new Error(`${bezeichnung} wurde während des Lesens verändert.`);
    }
    if (process.platform !== "win32" && typeof process.getuid === "function" && st.uid !== process.getuid()) {
      throw new Error(`${bezeichnung} gehört nicht dem ausführenden Benutzer.`);
    }
    if (process.platform !== "win32" && (st.mode & 0o077) !== 0) {
      throw new Error(`${bezeichnung} hat zu lockere Dateirechte (erwartet 0600 oder 0400).`);
    }
    if (st.size > MAX_DATEI_BYTES) {
      throw new Error(`${bezeichnung} überschreitet die Größenobergrenze.`);
    }
    return await fh.readFile("utf8");
  } catch (e) {
    if (/** @type {any} */ (e).code === "ENOENT") return null;
    throw e;
  } finally {
    if (fh) await fh.close();
  }
}

/**
 * Schreibt eine Datei atomar (Verzeichnis 0700, Temp-Datei 0600 mit O_EXCL, fsync, rename, Dir-fsync).
 * Weist Symlinks als Zielverzeichnis oder Zieldatei ab.
 * @param {string} datei
 * @param {string} inhalt
 */
async function dateiAtomarSchreiben(datei, inhalt) {
  if (Buffer.byteLength(inhalt, "utf8") > MAX_DATEI_BYTES) {
    throw new Error("Export-Datei überschreitet die Größenobergrenze.");
  }
  const verz = path.dirname(datei);
  await mkdir(verz, { recursive: true, mode: 0o700 });
  const lstVerz = await lstat(verz);
  if (lstVerz.isSymbolicLink() || !lstVerz.isDirectory()) {
    throw new Error("Zielverzeichnis ist kein reguläres Verzeichnis.");
  }
  try {
    const lstZiel = await lstat(datei);
    if (lstZiel.isSymbolicLink() || !lstZiel.isFile()) {
      throw new Error("Bestehende Zieldatei ist keine reguläre Datei.");
    }
  } catch (e) {
    if (/** @type {any} */ (e).code !== "ENOENT") throw e;
  }
  const tmp = `${datei}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`;
  const fh = await open(tmp, "wx", 0o600);
  let geschlossen = false;
  try {
    await fh.writeFile(inhalt, "utf8");
    await fh.sync();
    await fh.close();
    geschlossen = true;
    await rename(tmp, datei);
  } catch (e) {
    if (!geschlossen) await fh.close().catch(() => {});
    await rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
  try {
    const dh = await open(verz, "r");
    try { await dh.sync(); } finally { await dh.close(); }
  } catch { /* Plattformen ohne Verzeichnis-fsync */ }
}

/** @param {any} eintrag */
function tipHashBerechnen(eintrag) {
  const { tipHash: _t, ...rest } = eintrag;
  void _t;
  return sha256Hex(rest);
}

/** @param {any} e @param {number} erwarteteNr @param {string} erwarteterVorher */
function tipEintragPruefen(e, erwarteteNr, erwarteterVorher) {
  if (!gleichSchluessel(e, TIP_SCHLUESSEL)) return "Ungültige Feldstruktur im Tip-Eintrag.";
  if (e.nr !== erwarteteNr) return `Ungültige Laufnummer in Eintrag ${erwarteteNr}.`;
  if (e.format !== TIP_FORMAT || e.typ !== TIP_TYP) return `Unbekanntes Tip-Format in Eintrag ${erwarteteNr}.`;
  if (typeof e.erstelltAm !== "string" || !ISO_ZEIT.test(e.erstelltAm) || Number.isNaN(Date.parse(e.erstelltAm))) {
    return `Ungültiger Zeitstempel erstelltAm in Eintrag ${erwarteteNr}.`;
  }
  if (!ID_FORM.test(String(e.ankerId))) return `Ungültige ankerId in Eintrag ${erwarteteNr}.`;
  if (!Number.isInteger(e.anzahl) || e.anzahl < 0) return `Ungültige Eintragszahl in Eintrag ${erwarteteNr}.`;
  if (!HEX64.test(String(e.kopfHash)) || !HEX64.test(String(e.wurzelHash))) return `Ungültiger Hash in Eintrag ${erwarteteNr}.`;
  if (!HEX64.test(String(e.kettenPruefsumme)) || !HEX64.test(String(e.ankerSiegelSha256))) {
    return `Ungültige Prüfsumme in Eintrag ${erwarteteNr}.`;
  }
  if (e.anzahl === 0 && (e.kopfHash !== NULL_HASH || e.wurzelHash !== NULL_HASH)) {
    return `Inkonsistente Null-Hashes in Eintrag ${erwarteteNr}.`;
  }
  if (e.anzahl === 1 && e.kopfHash !== e.wurzelHash) {
    return `Inkonsistente Wurzel-/Kopf-Hashes in Eintrag ${erwarteteNr}.`;
  }
  if (e.ankerAktualisiert !== null && (typeof e.ankerAktualisiert !== "string" || Number.isNaN(Date.parse(e.ankerAktualisiert)))) {
    return `Ungültiger Zeitstempel ankerAktualisiert in Eintrag ${erwarteteNr}.`;
  }
  if (e.registerPruefung !== "geprueft" && e.registerPruefung !== "nicht-angegeben") {
    return `Ungültiger Wert registerPruefung in Eintrag ${erwarteteNr}.`;
  }
  if (e.vorherTipHash !== erwarteterVorher) return `Kettenbruch (vorherTipHash) bei Eintrag ${erwarteteNr}.`;
  if (e.tipHash !== tipHashBerechnen(e)) return `Manipulation (tipHash) bei Eintrag ${erwarteteNr}.`;
  return null;
}

/**
 * Validiert den gesamten Export-Verlauf (Hashkette, Anker-ID-Kontinuität, Monotonie)
 * und gleicht gegen `regelregister-anker-tip.json` ab.
 * @param {string} zielVerz
 */
export async function verlaufLesenUndPruefen(zielVerz) {
  const verlaufPfad = path.join(zielVerz, VERLAUF_DATEI);
  const tipPfad = path.join(zielVerz, TIP_DATEI);
  const verlaufRoh = await dateiSicherLesen(verlaufPfad, VERLAUF_DATEI);
  const tipRoh = await dateiSicherLesen(tipPfad, TIP_DATEI);

  if (verlaufRoh === null && tipRoh === null) {
    return { ok: true, leer: true, eintraege: [], letzter: null, roh: "" };
  }
  if (verlaufRoh === null && tipRoh !== null) {
    return { ok: false, grund: `${TIP_DATEI} vorhanden, aber ${VERLAUF_DATEI} fehlt.` };
  }
  const zeilen = String(verlaufRoh).split(/\r?\n/).filter((z) => z.length > 0);
  if (zeilen.length === 0) {
    return { ok: false, grund: `${VERLAUF_DATEI} ist leer.` };
  }
  /** @type {any[]} */
  const eintraege = [];
  let vorherHash = NULL_HASH;
  /** @type {any} */
  let vorher = null;
  for (let i = 0; i < zeilen.length; i++) {
    let e;
    try { e = JSON.parse(zeilen[i]); }
    catch { return { ok: false, grund: `${VERLAUF_DATEI} Zeile ${i + 1} ist kein gültiges JSON.` }; }
    const err = tipEintragPruefen(e, i + 1, vorherHash);
    if (err) return { ok: false, grund: err };
    if (vorher !== null) {
      if (e.ankerId !== vorher.ankerId) {
        return { ok: false, grund: `Anker-ID-Wechsel in Eintrag ${i + 1}.` };
      }
      if (e.anzahl < vorher.anzahl) {
        return { ok: false, grund: `Rücksprung/Kürzung in Eintrag ${i + 1}.` };
      }
      if (vorher.anzahl > 0 && e.wurzelHash !== vorher.wurzelHash) {
        return { ok: false, grund: `Wurzel-Hash-Abweichung in Eintrag ${i + 1}.` };
      }
      if (e.anzahl === vorher.anzahl
        && (e.kopfHash !== vorher.kopfHash || e.kettenPruefsumme !== vorher.kettenPruefsumme)) {
        return { ok: false, grund: `Hash-Fork bei unveränderter Länge in Eintrag ${i + 1}.` };
      }
    }
    eintraege.push(e);
    vorher = e;
    vorherHash = e.tipHash;
  }
  if (tipRoh !== null) {
    let tip;
    try { tip = JSON.parse(tipRoh); }
    catch { return { ok: false, grund: `${TIP_DATEI} ist kein gültiges JSON.` }; }
    if (kanonisch(tip) !== kanonisch(vorher)) {
      return { ok: false, grund: `${TIP_DATEI} weicht vom letzten Eintrag in ${VERLAUF_DATEI} ab.` };
    }
  }
  return { ok: true, leer: false, eintraege, letzter: vorher, roh: String(verlaufRoh) };
}

/**
 * Erstellt einen signatur-/geheimnisfreien Tip-Eintrag aus einem geprüften Anker.
 * @param {any} anker
 * @param {{nr: number, vorherTipHash: string, erstelltAm: string, registerPruefung: "geprueft"|"nicht-angegeben"}} meta
 */
function tipErzeugen(anker, { nr, vorherTipHash, erstelltAm, registerPruefung }) {
  const basis = {
    nr,
    format: TIP_FORMAT,
    typ: TIP_TYP,
    erstelltAm,
    ankerId: anker.id,
    anzahl: anker.anzahl,
    kopfHash: anker.kopfHash,
    wurzelHash: anker.anzahl > 0 ? anker.hashes[0] : NULL_HASH,
    kettenPruefsumme: sha256Hex(anker.hashes),
    ankerSiegelSha256: sha256Hex(anker.siegel),
    ankerAktualisiert: anker.aktualisiert ?? null,
    registerPruefung,
    vorherTipHash,
  };
  return { ...basis, tipHash: tipHashBerechnen(basis) };
}

/**
 * Prüft einen laufenden Anker gegen den zuletzt exportierten Tip (Präfix-Gleichheit).
 * @param {any} anker
 * @param {any} tip
 * @returns {{ok: true, voraus: boolean} | {ok: false, grund: string}}
 */
function ankerGegenTipPruefen(anker, tip) {
  if (anker.id !== tip.ankerId) {
    return { ok: false, grund: "Anker-ID weicht vom exportierten Verlauf ab (Ersetzung/Fremdankerkopie)." };
  }
  if (anker.anzahl < tip.anzahl) {
    return { ok: false, grund: "Anker ist kürzer als der exportierte Verlauf (Rücksprung/Kürzung)." };
  }
  if (tip.anzahl > 0 && anker.hashes[0] !== tip.wurzelHash) {
    return { ok: false, grund: "Wurzel-Hash weicht vom exportierten Tip ab (Manipulation)." };
  }
  if (tip.anzahl > 0 && anker.hashes[tip.anzahl - 1] !== tip.kopfHash) {
    return { ok: false, grund: "Kopf-Hash an Position des exportierten Tips weicht ab (Fork/Manipulation)." };
  }
  const praefixSumme = sha256Hex(anker.hashes.slice(0, tip.anzahl));
  if (praefixSumme !== tip.kettenPruefsumme) {
    return { ok: false, grund: "Ketten-Prüfsumme des Anker-Präfixes weicht vom exportierten Tip ab (Manipulation)." };
  }
  return { ok: true, voraus: anker.anzahl > tip.anzahl };
}

/**
 * Prüft einen laufenden Anker gegen jeden Eintrag im exportierten Verlauf.
 * @param {any} anker
 * @param {any[]} eintraege
 * @returns {{ok: true, voraus: boolean} | {ok: false, grund: string}}
 */
function ankerGegenVerlaufPruefen(anker, eintraege) {
  /** @type {{ok: true, voraus: boolean}} */
  let letzter = { ok: true, voraus: false };
  for (const eintrag of eintraege) {
    const abgleich = ankerGegenTipPruefen(anker, eintrag);
    if (abgleich.ok !== true) return abgleich;
    letzter = abgleich;
  }
  return letzter;
}

/**
 * Liest und validiert `regelregister-anker.json` streng (0600, kein Symlink, HMAC-Siegel).
 * @param {string} zustandVerz
 * @param {string} pfeffer
 */
async function ankerStrengLesen(zustandVerz, pfeffer) {
  const pfad = path.join(zustandVerz, REGISTER_ANKER_DATEI);
  const roh = await dateiSicherLesen(pfad, REGISTER_ANKER_DATEI);
  if (roh === null) return null;
  let o;
  try { o = JSON.parse(roh); }
  catch { throw new Error(`${REGISTER_ANKER_DATEI} ist kein gültiges JSON.`); }
  return registerAnkerValidieren(o, { pfeffer });
}

/**
 * Öffnet den Ablage-Store lesend, ohne die einmalige Banner-Zeile von ablage.mjs nach stdout zu streuen.
 * @param {string} datenVerz
 */
function storeOeffnen(datenVerz) {
  const altDaten = process.env.CENTRIC_DATEN;
  const altLog = console.log;
  process.env.CENTRIC_DATEN = datenVerz;
  console.log = () => {};
  try {
    return getStore({ name: "centric", consistency: "strong" });
  } finally {
    console.log = altLog;
    if (altDaten === undefined) delete process.env.CENTRIC_DATEN;
    else process.env.CENTRIC_DATEN = altDaten;
  }
}

/**
 * Kernfunktion: Exportiert den externen Hashketten-Tip aus CENTRIC_ZUSTAND nach `zielVerz`.
 * @param {{zustandVerz: string, zielVerz: string, datenVerz?: string, store?: any, pfeffer: string, erlaubeLeer?: boolean, am?: string}} opt
 */
export async function ankerTipExportieren({
  zustandVerz,
  zielVerz,
  datenVerz,
  store,
  pfeffer,
  erlaubeLeer = false,
  am = new Date().toISOString(),
}) {
  if (!nichtLeer(zustandVerz) || hatPfadTraversale(zustandVerz)) {
    return { ok: false, exitCode: AUSGANG.KONFIG_FEHLER, status: "konfig-fehler", fehler: "Ungültiger Pfad --zustand." };
  }
  if (!nichtLeer(zielVerz) || hatPfadTraversale(zielVerz)) {
    return { ok: false, exitCode: AUSGANG.KONFIG_FEHLER, status: "konfig-fehler", fehler: "Ungültiger Pfad --ziel." };
  }
  if (datenVerz !== undefined && (!nichtLeer(datenVerz) || hatPfadTraversale(datenVerz))) {
    return { ok: false, exitCode: AUSGANG.KONFIG_FEHLER, status: "konfig-fehler", fehler: "Ungültiger Pfad --daten." };
  }
  if (!nichtLeer(pfeffer)) {
    return { ok: false, exitCode: AUSGANG.KONFIG_FEHLER, status: "konfig-fehler", fehler: "CENTRIC_PFEFFER fehlt oder ist leer." };
  }

  let zustand;
  let ziel;
  let daten;
  try {
    zustand = await kanonischerPfad(zustandVerz);
    ziel = await kanonischerPfad(zielVerz);
    daten = datenVerz ? await kanonischerPfad(datenVerz) : undefined;
  } catch (e) {
    return { ok: false, exitCode: AUSGANG.KONFIG_FEHLER, status: "konfig-fehler", fehler: /** @type {Error} */ (e).message };
  }
  if (ueberlappen(ziel, zustand)) {
    return { ok: false, exitCode: AUSGANG.KONFIG_FEHLER, status: "konfig-fehler", fehler: "--ziel darf nicht mit --zustand überlappen." };
  }
  if (daten && ueberlappen(ziel, daten)) {
    return { ok: false, exitCode: AUSGANG.KONFIG_FEHLER, status: "konfig-fehler", fehler: "--ziel darf nicht mit --daten überlappen." };
  }
  if (daten && ueberlappen(zustand, daten)) {
    return { ok: false, exitCode: AUSGANG.KONFIG_FEHLER, status: "konfig-fehler", fehler: "--zustand darf nicht mit --daten überlappen." };
  }

  let anker;
  try {
    anker = await ankerStrengLesen(zustand, pfeffer);
  } catch (e) {
    return { ok: false, exitCode: AUSGANG.PRUEF_FEHLER, status: "fehler", fehler: /** @type {Error} */ (e).message };
  }

  /** @type {"geprueft"|"nicht-angegeben"} */
  let registerPruefung = "nicht-angegeben";
  /** @type {any} */
  let registerStand = null;
  if (daten || store) {
    const ablage = store ?? storeOeffnen(/** @type {string} */ (daten));
    const rr = await registerLesen(ablage);
    if (rr.ok !== true) {
      return { ok: false, exitCode: AUSGANG.PRUEF_FEHLER, status: "fehler", fehler: `Regelregister nicht unversehrt (${rr.grund}).` };
    }
    registerStand = rr;
    registerPruefung = "geprueft";
  }

  if (anker === null) {
    if (registerStand !== null && !registerStand.leer && registerStand.register.historie.length > 0) {
      return {
        ok: false,
        exitCode: AUSGANG.ABWEICHUNG,
        status: "anker-fehlt",
        fehler: "Regelregister enthält Einträge, aber regelregister-anker.json fehlt.",
      };
    }
    let verlauf;
    try {
      verlauf = await verlaufLesenUndPruefen(ziel);
    } catch (e) {
      return { ok: false, exitCode: AUSGANG.PRUEF_FEHLER, status: "fehler", fehler: /** @type {Error} */ (e).message };
    }
    if (verlauf.ok !== true) {
      return { ok: false, exitCode: AUSGANG.PRUEF_FEHLER, status: "fehler", fehler: verlauf.grund };
    }
    if (!verlauf.leer) {
      return {
        ok: false,
        exitCode: AUSGANG.ABWEICHUNG,
        status: "anker-fehlt",
        fehler: `${REGISTER_ANKER_DATEI} fehlt, obwohl ein exportierter Verlauf existiert.`,
      };
    }
    if (registerStand !== null || erlaubeLeer) {
      return { ok: true, exitCode: AUSGANG.OK, status: "kein-anker", geschrieben: false, freigabeStatus: regelregisterFreigabeSpiegel() };
    }
    return { ok: false, exitCode: AUSGANG.PRUEF_FEHLER, status: "anker-fehlt", fehler: `${REGISTER_ANKER_DATEI} fehlt.` };
  }

  if (registerStand !== null) {
    const pr = registerAnkerPruefen(registerStand.register, anker, { pfeffer });
    if (pr.ok !== true) {
      return { ok: false, exitCode: AUSGANG.ABWEICHUNG, status: "abweichend", fehler: pr.grund };
    }
    if (anker.anzahl !== registerStand.register.historie.length) {
      return {
        ok: false,
        exitCode: AUSGANG.ABWEICHUNG,
        status: "abweichend",
        fehler: "Anker-Eintragszahl weicht vom Regelregister ab.",
      };
    }
  }

  let verlauf;
  try {
    verlauf = await verlaufLesenUndPruefen(ziel);
  } catch (e) {
    return { ok: false, exitCode: AUSGANG.PRUEF_FEHLER, status: "fehler", fehler: /** @type {Error} */ (e).message };
  }
  if (verlauf.ok !== true) {
    return { ok: false, exitCode: AUSGANG.PRUEF_FEHLER, status: "fehler", fehler: verlauf.grund };
  }

  if (!verlauf.leer && verlauf.letzter !== null) {
    const vergleich = ankerGegenVerlaufPruefen(anker, verlauf.eintraege);
    if (vergleich.ok !== true) {
      return { ok: false, exitCode: AUSGANG.ABWEICHUNG, status: "abweichend", fehler: vergleich.grund };
    }
    if (!vergleich.voraus) {
      return {
        ok: true,
        exitCode: AUSGANG.OK,
        status: "bereits-aktuell",
        geschrieben: false,
        anzahl: verlauf.letzter.anzahl,
        nr: verlauf.letzter.nr,
        kopfHash: verlauf.letzter.kopfHash,
        tipHash: verlauf.letzter.tipHash,
        registerPruefung,
        freigabeStatus: regelregisterFreigabeSpiegel(),
      };
    }
  }

  const nr = verlauf.leer ? 1 : verlauf.eintraege.length + 1;
  const vorherTipHash = verlauf.leer ? NULL_HASH : verlauf.letzter.tipHash;
  const tip = tipErzeugen(anker, { nr, vorherTipHash, erstelltAm: am, registerPruefung });
  const basisRoh = verlauf.roh ? (verlauf.roh.endsWith("\n") ? verlauf.roh : `${verlauf.roh}\n`) : "";
  const neuerVerlauf = `${basisRoh}${JSON.stringify(tip)}\n`;
  try {
    await dateiAtomarSchreiben(path.join(ziel, VERLAUF_DATEI), neuerVerlauf);
    await dateiAtomarSchreiben(path.join(ziel, TIP_DATEI), `${JSON.stringify(tip, null, 2)}\n`);
  } catch (e) {
    return { ok: false, exitCode: AUSGANG.PRUEF_FEHLER, status: "fehler", fehler: /** @type {Error} */ (e).message };
  }

  return {
    ok: true,
    exitCode: AUSGANG.OK,
    status: "exportiert",
    geschrieben: true,
    anzahl: tip.anzahl,
    nr: tip.nr,
    kopfHash: tip.kopfHash,
    tipHash: tip.tipHash,
    registerPruefung,
    freigabeStatus: regelregisterFreigabeSpiegel(),
  };
}

/**
 * Kernfunktion: Prüft den exportierten Verlauf (immer) sowie optional den laufenden
 * Anker (`zustandVerz` + `pfeffer`) und das Regelregister (`datenVerz`/`store`).
 * @param {{zielVerz: string, zustandVerz?: string, datenVerz?: string, store?: any, pfeffer?: string, ohneSchluessel?: boolean, erlaubeLeer?: boolean}} opt
 */
export async function ankerTipPruefen({
  zielVerz,
  zustandVerz,
  datenVerz,
  store,
  pfeffer,
  ohneSchluessel = false,
  erlaubeLeer = false,
}) {
  if (!nichtLeer(zielVerz) || hatPfadTraversale(zielVerz)) {
    return { ok: false, exitCode: AUSGANG.KONFIG_FEHLER, status: "konfig-fehler", fehler: "Ungültiger Pfad --ziel." };
  }
  if (zustandVerz !== undefined && (!nichtLeer(zustandVerz) || hatPfadTraversale(zustandVerz))) {
    return { ok: false, exitCode: AUSGANG.KONFIG_FEHLER, status: "konfig-fehler", fehler: "Ungültiger Pfad --zustand." };
  }
  if (datenVerz !== undefined && (!nichtLeer(datenVerz) || hatPfadTraversale(datenVerz))) {
    return { ok: false, exitCode: AUSGANG.KONFIG_FEHLER, status: "konfig-fehler", fehler: "Ungültiger Pfad --daten." };
  }
  if (ohneSchluessel && (zustandVerz || datenVerz || store)) {
    return { ok: false, exitCode: AUSGANG.KONFIG_FEHLER, status: "konfig-fehler", fehler: "--ohne-schluessel ist nur für die reine Verlaufsprüfung ohne --zustand/--daten zulässig." };
  }
  if ((datenVerz || store) && !zustandVerz) {
    return { ok: false, exitCode: AUSGANG.KONFIG_FEHLER, status: "konfig-fehler", fehler: "--daten erfordert --zustand für die Anker- und Registerprüfung." };
  }
  if (zustandVerz && !nichtLeer(pfeffer)) {
    return { ok: false, exitCode: AUSGANG.KONFIG_FEHLER, status: "konfig-fehler", fehler: "CENTRIC_PFEFFER fehlt für die HMAC-Ankerprüfung." };
  }

  let ziel;
  let zustand;
  let daten;
  try {
    ziel = await kanonischerPfad(zielVerz);
    zustand = zustandVerz ? await kanonischerPfad(zustandVerz) : undefined;
    daten = datenVerz ? await kanonischerPfad(datenVerz) : undefined;
  } catch (e) {
    return { ok: false, exitCode: AUSGANG.KONFIG_FEHLER, status: "konfig-fehler", fehler: /** @type {Error} */ (e).message };
  }
  if (zustand && ueberlappen(ziel, zustand)) {
    return { ok: false, exitCode: AUSGANG.KONFIG_FEHLER, status: "konfig-fehler", fehler: "--ziel darf nicht mit --zustand überlappen." };
  }
  if (daten && ueberlappen(ziel, daten)) {
    return { ok: false, exitCode: AUSGANG.KONFIG_FEHLER, status: "konfig-fehler", fehler: "--ziel darf nicht mit --daten überlappen." };
  }
  if (zustand && daten && ueberlappen(zustand, daten)) {
    return { ok: false, exitCode: AUSGANG.KONFIG_FEHLER, status: "konfig-fehler", fehler: "--zustand darf nicht mit --daten überlappen." };
  }

  let verlauf;
  try {
    verlauf = await verlaufLesenUndPruefen(ziel);
  } catch (e) {
    return { ok: false, exitCode: AUSGANG.PRUEF_FEHLER, status: "fehler", fehler: /** @type {Error} */ (e).message };
  }
  if (verlauf.ok !== true) {
    return { ok: false, exitCode: AUSGANG.PRUEF_FEHLER, status: "fehler", fehler: verlauf.grund };
  }
  if (verlauf.leer || verlauf.letzter === null) {
    if (erlaubeLeer) {
      return { ok: true, exitCode: AUSGANG.OK, status: "leer", signaturGeprueft: false, eintraege: 0, freigabeStatus: regelregisterFreigabeSpiegel() };
    }
    return { ok: false, exitCode: AUSGANG.PRUEF_FEHLER, status: "verlauf-fehlt", fehler: `${VERLAUF_DATEI} fehlt.` };
  }

  const tip = verlauf.letzter;
  if (!zustand) {
    return {
      ok: true,
      exitCode: AUSGANG.OK,
      status: "nur-kette",
      signaturGeprueft: false,
      eintraege: verlauf.eintraege.length,
      anzahl: tip.anzahl,
      kopfHash: tip.kopfHash,
      tipHash: tip.tipHash,
      freigabeStatus: regelregisterFreigabeSpiegel(),
    };
  }

  let anker;
  try {
    anker = await ankerStrengLesen(zustand, /** @type {string} */ (pfeffer));
  } catch (e) {
    return { ok: false, exitCode: AUSGANG.PRUEF_FEHLER, status: "fehler", fehler: /** @type {Error} */ (e).message };
  }
  if (anker === null) {
    return {
      ok: false,
      exitCode: AUSGANG.ABWEICHUNG,
      status: "anker-fehlt",
      fehler: `${REGISTER_ANKER_DATEI} fehlt, obwohl ein exportierter Verlauf existiert.`,
    };
  }
  const abgleich = ankerGegenVerlaufPruefen(anker, verlauf.eintraege);
  if (abgleich.ok !== true) {
    return { ok: false, exitCode: AUSGANG.ABWEICHUNG, status: "abweichend", fehler: abgleich.grund };
  }

  let registerPruefung = "nicht-angegeben";
  if (daten || store) {
    const ablage = store ?? storeOeffnen(/** @type {string} */ (daten));
    const rr = await registerLesen(ablage);
    if (rr.ok !== true) {
      return { ok: false, exitCode: AUSGANG.PRUEF_FEHLER, status: "fehler", fehler: `Regelregister nicht unversehrt (${rr.grund}).` };
    }
    const pr = registerAnkerPruefen(rr.register, anker, { pfeffer });
    if (pr.ok !== true) {
      return { ok: false, exitCode: AUSGANG.ABWEICHUNG, status: "abweichend", fehler: pr.grund };
    }
    if (anker.anzahl !== rr.register.historie.length) {
      return { ok: false, exitCode: AUSGANG.ABWEICHUNG, status: "abweichend", fehler: "Anker-Eintragszahl weicht vom Regelregister ab." };
    }
    registerPruefung = "geprueft";
  }

  return {
    ok: true,
    exitCode: AUSGANG.OK,
    status: abgleich.voraus ? "ok-voraus" : "ok",
    signaturGeprueft: true,
    registerPruefung,
    eintraege: verlauf.eintraege.length,
    anzahl: tip.anzahl,
    ankerAnzahl: anker.anzahl,
    kopfHash: tip.kopfHash,
    tipHash: tip.tipHash,
    freigabeStatus: regelregisterFreigabeSpiegel(),
  };
}

/** @param {string[]} argv */
export function argumenteParsen(argv) {
  let befehl = "";
  let json = false;
  let hilfe = false;
  let erlaubeLeer = false;
  let ohneSchluessel = false;
  /** @type {string | undefined} */
  let zustand;
  /** @type {string | undefined} */
  let ziel;
  /** @type {string | undefined} */
  let daten;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--hilfe" || a === "-h") hilfe = true;
    else if (a === "--json") json = true;
    else if (a === "--erlaube-leer") erlaubeLeer = true;
    else if (a === "--ohne-schluessel") ohneSchluessel = true;
    else if (a === "--zustand" || a === "--ziel" || a === "--daten") {
      const wert = argv[++i];
      if (!wert || wert.startsWith("--")) return { ok: false, fehler: `${a} benötigt einen Pfad.` };
      if (a === "--zustand") zustand = wert;
      else if (a === "--ziel") ziel = wert;
      else daten = wert;
    } else if (!befehl && (a === "exportieren" || a === "pruefen")) {
      befehl = a;
    } else {
      return { ok: false, fehler: `Unbekanntes Argument: ${a}` };
    }
  }
  if (!hilfe && !befehl) return { ok: false, fehler: "Befehl fehlt (exportieren | pruefen)." };
  return { ok: true, befehl, json, hilfe, erlaubeLeer, ohneSchluessel, zustand, ziel, daten };
}

/** @param {any} erg */
function alsText(erg) {
  const teile = [`Regelregister-Anker: ${erg.ok ? "OK" : "ABGELEHNT"} (${erg.status})`];
  if (typeof erg.anzahl === "number") teile.push(`Anzahl: ${erg.anzahl}`);
  if (typeof erg.kopfHash === "string") teile.push(`Kopf: ${erg.kopfHash.slice(0, 16)}…`);
  if (typeof erg.signaturGeprueft === "boolean") teile.push(`HMAC: ${erg.signaturGeprueft ? "geprueft" : "nein"}`);
  if (erg.freigabeStatus && typeof erg.freigabeStatus === "object") {
    const fs = erg.freigabeStatus;
    const rrText = fs.notAusRegelregister ? "Not-Aus" : (fs.regelregisterWirksam ? "aktiv" : "aus");
    const lwText = fs.notAusLoeschwirkung ? "Not-Aus" : (fs.loeschwirkungFreigegeben ? "aktiv" : "aus");
    teile.push(`Freigaben: Register=${rrText} (${fs.quelleRegelregister}), Loeschwirkung=${lwText} (${fs.quelleLoeschwirkung})`);
  }
  if (erg.fehler) teile.push(`Fehler: ${erg.fehler}`);
  return teile.join(" | ");
}

/**
 * CLI-Einstiegspunkt.
 * @param {string[]} [argv]
 * @param {{env?: Record<string, string | undefined>, schreibenAus?: (s: string) => void, fehlerAus?: (s: string) => void}} [io]
 */
export async function main(
  argv = process.argv.slice(2),
  { env = process.env, schreibenAus = (s) => process.stdout.write(`${s}\n`), fehlerAus = (s) => process.stderr.write(`${s}\n`) } = {},
) {
  const p = argumenteParsen(argv);
  if (!p.ok) {
    fehlerAus(`FEHLER: ${p.fehler}`);
    return AUSGANG.KONFIG_FEHLER;
  }
  if (p.hilfe) {
    schreibenAus(HILFETEXT);
    return AUSGANG.OK;
  }
  const erg = p.befehl === "exportieren"
    ? await ankerTipExportieren({
      zustandVerz: p.zustand ?? "",
      zielVerz: p.ziel ?? "",
      datenVerz: p.daten,
      pfeffer: env.CENTRIC_PFEFFER ?? "",
      erlaubeLeer: p.erlaubeLeer,
    })
    : await ankerTipPruefen({
      zielVerz: p.ziel ?? "",
      zustandVerz: p.zustand,
      datenVerz: p.daten,
      pfeffer: env.CENTRIC_PFEFFER,
      ohneSchluessel: p.ohneSchluessel,
      erlaubeLeer: p.erlaubeLeer,
    });
  const ausgabe = erg && typeof erg === "object" && "freigabeStatus" in erg
    ? erg
    : { ...erg, freigabeStatus: regelregisterFreigabeSpiegel() };
  schreibenAus(p.json ? JSON.stringify(ausgabe) : alsText(ausgabe));
  return ausgabe.exitCode;
}

const istDirekt = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (istDirekt) {
  main().then((code) => { process.exitCode = code; }).catch((e) => {
    process.stderr.write(`FEHLER: ${String(e && e.message ? e.message : e)}\n`);
    process.exitCode = AUSGANG.PRUEF_FEHLER;
  });
}
