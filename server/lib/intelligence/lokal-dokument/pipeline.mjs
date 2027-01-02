/* ==========================================================================
   INTELLIGENCE F7B / 58 — LOKALE 0-€-DOKUMENTENVERARBEITUNG (NEU-2, 24.12.2026)

   Vollständig lokaler, netzwerkfreier Verarbeitungsweg auf Basis lizenzgeprüfter
   Komponenten (ClamAV, Tesseract, Poppler). Keine externen API-Aufrufe, keine
   erfundenen API-Budgets (`monatsbudget: 0`), kein Shell-Aufruf (`execFile`),
   kein dynamisches Nachladen.

   Lizenz- & Isolationsmodell (ohne GPL-Linking):
     - ClamAV   (GPL-2.0):    externer Prozess / Sidecar (`clamdscan`/`clamscan`)
     - Tesseract (Apache-2.0): externer Prozess (`tesseract stdin stdout`, `OMP_THREAD_LIMIT=1`)
     - Poppler  (GPL-2.0):    externer Prozess (`pdftotext`/`pdftoppm`)

   Standard in Produktion bleibt fail-closed (`nicht_verbunden`), bis Sidecar/
   Binaries, Netzwerk-Isolation, DSFA und Klarnamen-Gate nachweislich erfüllt sind.
   ========================================================================== */
import { execFile } from "node:child_process";
import { createHash, timingSafeEqual } from "node:crypto";
import { posix } from "node:path";
import { schwaerzeKlarnamenListe, schwaerzeKlarnamenText, textSchwaerzen } from "../upload/schwaerzung.mjs";
import { ABWESENHEIT_TEXT, DIENSTFREI_MARKER, FEIERTAG_MARKER, istAbwesenheitsHinweis, erkenneQualifikationsMarker } from "../../import/altplan-modell.mjs";
import { datumAusZelle } from "../../import/personen.mjs";
import { norm as bezNorm, abwesend as bezAbwesend } from "../../bezeichnungen.mjs";
import { geschuetzteStellen } from "../../import/schichtuebernahme.mjs";
import { mitMerkmalen, pruefen } from "../../engine/befunde.mjs";
import { mitTagesdatum } from "../../engine/zeit.mjs";
import {
  tagMonatOhneJahrLesen,
  parsePauseMinuten,
  spalteMehrfachSchichten,
  analysiereSchichtSegment,
} from "../funktionen/altplan-tabelle.mjs";
import { historischeAbgrenzung } from "../funktionen/altplan.mjs";

export const ALTPLAN_DATENSCHUTZ_HINWEIS = "Krankheits- und Gesundheitsdaten (Art. 9 DSGVO, inkl. K/KK/BV/AU/MS) sowie Abwesenheitsgründe sind ausnahmslos von der Übermittlung ausgeschlossen; Abwesenheitskürzel werden ohne Art verworfen. Eine optionale KI-Analyse übermittelt für die Analyse erforderliche Angaben einschließlich Klarnamen erst nach aktiver Freigabe (kein Modelltraining, Interactions-API-Speicherung aus [nur generateContent, kein store], Missbrauchskontrolle Google ≤ 55 Tage, 7-Tage-Löschfrist mit Erinnerung an Tag 6 und Pause ohne Löschbeleg).";
import {
  PRUEFART_LOKAL_STRUKTUR,
  LOKAL_DATEITYPEN,
  LOKAL_BYTES_MAX,
  MIME_CSV,
  MIME_XLSX,
  pruefeLokaleDokumentSicherheit,
  pruefeLokaleTabelle,
  erzeugeLokalenMalwarePruefer,
} from "./strukturpruefung.mjs";
import {
  extrahiereCsvTabelle,
  extrahierePdfText,
  extrahierePdfSeitenInfo,
  parsePdfBboxLayout,
  berechneBboxUeberlappung,
  dedupliziereRegionen,
  analysiereBildFarbhinweise,
  extrahiereXlsxHinweise,
  extrahiereLokalDokument,
  neutralisiereFormel,
} from "./tabellen.mjs";
import {
  SIDECAR_KONFIG_ENV,
  SIDECAR_CODES,
  SIDECAR_GRENZEN,
  SIDECAR_RUECKFALL_HINWEIS,
  leseSidecarKonfig,
  pruefeSidecarGesundheit,
  erzeugeSidecarAdapterHook,
  erzeugeFailClosedSidecarScannerAdapter,
} from "./sidecar.mjs";

export {
  PRUEFART_LOKAL_STRUKTUR,
  LOKAL_DATEITYPEN,
  MIME_CSV,
  MIME_XLSX,
  pruefeLokaleDokumentSicherheit,
  pruefeLokaleTabelle,
  erzeugeLokalenMalwarePruefer,
  extrahiereCsvTabelle,
  extrahierePdfText,
  extrahierePdfSeitenInfo,
  parsePdfBboxLayout,
  berechneBboxUeberlappung,
  dedupliziereRegionen,
  analysiereBildFarbhinweise,
  extrahiereXlsxHinweise,
  extrahiereLokalDokument,
  SIDECAR_KONFIG_ENV,
  SIDECAR_CODES,
  SIDECAR_GRENZEN,
  SIDECAR_RUECKFALL_HINWEIS,
  leseSidecarKonfig,
  pruefeSidecarGesundheit,
  erzeugeSidecarAdapterHook,
  erzeugeFailClosedSidecarScannerAdapter,
};

const sha256Hex = (bytes) => createHash("sha256").update(bytes).digest("hex");
const eigen = (o, k) => (o && typeof o === "object" && !Array.isArray(o) && Object.hasOwn(o, k) ? o[k] : undefined);
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const normText = (s) => String(s ?? "").normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ");

function normPersonVariante(s) {
  let t = String(s ?? "").normalize("NFC").trim().toLowerCase();
  if (!t) return "";
  for (let i = 0; i < 2; i += 1) {
    const neu = t
      .replace(/^(?:prof\.?|dr\.?)\s+(?:(?:med|rer|nat|phil|ing|jur|iur)\.?\s+)?/i, "")
      .replace(/,\s*(?:prof\.?|dr\.?)\s+(?:(?:med|rer|nat|phil|ing|jur|iur)\.?\s+)?/gi, ", ");
    if (neu === t) break;
    t = neu;
  }
  return t
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[,]+/g, " ")
    .replace(/[-–—]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const TAG_ISO_MUSTER = /^(\d{4})-(\d{2})-(\d{2})$/;
const TAG_DE_MUSTER = /^(\d{1,2})\.(\d{1,2})\.(?:(\d{4}|\d{2}))?$/;
const TAG_NUR_MUSTER = /^(\d{1,2})(\.)?$/;
const MONAT_MUSTER = /^(\d{4})-(0[1-9]|1[0-2])$/;
const WOCHENTAG_MAP = Object.freeze({
  so: 0, son: 0, sonntag: 0,
  mo: 1, mon: 1, montag: 1,
  di: 2, die: 2, dienstag: 2,
  mi: 3, mit: 3, mittwoch: 3,
  do: 4, don: 4, donnerstag: 4,
  fr: 5, fre: 5, freitag: 5,
  sa: 6, sam: 6, samstag: 6,
});
const WOCHENTAG_PRAEFIX_MUSTER = /^(so|son|sonntag|mo|mon|montag|di|die|dienstag|mi|mit|mittwoch|do|don|donnerstag|fr|fre|freitag|sa|sam|samstag)\.?,?\s+(.+)$/i;
const WOCHENTAG_SUFFIX_MUSTER = /^(\S.*?)(?:\s*\((so|son|sonntag|mo|mon|montag|di|die|dienstag|mi|mit|mittwoch|do|don|donnerstag|fr|fre|freitag|sa|sam|samstag)\.?\)|,\s*(so|son|sonntag|mo|mon|montag|di|die|dienstag|mi|mit|mittwoch|do|don|donnerstag|fr|fre|freitag|sa|sam|samstag)\.?|\s+(so|son|sonntag|mo|mon|montag|di|die|dienstag|mi|mit|mittwoch|do|don|donnerstag|fr|fre|freitag|sa|sam|samstag)\.?)$/i;
const MAX_UEBERLAPP_TAGE = 14;
const ZEIT_EXAKT_MUSTER = /^([0-9]{1,2}):([0-5][0-9])$/;
const ZEIT_BEREICH_EXAKT_MUSTER = /^([0-9]{1,2})(?::([0-5][0-9]))?\s*(?:[-–—]|\bbis\b)\s*([0-9]{1,2})(?::([0-5][0-9]))?(?:\s*uhr)?$/i;
const ZEIT_BEREICH_EINGEBETTET_MUSTER = /(?:\(\s*([0-9]{1,2}(?::[0-5][0-9])?\s*(?:[-–—]|\bbis\b)\s*[0-9]{1,2}(?::[0-5][0-9])?(?:\s*uhr)?)\s*\)|\s+([0-9]{1,2}(?::[0-5][0-9])?\s*(?:[-–—]|\bbis\b)\s*[0-9]{1,2}(?::[0-5][0-9])?(?:\s*uhr)?))\s*$/i;
const SHIFT_ALIAS_HINWEIS = Object.freeze({
  f: "fd",
  fd: "f",
  s: "sd",
  sd: "s",
  n: "nd",
  nd: "n",
});
const HEX64_MUSTER = /^[0-9a-f]{64}$/;
const BINAER_PFAD_MUSTER = /^\/[A-Za-z0-9_./-]+$/;
const CLAM_NAMEN = new Set(["clamdscan", "clamscan"]);
const POPPLER_NAMEN = new Set(["pdftotext", "pdftoppm"]);
const TESSERACT_NAMEN = new Set(["tesseract"]);
const ALLE_WERKZEUG_NAMEN = new Set([...CLAM_NAMEN, ...POPPLER_NAMEN, ...TESSERACT_NAMEN]);
const ERLAUBTE_ROLLEN = new Set(["leitung", "planer"]);
const ERLAUBTE_MIMES = new Set(["application/pdf", "image/png", "image/jpeg"]);

export const LOKAL_KOMPONENTEN_LIZENZEN = Object.freeze({
  clamav: Object.freeze({
    lizenz: "GPL-2.0",
    kopplung: "externer_prozess_sidecar",
    binaere: Object.freeze(["clamdscan", "clamscan"]),
    netzwerkImBetrieb: false,
    hinweis: "Signatur-Updates getrennt vom Dokumenten-Container; kein GPL-Linking in Node.js.",
  }),
  tesseract: Object.freeze({
    lizenz: "Apache-2.0",
    kopplung: "externer_prozess",
    binaere: Object.freeze(["tesseract"]),
    netzwerkImBetrieb: false,
    threadLimit: 1,
    hinweis: "Aufruf über stdin/stdout mit OMP_THREAD_LIMIT=1 und Zeit-/Bytegrenze.",
  }),
  poppler: Object.freeze({
    lizenz: "GPL-2.0",
    kopplung: "externer_prozess",
    binaere: Object.freeze(["pdftotext", "pdftoppm"]),
    netzwerkImBetrieb: false,
    hinweis: "Reiner Text-/Raster-Hilfsprozess ohne Shell; kein GPL-Linking in Node.js.",
  }),
});

export const LOKAL_CODES = Object.freeze({
  BEREIT: "LOKAL_BEREIT",
  NICHT_VERBUNDEN: "LOKAL_NICHT_VERBUNDEN",
  SCANNER_FEHLT: "LOKAL_SCANNER_FEHLT",
  DSFA_FEHLT: "LOKAL_DSFA_FEHLT",
  ISOLATION_FEHLT: "LOKAL_ISOLATION_FEHLT",
  KLARNAMEN_GATE: "LOKAL_KLARNAMEN_GATE",
  EXTERN_VERBOTEN: "LOKAL_EXTERN_VERBOTEN",
  WERKZEUG_FEHLT: "LOKAL_WERKZEUG_FEHLT",
  FRIST: "LOKAL_FRIST",
  FEHLER: "LOKAL_FEHLER",
  EINGABE_UNGUELTIG: "LOKAL_EINGABE_UNGUELTIG",
  NICHT_BESTAETIGT: "LOKAL_NICHT_BESTAETIGT",
  HASH_ABWEICHUNG: "LOKAL_HASH_ABWEICHUNG",
  ROLLE: "LOKAL_ROLLE",
  RUECKWIRKUNG: "LOKAL_RUECKWIRKUNG",
  PLAUSIBILITAET: "LOKAL_PLAUSIBILITAET",
});

export class LokaleVerarbeitungFehler extends Error {
  /** @param {string} code */
  constructor(code) {
    super("Lokale Verarbeitung nicht verfügbar.");
    this.name = "LokaleVerarbeitungFehler";
    this.code = Object.values(LOKAL_CODES).includes(code) ? code : LOKAL_CODES.FEHLER;
  }
}

function echterTag(s) {
  const m = TAG_ISO_MUSTER.exec(String(s ?? ""));
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (y < 2000 || y > 2999 || mo < 1 || mo > 12 || d < 1) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function tageImMonat(jahr, mon) {
  if (!Number.isInteger(jahr) || !Number.isInteger(mon) || mon < 1 || mon > 12) return 0;
  return new Date(Date.UTC(jahr, mon, 0)).getUTCDate();
}

function nachbarMonat(monat, delta) {
  const mm = MONAT_MUSTER.exec(String(monat ?? ""));
  if (!mm) return null;
  const dt = new Date(Date.UTC(Number(mm[1]), Number(mm[2]) - 1 + delta, 1));
  const y = dt.getUTCFullYear();
  const m = dt.getUTCMonth() + 1;
  if (y < 2000 || y > 2999) return null;
  return { y, m, text: `${y}-${String(m).padStart(2, "0")}`, tage: tageImMonat(y, m) };
}

function addiereTageIso(iso, tage) {
  if (!echterTag(iso) || !Number.isInteger(tage)) return null;
  const m = TAG_ISO_MUSTER.exec(iso);
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + tage));
  const res = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
  return echterTag(res) ? res : null;
}

function isoWochentagUtc(iso) {
  if (!echterTag(iso)) return null;
  const m = TAG_ISO_MUSTER.exec(iso);
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
}

function parseEinzelZeit(wert) {
  const m = ZEIT_EXAKT_MUSTER.exec(String(wert ?? "").trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh > 24 || (hh === 24 && mm > 0)) return null;
  return {
    hh,
    mm,
    minuten: hh * 60 + mm,
    norm: `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`,
  };
}

function berechneSchichtZeitMeta(startRoh, endeRoh) {
  const s = parseEinzelZeit(startRoh);
  const e = parseEinzelZeit(endeRoh);
  if (!s || !e || s.hh === 24 || (s.minuten === 0 && e.minuten === 0)) return null;
  const ueberMitternacht = e.minuten <= s.minuten;
  const endTagOffset = ueberMitternacht ? 1 : 0;
  const dauerMinuten = ueberMitternacht ? (1440 - s.minuten) + e.minuten : e.minuten - s.minuten;
  return { beginn: s.norm, ende: e.norm, ueberMitternacht, endTagOffset, dauerMinuten };
}

function parseSchichtZeitbereich(text) {
  const m = ZEIT_BEREICH_EXAKT_MUSTER.exec(String(text ?? "").trim());
  if (!m) return null;
  const bH = Number(m[1]);
  const bM = m[2] === undefined ? 0 : Number(m[2]);
  const eH = Number(m[3]);
  const eM = m[4] === undefined ? 0 : Number(m[4]);
  if (bH > 23 || bM > 59 || eH > 24 || eM > 59 || (eH === 24 && eM > 0)) return null;
  const nurStunden = m[2] === undefined && m[4] === undefined;
  const meta = berechneSchichtZeitMeta(
    `${String(bH).padStart(2, "0")}:${String(bM).padStart(2, "0")}`,
    `${String(eH).padStart(2, "0")}:${String(eM).padStart(2, "0")}`,
  );
  if (!meta) return null;
  if (nurStunden && meta.dauerMinuten < 180) return null;
  return { ...meta, nurStunden };
}

function zeitMetaFuerDatum(zeitMeta, datum) {
  if (!zeitMeta) return {};
  const endDatum = zeitMeta.endTagOffset === 1 ? addiereTageIso(datum, 1) : null;
  return {
    beginn: zeitMeta.beginn,
    ende: zeitMeta.ende,
    ueberMitternacht: zeitMeta.ueberMitternacht,
    endTagOffset: zeitMeta.endTagOffset,
    ...(endDatum ? { endDatum } : {}),
    dauerMinuten: zeitMeta.dauerMinuten,
  };
}

export const ZELLEN_STATUS = Object.freeze({
  LEER: "leer",
  DIENSTFREI: "dienstfrei",
  ABWESENHEIT: "abwesenheit",
  NICHT_SICHTBAR: "nicht_sichtbar",
  NICHT_LESBAR: "nicht_lesbar",
  ZUGEORDNET: "zugeordnet",
  UNBEKANNTER_CODE: "unbekannter_code",
});

const ABWESENHEIT_MARKER = new Set([
  "urlaub", "ul", "krank", "au", "kr", "elternzeit", "ez", "mutterschutz",
  "sonderurlaub", "fortbildung", "abwesend", "abwesenheit",
]);

function istAbwesenheitOderGesundheit(wert) {
  if (typeof wert !== "string") return false;
  const s = wert.trim();
  if (!s || /[\uD800-\uDFFF]/.test(s)) return false;
  if (ABWESENHEIT_MARKER.has(normText(s))) return true;
  if (istAbwesenheitsHinweis(s)) return true;
  const n = bezNorm(s);
  return Boolean(n && bezAbwesend(n));
}
const NICHT_SICHTBAR_MARKER = new Set(["[nicht sichtbar]", "nicht sichtbar", "[abgeschnitten]", "…", "..."]);
const NICHT_LESBAR_MARKER = new Set(["?", "??", "???", "n/l", "[unleserlich]", "[nicht lesbar]", "nicht lesbar", "█"]);
const MAX_QUELLREFERENZEN = 2000;
const MAX_QUELLREFERENZEN_VORSCHAU = 200;
const MAX_SCHWACHE_REGIONEN = 50;
const MAX_VERWECHSLUNGEN = 50;
const PSM_RETRY_SCHWELLE_DEFAULT = 65;
const NICHT_LESBAR_KONF_SCHWELLE = 35;

const VERWECHSLUNG_ZU_ZIFFER = Object.freeze({ O: "0", o: "0", I: "1", i: "1", S: "5", s: "5" });
const VERWECHSLUNG_PAAR = Object.freeze({
  O: "O/0", o: "O/0", "0": "O/0",
  I: "I/1", i: "I/1", "1": "I/1",
  S: "S/5", s: "S/5", "5": "S/5",
});
const UHRZEIT_TOKEN_MUSTER = /\b([0-9OISois]{1,2}):([0-9OISois]{2})\b/g;
const PNR_KERN_MUSTER = /^((?:[A-Za-z]{1,6}[-_./\s]+)?)([0-9OISois]{2,})$/;
const KURZCODE_MUSTER = /^[0-9A-Za-z]{1,6}$/;

function verwechslungsSkelett(wert) {
  return normText(wert).replace(/o/g, "0").replace(/i/g, "1").replace(/s/g, "5");
}

function ersetzeLookalikesDurchZiffern(text) {
  return String(text ?? "").replace(/[OISois]/g, (c) => VERWECHSLUNG_ZU_ZIFFER[c] ?? c);
}

function ermittlePaareAusDifferenz(a, b) {
  const sA = String(a ?? "").normalize("NFC");
  const sB = String(b ?? "").normalize("NFC");
  const paare = new Set();
  const len = Math.min(sA.length, sB.length);
  for (let i = 0; i < len; i += 1) {
    if (sA[i].toLowerCase() !== sB[i].toLowerCase()) {
      const p = VERWECHSLUNG_PAAR[sA[i]] || VERWECHSLUNG_PAAR[sB[i]];
      if (p) paare.add(p);
    }
  }
  return [...paare].sort();
}

function ermittlePaareInTeil(text) {
  const paare = new Set();
  for (const ch of String(text ?? "")) {
    if (Object.hasOwn(VERWECHSLUNG_ZU_ZIFFER, ch)) {
      paare.add(VERWECHSLUNG_PAAR[ch]);
    }
  }
  return [...paare].sort();
}

function findeBekannteVerwechslungen(roh, bekannteWerte) {
  const norm = normText(roh);
  const skel = verwechslungsSkelett(roh);
  const treffer = [];
  const gesehen = new Set();
  if (!Array.isArray(bekannteWerte)) return treffer;
  for (const kRoh of bekannteWerte) {
    const k = String(kRoh ?? "").trim();
    if (!k) continue;
    const kNorm = normText(k);
    if (kNorm === norm || gesehen.has(kNorm)) continue;
    if (verwechslungsSkelett(k) === skel) {
      gesehen.add(kNorm);
      treffer.push(k);
      if (treffer.length >= 5) break;
    }
  }
  return treffer;
}

/**
 * Erkennt potenzielle OCR-Verwechslungen (`O/0`, `I/1`, `S/5`) in Personalnummern,
 * Uhrzeiten und Schicht-Kürzeln, OHNE den erkannten Originalwert still zu korrigieren.
 * @param {unknown} wert
 * @param {{
 *   kontext?: "auto" | "personalnummer" | "uhrzeit" | "kuerzel",
 *   bekannteWerte?: string[],
 *   exaktBekannt?: boolean,
 * }} [opt]
 */
export function erkenneOcrVerwechslungen(wert, opt = {}) {
  const roh = String(wert ?? "").trim();
  if (!roh || roh.length > 120) return null;
  const o = istObjekt(opt) ? opt : {};
  const kontext = o.kontext === "personalnummer" || o.kontext === "uhrzeit" || o.kontext === "kuerzel"
    ? o.kontext
    : "auto";
  const bekannteWerte = Array.isArray(o.bekannteWerte) ? o.bekannteWerte : null;
  const exaktBekannt = o.exaktBekannt === true;

  const pruefeUhrzeit = () => {
    const kandidaten = new Set();
    const paare = new Set();
    let gefunden = false;
    UHRZEIT_TOKEN_MUSTER.lastIndex = 0;
    let m;
    while ((m = UHRZEIT_TOKEN_MUSTER.exec(roh)) !== null) {
      const hhRoh = m[1];
      const mmRoh = m[2];
      const teil = `${hhRoh}:${mmRoh}`;
      if (!/[OISois]/.test(teil) || !/[0-9]/.test(teil)) continue;
      const hh = ersetzeLookalikesDurchZiffern(hhRoh);
      const mm = ersetzeLookalikesDurchZiffern(mmRoh);
      const hNum = Number(hh);
      const mNum = Number(mm);
      const gueltigeZeit = (hNum >= 0 && hNum <= 23 && mNum >= 0 && mNum <= 59) || (hNum === 24 && mNum === 0);
      if (!gueltigeZeit) continue;
      gefunden = true;
      for (const p of ermittlePaareInTeil(teil)) paare.add(p);
      kandidaten.add(`${hh}:${mm}`);
    }
    if (!gefunden) return null;
    return {
      typ: "uhrzeit",
      original: roh,
      paare: [...paare].sort(),
      kandidaten: [...kandidaten].slice(0, 5),
      mehrdeutig: kandidaten.size > 1,
      grund: "uhrzeit_lookalike",
      automatischKorrigiert: false,
    };
  };

  const pruefePersonalnummer = () => {
    const kollisionen = findeBekannteVerwechslungen(roh, bekannteWerte);
    if (kollisionen.length > 0) {
      const paare = new Set();
      for (const k of kollisionen) {
        for (const p of ermittlePaareAusDifferenz(roh, k)) paare.add(p);
      }
      if (paare.size > 0) {
        return {
          typ: "personalnummer",
          original: roh,
          paare: [...paare].sort(),
          kandidaten: kollisionen,
          mehrdeutig: exaktBekannt || kollisionen.length > 1,
          grund: exaktBekannt ? "personalnummer_kollision" : "personalnummer_lookalike_treffer",
          automatischKorrigiert: false,
        };
      }
    }
    if (exaktBekannt) return null;
    const m = PNR_KERN_MUSTER.exec(roh);
    if (!m) return null;
    const praefix = m[1];
    const kern = m[2];
    if (!/[0-9]/.test(kern) || !/[OISois]/.test(kern)) return null;
    const ziffernKandidat = `${praefix}${ersetzeLookalikesDurchZiffern(kern)}`;
    const paare = ermittlePaareInTeil(kern);
    return {
      typ: "personalnummer",
      original: roh,
      paare,
      kandidaten: ziffernKandidat !== roh ? [ziffernKandidat] : [],
      mehrdeutig: false,
      grund: "personalnummer_gemischt",
      automatischKorrigiert: false,
    };
  };

  const pruefeKuerzel = () => {
    if (DIENSTFREI_MARKER.has(normText(roh)) || istAbwesenheitOderGesundheit(roh)) return null;
    const kollisionen = findeBekannteVerwechslungen(roh, bekannteWerte);
    if (kollisionen.length > 0) {
      const paare = new Set();
      for (const k of kollisionen) {
        for (const p of ermittlePaareAusDifferenz(roh, k)) paare.add(p);
      }
      if (paare.size > 0) {
        return {
          typ: "kuerzel",
          original: roh,
          paare: [...paare].sort(),
          kandidaten: kollisionen,
          mehrdeutig: exaktBekannt || kollisionen.length > 1,
          grund: exaktBekannt ? "kuerzel_kollision" : "kuerzel_lookalike_treffer",
          automatischKorrigiert: false,
        };
      }
    }
    if (exaktBekannt) return null;
    if (roh.length >= 2 && roh.length <= 6 && KURZCODE_MUSTER.test(roh) && /[0-9]/.test(roh) && /[OISois]/.test(roh)) {
      const paare = ermittlePaareInTeil(roh);
      const ziffernKandidat = ersetzeLookalikesDurchZiffern(roh);
      return {
        typ: "kuerzel",
        original: roh,
        paare,
        kandidaten: ziffernKandidat !== roh ? [ziffernKandidat] : [],
        mehrdeutig: false,
        grund: "kuerzel_gemischt",
        automatischKorrigiert: false,
      };
    }
    return null;
  };

  if (kontext === "uhrzeit") return pruefeUhrzeit();
  if (kontext === "personalnummer") return pruefePersonalnummer();
  if (kontext === "kuerzel") return pruefeKuerzel();
  if (roh.includes(":")) {
    const zeit = pruefeUhrzeit();
    if (zeit) return zeit;
  }
  const pnr = pruefePersonalnummer();
  if (pnr) return pnr;
  return pruefeKuerzel();
}

function ergaenzeFarbhinweisKoordinaten(farbhinweise, bildBytes, zusatz = {}) {
  if (!istObjekt(farbhinweise)) return null;
  const pngMasse = pngMasseAusHeader(bildBytes);
  const out = {
    ...farbhinweise,
    koordinatenRaum: "original",
    ...(pngMasse ? { originalGroesse: Object.freeze({ breite: pngMasse.breite, hoehe: pngMasse.hoehe }) } : {}),
  };
  if (Number.isInteger(zusatz.seite) && zusatz.seite >= 1) out.seite = zusatz.seite;
  if (istObjekt(zusatz.pdfGroesse) && typeof zusatz.pdfGroesse.breite === "number" && typeof zusatz.pdfGroesse.hoehe === "number") {
    out.pdfGroesse = Object.freeze({ breite: zusatz.pdfGroesse.breite, hoehe: zusatz.pdfGroesse.hoehe });
  }
  if (typeof zusatz.skalaX === "number" && Number.isFinite(zusatz.skalaX)) out.skalaX = zusatz.skalaX;
  if (typeof zusatz.skalaY === "number" && Number.isFinite(zusatz.skalaY)) out.skalaY = zusatz.skalaY;
  return Object.freeze(out);
}

function berechneRegionBbox(items) {
  if (!Array.isArray(items) || items.length === 0) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const w of items) {
    if (w.left < minX) minX = w.left;
    if (w.top < minY) minY = w.top;
    if (w.left + w.width > maxX) maxX = w.left + w.width;
    if (w.top + w.height > maxY) maxY = w.top + w.height;
  }
  if (![minX, minY, maxX, maxY].every(Number.isFinite)) return null;
  return [
    Math.round(minX * 100) / 100,
    Math.round(minY * 100) / 100,
    Math.max(0, Math.round((maxX - minX) * 100) / 100),
    Math.max(0, Math.round((maxY - minY) * 100) / 100),
  ];
}

function ermittleRetryAusloeser(bew, psmRetrySchwelle, opt = {}) {
  const ohneEinzelzelle = opt.ohneEinzelzelle === true;
  const ausloeser = [];
  if (bew.anzahl === 0) {
    ausloeser.push("leere_erkennung");
    return ausloeser;
  }
  if (bew.mittelKonf < psmRetrySchwelle) ausloeser.push("niedrige_gesamtkonfidenz");
  const bq = bew.bildQualitaet;
  if (bq) {
    if (ohneEinzelzelle ? (Array.isArray(bq.fehlendeBereiche) && bq.fehlendeBereiche.length > 0) : bq.randAbschnittVerdacht) {
      ausloeser.push("rand_abgeschnitten");
    }
    if (bq.perspektiveVerdacht) ausloeser.push("perspektive_verdacht");
    if (bq.schraeglageVerdacht) ausloeser.push("schraeglage_verdacht");
    if (bq.schattenVerdacht) ausloeser.push("schatten_verdacht");
    if (bq.handschriftVerdacht) ausloeser.push("handschrift_unsicher");
    if (!ohneEinzelzelle && Array.isArray(bq.schwacheRegionen) && bq.schwacheRegionen.length > 0) {
      ausloeser.push("niedrige_konfidenz_ausschnitt");
    }
  }
  return ausloeser;
}

/**
 * Klassifiziert eine Tabellenzelle strikt getrennt nach:
 * leer, dienstfrei, abwesenheit, nicht_sichtbar, nicht_lesbar, zugeordnet, unbekannter_code.
 * Eine explizite Mandanten-Dienstart (`dienstId`) gewinnt immer vor allgemeinen Markern.
 */
