/* ==========================================================================
   INTELLIGENCE F7B — UPLOAD-GRENZEN UND DATEIPRÜFUNG (WP-I27, dunkel, nicht verdrahtet)

   Der Server vertraut weder Dateiname noch Dateiendung noch dem vom Browser genannten Medientyp allein:
   - erlaubt sind nur PDF, PNG und JPEG; maßgeblich ist der Anfang der Datei (Magic Bytes), der genannte Medientyp muss dazu passen;
   - Größe: 1 Byte bis UPLOAD_GRENZEN.bytesMax; leere oder zu große Dateien werden abgewiesen;
   - ein PDF mit aktivem Inhalt (Skript, Start eines Programms, eingebettete Datei, Formularversand, automatische Aktion) wird
     abgewiesen — auch bei verschleierten Namen (#-Kodierung). Das ersetzt den Schadsoftware-Scan nicht, es ist eine zusätzliche
     Sperre davor (Defense in Depth);
   - der Dateiname wird NICHT übernommen und nirgends gespeichert (er kann Personendaten tragen).
   Anzahlgrenzen gelten je Person und je Betrieb (siehe dienst.mjs).
   ========================================================================== */

export const UPLOAD_GRENZEN = Object.freeze({
  bytesMax: 10 * 1024 * 1024,          // je Datei
  seitenMax: 50,                        // maximale Seitenzahl je PDF (Defense in Depth)
  offenJePerson: 5,                     // Dateien in neu/geprueft je Person
  dateienJeBetrieb: 20,                 // Dateien in neu/geprueft/freigegeben je Betrieb
  bytesJeBetrieb: 50 * 1024 * 1024,     // Summe je Betrieb
  scanVersucheMax: 3,                   // danach: verworfen (nicht prüfbar)
  scanFristMs: 30_000,                  // Frist je Scan
  fristMaxMs: 7 * 24 * 3_600_000,       // härteste Obergrenze jeder Löschfrist (E-16: höchstens 7 Tage)
  fristOffenVorgabeMs: 24 * 3_600_000,  // neu/geprueft: Vorgabe 24 h (konfigurierbar bis fristMaxMs)
  fristFreigegebenVorgabeMs: 24 * 3_600_000,
});

export const DATEITYPEN = Object.freeze({
  "application/pdf": Object.freeze({ kurz: "pdf" }),
  "image/png": Object.freeze({ kurz: "png" }),
  "image/jpeg": Object.freeze({ kurz: "jpeg" }),
});

const MAGIC = Object.freeze([
  Object.freeze({ mime: "application/pdf", bytes: Buffer.from("%PDF-", "latin1") }),
  Object.freeze({ mime: "image/png", bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) }),
  Object.freeze({ mime: "image/jpeg", bytes: Buffer.from([0xff, 0xd8, 0xff]) }),
]);

/** Namen, die in einem PDF aktiven Inhalt bedeuten. */
const PDF_AKTIV = /\/(JavaScript|JS|Launch|EmbeddedFile|EmbeddedFiles|OpenAction|AA|RichMedia|XFA|SubmitForm|ImportData|GoToR|GoToE)(?![A-Za-z0-9])/;
const PDF_TYPE_PAGES_Y = /\/Type\s*\/Pages(?![A-Za-z0-9])/y;
const PDF_TYPE_PAGE_Y = /\/Type\s*\/Page(?![A-Za-z0-9])/y;
const PDF_COUNT_KEY_Y = /\/Count\s+(-?\d+)/y;
export const PDF_PAGES_MARKER_MAX = 256;
export const PDF_DICT_TIEFE_MAX = 64;
export const PDF_DICT_FENSTER_MAX = 64 * 1024;

