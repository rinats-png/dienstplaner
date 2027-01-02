/* ==========================================================================
   INTELLIGENCE — F7A: GELESENE TABELLE → ZEILEN DER VORSCHAU (WP-I19 Teil 2)

   Eingabe: die Zellen EINES Tabellenblatts, wie sie der Import-Parser liefert (parser.mjs, `blaetter[].zeilen`). Ausgabe: genau die
   Zeilenform von `altplanVorschau`. Rein deterministisch: kein Modell, kein Netz, keine Datei, nichts gespeichert oder protokolliert.

   Zwei Aufbauten:
     liste   Person | Datum | Schichtkürzel [| Beginn | Ende]           eine Zeile je Dienst
     matrix  Person | 01.11.2026 | 02.11.2026 | …                       eine Spalte je Tag, leere Zelle = keine Angabe

   Nichts wird geraten: unbekannter oder mehrdeutiger Kopf, fehlendes Jahr, doppelte Tagesspalte oder mehr Zeilen als die Vorschau
   nimmt → „nicht_erkannt“ (nie ein abgeschnittenes Teilergebnis). Eine einzelne unlesbare Zeile wird mit Zeilennummer und Grund
   gemeldet. Die Antwort „nicht_erkannt“ und die Meldungen tragen keine Zellinhalte.
   ========================================================================== */
import { createHash } from "node:crypto";
import { zellText, datumAusZelle, kopfNormalisieren, FELD_SYNONYME, personAbgleichen } from "../../import/personen.mjs";
import { ALTPLAN_GRENZEN, ABWESENHEIT_HINWEIS } from "./altplan.mjs";
import { norm as bezNorm, abwesend } from "../../bezeichnungen.mjs";
import { DIENSTFREI_MARKER, FEIERTAG_MARKER, istAbwesenheitsHinweis, erkenneQualifikationsMarker } from "../../import/altplan-modell.mjs";

export const KOPF_SUCHE = 40; // Titel-/Legendenzeilen vor dem Kopf (einheitlich mit altplanStrukturAusTabelle & Maskierung)
const SYN = Object.freeze({
  personalnummer: [...FELD_SYNONYME.personalnummer, "manr", "personalid", "mitarbeiterid"],
  vorname: [...FELD_SYNONYME.vorname, "vorn"],
  nachname: [...FELD_SYNONYME.nachname.filter((s) => s !== "name"), "nachn"],
  name: ["name", "mitarbeiter", "mitarbeiterin", "mitarbeitende", "mitarbeiterinnen", "person", "vollname", "beschaeftigte", "beschaeftigter", "nachnamevorname", "vornameundnachname", "namevorname"],
  datum: ["datum", "dienstdatum", "kalendertag", "tag", "date", "einsatzdatum", "schichtdatum", "arbeitstag"],
  kuerzel: ["kuerzel", "dienst", "schicht", "dienstart", "schichtkuerzel", "dienstkuerzel", "schichtart", "schichtcode", "dienstcode"],
  beginn: ["beginn", "von", "start", "dienstbeginn", "schichtbeginn", "arbeitsbeginn", "startzeit", "uhrzeitvon"],
  ende: ["ende", "bis", "dienstende", "schichtende", "arbeitsende", "endzeit", "uhrzeitbis"],
  pause: ["pause", "pausen", "pausenzeit", "ruhepause", "pausendauer", "pausemin", "pauseminuten", "pausenminuten"],
});
export const ALTPLAN_SYN = SYN;
const PERSONENFELDER = ["personalnummer", "vorname", "nachname", "name"];
const TAG_OHNE_JAHR = /^(\d{1,2})\.(\d{1,2})\.$/;
const TAG_ZWEISTELLIG_OHNE_PUNKT = /^(\d{1,2})\.(0[1-9]|1[0-2])$/;
const TAG_DE_MONAT_OHNE_JAHR = /^(\d{1,2})\.\s*(jan(?:uar|\.)?|j(?:ä|ae|a)n(?:ner|\.)?|feb(?:ruar|\.)?|m(?:ä|ae)r(?:z|\.)?|mrz\.?|mar\.?|apr(?:il|\.)?|mai\.?|jun(?:i|\.)?|jul(?:i|\.)?|aug(?:ust|\.)?|sep(?:t(?:ember|\.)?|\.)?|okt(?:ober|\.)?|nov(?:ember|\.)?|dez(?:ember|\.)?)$/i;
const MONAT_OHNE_JAHR_MAP = Object.freeze({
  jan: 1, januar: 1, jaen: 1, janner: 1, jaenner: 1,
  feb: 2, februar: 2,
  mar: 3, maer: 3, mrz: 3, marz: 3, maerz: 3,
  apr: 4, april: 4,
  mai: 5,
  jun: 6, juni: 6,
  jul: 7, juli: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  okt: 10, oktober: 10,
  nov: 11, november: 11,
  dez: 12, dezember: 12,
});
export function tagMonatOhneJahrLesen(datumText) {
  const s = String(datumText ?? "").normalize("NFC").trim();
  if (!s) return null;
  const m1 = TAG_OHNE_JAHR.exec(s);
  if (m1) return { tag: Number(m1[1]), monat: Number(m1[2]) };
  const m2 = TAG_ZWEISTELLIG_OHNE_PUNKT.exec(s);
  if (m2) {
    const tag = Number(m2[1]), monat = Number(m2[2]);
    const maxTag = new Date(Date.UTC(2024, monat, 0)).getUTCDate();
    return tag >= 1 && tag <= maxTag ? { tag, monat } : null;
  }
  const m3 = TAG_DE_MONAT_OHNE_JAHR.exec(s);
  if (m3) {
    const tag = Number(m3[1]);
    const key = m3[2].toLowerCase().replace(/\.$/, "").replace(/ä/g, "ae");
    const monat = MONAT_OHNE_JAHR_MAP[key];
    if (!monat) return null;
    const maxTag = new Date(Date.UTC(2024, monat, 0)).getUTCDate();
    return tag >= 1 && tag <= maxTag ? { tag, monat } : null;
  }
  return null;
}
const nichtErkannt = (grund) => ({ status: "nicht_erkannt", grund });

const UNSICHTBAR_RE = /(?:\uFEFF|\u200B|\u200C|\u200D|\u2060|\u00AD)/g;
const SONDER_LEER_RE = /[\u00A0\u2007\u202F]/g;
const FORMEL_ZELLE_RE = /^(?:'\s*[=@+-]|[=@]|[+-](?!\s*$))/;
const zellBereinigen = (roh) => String(roh ?? "")
  .replace(UNSICHTBAR_RE, "")
  .replace(SONDER_LEER_RE, " ")
  .replace(/\r\n?/g, "\n")
  .split("\n")
  .map((zeile) => zeile.replace(/[ \t]+/g, " ").trim())
  .join("\n")
  .trim();
const bereinigterZellText = (zelle) => zellBereinigen(zellText(zelle));

const WIN1252_UNGUELTIG = new Set([0x81, 0x8d, 0x8f, 0x90, 0x9d]);
function csvZeilenParsen(text, trenner, maxZeilen) {
  const zeilen = [];
  let zeile = [], feld = "", inQuote = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuote) {
      if (ch === '"') {
        if (text[i + 1] === '"') { feld += '"'; i++; }
        else inQuote = false;
      } else {
        feld += ch;
      }
      continue;
    }
    if (ch === '"' && feld.length === 0) {
      inQuote = true;
    } else if (ch === trenner) {
      zeile.push(zellBereinigen(feld));
      feld = "";
    } else if (ch === "\n") {
      zeile.push(zellBereinigen(feld));
      feld = "";
      zeilen.push(zeile);
      zeile = [];
      if (zeilen.length > maxZeilen) return { ok: false, grund: "zu_gross" };
    } else {
      feld += ch;
    }
  }
  if (inQuote) return { ok: false, grund: "csv_anfuehrungszeichen" };
  if (feld.length > 0 || zeile.length > 0) {
    zeile.push(zellBereinigen(feld));
    zeilen.push(zeile);
    if (zeilen.length > maxZeilen) return { ok: false, grund: "zu_gross" };
  }
  return { ok: true, zeilen };
}

function waehleTextTrenner(text, bevorzugt) {
  if (["\t", ";", ",", "|"].includes(bevorzugt)) return bevorzugt;
  const kandidaten = ["\t", ";", "|", ","];
  let best = ";", bestScore = -1;
  const stichprobe = text.split("\n").filter((z) => z.trim()).slice(0, 30);
  for (const t of kandidaten) {
    const zaehler = [];
    for (const z of stichprobe) {
      let n = 0, inQ = false;
      for (let i = 0; i < z.length; i++) {
        const c = z[i];
        if (c === '"') { if (inQ && z[i + 1] === '"') i++; else inQ = !inQ; }
        else if (!inQ && c === t) n++;
      }
      if (n > 0) zaehler.push(n);
    }
    if (!zaehler.length) continue;
    const freq = new Map();
    for (const n of zaehler) freq.set(n, (freq.get(n) || 0) + 1);
    const maxKonsistenz = Math.max(...freq.values());
    const score = maxKonsistenz * 1000 + zaehler.length * 10 + (t === "\t" ? 3 : t === ";" ? 2 : t === "|" ? 1 : 0);
    if (score > bestScore) { bestScore = score; best = t; }
  }
  return best;
}

/**
 * Reiner Dekoder für CSV-/TSV-/Copy-Paste-Altpläne (UTF-8, UTF-8-BOM, UTF-16LE/BE-BOM, Windows-1252).
 * Kein I/O, keine Uhrzeit, fail-closed bei ungeschlossenen Anführungszeichen oder Übergröße.
 * @param {string|Uint8Array} eingabe
 * @param {{ trenner?: string, maxZeilen?: number }} [o]
 */
export function tabelleAusText(eingabe, o = {}) {
  const maxZeilen = Number.isInteger(o.maxZeilen) && o.maxZeilen > 0 ? o.maxZeilen : STRUKTUR_GRENZEN.maxZeilen;
  const hinweise = [];
  let text = "", kodierung = "utf-8";
  if (eingabe instanceof Uint8Array) {
    if (eingabe.length === 0) return nichtErkannt("leer");
    const istUtf32 = eingabe.length >= 4 && (
      (eingabe[0] === 0xff && eingabe[1] === 0xfe && eingabe[2] === 0x00 && eingabe[3] === 0x00)
      || (eingabe[0] === 0x00 && eingabe[1] === 0x00 && eingabe[2] === 0xfe && eingabe[3] === 0xff)
    );
    if (istUtf32) return nichtErkannt("zeichensatz_ungueltig");
    const istUtf16Le = eingabe.length >= 2 && eingabe[0] === 0xff && eingabe[1] === 0xfe;
    const istUtf16Be = eingabe.length >= 2 && eingabe[0] === 0xfe && eingabe[1] === 0xff;
    if (istUtf16Le || istUtf16Be) {
      if (eingabe.length % 2 !== 0) return nichtErkannt("zeichensatz_ungueltig");
      const enc = istUtf16Le ? "utf-16le" : "utf-16be";
      try {
        text = new TextDecoder(enc, { fatal: true }).decode(eingabe);
        kodierung = enc;
      } catch {
        return nichtErkannt("zeichensatz_ungueltig");
      }
      if (text.includes("\u0000")) return nichtErkannt("zeichensatz_ungueltig");
    } else {
      const hatBom = eingabe.length >= 3 && eingabe[0] === 0xef && eingabe[1] === 0xbb && eingabe[2] === 0xbf;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(eingabe);
        kodierung = hatBom ? "utf-8-bom" : "utf-8";
      } catch {
        for (const byte of eingabe) {
          if (WIN1252_UNGUELTIG.has(byte)) return nichtErkannt("zeichensatz_ungueltig");
        }
        text = new TextDecoder("windows-1252").decode(eingabe);
        kodierung = "windows-1252";
        hinweise.push({
          code: "ZEICHENSATZ_ERSATZ",
          hinweis: "Die Eingabe ist nicht UTF-8-kodiert und wurde als Windows-1252 gelesen. Bitte Umlaute und Sonderzeichen prüfen.",
        });
      }
    }
  } else if (typeof eingabe === "string") {
    if (!eingabe.length) return nichtErkannt("leer");
    if (eingabe.charCodeAt(0) === 0xfeff) { kodierung = "utf-8-bom"; text = eingabe.slice(1); }
    else text = eingabe;
  } else {
    return nichtErkannt("eingabe");
  }
  const normText = text.replace(/\r\n?/g, "\n");
  if (!normText.trim()) return nichtErkannt("leer");
  const trenner = waehleTextTrenner(normText, o.trenner);
  const parsed = csvZeilenParsen(normText, trenner, maxZeilen);
  if (!parsed.ok) return nichtErkannt(parsed.grund);
  return { status: "ok", kodierung, trenner, zeilen: parsed.zeilen, hinweise };
}

const KOMBI_WT_VORNE_RE = /^(mo|mon|montag|di|die|dienstag|mi|mit|mittwoch|do|don|donnerstag|fr|fre|freitag|sa|sam|samstag|so|son|sonntag)\.?,?\s+(.+)$/i;
const KOMBI_WT_HINTEN_RE = /^(.+?)\s*\(?\s*(mo|mon|montag|di|die|dienstag|mi|mit|mittwoch|do|don|donnerstag|fr|fre|freitag|sa|sam|samstag|so|son|sonntag)\.?\s*\)?$/i;
export function kombiDatumUndWochentag(roh) {
  const t = zellBereinigen(roh);
  if (!t) return { datumText: "", wtTxt: null };
  const vorne = KOMBI_WT_VORNE_RE.exec(t);
  if (vorne) return { datumText: vorne[2].trim(), wtTxt: vorne[1] };
  const hinten = KOMBI_WT_HINTEN_RE.exec(t);
  if (hinten) return { datumText: hinten[1].trim(), wtTxt: hinten[2] };
  return { datumText: t, wtTxt: null };
}

const feldVon = (zelle) => {
  const k = kopfNormalisieren(bereinigterZellText(zelle));
  return k ? Object.keys(SYN).find((f) => SYN[f].includes(k)) || null : null;
};

/** Spaltenkopf als Tag: `{ datum, wtTxt? }`, `{ ohneJahr: true, wtTxt? }` (Jahr fehlt und wurde nicht genannt) oder null. */
function tagVon(zelle, jahr) {
  if (istObjekt(zelle) && zelle.typ === "datum") {
    const dObj = datumAusZelle(zelle);
    return dObj.wert ? { datum: dObj.wert, wtTxt: null } : null;
  }
  const roh = bereinigterZellText(zelle);
  if (!roh) return null;
  const { datumText, wtTxt } = kombiDatumUndWochentag(roh);
  const d = datumAusZelle(datumText);
  if (d.wert) return { datum: d.wert, wtTxt };
  const m = tagMonatOhneJahrLesen(datumText);
  if (!m) return null;
  if (!jahr) return { ohneJahr: true, wtTxt };
  const w = datumAusZelle(`${m.tag}.${m.monat}.${jahr}`);
  return w.wert ? { datum: w.wert, wtTxt } : null;
}

/** Kopfzeile prüfen: `{ aufbau, felder, tage }`, `{ grund }` (erkannt, aber nicht eindeutig) oder null (kein Kopf).
 * @param {any[]} zeile
 * @param {number|null} jahr
 * @returns {{ grund?: string, aufbau?: string, transponiert?: boolean, felder?: Record<string, number>, tage?: any[], wtSp?: number, datumSpalte?: number, wochentagSpalte?: number, personenSpalten?: any[], ab?: number, kopfIdx?: number } | null}
 */
function kopfLesen(zeile, jahr) {
  const felder = {}, tage = [];
  let doppelt = false, ohneJahr = false, wtKonflikt = false;
  zeile.forEach((zelle, i) => {
    const f = feldVon(zelle);
    if (f) { if (f in felder) doppelt = true; else felder[f] = i; return; }
    const t = tagVon(zelle, jahr);
    if (t && t.ohneJahr) ohneJahr = true;
    else if (t) {
      if (t.wtTxt) {
        const pr = wochentagAbgleichen(t.datum, t.wtTxt);
        if (pr && !pr.ok) wtKonflikt = true;
      }
      tage.push({ spalte: i, datum: t.datum, wtTxt: t.wtTxt || null });
    }
  });
  if (!PERSONENFELDER.some((f) => f in felder)) return null;
  const liste = "datum" in felder && "kuerzel" in felder;
  const matrix = !("datum" in felder) && !("kuerzel" in felder) && (tage.length > 0 || ohneJahr);
  if (!liste && !matrix) return null;
  if (matrix && ohneJahr) return { grund: "jahr_fehlt" };
  if (matrix && wtKonflikt) return { grund: "wochentag_konflikt" };
  if (doppelt || (matrix && new Set(tage.map((t) => t.datum)).size !== tage.length)) return { grund: "spalten_mehrdeutig" };
  const wtSp = liste ? zeile.findIndex((c) => ["wochentag", "wt", "tagname"].includes(kopfNormalisieren(bereinigterZellText(c)))) : -1;
  return { aufbau: liste ? "liste" : "matrix", felder, tage: liste ? [] : tage, wtSp };
}

/** Personenangaben einer Zeile; Klammer-Marker (Qualifikation/Schutz) entfernen und „Nachname, Vorname“ trennen. */
function personVon(zeile, felder) {
  const p = {};
  for (const f of PERSONENFELDER) if (f in felder) { const t = bereinigterZellText(zeile[felder[f]]); if (t) p[f] = t; }
  return personUndQualifikationAusPerson(p).person;
}
const zeit = (zelle) => { const m = /^([01]?\d|2[0-3]):([0-5]\d)(:00)?$/.exec(bereinigterZellText(zelle)); return m ? `${m[1].padStart(2, "0")}:${m[2]}` : null; };

/**
 * Parst eine Pausenangabe deterministisch in Minuten (0..360):
 * - leer → `{ leer: true }`
 * - `"0"`, `"-"`, `"–"`, `"—"`, `"keine"`, `"ohne"` → `{ wert: 0 }`
 * - `"30"`, `"30 Min."`, `"45m"`, `"0:30"`, `"0,5 h"`, `"0.75 Std"` → `{ wert: number }`
 * - unlesbar, negativ oder > 360 Min. → `{ ungueltig: true }` (fail-closed)
 */
export function parsePauseMinuten(roh) {
  const s = zellBereinigen(roh);
  if (!s) return { leer: true };
  if (/^(?:-|–|—|keine|ohne|0(?:\s*(?:m|min\.?|minuten?|h|std\.?))?)$/i.test(s)) return { wert: 0 };
  const mMin = /^(\d{1,3})\s*(?:m|min\.?|minuten?)?$/i.exec(s);
  if (mMin) {
    const n = Number(mMin[1]);
    return n >= 0 && n <= 360 ? { wert: n } : { ungueltig: true };
  }
  const mHhMm = /^0?([0-6]):([0-5]\d)\s*(?:h|std\.?|uhr)?$/i.exec(s);
  if (mHhMm) {
    const n = Number(mHhMm[1]) * 60 + Number(mHhMm[2]);
    return n >= 0 && n <= 360 ? { wert: n } : { ungueltig: true };
  }
  const mStd = /^(\d{1,2})[.,](\d{1,2})\s*(?:h|std\.?|stunden?)$/i.exec(s);
  if (mStd) {
    const f = Number(`${mStd[1]}.${mStd[2]}`);
    const n = Math.round(f * 60);
    return Number.isFinite(n) && n >= 0 && n <= 360 ? { wert: n } : { ungueltig: true };
  }
  return { ungueltig: true };
}

/**
 * Zerlegt Mehrfach-/Teilschicht-Zellen außerhalb balancierter runder/eckiger Klammern,
 * damit eingebettete Angaben wie `"F (06:00-14:30, 30 Min. Pause)"` niemals am Komma/Schrägstrich
 * innerhalb der Klammer zerrissen werden, während `"F, S"`, `"M & A"`, `"06:00-10:00 / 16:00-20:00"`
 * und Dezimalzahlen (`"7,5"`, `"-7,5"`) exakt erhalten bleiben.
 */
