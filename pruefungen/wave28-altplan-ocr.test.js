/* ==========================================================================
   W28-ALTPLAN-OCR — 55-F7B / 58: HTTP-OCR-HEALTHCHECK & DYNAMISCHER /STATUS

   Prüft:
     1. `ocrGesundHttpPruefen` (aus `server/lib/intelligence/lokal-dokument/sidecar.mjs`):
        - 200 JSON `{"ok":true}` -> `erreichbar: true, code: null`.
        - Non-200 (503, 500, 404, 204), 200 `text/plain`, 200 `text/html`, 200 `{}`,
          200 `{"ok":false}`, defektes JSON, Nicht-Objekt-JSON und > 4 KiB -> `SIDECAR_FEHLER`.
        - 302-Redirect (`redirect: "error"`) und schließender Roh-TCP-Socket
          (ehemals falsch-positiv bei `tcpErreichbarProbe`) -> `SIDECAR_NICHT_ERREICHBAR`.
        - Hängende Antwort / Body-Stall und vorab abgebrochenes Signal -> `SIDECAR_FRIST`.
        - Ungültige/externe/SSRF-URLs -> `SIDECAR_UNGUELTIGES_ZIEL`, leer -> `SIDECAR_NICHT_KONFIGURIERT`.
        - Keine Rohfehler-, Pfad-, Versions- oder IP-Leaks.
     2. `GET /api/altplan-upload/status` (dynamische Live-Zustände):
        - `lokalModus: true` mit gesundem ClamAV + gesundem HTTP-OCR meldet
          `pruefart: "clamav_sidecar"`, `clamavAktiv: true`, `scannerStatus: "clamav_sidecar"`
          konsistent auf Top-Level, `lokaleVerarbeitung` und `sidecar`.
        - Bei TCP-only-OCR, OCR 503, OCR `200 {"ok":false}` oder OCR-Timeout bleibt
          `ocrErreichbar: false` und `auswertungBereit: false`.
        - Ohne ClamAV, bei Ausfall, schlechter `PONG`-Antwort, Timeout, `werkzeugProbe: null`,
          Sonden-Ausnahme oder aktivem KI-Notschalter fällt `/status` fail-closed auf
          `pruefart: "lokal_struktur"` und `clamavAktiv: false` zurück.
        - Bei `lokalModus: false` (Default AUS) wird `clamavAktiv` trotz erreichbarem
          Loopback-ClamAV nicht vorgetäuscht (`pruefart: "nicht_verbunden"`, `clamavAktiv: false`).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { deflateSync } from "node:zlib";

import { ocrGesundHttpPruefen } from "../server/lib/intelligence/lokal-dokument/sidecar.mjs";
import {
  PRUEFART_LOKAL_STRUKTUR,
  SIDECAR_KONFIG_ENV,
  SIDECAR_CODES,
  SIDECAR_RUECKFALL_HINWEIS,
  ZELLEN_STATUS,
  parsePdfBboxLayout,
  extrahierePdfSeitenInfo,
  dedupliziereRegionen,
  analysiereBildFarbhinweise,
  erzeugeLokaleOcrEngine,
  erkenneTabellenStruktur,
  zuordnenDienstplanEntwurf,
  pruefeAltplanPlausibilitaet,
  verarbeiteAltplanDokumentLokal,
} from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import { erzeugeSpeicherAttrappe } from "../server/lib/intelligence/quarantaene/speicher.mjs";

const WIRT = "127.0.0.1:3000";
const serverZumAufraeumen = [];

function registriereServer(srv, sockets = new Set()) {
  const schliessen = () => new Promise((resolve) => {
    if (typeof srv.closeAllConnections === "function") srv.closeAllConnections();
    for (const s of sockets) s.destroy();
    sockets.clear();
    srv.close(() => resolve());
  });
  serverZumAufraeumen.push({ schliessen });
  return schliessen;
}

function starteHttpStub(handler) {
  const sockets = new Set();
  const srv = http.createServer(handler);
  srv.on("connection", (sock) => {
    sockets.add(sock);
    sock.on("error", () => {});
    sock.on("close", () => sockets.delete(sock));
  });
  registriereServer(srv, sockets);
  return new Promise((resolve) => {
    srv.listen(0, "127.0.0.1", () => {
      const port = srv.address().port;
      resolve({
        port,
        ocrUrl: `http://127.0.0.1:${port}/ocr`,
        healthUrl: `http://127.0.0.1:${port}/health`,
      });
    });
  });
}

function starteRohTcpStub() {
  const sockets = new Set();
  const srv = net.createServer((sock) => {
    sockets.add(sock);
    sock.on("error", () => {});
    sock.on("close", () => sockets.delete(sock));
    sock.end();
  });
  registriereServer(srv, sockets);
  return new Promise((resolve) => {
    srv.listen(0, "127.0.0.1", () => {
      const port = srv.address().port;
      resolve({ port, ocrUrl: `http://127.0.0.1:${port}/ocr`, healthUrl: `http://127.0.0.1:${port}/health` });
    });
  });
}

function starteFakeClamd({ pingAntwort = "PONG\0", schweigend = false } = {}) {
  const sockets = new Set();
  const srv = net.createServer((sock) => {
    sockets.add(sock);
    sock.on("error", () => {});
    sock.on("close", () => sockets.delete(sock));
    let buf = Buffer.alloc(0);
    sock.on("data", (chunk) => {
      if (schweigend) return;
      buf = Buffer.concat([buf, chunk]);
      if (buf.subarray(0, 6).toString("latin1") === "zPING\0") {
        sock.end(pingAntwort);
      }
    });
  });
  registriereServer(srv, sockets);
  return new Promise((resolve) => {
    srv.listen(0, "127.0.0.1", () => {
      resolve({ host: "127.0.0.1", port: srv.address().port });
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

function loescheTestEnv() {
  delete process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL;
  delete process.env.CENTRIC_KI_NOTSCHALTER;
  delete process.env[SIDECAR_KONFIG_ENV.clamavHost];
  delete process.env[SIDECAR_KONFIG_ENV.clamavPort];
  delete process.env[SIDECAR_KONFIG_ENV.ocrUrl];
}

let wurzel, laden, daten, uploadMod, B, schutz, grenzeAlt, kontoSchreiben, ablageSchluessel, ltToken;
let nr = 0;

const anfrage = async (handler, pfad, { methode = "GET", token, contentType, body } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, "x-forwarded-for": `10.28.${Math.floor(nr / 250)}.${nr % 250}` };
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
  loescheTestEnv();
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w28-altplan-ocr-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-w28-altplan-ocr-0123456789";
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

  await B.bestandSchreiben(laden(), "w28ocr", {
    version: 9,
    mandanten: [{
      id: "m-w28",
      name: "Klinik W28",
      einheiten: [{ id: "e1" }],
      dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00" }],
      personen: [{
        id: "lt",
        vorname: "Klara",
        nachname: "Leitung",
        rolle: "leitung",
        personalnummer: "2801",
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

  await kontoSchreiben(laden(), ablageSchluessel("W28A-LLLL-0001"), {
    name: "Leitung W28",
    bestand: "w28ocr",
    rolle: "leitung",
    person: "lt",
    betrieb: 0,
    mandantId: "m-w28",
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  const login = await anfrage(daten, "/api/anmelden", {
    methode: "POST",
    contentType: "application/json",
    body: JSON.stringify({ zugangscode: "W28A-LLLL-0001" }),
  });
  expect(login.http, login.text).toBe(200);
  ltToken = login.daten.token;
}, 60000);

afterEach(async () => {
  loescheTestEnv();
  while (serverZumAufraeumen.length > 0) {
    await serverZumAufraeumen.pop().schliessen();
  }
});

afterAll(async () => {
  loescheTestEnv();
  if (schutz && grenzeAlt) schutz.GRENZEN.altplanupload = grenzeAlt;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("W28-ALTPLAN-OCR: ocrGesundHttpPruefen (HTTP /health fail-closed)", () => {
  it("akzeptiert ausschließlich 200 JSON {ok:true} und weist text/plain, text/html sowie {} ab", async () => {
    const jsonOk = await starteHttpStub((req, res) => {
      if (req.method === "GET" && req.url === "/health") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end('{"ok":true}');
        return;
      }
      res.writeHead(404);
      res.end();
    });
    expect(await ocrGesundHttpPruefen({ url: jsonOk.healthUrl, fristMs: 500 })).toEqual({
      erreichbar: true,
      code: null,
    });

    for (const [ct, body] of [
      ["text/plain; charset=utf-8", "ok"],
      ["text/html; charset=utf-8", "<html>ok</html>"],
      ["application/json", "{}"],
    ]) {
      const schlecht = await starteHttpStub((_req, res) => {
        res.writeHead(200, { "content-type": ct });
        res.end(body);
      });
      expect(await ocrGesundHttpPruefen({ url: schlecht.healthUrl, fristMs: 500 }), `${ct}:${body}`).toEqual({
        erreichbar: false,
        code: SIDECAR_CODES.FEHLER,
      });
    }
  });

  it("weist Non-200, 200 {ok:false}, defektes JSON, Nicht-Objekt-JSON und >4 KiB fail-closed ab", async () => {
    for (const status of [204, 404, 500, 503]) {
      const srv = await starteHttpStub((_req, res) => {
        res.writeHead(status, { "content-type": "text/plain" });
        res.end("Tesseract 5.3.0 /usr/share/secret");
      });
      const erg = await ocrGesundHttpPruefen({ url: srv.healthUrl, fristMs: 500 });
      expect(erg, `status=${status}`).toEqual({ erreichbar: false, code: SIDECAR_CODES.FEHLER });
      expect(JSON.stringify(erg)).not.toMatch(/Tesseract|5\.3\.0|secret/);
    }

    for (const body of ['{"ok":false}', '{"ok":"true"}', "{kaputt", "false", '"ok"', "", JSON.stringify({ ok: true, pad: "x".repeat(5000) })]) {
      const srv = await starteHttpStub((_req, res) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(body);
      });
      const erg = await ocrGesundHttpPruefen({ url: srv.healthUrl, fristMs: 500 });
      expect(erg, `body=${body.slice(0, 24)}`).toEqual({ erreichbar: false, code: SIDECAR_CODES.FEHLER });
    }
  });

  it("weist 302-Redirect, Roh-TCP-Socket (ohne HTTP) und geschlossenen Port als NICHT_ERREICHBAR ab", async () => {
    const redir = await starteHttpStub((_req, res) => {
      res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data" });
      res.end();
    });
    expect(await ocrGesundHttpPruefen({ url: redir.healthUrl, fristMs: 500 })).toEqual({
      erreichbar: false,
      code: SIDECAR_CODES.NICHT_ERREICHBAR,
    });

    const rohTcp = await starteRohTcpStub();
    expect(await ocrGesundHttpPruefen({ url: rohTcp.healthUrl, fristMs: 500 })).toEqual({
      erreichbar: false,
      code: SIDECAR_CODES.NICHT_ERREICHBAR,
    });

    const zuPort = await holeGeschlossenenPort();
    expect(await ocrGesundHttpPruefen({ url: `http://127.0.0.1:${zuPort}/health`, fristMs: 500 })).toEqual({
      erreichbar: false,
      code: SIDECAR_CODES.NICHT_ERREICHBAR,
    });
  });

  it("liefert SIDECAR_FRIST bei Timeout, JSON-Body-Stall und vorab abgebrochenem Signal", async () => {
    const stumm = await starteHttpStub((req, _res) => {
      req.resume();
    });
    const t0 = performance.now();
    expect(await ocrGesundHttpPruefen({ url: stumm.healthUrl, fristMs: 150 })).toEqual({
      erreichbar: false,
      code: SIDECAR_CODES.FRIST,
    });
    expect(performance.now() - t0).toBeLessThan(1500);

    const stall = await starteHttpStub((req, res) => {
      req.resume();
      res.writeHead(200, { "content-type": "application/json" });
      res.write('{"ok":');
    });
    const t1 = performance.now();
    expect(await ocrGesundHttpPruefen({ url: stall.healthUrl, fristMs: 150 })).toEqual({
      erreichbar: false,
      code: SIDECAR_CODES.FRIST,
    });
    expect(performance.now() - t1).toBeLessThan(1500);

    const ac = new AbortController();
    ac.abort();
    expect(await ocrGesundHttpPruefen({ url: stumm.healthUrl, fristMs: 500, signal: ac.signal })).toEqual({
      erreichbar: false,
      code: SIDECAR_CODES.FRIST,
    });
  });

  it("weist ungültige/externe/SSRF-URLs ab und meldet leere URLs als NICHT_KONFIGURIERT", async () => {
    for (const url of [
      "https://evil.example/health",
      "http://169.254.169.254/health",
      "http://user:pw@127.0.0.1:8080/health",
      "http://127.0.0.1:8080/health?debug=1",
      "http://127.0.0.1:8080/%2e%2e/health",
      "not-a-url",
    ]) {
      expect(await ocrGesundHttpPruefen({ url, fristMs: 500 }), url).toEqual({
        erreichbar: false,
        code: SIDECAR_CODES.UNGUELTIGES_ZIEL,
      });
    }

    for (const url of ["", null, undefined]) {
      expect(await ocrGesundHttpPruefen({ url, fristMs: 500 }), String(url)).toEqual({
        erreichbar: false,
        code: SIDECAR_CODES.NICHT_KONFIGURIERT,
      });
    }
  });
});

describe("W28-ALTPLAN-OCR: GET /api/altplan-upload/status (HTTP-OCR & dynamisches ClamAV)", () => {
  it("meldet clamav_sidecar/clamavAktiv:true und ocrErreichbar:true bei gesunden Loopback-Sidecars im Lokalmodus", async () => {
    const clam = await starteFakeClamd({ pingAntwort: "PONG\0" });
    const ocr = await starteHttpStub((req, res) => {
      if (req.method === "GET" && req.url === "/health") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end('{"ok":true}');
        return;
      }
      res.writeHead(404);
      res.end();
    });
    process.env[SIDECAR_KONFIG_ENV.clamavHost] = clam.host;
    process.env[SIDECAR_KONFIG_ENV.clamavPort] = String(clam.port);
    process.env[SIDECAR_KONFIG_ENV.ocrUrl] = ocr.ocrUrl;

    const h = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      speicher: erzeugeSpeicherAttrappe(),
      audit: () => {},
    });
    const st = await anfrage(h, "/api/altplan-upload/status", { token: ltToken });
    expect(st.http).toBe(200);
    expect(st.daten).toMatchObject({
      aktiviert: true,
      pruefart: "clamav_sidecar",
      clamavAktiv: true,
      scannerStatus: "clamav_sidecar",
      lokaleVerarbeitung: {
        pruefart: "clamav_sidecar",
        clamavAktiv: true,
      },
      lokaleWerkzeuge: {
        uploadBereit: true,
        auswertungBereit: true,
        fehlend: [],
        meldungen: [],
      },
      sidecar: {
        konfiguriert: true,
        clamavKonfiguriert: true,
        ocrKonfiguriert: true,
        rueckfallPruefart: PRUEFART_LOKAL_STRUKTUR,
        clamavAktiv: true,
        clamavErreichbar: true,
        ocrErreichbar: true,
        clamavCode: null,
        ocrCode: null,
        hinweis: null,
      },
    });
    expect(st.text).not.toMatch(/127\.0\.0\.1|\/health|\/ocr/);
  });

  it("degradiert ocrErreichbar fail-closed bei TCP-only-OCR, 503, 200 {ok:false}, Timeout und ungültiger URL", async () => {
    const clam = await starteFakeClamd({ pingAntwort: "PONG\0" });
    const faelle = [
      {
        name: "roh-tcp",
        setup: async () => (await starteRohTcpStub()).ocrUrl,
        code: SIDECAR_CODES.NICHT_ERREICHBAR,
      },
      {
        name: "http-503",
        setup: async () => (await starteHttpStub((_req, res) => { res.writeHead(503); res.end("err"); })).ocrUrl,
        code: SIDECAR_CODES.FEHLER,
      },
      {
        name: "unhealthy-json",
        setup: async () => (await starteHttpStub((_req, res) => {
          res.writeHead(200, { "content-type": "application/json" });
          res.end('{"ok":false}');
        })).ocrUrl,
        code: SIDECAR_CODES.FEHLER,
      },
      {
        name: "timeout",
        setup: async () => (await starteHttpStub((req) => { req.resume(); })).ocrUrl,
        code: SIDECAR_CODES.FRIST,
      },
      {
        name: "ungueltig",
        setup: async () => "https://evil.example/ocr",
        code: SIDECAR_CODES.UNGUELTIGES_ZIEL,
      },
    ];

    for (const fall of faelle) {
      process.env[SIDECAR_KONFIG_ENV.clamavHost] = clam.host;
      process.env[SIDECAR_KONFIG_ENV.clamavPort] = String(clam.port);
      process.env[SIDECAR_KONFIG_ENV.ocrUrl] = await fall.setup();

      const h = uploadMod.erzeugeAltplanUploadHandler({
        store: laden,
        lokalModus: true,
        speicher: erzeugeSpeicherAttrappe(),
        audit: () => {},
      });
      const st = await anfrage(h, "/api/altplan-upload/status", { token: ltToken });
      expect(st.http, fall.name).toBe(200);
      expect(st.daten, fall.name).toMatchObject({
        pruefart: "clamav_sidecar",
        clamavAktiv: true,
        lokaleWerkzeuge: {
          uploadBereit: true,
          auswertungBereit: false,
          fehlend: [fall.code],
          meldungen: [SIDECAR_RUECKFALL_HINWEIS],
        },
        sidecar: {
          clamavErreichbar: true,
          ocrErreichbar: false,
          clamavAktiv: true,
          ocrCode: fall.code,
          hinweis: SIDECAR_RUECKFALL_HINWEIS,
        },
      });
      expect(st.text, fall.name).not.toContain("evil.example");
    }
  });

  it("fällt fail-closed auf lokal_struktur/clamavAktiv:false zurück wenn ClamAV fehlt, gestört oder deaktiviert ist", async () => {
    const hOhne = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      speicher: erzeugeSpeicherAttrappe(),
      audit: () => {},
    });
    const stOhne = await anfrage(hOhne, "/api/altplan-upload/status", { token: ltToken });
    expect(stOhne.daten).toMatchObject({
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      scannerStatus: PRUEFART_LOKAL_STRUKTUR,
      lokaleVerarbeitung: { pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false },
      sidecar: { clamavAktiv: false, rueckfallPruefart: PRUEFART_LOKAL_STRUKTUR },
    });

    const hNullProbe = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      werkzeugProbe: null,
      speicher: erzeugeSpeicherAttrappe(),
      audit: () => {},
    });
    const stNull = await anfrage(hNullProbe, "/api/altplan-upload/status", { token: ltToken });
    expect(stNull.daten).toMatchObject({
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      lokaleVerarbeitung: { pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false },
      sidecar: { clamavAktiv: false },
    });

    const kaputtClam = await starteFakeClamd({ pingAntwort: "ERROR\0" });
    process.env[SIDECAR_KONFIG_ENV.clamavHost] = kaputtClam.host;
    process.env[SIDECAR_KONFIG_ENV.clamavPort] = String(kaputtClam.port);
    const hKaputt = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      speicher: erzeugeSpeicherAttrappe(),
      audit: () => {},
    });
    const stKaputt = await anfrage(hKaputt, "/api/altplan-upload/status", { token: ltToken });
    expect(stKaputt.daten).toMatchObject({
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      lokaleVerarbeitung: { pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false },
      sidecar: { clamavAktiv: false, clamavErreichbar: false, clamavCode: SIDECAR_CODES.FEHLER },
    });

    // Auch bei gesundem ClamAV bleibt clamavAktiv false, wenn der KI-Notschalter aktiv ist
    const gesundClam = await starteFakeClamd({ pingAntwort: "PONG\0" });
    process.env[SIDECAR_KONFIG_ENV.clamavHost] = gesundClam.host;
    process.env[SIDECAR_KONFIG_ENV.clamavPort] = String(gesundClam.port);
    process.env.CENTRIC_KI_NOTSCHALTER = "w28ocr/m-w28";
    const hNot = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      speicher: erzeugeSpeicherAttrappe(),
      audit: () => {},
    });
    const stNot = await anfrage(hNot, "/api/altplan-upload/status", { token: ltToken });
    expect(stNot.daten).toMatchObject({
      aktiviert: false,
      notschalterAktiv: true,
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      lokaleVerarbeitung: { pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false },
      sidecar: { clamavAktiv: false, clamavErreichbar: true },
    });
  });

  it("täuscht bei lokalModus:false (Default AUS) kein clamavAktiv vor, selbst wenn beide Sidecars antworten", async () => {
    const clam = await starteFakeClamd({ pingAntwort: "PONG\0" });
    const ocr = await starteHttpStub((req, res) => {
      if (req.method === "GET" && req.url === "/health") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end('{"ok":true}');
        return;
      }
      res.writeHead(404);
      res.end();
    });
    process.env[SIDECAR_KONFIG_ENV.clamavHost] = clam.host;
    process.env[SIDECAR_KONFIG_ENV.clamavPort] = String(clam.port);
    process.env[SIDECAR_KONFIG_ENV.ocrUrl] = ocr.ocrUrl;

    const hDefault = uploadMod.erzeugeAltplanUploadHandler({ store: laden, audit: () => {} });
    const st = await anfrage(hDefault, "/api/altplan-upload/status", { token: ltToken });
    expect(st.http).toBe(200);
    expect(st.daten).toMatchObject({
      aktiviert: false,
      pruefart: "nicht_verbunden",
      clamavAktiv: false,
      scannerStatus: "nicht_verbunden",
      sidecar: {
        clamavAktiv: false,
        clamavErreichbar: true,
        ocrErreichbar: true,
        clamavCode: null,
        ocrCode: null,
        hinweis: null,
      },
    });
  });
});

function baueRgbPngMitFarbe(breite, hoehe, rgb) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const chunk = (typ, daten) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(daten.length, 0);
    return Buffer.concat([len, Buffer.from(typ, "latin1"), daten, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(breite, 0);
  ihdr.writeUInt32BE(hoehe, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const raw = Buffer.alloc(hoehe * (1 + breite * 3));
  for (let y = 0; y < hoehe; y += 1) {
    const rowStart = y * (1 + breite * 3);
    raw[rowStart] = 0; // filter None
    for (let x = 0; x < breite; x += 1) {
      const px = rowStart + 1 + x * 3;
      raw[px] = rgb[0];
      raw[px + 1] = rgb[1];
      raw[px + 2] = rgb[2];
    }
  }
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

describe("ALT-03: Misch-PDFs, Farbhinweise, PSM-Retry, Randabschnitt & Quellreferenzen", () => {
  const TSV_KOPF = "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext";
  const MANDANT = {
    personen: [
      { id: "p1", vorname: "Anna", nachname: "Beispiel" },
      { id: "p2", vorname: "Berta", nachname: "Muster" },
    ],
    dienstarten: [
      { id: "F", kurz: "F", name: "Früh" },
      { id: "S", kurz: "S", name: "Spät" },
    ],
  };

  it("parst bbox-layout XML (XXE fail-closed), erkennt Misch-PDF und dedupliziert überlappende Regionen", async () => {
    expect(parsePdfBboxLayout('<!DOCTYPE x [<!ENTITY a "b">]><page width="595" height="842"></page>').ok).toBe(false);

    const xml = [
      '<page width="595" height="842">',
      '  <word xMin="10" yMin="20" xMax="60" yMax="34">Name</word>',
      '  <word xMin="120" yMin="20" xMax="200" yMax="34">2027-01-01</word>',
      '  <word xMin="10" yMin="50" xMax="60" yMax="64">Anna</word>',
      '  <word xMin="120" yMin="50" xMax="140" yMax="64">F</word>',
      "</page>",
      '<page width="595" height="842"></page>',
    ].join("\n");
    const parsed = parsePdfBboxLayout(xml);
    expect(parsed.ok).toBe(true);
    expect(parsed.textloseSeiten).toEqual([2]);
    expect(parsed.seiten[0].woerter[0].bbox).toEqual([10, 20, 50, 14]);

    const gemischtPdf = Buffer.from("%PDF-1.4\n1 0 obj<</Subtype /Image /Filter /DCTDecode>>endobj\nBT (Anna) Tj ET\n%%EOF", "latin1");
    expect(extrahierePdfSeitenInfo(gemischtPdf)).toMatchObject({ hatBildobjekte: true, istGemischtesPdf: true });

    const dedup = dedupliziereRegionen(
      [{ seite: 1, text: "Anna", bbox: [10, 50, 50, 14], quelle: "pdftotext_bbox" }],
      [
        { seite: 1, text: "Anna", bbox: [11, 51, 48, 13], conf: 88 },
        { seite: 1, text: "Berta", bbox: [10, 90, 50, 14], conf: 90 },
      ],
    );
    expect(dedup.duplikateEntfernt).toBe(1);
    expect(dedup.ocrBehaltenAnzahl).toBe(1);
    expect(dedup.woerter.map((w) => w.text)).toEqual(["Anna", "Berta"]);

    const pngSeite = baueRgbPngMitFarbe(595, 842, [255, 255, 255]);
    const ocrAufrufe = [];
    const engine = erzeugeLokaleOcrEngine({
      regionenModus: true,
      bildSeiten: [1],
      ausfuehren: async (bin, args) => {
        if (bin === "pdftotext") return { code: 0, stdout: xml };
        if (bin === "pdftoppm") {
          ocrAufrufe.push(`ppm:${args.join(" ")}`);
          return { code: 0, stdout: pngSeite };
        }
        ocrAufrufe.push(`tess:${args.join(" ")}`);
        return {
          code: 0,
          stdout: [
            TSV_KOPF,
            "5\t1\t1\t1\t1\t1\t10\t50\t50\t14\t90\tAnna",
            "5\t1\t1\t1\t1\t2\t120\t50\t20\t14\t90\tF",
            "5\t1\t1\t1\t2\t1\t10\t90\t50\t14\t91\tBerta",
            "5\t1\t1\t1\t2\t2\t120\t90\t20\t14\t92\tS",
          ].join("\n"),
        };
      },
    });
    const erg = await engine({ mime: "application/pdf", bytes: gemischtPdf });
    expect(erg.quelle).toBe("gemischt_pdf");
    expect(erg.deduplizierteRegionen).toBe(2);
    expect(ocrAufrufe.filter((x) => x.startsWith("ppm:"))).toHaveLength(2);
  });

  it("erfasst RGB-Farbhinweise vor Graustufen und führt PSM-Retry bei schwacher Erkennung aus", async () => {
    const rotesPng = baueRgbPngMitFarbe(8, 8, [220, 40, 40]);
    const farben = analysiereBildFarbhinweise(rotesPng);
    expect(farben).toMatchObject({ verfuegbar: true, methode: "png_rgb_scanline", vorGraustufenErforderlich: true });
    expect(farben.dominierendeFarben).toContain("rot");
    expect(analysiereBildFarbhinweise(Buffer.from([0xff, 0xd8, 0xff, 0xe0])).methode).toBe("kopf_nur");

    const psmVersuche = [];
    const engine = erzeugeLokaleOcrEngine({
      ausfuehren: async (_bin, args) => {
        const psm = args[args.indexOf("--psm") + 1];
        psmVersuche.push(psm);
        if (psm === "6") {
          return { code: 0, stdout: `${TSV_KOPF}\n5\t1\t1\t1\t1\t1\t10\t10\t30\t12\t40\t???\n` };
        }
        return {
          code: 0,
          stdout: [
            TSV_KOPF,
            "5\t1\t1\t1\t1\t1\t10\t10\t40\t12\t94\tName",
            "5\t1\t1\t1\t1\t2\t120\t10\t60\t12\t94\t2027-01-01",
          ].join("\n"),
        };
      },
    });
    const erg = await engine({ mime: "image/png", bytes: rotesPng });
    expect(psmVersuche).toEqual(["6", "4"]);
    expect(erg.psmVerwendet).toBe("4");
    expect(erg.retryAusgefuehrt).toBe(true);
    expect(erg.farbhinweise.dominierendeFarben).toContain("rot");
  });

  it("markiert abgeschnittene OCR-Ränder & unlesbare Randzellen explizit (ALT-08) und trennt Zellstatus", () => {
    const gekapptTsv = [
      TSV_KOPF,
      "5\t1\t1\t1\t1\t1\t10\t10\t40\t12\t95\tName",
      "5\t1\t1\t1\t1\t2\t120\t10\t60\t12\t95\t2027-01-01",
      "5\t1\t1\t1\t1\t3\t220\t10\t60\t12\t95\t2027-01-02",
      "5\t1\t1\t1\t2\t1\t10\t40\t40\t12\t95\tAnna",
      "5\t1\t1\t1\t2\t2\t120\t40\t20\t12\t95\tF",
      "5\t1\t1\t1\t2\t3\t220\t40\t20\t12\t42\tS…",
      "5\t1\t1\t1\t3\t1\t10\t70\t40\t12\t95\tBerta",
      "5\t1\t1\t1\t3\t2\t120\t70\t20\t12\t95\tS",
    ].join("\n");
    const tab = erkenneTabellenStruktur({ format: "tsv", inhalt: gekapptTsv });
    expect(tab.bildQualitaet.randAbschnittVerdacht).toBe(true);
    expect(tab.bildQualitaet.fehlendeBereiche.length).toBeGreaterThanOrEqual(2);
    expect(tab.bildQualitaet.fehlendeBereicheHinweis).toContain("nicht ergänzt");
    expect(tab.kopfMeta[0].bbox).toEqual([10, 10, 40, 12]);

    const entwurf = zuordnenDienstplanEntwurf(tab, {
      personen: [
        { id: "p1", vorname: "Anna", nachname: "" },
        { id: "p2", vorname: "Berta", nachname: "" },
      ],
      dienstarten: MANDANT.dienstarten,
    }, { monat: "2027-01" });
    expect(entwurf.zellenStatusZaehler.nicht_lesbar).toBe(1);
    expect(entwurf.zellenStatusZaehler.nicht_sichtbar).toBe(1);
    const plaus = pruefeAltplanPlausibilitaet(entwurf, {
      personen: [{ id: "p1" }, { id: "p2" }],
      dienstarten: MANDANT.dienstarten,
    });
    expect(plaus.warnungen).toEqual(expect.arrayContaining([
      expect.stringContaining("NICHT_SICHTBARE_ZELLEN"),
      expect.stringContaining("NICHT_LESBARE_ZELLEN"),
    ]));

    // Vollständige Statustrennung im gemeinsamen Quellreferenz-Modell
    const statusTsv = [
      TSV_KOPF,
      "5\t1\t1\t1\t1\t1\t10\t10\t40\t12\t95\tName",
      "5\t1\t1\t1\t1\t2\t100\t10\t60\t12\t95\t2027-01-01",
      "5\t1\t1\t1\t1\t3\t190\t10\t60\t12\t95\t2027-01-02",
      "5\t1\t1\t1\t1\t4\t280\t10\t60\t12\t95\t2027-01-03",
      "5\t1\t1\t1\t1\t5\t370\t10\t60\t12\t95\t2027-01-04",
      "5\t1\t1\t1\t1\t6\t460\t10\t60\t12\t95\t2027-01-05",
      "5\t1\t1\t1\t2\t1\t10\t40\t40\t12\t95\tAnna",
      "5\t1\t1\t1\t2\t2\t100\t40\t20\t12\t95\tF",
      "5\t1\t1\t1\t2\t3\t190\t40\t20\t12\t95\t-",
      "5\t1\t1\t1\t2\t4\t280\t40\t35\t12\t95\tUrlaub",
      "5\t1\t1\t1\t2\t6\t460\t40\t20\t12\t20\t???",
    ].join("\n");
    const verarb = verarbeiteAltplanDokumentLokal({
      mime: "image/png",
      bytes: baueRgbPngMitFarbe(4, 4, [20, 120, 220]),
      mandant: { personen: [{ id: "p1", vorname: "Anna", nachname: "" }], dienstarten: MANDANT.dienstarten },
      monat: "2027-01",
      ocrErgebnis: { format: "tsv", inhalt: statusTsv },
    });
    expect(verarb.farbhinweise.dominierendeFarben).toContain("blau");
    expect(verarb.zellenStatusZaehler).toMatchObject({
      zugeordnet: 1,
      dienstfrei: 1,
      abwesenheit: 1,
      leer: 1,
      nicht_lesbar: 1,
    });
    const refZugeordnet = verarb.quellreferenzen.find((r) => r.zeile === 2 && r.spalte === 2);
    expect(refZugeordnet).toMatchObject({
      format: "tsv",
      seite: 1,
      zeile: 2,
      spalte: 2,
      bbox: [100, 40, 20, 12],
      erkannteRolle: "schicht_code",
      zuordnungsgrund: "dienstart_exakt",
      status: ZELLEN_STATUS.ZUGEORDNET,
    });
    expect(JSON.stringify(verarb.quellreferenzen)).not.toContain("Anna");
  });

  it("ordnet personalnummer in Spalte 0 vorrangig zu und weist doppelte personalnummer fail-closed ab (ALT-08 #3)", () => {
    const mandantPnr = {
      personen: [
        { id: "p-alt", personalnummer: "PN-100", vorname: "Anna", nachname: "Doppelt" },
        { id: "PN-100", personalnummer: "PN-200", vorname: "Anna", nachname: "Doppelt" },
        { id: "p-dup1", personalnummer: "PN-999", vorname: "Clara", nachname: "Eins" },
        { id: "p-dup2", personalnummer: "PN-999", vorname: "Dora", nachname: "Zwei" },
      ],
      dienstarten: MANDANT.dienstarten,
    };
    const tab = erkenneTabellenStruktur("Personalnummer\t2027-01-01\t2027-01-02\n  pn-100  \tF\tS\nPN-999\tF\tS\n");
    const entwurf = zuordnenDienstplanEntwurf(tab, mandantPnr, { monat: "2027-01" });
    expect(entwurf.unbekanntePersonen).toEqual([]);
    expect(entwurf.mehrdeutigePersonen).toEqual(["PN-999"]);
    expect(entwurf.zuordnungen).toHaveLength(2);
    expect(entwurf.zuordnungen[0]).toMatchObject({ personId: "p-alt", datum: "2027-01-01", dienstId: "F" });
    expect(entwurf.zuordnungen[1]).toMatchObject({ personId: "p-alt", datum: "2027-01-02", dienstId: "S" });
    expect(entwurf.quellreferenzen.find((r) => r.zeile === 2 && r.spalte === 1)).toMatchObject({
      erkannteRolle: "person",
      zuordnungsgrund: "personalnummer_eindeutig",
      status: ZELLEN_STATUS.ZUGEORDNET,
    });
    expect(JSON.stringify(entwurf.quellreferenzen)).not.toMatch(/PN-100|PN-999/);
  });

  it("erkennt Titelzeilen, verschobene Personenspalten, transponiertes Layout, F+S-Mehrfachschichten und abgeschnittene OCR-Zellen ohne stillen Verlust (PR #955)", () => {
    const mTest = {
      personen: [
        { id: "p1", personalnummer: "TP-10", vorname: "Anna", nachname: "Eins" },
        { id: "p2", personalnummer: "TP-20", vorname: "Berta", nachname: "Zwei" },
        { id: "p3", personalnummer: null, vorname: "Clara", nachname: "Doppelt" },
        { id: "p4", personalnummer: null, vorname: "Clara", nachname: "Doppelt" },
      ],
      dienstarten: [...MANDANT.dienstarten, { id: "N", kurz: "N", name: "Nacht" }],
    };

    // 1) Titelzeilen vor Kopfzeile + Semikolon-Erkennung + F+S / F+ZZZ
    const banner = erkenneTabellenStruktur(
      "Dienstplan\nHinweis Zeile 2\nPersonalnummer;Name;04.01.2027;05.01.2027;06.01.2027\n\nTP-10;Eins, Anna;F+S;F+ZZZ;N\n",
    );
    const eBanner = zuordnenDienstplanEntwurf(banner, mTest, { monat: "2027-01" });
    expect(eBanner.spalten).toEqual(["2027-01-04", "2027-01-05", "2027-01-06"]);
    expect(eBanner.zuordnungen.filter((z) => z.datum === "2027-01-04").map((z) => ({ d: z.dienstId, g: z.geteilt, p: z.pruefungErforderlich }))).toEqual([
      { d: "F", g: true, p: false },
      { d: "S", g: true, p: false },
    ]);
    expect(eBanner.zuordnungen.find((z) => z.datum === "2027-01-05")).toMatchObject({ dienstId: null, pruefungErforderlich: true, status: ZELLEN_STATUS.UNBEKANNTER_CODE });

    // 2) Verschobene Personenspalten (Notiz + leere Spalte vor Personalnummer/Name)
    const shiftTab = erkenneTabellenStruktur(
      "Notiz;;Personalnummer;Name;04.01.2027;05.01.2027\nZ-1;;TP-10;Eins, Anna;F;S\nZ-2;;TP-20;Zwei, Berta;S;N\n",
    );
    const eShift = zuordnenDienstplanEntwurf(shiftTab, mTest, { monat: "2027-01" });
    expect(eShift.ungueltigeDaten).toEqual([]);
    expect(eShift.unbekanntePersonen).toEqual([]);
    expect(eShift.zuordnungen).toHaveLength(4);
    expect(eShift.zuordnungen.every((z) => !z.pruefungErforderlich)).toBe(true);

    // 3) Transponiertes Layout (Tage × Personen) inkl. fail-closed bei Namensdublette
    const transTab = erkenneTabellenStruktur("Datum;TP-10;Doppelt, Clara\n04.01.2027;F;S\n05.01.2027;S;N\n");
    const eTrans = zuordnenDienstplanEntwurf(transTab, mTest, { monat: "2027-01" });
    expect(eTrans.mehrdeutigePersonen).toEqual(["Doppelt, Clara"]);
    expect(eTrans.zuordnungen).toHaveLength(2);
    expect(eTrans.zuordnungen.map((z) => ({ p: z.personId, d: z.datum, s: z.dienstId }))).toEqual([
      { p: "p1", d: "2027-01-04", s: "F" },
      { p: "p1", d: "2027-01-05", s: "S" },
    ]);

    // 4) Abgeschnittene rechte OCR-Spalte landet explizit als prüfpflichtig (nicht_sichtbar) in zuordnungen
    const cropTsv = [
      TSV_KOPF,
      "5\t1\t1\t1\t1\t1\t20\t20\t70\t16\t96\tName",
      "5\t1\t1\t1\t1\t2\t110\t20\t70\t16\t96\t11.01.2027",
      "5\t1\t1\t1\t1\t3\t200\t20\t70\t16\t96\t12.01.2027",
      "5\t1\t1\t1\t2\t1\t20\t44\t70\t16\t96\tEins, Anna",
      "5\t1\t1\t1\t2\t2\t110\t47\t70\t16\t96\tF",
      "5\t1\t1\t1\t3\t1\t20\t68\t70\t16\t96\tZwei, Berta",
      "5\t1\t1\t1\t3\t2\t110\t71\t70\t16\t96\tS",
    ].join("\n");
    const eCrop = zuordnenDienstplanEntwurf(erkenneTabellenStruktur({ format: "tsv", inhalt: cropTsv }), mTest, { monat: "2027-01" });
    expect(eCrop.zuordnungen.filter((z) => z.status === ZELLEN_STATUS.NICHT_SICHTBAR)).toHaveLength(2);
    expect(eCrop.zuordnungen.filter((z) => z.status === ZELLEN_STATUS.NICHT_SICHTBAR).every((z) => z.dienstId === null && z.pruefungErforderlich === true)).toBe(true);
  });
});
