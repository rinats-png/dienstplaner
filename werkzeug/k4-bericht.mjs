#!/usr/bin/env node
/* ==========================================================================
   K4-P1: SCHWÄRZUNGS-WRAPPER für K4-Berichte — Positivliste, keine Klarnamen im Bericht

   Zweck: Ausgaben der K4-Werkzeuge (Bestandsverifikation, Migrationsprobe, Abgleich, Startprotokoll) nennen Raumschlüssel,
   Pfade und Fehlertexte. Bevor so ein Bericht den lokalen Rechner verlässt, läuft er durch diesen Wrapper. Der Wrapper
   ÜBERNIMMT NIE Text aus der Eingabe, sondern BAUT den Bericht aus festen Wörtern, begrenzten Ganzzahlen, stabilen
   Raum-Aliassen (R01, R02, …) und Fehlerklassen. Jede Zeile, die keiner Zeile der Positivliste entspricht, wird zu
   `[ENTFERNT]` (ohne jede Angabe aus der Zeile).

   Quellen (je eine Positivliste, Werkzeug in Klammern)
     betriebskennungen  Ausgabe von deploy/betriebskennungen-pruefen.mjs
     migrationsprobe    Ausgabe von deploy/migrationsprobe-lokal.mjs
     abgleich           Ausgabe von deploy/deploy-abgleich.mjs (stdout und stderr zusammen)
     startprotokoll     Startprotokoll des Servers (server.mjs; nur die Zeilen mit Zahlen und Stufenwörtern)

   Was es tut
   - Raumschlüssel -> Alias `R01`, `R02`, … stabil über alle Läufe und Quellen. Die Zuordnung Raumschlüssel -> Alias liegt NUR
     lokal in einer Datei (`--zuordnung <Datei>`, Modus 600, außerhalb des Repositorys, kein Link, dem aufrufenden Benutzer
     gehörend). Sie wird vor der Ausgabe gespeichert (jeder genannte Alias ist auflösbar) und nie ausgegeben.
   - Fehlertexte werden auf eine Klasse gekürzt (DATEI_FEHLT, ZUGRIFF_VERWEIGERT, FORMAT, ZEITGRENZE, NETZ, SPERRE, SONSTIGE).
   - Pfade (Daten-, Sicherungs- und Dateipfade), Mailadressen und Ziffernfolgen von mehr als 7 Stellen kommen nie durch:
     Ganzzahlen werden nur bis 7 Stellen angenommen, sonst entfällt die ganze Zeile.
   - Zeile ohne Treffer -> `[ENTFERNT]`; am Ende zählt der Bericht ENTFERNT-Zeilen und davon die mit Stufenwort
     (WARNUNG, FEHLER, KRITISCH), damit eine entfernte Warnung nicht unsichtbar bleibt.
   - Zweite, unabhängige Schicht (Ausgabeprüfung): Jede Zeile des fertigen Berichts muss aus Wörtern des festen Vokabulars,
     Ganzzahlen (bis 7 Stellen), Zahlenfolgen `nP/nA/nE` und Aliassen `Rnn` bestehen; sonst gibt es KEINEN Bericht (Exit 1,
     auf stdout nur ein festes Wort).
   - Bestimmt: gleiche Eingabe und gleiche Zuordnung, gleicher Bericht (keine Uhrzeit).

   Was es nie tut
   - Nichts außer der Zuordnungsdatei schreiben; kein Netz, kein Kindprozess, keine Umgebungsvariable lesen.
   - Eingabetext in einer Fehlermeldung wiedergeben (alle Meldungen auf stderr sind feste Wörter).

   Grenzen, die zu wissen sind
   - Die Schwärzung ist nur so gut wie die Positivliste: Eine NEUE Ausgabezeile eines Werkzeugs erscheint zunächst als
     `[ENTFERNT]`; sie in die Liste aufzunehmen ist eine Änderung mit Review.
   - Der Wrapper erkennt keine Klarnamen an sich. Er verhindert sie, indem kein Freitext durchkommt. Ein Raumschlüssel
     erscheint nie; ein Alias verrät nur, dass es einen Raum gibt (und über die Zuordnung, welcher).
   - Zahlen (Anzahlen von Räumen, Betrieben, Personen, Zeilen) bleiben im Bericht: sie sind die Aussage des Berichts.
   - Eingabe höchstens 1 MiB, 5000 Zeilen, 2000 Zeichen je Zeile; darüber entfällt die Zeile (`[ENTFERNT]`).

   Aufruf:
     <Werkzeug> 2>&1 | node werkzeug/k4-bericht.mjs <Quelle> --zuordnung <Datei> [--exit <0..255>] [--datei <Eingabe>]
   Ohne `--datei` liest der Wrapper die Standardeingabe. `--exit` trägt den Exit-Code des Werkzeugs in den Bericht ein.
   Ausgang: 0 Bericht erzeugt · 1 Ausgabeprüfung hat abgelehnt oder Eingabe leer (kein Bericht) · 2 Aufruf · 3 Zuordnung abgelehnt.
   Tests: pruefungen/k4-bericht.test.js.
   ========================================================================== */
