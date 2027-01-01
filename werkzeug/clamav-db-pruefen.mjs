#!/usr/bin/env node
/* ==========================================================================
   CLAMAV-SIGNATURDATENBANK-PRÜFER (55-F7B / 58, L-06 / O-3)
   Zero-Dependency Node-ESM-Modul & CLI (ohne Host-`sigtool`, ohne `sudo`)

   Prüft fail-closed ein Verzeichnis mit Offline-ClamAV-Signaturdatenbanken
   vor der atomaren Bereitstellung nach `deploy/clamav-db` (`:ro`-Mount für
   `centric-dok-clamav`):
     1. Alle 3 Pflichtfamilien (`main`, `daily`, `bytecode`) müssen jeweils
        genau 1x als reguläre Datei (`.cvd` XOR `.cld`, keine Symlinks)
        vorliegen.
     2. Deterministische Prüfung des 512-Byte-`ClamAV-VDB:`-Headers:
        9 Doppelpunkt-getrennte Felder
          `ClamAV-VDB:<build_time>:<version>:<sigs>:<fl>:<md5>:<dsig>:<builder>:<stime>`
        inkl. ASCII-Druckzeichen, Leerzeichen-Padding auf 512 Bytes,
        Konsistenz `<build_time>` ↔ `<stime>` (`|Δ| <= 60 s`), Zukunftssperre
        und `daily`-Frische (`<= 7` Tage Standard, Warnung ab `> 4` Tagen)
        ausschließlich anhand von `<stime>` (unabhängig von manipulierbarer
        Datei-`mtime`).
     3. Streaming-Prüfung des Archiv-Payloads ab Byte-Offset `512`:
        - bei `.cvd`: `gzip`-Magic (`1f 8b` an Offset `512`), vorhandenes
          `<dsig>`, exakte MD5-Prüfsumme über `bytes[512..EOF]` gegen das
          Header-MD5-Feld sowie Streaming-Test-Entpackung (`zlib.Gunzip`)
          und 512-Byte-TAR-Header-/Prüfsummen-/Pfadvalidierung im Speicher
          (ohne Platten-Schreibzugriff, mit Dekompressionslimit).
        - bei `.cld`: Streaming-TAR-Validierung (direkt bzw. via `Gunzip`,
          falls lokal komprimiert).
     4. Optional (`--container-image <bild@sha256:64hex>`): luftisolierte
        Ladeprobe per `docker run --rm --network=none --read-only
        --cap-drop=ALL` (`clamscan --version -d /var/lib/clamav`) ohne
        Host-Installation und ohne `sudo`.

   Aufruf:
     node werkzeug/clamav-db-pruefen.mjs [--verzeichnis <pfad>]
       [--max-alter-tage <tage>] [--warn-alter-tage <tage>]
       [--jetzt <iso|epoch-sek>] [--container-image <bild@sha256:...>] [--json]

   Exit-Codes:
     0  alle 3 Pflichtdatenbanken gültig und frisch (PASS)
     1  mindestens eine Sicherheits-/Integritäts-/Frischeprüfung verletzt
     2  ungültiger CLI-Aufruf / ungültige Parameter
   ========================================================================== */

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, open } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createGunzip } from "node:zlib";

export const PFLICHT_DATENBANKEN = Object.freeze(["main", "daily", "bytecode"]);
export const CVD_HEADER_BYTES = 512;
export const STANDARD_VERZEICHNIS = "deploy/clamav-db";
export const STANDARD_MAX_ALTER_TAGE = 7;
export const STANDARD_WARN_ALTER_TAGE = 4;
export const STANDARD_MAX_BUILD_DRIFT_SEK = 60;
export const STANDARD_MAX_ZUKUNFT_SEK = 0;
export const STANDARD_MAX_DATEI_BYTES = 1024 * 1024 * 1024; // 1 GiB komprimiert/lokal
export const STANDARD_MAX_ENTPACKT_BYTES = 2 * 1024 * 1024 * 1024; // 2 GiB entpackt
export const STANDARD_MAX_TAR_EINTRAEGE = 4096;
export const STANDARD_CONTAINER_TIMEOUT_MS = 60_000;

export const CLAMAV_DB_CODES = Object.freeze({
  VERZEICHNIS_FEHLT: "VERZEICHNIS_FEHLT",
  VERZEICHNIS_SYMLINK: "VERZEICHNIS_SYMLINK",
  KEIN_VERZEICHNIS: "KEIN_VERZEICHNIS",
  DB_FEHLT: "DB_FEHLT",
  DB_DOPPELT: "DB_DOPPELT",
  SYMLINK_VERBOTEN: "SYMLINK_VERBOTEN",
  KEINE_REGULAERE_DATEI: "KEINE_REGULAERE_DATEI",
  DATEI_NICHT_LESBAR: "DATEI_NICHT_LESBAR",
  DATEI_ZU_KLEIN: "DATEI_ZU_KLEIN",
  DATEI_ZU_GROSS: "DATEI_ZU_GROSS",
  HEADER_GROESSE_UNGUELTIG: "HEADER_GROESSE_UNGUELTIG",
  HEADER_NICHT_ASCII: "HEADER_NICHT_ASCII",
  HEADER_PRAEFIX_UNGUELTIG: "HEADER_PRAEFIX_UNGUELTIG",
  HEADER_PADDING_FEHLT: "HEADER_PADDING_FEHLT",
  HEADER_FELDER_ANZAHL: "HEADER_FELDER_ANZAHL",
  HEADER_BUILD_TIME_UNGUELTIG: "HEADER_BUILD_TIME_UNGUELTIG",
  HEADER_VERSION_UNGUELTIG: "HEADER_VERSION_UNGUELTIG",
  HEADER_SIGNATUREN_UNGUELTIG: "HEADER_SIGNATUREN_UNGUELTIG",
  HEADER_FLEVEL_UNGUELTIG: "HEADER_FLEVEL_UNGUELTIG",
  HEADER_MD5_UNGUELTIG: "HEADER_MD5_UNGUELTIG",
  CVD_DSIG_FEHLT: "CVD_DSIG_FEHLT",
  HEADER_DSIG_UNGUELTIG: "HEADER_DSIG_UNGUELTIG",
  HEADER_BUILDER_UNGUELTIG: "HEADER_BUILDER_UNGUELTIG",
  HEADER_STIME_UNGUELTIG: "HEADER_STIME_UNGUELTIG",
  HEADER_ZEIT_INKONSISTENT: "HEADER_ZEIT_INKONSISTENT",
  ZEITSTEMPEL_IN_ZUKUNFT: "ZEITSTEMPEL_IN_ZUKUNFT",
  DAILY_VERALTET: "DAILY_VERALTET",
  DAILY_ALTER_WARNUNG: "DAILY_ALTER_WARNUNG",
  CVD_KEIN_GZIP: "CVD_KEIN_GZIP",
  CVD_MD5_ABWEICHUNG: "CVD_MD5_ABWEICHUNG",
  CVD_GZIP_BESCHAEDIGT: "CVD_GZIP_BESCHAEDIGT",
  CLD_GZIP_BESCHAEDIGT: "CLD_GZIP_BESCHAEDIGT",
  ENTPACK_LIMIT_UEBERSCHRITTEN: "ENTPACK_LIMIT_UEBERSCHRITTEN",
  TAR_BLOCKGROESSE_UNGUELTIG: "TAR_BLOCKGROESSE_UNGUELTIG",
  TAR_HEADER_UNGUELTIG: "TAR_HEADER_UNGUELTIG",
  TAR_PFAD_UNSICHER: "TAR_PFAD_UNSICHER",
  TAR_EINTRAGSTYP_UNSICHER: "TAR_EINTRAGSTYP_UNSICHER",
  TAR_ZU_VIELE_EINTRAEGE: "TAR_ZU_VIELE_EINTRAEGE",
  TAR_NACH_EOF_DATEN: "TAR_NACH_EOF_DATEN",
  TAR_ABGESCHNITTEN: "TAR_ABGESCHNITTEN",
  TAR_LEER: "TAR_LEER",
  CONTAINER_IMAGE_UNGEPINNT: "CONTAINER_IMAGE_UNGEPINNT",
  CONTAINER_PRUEFUNG_FEHLGESCHLAGEN: "CONTAINER_PRUEFUNG_FEHLGESCHLAGEN",
  ARGUMENT_UNGUELTIG: "ARGUMENT_UNGUELTIG",
});

