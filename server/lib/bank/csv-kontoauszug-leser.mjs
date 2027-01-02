/* ==========================================================================
   CSV-KONTOAUSZUG-LESER (W-R14 Fallback-Parser)

   Reiner, abhängigkeitsfreier Parser ohne Netz, ohne Dateizugriff, ohne
   Fremdbibliotheken und ohne eigene Kryptografie (nur `node:crypto` SHA-256).

   Sicherheit (fail-closed):
   - Byte- und Zeilenlimit (`CSV_MAX_BYTES`, `CSV_MAX_ZEILEN`), Nullbyte-Abwehr,
     strikte UTF-8-Prüfung (`fatal: true`).
   - RFC-4180-konformer linearer Tokenizer (BOM, `;`/`,` Auto-Erkennung,
     quotierte Felder inkl. eingebetteter Trennzeichen/Zeilenumbrüche, `""`).
   - Exakte Ganzzahl-Cent-Arithmetik per BigInt (keine Gleitkomma-Rundung).
   - Neutralisierung von CSV-Formel-Injection (`=`, `+`, `-`, `@`, `\t`, `\r`
     sowie Vollbreiten-Varianten `\uFF1D`/`\uFF0B`/`\uFF0D`/`\uFF20`)
     ausschließlich auf Text-Anzeigefeldern; Vorzeichen numerischer Beträge
     bleiben beim Parsen unverändert erhalten.
   - Deterministischer SHA-256-Inhaltshash für Duplikat-Erkennung.
   ========================================================================== */

import { createHash } from "node:crypto";

export const CSV_MAX_BYTES = 8 * 1024 * 1024;
export const CSV_MAX_ZEILEN = 25_000;