import { closeSync, existsSync, fsyncSync, lstatSync, openSync, readFileSync, realpathSync, renameSync, unlinkSync, writeSync, chmodSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/* ------------------------------ Festlegungen ------------------------------------------------------------------- */
export const FASSUNG = 1;
export const ENTFERNT = "[ENTFERNT]";
export const QUELLEN = Object.freeze(["betriebskennungen", "migrationsprobe", "abgleich", "startprotokoll"]);
export const GRENZEN = Object.freeze({ maxBytes: 1048576, maxZeilen: 5000, maxZeilenlaenge: 2000, maxStellen: 7 });
export const FEHLERKLASSEN = Object.freeze(["DATEI_FEHLT", "ZUGRIFF_VERWEIGERT", "FORMAT", "ZEITGRENZE", "NETZ", "SPERRE", "SONSTIGE"]);

/** Ganzzahl, höchstens 7 Stellen (längere Ziffernfolgen sind Kennungen, Nummern oder Zeitstempel und kommen nie durch). */
const Z = "(\\d{1,7})";
const TYPEN = "(?:string|number|kein-objekt|undefined|object|boolean|bigint|symbol|function)";
const VERTEILUNG = `(?:-|${TYPEN}=\\d{1,7}(?:, ${TYPEN}=\\d{1,7})*)`;
const ZAHLEN_BETRIEB = "\\d{1,7}P/\\d{1,7}A/\\d{1,7}E";
const ZAHLEN_LISTE = `(?:${ZAHLEN_BETRIEB})(?:,${ZAHLEN_BETRIEB})*`;
const STUFE = "(?:WARNUNG|FEHLER|KRITISCH)";
const STUFENWORT_AM_ANFANG = new RegExp(`^\\s*${STUFE}\\b`);

/** Kürzt einen Fehlertext auf eine feste Klasse. Gibt nie Text der Eingabe zurück. */
export function fehlerKlasse(/** @type {unknown} */ text) {
  const t = String(text).slice(0, GRENZEN.maxZeilenlaenge);
  if (/ENOENT|no such file/i.test(t)) return "DATEI_FEHLT";
  if (/EACCES|EPERM|permission/i.test(t)) return "ZUGRIFF_VERWEIGERT";
  if (/JSON|Syntax|Unexpected token|parse/i.test(t)) return "FORMAT";
  if (/Frist|timeout|timed out|abort|Zeitgrenze|ETIMEDOUT/i.test(t)) return "ZEITGRENZE";
  if (/ECONN|fetch failed|ENOTFOUND|EAI_AGAIN|socket|network/i.test(t)) return "NETZ";
  if (/Sperre|lock|EBUSY|EEXIST/i.test(t)) return "SPERRE";
  return "SONSTIGE";
}

/* ------------------------------ Zuordnung Raumschlüssel -> Alias ------------------------------------------------ */
export class ZuordnungFehler extends Error {}
const ALIAS_MUSTER = /^R\d{2,4}$/;

export class Zuordnung {
  /** @param {Array<[string, string]>} [eintraege] */
  constructor(eintraege = []) {
    /** @type {Map<string, string>} Map statt Objekt: ein Raum namens `__proto__` ist ein gewöhnlicher Schlüssel. */
    this.karte = new Map(eintraege);
    this.geaendert = false;
    /** @type {Set<string>} Aliasse, die in diesem Lauf genannt wurden. */
    this.genutzt = new Set();
    this.naechste = 1 + Math.max(0, ...[...this.karte.values()].map((a) => Number(a.slice(1))));
  }
  /** Stabiler Alias; neue Räume bekommen den nächsten freien Alias. @param {string} schluessel */
  alias(schluessel) {
    const vorhanden = this.karte.get(schluessel);
    if (vorhanden) { this.genutzt.add(vorhanden); return vorhanden; }
    if (this.naechste > 9999) throw new ZuordnungFehler("ZU_VIELE_RAEUME");
    const a = `R${String(this.naechste++).padStart(2, "0")}`;
    this.karte.set(schluessel, a);
    this.genutzt.add(a);
    this.geaendert = true;
    return a;
  }
  /** Zahl der in diesem Lauf genannten Räume (nicht der gespeicherten). */
  get anzahl() { return this.genutzt.size; }
}

/** Pfad der Zuordnung prüfen: absolut auflösbar, Elternordner vorhanden, NICHT im Repository. @returns {string} */
export function zuordnungPfad(/** @type {string} */ angabe) {
  if (typeof angabe !== "string" || !angabe || angabe.includes("\0")) throw new ZuordnungFehler("PFAD");
  const abs = path.resolve(angabe);
  let eltern;
  try { eltern = realpathSync(path.dirname(abs)); } catch { throw new ZuordnungFehler("ORDNER_FEHLT"); }
  const ziel = path.join(eltern, path.basename(abs));
  const rel = path.relative(realpathSync(WURZEL), ziel);
  if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))) throw new ZuordnungFehler("IM_REPOSITORY");
  // Auch in jedem anderen Arbeitsbaum (Ordner mit .git) liegt die Zuordnung nicht: dort könnte sie committet werden.
  for (let d = eltern; ; d = path.dirname(d)) {
    if (existsSync(path.join(d, ".git"))) throw new ZuordnungFehler("IM_REPOSITORY");
    if (path.dirname(d) === d) break;
  }
  return ziel;
}

