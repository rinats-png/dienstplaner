/* ==========================================================================
   W32-T3 — Track-B Audit & Härtung: W-R10 (XRechnung 3.0 UBL),
   W-R16 (Mahn-Monotonie & BigInt-Kantenfälle), B-04 (19 % Regelbesteuerung,
   kein § 19 UStG, Marktstart 01.02.2027) & 13/13 geschlossene Live-Sperren.

   Rein lokal, keine Netzaufrufe, keine externen Validierungsdienste,
   ausschließlich synthetische Testdaten (keine echten IDs/IBANs/Steuerdaten).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  xrechnungXmlErzeugen,
  rechnungPdfErzeugen,
  XRechnungValidierungsFehler,
  KONFORMITAETS_HINWEIS,
} from "../server/lib/abrechnung/rechnung-pdf-erechnung.mjs";
import {
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN as RECHNUNG_LIVE_LOCK,
  rechnungErstellen,
} from "../server/lib/abrechnung/rechnung-erstellung.mjs";
import {
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN as PLANER_LIVE_LOCK,
} from "../server/lib/abrechnung/rechnungslauf-planer.mjs";
import {
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN as MODELL_LAUF_LOCK,
  AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN as MODELL_VERSAND_LOCK,
  AUTO_MAHNUNG_LIVE_FREIGEGEBEN as MODELL_MAHN_LOCK,
} from "../server/lib/abrechnung/abrechnung-modell.mjs";
import {
  AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN as VERSAND_LIVE_LOCK,
} from "../server/lib/abrechnung/rechnung-versand-archiv.mjs";
import {
  AUTO_MAHNUNG_LIVE_FREIGEGEBEN as MAHN_LIVE_LOCK,
  STANDARD_MAHNSTUFEN,
  zustandErstellen,
  zahlungVerbuchen,
  ruecklastschriftVerbuchen,
  gutschriftErstellen,
  teilkorrekturErstellen,
  stornoErstellen,
  rechnungSaldoBerechnen,
  offenePostenBerechnen,
  mahnungAusloesen,
  tageZwischen,
  tageAddieren,
  istIsoDatum,
} from "../server/lib/abrechnung/korrektur-mahnwesen.mjs";
import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
} from "../server/lib/zahlungsadapter.mjs";
import {
  SEPA_LIVE_FREIGEGEBEN,
  SEPA_BUCHUNG_AKTIV,
  SEPA_AUTO_EINZUG_ERLAUBT,
} from "../server/lib/sepa-mandat.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { SELBSTSTART_BUCHT_PAKET } from "../server/lib/paketstand.mjs";
import { LOESCHUNG_DURCH_VERTRAGSENDE } from "../server/lib/vertragsstatus.mjs";
import { BANK_HARTE_SPERREN } from "../server/lib/bank/bank-konfig.mjs";
import { BETREIBER_STAMMDATEN_LEER } from "../server/lib/betreiberstammdaten.mjs";
import { ustg14PflichtfelderPruefen } from "../server/lib/rechnungsausgang.mjs";
import {
  testrechnungSummenBerechnen,
  testrechnungHtmlErzeugen,
} from "../server/lib/testrechnung-html.mjs";

const SYNTH_IBAN_SELLER = "DE89370400440532013000"; // öffentlicher ISO-13616-Prüfwert
const SYNTH_IBAN_BUYER = "DE02120300000000202051";  // öffentlicher ISO-13616-Prüfwert
const SYNTH_GID = "DE98ZZZ09999999999";             // öffentlicher Bundesbank-Prüfwert

function basisBetreiber(overrides = {}) {
  return {
    firma: "CENTRIC Synthetik Testbetrieb",
    strasse: "Teststraße 1",
    plz: "28195",
    ort: "Bremen",
    land: "DE",
    email: "abrechnung@example.invalid",
    kontaktName: "Buchhaltung Test",
    telefon: "+49 421 000000",
    ustId: "DE123456789",
    ustIdBestaetigt: true,
    steuernummer: "30/123/45678",
    steuernummerBestaetigt: true,
    iban: SYNTH_IBAN_SELLER,
    bic: "COBADEFFXXX",
    glaeubigerId: SYNTH_GID,
    kleinunternehmer: false,
    ...overrides,
  };
}

function basisRechnung(overrides = {}) {
  return {
    nummer: "TEST-2027-000101",
    datum: "2027-02-01",
    faellig: "2027-02-15",
    zeitraum: "2027-02-01 bis 2027-02-28",
    monat: "2027-02",
    mandant: "Klinik Synthetik Nord",
    mandantId: "m-w32-t3",
    vertragId: "vt-w32-t3",
    empfaengerEmail: "rechnung@example.invalid",
    strasse: "Klinikweg 2",
    plz: "20095",
    ort: "Hamburg",
    land: "DE",
    istTestrechnung: false,
    status: "offen",
    positionen: [{ text: "Tarif Business Februar 2027", menge: "1", einzelCent: 15900, steuersatz: 19 }],
    ...overrides,
    betreiber: basisBetreiber(overrides.betreiber),
  };
}

/** Minimaler lokaler XML-1.0-Struktur- und R008-/UBL-CR-015-Prüfer ohne Fremdbibliotheken. */
function findeXmlVerstoesse(xml) {
  const fehler = [];
  if (!xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')) fehler.push("PROLOG");
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) fehler.push("DTD_VERBOTEN");
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFE\uFFFF]/.test(xml)) fehler.push("XML10_STEUERZEICHEN");
  if (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(xml)) fehler.push("SURROGAT_UNGEPAART");
  if (/<cac:InvoicePeriod>[\s\S]*?<cbc:Description>/.test(xml)) fehler.push("UBL-CR-015");

  const reTag = /<\/?([A-Za-z0-9:_-]+)((?:\s+[A-Za-z0-9:_-]+="[^"]*")*)\s*(\/?)>/g;
  const ohneProlog = xml.replace(/^<\?xml[^>]*\?>/, "");
  const stack = [];
  let letzterIndex = 0;
  let m;
  while ((m = reTag.exec(ohneProlog)) !== null) {
    const zwischen = ohneProlog.slice(letzterIndex, m.index);
    const istSchliess = m[0].startsWith("</");
    const tag = m[1];
    const attrs = m[2] || "";
    const selbst = m[3] === "/";
    if (attrs) {
      for (const am of attrs.matchAll(/\s+([A-Za-z0-9:_-]+)="([^"]*)"/g)) {
        if (am[2].trim() === "") fehler.push(`R008_ATTR:${tag}@${am[1]}`);
      }
    }
    if (istSchliess) {
      const oben = stack.pop();
      if (!oben || oben.tag !== tag) {
        fehler.push(`TAG_MISMATCH:${tag}`);
      } else if (!oben.hatKind && zwischen.trim() === "") {
        fehler.push(`R008_EMPTY:${tag}`);
      }
    } else if (!selbst) {
      if (stack.length > 0) stack[stack.length - 1].hatKind = true;
      stack.push({ tag, hatKind: false });
    } else {
      fehler.push(`R008_SELF:${tag}`);
    }
    letzterIndex = reTag.lastIndex;
  }
  if (stack.length !== 0) fehler.push(`UNCLOSED:${stack.map((x) => x.tag).join(",")}`);
  return fehler;
}