const FORMEL_TAB_RE = /^[ \u00A0\p{Cf}\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u0085"]*[\t\r\n]/u; // eslint-disable-line no-control-regex
const FORMEL_PRAEFIX_RE = /^(?:[\s\p{Cc}\p{Cf}"]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]|[ \u00A0\p{Cf}\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u0085"]*[\t\r\n])/u; // eslint-disable-line no-control-regex
const WAEHRUNG_MUSTER = /^[A-Z]{3}$/;
const IBAN_BASIS_MUSTER = /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/;
const ISO_DATUM_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/;
const DE_DATUM_RE = /^(\d{2})\.(\d{2})\.(\d{4})$/;
const DE_DATUM_KURZ_RE = /^(\d{2})\.(\d{2})\.(\d{2})$/;
const DE_BETRAG_KOMMA_RE = /^(\d{1,3}(?:\.\d{3})*|\d+),(\d{1,2})$/;
const EN_BETRAG_PUNKT_RE = /^(\d{1,3}(?:,\d{3})*|\d+)\.(\d{1,2})$/;
const GANZZAHL_RE = /^(\d+)$/;

const RCODE_CODES = "MD01|MD02|MD06|MD07|AC01|AC04|AC06|AC13|AG01|AG02|AM04|AM05|BE04|BE05|CNOR|DNOR|FF01|FOCR|MS02|MS03|RC01|RR01|RR02|RR03|RR04|SL01|TM01";
const RCODE_EXAKT_RE = new RegExp(`^(?:${RCODE_CODES})$`);
const RCODE_TEXT_RE = new RegExp(`\\b(${RCODE_CODES})\\b`);
const RCODE_PLATZHALTER_RE = /^(?:-|–|—|none|keine?|n\/a|0|null)$/i;
const RUECKLAST_SCHLUESSEL_RE = /r(?:ü|ue)cklastschrift|return[\s_-]*debit/i;

const SOLL_WERTE = new Set(["S", "D", "DBIT", "SOLL", "DEBIT"]);
const HABEN_WERTE = new Set(["H", "C", "CRDT", "HABEN", "CREDIT"]);

const SPALTEN_ALIASE = Object.freeze({
  buchungstag: new Set([
    "buchungstag",
    "buchungsdatum",
    "bookingdate",
    "date",
    "datum",
  ]),
  wertstellung: new Set([
    "wertstellung",
    "wertstellungsdatum",
    "valuta",
    "valutadatum",
    "valuedate",
  ]),
  betrag: new Set([
    "betrag",
    "betragineur",
    "betrageur",
    "umsatz",
    "amount",
    "amounteur",
  ]),
  sollHaben: new Set([
    "sollhaben",
    "sollhabenkennzeichen",
    "sh",
    "dc",
    "cdtdtbind",
    "direction",
    "richtung",
    "creditdebit",
  ]),
  waehrung: new Set([
    "waehrung",
    "whrg",
    "currency",
    "ccy",
    "iso",
  ]),
  verwendungszweck: new Set([
    "verwendungszweck",
    "beschreibung",
    "purpose",
    "remittance",
    "remittanceinfo",
    "details",
    "paymentreference",
    "reference",
    "info",
  ]),
  gegenpartei: new Set([
    "beguenstigterauftraggeber",
    "auftraggeberbeguenstigter",
    "beguenstigter",
    "auftraggeber",
    "zahlungspflichtiger",
    "empfaenger",
    "name",
    "gegenpartei",
    "counterparty",
    "payee",
    "payer",
    "partner",
  ]),
  iban: new Set([
    "iban",
    "kontonummeriban",
    "gegenkontoiban",
    "gegenkonto",
    "accountiban",
    "counterpartyiban",
  ]),
  endToEndId: new Set([
    "endtoendid",
    "endtoendreferenz",
    "e2eid",
    "e2e",
    "kundenreferenz",
    "ereferenz",
    "eref",
  ]),
  mandatId: new Set([
    "mandatsreferenz",
    "mandatsid",
    "mandat",
    "mandatid",
    "mndtid",
    "mref",
    "mandatereference",
  ]),
  vorgang: new Set([
    "buchungstext",
    "vorgang",
    "umsatzart",
    "transaktionsart",
    "buchungsart",
    "typ",
    "type",
    "transactiontype",
    "additionalinfo",
    "addtlinf",
    "zusatzinfo",
  ]),
  ruecklastCode: new Set([
    "ruecklastschrift",
    "ruecklastschriftcode",
    "rcode",
    "rsncd",
    "returnreason",
    "returnreasoncode",
    "reasoncode",
    "rueckgabegrund",
  ]),
  gebuehren: new Set([
    "gebuehren",
    "gebuehr",
    "entgelt",
    "entgelte",
    "bankgebuehren",
    "bankgebuehr",
    "chrgs",
    "charges",
    "fee",
    "fees",
    "chargeamount",
  ]),
});

/** @returns {{ ok: false, code: string, fehler: string }} */
const fehlerAntwort = (code, fehler) => ({ ok: false, fehler, code });

function formelNeutralisieren(roh) {
  if (typeof roh !== "string") return "";
  const getrimmt = roh.trim();
  if (!getrimmt) {
    return FORMEL_PRAEFIX_RE.test(roh) ? `'${roh.trimEnd()}` : "";
  }
  if (FORMEL_TAB_RE.test(roh)) {
    return `'${roh.trimEnd()}`;
  }
  if (FORMEL_PRAEFIX_RE.test(getrimmt)) {
    return `'${getrimmt}`;
  }
  return getrimmt;
}

function spaltenSchluesselNormalisieren(roh) {
  return String(roh || "")
    .trim()
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]/g, "");
}

function datumPruefen(jahr, monat, tag) {
  const d = new Date(Date.UTC(jahr, monat - 1, tag));
  if (d.getUTCFullYear() !== jahr || d.getUTCMonth() !== monat - 1 || d.getUTCDate() !== tag) {
    return null;
  }
  return `${String(jahr).padStart(4, "0")}-${String(monat).padStart(2, "0")}-${String(tag).padStart(2, "0")}`;
}

function datumParsen(roh) {
  const s = typeof roh === "string" ? roh.trim() : "";
  if (!s) return null;
  let m = ISO_DATUM_RE.exec(s);
  if (m) return datumPruefen(Number(m[1]), Number(m[2]), Number(m[3]));
  m = DE_DATUM_RE.exec(s);
  if (m) return datumPruefen(Number(m[3]), Number(m[2]), Number(m[1]));
  m = DE_DATUM_KURZ_RE.exec(s);
  if (m) {
    const yy = Number(m[3]);
    const jahr = yy >= 70 ? 1900 + yy : 2000 + yy;
    return datumPruefen(jahr, Number(m[2]), Number(m[1]));
  }
  return null;
}

