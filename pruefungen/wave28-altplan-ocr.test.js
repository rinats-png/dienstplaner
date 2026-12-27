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

import { ocrGesundHttpPruefen } from "../server/lib/intelligence/lokal-dokument/sidecar.mjs";
import {
  PRUEFART_LOKAL_STRUKTUR,
  SIDECAR_KONFIG_ENV,
  SIDECAR_CODES,
  SIDECAR_RUECKFALL_HINWEIS,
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
