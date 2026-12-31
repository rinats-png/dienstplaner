/* ==========================================================================
   W34 — IMPRESSUM & RECHNUNGEN (100 % synthetische Daten)

   Prüft verbindlich:
   1. Gemeinsames reines Modul `server/lib/steuerkennungen.mjs` (0 `node:*`-Importe)
   2. Strikte Typabgrenzung (USt-IdNr., W-IdNr., Steuernummer, 11-stellige Steuer-ID
      § 139b AO, SEPA-Gläubiger-ID, Dateinamen-Herkunft, Platzhalter, unbestätigt)
   3. Rechnungen (PDF WinAnsi-dekodiert inkl. 150+ Zeichen Firmenname, XRechnung 3.0
      UBL inkl. Offline-Validator, HTML, Client-PDF/Word)
   4. Serverseitiges Abschluss-Tor (`finaleRechnungsFreigabePruefen` / `rechnungErstellen`
      / `rechnungDokumenteErzeugenUndPruefen`) & EU-/§-14a-UStG-Sonderfall
   5. Anonymer Endpunkt `GET /api/impressum`, `website/build.py` (`impressum.html`)
      und App-Impressum (`rechtliches/impressum.md` / `oeffentlicherRechtstext`)
   6. Harte Sperren & Unveränderlichkeit bestehender versiegelter Rechnungen
   ========================================================================== */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ustIdPruefen,
  wirtschaftsIdNrPruefen,
  steuernummerPruefen,
  herkunftPruefen,
  rechnungsSteuerkennungAuswaehlen,
  oeffentlichesImpressumAusBetreiberdaten,
} from "../server/lib/steuerkennungen.mjs";
import {
  BETREIBER_STAMMDATEN_LEER,
  betreiberstammdatenPruefen,
  betreiberstammdatenNormalisieren,
  betreiberstammdatenFuerKunde,
} from "../server/lib/betreiberstammdaten.mjs";
import { ustg14PflichtfelderPruefen, rechnungenPruefen } from "../server/lib/rechnungsausgang.mjs";
import {
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN,
  finaleRechnungsFreigabePruefen,
  rechnungErstellen,
  rechnungSiegelPruefen,
} from "../server/lib/abrechnung/rechnung-erstellung.mjs";
import {
  rechnungPdfErzeugen,
  xrechnungXmlErzeugen,
  RechnungValidierungsFehler,
  XRechnungValidierungsFehler,
} from "../server/lib/abrechnung/rechnung-pdf-erechnung.mjs";
import { testrechnungHtmlErzeugen } from "../server/lib/testrechnung-html.mjs";
import { erzeugeImpressumHandler } from "../server/funktionen/impressum.mjs";
import { betreiberZusammenfuehren } from "../server/funktionen/abrechnung.mjs";
import { ZAHLUNG_SCHLUESSEL } from "../server/funktionen/zahlungsstatus.mjs";
import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";
import { RECHTSTEXT_REVISION, RECHTSTEXT_PRUEFSUMME, RECHTSTEXT_STAND } from "../src/lib/rechtstext-stand.js";
import { oeffentlicherRechtstext } from "../src/rechtstexte.jsx";
import { BETREIBER_LEER, rechnungPDF, rechnungHTML } from "../src/lib/fachlogik.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// 100 % synthetische Testkennungen (keine Echtdaten)
const SYNTH_UST_DE = "DE123456789";
const SYNTH_UST_AT = "ATU12345678";
const SYNTH_W_ID = "DE123456789-00001";
const SYNTH_STNR_KLASSISCH = "30/123/45678";
const SYNTH_STNR_ELSTER = "1121081508150";
const SYNTH_STEUER_ID_11 = "12345678901";
const SYNTH_STEUER_ID_11_GETRENNT = "12 345 678 901";
const SYNTH_GLAEUBIGER_ID = "DE98ZZZ09999999999";
const SYNTH_IBAN_DE = "DE89370400440532013000";
const SYNTH_IBAN_BUYER = "DE44500105175407324931";
const SYNTH_BIC = "COBADEFFXXX";
const LANGE_FIRMA = "CENTRIC Synthetische Dienstleistungs- und Schichtplanungsgesellschaft mit besonders langem Handelsnamen zur Umbruch- und Abschneideprüfung Nummer 1234567890 ABCDEFGHIJKLMNOPQRSTUVWXYZ";

function memStore(init = {}) {
  const daten = new Map(Object.entries(init).map(([k, v]) => [k, structuredClone(v)]));
  return {
    async get(key) {
      return daten.has(key) ? structuredClone(daten.get(key)) : null;
    },
    async setJSON(key, value) {
      daten.set(key, structuredClone(value));
    },
    async setJSONWennNeu(key, value) {
      if (daten.has(key)) return false;
      daten.set(key, structuredClone(value));
      return true;
    },
    async delete(key) {
      daten.delete(key);
    },
    snapshot(key) {
      return daten.has(key) ? structuredClone(daten.get(key)) : null;
    },
  };
}

function basisRechnung(overrides = {}) {
  return {
    nummer: "RE-2027-003401",
    art: "rechnung",
    status: "offen",
    istTestrechnung: false,
    datum: "2027-02-01",
    faellig: "2027-02-15",
    monat: "2027-02",
    zeitraum: "2027-02-01 bis 2027-02-28",
    mandantId: "m-w34",
    vertragId: "VT-2027-0034",
    mandant: "Kunde Synthetik GmbH",
    strasse: "Beispielweg 10",
    plz: "20095",
    ort: "Hamburg",
    land: "DE",
    anschrift: "Beispielweg 10\n20095 Hamburg",
    empfaengerEmail: "rechnung@kunde.example.invalid",
    steuersatz: 19,
    positionen: [{ text: "Tarif Business Februar 2027", menge: "1", einzelCent: 29900, steuersatz: 19 }],
    netto: 299,
    steuer: 56.81,
    brutto: 355.81,
    nettoCent: 29900,
    steuerCent: 5681,
    bruttoCent: 35581,
    ...overrides,
    betreiber: {
      firma: "CENTRIC Synthetik",
      anschrift: "Teststraße 1\n28195 Bremen",
      strasse: "Teststraße 1",
      plz: "28195",
      ort: "Bremen",
      land: "DE",
      email: "abrechnung@example.invalid",
      kontaktName: "Buchhaltung Synthetik",
      telefon: "+49 421 000000",
      iban: SYNTH_IBAN_DE,
      bic: SYNTH_BIC,
      glaeubigerId: SYNTH_GLAEUBIGER_ID,
      kleinunternehmer: false,
      ...(overrides.betreiber || {}),
    },
  };
}