export function spalteMehrfachSchichten(text) {
  const s = zellBereinigen(text);
  if (!s) return [];
  const balanciert = (() => {
    const stapel = [];
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === "(" || c === "[") stapel.push(c === "(" ? ")" : "]");
      else if (c === ")" || c === "]") {
        if (!stapel.length || stapel.pop() !== c) return false;
      }
    }
    return stapel.length === 0;
  })();
  const teile = [];
  let akt = "";
  let tiefe = 0;
  const istZiffer = (ch) => ch >= "0" && ch <= "9";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (balanciert && (c === "(" || c === "[")) {
      tiefe++;
      akt += c;
      continue;
    }
    if (balanciert && (c === ")" || c === "]") && tiefe > 0) {
      tiefe--;
      akt += c;
      continue;
    }
    if (tiefe === 0) {
      if (c === "\r" || c === "\n" || c === "/" || c === ";" || c === "+") {
        if (akt.trim()) teile.push(akt.trim());
        akt = "";
        continue;
      }
      if (c === ",") {
        const vor = i > 0 ? s[i - 1] : "";
        const nach = i + 1 < s.length ? s[i + 1] : "";
        if (!(istZiffer(vor) && istZiffer(nach))) {
          if (akt.trim()) teile.push(akt.trim());
          akt = "";
          continue;
        }
      }
      if (c === "&" && i > 0 && i + 1 < s.length && /\s/.test(s[i - 1]) && /\s/.test(s[i + 1])) {
        if (akt.trim()) teile.push(akt.trim());
        akt = "";
        continue;
      }
    }
    akt += c;
  }
  if (akt.trim()) teile.push(akt.trim());
  return teile;
}

const PAUSE_TOKEN_VORNE_RE = /^(?:pause|ruhepause|p)\s*[:=]?\s*(.+)$/i;
const PAUSE_TOKEN_HINTEN_RE = /^(.+?)\s+(?:pause|ruhepause)$/i;
function extrahierePauseAusZusatz(zusatzRoh) {
  const s = zellBereinigen(zusatzRoh);
  if (!s) return null;
  const vorne = PAUSE_TOKEN_VORNE_RE.exec(s);
  if (vorne) {
    const p = parsePauseMinuten(vorne[1]);
    return p.ungueltig ? { ungueltig: true } : (p.leer ? null : { pauseMin: p.wert });
  }
  const hinten = PAUSE_TOKEN_HINTEN_RE.exec(s);
  if (hinten) {
    const p = parsePauseMinuten(hinten[1]);
    return p.ungueltig ? { ungueltig: true } : (p.leer ? null : { pauseMin: p.wert });
  }
  return null;
}

const ZEIT_SPANNE_ANKER_RE = /^([01]?\d|2[0-3]):([0-5]\d)(?::00)?\s*(?:[-–—]|\bbis\b)\s*([01]?\d|2[0-3]):([0-5]\d)(?::00)?(?:\s*uhr)?$/i;
function zeitSpanneLesen(roh) {
  const m = ZEIT_SPANNE_ANKER_RE.exec(zellBereinigen(roh));
  if (!m) return null;
  const bh = Number(m[1]), bm = Number(m[2]);
  const eh = Number(m[3]), em = Number(m[4]);
  const bMin = bh * 60 + bm;
  const eMin = eh * 60 + em;
  if (bMin === 0 && eMin === 0) return { ungueltig: true };
  const beginn = `${pad2(bh)}:${m[2]}`;
  const ende = `${pad2(eh)}:${m[4]}`;
  const ueberMitternacht = eMin <= bMin;
  const dauerMinuten = ueberMitternacht ? (1440 - bMin) + eMin : eMin - bMin;
  return { beginn, ende, ueberMitternacht, endTagOffset: ueberMitternacht ? 1 : 0, dauerMinuten };
}

/**
 * Analysiert ein einzelnes Schichtsegment strikt verankert auf Kürzel, Zeitspanne und optionale Pausenangabe.
 * Nachsätze wie `"F (06:00-14:00) Zusatz"` oder `"F (06:00-14:00)?"` werden NICHT still abgeschnitten (`verankert: false`).
 * @returns {{ kuerzel: string, verankert: boolean, nurZeitbereich?: boolean, beginn?: string|null, ende?: string|null, ueberMitternacht?: boolean, endTagOffset?: number, dauerMinuten?: number|null, pauseMin?: number|null, zeitUngueltig?: boolean, pauseUngueltig?: boolean, pauseWiderspruch?: boolean } | null}
 */
export function analysiereSchichtSegment(teilRoh) {
  const teil = zellBereinigen(teilRoh);
  if (!teil) return null;
  /* 1) Reiner Zeitbereich, z. B. "06:00-14:00" oder "22:00–06:00 Uhr" */
  const direktZr = zeitSpanneLesen(teil);
  if (direktZr) {
    if (direktZr.ungueltig) return { kuerzel: teil, verankert: false, zeitUngueltig: true };
    return {
      kuerzel: `${direktZr.beginn}-${direktZr.ende}`,
      nurZeitbereich: true,
      ...direktZr,
      pauseMin: null,
      verankert: true,
    };
  }
  /* 2) Geklammerter Zusatz am Ende: "F (06:00-14:30, 30 Min. Pause)", "06:00-14:30 (Pause 30 Min)", "F (Pause 30 Min)" */
  const klammerEnde = /^(.*?)\s*\(([^()]+)\)$/.exec(teil);
  if (klammerEnde) {
    const kopfTeil = klammerEnde[1].trim();
    const innenTeile = klammerEnde[2].split(/\s*[,;/]\s*/).map((x) => x.trim()).filter(Boolean);
    let zr = kopfTeil ? zeitSpanneLesen(kopfTeil) : null;
    let code = zr ? "" : kopfTeil;
    let pauseInfo = null;
    let alleErkannt = innenTeile.length > 0;
    for (const it of innenTeile) {
      const iz = !zr ? zeitSpanneLesen(it) : null;
      if (iz) {
        zr = iz;
        continue;
      }
      const ip = !pauseInfo ? extrahierePauseAusZusatz(it) : null;
      if (ip) {
        pauseInfo = ip;
        continue;
      }
      alleErkannt = false;
      break;
    }
    if (alleErkannt && (zr || pauseInfo)) {
      if (zr && zr.ungueltig) return { kuerzel: teil, verankert: false, zeitUngueltig: true };
      if (pauseInfo && pauseInfo.ungueltig) return { kuerzel: code || teil, verankert: false, pauseUngueltig: true };
      const pauseMin = pauseInfo ? pauseInfo.pauseMin : null;
      if (zr && pauseMin !== null && pauseMin >= zr.dauerMinuten) {
        return { kuerzel: code || `${zr.beginn}-${zr.ende}`, ...zr, pauseMin, verankert: false, pauseWiderspruch: true };
      }
      return {
        kuerzel: code || (zr ? `${zr.beginn}-${zr.ende}` : teil),
        nurZeitbereich: !code && Boolean(zr),
        beginn: zr ? zr.beginn : null,
        ende: zr ? zr.ende : null,
        ueberMitternacht: zr ? zr.ueberMitternacht : false,
        endTagOffset: zr ? zr.endTagOffset : 0,
        dauerMinuten: zr ? zr.dauerMinuten : null,
        pauseMin,
        verankert: true,
      };
    }
  }
  /* 3) Ungeklammerte Kombination: "F 06:00-14:00", "F 06:00-14:30 P:30", "06:00-14:30 P:30" */
  const mitPauseHinten = /^(.+?)\s+((?:pause|ruhepause|p)\s*[:=]\s*\S+(?:\s*(?:m|min\.?|minuten?|h|std\.?))?)$/i.exec(teil);
  const basisTeil = mitPauseHinten ? mitPauseHinten[1].trim() : teil;
  const pauseHinten = mitPauseHinten ? extrahierePauseAusZusatz(mitPauseHinten[2]) : null;
  if (pauseHinten && pauseHinten.ungueltig) {
    return { kuerzel: basisTeil || teil, verankert: false, pauseUngueltig: true };
  }
  const zrBasis = zeitSpanneLesen(basisTeil);
  if (zrBasis && pauseHinten) {
    if (zrBasis.ungueltig) return { kuerzel: teil, verankert: false, zeitUngueltig: true };
    if (pauseHinten.pauseMin >= zrBasis.dauerMinuten) {
      return { kuerzel: `${zrBasis.beginn}-${zrBasis.ende}`, ...zrBasis, pauseMin: pauseHinten.pauseMin, verankert: false, pauseWiderspruch: true };
    }
    return {
      kuerzel: `${zrBasis.beginn}-${zrBasis.ende}`,
      nurZeitbereich: true,
      ...zrBasis,
      pauseMin: pauseHinten.pauseMin,
      verankert: true,
    };
  }
  const codeUndZeit = /^(\S.*?)\s+([01]?\d|2[0-3]):([0-5]\d)(?::00)?\s*(?:[-–—]|\bbis\b)\s*([01]?\d|2[0-3]):([0-5]\d)(?::00)?(?:\s*uhr)?$/i.exec(basisTeil);
  if (codeUndZeit) {
    const code = codeUndZeit[1].trim();
    const zr = zeitSpanneLesen(basisTeil.slice(codeUndZeit[1].length).trim());
    if (!zr || zr.ungueltig) return { kuerzel: teil, verankert: false, zeitUngueltig: true };
    const pauseMin = pauseHinten ? pauseHinten.pauseMin : null;
    if (pauseMin !== null && pauseMin >= zr.dauerMinuten) {
      return { kuerzel: code, ...zr, pauseMin, verankert: false, pauseWiderspruch: true };
    }
    return {
      kuerzel: code,
      nurZeitbereich: false,
      ...zr,
      pauseMin,
      verankert: true,
    };
  }
  if (pauseHinten && basisTeil) {
    return {
      kuerzel: basisTeil,
      nurZeitbereich: false,
      beginn: null,
      ende: null,
      ueberMitternacht: false,
      endTagOffset: 0,
      dauerMinuten: null,
      pauseMin: pauseHinten.pauseMin,
      verankert: true,
    };
  }
  return {
    kuerzel: teil,
    nurZeitbereich: false,
    beginn: null,
    ende: null,
    ueberMitternacht: false,
    endTagOffset: 0,
    dauerMinuten: null,
    pauseMin: null,
    verankert: false,
  };
}

/**
 * @param {unknown} tabelle Zeilen mit Zellen (erste gefundene Kopfzeile zählt)
 * @param {{ jahr?: number|null, mitKopfIdx?: boolean }} [o] Jahr für Tagesspalten ohne Jahreszahl — nur ausdrücklich genannt, nie aus der Uhr
 * @returns {{ status: string, grund?: string, aufbau?: string, kopfIdx?: number, zeilen?: any[], herkunft?: any[], uebersprungen?: any[], hinweise?: any[] }}
 */
export function altplanZeilenAusTabelle(tabelle, o = {}) {
  if (!Array.isArray(tabelle)) return nichtErkannt("kopf");
  const jahr = Number.isInteger(o.jahr) && o.jahr >= 2000 && o.jahr <= 2199 ? o.jahr : null;
  const zeileLeer = (z) => !Array.isArray(z) || z.every((c) => !bereinigterZellText(c));
  const naechsteNichtLeer = (tab, startIdx) => {
    for (let j = startIdx; j < tab.length; j += 1) {
      if (!zeileLeer(tab[j])) return tab[j];
    }
    return null;
  };
  /** @type {{ grund?: string, aufbau?: string, transponiert?: boolean, felder?: Record<string, number>, tage?: any[], wtSp?: number, datumSpalte?: number, wochentagSpalte?: number, personenSpalten?: any[], ab?: number, kopfIdx?: number } | null} */
  let kopf = null, ab = 0, kopfIdx = -1;
  for (let i = 0; i < Math.min(tabelle.length, KOPF_SUCHE); i++) {
    const k = Array.isArray(tabelle[i]) ? kopfLesen(tabelle[i], jahr) : null;
    if (k) { kopf = k; ab = i + 1; kopfIdx = i; break; }
  }
  if (!kopf) {
    /* Transponierte Matrix (Tage × Personen): Datumsspalte links, Personenköpfe waagerecht. */
    let tKopf = null;
    for (let i = 0; i < Math.min(tabelle.length - 1, KOPF_SUCHE); i++) {
      const z = tabelle[i];
      if (!Array.isArray(z) || z.length < 2) continue;
      const dSp = z.findIndex((c) => feldVon(c) === "datum");
      const wtSp = z.findIndex((c) => ["wochentag", "wt", "tagname"].includes(kopfNormalisieren(bereinigterZellText(c))));
      const hatP = z.some((c) => PERSONENFELDER.includes(feldVon(c)));
      const hatK = z.some((c) => feldVon(c) === "kuerzel");
      const naechste = naechsteNichtLeer(tabelle, i + 1);
      if (dSp >= 0 && !hatP && !hatK) {
        const t = Array.isArray(naechste) ? tagVon(naechste[dSp], jahr) : null;
        if (t && (t.datum || t.ohneJahr)) {
          const personenSpalten = [];
          const pSeen = new Set();
          let pDup = false;
          for (let s = dSp + 1; s < z.length; s++) {
            const raw = bereinigterZellText(z[s]);
            if (!raw) continue;
            const k = kopfNormalisieren(raw);
            if (["wochentag", "wt", "tagname"].includes(k)) continue;
            if (pSeen.has(k)) pDup = true;
            pSeen.add(k);
            personenSpalten.push({ spalte: s, person: personUndQualifikationAusPerson(personAusText(raw)).person });
          }
          if (personenSpalten.length) {
            if (pDup) return nichtErkannt("spalten_mehrdeutig");
            tKopf = { aufbau: "matrix", transponiert: true, datumSpalte: dSp, wochentagSpalte: wtSp, personenSpalten, ab: i + 1, kopfIdx: i };
            break;
          }
        }
      } else if (!hatP && !hatK && dSp < 0) {
        const candDSp = Array.isArray(naechste)
          ? naechste.findIndex((c, s) => s < z.length - 1 && tagVon(c, jahr)?.datum && !bereinigterZellText(z[s]))
          : -1;
        if (candDSp >= 0) {
          const personenSpalten = [];
          const pSeen = new Set();
          let pDup = false;
          for (let s = candDSp + 1; s < z.length; s++) {
            const raw = bereinigterZellText(z[s]);
            if (!raw) continue;
            const k = kopfNormalisieren(raw);
            if (["wochentag", "wt", "tagname"].includes(k)) continue;
            if (pSeen.has(k)) pDup = true;
            pSeen.add(k);
            personenSpalten.push({ spalte: s, person: personUndQualifikationAusPerson(personAusText(raw)).person });
          }
          if (personenSpalten.length) {
            if (pDup) return nichtErkannt("spalten_mehrdeutig");
            tKopf = { aufbau: "matrix", transponiert: true, datumSpalte: candDSp, wochentagSpalte: wtSp, personenSpalten, ab: i + 1, kopfIdx: i };
            break;
          }
        }
      }
    }
    if (!tKopf) return nichtErkannt("kopf");
    kopf = tKopf;
    ab = tKopf.ab;
    kopfIdx = tKopf.kopfIdx;
  }
  if (kopf.grund) return nichtErkannt(kopf.grund);

  if (kopf.aufbau === "matrix" && !kopf.transponiert && kopfIdx >= 0) {
    const wtUnter = Array.isArray(tabelle[kopfIdx + 1]) ? tabelle[kopfIdx + 1] : null;
    const wtUeber = kopfIdx > 0 && Array.isArray(tabelle[kopfIdx - 1]) ? tabelle[kopfIdx - 1] : null;
    const istWtZeile = (z) => Boolean(z && kopf.tage.filter((t) => wochentagNummer(bereinigterZellText(z[t.spalte])) !== null).length >= 2);
    const hatUnter = istWtZeile(wtUnter);
    const wtZeile = hatUnter ? wtUnter : (istWtZeile(wtUeber) ? wtUeber : null);
    if (wtZeile) {
      for (const t of kopf.tage) {
        const wtTxt = bereinigterZellText(wtZeile[t.spalte]);
        if (!wtTxt) continue;
        const pr = wochentagAbgleichen(t.datum, wtTxt);
        if (pr && !pr.ok) return nichtErkannt("wochentag_konflikt");
      }
      if (hatUnter) ab = kopfIdx + 2;
    }
  }

  const hinweise = [];
  if (kopf.aufbau === "matrix" && kopfIdx >= 0 && Array.isArray(tabelle[kopfIdx])) {
    const kZeile = tabelle[kopfIdx];
    const startSp = kopf.transponiert
      ? kopf.datumSpalte + 1
      : Math.max(...Object.values(kopf.felder)) + 1;
    const belegt = new Set(
      kopf.transponiert
        ? kopf.personenSpalten.map((p) => p.spalte)
        : kopf.tage.map((t) => t.spalte),
    );
    let maxBreite = kZeile.length;
    for (let i = ab; i < tabelle.length; i++) {
      if (Array.isArray(tabelle[i]) && tabelle[i].length > maxBreite) maxBreite = tabelle[i].length;
    }
    for (let s = startSp; s < maxBreite; s++) {
      if (belegt.has(s) || zellText(kZeile[s])) continue;
      let hatWert = false;
      for (let i = ab; i < tabelle.length; i++) {
        if (Array.isArray(tabelle[i]) && zellText(tabelle[i][s])) { hatWert = true; break; }
      }
      if (hatWert) {
        hinweise.push({
          code: "LEERE_SPALTENUEBERSCHRIFT",
          spalte: s + 1,
          hinweis: `Spalte ${s + 1} hat keine Überschrift, enthält aber Werte und wurde nicht übernommen.`,
        });
      }
    }
  }

  const SUMMENZEILE_PERSON_RE = /^(?:summe|gesamt(?:stunden|besetzung|zeit)?|total|zwischensumme|kontrollsumme|übertrag|uebertrag|besetzung)$/i;
  const istSummenzeilenLabel = (p) => Boolean(p && !p.personalnummer && !p.vorname && SUMMENZEILE_PERSON_RE.test(String(p.nachname || p.name || "").trim()));
  const zeilen = [], herkunft = [], uebersprungen = [];
  const kopfIdxFeld = o.mitKopfIdx === true && kopfIdx >= 0 ? { kopfIdx } : {};
  const zuLang = (w) => Object.values(w).some((v) => v.length > ALTPLAN_GRENZEN.feldLaenge);
  const kuerzelTeile = (roh) => {
    const t = zellBereinigen(roh);
    if (!t) return [];
    if (abwesend(bezNorm(t)) || istAbwesenheitsHinweis(t) || FORMEL_ZELLE_RE.test(t)) return [t];
    const teile = spalteMehrfachSchichten(t);
    return teile.length > 1 && teile.every((s) => s.length <= 48) ? teile : [t];
  };
  const baueZeileAusSegment = (basisPerson, datum, rohSegment) => {
    if (!rohSegment) return { ok: true, zl: { ...basisPerson, datum, kuerzel: "" } };
    const seg = analysiereSchichtSegment(rohSegment);
    if (seg && (seg.zeitUngueltig || seg.pauseUngueltig || seg.pauseWiderspruch)) {
      return { ok: false, grund: seg.zeitUngueltig ? "zeit" : "pause" };
    }
    const kuerzel = seg && seg.verankert ? seg.kuerzel : rohSegment;
    const zl = { ...basisPerson, datum, kuerzel };
    if (seg && seg.verankert) {
      if (seg.beginn && seg.ende && !seg.nurZeitbereich) {
        zl.beginn = seg.beginn;
        zl.ende = seg.ende;
      }
      if (seg.pauseMin !== null) zl.pause = seg.pauseMin;
    }
    return { ok: true, zl, seg };
  };
  if (kopf.transponiert) {
    const seenDaten = new Set();
    for (let i = ab; i < tabelle.length; i++) {
      const z = tabelle[i], nr = i + 1;
      if (!Array.isArray(z) || z.every((c) => !bereinigterZellText(c))) continue;
      const t = tagVon(z[kopf.datumSpalte], jahr);
      if (t && t.ohneJahr) return nichtErkannt("jahr_fehlt");
      if (!t || !t.datum) { uebersprungen.push({ zeile: nr, grund: "datum" }); continue; }
      if (t.wtTxt) {
        const pr = wochentagAbgleichen(t.datum, t.wtTxt);
        if (pr && !pr.ok) return nichtErkannt("wochentag_konflikt");
      }
      if (kopf.wochentagSpalte >= 0) {
        const wtTxt = bereinigterZellText(z[kopf.wochentagSpalte]);
        if (wtTxt) {
          const pr = wochentagAbgleichen(t.datum, wtTxt);
          if (pr && !pr.ok) return nichtErkannt("wochentag_konflikt");
        }
      }
      if (seenDaten.has(t.datum)) return nichtErkannt("spalten_mehrdeutig");
      seenDaten.add(t.datum);
      for (const ps of kopf.personenSpalten) {
        const roh = bereinigterZellText(z[ps.spalte]);
        if (!roh) continue;
        for (const kuerzelRoh of kuerzelTeile(roh)) {
          const gebaut = baueZeileAusSegment(ps.person, t.datum, kuerzelRoh);
          if (!gebaut.ok) { uebersprungen.push({ zeile: nr, grund: gebaut.grund }); continue; }
          const { zl } = gebaut;
          if (zuLang(Object.fromEntries(Object.entries(zl).filter(([, v]) => typeof v === "string")))) {
            uebersprungen.push({ zeile: nr, grund: "zu_lang" });
            continue;
          }
          zeilen.push(zl); herkunft.push({ zeile: nr, spalte: ps.spalte + 1 });
        }
      }
      if (zeilen.length > ALTPLAN_GRENZEN.zeilen) return nichtErkannt("zu_gross");
    }
    return { status: "ok", aufbau: "matrix", ...kopfIdxFeld, zeilen, herkunft, uebersprungen, ...(hinweise.length ? { hinweise } : {}) };
  }
  const matrixPersonZeilen = kopf.aufbau === "matrix" ? new Map() : null;
  for (let i = ab; i < tabelle.length; i++) {
    const z = tabelle[i], nr = i + 1;
    if (!Array.isArray(z) || z.every((c) => !bereinigterZellText(c))) continue;
    const person = personVon(z, kopf.felder);
    if (!Object.keys(person).length) { uebersprungen.push({ zeile: nr, grund: "person" }); continue; }
    if (istSummenzeilenLabel(person)) { uebersprungen.push({ zeile: nr, grund: "summenzeile" }); continue; }
    if (kopf.aufbau === "liste") {
      const td = tagVon(z[kopf.felder.datum], jahr);
      if (td && td.ohneJahr) return nichtErkannt("jahr_fehlt");
      const d = td?.datum ? { wert: td.datum } : datumAusZelle(z[kopf.felder.datum]);
      if (!d.wert) { uebersprungen.push({ zeile: nr, grund: "datum" }); continue; }
      if (td?.wtTxt) {
        const pr = wochentagAbgleichen(d.wert, td.wtTxt);
        if (pr && !pr.ok) return nichtErkannt("wochentag_konflikt");
      }
      if (kopf.wtSp >= 0) {
        const wtTxt = bereinigterZellText(z[kopf.wtSp]);
        if (wtTxt) {
          const pr = wochentagAbgleichen(d.wert, wtTxt);
          if (pr && !pr.ok) return nichtErkannt("wochentag_konflikt");
        }
      }
      const begRoh = "beginn" in kopf.felder ? bereinigterZellText(z[kopf.felder.beginn]) : "";
      const endRoh = "ende" in kopf.felder ? bereinigterZellText(z[kopf.felder.ende]) : "";
      const begVal = begRoh ? zeit(z[kopf.felder.beginn]) : null;
      const endVal = endRoh ? zeit(z[kopf.felder.ende]) : null;
      if ((begRoh && !begVal) || (endRoh && !endVal)) {
        uebersprungen.push({ zeile: nr, grund: "zeit" });
        continue;
      }
      const pauseRoh = "pause" in kopf.felder ? bereinigterZellText(z[kopf.felder.pause]) : "";
      const pauseParsed = pauseRoh ? parsePauseMinuten(pauseRoh) : { leer: true };
      if (pauseParsed.ungueltig) {
        uebersprungen.push({ zeile: nr, grund: "pause" });
        continue;
      }
      const rohK = bereinigterZellText(z[kopf.felder.kuerzel]);
      const istFreiOderAbw = !rohK || FREI_MARKER.has(rohK.toLowerCase()) || FREI_MARKER.has(bezNorm(rohK)) || abwesend(bezNorm(rohK)) || istAbwesenheitsHinweis(rohK);
      if (!istFreiOderAbw && (Boolean(begVal) !== Boolean(endVal) || (begVal === "00:00" && endVal === "00:00"))) {
        uebersprungen.push({ zeile: nr, grund: "zeit" });
        continue;
      }
      const teile = rohK ? kuerzelTeile(rohK) : [""];
      let zeileFehlerGrund = null;
      const gebauteZeilen = [];
      for (const kuerzelRoh of teile) {
        const gebaut = baueZeileAusSegment(person, d.wert, kuerzelRoh);
        if (!gebaut.ok) { zeileFehlerGrund = gebaut.grund; break; }
        const { zl, seg } = gebaut;
        if (teile.length === 1) {
          if (begVal && zl.beginn && zl.beginn !== begVal) { zeileFehlerGrund = "zeit"; break; }
          if (endVal && zl.ende && zl.ende !== endVal) { zeileFehlerGrund = "zeit"; break; }
          if (begVal) zl.beginn = begVal;
          if (endVal) zl.ende = endVal;
          if (!pauseParsed.leer) {
            if (zl.pause !== undefined && zl.pause !== pauseParsed.wert) { zeileFehlerGrund = "pause"; break; }
            zl.pause = pauseParsed.wert;
          }
          if (zl.beginn && zl.ende && zl.pause !== undefined) {
            const sp = zeitSpanneLesen(`${zl.beginn}-${zl.ende}`);
            if (!sp || sp.ungueltig || zl.pause >= sp.dauerMinuten) { zeileFehlerGrund = "pause"; break; }
          }
        }
        if (zuLang(Object.fromEntries(Object.entries(zl).filter(([, v]) => typeof v === "string")))) {
          zeileFehlerGrund = "zu_lang";
          break;
        }
        if (seg && seg.nurZeitbereich && teile.length === 1 && ((begVal && begVal !== seg.beginn) || (endVal && endVal !== seg.ende))) {
          zeileFehlerGrund = "zeit";
          break;
        }
        gebauteZeilen.push(zl);
      }
      if (zeileFehlerGrund) {
        uebersprungen.push({ zeile: nr, grund: zeileFehlerGrund });
        continue;
      }
      for (const zl of gebauteZeilen) {
        zeilen.push(zl); herkunft.push({ zeile: nr });
      }
    } else {
      const pKey = personAnSchluessel(person);
      if (pKey && matrixPersonZeilen) {
        const vorZeile = matrixPersonZeilen.get(pKey);
        if (vorZeile !== undefined) {
          hinweise.push({
            code: "DOPPELTE_PERSONENZEILE",
            zeile: nr,
            ersteZeile: vorZeile,
            zeilen: [vorZeile, nr],
            hinweis: `Zeile ${nr} nennt dieselbe Personenkennung wie Zeile ${vorZeile}. Bitte auf Namensgleichheit oder geteilte Zeilen prüfen.`,
          });
        } else {
          matrixPersonZeilen.set(pKey, nr);
        }
      }
      for (const t of kopf.tage) {
        const roh = bereinigterZellText(z[t.spalte]);
        if (!roh) continue;
        for (const kuerzelRoh of kuerzelTeile(roh)) {
          const gebaut = baueZeileAusSegment(person, t.datum, kuerzelRoh);
          if (!gebaut.ok) { uebersprungen.push({ zeile: nr, grund: gebaut.grund }); continue; }
          const { zl } = gebaut;
          if (zuLang(Object.fromEntries(Object.entries(zl).filter(([, v]) => typeof v === "string")))) {
            uebersprungen.push({ zeile: nr, grund: "zu_lang" });
            continue;
          }
          zeilen.push(zl); herkunft.push({ zeile: nr, spalte: t.spalte + 1 });
        }
      }
    }
    if (zeilen.length > ALTPLAN_GRENZEN.zeilen) return nichtErkannt("zu_gross");
  }
  return { status: "ok", aufbau: kopf.aufbau, ...kopfIdxFeld, zeilen, herkunft, uebersprungen, ...(hinweise.length ? { hinweise } : {}) };
}

