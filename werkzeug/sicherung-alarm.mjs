#!/usr/bin/env node
/* ==========================================================================
   SICHERUNGSALARM (Betreiberentscheidung 8, 15.12.2026)

   Benachrichtigt den Betreiber zeitnah, wenn eine Sicherung nicht in Ordnung ist. Zwei unabhängige Wege, plus
   Selbstüberwachung:

     SERVER (cron auf dem VPS, werkzeug/sicherung-alarm/server-lauf.sh)
       liest die Statusdateien unter ~/sicherung (nur lesend), bewertet sie, entprellt und meldet per E-Mail über den
       vorhandenen Versandweg des Produkts (server/lib/post-smtp.mjs, dieselben Zugangsdaten wie die Anwendung; nichts
       wird kopiert oder neu angebunden). Schreibt einen Lagebericht (ohne Geheimnisse, ohne Adressen).
     LENOVO (systemd-Nutzerzeitgeber, werkzeug/sicherung-alarm/lenovo-lauf.sh)
       holt den Lagebericht über den bestehenden, lesenden Abholweg, prüft die eigene Abholung und meldet lokal
       (Windows-Benachrichtigung und Meldungsdatei). Bleibt der Lagebericht aus oder ist der Mailweg gestört, meldet
       der Lenovo das (Toter-Mann-Prinzip, „Alarmweg selbst gestört“).

   Grundsätze: Meldungen sind feste Texte zu festen Kennungen (`id`). Nie Geheimnisse, Sicherungsinhalte, Pfade,
   Adressen, Namen oder Fehlertexte; aus Statusdateien wird nur übernommen, was in einer festen Auswahl liegt (Zahlen,
   Zeiten, Schrittnamen). Ein Fehler beim Versand verliert keine Meldung: sie bleibt „ungemeldet“ und geht beim nächsten
   Lauf erneut hinaus. Wiederholungen: neue Störung sofort (Warnungen nach zwei Beobachtungen), Erinnerung alle 24 h,
   Entwarnung einmal, Flattern höchstens einmal je Stunde und Kennung; der Tageslagebericht nennt auch bereits
   gemeldete, fortbestehende Störungen.

   Aufrufe (Einzelheiten: docs/BETRIEB-SICHERUNGSALARM.md):
     node sicherung-alarm.mjs server  --status-verz D --zustand-verz D [--an ADRESSE --senden] [--probe]
                                       [--schluessel-modul PFAD] [--schluessel-pflicht]
     node sicherung-alarm.mjs lenovo  --abholung-status F --lagebericht F --zustand-verz D
                                       [--abruf ok|fehler|keiner] [--timer aktiv|aus|unbekannt] [--erwartet]
                                       [--fenster auto|aus] [--probe]
     node sicherung-alarm.mjs tagesbericht --zustand-verz D
   Ohne --senden (Server) bzw. mit --fenster aus (Lenovo) wird nichts nach außen gemeldet (Trockenlauf); Zustand und
   Lagebericht werden trotzdem geschrieben, damit die Auswertung prüfbar ist.
   Rückgabe: 0 Lauf vollständig (auch bei offenen Störungen), 2 Aufruf-/Einstellungsfehler, 3 Meldung nicht zustellbar
   (alle Kanäle ausgefallen), 4 Zustand/Lagebericht nicht schreibbar.
   ========================================================================== */

import { readFile, writeFile, rename, mkdir, open, appendFile, stat, unlink, access } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/* ------------------------------------------------------------ Grenzen */

export const VERSION = 1;
export const GRENZEN = Object.freeze({
  sicherungMaxH: 30,          // tägliche Serversicherung 02:30 UTC, eine Stunde Luft
  widerrufbuchMaxMin: 150,    // stündlich :17; wie die Abholung (150 min)
  probeMaxTage: 35,           // monatlich (3. bzw. 5.)
  abholungMaxMin: 360,        // Lenovo: stündlich; Schlaf und Neustart dürfen nicht sofort alarmieren
  lageberichtMaxMin: 45,      // Server-Lauf alle 15 min: drei ausgefallene Läufe
  erinnerungS: 86400,         // Sekunden
  mindestabstandS: 3600,      // Sekunden; dieselbe Kennung: Flattern höchstens einmal je Stunde
  entwarnungLaeufe: 2,
  kanalFehlerSchwelle: 3,
  mailsProTag: 24,
  mailReserve: 4,             // davon nur für neue oder verschärfte kritische Meldungen
  kanalBackoffS: 3600,        // Mailweg mit Fehlern in Folge: höchstens stündlich neu versuchen
  lageberichtMaxOffen: 60,    // Obergrenze der Einträge im Lagebericht (Rest als Zahl)
  tagesberichtStundeUtc: 6,
  mailErfolgMaxH: 26,
  zukunftToleranzMin: 10,
});

const MIN = 60000;
const H = 3600000;
const TAG = 86400000;
const RANG = { hinweis: 0, warnung: 1, kritisch: 2 };
const STUFEN = Object.keys(RANG);
export const ID_MUSTER = /^[a-z0-9][a-z0-9:_./-]{0,119}$/;
const ADRESSE_MUSTER = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/;
export const MAX_EMPFAENGER = 5;
const empfaengerHash = (adr) => "r" + createHash("sha256").update(adr.toLowerCase()).digest("hex").slice(0, 12);

/**
 * Zerlegt und prüft 1 bis MAX_EMPFAENGER kommagetrennte Empfängeradressen (fail-closed, dedupliziert ohne
 * Groß-/Kleinschreibung, Reihenfolge bleibt erhalten: primär zuerst).
 * @param {string|string[]} roh
 * @returns {string[]|null}
 */
export function empfaengerListe(roh) {
  let teile;
  if (typeof roh === "string") {
    if (/[\r\n\0]/.test(roh)) return null;
    teile = roh.split(",").map((t) => t.trim());
  } else if (Array.isArray(roh)) {
    teile = [];
    for (const x of roh) {
      if (typeof x !== "string" || /[\r\n\0]/.test(x)) return null;
      teile.push(x.trim());
    }
  } else {
    return null;
  }
  if (!teile.length || teile.length > MAX_EMPFAENGER) return null;
  const gesehen = new Set();
  const aus = [];
  for (const a of teile) {
    if (!a || a.length > 254 || !ADRESSE_MUSTER.test(a)) return null;
    const k = a.toLowerCase();
    if (gesehen.has(k)) continue;
    gesehen.add(k);
    aus.push(a);
  }
  return aus.length && aus.length <= MAX_EMPFAENGER ? aus : null;
}

/* ------------------------------------------------------------ Hilfen */

const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const isoOderNull = (ms) => (Number.isFinite(ms) && ms > 0 ? iso(ms) : null);
const istObjekt = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const zahl = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const hex64 = (x) => typeof x === "string" && /^[0-9a-f]{64}$/.test(x);

/** Nur ein Schrittname aus fester Zeichenmenge; alles andere heißt „unbekannt“ (nie Fremdtext in einer Meldung). */
export const schritt = (x) => (typeof x === "string" && /^[a-z0-9_-]{1,40}$/.test(x) ? x : "unbekannt");

/** Eine Zeitangabe der Form 2026-12-15T02:30:01Z (nichts anderes), sonst null. */
export function zeitMs(x) {
  if (typeof x !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(x)) return null;
  const t = Date.parse(x);
  return Number.isFinite(t) ? t : null;
}