/** Dekodiert WinAnsi-PDF-Strings (`(...) Tj` inkl. Octal-Escapes und `\\(`/`\\)`/`\\\\`) in lesbaren Text. */
function pdfTexteDekodieren(bytes) {
  const raw = Buffer.from(bytes).toString("latin1");
  const aus = [];
  const winAnsiSonder = { 0x80: "€", 0x85: "…", 0x96: "–", 0x97: "—" };
  const re = /\(((?:\\.|[^\\()])*)\)\s*Tj/g;
  let m;
  while ((m = re.exec(raw))) {
    const src = m[1];
    let text = "";
    for (let i = 0; i < src.length; i += 1) {
      if (src[i] === "\\" && i + 1 < src.length) {
        const nxt = src[i + 1];
        if (/[0-7]/.test(nxt) && /^[0-7]{3}/.test(src.slice(i + 1, i + 4))) {
          const code = parseInt(src.slice(i + 1, i + 4), 8);
          text += winAnsiSonder[code] ?? String.fromCharCode(code);
          i += 3;
          continue;
        }
        if (nxt === "n") { text += "\n"; i += 1; continue; }
        if (nxt === "r") { text += "\r"; i += 1; continue; }
        if (nxt === "t") { text += "\t"; i += 1; continue; }
        text += nxt;
        i += 1;
      } else {
        const code = src.charCodeAt(i);
        text += winAnsiSonder[code] ?? src[i];
      }
    }
    aus.push(text);
  }
  return aus.join("\n");
}

function xmlSupplierBlock(xml) {
  const m = /<cac:AccountingSupplierParty>[\s\S]*?<\/cac:AccountingSupplierParty>/.exec(xml);
  return m ? m[0] : "";
}

function xmlCustomerBlock(xml) {
  const m = /<cac:AccountingCustomerParty>[\s\S]*?<\/cac:AccountingCustomerParty>/.exec(xml);
  return m ? m[0] : "";
}

function validiereXRechnungMinimal(xml) {
  const fehler = [];
  if (!xml.includes("urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0")) {
    fehler.push("CustomizationID fehlt");
  }
  const stack = [];
  for (const m of xml.matchAll(/<(\/?)([A-Za-z0-9:_-]+)(?:\s[^>]*)?(\/?)>/g)) {
    const [, schliess, tag, selbst] = m;
    if (tag.startsWith("?")) continue;
    if (schliess) {
      if (stack.pop() !== tag) fehler.push(`Unpassendes End-Tag ${tag}`);
    } else if (!selbst) {
      stack.push(tag);
    }
  }
  if (stack.length) fehler.push(`Offene Tags: ${stack.join(",")}`);
  const supplier = xmlSupplierBlock(xml);
  const taxSchemes = supplier.match(/<cac:PartyTaxScheme>[\s\S]*?<\/cac:PartyTaxScheme>/g) || [];
  if (taxSchemes.length > 1) fehler.push("Mehr als ein Supplier-PartyTaxScheme ausgegeben");
  return { ok: fehler.length === 0, fehler };
}

