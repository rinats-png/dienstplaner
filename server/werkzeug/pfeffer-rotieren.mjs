#!/usr/bin/env node
/* ==========================================================================
   OP-13 · PFEFFER-INVENUR- & PRÜFWERKZEUG (PR-1 — STRIKT REIN LESEND)

   Prüft 100 % aller `zweifaktor:*`-Kapseln (über `pfefferAllePruefen`),
   klassifiziert und zählt alle betroffenen Bestandsdateien, Bücher, Anker,
   Kopplungen und alle 10 nicht invertierbaren Einweg-Bindungsklassen — ohne
   jeden Schreibzugriff (0 Dateien erzeugt, geändert oder gelöscht, auch kein
   `.prozess`).

   Bewusst NICHT Teil von PR-1 (fail-closed, Exit 2):
     - `--ausfuehren` / `--rollback`
     - `--modus dual-uebergang` / `CENTRIC_PFEFFER_ALT`-Formatänderungen
   Diese Schritte folgen getrennt nach Betreiber-/Architekturentscheidung
   (PR-2 / PR-3).

   Aufruf:
     node server/werkzeug/pfeffer-rotieren.mjs [--trocken] [--json]
       --daten <PFAD> --zustand <PFAD> [--modus hart-schnitt]
     node server/werkzeug/pfeffer-rotieren.mjs --nur-pruefen [--json]
       --daten <PFAD> --zustand <PFAD>

   Geheimnisse kommen ausschließlich über die Umgebung (`CENTRIC_PFEFFER`,
   `CENTRIC_PFEFFER_ALT`, `CENTRIC_PFEFFER_NEU`), nie als CLI-Argument und
   erscheinen nie in Ausgabe, Bericht oder Fehlertexten.

   Exit-Codes:
     0  sauberer Bestand (--trocken / --nur-pruefen bestanden)
     1  Preflight-Befund (beschädigtes Buch/Siegel/Anker, offener WR-4-Fall,
        offener Nachtrag/Verwurf, entkoppelte 2FA-Faktor-ID, Protokoll- oder
        Löschvermerk-Abweichung)
     2  Konfigurations-, Argument-, Pfad-, Symlink- oder Modusfehler
        (inkl. --ausfuehren, --rollback, dual-uebergang)
     3  Kapselprüfung fehlgeschlagen (pfefferAllePruefen: >= 1 Kapsel defekt
        oder Lesefehler)
    75  Prozesssperre (.prozess) aktiv belegt
   ========================================================================== */

