/* ==========================================================================
   SIDECAR-, OCR-, CLAMAV- & GATEWAY-HÄRTUNG (53, 55-F7B, 58)

   Prüft gezielt die gehärteten Pfade ohne echtes Netz, ohne Live-Gemini-Calls
   und ohne Roh-EICAR-Literale:
     1. `deploy/dok-lokal/ocr-lokal/server.mjs`:
        - `GET /health` fail-closed (`503 OCR_NICHT_BEREIT`) bei fehlenden/defekten
          Werkzeugen (Poppler/Tesseract/`deu`) ohne Pfad-/Versions-/Stderr-Leaks;
          `200 {"ok":true}` bei gesundem Zustand + Singleflight/TTL-Cache.
        - Pixel-, Dekompressions-, PDF-`Page size:`- (200 DPI) und Polyglot-Grenzen
          blockieren VOR jedem Kindprozess (`pdfinfo`/`pdftoppm`/`tesseract`) und
          hinterlassen keine `/tmp`-Reste.
     2. `server/lib/intelligence/lokal-dokument/sidecar.mjs`:
        - `pruefeSidecarGesundheit` weist gesplittete NUL-Bytes (`P\0ONG\0`) und
          Nachlaufdaten (`PONG\0EXTRA`) im ClamAV-Ping fail-closed ab.
        - `extrahiereDokument` blockiert PNG-/JPEG-Pixelbomben und Polyglots vor
          Metadatenbereinigung und OCR-Sidecar-Aufruf.
        - Dynamisches EICAR-Prüfmuster wird fail-closed als `befall` gemeldet;
          nicht erreichbare Sidecars liefern niemals stille Fake-Erfolge.
     3. `deploy/dok-lokal/clamav-lokal/Dockerfile`, `ocr-lokal/Dockerfile` und
        `deploy/compose.dok-lokal.yml`:
        - `MaxScanTime 30000`, `AlertExceedsMax yes`, `OCR_MAX_RENDER_BYTES`,
          `OCR_MAX_SEITE_PX`, `OCR_MAX_PIXEL` + `dokSidecarPruefungAusfuehren`.
     4. `53` Gateway / Kill-Switch / Kostenfenster-Parität:
        - `10 / 2 / 0.50 / 70 €` Test-/Schutzbudget-Grenzen (`obergrenzeNettoEuro: 69.5`,
          `obergrenze <= fenster` fail-closed).
        - `zdrClaim: false` & `55 Tage`-Hinweis konsistent über
          `ki-datenschutz-hinweis.js`, `GEMINI_DEV_API_DATENSCHUTZ` und
          `geminiBetreiberUebersicht`.
        - `0` unautorisierte API-Calls bei fehlendem/zukünftigem `CENTRIC_KI_AVV_DATUM`,
          `CENTRIC_KI_ANBIETER_LIVE=aus` oder `CENTRIC_KI_MODUS=aus`.
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  OCR_FEHLER_CODES,
  OCR_STANDARD_GRENZEN,
  erzeugeOcrServer,
  leseOcrKonfig,
} from "../deploy/dok-lokal/ocr-lokal/server.mjs";
import {
  SIDECAR_CODES,
  SIDECAR_RUECKFALL_HINWEIS,
  erzeugeSidecarAdapterHook,
  pruefeSidecarGesundheit,
} from "../server/lib/intelligence/lokal-dokument/sidecar.mjs";
import { ALTPLAN_UPLOAD_AN } from "../server/funktionen/altplan-upload.mjs";
import { crc32 } from "../server/lib/intelligence/upload/metadaten.mjs";
import {
  dokSidecarPruefungAusfuehren,
  erzeugeEicarTestPuffer,
} from "../werkzeug/dok-sidecar-pruefung.mjs";
import { KI_DATENSCHUTZ_HINWEIS } from "../src/lib/ki-datenschutz-hinweis.js";
import { GEMINI_DEV_API_DATENSCHUTZ } from "../server/lib/intelligence/konfig/developer-api.mjs";
import { geminiGuthabenPlan } from "../server/lib/intelligence/konfig/guthaben.mjs";
import {
  GEMINI_ENV_NAMEN,
  geminiBetreiberUebersicht,
  geminiLaufzeitStatus,
  geminiProduktivBudgetAusEnv,
} from "../server/lib/intelligence/transport/gemini-status.mjs";
import {
  erzeugeProduktivesGeminiGateway,
  geminiGatePruefen,
} from "../server/lib/intelligence/transport/gemini-server.mjs";
import { erzeugeGeminiLaufzeit } from "../server/lib/intelligence/transport/gemini-laufzeit.mjs";
import { erzeugeSchluesselbund } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { modusAusUmgebung } from "../server/lib/intelligence/gateway/schalter.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FESTE_ZEIT_MS = Date.parse("2026-12-29T12:00:00.000Z");
const TEST_KEY = ["synth", "sidecar", "test", "lokal", "0123456789abcdef"].join("-");
const TEST_ALIAS_HEX = Array.from({ length: 32 }, (_, i) => (i + 1).toString(16).padStart(2, "0")).join("");
const TEST_MAC_HEX = Array.from({ length: 32 }, (_, i) => (254 - i).toString(16).padStart(2, "0")).join("");

const SAUBER_PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n", "latin1");
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngChunk(typ, daten) {
  const typBuf = Buffer.from(typ, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(daten.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typBuf, daten])), 0);
  return Buffer.concat([len, typBuf, daten, crcBuf]);
}

function bauePng(breite, hoehe) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(breite, 0);
  ihdr.writeUInt32BE(hoehe, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const idat = Buffer.from([0x78, 0x9c, 0x63, 0x60, 0x60, 0x60, 0x00, 0x00, 0x00, 0x04, 0x00, 0x01]);
  return Buffer.concat([PNG_SIG, pngChunk("IHDR", ihdr), pngChunk("IDAT", idat), pngChunk("IEND", Buffer.alloc(0))]);
}

function baueJpeg(breite, hoehe) {
  const seg = (m, p) => Buffer.concat([Buffer.from([0xff, m, ((p.length + 2) >>> 8) & 0xff, (p.length + 2) & 0xff]), p]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    seg(0xc0, Buffer.from([8, (hoehe >>> 8) & 0xff, hoehe & 0xff, (breite >>> 8) & 0xff, breite & 0xff, 1, 1, 0x11, 0])),
    Buffer.from([0xff, 0xd9]),
  ]);
}

function basisDevEnv(extra = {}) {
  return {
    [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
    [GEMINI_ENV_NAMEN.schluessel]: TEST_KEY,
    [GEMINI_ENV_NAMEN.endpunkt]: "gemini_generate",
    [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-28",
    [GEMINI_ENV_NAMEN.profil]: "qualitaet",
    [GEMINI_ENV_NAMEN.globalFreigabe]: "ja",
    [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "10",
    [GEMINI_ENV_NAMEN.tagesbudgetGesamtEuro]: "2",
    [GEMINI_ENV_NAMEN.fensterBudgetEuro]: "0.50",
    [GEMINI_ENV_NAMEN.projektObergrenzeEuro]: "70",
    CENTRIC_KI_ALIAS_SCHLUESSEL: TEST_ALIAS_HEX,
    CENTRIC_KI_MAC_SCHLUESSEL: TEST_MAC_HEX,
    ...extra,
  };
}

describe("OCR-Sidecar (55-F7B / 58): Health-Probe & Dekompressions-/Pixel-/Polyglot-Grenzen", () => {
  let tmpWurzel;
  const serverListe = [];

  beforeEach(() => {
    tmpWurzel = mkdtempSync(path.join(tmpdir(), "sidecar-ocr-"));
  });

  afterEach(async () => {
    while (serverListe.length > 0) {
      await serverListe.pop().schliessen();
    }
    if (tmpWurzel) rmSync(tmpWurzel, { recursive: true, force: true });
  });

  async function starteOcr(opts = {}) {
    const instanz = erzeugeOcrServer({ tmpWurzel, logger: () => {}, ...opts });
    const info = await instanz.starten({ host: "127.0.0.1", port: 0 });
    serverListe.push(instanz);
    return {
      ocrUrl: `http://127.0.0.1:${info.port}/ocr`,
      healthUrl: `http://127.0.0.1:${info.port}/health`,
    };
  }

  it("validiert OCR_MAX_SEITE_PX und OCR_MAX_PIXEL fail-closed in leseOcrKonfig", () => {
    expect(OCR_STANDARD_GRENZEN.maxSeitePx).toBe(12_000);
    expect(OCR_STANDARD_GRENZEN.maxPixel).toBe(64_000_000);
    expect(leseOcrKonfig({})).toMatchObject({
      maxSeitePx: 12_000,
      maxPixel: 64_000_000,
    });
    for (const env of [
      { OCR_MAX_SEITE_PX: "0" },
      { OCR_MAX_SEITE_PX: "40000" },
      { OCR_MAX_PIXEL: "0" },
      { OCR_MAX_PIXEL: "300000000" },
      { OCR_MAX_PIXEL: "gross" },
    ]) {
      expect(() => leseOcrKonfig(env), JSON.stringify(env)).toThrow();
    }
  });

  it("liefert GET /health 503 OCR_NICHT_BEREIT ohne Leaks bei fehlenden/defekten Werkzeugen", async () => {
    let gesund = false;
    let sollWerfen = false;
    const { healthUrl } = await starteOcr({
      ausfuehren: async () => ({ code: 0, stdout: "", stderr: "" }),
      healthPruefer: async () => {
        if (sollWerfen) throw new Error("ENOENT /usr/bin/tesseract stderr");
        return gesund;
      },
    });

    const downRes = await fetch(healthUrl);
    expect(downRes.status).toBe(503);
    const downText = await downRes.text();
    expect(JSON.parse(downText)).toEqual({ ok: false, code: OCR_FEHLER_CODES.NICHT_BEREIT });
    expect(downText).not.toMatch(/tesseract|poppler|\/usr\/bin/i);

    sollWerfen = true;
    const errRes = await fetch(healthUrl);
    expect(errRes.status).toBe(503);
    const errText = await errRes.text();
    expect(JSON.parse(errText)).toEqual({ ok: false, code: OCR_FEHLER_CODES.NICHT_BEREIT });
    expect(errText).not.toMatch(/ENOENT|\/usr\/bin|stderr/i);

    sollWerfen = false;
    gesund = true;
    const okRes = await fetch(healthUrl);
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({ ok: true });
  });

  it("nutzt bei Standard-Server ohne Mock-ausfuehren eine echte Health-Probe ohne Pfad-/Versions-Leaks", async () => {
    const { healthUrl } = await starteOcr();
    const res = await fetch(healthUrl);
    expect([200, 503]).toContain(res.status);
    const text = await res.text();
    const daten = JSON.parse(text);
    if (res.status === 200) expect(daten).toEqual({ ok: true });
    else expect(daten).toEqual({ ok: false, code: OCR_FEHLER_CODES.NICHT_BEREIT });
    expect(text).not.toMatch(/\/usr\/|tesseract|poppler|version/i);
  });

  it("blockiert PNG-/JPEG-Pixelbomben, abgeschnittene Bilder, >256 APPn-Segmente, PDF-Seite-2+-Riesenseiten und Polyglots vor jedem Kindprozess", async () => {
    const aufrufe = [];
    const { ocrUrl } = await starteOcr({
      konfig: { maxSeitePx: 4_000, maxPixel: 8_000_000 },
      ausfuehren: async (binaer, args) => {
        aufrufe.push({ binaer, args: [...args] });
        if (binaer === "pdfinfo") {
          return {
            code: 0,
            stdout: "Encrypted: no\nPages: 2\nPage    1 size: 595 x 842 pts (A4)\nPage    2 size: 10000 x 10000 pts\n",
            stderr: "",
          };
        }
        return { code: 0, stdout: "", stderr: "" };
      },
    });

    const pngBombe = await fetch(ocrUrl, {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: bauePng(5_000, 5_000),
    });
    expect(pngBombe.status).toBe(413);
    expect(await pngBombe.json()).toEqual({ ok: false, code: OCR_FEHLER_CODES.RENDER_LIMIT });

    const jpgBombe = await fetch(ocrUrl, {
      method: "POST",
      headers: { "content-type": "image/jpeg" },
      body: baueJpeg(3_500, 3_000), // 10,5M px > 8M px
    });
    expect(jpgBombe.status).toBe(413);
    expect(await jpgBombe.json()).toEqual({ ok: false, code: OCR_FEHLER_CODES.RENDER_LIMIT });

    const svgPolyglot = await fetch(ocrUrl, {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: Buffer.concat([bauePng(1, 1), Buffer.from("<svg onload=alert(1)>", "latin1")]),
    });
    expect(svgPolyglot.status).toBe(422);
    expect(await svgPolyglot.json()).toEqual({ ok: false, code: OCR_FEHLER_CODES.AKTIVER_INHALT });

    const zipPolyglot = await fetch(ocrUrl, {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: Buffer.concat([
        bauePng(1, 1),
        Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0x50, 0x4b, 0x05, 0x06]),
      ]),
    });
    expect(zipPolyglot.status).toBe(415);
    expect(await zipPolyglot.json()).toEqual({ ok: false, code: OCR_FEHLER_CODES.MAGIC_UNGUELTIG });

    // Kein Kindprozess für Bilder — auch bei truncated PNG/JPEG und >256 APPn-Bypass-Versuch!
    const truncPng = await fetch(ocrUrl, {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: Buffer.concat([PNG_SIG, Buffer.from("short", "latin1")]),
    });
    expect(truncPng.status).toBe(415);
    expect(await truncPng.json()).toEqual({ ok: false, code: OCR_FEHLER_CODES.MAGIC_UNGUELTIG });

    const truncJpg = await fetch(ocrUrl, {
      method: "POST",
      headers: { "content-type": "image/jpeg" },
      body: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
    });
    expect(truncJpg.status).toBe(415);
    expect(await truncJpg.json()).toEqual({ ok: false, code: OCR_FEHLER_CODES.MAGIC_UNGUELTIG });

    const noSofJpg = await fetch(ocrUrl, {
      method: "POST",
      headers: { "content-type": "image/jpeg" },
      body: Buffer.from([0xff, 0xd8, 0xff, 0xda, 0x00, 0x04, 0x00, 0x00, 0xff, 0xd9]),
    });
    expect(noSofJpg.status).toBe(415);
    expect(await noSofJpg.json()).toEqual({ ok: false, code: OCR_FEHLER_CODES.MAGIC_UNGUELTIG });

    const dummyApp = Buffer.from([0xff, 0xe0, 0x00, 0x02]);
    const vieleAppJpg = Buffer.concat([
      Buffer.from([0xff, 0xd8]),
      ...Array.from({ length: 260 }, () => dummyApp),
      baueJpeg(9_000, 9_000).subarray(2),
    ]);
    const appBypass = await fetch(ocrUrl, {
      method: "POST",
      headers: { "content-type": "image/jpeg" },
      body: vieleAppJpg,
    });
    expect(appBypass.status).toBe(413);
    expect(await appBypass.json()).toEqual({ ok: false, code: OCR_FEHLER_CODES.RENDER_LIMIT });

    expect(aufrufe).toEqual([]);

    // PDF mit normaler Seite 1 und 10000 x 10000 pts auf Seite 2 wird NACH pdfinfo -f 1 -l <max> und VOR pdftoppm/tesseract mit 413 blockiert
    const pdfBombe = await fetch(ocrUrl, {
      method: "POST",
      headers: { "content-type": "application/pdf" },
      body: SAUBER_PDF,
    });
    expect(pdfBombe.status).toBe(413);
    expect(await pdfBombe.json()).toEqual({ ok: false, code: OCR_FEHLER_CODES.RENDER_LIMIT });
    expect(aufrufe).toHaveLength(1);
    expect(aufrufe[0].binaer).toBe("pdfinfo");
    expect(aufrufe[0].args.slice(0, 4)).toEqual(["-f", "1", "-l", "20"]);
    expect(readdirSync(tmpWurzel)).toEqual([]);
  });
});

describe("Sidecar (55-F7B / 58): Ping, Bildgrenzen & Deploy-Profile", () => {
  const serverListe = [];

  afterEach(async () => {
    while (serverListe.length > 0) {
      const srv = serverListe.pop();
      await new Promise((resolve) => srv.close(() => resolve()));
    }
  });

  async function startePingAntwort(antwortBytes) {
    const srv = net.createServer((sock) => {
      sock.on("error", () => {});
      sock.once("data", () => {
        sock.end(antwortBytes);
      });
    });
    await new Promise((resolve) => srv.listen(0, "127.0.0.1", resolve));
    serverListe.push(srv);
    return srv.address().port;
  }

  it("weist manipulierte ClamAV-PONG-Antworten mit gesplitteten NUL-Bytes oder Nachlauf fail-closed ab", async () => {
    const splitPort = await startePingAntwort(Buffer.from("P\0ONG\0", "latin1"));
    const extraPort = await startePingAntwort(Buffer.from("PONG\0EXTRA", "latin1"));
    const okPort = await startePingAntwort(Buffer.from("PONG\0", "latin1"));

    const splitErg = await pruefeSidecarGesundheit({ konfig: { clamavHost: "127.0.0.1", clamavPort: splitPort }, fristMs: 500 });
    expect(splitErg.clamav).toEqual({ konfiguriert: true, erreichbar: false, code: SIDECAR_CODES.FEHLER });
    expect(splitErg.uploadBereit).toBe(false);

    const extraErg = await pruefeSidecarGesundheit({ konfig: { clamavHost: "127.0.0.1", clamavPort: extraPort }, fristMs: 500 });
    expect(extraErg.clamav).toEqual({ konfiguriert: true, erreichbar: false, code: SIDECAR_CODES.FEHLER });
    expect(extraErg.uploadBereit).toBe(false);

    const okErg = await pruefeSidecarGesundheit({ konfig: { clamavHost: "127.0.0.1", clamavPort: okPort }, fristMs: 500 });
    expect(okErg.clamav).toEqual({ konfiguriert: true, erreichbar: true, code: null });
    expect(okErg.uploadBereit).toBe(true);
    expect(okErg.auswertungBereit).toBe(false);
  });

  it("blockiert in sidecar.extrahiereDokument PNG-/JPEG-Pixelbomben vor dem OCR-Sidecar", async () => {
    const ocrSpy = vi.fn(async () => ({ format: "tsv", inhalt: "fake" }));
    const hook = erzeugeSidecarAdapterHook({
      konfig: { ocrUrl: "http://ocr-lokal:8080/ocr" },
      ocrAusfuehrer: ocrSpy,
    });

    const pngRes = await hook.extrahiereDokument({ mime: "image/png", bytes: bauePng(20_000, 20_000) });
    expect(pngRes).toMatchObject({
      verwendet: false,
      rueckfall: true,
      code: "UPLOAD_GROESSE",
      sidecarCode: SIDECAR_CODES.FEHLER,
      ergebnis: null,
      hinweis: SIDECAR_RUECKFALL_HINWEIS,
    });

    const jpgRes = await hook.extrahiereDokument({ mime: "image/jpeg", bytes: baueJpeg(15_000, 15_000) });
    expect(jpgRes).toMatchObject({
      verwendet: false,
      rueckfall: true,
      code: "UPLOAD_GROESSE",
      sidecarCode: SIDECAR_CODES.FEHLER,
      ergebnis: null,
    });
    expect(ocrSpy).not.toHaveBeenCalled();
  });

  it("hält EICAR fail-closed und verweigert stille Fake-Erfolge bei unerreichbarem ClamAV", async () => {
    expect(ALTPLAN_UPLOAD_AN).toBe(false);
    const eicar = erzeugeEicarTestPuffer();
    const hookEicar = erzeugeSidecarAdapterHook({
      konfig: { clamavHost: "127.0.0.1", clamavPort: 3310 },
      failClosedOhneScanner: true,
      clamavPruefer: async () => ({ urteil: "befall" }),
    });
    const befall = await hookEicar.pruefeDokument({ mime: "application/pdf", bytes: Buffer.concat([SAUBER_PDF, eicar]) });
    expect(befall).toMatchObject({
      urteil: "befall",
      pruefart: "clamav_sidecar",
      clamavAktiv: true,
      sidecarVerwendet: true,
      rueckfall: false,
    });

    const hookDown = erzeugeSidecarAdapterHook({
      konfig: { clamavHost: "127.0.0.1", clamavPort: 3310 },
      failClosedOhneScanner: true,
      clamavPruefer: async () => { throw { sidecarCode: SIDECAR_CODES.NICHT_ERREICHBAR }; },
    });
    const down = await hookDown.pruefeDokument({ mime: "application/pdf", bytes: SAUBER_PDF });
    expect(down).toMatchObject({
      urteil: "fehler",
      code: "SCAN_FEHLER",
      clamavAktiv: false,
      sidecarVerwendet: false,
      rueckfall: false,
      sidecarCode: SIDECAR_CODES.NICHT_ERREICHBAR,
    });
  });

  it("prüft compose.dok-lokal.yml und Dockerfiles auf MaxScanTime, AlertExceedsMax und OCR-Pixelgrenzen", async () => {
    const compose = readFileSync(path.join(WURZEL, "deploy", "compose.dok-lokal.yml"), "utf8");
    const clamDf = readFileSync(path.join(WURZEL, "deploy", "dok-lokal", "clamav-lokal", "Dockerfile"), "utf8");
    const ocrDf = readFileSync(path.join(WURZEL, "deploy", "dok-lokal", "ocr-lokal", "Dockerfile"), "utf8");

    expect(clamDf).toContain("MaxScanTime 25000");
    expect(clamDf).toContain("AlertExceedsMax yes");
    expect(clamDf).toContain("CLAMD_CONF_MaxScanTime=\"25000\"");
    expect(clamDf).toContain("CLAMD_CONF_AlertExceedsMax=\"yes\"");
    expect(compose).toContain("CLAMD_CONF_MaxScanTime: \"25000\"");
    expect(compose).toContain("CLAMD_CONF_AlertExceedsMax: \"yes\"");
    expect(compose).toContain("OCR_MAX_RENDER_BYTES: \"67108864\"");
    expect(compose).toContain("OCR_MAX_SEITE_PX: \"12000\"");
    expect(compose).toContain("OCR_MAX_PIXEL: \"64000000\"");
    expect(ocrDf).toContain("OCR_MAX_RENDER_BYTES=67108864");
    expect(ocrDf).toContain("OCR_MAX_SEITE_PX=12000");
    expect(ocrDf).toContain("OCR_MAX_PIXEL=64000000");

    const audit = await dokSidecarPruefungAusfuehren({
      composePfad: path.join(WURZEL, "deploy", "compose.dok-lokal.yml"),
      overlay: true,
    });
    expect(audit.ok).toBe(true);
    expect(audit.compose.verletzungen).toEqual([]);
  });
});

describe("KI-Gateway (53): Kostenfenster-Parität (10/2/0.50/70 €), zdrClaim/55d & 0 unautorisierte Calls", () => {
  it("bildet 10 / 2 / 0.50 / 70 € exakt ab und sperrt Obergrenze <= Fenster fail-closed", () => {
    const budget = geminiProduktivBudgetAusEnv(basisDevEnv());
    expect(budget).toMatchObject({
      budgetFehler: false,
      monatsbudgetGesamtEuro: 10,
      tagesbudgetGesamtEuro: 2,
      projektObergrenzeEuro: 70,
      fensterBudgetEuro: 0.5,
      effektivesMonatsBudgetEuro: 10,
      effektivesTagesBudgetEuro: 2,
    });

    const plan = geminiGuthabenPlan({
      gcpGuthabenEuro: 91.06,
      entwicklungsReserveEuro: 13.66,
      projektObergrenzeEuro: 70,
      fensterBudgetEuro: 0.5,
      automatischeAufladungAktiv: false,
    });
    expect(plan).toMatchObject({
      fehler: false,
      bereit: true,
      nachReserveEuro: 77.4,
      obergrenzeNettoEuro: 69.5,
      produktivMonatsBudgetEuro: 69.5,
    });

    const zuKlein = geminiProduktivBudgetAusEnv(basisDevEnv({
      [GEMINI_ENV_NAMEN.projektObergrenzeEuro]: "0.50",
      [GEMINI_ENV_NAMEN.fensterBudgetEuro]: "0.50",
    }));
    expect(zuKlein.budgetFehler).toBe(true);
    expect(zuKlein.effektivesMonatsBudgetEuro).toBe(0);
  });

  it("hält zdrClaim: false und 55-Tage-Missbrauchsüberwachung über UI-Hinweis, Developer-API-Fakten & Betreiberübersicht paritätisch", () => {
    expect(KI_DATENSCHUTZ_HINWEIS.zdrClaim).toBe(false);
    expect(KI_DATENSCHUTZ_HINWEIS.abuseMonitoringDays).toBe(55);
    expect(GEMINI_DEV_API_DATENSCHUTZ.zdrClaim).toBe(false);
    expect(GEMINI_DEV_API_DATENSCHUTZ.zeroDataRetentionVerfuegbar).toBe(false);
    expect(GEMINI_DEV_API_DATENSCHUTZ.missbrauchsUeberwachungTage).toBe(55);

    const ueb = geminiBetreiberUebersicht({ env: basisDevEnv() });
    expect(ueb.zdrClaim).toBe(false);
    expect(ueb.euHinweis).toContain("55 Tage Missbrauchsüberwachung");
    expect(ueb.euHinweis).toContain("kein ZDR");
    expect(ueb.euHinweis).toContain("API-Call-Logging in Google AI Studio deaktivieren");
  });

  it("führt 0 unautorisierte API-Calls bei fehlendem/zukünftigem AVV-Datum, Live-Schalter=aus oder CENTRIC_KI_MODUS=aus aus", async () => {
    const fetchSpy = vi.fn();
    expect(modusAusUmgebung({})).toBe("aus");
    expect(modusAusUmgebung({ CENTRIC_KI_MODUS: "aus" })).toBe("aus");

    for (const [label, extra] of [
      ["avv_fehlt", { [GEMINI_ENV_NAMEN.avvDatum]: "" }],
      ["avv_zukunft", { [GEMINI_ENV_NAMEN.avvDatum]: "2027-01-15" }],
      ["live_aus", { [GEMINI_ENV_NAMEN.liveSchalter]: "aus" }],
    ]) {
      const env = basisDevEnv(extra);
      const st = geminiLaufzeitStatus(env, () => FESTE_ZEIT_MS);
      expect(st.bereit, label).toBe(false);
      expect(geminiGatePruefen(env, () => FESTE_ZEIT_MS).offen, label).toBe(false);
      expect(erzeugeProduktivesGeminiGateway({
        env,
        jetzt: () => FESTE_ZEIT_MS,
        ladeBestand: () => ({ mandanten: [] }),
        tarifFuer: () => "intelligence",
        auditSenke: () => {},
        senke: () => {},
        fetchFn: fetchSpy,
      }), label).toBeNull();

      const lz = erzeugeGeminiLaufzeit({
        env,
        jetzt: () => FESTE_ZEIT_MS,
        ladeBestand: () => ({ mandanten: [] }),
        schluesselbund: erzeugeSchluesselbund({ env }),
        audit: erzeugeAudit({ senke: () => {}, jetzt: () => FESTE_ZEIT_MS }),
        versionen: { engine: "1.0", regelstand: "2026-12", tarifstand: "2026-12" },
        tarifFuer: () => "intelligence",
        senke: () => {},
        startStand: { betriebe: {}, gesamt: { tag: "", credits: 0, kostenTag: 0 } },
        fetchFn: fetchSpy,
      });
      expect(lz.gateOffen, label).toBe(false);
      await expect(lz.anbieter.erzeuge({
        modellKennung: "gemini-3.5-flash-lite",
        maxAusgabeTokens: 200,
        funktion: "F1",
        stufe: 1,
        schemaVersion: 1,
        paket: {},
      })).rejects.toMatchObject({ vorTransport: true });
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
