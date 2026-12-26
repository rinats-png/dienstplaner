#!/usr/bin/env node
/* ==========================================================================
   SICHERUNG-STATUS-PROJEKTION (SURGE-W66 / W57 P2-3)

   Schreibt eine minimale, streng geprüfte JSON-Projektion der letzten
   erfolgreichen Sicherung außer Haus atomar (tmp + fsync + rename, Modus 0600)
   nach `<zustandDir>/sicherung-status/letzte-erfolgreiche.json`.

   Hintergrund:
     Der Anwendungscontainer hängt laut `deploy/haertung-soll.json` exakt zwei
     Bind-Mounts ein (`./data:/data` und `./zustand:/zustand`). Ein dritter
     Bind-Mount für `~/sicherung` würde gegen `deploy/haertung-pruefen.py`
     verstoßen. Analog zu `widerrufbuch-status.json` legt der Host-Sicherungsjob
     daher nur eine minimale, geheimnis- und PII-freie Projektion im
     Zustandsverzeichnis ab, die `server/lib/gesund.mjs` über
     `CENTRIC_SICHERUNG_STATUS=/zustand/sicherung-status/letzte-erfolgreiche.json`
     auswertet.

   Sicherheitsgarantien:
     - Strikte Allowlist der Ausgabefelder: `zeit`, `ok`, `dateien`, `snapshotKurz`
     - Strenge UTC-ISO-8601-Kalenderprüfung für `zeit`
     - Größenlimit für Eingabe (≤ 4 KiB) und Projektion (≤ 512 B)
     - Verweigert Geheimnis-/PII-Schlüssel und -Muster in der Eingabe
     - Verweigert Pfadtraversale (`..`, NUL-Bytes) und Symlinks auf jeder Ebene
     - Atomarer Schreibvorgang (`O_CREAT | O_EXCL | O_NOFOLLOW`, `chmod 0600`,
       `fsync` auf Datei, `rename`, `fsync` auf Zielverzeichnis)
     - Keine Rohwerte, Pfade oder Geheimnisse in Fehlermeldungen/Logs
   ========================================================================== */

import { constants as fsConstants } from "node:fs";
import { lstat, mkdir, open, realpath, rename, rm } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const STATUS_UNTERORDNER = "sicherung-status";
export const STATUS_DATEINAME = "letzte-erfolgreiche.json";
export const CONTAINER_STATUS_PFAD = `/zustand/${STATUS_UNTERORDNER}/${STATUS_DATEINAME}`;
export const MAX_EINGABE_BYTES = 4096;
export const MAX_PROJEKTION_BYTES = 512;
export const MAX_DATEIEN_ZAHL = 1_000_000_000;

const ISO_UTC_MUSTER = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/;
const SNAPSHOT_KURZ_MUSTER = /^[0-9a-f]{8,16}$/;
const SNAPSHOT_VOLL_MUSTER = /^[0-9a-f]{8,64}$/;

const VERBOTENE_SCHLUESSEL_MUSTER =
  /(?:passwort|password|secret|geheim|pfeffer|token|api[_-]?key|private[_-]?key|authorization|cookie|iban|steuer|sozialversicherung|e[_-]?mail|^mail$|telefon|adresse|vorname|nachname|klarname|restic_password|^aws_|^b2_|webhook|dsn)/i;

