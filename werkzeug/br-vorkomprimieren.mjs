/* ==========================================================================
   BROTLI-VORKOMPRIMIERUNG

   Caddy komprimiert beim Ausliefern mit zstd und gzip; Brotli in hoher Stufe
   ist kleiner, aber zu teuer, um es je Anfrage zu rechnen. Darum legt der Bau
   (vite.config.js) neben jedes Skript, Stylesheet, SVG und HTML eine Datei
   mit angehängtem `.br`. server.mjs liefert sie an Browser, die `br` annehmen.

   Läuft NACH dem Stempeln des Dienstarbeiters: Die .br-Datei muss den Inhalt
   tragen, der ausgeliefert wird. Eine Datei, die dadurch nicht kleiner wird,
   bekommt keinen Zwilling.
   ========================================================================== */
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants } from "node:zlib";

const packen = promisify(brotliCompress);
const ENDUNGEN = /\.(js|css|svg|html)$/;

/** Schreibt <datei>.br für alle passenden Dateien unter dist und gibt ihre Anzahl zurück. */
export async function brVorkomprimieren(dist) {
  let anzahl = 0;
  for (const e of await readdir(dist, { withFileTypes: true, recursive: true })) {
    if (!e.isFile() || !ENDUNGEN.test(e.name)) continue;
    const datei = path.join(e.parentPath, e.name);
    const roh = await readFile(datei);
    const klein = await packen(roh, { params: {
      [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
      [constants.BROTLI_PARAM_SIZE_HINT]: roh.length,
    } });
    if (klein.length >= roh.length) continue;
    await writeFile(`${datei}.br`, klein);
    anzahl++;
  }
  return anzahl;
}
