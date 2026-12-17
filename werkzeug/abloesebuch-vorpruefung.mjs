#!/usr/bin/env node
/* ==========================================================================
   VORPRÜFUNG ABLÖSEBUCH UND VERLUSTWEG (nur lesend)

   Vor CENTRIC_ABLOESEBUCH=true: Wäre das Ablösebuch prüfbar? Mit dem Schalter antwortet jede Anmeldung mit zweitem Faktor
   503, wenn es das nicht ist. Dasselbe für den Verlustweg (CENTRIC_KONTOWIEDERHERSTELLUNG=1), der zusätzlich den
   Sicherungsnachweis (Job, Probe, getrenntes Repository) verlangt. Logik: abloesebuchVorpruefung in
   server/lib/widerrufbuchsicherung.mjs. Schreibt nichts, gibt weder Pfade noch Geheimnisse aus.

   Aufruf im laufenden Container (Server darf laufen; Umgebung des Containers, auch ohne gesetzten Schalter):
     docker exec centric-dp-web node werkzeug/abloesebuch-vorpruefung.mjs
   Ausgang: 0 = Ablösebuch und Verlustweg bereit · 2 = Ablösebuch bereit, Verlustweg nicht · 3 = nichts bereit · 1 = nicht prüfbar
   ========================================================================== */

process.env.CENTRIC_ABLAGE = process.env.CENTRIC_ABLAGE || "dateien";
try {
  const { abloesebuchVorpruefung } = await import("../server/lib/widerrufbuchsicherung.mjs");
  const e = await abloesebuchVorpruefung();
  for (const p of e.punkte) console.log(`${p.ok ? "JA  " : "NEIN"} ${p.text}`);
  console.log(`Ergebnis Ablösebuch (CENTRIC_ABLOESEBUCH=true): ${e.abloesebuchBereit ? "bereit" : "NICHT bereit (Einschalten würde 503 bei jeder Anmeldung mit zweitem Faktor bewirken)"}`);
  console.log(`Ergebnis Verlustweg (CENTRIC_KONTOWIEDERHERSTELLUNG=1 zusätzlich): ${e.verlustwegBereit ? "bereit" : "NICHT bereit"}`);
  process.exitCode = e.verlustwegBereit ? 0 : e.abloesebuchBereit ? 2 : 3;
} catch (err) {
  console.error(`Vorprüfung nicht möglich (${/** @type {any} */ (err)?.name || "Fehler"}).`);
  process.exitCode = 1;
}
