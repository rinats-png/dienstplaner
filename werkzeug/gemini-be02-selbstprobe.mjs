#!/usr/bin/env node
/* ==========================================================================
   BETREIBER-VORPRÜFUNG GOOGLE GEMINI API (BE-02 § 14)

   Rein lesend, 0 Netzaufrufe, 0 Dateischreibzugriffe, 0 Geheimnisse in der
   Ausgabe. Prüft Laufzeit-Gates, 19-Funktions-Parität und §-2-Budgetdeckung.

   Aufruf:
     node werkzeug/gemini-be02-selbstprobe.mjs [--json] [--trocken]
   ========================================================================== */

import { geminiAktivierungsVorpruefung } from "../server/lib/intelligence/transport/gemini-dispatcher.mjs";

const args = new Set(process.argv.slice(2));
const alsJson = args.has("--json");
const trocken = args.has("--trocken");

const bericht = geminiAktivierungsVorpruefung(process.env);

if (alsJson) {
  console.log(JSON.stringify(bericht, null, 2));
} else {
  console.log(`BE-02 Vorprüfung (${bericht.schema})`);
  console.log(`  Bereit: ${bericht.bereit ? "JA" : "NEIN"}`);
  console.log(`  Protokoll/Region: ${bericht.status.protokoll} / ${bericht.status.region} (EU: ${bericht.status.euDatenresidenz ? "ja" : "nein"})`);
  console.log(`  Katalogparität: ${bericht.paritaet.ok ? "OK" : "ABWEICHUNG"} (${bericht.paritaet.anzahlGesamt} gesamt, ${bericht.paritaet.anzahlFunktionen} Funktionen)`);
  console.log(`  §-2-Wirtschaftlichkeit: ${bericht.wirtschaftlichkeit.ok && bericht.wirtschaftlichkeit.alleTarifeDeckenCredits ? "OK" : "PRÜFEN"}`);
  if (bericht.status.fehlend.length) {
    console.log(`  Fehlende Gates: ${bericht.status.fehlend.join(", ")}`);
  }
  for (const h of bericht.hinweise) {
    console.log(`  Hinweis: ${h}`);
  }
}

process.exitCode = trocken || bericht.bereit ? 0 : 2;