const VERBOTENE_WERT_MUSTER = [
  /-----BEGIN\s+[A-Z0-9 ]+-----/i,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/i,
  /[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@/i,
  /[^\s@]+@[a-z0-9.-]+\.[a-z]{2,}/i,
  /\b(?:re|sk|rk|ghp|ghs|xoxb|xoxp)_[A-Za-z0-9_]{12,}\b/,
];

/** Fehlerklasse mit festem, geheimnisfreiem Fehlercode und statischer Meldung. */
export class ProjektionsFehler extends Error {
  /** @param {string} code @param {string} nachricht */
  constructor(code, nachricht) {
    super(nachricht);
    this.name = "ProjektionsFehler";
    this.code = code;
  }
}

function istEinfachesObjekt(x) {
  if (x === null || typeof x !== "object" || Array.isArray(x)) return false;
  const proto = Object.getPrototypeOf(x);
  return proto === Object.prototype || proto === null;
}

/**
 * Prüft einen Pfad auf NUL-Bytes, leere Eingabe oder `..`-Pfadtraversale.
 * @param {unknown} pfad
 */
export function hatPfadTraversale(pfad) {
  if (typeof pfad !== "string") return true;
  const roh = pfad.trim();
  if (roh === "" || roh.includes("\0") || /%2e%2e/i.test(roh)) return true;
  const teile = roh.split(/[\\/]+/);
  return teile.includes("..");
}

/**
 * Strenge UTC-ISO-8601-Prüfung inkl. echter Kalendervalidierung (kein 30. Februar etc.).
 * @param {unknown} wert
 */
export function istGueltigeIsoZeit(wert) {
  if (typeof wert !== "string") return false;
  const m = ISO_UTC_MUSTER.exec(wert);
  if (!m) return false;
  const jahr = Number(m[1]);
  const monat = Number(m[2]);
  const tag = Number(m[3]);
  const stunde = Number(m[4]);
  const minute = Number(m[5]);
  const sekunde = Number(m[6]);
  const ms = m[7] ? Number(m[7].padEnd(3, "0")) : 0;
  if (jahr < 2000 || jahr > 2100) return false;
  if (monat < 1 || monat > 12 || tag < 1 || tag > 31) return false;
  if (stunde > 23 || minute > 59 || sekunde > 59) return false;
  const utcMs = Date.UTC(jahr, monat - 1, tag, stunde, minute, sekunde, ms);
  if (!Number.isFinite(utcMs) || !Number.isFinite(Date.parse(wert))) return false;
  const d = new Date(utcMs);
  return (
    d.getUTCFullYear() === jahr &&
    d.getUTCMonth() + 1 === monat &&
    d.getUTCDate() === tag &&
    d.getUTCHours() === stunde &&
    d.getUTCMinutes() === minute &&
    d.getUTCSeconds() === sekunde
  );
}

/**
 * Prüft rekursiv auf verbotene Geheimnis-/PII-Feldnamen oder -Werte.
 * @param {unknown} wurzel
 */
export function enthaeltGeheimnisOderPii(wurzel) {
  const gesehen = new Set();
  let knoten = 0;
  const pruefen = (/** @type {unknown} */ wert, /** @type {number} */ tiefe) => {
    if (tiefe > 8 || ++knoten > 128) return true;
    if (typeof wert === "string") {
      if (wert.includes("\0")) return true;
      return VERBOTENE_WERT_MUSTER.some((re) => re.test(wert));
    }
    if (!wert || typeof wert !== "object") return false;
    if (gesehen.has(wert)) return true;
    gesehen.add(wert);
    if (Array.isArray(wert)) return wert.some((e) => pruefen(e, tiefe + 1));
    for (const [schluessel, kind] of Object.entries(wert)) {
      if (VERBOTENE_SCHLUESSEL_MUSTER.test(schluessel)) return true;
      if (pruefen(kind, tiefe + 1)) return true;
    }
    return false;
  };
  return pruefen(wurzel, 0);
}

/**
 * Erzeugt und validiert das minimale Projektionsobjekt (`zeit`, `ok`, `dateien`, `snapshotKurz`).
 * Verwirft fehlerhafte Läufe (`ok: false` / `ergebnis !== "ok"`), damit `letzte-erfolgreiche.json`
 * niemals durch einen fehlgeschlagenen Lauf überschrieben wird.
 * @param {unknown} roh
 * @returns {{ zeit: string, ok: true, dateien: number, snapshotKurz: string }}
 */
export function baueSicherungStatusProjektion(roh) {
  if (!istEinfachesObjekt(roh)) {
    throw new ProjektionsFehler("UNGUELTIGE_EINGABE", "Eingabe muss ein JSON-Objekt sein");
  }
  const eingabeText = JSON.stringify(roh);
  if (typeof eingabeText !== "string" || Buffer.byteLength(eingabeText, "utf8") > MAX_EINGABE_BYTES) {
    throw new ProjektionsFehler("EINGABE_ZU_GROSS", "Eingabe überschreitet die zulässige Größe");
  }
  if (enthaeltGeheimnisOderPii(roh)) {
    throw new ProjektionsFehler("GEHEIMNIS_ODER_PII", "Eingabe enthält unzulässige Geheimnis- oder PII-Merkmale");
  }
  const o = /** @type {Record<string, unknown>} */ (roh);

  if (!istGueltigeIsoZeit(o.zeit)) {
    throw new ProjektionsFehler("UNGUELTIGE_ZEIT", "Feld zeit muss ein gültiger UTC-ISO-8601-Zeitstempel sein");
  }

  if (Object.hasOwn(o, "ok")) {
    if (typeof o.ok !== "boolean") {
      throw new ProjektionsFehler("UNGUELTIGES_OK", "Feld ok muss ein Wahrheitswert sein");
    }
    if (o.ok !== true) {
      throw new ProjektionsFehler("NICHT_ERFOLGREICH", "Fehlgeschlagener Lauf darf letzte-erfolgreiche.json nicht überschreiben");
    }
  } else if (Object.hasOwn(o, "ergebnis") && o.ergebnis !== "ok") {
    throw new ProjektionsFehler("NICHT_ERFOLGREICH", "Lauf ohne ergebnis=ok darf letzte-erfolgreiche.json nicht überschreiben");
  }

  if (typeof o.dateien !== "number" || !Number.isInteger(o.dateien) || o.dateien < 0 || o.dateien > MAX_DATEIEN_ZAHL) {
    throw new ProjektionsFehler("UNGUELTIGE_DATEIEN", "Feld dateien muss eine nichtnegative Ganzzahl im zulässigen Bereich sein");
  }

  const rohVoll = o.snapshot_id ?? o.snapshotId;
  if (rohVoll !== undefined && (typeof rohVoll !== "string" || !SNAPSHOT_VOLL_MUSTER.test(rohVoll))) {
    throw new ProjektionsFehler("UNGUELTIGER_SNAPSHOT", "Feld snapshot_id hat kein gültiges Hex-Format");
  }

  let snapshotKurz = "";
  if (o.snapshotKurz !== undefined) {
    if (typeof o.snapshotKurz !== "string" || !SNAPSHOT_KURZ_MUSTER.test(o.snapshotKurz)) {
      throw new ProjektionsFehler("UNGUELTIGER_SNAPSHOT", "Feld snapshotKurz muss 8 bis 16 kleingeschriebene Hex-Zeichen enthalten");
    }
    if (typeof rohVoll === "string" && !rohVoll.startsWith(o.snapshotKurz)) {
      throw new ProjektionsFehler("UNGUELTIGER_SNAPSHOT", "Feld snapshotKurz widerspricht snapshot_id");
    }
    snapshotKurz = o.snapshotKurz;
  } else if (typeof rohVoll === "string") {
    snapshotKurz = rohVoll.slice(0, 8);
  } else {
    throw new ProjektionsFehler("UNGUELTIGER_SNAPSHOT", "Snapshot-Kennung fehlt (snapshotKurz oder snapshot_id erforderlich)");
  }

  const projektion = {
    zeit: /** @type {string} */ (o.zeit),
    ok: /** @type {const} */ (true),
    dateien: o.dateien,
    snapshotKurz,
  };
  const ausgabe = `${JSON.stringify(projektion)}\n`;
  if (Buffer.byteLength(ausgabe, "utf8") > MAX_PROJEKTION_BYTES) {
    throw new ProjektionsFehler("PROJEKTION_ZU_GROSS", "Projektion überschreitet die zulässige Dateigröße");
  }
  return projektion;
}

/**
 * Liest eine JSON-Eingabedatei fail-closed ohne Symlink-Folge und mit strikter Größenprüfung.
 * @param {string} eingabeDatei
 */
export async function leseEingabeSicher(eingabeDatei) {
  if (hatPfadTraversale(eingabeDatei)) {
    throw new ProjektionsFehler("PFADTRAVERSALE", "Pfadtraversale im Eingabepfad verweigert");
  }
  const aufgeloest = path.resolve(eingabeDatei);
  let st;
  try {
    st = await lstat(aufgeloest);
  } catch (e) {
    const code = e && /** @type {NodeJS.ErrnoException} */ (e).code;
    if (code === "ENOENT") throw new ProjektionsFehler("EINGABE_FEHLT", "Eingabedatei existiert nicht");
    throw new ProjektionsFehler("EINGABE_UNLESBAR", "Eingabedatei kann nicht geprüft werden");
  }
  if (st.isSymbolicLink()) {
    throw new ProjektionsFehler("SYMLINK_VERWEIGERT", "Eingabedatei darf kein symbolischer Link sein");
  }
  if (!st.isFile()) {
    throw new ProjektionsFehler("KEINE_REGULAERE_DATEI", "Eingabedatei muss eine reguläre Datei sein");
  }
  if (st.size <= 0 || st.size > MAX_EINGABE_BYTES) {
    throw new ProjektionsFehler("EINGABE_ZU_GROSS", "Eingabedatei ist leer oder überschreitet die Größengrenze");
  }

  const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW || 0);
  let fh;
  try {
    fh = await open(aufgeloest, flags);
  } catch (e) {
    const code = e && /** @type {NodeJS.ErrnoException} */ (e).code;
    if (code === "ELOOP") throw new ProjektionsFehler("SYMLINK_VERWEIGERT", "Eingabedatei darf kein symbolischer Link sein");
    throw new ProjektionsFehler("EINGABE_UNLESBAR", "Eingabedatei kann nicht geöffnet werden");
  }
  let text;
  try {
    const fst = await fh.stat();
    if (!fst.isFile()) {
      throw new ProjektionsFehler("KEINE_REGULAERE_DATEI", "Geöffnete Eingabe ist keine reguläre Datei");
    }
    if (fst.size <= 0 || fst.size > MAX_EINGABE_BYTES) {
      throw new ProjektionsFehler("EINGABE_ZU_GROSS", "Eingabedatei ist leer oder überschreitet die Größengrenze");
    }
    const buf = await fh.readFile();
    if (buf.byteLength <= 0 || buf.byteLength > MAX_EINGABE_BYTES) {
      throw new ProjektionsFehler("EINGABE_ZU_GROSS", "Gelesene Eingabe überschreitet die Größengrenze");
    }
    text = buf.toString("utf8");
  } finally {
    await fh.close();
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new ProjektionsFehler("UNGUELTIGES_JSON", "Eingabedatei enthält kein gültiges JSON");
  }
}