/* ==========================================================================
   ALT-04 — Strukturierte Layout-, Achsen-, Legenden-, Mehrfachblock- & Mapping-Analyse (rein deterministisch)

   Verbindliche Schutzregeln:
   - Kein I/O, keine Uhrzeit, keine Zufallszahl, keine KI, kein globales stilles Lernen.
   - `quelle` im gemeinsamen Format: { format, blatt?, seite?, zeile?, spalte?, zelle?, bbox?, erkannteRolle, zuordnungsgrund, status }.
   - `zellZustand` strikt getrennt: "dienst" | "leer" | "dienstfrei" | "abwesenheit" | "nicht_sichtbar" | "nicht_lesbar".
   - Abwesenheit ausschließlich als "Abwesenheit (Art nicht übernommen)" (nie Rohwert, nie Diagnose/Grund).
   - Legitime Mehrfachschichten je (person, datum) bleiben als Array erhalten (keine stille Deduplizierung).
   - Mehrdeutige Köpfe/Datumsachsen/Wochentage/Personen schützen den gesamten betroffenen Block bzw. die Achse.
   ========================================================================== */

export const ZELL_ZUSTAENDE = Object.freeze(["dienst", "leer", "dienstfrei", "abwesenheit", "nicht_sichtbar", "nicht_lesbar"]);
export const MAPPING_TYPEN = Object.freeze(["kuerzel", "farbe", "kopf", "legende"]);
const ABW_TEXT = ABWESENHEIT_HINWEIS || "Abwesenheit (Art nicht übernommen)";
const STRUKTUR_GRENZEN = Object.freeze({ maxKopfSuche: KOPF_SUCHE, maxBloecke: 64, maxZeilen: ALTPLAN_GRENZEN.gesamtZeilen, maxRueckfragen: 100 });

