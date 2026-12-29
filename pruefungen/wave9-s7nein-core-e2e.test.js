/* ==========================================================================
   S7-KERN-E2E (Kernfunktionen)
   Isolierter lokaler E2E-Durchlauf über alle sechs zugewiesenen IDs:
     0. 13/13 harte Locks bleiben fest geschlossen (Fail-Closed-Inventar)
     1. 21.01 — Automatische Ausfall- und Nachbesetzungskette
        (Opt-in, Master-Aus/404, Demo-Sperre, Ablehnung, Timeout/Claim,
        Pause/Fortsetzen, Abbruch, Restart-Recovery, Zusage, Zustellfehler/Eskalation)
     2. 64-V4-A + 65 + 66 + 67 — Vertrag → unveränderliche Rechnung →
        Zahlung/SEPA-Adapter (inkl. GRENKE `unbestaetigt`-Schutz) →
        Vertragsänderung/Kündigung (Nummernkreise, Hashkette, Storno/Gutschrift)
     3. 72 — Lösch-/Aufbewahrungsfristen + Hashketten-Anker
        (`exportieren`/`pruefen`) + Art.-17-Sperrprüfung

   Ausschließlich synthetische Daten, Temp-Verzeichnisse und prozessinterne DI.
   Keine Live-Mails, keine echten Zahlungen, kein Netz, keine Änderungen an
   `server/lib/bank/*`.
   ========================================================================== */
// zeit-ok: feste synthetische Stichtage in isolierter E2E-Prüfung.
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { deflateRawSync } from "node:zlib";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  AUSFALLKETTE_ZUSTAENDE as Z,
  ausfallketteBereitschaft,
  ausfallketteMasterAn,
  sichtbareKetteFuerApi,
} from "../server/lib/ausfallkette.mjs";
import {
  AUTO_MAHNUNG_LIVE_FREIGEGEBEN as MODELL_AUTO_MAHNUNG,
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN as MODELL_AUTO_LAUF,
  AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN as MODELL_AUTO_VERSAND,
  V4_BLAETTER_15,
} from "../server/lib/abrechnung/abrechnung-modell.mjs";
import {
  excelV4ImportUebernehmen,
  excelV4ImportVorschau,
} from "../server/lib/abrechnung/excel-v4-import.mjs";
import {
  angebotAnlegen,
  angebotInVertragUebernehmen,
  angebotStatusWechseln,
} from "../server/lib/abrechnung/angebote-uebernahme.mjs";
import {
  LOESCHUNG_DURCH_VERTRAGSENDE,
  kuendigungBewerten,
  lebenszyklusPruefen,
  vertragStandAm,
  vertragsAenderungPlanen,
} from "../server/lib/abrechnung/vertrags-lebenszyklus.mjs";
import {
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN as RECHNUNG_AUTO_LAUF,
  rechnungErstellen,
  rechnungLesen,
  rechnungSiegelPruefen,
  rechnungSpeichernUnveraenderlich,
  zaehlerStandLesen,
} from "../server/lib/abrechnung/rechnung-erstellung.mjs";
import {
  rechnungPdfErzeugen,
  xrechnungXmlErzeugen,
} from "../server/lib/abrechnung/rechnung-pdf-erechnung.mjs";
import {
  ARCHIV_AUFBEWAHRUNG_JAHRE,
  AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN as VERSAND_AUTO_VERSAND,
  archivAblegen,
  archivEinzelLaden,
  archivSuchen,
  crc32,
} from "../server/lib/abrechnung/rechnung-versand-archiv.mjs";
import {
  AUTO_MAHNUNG_LIVE_FREIGEGEBEN as KORREKTUR_AUTO_MAHNUNG,
  gutschriftErstellen,
  rechnungSaldoBerechnen,
  ruecklastschriftVerbuchen,
  stornoErstellen,
  zahlungVerbuchen,
  zustandErstellen,
} from "../server/lib/abrechnung/korrektur-mahnwesen.mjs";
import {
  BUCHUNG_AKTIV,
  LIVE_ZAHLUNG_FREIGEGEBEN,
  erzeugeMockZahlungsadapter,
  produktiverZahlungsadapterHolen,
  zahlungsadapterVertragPruefen,
} from "../server/lib/zahlungsadapter.mjs";
import {
  SEPA_AUTO_EINZUG_ERLAUBT,
  SEPA_BANK_LIMITS_STANDARD,
  SYNTHETISCHE_TEST_GLAEUBIGER_IDS,
  SYNTHETISCHE_TEST_IBANS,
  preNotificationBerechnen,
  sepaMandatValidieren,
  sepaPain008StrukturPruefen,
  sepaPain008VorschauXml,
  sepaSammelEinzugErstellen,
} from "../server/lib/sepa-mandat.mjs";
import {
  GRENKE_BANK_PROFIL,
  bankProfilBereitschaftPruefen,
  bankProfilErstellen,
} from "../server/lib/bank/grenke-profil.mjs";
import { erzeugeBankSchnittstelle } from "../server/lib/bank/bank-schnittstelle.mjs";
import {
  LOESCHWIRKUNG_FREIGEGEBEN,
  REGELREGISTER_WIRKSAM,
  aenderungAnwenden,
  antragPruefen,
  auswirkungsvorschau,
  registerAnkerErzeugen,
  registerAnkerPruefen,
  registerAnkerSchreiben,
  registerLeer,
  registerPruefen,
  wirksameRegeln,
} from "../server/lib/regelregister.mjs";
import { registerSchreiben } from "../server/lib/regelregister-ablage.mjs";
import {
  AUSGANG,
  TIP_DATEI,
  VERLAUF_DATEI,
  ankerTipExportieren,
  ankerTipPruefen,
} from "../werkzeug/regelregister-anker.mjs";
import {
  FREIGEGEBENE_UNTERLAGEN,
  annehmen,
  unterlagenFuerPruefungen,
} from "../server/lib/vertragsannahme.mjs";
import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { SELBSTSTART_BUCHT_PAKET } from "../server/lib/paketstand.mjs";
import { ALTPLAN_UPLOAD_AN } from "../server/funktionen/altplan-upload.mjs";
import {
  PLANDATEN_MINDEST,
  aufbewahrungFehler,
  raeumen,
  stichtage,
  vorschau,
} from "../server/lib/aufbewahrung.mjs";
import { LOESCHREGELN, gesperrteArten, vorlaeufigeRegeln } from "../server/lib/loeschregeln.mjs";
import { loeschlaufVorbereiten } from "../server/lib/loeschlauf.mjs";
import {
  bestandBereinigen,
  eintragAnhaengen,
  loeschbuchNeu,
  loeschbuchPruefen,
  loeschbuchSiegel,
  loeschungenAusSchreiben,
} from "../server/lib/loeschbuch.mjs";
import {
  annahmeAnkerLesen,
  annahmeAnkerPruefen,
  annahmeAnkerSchreiben,
  annahmeNachweisErstellen,
  annahmeNachweisKettePruefen,
} from "../server/lib/vertragsannahme-anker.mjs";
import { moduldatenZusammen } from "../server/lib/modulschreibwege.mjs";
import { bereitschaftZusammen } from "../server/lib/modul-bereitschaftsdienst.mjs";

