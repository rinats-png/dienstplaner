/* ==========================================================================
   P05 — F7B / 58 FULL-CHAIN E2E: UPLOAD → QUARANTÄNE → CLAMAV → OCR → VORSCHAU

   Realistische Loopback-Protokollprüfung ohne externe Netze oder Kosten:
     1. Mock-ClamAV-TCP-Server (`net.createServer`): spricht `zPING\0` und
        `zINSTREAM\0` (length-prefixed Chunks + 0-Terminator, fragmentierungssicher):
          - `stream: OK\0` für saubere Dokumente
          - `stream: Eicar-Test-Signature FOUND\0` für EICAR-Prüfpuffer
          - `INSTREAM size limit exceeded. ERROR\0` bei Übergröße / Sonderfall
     2. Mock-OCR-HTTP-Server (`http.createServer` auf `127.0.0.1:0`):
          - `GET /health` → `200 {"ok":true}`
          - `POST /ocr` → prüft `content-type`, merkt empfangene Rohbytes und
            liefert realistische TSV-Ausgabe mit PII (Bekanntname, Fremdname,
            Personalnummer, E-Mail, IBAN, Telefon, Dienstcode, Datum)
     3. Deckt die gesamte Kette ab:
          - Hartes Gate `ALTPLAN_UPLOAD_AN === false` (404 UPLOAD_AUS fail-closed)
          - Authentifizierte `/status`-Sonde (nur Booleans/Codes, 0 Leaks)
          - EICAR-Upload → Quarantäne → ClamAV-INSTREAM → 422 Ablehnung →
            sofortiges `bytes: null`, kein OCR-Aufruf, kein Signatur-Leak
          - Sauberes Scan-PDF (ohne Textlayer) → ClamAV → OCR → geschwärzte
            Vorschau (`lokaleAuswertung.clamavAktiv === true`, `pruefart: "clamav_sidecar"`)
            → `freigeben` → `uebernommen` (`bytes: null`)
          - Sauberes PNG mit `tEXt`-Metadaten (GPS/Autor) → ClamAV → EXIF-/tEXt-
            Bereinigung VOR OCR-Sidecar-Übertragung → OCR → geschwärzte Vorschau
          - Sauberes Text-PDF → ClamAV, aber KEIN unnötiger OCR-Aufruf
          - Ungültige `CENTRIC_ALTPLAN_OCR_URL` → SSRF blockiert + sichtbarer
            `ocrSidecarCode: SIDECAR_UNGUELTIGES_ZIEL` & `SIDECAR_RUECKFALL_HINWEIS`
          - Strenges Fail-Closed (`CENTRIC_DOK_FAIL_CLOSED_SCANNER=true`) bei
            unerreichbarem ClamAV → 503, `bytes: null`, `f7b.abgelehnt`-Audit
          - Strenges DSFA-Gate (`CENTRIC_DOK_ERZWINGE_DSFA=true`) → 503 ohne Quarantäne
          - RBAC (Mitarbeiter 403), Mandantenisolation (404), Audit-Weißliste (0 PII/Inhalt)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  PRUEFART_LOKAL_STRUKTUR,
  SIDECAR_CODES,
  SIDECAR_KONFIG_ENV,
  SIDECAR_RUECKFALL_HINWEIS,
  erzeugeSidecarAdapterHook,
  leseSidecarKonfig,
} from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import { ocrGesundHttpPruefen } from "../server/lib/intelligence/lokal-dokument/sidecar.mjs";
import { erzeugeSpeicherAttrappe } from "../server/lib/intelligence/quarantaene/speicher.mjs";
import { ANLAESSE } from "../server/lib/intelligence/quarantaene/zustand.mjs";
import { crc32 } from "../server/lib/intelligence/upload/metadaten.mjs";
import { AUDIT_ARTEN_F7B, UPLOAD_CODES } from "../server/lib/intelligence/upload/dienst.mjs";
import { EICAR_SHA256, erzeugeEicarTestPuffer } from "../werkzeug/dok-sidecar-pruefung.mjs";
import { createHash } from "node:crypto";
import { erzeugeUploadDienst } from "../server/lib/intelligence/upload/dienst.mjs";

const WIRT = "127.0.0.1:3000";
const FESTE_ZEIT_MS = Date.parse("2026-12-27T12:00:00.000Z");
const EICAR_PUFFER = erzeugeEicarTestPuffer();
const SAUBER_PDF_OHNE_TEXTLAYER = Buffer.from(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\n%%EOF\n",
  "latin1",
);
const SAUBER_TEXT_PDF = Buffer.from(
  "%PDF-1.4\n1 0 obj<</Length 92>>stream\nBT /F1 12 Tf 10 100 Td (Name\t2027-01-01) Tj 0 -20 Td (Anna Weberknecht\tF) Tj ET\nendstream\nendobj\n%%EOF\n",
  "latin1",
);
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngChunk(typ, daten) {
  const typBuf = Buffer.from(typ, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(daten.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typBuf, daten])), 0);
  return Buffer.concat([len, typBuf, daten, crcBuf]);
}

function bauePngMitMetadaten() {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const idat = Buffer.from([0x78, 0x9c, 0x63, 0x60, 0x60, 0x60, 0x00, 0x00, 0x00, 0x04, 0x00, 0x01]);
  const textMeta = Buffer.from("Author\0Anna Weberknecht GPS 52.5200,13.4050", "latin1");
  return Buffer.concat([
    PNG_SIG,
    pngChunk("IHDR", ihdr),
    pngChunk("tEXt", textMeta),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

const OCR_TSV_MIT_PII = [
  "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
  "5\t1\t1\t1\t1\t1\t10\t10\t40\t12\t95\tName",
  "5\t1\t1\t1\t1\t2\t180\t10\t70\t12\t95\t2027-01-01",
  "5\t1\t1\t1\t2\t1\t10\t40\t40\t12\t94\tAnna",
  "5\t1\t1\t1\t2\t2\t28\t40\t80\t12\t94\tWeberknecht",
  "5\t1\t1\t1\t2\t3\t180\t40\t20\t12\t96\tF",
  "5\t1\t1\t1\t3\t1\t10\t70\t90\t12\t93\tFremdperson",
  "5\t1\t1\t1\t3\t2\t180\t70\t20\t12\t92\tS",
  "5\t1\t1\t1\t4\t1\t10\t100\t40\t12\t91\tPNR",
  "5\t1\t1\t1\t4\t2\t60\t100\t50\t12\t91\t100142",
  "5\t1\t1\t1\t4\t3\t180\t100\t160\t12\t90\tanna@klinik.example",
  "5\t1\t1\t1\t5\t1\t10\t130\t220\t12\t90\tDE89370400440532013000",
  "5\t1\t1\t1\t5\t2\t260\t130\t120\t12\t89\t0176-12345678",
].join("\n");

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

const serverZumSchliessen = [];

function starteMockClamav({ maxStreamBytes = 10 * 1024 * 1024 } = {}) {
  const scans = [];
  const sockets = new Set();
  let pings = 0;
  const server = net.createServer((sock) => {
    sockets.add(sock);
    let puffer = Buffer.alloc(0);
    let beendet = false;
    sock.on("error", () => {});
    sock.on("close", () => sockets.delete(sock));
    sock.on("data", (chunk) => {
      if (beendet) return;
      puffer = Buffer.concat([puffer, chunk]);
      if (puffer.length >= 6 && puffer.subarray(0, 6).toString("ascii") === "zPING\0") {
        pings += 1;
        beendet = true;
        sock.end("PONG\0");
        return;
      }
      if (puffer.length < 10 || puffer.subarray(0, 10).toString("ascii") !== "zINSTREAM\0") {
        if (puffer.length >= 10) {
          beendet = true;
          sock.end("UNKNOWN COMMAND\0");
        }
        return;
      }
      let off = 10;
      const teile = [];
      let summe = 0;
      while (off + 4 <= puffer.length) {
        const len = puffer.readUInt32BE(off);
        off += 4;
        if (len === 0) {
          const payload = Buffer.concat(teile);
          const gefunden = payload.includes(EICAR_PUFFER);
          scans.push({ bytes: payload.length, gefunden });
          beendet = true;
          sock.end(gefunden ? "stream: Eicar-Test-Signature FOUND\0" : "stream: OK\0");
          return;
        }
        if (summe + len > maxStreamBytes) {
          beendet = true;
          sock.end("INSTREAM size limit exceeded. ERROR\0");
          return;
        }
        if (off + len > puffer.length) return;
        teile.push(puffer.subarray(off, off + len));
        summe += len;
        off += len;
      }
    });
  });
  serverZumSchliessen.push(() => new Promise((resolve) => {
    for (const s of sockets) s.destroy();
    sockets.clear();
    server.close(() => resolve());
  }));
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ host: "127.0.0.1", port: addr.port, scans, get pings() { return pings; } });
    });
  });
}

function starteMockOcrServer() {
  const aufrufe = [];
  let healthAufrufe = 0;
  const server = http.createServer((req, res) => {
    if (req.method === "GET" && req.url === "/health") {
      healthAufrufe += 1;
      req.resume();
      res.writeHead(200, { "content-type": "application/json", connection: "close" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.method === "POST" && req.url === "/ocr") {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const body = Buffer.concat(chunks);
        aufrufe.push({ contentType: req.headers["content-type"], body });
        res.writeHead(200, { "content-type": "application/json", connection: "close" });
        res.end(JSON.stringify({ format: "tsv", inhalt: OCR_TSV_MIT_PII }));
      });
      return;
    }
    req.resume();
    res.writeHead(404, { "content-type": "application/json", connection: "close" });
    res.end(JSON.stringify({ ok: false }));
  });
  serverZumSchliessen.push(() => new Promise((resolve) => server.close(() => resolve())));
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        url: `http://127.0.0.1:${addr.port}/ocr`,
        aufrufe,
        get healthAufrufe() { return healthAufrufe; },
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

const ERLAUBTE_AUDIT_FELDER = new Set([
  "art",
  "rolle",
  "betrieb",
  "objekt",
  "zustand",
  "typ",
  "groesse",
  "anlass",
  "code",
]);

const ERLAUBTE_AUDIT_ANLAESSE = new Set([...ANLAESSE, "scanner_fehlt"]);

function pruefeAuditEintraegeOhnePii(ereignisse) {
  expect(ereignisse.length).toBeGreaterThan(0);
  for (const e of ereignisse) {
    expect(AUDIT_ARTEN_F7B).toContain(e.art);
    for (const k of Object.keys(e)) {
      expect(ERLAUBTE_AUDIT_FELDER.has(k), `unerlaubtes Audit-Feld ${k}`).toBe(true);
    }
    expect(e.betrieb).toMatch(/^[0-9a-f]{12}$/);
    expect(e.objekt).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    if (e.anlass !== undefined) expect(ERLAUBTE_AUDIT_ANLAESSE.has(e.anlass), `unerlaubter Anlass ${e.anlass}`).toBe(true);
    if (e.code !== undefined) expect(UPLOAD_CODES).toContain(e.code);
    const serialisiert = JSON.stringify(e);
    expect(serialisiert).not.toMatch(/Anna|Weberknecht|Fremdperson|100142|anna@klinik|DE89370400440532013000|0176|Eicar|52\.5200|13\.4050/i);
  }
}

let wurzel, laden, daten, uploadMod, B, schutz, grenzeAlt, kontoSchreiben, ablageSchluessel;
let seq = 0;
const T = {};

const anfrage = async (handler, pfad, { methode = "GET", token, contentType, body, headers = {} } = {}) => {
  seq += 1;
  const kopf = {
    host: WIRT,
    "x-forwarded-for": `10.58.${Math.floor(seq / 250)}.${seq % 250}`,
    ...headers,
  };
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

const anmelden = async (handler, code, rolle, personId, mandantId, raum) => {
  await kontoSchreiben(laden(), ablageSchluessel(code), {
    name: `${rolle} ${personId}`,
    bestand: raum,
    rolle,
    person: personId,
    betrieb: 0,
    mandantId,
    angelegt: "2026-01-01T00:00:00.000Z",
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
      personalnummer: pnr,
      bereich: "ALLE",
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    },
    {
      id: "ma",
      vorname: "Erika",
      nachname: "Testperson",
      rolle: "mitarbeiter",
      personalnummer: `${pnr}9`,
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
  loescheDokEnv();
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p05-e2e-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-p05-e2e-test-0123456789";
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

  await B.bestandSchreiben(laden(), "p05a", {
    version: 9,
    mandanten: [erstelleBetrieb("m-p05-a", "Anna", "Weberknecht", "100142")],
  }, { durch: "Pruefung" });
  await B.bestandSchreiben(laden(), "p05b", {
    version: 9,
    mandanten: [erstelleBetrieb("m-p05-b", "Berta", "Fremdbetrieb", "200242")],
  }, { durch: "Pruefung" });

  T.lt = await anmelden(daten, "P05A-LLLL-0001", "leitung", "lt", "m-p05-a", "p05a");
  T.ltFremd = await anmelden(daten, "P05B-LLLL-0002", "leitung", "lt", "m-p05-b", "p05b");
  T.ma = await anmelden(daten, "P05A-MMMM-0003", "mitarbeiter", "ma", "m-p05-a", "p05a");
}, 60000);

afterEach(async () => {
  loescheDokEnv();
  while (serverZumSchliessen.length > 0) {
    await serverZumSchliessen.pop()();
  }
});

afterAll(async () => {
  loescheDokEnv();
  if (schutz && grenzeAlt) schutz.GRENZEN.altplanupload = grenzeAlt;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("P05 (55-F7B / 58): Vollketten-E2E mit Mock-ClamAV (INSTREAM) & Mock-OCR-HTTP", () => {
  it("hält das harte Gate ALTPLAN_UPLOAD_AN=false strikt geschlossen (404 UPLOAD_AUS)", async () => {
    expect(createHash("sha256").update(EICAR_PUFFER).digest("hex")).toBe(EICAR_SHA256);
    expect(uploadMod.ALTPLAN_UPLOAD_AN).toBe(false);
    expect(uploadMod.config.aktiv("/api/altplan-upload")).toBe(false);
    expect(uploadMod.config.aktiv("/api/altplan-upload/status")).toBe(true);

    const post = await anfrage(uploadMod.default, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: SAUBER_PDF_OHNE_TEXTLAYER,
    });
    expect(post.http).toBe(404);
    expect(post.daten.code).toBe("UPLOAD_AUS");

    const st = await anfrage(uploadMod.default, "/api/altplan-upload/status", { token: T.lt });
    expect(st.http).toBe(200);
    expect(st.daten).toMatchObject({
      aktiviert: false,
      bereit: false,
      uploadBereit: false,
      clamavAktiv: false,
      pruefart: "nicht_verbunden",
    });
    expect(st.daten.offeneTore).toEqual(expect.arrayContaining(["schalter_aus", "scanner_daemon", "E-26", "BE-02"]));
  });

  it("prüft EICAR-Ablehnung, sauberes Scan-PDF & PNG (EXIF/tEXt-Strip vor OCR), Text-PDF, Freigabe/Übernahme, RBAC & Audit", async () => {
    const clam = await starteMockClamav();
    const ocr = await starteMockOcrServer();

    process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL = "true";
    process.env[SIDECAR_KONFIG_ENV.clamavHost] = clam.host;
    process.env[SIDECAR_KONFIG_ENV.clamavPort] = String(clam.port);
    process.env[SIDECAR_KONFIG_ENV.ocrUrl] = ocr.url;

    const speicher = erzeugeSpeicherAttrappe();
    const auditEvents = [];
    const handler = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      speicher,
      audit: (e) => auditEvents.push(e),
      jetzt: () => FESTE_ZEIT_MS,
    });

    // 1. Live-Statusprobe gegen Mock-ClamAV (zPING) & Mock-OCR (/health)
    const statusRes = await anfrage(handler, "/api/altplan-upload/status", { token: T.lt });
    expect(statusRes.http).toBe(200);
    expect(statusRes.daten.lokaleWerkzeuge).toEqual({
      uploadBereit: true,
      auswertungBereit: true,
      fehlend: [],
      meldungen: [],
    });
    expect(statusRes.daten.sidecar).toMatchObject({
      konfiguriert: true,
      clamavErreichbar: true,
      ocrErreichbar: true,
      clamavAktiv: true,
      hinweis: null,
    });
    expect(statusRes.daten.offeneTore).not.toContain("scanner_daemon");
    expect(clam.pings).toBe(1);
    expect(ocr.healthAufrufe).toBe(1);

    // 2. EICAR-Befall → Quarantäne → ClamAV zINSTREAM FOUND → 422 → Bytes sofort null, OCR unaufgerufen
    const eicarPdf = Buffer.concat([SAUBER_PDF_OHNE_TEXTLAYER, Buffer.from("\n% "), EICAR_PUFFER, Buffer.from("\n")]);
    const eicarRes = await anfrage(handler, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: eicarPdf,
    });
    expect(eicarRes.http, eicarRes.text).toBe(422);
    expect(eicarRes.daten).toMatchObject({
      code: "UPLOAD_AKTIV",
      zustand: "verworfen",
      grund: "scan_befall",
      pruefart: "clamav_sidecar",
      clamavAktiv: true,
      sidecarVerwendet: true,
      sidecarRueckfall: false,
    });
    expect(eicarRes.text).not.toMatch(/Eicar-Test-Signature|X5O!/i);
    const eicarKey = speicher.schluessel("f7b:").find((k) => k.endsWith(`:${eicarRes.daten.id}`));
    expect(speicher.roh(eicarKey).bytes).toBeNull();
    expect(ocr.aufrufe).toHaveLength(0);

    // GET auf verworfenes Objekt zeigt nur Metadaten, niemals Bytes
    const eicarGet = await anfrage(handler, `/api/altplan-upload/${eicarRes.daten.id}`, { token: T.lt });
    expect(eicarGet.http).toBe(200);
    expect(eicarGet.daten).toMatchObject({ id: eicarRes.daten.id, zustand: "verworfen", grund: "scan_befall", ablauf: null });
    expect(eicarGet.daten.bytes).toBeUndefined();

    // 3. Sauberes Scan-PDF (ohne Textlayer) → ClamAV OK → OCR TSV → geschwärzte Vorschau → Freigabe → Übernahme
    const pdfRes = await anfrage(handler, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: SAUBER_PDF_OHNE_TEXTLAYER,
      headers: { "x-altplan-monat": "2027-01" },
    });
    expect(pdfRes.http, pdfRes.text).toBe(201);
    expect(pdfRes.daten).toMatchObject({
      zustand: "geprueft",
      pruefart: "clamav_sidecar",
      clamavAktiv: true,
      sidecarVerwendet: true,
      sidecarRueckfall: false,
      ocrSidecarVerwendet: true,
      ocrSidecarRueckfall: false,
      ocrSidecarCode: null,
      sidecarHinweis: null,
      uebernahmeModus: "nur_vorschau",
      ueberschreibtProduktivplan: false,
    });
    expect(pdfRes.daten.lokaleAuswertung).toMatchObject({
      quelle: "ocr_sidecar",
      pruefart: "clamav_sidecar",
      clamavAktiv: true,
      zuordnungenAnzahl: 1,
    });
    expect(pdfRes.daten.lokaleAuswertung.schwaerzung.angewandt).toBe(true);
    expect(pdfRes.text).not.toMatch(/Anna|Weberknecht|Fremdperson|100142|anna@klinik|DE89370400440532013000|0176-12345678/i);
    expect(ocr.aufrufe).toHaveLength(1);
    expect(ocr.aufrufe[0].contentType).toBe("application/pdf");

    // Mandantenisolation & RBAC
    expect((await anfrage(handler, `/api/altplan-upload/${pdfRes.daten.id}`, { token: T.ltFremd })).http).toBe(404);
    expect((await anfrage(handler, `/api/altplan-upload/${pdfRes.daten.id}/freigeben`, { methode: "POST", token: T.ltFremd })).http).toBe(404);
    expect((await anfrage(handler, `/api/altplan-upload/${pdfRes.daten.id}`, { methode: "DELETE", token: T.ltFremd })).http).toBe(404);
    expect((await anfrage(handler, `/api/altplan-upload/${pdfRes.daten.id}`, { token: T.ma })).http).toBe(403);

    // Freigeben → Übernommen (Bytes sofort null)
    const freiRes = await anfrage(handler, `/api/altplan-upload/${pdfRes.daten.id}/freigeben`, {
      methode: "POST",
      token: T.lt,
    });
    expect(freiRes.http).toBe(200);
    expect(freiRes.daten.zustand).toBe("freigegeben");

    const ueberRes = await anfrage(handler, `/api/altplan-upload/${pdfRes.daten.id}/uebernommen`, {
      methode: "POST",
      token: T.lt,
    });
    expect(ueberRes.http).toBe(422);
    expect(ueberRes.daten.code).toBe("ENTWURF_UEBERNAHME_ERFORDERLICH");
    const pdfKey = speicher.schluessel("f7b:").find((k) => k.endsWith(`:${pdfRes.daten.id}`));
    expect(speicher.roh(pdfKey).bytes).not.toBeNull();
    const verwRes = await anfrage(handler, `/api/altplan-upload/${pdfRes.daten.id}/verwerfen`, {
      methode: "POST",
      token: T.lt,
    });
    expect(verwRes.http).toBe(200);
    expect(verwRes.daten).toMatchObject({ zustand: "verworfen", grund: "abbruch", ablauf: null });
    expect(speicher.roh(pdfKey).bytes).toBeNull();

    // 4. Sauberes PNG mit tEXt-Metadaten (Autor + GPS) → Metadaten werden VOR OCR entfernt
    const pngMitMeta = bauePngMitMetadaten();
    const pngRes = await anfrage(handler, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "image/png",
      body: pngMitMeta,
      headers: { "x-altplan-monat": "2027-01" },
    });
    expect(pngRes.http, pngRes.text).toBe(201);
    expect(pngRes.daten).toMatchObject({
      zustand: "geprueft",
      pruefart: "clamav_sidecar",
      clamavAktiv: true,
      ocrSidecarVerwendet: true,
    });
    expect(pngRes.daten.lokaleAuswertung).toMatchObject({
      quelle: "ocr_sidecar",
      pruefart: "clamav_sidecar",
      clamavAktiv: true,
      metadatenBereinigt: true,
    });
    expect(ocr.aufrufe).toHaveLength(2);
    expect(ocr.aufrufe[1].contentType).toBe("image/png");
    expect(clam.scans[2].bytes).toBe(pngMitMeta.length);
    expect(ocr.aufrufe[1].body.length).toBeLessThan(pngMitMeta.length);
    const anOcrGesendet = ocr.aufrufe[1].body.toString("latin1");
    expect(anOcrGesendet).not.toContain("tEXt");
    expect(anOcrGesendet).not.toMatch(/Anna Weberknecht|GPS|52\.5200|13\.4050/);
    expect(pngRes.text).not.toMatch(/Anna|Weberknecht|Fremdperson|100142|anna@klinik|DE89370400440532013000|0176-12345678|52\.5200|13\.4050/i);

    // 5. Sauberes Text-PDF → ClamAV OK, OCR wird NICHT aufgerufen
    const textPdfRes = await anfrage(handler, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: SAUBER_TEXT_PDF,
    });
    expect(textPdfRes.http).toBe(201);
    expect(textPdfRes.daten.lokaleAuswertung).toMatchObject({
      hatTextlayer: true,
      quelle: "pdf_text_lokal",
      pruefart: "clamav_sidecar",
      clamavAktiv: true,
    });
    expect(ocr.aufrufe).toHaveLength(2);
    expect(clam.scans).toHaveLength(4);
    expect(clam.scans.filter((s) => s.gefunden)).toHaveLength(1);

    // 6. Audit-Metadaten enthalten ausschließlich Weißlistenfelder ohne PII/Inhalt/Signaturen
    const arten = auditEvents.map((e) => e.art);
    expect(arten).toEqual(expect.arrayContaining([
      "f7b.hochgeladen",
      "f7b.geprueft",
      "f7b.freigegeben",
      "f7b.verworfen",
    ]));
    expect(auditEvents.some((e) => e.art === "f7b.verworfen" && e.anlass === "scan_befall")).toBe(true);
    expect(auditEvents.some((e) => e.art === "f7b.verworfen" && e.anlass === "uebernommen")).toBe(true);
    pruefeAuditEintraegeOhnePii(auditEvents);
  });

  it("meldet ungültige OCR-URL transparent statt sie hinter erfolgreichem ClamAV-Scan zu verbergen", async () => {
    const clam = await starteMockClamav();
    process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL = "true";
    process.env[SIDECAR_KONFIG_ENV.clamavHost] = clam.host;
    process.env[SIDECAR_KONFIG_ENV.clamavPort] = String(clam.port);
    process.env[SIDECAR_KONFIG_ENV.ocrUrl] = "https://evil.example.org/ocr";

    const handler = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      speicher: erzeugeSpeicherAttrappe(),
      audit: () => {},
      jetzt: () => FESTE_ZEIT_MS,
    });

    const res = await anfrage(handler, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: SAUBER_PDF_OHNE_TEXTLAYER,
    });
    expect(res.http).toBe(201);
    expect(res.daten).toMatchObject({
      pruefart: "clamav_sidecar",
      clamavAktiv: true,
      ocrSidecarVerwendet: false,
      ocrSidecarRueckfall: true,
      ocrSidecarCode: SIDECAR_CODES.UNGUELTIGES_ZIEL,
      sidecarHinweis: SIDECAR_RUECKFALL_HINWEIS,
    });
    expect(res.text).not.toContain("evil.example.org");

    const stInvalid = await anfrage(handler, "/api/altplan-upload/status", { token: T.lt });
    expect(stInvalid.http).toBe(200);
    expect(stInvalid.daten.sidecar).toMatchObject({
      clamavErreichbar: true,
      ocrErreichbar: false,
      ocrFehler: true,
      ocrCode: SIDECAR_CODES.UNGUELTIGES_ZIEL,
    });
    expect(stInvalid.text).not.toContain("evil.example.org");

    // Injizierter Adapter mit vorvalidierter konfig (ocrUrl: null, ocrFehler: true) behält UNGUELTIGES_ZIEL
    const injiziert = erzeugeSidecarAdapterHook({
      env: {
        [SIDECAR_KONFIG_ENV.clamavHost]: "127.0.0.1",
        [SIDECAR_KONFIG_ENV.clamavPort]: String(clam.port),
        [SIDECAR_KONFIG_ENV.ocrUrl]: "https://evil.example.org/ocr",
      },
    });
    const hInjiziert = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      speicher: erzeugeSpeicherAttrappe(),
      sidecarAdapter: injiziert,
      audit: () => {},
      jetzt: () => FESTE_ZEIT_MS,
    });
    const stInjiziert = await anfrage(hInjiziert, "/api/altplan-upload/status", { token: T.lt });
    expect(stInjiziert.http).toBe(200);
    expect(stInjiziert.daten.sidecar).toMatchObject({
      clamavErreichbar: true,
      ocrErreichbar: false,
      ocrFehler: true,
      ocrCode: SIDECAR_CODES.UNGUELTIGES_ZIEL,
    });
    expect(stInjiziert.text).not.toContain("evil.example.org");

    // Direkter Nachweis: metadatenBereinigt auf PNG + Ablehnung leerer OCR-Antwort + striktes /health
    const hookMeta = erzeugeSidecarAdapterHook({
      konfig: { ocrUrl: "http://127.0.0.1:8080/ocr" },
      ocrAusfuehrer: async () => ({ format: "tsv", inhalt: "   \n\t " }),
    });
    const leerErg = await hookMeta.extrahiereDokument({ mime: "image/png", bytes: bauePngMitMetadaten() });
    expect(leerErg).toMatchObject({
      verwendet: false,
      rueckfall: true,
      sidecarCode: SIDECAR_CODES.FEHLER,
      metadatenBereinigt: true,
      metadatenGrund: null,
    });

    const schlechteHealth = http.createServer((req, res) => {
      req.resume();
      if (req.url === "/html") {
        res.writeHead(200, { "content-type": "text/html" });
        res.end("<h1>ok</h1>");
      } else {
        res.writeHead(200, { "content-type": "application/json" });
        res.end("{}");
      }
    });
    serverZumSchliessen.push(() => new Promise((resolve) => schlechteHealth.close(() => resolve())));
    await new Promise((resolve) => schlechteHealth.listen(0, "127.0.0.1", resolve));
    const port = schlechteHealth.address().port;
    expect(await ocrGesundHttpPruefen({ url: `http://127.0.0.1:${port}/html`, fristMs: 500 }))
      .toEqual({ erreichbar: false, code: SIDECAR_CODES.FEHLER });
    expect(await ocrGesundHttpPruefen({ url: `http://127.0.0.1:${port}/empty`, fristMs: 500 }))
      .toEqual({ erreichbar: false, code: SIDECAR_CODES.FEHLER });
  });

  it("erzwingt Fail-Closed-503 inkl. f7b.abgelehnt-Audit (scan_unmoeglich & scanner_fehlt) und DSFA-Sperre ohne Quarantäne", async () => {
    const zuPort = await holeGeschlossenenPort();
    process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL = "true";
    process.env.CENTRIC_DOK_FAIL_CLOSED_SCANNER = "true";
    process.env[SIDECAR_KONFIG_ENV.clamavHost] = "127.0.0.1";
    process.env[SIDECAR_KONFIG_ENV.clamavPort] = String(zuPort);

    const speicher = erzeugeSpeicherAttrappe();
    const auditEvents = [];
    const handler = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      speicher,
      audit: (e) => auditEvents.push(e),
      jetzt: () => FESTE_ZEIT_MS,
    });

    const stDown = await anfrage(handler, "/api/altplan-upload/status", { token: T.lt });
    expect(stDown.http).toBe(200);
    expect(stDown.daten).toMatchObject({
      uploadBereit: false,
      lokalBereit: false,
      bereit: false,
      clamavAktiv: false,
    });

    const res503 = await anfrage(handler, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: SAUBER_PDF_OHNE_TEXTLAYER,
    });
    expect(res503.http).toBe(503);
    expect(res503.daten).toMatchObject({
      code: "UPLOAD_INTERN",
      zustand: "verworfen",
      grund: "scan_unmoeglich",
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      sidecarRueckfall: false,
      sidecarCode: SIDECAR_CODES.NICHT_ERREICHBAR,
    });
    const key = speicher.schluessel("f7b:").find((k) => k.endsWith(`:${res503.daten.id}`));
    expect(speicher.roh(key).bytes).toBeNull();
    expect(auditEvents.some((e) => e.art === "f7b.abgelehnt" && e.anlass === "scan_unmoeglich" && e.code === "UPLOAD_INTERN")).toBe(true);
    pruefeAuditEintraegeOhnePii(auditEvents);

    // scanner_fehlt-Zweig ohne konfigurierten ClamAV-Host bei failClosedOhneScanner=true
    delete process.env[SIDECAR_KONFIG_ENV.clamavHost];
    delete process.env[SIDECAR_KONFIG_ENV.clamavPort];
    const auditOhneScanner = [];
    const hOhneScanner = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      speicher: erzeugeSpeicherAttrappe(),
      audit: (e) => auditOhneScanner.push(e),
      jetzt: () => FESTE_ZEIT_MS,
    });
    const resOhne = await anfrage(hOhneScanner, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: SAUBER_PDF_OHNE_TEXTLAYER,
    });
    expect(resOhne.http).toBe(503);
    expect(resOhne.daten).toMatchObject({
      code: "UPLOAD_INTERN",
      zustand: "verworfen",
      grund: "scan_unmoeglich",
      sidecarRueckfall: false,
      sidecarCode: SIDECAR_CODES.NICHT_KONFIGURIERT,
    });
    expect(auditOhneScanner.some((e) => e.art === "f7b.abgelehnt" && e.anlass === "scanner_fehlt" && e.code === "SCANNER_NICHT_KONFIGURIERT")).toBe(true);
    pruefeAuditEintraegeOhnePii(auditOhneScanner);

    // DSFA-Tor blockiert fail-closed vor jeder Quarantäne-Ablage
    process.env.CENTRIC_DOK_ERZWINGE_DSFA = "true";
    const speicherDsfa = erzeugeSpeicherAttrappe();
    const hDsfa = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      speicher: speicherDsfa,
      werkzeugProbe: null,
      audit: () => {},
      jetzt: () => FESTE_ZEIT_MS,
    });
    const dsfaRes = await anfrage(hDsfa, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: SAUBER_PDF_OHNE_TEXTLAYER,
    });
    expect(dsfaRes.http).toBe(503);
    expect(dsfaRes.daten.code).toBe("UPLOAD_DSFA_AUSSTEHEND");
    expect(speicherDsfa.schluessel("f7b:")).toEqual([]);
  });

  it("mappt 422 OCR_SEITENLIMIT explizit, prüft ocr-lokal-Healthcheck und räumt abgelaufene Quarantäne periodisch auf", async () => {
    // 1. 422 OCR_SEITENLIMIT → SIDECAR_SEITENLIMIT + expliziter Hinweis
    const clam = await starteMockClamav();
    const limitOcr = http.createServer((req, res) => {
      req.resume();
      req.on("end", () => {
        res.writeHead(422, { "content-type": "application/json", connection: "close" });
        res.end(JSON.stringify({ ok: false, code: "OCR_SEITENLIMIT" }));
      });
    });
    serverZumSchliessen.push(() => new Promise((resolve) => limitOcr.close(() => resolve())));
    await new Promise((resolve) => limitOcr.listen(0, "127.0.0.1", resolve));
    const ocrPort = limitOcr.address().port;

    process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL = "true";
    process.env[SIDECAR_KONFIG_ENV.clamavHost] = clam.host;
    process.env[SIDECAR_KONFIG_ENV.clamavPort] = String(clam.port);
    process.env[SIDECAR_KONFIG_ENV.ocrUrl] = `http://127.0.0.1:${ocrPort}/ocr`;

    let jetztMs = FESTE_ZEIT_MS;
    const speicher = erzeugeSpeicherAttrappe();
    const auditEvents = [];
    const hLimit = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      speicher,
      audit: (e) => auditEvents.push(e),
      jetzt: () => jetztMs,
      aufraeumIntervallMs: 0,
    });
    const limitRes = await anfrage(hLimit, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: SAUBER_PDF_OHNE_TEXTLAYER,
    });
    expect(limitRes.http).toBe(201);
    expect(limitRes.daten).toMatchObject({
      zustand: "geprueft",
      pruefart: "clamav_sidecar",
      clamavAktiv: true,
      ocrSidecarVerwendet: false,
      ocrSidecarRueckfall: true,
      ocrSidecarCode: SIDECAR_CODES.SEITENLIMIT,
    });
    expect(limitRes.daten.sidecarHinweis).toContain("20 Seiten");
    const limitKey = speicher.schluessel("f7b:").find((k) => k.endsWith(`:${limitRes.daten.id}`));
    expect(speicher.roh(limitKey).bytes).not.toBeNull();

    // 2. Periodischer Aufräumlauflauf nullt abgelaufene In-Memory-Bytes auch ohne weitere Uploads desselben Mandanten
    jetztMs = FESTE_ZEIT_MS + 25 * 3_600_000;
    const geloescht = await hLimit.aufraeumen();
    expect(geloescht).toBe(1);
    expect(speicher.roh(limitKey)).toMatchObject({ zustand: "verworfen", grund: "frist", bytes: null });
    expect(auditEvents.some((e) => e.art === "f7b.verworfen" && e.anlass === "frist" && e.objekt === limitRes.daten.id)).toBe(true);
    pruefeAuditEintraegeOhnePii(auditEvents);

    // 3. Intervall-Timer räumt ebenfalls automatisch auf (gebundenes Polling statt festem setTimeout) und kappt Überlauf > 24 h
    const speicherTimer = erzeugeSpeicherAttrappe();
    let timerJetzt = FESTE_ZEIT_MS;
    const hTimer = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      speicher: speicherTimer,
      audit: () => {},
      jetzt: () => timerJetzt,
      aufraeumIntervallMs: 25,
    });
    serverZumSchliessen.push(() => hTimer.aufraeumenStoppen());
    const tRes = await anfrage(hTimer, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: SAUBER_PDF_OHNE_TEXTLAYER,
    });
    const tKey = speicherTimer.schluessel("f7b:").find((k) => k.endsWith(`:${tRes.daten.id}`));
    expect(speicherTimer.roh(tKey).bytes).not.toBeNull();
    timerJetzt = FESTE_ZEIT_MS + 25 * 3_600_000;
    for (let i = 0; i < 200 && speicherTimer.roh(tKey)?.bytes !== null; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    hTimer.aufraeumenStoppen();
    expect(speicherTimer.roh(tKey)).toMatchObject({ zustand: "verworfen", grund: "frist", bytes: null });

    const hCap = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      speicher: erzeugeSpeicherAttrappe(),
      audit: () => {},
      aufraeumIntervallMs: 9_999_999_999,
    });
    expect(hCap.aufraeumIntervallMs()).toBe(86_400_000);
    hCap.aufraeumenStoppen();

    // 4. compose.dok-lokal.yml Healthcheck prüft pdfinfo + pdftoppm + tesseract + /health (kein pdftotext)
    const composeText = readFileSync(path.resolve("deploy/compose.dok-lokal.yml"), "utf8");
    expect(composeText).toContain("pdfinfo -v");
    expect(composeText).toContain("pdftoppm -v");
    expect(composeText).toContain("tesseract --list-langs");
    expect(composeText).toContain("http://127.0.0.1:8080/health");
    expect(composeText).not.toContain("pdftotext -v");
  });

  it("serialisiert dienstLokal.pruefen() und aufraeumen() über geteilte sperrMap (kein Byte-Resurrection-Rennen) und prüft Key-Bindung", async () => {
    const speicher = erzeugeSpeicherAttrappe();
    let jetztMs = FESTE_ZEIT_MS;
    let scanGestartet;
    let scanFreigeben;
    const warteAufScan = new Promise((resolve) => { scanGestartet = resolve; });
    const darfScanBeenden = new Promise((resolve) => { scanFreigeben = resolve; });

    const sidecarSlow = {
      konfig: leseSidecarKonfig({}),
      pruefeStatus: () => ({ konfiguriert: true, clamavKonfiguriert: true, ocrKonfiguriert: false }),
      pruefeDokument: async ({ bytes }) => {
        scanGestartet();
        await darfScanBeenden;
        return {
          urteil: "sauber",
          sha256: createHash("sha256").update(bytes).digest("hex"),
          pruefart: "clamav_sidecar",
          clamavAktiv: true,
          sidecarVerwendet: true,
          rueckfall: false,
        };
      },
    };

    process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL = "true";
    const handler = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      speicher,
      sidecarAdapter: sidecarSlow,
      audit: () => {},
      jetzt: () => jetztMs,
      aufraeumIntervallMs: 0,
    });

    const uploadPromise = anfrage(handler, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: SAUBER_PDF_OHNE_TEXTLAYER,
    });
    await warteAufScan;

    const schluesselListe = speicher.schluessel("f7b:");
    expect(schluesselListe).toHaveLength(1);
    const objektKey = schluesselListe[0];
    expect(speicher.roh(objektKey).zustand).toBe("neu");

    // Ablauf überschreiten und parallel aufraeumen() starten: muss hinter der geteilten sperrMap warten
    jetztMs = FESTE_ZEIT_MS + 25 * 3_600_000;
    let aufraeumenFertig = false;
    const aufraeumenPromise = handler.aufraeumen().then((n) => {
      aufraeumenFertig = true;
      return n;
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(aufraeumenFertig).toBe(false);
    expect(speicher.roh(objektKey).zustand).toBe("neu");

    // Scan freigeben: erst prüft dienstLokal fertig, direkt danach nullt aufraeumen() das abgelaufene Objekt
    scanFreigeben();
    const [uploadRes, geloescht] = await Promise.all([uploadPromise, aufraeumenPromise]);
    expect(uploadRes.http).toBe(201);
    expect(geloescht).toBe(1);
    expect(speicher.roh(objektKey)).toMatchObject({ zustand: "verworfen", grund: "frist", bytes: null });

    // Key-Bindung: inkonsistenter Speicher-Schlüssel unter f7b: wird von aufraeumenAlle() ignoriert
    const mandantHex = "a".repeat(24);
    const fremdKey = `f7b:${"b".repeat(24)}:InkonsistenterEintrag01`;
    speicher.schreiben(fremdKey, {
      id: "InkonsistenterEintrag01",
      mandant: mandantHex,
      zustand: "neu",
      kurz: "pdf",
      groesse: 10,
      ablauf: FESTE_ZEIT_MS - 1,
      bytes: Buffer.from("0123456789"),
    });
    const dTest = erzeugeUploadDienst({ schalter: () => true, speicher, jetzt: () => FESTE_ZEIT_MS });
    expect(await dTest.aufraeumenAlle()).toBe(0);
    expect(speicher.roh(fremdKey).zustand).toBe("neu");
  });
});