export function klassifiziereZellenStatus(codeRoh, opt = {}) {
  const o = istObjekt(opt) ? opt : {};
  const text = String(codeRoh ?? "").trim();
  const norm = normText(text);
  const konf = typeof o.konfidenz === "number" && Number.isFinite(o.konfidenz) ? o.konfidenz : null;
  if (o.nichtSichtbar === true || NICHT_SICHTBAR_MARKER.has(norm)) {
    return { status: ZELLEN_STATUS.NICHT_SICHTBAR, zuordnungsgrund: "rand_abgeschnitten", erkannteRolle: "status_hinweis" };
  }
  if (!text) {
    return { status: ZELLEN_STATUS.LEER, zuordnungsgrund: "leere_zelle", erkannteRolle: "leer" };
  }
  if (o.dienstId) {
    if (konf !== null && konf < NICHT_LESBAR_KONF_SCHWELLE) {
      return { status: ZELLEN_STATUS.NICHT_LESBAR, zuordnungsgrund: "konfidenz_unter_schwelle", erkannteRolle: "status_hinweis" };
    }
    return { status: ZELLEN_STATUS.ZUGEORDNET, zuordnungsgrund: "dienstart_exakt", erkannteRolle: "schicht_code" };
  }
  if (NICHT_LESBAR_MARKER.has(norm)) {
    return { status: ZELLEN_STATUS.NICHT_LESBAR, zuordnungsgrund: "unleserlich_marker", erkannteRolle: "status_hinweis" };
  }
  if (konf !== null && konf < NICHT_LESBAR_KONF_SCHWELLE) {
    return { status: ZELLEN_STATUS.NICHT_LESBAR, zuordnungsgrund: "konfidenz_unter_schwelle", erkannteRolle: "status_hinweis" };
  }
  if (DIENSTFREI_MARKER.has(norm)) {
    return { status: ZELLEN_STATUS.DIENSTFREI, zuordnungsgrund: "dienstfrei_marker", erkannteRolle: "status_hinweis" };
  }
  if (istAbwesenheitOderGesundheit(text)) {
    return { status: ZELLEN_STATUS.ABWESENHEIT, zuordnungsgrund: "abwesenheit_marker", erkannteRolle: "status_hinweis" };
  }
  return { status: ZELLEN_STATUS.UNBEKANNTER_CODE, zuordnungsgrund: "code_unbekannt", erkannteRolle: "schicht_code" };
}

function pngMasseAusHeader(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 24 || !buf.subarray(0, 8).equals(PNG_SIGNATUR)) return null;
  if (buf.subarray(12, 16).toString("latin1") !== "IHDR" || buf.readUInt32BE(8) !== 13) return null;
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  return w >= 1 && h >= 1 ? { breite: w, hoehe: h } : null;
}

function tsvWoerterParsen(tsvText, seiteStandard = 1) {
  const woerter = [];
  const zeilen = String(tsvText ?? "").replace(/\r\n/g, "\n").split("\n");
  for (const z of zeilen) {
    if (!z.trim()) continue;
    const t = z.split("\t");
    if (t[0] === "level" || t.length < 12 || Number(t[0]) !== 5) continue;
    const text = t.slice(11).join("\t").trim();
    if (!text) continue;
    const seite = Number.isInteger(Number(t[1])) && Number(t[1]) >= 1 ? Number(t[1]) : seiteStandard;
    const left = Number(t[6]), top = Number(t[7]), width = Number(t[8]), height = Number(t[9]);
    const confRoh = Number(t[10]);
    if (![left, top, width, height].every(Number.isFinite)) continue;
    if (Math.abs(left) > TSV_MAX_KOORD || Math.abs(top) > TSV_MAX_KOORD) continue;
    const conf = Number.isFinite(confRoh) && confRoh >= 0 ? Math.min(100, confRoh) : 0;
    woerter.push({
      seite,
      text,
      bbox: [Math.max(0, left), Math.max(0, top), Math.max(0, width), Math.max(0, height)],
      conf,
      quelle: "tesseract",
    });
  }
  return woerter;
}

function bewerteTsvQualitaet(tsvText) {
  const woerter = tsvWoerterParsen(tsvText);
  if (woerter.length === 0) return { anzahl: 0, mittelKonf: 0, score: 0, bildQualitaet: null };
  const mittelKonf = woerter.reduce((s, w) => s + w.conf, 0) / woerter.length;
  const struktur = erkenneTabellenStruktur({ format: "tsv", inhalt: tsvText });
  const bildQualitaet = istObjekt(struktur.bildQualitaet) ? struktur.bildQualitaet : null;
  return {
    anzahl: woerter.length,
    mittelKonf,
    score: mittelKonf * Math.log2(woerter.length + 1),
    bildQualitaet,
  };
}

function woerterZuTsv(woerter) {
  const kopf = "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext";
  const zeilen = [kopf];
  let topOffset = 0;
  let aktuelleSeite = null;
  let maxUnten = 0;
  const sortiert = [...woerter].sort((a, b) => (a.seite ?? 1) - (b.seite ?? 1) || a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0]);
  for (let i = 0; i < sortiert.length; i += 1) {
    const w = sortiert[i];
    const seite = w.seite ?? 1;
    if (aktuelleSeite !== null && seite !== aktuelleSeite) {
      topOffset += maxUnten + TSV_SEITEN_LUECKE_PX;
      maxUnten = 0;
    }
    aktuelleSeite = seite;
    const x = Math.round(w.bbox[0]);
    const y = Math.round(w.bbox[1]);
    const width = Math.max(1, Math.round(w.bbox[2]));
    const height = Math.max(1, Math.round(w.bbox[3]));
    if (y + height > maxUnten) maxUnten = y + height;
    const conf = typeof w.conf === "number" && Number.isFinite(w.conf) ? Math.round(w.conf) : 100;
    const cleanText = String(w.text ?? "").replace(/[\t\r\n]/g, " ").trim();
    if (!cleanText) continue;
    zeilen.push(`5\t${seite}\t1\t1\t1\t${i + 1}\t${x}\t${y + topOffset}\t${width}\t${height}\t${conf}\t${cleanText}`);
  }
  return zeilen.join("\n");
}

function binaerZulaessig(binaer, namenSet) {
  if (typeof binaer !== "string" || !binaer.trim()) return false;
  if (namenSet.has(binaer)) return true;
  if (!BINAER_PFAD_MUSTER.test(binaer) || binaer.includes("..")) return false;
  return namenSet.has(posix.basename(binaer));
}

const PNG_SIGNATUR = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const TSV_KOPF_MUSTER = /^level\tpage_num\t/;
const TSV_SEITEN_LUECKE_PX = 100;
const TSV_MAX_KOORD = 1_000_000;
const PNG_MAX_SEITE_PX = 12_000;
const PNG_MAX_PIXEL = 64_000_000;

/**
 * Führt ein externes Werkzeug strikt ohne Shell (`execFile`) mit Zeit-, Byte- und
 * Umgebungsgrenze aus. Gibt nie stderr-/stdout-Rohtexte in Fehlermeldungen zurück.
 * @returns {Promise<{ code: number, stdout: string | Buffer, stderr: string }>}
 */
function standardExecFile(binaer, args, { input = null, fristMs = 30_000, maxBytes = 2_097_152, signal, encoding = "utf8" } = {}) {
  const alsBuffer = encoding === "buffer";
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      reject(new LokaleVerarbeitungFehler(LOKAL_CODES.FRIST));
      return;
    }
    const child = execFile(
      binaer,
      args,
      {
        shell: false,
        timeout: fristMs,
        maxBuffer: maxBytes,
        encoding: alsBuffer ? "buffer" : "utf8",
        windowsHide: true,
        signal,
        env: {
          PATH: "/usr/local/bin:/usr/bin:/bin",
          OMP_THREAD_LIMIT: "1",
          LC_ALL: "C.UTF-8",
        },
      },
      (err, stdout, stderr) => {
        const normStdout = alsBuffer
          ? (Buffer.isBuffer(stdout) ? stdout : Buffer.from(String(stdout ?? ""), "binary"))
          : String(stdout ?? "");
        const normStderr = Buffer.isBuffer(stderr) ? stderr.toString("utf8") : String(stderr ?? "");
        if (err) {
          if (err.code === "ENOENT") {
            reject(new LokaleVerarbeitungFehler(LOKAL_CODES.WERKZEUG_FEHLT));
            return;
          }
          if (err.killed || err.code === "ETIMEDOUT" || err.name === "AbortError") {
            reject(new LokaleVerarbeitungFehler(LOKAL_CODES.FRIST));
            return;
          }
          if (typeof err.code === "number") {
            resolve({ code: err.code, stdout: normStdout, stderr: normStderr });
            return;
          }
          reject(new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER));
          return;
        }
        resolve({ code: 0, stdout: normStdout, stderr: normStderr });
      },
    );
    if (input !== null && child.stdin) {
      child.stdin.on("error", () => {});
      child.stdin.end(input);
    }
  });
}

/**
 * Zerlegt einen von `pdftoppm -png` erzeugten PNG-Ausgabestrom im Arbeitsspeicher
 * in einzelne vollständige PNG-Seiten (Signatur → IHDR → … → IEND), ohne Temp-Dateien.
 * Fail-closed bei abgeschnittenen, fehlerhaften oder überzähligen Seiten.
 * @param {Buffer} buf
 * @param {number} seitenMax
 * @param {boolean} strikt
 * @returns {Buffer[]}
 */
function zerlegePngSeiten(buf, seitenMax, strikt) {
  if (!Buffer.isBuffer(buf) || buf.length < 1) {
    throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
  }
  const hatSignaturAmStart = buf.length >= PNG_SIGNATUR.length
    && buf.subarray(0, PNG_SIGNATUR.length).equals(PNG_SIGNATUR);
  if (!hatSignaturAmStart) {
    if (strikt || buf.indexOf(PNG_SIGNATUR) !== -1) {
      throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
    }
    return [buf];
  }
  /** @type {Buffer[]} */
  const seiten = [];
  let offset = 0;
  while (offset < buf.length) {
    if (offset + PNG_SIGNATUR.length > buf.length
      || !buf.subarray(offset, offset + PNG_SIGNATUR.length).equals(PNG_SIGNATUR)) {
      throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
    }
    const start = offset;
    offset += PNG_SIGNATUR.length;
    let chunkNr = 0;
    let beendet = false;
    while (offset < buf.length) {
      if (offset + 12 > buf.length) {
        throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
      }
      const len = buf.readUInt32BE(offset);
      const typ = buf.subarray(offset + 4, offset + 8).toString("latin1");
      if (offset + 12 + len > buf.length) {
        throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
      }
      if (chunkNr === 0) {
        if (typ !== "IHDR" || len !== 13) {
          throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
        }
        const width = buf.readUInt32BE(offset + 8);
        const height = buf.readUInt32BE(offset + 12);
        if (width < 1 || height < 1 || width > PNG_MAX_SEITE_PX || height > PNG_MAX_SEITE_PX || width * height > PNG_MAX_PIXEL) {
          throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
        }
      }
      chunkNr += 1;
      offset += 12 + len;
      if (typ === "IEND") {
        if (len !== 0) {
          throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
        }
        seiten.push(buf.subarray(start, offset));
        if (seiten.length > seitenMax) {
          throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
        }
        beendet = true;
        break;
      }
    }
    if (!beendet) {
      throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
    }
  }
  if (seiten.length < 1) {
    throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
  }
  return seiten;
}

/**
 * Führt Tesseract-TSV-Ausgaben mehrerer Seiten zusammen: eine Kopfzeile,
 * fortlaufendes `page_num` und nicht überlappende `top`-Koordinaten.
 * @param {readonly string[]} seitenTsvs
 * @returns {string}
 */
function tsvSeitenZusammenfuehren(seitenTsvs) {
  if (seitenTsvs.length === 1) return String(seitenTsvs[0] ?? "");
  let kopfzeile = null;
  const ausgabe = [];
  let topOffset = 0;
  for (let i = 0; i < seitenTsvs.length; i += 1) {
    const seiteNr = i + 1;
    const zeilen = String(seitenTsvs[i] ?? "").replace(/\r\n/g, "\n").split("\n");
    let seitenMaxUnten = 0;
    let hatDatenZeile = false;
    for (const z of zeilen) {
      if (!z.trim()) continue;
      if (TSV_KOPF_MUSTER.test(z)) {
        if (kopfzeile === null) kopfzeile = z;
        continue;
      }
      const teile = z.split("\t");
      if (teile.length >= 12) {
        if (!hatDatenZeile && topOffset > TSV_MAX_KOORD) {
          throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
        }
        hatDatenZeile = true;
        teile[1] = String(seiteNr);
        const top = Number(teile[7]);
        const height = Number(teile[9]);
        if (!Number.isFinite(top) || top < 0 || top > TSV_MAX_KOORD) {
          throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
        }
        const verschoben = top + topOffset;
        if (!Number.isFinite(verschoben) || verschoben > TSV_MAX_KOORD) {
          throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
        }
        const hWert = Number.isFinite(height) && height >= 0 && height <= TSV_MAX_KOORD ? height : 0;
        if (top + hWert > seitenMaxUnten) seitenMaxUnten = top + hWert;
        teile[7] = String(verschoben);
        ausgabe.push(teile.join("\t"));
      }
    }
    if (hatDatenZeile) {
      const rohOffset = topOffset + seitenMaxUnten + TSV_SEITEN_LUECKE_PX;
      topOffset = Number.isFinite(rohOffset) ? rohOffset : TSV_MAX_KOORD + 1;
    }
  }
  return (kopfzeile !== null ? [kopfzeile, ...ausgabe] : ausgabe).join("\n");
}

/**
 * Exportierter Wrapper für `werkzeuge.mjs` und lokale Hilfsprozesse:
 * erlaubt ausschließlich Namen/Pfade aus `ALLE_WERKZEUG_NAMEN`, strikt ohne Shell.
 * @param {string} binaer
 * @param {readonly string[]} args
 * @param {{ input?: Buffer | string | null, fristMs?: number, maxBytes?: number, signal?: AbortSignal }} [opts]
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 */
export function lokalAusfuehren(binaer, args, opts = {}) {
  if (!binaerZulaessig(binaer, ALLE_WERKZEUG_NAMEN) || !Array.isArray(args) || !args.every((a) => typeof a === "string")) {
    return Promise.reject(new LokaleVerarbeitungFehler(LOKAL_CODES.EINGABE_UNGUELTIG));
  }
  return standardExecFile(binaer, [...args], opts);
}

/**
 * ClamAV-Scanner-Adapter gemäß `scan.mjs`-Vertrag (fail-closed, 0 €).
 * Exit 0 -> `"sauber"`, Exit 1 -> `"befall"`, alles andere -> Fehler ohne Scanner-Text.
 * Standardmäßig (`aktiv = false`, kein `ausfuehren`) bleibt der Adapter `nicht_verbunden`.
 * @param {{
 *   binaer?: string,
 *   args?: readonly string[],
 *   ausfuehren?: ((binaer: string, args: readonly string[], opts: any) => Promise<{ code: number, stdout?: string, stderr?: string }>) | null,
 *   aktiv?: boolean,
 *   fristMs?: number,
 * }} [o]
 */
export function erzeugeClamAvScannerAdapter(o = {}) {
  const cfg = istObjekt(o) ? o : {};
  const binaer = typeof cfg.binaer === "string" ? cfg.binaer : "clamdscan";
  const args = Array.isArray(cfg.args) ? Object.freeze(cfg.args.map(String)) : Object.freeze(["--no-summary", "-"]);
  const ausfuehren = typeof cfg.ausfuehren === "function" ? cfg.ausfuehren : null;
  const fristMs = Number.isFinite(cfg.fristMs) && cfg.fristMs >= 100 ? Math.min(cfg.fristMs, 120_000) : 30_000;
  const binaerOk = binaerZulaessig(binaer, CLAM_NAMEN);
  const verbunden = binaerOk && (ausfuehren !== null || cfg.aktiv === true);

  if (!verbunden) {
    const statusObj = Object.freeze({
      zustand: "nicht_verbunden",
      verbunden: false,
      grund: "SCANNER_NICHT_KONFIGURIERT",
    });
    return Object.freeze({
      art: "malwareScanner",
      name: "clamav-lokal",
      zustand: "nicht_verbunden",
      verbunden: false,
      grund: "SCANNER_NICHT_KONFIGURIERT",
      pruefe: null,
      status: () => statusObj,
      pruefeStatus: () => statusObj,
    });
  }

  const run = ausfuehren || standardExecFile;
  const statusObj = Object.freeze({ zustand: "bereit", verbunden: true, grund: null });

  async function pruefe(bytes, opts = {}) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 1) {
      throw new Error("SCAN_EINGABE_UNGUELTIG");
    }
    const kopie = Buffer.from(bytes);
    const sollHash = sha256Hex(kopie);
    const signal = istObjekt(opts) ? opts.signal : undefined;
    if (signal && signal.aborted) throw new Error("SCAN_FRIST");
    let res;
    try {
      res = await run(binaer, args, { input: kopie, fristMs, maxBytes: 65_536, signal });
    } catch (err) {
      if (err instanceof LokaleVerarbeitungFehler && err.code === LOKAL_CODES.FRIST) {
        throw new Error("SCAN_FRIST");
      }
      throw new Error("SCAN_FEHLER");
    }
    if (!istObjekt(res) || typeof res.code !== "number") throw new Error("SCAN_FEHLER");
    if (res.code === 0) return Object.freeze({ urteil: "sauber", sha256: sollHash });
    if (res.code === 1) return Object.freeze({ urteil: "befall", sha256: sollHash });
    throw new Error("SCAN_FEHLER");
  }

  return Object.freeze({
    art: "malwareScanner",
    name: "clamav-lokal",
    zustand: "bereit",
    verbunden: true,
    grund: null,
    pruefe,
    status: () => statusObj,
    pruefeStatus: () => statusObj,
  });
}

/**
 * Lokale OCR-/PDF-Text-Engine (`pdftotext`, `pdftoppm`, `tesseract`), ohne Shell und
 * ohne externe Netzwerkanfrage.
 * @param {{
 *   pdftotext?: string,
 *   pdftoppm?: string,
 *   tesseract?: string,
 *   ausfuehren?: ((binaer: string, args: readonly string[], opts: any) => Promise<{ code: number, stdout?: string | Buffer | Uint8Array, stderr?: string }>) | null,
 *   fristMs?: number,
 *   seitenMax?: number,
 *   maxAusgabeBytes?: number,
 * }} [o]
 */
export function erzeugeLokaleOcrEngine(o = {}) {
  const cfg = istObjekt(o) ? o : {};
  const pdftotext = typeof cfg.pdftotext === "string" ? cfg.pdftotext : "pdftotext";
  const pdftoppm = typeof cfg.pdftoppm === "string" ? cfg.pdftoppm : "pdftoppm";
  const tesseract = typeof cfg.tesseract === "string" ? cfg.tesseract : "tesseract";
  if (!binaerZulaessig(pdftotext, POPPLER_NAMEN)
    || !binaerZulaessig(pdftoppm, POPPLER_NAMEN)
    || !binaerZulaessig(tesseract, TESSERACT_NAMEN)) {
    throw new LokaleVerarbeitungFehler(LOKAL_CODES.EINGABE_UNGUELTIG);
  }
  const run = typeof cfg.ausfuehren === "function" ? cfg.ausfuehren : standardExecFile;
  const fristMs = Number.isFinite(cfg.fristMs) && cfg.fristMs >= 100 ? Math.min(cfg.fristMs, 120_000) : 30_000;
  const seitenMax = Number.isInteger(cfg.seitenMax) && cfg.seitenMax >= 1 && cfg.seitenMax <= 100 ? cfg.seitenMax : 20;
  const maxBytes = Number.isInteger(cfg.maxAusgabeBytes) && cfg.maxAusgabeBytes >= 1024
    ? Math.min(cfg.maxAusgabeBytes, 16 * 1024 * 1024)
    : 2_097_152;
  const regionenModus = cfg.regionenModus === true;
  const sekundaerPsm = cfg.sekundaerPsm !== false;
  const psmRetrySchwelle = Number.isFinite(cfg.psmRetrySchwelle) && cfg.psmRetrySchwelle >= 0 && cfg.psmRetrySchwelle <= 100
    ? cfg.psmRetrySchwelle
    : PSM_RETRY_SCHWELLE_DEFAULT;
  const bildSeitenOverride = Array.isArray(cfg.bildSeiten)
    ? new Set(cfg.bildSeiten.filter((n) => Number.isInteger(n) && n >= 1))
    : null;

  return async function extrahiereLokal({ mime, bytes, signal }) {
    if (!ERLAUBTE_MIMES.has(mime) || !(bytes instanceof Uint8Array) || bytes.length < 1) {
      throw new LokaleVerarbeitungFehler(LOKAL_CODES.EINGABE_UNGUELTIG);
    }
    const fristStart = Date.now();
    const restFrist = () => {
      if (signal && signal.aborted) throw new LokaleVerarbeitungFehler(LOKAL_CODES.FRIST);
      const rest = fristStart + fristMs - Date.now();
      if (rest <= 0) throw new LokaleVerarbeitungFehler(LOKAL_CODES.FRIST);
      return rest;
    };
    const fuehreOcrMitPsmRetry = async (bildBytes, maxOutBytes, retryOpt = {}) => {
      const retryNurBeiWortTreffern = retryOpt.retryNurBeiWortTreffern === true;
      const psmListe = sekundaerPsm ? ["6", "4", "11"] : ["6"];
      let bestText = "";
      let bestScore = -1;
      let bestPsm = "6";
      let bestQualitaet = null;
      const psmVersuche = [];
      let initialeAusloeser = [];
      let abbruchGrund = sekundaerPsm ? null : "deaktiviert";
      let gesamtOut = 0;
      for (const psm of psmListe) {
        if (psm !== "6") {
          if (restFrist() <= 200) {
            abbruchGrund = "frist";
            break;
          }
          if (gesamtOut >= maxOutBytes) {
            abbruchGrund = "bytegrenze";
            break;
          }
        }
        const verbleibend = maxOutBytes - gesamtOut;
        if (verbleibend <= 0) {
          abbruchGrund = "bytegrenze";
          break;
        }
        const ocrRes = await run(tesseract, ["stdin", "stdout", "-l", "deu", "--psm", psm, "tsv"], {
          input: Buffer.from(bildBytes),
          fristMs: restFrist(),
          maxBytes: verbleibend,
          signal,
        });
        if (!istObjekt(ocrRes) || ocrRes.code !== 0) {
          if (psm === "6") throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
          abbruchGrund = "alternative_fehlgeschlagen";
          break;
        }
        const txt = Buffer.isBuffer(ocrRes.stdout)
          ? ocrRes.stdout.toString("utf8")
          : String(ocrRes.stdout ?? "");
        gesamtOut += Buffer.byteLength(txt, "utf8");
        const bew = bewerteTsvQualitaet(txt);
        const offeneVorher = bew.bildQualitaet && Array.isArray(bew.bildQualitaet.offeneAusschnitte)
          ? bew.bildQualitaet.offeneAusschnitte.length
          : 0;
        const ausloeser = ermittleRetryAusloeser(bew, psmRetrySchwelle, { ohneEinzelzelle: retryNurBeiWortTreffern });
        if (psm === "6") initialeAusloeser = ausloeser;
        psmVersuche.push({
          psm,
          woerter: bew.anzahl,
          mittlereKonfidenz: Math.round(bew.mittelKonf),
          offeneAusschnitteAnzahl: offeneVorher,
        });
        if (bew.score > bestScore) {
          bestScore = bew.score;
          bestText = txt;
          bestPsm = psm;
          bestQualitaet = bew.bildQualitaet;
        }
        if (retryNurBeiWortTreffern && psm === "6" && bew.anzahl === 0) break;
        if (bew.anzahl > 0 && bew.mittelKonf >= psmRetrySchwelle && ausloeser.length === 0) break;
        if (bew.anzahl > 0 && bew.mittelKonf >= 85 && (retryNurBeiWortTreffern ? ausloeser.length === 0 : offeneVorher === 0)) break;
      }
      const retryAusgefuehrt = psmVersuche.length > 1;
      const bestOffenBasis = bestQualitaet && Array.isArray(bestQualitaet.offeneAusschnitte)
        ? bestQualitaet.offeneAusschnitte
        : [];
      const offeneAusschnitte = bestOffenBasis.map((a) => ({
        ...a,
        alternativeSegmentierung: retryAusgefuehrt ? "versucht_offen" : "nicht_verfuegbar",
        ...(abbruchGrund && !retryAusgefuehrt ? { abbruchGrund } : {}),
        status: "offen",
      }));
      return {
        tsv: bestText,
        psmVerwendet: bestPsm,
        psmVersuche,
        retryAusgefuehrt,
        retryAusloeser: initialeAusloeser,
        alternativeSegmentierungVerfuegbar: sekundaerPsm,
        ...(abbruchGrund ? { abbruchGrund } : {}),
        offeneAusschnitte,
      };
    };

    restFrist();
    const kopie = Buffer.from(bytes);

    if (mime === "application/pdf") {
      if (regionenModus) {
        const bboxRes = await run(pdftotext, ["-bbox-layout", "-enc", "UTF-8", "-l", String(seitenMax), "-", "-"], {
          input: kopie, fristMs: restFrist(), maxBytes, signal,
        });
        if (istObjekt(bboxRes) && bboxRes.code === 0) {
          const parsed = parsePdfBboxLayout(String(bboxRes.stdout ?? ""), { seitenMax });
          if (parsed.ok) {
            const pdfInfo = extrahierePdfSeitenInfo(kopie);
            const alleWoerter = [];
            const seitenAnalyse = [];
            const farbhinweiseSeiten = [];
            const offeneAusschnitteGesamt = [];
            const ocrSeiten = [];
            const textSeiten = [];
            let deduplizierteRegionen = 0;

            for (const s of parsed.seiten) {
              const hatBild = bildSeitenOverride
                ? bildSeitenOverride.has(s.seite)
                : pdfInfo.hatBildobjekte;
              const brauchtOcr = !s.hatText || hatBild;
              if (!brauchtOcr) {
                alleWoerter.push(...s.woerter);
                textSeiten.push(s.seite);
                seitenAnalyse.push({ seite: s.seite, modus: "text", woerter: s.woerter.length, ocrWoerter: 0, duplikateEntfernt: 0 });
                continue;
              }
              const ppmRes = await run(pdftoppm, ["-png", "-r", "200", "-f", String(s.seite), "-l", String(s.seite), "-", "-"], {
                input: kopie, fristMs: restFrist(), maxBytes: maxBytes * 4, signal, encoding: "buffer",
              });
              if (!istObjekt(ppmRes) || ppmRes.code !== 0 || !ppmRes.stdout) {
                if (s.hatText) {
                  alleWoerter.push(...s.woerter);
                  textSeiten.push(s.seite);
                  seitenAnalyse.push({ seite: s.seite, modus: "text_fallback", woerter: s.woerter.length, ocrWoerter: 0, duplikateEntfernt: 0 });
                  continue;
                }
                throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
              }
              const ppmBuf = Buffer.isBuffer(ppmRes.stdout)
                ? ppmRes.stdout
                : ppmRes.stdout instanceof Uint8Array
                  ? Buffer.from(ppmRes.stdout)
                  : Buffer.from(String(ppmRes.stdout), "binary");
              const seitenPngs = zerlegePngSeiten(ppmBuf, 1, run === standardExecFile);
              const pngMasse = pngMasseAusHeader(seitenPngs[0]);
              const skalaX = pngMasse && s.breite > 0 ? s.breite / pngMasse.breite : 1;
              const skalaY = pngMasse && s.hoehe > 0 ? s.hoehe / pngMasse.hoehe : 1;
              // Farbhinweise zwingend VOR einer Graustufenwandlung durch OCR sichern
              const seitenFarbe = ergaenzeFarbhinweisKoordinaten(
                analysiereBildFarbhinweise(Buffer.from(seitenPngs[0])),
                seitenPngs[0],
                { seite: s.seite, pdfGroesse: { breite: s.breite, hoehe: s.hoehe }, skalaX, skalaY },
              );
              if (seitenFarbe) farbhinweiseSeiten.push(seitenFarbe);
              const ocrRun = await fuehreOcrMitPsmRetry(seitenPngs[0], maxBytes);
              const ocrWoerter = tsvWoerterParsen(ocrRun.tsv, s.seite);
              for (const a of ocrRun.offeneAusschnitte) {
                if (offeneAusschnitteGesamt.length < MAX_SCHWACHE_REGIONEN) {
                  offeneAusschnitteGesamt.push({ ...a, seite: s.seite });
                }
              }
              const dedup = s.hatText
                ? dedupliziereRegionen(s.woerter, ocrWoerter, { skalaX, skalaY })
                : { woerter: ocrWoerter, primaerAnzahl: 0, ocrBehaltenAnzahl: ocrWoerter.length, duplikateEntfernt: 0 };
              alleWoerter.push(...dedup.woerter);
              deduplizierteRegionen += dedup.duplikateEntfernt;
              ocrSeiten.push(s.seite);
              if (s.hatText) textSeiten.push(s.seite);
              seitenAnalyse.push({
                seite: s.seite,
                modus: s.hatText ? "gemischt" : "ocr",
                woerter: dedup.primaerAnzahl,
                ocrWoerter: dedup.ocrBehaltenAnzahl,
                duplikateEntfernt: dedup.duplikateEntfernt,
                psmVerwendet: ocrRun.psmVerwendet,
                retryAusgefuehrt: ocrRun.retryAusgefuehrt,
                retryAusloeser: ocrRun.retryAusloeser,
                ...(seitenFarbe ? { farbhinweise: seitenFarbe } : {}),
              });
            }
            const tsv = woerterZuTsv(alleWoerter);
            const quelle = ocrSeiten.length === 0
              ? "pdftotext_bbox"
              : (textSeiten.length > 0 ? "gemischt_pdf" : "tesseract");
            return {
              format: "tsv",
              inhalt: tsv,
              quelle,
              seitenAnalyse,
              deduplizierteRegionen,
              ocrSeiten,
              textSeiten,
              ...(farbhinweiseSeiten.length > 0 ? { farbhinweise: farbhinweiseSeiten[0], farbhinweiseSeiten } : {}),
              ...(offeneAusschnitteGesamt.length > 0 ? { offeneAusschnitte: offeneAusschnitteGesamt } : {}),
            };
          }
        }
      }

      const pdfRes = await run(pdftotext, ["-layout", "-enc", "UTF-8", "-l", String(seitenMax), "-", "-"], {
        input: kopie, fristMs: restFrist(), maxBytes, signal,
      });
      if (!istObjekt(pdfRes) || pdfRes.code !== 0) {
        throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
      }
      const text = String(pdfRes.stdout ?? "");
      if (text.trim().length > 0) {
        return { format: "text", inhalt: text, quelle: "pdftotext" };
      }
      /* Kein eingebetteter Textlayer: Rasterisierung & seitenweise Tesseract-OCR (lokal, ohne Temp-Dateien). */
      const ppmRes = await run(pdftoppm, ["-png", "-r", "200", "-l", String(seitenMax), "-", "-"], {
        input: kopie, fristMs: restFrist(), maxBytes: maxBytes * 4, signal, encoding: "buffer",
      });
      if (!istObjekt(ppmRes) || ppmRes.code !== 0 || !ppmRes.stdout) {
        throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
      }
      const ppmBuf = Buffer.isBuffer(ppmRes.stdout)
        ? ppmRes.stdout
        : ppmRes.stdout instanceof Uint8Array
          ? Buffer.from(ppmRes.stdout)
          : Buffer.from(String(ppmRes.stdout), "binary");
      const seiten = zerlegePngSeiten(ppmBuf, seitenMax, run === standardExecFile);
      const seitenTsvs = [];
      const farbhinweiseSeiten = [];
      const offeneAusschnitteGesamt = [];
      const psmSeiten = [];
      let gesamtRohBytes = 0;
      for (let sIdx = 0; sIdx < seiten.length; sIdx += 1) {
        const seitenPng = seiten[sIdx];
        const seitenNr = sIdx + 1;
        const restBytes = maxBytes - gesamtRohBytes;
        if (restBytes <= 0) {
          throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
        }
        // Farbhinweise zwingend VOR einer Graustufenwandlung durch OCR sichern
        const seitenFarbe = ergaenzeFarbhinweisKoordinaten(
          analysiereBildFarbhinweise(Buffer.from(seitenPng)),
          seitenPng,
          { seite: seitenNr },
        );
        if (seitenFarbe) farbhinweiseSeiten.push(seitenFarbe);
        const ocrRun = await fuehreOcrMitPsmRetry(seitenPng, restBytes, { retryNurBeiWortTreffern: true });
        const seitenText = ocrRun.tsv;
        gesamtRohBytes += Buffer.byteLength(seitenText, "utf8");
        if (gesamtRohBytes > maxBytes) {
          throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
        }
        psmSeiten.push({
          seite: seitenNr,
          psmVerwendet: ocrRun.psmVerwendet,
          retryAusgefuehrt: ocrRun.retryAusgefuehrt,
          retryAusloeser: ocrRun.retryAusloeser,
        });
        for (const a of ocrRun.offeneAusschnitte) {
          if (offeneAusschnitteGesamt.length < MAX_SCHWACHE_REGIONEN) {
            offeneAusschnitteGesamt.push({ ...a, seite: seitenNr });
          }
        }
        seitenTsvs.push(seitenText);
      }
      const gesamtTsv = tsvSeitenZusammenfuehren(seitenTsvs);
      if (Buffer.byteLength(gesamtTsv, "utf8") > maxBytes) {
        throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
      }
      return {
        format: "tsv",
        inhalt: gesamtTsv,
        quelle: "tesseract",
        ...(farbhinweiseSeiten.length > 0 ? { farbhinweise: farbhinweiseSeiten[0], farbhinweiseSeiten } : {}),
        ...(offeneAusschnitteGesamt.length > 0 ? { offeneAusschnitte: offeneAusschnitteGesamt } : {}),
        psmSeiten,
      };
    }

    // Farbhinweise zwingend VOR einer Graustufenwandlung durch OCR sichern
    const farbhinweise = ergaenzeFarbhinweisKoordinaten(
      analysiereBildFarbhinweise(Buffer.from(kopie)),
      kopie,
    );
    const ocrRun = await fuehreOcrMitPsmRetry(kopie, maxBytes);
    return {
      format: "tsv",
      inhalt: ocrRun.tsv,
      quelle: "tesseract",
      farbhinweise,
      psmVerwendet: ocrRun.psmVerwendet,
      psmVersuche: ocrRun.psmVersuche,
      retryAusgefuehrt: ocrRun.retryAusgefuehrt,
      retryAusloeser: ocrRun.retryAusloeser,
      alternativeSegmentierungVerfuegbar: ocrRun.alternativeSegmentierungVerfuegbar,
      ...(ocrRun.abbruchGrund ? { abbruchGrund: ocrRun.abbruchGrund } : {}),
      offeneAusschnitte: ocrRun.offeneAusschnitte,
    };
  };
}