/**
 * Prüft `zustandDir` und seine Pfadkomponenten auf Symlinks.
 * @param {string} zustandAufgeloest
 */
async function pruefeZustandVerzeichnisOhneSymlink(zustandAufgeloest) {
  let st;
  try {
    st = await lstat(zustandAufgeloest);
  } catch (e) {
    const code = e && /** @type {NodeJS.ErrnoException} */ (e).code;
    if (code === "ENOENT") throw new ProjektionsFehler("ZUSTAND_FEHLT", "Zustandsverzeichnis existiert nicht");
    throw new ProjektionsFehler("ZUSTAND_UNZUGAENGLICH", "Zustandsverzeichnis kann nicht geprüft werden");
  }
  if (st.isSymbolicLink()) {
    throw new ProjektionsFehler("SYMLINK_VERWEIGERT", "Zustandsverzeichnis darf kein symbolischer Link sein");
  }
  if (!st.isDirectory()) {
    throw new ProjektionsFehler("KEIN_VERZEICHNIS", "Zustandspfad ist kein Verzeichnis");
  }

  const tmpBasis = path.resolve(tmpdir());
  const unterTmp = zustandAufgeloest === tmpBasis || zustandAufgeloest.startsWith(`${tmpBasis}${path.sep}`);
  const startBasis = unterTmp ? tmpBasis : path.parse(zustandAufgeloest).root;
  const relativ = path.relative(startBasis, zustandAufgeloest);
  const segmente = relativ ? relativ.split(path.sep).filter(Boolean) : [];
  let laufPfad = startBasis;
  for (const seg of segmente) {
    laufPfad = path.join(laufPfad, seg);
    const teilStat = await lstat(laufPfad);
    if (teilStat.isSymbolicLink()) {
      throw new ProjektionsFehler("SYMLINK_VERWEIGERT", "Pfad zum Zustandsverzeichnis enthält einen symbolischen Link");
    }
    if (!teilStat.isDirectory()) {
      throw new ProjektionsFehler("KEIN_VERZEICHNIS", "Pfadkomponente zum Zustandsverzeichnis ist kein Verzeichnis");
    }
  }
}

