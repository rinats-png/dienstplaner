/* ==========================================================================
   W42 — L-06 (Zero-Dependency ClamAV-CVD/CLD-Prüfer & clamd-start.sh)
       & L-07 (f7b:-Quarantäne-Ausschluss aus Restic-Sicherung/Restore, U7)

   Verifiziert:
     1. L-06 (`werkzeug/clamav-db-pruefen.mjs`):
        - 512-Byte-`ClamAV-VDB:`-Kopf (9 Doppelpunkt-Felder, ASCII, Padding,
          Konsistenz `<build_time>` ↔ `<stime>` `|Δ| <= 60 s`),
        - alle 3 Pflichtfamilien (`main`, `daily`, `bytecode`, `.cvd` XOR `.cld`,
          keine Symlinks, keine Dubletten),
        - Zukunftssperre und `daily`-Frische (`<= 7` Tage Standard, Warnung
          `> 4` Tage, konfigurierbar per `--max-alter-tage`) strikt über
          `<stime>` statt manipulierbarer Datei-`mtime`,
        - `.cvd`: `gzip`-Magic an Offset `512`, exakte MD5-Prüfsumme über
          `bytes[512..EOF]` gegen das Header-MD5-Feld, Streaming-Entpackung
          und 512-Byte-TAR-Header-/Prüfsummen-/Pfadprüfung im Speicher,
        - `.cld`: unkomprimierter (und optional komprimierter) TAR-Stream,
        - `--json`-CLI-Ausgabe, Exit-Code `0` bei PASS / `!= 0` fail-closed,
          sowie optionale luftisolierte `--container-image`-Prüfung.
     2. L-06 (`deploy/dok-lokal/clamav-lokal/Dockerfile` & `README.md`):
        - `clamd-start.sh` verlangt beim Containerstart alle 3 Pflichtfamilien
          inkl. `ClamAV-VDB:`-Header (`> 512` Bytes, kein Symlink, keine Dublette),
        - `clamav-lokal/Dockerfile` bleibt SHA-256-gepinnt, non-root (`100:101`), ohne `freshclam` und ohne verbotene Schalter,
        - `deploy/dok-lokal/README.md` referenziert `clamav-db-pruefen.mjs`
          link-hygienisch und bewahrt alle bestehenden Vertragspins.
     3. L-07 (`werkzeug/ablage-sicherung.mjs` & `server/lib/schreibhalt.mjs`):
        - `"f7b:"` in `STORES.centric.ohne` und `schreibhalt.mjs` (`wirdGesichert`),
        - `gehoertInSicherung("centric/f7b%3A...json") === false`,
        - `sichern()` exportiert niemals ungeschwärzte `f7b:`-Quarantäne-Rohbytes,
        - `wiederherstellen()` weist manipulierte Sicherungen mit `f7b:`-Dateien
          fail-closed ab (keine Rehydrierung gemäß Quarantäne-Regel `U7`).
   ========================================================================== */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import {
  cp,
  mkdir,
  readdir,
  readFile,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import {
  CLAMAV_DB_CODES,
  CVD_HEADER_BYTES,
  PFLICHT_DATENBANKEN,
  main as clamAvCliMain,
  parseClamAvBuildTime,
  parseClamAvVdbHeader,
  pruefeClamAvDatei,
  pruefeClamAvDatenbanken,
} from "../werkzeug/clamav-db-pruefen.mjs";
import {
  STORES,
  gehoertInSicherung,
  pruefen as sicherungPruefen,
  sichern,
  wiederherstellen,
} from "../werkzeug/ablage-sicherung.mjs";
import { wirdGesichert } from "../server/lib/schreibhalt.mjs";
import { dateiname, getStore } from "../server/lib/ablage.mjs";
import { ALTPLAN_UPLOAD_AN } from "../server/funktionen/altplan-upload.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const PFADE = Object.freeze({
  clamPruefer: path.join(WURZEL, "werkzeug", "clamav-db-pruefen.mjs"),
  clamDockerfile: path.join(WURZEL, "deploy", "dok-lokal", "clamav-lokal", "Dockerfile"),
  dokReadme: path.join(WURZEL, "deploy", "dok-lokal", "README.md"),
  ablageSicherung: path.join(WURZEL, "werkzeug", "ablage-sicherung.mjs"),
  schreibhalt: path.join(WURZEL, "server", "lib", "schreibhalt.mjs"),
  eigenerTest: path.join(WURZEL, "pruefungen", "w42-clamav-db-und-f7b-backup.test.js"),
});

// Fester Referenzzeitpunkt: 2027-01-01T12:00:00.000Z (keine echte Systemuhr)
const FEST_JETZT_MS = Date.UTC(2027, 0, 1, 12, 0, 0);
const FEST_JETZT_EPOCH = Math.floor(FEST_JETZT_MS / 1000);
const FEST_JETZT_DATE = new Date(FEST_JETZT_MS);

const MONAT_KUERZEL = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatiereBuildTimeUtc(epochSek) {
  const d = new Date(epochSek * 1000);
  const tag = String(d.getUTCDate()).padStart(2, "0");
  const mon = MONAT_KUERZEL[d.getUTCMonth()];
  const jahr = d.getUTCFullYear();
  const std = String(d.getUTCHours()).padStart(2, "0");
  const min = String(d.getUTCMinutes()).padStart(2, "0");
  return `${tag} ${mon} ${jahr} ${std}-${min} +0000`;
}

