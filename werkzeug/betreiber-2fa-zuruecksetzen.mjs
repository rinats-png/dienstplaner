#!/usr/bin/env node
/* ==========================================================================
   BETREIBER-2FA ZURÜCKSETZEN (WP-32d) — Wiederherstellung ohne Netzweg

   Wann: Der Betreiber hat Authenticator und Wiederherstellungscodes verloren
   (oder eine begonnene Einrichtung abgebrochen, die unter Pflicht nicht
   überschrieben werden darf).

   Wer darf: nur, wer den Server selbst bedient (Zugriff auf den Datenordner),
   den Betreibercode kennt UND eine gültige, bestätigte Vier-Augen-Zweitfreigabe
   (§ 20 WR-4, `--fall <W-ID>` + Einmal-Token über Standardeingabe) einer
   explizit hinterlegten Vertrauensperson besitzt. Ohne WR-4-Zweitfreigabe
   bricht das Werkzeug immer fail-closed ab; es gibt keinen Mastercode, keinen
   E-Mail-only-Reset und keinen Weg über das Netz.

   Aufruf (der Server ist vorher zu stoppen — die Ablage gehört immer nur
   einem Prozess; läuft er noch, bricht das Werkzeug ab):

     docker compose -f deploy/compose.yml stop centric-dp-web
     printf '%s\n%s\n' 'BETREIBER-CODE' 'WR4-EINMAL-TOKEN' | \
       CENTRIC_DATEN=/pfad/zu/data \
       CENTRIC_ZUSTAND=/pfad/zu/zustand \
       node --env-file=/opt/apps/centric-dienstplanung/.env \
       werkzeug/betreiber-2fa-zuruecksetzen.mjs --ja --fall W-XXXXXXXXXXXXXXXX
     docker compose -f deploy/compose.yml start centric-dp-web

   (Code und WR-4-Token per Pipe/Standardeingabe geben, nicht als Argument —
   Argumente stehen in der Prozessliste. Ohne Pipe bricht das Werkzeug ab.)

   Wirkung: alle Sitzungen dieses Codes enden; der alte zweite Faktor samt
   Wiederherstellungscodes wird gelöscht; sofort beginnt eine NEUE Einrichtung,
   deren Geheimnis hier einmal erscheint. Danach in der App (oder per
   /api/anmelden, zweifaktorAktion "bestaetigen") mit dem ersten Code
   bestätigen — erst dann gilt der Code wieder. Neue Wiederherstellungscodes
   erscheinen bei der Bestätigung.

   Ausgang: 0 = zurückgesetzt, 1 = Fehler/abgelehnt (nichts verändert, außer
   wenn die Meldung etwas anderes sagt).
   ========================================================================== */

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const imp = (p) => import(pathToFileURL(path.join(WURZEL, p)).href);
const ab = (text) => { process.stderr.write(`FEHLER: ${text}\n`); process.exit(1); };

async function stdinLesen() {
  if (process.stdin.isTTY) return { code: "", token: "" };
  let roh = "";
  for await (const teil of process.stdin) roh += teil;
  const zeilen = roh.split(/\r?\n/);
  return {
    code: String(zeilen[0] || "").trim(),
    token: String(zeilen[1] || "").trim(),
  };
}

function argumentLesen(name) {
  const i = process.argv.indexOf(name);
  if (i >= 0 && i + 1 < process.argv.length) return String(process.argv[i + 1] || "").trim();
  const praefix = `${name}=`;
  const treffer = process.argv.find((a) => a.startsWith(praefix));
  return treffer ? treffer.slice(praefix.length).trim() : "";
}

async function main() {
  if (!process.argv.includes("--ja"))
    ab("Zur Sicherheit ist --ja nötig. Lies den Kopf dieser Datei (Wirkung: Sitzungen enden, alter Faktor wird gelöscht).");
  const daten = process.env.CENTRIC_DATEN;
  if (!daten) ab("CENTRIC_DATEN fehlt (Pfad des Datenordners).");
  if (!process.env.CENTRIC_PFEFFER) ab("CENTRIC_PFEFFER fehlt — ohne ihn lässt sich nichts neu einrichten.");
  const fallId = argumentLesen("--fall");
  const { code, token } = await stdinLesen();
  if (!code) ab("Den Betreibercode über die Standardeingabe (Zeile 1, Pipe) geben, nicht als Argument.");

  const { ablageBelegen } = await imp("server/lib/prozesssperre.mjs");
  const sperre = await ablageBelegen(daten, { puls: false, wartenMs: 0 });
  if (!sperre.ok) ab(`${sperre.grund} Den Server zuerst stoppen.`);
  try {
    const { getStore } = await imp("server/lib/ablage.mjs");
    const { betreiberZweifaktorZuruecksetzen } = await imp("server/lib/betreiber-zweifaktor.mjs");
    const store = getStore({ name: "centric", consistency: "strong" });
    /* Review W13 L-1: Pfeffer gegen die vorhandenen Faktor-Kapseln prüfen, bevor irgendetwas geschrieben wird. */
    const { pfefferGegenpruefen, NICHT_PRUEFBAR } = await imp("server/lib/pfeffer-pruefen.mjs");
    const pp = await pfefferGegenpruefen(store, process.env.CENTRIC_PFEFFER);
    if (!pp.ok) ab(pp.text);
    if (!pp.pruefbar) process.stderr.write(`${NICHT_PRUEFBAR}\n`);
    if (!fallId) ab("Gültige WR-4-Fallkennung (--fall W-…) fehlt. Nichts geändert.");
    if (!token) ab("WR-4-Zweitfreigabe-Token fehlt (Standardeingabe, Zeile 2). Nichts geändert.");
    const r = await betreiberZweifaktorZuruecksetzen({
      store,
      code,
      wiederherstellungFallId: fallId,
      wiederherstellungToken: token,
    });
    if (!r.ok) ab(`${String(r.grund || "Unbekannter Fehler").replace(/\.+$/, "")}. Nichts geändert.`);
    process.stdout.write([
      "Der zweite Faktor dieses Betreibercodes wurde zurückgesetzt.",
      `WR-4-Fall: ${r.fallId}`,
      `Sitzungen beendet: ${r.sitzungenBeendet}`,
      "",
      "Neues Geheimnis (erscheint nur hier, einmal):",
      `  ${r.geheimnis}`,
      `  ${r.otpauth}`,
      "",
      "In die Authenticator-App eintragen, dann den Server starten und mit dem ersten Code",
      "bestätigen (zweifaktorAktion: bestaetigen). Erst danach gilt der Code wieder.",
      "",
    ].join("\n"));
  } finally { await sperre.freigeben(); }
}
main().catch((e) => ab(String(e && e.message || e)));