const PFEFFER = ["pfeffer", "s7", "kern", "e2e", "nur", "synthetisch", "0123456789abcdef"].join("-");
const AK_DATUM = "2099-09-15";
const AK_JETZT = new Date("2099-09-10T08:00:00.000Z");
const AK_ZP = {
  zustellpruefungOk: true,
  zustellpruefungAm: "2099-09-01T09:00:00.000Z",
  zustellpruefungRef: "ZP-S7KERN-01",
};
const AK_AKTIV = { an: true, freigabeRef: "FG-S7KERN-01", ...AK_ZP };

const tempOrdner = [];
let datenDir;
let B;
let laden;
let akModul;
let takt;
let datenHandler;
let altAblage;
let altDaten;
let altZustand;
let altPfeffer;
let raumNr = 0;

function speicherAttrappe() {
  const daten = new Map();
  return {
    daten,
    async get(key, opt) {
      if (!daten.has(key)) return null;
      const val = daten.get(key);
      if (opt && opt.type === "text") return typeof val === "string" ? val : JSON.stringify(val);
      return structuredClone(val);
    },
    async getJSON(key) {
      return daten.has(key) ? structuredClone(daten.get(key)) : null;
    },
    async set(key, val) {
      daten.set(key, typeof val === "string" ? val : structuredClone(val));
    },
    async setJSON(key, val) {
      daten.set(key, structuredClone(val));
    },
    async setJSONWennNeu(key, val) {
      if (daten.has(key)) return false;
      daten.set(key, structuredClone(val));
      return true;
    },
    async delete(key) {
      daten.delete(key);
    },
    async list({ prefix = "" } = {}) {
      return {
        blobs: [...daten.keys()]
          .filter((k) => k.startsWith(prefix))
          .sort()
          .map((key) => ({ key })),
      };
    },
  };
}

function xmlEscapeMini(wert) {
  return String(wert)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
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
    wbSheetsXml.push(`<sheet name="${xmlEscapeMini(def.name)}" sheetId="${sheetNr}" r:id="${rid}"/>`);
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
    {
      name: "xl/workbook.xml",
      inhalt: `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${wbSheetsXml.join("")}</sheets></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      inhalt: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relsXml.join("")}<Relationship Id="rIdSst" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
    },
    {
      name: "xl/sharedStrings.xml",
      inhalt: `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sst.length}" uniqueCount="${sst.length}">${sst.map((s) => `<si><t>${xmlEscapeMini(s)}</t></si>`).join("")}</sst>`,
    },
    ...sheetEintraege,
  ]);
}

const person = (id, einheitId = "e1", rolle = "mitarbeiter", extra = {}) => ({
  id,
  vorname: `Vor${id}`,
  nachname: `Nach${id}`,
  rolle,
  bereich: einheitId,
  qualifikationen: [],
  eintritt: "2020-01-01",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId }],
  ...extra,
});

