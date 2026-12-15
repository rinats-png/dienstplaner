#!/usr/bin/env node
/* ==========================================================================
   VPS-MESSUNG, PAKET: stellt das Messkit zusammen (Skripte plus Prüfsummen)

     node werkzeug/vps-messung/paket.mjs --ziel ORDNER

   Das Kit enthält nur Skripte und die Messplan-Datei; keine Daten, keine Schlüssel, keine Abhängigkeiten. Auf dem VPS
   wird es schreibgeschützt in die Messcontainer eingehängt und vor jeder Messung mit `sha256sum -c SHA256SUMS`
   geprüft. Der Ordner muss neu sein oder leer.
   ========================================================================== */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { copyFile, mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const KIT_DATEIEN = Object.freeze([
  "werkzeug/wp48-messung.mjs",
  "werkzeug/vps-messung/gemeinsam.mjs", "werkzeug/vps-messung/saat.mjs", "werkzeug/vps-messung/lauf.mjs",
  "werkzeug/vps-messung/werkzeuge.mjs", "werkzeug/vps-messung/ablauf.sh", "werkzeug/vps-messung/wache.sh",
  "werkzeug/vps-messung/messplan.json", "werkzeug/vps-messung/vorlage-pruefen.mjs",
]);

/** Inhalt von SHA256SUMS für den Quellstand `wurzel` (ohne etwas zu schreiben); die Kitkopien sind byte-gleich. */
export function summenText(wurzel) {
  return `${KIT_DATEIEN.map((d) => `${createHash("sha256").update(readFileSync(path.join(wurzel, d))).digest("hex")}  ${d}`).join("\n")}\n`;
}
/** SHA-256 der Datei SHA256SUMS: bindet den Stand der Vorlage an den Stand des Kits (lokal und auf dem VPS vergleichbar). */
export const summenPruefsumme = (wurzel) => createHash("sha256").update(summenText(wurzel)).digest("hex");

export async function kitBauen(wurzel, ziel) {
  await mkdir(ziel, { recursive: true });
  if ((await readdir(ziel)).length) throw new Error(`${ziel} ist nicht leer`);
  for (const d of KIT_DATEIEN) {
    const nach = path.join(ziel, d);
    await mkdir(path.dirname(nach), { recursive: true });
    await copyFile(path.join(wurzel, d), nach);
  }
  const text = summenText(wurzel);
  await writeFile(path.join(ziel, "SHA256SUMS"), text);
  return text.split("\n").filter(Boolean);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf("--ziel");
  if (i < 0 || !process.argv[i + 1]) { console.error("Aufruf: paket.mjs --ziel ORDNER"); process.exit(2); }
  const wurzel = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
  try { console.log((await kitBauen(wurzel, path.resolve(process.argv[i + 1]))).join("\n")); }
  catch (e) { console.error(`paket.mjs: ${e.message}`); process.exit(1); }
}
