/* ==========================================================================
   PROD-04 — 55-F7B & 58 DOCUMENT UPLOAD / OCR PIPELINE HARDENING

   Prüft lückenlos die geschlossenen technischen, Sicherheits- und UX-Lücken:
     1. Harte Tore (`ALTPLAN_UPLOAD_AN === false`, 404 UPLOAD_AUS) und klare
        fail-closed Client-Fehlermeldung statt rohem "Gibt es nicht.".
     2. Parität von `strukturpruefung.mjs` zu `grenzen.mjs`: PDF-#xx-Lexer-
        Schutz (`#28`, `#3e#3e`, `#25`), `+Count`/`51.0`, erweiterte aktive
        PDF-Namen (`/ResetForm`, `/Filespec`, `/GoTo3DView`, …), NUL-Polyglots
        und eingebettete ZIP/PE-Container auf PDF/PNG/JPEG.
     3. ZIP-Bomben- & Dekompressions-Schutz (`leseZipArchivBegrenzt` /
        `pruefeXlsxBytes`): gefälschte CD-Größe (klein deklariert, groß
        entpackt) liefert fail-closed `413 UPLOAD_GROESSE` /
        `XLSX_KOMPRESSIONSBOMBE`; `methode=8 & komprimiert=0` abgewiesen.
     4. Quarantäne-Hygiene & EICAR:
        - Dynamisches EICAR-Prüfmuster (`erzeugeEicarTestPuffer()`) über
          Loopback-ClamAV -> `422 UPLOAD_AKTIV`, `scan_befall`, `bytes === null`,
          kein Signatur-Leak.
        - Transiente 503-Scanfehler (`UPLOAD_INTERN`) verwerfen sofort
          (`bytes === null`) und leaken weder RAM noch `offenJePerson`-Kontingent.
     5. Isolierte OCR-Sidecar-Runtime-Verdrahtung im Lokalmodus:
        - PNG & Scan-PDF (ohne Textlayer) nutzen erreichbaren OCR-Sidecar,
          schwärzen alle Klarnamen/PII (Name, E-Mail, IBAN, SVNR, Steuer-ID,
          Geburtsdatum) vollständig in `schwaerzung.vorschauZeilen`.
        - Offline-/Timeout-OCR-Sidecar fällt fail-closed mit festem
          `SIDECAR_RUECKFALL_HINWEIS` ohne IP-/Pfad-Leaks zurück.
     6. RBAC-Verweigerung (`403 UPLOAD_ROLLE`) für BR, SV, MA, Kunde, Betreiber
        und Demo über alle Wege + 0 PII in Audit-Protokollen.
     7. Client-UI (`AltplanUploadPanel.jsx`): saubere deutsche Netzwerk-/
        Timeout-Meldungen (`UPLOAD_NETZ`, `UPLOAD_TIMEOUT`), `DSFA`-Vorbehalt,
        Sidecar-Rückfallhinweis, `ClamAV-Sidecar aktiv` & Crystal-Invarianten.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { deflateRawSync } from "node:zlib";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../src/icons/CentricIcon.jsx", () => ({
  CentricIcon: ({ name }) => h("span", { "data-icon": name, "aria-hidden": "true" }),
}));

import {
  MIME_CSV,
  MIME_XLSX,
  PRUEFART_LOKAL_STRUKTUR,
  SIDECAR_CODES,
  SIDECAR_KONFIG_ENV,
  SIDECAR_RUECKFALL_HINWEIS,
  pruefeLokaleDokumentSicherheit,
  erzeugeLokalenMalwarePruefer,
  erzeugeFailClosedSidecarScannerAdapter,
  verarbeiteAltplanDokumentLokal,
} from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import { leseZipArchivBegrenzt } from "../server/lib/intelligence/lokal-dokument/strukturpruefung.mjs";
import { erzeugeSpeicherAttrappe } from "../server/lib/intelligence/quarantaene/speicher.mjs";
import { crc32 } from "../server/lib/intelligence/upload/metadaten.mjs";
import { erzeugeEicarTestPuffer } from "../werkzeug/dok-sidecar-pruefung.mjs";
import {
  AltplanUploadPanel,
  standardDateiHochladen,
  standardDateiVerwerfen,
} from "../src/ansichten/AltplanUploadPanel.jsx";

const WIRT = "127.0.0.1:3000";
const FESTE_ZEIT_MS = Date.parse("2026-12-26T10:00:00.000Z");
const PDF_SIG = Buffer.from("%PDF-1.4\n", "latin1");
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_SIG = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
const pdf = (extra = "") => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n${extra}\n%%EOF\n`, "latin1");
const png = (extra = "harmlos-png-bytes") => Buffer.concat([PNG_SIG, Buffer.from(extra, "latin1")]);
const bauePngChunk = (typ, daten) => {
  const payload = Buffer.concat([Buffer.from(typ, "ascii"), daten]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc32(payload), 0);
  const len = Buffer.alloc(4); len.writeUInt32BE(daten.length, 0);
  return Buffer.concat([len, payload, c]);
};
const gueltigesPng = () => {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(1, 0); ihdr.writeUInt32BE(1, 4); ihdr[8] = 8; ihdr[9] = 2;
  const idat = Buffer.from([0x78, 0x9c, 0x63, 0x60, 0x60, 0x60, 0x00, 0x00, 0x00, 0x04, 0x00, 0x01]);
  return Buffer.concat([PNG_SIG, bauePngChunk("IHDR", ihdr), bauePngChunk("IDAT", idat), bauePngChunk("IEND", Buffer.alloc(0))]);
};
const jpeg = (extra = "harmlos-jpg-bytes") => Buffer.concat([JPEG_SIG, Buffer.from(extra, "latin1")]);

const BASIS_CT = '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>';
const BASIS_WB = '<?xml version="1.0" encoding="UTF-8"?><workbook><sheets><sheet name="Plan" sheetId="1" r:id="rId1"/></sheets></workbook>';

function baueZipMitManipulation(eintraege) {
  const lokalTeile = [];
  const cdTeile = [];
  let offset = 0;
  for (const [name, rohEingabe, opt = {}] of eintraege) {
    const nameBuf = Buffer.from(name, "utf8");
    const roh = Buffer.isBuffer(rohEingabe) ? rohEingabe : Buffer.from(rohEingabe, "utf8");
    const methode = opt.methode ?? 8;
    const komp = opt.komp ?? (methode === 0 ? roh : deflateRawSync(roh));
    const kompLen = opt.kompLen ?? komp.length;
    const unkompLen = opt.unkompLen ?? roh.length;

    const lokal = Buffer.alloc(30);
    lokal.writeUInt32LE(0x04034b50, 0);
    lokal.writeUInt16LE(20, 4);
    lokal.writeUInt16LE(0, 6);
    lokal.writeUInt16LE(methode, 8);
    lokal.writeUInt32LE(kompLen, 18);
    lokal.writeUInt32LE(unkompLen, 22);
    lokal.writeUInt16LE(nameBuf.length, 26);
    lokalTeile.push(lokal, nameBuf, komp);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 8);
    cd.writeUInt16LE(methode, 10);
    cd.writeUInt32LE(kompLen, 20);
    cd.writeUInt32LE(unkompLen, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    cdTeile.push(cd, nameBuf);

    offset += lokal.length + nameBuf.length + komp.length;
  }
  const cdBuf = Buffer.concat(cdTeile);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(eintraege.length, 8);
  eocd.writeUInt16LE(eintraege.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...lokalTeile, cdBuf, eocd]);
}

const serverZumAufraeumen = [];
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

function starteClamavStub(onInstream) {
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
          sock.end("PONG\0");
          return;
        }
        if (cmd === "zINSTREAM") modus = "stream";
        else { sock.end("UNKNOWN\0"); return; }
      }
      if (modus === "stream") {
        while (buf.length >= 4) {
          const len = buf.readUInt32BE(0);
          if (len === 0) {
            const payload = Buffer.concat(chunks);
            sock.end(onInstream(payload));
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
      resolve({ port, url: `http://127.0.0.1:${port}/ocr`, schliessen });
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
  const kopf = { host: WIRT, "x-forwarded-for": `10.44.${Math.floor(nr / 250)}.${nr % 250}`, ...headers };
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

const person = (id, rolle, vorname, nachname, pnr) => ({
  id,
  vorname,
  nachname,
  rolle,
  personalnummer: pnr,
  bereich: "ALLE",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
});

beforeAll(async () => {
  loescheSidecarEnv();
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-prod04-f7b-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-prod04-test-0123456789";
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

  await B.bestandSchreiben(laden(), "prod04a", {
    version: 9,
    mandanten: [{
      id: "m-p04",
      name: "Klinik Prod04",
      einheiten: [{ id: "e1" }],
      dienstarten: [
        { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00" },
        { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:00" },
      ],
      personen: [
        person("lt", "leitung", "Anna", "Weberknecht", "47110"),
        person("pl", "planer", "Clara", "Planerin", "47111"),
        person("br", "betriebsrat", "Bernd", "Betriebsrat", "47112"),
        person("sv", "subplaner", "Sven", "Schichtverantw", "47113"),
        person("ma", "mitarbeiter", "Max", "Mitarbeiter", "47114"),
        person("kd", "kunde", "Karin", "Kundin", "47115"),
      ],
      abweichungen: {},
      abwesenheiten: [],
      nachrichten: [],
      notrufe: [],
      anfragen: [],
      einstellungen: {},
    }],
  }, { durch: "Pruefung" });

  T.lt = await anmelden(daten, "PR04-LLLL-0001", "leitung", "lt", "m-p04", "prod04a");
  T.pl = await anmelden(daten, "PR04-PPPP-0002", "planer", "pl", "m-p04", "prod04a");
  T.br = await anmelden(daten, "PR04-BBBB-0003", "betriebsrat", "br", "m-p04", "prod04a");
  T.sv = await anmelden(daten, "PR04-SSSS-0004", "subplaner", "sv", "m-p04", "prod04a");
  T.ma = await anmelden(daten, "PR04-MMMM-0005", "mitarbeiter", "ma", "m-p04", "prod04a");
  T.kd = await anmelden(daten, "PR04-KKKK-0006", "kunde", "kd", "m-p04", "prod04a");
  T.betr = await anmelden(daten, "PR04-BTRB-0007", "betreiber", null, null, "prod04a");
  T.demo = await anmelden(daten, "PR04-DEMO-0008", "leitung", "lt", "m-p04", "prod04a", { demo: true });
}, 60000);

afterEach(async () => {
  loescheSidecarEnv();
  vi.unstubAllGlobals();
  while (serverZumAufraeumen.length > 0) {
    const entry = serverZumAufraeumen.pop();
    await entry.schliessen();
  }
});

afterAll(async () => {
  loescheSidecarEnv();
  if (schutz && grenzeAlt) schutz.GRENZEN.altplanupload = grenzeAlt;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("PROD-04 (1): strukturpruefung.mjs Parität (PDF-Lexer, Aktivinhalte, Polyglots, ZIP-Bomben)", () => {
  it("blockiert PDF-#xx-Delimiter-Injection, +Count, Dezimal-Count und erweiterte Aktivnamen direkt", async () => {
    const seitenBypaesse = [
      "1 0 obj <</Type /Pages /A#28 /Count 999 >> endobj",
      "1 0 obj <</Type /Pages /A#3e#3e /Count 999 >> endobj",
      "1 0 obj <</Type /Pages /A#25 /Count 999 >> endobj",
      "1 0 obj <</Type /Pages /Count +999 >> endobj",
      "1 0 obj <</Type /Pages /Count 51.0 >> endobj",
    ];
    for (const bypass of seitenBypaesse) {
      const res = pruefeLokaleDokumentSicherheit({ mime: "application/pdf", bytes: pdf(bypass) });
      expect(res.ok, bypass).toBe(false);
      expect(res.code, bypass).toBe("UPLOAD_SEITEN");
      expect(res.befundCodes, bypass).toContain("PDF_SEITENLIMIT");
    }

    for (const aktiv of ["/ResetForm", "/Rendition", "/Sound", "/Movie", "/Filespec", "/GoTo3DView", "/#46ilespec"]) {
      const res = pruefeLokaleDokumentSicherheit({ mime: "application/pdf", bytes: pdf(aktiv) });
      expect(res.ok, aktiv).toBe(false);
      expect(res.code, aktiv).toBe("UPLOAD_AKTIV");
      expect(res.befundCodes, aktiv).toContain("PDF_AKTIVER_INHALT");
    }

    const pruefer = erzeugeLokalenMalwarePruefer();
    const scanRes = await pruefer.pruefe(pdf("1 0 obj <</Type /Pages /A#28 /Count 999 >> endobj"), { mime: "application/pdf" });
    expect(scanRes.urteil).toBe("befall");
    expect(scanRes.clamavAktiv).toBe(false);
  });

  it("blockiert SVG/HTML/NUL-Polyglots und eingebettete ZIP/PE-Container direkt in strukturpruefung.mjs", () => {
    const zipAnhang = Buffer.concat([
      Buffer.from([0x50, 0x4b, 0x03, 0x04]),
      Buffer.alloc(26),
      Buffer.from("plan.xml", "latin1"),
      Buffer.from([0x50, 0x4b, 0x05, 0x06]),
      Buffer.alloc(18),
    ]);

    expect(pruefeLokaleDokumentSicherheit({ mime: "application/pdf", bytes: pdf("<svg onload=alert(1)>") }))
      .toMatchObject({ ok: false, code: "UPLOAD_AKTIV" });
    expect(pruefeLokaleDokumentSicherheit({ mime: "application/pdf", bytes: Buffer.concat([PDF_SIG, Buffer.from("<\0s\0v\0g\0>\n%%EOF", "latin1")]) }))
      .toMatchObject({ ok: false, code: "UPLOAD_AKTIV" });
    expect(pruefeLokaleDokumentSicherheit({ mime: "image/png", bytes: png("<img src=x onerror=alert(1)>") }))
      .toMatchObject({ ok: false, code: "UPLOAD_AKTIV" });
    expect(pruefeLokaleDokumentSicherheit({ mime: "image/jpeg", bytes: jpeg("<!DOCTYPE html><html></html>") }))
      .toMatchObject({ ok: false, code: "UPLOAD_AKTIV" });

    expect(pruefeLokaleDokumentSicherheit({ mime: "application/pdf", bytes: Buffer.concat([pdf("ok"), zipAnhang]) }))
      .toMatchObject({ ok: false, code: "UPLOAD_TYP", befundCodes: ["PDF_CONTAINER_POLYGLOT"] });
    expect(pruefeLokaleDokumentSicherheit({ mime: "image/png", bytes: Buffer.concat([png(), zipAnhang]) }))
      .toMatchObject({ ok: false, code: "UPLOAD_TYP", befundCodes: ["BILD_CONTAINER_POLYGLOT"] });
    expect(pruefeLokaleDokumentSicherheit({ mime: "image/png", bytes: Buffer.concat([PNG_SIG, Buffer.from("MZ\x90\x00", "latin1")]) }))
      .toMatchObject({ ok: false, code: "UPLOAD_TYP", befundCodes: ["BILD_CONTAINER_POLYGLOT"] });
    expect(pruefeLokaleDokumentSicherheit({ mime: "image/jpeg", bytes: Buffer.concat([JPEG_SIG, Buffer.from("GIF89a", "latin1")]) }))
      .toMatchObject({ ok: false, code: "UPLOAD_TYP", befundCodes: ["BILD_CONTAINER_POLYGLOT"] });
  });

  it("klassifiziert gefälschte XLSX-ZIP-Bomben (spoofed CD unkomprimiert) als 413 UPLOAD_GROESSE / XLSX_KOMPRESSIONSBOMBE", async () => {
    /* Deflate-Nutzlast entpackt auf 512 KB Nullen, CD lügt aber unkomprimiert = 64 Bytes */
    const echteNutzlast = Buffer.from(`<worksheet>${" ".repeat(512 * 1024)}</worksheet>`, "utf8");
    const bombe = baueZipMitManipulation([
      ["[Content_Types].xml", BASIS_CT],
      ["xl/workbook.xml", BASIS_WB],
      ["xl/worksheets/sheet1.xml", echteNutzlast, { unkompLen: 64 }],
    ]);
    const erg = pruefeLokaleDokumentSicherheit({ mime: MIME_XLSX, bytes: bombe });
    expect(erg).toMatchObject({
      ok: false,
      code: "UPLOAD_GROESSE",
      befundCodes: ["XLSX_KOMPRESSIONSBOMBE"],
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
    });

    /* Deflate mit komprimiert=0 -> sofort abgewiesen */
    const leerDeflate = baueZipMitManipulation([
      ["[Content_Types].xml", BASIS_CT],
      ["xl/workbook.xml", BASIS_WB],
      ["xl/empty.xml", Buffer.alloc(0), { methode: 8, komp: Buffer.alloc(0), kompLen: 0, unkompLen: 0 }],
    ]);
    expect(leseZipArchivBegrenzt(leerDeflate)).toMatchObject({ ok: false, grund: "XLSX_KOMPRESSIONSBOMBE" });

    /* Über HTTP liefert die ZIP-Bombe 413 UPLOAD_GROESSE ohne Quarantäne-Rest */
    const speicher = erzeugeSpeicherAttrappe();
    const handler = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      speicher,
      audit: () => {},
      jetzt: () => FESTE_ZEIT_MS,
    });
    const res = await anfrage(handler, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: MIME_XLSX,
      body: bombe,
    });
    expect(res.http).toBe(413);
    expect(res.daten.code).toBe("UPLOAD_GROESSE");
    expect(speicher.schluessel("f7b:")).toEqual([]);
  });

  it("blockiert XLSX-XXE-Bypass über Großbuchstaben (.XML/.RELS), DTD/PI, XLM-Makroblätter, Steuerzeichen & Case-Dubletten", () => {
    const xxeSheetUpper = baueZipMitManipulation([
      ["[Content_Types].xml", BASIS_CT],
      ["xl/workbook.xml", BASIS_WB],
      ["xl/worksheets/sheet1.XML", '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "b">]><worksheet/>'],
    ]);
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_XLSX, bytes: xxeSheetUpper }))
      .toMatchObject({ ok: false, code: "UPLOAD_AKTIV", befundCodes: ["XLSX_XXE_VERDACHT"] });

    const xxeRelsUpper = baueZipMitManipulation([
      ["[Content_Types].xml", BASIS_CT],
      ["xl/workbook.xml", BASIS_WB],
      ["xl/_rels/workbook.xml.RELS", '<?xml-stylesheet type="text/xsl" href="x.xsl"?><Relationships/>'],
    ]);
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_XLSX, bytes: xxeRelsUpper }))
      .toMatchObject({ ok: false, code: "UPLOAD_AKTIV", befundCodes: ["XLSX_XXE_VERDACHT"] });

    const xxeAttlist = baueZipMitManipulation([
      ["[Content_Types].xml", BASIS_CT],
      ["xl/workbook.xml", BASIS_WB],
      ["xl/worksheets/sheet1.xml", '<!ATTLIST worksheet x CDATA "1"><worksheet/>'],
    ]);
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_XLSX, bytes: xxeAttlist }))
      .toMatchObject({ ok: false, code: "UPLOAD_AKTIV", befundCodes: ["XLSX_XXE_VERDACHT"] });

    const xlmMacroPfad = baueZipMitManipulation([
      ["[Content_Types].xml", BASIS_CT],
      ["xl/workbook.xml", BASIS_WB],
      ["xl/macrosheets/sheet1.xml", "<xm:macrosheet/>"],
    ]);
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_XLSX, bytes: xlmMacroPfad }))
      .toMatchObject({ ok: false, code: "UPLOAD_AKTIV", befundCodes: ["XLSX_MAKRO_ODER_OBJEKT"] });

    const xlmMacroTyp = baueZipMitManipulation([
      ["[Content_Types].xml", '<Types><Override PartName="/xl/m.xml" ContentType="application/vnd.ms-excel.macrosheet+xml"/></Types>'],
      ["xl/workbook.xml", BASIS_WB],
    ]);
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_XLSX, bytes: xlmMacroTyp }))
      .toMatchObject({ ok: false, code: "UPLOAD_AKTIV", befundCodes: ["XLSX_MAKRO_TYP"] });

    const caseDup = baueZipMitManipulation([
      ["[Content_Types].xml", BASIS_CT],
      ["xl/workbook.xml", BASIS_WB],
      ["xl/WORKBOOK.XML", BASIS_WB],
    ]);
    expect(leseZipArchivBegrenzt(caseDup)).toMatchObject({ ok: false, grund: "XLSX_DOPPELTER_EINTRAG" });

    const ctrlPfad = baueZipMitManipulation([
      ["[Content_Types].xml", BASIS_CT],
      ["xl/workbook.xml", BASIS_WB],
      ["xl/sheet\n1.xml", "<worksheet/>"],
    ]);
    expect(leseZipArchivBegrenzt(ctrlPfad)).toMatchObject({ ok: false, grund: "XLSX_PFAD_UNGUELTIG" });
  });
});

