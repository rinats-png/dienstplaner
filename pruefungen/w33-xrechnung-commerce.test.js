/* ==========================================================================
   W33-XR-COMMERCE — Offline EN-16931 / XRechnung-3.0-UBL-2.1-Validator,
   §-5-Force-Release-Prüfung (B-04, 01.02.2027, 13/13 Locks) & Härtung.

   - Reine JS-Prüfung ohne Fremdbibliotheken, ohne Netzverkehr, 0 € Budget.
   - KEINE externe KoSIT-Validierungs-/Zertifizierungsbehauptung (java/KoSIT
     ist auf diesem Host nicht installiert -> NOT_RUN).
   - Ausschließlich synthetische Testdaten / öffentliche Prüfwerte (DE89...,
     DE02..., DE98ZZZ...).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  xrechnungXmlErzeugen,
  rechnungPdfErzeugen,
  XRechnungValidierungsFehler,
  KONFORMITAETS_HINWEIS,
} from "../server/lib/abrechnung/rechnung-pdf-erechnung.mjs";
import {
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN as RECHNUNG_LIVE_LOCK,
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
} from "../server/lib/abrechnung/korrektur-mahnwesen.mjs";
import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
  ibanNormalisieren,
} from "../server/lib/zahlungsadapter.mjs";
import {
  SEPA_LIVE_FREIGEGEBEN,
  SEPA_BUCHUNG_AKTIV,
  SEPA_AUTO_EINZUG_ERLAUBT,
  sepaPain008VorschauXml,
  SYNTHETISCHE_TEST_IBANS,
  SYNTHETISCHE_TEST_GLAEUBIGER_IDS,
} from "../server/lib/sepa-mandat.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { SELBSTSTART_BUCHT_PAKET } from "../server/lib/paketstand.mjs";
import { LOESCHUNG_DURCH_VERTRAGSENDE } from "../server/lib/vertragsstatus.mjs";
import { BANK_HARTE_SPERREN } from "../server/lib/bank/bank-konfig.mjs";
import { BETREIBER_STAMMDATEN_LEER } from "../server/lib/betreiberstammdaten.mjs";

const SYNTH_IBAN_SELLER = SYNTHETISCHE_TEST_IBANS[0];
const SYNTH_IBAN_BUYER = SYNTHETISCHE_TEST_IBANS[1];
const SYNTH_GID = SYNTHETISCHE_TEST_GLAEUBIGER_IDS[0];
const XR30_CUSTOMIZATION_ID = "urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0";

/* ---------- Minimaler, abhängigkeitsfreier XML-DOM-Parser & UBL-2.1-Prüfer ---------- */

function xmlUnescape(s) {
  return String(s)
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

function parseXmlStrict(xml) {
  const fehler = [];
  if (typeof xml !== "string" || !xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')) {
    return { root: null, fehler: ["XML_PROLOG: fehlt oder ungültig"] };
  }
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) fehler.push("XML_DTD_VERBOTEN");
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFE\uFFFF]/.test(xml)) {
    fehler.push("XML10_STEUERZEICHEN");
  }
  if (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(xml)) {
    fehler.push("XML_SURROGAT_UNGEPAART");
  }

  const ohneProlog = xml.replace(/^<\?xml[^>]*\?>/, "");
  const reToken = /<!--[\s\S]*?-->|<\/?([A-Za-z0-9:_-]+)((?:\s+[A-Za-z0-9:_-]+="[^"]*")*)\s*(\/?)>/g;
  const stack = [];
  let root = null;
  let letzterIndex = 0;
  let m;

  while ((m = reToken.exec(ohneProlog)) !== null) {
    const textTeil = ohneProlog.slice(letzterIndex, m.index);
    if (textTeil.includes("<")) fehler.push("XML_ROHES_KLEINER_ALS");
    if (textTeil.trim() !== "") {
      if (stack.length === 0) fehler.push("XML_TEXT_AUSSERHALB_ROOT");
      else stack[stack.length - 1].text += textTeil;
    }
    if (!m[0].startsWith("<!--")) {
      const istSchliess = m[0].startsWith("</");
      const tag = m[1];
      const attrRoh = m[2] || "";
      const selbst = m[3] === "/";
      if (selbst) fehler.push(`R008_SELF_CLOSING:${tag}`);
      const attrs = {};
      for (const am of attrRoh.matchAll(/\s+([A-Za-z0-9:_-]+)="([^"]*)"/g)) {
        if (am[2].trim() === "") fehler.push(`R008_EMPTY_ATTR:${tag}@${am[1]}`);
        attrs[am[1]] = xmlUnescape(am[2]);
      }
      if (istSchliess) {
        const oben = stack.pop();
        if (!oben || oben.tag !== tag) {
          fehler.push(`XML_TAG_MISMATCH:${tag}`);
        } else {
          if (oben.children.length === 0 && oben.text.trim() === "") {
            fehler.push(`R008_EMPTY_ELEMENT:${tag}`);
          }
          oben.text = xmlUnescape(oben.text);
        }
      } else {
        const node = { tag, attrs, children: [], text: "" };
        if (stack.length === 0) {
          if (root) fehler.push("XML_MEHRERE_ROOTS");
          root = node;
        } else {
          stack[stack.length - 1].children.push(node);
        }
        if (!selbst) stack.push(node);
      }
    }
    letzterIndex = reToken.lastIndex;
  }
  if (ohneProlog.slice(letzterIndex).trim() !== "") fehler.push("XML_NACH_ROOT_TEXT");
  if (stack.length !== 0) fehler.push(`XML_UNCLOSED:${stack.map((n) => n.tag).join(",")}`);
  return { root, fehler };
}

const child = (node, tag) => node?.children.find((c) => c.tag === tag) || null;
const children = (node, tag) => (node ? node.children.filter((c) => c.tag === tag) : []);
const textOf = (node, tag) => {
  const c = child(node, tag);
  return c ? c.text.trim() : "";
};

/** Parst einen Dezimalbetrag (`"-12.34"`) verlustfrei in BigInt-Cent. */
function dezimalZuCentBig(s) {
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(s || "").trim());
  if (!m) return null;
  const summe = BigInt(m[2]) * 100n + BigInt((m[3] || "").padEnd(2, "0"));
  return m[1] === "-" ? -summe : summe;
}

function prozentZuHundertstel(s) {
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(s || "").trim());
  if (!m) return null;
  const summe = BigInt(m[2]) * 100n + BigInt((m[3] || "").padEnd(2, "0"));
  return m[1] === "-" ? -summe : summe;
}

