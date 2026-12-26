#!/usr/bin/env node
/* ==========================================================================
   PROBEALARM (W74, B8) — prüft den externen Alarmkanal ohne künstliche Störung

   Aufruf im Container (liest CENTRIC_ALARM_WEBHOOK aus der Umgebung des Dienstes):
     node /app/werkzeug/alarm-probe.mjs            Trockenlauf: zeigt Ziel-Host und Nutzlast, sendet NICHTS
     node /app/werkzeug/alarm-probe.mjs --senden   sendet genau eine gekennzeichnete Probenachricht

   Regeln (Koordinator W74):
     - Vorgabe sendet nichts. Echtes Senden nur mit ausdrücklichem `--senden`, nur nach Absprache mit dem Betreiber.
     - Die Nachricht trägt „PROBEALARM“ und täuscht keine Störung vor (art „probe“, stufe „ok“, betroffen leer).
     - Ausgegeben wird nur der Ziel-Host — nie die URL, ihr Pfad, ihre Abfrage oder Zugangsdaten, auch nicht in
       Fehlermeldungen (dort nur der Fehlername).
     - Kein Kanal oder kein https-Ziel: Abbruch mit Code 2, nichts gesendet.
   Rückgabe: 0 Trockenlauf bzw. Kanal antwortete mit Erfolg; 1 Kanal antwortete ohne Erfolg oder war nicht erreichbar;
   2 Aufruf- oder Einstellungsfehler.
   ========================================================================== */

import { alarmWebhookUrlPruefen } from "../server/lib/gesund.mjs";

/** Nur Host[:Port] eines https-Ziels; sonst null. */
export function zielHost(wert) {
  let u;
  try { u = new URL(String(wert || "").trim()); } catch { return null; }
  return u.protocol === "https:" && u.host ? u.host : null;
}

/** Die Probenachricht: Form wie der echte Alarm (server/lib/gesund.mjs), klar als Probe gekennzeichnet. */
export function probeNachricht(jetzt = Date.now()) {
  return { dienst: "CENTRIC", art: "probe", stufe: "ok", betroffen: [], zeit: new Date(jetzt).toISOString(),
    text: "PROBEALARM – kein Störfall. Test des Alarmkanals durch den Betrieb." };
}

/**
 * @param {{ argv: string[], env: Record<string, string|undefined>, holen?: typeof fetch,
 *           ausgabe?: (z: string) => void, jetzt?: number }} o
 * @returns {Promise<number>} Rückgabecode
 */
export async function probeLauf({ argv, env, holen = fetch, ausgabe = (z) => console.log(z), jetzt = Date.now() }) {
  const unbekannt = argv.filter((a) => a !== "--senden");
  if (unbekannt.length || argv.length > 1) {
    ausgabe("Aufruf: alarm-probe.mjs [--senden] — unbekanntes Argument, nichts gesendet.");
    return 2;
  }
  const senden = argv.includes("--senden");
  const roh = String(env.CENTRIC_ALARM_WEBHOOK || "").trim();
  if (!roh) { ausgabe("Probealarm: kein Alarmkanal eingerichtet (CENTRIC_ALARM_WEBHOOK leer) — nichts gesendet."); return 2; }
  const pruef = alarmWebhookUrlPruefen(roh);
  if (!pruef.ok) {
    if (pruef.grund === "URL_LEER") {
      ausgabe("Probealarm: kein Alarmkanal eingerichtet (CENTRIC_ALARM_WEBHOOK leer) — nichts gesendet.");
    } else if (pruef.grund === "NUR_HTTPS" || pruef.grund === "URL_UNGUELTIG") {
      ausgabe("Probealarm: CENTRIC_ALARM_WEBHOOK ist kein https-Ziel — nichts gesendet.");
    } else if (pruef.grund === "ZUGANGSDATEN_IN_URL") {
      ausgabe("Probealarm: CENTRIC_ALARM_WEBHOOK darf keine Zugangsdaten enthalten — nichts gesendet.");
    } else if (pruef.grund === "QUERY_ODER_HASH_VERBOTEN") {
      ausgabe("Probealarm: CENTRIC_ALARM_WEBHOOK darf keine Abfrage oder keinen Hash enthalten — nichts gesendet.");
    } else {
      ausgabe("Probealarm: CENTRIC_ALARM_WEBHOOK zeigt auf ein lokales oder privates Ziel — nichts gesendet.");
    }
    return 2;
  }
  if (/^https:\/\/[^/?#]*@/i.test(roh)) {
    ausgabe("Probealarm: CENTRIC_ALARM_WEBHOOK darf keine Zugangsdaten enthalten — nichts gesendet.");
    return 2;
  }
  if (roh.includes("?") || roh.includes("#")) {
    ausgabe("Probealarm: CENTRIC_ALARM_WEBHOOK darf keine Abfrage oder keinen Hash enthalten — nichts gesendet.");
    return 2;
  }
  const host = zielHost(pruef.url);
  if (!host) { ausgabe("Probealarm: CENTRIC_ALARM_WEBHOOK ist kein https-Ziel — nichts gesendet."); return 2; }

  const nachricht = probeNachricht(jetzt);
  ausgabe(`${senden ? "Senden" : "Trockenlauf"}: Ziel-Host ${host}`);
  ausgabe(`Nutzlast: ${JSON.stringify(nachricht)}`);
  if (!senden) { ausgabe("Trockenlauf: nichts gesendet (zum Senden --senden, nur nach Absprache mit dem Betreiber)."); return 0; }

  try {
    const r = await holen(pruef.url, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify(nachricht), redirect: "error", signal: AbortSignal.timeout(10000) });
    try { await r.body?.cancel?.(); } catch { /* Antwortkörper-Abbruch ist Best-Effort */ }
    ausgabe(`Probealarm gesendet: ${host} antwortete ${r.status}${r.ok ? "" : " (ohne Erfolg)"}.`);
    return r.ok ? 0 : 1;
  } catch (e) {
    ausgabe(`Probealarm: ${host} nicht erreichbar (${(e && /** @type {any} */ (e).name) || "Fehler"}).`);
    return 1;
  }
}

const alsProgramm = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (alsProgramm) {
  probeLauf({ argv: process.argv.slice(2), env: process.env }).then((code) => { process.exitCode = code; },
    (e) => { console.error(`Probealarm abgebrochen (${(e && e.name) || "Fehler"}).`); process.exitCode = 2; });
}
