/* ==========================================================================
   WR-02 (W-R02) — Dauerhafte Excel-V4-Import-Persistenz (echte Dateiablage)

   Prüft `server/funktionen/abrechnung.mjs` (`excelVorschauFn` /
   `excelUebernehmenFn`) gegen die echte Dateiablage (`server/lib/ablage.mjs`)
   in einem temporären Verzeichnis mit Neustart-Simulation
   (`vi.resetModules()` + neue Store-Instanz), Idempotenz, Querverweis-
   Validierung, Rollback bei Teilfehler, Live-Sperre und Weiterverarbeitung
   durch `rechnungErstellen` & `rechnungslaufAusfuehren` (`modus: "test"`).
   ========================================================================== */
import { deflateRawSync, crc32 } from "node:zlib";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { V4_BLAETTER_15 } from "../server/lib/abrechnung/abrechnung-modell.mjs";
import { rechnungErstellen, rechnungSiegelPruefen } from "../server/lib/abrechnung/rechnung-erstellung.mjs";
import { rechnungslaufAusfuehren } from "../server/lib/abrechnung/rechnungslauf-planer.mjs";

const WIRT = "127.0.0.1:3000";
const FEST_ISO = "2026-12-28T14:30:00.000Z";
const SYNTH_IBAN = "DE89370400440532013000";
const SYNTH_SECRET = "0".repeat(32);

const KUNDEN_KEY = "abrechnung:kunden:zustand";
const VERTRAEGE_KEY = "abrechnung:vertraege:zustand";
const VORSCHAU_KEY = "abrechnung:excel-vorschauen";
const VORSCHAU_INDEX_KEY = "abrechnung:excel-vorschauen:index";
const VORSCHAU_EINZEL_PRAEFIX = "abr:vorschau:";

function xmlEscape(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;");
}

function spaltenName(idx) {
  let n = idx + 1;
  let aus = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    aus = String.fromCharCode(65 + rem) + aus;
    n = Math.floor((n - 1) / 26);
  }
  return aus;
}

function baueZip(eintraege) {
  const lokaleTeile = [];
  const cdTeile = [];
  let offset = 0;

  for (const e of eintraege) {
    const nameBuf = Buffer.from(e.name, "utf8");
    const rohBuf = Buffer.isBuffer(e.inhalt) ? e.inhalt : Buffer.from(e.inhalt, "utf8");
    const compBuf = deflateRawSync(rohBuf);
    const crc = crc32(rohBuf);

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(8, 8);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(compBuf.length, 18);
    lfh.writeUInt32LE(rohBuf.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lokaleTeile.push(lfh, nameBuf, compBuf);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(compBuf.length, 20);
    cd.writeUInt32LE(rohBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    cdTeile.push(cd, nameBuf);
    offset += lfh.length + nameBuf.length + compBuf.length;
  }

  const cdGroesse = cdTeile.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(eintraege.length, 8);
  eocd.writeUInt16LE(eintraege.length, 10);
  eocd.writeUInt32LE(cdGroesse, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...lokaleTeile, ...cdTeile, eocd]);
}

function baueSynthetischeV4Xlsx(blattInhalte = {}) {
  const sst = [];
  const sstIdx = new Map();
  const addSst = (s) => {
    if (!sstIdx.has(s)) {
      sstIdx.set(s, sst.length);
      sst.push(s);
    }
    return sstIdx.get(s);
  };

  const sheetEintraege = [];
  const wbSheetsXml = [];
  const relsXml = [];

  V4_BLAETTER_15.forEach((def, idx) => {
    const sheetNr = idx + 1;
    const rid = `rId${sheetNr}`;
    wbSheetsXml.push(`<sheet name="${xmlEscape(def.name)}" sheetId="${sheetNr}" r:id="${rid}"/>`);
    relsXml.push(`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${sheetNr}.xml"/>`);

    const custom = blattInhalte[def.name] || {};
    const kopf = custom.kopf || def.pflichtSpalten;
    const zeilen = custom.zeilen || [];
    const renderRow = (rowNr, zellen, inline = false) => {
      const cellsXml = [];
      for (let ci = 0; ci < zellen.length; ci += 1) {
        const val = zellen[ci];
        if (val === null || val === undefined) continue;
        const ref = `${spaltenName(ci)}${rowNr}`;
        if (typeof val === "number") {
          cellsXml.push(`<c r="${ref}"><v>${val}</v></c>`);
        } else if (inline) {
          cellsXml.push(`<c r="${ref}" t="inlineStr"><is><t>${xmlEscape(val)}</t></is></c>`);
        } else {
          cellsXml.push(`<c r="${ref}" t="s"><v>${addSst(String(val))}</v></c>`);
        }
      }
      return `<row r="${rowNr}">${cellsXml.join("")}</row>`;
    };

    const rowsXml = [renderRow(4, kopf, false), ...zeilen.map((z, zi) => renderRow(5 + zi, z, zi % 2 === 1))];
    sheetEintraege.push({
      name: `xl/worksheets/sheet${sheetNr}.xml`,
      inhalt: `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml.join("")}</sheetData></worksheet>`,
    });
  });

  return baueZip([
    {
      name: "xl/workbook.xml",
      inhalt: `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${wbSheetsXml.join("")}</sheets></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      inhalt: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relsXml.join("")}</Relationships>`,
    },
    {
      name: "xl/sharedStrings.xml",
      inhalt: `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${sst.map((s) => `<si><t>${xmlEscape(s)}</t></si>`).join("")}</sst>`,
    },
    ...sheetEintraege,
  ]);
}

function baueReq(pfad, { methode = "POST", body = null } = {}) {
  const headers = { host: WIRT };
  if (methode === "POST") {
    headers.origin = `http://${WIRT}`;
    headers["content-type"] = "application/json";
  }
  return new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers,
    body: methode === "POST" ? JSON.stringify(body ?? {}) : undefined,
  });
}

async function frischeInstanz(datenDir, storeWrapper = null) {
  vi.resetModules();
  process.env.CENTRIC_DATEN = datenDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = SYNTH_SECRET;

  const { getStore } = await import("../server/lib/ablage.mjs");
  const { erzeugeAbrechnungHandler } = await import("../server/funktionen/abrechnung.mjs");
  const realStore = getStore({ name: "centric", consistency: "strong" });
  const store = storeWrapper ? storeWrapper(realStore) : realStore;
  const sitzung = { rolle: "betreiber", konto: "k-betreiber-wr02", zweifaktor: true };
  const handler = erzeugeAbrechnungHandler({
    store,
    jetztIso: FEST_ISO,
    sitzungLesenFn: async () => ({ sitzung }),
    sitzungBeendenFn: async () => {},
    merkmalAusFn: () => "merkmal-wr02",
    betreiberPflichtFn: () => true,
    faktorPruefFn: async () => ({ aktiv: true }),
    bremseFn: async () => ({ frei: true, wartet: 0 }),
    herkunftFn: (req) => req.headers.get("origin") === `http://${WIRT}`,
    protokollFn: async () => {},
  });
  return { store, realStore, handler };
}

