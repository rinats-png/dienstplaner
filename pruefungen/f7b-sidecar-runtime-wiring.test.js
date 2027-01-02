/* ==========================================================================
   P34-W01 / WP-A — F7B / 58 HTTP + SIDECAR FAIL-CLOSED RUNTIME-VERDRAHTUNG

   Prüft:
     1. Default-AUS bleibt unverändert (`ALTPLAN_UPLOAD_AN === false`,
        `CENTRIC_ALTPLAN_UPLOAD_LOKAL` ungesetzt → 404 auf Upload/Objektwegen).
     2. `GET /api/altplan-upload/status` führt die rein lesende Sidecar-Sonde
        über `werkzeugProbe` aus: nur Booleans, feste `SIDECAR_CODES` und
        `SIDECAR_RUECKFALL_HINWEIS` — keine Host-Pfade, keine Binärversionen,
        keine Secrets, kurze Frist ohne Hänger.
     3. `erzeugeAltplanUploadHandler()` verdrahtet `erzeugeSidecarAdapterHook()`
        (über `leseSidecarKonfig(process.env)`, per DI überschreibbar) strikt
        fail-closed: ohne Env / bei unerreichbarem oder defektem Daemon sauberer
        Rückfall auf `lokal_struktur` / `clamavAktiv: false` mit
        `SIDECAR_RUECKFALL_HINWEIS`.
     4. Loopback-ClamAV-Stub (`zPING` + `zINSTREAM`) mit rein synthetischem
        Prüfmuster (ohne rohen EICAR-Text): sauber, synthetischer Befall (Bytes
        sofort `null`), Tiefenverteidigung, Müllantwort, Hash-Abweichung,
        gleichzeitige Uploads (`AsyncLocalStorage`-Isolation), RBAC/Mandant.
     5. Verdrahtete Unterwege `POST /api/altplan-upload/:id/freigeben` und
        `POST /api/altplan-upload/:id/uebernommen` bleiben bei Schalter AUS 404
        und erzwingen im aktiven Modus RBAC, Mandantenisolation und Zustandsautomat.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  PRUEFART_LOKAL_STRUKTUR,
  SIDECAR_KONFIG_ENV,
  SIDECAR_CODES,
  SIDECAR_RUECKFALL_HINWEIS,
  MIME_CSV,
} from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import { erzeugeSpeicherAttrappe } from "../server/lib/intelligence/quarantaene/speicher.mjs";

const WIRT = "127.0.0.1:3000";
const SAUBER_PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF", "latin1");
const SYNTHETISCH_MUSTER = Buffer.from("SYNTHETISCHES-TESTMUSTER-HARMLOS-0123456789", "utf8");
const PNG_POLYGLOT = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from("<script>alert(1)</script>"),
]);
const sha256Hex = (bytes) => createHash("sha256").update(bytes).digest("hex");

const serverZumAufraeumen = [];
function merkeServer(srv) {
  serverZumAufraeumen.push(srv);
  return srv;
}

function starteFakeClamd({ pingAntwort = "PONG\0", instreamAntwort = () => "stream: OK\0", schweigend = false } = {}) {
  return new Promise((resolve) => {
    const srv = net.createServer((sock) => {
      const teile = [];
      let erledigt = false;
      sock.on("error", () => {});
      sock.on("data", (chunk) => {
        if (erledigt || schweigend) return;
        teile.push(chunk);
        const alles = Buffer.concat(teile);
        if (alles.subarray(0, 6).toString("latin1") === "zPING\0") {
          erledigt = true;
          sock.end(pingAntwort);
          return;
        }
        if (alles.subarray(0, 10).toString("latin1") === "zINSTREAM\0" && alles.length >= 14) {
          let off = 10;
          while (off + 4 <= alles.length) {
            const len = alles.readUInt32BE(off);
            off += 4;
            if (len === 0) {
              erledigt = true;
              sock.end(instreamAntwort(alles));
              return;
            }
            if (off + len > alles.length) return;
            off += len;
          }
        }
      });
    });
    merkeServer(srv);
    srv.listen(0, "127.0.0.1", () => {
      resolve({ host: "127.0.0.1", port: srv.address().port });
    });
  });
}

function starteFakeTcpPort() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      req.resume();
      if (req.method === "GET" && req.url === "/health") {
        res.writeHead(200, { "content-type": "application/json", connection: "close" });
        res.end('{"ok":true}');
        return;
      }
      res.writeHead(404, { connection: "close" });
      res.end();
    });
    merkeServer(srv);
    srv.listen(0, "127.0.0.1", () => {
      resolve({ host: "127.0.0.1", port: srv.address().port, url: `http://127.0.0.1:${srv.address().port}/ocr` });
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

function loescheSidecarEnv() {
  delete process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL;
  delete process.env[SIDECAR_KONFIG_ENV.clamavHost];
  delete process.env[SIDECAR_KONFIG_ENV.clamavPort];
  delete process.env[SIDECAR_KONFIG_ENV.ocrUrl];
}

let wurzel, laden, daten, uploadMod, B, schutz, grenzeAlt, kontoSchreiben, ablageSchluessel;
let nr = 0;
const T = {};

const anfrage = async (handler, pfad, { methode = "GET", token, contentType, body, headers = {} } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, "x-forwarded-for": `10.34.${Math.floor(nr / 250)}.${nr % 250}`, ...headers };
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

const anmelden = async (handler, code, rolle, personId, mandantId, raum, extra = {}) => {
  await kontoSchreiben(laden(), ablageSchluessel(code), {
    name: `${rolle} ${personId}`,
    bestand: raum,
    rolle,
    person: personId,
    betrieb: 0,
    mandantId,
    angelegt: "2026-01-01T00:00:00.000Z",
    ...extra,
  });
  const res = await anfrage(handler, "/api/anmelden", {
    methode: "POST",
    contentType: "application/json",
    body: JSON.stringify({ zugangscode: code }),
  });
  expect(res.daten.token, res.text).toBeTruthy();
  return res.daten.token;
};

const erstelleBetrieb = (id, vorname, nachname, pnr) => ({
  id,
  name: `Betrieb ${id}`,
  einheiten: [{ id: "e1" }],
  dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00" }],
  personen: [
    {
      id: "lt",
      vorname,
      nachname,
      rolle: "leitung",
      personalnummer: `${pnr}1`,
      bereich: "ALLE",
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    },
    {
      id: "ma",
      vorname: "Erika",
      nachname: "Testperson",
      rolle: "mitarbeiter",
      personalnummer: `${pnr}2`,
      bereich: "ALLE",
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    },
  ],
  abweichungen: {},
  abwesenheiten: [],
  nachrichten: [],
  notrufe: [],
  anfragen: [],
  einstellungen: {},
});

beforeAll(async () => {
  loescheSidecarEnv();
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p34-w01-sidecar-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-p34-w01-test-0123456789";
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

  await B.bestandSchreiben(laden(), "p34a", {
    version: 9,
    mandanten: [erstelleBetrieb("m-a", "Anna", "Weberknecht", "100")],
  }, { durch: "Pruefung" });
  await B.bestandSchreiben(laden(), "p34b", {
    version: 9,
    mandanten: [erstelleBetrieb("m-b", "Berta", "Mustermann", "200")],
  }, { durch: "Pruefung" });

  T.lt = await anmelden(daten, "P34A-LLLL-0001", "leitung", "lt", "m-a", "p34a");
  T.lt2 = await anmelden(daten, "P34B-LLLL-0002", "leitung", "lt", "m-b", "p34b");
  T.ma = await anmelden(daten, "P34A-MMMM-0003", "mitarbeiter", "ma", "m-a", "p34a");
}, 60000);

afterEach(async () => {
  loescheSidecarEnv();
  while (serverZumAufraeumen.length > 0) {
    const s = serverZumAufraeumen.pop();
    await new Promise((resolve) => s.close(() => resolve()));
  }
});

afterAll(async () => {
  loescheSidecarEnv();
  if (schutz && grenzeAlt) schutz.GRENZEN.altplanupload = grenzeAlt;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("P34-W01: Produktions-Default & Statussonde (fail-closed, 0 Leaks)", () => {
  it("lässt ALTPLAN_UPLOAD_AN=false und liefert auf /status nur Booleans, feste Codes und Rückfallhinweis", async () => {
    expect(uploadMod.ALTPLAN_UPLOAD_AN).toBe(false);
    expect(uploadMod.config.aktiv("/api/altplan-upload")).toBe(false);
    expect(uploadMod.config.aktiv("/api/altplan-upload/status")).toBe(true);

    const post = await anfrage(uploadMod.default, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: SAUBER_PDF,
    });
    expect(post.http).toBe(404);
    expect(post.daten.code).toBe("UPLOAD_AUS");

    const st = await anfrage(uploadMod.default, "/api/altplan-upload/status", { token: T.lt });
    expect(st.http).toBe(200);
    expect(st.daten).toMatchObject({
      aktiviert: false,
      bereit: false,
      uploadBereit: false,
      ocrBereit: false,
      lokalBereit: false,
      pruefart: "nicht_verbunden",
      clamavAktiv: false,
      scannerKonfiguriert: false,
      scannerStatus: "nicht_verbunden",
      ocrStatus: "nicht_verbunden",
      lokaleWerkzeuge: {
        uploadBereit: false,
        auswertungBereit: false,
        fehlend: [SIDECAR_CODES.NICHT_KONFIGURIERT],
        meldungen: [SIDECAR_RUECKFALL_HINWEIS],
      },
      sidecar: {
        konfiguriert: false,
        clamavKonfiguriert: false,
        ocrKonfiguriert: false,
        clamavFehler: false,
        ocrFehler: false,
        rueckfallPruefart: PRUEFART_LOKAL_STRUKTUR,
        clamavAktiv: false,
        clamavErreichbar: false,
        ocrErreichbar: false,
        clamavCode: SIDECAR_CODES.NICHT_KONFIGURIERT,
        ocrCode: SIDECAR_CODES.NICHT_KONFIGURIERT,
        hinweis: SIDECAR_RUECKFALL_HINWEIS,
      },
    });
    expect(st.daten.offeneTore).toEqual(expect.arrayContaining(["schalter_aus", "scanner_daemon", "E-26", "BE-02"]));
    expect(st.text).not.toMatch(/\/data|\/home|\/usr|CENTRIC_|apiKey|secret|version\s*\d|clamav\s+\d/i);
  });

  it("erkennt unerreichbare, ungültige, fehlerhafte und hängende Sidecar-Ziele schnell und ohne Leak", async () => {
    const geschlossenerPort = await holeGeschlossenenPort();
    process.env[SIDECAR_KONFIG_ENV.clamavHost] = "127.0.0.1";
    process.env[SIDECAR_KONFIG_ENV.clamavPort] = String(geschlossenerPort);
    process.env[SIDECAR_KONFIG_ENV.ocrUrl] = `http://127.0.0.1:${geschlossenerPort}/ocr`;

    const hUnerreichbar = uploadMod.erzeugeAltplanUploadHandler({ store: laden, audit: () => {} });
    const st1 = await anfrage(hUnerreichbar, "/api/altplan-upload/status", { token: T.lt });
    expect(st1.http).toBe(200);
    expect(st1.daten.lokaleWerkzeuge).toEqual({
      uploadBereit: false,
      auswertungBereit: false,
      fehlend: [SIDECAR_CODES.NICHT_ERREICHBAR],
      meldungen: [SIDECAR_RUECKFALL_HINWEIS],
    });
    expect(st1.daten.sidecar).toMatchObject({
      konfiguriert: true,
      clamavErreichbar: false,
      ocrErreichbar: false,
      clamavCode: SIDECAR_CODES.NICHT_ERREICHBAR,
      ocrCode: SIDECAR_CODES.NICHT_ERREICHBAR,
      clamavAktiv: false,
      hinweis: SIDECAR_RUECKFALL_HINWEIS,
    });
    expect(st1.text).not.toMatch(/ECONNREFUSED|127\.0\.0\.1|\/ocr/);

    process.env[SIDECAR_KONFIG_ENV.clamavHost] = "evil.example.org";
    process.env[SIDECAR_KONFIG_ENV.ocrUrl] = "https://evil.example.org/secret";
    const hUngueltig = uploadMod.erzeugeAltplanUploadHandler({ store: laden, audit: () => {} });
    const st2 = await anfrage(hUngueltig, "/api/altplan-upload/status", { token: T.lt });
    expect(st2.http).toBe(200);
    expect(st2.daten.sidecar).toMatchObject({
      konfiguriert: false,
      clamavFehler: true,
      ocrFehler: true,
      clamavCode: SIDECAR_CODES.UNGUELTIGES_ZIEL,
      ocrCode: SIDECAR_CODES.UNGUELTIGES_ZIEL,
      hinweis: SIDECAR_RUECKFALL_HINWEIS,
    });
    expect(st2.text).not.toMatch(/evil\.example\.org|secret/);

    const kaputtClam = await starteFakeClamd({ pingAntwort: "ClamAV 9.9.9 /var/lib/geheim\0" });
    loescheSidecarEnv();
    process.env[SIDECAR_KONFIG_ENV.clamavHost] = kaputtClam.host;
    process.env[SIDECAR_KONFIG_ENV.clamavPort] = String(kaputtClam.port);
    const hKaputt = uploadMod.erzeugeAltplanUploadHandler({ store: laden, audit: () => {} });
    const st3 = await anfrage(hKaputt, "/api/altplan-upload/status", { token: T.lt });
    expect(st3.http).toBe(200);
    expect(st3.daten.sidecar).toMatchObject({
      clamavErreichbar: false,
      clamavCode: SIDECAR_CODES.FEHLER,
      ocrCode: SIDECAR_CODES.NICHT_KONFIGURIERT,
      hinweis: SIDECAR_RUECKFALL_HINWEIS,
    });
    expect(st3.text).not.toMatch(/9\.9\.9|\/var\/lib|geheim/);

    const stummClam = await starteFakeClamd({ schweigend: true });
    process.env[SIDECAR_KONFIG_ENV.clamavHost] = stummClam.host;
    process.env[SIDECAR_KONFIG_ENV.clamavPort] = String(stummClam.port);
    const hStumm = uploadMod.erzeugeAltplanUploadHandler({ store: laden, audit: () => {} });
    const start = performance.now();
    const st4 = await anfrage(hStumm, "/api/altplan-upload/status", { token: T.lt });
    expect(performance.now() - start).toBeLessThan(1500);
    expect(st4.http).toBe(200);
    expect(st4.daten.sidecar).toMatchObject({
      clamavErreichbar: false,
      clamavCode: SIDECAR_CODES.FRIST,
      hinweis: SIDECAR_RUECKFALL_HINWEIS,
    });
  });

  it("meldet erreichbare Loopback-Sidecars ohne clamavAktiv auf /status vorzutäuschen und bereinigt DI-Sonden", async () => {
    const clam = await starteFakeClamd({ pingAntwort: "PONG\0" });
    const ocr = await starteFakeTcpPort();
    process.env[SIDECAR_KONFIG_ENV.clamavHost] = clam.host;
    process.env[SIDECAR_KONFIG_ENV.clamavPort] = String(clam.port);
    process.env[SIDECAR_KONFIG_ENV.ocrUrl] = ocr.url;

    const hOk = uploadMod.erzeugeAltplanUploadHandler({ store: laden, audit: () => {} });
    const stOk = await anfrage(hOk, "/api/altplan-upload/status", { token: T.lt });
    expect(stOk.http).toBe(200);
    expect(stOk.daten.clamavAktiv).toBe(false);
    expect(stOk.daten.lokaleWerkzeuge).toEqual({
      uploadBereit: true,
      auswertungBereit: true,
      fehlend: [],
      meldungen: [],
    });
    expect(stOk.daten.sidecar).toMatchObject({
      konfiguriert: true,
      clamavKonfiguriert: true,
      ocrKonfiguriert: true,
      clamavErreichbar: true,
      ocrErreichbar: true,
      clamavCode: null,
      ocrCode: null,
      clamavAktiv: false,
      hinweis: null,
    });
    expect(stOk.text).not.toMatch(/127\.0\.0\.1|\/ocr/);

    const hRogueProbe = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      audit: () => {},
      werkzeugProbe: async () => ({
        uploadBereit: false,
        auswertungBereit: false,
        fehlend: [],
        meldungen: [],
        clamavCode: "/etc/passwd",
        ocrCode: "1.2.3-secret",
      }),
    });
    const stRogue = await anfrage(hRogueProbe, "/api/altplan-upload/status", { token: T.lt });
    expect(stRogue.http).toBe(200);
    expect(stRogue.daten.sidecar.clamavCode).toBeNull();
    expect(stRogue.daten.sidecar.ocrCode).toBeNull();
    expect(stRogue.text).not.toMatch(/\/etc\/passwd|1\.2\.3-secret/);

    const hKaputtProbe = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      audit: () => {},
      werkzeugProbe: async () => { throw new Error("Interner Pfad /geheim/secret"); },
    });
    const stKaputt = await anfrage(hKaputtProbe, "/api/altplan-upload/status", { token: T.lt });
    expect(stKaputt.http).toBe(200);
    expect(stKaputt.daten.lokaleWerkzeuge).toEqual({
      uploadBereit: false,
      auswertungBereit: false,
      fehlend: ["SONDE_FEHLER"],
      meldungen: [],
    });
    expect(stKaputt.text).not.toMatch(/geheim|secret/);

    const hOhneProbe = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      audit: () => {},
      werkzeugProbe: null,
    });
    const stOhne = await anfrage(hOhneProbe, "/api/altplan-upload/status", { token: T.lt });
    expect(stOhne.http).toBe(200);
    expect(stOhne.daten.lokaleWerkzeuge).toBeNull();
  });

  it("revalidiert injizierte sidecarAdapter.konfig und liest bei fehlendem konfig kein process.env", async () => {
    const clam = await starteFakeClamd({ pingAntwort: "PONG\0" });
    process.env[SIDECAR_KONFIG_ENV.clamavHost] = clam.host;
    process.env[SIDECAR_KONFIG_ENV.clamavPort] = String(clam.port);

    const hBadKonfig = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      audit: () => {},
      sidecarAdapter: {
        konfig: { clamavHost: "evil.example.org", clamavPort: 3310, ocrUrl: "https://evil.example.org/ocr" },
        pruefeStatus: () => ({ konfiguriert: false, clamavFehler: true, ocrFehler: true }),
        pruefeDokument: async () => ({ urteil: "sauber", sha256: "" }),
      },
    });
    const st1 = await anfrage(hBadKonfig, "/api/altplan-upload/status", { token: T.lt });
    expect(st1.daten.sidecar).toMatchObject({
      clamavErreichbar: false,
      ocrErreichbar: false,
      clamavCode: SIDECAR_CODES.UNGUELTIGES_ZIEL,
      ocrCode: SIDECAR_CODES.UNGUELTIGES_ZIEL,
    });

    const hOhneKonfig = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      audit: () => {},
      sidecarAdapter: {
        pruefeStatus: () => ({ konfiguriert: false, clamavFehler: false, ocrFehler: false }),
        pruefeDokument: async () => ({ urteil: "sauber", sha256: "" }),
      },
    });
    const st2 = await anfrage(hOhneKonfig, "/api/altplan-upload/status", { token: T.lt });
    expect(st2.daten.sidecar).toMatchObject({
      clamavErreichbar: false,
      clamavCode: SIDECAR_CODES.NICHT_KONFIGURIERT,
      hinweis: SIDECAR_RUECKFALL_HINWEIS,
    });
  });
});

describe("P34-W01: POST /api/altplan-upload Sidecar-Verdrahtung (lokalModus)", () => {
  it("fällt ohne Sidecar-Env und bei unerreichbarem Port sauber auf lokal_struktur zurück", async () => {
    const speicher = erzeugeSpeicherAttrappe();
    const hOhneEnv = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      speicher,
      audit: () => {},
    });
    const csvRes = await anfrage(hOhneEnv, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: MIME_CSV,
      body: Buffer.from("Name;2027-01-01\nAnna Weberknecht;F\n"),
    });
    expect(csvRes.http).toBe(201);
    expect(csvRes.daten).toMatchObject({
      zustand: "geprueft",
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      sidecarVerwendet: false,
      sidecarRueckfall: true,
      sidecarCode: SIDECAR_CODES.NICHT_KONFIGURIERT,
      sidecarHinweis: SIDECAR_RUECKFALL_HINWEIS,
    });

    const speicherPoly = erzeugeSpeicherAttrappe();
    const hPoly = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      speicher: speicherPoly,
      audit: () => {},
    });
    const polyRes = await anfrage(hPoly, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "image/png",
      body: PNG_POLYGLOT,
    });
    expect(polyRes.http).toBe(422);
    expect(polyRes.daten).toMatchObject({
      code: "UPLOAD_AKTIV",
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
    });
    expect(speicherPoly.schluessel("f7b:")).toEqual([]);

    const geschlossenerPort = await holeGeschlossenenPort();
    process.env[SIDECAR_KONFIG_ENV.clamavHost] = "127.0.0.1";
    process.env[SIDECAR_KONFIG_ENV.clamavPort] = String(geschlossenerPort);
    const hDown = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      speicher: erzeugeSpeicherAttrappe(),
      audit: () => {},
    });
    const downRes = await anfrage(hDown, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: SAUBER_PDF,
    });
    expect(downRes.http).toBe(201);
    expect(downRes.daten).toMatchObject({
      zustand: "geprueft",
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      sidecarVerwendet: false,
      sidecarRueckfall: true,
      sidecarCode: SIDECAR_CODES.NICHT_ERREICHBAR,
      sidecarHinweis: SIDECAR_RUECKFALL_HINWEIS,
    });
    expect(downRes.text).not.toContain("ECONNREFUSED");
  });

  it("nutzt Loopback-ClamAV-Stub (sauber, synthetischer Befall, Tiefenverteidigung, Müllantwort)", async () => {
    const sauberSrv = await starteFakeClamd({ instreamAntwort: () => "stream: OK\0" });
    process.env[SIDECAR_KONFIG_ENV.clamavHost] = sauberSrv.host;
    process.env[SIDECAR_KONFIG_ENV.clamavPort] = String(sauberSrv.port);
    const speicherSauber = erzeugeSpeicherAttrappe();
    const hSauber = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      speicher: speicherSauber,
      audit: () => {},
    });

    const okRes = await anfrage(hSauber, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: SAUBER_PDF,
    });
    expect(okRes.http).toBe(201);
    expect(okRes.daten).toMatchObject({
      zustand: "geprueft",
      pruefart: "clamav_sidecar",
      clamavAktiv: true,
      sidecarVerwendet: true,
      sidecarRueckfall: false,
      sidecarCode: null,
      sidecarHinweis: null,
    });

    /* Tiefenverteidigung: PNG-Polyglot wird trotz stream: OK bereits vor Quarantäne abgewiesen. */
    const speicherPolySauber = erzeugeSpeicherAttrappe();
    const hPolySauber = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      speicher: speicherPolySauber,
      audit: () => {},
    });
    const polyRes = await anfrage(hPolySauber, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "image/png",
      body: PNG_POLYGLOT,
    });
    expect(polyRes.http).toBe(422);
    expect(polyRes.daten).toMatchObject({
      code: "UPLOAD_AKTIV",
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
    });
    expect(speicherPolySauber.schluessel("f7b:")).toEqual([]);

    /* Harmloses synthetisches Prüfmuster (kein roher EICAR-String) → Befall + sofortiges Löschen. */
    const befallSrv = await starteFakeClamd({ instreamAntwort: () => "stream: SYNTHETISCHER-TESTBEFUND FOUND\0" });
    process.env[SIDECAR_KONFIG_ENV.clamavHost] = befallSrv.host;
    process.env[SIDECAR_KONFIG_ENV.clamavPort] = String(befallSrv.port);
    const speicherBefall = erzeugeSpeicherAttrappe();
    const hBefall = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      speicher: speicherBefall,
      audit: () => {},
    });
    const befallRes = await anfrage(hBefall, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: Buffer.concat([SAUBER_PDF, Buffer.from("\n%"), SYNTHETISCH_MUSTER]),
    });
    expect(befallRes.http).toBe(422);
    expect(befallRes.daten).toMatchObject({
      code: "UPLOAD_AKTIV",
      zustand: "verworfen",
      grund: "scan_befall",
      pruefart: "clamav_sidecar",
      clamavAktiv: true,
      sidecarVerwendet: true,
      sidecarRueckfall: false,
    });
    expect(befallRes.text).not.toContain("SYNTHETISCHER-TESTBEFUND");
    const befallKey = speicherBefall.schluessel("f7b:").find((k) => k.endsWith(`:${befallRes.daten.id}`));
    expect(speicherBefall.roh(befallKey).bytes).toBeNull();

    /* Defekte ClamAV-Antwort fällt sauber auf lokal_struktur ohne Rohtext-Leak zurück. */
    const kaputtSrv = await starteFakeClamd({ instreamAntwort: () => "INTERNER-DAEMON-FEHLER /pfad/geheim\0" });
    process.env[SIDECAR_KONFIG_ENV.clamavHost] = kaputtSrv.host;
    process.env[SIDECAR_KONFIG_ENV.clamavPort] = String(kaputtSrv.port);
    const hKaputt = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      speicher: erzeugeSpeicherAttrappe(),
      audit: () => {},
    });
    const kaputtRes = await anfrage(hKaputt, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: SAUBER_PDF,
    });
    expect(kaputtRes.http).toBe(201);
    expect(kaputtRes.daten).toMatchObject({
      zustand: "geprueft",
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      sidecarVerwendet: false,
      sidecarRueckfall: true,
      sidecarCode: SIDECAR_CODES.FEHLER,
      sidecarHinweis: SIDECAR_RUECKFALL_HINWEIS,
    });
    expect(kaputtRes.text).not.toMatch(/INTERNER-DAEMON-FEHLER|\/pfad\/geheim/);
  });

  it("hält injizierten Sidecar-Adapter bei Hash-Fehler/Ausnahme fail-closed und isoliert parallele Uploads", async () => {
    const hHash = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      speicher: erzeugeSpeicherAttrappe(),
      audit: () => {},
      sidecarAdapter: {
        pruefeStatus: () => ({ konfiguriert: true, clamavKonfiguriert: true }),
        pruefeDokument: async () => ({
          urteil: "sauber",
          sha256: "0".repeat(64),
          pruefart: "clamav_sidecar",
          clamavAktiv: true,
          sidecarVerwendet: true,
          rueckfall: false,
        }),
      },
    });
    const hashRes = await anfrage(hHash, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: SAUBER_PDF,
    });
    expect(hashRes.http).toBe(503);
    expect(hashRes.daten.code).toBe("UPLOAD_INTERN");
    expect(hashRes.daten.zustand).not.toBe("geprueft");
    expect(hashRes.daten.clamavAktiv).not.toBe(true);
    expect(hashRes.daten.sidecarVerwendet).not.toBe(true);

    const hWirft = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      speicher: erzeugeSpeicherAttrappe(),
      audit: () => {},
      sidecarAdapter: {
        pruefeStatus: () => ({ konfiguriert: true, clamavKonfiguriert: true }),
        pruefeDokument: async () => { throw new Error("Geheimer Pfad /var/secret"); },
      },
    });
    const wirftRes = await anfrage(hWirft, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: SAUBER_PDF,
    });
    expect(wirftRes.http).toBe(503);
    expect(wirftRes.daten).toMatchObject({
      code: "UPLOAD_INTERN",
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      sidecarRueckfall: true,
      sidecarHinweis: SIDECAR_RUECKFALL_HINWEIS,
    });
    expect(wirftRes.text).not.toMatch(/\/var\/secret|Geheimer/);

    const gesammelteMimes = [];
    const speicherParallel = erzeugeSpeicherAttrappe();
    const hParallel = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      speicher: speicherParallel,
      audit: () => {},
      sidecarAdapter: {
        pruefeStatus: () => ({ konfiguriert: true, clamavKonfiguriert: true }),
        pruefeDokument: async ({ mime, bytes }) => {
          gesammelteMimes.push(mime);
          await new Promise((r) => setTimeout(r, mime === MIME_CSV ? 35 : 5));
          const istBefall = mime === "image/png";
          return {
            urteil: istBefall ? "befall" : "sauber",
            sha256: sha256Hex(bytes),
            pruefart: istBefall ? "clamav_sidecar" : PRUEFART_LOKAL_STRUKTUR,
            clamavAktiv: istBefall,
            sidecarVerwendet: istBefall,
            rueckfall: !istBefall,
            sidecarCode: istBefall ? null : SIDECAR_CODES.NICHT_ERREICHBAR,
            hinweis: istBefall ? null : SIDECAR_RUECKFALL_HINWEIS,
          };
        },
      },
    });
    const sauberesPng = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC",
      "base64",
    );
    const [rCsv, rPng] = await Promise.all([
      anfrage(hParallel, "/api/altplan-upload", {
        methode: "POST",
        token: T.lt,
        contentType: MIME_CSV,
        body: Buffer.from("Name;2027-01-01\nAnna Weberknecht;F\n"),
      }),
      anfrage(hParallel, "/api/altplan-upload", {
        methode: "POST",
        token: T.lt2,
        contentType: "image/png",
        body: sauberesPng,
      }),
    ]);
    expect(gesammelteMimes.sort()).toEqual(["image/png", MIME_CSV]);
    expect(rCsv.http).toBe(201);
    expect(rCsv.daten).toMatchObject({
      zustand: "geprueft",
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      sidecarRueckfall: true,
      sidecarCode: SIDECAR_CODES.NICHT_ERREICHBAR,
    });
    expect(rPng.http).toBe(422);
    expect(rPng.daten).toMatchObject({
      code: "UPLOAD_AKTIV",
      zustand: "verworfen",
      grund: "scan_befall",
      pruefart: "clamav_sidecar",
      clamavAktiv: true,
      sidecarVerwendet: true,
      sidecarRueckfall: false,
    });
  });

  it("wahrt RBAC, Mandantenisolation und Zustandsautomat für /freigeben + /uebernommen", async () => {
    const speicher = erzeugeSpeicherAttrappe();
    const hTest = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      speicher,
      audit: () => {},
    });
    expect((await anfrage(hTest, "/api/altplan-upload/status")).http).toBe(401);
    expect((await anfrage(hTest, "/api/altplan-upload/status", { token: T.ma })).http).toBe(403);
    expect((await anfrage(hTest, "/api/altplan-upload", {
      methode: "POST", token: T.ma, contentType: MIME_CSV, body: Buffer.from("Name;2027-01-01\n"),
    })).http).toBe(403);

    const up = await anfrage(hTest, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: MIME_CSV,
      body: Buffer.from("Name;2027-01-01\nAnna Weberknecht;F\n"),
    });
    expect(up.http).toBe(201);
    const id = up.daten.id;
    expect((await anfrage(hTest, `/api/altplan-upload/${id}`, { token: T.lt2 })).http).toBe(404);
    expect((await anfrage(hTest, `/api/altplan-upload/${id}/freigeben`, { methode: "POST", token: T.lt2 })).http).toBe(404);
    expect((await anfrage(hTest, `/api/altplan-upload/${id}/uebernommen`, { methode: "POST", token: T.lt })).http).toBe(409);
    const fr = await anfrage(hTest, `/api/altplan-upload/${id}/freigeben`, { methode: "POST", token: T.lt });
    expect(fr.http).toBe(200);
    expect(fr.daten.zustand).toBe("freigegeben");
    const ue = await anfrage(hTest, `/api/altplan-upload/${id}/uebernommen`, { methode: "POST", token: T.lt });
    expect(ue.http).toBe(422);
    expect(ue.daten.code).toBe("ENTWURF_UEBERNAHME_ERFORDERLICH");
    const k = speicher.schluessel("f7b:").find((s) => s.endsWith(`:${id}`));
    expect(speicher.roh(k).bytes).not.toBeNull();
    const vw = await anfrage(hTest, `/api/altplan-upload/${id}/verwerfen`, { methode: "POST", token: T.lt });
    expect(vw.http).toBe(200);
    expect(vw.daten).toMatchObject({ id, zustand: "verworfen", grund: "abbruch", ablauf: null });
    expect(speicher.roh(k).bytes).toBeNull();
    expect((await anfrage(uploadMod.default, `/api/altplan-upload/${id}/freigeben`, { methode: "POST", token: T.lt })).http).toBe(404);
    expect((await anfrage(uploadMod.default, `/api/altplan-upload/${id}/uebernommen`, { methode: "POST", token: T.lt })).http).toBe(404);
  });
});