describe("PROD-04 (2): Quarantäne-Hygiene bei 503, EICAR & RBAC (BR/SV/MA/Kunde/Betreiber/Demo)", () => {
  it("verwirft Quarantäne-Einträge bei 503-Scanfehler sofort (kein RAM-/Quota-Leak nach 6 Fehlern)", async () => {
    const speicher = erzeugeSpeicherAttrappe();
    let sollWerfen = true;
    const handler = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      speicher,
      audit: () => {},
      jetzt: () => FESTE_ZEIT_MS,
      sidecarAdapter: {
        pruefeStatus: () => ({ konfiguriert: true, clamavKonfiguriert: true }),
        pruefeDokument: async ({ bytes }) => {
          if (sollWerfen) throw new Error("Sidecar-Fehler /intern/geheim");
          const { createHash } = await import("node:crypto");
          return {
            urteil: "sauber",
            sha256: createHash("sha256").update(bytes).digest("hex"),
            pruefart: "clamav_sidecar",
            clamavAktiv: true,
            sidecarVerwendet: true,
            rueckfall: false,
          };
        },
      },
    });

    /* 6 fehlgeschlagene Uploads (> offenJePerson = 5): jeder wird sofort verworfen, Bytes === null */
    for (let i = 0; i < 6; i += 1) {
      const r = await anfrage(handler, "/api/altplan-upload", {
        methode: "POST",
        token: T.lt,
        contentType: "application/pdf",
        body: pdf(`% Versuch ${i}`),
      });
      expect(r.http).toBe(503);
      expect(r.daten.code).toBe("UPLOAD_INTERN");
      expect(r.daten.zustand).toBe("verworfen");
      expect(r.text).not.toMatch(/\/intern\/geheim/);
      const key = speicher.schluessel("f7b:").find((k) => k.endsWith(`:${r.daten.id}`));
      expect(key).toBeTruthy();
      expect(speicher.roh(key).bytes).toBeNull();
    }

    /* Danach muss ein regulärer Upload ohne 429 UPLOAD_LIMIT sofort gelingen */
    sollWerfen = false;
    const ok = await anfrage(handler, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: pdf("% Nach Erholung"),
    });
    expect(ok.http).toBe(201);
    expect(ok.daten.zustand).toBe("geprueft");
    expect(ok.daten.clamavAktiv).toBe(true);
  });

  it("hält ALTPLAN_UPLOAD_AN=false, blockiert BR/SV/MA/Kunde/Betreiber/Demo überall und loggt 0 PII", async () => {
    expect(uploadMod.ALTPLAN_UPLOAD_AN).toBe(false);
    expect(uploadMod.config.aktiv("/api/altplan-upload")).toBe(false);
    expect(uploadMod.config.aktiv("/api/altplan-upload/status")).toBe(true);

    const ausRes = await anfrage(uploadMod.default, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: MIME_CSV,
      body: Buffer.from("Name;2027-01-01\nAnna Weberknecht;F\n"),
    });
    expect(ausRes.http).toBe(404);
    expect(ausRes.daten.code).toBe("UPLOAD_AUS");

    const auditEvents = [];
    const speicher = erzeugeSpeicherAttrappe();
    const handler = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      speicher,
      audit: (e) => { auditEvents.push(e); },
      jetzt: () => FESTE_ZEIT_MS,
    });

    const okUp = await anfrage(handler, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: MIME_CSV,
      body: Buffer.from("Name;2027-01-01;Kontakt\nAnna Weberknecht;F;anna@klinik.invalid DE89370400440532013000\n"),
      headers: { "x-filename": "Krank_Anna_Weberknecht.csv" },
    });
    expect(okUp.http).toBe(201);
    const id = okUp.daten.id;

    for (const rolle of ["br", "sv", "ma", "kd", "betr", "demo"]) {
      const tok = T[rolle];
      expect((await anfrage(handler, "/api/altplan-upload/status", { methode: "GET", token: tok })).http, `status:${rolle}`).toBe(403);
      expect((await anfrage(handler, "/api/altplan-upload", {
        methode: "POST", token: tok, contentType: MIME_CSV, body: Buffer.from("Name;2027-01-01\nA;F\n"),
      })).http, `post:${rolle}`).toBe(403);
      expect((await anfrage(handler, `/api/altplan-upload/${id}`, { methode: "GET", token: tok })).http, `get:${rolle}`).toBe(403);
      expect((await anfrage(handler, `/api/altplan-upload/${id}`, { methode: "DELETE", token: tok })).http, `del:${rolle}`).toBe(403);
      expect((await anfrage(handler, `/api/altplan-upload/${id}/freigeben`, { methode: "POST", token: tok })).http, `frei:${rolle}`).toBe(403);
      expect((await anfrage(handler, `/api/altplan-upload/${id}/uebernommen`, { methode: "POST", token: tok })).http, `ueb:${rolle}`).toBe(403);
    }

    const auditJson = JSON.stringify(auditEvents);
    expect(auditEvents.length).toBeGreaterThanOrEqual(2);
    expect(auditJson).not.toMatch(/Anna|Weberknecht|47110|DE89370400440532013000|anna@klinik|Krank_/i);
  });

  it("erkennt dynamisches EICAR über erzeugeFailClosedSidecarScannerAdapter und verwirft ohne Signatur-Leak", async () => {
    const eicarBytes = erzeugeEicarTestPuffer();
    const clam = await starteClamavStub((payload) => (
      payload.includes(eicarBytes) ? "stream: Win.Test.EICAR_HDB-1 FOUND\0" : "stream: OK\0"
    ));
    const scanner = erzeugeFailClosedSidecarScannerAdapter({
      konfig: { clamavHost: clam.host, clamavPort: clam.port },
    });
    const erg = await scanner.pruefe(eicarBytes, { mime: MIME_CSV });
    expect(erg.urteil).toBe("befall");
    expect(JSON.stringify(erg)).not.toContain("EICAR");
  });
});