/** Lädt die Zuordnung; eine fehlende Datei ergibt eine leere. Verweigert Link, falschen Besitzer und Modus mit Gruppen-/Weltrechten. */
export function zuordnungLaden(/** @type {string} */ ziel) {
  let st;
  try { st = lstatSync(ziel); } catch (e) {
    if (/** @type {any} */ (e)?.code === "ENOENT") return new Zuordnung();
    throw new ZuordnungFehler("LESEN");
  }
  if (!st.isFile()) throw new ZuordnungFehler("KEINE_DATEI");   // auch Link (lstat)
  if (process.platform !== "win32") {
    if ((st.mode & 0o077) !== 0) throw new ZuordnungFehler("MODUS");
    if (typeof process.getuid === "function" && st.uid !== process.getuid()) throw new ZuordnungFehler("BESITZER");
  }
  let roh;
  try { roh = JSON.parse(readFileSync(ziel, "utf8")); } catch { throw new ZuordnungFehler("FORMAT"); }
  if (!roh || roh.fassung !== 1 || !Array.isArray(roh.raeume)) throw new ZuordnungFehler("FORMAT");
  const aliasse = new Set(), schluessel = new Set();
  for (const e of roh.raeume) {
    if (!Array.isArray(e) || e.length !== 2 || typeof e[0] !== "string" || typeof e[1] !== "string"
      || !ALIAS_MUSTER.test(e[1]) || aliasse.has(e[1]) || schluessel.has(e[0])) throw new ZuordnungFehler("FORMAT");
    aliasse.add(e[1]); schluessel.add(e[0]);
  }
  return new Zuordnung(roh.raeume);
}

/** Speichert atomar mit Modus 600 (Temporärdatei im selben Ordner, `wx`, dann umbenennen). */
export function zuordnungSpeichern(/** @type {string} */ ziel, /** @type {Zuordnung} */ z) {
  if (!z.geaendert) return;
  const tmp = `${ziel}.${process.pid}.tmp`;
  let fd;
  try {
    fd = openSync(tmp, "wx", 0o600);
    writeSync(fd, JSON.stringify({ fassung: 1, raeume: [...z.karte.entries()] }) + "\n");
    fsyncSync(fd); closeSync(fd); fd = undefined;
    renameSync(tmp, ziel);
    if (process.platform !== "win32") chmodSync(ziel, 0o600);
  } catch {
    if (fd !== undefined) try { closeSync(fd); } catch { /* schon zu */ }
    try { unlinkSync(tmp); } catch { /* war nicht angelegt */ }
    throw new ZuordnungFehler("SCHREIBEN");
  }
}

/* ------------------------------ Positivlisten ------------------------------------------------------------------- */
/** @typedef {{ re: RegExp, bau: (m: RegExpMatchArray, z: Zuordnung) => string | { zaehle: string } }} Regel */

/** Die Ablageschicht meldet beim ersten Zugriff ihre Wurzel (server/lib/ablage.mjs); der Pfad kommt nie durch. */
const ABLAGE_ZEILE = { re: /^Ablage: Dateien unter .+$/, bau: () => "Ablage: Dateien unter [PFAD ENTFERNT]" };