/**
 * Parst deutsche und englische Dezimalbeträge streng ohne Gleitkomma-Arithmetik.
 * @param {string} roh
 * @returns {{ ok: true, betragCentAbs: number, vorzeichen: -1 | 0 | 1, explizitesVorzeichen: boolean, waehrung: string | null } | { ok: false, code: string, fehler: string }}
 */
function betragParsen(roh) {
  if (typeof roh !== "string") {
    return fehlerAntwort("CSV_BETRAG_UNGUELTIG", "Betrag fehlt oder ist keine Zeichenkette.");
  }
  let s = roh.replace(/[\u00a0\u202f]/g, " ").trim();
  if (!s) {
    return fehlerAntwort("CSV_BETRAG_UNGUELTIG", "Betragsfeld ist leer.");
  }

  /** @type {string | null} */
  let waehrung = null;
  const ccyEnde = /\s+([A-Za-z]{3})$/.exec(s);
  if (ccyEnde) {
    const k = ccyEnde[1].toUpperCase();
    if (!WAEHRUNG_MUSTER.test(k)) {
      return fehlerAntwort("CSV_WAEHRUNG_UNGUELTIG", "Ungültiger Währungscode im Betragsfeld.");
    }
    waehrung = k;
    s = s.slice(0, ccyEnde.index).trim();
  } else if (s.endsWith("€")) {
    waehrung = "EUR";
    s = s.slice(0, -1).trim();
  }

  let explizitesVorzeichen = false;
  let negativ = false;
  if (s.startsWith("+")) {
    explizitesVorzeichen = true;
    s = s.slice(1).trim();
  } else if (s.startsWith("-")) {
    explizitesVorzeichen = true;
    negativ = true;
    s = s.slice(1).trim();
  }

  if (!s) {
    return fehlerAntwort("CSV_BETRAG_UNGUELTIG", "Betragsformat ist ungültig.");
  }

  let ganz = "";
  let bruch = "";
  let m = DE_BETRAG_KOMMA_RE.exec(s);
  if (m) {
    ganz = m[1].replace(/\./g, "");
    bruch = m[2];
  } else if ((m = EN_BETRAG_PUNKT_RE.exec(s))) {
    ganz = m[1].replace(/,/g, "");
    bruch = m[2];
  } else if ((m = GANZZAHL_RE.exec(s))) {
    ganz = m[1];
  } else {
    return fehlerAntwort("CSV_BETRAG_UNGUELTIG", "Betragsformat wird nicht unterstützt.");
  }

  const gesamt = BigInt(ganz) * 100n + BigInt(bruch.padEnd(2, "0"));
  if (gesamt > BigInt(Number.MAX_SAFE_INTEGER)) {
    return fehlerAntwort("CSV_BETRAG_UEBERLAUF", "Betrag überschreitet den zulässigen Wertebereich.");
  }
  const abs = Number(gesamt);
  const vorzeichen = abs === 0 ? 0 : (negativ ? -1 : 1);
  return { ok: true, betragCentAbs: abs, vorzeichen, explizitesVorzeichen, waehrung };
}

function trennerErkennen(text) {
  let inQuotes = false;
  let semi = 0;
  let komma = 0;
  let hatZeichen = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') i += 1;
        else inQuotes = false;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      hatZeichen = true;
    } else if (ch === ";") {
      semi += 1;
      hatZeichen = true;
    } else if (ch === ",") {
      komma += 1;
      hatZeichen = true;
    } else if (ch === "\n" || ch === "\r") {
      if (hatZeichen) break;
    } else if (ch !== " " && ch !== "\t") {
      hatZeichen = true;
    }
  }
  if (semi > 0 && semi >= komma) return ";";
  if (komma > 0) return ",";
  return null;
}

/**
 * RFC-4180-konformer linearer CSV-Tokenizer.
 * @param {string} text
 * @param {string} trenner
 * @param {number} maxZeilen
 */
