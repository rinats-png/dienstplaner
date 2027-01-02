/* ==========================================================================
   F7B / 58 — LOKALE 0-€-PIPELINE E2E (DEFAULT AUS, CENTRIC_ALTPLAN_UPLOAD_LOKAL,
   CSV/PNG/PDF/XLSX, AKTIVINHALTE, MAGIC-BYTES, SCHWÄRZUNG, MANDANTENISOLATION,
   DELETE-BEREINIGUNG & CRYSTAL-PANEL-RENDER)
   Rein synthetische Daten; kein Netz, kein externer Anbieter.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  erzeugeLokalenMalwarePruefer,
  extrahiereCsvTabelle,
  extrahierePdfText,
  extrahiereXlsxHinweise,
  verarbeiteAltplanDokumentLokal,
  PRUEFART_LOKAL_STRUKTUR,
  MIME_CSV,
  MIME_XLSX,
} from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import {
  schwaerzeKlarnamenText,
  schwaerzeKlarnamenListe,
} from "../server/lib/intelligence/upload/schwaerzung.mjs";
import { erzeugeSpeicherAttrappe } from "../server/lib/intelligence/quarantaene/speicher.mjs";

vi.mock("../src/icons/CentricIcon.jsx", () => ({
  CentricIcon: ({ name }) => h("span", { "data-icon": name, "aria-hidden": "true" }),
}));

import { AltplanUploadPanel } from "../src/ansichten/AltplanUploadPanel.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";

const pdf = (extra = "") => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n${extra}\n%%EOF`, "latin1");
const png = (extra = "synthetisch-png") =>
  Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(extra)]);

/** Minimales gültiges ZIP/XLSX für rein lokale Struktur- und Extraktionstests. */
function baueMiniZip(dateien) {
  const lokalTeile = [];
  const cdTeile = [];
  let offset = 0;
  for (const [name, inhalt] of dateien) {
    const nameBuf = Buffer.from(name, "utf8");
    const roh = Buffer.isBuffer(inhalt) ? inhalt : Buffer.from(inhalt, "utf8");
    const komp = deflateRawSync(roh);
    const lokalKopf = Buffer.alloc(30);
    lokalKopf.writeUInt32LE(0x04034b50, 0);
    lokalKopf.writeUInt16LE(20, 4);
    lokalKopf.writeUInt16LE(0, 6);
    lokalKopf.writeUInt16LE(8, 8);
    lokalKopf.writeUInt32LE(0, 14);
    lokalKopf.writeUInt32LE(komp.length, 18);
    lokalKopf.writeUInt32LE(roh.length, 22);
    lokalKopf.writeUInt16LE(nameBuf.length, 26);
    lokalKopf.writeUInt16LE(0, 28);
    lokalTeile.push(lokalKopf, nameBuf, komp);

    const cdKopf = Buffer.alloc(46);
    cdKopf.writeUInt32LE(0x02014b50, 0);
    cdKopf.writeUInt16LE(20, 4);
    cdKopf.writeUInt16LE(20, 6);
    cdKopf.writeUInt16LE(0, 8);
    cdKopf.writeUInt16LE(8, 10);
    cdKopf.writeUInt32LE(0, 16);
    cdKopf.writeUInt32LE(komp.length, 20);
    cdKopf.writeUInt32LE(roh.length, 24);
    cdKopf.writeUInt16LE(nameBuf.length, 28);
    cdKopf.writeUInt32LE(offset, 42);
    cdTeile.push(cdKopf, nameBuf);

    offset += lokalKopf.length + nameBuf.length + komp.length;
  }
  const cdBuf = Buffer.concat(cdTeile);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(dateien.length, 8);
  eocd.writeUInt16LE(dateien.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...lokalTeile, cdBuf, eocd]);
}

