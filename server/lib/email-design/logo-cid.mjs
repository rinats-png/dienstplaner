/* ==========================================================================
   EMAIL-DESIGN — Originales CENTRIC Crystal 1.5 Logo als CID-Inline-Anhang

   Verwendet das unveränderte PNG aus dem Build (`dist/icon-c15-192.png`,
   im Docker-Laufzeitbild enthalten) bzw. lokal aus `public/icon-c15-192.png`.
   Keine externen URLs, keine neuen Laufzeitabhängigkeiten, kein SVG in Mail
   (Outlook Desktop blockiert Inline-SVG).
   ========================================================================== */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const LOGO_CID = "centric-logo@centric-dienstplanung.de";
export const LOGO_DATEINAME = "centric-logo.png";
export const LOGO_CONTENT_TYPE = "image/png";

const PNG_SIGNATUR = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const LOGO_MAX_BYTES = 256 * 1024;
const BASIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const STANDARD_PFADE = Object.freeze([
  path.resolve(BASIS_DIR, "../../../dist/icon-c15-192.png"),
  path.resolve(BASIS_DIR, "../../../public/icon-c15-192.png"),
]);

let cacheBuffer = null;

function leseUndPruefePng(pfad) {
  const daten = fs.readFileSync(pfad);
  if (daten.length < 24 || daten.length > LOGO_MAX_BYTES) {
    throw new Error("CENTRIC-Logo-PNG hat eine unerwartete Dateigröße.");
  }
  if (!daten.subarray(0, 8).equals(PNG_SIGNATUR)) {
    throw new Error("CENTRIC-Logo-Datei ist kein gültiges PNG.");
  }
  return daten;
}

/**
 * Liefert das originale CENTRIC-Logo als CID-Inline-Anhang (Kopie des Buffers).
 * @param {{ pfad?: string }} [opt]
 * @returns {{ cid: string, contentType: string, dateiname: string, daten: Buffer }}
 */
export function logoInlineAnhang(opt = {}) {
  if (opt && typeof opt.pfad === "string" && opt.pfad.trim()) {
    const buf = leseUndPruefePng(opt.pfad.trim());
    return { cid: LOGO_CID, contentType: LOGO_CONTENT_TYPE, dateiname: LOGO_DATEINAME, daten: Buffer.from(buf) };
  }
  if (!cacheBuffer) {
    let gefunden = null;
    for (const kandidat of STANDARD_PFADE) {
      if (fs.existsSync(kandidat)) {
        gefunden = leseUndPruefePng(kandidat);
        break;
      }
    }
    if (!gefunden) {
      throw new Error("CENTRIC-Logo-PNG nicht gefunden (weder dist/ noch public/).");
    }
    cacheBuffer = gefunden;
  }
  return {
    cid: LOGO_CID,
    contentType: LOGO_CONTENT_TYPE,
    dateiname: LOGO_DATEINAME,
    daten: Buffer.from(cacheBuffer),
  };
}
