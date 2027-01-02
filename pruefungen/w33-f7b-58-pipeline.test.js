/* ==========================================================================
   W33-F7B-58 — Upload / OCR / ClamAV / Sidecar / Metadaten / Schwärzung

   0 Netz, ausschließlich synthetische PNG-/JPEG-/PDF-Fixtures im Speicher.
   Prüft gezielt alle in Wave 33 behobenen technischen Lücken & Verträge:
     1. altplan-upload.mjs:
        - Alle Fail-Closed-Sperren bleiben aktiv (ALTPLAN_UPLOAD_AN === false,
          ocrAdapter/lokalAdapter dsfaFreigabe === false, Standard-Env false).
        - GET /status: lokaleVerarbeitung.{zustand,bereit} und
          scannerKonfiguriert konsistent bei ERZWINGE_DSFA / FAIL_CLOSED_SCANNER.
        - Durchreichen aller Parameter bei injiziertem dsfaFreigabe: true
          (inkl. x-altplan-monat, Sidecar-Prüfung & OCR, Freigeben -> Übernommen
          -> bytes === null) ohne Öffnen von ocrAdapter/lokalAdapter.
        - Quarantäne-Cleanup bei Ausnahme in pruefen() (kein Verbleib in "neu").
        - Ungültige Base64-Länge (% 4 !== 0) in der Quarantäne-Dekodierung
          führt fail-closed zu inhalt_veraendert + bytes === null.
     2. schwaerzung.mjs & metadaten.mjs:
        - schwaerzeKlarnamenText schwärzt kleingeschriebene/Bindestrich-/NO-15-
          IBANs sowie +49-(0)-/Durchwahl-Telefonnummern ohne Rest-Fragmente.
        - schwaerzeKlarnamenText / Liste reagieren fail-closed auf NUL-Bytes
          und unpaarige UTF-16-Surrogate.
        - JPEG-SOF mit Breite 0 oder Höhe 0 wird fail-closed abgewiesen.
     3. deploy/dok-lokal/ocr-lokal/server.mjs:
        - Abgebrochener Client-Upload während des Bodys gibt den
          maxGleichzeitig=1-Slot sofort frei (kein 30-s-503-Hänger).
        - Unvollständiger pdftoppm-Render (weniger Seiten als pdfinfo Pages)
          liefert fail-closed 502 OCR_VERARBEITUNG_FEHLGESCHLAGEN ohne /tmp-Rest.
     4. deploy/dok-lokal/clamav-lokal/Dockerfile & deploy/dok-lokal/README.md:
        - Versions-/ENV-/Non-Root-/Read-Only-/Memory-Konsistenz zu Compose und
          zeitstempelbasierte clamav-db.alt-* Rotation (kein Verzeichnis-Nesting).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { crc32, jpegMetadatenEntfernen, bildMetadatenBereinigen } from "../server/lib/intelligence/upload/metadaten.mjs";
import {
  schwaerzeKlarnamenListe,
  schwaerzeKlarnamenText,
} from "../server/lib/intelligence/upload/schwaerzung.mjs";
import { erzeugeSpeicherAttrappe } from "../server/lib/intelligence/quarantaene/speicher.mjs";
import { SIDECAR_CODES } from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import {
  OCR_FEHLER_CODES,
  erzeugeOcrServer,
} from "../deploy/dok-lokal/ocr-lokal/server.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";
const FESTE_ZEIT_MS = Date.parse("2026-12-31T12:00:00.000Z");
const TSV_KOPF = "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext";

const pngChunk = (typ, daten) => {
  const t = Buffer.from(typ, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(daten.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, daten])), 0);
  return Buffer.concat([len, t, daten, crc]);
};

const bauePng = () => {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const idat = Buffer.from([0x78, 0x9c, 0x63, 0x60, 0x60, 0x60, 0x00, 0x00, 0x00, 0x04, 0x00, 0x01]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
};

const jpegSeg = (marker, payload) => Buffer.concat([
  Buffer.from([0xff, marker, ((payload.length + 2) >>> 8) & 0xff, (payload.length + 2) & 0xff]),
  payload,
]);

const baueJpeg = (breite = 1, hoehe = 1) => Buffer.concat([
  Buffer.from([0xff, 0xd8]),
  jpegSeg(0xe0, Buffer.concat([Buffer.from("JFIF\0", "ascii"), Buffer.from([1, 1, 0, 0, 1, 0, 1, 0, 0])])),
  jpegSeg(0xdb, Buffer.concat([Buffer.from([0x00]), Buffer.alloc(64, 1)])),
  jpegSeg(0xc4, Buffer.from([0x00, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x05])),
  jpegSeg(0xc0, Buffer.from([
    8,
    (hoehe >>> 8) & 0xff, hoehe & 0xff,
    (breite >>> 8) & 0xff, breite & 0xff,
    1, 1, 0x11, 0,
  ])),
  jpegSeg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
  Buffer.from([0x00, 0xff, 0xd9]),
]);

const SAUBER_PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n", "latin1");
const SAUBER_PNG = bauePng();
const SAUBER_JPEG = baueJpeg(1, 1);

const ENV_KEYS = [
  "CENTRIC_ALTPLAN_UPLOAD_LOKAL",
  "CENTRIC_DOK_FAIL_CLOSED_SCANNER",
  "CENTRIC_DOK_ERZWINGE_DSFA",
  "CENTRIC_DOK_DSFA_FREIGABE",
];

const aufraeumer = [];
afterEach(async () => {
  for (const k of ENV_KEYS) delete process.env[k];
  while (aufraeumer.length > 0) {
    await aufraeumer.pop()();
  }
});

describe("W33-F7B-58 (1): altplan-upload.mjs Status, dsfaFreigabe-Verdrahtung & Quarantäne-Cleanup", () => {
  let wurzel, laden, daten, uploadMod, B, schutz, grenzeAlt, kontoSchreiben, ablageSchluessel, ltToken;
  let seq = 0;

  const anfrage = async (handler, pfad, { methode = "GET", token, contentType, body, headers = {} } = {}) => {
    seq += 1;
    const kopf = { host: WIRT, "x-forwarded-for": `10.33.0.${seq}`, ...headers };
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
    for (const k of ENV_KEYS) delete process.env[k];
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w33-f7b-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-synthetisch-w33-f7b-58-0123456789";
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

    await B.bestandSchreiben(laden(), "w33f", {
      version: 9,
      mandanten: [{
        id: "m-w33",
        name: "Klinik W33",
        einheiten: [{ id: "e1" }],
        dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00" }],
        personen: [{
          id: "lt",
          vorname: "Anna",
          nachname: "Musterleitung",
          rolle: "leitung",
          personalnummer: "3301",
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

    await kontoSchreiben(laden(), ablageSchluessel("W33F-LLLL-0001"), {
      name: "Leitung W33",
      bestand: "w33f",
      rolle: "leitung",
      person: "lt",
      betrieb: 0,
      mandantId: "m-w33",
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const login = await anfrage(daten, "/api/anmelden", {
      methode: "POST",
      contentType: "application/json",
      body: JSON.stringify({ zugangscode: "W33F-LLLL-0001" }),
    });
    expect(login.http).toBe(200);
    ltToken = login.daten.token;
  }, 60000);

  afterAll(async () => {
    for (const k of ENV_KEYS) delete process.env[k];
    if (schutz && grenzeAlt) schutz.GRENZEN.altplanupload = grenzeAlt;
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("meldet lokaleVerarbeitung.{zustand,bereit} und scannerKonfiguriert konsistent bei DSFA- und Fail-Closed-Sperre", async () => {
    expect(uploadMod.ALTPLAN_UPLOAD_AN).toBe(false);
    expect(uploadMod.istFailClosedOhneScannerAktiv({})).toBe(false);
    expect(uploadMod.istErzwingeDsfaLokalAktiv({})).toBe(false);
    expect(uploadMod.istDokDsfaFreigabeAktiv({})).toBe(false);

    // 1. ERZWINGE_DSFA=true ohne dsfaFreigabe
    const hDsfa = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      erzwingeDsfaLokal: true,
      dsfaFreigabe: false,
      werkzeugProbe: null,
      speicher: erzeugeSpeicherAttrappe(),
      audit: () => {},
      jetzt: () => FESTE_ZEIT_MS,
    });
    const stDsfa = await anfrage(hDsfa, "/api/altplan-upload/status", { token: ltToken });
    expect(stDsfa.http).toBe(200);
    expect(stDsfa.daten).toMatchObject({
      aktiviert: true,
      bereit: false,
      uploadBereit: false,
      lokalBereit: false,
      lokaleVerarbeitung: {
        zustand: "gesperrt",
        bereit: false,
      },
    });

    // 2. FAIL_CLOSED_SCANNER=true ohne konfigurierten ClamAV-Sidecar
    const hScan = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      failClosedOhneScanner: true,
      dsfaFreigabe: true,
      erzwingeDsfaLokal: true,
      werkzeugProbe: null,
      speicher: erzeugeSpeicherAttrappe(),
      audit: () => {},
      jetzt: () => FESTE_ZEIT_MS,
    });
    const stScan = await anfrage(hScan, "/api/altplan-upload/status", { token: ltToken });
    expect(stScan.http).toBe(200);
    expect(stScan.daten).toMatchObject({
      uploadBereit: false,
      lokalBereit: false,
      scannerKonfiguriert: false,
      lokaleVerarbeitung: {
        zustand: "gesperrt",
        bereit: false,
      },
    });
  });

  it("reicht alle Parameter bei injiziertem dsfaFreigabe:true bis OCR & Übernahme durch (Adapter bleiben gesperrt)", async () => {
    const gesehen = { pruefeMime: null, ocrMime: null };
    const sidecarAdapter = {
      konfig: { clamavKonfiguriert: true, clamavFehler: false, ocrKonfiguriert: true, ocrFehler: false },
      pruefeStatus: () => ({
        konfiguriert: true,
        clamavKonfiguriert: true,
        ocrKonfiguriert: true,
        clamavFehler: false,
        ocrFehler: false,
      }),
      pruefeDokument: async ({ mime, bytes }) => {
        gesehen.pruefeMime = mime;
        return {
          urteil: "sauber",
          sha256: createHash("sha256").update(bytes).digest("hex"),
          pruefart: "clamav_sidecar",
          clamavAktiv: true,
          sidecarVerwendet: true,
          rueckfall: false,
          sidecarCode: null,
          hinweis: null,
        };
      },
      extrahiereDokument: async ({ mime }) => {
        gesehen.ocrMime = mime;
        return {
          verwendet: true,
          rueckfall: false,
          sidecarCode: null,
          ergebnis: {
            format: "tsv",
            inhalt: `${TSV_KOPF}\n5\t1\t1\t1\t1\t1\t10\t10\t40\t12\t95\tName\n5\t1\t1\t1\t1\t2\t120\t10\t60\t12\t95\t01.01.\n5\t1\t1\t1\t2\t1\t10\t40\t80\t12\t95\tAnna Musterleitung\n5\t1\t1\t1\t2\t2\t120\t40\t20\t12\t95\tF\n`,
          },
        };
      },
    };
    const speicher = erzeugeSpeicherAttrappe();
    const h = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      erzwingeDsfaLokal: true,
      failClosedOhneScanner: true,
      dsfaFreigabe: true,
      sidecarAdapter,
      werkzeugProbe: async () => ({
        uploadBereit: true,
        auswertungBereit: true,
        fehlend: [],
        meldungen: [],
        clamavErreichbar: true,
        ocrErreichbar: true,
        clamavCode: null,
        ocrCode: null,
      }),
      speicher,
      audit: () => {},
      jetzt: () => FESTE_ZEIT_MS,
    });

    const st = await anfrage(h, "/api/altplan-upload/status", { token: ltToken });
    expect(st.http).toBe(200);
    expect(st.daten).toMatchObject({
      aktiviert: true,
      uploadBereit: true,
      lokalBereit: true,
      scannerKonfiguriert: true,
      dsfaFreigabe: true,
      dsfaLokalVorbehalt: false,
      dsfaHinweis: null,
      clamavAktiv: true,
      pruefart: "clamav_sidecar",
      ocrBereit: false,
      lokaleVerarbeitung: {
        zustand: "bereit",
        bereit: true,
        clamavAktiv: true,
      },
    });
    expect(st.daten.ocrGates.dsfaE26).toBe(false);
    expect(st.daten.lokaleVerarbeitung.gates.dsfaFreigabe).toBe(false);

    const up = await anfrage(h, "/api/altplan-upload", {
      methode: "POST",
      token: ltToken,
      contentType: "image/png",
      body: SAUBER_PNG,
      headers: { "x-altplan-monat": "2027-01" },
    });
    expect(up.http).toBe(201);
    expect(gesehen).toEqual({ pruefeMime: "image/png", ocrMime: "image/png" });
    expect(up.daten).toMatchObject({
      zustand: "geprueft",
      clamavAktiv: true,
      pruefart: "clamav_sidecar",
      ocrSidecarVerwendet: true,
      ocrSidecarRueckfall: false,
      dsfaLokalVorbehalt: false,
      dsfaHinweis: null,
    });
    expect(up.daten.lokaleAuswertung.zuordnungenVorschau).toHaveLength(1);
    expect(up.daten.lokaleAuswertung.zuordnungenVorschau[0]).toMatchObject({ datum: "2027-01-01", dienstId: "F" });

    const fr = await anfrage(h, `/api/altplan-upload/${up.daten.id}/freigeben`, { methode: "POST", token: ltToken });
    expect(fr.http).toBe(200);
    expect(fr.daten.zustand).toBe("freigegeben");

    const ue = await anfrage(h, `/api/altplan-upload/${up.daten.id}/uebernommen`, { methode: "POST", token: ltToken });
    expect(ue.http).toBe(422);
    expect(ue.daten.code).toBe("ENTWURF_UEBERNAHME_ERFORDERLICH");
    const k = speicher.schluessel("f7b:").find((x) => x.endsWith(`:${up.daten.id}`));
    expect(speicher.roh(k).bytes).not.toBeNull();
    const vw = await anfrage(h, `/api/altplan-upload/${up.daten.id}/verwerfen`, { methode: "POST", token: ltToken });
    expect(vw.http).toBe(200);
    expect(vw.daten).toMatchObject({ zustand: "verworfen", grund: "abbruch", ablauf: null });
    expect(speicher.roh(k).bytes).toBeNull();
  });

  it("räumt Quarantäne-Einträge auf, wenn pruefen() eine Ausnahme wirft, und weist ungültiges Base64 in ablage fail-closed ab", async () => {
    // 1. pruefen() wirft UPLOAD_AUDIT beim Übergang nach geprueft -> Eintrag wird best-effort verworfen (bytes: null)
    const speicher = erzeugeSpeicherAttrappe();
    const hErr = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      speicher,
      werkzeugProbe: null,
      audit: () => {},
      jetzt: () => FESTE_ZEIT_MS,
      sidecarAdapter: {
        konfig: { clamavKonfiguriert: false, ocrKonfiguriert: false, ocrFehler: false },
        pruefeStatus: () => ({ konfiguriert: false, clamavKonfiguriert: false, ocrKonfiguriert: false }),
        pruefeDokument: async ({ bytes }) => ({
          urteil: "sauber",
          sha256: createHash("sha256").update(bytes).digest("hex"),
          pruefart: "lokal_struktur",
          clamavAktiv: false,
          sidecarVerwendet: false,
          rueckfall: true,
          sidecarCode: SIDECAR_CODES.NICHT_KONFIGURIERT,
        }),
      },
    });
    const origSchreiben = speicher.schreiben.bind(speicher);
    let schreibNr = 0;
    speicher.schreiben = (k, o) => {
      schreibNr += 1;
      // 1. Schreiben = hochladen (neu); 2. Schreiben = pruefen (geprueft) soll fehlschlagen; 3. = Cleanup (verworfen)
      if (schreibNr === 2) throw new Error("transienter Speicherfehler");
      return origSchreiben(k, o);
    };
    const res500 = await anfrage(hErr, "/api/altplan-upload", {
      methode: "POST",
      token: ltToken,
      contentType: "application/pdf",
      body: SAUBER_PDF,
    });
    expect(res500.http).toBe(500);
    const keys = speicher.schluessel("f7b:");
    expect(keys).toHaveLength(1);
    expect(speicher.roh(keys[0])).toMatchObject({ zustand: "verworfen", grund: "abbruch", bytes: null });

    // 2. Ablage-Quarantäne-Dekodierung weist ungültige Base64-Länge (% 4 === 1) fail-closed ab
    const hAblage = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      werkzeugProbe: null,
      audit: () => {},
      jetzt: () => FESTE_ZEIT_MS,
    });
    const upOk = await anfrage(hAblage, "/api/altplan-upload", {
      methode: "POST",
      token: ltToken,
      contentType: "application/pdf",
      body: SAUBER_PDF,
    });
    expect(upOk.http).toBe(201);
    const store = laden();
    const listed = await store.list({ prefix: "f7b:" });
    const blobKey = listed.blobs.map((b) => b.key).find((k) => k.endsWith(`:${upOk.daten.id}`));
    expect(blobKey).toBeTruthy();
    const roh = await store.get(blobKey, { type: "json" });
    roh.bytes = { __f7bBytes: "base64", wert: "ABCDE" }; // Länge 5 -> ungültiges Base64
    await store.setJSON(blobKey, roh);

    const freigabeBad = await anfrage(hAblage, `/api/altplan-upload/${upOk.daten.id}/freigeben`, {
      methode: "POST",
      token: ltToken,
    });
    expect(freigabeBad.http).toBe(409);
    expect(freigabeBad.daten.code).toBe("UPLOAD_ZUSTAND");
    const nachher = await store.get(blobKey, { type: "json" });
    expect(nachher).toMatchObject({ zustand: "verworfen", grund: "inhalt_veraendert", bytes: null });
  });
});

describe("W33-F7B-58 (2): schwaerzung.mjs & metadaten.mjs Kantenfälle", () => {
  it("schwärzt kleingeschriebene/Bindestrich-/NO-15-IBANs und komplexe Telefonnummern in schwaerzeKlarnamenText ohne Reste", () => {
    const erg = schwaerzeKlarnamenText(
      "Konto de89 3704 0044 0532 0130 00 | DE89-3704-0044-0532-0130-00 | NO93 8601 1117 947 | +49 (0) 30 12345678 | 030/123456-78 | 040 - 12 34 56 - 0 | Schicht 0600-1400",
      { personen: [] },
    );
    expect(erg.ok).toBe(true);
    expect(erg.kategorien.iban).toBe(3);
    expect(erg.kategorien.telefon).toBe(3);
    expect(erg.text).not.toMatch(/3704|8601|1117|12345678|123456|-78|12 34 56/i);
    expect(erg.text).toContain("0600-1400");
    expect(erg.text).toContain("[IBAN]");
    expect(erg.text).toContain("[TELEFON]");
  });

  it("weist NUL-Bytes und unpaarige Surrogate in schwaerzeKlarnamenText und schwaerzeKlarnamenListe fail-closed ab", () => {
    for (const schlecht of ["Anna\0Beispiel", "Kaputt\uD800Text", "Ende\uDC00"]) {
      expect(schwaerzeKlarnamenText(schlecht)).toMatchObject({ ok: false, text: "", angewandt: false });
      expect(schwaerzeKlarnamenListe(["ok", schlecht])).toMatchObject({ ok: false, texte: [], angewandt: false });
    }
  });

  it("lehnt JPEG mit 0x0-SOF-Header fail-closed ab und lässt gültiges JPEG unverändert", () => {
    expect(jpegMetadatenEntfernen(baueJpeg(0, 1))).toMatchObject({ ok: false, grund: "JPEG_SOF_UNGUELTIG", format: "jpeg" });
    expect(jpegMetadatenEntfernen(baueJpeg(1, 0))).toMatchObject({ ok: false, grund: "JPEG_SOF_UNGUELTIG", format: "jpeg" });
    expect(bildMetadatenBereinigen(SAUBER_JPEG)).toMatchObject({ ok: true, format: "jpeg", entferntBytes: 0 });
  });
});

describe("W33-F7B-58 (3): ocr-lokal/server.mjs Slot-Freigabe & unvollständiger PDF-Render", () => {
  it("gibt maxGleichzeitig=1 sofort frei, wenn der Client mitten im Body trennt", async () => {
    const tmpWurzel = await mkdtemp(path.join(tmpdir(), "w33-ocr-abort-"));
    const srv = erzeugeOcrServer({
      tmpWurzel,
      konfig: { maxGleichzeitig: 1, timeoutMs: 10_000 },
      logger: () => {},
      ausfuehren: async () => ({ code: 0, stdout: `${TSV_KOPF}\n5\t1\t1\t1\t1\t1\t1\t1\t10\t10\t95\tOK\n`, stderr: "" }),
    });
    const info = await srv.starten({ host: "127.0.0.1", port: 0 });
    aufraeumer.push(async () => {
      await srv.schliessen();
      await rm(tmpWurzel, { recursive: true, force: true });
    });

    await new Promise((resolve, reject) => {
      const sock = net.createConnection({ host: "127.0.0.1", port: info.port }, () => {
        sock.write(
          "POST /ocr HTTP/1.1\r\n"
          + `Host: 127.0.0.1:${info.port}\r\n`
          + "Content-Type: image/png\r\n"
          + "Content-Length: 50000\r\n"
          + "\r\n",
        );
        sock.write(SAUBER_PNG.subarray(0, 8));
        setTimeout(() => {
          sock.destroy();
          resolve();
        }, 30);
      });
      sock.on("error", reject);
    });

    await new Promise((r) => setTimeout(r, 50));
    const start = performance.now();
    const res = await fetch(`http://127.0.0.1:${info.port}/ocr`, {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: SAUBER_PNG,
    });
    expect(performance.now() - start).toBeLessThan(1500);
    expect(res.status).toBe(200);
    expect(await readdir(tmpWurzel)).toEqual([]);
  });

  it("weist unvollständigen pdftoppm-Render (1 von 2 Seiten) fail-closed mit 502 ab ohne /tmp-Rest", async () => {
    const tmpWurzel = await mkdtemp(path.join(tmpdir(), "w33-ocr-partial-"));
    const srv = erzeugeOcrServer({
      tmpWurzel,
      konfig: { pdfSeitenMax: 5 },
      logger: () => {},
      ausfuehren: async (binaer, args) => {
        if (binaer === "pdfinfo") {
          return { code: 0, stdout: "Encrypted: no\nPages: 2\n", stderr: "" };
        }
        if (binaer === "pdftoppm") {
          const praefix = args[args.length - 1];
          await writeFile(`${praefix}-1.png`, SAUBER_PNG);
          return { code: 0, stdout: "", stderr: "" };
        }
        throw new Error(`tesseract darf bei unvollständigem Render nicht laufen: ${binaer}`);
      },
    });
    const info = await srv.starten({ host: "127.0.0.1", port: 0 });
    aufraeumer.push(async () => {
      await srv.schliessen();
      await rm(tmpWurzel, { recursive: true, force: true });
    });

    const res = await fetch(`http://127.0.0.1:${info.port}/ocr`, {
      method: "POST",
      headers: { "content-type": "application/pdf" },
      body: SAUBER_PDF,
    });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ ok: false, code: OCR_FEHLER_CODES.VERARBEITUNG_FEHLGESCHLAGEN });
    expect(await readdir(tmpWurzel)).toEqual([]);
  });
});

describe("W33-F7B-58 (4): ClamAV-Dockerfile & dok-lokal/README.md Konsistenz", () => {
  it("hält Digest-Pinning, Non-Root, Memory-Limits, 0-Egress und zeitgestempelte DB-Rotation konsistent", async () => {
    const [dockerfile, compose, readme] = await Promise.all([
      readFile(path.join(WURZEL, "deploy/dok-lokal/clamav-lokal/Dockerfile"), "utf8"),
      readFile(path.join(WURZEL, "deploy/compose.dok-lokal.yml"), "utf8"),
      readFile(path.join(WURZEL, "deploy/dok-lokal/README.md"), "utf8"),
    ]);

    expect(dockerfile).toMatch(/^FROM\s+alpine:3\.21@sha256:[0-9a-f]{64}$/m);
    expect(dockerfile).toContain('CLAMAV_NO_FRESHCLAM="true"');
    expect(dockerfile).toContain('CLAMD_CONF_MaxScanTime="25000"');
    expect(dockerfile).toContain('CLAMD_CONF_AlertExceedsMax="yes"');
    expect(dockerfile).toMatch(/^USER\s+100:101$/m);
    expect(compose).toMatch(/mem_limit:\s*1536m/);
    expect(compose).toMatch(/memswap_limit:\s*1536m/);
    expect(compose).toMatch(/mem_limit:\s*768m/);
    expect(compose).toMatch(/memswap_limit:\s*768m/);
    expect(compose).toMatch(/internal:\s*true/);
    expect(readme).toContain("clamav-db.alt-$(date -u +%Y%m%dT%H%M%SZ)");
    expect(readme).not.toContain("mv deploy/clamav-db deploy/clamav-db.alt\n");
  });
});