function steuerHalfUpBig(basisCent, satzH) {
  const neg = basisCent < 0n;
  const absB = neg ? -basisCent : basisCent;
  const absS = satzH < 0n ? -satzH : satzH;
  const erg = (absB * absS + 5000n) / 10000n;
  return neg && erg !== 0n ? -erg : erg;
}

const UBL_REIHENFOLGE = Object.freeze({
  Invoice: [
    "cbc:CustomizationID", "cbc:ProfileID", "cbc:ID", "cbc:IssueDate", "cbc:DueDate",
    "cbc:InvoiceTypeCode", "cbc:Note", "cbc:DocumentCurrencyCode", "cbc:BuyerReference",
    "cac:InvoicePeriod", "cac:OrderReference", "cac:BillingReference",
    "cac:ContractDocumentReference", "cac:AccountingSupplierParty",
    "cac:AccountingCustomerParty", "cac:PaymentMeans", "cac:PaymentTerms",
    "cac:AllowanceCharge", "cac:TaxTotal", "cac:LegalMonetaryTotal", "cac:InvoiceLine",
  ],
  CreditNote: [
    "cbc:CustomizationID", "cbc:ProfileID", "cbc:ID", "cbc:IssueDate",
    "cbc:CreditNoteTypeCode", "cbc:Note", "cbc:DocumentCurrencyCode", "cbc:BuyerReference",
    "cac:InvoicePeriod", "cac:OrderReference", "cac:BillingReference",
    "cac:ContractDocumentReference", "cac:AccountingSupplierParty",
    "cac:AccountingCustomerParty", "cac:PaymentMeans", "cac:PaymentTerms",
    "cac:AllowanceCharge", "cac:TaxTotal", "cac:LegalMonetaryTotal", "cac:CreditNoteLine",
  ],
  "cac:InvoicePeriod": ["cbc:StartDate", "cbc:EndDate", "cbc:DescriptionCode"],
  "cac:BillingReference": ["cac:InvoiceDocumentReference"],
  "cac:InvoiceDocumentReference": ["cbc:ID", "cbc:IssueDate"],
  "cac:ContractDocumentReference": ["cbc:ID"],
  "cac:AccountingSupplierParty": ["cac:Party"],
  "cac:AccountingCustomerParty": ["cac:Party"],
  "cac:Party": [
    "cbc:EndpointID", "cac:PartyIdentification", "cac:PartyName",
    "cac:PostalAddress", "cac:PartyTaxScheme", "cac:PartyLegalEntity", "cac:Contact",
  ],
  "cac:PartyIdentification": ["cbc:ID"],
  "cac:PostalAddress": [
    "cbc:StreetName", "cbc:AdditionalStreetName", "cbc:CityName",
    "cbc:PostalZone", "cbc:CountrySubentity", "cac:AddressLine", "cac:Country",
  ],
  "cac:Country": ["cbc:IdentificationCode"],
  "cac:PartyTaxScheme": ["cbc:CompanyID", "cac:TaxScheme"],
  "cac:TaxScheme": ["cbc:ID"],
  "cac:PartyLegalEntity": ["cbc:RegistrationName", "cbc:CompanyID"],
  "cac:Contact": ["cbc:Name", "cbc:Telephone", "cbc:ElectronicMail"],
  "cac:PaymentMeans": [
    "cbc:PaymentMeansCode", "cbc:PaymentID", "cac:CardAccount",
    "cac:PayerFinancialAccount", "cac:PayeeFinancialAccount", "cac:PaymentMandate",
  ],
  "cac:PayeeFinancialAccount": ["cbc:ID", "cbc:Name", "cac:FinancialInstitutionBranch"],
  "cac:FinancialInstitutionBranch": ["cbc:ID"],
  "cac:PaymentMandate": ["cbc:ID", "cac:PayerFinancialAccount"],
  "cac:PayerFinancialAccount": ["cbc:ID"],
  "cac:PaymentTerms": ["cbc:Note"],
  "cac:AllowanceCharge": [
    "cbc:ChargeIndicator", "cbc:AllowanceChargeReasonCode", "cbc:AllowanceChargeReason",
    "cbc:MultiplierFactorNumeric", "cbc:Amount", "cbc:BaseAmount", "cac:TaxCategory",
  ],
  "cac:TaxCategory": [
    "cbc:ID", "cbc:Percent", "cbc:TaxExemptionReasonCode", "cbc:TaxExemptionReason", "cac:TaxScheme",
  ],
  "cac:ClassifiedTaxCategory": ["cbc:ID", "cbc:Percent", "cac:TaxScheme"],
  "cac:TaxTotal": ["cbc:TaxAmount", "cac:TaxSubtotal"],
  "cac:TaxSubtotal": ["cbc:TaxableAmount", "cbc:TaxAmount", "cac:TaxCategory"],
  "cac:LegalMonetaryTotal": [
    "cbc:LineExtensionAmount", "cbc:TaxExclusiveAmount", "cbc:TaxInclusiveAmount",
    "cbc:AllowanceTotalAmount", "cbc:ChargeTotalAmount", "cbc:PrepaidAmount",
    "cbc:PayableRoundingAmount", "cbc:PayableAmount",
  ],
  "cac:InvoiceLine": [
    "cbc:ID", "cbc:Note", "cbc:InvoicedQuantity", "cbc:LineExtensionAmount",
    "cac:InvoicePeriod", "cac:AllowanceCharge", "cac:Item", "cac:Price",
  ],
  "cac:CreditNoteLine": [
    "cbc:ID", "cbc:Note", "cbc:CreditedQuantity", "cbc:LineExtensionAmount",
    "cac:InvoicePeriod", "cac:AllowanceCharge", "cac:Item", "cac:Price",
  ],
  "cac:Item": ["cbc:Description", "cbc:Name", "cac:ClassifiedTaxCategory"],
  "cac:Price": ["cbc:PriceAmount", "cbc:BaseQuantity"],
});

function pruefeReihenfolgeRekursiv(node, fehler) {
  const schema = UBL_REIHENFOLGE[node.tag];
  if (schema) {
    let maxIdx = -1;
    for (const c of node.children) {
      const idx = schema.indexOf(c.tag);
      if (idx === -1) {
        fehler.push(`UBL_XSD_UNERWARTET:${node.tag}>${c.tag}`);
      } else if (idx < maxIdx) {
        fehler.push(`UBL_XSD_ORDER:${node.tag}>${c.tag}`);
      } else {
        maxIdx = idx;
      }
    }
  }
  for (const c of node.children) pruefeReihenfolgeRekursiv(c, fehler);
}

