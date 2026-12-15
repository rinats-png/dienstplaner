#!/usr/bin/env node
/* ==========================================================================
   VPS-MESSUNG, VORLAGE ABGLEICHEN: Der Befehlswortlaut der Freigabevorlage muss genau der des Trockenlaufs sein

     node werkzeug/vps-messung/vorlage-pruefen.mjs --erzeugen      Blöcke (Marke + Befehle) zum Einfügen in die Vorlage
     node werkzeug/vps-messung/vorlage-pruefen.mjs VORLAGE.md       prüft jeden Block gegen `ablauf.sh --trocken`

   In der Vorlage steht vor jedem Befehlsblock eine Zeile `<!-- trocken: BEFEHL [NAME] -->`, danach ein Block aus
   drei Backticks. Der Block-Inhalt ist die Ausgabe von `ablauf.sh --trocken BEFEHL [NAME]` mit CENTRIC_VM_BILD=centric-vm:<Kennung>.
   Exit 1 bei Abweichung oder fehlendem Block.
   ========================================================================== */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const hier = path.dirname(fileURLToPath(import.meta.url));
export const BILD_BEISPIEL = "centric-vm:0123abcd";
export const BLOECKE = Object.freeze([
  "vorpruefung", "anlegen", "probe", "wache-start", "wache-stop",
  "saat b3-stempeln-150x24", "saat d1-widerruf-10000", "messen b3-stempeln-150x24", "messen d3-widerruf-100000",
  "werkzeug e1-werkzeuge-150x24", "aufraeumen", "rueckbau",
]);

export function trockenLauf(argText) {
  const r = spawnSync("bash", [path.join(hier, "ablauf.sh"), "--trocken", ...argText.trim().split(/\s+/)], { encoding: "utf8",
    env: { PATH: process.env.PATH, CENTRIC_VM_BILD: BILD_BEISPIEL } });
  if (r.status !== 0) throw new Error(`ablauf.sh --trocken ${argText}: ${r.status} ${r.stderr}`);
  return r.stdout;
}
export const blockText = (argText) => `<!-- trocken: ${argText} -->\n\`\`\`\n${trockenLauf(argText)}\`\`\`\n`;

/** @returns {string[]} Abweichungen (leer = in Ordnung) */
export function abgleichen(text) {
  const funde = [...text.matchAll(/<!-- trocken: ([^>]+?) -->\n```\n([\s\S]*?)```/g)];
  const meldungen = [];
  const vorhanden = new Set(funde.map((f) => f[1].trim()));
  for (const b of BLOECKE) if (!vorhanden.has(b)) meldungen.push(`Block fehlt: ${b}`);
  for (const [, arg, inhalt] of funde) {
    let soll;
    try { soll = trockenLauf(arg); } catch (e) { meldungen.push(`Block ${arg}: ${e.message}`); continue; }
    if (inhalt !== soll) meldungen.push(`Block ${arg}: weicht vom Trockenlauf ab`);
  }
  return meldungen;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv[2];
  if (a === "--erzeugen") process.stdout.write(BLOECKE.map(blockText).join("\n"));
  else if (a) {
    const m = abgleichen(readFileSync(a, "utf8"));
    console.log(m.length ? m.join("\n") : `in Ordnung: ${BLOECKE.length} Blöcke stimmen mit dem Trockenlauf überein`);
    process.exit(m.length ? 1 : 0);
  } else { console.error("Aufruf: vorlage-pruefen.mjs --erzeugen | VORLAGE.md"); process.exit(2); }
}
