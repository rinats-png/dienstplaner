/* ==========================================================================
   RECHNUNG-PDF & XRECHNUNG (WR-05 / W-R10, 2026-12-28)

   Reine JS-Generatoren ohne Fremdbibliotheken, ohne Netzverkehr:
   - Mehrseitiges A4-PDF im CENTRIC Crystal 1.5 Layout (Helvetica, WinAnsi,
     Kopf, Absender/Empfänger, Rechnungsdaten, Leistungszeitraum, paginierte
     Positionstabelle mit Kopfzeilen-Wiederholung, USt.-Aufschlüsselung,
     Zahlungs-/SEPA-Hinweise, Fußzeile „Seite X / Y“).
   - Prominentes Wasserzeichen „ENTWURF / TESTRECHNUNG“ auf jeder Seite,
     sobald istTestrechnung !== false oder modus !== "produktiv".
   - Strukturiertes EN-16931 / XRechnung 3.0 UBL-XML (Invoice/CreditNote)
     mit strengem XML-Escaping, exakter BigInt-Cent-Arithmetik (0 Floats)
     und §-14-UStG-Prüfung. Keine unbelegte Zertifizierungsbehauptung.
   ========================================================================== */

import { createHash } from "node:crypto";
import { pdfText, WINANSI } from "../angebot-pdf.mjs";
import { htmlEscape, euroFormat } from "../testrechnung-html.mjs";
import { ustg14PflichtfelderPruefen, USTG_AUFBEWAHRUNG_JAHRE } from "../rechnungsausgang.mjs";
import { bicNormalisieren, glaeubigerIdNormalisieren, ibanNormalisieren } from "../zahlungsadapter.mjs";
import { rechnungsSteuerkennungAuswaehlen, ustIdPruefen } from "../steuerkennungen.mjs";

export const KONFORMITAETS_HINWEIS = "Technisch vorbereitet — keine externe Zertifizierungs-/Validierungsbehauptung";

export const CRYSTAL_FARBEN = Object.freeze({
  brand: "#8f412b",
  cream: "#fff4e2",
  accent: "#ffb066",
  ink: "#302721",
  muted: "#625950",
  line: "#d8cec4",
  surface: "#f7f3ee",
  warn: "#991b1b",
  watermark: "#c8b8ab",
});

const SEITE_H_MM = 297;
const RAND_L_MM = 16;
const RAND_R_MM = 194;
const INHALT_B_MM = RAND_R_MM - RAND_L_MM;
const MAX_TEXT_ZEICHEN = 500;
const STEUERZEICHEN_OHNE_TAB = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g; // eslint-disable-line no-control-regex
const RE_EMAIL_EINFACH = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;
const RE_SCHEME_ID = /^[0-9A-Z]{2,4}$/;
const RE_LAND_ISO2 = /^[A-Z]{2}$/;
const RE_UST_ID_BR_CO_09 = /^[A-Z]{2}[0-9A-Z+*]{2,12}$/;
const ERLAUBTE_STEUERKATEGORIEN = new Set(["S", "Z", "E", "AE"]);
const RE_PLZ_ORT_ZEILE = /^(?:([A-Z]{1,2})\s*-\s*)?(\d{4,10})\s+(\p{L}.*)$/u;
const RE_LAND_DE = /^(?:DE|Deutschland|Germany)$/i;
const RE_ISO_DATUM = /^(\d{4})-(\d{2})-(\d{2})$/;
const RE_ZEITRAUM_ISO_SPANNE = /^(\d{4}-\d{2}-\d{2})(?:\s+(?:bis|to|[–-])\s+|\s*\/\s*)(\d{4}-\d{2}-\d{2})$/i;

function gueltigesIsoDatum(wert) {
  const s = typeof wert === "string" ? wert.trim() : "";
  const m = RE_ISO_DATUM.exec(s);
  if (!m) return "";
  const jahr = Number(m[1]);
  const monat = Number(m[2]);
  const tag = Number(m[3]);
  if (jahr < 1000) return "";
  const d = new Date(Date.UTC(jahr, monat - 1, tag));
  if (d.getUTCFullYear() !== jahr || d.getUTCMonth() !== monat - 1 || d.getUTCDate() !== tag) return "";
  return s;
}

function periodenGrenzenAufloesen(rechnung) {
  const startRoh = typeof rechnung.leistungszeitraumVon === "string"
    ? rechnung.leistungszeitraumVon.trim()
    : (typeof rechnung.zeitraumVon === "string" ? rechnung.zeitraumVon.trim() : "");
  const endRoh = typeof rechnung.leistungszeitraumBis === "string"
    ? rechnung.leistungszeitraumBis.trim()
    : (typeof rechnung.zeitraumBis === "string" ? rechnung.zeitraumBis.trim() : "");
  const beschreibung = sauberText(rechnung.zeitraum || rechnung.monat, 200);

  if (startRoh || endRoh) {
    const startDate = startRoh ? gueltigesIsoDatum(startRoh) : "";
    const endDate = endRoh ? gueltigesIsoDatum(endRoh) : "";
    if ((startRoh && !startDate) || (endRoh && !endDate)) {
      return { startDate: "", endDate: "", beschreibung, fehler: "format" };
    }
    if (startDate && endDate && startDate > endDate) {
      return { startDate: "", endDate: "", beschreibung, fehler: "reihenfolge" };
    }
    return { startDate, endDate, beschreibung, fehler: null };
  }

  const spanne = beschreibung ? RE_ZEITRAUM_ISO_SPANNE.exec(beschreibung) : null;
  if (spanne) {
    const startDate = gueltigesIsoDatum(spanne[1]);
    const endDate = gueltigesIsoDatum(spanne[2]);
    if (!startDate || !endDate) {
      return { startDate: "", endDate: "", beschreibung, fehler: "format" };
    }
    if (startDate > endDate) {
      return { startDate: "", endDate: "", beschreibung, fehler: "reihenfolge" };
    }
    return { startDate, endDate, beschreibung, fehler: null };
  }

  return { startDate: "", endDate: "", beschreibung, fehler: null };
}

/** Strukturierter Fehler bei ungültigen oder fehlenden Pflichtangaben im Rechnungs-PDF. */
export class RechnungValidierungsFehler extends Error {
  /**
   * @param {string} code
   * @param {string} grund
   * @param {Record<string, any>} [details]
   */
  constructor(code, grund, details = {}) {
    super(grund);
    this.name = "RechnungValidierungsFehler";
    this.code = code;
    this.grund = grund;
    this.details = details;
  }
}

/** Strukturierter Fehler bei fehlenden EN-16931-/XRechnung-3.0-BR-DE-Pflichtangaben (ohne Werte-Leak). */
export class XRechnungValidierungsFehler extends Error {
  /**
   * @param {string[]} fehlend
   * @param {Record<string, any>} [details]
   */
  constructor(fehlend, details = {}) {
    const liste = Array.isArray(fehlend) ? [...fehlend] : [];
    super(`XRechnung 3.0 Pflichtfelder fehlen oder sind ungültig: ${liste.join(", ")}`);
    this.name = "XRechnungValidierungsFehler";
    this.code = "XRECHNUNG_PFLICHTFELDER_FEHLEN";
    this.fehlend = Object.freeze(liste);
    this.details = details;
  }
}

/**
 * Zerlegt kombinierte Anschriften (z. B. „Musterstraße 1\n20095 Hamburg“ oder „Teststraße 1, 10115 Berlin“)
 * deterministisch in Straße, PLZ, Ort und Ländercode — ohne fehlende Angaben zu erfinden.
 * Explizite Felder in `explizit` haben immer Vorrang.
 * @param {string} [roh]
 * @param {{ strasse?: string, plz?: string, ort?: string, land?: string }} [explizit]
 */
export function anschriftZerlegen(roh = "", explizit = {}) {
  const e = istObj(explizit) ? explizit : {};
  let strasse = sauberText(e.strasse, 200);
  let plz = sauberText(e.plz, 20);
  let ort = sauberText(e.ort, 120);
  const landVorgabe = e.land !== undefined && e.land !== null && String(e.land).trim() !== "";
  const landKandidat = landVorgabe ? sauberText(e.land, 10).toUpperCase() : "";
  let land = RE_LAND_ISO2.test(landKandidat) ? landKandidat : "";
  const landUngueltig = landVorgabe && !land;

  const zeilen = String(roh ?? "")
    .replace(STEUERZEICHEN_OHNE_TAB, "")
    .split(/\r?\n/)
    .map((z) => sauberText(z, 200))
    .filter(Boolean);
  const segmente = zeilen.length === 1 && zeilen[0].includes(",")
    ? zeilen[0].split(",").map((s) => sauberText(s, 200)).filter(Boolean)
    : zeilen;

  if (segmente.length > 0 && RE_LAND_DE.test(segmente[segmente.length - 1])) {
    segmente.pop();
    if (!landVorgabe && !land) land = "DE";
  }

  let trefferIndex = -1;
  for (let i = segmente.length - 1; i >= 0; i -= 1) {
    const m = RE_PLZ_ORT_ZEILE.exec(segmente[i]);
    if (m) {
      trefferIndex = i;
      if (!plz) plz = m[2];
      if (!ort) ort = sauberText(m[3], 120);
      if (!landVorgabe && !land && m[1]) {
        land = m[1] === "D" ? "DE" : (RE_LAND_ISO2.test(m[1]) ? m[1] : "");
      }
      break;
    }
    if (segmente[i].includes(",")) {
      const teile = segmente[i].split(",").map((s) => sauberText(s, 200)).filter(Boolean);
      const letzte = teile[teile.length - 1];
      const mTeil = letzte ? RE_PLZ_ORT_ZEILE.exec(letzte) : null;
      if (mTeil) {
        trefferIndex = i;
        if (!plz) plz = mTeil[2];
        if (!ort) ort = sauberText(mTeil[3], 120);
        if (!landVorgabe && !land && mTeil[1]) {
          land = mTeil[1] === "D" ? "DE" : (RE_LAND_ISO2.test(mTeil[1]) ? mTeil[1] : "");
        }
        if (!strasse) {
          const davor = [...segmente.slice(0, i), ...teile.slice(0, -1)].filter(Boolean);
          strasse = sauberText(davor.join(", "), 200);
        }
        break;
      }
    }
  }

  if (!strasse) {
    if (trefferIndex >= 0) {
      strasse = sauberText(segmente.slice(0, trefferIndex).join(", "), 200);
    } else if (segmente.length > 0) {
      strasse = sauberText(segmente.join(", "), 200);
    }
  }

  if (!landVorgabe && !land) land = "DE";
  return { strasse, plz, ort, land, landUngueltig };
}

function endpointAufloesen({ endpointId, endpointScheme, email }) {
  const id = sauberText(endpointId, 200);
  const scheme = sauberText(endpointScheme, 10).toUpperCase();
  if (id) {
    if (scheme) {
      if (!RE_SCHEME_ID.test(scheme)) return { id: "", schemeID: "", fehler: "scheme_ungueltig" };
      return { id, schemeID: scheme, fehler: null };
    }
    if (RE_EMAIL_EINFACH.test(id)) return { id, schemeID: "EM", fehler: null };
    return { id: "", schemeID: "", fehler: "scheme_fehlt" };
  }
  const mail = sauberText(email, 200);
  if (mail && RE_EMAIL_EINFACH.test(mail)) return { id: mail, schemeID: "EM", fehler: null };
  return { id: "", schemeID: "", fehler: null };
}