/**
 * Separates, sachgerechtes Freigabegate für vollständig lokale 0-€-Verarbeitung (NEU-2).
 * Erzwingt ausdrücklich KEIN positives API-Budget (`monatsbudget: 0`), verbietet jedoch
 * jede externe Übertragung und verlangt weiterhin Scanner, Netzwerk-Isolation, DSFA
 * und Klarnamen-Gate (zeroTraining + Löschfrist 0..7 Tage).
 * @param {{
 *   ocrEngine?: ((eingabe: { mime: string, bytes: Buffer, signal?: AbortSignal }) => Promise<unknown>) | null,
 *   scannerBereit?: boolean,
 *   dsfaFreigabe?: boolean,
 *   netzwerkIsoliert?: boolean,
 *   extern?: boolean,
 *   klarnamenGate?: { zeroTraining?: boolean, loeschfristTage?: number, pruefeFreigabe?: Function } | null,
 *   klarnamenGatePruefer?: ((konfig: unknown) => { offen?: boolean, zeroTraining?: boolean, loeschfristTage?: number | null }) | null,
 * }} [o]
 */
export function erzeugeLokalenVerarbeitungsAdapter(o = {}) {
  const ocrEngine = eigen(o, "ocrEngine");
  const hatEngine = typeof ocrEngine === "function";
  const scannerOk = eigen(o, "scannerBereit") === true;
  const dsfaOk = eigen(o, "dsfaFreigabe") === true;
  const isolationOk = eigen(o, "netzwerkIsoliert") === true;
  const externVerlangt = eigen(o, "extern") === true;

  const knGate = eigen(o, "klarnamenGate");
  const knPruefer = eigen(o, "klarnamenGatePruefer");
  const pruefeFreigabe = eigen(knGate, "pruefeFreigabe");
  const pruefeFreigabeOk = pruefeFreigabe === undefined || typeof pruefeFreigabe === "function";
  const loeschfristRoh = eigen(knGate, "loeschfristTage");
  const eigenZeroTraining = eigen(knGate, "zeroTraining") === true;
  const eigenFristOk = typeof loeschfristRoh === "number"
    && Number.isInteger(loeschfristRoh)
    && loeschfristRoh >= 0
    && loeschfristRoh <= 7;

  let prueferErgebnis = null;
  if (typeof knPruefer === "function") {
    try {
      prueferErgebnis = knPruefer(knGate);
    } catch {
      prueferErgebnis = { offen: false, zeroTraining: false, loeschfristTage: null };
    }
  }
  const zeroTrainingOk = eigenZeroTraining && (!prueferErgebnis || eigen(prueferErgebnis, "zeroTraining") === true);
  const loeschfristOk = eigenFristOk && (!prueferErgebnis || (
    typeof eigen(prueferErgebnis, "loeschfristTage") === "number"
    && Number.isInteger(eigen(prueferErgebnis, "loeschfristTage"))
    && eigen(prueferErgebnis, "loeschfristTage") >= 0
    && eigen(prueferErgebnis, "loeschfristTage") <= 7
  ));
  const klarnamenOk = zeroTrainingOk
    && loeschfristOk
    && pruefeFreigabeOk
    && (!prueferErgebnis || eigen(prueferErgebnis, "offen") === true);

  const bereit = !externVerlangt && hatEngine && scannerOk && isolationOk && dsfaOk && klarnamenOk;
  const grund = bereit
    ? null
    : externVerlangt
      ? LOKAL_CODES.EXTERN_VERBOTEN
      : !hatEngine
        ? LOKAL_CODES.NICHT_VERBUNDEN
        : !scannerOk
          ? LOKAL_CODES.SCANNER_FEHLT
          : !isolationOk
            ? LOKAL_CODES.ISOLATION_FEHLT
            : !dsfaOk
              ? LOKAL_CODES.DSFA_FEHLT
              : LOKAL_CODES.KLARNAMEN_GATE;

  const zustand = bereit ? "bereit" : hatEngine ? "gesperrt" : "nicht_verbunden";
  const gates = Object.freeze({
    ocrEngineVerbunden: hatEngine,
    scannerBereit: scannerOk,
    netzwerkIsoliert: isolationOk,
    dsfaFreigabe: dsfaOk,
    klarnamenZeroTraining: zeroTrainingOk,
    klarnamenLoeschfristOk: loeschfristOk,
    klarnamenGateOffen: klarnamenOk,
    externAusgeschlossen: !externVerlangt,
  });

  const statusObj = Object.freeze({
    verarbeitungsweg: "lokal_0eur",
    keineExterneUebertragung: true,
    monatsbudget: 0,
    zustand,
    verbunden: hatEngine,
    bereit,
    grund,
    gates,
    komponenten: Object.keys(LOKAL_KOMPONENTEN_LIZENZEN),
  });

  async function auswerten(eingabe) {
    if (externVerlangt) throw new LokaleVerarbeitungFehler(LOKAL_CODES.EXTERN_VERBOTEN);
    if (!hatEngine) throw new LokaleVerarbeitungFehler(LOKAL_CODES.NICHT_VERBUNDEN);
    if (!bereit) throw new LokaleVerarbeitungFehler(grund || LOKAL_CODES.FEHLER);
    if (!istObjekt(eingabe)) throw new LokaleVerarbeitungFehler(LOKAL_CODES.EINGABE_UNGUELTIG);
    const mime = eigen(eingabe, "mime");
    const bytes = eigen(eingabe, "bytes");
    const mandant = eigen(eingabe, "mandant");
    const signal = eigen(eingabe, "signal");
    if (!ERLAUBTE_MIMES.has(mime)
      || !(bytes instanceof Uint8Array) || bytes.length < 1
      || typeof mandant !== "string" || !/^[0-9a-f]{12,64}$/.test(mandant)) {
      throw new LokaleVerarbeitungFehler(LOKAL_CODES.EINGABE_UNGUELTIG);
    }
    if (signal && signal.aborted) throw new LokaleVerarbeitungFehler(LOKAL_CODES.FRIST);
    if (typeof pruefeFreigabe === "function") {
      let erlaubt = false;
      try {
        const erg = await pruefeFreigabe({ funktion: "F7B", enthaeltKlarnamen: true, verarbeitungsweg: "lokal_0eur" });
        erlaubt = erg === true || (istObjekt(erg) && eigen(erg, "erlaubt") === true);
      } catch {
        erlaubt = false;
      }
      if (!erlaubt) throw new LokaleVerarbeitungFehler(LOKAL_CODES.KLARNAMEN_GATE);
    }
    try {
      return await ocrEngine({ mime, bytes: Buffer.from(bytes), signal });
    } catch (err) {
      if (err instanceof LokaleVerarbeitungFehler) throw err;
      throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
    }
  }

  return Object.freeze({
    art: "lokaleOcrPipeline",
    verarbeitungsweg: "lokal_0eur",
    keineExterneUebertragung: true,
    monatsbudget: 0,
    zustand,
    verbunden: hatEngine,
    bereit,
    grund,
    gates,
    status: () => statusObj,
    pruefeStatus: () => statusObj,
    auswerten,
  });
}

/**
 * Erkennt eine Tabellenstruktur aus Tesseract-TSV oder Textlayout (`pdftotext -layout`).
 * @param {string | { format?: "tsv" | "text", inhalt: string }} eingabe
 */
export function erkenneTabellenStruktur(eingabe) {
  const rohFormat = istObjekt(eingabe) ? eigen(eingabe, "format") : undefined;
  const rohMonat = istObjekt(eingabe) ? eigen(eingabe, "monat") : undefined;
  const monatHint = typeof rohMonat === "string" && MONAT_MUSTER.test(rohMonat) ? rohMonat : null;
  const inhalt = typeof eingabe === "string"
    ? eingabe
    : (istObjekt(eingabe) && typeof eigen(eingabe, "inhalt") === "string" ? eigen(eingabe, "inhalt") : "");
  const zeilenRoh = inhalt.replace(/\r\n/g, "\n").split("\n");
  const ersteNichtLeer = zeilenRoh.find((z) => z.trim().length > 0) || "";
  const istTsv = rohFormat === "tsv" || /^level\tpage_num\t.*?\tleft\ttop\twidth\theight\tconf\ttext\b/.test(ersteNichtLeer);

  if (istTsv) {
    /** @type {{ seite: number, left: number, top: number, width: number, height: number, conf: number, text: string }[]} */
    const woerter = [];
    for (const z of zeilenRoh) {
      if (!z.trim()) continue;
      const teile = z.split("\t");
      if (teile[0] === "level" || teile.length < 12) continue;
      if (Number(teile[0]) !== 5) continue;
      const text = teile.slice(11).join("\t").trim();
      if (!text) continue;
      const seiteRoh = Number(teile[1]);
      const seite = Number.isInteger(seiteRoh) && seiteRoh >= 1 ? seiteRoh : 1;
      const left = Number(teile[6]), top = Number(teile[7]);
      const widthRoh = Number(teile[8]), heightRoh = Number(teile[9]);
      const confRoh = Number(teile[10]);
      if (!Number.isFinite(left) || !Number.isFinite(top) || Math.abs(left) > 1_000_000 || Math.abs(top) > 1_000_000) continue;
      const width = Number.isFinite(widthRoh) && widthRoh >= 0 && widthRoh <= 1_000_000 ? widthRoh : 0;
      const height = Number.isFinite(heightRoh) && heightRoh >= 0 && heightRoh <= 1_000_000 ? heightRoh : 0;
      const conf = Number.isFinite(confRoh) && confRoh >= 0 ? Math.min(100, confRoh) : 0;
      woerter.push({ seite, left, top, width, height, conf, text });
    }
    if (woerter.length === 0) {
      return {
        format: "tsv",
        kopfzeile: [],
        zeilen: [],
        spaltenAnzahl: 0,
        mittlereKonfidenz: 0,
        zellenKonfidenz: [],
        kopfMeta: [],
        zellenMeta: [],
        bildQualitaet: {
          handschriftVerdacht: false,
          schraeglageVerdacht: false,
          neigungswinkelGrad: 0,
          perspektiveVerdacht: false,
          perspektiveMetrik: { steigungsSpreizungGrad: 0, hoehenVerhaeltnis: 1, breitenVerhaeltnis: 1 },
          schattenVerdacht: false,
          schattenRegionen: [],
          randAbschnittVerdacht: false,
          schwacheRegionen: [],
          fehlendeBereiche: [],
          offeneAusschnitte: [],
          fehlendeBereicheHinweis: null,
        },
        gekuerzt: false,
      };
    }
    woerter.sort((a, b) => a.top - b.top || a.left - b.left);
    /** @type {{ top: number, items: typeof woerter }[]} */
    const reihen = [];
    for (const w of woerter) {
      const letzte = reihen[reihen.length - 1];
      if (letzte && Math.abs(w.top - letzte.top) <= 10) {
        letzte.items.push(w);
      } else {
        reihen.push({ top: w.top, items: [w] });
      }
    }
    /* Spaltenanker aus allen X-Positionen clustern (Toleranz 28 px). */
    const xWerte = woerter.map((w) => w.left).sort((a, b) => a - b);
    /** @type {number[]} */
    const anker = [];
    let spaltenGekuerzt = false;
    for (const x of xWerte) {
      if (!anker.length || x - anker[anker.length - 1] > 28) {
        if (anker.length < 200) anker.push(x);
        else spaltenGekuerzt = true;
      }
    }
    const spaltenAnzahl = anker.length;
    const konfSumme = woerter.reduce((s, w) => s + w.conf, 0);
    const schwacheRegionen = [];
    const fehlendeBereiche = [];
    let randAbschnittVerdacht = false;
    let rechtsRandGekappt = false;
    let linksRandGekappt = false;
    const maxRechts = woerter.reduce((m, w) => Math.max(m, w.left + w.width), 0);
    const maxUnten = woerter.reduce((m, w) => Math.max(m, w.top + w.height), 0);

    for (const w of woerter) {
      const amLinkenRand = w.left <= 2;
      const amObenRand = w.top <= 2;
      const amRechtenRand = maxRechts > 0 && w.left + w.width >= maxRechts - 2;
      const amUnterenRand = maxUnten > 0 && w.top + w.height >= maxUnten - 2;
      const textGekappt = w.text.endsWith("…") || w.text.endsWith("...");
      const winzigBox = (w.width > 0 && w.width <= 3) || (w.height > 0 && w.height <= 3);
      if (textGekappt || ((amLinkenRand || amObenRand || amRechtenRand || amUnterenRand) && (winzigBox || w.conf < 70))) {
        randAbschnittVerdacht = true;
        if (amLinkenRand) linksRandGekappt = true;
        if (amRechtenRand || textGekappt) rechtsRandGekappt = true;
      }
    }
    // Abgeschnittene Datums-/Kopfzelle am rechten Rand erkennen (z. B. "2027-01-" oder "12.")
    const kopfTexteVor = reihen[0] ? reihen[0].items.sort((a, b) => a.left - b.left) : [];
    const letzteKopfWort = kopfTexteVor.length > 0 ? kopfTexteVor[kopfTexteVor.length - 1] : null;
    if (letzteKopfWort && /^\d{4}-\d{2}-$|^\d{1,2}\.$|^[0-9-]*…$/.test(letzteKopfWort.text)) {
      randAbschnittVerdacht = true;
      rechtsRandGekappt = true;
    }

    const matrix = reihen.map((r, rIdx) => {
      const texte = Array(spaltenAnzahl).fill("");
      const konf = Array(spaltenAnzahl).fill(100);
      const gezaehlt = Array(spaltenAnzahl).fill(0);
      const konfAkk = Array(spaltenAnzahl).fill(0);
      const boxen = Array(spaltenAnzahl).fill(null);
      const seiten = Array(spaltenAnzahl).fill(r.items[0] ? r.items[0].seite : 1);
      for (const w of r.items.sort((a, b) => a.left - b.left)) {
        let idx = 0;
        let minDiff = Infinity;
        for (let i = 0; i < anker.length; i += 1) {
          const d = Math.abs(w.left - anker[i]);
          if (d < minDiff) { minDiff = d; idx = i; }
        }
        texte[idx] = texte[idx] ? `${texte[idx]} ${w.text}` : w.text;
        konfAkk[idx] += w.conf;
        gezaehlt[idx] += 1;
        seiten[idx] = w.seite;
        const x1 = w.left;
        const y1 = w.top;
        const x2 = w.left + w.width;
        const y2 = w.top + w.height;
        if (!boxen[idx]) {
          boxen[idx] = [x1, y1, x2, y2];
        } else {
          boxen[idx] = [
            Math.min(boxen[idx][0], x1),
            Math.min(boxen[idx][1], y1),
            Math.max(boxen[idx][2], x2),
            Math.max(boxen[idx][3], y2),
          ];
        }
      }
      const meta = [];
      for (let i = 0; i < spaltenAnzahl; i += 1) {
        if (gezaehlt[i] > 0) konf[i] = Math.round(konfAkk[i] / gezaehlt[i]);
        const bbox = boxen[i]
          ? [
            Math.round(boxen[i][0] * 100) / 100,
            Math.round(boxen[i][1] * 100) / 100,
            Math.max(0, Math.round((boxen[i][2] - boxen[i][0]) * 100) / 100),
            Math.max(0, Math.round((boxen[i][3] - boxen[i][1]) * 100) / 100),
          ]
          : null;
        const istGekappteRandZelle = rIdx > 0 && gezaehlt[i] === 0
          && ((rechtsRandGekappt && i === spaltenAnzahl - 1) || (linksRandGekappt && i === 0));
        const istUnlesbareRandZelle = rIdx > 0 && gezaehlt[i] > 0
          && konf[i] < 70
          && ((rechtsRandGekappt && i === spaltenAnzahl - 1) || (linksRandGekappt && i === 0));
        if (istGekappteRandZelle && fehlendeBereiche.length < MAX_SCHWACHE_REGIONEN) {
          fehlendeBereiche.push({ seite: seiten[i], zeile: rIdx + 1, spalte: i + 1, grund: "rand_abgeschnitten" });
        } else if (istUnlesbareRandZelle && fehlendeBereiche.length < MAX_SCHWACHE_REGIONEN) {
          fehlendeBereiche.push({ seite: seiten[i], zeile: rIdx + 1, spalte: i + 1, grund: "rand_unlesbar" });
        }
        meta.push({
          seite: seiten[i],
          bbox,
          konfidenz: konf[i],
          leer: gezaehlt[i] === 0,
          ...(istGekappteRandZelle ? { nichtSichtbar: true } : {}),
          ...(istUnlesbareRandZelle ? { randUnlesbar: true } : {}),
        });
        if (gezaehlt[i] > 0 && (konf[i] < 70 || istUnlesbareRandZelle) && schwacheRegionen.length < MAX_SCHWACHE_REGIONEN) {
          schwacheRegionen.push({
            seite: seiten[i],
            zeile: rIdx + 1,
            spalte: i + 1,
            bbox,
            konfidenz: konf[i],
            grund: istUnlesbareRandZelle
              ? "rand_unlesbar"
              : (konf[i] < NICHT_LESBAR_KONF_SCHWELLE ? "nicht_lesbar" : "niedrige_konfidenz"),
          });
        }
      }
      return { texte, konf, meta };
    });

    // Datenzeilen prüfen, die am rechten Rand vollständig ohne Treffer abbrechen (stiller Randverlust)
    if (matrix.length > 1 && spaltenAnzahl >= 3) {
      let spaltenMitDatenVorLetzter = 0;
      let letzteSpalteLeer = 0;
      for (let rIdx = 1; rIdx < matrix.length; rIdx += 1) {
        const m = matrix[rIdx];
        if (m.texte[spaltenAnzahl - 1] === "" && m.texte[spaltenAnzahl - 2] !== "") {
          spaltenMitDatenVorLetzter += 1;
          letzteSpalteLeer += 1;
        }
      }
      if (!rechtsRandGekappt && letzteSpalteLeer >= 2 && letzteSpalteLeer === matrix.length - 1 && spaltenMitDatenVorLetzter >= 2) {
        randAbschnittVerdacht = true;
        for (let rIdx = 1; rIdx < matrix.length; rIdx += 1) {
          const zMeta = matrix[rIdx].meta[spaltenAnzahl - 1];
          if (zMeta && zMeta.leer) {
            zMeta.nichtSichtbar = true;
            if (fehlendeBereiche.length < MAX_SCHWACHE_REGIONEN) {
              fehlendeBereiche.push({ seite: zMeta.seite, zeile: rIdx + 1, spalte: spaltenAnzahl, grund: "rand_abgeschnitten" });
            }
          }
        }
      }
    }

    // Schräglagen- und Perspektiv-Schätzung aus Wort-Baselines und Geometrie
    const steigungen = [];
    const reihenGeometrie = [];
    for (const r of reihen) {
      if (r.items.length < 2) continue;
      const sort = [...r.items].sort((a, b) => a.left - b.left);
      const links = sort[0];
      const rechts = sort[sort.length - 1];
      const dx = rechts.left - links.left;
      const breite = dx;
      if (dx >= 50) {
        const dy = rechts.top - links.top;
        steigungen.push(Math.atan2(dy, dx) * (180 / Math.PI));
      }
      if (breite >= 80) {
        reihenGeometrie.push({ top: r.top, breite, anzahl: sort.length });
      }
    }
    const neigungswinkelGrad = steigungen.length > 0
      ? Math.round((steigungen.reduce((a, b) => a + b, 0) / steigungen.length) * 100) / 100
      : 0;
    const schraeglageVerdacht = Math.abs(neigungswinkelGrad) >= 2.5;
    const steigungsSpreizungGrad = steigungen.length >= 2
      ? Math.round((Math.max(...steigungen) - Math.min(...steigungen)) * 100) / 100
      : 0;

    // Perspektiv-Indikator: Zeilen-Neigungsdrift, links/rechts Höhengefälle oder oben/unten Breitenkonvergenz
    const minXGesamt = woerter.reduce((m, w) => Math.min(m, w.left), Infinity);
    const mittelX = Number.isFinite(minXGesamt) ? (minXGesamt + maxRechts) / 2 : 0;
    const linksHoehen = woerter.filter((w) => w.height >= 4 && (w.left + w.width / 2) < mittelX).map((w) => w.height);
    const rechtsHoehen = woerter.filter((w) => w.height >= 4 && (w.left + w.width / 2) >= mittelX).map((w) => w.height);
    let hoehenVerhaeltnis = 1;
    if (linksHoehen.length >= 2 && rechtsHoehen.length >= 2) {
      const mL = linksHoehen.reduce((a, b) => a + b, 0) / linksHoehen.length;
      const mR = rechtsHoehen.reduce((a, b) => a + b, 0) / rechtsHoehen.length;
      const minH = Math.min(mL, mR);
      if (minH > 0) hoehenVerhaeltnis = Math.round((Math.max(mL, mR) / minH) * 100) / 100;
    }
    let breitenVerhaeltnis = 1;
    if (reihenGeometrie.length >= 2) {
      const haelfte = Math.floor(reihenGeometrie.length / 2);
      const oben = reihenGeometrie.slice(0, haelfte);
      const unten = reihenGeometrie.slice(reihenGeometrie.length - haelfte);
      const gleicheSpalten = oben.length > 0 && oben.length === unten.length
        && oben.every((r, idx) => r.anzahl === unten[idx].anzahl);
      if (gleicheSpalten) {
        const bO = oben.reduce((s, r) => s + r.breite, 0) / oben.length;
        const bU = unten.reduce((s, r) => s + r.breite, 0) / unten.length;
        const minB = Math.min(bO, bU);
        if (minB > 0) breitenVerhaeltnis = Math.round((Math.max(bO, bU) / minB) * 100) / 100;
      }
    }
    const perspektiveVerdacht = steigungsSpreizungGrad >= 2.0
      || hoehenVerhaeltnis >= 1.28
      || breitenVerhaeltnis >= 1.25;
    const perspektiveMetrik = { steigungsSpreizungGrad, hoehenVerhaeltnis, breitenVerhaeltnis };

    // Schatten-/Ungleichlicht-Indikator: räumlich konzentrierte Niedrig-Konfidenz-Region neben klarer Gegenregion
    const schattenRegionen = [];
    if (woerter.length >= 4) {
      const minYGesamt = woerter.reduce((m, w) => Math.min(m, w.top), Infinity);
      const mittelY = Number.isFinite(minYGesamt) ? (minYGesamt + maxUnten) / 2 : 0;
      const pruefeHaelfte = (bereich, gruppe, gegen) => {
        if (gruppe.length < 2 || gegen.length < 2) return;
        if (gruppe.length / woerter.length >= 0.75) return;
        const mG = gruppe.reduce((s, w) => s + w.conf, 0) / gruppe.length;
        const mRef = gegen.reduce((s, w) => s + w.conf, 0) / gegen.length;
        if (mG < 60 && mRef >= 80 && (mRef - mG) >= 20 && schattenRegionen.length < MAX_SCHWACHE_REGIONEN) {
          schattenRegionen.push({
            seite: gruppe[0].seite,
            bereich,
            bbox: berechneRegionBbox(gruppe),
            mittlereKonfidenz: Math.round(mG),
            vergleichsKonfidenz: Math.round(mRef),
            koordinatenRaum: "original",
          });
        }
      };
      const linksW = woerter.filter((w) => (w.left + w.width / 2) < mittelX);
      const rechtsW = woerter.filter((w) => (w.left + w.width / 2) >= mittelX);
      const obenW = woerter.filter((w) => (w.top + w.height / 2) < mittelY);
      const untenW = woerter.filter((w) => (w.top + w.height / 2) >= mittelY);
      pruefeHaelfte("links", linksW, rechtsW);
      pruefeHaelfte("rechts", rechtsW, linksW);
      pruefeHaelfte("oben", obenW, untenW);
      pruefeHaelfte("unten", untenW, obenW);
    }
    const schattenVerdacht = schattenRegionen.length > 0;

    // Handschrift-Indikator: mehrere niedrigkonfidente Wörter + hohe Höhenvarianz
    const hoehen = woerter.map((w) => w.height).filter((h) => h > 0);
    const niedrigAnzahl = woerter.filter((w) => w.conf < 55).length;
    let hoehenCv = 0;
    if (hoehen.length >= 3) {
      const schnitt = hoehen.reduce((a, b) => a + b, 0) / hoehen.length;
      const varianz = hoehen.reduce((a, b) => a + (b - schnitt) ** 2, 0) / hoehen.length;
      hoehenCv = schnitt > 0 ? Math.sqrt(varianz) / schnitt : 0;
    }
    const handschriftVerdacht = niedrigAnzahl >= 2 && (hoehenCv >= 0.35 || (konfSumme / woerter.length) < 55);

    // Offene Ausschnitte (Originalkoordinaten + Ursache + Status der alternativen Segmentierung)
    const offeneAusschnitte = [];
    const ausschnittGesehen = new Set();
    const merkeAusschnitt = (eintrag) => {
      if (offeneAusschnitte.length >= MAX_SCHWACHE_REGIONEN) return;
      const schluessel = `${eintrag.seite ?? ""}|${eintrag.zeile ?? ""}|${eintrag.spalte ?? ""}|${eintrag.grund}|${eintrag.bbox ? eintrag.bbox.join(",") : ""}`;
      if (ausschnittGesehen.has(schluessel)) return;
      ausschnittGesehen.add(schluessel);
      offeneAusschnitte.push({
        seite: eintrag.seite ?? 1,
        zeile: eintrag.zeile ?? null,
        spalte: eintrag.spalte ?? null,
        bbox: Array.isArray(eintrag.bbox) ? eintrag.bbox : null,
        koordinatenRaum: "original",
        grund: eintrag.grund,
        konfidenz: typeof eintrag.konfidenz === "number" ? eintrag.konfidenz : null,
        alternativeSegmentierung: "nicht_verfuegbar",
        status: "offen",
      });
    };
    for (const f of fehlendeBereiche) {
      merkeAusschnitt({ seite: f.seite, zeile: f.zeile, spalte: f.spalte, bbox: null, grund: f.grund, konfidenz: null });
    }
    for (const sr of schwacheRegionen) {
      merkeAusschnitt({ seite: sr.seite, zeile: sr.zeile, spalte: sr.spalte, bbox: sr.bbox, grund: sr.grund, konfidenz: sr.konfidenz });
    }
    for (const sch of schattenRegionen) {
      merkeAusschnitt({ seite: sch.seite, zeile: null, spalte: null, bbox: sch.bbox, grund: "schatten_verdacht", konfidenz: sch.mittlereKonfidenz });
    }
    if (perspektiveVerdacht) {
      merkeAusschnitt({ seite: woerter[0].seite, zeile: null, spalte: null, bbox: berechneRegionBbox(woerter), grund: "perspektive_verdacht", konfidenz: null });
    }
    if (schraeglageVerdacht) {
      merkeAusschnitt({ seite: woerter[0].seite, zeile: null, spalte: null, bbox: berechneRegionBbox(woerter), grund: "schraeglage_verdacht", konfidenz: null });
    }
    if (handschriftVerdacht) {
      merkeAusschnitt({ seite: woerter[0].seite, zeile: null, spalte: null, bbox: berechneRegionBbox(woerter.filter((w) => w.conf < 55)), grund: "handschrift_unsicher", konfidenz: Math.round(konfSumme / woerter.length) });
    }

    const ursachen = [];
    if (handschriftVerdacht) ursachen.push("Handschrift-/Schwer-lesbar-Verdacht");
    if (perspektiveVerdacht) ursachen.push("Perspektivverzerrung");
    if (schraeglageVerdacht) ursachen.push(`Schräglage (~${neigungswinkelGrad}°)`);
    if (schattenVerdacht) ursachen.push("Schatten-/Beleuchtungsgefälle");
    if (randAbschnittVerdacht) ursachen.push("möglicher Randabschnitt");
    if (schwacheRegionen.length > 0 && ursachen.length === 0) ursachen.push(`${schwacheRegionen.length} schwach erkannte Region(en)`);
    const fehlendeBereicheHinweis = ursachen.length > 0
      ? `Fehlende oder unsichere Bereiche erkannt (${ursachen.join(", ")}). Unleserliche oder abgeschnittene Zellen werden nicht ergänzt und müssen manuell geprüft werden.`
      : null;

    return {
      format: "tsv",
      kopfzeile: matrix[0].texte,
      zeilen: matrix.slice(1).map((x) => x.texte),
      spaltenAnzahl,
      mittlereKonfidenz: Math.round(konfSumme / woerter.length),
      zellenKonfidenz: matrix.slice(1).map((x) => x.konf),
      kopfMeta: matrix[0].meta,
      zellenMeta: matrix.slice(1).map((x) => x.meta),
      bildQualitaet: {
        handschriftVerdacht,
        schraeglageVerdacht,
        neigungswinkelGrad,
        perspektiveVerdacht,
        perspektiveMetrik,
        schattenVerdacht,
        schattenRegionen,
        randAbschnittVerdacht,
        schwacheRegionen,
        fehlendeBereiche,
        offeneAusschnitte,
        fehlendeBereicheHinweis,
      },
      gekuerzt: spaltenGekuerzt,
    };
  }

  /* Text-/Layout-Format (Tab, Semikolon oder >= 2 Leerzeichen). */
  const nichtLeer = zeilenRoh.map((z) => z.trimEnd()).filter((z) => z.trim().length > 0);
  if (nichtLeer.length === 0) {
    return { format: "text", kopfzeile: [], zeilen: [], spaltenAnzahl: 0, mittlereKonfidenz: 0, zellenKonfidenz: [], gekuerzt: false };
  }
  const kopfProbe = nichtLeer.slice(0, Math.min(20, nichtLeer.length));
  const tabZeilen = kopfProbe.filter((z) => z.includes("\t")).length;
  const semiZeilen = kopfProbe.filter((z) => z.includes(";")).length;
  const nutzeTab = nichtLeer[0].includes("\t") || (tabZeilen > 0 && tabZeilen >= semiZeilen && !nichtLeer[0].includes(";"));
  const nutzeSemi = !nutzeTab && (nichtLeer[0].includes(";") || semiZeilen > 0);
  const trennen = (z) => (nutzeTab ? z.split("\t") : nutzeSemi ? z.split(";") : z.trim().split(/ {2,}/)).map((c) => c.trim());
  const alle = nichtLeer.map(trennen);
  const spaltenAnzahl = alle.reduce((m, r) => Math.max(m, r.length), 0);
  const auffuellen = (r) => [...r, ...Array(Math.max(0, spaltenAnzahl - r.length)).fill("")];
  const suchGrenze = Math.min(20, alle.length);
  let kopfIdx = 0;
  for (let i = 0; i < suchGrenze; i += 1) {
    const z = alle[i];
    let datumTreffer = 0;
    let tagNrTreffer = 0;
    let kopfWortTreffer = 0;
    let hatDatumKopf = false;
    let hatSchichtKopf = false;
    for (const c of z) {
      if (istDatumsKopfToken(c, false)) datumTreffer += 1;
      else if (monatHint && istDatumsKopfToken(c, true)) tagNrTreffer += 1;
      const kn = normText(c);
      if (PNR_KOPF_SET.has(kn) || NAME_KOPF_SET.has(kn) || VORNAME_KOPF_SET.has(kn) || NACHNAME_KOPF_SET.has(kn)) kopfWortTreffer += 1;
      if (DATUM_KOPF_SET.has(kn)) hatDatumKopf = true;
      if (SCHICHT_KOPF_SET.has(kn)) hatSchichtKopf = true;
    }
    const listenKopf = kopfWortTreffer >= 1 && hatDatumKopf && hatSchichtKopf;
    const transponiertKopf = !listenKopf && hatDatumKopf && i + 1 < alle.length
      && z.filter((c) => String(c ?? "").trim()).length >= 2
      && alle[i + 1].some((c) => istDatumsKopfToken(c, Boolean(monatHint)));
    if (
      datumTreffer >= 2
      || (datumTreffer >= 1 && kopfWortTreffer >= 1)
      || (tagNrTreffer >= 3 && kopfWortTreffer >= 1)
      || tagNrTreffer >= 5
      || listenKopf
      || transponiertKopf
    ) {
      kopfIdx = i;
      break;
    }
  }
  const kopfzeile = auffuellen(alle[kopfIdx]);
  const zeilen = alle.slice(kopfIdx + 1).map(auffuellen);
  return {
    format: "text",
    kopfzeile,
    zeilen,
    spaltenAnzahl,
    mittlereKonfidenz: 100,
    zellenKonfidenz: zeilen.map((r) => r.map(() => 100)),
    gekuerzt: false,
  };
}