async function vorschauErstellen(handler, xlsxBuf) {
  const res = await handler(baueReq("/api/abrechnung/excel-import", {
    body: { aktion: "vorschau", modus: "vorschau", xlsxBase64: xlsxBuf.toString("base64") },
  }));
  const json = await res.json();
  return { res, json };
}

function standardXlsx() {
  return baueSynthetischeV4Xlsx({
    Kunden: {
      kopf: ["Kunden-ID", "Firma", "PLZ", "Strasse", "Ort", "Land", "CENTRIC Betriebs-ID", "Raum", "Bemerkung"],
      zeilen: [
        ["K-201", "Muster Klinik Nord GmbH", "10115", "Testweg 1", "Berlin", "DE", "m-klinik-201", "r-nord", `Hinweis ${SYNTH_IBAN}`],
        ["K-202", "Sicherheit Sued AG", "80331", "Musterstr. 2", "Muenchen", "DE", "m-sued-202", "r-sued", "Synthetisch"],
      ],
    },
    Vertraege: {
      kopf: ["Vertrags-ID", "Angebots-ID", "Kunden-ID", "CENTRIC Betriebs-ID", "Tarif", "Status", "Beginn", "Raum"],
      zeilen: [
        ["V-2027-201", "A-2027-201", "K-201", "m-klinik-201", "basis", "aktiv", "2027-01-01", "r-nord"],
        ["V-2027-202", "A-2027-202", "K-202", "", "team", "aktiv", "2027-01-01", "r-sued"],
      ],
    },
  });
}

let wurzel;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse(FEST_ISO));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-wr02-persist-"));
});

afterEach(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  wurzel = null;
});