function baueSynthetischesXlsx({ mitMakro = false, mitFormel = true } = {}) {
  const ct = `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/>${mitMakro ? '<Override PartName="/xl/vbaProject.bin" ContentType="application/vnd.ms-office.vbaProject"/>' : ""}</Types>`;
  const wb = `<?xml version="1.0" encoding="UTF-8"?><workbook><sheets><sheet name="Januar" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const rels = `<?xml version="1.0" encoding="UTF-8"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`;
  const ss = `<?xml version="1.0" encoding="UTF-8"?><sst><si><t>Name</t></si><si><t>2027-01-01</t></si><si><t>Anna Weberknecht</t></si><si><t>F</t></si></sst>`;
  const sheet = `<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" t="s">${mitFormel ? "<f>UPPER(\"f\")</f>" : ""}<v>3</v></c></row></sheetData></worksheet>`;
  const teile = [
    ["[Content_Types].xml", ct],
    ["xl/workbook.xml", wb],
    ["xl/_rels/workbook.xml.rels", rels],
    ["xl/sharedStrings.xml", ss],
    ["xl/worksheets/sheet1.xml", sheet],
  ];
  if (mitMakro) teile.push(["xl/vbaProject.bin", "VBA-DUMMY"]);
  return baueMiniZip(teile);
}

let wurzel, laden, daten, uploadMod, B, schutz, grenzeAlt, kontoSchreiben, ablageSchluessel;
let nr = 0;
const T = {};

const anfrage = async (handler, pfad, { methode = "GET", token, contentType, body, headers = {} } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, "x-forwarded-for": `10.17.${Math.floor(nr / 250)}.${nr % 250}`, ...headers };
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
  dienstarten: [
    { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00" },
    { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:00" },
  ],
  personen: [
    {
      id: "p1",
      vorname,
      nachname,
      rolle: "leitung",
      personalnummer: pnr,
      bereich: "ALLE",
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    },
  ],
  abweichungen: { "p1|2027-01-01": "F" },
  abwesenheiten: [],
  nachrichten: [],
  notrufe: [],
  anfragen: [],
  einstellungen: {},
});

beforeAll(async () => {
  delete process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL;
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-f7b-lokal-e2e-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-lokal-e2e-0123456789";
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

  await B.bestandSchreiben(laden(), "lokal-raum-a", {
    version: 9,
    mandanten: [erstelleBetrieb("m-a", "Anna", "Weberknecht", "47110")],
  }, { durch: "Pruefung" });
  await B.bestandSchreiben(laden(), "lokal-raum-b", {
    version: 9,
    mandanten: [erstelleBetrieb("m-b", "Berta", "Mustermann", "99001")],
  }, { durch: "Pruefung" });

  T.a = await anmelden(daten, "LOKAL-AAAA-0001", "leitung", "p1", "m-a", "lokal-raum-a");
  T.b = await anmelden(daten, "LOKAL-BBBB-0002", "leitung", "p1", "m-b", "lokal-raum-b");
}, 60000);

afterEach(() => {
  delete process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL;
});

afterAll(async () => {
  delete process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL;
  if (schutz && grenzeAlt) schutz.GRENZEN.altplanupload = grenzeAlt;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("Default-Aus (fail-closed) vs. CENTRIC_ALTPLAN_UPLOAD_LOKAL=true", () => {
  it("Default-Aus bleibt 404 auf Upload/Objektwegen; ALTPLAN_UPLOAD_AN bleibt false", async () => {
    expect(uploadMod.ALTPLAN_UPLOAD_AN).toBe(false);
    expect(uploadMod.config.aktiv("/api/altplan-upload")).toBe(false);
    const post = await anfrage(uploadMod.default, "/api/altplan-upload", {
      methode: "POST",
      token: T.a,
      contentType: "text/csv",
      body: Buffer.from("Name;2027-01-01\nAnna Weberknecht;F\n"),
    });
    expect(post.http).toBe(404);
    expect(post.daten.code).toBe("UPLOAD_AUS");
  });

  it("mit CENTRIC_ALTPLAN_UPLOAD_LOKAL='true': verarbeitet CSV, PNG, Text-PDF und XLSX lokal ohne Klarnamen-Leaks", async () => {
    process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL = "true";
    expect(uploadMod.ALTPLAN_UPLOAD_AN).toBe(false);
    expect(uploadMod.config.aktiv("/api/altplan-upload")).toBe(true);

    const st = await anfrage(uploadMod.default, "/api/altplan-upload/status", { token: T.a });
    expect(st.http).toBe(200);
    expect(st.daten).toMatchObject({
      aktiviert: true,
      bereit: true,
      lokalBereit: true,
      lokalModusSchalter: true,
      ocrBereit: false,
      dsfaFreigabe: false,
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      verarbeitungsweg: "lokal_0eur",
      keineExterneUebertragung: true,
      monatsbudget: 0,
    });

    /* CSV mit Klarnamen, Personalnummer & E-Mail in Notizspalte (Spaltenkopf kein Datum -> Plausibilitätshinweis + vollständige Schwärzung) */
    const csvPlanBytes = Buffer.from(
      "Name;2027-01-01;2027-01-02\nAnna Weberknecht;F;S\n",
      "utf8",
    );
    const csvRes = await anfrage(uploadMod.default, "/api/altplan-upload", {
      methode: "POST",
      token: T.a,
      contentType: MIME_CSV,
      body: csvPlanBytes,
      headers: { "x-altplan-monat": "2027-01" },
    });
    expect(csvRes.http).toBe(201);
    expect(csvRes.daten).toMatchObject({
      zustand: "geprueft",
      typ: "csv",
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      verarbeitungsweg: "lokal_0eur",
      uebernahmeModus: "nur_vorschau",
      ueberschreibtProduktivplan: false,
    });
    expect(csvRes.daten.lokaleAuswertung.zuordnungenAnzahl).toBe(2);
    expect(csvRes.daten.lokaleAuswertung.plausibel).toBe(true);
    expect(csvRes.daten.lokaleAuswertung.schwaerzung.angewandt).toBe(true);
    expect(csvRes.daten.lokaleAuswertung.schwaerzung.kategorien.klarnamen).toBeGreaterThanOrEqual(1);
    expect(csvRes.text).not.toMatch(/Anna|Weberknecht|47110/);

    const csvKontaktBytes = Buffer.from(
      "Name;2027-01-01;Kontakt\nAnna Weberknecht;F;anna@example.invalid 47110\n",
      "utf8",
    );
    const csvKontaktRes = await anfrage(uploadMod.default, "/api/altplan-upload", {
      methode: "POST",
      token: T.a,
      contentType: MIME_CSV,
      body: csvKontaktBytes,
      headers: { "x-altplan-monat": "2027-01" },
    });
    expect(csvKontaktRes.http).toBe(201);
    expect(csvKontaktRes.daten.lokaleAuswertung.plausibel).toBe(false);
    expect(csvKontaktRes.daten.lokaleAuswertung.plausibilitaet.fehlerCodes).toContain("UNGUELTIGES_DATUM");
    expect(csvKontaktRes.daten.lokaleAuswertung.schwaerzung.kategorien.klarnamen).toBeGreaterThanOrEqual(1);
    expect(csvKontaktRes.daten.lokaleAuswertung.schwaerzung.kategorien.personalnummer).toBeGreaterThanOrEqual(1);
    expect(csvKontaktRes.daten.lokaleAuswertung.schwaerzung.kategorien.email).toBe(1);
    expect(csvKontaktRes.text).not.toMatch(/Anna|Weberknecht|47110|anna@example\.invalid/);

    /* Produktivplan wurde nicht überschrieben */
    const nachUpload = await B.bestandLesen(laden(), "lokal-raum-a");
    expect(nachUpload.bestand.mandanten[0].abweichungen).toEqual({ "p1|2027-01-01": "F" });

    /* PNG */
    const pngRes = await anfrage(uploadMod.default, "/api/altplan-upload", {
      methode: "POST",
      token: T.a,
      contentType: "image/png",
      body: png(),
    });
    expect(pngRes.http).toBe(201);
    expect(pngRes.daten).toMatchObject({
      zustand: "geprueft",
      typ: "png",
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
    });

    /* Text-PDF mit eingebettetem Stream */
    const pdfTextBytes = pdf(
      "1 0 obj<</Length 92>>stream\nBT /F1 12 Tf 10 100 Td (Name\t2027-01-02) Tj 0 -20 Td (Anna Weberknecht\tS) Tj ET\nendstream\nendobj",
    );
    const pdfRes = await anfrage(uploadMod.default, "/api/altplan-upload", {
      methode: "POST",
      token: T.a,
      contentType: "application/pdf",
      body: pdfTextBytes,
    });
    expect(pdfRes.http).toBe(201);
    expect(pdfRes.daten.lokaleAuswertung).toMatchObject({
      hatTextlayer: true,
      zuordnungenAnzahl: 1,
      plausibel: true,
    });
    expect(pdfRes.text).not.toMatch(/Anna|Weberknecht/);

    /* XLSX */
    const xlsxRes = await anfrage(uploadMod.default, "/api/altplan-upload", {
      methode: "POST",
      token: T.a,
      contentType: MIME_XLSX,
      body: baueSynthetischesXlsx({ mitMakro: false, mitFormel: true }),
    });
    expect(xlsxRes.http).toBe(201);
    expect(xlsxRes.daten.lokaleAuswertung.xlsxHinweise).toMatchObject({
      blattAnzahl: 1,
      formelAnzahl: 1,
      nurHinweise: false,
    });
    expect(xlsxRes.daten.lokaleAuswertung.zuordnungenAnzahl).toBe(1);
    expect(xlsxRes.text).not.toMatch(/Anna|Weberknecht/);

    /* Offene Quarantäne-Einträge dieses Tests sauber verwerfen (offenJePerson-Limit). */
    for (const id of [csvRes.daten.id, csvKontaktRes.daten.id, pngRes.daten.id, pdfRes.daten.id, xlsxRes.daten.id]) {
      const del = await anfrage(uploadMod.default, `/api/altplan-upload/${id}`, { methode: "DELETE", token: T.a });
      expect(del.http).toBe(200);
    }
  });

  it("lehnt aktive PDF-Inhalte (/JavaScript, /OpenAction), XLSX-Makros, Polyglots und falsche Magic-Bytes ab", async () => {
    process.env.CENTRIC_ALTPLAN_UPLOAD_LOKAL = "true";

    for (const aktiv of ["/JavaScript (alert(1))", "/OpenAction 2 0 R", "/J#61vaScript (x)"]) {
      const r = await anfrage(uploadMod.default, "/api/altplan-upload", {
        methode: "POST",
        token: T.a,
        contentType: "application/pdf",
        body: pdf(aktiv),
      });
      expect(r.http, aktiv).toBe(422);
      expect(r.daten.code, aktiv).toBe("UPLOAD_AKTIV");
    }

    const falschMagic = await anfrage(uploadMod.default, "/api/altplan-upload", {
      methode: "POST",
      token: T.a,
      contentType: "application/pdf",
      body: png(),
    });
    expect(falschMagic.http).toBe(415);
    expect(falschMagic.daten.code).toBe("UPLOAD_TYP");

    const csvMitPng = await anfrage(uploadMod.default, "/api/altplan-upload", {
      methode: "POST",
      token: T.a,
      contentType: MIME_CSV,
      body: png(),
    });
    expect(csvMitPng.http).toBe(415);
    expect(csvMitPng.daten.code).toBe("UPLOAD_TYP");

    const csvScript = await anfrage(uploadMod.default, "/api/altplan-upload", {
      methode: "POST",
      token: T.a,
      contentType: MIME_CSV,
      body: Buffer.from("Name;Wert\nTest;<script>alert(1)</script>\n"),
    });
    expect(csvScript.http).toBe(422);
    expect(csvScript.daten.code).toBe("UPLOAD_AKTIV");

    const pngPolyglot = await anfrage(uploadMod.default, "/api/altplan-upload", {
      methode: "POST",
      token: T.a,
      contentType: "image/png",
      body: png("<script>alert(1)</script>"),
    });
    expect(pngPolyglot.http).toBe(422);
    expect(pngPolyglot.daten.code).toBe("UPLOAD_AKTIV");
    expect(pngPolyglot.daten.pruefart).toBe(PRUEFART_LOKAL_STRUKTUR);
    expect(pngPolyglot.daten.clamavAktiv).toBe(false);

    const xlsxMakro = await anfrage(uploadMod.default, "/api/altplan-upload", {
      methode: "POST",
      token: T.a,
      contentType: MIME_XLSX,
      body: baueSynthetischesXlsx({ mitMakro: true }),
    });
    expect(xlsxMakro.http).toBe(422);
    expect(xlsxMakro.daten.code).toBe("UPLOAD_AKTIV");
  });

  it("Mandantenisolation (404) und DELETE bereinigt Bytes sofort im Quarantäne-Speicher", async () => {
    const speicher = erzeugeSpeicherAttrappe();
    const handler = uploadMod.erzeugeAltplanUploadHandler({
      store: laden,
      lokalModus: true,
      speicher,
      audit: () => {},
    });

    const up = await anfrage(handler, "/api/altplan-upload", {
      methode: "POST",
      token: T.a,
      contentType: MIME_CSV,
      body: Buffer.from("Name;2027-01-01\nAnna Weberknecht;F\n"),
    });
    expect(up.http).toBe(201);
    const id = up.daten.id;

    expect((await anfrage(handler, `/api/altplan-upload/${id}`, { token: T.a })).http).toBe(200);
    expect((await anfrage(handler, `/api/altplan-upload/${id}`, { token: T.b })).http).toBe(404);
    expect((await anfrage(handler, `/api/altplan-upload/${id}`, { methode: "DELETE", token: T.b })).http).toBe(404);

    const del = await anfrage(handler, `/api/altplan-upload/${id}`, { methode: "DELETE", token: T.a });
    expect(del.http).toBe(200);
    expect(del.daten).toMatchObject({ id, zustand: "verworfen", grund: "abbruch", ablauf: null });

    const schluessel = speicher.schluessel("f7b:").find((k) => k.endsWith(`:${id}`));
    expect(schluessel).toBeTruthy();
    expect(speicher.roh(schluessel).bytes).toBeNull();
  });
});

describe("Lokaler Strukturprüfer, Extraktion & Klarnamen-Schwärzung", () => {
  it("erzeugeLokalenMalwarePruefer kennzeichnet immer pruefart='lokal_struktur' und clamavAktiv=false", async () => {
    const pruefer = erzeugeLokalenMalwarePruefer();
    expect(pruefer.pruefeStatus()).toMatchObject({
      zustand: "bereit",
      pruefart: "lokal_struktur",
      clamavAktiv: false,
    });
    const ok = await pruefer.pruefe(Buffer.from("Name;2027-01-01\nPerson;F\n"), { mime: MIME_CSV });
    expect(ok).toMatchObject({ urteil: "sauber", pruefart: "lokal_struktur", clamavAktiv: false });
    const bad = await pruefer.pruefe(pdf("/JavaScript (x)"), { mime: "application/pdf" });
    expect(bad).toMatchObject({ urteil: "befall", pruefart: "lokal_struktur", clamavAktiv: false });
  });

  it("extrahiert CSV (mit Formel-Neutralisierung), Text-PDF und XLSX-Hinweise lokal", () => {
    const csv = extrahiereCsvTabelle(Buffer.from("\uFEFFName;2027-01-01;Notiz\nAnna;F;=SUM(A1)\n"));
    expect(csv.kopfzeile).toEqual(["Name", "2027-01-01", "Notiz"]);
    expect(csv.zeilen[0][2]).toBe("'=SUM(A1)");
    expect(csv.neutralisierteFormeln).toBe(1);

    const leerPdf = extrahierePdfText(pdf());
    expect(leerPdf.hatTextlayer).toBe(false);
    expect(leerPdf.hinweise.length).toBeGreaterThan(0);

    const xlsx = extrahiereXlsxHinweise(baueSynthetischesXlsx({ mitFormel: true }));
    expect(xlsx.xlsxHinweise.blaetter).toEqual(["Januar"]);
    expect(xlsx.xlsxHinweise.formelAnzahl).toBe(1);
  });

  it("schwaerzeKlarnamenText / Liste entfernt Namen, PNR, E-Mail, IBAN & Telefon konsistent", () => {
    const erg = schwaerzeKlarnamenText(
      "Anna Weberknecht (47110) mail anna@example.de IBAN DE89370400440532013000 Tel 030 1234567",
      { personen: [{ id: "p1", vorname: "Anna", nachname: "Weberknecht", personalnummer: "47110" }] },
    );
    expect(erg.angewandt).toBe(true);
    expect(erg.text).not.toMatch(/Anna|Weberknecht|47110|anna@example\.de|DE89370400440532013000|1234567/);
    expect(erg.text).toContain("[PERSON-1]");
    expect(erg.text).toContain("[PNR-1]");
    expect(erg.text).toContain("[EMAIL]");
    expect(erg.text).toContain("[IBAN]");
    expect(erg.text).toContain("[TELEFON]");

    const liste = schwaerzeKlarnamenListe(["Weberknecht Anna | F", "Anna Weberknecht | S"], {
      personen: [{ id: "p1", vorname: "Anna", nachname: "Weberknecht" }],
    });
    expect(liste.texte[0]).toContain("[PERSON-1]");
    expect(liste.texte[1]).toContain("[PERSON-1]");

    const direkt = verarbeiteAltplanDokumentLokal({
      mime: MIME_CSV,
      bytes: Buffer.from("Name;2027-01-01\nUnbekannter Mensch;F\n"),
      mandant: { personen: [], dienstarten: [{ id: "F", kurz: "F", name: "Früh" }] },
      klarnamen: ["Unbekannter Mensch"],
    });
    expect(direkt.plausibel).toBe(false);
    expect(JSON.stringify(direkt)).not.toMatch(/Unbekannter Mensch/);
  });
});

describe("AltplanUploadPanel.jsx (Crystal-UI, Barrierefreiheit & ohne Hex/Versionslabel)", () => {
  it("rendert Lokal-0-€-Hinweis, Formate/Limit, Prüfart, Schwärzungsvorschau, Zuordnungsbestätigung und Verwerfen", () => {
    const html = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: {
        aktiviert: true,
        bereit: true,
        lokalBereit: true,
        pruefart: "lokal_struktur",
        clamavAktiv: false,
        offeneTore: ["scanner_daemon", "E-26", "BE-02"],
      },
      initialErgebnis: {
        id: "LokalE2EObj0000001",
        zustand: "geprueft",
        typ: "csv",
        groesse: 2048,
        pruefart: "lokal_struktur",
        clamavAktiv: false,
        lokaleAuswertung: {
          plausibel: true,
          zuordnungenAnzahl: 2,
          unbekanntePersonenAnzahl: 0,
          unbekannteDiensteAnzahl: 0,
          vorschauHash: "a".repeat(64),
          hinweise: ["Nur Vorschau — keine Überschreibung."],
          schwaerzung: {
            angewandt: true,
            ersatzAnzahl: 2,
            kategorien: { klarnamen: 1, personalnummer: 0, email: 1, iban: 0, telefon: 0 },
            vorschauZeilen: ["Name | 2027-01-01", "[PERSON-1] | F"],
          },
          plausibilitaet: {
            plausibel: true,
            fehlerCodes: [],
            warnungCodes: [],
          },
        },
      },
    }));
    expect(html).toContain("0 € · Lokal");
    expect(html).toContain("PDF, PNG, JPEG, HEIC/HEIF, WebP, TIFF, BMP, CSV oder XLSX");
    expect(html).toContain("10 MB");
    expect(html).toContain("Lokale Strukturprüfung (kein ClamAV-Dienst)");
    expect(html).toContain("Schwärzungsvorschau");
    expect(html).toContain("[PERSON-1] | F");
    expect(html).toContain("Zuordnung bestätigen");
    expect(html).toContain("Verwerfen");
    expect(html).not.toMatch(/Crystal\s*1\.5|\bv\d+\.\d+\b/i);
  });

  it("hält 0 Hex-Literale, 44-px-Touch-Ziele und ARIA-Verträge ein", () => {
    const src = readFileSync(path.join(WURZEL, "src/ansichten/AltplanUploadPanel.jsx"), "utf8");
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(src).not.toMatch(/transition\s*:\s*all|transitionProperty\s*:\s*["']all["']/i);
    expect(src).not.toMatch(/window\.(confirm|alert|prompt)\s*\(/);
    expect(src).not.toMatch(/onPaste[^\n]*preventDefault/);
    expect(src).toMatch(/minHeight:\s*44/);
    expect(src).toMatch(/aria-label=/);
    expect(src).toMatch(/aria-live="polite"/);
    expect(src).toMatch(/var\(--v4-/);
  });
});