const MONATE = Object.freeze({
  Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
  Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11,
});

const BUILD_TIME_MUSTER =
  /^(0?[1-9]|[12]\d|3[01])\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{4})\s+([01]\d|2[0-3])-([0-5]\d)\s+(?:([+-])([01]\d|2[0-3])([0-5]\d)|(UTC|GMT))$/;

const CONTAINER_DIGEST_MUSTER = /^[a-z0-9._/-]+(?::[a-z0-9._-]+)?@sha256:[0-9a-f]{64}$/i;

/**
 * Parst das ClamAV-Header-Zeitformat (`"%d %b %Y %H-%M %z"`, z. B. `"28 Dec 2026 09-24 -0500"`).
 * ClamAV verwendet im Header `-` statt `:` zwischen Stunde und Minute, weil `:` Feldtrenner ist.
 */
export function parseClamAvBuildTime(rohtext) {
  if (typeof rohtext !== "string") {
    return {
      ok: false,
      code: CLAMAV_DB_CODES.HEADER_BUILD_TIME_UNGUELTIG,
      meldung: "Build-Time im VDB-Header fehlt oder ist kein Text.",
    };
  }
  const bereinigt = rohtext.trim();
  const m = BUILD_TIME_MUSTER.exec(bereinigt);
  if (!m) {
    return {
      ok: false,
      code: CLAMAV_DB_CODES.HEADER_BUILD_TIME_UNGUELTIG,
      meldung: `Ungültiges ClamAV-Build-Time-Format: "${bereinigt}".`,
    };
  }
  const tag = Number(m[1]);
  const monatIdx = MONATE[m[2]];
  const jahr = Number(m[3]);
  const stunde = Number(m[4]);
  const minute = Number(m[5]);

  const kalenderProbe = new Date(Date.UTC(jahr, monatIdx, tag, stunde, minute, 0));
  if (
    kalenderProbe.getUTCFullYear() !== jahr ||
    kalenderProbe.getUTCMonth() !== monatIdx ||
    kalenderProbe.getUTCDate() !== tag
  ) {
    return {
      ok: false,
      code: CLAMAV_DB_CODES.HEADER_BUILD_TIME_UNGUELTIG,
      meldung: `Unmögliches Kalenderdatum in Build-Time: "${bereinigt}".`,
    };
  }

  let offsetMinuten = 0;
  if (m[6]) {
    const vorzeichen = m[6] === "-" ? -1 : 1;
    offsetMinuten = vorzeichen * (Number(m[7]) * 60 + Number(m[8]));
  }
  const utcMs = kalenderProbe.getTime() - offsetMinuten * 60_000;
  return {
    ok: true,
    buildTime: bereinigt,
    epoch: Math.floor(utcMs / 1000),
  };
}

/**
 * Prüft und parst den 512-Byte-`ClamAV-VDB:`-Kopf einer `.cvd`- oder `.cld`-Datei.
 */
export function parseClamAvVdbHeader(kopfBytes, optionen = {}) {
  const format = optionen.format === "cld" ? "cld" : "cvd";
  const maxBuildDriftSek = Number.isFinite(optionen.maxBuildDriftSek) && optionen.maxBuildDriftSek >= 0
    ? optionen.maxBuildDriftSek
    : STANDARD_MAX_BUILD_DRIFT_SEK;

  if (!Buffer.isBuffer(kopfBytes) && !(kopfBytes instanceof Uint8Array)) {
    return {
      ok: false,
      code: CLAMAV_DB_CODES.HEADER_GROESSE_UNGUELTIG,
      meldung: "VDB-Header muss als Byte-Puffer übergeben werden.",
    };
  }
  if (kopfBytes.length !== CVD_HEADER_BYTES) {
    return {
      ok: false,
      code: CLAMAV_DB_CODES.HEADER_GROESSE_UNGUELTIG,
      meldung: `VDB-Header muss exakt ${CVD_HEADER_BYTES} Bytes lang sein (erhalten: ${kopfBytes.length}).`,
    };
  }

  for (let i = 0; i < CVD_HEADER_BYTES; i += 1) {
    const b = kopfBytes[i];
    if (b < 0x20 || b > 0x7e) {
      return {
        ok: false,
        code: CLAMAV_DB_CODES.HEADER_NICHT_ASCII,
        meldung: `Nicht druckbares ASCII-Byte (0x${b.toString(16).padStart(2, "0")}) an Header-Offset ${i}.`,
      };
    }
  }

  const praefix = Buffer.from(kopfBytes.subarray(0, 11)).toString("ascii");
  if (praefix !== "ClamAV-VDB:") {
    return {
      ok: false,
      code: CLAMAV_DB_CODES.HEADER_PRAEFIX_UNGUELTIG,
      meldung: "Datei beginnt nicht mit dem Pflicht-Präfix 'ClamAV-VDB:'.",
    };
  }

  if (kopfBytes[CVD_HEADER_BYTES - 1] !== 0x20) {
    return {
      ok: false,
      code: CLAMAV_DB_CODES.HEADER_PADDING_FEHLT,
      meldung: "VDB-Header besitzt kein abschließendes Leerzeichen-Padding an Byte 511.",
    };
  }

  let ende = CVD_HEADER_BYTES;
  while (ende > 0 && kopfBytes[ende - 1] === 0x20) {
    ende -= 1;
  }
  const kopfText = Buffer.from(kopfBytes.subarray(0, ende)).toString("ascii");
  const felder = kopfText.split(":");
  if (felder.length !== 9) {
    return {
      ok: false,
      code: CLAMAV_DB_CODES.HEADER_FELDER_ANZAHL,
      meldung: `VDB-Header muss exakt 9 Doppelpunkt-Felder enthalten (gefunden: ${felder.length}).`,
    };
  }

  const [
    magicFeld,
    buildTimeRoh,
    versionRoh,
    sigsRoh,
    fLevelRoh,
    md5Roh,
    dsigRoh,
    builderRoh,
    stimeRoh,
  ] = felder;

  if (magicFeld !== "ClamAV-VDB") {
    return {
      ok: false,
      code: CLAMAV_DB_CODES.HEADER_PRAEFIX_UNGUELTIG,
      meldung: "Erstes VDB-Header-Feld ist nicht 'ClamAV-VDB'.",
    };
  }

  const buildParsed = parseClamAvBuildTime(buildTimeRoh);
  if (!buildParsed.ok) return buildParsed;

  if (!/^[1-9]\d{0,9}$/.test(versionRoh)) {
    return {
      ok: false,
      code: CLAMAV_DB_CODES.HEADER_VERSION_UNGUELTIG,
      meldung: `Ungültige Datenbank-Version im VDB-Header: "${versionRoh}".`,
    };
  }
  const version = Number(versionRoh);

  if (!/^[1-9]\d{0,11}$/.test(sigsRoh)) {
    return {
      ok: false,
      code: CLAMAV_DB_CODES.HEADER_SIGNATUREN_UNGUELTIG,
      meldung: `Ungültige Signaturanzahl im VDB-Header: "${sigsRoh}".`,
    };
  }
  const signatures = Number(sigsRoh);

  if (!/^[1-9]\d{0,5}$/.test(fLevelRoh)) {
    return {
      ok: false,
      code: CLAMAV_DB_CODES.HEADER_FLEVEL_UNGUELTIG,
      meldung: `Ungültiges Functionality-Level (fl) im VDB-Header: "${fLevelRoh}".`,
    };
  }
  const fLevel = Number(fLevelRoh);

  if (!/^[0-9a-f]{32}$/.test(md5Roh)) {
    return {
      ok: false,
      code: CLAMAV_DB_CODES.HEADER_MD5_UNGUELTIG,
      meldung: "MD5-Feld im VDB-Header muss aus exakt 32 hexadezimalen Kleinbuchstaben bestehen.",
    };
  }

  if (format === "cvd" && dsigRoh.length === 0) {
    return {
      ok: false,
      code: CLAMAV_DB_CODES.CVD_DSIG_FEHLT,
      meldung: "Digitale Signatur (<dsig>) fehlt im .cvd-Header.",
    };
  }
  if (dsigRoh.length > 0 && !/^[A-Za-z0-9+/=_-]+$/.test(dsigRoh)) {
    return {
      ok: false,
      code: CLAMAV_DB_CODES.HEADER_DSIG_UNGUELTIG,
      meldung: "Digitale Signatur (<dsig>) enthält unzulässige Zeichen.",
    };
  }

  if (!/^[A-Za-z0-9._-]{1,128}$/.test(builderRoh)) {
    return {
      ok: false,
      code: CLAMAV_DB_CODES.HEADER_BUILDER_UNGUELTIG,
      meldung: `Ungültiges Builder-Feld im VDB-Header: "${builderRoh}".`,
    };
  }

  if (!/^[1-9]\d{8,11}$/.test(stimeRoh)) {
    return {
      ok: false,
      code: CLAMAV_DB_CODES.HEADER_STIME_UNGUELTIG,
      meldung: `Ungültiger <stime>-Epoch-Wert im VDB-Header: "${stimeRoh}".`,
    };
  }
  const stime = Number(stimeRoh);
  if (!Number.isSafeInteger(stime) || stime < 1_000_000_000) {
    return {
      ok: false,
      code: CLAMAV_DB_CODES.HEADER_STIME_UNGUELTIG,
      meldung: `Unplausibler <stime>-Epoch-Wert im VDB-Header: ${stimeRoh}.`,
    };
  }

  const driftSekunden = Math.abs(stime - buildParsed.epoch);
  if (driftSekunden > maxBuildDriftSek) {
    return {
      ok: false,
      code: CLAMAV_DB_CODES.HEADER_ZEIT_INKONSISTENT,
      meldung: `Abweichung zwischen <build_time> (${buildParsed.epoch}) und <stime> (${stime}) beträgt ${driftSekunden}s (> ${maxBuildDriftSek}s).`,
    };
  }

  return {
    ok: true,
    kopf: {
      buildTime: buildParsed.buildTime,
      buildEpoch: buildParsed.epoch,
      version,
      signatures,
      fLevel,
      md5: md5Roh,
      dsigVorhanden: dsigRoh.length > 0,
      dsigLaenge: dsigRoh.length,
      builder: builderRoh,
      stime,
      driftSekunden,
      paddingBytes: CVD_HEADER_BYTES - ende,
    },
  };
}

