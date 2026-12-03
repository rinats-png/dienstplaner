#!/usr/bin/env node
/* ==========================================================================
   WEBSITE-PREISE — website/preise.json aus der einen Preisquelle erzeugen

   Die Website (website/build.py, nur Python-Standardmodule) nennt keine eigene Zahl. Sie liest website/preise.json, und
   diese Datei ist genau die Ableitung websitePreise() aus server/lib/preise.mjs (Zahlen, Stufe, alsPreis, Hinweis) mit dem
   Paketzustand der Anwendung (server/lib/paketstand.mjs) und den Leistungszeilen (server/lib/leistungen.mjs).
   Intelligence und das Credit-Zusatzpaket werden weggelassen. pruefungen/website-quelle.test.js hält Datei und Quelle gleich: Ändert sich die Quelle, ist der Test rot, bis diese
   Datei neu erzeugt ist.

     node werkzeug/website-preise.mjs           schreibt website/preise.json
     node werkzeug/website-preise.mjs --pruefen  nur vergleichen (Ausgang 1 bei Abweichung)

   Danach: Website bauen (CENTRIC_OUT=… python3 website/build.py) und website/DIST-SHA256 neu erzeugen.
   ========================================================================== */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { websitePreise, FREIGABE_STAND } from "../server/lib/preise.mjs";
import { paketZustand } from "../server/lib/paketstand.mjs";

export const ZIEL = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "website", "preise.json");

/** Die Daten der Website: Ableitung der Preisquelle plus Leistungszeilen der Tarife. Die Argumente nur für Prüfungen
 *  (Gegenproben mit freigegebenen Blöcken); erzeugt wird immer mit dem echten Stand.
 *  @param {any} [freigabe] @param {(id: string) => number} [zustand] */
export function websitePreisDaten(freigabe = FREIGABE_STAND, zustand = (id) => paketZustand(id)) {
  /* Intelligence und das Credit-Zusatzpaket erscheinen nicht auf der Website (Koordinator 03.12.2026):
     sie stehen gar nicht erst in preise.json. */
  const { intelligence: _i, creditZusatzpaket: _c, ...w } = websitePreise(freigabe, zustand);
  return {
    _hinweis: "Erzeugt mit node werkzeug/website-preise.mjs aus server/lib/preise.mjs (websitePreise, "
      + "FREIGABE_STAND, Paketzustand, Leistungszeilen). Nicht von Hand ändern.",
    ...w,
  };
}

export const alsText = (d) => `${JSON.stringify(d, null, 2)}\n`;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const soll = alsText(websitePreisDaten());
  if (process.argv.includes("--pruefen")) {
    let ist = "";
    try { ist = readFileSync(ZIEL, "utf8"); } catch { /* fehlt */ }
    if (ist !== soll) { console.error("website/preise.json weicht von der Preisquelle ab: node werkzeug/website-preise.mjs"); process.exit(1); }
    console.log("website/preise.json = Preisquelle");
  } else {
    writeFileSync(ZIEL, soll);
    console.log(`geschrieben: ${path.relative(process.cwd(), ZIEL)}`);
  }
}