import { createHash, createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { hostname } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { pfefferAllePruefen } from "../lib/pfeffer-pruefen.mjs";
import { SPERRDATEI, VERALTET_MS } from "../lib/prozesssperre.mjs";
import { ueberlappen } from "../lib/schluesselepoche.mjs";
import { betreiberZweifaktorId, rollenZweifaktorId, zweifaktorRolle } from "../lib/betreiber-zweifaktor.mjs";
import { buchLesen, ANKER_SCHLUESSEL, NACHTRAG_SCHLUESSEL, BUCH_DATEI } from "../lib/widerrufbuch.mjs";
import {
  kontobuchLesen,
  KONTOBUCH_ANKER,
  KONTOBUCH_NACHTRAG,
  KONTOBUCH_VERWURF,
  KONTOBUCH_DATEI,
} from "../lib/kontowiderrufbuch.mjs";
import {
  loeschbuchLesen,
  AUSNAHME_DATEI,
  LOESCHBUCH_ANKER,
  LOESCHBUCH_NACHTRAG,
  LOESCHBUCH_DATEI,
} from "../lib/loeschbuch.mjs";
import { registerAnkerLesen, registerAnkerPruefen, registerPruefen, REGISTER_ANKER_DATEI } from "../lib/regelregister.mjs";
import { REGISTER_SCHLUESSEL } from "../lib/regelregister-ablage.mjs";
import {
  vertragAnkerLesen,
  vertragAnkerPruefen,
  vertragAnkerKennung,
  VERTRAG_ANKER_DATEI,
} from "../lib/vertragsstatus-ablage.mjs";
import { annahmeAnkerSelbstpruefungMitStand, ANNAHME_ANKER_DATEI } from "../lib/vertragsannahme-anker.mjs";
import { WR4_VORGANGSBUCH } from "../lib/betreiber-wiederherstellung.mjs";
import { VORGANGSBUCH } from "../lib/betreiber-wiedererteilung.mjs";
import { SUPPORT_AUDIT_DATEI } from "../lib/supportzugriff.mjs";
import { PROTOKOLL_DATEI, ISOLIERT_VERZ, GRUNDLAGEN, TOLERANZ_MS } from "../lib/widerrufprotokoll.mjs";
import { VERLUSTBUCH_DATEI } from "../lib/verlustbuch.mjs";
import { BUECHER } from "../lib/widerrufbuchsicherung.mjs";
import {
  ART_JOB,
  ART_PROBE,
  JOB_DATEI,
  PROBE_DATEI,
  KOPIE_ORDNER,
  KOPIEN_DATEI,
  PROJEKTION_ORDNER,
  NICHT_BEGLAUBIGT,
  statusLesen,
  kopienPruefen,
} from "../lib/sicherungsstatus.mjs";

const FASSUNG = 1;
const STORE_FASSUNG = 1;
const MAX_DATEI_BYTES = 64 * 1024 * 1024;
const PFEFFER_NEU_MIN = 32;
const PFEFFER_NEU_ENTROPIE_MIN = 16;
const GEHEIM_FLAG_RE = /(pfeffer|secret|geheim|key|token|pass|schluessel)/i;
const K1_MIT_KENNUNG_RE = /^k1:([0-9a-f]{8}):[0-9a-f]{32}$/;
const K1_OHNE_KENNUNG_RE = /^k1:[0-9a-f]{32}$/;
const HEX64_RE = /^[0-9a-f]{64}$/;
const WR4_LAUFEND = new Set(["offen", "freigegeben"]);
const O_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

class CliFehler extends Error {
  /** @param {string} nachricht @param {number} [code] */
  constructor(nachricht, code = 2) {
    super(nachricht);
    this.code = code;
  }
}

/** @param {string} a @param {string} b */
function gleichFest(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** @param {string} x */
const sha256Hex = (x) => createHash("sha256").update(x).digest("hex");

/** @param {any} x */
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** @param {string} roh */
function schluesselAusDateiname(roh) {
  if (!roh.endsWith(".json")) return null;
  try { return decodeURIComponent(roh.slice(0, -5)); } catch { return null; }
}

/** Argumente streng nach Allowlist lesen; niemals Werte oder unbekannte Flag-Namen spiegeln. */
function argumenteLesen(argv) {
  /** @type {{ modusBefehl: "trocken"|"nur-pruefen"|null, json: boolean, daten: string|null, ablage: string|null, zustand: string|null, migrationsModus: string|null }} */
  const a = {
    modusBefehl: null,
    json: false,
    daten: null,
    ablage: null,
    zustand: null,
    migrationsModus: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = String(argv[i]);
    const stelle = i + 1;
    if (arg === "--ausfuehren" || arg.startsWith("--ausfuehren=")) {
      throw new CliFehler("`--ausfuehren` ist in PR-1 absichtlich nicht implementiert (rein lesende Inventur/Prüfung; PR-2/PR-3 erst nach Betreiber-/Architekturentscheidung wegen der 10 Einweg-Bindungen).", 2);
    }
    if (arg === "--rollback" || arg.startsWith("--rollback=")) {
      throw new CliFehler("`--rollback` ist in PR-1 absichtlich nicht implementiert (rein lesende Inventur/Prüfung).", 2);
    }
    if (arg.startsWith("--") && GEHEIM_FLAG_RE.test(arg.split("=")[0])) {
      throw new CliFehler(`Unzulässiges Argument (Stelle ${stelle}): Geheimnisse/Pfeffer dürfen ausschließlich über die Umgebung übergeben werden, niemals als CLI-Argument.`, 2);
    }
    if (arg === "--trocken") {
      if (a.modusBefehl !== null) throw new CliFehler(`Doppeltes oder widersprüchliches Modus-Argument (Stelle ${stelle}).`, 2);
      a.modusBefehl = "trocken";
      continue;
    }
    if (arg === "--nur-pruefen") {
      if (a.modusBefehl !== null) throw new CliFehler(`Doppeltes oder widersprüchliches Modus-Argument (Stelle ${stelle}).`, 2);
      a.modusBefehl = "nur-pruefen";
      continue;
    }
    if (arg === "--json") {
      if (a.json) throw new CliFehler(`Doppeltes Argument (Stelle ${stelle}).`, 2);
      a.json = true;
      continue;
    }
    if (arg === "--daten" || arg === "--ablage" || arg === "--zustand" || arg === "--modus") {
      if (i + 1 >= argv.length) throw new CliFehler(`Fehlender Wert für Argument (Stelle ${stelle}).`, 2);
      const wert = String(argv[++i]);
      if (!wert || wert.startsWith("--")) throw new CliFehler(`Ungültiger Wert für Argument (Stelle ${stelle}).`, 2);
      if (arg === "--daten") {
        if (a.daten !== null || a.ablage !== null) throw new CliFehler(`Doppeltes oder widersprüchliches Pfad-Argument (Stelle ${stelle}).`, 2);
        a.daten = wert;
      } else if (arg === "--ablage") {
        if (a.ablage !== null || a.daten !== null) throw new CliFehler(`Doppeltes oder widersprüchliches Pfad-Argument (Stelle ${stelle}).`, 2);
        a.ablage = wert;
      } else if (arg === "--zustand") {
        if (a.zustand !== null) throw new CliFehler(`Doppeltes Pfad-Argument (Stelle ${stelle}).`, 2);
        a.zustand = wert;
      } else {
        if (a.migrationsModus !== null) throw new CliFehler(`Doppeltes Modus-Argument (Stelle ${stelle}).`, 2);
        a.migrationsModus = wert;
      }
      continue;
    }
    throw new CliFehler(`Unbekanntes oder unzulässiges Argument (Stelle ${stelle}).`, 2);
  }
  const migrationsModus = a.migrationsModus ?? "hart-schnitt";
  if (migrationsModus === "dual-uebergang") {
    throw new CliFehler("`--modus dual-uebergang` ist in PR-1 absichtlich nicht implementiert (PR-3 erst nach Betreiber-/Architekturentscheidung).", 2);
  }
  if (migrationsModus !== "hart-schnitt") {
    throw new CliFehler("Unbekannter Wert für `--modus` (in PR-1 ausschließlich `hart-schnitt`).", 2);
  }
  return {
    befehl: a.modusBefehl ?? "trocken",
    json: a.json,
    datenRoh: a.daten ?? a.ablage,
    zustandRoh: a.zustand,
    migrationsModus,
  };
}

/** @param {string|undefined} wert @param {string} name @param {{stark?: boolean}} [o] */
function pfefferValidieren(wert, name, { stark = false } = {}) {
  if (typeof wert !== "string" || !wert.length) {
    throw new CliFehler(`${name} fehlt oder ist leer.`, 2);
  }
  if (/[\r\n\0]/.test(wert) || wert.trim() !== wert) {
    throw new CliFehler(`${name} enthält unzulässige Steuer- oder Rand-Leerzeichen.`, 2);
  }
  if (stark) {
    if (wert.length < PFEFFER_NEU_MIN) {
      throw new CliFehler(`${name} ist zu kurz (mindestens ${PFEFFER_NEU_MIN} Zeichen erforderlich).`, 2);
    }
    if (new Set(wert).size < PFEFFER_NEU_ENTROPIE_MIN) {
      throw new CliFehler(`${name} hat zu geringe Zeichenvielfalt (mindestens ${PFEFFER_NEU_ENTROPIE_MIN} verschiedene Zeichen erforderlich).`, 2);
    }
  }
  return wert;
}

/** @param {"trocken"|"nur-pruefen"} befehl @param {NodeJS.ProcessEnv} env */
function pfefferAusEnv(befehl, env) {
  const hatBasis = Object.hasOwn(env, "CENTRIC_PFEFFER") && env.CENTRIC_PFEFFER !== undefined;
  const hatAlt = Object.hasOwn(env, "CENTRIC_PFEFFER_ALT") && env.CENTRIC_PFEFFER_ALT !== undefined;
  const hatNeu = Object.hasOwn(env, "CENTRIC_PFEFFER_NEU") && env.CENTRIC_PFEFFER_NEU !== undefined;

  if (befehl === "nur-pruefen") {
    if (hatBasis) {
      return { pruefPfeffer: pfefferValidieren(env.CENTRIC_PFEFFER, "CENTRIC_PFEFFER"), hatZielPfeffer: false };
    }
    if (hatNeu) {
      return { pruefPfeffer: pfefferValidieren(env.CENTRIC_PFEFFER_NEU, "CENTRIC_PFEFFER_NEU", { stark: true }), hatZielPfeffer: true };
    }
    throw new CliFehler("CENTRIC_PFEFFER (bzw. CENTRIC_PFEFFER_NEU) muss in der Umgebung gesetzt sein.", 2);
  }

  let alt = null;
  let neu = null;
  if (hatAlt) alt = pfefferValidieren(env.CENTRIC_PFEFFER_ALT, "CENTRIC_PFEFFER_ALT");
  else if (hatBasis) alt = pfefferValidieren(env.CENTRIC_PFEFFER, "CENTRIC_PFEFFER");

  if (hatNeu) neu = pfefferValidieren(env.CENTRIC_PFEFFER_NEU, "CENTRIC_PFEFFER_NEU", { stark: true });

  if (!alt) throw new CliFehler("CENTRIC_PFEFFER bzw. CENTRIC_PFEFFER_ALT muss in der Umgebung gesetzt sein.", 2);
  if (neu !== null && gleichFest(alt, neu)) {
    throw new CliFehler("CENTRIC_PFEFFER_NEU darf nicht mit dem aktuellen Pfeffer übereinstimmen.", 2);
  }
  return { pruefPfeffer: alt, hatZielPfeffer: neu !== null };
}

/** @param {string|null} roh @param {string} label */
async function verzeichnisPruefen(roh, label) {
  if (typeof roh !== "string" || !roh.trim()) {
    throw new CliFehler(`${label} fehlt (bitte per Flag übergeben).`, 2);
  }
  if (roh.includes("\0")) throw new CliFehler(`${label} enthält ein unzulässiges Null-Byte.`, 2);
  const segmente = roh.split(/[\\/]+/);
  if (segmente.includes("..")) {
    throw new CliFehler(`${label} darf keine '..'-Segmente enthalten.`, 2);
  }
  const absolut = path.resolve(roh);
  let lst;
  try {
    lst = await lstat(absolut);
  } catch (e) {
    const code = /** @type {any} */ (e).code;
    throw new CliFehler(`${label} nicht lesbar oder nicht vorhanden (${code || "Fehler"}).`, 2);
  }
  if (lst.isSymbolicLink()) {
    throw new CliFehler(`${label} darf kein symbolischer Link sein.`, 2);
  }
  if (!lst.isDirectory()) {
    throw new CliFehler(`${label} muss ein Verzeichnis sein.`, 2);
  }
  return absolut;
}

/** Liest eine reguläre Datei strikt ohne Symlink-Verfolgung; null bei ENOENT. @param {string} datei */
async function dateiLesenMitStatOhneSymlink(datei) {
  let lst;
  try {
    lst = await lstat(datei);
  } catch (e) {
    if (/** @type {any} */ (e).code === "ENOENT") return null;
    throw e;
  }
  if (lst.isSymbolicLink()) {
    throw new CliFehler("Symbolischer Link im Daten- oder Zustandsverzeichnis abgewiesen.", 2);
  }
  if (!lst.isFile()) {
    throw new CliFehler("Unerwarteter Dateityp im Daten- oder Zustandsverzeichnis abgewiesen.", 2);
  }
  if (lst.size > MAX_DATEI_BYTES) {
    throw new CliFehler("Datei überschreitet die zulässige Lesegröße.", 1);
  }
  let fh;
  try {
    fh = await open(datei, O_FLAGS);
    const st = await fh.stat();
    if (!st.isFile() || st.dev !== lst.dev || st.ino !== lst.ino) {
      throw new CliFehler("Datei wurde während des Lesens verändert oder ersetzt.", 2);
    }
    if (st.size > MAX_DATEI_BYTES) {
      throw new CliFehler("Datei überschreitet die zulässige Lesegröße.", 1);
    }
    return { buf: await fh.readFile(), mtimeMs: st.mtimeMs };
  } finally {
    if (fh) await fh.close();
  }
}

/** Liest eine reguläre Datei strikt ohne Symlink-Verfolgung; null bei ENOENT. @param {string} datei */
async function dateiLesenOhneSymlink(datei) {
  const res = await dateiLesenMitStatOhneSymlink(datei);
  return res ? res.buf : null;
}

/** Prüft rekursiv auf Symlinks und erzeugt deterministische Hash-Zeilen (nur im RAM für trockenAbdruck). @param {string} wurzel */
async function verzeichnisPruefenUndErfassen(wurzel) {
  /** @type {Array<[string, number, string]>} */
  const eintraege = [];
  const laufen = async (dir) => {
    const namen = (await readdir(dir)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const name of namen) {
      const voll = path.join(dir, name);
      const rel = path.relative(wurzel, voll);
      const lst = await lstat(voll);
      if (lst.isSymbolicLink()) {
        throw new CliFehler("Symbolischer Link im Daten- oder Zustandsverzeichnis abgewiesen.", 2);
      }
      if (lst.isDirectory()) {
        eintraege.push([`D:${rel}`, 0, ""]);
        await laufen(voll);
      } else if (lst.isFile()) {
        const buf = await dateiLesenOhneSymlink(voll);
        if (buf === null) continue;
        eintraege.push([`F:${rel}`, buf.length, createHash("sha256").update(buf).digest("hex")]);
      } else {
        throw new CliFehler("Unerwarteter Dateityp im Daten- oder Zustandsverzeichnis abgewiesen.", 2);
      }
    }
  };
  await laufen(wurzel);
  return eintraege;
}

/** Rein lesende Prüfung der Prozesssperre `.prozess` (erzeugt/löscht nichts). @param {string} daten */
async function prozesssperrePruefen(daten) {
  const res = await dateiLesenMitStatOhneSymlink(path.join(daten, SPERRDATEI));
  if (res === null) return;
  const { buf, mtimeMs } = res;
  const alter = Date.now() - mtimeMs;
  if (alter >= VERALTET_MS) return;
  /** @type {any} */
  let halter = null;
  try { halter = JSON.parse(buf.toString("utf8")); } catch { /* unklar + frisch → belegt */ }
  if (!halter || typeof halter !== "object") {
    throw new CliFehler("Ablage ist aktuell belegt (frische Prozesssperre). Server zuerst stoppen.", 75);
  }
  if (halter.rechner === hostname()) {
    if (!Number.isInteger(halter.pid) || halter.pid <= 0) return;
    if (halter.pid === process.pid) {
      throw new CliFehler("Ablage ist aktuell belegt (Prozesssperre in diesem Prozess). Sperre zuerst freigeben.", 75);
    }
    try {
      process.kill(halter.pid, 0);
      throw new CliFehler("Ablage ist aktuell belegt (laufender Prozess). Server zuerst stoppen.", 75);
    } catch (e) {
      if (e instanceof CliFehler) throw e;
      if (/** @type {any} */ (e).code === "EPERM") {
        throw new CliFehler("Ablage ist aktuell belegt (laufender Prozess). Server zuerst stoppen.", 75);
      }
      return;
    }
  }
  throw new CliFehler("Ablage ist aktuell belegt (frische Prozesssperre eines anderen Rechners). Server zuerst stoppen.", 75);
}

/** Erzeugt einen rein lesenden Datei-Store für `<daten>/<name>` ohne Seiteneffekte oder Konsolenausgabe. @param {string} daten @param {string} name */
function leseStore(daten, name) {
  const verz = path.join(daten, name);
  const dateinameFuer = (schluessel) => {
    let aus = "";
    for (const byte of Buffer.from(schluessel, "utf8")) {
      const z = String.fromCharCode(byte);
      aus += /[A-Za-z0-9_-]/.test(z) ? z : "%" + byte.toString(16).toUpperCase().padStart(2, "0");
    }
    return `${aus}.json`;
  };
  return {
    async list(opts) {
      const prefix = opts && opts.prefix ? String(opts.prefix) : "";
      let lst;
      try { lst = await lstat(verz); }
      catch (e) {
        if (/** @type {any} */ (e).code === "ENOENT") return { blobs: [], directories: [] };
        throw e;
      }
      if (lst.isSymbolicLink() || !lst.isDirectory()) {
        throw new CliFehler("Store-Verzeichnis darf kein symbolischer Link sein.", 2);
      }
      const namen = await readdir(verz);
      const blobs = [];
      for (const n of namen) {
        if (n.endsWith(".tmp")) continue;
        const key = schluesselAusDateiname(n);
        if (key !== null && key.startsWith(prefix)) blobs.push({ key });
      }
      blobs.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
      return { blobs, directories: [] };
    },
    async get(schluessel, opts) {
      const buf = await dateiLesenOhneSymlink(path.join(verz, dateinameFuer(schluessel)));
      if (buf === null) return null;
      const u = JSON.parse(buf.toString("utf8"));
      if (!istObjekt(u) || u.fassung !== STORE_FASSUNG) {
        throw new Error("Ungültiger Ablage-Umschlag.");
      }
      if (opts && opts.type === "text") return typeof u.daten === "string" ? u.daten : JSON.stringify(u.daten);
      return u.daten;
    },
  };
}

/** @param {string} daten @param {string} storeName */
async function zaehleStoreDateien(daten, storeName) {
  const dir = path.join(daten, storeName);
  let namen;
  try { namen = await readdir(dir); }
  catch (e) {
    if (/** @type {any} */ (e).code === "ENOENT") return 0;
    throw e;
  }
  return namen.filter((n) => n.endsWith(".json")).length;
}

/** @param {string} zustand @param {string} datei @param {string} kontext @param {string} pfeffer @param {boolean} mitNr */
async function jsonlKettePruefen(zustand, datei, kontext, pfeffer, mitNr) {
  const buf = await dateiLesenOhneSymlink(path.join(zustand, datei));
  if (buf === null) return { status: "fehlt", eintraege: 0 };
  const schluessel = createHash("sha256").update(`${kontext}:${pfeffer}`).digest();
  let vor = "";
  let nr = 1;
  let anzahl = 0;
  for (const zeile of buf.toString("utf8").split("\n")) {
    if (!zeile.trim()) continue;
    /** @type {any} */
    let obj;
    try { obj = JSON.parse(zeile); } catch { return { status: "beschaedigt", eintraege: anzahl }; }
    if (!istObjekt(obj)) return { status: "beschaedigt", eintraege: anzahl };
    const { hmac, ...rest } = obj;
    if (typeof hmac !== "string" || !HEX64_RE.test(hmac)) return { status: "siegel-falsch", eintraege: anzahl };
    if (mitNr && (rest.v !== 1 || rest.nr !== nr)) return { status: "kette-falsch", eintraege: anzahl };
    if (rest.vor !== vor) return { status: "kette-falsch", eintraege: anzahl };
    const soll = createHmac("sha256", schluessel).update(JSON.stringify(rest)).digest("hex");
    if (!gleichFest(hmac, soll)) return { status: "siegel-falsch", eintraege: anzahl };
    vor = hmac;
    nr++;
    anzahl++;
  }
  return { status: "ok", eintraege: anzahl };
}

/** Rein lesende Auswertung von `widerrufstand-protokoll.jsonl` mit explizitem Pfeffer. @param {string} zustand @param {string} pfeffer */
async function widerrufprotokollPruefen(zustand, pfeffer) {
  const isoliertDir = path.join(zustand, ISOLIERT_VERZ);
  let isolierteDateien = 0;
  try {
    const lst = await lstat(isoliertDir);
    if (lst.isSymbolicLink() || !lst.isDirectory()) throw new CliFehler("Isoliertes Protokollverzeichnis ist ungültig.", 2);
    isolierteDateien = (await readdir(isoliertDir)).filter((n) => !n.endsWith(".tmp")).length;
  } catch (e) {
    if (e instanceof CliFehler) throw e;
    if (/** @type {any} */ (e).code !== "ENOENT") throw e;
  }
  const buf = await dateiLesenOhneSymlink(path.join(zustand, PROTOKOLL_DATEI));
  if (buf === null) {
    return { status: "fehlt", zeilen: 0, offen: 0, gebunden: 0, reparaturZeilen: 0, siegelFehler: 0, isolierteDateien };
  }
  const repKey = createHash("sha256").update(`centric-widerrufprotokoll-v1:${pfeffer}`).digest();
  const repSiegel = (rest) => createHmac("sha256", repKey).update(JSON.stringify(rest)).digest("hex");
  const vermerkAuswerten = (x) => {
    try {
      const { hmac, ...rest } = x;
      const b = rest.bezug;
      const w = rest.wirkung;
      if (typeof hmac !== "string" || !gleichFest(hmac, repSiegel(rest))) return null;
      if (!istObjekt(b) || !Number.isInteger(b.nr) || b.nr < 1 || !HEX64_RE.test(String(b.sha256 || ""))
        || !HEX64_RE.test(String(b.praefixSha256 || ""))) return null;
      if (!istObjekt(w) || !GRUNDLAGEN.includes(w.grundlage)) return null;
      const am = w.ohneAm === null ? null : Date.parse(String(w.ohneAm || ""));
      if (w.ohneAm !== null && !Number.isFinite(am)) return null;
      if (w.grundlage === "dateizeit") {
        const dz = typeof w.dateizeit === "string" ? Date.parse(w.dateizeit) : NaN;
        if (!Number.isFinite(dz) || am === null || am < dz + TOLERANZ_MS || !w.vorsorglich) return null;
      } else if (w.dateizeit !== undefined) return null;
      return { nr: b.nr, sha256: b.sha256, praefixSha256: b.praefixSha256 };
    } catch { return null; }
  };

  /** @type {Array<{ nr: number, art: string|null, sha256: string, praefixSha256: string, vermerk: any }>} */
  const zeilen = [];
  let ab = 0;
  let gehasht = 0;
  let reparaturZeilen = 0;
  let siegelFehler = 0;
  const lauf = createHash("sha256");
  const decoder = new TextDecoder("utf-8", { fatal: true });

  for (let nr = 1; ab < buf.length; nr++) {
    let bis = buf.indexOf(0x0a, ab);
    const endet = bis >= 0;
    if (!endet) bis = buf.length;
    const roh = buf.subarray(ab, bis);
    if (roh.length) {
      let art = null;
      let vermerk = null;
      try {
        const text = decoder.decode(roh);
        const obj = JSON.parse(text);
        if (!istObjekt(obj)) art = "form";
        else if (obj.befehl === "reparatur") {
          reparaturZeilen++;
          vermerk = vermerkAuswerten(obj);
          if (!vermerk) { art = "siegel"; siegelFehler++; }
        }
      } catch {
        art = endet ? "ungueltig" : "abgerissen";
      }
      let praefixSha256 = "";
      if (art !== null) {
        lauf.update(buf.subarray(gehasht, bis));
        gehasht = bis;
        praefixSha256 = lauf.copy().digest("hex");
      }
      zeilen.push({ nr, art, sha256: createHash("sha256").update(roh).digest("hex"), praefixSha256, vermerk });
    }
    ab = bis + 1;
  }

  let gebunden = 0;
  let offen = 0;
  for (const z of zeilen) {
    if (z.art === null) continue;
    const match = z.art === "siegel" ? null
      : zeilen.find((y) => y.nr > z.nr && y.vermerk && y.vermerk.nr === z.nr && y.vermerk.sha256 === z.sha256
        && y.vermerk.praefixSha256 === z.praefixSha256);
    if (match) gebunden++;
    else offen++;
  }
  const status = offen > 0 || siegelFehler > 0 ? "fehler" : "ok";
  return { status, zeilen: zeilen.length, offen, gebunden, reparaturZeilen, siegelFehler, isolierteDateien };
}

/** @param {string} zustand */
async function verlustbuchPruefen(zustand) {
  const buf = await dateiLesenOhneSymlink(path.join(zustand, VERLUSTBUCH_DATEI));
  if (buf === null) return { status: "fehlt", eintraege: 0, erledigt: 0, beschaedigt: 0 };
  let eintraege = 0;
  let erledigt = 0;
  let beschaedigt = 0;
  for (const zeile of buf.toString("utf8").split("\n")) {
    if (!zeile.trim()) continue;
    try {
      const o = JSON.parse(zeile);
      if (!istObjekt(o) || o.v !== 1) { beschaedigt++; continue; }
      if (o.art === "erledigt") erledigt++;
      else eintraege++;
    } catch { beschaedigt++; }
  }
  return { status: beschaedigt > 0 ? "fehler" : "ok", eintraege, erledigt, beschaedigt };
}

/** Rekursive Zählung von `z1:`-Zugangskennungen in `monatsabschluss`. @param {any} wert @param {Set<any>} gesehen @param {number} tiefe */
function zaehleZ1(wert, gesehen = new Set(), tiefe = 0) {
  if (!wert || typeof wert !== "object" || tiefe > 12 || gesehen.has(wert)) return 0;
  gesehen.add(wert);
  let n = 0;
  if (Array.isArray(wert)) {
    for (const item of wert) n += zaehleZ1(item, gesehen, tiefe + 1);
    return n;
  }
  for (const [k, v] of Object.entries(wert)) {
    if (k === "zugang" && typeof v === "string" && v.startsWith("z1:")) n++;
    else if (v && typeof v === "object") n += zaehleZ1(v, gesehen, tiefe + 1);
  }
  return n;
}

/** @param {string} pfeffer */
function loeschvermerkKennung(pfeffer) {
  const geheim = Buffer.from(hkdfSync("sha256", Buffer.from(pfeffer), Buffer.from("centric-loeschvermerk"), Buffer.from("loeschvermerk-v1"), 32));
  try {
    return createHmac("sha256", geheim).update("centric-loeschvermerk-kennung").digest("hex").slice(0, 8);
  } finally {
    geheim.fill(0);
  }
}

/** @param {any} bericht */
function textBerichtErzeugen(bericht) {
  const k = bericht.kategorien;
  const ew = k.einwegNichtInvertierbar;
  const zeilen = [
    `OP-13 PR-1 (${bericht.befehl}, Modus ${bericht.modus}) — REIN LESEND`,
    `Status: ${bericht.ok ? "OK" : "FEHLER"} · Exit ${bericht.exitCode} · Trocken-Abdruck ${bericht.trockenAbdruck}`,
    `2FA-Kapseln (100-%-Prüfung): ${k.zweifaktor.ok}/${k.zweifaktor.gesamt} ok, ${k.zweifaktor.fehlgeschlagen} fehlgeschlagen, `
      + `${k.zweifaktor.lesefehler} Lesefehler (v1=${k.zweifaktor.versionen.v1}, v2=${k.zweifaktor.versionen.v2}, `
      + `wechsel=${k.zweifaktor.wechselKapseln}, platzhalter=${k.zweifaktor.platzhalter})`,
    `Betreiber-/Rollen-2FA-Kopplung: ${k.betreiber2faKopplung.mitZweitemFaktor} vermerkt, ${k.betreiber2faKopplung.entkoppelt} entkoppelt`,
    `Einweg-Bindungen (${ew.klassenAnzahl} Klassen): codesP1=${ew.codesP1}, whCodes=${ew.wiederherstellungCodes.codesGesamt} `
      + `(verbraucht=${ew.wiederherstellungCodes.codesVerbraucht}), widerrufbuch=${ew.widerrufbuchEintraege}, `
      + `kontobuch=${ew.kontobuchEinweg.gesamt}, loeschbuch=${ew.loeschbuchEintraege}, `
      + `modulLoeschvermerke=${ew.modulLoeschvermerke}, wr4Register=${ew.wr4RegisterHashes}, `
      + `testanspruchVerwaist=${ew.testanspruchVerwaist}, lohnQuittungen=${ew.lohnStandardQuittungen}, `
      + `sicherungsManifestExtern=${ew.sicherungenManifestHinweis ? "pruefen" : "nein"}`,
  ];
  if (bericht.befunde.length) {
    zeilen.push(`Befunde (${bericht.befunde.length}):`);
    for (const b of bericht.befunde) zeilen.push(`  - [${b.code}] ${b.text}`);
  }
  if (bericht.hinweise.length) {
    zeilen.push(`Hinweise (${bericht.hinweise.length}):`);
    for (const h of bericht.hinweise) zeilen.push(`  - [${h.code}] ${h.text}`);
  }
  return `${zeilen.join("\n")}\n`;
}

/**
 * Führt PR-1 (rein lesende Inventur und 100-%-Gegenprüfung) aus.
 * @param {string[]} argv
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Promise<{ ok: boolean, code: number, bericht?: any, text: string }>}
 */
export async function ausfuehren(argv, env = process.env) {
  let jsonAusgabe = false;
  try {
    jsonAusgabe = argv.includes("--json");
    const a = argumenteLesen(argv);
    jsonAusgabe = a.json;
    const { pruefPfeffer, hatZielPfeffer } = pfefferAusEnv(a.befehl, env);

    const daten = await verzeichnisPruefen(a.datenRoh ?? env.CENTRIC_DATEN ?? null, "--daten");
    const zustand = await verzeichnisPruefen(a.zustandRoh ?? env.CENTRIC_ZUSTAND ?? null, "--zustand");
    if (ueberlappen(daten, zustand)) {
      throw new CliFehler("--daten und --zustand dürfen sich nicht überlappen.", 2);
    }

    await prozesssperrePruefen(daten);
    const datenErfassung = await verzeichnisPruefenUndErfassen(daten);
    const zustandErfassung = await verzeichnisPruefenUndErfassen(zustand);

    const store = leseStore(daten, "centric");
    /** @type {Array<{ code: string, text: string }>} */
    const befunde = [];
    /** @type {Array<{ code: string, text: string }>} */
    const hinweise = [];
    const befund = (code, text) => befunde.push({ code, text });
    const hinweis = (code, text) => hinweise.push({ code, text });

    // 1. 100-%-Prüfung aller zweifaktor:*-Kapseln (ohne 500-Limit, inkl. wechsel.geheimnis)
    const kapselPruefung = await pfefferAllePruefen(store, pruefPfeffer);
    const zweifaktorBlobs = await store.list({ prefix: "zweifaktor:" });
    let whSaetzeV1 = 0;
    let whSaetzeV2 = 0;
    let whCodesGesamt = 0;
    let whCodesVerbraucht = 0;
    for (const b of zweifaktorBlobs.blobs) {
      let e;
      try { e = await store.get(b.key, { type: "json" }); } catch { continue; }
      const wh = e && istObjekt(e) ? e.wiederherstellung : null;
      if (!istObjekt(wh)) continue;
      if (wh.v === 2) whSaetzeV2++;
      else whSaetzeV1++;
      const list = Array.isArray(wh.eintraege) ? wh.eintraege : [];
      whCodesGesamt += list.length;
      whCodesVerbraucht += list.filter((x) => istObjekt(x) && x.verbraucht === true).length;
    }

    // 2. Codes & Betreiber-/Rollen-2FA-Faktor-ID-Kopplung (Risiko #1)
    /** @type {Map<string, any>} */
    const kontenMap = new Map();
    let legacySammelKonten = 0;
    try {
      const sammel = await store.get("konten", { type: "json" });
      if (istObjekt(sammel)) {
        for (const [k, v] of Object.entries(sammel)) {
          kontenMap.set(k, v);
          legacySammelKonten++;
        }
      }
    } catch { befund("konten_sammelblob_unlesbar", "Alter Sammelblob `konten` ist nicht lesbar."); }
    const kontoListe = await store.list({ prefix: "konto:" });
    for (const b of kontoListe.blobs) {
      try {
        const k = await store.get(b.key, { type: "json" });
        if (k) kontenMap.set(b.key.slice("konto:".length), k);
      } catch {
        befund("konto_unlesbar", "Mindestens ein `konto:*`-Eintrag ist nicht lesbar.");
      }
    }
    let codesP1 = 0;
    let betreiberCodes = 0;
    let rollenCodes = 0;
    let sonstigeCodes = 0;
    let ersetztDurchKetten = 0;
    let ersteinrichtungOffen = 0;
    let ersteinrichtungVerbraucht = 0;
    let mitZweitemFaktor = 0;
    let entkoppelt = 0;
    for (const [schl, k] of kontenMap.entries()) {
      if (schl.startsWith("p1:")) codesP1++;
      if (!istObjekt(k)) continue;
      if (k.rolle === "betreiber") betreiberCodes++;
      else if (zweifaktorRolle(k.rolle)) rollenCodes++;
      else sonstigeCodes++;
      if (typeof k.ersetztDurch === "string" && k.ersetztDurch) ersetztDurchKetten++;
      if (k.ersteinrichtungVerbraucht) ersteinrichtungVerbraucht++;
      else if (istObjekt(k.ersteinrichtung)) ersteinrichtungOffen++;
      if (k.zweiterFaktor === true) {
        mitZweitemFaktor++;
        const erwarteteId = k.rolle === "betreiber"
          ? betreiberZweifaktorId(schl)
          : (zweifaktorRolle(k.rolle) ? rollenZweifaktorId(schl) : null);
        if (!erwarteteId) {
          entkoppelt++;
          befund("faktor_id_entkoppelt", "Ein Code mit vermerktem zweiten Faktor hat keine zuordenbare Rolle.");
          continue;
        }
        try {
          const z = await store.get(`zweifaktor:${erwarteteId}`, { type: "json" });
          if (!istObjekt(z) || z.stand !== "aktiv") {
            entkoppelt++;
            befund("faktor_id_entkoppelt", "Ein Code mit vermerktem zweiten Faktor besitzt keinen aktiven gekoppelten Faktor.");
          }
        } catch {
          entkoppelt++;
          befund("faktor_id_entkoppelt", "Ein gekoppelter zweiter Faktor ist nicht lesbar.");
        }
      }
    }

    // 3. Accounts & Testansprüche
    const accountBlobs = await store.list({ prefix: "account:" });
    const kontoIdBlobs = await store.list({ prefix: "kontoId:" });
    const mitgliedBlobs = await store.list({ prefix: "mitglied:" });
    const mitgliedlaufBlobs = await store.list({ prefix: "mitgliedlauf:" });
    const accountSuffixe = new Set(accountBlobs.blobs.map((b) => b.key.slice("account:".length)));
    let accountsP1 = 0;
    for (const s of accountSuffixe) if (s.startsWith("p1:")) accountsP1++;
    let kontoIdVerwaist = 0;
    for (const b of kontoIdBlobs.blobs) {
      try {
        const ref = await store.get(b.key, { type: "json" });
        if (!istObjekt(ref) || typeof ref.schluessel !== "string" || !accountSuffixe.has(ref.schluessel.slice("account:".length))) {
          kontoIdVerwaist++;
        }
      } catch {
        kontoIdVerwaist++;
      }
    }
    if (kontoIdVerwaist > 0) befund("kontoid_verwaist", `${kontoIdVerwaist} kontoId-Zeiger verweisen auf kein gültiges account:*-Objekt.`);
    const testanspruchBlobs = await store.list({ prefix: "testanspruch:" });
    let testanspruchAktiv = 0;
    let testanspruchVerwaist = 0;
    for (const b of testanspruchBlobs.blobs) {
      const suffix = b.key.slice("testanspruch:".length);
      if (accountSuffixe.has(suffix)) testanspruchAktiv++;
      else testanspruchVerwaist++;
    }

    // 4. Kern-/Bestand-Scan: moduldatenLoeschvermerke, modulprotokoll, lohnfreigabe kw-/z1:, lohnFreigabeStandard
    const erwarteteLvKennung = loeschvermerkKennung(pruefPfeffer);
    let modulLoeschvermerke = 0;
    let lvPassend = 0;
    let lvAbweichend = 0;
    let lvOhneKennung = 0;
    let modulprotokollPseudonyme = 0;
    let lohnfreigabeKw = 0;
    let lohnfreigabeZ1 = 0;
    let lohnStandardQuittungen = 0;
    for (const praefix of ["kern:", "bestand:"]) {
      const liste = await store.list({ prefix: praefix });
      for (const b of liste.blobs) {
        let bestand;
        try { bestand = await store.get(b.key, { type: "json" }); }
        catch { befund("bestand_unlesbar", "Ein Bestandseintrag ist nicht lesbar."); continue; }
        const mandanten = istObjekt(bestand) && Array.isArray(bestand.mandanten) ? bestand.mandanten : [];
        for (const m of mandanten) {
          if (!istObjekt(m)) continue;
          const ein = istObjekt(m.einstellungen) ? m.einstellungen : {};
          if (Array.isArray(ein.moduldatenLoeschvermerke)) {
            for (const v of ein.moduldatenLoeschvermerke) {
              if (!istObjekt(v) || typeof v.h !== "string") continue;
              const mMit = K1_MIT_KENNUNG_RE.exec(v.h);
              if (mMit) {
                modulLoeschvermerke++;
                if (mMit[1] === erwarteteLvKennung) lvPassend++;
                else lvAbweichend++;
              } else if (K1_OHNE_KENNUNG_RE.test(v.h)) {
                modulLoeschvermerke++;
                lvOhneKennung++;
              }
            }
          }
          if (Array.isArray(ein.modulprotokoll)) {
            for (const p of ein.modulprotokoll) {
              if (!istObjekt(p)) continue;
              if (typeof p.von === "string" && p.von.startsWith("ps:k1:")) modulprotokollPseudonyme++;
              if (Array.isArray(p.zuordnungen)) {
                for (const z of p.zuordnungen) {
                  if (istObjekt(z) && typeof z.person === "string" && z.person.startsWith("ps:k1:")) modulprotokollPseudonyme++;
                }
              }
            }
          }
          if (istObjekt(ein.lohnFreigabeStandard) && !ein.lohnFreigabeStandard.zurueckgenommen) {
            lohnStandardQuittungen++;
          }
          if (Array.isArray(m.personen)) {
            for (const p of m.personen) {
              const kw = p && istObjekt(p.lohnfreigabe) && istObjekt(p.lohnfreigabe.nachweis)
                ? p.lohnfreigabe.nachweis.kontakt : null;
              if (typeof kw === "string" && kw.startsWith("kw-")) lohnfreigabeKw++;
            }
          }
          if (m.monatsabschluss) lohnfreigabeZ1 += zaehleZ1(m.monatsabschluss);
        }
      }
    }
    if (lvAbweichend > 0) {
      befund("modul_loeschvermerk_schluessel_abweichung", `${lvAbweichend} Modul-Löschvermerk(e) tragen eine fremde Schlüsselkennung.`);
    }

    // 5. Widerrufbuch
    await dateiLesenOhneSymlink(path.join(zustand, BUCH_DATEI));
    const wbAnker = await store.get(ANKER_SCHLUESSEL, { type: "json" }).catch(() => "FEHLER");
    const wbNachtrag = await store.get(NACHTRAG_SCHLUESSEL, { type: "json" }).catch(() => "FEHLER");
    let wbStatus = { status: "fehlt", eintraege: 0, verwalter: 0, betriebe: 0, regime: 0, wiederherstellungen: 0 };
    try {
      const wb = await buchLesen(zustand, { pfeffer: pruefPfeffer });
      if (wb) {
        wbStatus = {
          status: "ok",
          eintraege: Object.keys(wb.eintraege).length,
          verwalter: Object.keys(wb.verwalter || {}).length,
          betriebe: Object.keys(wb.betriebe).length,
          regime: Object.keys(wb.regime || {}).length,
          wiederherstellungen: wb.wiederherstellungen.length,
        };
        if (wbAnker === "FEHLER") {
          wbStatus.status = "fehler";
          befund("widerrufbuch_anker_unlesbar", "Widerrufbuch-Anker im Store ist nicht lesbar.");
        } else if (wbAnker !== null && (!istObjekt(wbAnker) || typeof wbAnker.id !== "string" || !wb.ids.includes(wbAnker.id))) {
          wbStatus.status = "fehler";
          befund("widerrufbuch_anker_abweichend", "Widerrufbuch-Anker passt nicht zu zugang-widerrufe.json.");
        }
      } else if (wbAnker !== null) {
        wbStatus.status = "fehler";
        befund("widerrufbuch_fehlt", "Widerrufbuch-Anker ist vorhanden, aber zugang-widerrufe.json fehlt.");
      }
    } catch {
      wbStatus.status = "fehler";
      befund("widerrufbuch_ungueltig", "zugang-widerrufe.json ist beschädigt oder trägt ein falsches Siegel.");
    }
    if (wbNachtrag === "FEHLER" || wbNachtrag !== null) {
      befund("widerrufbuch_nachtrag_offen", "Offener widerrufbuch:nachtrag im Store muss vor einer Rotation bereinigt werden.");
    }

    // 6. Kontowiderrufbuch
    await dateiLesenOhneSymlink(path.join(zustand, KONTOBUCH_DATEI));
    const kbAnker = await store.get(KONTOBUCH_ANKER, { type: "json" }).catch(() => "FEHLER");
    const kbNachtrag = await store.get(KONTOBUCH_NACHTRAG, { type: "json" }).catch(() => "FEHLER");
    const kbVerwurf = await store.get(KONTOBUCH_VERWURF, { type: "json" }).catch(() => "FEHLER");
    let kbStatus = {
      status: "fehlt",
      konten: 0,
      mitglieder: 0,
      faktorpflicht: 0,
      whverbraucht: 0,
      passwoerter: 0,
      abgeloest: 0,
      vorgemerkt: 0,
      verworfen: 0,
      personsperre: 0,
      personfrei: 0,
      wiederherstellungen: 0,
    };
    try {
      const kb = await kontobuchLesen(zustand, { pfeffer: pruefPfeffer });
      if (kb) {
        const len = (x) => (istObjekt(x) ? Object.keys(x).length : 0);
        kbStatus = {
          status: "ok",
          konten: len(kb.konten),
          mitglieder: len(kb.mitglieder),
          faktorpflicht: len(kb.faktorpflicht),
          whverbraucht: len(kb.whverbraucht),
          passwoerter: len(kb.passwoerter),
          abgeloest: len(kb.abgeloest),
          vorgemerkt: len(kb.vorgemerkt),
          verworfen: len(kb.verworfen),
          personsperre: len(kb.personsperre),
          personfrei: len(kb.personfrei),
          wiederherstellungen: kb.wiederherstellungen.length,
        };
        if (kbAnker === "FEHLER") {
          kbStatus.status = "fehler";
          befund("kontowiderrufbuch_anker_unlesbar", "Konto-Widerrufbuch-Anker im Store ist nicht lesbar.");
        } else if (kbAnker !== null && (!istObjekt(kbAnker) || typeof kbAnker.id !== "string" || !kb.ids.includes(kbAnker.id))) {
          kbStatus.status = "fehler";
          befund("kontowiderrufbuch_anker_abweichend", "Konto-Widerrufbuch-Anker passt nicht zu konto-widerrufe.json.");
        }
      } else if (kbAnker !== null) {
        kbStatus.status = "fehler";
        befund("kontowiderrufbuch_fehlt", "Konto-Widerrufbuch-Anker ist vorhanden, aber konto-widerrufe.json fehlt.");
      }
    } catch {
      kbStatus.status = "fehler";
      befund("kontowiderrufbuch_ungueltig", "konto-widerrufe.json ist beschädigt oder trägt ein falsches Siegel.");
    }
    if (kbNachtrag === "FEHLER" || kbNachtrag !== null) {
      befund("kontowiderrufbuch_nachtrag_offen", "Offener kontowiderrufbuch:nachtrag im Store muss vor einer Rotation geleert werden.");
    }
    if (kbVerwurf === "FEHLER" || kbVerwurf !== null) {
      befund("kontowiderrufbuch_verwurf_offen", "Offener kontowiderrufbuch:verwurf im Store muss vor einer Rotation geleert werden.");
    }

    // 7. Löschbuch
    await dateiLesenOhneSymlink(path.join(zustand, LOESCHBUCH_DATEI));
    const lbAnker = await store.get(LOESCHBUCH_ANKER, { type: "json" }).catch(() => "FEHLER");
    const lbNachtrag = await store.get(LOESCHBUCH_NACHTRAG, { type: "json" }).catch(() => "FEHLER");
    const lbStaende = (await store.list({ prefix: "loeschbuch:stand:" })).blobs.length;
    const lbAusnahmenBuf = await dateiLesenOhneSymlink(path.join(zustand, AUSNAHME_DATEI));
    if (lbAusnahmenBuf !== null) {
      hinweis("loeschbuch_ausnahme_vorhanden", "loeschbuch-ausnahmen.json ist vorhanden (befristet, bei Rotation zu verwerfen).");
    }
    /** @type {Record<string, number>} */
    const lbNachArt = {};
    let lbStatus = { status: "fehlt", eintraege: 0, staende: lbStaende, ausnahmeVorhanden: lbAusnahmenBuf !== null, nachArt: lbNachArt };
    try {
      const lb = await loeschbuchLesen(zustand, { pfeffer: pruefPfeffer });
      if (lb) {
        for (const e of lb.eintraege) lbNachArt[e.art] = (lbNachArt[e.art] || 0) + 1;
        lbStatus = { status: "ok", eintraege: lb.eintraege.length, staende: lbStaende, ausnahmeVorhanden: lbAusnahmenBuf !== null, nachArt: lbNachArt };
        if (lbAnker === "FEHLER") {
          lbStatus.status = "fehler";
          befund("loeschbuch_anker_unlesbar", "Löschbuch-Anker im Store ist nicht lesbar.");
        } else if (lbAnker !== null && (!istObjekt(lbAnker) || typeof lbAnker.id !== "string" || !lb.ids.includes(lbAnker.id))) {
          lbStatus.status = "fehler";
          befund("loeschbuch_anker_abweichend", "Löschbuch-Anker passt nicht zu loeschungen.json.");
        }
      } else if (lbAnker !== null) {
        lbStatus.status = "fehler";
        befund("loeschbuch_fehlt", "Löschbuch-Anker ist vorhanden, aber loeschungen.json fehlt.");
      }
    } catch {
      lbStatus.status = "fehler";
      befund("loeschbuch_ungueltig", "loeschungen.json ist beschädigt oder trägt ein falsches Siegel/Kette.");
    }
    if (lbNachtrag === "FEHLER" || lbNachtrag !== null) {
      befund("loeschbuch_nachtrag_offen", "Offener loeschbuch:nachtrag im Store muss vor einer Rotation geleert werden.");
    }

    // 8. Regelregister-Anker
    await dateiLesenOhneSymlink(path.join(zustand, REGISTER_ANKER_DATEI));
    let regStatus = { status: "fehlt", eintraege: 0 };
    try {
      const regAnker = await registerAnkerLesen({ zustandVerz: zustand, pfeffer: pruefPfeffer });
      const regStand = await store.get(REGISTER_SCHLUESSEL, { type: "json" });
      if (regAnker && regStand) {
        const pr = registerAnkerPruefen(regStand, regAnker, { pfeffer: pruefPfeffer });
        if (pr.ok) regStatus = { status: "ok", eintraege: regAnker.anzahl };
        else {
          regStatus = { status: "fehler", eintraege: regAnker.anzahl };
          befund("regelregister_anker_abweichend", "Regelregister weicht vom externen Anker ab.");
        }
      } else if (regAnker && !regStand) {
        regStatus = { status: "fehler", eintraege: regAnker.anzahl };
        befund("regelregister_stand_fehlt", "Regelregister-Anker existiert, aber regelregister:stand fehlt.");
      } else if (!regAnker && regStand) {
        const pr = registerPruefen(regStand);
        if (!pr.ok) {
          regStatus = { status: "fehler", eintraege: 0 };
          befund("regelregister_ungueltig", "Regelregister im Store ist beschädigt.");
        } else if (Array.isArray(regStand.historie) && regStand.historie.length > 0) {
          regStatus = { status: "fehler", eintraege: regStand.historie.length };
          befund("regelregister_anker_fehlt", "Regelregister hat Einträge, aber regelregister-anker.json fehlt.");
        } else {
          regStatus = { status: "ok", eintraege: 0 };
        }
      }
    } catch {
      regStatus = { status: "fehler", eintraege: 0 };
      befund("regelregister_anker_ungueltig", "regelregister-anker.json ist beschädigt oder trägt ein falsches Siegel.");
    }

    // 9. Vertragsstatus-Anker (+ Waisenprüfung)
    await dateiLesenOhneSymlink(path.join(zustand, VERTRAG_ANKER_DATEI));
    let vsStatus = { status: "fehlt", eintraege: 0, vertraege: 0, verwaist: 0 };
    try {
      const vAnker = await vertragAnkerLesen({ zustandVerz: zustand, pfeffer: pruefPfeffer });
      const vBlobs = await store.list({ prefix: "vertrag:" });
      const gesehen = new Set();
      let abweichend = 0;
      for (const b of vBlobs.blobs) {
        const v = await store.get(b.key, { type: "json" });
        if (!v) continue;
        if (!vAnker) { abweichend++; continue; }
        const pr = vertragAnkerPruefen(v, vAnker, { pfeffer: pruefPfeffer });
        if (!pr.ok) abweichend++;
        gesehen.add(vertragAnkerKennung(v.raum, v.mandantId, pruefPfeffer));
      }
      const verwaist = vAnker ? Object.keys(vAnker.vertraege).filter((k) => !gesehen.has(k)).length : 0;
      if (vAnker || vBlobs.blobs.length > 0) {
        vsStatus = {
          status: abweichend === 0 && verwaist === 0 ? "ok" : "fehler",
          eintraege: vAnker ? Object.keys(vAnker.vertraege).length : 0,
          vertraege: vBlobs.blobs.length,
          verwaist,
        };
        if (verwaist > 0) befund("vertragsstatus_anker_verwaist", `${verwaist} verwaiste(r) Eintrag/Einträge in vertragsstatus-anker.json.`);
        if (abweichend > 0) befund("vertragsstatus_anker_abweichend", `${abweichend} Vertrag/Verträge weichen vom externen Anker ab.`);
      }
    } catch {
      vsStatus = { status: "fehler", eintraege: 0, vertraege: 0, verwaist: 0 };
      befund("vertragsstatus_anker_ungueltig", "vertragsstatus-anker.json ist beschädigt oder trägt ein falsches Siegel.");
    }

    // 10. Vertragsannahme-Anker (inkl. Nachweisketten- und Store-Abgleich)
    await dateiLesenOhneSymlink(path.join(zustand, ANNAHME_ANKER_DATEI));
    let vaStatus = { status: "fehlt", code: "ANKER_DATEI_FEHLT", eintraege: 0, nachweise: 0 };
    const vaRes = await annahmeAnkerSelbstpruefungMitStand({
      zustandVerz: zustand,
      pfeffer: pruefPfeffer,
      erwarteDatei: false,
      store,
    });
    const sp = vaRes.selbstpruefung;
    if (!sp.vorhanden && (!sp.abgleich || (sp.abgleich.nurImSpeicher === 0 && sp.abgleich.abweichend === 0 && sp.abgleich.beschaedigt === 0))) {
      vaStatus = { status: "fehlt", code: sp.code, eintraege: 0, nachweise: 0 };
    } else if (sp.ok) {
      vaStatus = { status: "ok", code: sp.code, eintraege: sp.eintraege, nachweise: sp.nachweise };
    } else {
      vaStatus = { status: "fehler", code: sp.code, eintraege: sp.eintraege, nachweise: sp.nachweise };
      befund("vertragsannahme_anker_ungueltig", `Vertragsannahme-Anker meldet Fehler (${sp.code}).`);
    }

    // 11. WR-4 (Register-Hashes, offene Fälle, JSONL-Vorgangsbuch)
    const wr4Buch = await jsonlKettePruefen(zustand, WR4_VORGANGSBUCH, "centric-wr4-wiederherstellung-v1", pruefPfeffer, true);
    if (wr4Buch.status !== "ok" && wr4Buch.status !== "fehlt") {
      befund("wr4_buch_ungueltig", `${WR4_VORGANGSBUCH} ist beschädigt oder trägt ein falsches Siegel.`);
    }
    let wr4RegisterHashes = 0;
    try {
      const reg = await store.get("betreiber-wr4:register", { type: "json" });
      if (istObjekt(reg) && Array.isArray(reg.eintraege)) {
        for (const e of reg.eintraege) {
          if (!istObjekt(e)) continue;
          const hatHash = HEX64_RE.test(String(e.zugangKennungHash || ""))
            || HEX64_RE.test(String(e.faktorIdHash || ""))
            || (Array.isArray(e.zugangAliasHashes) && e.zugangAliasHashes.length > 0)
            || (Array.isArray(e.personAliasHashes) && e.personAliasHashes.length > 0)
            || (Array.isArray(e.faktorAliasHashes) && e.faktorAliasHashes.length > 0);
          if (hatHash) wr4RegisterHashes++;
        }
      }
    } catch { befund("wr4_register_unlesbar", "betreiber-wr4:register ist nicht lesbar."); }
    const wr4Faelle = await store.list({ prefix: "betreiber-wr4:fall:" });
    let wr4Offen = 0;
    let wr4Beendet = 0;
    for (const b of wr4Faelle.blobs) {
      try {
        const f = await store.get(b.key, { type: "json" });
        if (istObjekt(f) && WR4_LAUFEND.has(String(f.stand || ""))) wr4Offen++;
        else wr4Beendet++;
      } catch {
        befund("wr4_fall_unlesbar", "Mindestens ein WR-4-Fall ist nicht lesbar.");
      }
    }
    if (wr4Offen > 0) {
      befund("wr4_fall_offen", `${wr4Offen} offene(r)/freigegebene(r) WR-4-Fall/Fälle müssen vor einer Rotation abgeschlossen oder widerrufen werden.`);
    }

    // 12. Wiedererteilungs- & Support-Audit-JSONL + Support-Grants
    const weBuch = await jsonlKettePruefen(zustand, VORGANGSBUCH, "centric-wiedererteilung-v1", pruefPfeffer, false);
    if (weBuch.status !== "ok" && weBuch.status !== "fehlt") {
      befund("wiedererteilung_buch_ungueltig", `${VORGANGSBUCH} ist beschädigt oder trägt ein falsches Siegel.`);
    }
    const supAudit = await jsonlKettePruefen(zustand, SUPPORT_AUDIT_DATEI, "centric-supportzugriff-v1", pruefPfeffer, true);
    if (supAudit.status !== "ok" && supAudit.status !== "fehlt") {
      befund("support_audit_ungueltig", `${SUPPORT_AUDIT_DATEI} ist beschädigt oder trägt ein falsches Siegel.`);
    }
    const supportGrants = (await store.list({ prefix: "supportzugriff:grant:" })).blobs.length;

    // 13. Widerrufprotokoll & Verlustbuch
    const wpStatus = await widerrufprotokollPruefen(zustand, pruefPfeffer);
    if (wpStatus.status === "fehler") {
      befund("widerrufprotokoll_ungueltig", "widerrufstand-protokoll.jsonl enthält offene beschädigte Zeilen oder falsche Reparatur-Siegel.");
    }
    const vbStatus = await verlustbuchPruefen(zustand);
    if (vbStatus.status === "fehler") {
      befund("verlustbuch_ungueltig", `${VERLUSTBUCH_DATEI} enthält beschädigte Zeilen.`);
    }

    // 14. Sicherungsstatus (Risiko #2)
    const statusOrdner = path.join(zustand, PROJEKTION_ORDNER);
    let ssStatus = { status: "fehlt", job: "fehlt", probe: "fehlt", kopien: "fehlt" };
    try {
      const sLst = await lstat(statusOrdner);
      if (sLst.isSymbolicLink() || !sLst.isDirectory()) {
        throw new CliFehler("sicherung-status darf kein symbolischer Link sein.", 2);
      }
      await dateiLesenOhneSymlink(path.join(statusOrdner, JOB_DATEI));
      await dateiLesenOhneSymlink(path.join(statusOrdner, PROBE_DATEI));
      const kopieOrdner = path.join(statusOrdner, KOPIE_ORDNER);
      let kopienBefund = "fehlt";
      try {
        const kLst = await lstat(kopieOrdner);
        if (kLst.isSymbolicLink() || !kLst.isDirectory()) {
          throw new CliFehler("sicherung-status/widerrufbuch-letzte darf kein symbolischer Link sein.", 2);
        }
        for (const kn of await readdir(kopieOrdner)) await dateiLesenOhneSymlink(path.join(kopieOrdner, kn));
        await dateiLesenOhneSymlink(path.join(kopieOrdner, KOPIEN_DATEI));
        const kp = await kopienPruefen(kopieOrdner, Object.values(BUECHER), {
          env: { ...env, CENTRIC_PFEFFER: pruefPfeffer },
          streng: true,
        });
        kopienBefund = kp.fehler ? "nicht-beglaubigt" : (kp.vorhanden.length ? "ok" : "fehlt");
      } catch (e) {
        if (e instanceof CliFehler) throw e;
        if (/** @type {any} */ (e).code !== "ENOENT") throw e;
      }
      const bewerten = (x) => (x === null ? "fehlt" : (x === NICHT_BEGLAUBIGT || !istObjekt(x) ? "nicht-beglaubigt" : "ok"));
      const job = bewerten(await statusLesen(path.join(statusOrdner, JOB_DATEI), ART_JOB, {
        env: { ...env, CENTRIC_PFEFFER: pruefPfeffer },
        streng: true,
      }));
      const probe = bewerten(await statusLesen(path.join(statusOrdner, PROBE_DATEI), ART_PROBE, {
        env: { ...env, CENTRIC_PFEFFER: pruefPfeffer },
        streng: true,
      }));
      const fehlerhaft = job === "nicht-beglaubigt" || probe === "nicht-beglaubigt" || kopienBefund === "nicht-beglaubigt";
      ssStatus = { status: fehlerhaft ? "fehler" : "ok", job, probe, kopien: kopienBefund };
      if (fehlerhaft) {
        befund("sicherung_status_ungueltig", "sicherung-status enthält nicht beglaubigte Projektionsdateien (Siegelabweichung).");
      }
    } catch (e) {
      if (e instanceof CliFehler) throw e;
      if (/** @type {any} */ (e).code !== "ENOENT") throw e;
      hinweis("sicherung_status_fehlt", "sicherung-status fehlt — nach einer Rotation müssen widerrufbuch-sicherung.sh und widerrufbuch-probe.sh laufen.");
    }

    // 15. Ephemere Bereiche
    const ephemer = {
      mailbest: (await store.list({ prefix: "mailbest:" })).blobs.length,
      mailbestcode: (await store.list({ prefix: "mailbestcode:" })).blobs.length,
      unzustellbar: (await store.list({ prefix: "unzustellbar:" })).blobs.length,
      zweifaktorNachweis: (await store.list({ prefix: "zweifaktor-nachweis:" })).blobs.length,
      ersteinrichtungOffen,
      ersteinrichtungVerbraucht,
      lohnFreigabeStandardBetriebe: lohnStandardQuittungen,
      datenrettungAktiv: (await store.list({ prefix: "datenrettung:" })).blobs.length,
      sicherungenInApp: (await store.list({ prefix: "sicherung:" })).blobs.length,
      centricTakt: await zaehleStoreDateien(daten, "centric-takt"),
      centricSpur: await zaehleStoreDateien(daten, "centric-spur"),
    };
    if (ephemer.datenrettungAktiv > 0) {
      hinweis("datenrettung_aktiv", `${ephemer.datenrettungAktiv} aktive datenrettung:*-Marke(n) — vor Rotation ablaufen lassen.`);
    }
    if (lohnStandardQuittungen > 0) {
      hinweis("lohn_quittung_neu_ausstellen", `${lohnStandardQuittungen} Betrieb(e) mit aktivem lohnFreigabeStandard — offline Quittungen nach Rotation neu ausstellen.`);
    }
    hinweis("sicherungen_manifest_extern", "Externe restic-/Acronis-Sicherungen tragen MANIFEST.json.pfefferPruefwert des bisherigen Pfeffers — Alt-Pfeffer bis zum Ablauf aller Snapshots getrennt archivieren.");

    const kontobuchEinweg = {
      passwoerter: kbStatus.passwoerter,
      abgeloest: kbStatus.abgeloest,
      vorgemerkt: kbStatus.vorgemerkt,
      gesamt: kbStatus.passwoerter + kbStatus.abgeloest + kbStatus.vorgemerkt,
    };
    const einwegNichtInvertierbar = {
      klassenAnzahl: 10,
      codesP1,
      wiederherstellungCodes: {
        v1: whSaetzeV1,
        v2: whSaetzeV2,
        saetze: whSaetzeV1 + whSaetzeV2,
        codesGesamt: whCodesGesamt,
        codesVerbraucht: whCodesVerbraucht,
      },
      widerrufbuchEintraege: wbStatus.eintraege,
      kontobuchEinweg,
      loeschbuchEintraege: lbStatus.eintraege,
      modulLoeschvermerke,
      wr4RegisterHashes,
      testanspruchVerwaist,
      lohnStandardQuittungen,
      sicherungenManifestHinweis: true,
    };

    const kategorien = {
      reKeybar: {
        accounts: accountBlobs.blobs.length,
        accountsP1,
        kontoIds: kontoIdBlobs.blobs.length,
        kontoIdVerwaist,
        mitglieder: mitgliedBlobs.blobs.length,
        mitgliedlaeufe: mitgliedlaufBlobs.blobs.length,
        testanspruchAktiv,
        testanspruchVerwaist,
        betreiberCodes,
        rollenCodes,
        sonstigeCodes,
        legacySammelKonten,
        ersetztDurchKetten,
        lohnfreigabeKw,
        lohnfreigabeZ1,
      },
      zweifaktor: {
        bestanden: kapselPruefung.bestanden,
        pruefbar: kapselPruefung.pruefbar,
        gesamt: kapselPruefung.gesamt,
        ok: kapselPruefung.ok,
        fehlgeschlagen: kapselPruefung.fehlgeschlagen,
        lesefehler: kapselPruefung.lesefehler,
        eintraege: kapselPruefung.eintraege,
        platzhalter: kapselPruefung.platzhalter,
        wechselKapseln: kapselPruefung.wechselKapseln,
        versionen: kapselPruefung.versionen,
      },
      betreiber2faKopplung: {
        mitZweitemFaktor,
        entkoppelt,
      },
      neuSiegelnAnker: {
        widerrufbuch: wbStatus,
        kontowiderrufbuch: kbStatus,
        loeschbuch: lbStatus,
        moduldatenLoeschvermerke: {
          gesamt: modulLoeschvermerke,
          passend: lvPassend,
          abweichend: lvAbweichend,
          ohneKennung: lvOhneKennung,
          protokollPseudonyme: modulprotokollPseudonyme,
        },
        regelregisterAnker: regStatus,
        vertragsstatusAnker: vsStatus,
        vertragsannahmeAnker: vaStatus,
        betreiberWiederherstellung: { ...wr4Buch, registerHashes: wr4RegisterHashes, faelleOffen: wr4Offen, faelleBeendet: wr4Beendet },
        betreiberWiedererteilung: weBuch,
        supportzugriffAudit: { ...supAudit, grants: supportGrants },
        widerrufprotokoll: wpStatus,
        verlustbuch: vbStatus,
        sicherungStatus: ssStatus,
      },
      ephemer,
      einwegNichtInvertierbar,
    };

    const trockenAbdruck = sha256Hex(JSON.stringify({
      fassung: FASSUNG,
      modus: a.migrationsModus,
      daten: datenErfassung,
      zustand: zustandErfassung,
      kategorien,
      befunde: befunde.map((b) => b.code),
    })).slice(0, 16);

    const exitCode = !kapselPruefung.bestanden ? 3 : (befunde.length > 0 ? 1 : 0);
    const ok = exitCode === 0;
    const bericht = {
      fassung: FASSUNG,
      befehl: a.befehl,
      modus: a.migrationsModus,
      nurLesend: true,
      zielPfefferGeprueft: hatZielPfeffer,
      ok,
      exitCode,
      trockenAbdruck,
      kategorien,
      befunde,
      hinweise,
    };
    const text = a.json ? `${JSON.stringify(bericht, null, 2)}\n` : textBerichtErzeugen(bericht);
    return { ok, code: exitCode, bericht, text };
  } catch (e) {
    const code = e instanceof CliFehler ? e.code : 1;
    const fehlerText = e instanceof CliFehler
      ? e.message
      : `Interner Prüffehler (${/** @type {any} */ (e)?.code || /** @type {any} */ (e)?.name || "Fehler"}).`;
    if (jsonAusgabe) {
      const bericht = { fassung: FASSUNG, nurLesend: true, ok: false, exitCode: code, fehler: fehlerText };
      return { ok: false, code, bericht, text: `${JSON.stringify(bericht, null, 2)}\n` };
    }
    return { ok: false, code, text: `FEHLER: ${fehlerText}\n` };
  }
}

const direkt = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (direkt) {
  ausfuehren(process.argv.slice(2), process.env).then((r) => {
    (r.ok ? process.stdout : process.stderr).write(r.text, () => process.exit(r.code));
  });
}
