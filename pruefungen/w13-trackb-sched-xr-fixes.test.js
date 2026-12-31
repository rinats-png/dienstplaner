/* ==========================================================================
   Wave 13B — Track B Scheduler, XRechnung & Excel Fixes (#5–#11)

   Prüft alle 7 Fixes mit ausschließlich synthetischen Daten:
     1. P1 SCHEDULER-STALE-WORKER-OVERWRITE (post-write checkpoint + finally lease guard)
     2. P2 SCHEDULER-EMPTY-STATUS (leere Monate kunden: [] werden abgeschlossen + Parität)
     3. P1 XRECHNUNG-STEUERNR (PartyTaxScheme FC bei bt.steuernummer neben VAT)
     4. P1 XRECHNUNG-ALLOWANCE (BG-20 AllowanceCharge je rabattierter Steuergruppe)
     5. P1 XRECHNUNG-STRICT-GAPS (BR-DE-5 kontaktName, BR-DE-7 email, BR-DE-23-a iban ohne Mandat)
     6. P2 XRECHNUNG-NEG-PRICE (BR-27: negative einzelCent -> AllowanceCharge, nie negatives PriceAmount)
     7. P2 EXCEL-SERIAL-DATE (1900-Epoche inkl. Schaltjahrfehler 60, styles.xml, date1904 & Legacy-Vorschau)
   ========================================================================== */
import { deflateRawSync, crc32 } from "node:zlib";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  RECHNUNGSLAUF_TEST_KEY,
  RECHNUNGSLAUF_STATUS,
  rechnungslaufAusfuehren,
  einzelKundeWiederholen,
} from "../server/lib/abrechnung/rechnungslauf-planer.mjs";
import {
  XRechnungValidierungsFehler,
  xrechnungXmlErzeugen,
} from "../server/lib/abrechnung/rechnung-pdf-erechnung.mjs";
import { testrechnungSummenBerechnen } from "../server/lib/testrechnung-html.mjs";
import {
  excelSerienDatumZuIso,
  excelV4ImportVorschau,
} from "../server/lib/abrechnung/excel-v4-import.mjs";

const WIRT = "127.0.0.1:3000";
const FEST_ISO = "2026-12-28T14:30:00.000Z";
const SYNTH_SECRET = "0".repeat(32);

function memoryStore(initial = {}) {
  const map = new Map(Object.entries(initial).map(([k, v]) => [k, structuredClone(v)]));
  return {
    async get(key) {
      return map.has(key) ? structuredClone(map.get(key)) : null;
    },
    async setJSON(key, value) {
      map.set(key, structuredClone(value));
    },
  };
}

function vollRechnung(extra = {}) {
  const baseBetreiber = {
    firma: "CENTRIC Dienstplanung",
    strasse: "Hauptstraße 10",
    plz: "10115",
    ort: "Berlin",
    land: "DE",
    ustId: "DE123456789",
    ustIdBestaetigt: true,
    steuernummer: "30/123/45678",
    steuernummerBestaetigt: true,
    iban: "DE89370400440532013000",
    bic: "COBADEFFXXX",
    email: "abrechnung@betrieb.example",
    kontaktName: "Buchhaltung Team",
    telefon: "+49 30 000000",
  };
  return {
    nummer: "RE-2026-1301",
    art: "rechnung",
    status: "offen",
    istTestrechnung: false,
    datum: "2026-12-28",
    faellig: "2027-01-11",
    monat: "2026-12",
    mandantId: "m-nord",
    vertragId: "v-1301",
    mandant: "Objektschutz Nord GmbH",
    strasse: "Musterstraße 1",
    plz: "20095",
    ort: "Hamburg",
    land: "DE",
    empfaengerEmail: "rechnungen@nord.example",
    steuersatz: 19,
    positionen: [
      { text: "Basistarif", menge: "1", einzelCent: 10000, steuersatz: 19 },
    ],
    ...extra,
    betreiber: { ...baseBetreiber, ...(extra.betreiber || {}) },
  };
}

