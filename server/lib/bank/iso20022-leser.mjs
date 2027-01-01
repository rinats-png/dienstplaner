/* ==========================================================================
   ISO 20022 XML-LESER (W09-CAMT): camt.052, camt.053, camt.054 & pain.002

   Reiner, abhängigkeitsfreier Parser ohne Netz, ohne Dateizugriff, ohne
   Fremdbibliotheken und ohne eigene Kryptografie (nur `node:crypto` SHA-256).

   Sicherheit (fail-closed):
   - Größenlimit (Standard 16 MiB), maximale Verschachtelungstiefe (40),
     maximale Knotenzahl (250.000), maximale Text-/Attributlänge (65.536),
     maximale Attributzahl je Element (64).
   - Strikte Abwehr von XXE / DTD / Entity-Expansion / externen Referenzen:
     jedes `<!DOCTYPE`, `<!ENTITY`, `<!ELEMENT`, `<!ATTLIST`, `<!NOTATION`,
     `SYSTEM`/`PUBLIC` im Prolog, jede Processing-Instruction außer der
     XML-Deklaration `<?xml ...?>`, jedes Nullbyte sowie jede nicht
     vordefinierte Entity-Referenz (nur `&amp;`, `&lt;`, `&gt;`, `&quot;`,
     `&apos;` und sichere numerische Zeichenreferenzen) führt sofort zum
     Abbruch.
   - Beträge werden ausschließlich als exakte Ganzzahl-Cent geparst
     (keine Gleitkomma-Rechnung, kein Komma, keine Exponentialschreibweise).
   ========================================================================== */

import { createHash } from "node:crypto";

export const ISO20022_MAX_BYTES = 16 * 1024 * 1024;
export const ISO20022_MAX_TIEFE = 40;
export const ISO20022_MAX_KNOTEN = 250_000;
export const ISO20022_MAX_TEXT_ZEICHEN = 65_536;
export const ISO20022_MAX_ATTRIBUTE = 64;
export const ISO20022_TYPEN = Object.freeze(["camt.052", "camt.053", "camt.054", "pain.002"]);

const BETRAG_MUSTER = /^(\d+)(?:\.(\d{1,2}))?$/;
const WAEHRUNG_MUSTER = /^[A-Z]{3}$/;
const NAME_MUSTER = /^[A-Za-z_][\w.:-]*$/;
const STATUS_MUSTER = /^[A-Z0-9]{1,10}$/;
const CHARGE_BEARER_MUSTER = /^[A-Z0-9]{1,16}$/;
const STANDARD_ENTITIES = Object.freeze({
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
});
const WURZEL_ZU_TYP = Object.freeze({
  BkToCstmrAcctRpt: "camt.052",
  BkToCstmrStmt: "camt.053",
  BkToCstmrDbtCdtNtfctn: "camt.054",
  CstmrPmtStsRpt: "pain.002",
});
const RUECKLAST_VERMERK_MUSTER = /^(?:MD01|MD02|MD06|MD07|AC01|AC04|AC06|AC13|AG01|AG02|AM04|AM05|BE04|BE05|CNOR|DNOR|FF01|FOCR|MS02|MS03|RC01|RR01|RR02|RR03|RR04|SL01|TM01)$/;

const tief = (w) => {
  if (!w || typeof w !== "object") return w;
  for (const v of Object.values(w)) if (v && typeof v === "object") tief(v);
  return Object.freeze(w);
};

export class Iso20022Fehler extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.name = "Iso20022Fehler";
    this.code = code;
  }
}

/** @returns {never} */
const fehler = (code, text) => {
  throw new Iso20022Fehler(code, text);
};

/**
 * Parst einen ISO-20022-Betragsstring streng als Ganzzahl-Cent (>= 0).
 * @param {unknown} roh
 * @returns {number}
 */
export function betragZuCent(roh) {
  if (typeof roh !== "string") fehler("BETRAG_UNGUELTIG", "Betrag fehlt oder ist keine Zeichenkette.");
  const sauber = roh.trim();
  const m = BETRAG_MUSTER.exec(sauber);
  if (!m) fehler("BETRAG_UNGUELTIG", "Betragsformat entspricht nicht ISO 20022.");
  const euro = BigInt(m[1]);
  const centTeil = BigInt((m[2] || "").padEnd(2, "0"));
  const gesamt = euro * 100n + centTeil;
  if (gesamt > BigInt(Number.MAX_SAFE_INTEGER)) {
    fehler("BETRAG_UEBERLAUF", "Betrag überschreitet den zulässigen Wertebereich.");
  }
  return Number(gesamt);
}

function bytesAusEingabe(eingabe, maxBytes) {
  let bytes;
  if (typeof eingabe === "string") {
    bytes = Buffer.from(eingabe, "utf8");
  } else if (eingabe instanceof Uint8Array) {
    bytes = Buffer.from(eingabe.buffer, eingabe.byteOffset, eingabe.byteLength);
  } else {
    fehler("XML_EINGABE", "XML-Eingabe muss eine Zeichenkette oder Bytefolge sein.");
  }
  if (bytes.length === 0) fehler("XML_LEER", "XML-Eingabe ist leer.");
  if (bytes.length > maxBytes) fehler("XML_ZU_GROSS", "XML-Eingabe überschreitet die Größenbegrenzung.");
  return bytes;
}

function istXmlLeer(ch) {
  return ch === " " || ch === "\t" || ch === "\r" || ch === "\n";
}

function istErlaubtesXmlZeichen(cp) {
  return cp === 0x09 || cp === 0x0a || cp === 0x0d
    || (cp >= 0x20 && cp <= 0xd7ff)
    || (cp >= 0xe000 && cp <= 0xfffd)
    || (cp >= 0x10000 && cp <= 0x10ffff);
}