/**
 * Strenger lokaler EN-16931 / XRechnung-3.0-UBL-2.1-Offline-Validator.
 * Prüft XSD-Elementreihenfolge, UBL-CR-015, BR-DE-1..31 (soweit anwendbar),
 * BR-CO-09/10..26, BR-S/Z/E/AE, BR-25/27/62/63 und R008 ohne Fremdlibs.
 */
function validiereXRechnungOffline(xml) {
  const parsed = parseXmlStrict(xml);
  const fehler = [...parsed.fehler];
  const root = parsed.root;
  if (!root) return { ok: false, fehler };

  const istInvoice = root.tag === "Invoice";
  const istCreditNote = root.tag === "CreditNote";
  if (!istInvoice && !istCreditNote) {
    fehler.push(`UBL_ROOT_UNGUELTIG:${root.tag}`);
    return { ok: false, fehler };
  }
  const sollNs = istInvoice
    ? "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
    : "urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2";
  if (root.attrs.xmlns !== sollNs) fehler.push("UBL_NS_ROOT_UNGUELTIG");

  pruefeReihenfolgeRekursiv(root, fehler);

  // UBL-CR-015
  const period = child(root, "cac:InvoicePeriod");
  if (period) {
    if (child(period, "cbc:Description")) fehler.push("UBL-CR-015: InvoicePeriod/Description verboten");
    const sd = textOf(period, "cbc:StartDate");
    const ed = textOf(period, "cbc:EndDate");
    if (sd && ed && sd > ed) fehler.push("BR-CO-19: StartDate > EndDate");
  }

  // BR-DE-21, BR-DE-17, BR-DE-15, BR-2
  if (textOf(root, "cbc:CustomizationID") !== XR30_CUSTOMIZATION_ID) fehler.push("BR-DE-21: CustomizationID");
  if (!textOf(root, "cbc:ID")) fehler.push("BR-2: BT-1 ID fehlt");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(textOf(root, "cbc:IssueDate"))) fehler.push("BT-2: IssueDate ungültig");
  const typeCode = textOf(root, istInvoice ? "cbc:InvoiceTypeCode" : "cbc:CreditNoteTypeCode");
  if (!["380", "381", "384"].includes(typeCode)) fehler.push(`BR-DE-17: ungültiger TypeCode ${typeCode}`);
  if (istInvoice && typeCode === "384" && !child(root, "cac:BillingReference")) {
    fehler.push("BR-DE-26: BillingReference fehlt bei 384");
  }
  if (!textOf(root, "cbc:DocumentCurrencyCode")) fehler.push("BR-5: DocumentCurrencyCode fehlt");
  if (!textOf(root, "cbc:BuyerReference")) fehler.push("BR-DE-15: BuyerReference (BT-10) fehlt");

  // Seller (BR-DE-2..7, BR-DE-16, BR-DE-27/28, BR-CO-09, BR-CO-26, BR-62)
  const seller = child(child(root, "cac:AccountingSupplierParty"), "cac:Party");
  if (!seller) fehler.push("BR-6: AccountingSupplierParty/Party fehlt");
  else {
    const sep = child(seller, "cbc:EndpointID");
    if (!sep || !sep.attrs.schemeID || !sep.text.trim()) fehler.push("BR-62: Seller EndpointID (BT-34) fehlt");
    const sAdr = child(seller, "cac:PostalAddress");
    if (!textOf(sAdr, "cbc:CityName")) fehler.push("BR-DE-3: Seller CityName (BT-37) fehlt");
    if (!textOf(sAdr, "cbc:PostalZone")) fehler.push("BR-DE-4: Seller PostalZone (BT-38) fehlt");
    if (!textOf(child(sAdr, "cac:Country"), "cbc:IdentificationCode")) fehler.push("BR-9: Seller CountryCode (BT-40) fehlt");
    const taxSchemes = children(seller, "cac:PartyTaxScheme");
    if (taxSchemes.length === 0) fehler.push("BR-DE-16: PartyTaxScheme (BT-31/BT-32) fehlt");
    let hatSellerId = false;
    for (const pts of taxSchemes) {
      const schemeId = textOf(child(pts, "cac:TaxScheme"), "cbc:ID");
      const compId = textOf(pts, "cbc:CompanyID");
      if (compId) hatSellerId = true;
      if (schemeId === "VAT" && !/^[A-Z]{2}[0-9A-Z+*]{2,12}$/.test(compId)) {
        fehler.push(`BR-CO-09: Seller VAT ID ungültig (${compId})`);
      }
    }
    if (!hatSellerId && !child(seller, "cac:PartyIdentification") && !textOf(child(seller, "cac:PartyLegalEntity"), "cbc:CompanyID")) {
      fehler.push("BR-CO-26: Verkäuferkennung (BT-29/30/31) fehlt");
    }
    if (!textOf(child(seller, "cac:PartyLegalEntity"), "cbc:RegistrationName")) {
      fehler.push("BR-6: Seller RegistrationName fehlt");
    }
    const contact = child(seller, "cac:Contact");
    if (!contact) fehler.push("BR-DE-2: Seller Contact (BG-6) fehlt");
    else {
      if (!textOf(contact, "cbc:Name")) fehler.push("BR-DE-5: Contact/Name (BT-41) fehlt");
      const tel = textOf(contact, "cbc:Telephone");
      if (!tel) fehler.push("BR-DE-6: Contact/Telephone (BT-42) fehlt");
      else if ((tel.match(/\d/g) || []).length < 3) fehler.push("BR-DE-27: Telefon < 3 Ziffern");
      const mail = textOf(contact, "cbc:ElectronicMail");
      if (!mail) fehler.push("BR-DE-7: Contact/ElectronicMail (BT-43) fehlt");
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) fehler.push("BR-DE-28: E-Mail ungültig");
    }
  }

  // Buyer (BR-DE-8, BR-DE-9, BR-7, BR-11, BR-63)
  const buyer = child(child(root, "cac:AccountingCustomerParty"), "cac:Party");
  if (!buyer) fehler.push("BR-7: AccountingCustomerParty/Party fehlt");
  else {
    const bep = child(buyer, "cbc:EndpointID");
    if (!bep || !bep.attrs.schemeID || !bep.text.trim()) fehler.push("BR-63: Buyer EndpointID (BT-49) fehlt");
    const bAdr = child(buyer, "cac:PostalAddress");
    if (!textOf(bAdr, "cbc:CityName")) fehler.push("BR-DE-8: Buyer CityName (BT-52) fehlt");
    if (!textOf(bAdr, "cbc:PostalZone")) fehler.push("BR-DE-9: Buyer PostalZone (BT-53) fehlt");
    if (!textOf(child(bAdr, "cac:Country"), "cbc:IdentificationCode")) fehler.push("BR-11: Buyer CountryCode (BT-55) fehlt");
    if (!textOf(child(buyer, "cac:PartyLegalEntity"), "cbc:RegistrationName")) {
      fehler.push("BR-7: Buyer RegistrationName fehlt");
    }
  }

  // PaymentMeans (BR-DE-1, BR-DE-19, BR-DE-20, BR-DE-23-a/b, BR-DE-25-a/b, BR-DE-30, BR-DE-31)
  const pm = child(root, "cac:PaymentMeans");
  if (!pm) fehler.push("BR-DE-1: PaymentMeans (BG-16) fehlt");
  else {
    const code = textOf(pm, "cbc:PaymentMeansCode");
    const payee = child(pm, "cac:PayeeFinancialAccount");
    const mandate = child(pm, "cac:PaymentMandate");
    if (code === "58" || code === "30") {
      if (!payee || !textOf(payee, "cbc:ID")) fehler.push("BR-DE-23-a: PayeeFinancialAccount fehlt");
      else if (code === "58" && !ibanNormalisieren(textOf(payee, "cbc:ID"))) fehler.push("BR-DE-19: Payee IBAN ungültig");
      if (mandate) fehler.push("BR-DE-23-b: PaymentMandate bei Überweisung verboten");
    } else if (code === "59") {
      if (!mandate || !textOf(mandate, "cbc:ID")) fehler.push("BR-DE-25-a: PaymentMandate/ID fehlt");
      if (payee) fehler.push("BR-DE-25-b: PayeeFinancialAccount bei Lastschrift verboten");
      const credIdNode = children(seller, "cac:PartyIdentification").find(
        (pi) => child(pi, "cbc:ID")?.attrs.schemeID === "SEPA",
      );
      if (!credIdNode || !textOf(credIdNode, "cbc:ID")) fehler.push("BR-DE-30: SEPA-Gläubiger-ID (BT-90) fehlt");
      const debtorIban = textOf(child(mandate, "cac:PayerFinancialAccount"), "cbc:ID");
      if (!debtorIban) fehler.push("BR-DE-31: Schuldner-IBAN (BT-91) fehlt");
      else if (!ibanNormalisieren(debtorIban)) fehler.push("BR-DE-20: Schuldner-IBAN ungültig");
    }
  }

  // Lines & Allowances (BR-16, BR-25, BR-27, BR-CO-10..17, BR-S/Z/E/AE)
  const lineTag = istInvoice ? "cac:InvoiceLine" : "cac:CreditNoteLine";
  const lines = children(root, lineTag);
  if (lines.length === 0) fehler.push("BR-16: keine Positionen vorhanden");
  let sumLinesCent = 0n;
  /** @type {Map<string, bigint>} */
  const basisNachKat = new Map();

  for (const ln of lines) {
    const lineNet = dezimalZuCentBig(textOf(ln, "cbc:LineExtensionAmount"));
    if (lineNet === null) fehler.push("BR-24: LineExtensionAmount ungültig");
    else sumLinesCent += lineNet;
    const item = child(ln, "cac:Item");
    if (!textOf(item, "cbc:Name")) fehler.push("BR-25: Item/Name (BT-153) fehlt");
    const ctc = child(item, "cac:ClassifiedTaxCategory");
    const catId = textOf(ctc, "cbc:ID");
    const pct = prozentZuHundertstel(textOf(ctc, "cbc:Percent"));
    if (!catId || pct === null) fehler.push("BR-DE-14: ClassifiedTaxCategory ID/Percent fehlt");
    else {
      if (catId === "S" && pct <= 0n) fehler.push("BR-S-05: S mit Percent <= 0");
      if (["Z", "E", "AE"].includes(catId) && pct !== 0n) fehler.push(`BR-${catId}-05: ${catId} mit Percent != 0`);
      if (textOf(child(ctc, "cac:TaxScheme"), "cbc:ID") !== "VAT") fehler.push("TaxScheme muss VAT sein");
      const key = `${catId}:${pct.toString()}`;
      basisNachKat.set(key, (basisNachKat.get(key) || 0n) + (lineNet || 0n));
    }
    const priceAmt = dezimalZuCentBig(textOf(child(ln, "cac:Price"), "cbc:PriceAmount"));
    if (priceAmt === null || priceAmt < 0n) fehler.push("BR-27: PriceAmount negativ oder ungültig");
  }

  let sumAllowCent = 0n;
  let sumChargeCent = 0n;
  for (const ac of children(root, "cac:AllowanceCharge")) {
    const isCharge = textOf(ac, "cbc:ChargeIndicator") === "true";
    const amt = dezimalZuCentBig(textOf(ac, "cbc:Amount"));
    if (amt === null || amt < 0n) fehler.push("AC: Amount ungültig");
    else if (isCharge) sumChargeCent += amt;
    else sumAllowCent += amt;
    const tc = child(ac, "cac:TaxCategory");
    const catId = textOf(tc, "cbc:ID");
    const pct = prozentZuHundertstel(textOf(tc, "cbc:Percent"));
    if (!catId || pct === null) fehler.push("BR-DE-14: AllowanceCharge TaxCategory ID/Percent fehlt");
    else {
      const key = `${catId}:${pct.toString()}`;
      basisNachKat.set(key, (basisNachKat.get(key) || 0n) + (isCharge ? (amt || 0n) : -(amt || 0n)));
    }
    if (textOf(child(tc, "cac:TaxScheme"), "cbc:ID") !== "VAT") fehler.push("AC: TaxScheme muss VAT sein");
  }

  // TaxTotal & TaxSubtotals (BR-CO-14, BR-CO-17, BR-CO-18, BR-S/Z/E/AE-08/10)
  const taxTotal = child(root, "cac:TaxTotal");
  const totalTaxCent = dezimalZuCentBig(textOf(taxTotal, "cbc:TaxAmount"));
  const subtotals = children(taxTotal, "cac:TaxSubtotal");
  if (subtotals.length === 0) fehler.push("BR-CO-18: TaxSubtotal fehlt");
  let sumSubTaxCent = 0n;
  const geseheneKeys = new Set();

  for (const st of subtotals) {
    const taxable = dezimalZuCentBig(textOf(st, "cbc:TaxableAmount"));
    const taxAmt = dezimalZuCentBig(textOf(st, "cbc:TaxAmount"));
    const tc = child(st, "cac:TaxCategory");
    const catId = textOf(tc, "cbc:ID");
    const pctRaw = textOf(tc, "cbc:Percent");
    const pct = prozentZuHundertstel(pctRaw);
    const reason = textOf(tc, "cbc:TaxExemptionReason") || textOf(tc, "cbc:TaxExemptionReasonCode");
    if (pctRaw === "" || pct === null) fehler.push("BR-DE-14: TaxSubtotal Percent fehlt");
    if (textOf(child(tc, "cac:TaxScheme"), "cbc:ID") !== "VAT") fehler.push("TaxSubtotal: TaxScheme muss VAT sein");
    if (taxable !== null && taxAmt !== null && pct !== null) {
      sumSubTaxCent += taxAmt;
      const erwartet = steuerHalfUpBig(taxable, pct);
      if (taxAmt !== erwartet) fehler.push(`BR-CO-17: TaxAmount ${taxAmt} != ${erwartet}`);
      const key = `${catId}:${pct.toString()}`;
      geseheneKeys.add(key);
      if (basisNachKat.get(key) !== taxable) {
        fehler.push(`BR-${catId}-08: TaxableAmount ${taxable} != Basis ${basisNachKat.get(key)}`);
      }
      if (catId === "S" && pct <= 0n) fehler.push("BR-S-05: S muss Percent > 0 haben");
      if (catId === "S" && reason) fehler.push("BR-S-10: S darf keinen ExemptionReason haben");
      if (catId === "Z" && pct !== 0n) fehler.push("BR-Z-05: Z muss Percent == 0 haben");
      if (catId === "Z" && reason) fehler.push("BR-Z-10: Z darf keinen ExemptionReason haben");
      if (catId === "E" && pct !== 0n) fehler.push("BR-E-05: E muss Percent == 0 haben");
      if (catId === "E" && !reason) fehler.push("BR-E-10: E braucht ExemptionReason/Code");
      if (catId === "AE" && pct !== 0n) fehler.push("BR-AE-05: AE muss Percent == 0 haben");
      if (catId === "AE" && !reason) fehler.push("BR-AE-10: AE braucht ExemptionReason/Code");
    }
  }
  for (const key of basisNachKat.keys()) {
    if (!geseheneKeys.has(key)) fehler.push(`BR-CO-18: fehlende Steuergruppe ${key}`);
  }
  if (totalTaxCent === null || totalTaxCent !== sumSubTaxCent) {
    fehler.push(`BR-CO-14: TaxTotal ${totalTaxCent} != Summe Subtotals ${sumSubTaxCent}`);
  }

  // LegalMonetaryTotal (BR-CO-10, 13, 15, 16, 25)
  const lmt = child(root, "cac:LegalMonetaryTotal");
  const lineExt = dezimalZuCentBig(textOf(lmt, "cbc:LineExtensionAmount"));
  const taxExcl = dezimalZuCentBig(textOf(lmt, "cbc:TaxExclusiveAmount"));
  const taxIncl = dezimalZuCentBig(textOf(lmt, "cbc:TaxInclusiveAmount"));
  const allowTotal = dezimalZuCentBig(textOf(lmt, "cbc:AllowanceTotalAmount") || "0");
  const chargeTotal = dezimalZuCentBig(textOf(lmt, "cbc:ChargeTotalAmount") || "0");
  const prepaid = dezimalZuCentBig(textOf(lmt, "cbc:PrepaidAmount") || "0");
  const rounding = dezimalZuCentBig(textOf(lmt, "cbc:PayableRoundingAmount") || "0");
  const payable = dezimalZuCentBig(textOf(lmt, "cbc:PayableAmount"));

  if (lineExt !== sumLinesCent) fehler.push(`BR-CO-10: ${lineExt} != ${sumLinesCent}`);
  if (taxExcl !== sumLinesCent - allowTotal + chargeTotal) fehler.push("BR-CO-13: TaxExclusiveAmount");
  if (allowTotal !== sumAllowCent) fehler.push("BR-CO-11: AllowanceTotalAmount");
  if (chargeTotal !== sumChargeCent) fehler.push("BR-CO-12: ChargeTotalAmount");
  if (taxIncl !== (taxExcl ?? 0n) + (totalTaxCent ?? 0n)) fehler.push("BR-CO-15: TaxInclusiveAmount");
  if (payable !== (taxIncl ?? 0n) - (prepaid ?? 0n) + (rounding ?? 0n)) fehler.push("BR-CO-16: PayableAmount");
  if (istInvoice && (payable ?? 0n) > 0n && !textOf(root, "cbc:DueDate") && !textOf(child(root, "cac:PaymentTerms"), "cbc:Note")) {
    fehler.push("BR-CO-25: DueDate oder PaymentTerms fehlt");
  }

  return { ok: fehler.length === 0, fehler };
}

