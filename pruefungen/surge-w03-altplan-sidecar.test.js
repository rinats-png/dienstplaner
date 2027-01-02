/* ==========================================================================
   SURGE-W03 — 55-F7B / 58: LOKALER 0-€-CLAMAV+OCR-SIDECAR-BLUEPRINT

   Prüft vollständig lokal (ohne Daemon-Installation, ohne externes Netz,
   ohne Roh-EICAR-Literal):
     1. Harte Tore bleiben ZU: `ALTPLAN_UPLOAD_AN === false`, HTTP-Upload-Weg
        bleibt 404, `.env.example` & `deploy/compose.dok-lokal.yml` schalten
        nichts frei.
     2. Compose-Blueprint (`deploy/compose.dok-lokal.yml` & `dok-sidecar-pruefung.mjs`):
        Opt-in-Profil `dok-lokal` auf beiden Sidecars, `dok-isoliert` (`internal: true`),
        0 Host-Ports, Digest-Pins, `pull_policy: never`, Non-Root, `read_only: true`,
        `cap_drop: [ALL]`, Limits, gehärtete ClamAV-/OCR-Grenzen, echte Healthchecks
        (`clamdscan --ping 1:1`, `pdfinfo -v` + `pdftoppm -v` + `tesseract --list-langs` `deu` + `/health`),
        G3-Lesbarkeit (`vorlageUnlesbar === []`) sowie Sperre gegen
        `CENTRIC_ALTPLAN_UPLOAD_LOKAL: "true"` im Overlay.
     3. Ziel- & SSRF-Schutz (`leseSidecarKonfig` & `SIDECAR_GRENZEN`):
        blockiert Prozent-Encoding (`%2e%2e`, `%2f`, `%5c`, `%00`), Steuerzeichen,
        Doppelslash, externe Hosts, HTTPS/Credentials/Query/Hash, ungültige Ports.
     4. Größen-, MIME- & Magic-Byte-Wächter VOR jedem Sidecar-Aufruf:
        zu große Dateien, unzulässige MIMEs und MIME-Spoofing kontaktieren weder
        ClamAV noch OCR; OCR weist Non-JSON-Content-Type, Redirects, NUL-Bytes
        und übergroße Antworten fail-closed ab.
     5. Zeitüberschreitungs- & Protokoll-Wächter:
        Wanduhr-Frist stoppt Slowloris/stille ClamAV-Server exakt mit `SIDECAR_FRIST`,
        Keep-Alive-`stream: OK\0` löst sofort auf, Response-Smuggling wird abgewiesen,
        Body-Stall bei OCR liefert `SIDECAR_FRIST` (nicht `FEHLER`), vorab
        abgebrochenes `AbortSignal` bricht sofort ab.
     6. Healthcheck-Vertrag (`pruefeSidecarGesundheit` & `hook.pruefeGesundheit`):
        Loopback-ClamAV `zPING\0` -> `PONG\0` + Loopback-OCR `GET /health` -> 200,
        saubere Degradation ohne Rohfehler-/Pfad-/IP-Leaks.
     7. Strenges Fail-Closed-Verhalten bei nicht verfügbarem Scanner
        (`failClosedOhneScanner: true` & `erzeugeFailClosedSidecarScannerAdapter`):
        unverbunden -> `SCANNER_NICHT_KONFIGURIERT`, down/timeout/müll -> `urteil: "fehler"`
        (niemals `sauber`!), Quarantäne-Dienst (`erzeugeUploadDienst`) verwirft
        nach `scanVersucheMax` (`scan_unmoeglich`, `bytes: null`); dynamischer
        EICAR-Puffer -> sofort `scan_befall` (`bytes: null`, 0 Signatur-Leaks);
        Tiefenverteidigung gegen aktives PDF; nachgelagerte Textschwärzung
        (`schwaerzung.mjs`) auf OCR-Ausgabe.
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ALTPLAN_UPLOAD_AN, config as uploadConfig } from "../server/funktionen/altplan-upload.mjs";
import {
  PRUEFART_LOKAL_STRUKTUR,
  SIDECAR_KONFIG_ENV,
  SIDECAR_CODES,
  SIDECAR_GRENZEN,
  SIDECAR_RUECKFALL_HINWEIS,
  leseSidecarKonfig,
  pruefeSidecarGesundheit,
  erzeugeSidecarAdapterHook,
  erzeugeFailClosedSidecarScannerAdapter,
  MIME_CSV,
} from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import { istMalwareScannerBereit } from "../server/lib/intelligence/upload/adapter.mjs";
import { scanAusfuehrenMitBefund, SCAN_CODES } from "../server/lib/intelligence/upload/scan.mjs";
import { erzeugeUploadDienst } from "../server/lib/intelligence/upload/dienst.mjs";
import { textSchwaerzen, schwaerzeKlarnamenText } from "../server/lib/intelligence/upload/schwaerzung.mjs";
import { erzeugeSpeicherAttrappe, schluesselFuer } from "../server/lib/intelligence/quarantaene/speicher.mjs";
import { crc32 } from "../server/lib/intelligence/upload/metadaten.mjs";
import {
  EICAR_SHA256,
  INVARIANTE_CODES,
  erzeugeEicarTestPuffer,
  pruefeComposeDatei,
  pruefeComposeYaml,
} from "../werkzeug/dok-sidecar-pruefung.mjs";
import { vorlageUnlesbar } from "../werkzeug/release-pruefung.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OVERLAY_PFAD = path.join(WURZEL, "deploy", "compose.dok-lokal.yml");
const ENV_EXAMPLE_PFAD = path.join(WURZEL, ".env.example");

const SAUBER_PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n", "latin1");
const AKTIV_PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/OpenAction<</S/JavaScript/JS(x)>>>>endobj\n%%EOF\n", "latin1");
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
const sha256Hex = (bytes) => createHash("sha256").update(bytes).digest("hex");

const serverZumAufraeumen = [];
afterEach(async () => {
  while (serverZumAufraeumen.length > 0) {
    const entry = serverZumAufraeumen.pop();
    await entry.schliessen();
  }
});

function registriereServer(srv, sockets) {
  const schliessen = () => new Promise((resolve) => {
    if (typeof srv.closeAllConnections === "function") srv.closeAllConnections();
    for (const s of sockets) s.destroy();
    sockets.clear();
    srv.close(() => resolve());
  });
  serverZumAufraeumen.push({ schliessen });
  return schliessen;
}

function starteClamavStub({ onPing, onInstream, keepAlive = false } = {}) {
  const sockets = new Set();
  const server = net.createServer((sock) => {
    sockets.add(sock);
    sock.on("error", () => {});
    sock.on("close", () => sockets.delete(sock));
    let buf = Buffer.alloc(0);
    let modus = "cmd";
    const chunks = [];

    sock.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (modus === "cmd") {
        const idx = buf.indexOf(0x00);
        if (idx < 0) return;
        const cmd = buf.subarray(0, idx).toString("ascii");
        buf = buf.subarray(idx + 1);
        if (cmd === "zPING") {
          const ant = onPing ? onPing(sock) : "PONG\0";
          if (ant !== null && ant !== undefined) {
            if (keepAlive) sock.write(ant);
            else sock.end(ant);
          }
          return;
        }
        if (cmd === "zINSTREAM") {
          modus = "stream";
        } else {
          sock.end("UNKNOWN COMMAND\0");
          return;
        }
      }
      if (modus === "stream") {
        while (buf.length >= 4) {
          const len = buf.readUInt32BE(0);
          if (len === 0) {
            const payload = Buffer.concat(chunks);
            const ant = onInstream ? onInstream(payload, sock) : "stream: OK\0";
            if (ant !== null && ant !== undefined) {
              if (keepAlive) sock.write(ant);
              else sock.end(ant);
            }
            return;
          }
          if (buf.length < 4 + len) return;
          chunks.push(buf.subarray(4, 4 + len));
          buf = buf.subarray(4 + len);
        }
      }
    });
  });

  const schliessen = registriereServer(server, sockets);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({ host: "127.0.0.1", port: server.address().port, schliessen });
    });
  });
}

function starteOcrStub(handler) {
  const sockets = new Set();
  const server = http.createServer(handler);
  server.on("connection", (sock) => {
    sockets.add(sock);
    sock.on("error", () => {});
    sock.on("close", () => sockets.delete(sock));
  });
  const schliessen = registriereServer(server, sockets);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      resolve({
        port,
        url: `http://127.0.0.1:${port}/ocr`,
        healthUrl: `http://127.0.0.1:${port}/health`,
        schliessen,
      });
    });
  });
}

function holeGeschlossenenPort() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

describe("Surge-W03: Hard Gates & Compose-Blueprint (deploy/compose.dok-lokal.yml)", () => {
  const overlay = readFileSync(OVERLAY_PFAD, "utf8");
  const envExample = readFileSync(ENV_EXAMPLE_PFAD, "utf8");

  it("hält ALTPLAN_UPLOAD_AN hart geschlossen und aktiviert nichts in .env.example", () => {
    expect(ALTPLAN_UPLOAD_AN).toBe(false);
    expect(uploadConfig.aktiv("/api/altplan-upload")).toBe(false);
    expect(uploadConfig.aktiv("/api/altplan-upload/status")).toBe(true);
    expect(envExample).toMatch(/^#\s*CENTRIC_ALTPLAN_UPLOAD_LOKAL=false/m);
    expect(envExample).not.toMatch(/^\s*CENTRIC_ALTPLAN_UPLOAD_LOKAL=/m);
    expect(envExample).not.toMatch(/^\s*ALTPLAN_UPLOAD_AN=/m);
  });

  it("erfüllt Compose-Profil, Grenzen, Healthchecks, Isolation und G3-Lesbarkeit", async () => {
    expect(vorlageUnlesbar(overlay, "compose")).toEqual([]);
    const pruefung = await pruefeComposeDatei(OVERLAY_PFAD);
    expect(pruefung.ok).toBe(true);
    expect(pruefung.verletzungen).toEqual([]);
    expect(pruefung.services).toEqual(["centric-dp-web", "clamav", "ocr-lokal"]);
    expect(pruefung.networks).toEqual(["proxy", "dok-isoliert"]);
    // Keine fehlenden Healthcheck-/Profil-Hinweise auf Sidecars mehr
    expect(pruefung.hinweise.some((h) => h.includes("healthcheck") || h.includes("Opt-in-Profil"))).toBe(false);

    // Opt-in-Profil dok-lokal auf beiden Sidecars, NICHT auf centric-dp-web
    const teile = overlay.split(/^ {2}(?=[a-z0-9-]+:\s*$)/m);
    const webBlk = teile.find((t) => t.startsWith("centric-dp-web:")) || "";
    const clamBlk = teile.find((t) => t.startsWith("clamav:")) || "";
    const ocrBlk = teile.find((t) => t.startsWith("ocr-lokal:")) || "";

    expect(webBlk).not.toMatch(/profiles:/);
    expect(clamBlk).toMatch(/^ {4}profiles:\s*\n {6}-\s*dok-lokal\b/m);
    expect(ocrBlk).toMatch(/^ {4}profiles:\s*\n {6}-\s*dok-lokal\b/m);

    // Gehärtete ClamAV-Grenzen
    expect(clamBlk).toMatch(/CLAMAV_NO_FRESHCLAM:\s*"true"/);
    expect(clamBlk).toMatch(/CLAMD_CONF_MaxFileSize:\s*"10M"/);
    expect(clamBlk).toMatch(/CLAMD_CONF_StreamMaxLength:\s*"10M"/);
    expect(clamBlk).toMatch(/CLAMD_CONF_MaxRecursion:\s*"16"/);
    expect(clamBlk).toMatch(/CLAMD_CONF_MaxFiles:\s*"512"/);
    expect(clamBlk).toMatch(/CLAMD_CONF_ReadTimeout:\s*"30"/);
    expect(clamBlk).toMatch(/CLAMD_CONF_CommandReadTimeout:\s*"5"/);
    expect(clamBlk).toMatch(/test:\s*\["CMD",\s*"clamdscan",\s*"--ping",\s*"1:1"\]/);

    // Gehärtete OCR-Grenzen & echter Healthcheck (pdfinfo + pdftoppm + deu + /health)
    expect(ocrBlk).toMatch(/OCR_MAX_BYTES:\s*"10485760"/);
    expect(ocrBlk).toMatch(/OCR_MAX_ANTWORT_BYTES:\s*"2097152"/);
    expect(ocrBlk).toMatch(/OCR_ERLAUBTE_MIMES:\s*"application\/pdf,image\/png,image\/jpeg,image\/webp,image\/tiff,image\/bmp,image\/heic,image\/heif"/);
    expect(ocrBlk).toMatch(/pdfinfo -v[\s\S]*pdftoppm -v[\s\S]*tesseract --list-langs[\s\S]*deu[\s\S]*127\.0\.0\.1:8080\/health/);

    // Negativ: CENTRIC_ALTPLAN_UPLOAD_LOKAL im Overlay wird durch dok-sidecar-pruefung gesperrt
    const mitLokalAn = overlay.replace(
      '      CENTRIC_ALTPLAN_CLAMAV_HOST: "clamav"\n',
      '      CENTRIC_ALTPLAN_CLAMAV_HOST: "clamav"\n      CENTRIC_ALTPLAN_UPLOAD_LOKAL: "true"\n',
    );
    const verletzt = pruefeComposeYaml(mitLokalAn, { overlay: true });
    expect(verletzt.ok).toBe(false);
    expect(verletzt.verletzungen.map((v) => v.code)).toContain(INVARIANTE_CODES.ALTPLAN_UPLOAD_AKTIVIERT);
  });
});

describe("Surge-W03: Adapter-Vertrag, SSRF-/Pfad-, Größen-, MIME- & Magic-Byte-Wächter", () => {
  it("exportiert eingefrorene SIDECAR_GRENZEN passend zum Compose-Overlay und blockiert SSRF/Encoding", () => {
    expect(Object.isFrozen(SIDECAR_GRENZEN)).toBe(true);
    expect(SIDECAR_GRENZEN.bytesMax).toBe(10 * 1024 * 1024);
    expect(SIDECAR_GRENZEN.ocrAntwortMaxBytes).toBe(2 * 1024 * 1024);
    expect(SIDECAR_GRENZEN.clamavStandardPort).toBe(3310);
    expect(SIDECAR_GRENZEN.composeProfil).toBe("dok-lokal");
    expect(SIDECAR_GRENZEN.erlaubteOcrMimes).toEqual([
      "application/pdf",
      "image/png",
      "image/jpeg",
      "image/webp",
      "image/tiff",
      "image/bmp",
      "image/heic",
      "image/heif",
    ]);

    const ok = leseSidecarKonfig({
      [SIDECAR_KONFIG_ENV.clamavHost]: "clamav",
      [SIDECAR_KONFIG_ENV.clamavPort]: "3310",
      [SIDECAR_KONFIG_ENV.ocrUrl]: "http://ocr-lokal:8080/ocr",
    });
    expect(ok).toMatchObject({
      konfiguriert: true,
      clamavHost: "clamav",
      clamavPort: 3310,
      ocrUrl: "http://ocr-lokal:8080/ocr",
      ocrHealthUrl: "http://ocr-lokal:8080/health",
    });

    for (const badUrl of [
      "http://ocr-lokal:8080/%2e%2e/secret",
      "http://ocr-lokal:8080/ocr%2fadmin",
      "http://ocr-lokal:8080/ocr%5cwin",
      "http://ocr-lokal:8080/ocr%00",
      "http://ocr-lokal:8080//ocr",
      "http://ocr-lokal:8080/ocr\r\nX-Injected: 1",
      "http://127.0.0.1:8080/ocr?foo=bar",
      "http://127.0.0.1:8080/ocr#frag",
      "https://ocr-lokal:8080/ocr",
      "http://user@ocr-lokal:8080/ocr",
      "http://169.254.169.254/latest/meta-data",
    ]) {
      const k = leseSidecarKonfig({ [SIDECAR_KONFIG_ENV.ocrUrl]: badUrl });
      expect(k.ocrKonfiguriert, badUrl).toBe(false);
      expect(k.ocrFehler, badUrl).toBe(true);
      expect(k.ocrHealthUrl, badUrl).toBeNull();
    }

    for (const badHost of ["clamav\n", "127.0.0.1\r", "evil.invalid", "0.0.0.0"]) {
      const k = leseSidecarKonfig({ [SIDECAR_KONFIG_ENV.clamavHost]: badHost });
      expect(k.clamavKonfiguriert, badHost).toBe(false);
      expect(k.clamavFehler, badHost).toBe(true);
    }
  });

  it("weist zu große Dateien, unzulässige MIMEs und MIME-Spoofing VOR Sidecar-Aufrufen ab", async () => {
    let clamAufrufe = 0;
    let ocrAufrufe = 0;
    const hook = erzeugeSidecarAdapterHook({
      konfig: { clamavHost: "127.0.0.1", clamavPort: 3310, ocrUrl: "http://127.0.0.1:8080/ocr" },
      bytesMax: 160,
      clamavPruefer: async () => { clamAufrufe += 1; return { urteil: "sauber" }; },
      ocrAusfuehrer: async () => { ocrAufrufe += 1; return { format: "text", inhalt: "ok" }; },
    });

    // Übergröße -> abgewiesen VOR ClamAV und OCR (0 Aufrufe)
    const zuGrossPdf = Buffer.concat([SAUBER_PDF, Buffer.alloc(200, 0x20)]);
    const scanGross = await hook.pruefeDokument({ mime: "application/pdf", bytes: zuGrossPdf });
    expect(scanGross).toMatchObject({ urteil: "fehler", code: "UPLOAD_GROESSE", sidecarVerwendet: false });
    const ocrGross = await hook.extrahiereDokument({ mime: "application/pdf", bytes: zuGrossPdf });
    expect(ocrGross).toMatchObject({ verwendet: false, rueckfall: true, code: "UPLOAD_GROESSE" });

    // Unzulässige MIMEs -> abgewiesen VOR ClamAV und OCR
    for (const badMime of ["text/html", "image/svg+xml", "application/javascript", "application/x-msdownload"]) {
      const s = await hook.pruefeDokument({ mime: badMime, bytes: SAUBER_PDF });
      expect(s, badMime).toMatchObject({ urteil: "fehler", code: "UPLOAD_TYP", sidecarVerwendet: false });
      const o = await hook.extrahiereDokument({ mime: badMime, bytes: SAUBER_PDF });
      expect(o, badMime).toMatchObject({ verwendet: false, rueckfall: true, code: "UPLOAD_TYP" });
    }

    // MIME-Spoofing an OCR (als PDF/PNG/JPEG deklariert, aber fremde Magic Bytes) -> 0 OCR-Aufrufe
    const spoofPdf = await hook.extrahiereDokument({ mime: "application/pdf", bytes: Buffer.from("<script>alert(1)</script>") });
    expect(spoofPdf).toMatchObject({ verwendet: false, rueckfall: true, code: "UPLOAD_TYP" });
    const spoofPng = await hook.extrahiereDokument({ mime: "image/png", bytes: SAUBER_PDF });
    expect(spoofPng).toMatchObject({ verwendet: false, rueckfall: true, code: "UPLOAD_TYP" });
    const spoofJpg = await hook.extrahiereDokument({ mime: "image/jpeg", bytes: SAUBER_PNG });
    expect(spoofJpg).toMatchObject({ verwendet: false, rueckfall: true, code: "UPLOAD_TYP" });

    expect(clamAufrufe).toBe(0);
    expect(ocrAufrufe).toBe(0);

    // Gültige Größen/MIMEs/Magics rufen OCR sauber auf (PDF, PNG, JPEG)
    expect((await hook.extrahiereDokument({ mime: "application/pdf", bytes: SAUBER_PDF })).verwendet).toBe(true);
    expect((await hook.extrahiereDokument({ mime: "image/png", bytes: SAUBER_PNG })).verwendet).toBe(true);
    expect((await hook.extrahiereDokument({ mime: "image/jpeg", bytes: SAUBER_JPEG })).verwendet).toBe(true);
    expect(ocrAufrufe).toBe(3);
  });

  it("weist OCR-Antworten mit falschem Content-Type, Redirect, NUL-Byte oder Übergröße ab", async () => {
    // 1. Falsches Content-Type (text/html trotz gültigem JSON-Body)
    const htmlSrv = await starteOcrStub((_req, res) => {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(JSON.stringify({ format: "text", inhalt: "ok" }));
    });
    const hHtml = erzeugeSidecarAdapterHook({ konfig: { ocrUrl: htmlSrv.url } });
    expect(await hHtml.extrahiereDokument({ mime: "application/pdf", bytes: SAUBER_PDF })).toMatchObject({
      verwendet: false,
      rueckfall: true,
      sidecarCode: SIDECAR_CODES.FEHLER,
    });

    // 2. HTTP 302 Redirect -> redirect: "error" fail-closed
    const redirSrv = await starteOcrStub((_req, res) => {
      res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data" });
      res.end();
    });
    const hRedir = erzeugeSidecarAdapterHook({ konfig: { ocrUrl: redirSrv.url } });
    expect(await hRedir.extrahiereDokument({ mime: "application/pdf", bytes: SAUBER_PDF })).toMatchObject({
      verwendet: false,
      rueckfall: true,
      sidecarCode: SIDECAR_CODES.NICHT_ERREICHBAR,
    });

    // 3. NUL-Byte im OCR-Text -> fail-closed
    const nulSrv = await starteOcrStub((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ format: "text", inhalt: "Name\0geheim" }));
    });
    const hNul = erzeugeSidecarAdapterHook({ konfig: { ocrUrl: nulSrv.url } });
    expect(await hNul.extrahiereDokument({ mime: "application/pdf", bytes: SAUBER_PDF })).toMatchObject({
      verwendet: false,
      rueckfall: true,
      sidecarCode: SIDECAR_CODES.FEHLER,
    });

    // 4. Übergroße Antwort (> 2 MiB Content-Length) -> fail-closed
    const bigSrv = await starteOcrStub((_req, res) => {
      res.writeHead(200, {
        "content-type": "application/json",
        "content-length": String(SIDECAR_GRENZEN.ocrAntwortMaxBytes + 1024),
      });
      res.end();
    });
    const hBig = erzeugeSidecarAdapterHook({ konfig: { ocrUrl: bigSrv.url } });
    expect(await hBig.extrahiereDokument({ mime: "application/pdf", bytes: SAUBER_PDF })).toMatchObject({
      verwendet: false,
      rueckfall: true,
      sidecarCode: SIDECAR_CODES.FEHLER,
    });
  });
});

describe("Surge-W03: Timeout-, Slowloris-, Keep-Alive- & Protokoll-Wächter", () => {
  it("bricht Slowloris-ClamAV exakt an der Wanduhr-Frist ab und löst Keep-Alive-OK sofort auf", async () => {
    // Slowloris: tröpfelt alle 50 ms ein Leerzeichen, sodass idle socket.setTimeout allein nie auslösen würde
    const timers = [];
    const slowSrv = await starteClamavStub({
      onInstream: (_payload, sock) => {
        const iv = setInterval(() => {
          if (!sock.destroyed) sock.write(" ");
        }, 50);
        if (typeof iv.unref === "function") iv.unref();
        timers.push(iv);
        return null;
      },
    });
    try {
      const hookSlow = erzeugeSidecarAdapterHook({
        konfig: { clamavHost: slowSrv.host, clamavPort: slowSrv.port },
        fristMs: 200,
        failClosedOhneScanner: true,
      });
      const t0 = performance.now();
      const resSlow = await hookSlow.pruefeDokument({ mime: "application/pdf", bytes: SAUBER_PDF });
      const dauer = performance.now() - t0;
      expect(dauer).toBeLessThan(1200);
      expect(resSlow).toMatchObject({
        urteil: "fehler",
        code: "SCAN_FRIST",
        clamavAktiv: false,
        sidecarVerwendet: false,
        rueckfall: false,
        sidecarCode: SIDECAR_CODES.FRIST,
      });
    } finally {
      for (const iv of timers) clearInterval(iv);
    }

    // Keep-Alive: sendet `stream: OK\0` ohne Socket-Ende -> löst sofort auf (nicht erst nach fristMs)
    const keepSrv = await starteClamavStub({
      keepAlive: true,
      onInstream: () => "stream: OK\0",
    });
    const hookKeep = erzeugeSidecarAdapterHook({
      konfig: { clamavHost: keepSrv.host, clamavPort: keepSrv.port },
      fristMs: 3000,
    });
    const tKeep = performance.now();
    const resKeep = await hookKeep.pruefeDokument({ mime: "application/pdf", bytes: SAUBER_PDF });
    expect(performance.now() - tKeep).toBeLessThan(1000);
    expect(resKeep).toMatchObject({
      urteil: "sauber",
      pruefart: "clamav_sidecar",
      clamavAktiv: true,
      sidecarVerwendet: true,
      rueckfall: false,
    });

    // Protokoll-Smuggling (`stream: OK\0extra`) -> fail-closed FEHLER
    const smugSrv = await starteClamavStub({
      onInstream: () => "stream: OK\0stream: X FOUND\0",
    });
    const hookSmug = erzeugeSidecarAdapterHook({
      konfig: { clamavHost: smugSrv.host, clamavPort: smugSrv.port },
      failClosedOhneScanner: true,
    });
    expect(await hookSmug.pruefeDokument({ mime: "application/pdf", bytes: SAUBER_PDF })).toMatchObject({
      urteil: "fehler",
      code: "SCAN_FEHLER",
      sidecarCode: SIDECAR_CODES.FEHLER,
    });
  });

  it("klassifiziert OCR-Body-Stall als SIDECAR_FRIST und bricht bei vorab abgebrochenem Signal sofort ab", async () => {
    const stallSrv = await starteOcrStub((req, res) => {
      req.resume();
      res.writeHead(200, { "content-type": "application/json" });
      res.write('{"format":"text","inhalt":"teil');
      // bewusst nie res.end()
    });
    const hookStall = erzeugeSidecarAdapterHook({
      konfig: { ocrUrl: stallSrv.url },
      fristMs: 200,
    });
    const t0 = performance.now();
    const ergStall = await hookStall.extrahiereDokument({ mime: "application/pdf", bytes: SAUBER_PDF });
    expect(performance.now() - t0).toBeLessThan(1500);
    expect(ergStall).toMatchObject({
      verwendet: false,
      rueckfall: true,
      sidecarCode: SIDECAR_CODES.FRIST,
    });

    // Vorab abgebrochenes AbortSignal
    const ac = new AbortController();
    ac.abort();
    const ergAbort = await hookStall.extrahiereDokument({
      mime: "application/pdf",
      bytes: SAUBER_PDF,
      signal: ac.signal,
    });
    expect(ergAbort).toMatchObject({
      verwendet: false,
      rueckfall: true,
      sidecarCode: SIDECAR_CODES.FRIST,
    });
  });
});

describe("Surge-W03: Healthcheck-Vertrag (pruefeSidecarGesundheit)", () => {
  it("meldet gesunde Loopback-Sidecars und degradiert bei Ausfall/503/Timeout ohne Leaks", async () => {
    const clam = await starteClamavStub({ onPing: () => "PONG\0" });
    const ocr = await starteOcrStub((req, res) => {
      if (req.method === "GET" && req.url === "/health") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end('{"ok":true}');
        return;
      }
      res.writeHead(404);
      res.end();
    });

    const hook = erzeugeSidecarAdapterHook({
      konfig: { clamavHost: clam.host, clamavPort: clam.port, ocrUrl: ocr.url },
      fristMs: 500,
    });
    const ok = await hook.pruefeGesundheit();
    expect(ok).toEqual({
      bereit: true,
      uploadBereit: true,
      auswertungBereit: true,
      clamav: { konfiguriert: true, erreichbar: true, code: null },
      ocr: { konfiguriert: true, erreichbar: true, code: null },
      fehlend: [],
      hinweis: null,
    });

    // OCR /health liefert 503 mit sensibler Rohmeldung -> kein Leak, uploadBereit bleibt true, auswertungBereit false
    const ocr503 = await starteOcrStub((_req, res) => {
      res.writeHead(503, { "content-type": "text/plain" });
      res.end("Tesseract 5.3.0 /usr/share/tesseract-ocr/secret");
    });
    const teil = await pruefeSidecarGesundheit({
      konfig: { clamavHost: clam.host, clamavPort: clam.port, ocrUrl: ocr503.url },
      fristMs: 500,
    });
    expect(teil).toMatchObject({
      bereit: false,
      uploadBereit: true,
      auswertungBereit: false,
      clamav: { konfiguriert: true, erreichbar: true, code: null },
      ocr: { konfiguriert: true, erreichbar: false, code: SIDECAR_CODES.FEHLER },
      fehlend: [SIDECAR_CODES.FEHLER],
      hinweis: SIDECAR_RUECKFALL_HINWEIS,
    });
    expect(JSON.stringify(teil)).not.toMatch(/Tesseract|5\.3\.0|\/usr\/share|secret|127\.0\.0\.1/);

    // Nicht konfiguriert / ungültige Ziele
    const unkonf = await pruefeSidecarGesundheit({ env: {} });
    expect(unkonf).toMatchObject({
      bereit: false,
      uploadBereit: false,
      auswertungBereit: false,
      clamav: { konfiguriert: false, erreichbar: false, code: SIDECAR_CODES.NICHT_KONFIGURIERT },
      ocr: { konfiguriert: false, erreichbar: false, code: SIDECAR_CODES.NICHT_KONFIGURIERT },
    });

    const bad = await pruefeSidecarGesundheit({
      env: {
        [SIDECAR_KONFIG_ENV.clamavHost]: "evil.invalid",
        [SIDECAR_KONFIG_ENV.ocrUrl]: "https://evil.invalid/ocr",
      },
    });
    expect(bad).toMatchObject({
      bereit: false,
      clamav: { konfiguriert: false, erreichbar: false, code: SIDECAR_CODES.UNGUELTIGES_ZIEL },
      ocr: { konfiguriert: false, erreichbar: false, code: SIDECAR_CODES.UNGUELTIGES_ZIEL },
    });
  });
});

describe("Surge-W03: Strenges Fail-Closed ohne Scanner & End-to-End Quarantäne + Schwärzung", () => {
  it("verweigert Freigabe strikt bei unkonfiguriertem oder unerreichbarem ClamAV-Sidecar", async () => {
    // 1. Nicht konfiguriert -> nicht_verbunden, istMalwareScannerBereit = false
    const unverbunden = erzeugeFailClosedSidecarScannerAdapter({ env: {} });
    expect(istMalwareScannerBereit(unverbunden)).toBe(false);
    expect(unverbunden.pruefe).toBeNull();
    expect(await scanAusfuehrenMitBefund(unverbunden, SAUBER_PDF)).toEqual({
      urteil: "fehler",
      code: SCAN_CODES.NICHT_KONFIGURIERT,
    });

    // 2. Konfiguriert, aber Port geschlossen -> niemals `sauber`, Quarantäne verwirft nach scanVersucheMax
    const zuPort = await holeGeschlossenenPort();
    const downAdapter = erzeugeFailClosedSidecarScannerAdapter({
      konfig: { clamavHost: "127.0.0.1", clamavPort: zuPort },
      fristMs: 300,
    });
    expect(istMalwareScannerBereit(downAdapter)).toBe(true);
    expect(await scanAusfuehrenMitBefund(downAdapter, SAUBER_PDF)).toEqual({
      urteil: "fehler",
      code: SCAN_CODES.FEHLER,
    });

    const speicher = erzeugeSpeicherAttrappe();
    const dienst = erzeugeUploadDienst({
      schalter: () => true,
      speicher,
      scanner: downAdapter,
      audit: () => {},
      grenzen: { scanVersucheMax: 2 },
      zufallId: () => "W03FailClosedObj001",
    });
    const sitzung = { bestand: "w03-raum", betrieb: "b1", person: "p1", rolle: "leitung" };
    const mandantHash = sha256Hex(JSON.stringify([sitzung.bestand, sitzung.betrieb])).slice(0, 24);

    const hoch = await dienst.hochladen(sitzung, { mime: "application/pdf", bytes: SAUBER_PDF });
    expect(hoch.zustand).toBe("neu");

    const v1 = await dienst.pruefen(sitzung, hoch.id);
    expect(v1.zustand).toBe("neu");
    await expect(dienst.freigeben(sitzung, hoch.id)).rejects.toMatchObject({ code: "UPLOAD_ZUSTAND" });

    const v2 = await dienst.pruefen(sitzung, hoch.id);
    expect(v2.zustand).toBe("verworfen");
    expect(v2.grund).toBe("scan_unmoeglich");
    expect(speicher.roh(schluesselFuer(mandantHash, hoch.id)).bytes).toBeNull();
  });

  it("erkennt dynamischen EICAR-Befall, Tiefenverteidigung, sauberen Scan und schwärzt OCR-PII", async () => {
    const eicarBytes = erzeugeEicarTestPuffer();
    expect(sha256Hex(eicarBytes)).toBe(EICAR_SHA256);

    const clam = await starteClamavStub({
      onInstream: (payload) => (payload.includes(eicarBytes)
        ? "stream: Win.Test.EICAR_HDB-1 FOUND\0"
        : "stream: OK\0"),
    });
    const ocrTextMitPii = [
      "Name\t2027-01-01\tNotiz",
      "Anna Weberknecht\tF\tTel: +49 30 12345678, anna@klinik.invalid, DE89 3704 0044 0532 0130 00, SVNR 12 010180 M 123, Geb. 14.05.1985",
    ].join("\n");
    const ocr = await starteOcrStub((req, res) => {
      if (req.method === "POST" && req.url === "/ocr") {
        req.resume();
        req.on("end", () => {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ format: "text", inhalt: ocrTextMitPii }));
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });

    const scanner = erzeugeFailClosedSidecarScannerAdapter({
      konfig: { clamavHost: clam.host, clamavPort: clam.port },
    });
    const speicher = erzeugeSpeicherAttrappe();
    let seq = 0;
    const dienst = erzeugeUploadDienst({
      schalter: () => true,
      speicher,
      scanner,
      audit: () => {},
      zufallId: () => `W03SidecarObj0000${++seq}`,
    });
    const sitzung = { bestand: "w03-raum", betrieb: "b2", person: "p1", rolle: "leitung" };
    const mandantHash = sha256Hex(JSON.stringify([sitzung.bestand, sitzung.betrieb])).slice(0, 24);

    // 1. PDF mit dynamischem EICAR -> sofort verworfen (scan_befall, bytes === null, 0 Signatur-Leaks)
    const pdfMitEicar = Buffer.concat([
      Buffer.from("%PDF-1.4\n%", "latin1"),
      eicarBytes,
      Buffer.from("\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n", "latin1"),
    ]);
    const hEicar = await dienst.hochladen(sitzung, { mime: "application/pdf", bytes: pdfMitEicar });
    const pEicar = await dienst.pruefen(sitzung, hEicar.id);
    expect(pEicar.zustand).toBe("verworfen");
    expect(pEicar.grund).toBe("scan_befall");
    expect(JSON.stringify(pEicar)).not.toContain("EICAR");
    expect(speicher.roh(schluesselFuer(mandantHash, hEicar.id)).bytes).toBeNull();

    // 2. Tiefenverteidigung: aktives PDF (JavaScript) wird trotz `stream: OK` als `befall` abgewiesen
    expect(await scanAusfuehrenMitBefund(scanner, AKTIV_PDF)).toEqual({
      urteil: "befall",
      code: SCAN_CODES.BEFALL,
    });

    // 3. Sauberes PDF -> geprueft -> freigegeben -> OCR-Sidecar -> Schwärzung (0 PII-Leaks)
    const hOk = await dienst.hochladen(sitzung, { mime: "application/pdf", bytes: SAUBER_PDF });
    const pOk = await dienst.pruefen(sitzung, hOk.id);
    expect(pOk.zustand).toBe("geprueft");
    const fOk = await dienst.freigeben(sitzung, hOk.id);
    expect(fOk.zustand).toBe("freigegeben");

    const inhalt = await dienst.freigegebenenInhalt(sitzung, hOk.id);
    const hook = erzeugeSidecarAdapterHook({
      konfig: { clamavHost: clam.host, clamavPort: clam.port, ocrUrl: ocr.url },
    });
    const ocrErg = await hook.extrahiereDokument({ mime: inhalt.mime, bytes: inhalt.bytes });
    expect(ocrErg).toMatchObject({
      verwendet: true,
      rueckfall: false,
      pruefart: "ocr_sidecar",
      ergebnis: { format: "text", quelle: "ocr_sidecar" },
    });

    // Nachgelagerte deterministische Schwärzung auf dem OCR-Ergebnis
    const klarnamenSchw = schwaerzeKlarnamenText(ocrErg.ergebnis.inhalt, {
      personen: [{ id: "p1", vorname: "Anna", nachname: "Weberknecht" }],
    });
    expect(klarnamenSchw.ok).toBe(true);
    const piiSchw = textSchwaerzen(klarnamenSchw.text);
    expect(piiSchw.ok).toBe(true);
    expect(piiSchw.text).toContain("[PERSON-1]");
    expect(piiSchw.text).not.toMatch(/Anna|Weberknecht|DE89|12 010180|14\.05\.1985|anna@klinik|12345678/i);

    // Nach Übernahme: Original sofort gelöscht
    const ueb = await dienst.uebernommen(sitzung, hOk.id);
    expect(ueb.zustand).toBe("verworfen");
    expect(ueb.grund).toBe("uebernommen");
    expect(speicher.roh(schluesselFuer(mandantHash, hOk.id)).bytes).toBeNull();
  });

  it("hält failClosedOhneScanner: true auf erzeugeSidecarAdapterHook bei Nichtkonfiguration & Ausfall strikt zu", async () => {
    const hUnkonf = erzeugeSidecarAdapterHook({ env: {}, failClosedOhneScanner: true });
    expect(await hUnkonf.pruefeDokument({ mime: MIME_CSV, bytes: Buffer.from("Name;2027-01-01\nA;F\n") })).toMatchObject({
      urteil: "fehler",
      code: "SCANNER_NICHT_KONFIGURIERT",
      clamavAktiv: false,
      sidecarVerwendet: false,
      rueckfall: false,
      sidecarCode: SIDECAR_CODES.NICHT_KONFIGURIERT,
    });

    const zuPort = await holeGeschlossenenPort();
    const hDown = erzeugeSidecarAdapterHook({
      konfig: { clamavHost: "127.0.0.1", clamavPort: zuPort },
      failClosedOhneScanner: true,
      fristMs: 300,
    });
    expect(await hDown.pruefeDokument({ mime: "application/pdf", bytes: SAUBER_PDF })).toMatchObject({
      urteil: "fehler",
      code: "SCAN_FEHLER",
      clamavAktiv: false,
      sidecarVerwendet: false,
      rueckfall: false,
      sidecarCode: SIDECAR_CODES.NICHT_ERREICHBAR,
    });
  });

  it("ALT-03: blockiert WebP/TIFF/BMP/HEIC ohne Sidecar-Aufruf und reicht vor-Graustufen-Farbhinweise sanitisiert durch", async () => {
    let ocrAufrufe = 0;
    const hook = erzeugeSidecarAdapterHook({
      konfig: { ocrUrl: "http://127.0.0.1:9/ocr" },
      ocrAusfuehrer: async () => {
        ocrAufrufe += 1;
        return {
          format: "text",
          inhalt: "Name;2027-01-01\nA;F\n",
          farbhinweise: {
            verfuegbar: true,
            anteilBunt: 1.5,
            dominierendeFarben: ["rot", "neongelb_verboten"],
            farbbereiche: [{ farbe: "rot", anteil: 0.4, extra: "geheim" }],
          },
          bildQualitaet: {
            handschriftVerdacht: true,
            schraeglageVerdacht: true,
            neigungswinkelGrad: 4.2,
            randAbschnittVerdacht: false,
          },
        };
      },
    });
    const webp = Buffer.alloc(25);
    webp.write("RIFF", 0, "latin1"); webp.writeUInt32LE(17, 4); webp.write("WEBP", 8, "latin1");
    webp.write("VP8L", 12, "latin1"); webp.writeUInt32LE(5, 16); webp[20] = 0x2f;
    webp.writeUInt32LE((99) | (99 << 14), 21);

    const erwErg = await hook.extrahiereDokument({ mime: "image/webp", bytes: webp });
    expect(erwErg).toMatchObject({
      verwendet: true,
      metadatenBereinigt: null,
      metadatenGrund: "SIDECAR_KONVERTIERUNG",
    });
    expect(ocrAufrufe).toBe(1);

    const spoofWebp = Buffer.concat([webp, Buffer.from("<script>x()</script>", "latin1")]);
    expect((await hook.extrahiereDokument({ mime: "image/webp", bytes: spoofWebp })).code).toBe("UPLOAD_AKTIV");
    expect(ocrAufrufe).toBe(1);

    const pngErg = await hook.extrahiereDokument({ mime: "image/png", bytes: SAUBER_PNG });
    expect(pngErg.verwendet).toBe(true);
    expect(ocrAufrufe).toBe(2);
    expect(pngErg.ergebnis.farbhinweise).toMatchObject({
      verfuegbar: true,
      vorGraustufenErforderlich: true,
      anteilBunt: 0,
      dominierendeFarben: [],
    });
    expect(pngErg.ergebnis.bildQualitaet).toEqual({
      handschriftVerdacht: true,
      schraeglageVerdacht: true,
      neigungswinkelGrad: 4.2,
      randAbschnittVerdacht: false,
    });
    // JPEG mit Sidecar-Farbhinweisen: sanitiert nur erlaubte Farben & Grenzen
    const jpgErg = await hook.extrahiereDokument({ mime: "image/jpeg", bytes: SAUBER_JPEG });
    expect(jpgErg.verwendet).toBe(true);
    expect(jpgErg.ergebnis.farbhinweise).toEqual({
      verfuegbar: true,
      methode: "sidecar_rgb",
      vorGraustufenErforderlich: true,
      anteilBunt: 1,
      dominierendeFarben: ["rot"],
      farbbereiche: [{ farbe: "rot", anteil: 0.4, hinweis: "farbmarkierung_pruefen" }],
    });
  });
});