function xmlEscapeMini(s) {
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

function baueXlsx(blaetter, { stylesXml = null, date1904 = false } = {}) {
  const shared = [];
  const sharedIdx = new Map();
  const holeShared = (txt) => {
    const s = String(txt);
    if (!sharedIdx.has(s)) {
      sharedIdx.set(s, shared.length);
      shared.push(s);
    }
    return sharedIdx.get(s);
  };

  const sheetFiles = [];
  const sheetNodes = [];
  const relNodes = [];
  let idx = 1;
  for (const [name, def] of Object.entries(blaetter)) {
    const rid = `rId${idx}`;
    const target = `worksheets/sheet${idx}.xml`;
    sheetNodes.push(`<sheet name="${xmlEscapeMini(name)}" sheetId="${idx}" r:id="${rid}"/>`);
    relNodes.push(`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${target}"/>`);
    const rows = [def.kopf, ...def.zeilen];
    const rowXml = rows.map((row, rIdx) => {
      const cells = row.map((wert, cIdx) => {
        const ref = `${spaltenName(cIdx)}${rIdx + 1}`;
        const v = wert && typeof wert === "object" && "v" in wert ? wert.v : wert;
        const sAttr = wert && typeof wert === "object" && wert.s !== undefined ? ` s="${wert.s}"` : "";
        if (v === null || v === undefined || v === "") return "";
        if (typeof v === "number") return `<c r="${ref}"${sAttr}><v>${v}</v></c>`;
        return `<c r="${ref}" t="s"${sAttr}><v>${holeShared(v)}</v></c>`;
      }).filter(Boolean).join("");
      return `<row r="${rIdx + 1}">${cells}</row>`;
    }).join("");
    sheetFiles.push({
      name: `xl/${target}`,
      inhalt: `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml}</sheetData></worksheet>`,
    });
    idx += 1;
  }

  const wbPr = date1904 ? `<workbookPr date1904="1"/>` : "";
  const eintraege = [
    {
      name: "xl/workbook.xml",
      inhalt: `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${wbPr}<sheets>${sheetNodes.join("")}</sheets></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      inhalt: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relNodes.join("")}</Relationships>`,
    },
    {
      name: "xl/sharedStrings.xml",
      inhalt: `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${shared.map((s) => `<si><t>${xmlEscapeMini(s)}</t></si>`).join("")}</sst>`,
    },
    ...sheetFiles,
  ];
  if (stylesXml) {
    eintraege.push({ name: "xl/styles.xml", inhalt: stylesXml });
  }
  return baueZip(eintraege);
}

describe("Wave 13B #5–#6: Rechnungslauf-Planer (Stale Worker & Empty Month)", () => {
  it("#5 SCHEDULER-STALE-WORKER-OVERWRITE: veralteter Worker überschreibt weder abgeschlossenen Kunden noch Lease/Status des Nachfolgers", async () => {
    const store = memoryStore();
    const kunden = [
      { raum: "raum-a", mandantId: "m1" },
      { raum: "raum-a", mandantId: "m2" },
    ];
    let ausnahmen = 0;

    const erg = await rechnungslaufAusfuehren(store, {
      modus: "test",
      monat: "2027-05",
      jetzt: "2027-05-01T08:00:00.000Z",
      kunden,
      ausfuehrungsId: "rl_stale",
      ausnahmeFn: async () => { ausnahmen += 1; },
      rechnungErstellenFn: async (k) => {
        if (k.mandantId === "m1") {
          // Simuliert Übernahme durch Nachfolger-Worker mit neuer Lease und bereits abgeschlossenem m1.
          const doc = await store.get(RECHNUNGSLAUF_TEST_KEY);
          doc.laeufe["2027-05"].ausfuehrungsId = "rl_fresh";
          doc.laeufe["2027-05"].lease = { ausfuehrungsId: "rl_fresh", gehaltenSeit: "2027-05-01T08:11:00.000Z" };
          doc.laeufe["2027-05"].status = RECHNUNGSLAUF_STATUS.IN_ARBEIT;
          doc.laeufe["2027-05"].kunden["raum-a::m1"].status = RECHNUNGSLAUF_STATUS.ERSTELLT;
          doc.laeufe["2027-05"].kunden["raum-a::m1"].rechnungsNr = "RE-FRESH-001";
          await store.setJSON(RECHNUNGSLAUF_TEST_KEY, doc);
          return { ok: false, code: "STALE_FEHLER", fehler: "Später Fehler darf nicht überschreiben." };
        }
        throw new Error("m2 darf nach Lease-Verlust nicht mehr gestartet werden");
      },
    });

    expect(erg.ok).toBe(true);
    expect(erg.abgebrochen).toBe(true);
    expect(erg.monate[0].abgeschlossen).toBe(false);
    expect(erg.fehler).toBe(0);
    expect(ausnahmen).toBe(0);

    const nach = await store.get(RECHNUNGSLAUF_TEST_KEY);
    const lauf = nach.laeufe["2027-05"];
    expect(lauf.lease).toEqual({ ausfuehrungsId: "rl_fresh", gehaltenSeit: "2027-05-01T08:11:00.000Z" });
    expect(lauf.status).toBe(RECHNUNGSLAUF_STATUS.IN_ARBEIT);
    expect(lauf.kunden["raum-a::m1"].status).toBe(RECHNUNGSLAUF_STATUS.ERSTELLT);
    expect(lauf.kunden["raum-a::m1"].rechnungsNr).toBe("RE-FRESH-001");
    expect(lauf.kunden["raum-a::m2"].status).toBe(RECHNUNGSLAUF_STATUS.OFFEN);
  });

  it("#6 SCHEDULER-EMPTY-STATUS: leerer Lauf (kunden: []) wird abgeschlossen und hält monate[0].abgeschlossen konsistent", async () => {
    const store = memoryStore();
    const erg = await rechnungslaufAusfuehren(store, {
      modus: "test",
      monat: "2027-06",
      jetzt: "2027-06-01T08:00:00.000Z",
      kunden: [],
      rechnungErstellenFn: async () => ({ ok: true, rechnungsNr: "NEVER" }),
    });

    expect(erg.ok).toBe(true);
    expect(erg.monate[0].abgeschlossen).toBe(true);
    const stand = await store.get(RECHNUNGSLAUF_TEST_KEY);
    expect(stand.laeufe["2027-06"].status).toBe("abgeschlossen");
    expect(stand.laeufe["2027-06"].abgeschlossenAm).toBe("2027-06-01T08:00:00.000Z");
    expect(stand.laeufe["2027-06"].lease).toBeNull();
    expect(stand.letzterAbgeschlossenerMonat).toBe("2027-06");

    // Bei ausschließlich ungültigen Kundeneinträgen bleibt der Lauf fail-closed offen und abgeschlossen=false.
    const storeUngueltig = memoryStore();
    const ergUng = await rechnungslaufAusfuehren(storeUngueltig, {
      modus: "test",
      monat: "2027-07",
      jetzt: "2027-07-01T08:00:00.000Z",
      kunden: [{ raum: "", mandantId: "bad" }],
      rechnungErstellenFn: async () => ({ ok: true, rechnungsNr: "NEVER" }),
    });
    expect(ergUng.ungueltigeKunden).toBe(1);
    expect(ergUng.monate[0].abgeschlossen).toBe(false);
    const standUng = await storeUngueltig.get(RECHNUNGSLAUF_TEST_KEY);
    expect(standUng.laeufe["2027-07"].status).toBe(RECHNUNGSLAUF_STATUS.OFFEN);
  });

  it("Review-Follow-up P1: einzelKundeWiederholen überschreibt bei Lease-Verlust oder abgeschlossenem Kunden weder Zustand noch Warteschlange", async () => {
    const store = memoryStore({
      [RECHNUNGSLAUF_TEST_KEY]: {
        version: 1,
        letzterAbgeschlossenerMonat: null,
        laeufe: {
          "2027-08": {
            monat: "2027-08",
            modus: "test",
            ausfuehrungsId: "rl_init",
            status: "teilweise_fehlerhaft",
            gestartetAm: "2027-08-01T08:00:00.000Z",
            abgeschlossenAm: null,
            lease: null,
            kunden: {
              "raum-a::m1": {
                raum: "raum-a",
                mandantId: "m1",
                status: RECHNUNGSLAUF_STATUS.FEHLER,
                ausfuehrungsId: "rl_init",
                rechnungsNr: null,
                fehlerCode: "NETZ",
                fehler: "Temp",
                wiederholbar: true,
                versuche: 1,
                aktualisiertAm: "2027-08-01T08:00:00.000Z",
              },
            },
          },
        },
      },
    });
    let ausnahmen = 0;
    const ergLease = await einzelKundeWiederholen(store, {
      modus: "test",
      monat: "2027-08",
      jetzt: "2027-08-01T08:05:00.000Z",
      kunde: { raum: "raum-a", mandantId: "m1" },
      ausfuehrungsId: "rl_old_retry",
      ausnahmeFn: async () => { ausnahmen += 1; },
      rechnungErstellenFn: async () => {
        const doc = await store.get(RECHNUNGSLAUF_TEST_KEY);
        doc.laeufe["2027-08"].lease = { ausfuehrungsId: "rl_new_owner", gehaltenSeit: "2027-08-01T08:06:00.000Z" };
        doc.laeufe["2027-08"].status = RECHNUNGSLAUF_STATUS.IN_ARBEIT;
        doc.laeufe["2027-08"].kunden["raum-a::m1"].status = RECHNUNGSLAUF_STATUS.ERSTELLT;
        doc.laeufe["2027-08"].kunden["raum-a::m1"].rechnungsNr = "RE-NEW-1";
        await store.setJSON(RECHNUNGSLAUF_TEST_KEY, doc);
        return { ok: false, code: "STALE_ERR", fehler: "Spät" };
      },
    });
    expect(ergLease).toMatchObject({ ok: false, status: 409, code: "LEASE_VERLOREN" });
    expect(ausnahmen).toBe(0);
    const nachLease = await store.get(RECHNUNGSLAUF_TEST_KEY);
    expect(nachLease.laeufe["2027-08"].lease.ausfuehrungsId).toBe("rl_new_owner");
    expect(nachLease.laeufe["2027-08"].status).toBe(RECHNUNGSLAUF_STATUS.IN_ARBEIT);
    expect(nachLease.laeufe["2027-08"].kunden["raum-a::m1"].rechnungsNr).toBe("RE-NEW-1");
  });

  it("Wave 14 Follow-up P3: einzelKundeWiederholen liefert 409 KUNDE_FEHLT bei fehlendem Kundenstand trotz aktiver Lease", async () => {
    const store = memoryStore({
      [RECHNUNGSLAUF_TEST_KEY]: {
        version: 1,
        letzterAbgeschlossenerMonat: null,
        laeufe: {
          "2027-09": {
            monat: "2027-09",
            modus: "test",
            ausfuehrungsId: "rl_init",
            status: "teilweise_fehlerhaft",
            gestartetAm: "2027-09-01T08:00:00.000Z",
            abgeschlossenAm: null,
            lease: null,
            kunden: {
              "raum-a::m1": {
                raum: "raum-a",
                mandantId: "m1",
                status: RECHNUNGSLAUF_STATUS.FEHLER,
                ausfuehrungsId: "rl_init",
                rechnungsNr: null,
                fehlerCode: "NETZ",
                fehler: "Temp",
                wiederholbar: true,
                versuche: 1,
                aktualisiertAm: "2027-09-01T08:00:00.000Z",
              },
            },
          },
        },
      },
    });
    let ausnahmen = 0;
    const erg = await einzelKundeWiederholen(store, {
      modus: "test",
      monat: "2027-09",
      jetzt: "2027-09-01T08:05:00.000Z",
      kunde: { raum: "raum-a", mandantId: "m1" },
      ausfuehrungsId: "rl_missing_stand",
      ausnahmeFn: async () => { ausnahmen += 1; },
      rechnungErstellenFn: async () => {
        const doc = await store.get(RECHNUNGSLAUF_TEST_KEY);
        delete doc.laeufe["2027-09"].kunden["raum-a::m1"];
        await store.setJSON(RECHNUNGSLAUF_TEST_KEY, doc);
        return { ok: true, rechnungsNr: "RE-GHOST-1" };
      },
    });
    expect(erg).toMatchObject({
      ok: false,
      status: 409,
      code: "KUNDE_FEHLT",
      monat: "2027-09",
      raum: "raum-a",
      mandantId: "m1",
    });
    expect(ausnahmen).toBe(0);
    const nach = await store.get(RECHNUNGSLAUF_TEST_KEY);
    expect(nach.laeufe["2027-09"].lease).toBeNull();
    expect(nach.laeufe["2027-09"].kunden["raum-a::m1"]).toBeUndefined();
  });
});

describe("Wave 13B #7–#10: XRechnung 3.0 Fixes", () => {
  it("#7 XRECHNUNG-STEUERNR: gibt bei beiden Kennungen im Inland nur VAT (BT-31) und ohne USt-IdNr. nur FC (BT-32) aus", () => {
    const beide = xrechnungXmlErzeugen(vollRechnung(), { modus: "produktiv" });
    expect(beide.xml).toContain("<cbc:CompanyID>DE123456789</cbc:CompanyID>\n        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>");
    expect(beide.xml).not.toContain("<cac:TaxScheme><cbc:ID>FC</cbc:ID></cac:TaxScheme>");
    const nurStNr = xrechnungXmlErzeugen(vollRechnung({ betreiber: { ustId: "", steuernummer: "30/123/45678" } }), { modus: "produktiv" });
    expect(nurStNr.xml).toContain("<cbc:CompanyID>30/123/45678</cbc:CompanyID>\n        <cac:TaxScheme><cbc:ID>FC</cbc:ID></cac:TaxScheme>");
    const supplierBlock = nurStNr.xml.match(/<cac:AccountingSupplierParty>[\s\S]*?<\/cac:AccountingSupplierParty>/)[0];
    expect(supplierBlock).not.toContain("<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>");
  });

  it("#8 XRECHNUNG-ALLOWANCE: emittiert BG-20 AllowanceCharge je rabattierter Steuergruppe in gültiger UBL-Reihenfolge", () => {
    const erg = xrechnungXmlErzeugen(vollRechnung({
      rabattCent: 1500,
      rabattText: "Treuerabatt",
      positionen: [
        { text: "Leistung 19%", menge: "1", einzelCent: 10000, steuersatz: 19 },
        { text: "Leistung 0%", menge: "1", einzelCent: 5000, steuersatz: 0 },
      ],
    }), { modus: "produktiv" });

    // 1500 * 10000 / 15000 = 1000 (S 19%), 1500 * 5000 / 15000 = 500 (Z 0%)
    const idxPayTerms = erg.xml.indexOf("</cac:PaymentTerms>");
    const idxAllow = erg.xml.indexOf("<cac:AllowanceCharge>");
    const idxTaxTotal = erg.xml.indexOf("<cac:TaxTotal>");
    expect(idxPayTerms).toBeGreaterThan(-1);
    expect(idxAllow).toBeGreaterThan(idxPayTerms);
    expect(idxAllow).toBeLessThan(idxTaxTotal);

    const blocks = erg.xml.match(/<cac:AllowanceCharge>[\s\S]*?<\/cac:AllowanceCharge>/g) || [];
    expect(blocks).toHaveLength(2);
    expect(erg.xml).toContain("<cbc:ChargeIndicator>false</cbc:ChargeIndicator>\n    <cbc:AllowanceChargeReason>Treuerabatt</cbc:AllowanceChargeReason>\n    <cbc:Amount currencyID=\"EUR\">10.00</cbc:Amount>");
    expect(erg.xml).toContain("<cbc:ChargeIndicator>false</cbc:ChargeIndicator>\n    <cbc:AllowanceChargeReason>Treuerabatt</cbc:AllowanceChargeReason>\n    <cbc:Amount currencyID=\"EUR\">5.00</cbc:Amount>");
    expect(erg.xml).toContain("<cbc:TaxableAmount currencyID=\"EUR\">90.00</cbc:TaxableAmount>");
    expect(erg.xml).toContain("<cbc:TaxableAmount currencyID=\"EUR\">45.00</cbc:TaxableAmount>");
    expect(erg.xml).toContain("<cbc:AllowanceTotalAmount currencyID=\"EUR\">15.00</cbc:AllowanceTotalAmount>");
    expect(erg.summen.netto).toBe("135.00");
  });

  it("#9 XRECHNUNG-STRICT-GAPS: verlangt im strikten Modus BR-DE-5, BR-DE-7 und BR-DE-23-a (IBAN ohne Mandat)", () => {
    expect(() => xrechnungXmlErzeugen(vollRechnung({
      betreiber: { kontaktName: "", email: "", endpointId: "DE123456789", endpointScheme: "9930", iban: "" },
    }), { strict: true })).toThrow(XRechnungValidierungsFehler);

    let err = null;
    try {
      xrechnungXmlErzeugen(vollRechnung({
        betreiber: { kontaktName: "", email: "", endpointId: "DE123456789", endpointScheme: "9930", iban: "" },
      }), { strict: true });
    } catch (e) {
      err = e;
    }
    expect(err.fehlend).toEqual(expect.arrayContaining([
      expect.stringContaining("BR-DE-5"),
      expect.stringContaining("BR-DE-7"),
      expect.stringContaining("BR-DE-23-a"),
    ]));

    // Mit SEPA-Mandatsreferenz + Gläubiger-ID (BR-DE-30) + Schuldner-IBAN (BR-DE-31) ist fehlende Verkäufer-IBAN zulässig
    const mitMandat = xrechnungXmlErzeugen(vollRechnung({
      mandatsRef: "MANDAT-2026-01",
      schuldnerIban: "DE44500105175407324931",
      betreiber: { iban: "", glaeubigerId: "DE98ZZZ09999999999" },
    }), { strict: true });
    expect(mitMandat.en16931).toEqual({ ok: true, fehlend: [] });
  });

  it("#10 XRECHNUNG-NEG-PRICE: bildet negative Einzelpreis-Rabattzeilen als AllowanceCharge ab ohne negatives PriceAmount (BR-27)", () => {
    const erg = xrechnungXmlErzeugen(vollRechnung({
      rabattCent: 500,
      positionen: [
        { text: "Hauptpaket", menge: "1", einzelCent: 10000, steuersatz: 19 },
        { text: "Aktionsabzug", menge: "1", einzelCent: -2000, steuersatz: 19 },
      ],
    }), { modus: "produktiv" });

    expect(erg.xml).not.toMatch(/<cbc:PriceAmount[^>]*>-/);
    expect(erg.xml).toContain("<cbc:AllowanceChargeReason>Aktionsabzug</cbc:AllowanceChargeReason>\n    <cbc:Amount currencyID=\"EUR\">20.00</cbc:Amount>");
    expect(erg.xml).toContain("<cbc:LineExtensionAmount currencyID=\"EUR\">100.00</cbc:LineExtensionAmount>");
    expect(erg.xml).toContain("<cbc:AllowanceTotalAmount currencyID=\"EUR\">25.00</cbc:AllowanceTotalAmount>");
    expect(erg.xml).toContain("<cbc:TaxExclusiveAmount currencyID=\"EUR\">75.00</cbc:TaxExclusiveAmount>");
    expect(erg.xml).toContain("<cbc:TaxableAmount currencyID=\"EUR\">75.00</cbc:TaxableAmount>");
    expect(erg.xml).toContain("<cbc:TaxAmount currencyID=\"EUR\">14.25</cbc:TaxAmount>");
    expect(erg.xml).toContain("<cbc:PayableAmount currencyID=\"EUR\">89.25</cbc:PayableAmount>");

    // Unmöglicher Fall: negativer Einzelpreis + negative Menge -> positiver Gesamtbetrag -> fail-closed XRechnungValidierungsFehler
    expect(() => xrechnungXmlErzeugen(vollRechnung({
      positionen: [
        { text: "Ungültige Zeile", menge: "-1", einzelCent: -1000, steuersatz: 19 },
      ],
    }), { modus: "produktiv" })).toThrow(XRechnungValidierungsFehler);

    // Negativ-only-Rechnung (0 verbleibende Zeilen) -> fail-closed XRechnungValidierungsFehler (BR-16)
    expect(() => xrechnungXmlErzeugen(vollRechnung({
      positionen: [
        { text: "Nur Abzug", menge: "1", einzelCent: -1000, steuersatz: 19 },
      ],
    }), { modus: "produktiv" })).toThrow(XRechnungValidierungsFehler);

    // Negativ-only-CreditNote (381) -> wird normiert als positive CreditNoteLine + Summen emittiert (BR-16/BR-27)
    const creditNote = xrechnungXmlErzeugen(vollRechnung({
      art: "storno",
      bezug: "RE-2026-1300",
      positionen: [
        { text: "Nur Abzug", menge: "1", einzelCent: -1000, steuersatz: 19 },
      ],
    }), { strict: true });
    expect(creditNote.xml).toContain("<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>");
    expect(creditNote.xml).toContain("<cac:CreditNoteLine>");
    expect(creditNote.xml).not.toMatch(/<cbc:PriceAmount[^>]*>-/);
    expect(creditNote.xml).not.toContain("<cac:AllowanceCharge>");
    expect(creditNote.summen).toEqual({
      zeilenSumme: "10.00",
      rabatt: "0.00",
      netto: "10.00",
      steuer: "1.90",
      brutto: "11.90",
    });

    // Whitespace-rabattText fällt sauber auf "Rabatt" zurück
    const leerGrund = xrechnungXmlErzeugen(vollRechnung({
      rabattCent: 500,
      rabattText: "   ",
    }), { modus: "produktiv" });
    expect(leerGrund.xml).toContain("<cbc:AllowanceChargeReason>Rabatt</cbc:AllowanceChargeReason>");

    // Leere Positionen + rabattCent > 0: im Entwurf wird Rabatt auf 0.00 gekappt (kein BR-CO-13-Bruch), im strikten Modus abgewiesen (BR-16)
    const leerPos = xrechnungXmlErzeugen(vollRechnung({
      istTestrechnung: true,
      positionen: [],
      rabattCent: 500,
    }));
    expect(leerPos.en16931.ok).toBe(false);
    expect(leerPos.en16931.fehlend).toEqual(expect.arrayContaining([expect.stringContaining("BR-16")]));
    expect(leerPos.summen).toEqual({
      zeilenSumme: "0.00",
      rabatt: "0.00",
      netto: "0.00",
      steuer: "0.00",
      brutto: "0.00",
    });
    expect(leerPos.xml).not.toContain("<cac:AllowanceCharge>");
    expect(leerPos.xml).not.toContain("<cbc:AllowanceTotalAmount");
    expect(() => xrechnungXmlErzeugen(vollRechnung({
      positionen: [],
      rabattCent: 500,
    }), { modus: "produktiv" })).toThrow(XRechnungValidierungsFehler);
  });

  it("Wave 14 Follow-up P3: dokumentiertes summen-vs-XML-Verhalten, BR-DE-16 und IBAN-Syntax (ohne neue Pflichtfelder für gültige Altdaten)", () => {
    // summen.zeilenSumme/rabatt bleiben Rohwerte; XML gliedert negative Zeilen nach BR-27 in AllowanceCharge um
    const erg = xrechnungXmlErzeugen(vollRechnung({
      rabattCent: 500,
      positionen: [
        { text: "Hauptpaket", menge: "1", einzelCent: 10000, steuersatz: 19 },
        { text: "Aktionsabzug", menge: "1", einzelCent: -2000, steuersatz: 19 },
      ],
    }), { modus: "produktiv" });
    expect(erg.summen).toEqual({
      zeilenSumme: "80.00",
      rabatt: "5.00",
      netto: "75.00",
      steuer: "14.25",
      brutto: "89.25",
    });
    expect(erg.xml).toContain("<cbc:LineExtensionAmount currencyID=\"EUR\">100.00</cbc:LineExtensionAmount>");
    expect(erg.xml).toContain("<cbc:AllowanceTotalAmount currencyID=\"EUR\">25.00</cbc:AllowanceTotalAmount>");

    // BR-DE-16: weder ustId noch steuernummer -> fail-closed im strikten Modus (auch bei Whitespace-ustId)
    let errSteuer = null;
    try {
      xrechnungXmlErzeugen(vollRechnung({ betreiber: { ustId: "   ", steuernummer: "" } }), { strict: true });
    } catch (e) {
      errSteuer = e;
    }
    expect(errSteuer).toBeInstanceOf(XRechnungValidierungsFehler);
    expect(errSteuer.fehlend).toEqual(expect.arrayContaining([expect.stringContaining("BR-DE-16")]));

    // Nur Steuernummer (ohne USt-IdNr.) bleibt für gültige Altdaten/Kleinunternehmer zulässig
    const nurSteuernr = xrechnungXmlErzeugen(vollRechnung({ betreiber: { ustId: "", steuernummer: "30/123/45678" } }), { strict: true });
    expect(nurSteuernr.en16931).toEqual({ ok: true, fehlend: [] });

    // IBAN-Syntax (MOD-97): ungültige IBAN wird im strikten Modus abgewiesen (auch mit Mandat) und im Entwurf nicht emittiert
    let errIban = null;
    try {
      xrechnungXmlErzeugen(vollRechnung({ mandatsRef: "MANDAT-2026-01", betreiber: { iban: "DE00370400440532013000" } }), { strict: true });
    } catch (e) {
      errIban = e;
    }
    expect(errIban).toBeInstanceOf(XRechnungValidierungsFehler);
    expect(errIban.fehlend).toEqual(expect.arrayContaining([expect.stringContaining("IBAN-Syntax")]));

    const entwurfBadIban = xrechnungXmlErzeugen(vollRechnung({ betreiber: { iban: "DE00370400440532013000" } }));
    expect(entwurfBadIban.en16931.ok).toBe(false);
    expect(entwurfBadIban.en16931.fehlend).toEqual(expect.arrayContaining([expect.stringContaining("IBAN-Syntax")]));
    expect(entwurfBadIban.xml).not.toContain("<cac:PayeeFinancialAccount>");

    // Gültige IBAN mit Leerzeichen/Kleinbuchstaben wird normalisiert übernommen
    const normIban = xrechnungXmlErzeugen(vollRechnung({ betreiber: { iban: "de89 3704 0044 0532 0130 00" } }), { strict: true });
    expect(normIban.xml).toContain("<cbc:ID>DE89370400440532013000</cbc:ID>");
  });
});

describe("Wave 13B #11: Excel-Seriendatum (1900-Epoche inkl. Schaltjahr-Bug)", () => {
  let wurzel;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse(FEST_ISO));
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w13b-excel-"));
  });

  afterEach(async () => {
    vi.useRealTimers();
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
    wurzel = null;
  });

  it("konvertiert Seriennummern in excelSerienDatumZuIso inkl. 1900-Bug und 1904-Option", () => {
    expect(excelSerienDatumZuIso(46023)).toBe("2026-01-01");
    expect(excelSerienDatumZuIso("46023")).toBe("2026-01-01");
    expect(excelSerienDatumZuIso(46023.75)).toBe("2026-01-01");
    expect(excelSerienDatumZuIso(25569)).toBe("1970-01-01");
    expect(excelSerienDatumZuIso(1)).toBe("1900-01-01");
    expect(excelSerienDatumZuIso(59)).toBe("1900-02-28");
    expect(excelSerienDatumZuIso(60)).toBeNull();
    expect(excelSerienDatumZuIso(61)).toBe("1900-03-01");
    expect(excelSerienDatumZuIso(0)).toBeNull();
    expect(excelSerienDatumZuIso(-5)).toBeNull();
    expect(excelSerienDatumZuIso(44561, { date1904: true })).toBe("2026-01-01");
    expect(excelSerienDatumZuIso(2026, { plausibel: true })).toBeNull();
    expect(excelSerienDatumZuIso("2026", { plausibel: true })).toBeNull();
    expect(excelSerienDatumZuIso(25569, { plausibel: true })).toBe("1970-01-01");
    expect(excelSerienDatumZuIso(73415, { plausibel: true })).toBe("2100-12-31");
    expect(excelSerienDatumZuIso(73416, { plausibel: true })).toBeNull();
  });

  it("konvertiert numerische Excel-Daten in V4-Vorschau (mit und ohne styles.xml) sowie in abrechnung.mjs", async () => {
    const stylesXml = `<?xml version="1.0" encoding="UTF-8"?>
      <styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <numFmts count="1"><numFmt numFmtId="164" formatCode="dd.mm.yyyy"/></numFmts>
        <cellXfs count="3">
          <xf numFmtId="0"/>
          <xf numFmtId="14"/>
          <xf numFmtId="164"/>
        </cellXfs>
      </styleSheet>`;
    const buf = baueXlsx({
      Kunden: {
        kopf: ["Kunden-ID", "Firma", "PLZ", "CENTRIC Betriebs-ID", "Raum"],
        zeilen: [["K-1301", "Muster GmbH", "10115", "m-1301", "r-1301"]],
      },
      Vertraege: {
        kopf: ["Vertrags-ID", "Kunden-ID", "CENTRIC Betriebs-ID", "Tarif", "Status", "Beginn", "Raum"],
        zeilen: [
          ["V-1301", "K-1301", "m-1301", "basis", "aktiv", { v: 46023, s: 1 }, "r-1301"],
          ["V-1302", "K-1301", "m-1301", "team", "aktiv", 46024, "r-1301"],
        ],
      },
    }, { stylesXml });

    const vorschau = excelV4ImportVorschau(buf);
    expect(vorschau.ok).toBe(true);
    expect(vorschau.blaetter.Vertraege.eintraege[0].Beginn).toBe("2026-01-01");
    expect(vorschau.blaetter.Vertraege.eintraege[1].Beginn).toBe("2026-01-02");

    // Explizit datumsformatierte Zelle mit Seriennummer 1 bleibt 1900-01-01; ungestylte Jahreszahl 2026 bleibt roh.
    const bufEdge = baueXlsx({
      Vertraege: {
        kopf: ["Vertrags-ID", "Kunden-ID", "CENTRIC Betriebs-ID", "Tarif", "Status", "Beginn", "Raum"],
        zeilen: [
          ["V-1303", "K-1301", "m-1301", "team", "aktiv", { v: 1, s: 1 }, "r-1301"],
          ["V-1304", "K-1301", "m-1301", "team", "aktiv", 2026, "r-1301"],
        ],
      },
    }, { stylesXml });
    const vorschauEdge = excelV4ImportVorschau(bufEdge);
    expect(vorschauEdge.blaetter.Vertraege.eintraege[0].Beginn).toBe("1900-01-01");
    expect(vorschauEdge.blaetter.Vertraege.eintraege[1].Beginn).toBe(2026);

    // End-to-End über server/funktionen/abrechnung.mjs inkl. Seriennummer in gespeicherter Vorschau
    vi.resetModules();
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = SYNTH_SECRET;
    const { getStore } = await import("../server/lib/ablage.mjs");
    const { erzeugeAbrechnungHandler } = await import("../server/funktionen/abrechnung.mjs");
    const store = getStore({ name: "centric", consistency: "strong" });
    const handler = erzeugeAbrechnungHandler({
      store,
      jetztIso: FEST_ISO,
      sitzungLesenFn: async () => ({ sitzung: { rolle: "betreiber", konto: "k-betr", zweifaktor: true } }),
      sitzungBeendenFn: async () => {},
      merkmalAusFn: () => "merkmal-w13b",
      betreiberPflichtFn: () => true,
      faktorPruefFn: async () => ({ aktiv: true }),
      bremseFn: async () => ({ frei: true, wartet: 0 }),
      herkunftFn: (req) => req.headers.get("origin") === `http://${WIRT}`,
      protokollFn: async () => {},
    });

    const req = (body) => new Request(`http://${WIRT}/api/abrechnung/excel-import`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: `http://${WIRT}`, host: WIRT },
      body: JSON.stringify(body),
    });

    const rVor = await handler(req({ aktion: "vorschau", modus: "vorschau", xlsxBase64: buf.toString("base64") }));
    const jVor = await rVor.json();
    expect(rVor.status).toBe(200);
    const rImp = await handler(req({
      aktion: "uebernehmen",
      modus: "test",
      vorschauId: jVor.daten.vorschauId,
      vorschauBestaetigt: true,
    }));
    const jImp = await rImp.json();
    expect(rImp.status).toBe(200);
    expect(jImp.ok).toBe(true);

    const vertraegeDoc = await store.get("abrechnung:vertraege:zustand", { type: "json" });
    expect(vertraegeDoc[0].beginnAm).toBe("2026-01-01");
    expect(vertraegeDoc[1].beginnAm).toBe("2026-01-02");

    // Direkter Alt-Vorschau-Fall: numerischer String "46023" in beginnAm wird ebenfalls in ISO umgewandelt
    const altId = "vor_w13b_legacy";
    await store.setJSON(`abr:vorschau:${altId}`, {
      id: altId,
      erstelltAm: FEST_ISO,
      uebernommen: false,
      vorschau: {
        ok: true,
        quelleHash: "a".repeat(64),
        fehler: [],
        dubletten: [],
        blaetter: {
          Kunden: { eintraege: [{ "Kunden-ID": "K-1399", Firma: "Legacy GmbH", PLZ: "10115", "CENTRIC Betriebs-ID": "m-1399", Raum: "r-1399" }] },
          Vertraege: { eintraege: [{ "Vertrags-ID": "V-1399", "Kunden-ID": "K-1399", "CENTRIC Betriebs-ID": "m-1399", Tarif: "basis", Status: "aktiv", beginnAm: "46023", Raum: "r-1399" }] },
        },
      },
    });
    // Ungültige Seriennummer 60 (1900-02-29) wird fail-closed mit 422 abgewiesen
    const badId = "vor_w13b_bad60";
    await store.setJSON(`abr:vorschau:${badId}`, {
      id: badId,
      erstelltAm: FEST_ISO,
      uebernommen: false,
      vorschau: {
        ok: true,
        quelleHash: "b".repeat(64),
        fehler: [],
        dubletten: [],
        blaetter: {
          Kunden: { eintraege: [{ "Kunden-ID": "K-1398", Firma: "Bad GmbH", PLZ: "10115", "CENTRIC Betriebs-ID": "m-1398", Raum: "r-1398" }] },
          Vertraege: { eintraege: [{ "Vertrags-ID": "V-1398", "Kunden-ID": "K-1398", "CENTRIC Betriebs-ID": "m-1398", Tarif: "basis", Status: "aktiv", beginnAm: 60, Raum: "r-1398" }] },
        },
      },
    });
    const indexAlt = await store.get("abrechnung:excel-vorschauen:index", { type: "json" });
    await store.setJSON("abrechnung:excel-vorschauen:index", {
      ...indexAlt,
      eintraege: [
        ...(indexAlt?.eintraege || []),
        { id: altId, erstelltAm: FEST_ISO, bytes: 500 },
        { id: badId, erstelltAm: FEST_ISO, bytes: 500 },
      ],
    });
    const rLeg = await handler(req({
      aktion: "uebernehmen",
      modus: "test",
      vorschauId: altId,
      vorschauBestaetigt: true,
    }));
    expect(rLeg.status).toBe(200);
    const vertraegeNach = await store.get("abrechnung:vertraege:zustand", { type: "json" });
    expect(vertraegeNach.find((v) => v.vertragId === "V-1399").beginnAm).toBe("2026-01-01");

    const rBad = await handler(req({
      aktion: "uebernehmen",
      modus: "test",
      vorschauId: badId,
      vorschauBestaetigt: true,
    }));
    expect(rBad.status).toBe(422);

    // Ungestylte Jahreszahl "2026" in Legacy-Vorschau wird ebenfalls fail-closed mit 422 abgewiesen.
    const badYearId = "vor_w13b_bad2026";
    await store.setJSON(`abr:vorschau:${badYearId}`, {
      id: badYearId,
      erstelltAm: FEST_ISO,
      uebernommen: false,
      vorschau: {
        ok: true,
        quelleHash: "c".repeat(64),
        fehler: [],
        dubletten: [],
        blaetter: {
          Kunden: { eintraege: [{ "Kunden-ID": "K-1397", Firma: "Year GmbH", PLZ: "10115", "CENTRIC Betriebs-ID": "m-1397", Raum: "r-1397" }] },
          Vertraege: { eintraege: [{ "Vertrags-ID": "V-1397", "Kunden-ID": "K-1397", "CENTRIC Betriebs-ID": "m-1397", Tarif: "basis", Status: "aktiv", beginnAm: "2026", Raum: "r-1397" }] },
        },
      },
    });
    const indexVorYear = await store.get("abrechnung:excel-vorschauen:index", { type: "json" });
    await store.setJSON("abrechnung:excel-vorschauen:index", {
      ...indexVorYear,
      eintraege: [...(indexVorYear?.eintraege || []), { id: badYearId, erstelltAm: FEST_ISO, bytes: 500 }],
    });
    const rBadYear = await handler(req({
      aktion: "uebernehmen",
      modus: "test",
      vorschauId: badYearId,
      vorschauBestaetigt: true,
    }));
    expect(rBadYear.status).toBe(422);
  });

  it("Wave 14 Follow-up P3: persistiert date1904 in Excel-Vorschau/Übernahme und erkennt Umlaut-Datumsspalten", async () => {
    const buf1904 = baueXlsx({
      Kunden: {
        kopf: ["Kunden-ID", "Firma", "PLZ", "CENTRIC Betriebs-ID", "Raum"],
        zeilen: [["K-1404", "Mac Excel GmbH", "10115", "m-1404", "r-1404"]],
      },
      Vertraege: {
        kopf: ["Vertrags-ID", "Kunden-ID", "CENTRIC Betriebs-ID", "Tarif", "Status", "Beginn", "Gültig ab", "Gültig bis", "Fällig am", "Kündigungsdatum", "Gu\u0308ltig ab", "Raum"],
        zeilen: [["V-1404", "K-1404", "m-1404", "basis", "aktiv", "44561", 44561, 44562, 44563, 44564, 44565, "r-1404"]],
      },
    }, { date1904: true });

    const v1904 = excelV4ImportVorschau(buf1904);
    expect(v1904.ok).toBe(true);
    expect(v1904.date1904).toBe(true);
    const z1904 = v1904.blaetter.Vertraege.eintraege[0];
    expect(z1904["Gültig ab"]).toBe("2026-01-01");
    expect(z1904["Gültig bis"]).toBe("2026-01-02");
    expect(z1904["Fällig am"]).toBe("2026-01-03");
    expect(z1904["Kündigungsdatum"]).toBe("2026-01-04");
    expect(z1904["Gu\u0308ltig ab"]).toBe("2026-01-05");

    const buf1900 = baueXlsx({
      Vertraege: {
        kopf: ["Vertrags-ID", "Kunden-ID", "CENTRIC Betriebs-ID", "Tarif", "Status", "Gültig ab", "Fällig am", "Kündigungsdatum", "Raum"],
        zeilen: [["V-1400", "K-1400", "m-1400", "basis", "aktiv", 46023, 46024, 46025, "r-1400"]],
      },
    });
    const v1900 = excelV4ImportVorschau(buf1900);
    expect(v1900.date1904).toBe(false);
    expect(v1900.blaetter.Vertraege.eintraege[0]["Gültig ab"]).toBe("2026-01-01");
    expect(v1900.blaetter.Vertraege.eintraege[0]["Fällig am"]).toBe("2026-01-02");
    expect(v1900.blaetter.Vertraege.eintraege[0]["Kündigungsdatum"]).toBe("2026-01-03");

    // End-to-End: gespeicherte date1904-Vorschau mit Text-Seriennummer "44561" -> "2026-01-01" (nicht 1900-Epoche "2021-12-31")
    vi.resetModules();
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = SYNTH_SECRET;
    const { getStore } = await import("../server/lib/ablage.mjs");
    const { erzeugeAbrechnungHandler } = await import("../server/funktionen/abrechnung.mjs");
    const store = getStore({ name: "centric", consistency: "strong" });
    const handler = erzeugeAbrechnungHandler({
      store,
      jetztIso: FEST_ISO,
      sitzungLesenFn: async () => ({ sitzung: { rolle: "betreiber", konto: "k-betr", zweifaktor: true } }),
      sitzungBeendenFn: async () => {},
      merkmalAusFn: () => "merkmal-w14-1095",
      betreiberPflichtFn: () => true,
      faktorPruefFn: async () => ({ aktiv: true }),
      bremseFn: async () => ({ frei: true, wartet: 0 }),
      herkunftFn: (req) => req.headers.get("origin") === `http://${WIRT}`,
      protokollFn: async () => {},
    });
    const req = (body) => new Request(`http://${WIRT}/api/abrechnung/excel-import`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: `http://${WIRT}`, host: WIRT },
      body: JSON.stringify(body),
    });

    const rVor = await handler(req({ aktion: "vorschau", modus: "vorschau", xlsxBase64: buf1904.toString("base64") }));
    const jVor = await rVor.json();
    expect(rVor.status).toBe(200);
    const gespeichert = await store.get(`abr:vorschau:${jVor.daten.vorschauId}`, { type: "json" });
    expect(gespeichert.vorschau.date1904).toBe(true);

    const rImp = await handler(req({
      aktion: "uebernehmen",
      modus: "test",
      vorschauId: jVor.daten.vorschauId,
      vorschauBestaetigt: true,
    }));
    expect(rImp.status).toBe(200);
    const vertraegeDoc = await store.get("abrechnung:vertraege:zustand", { type: "json" });
    expect(vertraegeDoc.find((v) => v.vertragId === "V-1404").beginnAm).toBe("2026-01-01");
  });
});

