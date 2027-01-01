#!/usr/bin/env node
/* ==========================================================================
   OP-13 · `CENTRIC_PFEFFER` INVENTUR-, PRÜF- & OFFLINE-RE-KEYING-WERKZEUG
   (PR-1 rein lesend + PR-2 Offline-`hart-schnitt` + PR-3 `dual-uebergang`)

   Default bleibt strikt rein lesend (`--trocken`, 0 Schreibzugriffe).

   Aufruf:
     # Default / Trockenlauf (rein lesend, 0 Schreibzugriffe)
     node server/werkzeug/pfeffer-rotieren.mjs [--trocken] [--json]
       --daten <PFAD> --zustand <PFAD> [--modus hart-schnitt|dual-uebergang]

     # Nur Verifikation (rein lesend, 0 Schreibzugriffe)
     node server/werkzeug/pfeffer-rotieren.mjs --nur-pruefen [--json]
       --daten <PFAD> --zustand <PFAD> [--modus hart-schnitt|dual-uebergang]

     # Offline-Rotation (hart-schnitt oder dual-uebergang; alle 3 Pflicht-Flags nötig!)
     node server/werkzeug/pfeffer-rotieren.mjs --ausfuehren
       --modus hart-schnitt|dual-uebergang --bestaetigung JA
       --daten <PFAD> --zustand <PFAD> --backup-dir <PFAD>
       [--env-datei <PFAD>] [--aktenzeichen <AZ>]
       [--trocken-abdruck <16hex>] [--json]

     # Manueller Rollback anhand eines geprüften Backup-Verzeichnisses
     node server/werkzeug/pfeffer-rotieren.mjs --rollback <manifest-dir>
       --bestaetigung JA [--daten <PFAD>] [--zustand <PFAD>]
       [--env-datei <PFAD>] [--json]

   Geheimnisse kommen ausschließlich über die Umgebung (`CENTRIC_PFEFFER`,
   `CENTRIC_PFEFFER_ALT`, `CENTRIC_PFEFFER_NEU`), nie als CLI-Argument und
   erscheinen nie in Ausgabe, Bericht, Journal, Manifest oder Fehlertexten.

   Exit-Codes:
     0  OK (`--trocken`/`--nur-pruefen` bestanden, `--ausfuehren` committed
        oder idempotent `bereits-rotiert`, `--rollback` abgeschlossen)
     1  Preflight-Befund (beschädigtes Buch/Siegel/Anker, offener WR-4-Fall,
        offener Nachtrag/Verwurf, entkoppelte 2FA-Faktor-ID, Protokoll- oder
        Löschvermerk-Abweichung, Abdruck-Mismatch, Backup-Prüffehler)
     2  Konfigurations-, Argument-, Pfad-, Symlink- oder Modusfehler
        (inkl. fehlendes `--bestaetigung JA`, Schlüssel-Konflikt,
        Geheimnis im CLI-Arg)
     3  Kapselprüfung oder Staging-Gegenprobe fehlgeschlagen (`pfefferAllePruefen`)
     4  Tausch- oder Rollback-I/O-Fehler (manuelle Prüfung via Journal nötig)
    75  Prozesssperre (`.prozess`) aktiv belegt
   ========================================================================== */

import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { constants } from "node:fs";
import { chmod, lstat, mkdir, open, readdir, rename, rm, rmdir, unlink } from "node:fs/promises";
import { hostname } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { pfefferAllePruefen, pfefferAllePruefenMitUebergang } from "../lib/pfeffer-pruefen.mjs";
import { ablageBelegen, SPERRDATEI, VERALTET_MS } from "../lib/prozesssperre.mjs";
import { ueberlappen } from "../lib/schluesselepoche.mjs";
import { mailNormieren } from "../lib/adressen.mjs";
import { anspruchsAdresse } from "../lib/provisionierung.mjs";
import { betreiberZweifaktorId, rollenZweifaktorId, zweifaktorRolle } from "../lib/betreiber-zweifaktor.mjs";
import { kontoFaktorId } from "../lib/kontofaktor.mjs";
import { loeschvermerkHashOhneKennung, personPseudonym } from "../lib/modulschreibwege.mjs";
import { kontaktBezug } from "../lib/lohnfreigabe-eigenkontakt.mjs";
import {
  buchLesen,
  buchNeu,
  buchSchreiben,
  betriebsKennung,
  markeZerlegen,
  ANKER_SCHLUESSEL,
  NACHTRAG_SCHLUESSEL,
  MARKE_PRAEFIX,
  REGIME_PRAEFIX,
  BUCH_DATEI,
} from "../lib/widerrufbuch.mjs";
import {
  kontobuchLesen,
  kontobuchNeu,
  kontobuchSchreiben,
  kontoKennung,
  mitgliedKennung,
  faktorPflichtKennung,
  whCodeKennung,
  personKennung,
  KONTOBUCH_ANKER,
  KONTOBUCH_NACHTRAG,
  KONTOBUCH_VERWURF,
  KONTOBUCH_DATEI,
} from "../lib/kontowiderrufbuch.mjs";
import {
  loeschbuchLesen,
  loeschbuchNeu,
  loeschbuchSchreiben,
  eintragAnhaengen,
  eintraegeDesRaums,
  kennungen as loeschbuchKennungen,
  AUSNAHME_DATEI,
  LOESCHBUCH_ANKER,
  LOESCHBUCH_NACHTRAG,
  LOESCHBUCH_STAND,
  LOESCHBUCH_DATEI,
  OHNE_CODES,
} from "../lib/loeschbuch.mjs";
import {
  registerAnkerLesen,
  registerAnkerPruefen,
  registerAnkerSiegel,
  registerPruefen,
  REGISTER_ANKER_DATEI,
} from "../lib/regelregister.mjs";
import { REGISTER_SCHLUESSEL } from "../lib/regelregister-ablage.mjs";
import {
  vertragAnkerLesen,
  vertragAnkerPruefen,
  vertragAnkerKennung,
  vertragAnkerSiegel,
  vertragSchluessel,
  VERTRAG_ANKER_DATEI,
} from "../lib/vertragsstatus-ablage.mjs";
import {
  annahmeAnkerLesen,
  annahmeAnkerSelbstpruefungMitStand,
  annahmeAnkerKennung,
  annahmeAnkerSiegel,
  annahmeNachweisErstellen,
  ANNAHME_ANKER_DATEI,
} from "../lib/vertragsannahme-anker.mjs";
import { annahmeLesen } from "../lib/vertragsannahme.mjs";
import { WR4_VORGANGSBUCH } from "../lib/betreiber-wiederherstellung.mjs";
import { VORGANGSBUCH } from "../lib/betreiber-wiedererteilung.mjs";
import { SUPPORT_AUDIT_DATEI } from "../lib/supportzugriff.mjs";
import { PROTOKOLL_DATEI, ISOLIERT_VERZ, GRUNDLAGEN, TOLERANZ_MS } from "../lib/widerrufprotokoll.mjs";
import { VERLUSTBUCH_DATEI } from "../lib/verlustbuch.mjs";
import { BUECHER, ZUSATZ_BUECHER, JSON_SET_BUECHER } from "../lib/widerrufbuchsicherung.mjs";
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
const STORE_NAME_MAX = 200;
const MAX_DATEI_BYTES = 64 * 1024 * 1024;
const PFEFFER_NEU_MIN = 32;
const PFEFFER_NEU_ENTROPIE_MIN = 16;
const GEHEIM_FLAG_RE = /(pfeffer|secret|geheim|key|token|pass|schluessel)/i;
const AKTENZEICHEN_RE = /^[A-Za-z0-9._/-]{1,40}$/;
const HEX8_RE = /^[0-9a-f]{8}$/;
const HEX16_RE = /^[0-9a-f]{16}$/;
const HEX32_RE = /^[0-9a-f]{32}$/;
const HEX64_RE = /^[0-9a-f]{64}$/;
const K1_MIT_KENNUNG_RE = /^k1:([0-9a-f]{8}):[0-9a-f]{32}$/;
const K1_OHNE_KENNUNG_RE = /^k1:[0-9a-f]{32}$/;
const P1_SCHLUESSEL_RE = /^p1:[0-9a-f]{64}$/;
const WR4_LAUFEND = new Set(["offen", "freigegeben"]);
const O_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
const SHA256SUMS_ZEILE_RE = /^([0-9a-f]{64}) {2}([^\0\r\n]+)$/;
const MANIFEST_JSON = "manifest.json";
const MANIFEST_ENV = "manifest.env";
const SHA256SUMS_DATEI = "SHA256SUMS";
const JOURNAL_DATEI = "ROTATION-JOURNAL.json";
const ENV_BACKUP_DATEI = "env.vor-rotation";
const ERLAUBTE_MODI = new Set(["hart-schnitt", "dual-uebergang"]);
const EXTERNE_NACHARBEITEN = Object.freeze([
  "widerrufbuch-sicherung.sh (--erster-lauf / neuer RESTIC_HOST)",
  "widerrufbuch-probe.sh (erneuert sicherung-status/*)",
  "regelregister-anker-export.sh (Tip-Archiv & neuer Export)",
  "sicherung-ausser-haus.sh (erstes Vollbackup unter NEU) + wiederherstellung-probe.sh",
  "neue Zugangscodes & Wiederherstellungscodes ausstellen, WR-4-Register ggf. neu hinterlegen, Lohn-Quittungen neu ausstellen",
  "CENTRIC_PFEFFER_ALT getrennt im Passwortmanager verwahren bis alle 14+ Acronis-, 208+ WB- und 90-d-In-App-Sicherungen abgelaufen sind",
]);
const EXTERNE_NACHARBEITEN_DUAL = Object.freeze([
  ...EXTERNE_NACHARBEITEN,
  "dual-uebergang abschließen: alle Alt-Zugangscodes ablösen, CENTRIC_PFEFFER_ALT aus der Laufzeitumgebung entfernen und `--nur-pruefen --modus hart-schnitt` ausschließlich mit CENTRIC_PFEFFER bestehen",
]);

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

/** @param {string|Buffer} x */
const sha256Hex = (x) => createHash("sha256").update(x).digest("hex");

/** @param {string} pfeffer */
const pfefferPruefwert = (pfeffer) =>
  sha256Hex(`centric-sicherung-pfeffer-v1:${pfeffer}`).slice(0, 16);

/** @param {string} pfeffer @param {string} text */
const p1Hmac = (pfeffer, text) =>
  `p1:${createHmac("sha256", pfeffer).update(String(text)).digest("hex")}`;

/** @param {string} text */
const legacySha256 = (text) => sha256Hex(String(text));

/** @param {any} x */
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
/** Hat der Betrieb eine Aktivierung des Vier-Augen-Prinzips, zu der eine Quittung gehört (Variante C: regeln; Altformat: nicht zurückgenommen)? */
const lohnStandardMitQuittung = (std) => istObjekt(std) && (Array.isArray(std.regeln) ? std.regeln.some((r) => istObjekt(r) && r.aktiv === true) : !std.zurueckgenommen);

