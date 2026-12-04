#!/usr/bin/env node
/* ==========================================================================
   STICHTAG DES LOHN-STANDARDS NACH HOSTVERLUST WIEDER FESTSCHREIBEN (S7 Nr. 8, Nachprüfung W47)

     node werkzeug/lohn-standard-festschreiben.mjs --zustand <Zustandsverzeichnis> --ab JJJJ-MM [--beobachtet <ISO>]

   Schreibt NUR <Zustand>/lohn-freigabe-standard.json ({ ab, beobachtet?, wiederhergestellt }, Rechte 600) und nur, wenn
   die Datei fehlt — nie überschreiben, kein anderes Verzeichnis anlegen, nichts sonst anfassen. Der Wert ist der früher
   festgeschriebene Stichtag (aus Betriebsprotokoll oder Freigabevermerk), nicht ein neuer. Bei gestopptem Dienst als
   Benutzer 1000:1000 ausführen (sonst danach `chown 1000:1000`). Danach Dienst starten und prüfen (Betriebshandbuch).
   Ausgang: 0 geschrieben, 2 Datei besteht schon, 1 Fehler (ungültige Angabe, Verzeichnis fehlt).
   ========================================================================== */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lohnStandardDateiAnlegen } from "../server/lib/lohn-standard.mjs";

export { lohnStandardDateiAnlegen };

function argumente(liste) {
  const aus = {};
  for (let i = 0; i < liste.length; i += 1) {
    const k = liste[i];
    if (!["--zustand", "--ab", "--beobachtet"].includes(k) || i + 1 >= liste.length) throw new Error(`Unbekannte oder unvollständige Angabe: ${k}`);
    aus[k.slice(2)] = liste[i + 1];
    i += 1;
  }
  if (!aus.zustand || !aus.ab) throw new Error("Pflicht: --zustand <Verzeichnis> --ab JJJJ-MM");
  return aus;
}

async function hauptprogramm() {
  let a;
  try { a = argumente(process.argv.slice(2)); } catch (e) { console.error(String(e.message)); return 1; }
  try {
    const r = await lohnStandardDateiAnlegen(path.resolve(a.zustand), a.ab, a.beobachtet ? { beobachtet: a.beobachtet } : {});
    console.log(`Geschrieben: ${r.datei} (Stichtag ${r.ab}, Rechte 600).`);
    return 0;
  } catch (e) {
    console.error(String(e && e.message));
    return /besteht schon/.test(String(e && e.message)) ? 2 : 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await hauptprogramm();
