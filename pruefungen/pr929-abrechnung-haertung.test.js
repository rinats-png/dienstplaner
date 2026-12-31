/* ==========================================================================
   PR929 — Abrechnung Härtung & Verdrahtung (W-C1)

   Gezielte Prüfungen für alle 5 Arbeitspakete:
     1. JD160-01 + W-R07: EN-16931-Verkäufer-/Käuferfelder & SEPA-Referenzen
        durch rechnungErstellen → rechnungZuDokumentInput → XRechnung-XML
        (inkl. nicht-leerem CityName, PostalZone, EndpointID, Telephone).
     2. W-R09: laufFn validiert rechnungVorlage (400 bei Nicht-Objekt /
        Prototyp-Keys), strippt modus: "produktiv", projiziert Testlauf-
        Rechnungen idempotent in ABRECHNUNG_ZUSTAND_KEY (sofort sichtbar in
        uebersicht/KPIs und mahnwesen).
     3. JD160-03 + W-R15 + W-R16: mahnwesenLesenFn liefert rechnungenAuswahl
        inkl. bezahlter Rechnungen; mahnFn unterstützt mahnstopp,
        mahnstopp_aufheben und nicht-versendenden entwurf (liveFreigegeben:
        false), während produktiv/Live fail-closed 403 bleibt.
     4. W-R01 + W-R02: kundeFn verhindert stille mandantId-Umhängung (409
        MANDANT_ZUORDNUNG_KONFLIKT) und führt gedeckelte aenderungsHistorie
        (<= 50); ABRECHNUNG_IMPORT_VORSCHAU_KEY erzwingt 24h TTL, <= 400 KiB
        Byte-Budget und konsistentes 413 bei zu großem Base64.
     5. W-R14: Standard-rechnungenLesenFn in bank-abgleich.mjs führt
        ABRECHNUNG_ZUSTAND_KEY-Rechnungen mit Legacy-zahlung:zustand
        dedupliziert zusammen (ABRECHNUNG_ZUSTAND_KEY bevorzugt, Legacy
        erhalten).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  ABRECHNUNG_SPERREN,
  ABRECHNUNG_ZUSTAND_SPERRE,
  EXCEL_IMPORT_MAX_BYTES,
  abrechnungBehandeln,
  erzeugeAbrechnungHandler,
  fehlerStatusFuerCode,
  versandFehlerDetails,
} from "../server/funktionen/abrechnung.mjs";
import {
  ABRECHNUNG_SYNC_SPERRE,
  erzeugeBankAbgleichHandler,
} from "../server/funktionen/bank-abgleich.mjs";
import {
  rechnungErstellen,
  rechnungSiegelPruefen,
} from "../server/lib/abrechnung/rechnung-erstellung.mjs";
import { archivEinzelLaden, zipErstellen } from "../server/lib/abrechnung/rechnung-versand-archiv.mjs";
import { V4_BLAETTER_15 } from "../server/lib/abrechnung/abrechnung-modell.mjs";
import { xmlEscape } from "../server/lib/abrechnung/rechnung-pdf-erechnung.mjs";
import { zustandErstellen } from "../server/lib/abrechnung/korrektur-mahnwesen.mjs";
import { ABRECHNUNG_ZUSTAND_KEY } from "../server/lib/bank/bank-abgleich.mjs";

const WIRT = "127.0.0.1:3000";
const FEST_ISO = "2026-12-28T12:00:00.000Z";
const SYNTH_SECRET = "1".repeat(32);
const IMPORT_VORSCHAU_KEY = "abrechnung:excel-vorschauen";
const KUNDEN_KEY = "abrechnung:kunden:zustand";
const VERTRAEGE_KEY = "abrechnung:vertraege:zustand";

let tmpDir;
let B;

function speicherMock(initial = {}) {
  const map = new Map(Object.entries(structuredClone(initial)));
  return {
    async get(key) {
      return map.has(key) ? structuredClone(map.get(key)) : null;
    },
    async setJSON(key, value) {
      map.set(key, structuredClone(value));
    },
    async setJSONWennNeu(key, value) {
      if (map.has(key)) return false;
      map.set(key, structuredClone(value));
      return true;
    },
    async delete(key) {
      map.delete(key);
    },
    async list({ prefix = "" } = {}) {
      const blobs = [];
      for (const k of map.keys()) {
        if (k.startsWith(prefix)) blobs.push({ key: k });
      }
      return { blobs };
    },
    daten() {
      return Object.fromEntries([...map.entries()].map(([k, v]) => [k, structuredClone(v)]));
    },
  };
}

function baueReq(pfad, { methode = "GET", body = null, rohText = null } = {}) {
  const headers = { host: WIRT };
  if (methode === "POST") {
    headers.origin = `http://${WIRT}`;
    headers["content-type"] = "application/json";
  }
  const payload = rohText !== null ? rohText : (body !== null ? JSON.stringify(body) : "{}");
  return new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers,
    body: methode === "POST" ? payload : undefined,
  });
}

function basisDeps(store, extra = {}) {
  const sitzung = extra.sitzung !== undefined
    ? extra.sitzung
    : { rolle: "betreiber", konto: "k-pr929-betreiber", zweifaktor: true };
  return {
    store,
    jetztIso: extra.jetztIso || FEST_ISO,
    sitzungLesenFn: async () => (sitzung ? { sitzung } : { sitzung: null }),
    sitzungBeendenFn: async () => {},
    merkmalAusFn: () => "merkmal-pr929",
    betreiberPflichtFn: () => true,
    faktorPruefFn: async () => ({ aktiv: true }),
    bremseFn: async () => ({ frei: true, wartet: 0 }),
    herkunftFn: (req) => req.headers.get("origin") === `http://${WIRT}`,
    protokollFn: async () => {},
    ...extra.deps,
  };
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

function gueltigesXlsxBase64(kundenId = "K-PR929-1") {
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
    const kopf = def.name === "Kunden"
      ? ["Kunden-ID", "Mandanten-ID", "Unternehmensname", "E-Mail"]
      : def.pflichtSpalten;
    const zeilen = def.name === "Kunden"
      ? [[kundenId, "m-pr929-xls", "Synthetische Klinik GmbH", "kontakt@example.test"]]
      : [];
    const renderRow = (rowNr, zellen) => {
      const cellsXml = zellen.map((val, ci) => `<c r="${spaltenName(ci)}${rowNr}" t="s"><v>${addSst(String(val))}</v></c>`);
      return `<row r="${rowNr}">${cellsXml.join("")}</row>`;
    };
    const rowsXml = [renderRow(4, kopf), ...zeilen.map((z, zi) => renderRow(5 + zi, z))];
    sheetEintraege.push({
      name: `xl/worksheets/sheet${sheetNr}.xml`,
      daten: `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml.join("")}</sheetData></worksheet>`,
    });
  });
  return Buffer.from(zipErstellen([
    {
      name: "xl/workbook.xml",
      daten: `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${wbSheetsXml.join("")}</sheets></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      daten: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relsXml.join("")}</Relationships>`,
    },
    {
      name: "xl/sharedStrings.xml",
      daten: `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${sst.map((s) => `<si><t>${xmlEscape(s)}</t></si>`).join("")}</sst>`,
    },
    ...sheetEintraege,
  ])).toString("base64");
}

function volleBetreiberFelder() {
  return {
    firma: "CENTRIC Test GmbH",
    anschrift: "Musterstraße 12, 10115 Berlin",
    strasse: "Musterstraße 12",
    plz: "10115",
    ort: "Berlin",
    land: "de",
    email: "rechnungen@example.test",
    telefon: "+49 30 123456",
    kontaktName: "Abrechnung Team",
    endpointId: "seller@example.test",
    endpointScheme: "em",
    ustId: "DE123456789",
  };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse(FEST_ISO));
  tmpDir = await mkdtemp(path.join(tmpdir(), "centric-pr929-"));
  process.env.CENTRIC_DATEN = tmpDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = SYNTH_SECRET;
  B = await import("../server/lib/bestand.mjs");
  B.speicherZuruecksetzen?.();
});

afterAll(async () => {
  vi.useRealTimers();
  if (tmpDir) await rm(tmpDir, { recursive: true, force: true });
});

describe("PR929 Abrechnung Härtung (W-C1)", () => {
  it("hält alle harten kommerziellen Schalter strikt geschlossen", () => {
    expect(ABRECHNUNG_SPERREN).toEqual({
      AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN: false,
      AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN: false,
      AUTO_MAHNUNG_LIVE_FREIGEGEBEN: false,
      LIVE_ZAHLUNG_FREIGEGEBEN: false,
      SEPA_AUTO_EINZUG_ERLAUBT: false,
      BUCHUNG_AKTIV: false,
      SELBSTBUCHUNG_FREIGEGEBEN: false,
    });
  });

  it("1. JD160-01 + W-R07: reicht EN-16931-Felder & SEPA-Referenzen bis ins archivierte XRechnung-XML durch", async () => {
    const store = speicherMock();
    const deps = basisDeps(store);

    // Direktprüfung rechnungErstellen: Verkäufer-/Käuferfelder erhalten, gesiegelt & bereinigt
    const dirErg = await rechnungErstellen(store, {
      modus: "test",
      art: "einmalig",
      mandantId: "m-en-1",
      vertragId: "v-en-1",
      abrechnungsMonat: "2026-12",
      ausstellungsDatum: "2026-12-28",
      zahlungszielTage: 14,
      ustSatz: 19,
      betreiber: volleBetreiberFelder(),
      mandantName: "Praxis EN16931 GmbH",
      strasse: "Beispielweg 5",
      plz: "20095",
      ort: "Hamburg",
      land: "DE",
      empfaengerEmail: "einkauf@example.test",
      endpointId: "buyer@example.test",
      endpointScheme: "em",
      leitwegId: "991-12345-67",
      mandatsRef: "MAND-PR929-01",
      sepaEinzug: true,
      endToEndId: "E2E-PR929-01",
      positionen: [{ text: "Tariftest EN-16931", mengeZahl: 1, einzelCent: 10000 }],
      jetztIso: FEST_ISO,
    });
    expect(dirErg.ok).toBe(true);
    expect(dirErg.rechnung.betreiber).toMatchObject({
      strasse: "Musterstraße 12",
      plz: "10115",
      ort: "Berlin",
      land: "DE",
      email: "rechnungen@example.test",
      telefon: "+49 30 123456",
      kontaktName: "Abrechnung Team",
      endpointId: "seller@example.test",
      endpointScheme: "EM",
    });
    expect(dirErg.rechnung).toMatchObject({
      strasse: "Beispielweg 5",
      plz: "20095",
      ort: "Hamburg",
      land: "DE",
      empfaengerEmail: "einkauf@example.test",
      endpointId: "buyer@example.test",
      endpointScheme: "EM",
      leitwegId: "991-12345-67",
      mandatsRef: "MAND-PR929-01",
      sepaEinzug: true,
      endToEndId: "E2E-PR929-01",
    });
    expect(rechnungSiegelPruefen(dirErg.rechnung).gueltig).toBe(true);

    // Abweichende Käufer-/SEPA-Daten unter demselben Idempotenzschlüssel -> IDEMPOTENZ_KONFLIKT
    const konfliktErg = await rechnungErstellen(store, {
      modus: "test",
      art: "einmalig",
      mandantId: "m-en-1",
      vertragId: "v-en-1",
      abrechnungsMonat: "2026-12",
      ausstellungsDatum: "2026-12-28",
      zahlungszielTage: 14,
      ustSatz: 19,
      betreiber: volleBetreiberFelder(),
      mandantName: "Praxis EN16931 GmbH",
      strasse: "Anderer Weg 9",
      plz: "20095",
      ort: "Hamburg",
      land: "DE",
      empfaengerEmail: "einkauf@example.test",
      endpointId: "buyer@example.test",
      endpointScheme: "EM",
      leitwegId: "991-12345-67",
      mandatsRef: "MAND-PR929-01",
      sepaEinzug: true,
      endToEndId: "E2E-PR929-01",
      positionen: [{ text: "Tariftest EN-16931", mengeZahl: 1, einzelCent: 10000 }],
      jetztIso: FEST_ISO,
    });
    expect(konfliktErg).toMatchObject({ ok: false, code: "IDEMPOTENZ_KONFLIKT" });

    // End-to-End über POST /api/abrechnung/rechnungen inkl. Archiv-XRechnung-XML
    const rApi = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen", {
      methode: "POST",
      body: {
        modus: "test",
        rechnung: {
          art: "einmalig",
          mandantId: "m-en-2",
          vertragId: "v-en-2",
          abrechnungsMonat: "2026-12",
          ausstellungsDatum: "2026-12-28",
          zahlungszielTage: 14,
          ustSatz: 19,
          betreiber: volleBetreiberFelder(),
          mandantName: "Klinik EN16931 AG",
          strasse: "Alsterufer 1",
          plz: "20354",
          ort: "Hamburg",
          land: "DE",
          empfaengerEmail: "ap@example.test",
          endpointId: "ap@example.test",
          endpointScheme: "EM",
          leitwegId: "992-54321-01",
          mandatsRef: "MAND-PR929-02",
          sepaEinzug: true,
          endToEndId: "E2E-PR929-02",
          positionen: [{ text: "CENTRIC Basis", mengeZahl: 1, einzelCent: 20000 }],
        },
      },
    }), deps);
    expect(rApi.status).toBe(201);
    const jApi = await rApi.json();
    expect(jApi.ok).toBe(true);
    expect(jApi.daten.dokumente?.archId).toBeTruthy();

    const arch = await archivEinzelLaden(store, {
      mandantId: "m-en-2",
      jahr: "2026",
      monat: "12",
      archId: jApi.daten.dokumente.archId,
    });
    expect(arch.ok).toBe(true);
    const xml = arch.xml;
    expect(xml).toContain("<cbc:CityName>Berlin</cbc:CityName>");
    expect(xml).toContain("<cbc:PostalZone>10115</cbc:PostalZone>");
    expect(xml).toContain('<cbc:EndpointID schemeID="EM">seller@example.test</cbc:EndpointID>');
    expect(xml).toContain("<cbc:Telephone>+49 30 123456</cbc:Telephone>");
    expect(xml).toContain("<cbc:CityName>Hamburg</cbc:CityName>");
    expect(xml).toContain("<cbc:PostalZone>20354</cbc:PostalZone>");
    expect(xml).toContain('<cbc:EndpointID schemeID="EM">ap@example.test</cbc:EndpointID>');
    expect(xml).toContain("<cbc:BuyerReference>992-54321-01</cbc:BuyerReference>");
    expect(xml).toContain("<cbc:PaymentMeansCode>59</cbc:PaymentMeansCode>");
    expect(jApi.daten.rechnung.endToEndId).toBe("E2E-PR929-02");

    // Abweichender Betrag unter demselben Idempotenzschlüssel liefert HTTP 409 IDEMPOTENZ_KONFLIKT
    const rApiKonflikt = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen", {
      methode: "POST",
      body: {
        modus: "test",
        rechnung: {
          art: "einmalig",
          mandantId: "m-en-2",
          vertragId: "v-en-2",
          abrechnungsMonat: "2026-12",
          ausstellungsDatum: "2026-12-28",
          zahlungszielTage: 14,
          ustSatz: 19,
          betreiber: volleBetreiberFelder(),
          mandantName: "Klinik EN16931 AG",
          strasse: "Alsterufer 1",
          plz: "20354",
          ort: "Hamburg",
          land: "DE",
          empfaengerEmail: "ap@example.test",
          endpointId: "ap@example.test",
          endpointScheme: "EM",
          leitwegId: "992-54321-01",
          mandatsRef: "MAND-PR929-02",
          sepaEinzug: true,
          endToEndId: "E2E-PR929-02",
          positionen: [{ text: "CENTRIC Basis", mengeZahl: 1, einzelCent: 25000 }],
        },
      },
    }), deps);
    expect(rApiKonflikt.status).toBe(409);
    expect(await rApiKonflikt.json()).toMatchObject({ ok: false, code: "IDEMPOTENZ_KONFLIKT" });

    // Direkte Status- & Detail-Parität für VERSAND_UNSICHER / VERSAND_UNSICHER_GESPERRT (HTTP 409, strikte Booleans)
    expect(fehlerStatusFuerCode("VERSAND_UNSICHER")).toBe(409);
    expect(fehlerStatusFuerCode("VERSAND_UNSICHER_GESPERRT")).toBe(409);
    expect(fehlerStatusFuerCode("IDEMPOTENZ_KONFLIKT")).toBe(409);
    expect(versandFehlerDetails({
      status: "unsicher",
      klasse: "unsicher",
      unsicher: true,
      inhaltsKonflikt: true,
      bereitsGesendet: false,
    })).toEqual({
      status: "unsicher",
      klasse: "unsicher",
      unsicher: true,
      inhaltsKonflikt: true,
    });
    expect(versandFehlerDetails({
      status: "unsicher",
      unsicher: "true",
      inhaltsKonflikt: 1,
      bereitsGesendet: "yes",
      dauerhaftAbgebrochen: 1,
    })).toEqual({ status: "unsicher" });

    // Prototyp-Schlüssel in rechnungErstellen werden fail-closed abgewiesen
    const protoErg = await rechnungErstellen(store, JSON.parse(
      '{"modus":"test","art":"einmalig","mandantId":"m-p","vertragId":"v-p","abrechnungsMonat":"2026-12","ausstellungsDatum":"2026-12-28","ustSatz":19,"positionen":[{"text":"X","einzelCent":100}],"__proto__":{"polluted":true}}',
    ));
    expect(protoErg).toMatchObject({ ok: false, code: "EINGABE_UNGUELTIG" });
  });

  it("2. W-R09: validiert rechnungVorlage, strippt modus:produktiv und projiziert Testlauf-Rechnungen idempotent in ABRECHNUNG_ZUSTAND_KEY", async () => {
    const store = speicherMock();
    const deps = basisDeps(store);

    // Nicht-Objekt rechnungVorlage -> 400 RECHNUNG_VORLAGE_UNGUELTIG
    const rBadStr = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "test", monat: "2026-12", rechnungVorlage: "ungueltig" },
    }), deps);
    expect(rBadStr.status).toBe(400);
    expect((await rBadStr.json()).code).toBe("RECHNUNG_VORLAGE_UNGUELTIG");

    const rBadArr = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "test", monat: "2026-12", rechnungVorlage: [] },
    }), deps);
    expect(rBadArr.status).toBe(400);
    expect((await rBadArr.json()).code).toBe("RECHNUNG_VORLAGE_UNGUELTIG");

    // Prototyp-Key in rechnungVorlage -> 400
    const rProto = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      rohText: '{"modus":"test","monat":"2026-12","rechnungVorlage":{"__proto__":{"x":1}}}',
    }), deps);
    expect(rProto.status).toBe(400);

    // Testlauf mit versuchtem modus:"produktiv" in rechnungVorlage -> wird gestrippt, erzeugt TEST-..., projiziert in ABRECHNUNG_ZUSTAND_KEY
    const vorlage = {
      modus: "produktiv",
      art: "einmalig",
      ausstellungsDatum: "2026-12-28",
      zahlungszielTage: 14,
      ustSatz: 19,
      betreiber: volleBetreiberFelder(),
      positionen: [{ text: "Testlauf-Position", mengeZahl: 1, einzelCent: 15000 }],
    };
    const kunden = [{ raum: "standard", mandantId: "m-lauf-1", vertragId: "v-lauf-1", mandantName: "Lauf Praxis GmbH" }];
    const rLauf1 = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "test", monat: "2026-12", abrechnungstag: 1, kunden, rechnungVorlage: vorlage },
    }), deps);
    expect(rLauf1.status).toBe(200);
    const jLauf1 = await rLauf1.json();
    expect(jLauf1.ok).toBe(true);
    const nummer = jLauf1.daten.monate[0].eintraege[0].rechnungsNr;
    expect(nummer).toMatch(/^TEST-2026-/);

    const abr1 = await store.get(ABRECHNUNG_ZUSTAND_KEY);
    expect(abr1.rechnungen).toHaveLength(1);
    expect(abr1.rechnungen[0]).toMatchObject({
      id: nummer,
      rechnungsNummer: nummer,
      mandantId: "m-lauf-1",
      vertragId: "v-lauf-1",
      istTestrechnung: true,
      istEntwurf: false,
      bruttoCent: 17850,
    });

    // Idempotente Wiederholung verdoppelt die Rechnung in ABRECHNUNG_ZUSTAND_KEY nicht
    const rLauf2 = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "test", monat: "2026-12", abrechnungstag: 1, kunden, rechnungVorlage: vorlage },
    }), deps);
    expect(rLauf2.status).toBe(200);
    const abr2 = await store.get(ABRECHNUNG_ZUSTAND_KEY);
    expect(abr2.rechnungen).toHaveLength(1);

    // Übersicht/KPIs und Mahnwesen spiegeln die projizierte Testlauf-Rechnung sofort wider
    const rUeb = await abrechnungBehandeln(baueReq("/api/abrechnung/uebersicht"), deps);
    expect(rUeb.status).toBe(200);
    const jUeb = await rUeb.json();
    expect(jUeb.ok).toBe(true);

    const rMahn = await abrechnungBehandeln(baueReq("/api/abrechnung/mahnwesen"), deps);
    expect(rMahn.status).toBe(200);
    const jMahn = await rMahn.json();
    expect(jMahn.daten.rechnungenAuswahl.some((x) => x.id === nummer && x.istTestrechnung === true)).toBe(true);
    expect(jMahn.daten.posten.some((x) => x.rechnungId === nummer && x.stoppGrund === "testrechnung")).toBe(true);
  });

  it("3. JD160-03 + W-R15 + W-R16: liefert rechnungenAuswahl inkl. bezahlter Rechnungen und sichere Mahnwesen-Aktionen", async () => {
    const startZustand = zustandErstellen({
      rechnungen: [
        {
          id: "re-offen-1",
          mandantId: "m-mw-1",
          rechnungsNummer: "RE-MW-001",
          ausgestelltAm: "2026-11-01",
          faelligAm: "2026-11-15",
          nettoCent: 10000,
          bruttoCent: 11900,
        },
        {
          id: "re-bezahlt-1",
          mandantId: "m-mw-1",
          rechnungsNummer: "RE-MW-002",
          ausgestelltAm: "2026-11-01",
          faelligAm: "2026-11-15",
          nettoCent: 5000,
          bruttoCent: 5950,
        },
      ],
      buchungen: [
        {
          id: "b-1",
          ereignisId: "ev-b-1",
          rechnungId: "re-bezahlt-1",
          mandantId: "m-mw-1",
          art: "zahlung",
          betragCent: 5950,
          waehrung: "EUR",
          datum: "2026-11-10",
          urheber: "test",
        },
      ],
    });
    const store = speicherMock({ [ABRECHNUNG_ZUSTAND_KEY]: startZustand });
    const deps = basisDeps(store);

    // GET mahnwesen: rechnungenAuswahl enthält BEIDE Rechnungen (offen + bezahlt)
    const rGet = await abrechnungBehandeln(baueReq("/api/abrechnung/mahnwesen?stichtag=2026-12-28"), deps);
    expect(rGet.status).toBe(200);
    const jGet = await rGet.json();
    expect(jGet.daten.posten.map((p) => p.rechnungId)).toEqual(["re-offen-1"]);
    expect(jGet.daten.rechnungenAuswahl).toHaveLength(2);
    expect(jGet.daten.rechnungenAuswahl.find((x) => x.id === "re-bezahlt-1")).toMatchObject({
      rechnungsNummer: "RE-MW-002",
      status: "bezahlt",
      offenEuro: 0,
      bruttoEuro: 59.5,
    });

    // mahnstopp setzen -> 200 und persistiert
    const rStopp = await abrechnungBehandeln(baueReq("/api/abrechnung/mahnwesen", {
      methode: "POST",
      body: { aktion: "mahnstopp", rechnungId: "re-offen-1", grund: "Klärung mit Buchhaltung läuft" },
    }), deps);
    expect(rStopp.status).toBe(200);
    const jStopp = await rStopp.json();
    expect(jStopp.daten.rechnung.mahnstopp).toBe(true);
    expect(jStopp.daten.liveFreigegeben).toBe(false);
    expect((await store.get(ABRECHNUNG_ZUSTAND_KEY)).rechnungen.find((r) => r.id === "re-offen-1").mahnstopp).toBe(true);

    // Mahnentwurf auf gestoppte Rechnung -> 409 MAHNUNG_GESTOPPT
    const rEntwurfGestoppt = await abrechnungBehandeln(baueReq("/api/abrechnung/mahnwesen", {
      methode: "POST",
      body: { aktion: "entwurf", rechnungId: "re-offen-1", stufe: 1 },
    }), deps);
    expect(rEntwurfGestoppt.status).toBe(409);
    expect((await rEntwurfGestoppt.json()).code).toBe("MAHNUNG_GESTOPPT");

    // mahnstopp_aufheben -> 200 und persistiert
    const rAufheben = await abrechnungBehandeln(baueReq("/api/abrechnung/mahnwesen", {
      methode: "POST",
      body: { aktion: "mahnstopp_aufheben", rechnungId: "re-offen-1", grund: "Rückfrage abgeschlossen" },
    }), deps);
    expect(rAufheben.status).toBe(200);
    expect((await rAufheben.json()).daten.rechnung.mahnstopp).toBe(false);

    // aktion: "entwurf" -> 200 nicht-versendender Entwurf, liveFreigegeben: false, nicht in mahnverlauf
    const rEntwurf = await abrechnungBehandeln(baueReq("/api/abrechnung/mahnwesen", {
      methode: "POST",
      body: { aktion: "entwurf", rechnungId: "re-offen-1", stufe: 1, ereignisId: "entw-1" },
    }), deps);
    expect(rEntwurf.status).toBe(200);
    const jEntwurf = await rEntwurf.json();
    expect(jEntwurf.daten).toMatchObject({
      versendet: false,
      liveFreigegeben: false,
      entwurf: {
        rechnungId: "re-offen-1",
        stufe: 1,
        status: "entwurf",
        versendet: false,
        liveFreigegeben: false,
      },
    });
    const abrNach = await store.get(ABRECHNUNG_ZUSTAND_KEY);
    expect(abrNach.mahnverlauf).toHaveLength(0);
    expect(abrNach.historie.some((x) => x.aktion === "mahnentwurf_erstellt" && x.versendet === false)).toBe(true);

    // modus: "entwurf" funktioniert ebenfalls ohne Versand
    const rEntwurfModus = await abrechnungBehandeln(baueReq("/api/abrechnung/mahnwesen", {
      methode: "POST",
      body: { modus: "entwurf", rechnungId: "re-offen-1", stufe: 2, ereignisId: "entw-2" },
    }), deps);
    expect(rEntwurfModus.status).toBe(200);
    expect((await rEntwurfModus.json()).daten.liveFreigegeben).toBe(false);

    // Mahnentwurf auf bezahlte Rechnung -> 409 MAHNUNG_GESTOPPT
    const rEntwurfBezahlt = await abrechnungBehandeln(baueReq("/api/abrechnung/mahnwesen", {
      methode: "POST",
      body: { aktion: "entwurf", rechnungId: "re-bezahlt-1", stufe: 1 },
    }), deps);
    expect(rEntwurfBezahlt.status).toBe(409);

    // Live / produktiv bleibt fail-closed 403
    const rProd = await abrechnungBehandeln(baueReq("/api/abrechnung/mahnwesen", {
      methode: "POST",
      body: { modus: "produktiv", rechnungId: "re-offen-1", stufe: 1 },
    }), deps);
    expect(rProd.status).toBe(403);
    expect((await rProd.json()).code).toBe("LIVE_GESPERRT");

    const rPruefen = await abrechnungBehandeln(baueReq("/api/abrechnung/mahnwesen", {
      methode: "POST",
      body: { aktion: "pruefen", rechnungId: "re-offen-1", stufe: 1 },
    }), deps);
    expect(rPruefen.status).toBe(403);
    expect((await rPruefen.json()).code).toBe("AUTO_MAHNUNG_GESPERRT");
  });

  it("4. W-R01 + W-R02: schützt mandantId-Zuordnung, begrenzt aenderungsHistorie auf 50 und erzwingt TTL/Byte-Budget/413 bei Import-Vorschauen", async () => {
    const store = speicherMock();
    const deps = basisDeps(store);

    const basisKunde = {
      kundeId: "K-929-1",
      mandantId: "m-orig-1",
      unternehmensname: "Original Klinik GmbH",
      rechnungsAnschrift: { strasse: "Testweg 1", plz: "10115", ort: "Berlin", land: "DE" },
      rechnungsempfaenger: "rechnung@example.test",
    };

    // Kunde anlegen
    const rNeu = await abrechnungBehandeln(baueReq("/api/abrechnung/kunden", {
      methode: "POST",
      body: { kunde: basisKunde },
    }), deps);
    expect(rNeu.status).toBe(201);

    // Stille Umhängung auf fremden Mandanten -> 409 MANDANT_ZUORDNUNG_KONFLIKT
    const rKonflikt = await abrechnungBehandeln(baueReq("/api/abrechnung/kunden", {
      methode: "POST",
      body: {
        kunde: {
          ...basisKunde,
          mandantId: "m-fremd-2",
          unternehmensname: "Umgehängt GmbH",
        },
      },
    }), deps);
    expect(rKonflikt.status).toBe(409);
    expect((await rKonflikt.json()).code).toBe("MANDANT_ZUORDNUNG_KONFLIKT");
    expect((await store.get(KUNDEN_KEY))[0].mandantId).toBe("m-orig-1");

    // 55 Updates mit identischem Mandanten -> aenderungsHistorie bleibt auf max. 50 Einträge gedeckelt
    for (let i = 1; i <= 55; i += 1) {
      const rUpd = await abrechnungBehandeln(baueReq("/api/abrechnung/kunden", {
        methode: "POST",
        body: {
          kunde: {
            ...basisKunde,
            unternehmensname: `Original Klinik GmbH v${i}`,
          },
        },
      }), deps);
      expect(rUpd.status).toBe(200);
    }
    const kListe = await store.get(KUNDEN_KEY);
    expect(kListe).toHaveLength(1);
    expect(kListe[0].aenderungsHistorie).toHaveLength(50);
    expect(kListe[0].aenderungsHistorie[49]).toMatchObject({
      aktion: "aktualisiert",
      zeit: FEST_ISO,
    });
    expect(kListe[0].aenderungsHistorie[49].durch).toMatch(/^konto:[0-9a-f]+$/);

    // W-R02: abgelaufene Vorschau (> 24h) + großes Budget (> 400 KiB) werden beim nächsten Vorschau-Save verworfen
    const altTs = "2026-12-26T00:00:00.000Z"; // > 24h vor FEST_ISO
    const jungAltTs = "2026-12-28T06:00:00.000Z"; // < 24h, aber älteste frische Vorschau
    await store.setJSON(IMPORT_VORSCHAU_KEY, {
      vor_abgelaufen: {
        erstelltAm: altTs,
        vorschau: { ok: true, blaetter: {}, dubletten: [], quelleHash: "a" },
      },
      vor_gross_alt: {
        erstelltAm: jungAltTs,
        vorschau: { ok: true, blaetter: {}, dubletten: [], padding: "x".repeat(410 * 1024) },
      },
    });

    // Übernahme der abgelaufenen Vorschau -> 404
    const rUeberAlt = await abrechnungBehandeln(baueReq("/api/abrechnung/excel-import", {
      methode: "POST",
      body: { aktion: "uebernehmen", modus: "test", vorschauId: "vor_abgelaufen", vorschauBestaetigt: true },
    }), deps);
    expect(rUeberAlt.status).toBe(404);

    // Neue gültige Vorschau bereinigt abgelaufene und übergroße alte Vorschauen
    const rVor = await abrechnungBehandeln(baueReq("/api/abrechnung/excel-import", {
      methode: "POST",
      body: { aktion: "vorschau", xlsxBase64: gueltigesXlsxBase64("K-PR929-X") },
    }), deps);
    expect(rVor.status).toBe(200);
    const gespeicherteVorschauen = await store.get(IMPORT_VORSCHAU_KEY);
    expect(gespeicherteVorschauen.vor_abgelaufen).toBeUndefined();
    expect(gespeicherteVorschauen.vor_gross_alt).toBeUndefined();
    expect(Buffer.byteLength(JSON.stringify(gespeicherteVorschauen), "utf8")).toBeLessThanOrEqual(400 * 1024);

    // Base64 über EXCEL_IMPORT_MAX_BYTES -> konsistent 413 ZU_GROSS mit konkretem Limit-Detail
    const zuGrossB64 = "A".repeat(EXCEL_IMPORT_MAX_BYTES + 4);
    const r413 = await abrechnungBehandeln(baueReq("/api/abrechnung/excel-import", {
      methode: "POST",
      body: { aktion: "vorschau", xlsxBase64: zuGrossB64 },
    }), deps);
    expect(r413.status).toBe(413);
    const r413Json = await r413.json();
    expect(r413Json.code).toBe("ZU_GROSS");
    expect(r413Json.fehler).toContain("740 KiB");
    expect(r413Json.details).toMatchObject({
      maxBase64Bytes: EXCEL_IMPORT_MAX_BYTES,
      maxDateiBytesEmpfohlen: 740 * 1024,
    });
  });

  it("5. W-R14: führt ABRECHNUNG_ZUSTAND_KEY-Rechnungen bevorzugt mit Legacy-zahlung:zustand in bank-abgleich.mjs zusammen", async () => {
    const abrZustand = zustandErstellen({
      rechnungen: [
        {
          id: "re-neu-1",
          mandantId: "m-ba-1",
          rechnungsNummer: "TEST-2026-000101",
          ausgestelltAm: "2026-12-01",
          faelligAm: "2026-12-15",
          nettoCent: 10000,
          bruttoCent: 11900,
          istTestrechnung: true,
          mahnstopp: true,
          mahnstoppGrund: "Test-Stopp aktiv",
        },
        {
          id: "re-shared-1",
          mandantId: "m-ba-2",
          rechnungsNummer: "RE-SHARED-001",
          ausgestelltAm: "2026-11-01",
          faelligAm: "2026-11-15",
          nettoCent: 20000,
          bruttoCent: 23800,
        },
      ],
      buchungen: [
        {
          id: "b-sh-1",
          ereignisId: "ev-sh-1",
          rechnungId: "re-shared-1",
          mandantId: "m-ba-2",
          art: "zahlung",
          betragCent: 23800,
          waehrung: "EUR",
          datum: "2026-11-12",
          urheber: "bank",
        },
      ],
    });
    const store = speicherMock({
      [ABRECHNUNG_ZUSTAND_KEY]: abrZustand,
      "zahlung:zustand": {
        version: 1,
        rechnungen: [
          {
            id: "re-shared-1",
            mandantId: "m-ba-2",
            mandantName: "Shared Klinik GmbH",
            rechnungsNummer: "RE-SHARED-001",
            abrechnungsMonat: "2026-11",
            datum: "2026-11-01",
            faelligAm: "2026-11-15",
            status: "offen", // veraltet -> ABRECHNUNG_ZUSTAND_KEY (bezahlt) gewinnt!
            bruttoEuro: 238,
          },
          {
            id: "re-legacy-dup-nr",
            mandantId: "m-ba-1",
            mandantName: "Dup Nr Praxis",
            rechnungsNummer: "TEST-2026-000101", // über rechnungsNummer dedupliziert
            abrechnungsMonat: "2026-12",
            datum: "2026-12-01",
            faelligAm: "2026-12-15",
            status: "offen",
            bruttoEuro: 119,
          },
          {
            id: "re-legacy-only",
            mandantId: "m-ba-3",
            mandantName: "Legacy Only Praxis",
            rechnungsNummer: "LEG-2026-000777",
            abrechnungsMonat: "2026-10",
            datum: "2026-10-01",
            faelligAm: "2026-10-15",
            status: "offen",
            bruttoEuro: 99.5,
          },
        ],
      },
    });

    const handler = erzeugeBankAbgleichHandler(basisDeps(store));
    const res = await handler(baueReq("/api/bank-abgleich/uebersicht"));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.rechnungen.zusammenfassung.anzahlGesamt).toBe(3);
    expect(body.rechnungen.zusammenfassung.anzahlBezahlt).toBe(1);
    expect(body.rechnungen.zusammenfassung.anzahlOffen).toBe(2);

    const shared = body.rechnungen.bezahlt.find((r) => r.id === "re-shared-1");
    expect(shared).toMatchObject({
      rechnungsNummer: "RE-SHARED-001",
      mandantName: "Shared Klinik GmbH",
      status: "bezahlt",
      bruttoEuro: 238,
    });
    const neu = body.rechnungen.offen.find((r) => r.id === "re-neu-1");
    expect(neu).toMatchObject({
      rechnungsNummer: "TEST-2026-000101",
      istTestrechnung: true,
      mahnstopp: true,
      mahnstoppGrund: "Test-Stopp aktiv",
    });
    const legacy = body.rechnungen.offen.find((r) => r.id === "re-legacy-only");
    expect(legacy).toMatchObject({
      rechnungsNummer: "LEG-2026-000777",
      mandantName: "Legacy Only Praxis",
      bruttoEuro: 99.5,
    });

    // Auch /api/bank-abgleich/lauf-vorbereiten sieht die zusammengeführten Rechnungen
    const rLauf = await handler(baueReq("/api/bank-abgleich/lauf-vorbereiten", {
      methode: "POST",
      body: { modus: "test", rechnungIds: ["re-neu-1", "re-legacy-only"], zweifaktorCode: "123456" },
    }));
    expect(rLauf.status).toBe(201);
    expect((await rLauf.json()).lauf.anzahl).toBe(2);

    // Leere Store-Kombination mit explizitem deps.rechnungenLesenFn behält Vorrang
    const customHandler = erzeugeBankAbgleichHandler(basisDeps(store, {
      deps: { rechnungenLesenFn: async () => [] },
    }));
    const rCustom = await customHandler(baueReq("/api/bank-abgleich/uebersicht"));
    expect((await rCustom.json()).rechnungen.zusammenfassung.anzahlGesamt).toBe(0);

    // Stelle sicher, dass VERTRAEGE_KEY nicht unbeabsichtigt mutiert wurde
    expect(await store.get(VERTRAEGE_KEY)).toBeNull();
    expect(erzeugeAbrechnungHandler).toBeTypeOf("function");
  });

  it("6. REV-929 P1: teilt gemeinsamen Lock-Key, serialisiert parallele abrechnung-/bank-abgleich-RMW-Zugriffe", async () => {
    expect(ABRECHNUNG_ZUSTAND_SPERRE).toBe("@abrechnung-zustand");
    expect(ABRECHNUNG_SYNC_SPERRE).toBe(ABRECHNUNG_ZUSTAND_SPERRE);

    const basis = speicherMock({
      [ABRECHNUNG_ZUSTAND_KEY]: zustandErstellen({
        rechnungen: [
          {
            id: "re-race-1",
            mandantId: "m-race",
            rechnungsNummer: "TEST-2026-000501",
            ausgestelltAm: "2026-12-01",
            faelligAm: "2026-12-10",
            nettoCent: 10000,
            bruttoCent: 11900,
            istTestrechnung: true,
          },
          {
            id: "re-race-2",
            mandantId: "m-race",
            rechnungsNummer: "TEST-2026-000502",
            ausgestelltAm: "2026-12-01",
            faelligAm: "2026-12-10",
            nettoCent: 20000,
            bruttoCent: 23800,
            istTestrechnung: true,
          },
        ],
      }),
      "bank:abgleich:zustand": {
        version: 1,
        zahlungslaeufe: [],
        einzuege: [],
        zahlungseingaenge: [],
        ruecklastschriften: [],
        ungeklaerte: [{
          id: "uk-race-1",
          betragEuro: 119,
          datum: "2026-12-20",
          referenz: "REF-RACE-1",
          art: "crdt_eur_gebucht",
          waehrung: "EUR",
          cdtDbtInd: "CRDT",
          gebucht: true,
          status: "offen",
        }],
        importHistorie: [],
        importHashes: [],
        audit: [],
        letzterBankabruf: null,
      },
    });
    const asyncStore = {
      ...basis,
      async get(key) {
        if (key === ABRECHNUNG_ZUSTAND_KEY) {
          await new Promise((resolve) => setTimeout(resolve, 15));
        }
        return basis.get(key);
      },
      async setJSON(key, value) {
        if (key === ABRECHNUNG_ZUSTAND_KEY) {
          await new Promise((resolve) => setTimeout(resolve, 15));
        }
        return basis.setJSON(key, value);
      },
    };
    const deps = basisDeps(asyncStore);
    const bankHandler = erzeugeBankAbgleichHandler(deps);

    const [rMahn, rKlaer] = await Promise.all([
      abrechnungBehandeln(baueReq("/api/abrechnung/mahnwesen", {
        methode: "POST",
        body: {
          aktion: "mahnstopp",
          rechnungId: "re-race-2",
          grund: "Paralleler Lock-Test Mahnstopp",
          ereignisId: "ev-race-mahn",
        },
      }), deps),
      bankHandler(baueReq("/api/bank-abgleich/klaeren", {
        methode: "POST",
        body: {
          vorgangId: "uk-race-1",
          rechnungId: "re-race-1",
          begruendung: "Paralleler Lock-Test Zuordnung",
          zweifaktorCode: "123456",
        },
      })),
    ]);
    expect(rMahn.status).toBe(200);
    expect(rKlaer.status).toBe(200);

    const finalZustand = await basis.get(ABRECHNUNG_ZUSTAND_KEY);
    expect(finalZustand.rechnungen.find((r) => r.id === "re-race-2").mahnstopp).toBe(true);
    expect(finalZustand.buchungen.some((b) => b.rechnungId === "re-race-1" && b.betragCent === 11900)).toBe(true);
  });

  it("7. REV-929 P1: antwortet fail-closed mit 503 STORE_BESCHAEDIGT bei korruptem ABRECHNUNG_ZUSTAND_KEY und Import-Vorschauspeicher", async () => {
    const korruptStore = speicherMock({
      [ABRECHNUNG_ZUSTAND_KEY]: { version: 99, rechnungen: [] },
      "zahlung:zustand": {
        version: 1,
        rechnungen: [{
          id: "leg-1",
          mandantId: "m-1",
          rechnungsNummer: "LEG-1",
          abrechnungsMonat: "2026-12",
          datum: "2026-12-01",
          faelligAm: "2026-12-15",
          status: "offen",
          bruttoEuro: 50,
        }],
      },
      "bank:abgleich:zustand": {
        version: 1,
        zahlungslaeufe: [],
        einzuege: [],
        zahlungseingaenge: [],
        ruecklastschriften: [],
        ungeklaerte: [{ id: "uk-k-1", betragEuro: 50, datum: "2026-12-20", status: "offen" }],
        importHistorie: [],
        importHashes: [],
        audit: [],
        letzterBankabruf: null,
      },
      [IMPORT_VORSCHAU_KEY]: "kaputt-kein-objekt",
    });

    // bank-abgleich uebersicht (normal + qaRaum), lauf-vorbereiten, klaeren (auch syncAbrechnung: false!)
    const bankHandler = erzeugeBankAbgleichHandler(basisDeps(korruptStore));
    const rUeb = await bankHandler(baueReq("/api/bank-abgleich/uebersicht"));
    expect(rUeb.status).toBe(503);
    expect((await rUeb.json()).code).toBe("STORE_BESCHAEDIGT");

    const bankQaHandler = erzeugeBankAbgleichHandler(basisDeps(korruptStore, {
      sitzung: { rolle: "betreiber", konto: "k-qa", zweifaktor: true, qaRaum: "qa-raum-1" },
    }));
    const rUebQa = await bankQaHandler(baueReq("/api/bank-abgleich/uebersicht"));
    expect(rUebQa.status).toBe(503);
    expect((await rUebQa.json()).code).toBe("STORE_BESCHAEDIGT");

    const rLauf = await bankHandler(baueReq("/api/bank-abgleich/lauf-vorbereiten", {
      methode: "POST",
      body: { modus: "test", zweifaktorCode: "123456" },
    }));
    expect(rLauf.status).toBe(503);
    expect((await rLauf.json()).code).toBe("STORE_BESCHAEDIGT");

    const bankOhneSync = erzeugeBankAbgleichHandler(basisDeps(korruptStore, {
      deps: { syncAbrechnung: false },
    }));
    const rKlaer = await bankOhneSync(baueReq("/api/bank-abgleich/klaeren", {
      methode: "POST",
      body: {
        vorgangId: "uk-k-1",
        rechnungId: "leg-1",
        begruendung: "Darf nicht still auf Legacy zurückfallen",
        zweifaktorCode: "123456",
      },
    }));
    expect(rKlaer.status).toBe(503);
    expect((await rKlaer.json()).code).toBe("STORE_BESCHAEDIGT");

    // abrechnung zustandAusStore validiert streng Version + Pflichtlisten
    const abrDeps = basisDeps(korruptStore);
    const rAbrUeb = await abrechnungBehandeln(baueReq("/api/abrechnung/uebersicht"), abrDeps);
    expect(rAbrUeb.status).toBe(503);
    expect((await rAbrUeb.json()).code).toBe("STORE_BESCHAEDIGT");

    // excelVorschauFn und excelUebernehmenFn (vorschau-Zweig) liefern 503 bei korruptem Vorschauspeicher
    const rXlsVor = await abrechnungBehandeln(baueReq("/api/abrechnung/excel-import", {
      methode: "POST",
      body: { aktion: "vorschau", xlsxBase64: gueltigesXlsxBase64("K-KORRUPT") },
    }), abrDeps);
    expect(rXlsVor.status).toBe(503);
    expect((await rXlsVor.json()).code).toBe("STORE_BESCHAEDIGT");

    const rXlsUeb = await abrechnungBehandeln(baueReq("/api/abrechnung/excel-import", {
      methode: "POST",
      body: { aktion: "uebernehmen", modus: "vorschau", vorschauId: "vor-egal", vorschauBestaetigt: true },
    }), abrDeps);
    expect(rXlsUeb.status).toBe(503);
    expect((await rXlsUeb.json()).code).toBe("STORE_BESCHAEDIGT");
  });

  it("8. REV-929 P1/P2: isoliert Mandanten bei rechnungsNummer-Kollision, sperrt Entwürfe/Support in bank-abgleich", async () => {
    const store = speicherMock({
      [ABRECHNUNG_ZUSTAND_KEY]: zustandErstellen({
        rechnungen: [
          {
            id: "re-ma-1",
            mandantId: "m-a",
            rechnungsNummer: "RE-DUP-001",
            ausgestelltAm: "2026-12-01",
            faelligAm: "2026-12-15",
            nettoCent: 10000,
            bruttoCent: 11900,
          },
          {
            id: "re-entwurf-ba",
            mandantId: "m-a",
            rechnungsNummer: "ENTWURF-2026-000001",
            ausgestelltAm: "2026-12-01",
            faelligAm: "2026-12-15",
            nettoCent: 5000,
            bruttoCent: 5950,
            istEntwurf: true,
          },
        ],
      }),
      "zahlung:zustand": {
        version: 1,
        rechnungen: [{
          id: "re-mb-1",
          mandantId: "m-b",
          mandantName: "Fremder Mandant B",
          raum: "raum-fremd-b",
          rechnungsNummer: "RE-DUP-001",
          abrechnungsMonat: "2026-12",
          datum: "2026-12-01",
          faelligAm: "2026-12-15",
          status: "offen",
          mahnstatus: "mahnung_2",
          anbieter: "stripe",
          letzteRuecklastschrift: { grundcode: "AC04" },
          bruttoEuro: 222,
        }],
      },
      "bank:abgleich:zustand": {
        version: 1,
        zahlungslaeufe: [],
        einzuege: [],
        zahlungseingaenge: [],
        ruecklastschriften: [],
        ungeklaerte: [{ id: "uk-entw-1", betragEuro: 59.5, datum: "2026-12-20", status: "offen" }],
        importHistorie: [],
        importHashes: [],
        audit: [],
        letzterBankabruf: null,
      },
    });

    const bankHandler = erzeugeBankAbgleichHandler(basisDeps(store));
    const rUeb = await bankHandler(baueReq("/api/bank-abgleich/uebersicht"));
    expect(rUeb.status).toBe(200);
    const body = await rUeb.json();

    expect(body.rechnungen.zusammenfassung.anzahlGesamt).toBe(3);
    const reA = body.rechnungen.offen.find((r) => r.id === "re-ma-1");
    const reB = body.rechnungen.offen.find((r) => r.id === "re-mb-1");
    expect(reA).toBeTruthy();
    expect(reB).toBeTruthy();
    expect(reA.mandantName).toBe("m-a");
    expect(reA.mahnstatus).toBe("keine");
    expect(reA.grundcode).toBeNull();
    expect(reB.mandantName).toBe("Fremder Mandant B");
    expect(reB.mahnstatus).toBe("mahnung_2");
    expect(reB.grundcode).toBe("AC04");

    // Entwurfsrechnungen fehlen in zuordnungsZiele und werden in klaeren mit 409 abgewiesen
    expect(body.zuordnungsZiele.some((z) => z.id === "re-entwurf-ba")).toBe(false);
    const rKlaerEntw = await bankHandler(baueReq("/api/bank-abgleich/klaeren", {
      methode: "POST",
      body: {
        vorgangId: "uk-entw-1",
        rechnungId: "re-entwurf-ba",
        begruendung: "Darf Entwurf nicht manuell zuordnen",
        zweifaktorCode: "123456",
      },
    }));
    expect(rKlaerEntw.status).toBe(409);

    // Support-Sitzungen sind in bank-abgleich explizit mit 403 gesperrt
    const supportHandler = erzeugeBankAbgleichHandler(basisDeps(store, {
      sitzung: { rolle: "betreiber", konto: "k-sup", zweifaktor: true, support: true },
    }));
    const rSup = await supportHandler(baueReq("/api/bank-abgleich/uebersicht"));
    expect(rSup.status).toBe(403);
  });

  it("9. REV-929 P2: prüft ausnahmeFn-rechnungVorlage, vertragId-Stripping, mahnFn-Schutz, kundeFn-Immutabilität, Vorschau-TTL & EN-16931/SEPA-Grenzen", async () => {
    const store = speicherMock({
      [ABRECHNUNG_ZUSTAND_KEY]: zustandErstellen({
        rechnungen: [
          {
            id: "re-m-entwurf",
            mandantId: "m-mahn",
            rechnungsNummer: "ENTWURF-2026-000900",
            ausgestelltAm: "2026-11-01",
            faelligAm: "2026-11-15",
            nettoCent: 10000,
            bruttoCent: 11900,
            istEntwurf: true,
          },
          {
            id: "re-m-offen",
            mandantId: "m-mahn",
            rechnungsNummer: "RE-MAHN-901",
            ausgestelltAm: "2026-11-01",
            faelligAm: "2026-11-15",
            nettoCent: 10000,
            bruttoCent: 11900,
          },
        ],
      }),
      "abrechnung:ausnahmen": [{
        id: "aus-pr929-1",
        art: "rechnungslauf",
        status: "offen",
        raum: "standard",
        mandantId: "m-aus-1",
        monat: "2026-12",
        versuche: 0,
        maxVersuche: 3,
        erstelltAm: FEST_ISO,
      }],
      [IMPORT_VORSCHAU_KEY]: {
        vor_abgelaufen_vorschau: {
          erstelltAm: "2026-12-26T00:00:00.000Z",
          vorschau: { ok: true, blaetter: {}, dubletten: [], quelleHash: "x" },
        },
      },
      [KUNDEN_KEY]: [{
        kundeId: "K-IMM-1",
        mandantId: "m-imm-1",
        unternehmensname: "Imm Alt GmbH",
        rechnungsAnschrift: { strasse: "Weg 1", plz: "10115", ort: "Berlin", land: "DE" },
        rechnungsempfaenger: "alt@example.test",
        raum: "raum-urspruenglich",
        importQuelle: "excel_v4",
        importHash: "hash-abc",
        importZeile: 7,
        importiertAm: "2026-12-01T00:00:00.000Z",
        istTestimport: true,
      }],
    });
    const deps = basisDeps(store);

    // ausnahmeFn: rechnungVorlage Validierung (Nicht-Objekt & Prototyp-Key -> 400)
    const rAusStr = await abrechnungBehandeln(baueReq("/api/abrechnung/ausnahmen", {
      methode: "POST",
      body: { aktion: "wiederholen", id: "aus-pr929-1", modus: "test", rechnungVorlage: "kaputt" },
    }), deps);
    expect(rAusStr.status).toBe(400);
    expect((await rAusStr.json()).code).toBe("RECHNUNG_VORLAGE_UNGUELTIG");

    const rAusProto = await abrechnungBehandeln(baueReq("/api/abrechnung/ausnahmen", {
      methode: "POST",
      rohText: '{"aktion":"wiederholen","id":"aus-pr929-1","modus":"test","rechnungVorlage":{"__proto__":{"x":1}}}',
    }), deps);
    expect(rAusProto.status).toBe(400);

    // laufFn strippt vertragId aus rechnungVorlage -> keine geteilte vertragId über zwei Kunden
    const rLauf = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: {
        modus: "test",
        monat: "2026-12",
        abrechnungstag: 1,
        kunden: [
          { raum: "standard", mandantId: "m-vt-1", vertragId: "v-kunde-1", mandantName: "Kunde 1" },
          { raum: "standard", mandantId: "m-vt-2", vertragId: "v-kunde-2", mandantName: "Kunde 2" },
        ],
        rechnungVorlage: {
          vertragId: "v-geteilt-verboten",
          art: "einmalig",
          ausstellungsDatum: "2026-12-28",
          ustSatz: 19,
          betreiber: volleBetreiberFelder(),
          positionen: [{ text: "Test", mengeZahl: 1, einzelCent: 1000 }],
        },
      },
    }), deps);
    expect(rLauf.status).toBe(200);
    const abrNachLauf = await store.get(ABRECHNUNG_ZUSTAND_KEY);
    expect(abrNachLauf.rechnungen.find((r) => r.mandantId === "m-vt-1").vertragId).toBe("v-kunde-1");
    expect(abrNachLauf.rechnungen.find((r) => r.mandantId === "m-vt-2").vertragId).toBe("v-kunde-2");

    // mahnFn: Entwurf auf Entwurfsrechnung -> 409, { aktion: "pruefen", modus: "entwurf" } -> 403
    const rMahnEntwurf = await abrechnungBehandeln(baueReq("/api/abrechnung/mahnwesen", {
      methode: "POST",
      body: { aktion: "entwurf", rechnungId: "re-m-entwurf", stufe: 1 },
    }), deps);
    expect(rMahnEntwurf.status).toBe(409);

    const rMahnPruefenEntwurf = await abrechnungBehandeln(baueReq("/api/abrechnung/mahnwesen", {
      methode: "POST",
      body: { aktion: "pruefen", modus: "entwurf", rechnungId: "re-m-offen", stufe: 1 },
    }), deps);
    expect(rMahnPruefenEntwurf.status).toBe(403);
    expect((await rMahnPruefenEntwurf.json()).code).toBe("AUTO_MAHNUNG_GESPERRT");

    // kundeFn erhält unveränderliche Import-/Raum-Felder beim Update
    const rKunde = await abrechnungBehandeln(baueReq("/api/abrechnung/kunden", {
      methode: "POST",
      body: {
        kunde: {
          kundeId: "K-IMM-1",
          mandantId: "m-imm-1",
          unternehmensname: "Imm Neu GmbH",
          rechnungsAnschrift: { strasse: "Weg 2", plz: "10115", ort: "Berlin", land: "DE" },
          rechnungsempfaenger: "neu@example.test",
          raum: "raum-manipuliert",
          importQuelle: "manuell",
          istTestimport: false,
        },
      },
    }), deps);
    expect(rKunde.status).toBe(200);
    const kAktualisiert = (await store.get(KUNDEN_KEY))[0];
    expect(kAktualisiert).toMatchObject({
      unternehmensname: "Imm Neu GmbH",
      raum: "raum-urspruenglich",
      importQuelle: "excel_v4",
      importHash: "hash-abc",
      importZeile: 7,
      importiertAm: "2026-12-01T00:00:00.000Z",
      istTestimport: true,
    });

    // excelUebernehmenFn erzwingt 24h TTL auch im Vorschau-Zweig
    const rTtlVorschau = await abrechnungBehandeln(baueReq("/api/abrechnung/excel-import", {
      methode: "POST",
      body: { aktion: "uebernehmen", modus: "vorschau", vorschauId: "vor_abgelaufen_vorschau", vorschauBestaetigt: true },
    }), deps);
    expect(rTtlVorschau.status).toBe(404);

    // rechnungErstellen: rekursives hatProtokey (kleinunternehmer: true darf nie verloren gehen!), endpointScheme, E-Mail/Tel/Land, SEPA <= 35
    const basisEingabe = {
      modus: "test",
      art: "einmalig",
      mandantId: "m-val",
      vertragId: "v-val",
      abrechnungsMonat: "2026-12",
      ausstellungsDatum: "2026-12-28",
      ustSatz: 19,
      betreiber: volleBetreiberFelder(),
      positionen: [{ text: "Val", mengeZahl: 1, einzelCent: 1000 }],
      jetztIso: FEST_ISO,
    };

    const nestedProto = JSON.parse(
      '{"kleinunternehmer":true,"firma":"KU","__proto__":{"polluted":true}}',
    );
    expect((await rechnungErstellen(store, { ...basisEingabe, betreiber: nestedProto }))).toMatchObject({
      ok: false,
      code: "EINGABE_UNGUELTIG",
    });
    expect((await rechnungErstellen(store, { ...basisEingabe, betreiber: { ...volleBetreiberFelder(), telefon: "12" } }))).toMatchObject({
      ok: false,
      code: "EINGABE_UNGUELTIG",
    });
    expect((await rechnungErstellen(store, { ...basisEingabe, betreiber: { ...volleBetreiberFelder(), email: "ungueltig" } }))).toMatchObject({
      ok: false,
      code: "EINGABE_UNGUELTIG",
    });
    expect((await rechnungErstellen(store, { ...basisEingabe, betreiber: { ...volleBetreiberFelder(), land: "DEU" } }))).toMatchObject({
      ok: false,
      code: "EINGABE_UNGUELTIG",
    });
    expect((await rechnungErstellen(store, { ...basisEingabe, betreiber: { firma: "Ohne ID", endpointScheme: "EM" } }))).toMatchObject({
      ok: false,
      code: "EINGABE_UNGUELTIG",
    });
    expect((await rechnungErstellen(store, { ...basisEingabe, endpointId: "a@example.test", endpointScheme: "INVALID!" }))).toMatchObject({
      ok: false,
      code: "EINGABE_UNGUELTIG",
    });
    expect((await rechnungErstellen(store, { ...basisEingabe, mandatsRef: "M".repeat(36) }))).toMatchObject({
      ok: false,
      code: "EINGABE_UNGUELTIG",
    });
    expect((await rechnungErstellen(store, { ...basisEingabe, endToEndId: "E".repeat(36) }))).toMatchObject({
      ok: false,
      code: "EINGABE_UNGUELTIG",
    });
    expect((await rechnungErstellen(store, { ...basisEingabe, endToEndId: "E2E//BAD" }))).toMatchObject({
      ok: false,
      code: "EINGABE_UNGUELTIG",
    });
    expect((await rechnungErstellen(store, { ...basisEingabe, mandatsRef: "MAND-35-CHARS-OK-123456789012345678", endToEndId: "E2E-OK-1234567890" }))).toMatchObject({
      ok: true,
    });
  });

  it("W27-04: Rollback nach Idempotenz-Kollision löscht nur die eigene vorläufige Nummer und warnt bei Delete-Fehler ohne PII", async () => {
    const map = new Map();
    let deleteModus = "ok";
    let ersterIdem = true;
    const geloeschte = [];
    const fakeStore = {
      async get(key) {
        return map.has(key) ? structuredClone(map.get(key)) : null;
      },
      async setJSON(key, value) {
        map.set(key, structuredClone(value));
      },
      async setJSONWennNeu(key, value) {
        if (key.startsWith("abrechnung:idempotenz:") && ersterIdem) {
          ersterIdem = false;
          // Simuliert parallelen Writer, der den Idempotenz-Marker zwischen Check und Write belegt hat.
          map.set(key, { nummer: "TEST-2026-000001", eingabeHash: "fremd" });
          return false;
        }
        if (map.has(key)) return false;
        map.set(key, structuredClone(value));
        return true;
      },
      async delete(key) {
        geloeschte.push(key);
        if (deleteModus === "throw") {
          const err = new Error("IO fail geheim@example.invalid");
          err.code = "EIO";
          throw err;
        }
        map.delete(key);
      },
    };

    // Vorhandene konkurrierende Rechnung unter Nr. 1 bleibt unantastbar; wir reservieren Nr. 2.
    map.set("abrechnung:rechnung:TEST-2026-000001", { nummer: "TEST-2026-000001", siegel: "bestand" });
    const eingabe = {
      modus: "test",
      art: "monatlich",
      mandantId: "m-rollback",
      vertragId: "vt-rollback",
      abrechnungsMonat: "2026-12",
      ausstellungsDatum: "2026-12-28",
      mandantName: "Geheime Klinik GmbH",
      mandantAnschrift: "Musterstraße 1, 10115 Berlin",
      betreiber: volleBetreiberFelder(),
      ustSatz: 19,
      positionen: [{ text: "Test", mengeZahl: 1, einzelCent: 1000 }],
      jetztIso: "2026-12-28T10:00:00.000Z",
    };

    const ergOk = await rechnungErstellen(fakeStore, eingabe);
    expect(ergOk).toMatchObject({ ok: false, code: "IDEMPOTENZ_KONFLIKT" });
    expect(geloeschte).toEqual(["abrechnung:rechnung:TEST-2026-000002"]);
    expect(map.get("abrechnung:rechnung:TEST-2026-000001")).toEqual({ nummer: "TEST-2026-000001", siegel: "bestand" });
    expect(map.has("abrechnung:rechnung:TEST-2026-000002")).toBe(false);
    expect(map.has("abrechnung:zaehler:TEST:2026")).toBe(false);

    // Bei werfendem store.delete bleibt IDEMPOTENZ_KONFLIKT maßgeblich und console.warn loggt ohne PII.
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      ersterIdem = true;
      deleteModus = "throw";
      const mapKeysBefore = [...map.keys()].filter((k) => k.startsWith("abrechnung:idempotenz:"));
      for (const k of mapKeysBefore) map.delete(k);
      const ergThrow = await rechnungErstellen(fakeStore, eingabe);
      expect(ergThrow).toMatchObject({ ok: false, code: "IDEMPOTENZ_KONFLIKT" });
      expect(warnSpy).toHaveBeenCalledTimes(1);
      const warnText = String(warnSpy.mock.calls[0][0]);
      expect(warnText).toContain("TEST-2026-000002");
      expect(warnText).toContain("EIO");
      expect(warnText).not.toContain("Geheime Klinik");
      expect(warnText).not.toContain("geheim@example.invalid");
      expect(map.get("abrechnung:rechnung:TEST-2026-000001")).toEqual({ nummer: "TEST-2026-000001", siegel: "bestand" });
    } finally {
      warnSpy.mockRestore();
    }
  });
});