/** Text für eine Anzeige, die von außen kam (Lagebericht): feste Zeichenmenge, begrenzt. */
export function anzeigeText(x, max = 240) {
  const s = String(x ?? "").normalize("NFC").replace(/[^\p{L}\p{N} .,:;()/%+_'-]/gu, " ").replace(/\s+/g, " ").trim();
  return s.slice(0, max);
}

const befund = (id, stufe, text, mehr = {}) => ({ id, stufe, text, ...mehr });

/** Betriebsverweis ohne Klartext: kurzer Hash aus Raum und Betrieb (die Kennung selbst steht nie in einer Meldung). */
export const betriebRef = (raum, mandantId) =>
  "b" + createHash("sha256").update(`${raum}\u0000${mandantId}`).digest("hex").slice(0, 8);

/* ------------------------------------------------------------ Statusdateien lesen */

const STATUS_MAX_BYTES = 64 * 1024;

/**
 * Liest eine JSON-Statusdatei. Nie ein Wurf: „fehlt“, „unlesbar“ (kein JSON, kein Objekt, zu groß) oder „ok“.
 * @returns {Promise<{zustand: "ok"|"fehlt"|"unlesbar", daten?: any}>}
 */
export async function statusLesen(datei) {
  let roh;
  try {
    const st = await stat(datei);
    if (!st.isFile()) return { zustand: "unlesbar" };
    if (st.size > STATUS_MAX_BYTES) return { zustand: "unlesbar" };
    roh = await readFile(datei, "utf8");
  } catch (e) {
    return { zustand: e && /** @type {any} */ (e).code === "ENOENT" ? "fehlt" : "unlesbar" };
  }
  try {
    const daten = JSON.parse(roh);
    return istObjekt(daten) ? { zustand: "ok", daten } : { zustand: "unlesbar" };
  } catch { return { zustand: "unlesbar" }; }
}

export const SERVER_DATEIEN = Object.freeze({
  sicherung: "status.json",
  letzte: "letzte-erfolgreiche.json",
  widerrufbuch: "widerrufbuch-status.json",
  probe: "probe-status.json",
  widerrufbuchProbe: "widerrufbuch-probe-status.json",
});

/** Alle Statusdateien des Servers lesen. */
export async function serverStatusLesen(verz) {
  /** @type {any} */
  const aus = {};
  for (const [k, name] of Object.entries(SERVER_DATEIEN)) aus[k] = await statusLesen(path.join(verz, name));
  return aus;
}

/* ------------------------------------------------------------ Bewertung: Server */

/**
 * Eine Statusdatei auf die gemeinsamen Fälle prüfen. Liefert Befunde und den Zeitpunkt des letzten Erfolgs (oder null).
 * @param {string} k Kennungsanfang
 * @param {string} was Bezeichnung für den Text
 */
function gemeinsam(k, was, st, jetzt, g, { erfolgOk = ["ok"], erlaubt = ["ok", "fehler"] } = {}) {
  /** @type {any[]} */ const b = [];
  if (st.zustand === "fehlt") { b.push(befund(`${k}:status-fehlt`, "kritisch", `Die Statusdatei ${was} fehlt.`)); return { b, d: null }; }
  if (st.zustand !== "ok") { b.push(befund(`${k}:status-unlesbar`, "kritisch", `Die Statusdatei ${was} ist nicht lesbar.`)); return { b, d: null }; }
  const d = st.daten;
  const t = zeitMs(d.zeit);
  if (t === null || t > jetzt + g.zukunftToleranzMin * MIN) {
    b.push(befund(`${k}:status-zeit`, "kritisch", `Die Statusdatei ${was} trägt keine gültige oder eine zukünftige Zeit.`, { bestaetigung: 2 })); // Uhrabweichung: kein Sofortalarm
    return { b, d: null };
  }
  if (!erlaubt.includes(d.ergebnis)) {
    b.push(befund(`${k}:status-unbekannt`, "warnung", `Die Statusdatei ${was} meldet ein unbekanntes Ergebnis.`));
  }
  return { b, d, t, erfolg: erfolgOk.includes(d.ergebnis) };
}

const alterText = (ms) => (ms >= 2 * TAG ? `${Math.floor(ms / TAG)} Tage` : ms >= 2 * H ? `${Math.floor(ms / H)} Stunden` : `${Math.floor(ms / MIN)} Minuten`);

/**
 * Bewertet die Statusdateien der Server-Sicherung. Rein; ohne Dateizugriff.
 * @param {{sicherung:any, letzte:any, widerrufbuch:any, probe:any, widerrufbuchProbe:any}} s Ergebnisse von statusLesen
 */
export function serverBefunde(s, jetzt, g = GRENZEN) {
  /** @type {any[]} */ const aus = [];

  /* --- Serversicherung (täglich) --- */
  {
    const r = gemeinsam("sicherung", "der Serversicherung (status.json)", s.sicherung, jetzt, g, { erfolgOk: ["ok", "warnung"], erlaubt: ["ok", "warnung", "fehler"] });
    aus.push(...r.b);
    const l = s.letzte && s.letzte.zustand === "ok" ? zeitMs(s.letzte.daten.zeit) : null;
    let letzterErfolg = null;
    if (r.d) {
      const sch = schritt(r.d.schritt);
      if (r.d.ergebnis === "fehler") aus.push(befund("sicherung:fehlgeschlagen", "kritisch", `Die Serversicherung ist fehlgeschlagen (Schritt: ${sch}).`, { beleg: r.d.zeit }));
      if (r.d.ergebnis === "warnung") aus.push(befund("sicherung:warnung", "warnung", `Die Serversicherung endete mit Warnung (Schritt: ${sch}).`, { beleg: r.d.zeit }));
      if (r.erfolg) letzterErfolg = r.t;
      if (r.d.ergebnis === "ok") {
        const dat = zahl(r.d.dateien), byt = zahl(r.d.bytes);
        if (dat === null || byt === null || dat < 1 || byt < 1 || !hex64(r.d.snapshot_id)) {
          aus.push(befund("sicherung:integritaet", "kritisch", "Die Serversicherung meldet Erfolg, aber ohne Dateien, Größe oder Sicherungskennung."));
        }
      }
    }
    if (l !== null) letzterErfolg = Math.max(letzterErfolg ?? 0, l);
    if (r.d || l !== null) {
      if (letzterErfolg === null) aus.push(befund("sicherung:ueberfaellig", "kritisch", "Von der Serversicherung ist kein erfolgreicher Lauf bekannt."));
      else if (jetzt - letzterErfolg > g.sicherungMaxH * H) {
        aus.push(befund("sicherung:ueberfaellig", "kritisch", `Die letzte erfolgreiche Serversicherung ist ${alterText(jetzt - letzterErfolg)} alt (Grenze ${g.sicherungMaxH} Stunden).`));
      }
    }
    if (s.letzte && s.letzte.zustand === "unlesbar") aus.push(befund("sicherung:letzte-unlesbar", "warnung", "Die Datei der letzten erfolgreichen Sicherung ist nicht lesbar."));
  }

  /* --- Widerrufbuch-Sicherung (stündlich) --- */
  {
    const r = gemeinsam("widerrufbuch", "der Widerrufbuch-Sicherung (widerrufbuch-status.json)", s.widerrufbuch, jetzt, g, { erlaubt: ["ok", "fehler", "ruecksprung", "vergleich-fehlt"] });
    aus.push(...r.b);
    if (r.d) {
      const sch = schritt(r.d.schritt);
      let letzter = r.d.ergebnis === "ok" ? r.t : zeitMs(r.d.letzte_erfolgreiche);
      if (r.d.ergebnis === "fehler") aus.push(befund("widerrufbuch:fehlgeschlagen", "kritisch", `Die Sicherung der Widerrufbücher ist fehlgeschlagen (Schritt: ${sch}).`, { beleg: r.d.zeit }));
      if (r.d.ergebnis === "ruecksprung") aus.push(befund("widerrufbuch:ruecksprung", "kritisch", "Rücksprung der Widerrufbücher erkannt: Die Sicherung pausiert, bis der Betreiber den Stand geprüft hat."));
      if (r.d.ergebnis === "vergleich-fehlt") aus.push(befund("widerrufbuch:vergleich-fehlt", "kritisch", "Die Sicherung der Widerrufbücher konnte keinen Vergleichsstand bilden."));
      if (r.d.ergebnis === "ok") {
        const fe = zahl(r.d.fehlend), bu = zahl(r.d.buecher);
        if (fe === null || bu === null || fe > 0 || bu < 1 || r.d.nachweis !== "check+liste+rueckholung+siegel" || !hex64(r.d.snapshot_id)) {
          aus.push(befund("widerrufbuch:integritaet", "kritisch", "Die Sicherung der Widerrufbücher meldet fehlende Bücher oder einen unvollständigen Nachweis."));
        }
      }
      if (letzter === null) aus.push(befund("widerrufbuch:ueberfaellig", "kritisch", "Von der Widerrufbuch-Sicherung ist kein erfolgreicher Lauf bekannt."));
      else if (jetzt - letzter > g.widerrufbuchMaxMin * MIN) {
        aus.push(befund("widerrufbuch:ueberfaellig", "kritisch", `Die letzte erfolgreiche Sicherung der Widerrufbücher ist ${alterText(jetzt - letzter)} alt (Grenze ${g.widerrufbuchMaxMin} Minuten).`));
      }
    }
  }

  /* --- Wiederherstellungsprobe des Servers (monatlich) --- */
  {
    const r = gemeinsam("wiederherstellungsprobe", "der Wiederherstellungsprobe (probe-status.json)", s.probe, jetzt, g);
    aus.push(...r.b.map((x) => (x.id.endsWith(":status-fehlt") ? { ...x, stufe: "warnung" } : x)));
    if (r.d) {
      const sch = schritt(r.d.schritt);
      if (r.d.ergebnis === "fehler") aus.push(befund("wiederherstellungsprobe:fehlgeschlagen", "kritisch", `Die Wiederherstellungsprobe ist fehlgeschlagen (Schritt: ${sch}).`, { beleg: r.d.zeit }));
      if (r.d.ergebnis === "ok") {
        const n = (f) => zahl(r.d[f]);
        const ok = n("abweichend") === 0 && n("fehlend") === 0 && n("ueberzaehlig") === 0 && n("manifest") !== null && n("manifest") > 0
          && n("gleich") === n("manifest") && n("bestaende_lesbar") !== null && n("bestaende_lesbar") === n("bestaende_erwartet") && r.d.healthy === "ja";
        if (!ok) aus.push(befund("wiederherstellungsprobe:integritaet", "kritisch", "Die Wiederherstellungsprobe meldet Erfolg, aber mit Abweichungen, fehlenden Dateien oder ohne Gesundheitsnachweis."));
        if (jetzt - r.t > g.probeMaxTage * TAG) aus.push(befund("wiederherstellungsprobe:ueberfaellig", "warnung", `Die letzte Wiederherstellungsprobe ist ${alterText(jetzt - r.t)} alt (Grenze ${g.probeMaxTage} Tage).`));
      }
    }
  }

  /* --- Probe der Widerrufbuch-Sicherung (monatlich) --- */
  {
    const r = gemeinsam("widerrufbuch-probe", "der Widerrufbuch-Probe (widerrufbuch-probe-status.json)", s.widerrufbuchProbe, jetzt, g, { erlaubt: ["ok", "fehler", "ruecksprung"] });
    aus.push(...r.b.map((x) => (x.id.endsWith(":status-fehlt") ? { ...x, stufe: "warnung" } : x)));
    if (r.d) {
      const sch = schritt(r.d.schritt);
      if (r.d.ergebnis === "fehler") aus.push(befund("widerrufbuch-probe:fehlgeschlagen", "kritisch", `Die Probe der Widerrufbuch-Sicherung ist fehlgeschlagen (Schritt: ${sch}).`, { beleg: r.d.zeit }));
      if (r.d.ergebnis === "ruecksprung") aus.push(befund("widerrufbuch-probe:ruecksprung", "kritisch", "Die Probe der Widerrufbuch-Sicherung hat einen Rücksprung erkannt."));
      if (r.d.ergebnis === "ok") {
        const lf = zahl(r.d.live_fehlend), gf = zahl(r.d.gegenprobe_fehlend);
        const gp = r.d.gegenprobe;
        const gleich = r.d.neuester === r.d.vergleich;
        const gegenprobeOk = gleich
          ? gp === "nicht-moeglich" && gf === 0
          : (gp === "erkannt" && Number.isInteger(gf) && gf > 0) || (gp === "nicht-aussagekraeftig" && gf === 0);
        if (lf !== 0 || gf === null || !hex64(r.d.neuester) || !hex64(r.d.vergleich) || !gegenprobeOk) {
          aus.push(befund("widerrufbuch-probe:integritaet", "kritisch", "Die Probe der Widerrufbuch-Sicherung meldet Erfolg, aber mit fehlenden Einträgen oder abweichendem Vergleichsstand."));
        }
        if (jetzt - r.t > g.probeMaxTage * TAG) aus.push(befund("widerrufbuch-probe:ueberfaellig", "warnung", `Die letzte Probe der Widerrufbuch-Sicherung ist ${alterText(jetzt - r.t)} alt (Grenze ${g.probeMaxTage} Tage).`));
      }
    }
  }
  return aus;
}

/* ------------------------------------------------------------ Sicherungsschlüssel (nur lesend) */

const SK_ZWECKE = new Set(["datensicherung", "lohnabrechnung"]);

/**
 * Befunde aus dem Ablaufstatus der Sicherungsschlüssel (server/lib/sicherungsschluessel-ablauf.mjs).
 * Aus der Meldung werden nur Art, Zweck (feste Auswahl), achtstellige Kennung, Tage und ein Betriebsverweis übernommen:
 * nie Text, Raum oder Betriebskennung der Quelle. Die Kennung enthält keine Stufe: Eskalation (bald -> dringend) ist
 * dieselbe Störung.
 * @param {any} ergebnis  Rückgabe von sicherungsschluesselAblauf, oder `null` (Modul nicht verfügbar), oder `{fehler: true}`
 */
export function schluesselBefunde(ergebnis, { pflicht = false, gesehen = false } = {}) {
  /** @type {any[]} */ const aus = [];
  if (ergebnis === null || ergebnis === undefined) {
    if (!pflicht) aus.push(befund("sk:pruefung-nicht-verfuegbar", "hinweis", "Der Ablauf der Sicherungsschlüssel wird nicht geprüft (Prüfmodul nicht eingerichtet oder im Abbild nicht vorhanden)."));
    else if (!gesehen) {
      // Übergang: Das Prüfmodul war noch nie vorhanden (Produktionsbild vor der Auslieferung des Moduls). Einmal melden, nicht erinnern.
      aus.push(befund("sk:pruefung-nicht-verfuegbar", "warnung", "Bekannte Einschränkung: Der Ablauf der Sicherungsschlüssel wird noch nicht geprüft, weil das Prüfmodul im Abbild noch fehlt. Ablauf der Schlüssel bis dahin von Hand im Kalender führen.", { bekannt: true }));
    } else {
      aus.push(befund("sk:pruefung-nicht-verfuegbar", "warnung", "Der Ablauf der Sicherungsschlüssel wird nicht mehr geprüft: Das Prüfmodul fehlt im Abbild (Rückweg auf ein älteres Abbild?)."));
    }
    return aus;
  }
  if (ergebnis.fehler === true || !istObjekt(ergebnis)) {
    aus.push(befund("sk:pruefung-fehlgeschlagen", "warnung", "Die Prüfung des Ablaufs der Sicherungsschlüssel ist fehlgeschlagen."));
    return aus;
  }
  if (ergebnis.ok === false) {
    aus.push(befund("sk:ablage-unbekannt", "warnung", "Der Ablauf der Sicherungsschlüssel lässt sich nicht feststellen (Ablage nicht lesbar)."));
    return aus;
  }
  const meldungen = Array.isArray(ergebnis.meldungen) ? ergebnis.meldungen : [];
  const schon = new Set();
  for (const m of meldungen) {
    if (!istObjekt(m) || typeof m.art !== "string") continue;
    const ref = betriebRef(String(m.raum ?? "-"), String(m.mandantId ?? "-"));
    const zweck = SK_ZWECKE.has(m.zweck) ? m.zweck : "datensicherung";
    const zweckText = zweck === "lohnabrechnung" ? "Lohnabrechnung" : "Datensicherung";
    const kennung = typeof m.kennung === "string" && /^[0-9a-f]{8}$/.test(m.kennung) ? m.kennung : null;
    const tage = Number.isInteger(m.tageBis) && m.tageBis >= 0 && m.tageBis <= 400 ? m.tageBis : null;
    let b = null;
    switch (m.art) {
      case "sk-ablauf-bald":
      case "sk-ablauf-dringend": {
        const dringend = m.art === "sk-ablauf-dringend";
        b = befund(`sk:ablauf:${ref}:${zweck}:${kennung ?? "-"}`, dringend ? "kritisch" : "warnung",
          `Der Sicherungsschlüssel ${kennung ?? "(Kennung unbekannt)"} (${zweckText}, Betrieb ${ref}) läuft ${tage === null ? "bald" : `in ${tage} Tagen`} ab; ohne Nachfolger fällt die automatische Sicherung des Betriebs aus.`);
        break;
      }
      case "sk-kette-unterbrochen":
        b = befund(`sk:unterbrochen:${ref}:${zweck}`, "kritisch", `Für ${zweckText} (Betrieb ${ref}) gilt kein wirksamer Sicherungsschlüssel mehr; die automatische Sicherung des Betriebs ist unterbrochen.`);
        break;
      case "sk-erneuerung-blockiert":
        b = befund(`sk:blockiert:${ref}:${zweck}`, "warnung", `Beim Betrieb ${ref} lässt sich ein neuer Sicherungsschlüssel (${zweckText}) nicht anlegen, weil die Höchstzahl aktiver Schlüssel erreicht ist.`);
        break;
      case "sk-ablauf-unbekannt":
        b = befund(`sk:unbekannt:${ref}`, "warnung", ref === betriebRef("-", "-") ? "Ein Teil der Sicherungsschlüssel ist nicht lesbar; ob eine Sicherungskette fehlt, ist unbekannt." : `Der Ablauf der Sicherungsschlüssel des Betriebs ${ref} lässt sich nicht feststellen.`);
        break;
      default:
        b = befund(`sk:sonstige:${ref}`, "hinweis", `Hinweis zu den Sicherungsschlüsseln des Betriebs ${ref}.`);
    }
    if (!schon.has(b.id)) { schon.add(b.id); aus.push(b); }
    else {
      const vor = aus.find((x) => x.id === b.id);
      if (vor && RANG[b.stufe] > RANG[vor.stufe]) Object.assign(vor, b);
    }
  }
  // Läuft das Modul ohne Daten (Verzeichnisse nicht eingehängt, falscher Pfad), meldet es „ok“ und leere Meldungen: blind, nicht gesund.
  if (!(istObjekt(ergebnis.epoche) && ergebnis.epoche.ok === true)) {
    aus.push(befund("sk:epoche-nicht-lesbar", "warnung", "Die Schlüsselepoche der Anwendung ist nicht lesbar (Daten oder Zustand der Anwendung fehlen oder sind falsch eingehängt): Der Ablauf der Sicherungsschlüssel lässt sich nicht beurteilen."));
  }
  return aus;
}

/**
 * Lädt das Prüfmodul der Schlüssel und ruft es nur lesend auf. Fehlt das Modul: `null`; wirft es: `{fehler: true}`.
 * @param {string|null} modul Pfad zu sicherungsschluessel-ablauf.mjs
 * @param {(() => Promise<any>)|null} [ersatz] nur für Prüfungen
 */
export async function schluesselPruefen(modul, ersatz = null) {
  if (ersatz) { try { return await ersatz(); } catch { return { fehler: true }; } }
  if (!modul) return null;
  // „Fehlt“ heißt: genau diese Datei ist nicht da. Fehlt ein Untermodul, ist die Prüfung gestört, nicht abwesend.
  try { await access(path.resolve(modul)); } catch { return null; }
  let m;
  try { m = await import(pathToFileURL(path.resolve(modul)).href); } catch { return { fehler: true }; }
  if (typeof m.sicherungsschluesselAblauf !== "function") return { fehler: true };
  try { return await m.sicherungsschluesselAblauf({}); } catch { return { fehler: true }; }
}

/* ------------------------------------------------------------ Lagebericht (Server -> Lenovo) */

/**
 * Prüft einen Lagebericht, der von außen kam, streng und gibt eine bereinigte Fassung zurück.
 * @returns {{ok: true, bericht: any} | {ok: false, grund: string}}
 */
export function lageberichtPruefen(roh) {
  if (!istObjekt(roh) || roh.version !== VERSION || roh.art !== "sicherung-lagebericht") return { ok: false, grund: "form" };
  const zeit = zeitMs(roh.zeit);
  if (zeit === null) return { ok: false, grund: "zeit" };
  if (!Array.isArray(roh.offen) || roh.offen.length > 200) return { ok: false, grund: "offen" };
  const offen = [];
  for (const o of roh.offen) {
    if (!istObjekt(o) || typeof o.id !== "string" || !ID_MUSTER.test(o.id) || !STUFEN.includes(o.stufe)) return { ok: false, grund: "eintrag" };
    offen.push({ id: o.id, stufe: o.stufe, text: anzeigeText(o.text), seit: zeitMs(o.seit) === null ? null : o.seit, meldbar: o.meldbar === true, gemeldet: o.gemeldet === true });
  }
  const k = istObjekt(roh.kanaele) && istObjekt(roh.kanaele.mail) ? roh.kanaele.mail : {};
  const mail = {
    letzterErfolg: zeitMs(k.letzterErfolg) === null ? null : k.letzterErfolg,
    fehlerFolge: Number.isInteger(k.fehlerFolge) && k.fehlerFolge >= 0 && k.fehlerFolge < 1e6 ? k.fehlerFolge : 0,
    begrenzt: k.begrenzt === true,
    erschoepft: k.erschoepft === true,
  };
  const ungemeldet = Array.isArray(roh.ungemeldet) ? roh.ungemeldet.filter((x) => typeof x === "string" && ID_MUSTER.test(x)).slice(0, 200) : [];
  const aeltesteUngemeldet = zeitMs(roh.aeltesteUngemeldet) === null ? null : roh.aeltesteUngemeldet;
  const weitere = Number.isInteger(roh.weitere) && roh.weitere > 0 && roh.weitere < 1e6 ? roh.weitere : 0;
  return { ok: true, bericht: { version: VERSION, art: "sicherung-lagebericht", zeit: roh.zeit, lauf: Number.isInteger(roh.lauf) ? roh.lauf : 0,
    modus: roh.modus === "scharf" ? "scharf" : "trocken", offen, weitere, kanaele: { mail }, ungemeldet, aeltesteUngemeldet } };
}

/* ------------------------------------------------------------ Zustand und Entprellung */

export const leererZustand = () => ({ version: VERSION, lauf: 0, befunde: {}, abgeschlossen: {}, kanaele: {}, mails: { tag: "", n: 0 }, mailTeil: null, tagesbericht: { letzter: 0 }, schluesselModulGesehen: false, zuletzt: 0 });

/** Zustand aus der Datei streng prüfen; Unbrauchbares wird verworfen (lieber doppelt melden als gar nicht). */
export function zustandNormalisieren(roh) {
  const z = leererZustand();
  if (!istObjekt(roh) || roh.version !== VERSION) return { zustand: z, verworfen: roh !== undefined && roh !== null };
  let verworfen = false;
  const nat = (x) => (Number.isFinite(x) && x >= 0 ? x : 0);
  z.lauf = Math.floor(nat(roh.lauf));
  z.zuletzt = nat(roh.zuletzt);
  if (istObjekt(roh.befunde)) for (const [id, b] of Object.entries(roh.befunde)) {
    if (!ID_MUSTER.test(id) || !istObjekt(b) || !STUFEN.includes(b.stufe)) { verworfen = true; continue; }
    z.befunde[id] = { stufe: b.stufe, text: anzeigeText(b.text), seit: nat(b.seit), folge: Math.floor(nat(b.folge)), beleg: typeof b.beleg === "string" ? b.beleg.slice(0, 40) : null,
      ruhig: Math.floor(nat(b.ruhig)), gemeldetAm: nat(b.gemeldetAm), gemeldetStufe: STUFEN.includes(b.gemeldetStufe) ? b.gemeldetStufe : null,
      meldungen: Math.floor(nat(b.meldungen)), sperreBis: nat(b.sperreBis), eskaliertSeit: nat(b.eskaliertSeit) };
  }
  if (istObjekt(roh.abgeschlossen)) for (const [id, a] of Object.entries(roh.abgeschlossen)) {
    if (ID_MUSTER.test(id) && istObjekt(a)) z.abgeschlossen[id] = { am: nat(a.am), letzteMeldung: nat(a.letzteMeldung) };
  }
  if (istObjekt(roh.kanaele)) for (const [n, k] of Object.entries(roh.kanaele)) {
    if (!/^[a-z]{2,12}$/.test(n) || !istObjekt(k)) continue;
    z.kanaele[n] = { versuche: Math.floor(nat(k.versuche)), fehlerFolge: Math.floor(nat(k.fehlerFolge)), letzterErfolg: nat(k.letzterErfolg), letzterFehler: nat(k.letzterFehler),
      klasse: typeof k.klasse === "string" && /^[a-z]{2,20}$/.test(k.klasse) ? k.klasse : null };
  }
  if (istObjekt(roh.mails)) z.mails = { tag: typeof roh.mails.tag === "string" && /^\d{4}-\d{2}-\d{2}$/.test(roh.mails.tag) ? roh.mails.tag : "", n: Math.floor(nat(roh.mails.n)) };
  if (istObjekt(roh.mailTeil) && typeof roh.mailTeil.schluessel === "string" && /^[0-9a-f]{16}$/.test(roh.mailTeil.schluessel) && Array.isArray(roh.mailTeil.hashes)) {
    const hashes = [...new Set(roh.mailTeil.hashes.filter((h) => typeof h === "string" && /^r[0-9a-f]{12}$/.test(h)))].slice(0, MAX_EMPFAENGER);
    if (hashes.length) z.mailTeil = { schluessel: roh.mailTeil.schluessel, hashes };
  }
  if (istObjekt(roh.tagesbericht)) z.tagesbericht = { letzter: nat(roh.tagesbericht.letzter) };
  z.schluesselModulGesehen = roh.schluesselModulGesehen === true;
  return { zustand: z, verworfen };
}

const kopie = (x) => JSON.parse(JSON.stringify(x));

/**
 * Entprellung. Rein. Ändert nichts am Zustand, was erst nach erfolgreicher Zustellung gelten darf (gemeldet).
 * @param {{id:string, stufe:string, text:string, beleg?:string, bestaetigung?:number, bekannt?:boolean}[]} befunde
 * @returns {{zustand: any, faellig: {id:string, art:"neu"|"erinnerung"|"eskaliert"|"behoben", stufe:string, text:string, seit:number}[], offen: any[]}}
 */
export function entprellen(befunde, zustandIn, jetzt, g = GRENZEN) {
  const z = kopie(zustandIn);
  /** @type {any[]} */ const faellig = [];
  /** @type {any[]} */ const offen = [];
  const aktuell = new Set();
  for (const f of befunde) {
    aktuell.add(f.id);
    let s = z.befunde[f.id];
    if (!s) {
      s = z.befunde[f.id] = { stufe: f.stufe, text: f.text, seit: jetzt, folge: 0, beleg: null, ruhig: 0, gemeldetAm: 0, gemeldetStufe: null, meldungen: 0, sperreBis: 0, eskaliertSeit: 0 };
      const a = z.abgeschlossen[f.id];
      if (a && jetzt - a.letzteMeldung < g.mindestabstandS * 1000) s.sperreBis = a.letzteMeldung + g.mindestabstandS * 1000; // Flattern
      delete z.abgeschlossen[f.id];
    }
    const belegNeu = typeof f.beleg === "string" ? f.beleg.slice(0, 40) : null;
    if (belegNeu === null || belegNeu !== s.beleg) s.folge += 1;
    s.beleg = belegNeu;
    s.ruhig = 0;
    s.stufe = f.stufe;
    s.text = f.text;
    const noetig = f.bestaetigung ?? (f.stufe === "kritisch" ? 1 : 2);
    const bestaetigt = s.folge >= noetig && f.stufe !== "hinweis";
    let art = null;
    if (bestaetigt && jetzt >= s.sperreBis) {
      if (s.gemeldetAm === 0) art = "neu";
      else if (RANG[f.stufe] > RANG[s.gemeldetStufe ?? "hinweis"]) art = "eskaliert";
      else if (jetzt - s.gemeldetAm >= g.erinnerungS * 1000 && !f.bekannt) art = "erinnerung"; // bekannte Einschränkung: einmal, dann nur im Tageslagebericht
    }
    if (art) faellig.push({ id: f.id, art, stufe: f.stufe, text: f.text, seit: s.seit });
    offen.push({ id: f.id, stufe: f.stufe, text: f.text, seit: s.seit, folge: s.folge, meldbar: bestaetigt, gemeldet: s.gemeldetAm > 0, ...(f.bekannt ? { bekannt: true } : {}) });
  }
  for (const [id, s] of Object.entries(z.befunde)) {
    if (aktuell.has(id)) continue;
    s.ruhig += 1;
    if (s.ruhig < g.entwarnungLaeufe) continue;
    if (s.gemeldetAm === 0) { delete z.befunde[id]; continue; }  // nie gemeldet: nichts zu entwarnen
    if (jetzt - s.gemeldetAm < g.mindestabstandS * 1000) continue;      // Flattern: Entwarnung wartet, die Störung bleibt vermerkt
    faellig.push({ id, art: "behoben", stufe: s.stufe, text: s.text, seit: s.seit });
  }
  for (const [id, a] of Object.entries(z.abgeschlossen)) if (jetzt - a.am > TAG) delete z.abgeschlossen[id];
  return { zustand: z, faellig, offen };
}

/** Nach erfolgreicher Zustellung vermerken. Rein. */
export function zugestellt(zustandIn, faellig, jetzt) {
  const z = kopie(zustandIn);
  for (const f of faellig) {
    const s = z.befunde[f.id];
    if (!s) continue;
    if (f.art === "behoben") { delete z.befunde[f.id]; z.abgeschlossen[f.id] = { am: jetzt, letzteMeldung: jetzt }; continue; }
    s.gemeldetAm = jetzt;
    s.gemeldetStufe = f.stufe;
    s.meldungen += 1;
  }
  return z;
}

/** Ergebnis eines Zustellversuchs an einem Kanal im Zustand vermerken. Rein. */
export function kanalVermerken(zustandIn, name, ok, jetzt, klasse = null) {
  const z = kopie(zustandIn);
  const k = z.kanaele[name] || (z.kanaele[name] = { versuche: 0, fehlerFolge: 0, letzterErfolg: 0, letzterFehler: 0, klasse: null });
  k.versuche += 1;
  if (ok) { k.fehlerFolge = 0; k.letzterErfolg = jetzt; k.klasse = null; }
  else { k.fehlerFolge += 1; k.letzterFehler = jetzt; k.klasse = klasse && /^[a-z]{2,20}$/.test(klasse) ? klasse : "fehler"; }
  return z;
}

/** Befunde zum Alarmweg selbst, abgeleitet aus dem Zustand der Kanäle. */
export function kanalBefunde(zustand, g = GRENZEN, fuer = "mail") {
  /** @type {any[]} */ const aus = [];
  for (const [n, k] of Object.entries(zustand.kanaele)) {
    if (k.fehlerFolge >= g.kanalFehlerSchwelle) {
      const was = n === "mail" ? "Der Mailweg" : n === "fenster" ? "Die lokale Benachrichtigung (Windows)" : n === "datei" ? "Die lokale Meldungsdatei" : `Der Meldeweg ${n}`;
      aus.push(befund(`alarmweg:${n}-gestoert`, n === "datei" ? "kritisch" : "warnung", `${was} ist gestört: ${k.fehlerFolge} Zustellversuche in Folge sind fehlgeschlagen${k.klasse ? ` (Klasse: ${k.klasse})` : ""}.`));
    }
  }
  void fuer;
  return aus;
}

/* ------------------------------------------------------------ Nachrichten */

const ART_TITEL = { neu: "NEU", eskaliert: "VERSCHÄRFT", erinnerung: "ERINNERUNG (besteht fort)", behoben: "BEHOBEN" };
const STUFE_TEXT = { kritisch: "KRITISCH", warnung: "WARNUNG", hinweis: "HINWEIS" };
const ANLEITUNG = "docs/BETRIEB-SICHERUNGSALARM.md";

/**
 * Baut eine Sammelnachricht (eine je Lauf). Enthält nur feste Texte und geprüfte Kennungen.
 * @param {{faellig?: any[], offen?: any[], kanaele?: any, jetzt: number, quelle: "server"|"lenovo", tagesbericht?: boolean, probe?: boolean, mehr?: string[]}} o
 */
export function nachrichtBauen({ faellig = [], offen = [], kanaele = {}, jetzt, quelle, tagesbericht = false, probe = false, mehr = [] }) {
  const ort = quelle === "server" ? "Server" : "Lenovo";
  const zeile = (f, anzahl) => [`  [${STUFE_TEXT[f.stufe] || "?"}] ${f.text}`, `    Kennung: ${f.id}${f.seit ? `  seit: ${iso(f.seit)}` : ""}`].slice(0, anzahl);
  const linien = [`CENTRIC Sicherungsalarm (${ort})`, `Zeit (UTC): ${iso(jetzt)}`, ""];
  let betreff;
  const kritisch = faellig.filter((f) => f.stufe === "kritisch" && f.art !== "behoben").length;
  if (probe) {
    betreff = `[CENTRIC] Sicherungsalarm: Probemeldung (${ort}), kein Störfall`;
    linien.push("Dies ist eine Probemeldung. Es liegt keine Störung vor.");
  } else {
    const neue = faellig.filter((f) => f.art !== "behoben").length;
    const behoben = faellig.length - neue;
    const teile = [];
    if (neue) teile.push(`${neue} Meldung${neue === 1 ? "" : "en"}${kritisch ? ` (${kritisch} kritisch)` : ""}`);
    if (behoben) teile.push(`${behoben} behoben`);
    const wichtig = offen.filter((o) => o.stufe !== "hinweis" && !o.bekannt);
    if (tagesbericht) teile.unshift(wichtig.length ? `Tageslagebericht: ${wichtig.length} offen` : "Tageslagebericht: alles in Ordnung");
    betreff = `[CENTRIC] Sicherungsalarm (${ort}): ${teile.join(", ") || "Lagebericht"}`;
    for (const art of ["neu", "eskaliert", "erinnerung", "behoben"]) {
      const liste = faellig.filter((f) => f.art === art).slice(0, 20);
      if (!liste.length) continue;
      linien.push(ART_TITEL[art]);
      for (const f of liste) linien.push(...zeile(f, 2));
      const rest = faellig.filter((f) => f.art === art).length - liste.length;
      if (rest > 0) linien.push(`  ... und ${rest} weitere`);
      linien.push("");
    }
    if (tagesbericht) {
      const schonGemeldet = offen.filter((o) => !faellig.some((f) => f.id === o.id));
      const hinweise = schonGemeldet.filter((o) => o.stufe === "hinweis" && !o.bekannt);
      const bekannte = schonGemeldet.filter((o) => o.bekannt);
      const sonst = schonGemeldet.filter((o) => o.stufe !== "hinweis" && !o.bekannt);
      linien.push(wichtig.length ? "OFFENE STÖRUNGEN (Stand jetzt)" : "Es sind keine Störungen offen.");
      for (const o of sonst.slice(0, 30)) linien.push(...zeile(o, 2));
      if (bekannte.length) { linien.push("", "BEKANNTE EINSCHRÄNKUNGEN (keine Störung, werden nicht erinnert)"); for (const o of bekannte.slice(0, 10)) linien.push(...zeile(o, 2)); }
      if (hinweise.length) { linien.push("", "HINWEISE"); for (const o of hinweise.slice(0, 10)) linien.push(...zeile(o, 2)); }
      linien.push("");
    }
  }
  for (const [n, k] of Object.entries(kanaele)) {
    const kk = /** @type {any} */ (k);
    linien.push(`Meldeweg ${n}: letzter Erfolg ${kk.letzterErfolg ? iso(kk.letzterErfolg) : "noch keiner"}, Fehler in Folge ${kk.fehlerFolge}.`);
  }
  for (const m of mehr) linien.push(m);
  linien.push("", `Anleitung: ${ANLEITUNG} (Abschnitt „Meldungen und Handlung“)`);
  return { betreff, text: linien.join("\n") + "\n", kritisch };
}

/* ------------------------------------------------------------ Kanäle */

/**
 * Rendert eine Sicherungsalarm-Mail optional mit Crystal-1.5-Design (sicherung_status / betrieb_hinweis).
 * Fällt bei jedem Lade- oder Renderfehler sicher auf Klartext zurück (0 Ausfallrisiko für Alarme).
 * @param {{betreff:string, text:string, kritisch?:number}} n
 * @param {string} [vorlagenModul]
 */
export async function alarmCrystalRendern(n, vorlagenModul) {
  try {
    const ziel = vorlagenModul
      ? pathToFileURL(path.resolve(vorlagenModul)).href
      : new URL("../server/lib/email-design/vorlagen-betrieb.mjs", import.meta.url).href;
    const { BETRIEB_VORLAGEN } = await import(ziel);
    if (!BETRIEB_VORLAGEN) return null;
    const betreff = String(n && n.betreff || "");
    const istProbe = /probemeldung|kein st(?:ö|oe)rfall/i.test(betreff);
    const istKritisch = Number(n && n.kritisch) > 0 || /kritisch/i.test(betreff);
    const hatMeldungen = /\b\d+\s+(?:Meldung(?:en)?|offen)\b/i.test(betreff);
    const istNurBehoben = /\b\d+\s+behoben\b/i.test(betreff) && !hatMeldungen;
    const istHinweis = !istKritisch && !hatMeldungen
      && (istProbe || /alles in ordnung/i.test(betreff) || istNurBehoben || /: Lagebericht$/i.test(betreff));
    const zeit = new Date().toISOString();
    const gerendert = istHinweis
      ? BETRIEB_VORLAGEN.betrieb_hinweis({
          bereich: "Sicherungsalarm",
          stufe: "hinweis",
          zeitpunkt: zeit,
          zusammenfassung: betreff.slice(0, 240),
        })
      : BETRIEB_VORLAGEN.sicherung_status({
          ergebnis: istKritisch ? "fehler" : "warnung",
          zeitpunkt: zeit,
          hinweisText: betreff.slice(0, 240),
        });
    if (gerendert && typeof gerendert.html === "string" && gerendert.html.trim()) {
      return { html: gerendert.html, inlineBilder: Array.isArray(gerendert.inlineBilder) ? gerendert.inlineBilder : [] };
    }
  } catch { /* Fallback auf reinen Klartext */ }
  return null;
}

/**
 * Mailkanal über den vorhandenen Versandweg (server/lib/post-smtp.mjs: sendeSmtp). Nie sendeMail: ohne SMTP-Konfiguration
 * würde das als „Trockenlauf“ gelingen, und ein nie zugestellter Alarm sähe erfolgreich aus.
 * Unterstützt 1 bis MAX_EMPFAENGER getrennte Empfänger (einzeln versendet, ohne Adress-Weitergabe im To-Header).
 * @param {{an: string|string[], sende?: (an:string, betreff:string, text:string, opt?:any) => Promise<{ok:boolean, klasse?:string}>, modul?: string, vorlagenModul?: string}} o
 */
export function mailKanal({ an, sende, modul, vorlagenModul }) {
  const empfaenger = empfaengerListe(an);
  return {
    name: "mail",
    async senden(/** @type {{betreff:string, text:string, kritisch?:number, bereitsZugestellt?:Set<string>|string[]}} */ n) {
      if (!empfaenger) return { ok: false, klasse: "konfiguration" };
      try {
        let f = sende;
        if (!f) {
          const m = await import(modul ? pathToFileURL(path.resolve(modul)).href : new URL("../server/lib/post-smtp.mjs", import.meta.url).href);
          f = (a, b, t, opt) => m.sendeSmtp(a, b, t, { dringend: true, ...(opt || {}) });
        }
        const crystal = await alarmCrystalRendern(n, vorlagenModul);
        const opt = crystal ? { html: crystal.html, inlineBilder: crystal.inlineBilder } : undefined;
        const schon = n && n.bereitsZugestellt ? new Set(n.bereitsZugestellt) : null;
        const hashes = [];
        let gesendet = 0;
        let ersteFehlerKlasse = null;
        for (const adr of empfaenger) {
          const h = empfaengerHash(adr);
          if (schon && schon.has(h)) { hashes.push(h); continue; }
          let r;
          try {
            r = opt ? await f(adr, n.betreff, n.text, opt) : await f(adr, n.betreff, n.text);
          } catch {
            r = { ok: false, klasse: "fehler" };
          }
          if (r && r.ok === true) {
            gesendet += 1;
            hashes.push(h);
          } else if (!ersteFehlerKlasse) {
            ersteFehlerKlasse = r && /^[a-z]{2,20}$/.test(r.klasse || "") ? r.klasse : "fehler";
          }
        }
        const alleOk = hashes.length === empfaenger.length;
        if (empfaenger.length === 1) {
          return alleOk ? { ok: true } : { ok: false, klasse: ersteFehlerKlasse || "fehler" };
        }
        return alleOk
          ? { ok: true, gesendet, zugestelltHashes: hashes }
          : { ok: false, klasse: ersteFehlerKlasse || "fehler", gesendet, zugestelltHashes: hashes };
      } catch { return { ok: false, klasse: "fehler" }; }
    },
  };
}

/** Meldungsdatei auf dem Lenovo: je Meldung eine Zeile; begrenzt (die letzten 1000 Zeilen). */
export function dateiKanal({ verz }) {
  return {
    name: "datei",
    async pruefen() {
      try { await mkdir(verz, { recursive: true, mode: 0o700 }); await writeFile(path.join(verz, ".pruefen"), "ok\n", { mode: 0o600 }); return { ok: true }; } catch { return { ok: false, klasse: "datei" }; }
    },
    async senden(/** @type {{betreff:string, text:string}} */ n, jetzt = Date.now()) {
      try {
        const datei = path.join(verz, "meldungen.log");
        await mkdir(verz, { recursive: true, mode: 0o700 });
        await appendFile(datei, `${iso(jetzt)} ${n.betreff}\n${n.text.split("\n").filter(Boolean).map((l) => "  " + l).join("\n")}\n`, { mode: 0o600 });
        try {
          const st = await stat(datei);
          if (st.size > 512 * 1024) {
            const zeilen = (await readFile(datei, "utf8")).split("\n");
            await schreibeAtomar(datei, zeilen.slice(-1000).join("\n"));
          }
        } catch { /* Kürzen ist nachrangig */ }
        return { ok: true };
      } catch { return { ok: false, klasse: "datei" }; }
    },
  };
}

/** Meldungen laufen unter der Kennung von Windows PowerShell: Sie ist im System registriert; eine frei erfundene Kennung wird von Windows 10/11 still verworfen. */
const TOAST_APPID = "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe";

const TOAST_PRUEFUNG = [
  "$ErrorActionPreference='Stop'",
  "[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null",
  "$x=[Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)",
  "if ($x.GetElementsByTagName('text').Count -lt 2) { exit 1 }",
  "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('"+TOAST_APPID+"') > $null",
].join(";");

const TOAST_SKRIPT = [
  "$ErrorActionPreference='Stop'",
  "[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null",
  "$x=[Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)",
  "$t=$x.GetElementsByTagName('text')",
  "$t.Item(0).AppendChild($x.CreateTextNode($env:CENTRIC_ALARM_TITEL)) > $null",
  "$t.Item(1).AppendChild($x.CreateTextNode($env:CENTRIC_ALARM_TEXT)) > $null",
  "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('"+TOAST_APPID+"').Show([Windows.UI.Notifications.ToastNotification]::new($x))",
].join(";");

/**
 * Windows-Benachrichtigung aus WSL. Titel und Text gehen nie in die Befehlszeile, nur über Umgebungsvariablen
 * (WSLENV); der Text wird als reiner Text in die Benachrichtigung gesetzt.
 * @param {{programm?: string, ausfuehren?: (prog:string, args:string[], env:any) => Promise<void>}} [o]
 */
export function fensterKanal({ programm = process.env.ALARM_POWERSHELL || "powershell.exe", ausfuehren = ausfuehrenStandard } = {}) {
  return {
    name: "fenster",
    /** Stille Prüfung: Die Benachrichtigungsschnittstelle ist erreichbar; es erscheint nichts. */
    async pruefen() {
      try { await ausfuehren(programm, ["-NoProfile", "-NonInteractive", "-Command", TOAST_PRUEFUNG], { ...process.env }); return { ok: true }; } catch { return { ok: false, klasse: "fenster" }; }
    },
    async senden(/** @type {{betreff:string, text:string, kurz?: string}} */ n) {
      const titel = anzeigeText(n.betreff.replace(/^\[CENTRIC\]\s*/, ""), 80);
      const text = anzeigeText(n.kurz || n.text.split("\n").filter(Boolean).slice(3, 6).join(" "), 200);
      try {
        await ausfuehren(programm, ["-NoProfile", "-NonInteractive", "-Command", TOAST_SKRIPT],
          { ...process.env, CENTRIC_ALARM_TITEL: titel, CENTRIC_ALARM_TEXT: text, WSLENV: [process.env.WSLENV, "CENTRIC_ALARM_TITEL/u", "CENTRIC_ALARM_TEXT/u"].filter(Boolean).join(":") });
        return { ok: true };
      } catch { return { ok: false, klasse: "fenster" }; }
    },
  };
}

function ausfuehrenStandard(prog, args, env) {
  return new Promise((ok, nein) => {
    execFile(prog, args, { env, timeout: 30000, windowsHide: true }, (e) => (e ? nein(e) : ok(undefined)));
  });
}

/** Auf allen Kanälen senden; Erfolg, wenn mindestens einer annimmt. Vermerkt je Kanal Erfolg oder Fehler. */
export async function zustellen(kanaele, nachricht, zustandIn, jetzt) {
  let z = zustandIn;
  let irgendeiner = false;
  let gesendet = 0;
  let teilHashes = [];
  const ergebnisse = [];
  for (const k of kanaele) {
    let r;
    try { r = await k.senden(nachricht, jetzt); } catch { r = { ok: false, klasse: "fehler" }; }
    const ok = r.ok === true;
    z = kanalVermerken(z, k.name, ok, jetzt, r.klasse);
    if (Number.isInteger(r.gesendet) && r.gesendet > 0) gesendet += r.gesendet;
    else if (ok) gesendet += 1;
    if (k.name === "mail" && Array.isArray(r.zugestelltHashes)) teilHashes = r.zugestelltHashes;
    ergebnisse.push({ kanal: k.name, ok });
    if (ok) irgendeiner = true;
  }
  return { zustand: z, ok: irgendeiner, ergebnisse, gesendet, teilHashes };
}

/* ------------------------------------------------------------ Dateien */

export async function schreibeAtomar(datei, inhalt, modus = 0o600) {
  const tmp = `${datei}.neu-${process.pid}-${randomBytes(6).toString("hex")}`;
  const fd = await open(tmp, "wx", modus);
  let geschlossen = false;
  try {
    await fd.writeFile(inhalt);
    await fd.sync();
    await fd.close();
    geschlossen = true;
    await rename(tmp, datei);
  } catch (e) {
    if (!geschlossen) await fd.close().catch(() => {});
    await unlink(tmp).catch(() => {});
    throw e;
  }
}

async function zustandLesen(datei) {
  let roh;
  try { roh = JSON.parse(await readFile(datei, "utf8")); } catch (e) {
    if (e && /** @type {any} */ (e).code === "ENOENT") return { zustand: leererZustand(), verworfen: false };
    return { zustand: leererZustand(), verworfen: true };
  }
  return zustandNormalisieren(roh);
}

const tagVon = (ms) => iso(ms).slice(0, 10);

/** Begrenzung der Mails je Tag. Rein. */
function mailPlatz(z, jetzt, g) {
  const tag = tagVon(jetzt);
  const n = z.mails.tag === tag ? z.mails.n : 0;
  const reserve = Math.min(g.mailReserve ?? 0, Math.max(0, g.mailsProTag - 1));
  return { frei: n < g.mailsProTag, normalFrei: n < g.mailsProTag - reserve, tag, n };
}

const batchSchluessel = (tages, faellig) => createHash("sha256")
  .update(JSON.stringify([tages === true, faellig.map((f) => [f.id, f.art, f.stufe]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))]))
  .digest("hex").slice(0, 16);

/* ------------------------------------------------------------ Lauf: Server */

/**
 * Ein Lauf auf dem Server.
 * @param {{statusVerz:string, zustandVerz:string, jetzt?:number, g?:any, kanaele?:any[], senden?:boolean, probe?:boolean,
 *   schluesselModul?:string|null, schluesselErsatz?:(()=>Promise<any>)|null, schluesselPflicht?:boolean, lageberichtDatei?:string}} o
 */
export async function serverLauf({ statusVerz, zustandVerz, jetzt = Date.now(), g = GRENZEN, kanaele = [], senden = false, probe = false,
  schluesselModul = null, schluesselErsatz = null, schluesselPflicht = false, lageberichtDatei }) {
  await mkdir(zustandVerz, { recursive: true, mode: 0o700 });
  const zDatei = path.join(zustandVerz, "zustand.json");
  const lDatei = lageberichtDatei || path.join(zustandVerz, "lagebericht.json");
  const gel = await zustandLesen(zDatei);
  let z = gel.zustand;
  const status = await serverStatusLesen(statusVerz);
  let befunde = serverBefunde(status, jetzt, g);
  const sk = await schluesselPruefen(schluesselModul, schluesselErsatz);
  befunde.push(...schluesselBefunde(sk, { pflicht: schluesselPflicht, gesehen: z.schluesselModulGesehen === true }));
  if (sk !== null) z.schluesselModulGesehen = true; // ab jetzt ist sein Fehlen eine echte Störung, keine bekannte Einschränkung
  if (gel.verworfen) befunde.push(befund("alarmweg:zustand-unlesbar", "warnung", "Der Zustand des Sicherungsalarms war nicht lesbar und wurde neu begonnen; bereits gemeldete Störungen können erneut gemeldet werden."));
  befunde.push(...kanalBefunde(z, g));
  z.lauf += 1;

  const e = entprellen(befunde, z, jetzt, g);
  z = e.zustand;
  const faelligkeit = [...e.faellig];

  // Tageslagebericht: einmal je Tag ab Stunde X (UTC); bei Fehlschlag am nächsten Lauf erneut.
  const tagesFaellig = senden && !probe && new Date(jetzt).getUTCHours() >= g.tagesberichtStundeUtc && tagVon(z.tagesbericht.letzter || 0) !== tagVon(jetzt);
  const platz = mailPlatz(z, jetzt, g);
  // Die letzten Plätze des Tages gehören neuen oder verschärften kritischen Meldungen.
  const dringend = faelligkeit.some((f) => f.stufe === "kritisch" && (f.art === "neu" || f.art === "eskaliert"));
  const mailBegrenzt = !platz.frei || (!platz.normalFrei && !dringend);
  const kz = z.kanaele.mail;
  const rueckzug = !probe && !!kz && kz.fehlerFolge >= g.kanalFehlerSchwelle && jetzt - kz.letzterFehler < g.kanalBackoffS * 1000;
  let rc = 0;
  let zugestelltOk = null;
  const zielKanaele = kanaele;
  if ((faelligkeit.length || tagesFaellig || probe) && zielKanaele.length && (senden || probe)) {
    if (mailBegrenzt && !probe) {
      zugestelltOk = false; // Obergrenze erreicht: nichts geht hinaus, nichts gilt als gemeldet; Lagebericht zeigt es
    } else if (rueckzug) {
      zugestelltOk = false; // Mailweg dauerhaft gestört: nicht alle 15 Minuten anmelden (Postfachsperre), nur stündlich neu versuchen
      rc = 3;
    } else {
      const schluessel = !probe ? batchSchluessel(tagesFaellig, faelligkeit) : null;
      const bereitsZugestellt = schluessel && z.mailTeil && z.mailTeil.schluessel === schluessel ? z.mailTeil.hashes : undefined;
      const n = { ...nachrichtBauen({ faellig: faelligkeit, offen: e.offen, kanaele: z.kanaele, jetzt, quelle: "server", tagesbericht: tagesFaellig, probe }), ...(bereitsZugestellt ? { bereitsZugestellt } : {}) };
      const r = await zustellen(zielKanaele, n, z, jetzt);
      z = r.zustand;
      zugestelltOk = r.ok;
      if (r.gesendet > 0) {
        const m = mailPlatz(z, jetzt, g);
        z.mails = { tag: m.tag, n: m.n + r.gesendet };
      }
      if (r.ok) {
        if (!probe) { z = zugestellt(z, faelligkeit, jetzt); z.mailTeil = null; }
        if (tagesFaellig) z.tagesbericht.letzter = jetzt;
      } else {
        if (!probe) z.mailTeil = r.teilHashes.length > 0 && schluessel ? { schluessel, hashes: r.teilHashes } : null;
        rc = 3;
      }
    }
  } else if (!probe && !faelligkeit.length && !tagesFaellig) {
    z.mailTeil = null;
  }

  // Ungemeldete: fällig, aber nicht zugestellt (oder Trockenlauf)
  const gemeldet = (o) => (z.befunde[o.id] ? z.befunde[o.id].gemeldetAm > 0 : o.gemeldet);
  const faelligIds = new Set(faelligkeit.map((f) => f.id));
  const unzugestellt = zugestelltOk === true ? [] : faelligkeit.filter((f) => f.art !== "behoben");
  const aelteste = unzugestellt.length ? Math.min(...unzugestellt.map((f) => z.befunde[f.id]?.seit || jetzt)) : 0;
  // Meldbar und noch nie gemeldet gilt auch ohne diesen Lauf als ungemeldet (z. B. Trockenlauf)
  const ungemeldetIds = [...new Set([...unzugestellt.map((f) => f.id), ...e.offen.filter((o) => o.meldbar && !gemeldet(o) && !faelligIds.has(o.id)).map((o) => o.id)])];
  z.zuletzt = jetzt;

  const mail = z.kanaele.mail || { letzterErfolg: 0, fehlerFolge: 0 };
  const platzEnde = mailPlatz(z, jetzt, g);
  const mailBegr = !platzEnde.normalFrei; // Reservezone oder erschöpft
  const mailErschoepft = !platzEnde.frei;
  // Das Wichtigste zuerst, begrenzt: Der Lenovo liest höchstens 64 KB; der Rest steht als Zahl im Bericht.
  const rangfolge = (a, b) => RANG[b.stufe] - RANG[a.stufe] || a.seit - b.seit || (a.id < b.id ? -1 : 1);
  const alleOffen = [...e.offen].sort(rangfolge);
  const offenBericht = alleOffen.slice(0, g.lageberichtMaxOffen).map((o) => ({ id: o.id, stufe: o.stufe, text: o.text, seit: iso(o.seit), meldbar: o.meldbar, gemeldet: gemeldet(o) }));
  const weitere = alleOffen.length - offenBericht.length;
  // Offene gemeldete und noch nicht behobene: solange sie im Zustand stehen
  const lagebericht = {
    version: VERSION, art: "sicherung-lagebericht", zeit: iso(jetzt), lauf: z.lauf, modus: senden ? "scharf" : "trocken",
    offen: offenBericht, weitere,
    kanaele: { mail: { letzterErfolg: isoOderNull(mail.letzterErfolg), fehlerFolge: mail.fehlerFolge, begrenzt: mailBegr, erschoepft: mailErschoepft } },
    ungemeldet: ungemeldetIds.sort((a, b) => (RANG[z.befunde[b]?.stufe ?? "hinweis"] - RANG[z.befunde[a]?.stufe ?? "hinweis"]) || (a < b ? -1 : 1)).slice(0, g.lageberichtMaxOffen),
    aeltesteUngemeldet: aelteste ? iso(aelteste) : null,
    stand: standVon(status),
  };
  try {
    await schreibeAtomar(zDatei, JSON.stringify(z, null, 1) + "\n");
    await schreibeAtomar(lDatei, JSON.stringify(lagebericht, null, 1) + "\n", 0o644);
    await schreibeAtomar(path.join(zustandVerz, "betriebsstatus.json"), JSON.stringify({ rolle: "server", ...lagebericht }, null, 1) + "\n");
  } catch { rc = 4; }
  return { rc, befunde, offen: e.offen, faellig: faelligkeit, lagebericht, zustand: z, zugestellt: zugestelltOk };
}

/** Zeiten und Ergebnisse der Statusdateien für den Lagebericht (nur feste Felder). */
function standVon(status) {
  const f = (st) => (st && st.zustand === "ok"
    ? { zeit: zeitMs(st.daten.zeit) === null ? null : st.daten.zeit, ergebnis: typeof st.daten.ergebnis === "string" && /^[a-z-]{1,20}$/.test(st.daten.ergebnis) ? st.daten.ergebnis : null }
    : { zeit: null, ergebnis: st ? st.zustand : null });
  return { sicherung: f(status.sicherung), widerrufbuch: f(status.widerrufbuch), probe: f(status.probe), widerrufbuchProbe: f(status.widerrufbuchProbe) };
}

/* ------------------------------------------------------------ Bewertung: Lenovo */

/**
 * Befunde des Lenovo: eigene Abholung, Lagebericht des Servers (Toter-Mann), Alarmweg.
 * @param {{abholung:any, lagebericht:any, abruf:"ok"|"fehler"|"keiner", timer:"aktiv"|"aus"|"unbekannt", erwartet:boolean}} e
 *   abholung: Ergebnis von statusLesen; lagebericht: Ergebnis von statusLesen (roh) oder null
 */
export function lenovoBefunde(e, jetzt, g = GRENZEN) {
  /** @type {any[]} */ const aus = [];
  const a = e.abholung;
  if (a.zustand === "fehlt") aus.push(befund("abholung:status-fehlt", "kritisch", "Die Statusdatei der Abholung fehlt."));
  else if (a.zustand !== "ok") aus.push(befund("abholung:status-unlesbar", "kritisch", "Die Statusdatei der Abholung ist nicht lesbar."));
  else {
    const d = a.daten;
    const t = zeitMs(d.zeit);
    const letzter = zeitMs(d.letzte_erfolgreiche);
    const meldung = typeof d.meldung === "string" ? d.meldung : "";
    if (t === null || t > jetzt + g.zukunftToleranzMin * MIN) aus.push(befund("abholung:status-zeit", "kritisch", "Die Statusdatei der Abholung trägt keine gültige oder eine zukünftige Zeit.", { bestaetigung: 2 }));
    if (d.ergebnis === "fehler") {
      if (/Pr[üu]fsumme|weichen/i.test(meldung)) aus.push(befund("abholung:integritaet", "kritisch", "Integritätsfehler bei der Abholung: Geholte Dateien haben eine falsche Prüfsumme oder weichen von der Fassung auf dem Server ab."));
      else aus.push(befund("abholung:fehlgeschlagen", "kritisch", "Die Abholung der Widerrufbuch-Sicherung ist fehlgeschlagen.", { beleg: d.zeit, bestaetigung: 2 }));
    } else if (d.ergebnis === "veraltet") {
      aus.push(befund("abholung:veraltet", "kritisch", "Die geholte Widerrufbuch-Sicherung ist älter als 150 Minuten.", { beleg: d.zeit, bestaetigung: 2 }));
    } else if (d.ergebnis !== "ok") {
      aus.push(befund("abholung:status-unbekannt", "warnung", "Die Statusdatei der Abholung meldet ein unbekanntes Ergebnis."));
    }
    if (letzter === null || jetzt - letzter > g.abholungMaxMin * MIN) {
      aus.push(befund("abholung:ueberfaellig", "kritisch", letzter === null ? "Von der Abholung ist kein erfolgreicher Lauf bekannt." : `Die letzte erfolgreiche Abholung ist ${alterText(jetzt - letzter)} alt (Grenze ${g.abholungMaxMin} Minuten).`, { bestaetigung: 2 }));
    }
  }
  if (e.timer === "aus") aus.push(befund("abholung:timer-aus", "warnung", "Der Zeitgeber der Abholung ist nicht aktiv."));

  // Lagebericht des Servers: Toter-Mann
  const lb = e.lagebericht;
  if (e.abruf === "fehler") aus.push(befund("lagebericht:abruf-fehlgeschlagen", e.erwartet ? "kritisch" : "hinweis", "Der Lagebericht des Servers konnte nicht abgeholt werden (Server oder Abholweg gestört).", { bestaetigung: 2 }));
  if (!lb || lb.zustand === "fehlt") {
    if (e.abruf !== "fehler") aus.push(befund("lagebericht:fehlt", e.erwartet ? "kritisch" : "hinweis", e.erwartet ? "Der Lagebericht des Servers fehlt; der Alarmlauf auf dem Server läuft nicht." : "Der Lagebericht des Servers ist noch nicht eingerichtet.", { bestaetigung: 2 }));
    return aus;
  }
  if (lb.zustand !== "ok") { aus.push(befund("lagebericht:ungueltig", "kritisch", "Der Lagebericht des Servers ist nicht lesbar.")); return aus; }
  /** @type {any} */
  const p = lageberichtPruefen(lb.daten);
  if (!p.ok) { aus.push(befund("lagebericht:ungueltig", "kritisch", `Der Lagebericht des Servers ist ungültig (${p.grund}).`)); return aus; }
  const b = p.bericht;
  if (b.weitere > 0) aus.push(befund("lagebericht:gekuerzt", "warnung", `Der Lagebericht des Servers nennt ${b.weitere} weitere Meldung(en) nicht einzeln; Einzelheiten stehen im Zustand auf dem Server.`));
  const bt = zeitMs(b.zeit);
  if (bt === null || bt > jetzt + g.zukunftToleranzMin * MIN) { aus.push(befund("lagebericht:ungueltig", "kritisch", "Der Lagebericht des Servers trägt eine zukünftige Zeit.", { bestaetigung: 2 })); return aus; }
  if (jetzt - bt > g.lageberichtMaxMin * MIN) {
    aus.push(befund("lagebericht:ausgeblieben", e.erwartet ? "kritisch" : "hinweis", `Der Lagebericht des Servers ist ${alterText(jetzt - bt)} alt (Grenze ${g.lageberichtMaxMin} Minuten); der Alarmlauf auf dem Server hat nicht gemeldet.`, { bestaetigung: 2 }));
  }
  for (const o of b.offen) {
    if (!o.meldbar || o.id.startsWith("alarmweg:mail-")) continue; // den Mailweg bewertet der Lenovo selbst (unten), nicht doppelt
    aus.push(befund(`server/${o.id}`, o.stufe, o.text, { bestaetigung: 1 }));
  }
  // Alarmweg des Servers
  const m = b.kanaele.mail;
  if (b.modus === "scharf") {
    // Fiel der Serverlauf selbst aus, ist die Ursache `serverlauf:…` (oben gespiegelt), nicht der Mailweg.
    const ungemeldet = b.ungemeldet.filter((x) => !x.startsWith("serverlauf:"));
    if (m.fehlerFolge >= g.kanalFehlerSchwelle || ungemeldet.length) {
      // Alter der ältesten wirklich ungemeldeten (ohne Serverlauf-Ausfall): aus den Einträgen, sonst der Sammelwert des Berichts
      const seiten = b.offen.filter((o) => ungemeldet.includes(o.id)).map((o) => zeitMs(o.seit)).filter((x) => x !== null);
      const alt = seiten.length ? Math.min(...seiten) : (ungemeldet.length === b.ungemeldet.length ? zeitMs(b.aeltesteUngemeldet) : null);
      if (m.fehlerFolge >= g.kanalFehlerSchwelle || (alt !== null && bt - alt > 30 * MIN)) {
        aus.push(befund("alarmweg:mail-gestoert", "kritisch", `Der Mailweg des Servers ist gestört: ${m.fehlerFolge} Zustellversuche in Folge fehlgeschlagen, ${ungemeldet.length} Meldung(en) nicht zugestellt.`));
      }
    }
    if (m.begrenzt) {
      aus.push(befund("alarmweg:mail-begrenzt", "warnung", m.erschoepft
        ? "Der Server hat die Tagesgrenze für Alarmmails erreicht; weitere Meldungen gehen erst am nächsten Tag hinaus."
        : "Der Server hat die Tagesgrenze für Alarmmails fast erreicht: Nur noch neue oder verschärfte kritische Meldungen gehen per Mail hinaus; Warnungen, Erinnerungen und Entwarnungen warten bis zum nächsten Tag (00:00 UTC)."));
    }
    const erfolg = zeitMs(m.letzterErfolg);
    if (erfolg === null || jetzt - erfolg > g.mailErfolgMaxH * H) {
      aus.push(befund("alarmweg:mail-ohne-erfolg", "warnung", erfolg === null ? "Der Mailweg des Servers hat noch nie erfolgreich zugestellt." : `Der Mailweg des Servers hat seit ${alterText(jetzt - erfolg)} nichts mehr erfolgreich zugestellt (erwartet täglich).`, { bestaetigung: 4 }));
    }
  } else {
    aus.push(befund("alarmweg:server-trockenlauf", "hinweis", "Der Alarmlauf auf dem Server arbeitet im Trockenlauf: Es gehen keine Mails hinaus."));
  }
  return aus;
}

/* ------------------------------------------------------------ Lauf: Lenovo */

/**
 * Ein Lauf auf dem Lenovo.
 * @param {{abholungStatus:string, lageberichtDatei:string, zustandVerz:string, abruf?:"ok"|"fehler"|"keiner", timer?:string,
 *   erwartet?:boolean, jetzt?:number, g?:any, kanaele?:any[], senden?:boolean, probe?:boolean}} o
 */
export async function lenovoLauf({ abholungStatus, lageberichtDatei, zustandVerz, abruf = "keiner", timer = "unbekannt", erwartet = false,
  jetzt = Date.now(), g = GRENZEN, kanaele = [], senden = false, probe = false }) {
  await mkdir(zustandVerz, { recursive: true, mode: 0o700 });
  const zDatei = path.join(zustandVerz, "zustand.json");
  const gel = await zustandLesen(zDatei);
  let z = gel.zustand;
  const abholung = await statusLesen(abholungStatus);
  const lagebericht = await statusLesen(lageberichtDatei);
  // Stille Eigenprüfung der lokalen Kanäle (ohne sichtbare Meldung): ein ausgefallener Weg fällt auf, bevor er gebraucht wird.
  if (senden || probe) {
    for (const k of kanaele) {
      if (typeof k.pruefen !== "function") continue;
      let r;
      try { r = await k.pruefen(); } catch { r = { ok: false, klasse: "fehler" }; }
      z = kanalVermerken(z, k.name, r && r.ok === true, jetzt, r && r.klasse);
    }
  }
  const befunde = lenovoBefunde({ abholung, lagebericht, abruf, timer: timer === "aktiv" ? "aktiv" : timer === "aus" ? "aus" : "unbekannt", erwartet }, jetzt, g);
  if (gel.verworfen) befunde.push(befund("alarmweg:zustand-unlesbar", "warnung", "Der Zustand des Sicherungsalarms war nicht lesbar und wurde neu begonnen; bereits gemeldete Störungen können erneut gemeldet werden."));
  befunde.push(...kanalBefunde(z, g));
  z.lauf += 1;
  const e = entprellen(befunde, z, jetzt, g);
  z = e.zustand;
  let rc = 0;
  let ok = null;
  if ((e.faellig.length || probe) && kanaele.length && (senden || probe)) {
    const kurz = e.faellig.length ? e.faellig.filter((f) => f.art !== "behoben").slice(0, 3).map((f) => f.text).join(" ") || "Störung behoben." : "Probemeldung, kein Störfall.";
    const n = { ...nachrichtBauen({ faellig: e.faellig, offen: e.offen, kanaele: z.kanaele, jetzt, quelle: "lenovo", probe }), kurz };
    const r = await zustellen(kanaele, n, z, jetzt);
    z = r.zustand;
    ok = r.ok;
    if (r.ok) { if (!probe) z = zugestellt(z, e.faellig, jetzt); } else rc = 3;
  }
  z.zuletzt = jetzt;
  const bericht = {
    rolle: "lenovo", zeit: iso(jetzt), lauf: z.lauf, modus: senden ? "scharf" : "trocken",
    offen: e.offen.map((o) => ({ id: o.id, stufe: o.stufe, text: o.text, seit: iso(o.seit), meldbar: o.meldbar, gemeldet: z.befunde[o.id] ? z.befunde[o.id].gemeldetAm > 0 : o.gemeldet })),
    kanaele: Object.fromEntries(Object.entries(z.kanaele).map(([n, k]) => [n, { letzterErfolg: isoOderNull(k.letzterErfolg), fehlerFolge: k.fehlerFolge }])),
  };
  try {
    await schreibeAtomar(zDatei, JSON.stringify(z, null, 1) + "\n");
    await schreibeAtomar(path.join(zustandVerz, "betriebsstatus.json"), JSON.stringify(bericht, null, 1) + "\n");
    await schreibeAtomar(path.join(zustandVerz, "OFFEN.md"), offenMarkdown(bericht));
  } catch { rc = 4; }
  return { rc, befunde, offen: e.offen, faellig: e.faellig, zustand: z, zugestellt: ok, bericht };
}

function offenMarkdown(b) {
  const l = [`# Sicherungsalarm (Lenovo), Stand ${b.zeit}`, ""];
  if (!b.offen.length) l.push("Keine offenen Störungen.");
  for (const o of b.offen) l.push(`- [${STUFE_TEXT[o.stufe]}] ${o.text} (Kennung ${o.id}, seit ${o.seit}${o.gemeldet ? ", gemeldet" : ", noch nicht gemeldet"})`);
  l.push("", `Modus: ${b.modus}`);
  for (const [n, k] of Object.entries(b.kanaele)) l.push(`Meldeweg ${n}: letzter Erfolg ${k.letzterErfolg ?? "noch keiner"}, Fehler in Folge ${k.fehlerFolge}`);
  return l.join("\n") + "\n";
}

/* ------------------------------------------------------------ Tagesbericht-Text */

/** Zeilen für den Tagesbericht und den Betriebsstatus aus betriebsstatus.json. */
export async function tagesberichtZeilen(zustandVerz) {
  const st = await statusLesen(path.join(zustandVerz, "betriebsstatus.json"));
  if (st.zustand !== "ok") return ["Sicherungsalarm: Betriebsstatus nicht lesbar oder noch nie geschrieben (Alarmweg prüfen)."];
  const b = st.daten;
  const offen = Array.isArray(b.offen) ? b.offen : [];
  const zeilen = [`Sicherungsalarm (${anzeigeText(b.rolle, 10)}): Stand ${anzeigeText(b.zeit, 30)}, Modus ${anzeigeText(b.modus, 10)}, ${offen.length} offen.`];
  for (const o of offen.slice(0, 20)) zeilen.push(`  - [${anzeigeText(o.stufe, 10)}] ${anzeigeText(o.text)} (${anzeigeText(o.id, 120)})`);
  if (istObjekt(b.kanaele)) for (const [n, k] of Object.entries(b.kanaele)) {
    const kk = /** @type {any} */ (k);
    zeilen.push(`  Meldeweg ${anzeigeText(n, 12)}: letzter Erfolg ${anzeigeText(kk.letzterErfolg ?? "noch keiner", 30)}, Fehler in Folge ${Number(kk.fehlerFolge) || 0}`);
  }
  return zeilen;
}

// Nur im lesenden Tagesbericht. Ohne Schalter bleiben alle bisherigen Wege unverändert.
async function bezugLesen(verz, jetzt) {
  const fehler = { code: 2, zeilen: ["  Sicherungsbezug nicht auswertbar. Lokale Berichtsgrundlage klären."] };
  const datei = fileURLToPath(new URL("./sicherung-alarm/bezug/tagesbezug.py", import.meta.url));
  return new Promise((resolve) => {
    execFile("/usr/bin/python3", ["-I", "-B", "-S", datei, path.resolve(verz), iso(jetzt)],
      { timeout: 15000, maxBuffer: 33554432, encoding: "utf8", env: { PATH: "/usr/bin:/bin", LC_ALL: "C.UTF-8" } },
      async (err, stdout) => {
        if (err) return resolve(fehler);
        try {
          const b = JSON.parse(stdout);
          if (![0, 1, 2].includes(b.code) || !Array.isArray(b.zeilen) || b.zeilen.length !== 2 ||
              !b.zeilen.every(z => typeof z === "string" && z.length <= 280 && !/[\x00-\x1f\x7f]/.test(z))) { // eslint-disable-line no-control-regex
            return resolve(fehler);
          }
          if (Object.hasOwn(b, "monitoring")) {
            try {
              const { monitoringZeilen } = await import("./sicherung-alarm/monitoring-passiv.mjs");
              const z = monitoringZeilen(b.monitoring, jetzt);
              if (!Array.isArray(z) || !z.length || z.length > 16 ||
                  !z.every(s => typeof s === "string" && s.length <= 180 && !/[\x00-\x1f\x7f]/.test(s))) throw new Error(); // eslint-disable-line no-control-regex
              b.zeilen.push(...z);
            } catch {
              b.zeilen.push("  Monitoringbericht unvollständig oder ungültig. Zuordnung getrennt klären.");
              b.code = 2;
            }
          }
          // Nur freigegebene Zeilen an den Aufrufer geben.
          resolve({ code: b.code, zeilen: b.zeilen });
        } catch { resolve(fehler); }
      });
  });
}

/* ------------------------------------------------------------ Kommandozeile */

function argumente(argv) {
  const o = { _: [] };
  const mitWert = new Set(["status-verz", "zustand-verz", "an", "schluessel-modul", "abholung-status", "lagebericht", "abruf", "timer", "fenster", "post-modul", "jetzt", "lagebericht-ausgabe"]);
  const ohneWert = new Set(["senden", "probe", "schluessel-pflicht", "erwartet", "sicherungsbezug"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { o._.push(a); continue; }
    const n = a.slice(2);
    if (ohneWert.has(n)) o[n] = true;
    else if (mitWert.has(n) && i + 1 < argv.length && !argv[i + 1].startsWith("--")) o[n] = argv[++i];
    else return { fehler: `unbekanntes oder unvollständiges Argument: ${n.replace(/[^a-z-]/g, "")}` };
  }
  return o;
}

/**
 * @param {string[]} argv
 * @param {{env?: any, ausgabe?: (z:string)=>void, kanalfabrik?: any, jetzt?: number}} [o]
 */
export async function haupt(argv, { env = process.env, ausgabe = (z) => console.log(z), kanalfabrik = {}, jetzt = Date.now() } = {}) {
  const a = argumente(argv);
  if (a.fehler) { ausgabe(`Aufruf: ${a.fehler}`); return 2; }
  const befehl = a._[0];
  if (a.sicherungsbezug && (befehl !== "tagesbericht" || Object.keys(a).some(
      k => !["_", "zustand-verz", "sicherungsbezug"].includes(k)))) {
    ausgabe("Sicherungsbezug nur beim Tagesbericht mit --zustand-verz und ohne weitere Optionen.");
    return 2;
  }
  if (a.jetzt !== undefined) {
    const t = zeitMs(a.jetzt);
    if (t === null) { ausgabe("Aufruf: --jetzt muss eine UTC-Zeit der Form 2026-12-15T07:00:00Z sein."); return 2; }
    jetzt = t;
  }
  if (a._.length !== 1) { ausgabe("Aufruf: genau ein Befehl (server, lenovo, tagesbericht)."); return 2; }
  if (befehl === "server") {
    if (!a["status-verz"] || !a["zustand-verz"]) { ausgabe("Aufruf: --status-verz und --zustand-verz sind Pflicht."); return 2; }
    const senden = a.senden === true || a.probe === true;
    const an = a.an || env.ALARM_AN || "";
    let kanaele = [];
    if (senden) {
      const empfaenger = empfaengerListe(an);
      if (!empfaenger) { ausgabe(`Aufruf: Zum Senden sind 1 bis ${MAX_EMPFAENGER} gültige, kommagetrennte Empfängeradressen nötig (--an oder ALARM_AN).`); return 2; }
      kanaele = kanalfabrik.server ? kanalfabrik.server(empfaenger.join(",")) : [mailKanal({ an: empfaenger, modul: a["post-modul"] || env.ALARM_POST_MODUL })];
    }
    const r = await serverLauf({ statusVerz: a["status-verz"], zustandVerz: a["zustand-verz"], jetzt, kanaele, senden: a.senden === true, probe: a.probe === true,
      schluesselModul: a["schluessel-modul"] || null, schluesselPflicht: a["schluessel-pflicht"] === true, lageberichtDatei: a["lagebericht-ausgabe"] });
    ausgabe(`Sicherungsalarm Server: ${r.offen.length} offen, ${r.faellig.length} fällig, ${a.senden || a.probe ? (r.zugestellt === null ? "nichts zu senden" : r.zugestellt ? "zugestellt" : "NICHT zugestellt") : "Trockenlauf"}.`);
    return r.rc;
  }
  if (befehl === "lenovo") {
    if (!a["abholung-status"] || !a.lagebericht || !a["zustand-verz"]) { ausgabe("Aufruf: --abholung-status, --lagebericht und --zustand-verz sind Pflicht."); return 2; }
    const abruf = a.abruf || "keiner";
    if (!["ok", "fehler", "keiner"].includes(abruf)) { ausgabe("Aufruf: --abruf ok|fehler|keiner."); return 2; }
    const fenster = a.fenster || "auto";
    if (!["auto", "aus"].includes(fenster)) { ausgabe("Aufruf: --fenster auto|aus."); return 2; }
    const verz = a["zustand-verz"];
    const kanaele = kanalfabrik.lenovo ? kanalfabrik.lenovo(verz) : [dateiKanal({ verz }), ...(fenster === "auto" ? [fensterKanal()] : [])];
    const r = await lenovoLauf({ abholungStatus: a["abholung-status"], lageberichtDatei: a.lagebericht, zustandVerz: verz, abruf, timer: a.timer || "unbekannt",
      erwartet: a.erwartet === true, jetzt, kanaele, senden: true, probe: a.probe === true });
    ausgabe(`Sicherungsalarm Lenovo: ${r.offen.length} offen, ${r.faellig.length} fällig, ${r.zugestellt === null ? "nichts zu senden" : r.zugestellt ? "zugestellt" : "NICHT zugestellt"}.`);
    return r.rc;
  }
  if (befehl === "tagesbericht") {
    if (!a["zustand-verz"]) { ausgabe("Aufruf: --zustand-verz ist Pflicht."); return 2; }
    for (const z of await tagesberichtZeilen(a["zustand-verz"])) ausgabe(z);
    if (a.sicherungsbezug) {
      const bezug = await bezugLesen(a["zustand-verz"], jetzt);
      for (const z of bezug.zeilen) ausgabe(z);
      return bezug.code;
    }
    return 0;
  }
  ausgabe("Aufruf: Befehl server, lenovo oder tagesbericht.");
  return 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  haupt(process.argv.slice(2)).then((c) => { process.exitCode = c; }, () => { console.error("Sicherungsalarm: unerwarteter Fehler."); process.exitCode = 2; });
}