function entitiesDekodieren(text) {
  if (!text.includes("&")) return text;
  let aus = "";
  let i = 0;
  while (i < text.length) {
    const amp = text.indexOf("&", i);
    if (amp === -1) {
      aus += text.slice(i);
      break;
    }
    aus += text.slice(i, amp);
    const semi = text.indexOf(";", amp + 1);
    if (semi === -1 || semi - amp > 16) {
      fehler("XML_ENTITY_UNGUELTIG", "Ungültige oder ungeschlossene Entity-Referenz.");
    }
    const ref = text.slice(amp + 1, semi);
    if (Object.hasOwn(STANDARD_ENTITIES, ref)) {
      aus += STANDARD_ENTITIES[ref];
    } else if (/^#\d{1,7}$/.test(ref)) {
      const cp = Number(ref.slice(1));
      if (!istErlaubtesXmlZeichen(cp)) {
        fehler("XML_ENTITY_UNGUELTIG", "Numerische Zeichenreferenz nicht zulässig.");
      }
      aus += String.fromCodePoint(cp);
    } else if (/^#x[0-9a-fA-F]{1,6}$/.test(ref)) {
      const cp = Number.parseInt(ref.slice(2), 16);
      if (!istErlaubtesXmlZeichen(cp)) {
        fehler("XML_ENTITY_UNGUELTIG", "Hexadezimale Zeichenreferenz nicht zulässig.");
      }
      aus += String.fromCodePoint(cp);
    } else {
      fehler("XML_ENTITY_VERBOTEN", "Unbekannte oder benutzerdefinierte XML-Entity abgewiesen.");
    }
    i = semi + 1;
  }
  return aus;
}

