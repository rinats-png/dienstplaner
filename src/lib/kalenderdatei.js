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
import { toMin, dauer, addDays } from "../regelwerk.js";
import { zweiterAbschnittLage } from "../../server/lib/schutzpruefung.mjs";
import { n1, ohneUhrzeit } from "./format.js";

/** Sicheres UID-Segment nach RFC 5545 (verhindert Zeilen-/Eigenschaftsinjektion). */
const uidTeil = (s) => String(s == null ? "" : s).replace(/[^A-Za-z0-9_.:-]/g, "_").slice(0, 80);

/** TEXT-Wert nach RFC 5545 §3.3.11: Steuerzeichen zuerst entfernt, Rückstrich, Semikolon, Komma und Umbrüche maskiert. */
export const icsText = (s) => String(s == null ? "" : s)
  // eslint-disable-next-line no-control-regex -- übrige Steuerzeichen sind in TEXT nicht erlaubt (wie im Serverfeed)
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
  .replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,")
  .replace(/\r\n|\r|\n|\u0085|\u2028|\u2029/g, "\\n");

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

/** Letzter Sonntag eines Monats (UTC-Mitternacht in ms). */
const letzterSonntag = (y, mo) => { const t = new Date(Date.UTC(y, mo + 1, 0)); return t.getTime() - t.getUTCDay() * 86400000; };

/**
 * Ortszeit Europe/Berlin → UTC, unabhängig von der Zeitzone des Geräts.
 * W9-B1 (2026-12-03): Vorher wurde fenster() (Minuten seit 2000-01-01) auf den Tag selbst addiert — ein Frühdienst am
 * 02.12.2026 stand im Jahr 2053 — und die Ortszeit des Browsers galt als Berliner Zeit.
 * Sommerzeit (EU): vom letzten Sonntag im März bis zum letzten Sonntag im Oktober, jeweils 01:00 UTC. Eine Uhrzeit in der
 * übersprungenen Stunde zählt als Winterzeit (02:30 → 03:30 MESZ), die doppelte Stunde im Oktober als Winterzeit.
 * @param {string} datum JJJJ-MM-TT @param {number} min Minuten ab Mitternacht dieses Tages (auch ≥ 1440: Folgetag)
 * @returns {Date}
 */
export function berlinZeit(datum, min) {
  const [y, mo, d] = datum.split("-").map(Number);
  const wand = Date.UTC(y, mo - 1, d) + min * 60000;                 // Wanduhr Berlin, als wäre sie UTC
  const sommer = (utc) => { const j = new Date(utc).getUTCFullYear();
    return utc >= letzterSonntag(j, 2) + 3600000 && utc < letzterSonntag(j, 9) + 3600000; };
  const winter = wand - 3600000, sommerzeit = wand - 7200000;
  return new Date(sommer(winter) && sommer(sommerzeit) ? sommerzeit : winter);
}

/**
 * Die Dienste einer Person an den Tagen `tage` als Kalenderdatei (UTC-Zeiten, gefaltete Zeilen, CRLF).
 * @param {any} m Betrieb @param {any} p Person @param {string[]} tage JJJJ-MM-TT
 * @param {{stempel?: Date}} [o] DTSTAMP (Erstellzeit der Datei)
 */
export function kalenderDatei(m, p, tage, { stempel = new Date() } = {}) {
  const utc = (dt) => dt.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const personName = [p.vorname, p.nachname].filter(Boolean).join(" ");
  const betriebName = m.name || "";
  const z = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CENTRIC//DE", "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH", `X-WR-CALNAME:${icsText(personName ? `Dienstplan ${personName}` : "Dienstplan")}`,
    "X-PUBLISHED-TTL:PT6H", "REFRESH-INTERVAL;VALUE=DURATION:PT6H"];
  for (const d of tage) {
    const t = personTag(m, p, d);
    if (!t.dienstId) continue;
    const da = (m.dienstarten || []).find((x) => x.id === t.dienstId);
    if (!da) continue;
    /* Ohne Uhrzeit: Ganztagstermin wie im Serverfeed, nie erfundene Zeiten. */
    if (ohneUhrzeit(da)) {
      z.push("BEGIN:VEVENT", `UID:${uidTeil(p.id)}-${d}@centric`, `DTSTAMP:${utc(stempel)}`,
        `DTSTART;VALUE=DATE:${d.replace(/-/g, "")}`, `DTEND;VALUE=DATE:${addDays(d, 1).replace(/-/g, "")}`,
        `SUMMARY:${icsText(`${da.name} (ohne Uhrzeit)`)}`, ...(da.ort ? [`LOCATION:${icsText(da.ort)}`] : []),
        `DESCRIPTION:${icsText([betriebName, "ohne Uhrzeit"].filter(Boolean).join(" · "))}`, "END:VEVENT");
      continue;
    }
    /* Wie der Serverfeed: Ende ≤ Beginn heißt Ende am Folgetag; „24:00“ ist Mitternacht des Folgetags. */
    const ms = toMin(da.start); let me = toMin(da.ende);
    if (me <= ms) me += 1440;
    const um = (min) => utc(berlinZeit(d, min));
    const termin = (uid, von, bis) => z.push("BEGIN:VEVENT", `UID:${uidTeil(uid)}@centric`, `DTSTAMP:${utc(stempel)}`,
      `DTSTART:${um(von)}`, `DTEND:${um(bis)}`, `SUMMARY:${icsText(da.name)}`,
      ...(da.ort ? [`LOCATION:${icsText(da.ort)}`] : []),
      `DESCRIPTION:${icsText([betriebName, `${n1(dauer(da))} h`].filter(Boolean).join(" · "))}`, "END:VEVENT");
    termin(`${p.id}-${d}`, ms, me);
    /* Geteilter Dienst: der zweite Abschnitt als eigener Termin mit eigener Kennung; die des ersten bleibt. */
    const zweiter = zweiterAbschnittLage(da);
    if (zweiter) termin(`${p.id}-${d}-2`, zweiter.von, zweiter.bis);
  }
  z.push("END:VCALENDAR");
  return z.map(icsZeile).join("\r\n") + "\r\n";
}