/** @type {Regel[]} */
const BETRIEBSKENNUNGEN = [
  ABLAGE_ZEILE,
  { re: /^ABBRUCH Isolation$/, bau: () => "ABBRUCH Isolation" },
  { re: new RegExp(`^(OK {5}|NO-GO {2})(.+?): ${Z} Betrieb\\(e\\), typeof id: (${VERTEILUNG})$`),
    bau: (m, z) => `${m[1].startsWith("OK") ? "OK" : "NO-GO"} ${z.alias(m[2])}: ${m[3]} Betrieb(e), typeof id: ${m[4]}` },
  { re: /^FEHLER (.+?): nicht lesbar \((.*)\)$/, bau: (m, z) => `FEHLER ${z.alias(m[1])}: nicht lesbar, Fehlerklasse ${fehlerKlasse(m[2])}` },
  { re: /^FEHLER (.+?): keine Betriebsliste$/, bau: (m, z) => `FEHLER ${z.alias(m[1])}: keine Betriebsliste` },
  { re: new RegExp(`^BETRIEBSKENNUNGEN: ${Z} Raum/Räume gelesen, alle Kennungen Zeichenketten$`),
    bau: (m) => `BETRIEBSKENNUNGEN: ${m[1]} Raum/Räume gelesen, alle Kennungen Zeichenketten` },
  { re: new RegExp(`^BETRIEBSKENNUNGEN: ${Z} Raum/Räume gelesen, ${Z} Befund\\(e\\) — NO-GO für den Wechsel bis zur Entscheidung$`),
    bau: (m) => `BETRIEBSKENNUNGEN: ${m[1]} Raum/Räume gelesen, ${m[2]} Befund(e), NO-GO für den Wechsel bis zur Entscheidung` },
  { re: new RegExp(`^BETRIEBSKENNUNGEN: ${Z} Raum/Räume gelesen, nichts belegt$`),
    bau: (m) => `BETRIEBSKENNUNGEN: ${m[1]} Raum/Räume gelesen, nichts belegt` },
];

const PROBE_KOPF = "^(BESTANDEN {6}|FEHLGESCHLAGEN ) (.+?)(?: \\[Betrieb (\\d{1,7})/(\\d{1,7})\\])?: ";
/** @param {RegExpMatchArray} m @param {Zuordnung} z */
const probeKopf = (m, z) => {
  const betrieb = m[3] !== undefined ? ` [Betrieb ${m[3]}/${m[4]}]` : "";
  return `${m[1].startsWith("BESTANDEN") ? "BESTANDEN" : "FEHLGESCHLAGEN"} ${z.alias(m[2])}${betrieb}: `;
};
/** @param {string | undefined} rest */
const probeRest = (rest) => (rest && rest.trim() ? ` Fehlerklasse ${fehlerKlasse(rest)}` : "");

/** @type {Regel[]} */
const MIGRATIONSPROBE = [
  ABLAGE_ZEILE,
  { re: /^ABBRUCH Isolation$/, bau: () => "ABBRUCH Isolation" },
  { re: new RegExp(`^Räume \\(kern:\\): ${Z} · Altform bestand:: ${Z}$`), bau: (m) => `Räume (kern:): ${m[1]} · Altform bestand:: ${m[2]}` },
  { re: new RegExp(`^MIGRATIONSPROBE: ${Z}/${Z}$`), bau: (m) => `MIGRATIONSPROBE: ${m[1]}/${m[2]}` },
  { re: new RegExp(`${PROBE_KOPF}lesbar \\(mindestens ein Betrieb in der Ablage\\)(?: kein Betrieb)?$`),
    bau: (m, z) => `${probeKopf(m, z)}lesbar (mindestens ein Betrieb in der Ablage), kein Betrieb` },
  { re: new RegExp(`${PROBE_KOPF}lesbar über die API \\(200\\), ${Z} Betrieb\\(e\\) \\[(${ZAHLEN_LISTE})\\] HTTP (\\d{3})$`),
    bau: (m, z) => `${probeKopf(m, z)}lesbar über die API (200), ${m[5]} Betrieb(e) [${m[6]}] HTTP ${m[7]}` },
  { re: new RegExp(`${PROBE_KOPF}lesbar über die API \\(200\\)(?: (.*))?$`),
    bau: (m, z) => `${probeKopf(m, z)}lesbar über die API (200)${probeRest(m[5])}` },
  { re: new RegExp(`${PROBE_KOPF}unveränderter Schreibzyklus geschrieben \\(PUT 200\\), Inhalt gleich( \\(nur Schlüsselreihenfolge anders\\))? `
      + "PUT (\\d{3}): (geschrieben, Inhalt gleich|geschrieben, Inhalt UNGLEICH|nicht geschrieben \\(Kandidat lehnt ab\\)|Schreiben fehlgeschlagen)(?: (.*))?$"),
    bau: (m, z) => `${probeKopf(m, z)}unveränderter Schreibzyklus geschrieben (PUT 200), Inhalt gleich${m[5] ? " (nur Schlüsselreihenfolge anders)" : ""}`
      + ` PUT ${m[6]}: ${m[7]}${probeRest(m[8])}` },
  { re: new RegExp(`${PROBE_KOPF}unveränderter Schreibzyklus(?: (.*))?$`),
    bau: (m, z) => `${probeKopf(m, z)}unveränderter Schreibzyklus${probeRest(m[5])}` },
];