function vorpruefungSicherheit(xml) {
  if (xml.includes("\0")) fehler("XML_NULLBYTE", "XML-Eingabe enthält unzulässige Nullbytes.");
  /* Linearer Scan (O(n)) ohne Backtracking-Regex: überspringt gültige
     CDATA-Bereiche und bricht bei ungeschlossenem `<![CDATA[` sofort ab. */
  let pos = 0;
  while (pos < xml.length) {
    const cdStart = xml.indexOf("<![CDATA[", pos);
    const segment = cdStart === -1 ? xml.slice(pos) : xml.slice(pos, cdStart);
    if (/<!\s*(?:DOCTYPE|ENTITY|ELEMENT|ATTLIST|NOTATION|\[(?:INCLUDE|IGNORE))\b/i.test(segment)) {
      fehler("XML_DTD_VERBOTEN", "DTD-, DOCTYPE- oder ENTITY-Deklarationen sind nicht zulässig.");
    }
    if (/<\?(?!xml(?:\s|\?>))/i.test(segment)) {
      fehler("XML_PI_VERBOTEN", "Unzulässige Processing-Instruction im XML abgewiesen.");
    }
    if (cdStart === -1) break;
    const cdEnd = xml.indexOf("]]>", cdStart + 9);
    if (cdEnd === -1) fehler("XML_SYNTAX", "Ungeschlossener CDATA-Abschnitt.");
    pos = cdEnd + 3;
  }
}

function tagNameLokal(qname) {
  const doppelpunkt = qname.indexOf(":");
  if (doppelpunkt === -1) return { prefix: "", local: qname };
  const prefix = qname.slice(0, doppelpunkt);
  const local = qname.slice(doppelpunkt + 1);
  if (!prefix || !local || local.includes(":")) {
    fehler("XML_NAME_UNGUELTIG", "Ungültiger XML-Elementname.");
  }
  return { prefix, local };
}

function parseAttribute(src, start, end, maxTextZeichen) {
  const attr = Object.create(null);
  let i = start;
  let anzahl = 0;
  while (i < end) {
    while (i < end && istXmlLeer(src[i])) i += 1;
    if (i >= end) break;
    anzahl += 1;
    if (anzahl > ISO20022_MAX_ATTRIBUTE) fehler("XML_ZU_VIELE_ATTRIBUTE", "Zu viele XML-Attribute.");
    const nameStart = i;
    while (i < end && !istXmlLeer(src[i]) && src[i] !== "=") i += 1;
    const name = src.slice(nameStart, i);
    if (!NAME_MUSTER.test(name)) fehler("XML_ATTRIBUT_UNGUELTIG", "Ungültiger Attributname.");
    while (i < end && istXmlLeer(src[i])) i += 1;
    if (src[i] !== "=") fehler("XML_ATTRIBUT_UNGUELTIG", "Attributwert fehlt.");
    i += 1;
    while (i < end && istXmlLeer(src[i])) i += 1;
    const quote = src[i];
    if (quote !== '"' && quote !== "'") fehler("XML_ATTRIBUT_UNGUELTIG", "Attributwert muss in Anführungszeichen stehen.");
    i += 1;
    const wertStart = i;
    while (i < end && src[i] !== quote) i += 1;
    if (i >= end) fehler("XML_ATTRIBUT_UNGUELTIG", "Ungeschlossener Attributwert.");
    const rohWert = src.slice(wertStart, i);
    if (rohWert.length > maxTextZeichen) fehler("XML_TEXT_ZU_LANG", "Attributwert überschreitet die Maximallänge.");
    if (Object.hasOwn(attr, name)) fehler("XML_ATTRIBUT_DOPPELT", "Doppeltes XML-Attribut.");
    attr[name] = entitiesDekodieren(rohWert);
    i += 1;
    if (i < end && !istXmlLeer(src[i])) fehler("XML_ATTRIBUT_UNGUELTIG", "Fehlendes Leerzeichen zwischen Attributen.");
  }
  return attr;
}

function xmlBaumParsen(rohXml, opt = {}) {
  const maxTiefe = Number.isInteger(opt.maxTiefe) && opt.maxTiefe > 0 ? opt.maxTiefe : ISO20022_MAX_TIEFE;
  const maxKnoten = Number.isInteger(opt.maxKnoten) && opt.maxKnoten > 0 ? opt.maxKnoten : ISO20022_MAX_KNOTEN;
  const maxTextZeichen = Number.isInteger(opt.maxTextZeichen) && opt.maxTextZeichen > 0
    ? opt.maxTextZeichen
    : ISO20022_MAX_TEXT_ZEICHEN;

  const xml = rohXml.charCodeAt(0) === 0xfeff ? rohXml.slice(1) : rohXml;
  vorpruefungSicherheit(xml);

  const stack = [];
  let root = null;
  let knotenZahl = 0;
  let xmlDeklGesehen = false;
  let i = 0;
  const n = xml.length;

  while (i < n) {
    if (xml[i] === "<") {
      if (xml.startsWith("<!--", i)) {
        const ende = xml.indexOf("-->", i + 4);
        if (ende === -1) fehler("XML_SYNTAX", "Ungeschlossener XML-Kommentar.");
        if (xml.slice(i + 4, ende).includes("--")) fehler("XML_SYNTAX", "Unzulässige Zeichenfolge im XML-Kommentar.");
        i = ende + 3;
        continue;
      }
      if (xml.startsWith("<![CDATA[", i)) {
        if (stack.length === 0) fehler("XML_SYNTAX", "CDATA außerhalb des Wurzelelements.");
        const ende = xml.indexOf("]]>", i + 9);
        if (ende === -1) fehler("XML_SYNTAX", "Ungeschlossener CDATA-Abschnitt.");
        const cdataText = xml.slice(i + 9, ende);
        const oben = stack[stack.length - 1];
        if (oben.text.length + cdataText.length > maxTextZeichen) {
          fehler("XML_TEXT_ZU_LANG", "Elementtext überschreitet die Maximallänge.");
        }
        oben.text += cdataText;
        i = ende + 3;
        continue;
      }
      if (xml.startsWith("<?", i)) {
        if (root !== null || stack.length > 0 || xmlDeklGesehen || !xml.startsWith("<?xml", i)) {
          fehler("XML_PI_VERBOTEN", "Unzulässige oder verspätete XML-Deklaration.");
        }
        const ende = xml.indexOf("?>", i + 2);
        if (ende === -1) fehler("XML_SYNTAX", "Ungeschlossene XML-Deklaration.");
        const dekl = xml.slice(i + 5, ende);
        if (dekl.length > 0 && !istXmlLeer(dekl[0])) {
          fehler("XML_PI_VERBOTEN", "Unzulässige XML-Processing-Instruction.");
        }
        if (/\b(?:SYSTEM|PUBLIC)\b/i.test(dekl)) {
          fehler("XML_DTD_VERBOTEN", "Externe Referenz in XML-Deklaration nicht zulässig.");
        }
        const encMatch = /\bencoding\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(dekl);
        if (encMatch && (encMatch[1] || encMatch[2] || "").trim().toUpperCase() !== "UTF-8") {
          fehler("XML_ENCODING", "Nur UTF-8-Kodierung ist in ISO-20022-Nachrichten zulässig.");
        }
        xmlDeklGesehen = true;
        i = ende + 2;
        continue;
      }
      if (xml.startsWith("<!", i)) {
        fehler("XML_DTD_VERBOTEN", "Unzulässige XML-Deklaration abgewiesen.");
      }
      if (xml.startsWith("</", i)) {
        const ende = xml.indexOf(">", i + 2);
        if (ende === -1) fehler("XML_SYNTAX", "Ungeschlossenes End-Tag.");
        const name = xml.slice(i + 2, ende).trim();
        if (!NAME_MUSTER.test(name)) fehler("XML_NAME_UNGUELTIG", "Ungültiges End-Tag.");
        const oben = stack.pop();
        if (!oben || oben.qname !== name) {
          fehler("XML_NESTING", "Start- und End-Tag stimmen nicht überein.");
        }
        i = ende + 1;
        continue;
      }

      /* Start-Tag (außerhalb von Quotes nach `>` suchen) */
      let j = i + 1;
      let quote = null;
      while (j < n) {
        const ch = xml[j];
        if (quote) {
          if (ch === quote) quote = null;
        } else if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === ">") {
          break;
        } else if (ch === "<") {
          fehler("XML_SYNTAX", "Unerwartetes `<` im Start-Tag.");
        }
        j += 1;
      }
      if (j >= n || xml[j] !== ">") fehler("XML_SYNTAX", "Ungeschlossenes Start-Tag.");

      const selbstSchliessend = xml[j - 1] === "/";
      const tagInhaltEnde = selbstSchliessend ? j - 1 : j;
      let nameEnde = i + 1;
      while (nameEnde < tagInhaltEnde && !istXmlLeer(xml[nameEnde])) nameEnde += 1;
      const qname = xml.slice(i + 1, nameEnde);
      if (!NAME_MUSTER.test(qname)) fehler("XML_NAME_UNGUELTIG", "Ungültiger XML-Elementname.");
      const { prefix, local } = tagNameLokal(qname);
      const attr = nameEnde < tagInhaltEnde ? parseAttribute(xml, nameEnde, tagInhaltEnde, maxTextZeichen) : Object.create(null);

      knotenZahl += 1;
      if (knotenZahl > maxKnoten) fehler("XML_ZU_VIELE_KNOTEN", "XML-Dokument enthält zu viele Elemente.");
      const naechsteTiefe = stack.length + 1;
      if (naechsteTiefe > maxTiefe) fehler("XML_ZU_TIEF", "XML-Dokument überschreitet die maximale Verschachtelungstiefe.");

      const knoten = {
        qname,
        prefix,
        local,
        attr,
        children: [],
        text: "",
      };
      if (stack.length > 0) {
        stack[stack.length - 1].children.push(knoten);
      } else {
        if (root !== null) fehler("XML_MEHRERE_WURZELN", "XML-Dokument hat mehrere Wurzelelemente.");
        root = knoten;
      }
      if (!selbstSchliessend) stack.push(knoten);
      i = j + 1;
      continue;
    }

    const naechstesTag = xml.indexOf("<", i);
    const ende = naechstesTag === -1 ? n : naechstesTag;
    const rohText = xml.slice(i, ende);
    if (stack.length === 0) {
      if (rohText.trim().length > 0) fehler("XML_SYNTAX", "Unerwarteter Text außerhalb des Wurzelelements.");
    } else {
      const dekodiert = entitiesDekodieren(rohText);
      const oben = stack[stack.length - 1];
      if (oben.text.length + dekodiert.length > maxTextZeichen) {
        fehler("XML_TEXT_ZU_LANG", "Elementtext überschreitet die Maximallänge.");
      }
      oben.text += dekodiert;
    }
    i = ende;
  }

  if (stack.length > 0) fehler("XML_SYNTAX", "Nicht geschlossenes XML-Element am Dateiende.");
  if (!root) fehler("XML_LEER", "Kein Wurzelelement im XML gefunden.");
  return root;
}