function istNullBlock(block) {
  for (let i = 0; i < block.length; i += 1) {
    if (block[i] !== 0) return false;
  }
  return true;
}

function leseTarTextFeld(block, start, laenge) {
  let ende = start;
  const max = start + laenge;
  while (ende < max && block[ende] !== 0) {
    ende += 1;
  }
  return Buffer.from(block.subarray(start, ende)).toString("ascii");
}

function istPfadSicher(pfadText) {
  if (!pfadText || pfadText.startsWith("/") || pfadText.includes("\\") || pfadText.includes("\0")) {
    return false;
  }
  for (let i = 0; i < pfadText.length; i += 1) {
    const code = pfadText.charCodeAt(i);
    if (code < 0x20 || code > 0x7e) return false;
  }
  const segmente = pfadText.split("/");
  return !segmente.some((seg) => seg === "..");
}

/**
 * Erzeugt einen zustandsbehafteten 512-Byte-TAR-Stream-Prüfer im Speicher (O(1) RAM).
 */
export function erzeugeTarStreamPruefer(optionen = {}) {
  const maxEntpacktBytes = Number.isFinite(optionen.maxEntpacktBytes) && optionen.maxEntpacktBytes > 0
    ? optionen.maxEntpacktBytes
    : STANDARD_MAX_ENTPACKT_BYTES;
  const maxEintraege = Number.isFinite(optionen.maxEintraege) && optionen.maxEintraege > 0
    ? optionen.maxEintraege
    : STANDARD_MAX_TAR_EINTRAEGE;

  let ueberhang = Buffer.alloc(0);
  let restDatenBloecke = 0;
  let eofNullBlockGesehen = false;
  let gesamtHeader = 0;
  let dateiEintraege = 0;
  const eintraegeVorschau = [];
  let fehler = null;

  function setzeFehler(code, meldung) {
    if (!fehler) fehler = { ok: false, code, meldung };
    return fehler;
  }

  function verarbeiteHeaderBlock(block) {
    if (istNullBlock(block)) {
      eofNullBlockGesehen = true;
      return;
    }
    if (eofNullBlockGesehen) {
      setzeFehler(
        CLAMAV_DB_CODES.TAR_NACH_EOF_DATEN,
        "TAR-Stream enthält Nicht-Null-Blöcke nach einem Archivende-Nullblock.",
      );
      return;
    }

    gesamtHeader += 1;
    if (gesamtHeader > maxEintraege) {
      setzeFehler(
        CLAMAV_DB_CODES.TAR_ZU_VIELE_EINTRAEGE,
        `TAR-Archiv überschreitet die maximale Eintragsanzahl (${maxEintraege}).`,
      );
      return;
    }

    const pruefFeld = leseTarTextFeld(block, 148, 8).trim();
    if (!/^[0-7]{1,8}$/.test(pruefFeld)) {
      setzeFehler(
        CLAMAV_DB_CODES.TAR_HEADER_UNGUELTIG,
        "TAR-Header besitzt kein gültiges oktales Prüfsummenfeld.",
      );
      return;
    }
    const erwarteteSumme = Number.parseInt(pruefFeld, 8);
    let unsignedSumme = 0;
    let signedSumme = 0;
    for (let i = 0; i < 512; i += 1) {
      const b = i >= 148 && i < 156 ? 0x20 : block[i];
      unsignedSumme += b;
      signedSumme += b > 127 ? b - 256 : b;
    }
    if (erwarteteSumme !== unsignedSumme && erwarteteSumme !== signedSumme) {
      setzeFehler(
        CLAMAV_DB_CODES.TAR_HEADER_UNGUELTIG,
        `TAR-Header-Prüfsumme ungültig (erwartet ${erwarteteSumme}, berechnet ${unsignedSumme}).`,
      );
      return;
    }

    const basisName = leseTarTextFeld(block, 0, 100);
    const ustarMagic = Buffer.from(block.subarray(257, 262)).toString("ascii");
    const praefixName = ustarMagic === "ustar" ? leseTarTextFeld(block, 345, 155) : "";
    const vollPfad = praefixName ? `${praefixName}/${basisName}` : basisName;

    if (!istPfadSicher(vollPfad)) {
      setzeFehler(
        CLAMAV_DB_CODES.TAR_PFAD_UNSICHER,
        `Unsicherer oder leerer TAR-Eintragspfad im Signaturarchiv: "${vollPfad}".`,
      );
      return;
    }

    const groesseFeld = leseTarTextFeld(block, 124, 12).trim();
    if (!/^[0-7]{1,12}$/.test(groesseFeld)) {
      setzeFehler(
        CLAMAV_DB_CODES.TAR_HEADER_UNGUELTIG,
        `Ungültiges oktales Größenfeld im TAR-Header für "${vollPfad}".`,
      );
      return;
    }
    const groesse = Number.parseInt(groesseFeld, 8);
    if (!Number.isSafeInteger(groesse) || groesse < 0) {
      setzeFehler(
        CLAMAV_DB_CODES.TAR_HEADER_UNGUELTIG,
        `Unplausible Eintragsgröße im TAR-Header für "${vollPfad}".`,
      );
      return;
    }
    if (groesse > maxEntpacktBytes) {
      setzeFehler(
        CLAMAV_DB_CODES.ENTPACK_LIMIT_UEBERSCHRITTEN,
        `TAR-Eintrag "${vollPfad}" (${groesse} Bytes) überschreitet das Entpacklimit (${maxEntpacktBytes} Bytes).`,
      );
      return;
    }

    const typByte = block[156];
    // Zulässig in ClamAV-VDB-TARs: reguläre Datei ('0'/0x30 oder '\0'/0x00), Verzeichnis ('5'/0x35),
    // PAX-Header ('x'/0x78, 'g'/0x67) oder GNU-LongName ('L'/0x4c). Links/Devices sind gesperrt.
    const istRegulaer = typByte === 0x00 || typByte === 0x30;
    const istMetadatenOderOrdner = typByte === 0x35 || typByte === 0x78 || typByte === 0x67 || typByte === 0x4c;
    if (!istRegulaer && !istMetadatenOderOrdner) {
      setzeFehler(
        CLAMAV_DB_CODES.TAR_EINTRAGSTYP_UNSICHER,
        `Unzulässiger TAR-Eintragstyp (0x${typByte.toString(16)}) für "${vollPfad}".`,
      );
      return;
    }
    if (istRegulaer) {
      dateiEintraege += 1;
      if (eintraegeVorschau.length < 16) eintraegeVorschau.push(vollPfad);
    }

    restDatenBloecke = Math.ceil(groesse / 512);
  }

  return {
    schreibe(chunk) {
      if (fehler) return fehler;
      if (!chunk || chunk.length === 0) return { ok: true };
      const quelle = ueberhang.length > 0 ? Buffer.concat([ueberhang, chunk]) : chunk;
      let offset = 0;
      while (offset + 512 <= quelle.length && !fehler) {
        if (restDatenBloecke > 0) {
          const verfuegbar = Math.floor((quelle.length - offset) / 512);
          const uebersprungen = Math.min(restDatenBloecke, verfuegbar);
          offset += uebersprungen * 512;
          restDatenBloecke -= uebersprungen;
        } else {
          verarbeiteHeaderBlock(quelle.subarray(offset, offset + 512));
          offset += 512;
        }
      }
      if (fehler) {
        ueberhang = Buffer.alloc(0);
        return fehler;
      }
      ueberhang = offset < quelle.length ? Buffer.from(quelle.subarray(offset)) : Buffer.alloc(0);
      return { ok: true };
    },
    abschliessen() {
      if (fehler) return fehler;
      if (ueberhang.length !== 0) {
        return setzeFehler(
          CLAMAV_DB_CODES.TAR_BLOCKGROESSE_UNGUELTIG,
          `TAR-Stream endet nicht auf einer 512-Byte-Blockgrenze (${ueberhang.length} Restbytes).`,
        );
      }
      if (restDatenBloecke > 0) {
        return setzeFehler(
          CLAMAV_DB_CODES.TAR_ABGESCHNITTEN,
          `TAR-Stream vorzeitig abgeschnitten (${restDatenBloecke} Datenblöcke fehlen).`,
        );
      }
      if (dateiEintraege < 1) {
        return setzeFehler(
          CLAMAV_DB_CODES.TAR_LEER,
          "TAR-Archiv enthält keine reguläre Signaturdatei.",
        );
      }
      return {
        ok: true,
        dateiEintraege,
        eintraegeVorschau,
      };
    },
  };
}