function rfc4180Parsen(text, trenner, maxZeilen) {
  const datensaetze = [];
  let i = 0;
  const n = text.length;
  let zeileNr = 1;
  let feld = "";
  let zeile = [];
  let zeileStartNr = 1;
  let inQuotes = false;
  let feldHatInhalt = false;
  let feldWarQuotiert = false;
  let nachQuote = false;
  let kopfGesehen = false;

  const zeileAbschliessen = () => {
    zeile.push(feld);
    const istLeer = !feldWarQuotiert && zeile.length === 1 && zeile[0].trim() === "";
    if (!istLeer) {
      if (!kopfGesehen) {
        kopfGesehen = true;
      } else if (datensaetze.length >= maxZeilen) {
        return fehlerAntwort("CSV_ZU_VIELE_ZEILEN", `CSV-Datei überschreitet das Zeilenlimit (${maxZeilen}).`);
      }
      datensaetze.push({ zeileNr: zeileStartNr, felder: zeile });
    }
    zeile = [];
    feld = "";
    feldHatInhalt = false;
    feldWarQuotiert = false;
    nachQuote = false;
    return null;
  };

  while (i < n) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          feld += '"';
          i += 2;
        } else {
          inQuotes = false;
          nachQuote = true;
          i += 1;
        }
      } else {
        if (ch === "\r") {
          if (text[i + 1] === "\n") {
            feld += "\n";
            i += 2;
          } else {
            feld += "\r";
            i += 1;
          }
          zeileNr += 1;
        } else {
          if (ch === "\n") zeileNr += 1;
          feld += ch;
          i += 1;
        }
      }
      continue;
    }

    if (nachQuote) {
      if (ch === trenner) {
        zeile.push(feld);
        feld = "";
        feldHatInhalt = false;
        feldWarQuotiert = false;
        nachQuote = false;
        i += 1;
        continue;
      }
      if (ch === "\r" || ch === "\n") {
        if (ch === "\r" && text[i + 1] === "\n") i += 2;
        else i += 1;
        const err = zeileAbschliessen();
        if (err) return err;
        zeileNr += 1;
        zeileStartNr = zeileNr;
        continue;
      }
      if (ch === " " || ch === "\t") {
        i += 1;
        continue;
      }
      return fehlerAntwort("CSV_SYNTAX", `Unerwartetes Zeichen nach schließendem Anführungszeichen in Zeile ${zeileNr}.`);
    }

    if (ch === '"') {
      if (feldHatInhalt && feld.trim().length > 0) {
        return fehlerAntwort("CSV_SYNTAX", `Unerwartetes Anführungszeichen in Zeile ${zeileNr}.`);
      }
      feld = "";
      inQuotes = true;
      feldWarQuotiert = true;
      feldHatInhalt = true;
      i += 1;
      continue;
    }

    if (ch === trenner) {
      zeile.push(feld);
      feld = "";
      feldHatInhalt = false;
      feldWarQuotiert = false;
      i += 1;
      continue;
    }

    if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i += 2;
      else i += 1;
      const err = zeileAbschliessen();
      if (err) return err;
      zeileNr += 1;
      zeileStartNr = zeileNr;
      continue;
    }

    if (!feldHatInhalt && zeile.length === 0) {
      zeileStartNr = zeileNr;
    }
    feld += ch;
    feldHatInhalt = true;
    i += 1;
  }

  if (inQuotes) {
    return fehlerAntwort("CSV_SYNTAX", "Ungeschlossenes Anführungszeichen am Dateiende.");
  }

  if (zeile.length > 0 || feld.length > 0 || feldWarQuotiert) {
    const err = zeileAbschliessen();
    if (err) return err;
  }

  return { ok: true, datensaetze };
}

function kopfzeileZuordnen(kopfFelder) {
  const spalten = Object.create(null);
  const aliasZuKanonisch = new Map();
  for (const [kanonisch, menge] of Object.entries(SPALTEN_ALIASE)) {
    for (const a of menge) aliasZuKanonisch.set(a, kanonisch);
  }

  for (let idx = 0; idx < kopfFelder.length; idx += 1) {
    const schluessel = spaltenSchluesselNormalisieren(kopfFelder[idx]);
    if (!schluessel) continue;
    const kanonisch = aliasZuKanonisch.get(schluessel);
    if (!kanonisch) continue;
    if (Object.hasOwn(spalten, kanonisch)) {
      return fehlerAntwort("CSV_SPALTE_DOPPELT", `Doppelte Zuordnung für CSV-Spalte '${kanonisch}'.`);
    }
    spalten[kanonisch] = idx;
  }

  const pflicht = ["buchungstag", "betrag"];
  const fehlend = pflicht.filter((f) => !Object.hasOwn(spalten, f));
  if (fehlend.length > 0) {
    return fehlerAntwort("CSV_SPALTE_FEHLT", `Pflichtspalten fehlen im CSV-Kopf: ${fehlend.join(", ")}.`);
  }
  return { ok: true, spalten };
}