const kind = (knoten, name) => (knoten ? knoten.children.find((c) => c.local === name) || null : null);
const kinder = (knoten, name) => (knoten ? knoten.children.filter((c) => c.local === name) : []);
const textVon = (knoten, pfad) => {
  let aktuell = knoten;
  for (const seg of pfad) {
    aktuell = kind(aktuell, seg);
    if (!aktuell) return null;
  }
  const t = aktuell.text.trim();
  return t.length > 0 ? t : null;
};
const texteVon = (knoten, pfad) => {
  let liste = knoten ? [knoten] : [];
  for (const seg of pfad) {
    liste = liste.flatMap((k) => kinder(k, seg));
    if (!liste.length) return [];
  }
  return liste.map((k) => k.text.trim()).filter((t) => t.length > 0);
};

function waehrungUndBetrag(amtKnoten) {
  if (!amtKnoten) return { betragCent: null, waehrung: null };
  const ccy = amtKnoten.attr && typeof amtKnoten.attr.Ccy === "string" ? amtKnoten.attr.Ccy.trim().toUpperCase() : null;
  if (ccy !== null && !WAEHRUNG_MUSTER.test(ccy)) {
    fehler("WAEHRUNG_UNGUELTIG", "Ungültiger ISO-4217-Währungscode.");
  }
  return { betragCent: betragZuCent(amtKnoten.text), waehrung: ccy };
}

function datumAusKnoten(knoten) {
  const dt = textVon(knoten, ["Dt"]);
  if (dt) return dt.slice(0, 10);
  const dttm = textVon(knoten, ["DtTm"]);
  return dttm ? dttm.slice(0, 10) : null;
}

function rsnAusKnoten(knoten) {
  const rtrInf = kind(knoten, "RtrInf");
  const stsRsnInf = kind(knoten, "StsRsnInf");
  const rsnCd = textVon(rtrInf, ["Rsn", "Cd"])
    || textVon(rtrInf, ["Rsn", "Prtry"])
    || textVon(stsRsnInf, ["Rsn", "Cd"])
    || textVon(stsRsnInf, ["Rsn", "Prtry"])
    || textVon(knoten, ["Rsn", "Cd"])
    || textVon(knoten, ["Rsn", "Prtry"])
    || null;
  const addtlListe = [
    ...texteVon(rtrInf, ["AddtlInf"]),
    ...texteVon(stsRsnInf, ["AddtlInf"]),
  ];
  return {
    rsnCd: rsnCd ? rsnCd.toUpperCase() : null,
    addtlInf: addtlListe.length ? addtlListe.join(" ") : null,
  };
}

function bkTxCdAusKnoten(ntry) {
  const domn = kind(kind(ntry, "BkTxCd"), "Domn");
  if (!domn) return null;
  const domain = textVon(domn, ["Cd"]);
  const fmly = kind(domn, "Fmly");
  const family = textVon(fmly, ["Cd"]);
  const subFamily = textVon(fmly, ["SubFmlyCd"]);
  return { domain, family, subFamily };
}

function namespaceErmitteln(root) {
  const nsAttr = root.prefix ? `xmlns:${root.prefix}` : "xmlns";
  const direkt = typeof root.attr[nsAttr] === "string" ? root.attr[nsAttr].trim() : "";
  const standard = typeof root.attr.xmlns === "string" ? root.attr.xmlns.trim() : "";
  if (root.prefix && direkt && standard && direkt !== standard) {
    fehler("ISO20022_NAMESPACE_KONFLIKT", "Widersprüchliche Namespace-Deklarationen auf `Document`.");
  }
  const ns = direkt || standard;
  if (!ns) {
    fehler("ISO20022_NAMESPACE_UNGUELTIG", "ISO-20022-Namespace auf `Document` fehlt oder ist leer.");
  }
  return ns;
}

function typErmitteln(root, namespace) {
  if (root.local !== "Document") {
    fehler("ISO20022_WURZEL_UNGUELTIG", "Erwartet wurde ein ISO-20022-`Document`-Wurzelelement.");
  }
  const inhaltsKinder = root.children;
  if (inhaltsKinder.length !== 1) {
    fehler("ISO20022_WURZEL_UNGUELTIG", "ISO-20022-Dokument muss genau ein Nachrichtenelement enthalten.");
  }
  const nachricht = inhaltsKinder[0];
  const typAusKind = Object.hasOwn(WURZEL_ZU_TYP, nachricht.local) ? WURZEL_ZU_TYP[nachricht.local] : null;
  if (!typAusKind) {
    fehler("ISO20022_TYP_UNBEKANNT", "Nachrichtentyp wird nicht unterstützt (nur camt.052/053/054, pain.002).");
  }
  if (nachricht.prefix !== root.prefix) {
    fehler("ISO20022_NAMESPACE_KONFLIKT", "Namespace-Präfix des Nachrichtenelements weicht von `Document` ab.");
  }
  const kindNsKey = nachricht.prefix ? `xmlns:${nachricht.prefix}` : "xmlns";
  if (Object.hasOwn(nachricht.attr, kindNsKey) && nachricht.attr[kindNsKey].trim() !== namespace) {
    fehler("ISO20022_NAMESPACE_KONFLIKT", "Namespace-Überschreibung auf dem Nachrichtenelement widerspricht `Document`.");
  }
  if (nachricht.prefix && Object.hasOwn(nachricht.attr, "xmlns") && nachricht.attr.xmlns.trim() !== namespace) {
    fehler("ISO20022_NAMESPACE_KONFLIKT", "Standard-Namespace-Überschreibung auf dem Nachrichtenelement widerspricht `Document`.");
  }
  const m = /^urn:iso:std:iso:20022:tech:xsd:(camt\.052|camt\.053|camt\.054|pain\.002)\.(\d{3}\.\d{2})$/.exec(namespace);
  if (!m) {
    fehler("ISO20022_NAMESPACE_UNGUELTIG", "Unbekannter oder nicht unterstützter ISO-20022-Namespace.");
  }
  if (m[1] !== typAusKind) {
    fehler("ISO20022_NAMESPACE_KONFLIKT", "Namespace und Nachrichtenelement stimmen nicht überein.");
  }
  const schemaVersion = `${m[1]}.${m[2]}`;
  return { typ: typAusKind, nachricht, schemaVersion };
}

