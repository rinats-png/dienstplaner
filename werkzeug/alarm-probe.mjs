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

/** Nur Host[:Port] eines https-Ziels; sonst null. */
export function zielHost(wert) {
  let u;
  try { u = new URL(String(wert || "").trim()); } catch { return null; }
  return u.protocol === "https:" && u.host ? u.host : null;
}

function istGesperrteIpv4(a, b, c, d) {
  if ([a, b, c, d].some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return true;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  return a >= 224;
}

function istPrivatesAlarmZiel(roh) {
  const text = String(roh || "").trim();
  const rawHost = /^https:\/\/(?:[^/?#@]*@)?([^/?#:]+)(?::\d*)?(?:[/?#]|$)/i.exec(text)?.[1]?.toLowerCase() || "";
  if (/^(?:0x[0-9a-f]+|\d+|0[0-7]+\.[0-9.]+|\d+\.\d+)$/.test(rawHost)) return true;
  let u;
  try { u = new URL(text); } catch { return true; }
  const host = String(u.hostname || "").replace(/^\[|\]$/g, "").toLowerCase().replace(/\.+$/, "");
  if (!host || host.includes("%")) return true;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) return istGesperrteIpv4(Number(v4[1]), Number(v4[2]), Number(v4[3]), Number(v4[4]));
  if (host.includes(":")) {
    if (
      host === "::"
      || host === "::1"
      || /^fe[89ab][0-9a-f]?:/i.test(host)
      || host.startsWith("fc")
      || host.startsWith("fd")
      || host.startsWith("ff")
      || host.startsWith("64:ff9b:")
      || /^::[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(host)
      || /^::\d/.test(host)
    ) return true;
    const v4Map = /^::ffff:(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (v4Map) return istGesperrteIpv4(Number(v4Map[1]), Number(v4Map[2]), Number(v4Map[3]), Number(v4Map[4]));
    if (host.startsWith("::ffff:")) return true;
  }
  return false;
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
  const host = zielHost(roh);
  if (!host) { ausgabe("Probealarm: CENTRIC_ALARM_WEBHOOK ist kein https-Ziel — nichts gesendet."); return 2; }
  if (istPrivatesAlarmZiel(roh)) { ausgabe("Probealarm: CENTRIC_ALARM_WEBHOOK zeigt auf ein lokales oder privates Ziel — nichts gesendet."); return 2; }

  const nachricht = probeNachricht(jetzt);
  ausgabe(`${senden ? "Senden" : "Trockenlauf"}: Ziel-Host ${host}`);
  ausgabe(`Nutzlast: ${JSON.stringify(nachricht)}`);
  if (!senden) { ausgabe("Trockenlauf: nichts gesendet (zum Senden --senden, nur nach Absprache mit dem Betreiber)."); return 0; }

  try {
    const r = await holen(roh, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify(nachricht), redirect: "error", signal: AbortSignal.timeout(10000) });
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