/**
 * Parst einen Bank-Kontoauszug im CSV-Format als Fallback zu ISO 20022 CAMT.
 * @param {string | Uint8Array | Buffer} eingabe
 * @param {{ trenner?: ";" | ",", maxBytes?: number, maxZeilen?: number, standardWaehrung?: string }} [opt]
 */
export function csvKontoauszugParsen(eingabe, opt = {}) {
  const maxBytes = Number.isInteger(opt.maxBytes) && opt.maxBytes > 0 && opt.maxBytes <= CSV_MAX_BYTES
    ? opt.maxBytes
    : CSV_MAX_BYTES;
  const maxZeilen = Number.isInteger(opt.maxZeilen) && opt.maxZeilen > 0 && opt.maxZeilen <= CSV_MAX_ZEILEN
    ? opt.maxZeilen
    : CSV_MAX_ZEILEN;
  const standardWaehrungRoh = typeof opt.standardWaehrung === "string"
    ? opt.standardWaehrung.trim().toUpperCase()
    : "EUR";
  if (!WAEHRUNG_MUSTER.test(standardWaehrungRoh)) {
    return fehlerAntwort("CSV_WAEHRUNG_UNGUELTIG", "Ungültige Standardwährung.");
  }

  let bytes;
  if (typeof eingabe === "string") {
    bytes = Buffer.from(eingabe, "utf8");
  } else if (eingabe instanceof Uint8Array) {
    bytes = Buffer.from(eingabe.buffer, eingabe.byteOffset, eingabe.byteLength);
  } else {
    return fehlerAntwort("CSV_EINGABE", "CSV-Eingabe muss eine Zeichenkette oder Bytefolge sein.");
  }
  if (bytes.length === 0) {
    return fehlerAntwort("CSV_LEER", "CSV-Eingabe ist leer.");
  }
  if (bytes.length > maxBytes) {
    return fehlerAntwort("CSV_ZU_GROSS", `CSV-Eingabe überschreitet die Größenbegrenzung (${maxBytes} Bytes).`);
  }

  const sha256 = createHash("sha256").update(bytes).digest("hex");

  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return fehlerAntwort("CSV_ENCODING", "CSV-Eingabe ist kein gültiges UTF-8.");
  }
  if (text.includes("\0")) {
    return fehlerAntwort("CSV_NULLBYTE", "CSV-Eingabe enthält unzulässige Nullbytes.");
  }
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1);
  }
  if (text.trim().length === 0) {
    return fehlerAntwort("CSV_LEER", "CSV-Eingabe enthält keine Daten.");
  }

  let trenner;
  if (opt.trenner !== undefined) {
    if (opt.trenner !== ";" && opt.trenner !== ",") {
      return fehlerAntwort("CSV_TRENNER_UNGUELTIG", "Zulässige CSV-Trennzeichen sind ausschließlich ';' oder ','.");
    }
    trenner = opt.trenner;
  } else {
    trenner = trennerErkennen(text);
    if (!trenner) {
      return fehlerAntwort("CSV_TRENNER_UNGUELTIG", "CSV-Trennzeichen konnte nicht eindeutig erkannt werden.");
    }
  }

  const parsed = rfc4180Parsen(text, trenner, maxZeilen);
  if (!parsed.ok) return parsed;
  if (parsed.datensaetze.length === 0) {
    return fehlerAntwort("CSV_KOPFZEILE_FEHLT", "CSV-Kopfzeile fehlt.");
  }

  const kopfFelder = parsed.datensaetze[0].felder;
  const erwartetSpalten = kopfFelder.length;
  const nachlaufendeLeerspalte = erwartetSpalten > 1 && kopfFelder[erwartetSpalten - 1].trim() === "";
  const zuordnung = kopfzeileZuordnen(kopfFelder);
  if (!zuordnung.ok) return zuordnung;
  const { spalten } = zuordnung;

  const warnungen = [];
  const eintraege = [];

  for (let idx = 1; idx < parsed.datensaetze.length; idx += 1) {
    const { zeileNr, felder } = parsed.datensaetze[idx];
    if (felder.length !== erwartetSpalten) {
      if (!(nachlaufendeLeerspalte && felder.length === erwartetSpalten - 1)) {
        return fehlerAntwort(
          "CSV_SYNTAX",
          `Spaltenanzahl in Zeile ${zeileNr} (${felder.length}) weicht von Kopfzeile (${erwartetSpalten}) ab.`,
        );
      }
    }

    const leseRoh = (key) => (Object.hasOwn(spalten, key) ? (felder[spalten[key]] ?? "") : "");

    const buchungstagRoh = leseRoh("buchungstag");
    const buchungstag = datumParsen(buchungstagRoh);
    if (!buchungstag) {
      return fehlerAntwort("CSV_DATUM_UNGUELTIG", `Ungültiger Buchungstag in Zeile ${zeileNr}.`);
    }

    const wertstellungRoh = leseRoh("wertstellung");
    let wertstellung = null;
    if (wertstellungRoh.trim().length > 0) {
      wertstellung = datumParsen(wertstellungRoh);
      if (!wertstellung) {
        return fehlerAntwort("CSV_DATUM_UNGUELTIG", `Ungültige Wertstellung in Zeile ${zeileNr}.`);
      }
    }

    const betragRes = betragParsen(leseRoh("betrag"));
    if (betragRes.ok === false) {
      return fehlerAntwort(betragRes.code, `Zeile ${zeileNr}: ${betragRes.fehler}`);
    }

    const shRoh = leseRoh("sollHaben").trim().toUpperCase();
    /** @type {"CRDT" | "DBIT"} */
    let sollHaben;
    let hatExpliziteRichtung = false;
    let istGutschriftExplizit = false;
    if (shRoh) {
      if (SOLL_WERTE.has(shRoh)) {
        if (betragRes.explizitesVorzeichen && betragRes.vorzeichen === 1) {
          return fehlerAntwort("CSV_BETRAG_UNGUELTIG", `Zeile ${zeileNr}: Widerspruch zwischen '+'-Vorzeichen und Soll-Kennzeichen.`);
        }
        sollHaben = "DBIT";
        hatExpliziteRichtung = true;
      } else if (HABEN_WERTE.has(shRoh)) {
        if (betragRes.vorzeichen === -1) {
          return fehlerAntwort("CSV_BETRAG_UNGUELTIG", `Zeile ${zeileNr}: Widerspruch zwischen '-'-Vorzeichen und Haben-Kennzeichen.`);
        }
        sollHaben = "CRDT";
        hatExpliziteRichtung = true;
        istGutschriftExplizit = true;
      } else {
        return fehlerAntwort("CSV_BETRAG_UNGUELTIG", `Zeile ${zeileNr}: Unbekanntes Soll/Haben-Kennzeichen.`);
      }
    } else {
      sollHaben = betragRes.vorzeichen === -1 ? "DBIT" : "CRDT";
      if (betragRes.explizitesVorzeichen) {
        hatExpliziteRichtung = true;
        istGutschriftExplizit = betragRes.vorzeichen === 1;
      }
    }

    const waehrungSpalteRoh = leseRoh("waehrung").trim().toUpperCase();
    let waehrung = standardWaehrungRoh;
    if (waehrungSpalteRoh) {
      if (!WAEHRUNG_MUSTER.test(waehrungSpalteRoh)) {
        return fehlerAntwort("CSV_WAEHRUNG_UNGUELTIG", `Ungültige Währung in Zeile ${zeileNr}.`);
      }
      if (betragRes.waehrung && betragRes.waehrung !== waehrungSpalteRoh) {
        return fehlerAntwort("CSV_WAEHRUNG_UNGUELTIG", `Währungskonflikt zwischen Betrags- und Währungsspalte in Zeile ${zeileNr}.`);
      }
      waehrung = waehrungSpalteRoh;
    } else if (betragRes.waehrung) {
      waehrung = betragRes.waehrung;
    }

    const gebuehrenRoh = leseRoh("gebuehren");
    let gebuehrenCent = 0;
    /** @type {string | null} */
    let gebuehrenWaehrung = null;
    const gebuehrenDetails = [];
    if (gebuehrenRoh.trim().length > 0) {
      const gebRes = betragParsen(gebuehrenRoh);
      if (!gebRes.ok) {
        return fehlerAntwort("CSV_GEBUEHR_UNGUELTIG", `Zeile ${zeileNr}: Ungültiger Gebührenbetrag.`);
      }
      if (gebRes.waehrung && gebRes.waehrung !== waehrung) {
        return fehlerAntwort("CSV_WAEHRUNG_UNGUELTIG", `Zeile ${zeileNr}: Währungskonflikt zwischen Betrags- und Gebührenspalte.`);
      }
      if (gebRes.betragCentAbs > 0) {
        gebuehrenCent = gebRes.betragCentAbs;
        gebuehrenWaehrung = gebRes.waehrung || waehrung;
        gebuehrenDetails.push({
          betragCent: gebuehrenCent,
          waehrung: gebuehrenWaehrung,
          cdtDbtInd: "DBIT",
          inklusive: null,
          typCode: null,
          typPrtry: "CSV_GEBUEHR",
          traeger: null,
        });
      }
    }

    const vzRoh = leseRoh("verwendungszweck");
    const gegenparteiRoh = leseRoh("gegenpartei");
    const ibanRoh = leseRoh("iban");
    const e2eRoh = leseRoh("endToEndId");
    const mandatRoh = leseRoh("mandatId");
    const vorgangRoh = leseRoh("vorgang");
    const rCodeRoh = leseRoh("ruecklastCode");

    let iban = null;
    if (ibanRoh.trim().length > 0) {
      const normIban = ibanRoh.replace(/\s+/g, "").toUpperCase();
      if (IBAN_BASIS_MUSTER.test(normIban)) {
        iban = normIban;
      } else {
        warnungen.push(`Zeile ${zeileNr}: IBAN-Format nicht erkannt und verworfen.`);
      }
    }

    const rCodeRohSauber = rCodeRoh.trim();
    const rCodeSauber = rCodeRohSauber.toUpperCase();
    let rsnCd = null;
    let hatExplizitenRCode = false;
    if (rCodeSauber && !RCODE_PLATZHALTER_RE.test(rCodeSauber)) {
      const exakt = RCODE_EXAKT_RE.exec(rCodeSauber);
      const imRCode = exakt ? exakt[0] : (RCODE_TEXT_RE.exec(rCodeSauber)?.[1] ?? null);
      if (imRCode) {
        rsnCd = imRCode;
        hatExplizitenRCode = true;
      } else {
        rsnCd = formelNeutralisieren(rCodeRohSauber);
        hatExplizitenRCode = true;
      }
    }
    if (!rsnCd) {
      rsnCd = RCODE_TEXT_RE.exec(vorgangRoh.toUpperCase())?.[1]
        || RCODE_TEXT_RE.exec(vzRoh.toUpperCase())?.[1]
        || null;
    }

    const hatKeywordInVorgang = RUECKLAST_SCHLUESSEL_RE.test(vorgangRoh) || RUECKLAST_SCHLUESSEL_RE.test(rCodeRoh);
    const hatKeywordInVz = RUECKLAST_SCHLUESSEL_RE.test(vzRoh);
    const istRuecklastschrift = hatExplizitenRCode
      || (hatKeywordInVorgang && !(hatExpliziteRichtung && istGutschriftExplizit))
      || (sollHaben === "DBIT" && (Boolean(rsnCd) || hatKeywordInVz));

    const verwendungszweck = formelNeutralisieren(vzRoh);
    const gegenpartei = formelNeutralisieren(gegenparteiRoh) || null;
    const endToEndId = formelNeutralisieren(e2eRoh) || null;
    const mandatId = formelNeutralisieren(mandatRoh) || null;
    const addtlInf = formelNeutralisieren(vorgangRoh) || null;

    eintraege.push({
      id: `csv-${sha256.slice(0, 12)}-${zeileNr}`,
      buchungstag,
      wertstellung,
      betragCent: betragRes.betragCentAbs,
      sollHaben,
      waehrung,
      verwendungszweck,
      gegenpartei,
      iban,
      endToEndId,
      mandatId,
      rsnCd,
      addtlInf,
      istRuecklastschrift,
      gebuehrenCent,
      gebuehrenWaehrung,
      gebuehrenDetails,
      rohZeileNr: zeileNr,
    });
  }

  return {
    ok: true,
    typ: "csv",
    sha256,
    anzahlZeilen: eintraege.length,
    eintraege,
    warnungen,
  };
}