function chrgsAusKnoten(knoten, fallbackWaehrung) {
  const chrgsListe = kinder(knoten, "Chrgs");
  if (chrgsListe.length === 0) {
    return {
      vorhanden: false,
      gebuehrenCent: 0,
      gebuehrenWaehrung: null,
      gebuehrenDetails: [],
    };
  }

  let gesamt = 0n;
  /** @type {string | null} */
  let waehrung = null;
  const details = [];

  const waehrungSetzen = (ccy) => {
    if (!ccy) return;
    if (waehrung === null) {
      waehrung = ccy;
    } else if (waehrung !== ccy) {
      fehler("GEBUEHREN_WAEHRUNG_KONFLIKT", "Gebühreneinträge enthalten unterschiedliche Währungen.");
    }
  };

  for (const chrgs of chrgsListe) {
    let blockTtl = 0n;
    let blockHatTtl = false;
    let blockRcrdSumme = 0n;
    let blockRcrdCount = 0;

    const ttlKnoten = kind(chrgs, "TtlChrgsAndTaxAmt");
    if (ttlKnoten) {
      const ttl = waehrungUndBetrag(ttlKnoten);
      if (ttl.betragCent === null) {
        fehler("BETRAG_FEHLT", "Gebührensumme (`Chrgs/TtlChrgsAndTaxAmt`) enthält keinen Betrag.");
      }
      waehrungSetzen(ttl.waehrung || fallbackWaehrung || null);
      blockTtl = BigInt(ttl.betragCent);
      blockHatTtl = true;
    }

    for (const rcrd of kinder(chrgs, "Rcrd")) {
      const amtKnoten = kind(rcrd, "Amt");
      if (!amtKnoten) {
        fehler("BETRAG_FEHLT", "Gebühreneintrag (`Chrgs/Rcrd/Amt`) enthält keinen Betrag.");
      }
      const amt = waehrungUndBetrag(amtKnoten);
      if (amt.betragCent === null) {
        fehler("BETRAG_FEHLT", "Gebühreneintrag (`Chrgs/Rcrd/Amt`) enthält keinen Betrag.");
      }
      const rcrdWaehrung = amt.waehrung || fallbackWaehrung || null;
      waehrungSetzen(rcrdWaehrung);

      const cdtDbtRoh = textVon(rcrd, ["CdtDbtInd"]);
      const cdtDbtInd = cdtDbtRoh ? cdtDbtRoh.toUpperCase() : null;
      if (cdtDbtInd !== null && cdtDbtInd !== "CRDT" && cdtDbtInd !== "DBIT") {
        fehler("CDTDBT_UNGUELTIG", "Gebühreneintrag (`Chrgs/Rcrd/CdtDbtInd`) muss `CRDT` oder `DBIT` sein.");
      }

      const inclRoh = textVon(rcrd, ["ChrgInclInd"]);
      let inklusive = null;
      if (inclRoh !== null) {
        if (inclRoh === "true") inklusive = true;
        else if (inclRoh === "false") inklusive = false;
        else fehler("GEBUEHREN_UNGUELTIG", "Ungültiger boolescher Wert in `Chrgs/Rcrd/ChrgInclInd`.");
      }

      const tpCdRoh = textVon(rcrd, ["Tp", "Cd"]);
      const typCode = tpCdRoh ? tpCdRoh.toUpperCase() : null;
      const typPrtry = textVon(rcrd, ["Tp", "Prtry", "Id"]) || textVon(rcrd, ["Tp", "Prtry"]) || null;

      const brRoh = textVon(rcrd, ["Br"]);
      const traeger = brRoh ? brRoh.toUpperCase() : null;
      if (traeger !== null && !CHARGE_BEARER_MUSTER.test(traeger)) {
        fehler("GEBUEHREN_UNGUELTIG", "Ungültiger Gebührenträger-Code in `Chrgs/Rcrd/Br`.");
      }

      // DBIT (oder fehlender Indikator) = belastete Gebühr (+), CRDT = erstattete Gebühr (-).
      blockRcrdSumme += (cdtDbtInd === "CRDT" ? -1n : 1n) * BigInt(amt.betragCent);
      blockRcrdCount += 1;
      details.push({
        betragCent: amt.betragCent,
        waehrung: rcrdWaehrung,
        cdtDbtInd,
        inklusive,
        typCode,
        typPrtry,
        traeger,
      });
    }

    // ISO-20022 TtlChrgsAndTaxAmt ist vorzeichenlos: bei reiner/netto CRDT-Erstattung
    // passender Höhe bleibt das negative Erstattungsvorzeichen erhalten.
    if (blockHatTtl && blockRcrdCount > 0 && blockRcrdSumme < 0n && blockTtl === -blockRcrdSumme) {
      blockTtl = -blockTtl;
    }
    gesamt += blockHatTtl ? blockTtl : blockRcrdSumme;
  }

  const maxSafe = BigInt(Number.MAX_SAFE_INTEGER);
  if (gesamt > maxSafe || gesamt < -maxSafe) {
    fehler("BETRAG_UEBERLAUF", "Gebührenbetrag überschreitet den zulässigen Wertebereich.");
  }

  return {
    vorhanden: true,
    gebuehrenCent: Number(gesamt),
    gebuehrenWaehrung: waehrung,
    gebuehrenDetails: details,
  };
}

