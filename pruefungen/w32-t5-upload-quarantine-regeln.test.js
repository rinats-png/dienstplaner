/* ==========================================================================
   W32-T5 — E2E-Randfall- & Fail-Closed-Prüfung:
     1. Upload / Polyglots / Magic-Bytes / PDF-Aktivinhalt / `pdfSeitenOk`-Bypass
     2. Quarantäne-Zustandsautomat, Scanner-Ausfall, Sidecar-Hashbindung & Übergröße
     3. `altplan-upload.mjs` Zeilen 482-488 (Adapter bleiben `dsfaFreigabe: false`)
        und fail-closed HTTP-Verhalten (503 + `bytes: null` ohne Scanner/DSFA)
     4. `regelregister`, `regelregister-ablage`, `werkzeug/regelregister-anker.mjs`
        (Validierung, Hashkette, Anker-Prüfung, unverankerte Folgefassung,
        manipulierter `wurzelHash`, strikt synthetische Fundstellen)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { createHash } from "node:crypto";
import { chmod, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { deflateRawSync } from "node:zlib";

import { dateiPruefen, UPLOAD_GRENZEN } from "../server/lib/intelligence/upload/grenzen.mjs";
import {
  erzeugeMalwareScannerAdapter,
  erzeugeStandardMalwareScannerAdapter,
  istMalwareScannerBereit,
} from "../server/lib/intelligence/upload/adapter.mjs";
import { erzeugeUploadDienst } from "../server/lib/intelligence/upload/dienst.mjs";
import { crc32 } from "../server/lib/intelligence/upload/metadaten.mjs";
import { sha256 } from "../server/lib/intelligence/upload/scan.mjs";
import { erzeugeScanAttrappe } from "../server/lib/intelligence/upload/scan-attrappe.mjs";
import { erzeugeSpeicherAttrappe } from "../server/lib/intelligence/quarantaene/speicher.mjs";
import { uebergangErlaubt } from "../server/lib/intelligence/quarantaene/zustand.mjs";
import {
  MIME_XLSX,
  PRUEFART_LOKAL_STRUKTUR,
  SIDECAR_CODES,
  SIDECAR_KONFIG_ENV,
  erzeugeFailClosedSidecarScannerAdapter,
  erzeugeLokalenMalwarePruefer,
  erzeugeSidecarAdapterHook,
  pruefeLokaleDokumentSicherheit,
} from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import * as RR from "../server/lib/regelregister.mjs";
import * as RRA from "../server/lib/regelregister-ablage.mjs";
import * as LR from "../server/lib/loeschregeln.mjs";
import * as ANKER_TOOL from "../werkzeug/regelregister-anker.mjs";

const WIRT = "127.0.0.1:3000";
const FESTE_ZEIT_MS = Date.parse("2026-12-31T10:00:00.000Z");
const HEUTE = "2026-12-31";
const TAG2 = "2027-01-02";
const AB1 = "2027-02-15";
const AB2 = "2027-03-20";
const PFEFFER = "synthetischer-test-pfeffer-w32-t5-0123456789";
const FALSCH_PFEFFER = "anderer-synthetischer-pfeffer-w32-t5-9876543210";
const RECHT_SYNTH = {
  quelle: "Synthetische Test-Prüfstelle (kein echtes Gesetz)",
  fundstelle: "Testvermerk W32-T5 Nr. 0",
  fassung: "synth-1",
  geprueftAm: "2026-12-30",
};
const GEHEIM_BEGRUENDUNG = "Vertrauliche synthetische Testbegründung W32-T5 Alpha.";

const pdf = (extra = "") => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n${extra}\n%%EOF\n`, "latin1");
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_SIG = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);

function gueltigesPng() {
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
  return Buffer.concat([PNG_SIG, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}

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

function kanonisch(x) {
  if (x === undefined) return "null";
  if (x === null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(kanonisch).join(",")}]`;
  return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${kanonisch(x[k])}`).join(",")}}`;
}

const shaJson = (x) => createHash("sha256").update(typeof x === "string" ? x : kanonisch(x)).digest("hex");

function memStore() {
  const daten = new Map();
  return {
    daten,
    async get(k) { return daten.has(k) ? structuredClone(daten.get(k)) : null; },
    async setJSON(k, v) { daten.set(k, structuredClone(v)); },
    async delete(k) { daten.delete(k); },
    async list({ prefix = "" } = {}) {
      return { blobs: [...daten.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
    },
  };
}

function baueRegisterZweiFassungen() {
  const raeume = [{
    raum: "raum-synth-w32",
    mandanten: [{
      id: "m-synth-1",
      name: "Testbetrieb",
      personen: [{ id: "p1", vorname: "Test", nachname: "Person", austritt: "2020-01-31" }],
      uebergaben: [{ id: "u1", datum: "2020-02-01", text: "synth" }],
      aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
    }],
  }];
  const a1 = RR.antragPruefen({
    name: "uebergaben",
    status: "bestaetigt",
    monate: null,
    begruendung: GEHEIM_BEGRUENDUNG,
    rechtsgrundlage: RECHT_SYNTH,
    gueltigAb: AB1,
  }, { register: RR.registerLeer(), regeln: LR.LOESCHREGELN, heute: HEUTE }).antrag;
  const v1 = RR.auswirkungsvorschau(raeume, a1, { regeln: LR.LOESCHREGELN, heute: HEUTE });
  const r1 = RR.aenderungAnwenden(RR.registerLeer(), a1, v1, {
    regeln: LR.LOESCHREGELN,
    heute: HEUTE,
    durch: "betreiber-w32t5",
  }).register;

  const a2 = RR.antragPruefen({
    name: "uebergaben",
    status: "vorlaeufig",
    monate: null,
    begruendung: "Synthetische Rückstufung W32-T5 für Prüflauf Zwei.",
    rechtsgrundlage: null,
    gueltigAb: AB2,
  }, { register: r1, regeln: LR.LOESCHREGELN, heute: TAG2 }).antrag;
  const v2 = RR.auswirkungsvorschau(raeume, a2, { regeln: LR.LOESCHREGELN, heute: TAG2 });
  const r2 = RR.aenderungAnwenden(r1, a2, v2, {
    regeln: LR.LOESCHREGELN,
    heute: TAG2,
    durch: "betreiber-w32t5",
  }).register;
  return { r1, r2, raeume };
}

describe("W32-T5 (1): Polyglots, spoofed Magic-Bytes & PDF-Aktivinhalt", () => {
  it("weist gefälschte MIME-Typen, Vorlauf-Bytes, eingebettete ZIPs und Skript-/NUL-Polyglots ab", () => {
    const sauberPdf = pdf();
    const sauberPng = gueltigesPng();
    const sauberJpeg = Buffer.concat([JPEG_SIG, Buffer.from([0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01])]);

    expect(dateiPruefen({ mime: "image/png", bytes: sauberPdf })).toEqual({ ok: false, code: "UPLOAD_TYP" });
    expect(dateiPruefen({ mime: "application/pdf", bytes: sauberPng })).toEqual({ ok: false, code: "UPLOAD_TYP" });
    expect(dateiPruefen({ mime: "image/jpeg", bytes: sauberPng })).toEqual({ ok: false, code: "UPLOAD_TYP" });
    expect(dateiPruefen({ mime: "application/pdf", bytes: Buffer.concat([Buffer.from(" \n"), sauberPdf]) }).code).toBe("UPLOAD_TYP");
    expect(dateiPruefen({ mime: "application/pdf", bytes: sauberPdf, name: "evil.pdf" }).code).toBe("UPLOAD_EINGABE");

    const zipAnhang = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x50, 0x4b, 0x05, 0x06, 0x00, 0x00]);
    expect(dateiPruefen({ mime: "application/pdf", bytes: Buffer.concat([sauberPdf, zipAnhang]) }).code).toBe("UPLOAD_TYP");
    expect(dateiPruefen({ mime: "image/png", bytes: Buffer.concat([sauberPng, zipAnhang]) }).code).toBe("UPLOAD_TYP");
    expect(dateiPruefen({ mime: "image/jpeg", bytes: Buffer.concat([sauberJpeg, zipAnhang]) }).code).toBe("UPLOAD_TYP");

    for (const payload of [
      "<svg onload=alert(1)>",
      "<SCRIPT>alert(1)</SCRIPT>",
      "<?php system('id');",
      "<!ENTITY x SYSTEM 'file:///etc/passwd'>",
      "vbscript:msgbox(1)",
      "#!/bin/sh\nid",
      "<\0s\0c\0r\0i\0p\0t\0>",
    ]) {
      expect(dateiPruefen({ mime: "application/pdf", bytes: pdf(`% ${payload}`) }).code, payload).toBe("UPLOAD_AKTIV");
      expect(pruefeLokaleDokumentSicherheit({ mime: "application/pdf", bytes: pdf(`% ${payload}`) }).code, payload).toBe("UPLOAD_AKTIV");
    }

    const badVerPdf = Buffer.from("%PDF-9.9\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n", "latin1");
    expect(pruefeLokaleDokumentSicherheit({ mime: "application/pdf", bytes: badVerPdf })).toMatchObject({
      ok: false,
      code: "UPLOAD_TYP",
      befundCodes: ["PDF_VERSION_UNGUELTIG"],
    });
  });

  it("blockiert aktive PDF-Aktionen und #xx-Hex-Maskierung in beiden Prüfschichten", () => {
    for (const muster of [
      "/JavaScript (app.alert(1))",
      "/J#61vaScript (x)",
      "/#4a#53 (x)",
      "/Open#41ction 2 0 R",
      "/Launch /Win",
      "/EmbeddedFiles <<>>",
      "/RichMedia <<>>",
      "/XFA 3 0 R",
      "/SubmitForm <<>>",
      "/GoTo3DView <<>>",
      "/ResetForm",
      "/Filespec",
    ]) {
      expect(dateiPruefen({ mime: "application/pdf", bytes: pdf(muster) }).code, muster).toBe("UPLOAD_AKTIV");
      expect(pruefeLokaleDokumentSicherheit({ mime: "application/pdf", bytes: pdf(muster) }).code, muster).toBe("UPLOAD_AKTIV");
    }
  });

  it("schließt pdfSeitenOk-Bypass über ungeschlossene '(' / '<' in Streams oder Dictionaries", () => {
    const streamParen = Buffer.from(
      "%PDF-1.4\n1 0 obj << /Length 1 >> stream\n(\nendstream\nendobj\n2 0 obj << /Type /Pages /Count 99999 >> endobj\n%%EOF\n",
      "latin1",
    );
    const streamHex = Buffer.from(
      "%PDF-1.4\n1 0 obj << /Length 1 >> stream\n<\nendstream\nendobj\n2 0 obj << /Type /Pages /Count 99999 >> endobj\n%%EOF\n",
      "latin1",
    );
    const dictParen = Buffer.from(
      "%PDF-1.4\n1 0 obj << /Title (unclosed\nendobj\n2 0 obj << /Type /Pages /Count 99999 >> endobj\n%%EOF\n",
      "latin1",
    );
    const streamHidesPages = Buffer.from(
      "%PDF-1.4\n1 0 obj << /Length 2 >> stream\n(x\nendstream\nendobj\n"
      + "2 0 obj << /Type /Page >> endobj\n".repeat(55)
      + "%%EOF\n",
      "latin1",
    );
    const unclosedStream = Buffer.from(
      "%PDF-1.4\n1 0 obj << /Length 5 >> stream\nhello\n%%EOF\n",
      "latin1",
    );
    const validStreamWithBinaryParen = Buffer.from(
      "%PDF-1.4\n1 0 obj << /Type /Pages /Count 1 >> endobj\n2 0 obj << /Length 3 >> stream\n(<)\nendstream\nendobj\n%%EOF\n",
      "latin1",
    );

    for (const [name, buf] of [
      ["streamParen", streamParen],
      ["streamHex", streamHex],
      ["dictParen", dictParen],
      ["streamHidesPages", streamHidesPages],
      ["unclosedStream", unclosedStream],
    ]) {
      expect(dateiPruefen({ mime: "application/pdf", bytes: buf }), `grenzen:${name}`).toEqual({ ok: false, code: "UPLOAD_SEITEN" });
      expect(pruefeLokaleDokumentSicherheit({ mime: "application/pdf", bytes: buf }), `struktur:${name}`).toMatchObject({
        ok: false,
        code: "UPLOAD_SEITEN",
      });
    }

    expect(dateiPruefen({ mime: "application/pdf", bytes: validStreamWithBinaryParen }).ok).toBe(true);
    expect(pruefeLokaleDokumentSicherheit({ mime: "application/pdf", bytes: validStreamWithBinaryParen }).ok).toBe(true);
  });
});

describe("W32-T5 (2): Übergroße Dateien, Quarantäne, Scanner-Ausfall & Sidecar-Hashbindung", () => {
  it("weist leere und übergroße Dateien sowie XLSX-Kompressionsbomben fail-closed ab", async () => {
    expect(dateiPruefen({ mime: "application/pdf", bytes: Buffer.alloc(0) }).code).toBe("UPLOAD_GROESSE");
    const exaktMax = Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(UPLOAD_GRENZEN.bytesMax - 5, 0x20)]);
    expect(dateiPruefen({ mime: "application/pdf", bytes: exaktMax }).ok).toBe(true);
    const zuGross = Buffer.concat([exaktMax, Buffer.from(" ")]);
    expect(dateiPruefen({ mime: "application/pdf", bytes: zuGross }).code).toBe("UPLOAD_GROESSE");
    expect(pruefeLokaleDokumentSicherheit({ mime: "application/pdf", bytes: zuGross }).code).toBe("UPLOAD_GROESSE");

    const lok = erzeugeLokalenMalwarePruefer({ bytesMax: 64 });
    const lokGross = await lok.pruefe(Buffer.alloc(65, 0x41), { mime: "application/pdf" });
    expect(lokGross).toMatchObject({
      urteil: "befall",
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      befundCodes: ["GROESSE_UNGUELTIG"],
    });

    const bombe = baueZipMitManipulation([
      ["[Content_Types].xml", Buffer.alloc(5000, 0x41), { kompLen: 20, unkompLen: 5000 }],
      ["xl/workbook.xml", "<workbook/>"],
    ]);
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_XLSX, bytes: bombe })).toMatchObject({
      ok: false,
      code: "UPLOAD_GROESSE",
    });
  });

  it("hält Quarantäne fail-closed bei fehlendem/ausgefallenem Scanner und Inhaltsänderung", async () => {
    const std = erzeugeStandardMalwareScannerAdapter();
    expect(istMalwareScannerBereit(std)).toBe(false);
    expect(std.pruefe).toBeNull();
    expect(uebergangErlaubt("neu", "freigegeben", "freigabe")).toBe(false);
    expect(uebergangErlaubt("verworfen", "neu", "scan_sauber")).toBe(false);

    const speicher = erzeugeSpeicherAttrappe();
    const sitz = { bestand: "r-t5", betrieb: 1, person: "p-t5", rolle: "leitung" };
    const dienst = erzeugeUploadDienst({
      schalter: () => true,
      speicher,
      scanner: std,
      audit: () => {},
    });
    const hoch = await dienst.hochladen(sitz, { mime: "application/pdf", bytes: pdf() });
    for (let i = 0; i < UPLOAD_GRENZEN.scanVersucheMax - 1; i += 1) {
      expect((await dienst.pruefen(sitz, hoch.id)).zustand).toBe("neu");
    }
    expect(await dienst.pruefen(sitz, hoch.id)).toMatchObject({ zustand: "verworfen", grund: "scan_unmoeglich" });

    // Inhaltsmanipulation zwischen Scan und Freigabe verwirft und nullt Bytes
    const sp2 = erzeugeSpeicherAttrappe();
    const dienst2 = erzeugeUploadDienst({
      schalter: () => true,
      speicher: sp2,
      scanner: erzeugeScanAttrappe("sauber"),
      audit: () => {},
    });
    const up2 = await dienst2.hochladen(sitz, { mime: "application/pdf", bytes: pdf() });
    expect((await dienst2.pruefen(sitz, up2.id)).zustand).toBe("geprueft");
    const key = sp2.schluessel("f7b:")[0];
    const roh = sp2.roh(key);
    roh.bytes = pdf("manipuliert");
    await expect(dienst2.freigeben(sitz, up2.id)).rejects.toMatchObject({ code: "UPLOAD_ZUSTAND" });
    expect(sp2.roh(key)).toMatchObject({ zustand: "verworfen", grund: "inhalt_veraendert", bytes: null });

    // Sidecar ohne konfigurierten Scanner im strengen Fail-Closed-Modus
    const hookFail = erzeugeSidecarAdapterHook({ env: {}, failClosedOhneScanner: true });
    expect(await hookFail.pruefeDokument({ mime: "application/pdf", bytes: pdf() })).toMatchObject({
      urteil: "fehler",
      code: "SCANNER_NICHT_KONFIGURIERT",
      clamavAktiv: false,
      rueckfall: false,
      sidecarCode: SIDECAR_CODES.NICHT_KONFIGURIERT,
    });
    const fcUnkonfig = erzeugeFailClosedSidecarScannerAdapter({ env: {} });
    expect(istMalwareScannerBereit(fcUnkonfig)).toBe(false);
    expect(fcUnkonfig.pruefe).toBeNull();
  });

  it("weist abweichenden sha256 aus clamavPruefer fail-closed ab und akzeptiert passenden oder fehlenden Hash", async () => {
    const sauberPdf = pdf();
    const richtigHash = sha256(sauberPdf);
    const falschHash = "0".repeat(64);

    // Abweichender Hash -> fail-closed in beiden Sidecar-Verträgen
    const hookFalsch = erzeugeSidecarAdapterHook({
      konfig: { clamavHost: "127.0.0.1", clamavPort: 3310 },
      clamavPruefer: async () => ({ urteil: "sauber", sha256: falschHash }),
    });
    const ergFalsch = await hookFalsch.pruefeDokument({ mime: "application/pdf", bytes: sauberPdf });
    expect(ergFalsch).toMatchObject({
      urteil: "fehler",
      code: "SCAN_HASH_ABWEICHUNG",
      clamavAktiv: false,
      sidecarVerwendet: false,
      rueckfall: false,
    });

    const fcFalsch = erzeugeFailClosedSidecarScannerAdapter({
      konfig: { clamavHost: "127.0.0.1", clamavPort: 3310 },
      clamavPruefer: async () => ({ urteil: "sauber", sha256: falschHash }),
    });
    await expect(fcFalsch.pruefe(sauberPdf, { mime: "application/pdf" })).rejects.toThrow("SCAN_HASH_ABWEICHUNG");

    // Auch befall + falscher Hash -> SCAN_HASH_ABWEICHUNG (wie scan.mjs)
    const hookBefallFalsch = erzeugeSidecarAdapterHook({
      konfig: { clamavHost: "127.0.0.1", clamavPort: 3310 },
      clamavPruefer: async () => ({ urteil: "befall", sha256: falschHash }),
    });
    expect(await hookBefallFalsch.pruefeDokument({ mime: "application/pdf", bytes: sauberPdf })).toMatchObject({
      urteil: "fehler",
      code: "SCAN_HASH_ABWEICHUNG",
      clamavAktiv: false,
    });

    // Passender Hash und hash-freies TCP-zINSTREAM-Format bleiben sauber
    const hookOkHash = erzeugeSidecarAdapterHook({
      konfig: { clamavHost: "127.0.0.1", clamavPort: 3310 },
      clamavPruefer: async () => ({ urteil: "sauber", sha256: richtigHash }),
    });
    expect(await hookOkHash.pruefeDokument({ mime: "application/pdf", bytes: sauberPdf })).toMatchObject({
      urteil: "sauber",
      sha256: richtigHash,
      clamavAktiv: true,
      sidecarVerwendet: true,
    });

    const hookOhneHash = erzeugeSidecarAdapterHook({
      konfig: { clamavHost: "127.0.0.1", clamavPort: 3310 },
      clamavPruefer: async () => ({ urteil: "sauber" }),
    });
    expect(await hookOhneHash.pruefeDokument({ mime: "application/pdf", bytes: sauberPdf })).toMatchObject({
      urteil: "sauber",
      sha256: richtigHash,
      clamavAktiv: true,
    });

    const kaputt = erzeugeMalwareScannerAdapter({ scanFn: async () => ({ urteil: "sauber", sha256: falschHash }) });
    await expect(kaputt.pruefe(sauberPdf)).rejects.toThrow("SCAN_HASH_ABWEICHUNG");
  });
});

describe("W32-T5 (3): HTTP-Verdrahtung altplan-upload.mjs (Z. 482-488 fail-closed)", () => {
  let wurzel;
  let laden;
  let schutz;
  let grenzeAlt;
  let uploadMod;
  let ltToken;

  const envBackup = {};
  const ENV_KEYS = [
    "CENTRIC_DATEN",
    "CENTRIC_ABLAGE",
    "CENTRIC_PFEFFER",
    "CENTRIC_ALTPLAN_UPLOAD_LOKAL",
    "CENTRIC_DOK_FAIL_CLOSED_SCANNER",
    "CENTRIC_DOK_ERZWINGE_DSFA",
    "CENTRIC_DOK_DSFA_FREIGABE",
    SIDECAR_KONFIG_ENV.clamavHost,
    SIDECAR_KONFIG_ENV.clamavPort,
  ];

  const anfrage = async (handler, pfad, { methode = "GET", token = "", contentType = "", body, headers = {} } = {}) => {
    const kopf = { host: WIRT, origin: `http://${WIRT}`, ...headers };
    if (token) kopf.authorization = `Bearer ${token}`;
    if (contentType) kopf["content-type"] = contentType;
    const res = await handler(new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: kopf,
      body: methode !== "GET" && methode !== "HEAD" ? body : undefined,
    }), {});
    const text = await res.text();
    let daten = {};
    try { daten = JSON.parse(text); } catch { /* leer */ }
    return { http: res.status, daten };
  };

  beforeAll(async () => {
    for (const k of ENV_KEYS) envBackup[k] = process.env[k];
    for (const k of ENV_KEYS) delete process.env[k];
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w32-t5-http-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = PFEFFER;
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    schutz = await import("../server/lib/schutz.mjs");
    grenzeAlt = { ...schutz.GRENZEN.altplanupload };
    schutz.GRENZEN.altplanupload = { ...grenzeAlt, versuche: 100000 };
    const daten = (await import("../server/funktionen/daten.mjs")).default;
    uploadMod = await import("../server/funktionen/altplan-upload.mjs");
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    const B = await import("../server/lib/bestand.mjs");

    await B.bestandSchreiben(laden(), "w32t5", {
      version: 9,
      mandanten: [{
        id: "m-t5",
        name: "Testbetrieb W32T5",
        einheiten: [{ id: "e1" }],
        dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00" }],
        personen: [{
          id: "lt",
          vorname: "Test",
          nachname: "Leitung",
          rolle: "leitung",
          personalnummer: "9001",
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

    await kontoSchreiben(laden(), ablageSchluessel("WT5A-LLLL-0001"), {
      name: "Testleitung W32T5",
      bestand: "w32t5",
      rolle: "leitung",
      person: "lt",
      betrieb: 0,
      mandantId: "m-t5",
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const login = await anfrage(daten, "/api/anmelden", {
      methode: "POST",
      contentType: "application/json",
      body: JSON.stringify({ zugangscode: "WT5A-LLLL-0001" }),
    });
    expect(login.http).toBe(200);
    ltToken = login.daten.token;
  }, 60000);

  afterEach(() => {
    delete process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL;
    delete process.env.CENTRIC_DOK_FAIL_CLOSED_SCANNER;
    delete process.env.CENTRIC_DOK_ERZWINGE_DSFA;
    delete process.env.CENTRIC_DOK_DSFA_FREIGABE;
    delete process.env[SIDECAR_KONFIG_ENV.clamavHost];
    delete process.env[SIDECAR_KONFIG_ENV.clamavPort];
  });

  afterAll(async () => {
    if (schutz && grenzeAlt) schutz.GRENZEN.altplanupload = grenzeAlt;
    for (const k of ENV_KEYS) {
      if (envBackup[k] === undefined) delete process.env[k];
      else process.env[k] = envBackup[k];
    }
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("lässt ALTPLAN_UPLOAD_AN=false sowie ocrAdapter/lokalAdapter dsfaFreigabe=false und verwirft bei 503/413", async () => {
    expect(uploadMod.ALTPLAN_UPLOAD_AN).toBe(false);

    // Auch bei CENTRIC_DOK_DSFA_FREIGABE="true" bleiben ocrAdapter/lokalAdapter (Z. 482-488) fail-closed
    process.env.CENTRIC_DOK_DSFA_FREIGABE = "true";
    process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL = "true";
    process.env.CENTRIC_DOK_FAIL_CLOSED_SCANNER = "true";
    const sp = erzeugeSpeicherAttrappe();
    const handler = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      speicher: sp,
      werkzeugProbe: null,
      audit: () => {},
      jetzt: () => FESTE_ZEIT_MS,
    });

    const st = await anfrage(handler, "/api/altplan-upload/status", { token: ltToken });
    expect(st.http).toBe(200);
    expect(st.daten.ocrGates.dsfaE26).toBe(false);
    expect(st.daten.lokaleVerarbeitung.gates.dsfaFreigabe).toBe(false);
    expect(st.daten.lokaleVerarbeitung.gates.netzwerkIsoliert).toBe(false);
    expect(st.daten.uploadBereit).toBe(false);

    const ohneScanner = await anfrage(handler, "/api/altplan-upload", {
      methode: "POST",
      token: ltToken,
      contentType: "application/pdf",
      body: pdf(),
    });
    expect(ohneScanner.http).toBe(503);
    expect(ohneScanner.daten.zustand).toBe("verworfen");
    const keys = sp.schluessel("f7b:");
    expect(keys).toHaveLength(1);
    expect(sp.roh(keys[0]).bytes).toBeNull();

    const zuGross = await anfrage(handler, "/api/altplan-upload", {
      methode: "POST",
      token: ltToken,
      contentType: "application/pdf",
      headers: { "content-length": String(UPLOAD_GRENZEN.bytesMax + 1) },
      body: pdf(),
    });
    expect(zuGross.http).toBe(413);
    expect(zuGross.daten.code).toBe("UPLOAD_GROESSE");
  });
});

describe("W32-T5 (4): regelregister & regelregister-anker.mjs Fail-Closed (ID 72)", () => {
  const dirs = [];
  const tempVerz = async (name) => {
    const d = await mkdtemp(path.join(tmpdir(), `centric-w32-t5-${name}-`));
    dirs.push(d);
    return d;
  };

  afterEach(async () => {
    while (dirs.length > 0) await rm(dirs.pop(), { recursive: true, force: true });
  });

  it("hält Schutzkonstanten false und lehnt ungültige Anträge/manipulierte Register ab", () => {
    expect(RR.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(RR.REGELREGISTER_WIRKSAM).toBe(false);

    const base = { register: RR.registerLeer(), regeln: LR.LOESCHREGELN, heute: HEUTE };
    expect(RR.antragPruefen({ name: "unbekannt", status: "vorlaeufig", begruendung: GEHEIM_BEGRUENDUNG, gueltigAb: AB1 }, base).code).toBe("REGEL");
    expect(RR.antragPruefen({ name: "uebergaben", status: "bestaetigt", begruendung: GEHEIM_BEGRUENDUNG, rechtsgrundlage: null, gueltigAb: AB1 }, base).code).toBe("RECHTSGRUNDLAGE");
    expect(RR.antragPruefen({ name: "uebergaben", status: "vorlaeufig", begruendung: "zu kurz", gueltigAb: AB1 }, base).code).toBe("BEGRUENDUNG");
    expect(RR.antragPruefen({ name: "uebergaben", status: "bestaetigt", begruendung: GEHEIM_BEGRUENDUNG, rechtsgrundlage: { ...RECHT_SYNTH, geprueftAm: "2027-01-01" }, gueltigAb: AB1 }, base).code).toBe("RECHTSGRUNDLAGE");
    expect(RR.antragPruefen({ name: "uebergaben", status: "bestaetigt", begruendung: GEHEIM_BEGRUENDUNG, rechtsgrundlage: RECHT_SYNTH, gueltigAb: "2027-01-10" }, base).code).toBe("KARENZ");
    expect(RR.antragPruefen({ name: "plandaten", status: "bestaetigt", monate: 12, begruendung: GEHEIM_BEGRUENDUNG, rechtsgrundlage: RECHT_SYNTH, gueltigAb: AB1 }, base).code).toBe("FRIST");

    const { r1 } = baueRegisterZweiFassungen();
    expect(RR.registerPruefen(r1)).toEqual({ ok: true });

    const manipFreigabe = structuredClone(r1);
    manipFreigabe.regeln.uebergaben.versionen[0].loeschwirkung.freigegeben = true;
    expect(RR.registerPruefen(manipFreigabe).ok).toBe(false);

    const manipHash = structuredClone(r1);
    manipHash.historie[0].hash = "a".repeat(64);
    expect(RR.registerPruefen(manipHash).ok).toBe(false);
  });

  it("wirksameRegeln weist unverankerte Folgefassung (veralteten Anker) fail-closed ab", () => {
    const { r1, r2 } = baueRegisterZweiFassungen();
    const anker1 = RR.registerAnkerErzeugen(r1, { pfeffer: PFEFFER, am: "2026-12-31T08:00:00Z" });
    const anker2 = RR.registerAnkerErzeugen(r2, { alt: anker1, pfeffer: PFEFFER, am: "2027-01-02T08:00:00Z" });

    // r2 hat 2 Einträge, anker1 deckt nur Eintrag 1 ab -> darf nicht wirken
    expect(() => RR.wirksameRegeln(LR.LOESCHREGELN, r2, AB2, {
      wirksam: true,
      anker: anker1,
      pfeffer: PFEFFER,
    })).toThrow(RR.RegelregisterAnkerFehler);

    // Mit passendem anker2 wirkt die geprüfte Kette
    const aktiv = RR.wirksameRegeln(LR.LOESCHREGELN, r2, AB2, {
      wirksam: true,
      anker: anker2,
      pfeffer: PFEFFER,
    });
    expect(LR.loeschtRegel(aktiv, "uebergaben", AB2)).toBe(false);
  });

  it("erkennt manipulierten Anker-Hash, gefälschten wurzelHash, lockere Rechte & Symlinks", async () => {
    const zustand = await tempVerz("z");
    const ziel = await tempVerz("ziel");
    const zSym = await tempVerz("sym");
    const store = memStore();
    const { r1, r2 } = baueRegisterZweiFassungen();

    await RRA.registerSchreiben(store, r2, { zustandVerz: zustand, pfeffer: PFEFFER, am: "2027-01-02T09:00:00Z" });
    const exp = await ANKER_TOOL.ankerTipExportieren({
      zustandVerz: zustand,
      zielVerz: ziel,
      store,
      pfeffer: PFEFFER,
      am: "2027-01-02T09:05:00Z",
    });
    expect(exp.ok).toBe(true);

    // Kein Geheimnis, Pfeffer oder Begründungstext im Export
    const tipText = await readFile(path.join(ziel, ANKER_TOOL.TIP_DATEI), "utf8");
    const verlaufText = await readFile(path.join(ziel, ANKER_TOOL.VERLAUF_DATEI), "utf8");
    for (const verboten of [PFEFFER, GEHEIM_BEGRUENDUNG, "raum-synth-w32"]) {
      expect(tipText).not.toContain(verboten);
      expect(verlaufText).not.toContain(verboten);
    }

    // Falscher Pfeffer und Rollback werden abgewiesen
    expect((await ANKER_TOOL.ankerTipPruefen({ zielVerz: ziel, zustandVerz: zustand, pfeffer: FALSCH_PFEFFER })).exitCode)
      .toBe(ANKER_TOOL.AUSGANG.PRUEF_FEHLER);
    expect((await RRA.registerLesen(store, { zustandVerz: zustand, pfeffer: FALSCH_PFEFFER })).ok).toBe(false);
    await store.setJSON(RRA.REGISTER_SCHLUESSEL, r1);
    expect((await RRA.registerLesen(store, { zustandVerz: zustand, pfeffer: PFEFFER })).ok).toBe(false);
    await store.setJSON(RRA.REGISTER_SCHLUESSEL, r2);

    // Gefälschter wurzelHash mit neu berechnetem tipHash wird abgewiesen
    const origZeile = JSON.parse(verlaufText.trim());
    const forged = { ...origZeile, wurzelHash: "a".repeat(64) };
    delete forged.tipHash;
    forged.tipHash = shaJson(forged);
    await writeFile(path.join(ziel, ANKER_TOOL.VERLAUF_DATEI), `${JSON.stringify(forged)}\n`, { mode: 0o600 });
    await writeFile(path.join(ziel, ANKER_TOOL.TIP_DATEI), `${JSON.stringify(forged, null, 2)}\n`, { mode: 0o600 });
    const badRoot = await ANKER_TOOL.ankerTipPruefen({ zielVerz: ziel, zustandVerz: zustand, pfeffer: PFEFFER });
    expect(badRoot.ok).toBe(false);
    expect(badRoot.exitCode).toBe(ANKER_TOOL.AUSGANG.ABWEICHUNG);

    // anzahl === 1 mit wurzelHash !== kopfHash wird bereits bei der reinen Verlaufprüfung abgewiesen
    const forged1 = {
      ...origZeile,
      anzahl: 1,
      wurzelHash: "b".repeat(64),
      kopfHash: "c".repeat(64),
      kettenPruefsumme: shaJson(["c".repeat(64)]),
    };
    delete forged1.tipHash;
    forged1.tipHash = shaJson(forged1);
    const ziel1 = await tempVerz("ziel1");
    await writeFile(path.join(ziel1, ANKER_TOOL.VERLAUF_DATEI), `${JSON.stringify(forged1)}\n`, { mode: 0o600 });
    await writeFile(path.join(ziel1, ANKER_TOOL.TIP_DATEI), `${JSON.stringify(forged1, null, 2)}\n`, { mode: 0o600 });
    expect((await ANKER_TOOL.ankerTipPruefen({ zielVerz: ziel1, ohneSchluessel: true })).exitCode)
      .toBe(ANKER_TOOL.AUSGANG.PRUEF_FEHLER);

    // Lockere Dateirechte (0644) und Symlink auf Ankerdatei werden abgewiesen
    const ankerPfad = path.join(zustand, RR.REGISTER_ANKER_DATEI);
    await chmod(ankerPfad, 0o644);
    expect((await ANKER_TOOL.ankerTipPruefen({ zielVerz: ziel, zustandVerz: zustand, pfeffer: PFEFFER })).exitCode)
      .toBe(ANKER_TOOL.AUSGANG.PRUEF_FEHLER);
    await chmod(ankerPfad, 0o600);
    await symlink(ankerPfad, path.join(zSym, RR.REGISTER_ANKER_DATEI));
    expect((await ANKER_TOOL.ankerTipPruefen({ zielVerz: ziel, zustandVerz: zSym, pfeffer: PFEFFER })).exitCode)
      .toBe(ANKER_TOOL.AUSGANG.PRUEF_FEHLER);
  });
});