/** @param {string} zeit */
function utcStempel(zeit = new Date().toISOString()) {
  return zeit.replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

/** @param {string} roh */
function schluesselAusDateiname(roh) {
  if (!roh.endsWith(".json")) return null;
  try { return decodeURIComponent(roh.slice(0, -5)); } catch { return null; }
}

/** @param {string} schluessel */
function dateinameFuerSchluessel(schluessel) {
  if (typeof schluessel !== "string" || !schluessel.length) {
    throw new CliFehler("Leerer Ablage-Schlüssel abgewiesen.", 1);
  }
  let aus = "";
  for (const byte of Buffer.from(schluessel, "utf8")) {
    const z = String.fromCharCode(byte);
    aus += /[A-Za-z0-9_-]/.test(z) ? z : "%" + byte.toString(16).toUpperCase().padStart(2, "0");
  }
  if (aus.length > STORE_NAME_MAX) {
    throw new CliFehler("Ablage-Schlüssel überschreitet die zulässige Dateinamenlänge.", 1);
  }
  return `${aus}.json`;
}

/** @param {string|null} roh @param {string} label */
function pfadTextPruefen(roh, label) {
  if (typeof roh !== "string" || !roh.trim()) {
    throw new CliFehler(`${label} fehlt (bitte per Flag übergeben).`, 2);
  }
  if (roh.includes("\0")) throw new CliFehler(`${label} enthält ein unzulässiges Null-Byte.`, 2);
  if (roh.split(/[\\/]+/).includes("..")) {
    throw new CliFehler(`${label} darf keine '..'-Segmente enthalten.`, 2);
  }
  return path.resolve(roh);
}

/** @param {string} schluessel @param {string} prefix */
function raumMandantZerlegen(schluessel, prefix) {
  if (typeof schluessel !== "string" || !schluessel.startsWith(prefix)) return null;
  const rest = schluessel.slice(prefix.length);
  const idx = rest.lastIndexOf(":");
  if (idx <= 0 || idx === rest.length - 1) return null;
  return { raum: rest.slice(0, idx), mandantId: rest.slice(idx + 1) };
}

/** Argumente streng nach Allowlist lesen; niemals Werte oder unbekannte Flag-Namen spiegeln. */
function argumenteLesen(argv) {
  /** @type {{
   *   befehl: "trocken"|"nur-pruefen"|"ausfuehren"|"rollback"|null,
   *   json: boolean,
   *   daten: string|null,
   *   ablage: string|null,
   *   zustand: string|null,
   *   migrationsModus: string|null,
   *   bestaetigung: string|null,
   *   backupDir: string|null,
   *   rollbackDir: string|null,
   *   envDatei: string|null,
   *   aktenzeichen: string|null,
   *   trockenAbdruck: string|null,
   * }} */
  const a = {
    befehl: null,
    json: false,
    daten: null,
    ablage: null,
    zustand: null,
    migrationsModus: null,
    bestaetigung: null,
    backupDir: null,
    rollbackDir: null,
    envDatei: null,
    aktenzeichen: null,
    trockenAbdruck: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = String(argv[i]);
    const stelle = i + 1;
    if (arg.startsWith("--") && GEHEIM_FLAG_RE.test(arg.split("=")[0])) {
      throw new CliFehler(`Unzulässiges Argument (Stelle ${stelle}): Geheimnisse/Pfeffer dürfen ausschließlich über die Umgebung übergeben werden, niemals als CLI-Argument.`, 2);
    }
    if (arg === "--trocken") {
      if (a.befehl !== null) throw new CliFehler(`Doppeltes oder widersprüchliches Modus-Argument (Stelle ${stelle}).`, 2);
      a.befehl = "trocken";
      continue;
    }
    if (arg === "--nur-pruefen") {
      if (a.befehl !== null) throw new CliFehler(`Doppeltes oder widersprüchliches Modus-Argument (Stelle ${stelle}).`, 2);
      a.befehl = "nur-pruefen";
      continue;
    }
    if (arg === "--ausfuehren") {
      if (a.befehl !== null) throw new CliFehler(`Doppeltes oder widersprüchliches Modus-Argument (Stelle ${stelle}).`, 2);
      a.befehl = "ausfuehren";
      continue;
    }
    if (arg === "--json") {
      if (a.json) throw new CliFehler(`Doppeltes Argument (Stelle ${stelle}).`, 2);
      a.json = true;
      continue;
    }
    if (
      arg === "--rollback"
      || arg === "--daten"
      || arg === "--ablage"
      || arg === "--zustand"
      || arg === "--modus"
      || arg === "--bestaetigung"
      || arg === "--backup-dir"
      || arg === "--env-datei"
      || arg === "--aktenzeichen"
      || arg === "--trocken-abdruck"
    ) {
      if (i + 1 >= argv.length) throw new CliFehler(`Fehlender Wert für Argument (Stelle ${stelle}).`, 2);
      const wert = String(argv[++i]);
      if (!wert || wert.startsWith("--")) throw new CliFehler(`Ungültiger Wert für Argument (Stelle ${stelle}).`, 2);
      if (arg === "--rollback") {
        if (a.befehl !== null) throw new CliFehler(`Doppeltes oder widersprüchliches Modus-Argument (Stelle ${stelle}).`, 2);
        a.befehl = "rollback";
        a.rollbackDir = wert;
      } else if (arg === "--daten") {
        if (a.daten !== null || a.ablage !== null) throw new CliFehler(`Doppeltes oder widersprüchliches Pfad-Argument (Stelle ${stelle}).`, 2);
        a.daten = wert;
      } else if (arg === "--ablage") {
        if (a.ablage !== null || a.daten !== null) throw new CliFehler(`Doppeltes oder widersprüchliches Pfad-Argument (Stelle ${stelle}).`, 2);
        a.ablage = wert;
      } else if (arg === "--zustand") {
        if (a.zustand !== null) throw new CliFehler(`Doppeltes Pfad-Argument (Stelle ${stelle}).`, 2);
        a.zustand = wert;
      } else if (arg === "--modus") {
        if (a.migrationsModus !== null) throw new CliFehler(`Doppeltes Modus-Argument (Stelle ${stelle}).`, 2);
        a.migrationsModus = wert;
      } else if (arg === "--bestaetigung") {
        if (a.bestaetigung !== null) throw new CliFehler(`Doppeltes Bestätigungs-Argument (Stelle ${stelle}).`, 2);
        a.bestaetigung = wert;
      } else if (arg === "--backup-dir") {
        if (a.backupDir !== null) throw new CliFehler(`Doppeltes Pfad-Argument (Stelle ${stelle}).`, 2);
        a.backupDir = wert;
      } else if (arg === "--env-datei") {
        if (a.envDatei !== null) throw new CliFehler(`Doppeltes Pfad-Argument (Stelle ${stelle}).`, 2);
        a.envDatei = wert;
      } else if (arg === "--aktenzeichen") {
        if (a.aktenzeichen !== null) throw new CliFehler(`Doppeltes Argument (Stelle ${stelle}).`, 2);
        a.aktenzeichen = wert;
      } else {
        if (a.trockenAbdruck !== null) throw new CliFehler(`Doppeltes Argument (Stelle ${stelle}).`, 2);
        a.trockenAbdruck = wert;
      }
      continue;
    }
    throw new CliFehler(`Unbekanntes oder unzulässiges Argument (Stelle ${stelle}).`, 2);
  }

  const befehl = a.befehl ?? "trocken";

  if (befehl === "ausfuehren") {
    if (!a.migrationsModus || !ERLAUBTE_MODI.has(a.migrationsModus)) {
      throw new CliFehler("`--ausfuehren` erfordert explizit `--modus hart-schnitt` oder `--modus dual-uebergang`.", 2);
    }
    if (a.bestaetigung !== "JA") {
      throw new CliFehler("`--ausfuehren` erfordert explizit `--bestaetigung JA`.", 2);
    }
    if (!a.backupDir) {
      throw new CliFehler("`--ausfuehren` erfordert `--backup-dir <PFAD>` außerhalb von Daten und Zustand.", 2);
    }
  } else if (befehl === "rollback") {
    if (a.bestaetigung !== "JA") {
      throw new CliFehler("`--rollback` erfordert explizit `--bestaetigung JA`.", 2);
    }
    if (a.migrationsModus !== null) {
      throw new CliFehler("`--modus` ist bei `--rollback` nicht zulässig.", 2);
    }
    if (a.backupDir !== null || a.trockenAbdruck !== null || a.aktenzeichen !== null) {
      throw new CliFehler("Unzulässige Zusatz-Option für `--rollback`.", 2);
    }
  } else {
    if (a.migrationsModus !== null && !ERLAUBTE_MODI.has(a.migrationsModus)) {
      throw new CliFehler("Unbekannter Wert für `--modus` (erlaubt: `hart-schnitt`, `dual-uebergang`).", 2);
    }
    if (a.bestaetigung !== null || a.backupDir !== null || a.envDatei !== null || a.trockenAbdruck !== null || a.aktenzeichen !== null) {
      throw new CliFehler("Schreib-Optionen sind nur mit `--ausfuehren` bzw. `--rollback` zulässig.", 2);
    }
  }

  if (a.aktenzeichen !== null && (!AKTENZEICHEN_RE.test(a.aktenzeichen) || a.aktenzeichen.includes(".."))) {
    throw new CliFehler("Ungültiges Format für `--aktenzeichen` (erlaubt: A-Za-z0-9._/-, 1–40 Zeichen, kein '..').", 2);
  }
  if (a.trockenAbdruck !== null && !HEX16_RE.test(a.trockenAbdruck)) {
    throw new CliFehler("Ungültiges Format für `--trocken-abdruck` (erwartet: 16 Kleinbuchstaben-Hexzeichen).", 2);
  }

  return {
    befehl,
    json: a.json,
    datenRoh: a.daten ?? a.ablage,
    zustandRoh: a.zustand,
    migrationsModus: a.migrationsModus ?? "hart-schnitt",
    backupDirRoh: a.backupDir,
    rollbackDirRoh: a.rollbackDir,
    envDateiRoh: a.envDatei,
    aktenzeichen: a.aktenzeichen ?? "OP13-ROTATION",
    trockenAbdruckErwartet: a.trockenAbdruck,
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

/** @param {"trocken"|"nur-pruefen"|"ausfuehren"|"rollback"} befehl @param {NodeJS.ProcessEnv} env @param {string} [migrationsModus] */
function pfefferAusEnv(befehl, env, migrationsModus = "hart-schnitt") {
  const hatBasis = Object.hasOwn(env, "CENTRIC_PFEFFER") && env.CENTRIC_PFEFFER !== undefined;
  const hatAlt = Object.hasOwn(env, "CENTRIC_PFEFFER_ALT") && env.CENTRIC_PFEFFER_ALT !== undefined;
  const hatNeu = Object.hasOwn(env, "CENTRIC_PFEFFER_NEU") && env.CENTRIC_PFEFFER_NEU !== undefined;
  const istDual = migrationsModus === "dual-uebergang";

  if (befehl === "ausfuehren") {
    if (!hatAlt || !hatNeu) {
      throw new CliFehler("`--ausfuehren` erfordert sowohl CENTRIC_PFEFFER_ALT als auch CENTRIC_PFEFFER_NEU in der Umgebung.", 2);
    }
    const alt = pfefferValidieren(env.CENTRIC_PFEFFER_ALT, "CENTRIC_PFEFFER_ALT");
    const neu = pfefferValidieren(env.CENTRIC_PFEFFER_NEU, "CENTRIC_PFEFFER_NEU", { stark: true });
    if (gleichFest(alt, neu)) {
      throw new CliFehler("CENTRIC_PFEFFER_NEU darf nicht mit CENTRIC_PFEFFER_ALT übereinstimmen.", 2);
    }
    if (istDual && hatBasis) {
      const basis = pfefferValidieren(env.CENTRIC_PFEFFER, "CENTRIC_PFEFFER");
      if (!gleichFest(basis, alt) && !gleichFest(basis, neu)) {
        throw new CliFehler("Schlüsselkonflikt: CENTRIC_PFEFFER stimmt bei `--modus dual-uebergang` weder mit CENTRIC_PFEFFER_ALT noch mit CENTRIC_PFEFFER_NEU überein.", 2);
      }
    }
    return { pruefPfeffer: alt, altPfeffer: alt, neuPfeffer: neu, uebergangsAltPfeffer: null, hatZielPfeffer: true };
  }

  if (befehl === "rollback") {
    let alt = null;
    if (hatAlt) alt = pfefferValidieren(env.CENTRIC_PFEFFER_ALT, "CENTRIC_PFEFFER_ALT");
    else if (hatBasis) alt = pfefferValidieren(env.CENTRIC_PFEFFER, "CENTRIC_PFEFFER");
    return { pruefPfeffer: alt, altPfeffer: alt, neuPfeffer: null, uebergangsAltPfeffer: null, hatZielPfeffer: false };
  }

  if (befehl === "nur-pruefen") {
    if (istDual) {
      if (hatBasis) {
        const basis = pfefferValidieren(env.CENTRIC_PFEFFER, "CENTRIC_PFEFFER");
        let alt = null;
        if (hatAlt) {
          alt = pfefferValidieren(env.CENTRIC_PFEFFER_ALT, "CENTRIC_PFEFFER_ALT");
          if (gleichFest(basis, alt)) {
            throw new CliFehler("CENTRIC_PFEFFER_ALT darf nicht mit CENTRIC_PFEFFER übereinstimmen.", 2);
          }
        }
        if (hatNeu) {
          const neu = pfefferValidieren(env.CENTRIC_PFEFFER_NEU, "CENTRIC_PFEFFER_NEU", { stark: true });
          if (!gleichFest(basis, neu) && !(alt !== null && gleichFest(basis, alt))) {
            throw new CliFehler("Schlüsselkonflikt: CENTRIC_PFEFFER stimmt bei `--modus dual-uebergang` weder mit CENTRIC_PFEFFER_ALT noch mit CENTRIC_PFEFFER_NEU überein.", 2);
          }
        }
        return { pruefPfeffer: basis, altPfeffer: alt, neuPfeffer: null, uebergangsAltPfeffer: alt, hatZielPfeffer: false };
      }
      if (hatAlt && hatNeu) {
        const alt = pfefferValidieren(env.CENTRIC_PFEFFER_ALT, "CENTRIC_PFEFFER_ALT");
        const neu = pfefferValidieren(env.CENTRIC_PFEFFER_NEU, "CENTRIC_PFEFFER_NEU", { stark: true });
        if (gleichFest(alt, neu)) {
          throw new CliFehler("CENTRIC_PFEFFER_NEU darf nicht mit CENTRIC_PFEFFER_ALT übereinstimmen.", 2);
        }
        return { pruefPfeffer: neu, altPfeffer: alt, neuPfeffer: neu, uebergangsAltPfeffer: alt, hatZielPfeffer: true };
      }
      if (hatNeu) {
        const p = pfefferValidieren(env.CENTRIC_PFEFFER_NEU, "CENTRIC_PFEFFER_NEU", { stark: true });
        return { pruefPfeffer: p, altPfeffer: null, neuPfeffer: p, uebergangsAltPfeffer: null, hatZielPfeffer: true };
      }
      throw new CliFehler("CENTRIC_PFEFFER (bzw. CENTRIC_PFEFFER_ALT und CENTRIC_PFEFFER_NEU) muss in der Umgebung gesetzt sein.", 2);
    }
    if (hatBasis) {
      const p = pfefferValidieren(env.CENTRIC_PFEFFER, "CENTRIC_PFEFFER");
      return { pruefPfeffer: p, altPfeffer: p, neuPfeffer: null, uebergangsAltPfeffer: null, hatZielPfeffer: false };
    }
    if (hatNeu) {
      const p = pfefferValidieren(env.CENTRIC_PFEFFER_NEU, "CENTRIC_PFEFFER_NEU", { stark: true });
      return { pruefPfeffer: p, altPfeffer: null, neuPfeffer: p, uebergangsAltPfeffer: null, hatZielPfeffer: true };
    }
    throw new CliFehler("CENTRIC_PFEFFER (bzw. CENTRIC_PFEFFER_NEU) muss in der Umgebung gesetzt sein.", 2);
  }

  let basis = null;
  let alt = null;
  let neu = null;
  if (hatBasis) basis = pfefferValidieren(env.CENTRIC_PFEFFER, "CENTRIC_PFEFFER");
  if (hatAlt) alt = pfefferValidieren(env.CENTRIC_PFEFFER_ALT, "CENTRIC_PFEFFER_ALT");
  if (hatNeu) neu = pfefferValidieren(env.CENTRIC_PFEFFER_NEU, "CENTRIC_PFEFFER_NEU", { stark: true });

  if (istDual && basis !== null && alt !== null) {
    if (gleichFest(basis, alt)) {
      throw new CliFehler("CENTRIC_PFEFFER_ALT darf nicht mit CENTRIC_PFEFFER übereinstimmen.", 2);
    }
    if (neu !== null && !gleichFest(basis, neu)) {
      throw new CliFehler("Schlüsselkonflikt: CENTRIC_PFEFFER stimmt bei `--modus dual-uebergang` weder mit CENTRIC_PFEFFER_ALT noch mit CENTRIC_PFEFFER_NEU überein.", 2);
    }
    return { pruefPfeffer: basis, altPfeffer: alt, neuPfeffer: neu, uebergangsAltPfeffer: alt, hatZielPfeffer: neu !== null };
  }

  const aktivAlt = alt ?? basis;
  if (!aktivAlt) throw new CliFehler("CENTRIC_PFEFFER bzw. CENTRIC_PFEFFER_ALT muss in der Umgebung gesetzt sein.", 2);
  if (neu !== null && gleichFest(aktivAlt, neu)) {
    throw new CliFehler("CENTRIC_PFEFFER_NEU darf nicht mit dem aktuellen Pfeffer übereinstimmen.", 2);
  }
  return { pruefPfeffer: aktivAlt, altPfeffer: aktivAlt, neuPfeffer: neu, uebergangsAltPfeffer: null, hatZielPfeffer: neu !== null };
}

/** @param {string|null} roh @param {string} label */
async function verzeichnisPruefen(roh, label) {
  const absolut = pfadTextPruefen(roh, label);
  let lst;
  try {
    lst = await lstat(absolut);
  } catch (e) {
    const code = /** @type {any} */ (e).code;
    throw new CliFehler(`${label} nicht lesbar oder nicht vorhanden (${code || "Fehler"}).`, 2);
  }
  if (lst.isSymbolicLink()) throw new CliFehler(`${label} darf kein symbolischer Link sein.`, 2);
  if (!lst.isDirectory()) throw new CliFehler(`${label} muss ein Verzeichnis sein.`, 2);
  return absolut;
}

/** Prüft eine reguläre Datei ohne Symlink-Verfolgung; gibt Inhalt + stat zurück (null bei ENOENT). @param {string} datei */
async function dateiLesenMitStatOhneSymlink(datei) {
  let lst;
  try {
    lst = await lstat(datei);
  } catch (e) {
    if (/** @type {any} */ (e).code === "ENOENT") return null;
    throw e;
  }
  if (lst.isSymbolicLink()) throw new CliFehler("Symbolischer Link im Daten-, Zustands- oder Sicherungsverzeichnis abgewiesen.", 2);
  if (!lst.isFile()) throw new CliFehler("Unerwarteter Dateityp im Daten-, Zustands- oder Sicherungsverzeichnis abgewiesen.", 2);
  if (lst.size > MAX_DATEI_BYTES) throw new CliFehler("Datei überschreitet die zulässige Lesegröße.", 1);
  let fh;
  try {
    fh = await open(datei, O_FLAGS);
    const st = await fh.stat();
    if (!st.isFile() || st.dev !== lst.dev || st.ino !== lst.ino) {
      throw new CliFehler("Datei wurde während des Lesens verändert oder ersetzt.", 2);
    }
    if (st.size > MAX_DATEI_BYTES) throw new CliFehler("Datei überschreitet die zulässige Lesegröße.", 1);
    return { buf: await fh.readFile(), mtimeMs: st.mtimeMs, mode: st.mode & 0o777 };
  } finally {
    if (fh) await fh.close();
  }
}

/** @param {string} datei */
async function dateiLesenOhneSymlink(datei) {
  const res = await dateiLesenMitStatOhneSymlink(datei);
  return res ? res.buf : null;
}

/** @param {string} dir */
async function verzeichnisSync(dir) {
  let dh;
  try {
    dh = await open(dir, "r");
    await dh.sync();
  } catch {
    /* Dateisysteme ohne Verzeichnis-fsync */
  } finally {
    if (dh) await dh.close();
  }
}

/** Atomares Schreiben einer Datei mit fsync, chmod und Verzeichnis-fsync. @param {string} ziel @param {Buffer|string} inhalt @param {number} [modus] */
async function dateiAtomarSchreiben(ziel, inhalt, modus = 0o600) {
  const dir = path.dirname(ziel);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const tmp = `${ziel}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`;
  const fh = await open(tmp, "wx", modus);
  try {
    await fh.writeFile(inhalt);
    await fh.sync();
  } catch (e) {
    await fh.close().catch(() => {});
    await rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
  await fh.close();
  try {
    await rename(tmp, ziel);
    await chmod(ziel, modus);
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
  await verzeichnisSync(dir);
}

/** Prüft rekursiv auf Symlinks und erzeugt deterministische Hash-Zeilen. @param {string} wurzel @param {{ausschliessen?: Set<string>}} [o] */
async function verzeichnisPruefenUndErfassen(wurzel, { ausschliessen = new Set() } = {}) {
  /** @type {Array<[string, number, string]>} */
  const eintraege = [];
  const laufen = async (dir) => {
    const namen = (await readdir(dir)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const name of namen) {
      const voll = path.join(dir, name);
      const rel = path.relative(wurzel, voll);
      if (ausschliessen.has(rel)) continue;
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
        eintraege.push([`F:${rel}`, buf.length, sha256Hex(buf)]);
      } else {
        throw new CliFehler("Unerwarteter Dateityp im Daten- oder Zustandsverzeichnis abgewiesen.", 2);
      }
    }
  };
  await laufen(wurzel);
  return eintraege;
}

/** Kopiert einen Verzeichnisbaum strikt ohne Symlinks mit Eigentümer-Rechten (max 0700/0600). @param {string} quelle @param {string} ziel @param {{ausschliessen?: Set<string>}} [o] */
async function verzeichnisKopieren(quelle, ziel, { ausschliessen = new Set() } = {}) {
  await mkdir(ziel, { recursive: true, mode: 0o700 });
  await chmod(ziel, 0o700);
  const laufen = async (qDir, zDir) => {
    const namen = (await readdir(qDir)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const name of namen) {
      const qVoll = path.join(qDir, name);
      const rel = path.relative(quelle, qVoll);
      if (ausschliessen.has(rel)) continue;
      const zVoll = path.join(zDir, name);
      const lst = await lstat(qVoll);
      if (lst.isSymbolicLink()) throw new CliFehler("Symbolischer Link beim Kopieren abgewiesen.", 2);
      if (lst.isDirectory()) {
        await mkdir(zVoll, { mode: 0o700 });
        await chmod(zVoll, 0o700);
        await laufen(qVoll, zVoll);
      } else if (lst.isFile()) {
        const res = await dateiLesenMitStatOhneSymlink(qVoll);
        if (!res) continue;
        const modus = (res.mode & 0o600) || 0o600;
        await dateiAtomarSchreiben(zVoll, res.buf, modus);
      } else {
        throw new CliFehler("Unerwarteter Dateityp beim Kopieren abgewiesen.", 2);
      }
    }
  };
  await laufen(quelle, ziel);
  await verzeichnisSync(ziel);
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

/** Erzeugt einen Datei-Store für `<daten>/<name>` ohne globale Umgebungs-Seiteneffekte. @param {string} daten @param {string} name */
function storeZugriff(daten, name) {
  const verz = path.join(daten, name);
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
    async getUmschlag(schluessel) {
      const buf = await dateiLesenOhneSymlink(path.join(verz, dateinameFuerSchluessel(schluessel)));
      if (buf === null) return null;
      const u = JSON.parse(buf.toString("utf8"));
      if (!istObjekt(u) || u.fassung !== STORE_FASSUNG) {
        throw new Error("Ungültiger Ablage-Umschlag.");
      }
      return u;
    },
    async get(schluessel, opts) {
      const u = await this.getUmschlag(schluessel);
      if (u === null) return null;
      if (opts && opts.type === "text") return typeof u.daten === "string" ? u.daten : JSON.stringify(u.daten);
      return u.daten;
    },
    async setJSON(schluessel, datenWert, metadata = undefined) {
      const ziel = path.join(verz, dateinameFuerSchluessel(schluessel));
      let meta = istObjekt(metadata) ? metadata : {};
      if (metadata === undefined) {
        const alt = await this.getUmschlag(schluessel).catch(() => null);
        if (alt && istObjekt(alt.metadata)) meta = alt.metadata;
      }
      const jsonText = JSON.stringify(datenWert);
      const umschlag = {
        fassung: STORE_FASSUNG,
        etag: sha256Hex(jsonText).slice(0, 32),
        typ: "json",
        metadata: meta,
        daten: datenWert,
      };
      await dateiAtomarSchreiben(ziel, JSON.stringify(umschlag), 0o600);
    },
    async delete(schluessel) {
      const ziel = path.join(verz, dateinameFuerSchluessel(schluessel));
      try {
        const lst = await lstat(ziel);
        if (lst.isSymbolicLink() || !lst.isFile()) {
          throw new CliFehler("Symbolischer Link oder Sonderdatei beim Löschen abgewiesen.", 2);
        }
        await unlink(ziel);
      } catch (e) {
        if (/** @type {any} */ (e).code === "ENOENT") return;
        throw e;
      }
      await verzeichnisSync(verz);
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
  try {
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
  } finally {
    schluessel.fill(0);
  }
}

/** Verifiziert und verkettet eine JSONL-Datei verlustfrei von `altPfeffer` auf `neuPfeffer`. */
async function jsonlKetteReKeyen(zustand, datei, kontext, altPfeffer, neuPfeffer, mitNr) {
  const ziel = path.join(zustand, datei);
  const buf = await dateiLesenOhneSymlink(ziel);
  if (buf === null) return { vorhanden: false, eintraege: 0 };
  const altKey = createHash("sha256").update(`${kontext}:${altPfeffer}`).digest();
  const neuKey = createHash("sha256").update(`${kontext}:${neuPfeffer}`).digest();
  try {
    let altVor = "";
    let neuVor = "";
    let nr = 1;
    /** @type {string[]} */
    const aus = [];
    for (const zeile of buf.toString("utf8").split("\n")) {
      if (!zeile.trim()) continue;
      const obj = JSON.parse(zeile);
      if (!istObjekt(obj)) throw new CliFehler(`${datei} enthält einen ungültigen Eintrag.`, 1);
      const { hmac, ...rest } = obj;
      if (typeof hmac !== "string" || !HEX64_RE.test(hmac)) throw new CliFehler(`${datei} trägt ein ungültiges Siegel.`, 1);
      if (mitNr && (rest.v !== 1 || rest.nr !== nr)) throw new CliFehler(`${datei} hat eine beschädigte Kette.`, 1);
      if (rest.vor !== altVor) throw new CliFehler(`${datei} hat eine beschädigte Vorgängerbindung.`, 1);
      const sollAlt = createHmac("sha256", altKey).update(JSON.stringify(rest)).digest("hex");
      if (!gleichFest(hmac, sollAlt)) throw new CliFehler(`${datei} trägt ein falsches Alt-Siegel.`, 1);
      const neuRest = { ...rest, vor: neuVor };
      const neuHmac = createHmac("sha256", neuKey).update(JSON.stringify(neuRest)).digest("hex");
      aus.push(JSON.stringify({ ...neuRest, hmac: neuHmac }));
      altVor = hmac;
      neuVor = neuHmac;
      nr++;
    }
    await dateiAtomarSchreiben(ziel, aus.length ? `${aus.join("\n")}\n` : "", 0o600);
    return { vorhanden: true, eintraege: aus.length };
  } finally {
    altKey.fill(0);
    neuKey.fill(0);
  }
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
  try {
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
          } else if (obj.weg === "ohne" && !Number.isFinite(Date.parse(String(obj.zeit || "")))) {
            art = "zeit";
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
        zeilen.push({ nr, art, sha256: sha256Hex(roh), praefixSha256, vermerk });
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
  } finally {
    repKey.fill(0);
  }
}

/** Reguläre Zeilen bytegleich lassen; `reparatur`-Zeilen mit `NEU` und aktuellem `praefixSha256` neu siegeln. */
async function widerrufprotokollReKeyen(zustand, altPfeffer, neuPfeffer) {
  const ziel = path.join(zustand, PROTOKOLL_DATEI);
  const buf = await dateiLesenOhneSymlink(ziel);
  if (buf === null) return { vorhanden: false, reparaturNeuGesiegelt: 0 };
  const altKey = createHash("sha256").update(`centric-widerrufprotokoll-v1:${altPfeffer}`).digest();
  const neuKey = createHash("sha256").update(`centric-widerrufprotokoll-v1:${neuPfeffer}`).digest();
  try {
    const siegelMit = (key, rest) => createHmac("sha256", key).update(JSON.stringify(rest)).digest("hex");
    /** @type {Buffer[]} */
    const teile = [];
    /** @type {Map<number, string>} */
    const praefixNachNr = new Map();
    const lauf = createHash("sha256");
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let ab = 0;
    let reparaturNeuGesiegelt = 0;

    for (let nr = 1; ab < buf.length; nr++) {
      let bis = buf.indexOf(0x0a, ab);
      const endet = bis >= 0;
      if (!endet) bis = buf.length;
      const roh = buf.subarray(ab, bis);
      let ausRoh = roh;
      if (roh.length) {
        let obj = null;
        try {
          obj = JSON.parse(decoder.decode(roh));
        } catch {
          obj = null;
        }
        if (istObjekt(obj) && obj.befehl === "reparatur") {
          const { hmac, ...rest } = obj;
          if (typeof hmac !== "string" || !gleichFest(hmac, siegelMit(altKey, rest))) {
            throw new CliFehler("widerrufstand-protokoll.jsonl enthält eine Reparaturzeile mit falschem Alt-Siegel.", 1);
          }
          const bezug = istObjekt(rest.bezug) ? { ...rest.bezug } : null;
          if (bezug && Number.isInteger(bezug.nr) && praefixNachNr.has(bezug.nr)) {
            bezug.praefixSha256 = praefixNachNr.get(bezug.nr);
          }
          const neuRest = bezug ? { ...rest, bezug } : { ...rest };
          const neuHmac = siegelMit(neuKey, neuRest);
          ausRoh = Buffer.from(JSON.stringify({ ...neuRest, hmac: neuHmac }), "utf8");
          reparaturNeuGesiegelt++;
          lauf.update(ausRoh);
        } else {
          lauf.update(ausRoh);
          praefixNachNr.set(nr, lauf.copy().digest("hex"));
        }
      }
      teile.push(ausRoh);
      if (endet) {
        const nl = Buffer.from("\n", "utf8");
        teile.push(nl);
        lauf.update(nl);
      }
      ab = bis + 1;
    }

    if (reparaturNeuGesiegelt > 0) {
      await dateiAtomarSchreiben(ziel, Buffer.concat(teile), 0o600);
    }
    return { vorhanden: true, reparaturNeuGesiegelt };
  } finally {
    altKey.fill(0);
    neuKey.fill(0);
  }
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

/** Rekursive Zählung von `z1:`-Zugangskennungen in `monatsabschluss`. */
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
function loeschvermerkGeheim(pfeffer) {
  return Buffer.from(hkdfSync("sha256", Buffer.from(pfeffer), Buffer.from("centric-loeschvermerk"), Buffer.from("loeschvermerk-v1"), 32));
}

/** @param {string} pfeffer */
function loeschvermerkKennung(pfeffer) {
  const geheim = loeschvermerkGeheim(pfeffer);
  try {
    return createHmac("sha256", geheim).update("centric-loeschvermerk-kennung").digest("hex").slice(0, 8);
  } finally {
    geheim.fill(0);
  }
}

/** @param {any} ein */
function rotierteLvKennungen(ein) {
  /** @type {Set<string>} */
  const ids = new Set();
  const r = istObjekt(ein) ? ein.loeschvermerkRotation : null;
  if (!istObjekt(r)) return ids;
  if (typeof r.am === "string" && Number.isFinite(Date.parse(r.am))) {
    if (typeof r.altKeyId === "string" && HEX8_RE.test(r.altKeyId)) ids.add(r.altKeyId);
    if (Array.isArray(r.altKeyIds)) {
      for (const id of r.altKeyIds) {
        if (typeof id === "string" && HEX8_RE.test(id)) ids.add(id);
      }
    }
  }
  return ids;
}

/** @param {string} pfeffer */
function totpSchluessel(pfeffer) {
  return Buffer.from(hkdfSync("sha256", Buffer.from(pfeffer), Buffer.from("centric-zweifaktor"), Buffer.from("totp-geheimnis-v1"), 32));
}

/**
 * Öffnet eine TOTP-Kapsel (v1 ohne AAD oder v2 mit AAD=`zweifaktor:<altId>`) und
 * verschlüsselt den Klartext als v2 (`AAD=zweifaktor:<neuId>`) mit `neuKey`.
 * Sämtliche Klartext-Puffer werden in `finally` genullt.
 */
function kapselReVerschluesseln(kapsel, altKey, neuKey, altId, neuId, laufNonce) {
  if (!istObjekt(kapsel) || (kapsel.v !== 1 && kapsel.v !== 2)) {
    throw new CliFehler("Ungültige 2FA-Kapselversion beim Re-Keying.", 3);
  }
  if (typeof kapsel.iv !== "string" || typeof kapsel.tag !== "string" || typeof kapsel.daten !== "string") {
    throw new CliFehler("Unvollständige 2FA-Kapsel beim Re-Keying.", 3);
  }
  const ivBuf = Buffer.from(kapsel.iv, "base64");
  const tagBuf = Buffer.from(kapsel.tag, "base64");
  if (ivBuf.length !== 12 || tagBuf.length !== 16) {
    throw new CliFehler("Ungültige IV- oder Auth-Tag-Länge in 2FA-Kapsel beim Re-Keying.", 3);
  }
  /** @type {Buffer|null} */ let p1 = null;
  /** @type {Buffer|null} */ let p2 = null;
  /** @type {Buffer|null} */ let klar = null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", altKey, ivBuf, { authTagLength: 16 });
    if (kapsel.v === 2) decipher.setAAD(Buffer.from(`zweifaktor:${altId}`));
    decipher.setAuthTag(tagBuf);
    p1 = decipher.update(Buffer.from(kapsel.daten, "base64"));
    p2 = decipher.final();
    klar = Buffer.concat([p1, p2]);
    const fingerabdruck = createHmac("sha256", laufNonce).update(klar).digest("hex");
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", neuKey, iv);
    cipher.setAAD(Buffer.from(`zweifaktor:${neuId}`));
    const daten = Buffer.concat([cipher.update(klar), cipher.final()]);
    return {
      kapsel: {
        v: 2,
        iv: iv.toString("base64"),
        tag: cipher.getAuthTag().toString("base64"),
        daten: daten.toString("base64"),
      },
      fingerabdruck,
    };
  } catch (e) {
    if (e instanceof CliFehler) throw e;
    throw new CliFehler("2FA-Kapsel konnte beim Re-Keying nicht entschlüsselt werden.", 3);
  } finally {
    if (p1) p1.fill(0);
    if (p2) p2.fill(0);
    if (klar) klar.fill(0);
  }
}

/** Prüft in der Gegenprobe, dass jede 2FA-Kapsel v2 ist und denselben In-Memory-Fingerabdruck liefert. */
async function kapselnFingerabdrueckePruefen(store, pfeffer, erwartet, laufNonce) {
  const key = totpSchluessel(pfeffer);
  try {
    const liste = await store.list({ prefix: "zweifaktor:" });
    let geprueft = 0;
    for (const b of liste.blobs) {
      const e = await store.get(b.key, { type: "json" });
      if (!istObjekt(e)) continue;
      const id = b.key.slice("zweifaktor:".length);
      /** @type {Array<[string, any]>} */
      const teile = [["geheimnis", e.geheimnis]];
      if (istObjekt(e.wechsel) && e.wechsel.geheimnis !== undefined && e.wechsel.geheimnis !== null) {
        teile.push(["wechsel.geheimnis", e.wechsel.geheimnis]);
      }
      for (const [feld, kapsel] of teile) {
        if (kapsel === null || kapsel === undefined) continue;
        if (!istObjekt(kapsel) || kapsel.v !== 2
          || typeof kapsel.iv !== "string" || typeof kapsel.tag !== "string" || typeof kapsel.daten !== "string") {
          throw new CliFehler("Gegenprobe fehlgeschlagen: mindestens eine 2FA-Kapsel liegt nicht im gültigen Format v2 vor.", 3);
        }
        const ivBuf = Buffer.from(kapsel.iv, "base64");
        const tagBuf = Buffer.from(kapsel.tag, "base64");
        if (ivBuf.length !== 12 || tagBuf.length !== 16) {
          throw new CliFehler("Gegenprobe fehlgeschlagen: ungültige IV- oder Auth-Tag-Länge in 2FA-Kapsel.", 3);
        }
        const sollFp = erwartet.get(`${b.key}#${feld}`);
        if (!sollFp) {
          throw new CliFehler("Gegenprobe fehlgeschlagen: unerwartete 2FA-Kapsel im Staging gefunden.", 3);
        }
        /** @type {Buffer|null} */ let p1 = null;
        /** @type {Buffer|null} */ let p2 = null;
        /** @type {Buffer|null} */ let klar = null;
        try {
          const d = createDecipheriv("aes-256-gcm", key, ivBuf, { authTagLength: 16 });
          d.setAAD(Buffer.from(`zweifaktor:${id}`));
          d.setAuthTag(tagBuf);
          p1 = d.update(Buffer.from(kapsel.daten, "base64"));
          p2 = d.final();
          klar = Buffer.concat([p1, p2]);
          const istFp = createHmac("sha256", laufNonce).update(klar).digest("hex");
          if (!gleichFest(istFp, sollFp)) {
            throw new CliFehler("Gegenprobe fehlgeschlagen: entschlüsselter 2FA-Klartext weicht vom Vorzustand ab.", 3);
          }
          geprueft++;
        } catch (e) {
          if (e instanceof CliFehler) throw e;
          throw new CliFehler("Gegenprobe fehlgeschlagen: 2FA-Kapsel konnte mit CENTRIC_PFEFFER_NEU nicht entschlüsselt werden.", 3);
        } finally {
          if (p1) p1.fill(0);
          if (p2) p2.fill(0);
          if (klar) klar.fill(0);
        }
      }
    }
    if (geprueft !== erwartet.size) {
      throw new CliFehler("Gegenprobe fehlgeschlagen: Anzahl der geprüften 2FA-Kapseln stimmt nicht überein.", 3);
    }
    return geprueft;
  } finally {
    key.fill(0);
  }
}

/** @param {string} pfeffer @param {string} art @param {string} roh */
const zugangKennungMit = (pfeffer, art, roh) =>
  `z1:${createHmac("sha256", pfeffer).update(`lohnfreigabe-zugang:${art}:${roh}`).digest("hex").slice(0, 32)}`;

/** Rekursives Re-Keying von `z1:`-Zugangskennungen in `monatsabschluss`. */
function z1Ersetzen(wert, zuordnung, stats, gesehen = new Set(), tiefe = 0) {
  if (!wert || typeof wert !== "object" || tiefe > 12 || gesehen.has(wert)) return wert;
  gesehen.add(wert);
  if (Array.isArray(wert)) {
    return wert.map((item) => z1Ersetzen(item, zuordnung, stats, gesehen, tiefe + 1));
  }
  /** @type {Record<string, any>} */
  const aus = {};
  for (const [k, v] of Object.entries(wert)) {
    if (k === "zugang" && typeof v === "string" && v.startsWith("z1:")) {
      if (zuordnung.has(v)) {
        aus[k] = zuordnung.get(v);
        stats.reKeyed++;
      } else {
        aus[k] = v;
        stats.unzugeordnet++;
      }
    } else if (v && typeof v === "object") {
      aus[k] = z1Ersetzen(v, zuordnung, stats, gesehen, tiefe + 1);
    } else {
      aus[k] = v;
    }
  }
  return aus;
}

/** Ersetzt ausschließlich die `CENTRIC_PFEFFER=`-Zeile in einer `.env`-Datei unter Beibehaltung des Quotings. */
function envPfefferErsetzen(originalBuf, altPfeffer, neuPfeffer) {
  const text = originalBuf.toString("utf8");
  const zeilen = text.split(/(\r?\n)/);
  let treffer = 0;
  for (let i = 0; i < zeilen.length; i += 2) {
    const z = zeilen[i];
    const m = /^([ \t]*(?:export[ \t]+)?CENTRIC_PFEFFER[ \t]*=[ \t]*)(.*)$/.exec(z);
    if (!m) continue;
    treffer++;
    const praefix = m[1];
    const rohWert = m[2];
    let q = "";
    let wert = rohWert;
    if ((rohWert.startsWith("\"") && rohWert.endsWith("\"") && rohWert.length >= 2)
      || (rohWert.startsWith("'") && rohWert.endsWith("'") && rohWert.length >= 2)) {
      q = rohWert[0];
      wert = rohWert.slice(1, -1);
    }
    if (!gleichFest(wert, altPfeffer)) {
      throw new CliFehler("CENTRIC_PFEFFER in `--env-datei` stimmt nicht mit CENTRIC_PFEFFER_ALT überein.", 1);
    }
    if (q && neuPfeffer.includes(q)) {
      throw new CliFehler("CENTRIC_PFEFFER_NEU enthält das Anführungszeichen der `--env-datei` und kann nicht sicher gequotet werden.", 2);
    }
    if (q === "\"" && /[$`\\]/.test(neuPfeffer)) {
      throw new CliFehler("CENTRIC_PFEFFER_NEU enthält Shell-Sonderzeichen innerhalb doppelter Anführungszeichen in `--env-datei`.", 2);
    }
    if (!q && /[\s#]/.test(neuPfeffer)) {
      throw new CliFehler("CENTRIC_PFEFFER_NEU enthält Leer- oder Kommentarzeichen ohne Quoting in `--env-datei`.", 2);
    }
    zeilen[i] = `${praefix}${q}${neuPfeffer}${q}`;
  }
  if (treffer !== 1) {
    throw new CliFehler(`\`--env-datei\` muss genau eine aktive CENTRIC_PFEFFER-Zeile enthalten (gefunden: ${treffer}).`, 1);
  }
  return Buffer.from(zeilen.join(""), "utf8");
}

/** @param {any} bericht */
function textBerichtErzeugen(bericht) {
  if (bericht.befehl === "ausfuehren") {
    if (bericht.bereitsRotiert) {
      return `OP-13 PR-3 (ausfuehren, Modus ${bericht.modus})\nStatus: OK (bereits-rotiert) · Exit 0 · 0 Schreibzugriffe\n`;
    }
    const z = bericht.zaehler;
    return [
      `OP-13 PR-3 (ausfuehren, Modus ${bericht.modus}) — COMMIT`,
      `Status: OK · Exit 0 · Aktenzeichen ${bericht.aktenzeichen}`,
      `Prüfwerte: ALT=${bericht.pfefferAltPruefwert} -> NEU=${bericht.pfefferNeuPruefwert}`,
      `Re-Keyed: accounts=${z.kontenReKeyed}, testanspruch=${z.testanspruchReKeyed}, 2fa=${z.totpKapselnReKeyed} `
        + `(wechsel=${z.totpWechselReKeyed}, betreiber2faUmgestellt=${z.betreiber2faUmgestellt}), `
        + `mailbest=${z.mailbestReKeyed}, unzustellbar=${z.unzustellbarReKeyed}, `
        + `kw=${z.lohnfreigabeKwReKeyed}, z1=${z.lohnfreigabeZ1ReKeyed}, ps=${z.modulprotokollPseudonymeReKeyed}`,
      bericht.modus === "dual-uebergang"
        ? `Dual-Übergang: uebergangCodesOffen=${z.uebergangCodesOffen}, whSaetzeGeleert=${z.whCodesZuErneuern.saetze}, `
          + `wr4RegisterGeleert=${z.einwegUnmigrierbar.wr4RegisterHashes}, lohnQuittungenNeu=${z.lohnfreigabeQuittungenNeu}`
        : `Hart-Schnitt: codesEntwertet=${z.codesEntwertet}, whSaetzeGeleert=${z.whCodesZuErneuern.saetze}, `
          + `wr4RegisterGeleert=${z.einwegUnmigrierbar.wr4RegisterHashes}, lohnQuittungenNeu=${z.lohnfreigabeQuittungenNeu}`,
      `Pflicht-Folgeläufe: widerrufbuch-sicherung.sh, widerrufbuch-probe.sh, regelregister-anker-export.sh, sicherung-ausser-haus.sh`,
    ].join("\n") + "\n";
  }
  if (bericht.befehl === "rollback") {
    return [
      `OP-13 PR-3 (rollback${bericht.modus ? `, Modus ${bericht.modus}` : ""})`,
      `Status: ${bericht.ok ? "OK" : "FEHLER"} · Exit ${bericht.exitCode}`,
      `Wiederhergestellte Dateien: ${bericht.wiederhergestellt} · Alt-Prüfung: ${bericht.altPruefung}`,
    ].join("\n") + "\n";
  }
  const k = bericht.kategorien;
  const ew = k.einwegNichtInvertierbar;
  const zeilen = [
    `OP-13 (${bericht.befehl}, Modus ${bericht.modus}) — REIN LESEND`,
    `Status: ${bericht.ok ? "OK" : "FEHLER"} · Exit ${bericht.exitCode} · Trocken-Abdruck ${bericht.trockenAbdruck}`,
    `2FA-Kapseln (100-%-Prüfung): ${k.zweifaktor.ok}/${k.zweifaktor.gesamt} ok `
      + `(aktiv=${k.zweifaktor.okAktiv ?? k.zweifaktor.ok}, alt=${k.zweifaktor.okAlt ?? 0}), ${k.zweifaktor.fehlgeschlagen} fehlgeschlagen, `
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
 * Vollständige, rein lesende Bestands-, Kapsel-, Buch- und Ankerprüfung.
 * @param {{
 *   daten: string,
 *   zustand: string,
 *   pruefPfeffer: string,
 *   uebergangsAltPfeffer?: string|null,
 *   env: NodeJS.ProcessEnv,
 *   migrationsModus: string,
 *   ausschliessenDaten?: Set<string>,
 * }} o
 */
async function bestandPruefen({
  daten,
  zustand,
  pruefPfeffer,
  uebergangsAltPfeffer = null,
  env,
  migrationsModus,
  ausschliessenDaten = new Set(),
}) {
  const datenErfassung = await verzeichnisPruefenUndErfassen(daten, { ausschliessen: ausschliessenDaten });
  const zustandErfassung = await verzeichnisPruefenUndErfassen(zustand);

  const store = storeZugriff(daten, "centric");
  /** @type {Array<{ code: string, text: string }>} */
  const befunde = [];
  /** @type {Array<{ code: string, text: string }>} */
  const hinweise = [];
  const befund = (code, text) => befunde.push({ code, text });
  const hinweis = (code, text) => hinweise.push({ code, text });

  // 1. 100-%-Prüfung aller zweifaktor:*-Kapseln (ohne 500-Limit, inkl. wechsel.geheimnis)
  const kapselPruefung = uebergangsAltPfeffer !== null
    ? await pfefferAllePruefenMitUebergang(store, pruefPfeffer, uebergangsAltPfeffer)
    : await pfefferAllePruefen(store, pruefPfeffer);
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
  let lvRotiertGesperrt = 0;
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
        const rotierteIds = rotierteLvKennungen(ein);
        if (Array.isArray(ein.moduldatenLoeschvermerke)) {
          for (const v of ein.moduldatenLoeschvermerke) {
            if (!istObjekt(v) || typeof v.h !== "string") continue;
            const mMit = K1_MIT_KENNUNG_RE.exec(v.h);
            if (mMit) {
              modulLoeschvermerke++;
              if (mMit[1] === erwarteteLvKennung) lvPassend++;
              else if (rotierteIds.has(mMit[1])) lvRotiertGesperrt++;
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
        if (lohnStandardMitQuittung(ein.lohnFreigabeStandard)) {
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
  if (lvRotiertGesperrt > 0) {
    hinweis(
      "modul_loeschvermerk_vor_rotation_sperre",
      `${lvRotiertGesperrt} prä-rotationale(r) Modul-Löschvermerk(e) bleiben fail-closed erhalten (In-App-Restore auf ältere Sicherungen bewusst 503).`,
    );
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
  const lbStandBlobs = (await store.list({ prefix: "loeschbuch:stand:" })).blobs;
  const lbStaende = lbStandBlobs.length;
  const lbAusnahmenBuf = await dateiLesenOhneSymlink(path.join(zustand, AUSNAHME_DATEI));
  /** @type {"fehlt"|"ok"|"ungueltig"} */
  let ausnahmeStatus = "fehlt";
  if (lbAusnahmenBuf !== null) {
    const ausnKey = createHash("sha256").update(`centric-loeschbuch-ausnahme-v1:${pruefPfeffer}`).digest();
    try {
      const parsed = JSON.parse(lbAusnahmenBuf.toString("utf8"));
      if (istObjekt(parsed) && istObjekt(parsed.raeume) && typeof parsed.siegel === "string" && HEX64_RE.test(parsed.siegel)) {
        const soll = createHmac("sha256", ausnKey).update(JSON.stringify(parsed.raeume)).digest("hex");
        if (gleichFest(soll, parsed.siegel)) {
          ausnahmeStatus = "ok";
          hinweis("loeschbuch_ausnahme_vorhanden", "loeschbuch-ausnahmen.json ist vorhanden (befristet, bei Rotation zu verwerfen).");
        } else {
          ausnahmeStatus = "ungueltig";
          hinweis("loeschbuch_ausnahme_ungueltig", "loeschbuch-ausnahmen.json ist ungültig oder trägt ein anderes Siegel (wird bei Rotation verworfen).");
        }
      } else {
        ausnahmeStatus = "ungueltig";
        hinweis("loeschbuch_ausnahme_ungueltig", "loeschbuch-ausnahmen.json ist ungültig oder trägt ein anderes Siegel (wird bei Rotation verworfen).");
      }
    } catch {
      ausnahmeStatus = "ungueltig";
      hinweis("loeschbuch_ausnahme_ungueltig", "loeschbuch-ausnahmen.json ist nicht lesbar (wird bei Rotation verworfen).");
    } finally {
      ausnKey.fill(0);
    }
  }
  /** @type {Record<string, number>} */
  const lbNachArt = {};
  let lbStatus = { status: "fehlt", eintraege: 0, staende: lbStaende, ausnahmeVorhanden: lbAusnahmenBuf !== null, ausnahmeStatus, nachArt: lbNachArt };
  try {
    const lb = await loeschbuchLesen(zustand, { pfeffer: pruefPfeffer });
    if (lb) {
      for (const e of lb.eintraege) lbNachArt[e.art] = (lbNachArt[e.art] || 0) + 1;
      lbStatus = { status: "ok", eintraege: lb.eintraege.length, staende: lbStaende, ausnahmeVorhanden: lbAusnahmenBuf !== null, ausnahmeStatus, nachArt: lbNachArt };
      if (lbAnker === "FEHLER") {
        lbStatus.status = "fehler";
        befund("loeschbuch_anker_unlesbar", "Löschbuch-Anker im Store ist nicht lesbar.");
      } else if (lbAnker !== null && (!istObjekt(lbAnker) || typeof lbAnker.id !== "string" || !lb.ids.includes(lbAnker.id))) {
        lbStatus.status = "fehler";
        befund("loeschbuch_anker_abweichend", "Löschbuch-Anker passt nicht zu loeschungen.json.");
      }
      for (const sb of lbStandBlobs) {
        const raum = sb.key.slice("loeschbuch:stand:".length);
        let st;
        try { st = await store.get(sb.key, { type: "json" }); } catch { st = "FEHLER"; }
        if (!istObjekt(st) || typeof st.id !== "string" || !HEX32_RE.test(st.id)
          || !Number.isInteger(st.n) || st.n < 0 || !lb.ids.includes(st.id)
          || (st.id === lb.id && st.n > eintraegeDesRaums(lb, raum, pruefPfeffer).length)) {
          lbStatus.status = "fehler";
          befund("loeschbuch_stand_ungueltig", "Mindestens eine loeschbuch:stand-Marke ist beschädigt, fremd oder länger als loeschungen.json.");
          break;
        }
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
      let schluesselOk = false;
      try { schluesselOk = b.key === vertragSchluessel(v.raum, v.mandantId); } catch { schluesselOk = false; }
      if (!schluesselOk) { abweichend++; continue; }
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
      const kp = await kopienPruefen(kopieOrdner, [...Object.values(BUECHER), ...Object.values(ZUSATZ_BUECHER), ...Object.values(JSON_SET_BUECHER)], {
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
    ssStatus = { status: fehlerhaft ? "fehler" : (job === "fehlt" && probe === "fehlt" && kopienBefund === "fehlt" ? "fehlt" : "ok"), job, probe, kopien: kopienBefund };
    if (fehlerhaft) {
      befund("sicherung_status_ungueltig", "sicherung-status enthält nicht beglaubigte Projektionsdateien (Siegelabweichung).");
    } else if (ssStatus.status === "fehlt") {
      hinweis("sicherung_status_fehlt", "sicherung-status fehlt — nach einer Rotation müssen widerrufbuch-sicherung.sh und widerrufbuch-probe.sh laufen.");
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
      okAktiv: /** @type {any} */ (kapselPruefung).okAktiv ?? kapselPruefung.ok,
      okAlt: /** @type {any} */ (kapselPruefung).okAlt ?? 0,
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
        rotiertGesperrt: lvRotiertGesperrt,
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
    modus: migrationsModus,
    daten: datenErfassung,
    zustand: zustandErfassung,
    kategorien,
    befunde: befunde.map((b) => b.code),
  })).slice(0, 16);

  const exitCode = !kapselPruefung.bestanden ? 3 : (befunde.length > 0 ? 1 : 0);
  return {
    exitCode,
    ok: exitCode === 0,
    trockenAbdruck,
    kategorien,
    befunde,
    hinweise,
    hatSignierteArtefakte: kapselPruefung.pruefbar
      || wbStatus.status === "ok"
      || kbStatus.status === "ok"
      || lbStatus.status === "ok"
      || regStatus.status === "ok"
      || vsStatus.status === "ok"
      || vaStatus.status === "ok"
      || wr4Buch.status === "ok"
      || weBuch.status === "ok"
      || supAudit.status === "ok",
  };
}

/**
 * Schreibt das vollständige Re-Keying im Modus `hart-schnitt` oder `dual-uebergang`
 * ausschließlich in `stagingDaten` & `stagingZustand`.
 */
async function stagingReKeyen({
  stagingDaten,
  stagingZustand,
  altPfeffer,
  neuPfeffer,
  migrationsModus = "hart-schnitt",
  jetztIso,
  codeZuordnung,
  laufNonce,
}) {
  const istDual = migrationsModus === "dual-uebergang";
  const store = storeZugriff(stagingDaten, "centric");
  const zaehler = {
    kontenReKeyed: 0,
    testanspruchReKeyed: 0,
    totpKapselnReKeyed: 0,
    totpWechselReKeyed: 0,
    betreiber2faUmgestellt: 0,
    codesEntwertet: 0,
    uebergangCodesOffen: 0,
    whCodesZuErneuern: { saetze: 0, codesGesamt: 0, codesVerbraucht: 0 },
    ersteinrichtungOffen: 0,
    mailbestReKeyed: 0,
    unzustellbarReKeyed: 0,
    lohnfreigabeKwReKeyed: 0,
    lohnfreigabeZ1ReKeyed: 0,
    lohnfreigabeQuittungenNeu: 0,
    modulprotokollPseudonymeReKeyed: 0,
    regelregisterAnkerReSigned: 0,
    vertragsstatusAnkerReKeyed: 0,
    vertragsannahmeAnkerNeuVerkettet: 0,
    widerrufbuchReBuilt: false,
    kontobuchReBuilt: false,
    loeschbuchReBuilt: false,
    loeschbuchReKeyed: 0,
    wr4BuchReChained: 0,
    wiedererteilungBuchReChained: 0,
    supportAuditReChained: 0,
    widerrufprotokollReparaturNeuGesiegelt: 0,
    ephemerEntfernt: {
      zweifaktorNachweis: 0,
      mailbestcode: 0,
      datenrettung: 0,
      loeschbuchAusnahmen: 0,
      sicherungStatusProjektion: 0,
    },
    manuelleNachpruefung: {
      mailbestUnzugeordnet: 0,
      unzustellbarUnzugeordnet: 0,
      lohnfreigabeKwUnzugeordnet: 0,
      lohnfreigabeZ1Unzugeordnet: 0,
      modulprotokollUnzugeordnet: 0,
    },
    einwegUnmigrierbar: {
      codesP1: 0,
      wiederherstellungCodes: { saetze: 0, codesGesamt: 0, codesVerbraucht: 0 },
      widerrufbuchEintraege: 0,
      widerrufbuchBetriebeVerwaist: 0,
      widerrufbuchRegimeVerwaist: 0,
      kontobuchEinweg: { passwoerter: 0, abgeloest: 0, vorgemerkt: 0, verworfen: 0 },
      kontobuchKontenVerwaist: 0,
      kontobuchMitgliederVerwaist: 0,
      kontobuchFaktorpflichtVerwaist: 0,
      kontobuchPersonsperreVerwaist: 0,
      loeschbuchEintraegeNichtReKeybar: 0,
      modulLoeschvermerke: 0,
      modulLoeschvermerkeBehandlung: "erhalten-fail-closed-bis-90d-ablauf",
      wr4RegisterHashes: 0,
      testanspruchVerwaist: 0,
      lohnStandardQuittungen: 0,
      sicherungenManifestHinweis: true,
    },
  };

  /** @type {Map<string, string>} */
  const kapselFingerabdruecke = new Map();
  /** @type {Map<string, string>} */
  const codeMap = codeZuordnung instanceof Map ? codeZuordnung : new Map();

  // ---- Vorab-Snapshot für Bücher, die über Store-Objekte enumeriert werden ----
  const altWb = await buchLesen(stagingZustand, { pfeffer: altPfeffer });
  const altKb = await kontobuchLesen(stagingZustand, { pfeffer: altPfeffer });
  const altLb = await loeschbuchLesen(stagingZustand, { pfeffer: altPfeffer });
  const altLvKennung = loeschvermerkKennung(altPfeffer);

  // ---- Step 1: Ephemera entfernen (zweifaktor-nachweis, mailbestcode, datenrettung, ausnahmen, alte sicherung-status) ----
  for (const [praefix, feld] of [
    ["zweifaktor-nachweis:", "zweifaktorNachweis"],
    ["mailbestcode:", "mailbestcode"],
    ["datenrettung:", "datenrettung"],
  ]) {
    const liste = await store.list({ prefix: praefix });
    for (const b of liste.blobs) {
      await store.delete(b.key);
      zaehler.ephemerEntfernt[feld]++;
    }
  }
  const ausnahmePfad = path.join(stagingZustand, AUSNAHME_DATEI);
  if (await dateiLesenOhneSymlink(ausnahmePfad) !== null) {
    await unlink(ausnahmePfad);
    zaehler.ephemerEntfernt.loeschbuchAusnahmen = 1;
  }
  const statusDir = path.join(stagingZustand, PROJEKTION_ORDNER);
  try {
    const sLst = await lstat(statusDir);
    if (sLst.isSymbolicLink() || !sLst.isDirectory()) throw new CliFehler("sicherung-status ist ungültig.", 2);
    const kopieDir = path.join(statusDir, KOPIE_ORDNER);
    try {
      const kLst = await lstat(kopieDir);
      if (kLst.isSymbolicLink() || !kLst.isDirectory()) throw new CliFehler("sicherung-status/widerrufbuch-letzte ist ungültig.", 2);
      for (const n of await readdir(kopieDir)) {
        await unlink(path.join(kopieDir, n));
        zaehler.ephemerEntfernt.sicherungStatusProjektion++;
      }
      await rmdir(kopieDir);
    } catch (e) {
      if (e instanceof CliFehler) throw e;
      if (/** @type {any} */ (e).code !== "ENOENT") throw e;
    }
    for (const n of await readdir(statusDir)) {
      await unlink(path.join(statusDir, n));
      zaehler.ephemerEntfernt.sicherungStatusProjektion++;
    }
  } catch (e) {
    if (e instanceof CliFehler) throw e;
    if (/** @type {any} */ (e).code !== "ENOENT") throw e;
  }

  // ---- Step 2: account:* + kontoId:* (via emailNorm) ----
  const accountBlobs = await store.list({ prefix: "account:" });
  /** @type {Map<string, any>} */
  const accountsById = new Map();
  /** @type {Map<string, string>} */
  const testanspruchMap = new Map();
  /** @type {Map<string, string>} */
  const accountKeyMap = new Map();
  /** @type {Set<string>} */
  const neueAccountKeys = new Set();
  /** @type {Array<{ oldKey: string, newKey: string, acc: any, meta: any }>} */
  const accountAenderungen = [];

  for (const b of accountBlobs.blobs) {
    const u = await store.getUmschlag(b.key);
    const acc = u ? u.daten : null;
    if (!istObjekt(acc) || typeof acc.emailNorm !== "string" || !acc.emailNorm.trim()) {
      throw new CliFehler("Mindestens ein `account:*`-Eintrag besitzt kein gültiges `emailNorm`-Feld.", 1);
    }
    const norm = mailNormieren(acc.emailNorm);
    const erwartetAltP1 = `account:${p1Hmac(altPfeffer, norm)}`;
    const erwartetAltLegacy = `account:${legacySha256(norm)}`;
    if (b.key !== erwartetAltP1 && b.key !== erwartetAltLegacy) {
      throw new CliFehler("Ein `account:*`-Schlüssel passt weder zu CENTRIC_PFEFFER_ALT noch zum Legacy-Format.", 1);
    }
    const newSuffix = p1Hmac(neuPfeffer, norm);
    const newKey = `account:${newSuffix}`;
    if (neueAccountKeys.has(newKey)) {
      throw new CliFehler("Kollision beim Re-Keying von `account:*`-Einträgen.", 1);
    }
    neueAccountKeys.add(newKey);
    accountKeyMap.set(b.key, newKey);
    if (typeof acc.id === "string" && acc.id) accountsById.set(acc.id, acc);
    const ansp = anspruchsAdresse(norm);
    if (ansp) {
      testanspruchMap.set(p1Hmac(altPfeffer, ansp), p1Hmac(neuPfeffer, ansp));
      testanspruchMap.set(legacySha256(ansp), p1Hmac(neuPfeffer, ansp));
    }
    testanspruchMap.set(b.key.slice("account:".length), newSuffix);
    accountAenderungen.push({ oldKey: b.key, newKey, acc, meta: u.metadata });
  }
  for (const { oldKey, newKey, acc, meta } of accountAenderungen) {
    await store.setJSON(newKey, acc, meta);
    if (oldKey !== newKey) await store.delete(oldKey);
    if (typeof acc.id === "string" && acc.id) {
      const refKey = `kontoId:${acc.id}`;
      const ref = await store.get(refKey, { type: "json" });
      if (istObjekt(ref)) {
        await store.setJSON(refKey, { ...ref, schluessel: newKey });
      }
    }
    zaehler.kontenReKeyed++;
  }

  // ---- Step 3: testanspruch:* (nur aktive Konten re-keybar; verwaiste im Backup archiviert) ----
  const taBlobs = await store.list({ prefix: "testanspruch:" });
  /** @type {Array<{ oldKey: string, newKey: string, val: any, meta: any }>} */
  const taNeu = [];
  for (const b of taBlobs.blobs) {
    const oldSuffix = b.key.slice("testanspruch:".length);
    const u = await store.getUmschlag(b.key);
    const mapped = testanspruchMap.get(oldSuffix);
    if (mapped && u) {
      taNeu.push({ oldKey: b.key, newKey: `testanspruch:${mapped}`, val: u.daten, meta: u.metadata });
    } else {
      await store.delete(b.key);
      zaehler.einwegUnmigrierbar.testanspruchVerwaist++;
    }
  }
  for (const { oldKey, newKey, val, meta } of taNeu) {
    await store.setJSON(newKey, val, meta);
    if (oldKey !== newKey) await store.delete(oldKey);
    zaehler.testanspruchReKeyed++;
  }

  // ---- Step 4: Vorab WH-Verbrauchsliste aus Konto-Faktoren sichern (vor dem Leeren von wiederherstellung!) ----
  /** @type {Map<string, any>} */
  const whVerbrauchtAlt = new Map();
  if (altKb && istObjekt(altKb.whverbraucht)) {
    for (const accId of accountsById.keys()) {
      const fId = kontoFaktorId(accId);
      const e = await store.get(`zweifaktor:${fId}`, { type: "json" });
      if (!istObjekt(e) || !istObjekt(e.wiederherstellung) || e.wiederherstellung.v !== 2) continue;
      const wh = e.wiederherstellung;
      for (const item of Array.isArray(wh.eintraege) ? wh.eintraege : []) {
        if (!istObjekt(item) || !item.verbraucht || typeof item.sel !== "string") continue;
        const altH = whCodeKennung(accId, { bindung: String(e.generation ?? ""), generation: wh.generation, sel: item.sel }, altPfeffer);
        const neuH = whCodeKennung(accId, { bindung: String(e.generation ?? ""), generation: wh.generation, sel: item.sel }, neuPfeffer);
        if (Object.hasOwn(altKb.whverbraucht, altH)) {
          whVerbrauchtAlt.set(neuH, altKb.whverbraucht[altH]);
        }
      }
    }
  }

  // ---- Step 5: Codes (`konto:*` + `konten`) & gekoppelte Betreiber-/Rollen-2FA-Faktor-ID-Migration ----
  /** @type {Map<string, string>} */
  const faktorIdMap = new Map();
  /** @type {Set<string>} */
  const kontoFaktorMigriert = new Set();
  const kontoBlobs = await store.list({ prefix: "konto:" });
  /** @type {Array<{ oldSchl: string, newSchl: string, daten: any, meta: any }>} */
  const migrierteKonten = [];
  /** @type {Set<string>} */
  const neueKontoKeys = new Set();

  for (const b of kontoBlobs.blobs) {
    const oldSchl = b.key.slice("konto:".length);
    const u = await store.getUmschlag(b.key);
    if (!u || !istObjekt(u.daten)) continue;
    const k = { ...u.daten };
    if (oldSchl.startsWith("p1:")) zaehler.einwegUnmigrierbar.codesP1++;
    if (!k.ersteinrichtungVerbraucht && istObjekt(k.ersteinrichtung)) {
      zaehler.ersteinrichtungOffen++;
      delete k.ersteinrichtung;
      k.ersteinrichtungEntwertetAm = jetztIso;
      k.gesperrt = true;
      k.gesperrtAm = jetztIso;
      k.gesperrtGrund = "pfeffer-rotation";
    }
    const zielSchl = codeMap.get(oldSchl);
    if (zielSchl && typeof zielSchl === "string" && zielSchl !== oldSchl) {
      const neuerKontoKey = `konto:${zielSchl}`;
      if (neueKontoKeys.has(neuerKontoKey)) {
        throw new CliFehler("Kollision beim Re-Keying von `konto:*`-Einträgen.", 1);
      }
      neueKontoKeys.add(neuerKontoKey);
      if (k.zweiterFaktor === true) {
        const oldFId = k.rolle === "betreiber"
          ? betreiberZweifaktorId(oldSchl)
          : (zweifaktorRolle(k.rolle) ? rollenZweifaktorId(oldSchl) : null);
        const newFId = k.rolle === "betreiber"
          ? betreiberZweifaktorId(zielSchl)
          : (zweifaktorRolle(k.rolle) ? rollenZweifaktorId(zielSchl) : null);
        if (oldFId && newFId) faktorIdMap.set(oldFId, newFId);
      }
      const neuesKonto = { ...k };
      if (typeof neuesKonto.ersetztDurch === "string" && codeMap.has(neuesKonto.ersetztDurch)) {
        neuesKonto.ersetztDurch = codeMap.get(neuesKonto.ersetztDurch);
      }
      migrierteKonten.push({ oldSchl, newSchl: zielSchl, daten: neuesKonto, meta: u.metadata });
      const grabstein = {
        ...k,
        gesperrt: true,
        gesperrtAm: jetztIso,
        gesperrtGrund: "pfeffer-rotation",
        ersetztDurch: zielSchl,
        ...(k.zweiterFaktor === true ? { zweiterFaktor: false } : {}),
      };
      await store.setJSON(b.key, grabstein, u.metadata);
      zaehler.betreiber2faUmgestellt++;
    } else if (oldSchl.startsWith("p1:")) {
      if (istDual) {
        if (k.gesperrt !== true) zaehler.uebergangCodesOffen++;
        if (typeof k.ersetztDurch === "string" && codeMap.has(k.ersetztDurch)) {
          k.ersetztDurch = codeMap.get(k.ersetztDurch);
          await store.setJSON(b.key, k, u.metadata);
        }
      } else {
        if (k.gesperrt !== true) {
          k.gesperrt = true;
          k.gesperrtAm = jetztIso;
          k.gesperrtGrund = "pfeffer-rotation";
          zaehler.codesEntwertet++;
        }
        if (typeof k.ersetztDurch === "string" && codeMap.has(k.ersetztDurch)) {
          k.ersetztDurch = codeMap.get(k.ersetztDurch);
        }
        await store.setJSON(b.key, k, u.metadata);
      }
    }
  }
  for (const { newSchl, daten, meta } of migrierteKonten) {
    await store.setJSON(`konto:${newSchl}`, daten, meta);
  }
  const sammelUmschlag = await store.getUmschlag("konten");
  if (sammelUmschlag && istObjekt(sammelUmschlag.daten)) {
    /** @type {Record<string, any>} */
    const neuSammel = {};
    for (const [oldSchl, val] of Object.entries(sammelUmschlag.daten)) {
      if (oldSchl.startsWith("p1:")) zaehler.einwegUnmigrierbar.codesP1++;
      const k = istObjekt(val) ? { ...val } : val;
      if (istObjekt(k) && oldSchl.startsWith("p1:") && k.gesperrt !== true) {
        if (istDual) {
          zaehler.uebergangCodesOffen++;
        } else {
          k.gesperrt = true;
          k.gesperrtAm = jetztIso;
          k.gesperrtGrund = "pfeffer-rotation";
          zaehler.codesEntwertet++;
        }
      }
      neuSammel[oldSchl] = k;
    }
    await store.setJSON("konten", neuSammel, sammelUmschlag.metadata);
  }

  // ---- Step 6: 2FA-Kapseln re-keyen (v1 -> v2, wechsel.geheimnis, WH-Codes hart entwerten, gekoppelte ID umziehen) ----
  const altTotpKey = totpSchluessel(altPfeffer);
  const neuTotpKey = totpSchluessel(neuPfeffer);
  try {
    const zfBlobs = await store.list({ prefix: "zweifaktor:" });
    /** @type {Array<{ oldKey: string, newKey: string, daten: any, meta: any }>} */
    const zfAenderungen = [];
    /** @type {Set<string>} */
    const neueZfKeys = new Set();
    for (const b of zfBlobs.blobs) {
      const oldId = b.key.slice("zweifaktor:".length);
      const newId = faktorIdMap.get(oldId) ?? oldId;
      const newKey = `zweifaktor:${newId}`;
      if (neueZfKeys.has(newKey)) {
        throw new CliFehler("Kollision beim Re-Keying von `zweifaktor:*`-Einträgen.", 1);
      }
      neueZfKeys.add(newKey);
      const u = await store.getUmschlag(b.key);
      if (!u || !istObjekt(u.daten)) throw new CliFehler("Ungültiger zweifaktor-Eintrag beim Re-Keying.", 3);
      const e = { ...u.daten };
      if (e.geheimnis !== null && e.geheimnis !== undefined) {
        const res = kapselReVerschluesseln(e.geheimnis, altTotpKey, neuTotpKey, oldId, newId, laufNonce);
        e.geheimnis = res.kapsel;
        kapselFingerabdruecke.set(`${newKey}#geheimnis`, res.fingerabdruck);
        zaehler.totpKapselnReKeyed++;
      }
      if (istObjekt(e.wechsel) && e.wechsel.geheimnis !== null && e.wechsel.geheimnis !== undefined) {
        const res = kapselReVerschluesseln(e.wechsel.geheimnis, altTotpKey, neuTotpKey, oldId, newId, laufNonce);
        e.wechsel = { ...e.wechsel, geheimnis: res.kapsel };
        kapselFingerabdruecke.set(`${newKey}#wechsel.geheimnis`, res.fingerabdruck);
        zaehler.totpWechselReKeyed++;
        zaehler.totpKapselnReKeyed++;
      }
      if (istObjekt(e.wiederherstellung)) {
        const list = Array.isArray(e.wiederherstellung.eintraege) ? e.wiederherstellung.eintraege : [];
        const verbraucht = list.filter((x) => istObjekt(x) && x.verbraucht === true).length;
        zaehler.whCodesZuErneuern.saetze++;
        zaehler.whCodesZuErneuern.codesGesamt += list.length;
        zaehler.whCodesZuErneuern.codesVerbraucht += verbraucht;
        zaehler.einwegUnmigrierbar.wiederherstellungCodes.saetze++;
        zaehler.einwegUnmigrierbar.wiederherstellungCodes.codesGesamt += list.length;
        zaehler.einwegUnmigrierbar.wiederherstellungCodes.codesVerbraucht += verbraucht;
        e.wiederherstellung = null;
      }
      if (newId !== oldId) kontoFaktorMigriert.add(oldId);
      zfAenderungen.push({ oldKey: b.key, newKey, daten: e, meta: u.metadata });
    }
    for (const { newKey, daten, meta } of zfAenderungen) {
      await store.setJSON(newKey, daten, meta);
    }
    for (const { oldKey, newKey } of zfAenderungen) {
      if (oldKey !== newKey) await store.delete(oldKey);
    }
  } finally {
    altTotpKey.fill(0);
    neuTotpKey.fill(0);
  }

  // ---- Step 7: Mitgliedschaften für Lohnfreigabe-Eigenkontakt & Kontobuch einsammeln ----
  const mitgliedBlobs = await store.list({ prefix: "mitglied:" });
  /** @type {Map<string, string[]>} key=`${raum}\0${mandantId}\0${personId}` -> emails */
  const bestaetigteEmailsProPerson = new Map();
  /** @type {Array<{ accountId: string, raum: string }>} */
  const mitgliedPaare = [];
  for (const b of mitgliedBlobs.blobs) {
    const rest = b.key.slice("mitglied:".length);
    const idx = rest.lastIndexOf(":");
    if (idx <= 0) continue;
    const accountId = rest.slice(0, idx);
    const raum = rest.slice(idx + 1);
    mitgliedPaare.push({ accountId, raum });
    const mg = await store.get(b.key, { type: "json" });
    const acc = accountsById.get(accountId);
    if (!istObjekt(mg) || !istObjekt(acc) || mg.status !== "aktiv") continue;
    if (typeof acc.emailNorm !== "string" || !acc.emailNorm) continue;
    const mKey = `${raum}\u0000${String(mg.mandantId ?? "")}\u0000${String(mg.person ?? "")}`;
    const list = bestaetigteEmailsProPerson.get(mKey) ?? [];
    list.push(mailNormieren(acc.emailNorm));
    bestaetigteEmailsProPerson.set(mKey, list);
  }
  const mitgliedlaufBlobs = await store.list({ prefix: "mitgliedlauf:" });
  for (const b of mitgliedlaufBlobs.blobs) {
    const rest = b.key.slice("mitgliedlauf:".length);
    const idx = rest.lastIndexOf(":");
    if (idx > 0) mitgliedPaare.push({ accountId: rest.slice(0, idx), raum: rest.slice(idx + 1) });
  }

  // z1:-Zuordnung (Konten + ggf. migrierte Codes)
  /** @type {Map<string, string>} */
  const z1Zuordnung = new Map();
  for (const accId of accountsById.keys()) {
    z1Zuordnung.set(zugangKennungMit(altPfeffer, "konto", accId), zugangKennungMit(neuPfeffer, "konto", accId));
  }
  for (const [oldSchl, newSchl] of codeMap.entries()) {
    z1Zuordnung.set(zugangKennungMit(altPfeffer, "code", oldSchl), zugangKennungMit(neuPfeffer, "code", newSchl));
  }

  // ---- Step 8: kern:* / bestand:* (mailbest, unzustellbar, lohnfreigabe kw/z1, modulprotokoll ps:, loeschvermerkRotation) ----
  const altLvGeheim = loeschvermerkGeheim(altPfeffer);
  const neuLvGeheim = loeschvermerkGeheim(neuPfeffer);
  /** @type {Set<string>} */
  const geseheneMailbest = new Set();
  /** @type {Set<string>} */
  const geseheneUnzustellbar = new Set();
  /** @type {Set<string>} */
  const alleRaeume = new Set();
  /** @type {Array<{ raum: string, mandantId: string }>} */
  const alleBetriebe = [];
  /** @type {Array<{ raum: string, mandantId: string, personId: string }>} */
  const allePersonen = [];
  /** @type {Array<{ raum: string, mandantId: string, personId: string }>} */
  const anonymePersonen = [];
  /** @type {Array<{ raum: string, mandantId: string, tag: string, ohne: string[] }>} */
  const loeschlaeufe = [];
  const z1Stats = { reKeyed: 0, unzugeordnet: 0 };

  try {
    for (const praefix of ["kern:", "bestand:"]) {
      const liste = await store.list({ prefix: praefix });
      for (const b of liste.blobs) {
        const raum = b.key.slice(praefix.length);
        if (raum) alleRaeume.add(raum);
        const u = await store.getUmschlag(b.key);
        if (!u || !istObjekt(u.daten)) continue;
        const bestand = { ...u.daten };
        let geaendert = false;
        const mandanten = Array.isArray(bestand.mandanten) ? bestand.mandanten : [];
        const neueMandanten = [];
        for (const mRoh of mandanten) {
          if (!istObjekt(mRoh)) { neueMandanten.push(mRoh); continue; }
          const m = { ...mRoh };
          const mandantId = String(m.id ?? "");
          if (mandantId) alleBetriebe.push({ raum, mandantId });
          if (istObjekt(m.aufbewahrung) && typeof m.aufbewahrung.zuletztGeraeumt === "string") {
            const ohne = Array.isArray(m.aufbewahrung.zuletztGesperrt)
              ? [...new Set(m.aufbewahrung.zuletztGesperrt.map(String))].filter((c) => OHNE_CODES.includes(c)).sort()
              : [];
            loeschlaeufe.push({ raum, mandantId, tag: m.aufbewahrung.zuletztGeraeumt.slice(0, 10), ohne });
          }

          // Personen: mailbest:*, unzustellbar:*, kw-..., anonyme Personen
          const personen = Array.isArray(m.personen) ? m.personen : [];
          /** @type {Map<string, string>} */
          const psMap = new Map();
          const neuePersonen = [];
          for (const pRoh of personen) {
            if (!istObjekt(pRoh)) { neuePersonen.push(pRoh); continue; }
            const p = { ...pRoh };
            const personId = String(p.id ?? "");
            if (mandantId && personId) allePersonen.push({ raum, mandantId, personId });
            if (p.anonym === true && mandantId && personId) {
              anonymePersonen.push({ raum, mandantId, personId });
              psMap.set(personPseudonym(mandantId, personId, altLvGeheim), personPseudonym(mandantId, personId, neuLvGeheim));
              psMap.set(
                `ps:${loeschvermerkHashOhneKennung(mandantId, "bereichsprotokoll-person", personId, altLvGeheim)}`,
                personPseudonym(mandantId, personId, neuLvGeheim),
              );
            }
            const personHash = sha256Hex(personId).slice(0, 24);
            if (typeof p.email === "string" && p.email.includes("@")) {
              const lower = p.email.trim().toLowerCase();
              const mbKey = `mailbest:${raum}:${mandantId}:${personHash}`;
              const mb = await store.getUmschlag(mbKey);
              if (mb && istObjekt(mb.daten) && typeof mb.daten.adresse === "string") {
                const altW = createHmac("sha256", altPfeffer).update(`mailbestaetigt:${lower}`).digest("hex").slice(0, 32);
                const neuW = createHmac("sha256", neuPfeffer).update(`mailbestaetigt:${lower}`).digest("hex").slice(0, 32);
                if (gleichFest(mb.daten.adresse, altW)) {
                  await store.setJSON(mbKey, { ...mb.daten, adresse: neuW }, mb.metadata);
                  geseheneMailbest.add(mbKey);
                  zaehler.mailbestReKeyed++;
                }
              }
              const uzKey = `unzustellbar:${raum}:${mandantId}:${personHash}`;
              const uz = await store.getUmschlag(uzKey);
              if (uz && istObjekt(uz.daten) && typeof uz.daten.adresse === "string") {
                const altW = createHmac("sha256", altPfeffer).update(`unzustellbar:${lower}`).digest("hex").slice(0, 32);
                const neuW = createHmac("sha256", neuPfeffer).update(`unzustellbar:${lower}`).digest("hex").slice(0, 32);
                if (gleichFest(uz.daten.adresse, altW)) {
                  await store.setJSON(uzKey, { ...uz.daten, adresse: neuW }, uz.metadata);
                  geseheneUnzustellbar.add(uzKey);
                  zaehler.unzustellbarReKeyed++;
                }
              }
            }
            // lohnfreigabe.nachweis.kontakt (kw-...)
            if (istObjekt(p.lohnfreigabe) && istObjekt(p.lohnfreigabe.nachweis)
              && typeof p.lohnfreigabe.nachweis.kontakt === "string"
              && p.lohnfreigabe.nachweis.kontakt.startsWith("kw-")) {
              const kwIst = p.lohnfreigabe.nachweis.kontakt;
              const kennung = typeof p.lohnfreigabe.kennung === "string"
                ? p.lohnfreigabe.kennung
                : (typeof p.lohnfreigabe.nachweis.kennung === "string" ? p.lohnfreigabe.nachweis.kennung : null);
              const kandidaten = [];
              const ausMitglied = bestaetigteEmailsProPerson.get(`${raum}\u0000${mandantId}\u0000${personId}`) ?? [];
              kandidaten.push(...ausMitglied);
              if (typeof p.email === "string" && p.email.includes("@")) kandidaten.push(p.email.trim().toLowerCase());
              let treffer = null;
              if (kennung) {
                for (const adr of kandidaten) {
                  if (gleichFest(kwIst, kontaktBezug(kennung, adr, altPfeffer) || "")) {
                    treffer = kontaktBezug(kennung, adr, neuPfeffer);
                    break;
                  }
                }
              }
              if (treffer) {
                p.lohnfreigabe = {
                  ...p.lohnfreigabe,
                  nachweis: { ...p.lohnfreigabe.nachweis, kontakt: treffer },
                };
                zaehler.lohnfreigabeKwReKeyed++;
                geaendert = true;
              } else {
                zaehler.manuelleNachpruefung.lohnfreigabeKwUnzugeordnet++;
              }
            }
            neuePersonen.push(p);
          }
          m.personen = neuePersonen;

          // Einstellungen: modulprotokoll ps:, moduldatenLoeschvermerke fail-closed behalten, lohnFreigabeStandard zählen
          if (istObjekt(m.einstellungen)) {
            const ein = { ...m.einstellungen };
            let einGeaendert = false;
            if (Array.isArray(ein.modulprotokoll) && psMap.size > 0) {
              const neuProto = ein.modulprotokoll.map((item) => {
                if (!istObjekt(item)) return item;
                let zeile = item;
                if (typeof zeile.von === "string" && zeile.von.startsWith("ps:k1:")) {
                  if (psMap.has(zeile.von)) {
                    zeile = { ...zeile, von: psMap.get(zeile.von) };
                    zaehler.modulprotokollPseudonymeReKeyed++;
                    einGeaendert = true;
                  } else {
                    zaehler.manuelleNachpruefung.modulprotokollUnzugeordnet++;
                  }
                }
                if (Array.isArray(zeile.zuordnungen)) {
                  let zGeaendert = false;
                  const neuZ = zeile.zuordnungen.map((z) => {
                    if (!istObjekt(z) || typeof z.person !== "string" || !z.person.startsWith("ps:k1:")) return z;
                    if (psMap.has(z.person)) {
                      zGeaendert = true;
                      zaehler.modulprotokollPseudonymeReKeyed++;
                      return { ...z, person: psMap.get(z.person) };
                    }
                    zaehler.manuelleNachpruefung.modulprotokollUnzugeordnet++;
                    return z;
                  });
                  if (zGeaendert) {
                    zeile = { ...zeile, zuordnungen: neuZ };
                    einGeaendert = true;
                  }
                }
                return zeile;
              });
              ein.modulprotokoll = neuProto;
            } else if (Array.isArray(ein.modulprotokoll)) {
              for (const item of ein.modulprotokoll) {
                if (!istObjekt(item)) continue;
                if (typeof item.von === "string" && item.von.startsWith("ps:k1:")) {
                  zaehler.manuelleNachpruefung.modulprotokollUnzugeordnet++;
                }
                if (Array.isArray(item.zuordnungen)) {
                  for (const z of item.zuordnungen) {
                    if (istObjekt(z) && typeof z.person === "string" && z.person.startsWith("ps:k1:")) {
                      zaehler.manuelleNachpruefung.modulprotokollUnzugeordnet++;
                    }
                  }
                }
              }
            }
            if (Array.isArray(ein.moduldatenLoeschvermerke)) {
              let hatAltLv = false;
              for (const lv of ein.moduldatenLoeschvermerke) {
                if (!istObjekt(lv) || typeof lv.h !== "string") continue;
                const mMit = K1_MIT_KENNUNG_RE.exec(lv.h);
                if (mMit) {
                  zaehler.einwegUnmigrierbar.modulLoeschvermerke++;
                  if (mMit[1] === altLvKennung) hatAltLv = true;
                } else if (K1_OHNE_KENNUNG_RE.test(lv.h)) {
                  zaehler.einwegUnmigrierbar.modulLoeschvermerke++;
                }
              }
              if (hatAltLv) {
                const bisher = rotierteLvKennungen(ein);
                bisher.add(altLvKennung);
                ein.loeschvermerkRotation = {
                  am: jetztIso,
                  altKeyId: altLvKennung,
                  ...(bisher.size > 1 ? { altKeyIds: [...bisher].sort() } : {}),
                };
                einGeaendert = true;
              }
            }
            if (lohnStandardMitQuittung(ein.lohnFreigabeStandard)) {
              zaehler.lohnfreigabeQuittungenNeu++;
              zaehler.einwegUnmigrierbar.lohnStandardQuittungen++;
            }
            if (einGeaendert) {
              m.einstellungen = ein;
              geaendert = true;
            }
          }

          if (m.monatsabschluss) {
            const vorherZ1 = z1Stats.reKeyed;
            const neuMa = z1Ersetzen(m.monatsabschluss, z1Zuordnung, z1Stats);
            if (z1Stats.reKeyed > vorherZ1) {
              m.monatsabschluss = neuMa;
              geaendert = true;
            }
          }
          neueMandanten.push(m);
        }
        if (geaendert) {
          bestand.mandanten = neueMandanten;
          await store.setJSON(b.key, bestand, u.metadata);
        }
      }
    }
  } finally {
    altLvGeheim.fill(0);
    neuLvGeheim.fill(0);
  }
  zaehler.lohnfreigabeZ1ReKeyed = z1Stats.reKeyed;
  zaehler.manuelleNachpruefung.lohnfreigabeZ1Unzugeordnet = z1Stats.unzugeordnet;
  const mailbestAlle = (await store.list({ prefix: "mailbest:" })).blobs;
  zaehler.manuelleNachpruefung.mailbestUnzugeordnet = Math.max(0, mailbestAlle.length - geseheneMailbest.size);
  const unzustellbarAlle = (await store.list({ prefix: "unzustellbar:" })).blobs;
  zaehler.manuelleNachpruefung.unzustellbarUnzugeordnet = Math.max(0, unzustellbarAlle.length - geseheneUnzustellbar.size);

  // ---- Step 9: regelregister-anker.json neu siegeln (100 % verlustfrei) ----
  const altRegAnker = await registerAnkerLesen({ zustandVerz: stagingZustand, pfeffer: altPfeffer });
  if (altRegAnker) {
    const basis = {
      fassung: altRegAnker.fassung,
      id: altRegAnker.id,
      ids: [...altRegAnker.ids],
      anzahl: altRegAnker.anzahl,
      kopfHash: altRegAnker.kopfHash,
      hashes: [...altRegAnker.hashes],
      aktualisiert: altRegAnker.aktualisiert,
      siegel: "",
    };
    const neuReg = { ...basis, siegel: registerAnkerSiegel(basis, neuPfeffer) };
    await dateiAtomarSchreiben(path.join(stagingZustand, REGISTER_ANKER_DATEI), JSON.stringify(neuReg), 0o600);
    zaehler.regelregisterAnkerReSigned = 1;
  }

  // ---- Step 10: vertragsstatus-anker.json neu HMACen & siegeln (100 % verlustfrei) ----
  const altVsAnker = await vertragAnkerLesen({ zustandVerz: stagingZustand, pfeffer: altPfeffer });
  if (altVsAnker) {
    const vBlobs = await store.list({ prefix: "vertrag:" });
    /** @type {Record<string, any>} */
    const neuVertraege = {};
    for (const b of vBlobs.blobs) {
      const v = await store.get(b.key, { type: "json" });
      if (!istObjekt(v)) continue;
      let schluesselOk = false;
      try { schluesselOk = b.key === vertragSchluessel(v.raum, v.mandantId); } catch { schluesselOk = false; }
      if (!schluesselOk) {
        throw new CliFehler("Vertragsstatus-Schlüssel stimmt nicht mit Raum/Betrieb im Datensatz überein.", 1);
      }
      const altK = vertragAnkerKennung(v.raum, v.mandantId, altPfeffer);
      const neuK = vertragAnkerKennung(v.raum, v.mandantId, neuPfeffer);
      if (!Object.hasOwn(altVsAnker.vertraege, altK)) {
        throw new CliFehler("Vertragsstatus-Anker enthält nicht alle Verträge aus dem Store.", 1);
      }
      neuVertraege[neuK] = altVsAnker.vertraege[altK];
    }
    if (Object.keys(neuVertraege).length !== Object.keys(altVsAnker.vertraege).length) {
      throw new CliFehler("Vertragsstatus-Anker weist verwaiste Einträge auf — Abbruch.", 1);
    }
    const basis = {
      fassung: altVsAnker.fassung,
      id: altVsAnker.id,
      ids: [...altVsAnker.ids],
      vertraege: neuVertraege,
      aktualisiert: altVsAnker.aktualisiert,
      siegel: "",
    };
    const neuVs = { ...basis, siegel: vertragAnkerSiegel(basis, neuPfeffer) };
    await dateiAtomarSchreiben(path.join(stagingZustand, VERTRAG_ANKER_DATEI), JSON.stringify(neuVs), 0o600);
    zaehler.vertragsstatusAnkerReKeyed = Object.keys(neuVertraege).length;
  }

  // ---- Step 11: vertragsannahme-anker.json vollständig neu verketten & siegeln (100 % verlustfrei) ----
  const altVaAnker = await annahmeAnkerLesen({ zustandVerz: stagingZustand, pfeffer: altPfeffer });
  if (altVaAnker) {
    const vaBlobs = await store.list({ prefix: "vertragsannahme:" });
    /** @type {Record<string, any>} */
    const neuAnnahmen = {};
    for (const b of vaBlobs.blobs) {
      const rmInfo = raumMandantZerlegen(b.key, "vertragsannahme:");
      if (!rmInfo || vertragSchluessel(rmInfo.raum, rmInfo.mandantId) !== `vertrag:${rmInfo.raum}:${rmInfo.mandantId}`) {
        throw new CliFehler("Ungültiger `vertragsannahme:*`-Schlüssel beim Re-Keying.", 1);
      }
      const gelesen = await annahmeLesen(store, rmInfo.raum, rmInfo.mandantId);
      if (gelesen.ok !== true) throw new CliFehler("Vertragsannahme-Kette nicht lesbar beim Re-Keying.", 1);
      const altK = annahmeAnkerKennung(rmInfo.raum, rmInfo.mandantId, altPfeffer);
      const neuK = annahmeAnkerKennung(rmInfo.raum, rmInfo.mandantId, neuPfeffer);
      if (!Object.hasOwn(altVaAnker.annahmen, altK)) {
        if (gelesen.kette.length === 0) continue;
        throw new CliFehler("Vertragsannahme-Anker enthält nicht alle Ketten aus dem Store.", 1);
      }
      const altEintrag = altVaAnker.annahmen[altK];
      /** @type {any[]} */
      const neueNachweise = [];
      let vorgaenger = null;
      for (const n of altEintrag.nachweise) {
        const prefixKette = gelesen.kette.slice(0, n.anzahl);
        const neuN = annahmeNachweisErstellen(prefixKette, {
          vertragsId: neuK,
          zeitstempel: n.zeitstempel,
          vorgaenger,
        });
        neueNachweise.push(neuN);
        vorgaenger = neuN;
      }
      const letzter = neueNachweise[neueNachweise.length - 1];
      neuAnnahmen[neuK] = {
        anzahl: letzter.anzahl,
        kopfHash: letzter.kopfHash,
        hashes: letzter.hashes,
        versionsHash: letzter.versionsHash,
        zeitstempel: letzter.zeitstempel,
        nachweisHash: letzter.nachweisHash,
        nachweise: neueNachweise,
      };
      zaehler.vertragsannahmeAnkerNeuVerkettet += neueNachweise.length;
    }
    if (Object.keys(neuAnnahmen).length !== Object.keys(altVaAnker.annahmen).length) {
      throw new CliFehler("Vertragsannahme-Anker weist verwaiste Einträge auf — Abbruch.", 1);
    }
    const basis = {
      fassung: altVaAnker.fassung,
      id: altVaAnker.id,
      ids: [...altVaAnker.ids],
      annahmen: neuAnnahmen,
      aktualisiert: altVaAnker.aktualisiert,
      siegel: "",
    };
    const neuVa = { ...basis, siegel: annahmeAnkerSiegel(basis, neuPfeffer) };
    await dateiAtomarSchreiben(path.join(stagingZustand, ANNAHME_ANKER_DATEI), JSON.stringify(neuVa), 0o600);
  }

  // ---- Step 12: zugang-widerrufe.json + widerrufbuch:anker (Hart-Schnitt mit neuer id) ----
  if (altWb) {
    const neueBetriebeListe = [...alleBetriebe];
    for (const praefix of [MARKE_PRAEFIX, REGIME_PRAEFIX]) {
      const mBlobs = await store.list({ prefix: praefix });
      for (const b of mBlobs.blobs) {
        const z = markeZerlegen(b.key, praefix);
        if (z) neueBetriebeListe.push(z);
      }
    }
    const wb = buchNeu();
    wb.verwalter = { ...(altWb.verwalter || {}) };
    wb.wiederherstellungen = [...(altWb.wiederherstellungen || [])];
    // Legacy non-p1: Einträge sind pfefferfrei; gemappte p1:-Einträge übernehmen; übrige p1: als Einweg zählen
    for (const [k, v] of Object.entries(altWb.eintraege || {})) {
      if (codeMap.has(k)) {
        wb.eintraege[codeMap.get(k)] = v;
      } else if (P1_SCHLUESSEL_RE.test(k)) {
        zaehler.einwegUnmigrierbar.widerrufbuchEintraege++;
      } else {
        wb.eintraege[k] = v;
      }
    }
    const geseheneBetriebe = new Set();
    const geseheneRegime = new Set();
    for (const { raum, mandantId } of neueBetriebeListe) {
      const altBk = betriebsKennung(raum, mandantId, altPfeffer);
      const neuBk = betriebsKennung(raum, mandantId, neuPfeffer);
      if (Object.hasOwn(altWb.betriebe || {}, altBk)) {
        wb.betriebe[neuBk] = altWb.betriebe[altBk];
        geseheneBetriebe.add(altBk);
      }
      if (Object.hasOwn(altWb.regime || {}, altBk)) {
        wb.regime[neuBk] = altWb.regime[altBk];
        geseheneRegime.add(altBk);
      }
    }
    zaehler.einwegUnmigrierbar.widerrufbuchBetriebeVerwaist = Object.keys(altWb.betriebe || {}).filter((k) => !geseheneBetriebe.has(k)).length;
    zaehler.einwegUnmigrierbar.widerrufbuchRegimeVerwaist = Object.keys(altWb.regime || {}).filter((k) => !geseheneRegime.has(k)).length;
    await buchSchreiben(stagingZustand, wb, { pfeffer: neuPfeffer });
    await store.setJSON(ANKER_SCHLUESSEL, { id: wb.id });
    zaehler.widerrufbuchReBuilt = true;
  }

  // ---- Step 13: konto-widerrufe.json + kontowiderrufbuch:anker (Hart-Schnitt mit neuer id) ----
  if (altKb) {
    const kb = kontobuchNeu();
    kb.wiederherstellungen = [...(altKb.wiederherstellungen || [])];
    const geseheneKonten = new Set();
    const geseheneFaktorPflicht = new Set();
    for (const accId of accountsById.keys()) {
      const altK = kontoKennung(accId, altPfeffer);
      const neuK = kontoKennung(accId, neuPfeffer);
      if (Object.hasOwn(altKb.konten || {}, altK)) {
        kb.konten[neuK] = altKb.konten[altK];
        geseheneKonten.add(altK);
      }
      const altF = faktorPflichtKennung(accId, altPfeffer);
      const neuF = faktorPflichtKennung(accId, neuPfeffer);
      if (istObjekt(altKb.faktorpflicht) && Object.hasOwn(altKb.faktorpflicht, altF)) {
        if (!kb.faktorpflicht) kb.faktorpflicht = {};
        kb.faktorpflicht[neuF] = altKb.faktorpflicht[altF];
        geseheneFaktorPflicht.add(altF);
      }
    }
    zaehler.einwegUnmigrierbar.kontobuchKontenVerwaist = Object.keys(altKb.konten || {}).filter((k) => !geseheneKonten.has(k)).length;
    zaehler.einwegUnmigrierbar.kontobuchFaktorpflichtVerwaist = Object.keys(altKb.faktorpflicht || {}).filter((k) => !geseheneFaktorPflicht.has(k)).length;
    const geseheneMitglieder = new Set();
    for (const { accountId, raum } of mitgliedPaare) {
      const altM = mitgliedKennung(accountId, raum, altPfeffer);
      const neuM = mitgliedKennung(accountId, raum, neuPfeffer);
      if (Object.hasOwn(altKb.mitglieder || {}, altM)) {
        kb.mitglieder[neuM] = altKb.mitglieder[altM];
        geseheneMitglieder.add(altM);
      }
    }
    zaehler.einwegUnmigrierbar.kontobuchMitgliederVerwaist = Object.keys(altKb.mitglieder || {}).filter((k) => !geseheneMitglieder.has(k)).length;
    if (whVerbrauchtAlt.size > 0) {
      kb.whverbraucht = Object.fromEntries(whVerbrauchtAlt.entries());
    }
    /** @type {Map<string, string>} */
    const personKeyMap = new Map();
    for (const { raum, mandantId, personId } of allePersonen) {
      personKeyMap.set(
        personKennung(raum, mandantId, personId, altPfeffer),
        personKennung(raum, mandantId, personId, neuPfeffer),
      );
    }
    if (istObjekt(altKb.personsperre)) {
      for (const [k, v] of Object.entries(altKb.personsperre)) {
        if (istObjekt(v) && typeof v.wer === "string" && personKeyMap.has(v.wer)) {
          if (!kb.personsperre) kb.personsperre = {};
          kb.personsperre[k] = { ...v, wer: personKeyMap.get(v.wer) };
          if (istObjekt(altKb.personfrei) && Object.hasOwn(altKb.personfrei, k)) {
            if (!kb.personfrei) kb.personfrei = {};
            kb.personfrei[k] = altKb.personfrei[k];
          }
        } else {
          zaehler.einwegUnmigrierbar.kontobuchPersonsperreVerwaist++;
        }
      }
    }
    const len = (x) => (istObjekt(x) ? Object.keys(x).length : 0);
    zaehler.einwegUnmigrierbar.kontobuchEinweg = {
      passwoerter: len(altKb.passwoerter),
      abgeloest: len(altKb.abgeloest),
      vorgemerkt: len(altKb.vorgemerkt),
      verworfen: len(altKb.verworfen),
    };
    await kontobuchSchreiben(stagingZustand, kb, { pfeffer: neuPfeffer });
    await store.setJSON(KONTOBUCH_ANKER, { id: kb.id });
    zaehler.kontobuchReBuilt = true;
  }

  // ---- Step 14: loeschungen.json + loeschbuch:anker + loeschbuch:stand:* (Hart-Schnitt mit neuer Epoche) ----
  if (altLb) {
    const lb = loeschbuchNeu();
    /** @type {Set<number>} */
    const uebernommeneNs = new Set();
    /** @type {Map<string, number>} */
    const standNachRaum = new Map();
    for (const p of anonymePersonen) {
      const kAlt = loeschbuchKennungen(altLb, { art: "person", raum: p.raum, mandantId: p.mandantId, personId: p.personId }, altPfeffer);
      for (const e of altLb.eintraege) {
        if (e.art === "person" && e.ziel === kAlt.ziel && !uebernommeneNs.has(e.n)) {
          if (eintragAnhaengen(lb, { art: "person", raum: p.raum, mandantId: p.mandantId, personId: p.personId }, e.am, neuPfeffer)) {
            uebernommeneNs.add(e.n);
            standNachRaum.set(p.raum, (standNachRaum.get(p.raum) || 0) + 1);
            zaehler.loeschbuchReKeyed++;
          }
        }
      }
    }
    for (const ll of loeschlaeufe) {
      const kAlt = loeschbuchKennungen(altLb, { art: "loeschlauf", raum: ll.raum, mandantId: ll.mandantId, tag: ll.tag, ohne: ll.ohne }, altPfeffer);
      const kAltOhne = loeschbuchKennungen(altLb, { art: "loeschlauf", raum: ll.raum, mandantId: ll.mandantId, tag: ll.tag }, altPfeffer);
      for (const e of altLb.eintraege) {
        if (e.art !== "loeschlauf" || uebernommeneNs.has(e.n)) continue;
        if (e.ziel === kAlt.ziel || e.ziel === kAltOhne.ziel) {
          const payload = { art: "loeschlauf", raum: ll.raum, mandantId: ll.mandantId, tag: e.tag || ll.tag, ...(Array.isArray(e.ohne) ? { ohne: e.ohne, serverweg: true } : {}) };
          if (eintragAnhaengen(lb, payload, e.am, neuPfeffer)) {
            uebernommeneNs.add(e.n);
            standNachRaum.set(ll.raum, (standNachRaum.get(ll.raum) || 0) + 1);
            zaehler.loeschbuchReKeyed++;
          }
        }
      }
    }
    for (const raum of alleRaeume) {
      const kAlt = loeschbuchKennungen(altLb, { art: "raum", raum }, altPfeffer);
      for (const e of altLb.eintraege) {
        if (e.art === "raum" && e.ziel === kAlt.ziel && !uebernommeneNs.has(e.n)) {
          if (eintragAnhaengen(lb, { art: "raum", raum }, e.am, neuPfeffer)) {
            uebernommeneNs.add(e.n);
            standNachRaum.set(raum, (standNachRaum.get(raum) || 0) + 1);
            zaehler.loeschbuchReKeyed++;
          }
        }
      }
    }
    zaehler.einwegUnmigrierbar.loeschbuchEintraegeNichtReKeybar = Math.max(0, altLb.eintraege.length - uebernommeneNs.size);
    await loeschbuchSchreiben(stagingZustand, lb, { pfeffer: neuPfeffer });
    await store.setJSON(LOESCHBUCH_ANKER, { id: lb.id });
    const alteStaende = await store.list({ prefix: "loeschbuch:stand:" });
    for (const b of alteStaende.blobs) await store.delete(b.key);
    for (const [raum, n] of standNachRaum.entries()) {
      await store.setJSON(LOESCHBUCH_STAND(raum), { id: lb.id, n });
    }
    zaehler.loeschbuchReBuilt = true;
  }

  // ---- Step 15: WR-4 Register (Einweg-Hashes leeren, Original im Backup) & Vorgangsbuch re-chainen ----
  const wr4RegUmschlag = await store.getUmschlag("betreiber-wr4:register");
  if (wr4RegUmschlag && istObjekt(wr4RegUmschlag.daten) && Array.isArray(wr4RegUmschlag.daten.eintraege)) {
    let hashZahl = 0;
    for (const e of wr4RegUmschlag.daten.eintraege) {
      if (!istObjekt(e)) continue;
      if (HEX64_RE.test(String(e.zugangKennungHash || ""))
        || HEX64_RE.test(String(e.faktorIdHash || ""))
        || (Array.isArray(e.zugangAliasHashes) && e.zugangAliasHashes.length > 0)
        || (Array.isArray(e.personAliasHashes) && e.personAliasHashes.length > 0)
        || (Array.isArray(e.faktorAliasHashes) && e.faktorAliasHashes.length > 0)) {
        hashZahl++;
      }
    }
    zaehler.einwegUnmigrierbar.wr4RegisterHashes = hashZahl;
    await store.setJSON("betreiber-wr4:register", { v: 1, eintraege: [] }, wr4RegUmschlag.metadata);
  }
  const wr4Res = await jsonlKetteReKeyen(stagingZustand, WR4_VORGANGSBUCH, "centric-wr4-wiederherstellung-v1", altPfeffer, neuPfeffer, true);
  zaehler.wr4BuchReChained = wr4Res.eintraege;

  // ---- Step 16: Wiedererteilungen & Support-Audit verlustfrei re-chainen ----
  const weRes = await jsonlKetteReKeyen(stagingZustand, VORGANGSBUCH, "centric-wiedererteilung-v1", altPfeffer, neuPfeffer, false);
  zaehler.wiedererteilungBuchReChained = weRes.eintraege;
  const supRes = await jsonlKetteReKeyen(stagingZustand, SUPPORT_AUDIT_DATEI, "centric-supportzugriff-v1", altPfeffer, neuPfeffer, true);
  zaehler.supportAuditReChained = supRes.eintraege;

  // ---- Step 17: Widerrufprotokoll (nur Reparatur-Zeilen mit NEU neu siegeln) ----
  const wpRes = await widerrufprotokollReKeyen(stagingZustand, altPfeffer, neuPfeffer);
  zaehler.widerrufprotokollReparaturNeuGesiegelt = wpRes.reparaturNeuGesiegelt;

  // ---- Step 18: Verlustbuch (nur bei gekoppelter Faktor-ID-Migration Träger nachziehen) ----
  if (kontoFaktorMigriert.size > 0) {
    const vbPfad = path.join(stagingZustand, VERLUSTBUCH_DATEI);
    const vbBuf = await dateiLesenOhneSymlink(vbPfad);
    if (vbBuf !== null) {
      let vbGeaendert = false;
      const zeilen = [];
      for (const z of vbBuf.toString("utf8").split("\n")) {
        if (!z.trim()) continue;
        const o = JSON.parse(z);
        if (istObjekt(o) && typeof o.traeger === "string" && faktorIdMap.has(o.traeger)) {
          zeilen.push(JSON.stringify({ ...o, traeger: faktorIdMap.get(o.traeger) }));
          vbGeaendert = true;
        } else {
          zeilen.push(z);
        }
      }
      if (vbGeaendert) await dateiAtomarSchreiben(vbPfad, `${zeilen.join("\n")}\n`, 0o600);
    }
  }

  return { zaehler, kapselFingerabdruecke };
}

/** Erstellt Backup-Manifest (`manifest.json`, `manifest.env`, `SHA256SUMS`, Rechte `0600`). */
async function manifestUndSummenSchreiben(backupDir, meta) {
  /** @type {Array<{ pfad: string, bytes: number, modus: string, sha256: string }>} */
  const dateien = [];
  const laufen = async (dir) => {
    const namen = (await readdir(dir)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const name of namen) {
      const voll = path.join(dir, name);
      const rel = path.relative(backupDir, voll).split(path.sep).join("/");
      if (rel === SHA256SUMS_DATEI || rel === JOURNAL_DATEI) continue;
      const lst = await lstat(voll);
      if (lst.isSymbolicLink()) throw new CliFehler("Symbolischer Link im Backup-Verzeichnis abgewiesen.", 2);
      if (lst.isDirectory()) {
        await laufen(voll);
      } else if (lst.isFile()) {
        const res = await dateiLesenMitStatOhneSymlink(voll);
        if (!res) continue;
        dateien.push({
          pfad: rel,
          bytes: res.buf.length,
          modus: `0${res.mode.toString(8).padStart(3, "0")}`,
          sha256: sha256Hex(res.buf),
        });
      }
    }
  };
  await laufen(backupDir);
  dateien.sort((a, b) => (a.pfad < b.pfad ? -1 : a.pfad > b.pfad ? 1 : 0));

  const manifest = {
    format: FASSUNG,
    aktenzeichen: meta.aktenzeichen,
    erstelltAm: meta.erstelltAm,
    modus: meta.modus,
    datenPfad: meta.datenPfad,
    zustandPfad: meta.zustandPfad,
    envPfad: meta.envPfad,
    hatEnvBackup: meta.hatEnvBackup,
    pfefferAltPruefwert: meta.pfefferAltPruefwert,
    pfefferNeuPruefwert: meta.pfefferNeuPruefwert,
    trockenAbdruck: meta.trockenAbdruck,
    dateien,
    zaehler: meta.zaehler,
    externeNacharbeiten: meta.modus === "dual-uebergang" ? EXTERNE_NACHARBEITEN_DUAL : EXTERNE_NACHARBEITEN,
  };
  const manifestEnv = [
    `FORMAT=${FASSUNG}`,
    `AKTENZEICHEN=${meta.aktenzeichen}`,
    `MODUS=${meta.modus}`,
    `ERSTELLT_AM=${meta.erstelltAm}`,
    `PFEFFER_ALT_PRUEFWERT=${meta.pfefferAltPruefwert}`,
    `PFEFFER_NEU_PRUEFWERT=${meta.pfefferNeuPruefwert}`,
    `TROCKEN_ABDRUCK=${meta.trockenAbdruck}`,
    `HAT_ENV_BACKUP=${meta.hatEnvBackup ? "1" : "0"}`,
    "",
  ].join("\n");

  const manifestBuf = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  const manifestEnvBuf = Buffer.from(manifestEnv, "utf8");
  await dateiAtomarSchreiben(path.join(backupDir, MANIFEST_JSON), manifestBuf, 0o600);
  await dateiAtomarSchreiben(path.join(backupDir, MANIFEST_ENV), manifestEnvBuf, 0o600);

  const summenEintraege = [
    ...dateien.map((d) => ({ pfad: d.pfad, sha256: d.sha256 })),
    { pfad: MANIFEST_JSON, sha256: sha256Hex(manifestBuf) },
    { pfad: MANIFEST_ENV, sha256: sha256Hex(manifestEnvBuf) },
  ].sort((a, b) => (a.pfad < b.pfad ? -1 : a.pfad > b.pfad ? 1 : 0));

  const summenText = `${summenEintraege.map((e) => `${e.sha256}  ${e.pfad}`).join("\n")}\n`;
  await dateiAtomarSchreiben(path.join(backupDir, SHA256SUMS_DATEI), summenText, 0o600);
  return manifest;
}

/** Prüft `backupDir` streng auf Symlinks, `SHA256SUMS` (byte-exakt) und `manifest.json`. */
async function backupIntegritaetPruefen(backupDir) {
  const summenPfad = path.join(backupDir, SHA256SUMS_DATEI);
  const summenBuf = await dateiLesenOhneSymlink(summenPfad);
  if (summenBuf === null) throw new CliFehler("SHA256SUMS fehlt im Backup-Verzeichnis.", 1);
  /** @type {Map<string, string>} */
  const soll = new Map();
  for (const zeile of summenBuf.toString("utf8").split("\n")) {
    if (!zeile) continue;
    const m = SHA256SUMS_ZEILE_RE.exec(zeile);
    if (!m) throw new CliFehler("SHA256SUMS enthält eine ungültige Zeile.", 1);
    const [, hash, rel] = m;
    if (rel.startsWith("/") || rel.includes("\\") || rel.split("/").includes("..") || soll.has(rel)) {
      throw new CliFehler("SHA256SUMS enthält einen unzulässigen oder doppelten Dateipfad.", 1);
    }
    soll.set(rel, hash);
  }
  if (!soll.has(MANIFEST_JSON) || !soll.has(MANIFEST_ENV)) {
    throw new CliFehler("SHA256SUMS deckt manifest.json / manifest.env nicht vollständig ab.", 1);
  }

  /** @type {Map<string, string>} */
  const ist = new Map();
  const laufen = async (dir) => {
    const namen = (await readdir(dir)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const name of namen) {
      const voll = path.join(dir, name);
      const rel = path.relative(backupDir, voll).split(path.sep).join("/");
      const lst = await lstat(voll);
      if (lst.isSymbolicLink()) throw new CliFehler("Symbolischer Link im Backup-Verzeichnis abgewiesen.", 2);
      if (lst.isDirectory()) {
        await laufen(voll);
      } else if (lst.isFile()) {
        if (rel === SHA256SUMS_DATEI || rel === JOURNAL_DATEI) continue;
        const buf = await dateiLesenOhneSymlink(voll);
        if (buf === null) throw new CliFehler("Datei im Backup-Verzeichnis nicht lesbar.", 1);
        ist.set(rel, sha256Hex(buf));
      } else {
        throw new CliFehler("Unerwarteter Dateityp im Backup-Verzeichnis abgewiesen.", 2);
      }
    }
  };
  await laufen(backupDir);

  if (ist.size !== soll.size) {
    throw new CliFehler("Backup-Verzeichnis stimmt nicht mit SHA256SUMS überein (fehlende oder zusätzliche Dateien).", 1);
  }
  for (const [rel, hashSoll] of soll.entries()) {
    const hashIst = ist.get(rel);
    if (!hashIst || !gleichFest(hashIst, hashSoll)) {
      throw new CliFehler("SHA256SUMS-Prüfung fehlgeschlagen (Prüfsummenabweichung im Backup).", 1);
    }
  }

  const manifestBuf = await dateiLesenOhneSymlink(path.join(backupDir, MANIFEST_JSON));
  if (!manifestBuf) throw new CliFehler("manifest.json fehlt im Backup-Verzeichnis.", 1);
  /** @type {any} */
  let manifest;
  try { manifest = JSON.parse(manifestBuf.toString("utf8")); } catch { throw new CliFehler("manifest.json ist ungültig.", 1); }
  if (!istObjekt(manifest) || manifest.format !== FASSUNG || !ERLAUBTE_MODI.has(manifest.modus)
    || !Array.isArray(manifest.dateien)) {
    throw new CliFehler("manifest.json besitzt ein ungültiges Format.", 1);
  }
  const manifestDateien = new Set();
  for (const d of manifest.dateien) {
    if (!istObjekt(d) || typeof d.pfad !== "string" || typeof d.sha256 !== "string" || !HEX64_RE.test(d.sha256)) {
      throw new CliFehler("manifest.json enthält ungültige Dateieinträge.", 1);
    }
    if (d.pfad === MANIFEST_JSON || d.pfad === MANIFEST_ENV || manifestDateien.has(d.pfad)) {
      throw new CliFehler("manifest.json enthält unzulässige oder doppelte Dateieinträge.", 1);
    }
    const sollHash = soll.get(d.pfad);
    if (!sollHash || !gleichFest(sollHash, d.sha256)) {
      throw new CliFehler("manifest.json stimmt nicht mit SHA256SUMS überein.", 1);
    }
    manifestDateien.add(d.pfad);
  }
  if (manifestDateien.size !== soll.size - 2) {
    throw new CliFehler("manifest.json und SHA256SUMS enthalten unterschiedliche Dateimengen.", 1);
  }
  return { manifest, summen: soll };
}

/** @param {string} backupDir @param {any} journal */
async function journalSchreiben(backupDir, journal) {
  await dateiAtomarSchreiben(path.join(backupDir, JOURNAL_DATEI), `${JSON.stringify(journal, null, 2)}\n`, 0o600);
}

/** Prüft, ob `backupDir` vorbereitet werden darf (nicht überlappend, kein Symlink, leer). */
async function backupDirVorbereiten(roh, daten, zustand, envPfad) {
  const absolut = pfadTextPruefen(roh, "--backup-dir");
  if (ueberlappen(absolut, daten) || ueberlappen(absolut, zustand)) {
    throw new CliFehler("--backup-dir darf sich weder mit --daten noch mit --zustand überlappen.", 2);
  }
  if (envPfad && ueberlappen(absolut, envPfad)) {
    throw new CliFehler("--backup-dir darf sich nicht mit --env-datei überlappen.", 2);
  }
  let existiert = false;
  try {
    const lst = await lstat(absolut);
    if (lst.isSymbolicLink() || !lst.isDirectory()) {
      throw new CliFehler("--backup-dir darf kein symbolischer Link sein und muss ein Verzeichnis sein.", 2);
    }
    existiert = true;
  } catch (e) {
    if (e instanceof CliFehler) throw e;
    if (/** @type {any} */ (e).code !== "ENOENT") throw e;
  }
  return { absolut, existiert };
}

/**
 * Führt einen manuellen, SHA256SUMS-gesicherten Rollback anhand eines Backup-Verzeichnisses aus.
 * @param {{
 *   rollbackDirRoh: string|null,
 *   datenRoh: string|null,
 *   zustandRoh: string|null,
 *   envDateiRoh: string|null,
 *   pruefPfeffer: string|null,
 *   env: NodeJS.ProcessEnv,
 *   jsonAusgabe: boolean,
 * }} o
 */
async function rollbackAusfuehren({ rollbackDirRoh, datenRoh, zustandRoh, envDateiRoh, pruefPfeffer, env, jsonAusgabe }) {
  const backupDir = await verzeichnisPruefen(rollbackDirRoh, "--rollback");
  const { manifest, summen } = await backupIntegritaetPruefen(backupDir);

  const daten = datenRoh ? await verzeichnisPruefen(datenRoh, "--daten") : await verzeichnisPruefen(manifest.datenPfad, "datenPfad");
  const zustand = zustandRoh ? await verzeichnisPruefen(zustandRoh, "--zustand") : await verzeichnisPruefen(manifest.zustandPfad, "zustandPfad");
  if (daten !== path.resolve(manifest.datenPfad) || zustand !== path.resolve(manifest.zustandPfad)) {
    throw new CliFehler("Zielpfade stimmen nicht mit manifest.json im Backup-Verzeichnis überein.", 2);
  }
  if (ueberlappen(daten, zustand) || ueberlappen(backupDir, daten) || ueberlappen(backupDir, zustand)) {
    throw new CliFehler("Pfade für `--rollback` dürfen sich nicht überlappen.", 2);
  }
  /** @type {string|null} */
  let envPfad = null;
  if (envDateiRoh) {
    envPfad = pfadTextPruefen(envDateiRoh, "--env-datei");
    if (manifest.envPfad && envPfad !== path.resolve(manifest.envPfad)) {
      throw new CliFehler("--env-datei stimmt nicht mit manifest.json überein.", 2);
    }
  } else if (manifest.hatEnvBackup && manifest.envPfad) {
    envPfad = pfadTextPruefen(manifest.envPfad, "envPfad");
  }
  if (envPfad) {
    if (ueberlappen(envPfad, daten) || ueberlappen(envPfad, zustand) || ueberlappen(envPfad, backupDir)) {
      throw new CliFehler("--env-datei darf nicht in Daten, Zustand oder Backup liegen.", 2);
    }
    await dateiLesenOhneSymlink(envPfad);
  }

  await prozesssperrePruefen(daten);
  const sperre = await ablageBelegen(daten, { wartenMs: 0 });
  if (!sperre.ok) throw new CliFehler("Ablage ist aktuell belegt. Server zuerst stoppen.", 75);

  const jetztIso = new Date().toISOString();
  const stempel = utcStempel(jetztIso);
  const laufId = randomBytes(4).toString("hex");
  const datenStaging = `${daten}.rollback-staging-${stempel}-${laufId}`;
  const zustandStaging = `${zustand}.rollback-staging-${stempel}-${laufId}`;
  const datenVor = `${daten}.vor-rollback-${stempel}`;
  const zustandVor = `${zustand}.vor-rollback-${stempel}`;
  let datenGetauscht = false;
  let zustandGetauscht = false;
  let envGetauscht = false;
  /** @type {Buffer|null} */
  let alteEnvBuf = null;

  try {
    const backupDaten = path.join(backupDir, "daten");
    const backupZustand = path.join(backupDir, "zustand");
    await verzeichnisKopieren(backupDaten, datenStaging);
    await verzeichnisKopieren(backupZustand, zustandStaging);
    const sperrInhalt = await dateiLesenOhneSymlink(path.join(daten, SPERRDATEI));
    if (sperrInhalt) {
      await dateiAtomarSchreiben(path.join(datenStaging, SPERRDATEI), sperrInhalt, 0o600);
    }

    await rename(daten, datenVor);
    await rename(datenStaging, daten);
    await verzeichnisSync(path.dirname(daten));
    datenGetauscht = true;

    await rename(zustand, zustandVor);
    await rename(zustandStaging, zustand);
    await verzeichnisSync(path.dirname(zustand));
    zustandGetauscht = true;

    if (manifest.hatEnvBackup && envPfad) {
      const envBackupBuf = await dateiLesenOhneSymlink(path.join(backupDir, ENV_BACKUP_DATEI));
      if (!envBackupBuf) throw new CliFehler("env.vor-rotation fehlt im Backup-Verzeichnis.", 1);
      alteEnvBuf = await dateiLesenOhneSymlink(envPfad);
      await dateiAtomarSchreiben(envPfad, envBackupBuf, 0o600);
      envGetauscht = true;
    }

    // Nachweis Byte-Identität gegen SHA256SUMS
    let wiederhergestellt = 0;
    for (const [rel, hashSoll] of summen.entries()) {
      if (rel.startsWith("daten/")) {
        const sub = rel.slice("daten/".length);
        const buf = await dateiLesenOhneSymlink(path.join(daten, sub));
        if (!buf || !gleichFest(sha256Hex(buf), hashSoll)) {
          throw new CliFehler("Rollback-Gegenprobe fehlgeschlagen: Datei in --daten weicht vom Backup ab.", 4);
        }
        wiederhergestellt++;
      } else if (rel.startsWith("zustand/")) {
        const sub = rel.slice("zustand/".length);
        const buf = await dateiLesenOhneSymlink(path.join(zustand, sub));
        if (!buf || !gleichFest(sha256Hex(buf), hashSoll)) {
          throw new CliFehler("Rollback-Gegenprobe fehlgeschlagen: Datei in --zustand weicht vom Backup ab.", 4);
        }
        wiederhergestellt++;
      } else if (rel === ENV_BACKUP_DATEI && envPfad) {
        const buf = await dateiLesenOhneSymlink(envPfad);
        if (!buf || !gleichFest(sha256Hex(buf), hashSoll)) {
          throw new CliFehler("Rollback-Gegenprobe fehlgeschlagen: --env-datei weicht vom Backup ab.", 4);
        }
        wiederhergestellt++;
      }
    }

    let altPruefung = "uebersprungen";
    if (pruefPfeffer) {
      const pr = await bestandPruefen({
        daten,
        zustand,
        pruefPfeffer,
        env,
        migrationsModus: manifest.modus,
        ausschliessenDaten: new Set([SPERRDATEI]),
      });
      if (!pr.ok) {
        throw new CliFehler("Rollback-Nachprüfung mit CENTRIC_PFEFFER_ALT fehlgeschlagen.", pr.exitCode === 3 ? 3 : 1);
      }
      altPruefung = "ok";
    }

    // Sperrdatei aus gesichertem Post-Rotation-Stand entfernen (wir halten jetzt die auf daten)
    await unlink(path.join(datenVor, SPERRDATEI)).catch(() => {});
    await journalSchreiben(backupDir, {
      format: FASSUNG,
      modus: manifest.modus,
      status: "ROLLBACK",
      zeit: jetztIso,
      aktenzeichen: manifest.aktenzeichen,
      altPruefung,
      wiederhergestellt,
      vorRollbackDaten: path.basename(datenVor),
      vorRollbackZustand: path.basename(zustandVor),
    });

    const bericht = {
      fassung: FASSUNG,
      befehl: "rollback",
      modus: manifest.modus,
      ok: true,
      exitCode: 0,
      wiederhergestellt,
      altPruefung,
      pfefferAltPruefwert: manifest.pfefferAltPruefwert,
    };
    return { ok: true, code: 0, bericht, text: jsonAusgabe ? `${JSON.stringify(bericht, null, 2)}\n` : textBerichtErzeugen(bericht) };
  } catch (e) {
    // Versuche Konsistenz zu bewahren, falls nur ein Teil getauscht wurde
    if (envGetauscht && envPfad && alteEnvBuf) {
      await dateiAtomarSchreiben(envPfad, alteEnvBuf, 0o600).catch(() => {});
    }
    if (zustandGetauscht) {
      await rename(zustand, `${zustand}.fehlgeschlagen-rollback-${stempel}`).catch(() => {});
      await rename(zustandVor, zustand).catch(() => {});
    }
    if (datenGetauscht) {
      await rename(daten, `${daten}.fehlgeschlagen-rollback-${stempel}`).catch(() => {});
      await rename(datenVor, daten).catch(() => {});
    }
    await rm(datenStaging, { recursive: true, force: true }).catch(() => {});
    await rm(zustandStaging, { recursive: true, force: true }).catch(() => {});
    throw e instanceof CliFehler ? e : new CliFehler(`Rollback-I/O-Fehler (${/** @type {any} */ (e)?.code || "Fehler"}).`, 4);
  } finally {
    await sperre.freigeben().catch(() => {});
  }
}

/**
 * Führt PR-1 (rein lesende Inventur und 100-%-Gegenprüfung), PR-2
 * (Offline-`hart-schnitt` `--ausfuehren` & `--rollback`) sowie PR-3
 * (`dual-uebergang` mit fail-closed Validierung und Rückfallprüfung) aus.
 * @param {string[]} argv
 * @param {NodeJS.ProcessEnv} [env]
 * @param {{ codeZuordnung?: Map<string, string>, onStage?: (phase: string) => void | Promise<void> }} [intern]
 * @returns {Promise<{ ok: boolean, code: number, bericht?: any, text: string }>}
 */
export async function ausfuehren(argv, env = process.env, intern = undefined) {
  let jsonAusgabe = false;
  try {
    jsonAusgabe = argv.includes("--json");
    const a = argumenteLesen(argv);
    jsonAusgabe = a.json;
    const p = pfefferAusEnv(a.befehl, env, a.migrationsModus);

    if (a.befehl === "rollback") {
      return await rollbackAusfuehren({
        rollbackDirRoh: a.rollbackDirRoh,
        datenRoh: a.datenRoh,
        zustandRoh: a.zustandRoh,
        envDateiRoh: a.envDateiRoh,
        pruefPfeffer: p.pruefPfeffer,
        env,
        jsonAusgabe,
      });
    }

    const daten = await verzeichnisPruefen(a.datenRoh ?? env.CENTRIC_DATEN ?? null, "--daten");
    const zustand = await verzeichnisPruefen(a.zustandRoh ?? env.CENTRIC_ZUSTAND ?? null, "--zustand");
    if (ueberlappen(daten, zustand)) {
      throw new CliFehler("--daten und --zustand dürfen sich nicht überlappen.", 2);
    }

    if (a.befehl !== "ausfuehren") {
      await prozesssperrePruefen(daten);
      const ergebnis = await bestandPruefen({
        daten,
        zustand,
        pruefPfeffer: p.pruefPfeffer,
        uebergangsAltPfeffer: p.uebergangsAltPfeffer,
        env,
        migrationsModus: a.migrationsModus,
      });
      const bericht = {
        fassung: FASSUNG,
        befehl: a.befehl,
        modus: a.migrationsModus,
        nurLesend: true,
        zielPfefferGeprueft: p.hatZielPfeffer,
        ok: ergebnis.ok,
        exitCode: ergebnis.exitCode,
        trockenAbdruck: ergebnis.trockenAbdruck,
        kategorien: ergebnis.kategorien,
        befunde: ergebnis.befunde,
        hinweise: ergebnis.hinweise,
      };
      const text = a.json ? `${JSON.stringify(bericht, null, 2)}\n` : textBerichtErzeugen(bericht);
      return { ok: ergebnis.ok, code: ergebnis.exitCode, bericht, text };
    }

    // ---- PR-2 / PR-3: `--ausfuehren --modus hart-schnitt|dual-uebergang --bestaetigung JA` ----
    const altPfeffer = /** @type {string} */ (p.altPfeffer);
    const neuPfeffer = /** @type {string} */ (p.neuPfeffer);
    /** @type {string|null} */
    let envPfad = null;
    /** @type {Buffer|null} */
    let envOriginalBuf = null;
    /** @type {Buffer|null} */
    let envNeuBuf = null;
    if (a.envDateiRoh) {
      envPfad = pfadTextPruefen(a.envDateiRoh, "--env-datei");
      if (ueberlappen(envPfad, daten) || ueberlappen(envPfad, zustand)) {
        throw new CliFehler("--env-datei darf nicht in --daten oder --zustand liegen.", 2);
      }
      envOriginalBuf = await dateiLesenOhneSymlink(envPfad);
      if (envOriginalBuf === null) throw new CliFehler("--env-datei existiert nicht.", 2);
    }

    const backupVorbereitung = await backupDirVorbereiten(a.backupDirRoh, daten, zustand, envPfad);
    const backupDir = backupVorbereitung.absolut;

    await prozesssperrePruefen(daten);
    const sperre = await ablageBelegen(daten, { wartenMs: 0 });
    if (!sperre.ok) {
      throw new CliFehler("Ablage ist aktuell belegt (Prozesssperre). Server zuerst stoppen.", 75);
    }

    const jetztIso = new Date().toISOString();
    const stempel = utcStempel(jetztIso);
    const laufId = randomBytes(4).toString("hex");
    const datenStaging = `${daten}.staging-${stempel}-${laufId}`;
    const zustandStaging = `${zustand}.staging-${stempel}-${laufId}`;
    const datenVor = `${daten}.vor-rotation-${stempel}`;
    const zustandVor = `${zustand}.vor-rotation-${stempel}`;
    const laufNonce = randomBytes(32);
    const ausschlussDaten = new Set([SPERRDATEI]);
    let datenGetauscht = false;
    let zustandGetauscht = false;
    let envGetauscht = false;
    let backupAngelegt = false;
    /** @type {any} */
    let manifest = null;

    try {
      // Preflight mit ALT
      const preflightAlt = await bestandPruefen({
        daten,
        zustand,
        pruefPfeffer: altPfeffer,
        env,
        migrationsModus: a.migrationsModus,
        ausschliessenDaten: ausschlussDaten,
      });

      // Idempotenz-Schutz: bereits erfolgreich auf NEU rotiert? (0 Schreibzugriffe!)
      if (!preflightAlt.ok) {
        const pruefungNeu = await bestandPruefen({
          daten,
          zustand,
          pruefPfeffer: neuPfeffer,
          env,
          migrationsModus: a.migrationsModus,
          ausschliessenDaten: ausschlussDaten,
        });
        if (pruefungNeu.ok && pruefungNeu.hatSignierteArtefakte) {
          const bericht = {
            fassung: FASSUNG,
            befehl: "ausfuehren",
            modus: a.migrationsModus,
            ok: true,
            exitCode: 0,
            bereitsRotiert: true,
            status: "bereits-rotiert",
            pfefferAltPruefwert: pfefferPruefwert(altPfeffer),
            pfefferNeuPruefwert: pfefferPruefwert(neuPfeffer),
          };
          return { ok: true, code: 0, bericht, text: a.json ? `${JSON.stringify(bericht, null, 2)}\n` : textBerichtErzeugen(bericht) };
        }
        const bericht = {
          fassung: FASSUNG,
          befehl: "ausfuehren",
          modus: a.migrationsModus,
          ok: false,
          exitCode: preflightAlt.exitCode,
          trockenAbdruck: preflightAlt.trockenAbdruck,
          kategorien: preflightAlt.kategorien,
          befunde: preflightAlt.befunde,
          hinweise: preflightAlt.hinweise,
        };
        return {
          ok: false,
          code: preflightAlt.exitCode,
          bericht,
          text: a.json ? `${JSON.stringify(bericht, null, 2)}\n` : textBerichtErzeugen(bericht),
        };
      }

      if (a.trockenAbdruckErwartet && preflightAlt.trockenAbdruck !== a.trockenAbdruckErwartet) {
        throw new CliFehler("Trocken-Abdruck weicht vom aktuellen Bestand ab — Abbruch ohne Änderungen.", 1);
      }
      if (envPfad && envOriginalBuf) {
        envNeuBuf = envPfefferErsetzen(envOriginalBuf, altPfeffer, neuPfeffer);
      }

      // Backup-Verzeichnis muss für eine frische Rotation leer sein
      if (backupVorbereitung.existiert) {
        const inhalt = await readdir(backupDir);
        if (inhalt.length > 0) {
          throw new CliFehler("--backup-dir ist nicht leer — bestehende Sicherung wird nicht überschrieben.", 2);
        }
        await chmod(backupDir, 0o700);
      } else {
        await mkdir(backupDir, { recursive: true, mode: 0o700 });
        await chmod(backupDir, 0o700);
      }

      // Phase 1: Vollständiges Backup in backupDir
      await verzeichnisKopieren(daten, path.join(backupDir, "daten"), { ausschliessen: ausschlussDaten });
      await verzeichnisKopieren(zustand, path.join(backupDir, "zustand"));
      if (envOriginalBuf) {
        await dateiAtomarSchreiben(path.join(backupDir, ENV_BACKUP_DATEI), envOriginalBuf, 0o600);
      }
      backupAngelegt = true;

      // Phase 2: Staging-Kopien auf demselben Dateisystem (atomares rename)
      await verzeichnisKopieren(daten, datenStaging, { ausschliessen: ausschlussDaten });
      await verzeichnisKopieren(zustand, zustandStaging);

      // Phase 3 & 4: Re-Keying ausschließlich im Staging
      const { zaehler, kapselFingerabdruecke } = await stagingReKeyen({
        stagingDaten: datenStaging,
        stagingZustand: zustandStaging,
        altPfeffer,
        neuPfeffer,
        migrationsModus: a.migrationsModus,
        jetztIso,
        codeZuordnung: intern?.codeZuordnung,
        laufNonce,
      });

      if (intern?.onStage) await intern.onStage("nach-rekeying");

      // Backup-Manifest + SHA256SUMS + Journal (STAGING)
      manifest = await manifestUndSummenSchreiben(backupDir, {
        aktenzeichen: a.aktenzeichen,
        erstelltAm: jetztIso,
        modus: a.migrationsModus,
        datenPfad: daten,
        zustandPfad: zustand,
        envPfad,
        hatEnvBackup: envOriginalBuf !== null,
        pfefferAltPruefwert: pfefferPruefwert(altPfeffer),
        pfefferNeuPruefwert: pfefferPruefwert(neuPfeffer),
        trockenAbdruck: preflightAlt.trockenAbdruck,
        zaehler,
      });
      await journalSchreiben(backupDir, {
        format: FASSUNG,
        modus: a.migrationsModus,
        status: "STAGING",
        zeit: jetztIso,
        aktenzeichen: a.aktenzeichen,
        pfefferAltPruefwert: manifest.pfefferAltPruefwert,
        pfefferNeuPruefwert: manifest.pfefferNeuPruefwert,
        trockenAbdruck: manifest.trockenAbdruck,
      });

      // Phase 5: Vollständige Staging-Gegenprobe mit NEU (0 Toleranz!)
      const stagingStore = storeZugriff(datenStaging, "centric");
      await kapselnFingerabdrueckePruefen(stagingStore, neuPfeffer, kapselFingerabdruecke, laufNonce);
      const gegenprobe = await bestandPruefen({
        daten: datenStaging,
        zustand: zustandStaging,
        pruefPfeffer: neuPfeffer,
        env,
        migrationsModus: a.migrationsModus,
      });
      if (!gegenprobe.ok) {
        throw new CliFehler("Staging-Gegenprobe mit CENTRIC_PFEFFER_NEU fehlgeschlagen — Produktivstand bleibt unangetastet.", gegenprobe.exitCode === 3 ? 3 : 1);
      }
      if (await dateiLesenOhneSymlink(path.join(zustandStaging, ANNAHME_ANKER_DATEI)) !== null) {
        const vaCheck = await annahmeAnkerSelbstpruefungMitStand({
          zustandVerz: zustandStaging,
          pfeffer: neuPfeffer,
          erwarteDatei: true,
          store: stagingStore,
        });
        if (!vaCheck.selbstpruefung.ok) {
          throw new CliFehler("Staging-Gegenprobe des Vertragsannahme-Ankers fehlgeschlagen.", 3);
        }
      }
      if (intern?.onStage) await intern.onStage("nach-gegenprobe");

      // Sperrdatei in Staging übernehmen, damit kein paralleler Start während des Tauschs gelingt
      const sperrInhalt = await dateiLesenOhneSymlink(path.join(daten, SPERRDATEI));
      if (sperrInhalt) {
        await dateiAtomarSchreiben(path.join(datenStaging, SPERRDATEI), sperrInhalt, 0o600);
      }

      // Phase 6: Atomarer Verzeichnis-Tausch & Journal
      await rename(daten, datenVor);
      await rename(datenStaging, daten);
      await verzeichnisSync(path.dirname(daten));
      datenGetauscht = true;
      await journalSchreiben(backupDir, {
        format: FASSUNG,
        status: "TAUSCH_DATEN",
        zeit: new Date().toISOString(),
        aktenzeichen: a.aktenzeichen,
        datenVor: path.basename(datenVor),
      });
      if (intern?.onStage) await intern.onStage("nach-tausch-daten");

      await rename(zustand, zustandVor);
      await rename(zustandStaging, zustand);
      await verzeichnisSync(path.dirname(zustand));
      zustandGetauscht = true;
      await journalSchreiben(backupDir, {
        format: FASSUNG,
        status: "TAUSCH_ZUSTAND",
        zeit: new Date().toISOString(),
        aktenzeichen: a.aktenzeichen,
        datenVor: path.basename(datenVor),
        zustandVor: path.basename(zustandVor),
      });
      if (intern?.onStage) await intern.onStage("nach-tausch-zustand");

      if (envPfad && envNeuBuf) {
        await dateiAtomarSchreiben(envPfad, envNeuBuf, 0o600);
        envGetauscht = true;
        await journalSchreiben(backupDir, {
          format: FASSUNG,
          status: "TAUSCH_ENV",
          zeit: new Date().toISOString(),
          aktenzeichen: a.aktenzeichen,
        });
      }
      if (intern?.onStage) await intern.onStage("vor-commit");

      // Abschließende Live-Prüfung auf den Zielpfaden
      const finalCheck = await bestandPruefen({
        daten,
        zustand,
        pruefPfeffer: neuPfeffer,
        env,
        migrationsModus: a.migrationsModus,
        ausschliessenDaten: ausschlussDaten,
      });
      if (!finalCheck.ok) {
        throw new CliFehler("Abschlussprüfung auf den Zielpfaden mit NEU fehlgeschlagen.", finalCheck.exitCode === 3 ? 3 : 1);
      }

      // Erfolgreicher Commit: Sperrdatei aus altem Verzeichnis entfernen & Journal abschließen
      await unlink(path.join(datenVor, SPERRDATEI)).catch(() => {});
      await journalSchreiben(backupDir, {
        format: FASSUNG,
        modus: a.migrationsModus,
        status: "COMMIT",
        zeit: new Date().toISOString(),
        aktenzeichen: a.aktenzeichen,
        pfefferAltPruefwert: manifest.pfefferAltPruefwert,
        pfefferNeuPruefwert: manifest.pfefferNeuPruefwert,
        trockenAbdruck: manifest.trockenAbdruck,
        datenVor: path.basename(datenVor),
        zustandVor: path.basename(zustandVor),
      });

      const bericht = {
        fassung: FASSUNG,
        befehl: "ausfuehren",
        modus: a.migrationsModus,
        ok: true,
        exitCode: 0,
        status: "COMMIT",
        bereitsRotiert: false,
        aktenzeichen: a.aktenzeichen,
        backupDir,
        pfefferAltPruefwert: manifest.pfefferAltPruefwert,
        pfefferNeuPruefwert: manifest.pfefferNeuPruefwert,
        trockenAbdruck: manifest.trockenAbdruck,
        zaehler,
        externeNacharbeiten: manifest.externeNacharbeiten,
      };
      return { ok: true, code: 0, bericht, text: a.json ? `${JSON.stringify(bericht, null, 2)}\n` : textBerichtErzeugen(bericht) };
    } catch (e) {
      // Automatischer Rollback bei Fehlern ab TAUSCH_DATEN
      let rollbackFehler = false;
      if (envGetauscht && envPfad && envOriginalBuf) {
        try {
          await dateiAtomarSchreiben(envPfad, envOriginalBuf, 0o600);
        } catch {
          rollbackFehler = true;
        }
      }
      if (zustandGetauscht) {
        try {
          await rename(zustand, `${zustand}.fehlgeschlagen-${stempel}`);
          await rename(zustandVor, zustand);
          await verzeichnisSync(path.dirname(zustand));
        } catch {
          rollbackFehler = true;
        }
      }
      if (datenGetauscht) {
        try {
          await rename(daten, `${daten}.fehlgeschlagen-${stempel}`);
          await rename(datenVor, daten);
          await verzeichnisSync(path.dirname(daten));
        } catch {
          rollbackFehler = true;
        }
      }
      await rm(datenStaging, { recursive: true, force: true }).catch(() => {});
      await rm(zustandStaging, { recursive: true, force: true }).catch(() => {});

      if (backupAngelegt && (datenGetauscht || zustandGetauscht || envGetauscht)) {
        await journalSchreiben(backupDir, {
          format: FASSUNG,
          status: rollbackFehler ? "ROLLBACK_FEHLER" : "ROLLBACK",
          zeit: new Date().toISOString(),
          aktenzeichen: a.aktenzeichen,
          grund: e instanceof CliFehler ? e.message : "Rotationsfehler",
        }).catch(() => {});
      }
      if (rollbackFehler) {
        throw new CliFehler("Automatischer Rollback unvollständig — sofortige Prüfung anhand ROTATION-JOURNAL.json erforderlich.", 4);
      }
      throw e;
    } finally {
      laufNonce.fill(0);
      await sperre.freigeben().catch(() => {});
    }
  } catch (e) {
    const code = e instanceof CliFehler ? e.code : 1;
    const fehlerText = e instanceof CliFehler
      ? e.message
      : `Interner Prüffehler (${/** @type {any} */ (e)?.code || /** @type {any} */ (e)?.name || "Fehler"}).`;
    if (jsonAusgabe) {
      const bericht = { fassung: FASSUNG, ok: false, exitCode: code, fehler: fehlerText };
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
