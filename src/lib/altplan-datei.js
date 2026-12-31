/* ==========================================================================
   ALTPLAN IM BROWSER LESEN (WP-I19, Oberfläche)

   Text oder CSV/TSV → Zellen für POST /api/altplan-vorschau. Alles bleibt im Arbeitsspeicher der Seite: kein Upload einer
   Datei, keine Ablage, kein Protokoll. Grenzen wie am Server (server/funktionen/altplan.mjs); er prüft selbst noch einmal.
   ========================================================================== */
import { inhaltTypErkennen } from "../../server/lib/import/formate.mjs";

export const ALTPLAN_LESEGRENZEN = Object.freeze({ bytes: 512 * 1024, zeilen: 20100, spalten: 128, zelle: 200 });

const TEXT_TYPEN = new Set(["csv", "tsv", "txt"]);

/** Vorabprüfung nach Dateiinhalt (Magic Bytes statt Endungsvertrauen) inkl. Größenlimit.
 *  @param {ArrayBuffer|Uint8Array} puffer
 *  @param {{ name?: string, maxBytes?: number }} [opt] */
export function altplanDateiPruefen(puffer, opt = {}) {
  return inhaltTypErkennen(puffer, { name: opt.name, maxBytes: opt.maxBytes ?? ALTPLAN_LESEGRENZEN.bytes });
}

/** Bytes einer Textdatei als Text: UTF-8, UTF-16 mit Kennung, sonst Windows-1252. Keine Textdatei (z. B. Excel, PDF, Bild, UTF-32): null.
 *  @param {ArrayBuffer|Uint8Array} puffer */
export function altplanDekodieren(puffer) {
  const b = puffer instanceof Uint8Array ? puffer : new Uint8Array(puffer);
  if (b.length === 0) return "";
  const erk = inhaltTypErkennen(b);
  if (!TEXT_TYPEN.has(erk.typ)) return null;
  if (erk.bom === "utf-16le") return new TextDecoder("utf-16le").decode(b.subarray(2));
  if (erk.bom === "utf-16be") return new TextDecoder("utf-16be").decode(b.subarray(2));
  if (erk.kodierung === "windows-1252") return new TextDecoder("windows-1252").decode(b);
  return new TextDecoder("utf-8", { fatal: true }).decode(b);
}