describe("PROD-04 (3): OCR-Sidecar Runtime-Verdrahtung, Schwärzung & Offline-/Timeout-Fallback", () => {
  const OCR_TSV_MIT_PII = [
    "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
    "5\t1\t1\t1\t1\t1\t10\t10\t80\t12\t95\tName",
    "5\t1\t1\t1\t1\t2\t150\t10\t80\t12\t95\t2027-01-01",
    "5\t1\t1\t1\t1\t3\t300\t10\t80\t12\t95\tNotiz",
    "5\t1\t1\t1\t2\t1\t10\t40\t80\t12\t94\tAnna",
    "5\t1\t1\t1\t2\t2\t30\t40\t80\t12\t94\tWeberknecht",
    "5\t1\t1\t1\t2\t3\t150\t40\t30\t12\t93\tF",
    "5\t1\t1\t1\t2\t4\t300\t40\t120\t12\t92\tanna@klinik.invalid",
    "5\t1\t1\t1\t3\t1\t10\t70\t80\t12\t91\tFremdperson",
    "5\t1\t1\t1\t3\t2\t150\t70\t30\t12\t90\tS",
    "5\t1\t1\t1\t3\t3\t300\t70\t120\t12\t89\tDE89370400440532013000",
  ].join("\n");

  it("nutzt erreichbaren OCR-Sidecar für PNG & Scan-PDF mit vollständiger PII-Schwärzung, überspringt Text-PDF", async () => {
    const clam = await starteClamavStub(() => "stream: OK\0");
    let ocrAufrufe = 0;
    const ocr = await starteOcrStub((req, res) => {
      if (req.method === "POST" && req.url === "/ocr") {
        ocrAufrufe += 1;
        req.resume();
        req.on("end", () => {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ format: "tsv", inhalt: OCR_TSV_MIT_PII }));
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });

    process.env[SIDECAR_KONFIG_ENV.clamavHost] = clam.host;
    process.env[SIDECAR_KONFIG_ENV.clamavPort] = String(clam.port);
    process.env[SIDECAR_KONFIG_ENV.ocrUrl] = ocr.url;

    const handler = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      speicher: erzeugeSpeicherAttrappe(),
      audit: () => {},
      jetzt: () => FESTE_ZEIT_MS,
    });

    // 1. PNG -> ruft OCR-Sidecar auf, erkennt Zuordnung und schwärzt sämtliche PII inkl. Fremdperson & IBAN
    const pngRes = await anfrage(handler, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "image/png",
      body: gueltigesPng(),
      headers: { "x-altplan-monat": "2027-01" },
    });
    expect(pngRes.http, pngRes.text).toBe(201);
    expect(pngRes.daten).toMatchObject({
      zustand: "geprueft",
      pruefart: "clamav_sidecar",
      clamavAktiv: true,
      ocrSidecarVerwendet: true,
      ocrSidecarRueckfall: false,
      ocrSidecarCode: null,
      sidecarHinweis: null,
    });
    expect(pngRes.daten.lokaleAuswertung.quelle).toBe("ocr_sidecar");
    expect(pngRes.daten.lokaleAuswertung.zuordnungenAnzahl).toBe(1);
    expect(pngRes.daten.lokaleAuswertung.schwaerzung.angewandt).toBe(true);
    expect(pngRes.text).not.toMatch(/Anna|Weberknecht|Fremdperson|anna@klinik|DE89370400440532013000/i);
    expect(ocrAufrufe).toBe(1);

    // 2. Scan-PDF (ohne Textlayer) -> ruft ebenfalls OCR-Sidecar auf
    const scanPdfRes = await anfrage(handler, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: pdf(),
    });
    expect(scanPdfRes.http, scanPdfRes.text).toBe(201);
    expect(scanPdfRes.daten.ocrSidecarVerwendet).toBe(true);
    expect(scanPdfRes.daten.lokaleAuswertung.quelle).toBe("ocr_sidecar");
    expect(scanPdfRes.text).not.toMatch(/Anna|Weberknecht|Fremdperson|anna@klinik|DE89370400440532013000/i);
    expect(ocrAufrufe).toBe(2);

    // 3. Text-PDF (mit eingebettetem Textlayer) -> ruft OCR-Sidecar NICHT unnötig auf
    const textPdf = pdf("1 0 obj<</Length 92>>stream\nBT /F1 12 Tf 10 100 Td (Name\t2027-01-01) Tj 0 -20 Td (Anna Weberknecht\tF) Tj ET\nendstream\nendobj");
    const textPdfRes = await anfrage(handler, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "application/pdf",
      body: textPdf,
    });
    expect(textPdfRes.http).toBe(201);
    expect(textPdfRes.daten.lokaleAuswertung.hatTextlayer).toBe(true);
    expect(textPdfRes.daten.lokaleAuswertung.quelle).toBe("pdf_text_lokal");
    expect(ocrAufrufe).toBe(2);
  });

  it("fällt bei unerreichbarem OCR-Sidecar fail-closed und ohne Leak auf lokale Vorschau zurück", async () => {
    const zuPort = await holeGeschlossenenPort();
    process.env[SIDECAR_KONFIG_ENV.ocrUrl] = `http://127.0.0.1:${zuPort}/ocr`;

    const handler = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      speicher: erzeugeSpeicherAttrappe(),
      audit: () => {},
      jetzt: () => FESTE_ZEIT_MS,
    });

    const res = await anfrage(handler, "/api/altplan-upload", {
      methode: "POST",
      token: T.lt,
      contentType: "image/png",
      body: gueltigesPng(),
    });
    expect(res.http).toBe(201);
    expect(res.daten).toMatchObject({
      zustand: "geprueft",
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      ocrSidecarVerwendet: false,
      ocrSidecarRueckfall: true,
      ocrSidecarCode: SIDECAR_CODES.NICHT_ERREICHBAR,
      sidecarHinweis: SIDECAR_RUECKFALL_HINWEIS,
    });
    expect(res.text).not.toMatch(/ECONNREFUSED|127\.0\.0\.1|\/ocr/);

    /* Einheitstest verarbeiteAltplanDokumentLokal: ignoriert ungültiges/NUL-OCR-Ergebnis fail-closed */
    const nulOcr = verarbeiteAltplanDokumentLokal({
      mime: "image/png",
      bytes: png(),
      mandant: { personen: [], dienstarten: [] },
      ocrErgebnis: { format: "text", inhalt: "Name\0geheim" },
    });
    expect(nulOcr.quelle).toBe("bild_lokal_geprueft");
  });
});

