/* ==========================================================================
   KALENDERDATEI (ICS) ZUM HERUNTERLADEN — eine Fassung für beide Wege

   W5 (Exportwege, 2026-12-03): Es gab zwei Kalenderdateien in der Oberfläche.
   „Meine Schichten → Kalender“ (kalenderAbo) war seit dem W5-Befund maskiert;
   „Kalender abonnieren“ am Telefon (exportICS) schrieb Dienstname und Ort
   ungeschützt, „LOCATION:undefined“ ohne Ort, keinen DTSTAMP (RFC 5545
   §3.6.1: Pflicht in jedem VEVENT), aus „24:00“ wurde 23:59 und lange Zeilen
   wurden nicht gefaltet. Beide bauen jetzt hier, mit denselben Regeln wie der
   Serverfeed (server/funktionen/kalender.mjs: esc, zeile).
   ========================================================================== */
import { personTag } from "./fachlogik.js";
import { fenster, dauer, pISO } from "../regelwerk.js";
import { n1 } from "./format.js";

/** TEXT-Wert nach RFC 5545 §3.3.11: Rückstrich, Semikolon, Komma und Umbruch maskiert. */
export const icsText = (s) => String(s == null ? "" : s)
  .replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n|\r|\n/g, "\\n");

const kodierer = new TextEncoder();
const oktette = (s) => kodierer.encode(s).length;

/** Zeile nach RFC 5545 §3.1 falten: höchstens 75 Oktette je Zeile, Fortsetzung mit einem Leerzeichen, nie in einem Zeichen. */
export function icsZeile(s) {
  if (oktette(s) <= 75) return s;
  const teile = [];
  let aktuell = "", grenze = 75;
  for (const z of s) {
    if (oktette(aktuell + z) > grenze) { teile.push(aktuell); aktuell = ""; grenze = 74; }
    aktuell += z;
  }
  teile.push(aktuell);
  return teile.join("\r\n ");
}

/**
 * Die Dienste einer Person an den Tagen `tage` als Kalenderdatei (UTC-Zeiten, gefaltete Zeilen, CRLF).
 * @param {any} m Betrieb @param {any} p Person @param {string[]} tage JJJJ-MM-TT
 * @param {{stempel?: Date}} [o] DTSTAMP (Erstellzeit der Datei)
 */
export function kalenderDatei(m, p, tage, { stempel = new Date() } = {}) {
  const utc = (dt) => dt.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const z = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CENTRIC//DE", "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH", `X-WR-CALNAME:${icsText(`Dienstplan ${p.vorname} ${p.nachname}`)}`,
    "X-PUBLISHED-TTL:PT6H", "REFRESH-INTERVAL;VALUE=DURATION:PT6H"];
  for (const d of tage) {
    const t = personTag(m, p, d);
    if (!t.dienstId) continue;
    const da = (m.dienstarten || []).find((x) => x.id === t.dienstId);
    if (!da) continue;
    const [ms, me] = fenster(d, da);
    const um = (min) => utc(new Date(pISO(d).getTime() + min * 60000));
    z.push("BEGIN:VEVENT", `UID:${p.id}-${d}@centric`, `DTSTAMP:${utc(stempel)}`,
      `DTSTART:${um(ms)}`, `DTEND:${um(me)}`, `SUMMARY:${icsText(da.name)}`,
      ...(da.ort ? [`LOCATION:${icsText(da.ort)}`] : []),
      `DESCRIPTION:${icsText(`${m.name} · ${n1(dauer(da))} h`)}`, "END:VEVENT");
  }
  z.push("END:VCALENDAR");
  return z.map(icsZeile).join("\r\n") + "\r\n";
}
