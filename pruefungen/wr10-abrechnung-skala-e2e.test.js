/* ==========================================================================
   WR-10 (W-R23) — Ende-zu-Ende-Integration & Skalierungsprüfung (50/100/250)

   Ruft alle echten Abrechnungsmodule (WR-01..WR-06) ohne Mocks der
   Fachlogik zusammen auf. Feste Uhr (2026-12-28T09:00:00.000Z), keine freie
   Systemuhr, keine echten Kundendaten, kein Netz, kein Schreibzugriff auf
   Live-Nummernkreise.

   Deckt alle 12 §-10-W-R23-Szenarien + alle harten Live-Sperren ab:
     0. Geschlossene harte Sperren (6 Flags = false + produktiv fail-closed)
     1. Skalierung 50 / 100 / 250 synthetische Kunden (exakte Cent-Summen,
        lückenlose TEST-Nummern, Live-Zähler RE- unberührt)
     2. Untermonatiger Tarif- & Mengenwechsel (anteilige HALF-UP-Segmente)
     3. Pilotstart & -ende (60 Tage Pilot / 30 Tage Test, befreite/kosten-
        pflichtige Extras, stille Übernahme ohne Grundlage gesperrt)
     4. Individuelle Rabatte (20 % vs. 10 % nicht stapelbar, Zusatz-% &
        Festbetrag, automatischer Ablauf, Ausschluss KI/Einmalposten)
     5. Vertragskündigung (Fristbewertung, Zukunftsdatum, keine Löschung)
     6. Zusatzmodule & separate Einrichtungsgebühren (inkl. 0-EUR-Inklusiv)
     7. Vollstorno, Teilkorrektur & Gutschrift (unveränderliches Original,
        Netto-KPI, Doppel-Storno & Überkorrektur gesperrt)
     8. Teilzahlung & Rücklastschrift (alle 7 Zahlungsstatus, Übererstattung
        gesperrt, automatischer Mahnstopp, 0,00 EUR Standard-Mahngebühr)
     9. Doppelter monatlicher Rechnungslauf (idempotent, 0 verbrannte Nr.)
    10. Server-Neustart / Crash-Recovery mitten im Lauf (WAL-Checkpoint über
        frische Store-Instanz; ZAHLUNG_TIMEOUT über Ausnahme-Warteschlange
        strikt nicht wiederholbar)
    11. Wiederholter XLSX-V4- & Zahlungsimport (SHA-256 / ereignisId)
    12. Historische Unveränderlichkeit nach Preis-/Katalogwechsel (Siegel,
        PDF, XRechnung, Archiv-SHA-256, CSV/DATEV/XLSX/ZIP-Exporte)
   ========================================================================== */
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AKTUELLE_PREISVERSION,
  ALTE_PREISVERSION,
  preisversion,
} from "../server/lib/preise.mjs";
import {
  AUTO_MAHNUNG_LIVE_FREIGEGEBEN as MODELL_AUTO_MAHNUNG,
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN as MODELL_AUTO_LAUF,
  AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN as MODELL_AUTO_VERSAND,
  V4_BLAETTER_15,
  liveFreigabeStatus,
} from "../server/lib/abrechnung/abrechnung-modell.mjs";
import {
  excelV4ImportUebernehmen,
  excelV4ImportVorschau,
} from "../server/lib/abrechnung/excel-v4-import.mjs";
import {
  LOESCHUNG_DURCH_VERTRAGSENDE,
  PILOT_TAGE,
  TEST_TAGE,
  kuendigungBewerten,
  lebenszyklusPruefen,
  pilotStatusAuswerten,
  positionenSummenBerechnen,
  vertragStandAm,
  vertragsAenderungPlanen,
  vertragsLebenszyklusAnlegen,
} from "../server/lib/abrechnung/vertrags-lebenszyklus.mjs";
import {
  angebotAnlegen,
  angebotInVertragUebernehmen,
  angebotStatusWechseln,
} from "../server/lib/abrechnung/angebote-uebernahme.mjs";
import {
  berechnungErstellen,
  berechnungSiegelPruefen,
  istPostenRabattfaehig,
  rabatteAnwenden,
} from "../server/lib/abrechnung/preis-rabatt-berechnung.mjs";
import {
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN as RECHNUNG_AUTO_LAUF,
  rechnungErstellen,
  rechnungLesen,
  rechnungSiegelPruefen,
  zaehlerStandLesen,
} from "../server/lib/abrechnung/rechnung-erstellung.mjs";
import {
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN as PLANER_AUTO_LAUF,
  RECHNUNGSLAUF_STATUS,
  rechnungslaufAusfuehren,
} from "../server/lib/abrechnung/rechnungslauf-planer.mjs";
import {
  AUSNAHME_STATUS,
  ausnahmeEintragen,
  ausnahmeWiederholen,
  ausnahmenAuflisten,
} from "../server/lib/abrechnung/ausnahme-warteschlange.mjs";
import {
  rechnungPdfErzeugen,
  xrechnungXmlErzeugen,
} from "../server/lib/abrechnung/rechnung-pdf-erechnung.mjs";
import {
  ARCHIV_AUFBEWAHRUNG_JAHRE,
  AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN,
  archivAblegen,
  archivEinzelLaden,
  archivSammelZipErzeugen,
  crc32,
  rechnungVersenden,
} from "../server/lib/abrechnung/rechnung-versand-archiv.mjs";
import {
  AUTO_MAHNUNG_LIVE_FREIGEGEBEN,
  KULANZ_TAGE,
  STANDARD_MAHNSTUFEN,
  ZAHLUNGSZIEL_STANDARD_TAGE,
  ZAHLUNG_STATUS,
  gutschriftErstellen,
  mahnungAusloesen,
  offenePostenBerechnen,
  rechnungSaldoBerechnen,
  stornoErstellen,
  teilkorrekturErstellen,
  zahlungVerbuchen,
  zustandErstellen,
} from "../server/lib/abrechnung/korrektur-mahnwesen.mjs";
import {
  DATEV_HINWEIS,
  betreiberKpisBerechnen,
  exportErzeugen,
} from "../server/lib/abrechnung/betreiber-kpi-export.mjs";
import { SEPA_AUTO_EINZUG_ERLAUBT } from "../server/lib/sepa-mandat.mjs";
import { BUCHUNG_AKTIV, LIVE_ZAHLUNG_FREIGEGEBEN } from "../server/lib/zahlungsadapter.mjs";

const FESTER_ZEITPUNKT = "2026-12-28T09:00:00.000Z";
const SYNTH_IBAN = "DE00000000000000000099";

const SYNTH_BETREIBER = Object.freeze({
  firma: "CENTRIC Synthetik GmbH",
  anschrift: "Teststrasse 1, 10115 Berlin",
  ustId: "DE123456789",
  kleinunternehmer: false,
  iban: SYNTH_IBAN,
  bic: "TESTDEFFXXX",
  glaeubigerId: "DE98ZZZ09999999999",
  bankname: "Synthetikbank",
  email: "abrechnung@example.invalid",
});