/**
 * Streamt `bytes[512..EOF]` einer `.cvd`- oder `.cld`-Datei:
 * berechnet MD5 über den Roh-Payload, entpackt (falls gzip) im Stream und prüft den TAR-Aufbau.
 */
async function pruefePayloadAbOffset512(dateiPfad, {
  format,
  erwartetMd5,
  istGzip,
  maxEntpacktBytes,
  maxTarEintraege,
}) {
  return new Promise((resolve) => {
    const md5Hash = createHash("md5");
    const tarPruefer = erzeugeTarStreamPruefer({
      maxEntpacktBytes,
      maxEintraege: maxTarEintraege,
    });
    const leseStream = createReadStream(dateiPfad, {
      start: CVD_HEADER_BYTES,
      highWaterMark: 64 * 1024,
    });
    const gunzip = istGzip ? createGunzip() : null;

    let erledigt = false;
    let rohPayloadBytes = 0;
    let entpacktBytes = 0;
    let archivFehler = null;
    let gunzipAktiv = Boolean(gunzip);
    let gunzipBeendet = !istGzip;
    let lesenBeendet = false;

    const abschluss = (ergebnis) => {
      if (erledigt) return;
      erledigt = true;
      leseStream.destroy();
      if (gunzip) gunzip.destroy();
      resolve(ergebnis);
    };

    const versucheRegulaeresEnde = () => {
      if (erledigt || !lesenBeendet || !gunzipBeendet) return;
      const berechnetMd5 = md5Hash.digest("hex");
      if (format === "cvd" && berechnetMd5 !== erwartetMd5) {
        abschluss({
          ok: false,
          code: CLAMAV_DB_CODES.CVD_MD5_ABWEICHUNG,
          meldung: `MD5-Prüfsumme über bytes[512..EOF] weicht vom VDB-Header ab (Header: ${erwartetMd5}, berechnet: ${berechnetMd5}).`,
          berechnetMd5,
        });
        return;
      }
      if (archivFehler) {
        abschluss({ ...archivFehler, berechnetMd5 });
        return;
      }
      const tarAbschluss = tarPruefer.abschliessen();
      if (!tarAbschluss.ok) {
        abschluss({ ...tarAbschluss, berechnetMd5 });
        return;
      }
      abschluss({
        ok: true,
        rohPayloadBytes,
        entpacktBytes,
        berechnetMd5,
        md5StimmtUeberein: berechnetMd5 === erwartetMd5,
        dateiEintraege: tarAbschluss.dateiEintraege,
        eintraegeVorschau: tarAbschluss.eintraegeVorschau,
      });
    };

    const verarbeiteEntpacktenChunk = (chunk) => {
      if (erledigt || archivFehler) return;
      entpacktBytes += chunk.length;
      if (entpacktBytes > maxEntpacktBytes) {
        // Bei Überschreitung des Dekompressionslimits sofort abbrechen (Zip-Bomb-Schutz).
        abschluss({
          ok: false,
          code: CLAMAV_DB_CODES.ENTPACK_LIMIT_UEBERSCHRITTEN,
          meldung: `Entpackter Archiv-Stream überschreitet das Sicherheitslimit von ${maxEntpacktBytes} Bytes.`,
        });
        return;
      }
      const r = tarPruefer.schreibe(chunk);
      if (!r.ok) {
        archivFehler = { ok: false, code: r.code, meldung: r.meldung };
        if (gunzip && gunzipAktiv) {
          gunzipAktiv = false;
          gunzipBeendet = true;
          gunzip.destroy();
          leseStream.resume();
          versucheRegulaeresEnde();
        }
      }
    };

    if (gunzip) {
      gunzip.on("data", verarbeiteEntpacktenChunk);
      gunzip.on("drain", () => {
        if (!erledigt) leseStream.resume();
      });
      gunzip.on("error", (err) => {
        if (!archivFehler) {
          archivFehler = {
            ok: false,
            code: format === "cvd"
              ? CLAMAV_DB_CODES.CVD_GZIP_BESCHAEDIGT
              : CLAMAV_DB_CODES.CLD_GZIP_BESCHAEDIGT,
            meldung: `Gzip-Dekomprimierung ab Offset 512 fehlgeschlagen: ${err && err.message ? err.message : "Stream ungültig"}.`,
          };
        }
        gunzipAktiv = false;
        gunzipBeendet = true;
        leseStream.resume();
        versucheRegulaeresEnde();
      });
      gunzip.on("end", () => {
        gunzipAktiv = false;
        gunzipBeendet = true;
        versucheRegulaeresEnde();
      });
      gunzip.on("close", () => {
        if (!gunzipBeendet) {
          gunzipAktiv = false;
          gunzipBeendet = true;
          versucheRegulaeresEnde();
        }
      });
    }

    leseStream.on("data", (chunk) => {
      if (erledigt) return;
      rohPayloadBytes += chunk.length;
      md5Hash.update(chunk);
      if (istGzip) {
        if (gunzipAktiv && gunzip) {
          const weiter = gunzip.write(chunk);
          if (!weiter && gunzipAktiv) leseStream.pause();
        }
      } else {
        verarbeiteEntpacktenChunk(chunk);
      }
    });

    leseStream.on("error", (err) => {
      abschluss({
        ok: false,
        code: CLAMAV_DB_CODES.DATEI_NICHT_LESBAR,
        meldung: `Lesefehler beim Prüfen von "${path.basename(dateiPfad)}": ${err && err.message ? err.message : "unbekannt"}.`,
      });
    });

    leseStream.on("end", () => {
      lesenBeendet = true;
      if (istGzip && gunzipAktiv && gunzip) {
        gunzip.end();
      } else {
        versucheRegulaeresEnde();
      }
    });
  });
}