function camtTxDetailParsen(tx, fallbackWaehrung, fallbackCdtDbt, fallbackAcctSvcrRef) {
  const refs = kind(tx, "Refs");
  const amtKnoten = kind(tx, "Amt")
    || kind(kind(kind(tx, "AmtDtls"), "TxAmt"), "Amt")
    || kind(kind(kind(tx, "AmtDtls"), "InstdAmt"), "Amt");
  const { betragCent, waehrung } = amtKnoten
    ? waehrungUndBetrag(amtKnoten)
    : { betragCent: null, waehrung: fallbackWaehrung };
  const cdtDbt = textVon(tx, ["CdtDbtInd"]) || fallbackCdtDbt;
  const ustrd = texteVon(tx, ["RmtInf", "Ustrd"]).join(" ") || null;
  const { rsnCd, addtlInf } = rsnAusKnoten(tx);
  const chrgs = chrgsAusKnoten(tx, waehrung || fallbackWaehrung);
  const rltdPties = kind(tx, "RltdPties");
  const rltdAccts = kind(tx, "RltdAccts");
  const contraIban = textVon(rltdAccts, ["DbtrAcct", "Id", "IBAN"])
    || textVon(rltdAccts, ["CdtrAcct", "Id", "IBAN"])
    || textVon(rltdPties, ["DbtrAcct", "Id", "IBAN"])
    || textVon(rltdPties, ["CdtrAcct", "Id", "IBAN"])
    || null;
  const contraName = textVon(rltdPties, ["Dbtr", "Nm"])
    || textVon(rltdPties, ["Cdtr", "Nm"])
    || null;

  return {
    acctSvcrRef: textVon(refs, ["AcctSvcrRef"]) || fallbackAcctSvcrRef || null,
    endToEndId: textVon(refs, ["EndToEndId"]) || null,
    txId: textVon(refs, ["TxId"]) || null,
    msgId: textVon(refs, ["MsgId"]) || null,
    pmtInfId: textVon(refs, ["PmtInfId"]) || null,
    instrId: textVon(refs, ["InstrId"]) || null,
    mndtId: textVon(refs, ["MndtId"]) || null,
    betragCent,
    waehrung: waehrung || fallbackWaehrung || null,
    cdtDbtInd: cdtDbt ? cdtDbt.toUpperCase() : null,
    ustrd,
    rsnCd,
    addtlInf,
    hatRtrInf: kind(tx, "RtrInf") !== null,
    contraIban,
    contraName,
    gebuehrenCent: chrgs.gebuehrenCent,
    gebuehrenWaehrung: chrgs.gebuehrenWaehrung,
    gebuehrenDetails: chrgs.gebuehrenDetails,
  };
}