const WOCHENTAG_MAP = Object.freeze({
  mo: 1, mon: 1, montag: 1,
  di: 2, die: 2, dienstag: 2,
  mi: 3, mit: 3, mittwoch: 3,
  do: 4, don: 4, donnerstag: 4,
  fr: 5, fre: 5, freitag: 5,
  sa: 6, sam: 6, samstag: 6,
  so: 0, son: 0, sonntag: 0,
});
const WOCHENTAG_KURZ = Object.freeze(["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"]);
const MONAT_MAP = Object.freeze({
  januar: 1, jan: 1, janner: 1,
  februar: 2, feb: 2,
  maerz: 3, marz: 3, mrz: 3, mar: 3,
  april: 4, apr: 4,
  mai: 5,
  juni: 6, jun: 6,
  juli: 7, jul: 7,
  august: 8, aug: 8,
  september: 9, sep: 9, sept: 9,
  oktober: 10, okt: 10,
  november: 11, nov: 11,
  dezember: 12, dez: 12,
});
const FREI_MARKER = DIENSTFREI_MARKER;
const NICHT_SICHTBAR_TEXT = /^(#{3,}|\.{3}|…|\[ausgeblendet\]|\[versteckt\]|versteckt|ausgeblendet|hidden)$/i;
const NICHT_LESBAR_TEXT = /^(#(ref|n\/a|nv|value|wert|name|div\/0|num|zahl|null|bezug|ueberlauf|überlauf|kalk)[!?]?|\?+|\uFFFD+|\[unlesbar\]|unlesbar|□+)$/i;
const LEGENDE_TITEL = /^(legende|abkuerzungen|abkürzungen|zeichenerklaerung|zeichenerklärung|kuerzel|kürzel|farblegende)(\b|:)/i;
const BLOCK_FELD_SYN = Object.freeze({
  standort: ["standort", "haus", "filiale", "betriebsstaette", "niederlassung", "objekt", "einsatzort", "dienststelle"],
  gruppe: ["gruppe", "station", "wohnbereich", "bereich", "team", "abteilung", "einheit", "dienstgruppe", "revier", "wache"],
  schichtblock: ["schichtblock", "block", "schichtgruppe", "dienstblock", "schichtart"],
});
const QUALIFIKATION_SYN = Object.freeze(["qualifikation", "qualifikationen", "quali", "funktion", "rolle", "befaehigung", "nachweis", "eignung"]);
const BANNER_KEY_VAL_RE = /([A-Za-zÄÖÜäöüß]+)\s*[:=-]\s*([^|;,]+)/g;
const KLAMMER_TAG_RE = /([([]([^()[\]]+)[)\]])/g;
const bannerKeyNorm = (s) => String(s ?? "")
  .normalize("NFC")
  .toLowerCase()
  .replace(/ä/g, "ae")
  .replace(/ö/g, "oe")
  .replace(/ü/g, "ue")
  .replace(/ß/g, "ss")
  .normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "");

function findeEinzelSpalte(infos, synListe) {
  const treffer = [];
  for (let s = 0; s < infos.length; s++) {
    if (synListe.includes(kopfNormalisieren(infos[s].text))) treffer.push(s);
  }
  return { idx: treffer.length === 1 ? treffer[0] : -1, doppelt: treffer.length > 1 };
}

function qualifikationHinweisAusAnalyse(res) {
  if (!res || (!res.marker.length && !res.abwesenheitOderSchutzEntfernt && !res.unbekanntAnzahl)) return null;
  const status = res.marker.length
    ? (res.marker.some((m) => m.status === "klaeren") ? "klaeren" : "pruefen")
    : (res.abwesenheitOderSchutzEntfernt ? "ausgeschlossen" : "klaeren");
  return {
    marker: res.marker.map((m) => ({ ...m })),
    status,
    bestaetigt: false,
    ...(res.abwesenheitOderSchutzEntfernt ? { geschuetzterZusatzEntfernt: true } : {}),
    ...(res.unbekanntAnzahl ? { unbekanntAnzahl: res.unbekanntAnzahl } : {}),
  };
}

function qualifikationHinweisZusammenfuehren(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  const gesehen = new Set();
  const marker = [];
  for (const m of [...a.marker, ...b.marker]) {
    if (gesehen.has(m.code)) continue;
    gesehen.add(m.code);
    marker.push(m);
  }
  const abwesenheitOderSchutzEntfernt = Boolean(a.geschuetzterZusatzEntfernt || b.geschuetzterZusatzEntfernt);
  const unbekanntAnzahl = (a.unbekanntAnzahl || 0) + (b.unbekanntAnzahl || 0);
  return qualifikationHinweisAusAnalyse({ marker, abwesenheitOderSchutzEntfernt, unbekanntAnzahl });
}

function istGeschuetztesToken(text) {
  const s = String(text ?? "").trim();
  if (!s) return false;
  return istAbwesenheitsHinweis(s) || abwesend(bezNorm(s));
}

function personUndQualifikationAusPerson(personRoh) {
  const person = { ...personRoh };
  let qual = null;
  for (const feld of ["name", "vorname", "nachname"]) {
    if (typeof person[feld] !== "string" || !person[feld]) continue;
    const bereinigt = person[feld].replace(KLAMMER_TAG_RE, (gesamt, _voll, innen) => {
      const oeffn = gesamt[0];
      const schliess = gesamt[gesamt.length - 1];
      const teile = innen.split(/[,;/+|&]+/).map((t) => t.trim()).filter(Boolean);
      const behalten = [];
      let entfernt = false;
      for (const teil of teile) {
        if (istGeschuetztesToken(teil)) {
          qual = qualifikationHinweisZusammenfuehren(qual, qualifikationHinweisAusAnalyse({
            marker: [],
            abwesenheitOderSchutzEntfernt: true,
            unbekanntAnzahl: 0,
          }));
          entfernt = true;
          continue;
        }
        const res = erkenneQualifikationsMarker(teil);
        if (res.marker.length || res.abwesenheitOderSchutzEntfernt) {
          qual = qualifikationHinweisZusammenfuehren(qual, qualifikationHinweisAusAnalyse({
            marker: res.marker,
            abwesenheitOderSchutzEntfernt: res.abwesenheitOderSchutzEntfernt,
            unbekanntAnzahl: 0,
          }));
          entfernt = true;
          continue;
        }
        behalten.push(teil);
      }
      if (!entfernt) return gesamt;
      return behalten.length ? `${oeffn}${behalten.join(", ")}${schliess}` : " ";
    }).replace(/[ \t]+/g, " ").trim();
    if (bereinigt) person[feld] = bereinigt;
    else delete person[feld];
  }
  if (!person.nachname && !person.vorname && person.name) {
    const teile = person.name.split(",").map((s) => s.trim());
    if (teile.length === 2 && teile[0] && teile[1]) {
      delete person.name;
      person.nachname = teile[0];
      person.vorname = teile[1];
    }
  }
  return { person, qualifikationHinweis: qual };
}
const ZEITBEREICH_RE = /([01]?\d|2[0-3]):([0-5]\d)(?::00)?\s*[-–—]\s*([01]?\d|2[0-3]):([0-5]\d)(?::00)?/;
const NUR_TAG_RE = /^(\d{1,2})\.?$/;
const KW_RE = /\bkw\s*0?([1-9]|[1-4]\d|5[0-3])(?:\s*[/-]\s*(\d{4}))?\b/i;
const ISO_MONAT_RE = /(?:^|[^0-9])(20\d{2}|21\d{2})-(0[1-9]|1[0-2])(?=[^0-9]|$)/;
const DE_MONAT_RE = /(?:^|[^0-9])(0?[1-9]|1[0-2])[./](20\d{2}|21\d{2})(?=[^0-9]|$)/;
const JAHR_RE = /(?:^|[^0-9])(20\d{2}|21\d{2})(?=[^0-9]|$)/g;
const FARBE_RE = /^(#[0-9a-f]{3,8}|rgb\([^)]+\)|[a-zäöü]{3,20})$/i;

const pad2 = (n) => String(n).padStart(2, "0");
const istObjekt = (v) => Boolean(v && typeof v === "object" && !Array.isArray(v));
const istGueltigesDatum = (j, m, t) => {
  if (!(j >= 2000 && j <= 2199 && m >= 1 && m <= 12 && t >= 1 && t <= 31)) return null;
  const d = new Date(Date.UTC(j, m - 1, t));
  if (d.getUTCFullYear() !== j || d.getUTCMonth() !== m - 1 || d.getUTCDate() !== t) return null;
  return `${j}-${pad2(m)}-${pad2(t)}`;
};

/** 0-basierter Spaltenindex → Excel-Spaltenbuchstaben (0 → A, 25 → Z, 26 → AA). */
export function excelSpalte(spalte0) {
  let n = Number(spalte0);
  if (!Number.isInteger(n) || n < 0) return "";
  let s = "";
  while (n >= 0) {
    s = String.fromCharCode((n % 26) + 65) + s;
    n = Math.floor(n / 26) - 1;
  }
  return s;
}

/** 1-basierte Zeile/Spalte → A1-Zellreferenz. */
export const zelleA1 = (zeile1, spalte1) => (
  Number.isInteger(zeile1) && zeile1 >= 1 && Number.isInteger(spalte1) && spalte1 >= 1
    ? `${excelSpalte(spalte1 - 1)}${zeile1}`
    : undefined
);

/** Gemeinsames Quellenobjekt ohne undefinierte Felder. */
function quelleBauen({ format = "tabelle", blatt, seite, zeile, spalte, bbox, erkannteRolle, zuordnungsgrund, status }) {
  const q = { format };
  if (blatt !== undefined && blatt !== null && blatt !== "") q.blatt = String(blatt);
  if (Number.isInteger(seite) && seite >= 1) q.seite = seite;
  if (Number.isInteger(zeile) && zeile >= 1) q.zeile = zeile;
  if (Number.isInteger(spalte) && spalte >= 1) q.spalte = spalte;
  const zRef = zelleA1(zeile, spalte);
  if (zRef) q.zelle = zRef;
  if (Array.isArray(bbox) && bbox.length === 4 && bbox.every((n) => typeof n === "number" && Number.isFinite(n))) q.bbox = [...bbox];
  q.erkannteRolle = erkannteRolle;
  q.zuordnungsgrund = zuordnungsgrund;
  q.status = status;
  return q;
}

/** Rohtext einer Zelle lesen (unterstützt Objekt-Wrapper mit text/farbe/bbox/sichtbar/lesbar). */
function rohZellInfo(z) {
  if (z === null || z === undefined) return { text: "", farbe: null, bbox: null, versteckt: false, unlesbar: false, datumObj: null };
  if (istObjekt(z) && z.typ === "datum") {
    const d = datumAusZelle(z);
    return { text: d.wert || String(z.text ?? "").trim(), farbe: farbeVonObjekt(z), bbox: bboxVonObjekt(z), versteckt: false, unlesbar: Boolean(d.ungueltig), datumObj: d.wert || null };
  }
  if (istObjekt(z)) {
    const versteckt = z.versteckt === true || z.ausgeblendet === true || z.sichtbar === false || z.hidden === true;
    const unlesbar = z.unlesbar === true || z.lesbar === false || z.typ === "fehler";
    const text = typeof z.text === "string" ? zellBereinigen(z.text) : typeof z.wert === "string" ? zellBereinigen(z.wert) : typeof z.wert === "number" && Number.isFinite(z.wert) ? String(z.wert) : "";
    return { text, farbe: farbeVonObjekt(z), bbox: bboxVonObjekt(z), versteckt, unlesbar, datumObj: null };
  }
  return { text: bereinigterZellText(z), farbe: null, bbox: null, versteckt: false, unlesbar: false, datumObj: null };
}

function farbeVonObjekt(o) {
  const f = o.farbe ?? o.backgroundColor ?? o.bg ?? o.fill ?? null;
  if (typeof f !== "string") return null;
  const s = f.trim().toLowerCase();
  return s && s.length <= 32 && FARBE_RE.test(s) ? s : null;
}

function bboxVonObjekt(o) {
  return Array.isArray(o.bbox) && o.bbox.length === 4 && o.bbox.every((n) => typeof n === "number" && Number.isFinite(n))
    ? [...o.bbox]
    : null;
}

/** ISO-Woche (Montag bis Sonntag) berechnen — fail-closed ohne Jahr oder bei KW 53 in einem 52-Wochen-Jahr. */
export function isoWocheTage(jahr, kw) {
  if (!Number.isInteger(jahr) || jahr < 2000 || jahr > 2199 || !Number.isInteger(kw) || kw < 1 || kw > 53) return null;
  const jan4 = new Date(Date.UTC(jahr, 0, 4));
  const wochentagJan4 = jan4.getUTCDay() || 7; // Mo=1 .. So=7
  const moWoche1 = Date.UTC(jahr, 0, 4 - (wochentagJan4 - 1));
  const start = moWoche1 + (kw - 1) * 7 * 86400000;
  /* Gegenprüfung: Donnerstag der berechneten Woche muss im selben ISO-Jahr liegen. */
  const doMs = start + 3 * 86400000;
  const doDate = new Date(doMs);
  const doJahr = doDate.getUTCFullYear();
  if (doJahr !== jahr) return null;
  const tage = [];
  for (let i = 0; i < 7; i++) tage.push(new Date(start + i * 86400000).toISOString().slice(0, 10));
  return tage;
}

/** Wochentag aus kurzem oder vollem deutschen Text lesen (0=So .. 6=Sa, sonst null). */
function wochentagNummer(text) {
  const s = String(text ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
  return Object.prototype.hasOwnProperty.call(WOCHENTAG_MAP, s) ? WOCHENTAG_MAP[s] : null;
}

/** Wochentag gegen aufgelöstes ISO-Datum prüfen (kein stilles Datumsverschieben!). */
export function wochentagAbgleichen(datumIso, gefundenText) {
  const gNr = typeof gefundenText === "number" ? (gefundenText >= 0 && gefundenText <= 6 ? gefundenText : null) : wochentagNummer(gefundenText);
  if (gNr === null) return null;
  const d = datumAusZelle(datumIso);
  if (!d.wert) return null;
  const eNr = new Date(`${d.wert}T00:00:00Z`).getUTCDay();
  return { ok: eNr === gNr, datum: d.wert, erwartet: WOCHENTAG_KURZ[eNr], gefunden: WOCHENTAG_KURZ[gNr] };
}

/**
 * Jahr, Monat und KW ausschließlich aus ausdrücklichem Kontext ableiten (nie aus der Uhrzeit).
 * Meldet Konflikte bei widersprüchlichen Angaben.
 */
export function zeitraumAusKontext(texte = [], o = {}) {
  const jahre = new Set(), monate = new Set(), kws = new Set();
  if (Number.isInteger(o.jahr) && o.jahr >= 2000 && o.jahr <= 2199) jahre.add(o.jahr);
  if (Number.isInteger(o.monat) && o.monat >= 1 && o.monat <= 12) monate.add(o.monat);
  if (Number.isInteger(o.kw) && o.kw >= 1 && o.kw <= 53) kws.add(o.kw);

  for (const roh of Array.isArray(texte) ? texte : []) {
    const t = String(roh ?? "").trim();
    if (!t) continue;
    const im = ISO_MONAT_RE.exec(t);
    if (im) { jahre.add(Number(im[1])); monate.add(Number(im[2])); }
    const dm = DE_MONAT_RE.exec(t);
    if (dm) { monate.add(Number(dm[1])); jahre.add(Number(dm[2])); }
    const kw = KW_RE.exec(t);
    if (kw) {
      kws.add(Number(kw[1]));
      if (kw[2]) jahre.add(Number(kw[2]));
    }
    let ym;
    JAHR_RE.lastIndex = 0;
    while ((ym = JAHR_RE.exec(t)) !== null) jahre.add(Number(ym[1]));
    const woerter = bezNorm(t).split(/[^a-z]+/).filter(Boolean);
    for (const w of woerter) {
      if (Object.prototype.hasOwnProperty.call(MONAT_MAP, w)) monate.add(MONAT_MAP[w]);
    }
  }
  const jahrKonflikt = jahre.size > 1;
  const monatKonflikt = monate.size > 1;
  const kwKonflikt = kws.size > 1;
  return {
    jahr: jahre.size === 1 ? [...jahre][0] : null,
    monat: monate.size === 1 ? [...monate][0] : null,
    kw: kws.size === 1 ? [...kws][0] : null,
    jahrKonflikt,
    monatKonflikt,
    kwKonflikt,
  };
}

/** Einzelne Schichtzeit/-kombination in Segmente zerlegen (Nacht über Mitternacht, Teildienste, Mehrfachschichten, Pausen). */
export function schichtEintraegeAusText(rohText, o = {}) {
  const text = zellBereinigen(rohText);
  if (!text) return [];
  const normText = bezNorm(text);
  const bekannterDienst = Boolean(o.dIdx instanceof Map && normText && o.dIdx.has(normText));
  if (!bekannterDienst && (abwesend(normText) || istAbwesenheitsHinweis(text))) return [];
  /* Mehrfach-/Teildienst-Trenner außerhalb balancierter Klammern: Zeilenumbruch, /, ;, +, „ & “ (bewahrt F&B/B&B/R&D), Komma (kein Dezimalkomma zwischen Ziffern); Formelpräfixe bleiben unzerlegt. */
  const rohTeile = (!bekannterDienst && FORMEL_ZELLE_RE.test(text))
    ? [text]
    : spalteMehrfachSchichten(text);
  let feiertagsMarker = false;
  const teile = [];
  for (const rt of rohTeile) {
    const ohneKlammer = rt.replace(/\(\s*(?:ft|feiertag)\s*\)/gi, " ").replace(/\s+/g, " ").trim();
    if (ohneKlammer !== rt) feiertagsMarker = true;
    if (!ohneKlammer) continue;
    if (FEIERTAG_MARKER.has(bezNorm(ohneKlammer))) {
      feiertagsMarker = true;
      continue;
    }
    teile.push(ohneKlammer);
  }
  const aktiveTeile = teile.length > 0 ? teile : (feiertagsMarker ? [text] : []);
  const geteilt = aktiveTeile.length > 1;
  const aus = [];
  for (const teil of aktiveTeile) {
    const unsicherFragezeichen = teil.includes("?");
    const ana = analysiereSchichtSegment(teil);
    if (ana && (ana.verankert || ana.zeitUngueltig || ana.pauseUngueltig || ana.pauseWiderspruch)) {
      if (!ana.kuerzel && !ana.beginn) continue;
      aus.push({
        kuerzel: ana.kuerzel,
        beginn: ana.beginn || null,
        ende: ana.ende || null,
        ueberMitternacht: Boolean(ana.ueberMitternacht),
        endTagOffset: ana.endTagOffset || 0,
        geteilt,
        ...(ana.pauseMin !== null && ana.pauseMin !== undefined ? { pauseMin: ana.pauseMin } : {}),
        ...(ana.zeitUngueltig ? { zeitUngueltig: true } : {}),
        ...(ana.pauseUngueltig ? { pauseUngueltig: true } : {}),
        ...(ana.pauseWiderspruch ? { pauseWiderspruch: true } : {}),
        ...(unsicherFragezeichen ? { unsicherFragezeichen: true } : {}),
        ...(feiertagsMarker && teile.length > 0 ? { feiertagsMarker: true } : {}),
      });
      continue;
    }
    const z = ZEITBEREICH_RE.exec(teil);
    let beginn = null, ende = null, ueberMitternacht = false, endTagOffset = 0, rest = teil;
    if (z) {
      beginn = `${pad2(Number(z[1]))}:${z[2]}`;
      ende = `${pad2(Number(z[3]))}:${z[4]}`;
      const bMin = Number(z[1]) * 60 + Number(z[2]);
      const eMin = Number(z[3]) * 60 + Number(z[4]);
      if (eMin <= bMin) { ueberMitternacht = true; endTagOffset = 1; }
      rest = teil.replace(z[0], " ").replace(/[()]/g, " ").replace(/\s+/g, " ").trim();
    }
    const kuerzel = rest || (beginn && ende ? `${beginn}-${ende}` : "");
    if (!kuerzel && !beginn) continue;
    aus.push({
      kuerzel,
      beginn,
      ende,
      ueberMitternacht,
      endTagOffset,
      geteilt,
      ...(unsicherFragezeichen ? { unsicherFragezeichen: true } : {}),
      ...(feiertagsMarker && teile.length > 0 ? { feiertagsMarker: true } : {}),
    });
  }
  return aus;
}

/** Strikte Trennung des Zellzustands (leer / nicht_sichtbar / nicht_lesbar / abwesenheit / dienstfrei / dienst). */
export function zelleAnalysieren(rohZelle, o = {}) {
  const info = rohZellInfo(rohZelle);
  const maxLaenge = o.maxLaenge ?? ALTPLAN_GRENZEN.feldLaenge;
  const farbHinweis = info.farbe ? info.farbe : null;
  if (info.versteckt) {
    return { zellZustand: "nicht_sichtbar", grund: "ausgeblendet", farbHinweis, bbox: info.bbox, schichten: [] };
  }
  if (info.unlesbar) {
    return { zellZustand: "nicht_lesbar", grund: "unlesbar", farbHinweis, bbox: info.bbox, schichten: [] };
  }
  const t = info.text;
  if (!t) {
    return { zellZustand: "leer", grund: farbHinweis ? "farbe_ohne_text" : "leer", farbHinweis, bbox: info.bbox, schichten: [] };
  }
  if (t.length > maxLaenge) {
    return { zellZustand: "nicht_lesbar", grund: "zu_lang", farbHinweis, bbox: info.bbox, schichten: [] };
  }
  if (NICHT_SICHTBAR_TEXT.test(t)) {
    return { zellZustand: "nicht_sichtbar", grund: "markiert_ausgeblendet", farbHinweis, bbox: info.bbox, schichten: [] };
  }
  if (NICHT_LESBAR_TEXT.test(t)) {
    return { zellZustand: "nicht_lesbar", grund: "fehlertext", farbHinweis, bbox: info.bbox, schichten: [] };
  }
  const n = bezNorm(t);
  const bekannterDienst = Boolean(o.dIdx instanceof Map && n && o.dIdx.has(n));
  /* Explizite Abwesenheit: strikt ohne Rohwert, ohne Diagnose, ohne Grund! Konfigurierte Dienstarten des Betriebs (z. B. OP) haben Vorrang wie in altplan.mjs. */
  if (!bekannterDienst && (abwesend(n) || istAbwesenheitsHinweis(t))) {
    return { zellZustand: "abwesenheit", hinweis: ABW_TEXT, grund: "abwesenheit", farbHinweis, bbox: info.bbox, schichten: [] };
  }
  if (FREI_MARKER.has(t.toLowerCase()) || FREI_MARKER.has(n)) {
    return { zellZustand: "dienstfrei", grund: "frei_markierung", farbHinweis, bbox: info.bbox, schichten: [] };
  }
  if (!bekannterDienst && FORMEL_ZELLE_RE.test(t)) {
    return { zellZustand: "nicht_lesbar", grund: "formel_inhalt", farbHinweis, bbox: info.bbox, schichten: [] };
  }
  const schichten = schichtEintraegeAusText(t, { dIdx: o.dIdx });
  if (!schichten.length) {
    return { zellZustand: "nicht_lesbar", grund: "leer_nach_zerlegung", farbHinweis, bbox: info.bbox, schichten: [] };
  }
  return { zellZustand: "dienst", rohKuerzel: t, grund: "schichttext", farbHinweis, bbox: info.bbox, schichten };
}

/**
 * Legendenbereich aus einer Tabelle lesen (mit SHA-256-Hash zur Änderungserkennung und Konflikterkennung).
 * Keine Personendaten im Hash oder in den Konflikten!
 */
export function legendeAusTabelle(tabelle, o = {}) {
  const eintraege = [];
  const konflikte = [];
  const zeilenGenutzt = new Set();
  if (!Array.isArray(tabelle)) return { eintraege, konflikte, legendeHash: null, zeilenGenutzt };

  const format = o.format || "tabelle";
  const bedeutungZuRolle = (text) => {
    const n = bezNorm(text);
    if (!n) return "unbekannt";
    if (abwesend(n) || istAbwesenheitsHinweis(text)) return "abwesenheit";
    if (/\b(frei|dienstfrei|off|ruhetag|freier tag)\b/.test(n)) return "dienstfrei";
    if (/\b(frueh|fruh|spat|spaet|nacht|dienst|schicht|tagdienst|bereitschaft|teildienst)\b/.test(n) || ZEITBEREICH_RE.test(text)) return "dienst";
    return "unbekannt";
  };

  /* Konflikterkennung intern über den Rohschlüssel; in der Ausgabe werden Abwesenheitskürzel vollständig maskiert. */
  const rollenJeCode = new Map();
  const abwesenheitCodeHashes = new Set();
  const hashTeile = [];
  let inLegende = false;
  for (let i = 0; i < tabelle.length; i++) {
    const z = tabelle[i];
    if (!Array.isArray(z)) { inLegende = false; continue; }
    const infos = z.map((c) => rohZellInfo(c));
    const texte = infos.map((x) => x.text).filter(Boolean);
    if (!texte.length) { if (inLegende) inLegende = false; continue; }
    if (texte.length === 1 && LEGENDE_TITEL.test(texte[0])) { inLegende = true; zeilenGenutzt.add(i); continue; }
    if (!inLegende && texte[0] && LEGENDE_TITEL.test(texte[0])) { inLegende = true; }
    if (!inLegende) continue;

    /* Zwei-Spalten-Zeile (Kürzel/Farbzelle | Bedeutung), oder „Kürzel = Bedeutung“. */
    const erstIdx = infos.findIndex((x) => x.text || x.farbe);
    if (erstIdx < 0) continue;
    const erst = infos[erstIdx];
    const zweit = infos.slice(erstIdx + 1).find((x) => x.text);
    let kuerzel = "", bedeutung = "", farbe = erst.farbe || null;
    if (zweit) {
      kuerzel = erst.text;
      bedeutung = zweit.text;
      farbe = farbe || zweit.farbe || null;
    } else {
      const m = /^([^:=–-]+?)\s*[:=–-]\s*(.+)$/.exec(erst.text);
      if (m) { kuerzel = m[1].trim(); bedeutung = m[2].trim(); }
      else { inLegende = false; continue; }
    }
    /* Kopf einer neuen Datentabelle beendet die Legende. */
    if (kopfNormalisieren(kuerzel) && Object.keys(SYN).some((f) => SYN[f].includes(kopfNormalisieren(kuerzel))) && !ZEITBEREICH_RE.test(bedeutung) && bedeutungZuRolle(bedeutung) === "unbekannt") {
      inLegende = false;
      continue;
    }
    const normCode = kuerzel ? bezNorm(kuerzel) : "";
    const kuerzelIstAbw = Boolean(kuerzel && (abwesend(normCode) || istAbwesenheitsHinweis(kuerzel)));
    const rolle = kuerzelIstAbw ? "abwesenheit" : bedeutungZuRolle(bedeutung);
    const zB = ZEITBEREICH_RE.exec(bedeutung);
    const beginn = zB ? `${pad2(Number(zB[1]))}:${zB[2]}` : null;
    const ende = zB ? `${pad2(Number(zB[3]))}:${zB[4]}` : null;
    const ueberMitternacht = Boolean(zB && (Number(zB[3]) * 60 + Number(zB[4]) <= Number(zB[1]) * 60 + Number(zB[2])));
    zeilenGenutzt.add(i);
    if (normCode) {
      if (!rollenJeCode.has(normCode)) rollenJeCode.set(normCode, new Set());
      rollenJeCode.get(normCode).add(rolle);
      if (rolle === "abwesenheit") {
        abwesenheitCodeHashes.add(createHash("sha256").update(normCode).digest("hex").slice(0, 12));
      }
    }
    hashTeile.push(JSON.stringify([
      normCode,
      farbe || "",
      rolle,
      beginn || "",
      ende || "",
      rolle === "abwesenheit" ? "" : bezNorm(bedeutung),
    ]));
    eintraege.push({
      kuerzel: rolle === "abwesenheit" ? null : (kuerzel || null),
      normCode: rolle === "abwesenheit" ? null : normCode,
      farbe,
      rolle,
      bedeutung: rolle === "abwesenheit" ? ABW_TEXT : bedeutung.slice(0, ALTPLAN_GRENZEN.feldLaenge),
      ...(beginn && ende ? { beginn, ende, ueberMitternacht } : {}),
      quelle: quelleBauen({ format, blatt: o.blatt, seite: o.seite, zeile: i + 1, spalte: erstIdx + 1, bbox: erst.bbox, erkannteRolle: "legende", zuordnungsgrund: "legende_zeile", status: rolle === "unbekannt" ? "pruefen" : "sicher" }),
    });
  }

  /* Konflikterkennung: gleiches Kürzel mit widersprüchlicher Rolle (z. B. F = Frühdienst UND F = Frei). */
  for (const [code, rollen] of rollenJeCode) {
    if (rollen.size > 1) {
      konflikte.push({ typ: "legende_konflikt", codeHash: createHash("sha256").update(code).digest("hex").slice(0, 12), rollen: [...rollen].sort() });
    }
  }

  const hashQuelle = hashTeile.sort().join("\n");
  const legendeHash = eintraege.length ? createHash("sha256").update(hashQuelle).digest("hex") : null;
  const ergebnis = { eintraege, konflikte, legendeHash, zeilenGenutzt };
  Object.defineProperty(ergebnis, "abwesenheitCodeHashes", { value: abwesenheitCodeHashes, enumerable: false });
  return ergebnis;
}

/* ---------- Mandanten-/Standort-/Vorlagen-spezifische bestätigte Mappings ---------- */

const scopeWertOk = (v) => typeof v === "string" && v.trim().length > 0 && v.trim().length <= 128;

/** Fail-closed Scopeschlüssel: ohne mandantId, standortId UND vorlageId gibt es KEINEN Schlüssel (kein globales Lernen!).
 * @param {{ mandantId?: any, standortId?: any, vorlageId?: any }} [o]
 */
export function zuordnungScopeSchluessel({ mandantId, standortId, vorlageId } = {}) {
  if (!scopeWertOk(mandantId) || !scopeWertOk(standortId) || !scopeWertOk(vorlageId)) return null;
  return JSON.stringify([mandantId.trim(), standortId.trim(), vorlageId.trim()]);
}

/** Leere, rein speichergebundene Mapping-Sammlung erstellen. */
export const mappingSammlungErstellen = () => ({ fassung: 1, eintraege: [] });

function mappingZielBereinigen(ziel) {
  if (!istObjekt(ziel)) return null;
  if (ziel.rolle === "abwesenheit") {
    /* Strikt ohne Art/Diagnose/Grund! */
    return { rolle: "abwesenheit", hinweis: ABW_TEXT };
  }
  if (!["dienst", "dienstfrei"].includes(ziel.rolle)) return null;
  const aus = { rolle: ziel.rolle };
  if (ziel.rolle === "dienst") {
    if (typeof ziel.dienstId !== "string" || !ziel.dienstId.trim()) return null;
    aus.dienstId = ziel.dienstId.trim().slice(0, 64);
  }
  return aus;
}

/** Bestätigtes Mapping anlegen (streng auf mandantId + standortId + vorlageId begrenzt, nie global!). */
export function mappingBestaetigen(sammlung, eingabe = {}) {
  const scope = zuordnungScopeSchluessel(eingabe);
  if (!scope) return { ok: false, code: "SCOPE_FEHLT", nachricht: "Mandant, Standort und Vorlage sind für gespeicherte Zuordnungen Pflicht." };
  if (!MAPPING_TYPEN.includes(eingabe.typ)) return { ok: false, code: "TYP_UNGUELTIG", nachricht: "Unbekannter Zuordnungstyp." };
  const rohCode = String(eingabe.rohCode ?? "").trim();
  const normCode = eingabe.typ === "farbe" ? rohCode.toLowerCase() : bezNorm(rohCode);
  if (!normCode || normCode.length > ALTPLAN_GRENZEN.feldLaenge) return { ok: false, code: "CODE_UNGUELTIG", nachricht: "Zuordnungsschlüssel ungültig." };
  const ziel = mappingZielBereinigen(eingabe.ziel);
  if (!ziel) return { ok: false, code: "ZIEL_UNGUELTIG", nachricht: "Zuordnungsziel ungültig." };
  if (!scopeWertOk(eingabe.bestaetigtVon)) return { ok: false, code: "BESTAETIGUNG_FEHLT", nachricht: "Zuordnungen erfordern eine ausdrückliche Bestätigung." };
  if (typeof eingabe.zeitpunkt !== "string" || !eingabe.zeitpunkt.trim()) return { ok: false, code: "ZEITPUNKT_FEHLT", nachricht: "Zeitpunkt fehlt." };
  const legendeHash = typeof eingabe.legendeHash === "string" && /^[0-9a-f]{64}$/.test(eingabe.legendeHash) ? eingabe.legendeHash : null;

  const id = `map-${createHash("sha256").update(`${scope}|${eingabe.typ}|${normCode}`).digest("hex").slice(0, 16)}`;
  const basis = sammlung && Array.isArray(sammlung.eintraege) ? sammlung.eintraege.slice() : [];
  const altIdx = basis.findIndex((e) => e.id === id);
  const eintrag = {
    id,
    scope,
    mandantId: eingabe.mandantId.trim(),
    standortId: eingabe.standortId.trim(),
    vorlageId: eingabe.vorlageId.trim(),
    typ: eingabe.typ,
    normCode,
    ziel,
    legendeHash,
    status: "aktiv",
    widerrufen: false,
    version: altIdx >= 0 ? basis[altIdx].version + 1 : 1,
    bestaetigtVon: eingabe.bestaetigtVon.trim(),
    bestaetigtAm: eingabe.zeitpunkt.trim(),
    ...(altIdx >= 0 ? { vorversion: basis[altIdx].version } : {}),
  };
  if (altIdx >= 0) basis[altIdx] = eintrag; else basis.push(eintrag);
  return { ok: true, eintrag, sammlung: { fassung: 1, eintraege: basis } };
}

/** Bestehendes Mapping im selben Scope bearbeiten (cross-tenant/site/template strikt gesperrt). */
export function mappingBearbeiten(sammlung, eingabe = {}) {
  const scope = zuordnungScopeSchluessel(eingabe);
  if (!scope) return { ok: false, code: "SCOPE_FEHLT" };
  const ziel = mappingZielBereinigen(eingabe.ziel);
  if (!ziel) return { ok: false, code: "ZIEL_UNGUELTIG" };
  if (!scopeWertOk(eingabe.geaendertVon)) return { ok: false, code: "BESTAETIGUNG_FEHLT" };
  const basis = sammlung && Array.isArray(sammlung.eintraege) ? sammlung.eintraege.slice() : [];
  const idx = basis.findIndex((e) => e.id === eingabe.id && e.scope === scope);
  if (idx < 0) return { ok: false, code: "NICHT_GEFUNDEN" };
  const legendeHash = eingabe.legendeHash === undefined
    ? basis[idx].legendeHash
    : (typeof eingabe.legendeHash === "string" && /^[0-9a-f]{64}$/.test(eingabe.legendeHash) ? eingabe.legendeHash : null);
  const aktualisiert = {
    ...basis[idx],
    ziel,
    legendeHash,
    status: "aktiv",
    widerrufen: false,
    version: basis[idx].version + 1,
    bestaetigtVon: eingabe.geaendertVon.trim(),
    bestaetigtAm: typeof eingabe.zeitpunkt === "string" && eingabe.zeitpunkt.trim() ? eingabe.zeitpunkt.trim() : basis[idx].bestaetigtAm,
  };
  basis[idx] = aktualisiert;
  return { ok: true, eintrag: aktualisiert, sammlung: { fassung: 1, eintraege: basis } };
}

/** Mapping im selben Scope widerrufen (bleibt nachvollziehbar, wirkt aber sofort nicht mehr). */
export function mappingWiderrufen(sammlung, eingabe = {}) {
  const scope = zuordnungScopeSchluessel(eingabe);
  if (!scope) return { ok: false, code: "SCOPE_FEHLT" };
  if (!scopeWertOk(eingabe.widerrufenVon)) return { ok: false, code: "BESTAETIGUNG_FEHLT" };
  const basis = sammlung && Array.isArray(sammlung.eintraege) ? sammlung.eintraege.slice() : [];
  const idx = basis.findIndex((e) => e.id === eingabe.id && e.scope === scope);
  if (idx < 0) return { ok: false, code: "NICHT_GEFUNDEN" };
  const widerrufen = {
    ...basis[idx],
    status: "widerrufen",
    widerrufen: true,
    widerrufenVon: eingabe.widerrufenVon.trim(),
    widerrufenAm: typeof eingabe.zeitpunkt === "string" && eingabe.zeitpunkt.trim() ? eingabe.zeitpunkt.trim() : null,
    version: basis[idx].version + 1,
  };
  basis[idx] = widerrufen;
  return { ok: true, eintrag: widerrufen, sammlung: { fassung: 1, eintraege: basis } };
}

/** Mapping streng nach Scope auflösen; bei Legendenänderung oder Konflikt wird neu gefragt. */
export function mappingAufloesen(sammlung, abfrage = {}) {
  const scope = zuordnungScopeSchluessel(abfrage);
  if (!scope || !sammlung || !Array.isArray(sammlung.eintraege)) return { status: "kein_treffer" };
  const normCode = abfrage.typ === "farbe" ? String(abfrage.rohCode ?? "").trim().toLowerCase() : bezNorm(abfrage.rohCode);
  if (!normCode) return { status: "kein_treffer" };
  const eintrag = sammlung.eintraege.find((e) => e && e.scope === scope && e.typ === abfrage.typ && e.normCode === normCode);
  if (!eintrag || eintrag.widerrufen === true || eintrag.status !== "aktiv") return { status: "kein_treffer" };
  const aktHash = typeof abfrage.aktLegendeHash === "string" && /^[0-9a-f]{64}$/.test(abfrage.aktLegendeHash) ? abfrage.aktLegendeHash : null;
  if (eintrag.legendeHash !== aktHash) {
    return { status: "neu_bestaetigen", grund: "legende_geaendert", eintragId: eintrag.id };
  }
  const konfliktRollen = Array.isArray(abfrage.konfliktRollen) ? abfrage.konfliktRollen : [];
  if (konfliktRollen.some((r) => r && r !== "unbekannt" && r !== eintrag.ziel.rolle)) {
    return { status: "neu_bestaetigen", grund: "legende_konflikt", eintragId: eintrag.id };
  }
  return { status: "treffer", eintragId: eintrag.id, ziel: eintrag.ziel, version: eintrag.version };
}

/* ---------- Block- & Mehrzeilen-Header-Erkennung ---------- */

function blockBannerLesen(zeileInfos) {
  const texte = zeileInfos.map((x) => x.text).filter(Boolean);
  if (!texte.length) return null;
  const gesamt = texte.join(" | ").normalize("NFC");
  /** @type {Record<string, any>} */
  const meta = {};
  const zr = zeitraumAusKontext([gesamt]);
  if (zr.jahr) meta.jahr = zr.jahr;
  if (zr.monat) meta.monat = zr.monat;
  if (zr.kw) meta.kw = zr.kw;
  if (zr.jahrKonflikt) meta.jahrKonflikt = true;
  if (zr.monatKonflikt) meta.monatKonflikt = true;

  BANNER_KEY_VAL_RE.lastIndex = 0;
  let bm;
  while ((bm = BANNER_KEY_VAL_RE.exec(gesamt)) !== null) {
    const keyNorm = bannerKeyNorm(bm[1]);
    for (const [feld, synListe] of Object.entries(BLOCK_FELD_SYN)) {
      if (!(feld in meta) && synListe.includes(keyNorm)) {
        meta[feld] = bm[2].trim().slice(0, ALTPLAN_GRENZEN.feldLaenge);
      }
    }
  }
  /* Banner ohne Doppelpunkt nur bei kurzer Überschriftzeile (1–2 belegte Zellen) und eindeutigem Zeitraum/Block-Präfix. */
  const kurzZeile = texte.length <= 2 && !zeileInfos.some((x) => wochentagNummer(x.text) !== null && texte.length >= 5);
  if (!Object.keys(meta).length) return null;
  if (!kurzZeile && !meta.standort && !meta.gruppe && !meta.schichtblock) return null;
  return { meta, rohText: gesamt };
}

function ocrMehrdeutigGrund(rawCode, dIdx) {
  const raw = zellBereinigen(rawCode);
  if (!raw || raw.length > 24) return null;
  if (!ZEITBEREICH_RE.test(raw)) {
    const zeitFix = raw
      .replace(/([0-9:])[Oo](?=[0-9:])/g, "$10")
      .replace(/(^|[\s\-–—])[Oo](?=[0-9]:|[0-9]{1}:)/g, "$10")
      .replace(/([0-9:])[Il](?=[0-9:])/g, "$11")
      .replace(/(^|[\s\-–—])[Il](?=[0-9]:)/g, "$11");
    if (zeitFix !== raw && ZEITBEREICH_RE.test(zeitFix)) return "zeit_ocr_mehrdeutig";
  }
  const token = bezNorm(raw);
  if (!token || token.length > 12 || !/[o0il1]/.test(token)) return null;
  if (dIdx.has(token) || abwesend(token)) return null;
  const swapO0 = (s) => s.replace(/0/g, "o");
  const swap0O = (s) => s.replace(/o/g, "0");
  const swapI1 = (s) => s.replace(/[il]/g, "1");
  const swap1I = (s) => s.replace(/1/g, "i");
  const swap1L = (s) => s.replace(/1/g, "l");
  const kandidaten = new Set([
    swapO0(token),
    swap0O(token),
    swapI1(token),
    swap1I(token),
    swap1L(token),
    swapI1(swapO0(token)),
    swap1I(swap0O(token)),
    swapI1(swap0O(token)),
    swap1L(swap0O(token)),
  ]);
  kandidaten.delete(token);
  for (const k of kandidaten) {
    if (dIdx.has(k) && !abwesend(k)) return "kuerzel_ocr_mehrdeutig";
  }
  return null;
}

/**
 * @returns {{ typ: string, datum?: string, wtTxt?: string|null, tag?: number, monat?: number, wt?: number, text?: string, tagHint?: string|null } | null}
 */
function spaltenDatumKandidat(info, kontext, tagHint = null) {
  if (info.datumObj) return { typ: "datum", datum: info.datumObj, ...(tagHint ? { wtTxt: tagHint } : {}) };
  const t = zellBereinigen(info.text);
  if (!t) return null;
  const { datumText, wtTxt: inlineWt } = kombiDatumUndWochentag(t);
  const wtEff = tagHint || inlineWt || null;
  const d = datumAusZelle(datumText);
  if (d.wert) return { typ: "datum", datum: d.wert, ...(wtEff ? { wtTxt: wtEff } : {}) };
  const dm = tagMonatOhneJahrLesen(datumText);
  if (dm) {
    if (!kontext.jahr || kontext.jahrKonflikt) return { typ: "jahr_fehlt", tag: dm.tag, monat: dm.monat, ...(wtEff ? { wtTxt: wtEff } : {}) };
    const iso = istGueltigesDatum(kontext.jahr, dm.monat, dm.tag);
    return iso ? { typ: "datum", datum: iso, ...(wtEff ? { wtTxt: wtEff } : {}) } : { typ: "ungueltig" };
  }
  const nt = NUR_TAG_RE.exec(datumText);
  if (nt) {
    const tagNr = Number(nt[1]);
    if (tagNr >= 1 && tagNr <= 31) {
      if (!kontext.jahr || kontext.jahrKonflikt) return { typ: "tag_ohne_jahr", tag: tagNr, ...(wtEff ? { wtTxt: wtEff } : {}) };
      if (!kontext.monat || kontext.monatKonflikt) return { typ: "tag_ohne_monat", tag: tagNr, ...(wtEff ? { wtTxt: wtEff } : {}) };
      const iso = istGueltigesDatum(kontext.jahr, kontext.monat, tagNr);
      return iso ? { typ: "tag", datum: iso, tag: tagNr, ...(wtEff ? { wtTxt: wtEff } : {}) } : { typ: "ungueltig", tag: tagNr };
    }
  }
  const wt = wochentagNummer(t);
  if (wt !== null) return { typ: "wochentag", wt, text: t, tagHint };
  return null;
}

function personAusZeilenFeldern(zeileInfos, felder) {
  const p = {};
  for (const f of PERSONENFELDER) if (f in felder && zeileInfos[felder[f]]) {
    const t = zeileInfos[felder[f]].text;
    if (t) p[f] = t;
  }
  const teile = p.name ? p.name.split(",").map((s) => s.trim()) : [];
  if (teile.length === 2 && teile[0] && teile[1] && !p.nachname && !p.vorname) {
    delete p.name; p.nachname = teile[0]; p.vorname = teile[1];
  }
  return p;
}

function personAusText(text, pnrText = null) {
  const p = {};
  if (pnrText) p.personalnummer = pnrText.trim();
  const s = String(text ?? "").trim();
  if (!s) return p;
  if (/^(?:[a-z]{1,4}[-_])?\d{2,10}$/i.test(s) && !p.personalnummer) { p.personalnummer = s; return p; }
  const teile = s.split(",").map((x) => x.trim());
  if (teile.length === 2 && teile[0] && teile[1]) { p.nachname = teile[0]; p.vorname = teile[1]; }
  else p.name = s;
  return p;
}

function personAnSchluessel(p) {
  if (p.personalnummer) return `pnr:${bezNorm(p.personalnummer)}`;
  if (p.nachname && p.vorname) return `name:${bezNorm(p.nachname)}|${bezNorm(p.vorname)}`;
  if (p.name) return `name:${bezNorm(p.name)}`;
  return null;
}

function dienstartenIndex(dienstarten) {
  const map = new Map();
  for (const da of Array.isArray(dienstarten) ? dienstarten : []) {
    if (!da || typeof da !== "object") continue;
    for (const raw of [da.kurz, da.name]) {
      const k = bezNorm(raw);
      if (!k) continue;
      if (!map.has(k)) map.set(k, new Set());
      map.get(k).add(String(da.id));
    }
  }
  return map;
}

function spaltenBuchstaben(index0) {
  let n = index0 + 1;
  let out = "";
  while (n > 0) {
    const rest = (n - 1) % 26;
    out = String.fromCharCode(65 + rest) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function hexAusZellFarbe(rohFarbe) {
  if (typeof rohFarbe === "string") return farbeVonObjekt({ farbe: rohFarbe });
  if (istObjekt(rohFarbe)) {
    if (rohFarbe.patternType === "none") return null;
    if (typeof rohFarbe.rgb === "string") {
      const r = rohFarbe.rgb.trim().replace(/^#/, "");
      if (/^[0-9a-fA-F]{6}$/.test(r)) return farbeVonObjekt({ farbe: `#${r}` });
      if (/^[0-9a-fA-F]{8}$/.test(r) && r.slice(0, 2).toLowerCase() !== "00") return farbeVonObjekt({ farbe: `#${r.slice(2)}` });
    }
    return farbeVonObjekt(rohFarbe);
  }
  return null;
}

function tabelleMitZellFarben(tabelle, zellFarben, opt = {}) {
  if (!istObjekt(zellFarben) || !Object.keys(zellFarben).length) return tabelle;
  const zOff = Number.isInteger(opt.zeilenOffset) && opt.zeilenOffset >= 0 ? opt.zeilenOffset : 0;
  const sOff = Number.isInteger(opt.spaltenOffset) && opt.spaltenOffset >= 0 ? opt.spaltenOffset : 0;
  return tabelle.map((zeile, r) => {
    if (!Array.isArray(zeile)) return zeile;
    let kopie = null;
    for (let c = 0; c < zeile.length; c++) {
      const ref = `${spaltenBuchstaben(c + sOff)}${r + zOff + 1}`;
      const farbe = hexAusZellFarbe(zellFarben[ref]);
      if (!farbe) continue;
      const cell = zeile[c];
      if (istObjekt(cell)) {
        if (farbeVonObjekt(cell)) continue;
        if (!kopie) kopie = [...zeile];
        kopie[c] = { ...cell, farbe };
      } else {
        if (!kopie) kopie = [...zeile];
        kopie[c] = { wert: cell === null || cell === undefined ? "" : cell, farbe };
      }
    }
    return kopie || zeile;
  });
}

/**
 * Mehrblock-fähige, deterministische Analyse einer Tabelle (Listen, Personen×Tage-Matrizen,
 * transponierte Tage×Personen-Matrizen, Wochenpläne, mehrzeilige/versetzte Köpfe, Legenden,
 * Wochentags-Gegenprüfung, Nacht-/Teildienste, Mehrfachschichten, Personenabgleich & Scoped Mappings).
 * @param {unknown} tabelle
 * @param {{
 *   jahr?: number, monat?: number, kw?: number, dateiname?: string, format?: string, blatt?: string, seite?: number,
 *   dienstarten?: any[], personen?: any[], mappings?: any, mandantId?: string, standortId?: string, vorlageId?: string,
 *   maxKopfSuche?: number,
 * }} [o]
 */
export function altplanStrukturAusTabelle(tabelle, o = {}) {
  const format = o.format || "tabelle";
  if (!Array.isArray(tabelle) || !tabelle.length) {
    return { status: "nicht_erkannt", grund: "leer", bloecke: [], eintraege: [], eintraegeProPersonTag: {}, legende: legendeAusTabelle([], o), rueckfragen: [], unbekannteKuerzel: [] };
  }
  if (tabelle.length > STRUKTUR_GRENZEN.maxZeilen) {
    return { status: "nicht_erkannt", grund: "zu_gross", bloecke: [], eintraege: [], eintraegeProPersonTag: {}, legende: legendeAusTabelle([], o), rueckfragen: [], unbekannteKuerzel: [] };
  }
  tabelle = tabelleMitZellFarben(tabelle, o.zellFarben, { zeilenOffset: o.zeilenOffset, spaltenOffset: o.spaltenOffset });

  const legende = legendeAusTabelle(tabelle, o);
  const abwLegendeHashes = legende.abwesenheitCodeHashes instanceof Set ? legende.abwesenheitCodeHashes : new Set();
  const gemerkteLegKonflikte = new Set(legende.konflikte.map((lk) => lk.codeHash));
  const legendeNachCode = new Map();
  for (const e of legende.eintraege) {
    if (!e.normCode) continue;
    if (!legendeNachCode.has(e.normCode)) legendeNachCode.set(e.normCode, []);
    legendeNachCode.get(e.normCode).push(e);
  }
  const legendeNachFarbe = new Map();
  for (const e of legende.eintraege) {
    if (!e.farbe) continue;
    if (!legendeNachFarbe.has(e.farbe)) legendeNachFarbe.set(e.farbe, []);
    legendeNachFarbe.get(e.farbe).push(e);
  }

  const dIdx = dienstartenIndex(o.dienstarten);
  const daById = new Map();
  for (const da of Array.isArray(o.dienstarten) ? o.dienstarten : []) {
    if (da && typeof da === "object" && da.id !== undefined && da.id !== null) daById.set(String(da.id), da);
  }
  const zeitenMitDienstart = (dienstId, shBeginn, shEnde, shUeber, shOffset) => {
    let beginn = shBeginn ?? null;
    let ende = shEnde ?? null;
    let ueberMitternacht = Boolean(shUeber);
    let endTagOffset = shOffset ?? 0;
    if (!beginn && !ende && dienstId && daById.has(dienstId)) {
      const da = daById.get(dienstId);
      const b = zeit(da.start);
      const e = zeit(da.ende);
      if (b && e) {
        beginn = b;
        ende = e;
        const [bh, bm] = b.split(":").map(Number);
        const [eh, em] = e.split(":").map(Number);
        ueberMitternacht = eh * 60 + em <= bh * 60 + bm;
        endTagOffset = ueberMitternacht ? 1 : 0;
      }
    }
    return { beginn, ende, ueberMitternacht, endTagOffset };
  };
  const personenListe = Array.isArray(o.personen) ? o.personen : [];
  const basisKontext = zeitraumAusKontext([o.dateiname || "", o.blatt || ""], o);
  const maxKopf = Math.min(o.maxKopfSuche ?? STRUKTUR_GRENZEN.maxKopfSuche, tabelle.length);
  const zeilenInfos = tabelle.map((z) => (Array.isArray(z) ? z.map((c) => rohZellInfo(c)) : []));
  const rueckfragen = [];
  const merkeFrage = (f) => { if (rueckfragen.length < STRUKTUR_GRENZEN.maxRueckfragen) rueckfragen.push(f); };
  const unbekanntMap = new Map();
  const merkeUnbekannt = (codeNorm, quelle) => {
    if (!unbekanntMap.has(codeNorm)) unbekanntMap.set(codeNorm, { index: unbekanntMap.size + 1, anzahl: 0, quellen: [] });
    const u = unbekanntMap.get(codeNorm);
    u.anzahl++;
    if (u.quellen.length < 20) u.quellen.push(quelle);
  };

  for (const lk of legende.konflikte) {
    merkeFrage({ id: `rf-legende-${lk.codeHash}`, typ: "legende_konflikt", blockId: null, rollen: lk.rollen, frage: "Ein Kürzel ist in der Legende widersprüchlich definiert. Bitte klären." });
  }

  /* Schichtkürzel / Farbe anhand von Dienstarten, Legende und optionalen Scoped Mappings einstufen. */
  const blockEintraegeHerabstufen = (abIndex) => {
    for (let k = abIndex; k < eintraege.length; k++) {
      const s = eintraege[k].quelle.status;
      if (s === "sicher" || s === "pruefen") eintraege[k].quelle.status = "klaeren";
    }
  };
  const pruefePauseGegenDienstart = (da, segBeginn, segEnde, pauseMin) => {
    if (pauseMin === null || pauseMin === undefined || !Number.isFinite(pauseMin)) return { ok: true };
    const b = segBeginn || (da ? zeit(da.start) : null);
    const e = segEnde || (da ? zeit(da.ende) : null);
    if (b && e) {
      const [bh, bm] = b.split(":").map(Number);
      const [eh, em] = e.split(":").map(Number);
      let bMin = bh * 60 + bm;
      let eMin = eh * 60 + em;
      if (eMin <= bMin) eMin += 1440;
      const dauerMin = eMin - bMin;
      if (pauseMin >= dauerMin) return { widerspruch: true };
      const nettoMin = dauerMin - pauseMin;
      const gesetzlichZuKurz = (nettoMin > 540 && pauseMin < 45) || (nettoMin > 360 && pauseMin < 30);
      const daAbweichung = Number.isFinite(da?.pause) && da.pause !== pauseMin;
      if (gesetzlichZuKurz || daAbweichung) return { abweichung: true, gesetzlichZuKurz, daAbweichung };
    } else if (Number.isFinite(da?.pause) && da.pause !== pauseMin) {
      return { abweichung: true, gesetzlichZuKurz: false, daAbweichung: true };
    }
    return { ok: true };
  };
  const pruefeDienstartAbweichung = (basisRes, seg) => {
    if (!seg || basisRes.status !== "sicher" || !basisRes.dienstId || basisRes.dienstId === "-" || !daById.has(basisRes.dienstId)) {
      return basisRes;
    }
    const da = daById.get(basisRes.dienstId);
    let akt = basisRes;
    if (seg.beginn && seg.ende) {
      const daStart = zeit(da.start);
      const daEnde = zeit(da.ende);
      if (daStart && daEnde && (seg.beginn !== daStart || seg.ende !== daEnde)) {
        akt = { ...akt, status: "pruefen", zuordnungsgrund: "dienstart_zeitabweichung", zeitAbweichung: true };
      }
    }
    if (seg.pauseMin !== null && seg.pauseMin !== undefined) {
      const pRes = pruefePauseGegenDienstart(da, seg.beginn, seg.ende, seg.pauseMin);
      if (pRes.widerspruch) {
        return { status: "klaeren", zuordnungsgrund: "pause_widerspruch", dienstId: null };
      }
      if (pRes.abweichung) {
        akt = {
          ...akt,
          status: "pruefen",
          zuordnungsgrund: akt.zeitAbweichung ? akt.zuordnungsgrund : "dienstart_pausenabweichung",
          pauseAbweichung: true,
        };
      }
    }
    return akt;
  };
  const schichtBewerten = (analysiert, seg, extraStatus = null, extraGrund = null) => {
    /* Abwesenheit, unsichtbare und unlesbare Zellen behalten ihren Zustand/Status auch in geschützten Blöcken. */
    if (analysiert.zellZustand === "abwesenheit") return { status: "ausgeschlossen", zuordnungsgrund: "abwesenheit_ohne_art", dienstId: null };
    if (analysiert.zellZustand === "nicht_sichtbar") return { status: "nicht_sichtbar", zuordnungsgrund: analysiert.grund, dienstId: null };
    if (analysiert.zellZustand === "nicht_lesbar") return { status: "nicht_lesbar", zuordnungsgrund: analysiert.grund, dienstId: null };
    if (extraStatus === "klaeren") return { status: "klaeren", zuordnungsgrund: extraGrund || "block_geschuetzt", dienstId: null };
    if (analysiert.zellZustand === "dienstfrei") return { status: "sicher", zuordnungsgrund: "frei_markierung", dienstId: "-" };
    if (analysiert.zellZustand === "leer") {
      if (analysiert.farbHinweis) {
        const legFarbe = legendeNachFarbe.get(analysiert.farbHinweis) || [];
        /* P1-Schutz: ausschließlich vertrauenswürdige o.standortId verwenden, nie unbestätigte Tabellen-Banner/Zellen! */
        const mapFarbe = mappingAufloesen(o.mappings, {
          mandantId: o.mandantId, standortId: o.standortId, vorlageId: o.vorlageId,
          typ: "farbe", rohCode: analysiert.farbHinweis, aktLegendeHash: legende.legendeHash,
          konfliktRollen: legFarbe.map((x) => x.rolle),
        });
        if (mapFarbe.status === "neu_bestaetigen") {
          return { status: "klaeren", zuordnungsgrund: mapFarbe.grund, dienstId: null, mappingId: mapFarbe.eintragId };
        }
        if (legFarbe.length === 1 && legFarbe[0].rolle !== "unbekannt") {
          return { status: "pruefen", zuordnungsgrund: "farbe_aus_legende_hinweis", dienstId: null };
        }
        /* Farben ohne Legende sind ausschließlich Hinweise — nie eine automatische Zuweisung! */
        return { status: "pruefen", zuordnungsgrund: "farbe_ohne_legende_nur_hinweis", dienstId: null };
      }
      return { status: "leer", zuordnungsgrund: "leer", dienstId: null };
    }

    if (seg && (seg.zeitUngueltig || seg.pauseUngueltig || seg.pauseWiderspruch || seg.unsicherFragezeichen)) {
      const grund = seg.zeitUngueltig
        ? "zeit_ungueltig"
        : seg.pauseWiderspruch
          ? "pause_widerspruch"
          : seg.pauseUngueltig
            ? "pause_ungueltig"
            : "kuerzel_unbekannt";
      const ubCode = seg.unsicherFragezeichen ? bezNorm(seg.kuerzel) : null;
      return { status: "klaeren", zuordnungsgrund: grund, dienstId: null, ...(ubCode ? { unbekanntCode: ubCode } : {}) };
    }

    const codeNorm = bezNorm(seg ? seg.kuerzel : analysiert.rohKuerzel);
    const codeHash = codeNorm ? createHash("sha256").update(codeNorm).digest("hex").slice(0, 12) : null;
    const legTreffer = legendeNachCode.get(codeNorm) || [];
    const legRollen = [...new Set(legTreffer.map((x) => x.rolle).filter((r) => r !== "unbekannt"))];
    const daIds = dIdx.has(codeNorm) ? [...dIdx.get(codeNorm)] : [];
    const abwLegendeKonflikt = Boolean(codeHash && abwLegendeHashes.has(codeHash) && daIds.length >= 1);
    const konfliktRollen = abwLegendeKonflikt ? [...new Set([...legRollen, "abwesenheit"])] : legRollen;
    const mapRes = mappingAufloesen(o.mappings, {
      mandantId: o.mandantId, standortId: o.standortId, vorlageId: o.vorlageId,
      typ: "kuerzel", rohCode: seg ? seg.kuerzel : analysiert.rohKuerzel, aktLegendeHash: legende.legendeHash,
      konfliktRollen,
    });
    if (mapRes.status === "neu_bestaetigen") {
      return { status: "klaeren", zuordnungsgrund: mapRes.grund, dienstId: null, mappingId: mapRes.eintragId };
    }
    if (abwLegendeKonflikt) {
      if (!gemerkteLegKonflikte.has(codeHash)) {
        gemerkteLegKonflikte.add(codeHash);
        merkeFrage({
          id: `rf-legende-${codeHash}`,
          typ: "legende_konflikt",
          blockId: null,
          rollen: ["abwesenheit", "dienst"],
          frage: "Ein Kürzel widerspricht der Legende und den Dienstarten. Bitte klären.",
        });
      }
      return { status: "klaeren", zuordnungsgrund: "legende_konflikt", dienstId: null };
    }
    if (legRollen.length > 1) {
      return { status: "klaeren", zuordnungsgrund: "legende_konflikt", dienstId: null };
    }
    if (daIds.length > 1) {
      return { status: "klaeren", zuordnungsgrund: "dienstart_mehrdeutig", dienstId: null };
    }
    if (daIds.length === 1 && legRollen.includes("dienstfrei")) {
      return { status: "klaeren", zuordnungsgrund: "konflikt_dienst_oder_frei", dienstId: null };
    }
    if (mapRes.status === "treffer") {
      const trefferRes = {
        status: "sicher",
        zuordnungsgrund: "bestaetigte_zuordnung_scope",
        dienstId: mapRes.ziel.rolle === "dienstfrei" ? "-" : (mapRes.ziel.dienstId || null),
        mappingId: mapRes.eintragId,
        zellZustandOverride: mapRes.ziel.rolle === "abwesenheit" ? "abwesenheit" : mapRes.ziel.rolle === "dienstfrei" ? "dienstfrei" : "dienst",
      };
      return trefferRes.zellZustandOverride === "dienst" ? pruefeDienstartAbweichung(trefferRes, seg) : trefferRes;
    }
    if (daIds.length === 1) {
      return pruefeDienstartAbweichung({ status: "sicher", zuordnungsgrund: "dienstart_eindeutig", dienstId: daIds[0] }, seg);
    }
    if (legRollen.length === 1 && legRollen[0] === "dienstfrei") {
      return { status: "pruefen", zuordnungsgrund: "legende_dienstfrei", dienstId: "-", zellZustandOverride: "dienstfrei" };
    }
    if (legRollen.length === 1 && legRollen[0] === "abwesenheit") {
      return { status: "ausgeschlossen", zuordnungsgrund: "legende_abwesenheit", dienstId: null, zellZustandOverride: "abwesenheit" };
    }
    /* „F“ ohne eindeutige Betriebs-Dienstart oder eindeutige Legende: kann Frühdienst ODER Frei sein — nie raten! */
    if (codeNorm === "f") {
      return { status: "klaeren", zuordnungsgrund: "kuerzel_mehrdeutig_f", dienstId: null };
    }
    if (seg && seg.beginn && seg.ende) {
      const pRes = pruefePauseGegenDienstart(null, seg.beginn, seg.ende, seg.pauseMin);
      if (pRes.widerspruch) return { status: "klaeren", zuordnungsgrund: "pause_widerspruch", dienstId: null };
      return {
        status: "pruefen",
        zuordnungsgrund: "zeitbereich_ohne_dienstart",
        dienstId: null,
        ...(pRes.abweichung ? { pauseAbweichung: true } : {}),
      };
    }
    const ocrGrund = ocrMehrdeutigGrund(seg ? seg.kuerzel : analysiert.rohKuerzel, dIdx);
    if (ocrGrund) {
      return { status: "klaeren", zuordnungsgrund: ocrGrund, dienstId: null };
    }
    return { status: "klaeren", zuordnungsgrund: "kuerzel_unbekannt", dienstId: null, unbekanntCode: codeNorm };
  };

  /* Kopfzeile einer Sektion ab Zeile `startIdx` erkennen (Liste, Matrix oder transponierte Matrix). */
  const erkenneKopfAb = (startIdx, laufenderKontext) => {
    const kontext = { ...laufenderKontext };
    /** @type {Record<string, any>} */
    let bannerMeta = {};
    const bannerZeilen = [];
    for (let i = startIdx; i < Math.min(tabelle.length, startIdx === 0 ? maxKopf : startIdx + 5); i++) {
      if (legende.zeilenGenutzt.has(i)) continue;
      const infos = zeilenInfos[i];
      if (!infos || infos.every((x) => !x.text && !x.farbe)) continue;

      /* Offset: erste nicht-leere Spalte bestimmen. */
      /** @type {Record<string, number>} */
      const felder = {};
      let doppelt = false;
      const ersteNichtLeer = infos.findIndex((x) => x.text);
      if (ersteNichtLeer < 0) continue;

      for (let s = 0; s < infos.length; s++) {
        const k = kopfNormalisieren(infos[s].text);
        if (!k) continue;
        const f = Object.keys(SYN).find((fn) => SYN[fn].includes(k));
        if (f) {
          if (f in felder) doppelt = true; else felder[f] = s;
        }
      }

      /* 1) Transponierte Matrix (Tage × Personen): Datumsspalte links, Personenköpfe rechts (optional 2. Zeile für PNR/Name). */
      const datumSpalte = "datum" in felder ? felder.datum : null;
      if (datumSpalte !== null && !("kuerzel" in felder) && !PERSONENFELDER.some((f) => f in felder)) {
        const datenStart = (() => {
          for (let r = i + 1; r < Math.min(tabelle.length, i + 4); r++) {
            const c = zeilenInfos[r]?.[datumSpalte];
            if (c && spaltenDatumKandidat(c, kontext)?.datum) return r;
          }
          return -1;
        })();
        if (datenStart > i) {
          const personenSpalten = [];
          const pnrZeile = datenStart === i + 2 ? zeilenInfos[i + 1] : null;
          for (let s = datumSpalte + 1; s < infos.length; s++) {
            const wtKopf = kopfNormalisieren(infos[s].text);
            if (["wochentag", "wt", "tagname"].includes(wtKopf)) continue;
            const kopfText = infos[s].text;
            const zusatz = pnrZeile?.[s]?.text || "";
            if (!kopfText && !zusatz) continue;
            const person = pnrZeile && /^\d{3,10}$/.test(zusatz)
              ? personAusText(kopfText, zusatz)
              : pnrZeile && /^\d{3,10}$/.test(kopfText)
                ? personAusText(zusatz, kopfText)
                : personAusText(kopfText || zusatz);
            personenSpalten.push({ spalte: s, person, kopfText });
          }
          if (personenSpalten.length > 0) {
            return {
              aufbau: "matrix_transponiert",
              kopfZeile: i,
              datenAb: datenStart,
              offsetSpalte: datumSpalte,
              datumSpalte,
              wochentagSpalte: infos.findIndex((x, s) => s !== datumSpalte && ["wochentag", "wt", "tagname"].includes(kopfNormalisieren(x.text))),
              personenSpalten,
              bannerMeta,
              kontext,
              doppelt,
            };
          }
        }
      }

      /* 2) Transponierte Matrix ohne „Datum“-Wort (erste Datenzeilen starten direkt mit Datumszelle + Namen in Kopfzeile, ggf. leere Eckzelle). */
      const hatPersonenFeld = PERSONENFELDER.some((f) => f in felder);
      if (!hatPersonenFeld && !("kuerzel" in felder) && infos.length >= 2 && !blockBannerLesen(infos)) {
        const naechste = zeilenInfos[i + 1];
        const candDSp = Array.isArray(naechste)
          ? naechste.findIndex((c, s) => s < infos.length - 1 && spaltenDatumKandidat(c, kontext)?.typ === "datum" && !infos[s].text)
          : -1;
        if (candDSp >= 0 && infos.slice(candDSp + 1).some((x) => x.text)) {
          const personenSpalten = [];
          for (let s = candDSp + 1; s < infos.length; s++) {
            if (!infos[s].text) continue;
            if (["wochentag", "wt", "tagname"].includes(kopfNormalisieren(infos[s].text))) continue;
            personenSpalten.push({ spalte: s, person: personAusText(infos[s].text), kopfText: infos[s].text });
          }
          if (personenSpalten.length) {
            return {
              aufbau: "matrix_transponiert",
              kopfZeile: i,
              datenAb: i + 1,
              offsetSpalte: candDSp,
              datumSpalte: candDSp,
              wochentagSpalte: infos.findIndex((x, s) => s > candDSp && ["wochentag", "wt", "tagname"].includes(kopfNormalisieren(x.text))),
              personenSpalten,
              bannerMeta,
              kontext,
              doppelt: false,
            };
          }
        }
      }

      /* 3) Liste (Person + Datum + Dienst). */
      if (hatPersonenFeld && "datum" in felder && "kuerzel" in felder) {
        const standortRes = findeEinzelSpalte(infos, BLOCK_FELD_SYN.standort);
        const gruppeRes = findeEinzelSpalte(infos, BLOCK_FELD_SYN.gruppe);
        const blockRes = findeEinzelSpalte(infos, BLOCK_FELD_SYN.schichtblock);
        const qualRes = findeEinzelSpalte(infos, QUALIFIKATION_SYN);
        if (standortRes.doppelt || gruppeRes.doppelt || blockRes.doppelt || qualRes.doppelt) doppelt = true;
        const wtSp = infos.findIndex((x) => ["wochentag", "wt", "tagname"].includes(kopfNormalisieren(x.text)));
        return {
          aufbau: "liste",
          kopfZeile: i,
          datenAb: i + 1,
          offsetSpalte: ersteNichtLeer,
          felder,
          extraSpalten: {
            standortSp: standortRes.idx,
            gruppeSp: gruppeRes.idx,
            blockSp: blockRes.idx,
            qualSp: qualRes.idx,
            wtSp,
          },
          bannerMeta,
          kontext,
          doppelt,
        };
      }

      /* 4) Matrix (Personen × Tage) — inkl. Wochenpläne, reine Tagesnummern & mehrzeilige Köpfe (Wochentagszeile drüber/drunter). */
      if (hatPersonenFeld && !("datum" in felder) && !("kuerzel" in felder)) {
        const minTagSpalte = Math.max(...Object.values(felder)) + 1;
        const wtZeileUeber = i > 0 ? zeilenInfos[i - 1] : null;
        const wtZeileUnter = i + 1 < tabelle.length ? zeilenInfos[i + 1] : null;
        const hatWtUeber = Boolean(wtZeileUeber && wtZeileUeber.slice(minTagSpalte).filter((x) => wochentagNummer(x.text) !== null).length >= 2);
        const hatWtUnter = Boolean(wtZeileUnter && wtZeileUnter.slice(minTagSpalte).filter((x) => wochentagNummer(x.text) !== null).length >= 2);
        const datenAb = hatWtUnter ? i + 2 : i + 1;
        const wtZeile = hatWtUnter ? wtZeileUnter : hatWtUeber ? wtZeileUeber : null;

        const spaltenKand = [];
        for (let s = minTagSpalte; s < infos.length; s++) {
          const wtTxt = wtZeile?.[s]?.text || "";
          const k = spaltenDatumKandidat(infos[s], kontext, wtTxt || null);
          if (k) spaltenKand.push({ spalte: s, ...k, wtTxt: k.wtTxt || wtTxt });
        }
        if (spaltenKand.length > 0) {
          const standortRes = findeEinzelSpalte(infos, BLOCK_FELD_SYN.standort);
          const gruppeRes = findeEinzelSpalte(infos, BLOCK_FELD_SYN.gruppe);
          const blockRes = findeEinzelSpalte(infos, BLOCK_FELD_SYN.schichtblock);
          const qualRes = findeEinzelSpalte(infos, QUALIFIKATION_SYN);
          if (standortRes.doppelt || gruppeRes.doppelt || blockRes.doppelt || qualRes.doppelt) doppelt = true;
          /* Optionale Banner-Zeile direkt über dem Kopf (horizontale Blöcke / Gruppen / Monate). */
          const bannerZeileIdx = hatWtUeber ? i - 2 : i - 1;
          const gruppeBanner = bannerZeileIdx >= 0 && !legende.zeilenGenutzt.has(bannerZeileIdx) ? zeilenInfos[bannerZeileIdx] : null;
          const elternBannerMeta = {};
          for (const bz of bannerZeilen) {
            if (bz.zeile < bannerZeileIdx || (bz.zeile === bannerZeileIdx && bz.anzahlZellen <= 1)) {
              Object.assign(elternBannerMeta, bz.meta);
            }
          }
          return {
            aufbau: "matrix",
            kopfZeile: i,
            datenAb,
            offsetSpalte: ersteNichtLeer,
            felder,
            extraSpalten: {
              standortSp: standortRes.idx,
              gruppeSp: gruppeRes.idx,
              blockSp: blockRes.idx,
              qualSp: qualRes.idx,
            },
            spaltenKand,
            wtZeileIdx: hatWtUnter ? i + 1 : hatWtUeber ? i - 1 : null,
            gruppeBanner,
            bannerMeta,
            elternBannerMeta,
            kontext,
            doppelt,
          };
        }
      }

      /* Banner-Zeile (Monat/Jahr/KW/Standort/Gruppe/Schichtblock) sammeln und weiter suchen. */
      const b = blockBannerLesen(infos);
      if (b) {
        bannerZeilen.push({ zeile: i, meta: b.meta, anzahlZellen: infos.filter((x) => x.text).length });
        bannerMeta = { ...bannerMeta, ...b.meta };
        if (b.meta.jahr !== undefined && !b.meta.jahrKonflikt) kontext.jahr = b.meta.jahr;
        if (b.meta.monat !== undefined && !b.meta.monatKonflikt) kontext.monat = b.meta.monat;
        if (b.meta.kw !== undefined && !b.meta.kwKonflikt) kontext.kw = b.meta.kw;
        if (b.meta.jahrKonflikt) kontext.jahrKonflikt = true;
        if (b.meta.monatKonflikt) kontext.monatKonflikt = true;
      }
    }
    return null;
  };

  /* Aus einer Matrix-Kopfzeile horizontale Teilblöcke schneiden (z. B. wiederholte Tagesnummern 1..31 oder Wochenplan). */
  const matrixSegmenteBilden = (kopf, blockBasisNr) => {
    const segmente = [];
    let aktuell = [];
    const schliesseSegment = () => {
      if (!aktuell.length) return;
      segmente.push(aktuell);
      aktuell = [];
    };
    let vorTag = null;
    let vorDatum = null;
    for (const k of kopf.spaltenKand) {
      const kTag = k.tag ?? null;
      const kDatum = kTag === null ? (k.datum ?? null) : null;
      const hatBannerHier = Boolean(kopf.gruppeBanner?.[k.spalte]?.text);
      if (
        (vorTag !== null && kTag !== null && kTag <= vorTag)
        || (vorDatum !== null && kDatum !== null && (kDatum < vorDatum || (kDatum === vorDatum && hatBannerHier)))
      ) {
        schliesseSegment();
      }
      aktuell.push(k);
      if (kTag !== null) vorTag = kTag;
      if (kDatum !== null) vorDatum = kDatum;
    }
    schliesseSegment();

    const fallbackBannerMeta = segmente.length > 1 ? (kopf.elternBannerMeta || {}) : kopf.bannerMeta;
    return segmente.map((cols, idx) => {
      const blockId = `b${blockBasisNr + idx}`;
      /* Horizontale Banner-Beschriftung (falls vorhanden) überschreibt Monat/Jahr/KW des Elternkopfs ohne Scheinkonflikt. */
      const bannerTexte = [];
      if (kopf.gruppeBanner) {
        for (let s = cols[0].spalte; s <= cols[cols.length - 1].spalte; s++) {
          const t = kopf.gruppeBanner[s]?.text;
          if (t && !bannerTexte.includes(t)) bannerTexte.push(t);
        }
      }
      const bannerEigen = bannerTexte.length ? zeitraumAusKontext(bannerTexte) : null;
      const segKontext = bannerEigen
        ? {
          jahr: bannerEigen.jahrKonflikt ? null : (bannerEigen.jahr ?? kopf.kontext.jahr ?? null),
          monat: bannerEigen.monatKonflikt ? null : (bannerEigen.monat ?? kopf.kontext.monat ?? null),
          kw: bannerEigen.kwKonflikt ? null : (bannerEigen.kw ?? kopf.kontext.kw ?? null),
          jahrKonflikt: bannerEigen.jahrKonflikt || (!bannerEigen.jahr && kopf.kontext.jahrKonflikt),
          monatKonflikt: bannerEigen.monatKonflikt || (!bannerEigen.monat && kopf.kontext.monatKonflikt),
          kwKonflikt: bannerEigen.kwKonflikt || (!bannerEigen.kw && kopf.kontext.kwKonflikt),
        }
        : { ...kopf.kontext };
      /** @type {Record<string, any>} */
      const bannerMeta = bannerTexte.length ? (blockBannerLesen(bannerTexte.map((text) => ({ text })))?.meta || {}) : {};
      const blockMeta = {
        id: blockId,
        aufbau: "matrix",
        standort: bannerMeta.standort ?? fallbackBannerMeta.standort ?? null,
        gruppe: bannerMeta.gruppe ?? fallbackBannerMeta.gruppe ?? null,
        schichtblock: bannerMeta.schichtblock ?? fallbackBannerMeta.schichtblock ?? null,
        jahr: segKontext.jahr ?? kopf.kontext.jahr ?? null,
        monat: segKontext.monat ?? kopf.kontext.monat ?? null,
        kw: segKontext.kw ?? kopf.kontext.kw ?? null,
        blockGeschuetzt: false,
        schutzGruende: [],
      };
      if (kopf.doppelt) { blockMeta.blockGeschuetzt = true; blockMeta.schutzGruende.push("spalten_mehrdeutig"); }
      if (segKontext.jahrKonflikt) { blockMeta.blockGeschuetzt = true; blockMeta.schutzGruende.push("jahr_konflikt"); }
      if (segKontext.monatKonflikt) { blockMeta.blockGeschuetzt = true; blockMeta.schutzGruende.push("monat_konflikt"); }
      const vorCols = idx > 0 ? segmente[idx - 1] : null;
      const vorLetzterTag = vorCols ? vorCols[vorCols.length - 1]?.tag : null;
      const ersterTag = cols[0]?.tag;
      if (vorLetzterTag >= 28 && ersterTag === 1 && !(bannerEigen && (bannerEigen.monat || bannerEigen.monatKonflikt))) {
        blockMeta.blockGeschuetzt = true;
        blockMeta.schutzGruende.push("monat_wechsel_unklar");
        merkeFrage({
          id: `rf-${blockId}-monat-wechsel`,
          typ: "monat_wechsel_unklar",
          blockId,
          frage: `In Block ${blockId} beginnt die Tagesfolge nach Tag ${vorLetzterTag} erneut bei 1 ohne eindeutigen Monatskopf. Bitte Monat bestätigen.`,
        });
      }

      /* Datumsauflösung (inkl. Wochenplan KW + Jahr). */
      const tage = [];
      const wtKonflikte = [];
      const alleNurWt = cols.every((c) => c.typ === "wochentag");
      if (alleNurWt) {
        const kwTage = blockMeta.jahr && blockMeta.kw ? isoWocheTage(blockMeta.jahr, blockMeta.kw) : null;
        if (!kwTage) {
          blockMeta.blockGeschuetzt = true;
          blockMeta.schutzGruende.push("wochenplan_zeitraum_fehlt");
          merkeFrage({
            id: `rf-${blockId}-zeitraum`,
            typ: "wochenplan_zeitraum_fehlt",
            blockId,
            frage: "Für diesen Wochenplan fehlt eine eindeutige Kalenderwoche mit Jahr. Bitte angeben.",
          });
        }
        for (const c of cols) {
          const iso = kwTage ? kwTage[(c.wt + 6) % 7] : null; // Mo=0..So=6
          tage.push({ spalte: c.spalte, datum: iso, wtTxt: c.text });
        }
      } else {
        let jahrFehlt = false, monatFehlt = false, ungueltig = false;
        const gesamtDaten = new Set();
        let dupDatum = false;
        for (const c of cols) {
          let datum = c.datum || null;
          if (!datum && c.typ === "jahr_fehlt") {
            if (blockMeta.jahr) datum = istGueltigesDatum(blockMeta.jahr, c.monat, c.tag);
            else jahrFehlt = true;
          } else if (!datum && c.typ === "tag_ohne_jahr") {
            jahrFehlt = true;
          } else if (!datum && c.typ === "tag_ohne_monat") {
            if (blockMeta.jahr && blockMeta.monat) datum = istGueltigesDatum(blockMeta.jahr, blockMeta.monat, c.tag);
            else monatFehlt = true;
          } else if (!datum && c.typ === "ungueltig") {
            ungueltig = true;
          }
          if (datum) {
            if (gesamtDaten.has(datum)) dupDatum = true;
            gesamtDaten.add(datum);
            if (c.wtTxt) {
              const pr = wochentagAbgleichen(datum, c.wtTxt);
              if (pr && !pr.ok) wtKonflikte.push(pr);
            }
          }
          tage.push({ spalte: c.spalte, datum, wtTxt: c.wtTxt || null });
        }
        if (jahrFehlt) { blockMeta.blockGeschuetzt = true; blockMeta.schutzGruende.push("jahr_fehlt"); }
        if (monatFehlt) { blockMeta.blockGeschuetzt = true; blockMeta.schutzGruende.push("monat_fehlt"); }
        if (ungueltig) { blockMeta.blockGeschuetzt = true; blockMeta.schutzGruende.push("datum_ungueltig"); }
        if (dupDatum) { blockMeta.blockGeschuetzt = true; blockMeta.schutzGruende.push("datum_doppelt"); }
        if (jahrFehlt || monatFehlt) {
          merkeFrage({
            id: `rf-${blockId}-zeitraum`,
            typ: jahrFehlt ? "jahr_fehlt" : "monat_fehlt",
            blockId,
            frage: jahrFehlt ? "Für diesen Block fehlt eine eindeutige Jahreszahl. Bitte ergänzen." : "Für diesen Block fehlt eine eindeutige Monatsangabe. Bitte ergänzen.",
          });
        }
      }

      /* Bei Wochentag-Konflikten: NICHT verschieben, Block schützen, genau EINE Rückfrage je Block! */
      if (wtKonflikte.length) {
        blockMeta.blockGeschuetzt = true;
        blockMeta.schutzGruende.push("wochentag_konflikt");
        merkeFrage({
          id: `rf-${blockId}-wochentag`,
          typ: "wochentag_konflikt",
          blockId,
          anzahlKonflikte: wtKonflikte.length,
          beispiele: wtKonflikte.slice(0, 5),
          frage: `In Block ${blockId} widersprechen ${wtKonflikte.length} Wochentagsangaben dem Datum. Das Datum wurde nicht verschoben — bitte klären.`,
        });
      }

      return { block: blockMeta, tage };
    });
  };

  /* Alle Blöcke des Blatts durchlaufen. */
  const bloecke = [];
  const eintraege = [];
  const eintraegeProPersonTag = Object.create(null);
  const fuegeEintragHinzu = (e) => {
    eintraege.push(e);
    if (e.personSchluessel && e.datum) {
      const k = `${e.personSchluessel}|${e.datum}`;
      if (!eintraegeProPersonTag[k]) eintraegeProPersonTag[k] = [];
      eintraegeProPersonTag[k].push(e);
    }
  };

  const istBannerTrenner = (infos, hatDatumsZelle = false) => {
    const b = blockBannerLesen(infos);
    if (!b) return false;
    if (b.meta.standort || b.meta.gruppe || b.meta.schichtblock) return !hatDatumsZelle;
    return infos.filter((x) => x.text).length <= 2;
  };

  let cursor = 0;
  let blockSeq = 1;
  let laufenderKontext = { ...basisKontext };
  while (cursor < tabelle.length && bloecke.length < STRUKTUR_GRENZEN.maxBloecke) {
    const kopf = erkenneKopfAb(cursor, laufenderKontext);
    if (!kopf) break;
    laufenderKontext = { ...kopf.kontext };

    if (kopf.aufbau === "matrix") {
      const segs = matrixSegmenteBilden(kopf, blockSeq);
      blockSeq += segs.length;
      for (const s of segs) bloecke.push(s.block);

      const matrixZeilen = [];
      const pKeyCount = new Map();
      let r = kopf.datenAb;
      for (; r < tabelle.length; r++) {
        if (legende.zeilenGenutzt.has(r)) continue;
        const infos = zeilenInfos[r];
        if (!infos || infos.every((x) => !x.text && !x.farbe)) continue;
        /* Neuer Block-Banner oder neuer Kopf beendet den aktuellen Block. */
        if (istBannerTrenner(infos)) break;
        const personRoh = personAusZeilenFeldern(infos, kopf.felder);
        if (!Object.keys(personRoh).length) {
          /* Vielleicht beginnt eine neue Kopfzeile? */
          if (erkenneKopfAb(r, laufenderKontext)?.kopfZeile === r) break;
          continue;
        }
        if (!personRoh.personalnummer && !personRoh.vorname
          && /^(?:summe|gesamt(?:stunden|besetzung|zeit)?|total|zwischensumme|kontrollsumme|übertrag|uebertrag|besetzung)$/i.test(String(personRoh.nachname || personRoh.name || "").trim())) {
          continue;
        }
        const { person, qualifikationHinweis: pQual } = personUndQualifikationAusPerson(personRoh);
        const spQual = kopf.extraSpalten?.qualSp >= 0 && infos[kopf.extraSpalten.qualSp]?.text
          ? qualifikationHinweisAusAnalyse(erkenneQualifikationsMarker(infos[kopf.extraSpalten.qualSp].text))
          : null;
        const qualifikationHinweis = qualifikationHinweisZusammenfuehren(pQual, spQual);
        const rowStandort = kopf.extraSpalten?.standortSp >= 0 ? infos[kopf.extraSpalten.standortSp]?.text || null : null;
        const rowGruppe = kopf.extraSpalten?.gruppeSp >= 0 ? infos[kopf.extraSpalten.gruppeSp]?.text || null : null;
        const rowBlock = kopf.extraSpalten?.blockSp >= 0 ? infos[kopf.extraSpalten.blockSp]?.text || null : null;
        const pKey = personAnSchluessel(person);
        const pAbgl = personenListe.length ? personAbgleichen(person, personenListe) : null;
        const effPKey = pAbgl?.sicher ? `id:${pAbgl.personId}` : pKey;
        if (effPKey) pKeyCount.set(effPKey, (pKeyCount.get(effPKey) || 0) + 1);
        matrixZeilen.push({ r, pKey, pAbgl, effPKey, qualifikationHinweis, rowStandort, rowGruppe, rowBlock });
      }
      const hatDupPersonZeile = [...pKeyCount.values()].some((n) => n > 1);
      if (hatDupPersonZeile) {
        merkeFrage({
          id: `rf-${segs[0].block.id}-person-doppelt`,
          typ: "person_doppelt",
          blockId: segs[0].block.id,
          frage: `In Block ${segs[0].block.id} kommen Personen-Zeilen mehrfach vor (möglicher Doppelname oder geteilte Darstellung). Keine Einträge wurden verworfen — bitte prüfen.`,
        });
      }
      for (const mz of matrixZeilen) {
        const { r: rz, pAbgl, effPKey, qualifikationHinweis, rowStandort, rowGruppe, rowBlock } = mz;
        const personZeileDoppelt = Boolean(effPKey && pKeyCount.get(effPKey) > 1);
        const personGeschuetzt = Boolean(personZeileDoppelt || (pAbgl && !pAbgl.sicher && pAbgl.art !== "unbekannt"));

        for (const seg of segs) {
          const effStandort = rowStandort || seg.block.standort;
          const effGruppe = rowGruppe || seg.block.gruppe;
          const effBlock = rowBlock || seg.block.schichtblock;
          const metaFelder = {
            ...(effStandort ? { standort: effStandort } : {}),
            ...(effGruppe ? { gruppe: effGruppe } : {}),
            ...(effBlock ? { schichtblock: effBlock } : {}),
            ...(qualifikationHinweis ? { qualifikationHinweis } : {}),
          };
          for (const t of seg.tage) {
            const zRoh = tabelle[rz]?.[t.spalte];
            const zAna = zelleAnalysieren(zRoh, { maxLaenge: ALTPLAN_GRENZEN.feldLaenge, dIdx });
            if (zAna.zellZustand === "dienst") {
              for (const sh of zAna.schichten) {
                const bew = schichtBewerten(zAna, sh, (seg.block.blockGeschuetzt || personGeschuetzt) ? "klaeren" : null);
                const zustand = bew.zellZustandOverride || zAna.zellZustand;
                const q = quelleBauen({
                  format, blatt: o.blatt, seite: o.seite, zeile: rz + 1, spalte: t.spalte + 1, bbox: zAna.bbox,
                  erkannteRolle: zustand,
                  zuordnungsgrund: personZeileDoppelt && !seg.block.blockGeschuetzt
                    ? "person_zeile_doppelt"
                    : personGeschuetzt && !seg.block.blockGeschuetzt ? `person_${pAbgl.art}` : bew.zuordnungsgrund,
                  status: bew.status,
                });
                if (bew.unbekanntCode) merkeUnbekannt(bew.unbekanntCode, q);
                const zt = zeitenMitDienstart(bew.dienstId, sh.beginn, sh.ende, sh.ueberMitternacht, sh.endTagOffset);
                fuegeEintragHinzu({
                  blockId: seg.block.id,
                  datum: t.datum,
                  ...metaFelder,
                  personSchluessel: effPKey,
                  personAbgleich: pAbgl ? { art: pAbgl.art, sicher: pAbgl.sicher, ...(pAbgl.personId ? { personId: pAbgl.personId } : {}), ...(pAbgl.personIds ? { personIds: pAbgl.personIds } : {}) } : null,
                  zellZustand: zustand,
                  ...(zustand === "abwesenheit" ? { hinweis: ABW_TEXT } : {
                    dienstId: bew.dienstId,
                    beginn: zt.beginn,
                    ende: zt.ende,
                    ueberMitternacht: zt.ueberMitternacht,
                    endTagOffset: zt.endTagOffset,
                    geteilt: sh.geteilt,
                    ...(sh.pauseMin !== null && sh.pauseMin !== undefined ? { pause: sh.pauseMin } : {}),
                    ...(bew.zeitAbweichung ? { zeitAbweichung: true } : {}),
                    ...(bew.pauseAbweichung ? { pauseAbweichung: true } : {}),
                  }),
                  ...(zAna.farbHinweis ? { farbHinweis: zAna.farbHinweis } : {}),
                  quelle: q,
                });
              }
            } else {
              const bew = schichtBewerten(zAna, null, (seg.block.blockGeschuetzt || personGeschuetzt) ? "klaeren" : null);
              if (zAna.zellZustand !== "leer" || zAna.farbHinweis) {
                const q = quelleBauen({
                  format, blatt: o.blatt, seite: o.seite, zeile: rz + 1, spalte: t.spalte + 1, bbox: zAna.bbox,
                  erkannteRolle: zAna.zellZustand,
                  zuordnungsgrund: personZeileDoppelt && !seg.block.blockGeschuetzt && bew.status === "klaeren" ? "person_zeile_doppelt" : bew.zuordnungsgrund,
                  status: bew.status,
                });
                fuegeEintragHinzu({
                  blockId: seg.block.id,
                  datum: t.datum,
                  ...metaFelder,
                  personSchluessel: effPKey,
                  personAbgleich: pAbgl ? { art: pAbgl.art, sicher: pAbgl.sicher, ...(pAbgl.personId ? { personId: pAbgl.personId } : {}), ...(pAbgl.personIds ? { personIds: pAbgl.personIds } : {}) } : null,
                  zellZustand: zAna.zellZustand,
                  ...(zAna.zellZustand === "abwesenheit" ? { hinweis: ABW_TEXT } : {}),
                  ...(zAna.farbHinweis ? { farbHinweis: zAna.farbHinweis } : {}),
                  quelle: q,
                });
              }
            }
          }
        }
      }
      const kInfos = zeilenInfos[kopf.kopfZeile] || [];
      const minTagSpalte = Math.max(...Object.values(kopf.felder)) + 1;
      const bekannteSpalten = new Set(kopf.spaltenKand.map((k) => k.spalte));
      let maxBreite = kInfos.length;
      for (let ri = kopf.datenAb; ri < r; ri++) {
        if (zeilenInfos[ri] && zeilenInfos[ri].length > maxBreite) maxBreite = zeilenInfos[ri].length;
      }
      for (let s = minTagSpalte; s < maxBreite; s++) {
        if (bekannteSpalten.has(s) || kInfos[s]?.text) continue;
        let hatWert = false;
        for (let ri = kopf.datenAb; ri < r; ri++) {
          if (zeilenInfos[ri]?.[s]?.text) { hatWert = true; break; }
        }
        if (hatWert) {
          merkeFrage({
            id: `rf-${segs[0].block.id}-leere-kopf-${s + 1}`,
            typ: "leere_spaltenueberschrift",
            blockId: segs[0].block.id,
            spalte: s + 1,
            frage: `Spalte ${s + 1} hat keine Überschrift, enthält aber Werte und wurde nicht automatisch zugeordnet. Bitte prüfen.`,
          });
        }
      }
      cursor = r;
    } else if (kopf.aufbau === "matrix_transponiert") {
      const blockId = `b${blockSeq++}`;
      const block = {
        id: blockId,
        aufbau: "matrix_transponiert",
        standort: kopf.bannerMeta.standort ?? null,
        gruppe: kopf.bannerMeta.gruppe ?? null,
        schichtblock: kopf.bannerMeta.schichtblock ?? null,
        jahr: kopf.kontext.jahr ?? null,
        monat: kopf.kontext.monat ?? null,
        kw: kopf.kontext.kw ?? null,
        blockGeschuetzt: Boolean(kopf.doppelt || kopf.kontext.jahrKonflikt || kopf.kontext.monatKonflikt),
        schutzGruende: [],
      };
      if (kopf.doppelt) block.schutzGruende.push("spalten_mehrdeutig");
      if (kopf.kontext.jahrKonflikt) block.schutzGruende.push("jahr_konflikt");
      if (kopf.kontext.monatKonflikt) block.schutzGruende.push("monat_konflikt");

      /* Personenköpfe auf Duplikate prüfen (schützt betroffene Spalten). */
      const spaltenBereinigt = kopf.personenSpalten.map((ps) => {
        const { person, qualifikationHinweis } = personUndQualifikationAusPerson(ps.person);
        return { ...ps, person, qualifikationHinweis, pk: personAnSchluessel(person) };
      });
      const pKeyCount = new Map();
      for (const ps of spaltenBereinigt) {
        if (ps.pk) pKeyCount.set(ps.pk, (pKeyCount.get(ps.pk) || 0) + 1);
      }
      const spaltenMeta = spaltenBereinigt.map((ps) => {
        const dup = ps.pk && pKeyCount.get(ps.pk) > 1;
        const pAbgl = personenListe.length ? personAbgleichen(ps.person, personenListe) : null;
        return { ...ps, geschuetzt: Boolean(dup || (pAbgl && !pAbgl.sicher && pAbgl.art !== "unbekannt")), pAbgl, dup };
      });
      if (spaltenMeta.some((x) => x.dup)) {
        block.schutzGruende.push("person_achse_mehrdeutig");
        merkeFrage({ id: `rf-${blockId}-person`, typ: "person_mehrdeutig", blockId, frage: `In Block ${blockId} sind Personen-Spaltenköpfe doppelt belegt. Bitte klären.` });
      }
      bloecke.push(block);

      const wtKonflikte = [];
      const seenDaten = new Set();
      let dupDatum = false;
      const blockEintraegeStart = eintraege.length;
      let r = kopf.datenAb;
      for (; r < tabelle.length; r++) {
        if (legende.zeilenGenutzt.has(r)) continue;
        const infos = zeilenInfos[r];
        if (!infos || infos.every((x) => !x.text && !x.farbe)) continue;
        const dCell = infos[kopf.datumSpalte];
        if (!dCell || !dCell.text) {
          if (istBannerTrenner(infos)) break;
          continue;
        }
        const dk = spaltenDatumKandidat(dCell, kopf.kontext);
        if (!dk || (!dk.datum && dk.typ !== "jahr_fehlt" && dk.typ !== "tag_ohne_monat" && dk.typ !== "tag_ohne_jahr")) {
          if (istBannerTrenner(infos)) break;
          if (erkenneKopfAb(r, laufenderKontext)?.kopfZeile === r) break;
          continue;
        }
        const datum = dk.datum || null;
        if (datum) {
          if (seenDaten.has(datum)) dupDatum = true;
          seenDaten.add(datum);
        }
        if (!datum && (dk.typ === "jahr_fehlt" || dk.typ === "tag_ohne_jahr" || dk.typ === "tag_ohne_monat")) {
          block.blockGeschuetzt = true;
          if (!block.schutzGruende.includes(dk.typ)) block.schutzGruende.push(dk.typ);
          blockEintraegeHerabstufen(blockEintraegeStart);
        }
        if (datum && dk.wtTxt) {
          const pr = wochentagAbgleichen(datum, dk.wtTxt);
          if (pr && !pr.ok) wtKonflikte.push(pr);
        }
        if (datum && kopf.wochentagSpalte >= 0 && infos[kopf.wochentagSpalte]?.text) {
          const pr = wochentagAbgleichen(datum, infos[kopf.wochentagSpalte].text);
          if (pr && !pr.ok) wtKonflikte.push(pr);
        }
        for (const pm of spaltenMeta) {
          const metaFelder = {
            ...(block.standort ? { standort: block.standort } : {}),
            ...(block.gruppe ? { gruppe: block.gruppe } : {}),
            ...(block.schichtblock ? { schichtblock: block.schichtblock } : {}),
            ...(pm.qualifikationHinweis ? { qualifikationHinweis: pm.qualifikationHinweis } : {}),
          };
          const zAna = zelleAnalysieren(tabelle[r]?.[pm.spalte], { maxLaenge: ALTPLAN_GRENZEN.feldLaenge, dIdx });
          if (zAna.zellZustand === "dienst") {
            for (const sh of zAna.schichten) {
              const bew = schichtBewerten(zAna, sh, (block.blockGeschuetzt || pm.geschuetzt || dupDatum) ? "klaeren" : null);
              const zustand = bew.zellZustandOverride || zAna.zellZustand;
              const q = quelleBauen({
                format, blatt: o.blatt, seite: o.seite, zeile: r + 1, spalte: pm.spalte + 1, bbox: zAna.bbox,
                erkannteRolle: zustand,
                zuordnungsgrund: pm.dup ? "person_spalte_doppelt" : bew.zuordnungsgrund,
                status: bew.status,
              });
              if (bew.unbekanntCode) merkeUnbekannt(bew.unbekanntCode, q);
              const zt = zeitenMitDienstart(bew.dienstId, sh.beginn, sh.ende, sh.ueberMitternacht, sh.endTagOffset);
              fuegeEintragHinzu({
                blockId,
                datum,
                ...metaFelder,
                personSchluessel: pm.pAbgl?.sicher ? `id:${pm.pAbgl.personId}` : pm.pk,
                personAbgleich: pm.pAbgl ? { art: pm.pAbgl.art, sicher: pm.pAbgl.sicher } : null,
                zellZustand: zustand,
                ...(zustand === "abwesenheit" ? { hinweis: ABW_TEXT } : {
                  dienstId: bew.dienstId,
                  beginn: zt.beginn,
                  ende: zt.ende,
                  ueberMitternacht: zt.ueberMitternacht,
                  endTagOffset: zt.endTagOffset,
                  geteilt: sh.geteilt,
                  ...(sh.pauseMin !== null && sh.pauseMin !== undefined ? { pause: sh.pauseMin } : {}),
                  ...(bew.zeitAbweichung ? { zeitAbweichung: true } : {}),
                  ...(bew.pauseAbweichung ? { pauseAbweichung: true } : {}),
                }),
                ...(zAna.farbHinweis ? { farbHinweis: zAna.farbHinweis } : {}),
                quelle: q,
              });
            }
          } else if (zAna.zellZustand !== "leer" || zAna.farbHinweis) {
            const bew = schichtBewerten(zAna, null, (block.blockGeschuetzt || pm.geschuetzt || dupDatum) ? "klaeren" : null);
            fuegeEintragHinzu({
              blockId, datum,
              ...metaFelder,
              personSchluessel: pm.pAbgl?.sicher ? `id:${pm.pAbgl.personId}` : pm.pk,
              personAbgleich: pm.pAbgl ? { art: pm.pAbgl.art, sicher: pm.pAbgl.sicher } : null,
              zellZustand: zAna.zellZustand,
              ...(zAna.zellZustand === "abwesenheit" ? { hinweis: ABW_TEXT } : {}),
              ...(zAna.farbHinweis ? { farbHinweis: zAna.farbHinweis } : {}),
              quelle: quelleBauen({ format, blatt: o.blatt, seite: o.seite, zeile: r + 1, spalte: pm.spalte + 1, bbox: zAna.bbox, erkannteRolle: zAna.zellZustand, zuordnungsgrund: bew.zuordnungsgrund, status: bew.status }),
            });
          }
        }
      }
      if (dupDatum) {
        block.blockGeschuetzt = true;
        block.schutzGruende.push("datum_doppelt");
        blockEintraegeHerabstufen(blockEintraegeStart);
        merkeFrage({
          id: `rf-${blockId}-datum-doppelt`, typ: "datum_doppelt", blockId,
          frage: `In Block ${blockId} kommen Datumszeilen mehrfach vor. Bitte klären.`,
        });
      }
      if (wtKonflikte.length) {
        block.blockGeschuetzt = true;
        block.schutzGruende.push("wochentag_konflikt");
        blockEintraegeHerabstufen(blockEintraegeStart);
        merkeFrage({
          id: `rf-${blockId}-wochentag`, typ: "wochentag_konflikt", blockId, anzahlKonflikte: wtKonflikte.length,
          beispiele: wtKonflikte.slice(0, 5),
          frage: `In Block ${blockId} widersprechen ${wtKonflikte.length} Wochentagsangaben dem Datum. Das Datum wurde nicht verschoben — bitte klären.`,
        });
      }
      cursor = r;
    } else {
      /* Liste */
      const blockId = `b${blockSeq++}`;
      const block = {
        id: blockId, aufbau: "liste",
        standort: kopf.bannerMeta.standort ?? null,
        gruppe: kopf.bannerMeta.gruppe ?? null,
        schichtblock: kopf.bannerMeta.schichtblock ?? null,
        jahr: kopf.kontext.jahr ?? null, monat: kopf.kontext.monat ?? null, kw: kopf.kontext.kw ?? null,
        blockGeschuetzt: Boolean(kopf.doppelt || kopf.kontext.jahrKonflikt || kopf.kontext.monatKonflikt),
        schutzGruende: [],
      };
      if (kopf.doppelt) block.schutzGruende.push("spalten_mehrdeutig");
      if (kopf.kontext.jahrKonflikt) block.schutzGruende.push("jahr_konflikt");
      if (kopf.kontext.monatKonflikt) block.schutzGruende.push("monat_konflikt");
      bloecke.push(block);
      const wtKonflikte = [];
      const blockEintraegeStart = eintraege.length;
      let r = kopf.datenAb;
      for (; r < tabelle.length; r++) {
        if (legende.zeilenGenutzt.has(r)) continue;
        const infos = zeilenInfos[r];
        if (!infos || infos.every((x) => !x.text && !x.farbe)) continue;
        const zeileHatDatum = Boolean(
          infos[kopf.felder.datum]?.text
          && (spaltenDatumKandidat(infos[kopf.felder.datum], kopf.kontext)?.datum || datumAusZelle(tabelle[r]?.[kopf.felder.datum]).wert),
        );
        if (istBannerTrenner(infos, zeileHatDatum)) break;
        const personRoh = personAusZeilenFeldern(infos, kopf.felder);
        if (!Object.keys(personRoh).length) {
          if (erkenneKopfAb(r, laufenderKontext)?.kopfZeile === r) break;
          continue;
        }
        const { person, qualifikationHinweis: pQual } = personUndQualifikationAusPerson(personRoh);
        const spQual = kopf.extraSpalten.qualSp >= 0 && infos[kopf.extraSpalten.qualSp]?.text
          ? qualifikationHinweisAusAnalyse(erkenneQualifikationsMarker(infos[kopf.extraSpalten.qualSp].text))
          : null;
        const qualifikationHinweis = qualifikationHinweisZusammenfuehren(pQual, spQual);
        const dk = infos[kopf.felder.datum] ? spaltenDatumKandidat(infos[kopf.felder.datum], kopf.kontext) : null;
        const datum = dk?.datum || datumAusZelle(tabelle[r]?.[kopf.felder.datum]).wert || null;
        if (datum && dk?.wtTxt) {
          const pr = wochentagAbgleichen(datum, dk.wtTxt);
          if (pr && !pr.ok) wtKonflikte.push(pr);
        }
        if (datum && kopf.extraSpalten.wtSp >= 0 && infos[kopf.extraSpalten.wtSp]?.text) {
          const pr = wochentagAbgleichen(datum, infos[kopf.extraSpalten.wtSp].text);
          if (pr && !pr.ok) wtKonflikte.push(pr);
        }
        const pKey = personAnSchluessel(person);
        const pAbgl = personenListe.length ? personAbgleichen(person, personenListe) : null;
        const personGeschuetzt = Boolean(pAbgl && !pAbgl.sicher && pAbgl.art !== "unbekannt");
        const kRoh = tabelle[r]?.[kopf.felder.kuerzel];
        const zAna = zelleAnalysieren(kRoh, { maxLaenge: ALTPLAN_GRENZEN.feldLaenge, dIdx });
        const begRoh = "beginn" in kopf.felder ? bereinigterZellText(tabelle[r]?.[kopf.felder.beginn]) : "";
        const endRoh = "ende" in kopf.felder ? bereinigterZellText(tabelle[r]?.[kopf.felder.ende]) : "";
        const begSp = begRoh ? zeit(tabelle[r]?.[kopf.felder.beginn]) : null;
        const endSp = endRoh ? zeit(tabelle[r]?.[kopf.felder.ende]) : null;
        const pauseRoh = "pause" in kopf.felder ? bereinigterZellText(tabelle[r]?.[kopf.felder.pause]) : "";
        const pauseSp = pauseRoh ? parsePauseMinuten(pauseRoh) : { leer: true };
        let spaltenBasisFehler = null;
        if ((begRoh && !begSp) || (endRoh && !endSp)) spaltenBasisFehler = "zeit_ungueltig";
        else if (pauseSp.ungueltig) spaltenBasisFehler = "pause_ungueltig";
        else if (zAna.zellZustand === "dienst" && (Boolean(begSp) !== Boolean(endSp))) spaltenBasisFehler = "zeit_unvollstaendig";
        else if (zAna.zellZustand === "dienst" && begSp === "00:00" && endSp === "00:00") spaltenBasisFehler = "zeit_ungueltig";
        const rowStandort = kopf.extraSpalten.standortSp >= 0 ? infos[kopf.extraSpalten.standortSp]?.text || block.standort : block.standort;
        const rowGruppe = kopf.extraSpalten.gruppeSp >= 0 ? infos[kopf.extraSpalten.gruppeSp]?.text || block.gruppe : block.gruppe;
        const rowBlock = kopf.extraSpalten.blockSp >= 0 ? infos[kopf.extraSpalten.blockSp]?.text || block.schichtblock : block.schichtblock;

        if (zAna.zellZustand === "dienst") {
          for (const sh of zAna.schichten) {
            let zeilenFehler = spaltenBasisFehler;
            if (!zeilenFehler && zAna.schichten.length === 1) {
              if ((begSp && sh.beginn && sh.beginn !== begSp) || (endSp && sh.ende && sh.ende !== endSp)) {
                zeilenFehler = "zeit_widerspruch";
              } else if (!pauseSp.leer && sh.pauseMin !== null && sh.pauseMin !== undefined && sh.pauseMin !== pauseSp.wert) {
                zeilenFehler = "pause_widerspruch";
              }
            }
            const beginn = sh.beginn || begSp;
            const ende = sh.ende || endSp;
            const pauseMin = sh.pauseMin !== null && sh.pauseMin !== undefined
              ? sh.pauseMin
              : (!pauseSp.leer && zAna.schichten.length === 1 ? pauseSp.wert : null);
            let ueberMitternacht = sh.ueberMitternacht;
            let endTagOffset = sh.endTagOffset;
            if (!sh.beginn && beginn && ende) {
              const [bh, bm] = beginn.split(":").map(Number);
              const [eh, em] = ende.split(":").map(Number);
              if (eh * 60 + em <= bh * 60 + bm) { ueberMitternacht = true; endTagOffset = 1; }
            }
            const segMitZeit = { ...sh, beginn, ende, ueberMitternacht, endTagOffset, ...(pauseMin !== null ? { pauseMin } : {}) };
            const mussKlaeren = !datum || block.blockGeschuetzt || personGeschuetzt || Boolean(zeilenFehler);
            const extraGrund = !datum
              ? "datum_ungueltig"
              : zeilenFehler
                ? zeilenFehler
                : personGeschuetzt && !block.blockGeschuetzt
                  ? `person_${pAbgl.art}`
                  : "block_geschuetzt";
            const bew = schichtBewerten(zAna, segMitZeit, mussKlaeren ? "klaeren" : null, extraGrund);
            const zustand = bew.zellZustandOverride || zAna.zellZustand;
            const q = quelleBauen({
              format, blatt: o.blatt, seite: o.seite, zeile: r + 1, spalte: kopf.felder.kuerzel + 1, bbox: zAna.bbox,
              erkannteRolle: zustand,
              zuordnungsgrund: !datum ? "datum_ungueltig" : bew.zuordnungsgrund,
              status: bew.status,
            });
            if (bew.unbekanntCode) merkeUnbekannt(bew.unbekanntCode, q);
            const zt = zeitenMitDienstart(bew.dienstId, beginn, ende, ueberMitternacht, endTagOffset);
            fuegeEintragHinzu({
              blockId, datum, standort: rowStandort, gruppe: rowGruppe, schichtblock: rowBlock,
              ...(qualifikationHinweis ? { qualifikationHinweis } : {}),
              personSchluessel: pAbgl?.sicher ? `id:${pAbgl.personId}` : pKey,
              personAbgleich: pAbgl ? { art: pAbgl.art, sicher: pAbgl.sicher } : null,
              zellZustand: zustand,
              ...(zustand === "abwesenheit" ? { hinweis: ABW_TEXT } : {
                dienstId: bew.dienstId,
                beginn: zt.beginn,
                ende: zt.ende,
                ueberMitternacht: zt.ueberMitternacht,
                endTagOffset: zt.endTagOffset,
                geteilt: sh.geteilt,
                ...(pauseMin !== null ? { pause: pauseMin } : {}),
                ...(bew.zeitAbweichung ? { zeitAbweichung: true } : {}),
                ...(bew.pauseAbweichung ? { pauseAbweichung: true } : {}),
              }),
              ...(zAna.farbHinweis ? { farbHinweis: zAna.farbHinweis } : {}),
              quelle: q,
            });
          }
        } else {
          const mussKlaeren = !datum || block.blockGeschuetzt || personGeschuetzt || Boolean(spaltenBasisFehler);
          const extraGrund = !datum ? "datum_ungueltig" : (spaltenBasisFehler || "block_geschuetzt");
          const bew = schichtBewerten(zAna, null, mussKlaeren ? "klaeren" : null, extraGrund);
          fuegeEintragHinzu({
            blockId, datum, standort: rowStandort, gruppe: rowGruppe, schichtblock: rowBlock,
            ...(qualifikationHinweis ? { qualifikationHinweis } : {}),
            personSchluessel: pAbgl?.sicher ? `id:${pAbgl.personId}` : pKey,
            personAbgleich: pAbgl ? { art: pAbgl.art, sicher: pAbgl.sicher } : null,
            zellZustand: zAna.zellZustand,
            ...(zAna.zellZustand === "abwesenheit" ? { hinweis: ABW_TEXT } : {}),
            ...(zAna.farbHinweis ? { farbHinweis: zAna.farbHinweis } : {}),
            quelle: quelleBauen({ format, blatt: o.blatt, seite: o.seite, zeile: r + 1, spalte: kopf.felder.kuerzel + 1, bbox: zAna.bbox, erkannteRolle: zAna.zellZustand, zuordnungsgrund: !datum ? "datum_ungueltig" : bew.zuordnungsgrund, status: bew.status }),
          });
        }
      }
      if (wtKonflikte.length) {
        block.blockGeschuetzt = true;
        block.schutzGruende.push("wochentag_konflikt");
        blockEintraegeHerabstufen(blockEintraegeStart);
        merkeFrage({
          id: `rf-${blockId}-wochentag`, typ: "wochentag_konflikt", blockId, anzahlKonflikte: wtKonflikte.length,
          beispiele: wtKonflikte.slice(0, 5),
          frage: `In Block ${blockId} widersprechen ${wtKonflikte.length} Wochentagsangaben dem Datum. Das Datum wurde nicht verschoben — bitte klären.`,
        });
      }
      cursor = r;
    }
  }

  if (!bloecke.length) {
    return { status: "nicht_erkannt", grund: "kopf", bloecke: [], eintraege: [], eintraegeProPersonTag: {}, legende, rueckfragen, unbekannteKuerzel: [] };
  }
  return {
    status: bloecke.some((b) => b.blockGeschuetzt) || rueckfragen.length ? "klaeren" : "ok",
    bloecke,
    eintraege,
    eintraegeProPersonTag,
    legende,
    rueckfragen,
    unbekannteKuerzel: [...unbekanntMap.values()],
  };
}