function bestimmeJetztEpoch(jetzt) {
  if (jetzt === undefined || jetzt === null) {
    return Math.floor(Date.now() / 1000);
  }
  if (jetzt instanceof Date) {
    const ms = jetzt.getTime();
    if (!Number.isFinite(ms)) return null;
    return Math.floor(ms / 1000);
  }
  if (typeof jetzt === "number") {
    if (!Number.isFinite(jetzt) || jetzt <= 0) return null;
    return Math.floor(jetzt);
  }
  if (typeof jetzt === "string") {
    const t = jetzt.trim();
    if (/^\d{9,12}$/.test(t)) return Number(t);
    const ms = Date.parse(t);
    if (!Number.isFinite(ms)) return null;
    return Math.floor(ms / 1000);
  }
  return null;
}

/**
 * Prüft eine einzelne ClamAV-Datenbankdatei (`*.cvd` oder `*.cld`) fail-closed.
 */
export async function pruefeClamAvDatei(dateiPfad, optionen = {}) {
  const familie = typeof optionen.familie === "string"
    ? optionen.familie
    : path.basename(dateiPfad).replace(/\.(?:cvd|cld)$/i, "");
  const endung = path.extname(dateiPfad).toLowerCase();
  const format = endung === ".cld" ? "cld" : "cvd";

  const jetztEpoch = bestimmeJetztEpoch(optionen.jetzt);
  if (jetztEpoch === null) {
    return {
      ok: false,
      familie,
      format,
      code: CLAMAV_DB_CODES.ARGUMENT_UNGUELTIG,
      meldung: "Ungültiger Referenzzeitpunkt (jetzt).",
    };
  }

  const maxAlterTage = Number.isFinite(optionen.maxAlterTage) && optionen.maxAlterTage > 0
    ? optionen.maxAlterTage
    : STANDARD_MAX_ALTER_TAGE;
  const warnAlterTage = Number.isFinite(optionen.warnAlterTage) && optionen.warnAlterTage >= 0
    ? optionen.warnAlterTage
    : STANDARD_WARN_ALTER_TAGE;
  const maxZukunftSek = Number.isFinite(optionen.maxZukunftSek) && optionen.maxZukunftSek >= 0
    ? optionen.maxZukunftSek
    : STANDARD_MAX_ZUKUNFT_SEK;
  const maxDateiBytes = Number.isFinite(optionen.maxDateiBytes) && optionen.maxDateiBytes > CVD_HEADER_BYTES
    ? optionen.maxDateiBytes
    : STANDARD_MAX_DATEI_BYTES;
  const maxEntpacktBytes = Number.isFinite(optionen.maxEntpacktBytes) && optionen.maxEntpacktBytes > 0
    ? optionen.maxEntpacktBytes
    : STANDARD_MAX_ENTPACKT_BYTES;

  let st;
  try {
    st = await lstat(dateiPfad);
  } catch {
    return {
      ok: false,
      familie,
      format,
      code: CLAMAV_DB_CODES.DATEI_NICHT_LESBAR,
      meldung: `Signaturdatei nicht lesbar: ${path.basename(dateiPfad)}.`,
    };
  }

  if (st.isSymbolicLink()) {
    return {
      ok: false,
      familie,
      format,
      code: CLAMAV_DB_CODES.SYMLINK_VERBOTEN,
      meldung: `Symbolischer Link für Signaturdatei unzulässig: ${path.basename(dateiPfad)}.`,
    };
  }
  if (!st.isFile()) {
    return {
      ok: false,
      familie,
      format,
      code: CLAMAV_DB_CODES.KEINE_REGULAERE_DATEI,
      meldung: `Signaturpfad ist keine reguläre Datei: ${path.basename(dateiPfad)}.`,
    };
  }
  if (st.size <= CVD_HEADER_BYTES + 2) {
    return {
      ok: false,
      familie,
      format,
      code: CLAMAV_DB_CODES.DATEI_ZU_KLEIN,
      meldung: `Signaturdatei ${path.basename(dateiPfad)} ist zu klein (${st.size} Bytes <= ${CVD_HEADER_BYTES + 2} Bytes).`,
    };
  }
  if (st.size > maxDateiBytes) {
    return {
      ok: false,
      familie,
      format,
      code: CLAMAV_DB_CODES.DATEI_ZU_GROSS,
      meldung: `Signaturdatei ${path.basename(dateiPfad)} überschreitet das Dateigrößenlimit (${st.size} > ${maxDateiBytes} Bytes).`,
    };
  }

  const anfangPuffer = Buffer.alloc(CVD_HEADER_BYTES + 2);
  let fh;
  try {
    fh = await open(dateiPfad, "r");
    const gelesen = await fh.read(anfangPuffer, 0, anfangPuffer.length, 0);
    if (gelesen.bytesRead < anfangPuffer.length) {
      return {
        ok: false,
        familie,
        format,
        code: CLAMAV_DB_CODES.DATEI_ZU_KLEIN,
        meldung: `Signaturdatei ${path.basename(dateiPfad)} konnte nicht vollständig am Header gelesen werden.`,
      };
    }
  } catch {
    return {
      ok: false,
      familie,
      format,
      code: CLAMAV_DB_CODES.DATEI_NICHT_LESBAR,
      meldung: `Signaturdatei konnte nicht geöffnet werden: ${path.basename(dateiPfad)}.`,
    };
  } finally {
    if (fh) await fh.close().catch(() => {});
  }

  const kopfErgebnis = parseClamAvVdbHeader(anfangPuffer.subarray(0, CVD_HEADER_BYTES), {
    format,
    maxBuildDriftSek: optionen.maxBuildDriftSek,
  });
  if (!kopfErgebnis.ok) {
    return {
      ok: false,
      familie,
      format,
      code: kopfErgebnis.code,
      meldung: `${path.basename(dateiPfad)}: ${kopfErgebnis.meldung}`,
    };
  }

  const { kopf } = kopfErgebnis;
  const mtimeEpoch = Math.floor(st.mtimeMs / 1000);

  if (kopf.stime > jetztEpoch + maxZukunftSek) {
    return {
      ok: false,
      familie,
      format,
      code: CLAMAV_DB_CODES.ZEITSTEMPEL_IN_ZUKUNFT,
      meldung: `${path.basename(dateiPfad)}: <stime> (${kopf.stime}) liegt in der Zukunft (Referenz: ${jetztEpoch}).`,
      kopf,
    };
  }

  const alterSekunden = Math.max(0, jetztEpoch - kopf.stime);
  const alterTage = Number((alterSekunden / 86_400).toFixed(4));
  const warnungen = [];

  if (familie === "daily") {
    if (alterSekunden > maxAlterTage * 86_400) {
      return {
        ok: false,
        familie,
        format,
        code: CLAMAV_DB_CODES.DAILY_VERALTET,
        meldung: `${path.basename(dateiPfad)}: daily-Signatur ist ${alterTage} Tage alt (> ${maxAlterTage} Tage, maßgeblich ist <stime>, nicht mtime).`,
        alterSekunden,
        alterTage,
        mtimeEpoch,
        kopf,
      };
    }
    if (alterSekunden > warnAlterTage * 86_400) {
      warnungen.push({
        code: CLAMAV_DB_CODES.DAILY_ALTER_WARNUNG,
        familie: "daily",
        alterTage,
        warnAlterTage,
        maxAlterTage,
        meldung: `${path.basename(dateiPfad)}: daily-Signatur ist ${alterTage} Tage alt (> ${warnAlterTage} Tage Warnschwelle).`,
      });
    }
  }

  const hatGzipMagic = anfangPuffer[CVD_HEADER_BYTES] === 0x1f && anfangPuffer[CVD_HEADER_BYTES + 1] === 0x8b;
  if (format === "cvd" && !hatGzipMagic) {
    return {
      ok: false,
      familie,
      format,
      code: CLAMAV_DB_CODES.CVD_KEIN_GZIP,
      meldung: `${path.basename(dateiPfad)}: .cvd-Payload an Offset 512 beginnt nicht mit Gzip-Magic (0x1f 0x8b).`,
      kopf,
    };
  }

  const payloadErgebnis = await pruefePayloadAbOffset512(dateiPfad, {
    format,
    erwartetMd5: kopf.md5,
    istGzip: format === "cvd" ? true : hatGzipMagic,
    maxEntpacktBytes,
    maxTarEintraege: optionen.maxTarEintraege,
  });

  if (!payloadErgebnis.ok) {
    return {
      ok: false,
      familie,
      format,
      code: payloadErgebnis.code,
      meldung: `${path.basename(dateiPfad)}: ${payloadErgebnis.meldung}`,
      kopf,
    };
  }

  return {
    ok: true,
    familie,
    format,
    dateiName: path.basename(dateiPfad),
    dateiBytes: st.size,
    mtimeEpoch,
    alterSekunden,
    alterTage,
    kopf,
    payload: {
      gzipKomprimiert: format === "cvd" ? true : hatGzipMagic,
      rohBytes: payloadErgebnis.rohPayloadBytes,
      entpacktBytes: payloadErgebnis.entpacktBytes,
      berechnetMd5: payloadErgebnis.berechnetMd5,
      md5Verifiziert: format === "cvd" ? true : payloadErgebnis.md5StimmtUeberein,
      tarDateiEintraege: payloadErgebnis.dateiEintraege,
      tarEintraegeVorschau: payloadErgebnis.eintraegeVorschau,
    },
    warnungen,
  };
}