const ABGLEICH_PFADZEILE = /^(fehlend|abweichend|nach dem Start geändert|nach dem Start entfernt): .+$/;
const ABGLEICH_SCHLUESSEL = ["abweichend", "fehlend", "gleich", "nachStart", "ok", "ausgelassen"];
/** @type {Regel[]} */
const ABGLEICH = [
  { re: /^\{.*\}$/, bau: (m) => {
    let j;
    try { j = JSON.parse(m[0]); } catch { return ENTFERNT; }
    if (!j || typeof j !== "object" || Array.isArray(j)) return ENTFERNT;
    const k = Object.keys(j).sort();
    if (k.length !== ABGLEICH_SCHLUESSEL.length || k.join(",") !== [...ABGLEICH_SCHLUESSEL].sort().join(",")) return ENTFERNT;
    for (const n of ["gleich", "abweichend", "fehlend", "nachStart", "ausgelassen"]) {
      if (!Number.isSafeInteger(j[n]) || j[n] < 0 || String(j[n]).length > GRENZEN.maxStellen) return ENTFERNT;
    }
    if (typeof j.ok !== "boolean") return ENTFERNT;
    return `Abgleich: gleich=${j.gleich} abweichend=${j.abweichend} fehlend=${j.fehlend} nachStart=${j.nachStart} ausgelassen=${j.ausgelassen} ok=${j.ok ? "ja" : "nein"}`;
  } },
  { re: ABGLEICH_PFADZEILE, bau: (m) => ({ zaehle: m[1] }) },
];

const BEREICHE = "(?:Konto-Widerrufbuch|Widerrufbuch|Verlustbuch|Löschbuch|Sicherungsschlüssel|Zustandsverzeichnis|Rücksprungprüfung des Zustands|Rücksprung des Zustands|NODE_ENV)";
/** @type {Regel[]} */
const STARTPROTOKOLL = [
  ABLAGE_ZEILE,
  { re: new RegExp(`^Herkunft: X-Forwarded-For wird von ${Z} vertrauten Einträgen angenommen\\.$`),
    bau: (m) => `Herkunft: X-Forwarded-For wird von ${m[1]} vertrauten Einträgen angenommen` },
  { re: /^Ablagesperre: veraltete Sperre eines beendeten Prozesses übernommen$/, bau: () => "Ablagesperre: veraltete Sperre eines beendeten Prozesses übernommen" },
  { re: new RegExp(`^Schreibhalt: Kanal bereit \\(höchstens ${Z} ms je Halt\\)$`), bau: (m) => `Schreibhalt: Kanal bereit (höchstens ${m[1]} ms je Halt)` },
  { re: new RegExp(`^Widerrufbuch: ${Z} Einträge, ${Z} aus der Ablage eingesammelt, ${Z} in der Ablage nachgezogen, ${Z} Marken, ${Z} Regime-Marken angelegt$`),
    bau: (m) => `Widerrufbuch: ${m[1]} Einträge, ${m[2]} aus der Ablage eingesammelt, ${m[3]} in der Ablage nachgezogen, ${m[4]} Marken, ${m[5]} Regime-Marken angelegt` },
  { re: new RegExp(`^Konto-Widerrufbuch: ${Z} gesperrte Konten, ${Z} entzogene Beziehungen, ${Z} aus der Ablage eingesammelt, ${Z} in der Ablage nachgezogen, ${Z} Läufe angehoben`
      + `; Faktoren: ${Z} Pflicht, ${Z} nach Rücksprung gesperrt, ${Z} verbrauchte Wiederherstellungscodes, ${Z} Faktoren nachgezogen`
      + `; Passwörter: ${Z} abgelöste im Buch, ${Z} in der Ablage zurückgesetzt$`),
    bau: (m) => `Konto-Widerrufbuch: ${m[1]} gesperrte Konten, ${m[2]} entzogene Beziehungen, ${m[3]} aus der Ablage eingesammelt, ${m[4]} in der Ablage nachgezogen, ${m[5]} Läufe angehoben`
      + `; Faktoren: ${m[6]} Pflicht, ${m[7]} nach Rücksprung gesperrt, ${m[8]} verbrauchte Wiederherstellungscodes, ${m[9]} Faktoren nachgezogen`
      + `; Passwörter: ${m[10]} abgelöste im Buch, ${m[11]} in der Ablage zurückgesetzt` },
  { re: new RegExp(`^Löschbuch: ${Z} Räume geprüft, ${Z} Löschungen nach Wiederherstellung angewandt$`),
    bau: (m) => `Löschbuch: ${m[1]} Räume geprüft, ${m[2]} Löschungen nach Wiederherstellung angewandt` },
  { re: new RegExp(`^Verlustbuch: ${Z} eingelöste Fälle geprüft, kein Befund(?:, ${Z} unlesbare Zeilen)?$`),
    bau: (m) => `Verlustbuch: ${m[1]} eingelöste Fälle geprüft, kein Befund${m[2] !== undefined ? `, ${m[2]} unlesbare Zeilen` : ""}` },
  { re: /^Sicherungsschlüssel: Zustandsverzeichnis nutzbar(?: \(.*\))?$/, bau: () => "Sicherungsschlüssel: Zustandsverzeichnis nutzbar" },
  { re: new RegExp(`^Löschlauf: ${Z} Testräume geprüft, ${Z} gelöscht, ${Z} Fehler$`), bau: (m) => `Löschlauf: ${m[1]} Testräume geprüft, ${m[2]} gelöscht, ${m[3]} Fehler` },
  { re: /^Löschlauf: übersprungen, ein anderer läuft noch$/, bau: () => "Löschlauf: übersprungen, ein anderer läuft noch" },
  { re: /^Löschlauf: abgeschaltet \(CENTRIC_AUFRAEUMEN=aus\)$/, bau: () => "Löschlauf: abgeschaltet (CENTRIC_AUFRAEUMEN=aus)" },
  { re: /^Hintergrund: alle Arbeiten abgeschlossen$/, bau: () => "Hintergrund: alle Arbeiten abgeschlossen" },
  { re: /^CENTRIC läuft auf Port (\d{1,5}), Daten: .+$/, bau: (m) => `CENTRIC läuft auf Port ${m[1]}, Daten: [PFAD ENTFERNT]` },
  /* Warnungen und Fehler der bekannten Bereiche behalten Stufe und Bereich, aber nie den Text (er nennt Gründe, Räume, Pfade). */
  { re: new RegExp(`^(${STUFE}) (${BEREICHE})\\b.*$`), bau: (m) => `${m[1]} ${m[2]}: [Text gekürzt]` },
];