/** #xx in PDF-Namen (/J#53 = /JS) vor dem Suchen auflösen. */
const nameAufloesen = (s) => s.replace(/#([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

/**
 * Linearer Einmal-Scan (O(n)) mit explizitem Wörterbuch-Stapel sowie harten Limits für Marker-Anzahl, Verschachtelungstiefe
 * und Wörterbuch-Fenster (fail-closed bei jeder Überschreitung, negativem oder ungültigem `/Count`).
 */
function pdfSeitenOk(aufgeloest, seitenMax) {
  const len = aufgeloest.length;
  /** @type {Array<{ start: number, istPages: boolean, countUngueltig: boolean }>} */
  const stapel = [];
  let pageAnzahl = 0;
  let pagesMarkerAnzahl = 0;

  for (let i = 0; i < len; i += 1) {
    const ch = aufgeloest.charCodeAt(i);
    // PDF-Kommentar (% bis Zeilenende) ueberspringen, damit ">>" keinen Stack-Rahmen schliesst (O(n))
    if (ch === 0x25) {
      while (i + 1 < len) {
        const next = aufgeloest.charCodeAt(i + 1);
        i += 1;
        if (next === 0x0a || next === 0x0d) break;
      }
      continue;
    }
    // PDF-Literal-String (...) inkl. Escapes und verschachtelter Klammern ueberspringen (O(n))
    if (ch === 0x28) {
      let tiefe = 1;
      while (i + 1 < len && tiefe > 0) {
        i += 1;
        const c2 = aufgeloest.charCodeAt(i);
        if (c2 === 0x5c) { i += 1; continue; }
        if (c2 === 0x28) tiefe += 1;
        else if (c2 === 0x29) tiefe -= 1;
      }
      continue;
    }
    if (ch === 0x3c && i + 1 < len && aufgeloest.charCodeAt(i + 1) === 0x3c) {
      if (stapel.length >= PDF_DICT_TIEFE_MAX) return false;
      stapel.push({ start: i, istPages: false, countUngueltig: false });
      i += 1;
      continue;
    }
    // Einfachen PDF-Hex-String <...> (kein <<) ueberspringen (O(n))
    if (ch === 0x3c) {
      while (i + 1 < len) {
        i += 1;
        if (aufgeloest.charCodeAt(i) === 0x3e) break;
      }
      continue;
    }
    if (ch === 0x3e && i + 1 < len && aufgeloest.charCodeAt(i + 1) === 0x3e) {
      if (stapel.length > 0) {
        const rahmen = stapel.pop();
        if (rahmen.istPages && (rahmen.countUngueltig || (i + 2 - rahmen.start) > PDF_DICT_FENSTER_MAX)) return false;
      }
      i += 1;
      continue;
    }
    if (ch !== 0x2f) continue;

    PDF_TYPE_PAGES_Y.lastIndex = i;
    if (PDF_TYPE_PAGES_Y.test(aufgeloest)) {
      pagesMarkerAnzahl += 1;
      if (pagesMarkerAnzahl > PDF_PAGES_MARKER_MAX) return false;
      if (stapel.length > 0) {
        const rahmen = stapel[stapel.length - 1];
        rahmen.istPages = true;
        if (rahmen.countUngueltig || (i - rahmen.start) > PDF_DICT_FENSTER_MAX) return false;
      }
      i = PDF_TYPE_PAGES_Y.lastIndex - 1;
      continue;
    }

    PDF_TYPE_PAGE_Y.lastIndex = i;
    if (PDF_TYPE_PAGE_Y.test(aufgeloest)) {
      pageAnzahl += 1;
      if (pageAnzahl > seitenMax) return false;
      i = PDF_TYPE_PAGE_Y.lastIndex - 1;
      continue;
    }

    if (stapel.length > 0) {
      PDF_COUNT_KEY_Y.lastIndex = i;
      const cm = PDF_COUNT_KEY_Y.exec(aufgeloest);
      if (cm !== null) {
        const wert = Number(cm[1]);
        if (!Number.isSafeInteger(wert) || wert < 0 || wert > seitenMax) {
          const rahmen = stapel[stapel.length - 1];
          rahmen.countUngueltig = true;
          if (rahmen.istPages) return false;
        }
        i = PDF_COUNT_KEY_Y.lastIndex - 1;
      }
    }
  }

  for (let s = 0; s < stapel.length; s += 1) {
    const rahmen = stapel[s];
    if (rahmen.istPages && (rahmen.countUngueltig || (len - rahmen.start) > PDF_DICT_FENSTER_MAX)) return false;
  }
  return true;
}

const nein = (code) => ({ ok: false, code });

/**
 * @param {unknown} datei { mime: string, bytes: Buffer | Uint8Array }
 * @returns {{ ok: true, mime: string, kurz: string, groesse: number } | { ok: false, code: string }}
 *   Codes: UPLOAD_EINGABE (Form), UPLOAD_GROESSE (leer/zu groß), UPLOAD_TYP (Typ unzulässig oder unstimmig),
 *          UPLOAD_AKTIV (aktiver Inhalt), UPLOAD_SEITEN (PDF-Seitengrenze überschritten oder ungültig)
 */
export function dateiPruefen(datei, grenzen = UPLOAD_GRENZEN) {
  if (!datei || typeof datei !== "object" || Array.isArray(datei)) return nein("UPLOAD_EINGABE");
  const { mime, bytes } = /** @type {any} */ (datei);
  if (Object.keys(datei).some((k) => k !== "mime" && k !== "bytes")) return nein("UPLOAD_EINGABE");   // kein Name, keine Zusatzfelder
  if (typeof mime !== "string" || !(bytes instanceof Uint8Array)) return nein("UPLOAD_EINGABE");
  const bytesMax = grenzen.bytesMax;
  const seitenMax = grenzen.seitenMax === undefined ? UPLOAD_GRENZEN.seitenMax : grenzen.seitenMax;
  if (!Number.isInteger(bytesMax) || bytesMax < 1 || !Number.isInteger(seitenMax) || seitenMax < 1) return nein("UPLOAD_EINGABE");
  if (bytes.length < 1 || bytes.length > bytesMax) return nein("UPLOAD_GROESSE");
  if (!Object.hasOwn(DATEITYPEN, mime)) return nein("UPLOAD_TYP");
  const b = Buffer.from(bytes);
  if (b.length < 1 || b.length > bytesMax) return nein("UPLOAD_GROESSE");
  const magic = MAGIC.find((m) => b.length >= m.bytes.length && b.subarray(0, m.bytes.length).equals(m.bytes));
  if (!magic || magic.mime !== mime) return nein("UPLOAD_TYP");
  if (mime === "application/pdf") {
    const aufgeloest = nameAufloesen(b.toString("latin1"));
    if (PDF_AKTIV.test(aufgeloest)) return nein("UPLOAD_AKTIV");
    if (!pdfSeitenOk(aufgeloest, seitenMax)) return nein("UPLOAD_SEITEN");
  }
  return { ok: true, mime, kurz: DATEITYPEN[mime].kurz, groesse: b.length };
}