function standardProzessAusfuehren(binaer, args, { timeoutMs = STANDARD_CONTAINER_TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    execFile(
      binaer,
      args,
      {
        timeout: timeoutMs,
        maxBuffer: 1024 * 1024,
        windowsHide: true,
      },
      (err, stdout, stderr) => {
        if (err) {
          resolve({
            code: typeof err.code === "number" ? err.code : 1,
            stdout: String(stdout || ""),
            stderr: String(stderr || err.message || ""),
          });
          return;
        }
        resolve({
          code: 0,
          stdout: String(stdout || ""),
          stderr: String(stderr || ""),
        });
      },
    );
  });
}

/**
 * Prüft alle 3 Pflichtdatenbanken (`main`, `daily`, `bytecode`) in einem Verzeichnis
 * und führt optional eine luftisolierte Container-Ladeprobe aus.
 */
export async function pruefeClamAvDatenbanken(optionen = {}) {
  const verzeichnisRoh = typeof optionen.verzeichnis === "string" && optionen.verzeichnis.trim()
    ? optionen.verzeichnis.trim()
    : STANDARD_VERZEICHNIS;
  const absVerzeichnis = path.resolve(verzeichnisRoh);

  const jetztEpoch = bestimmeJetztEpoch(optionen.jetzt);
  if (jetztEpoch === null) {
    return {
      ok: false,
      exitCode: 2,
      verzeichnis: absVerzeichnis,
      warnungen: [],
      fehler: [{
        code: CLAMAV_DB_CODES.ARGUMENT_UNGUELTIG,
        familie: null,
        meldung: "Ungültiger Referenzzeitpunkt (--jetzt).",
      }],
    };
  }

  const maxAlterTage = optionen.maxAlterTage !== undefined
    ? Number(optionen.maxAlterTage)
    : STANDARD_MAX_ALTER_TAGE;
  const warnAlterTage = optionen.warnAlterTage !== undefined
    ? Number(optionen.warnAlterTage)
    : Math.min(STANDARD_WARN_ALTER_TAGE, maxAlterTage);

  if (!Number.isFinite(maxAlterTage) || maxAlterTage <= 0 || maxAlterTage > 365) {
    return {
      ok: false,
      exitCode: 2,
      verzeichnis: absVerzeichnis,
      warnungen: [],
      fehler: [{
        code: CLAMAV_DB_CODES.ARGUMENT_UNGUELTIG,
        familie: null,
        meldung: `Ungültiger Wert für maxAlterTage: ${String(optionen.maxAlterTage)} (erlaubt: > 0 und <= 365).`,
      }],
    };
  }
  if (!Number.isFinite(warnAlterTage) || warnAlterTage < 0 || warnAlterTage > maxAlterTage) {
    return {
      ok: false,
      exitCode: 2,
      verzeichnis: absVerzeichnis,
      warnungen: [],
      fehler: [{
        code: CLAMAV_DB_CODES.ARGUMENT_UNGUELTIG,
        familie: null,
        meldung: `Ungültiger Wert für warnAlterTage: ${String(optionen.warnAlterTage)} (erlaubt: 0..${maxAlterTage}).`,
      }],
    };
  }

  const containerImage = typeof optionen.containerImage === "string" && optionen.containerImage.trim()
    ? optionen.containerImage.trim()
    : null;
  if (containerImage && !CONTAINER_DIGEST_MUSTER.test(containerImage)) {
    return {
      ok: false,
      exitCode: 2,
      verzeichnis: absVerzeichnis,
      warnungen: [],
      fehler: [{
        code: CLAMAV_DB_CODES.CONTAINER_IMAGE_UNGEPINNT,
        familie: null,
        meldung: "--container-image muss per unveränderlichem @sha256:<64-Hex>-Digest gepinnt sein.",
      }],
    };
  }

  let dirStat;
  try {
    dirStat = await lstat(absVerzeichnis);
  } catch {
    return {
      ok: false,
      exitCode: 1,
      verzeichnis: absVerzeichnis,
      geprueftAmEpoch: jetztEpoch,
      maxAlterTage,
      warnAlterTage,
      datenbanken: {},
      containerPruefung: { ausgefuehrt: false },
      warnungen: [],
      fehler: [{
        code: CLAMAV_DB_CODES.VERZEICHNIS_FEHLT,
        familie: null,
        meldung: "ClamAV-Signaturverzeichnis existiert nicht oder ist nicht zugreifbar.",
      }],
    };
  }

  if (dirStat.isSymbolicLink()) {
    return {
      ok: false,
      exitCode: 1,
      verzeichnis: absVerzeichnis,
      geprueftAmEpoch: jetztEpoch,
      maxAlterTage,
      warnAlterTage,
      datenbanken: {},
      containerPruefung: { ausgefuehrt: false },
      warnungen: [],
      fehler: [{
        code: CLAMAV_DB_CODES.VERZEICHNIS_SYMLINK,
        familie: null,
        meldung: "ClamAV-Signaturverzeichnis darf kein symbolischer Link sein.",
      }],
    };
  }

  if (!dirStat.isDirectory()) {
    return {
      ok: false,
      exitCode: 1,
      verzeichnis: absVerzeichnis,
      geprueftAmEpoch: jetztEpoch,
      maxAlterTage,
      warnAlterTage,
      datenbanken: {},
      containerPruefung: { ausgefuehrt: false },
      warnungen: [],
      fehler: [{
        code: CLAMAV_DB_CODES.KEIN_VERZEICHNIS,
        familie: null,
        meldung: "Angegebener ClamAV-Signaturpfad ist kein Verzeichnis.",
      }],
    };
  }

  const datenbanken = {};
  const warnungen = [];
  const fehler = [];

  for (const familie of PFLICHT_DATENBANKEN) {
    const kandidaten = [
      path.join(absVerzeichnis, `${familie}.cvd`),
      path.join(absVerzeichnis, `${familie}.cld`),
    ];
    const gefunden = [];
    let symlinkFehler = false;

    for (const kandidat of kandidaten) {
      let kStat = null;
      try {
        kStat = await lstat(kandidat);
      } catch (err) {
        if (err && err.code === "ENOENT") continue;
        fehler.push({
          code: CLAMAV_DB_CODES.DATEI_NICHT_LESBAR,
          familie,
          meldung: `Zugriffsfehler auf ${path.basename(kandidat)}.`,
        });
        continue;
      }
      if (kStat.isSymbolicLink()) {
        fehler.push({
          code: CLAMAV_DB_CODES.SYMLINK_VERBOTEN,
          familie,
          meldung: `Symbolischer Link unzulässig: ${path.basename(kandidat)}.`,
        });
        symlinkFehler = true;
        continue;
      }
      gefunden.push(kandidat);
    }

    if (symlinkFehler) continue;

    if (gefunden.length === 0) {
      fehler.push({
        code: CLAMAV_DB_CODES.DB_FEHLT,
        familie,
        meldung: `Pflichtdatenbank ${familie}.cvd bzw. ${familie}.cld fehlt.`,
      });
      continue;
    }
    if (gefunden.length > 1) {
      fehler.push({
        code: CLAMAV_DB_CODES.DB_DOPPELT,
        familie,
        meldung: `Pflichtdatenbank ${familie} liegt mehrdeutig sowohl als .cvd als auch als .cld vor.`,
      });
      continue;
    }

    const dbErgebnis = await pruefeClamAvDatei(gefunden[0], {
      ...optionen,
      familie,
      jetzt: jetztEpoch,
      maxAlterTage,
      warnAlterTage,
    });

    if (!dbErgebnis.ok) {
      fehler.push({
        code: dbErgebnis.code,
        familie,
        meldung: dbErgebnis.meldung,
      });
      datenbanken[familie] = {
        ok: false,
        code: dbErgebnis.code,
        format: dbErgebnis.format,
      };
      continue;
    }

    if (Array.isArray(dbErgebnis.warnungen)) {
      warnungen.push(...dbErgebnis.warnungen);
    }
    datenbanken[familie] = {
      ok: true,
      dateiName: dbErgebnis.dateiName,
      format: dbErgebnis.format,
      dateiBytes: dbErgebnis.dateiBytes,
      mtimeEpoch: dbErgebnis.mtimeEpoch,
      alterSekunden: dbErgebnis.alterSekunden,
      alterTage: dbErgebnis.alterTage,
      kopf: dbErgebnis.kopf,
      payload: dbErgebnis.payload,
    };
  }

  let containerPruefung = { ausgefuehrt: false };
  if (containerImage && fehler.length === 0) {
    const ausfuehren = typeof optionen.prozessAusfuehren === "function"
      ? optionen.prozessAusfuehren
      : standardProzessAusfuehren;
    const dockerArgs = [
      "run",
      "--rm",
      "--network=none",
      "--read-only",
      "--cap-drop=ALL",
      "--security-opt=no-new-privileges:true",
      "--user",
      "100:101",
      "--tmpfs",
      "/tmp:rw,noexec,nosuid,nodev,size=64m",
      "-v",
      `${absVerzeichnis}:/var/lib/clamav:ro`,
      containerImage,
      "clamscan",
      "--version",
      "-d",
      "/var/lib/clamav",
    ];
    const lauf = await ausfuehren("docker", dockerArgs, {
      timeoutMs: optionen.containerTimeoutMs || STANDARD_CONTAINER_TIMEOUT_MS,
    });
    const ausgabe = String(lauf?.stdout || "").trim();
    if (!lauf || lauf.code !== 0 || !/ClamAV/i.test(ausgabe)) {
      fehler.push({
        code: CLAMAV_DB_CODES.CONTAINER_PRUEFUNG_FEHLGESCHLAGEN,
        familie: null,
        meldung: "Luftisolierte Container-Ladeprobe (clamscan --version -d /var/lib/clamav) fehlgeschlagen.",
      });
      containerPruefung = {
        ausgefuehrt: true,
        ok: false,
        image: containerImage,
        exitCode: lauf ? lauf.code : 1,
      };
    } else {
      containerPruefung = {
        ausgefuehrt: true,
        ok: true,
        image: containerImage,
        versionAusgabe: ausgabe.split(/\r?\n/)[0].slice(0, 200),
      };
    }
  }

  const ok = fehler.length === 0;
  return {
    ok,
    exitCode: ok ? 0 : 1,
    verzeichnis: absVerzeichnis,
    geprueftAmEpoch: jetztEpoch,
    maxAlterTage,
    warnAlterTage,
    datenbanken,
    containerPruefung,
    warnungen,
    fehler,
  };
}