describe("W26-09 XRechnung B-04 / CreditNote-381 Härtung", () => {
  it("respektiert ustSatz (7 / 0) wenn steuersatz nicht gesetzt ist", () => {
    const r7 = vollRechnung({
      steuersatz: undefined,
      ustSatz: 7,
      positionen: [{ text: "Ermäßigte Leistung", menge: "1", einzelCent: 10000 }],
    });
    delete r7.steuersatz;
    const x7 = xrechnungXmlErzeugen(r7, { modus: "produktiv" });
    expect(x7.xml).toContain("<cbc:Percent>7.00</cbc:Percent>");
    expect(x7.summen.steuer).toBe("7.00");

    const r0 = vollRechnung({
      istTestrechnung: true,
      steuersatz: undefined,
      ustSatz: 0,
      positionen: [],
      nettoCent: 10000,
    });
    delete r0.steuersatz;
    const x0 = xrechnungXmlErzeugen(r0);
    expect(x0.en16931.ok).toBe(false);
    expect(x0.en16931.fehlend).toEqual(expect.arrayContaining([expect.stringContaining("BR-16")]));
    expect(x0.xml).toContain("<cbc:Percent>0.00</cbc:Percent>");
    expect(x0.summen.steuer).toBe("0.00");
    expect(() => xrechnungXmlErzeugen({ ...r0, istTestrechnung: false }, { modus: "produktiv" })).toThrow(XRechnungValidierungsFehler);
  });

  it("fällt bei steuersatz: null/NaN/leer sauber auf ustSatz bzw. 19 % zurück (nie still 0 %)", () => {
    const nullMitUst7 = xrechnungXmlErzeugen(vollRechnung({
      steuersatz: null,
      ustSatz: 7,
      positionen: [{ text: "Ermäßigt", menge: "1", einzelCent: 10000, steuersatz: null }],
    }), { modus: "produktiv" });
    expect(nullMitUst7.xml).toContain("<cbc:Percent>7.00</cbc:Percent>");
    expect(nullMitUst7.summen.steuer).toBe("7.00");

    const nullOhneUst = xrechnungXmlErzeugen(vollRechnung({
      steuersatz: null,
      ustSatz: undefined,
      positionen: [{ text: "Regelsteuersatz", menge: "1", einzelCent: 10000 }],
    }), { modus: "produktiv" });
    expect(nullOhneUst.xml).toContain("<cbc:Percent>19.00</cbc:Percent>");
    expect(nullOhneUst.summen.steuer).toBe("19.00");

    const nanMitUst7 = xrechnungXmlErzeugen(vollRechnung({
      steuersatz: Number.NaN,
      ustSatz: 7,
      positionen: [{ text: "NaN-Fallback", menge: "1", einzelCent: 10000 }],
    }), { modus: "produktiv" });
    expect(nanMitUst7.xml).toContain("<cbc:Percent>7.00</cbc:Percent>");
    expect(nanMitUst7.summen.steuer).toBe("7.00");

    const leerMitNullUst = xrechnungXmlErzeugen(vollRechnung({
      steuersatz: "   ",
      ustSatz: null,
      positionen: [{ text: "Leer-Fallback", menge: "1", einzelCent: 10000 }],
    }), { modus: "produktiv" });
    expect(leerMitNullUst.xml).toContain("<cbc:Percent>19.00</cbc:Percent>");
    expect(leerMitNullUst.summen.steuer).toBe("19.00");

    expect(testrechnungSummenBerechnen({
      steuersatz: null,
      ustSatz: 7,
      positionen: [{ text: "Basis", art: "grundtarif", betragEuro: 100 }],
    })).toMatchObject({ steuersatz: 7, steuerEuro: 7, bruttoEuro: 107 });
    expect(testrechnungSummenBerechnen({
      steuersatz: null,
      positionen: [{ text: "Basis", art: "grundtarif", betragEuro: 100 }],
    })).toMatchObject({ steuersatz: 19, steuerEuro: 19, bruttoEuro: 119 });
  });

  it("deckelt rabattCent bei gemischter CreditNote-381 (gesamtBasis > 0) exakt ohne negative Basis", () => {
    const erg = xrechnungXmlErzeugen(vollRechnung({
      art: "storno",
      nummer: "ST-2026-1302",
      bezug: "RE-2026-1301",
      rabattCent: 9000,
      positionen: [
        { text: "Positive Position", menge: "1", einzelCent: 10000, steuersatz: 19 },
        { text: "Negative Korrektur", menge: "1", einzelCent: -2000, steuersatz: 19 },
      ],
    }), { istTestrechnung: true });
    expect(erg.summen.rabatt).toBe("80.00");
    expect(erg.summen.netto).toBe("0.00");
    expect(erg.summen.steuer).toBe("0.00");
    expect(erg.summen.brutto).toBe("0.00");
    expect(erg.xml).not.toContain('<cbc:TaxableAmount currencyID="EUR">-');
  });

  it("kappt rabattCent bei negativer CreditNote-381 auf 0 (BR-CO-13) und unterdrückt PaymentTerms", () => {
    const erg = xrechnungXmlErzeugen(vollRechnung({
      art: "storno",
      nummer: "ST-2026-1301",
      bezug: "RE-2026-1301",
      faellig: "2027-01-11",
      rabattCent: 500,
      positionen: [
        { text: "Storno Basistarif", menge: "1", einzelCent: -10000, steuersatz: 19 },
      ],
    }), { modus: "produktiv" });
    expect(erg.xml).not.toContain("<cbc:DueDate>");
    expect(erg.xml).not.toContain("<cac:PaymentTerms>");
    expect(erg.summen.rabatt).toBe("0.00");
    expect(erg.summen.netto).toBe("100.00");
    expect(erg.xml).toContain("<cbc:TaxableAmount currencyID=\"EUR\">100.00</cbc:TaxableAmount>");
    expect(erg.xml).toContain("<cbc:TaxExclusiveAmount currencyID=\"EUR\">100.00</cbc:TaxExclusiveAmount>");
  });
});