function baueTarHeaderBlock({ name, groesse, mtime = FEST_JETZT_EPOCH, typ = "0", ustar = true }) {
  const block = Buffer.alloc(512, 0);
  block.write(name, 0, Math.min(100, Buffer.byteLength(name, "ascii")), "ascii");
  block.write("0000644\0", 100, 8, "ascii");
  block.write("0000100\0", 108, 8, "ascii");
  block.write("0000101\0", 116, 8, "ascii");
  block.write(`${groesse.toString(8).padStart(11, "0")}\0`, 124, 12, "ascii");
  block.write(`${mtime.toString(8).padStart(11, "0")}\0`, 136, 12, "ascii");
  block.fill(0x20, 148, 156);
  block.write(typ, 156, 1, "ascii");
  if (ustar) {
    block.write("ustar\0", 257, 6, "ascii");
    block.write("00", 263, 2, "ascii");
  }
  let summe = 0;
  for (let i = 0; i < 512; i += 1) summe += block[i];
  block.write(`${summe.toString(8).padStart(6, "0")}\0 `, 148, 8, "ascii");
  return block;
}

function baueTarArchiv(eintraege) {
  const teile = [];
  for (const e of eintraege) {
    const daten = Buffer.isBuffer(e.inhalt) ? e.inhalt : Buffer.from(String(e.inhalt ?? ""), "utf8");
    teile.push(baueTarHeaderBlock({
      name: e.name,
      groesse: daten.length,
      typ: e.typ || "0",
    }));
    if (daten.length > 0) {
      teile.push(daten);
      const rest = daten.length % 512;
      if (rest !== 0) teile.push(Buffer.alloc(512 - rest, 0));
    }
  }
  teile.push(Buffer.alloc(1024, 0));
  return Buffer.concat(teile);
}

function baueVdbHeaderPuffer({
  stime = FEST_JETZT_EPOCH - 3600,
  buildTime = formatiereBuildTimeUtc(stime),
  version = 27512,
  signatures = 2054321,
  fLevel = 90,
  md5,
  dsig = "SynthetischeTalosSignaturBase64Pruefung0123456789==",
  builder = "raynman",
  paddingByte = 0x20,
}) {
  const kopfRoh = `ClamAV-VDB:${buildTime}:${version}:${signatures}:${fLevel}:${md5}:${dsig}:${builder}:${stime}`;
  const kopf = Buffer.alloc(CVD_HEADER_BYTES, paddingByte);
  kopf.write(kopfRoh, 0, "ascii");
  return kopf;
}

function baueSynthetischeCvd({
  familie = "daily",
  stime = FEST_JETZT_EPOCH - 3600,
  buildTime,
  version = 27512,
  signatures = 12345,
  fLevel = 90,
  dsig = "SynthetischeTalosSignaturBase64Pruefung0123456789==",
  builder = "raynman",
  eintraege,
  rohPayload,
  erzwingeMd5,
} = {}) {
  const tar = baueTarArchiv(eintraege || [
    { name: `${familie}.info`, inhalt: `ClamAV-VDB:${familie}:${version}\n` },
    { name: `${familie}.hsb`, inhalt: `${"0".repeat(64)}:42:SynthTestSig.${familie}\n` },
  ]);
  const payload = rohPayload || gzipSync(tar);
  const md5 = erzwingeMd5 || createHash("md5").update(payload).digest("hex");
  const kopf = baueVdbHeaderPuffer({
    stime,
    buildTime: buildTime ?? formatiereBuildTimeUtc(stime),
    version,
    signatures,
    fLevel,
    md5,
    dsig,
    builder,
  });
  return Buffer.concat([kopf, payload]);
}

function baueSynthetischeCld({
  familie = "daily",
  stime = FEST_JETZT_EPOCH - 3600,
  version = 27512,
  signatures = 12345,
  fLevel = 90,
  dsig = "",
  komprimiert = false,
  eintraege,
} = {}) {
  const tar = baueTarArchiv(eintraege || [
    { name: `${familie}.info`, inhalt: `ClamAV-CLD:${familie}:${version}\n` },
    { name: `${familie}.ndb`, inhalt: `SynthLocalSig.${familie}:0:*:41424344\n` },
  ]);
  const payload = komprimiert ? gzipSync(tar) : tar;
  const md5 = createHash("md5").update(payload).digest("hex");
  const kopf = baueVdbHeaderPuffer({
    stime,
    version,
    signatures,
    fLevel,
    md5,
    dsig,
  });
  return Buffer.concat([kopf, payload]);
}

async function schreibeGueltigesDbSet(verzeichnis, {
  dailyStime = FEST_JETZT_EPOCH - 2 * 86_400,
  mainStime = FEST_JETZT_EPOCH - 60 * 86_400,
  bytecodeStime = FEST_JETZT_EPOCH - 30 * 86_400,
  dailyFormat = "cvd",
} = {}) {
  await writeFile(
    path.join(verzeichnis, "main.cvd"),
    baueSynthetischeCvd({ familie: "main", stime: mainStime, version: 62, signatures: 6647427 }),
  );
  if (dailyFormat === "cld") {
    await writeFile(
      path.join(verzeichnis, "daily.cld"),
      baueSynthetischeCld({ familie: "daily", stime: dailyStime, version: 27515, signatures: 2075120 }),
    );
  } else {
    await writeFile(
      path.join(verzeichnis, "daily.cvd"),
      baueSynthetischeCvd({ familie: "daily", stime: dailyStime, version: 27515, signatures: 2075120 }),
    );
  }
  await writeFile(
    path.join(verzeichnis, "bytecode.cvd"),
    baueSynthetischeCvd({ familie: "bytecode", stime: bytecodeStime, version: 335, signatures: 89 }),
  );
}