const PNR_KOPF_SET = new Set([
  "personalnummer", "personalnr", "persnr", "pers nr", "pers-nr", "pers.nr", "pers. nr.",
  "pnr", "pnr.", "ma-nr", "manr", "ma nr", "ma-nr.", "maid", "ma-id",
  "mitarbeiternummer", "mitarbeiternr", "mitarbeiter-nr",
  "personal-id", "personalid", "mitarbeiter-id", "mitarbeiterid", "id",
]);
const VORNAME_KOPF_SET = new Set(["vorname", "vorn", "vorn.", "vornamen", "firstname", "givenname", "rufname"]);
const NACHNAME_KOPF_SET = new Set(["nachname", "nachn", "nachn.", "familienname", "zuname", "lastname", "surname"]);
const NAME_KOPF_SET = new Set([
  "name", "mitarbeiter", "mitarbeitende", "mitarbeiterin", "mitarbeiterinnen", "person", "vollname",
  "beschäftigte", "beschäftigter", "beschaeftigte", "beschaeftigter",
  "nachname vorname", "nachname, vorname", "nachname/vorname",
  "name, vorname", "name vorname", "vorname nachname", "vorname, nachname",
]);
const PERSONEN_SCHWAERZ_KOPF_SET = new Set([
  ...PNR_KOPF_SET,
  ...NAME_KOPF_SET,
  ...VORNAME_KOPF_SET,
  ...NACHNAME_KOPF_SET,
]);
const DATUM_KOPF_SET = new Set(["datum", "tag", "date", "dienstdatum", "einsatzdatum", "schichtdatum", "kalendertag", "arbeitstag"]);
const SCHICHT_KOPF_SET = new Set([
  "dienst", "schicht", "kuerzel", "kürzel", "dienstart", "schichtart",
  "schichtkuerzel", "schichtkürzel", "dienstkuerzel", "dienstkürzel", "schichtcode", "dienstcode",
]);
const BEGINN_KOPF_SET = new Set(["beginn", "von", "start", "dienstbeginn", "schichtbeginn", "arbeitsbeginn", "startzeit", "uhrzeit von"]);
const ENDE_KOPF_SET = new Set(["ende", "bis", "dienstende", "schichtende", "arbeitsende", "endzeit", "uhrzeit bis"]);
const PAUSE_KOPF_SET = new Set(["pause", "pausen", "pausenzeit", "ruhepause", "pausendauer", "pause min", "pause (min)", "pausemin", "pausenminuten"]);
const WOCHENTAG_KOPF_SET = new Set(["wochentag", "wt", "tagname"]);
const META_KOPF_SET = new Set(["notiz", "notizen", "bemerkung", "bemerkungen", "hinweis", "hinweise", "kommentar", "station", "abteilung", "bereich", "team", "gruppe", "rolle", "funktion", "nr", "lfd", "lfd.nr", "lfd nr"]);

function lookupEindeutigOderMehrdeutig(index, schluessel) {
  const set = index.get(schluessel);
  if (!set || set.size === 0) return { art: "unbekannt" };
  if (set.size > 1) return { art: "mehrdeutig", kandidaten: [...set] };
  return { art: "eindeutig", id: [...set][0] };
}

function pruefePauseMeta(zeitMeta, refPause, pauseMin) {
  if (pauseMin === null || pauseMin === undefined || !Number.isFinite(pauseMin)) return { ok: true };
  if (zeitMeta && Number.isFinite(zeitMeta.dauerMinuten)) {
    if (pauseMin >= zeitMeta.dauerMinuten) return { widerspruch: true };
    const netto = zeitMeta.dauerMinuten - pauseMin;
    const gesetzlichZuKurz = (netto > 540 && pauseMin < 45) || (netto > 360 && pauseMin < 30);
    const daAbw = Number.isFinite(refPause) && refPause !== pauseMin;
    if (gesetzlichZuKurz || daAbw) return { abweichung: true };
  } else if (Number.isFinite(refPause) && refPause !== pauseMin) {
    return { abweichung: true };
  }
  return { ok: true };
}

function loeseEinzelDienstTeil(teilRoh, dienstIndex, zeitIndex, dienstMeta, dienstPause = new Map()) {
  const teil = String(teilRoh ?? "").trim();
  if (!teil) return { art: "unbekannt" };
  const direkt = lookupEindeutigOderMehrdeutig(dienstIndex, normText(teil));
  if (direkt.art === "mehrdeutig") return { art: "mehrdeutig", teilCode: teil, grund: "dienstart_mehrdeutig" };
  if (direkt.art === "eindeutig") {
    return { art: "eindeutig", dienstId: direkt.id, teilCode: teil, zeitMeta: dienstMeta.get(direkt.id) || null, grund: "dienstart_exakt" };
  }
  const zr = parseSchichtZeitbereich(teil);
  if (zr) {
    const zTreffer = lookupEindeutigOderMehrdeutig(zeitIndex, `${zr.beginn}-${zr.ende}`);
    if (zTreffer.art === "mehrdeutig") return { art: "mehrdeutig", teilCode: teil, zeitMeta: zr, grund: "zeitbereich_mehrdeutig" };
    if (zTreffer.art === "eindeutig") {
      return { art: "eindeutig", dienstId: zTreffer.id, teilCode: teil, zeitMeta: zr, inlineZeit: true, grund: "zeitbereich_exakt" };
    }
    return { art: "unbekannt", teilCode: teil, zeitMeta: zr };
  }
  const seg = analysiereSchichtSegment(teil);
  if (seg && (seg.zeitUngueltig || seg.pauseUngueltig || seg.pauseWiderspruch)) {
    const grund = seg.zeitUngueltig
      ? "zeit_ungueltig"
      : (seg.pauseWiderspruch ? "pause_widerspruch" : "pause_ungueltig");
    return { art: "unbekannt", teilCode: teil, grund };
  }
  if (seg && seg.verankert) {
    if (seg.nurZeitbereich && seg.beginn && seg.ende) {
      const zrSeg = parseSchichtZeitbereich(`${seg.beginn}-${seg.ende}`);
      if (!zrSeg) return { art: "unbekannt", teilCode: teil, grund: "zeit_ungueltig" };
      const zTreffer = lookupEindeutigOderMehrdeutig(zeitIndex, `${zrSeg.beginn}-${zrSeg.ende}`);
      if (zTreffer.art === "mehrdeutig") return { art: "mehrdeutig", teilCode: teil, zeitMeta: zrSeg, grund: "zeitbereich_mehrdeutig" };
      if (zTreffer.art === "eindeutig") {
        const pRes = pruefePauseMeta(zrSeg, dienstPause.get(zTreffer.id), seg.pauseMin);
        if (pRes.widerspruch) return { art: "unbekannt", teilCode: teil, grund: "pause_widerspruch" };
        return {
          art: "eindeutig",
          dienstId: zTreffer.id,
          teilCode: teil,
          zeitMeta: zrSeg,
          inlineZeit: true,
          ...(seg.pauseMin !== null ? { pauseMin: seg.pauseMin } : {}),
          ...(pRes.abweichung ? { pausenAbweichung: true } : {}),
          grund: pRes.abweichung ? "dienstart_pausenabweichung" : "zeitbereich_exakt",
        };
      }
      return { art: "unbekannt", teilCode: teil, zeitMeta: zrSeg };
    }
    if (seg.kuerzel) {
      const cTreffer = lookupEindeutigOderMehrdeutig(dienstIndex, normText(seg.kuerzel));
      if (cTreffer.art === "mehrdeutig") return { art: "mehrdeutig", teilCode: seg.kuerzel, grund: "dienstart_mehrdeutig" };
      if (cTreffer.art === "eindeutig") {
        const refMeta = dienstMeta.get(cTreffer.id) || null;
        const zrSeg = (seg.beginn && seg.ende) ? parseSchichtZeitbereich(`${seg.beginn}-${seg.ende}`) : null;
        const effMeta = zrSeg || refMeta;
        const zeitAbweichung = Boolean(zrSeg && refMeta && (refMeta.beginn !== zrSeg.beginn || refMeta.ende !== zrSeg.ende));
        const pRes = pruefePauseMeta(effMeta, dienstPause.get(cTreffer.id), seg.pauseMin);
        if (pRes.widerspruch) return { art: "unbekannt", teilCode: teil, grund: "pause_widerspruch" };
        return {
          art: "eindeutig",
          dienstId: cTreffer.id,
          teilCode: seg.kuerzel,
          zeitMeta: effMeta,
          inlineZeit: Boolean(zrSeg),
          zeitAbweichung,
          ...(seg.pauseMin !== null ? { pauseMin: seg.pauseMin } : {}),
          ...(pRes.abweichung ? { pausenAbweichung: true } : {}),
          grund: zeitAbweichung ? "dienstart_zeitabweichung" : (pRes.abweichung ? "dienstart_pausenabweichung" : "dienstart_exakt"),
        };
      }
    }
  }
  const em = ZEIT_BEREICH_EINGEBETTET_MUSTER.exec(teil);
  if (em && em.index + em[0].length === teil.length) {
    const zeitText = em[1] || em[2];
    const zrTeil = parseSchichtZeitbereich(zeitText);
    const codeTeil = teil.slice(0, em.index).trim();
    if (zrTeil && codeTeil) {
      const cTreffer = lookupEindeutigOderMehrdeutig(dienstIndex, normText(codeTeil));
      if (cTreffer.art === "mehrdeutig") return { art: "mehrdeutig", teilCode: codeTeil, zeitMeta: zrTeil, grund: "dienstart_mehrdeutig" };
      if (cTreffer.art === "eindeutig") {
        const refMeta = dienstMeta.get(cTreffer.id) || null;
        const zeitAbweichung = Boolean(refMeta && (refMeta.beginn !== zrTeil.beginn || refMeta.ende !== zrTeil.ende));
        return {
          art: "eindeutig",
          dienstId: cTreffer.id,
          teilCode: codeTeil,
          zeitMeta: zrTeil,
          inlineZeit: true,
          zeitAbweichung,
          grund: zeitAbweichung ? "dienstart_zeitabweichung" : "dienstart_exakt",
        };
      }
    }
  }
  return { art: "unbekannt", teilCode: teil };
}

function teileMehrfachDienst(codeRoh, dienstIndex, zeitIndex, dienstMeta, dienstPause = new Map()) {
  const s = String(codeRoh ?? "").trim();
  if (!s || istAbwesenheitOderGesundheit(s)) return null;
  let feiertagsMarker = false;
  const ohneKlammer = s.replace(/\(\s*(?:ft|feiertag)\s*\)/gi, " ").replace(/\s+/g, " ").trim();
  if (ohneKlammer !== s) feiertagsMarker = true;
  if (!ohneKlammer) return null;
  const rohTeile = spalteMehrfachSchichten(ohneKlammer);
  if (rohTeile.length <= 1) {
    const einzel = loeseEinzelDienstTeil(ohneKlammer, dienstIndex, zeitIndex, dienstMeta, dienstPause);
    if (einzel.art === "mehrdeutig" && (feiertagsMarker || einzel.grund === "dienstart_mehrdeutig" || einzel.grund === "zeitbereich_mehrdeutig")) {
      return { fehler: "mehrdeutig", grund: einzel.grund, zeitMeta: einzel.zeitMeta || null };
    }
    if (einzel.art === "unbekannt" && einzel.grund) {
      return { fehler: "ungueltig", grund: einzel.grund };
    }
    if (einzel.art === "eindeutig" && (feiertagsMarker || einzel.zeitMeta || einzel.pauseMin !== undefined)) {
      return {
        teile: [{
          dienstId: einzel.dienstId,
          teilCode: einzel.teilCode,
          zeitMeta: einzel.zeitMeta || null,
          inlineZeit: einzel.inlineZeit === true,
          zeitAbweichung: einzel.zeitAbweichung === true,
          ...(einzel.pauseMin !== undefined && einzel.pauseMin !== null ? { pauseMin: einzel.pauseMin } : {}),
          ...(einzel.pausenAbweichung ? { pausenAbweichung: true } : {}),
          grund: einzel.grund,
          ...(feiertagsMarker ? { feiertagsMarker: true } : {}),
        }],
      };
    }
    return null;
  }
  if (rohTeile.length > 4 || rohTeile.some((t) => !t)) return null;
  const shiftTeile = [];
  for (const t of rohTeile) {
    if (FEIERTAG_MARKER.has(normText(t))) feiertagsMarker = true;
    else shiftTeile.push(t);
  }
  if (shiftTeile.length === 0) return null;
  const out = [];
  for (const t of shiftTeile) {
    const res = loeseEinzelDienstTeil(t, dienstIndex, zeitIndex, dienstMeta, dienstPause);
    if (res.art === "mehrdeutig") return { fehler: "mehrdeutig", grund: res.grund, zeitMeta: res.zeitMeta || null };
    if (res.art === "unbekannt" && res.grund) return { fehler: "ungueltig", grund: res.grund };
    if (res.art !== "eindeutig") return null;
    out.push({
      dienstId: res.dienstId,
      teilCode: res.teilCode,
      zeitMeta: res.zeitMeta || null,
      inlineZeit: res.inlineZeit === true,
      zeitAbweichung: res.zeitAbweichung === true,
      ...(res.pauseMin !== undefined && res.pauseMin !== null ? { pauseMin: res.pauseMin } : {}),
      ...(res.pausenAbweichung ? { pausenAbweichung: true } : {}),
      grund: res.grund,
      ...(feiertagsMarker ? { feiertagsMarker: true } : {}),
    });
  }
  return { teile: out };
}

const SUMMENZEILE_PERSON_RE = /^(?:summe|gesamt(?:stunden|besetzung|zeit)?|total|zwischensumme|kontrollsumme|übertrag|uebertrag|besetzung)$/i;
const KLAMMER_TAG_PAAR_MUSTER = /\(([^()]*)\)|\[([^[\]]*)\]/g;
function bereinigePersonenName(roh) {
  let s = String(roh ?? "").trim();
  if (!s) return "";
  let hatteEntfernung = false;
  for (let pass = 0; pass < 4; pass += 1) {
    const neu = s.replace(KLAMMER_TAG_PAAR_MUSTER, (gesamt, runde, eckig) => {
      const oeffn = gesamt[0];
      const schliess = gesamt[gesamt.length - 1];
      const innen = runde ?? eckig;
      if (!innen.trim()) return hatteEntfernung ? " " : gesamt;
      const teile = innen.split(/[,;/+|&]+/).map((t) => t.trim()).filter(Boolean);
      const behalten = [];
      let entfernt = false;
      for (const teil of teile) {
        if (istAbwesenheitOderGesundheit(teil)) { entfernt = true; continue; }
        const res = erkenneQualifikationsMarker(teil);
        if (res.marker.length || res.abwesenheitOderSchutzEntfernt) { entfernt = true; continue; }
        behalten.push(teil);
      }
      if (!entfernt) return gesamt;
      hatteEntfernung = true;
      return behalten.length ? `${oeffn}${behalten.join(", ")}${schliess}` : " ";
    }).replace(/[ \t]+/g, " ").trim();
    if (neu === s) break;
    s = neu;
  }
  return s;
}