export function parseCliArgumente(argv = [], umgebung = {}) {
  const ergebnis = {
    hilfe: false,
    json: false,
    verzeichnis: null,
    maxAlterTage: umgebung.CLAMAV_DB_MAX_ALTER_TAGE !== undefined && String(umgebung.CLAMAV_DB_MAX_ALTER_TAGE).trim() !== ""
      ? Number(umgebung.CLAMAV_DB_MAX_ALTER_TAGE)
      : STANDARD_MAX_ALTER_TAGE,
    warnAlterTage: undefined,
    jetzt: undefined,
    containerImage: null,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = String(argv[i]);
    if (arg === "--hilfe" || arg === "--help" || arg === "-h") {
      ergebnis.hilfe = true;
      continue;
    }
    if (arg === "--json") {
      ergebnis.json = true;
      continue;
    }
    if (arg === "--verzeichnis" || arg === "-d") {
      const wert = argv[i + 1];
      if (!wert || String(wert).startsWith("-")) {
        return { ok: false, meldung: `Fehlender Pfadwert nach ${arg}.` };
      }
      if (ergebnis.verzeichnis !== null) {
        return { ok: false, meldung: "Signaturverzeichnis wurde mehrfach angegeben." };
      }
      ergebnis.verzeichnis = String(wert);
      i += 1;
      continue;
    }
    if (arg === "--max-alter-tage") {
      const wert = argv[i + 1];
      if (wert === undefined || !/^\d+(?:\.\d+)?$/.test(String(wert))) {
        return { ok: false, meldung: "Ungültiger oder fehlender Zahlenwert für --max-alter-tage." };
      }
      ergebnis.maxAlterTage = Number(wert);
      i += 1;
      continue;
    }
    if (arg === "--warn-alter-tage") {
      const wert = argv[i + 1];
      if (wert === undefined || !/^\d+(?:\.\d+)?$/.test(String(wert))) {
        return { ok: false, meldung: "Ungültiger oder fehlender Zahlenwert für --warn-alter-tage." };
      }
      ergebnis.warnAlterTage = Number(wert);
      i += 1;
      continue;
    }
    if (arg === "--jetzt") {
      const wert = argv[i + 1];
      if (!wert || String(wert).startsWith("-")) {
        return { ok: false, meldung: "Fehlender Zeitwert nach --jetzt." };
      }
      ergebnis.jetzt = String(wert);
      i += 1;
      continue;
    }
    if (arg === "--container-image") {
      const wert = argv[i + 1];
      if (!wert || String(wert).startsWith("-")) {
        return { ok: false, meldung: "Fehlender Image-Digest nach --container-image." };
      }
      ergebnis.containerImage = String(wert);
      i += 1;
      continue;
    }
    if (arg.startsWith("-")) {
      return { ok: false, meldung: `Unbekannte Option: ${arg}.` };
    }
    if (ergebnis.verzeichnis !== null) {
      return { ok: false, meldung: `Überzähliges Positionsargument: ${arg}.` };
    }
    ergebnis.verzeichnis = arg;
  }

  if (ergebnis.verzeichnis === null) {
    ergebnis.verzeichnis = STANDARD_VERZEICHNIS;
  }
  if (ergebnis.warnAlterTage === undefined) {
    ergebnis.warnAlterTage = Math.min(STANDARD_WARN_ALTER_TAGE, ergebnis.maxAlterTage);
  }
  return { ok: true, wert: ergebnis };
}

