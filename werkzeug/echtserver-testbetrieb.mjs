#!/usr/bin/env node
/* ==========================================================================
   E2E-TESTBETRIEB — füllt einen LEEREN, vom Betreiber angelegten synthetischen Testbetrieb (ZZ-E2E-…) auf einem Echtserver mit erfundenen Daten,
   damit die Live-QA vollständige Nutzerabläufe prüfen kann (Ergänzung zu `npm run e2e:echtserver`, docs/acc45/WP-33-PLAYWRIGHT-AXE.md Abschnitt 7).

   Aufruf (Betreiber oder ausdrücklich beauftragter Agent; Umgebung wie bei `npm run e2e:echtserver`, Zugänge nur aus der Umgebung):
     E2E_BASIS_URL=https://<app-domain> E2E_ECHTSERVER_BESTAETIGT=<app-domain> CENTRIC_E2E_ZUGAENGE='{"mitarbeiter":"…",…}' \
       npm run e2e:echtserver-testbetrieb -- --pruefen     (nur lesen: zeigt, was geschrieben würde)
       E2E_TESTBETRIEB_BEFUELLEN=ja npm run e2e:echtserver-testbetrieb      (schreibt)
       npm run e2e:echtserver-testbetrieb -- --trocken     (nur Konfiguration, kein Netz)
     Optional: E2E_BEZUGSDATUM=JJJJ-MM-TT (sonst Datum aus dem Date-Header des Servers); Planmonat ist der Monat danach, nie freigegeben.
     Optional: CENTRIC_APP_ZUGANG=<64 Hexzeichen> (Proxy-Zugangsbeschränkung der Live-QA, docs/CADDY-UND-XFF.md Abschnitt 8): Kopf
       x-centric-zugang an jede Anfrage an genau diese Basis; Wert nie ausgegeben.

   Grenzen (bewusst): nur die Produkt-API mit dem Zugang der Rolle Leitung (GET/PUT /api/bestand), kein Betreibercode, kein Ablagezugriff, kein Anlegen
   oder Löschen von Betrieben; bricht ab, wenn ein Zugang zu einem Betrieb ohne Präfix ZZ-E2E- gehört oder der Betrieb nicht leer/synthetisch aussieht;
   ein zweiter Lauf im selben Monat schreibt nichts. Was nicht gesetzt werden kann, steht als „nicht gesetzt: <Bereich>, <Grund>“ in der Ausgabe.
   Rückgabe: 0 in Ordnung · 1 Abbruch oder Schreibfehler · 2 Aufruf/Umgebung.
   ========================================================================== */
import { basisBestimmen, zugaengeLesen } from "../e2e/echtserver.mjs";
import { lauf, ROLLEN, BEFUELLEN_VAR, SCHRITTE, NICHT_GESETZT } from "../e2e/testbetrieb.mjs";

const args = process.argv.slice(2);
const erlaubt = new Set(["--trocken", "--pruefen"]);
const unbekannt = args.filter((a) => !erlaubt.has(a));
if (unbekannt.length) { console.error("Unbekanntes Argument: " + unbekannt[0]); process.exit(2); }
const trocken = args.includes("--trocken"), pruefen = args.includes("--pruefen");

if (trocken) {
  try {
    const b = basisBestimmen(process.env, 0);
    if (b.modus !== "echtserver") throw new Error("E2E_BASIS_URL ist nicht gesetzt: Die Befüllung läuft nur gegen einen bestätigten Echtserver.");
    zugaengeLesen(process.env, ROLLEN);
    console.log(`Testbetrieb-Befüllung: ${b.basis}\n  Schritte: ${SCHRITTE.map((s) => s.titel).join("; ")}\n  Nicht gesetzt (bewusst): ${NICHT_GESETZT.map((n) => n[0]).join("; ")}`);
    console.log(`  Schreiben nur mit ${BEFUELLEN_VAR}=ja; Zugänge nur aus der Umgebung (Werte nie ausgegeben)\nTrockenlauf: Umgebung in Ordnung, nichts gesendet.`);
    process.exit(0);
  } catch (x) { console.error("Befüllung abgelehnt: " + x.message); process.exit(2); }
}

const r = await lauf({ env: process.env, modus: pruefen ? "pruefen" : "schreiben" });
for (const z of r.zeilen) console.log(z);
process.exit(r.code);