const NACHWEIS_OK = Object.freeze({
  art: "angebot_bestaetigung",
  referenz: "ANG-WR10-2026-001",
  bestaetigtAm: "2026-12-20",
  bestaetigtDurch: "betriebsleitung-synth",
  vermerk: "Synthetische Auftragsbestaetigung",
});

/** Atomarer In-Memory-Speicher über gemeinsame Map (simuliert auch frische Instanz nach Neustart). */
function erstelleSpeicher(backing = new Map()) {
  return {
    backing,
    async get(schluessel, opts) {
      if (!backing.has(schluessel)) return null;
      const roh = backing.get(schluessel);
      return opts && opts.type === "json" ? JSON.parse(roh) : roh;
    },
    async setJSON(schluessel, wert) {
      backing.set(schluessel, JSON.stringify(wert));
    },
    async setJSONWennNeu(schluessel, wert) {
      if (backing.has(schluessel)) return false;
      backing.set(schluessel, JSON.stringify(wert));
      return true;
    },
    async delete(schluessel) {
      backing.delete(schluessel);
    },
    async list({ prefix = "" } = {}) {
      const blobs = [];
      for (const key of backing.keys()) {
        if (!prefix || key.startsWith(prefix)) blobs.push({ key });
      }
      return { blobs };
    },
  };
}

/** Unabhängiger PKZIP-Leser mit Inflate + CRC-32-Prüfung. */
function leseZip(zipBytes) {
  const buf = Buffer.from(zipBytes);
  const eocdOff = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  expect(eocdOff).toBeGreaterThanOrEqual(0);
  const anzahl = buf.readUInt16LE(eocdOff + 10);
  let cdOff = buf.readUInt32LE(eocdOff + 16);
  const eintraege = new Map();
  for (let i = 0; i < anzahl; i += 1) {
    expect(buf.readUInt32LE(cdOff)).toBe(0x02014b50);
    const methode = buf.readUInt16LE(cdOff + 10);
    const erwarteteCrc = buf.readUInt32LE(cdOff + 16);
    const compLen = buf.readUInt32LE(cdOff + 20);
    const rawLen = buf.readUInt32LE(cdOff + 24);
    const nameLen = buf.readUInt16LE(cdOff + 28);
    const extraLen = buf.readUInt16LE(cdOff + 30);
    const commentLen = buf.readUInt16LE(cdOff + 32);
    const localOff = buf.readUInt32LE(cdOff + 42);
    const name = buf.subarray(cdOff + 46, cdOff + 46 + nameLen).toString("utf8");
    cdOff += 46 + nameLen + extraLen + commentLen;
    expect(buf.readUInt32LE(localOff)).toBe(0x04034b50);
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const start = localOff + 30 + lNameLen + lExtraLen;
    const payload = buf.subarray(start, start + compLen);
    const raw = methode === 8 ? inflateRawSync(payload) : payload;
    expect(raw.length).toBe(rawLen);
    expect(crc32(raw) >>> 0).toBe(erwarteteCrc >>> 0);
    eintraege.set(name, raw);
  }
  return eintraege;
}

function xmlEscape(s) {
  return String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\"", "&quot;");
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
    const crc = crc32(rohBuf) >>> 0;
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
    cd.writeUInt16LE(0, 8);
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
    const renderRow = (rowNr, zellen) => {
      const cellsXml = [];
      for (let ci = 0; ci < zellen.length; ci += 1) {
        const val = zellen[ci];
        if (val === null || val === undefined) continue;
        const ref = `${spaltenName(ci)}${rowNr}`;
        if (typeof val === "number") cellsXml.push(`<c r="${ref}"><v>${val}</v></c>`);
        else cellsXml.push(`<c r="${ref}" t="s"><v>${addSst(String(val))}</v></c>`);
      }
      return `<row r="${rowNr}">${cellsXml.join("")}</row>`;
    };
    const rowsXml = [renderRow(4, kopf), ...zeilen.map((z, zi) => renderRow(5 + zi, z))];
    sheetEintraege.push({
      name: `xl/worksheets/sheet${sheetNr}.xml`,
      inhalt: `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml.join("")}</sheetData></worksheet>`,
    });
  });
  return baueZip([
    { name: "xl/workbook.xml", inhalt: `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${wbSheetsXml.join("")}</sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", inhalt: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relsXml.join("")}</Relationships>` },
    { name: "xl/sharedStrings.xml", inhalt: `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${sst.map((s) => `<si><t>${xmlEscape(s)}</t></si>`).join("")}</sst>` },
    ...sheetEintraege,
  ]);
}

function erzeugeSynthetischeKunden(anzahl) {
  const tarife = ["basis", "pro", "enterprise", "corporate"];
  const pv = preisversion(AKTUELLE_PREISVERSION);
  const kunden = [];
  for (let i = 1; i <= anzahl; i += 1) {
    const pad = String(i).padStart(3, "0");
    const tarif = tarife[(i - 1) % tarife.length];
    const grundCent = pv.tarife.find((t) => t.id === tarif).grundCent;
    const lz = vertragsLebenszyklusAnlegen({
      raum: `t-wr10-${pad}`,
      mandantId: `m-wr10-${pad}`,
      erstelltAm: "2026-12-01",
      gueltigAb: "2027-01-01",
      durch: "betreiber-synth",
      tarifId: tarif,
      preisversion: AKTUELLE_PREISVERSION,
      standorte: 1,
      planer: 2,
      positionen: [
        { id: `pos-grund-${pad}`, art: "grundtarif", bezeichnung: `Tarif ${tarif}`, menge: 1, einzelpreisCent: grundCent, intervall: "monatlich" },
      ],
      vertraglicheGrundlage: NACHWEIS_OK,
    });
    expect(lz.ok).toBe(true);
    kunden.push({
      raum: `t-wr10-${pad}`,
      mandantId: `m-wr10-${pad}`,
      vertragId: `v-wr10-${pad}`,
      name: `Synthetik Betrieb ${pad}`,
      anschrift: `Testweg ${i}, 10115 Berlin`,
      tarif,
      zahlweise: i % 5 === 0 ? "jahr" : "monat",
      pilot: i % 10 === 0,
      lebenszyklus: lz.lebenszyklus,
    });
  }
  return kunden;
}

/** Brücken-Adapter für den dokumentierten WR-03→WR-05-Vertragsunterschied (`menge: "1×"` vs. numerisch). */
function fuerDokumentExport(rechnung) {
  return {
    ...rechnung,
    positionen: rechnung.positionen.map((p) => ({
      ...p,
      menge: String(p.mengeZahl ?? 1),
    })),
  };
}

