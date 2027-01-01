/* ==========================================================================
   SURGE-W39 — LOKALE DOKUMENT-SIDECAR-DOCKERFILES & WP:E-26 DSFA (55-F7B / 58)

   Prüft vollständig lokal (ohne Docker-Daemon, ohne externes Netz, ohne
   Roh-EICAR-Literal, prozess-wachen-konform):
     1. Harte Freigabetore bleiben geschlossen (`ALTPLAN_UPLOAD_AN === false`,
        `deploy/compose.dok-lokal.yml` unverändert gültig laut
        `dokSidecarPruefungAusfuehren`).
     2. `deploy/dok-lokal/clamav-lokal/Dockerfile`: Digest-gepinntes Basisbild,
        Non-Root `100:101`, `CLAMAV_NO_FRESHCLAM=true`, `freshclam`-Entfernung
        (0 Egress), `read_only: true`-taugliche Konfiguration (`/tmp` +
        `/run/clamav`, `/var/lib/clamav` nur lesend), `TCPSocket 3310`,
        Healthcheck `clamdscan --ping 1:1`, keine Port-Veröffentlichung,
        Allowlist-Übernahme von `CLAMD_CONF_*`.
     3. `deploy/dok-lokal/ocr-lokal/Dockerfile`: Digest-gepinntes Basisbild,
        Non-Root `1000:1000`, `tesseract` (`deu`) + Poppler (`pdftoppm`,
        `pdfinfo`), Port `8080`, `read_only: true`-tauglich,
        G3-Vorlagenlesbarkeit (`vorlageUnlesbar === []`).
     4. `deploy/dok-lokal/ocr-lokal/server.mjs`:
        - statische Härtung: nur `execFile` mit Array-Argumenten (`shell: false`),
          kein `exec`/`execSync`, kein Netzwerk-Client (0 Egress),
        - Laufzeitvertrag auf Loopback (`GET /health`, `POST /ocr`) inkl.
          `erzeugeSidecarAdapterHook.extrahiereDokument`: Content-Type-,
          Magic-Byte-, Aktiv-PDF-, Größen- (`OCR_MAX_BYTES`), Seiten-
          (`PDF_SEITEN_MAX`), Antwort- (`OCR_MAX_ANTWORT_BYTES`), Parallelitäts-
          und Timeout-Limits (`OCR_TIMEOUT_MS`), fail-closed Fehlercodes,
        - garantierte `/tmp`-Bereinigung im `finally`-Block (0 Temp-Reste auch
          bei Fehlern/Timeouts) und 0 Protokollierung von Dokumentinhalten/PII.
     5. `deploy/dok-lokal/README.md` & `docs/datenschutz/WP-E26-DSFA-ALTPLAN-LOKAL.md`:
        Offline-Build, Digest-Pinning, `clamav-db`-Bereitstellung, Hinweis auf
        `ALTPLAN_UPLOAD_AN=false`, vollständige Art.-35-DSGVO-Arbeitsvorlage
        mit ehrlichem Entwurfsstatus und unausgefüllter Betreiber-Freigabezeile,
        gültige relative Verweise, keine rohen Digests/Fremd-IPs.
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ALTPLAN_UPLOAD_AN,
  DSFA_LOKAL_VORBEHALT_HINWEIS,
  erzeugeAltplanUploadHandler,
} from "../server/funktionen/altplan-upload.mjs";
import { erzeugeSidecarAdapterHook } from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import { crc32 } from "../server/lib/intelligence/upload/metadaten.mjs";
import { dokSidecarPruefungAusfuehren } from "../werkzeug/dok-sidecar-pruefung.mjs";
import { vorlageUnlesbar } from "../werkzeug/release-pruefung.mjs";

function zeilenendenArt(text) {
  const crlf = (text.match(/\r\n/g) || []).length;
  const lf = (text.match(/\n/g) || []).length - crlf;
  const einzel = (text.match(/\r(?!\n)/g) || []).length;
  return { crlf, lf, einzel, gemischt: einzel > 0 || (crlf > 0 && lf > 0) };
}

function betriebstagBefund(text) {
  if (!/\bbetriebstag\(\s*\)/.test(text)) return false;
  return !/useFakeTimers|setSystemTime/.test(text);
}

function uhrBefund(text) {
  if (/zeit-ok:/.test(text)) return false;
  if (/useFakeTimers|setSystemTime|stubGlobal\(\s*["']Date/.test(text)) return false;
  return /Date\.now\(\)|new Date\(\)/.test(text);
}

function kurzliteralBefunde(text) {
  const r = [];
  text.split(/\r?\n/).forEach((z, i) => {
    if (/not\.toContain\(\s*(["'`])[^"'`]{1,3}\1\s*\)/.test(z) && !/kollision-ok:/.test(z)) r.push(i + 1);
  });
  return r;
}

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PFADE = Object.freeze({
  compose: path.join(WURZEL, "deploy", "compose.dok-lokal.yml"),
  clamDockerfile: path.join(WURZEL, "deploy", "dok-lokal", "clamav-lokal", "Dockerfile"),
  ocrDockerfile: path.join(WURZEL, "deploy", "dok-lokal", "ocr-lokal", "Dockerfile"),
  ocrServer: path.join(WURZEL, "deploy", "dok-lokal", "ocr-lokal", "server.mjs"),
  dokReadme: path.join(WURZEL, "deploy", "dok-lokal", "README.md"),
  dsfa: path.join(WURZEL, "docs", "datenschutz", "WP-E26-DSFA-ALTPLAN-LOKAL.md"),
  eigenerTest: path.join(WURZEL, "pruefungen", "surge-w39-dok-sidecar-docker.test.js"),
});

const SAUBER_PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n", "latin1");
const AKTIV_PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/OpenAction<</S/JavaScript/JS(x)>>>>endobj\n%%EOF\n", "latin1");
const AKTIV_HEX_PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/OpenAction<</S/J#61vaScript>>>>endobj\n%%EOF\n", "latin1");
const bauePngChunk = (typ, daten) => {
  const payload = Buffer.concat([Buffer.from(typ, "ascii"), daten]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc32(payload), 0);
  const len = Buffer.alloc(4); len.writeUInt32BE(daten.length, 0);
  return Buffer.concat([len, payload, c]);
};
const baueGueltigesPng = () => {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(1, 0); ihdr.writeUInt32BE(1, 4); ihdr[8] = 8; ihdr[9] = 2;
  const idat = Buffer.from([0x78, 0x9c, 0x63, 0x60, 0x60, 0x60, 0x00, 0x00, 0x00, 0x04, 0x00, 0x01]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), bauePngChunk("IHDR", ihdr), bauePngChunk("IDAT", idat), bauePngChunk("IEND", Buffer.alloc(0))]);
};
const jpegSeg = (m, p) => Buffer.concat([Buffer.from([0xff, m, ((p.length + 2) >>> 8) & 0xff, (p.length + 2) & 0xff]), p]);
const baueGueltigesJpeg = () => Buffer.concat([
  Buffer.from([0xff, 0xd8]),
  jpegSeg(0xe0, Buffer.concat([Buffer.from("JFIF\0", "ascii"), Buffer.from([1, 1, 0, 0, 1, 0, 1, 0, 0])])),
  jpegSeg(0xdb, Buffer.concat([Buffer.from([0x00]), Buffer.alloc(64, 1)])),
  jpegSeg(0xc4, Buffer.from([0x00, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x05])),
  jpegSeg(0xc0, Buffer.from([8, 0, 1, 0, 1, 1, 1, 0x11, 0])),
  jpegSeg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
  Buffer.from([0x00, 0xff, 0xd9]),
]);
const SAUBER_PNG = baueGueltigesPng();
const SAUBER_JPEG = baueGueltigesJpeg();

const TSV_KOPF = "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext";
const baueTsvZeile = (wort, left = 40, top = 80, conf = 94) =>
  `5\t1\t1\t1\t1\t1\t${left}\t${top}\t120\t22\t${conf}\t${wort}`;

function pruefeMarkdownVerweiseUndHygiene(dateiPfad) {
  const inhalt = readFileSync(dateiPfad, "utf8");
  const verzeichnis = path.dirname(dateiPfad);
  const kaputteVerweise = [];
  for (const [, ziel] of inhalt.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^(?:https?:|mailto:|#)/.test(ziel)) continue;
    const ohneAnker = ziel.split("#")[0];
    if (!ohneAnker) continue;
    if (!existsSync(path.resolve(verzeichnis, ohneAnker))) {
      kaputteVerweise.push(ziel);
    }
  }
  expect(kaputteVerweise, `Kaputte Verweise in ${dateiPfad}`).toEqual([]);
  const fremdeIps = [...inhalt.matchAll(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g)]
    .map((m) => m[0])
    .filter((ip) => ip !== "127.0.0.1" && ip !== "0.0.0.0");
  expect(fremdeIps, `Fremde IP-Adressen in ${dateiPfad}`).toEqual([]);
  expect(inhalt).not.toMatch(/sha256:[0-9a-f]{64}/i);
  return inhalt;
}

describe("SURGE-W39: Harte Tore & Prozess-Wächter-Konformität", () => {
  it("hält ALTPLAN_UPLOAD_AN geschlossen und deploy/compose.dok-lokal.yml voll konform", async () => {
    expect(ALTPLAN_UPLOAD_AN).toBe(false);
    const erg = await dokSidecarPruefungAusfuehren({
      composePfad: PFADE.compose,
      overlay: true,
    });
    expect(erg.ok).toBe(true);
    expect(erg.exitCode).toBe(0);
    expect(erg.compose.verletzungen).toEqual([]);
  });

  it("erfüllt alle prozess-wachen-Regeln in dieser Testdatei und allen neuen Textdateien", () => {
    const testQuelltext = readFileSync(PFADE.eigenerTest, "utf8");
    expect(uhrBefund(testQuelltext)).toBe(false);
    expect(betriebstagBefund(testQuelltext)).toBe(false);
    expect(kurzliteralBefunde(testQuelltext)).toEqual([]);

    for (const pfad of Object.values(PFADE)) {
      expect(existsSync(pfad), `Pflichtdatei fehlt: ${pfad}`).toBe(true);
      const roh = readFileSync(pfad, "utf8");
      expect(roh.charCodeAt(0), `BOM in ${pfad}`).not.toBe(0xfeff);
      expect(zeilenendenArt(roh).gemischt, `Gemischte Zeilenenden in ${pfad}`).toBe(false);
    }
  });
});

describe("SURGE-W39: Container-Vertragsprüfung clamav-lokal/Dockerfile & ocr-lokal/Dockerfile", () => {
  it("härtet clamav-lokal/Dockerfile exakt passend zu deploy/compose.dok-lokal.yml", () => {
    const df = readFileSync(PFADE.clamDockerfile, "utf8");
    const fromZeilen = df.split("\n").filter((z) => /^FROM\s+/i.test(z.trim()));
    expect(fromZeilen.length).toBeGreaterThanOrEqual(1);
    for (const z of fromZeilen) {
      expect(z).toMatch(/^FROM\s+[a-z0-9._/-]+(?::[a-z0-9._-]+)?@sha256:[0-9a-f]{64}(?:\s+AS\s+[a-z0-9_-]+)?$/i);
      expect(z).not.toMatch(/:latest\b/i);
    }

    // Non-root 100:101 passend zu compose user: "100:101"
    expect(df).toMatch(/^USER\s+100:101\s*$/m);

    // Kein freshclam / kein Egress
    expect(df).toMatch(/CLAMAV_NO_FRESHCLAM="true"|CLAMAV_NO_FRESHCLAM=true/);
    expect(df).toMatch(/CLAMAV_NO_MILTERD="true"|CLAMAV_NO_MILTERD=true/);
    expect(df).toMatch(/rm\s+-f[^\n]*freshclam/);
    expect(df).not.toMatch(/\bapk\s+add\b[^\n]*\b(?:curl|wget|openssh|socat|netcat-openbsd)\b/i);

    // Read-only-tauglich: /var/lib/clamav (ro), /tmp & /run/clamav (tmpfs), Port 3310, kein /var/log-Schreiben
    expect(df).toContain("DatabaseDirectory /var/lib/clamav");
    expect(df).toContain("TemporaryDirectory /tmp");
    expect(df).toContain("PidFile /run/clamav/clamd.pid");
    expect(df).toContain("LocalSocket /run/clamav/clamd.sock");
    expect(df).toContain("TCPSocket 3310");
    expect(df).not.toMatch(/^\s*LogFile\s+\/var\/log/m);
    expect(df).toMatch(/^EXPOSE\s+3310\s*$/m);

    // Alle CLAMD_CONF_*-Schlüssel aus deploy/compose.dok-lokal.yml sind abgedeckt
    for (const key of [
      "MaxFileSize",
      "MaxScanSize",
      "StreamMaxLength",
      "MaxRecursion",
      "MaxFiles",
      "ReadTimeout",
      "CommandReadTimeout",
    ]) {
      expect(df, `CLAMD_CONF_${key}`).toContain(key);
    }

    // Healthcheck exakt clamdscan --ping 1:1
    expect(df).toMatch(/HEALTHCHECK[^\n]*CMD\s+\[\s*"clamdscan"\s*,\s*"--ping"\s*,\s*"1:1"\s*\]/);

    // Keine verbotenen Schalter oder Optionen
    expect(df).not.toMatch(/ALTPLAN_UPLOAD_AN|CENTRIC_ALTPLAN_UPLOAD_LOKAL|NODE_OPTIONS/);
  });

  it("härtet ocr-lokal/Dockerfile exakt passend zu deploy/compose.dok-lokal.yml und G3-Grammatik", () => {
    const df = readFileSync(PFADE.ocrDockerfile, "utf8");
    expect(vorlageUnlesbar(df, "dockerfile")).toEqual([]);

    const fromZeilen = df.split("\n").filter((z) => /^FROM\s+/i.test(z.trim()));
    expect(fromZeilen.length).toBeGreaterThanOrEqual(1);
    for (const z of fromZeilen) {
      expect(z).toMatch(/^FROM\s+node:22-alpine@sha256:[0-9a-f]{64}(?:\s+AS\s+[a-z0-9_-]+)?$/i);
      expect(z).not.toMatch(/:latest\b/i);
    }

    // Tesseract (deu) + Poppler (pdftoppm, pdfinfo), kein curl/ssh-Nachladen
    expect(df).toMatch(/\btesseract-ocr\b/);
    expect(df).toMatch(/\btesseract-ocr-data-deu\b/);
    expect(df).toMatch(/\bpoppler-utils\b/);
    expect(df).not.toMatch(/\bapk\s+add\b[^\n]*\b(?:curl|openssh|socat|netcat-openbsd)\b/i);

    // Non-root 1000:1000, Port 8080, NODE_ENV=production und Limits analog compose.dok-lokal.yml
    expect(df).toMatch(/^USER\s+1000:1000\s*$/m);
    expect(df).toMatch(/^EXPOSE\s+8080\s*$/m);
    expect(df).toMatch(/\bNODE_ENV=production\b/);
    expect(df).toMatch(/\bOMP_THREAD_LIMIT=1\b/);
    expect(df).toMatch(/\bTESSERACT_LANG=deu\b/);
    expect(df).toMatch(/\bPDF_SEITEN_MAX=20\b/);
    expect(df).toMatch(/\bOCR_TIMEOUT_MS=30000\b/);
    expect(df).toMatch(/\bOCR_MAX_BYTES=10485760\b/);
    expect(df).toMatch(/\bOCR_MAX_ANTWORT_BYTES=2097152\b/);
    expect(df).toMatch(/^CMD\s+\["node",\s*"server\.mjs"\]\s*$/m);
    expect(df).toMatch(/HEALTHCHECK[^\n]*127\.0\.0\.1:8080\/health/);
    expect(df).not.toMatch(/ALTPLAN_UPLOAD_AN|CENTRIC_ALTPLAN_UPLOAD_LOKAL|NODE_OPTIONS/);
  });
});

describe("SURGE-W39: ocr-lokal/server.mjs Statische Härtung & Laufzeit-Vertrag", () => {
  let tmpWurzel;
  const laufendeServer = [];

  beforeEach(() => {
    tmpWurzel = mkdtempSync(path.join(tmpdir(), "w39-ocr-tmp-"));
  });

  afterEach(async () => {
    while (laufendeServer.length > 0) {
      const srv = laufendeServer.pop();
      await srv.schliessen();
    }
    if (tmpWurzel && existsSync(tmpWurzel)) {
      rmSync(tmpWurzel, { recursive: true, force: true });
    }
  });

  async function starteTestOcrServer(opts = {}) {
    const mod = await import("../deploy/dok-lokal/ocr-lokal/server.mjs");
    const instanz = mod.erzeugeOcrServer({
      tmpWurzel,
      logger: () => {},
      ...opts,
    });
    const info = await instanz.starten({ host: "127.0.0.1", port: 0 });
    laufendeServer.push(instanz);
    return {
      ...mod,
      instanz,
      port: info.port,
      ocrUrl: `http://127.0.0.1:${info.port}/ocr`,
      healthUrl: `http://127.0.0.1:${info.port}/health`,
    };
  }

  it("nutzt ausschließlich execFile ohne Shell und enthält keinen Egress-/Eval-Code", () => {
    const quelltext = readFileSync(PFADE.ocrServer, "utf8");
    expect(quelltext).toMatch(/import\s*\{\s*execFile\s*\}\s*from\s*"node:child_process"/);
    expect(quelltext).not.toMatch(/from\s*["'](?:node:)?child_process["'][^\n]*\b(?:exec|execSync|spawn|spawnSync|fork)\b/);
    expect(quelltext).toContain("shell: false");
    expect(quelltext).not.toMatch(/(?<!\.)\b(?:exec|execSync|execFileSync|spawn|spawnSync|fork)\s*\(/);
    expect(quelltext).not.toMatch(/child_process\s*\.\s*(?:exec|execSync|spawn|spawnSync|fork)\b/);
    expect(quelltext).not.toMatch(/shell\s*:\s*true/);
    expect(quelltext).not.toMatch(/\beval\s*\(|\bnew\s+Function\s*\(/);
    expect(quelltext).not.toMatch(/\bfetch\s*\(|\bhttps?\.(?:request|get)\s*\(|\bnet\.(?:connect|createConnection)\s*\(/);
    expect(quelltext).not.toMatch(/\bCENTRIC_[A-Z0-9_]+/);
  });

  it("validiert Umgebungsvariablen in leseOcrKonfig strikt fail-closed", async () => {
    const { leseOcrKonfig, OCR_STANDARD_GRENZEN } = await import("../deploy/dok-lokal/ocr-lokal/server.mjs");
    const standard = leseOcrKonfig({});
    expect(standard).toMatchObject({
      port: 8080,
      sprache: "deu",
      pdfSeitenMax: OCR_STANDARD_GRENZEN.pdfSeitenMax,
      timeoutMs: OCR_STANDARD_GRENZEN.timeoutMs,
      maxBytes: OCR_STANDARD_GRENZEN.maxBytes,
      maxAntwortBytes: OCR_STANDARD_GRENZEN.maxAntwortBytes,
      erlaubteMimes: [
        "application/pdf",
        "image/png",
        "image/jpeg",
        "image/webp",
        "image/tiff",
        "image/bmp",
        "image/heic",
        "image/heif",
      ],
    });

    for (const ungueltigeEnv of [
      { TESSERACT_LANG: "deu;id" },
      { TESSERACT_LANG: "../deu" },
      { PDF_SEITEN_MAX: "0" },
      { PDF_SEITEN_MAX: "101" },
      { PDF_SEITEN_MAX: "zwanzig" },
      { OCR_TIMEOUT_MS: "50" },
      { OCR_TIMEOUT_MS: "999999" },
      { OCR_MAX_BYTES: "0" },
      { OCR_MAX_BYTES: "999999999" },
      { OCR_MAX_ANTWORT_BYTES: "100" },
      { OCR_ERLAUBTE_MIMES: "text/html" },
      { PORT: "70000" },
    ]) {
      expect(() => leseOcrKonfig(ungueltigeEnv), JSON.stringify(ungueltigeEnv)).toThrow();
    }
  });

  it("bedient GET /health ohne Versions-/Pfad-Leaks und weist falsche Methoden/Pfade ab", async () => {
    const { ocrUrl, healthUrl } = await starteTestOcrServer({
      ausfuehren: async () => ({ code: 0, stdout: "", stderr: "" }),
    });

    const healthRes = await fetch(healthUrl);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get("content-type")).toContain("application/json");
    expect(healthRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(healthRes.headers.get("cache-control")).toBe("no-store");
    const healthJson = await healthRes.json();
    expect(healthJson).toEqual({ ok: true });

    const postHealth = await fetch(healthUrl, { method: "POST" });
    expect(postHealth.status).toBe(405);
    expect(postHealth.headers.get("allow")).toBe("GET");

    const getOcr = await fetch(ocrUrl, { method: "GET" });
    expect(getOcr.status).toBe(405);
    expect(getOcr.headers.get("allow")).toBe("POST");

    const mitQuery = await fetch(`${ocrUrl}?debug=1`, {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: SAUBER_PNG,
    });
    expect(mitQuery.status).toBe(404);

    const unbekannt = await fetch(`${healthUrl}/../geheim`);
    expect(unbekannt.status).toBe(404);
  });

  it("erzwingt Content-Type-, Magic-Byte-, Aktiv-PDF- und Größenlimits vor jedem Kindprozess", async () => {
    let aufrufe = 0;
    const { ocrUrl } = await starteTestOcrServer({
      konfig: { maxBytes: 128 },
      ausfuehren: async () => {
        aufrufe += 1;
        return { code: 0, stdout: "", stderr: "" };
      },
    });

    // Unzulässige Content-Types -> 415
    for (const mime of ["text/html", "image/svg+xml", "application/octet-stream", ""]) {
      const res = await fetch(ocrUrl, {
        method: "POST",
        headers: mime ? { "content-type": mime } : {},
        body: SAUBER_PNG,
      });
      expect(res.status, mime).toBe(415);
    }

    // MIME-Spoofing (Header vs. Magic-Bytes) -> 415
    const spoofPdf = await fetch(ocrUrl, {
      method: "POST",
      headers: { "content-type": "application/pdf" },
      body: SAUBER_PNG,
    });
    expect(spoofPdf.status).toBe(415);

    const spoofPng = await fetch(ocrUrl, {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: SAUBER_PDF,
    });
    expect(spoofPng.status).toBe(415);

    const spoofJpg = await fetch(ocrUrl, {
      method: "POST",
      headers: { "content-type": "image/jpeg" },
      body: SAUBER_PNG,
    });
    expect(spoofJpg.status).toBe(415);

    // Aktive PDF-Inhalte (auch #xx-verschleiert) -> 422
    for (const boesesPdf of [AKTIV_PDF, AKTIV_HEX_PDF]) {
      const res = await fetch(ocrUrl, {
        method: "POST",
        headers: { "content-type": "application/pdf" },
        body: boesesPdf,
      });
      expect(res.status).toBe(422);
      const daten = await res.json();
      expect(daten.code).toBe("OCR_AKTIVER_INHALT");
    }

    // Leerer Body -> 400, Übergröße -> 413
    const leer = await fetch(ocrUrl, {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: Buffer.alloc(0),
    });
    expect(leer.status).toBe(400);

    const zuGross = await fetch(ocrUrl, {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: Buffer.concat([SAUBER_PNG, Buffer.alloc(200, 0x41)]),
    });
    expect(zuGross.status).toBe(413);

    expect(aufrufe).toBe(0);
    expect(readdirSync(tmpWurzel)).toEqual([]);
  });

  it("verarbeitet PNG/JPEG und mehrseitige PDFs per Array-execFile, integriert mit sidecar.mjs und räumt /tmp restlos auf", async () => {
    const protokoll = [];
    const aufrufe = [];
    const sensiblerText = "Anna Weberknecht DE89 3704 0044 0532 0130 00";

    const { ocrUrl } = await starteTestOcrServer({
      konfig: { pdfSeitenMax: 5 },
      logger: (eintrag) => protokoll.push(eintrag),
      ausfuehren: async (binaer, args, opts) => {
        aufrufe.push({ binaer, args: [...args], shell: opts?.shell });
        if (binaer === "pdfinfo") {
          return { code: 0, stdout: "Title:          Altplan\nEncrypted:      no\nPages:          2\n", stderr: "" };
        }
        if (binaer === "pdftoppm") {
          const praefix = args[args.length - 1];
          await writeFile(`${praefix}-1.png`, SAUBER_PNG);
          await writeFile(`${praefix}-2.png`, SAUBER_PNG);
          return { code: 0, stdout: "", stderr: "" };
        }
        if (binaer === "tesseract") {
          const quellPfad = args[0];
          const wort = quellPfad.endsWith("-2.png") ? "Nachtschicht" : sensiblerText;
          return {
            code: 0,
            stdout: `${TSV_KOPF}\n${baueTsvZeile(wort)}\n`,
            stderr: "Tesseract Open Source OCR Engine /tmp/geheimer-pfad",
          };
        }
        throw new Error(`Unerwartetes Binärprogramm: ${binaer}`);
      },
    });

    const hook = erzeugeSidecarAdapterHook({
      konfig: { ocrUrl },
      fristMs: 3_000,
    });

    // 1. PNG über echten Sidecar-Hook
    const pngErg = await hook.extrahiereDokument({ mime: "image/png", bytes: SAUBER_PNG });
    expect(pngErg).toMatchObject({
      verwendet: true,
      rueckfall: false,
      pruefart: "ocr_sidecar",
      ergebnis: { format: "tsv", quelle: "ocr_sidecar" },
    });
    expect(pngErg.ergebnis.inhalt).toContain("Anna Weberknecht");

    // 2. Mehrseitiges PDF über echten Sidecar-Hook (pdfinfo -> pdftoppm -> 2x tesseract)
    const pdfErg = await hook.extrahiereDokument({ mime: "application/pdf", bytes: SAUBER_PDF });
    expect(pdfErg).toMatchObject({
      verwendet: true,
      rueckfall: false,
      pruefart: "ocr_sidecar",
      ergebnis: { format: "tsv", quelle: "ocr_sidecar" },
    });
    expect(pdfErg.ergebnis.inhalt).toContain("Anna Weberknecht");
    expect(pdfErg.ergebnis.inhalt).toContain("Nachtschicht");
    // Zweite Seite trägt page_num = 2 und verschobenes top (> 80)
    const datenZeilen = pdfErg.ergebnis.inhalt.split("\n").slice(1);
    expect(datenZeilen).toHaveLength(2);
    expect(datenZeilen[0].split("\t")[1]).toBe("1");
    expect(datenZeilen[1].split("\t")[1]).toBe("2");
    expect(Number(datenZeilen[1].split("\t")[7])).toBeGreaterThan(Number(datenZeilen[0].split("\t")[7]));

    // Alle Aufrufe liefen als Array ohne Shell; keine Temp-Reste; kein PII im Logger
    expect(aufrufe.map((a) => a.binaer)).toEqual(["tesseract", "pdfinfo", "pdftoppm", "tesseract", "tesseract"]);
    for (const a of aufrufe) {
      expect(Array.isArray(a.args)).toBe(true);
      expect(a.args.every((x) => typeof x === "string")).toBe(true);
    }
    expect(readdirSync(tmpWurzel)).toEqual([]);
    expect(JSON.stringify(protokoll)).not.toContain("Weberknecht");
    expect(JSON.stringify(protokoll)).not.toContain("DE89");
    expect(JSON.stringify(protokoll)).not.toContain("geheimer-pfad");
  });

  it("weist PDF-Seitenlimit, verschlüsselte PDFs, Timeouts, Tool-Fehler und übergroße Antworten ohne Leaks oder Temp-Reste ab", async () => {
    const protokoll = [];

    // 1. PDF_SEITEN_MAX überschritten -> 422 OCR_SEITENLIMIT vor pdftoppm/tesseract
    let ppmOderTessAufgerufen = false;
    const seitenSrv = await starteTestOcrServer({
      konfig: { pdfSeitenMax: 3 },
      logger: (e) => protokoll.push(e),
      ausfuehren: async (binaer) => {
        if (binaer === "pdfinfo") {
          return { code: 0, stdout: "Encrypted: no\nPages: 4\n", stderr: "" };
        }
        ppmOderTessAufgerufen = true;
        return { code: 0, stdout: "", stderr: "" };
      },
    });
    const rSeiten = await fetch(seitenSrv.ocrUrl, {
      method: "POST",
      headers: { "content-type": "application/pdf" },
      body: SAUBER_PDF,
    });
    expect(rSeiten.status).toBe(422);
    expect(await rSeiten.json()).toEqual({ ok: false, code: "OCR_SEITENLIMIT" });
    expect(ppmOderTessAufgerufen).toBe(false);
    expect(readdirSync(tmpWurzel)).toEqual([]);

    // 2. Verschlüsseltes PDF -> 422 OCR_VERSCHLUESSELT
    const encSrv = await starteTestOcrServer({
      ausfuehren: async () => ({ code: 0, stdout: "Encrypted: yes (print:no copy:no)\nPages: 1\n", stderr: "" }),
    });
    const rEnc = await fetch(encSrv.ocrUrl, {
      method: "POST",
      headers: { "content-type": "application/pdf" },
      body: SAUBER_PDF,
    });
    expect(rEnc.status).toBe(422);
    expect(await rEnc.json()).toEqual({ ok: false, code: "OCR_VERSCHLUESSELT" });
    expect(readdirSync(tmpWurzel)).toEqual([]);

    // 3. Timeout in Tesseract -> 504 OCR_ZEITUEBERSCHREITUNG ohne Pfad-/Stderr-Leak
    const timeoutSrv = await starteTestOcrServer({
      konfig: { timeoutMs: 150 },
      ausfuehren: async (_binaer, _args, opts) => new Promise((_resolve, reject) => {
        const t = setTimeout(() => {
          const err = new Error("ETIMEDOUT /tmp/ocr-geheim/eingabe.png Anna Musterfrau");
          err.killed = true;
          err.code = "ETIMEDOUT";
          reject(err);
        }, Math.min(opts?.fristMs || 150, 60));
        if (typeof t.unref === "function") t.unref();
      }),
    });
    const rTimeout = await fetch(timeoutSrv.ocrUrl, {
      method: "POST",
      headers: { "content-type": "image/jpeg" },
      body: SAUBER_JPEG,
    });
    expect(rTimeout.status).toBe(504);
    const txtTimeout = await rTimeout.text();
    expect(JSON.parse(txtTimeout)).toEqual({ ok: false, code: "OCR_ZEITUEBERSCHREITUNG" });
    expect(txtTimeout).not.toContain("ocr-geheim");
    expect(txtTimeout).not.toContain("Musterfrau");
    expect(readdirSync(tmpWurzel)).toEqual([]);

    // 4. Übergroße OCR-Antwort (> maxAntwortBytes) und NUL-Byte -> fail-closed 502, Temp-Verzeichnis leer
    const bigSrv = await starteTestOcrServer({
      konfig: { maxAntwortBytes: 512 },
      ausfuehren: async () => ({
        code: 0,
        stdout: `${TSV_KOPF}\n${baueTsvZeile("X".repeat(800))}\n`,
        stderr: "",
      }),
    });
    const rBig = await fetch(bigSrv.ocrUrl, {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: SAUBER_PNG,
    });
    expect(rBig.status).toBe(502);
    expect(await rBig.json()).toEqual({ ok: false, code: "OCR_ANTWORT_ZU_GROSS" });
    expect(readdirSync(tmpWurzel)).toEqual([]);

    const nulSrv = await starteTestOcrServer({
      ausfuehren: async () => ({
        code: 0,
        stdout: `${TSV_KOPF}\n${baueTsvZeile("Wort\0Injektion")}\n`,
        stderr: "",
      }),
    });
    const rNul = await fetch(nulSrv.ocrUrl, {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: SAUBER_PNG,
    });
    expect(rNul.status).toBe(502);
    expect(await rNul.json()).toEqual({ ok: false, code: "OCR_AUSGABE_UNGUELTIG" });
    expect(readdirSync(tmpWurzel)).toEqual([]);

    // 5. Parallelitätsgrenze (maxGleichzeitig: 1) -> zweiter paralleler Aufruf liefert 503 OCR_AUSGELASTET
    let freigebenErster;
    const busySrv = await starteTestOcrServer({
      konfig: { maxGleichzeitig: 1 },
      ausfuehren: async () => new Promise((done) => {
        freigebenErster = () => done({ code: 0, stdout: `${TSV_KOPF}\n${baueTsvZeile("Schicht")}\n`, stderr: "" });
      }),
    });
    const p1 = fetch(busySrv.ocrUrl, {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: SAUBER_PNG,
    });
    while (!freigebenErster) {
      await new Promise((r) => setTimeout(r, 5));
    }
    const rBusy = await fetch(busySrv.ocrUrl, {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: SAUBER_PNG,
    });
    expect(rBusy.status).toBe(503);
    expect(await rBusy.json()).toEqual({ ok: false, code: "OCR_AUSGELASTET" });
    freigebenErster();
    expect((await p1).status).toBe(200);
    expect(readdirSync(tmpWurzel)).toEqual([]);
    expect(JSON.stringify(protokoll)).not.toContain("Musterfrau");
  });
});

describe("SURGE-W39: deploy/dok-lokal/README.md & docs/datenschutz/WP-E26-DSFA-ALTPLAN-LOKAL.md", () => {
  it("dokumentiert Offline-Build, Digest-Pinning, ClamAV-DB und ALTPLAN_UPLOAD_AN=false in deploy/dok-lokal/README.md", () => {
    const readme = pruefeMarkdownVerweiseUndHygiene(PFADE.dokReadme);
    for (const pflichtBegriff of [
      "ALTPLAN_UPLOAD_AN",
      "false",
      "CLAMAV_DIGEST",
      "OCR_LOKAL_DIGEST",
      "pull_policy: never",
      "clamav-db",
      "/var/lib/clamav:ro",
      "CLAMAV_NO_FRESHCLAM",
      "dok-isoliert",
      "dok-sidecar-pruefung.mjs",
      "WP-E26-DSFA-ALTPLAN-LOKAL.md",
    ]) {
      expect(readme, `Begriff fehlt in README.md: ${pflichtBegriff}`).toContain(pflichtBegriff);
    }
  });

  it("enthält eine vollständige, ehrliche Art.-35-DSGVO-Arbeitsvorlage ohne vorgetäuschte Betreiber-Unterschrift", () => {
    const dsfa = pruefeMarkdownVerweiseUndHygiene(PFADE.dsfa);

    // Pflichtbestandteile gem. Art. 35 Abs. 7 lit. a–d DSGVO & lokale Pipeline-Fakten
    for (const pflichtAbschnitt of [
      "Art. 35",
      "55-F7B",
      "E-26",
      "ALTPLAN_UPLOAD_AN",
      "Art. 9",
      "Systematische Beschreibung",
      "Notwendigkeit und Verhältnismäßigkeit",
      "Risikobewertung",
      "Abhilfemaßnahmen",
      "Restrisik",
      "Datenschutzbeauftragte",
      "Betriebsrat",
      "Art. 36",
      "dok-isoliert",
      "clamav-lokal",
      "ocr-lokal",
      "schwaerzung.mjs",
      "24",
      "7 Tage",
    ]) {
      expect(dsfa, `Pflichtinhalt fehlt in DSFA: ${pflichtAbschnitt}`).toContain(pflichtAbschnitt);
    }

    // Ehrlicher Entwurfsstatus & offene Freigabezeile (keine vorgetäuschte Freigabe!)
    expect(dsfa).toMatch(/ENTWURF|ARBEITSVORLAGE/);
    expect(dsfa).toMatch(/NICHT FREIGEGEBEN|noch nicht[^\n]*unterzeichnet/i);
    expect(dsfa).toMatch(/\[\s\]\s*(?:\*\*)?FREIGEGEBEN UNTER AUFLAGEN/);
    expect(dsfa).toMatch(/Unterschrift\s*\/\s*Freigabe\s+des\s+Betreibers|Freigabezeile/i);
    expect(dsfa).not.toMatch(/\[x\]\s*(?:\*\*)?FREIGEGEBEN\b/i);
  });

  it("dimensioniert Memory-, Swap-, CPU- und PID-Limits in deploy/compose.dok-lokal.yml passend zu 6,2 GB freiem VPS-RAM (SURGE-W138)", () => {
    const compose = readFileSync(PFADE.compose, "utf8");
    expect(vorlageUnlesbar(compose, "compose")).toEqual([]);

    const teile = compose.split(/^ {2}(?=[a-z0-9-]+:\s*$)/m);
    const clamBlk = teile.find((t) => t.startsWith("clamav:")) || "";
    const ocrBlk = teile.find((t) => t.startsWith("ocr-lokal:")) || "";

    // ClamAV-Sidecar: 1536m fuer in-memory Signaturdatenbank, 0 Zusatz-Swap, 1.0 vCPU, 64 PIDs
    expect(clamBlk).toMatch(/^ {4}mem_limit:\s*1536m$/m);
    expect(clamBlk).toMatch(/^ {4}memswap_limit:\s*1536m$/m);
    expect(clamBlk).toMatch(/^ {4}cpus:\s*"1\.0"$/m);
    expect(clamBlk).toMatch(/^ {4}pids_limit:\s*64$/m);
    expect(clamBlk).not.toMatch(/^ {4}deploy:/m);

    // OCR-Sidecar: 768m fuer Single-Worker Tesseract/Poppler, 0 Zusatz-Swap, 1.0 vCPU, 64 PIDs
    expect(ocrBlk).toMatch(/^ {4}mem_limit:\s*768m$/m);
    expect(ocrBlk).toMatch(/^ {4}memswap_limit:\s*768m$/m);
    expect(ocrBlk).toMatch(/^ {4}cpus:\s*"1\.0"$/m);
    expect(ocrBlk).toMatch(/^ {4}pids_limit:\s*64$/m);
    expect(ocrBlk).not.toMatch(/^ {4}deploy:/m);

    // Gesamtbudget der beiden Sidecars (2304 MiB = 2,25 GiB) + App (2048 MiB) + Caddy (256 MiB) = 4608 MiB < 6,2 GB frei
    const clamMb = Number((clamBlk.match(/^ {4}mem_limit:\s*(\d+)m$/m) || [])[1]);
    const ocrMb = Number((ocrBlk.match(/^ {4}mem_limit:\s*(\d+)m$/m) || [])[1]);
    expect(clamMb + ocrMb).toBe(2304);
    expect(clamMb + ocrMb + 2048 + 256).toBeLessThan(6188);
  });

  it("kennzeichnet O-5 im Standard-Lokalmodus transparent und sperrt mit erzwingeDsfaLokal fail-closed (SURGE-W138)", async () => {
    const tmpDaten = mkdtempSync(path.join(tmpdir(), "w138-o5-daten-"));
    const altEnv = {
      daten: process.env.CENTRIC_DATEN,
      ablage: process.env.CENTRIC_ABLAGE,
      pfeffer: process.env.CENTRIC_PFEFFER,
      lokal: process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL,
    };
    try {
      process.env.CENTRIC_DATEN = tmpDaten;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = "pfeffer-nur-w138-o5-test-0123456789";
      delete process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL;

      const { getStore } = await import("../server/lib/ablage.mjs");
      const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
      const { kontoSchreiben } = await import("../server/lib/konten.mjs");
      const { ablageSchluessel } = await import("../server/lib/codes.mjs");
      const datenHandler = (await import("../server/funktionen/daten.mjs")).default;
      const { erzeugeSpeicherAttrappe } = await import("../server/lib/intelligence/quarantaene/speicher.mjs");

      const store = () => getStore({ name: "centric", consistency: "strong" });
      await bestandSchreiben(store(), "w138o5", {
        version: 9,
        mandanten: [{
          id: "m-w138",
          name: "Betrieb W138",
          einheiten: [{ id: "e1" }],
          dienstarten: [{ id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00" }],
          personen: [{
            id: "lt",
            vorname: "Klara",
            nachname: "Testleitung",
            rolle: "leitung",
            personalnummer: "7001",
            bereich: "ALLE",
            zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
          }],
          abweichungen: {},
          abwesenheiten: [],
          nachrichten: [],
          notrufe: [],
          anfragen: [],
          einstellungen: {},
        }],
      }, { durch: "Pruefung" });

      await kontoSchreiben(store(), ablageSchluessel("W138-O5LT-0001"), {
        name: "Leitung W138",
        bestand: "w138o5",
        rolle: "leitung",
        person: "lt",
        betrieb: 0,
        mandantId: "m-w138",
        angelegt: "2026-01-01T00:00:00.000Z",
      });

      const wirt = "127.0.0.1:3000";
      let seq = 0;
      const ruf = async (h, pfad, { methode = "GET", token, contentType, body } = {}) => {
        seq += 1;
        const kopf = { host: wirt, "x-forwarded-for": `10.138.0.${seq}` };
        if (methode === "POST") kopf.origin = `http://${wirt}`;
        if (contentType) kopf["content-type"] = contentType;
        if (token) kopf.authorization = `Bearer ${token}`;
        const res = await h(new Request(`http://${wirt}${pfad}`, {
          method: methode,
          headers: kopf,
          body: methode === "POST" ? body : undefined,
        }), {});
        const text = await res.text();
        return { http: res.status, daten: JSON.parse(text), text };
      };

      const login = await ruf(datenHandler, "/api/anmelden", {
        methode: "POST",
        contentType: "application/json",
        body: JSON.stringify({ zugangscode: "W138-O5LT-0001" }),
      });
      expect(login.http).toBe(200);
      const token = login.daten.token;

      // 1. Standard-Lokalmodus (kompatibel zu W03/W17): uploadBereit=true, aber expliziter DSFA-Vorbehaltshinweis
      const hVorbehalt = erzeugeAltplanUploadHandler({
        store,
        lokalModus: true,
        werkzeugProbe: null,
        speicher: erzeugeSpeicherAttrappe(),
        audit: () => {},
      });
      const stVorbehalt = await ruf(hVorbehalt, "/api/altplan-upload/status", { token });
      expect(stVorbehalt.http).toBe(200);
      expect(stVorbehalt.daten).toMatchObject({
        aktiviert: true,
        uploadBereit: true,
        lokalBereit: true,
        bereit: true,
        dsfaFreigabe: false,
        dsfaPflichtLokal: false,
        dsfaLokalVorbehalt: true,
        dsfaHinweis: DSFA_LOKAL_VORBEHALT_HINWEIS,
      });
      expect(stVorbehalt.daten.offeneTore).toContain("E-26");
      expect(stVorbehalt.text).not.toMatch(/CENTRIC_|\/home|\/data|secret/i);

      const postVorbehalt = await ruf(hVorbehalt, "/api/altplan-upload", {
        methode: "POST",
        token,
        contentType: "text/csv",
        body: Buffer.from("Name;2027-01-01\nKlara Testleitung;F\n"),
      });
      expect(postVorbehalt.http).toBe(201);
      expect(postVorbehalt.daten).toMatchObject({
        dsfaLokalVorbehalt: true,
        dsfaHinweis: DSFA_LOKAL_VORBEHALT_HINWEIS,
      });

      // 2. Fail-Closed-Erzwingung (erzwingeDsfaLokal: true) ohne dsfaFreigabe -> 503 UPLOAD_DSFA_AUSSTEHEND, 0 Quarantäne
      const speicherGesperrt = erzeugeSpeicherAttrappe();
      const hGesperrt = erzeugeAltplanUploadHandler({
        store,
        lokalModus: true,
        erzwingeDsfaLokal: true,
        werkzeugProbe: null,
        speicher: speicherGesperrt,
        audit: () => {},
      });
      const stGesperrt = await ruf(hGesperrt, "/api/altplan-upload/status", { token });
      expect(stGesperrt.http).toBe(200);
      expect(stGesperrt.daten).toMatchObject({
        aktiviert: true,
        uploadBereit: false,
        lokalBereit: false,
        bereit: false,
        dsfaFreigabe: false,
        dsfaPflichtLokal: true,
        dsfaLokalVorbehalt: false,
        dsfaHinweis: DSFA_LOKAL_VORBEHALT_HINWEIS,
      });
      const postGesperrt = await ruf(hGesperrt, "/api/altplan-upload", {
        methode: "POST",
        token,
        contentType: "text/csv",
        body: Buffer.from("Name;2027-01-01\nKlara Testleitung;F\n"),
      });
      expect(postGesperrt.http).toBe(503);
      expect(postGesperrt.daten).toEqual({
        fehler: "Upload ist derzeit nicht freigegeben.",
        code: "UPLOAD_DSFA_AUSSTEHEND",
        dsfaFreigabe: false,
      });
      expect(speicherGesperrt.schluessel("f7b:")).toEqual([]);

      // 3. Mit erzwingeDsfaLokal: true + dsfaFreigabe: true -> sauber freigegeben ohne Vorbehalt
      const hFreigegeben = erzeugeAltplanUploadHandler({
        store,
        lokalModus: true,
        erzwingeDsfaLokal: true,
        dsfaFreigabe: true,
        werkzeugProbe: null,
        speicher: erzeugeSpeicherAttrappe(),
        audit: () => {},
      });
      const stFrei = await ruf(hFreigegeben, "/api/altplan-upload/status", { token });
      expect(stFrei.http).toBe(200);
      expect(stFrei.daten).toMatchObject({
        uploadBereit: true,
        lokalBereit: true,
        bereit: true,
        dsfaFreigabe: true,
        dsfaPflichtLokal: true,
        dsfaLokalVorbehalt: false,
        dsfaHinweis: null,
      });
      expect(stFrei.daten.offeneTore).not.toContain("E-26");

      const postFrei = await ruf(hFreigegeben, "/api/altplan-upload", {
        methode: "POST",
        token,
        contentType: "text/csv",
        body: Buffer.from("Name;2027-01-01\nKlara Testleitung;F\n"),
      });
      expect(postFrei.http).toBe(201);
      expect(postFrei.daten).toMatchObject({
        dsfaLokalVorbehalt: false,
        dsfaHinweis: null,
      });
    } finally {
      if (altEnv.daten === undefined) delete process.env.CENTRIC_DATEN;
      else process.env.CENTRIC_DATEN = altEnv.daten;
      if (altEnv.ablage === undefined) delete process.env.CENTRIC_ABLAGE;
      else process.env.CENTRIC_ABLAGE = altEnv.ablage;
      if (altEnv.pfeffer === undefined) delete process.env.CENTRIC_PFEFFER;
      else process.env.CENTRIC_PFEFFER = altEnv.pfeffer;
      if (altEnv.lokal === undefined) delete process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL;
      else process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL = altEnv.lokal;
      rmSync(tmpDaten, { recursive: true, force: true });
    }
  });
});
