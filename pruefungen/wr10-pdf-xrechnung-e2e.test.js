/* ==========================================================================
   W-R10 — PDF & XRechnung Voll-API, Auto-Archiv, Versionierung, QA-Isolation
   & UI-Verdrahtung im BetreiberAbrechnungHub (Dokumente-Tab).

   Prüft `server/funktionen/abrechnung.mjs` mit echten Fachmodulen und fester
   Systemuhr (`vi.useFakeTimers` + `vi.setSystemTime`), ohne echte Zahlungen
   und ohne echte Kundendaten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  abrechnungBehandeln,
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN,
  AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN,
} from "../server/funktionen/abrechnung.mjs";
import { rechnungErstellen } from "../server/lib/abrechnung/rechnung-erstellung.mjs";
import { KONFORMITAETS_HINWEIS } from "../server/lib/abrechnung/rechnung-pdf-erechnung.mjs";
import { BetreiberAbrechnungHub } from "../src/komponenten/abrechnung/betreiber-abrechnung-hub.jsx";

const WIRT = "127.0.0.1:3000";
const FEST_ISO = "2026-12-28T10:00:00.000Z";
const SYNTH_SECRET = "0".repeat(32);
const sha256 = (daten) => createHash("sha256").update(daten).digest("hex");

let wurzel;
let store;
let B;

function baueReq(pfad, { methode = "GET", body = null } = {}) {
  const koepfe = { host: WIRT };
  if (methode === "POST") {
    koepfe.origin = `http://${WIRT}`;
    koepfe["content-type"] = "application/json";
  }
  return new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: koepfe,
    body: methode === "POST" ? JSON.stringify(body ?? {}) : undefined,
  });
}

function basisDeps(extra = {}) {
  const sitzung = extra.sitzung !== undefined
    ? extra.sitzung
    : { rolle: "betreiber", konto: "k-betreiber-wr10", zweifaktor: true };
  return {
    store,
    jetztIso: FEST_ISO,
    sitzungLesenFn: async () => (sitzung ? { sitzung } : { sitzung: null }),
    sitzungBeendenFn: async () => {},
    merkmalAusFn: () => "merkmal-wr10",
    betreiberPflichtFn: () => true,
    faktorPruefFn: async () => ({ aktiv: true }),
    bremseFn: async () => ({ frei: true, wartet: 0 }),
    herkunftFn: (req) => req.headers.get("origin") === `http://${WIRT}`,
    protokollFn: async () => {},
    ...extra.deps,
  };
}

function basisBetrieb(id) {
  return {
    id,
    name: `Betrieb ${id}`,
    einheiten: [{ id: "e1" }],
    dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00" }],
    personen: [{ id: "p1", vorname: "Test", nachname: "Person", rolle: "leitung", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
    abweichungen: {},
    abwesenheiten: [],
    nachrichten: [],
    notrufe: [],
    anfragen: [],
    einstellungen: {},
  };
}

function pruefeXrechnungPflichtelemente(xml, erwartet) {
  expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
  for (const teil of [
    '<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"',
    "<cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>",
    "<cbc:ProfileID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</cbc:ProfileID>",
    `<cbc:ID>${erwartet.nummer}</cbc:ID>`,
    `<cbc:IssueDate>${erwartet.datum}</cbc:IssueDate>`,
    "<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>",
    `<cbc:DocumentCurrencyCode>${erwartet.waehrung}</cbc:DocumentCurrencyCode>`,
    `<cbc:BuyerReference>${erwartet.buyerRef}</cbc:BuyerReference>`,
    `<cbc:Note>Leistungszeitraum: ${erwartet.zeitraum}</cbc:Note>`,
    ...(erwartet.startDate || erwartet.endDate ? ["<cac:InvoicePeriod>"] : []),
    ...(erwartet.startDate ? [`<cbc:StartDate>${erwartet.startDate}</cbc:StartDate>`] : []),
    ...(erwartet.endDate ? [`<cbc:EndDate>${erwartet.endDate}</cbc:EndDate>`] : []),
    "<cac:AccountingSupplierParty>",
    "<cac:AccountingCustomerParty>",
    `<cbc:RegistrationName>${erwartet.mandant}</cbc:RegistrationName>`,
    "<cac:PaymentMeans>",
    "<cac:TaxTotal>",
    "<cac:TaxSubtotal>",
    "<cac:TaxCategory>",
    "<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>",
    "<cac:LegalMonetaryTotal>",
    `<cbc:TaxExclusiveAmount currencyID="${erwartet.waehrung}">${erwartet.netto}</cbc:TaxExclusiveAmount>`,
    `<cbc:TaxAmount currencyID="${erwartet.waehrung}">${erwartet.steuer}</cbc:TaxAmount>`,
    `<cbc:TaxInclusiveAmount currencyID="${erwartet.waehrung}">${erwartet.brutto}</cbc:TaxInclusiveAmount>`,
    `<cbc:PayableAmount currencyID="${erwartet.waehrung}">${erwartet.brutto}</cbc:PayableAmount>`,
    "<cac:InvoiceLine>",
    "<cbc:InvoicedQuantity",
    "<cac:ClassifiedTaxCategory>",
    "<cac:Price>",
    "</Invoice>",
  ]) {
    expect(xml, `XRechnung-Element fehlt: ${teil}`).toContain(teil);
  }
  expect(xml).not.toMatch(/<cac:InvoicePeriod>[\s\S]*?<cbc:Description>/);
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse(FEST_ISO));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-wr10-pdf-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = SYNTH_SECRET;

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");

  await B.bestandSchreiben(store, "qa-wr10-a", { version: 9, mandanten: [basisBetrieb("m-wr10-qa-a")] }, { durch: "Test" });
  await B.bestandSchreiben(store, "qa-wr10-b", { version: 9, mandanten: [basisBetrieb("m-wr10-qa-b")] }, { durch: "Test" });
  await B.bestandSchreiben(store, "qa-wr10-shared-1", { version: 9, mandanten: [basisBetrieb("m-wr10-shared")] }, { durch: "Test" });
  await B.bestandSchreiben(store, "qa-wr10-shared-2", { version: 9, mandanten: [basisBetrieb("m-wr10-shared")] }, { durch: "Test" });
}, 30000);

afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("W-R10 — PDF & XRechnung Voll-API, Auto-Archiv & Konsistenz", () => {
  it("hält die Live-Schalter geschlossen und weist modus=produktiv fail-closed ab", async () => {
    expect(AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN).toBe(false);
    expect(AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN).toBe(false);

    const deps = basisDeps();
    const rRech = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen", {
      methode: "POST",
      body: { modus: "produktiv" },
    }), deps);
    expect(rRech.status).toBe(403);
    expect((await rRech.json()).code).toBe("LIVE_GESPERRT");

    const rLauf = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "produktiv" },
    }), deps);
    expect(rLauf.status).toBe(403);
    expect((await rLauf.json()).code).toBe("LIVE_GESPERRT");
  });

  it("erzeugt und archiviert PDF + XRechnung automatisch bei rechnungFn und liefert identische SHA-256 über beide GET-Wege", async () => {
    const deps = basisDeps();
    const rechnungPayload = {
      modus: "test",
      art: "monatlich",
      mandantId: "m-wr10-qa-a",
      vertragId: "vt-wr10-001",
      mandantName: "Klinik Synthetik Nord",
      mandantAnschrift: "Musterweg 12, 10115 Berlin",
      abrechnungsMonat: "2026-12",
      ausstellungsDatum: "2026-12-28",
      zahlungszielTage: 14,
      ustSatz: 19,
      betreiber: {
        firma: "CENTRIC Testbetrieb GmbH",
        anschrift: "Beispielallee 1, 60311 Frankfurt",
        ustId: "DE123456789",
      },
      positionen: [
        { text: "CENTRIC Tarif Pro", mengeZahl: 1, einzelCent: 100000 },
        { text: "Sicherheitspaket", mengeZahl: 2, einzelCent: 15000 },
      ],
    };

    const rCreate = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen", {
      methode: "POST",
      body: rechnungPayload,
    }), deps);
    expect(rCreate.status).toBe(201);
    const jCreate = await rCreate.json();
    const rechnung = jCreate.daten.rechnung;
    const dokMeta = jCreate.daten.dokumente;

    expect(rechnung.nummer).toMatch(/^TEST-2026-/);
    expect(dokMeta.archId).toMatch(/^recharch:/);
    expect(dokMeta.pdfSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(dokMeta.xmlSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(dokMeta.konformitaetsHinweis).toBe(KONFORMITAETS_HINWEIS);

    // Idempotente Wiederholung behält bestehendes Archivdokument (kein unnötiges v2)
    const rIdem = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen", {
      methode: "POST",
      body: rechnungPayload,
    }), deps);
    expect(rIdem.status).toBe(201);
    const jIdem = await rIdem.json();
    expect(jIdem.daten.idempotent).toBe(true);
    expect(jIdem.daten.dokumente.archId).toBe(dokMeta.archId);

    // Abruf über GET /api/abrechnung/rechnungen?nummer=...&format=pdf|xrechnung
    const rRechPdf = await abrechnungBehandeln(
      baueReq(`/api/abrechnung/rechnungen?nummer=${encodeURIComponent(rechnung.nummer)}&format=pdf`),
      deps,
    );
    expect(rRechPdf.status).toBe(200);
    const jRechPdf = await rRechPdf.json();
    const pdfRechBuf = Buffer.from(jRechPdf.daten.inhaltBase64, "base64");
    expect(jRechPdf.daten.quelle).toBe("archiv");
    expect(jRechPdf.daten.mime).toBe("application/pdf");
    expect(sha256(pdfRechBuf)).toBe(dokMeta.pdfSha256);

    const rRechXml = await abrechnungBehandeln(
      baueReq(`/api/abrechnung/rechnungen?nummer=${encodeURIComponent(rechnung.nummer)}&format=xrechnung`),
      deps,
    );
    expect(rRechXml.status).toBe(200);
    const jRechXml = await rRechXml.json();
    const xmlRechBuf = Buffer.from(jRechXml.daten.inhaltBase64, "base64");
    expect(jRechXml.daten.quelle).toBe("archiv");
    expect(jRechXml.daten.mime).toContain("application/xml");
    expect(sha256(xmlRechBuf)).toBe(dokMeta.xmlSha256);

    // Abruf über GET /api/abrechnung/dokumente?archId=...&mandantId=...&format=pdf|xrechnung
    const rArchPdf = await abrechnungBehandeln(
      baueReq(`/api/abrechnung/dokumente?archId=${encodeURIComponent(dokMeta.archId)}&mandantId=m-wr10-qa-a&format=pdf`),
      deps,
    );
    expect(rArchPdf.status).toBe(200);
    const pdfArchBuf = Buffer.from((await rArchPdf.json()).daten.inhaltBase64, "base64");
    expect(sha256(pdfArchBuf)).toBe(dokMeta.pdfSha256);

    const rArchXml = await abrechnungBehandeln(
      baueReq(`/api/abrechnung/dokumente?archId=${encodeURIComponent(dokMeta.archId)}&mandantId=m-wr10-qa-a&format=xrechnung`),
      deps,
    );
    expect(rArchXml.status).toBe(200);
    const xmlArchBuf = Buffer.from((await rArchXml.json()).daten.inhaltBase64, "base64");
    expect(sha256(xmlArchBuf)).toBe(dokMeta.xmlSha256);

    // Konsistenz Rechnung <-> PDF <-> XRechnung (Beträge, Währung, Zeitraum, Kunden-/Vertragsbezug, Pflichtelemente)
    const pdfText = pdfRechBuf.toString("latin1");
    expect(pdfText.startsWith("%PDF-")).toBe(true);
    expect(pdfText).toContain("TESTRECHNUNG");
    expect(pdfText).toContain(rechnung.nummer);
    expect(pdfText).toContain("vt-wr10-001");
    expect(pdfText).toContain("2026-12-01 bis 2026-12-31");
    expect(pdfText).toContain("1.300,00");
    expect(pdfText).toContain("247,00");
    expect(pdfText).toContain("1.547,00");

    const xmlText = xmlRechBuf.toString("utf8");
    pruefeXrechnungPflichtelemente(xmlText, {
      nummer: rechnung.nummer,
      datum: "2026-12-28",
      waehrung: "EUR",
      buyerRef: "vt-wr10-001",
      zeitraum: "2026-12-01 bis 2026-12-31",
      startDate: "2026-12-01",
      endDate: "2026-12-31",
      mandant: "Klinik Synthetik Nord",
      netto: "1300.00",
      steuer: "247.00",
      brutto: "1547.00",
    });

    // Ungültiges Format auf /api/abrechnung/rechnungen -> 422
    const rBadFmt = await abrechnungBehandeln(
      baueReq(`/api/abrechnung/rechnungen?nummer=${encodeURIComponent(rechnung.nummer)}&format=docx`),
      deps,
    );
    expect(rBadFmt.status).toBe(422);
    expect((await rBadFmt.json()).code).toBe("FORMAT_UNGUELTIG");

    // Entwurf trägt das kombinierte Wasserzeichen ENTWURF / TESTRECHNUNG
    const rEntwurf = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungen", {
      methode: "POST",
      body: { ...rechnungPayload, modus: "entwurf", schluessel: "entwurf-1" },
    }), deps);
    expect(rEntwurf.status).toBe(201);
    const jEntwurf = await rEntwurf.json();
    const rEntwurfPdf = await abrechnungBehandeln(
      baueReq(`/api/abrechnung/rechnungen?nummer=${encodeURIComponent(jEntwurf.daten.rechnung.nummer)}&format=pdf`),
      deps,
    );
    const entwurfPdfText = Buffer.from((await rEntwurfPdf.json()).daten.inhaltBase64, "base64").toString("latin1");
    expect(entwurfPdfText).toContain("ENTWURF / TESTRECHNUNG");

    // On-Demand dokumentFn (aktion: "erzeugen") legt unveränderliche Version v2 an ohne v1 zu überschreiben
    const rGenV2 = await abrechnungBehandeln(baueReq("/api/abrechnung/dokumente", {
      methode: "POST",
      body: { aktion: "erzeugen", rechnungNummer: rechnung.nummer },
    }), deps);
    expect(rGenV2.status).toBe(201);
    const jGenV2 = await rGenV2.json();
    expect(jGenV2.daten.version).toBe(2);
    expect(jGenV2.daten.archId).not.toBe(dokMeta.archId);

    // v1 ist unverändert lesbar mit ursprünglicher Prüfsumme
    const rV1Check = await abrechnungBehandeln(
      baueReq(`/api/abrechnung/dokumente?archId=${encodeURIComponent(dokMeta.archId)}&mandantId=m-wr10-qa-a&format=pdf`),
      deps,
    );
    expect(rV1Check.status).toBe(200);
    expect(sha256(Buffer.from((await rV1Check.json()).daten.inhaltBase64, "base64"))).toBe(dokMeta.pdfSha256);

    // GET /rechnungen?nummer=...&format=pdf liefert die aktuellste archivierte Version (v2)
    const rAktuell = await abrechnungBehandeln(
      baueReq(`/api/abrechnung/rechnungen?nummer=${encodeURIComponent(rechnung.nummer)}&format=pdf`),
      deps,
    );
    const jAktuell = await rAktuell.json();
    expect(jAktuell.daten.metadaten.version).toBe(2);
    expect(jAktuell.daten.metadaten.archId).toBe(jGenV2.daten.archId);

    // Falsche mandantId bei aktion: "erzeugen" -> 403 MANDANT_ABWEICHUNG
    const rFremdGen = await abrechnungBehandeln(baueReq("/api/abrechnung/dokumente", {
      methode: "POST",
      body: { aktion: "erzeugen", rechnungNummer: rechnung.nummer, mandantId: "m-wr10-qa-b" },
    }), deps);
    expect(rFremdGen.status).toBe(403);
    expect((await rFremdGen.json()).code).toBe("MANDANT_ABWEICHUNG");

    // Unbekannte Rechnungsnummer -> 404
    const rMiss = await abrechnungBehandeln(baueReq("/api/abrechnung/dokumente", {
      methode: "POST",
      body: { aktion: "erzeugen", rechnungNummer: "TEST-2026-999999" },
    }), deps);
    expect(rMiss.status).toBe(404);

    // Sammel-ZIP über dokumentFn enthält PDF + XML + manifest.json
    const rZip = await abrechnungBehandeln(baueReq("/api/abrechnung/dokumente", {
      methode: "POST",
      body: { aktion: "zip", mandantId: "m-wr10-qa-a", jahr: "2026", monat: "12" },
    }), deps);
    expect(rZip.status).toBe(200);
    const jZip = await rZip.json();
    const zipBuf = Buffer.from(jZip.daten.inhaltBase64, "base64");
    expect(zipBuf[0]).toBe(0x50); // PK
    expect(zipBuf[1]).toBe(0x4b);
    expect(sha256(zipBuf)).toBe(jZip.daten.sha256);
    expect(jZip.daten.anzahlDokumente).toBeGreaterThanOrEqual(3);
  });

  it("archiviert PDF + XRechnung im Batch-Testlauf (laufFn) und bei einzelkunde-Wiederholung", async () => {
    const deps = basisDeps();
    const rLauf = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: {
        modus: "test",
        monat: "2026-11",
        abrechnungstag: 1,
        kunden: [
          { raum: "qa-wr10-a", mandantId: "m-wr10-qa-a", vertragId: "vt-batch-a", mandantName: "Batch Betrieb A" },
          { raum: "qa-wr10-b", mandantId: "m-wr10-qa-b", vertragId: "vt-batch-b", mandantName: "Batch Betrieb B" },
        ],
        rechnungVorlage: {
          art: "monatlich",
          ausstellungsDatum: "2026-11-30",
          ustSatz: 19,
          betreiber: { firma: "CENTRIC Testbetrieb GmbH", anschrift: "Beispielallee 1, 60311 Frankfurt" },
          positionen: [{ text: "Monatspauschale", mengeZahl: 1, einzelCent: 50000 }],
        },
      },
    }), deps);
    expect(rLauf.status).toBe(200);
    const jLauf = await rLauf.json();
    expect(jLauf.daten.erstellt).toBe(2);
    const eintraege = jLauf.daten.monate[0].eintraege;
    expect(eintraege).toHaveLength(2);
    for (const e of eintraege) {
      expect(e.rechnungsNr).toMatch(/^TEST-2026-/);
      expect(e.dokumente.archId).toMatch(/^recharch:/);
      const rDok = await abrechnungBehandeln(
        baueReq(`/api/abrechnung/dokumente?archId=${encodeURIComponent(e.dokumente.archId)}&mandantId=${encodeURIComponent(e.mandantId)}&format=xrechnung`),
        deps,
      );
      expect(rDok.status).toBe(200);
      const xmlBuf = Buffer.from((await rDok.json()).daten.inhaltBase64, "base64");
      expect(sha256(xmlBuf)).toBe(e.dokumente.xmlSha256);
    }

    // einzelkunde / wiederholen
    const rEinzel = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: {
        aktion: "einzelkunde",
        modus: "test",
        monat: "2026-10",
        kunde: { raum: "qa-wr10-a", mandantId: "m-wr10-qa-a", vertragId: "vt-retry-a", mandantName: "Retry Betrieb A" },
        rechnungVorlage: {
          art: "monatlich",
          ausstellungsDatum: "2026-10-31",
          ustSatz: 19,
          betreiber: { firma: "CENTRIC Testbetrieb GmbH", anschrift: "Beispielallee 1, 60311 Frankfurt" },
          positionen: [{ text: "Nachlaufpauschale", mengeZahl: 1, einzelCent: 25000 }],
        },
      },
    }), deps);
    expect(rEinzel.status).toBe(200);
    const jEinzel = await rEinzel.json();
    expect(jEinzel.daten.rechnungsNr).toMatch(/^TEST-2026-/);
    expect(jEinzel.daten.dokumente.archId).toMatch(/^recharch:/);
    expect(jEinzel.daten.dokumente.pdfSha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it("liefert on_demand ohne Archiv-Überschreibung für direkt erzeugte Rechnungen und sperrt fremde/geteilte QA-Räume (403)", async () => {
    // Rechnung direkt ohne Archiv erzeugen (simuliert Altbestand ohne archiviertes Dokument)
    const direkt = await rechnungErstellen(store, {
      modus: "test",
      art: "einmalig",
      mandantId: "m-wr10-qa-a",
      vertragId: "vt-ondemand",
      abrechnungsMonat: "2026-09",
      ausstellungsDatum: "2026-09-30",
      ustSatz: 7,
      betreiber: { firma: "CENTRIC Testbetrieb GmbH", anschrift: "Beispielallee 1, 60311 Frankfurt" },
      mandantName: "On-Demand Test",
      positionen: [{ text: "Sonderleistung", mengeZahl: 1, einzelCent: 10000 }],
      jetztIso: FEST_ISO,
    });
    expect(direkt.ok).toBe(true);
    const nr = direkt.rechnung.nummer;

    const rOdPdf = await abrechnungBehandeln(
      baueReq(`/api/abrechnung/rechnungen?nummer=${encodeURIComponent(nr)}&format=pdf`),
      basisDeps(),
    );
    expect(rOdPdf.status).toBe(200);
    const jOdPdf = await rOdPdf.json();
    expect(jOdPdf.daten.quelle).toBe("on_demand");
    expect(Buffer.from(jOdPdf.daten.inhaltBase64, "base64").toString("latin1").startsWith("%PDF-")).toBe(true);

    // Archiv bleibt leer (kein Schreibvorgang durch GET)
    const rArchListe = await abrechnungBehandeln(
      baueReq(`/api/abrechnung/dokumente?mandantId=m-wr10-qa-a&rechnungNummer=${encodeURIComponent(nr)}`),
      basisDeps(),
    );
    expect(rArchListe.status).toBe(200);
    expect((await rArchListe.json()).daten.eintraege).toEqual([]);

    // Shared-Room-Rechnung für 403-Prüfung
    const sharedRech = await rechnungErstellen(store, {
      modus: "test",
      art: "einmalig",
      mandantId: "m-wr10-shared",
      vertragId: "vt-shared",
      abrechnungsMonat: "2026-09",
      ausstellungsDatum: "2026-09-30",
      ustSatz: 19,
      betreiber: { firma: "CENTRIC Testbetrieb GmbH", anschrift: "Beispielallee 1, 60311 Frankfurt" },
      positionen: [{ text: "Geteilter Raum", mengeZahl: 1, einzelCent: 10000 }],
      jetztIso: FEST_ISO,
    });
    expect(sharedRech.ok).toBe(true);

    const vorherQa = process.env.CENTRIC_QA_MODUS;
    process.env.CENTRIC_QA_MODUS = "1";
    try {
      const qaADeps = basisDeps({
        sitzung: { rolle: "betreiber", konto: "k-qa-a", zweifaktor: true, bestand: "qa-wr10-a" },
      });
      // Eigener Einzel-QA-Raum darf PDF & XRechnung lesen
      const rEigen = await abrechnungBehandeln(
        baueReq(`/api/abrechnung/rechnungen?nummer=${encodeURIComponent(nr)}&format=xrechnung`),
        qaADeps,
      );
      expect(rEigen.status).toBe(200);

      // Fremder Mandant -> 403
      const fremdRech = await rechnungErstellen(store, {
        modus: "test",
        art: "einmalig",
        mandantId: "m-wr10-qa-b",
        vertragId: "vt-fremd",
        abrechnungsMonat: "2026-09",
        ausstellungsDatum: "2026-09-30",
        ustSatz: 19,
        betreiber: { firma: "CENTRIC Testbetrieb GmbH", anschrift: "Beispielallee 1, 60311 Frankfurt" },
        positionen: [{ text: "Fremder Mandant", mengeZahl: 1, einzelCent: 10000 }],
        jetztIso: FEST_ISO,
      });
      const rFremd = await abrechnungBehandeln(
        baueReq(`/api/abrechnung/rechnungen?nummer=${encodeURIComponent(fremdRech.rechnung.nummer)}&format=pdf`),
        qaADeps,
      );
      expect(rFremd.status).toBe(403);

      // Geteilter QA-Raum -> 403
      const qaSharedDeps = basisDeps({
        sitzung: { rolle: "betreiber", konto: "k-qa-sh", zweifaktor: true, bestand: "qa-wr10-shared-1" },
      });
      const rShared = await abrechnungBehandeln(
        baueReq(`/api/abrechnung/rechnungen?nummer=${encodeURIComponent(sharedRech.rechnung.nummer)}&format=pdf`),
        qaSharedDeps,
      );
      expect(rShared.status).toBe(403);

      // Schreibzugriff im QA-Modus -> 403 QA_RAUM_SCHREIBGESPERRT
      const rQaPost = await abrechnungBehandeln(baueReq("/api/abrechnung/dokumente", {
        methode: "POST",
        body: { aktion: "erzeugen", rechnungNummer: nr },
      }), qaADeps);
      expect(rQaPost.status).toBe(403);
      expect((await rQaPost.json()).code).toBe("QA_RAUM_SCHREIBGESPERRT");
    } finally {
      if (vorherQa === undefined) delete process.env.CENTRIC_QA_MODUS;
      else process.env.CENTRIC_QA_MODUS = vorherQa;
    }
  });

  it("verdrahtet die PDF-/XRechnung-Steuerung im BetreiberAbrechnungHub (Tab Dokumente) ohne verbotene Symbole", () => {
    const html = renderToStaticMarkup(h(BetreiberAbrechnungHub, {
      demo: true,
      initialTab: "dokumente",
    }));
    for (const erwartung of [
      "Rechnungsnummer (PDF &amp; XRechnung)",
      "PDF &amp; XRechnung erzeugen",
      "PDF-Vorschau",
      "PDF laden",
      "XRechnung laden",
      "Batch-ZIP herunterladen",
    ]) {
      expect(html).toContain(erwartung);
    }
    expect(html).not.toMatch(/[✓✕]/);
  });
});