/**
 * Synchronisiert das Verzeichnis auf den Datenträger, damit `rename(2)` absturzsicher persistiert ist.
 * @param {string} verzeichnis
 */
async function verzeichnisSync(verzeichnis) {
  const dirFlags = fsConstants.O_RDONLY | (fsConstants.O_DIRECTORY || 0) | (fsConstants.O_NOFOLLOW || 0);
  let dfh;
  try {
    dfh = await open(verzeichnis, dirFlags);
    await dfh.sync();
  } catch {
    /* Auf Dateisystemen ohne Verzeichnis-fsync bestmöglich; Datei-fsync lief bereits zwingend. */
  } finally {
    if (dfh) await dfh.close();
  }
}

/**
 * Schreibt `<zustandDir>/sicherung-status/letzte-erfolgreiche.json` atomar mit Modus `0600`.
 * @param {{ zustandDir: string, status?: unknown, eingabeDatei?: string, dateiname?: string }} optionen
 * @returns {Promise<{ zielPfad: string, projektion: { zeit: string, ok: true, dateien: number, snapshotKurz: string }, bytes: number }>}
 */
export async function schreibeSicherungStatusProjektion({ zustandDir, status, eingabeDatei, dateiname = STATUS_DATEINAME }) {
  if (hatPfadTraversale(zustandDir)) {
    throw new ProjektionsFehler("PFADTRAVERSALE", "Pfadtraversale im Zustandsverzeichnis verweigert");
  }
  if (typeof dateiname !== "string" || hatPfadTraversale(dateiname) || dateiname !== STATUS_DATEINAME) {
    throw new ProjektionsFehler("PFADTRAVERSALE", "Abweichender Zieldateiname verweigert");
  }
  if (status === undefined && !eingabeDatei) {
    throw new ProjektionsFehler("EINGABE_FEHLT", "Weder Statusobjekt noch Eingabedatei angegeben");
  }
  if (status !== undefined && eingabeDatei) {
    throw new ProjektionsFehler("AUFRUF_MEHRDEUTIG", "Entweder Statusobjekt oder Eingabedatei angeben, nicht beides");
  }

  const roh = eingabeDatei ? await leseEingabeSicher(eingabeDatei) : status;
  const projektion = baueSicherungStatusProjektion(roh);
  const inhalt = `${JSON.stringify(projektion)}\n`;
  const bytes = Buffer.byteLength(inhalt, "utf8");
  if (bytes > MAX_PROJEKTION_BYTES) {
    throw new ProjektionsFehler("PROJEKTION_ZU_GROSS", "Projektion überschreitet die zulässige Dateigröße");
  }

  const zustandAufgeloest = path.resolve(zustandDir);
  await pruefeZustandVerzeichnisOhneSymlink(zustandAufgeloest);
  const zustandEcht = await realpath(zustandAufgeloest);

  const statusVerz = path.join(zustandAufgeloest, STATUS_UNTERORDNER);
  let verzStat = null;
  try {
    verzStat = await lstat(statusVerz);
  } catch (e) {
    const code = e && /** @type {NodeJS.ErrnoException} */ (e).code;
    if (code !== "ENOENT") {
      throw new ProjektionsFehler("VERZEICHNIS_FEHLER", "Statusverzeichnis kann nicht geprüft werden");
    }
  }
  if (!verzStat) {
    await mkdir(statusVerz, { mode: 0o700 });
    verzStat = await lstat(statusVerz);
  }
  if (verzStat.isSymbolicLink()) {
    throw new ProjektionsFehler("SYMLINK_VERWEIGERT", "Statusverzeichnis darf kein symbolischer Link sein");
  }
  if (!verzStat.isDirectory()) {
    throw new ProjektionsFehler("KEIN_VERZEICHNIS", "Statusverzeichnis ist kein reguläres Verzeichnis");
  }
  const statusVerzEcht = await realpath(statusVerz);
  if (statusVerzEcht !== path.join(zustandEcht, STATUS_UNTERORDNER)) {
    throw new ProjektionsFehler("SYMLINK_VERWEIGERT", "Statusverzeichnis löst außerhalb des Zustandsverzeichnisses auf");
  }

  const zielPfad = path.join(statusVerz, STATUS_DATEINAME);
  if (path.relative(zustandAufgeloest, zielPfad) !== path.join(STATUS_UNTERORDNER, STATUS_DATEINAME)) {
    throw new ProjektionsFehler("PFADTRAVERSALE", "Zielpfad liegt außerhalb des erwarteten Projektionsorts");
  }

  const pruefeZielKeinSymlink = async () => {
    let zielStat = null;
    try {
      zielStat = await lstat(zielPfad);
    } catch (e) {
      const code = e && /** @type {NodeJS.ErrnoException} */ (e).code;
      if (code === "ENOENT") return;
      throw new ProjektionsFehler("ZIEL_FEHLER", "Zieldatei kann nicht geprüft werden");
    }
    if (zielStat.isSymbolicLink()) {
      throw new ProjektionsFehler("SYMLINK_VERWEIGERT", "Zieldatei darf kein symbolischer Link sein");
    }
    if (!zielStat.isFile()) {
      throw new ProjektionsFehler("KEINE_REGULAERE_DATEI", "Zielpfad existiert bereits als Nicht-Datei");
    }
  };

  await pruefeZielKeinSymlink();

  const tmpName = `.${STATUS_DATEINAME}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  const tmpPfad = path.join(statusVerz, tmpName);
  const schreibFlags =
    fsConstants.O_WRONLY |
    fsConstants.O_CREAT |
    fsConstants.O_EXCL |
    (fsConstants.O_NOFOLLOW || 0);

  let fh;
  try {
    fh = await open(tmpPfad, schreibFlags, 0o600);
    try {
      await fh.chmod(0o600);
      await fh.writeFile(inhalt, "utf8");
      await fh.sync();
    } finally {
      await fh.close();
    }
    await pruefeZielKeinSymlink();
    await rename(tmpPfad, zielPfad);
    await verzeichnisSync(statusVerz);
  } catch (e) {
    await rm(tmpPfad, { force: true }).catch(() => {});
    if (e instanceof ProjektionsFehler) throw e;
    const code = e && /** @type {NodeJS.ErrnoException} */ (e).code;
    if (code === "ELOOP") {
      throw new ProjektionsFehler("SYMLINK_VERWEIGERT", "Temporärdatei traf auf einen symbolischen Link");
    }
    throw new ProjektionsFehler("SCHREIBFEHLER", "Atomarer Schreibvorgang der Statusprojektion fehlgeschlagen");
  }

  return { zielPfad, projektion, bytes };
}

/**
 * CLI-Einstiegspunkt (ohne Ausgabe von Pfaden, Rohwerten oder Geheimnissen).
 * @param {{ argv: string[], env?: Record<string, string|undefined>, stdout?: (z: string) => void, stderr?: (z: string) => void }} o
 * @returns {Promise<number>}
 */
export async function cliLauf({
  argv,
  env = process.env,
  stdout = (z) => console.log(z),
  stderr = (z) => console.error(z),
}) {
  /** @type {Record<string, string>} */
  const opts = {};
  const erlaubt = new Set(["--zustand", "--eingabe", "--zeit", "--dateien", "--snapshot-kurz", "--snapshot-id", "--ok"]);

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--hilfe" || arg === "-h") {
      stdout(
        "Aufruf: sicherung-status-projektion.mjs --zustand <VERZ> (--eingabe <JSON> | --zeit <UTC-ISO> --dateien <N> --snapshot-kurz|--snapshot-id <HEX> [--ok true])",
      );
      return 0;
    }
    if (!erlaubt.has(arg) || i + 1 >= argv.length || Object.hasOwn(opts, arg)) {
      stderr("SICHERUNG-STATUS-PROJEKTION fehler=AUFRUF_UNGUELTIG");
      return 2;
    }
    opts[arg] = argv[++i];
  }

  const zustandDir = opts["--zustand"] ?? (env.CENTRIC_ZUSTAND ? String(env.CENTRIC_ZUSTAND).trim() : "");
  if (!zustandDir) {
    stderr("SICHERUNG-STATUS-PROJEKTION fehler=ZUSTAND_ARGUMENT_FEHLT");
    return 2;
  }

  const hatDirekt = ["--zeit", "--dateien", "--snapshot-kurz", "--snapshot-id", "--ok"].some((k) => Object.hasOwn(opts, k));
  if (Object.hasOwn(opts, "--eingabe") && hatDirekt) {
    stderr("SICHERUNG-STATUS-PROJEKTION fehler=AUFRUF_MEHRDEUTIG");
    return 2;
  }
  if (!Object.hasOwn(opts, "--eingabe") && !hatDirekt) {
    stderr("SICHERUNG-STATUS-PROJEKTION fehler=EINGABE_ARGUMENT_FEHLT");
    return 2;
  }

  try {
    if (Object.hasOwn(opts, "--eingabe")) {
      const erg = await schreibeSicherungStatusProjektion({
        zustandDir,
        eingabeDatei: opts["--eingabe"],
      });
      stdout(
        `SICHERUNG-STATUS-PROJEKTION datei=${STATUS_DATEINAME} ok=ja dateien=${erg.projektion.dateien} snapshot=${erg.projektion.snapshotKurz}`,
      );
      return 0;
    }

    const dateienRoh = opts["--dateien"];
    if (typeof dateienRoh !== "string" || !/^\d{1,10}$/.test(dateienRoh)) {
      throw new ProjektionsFehler("UNGUELTIGE_DATEIEN", "Feld dateien muss eine nichtnegative Ganzzahl sein");
    }
    /** @type {Record<string, unknown>} */
    const status = {
      zeit: opts["--zeit"],
      dateien: Number(dateienRoh),
    };
    if (Object.hasOwn(opts, "--ok")) {
      if (opts["--ok"] === "true") status.ok = true;
      else if (opts["--ok"] === "false") status.ok = false;
      else throw new ProjektionsFehler("UNGUELTIGES_OK", "Option --ok erlaubt nur true oder false");
    }
    if (Object.hasOwn(opts, "--snapshot-kurz")) status.snapshotKurz = opts["--snapshot-kurz"];
    if (Object.hasOwn(opts, "--snapshot-id")) status.snapshot_id = opts["--snapshot-id"];

    const erg = await schreibeSicherungStatusProjektion({ zustandDir, status });
    stdout(
      `SICHERUNG-STATUS-PROJEKTION datei=${STATUS_DATEINAME} ok=ja dateien=${erg.projektion.dateien} snapshot=${erg.projektion.snapshotKurz}`,
    );
    return 0;
  } catch (e) {
    const code = e instanceof ProjektionsFehler ? e.code : "FEHLER";
    stderr(`SICHERUNG-STATUS-PROJEKTION fehler=${code}`);
    return 1;
  }
}

const alsProgramm = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (alsProgramm) {
  cliLauf({ argv: process.argv.slice(2), env: process.env }).then(
    (code) => {
      process.exitCode = code;
    },
    () => {
      console.error("SICHERUNG-STATUS-PROJEKTION fehler=UNERWARTET");
      process.exitCode = 1;
    },
  );
}
