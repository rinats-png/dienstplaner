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
const datumOk = (s) => {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const startZeitOk = (s) => typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const endZeitOk = (s) => startZeitOk(s) || s === "24:00";

/** Deterministische RFC-5545-SEQUENCE (>= 0) aus veröffentlichter Monatsversion und Änderungsverlauf für Person und Tag. */
export function terminSequenz(m, personId, tag) {
  if (!m || typeof m !== "object" || typeof tag !== "string") return 0;
  const pid = String(personId);
  const ym = tag.slice(0, 7);
  const v = m.veroeffentlichung && typeof m.veroeffentlichung === "object" ? m.veroeffentlichung[ym] : null;
  const basis = v && Number.isInteger(v.version) && v.version > 1 ? v.version - 1 : 0;
  const aend = Array.isArray(m.aenderungen)
    ? m.aenderungen.filter((x) => x && typeof x === "object"
      && (x.datum === tag || x.tag === tag)
      && (String(x.personId ?? "") === pid || String(x.person ?? "") === pid
        || String(x.vonPersonId ?? "") === pid || String(x.nachPersonId ?? "") === pid)).length
    : 0;
  return Math.min(2147483647, basis + aend);
}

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
 * @param {{stempel?: Date, storniert?: Array<{datum: string, dienstId?: string, start?: string, ende?: string, titel?: string, ort?: string, ganztags?: boolean, sequence?: number}>}} [o]
 */
export function kalenderDatei(m, p, tage, { stempel = new Date(), storniert = [] } = {}) {
  const utc = (dt) => dt.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const personName = [p.vorname, p.nachname].filter(Boolean).join(" ");
  const betriebName = m.name || "";
  const z = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CENTRIC//DE", "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH", `X-WR-CALNAME:${icsText(personName ? `Dienstplan ${personName}` : "Dienstplan")}`,
    "X-PUBLISHED-TTL:PT6H", "REFRESH-INTERVAL;VALUE=DURATION:PT6H"];
  const aktiveTage = new Set();
  for (const d of tage) {
    const t = personTag(m, p, d);
    if (!t.dienstId) continue;
    const da = (m.dienstarten || []).find((x) => x.id === t.dienstId);
    if (!da) continue;
    aktiveTage.add(d);
    const seq = terminSequenz(m, p.id, d);
    /* Ohne Uhrzeit: Ganztagstermin wie im Serverfeed, nie erfundene Zeiten. */
    if (ohneUhrzeit(da)) {
      z.push("BEGIN:VEVENT", `UID:${uidTeil(p.id)}-${d}@centric`, `DTSTAMP:${utc(stempel)}`,
        `DTSTART;VALUE=DATE:${d.replace(/-/g, "")}`, `DTEND;VALUE=DATE:${addDays(d, 1).replace(/-/g, "")}`,
        `SUMMARY:${icsText(`${da.name} (ohne Uhrzeit)`)}`, ...(da.ort ? [`LOCATION:${icsText(da.ort)}`] : []),
        `DESCRIPTION:${icsText([betriebName, "ohne Uhrzeit"].filter(Boolean).join(" · "))}`,
        `SEQUENCE:${seq}`, "STATUS:CONFIRMED", "TRANSP:OPAQUE", "END:VEVENT");
      continue;
    }
    /* Wie der Serverfeed: Ende ≤ Beginn heißt Ende am Folgetag; „24:00“ ist Mitternacht des Folgetags. */
    const ms = toMin(da.start); let me = toMin(da.ende);
    if (me <= ms) me += 1440;
    const um = (min) => utc(berlinZeit(d, min));
    const termin = (uid, von, bis) => z.push("BEGIN:VEVENT", `UID:${uidTeil(uid)}@centric`, `DTSTAMP:${utc(stempel)}`,
      `DTSTART:${um(von)}`, `DTEND:${um(bis)}`, `SUMMARY:${icsText(da.name)}`,
      ...(da.ort ? [`LOCATION:${icsText(da.ort)}`] : []),
      `DESCRIPTION:${icsText([betriebName, `${n1(dauer(da))} h`].filter(Boolean).join(" · "))}`,
      `SEQUENCE:${seq}`, "STATUS:CONFIRMED", "TRANSP:OPAQUE", "END:VEVENT");
    termin(`${p.id}-${d}`, ms, me);
    /* Geteilter Dienst: der zweite Abschnitt als eigener Termin mit eigener Kennung; die des ersten bleibt. */
    const zweiter = zweiterAbschnittLage(da);
    if (zweiter) termin(`${p.id}-${d}-2`, zweiter.von, zweiter.bis);
  }
  for (const s of Array.isArray(storniert) ? storniert : []) {
    if (!s || typeof s !== "object" || !datumOk(s.datum)) continue;
    if (aktiveTage.has(s.datum)) continue;
    const da = s.dienstId ? (m.dienstarten || []).find((x) => x.id === s.dienstId) : null;
    const seq = Number.isInteger(s.sequence) && s.sequence >= 1
      ? Math.min(2147483647, s.sequence)
      : Math.max(1, terminSequenz(m, p.id, s.datum));
    const titel = s.titel || (da && da.name) || "Dienst storniert";
    const ort = s.ort || (da && da.ort) || "";
    const start = s.start || (da && da.start) || "";
    const ende = s.ende || (da && da.ende) || "";
    if (s.ganztags === true || !startZeitOk(start) || !endZeitOk(ende)) {
      z.push("BEGIN:VEVENT", `UID:${uidTeil(p.id)}-${s.datum}@centric`, `DTSTAMP:${utc(stempel)}`,
        `DTSTART;VALUE=DATE:${s.datum.replace(/-/g, "")}`, `DTEND;VALUE=DATE:${addDays(s.datum, 1).replace(/-/g, "")}`,
        `SUMMARY:${icsText(titel)}`, ...(ort ? [`LOCATION:${icsText(ort)}`] : []),
        `SEQUENCE:${seq}`, "STATUS:CANCELLED", "TRANSP:TRANSPARENT", "END:VEVENT");
    } else {
      const ms = toMin(start); let me = toMin(ende);
      if (me <= ms) me += 1440;
      const um = (min) => utc(berlinZeit(s.datum, min));
      z.push("BEGIN:VEVENT", `UID:${uidTeil(p.id)}-${s.datum}@centric`, `DTSTAMP:${utc(stempel)}`,
        `DTSTART:${um(ms)}`, `DTEND:${um(me)}`, `SUMMARY:${icsText(titel)}`,
        ...(ort ? [`LOCATION:${icsText(ort)}`] : []),
        `SEQUENCE:${seq}`, "STATUS:CANCELLED", "TRANSP:TRANSPARENT", "END:VEVENT");
    }
  }
  z.push("END:VCALENDAR");
  return z.map(icsZeile).join("\r\n") + "\r\n";
}
