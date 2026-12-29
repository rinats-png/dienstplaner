/* ==========================================================================
   PROD-37 — AUDIT `dok-lokal` P1-FIXES (55-F7B / 58)

   Verifiziert die 3 behobenen P1-Vertragslücken:
     1. `altplan-upload.mjs`: explizite Env-Schalter
        - `CENTRIC_DOK_FAIL_CLOSED_SCANNER` (streng `=== "true"`, Vorgabe `false`)
        - `CENTRIC_DOK_ERZWINGE_DSFA` (streng `=== "true"`, Vorgabe `false`)
        - Timeout-Überschreibung per Option (`sidecarFristMs`, `scannerFristMs`,
          `ocrFristMs`) und Env (`CENTRIC_DOK_SCANNER_TIMEOUT_MS`,
          `CENTRIC_DOK_OCR_TIMEOUT_MS`); `ALTPLAN_UPLOAD_AN` bleibt `false`.
     2. `sidecar.mjs`: getrennte konfigurierbare Timeouts (Vorgabe je `30_000 ms`,
        passend zu ClamAV `ReadTimeout: 30` und `OCR_TIMEOUT_MS=30000`),
        sensibel auf `[100, 60_000]` begrenzt, keine `process.env`-Lecks bei
        explizitem `konfig`-Objekt.
     3. `deploy/dok-lokal/ocr-lokal/server.mjs`: Standard `OCR_MAX_GLEICHZEITIG`
        ist `1` (statt `2`), damit `128m /tmp`-tmpfs nicht überlaufen kann
        (`2 × 64 MiB + 2 × 10 MiB = 148 MiB > 128 MiB`).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  SIDECAR_CODES,
  SIDECAR_GRENZEN,
  SIDECAR_KONFIG_ENV,
  erzeugeFailClosedSidecarScannerAdapter,
  erzeugeSidecarAdapterHook,
  leseSidecarKonfig,
} from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import { erzeugeSpeicherAttrappe } from "../server/lib/intelligence/quarantaene/speicher.mjs";
import { crc32 } from "../server/lib/intelligence/upload/metadaten.mjs";
import {
  OCR_FEHLER_CODES,
  OCR_STANDARD_GRENZEN,
  erzeugeOcrServer,
  leseOcrKonfig,
} from "../deploy/dok-lokal/ocr-lokal/server.mjs";

const WIRT = "127.0.0.1:3000";
const FESTE_ZEIT_MS = Date.parse("2026-12-26T22:00:00.000Z");
const SAUBER_PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n", "latin1");
const SAUBER_PNG = (() => {
  const chunk = (typ, daten) => {
    const t = Buffer.from(typ, "ascii");
    const l = Buffer.alloc(4);
    l.writeUInt32BE(daten.length, 0);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc32(Buffer.concat([t, daten])), 0);
    return Buffer.concat([l, t, daten, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const idat = Buffer.from([0x78, 0x9c, 0x63, 0x60, 0x60, 0x60, 0x00, 0x00, 0x00, 0x04, 0x00, 0x01]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
})();

const ENV_SCHLUESSEL = Object.freeze([
  "CENTRIC_ALTPLAN_UPLOAD_LOKAL",
  "CENTRIC_DOK_FAIL_CLOSED_SCANNER",
  "CENTRIC_DOK_ERZWINGE_DSFA",
  SIDECAR_KONFIG_ENV.clamavHost,
  SIDECAR_KONFIG_ENV.clamavPort,
  SIDECAR_KONFIG_ENV.ocrUrl,
  SIDECAR_KONFIG_ENV.scannerTimeoutMs,
  SIDECAR_KONFIG_ENV.ocrTimeoutMs,
]);

function loescheDokEnv() {
  for (const k of ENV_SCHLUESSEL) delete process.env[k];
}

const offeneAufraeumer = [];
afterEach(async () => {
  loescheDokEnv();
  while (offeneAufraeumer.length > 0) {
    const fn = offeneAufraeumer.pop();
    await fn();
  }
});

function holeGeschlossenenPort() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

function starteStummenClamd() {
  const sockets = new Set();
  const srv = net.createServer((sock) => {
    sockets.add(sock);
    sock.on("error", () => {});
    sock.on("close", () => sockets.delete(sock));
  });
  offeneAufraeumer.push(() => new Promise((resolve) => {
    for (const s of sockets) s.destroy();
    sockets.clear();
    srv.close(() => resolve());
  }));
  return new Promise((resolve) => {
    srv.listen(0, "127.0.0.1", () => {
      resolve({ host: "127.0.0.1", port: srv.address().port });
    });
  });
}

describe("PROD-37 (1): ocr-lokal Standard-Parallelität maxGleichzeitig === 1", () => {
  it("begrenzt Standard-maxGleichzeitig auf 1 (128m /tmp-Schutz) und erlaubt expliziten Override", () => {
    expect(OCR_STANDARD_GRENZEN.maxGleichzeitig).toBe(1);
    expect(leseOcrKonfig({}).maxGleichzeitig).toBe(1);
    expect(leseOcrKonfig({ OCR_MAX_GLEICHZEITIG: "2" }).maxGleichzeitig).toBe(2);
    expect(() => leseOcrKonfig({ OCR_MAX_GLEICHZEITIG: "0" })).toThrow();
  });

  it("weist mit Standard-Konfiguration eine zweite parallele POST /ocr-Anfrage mit 503 OCR_AUSGELASTET ab", async () => {
    const tmpWurzel = await mkdtemp(path.join(tmpdir(), "centric-prod37-ocr-"));
    let freigeben;
    let gestartet;
    const hatGestartet = new Promise((resolve) => { gestartet = resolve; });
    const darfWeiter = new Promise((resolve) => { freigeben = resolve; });

    const server = erzeugeOcrServer({
      tmpWurzel,
      logger: () => {},
      ausfuehren: async () => {
        gestartet();
        await darfWeiter;
        return { code: 0, stdout: "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n", stderr: "" };
      },
    });
    const info = await server.starten({ host: "127.0.0.1", port: 0 });
    offeneAufraeumer.push(async () => {
      freigeben();
      await server.schliessen();
      await rm(tmpWurzel, { recursive: true, force: true });
    });

    const url = `http://127.0.0.1:${info.port}/ocr`;
    const erste = fetch(url, {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: SAUBER_PNG,
    });
    await hatGestartet;

    const zweite = await fetch(url, {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: SAUBER_PNG,
    });
    expect(zweite.status).toBe(503);
    expect(await zweite.json()).toEqual({ ok: false, code: OCR_FEHLER_CODES.AUSGELASTET });

    freigeben();
    const ersteRes = await erste;
    expect(ersteRes.status).toBe(200);
  });
});

describe("PROD-37 (2): sidecar.mjs getrennte konfigurierbare Timeouts (30 s Vorgabe)", () => {
  it("exportiert getrennte Env-Namen und 30-s-Standardgrenzen statt hartem 2-s-Timeout", () => {
    expect(SIDECAR_KONFIG_ENV.scannerTimeoutMs).toBe("CENTRIC_DOK_SCANNER_TIMEOUT_MS");
    expect(SIDECAR_KONFIG_ENV.ocrTimeoutMs).toBe("CENTRIC_DOK_OCR_TIMEOUT_MS");
    expect(SIDECAR_GRENZEN.standardFristMs).toBe(30_000);
    expect(SIDECAR_GRENZEN.standardScannerFristMs).toBe(30_000);
    expect(SIDECAR_GRENZEN.standardOcrFristMs).toBe(30_000);
    expect(leseSidecarKonfig({})).toMatchObject({
      scannerFristMs: 30_000,
      ocrFristMs: 30_000,
    });
  });

  it("parst und begrenzt CENTRIC_DOK_SCANNER_TIMEOUT_MS und CENTRIC_DOK_OCR_TIMEOUT_MS unabhängig", () => {
    expect(leseSidecarKonfig({
      [SIDECAR_KONFIG_ENV.scannerTimeoutMs]: "15000",
      [SIDECAR_KONFIG_ENV.ocrTimeoutMs]: "45000",
    })).toMatchObject({
      scannerFristMs: 15_000,
      ocrFristMs: 45_000,
    });

    // Obergrenze 60_000 ms wird erzwungen
    expect(leseSidecarKonfig({
      [SIDECAR_KONFIG_ENV.scannerTimeoutMs]: "999999",
      [SIDECAR_KONFIG_ENV.ocrTimeoutMs]: "120000",
    })).toMatchObject({
      scannerFristMs: 60_000,
      ocrFristMs: 60_000,
    });

    // Ungültige oder zu kleine Werte fallen sicher auf 30_000 ms zurück
    for (const schlecht of ["", "0", "50", "99", "-100", "1.5", "abc", "1000\n", "   "]) {
      expect(leseSidecarKonfig({
        [SIDECAR_KONFIG_ENV.scannerTimeoutMs]: schlecht,
        [SIDECAR_KONFIG_ENV.ocrTimeoutMs]: schlecht,
      }), JSON.stringify(schlecht)).toMatchObject({
        scannerFristMs: 30_000,
        ocrFristMs: 30_000,
      });
    }
  });

  it("reicht getrennte Timeouts aus Env und Optionen an ClamAV und OCR weiter ohne konfig-Env-Leak", async () => {
    let gesehnClam = null;
    let gesehnOcr = null;
    const hookEnv = erzeugeSidecarAdapterHook({
      env: {
        [SIDECAR_KONFIG_ENV.clamavHost]: "clamav",
        [SIDECAR_KONFIG_ENV.ocrUrl]: "http://ocr-lokal:8080/ocr",
        [SIDECAR_KONFIG_ENV.scannerTimeoutMs]: "12000",
        [SIDECAR_KONFIG_ENV.ocrTimeoutMs]: "42000",
      },
      clamavPruefer: async (opts) => { gesehnClam = opts.fristMs; return { urteil: "sauber" }; },
      ocrAusfuehrer: async (opts) => { gesehnOcr = opts.fristMs; return { format: "text", inhalt: "ok" }; },
    });
    expect(hookEnv.pruefeStatus()).toMatchObject({
      scannerFristMs: 12_000,
      ocrFristMs: 42_000,
      fristMs: 12_000,
    });
    await hookEnv.pruefeDokument({ mime: "application/pdf", bytes: SAUBER_PDF });
    await hookEnv.extrahiereDokument({ mime: "application/pdf", bytes: SAUBER_PDF });
    expect(gesehnClam).toBe(12_000);
    expect(gesehnOcr).toBe(42_000);

    // Explizite Optionen übersteuern Env; gemeinsames fristMs bleibt rückwärtskompatibel
    let optClam = null;
    let optOcr = null;
    const hookOpt = erzeugeSidecarAdapterHook({
      env: {
        [SIDECAR_KONFIG_ENV.clamavHost]: "clamav",
        [SIDECAR_KONFIG_ENV.ocrUrl]: "http://ocr-lokal:8080/ocr",
        [SIDECAR_KONFIG_ENV.scannerTimeoutMs]: "12000",
        [SIDECAR_KONFIG_ENV.ocrTimeoutMs]: "42000",
      },
      fristMs: 500,
      ocrFristMs: 8_000,
      clamavPruefer: async (opts) => { optClam = opts.fristMs; return { urteil: "sauber" }; },
      ocrAusfuehrer: async (opts) => { optOcr = opts.fristMs; return { format: "text", inhalt: "ok" }; },
    });
    await hookOpt.pruefeDokument({ mime: "application/pdf", bytes: SAUBER_PDF });
    await hookOpt.extrahiereDokument({ mime: "application/pdf", bytes: SAUBER_PDF });
    expect(optClam).toBe(500);
    expect(optOcr).toBe(8_000);

    // Explizites konfig-Objekt darf process.env.CENTRIC_DOK_* nicht leaken
    process.env[SIDECAR_KONFIG_ENV.scannerTimeoutMs] = "1500";
    let isoClam = null;
    const isoScanner = erzeugeFailClosedSidecarScannerAdapter({
      konfig: { clamavHost: "clamav", clamavPort: 3310 },
      clamavPruefer: async (opts) => { isoClam = opts.fristMs; return { urteil: "sauber" }; },
    });
    await isoScanner.pruefe(SAUBER_PDF, { mime: "application/pdf" });
    expect(isoClam).toBe(30_000);

    // Fail-closed Adapter liest env wenn konfig nicht übergeben wurde
    let envAdapterClam = null;
    const envAdapter = erzeugeFailClosedSidecarScannerAdapter({
      env: {
        [SIDECAR_KONFIG_ENV.clamavHost]: "clamav",
        [SIDECAR_KONFIG_ENV.scannerTimeoutMs]: "18000",
      },
      clamavPruefer: async (opts) => { envAdapterClam = opts.fristMs; return { urteil: "sauber" }; },
    });
    await envAdapter.pruefe(SAUBER_PDF, { mime: "application/pdf" });
    expect(envAdapterClam).toBe(18_000);
  });
});

describe("PROD-37 (3): altplan-upload.mjs Env-Schalter & Timeout-Verdrahtung", () => {
  let wurzel, laden, daten, uploadMod, B, schutz, grenzeAlt, kontoSchreiben, ablageSchluessel, ltToken;
  let seq = 0;

  const anfrage = async (handler, pfad, { methode = "GET", token, contentType, body } = {}) => {
    seq += 1;
    const kopf = { host: WIRT, "x-forwarded-for": `10.37.0.${seq}` };
    if (methode === "POST" || methode === "DELETE") kopf.origin = `http://${WIRT}`;
    if (contentType) kopf["content-type"] = contentType;
    if (token) kopf.authorization = `Bearer ${token}`;
    const res = await handler(new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: kopf,
      body: methode !== "GET" && methode !== "HEAD" ? body : undefined,
    }), {});
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { /* leer */ }
    return { http: res.status, daten: json, text };
  };

  beforeAll(async () => {
    loescheDokEnv();
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-prod37-http-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-prod37-test-0123456789ab";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    schutz = await import("../server/lib/schutz.mjs");
    grenzeAlt = { ...schutz.GRENZEN.altplanupload };
    schutz.GRENZEN.altplanupload = { ...grenzeAlt, versuche: 100000 };
    daten = (await import("../server/funktionen/daten.mjs")).default;
    uploadMod = await import("../server/funktionen/altplan-upload.mjs");
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    B = await import("../server/lib/bestand.mjs");

    await B.bestandSchreiben(laden(), "p37", {
      version: 9,
      mandanten: [{
        id: "m-37",
        name: "Klinik Prod37",
        einheiten: [{ id: "e1" }],
        dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00" }],
        personen: [{
          id: "lt",
          vorname: "Erika",
          nachname: "Musterleitung",
          rolle: "leitung",
          personalnummer: "3701",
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

    await kontoSchreiben(laden(), ablageSchluessel("P37A-LLLL-0001"), {
      name: "Leitung Prod37",
      bestand: "p37",
      rolle: "leitung",
      person: "lt",
      betrieb: 0,
      mandantId: "m-37",
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const login = await anfrage(daten, "/api/anmelden", {
      methode: "POST",
      contentType: "application/json",
      body: JSON.stringify({ zugangscode: "P37A-LLLL-0001" }),
    });
    expect(login.http).toBe(200);
    ltToken = login.daten.token;
  }, 60000);

  afterAll(async () => {
    loescheDokEnv();
    if (schutz && grenzeAlt) schutz.GRENZEN.altplanupload = grenzeAlt;
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("hält ALTPLAN_UPLOAD_AN=false und schaltet beide neuen Env-Schalter nur bei exakt 'true' ein", () => {
    expect(uploadMod.ALTPLAN_UPLOAD_AN).toBe(false);
    expect(uploadMod.config.aktiv("/api/altplan-upload")).toBe(false);
    expect(uploadMod.DOK_FAIL_CLOSED_SCANNER_SCHALTER).toBe("CENTRIC_DOK_FAIL_CLOSED_SCANNER");
    expect(uploadMod.DOK_ERZWINGE_DSFA_SCHALTER).toBe("CENTRIC_DOK_ERZWINGE_DSFA");

    expect(uploadMod.istFailClosedOhneScannerAktiv({})).toBe(false);
    expect(uploadMod.istErzwingeDsfaLokalAktiv({})).toBe(false);
    for (const falsch of ["", "false", "1", "TRUE", " true", "true ", "ja", "on"]) {
      expect(uploadMod.istFailClosedOhneScannerAktiv({ CENTRIC_DOK_FAIL_CLOSED_SCANNER: falsch }), falsch).toBe(false);
      expect(uploadMod.istErzwingeDsfaLokalAktiv({ CENTRIC_DOK_ERZWINGE_DSFA: falsch }), falsch).toBe(false);
    }
    expect(uploadMod.istFailClosedOhneScannerAktiv({ CENTRIC_DOK_FAIL_CLOSED_SCANNER: "true" })).toBe(true);
    expect(uploadMod.istErzwingeDsfaLokalAktiv({ CENTRIC_DOK_ERZWINGE_DSFA: "true" })).toBe(true);
  });

  it("aktiviert Fail-Closed-503 per CENTRIC_DOK_FAIL_CLOSED_SCANNER=true und lässt explizite Option gewinnen", async () => {
    const zuPort = await holeGeschlossenenPort();
    process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL = "true";
    process.env[SIDECAR_KONFIG_ENV.clamavHost] = "127.0.0.1";
    process.env[SIDECAR_KONFIG_ENV.clamavPort] = String(zuPort);
    process.env.CENTRIC_DOK_FAIL_CLOSED_SCANNER = "true";

    const speicher = erzeugeSpeicherAttrappe();
    const hFailClosed = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      speicher,
      audit: () => {},
      jetzt: () => FESTE_ZEIT_MS,
    });
    const res503 = await anfrage(hFailClosed, "/api/altplan-upload", {
      methode: "POST",
      token: ltToken,
      contentType: "application/pdf",
      body: SAUBER_PDF,
    });
    expect(res503.http).toBe(503);
    expect(res503.daten).toMatchObject({
      code: "UPLOAD_INTERN",
      zustand: "verworfen",
      clamavAktiv: false,
      sidecarRueckfall: false,
      sidecarCode: SIDECAR_CODES.NICHT_ERREICHBAR,
    });
    const key = speicher.schluessel("f7b:").find((k) => k.endsWith(`:${res503.daten.id}`));
    expect(speicher.roh(key).bytes).toBeNull();

    // Explizite Option failClosedOhneScanner: false übersteuert Env
    const hOverride = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      failClosedOhneScanner: false,
      speicher: erzeugeSpeicherAttrappe(),
      audit: () => {},
      jetzt: () => FESTE_ZEIT_MS,
    });
    const res201 = await anfrage(hOverride, "/api/altplan-upload", {
      methode: "POST",
      token: ltToken,
      contentType: "application/pdf",
      body: SAUBER_PDF,
    });
    expect(res201.http).toBe(201);
    expect(res201.daten).toMatchObject({
      zustand: "geprueft",
      sidecarRueckfall: true,
      clamavAktiv: false,
    });
  });

  it("erzwingt DSFA-Tor per CENTRIC_DOK_ERZWINGE_DSFA=true und übernimmt scannerFristMs/Env-Timeout", async () => {
    process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL = "true";
    process.env.CENTRIC_DOK_ERZWINGE_DSFA = "true";

    const speicherDsfa = erzeugeSpeicherAttrappe();
    const hDsfa = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      speicher: speicherDsfa,
      werkzeugProbe: null,
      audit: () => {},
      jetzt: () => FESTE_ZEIT_MS,
    });
    const st = await anfrage(hDsfa, "/api/altplan-upload/status", { token: ltToken });
    expect(st.http).toBe(200);
    expect(st.daten).toMatchObject({
      uploadBereit: false,
      lokalBereit: false,
      dsfaPflichtLokal: true,
      dsfaLokalVorbehalt: false,
      dsfaHinweis: uploadMod.DSFA_LOKAL_VORBEHALT_HINWEIS,
    });
    const postDsfa = await anfrage(hDsfa, "/api/altplan-upload", {
      methode: "POST",
      token: ltToken,
      contentType: "application/pdf",
      body: SAUBER_PDF,
    });
    expect(postDsfa.http).toBe(503);
    expect(postDsfa.daten.code).toBe("UPLOAD_DSFA_AUSSTEHEND");
    expect(speicherDsfa.schluessel("f7b:")).toEqual([]);

    // Explizite Option erzwingeDsfaLokal: false + Timeout-Override gegen stummen Mock-clamd
    const stumm = await starteStummenClamd();
    process.env[SIDECAR_KONFIG_ENV.clamavHost] = stumm.host;
    process.env[SIDECAR_KONFIG_ENV.clamavPort] = String(stumm.port);
    process.env.CENTRIC_DOK_FAIL_CLOSED_SCANNER = "true";
    process.env[SIDECAR_KONFIG_ENV.scannerTimeoutMs] = "150";

    const start = performance.now();
    const hTimeout = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      erzwingeDsfaLokal: false,
      speicher: erzeugeSpeicherAttrappe(),
      audit: () => {},
      jetzt: () => FESTE_ZEIT_MS,
    });
    const resTimeout = await anfrage(hTimeout, "/api/altplan-upload", {
      methode: "POST",
      token: ltToken,
      contentType: "application/pdf",
      body: SAUBER_PDF,
    });
    expect(performance.now() - start).toBeLessThan(1500);
    expect(resTimeout.http).toBe(503);
    expect(resTimeout.daten).toMatchObject({
      code: "UPLOAD_INTERN",
      zustand: "verworfen",
      sidecarRueckfall: false,
      sidecarCode: SIDECAR_CODES.FRIST,
    });
  });
});