/** @type {Record<string, Regel[]>} */
const LISTEN = { betriebskennungen: BETRIEBSKENNUNGEN, migrationsprobe: MIGRATIONSPROBE, abgleich: ABGLEICH, startprotokoll: STARTPROTOKOLL };

/* ------------------------------ Ausgabeprüfung (zweite, unabhängige Schicht) ------------------------------------ */
/** Alle festen Wörter, die ein Bericht enthalten darf. Alles andere ist eine Verletzung. */
export const VOKABULAR = Object.freeze(new Set([
  // Kopf und Fuß
  "K4-BERICHT", "Fassung", "Quelle", "Exit", "Zeilen", "davon", "ENTFERNT", "mit", "Stufenwort", "Räume", "Pfadzeilen", "Fehlerklasse",
  "betriebskennungen", "migrationsprobe", "abgleich", "startprotokoll",
  ...FEHLERKLASSEN,
  "Text", "gekürzt",
  // Betriebskennungen
  "ABBRUCH", "Isolation", "OK", "NO-GO", "FEHLER", "nicht", "lesbar", "keine", "Betriebsliste", "Betrieb(e)", "typeof", "id", "-",
  "string", "number", "kein-objekt", "undefined", "object", "boolean", "bigint", "symbol", "function",
  "BETRIEBSKENNUNGEN", "Raum", "Räume", "gelesen", "alle", "Kennungen", "Zeichenketten", "Befund(e)", "für", "den", "Wechsel", "bis", "zur", "Entscheidung", "nichts", "belegt",
  // Migrationsprobe
  "kern", "Altform", "bestand", "MIGRATIONSPROBE", "BESTANDEN", "FEHLGESCHLAGEN", "Betrieb",
  "mindestens", "ein", "in", "der", "Ablage", "kein", "über", "die", "API", "200", "HTTP",
  "unveränderter", "Schreibzyklus", "geschrieben", "PUT", "Inhalt", "gleich", "UNGLEICH", "nur", "Schlüsselreihenfolge", "anders",
  "Kandidat", "lehnt", "ab", "Schreiben", "fehlgeschlagen",
  // Abgleich
  "Abgleich", "abweichend", "fehlend", "nachStart", "ausgelassen", "ok", "ja", "nein", "nach", "dem", "Start", "geändert", "entfernt",
  // Startprotokoll
  "Herkunft", "X-Forwarded-For", "wird", "von", "vertrauten", "Einträgen", "angenommen", "Ablagesperre", "veraltete", "Sperre", "eines", "beendeten", "Prozesses", "übernommen",
  "Schreibhalt", "Kanal", "bereit", "höchstens", "ms", "je", "Halt",
  "Widerrufbuch", "Einträge", "aus", "eingesammelt", "in", "nachgezogen", "Marken", "Regime-Marken", "angelegt",
  "Konto-Widerrufbuch", "gesperrte", "Konten", "entzogene", "Beziehungen", "Läufe", "angehoben", "Faktoren", "Pflicht", "gesperrt", "Rücksprung",
  "verbrauchte", "Wiederherstellungscodes", "Passwörter", "abgelöste", "im", "Buch", "zurückgesetzt",
  "Löschbuch", "geprüft", "Löschungen", "Wiederherstellung", "angewandt", "Verlustbuch", "eingelöste", "Fälle", "Befund", "unlesbare",
  "Sicherungsschlüssel", "Zustandsverzeichnis", "nutzbar", "Löschlauf", "Testräume", "gelöscht", "Fehler", "übersprungen", "ein", "anderer", "läuft", "noch",
  "abgeschaltet", "CENTRIC_AUFRAEUMEN", "aus", "Hintergrund", "alle", "Dateien", "unter", "Arbeiten", "abgeschlossen", "CENTRIC", "auf", "Port", "Daten", "PFAD",
  "WARNUNG", "KRITISCH", "des", "Zustands", "Rücksprungprüfung", "NODE_ENV",
]));
const SEPARATOR = /[\s,:;[\]/=·—]+/;
const ALIAS_TOKEN = /^R\d{2,4}$/;
const ZAHL_TOKEN = /^\d{1,7}$/;
const ZAHLEN_TOKEN = /^\d{1,7}[PAE]$/;

