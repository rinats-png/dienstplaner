#!/usr/bin/env node
/* ==========================================================================
   VORPRÜFUNG ABLÖSEBUCH UND VERLUSTWEG (nur lesend)

   Vor CENTRIC_ABLOESEBUCH=true: Wäre das Ablösebuch prüfbar? Mit dem Schalter antwortet jede Anmeldung mit zweitem Faktor
   503, wenn es das nicht ist. Dasselbe für den Verlustweg (CENTRIC_KONTOWIEDERHERSTELLUNG=1), der zusätzlich den
   Sicherungsnachweis (Job, Probe, getrenntes Repository) verlangt. Logik: abloesebuchVorpruefung in
   server/lib/widerrufbuchsicherung.mjs. Schreibt nichts, gibt weder Pfade noch Geheimnisse aus.

   Aufruf im laufenden Container (Server darf laufen; Umgebung des Containers, auch ohne gesetzten Schalter). Das Bild
   trägt dieses Skript nicht; es läuft über die Standardeingabe (wie deploy/rollenlose-zugaenge-lesen.mjs):
     docker exec -i centric-dp-web node --input-type=module < werkzeug/abloesebuch-vorpruefung.mjs
   In einem Arbeitsbaum: node werkzeug/abloesebuch-vorpruefung.mjs (Umgebung wie im Betrieb). Anderes Anwendungsverzeichnis: CENTRIC_APP.
   Ausgang: 0 = Ablösebuch und Verlustweg bereit · 2 = Ablösebuch bereit, Verlustweg nicht · 3 = nichts bereit · 1 = nicht prüfbar
   ========================================================================== */

import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

process.env.CENTRIC_ABLAGE = process.env.CENTRIC_ABLAGE || "dateien";
/* Aus einer Datei: Verzeichnis über werkzeug/. Über die Standardeingabe (kein Dateiname): CENTRIC_APP oder /app. */
const imBaum = typeof import.meta.url === "string" && /\/werkzeug\/abloesebuch-vorpruefung\.mjs$/.test(import.meta.url);
const APP = process.env.CENTRIC_APP || (imBaum ? path.join(path.dirname(fileURLToPath(import.meta.url)), "..") : "/app");
try {
  const { abloesebuchVorpruefung } = await import(pathToFileURL(path.join(APP, "server/lib/widerrufbuchsicherung.mjs")).href);
  const e = await abloesebuchVorpruefung();
  for (const p of e.punkte) console.log(`${p.ok ? "JA  " : "NEIN"} ${p.text}`);
  console.log(`Ergebnis Ablösebuch (CENTRIC_ABLOESEBUCH=true): ${e.abloesebuchBereit ? "bereit" : "NICHT bereit (Einschalten würde 503 bei jeder Anmeldung mit zweitem Faktor bewirken)"}`);
  console.log(`Ergebnis Verlustweg (CENTRIC_KONTOWIEDERHERSTELLUNG=1 zusätzlich): ${e.verlustwegBereit ? "bereit" : "NICHT bereit"}`);
  process.exitCode = e.verlustwegBereit ? 0 : e.abloesebuchBereit ? 2 : 3;
} catch (err) {
  console.error(`Vorprüfung nicht möglich (${/** @type {any} */ (err)?.name || "Fehler"}).`);
  process.exitCode = 1;
}