describe("WR-10 (W-R23) — Ende-zu-Ende-Integration & Skalierung (50/100/250)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(FESTER_ZEITPUNKT));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("0. hält alle 6 harten Live-Sperren strikt geschlossen (fail-closed)", async () => {
    expect(MODELL_AUTO_LAUF).toBe(false);
    expect(RECHNUNG_AUTO_LAUF).toBe(false);
    expect(PLANER_AUTO_LAUF).toBe(false);
    expect(MODELL_AUTO_VERSAND).toBe(false);
    expect(AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN).toBe(false);
    expect(MODELL_AUTO_MAHNUNG).toBe(false);
    expect(AUTO_MAHNUNG_LIVE_FREIGEGEBEN).toBe(false);
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);
    expect(LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);

    const status = liveFreigabeStatus();
    expect(status.autoRechnungslauf).toBe(false);
    expect(status.autoRechnungsversand).toBe(false);
    expect(status.autoMahnung).toBe(false);
    expect(status.liveZahlung).toBe(false);
    expect(status.buchungAktiv).toBe(false);

    const store = erstelleSpeicher();
    const snap = berechnungErstellen({ abrechnungsMonat: "2027-01", tarif: "basis", standorte: 1, planer: 2 });
    const reProd = await rechnungErstellen(store, {
      modus: "produktiv",
      art: "monatlich",
      mandantId: "m-gate",
      vertragId: "v-gate",
      abrechnungsMonat: "2027-01",
      ausstellungsDatum: "2027-01-01",
      ustSatz: 19,
      betreiber: SYNTH_BETREIBER,
      preisBerechnung: snap,
    });
    expect(reProd).toMatchObject({ ok: false, code: "LIVE_GESPERRT" });

    const laufProd = await rechnungslaufAusfuehren(store, {
      modus: "produktiv",
      jetzt: "2027-01-01T08:00:00.000Z",
      kunden: [{ raum: "t-gate", mandantId: "m-gate" }],
      rechnungErstellenFn: async () => ({ ok: true, rechnungsNr: "RE-2027-0001" }),
    });
    expect(laufProd).toMatchObject({ ok: false, status: 403, code: "LIVE_GESPERRT" });

    const versandProd = await rechnungVersenden(store, {
      id: "vs-gate",
      modus: "produktiv",
      empfaenger: "gate@example.invalid",
      betreff: "Test",
      text: "Test",
    });
    expect(versandProd.ok).toBe(false);

    const z = zustandErstellen({
      rechnungen: [{ id: "re-g", mandantId: "m-g", rechnungsNummer: "RE-2027-0001", ausgestelltAm: "2027-01-01", nettoCent: 8900, bruttoCent: 10591 }],
    });
    expect(mahnungAusloesen(z, { rechnungId: "re-g", stichtag: "2027-02-01", stufe: 1, urheber: "ops", liveFreigegeben: true }))
      .toMatchObject({ ok: false, code: "AUTO_MAHNUNG_GESPERRT" });

    const vorschau = excelV4ImportVorschau(baueSynthetischeV4Xlsx());
    expect(excelV4ImportUebernehmen(vorschau, { bestaetigt: true, modus: "produktiv" }))
      .toMatchObject({ ok: false, code: "LIVE_GESPERRT" });
  });

  for (const anzahl of [50, 100, 250]) {
    it(`1. skaliert Ende-zu-Ende für ${anzahl} synthetische Kunden (exakte Summen, lückenlose TEST-Nummern, RE- unberührt)`, async () => {
      const store = erstelleSpeicher();
      const kunden = erzeugeSynthetischeKunden(anzahl);
      const rechnungenMap = new Map();
      let erwarteteNettoSummeBig = 0n;
      let erwarteteBruttoSummeBig = 0n;

      const lauf = await rechnungslaufAusfuehren(store, {
        modus: "test",
        monat: "2027-01",
        jetzt: "2027-01-01T08:00:00.000Z",
        kunden,
        rechnungErstellenFn: async (k) => {
          const rabatte = k.pilot
            ? [{ id: `pil-${k.mandantId}`, kategorie: "standard", art: "prozent", prozent: 20, bezeichnung: "Pilot 20%" }]
            : (k.zahlweise === "jahr"
              ? [{ id: `jhr-${k.mandantId}`, kategorie: "standard", art: "prozent", prozent: 10, bezeichnung: "Jahr 10%" }]
              : []);
          const snap = berechnungErstellen({
            abrechnungsMonat: "2027-01",
            preisversion: AKTUELLE_PREISVERSION,
            tarif: k.tarif,
            standorte: 1,
            planer: 2,
            rabatte,
          });
          expect(berechnungSiegelPruefen(snap).gueltig).toBe(true);
          const re = await rechnungErstellen(store, {
            modus: "test",
            art: "monatlich",
            mandantId: k.mandantId,
            vertragId: k.vertragId,
            abrechnungsMonat: "2027-01",
            ausstellungsDatum: "2027-01-01",
            zahlungszielTage: 14,
            ustSatz: 19,
            betreiber: SYNTH_BETREIBER,
            mandantName: k.name,
            mandantAnschrift: k.anschrift,
            preisBerechnung: snap,
          });
          expect(re.ok).toBe(true);
          expect(rechnungSiegelPruefen(re.rechnung).gueltig).toBe(true);
          rechnungenMap.set(k.mandantId, re.rechnung);
          erwarteteNettoSummeBig += BigInt(re.rechnung.nettoCent);
          erwarteteBruttoSummeBig += BigInt(re.rechnung.bruttoCent);
          return { ok: true, rechnungsNr: re.rechnung.nummer };
        },
      });

      expect(lauf.ok).toBe(true);
      expect(lauf.monate[0].erstellt).toBe(anzahl);
      expect(lauf.monate[0].fehler).toBe(0);

      const nummern = [...rechnungenMap.values()].map((r) => r.nummer).sort();
      expect(new Set(nummern).size).toBe(anzahl);
      const erwartet = Array.from({ length: anzahl }, (_, i) => `TEST-2027-${String(i + 1).padStart(6, "0")}`);
      expect(nummern).toEqual(erwartet);

      // Live-Nummernkreis RE- bleibt vollständig unberührt
      expect((await zaehlerStandLesen(store, { modus: "produktiv", jahr: 2027 })).lfd).toBe(0);
      expect((await zaehlerStandLesen(store, { modus: "test", jahr: 2027 })).lfd).toBe(anzahl);

      // Exakte Cent-Summen im KPI-Modul (Testrechnungen zählen nicht als fakturierter Echtumsatz)
      const istNettoBig = [...rechnungenMap.values()].reduce((s, r) => s + BigInt(r.nettoCent), 0n);
      const istBruttoBig = [...rechnungenMap.values()].reduce((s, r) => s + BigInt(r.bruttoCent), 0n);
      expect(istNettoBig).toBe(erwarteteNettoSummeBig);
      expect(istBruttoBig).toBe(erwarteteBruttoSummeBig);

      const kpiZustand = zustandErstellen({
        rechnungen: [...rechnungenMap.values()].map((r) => ({
          id: r.nummer,
          mandantId: r.mandantId,
          rechnungsNummer: r.nummer,
          ausgestelltAm: r.datum,
          nettoCent: r.nettoCent,
          bruttoCent: r.bruttoCent,
          istTestrechnung: true,
        })),
      });
      const kpiTest = betreiberKpisBerechnen({ zustand: kpiZustand, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31" });
      expect(kpiTest.fakturiertNettoCent).toBe(0);
      expect(kpiTest.fakturiertBruttoCent).toBe(0);

      const kpiEcht = betreiberKpisBerechnen({
        zustand: zustandErstellen({
          rechnungen: [...rechnungenMap.values()].map((r) => ({
            id: r.nummer,
            mandantId: r.mandantId,
            rechnungsNummer: r.nummer,
            ausgestelltAm: r.datum,
            nettoCent: r.nettoCent,
            bruttoCent: r.bruttoCent,
          })),
        }),
        zeitraumVon: "2027-01-01",
        zeitraumBis: "2027-01-31",
      });
      expect(BigInt(kpiEcht.fakturiertNettoCent)).toBe(erwarteteNettoSummeBig);
      expect(BigInt(kpiEcht.fakturiertBruttoCent)).toBe(erwarteteBruttoSummeBig);
    });
  }

  it("2. berechnet untermonatigen Tarif- & Mengenwechsel exakt anteilig (HALF-UP, je Segment)", () => {
    const start = vertragsLebenszyklusAnlegen({
      raum: "t-wr10-seg",
      mandantId: "m-wr10-seg",
      erstelltAm: "2026-12-20",
      gueltigAb: "2027-01-01",
      durch: "betreiber-synth",
      tarifId: "basis",
      preisversion: AKTUELLE_PREISVERSION,
      standorte: 1,
      planer: 2,
      positionen: [{ id: "g1", art: "grundtarif", bezeichnung: "Basis", menge: 1, einzelpreisCent: 8900, intervall: "monatlich" }],
      vertraglicheGrundlage: NACHWEIS_OK,
    });
    expect(start.ok).toBe(true);

    const wechsel = vertragsAenderungPlanen(start.lebenszyklus, {
      heute: "2026-12-28",
      gueltigAb: "2027-01-16",
      durch: "betreiber-synth",
      grund: "tarifwechsel",
      tarifId: "pro",
      standorte: 3,
      planer: 4,
    });
    expect(wechsel.ok).toBe(true);
    expect(lebenszyklusPruefen(wechsel.lebenszyklus).ok).toBe(true);

    const snap = berechnungErstellen({
      abrechnungsMonat: "2027-01",
      preisversion: AKTUELLE_PREISVERSION,
      segmente: [
        { von: "2027-01-01", bis: "2027-01-15", tarif: "basis", standorte: 1, planer: 2 },
        { von: "2027-01-16", bis: "2027-01-31", tarif: "pro", standorte: 3, planer: 4 },
      ],
      rabatte: [{ id: "std-10", kategorie: "standard", art: "prozent", prozent: 10, bezeichnung: "Jahr 10%" }],
    });
    expect(berechnungSiegelPruefen(snap).gueltig).toBe(true);
    expect(snap.segmente).toHaveLength(2);
    expect(snap.segmente[0].aktiveTage).toBe(15);
    expect(snap.segmente[1].aktiveTage).toBe(16);

    // Unabhängige BigInt-HALF-UP-Prüfung je Segment (Basis 8900 * 15/31 = 4306; Business 24900 + Zusatzstandort 4900 + Zusatzplaner 2900 = 32700 * 16/31 = 16878)
    const halfUp = (b, z, n) => (b * z + n / 2n) / n;
    const s1 = halfUp(8900n, 15n, 31n);
    const s2 = halfUp(24900n, 16n, 31n) + halfUp(4900n, 16n, 31n) + halfUp(2900n, 16n, 31n);
    const summe = s1 + s2;
    const rabatt = halfUp(s1, 10n, 100n) + halfUp(s2, 10n, 100n);
    expect(snap.zwischensummeCent).toBe(Number(summe));
    expect(snap.rabattAbzugCent).toBe(Number(rabatt));
    expect(snap.nettoCent).toBe(Number(summe - rabatt));
  });

  it("3. steuert Pilotstart/-ende (60 Tage Pilot / 30 Tage Test), Extras & sperrt stille Übernahme ohne Grundlage", () => {
    expect(PILOT_TAGE).toBe(60);
    expect(TEST_TAGE).toBe(30);

    const pilot = vertragsLebenszyklusAnlegen({
      raum: "t-wr10-pilot",
      mandantId: "m-wr10-pilot",
      erstelltAm: "2026-12-28",
      gueltigAb: "2027-01-01",
      durch: "betreiber-synth",
      tarifId: "pro",
      preisversion: AKTUELLE_PREISVERSION,
      phase: { modus: "pilot", startDatum: "2027-01-01" },
      positionen: [
        { id: "p-grund", art: "grundtarif", bezeichnung: "Business", menge: 1, einzelpreisCent: 24900, intervall: "monatlich" },
        { id: "p-extra", art: "addon_wiederkehrend", bezeichnung: "Sonderbericht kostenpflichtig", menge: 1, einzelpreisCent: 4900, intervall: "monatlich" },
        { id: "p-setup", art: "einrichtungsgebuehr", bezeichnung: "Einmalige Einrichtung", menge: 1, einzelpreisCent: 49900, intervall: "einmalig" },
      ],
    });
    expect(pilot.ok).toBe(true);
    expect(pilotStatusAuswerten(pilot.lebenszyklus, "2027-01-01").aktiv).toBe(true);
    expect(pilotStatusAuswerten(pilot.lebenszyklus, "2027-02-20").warnstufe).toBe("bald_ablaufend");
    expect(pilotStatusAuswerten(pilot.lebenszyklus, "2027-03-01").warnstufe).toBe("ablauf_heute");
    expect(pilotStatusAuswerten(pilot.lebenszyklus, "2027-03-02").aktiv).toBe(false);
    expect(pilotStatusAuswerten(pilot.lebenszyklus, "2027-03-02").bezahlterUebergangErlaubt).toBe(false);

    const summenPilot = positionenSummenBerechnen(pilot.lebenszyklus.versionen[0].positionen, { phaseAktiv: true, phaseModus: "pilot" });
    expect(summenPilot.nettoMonatCent).toBe(4900);
    expect(summenPilot.einrichtungsgebuehrCent).toBe(49900);

    // Ohne vertragliche Grundlage keine stille Umwandlung nach Pilotende (409)
    const blockiert = vertragsAenderungPlanen(pilot.lebenszyklus, {
      heute: "2027-03-02",
      gueltigAb: "2027-03-02",
      durch: "betreiber-synth",
      grund: "pilot_umwandlung",
    });
    expect(blockiert.ok).toBe(false);

    const ang = angebotAnlegen({
      angebotId: "ang-wr10-1",
      raum: "t-wr10-ang",
      mandantId: "m-wr10-ang",
      erstelltAm: "2026-12-28",
      gueltigBis: "2027-01-31",
      durch: "betreiber-synth",
      tarifId: "basis",
      preisversion: AKTUELLE_PREISVERSION,
      positionen: [{ id: "a-g", art: "grundtarif", bezeichnung: "Basis", menge: 1, einzelpreisCent: 8900, intervall: "monatlich" }],
    });
    expect(ang.ok).toBe(true);
    const versendet = angebotStatusWechseln(ang.angebot, { nach: "gesendet", am: "2026-12-28", durch: "betreiber-synth" });
    expect(versendet.ok).toBe(true);
    const stilleUebernahme = angebotInVertragUebernehmen(versendet.angebot, {
      gueltigAb: "2027-01-01",
      durch: "betreiber-synth",
    });
    expect(stilleUebernahme.ok).toBe(false);
  });

  it("4. prüft individuelle Rabatte (20 % vs. 10 % höherer gewinnt, Zusatz-%/Festbetrag, Ablauf, Ausschlüsse)", () => {
    const pv = preisversion(AKTUELLE_PREISVERSION);
    expect(istPostenRabattfaehig(pv, { art: "ki_paket" })).toBe(false);
    expect(istPostenRabattfaehig(pv, { art: "einrichtungsgebuehr", einmalig: true })).toBe(false);

    const aktiv = rabatteAnwenden({
      rabattfaehigBasisCent: 100000n,
      nichtRabattfaehigBasisCent: 19900n,
      stichtag: "2027-01-15",
      rabatte: [
        { id: "r-jahr", kategorie: "standard", art: "prozent", prozent: 10, bezeichnung: "Jahr 10%" },
        { id: "r-pilot", kategorie: "standard", art: "prozent", prozent: 20, bezeichnung: "Pilot 20%" },
        { id: "r-ind", kategorie: "individuell_prozent", art: "prozent", prozent: 5, modus: "kaskadiert", gueltigVon: "2027-01-01", gueltigBis: "2027-01-31" },
        { id: "r-fix", kategorie: "festbetrag", art: "festbetrag_cent", betragCent: 1000, gueltigVon: "2027-01-01", gueltigBis: "2027-01-31" },
      ],
    });
    // 100000 -> -20 % = 80000 (10 % wird nicht gestapelt) -> -5 % = 76000 -> -1000 = 75000; + 19900 unrabattiert = 94900
    expect(aktiv.nettoCent).toBe(94900);

    const abgelaufen = rabatteAnwenden({
      rabattfaehigBasisCent: 100000n,
      nichtRabattfaehigBasisCent: 19900n,
      stichtag: "2027-02-01",
      rabatte: [
        { id: "r-jahr", kategorie: "standard", art: "prozent", prozent: 10, bezeichnung: "Jahr 10%" },
        { id: "r-pilot", kategorie: "standard", art: "prozent", prozent: 20, bezeichnung: "Pilot 20%" },
        { id: "r-ind", kategorie: "individuell_prozent", art: "prozent", prozent: 5, modus: "kaskadiert", gueltigVon: "2027-01-01", gueltigBis: "2027-01-31" },
        { id: "r-fix", kategorie: "festbetrag", art: "festbetrag_cent", betragCent: 1000, gueltigVon: "2027-01-01", gueltigBis: "2027-01-31" },
      ],
    });
    // Nach Ablauf der individuellen Rabatte am 01.02. bleibt nur der höhere Standardrabatt (20 %)
    expect(abgelaufen.nettoCent).toBe(99900);
  });

  it("5. bewertet Vertragskündigung fristgerecht/verspätet, erhält Enddatum und löscht niemals Daten", () => {
    expect(LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    const lz = vertragsLebenszyklusAnlegen({
      raum: "t-wr10-knd",
      mandantId: "m-wr10-knd",
      erstelltAm: "2026-12-01",
      gueltigAb: "2027-01-01",
      durch: "betreiber-synth",
      tarifId: "basis",
      preisversion: AKTUELLE_PREISVERSION,
      positionen: [{ id: "k-g", art: "grundtarif", bezeichnung: "Basis", menge: 1, einzelpreisCent: 8900, intervall: "monatlich" }],
      vertraglicheGrundlage: NACHWEIS_OK,
    });
    expect(lz.ok).toBe(true);

    const fristgerecht = kuendigungBewerten(lz.lebenszyklus, "2027-01-10", { kuendigungsfristTage: 14 });
    expect(fristgerecht.ok).toBe(true);
    expect(fristgerecht.fristEingehalten).toBe(true);
    expect(fristgerecht.wirksamZum).toBe("2027-01-31");

    const verspaetet = kuendigungBewerten(lz.lebenszyklus, "2027-01-25", { kuendigungsfristTage: 14 });
    expect(verspaetet.ok).toBe(true);
    expect(verspaetet.fristEingehalten).toBe(false);
    expect(verspaetet.wirksamZum).toBe("2027-02-28");

    const geplant = vertragsAenderungPlanen(lz.lebenszyklus, {
      heute: "2026-12-28",
      gueltigAb: "2027-01-31",
      vertragsendeAm: "2027-01-31",
      durch: "betreiber-synth",
      grund: "kuendigung",
      status: "gekuendigt",
    });
    expect(geplant.ok).toBe(true);
    const standAktiv = vertragStandAm(geplant.lebenszyklus, "2027-01-15");
    expect(standAktiv.ok).toBe(true);
    expect(standAktiv.version.geplanterStatus).toBe("aktiv");
    expect(standAktiv.loeschung).toBe(false);

    const standGek = vertragStandAm(geplant.lebenszyklus, "2027-01-31");
    expect(standGek.ok).toBe(true);
    expect(standGek.version.geplanterStatus).toBe("gekuendigt");
    expect(standGek.version.vertragsendeAm).toBe("2027-01-31");
    expect(standGek.loeschung).toBe(false);
  });

  it("6. verarbeitet Zusatzmodule, separate Einrichtungsgebühr und 0-EUR-Inklusivposten (Klinik->Pflege)", async () => {
    const store = erstelleSpeicher();
    const snap = berechnungErstellen({
      abrechnungsMonat: "2027-01",
      preisversion: AKTUELLE_PREISVERSION,
      tarif: "enterprise",
      standorte: 4,
      planer: 6,
      pakete: ["klinik", "pflege"],
      einmalPositionen: [
        { id: "setup-ent", art: "einrichtungsgebuehr", text: "Einmalige Einrichtung Enterprise", menge: 1, einzelCent: 149900 },
        { id: "inkl-pflege", art: "addon_wiederkehrend", text: "Pflegepaket inklusive (Klinik zu Pflege)", menge: 1, einzelCent: 0 },
      ],
    });
    expect(berechnungSiegelPruefen(snap).gueltig).toBe(true);
    // Klinik (149 €) minus 99 € Inklusanrechnung = 50 €; Pflege wird nicht doppelt berechnet
    expect(snap.positionen.some((p) => p.art === "paket" && p.betragCent === 5000)).toBe(true);

    const re = await rechnungErstellen(store, {
      modus: "test",
      art: "monatlich",
      mandantId: "m-wr10-klinik",
      vertragId: "v-wr10-klinik",
      abrechnungsMonat: "2027-01",
      ausstellungsDatum: "2027-01-01",
      ustSatz: 19,
      betreiber: SYNTH_BETREIBER,
      mandantName: "Klinik Synthetik",
      mandantAnschrift: "Klinikweg 5, 10115 Berlin",
      preisBerechnung: snap,
    });
    expect(re.ok).toBe(true);
    expect(re.rechnung.positionen.some((p) => p.einmalig === true && p.betragCent === 149900)).toBe(true);
    expect(re.rechnung.positionen.some((p) => p.betragCent === 0)).toBe(true);

    const xml = xrechnungXmlErzeugen(fuerDokumentExport(re.rechnung), { zeit: FESTER_ZEITPUNKT });
    expect(xml.profil).toBe("XRechnung-3.0-UBL");
    expect(String(xml.xml)).toContain("1499.00");
    expect(String(xml.xml)).toContain("<cbc:LineExtensionAmount currencyID=\"EUR\">0.00</cbc:LineExtensionAmount>");
  });

  it("7. & 8. deckt Vollstorno, Teilkorrektur, Gutschrift, alle 7 Zahlungsstatus, Rücklastschrift & Mahnstopp ab", () => {
    expect(ZAHLUNGSZIEL_STANDARD_TAGE).toBe(14);
    expect(KULANZ_TAGE).toBe(14);
    expect(STANDARD_MAHNSTUFEN.every((s) => s.mahngebuehrCent === 0)).toBe(true);
    expect(ZAHLUNG_STATUS).toEqual([
      "offen", "teilbezahlt", "bezahlt", "ueberfaellig", "storniert", "erstattet", "ruecklastschrift",
    ]);

    let z = zustandErstellen({
      rechnungen: [
        { id: "r-storno", mandantId: "m1", rechnungsNummer: "RE-2027-001", ausgestelltAm: "2027-01-01", nettoCent: 10000, bruttoCent: 11900 },
        { id: "r-korr", mandantId: "m1", rechnungsNummer: "RE-2027-002", ausgestelltAm: "2027-01-01", nettoCent: 20000, bruttoCent: 23800 },
        { id: "r-pay", mandantId: "m2", rechnungsNummer: "RE-2027-003", ausgestelltAm: "2027-01-01", nettoCent: 10000, bruttoCent: 11900 },
        { id: "r-rl", mandantId: "m3", rechnungsNummer: "RE-2027-004", ausgestelltAm: "2027-01-01", nettoCent: 8000, bruttoCent: 9520 },
        { id: "r-open", mandantId: "m4", rechnungsNummer: "RE-2027-005", ausgestelltAm: "2027-01-01", nettoCent: 5000, bruttoCent: 5950 },
      ],
    });
    const origR1 = structuredClone(z.rechnungen[0]);

    // 7: Vollstorno + Doppel-Storno gesperrt
    const st = stornoErstellen(z, { ereignisId: "kb-st-1", rechnungId: "r-storno", korrekturNummer: "ST-2027-001", datum: "2027-01-05", grund: "Vollstorno wegen Testfehler", urheber: "ops" });
    expect(st.ok).toBe(true);
    expect(st.saldo.status).toBe("storniert");
    z = st.zustand;
    expect(z.rechnungen[0]).toStrictEqual(origR1);
    expect(stornoErstellen(z, { ereignisId: "kb-st-2", rechnungId: "r-storno", korrekturNummer: "ST-2027-002", datum: "2027-01-06", grund: "Zweiter Stornoversuch", urheber: "ops" }))
      .toMatchObject({ ok: false, code: "BEREITS_STORNIERT" });

    // 7: Teilkorrektur + Gutschrift + Überkorrektur gesperrt
    const tk = teilkorrekturErstellen(z, { ereignisId: "kb-tk-1", rechnungId: "r-korr", korrekturNummer: "TK-2027-001", datum: "2027-01-06", betragNettoCent: 5000, betragBruttoCent: 5950, grund: "Anteilige Preiskorrektur", urheber: "ops" });
    expect(tk.ok).toBe(true);
    z = tk.zustand;
    const gs = gutschriftErstellen(z, { ereignisId: "kb-gs-1", rechnungId: "r-korr", korrekturNummer: "GS-2027-001", datum: "2027-01-07", betragNettoCent: 2000, betragBruttoCent: 2380, grund: "Kulanzgutschrift Synthetik", urheber: "ops" });
    expect(gs.ok).toBe(true);
    z = gs.zustand;
    expect(gutschriftErstellen(z, { ereignisId: "kb-gs-2", rechnungId: "r-korr", korrekturNummer: "GS-2027-002", datum: "2027-01-08", betragNettoCent: 15000, betragBruttoCent: 17850, grund: "Zu hohe Gutschrift pruefen", urheber: "ops" }))
      .toMatchObject({ ok: false, code: "UEBERKORREKTUR_GESPERRT" });

    // 8: offen -> ueberfaellig, teilbezahlt -> bezahlt -> erstattet -> ruecklastschrift
    expect(rechnungSaldoBerechnen(z, "r-open", { stichtag: "2027-01-10" }).status).toBe("offen");
    expect(rechnungSaldoBerechnen(z, "r-open", { stichtag: "2027-01-20" }).status).toBe("ueberfaellig");

    const p1 = zahlungVerbuchen(z, { ereignisId: "z-1", rechnungId: "r-pay", betragCent: 4000, datum: "2027-01-10", referenz: "BANK-P1", urheber: "ops" });
    expect(p1.saldo.status).toBe("teilbezahlt");
    z = p1.zustand;
    const p2 = zahlungVerbuchen(z, { ereignisId: "z-2", rechnungId: "r-pay", betragCent: 7900, datum: "2027-01-12", referenz: "BANK-P2", urheber: "ops" });
    expect(p2.saldo.status).toBe("bezahlt");
    z = p2.zustand;
    const er = zahlungVerbuchen(z, { ereignisId: "z-3", rechnungId: "r-pay", art: "erstattung", betragCent: 11900, datum: "2027-01-15", referenz: "REF-1", urheber: "ops" });
    expect(er.saldo.status).toBe("erstattet");
    z = er.zustand;
    expect(zahlungVerbuchen(z, { ereignisId: "z-4", rechnungId: "r-pay", art: "erstattung", betragCent: 100, datum: "2027-01-16", referenz: "REF-2", urheber: "ops" }))
      .toMatchObject({ ok: false, code: "UEBERERSTATTUNG_GESPERRT" });

    const rlEin = zahlungVerbuchen(z, { ereignisId: "z-rl-1", rechnungId: "r-rl", betragCent: 9520, datum: "2027-01-10", referenz: "SEPA-1", urheber: "ops" });
    z = rlEin.zustand;
    const rlBack = zahlungVerbuchen(z, { ereignisId: "z-rl-2", rechnungId: "r-rl", art: "ruecklastschrift", betragCent: 9520, datum: "2027-01-14", referenz: "RL-1", urheber: "ops" });
    expect(rlBack.saldo.status).toBe("ruecklastschrift");
    z = rlBack.zustand;
    expect(zahlungVerbuchen(z, { ereignisId: "z-rl-3", rechnungId: "r-rl", art: "erstattung", betragCent: 100, datum: "2027-01-15", referenz: "RL-REF", urheber: "ops" }))
      .toMatchObject({ ok: false, code: "UEBERERSTATTUNG_GESPERRT" });

    // Automatische Mahnung bleibt gesperrt; offene Posten stoppen Storno/bezahlt/inKlaerung automatisch
    expect(mahnungAusloesen(z, { rechnungId: "r-open", stichtag: "2027-02-01", stufe: 1, urheber: "ops", liveFreigegeben: true }))
      .toMatchObject({ ok: false, code: "AUTO_MAHNUNG_GESPERRT" });
    const op = offenePostenBerechnen(z, { stichtag: "2027-01-25" });
    expect(op.posten.some((p) => p.rechnungId === "r-storno")).toBe(false);
    expect(op.posten.some((p) => p.rechnungId === "r-open")).toBe(true);

    // Netto-KPI spiegelt Vollstorno + Teilkorrektur + Gutschrift exakt wider
    const kpi = betreiberKpisBerechnen({ zustand: z, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31" });
    const erwartetBrutto = (11900 + 23800 + 11900 + 9520 + 5950) - (11900 + 5950 + 2380);
    expect(kpi.fakturiertBruttoCent).toBe(erwartetBrutto);
  });

  it("9. verhindert Doppelabrechnung und verbrannte Nummern bei wiederholtem Monatslauf", async () => {
    const store = erstelleSpeicher();
    const kunden = erzeugeSynthetischeKunden(12);
    let erstellerAufrufe = 0;
    const fn = async (k) => {
      erstellerAufrufe += 1;
      const snap = berechnungErstellen({ abrechnungsMonat: "2027-01", tarif: k.tarif, standorte: 1, planer: 2 });
      const re = await rechnungErstellen(store, {
        modus: "test",
        art: "monatlich",
        mandantId: k.mandantId,
        vertragId: k.vertragId,
        abrechnungsMonat: "2027-01",
        ausstellungsDatum: "2027-01-01",
        ustSatz: 19,
        betreiber: SYNTH_BETREIBER,
        preisBerechnung: snap,
      });
      return { ok: true, rechnungsNr: re.rechnung.nummer };
    };

    const lauf1 = await rechnungslaufAusfuehren(store, { modus: "test", monat: "2027-01", jetzt: "2027-01-01T08:00:00.000Z", kunden, rechnungErstellenFn: fn });
    expect(lauf1.monate[0].erstellt).toBe(12);
    expect(erstellerAufrufe).toBe(12);

    const zaehlerNach1 = (await zaehlerStandLesen(store, { modus: "test", jahr: 2027 })).lfd;
    const lauf2 = await rechnungslaufAusfuehren(store, { modus: "test", monat: "2027-01", jetzt: "2027-01-01T09:00:00.000Z", kunden, rechnungErstellenFn: fn });
    expect(lauf2.ok).toBe(true);
    expect(erstellerAufrufe).toBe(12);
    expect(lauf2.monate[0].eintraege.every((e) => e.uebersprungenBereitsErledigt === true)).toBe(true);
    expect((await zaehlerStandLesen(store, { modus: "test", jahr: 2027 })).lfd).toBe(zaehlerNach1);
  });

  it("10. setzt nach Server-Neustart via WAL-Checkpoint nahtlos fort und sperrt ZAHLUNG_TIMEOUT-Retry", async () => {
    const backing = new Map();
    const store1 = erstelleSpeicher(backing);
    const kunden = erzeugeSynthetischeKunden(10);
    let erstelltGesamt = 0;

    const laufAbgebrochen = await rechnungslaufAusfuehren(store1, {
      modus: "test",
      monat: "2027-01",
      jetzt: "2027-01-01T08:00:00.000Z",
      kunden,
      abbruch: () => erstelltGesamt >= 4,
      rechnungErstellenFn: async (k) => {
        const snap = berechnungErstellen({ abrechnungsMonat: "2027-01", tarif: k.tarif, standorte: 1, planer: 2 });
        const re = await rechnungErstellen(store1, {
          modus: "test",
          art: "monatlich",
          mandantId: k.mandantId,
          vertragId: k.vertragId,
          abrechnungsMonat: "2027-01",
          ausstellungsDatum: "2027-01-01",
          ustSatz: 19,
          betreiber: SYNTH_BETREIBER,
          preisBerechnung: snap,
        });
        erstelltGesamt += 1;
        return { ok: true, rechnungsNr: re.rechnung.nummer };
      },
    });
    expect(laufAbgebrochen.monate[0].erstellt).toBe(4);
    expect(laufAbgebrochen.monate[0].status).toBe(RECHNUNGSLAUF_STATUS.TEILWEISE);

    // Frische Store-Instanz über derselben Persistenz (Neustart-Simulation)
    const store2 = erstelleSpeicher(backing);
    const laufFortgesetzt = await rechnungslaufAusfuehren(store2, {
      modus: "test",
      monat: "2027-01",
      jetzt: "2027-01-01T08:05:00.000Z",
      kunden,
      rechnungErstellenFn: async (k) => {
        const snap = berechnungErstellen({ abrechnungsMonat: "2027-01", tarif: k.tarif, standorte: 1, planer: 2 });
        const re = await rechnungErstellen(store2, {
          modus: "test",
          art: "monatlich",
          mandantId: k.mandantId,
          vertragId: k.vertragId,
          abrechnungsMonat: "2027-01",
          ausstellungsDatum: "2027-01-01",
          ustSatz: 19,
          betreiber: SYNTH_BETREIBER,
          preisBerechnung: snap,
        });
        erstelltGesamt += 1;
        return { ok: true, rechnungsNr: re.rechnung.nummer };
      },
    });
    expect(laufFortgesetzt.ok).toBe(true);
    expect(erstelltGesamt).toBe(10);
    expect((await zaehlerStandLesen(store2, { modus: "test", jahr: 2027 })).lfd).toBe(10);

    // ZAHLUNG_TIMEOUT über Ausnahme-Warteschlange bleibt strikt nicht wiederholbar
    const ausn = await ausnahmeEintragen(store2, {
      raum: "t-wr10-timeout",
      mandantId: "m-wr10-timeout",
      art: "zahlungs_timeout",
      fehlerCode: "ZAHLUNG_TIMEOUT",
      meldung: "Gateway-Antwort ausgeblieben",
      jetzt: FESTER_ZEITPUNKT,
    });
    expect(ausn.ok).toBe(true);
    expect(ausn.eintrag.wiederholbar).toBe(false);
    expect(ausn.eintrag.status).toBe(AUSNAHME_STATUS.KLAERUNG_ERFORDERLICH);
    let retryAufgerufen = false;
    const retry = await ausnahmeWiederholen(store2, ausn.eintrag.id, {
      raum: "t-wr10-timeout",
      mandantId: "m-wr10-timeout",
      sofort: true,
      jetzt: FESTER_ZEITPUNKT,
      wiederholenFn: async () => {
        retryAufgerufen = true;
        return { ok: true };
      },
    });
    expect(retryAufgerufen).toBe(false);
    expect(retry).toMatchObject({ ok: false, status: 409, code: "NICHT_WIEDERHOLBAR" });
    const liste = await ausnahmenAuflisten(store2, { raum: "t-wr10-timeout" });
    expect(liste.eintraege).toHaveLength(1);
  });

  it("11. blockiert doppelten XLSX-V4-Import (SHA-256) und doppelte Zahlungsbuchung (ereignisId)", () => {
    const xlsx = baueSynthetischeV4Xlsx();
    const vorschau = excelV4ImportVorschau(xlsx);
    expect(vorschau.ok).toBe(true);

    const depot = { kunden: [], vertraege: [], importHistorie: [] };
    const imp1 = excelV4ImportUebernehmen(vorschau, { bestaetigt: true, modus: "test", zielDepot: depot });
    expect(imp1.ok).toBe(true);
    const imp2 = excelV4ImportUebernehmen(vorschau, { bestaetigt: true, modus: "test", zielDepot: depot });
    expect(imp2).toMatchObject({ ok: false, code: "SCHON_IMPORTIERT" });

    const z = zustandErstellen({
      rechnungen: [{ id: "r-dup", mandantId: "m1", rechnungsNummer: "RE-2027-010", ausgestelltAm: "2027-01-01", nettoCent: 8900, bruttoCent: 10591 }],
    });
    const z1 = zahlungVerbuchen(z, { ereignisId: "bank-ev-42", rechnungId: "r-dup", betragCent: 10591, datum: "2027-01-05", referenz: "B-42", urheber: "import:bank" });
    expect(z1.ok).toBe(true);
    const z2 = zahlungVerbuchen(z1.zustand, { ereignisId: "bank-ev-42", rechnungId: "r-dup", betragCent: 10591, datum: "2027-01-05", referenz: "B-42", urheber: "import:bank" });
    expect(z2).toMatchObject({ ok: false, code: "DUPLIKAT_EREIGNIS" });
  });

  it("12. bewahrt historische Rechnungssiegel nach Katalogwechsel und prüft PDF, XRechnung, Archiv & alle 4 Exportformate", async () => {
    const store = erstelleSpeicher();
    const altSnap = berechnungErstellen({
      abrechnungsMonat: "2026-12",
      preisversion: ALTE_PREISVERSION,
      tarif: "basis",
      standorte: 1,
      planer: 2,
    });
    const reAlt = await rechnungErstellen(store, {
      modus: "test",
      art: "monatlich",
      mandantId: "m-wr10-hist",
      vertragId: "v-wr10-hist",
      abrechnungsMonat: "2026-12",
      ausstellungsDatum: "2026-12-28",
      zahlungszielTage: 14,
      ustSatz: 19,
      betreiber: SYNTH_BETREIBER,
      mandantName: "Historie GmbH",
      mandantAnschrift: "Altweg 2, 10115 Berlin",
      preisBerechnung: altSnap,
    });
    expect(reAlt.ok).toBe(true);

    // Neuere Berechnung unter aktueller Preisversion verändert gespeicherte Alt-Rechnung nicht
    const neuSnap = berechnungErstellen({
      abrechnungsMonat: "2027-01",
      preisversion: AKTUELLE_PREISVERSION,
      tarif: "enterprise",
      standorte: 4,
      planer: 6,
    });
    expect(neuSnap.nettoCent).toBeGreaterThan(altSnap.nettoCent);

    const geladen = await rechnungLesen(store, reAlt.rechnung.nummer);
    expect(geladen.ok).toBe(true);
    expect(geladen.rechnung.nettoCent).toBe(altSnap.nettoCent);
    expect(rechnungSiegelPruefen(geladen.rechnung).gueltig).toBe(true);

    // Dokumentierter Cross-Module-Befund WR-03 -> WR-05: roh `menge: "1×"` wirft "Ungültige Menge."
    expect(() => rechnungPdfErzeugen(geladen.rechnung, { zeit: FESTER_ZEITPUNKT })).toThrow(/Ungültige Menge/);

    // PDF & XRechnung reproduzieren eingefrorene Beträge über den Brücken-Adapter
    const reFuerDok = fuerDokumentExport(geladen.rechnung);
    const pdf = rechnungPdfErzeugen(reFuerDok, { zeit: FESTER_ZEITPUNKT });
    expect(pdf.bytes).toBeGreaterThan(0);
    expect(Buffer.from(pdf.pdf).subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const xml = xrechnungXmlErzeugen(reFuerDok, { zeit: FESTER_ZEITPUNKT });
    expect(xml.profil).toBe("XRechnung-3.0-UBL");
    expect(String(xml.xml)).toContain(geladen.rechnung.bruttoEuroText);

    // Archiv-Ablage (8 Jahre Aufbewahrung nach § 14b UStG / BEG IV), Einzelabruf & Sammel-ZIP (CRC-32)
    expect(ARCHIV_AUFBEWAHRUNG_JAHRE).toBe(8);
    const abgelegt = await archivAblegen(store, {
      mandantId: "m-wr10-hist",
      vertragId: "v-wr10-hist",
      rechnungNummer: geladen.rechnung.nummer,
      jahr: "2026",
      monat: "12",
      pdf: pdf.pdf,
      xml: xml.xml,
      istTestrechnung: true,
      zeit: FESTER_ZEITPUNKT,
    });
    expect(abgelegt.ok).toBe(true);

    const einzel = await archivEinzelLaden(store, {
      mandantId: "m-wr10-hist",
      archId: abgelegt.eintrag.archId,
    });
    expect(einzel.ok).toBe(true);
    expect(Buffer.from(einzel.pdf).equals(Buffer.from(pdf.pdf))).toBe(true);

    const sammel = await archivSammelZipErzeugen(store, { mandantId: "m-wr10-hist", jahr: "2026" });
    expect(sammel.ok).toBe(true);
    const archZip = leseZip(sammel.zip);
    expect(archZip.size).toBeGreaterThanOrEqual(2);

    // Alle 4 Buchhaltungsexport-Formate (CSV, DATEV EXTF, XLSX, ZIP)
    const expZustand = zustandErstellen({
      rechnungen: [{
        id: geladen.rechnung.nummer,
        mandantId: "m-wr10-hist",
        rechnungsNummer: geladen.rechnung.nummer,
        ausgestelltAm: "2026-12-28",
        nettoCent: geladen.rechnung.nettoCent,
        bruttoCent: geladen.rechnung.bruttoCent,
      }],
    });
    for (const format of ["csv", "datev_extf", "xlsx", "zip"]) {
      const exp = exportErzeugen({
        art: "rechnungsjournal",
        format,
        zustand: expZustand,
        zeitraumVon: "2026-12-01",
        zeitraumBis: "2026-12-31",
        betreiberMeta: { firma: SYNTH_BETREIBER.firma },
      });
      if (format === "datev_extf") {
        expect(exp.hinweis).toBe(DATEV_HINWEIS);
        expect(String(exp.daten)).toContain("EXTF");
      } else if (format === "csv") {
        expect(String(exp.daten)).toContain(geladen.rechnung.nummer);
      } else {
        const zInhalt = leseZip(exp.daten);
        expect(zInhalt.size).toBeGreaterThanOrEqual(format === "zip" ? 3 : 2);
      }
    }
  });
});