function basisBetrieb({ personen, abweichungen = {}, abwesenheiten = [], akKonfig = AK_AKTIV } = {}) {
  return {
    id: "m1",
    name: "S7-Kern Testbetrieb",
    bundesland: "NW",
    standorte: [{ id: "st1", name: "Standort Nord", bundesland: "NW" }],
    einheiten: [{ id: "e1", name: "Einheit Nord", standortId: "st1", pool: false }],
    dienstarten: [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "S", name: "Spät", start: "14:00", ende: "22:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    ],
    zyklus: { tage: ["-"] },
    anker: "2099-09-01",
    personen,
    abweichungen,
    abwesenheiten,
    krankmeldungen: [],
    erfassung: {},
    einstempeln: {},
    aenderungen: [],
    nachrichten: [],
    einspruenge: [],
    anfragen: [],
    freigaben: {},
    einstellungen: {
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      ...(akKonfig !== null ? { ausfallkette: akKonfig } : {}),
    },
  };
}

async function neuerRaum(mandant) {
  const raum = `s7-kern-e2e-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [mandant] }, { durch: "S7-Kern-E2E" });
  return raum;
}

const MA = (raum, id, extra = {}) => ({ rolle: "mitarbeiter", person: id, bestand: raum, betrieb: 0, mandantId: "m1", ...extra });
const PL = (raum, id = "p1", extra = {}) => ({ rolle: "planer", person: id, bestand: raum, betrieb: 0, mandantId: "m1", ...extra });

async function neuesTempVerz(praefix) {
  const dir = await mkdtemp(path.join(tmpdir(), `centric-s7kern-${praefix}-`));
  tempOrdner.push(dir);
  return dir;
}

beforeAll(async () => {
  altAblage = process.env.CENTRIC_ABLAGE;
  altDaten = process.env.CENTRIC_DATEN;
  altZustand = process.env.CENTRIC_ZUSTAND;
  altPfeffer = process.env.CENTRIC_PFEFFER;
  datenDir = await neuesTempVerz("ablage");
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_DATEN = datenDir;
  process.env.CENTRIC_PFEFFER = PFEFFER;
  delete process.env.CENTRIC_ZUSTAND;

  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  const ablage = await import("../server/lib/ablage.mjs");
  laden = () => ablage.getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  akModul = await import("../server/lib/ausfallkette.mjs");
  takt = await import("../server/lib/ausfallkette-takt.mjs");
  datenHandler = (await import("../server/funktionen/daten.mjs")).default;
});

afterEach(async () => {
  while (tempOrdner.length > 1) {
    const dir = tempOrdner.pop();
    await rm(dir, { recursive: true, force: true });
  }
});

afterAll(async () => {
  await rm(datenDir, { recursive: true, force: true });
  if (altAblage === undefined) delete process.env.CENTRIC_ABLAGE;
  else process.env.CENTRIC_ABLAGE = altAblage;
  if (altDaten === undefined) delete process.env.CENTRIC_DATEN;
  else process.env.CENTRIC_DATEN = altDaten;
  if (altZustand === undefined) delete process.env.CENTRIC_ZUSTAND;
  else process.env.CENTRIC_ZUSTAND = altZustand;
  if (altPfeffer === undefined) delete process.env.CENTRIC_PFEFFER;
  else process.env.CENTRIC_PFEFFER = altPfeffer;
});

describe("S7-Kern-E2E — 0. Alle 13/13 harten Locks bleiben geschlossen", () => {
  it("hält sämtliche Rechts-, Zahlungs-, Versand- und Löschsperren fail-closed", () => {
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
    expect(MODELL_AUTO_LAUF).toBe(false);
    expect(RECHNUNG_AUTO_LAUF).toBe(false);
    expect(MODELL_AUTO_VERSAND).toBe(false);
    expect(VERSAND_AUTO_VERSAND).toBe(false);
    expect(MODELL_AUTO_MAHNUNG).toBe(false);
    expect(KORREKTUR_AUTO_MAHNUNG).toBe(false);
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(FREIGEGEBENER_STAND).toBeNull();
    expect(ALTPLAN_UPLOAD_AN).toBe(false);
    expect(LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    expect(akModul.AUSFALLKETTE_AN).toBe(false);
    expect(ausfallketteMasterAn({})).toBe(false);
  });
});

describe("S7-Kern-E2E — 1. ID 21.01 Ausfall- und Nachbesetzungskette (E2E)", () => {
  it("erzwingt Master-Aus (404), Opt-in mit Zustellprüfung und Demo-Sperre (403)", async () => {
    const mOhne = basisBetrieb({
      personen: [person("x1"), person("k1"), person("p1", "e1", "planer", { imSchichtdienst: false })],
      abweichungen: { [`x1|${AK_DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab-1", personId: "x1", art: "krank", von: AK_DATUM, bis: AK_DATUM }],
      akKonfig: { an: true, freigabeRef: "FG-OHNE-ZP" },
    });
    const rOhne = await neuerRaum(mOhne);

    const berMasterAus = ausfallketteBereitschaft(mOhne, { env: { CENTRIC_AUSFALLKETTE_AN: "false" } });
    expect(berMasterAus.bereit).toBe(false);
    expect(berMasterAus.fehlend).toContain("MASTER_SCHALTER_AUS");
    expect(berMasterAus.fehlend).toContain("ZUSTELLPRUEFUNG_OFFEN");

    // Ohne gültige Zustellprüfung auch bei prozessinternem DI-Master=true fail-closed.
    expect(await takt.ketteStartenOderAktualisieren({
      store: laden(), raum: rOhne, mandantId: "m1", datum: AK_DATUM, dienstId: "F",
      ausloeser: "krankmeldung_endgueltig", ausfallPersonId: "x1", jetzt: AK_JETZT, opt: { an: true },
    })).toBeNull();

    // HTTP-Endpunkte bleiben bei AUSFALLKETTE_AN=false dunkel (unauthentifiziert 401, authentifiziert 404).
    const rUnauth = await datenHandler(new Request("http://localhost:3000/api/ausfallkette-status", { method: "GET", headers: { host: "localhost:3000" } }), {});
    expect(rUnauth.status).toBe(401);
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const { token } = await sitzungAnlegen({
      bestand: rOhne, name: "Planer S7-Kern", rolle: "planer", person: "p1", betrieb: 0, mandantId: "m1",
    }, 3600 * 1000);
    const hdr = { host: "localhost:3000", origin: "http://localhost:3000", authorization: `Bearer ${token}` };
    const rStatus = await datenHandler(new Request("http://localhost:3000/api/ausfallkette-status", { method: "GET", headers: hdr }), {});
    expect(rStatus.status).toBe(404);
    const rSteuern = await datenHandler(new Request("http://localhost:3000/api/ausfallkette-steuern", {
      method: "POST",
      headers: { ...hdr, "content-type": "application/json" },
      body: JSON.stringify({ ketteId: "ak-test", aktion: "pause" }),
    }), {});
    expect(rSteuern.status).toBe(404);

    // Demo-Sitzung darf weder antworten noch steuern (403).
    const mAktiv = basisBetrieb({
      personen: [person("x1"), person("k1"), person("p1", "e1", "planer", { imSchichtdienst: false })],
      abweichungen: { [`x1|${AK_DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab-2", personId: "x1", art: "krank", von: AK_DATUM, bis: AK_DATUM }],
    });
    const rAktiv = await neuerRaum(mAktiv);
    const start = await takt.ketteStartenOderAktualisieren({
      store: laden(), raum: rAktiv, mandantId: "m1", datum: AK_DATUM, dienstId: "F",
      ausloeser: "krankmeldung_endgueltig", ausfallPersonId: "x1", jetzt: AK_JETZT, opt: { an: true },
    });
    expect(start.kette.status).toBe(Z.WARTET_ANTWORT);
    const anfrageId = start.kette.offeneAnfragen[0].anfrageId;

    expect((await takt.angebotZusagenInKette({
      store: laden(), sitzung: MA(rAktiv, "k1", { demo: true }), ketteId: start.kette.id, anfrageId, jetzt: AK_JETZT, opt: { an: true },
    })).status).toBe(403);
    expect((await takt.angebotAbsagenInKette({
      store: laden(), sitzung: MA(rAktiv, "k1", { demo: true }), ketteId: start.kette.id, anfrageId, jetzt: AK_JETZT, opt: { an: true },
    })).status).toBe(403);
    expect((await takt.ketteSteuernAktion({
      store: laden(), sitzung: PL(rAktiv, "p1", { demo: true }), ketteId: start.kette.id, aktion: "abbrechen", jetzt: AK_JETZT, opt: { an: true },
    })).status).toBe(403);
    expect((await takt.ketteSteuernAktion({
      store: laden(), sitzung: PL(rAktiv, "p1", { nurSicherung: true }), ketteId: start.kette.id, aktion: "pause", jetzt: AK_JETZT, opt: { an: true },
    })).status).toBe(403);
  });

  it("durchläuft Ablehnung → Timeout/Claim → Pause/Fortsetzen → Neustart → Zusage (inkl. Datenschutz)", async () => {
    const m = basisBetrieb({
      personen: [
        person("x1"),
        person("k1"),
        person("k2"),
        person("k3"),
        person("p1", "e1", "planer", { imSchichtdienst: false }),
      ],
      abweichungen: { [`x1|${AK_DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab-e2e", personId: "x1", art: "krank", von: AK_DATUM, bis: AK_DATUM }],
    });
    const raum = await neuerRaum(m);
    const start = await takt.ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: AK_DATUM, dienstId: "F",
      ausloeser: "krankmeldung_endgueltig", ausfallPersonId: "x1", jetzt: AK_JETZT, opt: { an: true },
    });
    expect(start.neu).toBe(true);
    expect(start.kette.status).toBe(Z.WARTET_ANTWORT);
    expect(start.kette.offeneAnfragen).toHaveLength(1);

    // Datenschutz-Projektion entfernt ausfallPersonId & neutralisiert Krankheitsbegriff.
    const apiKette = sichtbareKetteFuerApi(start.kette, { voll: true });
    expect(apiKette.ausfallPersonId).toBeUndefined();
    expect(JSON.stringify(apiKette).toLowerCase()).not.toContain("krank");

    const erste = start.kette.offeneAnfragen[0];
    // 1) Ablehnung -> Weiterleitung an zweiten Kandidaten.
    const abs = await takt.angebotAbsagenInKette({
      store: laden(),
      sitzung: MA(raum, erste.personId),
      ketteId: start.kette.id,
      anfrageId: erste.anfrageId,
      jetzt: new Date(AK_JETZT.getTime() + 60_000),
      opt: { an: true },
    });
    expect(abs.status).toBe(200);
    const kNachAbs = await laden().get(takt.ketteSchluessel(raum, "m1", start.kette.id), { type: "json" });
    expect(kNachAbs.status).toBe(Z.WARTET_ANTWORT);
    const zweite = kNachAbs.offeneAnfragen[0];
    expect(zweite.personId).not.toBe(erste.personId);

    // 2) Pause -> nach Frist kein Fortschritt -> Fortsetzen mit opt.an=false gesperrt (409) -> mit true fortgesetzt.
    const pause = await takt.ketteSteuernAktion({
      store: laden(), sitzung: PL(raum), ketteId: start.kette.id, aktion: "pause",
      jetzt: new Date(AK_JETZT.getTime() + 120_000), opt: { an: true },
    });
    expect(pause.status).toBe(200);
    expect(pause.kette.status).toBe(Z.PAUSIERT);
    await takt.ausfallNachfassen(laden(), {
      jetzt: new Date(Date.parse(zweite.fristBis || kNachAbs.fristBis) + 60_000),
      opt: { an: true },
    });
    expect((await laden().get(takt.ketteSchluessel(raum, "m1", start.kette.id), { type: "json" })).status).toBe(Z.PAUSIERT);

    expect((await takt.ketteSteuernAktion({
      store: laden(), sitzung: PL(raum), ketteId: start.kette.id, aktion: "fortsetzen",
      jetzt: new Date(AK_JETZT.getTime() + 180_000), opt: { an: false },
    })).status).toBe(409);

    const fort = await takt.ketteSteuernAktion({
      store: laden(), sitzung: PL(raum), ketteId: start.kette.id, aktion: "fortsetzen",
      jetzt: new Date(AK_JETZT.getTime() + 180_000), opt: { an: true },
    });
    expect(fort.status).toBe(200);
    expect(fort.kette.status).toBe(Z.WARTET_ANTWORT);

    // 3) Fristablauf (Timeout) über restart-festen Worker -> Weiterleitung an dritten Kandidaten.
    const nachTimeout = new Date(Date.parse(fort.kette.fristBis) + 30_000);
    const workerRes = await takt.ausfallNachfassen(laden(), { jetzt: nachTimeout, opt: { an: true } });
    expect(workerRes.bearbeitet).toBeGreaterThanOrEqual(1);
    const kNachTimeout = await laden().get(takt.ketteSchluessel(raum, "m1", start.kette.id), { type: "json" });
    expect(kNachTimeout.status).toBe(Z.WARTET_ANTWORT);
    const dritte = kNachTimeout.offeneAnfragen[0];
    expect([erste.personId, zweite.personId]).not.toContain(dritte.personId);

    // 4) Simulierter Prozess-Neustart -> Zusage -> BESETZT.
    vi.resetModules();
    const ablageNeu = await import("../server/lib/ablage.mjs");
    const taktNeu = await import("../server/lib/ausfallkette-takt.mjs");
    const storeNeu = ablageNeu.getStore({ name: "centric", consistency: "strong" });
    const zusage = await taktNeu.angebotZusagenInKette({
      store: storeNeu,
      sitzung: MA(raum, dritte.personId),
      ketteId: start.kette.id,
      anfrageId: dritte.anfrageId,
      jetzt: new Date(nachTimeout.getTime() + 10_000),
      opt: { an: true },
    });
    expect(zusage.status).toBe(200);
    expect(zusage.kette.status).toBe(Z.BESETZT);
    expect(zusage.kette.besetztDurch).toBe(dritte.personId);
    const bestandNach = await B.bestandLesenStreng(storeNeu, raum);
    expect(bestandNach.bestand.mandanten[0].abweichungen[`${dritte.personId}|${AK_DATUM}`]).toBe("F");
  });

  it("leitet bei Zustellfehler weiter, eskaliert ohne Restkandidaten und bricht sauber ab", async () => {
    const mEsk = basisBetrieb({
      personen: [person("x1"), person("k1"), person("p1", "e1", "planer", { imSchichtdienst: false })],
      abweichungen: { [`x1|${AK_DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab-z", personId: "x1", art: "krank", von: AK_DATUM, bis: AK_DATUM }],
    });
    const rEsk = await neuerRaum(mEsk);
    const sEsk = await takt.ketteStartenOderAktualisieren({
      store: laden(), raum: rEsk, mandantId: "m1", datum: AK_DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: AK_JETZT, opt: { an: true },
    });
    const zf = await takt.aufZustellfehlerReagieren({
      store: laden(),
      raum: rEsk,
      mandantId: "m1",
      ketteId: sEsk.kette.id,
      anfrageId: sEsk.kette.offeneAnfragen[0].anfrageId,
      jetzt: new Date(AK_JETZT.getTime() + 10_000),
      opt: { an: true },
    });
    expect(zf.kette.status).toBe(Z.ESKALIERT);
    expect(zf.kette.eskalation?.grund).toBe("kandidaten_erschoepft");

    const abb = await takt.ketteSteuernAktion({
      store: laden(), sitzung: PL(rEsk), ketteId: sEsk.kette.id, aktion: "abbrechen",
      jetzt: new Date(AK_JETZT.getTime() + 20_000), opt: { an: true },
    });
    expect(abb.status).toBe(200);
    expect(abb.kette.status).toBe(Z.ABGEBROCHEN);
    expect(await laden().get(takt.warteSchluessel(rEsk, "m1", sEsk.kette.id), { type: "json" })).toBeNull();
  });
});

describe("S7-Kern-E2E — 2. IDs 64-V4-A + 65 + 66 + 67 (Vertrag → Rechnung → Zahlung/SEPA → Änderung/Kündigung)", () => {
  it("führt den kompletten V4-A-, Rechnungs-, SEPA-/GRENKE-, Korrektur- und Kündigungsablauf aus", async () => {
    const store = speicherAttrappe();
    const synthIban = SYNTHETISCHE_TEST_IBANS[0];
    const synthCredId = SYNTHETISCHE_TEST_GLAEUBIGER_IDS[0];

    // --- 64-V4-A: XLSX-V4-Import -> Angebot -> bestätigter Vertrag ---
    const kundenDef = V4_BLAETTER_15.find((b) => b.name === "Kunden");
    const vertraegeDef = V4_BLAETTER_15.find((b) => b.name === "Vertraege");
    const xlsxBuf = baueSynthetischeV4Xlsx({
      Kunden: {
        kopf: [...kundenDef.pflichtSpalten, "IBAN"],
        zeilen: [["K-S7-001", "Pflegeheim Beispiel GmbH", "Beispielstraße 1", "10115", "Berlin", synthIban]],
      },
      Vertraege: {
        kopf: vertraegeDef.pflichtSpalten,
        zeilen: [["V-S7-001", "K-S7-001", "pro", "2026-10-01", "aktiv"]],
      },
    });
    const vorschauV4 = excelV4ImportVorschau(xlsxBuf);
    expect(vorschauV4.ok).toBe(true);
    expect(vorschauV4.fehlendeBlaetter).toEqual([]);
    expect(JSON.stringify(vorschauV4)).not.toContain(synthIban.replace(/\s+/g, ""));
    const uebernahmeV4 = excelV4ImportUebernehmen(vorschauV4, { bestaetigt: true, durch: "betreiber-s7kern" });
    expect(uebernahmeV4.ok).toBe(true);

    const ang = angebotAnlegen({
      angebotId: "ANG-S7-001",
      raum: "r-s7-kern-e2e",
      mandantId: "m-s7-kern-e2e",
      erstelltAm: "2026-09-10",
      gueltigBis: "2026-10-15",
      tarifId: "pro",
      standorte: 1,
      planer: 2,
      zahlweise: "monat",
      durch: "betreiber-s7kern",
      positionen: [{ id: "pos-pro", art: "grundtarif", bezeichnung: "Business (Pro)", menge: 1, einzelpreisCent: 15900, intervall: "monatlich" }],
    });
    expect(ang.ok).toBe(true);

    // Unbestätigtes Angebot darf nicht übernommen werden (fail-closed).
    expect(angebotInVertragUebernehmen(ang.angebot, {
      vertragStartDatum: "2026-10-01",
      stichtag: "2026-09-15",
      durch: "betreiber-s7kern",
    }).ok).toBe(false);

    const angGes = angebotStatusWechseln(ang.angebot, {
      nach: "gesendet",
      am: "2026-09-11",
      durch: "betreiber-s7kern",
    });
    expect(angGes.ok).toBe(true);
    const angBest = angebotStatusWechseln(angGes.angebot, {
      nach: "bestaetigt",
      am: "2026-09-12",
      bestaetigungNachweis: {
        art: "angebot_bestaetigung",
        referenz: "PDF-Freigabe-S7KERN",
        bestaetigtAm: "2026-09-12",
        bestaetigtDurch: "betreiber-s7kern",
      },
      durch: "betreiber-s7kern",
    });
    expect(angBest.ok).toBe(true);

    const vRes = angebotInVertragUebernehmen(angBest.angebot, {
      vertragId: "V-S7-001",
      vertragStartDatum: "2026-10-01",
      stichtag: "2026-09-15",
      durch: "betreiber-s7kern",
    });
    expect(vRes.ok).toBe(true);
    expect(lebenszyklusPruefen(vRes.vertrag).ok).toBe(true);

    // Idempotente Wiederholung liefert denselben Vertrag; abweichender Start -> 409.
    const vWdh = angebotInVertragUebernehmen(angBest.angebot, {
      vertragId: "V-S7-001",
      vertragStartDatum: "2026-10-01",
      stichtag: "2026-09-15",
      bestehendeVertraege: [vRes.vertrag],
      durch: "betreiber-s7kern",
    });
    expect(vWdh.ok).toBe(true);
    expect(vWdh.idempotent).toBe(true);
    const vAbw = angebotInVertragUebernehmen(angBest.angebot, {
      vertragId: "V-S7-001",
      vertragStartDatum: "2026-11-01",
      stichtag: "2026-09-15",
      bestehendeVertraege: [vRes.vertrag],
      durch: "betreiber-s7kern",
    });
    expect(vAbw.ok).toBe(false);
    expect(vAbw.status).toBe(409);

    // --- 65: Unveränderliche Rechnung, Nummernkreis, Siegel, Idempotenz, PDF/XRechnung, Archiv ---
    const betreiber = {
      name: "CENTRIC Testbetreiber",
      anschrift: "Musterweg 10, 10115 Berlin",
      steuernummer: "12/345/67890",
      ustId: "DE123456789",
    };
    const reBasis = {
      art: "monatlich",
      mandantId: "m-s7-kern-e2e",
      mandantName: "Pflegeheim Beispiel GmbH",
      mandantAnschrift: "Beispielstraße 1, 10115 Berlin",
      vertragId: "V-S7-001",
      abrechnungsMonat: "2026-10",
      ausstellungsDatum: "2026-10-01",
      zahlungszielTage: 14,
      ustSatz: 19,
      betreiber,
      positionen: [{ text: "CENTRIC Business (1 Standort)", mengeZahl: 1, einzelCent: 10000 }],
      schluessel: "oktober-2026",
      jetztIso: "2026-10-01T08:00:00.000Z",
    };

    // Produktiv-Nummernkreis RE- ist fest gesperrt.
    const reProd = await rechnungErstellen(store, { ...reBasis, modus: "produktiv" });
    expect(reProd.ok).toBe(false);
    expect(reProd.code).toBe("LIVE_GESPERRT");
    expect((await zaehlerStandLesen(store, { modus: "produktiv", jahr: 2026 })).lfd).toBe(0);

    const reTest = await rechnungErstellen(store, { ...reBasis, modus: "test" });
    expect(reTest.ok).toBe(true);
    expect(reTest.rechnung.nummer).toBe("TEST-2026-000001");
    expect(reTest.rechnung.nettoCent).toBe(10000);
    expect(reTest.rechnung.steuerCent).toBe(1900);
    expect(reTest.rechnung.bruttoCent).toBe(11900);
    expect(rechnungSiegelPruefen(reTest.rechnung).gueltig).toBe(true);
    expect(rechnungSiegelPruefen({ ...reTest.rechnung, bruttoCent: 12000 }).gueltig).toBe(false);

    // Überschreiben ist ausgeschlossen (unveränderlich).
    const ueberschreiben = await rechnungSpeichernUnveraenderlich(store, reTest.rechnung);
    expect(ueberschreiben.ok).toBe(false);
    expect(ueberschreiben.code).toBe("RECHNUNG_UNVERAENDERLICH");

    // Idempotente Wiederholung verbrennt keine Nummer.
    const reWdh = await rechnungErstellen(store, { ...reBasis, modus: "test" });
    expect(reWdh.ok).toBe(true);
    expect(reWdh.idempotent).toBe(true);
    expect(reWdh.rechnung.nummer).toBe("TEST-2026-000001");
    expect((await zaehlerStandLesen(store, { modus: "test", jahr: 2026 })).lfd).toBe(1);
    expect((await rechnungLesen(store, "TEST-2026-000001")).rechnung.siegel).toBe(reTest.rechnung.siegel);

    const pdf = rechnungPdfErzeugen(reTest.rechnung);
    expect(Buffer.from(pdf.pdf).subarray(0, 5).toString("ascii")).toBe("%PDF-");
    const xrechnung = xrechnungXmlErzeugen(reTest.rechnung);
    expect(xrechnung.xml).toContain("TEST-2026-000001");

    const arch = await archivAblegen(store, {
      mandantId: "m-s7-kern-e2e",
      vertragId: "V-S7-001",
      rechnungNummer: reTest.rechnung.nummer,
      jahr: "2026",
      monat: "10",
      pdf: pdf.pdf,
      xml: xrechnung.xml,
      istTestrechnung: true,
      zeit: "2026-10-01T08:05:00.000Z",
    });
    expect(arch.ok).toBe(true);
    expect(ARCHIV_AUFBEWAHRUNG_JAHRE).toBe(8);
    const suchTreffer = await archivSuchen(store, { mandantId: "m-s7-kern-e2e" });
    expect(suchTreffer).toHaveLength(1);
    expect((await archivEinzelLaden(store, { mandantId: "m-s7-kern-e2e", archId: suchTreffer[0].archId })).ok).toBe(true);
    expect((await archivEinzelLaden(store, { mandantId: "fremd-mandant", archId: suchTreffer[0].archId })).ok).toBe(false);

    // --- 66: SEPA-Adapter, Mock-Zahlungsadapter, GRENKE `unbestaetigt`-Schutz, Zahlung/RLS/Storno/Gutschrift ---
    const synthSchuldnerIban = SYNTHETISCHE_TEST_IBANS[1];
    const mandat = sepaMandatValidieren({
      mandatReferenz: "MAND-S7KERN-001",
      mandantId: "m-s7-kern-e2e",
      kontoinhaber: "Pflegeheim Beispiel GmbH",
      iban: synthSchuldnerIban,
      bic: "COBADEFFXXX",
      glaeubigerId: synthCredId,
      unterschriftsDatum: "2026-09-12",
      stichtag: "2026-10-01",
      schema: "CORE",
      sequenzTyp: "FRST",
      status: "aktiv",
    });
    expect(mandat.ok).toBe(true);
    expect(mandat.autoEinzugErlaubt).toBe(false);

    const preNot = preNotificationBerechnen({
      faelligkeitsDatum: "2026-10-20",
      schema: "CORE",
      cor1: false,
    });
    expect(preNot.ok).toBe(true);

    // SEPA-XML nur als synthetische Vorschau zulässig.
    expect(sepaPain008VorschauXml({ nurSynthetischeVorschau: false }).ok).toBe(false);
    const pain = sepaPain008VorschauXml({
      nurSynthetischeVorschau: true,
      nachrichtenId: "MSG-S7KERN-001",
      zahlungsInfoId: "PMT-S7KERN-001",
      mandatReferenz: "MAND-S7KERN-001",
      endeZuEndeId: "E2E-S7KERN-001",
      erstellungsZeitIso: "2026-10-01T08:00:00.000Z",
      faelligkeitsDatum: "2026-10-20",
      unterschriftsDatum: "2026-09-12",
      schema: "CORE",
      sequenzTyp: "FRST",
      betragCent: 11900,
      glaeubigerName: "CENTRIC Testbetreiber",
      glaeubigerIban: synthIban,
      glaeubigerBic: "COBADEFFXXX",
      glaeubigerId: synthCredId,
      schuldnerName: "Pflegeheim Beispiel GmbH",
      schuldnerIban: synthSchuldnerIban,
      verwendungszweck: "TEST-2026-000001",
    });
    expect(pain.ok).toBe(true);
    expect(pain.xml).toContain("LIVE_ZAHLUNG_FREIGEGEBEN=false");
    expect(sepaPain008StrukturPruefen(pain.xml).ok).toBe(true);

    const sammel = sepaSammelEinzugErstellen({
      modus: "synthetisch",
      erstellungsZeitIso: "2026-10-01T08:00:00.000Z",
      glaeubiger: {
        name: "CENTRIC Testbetreiber",
        iban: synthIban,
        bic: "COBADEFFXXX",
        glaeubigerId: synthCredId,
        adresse: { strtNm: "Musterweg", bldgNb: "10", pstCd: "10115", twnNm: "Berlin", ctry: "DE" },
      },
      bankLimits: SEPA_BANK_LIMITS_STANDARD,
      positionen: [{
        mandantId: "m-s7-kern-e2e",
        rechnungsNummer: reTest.rechnung.nummer,
        versuch: 1,
        betragCent: 11900,
        waehrung: "EUR",
        faelligkeitsDatum: "2026-10-20",
        versandDatum: "2026-10-01",
        verwendungszweck: "TEST-2026-000001",
        mandat: {
          mandatReferenz: "MAND-S7KERN-001",
          mandantId: "m-s7-kern-e2e",
          status: "aktiv",
          schema: "CORE",
          sequenzTyp: "FRST",
          unterschriftsDatum: "2026-09-12",
          aktivierungsDatum: "2026-09-13",
          kontoinhaber: "Pflegeheim Beispiel GmbH",
          iban: synthSchuldnerIban,
          bic: "COBADEFFXXX",
        },
      }],
    });
    expect(sammel.ok).toBe(true);
    expect(sammel.bankLimits.unbestaetigt).toBe(true);

    // Produktiver Zahlungsadapter und produktive Bank-Schnittstelle sind hart gesperrt.
    expect(produktiverZahlungsadapterHolen().ok).toBe(false);
    const mockAdapter = erzeugeMockZahlungsadapter();
    expect(zahlungsadapterVertragPruefen(mockAdapter).ok).toBe(true);

    // GRENKE `unbestaetigt`-Schutz (read-only Prüfung ohne Änderung an server/lib/bank/*).
    expect(GRENKE_BANK_PROFIL.unbestaetigt).toBe(true);
    expect(GRENKE_BANK_PROFIL.liveZulaessig).toBe(false);
    expect(bankProfilBereitschaftPruefen(GRENKE_BANK_PROFIL).bestaetigt).toBe(false);
    const ohneRef = bankProfilErstellen({ kanal: "ebics_3_0", teilnehmerId: "TEST1234" });
    expect(ohneRef.ok).toBe(true);
    expect(ohneRef.profil.unbestaetigt).toBe(true);
    const bankProd = erzeugeBankSchnittstelle({ modus: "produktiv" });
    expect(bankProd.einsatzbereit).toBe(false);
    expect(bankProd.liveZahlungFreigegeben).toBe(false);
    expect((await bankProd.auftragEinreichen({ mandantId: "m-s7-kern-e2e", idempotenzSchluessel: "idem-s7kern-01", art: "CDD", payload: "<xml/>" })).ok).toBe(false);
    const bankTest = erzeugeBankSchnittstelle({ modus: "test" });
    expect(bankTest.statusLesen().unbestaetigt).toBe(true);
    expect(bankTest.statusLesen().liveZahlungFreigegeben).toBe(false);

    // Zahlung -> Rücklastschrift -> Mahnstopp -> Gutschrift/Storno (unveränderliches Original).
    const z0 = zustandErstellen({
      rechnungen: [{
        id: "r-1",
        rechnungsNummer: reTest.rechnung.nummer,
        mandantId: "m-s7-kern-e2e",
        ausgestelltAm: "2026-10-01",
        faelligAm: "2026-10-15",
        nettoCent: 10000,
        bruttoCent: 11900,
        ustSatzProzent: 19,
        waehrung: "EUR",
        istTestrechnung: true,
        siegel: reTest.rechnung.siegel,
      }],
    });
    const zTeil = zahlungVerbuchen(z0, {
      ereignisId: "ev-teil-1",
      rechnungId: "r-1",
      mandantId: "m-s7-kern-e2e",
      waehrung: "EUR",
      betragCent: 5000,
      datum: "2026-10-05",
      quelle: "manuell",
      referenz: "BANK-REF-TEIL-1",
      urheber: "test-operator",
    });
    expect(zTeil.ok).toBe(true);
    expect(zTeil.saldo.status).toBe("teilbezahlt");

    const zRls = ruecklastschriftVerbuchen(zTeil.zustand, {
      ereignisId: "ev-rls-1",
      rechnungId: "r-1",
      mandantId: "m-s7-kern-e2e",
      waehrung: "EUR",
      betragCent: 5000,
      rCode: "MD01",
      datum: "2026-10-08",
      quelle: "manuell",
      referenz: "BANK-REF-RLS-1",
      urheber: "test-operator",
    });
    expect(zRls.ok).toBe(true);
    expect(zRls.saldo.status).toBe("ruecklastschrift");

    const zGut = gutschriftErstellen(zRls.zustand, {
      ereignisId: "ev-gut-1",
      rechnungId: "r-1",
      mandantId: "m-s7-kern-e2e",
      waehrung: "EUR",
      korrekturNummer: "GS-TEST-2026-000001",
      betragBruttoCent: 1900,
      datum: "2026-10-09",
      grund: "Synthetische Teilgutschrift im E2E-Test",
      urheber: "test-operator",
    });
    expect(zGut.ok).toBe(true);

    // Überkorrektur (> Restbetrag 10000 Cent) wird abgewiesen.
    expect(gutschriftErstellen(zGut.zustand, {
      ereignisId: "ev-gut-ueber",
      rechnungId: "r-1",
      mandantId: "m-s7-kern-e2e",
      waehrung: "EUR",
      korrekturNummer: "GS-TEST-2026-000002",
      betragBruttoCent: 10001,
      datum: "2026-10-10",
      grund: "Unzulässige Überkorrektur zur Prüfung",
      urheber: "test-operator",
    }).ok).toBe(false);

    const zStorno = stornoErstellen(zGut.zustand, {
      ereignisId: "ev-storno-1",
      rechnungId: "r-1",
      mandantId: "m-s7-kern-e2e",
      waehrung: "EUR",
      korrekturNummer: "ST-TEST-2026-000001",
      datum: "2026-10-10",
      grund: "Vollstorno Restbetrag nach Teilgutschrift",
      urheber: "test-operator",
    });
    expect(zStorno.ok).toBe(true);
    expect(zStorno.saldo.hatVollstorno).toBe(true);
    expect(rechnungSaldoBerechnen(zStorno.zustand, "r-1", { stichtag: "2026-10-10" }).effektivesBruttoCent).toBe(0);
    // Doppelstorno gesperrt, Originalrechnung unverändert.
    expect(stornoErstellen(zStorno.zustand, {
      ereignisId: "ev-storno-2",
      rechnungId: "r-1",
      mandantId: "m-s7-kern-e2e",
      waehrung: "EUR",
      korrekturNummer: "ST-TEST-2026-000002",
      datum: "2026-10-11",
      grund: "Unzulässiges Doppelstorno zur Prüfung",
      urheber: "test-operator",
    }).ok).toBe(false);
    expect(zStorno.zustand.rechnungen[0].bruttoCent).toBe(11900);

    // --- 67: Vertragsänderung -> Hashkette -> Kündigung (ohne Löschung) ---
    // Rückwirkende Änderung ist fail-closed gesperrt.
    expect(vertragsAenderungPlanen(vRes.vertrag, {
      grund: "menge",
      heute: "2026-10-15",
      gueltigAb: "2026-10-05",
      planer: 4,
      vermerk: "Rückwirkende Änderung unzulässig",
      durch: "betreiber-s7kern",
    }).ok).toBe(false);

    const aend = vertragsAenderungPlanen(vRes.vertrag, {
      grund: "menge",
      heute: "2026-10-15",
      gueltigAb: "2026-11-01",
      planer: 4,
      vermerk: "Erweiterung auf vier Planer",
      durch: "betreiber-s7kern",
    });
    expect(aend.ok).toBe(true);
    expect(lebenszyklusPruefen(aend.lebenszyklus).ok).toBe(true);
    expect(vertragStandAm(aend.lebenszyklus, "2026-10-15").version.planer).toBe(2);
    expect(vertragStandAm(aend.lebenszyklus, "2026-11-05").version.planer).toBe(4);

    // Manipulierte Hashkette wird fail-closed erkannt.
    const manipuliert = structuredClone(aend.lebenszyklus);
    manipuliert.versionen[1].planer = 99;
    expect(lebenszyklusPruefen(manipuliert).ok).toBe(false);

    const kuend = kuendigungBewerten(aend.lebenszyklus, "2026-11-15", { kuendigungsfristTage: 30 });
    expect(kuend.ok).toBe(true);
    expect(kuend.loeschung).toBe(false);
  });
});

describe("S7-Kern-E2E — 3. ID 72 Lösch-/Aufbewahrungsfristen, Hashketten-Anker & Art.-17-Sperrprüfung (E2E)", () => {
  it("prüft Aufbewahrungsfristen, Löschlauf-Kennung, vorläufige Regeln und Art.-17-Sperren", async () => {
    expect(PLANDATEN_MINDEST).toBe(24);
    expect(aufbewahrungFehler({ plandatenMonate: 0.5 })).toBeTruthy();
    expect(aufbewahrungFehler({ plandatenMonate: 601 })).toBeTruthy();
    // Unter 24 Monaten gesetzlicher Mindestfrist klemmt stichtage() hart auf 24 Monate.
    const stKurz = stichtage({ aufbewahrung: { plandatenMonate: 12, stammdatenMonate: 6, gruendeMonate: 3 } }, "2026-12-29");
    expect(stKurz.plan).toBe("2024-12-29");

    const m = {
      id: "m-72",
      name: "S7-Kern DSGVO Test",
      personen: [{ id: "p-alt", vorname: "Anna", nachname: "Alt", austritt: "2020-01-15" }],
      abwesenheiten: [{ id: "ab-alt", personId: "p-alt", art: "urlaub", von: "2020-01-05", bis: "2020-01-06" }],
      uebergaben: [{ id: "u-alt", datum: "2020-02-01", text: "Übergabe" }],
      aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
      protokoll: [],
    };
    const gesperrt = gesperrteArten(LOESCHREGELN, "2026-12-29");
    expect(gesperrt.has("planerRueckgaengig")).toBe(true);
    expect(vorlaeufigeRegeln(LOESCHREGELN, "2026-12-29")).toContain("uebergaben");

    // Vorläufige Regel (uebergaben) wird NICHT gelöscht.
    const plan = vorschau(m, "2026-12-29", { gesperrt });
    expect(plan.gesamt).toBeGreaterThan(0);
    const nachRaeumen = raeumen(m, "2026-12-29", { gesperrt });
    expect(nachRaeumen.mandant.uebergaben).toHaveLength(1);
    expect(nachRaeumen.mandant.personen[0].anonym).toBe(true);

    // Löschlauf verlangt exakte Vorschau-Kennung (veraltete Kennung löscht nichts).
    const sicht = { version: 9, mandanten: [m] };
    const vor = loeschlaufVorbereiten(sicht, "m-72", "2026-12-29", { vorschau: true });
    expect(vor.vorschau).toBe(true);
    const falsch = loeschlaufVorbereiten(sicht, "m-72", "2026-12-29", { bestaetigt: "falsch" });
    expect(falsch.veraltet).toBe(true);
    const okLauf = loeschlaufVorbereiten(sicht, "m-72", "2026-12-29", { bestaetigt: vor.kennung });
    expect(okLauf.anonymisiert).toContain("p-alt");

    // Löschbuch: nach Restore bleibt die anonymisierte Person geschützt (Art. 17).
    const nachSchreiben = loeschungenAusSchreiben(sicht, okLauf.virtuell, { raum: "r-72", pfeffer: PFEFFER });
    expect(nachSchreiben.length).toBeGreaterThanOrEqual(1);
    const lb = loeschbuchNeu();
    for (const e of nachSchreiben) {
      eintragAnhaengen(lb, { ...e, raum: "r-72" }, "2026-12-29", PFEFFER);
    }
    lb.siegel = loeschbuchSiegel(lb, PFEFFER);
    expect(loeschbuchPruefen(lb, PFEFFER)).toBe(lb);
    expect(() => loeschbuchPruefen({ ...lb, siegel: "0".repeat(64) }, PFEFFER)).toThrow();
    const bereinigt = bestandBereinigen(lb, structuredClone(sicht), "r-72", { raeumen, anonymisiere: (p) => ({ ...p, vorname: "Gelöscht", nachname: "", anonym: true }), pfeffer: PFEFFER });
    expect(bereinigt.bestand.mandanten[0].personen[0].anonym).toBe(true);

    // Art.-17-Sperrprüfung im Modulschreibweg: kein Freitext, keine Änderung, abgeschlossener Monat gesperrt.
    const modAlt = {
      id: "m-mod",
      einstellungen: { branchenmodule: { bereitschaftsdienst: { an: false, eingeschaltetAm: "2026-09-01T00:00:00.000Z" } } },
      bereitschaft: { "p1|2026-10-15": { stufeId: "st1" } },
    };
    const modNeu = {
      ...modAlt,
      bereitschaft: {},
    };
    const modOhneAusnahme = moduldatenZusammen(modAlt, modNeu, undefined, { darfOrgEdit: true, jetzt: "2026-12-29T09:00:00.000Z" });
    expect(modOhneAusnahme.grund).toBeTruthy();
    const modFreitext = moduldatenZusammen(modAlt, modNeu, undefined, {
      darfOrgEdit: true,
      jetzt: "2026-12-29T09:00:00.000Z",
      ausnahme: { modul: "bereitschaftsdienst", art: "loeschung", grund: "Freitext nicht erlaubt", eintraege: { bereitschaft: ["p1|2026-10-15"] } },
    });
    expect(modFreitext.grund).toBeTruthy();
    const modAendern = moduldatenZusammen(modAlt, modNeu, undefined, {
      darfOrgEdit: true,
      jetzt: "2026-12-29T09:00:00.000Z",
      ausnahme: { modul: "bereitschaftsdienst", art: "berichtigung", grund: "art17", eintraege: { bereitschaft: ["p1|2026-10-15"] } },
    });
    expect(modAendern.grund).toBeTruthy();

    const bdAlt = {
      id: "m-bd",
      monatsabschluss: { "2026-10": { abgeschlossen: true, stand: "2026-11-01" } },
      bereitschaftStufen: [{ id: "st1", name: "BD1", art: "bereitschaft", faktor: 0.5 }],
      bereitschaft: { "p1|2026-10-15": { stufeId: "st1" } },
    };
    const bdNeu = { ...bdAlt, bereitschaft: {} };
    const bdRes = bereitschaftZusammen(bdNeu, bdAlt, { heute: "2026-12-29" });
    expect(bdRes.grund).toBeTruthy();
  });

  it("exportiert und verifiziert Regelregister- & Vertragsannahme-Hashketten-Anker fail-closed", async () => {
    const zustandVerz = await neuesTempVerz("zustand");
    const zielVerz = await neuesTempVerz("anker-ziel");
    const store = speicherAttrappe();
    const heute = "2026-12-06";
    const recht = {
      quelle: "Datenschutzstelle des Betreibers",
      fundstelle: "Prüfvermerk S7-Kern Nr. 1",
      fassung: "1",
      geprueftAm: "2026-12-05",
    };

    const a1 = antragPruefen(
      {
        name: "uebergaben",
        status: "bestaetigt",
        monate: null,
        begruendung: "Synthetische Prüfung abgeschlossen, Regel vorerst bestätigt.",
        rechtsgrundlage: recht,
        gueltigAb: "2027-01-15",
      },
      { register: registerLeer(), regeln: LOESCHREGELN, heute },
    );
    expect(a1.ok).toBe(true);
    const v1 = auswirkungsvorschau(
      [{ raum: "r-72", mandanten: [{ id: "m-72", personen: [], uebergaben: [{ id: "u1", datum: "2020-03-01", text: "x" }], aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 } }] }],
      a1.antrag,
      { regeln: LOESCHREGELN, heute },
    );
    const reg1 = aenderungAnwenden(registerLeer(), a1.antrag, v1, { regeln: LOESCHREGELN, heute, durch: "betreiber-s7kern" }).register;
    expect(registerPruefen(reg1).ok).toBe(true);

    // Bei REGELREGISTER_WIRKSAM === false bleibt die Ausgangstafel identisch.
    expect(wirksameRegeln(LOESCHREGELN, reg1, "2027-02-01")).toBe(LOESCHREGELN);

    const anker1 = registerAnkerErzeugen(reg1, { pfeffer: PFEFFER, am: "2026-12-06T10:00:00.000Z" });
    expect(registerAnkerPruefen(reg1, anker1, { pfeffer: PFEFFER }).ok).toBe(true);
    await registerSchreiben(store, reg1, { ankerPfad: path.join(zustandVerz, "regelregister-anker.json"), pfeffer: PFEFFER });
    await registerAnkerSchreiben(reg1, { zustandVerz, pfeffer: PFEFFER, am: "2026-12-06T10:00:00.000Z" });

    // Überlappende Pfade fail-closed abweisen.
    const ueberlapp = await ankerTipExportieren({
      zustandVerz,
      zielVerz: path.join(zustandVerz, "unter"),
      pfeffer: PFEFFER,
    });
    expect(ueberlapp.ok).toBe(false);
    expect(ueberlapp.exitCode).toBe(AUSGANG.KONFIG_FEHLER);

    // Export + Prüfung (mit Schlüssel & --ohne-schluessel).
    const exp = await ankerTipExportieren({
      zustandVerz,
      zielVerz,
      store,
      pfeffer: PFEFFER,
      am: "2026-12-06T10:01:00.000Z",
    });
    expect(exp.ok).toBe(true);
    expect(exp.exitCode).toBe(AUSGANG.OK);

    const pruefVoll = await ankerTipPruefen({ zielVerz, zustandVerz, store, pfeffer: PFEFFER });
    expect(pruefVoll.ok).toBe(true);
    const pruefOhne = await ankerTipPruefen({ zielVerz, ohneSchluessel: true });
    expect(pruefOhne.ok).toBe(true);

    // Manipulierter Verlauf schlägt fail-closed fehl.
    const tipText = await readFile(path.join(zielVerz, TIP_DATEI), "utf8");
    expect(JSON.parse(tipText).anzahl).toBe(1);
    const verlaufPfad = path.join(zielVerz, VERLAUF_DATEI);
    const verlaufOrig = await readFile(verlaufPfad, "utf8");
    await writeFile(verlaufPfad, verlaufOrig.replace(anker1.kopfHash, "a".repeat(64)), "utf8");
    expect((await ankerTipPruefen({ zielVerz, ohneSchluessel: true })).ok).toBe(false);
    await writeFile(verlaufPfad, verlaufOrig, "utf8");

    // Vertragsannahme-Anker bleibt auch bei FREIGEGEBENE_UNTERLAGEN === null verifizierbar (DI nur prozessintern im try/finally).
    const synthUnterlagen = {
      fassung: "SYNTH-S7KERN-V1",
      dokumente: [
        { id: "agb", sha256: "a".repeat(64) },
        { id: "avv", sha256: "b".repeat(64) },
      ],
    };
    let kette;
    unterlagenFuerPruefungen(synthUnterlagen);
    try {
      const ergAnnahme = annehmen([], {
        person: "leitung-s7kern",
        am: "2026-12-06T10:00:00.000Z",
        fassung: synthUnterlagen.fassung,
        dokumente: synthUnterlagen.dokumente,
        vertretungsberechtigt: true,
      });
      if (!("kette" in ergAnnahme)) throw new Error(`annehmen fehlgeschlagen: ${JSON.stringify(ergAnnahme)}`);
      kette = ergAnnahme.kette;
    } finally {
      unterlagenFuerPruefungen(null);
    }
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
    const nw = annahmeNachweisErstellen(kette, { vertragsId: "V-S7-001", zeitstempel: "2026-12-06T10:00:00.000Z" });
    expect(annahmeNachweisKettePruefen([nw]).ok).toBe(true);
    const vaAnkerPfad = path.join(zustandVerz, "vertragsannahme-anker.json");
    await annahmeAnkerSchreiben("r-72", "m-72", kette, { ankerPfad: vaAnkerPfad, pfeffer: PFEFFER, am: "2026-12-06T10:00:00.000Z" });
    const vAnker = await annahmeAnkerLesen({ ankerPfad: vaAnkerPfad, pfeffer: PFEFFER });
    expect(annahmeAnkerPruefen("r-72", "m-72", kette, vAnker, { pfeffer: PFEFFER }).ok).toBe(true);
    expect(annahmeAnkerPruefen("r-72", "m-72", [], vAnker, { pfeffer: PFEFFER }).ok).toBe(false);
  });
});