function camtParsen(nachricht, typ) {
  const grpHdr = kind(nachricht, "GrpHdr");
  const msgId = textVon(grpHdr, ["MsgId"]);
  const creDtTm = textVon(grpHdr, ["CreDtTm"]);
  const behaelterTag = typ === "camt.052" ? "Rpt" : (typ === "camt.053" ? "Stmt" : "Ntfctn");
  const berichte = [];
  const eintraege = [];

  for (const rpt of kinder(nachricht, behaelterTag)) {
    const berichtId = textVon(rpt, ["Id"]);
    const berichtCreDtTm = textVon(rpt, ["CreDtTm"]) || creDtTm;
    const iban = textVon(rpt, ["Acct", "Id", "IBAN"]);
    const kontoWaehrungRoh = textVon(rpt, ["Acct", "Ccy"]);
    const kontoWaehrung = kontoWaehrungRoh ? kontoWaehrungRoh.toUpperCase() : null;
    if (kontoWaehrung !== null && !WAEHRUNG_MUSTER.test(kontoWaehrung)) {
      fehler("WAEHRUNG_UNGUELTIG", "Ungültiger ISO-4217-Währungscode auf Kontoebene.");
    }
    const rptEintraege = [];

    for (const ntry of kinder(rpt, "Ntry")) {
      const ntryRef = textVon(ntry, ["NtryRef"]);
      const acctSvcrRef = textVon(ntry, ["AcctSvcrRef"]);
      const { betragCent, waehrung } = waehrungUndBetrag(kind(ntry, "Amt"));
      if (betragCent === null) fehler("BETRAG_FEHLT", "Buchungseintrag (`Ntry/Amt`) enthält keinen Betrag.");
      const cdtDbtRoh = textVon(ntry, ["CdtDbtInd"]);
      const cdtDbtInd = cdtDbtRoh ? cdtDbtRoh.toUpperCase() : null;
      if (cdtDbtInd !== "CRDT" && cdtDbtInd !== "DBIT") {
        fehler("CDTDBT_UNGUELTIG", "Buchungseintrag muss genau `CRDT` oder `DBIT` tragen.");
      }
      const statusRoh = textVon(ntry, ["Sts", "Cd"]) || textVon(ntry, ["Sts"]);
      const status = statusRoh ? statusRoh.toUpperCase() : null;
      const rvslInd = textVon(ntry, ["RvslInd"]) === "true";
      const buchungsDatum = datumAusKnoten(kind(ntry, "BookgDt"));
      const valutaDatum = datumAusKnoten(kind(ntry, "ValDt"));
      const bkTxCd = bkTxCdAusKnoten(ntry);
      const addtlNtryInf = textVon(ntry, ["AddtlNtryInf"]);

      let btchNbOfTxs = null;
      let btchMsgId = null;
      let btchPmtInfId = null;
      const ntryHatRtrInf = kind(ntry, "RtrInf") !== null;
      const txDetails = [];
      for (const nd of kinder(ntry, "NtryDtls")) {
        const btch = kind(nd, "Btch");
        if (btch) {
          const nbRoh = textVon(btch, ["NbOfTxs"]);
          if (nbRoh !== null) {
            if (!/^\d+$/.test(nbRoh)) fehler("BATCH_ANZAHL_UNGUELTIG", "Ungültige `Btch/NbOfTxs`-Anzahl.");
            const nb = Number(nbRoh);
            const summeNb = (btchNbOfTxs ?? 0) + nb;
            if (!Number.isSafeInteger(nb) || !Number.isSafeInteger(summeNb)) {
              fehler("BATCH_ANZAHL_UNGUELTIG", "Ungültige oder übergroße `Btch/NbOfTxs`-Anzahl.");
            }
            btchNbOfTxs = summeNb;
          }
          if (!btchMsgId) btchMsgId = textVon(btch, ["MsgId"]);
          if (!btchPmtInfId) btchPmtInfId = textVon(btch, ["PmtInfId"]);
        }
        for (const tx of kinder(nd, "TxDtls")) {
          txDetails.push(camtTxDetailParsen(tx, waehrung || kontoWaehrung, cdtDbtInd, acctSvcrRef));
        }
      }

      const ntryWaehrung = waehrung || kontoWaehrung || null;
      const waehrungsKonflikt = !ntryWaehrung
        || (waehrung !== null && kontoWaehrung !== null && waehrung !== kontoWaehrung)
        || txDetails.some((t) => !t.waehrung || t.waehrung !== ntryWaehrung);
      const istSammel = (btchNbOfTxs !== null && btchNbOfTxs > 1) || txDetails.length > 1;
      const sammelOhneDetails = (btchNbOfTxs !== null && btchNbOfTxs > 1) && txDetails.length === 0;
      const alleMitBetrag = txDetails.every((t) => Number.isSafeInteger(t.betragCent));
      const alleRichtungGueltig = txDetails.every((t) => t.cdtDbtInd === "CRDT" || t.cdtDbtInd === "DBIT");
      const sollNetto = (cdtDbtInd === "CRDT" ? 1n : -1n) * BigInt(betragCent);
      const einzelNettoSumme = alleMitBetrag && alleRichtungGueltig
        ? txDetails.reduce((s, t) => s + (t.cdtDbtInd === "CRDT" ? 1n : -1n) * BigInt(t.betragCent), 0n)
        : null;
      const anzahlStimmtNicht = btchNbOfTxs !== null && txDetails.length > 0 && txDetails.length !== btchNbOfTxs;
      const richtungKonflikt = txDetails.length > 0 && !alleRichtungGueltig;
      const summeStimmtNicht = txDetails.length > 0 && einzelNettoSumme !== null && einzelNettoSumme !== sollNetto;
      const fehlendeTxBetraege = istSammel && txDetails.length > 0 && !alleMitBetrag;
      const betragsOderWaehrungsKonflikt = richtungKonflikt || summeStimmtNicht || waehrungsKonflikt;
      const sammelUnvollstaendig = (istSammel && (anzahlStimmtNicht || fehlendeTxBetraege || betragsOderWaehrungsKonflikt))
        || (!istSammel && txDetails.length === 1 && betragsOderWaehrungsKonflikt);

      const allein = txDetails.length === 1 ? txDetails[0] : null;
      const { rsnCd: ntryRsnCd, addtlInf: ntryAddtlInf } = rsnAusKnoten(ntry);
      const rsnCd = (allein && allein.rsnCd) || ntryRsnCd || null;
      const addtlInf = (allein && allein.addtlInf) || ntryAddtlInf || addtlNtryInf || null;
      const ntryChrgs = chrgsAusKnoten(ntry, ntryWaehrung);
      let gebuehrenCent = ntryChrgs.gebuehrenCent;
      let gebuehrenWaehrung = ntryChrgs.gebuehrenWaehrung;
      let gebuehrenDetails = ntryChrgs.gebuehrenDetails;
      if (!ntryChrgs.vorhanden) {
        const txMitGebuehren = txDetails.filter((t) => t.gebuehrenDetails.length > 0 || t.gebuehrenCent !== 0);
        if (txMitGebuehren.length > 0) {
          let summe = 0n;
          /** @type {string | null} */
          let txWaehrung = null;
          const gesamtDetails = [];
          for (const t of txMitGebuehren) {
            if (t.gebuehrenWaehrung) {
              if (txWaehrung === null) txWaehrung = t.gebuehrenWaehrung;
              else if (txWaehrung !== t.gebuehrenWaehrung) {
                fehler("GEBUEHREN_WAEHRUNG_KONFLIKT", "Gebühreneinträge auf TxDtls-Ebene enthalten unterschiedliche Währungen.");
              }
            }
            summe += BigInt(t.gebuehrenCent);
            for (const d of t.gebuehrenDetails) gesamtDetails.push({ ...d });
          }
          const maxSafe = BigInt(Number.MAX_SAFE_INTEGER);
          if (summe > maxSafe || summe < -maxSafe) {
            fehler("BETRAG_UEBERLAUF", "Gebührenbetrag überschreitet den zulässigen Wertebereich.");
          }
          gebuehrenCent = Number(summe);
          gebuehrenWaehrung = txWaehrung;
          gebuehrenDetails = gesamtDetails;
        }
      }
      const istRuecklast = cdtDbtInd === "DBIT" && (
        rvslInd
        || (ntryRsnCd !== null && (RUECKLAST_VERMERK_MUSTER.test(ntryRsnCd) || ntryHatRtrInf))
        || (allein !== null && allein.rsnCd !== null && (RUECKLAST_VERMERK_MUSTER.test(allein.rsnCd) || allein.hatRtrInf || ntryHatRtrInf))
        || (bkTxCd !== null && (bkTxCd.family === "RRCT" || bkTxCd.subFamily === "RTRN" || bkTxCd.subFamily === "UPDD"))
      );

      const eintrag = {
        typ,
        msgId,
        berichtId,
        iban,
        ntryRef,
        acctSvcrRef: acctSvcrRef || (allein ? allein.acctSvcrRef : null) || null,
        betragCent,
        waehrung: ntryWaehrung,
        waehrungsKonflikt,
        betragsOderWaehrungsKonflikt,
        cdtDbtInd,
        status,
        gebucht: status === "BOOK",
        rvslInd,
        istRuecklast,
        buchungsDatum,
        valutaDatum,
        bkTxCd,
        istSammel,
        sammelOhneDetails,
        sammelUnvollstaendig,
        btchNbOfTxs,
        btchMsgId,
        btchPmtInfId,
        endToEndId: allein ? allein.endToEndId : null,
        mndtId: allein ? allein.mndtId : null,
        ustrd: allein ? allein.ustrd : (addtlNtryInf || null),
        rsnCd,
        addtlInf,
        gebuehrenCent,
        gebuehrenWaehrung,
        gebuehrenDetails,
        txDetails,
      };
      rptEintraege.push(eintrag);
      eintraege.push(eintrag);
    }

    berichte.push({
      id: berichtId,
      creDtTm: berichtCreDtTm,
      iban,
      waehrung: kontoWaehrung,
      eintraege: rptEintraege,
    });
  }

  return { msgId, creDtTm, berichte, eintraege, statusMeldungen: [] };
}

