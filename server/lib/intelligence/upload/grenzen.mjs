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

/** #xx in PDF-Namen (/J#53 = /JS) vor dem Suchen auflösen. */
const nameAufloesen = (s) => s.replace(/#([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

const nein = (code) => ({ ok: false, code });

/**
 * @param {unknown} datei { mime: string, bytes: Buffer | Uint8Array }
 * @returns {{ ok: true, mime: string, kurz: string, groesse: number } | { ok: false, code: string }}
 *   Codes: UPLOAD_EINGABE (Form), UPLOAD_GROESSE (leer/zu groß), UPLOAD_TYP (Typ unzulässig oder unstimmig), UPLOAD_AKTIV (aktiver Inhalt)
 */
export function dateiPruefen(datei, grenzen = UPLOAD_GRENZEN) {
  if (!datei || typeof datei !== "object" || Array.isArray(datei)) return nein("UPLOAD_EINGABE");
  const { mime, bytes } = /** @type {any} */ (datei);
  if (Object.keys(datei).some((k) => k !== "mime" && k !== "bytes")) return nein("UPLOAD_EINGABE");   // kein Name, keine Zusatzfelder
  if (typeof mime !== "string" || !(bytes instanceof Uint8Array)) return nein("UPLOAD_EINGABE");
  if (bytes.length < 1 || bytes.length > grenzen.bytesMax) return nein("UPLOAD_GROESSE");
  if (!Object.hasOwn(DATEITYPEN, mime)) return nein("UPLOAD_TYP");
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
  const magic = MAGIC.find((m) => b.length >= m.bytes.length && b.subarray(0, m.bytes.length).equals(m.bytes));
  if (!magic || magic.mime !== mime) return nein("UPLOAD_TYP");
  if (mime === "application/pdf" && PDF_AKTIV.test(nameAufloesen(b.toString("latin1")))) return nein("UPLOAD_AKTIV");
  return { ok: true, mime, kurz: DATEITYPEN[mime].kurz, groesse: b.length };
}
