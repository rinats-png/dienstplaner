/* ==========================================================================
   WR-05 (W-R10 + W-R11 + W-R12) — Rechnungs-PDF, XRechnung, Versand & Archiv

   Feste Zeitstempel (deterministisch, ohne Systemuhr), 0 externe Pakete,
   0 echter Versand, ausschließlich synthetische Daten in tmpdir().
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { inflateRawSync } from "node:zlib";
import {
  KONFORMITAETS_HINWEIS,
  centZuDezimal,
  xmlEscape,
  istWasserzeichenAktiv,
  rechnungPdfErzeugen,
  xrechnungXmlErzeugen,
} from "../server/lib/abrechnung/rechnung-pdf-erechnung.mjs";
import {
  AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN,
  ARCHIV_AUFBEWAHRUNG_JAHRE,
  RECHNUNG_VERSAND_MAX_VERSUCHE,
  crc32,
  empfaengerAdressePruefen,
  zipDateinameBereinigen,
  zipErstellen,
  rechnungVersenden,
  archivAblegen,
  archivSuchen,
  archivEinzelLaden,
  archivSammelZipErzeugen,
} from "../server/lib/abrechnung/rechnung-versand-archiv.mjs";

const FESTER_ZEITPUNKT = "2026-12-28T06:00:00.000Z";

function musterRechnung(extra = {}) {
  return {
    nummer: "RE-2026-0001",
    art: "rechnung",
    status: "entwurf",
    datum: "2026-12-28",
    faellig: "2027-01-11",
    zeitraum: "Dezember 2026",
    monat: "2026-12",
    mandantId: "mandant-nord",
    vertragId: "v-100",
    mandant: "Objektschutz Nord GmbH",
    anschrift: "Musterstraße 1\n20095 Hamburg",
    steuersatz: 19,
    betreiber: {
      firma: "CENTRIC Dienstplanung",
      anschrift: "Hauptstraße 10, 10115 Berlin",
      ustId: "DE123456789",
      iban: "DE89370400440532013000",
      bic: "COBADEFFXXX",
      glaeubigerId: "DE98ZZZ09999999999",
      bankname: "Musterbank",
      email: "abrechnung@betrieb.example",
    },
    positionen: [
      { text: "Basispaket Dienstplanung (Standard)", menge: "1", einzelCent: 29900, gesamtCent: 29900, steuersatz: 19 },
      { text: "Zusatzstandort Süd & West (a) \\ Spezial", menge: "2", einzelCent: 4950, gesamtCent: 9900, steuersatz: 19 },
    ],
    ...extra,
  };
}

/** Unabhängiger PKZIP-Reader für die Round-Trip-Prüfung (prüft LFH, CDH, EOCD, Inflate und CRC-32). */
function leseZipUndPruefeCrc(zipBytes) {
  const buf = Buffer.from(zipBytes);
  const eocdOff = buf.length - 22;
  expect(buf.readUInt32LE(eocdOff)).toBe(0x06054b50);
  const anzahl = buf.readUInt16LE(eocdOff + 10);
  let cdOff = buf.readUInt32LE(eocdOff + 16);
  const ergebnis = new Map();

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
    const datenStart = localOff + 30 + lNameLen + lExtraLen;
    const payload = buf.subarray(datenStart, datenStart + compLen);
    const raw = methode === 8 ? inflateRawSync(payload) : payload;
    expect(raw.length).toBe(rawLen);
    expect(crc32(raw)).toBe(erwarteteCrc);
    ergebnis.set(name, raw);
  }
  return ergebnis;
}

let wurzel;
let store;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-wr05-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
});