/** Trennzeichen per quotierungsbewusster Zeilenkonsistenz (wie server/lib/intelligence/funktionen/altplan-tabelle.mjs). */
function trennerVon(text) {
  const kandidaten = ["\t", ";", "|", ","];
  const stichprobe = text.split(/\r\n?|\n/).filter((z) => z.trim()).slice(0, 30);
  let best = ";";
  let bestScore = -1;
  for (const t of kandidaten) {
    const zaehler = [];
    for (const z of stichprobe) {
      let n = 0;
      let inQ = false;
      for (let i = 0; i < z.length; i++) {
        const c = z[i];
        if (c === '"') {
          if (inQ && z[i + 1] === '"') i++;
          else inQ = !inQ;
        } else if (!inQ && c === t) n++;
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
 * Text → Zeilen mit Zellen. Leere Zeilen bleiben stehen, damit die Zeilennummern der Vorschau zur Datei passen.
 * @param {string} text
 * @returns {{ tabelle: string[][] } | { fehler: "leer"|"anfuehrung"|"zu_gross"|"zelle" }}
 */
export function altplanTabelleAusText(text) {
  const t = String(text || "").replace(/^\uFEFF/, "");
  if (!t.trim()) return { fehler: "leer" };
  const trenner = trennerVon(t);
  const zeilen = [];
  let zeile = [], feld = "", inQ = false;
  const feldEnde = () => { zeile.push(feld); feld = ""; };
  const zeilenEnde = () => {
    feldEnde();
    while (zeile.length && !zeile[zeile.length - 1].trim()) zeile.pop();
    zeilen.push(zeile); zeile = [];
  };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (inQ) {
      if (c !== '"') feld += c;
      else if (t[i + 1] === '"') { feld += '"'; i++; } else inQ = false;
    } else if (c === '"' && feld === "") inQ = true;
    else if (c === trenner) feldEnde();
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; zeilenEnde(); }
    else feld += c;
  }
  if (inQ) return { fehler: "anfuehrung" };
  if (feld !== "" || zeile.length) zeilenEnde();
  while (zeilen.length && !zeilen[zeilen.length - 1].length) zeilen.pop();
  const g = ALTPLAN_LESEGRENZEN;
  if (zeilen.length > g.zeilen || zeilen.some((z) => z.length > g.spalten)) return { fehler: "zu_gross" };
  if (zeilen.some((z) => z.some((c) => c.length > g.zelle))) return { fehler: "zelle" };
  return { tabelle: zeilen };
}

const TAG = /^\s*(?:\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{1,2}\.(?:\d{2}|\d{4})?|\d{1,2}\.\s*(?:jan(?:uar|\.)?|j(?:ä|ae|a)n(?:ner|\.)?|feb(?:ruar|\.)?|m(?:ä|ae)r(?:z|\.)?|mrz\.?|mar\.?|apr(?:il|\.)?|mai\.?|jun(?:i|\.)?|jul(?:i|\.)?|aug(?:ust|\.)?|sep(?:t(?:ember|\.)?|\.)?|okt(?:ober|\.)?|nov(?:ember|\.)?|dez(?:ember|\.)?)\s*\d{4})\s*$/i;
const WT_VORNE_RE = /^(?:mo|mon|montag|di|die|dienstag|mi|mit|mittwoch|do|don|donnerstag|fr|fre|freitag|sa|sam|samstag|so|son|sonntag)\.?,?\s+(.+)$/i;
const WT_HINTEN_RE = /^(\S.*?)(?:\s*\((?:mo|mon|montag|di|die|dienstag|mi|mit|mittwoch|do|don|donnerstag|fr|fre|freitag|sa|sam|samstag|so|son|sonntag)\.?\)|\s+(?:mo|mon|montag|di|die|dienstag|mi|mit|mittwoch|do|don|donnerstag|fr|fre|freitag|sa|sam|samstag|so|son|sonntag)\.?)$/i;
const istTagZelle = (wert) => {
  const s = String(wert || "").normalize("NFC").trim();
  if (!s || s.length > 64) return false;
  if (TAG.test(s)) return true;
  const v = WT_VORNE_RE.exec(s);
  if (v) return TAG.test(v[1]);
  const h = WT_HINTEN_RE.exec(s);
  return h ? TAG.test(h[1]) : false;
};
const KOPF_SUCHE_ZEILEN = 40;
const PERSON_KOPF_SYNONYME = new Set([
  "personalnummer", "personalnr", "persnr", "pnr", "manr", "mitarbeiternr", "mitarbeiternummer",
  "vorname", "vorn", "nachname", "nachn", "familienname", "name",
  "mitarbeiter", "mitarbeiterin", "person", "beschaeftigte", "beschaeftigter",
]);

const kopfNorm = (wert) => String(wert || "")
  .normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLowerCase()
  .replace(/ß/g, "ss")
  .replace(/[^a-z0-9]/g, "");

/**
 * Person und Datum einer Fundstelle aus der eigenen Datei — nur zur Anzeige.
 * Es werden ausschließlich Spalten gezeigt, deren Kopfzeile eindeutig als Personenspalte erkannt wurde
 * (nie unbekannte/Schicht-/Abwesenheitsspalten und nie `stelle.spalte`). Ohne erkannten Personenkopf: `person: ""`.
 * @param {string[][]} tabelle
 * @param {{ zeile: number, spalte?: number }} stelle  zeile/spalte ab 1, wie in `herkunft` der Antwort
 */
export function altplanStelle(tabelle, stelle) {
  const tab = Array.isArray(tabelle) ? tabelle : [];
  const safe = stelle && typeof stelle === "object" ? stelle : {};
  const z = Array.isArray(tab[safe.zeile - 1]) ? tab[safe.zeile - 1] : [];
  const zielIdx = Number.isInteger(safe.spalte) && safe.spalte > 0 ? safe.spalte - 1 : -1;
  const kopfKandidaten = tab.slice(0, KOPF_SUCHE_ZEILEN);
  const kopf = kopfKandidaten.find((k) => Array.isArray(k) && k.some((c) => PERSON_KOPF_SYNONYME.has(kopfNorm(c)))) || null;
  const tagKopf = zielIdx >= 0 ? kopfKandidaten.find((k) => Array.isArray(k) && istTagZelle(k[zielIdx])) || null : null;
  const personenSpalten = kopf
    ? kopf.reduce((acc, c, idx) => {
      if (idx !== zielIdx && PERSON_KOPF_SYNONYME.has(kopfNorm(c))) acc.push(idx);
      return acc;
    }, [])
    : [];
  const person = personenSpalten.length > 0
    ? personenSpalten.map((idx) => String(z[idx] || "").trim()).filter(Boolean).join(", ")
    : "";
  const datumIdx = z.findIndex((c) => istTagZelle(c));
  const datum = tagKopf
    ? String(tagKopf[zielIdx] || "").trim()
    : datumIdx >= 0
      ? String(z[datumIdx] || "").trim()
      : "";
  return { person, datum };
}

/**
 * Formatiert eine Quellenangabe (`blatt`, `seite`, `zeile`, `spalte`, `bereich`) lesbar auf Deutsch.
 * @param {{ blatt?: string, seite?: number, zeile?: number, spalte?: number, bereich?: string, label?: string } | null | undefined} quelle
 */
export function altplanQuelleFormatieren(quelle) {
  if (!quelle || typeof quelle !== "object") return "Quelle unbekannt";
  if (typeof quelle.label === "string" && quelle.label.trim()) return quelle.label.trim();
  const teile = [];
  if (typeof quelle.blatt === "string" && quelle.blatt.trim()) {
    const b = quelle.blatt.trim();
    teile.push(/^Blatt\s+/i.test(b) ? b : `Blatt ${b}`);
  }
  if (Number.isInteger(quelle.seite) && quelle.seite > 0) teile.push(`Seite ${quelle.seite}`);
  if (typeof quelle.bereich === "string" && quelle.bereich.trim()) {
    const r = quelle.bereich.trim();
    teile.push(/^Bereich\s+/i.test(r) ? r : `Bereich ${r}`);
  }
  if (Number.isInteger(quelle.zeile) && quelle.zeile > 0) teile.push(`Zeile ${quelle.zeile}`);
  if (Number.isInteger(quelle.spalte) && quelle.spalte > 0) teile.push(`Spalte ${quelle.spalte}`);
  return teile.length ? teile.join(", ") : "Quelle unbekannt";
}

/**
 * Streng geschwärzter Originalausschnitt einer Fundstelle (ALT-07, § 6).
 * Zeigt niemals Roh-Schichtkürzel, unbekannte Kürzel oder Abwesenheitsarten im Klartext.
 * @param {string[][]} tabelle
 * @param {{ zeile?: number, spalte?: number, blatt?: string, seite?: number, bereich?: string }} stelle
 * @param {{ istAbwesenheit?: boolean, istUebersprungen?: boolean, grund?: string }} [opt]
 */
export function altplanMaskierterAusschnitt(tabelle, stelle, opt = {}) {
  const safeStelle = stelle && typeof stelle === "object" ? stelle : {};
  const { person, datum } = Number.isInteger(safeStelle.zeile) && safeStelle.zeile > 0
    ? altplanStelle(Array.isArray(tabelle) ? tabelle : [], safeStelle)
    : { person: "", datum: "" };
  const qLabel = altplanQuelleFormatieren(safeStelle);
  const meta = [person, datum].filter(Boolean).join(" · ");
  const hinweis = opt.istAbwesenheit
    ? "Abwesenheit (Art nicht übernommen)"
    : opt.istUebersprungen
      ? "Eintrag geschwärzt (übersprungen)"
      : "Wert geschwärzt";
  return {
    person,
    datum,
    quelleLabel: qLabel,
    originalText: [qLabel, meta, hinweis].filter(Boolean).join(" · "),
  };
}

/**
 * Berechnet die UTF-8-Bytegröße des JSON-Rumpfs für `POST /api/altplan-vorschau` (Grenze: `ALTPLAN_LESEGRENZEN.bytes`).
 * @param {string[][]} tabelle
 * @param {number | null} [jahr]
 */
export function altplanNutzlastBytes(tabelle, jahr = null) {
  const rumpf = JSON.stringify({ tabelle, ...(jahr ? { jahr } : {}) });
  return new TextEncoder().encode(rumpf).byteLength;
}
