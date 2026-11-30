#!/usr/bin/env node
/* ==========================================================================
   E2E-ECHTSERVER — Playwright-Teilsatz gegen den ausgelieferten Server (opt-in, nie Standard)

   Aufruf (Betreiber oder ausdrücklich beauftragter Agent, nach der Auslieferung):
     E2E_BASIS_URL=https://<app-domain> E2E_ECHTSERVER_BESTAETIGT=<app-domain> \
     CENTRIC_E2E_ZUGAENGE='{"mitarbeiter":"…","subplaner":"…","planer":"…","leitung":"…","betriebsrat":"…"}' \
       npm run e2e:echtserver            (Zugänge nur aus der Umgebung, nie in Dateien, Befehlszeilen-Argumenten oder Berichten)
     npm run e2e:echtserver -- --trocken (nur prüfen und den Plan zeigen; kein Netz, kein Browser)
     Optional CENTRIC_APP_ZUGANG=<64 Hexzeichen>: Zugangswert der Proxy-Zugangsbeschränkung der Live-QA (docs/CADDY-UND-XFF.md
       Abschnitt 8); Browser bekommt ihn als Cookie, Node-Aufrufe als Kopf x-centric-zugang, nur an genau diese Basis.

   Grenzen (bewusst):
     - Ohne E2E_ECHTSERVER_BESTAETIGT (genau der Hostname) startet nichts; ohne https oder mit IP/localhost ebenso nicht.
     - Der Standard `npm run e2e` bleibt lokal (127.0.0.1, Wegwerfserver) und verweigert diese Variablen.
     - Geprüft wird ein als synthetisch gekennzeichneter Testbetrieb (Name ZZ-E2E-…); die Vorabprüfung bricht ab, wenn ein Zugang
       (auch rolle~2 bis rolle~4) zu einem anderen Betrieb gehört. Geschrieben wird nur dort (eine Dienstart hin und zurück), nie in Bestandsdaten.
     - Kein Betreibercode, keine Anlage und keine Löschung über die Ablage; der Betreiber legt den Testbetrieb in der
       Betreiberkonsole an und räumt ihn dort wieder ab (Betreiber-Checkliste im Abschnitt „Vollauslieferung“ von BETREIBERAUFGABEN.md, sobald gemergt).
     - Ausgaben nennen nie Zugangswerte. Rückgabe: 0 alles grün (oder --trocken in Ordnung) · 1 Prüfung rot · 2 Aufruf/Umgebung.
   ========================================================================== */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { basisBestimmen, zugaengeLesen, appZugangLesen, APP_ZUGANG_VAR, ECHT_SPECS, ECHT_VIEWPORTS } from "../e2e/echtserver.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ROLLEN = ["mitarbeiter", "subplaner", "planer", "leitung", "betriebsrat"];
const trocken = process.argv.slice(2).includes("--trocken");
const unbekannt = process.argv.slice(2).filter((a) => a !== "--trocken");
if (unbekannt.length) { console.error("Unbekanntes Argument: " + unbekannt[0]); process.exit(2); }

let b;
try {
  b = basisBestimmen(process.env, 0);
  if (b.modus !== "echtserver") throw new Error("E2E_BASIS_URL ist nicht gesetzt: Der Echtserver-Modus ist ausdrücklich opt-in.");
  zugaengeLesen(process.env, ROLLEN);
} catch (x) { console.error("Echtserver-Modus abgelehnt: " + x.message); process.exit(2); }

console.log(`E2E Echtserver-Modus: ${b.basis}\n  Specs: ${ECHT_SPECS.join(", ")}\n  Viewports: ${ECHT_VIEWPORTS.join(", ")}\n  Zugänge: Rollen ${ROLLEN.join(", ")} aus der Umgebung (Werte nie ausgegeben)`
  + `\n  Proxy-Zugang (${APP_ZUGANG_VAR}): ${appZugangLesen(process.env) ? "gesetzt (Cookie im Browser, Kopf bei Node-Aufrufen)" : "nicht gesetzt"}`);
if (trocken) { console.log("Trockenlauf: Umgebung in Ordnung, nichts gestartet."); process.exit(0); }

const cli = path.join(WURZEL, "node_modules", "@playwright", "test", "cli.js");
const k = spawn(process.execPath, [cli, "test", "--config", "playwright.echtserver.config.mjs"], { cwd: WURZEL, stdio: "inherit", env: process.env });
k.on("exit", (code) => process.exit(code === 0 ? 0 : 1));