afterAll(async () => {
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

beforeEach(async () => {
  for (const praefix of ["rechvers:", "recharch:", "recharchidx:"]) {
    const { blobs } = await store.list({ prefix: praefix });
    for (const b of blobs) await store.delete(b.key);
  }
});

describe("W-R10: Mehrseitiges PDF & XRechnung 3.0 XML", () => {
  it("erzeugt gültiges mehrseitiges PDF (60 Positionen -> >= 2 Seiten) inkl. Wasserzeichen, xref und Escaping", () => {
    const positionen = Array.from({ length: 60 }, (_, i) => ({
      text: `Leistungsposition #${i + 1} (Objekt \\ Bereich ${i + 1})`,
      menge: "1",
      einzelCent: 1000 + i,
      gesamtCent: 1000 + i,
      steuersatz: i % 2 === 0 ? 19 : 7,
    }));
    const r = rechnungPdfErzeugen(musterRechnung({ positionen }));
    expect(r.seiten).toBeGreaterThanOrEqual(2);
    expect(r.wasserzeichen).toBe(true);
    expect(r.wasserzeichenText).toBe("ENTWURF / TESTRECHNUNG");
    expect(r.konformitaetsHinweis).toBe(KONFORMITAETS_HINWEIS);
    expect(r.sha256).toMatch(/^[0-9a-f]{64}$/);

    const text = Buffer.from(r.pdf).toString("latin1");
    expect(text.startsWith("%PDF-1.4\n")).toBe(true);
    expect(text.endsWith("%%EOF")).toBe(true);
    expect(text).toContain(`/Count ${r.seiten}`);
    expect(text).toContain("ENTWURF / TESTRECHNUNG");
    expect(text).toContain(`Seite 1 / ${r.seiten}`);
    expect(text).toContain(`Seite ${r.seiten} / ${r.seiten}`);
    // Klammern & Backslash müssen im PDF-Stream escaped sein
    expect(text).toContain("\\(Objekt \\\\ Bereich 1\\)");

    // Grobprüfung der startxref-Position
    const startxref = Number(/startxref\n(\d+)\n%%EOF$/.exec(text)?.[1]);
    expect(text.slice(startxref, startxref + 5)).toBe("xref\n");
  });

  it("lässt Wasserzeichen nur bei explizitem istTestrechnung=false UND modus=produktiv weg", () => {
    expect(istWasserzeichenAktiv({ istTestrechnung: false }, { modus: "test" })).toBe(true);
    expect(istWasserzeichenAktiv({ istTestrechnung: true }, { modus: "produktiv" })).toBe(true);
    expect(istWasserzeichenAktiv({}, { modus: "produktiv" })).toBe(true);
    expect(istWasserzeichenAktiv({ istTestrechnung: false }, { modus: "produktiv" })).toBe(false);

    const prod = rechnungPdfErzeugen(musterRechnung({ istTestrechnung: false, status: "offen" }), { modus: "produktiv" });
    expect(prod.wasserzeichen).toBe(false);
    expect(prod.wasserzeichenText).toBeNull();
    expect(Buffer.from(prod.pdf).toString("latin1")).not.toContain("TESTRECHNUNG");

    const storno = rechnungPdfErzeugen(musterRechnung({ art: "storno", bezug: "RE-2026-0000" }));
    expect(Buffer.from(storno.pdf).toString("latin1")).toContain("GUTSCHRIFT / STORNO");
  });

  it("formatiert BigInt-Cents exakt (inkl. > MAX_SAFE_INTEGER) und erzeugt XRechnung-XML mit strengem Escaping ohne Zertifizierungsbehauptung", () => {
    expect(centZuDezimal(0n)).toBe("0.00");
    expect(centZuDezimal(5)).toBe("0.05");
    expect(centZuDezimal(-12345n)).toBe("-123.45");
    expect(centZuDezimal(900719925474099312n)).toBe("9007199254740993.12");
    expect(() => centZuDezimal(1.5)).toThrow();
    expect(xmlEscape(`a<b&c>d"e'f\u0007`)).toBe("a&lt;b&amp;c&gt;d&quot;e&#39;f");

    const r = xrechnungXmlErzeugen(musterRechnung({
      mandant: `Nord <Test> & "Co" 'GmbH'\u0001`,
      rabattCent: 1000,
      positionen: [
        { text: "Tarif A <Basis>", menge: "1", einzelCent: 10, gesamtCent: 10, steuersatz: 19 },
        { text: "Tarif B & C", menge: "1", einzelCent: 20, gesamtCent: 20, steuersatz: 19 },
        { text: "Paket C", menge: "1", einzelCent: 1000, gesamtCent: 1000, steuersatz: 19 },
      ],
    }));

    expect(r.profil).toBe("XRechnung-3.0-UBL");
    expect(r.aufbewahrungJahre).toBe(ARCHIV_AUFBEWAHRUNG_JAHRE);
    expect(r.konformitaetsHinweis).toBe(KONFORMITAETS_HINWEIS);
    expect(r.konformitaetsHinweis).toContain("keine externe Zertifizierungs-/Validierungsbehauptung");
    // 10 + 20 + 1000 = 1030 Cent - 1000 Rabatt = 30 Cent netto (0.30 exakt, 0 Float-Drift)
    expect(r.summen.zeilenSumme).toBe("10.30");
    expect(r.summen.rabatt).toBe("10.00");
    expect(r.summen.netto).toBe("0.30");
    expect(r.summen.steuer).toBe("0.06");
    expect(r.summen.brutto).toBe("0.36");
    expect(r.xml).toContain("xrechnung_3.0");
    expect(r.xml).toContain("Nord &lt;Test&gt; &amp; &quot;Co&quot; &#39;GmbH&#39;");
    expect(r.xml).toContain("Tarif A &lt;Basis&gt;");
    expect(r.xml).toContain("<cbc:AllowanceTotalAmount currencyID=\"EUR\">10.00</cbc:AllowanceTotalAmount>");
    expect(r.xml).toContain("ENTWURF / TESTRECHNUNG");
    expect(r.xml).not.toContain("\u0001");
    expect(r.ustg14).toHaveProperty("ok");

    const stornoXml = xrechnungXmlErzeugen(musterRechnung({ art: "storno", bezug: "RE-2026-0001" }));
    expect(stornoXml.xml).toContain("<CreditNote ");
    expect(stornoXml.xml).toContain("<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>");
    expect(stornoXml.xml).toContain("<cbc:ID>RE-2026-0001</cbc:ID>");
  });
});

describe("W-R11: Automatisierter Rechnungsversand (fail-closed, Idempotenz, Retry)", () => {
  it("sperrt Standard-Versand strikt solange AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN=false", async () => {
    expect(AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN).toBe(false);
    const { pdf } = rechnungPdfErzeugen(musterRechnung());
    let aufrufe = 0;
    const mockSenden = async () => { aufrufe += 1; return { ok: true }; };
    const r = await rechnungVersenden(store, {
      mandantId: "mandant-nord",
      empfaenger: "buchhaltung@kunde.example",
      rechnungNummer: "RE-2026-0001",
      betreff: "Ihre Rechnung RE-2026-0001",
      pdf,
      zeit: FESTER_ZEITPUNKT,
    }, {
      sendeMail: mockSenden,
      env: { RESEND_API_KEY: "nur-test", CENTRIC_ABSENDER: "CENTRIC <noreply@betrieb.example>" },
    });
    expect(r).toMatchObject({ ok: false, code: "VERSAND_GESPERRT", liveFreigegeben: false });
    expect(aufrufe).toBe(0);
  });

  it("weist Header-Injection im Empfänger und Betreff ab", async () => {
    const { pdf } = rechnungPdfErzeugen(musterRechnung());
    for (const bad of ["a@b.example\r\nBcc: evil@x.example", "a@b.example,c@d.example", "a@b.example\0", "Name <a@b.example>"]) {
      expect(empfaengerAdressePruefen(bad).ok, bad).toBe(false);
      const r = await rechnungVersenden(store, {
        mandantId: "mandant-nord",
        empfaenger: bad,
        rechnungNummer: "RE-2026-0001",
        betreff: "Test",
        pdf,
      }, { testTransport: true, sendeMail: async () => ({ ok: true }) });
      expect(r.ok).toBe(false);
    }
    const rBetreff = await rechnungVersenden(store, {
      mandantId: "mandant-nord",
      empfaenger: "buchhaltung@kunde.example",
      rechnungNummer: "RE-2026-0001",
      betreff: "Rechnung\r\nBcc: evil@x.example",
      pdf,
    }, { testTransport: true, sendeMail: async () => ({ ok: true }) });
    expect(rBetreff).toMatchObject({ ok: false, code: "BETREFF_UNGUELTIG" });
  });

  it("blockiert Doppelversand per Idempotenzschlüssel und begrenzt Retries deterministisch", async () => {
    const { pdf } = rechnungPdfErzeugen(musterRechnung());
    const { xml } = xrechnungXmlErzeugen(musterRechnung());
    const empfangen = [];

    // 1. Fall: Retry-Zähler bis VERSUCHE_ERSCHOEPFT (3 Versuche max)
    const failing = async (msg) => { empfangen.push(msg); return { ok: false, klasse: "temporaer" }; };
    for (let i = 1; i <= RECHNUNG_VERSAND_MAX_VERSUCHE; i += 1) {
      const r = await rechnungVersenden(store, {
        mandantId: "mandant-nord",
        empfaenger: "buchhaltung@kunde.example",
        rechnungNummer: "RE-FAIL-1",
        betreff: "Rechnung RE-FAIL-1",
        pdf,
        xml,
        zeit: FESTER_ZEITPUNKT,
      }, { testTransport: true, sendeMail: failing });
      expect(r).toMatchObject({ ok: false, code: "VERSAND_FEHLGESCHLAGEN", versuche: i });
    }
    const rStop = await rechnungVersenden(store, {
      mandantId: "mandant-nord",
      empfaenger: "buchhaltung@kunde.example",
      rechnungNummer: "RE-FAIL-1",
      betreff: "Rechnung RE-FAIL-1",
      pdf,
      xml,
      zeit: FESTER_ZEITPUNKT,
    }, { testTransport: true, sendeMail: failing });
    expect(rStop).toMatchObject({ ok: false, code: "VERSUCHE_ERSCHOEPFT", versuche: RECHNUNG_VERSAND_MAX_VERSUCHE });
    expect(empfangen).toHaveLength(RECHNUNG_VERSAND_MAX_VERSUCHE);

    // 2. Fall: Erfolg beim 1. Versuch inkl. PDF+XML-Anhang, danach Doppelversand gesperrt
    const okMails = [];
    const sendOk = async (msg) => { okMails.push(msg); return { ok: true, id: "mock-1" }; };
    const rOk = await rechnungVersenden(store, {
      mandantId: "mandant-nord",
      empfaenger: "buchhaltung@kunde.example",
      rechnungNummer: "RE-OK-1",
      betreff: "Rechnung RE-OK-1",
      pdf,
      xml,
      zeit: FESTER_ZEITPUNKT,
    }, { testTransport: true, sendeMail: sendOk });
    expect(rOk).toMatchObject({ ok: true, status: "gesendet", versuche: 1 });
    expect(okMails[0].anhaenge.map((a) => a.contentType)).toEqual(["application/pdf", "application/xml"]);

    const rDup = await rechnungVersenden(store, {
      mandantId: "mandant-nord",
      empfaenger: "buchhaltung@kunde.example",
      rechnungNummer: "RE-OK-1",
      betreff: "Rechnung RE-OK-1",
      pdf,
      xml,
      zeit: FESTER_ZEITPUNKT,
    }, { testTransport: true, sendeMail: sendOk });
    expect(rDup).toMatchObject({ ok: false, code: "DOPPELVERSAND_BLOCKIERT", bereitsGesendet: true });
    expect(okMails).toHaveLength(1);
  });
});

describe("W-R12: Dauerhaftes Archiv, Versionierung, Manipulationsschutz & ZIP-Export", () => {
  it("versioniert unveränderlich (v1, v2), filtert mandantengebunden und erkennt Manipulationen per SHA-256", async () => {
    const dok1 = rechnungPdfErzeugen(musterRechnung({ nummer: "RE-2026-0001" }));
    const xml1 = xrechnungXmlErzeugen(musterRechnung({ nummer: "RE-2026-0001" }));
    const dok2 = rechnungPdfErzeugen(musterRechnung({ nummer: "RE-2026-0001", status: "offen" }));
    const dokB = rechnungPdfErzeugen(musterRechnung({ nummer: "RE-2026-0099", mandantId: "mandant-sued" }));

    const a1 = await archivAblegen(store, {
      mandantId: "mandant-nord",
      vertragId: "v-100",
      jahr: "2026",
      monat: "12",
      rechnungNummer: "RE-2026-0001",
      pdf: dok1.pdf,
      xml: xml1.xml,
      zeit: FESTER_ZEITPUNKT,
    });
    const a2 = await archivAblegen(store, {
      mandantId: "mandant-nord",
      vertragId: "v-100",
      jahr: "2026",
      monat: "12",
      rechnungNummer: "RE-2026-0001",
      pdf: dok2.pdf,
      xml: xml1.xml,
      zeit: FESTER_ZEITPUNKT,
    });
    await archivAblegen(store, {
      mandantId: "mandant-sued",
      vertragId: "v-200",
      jahr: "2026",
      monat: "12",
      rechnungNummer: "RE-2026-0099",
      pdf: dokB.pdf,
      zeit: FESTER_ZEITPUNKT,
    });

    expect(a1.ok && a2.ok).toBe(true);
    expect(a1.eintrag.version).toBe(1);
    expect(a2.eintrag.version).toBe(2);
    expect(a1.eintrag.aufbewahrungBis).toBe("2034-12-31");

    // Mandantentrennung & Filterung
    expect(await archivSuchen(store, { mandantId: "mandant-nord" })).toHaveLength(2);
    expect(await archivSuchen(store, { mandantId: "mandant-nord", nurAktuellste: true })).toHaveLength(1);
    expect((await archivSuchen(store, { mandantId: "mandant-nord", nurAktuellste: true }))[0].version).toBe(2);
    expect(await archivSuchen(store, { mandantId: "mandant-nord", vertragId: "v-200" })).toHaveLength(0);
    expect(await archivEinzelLaden(store, { mandantId: "mandant-sued", archId: a1.eintrag.archId }))
      .toMatchObject({ ok: false, code: "MANDANT_ABWEICHUNG" });

    // v1 bleibt unverändert ladbar
    const l1 = await archivEinzelLaden(store, { mandantId: "mandant-nord", archId: a1.eintrag.archId });
    expect(l1.ok).toBe(true);
    expect(Buffer.from(l1.pdf).equals(Buffer.from(dok1.pdf))).toBe(true);
    expect(l1.xml).toBe(xml1.xml);

    // ZIP-Sammeldownload Round-Trip mit unabhängigem CRC-32-Reader
    const zipErg = await archivSammelZipErzeugen(store, { mandantId: "mandant-nord", jahr: "2026", monat: "12" });
    expect(zipErg.ok).toBe(true);
    expect(zipErg.anzahlDokumente).toBe(2);
    expect(zipErg.anzahlDateien).toBe(5); // 2x PDF + 2x XML + manifest.json
    const extrahiert = leseZipUndPruefeCrc(zipErg.zip);
    expect(extrahiert.get("2026/12/v-100_RE-2026-0001_v1.pdf").equals(Buffer.from(dok1.pdf))).toBe(true);
    expect(extrahiert.get("2026/12/v-100_RE-2026-0001_v1.xml").toString("utf8")).toBe(xml1.xml);
    expect(extrahiert.get("2026/12/v-100_RE-2026-0001_v2.pdf").equals(Buffer.from(dok2.pdf))).toBe(true);
    expect(JSON.parse(extrahiert.get("manifest.json").toString("utf8")).anzahl).toBe(2);

    // Manipulation erkennen (PDF-Bytes im Store geändert -> fail-closed bei Einzelabruf & ZIP)
    const manipuliert = await store.get(a1.eintrag.archId, { type: "json" });
    await store.setJSON(a1.eintrag.archId, { ...manipuliert, pdfBase64: Buffer.from("MANIPULIERT").toString("base64") });
    expect(await archivEinzelLaden(store, { mandantId: "mandant-nord", archId: a1.eintrag.archId }))
      .toMatchObject({ ok: false, code: "PRUEFSUMME_ABWEICHUNG" });
    expect(await archivSammelZipErzeugen(store, { mandantId: "mandant-nord", jahr: "2026" }))
      .toMatchObject({ ok: false, code: "PRUEFSUMME_ABWEICHUNG" });
  });

  it("blockiert Zip-Slip-Pfade in zipDateinameBereinigen und zipErstellen", () => {
    for (const boese of ["../evil.pdf", "2026/../../evil.pdf", "..\\evil.pdf", "/etc/passwd", "C:\\temp\\a.pdf", "a\0b.pdf", "."]) {
      expect(() => zipDateinameBereinigen(boese), boese).toThrow(/ZIP_PFAD_UNGUELTIG/);
      expect(() => zipErstellen([{ name: boese, daten: "x" }]), boese).toThrow(/ZIP_PFAD_UNGUELTIG/);
    }
    expect(() => zipErstellen([
      { name: "2026/12/a.pdf", daten: "1" },
      { name: "2026/12/a.pdf", daten: "2" },
    ])).toThrow(/ZIP_DUPLIKAT/);
  });
});