describe("WR-02 (W-R02) — Dauerhafte Excel-V4-Import-Persistenz", () => {
  it("persistiert Kunden & Verträge über einen Neustart hinweg, verknüpft sie und maskiert IBANs", async () => {
    const inst1 = await frischeInstanz(wurzel);
    const { res: rVor, json: jVor } = await vorschauErstellen(inst1.handler, standardXlsx());
    expect(rVor.status).toBe(200);
    expect(jVor.ok).toBe(true);
    const vorschauId = jVor.daten.vorschauId;
    expect(vorschauId).toMatch(/^vor_[0-9a-f]+$/);

    const rImp = await inst1.handler(baueReq("/api/abrechnung/excel-import", {
      body: { aktion: "uebernehmen", modus: "test", vorschauId, vorschauBestaetigt: true },
    }));
    const jImp = await rImp.json();
    expect(rImp.status).toBe(200);
    expect(jImp.ok).toBe(true);
    expect(jImp.daten).toMatchObject({
      ok: true,
      ausgefuehrt: true,
      persistiert: true,
      bereitsUebernommen: false,
      modus: "test",
      vorschauId,
      kundenAnzahl: 2,
      vertraegeAnzahl: 2,
      angelegteKundenIds: ["K-201", "K-202"],
      angelegteVertraegeIds: ["V-2027-201", "V-2027-202"],
      duplikate: [],
      uebersprungeneKunden: 0,
      uebersprungeneVertraege: 0,
    });

    // Neustart-Simulation: Module zurücksetzen und frische Store-Instanz vom selben Verzeichnis öffnen
    const inst2 = await frischeInstanz(wurzel);
    const rKunden = await inst2.handler(baueReq("/api/abrechnung/kunden", { methode: "GET" }));
    const jKunden = await rKunden.json();
    expect(rKunden.status).toBe(200);
    expect(jKunden.daten.eintraege).toHaveLength(2);
    expect(jKunden.daten.eintraege.map((k) => k.kundenNr)).toEqual(["K-201", "K-202"]);
    expect(jKunden.daten.eintraege[0]).toMatchObject({
      kundeId: "K-201",
      kundenNummer: "K-201",
      mandantId: "m-klinik-201",
      unternehmensname: "Muster Klinik Nord GmbH",
      rechnungsAnschrift: { strasse: "Testweg 1", plz: "10115", ort: "Berlin", land: "DE" },
      istTestimport: true,
    });

    const rVertraege = await inst2.handler(baueReq("/api/abrechnung/vertraege", { methode: "GET" }));
    const jVertraege = await rVertraege.json();
    expect(rVertraege.status).toBe(200);
    expect(jVertraege.daten.eintraege).toHaveLength(2);
    expect(jVertraege.daten.eintraege[1]).toMatchObject({
      vertragId: "V-2027-202",
      vertragsId: "V-2027-202",
      kundenNr: "K-202",
      mandantId: "m-sued-202",
      angebotId: "A-2027-202",
      status: "aktiv",
      beginnAm: "2027-01-01",
    });

    // Vorschau ist dauerhaft als übernommen markiert (Einzel-Key + Index)
    const vorschauEintrag = await inst2.store.get(`${VORSCHAU_EINZEL_PRAEFIX}${vorschauId}`, { type: "json" });
    expect(vorschauEintrag.uebernommen).toBe(true);
    expect(vorschauEintrag.uebernommenAm).toBe(FEST_ISO);
    expect(vorschauEintrag.uebernommenErgebnis.angelegteKundenIds).toEqual(["K-201", "K-202"]);
    const vorschauIndex = await inst2.store.get(VORSCHAU_INDEX_KEY, { type: "json" });
    expect(vorschauIndex.eintraege.some((e) => e.id === vorschauId)).toBe(true);

    // Keine Klartext-IBAN in der gesamten Dateiablage
    const storeDir = path.join(wurzel, "centric");
    for (const datei of await readdir(storeDir)) {
      const inhalt = await readFile(path.join(storeDir, datei), "utf8");
      expect(inhalt).not.toContain(SYNTH_IBAN);
    }
  });

  it("ist idempotent bei Wiederholung derselben Vorschau, derselben XLSX und Teilüberschneidung", async () => {
    const inst1 = await frischeInstanz(wurzel);
    const xlsx1 = standardXlsx();
    const { json: jVor1 } = await vorschauErstellen(inst1.handler, xlsx1);
    const vId1 = jVor1.daten.vorschauId;

    const r1 = await inst1.handler(baueReq("/api/abrechnung/excel-import", {
      body: { aktion: "uebernehmen", modus: "test", vorschauId: vId1, vorschauBestaetigt: true },
    }));
    expect((await r1.json()).daten.kundenAnzahl).toBe(2);

    // 1) Wiederholung mit derselben vorschauId nach Neustart
    const inst2 = await frischeInstanz(wurzel);
    const rSame = await inst2.handler(baueReq("/api/abrechnung/excel-import", {
      body: { aktion: "uebernehmen", modus: "test", vorschauId: vId1, vorschauBestaetigt: true },
    }));
    const jSame = await rSame.json();
    expect(rSame.status).toBe(200);
    expect(jSame.daten).toMatchObject({
      ausgefuehrt: false,
      persistiert: false,
      bereitsUebernommen: true,
      kundenAnzahl: 0,
      vertraegeAnzahl: 0,
      angelegteKundenIds: [],
      angelegteVertraegeIds: [],
      uebersprungeneKunden: 2,
      uebersprungeneVertraege: 2,
    });
    expect(jSame.daten.duplikate).toHaveLength(4);
    expect(jSame.daten.duplikate.every((d) => d.grund === "bereits_uebernommen")).toBe(true);

    // 2) Neue Vorschau aus derselben Datei -> erkennt alle Bestandsdaten als duplikate
    const { json: jVor2 } = await vorschauErstellen(inst2.handler, xlsx1);
    const rNeu = await inst2.handler(baueReq("/api/abrechnung/excel-import", {
      body: { aktion: "uebernehmen", modus: "test", vorschauId: jVor2.daten.vorschauId, vorschauBestaetigt: true },
    }));
    const jNeu = await rNeu.json();
    expect(rNeu.status).toBe(200);
    expect(jNeu.daten).toMatchObject({
      ausgefuehrt: true,
      persistiert: true,
      bereitsUebernommen: false,
      kundenAnzahl: 0,
      vertraegeAnzahl: 0,
      angelegteKundenIds: [],
      angelegteVertraegeIds: [],
      uebersprungeneKunden: 2,
      uebersprungeneVertraege: 2,
    });
    expect(jNeu.daten.duplikate.every((d) => d.grund === "bereits_vorhanden")).toBe(true);
    expect(jNeu.daten.duplikate.map((d) => d.blatt)).toEqual(["Kunden", "Kunden", "Vertraege", "Vertraege"]);

    // 3) Teilüberschneidung: 1 bekannter + 1 neuer Kunde, 1 bekannter + 1 neuer Vertrag
    const xlsxMix = baueSynthetischeV4Xlsx({
      Kunden: {
        kopf: ["Kunden-ID", "Firma", "PLZ", "CENTRIC Betriebs-ID"],
        zeilen: [
          ["K-201", "Muster Klinik Nord GmbH", "10115", "m-klinik-201"],
          ["K-203", "Pflege West GmbH", "50667", "m-west-203"],
        ],
      },
      Vertraege: {
        kopf: ["Vertrags-ID", "Angebots-ID", "Kunden-ID", "CENTRIC Betriebs-ID", "Status"],
        zeilen: [
          ["V-2027-201", "A-2027-201", "K-201", "m-klinik-201", "aktiv"],
          ["V-2027-203", "A-2027-203", "K-203", "m-west-203", "aktiv"],
        ],
      },
    });
    const { json: jVor3 } = await vorschauErstellen(inst2.handler, xlsxMix);
    const rMix = await inst2.handler(baueReq("/api/abrechnung/excel-import", {
      body: { aktion: "uebernehmen", modus: "test", vorschauId: jVor3.daten.vorschauId, vorschauBestaetigt: true },
    }));
    const jMix = await rMix.json();
    expect(rMix.status).toBe(200);
    expect(jMix.daten).toMatchObject({
      persistiert: true,
      kundenAnzahl: 1,
      vertraegeAnzahl: 1,
      angelegteKundenIds: ["K-203"],
      angelegteVertraegeIds: ["V-2027-203"],
      uebersprungeneKunden: 1,
      uebersprungeneVertraege: 1,
    });
    expect(await inst2.store.get(KUNDEN_KEY, { type: "json" })).toHaveLength(3);
    expect(await inst2.store.get(VERTRAEGE_KEY, { type: "json" })).toHaveLength(3);
  });

  it("weist inkonsistente Querverweise und Konflikte mit 422 ohne Teilschreibvorgang ab", async () => {
    const inst = await frischeInstanz(wurzel);

    // 1) Vertrag verweist auf unbekannte Kunden-ID
    const xlsxWaise = baueSynthetischeV4Xlsx({
      Kunden: {
        kopf: ["Kunden-ID", "Firma", "PLZ", "CENTRIC Betriebs-ID"],
        zeilen: [["K-301", "Alpha GmbH", "10115", "m-alpha-301"]],
      },
      Vertraege: {
        kopf: ["Vertrags-ID", "Kunden-ID"],
        zeilen: [["V-301", "K-UNBEKANNT"]],
      },
    });
    const { json: v1 } = await vorschauErstellen(inst.handler, xlsxWaise);
    const r1 = await inst.handler(baueReq("/api/abrechnung/excel-import", {
      body: { aktion: "uebernehmen", modus: "test", vorschauId: v1.daten.vorschauId, vorschauBestaetigt: true },
    }));
    expect(r1.status).toBe(422);
    expect((await r1.json()).code).toBe("EXCEL_REFERENZ_UNGUELTIG");
    expect(await inst.store.get(KUNDEN_KEY, { type: "json" })).toBeNull();
    expect(await inst.store.get(VERTRAEGE_KEY, { type: "json" })).toBeNull();

    // 2) mandantId-Widerspruch zwischen Kunde und Vertrag
    const xlsxMismatch = baueSynthetischeV4Xlsx({
      Kunden: {
        kopf: ["Kunden-ID", "Firma", "PLZ", "CENTRIC Betriebs-ID"],
        zeilen: [["K-302", "Beta GmbH", "20095", "m-beta-302"]],
      },
      Vertraege: {
        kopf: ["Vertrags-ID", "Kunden-ID", "CENTRIC Betriebs-ID"],
        zeilen: [["V-302", "K-302", "m-fremd-999"]],
      },
    });
    const { json: v2 } = await vorschauErstellen(inst.handler, xlsxMismatch);
    const r2 = await inst.handler(baueReq("/api/abrechnung/excel-import", {
      body: { aktion: "uebernehmen", modus: "test", vorschauId: v2.daten.vorschauId, vorschauBestaetigt: true },
    }));
    expect(r2.status).toBe(422);
    expect((await r2.json()).code).toBe("EXCEL_REFERENZ_UNGUELTIG");
    expect(await inst.store.get(KUNDEN_KEY, { type: "json" })).toBeNull();

    // 3) Kundenzeile ohne Pflichtfeld mandantId
    const xlsxOhneMandant = baueSynthetischeV4Xlsx({
      Kunden: {
        kopf: ["Kunden-ID", "Firma", "PLZ"],
        zeilen: [["K-303", "Gamma GmbH", "30159"]],
      },
    });
    const { json: v3 } = await vorschauErstellen(inst.handler, xlsxOhneMandant);
    const r3 = await inst.handler(baueReq("/api/abrechnung/excel-import", {
      body: { aktion: "uebernehmen", modus: "test", vorschauId: v3.daten.vorschauId, vorschauBestaetigt: true },
    }));
    expect(r3.status).toBe(422);
    expect((await r3.json()).code).toBe("EXCEL_IMPORT_UNGUELTIG");
    expect(await inst.store.get(KUNDEN_KEY, { type: "json" })).toBeNull();

    // 4) Konflikt mit bestehendem Kunden (gleiche Kunden-ID, andere mandantId)
    await inst.store.setJSON(KUNDEN_KEY, [
      { kundeId: "K-304", kundenNummer: "K-304", mandantId: "m-bestand-304", unternehmensname: "Delta GmbH", plz: "40210" },
    ]);
    const xlsxKonflikt = baueSynthetischeV4Xlsx({
      Kunden: {
        kopf: ["Kunden-ID", "Firma", "PLZ", "CENTRIC Betriebs-ID"],
        zeilen: [["K-304", "Delta GmbH", "40210", "m-anderer-304"]],
      },
    });
    const { json: v4 } = await vorschauErstellen(inst.handler, xlsxKonflikt);
    const r4 = await inst.handler(baueReq("/api/abrechnung/excel-import", {
      body: { aktion: "uebernehmen", modus: "test", vorschauId: v4.daten.vorschauId, vorschauBestaetigt: true },
    }));
    expect(r4.status).toBe(422);
    expect((await r4.json()).code).toBe("EXCEL_REFERENZ_UNGUELTIG");
    expect(await inst.store.get(KUNDEN_KEY, { type: "json" })).toHaveLength(1);
    expect((await inst.store.get(KUNDEN_KEY, { type: "json" }))[0].mandantId).toBe("m-bestand-304");

    // 5) Widersprüchliche mandantId für dieselbe Kunden-ID innerhalb eines Imports
    const xlsxIntraKonflikt = baueSynthetischeV4Xlsx({
      Kunden: {
        kopf: ["Kunden-ID", "Firma", "PLZ", "CENTRIC Betriebs-ID"],
        zeilen: [
          ["K-305", "Epsilon GmbH", "60311", "m-eps-1"],
          ["K-305", "Epsilon GmbH", "60311", "m-eps-2"],
        ],
      },
    });
    const { json: v5 } = await vorschauErstellen(inst.handler, xlsxIntraKonflikt);
    const r5 = await inst.handler(baueReq("/api/abrechnung/excel-import", {
      body: { aktion: "uebernehmen", modus: "test", vorschauId: v5.daten.vorschauId, vorschauBestaetigt: true },
    }));
    expect(r5.status).toBe(422);
    expect((await r5.json()).code).toBe("EXCEL_REFERENZ_UNGUELTIG");
    expect(await inst.store.get(KUNDEN_KEY, { type: "json" })).toHaveLength(1);

    // 6) name+PLZ-Dublette übersprungen, Vertrag verweist jedoch auf übersprungene Kunden-ID
    const xlsxNamePlzWaise = baueSynthetischeV4Xlsx({
      Kunden: {
        kopf: ["Kunden-ID", "Firma", "PLZ", "CENTRIC Betriebs-ID"],
        zeilen: [["K-306", "Delta GmbH", "40210", "m-delta-neu-306"]],
      },
      Vertraege: {
        kopf: ["Vertrags-ID", "Kunden-ID"],
        zeilen: [["V-306", "K-306"]],
      },
    });
    const { json: v6 } = await vorschauErstellen(inst.handler, xlsxNamePlzWaise);
    const r6 = await inst.handler(baueReq("/api/abrechnung/excel-import", {
      body: { aktion: "uebernehmen", modus: "test", vorschauId: v6.daten.vorschauId, vorschauBestaetigt: true },
    }));
    expect(r6.status).toBe(422);
    expect((await r6.json()).code).toBe("EXCEL_REFERENZ_UNGUELTIG");
    expect(await inst.store.get(KUNDEN_KEY, { type: "json" })).toHaveLength(1);
    expect(await inst.store.get(VERTRAEGE_KEY, { type: "json" })).toBeNull();
  });

  it("rollt den ersten Schlüssel sauber zurück, wenn der zweite oder dritte setJSON-Aufruf fehlschlägt", async () => {
    const kundenSeed = [{ kundeId: "K-ALT", kundenNummer: "K-ALT", mandantId: "m-alt", unternehmensname: "Alt GmbH", plz: "10115" }];
    const vertraegeSeed = [{ vertragId: "V-ALT", vertragsId: "V-ALT", kundenNr: "K-ALT", mandantId: "m-alt", status: "aktiv" }];

    // Fall A: Bestehende Snapshots, Fehler beim Schreiben von VERTRAEGE
    let failKey = VERTRAEGE_KEY;
    const inst = await frischeInstanz(wurzel, (real) => ({
      get: (k, o) => real.get(k, o),
      delete: (k) => real.delete(k),
      setJSON: async (k, v, o) => {
        if (k === failKey) {
          failKey = null;
          throw new Error("simulierter plattenfehler");
        }
        return real.setJSON(k, v, o);
      },
    }));
    await inst.realStore.setJSON(KUNDEN_KEY, kundenSeed);
    await inst.realStore.setJSON(VERTRAEGE_KEY, vertraegeSeed);

    const { json: jVor } = await vorschauErstellen(inst.handler, standardXlsx());
    const vorschauId = jVor.daten.vorschauId;
    const rFail = await inst.handler(baueReq("/api/abrechnung/excel-import", {
      body: { aktion: "uebernehmen", modus: "test", vorschauId, vorschauBestaetigt: true },
    }));
    expect(rFail.status).toBe(503);
    expect((await rFail.json()).code).toBe("EXCEL_IMPORT_SPEICHERFEHLER");

    const check = await frischeInstanz(wurzel);
    expect(await check.store.get(KUNDEN_KEY, { type: "json" })).toEqual(kundenSeed);
    expect(await check.store.get(VERTRAEGE_KEY, { type: "json" })).toEqual(vertraegeSeed);
    expect((await check.store.get(`${VORSCHAU_EINZEL_PRAEFIX}${vorschauId}`, { type: "json" })).uebernommen).toBeUndefined();

    // Fall B: Vorher leerer Store, Fehler beim Schreiben des Einzel-Vorschaueintrags rollt beide Listen auf null zurück
    const leerDir = await mkdtemp(path.join(tmpdir(), "centric-wr02-leer-"));
    try {
      let failMeta = true;
      const instLeer = await frischeInstanz(leerDir, (real) => ({
        get: (k, o) => real.get(k, o),
        delete: (k) => real.delete(k),
        setJSON: async (k, v, o) => {
          if (k.startsWith(VORSCHAU_EINZEL_PRAEFIX) && failMeta && v && v.uebernommen === true) {
            failMeta = false;
            throw new Error("simulierter vorschau-schreibfehler");
          }
          return real.setJSON(k, v, o);
        },
      }));
      const { json: jVorLeer } = await vorschauErstellen(instLeer.handler, standardXlsx());
      const rFailMeta = await instLeer.handler(baueReq("/api/abrechnung/excel-import", {
        body: { aktion: "uebernehmen", modus: "test", vorschauId: jVorLeer.daten.vorschauId, vorschauBestaetigt: true },
      }));
      expect(rFailMeta.status).toBe(503);
      expect((await rFailMeta.json()).code).toBe("EXCEL_IMPORT_SPEICHERFEHLER");

      const checkLeer = await frischeInstanz(leerDir);
      expect(await checkLeer.store.get(KUNDEN_KEY, { type: "json" })).toBeNull();
      expect(await checkLeer.store.get(VERTRAEGE_KEY, { type: "json" })).toBeNull();
      expect((await checkLeer.store.get(`${VORSCHAU_EINZEL_PRAEFIX}${jVorLeer.daten.vorschauId}`, { type: "json" })).uebernommen).toBeUndefined();
    } finally {
      await rm(leerDir, { recursive: true, force: true });
    }

    // Fall C: Fehler beim Schreiben des Index-Keys rollt Kunden, Verträge und Einzel-Vorschaueintrag zurück
    const idxDir = await mkdtemp(path.join(tmpdir(), "centric-wr02-idx-"));
    try {
      let failIdx = true;
      const instIdx = await frischeInstanz(idxDir, (real) => ({
        get: (k, o) => real.get(k, o),
        delete: (k) => real.delete(k),
        setJSON: async (k, v, o) => {
          if (k === VORSCHAU_INDEX_KEY && failIdx) {
            const idxAkt = await real.get(VORSCHAU_INDEX_KEY, { type: "json" });
            if (idxAkt && Array.isArray(idxAkt.eintraege) && idxAkt.eintraege.length > 0) {
              failIdx = false;
              throw new Error("simulierter index-schreibfehler");
            }
          }
          return real.setJSON(k, v, o);
        },
      }));
      const { json: jVorIdx } = await vorschauErstellen(instIdx.handler, standardXlsx());
      const rFailIdx = await instIdx.handler(baueReq("/api/abrechnung/excel-import", {
        body: { aktion: "uebernehmen", modus: "test", vorschauId: jVorIdx.daten.vorschauId, vorschauBestaetigt: true },
      }));
      expect(rFailIdx.status).toBe(503);
      expect((await rFailIdx.json()).code).toBe("EXCEL_IMPORT_SPEICHERFEHLER");

      const checkIdx = await frischeInstanz(idxDir);
      expect(await checkIdx.store.get(KUNDEN_KEY, { type: "json" })).toBeNull();
      expect(await checkIdx.store.get(VERTRAEGE_KEY, { type: "json" })).toBeNull();
      expect((await checkIdx.store.get(`${VORSCHAU_EINZEL_PRAEFIX}${jVorIdx.daten.vorschauId}`, { type: "json" })).uebernommen).toBeUndefined();
    } finally {
      await rm(idxDir, { recursive: true, force: true });
    }
  });

  it("hält modus=produktiv strikt geschlossen (403 LIVE_GESPERRT) und schreibt nichts bei vorschau", async () => {
    const inst = await frischeInstanz(wurzel);
    const { json: jVor } = await vorschauErstellen(inst.handler, standardXlsx());
    const vorschauId = jVor.daten.vorschauId;

    const rProd = await inst.handler(baueReq("/api/abrechnung/excel-import", {
      body: { aktion: "uebernehmen", modus: "produktiv", vorschauId, vorschauBestaetigt: true },
    }));
    expect(rProd.status).toBe(403);
    expect((await rProd.json()).code).toBe("LIVE_GESPERRT");
    expect(await inst.store.get(KUNDEN_KEY, { type: "json" })).toBeNull();
    expect(await inst.store.get(VERTRAEGE_KEY, { type: "json" })).toBeNull();

    const rDry = await inst.handler(baueReq("/api/abrechnung/excel-import", {
      body: { aktion: "uebernehmen", modus: "vorschau", vorschauId, vorschauBestaetigt: true },
    }));
    const jDry = await rDry.json();
    expect(rDry.status).toBe(200);
    expect(jDry.daten.ausgefuehrt).toBe(false);
    expect(await inst.store.get(KUNDEN_KEY, { type: "json" })).toBeNull();
    expect(await inst.store.get(VERTRAEGE_KEY, { type: "json" })).toBeNull();
  });

  it("ermöglicht direkte Weiterverarbeitung persistierter Kunden & Verträge in rechnungErstellen und rechnungslaufAusfuehren (test)", async () => {
    const inst1 = await frischeInstanz(wurzel);
    const { json: jVor } = await vorschauErstellen(inst1.handler, standardXlsx());
    const rImp = await inst1.handler(baueReq("/api/abrechnung/excel-import", {
      body: { aktion: "uebernehmen", modus: "test", vorschauId: jVor.daten.vorschauId, vorschauBestaetigt: true },
    }));
    expect(rImp.status).toBe(200);

    // Neustart: Daten frisch aus der Dateiablage lesen
    const inst2 = await frischeInstanz(wurzel);
    const kunden = await inst2.store.get(KUNDEN_KEY, { type: "json" });
    const vertraege = await inst2.store.get(VERTRAEGE_KEY, { type: "json" });
    const kunde1 = kunden.find((k) => k.kundenNr === "K-201");
    const vertrag1 = vertraege.find((v) => v.kundenNr === kunde1.kundenNr);
    expect(vertrag1.mandantId).toBe(kunde1.mandantId);

    const einzel = await rechnungErstellen(inst2.store, {
      modus: "test",
      art: "monatlich",
      mandantId: kunde1.mandantId,
      vertragId: vertrag1.vertragId,
      abrechnungsMonat: "2027-01",
      ausstellungsDatum: "2027-01-01",
      jetztIso: "2027-01-01T08:00:00.000Z",
      ustSatz: 19,
      positionen: [{ text: "CENTRIC Basis (Test)", mengeZahl: 1, einzelCent: 8900 }],
    });
    expect(einzel.ok).toBe(true);
    expect(einzel.rechnung.nummer).toBe("TEST-2027-000001");
    expect(einzel.rechnung.mandantId).toBe(kunde1.mandantId);
    expect(einzel.rechnung.vertragId).toBe(vertrag1.vertragId);
    expect(rechnungSiegelPruefen(einzel.rechnung).gueltig).toBe(true);

    const lauf = await rechnungslaufAusfuehren(inst2.store, {
      modus: "test",
      abrechnungstag: 1,
      monat: "2027-02",
      jetzt: "2027-02-01T08:00:00.000Z",
      ausfuehrungsId: "lauf-wr02-1",
      kunden: kunden.map((k) => ({ raum: k.raum, mandantId: k.mandantId, kundeId: k.kundeId })),
      rechnungErstellenFn: async (k, ctx) => {
        const vt = vertraege.find((v) => v.mandantId === k.mandantId);
        return rechnungErstellen(inst2.store, {
          modus: "test",
          art: "monatlich",
          mandantId: k.mandantId,
          vertragId: vt.vertragId,
          abrechnungsMonat: ctx.monat,
          ausstellungsDatum: "2027-02-01",
          jetztIso: "2027-02-01T08:00:00.000Z",
          ustSatz: 19,
          positionen: [{ text: `Monatslauf ${vt.tarif}`, mengeZahl: 1, einzelCent: 8900 }],
        });
      },
    });
    expect(lauf.ok).toBe(true);
    expect(lauf.erstellt).toBe(2);
    expect(lauf.fehler).toBe(0);
    expect(lauf.liveZaehlerVerbraucht).toBe(false);
    expect(await inst2.store.get("abrechnung:zaehler:RE:2027", { type: "json" })).toBeNull();
  });

  it("W-R02 Split: speichert 21 Vorschauen als Einzel-Keys mit schlankem Index (FIFO 20), migriert Alt-Map und blockt Traversal/Korruption", async () => {
    const inst = await frischeInstanz(wurzel);

    // 1. Echte Legacy-Map-Vorschau anlegen (Einzel-Key + Index entfernt), lesbar und automatische Migration beim nächsten Schreiben
    const { res: rSeed, json: jSeed } = await vorschauErstellen(inst.handler, standardXlsx());
    expect(rSeed.status).toBe(200);
    const seedEintrag = await inst.store.get(`${VORSCHAU_EINZEL_PRAEFIX}${jSeed.daten.vorschauId}`, { type: "json" });
    await inst.store.delete(`${VORSCHAU_EINZEL_PRAEFIX}${jSeed.daten.vorschauId}`);
    await inst.store.delete(VORSCHAU_INDEX_KEY);
    await inst.store.setJSON(VORSCHAU_KEY, {
      vor_legacy_gueltig: seedEintrag,
      vor_legacy_abgelaufen: {
        erstelltAm: "2026-12-26T00:00:00.000Z",
        vorschau: { ok: true, blaetter: {}, kunden: [], vertraege: [], dubletten: [], quelleHash: "leg2" },
      },
      vor_legacy_riesig: {
        erstelltAm: FEST_ISO,
        vorschau: { ok: true, blaetter: {}, dubletten: [], padding: "x".repeat(410 * 1024) },
      },
    });
    const rLegRead = await inst.handler(baueReq("/api/abrechnung/excel-import", {
      body: { aktion: "uebernehmen", modus: "vorschau", vorschauId: "vor_legacy_gueltig", vorschauBestaetigt: true },
    }));
    expect(rLegRead.status).toBe(200);

    // 2. 20 neue Vorschauen + 1 migrierte = 21 gesamt -> ältester Eintrag wird verdrängt, 20 bleiben als Einzel-Keys
    const ids = [];
    for (let i = 0; i < 20; i += 1) {
      vi.setSystemTime(new Date(Date.parse(FEST_ISO) + (i + 1) * 1000));
      const { res, json } = await vorschauErstellen(inst.handler, standardXlsx());
      expect(res.status).toBe(200);
      ids.push(json.daten.vorschauId);
    }

    const idx = await inst.store.get(VORSCHAU_INDEX_KEY, { type: "json" });
    expect(idx.eintraege).toHaveLength(20);
    expect(idx.eintraege.some((e) => e.id === "vor_legacy_gueltig")).toBe(false);
    expect(await inst.store.get(`${VORSCHAU_EINZEL_PRAEFIX}vor_legacy_gueltig`, { type: "json" })).toBeNull();
    expect(await inst.store.get(VORSCHAU_KEY, { type: "json" })).toEqual({});
    for (const id of ids) {
      expect(await inst.store.get(`${VORSCHAU_EINZEL_PRAEFIX}${id}`, { type: "json" })).toBeTruthy();
    }

    // 21. neue Vorschau verdrängt ids[0]
    vi.setSystemTime(new Date(Date.parse(FEST_ISO) + 30 * 1000));
    const { json: j21 } = await vorschauErstellen(inst.handler, standardXlsx());
    const idx2 = await inst.store.get(VORSCHAU_INDEX_KEY, { type: "json" });
    expect(idx2.eintraege).toHaveLength(20);
    expect(idx2.eintraege.some((e) => e.id === ids[0])).toBe(false);
    expect(idx2.eintraege.some((e) => e.id === j21.daten.vorschauId)).toBe(true);
    expect(await inst.store.get(`${VORSCHAU_EINZEL_PRAEFIX}${ids[0]}`, { type: "json" })).toBeNull();
    const rEvicted = await inst.handler(baueReq("/api/abrechnung/excel-import", {
      body: { aktion: "uebernehmen", modus: "test", vorschauId: ids[0], vorschauBestaetigt: true },
    }));
    expect(rEvicted.status).toBe(404);

    // 3. Ungültige IDs -> fail-closed (äußere ID_RE-Schranke 403 / Verbotsschlüssel 400|404)
    for (const [badId, erwartetStatus] of [["../kunden:zustand", 403], ["id mit leerzeichen", 403], ["__proto__", 404]]) {
      const rBad = await inst.handler(baueReq("/api/abrechnung/excel-import", {
        body: { aktion: "uebernehmen", modus: "test", vorschauId: badId, vorschauBestaetigt: true },
      }));
      expect(rBad.status, badId).toBe(erwartetStatus);
    }

    // 4. Beschädigter Index -> 503 fail-closed
    await inst.store.setJSON(VORSCHAU_INDEX_KEY, { eintraege: "kaputt" });
    const rCorrupt = await inst.handler(baueReq("/api/abrechnung/excel-import", {
      body: { aktion: "uebernehmen", modus: "test", vorschauId: j21.daten.vorschauId, vorschauBestaetigt: true },
    }));
    expect(rCorrupt.status).toBe(503);
    expect((await rCorrupt.json()).code).toBe("STORE_BESCHAEDIGT");
  });

  it("W-R02 P2: weist verdrängten Einzel-Key ohne Index-Eintrag nach gescheitertem Delete mit 404 ab", async () => {
    const inst = await frischeInstanz(wurzel);
    const { res: rVor, json: jVor } = await vorschauErstellen(inst.handler, standardXlsx());
    expect(rVor.status).toBe(200);
    const verwaisteId = jVor.daten.vorschauId;
    const eintrag = await inst.store.get(`${VORSCHAU_EINZEL_PRAEFIX}${verwaisteId}`, { type: "json" });
    expect(eintrag).toBeTruthy();

    // Simuliere gescheitertes Best-Effort-Delete: Index enthält die ID nicht mehr,
    // Einzel-Key (und optional veralteter Legacy-Eintrag) liegen noch im Store.
    await inst.store.setJSON(VORSCHAU_INDEX_KEY, { v: 1, eintraege: [] });
    await inst.store.setJSON(VORSCHAU_KEY, { [verwaisteId]: eintrag });

    const rVorschau = await inst.handler(baueReq("/api/abrechnung/excel-import", {
      body: { aktion: "uebernehmen", modus: "vorschau", vorschauId: verwaisteId, vorschauBestaetigt: true },
    }));
    expect(rVorschau.status).toBe(404);
    expect((await rVorschau.json()).code).toBe("NICHT_GEFUNDEN");

    const rTest = await inst.handler(baueReq("/api/abrechnung/excel-import", {
      body: { aktion: "uebernehmen", modus: "test", vorschauId: verwaisteId, vorschauBestaetigt: true },
    }));
    expect(rTest.status).toBe(404);
    expect((await rTest.json()).code).toBe("NICHT_GEFUNDEN");
    expect(await inst.store.get(KUNDEN_KEY, { type: "json" })).toBeNull();
    expect(await inst.store.get(VERTRAEGE_KEY, { type: "json" })).toBeNull();
  });

  it("W-R02 P3: weist ungültige oder doppelte Index-Einträge fail-closed mit 503 STORE_BESCHAEDIGT ab", async () => {
    const inst = await frischeInstanz(wurzel);
    const { res: rVor, json: jVor } = await vorschauErstellen(inst.handler, standardXlsx());
    expect(rVor.status).toBe(200);
    const id = jVor.daten.vorschauId;
    const gueltig = { id, erstelltAm: FEST_ISO, bytes: 123 };

    const faelle = [
      ["doppelte id", [gueltig, gueltig]],
      ["ungültiger eintrag null", [gueltig, null]],
      ["ungültige id", [gueltig, { id: "../kunden:zustand", erstelltAm: FEST_ISO, bytes: 10 }]],
      ["fehlendes erstelltAm", [gueltig, { id: "vor_ohne_zeit", bytes: 10 }]],
    ];

    for (const [label, eintraege] of faelle) {
      await inst.store.setJSON(VORSCHAU_INDEX_KEY, { v: 1, eintraege });
      const rRead = await inst.handler(baueReq("/api/abrechnung/excel-import", {
        body: { aktion: "uebernehmen", modus: "test", vorschauId: id, vorschauBestaetigt: true },
      }));
      expect(rRead.status, `read: ${label}`).toBe(503);
      expect((await rRead.json()).code, `read code: ${label}`).toBe("STORE_BESCHAEDIGT");

      const { res: rWrite, json: jWrite } = await vorschauErstellen(inst.handler, standardXlsx());
      expect(rWrite.status, `write: ${label}`).toBe(503);
      expect(jWrite.code, `write code: ${label}`).toBe("STORE_BESCHAEDIGT");
    }
  });

  it("W-R02b (Bug 1): berücksichtigt beginnAm als Fallback für gueltigAb in laufKundenAusStoreLaden", async () => {
    const inst = await frischeInstanz(wurzel);
    await inst.store.setJSON("zahlung:zustand", {
      betreiberdaten: {
        firma: "Synthetik Abrechnung GmbH",
        anschrift: "Musterstrasse 1\n10115 Berlin",
        ustId: "DE123456789",
        bankname: "Musterbank AG",
        iban: SYNTH_IBAN,
        bic: "COBADEFFXXX",
        email: "abrechnung@beispiel.invalid",
        steuersatz: 19,
        zahlungsziel: 14,
        kleinunternehmer: false,
      },
    });

    // Zwei Verträge über Excel-V4-Import anlegen (speichert beginnAm, nicht gueltigAb)
    const xlsx = baueSynthetischeV4Xlsx({
      Kunden: {
        kopf: ["Kunden-ID", "Firma", "PLZ", "CENTRIC Betriebs-ID", "Raum"],
        zeilen: [
          ["K-B1", "Start Januar GmbH", "10115", "m-b1-jan", "r-b1"],
          ["K-B2", "Start Juni GmbH", "20095", "m-b2-jun", "r-b1"],
        ],
      },
      Vertraege: {
        kopf: ["Vertrags-ID", "Kunden-ID", "CENTRIC Betriebs-ID", "Tarif", "Status", "Beginn", "Raum"],
        zeilen: [
          ["V-B1", "K-B1", "m-b1-jan", "basis", "aktiv", "2027-01-01", "r-b1"],
          ["V-B2", "K-B2", "m-b2-jun", "basis", "aktiv", "2027-06-01", "r-b1"],
        ],
      },
    });
    const { res: rVor, json: jVor } = await vorschauErstellen(inst.handler, xlsx);
    expect(rVor.status).toBe(200);
    const rImp = await inst.handler(baueReq("/api/abrechnung/excel-import", {
      body: { aktion: "uebernehmen", modus: "test", vorschauId: jVor.daten.vorschauId, vorschauBestaetigt: true },
    }));
    expect(rImp.status).toBe(200);

    // Zusätzliche Randfälle direkt anlegen:
    // - m-b3-pref: gueltigAb (2027-01-01) hat Vorrang vor beginnAm (2027-06-01) -> in 2027-02 enthalten
    // - m-b4-leer: leeres/Whitespace-gueltigAb fällt auf beginnAm (2027-06-01) zurück -> in 2027-02 übersprungen
    const vertraege = await inst.store.get(VERTRAEGE_KEY, { type: "json" });
    await inst.store.setJSON(VERTRAEGE_KEY, [
      ...vertraege,
      { vertragId: "V-B3", vertragsId: "V-B3", kundenNr: "K-B3", mandantId: "m-b3-pref", status: "aktiv", gueltigAb: "2027-01-01", beginnAm: "2027-06-01", raum: "r-b1" },
      { vertragId: "V-B4", vertragsId: "V-B4", kundenNr: "K-B4", mandantId: "m-b4-leer", status: "aktiv", gueltigAb: "   ", beginnAm: "2027-06-01", raum: "r-b1" },
    ]);

    const laufVorlage = {
      ustSatz: 19,
      positionen: [{ text: "CENTRIC Basis (Test)", mengeZahl: 1, einzelCent: 8900 }],
    };

    const rFeb = await inst.handler(baueReq("/api/abrechnung/rechnungslauf", {
      body: { aktion: "starten", modus: "test", monat: "2027-02", abrechnungstag: 1, rechnungVorlage: laufVorlage },
    }));
    const jFeb = await rFeb.json();
    expect(rFeb.status).toBe(200);
    expect(jFeb.daten.erstellt).toBe(2);
    expect(jFeb.daten.fehler).toBe(0);
    const febMandanten = jFeb.daten.monate[0].eintraege.map((e) => e.mandantId).sort();
    expect(febMandanten).toEqual(["m-b1-jan", "m-b3-pref"]);

    const rJun = await inst.handler(baueReq("/api/abrechnung/rechnungslauf", {
      body: { aktion: "starten", modus: "test", monat: "2027-06", abrechnungstag: 1, rechnungVorlage: laufVorlage },
    }));
    const jJun = await rJun.json();
    expect(rJun.status).toBe(200);
    expect(jJun.daten.erstellt).toBe(4);
    expect(jJun.daten.fehler).toBe(0);
    const junMandanten = jJun.daten.monate[0].eintraege.map((e) => e.mandantId).sort();
    expect(junMandanten).toEqual(["m-b1-jan", "m-b2-jun", "m-b3-pref", "m-b4-leer"]);
  });

  it("W-R02b (Bug 2): rollt Einzel-Key, migrierte Keys und Index bei Schreibfehler in excelVorschauFn sauber zurück", async () => {
    const storeDir = path.join(wurzel, "centric");
    const einzelDateien = async () => (await readdir(storeDir)).filter((f) => f.startsWith("abr%3Avorschau%3A") && f.endsWith(".json"));

    // Fall A: Fehler beim Schreiben des Index löscht zuvor angelegten Einzel-Key (kein Verwaister)
    let failIndex = true;
    const instA = await frischeInstanz(wurzel, (real) => ({
      get: (k, o) => real.get(k, o),
      delete: (k) => real.delete(k),
      setJSON: async (k, v, o) => {
        if (k === VORSCHAU_INDEX_KEY && failIndex) {
          failIndex = false;
          throw new Error("simulierter index-fehler");
        }
        return real.setJSON(k, v, o);
      },
    }));
    const { res: rA, json: jA } = await vorschauErstellen(instA.handler, standardXlsx());
    expect(rA.status).toBe(503);
    expect(jA.code).toBe("EXCEL_IMPORT_SPEICHERFEHLER");
    expect(await einzelDateien()).toEqual([]);
    expect(await instA.store.get(VORSCHAU_INDEX_KEY, { type: "json" })).toBeNull();

    // Fall B: Index-Fehler + fehlgeschlagenes Delete -> 503 EXCEL_IMPORT_ROLLBACK_FEHLER ohne unbehandelten Fehler
    const dirB = await mkdtemp(path.join(tmpdir(), "centric-wr02b-rb-"));
    try {
      const instB = await frischeInstanz(dirB, (real) => ({
        get: (k, o) => real.get(k, o),
        delete: async () => { throw new Error("simulierter delete-fehler"); },
        setJSON: async (k, v, o) => {
          if (k === VORSCHAU_INDEX_KEY) throw new Error("simulierter index-fehler");
          return real.setJSON(k, v, o);
        },
      }));
      const { res: rB, json: jB } = await vorschauErstellen(instB.handler, standardXlsx());
      expect(rB.status).toBe(503);
      expect(jB.code).toBe("EXCEL_IMPORT_ROLLBACK_FEHLER");
    } finally {
      await rm(dirB, { recursive: true, force: true });
    }

    // Fall C: Legacy-Migration + Fehler beim Leeren der Alt-Map rollt Migration, Einzel-Key und Index zurück
    const dirC = await mkdtemp(path.join(tmpdir(), "centric-wr02b-leg-"));
    try {
      const instSeed = await frischeInstanz(dirC);
      const { res: rSeed, json: jSeed } = await vorschauErstellen(instSeed.handler, standardXlsx());
      expect(rSeed.status).toBe(200);
      const seedEintrag = await instSeed.store.get(`${VORSCHAU_EINZEL_PRAEFIX}${jSeed.daten.vorschauId}`, { type: "json" });
      await instSeed.store.delete(`${VORSCHAU_EINZEL_PRAEFIX}${jSeed.daten.vorschauId}`);
      await instSeed.store.delete(VORSCHAU_INDEX_KEY);
      const legacySnapshot = { vor_leg_rb: seedEintrag };
      await instSeed.store.setJSON(VORSCHAU_KEY, legacySnapshot);

      const instC = await frischeInstanz(dirC, (real) => ({
        get: (k, o) => real.get(k, o),
        delete: (k) => real.delete(k),
        setJSON: async (k, v, o) => {
          if (k === VORSCHAU_KEY) throw new Error("simulierter legacy-fehler");
          return real.setJSON(k, v, o);
        },
      }));
      const { res: rC, json: jC } = await vorschauErstellen(instC.handler, standardXlsx());
      expect(rC.status).toBe(503);
      expect(jC.code).toBe("EXCEL_IMPORT_SPEICHERFEHLER");
      const filesC = (await readdir(path.join(dirC, "centric"))).filter((f) => f.startsWith("abr%3Avorschau%3A") && f.endsWith(".json"));
      expect(filesC).toEqual([]);
      expect(await instC.store.get(VORSCHAU_INDEX_KEY, { type: "json" })).toBeNull();
      expect(await instC.store.get(VORSCHAU_KEY, { type: "json" })).toEqual(legacySnapshot);
    } finally {
      await rm(dirC, { recursive: true, force: true });
    }
  });
});