function erstelleMemStore() {
  const daten = new Map();
  return {
    async get(key) {
      return daten.has(key) ? structuredClone(daten.get(key)) : null;
    },
    async setJSON(key, wert) {
      daten.set(key, structuredClone(wert));
    },
    async setJSONWennNeu(key, wert) {
      if (daten.has(key)) return false;
      daten.set(key, structuredClone(wert));
      return true;
    },
    async delete(key) {
      daten.delete(key);
    },
  };
}

describe("W32-T3 / W-R10: XRechnung 3.0 UBL Strictness, BR-DE-30/31, BR-CO-25, R008 & UBL-CR-015", () => {
  it("erzeugt konformes Invoice-380 und CreditNote-381 für B-04 (19 % USt, 01.02.2027) ohne R008 oder UBL-CR-015", () => {
    const inv = xrechnungXmlErzeugen(basisRechnung(), { strict: true });
    expect(inv.en16931.ok).toBe(true);
    expect(inv.konformitaetsHinweis).toBe(KONFORMITAETS_HINWEIS);
    expect(inv.summen).toEqual({
      zeilenSumme: "159.00",
      rabatt: "0.00",
      netto: "159.00",
      steuer: "30.21",
      brutto: "189.21",
    });
    expect(inv.xml).toContain("<cbc:ID>S</cbc:ID>");
    expect(inv.xml).toContain("<cbc:Percent>19.00</cbc:Percent>");
    expect(inv.xml).toContain("<cbc:DueDate>2027-02-15</cbc:DueDate>");
    expect(inv.xml).not.toContain("§ 19");
    expect(inv.xml).not.toContain("Kleinunternehmer");
    expect(inv.xml).not.toContain("<cbc:ID>E</cbc:ID>");
    expect(findeXmlVerstoesse(inv.xml)).toEqual([]);

    const cn = xrechnungXmlErzeugen(basisRechnung({
      art: "storno",
      bezug: "TEST-2027-000100",
      faellig: "",
      positionen: [{ text: "Storno Tarif Business Februar 2027", menge: "1", einzelCent: -15900, steuersatz: 19 }],
    }), { strict: true });
    expect(cn.xml).toContain("<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>");
    expect(cn.xml).not.toContain("<cbc:DueDate>");
    expect(cn.xml).not.toContain("§ 19");
    expect(findeXmlVerstoesse(cn.xml)).toEqual([]);
  });

  it("erzwingt BR-DE-30/31 bei SEPA-Lastschrift (59) und BT-1/BR-2, BT-9/BR-CO-25, BT-10, BR-23 & R008", () => {
    // BR-DE-30 & BR-DE-31 fehlend -> strict wirft
    expect(() => xrechnungXmlErzeugen(basisRechnung({
      mandatsRef: "MREF-W32-01",
      schuldnerIban: "",
      betreiber: { glaeubigerId: "" },
    }), { strict: true })).toThrow(XRechnungValidierungsFehler);

    let errMandat = null;
    try {
      xrechnungXmlErzeugen(basisRechnung({
        mandatsRef: "MREF-W32-01",
        schuldnerIban: "",
        betreiber: { glaeubigerId: "" },
      }), { strict: true });
    } catch (e) {
      errMandat = e;
    }
    expect(errMandat.fehlend).toEqual(expect.arrayContaining([
      expect.stringContaining("BR-DE-30"),
      expect.stringContaining("BR-DE-31"),
    ]));

    // BR-DE-30/31 komplett -> valid, kein PayeeFinancialAccount (BR-DE-25-b)
    const sepaOk = xrechnungXmlErzeugen(basisRechnung({
      mandatsRef: "MREF-W32-01",
      schuldnerIban: SYNTH_IBAN_BUYER,
    }), { strict: true });
    expect(sepaOk.xml).toContain("<cbc:PaymentMeansCode>59</cbc:PaymentMeansCode>");
    expect(sepaOk.xml).not.toContain("<cac:PayeeFinancialAccount>");
    expect(findeXmlVerstoesse(sepaOk.xml)).toEqual([]);

    // BT-1 / BR-2 auf Kleinbetragsrechnung (<= 250 EUR) darf weder leer noch Whitespace sein
    for (const badNr of ["", "   "]) {
      let err = null;
      try {
        xrechnungXmlErzeugen(basisRechnung({
          nummer: badNr,
          positionen: [{ text: "Kleinposition", menge: "1", einzelCent: 1000, steuersatz: 19 }],
        }), { strict: true });
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(XRechnungValidierungsFehler);
      expect(err.fehlend).toEqual(expect.arrayContaining([expect.stringContaining("BT-1 / BR-2")]));
    }

    // BT-9 / BR-CO-25: fehlendes, ungültiges oder steuerzeichenhaltiges faellig bei Invoice 380 > 0
    for (const [badFaellig, muster] of [
      ["", "BR-CO-25"],
      ["2027-02-29", "BT-9"],
      ["2027-02-15\u0007", "BT-9"],
    ]) {
      let err = null;
      try {
        xrechnungXmlErzeugen(basisRechnung({ faellig: badFaellig }), { strict: true });
      } catch (e) {
        err = e;
      }
      expect(err, String(badFaellig)).toBeInstanceOf(XRechnungValidierungsFehler);
      expect(err.fehlend).toEqual(expect.arrayContaining([expect.stringContaining(muster)]));
    }

    // Whitespace-BuyerReference (BT-10), Whitespace-mandant (BT-44 Fallback) & Whitespace-einheitCode (BR-23) dürfen kein R008 erzeugen
    const wsSafe = xrechnungXmlErzeugen(basisRechnung({
      vertragId: "   ",
      mandantId: "   ",
      mandant: "   ",
      empfaengerName: "Fallback Klinik GmbH",
      positionen: [{ text: "Position", menge: "1", einheitCode: "   ", einzelCent: 10000, steuersatz: 19 }],
    }), { strict: true });
    expect(wsSafe.xml).toContain("<cbc:BuyerReference>OHNE-REFERENZ</cbc:BuyerReference>");
    expect(wsSafe.xml).toContain("<cbc:RegistrationName>Fallback Klinik GmbH</cbc:RegistrationName>");
    expect(wsSafe.xml).toContain('<cbc:InvoicedQuantity unitCode="C62">1</cbc:InvoicedQuantity>');
    expect(findeXmlVerstoesse(wsSafe.xml)).toEqual([]);

    // Entwurfsmodus bei fehlenden Kernfeldern & Whitespace-Bezug darf keine leeren Leaf-Tags (R008) emittieren
    const entwurf = xrechnungXmlErzeugen(basisRechnung({
      istTestrechnung: true,
      art: "storno",
      nummer: "   ",
      datum: "",
      faellig: "2027-02-29",
      bezug: "   ",
      mandant: "",
      empfaengerName: "",
      betreiber: { firma: "   " },
      positionen: [],
    }));
    expect(entwurf.en16931.ok).toBe(false);
    expect(entwurf.xml).not.toContain("<cac:BillingReference>");
    expect(entwurf.xml).not.toContain("<cbc:DueDate>");
    expect(findeXmlVerstoesse(entwurf.xml)).toEqual([]);
  });
});

describe("W32-T3 / W-R16: Mahn-Monotonie, Teilzahlungen, Rückbuchungen, Stichtage & BigInt-Rundung", () => {
  it("erzwingt strikte Mahn-Monotonie (kein Rückschritt 3 -> 2/1/0) und respektiert Stichtag/Schaltjahr/DST", () => {
    expect(istIsoDatum("2028-02-29")).toBe(true);
    expect(istIsoDatum("2027-02-29")).toBe(false);
    expect(tageZwischen("2028-02-28", "2028-03-01")).toBe(2);
    expect(tageZwischen("2027-03-27", "2027-03-29")).toBe(2); // Sommerzeit-Umstellung DE
    expect(tageAddieren("2027-02-01", 14)).toBe("2027-02-15");

    const basis = zustandErstellen({
      rechnungen: [{
        id: "r-mono",
        mandantId: "m-mono",
        rechnungsNummer: "RE-MONO-1",
        ausgestelltAm: "2027-02-01",
        faelligAm: "2027-02-15",
        nettoCent: 10000,
        steuerCent: 1900,
        ustSatz: 19,
        bruttoCent: 11900,
      }],
      mahnverlauf: [
        { id: "mv-3", rechnungId: "r-mono", mandantId: "m-mono", stufe: 3, schluessel: "lesen_export_hinweis", datum: "2027-03-01", mahngebuehrCent: 0 },
      ],
    });
    const opNach3 = offenePostenBerechnen(basis, { stichtag: "2027-03-10" });
    expect(opNach3.posten[0].naechsteMahnstufe).toBeNull();
    expect(opNach3.autoMahnungLiveFreigegeben).toBe(false);

    const nach1 = {
      ...basis,
      mahnverlauf: [
        { id: "mv-1", rechnungId: "r-mono", mandantId: "m-mono", stufe: 1, schluessel: "erinnerung_1", datum: "2027-02-18", mahngebuehrCent: 0 },
      ],
    };
    expect(offenePostenBerechnen(nach1, { stichtag: "2027-02-25" }).posten[0].naechsteMahnstufe.stufe).toBe(2);
    expect(offenePostenBerechnen(nach1, { stichtag: "2027-03-05" }).posten[0].naechsteMahnstufe.stufe).toBe(3);

    // Unsortierte benutzerdefinierte Stufen mit gleichem tagNachFaelligkeit wählen höchste Stufe monoton
    const opTie = offenePostenBerechnen({ ...basis, mahnverlauf: [] }, {
      stichtag: "2027-02-20",
      stufen: [
        { stufe: 2, schluessel: "s2", tagNachFaelligkeit: 3, mahngebuehrCent: 0 },
        { stufe: 1, schluessel: "s1", tagNachFaelligkeit: 3, mahngebuehrCent: 0 },
      ],
    });
    expect(opTie.posten[0].naechsteMahnstufe.stufe).toBe(2);
    expect(STANDARD_MAHNSTUFEN.every((s) => s.mahngebuehrCent === 0)).toBe(true);

    // Live-Auslösung bleibt fail-closed
    expect(mahnungAusloesen(nach1, {
      rechnungId: "r-mono",
      stichtag: "2027-03-05",
      stufe: 0,
      urheber: "ops",
      liveFreigegeben: true,
    })).toMatchObject({ ok: false, code: "AUTO_MAHNUNG_GESPERRT" });
  });

  it("weist MAHNSTUFE_RUECKSCHRITT direkt ab (isolierte In-Memory-Prüfung ohne Lock-Änderung im Repo)", async () => {
    expect(MAHN_LIVE_LOCK).toBe(false);
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const modulPfad = path.resolve(dir, "../server/lib/abrechnung/korrektur-mahnwesen.mjs");
    const adapterUrl = pathToFileURL(path.resolve(dir, "../server/lib/zahlungsadapter.mjs")).href;
    const quelle = readFileSync(modulPfad, "utf8");
    const gepatcht = quelle
      .replace("../zahlungsadapter.mjs", adapterUrl)
      .replace("export const AUTO_MAHNUNG_LIVE_FREIGEGEBEN = false;", "export const AUTO_MAHNUNG_LIVE_FREIGEGEBEN = true;");
    expect(gepatcht).not.toBe(quelle);
    const mod = await import(`data:text/javascript;base64,${Buffer.from(gepatcht, "utf8").toString("base64")}`);
    const z = mod.zustandErstellen({
      rechnungen: [{
        id: "r-rueck",
        mandantId: "m-rueck",
        rechnungsNummer: "RE-RUECK-1",
        ausgestelltAm: "2027-02-01",
        faelligAm: "2027-02-15",
        nettoCent: 10000,
        steuerCent: 1900,
        ustSatz: 19,
        bruttoCent: 11900,
      }],
      mahnverlauf: [
        { id: "mv-2", rechnungId: "r-rueck", mandantId: "m-rueck", stufe: 2, schluessel: "erinnerung_2", datum: "2027-02-22", mahngebuehrCent: 0 },
      ],
    });
    expect(mod.mahnungAusloesen(z, {
      rechnungId: "r-rueck",
      stichtag: "2027-03-05",
      stufe: 2,
      urheber: "ops",
      liveFreigegeben: true,
    })).toMatchObject({ ok: false, code: "MAHNSTUFE_BEREITS_AUSGELOEST" });
    expect(mod.mahnungAusloesen(z, {
      rechnungId: "r-rueck",
      stichtag: "2027-03-05",
      stufe: 1,
      urheber: "ops",
      liveFreigegeben: true,
    })).toMatchObject({ ok: false, code: "MAHNSTUFE_RUECKSCHRITT" });
    expect(MAHN_LIVE_LOCK).toBe(false);
  });

  it("behandelt Teilzahlungen, Überzahlung, Teilerstattung, Vollerstattung, Rücklastschrift mit Gebühr & BigInt-Rundung exakt", () => {
    let z = zustandErstellen({
      rechnungen: [{
        id: "r-edge",
        mandantId: "m-edge",
        rechnungsNummer: "RE-EDGE-1",
        ausgestelltAm: "2027-02-01",
        faelligAm: "2027-02-15",
        nettoCent: 10000,
        steuerCent: 1900,
        ustSatz: 19,
        bruttoCent: 11900,
      }, {
        id: "r-big",
        mandantId: "m-edge",
        rechnungsNummer: "RE-BIG-1",
        ausgestelltAm: "2027-02-01",
        faelligAm: "2027-02-15",
        nettoCent: 1_000_000_000_000,
        bruttoCent: 1_190_000_000_000,
        ustSatz: 19,
      }],
    });

    // Teilzahlung 1 + Duplikatschutz
    const p1 = zahlungVerbuchen(z, {
      ereignisId: "pay-1",
      rechnungId: "r-edge",
      betragCent: 5000,
      datum: "2027-02-10",
      referenz: "REF-1",
      urheber: "ops",
    });
    expect(p1.ok).toBe(true);
    expect(p1.saldo).toMatchObject({ status: "teilbezahlt", offenerSaldoCent: 6900 });
    expect(zahlungVerbuchen(p1.zustand, {
      ereignisId: "pay-1",
      rechnungId: "r-edge",
      betragCent: 5000,
      datum: "2027-02-10",
      referenz: "REF-1",
      urheber: "ops",
    })).toMatchObject({ ok: false, code: "DUPLIKAT_EREIGNIS" });
    z = p1.zustand;

    // Restzahlung -> bezahlt
    z = zahlungVerbuchen(z, {
      ereignisId: "pay-2",
      rechnungId: "r-edge",
      betragCent: 6900,
      datum: "2027-02-12",
      referenz: "REF-2",
      urheber: "ops",
    }).zustand;
    expect(rechnungSaldoBerechnen(z, "r-edge", { stichtag: "2027-02-20" })).toMatchObject({
      status: "bezahlt",
      offenerSaldoCent: 0,
      tageUeberfaellig: 0,
    });

    // Rücklastschrift + 500 Cent Bankgebühr -> Mahnstopp aktiv, offenerSaldo = 6900 + 500
    const rl = ruecklastschriftVerbuchen(z, {
      ereignisId: "rl-1",
      rechnungId: "r-edge",
      betragCent: 6900,
      gebuehrenCent: 500,
      rsnCd: "AM04",
      datum: "2027-02-16",
      referenz: "RL-REF",
      urheber: "bank",
    });
    expect(rl.ok).toBe(true);
    expect(rl.mahnstoppGesetzt).toBe(true);
    expect(rl.saldo).toMatchObject({ status: "ruecklastschrift", offenerSaldoCent: 7400, gebuehrenCent: 500 });
    expect(offenePostenBerechnen(rl.zustand, { stichtag: "2027-03-01" }).posten.find((p) => p.rechnungId === "r-edge"))
      .toMatchObject({ mahnungGestoppt: true, stoppGrund: "mahnstopp", naechsteMahnstufe: null });

    // Überzahlung nach Gutschrift + Teilerstattung + Vollerstattung
    const gs = gutschriftErstellen(rl.zustand, {
      ereignisId: "gs-1",
      rechnungId: "r-edge",
      korrekturNummer: "GS-EDGE-1",
      betragBruttoCent: 5950,
      datum: "2027-02-17",
      grund: "Teilgutschrift zur Prüfung von Überzahlung und Erstattung.",
      urheber: "ops",
    });
    expect(gs.ok).toBe(true);
    expect(gs.beleg).toMatchObject({ betragNettoCent: -5000, betragUstCent: -950, ustSatzProzent: 19 });
    const er = zahlungVerbuchen(gs.zustand, {
      ereignisId: "ref-1",
      rechnungId: "r-edge",
      art: "erstattung",
      betragCent: 5000,
      datum: "2027-02-18",
      referenz: "ERSTATT-1",
      urheber: "ops",
    });
    expect(er.ok).toBe(true);
    expect(er.saldo.nettoBezahltCent).toBe(0);
    expect(er.saldo.status).toBe("ruecklastschrift");

    // Teilerstattung ohne Rücklastschrift -> erstattet stoppt Mahnung
    let zRef = zustandErstellen({
      rechnungen: [{
        id: "r-ref",
        mandantId: "m-edge",
        rechnungsNummer: "RE-REF-1",
        ausgestelltAm: "2027-02-01",
        faelligAm: "2027-02-15",
        nettoCent: 1000,
        bruttoCent: 1000,
      }],
    });
    zRef = zahlungVerbuchen(zRef, { ereignisId: "p-ref", rechnungId: "r-ref", betragCent: 1000, datum: "2027-02-02", referenz: "PR", urheber: "ops" }).zustand;
    zRef = zahlungVerbuchen(zRef, { ereignisId: "e-ref", rechnungId: "r-ref", art: "erstattung", betragCent: 1000, datum: "2027-02-03", referenz: "ER", urheber: "ops" }).zustand;
    expect(offenePostenBerechnen(zRef, { stichtag: "2027-03-10" }).posten[0]).toMatchObject({
      status: "erstattet",
      mahnungGestoppt: true,
      stoppGrund: "erstattet",
      naechsteMahnstufe: null,
    });

    // BigInt-Rundung für sehr große Beträge (10 Mrd. EUR netto) und Float-Grenze 1.005 %
    const tkBig = teilkorrekturErstellen(z, {
      ereignisId: "tk-big",
      rechnungId: "r-big",
      korrekturNummer: "TK-BIG-1",
      betragBruttoCent: 119_000_000_001,
      datum: "2027-02-10",
      grund: "BigInt-Rundungsprüfung im hohen Milliardenbereich.",
      urheber: "ops",
    });
    expect(tkBig.ok).toBe(true);
    expect(tkBig.beleg.betragNettoCent + tkBig.beleg.betragUstCent).toBe(tkBig.beleg.betragBruttoCent);

    const tkFloatSatz = teilkorrekturErstellen(z, {
      ereignisId: "tk-float",
      rechnungId: "r-edge",
      korrekturNummer: "TK-FLT-1",
      betragBruttoCent: 10101,
      ustSatzProzent: 1.005,
      datum: "2027-02-10",
      grund: "Prüfung exakter Half-Up-Rundung des Steuersatzes.",
      urheber: "ops",
    });
    expect(tkFloatSatz.ok).toBe(true);
    expect(tkFloatSatz.beleg.betragNettoCent).toBe(-10000);
    expect(tkFloatSatz.beleg.betragUstCent).toBe(-101);

    // Vollstorno setzt restliche Werte exakt auf 0
    const st = stornoErstellen(tkBig.zustand, {
      ereignisId: "st-big",
      rechnungId: "r-big",
      korrekturNummer: "ST-BIG-1",
      datum: "2027-02-11",
      grund: "Vollstorno Restbetrag Großrechnung.",
      urheber: "ops",
    });
    expect(st.ok).toBe(true);
    expect(st.saldo).toMatchObject({ status: "storniert", effektivesBruttoCent: 0, offenerSaldoCent: 0 });
  });
});

describe("W32-T3 / B-04 & 13/13 Track-B Compile-Time-Sperren", () => {
  it("hält B-04 konsistent (19 % USt Regelbesteuerung, kein § 19 UStG, Marktstart 01.02.2027)", async () => {
    expect(BETREIBER_STAMMDATEN_LEER.steuersatz).toBe(19);
    expect(BETREIBER_STAMMDATEN_LEER.kleinunternehmer).toBe(false);

    const re = basisRechnung();
    const pdf = rechnungPdfErzeugen(re);
    const pdfText = Buffer.from(pdf.pdf).toString("latin1");
    expect(pdfText).not.toContain("§ 19");
    expect(pdfText).toContain("19,00 %");

    const summen = testrechnungSummenBerechnen({
      positionen: [{ text: "Tarif Business", betragEuro: 159 }],
    });
    expect(summen.steuersatz).toBe(19);
    expect(summen.steuerEuro).toBe(30.21);
    expect(summen.bruttoEuro).toBe(189.21);
    const html = testrechnungHtmlErzeugen({
      rechnungsNummer: "TEST-2027-000102",
      mandantName: "Klinik Synthetik",
      istTestrechnung: true,
      positionen: [{ text: "Tarif Business", betragEuro: 159 }],
    });
    expect(html).toContain("Regelbesteuerung");
    expect(html).toContain("19 %");
    expect(html).not.toContain("§ 19 UStG");

    const store = erstelleMemStore();
    const erstellt = await rechnungErstellen(store, {
      modus: "test",
      art: "monatlich",
      mandantId: "m-w32-t3",
      vertragId: "vt-w32-t3",
      abrechnungsMonat: "2027-02",
      ausstellungsDatum: "2027-02-01",
      ustSatz: 19,
      betreiber: { firma: "CENTRIC Testbetrieb", anschrift: "Teststraße 1, 28195 Bremen", ustId: "DE123456789" },
      mandantName: "Klinik Synthetik Nord",
      mandantAnschrift: "Klinikweg 2, 20095 Hamburg",
      positionen: [{ text: "Tarif Business Februar 2027", mengeZahl: 1, einzelCent: 15900 }],
    });
    expect(erstellt.ok).toBe(true);
    expect(erstellt.rechnung.steuersatz).toBe(19);
    expect(erstellt.rechnung.hinweise.join(" ")).not.toContain("§ 19");

    // Produktive Ausstellung bleibt gesperrt
    const liveVersuch = await rechnungErstellen(store, {
      modus: "produktiv",
      art: "monatlich",
      mandantId: "m-w32-t3",
      vertragId: "vt-w32-t3",
      abrechnungsMonat: "2027-02",
      ausstellungsDatum: "2027-02-01",
      ustSatz: 19,
      positionen: [{ text: "Tarif Business", mengeZahl: 1, einzelCent: 15900 }],
    });
    expect(liveVersuch).toMatchObject({ ok: false, code: "LIVE_GESPERRT" });

    // § 14 UStG Marktstart 2027-02-01 (Vorjahresumsatz 2026 <= 800.000 EUR -> Übergangsregelung 2027)
    const ustg = ustg14PflichtfelderPruefen(erstellt.rechnung, { vorjahresUmsatzEuro: 0 });
    expect(ustg.ok).toBe(true);
    expect(ustg.kleinunternehmer).toBe(false);
    expect(ustg.eRechnungPflicht).toBe(false);
    expect(ustg.eRechnungHinweis).toContain("800.000 EUR");
  });

  it("bestätigt alle 13/13 Track-B Compile-Time-Sperren (+ Paket-/Vertragssperren) als strikt geschlossen", () => {
    const locks13 = [
      ["abrechnung-modell:AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN", MODELL_LAUF_LOCK],
      ["abrechnung-modell:AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN", MODELL_VERSAND_LOCK],
      ["abrechnung-modell:AUTO_MAHNUNG_LIVE_FREIGEGEBEN", MODELL_MAHN_LOCK],
      ["rechnung-erstellung:AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN", RECHNUNG_LIVE_LOCK],
      ["rechnungslauf-planer:AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN", PLANER_LIVE_LOCK],
      ["rechnung-versand-archiv:AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN", VERSAND_LIVE_LOCK],
      ["korrektur-mahnwesen:AUTO_MAHNUNG_LIVE_FREIGEGEBEN", MAHN_LIVE_LOCK],
      ["zahlungsadapter:LIVE_ZAHLUNG_FREIGEGEBEN", LIVE_ZAHLUNG_FREIGEGEBEN],
      ["zahlungsadapter:BUCHUNG_AKTIV", BUCHUNG_AKTIV],
      ["sepa-mandat:SEPA_LIVE_FREIGEGEBEN", SEPA_LIVE_FREIGEGEBEN],
      ["sepa-mandat:SEPA_BUCHUNG_AKTIV", SEPA_BUCHUNG_AKTIV],
      ["sepa-mandat:SEPA_AUTO_EINZUG_ERLAUBT", SEPA_AUTO_EINZUG_ERLAUBT],
      ["selbstbuchung:SELBSTBUCHUNG_FREIGEGEBEN", SELBSTBUCHUNG_FREIGEGEBEN],
    ];
    expect(locks13).toHaveLength(13);
    for (const [name, wert] of locks13) {
      expect(wert, name).toBe(false);
    }
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
    expect(LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    expect(Object.values(BANK_HARTE_SPERREN).every((v) => v === false)).toBe(true);
  });
});