function zeilenendenArt(text) {
  const crlf = (text.match(/\r\n/g) || []).length;
  const lf = (text.match(/\n/g) || []).length - crlf;
  const einzel = (text.match(/\r(?!\n)/g) || []).length;
  return { crlf, lf, einzel, gemischt: einzel > 0 || (crlf > 0 && lf > 0) };
}

function uhrBefund(text) {
  if (/zeit-ok:/.test(text)) return false;
  if (/useFakeTimers|setSystemTime|stubGlobal\(\s*["']Date/.test(text)) return false;
  return /Date\.now\(\)|new Date\(\)/.test(text);
}

function betriebstagBefund(text) {
  if (!/\bbetriebstag\(\s*\)/.test(text)) return false;
  return !/useFakeTimers|setSystemTime/.test(text);
}

function kurzliteralBefunde(text) {
  const r = [];
  text.split(/\r?\n/).forEach((z, i) => {
    if (/not\.toContain\(\s*(["'`])[^"'`]{1,3}\1\s*\)/.test(z) && !/kollision-ok:/.test(z)) r.push(i + 1);
  });
  return r;
}

describe("W42 L-06 (1): Zero-Dependency ClamAV-CVD/CLD-Prüfer (werkzeug/clamav-db-pruefen.mjs)", () => {
  let tmpWurzel;

  beforeEach(() => {
    tmpWurzel = mkdtempSync(path.join(tmpdir(), "w42-clamav-db-"));
  });

  afterEach(() => {
    if (tmpWurzel && existsSync(tmpWurzel)) {
      rmSync(tmpWurzel, { recursive: true, force: true });
    }
  });

  it("parst ClamAV-Build-Time (inkl. Zeitzonen-Offset und Kalenderprüfung) und 512-Byte-VDB-Header deterministisch", () => {
    const btEst = parseClamAvBuildTime("28 Dec 2026 09-24 -0500");
    expect(btEst).toEqual({
      ok: true,
      buildTime: "28 Dec 2026 09-24 -0500",
      epoch: Math.floor(Date.UTC(2026, 11, 28, 14, 24, 0) / 1000),
    });

    // Unmögliches Kalenderdatum (31. Februar) -> fail-closed
    expect(parseClamAvBuildTime("31 Feb 2026 09-24 +0000").ok).toBe(false);
    expect(parseClamAvBuildTime("28 Dec 2026 09:24 +0000").ok).toBe(false);

    const md5 = createHash("md5").update("synth-payload").digest("hex");
    const stime = btEst.epoch + 47; // innerhalb derselben Minute (|Δ| = 47s <= 60s)
    const kopfOk = parseClamAvVdbHeader(baueVdbHeaderPuffer({
      stime,
      buildTime: "28 Dec 2026 09-24 -0500",
      version: 27501,
      signatures: 2075123,
      fLevel: 90,
      md5,
    }));
    expect(kopfOk.ok).toBe(true);
    expect(kopfOk.kopf).toMatchObject({
      version: 27501,
      signatures: 2075123,
      fLevel: 90,
      md5,
      builder: "raynman",
      stime,
      driftSekunden: 47,
    });

    // Drift > 60s zwischen <build_time> und <stime> -> fail-closed (Schutz gegen manipulierte <stime>)
    const kopfDrift = parseClamAvVdbHeader(baueVdbHeaderPuffer({
      stime: btEst.epoch + 3600,
      buildTime: "28 Dec 2026 09-24 -0500",
      md5,
    }));
    expect(kopfDrift).toMatchObject({
      ok: false,
      code: CLAMAV_DB_CODES.HEADER_ZEIT_INKONSISTENT,
    });

    // NUL-Byte im Header, fehlendes Leerzeichen-Padding, falsche Feldanzahl, fehlendes <dsig> bei .cvd
    const mitNul = baueVdbHeaderPuffer({ stime, buildTime: "28 Dec 2026 09-24 -0500", md5 });
    mitNul[250] = 0x00;
    expect(parseClamAvVdbHeader(mitNul).code).toBe(CLAMAV_DB_CODES.HEADER_NICHT_ASCII);

    const ohnePadding = baueVdbHeaderPuffer({ stime, buildTime: "28 Dec 2026 09-24 -0500", md5, paddingByte: 0x58 });
    expect(parseClamAvVdbHeader(ohnePadding).code).toBe(CLAMAV_DB_CODES.HEADER_PADDING_FEHLT);

    const ohneDsigCvd = baueVdbHeaderPuffer({ stime, buildTime: "28 Dec 2026 09-24 -0500", md5, dsig: "" });
    expect(parseClamAvVdbHeader(ohneDsigCvd, { format: "cvd" }).code).toBe(CLAMAV_DB_CODES.CVD_DSIG_FEHLT);
    expect(parseClamAvVdbHeader(ohneDsigCvd, { format: "cld" }).ok).toBe(true);

    const zehnFelder = Buffer.alloc(CVD_HEADER_BYTES, 0x20);
    zehnFelder.write(`ClamAV-VDB:28 Dec 2026 09-24 -0500:1:1:90:${md5}:sig:raynman:${stime}:extra`, 0, "ascii");
    expect(parseClamAvVdbHeader(zehnFelder).code).toBe(CLAMAV_DB_CODES.HEADER_FELDER_ANZAHL);
  });

  it("besteht für vollständiges Set (main, daily, bytecode) als .cvd sowie gemischt mit .cld und liefert maschinenlesbares --json", async () => {
    expect(PFLICHT_DATENBANKEN).toEqual(["main", "daily", "bytecode"]);
    await schreibeGueltigesDbSet(tmpWurzel, { dailyFormat: "cvd" });

    const bericht = await pruefeClamAvDatenbanken({
      verzeichnis: tmpWurzel,
      jetzt: FEST_JETZT_EPOCH,
    });
    expect(bericht.ok).toBe(true);
    expect(bericht.exitCode).toBe(0);
    expect(bericht.fehler).toEqual([]);
    expect(bericht.warnungen).toEqual([]);
    expect(bericht.datenbanken.daily.payload.md5Verifiziert).toBe(true);
    expect(bericht.datenbanken.daily.payload.tarDateiEintraege).toBe(2);

    // CLI mit --json
    const ausgaben = [];
    const fehlerAusgaben = [];
    const cliCode = await clamAvCliMain(
      ["--verzeichnis", tmpWurzel, "--max-alter-tage", "7", "--jetzt", String(FEST_JETZT_EPOCH), "--json"],
      { stdout: (z) => ausgaben.push(z), stderr: (z) => fehlerAusgaben.push(z), env: {} },
    );
    expect(cliCode).toBe(0);
    expect(fehlerAusgaben).toEqual([]);
    const cliJson = JSON.parse(ausgaben.join("\n"));
    expect(cliJson.ok).toBe(true);
    expect(Object.keys(cliJson.datenbanken).sort()).toEqual(["bytecode", "daily", "main"]);

    // Gemischtes Set mit lokal unkomprimierter daily.cld
    const cldVerz = path.join(tmpWurzel, "mit-cld");
    await mkdir(cldVerz);
    await schreibeGueltigesDbSet(cldVerz, { dailyFormat: "cld" });
    const cldBericht = await pruefeClamAvDatenbanken({
      verzeichnis: cldVerz,
      jetzt: FEST_JETZT_EPOCH,
    });
    expect(cldBericht.ok).toBe(true);
    expect(cldBericht.datenbanken.daily.format).toBe("cld");
    expect(cldBericht.datenbanken.daily.payload.gzipKomprimiert).toBe(false);
  });

  it("erkennt veraltete daily-Signaturen trotz frisch gesetzter Datei-mtime fail-closed und respektiert --max-alter-tage & Warnschwelle", async () => {
    // 1. 5 Tage alt -> Warnung (> 4d), aber PASS (<= 7d)
    const warnVerz = path.join(tmpWurzel, "warn-5d");
    await mkdir(warnVerz);
    await schreibeGueltigesDbSet(warnVerz, { dailyStime: FEST_JETZT_EPOCH - 5 * 86_400 });
    const warnBericht = await pruefeClamAvDatenbanken({
      verzeichnis: warnVerz,
      jetzt: FEST_JETZT_EPOCH,
    });
    expect(warnBericht.ok).toBe(true);
    expect(warnBericht.exitCode).toBe(0);
    expect(warnBericht.warnungen.map((w) => w.code)).toEqual([CLAMAV_DB_CODES.DAILY_ALTER_WARNUNG]);

    // 2. Exakt 7.0 Tage alt -> PASS; 10 Tage alt mit auf JETZT gefälschter Datei-mtime -> FAIL-CLOSED!
    const altVerz = path.join(tmpWurzel, "alt-10d-frische-mtime");
    await mkdir(altVerz);
    await schreibeGueltigesDbSet(altVerz, { dailyStime: FEST_JETZT_EPOCH - 10 * 86_400 });
    await utimes(path.join(altVerz, "daily.cvd"), FEST_JETZT_DATE, FEST_JETZT_DATE);

    const altBericht = await pruefeClamAvDatenbanken({
      verzeichnis: altVerz,
      jetzt: FEST_JETZT_EPOCH,
      maxAlterTage: 7,
    });
    expect(altBericht.ok).toBe(false);
    expect(altBericht.exitCode).toBe(1);
    expect(altBericht.fehler.map((f) => f.code)).toContain(CLAMAV_DB_CODES.DAILY_VERALTET);

    // Mit --max-alter-tage 14 hingegen zulässig
    const erweitert = await pruefeClamAvDatenbanken({
      verzeichnis: altVerz,
      jetzt: FEST_JETZT_EPOCH,
      maxAlterTage: 14,
    });
    expect(erweitert.ok).toBe(true);

    // 3. Zukunfts-Zeitstempel (<stime> > jetzt) -> fail-closed
    const zukunftPfad = path.join(tmpWurzel, "zukunft-daily.cvd");
    await writeFile(zukunftPfad, baueSynthetischeCvd({
      familie: "daily",
      stime: FEST_JETZT_EPOCH + 300,
    }));
    const zukunftRes = await pruefeClamAvDatei(zukunftPfad, {
      familie: "daily",
      jetzt: FEST_JETZT_EPOCH,
    });
    expect(zukunftRes).toMatchObject({
      ok: false,
      code: CLAMAV_DB_CODES.ZEITSTEMPEL_IN_ZUKUNFT,
    });
  });

  it("weist fehlende Pflicht-DB, .cvd/.cld-Dubletten, Symlinks, fehlendes Gzip-Magic, MD5-Abweichung, kaputtes Gzip/TAR und Bomben fail-closed ab", async () => {
    // 1. Fehlende bytecode-DB
    const unvollstaendig = path.join(tmpWurzel, "unvollstaendig");
    await mkdir(unvollstaendig);
    await schreibeGueltigesDbSet(unvollstaendig);
    rmSync(path.join(unvollstaendig, "bytecode.cvd"));
    const fehlBericht = await pruefeClamAvDatenbanken({ verzeichnis: unvollstaendig, jetzt: FEST_JETZT_EPOCH });
    expect(fehlBericht.ok).toBe(false);
    expect(fehlBericht.fehler).toEqual([
      expect.objectContaining({ code: CLAMAV_DB_CODES.DB_FEHLT, familie: "bytecode" }),
    ]);

    // 2. Mehrdeutig: daily.cvd UND daily.cld gleichzeitig vorhanden
    const doppeltVerz = path.join(tmpWurzel, "doppelt");
    await mkdir(doppeltVerz);
    await schreibeGueltigesDbSet(doppeltVerz);
    await writeFile(path.join(doppeltVerz, "daily.cld"), baueSynthetischeCld({ familie: "daily", stime: FEST_JETZT_EPOCH - 3600 }));
    const doppeltBericht = await pruefeClamAvDatenbanken({ verzeichnis: doppeltVerz, jetzt: FEST_JETZT_EPOCH });
    expect(doppeltBericht.ok).toBe(false);
    expect(doppeltBericht.fehler.map((f) => f.code)).toContain(CLAMAV_DB_CODES.DB_DOPPELT);

    // 3. Symlink als Signaturdatei
    const symlinkVerz = path.join(tmpWurzel, "mit-symlink");
    await mkdir(symlinkVerz);
    await schreibeGueltigesDbSet(symlinkVerz);
    rmSync(path.join(symlinkVerz, "daily.cvd"));
    await symlink(path.join(doppeltVerz, "daily.cvd"), path.join(symlinkVerz, "daily.cvd"));
    const symBericht = await pruefeClamAvDatenbanken({ verzeichnis: symlinkVerz, jetzt: FEST_JETZT_EPOCH });
    expect(symBericht.ok).toBe(false);
    expect(symBericht.fehler.map((f) => f.code)).toContain(CLAMAV_DB_CODES.SYMLINK_VERBOTEN);

    // 4. .cvd ohne Gzip-Magic an Offset 512 (rohes TAR trotz passendem Header-MD5)
    const keinGzipPfad = path.join(tmpWurzel, "kein-gzip.cvd");
    const rohTar = baueTarArchiv([{ name: "daily.hsb", inhalt: "test" }]);
    await writeFile(keinGzipPfad, baueSynthetischeCvd({ rohPayload: rohTar }));
    expect((await pruefeClamAvDatei(keinGzipPfad, { jetzt: FEST_JETZT_EPOCH })).code).toBe(CLAMAV_DB_CODES.CVD_KEIN_GZIP);

    // 5. 1-Byte-Manipulation im Payload ab Offset 512 -> exakter MD5-Mismatch
    const manipuliertPfad = path.join(tmpWurzel, "md5-manipuliert.cvd");
    const saubereCvd = baueSynthetischeCvd({ familie: "daily", stime: FEST_JETZT_EPOCH - 600 });
    const manipuliert = Buffer.from(saubereCvd);
    manipuliert[manipuliert.length - 12] ^= 0xff;
    await writeFile(manipuliertPfad, manipuliert);
    expect((await pruefeClamAvDatei(manipuliertPfad, { jetzt: FEST_JETZT_EPOCH })).code).toBe(CLAMAV_DB_CODES.CVD_MD5_ABWEICHUNG);

    // 6. Gzip-Magic + passender Header-MD5 über korrupten Gzip-Stream -> CVD_GZIP_BESCHAEDIGT
    const kaputtGzipPfad = path.join(tmpWurzel, "kaputt-gzip.cvd");
    const kaputtGz = Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff]);
    await writeFile(kaputtGzipPfad, baueSynthetischeCvd({ rohPayload: kaputtGz }));
    expect((await pruefeClamAvDatei(kaputtGzipPfad, { jetzt: FEST_JETZT_EPOCH })).code).toBe(CLAMAV_DB_CODES.CVD_GZIP_BESCHAEDIGT);

    // 7. Gültiges Gzip + passender MD5, aber Nicht-TAR bzw. Pfad-Traversal (`../evil`) im TAR
    const keinTarPfad = path.join(tmpWurzel, "kein-tar.cvd");
    await writeFile(keinTarPfad, baueSynthetischeCvd({
      rohPayload: gzipSync(Buffer.alloc(1024, 0x41)),
    }));
    expect((await pruefeClamAvDatei(keinTarPfad, { jetzt: FEST_JETZT_EPOCH })).code).toBe(CLAMAV_DB_CODES.TAR_HEADER_UNGUELTIG);

    const traversalPfad = path.join(tmpWurzel, "traversal.cvd");
    await writeFile(traversalPfad, baueSynthetischeCvd({
      eintraege: [{ name: "../ausbruch.hsb", inhalt: "verboten" }],
    }));
    expect((await pruefeClamAvDatei(traversalPfad, { jetzt: FEST_JETZT_EPOCH })).code).toBe(CLAMAV_DB_CODES.TAR_PFAD_UNSICHER);

    // 8. Dekompressionsbombe (> maxEntpacktBytes) wird im Stream gestoppt
    const bombePfad = path.join(tmpWurzel, "bombe.cvd");
    await writeFile(bombePfad, baueSynthetischeCvd({
      eintraege: [{ name: "gross.hsb", inhalt: Buffer.alloc(32 * 1024, 0x30) }],
    }));
    const bombeRes = await pruefeClamAvDatei(bombePfad, {
      jetzt: FEST_JETZT_EPOCH,
      maxEntpacktBytes: 8 * 1024,
    });
    expect(bombeRes.code).toBe(CLAMAV_DB_CODES.ENTPACK_LIMIT_UEBERSCHRITTEN);
  });

  it("erzwingt Digest-Pinning bei --container-image und führt die optionale Container-Probe luftisoliert (--network=none, :ro) aus", async () => {
    await schreibeGueltigesDbSet(tmpWurzel);

    // Ungepinntes :latest wird fail-closed mit Exit 2 abgewiesen
    const ungepinnt = await pruefeClamAvDatenbanken({
      verzeichnis: tmpWurzel,
      jetzt: FEST_JETZT_EPOCH,
      containerImage: "ghcr.io/rinats-png/clamav-lokal:latest",
    });
    expect(ungepinnt.ok).toBe(false);
    expect(ungepinnt.exitCode).toBe(2);
    expect(ungepinnt.fehler[0].code).toBe(CLAMAV_DB_CODES.CONTAINER_IMAGE_UNGEPINNT);

    const gepinntesBild = `ghcr.io/rinats-png/clamav-lokal@sha256:${"a".repeat(64)}`;
    const aufrufe = [];
    const okContainer = await pruefeClamAvDatenbanken({
      verzeichnis: tmpWurzel,
      jetzt: FEST_JETZT_EPOCH,
      containerImage: gepinntesBild,
      prozessAusfuehren: async (binaer, args) => {
        aufrufe.push({ binaer, args });
        return { code: 0, stdout: "ClamAV 1.4.2/27515/Wed Jan  1 10:00:00 2027\n", stderr: "" };
      },
    });
    expect(okContainer.ok).toBe(true);
    expect(okContainer.containerPruefung.ok).toBe(true);
    expect(aufrufe).toHaveLength(1);
    expect(aufrufe[0].binaer).toBe("docker");
    expect(aufrufe[0].args).toContain("--network=none");
    expect(aufrufe[0].args).toContain("--read-only");
    expect(aufrufe[0].args).toContain("--cap-drop=ALL");
    expect(aufrufe[0].args).toContain(`${path.resolve(tmpWurzel)}:/var/lib/clamav:ro`);
  });
});

describe("W42 L-06 (2): clamd-start.sh Härtung & deploy/dok-lokal/README.md Verdrahtung", () => {
  let tmpStart;

  beforeEach(() => {
    tmpStart = mkdtempSync(path.join(tmpdir(), "w42-clamd-start-"));
  });

  afterEach(() => {
    if (tmpStart && existsSync(tmpStart)) {
      rmSync(tmpStart, { recursive: true, force: true });
    }
  });

  it("härtet clamd-start.sh in deploy/dok-lokal/clamav-lokal/Dockerfile auf alle 3 Pflichtfamilien + ClamAV-VDB-Kopf", async () => {
    expect(ALTPLAN_UPLOAD_AN).toBe(false);
    const df = readFileSync(PFADE.clamDockerfile, "utf8");
    const fromZeilen = df.split("\n").filter((z) => /^FROM\s+/i.test(z.trim()));
    expect(fromZeilen.length).toBeGreaterThanOrEqual(1);
    for (const z of fromZeilen) {
      expect(z).toMatch(/^FROM\s+alpine:3\.21@sha256:[0-9a-f]{64}$/i);
      expect(z).not.toMatch(/:latest\b/i);
    }
    expect(df).toContain("USER 100:101");
    expect(df).toContain("rm -f /usr/bin/freshclam");
    expect(df).toContain('CMD ["/usr/local/bin/clamd-start.sh"]');
    expect(df).not.toMatch(/ALTPLAN_UPLOAD_AN|CENTRIC_ALTPLAN_UPLOAD_LOKAL|NODE_OPTIONS/);

    const match = df.match(/RUN cat <<'EOF' > \/usr\/local\/bin\/clamd-start\.sh\n([\s\S]*?)\nEOF\n/);
    expect(match, "clamd-start.sh Heredoc im Dockerfile").not.toBeNull();

    const dbDir = path.join(tmpStart, "clamav-db");
    const etcDir = path.join(tmpStart, "etc-clamav");
    const runDir = path.join(tmpStart, "run-clamav");
    const binDir = path.join(tmpStart, "bin");
    await mkdir(dbDir, { recursive: true });
    await mkdir(etcDir, { recursive: true });
    await mkdir(runDir, { recursive: true });
    await mkdir(binDir, { recursive: true });

    await writeFile(path.join(etcDir, "clamd.conf"), "Foreground yes\nMaxFileSize 10M\n", "utf8");
    const clamdStub = path.join(binDir, "clamd-stub.sh");
    await writeFile(clamdStub, "#!/bin/sh\necho CLAMD_STUB_OK\n", { mode: 0o755 });

    const skriptInhalt = match[1]
      .replaceAll("/var/lib/clamav", dbDir)
      .replaceAll("/etc/clamav/clamd.conf", path.join(etcDir, "clamd.conf"))
      .replaceAll("/run/clamav/clamd.conf", path.join(runDir, "clamd.conf"))
      .replaceAll("/usr/sbin/clamd", clamdStub);
    const skriptPfad = path.join(binDir, "clamd-start-test.sh");
    await writeFile(skriptPfad, skriptInhalt, { mode: 0o755 });

    const starte = () => spawnSync("/bin/sh", [skriptPfad], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, CLAMAV_NO_FRESHCLAM: "true", CLAMAV_NO_MILTERD: "true" },
    });

    // 1. Nur main.cvd + bytecode.cvd (daily fehlt) -> Exit 1
    await writeFile(path.join(dbDir, "main.cvd"), baueSynthetischeCvd({ familie: "main" }));
    await writeFile(path.join(dbDir, "bytecode.cvd"), baueSynthetischeCvd({ familie: "bytecode" }));
    const ohneDaily = starte();
    expect(ohneDaily.status).toBe(1);
    expect(ohneDaily.stderr).toContain("daily");

    // 2. daily.cvd mit HTML-Fehlerseite (> 512 Bytes, kein ClamAV-VDB:-Header) -> Exit 1
    await writeFile(path.join(dbDir, "daily.cvd"), `<html>429 Too Many Requests ${"x".repeat(600)}</html>`, "utf8");
    const falscherKopf = starte();
    expect(falscherKopf.status).toBe(1);
    expect(falscherKopf.stderr).toContain("ClamAV-VDB-Header");

    // 3. Zu kleine Datei (<= 512 Bytes) -> Exit 1
    await writeFile(path.join(dbDir, "daily.cvd"), "ClamAV-VDB:kurz", "utf8");
    const zuKlein = starte();
    expect(zuKlein.status).toBe(1);
    expect(zuKlein.stderr).toContain("<= 512 Bytes");

    // 4. Vollständiges, gültiges Set (main.cvd, daily.cld, bytecode.cvd) -> Exit 0
    rmSync(path.join(dbDir, "daily.cvd"));
    await writeFile(path.join(dbDir, "daily.cld"), baueSynthetischeCld({ familie: "daily" }));
    const okLauf = starte();
    expect(okLauf.status).toBe(0);
    expect(okLauf.stdout).toContain("CLAMD_STUB_OK");

    // 5. Dublette (daily.cld UND daily.cvd gleichzeitig) -> Exit 1
    await writeFile(path.join(dbDir, "daily.cvd"), baueSynthetischeCvd({ familie: "daily" }));
    const dublette = starte();
    expect(dublette.status).toBe(1);
    expect(dublette.stderr).toContain("genau 1x");
  });

  it("verankert clamav-db-pruefen.mjs und den f7b:-Backup-Ausschluss link-hygienisch in deploy/dok-lokal/README.md", () => {
    const readme = readFileSync(PFADE.dokReadme, "utf8");
    expect(readme).toContain("werkzeug/clamav-db-pruefen.mjs");
    expect(readme).toContain("--max-alter-tage 7");
    expect(readme).toContain("sigtool --info");
    expect(readme).toContain("STORES.centric.ohne");
    expect(readme).not.toMatch(/sha256:[0-9a-f]{64}/i);

    const verzeichnis = path.dirname(PFADE.dokReadme);
    for (const [, ziel] of readme.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(?:https?:|mailto:|#)/.test(ziel)) continue;
      const ohneAnker = ziel.split("#")[0];
      if (!ohneAnker) continue;
      expect(existsSync(path.resolve(verzeichnis, ohneAnker)), `Relativer Link in README.md fehlt: ${ziel}`).toBe(true);
    }
  });
});

describe("W42 L-07: Ausschluss ungeschwärzter f7b:-Quarantäne-Rohbytes aus Restic-Sicherung & Restore (U7)", () => {
  let tmpSicherung;
  let altEnv;

  beforeEach(() => {
    tmpSicherung = mkdtempSync(path.join(tmpdir(), "w42-l07-sich-"));
    altEnv = {
      daten: process.env.CENTRIC_DATEN,
      ablage: process.env.CENTRIC_ABLAGE,
      pfeffer: process.env.CENTRIC_PFEFFER,
    };
  });

  afterEach(() => {
    for (const [envName, altWert] of [
      ["CENTRIC_DATEN", altEnv.daten],
      ["CENTRIC_ABLAGE", altEnv.ablage],
      ["CENTRIC_PFEFFER", altEnv.pfeffer],
    ]) {
      if (altWert === undefined) delete process.env[envName];
      else process.env[envName] = altWert;
    }
    if (tmpSicherung && existsSync(tmpSicherung)) {
      rmSync(tmpSicherung, { recursive: true, force: true });
    }
  });

  it("hält STORES.centric.ohne, gehoertInSicherung und schreibhalt.wirdGesichert für f7b: synchron auf false", () => {
    expect(STORES.centric.ohne).toEqual(["token:", "tokencode:", "zweifaktor-nachweis:", "f7b:"]);
    const f7bSchluessel = `f7b:${"a".repeat(24)}:quarantaeneObjekt01`;
    const f7bPfad = `centric/${dateiname(f7bSchluessel)}`;

    expect(gehoertInSicherung(f7bPfad)).toBe(false);
    expect(wirdGesichert("centric", f7bSchluessel)).toBe(false);

    // Bestehende reguläre centric-Daten bleiben sicherungspflichtig
    expect(gehoertInSicherung(`centric/${dateiname("kern:raum-a")}`)).toBe(true);
    expect(wirdGesichert("centric", "kern:raum-a")).toBe(true);
  });

  it("exportiert f7b:-Quarantäne-Rohbytes niemals in Sicherungs-Snapshots und weist injizierte f7b:-Dateien beim Restore fail-closed ab", async () => {
    const quelle = path.join(tmpSicherung, "quelle-daten");
    const sichZiel = path.join(tmpSicherung, "sicherungen");
    const restoreZiel = path.join(tmpSicherung, "restore-daten");
    const manipuliertZiel = path.join(tmpSicherung, "restore-manipuliert");
    await mkdir(quelle, { recursive: true });

    process.env.CENTRIC_DATEN = quelle;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = ["pfeffer", "nur", "w42", "l07", "quarantaene", "test", "0001"].join("-");

    const store = getStore({ name: "centric", consistency: "strong" });
    await store.setJSON("kern:raum-w42", { version: 9, stand: 3 });
    await store.setJSON("konto:leitung-w42", { name: "Synthetisch W42", rolle: "leitung" });

    const ungeschwaerztMarker = "UNGESCHWAERZT_QUARANTAENE_ROHTEXT_U7_NICHT_SICHERN";
    const ungeschwaerztBase64 = Buffer.from(ungeschwaerztMarker, "utf8").toString("base64");
    const f7bKeyA = `f7b:${"1".repeat(24)}:uploadNeu01`;
    const f7bKeyB = `f7b:${"2".repeat(24)}:uploadGeprueft02`;
    await store.setJSON(f7bKeyA, {
      id: "uploadNeu01",
      zustand: "neu",
      __f7bBytes: ungeschwaerztBase64,
    });
    await store.setJSON(f7bKeyB, {
      id: "uploadGeprueft02",
      zustand: "geprueft",
      __f7bBytes: ungeschwaerztBase64,
    });

    // 1. Sichern: f7b:-Dateien werden als flüchtig ausgelassen, 0 Quarantäne-Bytes im Snapshot
    const sich = await sichern({
      quelle,
      ziel: sichZiel,
      jetzt: FEST_JETZT_DATE,
      pause: 0,
      ruhe: 0,
    });
    expect((await sicherungPruefen(sich.pfad)).ok).toBe(true);
    expect(sich.manifest.ausgelassen.centric["flüchtig (f7b:)"]).toBe(2);

    const gesichertePfade = sich.manifest.dateien.map((d) => d.pfad);
    expect(gesichertePfade).toContain(`centric/${dateiname("kern:raum-w42")}`);
    expect(gesichertePfade).toContain(`centric/${dateiname("konto:leitung-w42")}`);
    expect(gesichertePfade.some((p) => p.includes("f7b"))).toBe(false);

    const kopierteDateien = await readdir(path.join(sich.pfad, "daten", "centric"));
    expect(kopierteDateien.some((n) => n.startsWith("f7b%3A"))).toBe(false);
    for (const datei of kopierteDateien) {
      const roh = await readFile(path.join(sich.pfad, "daten", "centric", datei), "utf8");
      expect(roh).not.toContain(ungeschwaerztMarker);
      expect(roh).not.toContain(ungeschwaerztBase64);
    }

    // 2. Regulärer Restore: stellt Kern & Konto wieder her, ohne f7b:-Einträge
    await wiederherstellen({
      sicherung: sich.pfad,
      ziel: restoreZiel,
      serverPruefen: false,
      jetzt: new Date(FEST_JETZT_MS + 60_000),
    });
    const wiederhergestelltCentric = await readdir(path.join(restoreZiel, "centric"));
    expect(wiederhergestelltCentric.some((n) => n.startsWith("f7b%3A"))).toBe(false);
    expect(wiederhergestelltCentric).toContain(dateiname("kern:raum-w42"));
    expect(wiederhergestelltCentric).toContain(dateiname("konto:leitung-w42"));

    // 3. Manipulierte Sicherung mit nachträglich eingeschleuster f7b:-Datei + neu signiertem Manifest -> fail-closed Abbruch!
    const manipuliertSich = path.join(tmpSicherung, "manipulierte-sicherung");
    await cp(sich.pfad, manipuliertSich, { recursive: true });
    const f7bDateiName = dateiname(f7bKeyA);
    const f7bRohInhalt = await readFile(path.join(quelle, "centric", f7bDateiName));
    await writeFile(path.join(manipuliertSich, "daten", "centric", f7bDateiName), f7bRohInhalt);

    const manifestObj = JSON.parse(await readFile(path.join(manipuliertSich, "MANIFEST.json"), "utf8"));
    manifestObj.dateien.push({
      pfad: `centric/${f7bDateiName}`,
      bytes: f7bRohInhalt.length,
      sha256: createHash("sha256").update(f7bRohInhalt).digest("hex"),
    });
    manifestObj.dateien.sort((a, b) => a.pfad.localeCompare(b.pfad));
    manifestObj.stores.centric.dateien += 1;
    manifestObj.stores.centric.bytes += f7bRohInhalt.length;
    manifestObj.summe.dateien += 1;
    manifestObj.summe.bytes += f7bRohInhalt.length;

    const neuesManifestBuf = Buffer.from(`${JSON.stringify(manifestObj, null, 2)}\n`, "utf8");
    const neuesManifestSha = createHash("sha256").update(neuesManifestBuf).digest("hex");
    await writeFile(path.join(manipuliertSich, "MANIFEST.json"), neuesManifestBuf);
    await writeFile(path.join(manipuliertSich, "MANIFEST.sha256"), `${neuesManifestSha}\n`, "utf8");
    await writeFile(path.join(manipuliertSich, "FERTIG"), `FERTIG ${neuesManifestSha}\n`, "utf8");

    expect((await sicherungPruefen(manipuliertSich)).ok).toBe(true);
    await expect(wiederherstellen({
      sicherung: manipuliertSich,
      ziel: manipuliertZiel,
      serverPruefen: false,
      jetzt: new Date(FEST_JETZT_MS + 120_000),
    })).rejects.toThrow(/nie gesichert werden.*f7b%3A/);
    expect(existsSync(path.join(manipuliertZiel, "centric", f7bDateiName))).toBe(false);
  });

  it("hält Prozess-Wächter-Regeln (feste Uhr, kein BOM, einheitliche LF-Zeilenenden) auf allen geänderten Dateien ein", () => {
    const testText = readFileSync(PFADE.eigenerTest, "utf8");
    expect(uhrBefund(testText)).toBe(false);
    expect(betriebstagBefund(testText)).toBe(false);
    expect(kurzliteralBefunde(testText)).toEqual([]);

    for (const pfad of Object.values(PFADE)) {
      expect(existsSync(pfad), `Datei fehlt: ${pfad}`).toBe(true);
      const inhalt = readFileSync(pfad, "utf8");
      expect(inhalt.charCodeAt(0), `BOM in ${pfad}`).not.toBe(0xfeff);
      expect(zeilenendenArt(inhalt).gemischt, `Gemischte Zeilenenden in ${pfad}`).toBe(false);
    }
  });
});