describe("W34-1: Gemeinsames Modul server/lib/steuerkennungen.mjs (0 node:*-Importe)", () => {
  it("hat null node:*-Importe (SSOT für server/ und src/)", () => {
    const src = readFileSync(path.join(WURZEL, "server/lib/steuerkennungen.mjs"), "utf8");
    expect(src).not.toMatch(/\bfrom\s+["']node:/);
    expect(src).not.toMatch(/\bimport\s*\(\s*["']node:/);
  });

  it("prüft USt-IdNr., W-IdNr., Steuernummer, 11-stellige Steuer-ID, Gläubiger-ID, Herkunft und Platzhalter streng", () => {
    expect(ustIdPruefen(SYNTH_UST_DE)).toMatchObject({ ok: true, wert: SYNTH_UST_DE, istPlatzhalter: false });
    expect(ustIdPruefen("de 123 456 789")).toMatchObject({ ok: true, wert: SYNTH_UST_DE, istPlatzhalter: false });
    expect(ustIdPruefen(SYNTH_UST_AT)).toMatchObject({ ok: true, wert: SYNTH_UST_AT, istPlatzhalter: false });
    expect(ustIdPruefen("FR12345678901")).toMatchObject({ ok: true, wert: "FR12345678901", istPlatzhalter: false });
    expect(ustIdPruefen("DE000000000")).toMatchObject({ ok: true, istPlatzhalter: true });
    expect(ustIdPruefen(SYNTH_W_ID)).toMatchObject({ ok: false, code: "FALSCHER_TYP", grund: "W-IdNr. ist keine USt-IdNr." });
    expect(ustIdPruefen(SYNTH_GLAEUBIGER_ID)).toMatchObject({ ok: false, code: "FALSCHER_TYP", grund: "SEPA-Gläubiger-ID ist keine USt-IdNr." });
    expect(ustIdPruefen(SYNTH_STEUER_ID_11)).toMatchObject({ ok: false, code: "FALSCHER_TYP", grund: "Persönliche Steuer-ID (§ 139b AO) ist keine USt-IdNr." });
    expect(ustIdPruefen(SYNTH_STEUER_ID_11_GETRENNT)).toMatchObject({ ok: false, code: "FALSCHER_TYP" });
    expect(ustIdPruefen(SYNTH_STNR_KLASSISCH)).toMatchObject({ ok: false, code: "FALSCHER_TYP" });

    expect(wirtschaftsIdNrPruefen(SYNTH_W_ID)).toMatchObject({ ok: true, wert: SYNTH_W_ID, istPlatzhalter: false });
    expect(wirtschaftsIdNrPruefen("DE123456789-00000")).toMatchObject({ ok: false, code: "FORMAT_UNGUELTIG" });
    expect(wirtschaftsIdNrPruefen(SYNTH_UST_DE)).toMatchObject({ ok: false, code: "FALSCHER_TYP", grund: "USt-IdNr. ist keine W-IdNr." });
    expect(wirtschaftsIdNrPruefen(SYNTH_GLAEUBIGER_ID)).toMatchObject({ ok: false, code: "FALSCHER_TYP" });
    expect(wirtschaftsIdNrPruefen(SYNTH_STEUER_ID_11)).toMatchObject({ ok: false, code: "FALSCHER_TYP" });
    expect(wirtschaftsIdNrPruefen(SYNTH_STNR_KLASSISCH)).toMatchObject({ ok: false, code: "FALSCHER_TYP" });

    expect(steuernummerPruefen(SYNTH_STNR_KLASSISCH)).toMatchObject({ ok: true, wert: SYNTH_STNR_KLASSISCH, istPlatzhalter: false });
    expect(steuernummerPruefen("007/815/08151")).toMatchObject({ ok: true, wert: "007/815/08151", istPlatzhalter: false });
    expect(steuernummerPruefen("143/123/12345")).toMatchObject({ ok: true, wert: "143/123/12345", istPlatzhalter: false });
    expect(steuernummerPruefen(SYNTH_STNR_ELSTER)).toMatchObject({ ok: true, wert: SYNTH_STNR_ELSTER, istPlatzhalter: false });
    expect(steuernummerPruefen("11/222/33333")).toMatchObject({ ok: true, istPlatzhalter: true });
    expect(steuernummerPruefen(SYNTH_STEUER_ID_11)).toMatchObject({ ok: false, code: "FALSCHER_TYP", grund: "Persönliche Steuer-ID (§ 139b AO) ist keine Finanzamts-Steuernummer." });
    expect(steuernummerPruefen("12-345-678-901")).toMatchObject({ ok: false, code: "FALSCHER_TYP" });
    expect(steuernummerPruefen(SYNTH_UST_DE)).toMatchObject({ ok: false, code: "FALSCHER_TYP" });
    expect(steuernummerPruefen(SYNTH_W_ID)).toMatchObject({ ok: false, code: "FALSCHER_TYP" });
    expect(steuernummerPruefen(SYNTH_GLAEUBIGER_ID)).toMatchObject({ ok: false, code: "FALSCHER_TYP" });

    expect(herkunftPruefen("bescheid.pdf", { pflicht: true })).toMatchObject({ ok: false, code: "HERKUNFT_DATEINAME" });
    expect(herkunftPruefen("/srv/docs/steuer.txt", { pflicht: true })).toMatchObject({ ok: false, code: "HERKUNFT_DATEINAME" });
    expect(herkunftPruefen("C:\\temp\\scan.png", { pflicht: true })).toMatchObject({ ok: false, code: "HERKUNFT_DATEINAME" });
    expect(herkunftPruefen("Musterbescheid", { pflicht: true })).toMatchObject({ ok: false, code: "HERKUNFT_PLATZHALTER" });
    expect(herkunftPruefen("ab", { pflicht: true })).toMatchObject({ ok: false, code: "HERKUNFT_ZU_KURZ" });
    expect(herkunftPruefen("BZSt-Zuteilung 2027-01-15", { pflicht: true })).toMatchObject({ ok: true });

    // P3 #1 & P3 #3: gültige IE-/CY-USt-IdNr. akzeptieren; nicht-EU-Präfix ZZ ablehnen
    expect(ustIdPruefen("IE1234567A")).toMatchObject({ ok: true, wert: "IE1234567A", istPlatzhalter: false });
    expect(ustIdPruefen("IE1234567WA")).toMatchObject({ ok: true, wert: "IE1234567WA", istPlatzhalter: false });
    expect(ustIdPruefen("CY12345678L")).toMatchObject({ ok: true, wert: "CY12345678L", istPlatzhalter: false });
    expect(ustIdPruefen("ZZ123456")).toMatchObject({ ok: false, code: "FORMAT_UNGUELTIG" });
  });
});

describe("W34-Review-Fixes (P2 #1–#3, P3 #1–#5)", () => {
  it("P2 #1: betreiberZusammenfuehren setzt Bestätigungsflags bei abweichender expliziter Kennung auf false", () => {
    const storeBt = {
      ustId: SYNTH_UST_DE,
      ustIdBestaetigt: true,
      steuernummer: SYNTH_STNR_KLASSISCH,
      steuernummerBestaetigt: true,
      wirtschaftsIdNr: SYNTH_W_ID,
      wirtschaftsIdNrBestaetigt: true,
    };
    const ueberschrieben = betreiberZusammenfuehren(storeBt, {
      ustId: "DE987654321",
      steuernummer: "143/123/12345",
      wirtschaftsIdNr: "DE987654321-00001",
    });
    expect(ueberschrieben.ustIdBestaetigt).toBe(false);
    expect(ueberschrieben.steuernummerBestaetigt).toBe(false);
    expect(ueberschrieben.wirtschaftsIdNrBestaetigt).toBe(false);

    const identisch = betreiberZusammenfuehren(storeBt, {
      ustId: "de 123 456 789",
    });
    expect(identisch.ustIdBestaetigt).toBe(true);
  });

  it("P2 #2: Direktaufrufe ohne *Bestaetigt auf finalen Dokumenten scheitern fail-closed", () => {
    const unbestaetigtOhneFlag = basisRechnung({
      betreiber: { ustId: SYNTH_UST_DE },
    });
    expect(() => rechnungPdfErzeugen(unbestaetigtOhneFlag, { modus: "produktiv" })).toThrow(RechnungValidierungsFehler);
    expect(() => xrechnungXmlErzeugen(unbestaetigtOhneFlag, { strict: true })).toThrow(XRechnungValidierungsFehler);
    const html = testrechnungHtmlErzeugen(unbestaetigtOhneFlag);
    expect(html).not.toContain(SYNTH_UST_DE);
    const clientPdf = pdfTexteDekodieren(rechnungPDF(unbestaetigtOhneFlag));
    expect(clientPdf).not.toContain(SYNTH_UST_DE);
    const clientHtml = rechnungHTML(unbestaetigtOhneFlag);
    expect(clientHtml).not.toContain(SYNTH_UST_DE);
    // Testrechnung/Entwurf bleibt weiterhin ohne Bestätigung renderbar
    const testHtml = testrechnungHtmlErzeugen({ ...unbestaetigtOhneFlag, istTestrechnung: true });
    expect(testHtml).toContain(SYNTH_UST_DE);
  });

  it("P2 #3: 'Musterstraße 12' / 'Mustermann' bleiben im Impressum erhalten, 'Musterbescheid' scheitert als Herkunft", () => {
    const out = oeffentlichesImpressumAusBetreiberdaten({
      firma: "Mustermann Service",
      anschrift: "Musterstraße 12\n28195 Bremen",
      ustId: SYNTH_UST_DE,
      ustIdBestaetigt: true,
    });
    expect(out.firma).toBe("Mustermann Service");
    expect(out.anschrift).toBe("Musterstraße 12\n28195 Bremen");
    expect(out.ustId).toBe(SYNTH_UST_DE);
    expect(herkunftPruefen("Musterbescheid", { pflicht: true })).toMatchObject({ ok: false, code: "HERKUNFT_PLATZHALTER" });
  });

  it("P3 #2: GET /api/impressum normalisiert beschädigte Altbestände ohne/mit Dateinamen-Herkunft fail-closed", async () => {
    const store = memStore({
      [ZAHLUNG_SCHLUESSEL]: {
        version: 1,
        rechnungen: [],
        audit: [],
        betreiberdaten: {
          firma: "CENTRIC Synthetik",
          ustId: SYNTH_UST_DE,
          ustIdBestaetigt: true,
          ustIdHerkunft: "bescheid.pdf",
          wirtschaftsIdNr: SYNTH_W_ID,
          wirtschaftsIdNrBestaetigt: true,
          wirtschaftsIdNrHerkunft: "",
        },
      },
    });
    const res = await erzeugeImpressumHandler({ store })(new Request("http://localhost/api/impressum"));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.impressum.ustId).toBeUndefined();
    expect(json.impressum.wirtschaftsIdNr).toBeUndefined();
  });

  it("P3 #3: website/build.py lehnt nicht-EU-Präfix ZZ123456 ab", () => {
    const out = mkdtempSync(path.join(tmpdir(), "centric-w34-zz-"));
    try {
      execFileSync("python3", [path.join(WURZEL, "website/build.py")], {
        env: {
          ...process.env,
          CENTRIC_OUT: out,
          CENTRIC_IMPRESSUM_UST_ID: "ZZ123456",
          CENTRIC_IMPRESSUM_UST_ID_BESTAETIGT: "true",
          CENTRIC_IMPRESSUM_W_ID_NR: "",
          CENTRIC_IMPRESSUM_W_ID_NR_BESTAETIGT: "",
        },
        stdio: "pipe",
      });
      expect(readFileSync(path.join(out, "impressum.html"), "utf8")).not.toContain("ZZ123456");
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  it("P3 #4: rechnungErstellen weist bestätigte Platzhalter-Steuerkennung und ungültige/überlange empfaengerUstId ab", async () => {
    const store = memStore();
    const platzhalter = await rechnungErstellen(store, {
      modus: "test",
      art: "monatlich",
      mandantId: "m-w34",
      vertragId: "VT-2027-0034",
      abrechnungsMonat: "2027-02",
      ausstellungsDatum: "2027-02-01",
      ustSatz: 19,
      betreiber: {
        firma: "CENTRIC Synthetik",
        ustId: "DE000000000",
        ustIdBestaetigt: true,
        ustIdHerkunft: "BZSt-Schreiben 2027-01-10",
      },
      positionen: [{ text: "Test", mengeZahl: 1, einzelCent: 10000 }],
    });
    expect(platzhalter.ok).toBe(false);

    const badBuyer = await rechnungErstellen(store, {
      modus: "test",
      art: "monatlich",
      mandantId: "m-w34",
      vertragId: "VT-2027-0034",
      abrechnungsMonat: "2027-02",
      ausstellungsDatum: "2027-02-01",
      ustSatz: 19,
      empfaengerUstId: "ZZ123456",
      betreiber: { firma: "CENTRIC Synthetik", ustId: SYNTH_UST_DE, iban: SYNTH_IBAN_DE },
      positionen: [{ text: "Test", mengeZahl: 1, einzelCent: 10000 }],
    });
    expect(badBuyer.ok).toBe(false);
    expect(badBuyer.code).toBe("EINGABE_UNGUELTIG");

    const longBuyer = await rechnungErstellen(store, {
      modus: "test",
      art: "monatlich",
      mandantId: "m-w34",
      vertragId: "VT-2027-0034",
      abrechnungsMonat: "2027-02",
      ausstellungsDatum: "2027-02-01",
      ustSatz: 19,
      empfaengerUstId: "DE" + "1".repeat(50),
      betreiber: { firma: "CENTRIC Synthetik", ustId: SYNTH_UST_DE, iban: SYNTH_IBAN_DE },
      positionen: [{ text: "Test", mengeZahl: 1, einzelCent: 10000 }],
    });
    expect(longBuyer.ok).toBe(false);
    expect(longBuyer.code).toBe("EINGABE_UNGUELTIG");
  });

  it("P3 #5: UI-Quelltext setzt *Bestaetigt beim Bearbeiten der Kennung zurück", () => {
    const karte = readFileSync(path.join(WURZEL, "src/komponenten/betreiber-stammdaten-karte.jsx"), "utf8");
    expect(karte).toContain("STEUER_BESTAETIGT_ZU");
    expect(karte).toContain("[flagFeld]: false");
    const ansicht = readFileSync(path.join(WURZEL, "src/ansichten/betreiberrechnungen.jsx"), "utf8");
    expect(ansicht).toContain('akt.setzeBetreiber("ustIdBestaetigt", false)');
    expect(ansicht).toContain('akt.setzeBetreiber("steuernummerBestaetigt", false)');
    expect(ansicht).toContain('akt.setzeBetreiber("wirtschaftsIdNrBestaetigt", false)');
  });
});

describe("W34-2: Betreiberstammdaten, Impressum-Projektion, API, Website & App", () => {
  it("betreiberstammdatenPruefen lehnt Typverwechslungen, Dateinamen-Herkunft und unbestätigte Platzhalter ab", () => {
    expect(betreiberstammdatenPruefen({ ...BETREIBER_STAMMDATEN_LEER, ustId: SYNTH_W_ID }).ok).toBe(false);
    expect(betreiberstammdatenPruefen({ ...BETREIBER_STAMMDATEN_LEER, steuernummer: SYNTH_STEUER_ID_11 }).ok).toBe(false);
    expect(betreiberstammdatenPruefen({ ...BETREIBER_STAMMDATEN_LEER, wirtschaftsIdNr: SYNTH_UST_DE }).ok).toBe(false);
    expect(betreiberstammdatenPruefen({ ...BETREIBER_STAMMDATEN_LEER, ustId: SYNTH_UST_DE, ustIdBestaetigt: true, ustIdHerkunft: "bescheid.pdf" }).ok).toBe(false);
    expect(betreiberstammdatenPruefen({ ...BETREIBER_STAMMDATEN_LEER, ustId: "DE000000000", ustIdBestaetigt: true, ustIdHerkunft: "BZSt-Mitteilung" }).ok).toBe(false);

    const gut = betreiberstammdatenPruefen({
      ...BETREIBER_STAMMDATEN_LEER,
      firma: "CENTRIC Synthetik",
      ustId: SYNTH_UST_DE,
      ustIdBestaetigt: true,
      ustIdHerkunft: "BZSt-Bescheid 2027-01-10",
      steuernummer: SYNTH_STNR_KLASSISCH,
      steuernummerBestaetigt: true,
      steuernummerHerkunft: "Finanzamt-Schreiben 2027-01-05",
      wirtschaftsIdNr: SYNTH_W_ID,
      wirtschaftsIdNrBestaetigt: true,
      wirtschaftsIdNrHerkunft: "BZSt-W-IdNr 2027-01-12",
      glaeubigerId: SYNTH_GLAEUBIGER_ID,
      iban: SYNTH_IBAN_DE,
      bic: SYNTH_BIC,
    });
    expect(gut.ok).toBe(true);

    // Kundenprojektion leakt keine Herkunftsnachweise
    const kunde = betreiberstammdatenFuerKunde(gut.daten);
    expect(kunde.ustIdHerkunft).toBeUndefined();
    expect(kunde.steuernummerHerkunft).toBeUndefined();
    expect(kunde.wirtschaftsIdNrHerkunft).toBeUndefined();

    // Legacy-Normalisierung leert nur ungültige Einzelfelder
    const norm = betreiberstammdatenNormalisieren({
      firma: "Erhalten bleiben",
      ustId: SYNTH_W_ID,
      ustIdBestaetigt: true,
      ustIdHerkunft: "bescheid.pdf",
      steuernummer: SYNTH_STNR_KLASSISCH,
      steuernummerBestaetigt: true,
      steuernummerHerkunft: "Finanzamt 2027-01-05",
    });
    expect(norm.firma).toBe("Erhalten bleiben");
    expect(norm.ustId).toBe("");
    expect(norm.ustIdBestaetigt).toBe(false);
    expect(norm.ustIdHerkunft).toBe("");
    expect(norm.steuernummer).toBe(SYNTH_STNR_KLASSISCH);
    expect(norm.steuernummerBestaetigt).toBe(true);
  });

  it("GET /api/impressum ist anonym lesbar und gibt ausschließlich bestätigte öffentliche Felder zurück", async () => {
    const store = memStore({
      [ZAHLUNG_SCHLUESSEL]: {
        version: 1,
        rechnungen: [],
        audit: [],
        betreiberdaten: {
          ...BETREIBER_STAMMDATEN_LEER,
          firma: "CENTRIC Dienstplanung",
          rechtsform: "Einzelunternehmen",
          email: "info@example.invalid",
          ustId: SYNTH_UST_DE,
          ustIdBestaetigt: true,
          ustIdHerkunft: "BZSt-Schreiben 2027-01-10",
          steuernummer: SYNTH_STNR_KLASSISCH,
          steuernummerBestaetigt: true,
          steuernummerHerkunft: "Finanzamt-Schreiben 2027-01-05",
          wirtschaftsIdNr: SYNTH_W_ID,
          wirtschaftsIdNrBestaetigt: false,
          glaeubigerId: SYNTH_GLAEUBIGER_ID,
          iban: SYNTH_IBAN_DE,
          bic: SYNTH_BIC,
          bankname: "Synthetikbank",
        },
      },
    });
    const handler = erzeugeImpressumHandler({ store });
    const res = await handler(new Request("http://localhost/api/impressum", { method: "GET" }));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.impressum.ustId).toBe(SYNTH_UST_DE);
    expect(json.impressum.wirtschaftsIdNr).toBeUndefined();
    expect(json.impressum.steuernummer).toBeUndefined();
    expect(json.impressum.glaeubigerId).toBeUndefined();
    expect(json.impressum.iban).toBeUndefined();
    expect(json.impressum.bic).toBeUndefined();
    expect(json.impressum.bankname).toBeUndefined();
    expect(json.impressum.ustIdHerkunft).toBeUndefined();
    expect(json.impressum.ustIdBestaetigt).toBeUndefined();
    const raw = JSON.stringify(json);
    expect(raw).not.toContain(SYNTH_STNR_KLASSISCH);
    expect(raw).not.toContain(SYNTH_GLAEUBIGER_ID);
    expect(raw).not.toContain(SYNTH_IBAN_DE);
    expect(raw).not.toContain("in Beantragung");
    expect(raw).not.toContain("Betreiberentscheidung");

    const postRes = await handler(new Request("http://localhost/api/impressum", { method: "POST" }));
    expect(postRes.status).toBe(405);
  });

  it("oeffentlichesImpressumAusBetreiberdaten unterdrückt Platzhalter und in Beantragung", () => {
    const out = oeffentlichesImpressumAusBetreiberdaten({
      firma: "CENTRIC (in Beantragung)",
      ustId: "DE000000000",
      ustIdBestaetigt: true,
      wirtschaftsIdNr: SYNTH_W_ID,
      wirtschaftsIdNrBestaetigt: true,
      steuernummer: SYNTH_STNR_KLASSISCH,
      steuernummerBestaetigt: true,
      glaeubigerId: SYNTH_GLAEUBIGER_ID,
    });
    expect(out).toEqual({ wirtschaftsIdNr: SYNTH_W_ID });
  });

  it("website/build.py erzeugt sauberes impressum.html ohne Env, mit bestätigter Env und lehnt ungültige/vertrauliche Env ab", () => {
    const bauenMitEnv = (extraEnv = {}) => {
      const out = mkdtempSync(path.join(tmpdir(), "centric-w34-web-"));
      try {
        execFileSync("python3", [path.join(WURZEL, "website/build.py")], {
          env: {
            ...process.env,
            CENTRIC_OUT: out,
            CENTRIC_IMPRESSUM_UST_ID: "",
            CENTRIC_IMPRESSUM_UST_ID_BESTAETIGT: "",
            CENTRIC_IMPRESSUM_W_ID_NR: "",
            CENTRIC_IMPRESSUM_W_ID_NR_BESTAETIGT: "",
            ...extraEnv,
          },
          stdio: "pipe",
        });
        return readFileSync(path.join(out, "impressum.html"), "utf8");
      } finally {
        rmSync(out, { recursive: true, force: true });
      }
    };

    const ohne = bauenMitEnv();
    expect(ohne).not.toMatch(/in Beantragung/i);
    expect(ohne).not.toMatch(/Betreiberentscheidung/i);
    expect(ohne).not.toContain(SYNTH_UST_DE);
    expect(ohne).not.toContain(SYNTH_W_ID);
    expect(ohne).toContain("vorläufig");

    const mit = bauenMitEnv({
      CENTRIC_IMPRESSUM_UST_ID: SYNTH_UST_DE,
      CENTRIC_IMPRESSUM_UST_ID_BESTAETIGT: "true",
      CENTRIC_IMPRESSUM_W_ID_NR: SYNTH_W_ID,
      CENTRIC_IMPRESSUM_W_ID_NR_BESTAETIGT: "true",
      CENTRIC_IMPRESSUM_STEUERNUMMER: SYNTH_STNR_KLASSISCH,
      CENTRIC_IMPRESSUM_GLAEUBIGER_ID: SYNTH_GLAEUBIGER_ID,
    });
    expect(mit).toContain(`Umsatzsteuer-Identifikationsnummer (§ 27a UStG): ${SYNTH_UST_DE}`);
    expect(mit).toContain(`Wirtschafts-Identifikationsnummer (§ 139c AO): ${SYNTH_W_ID}`);
    expect(mit).not.toContain(SYNTH_STNR_KLASSISCH);
    expect(mit).not.toContain(SYNTH_GLAEUBIGER_ID);

    const ungueltig = bauenMitEnv({
      CENTRIC_IMPRESSUM_UST_ID: SYNTH_W_ID,
      CENTRIC_IMPRESSUM_UST_ID_BESTAETIGT: "true",
      CENTRIC_IMPRESSUM_W_ID_NR: SYNTH_UST_DE,
      CENTRIC_IMPRESSUM_W_ID_NR_BESTAETIGT: "true",
    });
    expect(ungueltig).not.toContain(SYNTH_W_ID);
    expect(ungueltig).not.toContain(SYNTH_UST_DE);
  });

  it("App-Impressum ist frei von 'in Beantragung' und 'Betreiberentscheidung', Prüfsumme stimmt und FREIGEGEBENER_STAND bleibt null", () => {
    const roh = readFileSync(path.join(WURZEL, "rechtliches/impressum.md"), "utf8");
    const ds = readFileSync(path.join(WURZEL, "rechtliches/datenschutz.md"), "utf8");
    const oeff = oeffentlicherRechtstext(roh, "impressum");
    expect(oeff).not.toMatch(/in Beantragung/i);
    expect(oeff).not.toMatch(/Betreiberentscheidung/i);
    expect(roh).toMatch(/Status:\s*ENTWURF/);
    expect(FREIGEGEBENER_STAND).toBeNull();
    const sha = createHash("sha256").update(roh).update(ds).digest("hex").slice(0, 8);
    expect(RECHTSTEXT_PRUEFSUMME).toBe(sha);
    expect(RECHTSTEXT_STAND).toBe(`${RECHTSTEXT_REVISION}-${sha}`);
  });
});

describe("W34-3: Rechnungen — Priorität, Typabgrenzung, EU § 14a UStG, PDF WinAnsi & XRechnung", () => {
  it("nur USt-IdNr. (bestätigt): PDF, XRechnung (nur VAT) und HTML", () => {
    const rg = basisRechnung({
      betreiber: { firma: LANGE_FIRMA, ustId: SYNTH_UST_DE, ustIdBestaetigt: true },
    });
    const pdfErg = rechnungPdfErzeugen(rg, { modus: "produktiv" });
    const pdfText = pdfTexteDekodieren(pdfErg.pdf);
    expect(pdfText).toContain(`USt-IdNr.: ${SYNTH_UST_DE}`);
    expect(pdfText).not.toContain("Steuernummer:");

    const xmlErg = xrechnungXmlErzeugen(rg, { strict: true });
    expect(validiereXRechnungMinimal(xmlErg.xml)).toEqual({ ok: true, fehler: [] });
    const supplier = xmlSupplierBlock(xmlErg.xml);
    expect(supplier).toContain(`<cbc:CompanyID>${SYNTH_UST_DE}</cbc:CompanyID>`);
    expect(supplier).toContain("<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>");
    expect(supplier).not.toContain("<cac:TaxScheme><cbc:ID>FC</cbc:ID></cac:TaxScheme>");

    const html = testrechnungHtmlErzeugen(rg);
    expect(html).toContain(`USt-IdNr.: ${SYNTH_UST_DE}`);
    expect(html).not.toContain("Steuernummer:");
  });

  it("nur Steuernummer (bestätigt): Inlandsrechnung ok (nur FC / BT-32), Impressum lässt sie weg", () => {
    const rg = basisRechnung({
      betreiber: { firma: LANGE_FIRMA, steuernummer: SYNTH_STNR_KLASSISCH, steuernummerBestaetigt: true },
    });
    const pdfText = pdfTexteDekodieren(rechnungPdfErzeugen(rg, { modus: "produktiv" }).pdf);
    expect(pdfText).toContain(`Steuernummer: ${SYNTH_STNR_KLASSISCH}`);
    expect(pdfText).not.toContain("USt-IdNr.:");

    const xmlErg = xrechnungXmlErzeugen(rg, { strict: true });
    expect(validiereXRechnungMinimal(xmlErg.xml)).toEqual({ ok: true, fehler: [] });
    const supplier = xmlSupplierBlock(xmlErg.xml);
    expect(supplier).toContain(`<cbc:CompanyID>${SYNTH_STNR_KLASSISCH}</cbc:CompanyID>`);
    expect(supplier).toContain("<cac:TaxScheme><cbc:ID>FC</cbc:ID></cac:TaxScheme>");
    expect(supplier).not.toContain("<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>");

    expect(oeffentlichesImpressumAusBetreiberdaten(rg.betreiber)).not.toHaveProperty("steuernummer");
  });

  it("beide Kennungen (bestätigt): Inland bevorzugt ausschließlich USt-IdNr. (BT-31 / VAT, kein FC)", () => {
    const rg = basisRechnung({
      betreiber: {
        firma: LANGE_FIRMA,
        ustId: SYNTH_UST_DE,
        ustIdBestaetigt: true,
        steuernummer: SYNTH_STNR_KLASSISCH,
        steuernummerBestaetigt: true,
      },
    });
    const pdfText = pdfTexteDekodieren(rechnungPdfErzeugen(rg, { modus: "produktiv" }).pdf);
    expect(pdfText).toContain(`USt-IdNr.: ${SYNTH_UST_DE}`);
    expect(pdfText).not.toContain(SYNTH_STNR_KLASSISCH);

    const xmlErg = xrechnungXmlErzeugen(rg, { strict: true });
    expect(validiereXRechnungMinimal(xmlErg.xml)).toEqual({ ok: true, fehler: [] });
    expect(xmlSupplierBlock(xmlErg.xml)).toContain("<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>");
    expect(xmlSupplierBlock(xmlErg.xml)).not.toContain("<cac:TaxScheme><cbc:ID>FC</cbc:ID></cac:TaxScheme>");

    const html = testrechnungHtmlErzeugen(rg);
    expect(html).toContain(`USt-IdNr.: ${SYNTH_UST_DE}`);
    expect(html).not.toContain(SYNTH_STNR_KLASSISCH);

    const clientPdf = pdfTexteDekodieren(rechnungPDF(rg));
    expect(clientPdf).toContain(`Umsatzsteuer-Identifikationsnummer ${SYNTH_UST_DE}`);
    expect(clientPdf).not.toContain(SYNTH_STNR_KLASSISCH);

    const clientHtml = rechnungHTML(rg);
    expect(clientHtml).toContain(`Umsatzsteuer-Identifikationsnummer ${SYNTH_UST_DE}`);
    expect(clientHtml).not.toContain(SYNTH_STNR_KLASSISCH);
  });

  it("keine Kennung / nur Gläubiger-ID / nur W-IdNr. / unbestätigt: final gesperrt, Entwurf/Test möglich", () => {
    const ohne = basisRechnung({
      betreiber: { glaeubigerId: SYNTH_GLAEUBIGER_ID, wirtschaftsIdNr: SYNTH_W_ID, wirtschaftsIdNrBestaetigt: true },
    });
    expect(() => rechnungPdfErzeugen(ohne, { modus: "produktiv" })).toThrow(RechnungValidierungsFehler);
    expect(() => xrechnungXmlErzeugen(ohne, { strict: true })).toThrow(XRechnungValidierungsFehler);
    const gateOhne = finaleRechnungsFreigabePruefen(ohne);
    expect(gateOhne.ok).toBe(false);
    expect(gateOhne.code).toBe("STEUERKENNUNG_FEHLT");
    expect(gateOhne.grund).toMatch(/W-IdNr\.|SEPA-Gläubiger-ID/);
    expect(oeffentlichesImpressumAusBetreiberdaten(ohne.betreiber)).not.toHaveProperty("glaeubigerId");

    // Entwurf / markierte Testrechnung bleibt möglich, zeigt aber keinen falschen Ersatz
    const entwurfPdf = pdfTexteDekodieren(rechnungPdfErzeugen({ ...ohne, istTestrechnung: true, status: "entwurf" }).pdf);
    expect(entwurfPdf).toContain("ENTWURF / TESTRECHNUNG");
    expect(entwurfPdf).not.toContain(`USt-IdNr.: ${SYNTH_W_ID}`);
    expect(entwurfPdf).not.toContain(`USt-IdNr.: ${SYNTH_GLAEUBIGER_ID}`);
    expect(entwurfPdf).not.toContain(`Steuernummer: ${SYNTH_W_ID}`);

    // Formatgültige, aber unbestätigte Kennung wird bei finaler Ausstellung abgewiesen
    const unbestaetigt = basisRechnung({
      betreiber: { ustId: SYNTH_UST_DE, ustIdBestaetigt: false },
    });
    expect(finaleRechnungsFreigabePruefen(unbestaetigt)).toMatchObject({ ok: false, code: "STEUERKENNUNG_UNBESTAETIGT" });
    expect(() => rechnungPdfErzeugen(unbestaetigt, { modus: "produktiv" })).toThrow(RechnungValidierungsFehler);
  });

  it("EU § 14a UStG & Reverse Charge: erzwingt Anbieter-USt-IdNr. (kein Rückfall) und trennt Empfänger-BT-48 sauber", () => {
    const euNurStnr = basisRechnung({
      land: "AT",
      empfaengerUstId: SYNTH_UST_AT,
      reverseCharge: true,
      positionen: [{ text: "EU SaaS", menge: "1", einzelCent: 10000, steuersatz: 0, steuerKategorie: "AE" }],
      netto: 100, steuer: 0, brutto: 100, nettoCent: 10000, steuerCent: 0, bruttoCent: 10000,
      betreiber: { steuernummer: SYNTH_STNR_KLASSISCH, steuernummerBestaetigt: true },
    });
    expect(finaleRechnungsFreigabePruefen(euNurStnr)).toMatchObject({ ok: false, code: "STEUERKENNUNG_EU_USTID_FEHLT" });
    expect(() => xrechnungXmlErzeugen(euNurStnr, { strict: true })).toThrow(XRechnungValidierungsFehler);

    const euOhneBuyer = basisRechnung({
      land: "AT",
      reverseCharge: true,
      positionen: [{ text: "EU SaaS", menge: "1", einzelCent: 10000, steuersatz: 0, steuerKategorie: "AE" }],
      netto: 100, steuer: 0, brutto: 100, nettoCent: 10000, steuerCent: 0, bruttoCent: 10000,
      betreiber: { ustId: SYNTH_UST_DE, ustIdBestaetigt: true },
    });
    expect(finaleRechnungsFreigabePruefen(euOhneBuyer)).toMatchObject({ ok: false, code: "STEUERKENNUNG_EMPFAENGER_USTID_FEHLT" });

    const euOk = basisRechnung({
      land: "AT",
      empfaengerUstId: SYNTH_UST_AT,
      reverseCharge: true,
      positionen: [{ text: "EU SaaS", menge: "1", einzelCent: 10000, steuersatz: 0, steuerKategorie: "AE" }],
      netto: 100, steuer: 0, brutto: 100, nettoCent: 10000, steuerCent: 0, bruttoCent: 10000,
      betreiber: { ustId: SYNTH_UST_DE, ustIdBestaetigt: true, steuernummer: SYNTH_STNR_KLASSISCH, steuernummerBestaetigt: true },
    });
    const xmlErg = xrechnungXmlErzeugen(euOk, { strict: true });
    expect(validiereXRechnungMinimal(xmlErg.xml)).toEqual({ ok: true, fehler: [] });
    expect(xmlSupplierBlock(xmlErg.xml)).toContain(`<cbc:CompanyID>${SYNTH_UST_DE}</cbc:CompanyID>`);
    expect(xmlSupplierBlock(xmlErg.xml)).not.toContain(SYNTH_UST_AT);
    expect(xmlSupplierBlock(xmlErg.xml)).not.toContain("<cac:TaxScheme><cbc:ID>FC</cbc:ID></cac:TaxScheme>");
    expect(xmlCustomerBlock(xmlErg.xml)).toContain(`<cbc:CompanyID>${SYNTH_UST_AT}</cbc:CompanyID>`);
    expect(xmlCustomerBlock(xmlErg.xml)).not.toContain(SYNTH_UST_DE);

    // Kleinbetrag Inland (<= 250 €): ohne Steuerkennung zulässig, sofern nicht E-Rechnung
    const klein = rechnungsSteuerkennungAuswaehlen(
      { brutto: 119, land: "DE", betreiber: {} },
      { nurBestaetigt: true, istErechnung: false },
    );
    expect(klein).toMatchObject({ ok: true, art: "keine_kleinbetrag" });
  });

  it("rechnungsausgang & harte Live-Sperre sowie Unveränderlichkeit versiegelter Rechnungen bleiben intakt", async () => {
    expect(AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN).toBe(false);
    const rg = basisRechnung({ betreiber: { ...BETREIBER_LEER, ustId: SYNTH_STEUER_ID_11 } });
    const f = rechnungenPruefen([rg], [], {
      heute: "2027-02-01",
      jetzt: "2027-02-01T10:00:00.000Z",
      mandanten: [{ id: "m-w34" }],
    });
    expect(f.fehler).toBeDefined();

    expect(ustg14PflichtfelderPruefen(basisRechnung({ betreiber: { ustId: SYNTH_UST_DE, ustIdBestaetigt: false } })).ok).toBe(false);

    // Live-Sperre bleibt geschlossen; Testrechnung wird versiegelt und bleibt unveränderlich
    const store = memStore();
    const live = await rechnungErstellen(store, {
      modus: "produktiv",
      art: "monatlich",
      mandantId: "m-w34",
      vertragId: "VT-2027-0034",
      abrechnungsMonat: "2027-02",
      ausstellungsDatum: "2027-02-01",
      ustSatz: 19,
      positionen: [{ text: "Test", mengeZahl: 1, einzelCent: 10000 }],
    });
    expect(live).toMatchObject({ ok: false, code: "LIVE_GESPERRT" });

    const testRg = await rechnungErstellen(store, {
      modus: "test",
      art: "monatlich",
      mandantId: "m-w34",
      vertragId: "VT-2027-0034",
      abrechnungsMonat: "2027-02",
      ausstellungsDatum: "2027-02-01",
      ustSatz: 19,
      betreiber: { firma: "CENTRIC Synthetik", ustId: SYNTH_UST_DE, iban: SYNTH_IBAN_DE },
      positionen: [{ text: "Test", mengeZahl: 1, einzelCent: 10000 }],
    });
    expect(testRg.ok).toBe(true);
    expect(rechnungSiegelPruefen(testRg.rechnung).gueltig).toBe(true);
    expect(Object.isFrozen(testRg.rechnung)).toBe(true);
  });
});