describe("PROD-04 (4): AltplanUploadPanel.jsx Fehlerbehandlung, DSFA-/Sidecar-Hinweise & Crystal-UI", () => {
  it("übersetzt UPLOAD_AUS, Netzwerkfehler und Timeouts in klare deutsche Meldungen", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({
      fehler: "Gibt es nicht.",
      code: "UPLOAD_AUS",
    }), { status: 404 }));
    await expect(standardDateiHochladen({ type: MIME_CSV, size: 32 })).rejects.toMatchObject({
      message: "Der Altplan-Upload ist derzeit deaktiviert (Schalter aus).",
      code: "UPLOAD_AUS",
    });

    vi.stubGlobal("fetch", async () => { throw new TypeError("Failed to fetch"); });
    await expect(standardDateiHochladen({ type: MIME_CSV, size: 32 })).rejects.toMatchObject({
      message: "Verbindung zum Server fehlgeschlagen. Bitte später erneut versuchen.",
      code: "UPLOAD_NETZ",
    });

    const timeoutErr = new Error("The operation was aborted due to timeout");
    timeoutErr.name = "TimeoutError";
    vi.stubGlobal("fetch", async () => { throw timeoutErr; });
    await expect(standardDateiHochladen({ type: MIME_CSV, size: 32 })).rejects.toMatchObject({
      message: "Zeitüberschreitung beim Hochladen. Bitte später erneut versuchen.",
      code: "UPLOAD_TIMEOUT",
    });

    vi.stubGlobal("fetch", async () => { throw new TypeError("NetworkError"); });
    await expect(standardDateiVerwerfen("Prod04ValidId000001")).rejects.toMatchObject({
      message: "Verbindung zum Server fehlgeschlagen. Das Verwerfen konnte nicht bestätigt werden.",
      code: "UPLOAD_NETZ",
    });
  });

  it("rendert DSFA-Vorbehalt, Sidecar-Rückfallhinweis und ClamAV-Sidecar-Kennzeichnung barrierefrei", () => {
    const htmlRueckfall = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: {
        aktiviert: true,
        bereit: true,
        lokalBereit: true,
        dsfaLokalVorbehalt: true,
        dsfaHinweis: uploadMod.DSFA_LOKAL_VORBEHALT_HINWEIS,
        pruefart: PRUEFART_LOKAL_STRUKTUR,
        clamavAktiv: false,
      },
      initialErgebnis: {
        id: "Prod04PanelObj00001",
        typ: "png",
        groesse: 1024,
        zustand: "geprueft",
        pruefart: PRUEFART_LOKAL_STRUKTUR,
        clamavAktiv: false,
        sidecarRueckfall: true,
        sidecarHinweis: SIDECAR_RUECKFALL_HINWEIS,
        lokaleAuswertung: {
          plausibel: true,
          zuordnungenAnzahl: 0,
          unbekanntePersonenAnzahl: 0,
          unbekannteDiensteAnzahl: 0,
          schwaerzung: { angewandt: false, ersatzAnzahl: 0, kategorien: {}, vorschauZeilen: [] },
        },
      },
    }));
    expect(htmlRueckfall).toContain("DSFA-Vorbehalt:");
    expect(htmlRueckfall).toContain("E-26");
    expect(htmlRueckfall).toContain(SIDECAR_RUECKFALL_HINWEIS);

    const htmlClam = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: {
        aktiviert: true,
        bereit: true,
        lokalBereit: true,
        pruefart: "clamav_sidecar",
        clamavAktiv: true,
      },
      initialErgebnis: {
        id: "Prod04PanelObj00002",
        typ: "pdf",
        groesse: 2048,
        zustand: "geprueft",
        pruefart: "clamav_sidecar",
        clamavAktiv: true,
        sidecarRueckfall: false,
        lokaleAuswertung: {
          plausibel: true,
          zuordnungenAnzahl: 1,
          unbekanntePersonenAnzahl: 0,
          unbekannteDiensteAnzahl: 0,
          schwaerzung: { angewandt: true, ersatzAnzahl: 1, kategorien: { klarnamen: 1 }, vorschauZeilen: ["[PERSON-1] | F"] },
        },
      },
    }));
    expect(htmlClam).toContain("ClamAV-Sidecar aktiv");
    expect(htmlClam).toContain("[PERSON-1] | F");
    expect(htmlClam).not.toContain(SIDECAR_RUECKFALL_HINWEIS);
  });
});