function telefonBereinigen(wert) {
  const tel = sauberText(wert, 60);
  if (!tel || (tel.match(/\d/g) || []).length < 3) return "";
  return tel;
}

const istObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const mm = (v) => (v * 72) / 25.4;

function pdfRgb(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || ""));
  if (!m) return "0 0 0";
  return [0, 2, 4].map((i) => (parseInt(m[1].slice(i, i + 2), 16) / 255).toFixed(3)).join(" ");
}

function sauberText(wert, max = MAX_TEXT_ZEICHEN) {
  return String(wert ?? "")
    .replace(STEUERZEICHEN_OHNE_TAB, "")
    .replace(/\r\n|\r|\n|\t/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Strenges XML-1.0-Escaping über den gemeinsamen Helfer aus testrechnung-html.mjs inkl. C1-Steuerzeichen. */
export function xmlEscape(wert) {
  return htmlEscape(String(wert ?? "").replace(/[\u007F-\u009F]/g, ""));
}

/** Prüft, ob die Rechnung als Entwurf/Testrechnung mit Wasserzeichen markiert werden muss (fail-closed). */
export function istWasserzeichenAktiv(rechnung, opt = {}) {
  const r = istObj(rechnung) ? rechnung : {};
  const o = istObj(opt) ? opt : {};
  const testflag = o.istTestrechnung !== undefined ? o.istTestrechnung : r.istTestrechnung;
  return testflag !== false || o.modus !== "produktiv";
}

/**
 * Formatiert exakte Cent-Ganzzahlen (BigInt oder Safe-Integer) als Dezimalstring mit 2 Nachkommastellen.
 * Nutzt ausschließlich BigInt — null Gleitkommaarithmetik.
 * @param {bigint | number | string} cent
 * @returns {string}
 */
export function centZuDezimal(cent) {
  let wert;
  if (typeof cent === "bigint") {
    wert = cent;
  } else if (typeof cent === "number") {
    if (!Number.isSafeInteger(cent)) throw new Error("Cent-Betrag muss eine sichere Ganzzahl sein.");
    wert = BigInt(cent);
  } else if (typeof cent === "string" && /^-?\d+$/.test(cent.trim())) {
    wert = BigInt(cent.trim());
  } else {
    throw new Error("Ungültiger Cent-Betrag für BigInt-Formatierung.");
  }
  const negativ = wert < 0n;
  const abs = negativ ? -wert : wert;
  const euro = abs / 100n;
  const rest = (abs % 100n).toString().padStart(2, "0");
  return `${negativ ? "-" : ""}${euro.toString()}.${rest}`;
}

/** Prüft bereits in Cent angegebene Ganzzahlen (BigInt, Safe-Integer oder Ziffernstring) ohne 100er-Multiplikation. */
function centZuBigInt(wert) {
  if (typeof wert === "bigint") return wert;
  if (typeof wert === "number") {
    if (!Number.isSafeInteger(wert)) throw new Error("Cent-Betrag muss eine sichere Ganzzahl sein.");
    return BigInt(wert);
  }
  if (typeof wert === "string" && /^-?\d+$/.test(wert.trim())) return BigInt(wert.trim());
  throw new Error("Ungültiger Cent-Betrag.");
}

function zahlZuHalfUpBigIntCent(wert) {
  if (wert === 0) return 0n;
  const sign = wert < 0 ? -1n : 1n;
  const abs = Math.abs(wert);
  if (abs <= 1e13) {
    const skaliert = Math.floor(Number(abs.toPrecision(15)) * 100 + 0.5 + 1e-12);
    if (Number.isSafeInteger(skaliert)) return sign * BigInt(skaliert);
  }
  return euroZuBigIntCent(wert.toFixed(2));
}

/** Parst einen Euro-Wert deterministisch per Zeichenketten-Logik in BigInt-Cent (HALF-UP, null Float-Addition). */
function euroZuBigIntCent(wert) {
  if (typeof wert === "bigint") return wert;
  if (typeof wert === "number") {
    if (!Number.isFinite(wert)) return 0n;
    return zahlZuHalfUpBigIntCent(wert);
  }
  if (typeof wert === "string") {
    const s = wert.trim().replace(/\s+/g, "").replace("€", "").replace(",", ".");
    const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(s);
    if (!m) throw new Error("Ungültiger Dezimalbetrag.");
    const vor = BigInt(m[2]) * 100n;
    const nach = BigInt((m[3] || "").padEnd(2, "0"));
    const summe = vor + nach;
    return m[1] === "-" ? -summe : summe;
  }
  return 0n;
}

/** Rundet `(basisCent * satzHundertstel) / 10000` kaufmännisch (half-away-from-zero) in BigInt. */
function berechneSteuerCentBigInt(nettoCent, satzHundertstel) {
  const negativ = nettoCent < 0n;
  const absNetto = negativ ? -nettoCent : nettoCent;
  const absSatz = satzHundertstel < 0n ? -satzHundertstel : satzHundertstel;
  const steuer = (absNetto * absSatz + 5000n) / 10000n;
  return negativ && steuer !== 0n ? -steuer : steuer;
}

function steuersatzZuHundertstel(satz) {
  if (typeof satz === "bigint") return satz;
  if (typeof satz === "number" && Number.isFinite(satz)) return zahlZuHalfUpBigIntCent(satz);
  if (typeof satz === "string") return euroZuBigIntCent(satz);
  return 0n;
}

function dezimalProzent(satzHundertstel) {
  const abs = satzHundertstel < 0n ? -satzHundertstel : satzHundertstel;
  const ganz = abs / 100n;
  const nach = (abs % 100n).toString().padStart(2, "0");
  return `${satzHundertstel < 0n ? "-" : ""}${ganz.toString()}.${nach}`;
}

function euroAnzeigeAusCent(cent) {
  const str = centZuDezimal(cent);
  const negativ = str.startsWith("-");
  const [ganz, nach] = (negativ ? str.slice(1) : str).split(".");
  const gruppiert = ganz.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const alsZahl = Number(`${negativ ? "-" : ""}${ganz}.${nach}`);
  if (Number.isSafeInteger(Number(ganz)) && Math.abs(alsZahl) < 1e12) {
    return euroFormat(alsZahl);
  }
  return `${negativ ? "-" : ""}${gruppiert},${nach} €`;
}

function parseMengeScaled(roh) {
  if (roh === undefined || roh === null || String(roh).trim() === "") {
    return { text: "1", wert: 1n, skala: 1n };
  }
  const s = String(roh).trim().replace(/\s+/g, "").replace(",", ".");
  const m = /^(-?)(\d+)(?:\.(\d{1,6}))?$/.exec(s);
  if (!m) throw new Error("Ungültige Menge.");
  const skala = 10n ** BigInt((m[3] || "").length);
  const abs = BigInt(m[2]) * skala + BigInt(m[3] || "0");
  const wert = m[1] === "-" ? -abs : abs;
  return { text: s, wert, skala };
}

function multipliziereCentMitMenge(cent, menge) {
  const prod = cent * menge.wert;
  if (menge.skala === 1n) return prod;
  const neg = prod < 0n;
  const abs = neg ? -prod : prod;
  const gerundet = (abs + menge.skala / 2n) / menge.skala;
  return neg && gerundet !== 0n ? -gerundet : gerundet;
}

function teileCentDurchMenge(gesamtCent, menge) {
  if (menge.wert === 0n) return 0n;
  const num = gesamtCent * menge.skala;
  const neg = num < 0n;
  const abs = neg ? -num : num;
  const denNeg = menge.wert < 0n;
  const absDen = denNeg ? -menge.wert : menge.wert;
  const gerundet = (abs + absDen / 2n) / absDen;
  return (neg !== denNeg) && gerundet !== 0n ? -gerundet : gerundet;
}

function gueltigerSteuersatzWert(wert) {
  if (typeof wert === "bigint") return wert;
  if (typeof wert === "number") return Number.isFinite(wert) ? wert : undefined;
  if (typeof wert === "string") {
    const sauber = wert.trim().replace(",", ".");
    if (sauber === "") return undefined;
    const geparst = Number(sauber);
    return Number.isFinite(geparst) ? sauber : undefined;
  }
  return undefined;
}

function effektiverSteuersatz(rechnung) {
  if (rechnung) {
    for (const kandidat of [rechnung.steuersatz, rechnung.ustSatz]) {
      if (kandidat === undefined || kandidat === null) continue;
      const gueltig = gueltigerSteuersatzWert(kandidat);
      if (gueltig !== undefined) return gueltig;
    }
  }
  return 19;
}

function steuerKategorieAufloesen(rohKategorie, satzH, kleinunternehmer) {
  const kat = sauberText(rohKategorie, 4).toUpperCase();
  if (kleinunternehmer === true) {
    return { kategorie: "E", fehler: kat && kat !== "E" ? "satz_kategorie_konflikt" : null };
  }
  if (satzH < 0n || satzH > 10000n) {
    return { kategorie: "S", fehler: "satz_bereich" };
  }
  if (kat) {
    if (!ERLAUBTE_STEUERKATEGORIEN.has(kat)) {
      return { kategorie: satzH === 0n ? "Z" : "S", fehler: "kategorie_ungueltig" };
    }
    if ((satzH > 0n && kat !== "S") || (satzH === 0n && kat === "S")) {
      return { kategorie: kat, fehler: "satz_kategorie_konflikt" };
    }
    return { kategorie: kat, fehler: null };
  }
  return { kategorie: satzH === 0n ? "Z" : "S", fehler: null };
}

function normalizePositionen(rechnung) {
  const roh = Array.isArray(rechnung && rechnung.positionen) ? rechnung.positionen : [];
  const defaultSatzH = steuersatzZuHundertstel(effektiverSteuersatz(rechnung));
  const kleinunternehmer = rechnung?.betreiber?.kleinunternehmer === true;
  return roh.map((p, idx) => {
    const pos = istObj(p) ? p : {};
    const mengeQuelle = pos.mengeZahl !== undefined && pos.mengeZahl !== null ? pos.mengeZahl : pos.menge;
    const menge = parseMengeScaled(mengeQuelle);
    const posSteuerWert = pos.steuersatz !== undefined && pos.steuersatz !== null
      ? gueltigerSteuersatzWert(pos.steuersatz)
      : undefined;
    const satzH = posSteuerWert !== undefined ? steuersatzZuHundertstel(posSteuerWert) : defaultSatzH;
    let gesamtCent;
    if (pos.gesamtCent !== undefined) gesamtCent = centZuBigInt(pos.gesamtCent);
    else if (pos.betragCent !== undefined) gesamtCent = centZuBigInt(pos.betragCent);
    else if (pos.betrag !== undefined) gesamtCent = euroZuBigIntCent(pos.betrag);
    else if (pos.einzelCent !== undefined) gesamtCent = multipliziereCentMitMenge(centZuBigInt(pos.einzelCent), menge);
    else if (pos.einzel !== undefined) gesamtCent = multipliziereCentMitMenge(euroZuBigIntCent(pos.einzel), menge);
    else gesamtCent = 0n;

    let einzelCent;
    if (pos.einzelCent !== undefined) einzelCent = centZuBigInt(pos.einzelCent);
    else if (pos.einzel !== undefined) einzelCent = euroZuBigIntCent(pos.einzel);
    else if (menge.wert !== 0n) einzelCent = teileCentDurchMenge(gesamtCent, menge);
    else einzelCent = 0n;

    const katErg = steuerKategorieAufloesen(pos.steuerKategorie ?? rechnung?.steuerKategorie, satzH, kleinunternehmer);
    return {
      posNr: String(idx + 1),
      beschreibung: sauberText(pos.text, 300) || sauberText(pos.beschreibung, 300) || `Position ${idx + 1}`,
      menge: sauberText(menge.text, 20),
      einheitCode: sauberText(pos.einheitCode, 10) || "C62",
      einzelCent,
      gesamtCent,
      steuersatzHundertstel: satzH,
      steuersatzProzent: dezimalProzent(satzH),
      steuerKategorie: katErg.kategorie,
      steuerFehler: katErg.fehler,
    };
  });
}

function berechneSummen(rechnung, positionen) {
  let zeilenSummeCent = 0n;
  /** @type {Map<string, { satzH: bigint, basisCent: bigint, kategorie: string }>} */
  const steuerGruppen = new Map();

  for (const p of positionen) {
    zeilenSummeCent += p.gesamtCent;
    const key = `${p.steuerKategorie}:${p.steuersatzHundertstel.toString()}`;
    const gruppe = steuerGruppen.get(key) || { satzH: p.steuersatzHundertstel, basisCent: 0n, rabattCent: 0n, kategorie: p.steuerKategorie };
    gruppe.basisCent += p.gesamtCent;
    steuerGruppen.set(key, gruppe);
  }

  const rohRabattCent = rechnung.rabattCent !== undefined
    ? centZuBigInt(rechnung.rabattCent)
    : (rechnung.rabattBetrag !== undefined ? euroZuBigIntCent(rechnung.rabattBetrag) : 0n);

  if (rohRabattCent < 0n) {
    throw new Error("rabattCent darf nicht negativ sein.");
  }

  let rabattCent = rohRabattCent;
  // Rechnungsrabatt proportional über alle positiven Steuergruppen verteilen; keine Gruppe darf negativ werden.
  // Ohne Positionen/Steuergruppen wird rabattCent auf 0 gekappt (verhindert BR-CO-13-Bruch).
  if (rohRabattCent > 0n && steuerGruppen.size === 0) {
    rabattCent = 0n;
  } else if (rohRabattCent > 0n && steuerGruppen.size > 0) {
    const sortiert = [...steuerGruppen.values()].sort((a, b) => (
      b.basisCent > a.basisCent ? 1 : b.basisCent < a.basisCent ? -1 : 0
    ));
    const gesamtBasis = sortiert.reduce((s, g) => s + (g.basisCent > 0n ? g.basisCent : 0n), 0n);
    rabattCent = gesamtBasis > 0n ? (rohRabattCent > gesamtBasis ? gesamtBasis : rohRabattCent) : 0n;
    if (gesamtBasis > 0n && rabattCent > 0n) {
      let verteilt = 0n;
      for (const g of sortiert) {
        if (g.basisCent <= 0n) continue;
        const anteil = (rabattCent * g.basisCent) / gesamtBasis;
        const abzug = anteil > g.basisCent ? g.basisCent : anteil;
        g.basisCent -= abzug;
        g.rabattCent += abzug;
        verteilt += abzug;
      }
      let rest = rabattCent - verteilt;
      for (const g of sortiert) {
        if (rest <= 0n) break;
        if (g.basisCent <= 0n) continue;
        const abzug = rest > g.basisCent ? g.basisCent : rest;
        g.basisCent -= abzug;
        g.rabattCent += abzug;
        rest -= abzug;
      }
    }
  }

  const nettoCent = rechnung.nettoCent !== undefined
    ? centZuBigInt(rechnung.nettoCent)
    : (zeilenSummeCent - rabattCent);

  const gruppen = [...steuerGruppen.values()].map((g) => {
    const steuerCent = berechneSteuerCentBigInt(g.basisCent, g.satzH);
    return {
      kategorie: g.kategorie,
      satzHundertstel: g.satzH,
      satzProzent: dezimalProzent(g.satzH),
      basisCent: g.basisCent,
      rabattCent: g.rabattCent,
      steuerCent,
    };
  });

  if (gruppen.length === 0) {
    const satzH = steuersatzZuHundertstel(effektiverSteuersatz(rechnung));
    const katErg = steuerKategorieAufloesen(rechnung.steuerKategorie, satzH, rechnung.betreiber?.kleinunternehmer === true);
    gruppen.push({
      kategorie: katErg.kategorie,
      satzHundertstel: satzH,
      satzProzent: dezimalProzent(satzH),
      basisCent: nettoCent,
      rabattCent: 0n,
      steuerCent: berechneSteuerCentBigInt(nettoCent, satzH),
      steuerFehler: katErg.fehler,
    });
  }

  const steuerSummeAusGruppen = gruppen.reduce((s, g) => s + g.steuerCent, 0n);
  const steuerCent = rechnung.steuerCent !== undefined ? centZuBigInt(rechnung.steuerCent) : steuerSummeAusGruppen;
  const bruttoCent = rechnung.bruttoCent !== undefined ? centZuBigInt(rechnung.bruttoCent) : (nettoCent + steuerCent);

  return {
    zeilenSummeCent,
    rabattCent,
    nettoCent,
    steuerCent,
    bruttoCent,
    gruppen,
  };
}

function pdfUmbruch(text, maxZeichen = 52) {
  const s = sauberText(text, 600);
  if (!s) return [""];
  const worte = s.split(" ");
  const out = [];
  let zeile = "";
  for (const w of worte) {
    if (!zeile) {
      if (w.length <= maxZeichen) zeile = w;
      else {
        for (let i = 0; i < w.length; i += maxZeichen) out.push(w.slice(i, i + maxZeichen));
      }
    } else if (zeile.length + 1 + w.length <= maxZeichen) {
      zeile += ` ${w}`;
    } else {
      out.push(zeile);
      if (w.length <= maxZeichen) zeile = w;
      else {
        for (let i = 0; i < w.length; i += maxZeichen) out.push(w.slice(i, i + maxZeichen));
        zeile = "";
      }
    }
  }
  if (zeile) out.push(zeile);
  return out.length ? out : [""];
}

function crystalMarkeOps(x, y, g) {
  const tx = (u) => mm(x + (u * g) / 100).toFixed(2);
  const ty = (v) => mm(SEITE_H_MM - (y + (v * g) / 100)).toFixed(2);
  const pt = (u, v) => `${tx(u)} ${ty(v)}`;
  const kreis = (cx, cy, r) => {
    const k = r * 0.55228475;
    return `${pt(cx, cy - r)} m ${pt(cx + k, cy - r)} ${pt(cx + r, cy - k)} ${pt(cx + r, cy)} c `
      + `${pt(cx + r, cy + k)} ${pt(cx + k, cy + r)} ${pt(cx, cy + r)} c `
      + `${pt(cx - k, cy + r)} ${pt(cx - r, cy + k)} ${pt(cx - r, cy)} c `
      + `${pt(cx - r, cy - k)} ${pt(cx - k, cy - r)} ${pt(cx, cy - r)} c f`;
  };
  const sw = mm(g * 0.104).toFixed(2);
  const tile = `${pt(50, 1.5)} m ${pt(9, 1.5)} ${pt(1.5, 9)} ${pt(1.5, 50)} c `
    + `${pt(1.5, 91)} ${pt(9, 98.5)} ${pt(50, 98.5)} c `
    + `${pt(91, 98.5)} ${pt(98.5, 91)} ${pt(98.5, 50)} c `
    + `${pt(98.5, 9)} ${pt(91, 1.5)} ${pt(50, 1.5)} c h f`;
  const arc = `1 J ${sw} w ${pdfRgb(CRYSTAL_FARBEN.cream)} RG `
    + `${pt(66.7, 36.6)} m ${pt(60.5, 29.0)} ${pt(46.0, 26.8)} ${pt(36.0, 34.0)} c `
    + `${pt(26.8, 41.0)} ${pt(26.8, 59.0)} ${pt(36.0, 66.0)} c `
    + `${pt(46.0, 73.2)} ${pt(60.5, 71.0)} ${pt(66.7, 63.4)} c S`;
  return `q ${pdfRgb(CRYSTAL_FARBEN.brand)} rg ${tile} ${arc} ${pdfRgb(CRYSTAL_FARBEN.accent)} rg ${kreis(69, 50, 5.1)} Q\n`;
}

function pdfSeiteOps(seite) {
  let ops = "";
  for (const r of seite.rechtecke || []) {
    ops += `q ${pdfRgb(r.fill)} rg ${mm(r.x).toFixed(2)} ${mm(SEITE_H_MM - r.y - r.h).toFixed(2)} ${mm(r.w).toFixed(2)} ${mm(r.h).toFixed(2)} re f Q\n`;
  }
  for (const mk of seite.marken || []) ops += crystalMarkeOps(mk.x, mk.y, mk.size);
  if (seite.wasserzeichenText) {
    // 40-Grad-Diagonale über die Seitenmitte (WinAnsi-gesichert)
    ops += `q ${pdfRgb(CRYSTAL_FARBEN.watermark)} rg BT /F2 36 Tf 0.766 0.643 -0.643 0.766 ${mm(38).toFixed(2)} ${mm(98).toFixed(2)} Tm (${pdfText(seite.wasserzeichenText)}) Tj ET Q\n`;
  }
  for (const l of seite.linien || []) {
    ops += `q ${pdfRgb(l.farbe || CRYSTAL_FARBEN.line)} RG ${(l.dicke || 0.4).toFixed(2)} w ${mm(l.x1).toFixed(2)} ${mm(SEITE_H_MM - l.y1).toFixed(2)} m ${mm(l.x2).toFixed(2)} ${mm(SEITE_H_MM - l.y2).toFixed(2)} l S Q\n`;
  }
  for (const z of seite.zeilen || []) {
    const font = z.bold ? "/F2" : "/F1";
    const farbe = pdfRgb(z.farbe || CRYSTAL_FARBEN.ink);
    ops += `BT ${font} ${z.size || 9} Tf ${farbe} ${mm(z.x).toFixed(2)} ${mm(SEITE_H_MM - z.y).toFixed(2)} Td (${pdfText(z.text)}) Tj ET\n`;
  }
  return ops;
}

function bauePdfDokument(seiten) {
  const kids = seiten.map((_, i) => `${5 + i * 2} 0 R`).join(" ");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${seiten.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  ];
  seiten.forEach((s, i) => {
    const ops = pdfSeiteOps(s);
    objs.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`,
      `<< /Length ${ops.length} >>\nstream\n${ops}endstream`,
    );
  });
  let pdf = "%PDF-1.4\n";
  const offs = [];
  objs.forEach((o, i) => {
    offs.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  offs.forEach((o) => {
    pdf += `${String(o).padStart(10, "0")} 00000 n \n`;
  });
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i += 1) bytes[i] = pdf.charCodeAt(i) & 0xff;
  return bytes;
}

/** Stellt sicher, dass WinAnsi-Sonderzeichen wie Euro über WINANSI referenziert und konsistent behandelt werden. */
export const UNTERSTUETZTE_WINANSI_ZEICHEN = Object.freeze(Object.keys(WINANSI));

/**
 * Erzeugt ein mehrseitiges Rechnungs-PDF im CENTRIC Crystal 1.5 Design (reines JS, 0 Fremdlibs).
 * @param {Record<string, any>} rechnung
 * @param {{ istTestrechnung?: boolean, modus?: string }} [opt]
 */
export function rechnungPdfErzeugen(rechnung, opt = {}) {
  const r = istObj(rechnung) ? rechnung : {};
  const bt = istObj(r.betreiber) ? r.betreiber : {};
  const positionen = normalizePositionen(r);
  const summen = berechneSummen(r, positionen);
  if (bt.kleinunternehmer === true && (summen.steuerCent !== 0n || summen.gruppen.some((g) => g.satzHundertstel !== 0n))) {
    throw new Error("Bei Kleinunternehmerregelung (§ 19 UStG) darf keine Umsatzsteuer ausgewiesen werden (§ 14c UStG).");
  }
  const wasserzeichen = istWasserzeichenAktiv(r, opt);
  const empfObjPdf = istObj(r.empfaenger) ? r.empfaenger : (istObj(r.kunde) ? r.kunde : {});
  const buyerAdrPdf = anschriftZerlegen(r.anschrift || r.mandantAnschrift, {
    strasse: r.strasse ?? r.streetName ?? r.empfaengerStrasse ?? empfObjPdf.strasse,
    plz: r.plz ?? r.postalZone ?? r.empfaengerPlz ?? empfObjPdf.plz,
    ort: r.ort ?? r.cityName ?? r.empfaengerOrt ?? empfObjPdf.ort,
    land: r.land ?? r.countryCode ?? r.empfaengerLand ?? empfObjPdf.land,
  });
  const steuerKategorienPdf = new Set(summen.gruppen.map((g) => g.kategorie));
  const steuerAuswahl = rechnungsSteuerkennungAuswaehlen(r, {
    ...opt,
    buyerLand: buyerAdrPdf.land,
    buyerUstId: r.empfaengerUstId ?? r.buyerUstId ?? empfObjPdf.ustId,
    steuerKategorien: steuerKategorienPdf,
    nurBestaetigt: !wasserzeichen && opt.nurBestaetigt !== false,
  });
  if (!wasserzeichen && !steuerAuswahl.ok) {
    throw new RechnungValidierungsFehler(steuerAuswahl.code, steuerAuswahl.grund, { steuerAuswahl });
  }
  const istEntwurf = r.status === "entwurf";
  const wasserzeichenText = wasserzeichen
    ? (istEntwurf ? "ENTWURF / TESTRECHNUNG" : "TESTRECHNUNG")
    : null;
  const artTitel = r.art === "storno" ? "GUTSCHRIFT / STORNO" : (wasserzeichen ? "TESTRECHNUNG" : "RECHNUNG");

  const neueSeite = (ersteSeite) => {
    const zeilen = [];
    const linien = [];
    const rechtecke = [];
    const marken = [];

    if (wasserzeichen) {
      rechtecke.push({ x: RAND_L_MM, y: 8, w: INHALT_B_MM, h: 7, fill: CRYSTAL_FARBEN.cream });
      zeilen.push({
        x: RAND_L_MM + 3,
        y: 12.8,
        size: 8.5,
        bold: true,
        farbe: CRYSTAL_FARBEN.warn,
        text: `${wasserzeichenText} - KEINE ZAHLUNGSFORDERUNG`,
      });
    }

    const kopfY = wasserzeichen ? 19 : 14;
    marken.push({ x: RAND_L_MM, y: kopfY, size: 10 });
    zeilen.push({ x: RAND_L_MM + 13, y: kopfY + 4.5, size: 13, bold: true, farbe: CRYSTAL_FARBEN.brand, text: "CENTRIC" });
    zeilen.push({ x: RAND_L_MM + 13, y: kopfY + 8.5, size: 8, farbe: CRYSTAL_FARBEN.muted, text: sauberText(bt.firma || "CENTRIC Dienstplanung", 80) });
    zeilen.push({ x: 132, y: kopfY + 5.5, size: 13, bold: true, farbe: CRYSTAL_FARBEN.ink, text: artTitel });
    linien.push({ x1: RAND_L_MM, y1: kopfY + 13, x2: RAND_R_MM, y2: kopfY + 13, farbe: CRYSTAL_FARBEN.brand, dicke: 1.0 });

    let y = kopfY + 20;
    if (ersteSeite) {
      // Absenderzeile + Empfänger links, Rechnungsmetadaten rechts
      zeilen.push({
        x: RAND_L_MM,
        y,
        size: 7.5,
        farbe: CRYSTAL_FARBEN.muted,
        text: sauberText([bt.firma, bt.anschrift].filter(Boolean).join(" · "), 90),
      });
      const empfZeilen = [
        sauberText(r.mandant || r.empfaengerName || "Rechnungsempfänger", 70),
        ...String(r.anschrift || "").split(/\r?\n/).map((z) => sauberText(z, 70)).filter(Boolean).slice(0, 4),
      ];
      let ey = y + 6;
      for (const ez of empfZeilen) {
        zeilen.push({ x: RAND_L_MM, y: ey, size: 9.5, bold: ey === y + 6, text: ez });
        ey += 4.6;
      }

      if (steuerAuswahl.ok && steuerAuswahl.buyerUstId) {
        zeilen.push({ x: RAND_L_MM, y: ey, size: 8.2, farbe: CRYSTAL_FARBEN.muted, text: `USt-IdNr. Empfänger: ${steuerAuswahl.buyerUstId}` });
        ey += 4.2;
      }

      const meta = [
        ["Rechnungsnummer:", sauberText(r.nummer || "OFFEN", 40)],
        ["Rechnungsdatum:", sauberText(r.datum || "-", 20)],
        ["Fällig am:", sauberText(r.faellig || "-", 20)],
        ["Leistungszeitraum:", sauberText(r.zeitraum || r.monat || "-", 40)],
        ...(r.bezug ? [["Bezug:", sauberText(r.bezug, 40)]] : []),
        ...(r.vertragId ? [["Vertrag:", sauberText(r.vertragId, 40)]] : []),
      ];
      let my = y + 4;
      for (const [label, wert] of meta) {
        zeilen.push({ x: 118, y: my, size: 8.5, farbe: CRYSTAL_FARBEN.muted, text: label });
        zeilen.push({ x: 152, y: my, size: 8.5, bold: label === "Rechnungsnummer:", text: wert });
        my += 4.6;
      }
      y = Math.max(ey, my) + 8;
    } else {
      zeilen.push({
        x: RAND_L_MM,
        y,
        size: 8.5,
        farbe: CRYSTAL_FARBEN.muted,
        text: `Fortsetzung zu Rechnung ${sauberText(r.nummer || "OFFEN", 40)}`,
      });
      y += 8;
    }

    return { zeilen, linien, rechtecke, marken, wasserzeichenText, y };
  };

  const tabellenKopf = (s) => {
    s.rechtecke.push({ x: RAND_L_MM, y: s.y - 4.2, w: INHALT_B_MM, h: 6.2, fill: CRYSTAL_FARBEN.surface });
    s.zeilen.push(
      { x: RAND_L_MM + 1, y: s.y, size: 8, bold: true, text: "Pos." },
      { x: RAND_L_MM + 11, y: s.y, size: 8, bold: true, text: "Beschreibung" },
      { x: 116, y: s.y, size: 8, bold: true, text: "Menge" },
      { x: 132, y: s.y, size: 8, bold: true, text: "Einzel" },
      { x: 155, y: s.y, size: 8, bold: true, text: "USt." },
      { x: 170, y: s.y, size: 8, bold: true, text: "Gesamt" },
    );
    s.linien.push({ x1: RAND_L_MM, y1: s.y + 2.2, x2: RAND_R_MM, y2: s.y + 2.2, farbe: CRYSTAL_FARBEN.line, dicke: 0.5 });
    s.y += 7;
  };

  const seiten = [];
  let aktuell = neueSeite(true);
  seiten.push(aktuell);
  tabellenKopf(aktuell);

  const seitenUntergrenze = 262;
  for (const pos of positionen) {
    const beschreibZeilen = pdfUmbruch(pos.beschreibung, 50);
    const zeilenHoehe = Math.max(1, beschreibZeilen.length) * 4.2 + 1.8;
    if (aktuell.y + zeilenHoehe > seitenUntergrenze) {
      aktuell = neueSeite(false);
      seiten.push(aktuell);
      tabellenKopf(aktuell);
    }
    aktuell.zeilen.push({ x: RAND_L_MM + 1, y: aktuell.y, size: 8.2, text: pos.posNr });
    beschreibZeilen.forEach((bz, idx) => {
      aktuell.zeilen.push({ x: RAND_L_MM + 11, y: aktuell.y + idx * 4.2, size: 8.2, text: bz });
    });
    aktuell.zeilen.push(
      { x: 116, y: aktuell.y, size: 8.2, text: pos.menge },
      { x: 132, y: aktuell.y, size: 8.2, text: euroAnzeigeAusCent(pos.einzelCent) },
      { x: 155, y: aktuell.y, size: 8.2, text: `${pos.steuersatzProzent.replace(".", ",")} %` },
      { x: 170, y: aktuell.y, size: 8.2, text: euroAnzeigeAusCent(pos.gesamtCent) },
    );
    aktuell.y += zeilenHoehe;
    aktuell.linien.push({ x1: RAND_L_MM, y1: aktuell.y - 1.2, x2: RAND_R_MM, y2: aktuell.y - 1.2, farbe: CRYSTAL_FARBEN.line, dicke: 0.2 });
  }

  // Summenblock + USt.-Aufschlüsselung + Zahlungsinformationen
  const blockBedarf = 48 + summen.gruppen.length * 4.5;
  if (aktuell.y + blockBedarf > seitenUntergrenze + 8) {
    aktuell = neueSeite(false);
    seiten.push(aktuell);
  }
  aktuell.y += 4;
  if (summen.rabattCent !== 0n) {
    aktuell.zeilen.push(
      { x: 122, y: aktuell.y, size: 8.5, farbe: CRYSTAL_FARBEN.muted, text: "Zwischensumme" },
      { x: 168, y: aktuell.y, size: 8.5, text: euroAnzeigeAusCent(summen.zeilenSummeCent) },
    );
    aktuell.y += 4.5;
    aktuell.zeilen.push(
      { x: 122, y: aktuell.y, size: 8.5, farbe: CRYSTAL_FARBEN.muted, text: sauberText(r.rabattText || "Rabatt", 28) },
      { x: 168, y: aktuell.y, size: 8.5, text: euroAnzeigeAusCent(-summen.rabattCent) },
    );
    aktuell.y += 4.5;
  }
  aktuell.zeilen.push(
    { x: 122, y: aktuell.y, size: 9, text: "Nettobetrag" },
    { x: 168, y: aktuell.y, size: 9, text: euroAnzeigeAusCent(summen.nettoCent) },
  );
  aktuell.y += 4.5;
  for (const g of summen.gruppen) {
    aktuell.zeilen.push(
      { x: 122, y: aktuell.y, size: 8.2, farbe: CRYSTAL_FARBEN.muted, text: `USt. ${g.satzProzent.replace(".", ",")} % (${g.kategorie}) auf ${euroAnzeigeAusCent(g.basisCent)}` },
      { x: 168, y: aktuell.y, size: 8.2, text: euroAnzeigeAusCent(g.steuerCent) },
    );
    aktuell.y += 4.2;
  }
  aktuell.linien.push({ x1: 122, y1: aktuell.y, x2: RAND_R_MM, y2: aktuell.y, farbe: CRYSTAL_FARBEN.brand, dicke: 0.8 });
  aktuell.y += 4.5;
  aktuell.zeilen.push(
    { x: 122, y: aktuell.y, size: 10.5, bold: true, farbe: CRYSTAL_FARBEN.brand, text: "Gesamtbetrag" },
    { x: 168, y: aktuell.y, size: 10.5, bold: true, farbe: CRYSTAL_FARBEN.brand, text: euroAnzeigeAusCent(summen.bruttoCent) },
  );
  aktuell.y += 9;

  if (bt.kleinunternehmer === true) {
    aktuell.zeilen.push({
      x: RAND_L_MM,
      y: aktuell.y,
      size: 8.2,
      farbe: CRYSTAL_FARBEN.muted,
      text: "Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.",
    });
    aktuell.y += 5;
  }

  const zahlInfo = [];
  if (r.mandatsRef || r.sepaEinzug) {
    zahlInfo.push(`SEPA-Lastschrift${r.mandatsRef ? ` · Mandatsreferenz: ${sauberText(r.mandatsRef, 40)}` : ""}`);
  } else {
    zahlInfo.push(`Zahlbar bis ${sauberText(r.faellig || "-", 20)} unter Angabe der Rechnungsnummer ${sauberText(r.nummer || "-", 40)}.`);
  }
  const bankZeile = [
    bt.bankname && `Bank: ${sauberText(bt.bankname, 40)}`,
    bt.iban && `IBAN: ${sauberText(bt.iban, 34)}`,
    bt.bic && `BIC: ${sauberText(bt.bic, 15)}`,
    bt.glaeubigerId && `Gläubiger-ID: ${sauberText(bt.glaeubigerId, 35)}`,
  ].filter(Boolean).join(" · ");
  if (bankZeile) zahlInfo.push(bankZeile);
  for (const zi of zahlInfo) {
    if (aktuell.y + 4.5 > seitenUntergrenze + 8) {
      aktuell = neueSeite(false);
      seiten.push(aktuell);
    }
    aktuell.zeilen.push({ x: RAND_L_MM, y: aktuell.y, size: 8, farbe: CRYSTAL_FARBEN.muted, text: zi });
    aktuell.y += 4.2;
  }

  // Eigene, umbrochfähige und niemals abgeschnittene Zeile für genau eine ausgewählte Steuerkennung (unabhängig vom Firmennamen).
  if (steuerAuswahl.ok && (steuerAuswahl.art === "ustId" || steuerAuswahl.art === "steuernummer")) {
    const steuerZeilen = pdfUmbruch(`${steuerAuswahl.label}: ${steuerAuswahl.wert}`, 86);
    if (aktuell.y + steuerZeilen.length * 4.2 + 2 > seitenUntergrenze + 8) {
      aktuell = neueSeite(false);
      seiten.push(aktuell);
    }
    aktuell.y += 1.5;
    for (const sz of steuerZeilen) {
      aktuell.zeilen.push({ x: RAND_L_MM, y: aktuell.y, size: 8.2, bold: true, farbe: CRYSTAL_FARBEN.ink, text: sz });
      aktuell.y += 4.2;
    }
  }

  // Fußzeile auf jeder Seite mit X / Y (ohne Steuerkennung, damit lange Firmennamen sie nie abschneiden).
  const gesamtSeiten = seiten.length;
  seiten.forEach((s, idx) => {
    s.linien.push({ x1: RAND_L_MM, y1: 277, x2: RAND_R_MM, y2: 277, farbe: CRYSTAL_FARBEN.line, dicke: 0.4 });
    const fussLinks = sauberText([
      bt.firma || "CENTRIC",
      bt.email || "",
      KONFORMITAETS_HINWEIS,
    ].filter(Boolean).join(" · "), 115);
    s.zeilen.push({ x: RAND_L_MM, y: 282, size: 7, farbe: CRYSTAL_FARBEN.muted, text: fussLinks });
    s.zeilen.push({ x: 176, y: 282, size: 7.5, bold: true, farbe: CRYSTAL_FARBEN.muted, text: `Seite ${idx + 1} / ${gesamtSeiten}` });
  });

  const pdf = bauePdfDokument(seiten);
  const sha256 = createHash("sha256").update(pdf).digest("hex");
  return {
    pdf,
    seiten: gesamtSeiten,
    bytes: pdf.byteLength,
    sha256,
    wasserzeichen,
    wasserzeichenText,
    konformitaetsHinweis: KONFORMITAETS_HINWEIS,
  };
}

/**
 * Erzeugt strukturiertes EN-16931 / XRechnung-3.0-UBL-XML (Invoice/CreditNote)
 * mit strengem XML-Escaping und exakter BigInt-Summenbildung.
 * Erfindet keine fehlenden Adress-, Endpunkt- oder Kontaktdaten; im strengen
 * Modus (`opt.strict === true` oder Nicht-Entwurf/Produktion) bricht die
 * Erzeugung bei fehlenden EN-16931-/BR-DE-Pflichtfeldern fail-closed ab.
 * Erhebt ausdrücklich KEINE unbelegte Zertifizierungs-/Validierungsbehauptung.
 * @param {Record<string, any>} rechnung
 * @param {{ istTestrechnung?: boolean, modus?: string, leitwegId?: string, strict?: boolean, sellerEndpointId?: string, sellerEndpointScheme?: string, buyerEmail?: string, buyerEndpointId?: string, buyerEndpointScheme?: string }} [opt]
 * @returns {{
 *   xml: string,
 *   bytes: number,
 *   sha256: string,
 *   ustg14: any,
 *   en16931: { ok: boolean, fehlend: string[] },
 *   summen: { zeilenSumme: string, rabatt: string, netto: string, steuer: string, brutto: string },
 *   istTestrechnung: boolean,
 *   profil: string,
 *   aufbewahrungJahre: number,
 *   konformitaetsHinweis: string,
 * }}
 * Hinweis zu `summen` vs. XML: `summen.zeilenSumme` ist die Roh-Positionssumme inkl. eventueller
 * negativer Abzugszeilen, und `summen.rabatt` ist nur der auf die positive Positionsbasis gedeckelte
 * Dokumentenrabatt (`rabattCent`). Im XML werden Zeilen mit `einzelCent < 0` nach BR-27 als
 * `<cac:AllowanceCharge>` (BG-20) abgebildet, sodass `<cbc:LineExtensionAmount>` und
 * `<cbc:AllowanceTotalAmount>` diese Umgliederung widerspiegeln; `summen.netto`, `summen.steuer`
 * und `summen.brutto` entsprechen immer `<cbc:TaxExclusiveAmount>`, `<cbc:TaxAmount>` bzw.
 * `<cbc:TaxInclusiveAmount>` / `<cbc:PayableAmount>`. Rein negative Storno-/Gutschrift-Belege
 * (`art === "storno"`, TypeCode `381`) werden im XML sowie in `summen` gemäß EN 16931
 * BR-16/BR-27/BR-CO-* mit positiven Beträgen auf `<cac:CreditNoteLine>`, `<cac:TaxTotal>`
 * und `<cac:LegalMonetaryTotal>` ausgegeben.
 */
export function xrechnungXmlErzeugen(rechnung, opt = {}) {
  const r = istObj(rechnung) ? rechnung : {};
  const bt = istObj(r.betreiber) ? r.betreiber : {};
  const empfObj = istObj(r.empfaenger) ? r.empfaenger : (istObj(r.kunde) ? r.kunde : {});
  const positionen = normalizePositionen(r);
  const summen = berechneSummen(r, positionen);
  const wasserzeichen = istWasserzeichenAktiv(r, opt);
  const istStorno = r.art === "storno";
  const ustg14 = ustg14PflichtfelderPruefen(r, { ...opt, istErechnung: true });

  const sellerAdr = anschriftZerlegen(bt.anschrift, {
    strasse: bt.strasse ?? bt.streetName,
    plz: bt.plz ?? bt.postalZone,
    ort: bt.ort ?? bt.cityName,
    land: bt.land ?? bt.countryCode,
  });
  const buyerAdr = anschriftZerlegen(r.anschrift || r.mandantAnschrift, {
    strasse: r.strasse ?? r.streetName ?? r.empfaengerStrasse ?? empfObj.strasse,
    plz: r.plz ?? r.postalZone ?? r.empfaengerPlz ?? empfObj.plz,
    ort: r.ort ?? r.cityName ?? r.empfaengerOrt ?? empfObj.ort,
    land: r.land ?? r.countryCode ?? r.empfaengerLand ?? empfObj.land,
  });
  const sellerEmailRoh = sauberText(bt.email, 200);
  const sellerEmail = RE_EMAIL_EINFACH.test(sellerEmailRoh) ? sellerEmailRoh : "";
  const sellerTelefon = telefonBereinigen(bt.telefon ?? bt.phone ?? bt.tel);
  const sellerKontaktName = sauberText(bt.kontaktName ?? bt.ansprechpartner ?? bt.contactName, 120);
  const steuerKategorien = new Set(summen.gruppen.map((g) => g.kategorie));
  const buyerUstIdRoh = sauberText(r.empfaengerUstId ?? r.buyerUstId ?? empfObj.ustId, 60);
  const buyerUstIdPruef = buyerUstIdRoh ? ustIdPruefen(buyerUstIdRoh) : null;
  const buyerUstIdXml = buyerUstIdPruef && buyerUstIdPruef.ok && !buyerUstIdPruef.istPlatzhalter
    ? buyerUstIdPruef.wert
    : "";
  const strikt = opt.strict === true || !wasserzeichen;
  const steuerAuswahl = rechnungsSteuerkennungAuswaehlen(r, {
    ...opt,
    istErechnung: true,
    buyerLand: buyerAdr.land,
    buyerUstId: buyerUstIdRoh,
    steuerKategorien,
    nurBestaetigt: strikt && opt.nurBestaetigt !== false,
  });
  const sellerUstId = steuerAuswahl.ok && steuerAuswahl.art === "ustId" ? steuerAuswahl.wert : "";
  const sellerSteuernummer = steuerAuswahl.ok && steuerAuswahl.art === "steuernummer" ? steuerAuswahl.wert : "";
  const sellerUstIdRoh = sauberText(bt.ustId, 60).replace(/\s+/g, "").toUpperCase();
  const sellerUstIdUngueltig = Boolean(
    sellerUstIdRoh
    && !RE_UST_ID_BR_CO_09.test(sellerUstIdRoh)
    && !(steuerAuswahl.code === "STEUERKENNUNG_FALSCHER_TYP"),
  );
  const sellerIbanRoh = sauberText(bt.iban, 60);
  const sellerIban = sellerIbanRoh ? (ibanNormalisieren(sellerIbanRoh) || "") : "";
  const sellerIbanUngueltig = Boolean(sellerIbanRoh && !sellerIban);
  const mandatsRefXml = sauberText(r.mandatsRef, 35);
  const istLastschrift = Boolean(mandatsRefXml || r.sepaEinzug === true);
  const sellerBicRoh = sauberText(bt.bic, 30);
  const sellerBic = sellerBicRoh ? (bicNormalisieren(sellerBicRoh.replace(/\s+/g, "")) || "") : "";
  const sellerBicUngueltig = Boolean(!mandatsRefXml && !istLastschrift && sellerBicRoh && !sellerBic);
  const sellerGlaeubigerIdRoh = sauberText(bt.glaeubigerId, 35);
  const sellerGlaeubigerId = sellerGlaeubigerIdRoh ? (glaeubigerIdNormalisieren(sellerGlaeubigerIdRoh) || "") : "";
  const sellerGlaeubigerIdUngueltig = Boolean(istLastschrift && sellerGlaeubigerIdRoh && !sellerGlaeubigerId);
  const debtorIbanRoh = sauberText(r.schuldnerIban ?? r.payerIban ?? r.mandatIban, 60);
  const debtorIban = debtorIbanRoh ? (ibanNormalisieren(debtorIbanRoh) || "") : "";
  const debtorIbanUngueltig = Boolean(istLastschrift && debtorIbanRoh && !debtorIban);
  const befreiungsGrund = sauberText(r.steuerBefreiungsGrund ?? r.steuerHinweis, 200)
    || (bt.kleinunternehmer === true ? "Kleinunternehmer gemäß § 19 UStG" : "");
  const befreiungsCode = sauberText(r.steuerBefreiungsCode, 40).toUpperCase();
  const brauchtSteuerId = summen.gruppen.some((g) => ["S", "Z", "E", "AE", "K", "G", "L", "M"].includes(g.kategorie));
  const sellerEndpoint = endpointAufloesen({
    endpointId: opt.sellerEndpointId ?? bt.endpointId,
    endpointScheme: opt.sellerEndpointScheme ?? bt.endpointScheme,
    email: sellerEmail,
  });
  const buyerEndpoint = endpointAufloesen({
    endpointId: opt.buyerEndpointId ?? r.buyerEndpointId ?? r.empfaengerEndpointId ?? r.endpointId ?? empfObj.endpointId,
    endpointScheme: opt.buyerEndpointScheme ?? r.buyerEndpointScheme ?? r.empfaengerEndpointScheme ?? r.endpointScheme ?? empfObj.endpointScheme,
    email: opt.buyerEmail ?? r.empfaengerEmail ?? r.rechnungEmail ?? r.email ?? empfObj.email,
  });
  const periode = periodenGrenzenAufloesen(r);

  const en16931Fehlend = [];
  const rechnungNummer = sauberText(r.nummer, 80);
  const issueDate = gueltigesIsoDatum(r.datum);
  const faelligGesetzt = r.faellig !== undefined && r.faellig !== null && (typeof r.faellig !== "string" || r.faellig.trim() !== "");
  const faelligIso = typeof r.faellig === "string" ? gueltigesIsoDatum(r.faellig) : "";
  const buyerName = sauberText(r.mandant, 200) || sauberText(r.empfaengerName, 200);
  const sellerFirma = sauberText(bt.firma, 200);
  const bezugXml = sauberText(r.bezug, 80);
  const vertragIdXml = sauberText(r.vertragId, 80);
  if (!rechnungNummer) en16931Fehlend.push("BT-1 / BR-2 (nummer / ID)");
  if (!issueDate) en16931Fehlend.push("BT-2 / BR-3 (datum / IssueDate)");
  if (faelligGesetzt && !faelligIso) en16931Fehlend.push("BT-9 (faellig / DueDate ungültiges ISO-Datum)");
  else if (!istStorno && !faelligIso && summen.bruttoCent > 0n) {
    en16931Fehlend.push("BT-9 / BT-20 / BR-CO-25 (faellig / DueDate oder PaymentTerms erforderlich)");
  }
  if (!buyerName) en16931Fehlend.push("BT-44 / BR-7 (mandant|empfaengerName / Buyer RegistrationName)");
  if (positionen.length === 0) en16931Fehlend.push("BG-25 / BR-16 (positionen)");
  if (!sellerAdr.ort) en16931Fehlend.push("BT-37 (betreiber.ort / CityName)");
  if (!sellerAdr.plz) en16931Fehlend.push("BT-38 (betreiber.plz / PostalZone)");
  if (sellerAdr.landUngueltig) en16931Fehlend.push("BT-40 (betreiber.land / CountryCode)");
  if (sellerEndpoint.fehler) en16931Fehlend.push("BT-34 (betreiber.endpointScheme / EndpointID)");
  else if (!sellerEndpoint.id) en16931Fehlend.push("BT-34 (betreiber.endpointId|email / EndpointID)");
  if (sellerUstIdUngueltig) en16931Fehlend.push("BT-31 / BR-CO-09 (betreiber.ustId muss mit 2-stelligem ISO-Ländercode beginnen)");
  if (!steuerAuswahl.ok) {
    if (steuerAuswahl.code === "STEUERKENNUNG_EU_USTID_FEHLT") {
      en16931Fehlend.push(`BT-31 / § 14a UStG (${steuerAuswahl.grund})`);
    } else if (steuerAuswahl.code === "STEUERKENNUNG_EMPFAENGER_USTID_FEHLT" || steuerAuswahl.code === "STEUERKENNUNG_EMPFAENGER_USTID_UNGUELTIG") {
      en16931Fehlend.push(`BT-48 / § 14a UStG (${steuerAuswahl.grund})`);
    } else if (brauchtSteuerId || steuerAuswahl.code === "STEUERKENNUNG_FALSCHER_TYP" || steuerAuswahl.code === "STEUERKENNUNG_PLATZHALTER" || steuerAuswahl.code === "STEUERKENNUNG_UNBESTAETIGT") {
      en16931Fehlend.push(`BT-31 / BT-32 / BR-DE-16 (${steuerAuswahl.code}: ${steuerAuswahl.grund})`);
    }
  } else if (brauchtSteuerId && !sellerUstId && !sellerSteuernummer) {
    en16931Fehlend.push("BT-31 / BT-32 / BR-DE-16 (betreiber.ustId|steuernummer)");
  }
  if (!sellerKontaktName) en16931Fehlend.push("BT-41 / BR-DE-5 (betreiber.kontaktName / Contact/Name)");
  if (!sellerTelefon) en16931Fehlend.push("BT-42 / BR-DE-6 (betreiber.telefon / Contact/Telephone)");
  if (!sellerEmail) en16931Fehlend.push("BT-43 / BR-DE-7 (betreiber.email / Contact/ElectronicMail)");
  if (r.sepaEinzug === true && !mandatsRefXml) en16931Fehlend.push("BT-89 / BR-DE-25-a (SEPA-Lastschrift erfordert mandatsRef / PaymentMandate/ID)");
  if (sellerIbanUngueltig) en16931Fehlend.push("BT-84 / IBAN-Syntax (betreiber.iban / PayeeFinancialAccount/ID)");
  else if (!istLastschrift && !sellerIban) en16931Fehlend.push("BT-84 / BR-DE-23-a (betreiber.iban / PayeeFinancialAccount/ID)");
  if (sellerBicUngueltig) en16931Fehlend.push("BT-86 / BIC-Syntax (betreiber.bic / FinancialInstitutionBranch/ID)");
  if (sellerGlaeubigerIdUngueltig) en16931Fehlend.push("BT-90 / Gläubiger-ID-Syntax (betreiber.glaeubigerId / PartyIdentification/ID)");
  else if (istLastschrift && !sellerGlaeubigerId) en16931Fehlend.push("BT-90 / BR-DE-30 (betreiber.glaeubigerId / PartyIdentification/ID)");
  if (debtorIbanUngueltig) en16931Fehlend.push("BT-91 / IBAN-Syntax (schuldnerIban / PayerFinancialAccount/ID)");
  else if (istLastschrift && !debtorIban) en16931Fehlend.push("BT-91 / BR-DE-31 (schuldnerIban / PayerFinancialAccount/ID)");
  if (bt.kleinunternehmer === true && (summen.steuerCent !== 0n || summen.gruppen.some((g) => g.satzHundertstel !== 0n))) {
    en16931Fehlend.push("BT-119 / § 19 / § 14c UStG (Kleinunternehmer darf keine Umsatzsteuer ausweisen)");
  }
  const steuerFehlerSet = new Set([
    ...positionen.map((p) => p.steuerFehler).filter(Boolean),
    ...summen.gruppen.map((g) => g.steuerFehler).filter(Boolean),
  ]);
  if (steuerFehlerSet.has("satz_bereich")) {
    en16931Fehlend.push("BT-119 / BT-152 / BR-S-05 (Steuersatz muss zwischen 0 % und 100 % liegen)");
  }
  if (steuerFehlerSet.has("kategorie_ungueltig")) {
    en16931Fehlend.push("BT-118 / BT-151 (unbekannte Steuerkategorie; erlaubt: S, Z, E, AE)");
  }
  if (steuerFehlerSet.has("satz_kategorie_konflikt")) {
    en16931Fehlend.push("BT-118 / BT-119 / BR-S-05 / BR-Z-05 / BR-E-05 / BR-AE-05 (Steuerkategorie passt nicht zum Steuersatz)");
  }
  if (summen.gruppen.some((g) => g.kategorie === "E") && !befreiungsGrund && !befreiungsCode) {
    en16931Fehlend.push("BT-120 / BT-121 / BR-E-10 (Steuerbefreiungsgrund oder Code für Kategorie E erforderlich)");
  }
  if (!buyerAdr.ort) en16931Fehlend.push("BT-52 (ort / CityName)");
  if (!buyerAdr.plz) en16931Fehlend.push("BT-53 (plz / PostalZone)");
  if (buyerAdr.landUngueltig) en16931Fehlend.push("BT-55 (land / CountryCode)");
  if (buyerEndpoint.fehler) en16931Fehlend.push("BT-49 (endpointScheme / EndpointID)");
  else if (!buyerEndpoint.id) en16931Fehlend.push("BT-49 (empfaengerEmail|endpointId / EndpointID)");
  if (periode.fehler === "format") {
    en16931Fehlend.push("BT-73 / BT-74 (Leistungszeitraum StartDate/EndDate ungültiges ISO-Datum)");
  } else if (periode.fehler === "reihenfolge") {
    en16931Fehlend.push("BT-73 / BT-74 / BR-CO-19 (Leistungszeitraum StartDate <= EndDate)");
  }

  // § 14 UStG für EN-16931-Eingabeformen (strukturierte Adressen, Cent-Felder, ustSatz & Mischsteuersätze) prüfen.
  const defaultSatzH = steuersatzZuHundertstel(effektiverSteuersatz(r));
  const steuerAusGruppenCent = summen.gruppen.reduce((s, g) => s + g.steuerCent, 0n);
  const summenKonsistent = summen.bruttoCent === summen.nettoCent + summen.steuerCent
    && summen.steuerCent === steuerAusGruppenCent
    && summen.zeilenSummeCent - summen.rabattCent === summen.nettoCent;
  const hatAbweichendenPositionsSteuersatz = summen.gruppen.some((g) => g.satzHundertstel !== defaultSatzH);
  const ustg14PruefObj = {
    ...r,
    mandant: r.mandant || r.empfaengerName,
    land: buyerAdr.land,
    ...(buyerUstIdRoh ? { empfaengerUstId: buyerUstIdRoh } : {}),
    anschrift: r.anschrift || r.mandantAnschrift || [buyerAdr.strasse, [buyerAdr.plz, buyerAdr.ort].filter(Boolean).join(" ")].filter(Boolean).join(", "),
    zeitraum: r.zeitraum || (periode.startDate || periode.endDate ? [periode.startDate, periode.endDate].filter(Boolean).join(" bis ") : ""),
    betreiber: {
      ...bt,
      anschrift: bt.anschrift || [sellerAdr.strasse, [sellerAdr.plz, sellerAdr.ort].filter(Boolean).join(" ")].filter(Boolean).join(", "),
    },
    positionen: Array.isArray(r.positionen) ? r.positionen.map((p) => {
      if (!istObj(p)) return p;
      const mengeText = p.menge !== undefined && p.menge !== null && String(p.menge).trim() !== ""
        ? String(p.menge)
        : (p.mengeZahl !== undefined && p.mengeZahl !== null ? String(p.mengeZahl) : "");
      return { ...p, menge: mengeText };
    }) : r.positionen,
    steuersatz: Number(dezimalProzent(defaultSatzH)),
    netto: Number(centZuDezimal(summen.nettoCent)),
    steuer: Number(centZuDezimal(summen.steuerCent)),
    brutto: Number(centZuDezimal(summen.bruttoCent)),
  };
  const ustg14Eff = ustg14PflichtfelderPruefen(ustg14PruefObj, { ...opt, istErechnung: true });
  if (!ustg14Eff.ok) {
    const bereitsGeprueft = new Set([
      "datum (§ 14 Abs. 4 Nr. 3 UStG)",
      "mandant (§ 14 Abs. 4 Nr. 1 UStG)",
      "positionen (§ 14 Abs. 4 Nr. 5 UStG)",
      "betreiber.steuernummer|ustId (§ 14 Abs. 4 Nr. 2 UStG)",
      "steuersatz_kleinunternehmer_0 (§ 19 / § 14c UStG)",
    ]);
    for (const f of ustg14Eff.fehlend) {
      if (bereitsGeprueft.has(f)) continue;
      if (f.includes("STEUERKENNUNG_") && !steuerAuswahl.ok) continue;
      if (f === "summenabgleich (§ 14 Abs. 4 Nr. 7-8 UStG)" && summenKonsistent && hatAbweichendenPositionsSteuersatz) continue;
      if (!en16931Fehlend.includes(f)) en16931Fehlend.push(f);
    }
  }
  if (!summenKonsistent) {
    const summenHinweis = "BT-110 / BT-112 / § 14 Abs. 4 Nr. 7-8 UStG (Summenabgleich)";
    if (!en16931Fehlend.includes(summenHinweis)) en16931Fehlend.push(summenHinweis);
  }

  const en16931 = {
    ok: en16931Fehlend.length === 0,
    fehlend: en16931Fehlend,
  };
  if (strikt && !en16931.ok) {
    throw new XRechnungValidierungsFehler(en16931.fehlend, { en16931, ustg14 });
  }

  const rootTag = istStorno ? "CreditNote" : "Invoice";
  const ns = istStorno
    ? "urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2"
    : "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2";
  const typeCodeTag = istStorno ? "CreditNoteTypeCode" : "InvoiceTypeCode";
  const typeCode = istStorno ? "381" : "380";
  const lineTag = istStorno ? "CreditNoteLine" : "InvoiceLine";
  const qtyTag = istStorno ? "CreditedQuantity" : "InvoicedQuantity";
  const buyerRef = sauberText(opt.leitwegId, 80)
    || sauberText(r.leitwegId, 80)
    || sauberText(r.vertragId, 80)
    || sauberText(r.mandantId, 80)
    || "OHNE-REFERENZ";
  const waehrung = "EUR";

  // Negative Einzelpreise (EN 16931 BR-27) dürfen nicht als <cbc:PriceAmount> erscheinen:
  // - Bei regulären Rechnungen (380) werden Abzugszeilen (gesamtCent < 0) als <cac:AllowanceCharge> (BG-20) abgebildet.
  // - Bei rein negativen Stornos/Gutschriften (381) werden Zeilen und Summen gemäß BR-16/BR-27/BR-CO-* positiv normiert.
  for (const p of positionen) {
    if (p.einzelCent < 0n && p.gesamtCent > 0n) {
      throw new XRechnungValidierungsFehler(
        ["BT-146 / BR-27 (negativer Einzelpreis mit positivem Gesamtbetrag)"],
        { en16931, ustg14 },
      );
    }
  }
  const istStornoNegativ = istStorno
    && positionen.length > 0
    && positionen.every((p) => (p.einzelCent <= 0n && p.gesamtCent <= 0n) || (p.einzelCent >= 0n && p.gesamtCent < 0n))
    && positionen.some((p) => p.gesamtCent < 0n || p.einzelCent < 0n);
  if (istStornoNegativ && (summen.nettoCent > 0n || summen.steuerCent > 0n || summen.bruttoCent > 0n)) {
    throw new XRechnungValidierungsFehler(
      ["BT-109 / BT-112 / BR-CO-13 (Storno mit negativen Positionen und positiven Summen)"],
      { en16931, ustg14 },
    );
  }

  const xmlPositionen = [];
  const xmlRabattPositionen = [];
  if (istStornoNegativ) {
    for (const p of positionen) {
      xmlPositionen.push({
        ...p,
        menge: p.menge.startsWith("-") ? p.menge.slice(1) : p.menge,
        einzelCent: p.einzelCent < 0n ? -p.einzelCent : p.einzelCent,
        gesamtCent: p.gesamtCent < 0n ? -p.gesamtCent : p.gesamtCent,
      });
    }
  } else {
    for (const p of positionen) {
      if (p.einzelCent < 0n) {
        if (p.gesamtCent < 0n) {
          xmlRabattPositionen.push(p);
        }
        continue;
      }
      xmlPositionen.push(p);
    }
  }
  if (positionen.length > 0 && xmlPositionen.length === 0) {
    throw new XRechnungValidierungsFehler(
      ["BG-25 / BR-16 (mindestens eine Position mit nicht-negativem Einzelpreis)"],
      { en16931, ustg14 },
    );
  }
  const xmlGruppen = istStornoNegativ
    ? summen.gruppen.map((g) => ({
      ...g,
      basisCent: g.basisCent < 0n ? -g.basisCent : g.basisCent,
      rabattCent: 0n,
      steuerCent: g.steuerCent < 0n ? -g.steuerCent : g.steuerCent,
    }))
    : summen.gruppen;
  const xmlSummenZeilenCent = istStornoNegativ ? -summen.zeilenSummeCent : summen.zeilenSummeCent;
  const xmlNettoCent = istStornoNegativ ? -summen.nettoCent : summen.nettoCent;
  const xmlSteuerCent = istStornoNegativ ? -summen.steuerCent : summen.steuerCent;
  const xmlBruttoCent = istStornoNegativ ? -summen.bruttoCent : summen.bruttoCent;
  const xmlZeilenSummeCent = xmlPositionen.reduce((s, p) => s + p.gesamtCent, 0n);

  const steuerSubtotals = xmlGruppen.map((g) => {
    const befreiungXml = [];
    if (g.kategorie === "E") {
      if (befreiungsCode) befreiungXml.push(`        <cbc:TaxExemptionReasonCode>${xmlEscape(befreiungsCode)}</cbc:TaxExemptionReasonCode>`);
      if (befreiungsGrund) befreiungXml.push(`        <cbc:TaxExemptionReason>${xmlEscape(befreiungsGrund)}</cbc:TaxExemptionReason>`);
    } else if (g.kategorie === "AE") {
      const aeCode = befreiungsCode || "VATEX-EU-AE";
      const aeGrund = befreiungsGrund || "Steuerschuldumkehr (Reverse Charge)";
      befreiungXml.push(`        <cbc:TaxExemptionReasonCode>${xmlEscape(aeCode)}</cbc:TaxExemptionReasonCode>`);
      befreiungXml.push(`        <cbc:TaxExemptionReason>${xmlEscape(aeGrund)}</cbc:TaxExemptionReason>`);
    }
    return [
      "    <cac:TaxSubtotal>",
      `      <cbc:TaxableAmount currencyID="${waehrung}">${centZuDezimal(g.basisCent)}</cbc:TaxableAmount>`,
      `      <cbc:TaxAmount currencyID="${waehrung}">${centZuDezimal(g.steuerCent)}</cbc:TaxAmount>`,
      "      <cac:TaxCategory>",
      `        <cbc:ID>${xmlEscape(g.kategorie)}</cbc:ID>`,
      `        <cbc:Percent>${xmlEscape(g.satzProzent)}</cbc:Percent>`,
      ...befreiungXml,
      "        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>",
      "      </cac:TaxCategory>",
      "    </cac:TaxSubtotal>",
    ].join("\n");
  }).join("\n");

  const rabattGrund = sauberText(r.rabattText, 100) || "Rabatt";
  const allowanceCharges = [
    ...xmlGruppen
      .filter((g) => g.rabattCent > 0n)
      .map((g) => ({
        grund: rabattGrund,
        betragCent: g.rabattCent,
        kategorie: g.kategorie,
        satzProzent: g.satzProzent,
      })),
    ...xmlRabattPositionen.map((p) => ({
      grund: sauberText(p.beschreibung, 100) || "Rabatt",
      betragCent: -p.gesamtCent,
      kategorie: p.steuerKategorie,
      satzProzent: p.steuersatzProzent,
    })),
  ];
  const xmlAllowanceTotalCent = allowanceCharges.reduce((s, a) => s + a.betragCent, 0n);
  const allowanceXml = allowanceCharges.map((a) => [
    "  <cac:AllowanceCharge>",
    "    <cbc:ChargeIndicator>false</cbc:ChargeIndicator>",
    `    <cbc:AllowanceChargeReason>${xmlEscape(a.grund)}</cbc:AllowanceChargeReason>`,
    `    <cbc:Amount currencyID="${waehrung}">${centZuDezimal(a.betragCent)}</cbc:Amount>`,
    "    <cac:TaxCategory>",
    `      <cbc:ID>${xmlEscape(a.kategorie)}</cbc:ID>`,
    `      <cbc:Percent>${xmlEscape(a.satzProzent)}</cbc:Percent>`,
    "      <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>",
    "    </cac:TaxCategory>",
    "  </cac:AllowanceCharge>",
  ].join("\n")).join("\n");

  const zeilenXml = xmlPositionen.map((p) => [
    `  <cac:${lineTag}>`,
    `    <cbc:ID>${xmlEscape(p.posNr)}</cbc:ID>`,
    `    <cbc:${qtyTag} unitCode="${xmlEscape(p.einheitCode)}">${xmlEscape(p.menge)}</cbc:${qtyTag}>`,
    `    <cbc:LineExtensionAmount currencyID="${waehrung}">${centZuDezimal(p.gesamtCent)}</cbc:LineExtensionAmount>`,
    "    <cac:Item>",
    `      <cbc:Name>${xmlEscape(p.beschreibung)}</cbc:Name>`,
    "      <cac:ClassifiedTaxCategory>",
    `        <cbc:ID>${xmlEscape(p.steuerKategorie)}</cbc:ID>`,
    `        <cbc:Percent>${xmlEscape(p.steuersatzProzent)}</cbc:Percent>`,
    "        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>",
    "      </cac:ClassifiedTaxCategory>",
    "    </cac:Item>",
    "    <cac:Price>",
    `      <cbc:PriceAmount currencyID="${waehrung}">${centZuDezimal(p.einzelCent)}</cbc:PriceAmount>`,
    "    </cac:Price>",
    `  </cac:${lineTag}>`,
  ].join("\n")).join("\n");

  const notizen = [
    ...(wasserzeichen ? ["ENTWURF / TESTRECHNUNG - KEINE ZAHLUNGSFORDERUNG"] : []),
    KONFORMITAETS_HINWEIS,
    `Aufbewahrungspflicht: ${USTG_AUFBEWAHRUNG_JAHRE} Jahre (§ 14b UStG).`,
    ...(periode.beschreibung ? [`Leistungszeitraum: ${periode.beschreibung}`] : []),
  ];

  const paymentId = sauberText(r.endToEndId, 35) || rechnungNummer;
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<${rootTag} xmlns="${ns}" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">`,
    "  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>",
    "  <cbc:ProfileID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</cbc:ProfileID>",
    ...(rechnungNummer ? [`  <cbc:ID>${xmlEscape(rechnungNummer)}</cbc:ID>`] : []),
    ...(issueDate ? [`  <cbc:IssueDate>${xmlEscape(issueDate)}</cbc:IssueDate>`] : []),
    ...(!istStorno && faelligIso ? [`  <cbc:DueDate>${xmlEscape(faelligIso)}</cbc:DueDate>`] : []),
    `  <cbc:${typeCodeTag}>${typeCode}</cbc:${typeCodeTag}>`,
    ...notizen.map((n) => `  <cbc:Note>${xmlEscape(n)}</cbc:Note>`),
    `  <cbc:DocumentCurrencyCode>${waehrung}</cbc:DocumentCurrencyCode>`,
    `  <cbc:BuyerReference>${xmlEscape(buyerRef)}</cbc:BuyerReference>`,
    ...((periode.startDate || periode.endDate) ? [
      "  <cac:InvoicePeriod>",
      ...(periode.startDate ? [`    <cbc:StartDate>${xmlEscape(periode.startDate)}</cbc:StartDate>`] : []),
      ...(periode.endDate ? [`    <cbc:EndDate>${xmlEscape(periode.endDate)}</cbc:EndDate>`] : []),
      "  </cac:InvoicePeriod>",
    ] : []),
    ...(istStorno && bezugXml ? [
      "  <cac:BillingReference>",
      "    <cac:InvoiceDocumentReference>",
      `      <cbc:ID>${xmlEscape(bezugXml)}</cbc:ID>`,
      "    </cac:InvoiceDocumentReference>",
      "  </cac:BillingReference>",
    ] : []),
    ...(vertragIdXml ? [
      "  <cac:ContractDocumentReference>",
      `    <cbc:ID>${xmlEscape(vertragIdXml)}</cbc:ID>`,
      "  </cac:ContractDocumentReference>",
    ] : []),
    "  <cac:AccountingSupplierParty>",
    "    <cac:Party>",
    ...(sellerEndpoint.id ? [
      `      <cbc:EndpointID schemeID="${xmlEscape(sellerEndpoint.schemeID)}">${xmlEscape(sellerEndpoint.id)}</cbc:EndpointID>`,
    ] : []),
    ...(mandatsRefXml && sellerGlaeubigerId ? [
      "      <cac:PartyIdentification>",
      `        <cbc:ID schemeID="SEPA">${xmlEscape(sellerGlaeubigerId)}</cbc:ID>`,
      "      </cac:PartyIdentification>",
    ] : []),
    "      <cac:PostalAddress>",
    ...(sellerAdr.strasse ? [`        <cbc:StreetName>${xmlEscape(sellerAdr.strasse)}</cbc:StreetName>`] : []),
    ...(sellerAdr.ort ? [`        <cbc:CityName>${xmlEscape(sellerAdr.ort)}</cbc:CityName>`] : []),
    ...(sellerAdr.plz ? [`        <cbc:PostalZone>${xmlEscape(sellerAdr.plz)}</cbc:PostalZone>`] : []),
    ...(sellerAdr.land ? [`        <cac:Country><cbc:IdentificationCode>${xmlEscape(sellerAdr.land)}</cbc:IdentificationCode></cac:Country>`] : []),
    "      </cac:PostalAddress>",
    ...(sellerUstId ? [
      "      <cac:PartyTaxScheme>",
      `        <cbc:CompanyID>${xmlEscape(sellerUstId)}</cbc:CompanyID>`,
      "        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>",
      "      </cac:PartyTaxScheme>",
    ] : []),
    ...(sellerSteuernummer ? [
      "      <cac:PartyTaxScheme>",
      `        <cbc:CompanyID>${xmlEscape(sellerSteuernummer)}</cbc:CompanyID>`,
      "        <cac:TaxScheme><cbc:ID>FC</cbc:ID></cac:TaxScheme>",
      "      </cac:PartyTaxScheme>",
    ] : []),
    ...(sellerFirma ? [
      "      <cac:PartyLegalEntity>",
      `        <cbc:RegistrationName>${xmlEscape(sellerFirma)}</cbc:RegistrationName>`,
      "      </cac:PartyLegalEntity>",
    ] : []),
    ...((sellerKontaktName || sellerTelefon || sellerEmail) ? [
      "      <cac:Contact>",
      ...(sellerKontaktName ? [`        <cbc:Name>${xmlEscape(sellerKontaktName)}</cbc:Name>`] : []),
      ...(sellerTelefon ? [`        <cbc:Telephone>${xmlEscape(sellerTelefon)}</cbc:Telephone>`] : []),
      ...(sellerEmail ? [`        <cbc:ElectronicMail>${xmlEscape(sellerEmail)}</cbc:ElectronicMail>`] : []),
      "      </cac:Contact>",
    ] : []),
    "    </cac:Party>",
    "  </cac:AccountingSupplierParty>",
    "  <cac:AccountingCustomerParty>",
    "    <cac:Party>",
    ...(buyerEndpoint.id ? [
      `      <cbc:EndpointID schemeID="${xmlEscape(buyerEndpoint.schemeID)}">${xmlEscape(buyerEndpoint.id)}</cbc:EndpointID>`,
    ] : []),
    "      <cac:PostalAddress>",
    ...(buyerAdr.strasse ? [`        <cbc:StreetName>${xmlEscape(buyerAdr.strasse)}</cbc:StreetName>`] : []),
    ...(buyerAdr.ort ? [`        <cbc:CityName>${xmlEscape(buyerAdr.ort)}</cbc:CityName>`] : []),
    ...(buyerAdr.plz ? [`        <cbc:PostalZone>${xmlEscape(buyerAdr.plz)}</cbc:PostalZone>`] : []),
    ...(buyerAdr.land ? [`        <cac:Country><cbc:IdentificationCode>${xmlEscape(buyerAdr.land)}</cbc:IdentificationCode></cac:Country>`] : []),
    "      </cac:PostalAddress>",
    ...(buyerUstIdXml ? [
      "      <cac:PartyTaxScheme>",
      `        <cbc:CompanyID>${xmlEscape(buyerUstIdXml)}</cbc:CompanyID>`,
      "        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>",
      "      </cac:PartyTaxScheme>",
    ] : []),
    ...(buyerName ? [
      "      <cac:PartyLegalEntity>",
      `        <cbc:RegistrationName>${xmlEscape(buyerName)}</cbc:RegistrationName>`,
      "      </cac:PartyLegalEntity>",
    ] : []),
    "    </cac:Party>",
    "  </cac:AccountingCustomerParty>",
    "  <cac:PaymentMeans>",
    `    <cbc:PaymentMeansCode>${mandatsRefXml ? "59" : "58"}</cbc:PaymentMeansCode>`,
    ...(paymentId ? [`    <cbc:PaymentID>${xmlEscape(paymentId)}</cbc:PaymentID>`] : []),
    ...(!mandatsRefXml && sellerIban ? [
      "    <cac:PayeeFinancialAccount>",
      `      <cbc:ID>${xmlEscape(sellerIban)}</cbc:ID>`,
      ...(sellerBic ? [`      <cac:FinancialInstitutionBranch><cbc:ID>${xmlEscape(sellerBic)}</cbc:ID></cac:FinancialInstitutionBranch>`] : []),
      "    </cac:PayeeFinancialAccount>",
    ] : []),
    ...(mandatsRefXml ? [
      "    <cac:PaymentMandate>",
      `      <cbc:ID>${xmlEscape(mandatsRefXml)}</cbc:ID>`,
      ...(debtorIban ? [
        "      <cac:PayerFinancialAccount>",
        `        <cbc:ID>${xmlEscape(debtorIban)}</cbc:ID>`,
        "      </cac:PayerFinancialAccount>",
      ] : []),
      "    </cac:PaymentMandate>",
    ] : []),
    "  </cac:PaymentMeans>",
    ...(!istStorno && faelligIso ? [
      "  <cac:PaymentTerms>",
      `    <cbc:Note>Zahlbar bis ${xmlEscape(faelligIso)}</cbc:Note>`,
      "  </cac:PaymentTerms>",
    ] : []),
    ...(allowanceXml ? [allowanceXml] : []),
    "  <cac:TaxTotal>",
    `    <cbc:TaxAmount currencyID="${waehrung}">${centZuDezimal(xmlSteuerCent)}</cbc:TaxAmount>`,
    steuerSubtotals,
    "  </cac:TaxTotal>",
    "  <cac:LegalMonetaryTotal>",
    `    <cbc:LineExtensionAmount currencyID="${waehrung}">${centZuDezimal(xmlZeilenSummeCent)}</cbc:LineExtensionAmount>`,
    `    <cbc:TaxExclusiveAmount currencyID="${waehrung}">${centZuDezimal(xmlNettoCent)}</cbc:TaxExclusiveAmount>`,
    `    <cbc:TaxInclusiveAmount currencyID="${waehrung}">${centZuDezimal(xmlBruttoCent)}</cbc:TaxInclusiveAmount>`,
    ...(xmlAllowanceTotalCent !== 0n ? [`    <cbc:AllowanceTotalAmount currencyID="${waehrung}">${centZuDezimal(xmlAllowanceTotalCent)}</cbc:AllowanceTotalAmount>`] : []),
    `    <cbc:PayableAmount currencyID="${waehrung}">${centZuDezimal(xmlBruttoCent)}</cbc:PayableAmount>`,
    "  </cac:LegalMonetaryTotal>",
    ...(zeilenXml ? [zeilenXml] : []),
    `</${rootTag}>`,
  ].join("\n");

  const buf = Buffer.from(xml, "utf8");
  return {
    xml,
    bytes: buf.byteLength,
    sha256: createHash("sha256").update(buf).digest("hex"),
    ustg14,
    en16931,
    summen: {
      zeilenSumme: centZuDezimal(xmlSummenZeilenCent),
      rabatt: centZuDezimal(summen.rabattCent),
      netto: centZuDezimal(xmlNettoCent),
      steuer: centZuDezimal(xmlSteuerCent),
      brutto: centZuDezimal(xmlBruttoCent),
    },
    istTestrechnung: wasserzeichen,
    profil: "XRechnung-3.0-UBL",
    aufbewahrungJahre: USTG_AUFBEWAHRUNG_JAHRE,
    konformitaetsHinweis: KONFORMITAETS_HINWEIS,
  };
}