const HILFE_TEXT = [
  "Aufruf: node werkzeug/clamav-db-pruefen.mjs [Optionen] [<verzeichnis>]",
  "",
  "Prüft fail-closed alle 3 ClamAV-Pflichtdatenbanken (main, daily, bytecode)",
  "ohne Host-sigtool und ohne sudo (512-Byte-VDB-Header, <stime>-Frische, Gzip+MD5+TAR).",
  "",
  "Optionen:",
  "  --verzeichnis, -d <pfad>       Pfad zum Signaturverzeichnis (Standard: deploy/clamav-db)",
  "  --max-alter-tage <tage>        Maximales daily-Alter in Tagen anhand <stime> (Standard: 7)",
  "  --warn-alter-tage <tage>       Warnschwelle für daily-Alter in Tagen (Standard: 4)",
  "  --jetzt <iso|epoch-sek>        Optionaler Referenzzeitpunkt für reproduzierbare Prüfung",
  "  --container-image <img@sha256> Optionale luftisolierte Container-Ladeprobe (--network=none)",
  "  --json                         Maschinenlesbare JSON-Ausgabe auf stdout",
  "  --hilfe, --help                Diese Hilfe anzeigen",
].join("\n");

export async function main(argv = process.argv.slice(2), io = {}) {
  const schreibeStdout = typeof io.stdout === "function"
    ? io.stdout
    : (zeile) => process.stdout.write(`${zeile}\n`);
  const schreibeStderr = typeof io.stderr === "function"
    ? io.stderr
    : (zeile) => process.stderr.write(`${zeile}\n`);
  const umgebung = io.env || process.env;

  const parsed = parseCliArgumente(argv, umgebung);
  if (!parsed.ok) {
    const willJson = argv.includes("--json");
    if (willJson) {
      schreibeStdout(JSON.stringify({
        ok: false,
        exitCode: 2,
        fehler: [{ code: CLAMAV_DB_CODES.ARGUMENT_UNGUELTIG, familie: null, meldung: parsed.meldung }],
      }));
    } else {
      schreibeStderr(`FEHLER: ${parsed.meldung}`);
    }
    return 2;
  }

  const opts = parsed.wert;
  if (opts.hilfe) {
    schreibeStdout(HILFE_TEXT);
    return 0;
  }

  const bericht = await pruefeClamAvDatenbanken({
    verzeichnis: opts.verzeichnis,
    maxAlterTage: opts.maxAlterTage,
    warnAlterTage: opts.warnAlterTage,
    jetzt: opts.jetzt,
    containerImage: opts.containerImage,
    prozessAusfuehren: io.prozessAusfuehren,
  });

  if (opts.json) {
    schreibeStdout(JSON.stringify(bericht));
    return bericht.exitCode;
  }

  for (const w of bericht.warnungen) {
    schreibeStderr(`WARNUNG [${w.code}]: ${w.meldung}`);
  }
  if (!bericht.ok) {
    for (const f of bericht.fehler) {
      schreibeStderr(`FEHLER [${f.code}]: ${f.meldung}`);
    }
    return bericht.exitCode;
  }

  for (const familie of PFLICHT_DATENBANKEN) {
    const db = bericht.datenbanken[familie];
    schreibeStdout(
      `OK ${db.dateiName}: v${db.kopf.version}, ${db.kopf.signatures} Signaturen, Build="${db.kopf.buildTime}" (${db.alterTage}d, TAR-Dateien=${db.payload.tarDateiEintraege})`,
    );
  }
  if (bericht.containerPruefung.ausgefuehrt) {
    schreibeStdout(`OK Container-Ladeprobe: ${bericht.containerPruefung.versionAusgabe}`);
  }
  return 0;
}

const istDirektaufruf = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (istDirektaufruf) {
  const code = await main();
  process.exitCode = code;
}