/** Prüft jede Zeile des fertigen Berichts gegen das feste Vokabular. @returns {boolean} true nur, wenn alles zulässig ist. */
export function ausgabeErlaubt(/** @type {string[]} */ zeilen) {
  for (const zeile of zeilen) {
    if (zeile.length > GRENZEN.maxZeilenlaenge || /[^\x20-\x7eÄÖÜäöüß·—]/.test(zeile)) return false;
    for (const roh of zeile.split(SEPARATOR)) {
      // Klammer und Schlusspunkt gehören zur Satzzeichnung, nicht zum Wort ("(200)" -> "200", "Betrieb(e)" bleibt).
      let t = roh.replace(/\.$/, "").replace(/^\(+/, "");
      if (!t.includes("(")) t = t.replace(/\)+$/, "");
      if (!t) continue;
      if (VOKABULAR.has(t) || ALIAS_TOKEN.test(t) || ZAHL_TOKEN.test(t) || ZAHLEN_TOKEN.test(t)) continue;
      return false;
    }
  }
  return true;
}

/* ------------------------------ Schwärzen ----------------------------------------------------------------------- */
/**
 * @param {string} quelle eine aus QUELLEN
 * @param {string} text   Ausgabe des Werkzeugs
 * @param {Zuordnung} zuordnung
 * @returns {{ zeilen: string[], entfernt: number, entferntMitStufe: number, raeume: number }}
 */
export function schwaerzen(quelle, text, zuordnung) {
  const regeln = Object.hasOwn(LISTEN, quelle) ? LISTEN[quelle] : null;
  if (!regeln) throw new Error("QUELLE");
  const roh = String(text).replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  const eingabe = roh === "" ? [] : roh.split("\n");
  /** @type {string[]} */ const zeilen = [];
  /** @type {Record<string, number>} */ const zaehler = Object.create(null);
  let entfernt = 0, entferntMitStufe = 0;
  eingabe.forEach((zeile, i) => {
    const zu = i >= GRENZEN.maxZeilen || zeile.length > GRENZEN.maxZeilenlaenge;
    const rein = zu ? "" : zeile.trimEnd();
    if (!zu && rein.trim() === "") return;   // Leerzeilen tragen nichts und werden still ausgelassen
    let ergebnis = null;
    if (!zu) {
      for (const r of regeln) {
        const m = rein.match(r.re);
        if (m) { ergebnis = r.bau(m, zuordnung); break; }
      }
    }
    if (ergebnis === null || ergebnis === ENTFERNT) {
      entfernt++;
      if (STUFENWORT_AM_ANFANG.test(zeile.slice(0, 64))) entferntMitStufe++;
      zeilen.push(ENTFERNT);
    } else if (typeof ergebnis === "string") zeilen.push(ergebnis);
    else zaehler[ergebnis.zaehle] = (zaehler[ergebnis.zaehle] || 0) + 1;
  });
  const pfad = Object.keys(zaehler);
  if (pfad.length) {
    zeilen.push(`Pfadzeilen: ${["fehlend", "abweichend", "nach dem Start geändert", "nach dem Start entfernt"]
      .map((k) => `${k}=${zaehler[k] || 0}`).join(" ")}`);
  }
  return { zeilen, entfernt, entferntMitStufe, raeume: zuordnung.anzahl };
}