function basisRechnung(overrides = {}) {
  return {
    nummer: "TEST-2027-003301",
    datum: "2027-02-01",
    faellig: "2027-02-15",
    zeitraum: "2027-02-01 bis 2027-02-28",
    monat: "2027-02",
    mandant: "Klinik Synthetik Nord GmbH",
    mandantId: "m-w33",
    vertragId: "VT-2027-0033",
    empfaengerEmail: "rechnung@example.invalid",
    strasse: "Klinikweg 2",
    plz: "20095",
    ort: "Hamburg",
    land: "DE",
    istTestrechnung: false,
    status: "offen",
    positionen: [{ text: "Tarif Business Februar 2027", menge: "1", einzelCent: 15900, steuersatz: 19 }],
    ...overrides,
    betreiber: {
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
      ...(overrides.betreiber || {}),
    },
  };
}

describe("W33-XR-COMMERCE: Offline EN 16931 / XRechnung 3.0 UBL 2.1 Vollprüfung", () => {
  it("besteht vollständige XSD-Reihenfolge, UBL-CR-015, BR-DE-1..31 & BR-CO-09..26 für Invoice 380 (19%/7%/0% Mischrechnung) & BT-12", () => {
    const erg = xrechnungXmlErzeugen(basisRechnung({
      rabattCent: 100,
      rabattText: "Treuerabatt 2027",
      positionen: [
        { text: "Tarif Business (19 %)", menge: "1", einzelCent: 15900, steuersatz: 19 },
        { text: "Fachliteratur-Beilage (7 %)", menge: "2", einzelCent: 1000, steuersatz: 7 },
        { text: "Nullsatz-Position (Z)", menge: "1", einzelCent: 5000, steuersatz: 0 },
        { text: "Aktionsgutschrift (19 %)", menge: "1", einzelCent: -1000, steuersatz: 19 },
      ],
    }), { strict: true });

    expect(erg.en16931).toEqual({ ok: true, fehlend: [] });
    expect(erg.xml).toContain("<cac:ContractDocumentReference>\n    <cbc:ID>VT-2027-0033</cbc:ID>\n  </cac:ContractDocumentReference>");
    expect(erg.xml).toContain("<cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>");
    expect(erg.xml).toContain("<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>");
    expect(erg.xml).not.toContain("<cac:TaxScheme><cbc:ID>FC</cbc:ID></cac:TaxScheme>");
    expect(erg.xml).toContain(KONFORMITAETS_HINWEIS);
    expect(erg.xml).not.toContain("<cbc:Description>");
    expect(validiereXRechnungOffline(erg.xml)).toEqual({ ok: true, fehler: [] });
  });

  it("besteht XSD-Reihenfolge & EN-16931-Regeln für CreditNote 381 (negativ normiert + Mischsätze + BT-12)", () => {
    const cn = xrechnungXmlErzeugen(basisRechnung({
      art: "storno",
      bezug: "TEST-2027-003300",
      faellig: "",
      positionen: [
        { text: "Storno Tarif Business (19 %)", menge: "1", einzelCent: -15900, steuersatz: 19 },
        { text: "Storno Ermäßigt (7 %)", menge: "1", einzelCent: -150, steuersatz: 7 },
        { text: "Storno Nullsatz (0 %)", menge: "1", einzelCent: -2000, steuersatz: 0 },
      ],
    }), { strict: true });

    expect(cn.xml).toContain("<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>");
    expect(cn.xml).toContain("<cac:ContractDocumentReference>\n    <cbc:ID>VT-2027-0033</cbc:ID>\n  </cac:ContractDocumentReference>");
    expect(cn.xml).not.toContain("<cbc:DueDate>");
    expect(cn.xml).not.toContain("<cac:PaymentTerms>");
    // 15900 * 0.19 = 3021, 150 * 0.07 = 10.5 -> 11, summe = 3032
    expect(cn.summen).toEqual({
      zeilenSumme: "180.50",
      rabatt: "0.00",
      netto: "180.50",
      steuer: "30.32",
      brutto: "210.82",
    });
    expect(validiereXRechnungOffline(cn.xml)).toEqual({ ok: true, fehler: [] });

    // CreditNote mit inkonsistentem nettoCent wird ebenfalls fail-closed abgewiesen (BR-CO-13)
    expect(() => xrechnungXmlErzeugen(basisRechnung({
      art: "storno",
      bezug: "TEST-2027-003300",
      nettoCent: -10000,
      steuerCent: -1900,
      bruttoCent: -11900,
      positionen: [{ text: "Abweichende Position", menge: "1", einzelCent: -15900, steuersatz: 19 }],
    }), { strict: true })).toThrow(XRechnungValidierungsFehler);
  });

  it("prüft BR-S/Z/E/AE, BR-CO-09, BR-25 (kein leeres Item/Name), BIC-Syntax und Steuersatz-Grenzen", () => {
    // Reverse Charge AE (0 %) mit VATEX-EU-AE (BR-AE-10) und BT-48 Empfänger-USt-IdNr.
    const ae = xrechnungXmlErzeugen(basisRechnung({
      empfaengerUstId: "ATU12345678",
      steuerBefreiungsGrund: "Steuerschuldumkehr gemäß § 13b UStG",
      positionen: [{ text: "EU-B2B SaaS", menge: "1", einzelCent: 10000, steuersatz: 0, steuerKategorie: "AE" }],
    }), { strict: true });
    expect(ae.xml).toContain("<cbc:CompanyID>ATU12345678</cbc:CompanyID>");
    expect(ae.xml).toContain("<cbc:TaxExemptionReasonCode>VATEX-EU-AE</cbc:TaxExemptionReasonCode>");
    expect(ae.xml).toContain("<cbc:TaxExemptionReason>Steuerschuldumkehr gemäß § 13b UStG</cbc:TaxExemptionReason>");
    expect(validiereXRechnungOffline(ae.xml)).toEqual({ ok: true, fehler: [] });

    // Kategorie E ohne § 19 und ohne Grund/Code -> fail-closed (BR-E-10)
    let errE = null;
    try {
      xrechnungXmlErzeugen(basisRechnung({
        positionen: [{ text: "Befreite Leistung", menge: "1", einzelCent: 10000, steuersatz: 0, steuerKategorie: "E" }],
      }), { strict: true });
    } catch (e) {
      errE = e;
    }
    expect(errE).toBeInstanceOf(XRechnungValidierungsFehler);
    expect(errE.fehlend).toEqual(expect.arrayContaining([expect.stringContaining("BR-E-10")]));

    // BR-CO-09: USt-IdNr. ohne ISO-2-Präfix -> fail-closed; Leerzeichen/Kleinschreibung -> normalisiert
    expect(() => xrechnungXmlErzeugen(basisRechnung({
      betreiber: { ustId: "123456789", steuernummer: "" },
    }), { strict: true })).toThrow(XRechnungValidierungsFehler);
    const normUst = xrechnungXmlErzeugen(basisRechnung({
      betreiber: { ustId: "de 123 456 789" },
    }), { strict: true });
    expect(normUst.xml).toContain("<cbc:CompanyID>DE123456789</cbc:CompanyID>");
    expect(validiereXRechnungOffline(normUst.xml)).toEqual({ ok: true, fehler: [] });

    // Ungültige BIC -> fail-closed (BT-86)
    expect(() => xrechnungXmlErzeugen(basisRechnung({
      betreiber: { bic: "UNGUELTIG" },
    }), { strict: true })).toThrow(XRechnungValidierungsFehler);

    // Negativer Steuersatz / > 100 % / Kategoriewiderspruch -> fail-closed
    for (const badPos of [
      { text: "Negativsatz", menge: "1", einzelCent: 1000, steuersatz: -19 },
      { text: "Zu hoher Satz", menge: "1", einzelCent: 1000, steuersatz: 120 },
      { text: "S mit 0%", menge: "1", einzelCent: 1000, steuersatz: 0, steuerKategorie: "S" },
      { text: "Z mit 19%", menge: "1", einzelCent: 1000, steuersatz: 19, steuerKategorie: "Z" },
      { text: "Unbekannte Kat", menge: "1", einzelCent: 1000, steuersatz: 0, steuerKategorie: "XX" },
    ]) {
      expect(() => xrechnungXmlErzeugen(basisRechnung({ positionen: [badPos] }), { strict: true }), badPos.text)
        .toThrow(XRechnungValidierungsFehler);
    }

    // BR-25 / R008: whitespace-only Positionstext erzeugt im Entwurf kein leeres <cbc:Name></cbc:Name>
    const wsPosEntwurf = xrechnungXmlErzeugen(basisRechnung({
      istTestrechnung: true,
      positionen: [{ text: "   ", menge: "1", einzelCent: 1000, steuersatz: 19 }],
    }));
    expect(wsPosEntwurf.en16931.ok).toBe(false);
    expect(wsPosEntwurf.xml).toContain("<cbc:Name>Position 1</cbc:Name>");
    expect(validiereXRechnungOffline(wsPosEntwurf.xml)).toEqual({ ok: true, fehler: [] });
  });

  it("prüft SEPA-Lastschrift (59), BT-89/90/91, pain.008.001.08-Vorschau, Sonderzeichen-Escaping & 0 Cent-Drift", () => {
    // sepaEinzug: true ohne mandatsRef -> fail-closed (BR-DE-25-a / BR-DE-30 / BR-DE-31)
    let errSepa = null;
    try {
      xrechnungXmlErzeugen(basisRechnung({
        sepaEinzug: true,
        mandatsRef: "",
        schuldnerIban: "",
        betreiber: { glaeubigerId: "" },
      }), { strict: true });
    } catch (e) {
      errSepa = e;
    }
    expect(errSepa).toBeInstanceOf(XRechnungValidierungsFehler);
    expect(errSepa.fehlend).toEqual(expect.arrayContaining([
      expect.stringContaining("BR-DE-25-a"),
      expect.stringContaining("BR-DE-30"),
      expect.stringContaining("BR-DE-31"),
    ]));

    // Gültiges SEPA-Lastschrift-Mandat + Sonderzeichen-Escaping + Umlaute + Euro
    const sonder = xrechnungXmlErzeugen(basisRechnung({
      mandant: 'Klinik "A & B" <Nord> \'Test\' — €',
      mandatsRef: "MREF-W33-001",
      schuldnerIban: SYNTH_IBAN_BUYER,
      positionen: [{ text: 'Lizenz "Pro" & Pflege <2027> \'Sonder\' €', menge: "1", einzelCent: 10000, steuersatz: 19 }],
    }), { strict: true });
    expect(sonder.xml).toContain("<cbc:PaymentMeansCode>59</cbc:PaymentMeansCode>");
    expect(sonder.xml).not.toContain("<cac:PayeeFinancialAccount>");
    expect(sonder.xml).toContain("&amp;");
    expect(sonder.xml).toContain("&lt;2027&gt;");
    expect(sonder.xml).toContain("&quot;Pro&quot;");
    expect(sonder.xml).toContain("&#39;Sonder&#39;");
    expect(validiereXRechnungOffline(sonder.xml)).toEqual({ ok: true, fehler: [] });

    // pain.008.001.08 synthetische Vorschau bleibt XML-sauber und strikt auf Live-Sperren
    const pain08 = sepaPain008VorschauXml({
      nurSynthetischeVorschau: true,
      schemaVersion: "pain.008.001.08",
      nachrichtenId: "MSG-W33-001",
      zahlungsInfoId: "PMT-W33-001",
      mandatReferenz: "MREF-W33-001",
      endeZuEndeId: "E2E-W33-001",
      erstellungsZeitIso: "2027-02-01T08:00:00Z",
      unterschriftsDatum: "2027-01-15",
      faelligkeitsDatum: "2027-02-15",
      betragCent: 18921,
      glaeubigerName: "CENTRIC & Testbetrieb",
      glaeubigerIban: SYNTH_IBAN_SELLER,
      glaeubigerBic: "COBADEFFXXX",
      glaeubigerId: SYNTH_GID,
      glaeubigerAdresse: { strtNm: "Teststraße", bldgNb: "1", pstCd: "28195", twnNm: "Bremen", ctry: "DE" },
      schuldnerName: "Klinik Nord",
      schuldnerIban: SYNTH_IBAN_BUYER,
      schuldnerAdresse: { strtNm: "Klinikweg", bldgNb: "2", pstCd: "20095", twnNm: "Hamburg", ctry: "DE" },
      verwendungszweck: "Rechnung TEST-2027-003301",
    });
    expect(pain08.ok).toBe(true);
    expect(pain08.liveZahlungFreigegeben).toBe(false);
    expect(pain08.autoEinzugErlaubt).toBe(false);
    expect(parseXmlStrict(pain08.xml).fehler).toEqual([]);

    // 0 Cent-Drift: Half-Up-Grenzfälle + Großbetrag (10 Mrd. EUR) + 3 Steuergruppen mit ungeradem Rabatt
    const drift = xrechnungXmlErzeugen(basisRechnung({
      rabattCent: 100,
      positionen: [
        { text: "19% A", menge: "1", einzelCent: 10000, steuersatz: 19 },
        { text: "7% B", menge: "1", einzelCent: 10000, steuersatz: 7 },
        { text: "0% C", menge: "1", einzelCent: 10000, steuersatz: 0 },
      ],
    }), { strict: true });
    // Rabatt 100 -> 34 / 33 / 33; Basen 9966 / 9967 / 9967; Steuern 1894 / 698 / 0 -> 2592
    expect(drift.summen).toEqual({
      zeilenSumme: "300.00",
      rabatt: "1.00",
      netto: "299.00",
      steuer: "25.92",
      brutto: "324.92",
    });
    expect(validiereXRechnungOffline(drift.xml)).toEqual({ ok: true, fehler: [] });

    const maxStrict = xrechnungXmlErzeugen(basisRechnung({
      positionen: [{ text: "Höchstbetrag", menge: "1", einzelCent: 800_000_000, steuersatz: 19 }],
    }), { strict: true });
    expect(maxStrict.summen.steuer).toBe("1520000.00");
    expect(maxStrict.summen.brutto).toBe("9520000.00");
    expect(validiereXRechnungOffline(maxStrict.xml)).toEqual({ ok: true, fehler: [] });

    const gross = xrechnungXmlErzeugen(basisRechnung({
      istTestrechnung: true,
      positionen: [{ text: "Großbetrag BigInt-Prüfung", menge: "1", einzelCent: 1_000_000_000_000, steuersatz: 19 }],
    }));
    expect(gross.summen.brutto).toBe("11900000000.00");
    expect(validiereXRechnungOffline(gross.xml)).toEqual({ ok: true, fehler: [] });
  });

  it("erkennt sämtliche gezielten Negativ-Mutationen im Offline-Validator (Selbsttest)", () => {
    const okXml = xrechnungXmlErzeugen(basisRechnung(), { strict: true }).xml;
    expect(validiereXRechnungOffline(okXml)).toEqual({ ok: true, fehler: [] });

    const mutationen = [
      ["UBL_XSD_ORDER", okXml.replace(
        "<cbc:IssueDate>2027-02-01</cbc:IssueDate>\n  <cbc:DueDate>2027-02-15</cbc:DueDate>",
        "<cbc:DueDate>2027-02-15</cbc:DueDate>\n  <cbc:IssueDate>2027-02-01</cbc:IssueDate>",
      )],
      ["UBL-CR-015", okXml.replace("</cac:InvoicePeriod>", "    <cbc:Description>Monat</cbc:Description>\n  </cac:InvoicePeriod>")],
      ["BR-CO-09", okXml.replace("<cbc:CompanyID>DE123456789</cbc:CompanyID>", "<cbc:CompanyID>123456789</cbc:CompanyID>")],
      ["BR-CO-10", okXml.replace('<cbc:LineExtensionAmount currencyID="EUR">159.00</cbc:LineExtensionAmount>\n    <cbc:TaxExclusiveAmount', '<cbc:LineExtensionAmount currencyID="EUR">159.01</cbc:LineExtensionAmount>\n    <cbc:TaxExclusiveAmount')],
      ["BR-CO-14", okXml.replace('<cac:TaxTotal>\n    <cbc:TaxAmount currencyID="EUR">30.21</cbc:TaxAmount>', '<cac:TaxTotal>\n    <cbc:TaxAmount currencyID="EUR">30.22</cbc:TaxAmount>')],
      ["BR-CO-15", okXml.replace('<cbc:TaxInclusiveAmount currencyID="EUR">189.21</cbc:TaxInclusiveAmount>', '<cbc:TaxInclusiveAmount currencyID="EUR">189.22</cbc:TaxInclusiveAmount>')],
      ["BR-CO-16", okXml.replace('<cbc:PayableAmount currencyID="EUR">189.21</cbc:PayableAmount>', '<cbc:PayableAmount currencyID="EUR">189.20</cbc:PayableAmount>')],
      ["BR-DE-15", okXml.replace("<cbc:BuyerReference>VT-2027-0033</cbc:BuyerReference>\n", "")],
      ["BR-DE-21", okXml.replace(XR30_CUSTOMIZATION_ID, "urn:invalid:profile")],
      ["BR-62", okXml.replace(/<cbc:EndpointID schemeID="EM">abrechnung@example\.invalid<\/cbc:EndpointID>\n/, "")],
      ["BR-63", okXml.replace(/<cbc:EndpointID schemeID="EM">rechnung@example\.invalid<\/cbc:EndpointID>\n/, "")],
      ["BR-25", okXml.replace("<cbc:Name>Tarif Business Februar 2027</cbc:Name>", "<cbc:Name></cbc:Name>")],
      ["BR-27", okXml.replace('<cbc:PriceAmount currencyID="EUR">159.00</cbc:PriceAmount>', '<cbc:PriceAmount currencyID="EUR">-159.00</cbc:PriceAmount>')],
      ["BR-Z-10", xrechnungXmlErzeugen(basisRechnung({ positionen: [{ text: "Z", menge: "1", einzelCent: 1000, steuersatz: 0 }] }), { strict: true }).xml.replace("<cbc:Percent>0.00</cbc:Percent>\n        <cac:TaxScheme>", "<cbc:Percent>0.00</cbc:Percent>\n        <cbc:TaxExemptionReason>Unerlaubt</cbc:TaxExemptionReason>\n        <cac:TaxScheme>")],
    ];

    for (const [erwartetCode, mutiert] of mutationen) {
      const res = validiereXRechnungOffline(mutiert);
      expect(res.ok, erwartetCode).toBe(false);
      expect(res.fehler.some((f) => f.includes(erwartetCode)), `${erwartetCode}: ${res.fehler.join(" | ")}`).toBe(true);
    }
  });

  it("hält 13/13 Locks geschlossen, B-04 (19 %) konsistent, ehrlichen KoSIT-Hinweis und 0 veraltete 31.01.2027-Marktstart-Verweise im Produktcode", () => {
    const locks13 = [
      MODELL_LAUF_LOCK,
      MODELL_VERSAND_LOCK,
      MODELL_MAHN_LOCK,
      RECHNUNG_LIVE_LOCK,
      PLANER_LIVE_LOCK,
      VERSAND_LIVE_LOCK,
      MAHN_LIVE_LOCK,
      LIVE_ZAHLUNG_FREIGEGEBEN,
      BUCHUNG_AKTIV,
      SEPA_LIVE_FREIGEGEBEN,
      SEPA_BUCHUNG_AKTIV,
      SEPA_AUTO_EINZUG_ERLAUBT,
      SELBSTBUCHUNG_FREIGEGEBEN,
    ];
    expect(locks13).toHaveLength(13);
    expect(locks13.every((v) => v === false)).toBe(true);
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
    expect(LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    expect(Object.values(BANK_HARTE_SPERREN).every((v) => v === false)).toBe(true);

    expect(BETREIBER_STAMMDATEN_LEER.steuersatz).toBe(19);
    expect(BETREIBER_STAMMDATEN_LEER.kleinunternehmer).toBe(false);

    const pdf = rechnungPdfErzeugen(basisRechnung());
    expect(pdf.konformitaetsHinweis).toBe(KONFORMITAETS_HINWEIS);
    expect(KONFORMITAETS_HINWEIS).toContain("keine externe Zertifizierungs-/Validierungsbehauptung");
    expect(Buffer.from(pdf.pdf).toString("latin1")).toContain("Technisch vorbereitet");

    // Produktcode-Verzeichnisse dürfen keinen veralteten „31.01.2027“-Marktstart-Text tragen
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const treffer = [];
    const scan = (dir) => {
      for (const entry of readdirSync(dir)) {
        const voll = path.join(dir, entry);
        const st = statSync(voll);
        if (st.isDirectory()) scan(voll);
        else if (/\.(mjs|js|jsx|ts|tsx|css|html)$/.test(entry)) {
          const inhalt = readFileSync(voll, "utf8");
          if (inhalt.includes("31.01.2027")) treffer.push(path.relative(repoRoot, voll));
        }
      }
    };
    for (const rel of ["server", "src", "public", "netlify"]) {
      const p = path.join(repoRoot, rel);
      try {
        if (statSync(p).isDirectory()) scan(p);
      } catch {
        // Verzeichnis optional
      }
    }
    expect(treffer).toEqual([]);
  });
});
