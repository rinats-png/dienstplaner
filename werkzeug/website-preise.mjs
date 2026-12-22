#!/usr/bin/env node
/* ==========================================================================
   WEBSITE-PREISE — website/preise.json aus der einen Preisquelle erzeugen

   Die Website (website/build.py, nur Python-Standardmodule) nennt keine eigene Zahl. Sie liest website/preise.json, und
   diese Datei ist genau die Ableitung websitePreise() aus server/lib/preise.mjs (Zahlen, Stufe, alsPreis, Hinweis) mit dem
   Paketzustand der Anwendung (server/lib/paketstand.mjs) und den Leistungszeilen (server/lib/leistungen.mjs).
   In PREISARCHITEKTUR 2027 werden die öffentlichen Intelligence-Tarife und Nachbuchungen freiwillig ausgegeben; interne
   Größen (apiBudget, apiBudgetErhoehung, gilt, hoechstKunden, Individual-Staffeln, kostenloseTage) bleiben strikt draußen.
   pruefungen/website-quelle.test.js hält Datei und Quelle gleich: Ändert sich die Quelle, ist der Test rot, bis diese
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
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { PAKETE } from "../server/lib/paketliste.mjs";

export const ZIEL = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "website", "preise.json");

const VERBOTENE_SCHLUESSEL = new Set([
  "apiBudget",
  "apiBudgetErhoehung",
  "gilt",
  "hoechstKunden",
  "staffeln",
  "individualStaffeln",
  "bisMitarbeiter",
  "kostenloseTage",
]);

function pruefeKeineLecks(obj, pfad = "root") {
  if (!obj || typeof obj !== "object") return;
  if (Array.isArray(obj)) {
    obj.forEach((v, i) => pruefeKeineLecks(v, `${pfad}[${i}]`));
    return;
  }
  for (const [k, v] of Object.entries(obj)) {
    if (VERBOTENE_SCHLUESSEL.has(k)) {
      throw new Error(`website/preise.json Leck-Sperre: verbotenes Feld ${pfad}.${k}`);
    }
    pruefeKeineLecks(v, `${pfad}.${k}`);
  }
}

/** Die Daten der Website: Ableitung der Preisquelle plus Leistungszeilen der Tarife. Die Argumente nur für Prüfungen
 *  (Gegenproben mit freigegebenen Blöcken); erzeugt wird immer mit dem echten Stand.
 *  @param {any} [freigabe] @param {(id: string) => number} [zustand] */
export function websitePreisDaten(freigabe = FREIGABE_STAND, zustand = (id) => paketZustand(id)) {
  const w = websitePreise(freigabe, zustand);
  pruefeKeineLecks(w);
  /* E6-4 (Q-D): je Paket der tatsächliche Umfang aus der Registry (server/lib/branchenmodule.mjs) und der Paketliste
     (server/lib/paketliste.mjs): `verfuegbar` und die Module mit Name, Beschreibung und Status. Die Website nennt damit
     genau den Umfang der Anwendung statt eines eigenen „Geplanten Umfangs“. Alias-Ziel-IDs (pflegeeinrichtungen/krankenhaus)
     spiegeln den Umfang ihrer Quelle (pflege/klinik), ohne zweite Implementierung. */
  const pakete = w.pakete && Array.isArray(w.pakete.liste) ? {
    ...w.pakete,
    liste: w.pakete.liste.map((p) => {
      const quellId = PAKETE.some((x) => x.id === p.id) ? p.id : (p.aliasVon || null);
      const app = quellId ? PAKETE.find((x) => x.id === quellId) : null;
      if (!app) return p;
      const module = BRANCHENMODULE.filter((m) => m.pakete.includes(app.id) && app.merkmale.includes(m.merkmal))
        .map((m) => ({ id: m.id, name: m.name, beschreibung: m.beschreibung, status: m.status }));
      return { ...p, umfang: { verfuegbar: app.verfuegbar, module } };
    }),
  } : w.pakete;
  return {
    _hinweis: "Erzeugt mit node werkzeug/website-preise.mjs aus server/lib/preise.mjs (websitePreise, "
      + "FREIGABE_STAND, Paketzustand, Leistungszeilen) und dem Paketumfang der Registry. Nicht von Hand ändern.",
    ...w,
    pakete,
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