function zerlegeDatumsKopf(kopf) {
  const k = String(kopf ?? "").normalize("NFC").trim();
  if (!k || k.length > 64) return null;
  let wt = null;
  let kern = k;
  const pm = WOCHENTAG_PRAEFIX_MUSTER.exec(k);
  const sm = !pm ? WOCHENTAG_SUFFIX_MUSTER.exec(k) : null;
  if (pm) {
    wt = WOCHENTAG_MAP[pm[1].toLowerCase()];
    kern = pm[2].trim();
  } else if (sm) {
    const wtToken = (sm[2] || sm[3] || sm[4] || "").toLowerCase();
    wt = Object.hasOwn(WOCHENTAG_MAP, wtToken) ? WOCHENTAG_MAP[wtToken] : null;
    kern = sm[1].trim();
  }
  if (TAG_ISO_MUSTER.test(kern)) {
    return { kind: "iso", iso: kern, wt };
  }
  const de = TAG_DE_MUSTER.exec(kern);
  if (de) {
    const d = Number(de[1]);
    const m = Number(de[2]);
    if (de[3]) {
      const jahr = de[3].length === 2 ? `20${de[3]}` : de[3];
      return { kind: "de_full", iso: `${jahr}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, wt };
    }
    return { kind: "de_short", d, m, wt };
  }
  const deMonat = datumAusZelle(kern);
  if (deMonat && deMonat.wert) {
    return { kind: "de_full", iso: deMonat.wert, wt };
  }
  const ohneJahr = tagMonatOhneJahrLesen(kern);
  if (ohneJahr) {
    return { kind: "de_short", d: ohneJahr.tag, m: ohneJahr.monat, wt };
  }
  const nur = TAG_NUR_MUSTER.exec(kern);
  if (nur) {
    const d = Number(nur[1]);
    if (d >= 1 && d <= 31) return { kind: "day", d, mitPunkt: Boolean(nur[2]), wt };
  }
  return null;
}

function validiereIsoMitWochentag(iso, wt) {
  if (!echterTag(iso)) return { iso: null, grund: "datum_ungueltig" };
  if (wt !== null && isoWochentagUtc(iso) !== wt) return { iso: null, grund: "wochentag_konflikt" };
  return { iso, grund: "datum_gueltig" };
}

function istDatumsKopfToken(kopf, erlaubeTagNr) {
  const p = zerlegeDatumsKopf(kopf);
  if (!p) return false;
  if (p.kind === "iso" || p.kind === "de_full") return echterTag(p.iso);
  if (p.kind === "de_short") return p.m >= 1 && p.m <= 12 && p.d >= 1 && p.d <= 31;
  return Boolean(erlaubeTagNr && p.kind === "day" && !p.mitPunkt);
}

function pruefeLaufAufsteigend(run, von, bis, startBei, endeBei, maxLaenge, striktKonsekutiv) {
  if (von >= bis) return false;
  if (maxLaenge !== null && (bis - von) > maxLaenge) return false;
  if (startBei !== null && run[von].parsed.d !== startBei) return false;
  if (endeBei !== null && run[bis - 1].parsed.d !== endeBei) return false;
  for (let i = von + 1; i < bis; i += 1) {
    const prevD = run[i - 1].parsed.d;
    const curD = run[i].parsed.d;
    if (striktKonsekutiv ? curD !== prevD + 1 : curD <= prevD) return false;
  }
  return true;
}

function wochentagePassen(run, segmente) {
  for (const seg of segmente) {
    for (let i = seg.von; i < seg.bis; i += 1) {
      const { parsed } = run[i];
      const iso = `${seg.monat}-${String(parsed.d).padStart(2, "0")}`;
      if (!echterTag(iso)) return false;
      if (parsed.wt !== null && isoWochentagUtc(iso) !== parsed.wt) return false;
    }
  }
  return true;
}

function loeseDatumsfolgeAuf(koepfe, monat) {
  const liste = Array.isArray(koepfe) ? koepfe : [];
  const mm = MONAT_MUSTER.exec(String(monat ?? ""));
  const ergebnisse = liste.map((roh) => ({
    roh,
    parsed: zerlegeDatumsKopf(roh),
    iso: null,
    grund: "datum_ungueltig",
    monatUeberlapp: null,
  }));

  // 1) ISO- und vollständige DE-Daten sofort auflösen & Wochentag prüfen.
  for (const e of ergebnisse) {
    if (!e.parsed) continue;
    if (e.parsed.kind === "iso" || e.parsed.kind === "de_full") {
      const val = validiereIsoMitWochentag(e.parsed.iso, e.parsed.wt);
      e.iso = val.iso;
      e.grund = val.grund;
    }
  }

  // 2) DD.MM. ohne Jahr — inklusive Jahreswechsel Dez <-> Jan bei Überlappungsspalten.
  if (mm) {
    const basisJahr = Number(mm[1]);
    const basisMonat = Number(mm[2]);
    const kurzEintraege = ergebnisse.filter((e) => e.parsed && e.parsed.kind === "de_short");
    if (kurzEintraege.length > 0) {
      const monateSet = new Set(kurzEintraege.map((e) => e.parsed.m));
      const hatDezJanPaar = monateSet.size === 2 && monateSet.has(12) && monateSet.has(1);
      let dezJanWrapOk = false;
      let dezJanKonflikt = false;
      if (hatDezJanPaar && (basisMonat === 12 || basisMonat === 1)) {
        let wraps = 0;
        for (let i = 1; i < kurzEintraege.length; i += 1) {
          const pm = kurzEintraege[i - 1].parsed.m;
          const cm = kurzEintraege[i].parsed.m;
          if (pm === 12 && cm === 1) wraps += 1;
          else if (pm === 1 && cm === 12) dezJanKonflikt = true;
        }
        dezJanWrapOk = !dezJanKonflikt && wraps === 1;
      } else {
        for (let i = 1; i < kurzEintraege.length; i += 1) {
          if (kurzEintraege[i].parsed.m < kurzEintraege[i - 1].parsed.m) {
            dezJanKonflikt = true;
            break;
          }
        }
      }
      for (const e of kurzEintraege) {
        if (dezJanKonflikt) {
          e.iso = null;
          e.grund = "jahr_mehrdeutig";
          continue;
        }
        let jahr = basisJahr;
        let ueberlapp = null;
        if (dezJanWrapOk) {
          if (basisMonat === 12 && e.parsed.m === 1) { jahr = basisJahr + 1; ueberlapp = "folgemonat"; }
          else if (basisMonat === 1 && e.parsed.m === 12) { jahr = basisJahr - 1; ueberlapp = "vormonat"; }
        }
        const kandidat = `${jahr}-${String(e.parsed.m).padStart(2, "0")}-${String(e.parsed.d).padStart(2, "0")}`;
        const val = validiereIsoMitWochentag(kandidat, e.parsed.wt);
        e.iso = val.iso;
        e.grund = val.grund;
        if (val.iso && ueberlapp) e.monatUeberlapp = ueberlapp;
      }
    }

    // 3) Zusammenhängende Läufe nackter Tagesnummern (inkl. 28/29/30/31 & Überlappungsspalten).
    const cur = { y: basisJahr, m: basisMonat, text: `${basisJahr}-${String(basisMonat).padStart(2, "0")}`, tage: tageImMonat(basisJahr, basisMonat) };
    const prev = nachbarMonat(cur.text, -1);
    const next = nachbarMonat(cur.text, 1);
    let idx = 0;
    while (idx < ergebnisse.length) {
      if (!ergebnisse[idx].parsed || ergebnisse[idx].parsed.kind !== "day") {
        idx += 1;
        continue;
      }
      const start = idx;
      while (idx < ergebnisse.length && ergebnisse[idx].parsed && ergebnisse[idx].parsed.kind === "day") {
        idx += 1;
      }
      const run = ergebnisse.slice(start, idx);
      if (run.length === 1 && run[0].parsed.mitPunkt) {
        run[0].iso = null;
        run[0].grund = "datum_ungueltig";
        continue;
      }
      const wraps = [];
      for (let i = 1; i < run.length; i += 1) {
        if (run[i].parsed.d <= run[i - 1].parsed.d) wraps.push(i);
      }
      const wendeSegmenteAn = (segmente) => {
        for (const seg of segmente) {
          for (let i = seg.von; i < seg.bis; i += 1) {
            const e = run[i];
            const kandidat = `${seg.monat}-${String(e.parsed.d).padStart(2, "0")}`;
            const val = validiereIsoMitWochentag(kandidat, e.parsed.wt);
            e.iso = val.iso;
            e.grund = val.grund;
            if (val.iso && seg.ueberlapp) e.monatUeberlapp = seg.ueberlapp;
          }
        }
      };
      if (wraps.length === 2 && prev && next) {
        const [r1, r2] = wraps;
        const doppeltOk = run[0].parsed.d > 1
          && pruefeLaufAufsteigend(run, 0, r1, null, prev.tage, MAX_UEBERLAPP_TAGE, true)
          && pruefeLaufAufsteigend(run, r1, r2, 1, cur.tage, null, false)
          && pruefeLaufAufsteigend(run, r2, run.length, 1, null, MAX_UEBERLAPP_TAGE, true);
        if (doppeltOk) {
          wendeSegmenteAn([
            { von: 0, bis: r1, monat: prev.text, ueberlapp: "vormonat" },
            { von: r1, bis: r2, monat: cur.text, ueberlapp: null },
            { von: r2, bis: run.length, monat: next.text, ueberlapp: "folgemonat" },
          ]);
          continue;
        }
      } else if (wraps.length === 1 && prev && next) {
        const r = wraps[0];
        const prevSeg = [
          { von: 0, bis: r, monat: prev.text, ueberlapp: "vormonat" },
          { von: r, bis: run.length, monat: cur.text, ueberlapp: null },
        ];
        const nextSeg = [
          { von: 0, bis: r, monat: cur.text, ueberlapp: null },
          { von: r, bis: run.length, monat: next.text, ueberlapp: "folgemonat" },
        ];
        let prevOk = run[0].parsed.d > 1
          && pruefeLaufAufsteigend(run, 0, r, null, prev.tage, MAX_UEBERLAPP_TAGE, true)
          && pruefeLaufAufsteigend(run, r, run.length, 1, null, null, false)
          && run.slice(r).every((x) => x.parsed.d <= cur.tage);
        let nextOk = pruefeLaufAufsteigend(run, 0, r, null, cur.tage, null, false)
          && run.slice(0, r).every((x) => x.parsed.d <= cur.tage)
          && pruefeLaufAufsteigend(run, r, run.length, 1, null, MAX_UEBERLAPP_TAGE, true);
        if (prevOk && nextOk) {
          const hatWt = run.some((x) => x.parsed.wt !== null);
          if (hatWt) {
            const pWt = wochentagePassen(run, prevSeg);
            const nWt = wochentagePassen(run, nextSeg);
            if (pWt && !nWt) nextOk = false;
            else if (nWt && !pWt) prevOk = false;
          } else if ((run.length - r) >= 15) {
            nextOk = false;
          }
        }
        if (prevOk && !nextOk) {
          wendeSegmenteAn(prevSeg);
          continue;
        }
        if (nextOk && !prevOk) {
          wendeSegmenteAn(nextSeg);
          continue;
        }
        if (prevOk && nextOk) {
          for (const e of run) {
            e.iso = null;
            e.grund = "ueberlapp_mehrdeutig";
          }
          continue;
        }
      }
      wendeSegmenteAn([{ von: 0, bis: run.length, monat: cur.text, ueberlapp: null }]);
    }
  }
  return ergebnisse;
}

function spaltenDatumAufloesen(kopf, monat) {
  const parsed = zerlegeDatumsKopf(kopf);
  if (!parsed) return null;
  if (parsed.kind === "iso" || parsed.kind === "de_full") {
    return validiereIsoMitWochentag(parsed.iso, parsed.wt).iso;
  }
  const mm = MONAT_MUSTER.exec(String(monat ?? ""));
  if (!mm) return null;
  if (parsed.kind === "de_short") {
    const iso = `${mm[1]}-${String(parsed.m).padStart(2, "0")}-${String(parsed.d).padStart(2, "0")}`;
    return validiereIsoMitWochentag(iso, parsed.wt).iso;
  }
  if (parsed.kind === "day" && !parsed.mitPunkt) {
    const iso = `${mm[1]}-${mm[2]}-${String(parsed.d).padStart(2, "0")}`;
    return validiereIsoMitWochentag(iso, parsed.wt).iso;
  }
  return null;
}

function entwurfHashBerechnen(nutzlast) {
  const basis = {
    monat: nutzlast.monat ?? null,
    zuordnungen: nutzlast.zuordnungen,
    unbekanntePersonen: nutzlast.unbekanntePersonen,
    mehrdeutigePersonen: nutzlast.mehrdeutigePersonen,
    unbekannteDienste: nutzlast.unbekannteDienste,
    ungueltigeDaten: nutzlast.ungueltigeDaten,
  };
  if (Array.isArray(nutzlast.mehrdeutigeDienste) && nutzlast.mehrdeutigeDienste.length > 0) {
    basis.mehrdeutigeDienste = nutzlast.mehrdeutigeDienste;
  }
  if (Array.isArray(nutzlast.doppelteDaten) && nutzlast.doppelteDaten.length > 0) {
    basis.doppelteDaten = nutzlast.doppelteDaten;
  }
  return sha256Hex(JSON.stringify(basis));
}

/**
 * Ordnet eine erkannte Tabelle einem Betrieb (`personen`, `dienstarten`) als
 * Korrekturvorschau zu — ohne Daten zu schreiben und ohne mehrdeutige Treffer zu raten.
 * @param {ReturnType<typeof erkenneTabellenStruktur>} tabelle
/** Deterministischer, inhaltsfreier Schlüssel für manuelle Personenzuordnungen (ohne Klarnamen). */
export function personUeberschreibSchluessel(rohText) {
  const n = normText(rohText);
  return n ? `up:${createHash("sha256").update(n).digest("hex").slice(0, 12)}` : "";
}

/**
 * Erstellt aus einer erkannten Tabelle einen Zuordnungsentwurf (rein lokal, ohne Mutationen).
 * @param {{ kopfzeile: string[], zeilen: string[][] }} tabelle
 * @param {any} mandant
 * @param {{ monat?: string | null, konfidenzSchwelle?: number, personUeberschreibungen?: Record<string, string> | Map<string, string> | null, sammleOffenePersonen?: boolean }} [opt]
 */
export function zuordnenDienstplanEntwurf(tabelle, mandant, opt = {}) {
  const o = istObjekt(opt) ? opt : {};
  const monat = typeof o.monat === "string" && MONAT_MUSTER.test(o.monat) ? o.monat : null;
  const schwelle = Number.isFinite(o.konfidenzSchwelle) && o.konfidenzSchwelle >= 0 && o.konfidenzSchwelle <= 100
    ? o.konfidenzSchwelle
    : 70;
  const personen = Array.isArray(mandant && mandant.personen) ? mandant.personen.filter(istObjekt) : [];
  const personenById = new Map(personen.filter((p) => p.id !== undefined && p.id !== null).map((p) => [String(p.id), p]));
  const sammleOffenePersonen = o.sammleOffenePersonen === true;
  const personUeberschreibungen = o.personUeberschreibungen && typeof o.personUeberschreibungen === "object"
    ? o.personUeberschreibungen
    : null;
  const lesePersonUeberschreibung = (schluessel) => {
    if (!personUeberschreibungen || !schluessel) return undefined;
    if (personUeberschreibungen instanceof Map) return personUeberschreibungen.get(schluessel);
    return Object.hasOwn(personUeberschreibungen, schluessel) ? personUeberschreibungen[schluessel] : undefined;
  };
  const offenePersonen = [];
  const uebersprungenePersonen = [];
  const dienstarten = Array.isArray(mandant && mandant.dienstarten) ? mandant.dienstarten.filter(istObjekt) : [];

  /** @type {Map<string, Set<string>>} */
  const personalnummerIndex = new Map();
  /** @type {string[]} */
  const bekanntePersonalnummern = [];
  /** @type {Map<string, Set<string>>} */
  const personenIndex = new Map();
  /** @type {Map<string, Set<string>>} */
  const personenVariantenIndex = new Map();
  const registriereInIndex = (index, schluessel, id) => {
    const k = normText(schluessel);
    if (!k) return;
    let s = index.get(k);
    if (!s) { s = new Set(); index.set(k, s); }
    s.add(String(id));
  };
  const registrierePersonVariante = (schluessel, id) => {
    const k = normPersonVariante(schluessel);
    if (!k) return;
    let s = personenVariantenIndex.get(k);
    if (!s) { s = new Set(); personenVariantenIndex.set(k, s); }
    s.add(String(id));
  };
  for (const p of personen) {
    if (p.id === undefined || p.id === null) continue;
    const id = String(p.id);
    if (p.personalnummer !== undefined && p.personalnummer !== null) {
      registriereInIndex(personalnummerIndex, p.personalnummer, id);
      const pnrText = String(p.personalnummer).trim();
      if (pnrText) bekanntePersonalnummern.push(pnrText);
    }
    registriereInIndex(personenIndex, id, id);
    if (p.vorname || p.nachname) {
      const vnNn = `${p.vorname || ""} ${p.nachname || ""}`;
      const nnKommaVn = `${p.nachname || ""}, ${p.vorname || ""}`;
      const nnVn = `${p.nachname || ""} ${p.vorname || ""}`;
      registriereInIndex(personenIndex, vnNn, id);
      registriereInIndex(personenIndex, nnKommaVn, id);
      registriereInIndex(personenIndex, nnVn, id);
      registrierePersonVariante(vnNn, id);
      registrierePersonVariante(nnKommaVn, id);
      registrierePersonVariante(nnVn, id);
    }
    for (const kurzWert of [p.kuerzel, p.kurz, p.kurzzeichen]) {
      if (typeof kurzWert !== "string") continue;
      const kz = kurzWert.trim();
      if (!kz || SUMMENZEILE_PERSON_RE.test(kz) || DIENSTFREI_MARKER.has(normText(kz)) || istAbwesenheitOderGesundheit(kz)) continue;
      registriereInIndex(personenIndex, kz, id);
    }
  }

  /** @type {Map<string, Set<string>>} */
  const dienstIndex = new Map();
  /** @type {Map<string, Set<string>>} */
  const zeitIndex = new Map();
  /** @type {Map<string, ReturnType<typeof berechneSchichtZeitMeta>>} */
  const dienstMeta = new Map();
  /** @type {Map<string, number>} */
  const dienstPause = new Map();
  /** @type {string[]} */
  const bekannteDienstKuerzel = [];
  for (const da of dienstarten) {
    if (da.id === undefined || da.id === null) continue;
    const id = String(da.id);
    if (Number.isFinite(da.pause)) dienstPause.set(id, da.pause);
    for (const alias of [id, da.kurz, da.name]) {
      registriereInIndex(dienstIndex, alias, id);
      const aText = String(alias ?? "").trim();
      if (aText && aText.length <= 6 && !bekannteDienstKuerzel.includes(aText)) {
        bekannteDienstKuerzel.push(aText);
      }
    }
    const zMeta = berechneSchichtZeitMeta(da.start, da.ende);
    if (zMeta) {
      dienstMeta.set(id, zMeta);
      registriereInIndex(zeitIndex, `${zMeta.beginn}-${zMeta.ende}`, id);
    }
  }

  const kopfzeile = Array.isArray(tabelle && tabelle.kopfzeile) ? tabelle.kopfzeile : [];
  const zeilen = Array.isArray(tabelle && tabelle.zeilen) ? tabelle.zeilen : [];
  const konfZeilen = Array.isArray(tabelle && tabelle.zellenKonfidenz) ? tabelle.zellenKonfidenz : [];
  const kopfMeta = Array.isArray(tabelle && tabelle.kopfMeta) ? tabelle.kopfMeta : [];
  const zellenMeta = Array.isArray(tabelle && tabelle.zellenMeta) ? tabelle.zellenMeta : [];
  const quellFormat = typeof (tabelle && tabelle.format) === "string" ? tabelle.format : "text";

  const spaltenDaten = [];
  const ungueltigeDaten = [];
  const doppelteDaten = [];
  const quellreferenzen = [];
  let quellreferenzenGekuerzt = false;
  const zellenStatusZaehler = {
    leer: 0,
    dienstfrei: 0,
    abwesenheit: 0,
    nicht_sichtbar: 0,
    nicht_lesbar: 0,
    zugeordnet: 0,
    unbekannter_code: 0,
  };
  const merkeRef = (ref) => {
    if (quellreferenzen.length < MAX_QUELLREFERENZEN) quellreferenzen.push(ref);
    else quellreferenzenGekuerzt = true;
  };
  const zuordnungen = [];
  const unbekanntePersonen = [];
  const mehrdeutigePersonen = [];
  const unbekannteDienste = [];
  const mehrdeutigeDienste = [];
  const verwechslungsHinweise = [];
  let verwechslungsHinweiseGekuerzt = false;
  const merkeVerwechslung = (befund, ort) => {
    if (!befund) return false;
    if (verwechslungsHinweise.length < MAX_VERWECHSLUNGEN) {
      verwechslungsHinweise.push({
        ...befund,
        seite: ort && Number.isInteger(ort.seite) ? ort.seite : null,
        zeile: ort && Number.isInteger(ort.zeile) ? ort.zeile : null,
        spalte: ort && Number.isInteger(ort.spalte) ? ort.spalte : null,
        bbox: ort && Array.isArray(ort.bbox) ? ort.bbox : null,
        koordinatenRaum: "original",
      });
    } else {
      verwechslungsHinweiseGekuerzt = true;
    }
    return true;
  };

  let pnrSpalte = -1;
  let nameSpalte = -1;
  let vornameSpalte = -1;
  let nachnameSpalte = -1;
  let datumKopfSpalte = -1;
  let schichtKopfSpalte = -1;
  let beginnKopfSpalte = -1;
  let endeKopfSpalte = -1;
  let pauseKopfSpalte = -1;
  let wochentagKopfSpalte = -1;
  let ersteDatumSpalte = -1;
  for (let c = 0; c < kopfzeile.length; c += 1) {
    const kn = normText(kopfzeile[c]);
    if (pnrSpalte < 0 && PNR_KOPF_SET.has(kn)) pnrSpalte = c;
    if (nameSpalte < 0 && NAME_KOPF_SET.has(kn)) nameSpalte = c;
    if (vornameSpalte < 0 && VORNAME_KOPF_SET.has(kn)) vornameSpalte = c;
    if (nachnameSpalte < 0 && NACHNAME_KOPF_SET.has(kn)) nachnameSpalte = c;
    if (datumKopfSpalte < 0 && DATUM_KOPF_SET.has(kn)) datumKopfSpalte = c;
    if (schichtKopfSpalte < 0 && SCHICHT_KOPF_SET.has(kn)) schichtKopfSpalte = c;
    if (beginnKopfSpalte < 0 && BEGINN_KOPF_SET.has(kn)) beginnKopfSpalte = c;
    if (endeKopfSpalte < 0 && ENDE_KOPF_SET.has(kn)) endeKopfSpalte = c;
    if (pauseKopfSpalte < 0 && PAUSE_KOPF_SET.has(kn)) pauseKopfSpalte = c;
    if (wochentagKopfSpalte < 0 && WOCHENTAG_KOPF_SET.has(kn)) wochentagKopfSpalte = c;
    if (ersteDatumSpalte < 0 && (spaltenDatumAufloesen(kopfzeile[c], monat) || istDatumsKopfToken(kopfzeile[c], Boolean(monat)))) {
      ersteDatumSpalte = c;
    }
  }
  const personAusHeader = pnrSpalte >= 0 || nameSpalte >= 0 || vornameSpalte >= 0 || nachnameSpalte >= 0;
  const nutzePnrSpalte = pnrSpalte;
  const nutzeNameSpalte = nameSpalte >= 0 ? nameSpalte : (!personAusHeader ? 0 : -1);
  const primaerPersonSpalte = nutzePnrSpalte >= 0
    ? nutzePnrSpalte
    : (nutzeNameSpalte >= 0 ? nutzeNameSpalte : (nachnameSpalte >= 0 ? nachnameSpalte : vornameSpalte));
  const istPersonSpalte = (c) => c === nutzePnrSpalte || c === nutzeNameSpalte || c === vornameSpalte || c === nachnameSpalte;

  const loeseZeilenPersonAuf = (zeile, r, metaReihe) => {
    const pnrRoh = nutzePnrSpalte >= 0 ? String(zeile[nutzePnrSpalte] ?? "").trim() : "";
    const vollNameRoh = nutzeNameSpalte >= 0 ? bereinigePersonenName(zeile[nutzeNameSpalte]) : "";
    const vnRoh = vornameSpalte >= 0 ? bereinigePersonenName(zeile[vornameSpalte]) : "";
    const nnRoh = nachnameSpalte >= 0 ? bereinigePersonenName(zeile[nachnameSpalte]) : "";
    const kombiNameRoh = vollNameRoh || (vnRoh && nnRoh ? `${vnRoh} ${nnRoh}` : (nnRoh || vnRoh));
    const pRoh = pnrRoh || kombiNameRoh;
    const pm0 = primaerPersonSpalte >= 0 && istObjekt(metaReihe[primaerPersonSpalte]) ? metaReihe[primaerPersonSpalte] : null;
    if (!pRoh) {
      merkeRef({
        format: quellFormat,
        ...(pm0 && Number.isInteger(pm0.seite) ? { seite: pm0.seite } : {}),
        zeile: r + 2,
        spalte: Math.max(0, primaerPersonSpalte) + 1,
        bbox: pm0 && Array.isArray(pm0.bbox) ? pm0.bbox : null,
        erkannteRolle: "person",
        zuordnungsgrund: "leere_zelle",
        status: ZELLEN_STATUS.LEER,
      });
      return null;
    }
    let treffer = null;
    let viaPersonalnummer = false;
    let viaVariante = false;
    if (pnrRoh) {
      const pnrTreffer = personalnummerIndex.get(normText(pnrRoh));
      if (pnrTreffer && pnrTreffer.size > 0) {
        treffer = pnrTreffer;
        viaPersonalnummer = true;
      } else if (!personAusHeader || (nameSpalte < 0 && vornameSpalte < 0 && nachnameSpalte < 0)) {
        treffer = personenIndex.get(normText(pnrRoh)) || null;
      }
    } else {
      const pNorm = normText(kombiNameRoh);
      const pnrTreffer = personalnummerIndex.get(pNorm);
      if (pnrTreffer && pnrTreffer.size > 0) {
        treffer = pnrTreffer;
        viaPersonalnummer = true;
      } else {
        const exaktTreffer = personenIndex.get(pNorm);
        if (exaktTreffer && exaktTreffer.size > 0) {
          treffer = exaktTreffer;
        } else {
          const varTreffer = personenVariantenIndex.get(normPersonVariante(kombiNameRoh));
          if (varTreffer && varTreffer.size > 0) {
            treffer = varTreffer;
            viaVariante = true;
          }
        }
      }
    }
    const pSchluessel = personUeberschreibSchluessel(pRoh);
    const manuelleZuordnung = (!treffer || treffer.size !== 1) ? lesePersonUeberschreibung(pSchluessel) : undefined;
    if (manuelleZuordnung === "ueberspringen") {
      if (sammleOffenePersonen) {
        uebersprungenePersonen.push({
          schluessel: pSchluessel,
          zeile: r + 2,
          spalte: Math.max(0, primaerPersonSpalte) + 1,
          seite: pm0 && Number.isInteger(pm0.seite) ? pm0.seite : null,
        });
      }
      merkeRef({
        format: quellFormat,
        ...(pm0 && Number.isInteger(pm0.seite) ? { seite: pm0.seite } : {}),
        zeile: r + 2,
        spalte: Math.max(0, primaerPersonSpalte) + 1,
        bbox: pm0 && Array.isArray(pm0.bbox) ? pm0.bbox : null,
        erkannteRolle: "person",
        zuordnungsgrund: "person_uebersprungen",
        status: ZELLEN_STATUS.LEER,
      });
      return null;
    }
    if (typeof manuelleZuordnung === "string" && personenById.has(manuelleZuordnung) && personenById.get(manuelleZuordnung).anonym !== true) {
      merkeRef({
        format: quellFormat,
        ...(pm0 && Number.isInteger(pm0.seite) ? { seite: pm0.seite } : {}),
        zeile: r + 2,
        spalte: Math.max(0, primaerPersonSpalte) + 1,
        bbox: pm0 && Array.isArray(pm0.bbox) ? pm0.bbox : null,
        erkannteRolle: "person",
        zuordnungsgrund: "person_manuell_zugeordnet",
        status: ZELLEN_STATUS.ZUGEORDNET,
      });
      return { personId: manuelleZuordnung, viaPersonalnummer: false, viaVariante: false, pRoh };
    }
    if (!treffer || treffer.size === 0) {
      if (!pnrRoh && SUMMENZEILE_PERSON_RE.test(kombiNameRoh)) {
        merkeRef({
          format: quellFormat,
          ...(pm0 && Number.isInteger(pm0.seite) ? { seite: pm0.seite } : {}),
          zeile: r + 2,
          spalte: Math.max(0, primaerPersonSpalte) + 1,
          bbox: pm0 && Array.isArray(pm0.bbox) ? pm0.bbox : null,
          erkannteRolle: "summenzeile",
          zuordnungsgrund: "summenzeile",
          status: ZELLEN_STATUS.LEER,
        });
        return null;
      }
      unbekanntePersonen.push(pRoh);
      if (sammleOffenePersonen) {
        offenePersonen.push({
          schluessel: pSchluessel,
          art: "unbekannt",
          zeile: r + 2,
          spalte: Math.max(0, primaerPersonSpalte) + 1,
          seite: pm0 && Number.isInteger(pm0.seite) ? pm0.seite : null,
          kandidatenIds: [],
        });
      }
      if (pnrRoh || nutzePnrSpalte >= 0 || PNR_KERN_MUSTER.test(pRoh)) {
        merkeVerwechslung(
          erkenneOcrVerwechslungen(pRoh, { kontext: "personalnummer", bekannteWerte: bekanntePersonalnummern, exaktBekannt: false }),
          { seite: pm0 && Number.isInteger(pm0.seite) ? pm0.seite : null, zeile: r + 2, spalte: Math.max(0, primaerPersonSpalte) + 1, bbox: pm0 && Array.isArray(pm0.bbox) ? pm0.bbox : null },
        );
      }
      merkeRef({
        format: quellFormat,
        ...(pm0 && Number.isInteger(pm0.seite) ? { seite: pm0.seite } : {}),
        zeile: r + 2,
        spalte: Math.max(0, primaerPersonSpalte) + 1,
        bbox: pm0 && Array.isArray(pm0.bbox) ? pm0.bbox : null,
        erkannteRolle: "person",
        zuordnungsgrund: "person_unbekannt",
        status: ZELLEN_STATUS.UNBEKANNTER_CODE,
      });
      return null;
    }
    if (treffer.size > 1) {
      mehrdeutigePersonen.push(pRoh);
      if (sammleOffenePersonen) {
        offenePersonen.push({
          schluessel: pSchluessel,
          art: "mehrdeutig",
          zeile: r + 2,
          spalte: Math.max(0, primaerPersonSpalte) + 1,
          seite: pm0 && Number.isInteger(pm0.seite) ? pm0.seite : null,
          kandidatenIds: [...treffer].sort(),
        });
      }
      merkeRef({
        format: quellFormat,
        ...(pm0 && Number.isInteger(pm0.seite) ? { seite: pm0.seite } : {}),
        zeile: r + 2,
        spalte: Math.max(0, primaerPersonSpalte) + 1,
        bbox: pm0 && Array.isArray(pm0.bbox) ? pm0.bbox : null,
        erkannteRolle: "person",
        zuordnungsgrund: "person_mehrdeutig",
        status: ZELLEN_STATUS.UNBEKANNTER_CODE,
      });
      return null;
    }
    const personId = [...treffer][0];
    if (viaPersonalnummer) {
      merkeVerwechslung(
        erkenneOcrVerwechslungen(pRoh, { kontext: "personalnummer", bekannteWerte: bekanntePersonalnummern, exaktBekannt: true }),
        { seite: pm0 && Number.isInteger(pm0.seite) ? pm0.seite : null, zeile: r + 2, spalte: Math.max(0, primaerPersonSpalte) + 1, bbox: pm0 && Array.isArray(pm0.bbox) ? pm0.bbox : null },
      );
    }
    merkeRef({
      format: quellFormat,
      ...(pm0 && Number.isInteger(pm0.seite) ? { seite: pm0.seite } : {}),
      zeile: r + 2,
      spalte: Math.max(0, primaerPersonSpalte) + 1,
      bbox: pm0 && Array.isArray(pm0.bbox) ? pm0.bbox : null,
      erkannteRolle: "person",
      zuordnungsgrund: viaPersonalnummer ? "personalnummer_eindeutig" : (viaVariante ? "person_schreibvariante" : "person_eindeutig"),
      status: ZELLEN_STATUS.ZUGEORDNET,
    });
    return { personId, viaPersonalnummer, viaVariante, pRoh };
  };

  const verarbeiteDienstZelle = ({
    personId,
    datum,
    codeRoh,
    konf,
    rIdx,
    cIdx,
    zm,
    zelleNr,
    datumDoppelt = false,
    spaltenZeitMeta = null,
    spaltenPause = null,
    personSchreibvariante = false,
  }) => {
    const nichtSichtbar = Boolean(zm && zm.nichtSichtbar === true);
    const randUnlesbar = Boolean(zm && zm.randUnlesbar === true);
    const bbox = zm && Array.isArray(zm.bbox) ? zm.bbox : null;
    const seite = zm && Number.isInteger(zm.seite) ? zm.seite : null;
    const codeNorm = normText(codeRoh);
    const istStatusOderAbw = Boolean(
      !codeRoh
      || nichtSichtbar
      || randUnlesbar
      || NICHT_SICHTBAR_MARKER.has(codeNorm)
      || NICHT_LESBAR_MARKER.has(codeNorm)
      || DIENSTFREI_MARKER.has(codeNorm)
      || istAbwesenheitOderGesundheit(codeRoh),
    );
    const kombiniereSpaltenMeta = (dienstId, basisMeta, hatInlineZeit, inlinePause, inlineZeitAbw, inlinePauseAbw) => {
      if (spaltenZeitMeta && hatInlineZeit && basisMeta
        && (basisMeta.beginn !== spaltenZeitMeta.beginn || basisMeta.ende !== spaltenZeitMeta.ende)) {
        return { widerspruch: true };
      }
      if (spaltenPause !== null && inlinePause !== null && inlinePause !== undefined && inlinePause !== spaltenPause) {
        return { widerspruch: true };
      }
      const refMeta = dienstMeta.get(dienstId) || null;
      const effMeta = spaltenZeitMeta || basisMeta || refMeta;
      const zeitAbw = Boolean(
        inlineZeitAbw
        || (spaltenZeitMeta && refMeta && (refMeta.beginn !== spaltenZeitMeta.beginn || refMeta.ende !== spaltenZeitMeta.ende)),
      );
      const effPause = (inlinePause !== null && inlinePause !== undefined) ? inlinePause : spaltenPause;
      const pCheck = pruefePauseMeta(effMeta, dienstPause.get(dienstId), effPause);
      if (pCheck.widerspruch) return { widerspruch: true };
      const pauseAbw = Boolean(inlinePauseAbw || pCheck.abweichung);
      return { ok: true, effMeta, zeitAbw, effPause, pauseAbw };
    };
    const direktTreffer = codeRoh ? lookupEindeutigOderMehrdeutig(dienstIndex, codeNorm) : { art: "unbekannt" };
    const direkteDienstId = direktTreffer.art === "eindeutig" ? direktTreffer.id : null;
    const direktMehrdeutig = direktTreffer.art === "mehrdeutig" && !nichtSichtbar && !randUnlesbar;
    const zeitBereichRoh = (!direkteDienstId && !direktMehrdeutig && !istStatusOderAbw)
      ? parseSchichtZeitbereich(codeRoh)
      : null;
    const zeitTreffer = zeitBereichRoh ? lookupEindeutigOderMehrdeutig(zeitIndex, `${zeitBereichRoh.beginn}-${zeitBereichRoh.ende}`) : null;
    const mehrfachRes = (!direkteDienstId && !direktMehrdeutig && !zeitBereichRoh && !istStatusOderAbw)
      ? teileMehrfachDienst(codeRoh, dienstIndex, zeitIndex, dienstMeta, dienstPause)
      : null;
    const mehrfach = mehrfachRes && Array.isArray(mehrfachRes.teile) ? mehrfachRes.teile : null;

    let spaltenWiderspruch = false;
    if (direkteDienstId && !nichtSichtbar && !randUnlesbar) {
      const komb = kombiniereSpaltenMeta(direkteDienstId, dienstMeta.get(direkteDienstId) || null, false, null, false, false);
      if (komb.widerspruch) {
        spaltenWiderspruch = true;
      } else {
        const klass = klassifiziereZellenStatus(codeRoh, { dienstId: direkteDienstId, konfidenz: konf, nichtSichtbar: false });
        zellenStatusZaehler[klass.status] += 1;
        const ref = {
          format: quellFormat,
          ...(seite !== null ? { seite } : {}),
          zeile: zelleNr,
          spalte: cIdx + 1,
          bbox,
          erkannteRolle: klass.erkannteRolle,
          zuordnungsgrund: komb.zeitAbw
            ? "dienstart_zeitabweichung"
            : (komb.pauseAbw ? "dienstart_pausenabweichung" : klass.zuordnungsgrund),
          status: klass.status,
        };
        merkeRef(ref);
        const codeVerwechslung = erkenneOcrVerwechslungen(codeRoh, {
          kontext: "kuerzel",
          bekannteWerte: bekannteDienstKuerzel,
          exaktBekannt: true,
        });
        const verwechslungGefunden = merkeVerwechslung(codeVerwechslung, { seite, zeile: zelleNr, spalte: cIdx + 1, bbox });
        zuordnungen.push({
          personId,
          datum,
          dienstId: direkteDienstId,
          quellCode: codeRoh,
          konfidenz: konf,
          status: klass.status,
          ...zeitMetaFuerDatum(komb.effMeta, datum),
          ...(komb.zeitAbw ? { zeitAbweichung: true } : {}),
          ...(komb.effPause !== null && komb.effPause !== undefined ? { pause: komb.effPause } : {}),
          ...(komb.pauseAbw ? { pausenAbweichung: true } : {}),
          quellreferenz: ref,
          ...(verwechslungGefunden ? { ocrVerwechslung: true } : {}),
          ...(personSchreibvariante ? { personSchreibvariante: true } : {}),
          pruefungErforderlich: datumDoppelt || komb.zeitAbw || komb.pauseAbw || konf < schwelle || klass.status === ZELLEN_STATUS.NICHT_LESBAR || verwechslungGefunden || personSchreibvariante,
        });
        return;
      }
    }

    if (!spaltenWiderspruch && zeitBereichRoh && zeitTreffer && zeitTreffer.art === "eindeutig") {
      const komb = kombiniereSpaltenMeta(zeitTreffer.id, zeitBereichRoh, true, null, false, false);
      if (komb.widerspruch) {
        spaltenWiderspruch = true;
      } else {
        const klass = klassifiziereZellenStatus(codeRoh, { dienstId: zeitTreffer.id, konfidenz: konf, nichtSichtbar: false });
        zellenStatusZaehler[klass.status] += 1;
        const ref = {
          format: quellFormat,
          ...(seite !== null ? { seite } : {}),
          zeile: zelleNr,
          spalte: cIdx + 1,
          bbox,
          erkannteRolle: klass.erkannteRolle,
          zuordnungsgrund: klass.status === ZELLEN_STATUS.NICHT_LESBAR
            ? klass.zuordnungsgrund
            : (komb.pauseAbw ? "dienstart_pausenabweichung" : "zeitbereich_exakt"),
          status: klass.status,
        };
        merkeRef(ref);
        zuordnungen.push({
          personId,
          datum,
          dienstId: zeitTreffer.id,
          quellCode: codeRoh,
          konfidenz: konf,
          status: klass.status,
          ...zeitMetaFuerDatum(komb.effMeta, datum),
          ...(komb.effPause !== null && komb.effPause !== undefined ? { pause: komb.effPause } : {}),
          ...(komb.pauseAbw ? { pausenAbweichung: true } : {}),
          quellreferenz: ref,
          ...(personSchreibvariante ? { personSchreibvariante: true } : {}),
          pruefungErforderlich: datumDoppelt || komb.pauseAbw || konf < schwelle || klass.status === ZELLEN_STATUS.NICHT_LESBAR || personSchreibvariante,
        });
        return;
      }
    }

    if (!spaltenWiderspruch && mehrfach && !nichtSichtbar && !randUnlesbar) {
      const geteilt = mehrfach.length > 1;
      const kombis = mehrfach.map((p) => (
        geteilt
          ? {
            ok: true,
            effMeta: p.zeitMeta || dienstMeta.get(p.dienstId) || null,
            zeitAbw: p.zeitAbweichung === true,
            effPause: p.pauseMin ?? null,
            pauseAbw: p.pausenAbweichung === true,
          }
          : kombiniereSpaltenMeta(p.dienstId, p.zeitMeta, p.inlineZeit === true, p.pauseMin ?? null, p.zeitAbweichung === true, p.pausenAbweichung === true)
      ));
      if (kombis.some((k) => k.widerspruch)) {
        spaltenWiderspruch = true;
      } else {
        const klass = klassifiziereZellenStatus(codeRoh, { dienstId: mehrfach[0].dienstId, konfidenz: konf, nichtSichtbar: false });
        zellenStatusZaehler[klass.status] += 1;
        const mitFeiertag = mehrfach.some((p) => p.feiertagsMarker === true);
        const mitAbweichung = kombis.some((k) => k.zeitAbw);
        const mitPausenAbw = kombis.some((k) => k.pauseAbw);
        const refBasis = {
          format: quellFormat,
          ...(seite !== null ? { seite } : {}),
          zeile: zelleNr,
          spalte: cIdx + 1,
          bbox,
          erkannteRolle: klass.erkannteRolle,
          zuordnungsgrund: geteilt
            ? "mehrfachschicht_geteilt"
            : (mitAbweichung
              ? "dienstart_zeitabweichung"
              : (mitPausenAbw ? "dienstart_pausenabweichung" : (mitFeiertag ? "dienstart_mit_feiertag" : mehrfach[0].grund || "dienstart_exakt"))),
          status: klass.status,
        };
        merkeRef(refBasis);
        for (let idx = 0; idx < mehrfach.length; idx += 1) {
          const part = mehrfach[idx];
          const komb = kombis[idx];
          zuordnungen.push({
            personId,
            datum,
            dienstId: part.dienstId,
            quellCode: part.teilCode,
            konfidenz: konf,
            status: klass.status,
            geteilt,
            ...(part.feiertagsMarker ? { feiertagsMarker: true } : {}),
            ...(komb.zeitAbw ? { zeitAbweichung: true } : {}),
            ...(komb.effPause !== null && komb.effPause !== undefined ? { pause: komb.effPause } : {}),
            ...(komb.pauseAbw ? { pausenAbweichung: true } : {}),
            ...zeitMetaFuerDatum(komb.effMeta, datum),
            quellreferenz: { ...refBasis },
            ...(personSchreibvariante ? { personSchreibvariante: true } : {}),
            pruefungErforderlich: datumDoppelt || komb.zeitAbw || komb.pauseAbw || konf < schwelle || klass.status === ZELLEN_STATUS.NICHT_LESBAR || personSchreibvariante,
          });
        }
        return;
      }
    }

    const effektiveDirektId = spaltenWiderspruch ? null : direkteDienstId;
    const hatSegmentFehler = !spaltenWiderspruch && Boolean(mehrfachRes && mehrfachRes.fehler === "ungueltig" && mehrfachRes.grund);
    const istMehrdeutig = !spaltenWiderspruch && !hatSegmentFehler && Boolean(
      direktMehrdeutig
      || (zeitTreffer && zeitTreffer.art === "mehrdeutig")
      || (mehrfachRes && mehrfachRes.fehler === "mehrdeutig"),
    );
    const mehrdeutigGrund = direktMehrdeutig
      ? "dienstart_mehrdeutig"
      : ((zeitTreffer && zeitTreffer.art === "mehrdeutig") ? "zeitbereich_mehrdeutig" : (mehrfachRes && mehrfachRes.grund) || "dienstart_mehrdeutig");
    const aliasKandidat = (!spaltenWiderspruch && !hatSegmentFehler && !istMehrdeutig && !zeitBereichRoh && !istStatusOderAbw && Object.hasOwn(SHIFT_ALIAS_HINWEIS, codeNorm))
      ? lookupEindeutigOderMehrdeutig(dienstIndex, SHIFT_ALIAS_HINWEIS[codeNorm])
      : null;

    const klass = randUnlesbar
      ? { status: ZELLEN_STATUS.NICHT_LESBAR, zuordnungsgrund: "rand_unlesbar", erkannteRolle: "status_hinweis" }
      : (spaltenWiderspruch
        ? { status: ZELLEN_STATUS.UNBEKANNTER_CODE, zuordnungsgrund: "zeit_oder_pausen_widerspruch", erkannteRolle: "schicht_code" }
        : (hatSegmentFehler
          ? { status: ZELLEN_STATUS.UNBEKANNTER_CODE, zuordnungsgrund: mehrfachRes.grund, erkannteRolle: "schicht_code" }
          : (istMehrdeutig && konf >= NICHT_LESBAR_KONF_SCHWELLE
            ? { status: ZELLEN_STATUS.UNBEKANNTER_CODE, zuordnungsgrund: mehrdeutigGrund, erkannteRolle: "schicht_code" }
            : (aliasKandidat && aliasKandidat.art === "eindeutig" && konf >= NICHT_LESBAR_KONF_SCHWELLE
              ? { status: ZELLEN_STATUS.UNBEKANNTER_CODE, zuordnungsgrund: "code_alias_hinweis", erkannteRolle: "schicht_code" }
              : klassifiziereZellenStatus(codeRoh, { dienstId: effektiveDirektId, konfidenz: konf, nichtSichtbar })))));
    zellenStatusZaehler[klass.status] += 1;
    const ref = {
      format: quellFormat,
      ...(seite !== null ? { seite } : {}),
      zeile: zelleNr,
      spalte: cIdx + 1,
      bbox,
      erkannteRolle: klass.erkannteRolle,
      zuordnungsgrund: klass.zuordnungsgrund,
      status: klass.status,
    };
    merkeRef(ref);

    if (klass.status === ZELLEN_STATUS.LEER || klass.status === ZELLEN_STATUS.DIENSTFREI || klass.status === ZELLEN_STATUS.ABWESENHEIT) {
      return;
    }
    if (klass.status === ZELLEN_STATUS.NICHT_SICHTBAR || (klass.status === ZELLEN_STATUS.NICHT_LESBAR && !effektiveDirektId)) {
      zuordnungen.push({
        personId,
        datum,
        dienstId: null,
        quellCode: klass.status === ZELLEN_STATUS.NICHT_SICHTBAR ? "" : codeRoh,
        konfidenz: konf,
        status: klass.status,
        quellreferenz: ref,
        pruefungErforderlich: true,
      });
      return;
    }
    const hatZeitLookalike = codeRoh.includes(":")
      ? erkenneOcrVerwechslungen(codeRoh, { kontext: "uhrzeit" })
      : null;
    let codeVerwechslung = hatZeitLookalike;
    if (!codeVerwechslung && codeRoh && !nichtSichtbar && !randUnlesbar) {
      codeVerwechslung = erkenneOcrVerwechslungen(codeRoh, {
        kontext: "kuerzel",
        bekannteWerte: bekannteDienstKuerzel,
        exaktBekannt: Boolean(effektiveDirektId || istMehrdeutig),
      });
      if (!codeVerwechslung && !effektiveDirektId && !istMehrdeutig && /[+/&\r\n]/.test(codeRoh)) {
        for (const teil of codeRoh.split(/\s*(?:[+/&]|[\r\n]+)\s*/).map((x) => x.trim()).filter(Boolean)) {
          const teilTreffer = lookupEindeutigOderMehrdeutig(dienstIndex, normText(teil));
          const teilBefund = erkenneOcrVerwechslungen(teil, {
            kontext: "kuerzel",
            bekannteWerte: bekannteDienstKuerzel,
            exaktBekannt: teilTreffer.art !== "unbekannt",
          });
          if (teilBefund) {
            codeVerwechslung = { ...teilBefund, original: codeRoh };
            break;
          }
        }
      }
    }
    const verwechslungGefunden = (klass.status !== ZELLEN_STATUS.LEER
      && klass.status !== ZELLEN_STATUS.DIENSTFREI
      && klass.status !== ZELLEN_STATUS.ABWESENHEIT
      && !nichtSichtbar)
      ? merkeVerwechslung(codeVerwechslung, { seite, zeile: zelleNr, spalte: cIdx + 1, bbox })
      : false;
    if (istMehrdeutig) {
      mehrdeutigeDienste.push({ personId, datum, quellCode: codeRoh });
    } else if (!effektiveDirektId) {
      unbekannteDienste.push({ personId, datum, quellCode: codeRoh });
    }
    const restZeitMeta = spaltenWiderspruch ? null : (zeitBereichRoh || (mehrfachRes && mehrfachRes.zeitMeta) || null);
    zuordnungen.push({
      personId,
      datum,
      dienstId: effektiveDirektId,
      quellCode: codeRoh,
      konfidenz: konf,
      status: klass.status,
      ...zeitMetaFuerDatum(restZeitMeta, datum),
      quellreferenz: ref,
      ...(verwechslungGefunden ? { ocrVerwechslung: true } : {}),
      pruefungErforderlich: datumDoppelt || !effektiveDirektId || konf < schwelle || klass.status === ZELLEN_STATUS.NICHT_LESBAR || verwechslungGefunden,
    });
  };

  /* 1) Listen-Layout (Person | Datum | Schicht [| Beginn | Ende | Pause | Wochentag]). */
  const istListe = ersteDatumSpalte < 0 && personAusHeader && datumKopfSpalte >= 0 && schichtKopfSpalte >= 0;
  if (istListe) {
    const bekannteListenSpalten = new Set(
      [
        nutzePnrSpalte,
        nutzeNameSpalte,
        vornameSpalte,
        nachnameSpalte,
        datumKopfSpalte,
        schichtKopfSpalte,
        beginnKopfSpalte,
        endeKopfSpalte,
        pauseKopfSpalte,
        wochentagKopfSpalte,
      ].filter((idx) => idx >= 0),
    );
    for (let c = 0; c < kopfzeile.length; c += 1) {
      if (bekannteListenSpalten.has(c)) continue;
      const roh = String(kopfzeile[c] ?? "").trim();
      const kn = normText(roh);
      if (roh && !META_KOPF_SET.has(kn)) {
        ungueltigeDaten.push(roh);
      }
    }
    const listZeilenIndizes = [];
    const listRohDaten = [];
    for (let r = 0; r < zeilen.length; r += 1) {
      const zeile = zeilen[r];
      if (!Array.isArray(zeile) || zeile.every((z) => !String(z ?? "").trim())) continue;
      listZeilenIndizes.push(r);
      listRohDaten.push(String(zeile[datumKopfSpalte] ?? "").trim());
    }
    const listAufgeloest = loeseDatumsfolgeAuf(listRohDaten, monat);
    const erkannteTageSet = new Set();
    for (let i = 0; i < listZeilenIndizes.length; i += 1) {
      const r = listZeilenIndizes[i];
      const zeile = zeilen[r];
      const metaReihe = Array.isArray(zellenMeta[r]) ? zellenMeta[r] : [];
      const personRes = loeseZeilenPersonAuf(zeile, r, metaReihe);
      let iso = listAufgeloest[i].iso;
      const dRoh = listRohDaten[i];
      if (iso && wochentagKopfSpalte >= 0) {
        const wtRoh = normText(zeile[wochentagKopfSpalte]).replace(/\.$/, "");
        if (wtRoh) {
          const erwWt = Object.hasOwn(WOCHENTAG_MAP, wtRoh) ? WOCHENTAG_MAP[wtRoh] : null;
          if (erwWt === null || isoWochentagUtc(iso) !== erwWt) {
            iso = null;
          }
        }
      }
      if (!iso) {
        if (dRoh || wochentagKopfSpalte >= 0) ungueltigeDaten.push(dRoh || "wochentag_konflikt");
        continue;
      }
      erkannteTageSet.add(iso);
      if (!personRes) continue;
      const { personId } = personRes;
      let codeRoh = String(zeile[schichtKopfSpalte] ?? "").trim();
      const begRoh = beginnKopfSpalte >= 0 ? String(zeile[beginnKopfSpalte] ?? "").trim() : "";
      const endRoh = endeKopfSpalte >= 0 ? String(zeile[endeKopfSpalte] ?? "").trim() : "";
      const pauseRoh = pauseKopfSpalte >= 0 ? String(zeile[pauseKopfSpalte] ?? "").trim() : "";
      const konfRoh = Array.isArray(konfZeilen[r]) ? konfZeilen[r][schichtKopfSpalte] : undefined;
      const konf = konfRoh === undefined
        ? 100
        : (typeof konfRoh === "number" && Number.isFinite(konfRoh) && konfRoh >= 0 ? Math.min(100, konfRoh) : 0);
      const zm = istObjekt(metaReihe[schichtKopfSpalte]) ? metaReihe[schichtKopfSpalte] : null;
      const codeNorm = normText(codeRoh);
      const istFreiOderAbw = Boolean(
        DIENSTFREI_MARKER.has(codeNorm)
        || istAbwesenheitOderGesundheit(codeRoh),
      );
      const begZeit = begRoh ? parseEinzelZeit(begRoh) : null;
      const endZeit = endRoh ? parseEinzelZeit(endRoh) : null;
      const pauseParsed = pauseRoh ? parsePauseMinuten(pauseRoh) : { leer: true };
      const zeitSpaltenUngueltig = (begRoh && (!begZeit || begZeit.hh === 24)) || (endRoh && !endZeit);
      const zeitUnvollstaendig = !istFreiOderAbw && (Boolean(begRoh) !== Boolean(endRoh));
      const zeitNullDauer = Boolean(begZeit && endZeit && begZeit.minuten === 0 && endZeit.minuten === 0);
      if (zeitSpaltenUngueltig || zeitUnvollstaendig || zeitNullDauer || pauseParsed.ungueltig) {
        if (begRoh) {
          merkeVerwechslung(
            erkenneOcrVerwechslungen(begRoh, { kontext: "uhrzeit" }),
            { seite: zm && Number.isInteger(zm.seite) ? zm.seite : null, zeile: r + 2, spalte: beginnKopfSpalte + 1, bbox: null },
          );
        }
        if (endRoh) {
          merkeVerwechslung(
            erkenneOcrVerwechslungen(endRoh, { kontext: "uhrzeit" }),
            { seite: zm && Number.isInteger(zm.seite) ? zm.seite : null, zeile: r + 2, spalte: endeKopfSpalte + 1, bbox: null },
          );
        }
        const fehlerGrund = pauseParsed.ungueltig
          ? "pause_ungueltig"
          : (zeitUnvollstaendig ? "zeit_unvollstaendig" : "zeit_ungueltig");
        zellenStatusZaehler[ZELLEN_STATUS.UNBEKANNTER_CODE] += 1;
        const ref = {
          format: quellFormat,
          ...(zm && Number.isInteger(zm.seite) ? { seite: zm.seite } : {}),
          zeile: r + 2,
          spalte: schichtKopfSpalte + 1,
          bbox: zm && Array.isArray(zm.bbox) ? zm.bbox : null,
          erkannteRolle: "schicht_code",
          zuordnungsgrund: fehlerGrund,
          status: ZELLEN_STATUS.UNBEKANNTER_CODE,
        };
        merkeRef(ref);
        const fehlerCodeText = codeRoh || `${begRoh}-${endRoh}`;
        unbekannteDienste.push({ personId, datum: iso, quellCode: fehlerCodeText });
        zuordnungen.push({
          personId,
          datum: iso,
          dienstId: null,
          quellCode: fehlerCodeText,
          konfidenz: konf,
          status: ZELLEN_STATUS.UNBEKANNTER_CODE,
          quellreferenz: ref,
          pruefungErforderlich: true,
        });
        continue;
      }
      const spaltenZeitMeta = (!istFreiOderAbw && begZeit && endZeit)
        ? berechneSchichtZeitMeta(begZeit.norm, endZeit.norm)
        : null;
      const spaltenPause = !istFreiOderAbw && !pauseParsed.leer ? pauseParsed.wert : null;
      if (!codeRoh && spaltenZeitMeta) {
        codeRoh = `${spaltenZeitMeta.beginn}-${spaltenZeitMeta.ende}`;
      }
      verarbeiteDienstZelle({
        personId,
        datum: iso,
        codeRoh,
        konf,
        rIdx: r,
        cIdx: schichtKopfSpalte,
        zm,
        zelleNr: r + 2,
        datumDoppelt: false,
        spaltenZeitMeta,
        spaltenPause,
        personSchreibvariante: personRes.viaVariante === true,
      });
    }
    const entwurfListe = {
      monat,
      spalten: [...erkannteTageSet].sort(),
      zuordnungen,
      unbekanntePersonen,
      mehrdeutigePersonen,
      unbekannteDienste,
      mehrdeutigeDienste,
      ungueltigeDaten,
      doppelteDaten,
      quellreferenzen,
      quellreferenzenGekuerzt,
      zellenStatusZaehler,
      verwechslungsHinweise,
      verwechslungsHinweiseGekuerzt,
    };
    return {
      ...entwurfListe,
      ...(sammleOffenePersonen ? { offenePersonen, uebersprungenePersonen } : {}),
      vorschauHash: entwurfHashBerechnen(entwurfListe),
    };
  }

  /* 2) Transponiertes Layout (Tage × Personen): Datumsspalte links, Personen in der Kopfzeile. */
  const zeilenDatumsTreffer = datumKopfSpalte >= 0
    ? zeilen.filter((z) => Array.isArray(z) && Boolean(spaltenDatumAufloesen(z[datumKopfSpalte], monat) || istDatumsKopfToken(z[datumKopfSpalte], Boolean(monat)))).length
    : 0;
  const istTransponiert = !istListe && ersteDatumSpalte < 0 && datumKopfSpalte >= 0 && zeilenDatumsTreffer >= Math.min(2, Math.max(1, zeilen.length));

  if (istTransponiert) {
    const personenSpalten = [];
    const transPersonenZaehler = new Map();
    for (let c = 0; c < kopfzeile.length; c += 1) {
      if (c === datumKopfSpalte || c === wochentagKopfSpalte) continue;
      const roh = bereinigePersonenName(kopfzeile[c]);
      const kn = normText(roh);
      const km = istObjekt(kopfMeta[c]) ? kopfMeta[c] : null;
      if (!roh || META_KOPF_SET.has(kn)) {
        merkeRef({
          format: quellFormat,
          ...(km && Number.isInteger(km.seite) ? { seite: km.seite } : {}),
          zeile: 1,
          spalte: c + 1,
          bbox: km && Array.isArray(km.bbox) ? km.bbox : null,
          erkannteRolle: "person",
          zuordnungsgrund: !roh ? "leere_zelle" : "meta_spalte",
          status: ZELLEN_STATUS.LEER,
        });
        continue;
      }
      const pnrTreffer = personalnummerIndex.get(kn);
      let treffer = null;
      let viaPersonalnummer = false;
      let viaVariante = false;
      if (pnrTreffer && pnrTreffer.size > 0) {
        treffer = pnrTreffer;
        viaPersonalnummer = true;
      } else {
        const exaktTreffer = personenIndex.get(kn);
        if (exaktTreffer && exaktTreffer.size > 0) {
          treffer = exaktTreffer;
        } else {
          const varTreffer = personenVariantenIndex.get(normPersonVariante(roh));
          if (varTreffer && varTreffer.size > 0) {
            treffer = varTreffer;
            viaVariante = true;
          }
        }
      }
      const pSchluessel = personUeberschreibSchluessel(roh);
      const manuelleZuordnung = (!treffer || treffer.size !== 1) ? lesePersonUeberschreibung(pSchluessel) : undefined;
      if (manuelleZuordnung === "ueberspringen") {
        if (sammleOffenePersonen) {
          uebersprungenePersonen.push({
            schluessel: pSchluessel,
            zeile: 1,
            spalte: c + 1,
            seite: km && Number.isInteger(km.seite) ? km.seite : null,
          });
        }
        merkeRef({
          format: quellFormat,
          ...(km && Number.isInteger(km.seite) ? { seite: km.seite } : {}),
          zeile: 1,
          spalte: c + 1,
          bbox: km && Array.isArray(km.bbox) ? km.bbox : null,
          erkannteRolle: "person",
          zuordnungsgrund: "person_uebersprungen",
          status: ZELLEN_STATUS.LEER,
        });
        continue;
      }
      if (typeof manuelleZuordnung === "string" && personenById.has(manuelleZuordnung) && personenById.get(manuelleZuordnung).anonym !== true) {
        transPersonenZaehler.set(manuelleZuordnung, (transPersonenZaehler.get(manuelleZuordnung) || 0) + 1);
        personenSpalten.push({ spalte: c, personId: manuelleZuordnung, viaPersonalnummer: false, viaVariante: false, roh });
        merkeRef({
          format: quellFormat,
          ...(km && Number.isInteger(km.seite) ? { seite: km.seite } : {}),
          zeile: 1,
          spalte: c + 1,
          bbox: km && Array.isArray(km.bbox) ? km.bbox : null,
          erkannteRolle: "person",
          zuordnungsgrund: "person_manuell_zugeordnet",
          status: ZELLEN_STATUS.ZUGEORDNET,
        });
        continue;
      }
      if (!treffer || treffer.size === 0) {
        if (SUMMENZEILE_PERSON_RE.test(roh)) {
          merkeRef({
            format: quellFormat,
            ...(km && Number.isInteger(km.seite) ? { seite: km.seite } : {}),
            zeile: 1,
            spalte: c + 1,
            bbox: km && Array.isArray(km.bbox) ? km.bbox : null,
            erkannteRolle: "summenzeile",
            zuordnungsgrund: "summenzeile",
            status: ZELLEN_STATUS.LEER,
          });
          continue;
        }
        unbekanntePersonen.push(roh);
        if (sammleOffenePersonen) {
          offenePersonen.push({
            schluessel: pSchluessel,
            art: "unbekannt",
            zeile: 1,
            spalte: c + 1,
            seite: km && Number.isInteger(km.seite) ? km.seite : null,
            kandidatenIds: [],
          });
        }
        merkeVerwechslung(
          erkenneOcrVerwechslungen(roh, { kontext: "personalnummer", bekannteWerte: bekanntePersonalnummern, exaktBekannt: false }),
          { seite: km && Number.isInteger(km.seite) ? km.seite : null, zeile: 1, spalte: c + 1, bbox: km && Array.isArray(km.bbox) ? km.bbox : null },
        );
        merkeRef({
          format: quellFormat,
          ...(km && Number.isInteger(km.seite) ? { seite: km.seite } : {}),
          zeile: 1,
          spalte: c + 1,
          bbox: km && Array.isArray(km.bbox) ? km.bbox : null,
          erkannteRolle: "person",
          zuordnungsgrund: "person_unbekannt",
          status: ZELLEN_STATUS.UNBEKANNTER_CODE,
        });
        continue;
      }
      if (treffer.size > 1) {
        mehrdeutigePersonen.push(roh);
        if (sammleOffenePersonen) {
          offenePersonen.push({
            schluessel: pSchluessel,
            art: "mehrdeutig",
            zeile: 1,
            spalte: c + 1,
            seite: km && Number.isInteger(km.seite) ? km.seite : null,
            kandidatenIds: [...treffer].sort(),
          });
        }
        merkeRef({
          format: quellFormat,
          ...(km && Number.isInteger(km.seite) ? { seite: km.seite } : {}),
          zeile: 1,
          spalte: c + 1,
          bbox: km && Array.isArray(km.bbox) ? km.bbox : null,
          erkannteRolle: "person",
          zuordnungsgrund: "person_mehrdeutig",
          status: ZELLEN_STATUS.UNBEKANNTER_CODE,
        });
        continue;
      }
      const personId = [...treffer][0];
      if (viaPersonalnummer) {
        merkeVerwechslung(
          erkenneOcrVerwechslungen(roh, { kontext: "personalnummer", bekannteWerte: bekanntePersonalnummern, exaktBekannt: true }),
          { seite: km && Number.isInteger(km.seite) ? km.seite : null, zeile: 1, spalte: c + 1, bbox: km && Array.isArray(km.bbox) ? km.bbox : null },
        );
      }
      transPersonenZaehler.set(personId, (transPersonenZaehler.get(personId) || 0) + 1);
      personenSpalten.push({ spalte: c, personId, viaPersonalnummer, viaVariante, roh });
      merkeRef({
        format: quellFormat,
        ...(km && Number.isInteger(km.seite) ? { seite: km.seite } : {}),
        zeile: 1,
        spalte: c + 1,
        bbox: km && Array.isArray(km.bbox) ? km.bbox : null,
        erkannteRolle: "person",
        zuordnungsgrund: viaPersonalnummer ? "personalnummer_eindeutig" : (viaVariante ? "person_schreibvariante" : "person_eindeutig"),
        status: ZELLEN_STATUS.ZUGEORDNET,
      });
    }
    const doppelteTransPersonen = new Set([...transPersonenZaehler.entries()].filter(([, n]) => n > 1).map(([pid]) => pid));
    for (const ps of personenSpalten) {
      if (doppelteTransPersonen.has(ps.personId) && !ps.viaPersonalnummer && !mehrdeutigePersonen.includes(ps.roh)) {
        mehrdeutigePersonen.push(ps.roh);
      }
    }
    const transZeilenIndizes = [];
    const transRohDaten = [];
    for (let r = 0; r < zeilen.length; r += 1) {
      const zeile = zeilen[r];
      if (!Array.isArray(zeile) || !zeile.length) continue;
      transZeilenIndizes.push(r);
      transRohDaten.push(String(zeile[datumKopfSpalte] ?? "").trim());
    }
    const transAufgeloest = loeseDatumsfolgeAuf(transRohDaten, monat);
    const transZaehler = new Map();
    for (const td of transAufgeloest) {
      if (td.iso) transZaehler.set(td.iso, (transZaehler.get(td.iso) || 0) + 1);
    }
    const transDoppeltSet = new Set([...transZaehler.entries()].filter(([, n]) => n > 1).map(([iso]) => iso));
    doppelteDaten.push(...[...transDoppeltSet].sort());
    const erkannteTage = [];
    for (let i = 0; i < transZeilenIndizes.length; i += 1) {
      const r = transZeilenIndizes[i];
      const zeile = zeilen[r];
      const metaReihe = Array.isArray(zellenMeta[r]) ? zellenMeta[r] : [];
      const dRoh = transRohDaten[i];
      let iso = transAufgeloest[i].iso;
      if (iso && wochentagKopfSpalte >= 0) {
        const wtRoh = normText(zeile[wochentagKopfSpalte]).replace(/\.$/, "");
        if (wtRoh) {
          const erwWt = Object.hasOwn(WOCHENTAG_MAP, wtRoh) ? WOCHENTAG_MAP[wtRoh] : null;
          if (erwWt === null || isoWochentagUtc(iso) !== erwWt) iso = null;
        }
      }
      if (!iso) {
        if (dRoh || wochentagKopfSpalte >= 0) ungueltigeDaten.push(dRoh || "wochentag_konflikt");
        continue;
      }
      const datumDoppelt = transDoppeltSet.has(iso);
      erkannteTage.push(iso);
      for (const ps of personenSpalten) {
        const codeRoh = String(zeile[ps.spalte] ?? "").trim();
        const konfRoh = Array.isArray(konfZeilen[r]) ? konfZeilen[r][ps.spalte] : undefined;
        const konf = konfRoh === undefined
          ? 100
          : (typeof konfRoh === "number" && Number.isFinite(konfRoh) && konfRoh >= 0 ? Math.min(100, konfRoh) : 0);
        const zm = istObjekt(metaReihe[ps.spalte]) ? metaReihe[ps.spalte] : null;
        const vorLen = zuordnungen.length;
        verarbeiteDienstZelle({ personId: ps.personId, datum: iso, codeRoh, konf, rIdx: r, cIdx: ps.spalte, zm, zelleNr: r + 2, datumDoppelt, personSchreibvariante: ps.viaVariante === true });
        if (doppelteTransPersonen.has(ps.personId)) {
          for (let zIdx = vorLen; zIdx < zuordnungen.length; zIdx += 1) {
            zuordnungen[zIdx].doppeltePersonenZeile = true;
            zuordnungen[zIdx].pruefungErforderlich = true;
          }
        }
      }
    }
    const entwurfTrans = {
      monat,
      spalten: erkannteTage,
      zuordnungen,
      unbekanntePersonen,
      mehrdeutigePersonen,
      unbekannteDienste,
      mehrdeutigeDienste,
      ungueltigeDaten,
      doppelteDaten,
      quellreferenzen,
      quellreferenzenGekuerzt,
      zellenStatusZaehler,
      verwechslungsHinweise,
      verwechslungsHinweiseGekuerzt,
    };
    return {
      ...entwurfTrans,
      ...(sammleOffenePersonen ? { offenePersonen, uebersprungenePersonen } : {}),
      vorschauHash: entwurfHashBerechnen(entwurfTrans),
    };
  }

  const kopfDatumIndizes = [];
  const kopfDatumRoh = [];
  const kopfDatumPos = new Map();
  for (let c = 0; c < kopfzeile.length; c += 1) {
    if (istPersonSpalte(c)) continue;
    const kn = normText(kopfzeile[c]);
    if (c < ersteDatumSpalte && (!String(kopfzeile[c] ?? "").trim() || META_KOPF_SET.has(kn))) continue;
    if (personAusHeader && META_KOPF_SET.has(kn)) continue;
    kopfDatumPos.set(c, kopfDatumIndizes.length);
    kopfDatumIndizes.push(c);
    kopfDatumRoh.push(kopfzeile[c]);
  }
  const kopfAufgeloest = loeseDatumsfolgeAuf(kopfDatumRoh, monat);
  const kopfZaehler = new Map();
  for (const kd of kopfAufgeloest) {
    if (kd.iso) kopfZaehler.set(kd.iso, (kopfZaehler.get(kd.iso) || 0) + 1);
  }
  const kopfDoppeltSet = new Set([...kopfZaehler.entries()].filter(([, n]) => n > 1).map(([iso]) => iso));
  doppelteDaten.push(...[...kopfDoppeltSet].sort());

  for (let c = 0; c < kopfzeile.length; c += 1) {
    const roh = String(kopfzeile[c] ?? "").trim();
    const kn = normText(roh);
    const km = istObjekt(kopfMeta[c]) ? kopfMeta[c] : null;
    if (istPersonSpalte(c)) {
      merkeRef({
        format: quellFormat,
        ...(km && Number.isInteger(km.seite) ? { seite: km.seite } : {}),
        zeile: 1,
        spalte: c + 1,
        bbox: km && Array.isArray(km.bbox) ? km.bbox : null,
        erkannteRolle: "kopf_person",
        zuordnungsgrund: roh ? "spalte_person_kopf" : "leere_zelle",
        status: roh ? ZELLEN_STATUS.ZUGEORDNET : ZELLEN_STATUS.LEER,
      });
      continue;
    }
    const pos = kopfDatumPos.get(c);
    const auf = pos !== undefined ? kopfAufgeloest[pos] : null;
    const iso = auf ? auf.iso : null;
    if (!iso && (c < ersteDatumSpalte || (personAusHeader && META_KOPF_SET.has(kn)))) {
      if (!roh || META_KOPF_SET.has(kn)) {
        merkeRef({
          format: quellFormat,
          ...(km && Number.isInteger(km.seite) ? { seite: km.seite } : {}),
          zeile: 1,
          spalte: c + 1,
          bbox: km && Array.isArray(km.bbox) ? km.bbox : null,
          erkannteRolle: "meta_spalte",
          zuordnungsgrund: !roh ? "leere_zelle" : "meta_spalte",
          status: ZELLEN_STATUS.LEER,
        });
        continue;
      }
    }
    const datumDoppelt = Boolean(iso && kopfDoppeltSet.has(iso));
    spaltenDaten.push({
      spalte: c,
      roh: kopfzeile[c],
      datum: iso,
      datumDoppelt,
      ...(auf && auf.monatUeberlapp ? { monatUeberlapp: auf.monatUeberlapp } : {}),
    });
    if (!iso && roh) {
      ungueltigeDaten.push(roh);
    }
    merkeRef({
      format: quellFormat,
      ...(km && Number.isInteger(km.seite) ? { seite: km.seite } : {}),
      zeile: 1,
      spalte: c + 1,
      bbox: km && Array.isArray(km.bbox) ? km.bbox : null,
      erkannteRolle: "kopf_datum",
      zuordnungsgrund: !roh
        ? "leere_zelle"
        : (iso ? (datumDoppelt ? "datum_doppelt" : "datum_gueltig") : ((auf && auf.grund) || "datum_ungueltig")),
      ...(auf && auf.monatUeberlapp ? { monatUeberlapp: auf.monatUeberlapp } : {}),
      status: !roh ? ZELLEN_STATUS.LEER : (iso ? ZELLEN_STATUS.ZUGEORDNET : ZELLEN_STATUS.UNBEKANNTER_CODE),
    });
  }

  const matrixPersonenZeilen = new Map();
  for (let r = 0; r < zeilen.length; r += 1) {
    const zeile = zeilen[r];
    if (!Array.isArray(zeile) || !zeile.length) continue;
    const metaReihe = Array.isArray(zellenMeta[r]) ? zellenMeta[r] : [];
    const personRes = loeseZeilenPersonAuf(zeile, r, metaReihe);
    if (!personRes) continue;
    const { personId, viaPersonalnummer, pRoh } = personRes;
    if (!matrixPersonenZeilen.has(personId)) {
      matrixPersonenZeilen.set(personId, { anzahl: 0, nurNameRoh: [] });
    }
    const mp = matrixPersonenZeilen.get(personId);
    mp.anzahl += 1;
    if (!viaPersonalnummer && !mp.nurNameRoh.includes(pRoh)) mp.nurNameRoh.push(pRoh);
    for (const sp of spaltenDaten) {
      if (!sp.datum) continue;
      const codeRoh = String(zeile[sp.spalte] ?? "").trim();
      const konfRoh = Array.isArray(konfZeilen[r]) ? konfZeilen[r][sp.spalte] : undefined;
      const konf = konfRoh === undefined
        ? 100
        : (typeof konfRoh === "number" && Number.isFinite(konfRoh) && konfRoh >= 0 ? Math.min(100, konfRoh) : 0);
      const zm = istObjekt(metaReihe[sp.spalte]) ? metaReihe[sp.spalte] : null;
      verarbeiteDienstZelle({ personId, datum: sp.datum, codeRoh, konf, rIdx: r, cIdx: sp.spalte, zm, zelleNr: r + 2, datumDoppelt: sp.datumDoppelt === true, personSchreibvariante: personRes.viaVariante === true });
    }
  }
  for (const [pid, mp] of matrixPersonenZeilen.entries()) {
    if (mp.anzahl <= 1) continue;
    for (const rohName of mp.nurNameRoh) {
      if (!mehrdeutigePersonen.includes(rohName)) mehrdeutigePersonen.push(rohName);
    }
    for (const z of zuordnungen) {
      if (z.personId === pid) {
        z.doppeltePersonenZeile = true;
        z.pruefungErforderlich = true;
      }
    }
  }

  const entwurf = {
    monat,
    spalten: spaltenDaten.filter((x) => x.datum).map((x) => x.datum),
    zuordnungen,
    unbekanntePersonen,
    mehrdeutigePersonen,
    unbekannteDienste,
    mehrdeutigeDienste,
    ungueltigeDaten,
    doppelteDaten,
    quellreferenzen,
    quellreferenzenGekuerzt,
    zellenStatusZaehler,
    verwechslungsHinweise,
    verwechslungsHinweiseGekuerzt,
  };
  return {
    ...entwurf,
    ...(sammleOffenePersonen ? { offenePersonen, uebersprungenePersonen } : {}),
    vorschauHash: entwurfHashBerechnen(entwurf),
  };
}

const LOKAL_KONFLIKT_ARTEN = new Set(["ruhezeit", "folge", "nachtfolge", "qualifikation", "aufgabe", "fachkraft"]);

function istGueltigeGeteilteMehrfachschicht(gruppe, dienstartenById) {
  if (!Array.isArray(gruppe) || gruppe.length < 2) return false;
  const r0 = gruppe[0] && istObjekt(gruppe[0].quellreferenz) ? gruppe[0].quellreferenz : null;
  if (!r0) return false;
  const fenster = [];
  let summe = 0;
  for (const z of gruppe) {
    if (!istObjekt(z) || z.geteilt !== true || !z.dienstId) return false;
    const rz = istObjekt(z.quellreferenz) ? z.quellreferenz : null;
    if (!rz || rz.zeile !== r0.zeile || rz.spalte !== r0.spalte) return false;
    const da = dienstartenById.get(String(z.dienstId));
    if (da && da.nacht === true) return false;
    const b = parseEinzelZeit(z.beginn || (da && da.start));
    const e = parseEinzelZeit(z.ende || (da && da.ende));
    if (!b || !e || b.hh === 24 || e.minuten <= b.minuten || e.minuten > 1440) return false;
    summe += e.minuten - b.minuten;
    fenster.push({ start: b.minuten, ende: e.minuten });
  }
  if (summe > 600) return false;
  fenster.sort((a, b) => a.start - b.start || a.ende - b.ende);
  for (let i = 1; i < fenster.length; i += 1) {
    if (!(fenster[i - 1].ende < fenster[i].start)) return false;
  }
  return true;
}

/**
 * Plausibilitätsprüfung einer Altplan-Vorschau vor jeder Übernahme.
 * @param {ReturnType<typeof zuordnenDienstplanEntwurf>} entwurf
 * @param {any} mandant
 * @param {{ konfidenzSchwelle?: number }} [opt]
 */
export function pruefeAltplanPlausibilitaet(entwurf, mandant, opt = {}) {
  const o = istObjekt(opt) ? opt : {};
  const schwelle = Number.isFinite(o.konfidenzSchwelle) && o.konfidenzSchwelle >= 0 && o.konfidenzSchwelle <= 100
    ? o.konfidenzSchwelle
    : 70;
  const fehler = [];
  const warnungen = [];
  const sauberePersonen = (Array.isArray(mandant && mandant.personen) ? mandant.personen : [])
    .filter((p) => istObjekt(p) && p.id !== undefined && p.id !== null && String(p.id).length > 0);
  const saubereDienstarten = (Array.isArray(mandant && mandant.dienstarten) ? mandant.dienstarten : [])
    .filter((d) => istObjekt(d) && d.id !== undefined && d.id !== null && String(d.id).length > 0);
  const personenIds = new Set(sauberePersonen.map((p) => String(p.id)));
  const dienstartenById = new Map(saubereDienstarten.map((d) => [String(d.id), d]));
  const dienstIds = new Set(dienstartenById.keys());

  if (!istObjekt(entwurf) || !Array.isArray(entwurf.zuordnungen)) {
    return { plausibel: false, fehler: ["ENTWURF_UNGUELTIG"], warnungen: [], gepruefteZellen: 0, unsichereZellen: 0 };
  }
  const zaehler = istObjekt(entwurf.zellenStatusZaehler) ? entwurf.zellenStatusZaehler : null;
  const hatFreiOderAbw = Boolean(
    zaehler
    && ((Number.isInteger(zaehler.dienstfrei) && zaehler.dienstfrei > 0)
      || (Number.isInteger(zaehler.abwesenheit) && zaehler.abwesenheit > 0)),
  );
  const hatSpalten = Array.isArray(entwurf.spalten) && entwurf.spalten.length > 0;
  if (entwurf.zuordnungen.length === 0 && (!hatSpalten || !hatFreiOderAbw)) {
    fehler.push("KEINE_SCHICHTEN_ERKANNT");
  }
  for (const d of (Array.isArray(entwurf.ungueltigeDaten) ? entwurf.ungueltigeDaten : [])) fehler.push(`UNGUELTIGES_DATUM:${d}`);
  for (const d of (Array.isArray(entwurf.doppelteDaten) ? entwurf.doppelteDaten : [])) fehler.push(`DOPPELTES_DATUM:${d}`);
  for (const p of (Array.isArray(entwurf.unbekanntePersonen) ? entwurf.unbekanntePersonen : [])) fehler.push(`UNBEKANNTE_PERSON:${p}`);
  for (const p of (Array.isArray(entwurf.mehrdeutigePersonen) ? entwurf.mehrdeutigePersonen : [])) fehler.push(`MEHRDEUTIGE_PERSON:${p}`);

  const gruppenNachSchluessel = new Map();
  for (const z of entwurf.zuordnungen) {
    if (!istObjekt(z) || !echterTag(z.datum)) continue;
    const k = `${z.personId}|${z.datum}`;
    if (!gruppenNachSchluessel.has(k)) gruppenNachSchluessel.set(k, []);
    gruppenNachSchluessel.get(k).push(z);
  }
  const erlaubteMehrfachSchluessel = new Set();
  for (const [k, gr] of gruppenNachSchluessel.entries()) {
    if (gr.length > 1 && istGueltigeGeteilteMehrfachschicht(gr, dienstartenById)) {
      erlaubteMehrfachSchluessel.add(k);
    }
  }

  const gesehen = new Set();
  const doppelteZeilenGemeldet = new Set();
  const schreibVariantenGemeldet = new Set();
  const besetztJeTag = new Map();
  let unsichereZellen = 0;
  let minDatum = null;
  let maxDatum = null;

  for (const z of entwurf.zuordnungen) {
    if (!istObjekt(z) || !echterTag(z.datum)) {
      fehler.push(`UNGUELTIGES_DATUM:${z && z.datum}`);
      continue;
    }
    if (minDatum === null || z.datum < minDatum) minDatum = z.datum;
    if (maxDatum === null || z.datum > maxDatum) maxDatum = z.datum;
    if (!personenIds.has(String(z.personId))) fehler.push(`UNBEKANNTE_PERSON:${z.personId}`);
    const refGrund = istObjekt(z.quellreferenz) ? z.quellreferenz.zuordnungsgrund : null;
    if (refGrund === "dienstart_mehrdeutig" || refGrund === "zeitbereich_mehrdeutig") {
      fehler.push(`MEHRDEUTIGER_DIENST:${z.quellCode || z.dienstId}`);
    } else if (!z.dienstId || !dienstIds.has(String(z.dienstId))) {
      fehler.push(`UNBEKANNTER_DIENST:${z.quellCode || z.dienstId}`);
    }
    const k = `${z.personId}|${z.datum}`;
    if (gesehen.has(k)) {
      if (erlaubteMehrfachSchluessel.has(k)) {
        unsichereZellen += 1;
        warnungen.push(`MEHRFACHSCHICHT_GETEILT:${k}`);
      } else {
        fehler.push(`DOPPELT:${k}`);
      }
    }
    gesehen.add(k);
    besetztJeTag.set(z.datum, (besetztJeTag.get(z.datum) || 0) + 1);
    const konfGueltig = typeof z.konfidenz === "number" && Number.isFinite(z.konfidenz) && z.konfidenz >= 0 && z.konfidenz <= 100;
    if (z.konfidenz !== undefined && (!konfGueltig || z.konfidenz < schwelle)) {
      unsichereZellen += 1;
      warnungen.push(`NIEDRIGE_KONFIDENZ:${k}:${konfGueltig ? z.konfidenz : "UNGUELTIG"}`);
    }
    if (z.zeitAbweichung === true) {
      unsichereZellen += 1;
      warnungen.push(`ZEITABWEICHUNG:${k}`);
    }
    if (z.pausenAbweichung === true) {
      unsichereZellen += 1;
      warnungen.push(`PAUSENABWEICHUNG:${k}`);
    }
    if (z.doppeltePersonenZeile === true && !doppelteZeilenGemeldet.has(String(z.personId))) {
      doppelteZeilenGemeldet.add(String(z.personId));
      unsichereZellen += 1;
      warnungen.push(`DOPPELTE_PERSONENZEILE:${z.personId}`);
    }
    if (z.personSchreibvariante === true && !schreibVariantenGemeldet.has(String(z.personId))) {
      schreibVariantenGemeldet.add(String(z.personId));
      unsichereZellen += 1;
      warnungen.push(`PERSON_SCHREIBVARIANTE:${z.personId}`);
    }
  }
  for (const tag of (Array.isArray(entwurf.spalten) ? entwurf.spalten : [])) {
    if (!besetztJeTag.has(tag)) warnungen.push(`TAG_OHNE_BESETZUNG:${tag}`);
  }
  if (zaehler) {
    const nichtSichtbarN = Number.isInteger(zaehler.nicht_sichtbar) ? zaehler.nicht_sichtbar : 0;
    const nichtLesbarN = Number.isInteger(zaehler.nicht_lesbar) ? zaehler.nicht_lesbar : 0;
    if (nichtSichtbarN > 0) {
      unsichereZellen += nichtSichtbarN;
      warnungen.push(`NICHT_SICHTBARE_ZELLEN:${nichtSichtbarN}`);
    }
    if (nichtLesbarN > 0) {
      unsichereZellen += nichtLesbarN;
      warnungen.push(`NICHT_LESBARE_ZELLEN:${nichtLesbarN}`);
    }
  }
  const verwechslungen = Array.isArray(entwurf.verwechslungsHinweise) ? entwurf.verwechslungsHinweise : [];
  for (const v of verwechslungen) {
    if (!istObjekt(v)) continue;
    const typCode = v.typ === "personalnummer"
      ? "OCR_VERWECHSLUNG_PERSONALNUMMER"
      : (v.typ === "uhrzeit" ? "OCR_VERWECHSLUNG_UHRZEIT" : "OCR_VERWECHSLUNG_KUERZEL");
    const ort = `Z${Number.isInteger(v.zeile) ? v.zeile : 0}S${Number.isInteger(v.spalte) ? v.spalte : 0}`;
    const paare = Array.isArray(v.paare) ? v.paare.filter((p) => /^(?:O\/0|I\/1|S\/5)$/.test(String(p))).join(",") : "";
    warnungen.push(paare ? `${typCode}:${ort}:${paare}` : `${typCode}:${ort}`);
    unsichereZellen += 1;
  }

  /* Schutzstellen (genehmigte Tausche & aktive Abwesenheiten) sowie deterministische 0-€-Regelkonflikte prüfen. */
  const konflikte = [];
  if (minDatum && maxDatum && istObjekt(mandant)) {
    const schutz = geschuetzteStellen(mandant, minDatum, maxDatum);
    const altAbw = istObjekt(mandant.abweichungen) ? mandant.abweichungen : {};
    const geprueftSchutz = new Set();
    for (const z of entwurf.zuordnungen) {
      if (!istObjekt(z) || !echterTag(z.datum) || !z.dienstId) continue;
      const pid = String(z.personId);
      const k = `${pid}|${z.datum}`;
      if (geprueftSchutz.has(k) || altAbw[k] === z.dienstId) continue;
      geprueftSchutz.add(k);
      if (schutz.genehmigteTausche.get(pid)?.has(z.datum)) {
        warnungen.push(`GESCHUETZTER_TAUSCH:${k}`);
      }
      if ((schutz.abwesenheiten.get(pid) || []).some((a) => a.von <= z.datum && a.bis >= z.datum)) {
        warnungen.push(`GESCHUETZTE_ABWESENHEIT:${k}`);
      }
    }
    const alleDiensteMitZeit = entwurf.zuordnungen.every((z) => {
      if (!istObjekt(z) || !z.dienstId) return false;
      const da = dienstartenById.get(String(z.dienstId));
      return Boolean(da && parseEinzelZeit(da.start) && parseEinzelZeit(da.ende));
    });
    if (fehler.length === 0 && entwurf.zuordnungen.length > 0 && alleDiensteMitZeit) {
      try {
        const einstellungen = istObjekt(mandant.einstellungen) ? mandant.einstellungen : {};
        const nRand = (x) => (Number.isInteger(x) && x > 0 ? Math.min(x, 31) : 0);
        const rand = Math.max(2, nRand(einstellungen.maxFolge) + 1, nRand(einstellungen.maxNachtFolge) + 1);
        const wStart = addiereTageIso(minDatum, -rand) || minDatum;
        const wEnde = addiereTageIso(maxDatum, rand) || maxDatum;
        const abwNeu = { ...altAbw };
        const gesetzt = new Set();
        for (const z of entwurf.zuordnungen) {
          const k = `${z.personId}|${z.datum}`;
          if (!gesetzt.has(k)) {
            gesetzt.add(k);
            abwNeu[k] = String(z.dienstId);
          }
        }
        const basisRechenbar = {
          ...mandant,
          personen: sauberePersonen,
          dienstarten: saubereDienstarten,
          abwesenheiten: (Array.isArray(mandant.abwesenheiten) ? mandant.abwesenheiten : []).filter(istObjekt),
          abweichungen: altAbw,
          einspruenge: (Array.isArray(mandant.einspruenge) ? mandant.einspruenge : []).filter(istObjekt),
          qualifikationen: (Array.isArray(mandant.qualifikationen) ? mandant.qualifikationen : []).filter(istObjekt),
          einheiten: (Array.isArray(mandant.einheiten) ? mandant.einheiten : []).filter(istObjekt),
          einstellungen,
        };
        const gedachtRechenbar = { ...basisRechenbar, abweichungen: abwNeu };
        mitTagesdatum(minDatum, () => mitMerkmalen(() => false, () => {
          const vorher = new Set(pruefen(basisRechenbar, wStart, wEnde).map((b) => b.id));
          for (const b of pruefen(gedachtRechenbar, wStart, wEnde)) {
            if (!LOKAL_KONFLIKT_ARTEN.has(b.art) || vorher.has(b.id)) continue;
            konflikte.push({
              art: b.art,
              datum: b.datum,
              personId: b.personId !== undefined && b.personId !== null ? String(b.personId) : null,
              ref: b.ref || null,
              schwere: b.schwere || null,
            });
            warnungen.push(`DIENSTPLAN_KONFLIKT:${b.art}:${b.datum}`);
          }
        }));
      } catch {
        /* Konfliktberechnung darf die Strukturplausibilität nicht durch Laufzeitfehler abbrechen */
      }
    }
  }

  const hatUnbekannteOderMehrdeutigeDienste = (Array.isArray(entwurf.unbekannteDienste) && entwurf.unbekannteDienste.length > 0)
    || (Array.isArray(entwurf.mehrdeutigeDienste) && entwurf.mehrdeutigeDienste.length > 0);
  if (hatUnbekannteOderMehrdeutigeDienste && o.legendeVorhanden === false) {
    warnungen.push("LEGENDE_FEHLT");
    unsichereZellen += 1;
  }
  if (Number.isInteger(o.legendeKonflikte) && o.legendeKonflikte > 0) {
    warnungen.push(`LEGENDE_KONFLIKT:${o.legendeKonflikte}`);
    unsichereZellen += o.legendeKonflikte;
  }
  let datenabgrenzung = null;
  if (typeof o.heute === "string" && echterTag(o.heute) && minDatum && maxDatum) {
    const alleTage = entwurf.zuordnungen.filter((z) => istObjekt(z) && echterTag(z.datum)).map((z) => z.datum);
    datenabgrenzung = historischeAbgrenzung(minDatum, maxDatum, o.heute, alleTage);
    if (datenabgrenzung.historischTage > 0) {
      warnungen.push(`HISTORISCHER_PLAN_GETRENNT:${datenabgrenzung.grenzDatum}`);
      unsichereZellen += datenabgrenzung.historischTage;
    }
  }
  const klaerSet = new Set();
  if (fehler.length > 0) klaerSet.add("struktur_oder_zuordnungsfehler");
  for (const w of warnungen) {
    const code = fehlerCodeExtrahieren(w);
    if (code && code !== "TAG_OHNE_BESETZUNG") klaerSet.add(code.toLowerCase());
  }

  return {
    plausibel: fehler.length === 0,
    fehler,
    warnungen,
    ...(konflikte.length > 0 ? { konflikte } : {}),
    ...(datenabgrenzung ? { datenabgrenzung } : {}),
    klaerungspflicht: {
      erforderlich: klaerSet.size > 0,
      gruende: [...klaerSet],
    },
    gepruefteZellen: entwurf.zuordnungen.length,
    unsichereZellen,
  };
}

function geschuetzteMonateErmitteln(mandant, explizit) {
  const s = new Set();
  if (explizit && typeof explizit !== "string" && typeof explizit[Symbol.iterator] === "function") {
    for (const m of explizit) if (typeof m === "string" && MONAT_MUSTER.test(m)) s.add(m);
  }
  if (istObjekt(mandant)) {
    for (const [k, v] of Object.entries(istObjekt(mandant.monatsabschluss) ? mandant.monatsabschluss : {})) {
      if (MONAT_MUSTER.test(k) && v && v.abgeschlossen === true) s.add(k);
    }
    for (const [k, v] of Object.entries(istObjekt(mandant.monatsabschluesse) ? mandant.monatsabschluesse : {})) {
      if (MONAT_MUSTER.test(k) && v && (v === true || v.abgeschlossen === true)) s.add(k);
    }
    for (const [k, v] of Object.entries(istObjekt(mandant.freigaben) ? mandant.freigaben : {})) {
      if (MONAT_MUSTER.test(k) && v) s.add(k);
    }
    for (const [k, v] of Object.entries(istObjekt(mandant.veroeffentlichung) ? mandant.veroeffentlichung : {})) {
      if (MONAT_MUSTER.test(k) && v) s.add(k);
    }
  }
  return s;
}

/**
 * Sichere, explizit bestätigte Übernahme einer geprüften Altplan-Vorschau (fail-closed,
 * TOCTOU-Hash in konstanter Zeit, rollengeschützt, nicht rückwirkend). Mutiert `mandant` nie.
 * @param {ReturnType<typeof zuordnenDienstplanEntwurf>} entwurf
 * @param {any} mandant
 * @param {{ bestaetigt?: boolean, vorschauHash?: string, rolle?: string, geschuetzteMonate?: Iterable<string> | null }} [opt]
 */
export function uebernehmeAltplanVorschau(entwurf, mandant, opt = {}) {
  const o = istObjekt(opt) ? opt : {};
  if (!ERLAUBTE_ROLLEN.has(String(o.rolle ?? ""))) {
    return { ok: false, code: LOKAL_CODES.ROLLE, fehler: ["Rolle darf Altplan nicht übernehmen."] };
  }
  if (o.bestaetigt !== true) {
    return { ok: false, code: LOKAL_CODES.NICHT_BESTAETIGT, fehler: ["Ausdrückliche Bestätigung fehlt."] };
  }
  const gegeben = typeof o.vorschauHash === "string" ? o.vorschauHash : "";
  if (!HEX64_MUSTER.test(gegeben) || !istObjekt(entwurf)) {
    return { ok: false, code: LOKAL_CODES.HASH_ABWEICHUNG, fehler: ["Vorschau-Prüfsumme ungültig."] };
  }
  let soll;
  try {
    soll = entwurfHashBerechnen(entwurf);
  } catch {
    return { ok: false, code: LOKAL_CODES.HASH_ABWEICHUNG, fehler: ["Vorschau-Prüfsumme ungültig."] };
  }
  if (!timingSafeEqual(Buffer.from(gegeben, "hex"), Buffer.from(soll, "hex"))) {
    return { ok: false, code: LOKAL_CODES.HASH_ABWEICHUNG, fehler: ["Vorschau wurde nach der Prüfung verändert."] };
  }
  const pruefung = pruefeAltplanPlausibilitaet(entwurf, mandant, {
    ...(typeof o.heute === "string" ? { heute: o.heute } : {}),
    ...(typeof o.legendeVorhanden === "boolean" ? { legendeVorhanden: o.legendeVorhanden } : {}),
    ...(Number.isInteger(o.legendeKonflikte) ? { legendeKonflikte: o.legendeKonflikte } : {}),
  });
  if (!pruefung.plausibel) {
    return { ok: false, code: LOKAL_CODES.PLAUSIBILITAET, fehler: pruefung.fehler };
  }
  if (pruefung.datenabgrenzung && pruefung.datenabgrenzung.historischTage > 0 && o.historischAlsArchivBestaetigt !== true) {
    return {
      ok: false,
      code: LOKAL_CODES.RUECKWIRKUNG,
      datum: pruefung.datenabgrenzung.grenzDatum,
      fehler: ["Historische Plandaten älter als 24 Monate sind von Ist-Daten getrennt und dürfen nicht still übernommen werden."],
    };
  }
  if (o.hinweiseBestaetigt === false && (pruefung.warnungen.length > 0 || pruefung.unsichereZellen > 0)) {
    return { ok: false, code: LOKAL_CODES.NICHT_BESTAETIGT, fehler: ["Offene Prüfhinweise oder Konflikte müssen ausdrücklich bestätigt werden."] };
  }
  const geschuetzt = geschuetzteMonateErmitteln(mandant, o.geschuetzteMonate);
  let minDatum = null;
  let maxDatum = null;
  for (const z of entwurf.zuordnungen) {
    const mon = z.datum.slice(0, 7);
    if (geschuetzt.has(mon)) {
      return {
        ok: false,
        code: LOKAL_CODES.RUECKWIRKUNG,
        monat: mon,
        fehler: [`Monat ${mon} ist abgeschlossen, freigegeben oder veröffentlicht.`],
      };
    }
    if (minDatum === null || z.datum < minDatum) minDatum = z.datum;
    if (maxDatum === null || z.datum > maxDatum) maxDatum = z.datum;
  }
  const alt = istObjekt(mandant && mandant.abweichungen) ? mandant.abweichungen : {};
  if (o.ueberschreibeGeschuetzte !== true && minDatum && maxDatum && istObjekt(mandant)) {
    const schutz = geschuetzteStellen(mandant, minDatum, maxDatum);
    for (const z of entwurf.zuordnungen) {
      const pid = String(z.personId);
      const key = `${pid}|${z.datum}`;
      if (alt[key] === z.dienstId) continue;
      if (schutz.genehmigteTausche.get(pid)?.has(z.datum)) {
        return {
          ok: false,
          code: LOKAL_CODES.RUECKWIRKUNG,
          datum: z.datum,
          fehler: [`Genehmigter Diensttausch am ${z.datum} ist vor Überschreibung geschützt.`],
        };
      }
      if ((schutz.abwesenheiten.get(pid) || []).some((a) => a.von <= z.datum && a.bis >= z.datum)) {
        return {
          ok: false,
          code: LOKAL_CODES.RUECKWIRKUNG,
          datum: z.datum,
          fehler: [`Aktive Abwesenheit am ${z.datum} ist vor Überschreibung geschützt.`],
        };
      }
    }
  }
  const abweichungenNeu = { ...alt };
  const gesetztMehrfach = new Set();
  let geaenderteEintraege = 0;
  let uebersprungen = 0;
  for (const z of entwurf.zuordnungen) {
    const key = `${z.personId}|${z.datum}`;
    if (gesetztMehrfach.has(key)) {
      uebersprungen += 1;
      continue;
    }
    gesetztMehrfach.add(key);
    if (abweichungenNeu[key] === z.dienstId) {
      uebersprungen += 1;
      continue;
    }
    abweichungenNeu[key] = z.dienstId;
    geaenderteEintraege += 1;
  }
  return Object.freeze({
    ok: true,
    abweichungenNeu,
    geaenderteEintraege,
    uebersprungen,
    warnungen: pruefung.warnungen,
    ...(pruefung.datenabgrenzung ? { datenabgrenzung: pruefung.datenabgrenzung } : {}),
    ...(Array.isArray(pruefung.konflikte) && pruefung.konflikte.length > 0 ? { konflikte: pruefung.konflikte } : {}),
  });
}

const MAX_VORSCHAU_ZEILEN = 15;
const MAX_ZUORDNUNG_VORSCHAU = 50;

function fehlerCodeExtrahieren(eintrag) {
  const s = String(eintrag ?? "");
  const idx = s.indexOf(":");
  const praefix = idx > 0 ? s.slice(0, idx) : s;
  return /^[A-Z_]{3,40}$/.test(praefix) ? praefix : "HINWEIS";
}

/**
 * Erstellt eine geschwärzte Vorschau aus einer erkannten Tabelle (ohne Klarnamen,
 * Personalnummern, E-Mails, IBANs oder Telefonnummern in der Rückgabe).
 * @param {{ kopfzeile?: string[], zeilen?: string[][] } | null} tabelle
 * @param {any} mandant
 * @param {{ maxZeilen?: number, klarnamen?: string[], rohtext?: string }} [opt]
 */
export function schwaerzeTabellenVorschau(tabelle, mandant, opt = {}) {
  const o = istObjekt(opt) ? opt : {};
  const maxZeilen = Number.isInteger(o.maxZeilen) && o.maxZeilen >= 1 && o.maxZeilen <= 50
    ? o.maxZeilen
    : MAX_VORSCHAU_ZEILEN;
  const personen = Array.isArray(mandant && mandant.personen) ? mandant.personen.filter(istObjekt) : [];
  const rohZeilen = [];
  let abwesenheitErsetzt = 0;
  const personenSpalten = new Set();
  const erkanntePersonenWerte = [];
  if (tabelle && Array.isArray(tabelle.kopfzeile) && tabelle.kopfzeile.length > 0) {
    tabelle.kopfzeile.forEach((k, idx) => {
      const kn = normText(k);
      if (PERSONEN_SCHWAERZ_KOPF_SET.has(kn)) personenSpalten.add(idx);
    });
    rohZeilen.push(tabelle.kopfzeile.join(" | "));
  }
  if (tabelle && Array.isArray(tabelle.zeilen)) {
    for (let i = 0; i < Math.min(tabelle.zeilen.length, maxZeilen); i += 1) {
      const z = tabelle.zeilen[i];
      if (Array.isArray(z)) {
        const zBereinigt = z.map((zelle, cIdx) => {
          if (personenSpalten.has(cIdx)) {
            const wert = String(zelle ?? "").trim();
            const istBekanntesInitial = /^[A-ZÄÖÜ]\.\s+\S+$/u.test(wert)
              && schwaerzeKlarnamenText(wert, { personen, einzelNachname: true }).angewandt;
            if (wert.length >= 3 && !SUMMENZEILE_PERSON_RE.test(wert) && !istBekanntesInitial) {
              erkanntePersonenWerte.push(wert);
            }
            return zelle;
          }
          if (istAbwesenheitOderGesundheit(zelle)) {
            abwesenheitErsetzt += 1;
            return ABWESENHEIT_TEXT;
          }
          return zelle;
        });
        rohZeilen.push(zBereinigt.join(" | "));
      }
    }
  }
  if (rohZeilen.length === 0 && typeof o.rohtext === "string" && o.rohtext.trim().length > 0) {
    const split = o.rohtext.replace(/\r\n/g, "\n").split("\n").map((z) => z.trim()).filter(Boolean);
    for (let i = 0; i < Math.min(split.length, maxZeilen); i += 1) {
      const teile = split[i].split(/(\s*\|\s*|;|\t)/);
      const spaltenAnzahl = Math.ceil(teile.length / 2);
      const zeileBereinigt = teile.map((teil, tIdx) => {
        if (tIdx % 2 === 1) return teil;
        const spIdx = tIdx / 2;
        const istInitialName = spaltenAnzahl > 1 && spIdx === 0 && /^[A-ZÄÖÜ]\.\s+\p{L}/u.test(teil.trim());
        if (istInitialName) return teil;
        if (istAbwesenheitOderGesundheit(teil)) {
          abwesenheitErsetzt += 1;
          return ABWESENHEIT_TEXT;
        }
        return teil;
      }).join("");
      rohZeilen.push(zeileBereinigt);
    }
  }
  /* Strukturierte Kennungen zuerst via textSchwaerzen() (inkl. NFKC/\p{Cf}-Normalisierung,
     verschleierte E-Mails, IBAN mod-97, SVNR, Steuer-ID, DOB, gelabelte PNR, Telefon),
     danach Klarnamen-/unlabelte PNR-Schwärzung mit geschützten Platzhaltern. */
  const kategorien = { klarnamen: 0, personalnummer: 0, email: 0, iban: 0, telefon: 0 };
  if (abwesenheitErsetzt > 0) kategorien.abwesenheit = abwesenheitErsetzt;
  let ersatzAnzahl = abwesenheitErsetzt;
  const vorbereitet = [];
  const fehlerIndices = new Set();
  for (let i = 0; i < rohZeilen.length; i += 1) {
    const ts = textSchwaerzen(rohZeilen[i]);
    if (!ts.ok) {
      ersatzAnzahl += 1;
      fehlerIndices.add(i);
      vorbereitet.push("[ENTFERNT]");
      continue;
    }
    if (ts.geaendert) {
      ersatzAnzahl += ts.anzahl;
      kategorien.email += ts.treffer.email;
      kategorien.iban += ts.treffer.iban;
      kategorien.telefon += ts.treffer.telefon;
      kategorien.personalnummer += ts.treffer.personalnummer;
      if (ts.treffer.svnr > 0) kategorien.svnr = (kategorien.svnr || 0) + ts.treffer.svnr;
      if (ts.treffer.steuerId > 0) kategorien.steuerId = (kategorien.steuerId || 0) + ts.treffer.steuerId;
      if (ts.treffer.geburtsdatum > 0) kategorien.geburtsdatum = (kategorien.geburtsdatum || 0) + ts.treffer.geburtsdatum;
    }
    vorbereitet.push(ts.text);
  }
  const schw = schwaerzeKlarnamenListe(vorbereitet, {
    personen,
    klarnamen: [
      ...(Array.isArray(o.klarnamen) ? o.klarnamen : []),
      ...erkanntePersonenWerte,
    ],
    einzelNachname: true,
  });
  kategorien.klarnamen += schw.kategorien.klarnamen;
  kategorien.personalnummer += schw.kategorien.personalnummer;
  kategorien.email += schw.kategorien.email;
  kategorien.iban += schw.kategorien.iban;
  kategorien.telefon += schw.kategorien.telefon;
  ersatzAnzahl += schw.ersatzAnzahl;
  const endZeilen = schw.ok
    ? schw.texte.map((z, i) => (fehlerIndices.has(i) ? "[ENTFERNT]" : z))
    : rohZeilen.map(() => "[ENTFERNT]");
  if (!schw.ok && rohZeilen.length > 0) ersatzAnzahl += rohZeilen.length;
  return Object.freeze({
    angewandt: ersatzAnzahl > 0,
    ersatzAnzahl,
    kategorien: Object.freeze(kategorien),
    vorschauZeilen: Object.freeze(endZeilen),
    gekuerzt: schw.gekuerzt || (tabelle && Array.isArray(tabelle.zeilen) ? tabelle.zeilen.length > maxZeilen : false),
  });
}

/**
 * Entfernt Klarnamen/Rohcodes aus Plausibilitätsbefunden für die HTTP-Ausgabe.
 * @param {ReturnType<typeof pruefeAltplanPlausibilitaet>} plausibilitaet
 */
export function sanitierePlausibilitaetFuerAntwort(plausibilitaet) {
  if (!istObjekt(plausibilitaet)) {
    return Object.freeze({
      plausibel: false,
      fehlerAnzahl: 1,
      warnungenAnzahl: 0,
      fehlerCodes: Object.freeze(["ENTWURF_UNGUELTIG"]),
      warnungCodes: Object.freeze([]),
      gepruefteZellen: 0,
      unsichereZellen: 0,
    });
  }
  const fehlerListe = Array.isArray(plausibilitaet.fehler) ? plausibilitaet.fehler : [];
  const warnListe = Array.isArray(plausibilitaet.warnungen) ? plausibilitaet.warnungen : [];
  return Object.freeze({
    plausibel: plausibilitaet.plausibel === true,
    fehlerAnzahl: fehlerListe.length,
    warnungenAnzahl: warnListe.length,
    fehlerCodes: Object.freeze([...new Set(fehlerListe.map(fehlerCodeExtrahieren))]),
    warnungCodes: Object.freeze([...new Set(warnListe.map(fehlerCodeExtrahieren))]),
    ...(Array.isArray(plausibilitaet.konflikte) && plausibilitaet.konflikte.length > 0
      ? { konflikteAnzahl: plausibilitaet.konflikte.length }
      : {}),
    ...(istObjekt(plausibilitaet.datenabgrenzung) ? { datenabgrenzung: Object.freeze({ ...plausibilitaet.datenabgrenzung }) } : {}),
    ...(istObjekt(plausibilitaet.klaerungspflicht)
      ? {
        klaerungspflicht: Object.freeze({
          erforderlich: plausibilitaet.klaerungspflicht.erforderlich === true,
          gruende: Object.freeze(Array.isArray(plausibilitaet.klaerungspflicht.gruende) ? [...plausibilitaet.klaerungspflicht.gruende] : []),
        }),
      }
      : {}),
    gepruefteZellen: Number.isInteger(plausibilitaet.gepruefteZellen) ? plausibilitaet.gepruefteZellen : 0,
    unsichereZellen: Number.isInteger(plausibilitaet.unsichereZellen) ? plausibilitaet.unsichereZellen : 0,
  });
}

/**
 * Vollständige lokale 0-€-Verarbeitung eines bereits strukturgeprüften Dokuments:
 * Extraktion (CSV/XLSX/Text-PDF/Bild, optional ergänzt um validiertes OCR-Sidecar-Ergebnis)
 * → Tabellenstruktur → Klarnamen-Schwärzung → Zuordnungsentwurf → Plausibilitätsprüfung.
 * Mutiert `mandant` niemals.
 * @param {{
 *   mime: string,
 *   bytes: Buffer | Uint8Array,
 *   mandant: any,
 *   monat?: string | null,
 *   klarnamen?: string[],
 *   ocrErgebnis?: { format?: "tsv" | "text", inhalt?: string, quelle?: string } | null,
 * }} eingabe
 */
export function verarbeiteAltplanDokumentLokal(eingabe) {
  const e = istObjekt(eingabe) ? eingabe : {};
  const { mime, bytes, mandant, monat = null, klarnamen = [], ocrErgebnis = null } = e;
  const eingabeGueltig = typeof mime === "string"
    && bytes instanceof Uint8Array
    && Number.isSafeInteger(bytes.length)
    && bytes.length >= 1
    && bytes.length <= LOKAL_BYTES_MAX;
  const monatNorm = typeof monat === "string" && MONAT_MUSTER.test(monat) ? monat : null;

  if (!eingabeGueltig) {
    const leerHash = entwurfHashBerechnen({
      monat: monatNorm,
      zuordnungen: [],
      unbekanntePersonen: [],
      mehrdeutigePersonen: [],
      unbekannteDienste: [],
      ungueltigeDaten: [],
    });
    const plausibilitaet = sanitierePlausibilitaetFuerAntwort(null);
    return Object.freeze({
      verarbeitungsweg: "lokal_0eur",
      keineExterneUebertragung: true,
      monatsbudget: 0,
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      quelle: null,
      format: null,
      spaltenAnzahl: 0,
      zeilenAnzahl: 0,
      hatTextlayer: null,
      metadatenBereinigt: null,
      entfernteMetadaten: null,
      vorschauHash: leerHash,
      zuordnungenAnzahl: 0,
      zuordnungenVorschau: Object.freeze([]),
      spalten: Object.freeze([]),
      unbekanntePersonenAnzahl: 0,
      mehrdeutigePersonenAnzahl: 0,
      unbekannteDiensteAnzahl: 0,
      mehrdeutigeDiensteAnzahl: 0,
      ungueltigeDatenAnzahl: 0,
      doppelteDatenAnzahl: 0,
      plausibel: false,
      fehlerAnzahl: plausibilitaet.fehlerAnzahl,
      warnungenAnzahl: 0,
      plausibilitaet,
      schwaerzung: Object.freeze({
        angewandt: false,
        ersatzAnzahl: 0,
        kategorien: Object.freeze({ klarnamen: 0, personalnummer: 0, email: 0, iban: 0, telefon: 0 }),
        vorschauZeilen: Object.freeze([]),
        gekuerzt: false,
      }),
      xlsxHinweise: null,
      neutralisierteFormeln: 0,
      gekuerzt: false,
      zuordnungenGekuerzt: false,
      hinweise: Object.freeze(["Dokumenteingabe konnte lokal nicht ausgewertet werden."]),
      uebernahmeModus: "nur_vorschau",
      ueberschreibtProduktivplan: false,
    });
  }

  const extr = extrahiereLokalDokument({ mime, bytes });
  const erg = extr.ergebnis || {};
  const personen = Array.isArray(mandant && mandant.personen) ? mandant.personen.filter(istObjekt) : [];

  let tabelle = null;
  let rohtext = "";
  let quelle = typeof erg.quelle === "string" ? erg.quelle : null;
  let format = typeof erg.format === "string" ? erg.format : null;
  const hinweise = Array.isArray(erg.hinweise) ? [...erg.hinweise] : [];

  const ocrFormat = istObjekt(ocrErgebnis) ? eigen(ocrErgebnis, "format") : null;
  const ocrInhalt = istObjekt(ocrErgebnis) ? eigen(ocrErgebnis, "inhalt") : null;
  const ocrGueltig = (ocrFormat === "tsv" || ocrFormat === "text")
    && typeof ocrInhalt === "string"
    && !ocrInhalt.includes("\0")
    && ocrInhalt.trim().length > 0;
  let farbhinweise = istObjekt(erg.farbhinweise) ? erg.farbhinweise : null;
  if (!farbhinweise && ocrGueltig && istObjekt(eigen(ocrErgebnis, "farbhinweise"))) {
    farbhinweise = eigen(ocrErgebnis, "farbhinweise");
  } else if (ocrGueltig && istObjekt(eigen(ocrErgebnis, "farbhinweise")) && (!farbhinweise || !farbhinweise.verfuegbar)) {
    farbhinweise = eigen(ocrErgebnis, "farbhinweise");
  }
  if (farbhinweise && !Object.hasOwn(farbhinweise, "koordinatenRaum")) {
    const pngMasse = mime === "image/png" ? pngMasseAusHeader(bytes) : null;
    farbhinweise = Object.freeze({
      ...farbhinweise,
      koordinatenRaum: "original",
      ...(pngMasse && !Object.hasOwn(farbhinweise, "originalGroesse")
        ? { originalGroesse: Object.freeze({ breite: pngMasse.breite, hoehe: pngMasse.hoehe }) }
        : {}),
    });
  }

  let extraNeutralisierteFormeln = 0;
  const neutralisiereTabelleZellen = (tab) => {
    if (!tab || !Array.isArray(tab.kopfzeile)) return tab;
    const kopfzeile = tab.kopfzeile.map((z) => {
      const ber = neutralisiereFormel(z);
      if (ber.neutralisiert) extraNeutralisierteFormeln += 1;
      return ber.wert;
    });
    const zeilen = Array.isArray(tab.zeilen)
      ? tab.zeilen.map((r) => (Array.isArray(r)
        ? r.map((z) => {
          const ber = neutralisiereFormel(z);
          if (ber.neutralisiert) extraNeutralisierteFormeln += 1;
          return ber.wert;
        })
        : r))
      : [];
    return { ...tab, kopfzeile, zeilen };
  };

  if (extr.art === "tabelle") {
    tabelle = erg;
  } else if (extr.art === "text") {
    rohtext = typeof erg.inhalt === "string" ? erg.inhalt : "";
    if (erg.hatTextlayer && rohtext.trim().length > 0) {
      tabelle = neutralisiereTabelleZellen(erkenneTabellenStruktur({ format: "text", inhalt: rohtext, monat: monatNorm }));
    } else if (!erg.hatTextlayer && erg.quelle !== "pdf_ungueltig" && ocrGueltig) {
      rohtext = ocrInhalt;
      tabelle = neutralisiereTabelleZellen(erkenneTabellenStruktur({ format: ocrFormat, inhalt: ocrInhalt, monat: monatNorm }));
      quelle = eigen(ocrErgebnis, "quelle") === "gemischt_pdf"
        ? "gemischt_pdf"
        : (eigen(ocrErgebnis, "quelle") === "pdftotext_bbox" ? "pdftotext_bbox" : "ocr_sidecar");
      format = ocrFormat;
      for (let i = hinweise.length - 1; i >= 0; i -= 1) {
        if (hinweise[i].includes("Poppler-/Tesseract")) hinweise.splice(i, 1);
      }
      hinweise.push("Scan-PDF wurde lokal über den isolierten OCR-Sidecar ausgewertet.");
    }
  } else if (extr.art === "bild" && ocrGueltig) {
    rohtext = ocrInhalt;
    tabelle = neutralisiereTabelleZellen(erkenneTabellenStruktur({ format: ocrFormat, inhalt: ocrInhalt, monat: monatNorm }));
    quelle = "ocr_sidecar";
    format = ocrFormat;
    for (let i = hinweise.length - 1; i >= 0; i -= 1) {
      if (hinweise[i].includes("Tesseract-Installation nötig") || hinweise[i].includes("nur lokaler ocr-lokal-Sidecar")) {
        hinweise.splice(i, 1);
      }
    }
    hinweise.push(
      erg.metadatenBereinigt === true
        ? "Bild lokal geprüft, Metadaten bereinigt und über den isolierten OCR-Sidecar ausgewertet."
        : (erg.metadatenGrund === "SIDECAR_KONVERTIERUNG"
          ? "Bild lokal strukturgeprüft; Konvertierung, Metadaten-Verwerfung und Texterkennung erfolgten im isolierten lokalen OCR-Sidecar (tmpfs)."
          : "Bild lokal strukturgeprüft und über den isolierten OCR-Sidecar ausgewertet."),
    );
  }
  if (extraNeutralisierteFormeln > 0) {
    hinweise.push(`${extraNeutralisierteFormeln} potenzielle Formelzelle(n) wurden als Text neutralisiert.`);
  }
  const bildQualitaetRoh = (tabelle && istObjekt(tabelle.bildQualitaet))
    ? tabelle.bildQualitaet
    : (ocrGueltig && istObjekt(eigen(ocrErgebnis, "bildQualitaet")) ? eigen(ocrErgebnis, "bildQualitaet") : null);
  const ocrOffene = ocrGueltig && Array.isArray(eigen(ocrErgebnis, "offeneAusschnitte"))
    ? eigen(ocrErgebnis, "offeneAusschnitte").filter(istObjekt).slice(0, MAX_SCHWACHE_REGIONEN)
    : null;
  const bildQualitaet = bildQualitaetRoh && ocrOffene && ocrOffene.length > 0
    ? Object.freeze({
      ...bildQualitaetRoh,
      offeneAusschnitte: Object.freeze(ocrOffene.map((a) => Object.freeze({
        seite: Number.isInteger(a.seite) ? a.seite : 1,
        zeile: Number.isInteger(a.zeile) ? a.zeile : null,
        spalte: Number.isInteger(a.spalte) ? a.spalte : null,
        bbox: Array.isArray(a.bbox) && a.bbox.length === 4 ? a.bbox : null,
        koordinatenRaum: "original",
        grund: typeof a.grund === "string" ? a.grund : "niedrige_konfidenz",
        konfidenz: typeof a.konfidenz === "number" && Number.isFinite(a.konfidenz) ? a.konfidenz : null,
        alternativeSegmentierung: a.alternativeSegmentierung === "versucht_offen" || a.alternativeSegmentierung === "verbessert"
          ? a.alternativeSegmentierung
          : "nicht_verfuegbar",
        ...(typeof a.abbruchGrund === "string" ? { abbruchGrund: a.abbruchGrund } : {}),
        status: a.status === "verbessert" ? "verbessert" : "offen",
      }))),
    })
    : bildQualitaetRoh;
  if (bildQualitaet && typeof bildQualitaet.fehlendeBereicheHinweis === "string" && bildQualitaet.fehlendeBereicheHinweis) {
    hinweise.push(bildQualitaet.fehlendeBereicheHinweis);
  }

  const hatTabelle = !!tabelle && Array.isArray(tabelle.kopfzeile) && tabelle.kopfzeile.length > 0;
  const entwurf = hatTabelle
    ? zuordnenDienstplanEntwurf(tabelle, mandant, { monat: monatNorm })
    : {
      monat: monatNorm,
      spalten: [],
      zuordnungen: [],
      unbekanntePersonen: [],
      mehrdeutigePersonen: [],
      unbekannteDienste: [],
      mehrdeutigeDienste: [],
      ungueltigeDaten: [],
      doppelteDaten: [],
      quellreferenzen: [],
      quellreferenzenGekuerzt: false,
      zellenStatusZaehler: {
        leer: 0,
        dienstfrei: 0,
        abwesenheit: 0,
        nicht_sichtbar: 0,
        nicht_lesbar: 0,
        zugeordnet: 0,
        unbekannter_code: 0,
      },
      vorschauHash: entwurfHashBerechnen({
        monat: monatNorm,
        zuordnungen: [],
        unbekanntePersonen: [],
        mehrdeutigePersonen: [],
        unbekannteDienste: [],
        ungueltigeDaten: [],
      }),
    };
  /* Unbekannte/mehrdeutige Namen aus Spalte 0 werden VOR jeder Vorschau-Ausgabe mitgeschwärzt. */
  const alleKlarnamen = [
    ...(Array.isArray(klarnamen) ? klarnamen : []),
    ...entwurf.unbekanntePersonen,
    ...entwurf.mehrdeutigePersonen,
  ];
  const schwaerzung = schwaerzeTabellenVorschau(tabelle, mandant, { rohtext, klarnamen: alleKlarnamen });
  const eingabeUngueltig = extr.art === "unbekannt" || extr.art === "bild_nicht_dekodierbar" || erg.quelle === "pdf_ungueltig";
  const plausRoh = eingabeUngueltig
    ? null
    : pruefeAltplanPlausibilitaet(entwurf, mandant);
  const plausibilitaet = sanitierePlausibilitaetFuerAntwort(plausRoh);
  const zuordnungenGekuerzt = entwurf.zuordnungen.length > MAX_ZUORDNUNG_VORSCHAU;
  const quelleGekuerzt = erg.gekuerzt === true;
  const strukturGekuerzt = !!(tabelle && tabelle.gekuerzt === true);
  if (zuordnungenGekuerzt) {
    hinweise.push(`Zuordnungsvorschau zeigt die ersten ${MAX_ZUORDNUNG_VORSCHAU} von ${entwurf.zuordnungen.length} Einträgen.`);
  }
  if (schwaerzung.gekuerzt && !quelleGekuerzt) {
    hinweise.push("Tabellenvorschau zeigt einen begrenzten Ausschnitt der Zeilen.");
  }
  if (strukturGekuerzt && !quelleGekuerzt) {
    hinweise.push("Erkannte Tabellenstruktur wurde auf die lokale Spaltengrenze begrenzt.");
  }
  const verwechslungsHinweiseSanitiert = Array.isArray(entwurf.verwechslungsHinweise)
    ? entwurf.verwechslungsHinweise.slice(0, MAX_VERWECHSLUNGEN).map((v) => Object.freeze({
      typ: v.typ,
      paare: Object.freeze(Array.isArray(v.paare) ? v.paare.filter((p) => /^(?:O\/0|I\/1|S\/5)$/.test(String(p))) : []),
      seite: Number.isInteger(v.seite) ? v.seite : null,
      zeile: Number.isInteger(v.zeile) ? v.zeile : null,
      spalte: Number.isInteger(v.spalte) ? v.spalte : null,
      bbox: Array.isArray(v.bbox) ? v.bbox : null,
      koordinatenRaum: "original",
      mehrdeutig: v.mehrdeutig === true,
      grund: typeof v.grund === "string" ? v.grund : "lookalike_hinweis",
      automatischKorrigiert: false,
    }))
    : [];
  if (verwechslungsHinweiseSanitiert.length > 0) {
    hinweise.push("Mögliche OCR-Verwechslungen (O/0, I/1, S/5) erkannt. Werte wurden nicht automatisch korrigiert und müssen manuell geprüft werden.");
  }
  const gekuerzt = Boolean(quelleGekuerzt || strukturGekuerzt || schwaerzung.gekuerzt || zuordnungenGekuerzt || entwurf.verwechslungsHinweiseGekuerzt);

  let xlsxHinweise = null;
  if (erg.xlsxHinweise && istObjekt(erg.xlsxHinweise)) {
    const blattSchw = schwaerzeKlarnamenListe(
      Array.isArray(erg.xlsxHinweise.blaetter) ? erg.xlsxHinweise.blaetter : [],
      { personen, klarnamen: alleKlarnamen, einzelNachname: true },
    );
    const blattTexte = blattSchw.ok
      ? blattSchw.texte.map((name) => {
        const ts = textSchwaerzen(name);
        return ts.ok ? ts.text : "[ENTFERNT]";
      })
      : [];
    xlsxHinweise = Object.freeze({
      blaetter: Object.freeze(blattTexte),
      blattAnzahl: Number.isInteger(erg.xlsxHinweise.blattAnzahl) ? erg.xlsxHinweise.blattAnzahl : 0,
      zeilenGesamt: Number.isInteger(erg.xlsxHinweise.zeilenGesamt) ? erg.xlsxHinweise.zeilenGesamt : 0,
      formelAnzahl: Number.isInteger(erg.xlsxHinweise.formelAnzahl) ? erg.xlsxHinweise.formelAnzahl : 0,
      nurHinweise: erg.xlsxHinweise.nurHinweise === true,
    });
  }

  return Object.freeze({
    verarbeitungsweg: "lokal_0eur",
    keineExterneUebertragung: true,
    monatsbudget: 0,
    pruefart: PRUEFART_LOKAL_STRUKTUR,
    clamavAktiv: false,
    quelle,
    format,
    spaltenAnzahl: tabelle && Number.isInteger(tabelle.spaltenAnzahl) ? tabelle.spaltenAnzahl : 0,
    zeilenAnzahl: tabelle && Array.isArray(tabelle.zeilen) ? tabelle.zeilen.length : 0,
    hatTextlayer: extr.art === "text" ? erg.hatTextlayer === true : null,
    hatBildobjekte: extr.art === "text" ? erg.hatBildobjekte === true : null,
    istGemischtesPdf: extr.art === "text" ? erg.istGemischtesPdf === true : null,
    metadatenBereinigt: extr.art === "bild" ? erg.metadatenBereinigt === true : null,
    entfernteMetadaten: extr.art === "bild" && erg.entfernteMetadaten ? erg.entfernteMetadaten : null,
    farbhinweise,
    bildQualitaet,
    vorschauHash: entwurf.vorschauHash,
    zuordnungenAnzahl: entwurf.zuordnungen.length,
    zuordnungenVorschau: Object.freeze(
      entwurf.zuordnungen.slice(0, MAX_ZUORDNUNG_VORSCHAU).map((z) => Object.freeze({
        personId: z.personId,
        datum: z.datum,
        dienstId: z.dienstId,
        status: z.status,
        ...(typeof z.beginn === "string" ? { beginn: z.beginn } : {}),
        ...(typeof z.ende === "string" ? { ende: z.ende } : {}),
        ...(typeof z.ueberMitternacht === "boolean" ? { ueberMitternacht: z.ueberMitternacht } : {}),
        ...(Number.isInteger(z.endTagOffset) ? { endTagOffset: z.endTagOffset } : {}),
        ...(typeof z.endDatum === "string" ? { endDatum: z.endDatum } : {}),
        ...(Number.isInteger(z.dauerMinuten) ? { dauerMinuten: z.dauerMinuten } : {}),
        ...(Number.isInteger(z.pause) ? { pause: z.pause } : {}),
        ...(z.geteilt === true ? { geteilt: true } : {}),
        ...(z.zeitAbweichung === true ? { zeitAbweichung: true } : {}),
        ...(z.pausenAbweichung === true ? { pausenAbweichung: true } : {}),
        ...(z.doppeltePersonenZeile === true ? { doppeltePersonenZeile: true } : {}),
        ...(z.personSchreibvariante === true ? { personSchreibvariante: true } : {}),
        ...(z.quellreferenz ? { quellreferenz: Object.freeze(z.quellreferenz) } : {}),
        ...(z.ocrVerwechslung === true ? { ocrVerwechslung: true } : {}),
        pruefungErforderlich: z.pruefungErforderlich === true,
        konfidenz: z.konfidenz,
      })),
    ),
    verwechslungsHinweise: Object.freeze(verwechslungsHinweiseSanitiert),
    verwechslungsHinweiseAnzahl: Array.isArray(entwurf.verwechslungsHinweise) ? entwurf.verwechslungsHinweise.length : 0,
    ...(bildQualitaet && Array.isArray(bildQualitaet.offeneAusschnitte) ? { offeneAusschnitte: bildQualitaet.offeneAusschnitte } : {}),
    quellreferenzen: Object.freeze(
      entwurf.quellreferenzen.slice(0, MAX_QUELLREFERENZEN_VORSCHAU).map((r) => Object.freeze(r)),
    ),
    quellreferenzenAnzahl: entwurf.quellreferenzen.length,
    quellreferenzenGekuerzt: Boolean(entwurf.quellreferenzenGekuerzt || entwurf.quellreferenzen.length > MAX_QUELLREFERENZEN_VORSCHAU),
    zellenStatusZaehler: Object.freeze({ ...entwurf.zellenStatusZaehler }),
    spalten: Object.freeze([...entwurf.spalten]),
    unbekanntePersonenAnzahl: entwurf.unbekanntePersonen.length,
    mehrdeutigePersonenAnzahl: entwurf.mehrdeutigePersonen.length,
    unbekannteDiensteAnzahl: entwurf.unbekannteDienste.length,
    mehrdeutigeDiensteAnzahl: Array.isArray(entwurf.mehrdeutigeDienste) ? entwurf.mehrdeutigeDienste.length : 0,
    ungueltigeDatenAnzahl: entwurf.ungueltigeDaten.length,
    doppelteDatenAnzahl: Array.isArray(entwurf.doppelteDaten) ? entwurf.doppelteDaten.length : 0,
    plausibel: plausibilitaet.plausibel,
    fehlerAnzahl: plausibilitaet.fehlerAnzahl,
    warnungenAnzahl: plausibilitaet.warnungenAnzahl,
    plausibilitaet,
    schwaerzung,
    xlsxHinweise,
    neutralisierteFormeln: (Number.isInteger(erg.neutralisierteFormeln) ? erg.neutralisierteFormeln : 0) + extraNeutralisierteFormeln,
    gekuerzt,
    zuordnungenGekuerzt,
    hinweise: Object.freeze(hinweise),
    datenschutzHinweis: ALTPLAN_DATENSCHUTZ_HINWEIS,
    uebernahmeModus: "nur_vorschau",
    ueberschreibtProduktivplan: false,
  });
}