function statusCodePruefen(roh) {
  if (!roh) return null;
  const code = roh.toUpperCase();
  if (!STATUS_MUSTER.test(code)) fehler("STATUS_UNGUELTIG", "Ungültiger pain.002-Statuscode.");
  return code;
}

function pain002Parsen(nachricht) {
  const grpHdr = kind(nachricht, "GrpHdr");
  const msgId = textVon(grpHdr, ["MsgId"]);
  const creDtTm = textVon(grpHdr, ["CreDtTm"]);
  const statusMeldungen = [];

  const origGrpListe = kinder(nachricht, "OrgnlGrpInfAndSts");
  const origGrpMsgId = origGrpListe.length > 0 ? textVon(origGrpListe[0], ["OrgnlMsgId"]) : null;
  for (const og of origGrpListe) {
    const { rsnCd, addtlInf } = rsnAusKnoten(og);
    statusMeldungen.push({
      ebene: "gruppe",
      msgId,
      origMsgId: textVon(og, ["OrgnlMsgId"]),
      origMsgNmId: textVon(og, ["OrgnlMsgNmId"]),
      origPmtInfId: null,
      origEndToEndId: null,
      origInstrId: null,
      origTxId: null,
      acctSvcrRef: null,
      mndtId: null,
      status: statusCodePruefen(textVon(og, ["GrpSts"])),
      rsnCd,
      addtlInf,
      betragCent: null,
      waehrung: null,
      reqdColltnDt: null,
      ustrd: null,
    });
  }

  for (const pmt of kinder(nachricht, "OrgnlPmtInfAndSts")) {
    const origPmtInfId = textVon(pmt, ["OrgnlPmtInfId"]);
    const pmtSts = statusCodePruefen(textVon(pmt, ["PmtInfSts"]));
    if (pmtSts || kinder(pmt, "StsRsnInf").length > 0) {
      const { rsnCd, addtlInf } = rsnAusKnoten(pmt);
      statusMeldungen.push({
        ebene: "sammler",
        msgId,
        origMsgId: origGrpMsgId,
        origMsgNmId: null,
        origPmtInfId,
        origEndToEndId: null,
        origInstrId: null,
        origTxId: null,
        acctSvcrRef: null,
        mndtId: null,
        status: pmtSts,
        rsnCd,
        addtlInf,
        betragCent: null,
        waehrung: null,
        reqdColltnDt: null,
        ustrd: null,
      });
    }

    for (const tx of kinder(pmt, "TxInfAndSts")) {
      const ref = kind(tx, "OrgnlTxRef");
      const amtKnoten = kind(kind(ref, "Amt"), "InstdAmt") || kind(ref, "Amt");
      const { betragCent, waehrung } = amtKnoten
        ? waehrungUndBetrag(amtKnoten)
        : { betragCent: null, waehrung: null };
      const { rsnCd, addtlInf } = rsnAusKnoten(tx);
      const ustrd = texteVon(ref, ["RmtInf", "Ustrd"]).join(" ") || null;
      statusMeldungen.push({
        ebene: "transaktion",
        msgId,
        origMsgId: origGrpMsgId,
        origMsgNmId: null,
        origPmtInfId,
        origEndToEndId: textVon(tx, ["OrgnlEndToEndId"]),
        origInstrId: textVon(tx, ["OrgnlInstrId"]),
        origTxId: textVon(tx, ["OrgnlTxId"]),
        acctSvcrRef: textVon(tx, ["AcctSvcrRef"]),
        mndtId: textVon(ref, ["MndtRltdInf", "MndtId"]),
        status: statusCodePruefen(textVon(tx, ["TxSts"])),
        rsnCd,
        addtlInf,
        betragCent,
        waehrung,
        reqdColltnDt: textVon(ref, ["ReqdColltnDt"]),
        ustrd,
      });
    }
  }

  return { msgId, creDtTm, berichte: [], eintraege: [], statusMeldungen };
}

/**
 * Parst eine ISO-20022-Nachricht (`camt.052`, `camt.053`, `camt.054` oder `pain.002`).
 * @param {string | Uint8Array | Buffer} eingabe
 * @param {{ maxBytes?: number, maxTiefe?: number, maxKnoten?: number, maxTextZeichen?: number }} [opt]
 */
export function iso20022XmlParsen(eingabe, opt = {}) {
  const maxBytes = Number.isInteger(opt.maxBytes) && opt.maxBytes > 0 && opt.maxBytes <= ISO20022_MAX_BYTES
    ? opt.maxBytes
    : ISO20022_MAX_BYTES;
  const bytes = bytesAusEingabe(eingabe, maxBytes);
  const sha256 = createHash("sha256").update(bytes).digest("hex");

  let xmlText;
  try {
    xmlText = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    fehler("XML_ENCODING", "XML-Eingabe ist kein gültiges UTF-8.");
  }

  const root = xmlBaumParsen(xmlText, opt);
  const namespace = namespaceErmitteln(root);
  const { typ, nachricht, schemaVersion } = typErmitteln(root, namespace);
  const inhalt = typ === "pain.002" ? pain002Parsen(nachricht) : camtParsen(nachricht, typ);

  return tief({
    ok: true,
    typ,
    namespace,
    schemaVersion,
    sha256,
    bytes: bytes.length,
    ...inhalt,
  });
}
