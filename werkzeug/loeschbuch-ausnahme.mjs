#!/usr/bin/env node
/* ==========================================================================
   LÖSCHBUCH-AUSNAHME (S-4, Betreiberentscheidung 2026-12-03) — dokumentierter Ausnahmeweg

   Wann: CENTRIC_LOESCHBUCH=true, und ein Raum wird nicht freigegeben (503 „LOESCHBUCH“), weil das Löschbuch oder die
   Widerrufbücher nicht prüfbar sind — und der Betreiber hat geklärt, dass der Raum trotzdem ausgeliefert werden muss
   (z. B. bis widerrufbuch-vereinen mit der Sicherung der Bücher gelaufen ist). Erst immer: Buch aus seiner Sicherung
   zurückführen (BETRIEBSHANDBUCH §5.2, BEREITSTELLUNG.md §5.4). Die Ausnahme ist der letzte Weg.

   Wer darf: nur der Betreiber, mit seinem Betreibercode UND einem frischen Code aus seiner App (sechs Ziffern; kein
   Wiederherstellungscode). Eine Bestätigung durch die Leitung allein genügt nie.

   Wirkung: Der Raum wird höchstens 24 Stunden lang ohne prüfbares Löschbuch ausgeliefert (es wird dabei NICHTS
   angewandt). Die Ausnahme steht gesiegelt unter CENTRIC_ZUSTAND (ohne Raumnamen) und im Protokoll.

   Aufruf (Server vorher stoppen — die Ablage gehört immer nur einem Prozess):

     docker compose -f deploy/compose.yml stop centric-dp-web
     printf '%s\n' 'BETREIBER-CODE' | CENTRIC_DATEN=/pfad/zu/data CENTRIC_ZUSTAND=/pfad/zu/zustand \
       node --env-file=/opt/apps/centric-dienstplanung/.env werkzeug/loeschbuch-ausnahme.mjs \
       --raum <Raum> --zweifaktor <123456> --grund "<Begründung, mind. 10 Zeichen>" [--stunden 4] --ja
     docker compose -f deploy/compose.yml start centric-dp-web

   Ausgang: 0 = Ausnahme gilt, 1 = abgelehnt (nichts geändert).
   ========================================================================== */

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const imp = (p) => import(pathToFileURL(path.join(WURZEL, p)).href);
const ab = (text) => { process.stderr.write(`FEHLER: ${text}\n`); process.exit(1); };
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };

async function stdinLesen() {
  if (process.stdin.isTTY) return "";
  let roh = "";
  for await (const teil of process.stdin) roh += teil;
  return roh.split(/\r?\n/)[0].trim();
}

async function main() {
  if (!process.argv.includes("--ja")) ab("Zur Sicherheit ist --ja nötig. Lies den Kopf dieser Datei.");
  const daten = process.env.CENTRIC_DATEN;
  if (!daten) ab("CENTRIC_DATEN fehlt (Pfad des Datenordners).");
  if (!process.env.CENTRIC_PFEFFER) ab("CENTRIC_PFEFFER fehlt.");
  const code = await stdinLesen();
  if (!code) ab("Den Betreibercode über die Standardeingabe geben (Pipe), nicht als Argument.");
  const { ablageBelegen } = await imp("server/lib/prozesssperre.mjs");
  const sperre = await ablageBelegen(daten, { puls: false, wartenMs: 0 });
  if (!sperre.ok) ab(`${sperre.grund} Den Server zuerst stoppen.`);
  try {
    const { getStore } = await imp("server/lib/ablage.mjs");
    const { ausnahmeFreigeben } = await imp("server/lib/loeschbuch.mjs");
    const r = await ausnahmeFreigeben({ store: getStore({ name: "centric", consistency: "strong" }),
      raum: String(arg("--raum") || ""), betreiberCode: code, zweifaktor: String(arg("--zweifaktor") || ""),
      grund: String(arg("--grund") || ""), stunden: Number(arg("--stunden") || 24) });
    if (!r.ok) ab(`abgelehnt (${r.grund}). Nichts geändert.`);
    process.stdout.write(`Ausnahme gilt bis ${new Date(r.bisMs).toISOString()} (protokolliert).\n`);
  } finally { await sperre.freigeben(); }
}
main().catch((e) => ab(String(e && e.message || e)));