/**
 * Baut den fertigen Bericht (Kopf, Zeilen, Fuß) und prüft ihn. Wirft bei Verstoß (kein Bericht).
 * @param {string} quelle @param {string} text @param {Zuordnung} zuordnung @param {{ exit?: number | null }} [optionen]
 * @returns {{ bericht: string, zeilen: string[], entfernt: number, entferntMitStufe: number }}
 */
export function berichtBauen(quelle, text, zuordnung, optionen = {}) {
  const r = schwaerzen(quelle, text, zuordnung);
  if (r.zeilen.length === 0) throw new Error("LEER");
  const kopf = [`K4-BERICHT Fassung ${FASSUNG}`, `Quelle: ${quelle}`];
  if (optionen.exit !== undefined && optionen.exit !== null) kopf.push(`Exit: ${optionen.exit}`);
  const fuss = [`Zeilen: ${r.zeilen.length}, davon ENTFERNT: ${r.entfernt}, davon mit Stufenwort: ${r.entferntMitStufe}`, `Räume: ${r.raeume}`];
  const alle = [...kopf, ...r.zeilen, ...fuss];
  if (!ausgabeErlaubt(alle)) throw new Error("AUSGABE");
  return { bericht: alle.join("\n") + "\n", zeilen: alle, entfernt: r.entfernt, entferntMitStufe: r.entferntMitStufe };
}

/* ------------------------------ Kommandozeile ------------------------------------------------------------------- */
const KURZHILFE = `Aufruf: <Werkzeug> 2>&1 | k4-bericht.mjs <${QUELLEN.join("|")}> --zuordnung <Datei> [--exit <0..255>] [--datei <Eingabe>]`;

/**
 * @param {string[]} argv
 * @param {{ stdin?: () => Buffer, aus?: (s: string) => void, fehler?: (s: string) => void }} [io]
 */
export function main(argv, io = {}) {
  const aus = io.aus ?? ((s) => process.stdout.write(s));
  const fehler = io.fehler ?? ((s) => process.stderr.write(s + "\n"));
  const [quelle, ...rest] = argv;
  if (!quelle || !QUELLEN.includes(quelle)) { fehler(KURZHILFE); return 2; }
  /** @type {string | null} */ let zuordnungsDatei = null, datei = null; /** @type {number | null} */ let exitCode = null;
  for (let i = 0; i < rest.length; i += 2) {
    const w = rest[i + 1];
    if (w === undefined || w.startsWith("--")) { fehler(KURZHILFE); return 2; }
    if (rest[i] === "--zuordnung" && zuordnungsDatei === null) zuordnungsDatei = w;
    else if (rest[i] === "--datei" && datei === null) datei = w;
    else if (rest[i] === "--exit" && exitCode === null && /^\d{1,3}$/.test(w) && Number(w) <= 255) exitCode = Number(w);
    else { fehler(KURZHILFE); return 2; }
  }
  if (zuordnungsDatei === null) { fehler(KURZHILFE); return 2; }
  /** @type {Buffer} */ let eingabe;
  try { eingabe = datei !== null ? readFileSync(datei) : (io.stdin ?? (() => readFileSync(0)))(); } catch { fehler("FEHLER Eingabe nicht lesbar"); return 2; }
  if (eingabe.length > GRENZEN.maxBytes) { fehler("FEHLER Eingabe zu groß"); return 2; }
  let z, ziel;
  try { ziel = zuordnungPfad(zuordnungsDatei); z = zuordnungLaden(ziel); } catch (e) {
    fehler(`FEHLER Zuordnung abgelehnt: ${e instanceof ZuordnungFehler ? e.message : "SONSTIGE"}`); return 3;
  }
  let r;
  try { r = berichtBauen(quelle, new TextDecoder("utf-8").decode(eingabe), z, { exit: exitCode }); } catch (e) {
    const grund = e instanceof ZuordnungFehler ? "ZU_VIELE_RAEUME" : e instanceof Error && e.message === "LEER" ? "LEER" : "AUSGABEPRUEFUNG";
    fehler(`FEHLER Kein Bericht: ${grund}`); return 1;
  }
  try { zuordnungSpeichern(ziel, z); } catch (e) {
    fehler(`FEHLER Zuordnung nicht gespeichert: ${e instanceof ZuordnungFehler ? e.message : "SONSTIGE"}`); return 3;
  }
  aus(r.bericht);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  /* Auch ein unerwarteter Fehler gibt nie Text der Eingabe aus. */
  const fest = () => { process.stderr.write("FEHLER Kein Bericht: UNERWARTET\n"); process.exit(1); };
  process.on("unhandledRejection", fest);
  process.on("uncaughtException", fest);
  process.exit(main(process.argv.slice(2)));
}
