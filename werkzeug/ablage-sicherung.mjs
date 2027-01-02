#!/usr/bin/env node
/* ==========================================================================
   ABLAGE-SICHERUNG — Sichern, Prüfen, Wiederherstellen der ganzen Ablage

   Die Anwendung hält alles unter CENTRIC_DATEN (Vorgabe /data) als Dateien:
   ein Verzeichnis je Store, darin eine Datei je Schlüssel (server/lib/
   ablage.mjs). Dieses Werkzeug sichert diesen Baum — und zwar nur, was nach
   einer Wiederherstellung gebraucht wird.

     node werkzeug/ablage-sicherung.mjs sichern --quelle /data --ziel /sicherungen
     node werkzeug/ablage-sicherung.mjs pruefen --sicherung /sicherungen/centric-sicherung-…
     node werkzeug/ablage-sicherung.mjs wiederherstellen --sicherung … --ziel /data [--ersetzen] [--zustand <Ordner>]
     node werkzeug/ablage-sicherung.mjs schluessel-erneuern --zustand <Ordner>
     node werkzeug/ablage-sicherung.mjs widerrufbuch-neu --zustand <Ordner> [--daten /data]
     node werkzeug/ablage-sicherung.mjs kontowiderrufbuch-neu --zustand <Ordner> [--daten /data]
     node werkzeug/ablage-sicherung.mjs widerrufbuch-pruefen --zustand <Ordner> [--vorher <Kopie>]
     node werkzeug/ablage-sicherung.mjs widerrufbuch-vereinen --zustand <Ordner> --kopie <Kopie> [--kopie …]

   BE-3 (2026-11-14): Die Widerrufbücher (zugang-widerrufe.json, konto-widerrufe.json)
   sichert ein eigener Job (deploy/sicherung/widerrufbuch-sicherung.sh). Eine
   Kopie wird nie über das Buch gelegt, sondern VEREINIGT: beide Bücher enthalten
   nur Einschränkungen, mehr Einträge heißen nie mehr Zugang. `widerrufbuch-vereinen`
   prüft vorher jedes Siegel und die Herkunft (gemeinsame Kennung, Anker der Ablage),
   hebt die Eingaben unter <Zustand>/vereinen-sicherung/ auf und schreibt atomar;
   nichts Neues: nichts geschrieben. `widerrufbuch-pruefen --vorher` erkennt einen
   zurückgelegten älteren Stand (Exit 3). `wiederherstellen --widerrufbuch-kopie`
   vereinigt vor dem Tausch (Hostverlust: das Buch entsteht aus der Kopie).

   ---------------------------------------------------------------------------
   Was gesichert wird — und was nicht

   A  zwingend       centric              Betriebe, Bestände, Scherben, Stände,
                                          Sicherungen im Betrieb, Accounts,
                                          Mitgliedschaften (samt Generation),
                                          Zugangscodes, Verwalter, Kalender-
                                          Feeds, Push-Anmeldungen
   B  sinnvoll       centric-sitzungen    NUR `sk:` (Sicherungsschlüssel für
                                          die Sicherung außer Haus: gelten bis
                                          zu einem Jahr; der Klartext liegt nur
                                          beim Besitzer, nicht in der Ablage)
                     centric-spur         das Protokoll
                     centric-ki-lauf      NUR `ki:lk:` (Löschkontrolle, Sperre
                                          `klarnamenPausiert`, Hash-Protokoll),
                                          `ki:zaehler:` (Credits-/Kostenbuch),
                                          `ki:loeschung:` (Vormerkungen Art. 17),
                                          `ki:nacht:hb:` (Nachtlauf-Hauptbuch;
                                          `ki:nacht:erg:` bleibt flüchtig)
                                          und `ki:kosten:` (unveränderliches
                                          KI-Aufrufs-/Kostenbuch)
   C  flüchtig       centric-accountsitzungen, centric-takt,
                     centric-sitzungen `t:`, centric `token:` / `tokencode:` /
                     `zweifaktor-nachweis:` / `f7b:` (ungeschwärzte Quarantäne-
                     Rohbytes, Regel U7: nie in Restic-Snapshots/Restores),
                     centric-ki-lauf `ki:erg:` / `ki:ktx:` (Zwischenspeicher,
                     dürfen gelöschte KI-Ausgaben nicht wiederbeleben)

   Warum C bewusst fehlt: Eine Sitzung oder ein Einmal-Token, das nach der
   Sicherung widerrufen oder verbraucht wurde, wäre nach einer Wiederher-
   stellung wieder gültig. Das Weglassen ist hier die sichere Richtung — alle
   melden sich neu an, offene Einladungs- und Passwortlinks werden neu
   angefordert. Die Bremszähler (centric-takt) füllen sich von selbst.

   Ein Verzeichnis, das hier nicht eingeordnet ist, bricht die Sicherung ab.
   Wer einen neuen Store einführt, muss ihn in STORES einordnen — sonst fehlte
   er in jeder Sicherung, ohne dass es jemand merkt.

   ---------------------------------------------------------------------------
   Was nicht in /data liegt, aber zur Wiederherstellung gehört

   CENTRIC_PFEFFER (Umgebung). Die Hashes von Adressen und Zugangscodes sind
   damit gebildet; ohne denselben Pfeffer findet kein Konto und kein Code mehr
   zu seinem Datensatz. Die Sicherung speichert nur einen Prüfwert, nie den
   Pfeffer, und die Wiederherstellung lehnt einen anderen ab. Der Pfeffer
   gehört getrennt von den Daten gesichert (Passwortmanager, nicht neben
   die Sicherung).

   ---------------------------------------------------------------------------
   Aufbau einer Sicherung

     centric-sicherung-<UTC>/
       daten/<store>/<datei>.json   Kopien, byteweise
       MANIFEST.json                Dateiliste mit SHA-256 und Größe
       MANIFEST.sha256              Prüfsumme des Manifests
       FERTIG                       wird als Letztes geschrieben

   Gebaut wird in `.unfertig-…` und erst am Ende umbenannt. Eine Sicherung
   ohne FERTIG ist unvollständig und wird von `pruefen` und `wiederherstellen`
   abgelehnt.

   Konsistenz: Der Server darf laufen. Jede einzelne Datei ist durch die
   Ablage atomar, aber zwei zusammengehörige (Konto und Mitgliedschaft)
   können beim Kopieren auseinanderlaufen. Deshalb wird die Quelle nach dem
   Kopieren noch einmal angesehen. Hat sich dabei eine gesicherte Datei
   geändert, ist eine dazugekommen oder weggefallen, werden NUR diese
   Dateien neu kopiert und die Quelle erneut angesehen (bis zu zwölf Runden
   je Versuch). Gilt erst, wenn ein vollständiger Durchlauf jede Kopie
   unverändert bestätigt: dann hat sich seit dem Lesen nichts verändert, das
   sich an Größe, Änderungszeit, Inode oder Dateimenge zeigt (kein Beweis eines
   je bestehenden Zustands: Dateien, die nur zwischen zwei Listen existieren
   oder zwischen Stores wandern, sieht dieses Verfahren nicht). Gelingt das nicht, wird der
   Versuch verworfen und neu begonnen (dreimal), danach mit Fehler
   abgebrochen (Code 3, nichts angelegt).

   Grenzen dieser Zusicherung (WP-28b/2): Sie gilt für das Dateisystem, nicht
   für Anwendungsvorgänge. Schreibt die Anwendung zwei zusammengehörige Dateien
   nacheinander, kann ein Schnitt zwischen ihnen liegen. Deshalb muss nach der
   Ruhezeit `--ruhe` (Vorgabe 1000 ms) ein zweiter Durchlauf dasselbe zeigen;
   so sind Lücken unter dieser Zeit ausgeschlossen, längere nicht. Unter
   Dauerlast gelingt das nicht (Code 3). Eine Zusicherung für beliebige
   Dauerlast gibt es nur mit Schreib-Halt im Server, nicht in diesem Werkzeug.
   Wer sicher gehen will, stoppt den Server vorher — dann gibt es nie einen
   zweiten Anlauf.

   Schreib-Halt (WP-28c, --schreibhalt <Ordner>, server/lib/schreibhalt.mjs):
   Kopiert wird zuerst ohne Halt. Für den letzten Durchgang bittet das
   Werkzeug den laufenden Server über den Ordner `schreibhalt` seines
   Zustandsverzeichnisses um einen kurzen, befristeten Halt: Der Server lässt
   keine neuen Vorgänge mehr beginnen und bestätigt, sobald die laufenden
   fertig sind. Dann werden die geänderten Dateien nachkopiert und die Quelle
   geprüft — sie steht still, und keine Transaktion ist halb. Gilt nur, wenn
   der Server danach bestätigt, dass der Halt bis zur Freigabe galt; läuft
   die Frist vorher ab, zählt der Durchgang nicht (nächste Runde, am Ende
   Code 3). Antwortet kein Server, gilt der Weg mit Ruhezeit oben. Das
   Manifest vermerkt den Weg (`konsistenz`: "schreibhalt" | "ruhezeit").

   Sicherungsschlüssel nach einer Wiederherstellung (Betreiberentscheidung
   2026-11-07): Nach jeder vollständigen Wiederherstellung gilt KEIN früherer
   Sicherungsschlüssel mehr. Die Autorität dafür liegt außerhalb der Ablage
   (server/lib/schluesselepoche.mjs): die Schlüsselepoche im Zustandsverzeichnis
   (CENTRIC_ZUSTAND) und ihr Gegenstück `skbindung` in centric-sitzungen, das
   NIE in eine Sicherung kommt. Fehlt es nach dem Zurückspielen, beginnt der
   Server eine neue Epoche. Kennt dieses Werkzeug das Zustandsverzeichnis
   (--zustand oder CENTRIC_ZUSTAND), erneuert es die Epoche zusätzlich selbst,
   BEVOR es die Daten tauscht; misslingt das, wird nichts angefasst. Eine
   Sicherung, die `skbindung` oder sonst etwas Flüchtiges enthält, wird
   abgelehnt. Wer ein altes /data per Verzeichniskopie zurückspielt (ohne
   dieses Werkzeug), ruft danach `schluessel-erneuern` auf.

   Widerrufene Zugangscodes nach einer Wiederherstellung (E-M6, 2026-11-13,
   server/lib/widerrufbuch.mjs): Mit Zustandsverzeichnis übernimmt das Werkzeug
   vor dem Tausch alle in der bisherigen Ablage gesperrten Codes ins Widerrufbuch,
   sperrt alles, was dort steht, in der zurückzuspielenden Kopie (`gesperrt`,
   das auch ältere Bilder kennen) und vermerkt die Wiederherstellung. Buch
   beschädigt, fremd oder fehlend bei vorhandenem Anker: Abbruch, nichts
   angefasst. `widerrufbuch-neu` legt ein verlorenes Buch nur bewusst neu an.

   Gesperrte Konten und entzogene Mitgliedschaften nach einer Wiederherstellung
   (BE-1, 2026-11-14, server/lib/kontowiderrufbuch.mjs): dasselbe mit dem
   Konto-Widerrufbuch (eigene Datei konto-widerrufe.json): einsammeln, in der
   Kopie nachziehen (Konto „gesperrt“, Lauf angehoben, Mitgliedschaft
   „entzogen“), vermerken; jeder Zweifel bricht ab. `kontowiderrufbuch-neu`
   legt ein verlorenes Konto-Buch nur bewusst neu an.
   BE-2 A1 (2026-11-14): im selben Buch „Faktor war aktiv“ und verbrauchte
   Wiederherstellungscodes; in der Kopie wird ein fehlender Pflicht-Faktor
   durch einen gesperrten Platzhalter ersetzt (kein Geheimnis zurückgelegt)
   und ein verbrauchter Code als verbraucht vermerkt.

   Wiederherstellen: Der Server muss stehen (es wird versucht, /gesund zu
   erreichen; antwortet es, wird abgelehnt). Ein nicht leeres Ziel wird nur
   mit --ersetzen angefasst, und auch dann nichts gelöscht: Der alte Inhalt
   wandert nach `.vor-wiederherstellung-<UTC>/` im Ziel.
   ========================================================================== */

import { loeschbuchLesen, loeschbuchSchreiben, LOESCHBUCH_ANKER } from "../server/lib/loeschbuch.mjs";
import { SICHERUNGS_STAFFEL_VARIANTE_1 } from "../server/lib/sicherungs-staffel.mjs";
import { createHash, randomBytes } from "node:crypto";
import { lstat, mkdir, open, readdir, readFile, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { hostname } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { BINDUNG_SCHLUESSEL, epocheDateiErneuern, ueberlappen } from "../server/lib/schluesselepoche.mjs";
import { haltAnfordern } from "../server/lib/schreibhalt.mjs";
import { dateiname, getStore } from "../server/lib/ablage.mjs";
import { ANKER_SCHLUESSEL, MARKE_PRAEFIX, VERWALTER_PRAEFIX, buchLesen, buchNeu, buchSchreiben, einsammeln, nachzuziehen,
  verwalterNachzuziehen, markenNachzuziehen, markeZerlegen, gesperrtesKonto, NACHTRAG_SCHLUESSEL, nachtragSchluessel,
  REGIME_PRAEFIX, regimeNachzuziehen, BESTAND_PRAEFIXE, bestandRaum, bestandBetriebe }
  from "../server/lib/widerrufbuch.mjs";
import { SPERRDATEI, VERALTET_MS } from "../server/lib/prozesssperre.mjs";
import { KONTOBUCH_ANKER, KONTOBUCH_NACHTRAG, ACCOUNT_PRAEFIX, MITGLIED_PRAEFIX, MITGLIEDLAUF_PRAEFIX, kontobuchLesen,
  kontobuchNeu, kontobuchSchreiben, kontobuchEinsammeln, kontobuchNormalisieren, kontoFaktorSchluessel,
  faktorZahlen, passwortZahlen } from "../server/lib/kontowiderrufbuch.mjs";
import { accountFeedsWiderrufen } from "../server/lib/feedwiderruf.mjs";
import { BUECHER, ZUSATZ_BUECHER, JSON_SET_BUECHER, HOECHSTSTAND, appendOnlyFehlend, vereinen as vereinenNach, fehlendeEintraege, eintragZahl, gemeinsameHerkunft }
  from "../server/lib/widerrufbuchsicherung.mjs";
import { wr4BuchLesen } from "../server/lib/betreiber-wiederherstellung.mjs";
import { PROJEKTIONSARTEN, veroeffentlichen, veroeffentlichtPruefen } from "../server/lib/sicherungsstatus.mjs";

/** Dieselbe Fassung wie server/lib/ablage.mjs (FASSUNG). */
const ABLAGE_FASSUNG = 1;
const FORMAT = 1;

/**
 * Einordnung jedes Stores. `nur`: nur diese Schlüsselpräfixe werden
 * gesichert. `ohne`: diese Schlüsselpräfixe werden weggelassen.
 * Ohne Angabe wird der Store ganz gesichert; `klasse: "C"` heißt: gar nicht.
 */
export const STORES = {
  "centric":                  { klasse: "A", ohne: ["token:", "tokencode:", "zweifaktor-nachweis:", "f7b:"] },
  "centric-sitzungen":        { klasse: "B", nur: ["sk:", "skw:", "skraum:"] },
  "centric-spur":             { klasse: "B" },
  "centric-accountsitzungen": { klasse: "C" },
  "centric-takt":             { klasse: "C" },
  "centric-ki-lauf":          { klasse: "B", nur: ["ki:lk:", "ki:zaehler:", "ki:loeschung:", "ki:nacht:hb:", "ki:kosten:"] },
};

/** Wie viele Dateien quelleAnsehen gleichzeitig mit stat ansieht. */
const STAT_BLOCK = 64;

const sha256 = (/** @type {Buffer|string} */ b) => createHash("sha256").update(b).digest("hex");

export class SicherungsFehler extends Error {
  /** @param {string} meldung @param {number} [code] */
  constructor(meldung, code = 1) { super(meldung); this.code = code; }
}

/** Prüfwert des Pfeffers — kein Pfeffer, kein Rückschluss darauf. */
function pfefferPruefwert(/** @type {string|undefined} */ pfeffer) {
  return pfeffer ? sha256(`centric-sicherung-pfeffer-v1:${pfeffer}`).slice(0, 16) : null;
}

const stempel = (/** @type {Date} */ d) =>
  d.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");

/** Schreibt eine Datei vollständig und zwingt sie auf die Platte. */
async function schreibenFest(/** @type {string} */ ziel, /** @type {Buffer|string} */ inhalt) {
  const fh = await open(ziel, "wx", 0o600);
  let geschlossen = false;
  try {
    await fh.writeFile(inhalt);
    await fh.sync();
    await fh.close();
    geschlossen = true;
  } catch (e) {
    if (!geschlossen) await fh.close().catch(() => {});
    await rm(ziel, { force: true });
    throw e;
  }
}

/** Ordner auf die Platte; nicht jedes Dateisystem erlaubt das (Windows). */
async function ordnerFest(/** @type {string} */ ordner) {
  try { const dh = await open(ordner, "r"); try { await dh.sync(); } finally { await dh.close(); } }
  catch { /* siehe ablage.mjs: dann ohne */ }
}

/** @param {string} datei @param {Buffer} inhalt */
export function umschlagPruefen(datei, inhalt) {
  let u;
  try { u = JSON.parse(inhalt.toString("utf8")); }
  catch { throw new SicherungsFehler(`${datei} ist kein gültiger JSON-Umschlag (beschädigt?)`); }
  if (!u || u.fassung !== ABLAGE_FASSUNG)
    throw new SicherungsFehler(`${datei}: unbekannte Fassung der Ablage`);
}

/* ---------------------------------------------------------------------------
   Quelle ansehen
   --------------------------------------------------------------------------- */

/**
 * Listet, was in die Sicherung gehört, und was bewusst fehlt. Auch für
 * werkzeug/ablage-pruefen.mjs: Was hier oder in umschlagPruefen scheitert,
 * bricht die Sicherung ab.
 * @param {string} quelle
 */
export async function quelleAnsehen(quelle) {
  let eintraege;
  try { eintraege = await readdir(quelle, { withFileTypes: true }); }
  catch (e) { throw new SicherungsFehler(`Quelle ${quelle} nicht lesbar: ${/** @type {any} */ (e).message}`); }

  /** @type {{store: string, name: string, pfad: string, bytes: number, mtimeMs: number}[]} */
  const dateien = [];
  /** @type {{store: string, name: string, pfad: string}[]} */
  const kandidaten = [];
  let veraendert = false;
  /** @type {Record<string, {klasse: string, dateien: number, bytes: number}>} */
  const stores = {};
  /** @type {Record<string, Record<string, number>>} */
  const ausgelassen = {};
  const merke = (/** @type {string} */ s, /** @type {string} */ grund) => {
    ausgelassen[s] = ausgelassen[s] || {};
    ausgelassen[s][grund] = (ausgelassen[s][grund] || 0) + 1;
  };

  for (const e of eintraege) {
    if (e.name.startsWith(".")) continue;             // .vor-wiederherstellung-…, .unfertig-…
    if (!e.isDirectory())
      throw new SicherungsFehler(`Unerwartete Datei im Wurzelverzeichnis: ${e.name}. Sicherung abgebrochen.`, 2);
    const regel = /** @type {Record<string, any>} */ (STORES)[e.name];
    if (!regel)
      throw new SicherungsFehler(
        `Store „${e.name}" ist nicht eingeordnet (werkzeug/ablage-sicherung.mjs, STORES). `
        + "Sicherung abgebrochen — sonst fehlte er unbemerkt.", 2);
    const dir = path.join(quelle, e.name);
    stores[e.name] = { klasse: regel.klasse, dateien: 0, bytes: 0 };
    let inhaltDir;
    try { inhaltDir = await readdir(dir, { withFileTypes: true }); }
    catch (fehler) {
      // Das Verzeichnis ist zwischen der Wurzelliste und hier verschwunden (verschoben, ersetzt): Veränderung.
      if (/** @type {any} */ (fehler).code === "ENOENT") { veraendert = true; delete stores[e.name]; continue; }
      throw fehler;
    }
    for (const d of inhaltDir) {
      /* Ein Link (auch kaputt) ist kein Schlüssel-Datei: abbrechen, nie als „verändert“ melden. */
      if (d.isSymbolicLink())
        throw new SicherungsFehler(`Symbolischer Link ${e.name}/${d.name}. Sicherung abgebrochen — bitte von Hand ansehen.`, 2);
      if (d.isDirectory())
        throw new SicherungsFehler(`Unerwartetes Verzeichnis ${e.name}/${d.name}. Sicherung abgebrochen.`, 2);
      if (d.name.endsWith(".tmp")) { merke(e.name, "unfertige Zwischendatei (.tmp)"); continue; }
      if (!d.name.endsWith(".json"))
        throw new SicherungsFehler(`Fremde Datei ${e.name}/${d.name}. Sicherung abgebrochen.`, 2);
      if (regel.klasse === "C") { merke(e.name, "flüchtig (Klasse C)"); continue; }
      let schluessel;
      try { schluessel = decodeURIComponent(d.name.slice(0, -5)); }
      catch { throw new SicherungsFehler(`Dateiname ${e.name}/${d.name} ist kein gültiger Schlüssel.`, 2); }
      if (regel.nur && !regel.nur.some((/** @type {string} */ p) => schluessel.startsWith(p))) {
        merke(e.name, "flüchtig (Präfix nicht gesichert)"); continue;
      }
      const vom = (regel.ohne || []).find((/** @type {string} */ p) => schluessel.startsWith(p));
      if (vom) { merke(e.name, `flüchtig (${vom})`); continue; }
      kandidaten.push({ store: e.name, name: d.name, pfad: path.join(dir, d.name) });
    }
  }
  /* stat in Blöcken gleichzeitig: Die Liste ist zugleich die Gegenprobe der Sicherung, und je kürzer sie
     dauert, desto kleiner ist das Fenster, in dem eine Änderung sie stört (5000 Dateien: sonst ~220 ms). */
  for (let i = 0; i < kandidaten.length; i += STAT_BLOCK) {
    const block = kandidaten.slice(i, i + STAT_BLOCK);
    const ergebnisse = await Promise.all(block.map((k) => stat(k.pfad).then((st) => ({ st }), (err) => ({ err }))));
    ergebnisse.forEach((r, j) => {
      const k = block[j];
      if ("err" in r) {
        // Zwischen readdir und stat ersetzt oder entfernt: Veränderung der Quelle, kein Fehler.
        if (/** @type {any} */ (r.err).code === "ENOENT") { veraendert = true; return; }
        throw r.err;
      }
      dateien.push({ ...k, bytes: r.st.size, mtimeMs: r.st.mtimeMs, ino: r.st.ino });
      stores[k.store].dateien += 1;
      stores[k.store].bytes += r.st.size;
    });
  }
  dateien.sort((a, b) => (a.store + "/" + a.name).localeCompare(b.store + "/" + b.name));
  return { dateien, stores, ausgelassen, veraendert };
}

/** Fingerabdruck einer Datei aus der Liste: Größe, Änderungszeit und Inode. Die Ablage ersetzt eine Datei immer
    durch eine neue (Zwischendatei + rename = neue Inode); so fällt auch ein Austausch auf, der Größe und mtime
    zufällig gleich lässt (mtime-Takt). Ein Fehlalarm kostet nur ein Nachkopieren. */
const fp = (/** @type {{bytes:number,mtimeMs:number,ino?:number}} */ d) => `${d.bytes}|${d.mtimeMs}|${d.ino ?? ""}`;
const idVon = (/** @type {{store:string,name:string}} */ d) => `${d.store}/${d.name}`;

/* ---------------------------------------------------------------------------
   Sichern
   --------------------------------------------------------------------------- */

/**
 * @param {{quelle: string, ziel: string, jetzt?: Date, versuche?: number, runden?: number,
 *          pause?: number, ruhe?: number, meldung?: (s: string) => void,
 *          schreibhalt?: (null|string|{anfordern: () => Promise<any>})}} o
 *   `ruhe` (ms): Bestätigungspause vor dem Abschluss, siehe unten. Als Bibliotheksaufruf 0 (Tests, kurze Läufe);
 *   die Kommandozeile setzt 1000, wenn nichts anderes verlangt wird (`--ruhe`).
 *   `schreibhalt`: Ordner des Halte-Kanals (oder ein Objekt mit `anfordern()` wie haltAnfordern) — siehe Kopf.
 * @returns {Promise<{pfad: string, manifest: any}>}
 */
export async function sichern({ quelle, ziel, jetzt = new Date(), versuche = 3, runden = 12, pause = 1000,
  ruhe = 0, meldung = () => {}, schreibhalt = null }) {
  quelle = path.resolve(quelle); ziel = path.resolve(ziel);
  const haltKanal = typeof schreibhalt === "string"
    ? { anfordern: () => haltAnfordern(/** @type {string} */ (schreibhalt)) } : schreibhalt;
  if (typeof schreibhalt === "string") {
    if (ueberlappen(schreibhalt, quelle))
      throw new SicherungsFehler(`Der Halte-Ordner ${schreibhalt} liegt in der Quelle oder umgekehrt.`, 2);
    if (!(await stat(schreibhalt).then((st) => st.isDirectory(), () => false)))
      throw new SicherungsFehler(`Halte-Ordner ${schreibhalt} fehlt (er entsteht beim Serverstart im Zustandsverzeichnis).`, 2);
  }
  /** Ohne Server (keine Antwort) für den Rest des Laufs ohne Halt: nicht in jeder Runde warten. */
  let haltAus = !haltKanal;
  /** Unbestätigte Halte (Drain-Grenze, abgelehnt): nach dem zweiten für diesen Lauf ohne Halt weiter. */
  let haltUnbestaetigt = 0;
  if (ziel === quelle || ziel.startsWith(quelle + path.sep))
    throw new SicherungsFehler("Das Ziel darf nicht innerhalb der Quelle liegen — die Sicherung würde sich selbst sichern.", 2);
  await mkdir(ziel, { recursive: true, mode: 0o700 });

  const name = `centric-sicherung-${stempel(jetzt)}`;
  const endgueltig = path.join(ziel, name);
  const werkstatt = path.join(ziel, `.unfertig-${name}`);
  if (await stat(endgueltig).then(() => true, () => false))
    throw new SicherungsFehler(`${endgueltig} gibt es schon. Nichts überschrieben.`);

  const pruefwert = pfefferPruefwert(process.env.CENTRIC_PFEFFER);
  if (!pruefwert) meldung("Warnung: CENTRIC_PFEFFER ist nicht gesetzt — die Sicherung kann den Pfeffer nicht gegenprüfen.");

  let letzterGrund = "";
  /** @type {"schreibhalt"|"ruhezeit"|null} */
  let konsistenz = null;
  try {
    for (let versuch = 1; versuch <= versuche; versuch++) {
      await rm(werkstatt, { recursive: true, force: true });
      let ansicht = await quelleAnsehen(quelle);
      if (ansicht.veraendert) {
        letzterGrund = "Die Ablage hat sich während der Sicherung verändert.";
        meldung(`Versuch ${versuch}/${versuche}: ${letzterGrund}`);
        if (versuch < versuche) await new Promise((r) => setTimeout(r, pause));
        continue;
      }
      await mkdir(path.join(werkstatt, "daten"), { recursive: true, mode: 0o700 });

      /* Kopieren in Runden. Eine Datei gilt als gesichert, wenn ihre Kopie zu dem Fingerabdruck gehört, den die
         Liste VOR dem Lesen hatte. Danach wird die Quelle neu angesehen: stimmt jede Datei der neuen Liste mit
         ihrer Kopie überein (und nichts fehlt oder ist dazugekommen), hat sich zwischen Lesen und Prüfdurchlauf
         nichts verändert, das sich an Größe, Änderungszeit, Inode oder Dateimenge zeigt — gemeinsam für alle
         Dateien, nicht nur je Datei. (Kein Beweis eines je existierenden Zustands bei Dateien, die zyklisch
         hin- und herwandern; dasselbe galt für den Vorher/Nachher-Vergleich zuvor.)
         Sonst werden nur die abweichenden Dateien in der nächsten Runde neu gelesen. */
      /** @type {Map<string, {fp: string, bytes: number, sha256: string}>} */
      const kopien = new Map();
      const storeAngelegt = new Set();
      /* Eine Kopie, die nicht mehr zum Stand der Quelle gehört, wird sofort samt Datei verworfen:
         in der Werkstatt liegt nie etwas, das nicht in `kopien` steht (pruefen() wacht darüber). */
      const verwerfen = async (/** @type {string} */ id) => {
        kopien.delete(id);
        await rm(path.join(werkstatt, "daten", id), { force: true });
      };
      /** Bringt die Kopien auf den Stand der Liste. true: unterwegs Unruhe gesehen. */
      const kopieren = async (/** @type {Awaited<ReturnType<typeof quelleAnsehen>>} */ liste) => {
        let unruhig = false;
        const aktuell = new Set(liste.dateien.map(idVon));
        for (const id of [...kopien.keys()]) if (!aktuell.has(id)) await verwerfen(id);   // gelöscht oder verschoben
        for (const d of liste.dateien) {
          const id = idVon(d);
          if (kopien.get(id)?.fp === fp(d)) continue;                       // Kopie gehört schon zu diesem Stand
          await verwerfen(id);
          let inhalt;
          try { inhalt = await readFile(d.pfad); }
          catch (e) {
            if (/** @type {any} */ (e).code === "ENOENT") { unruhig = true; continue; }
            throw e;
          }
          if (inhalt.length !== d.bytes) { unruhig = true; continue; }     // zwischen Listen und Lesen geändert
          umschlagPruefen(id, inhalt);
          if (!storeAngelegt.has(d.store)) {
            await mkdir(path.join(werkstatt, "daten", d.store), { recursive: true, mode: 0o700 });
            storeAngelegt.add(d.store);
          }
          await schreibenFest(path.join(werkstatt, "daten", d.store, d.name), inhalt);
          kopien.set(id, { fp: fp(d), bytes: inhalt.length, sha256: sha256(inhalt) });
        }
        return unruhig;
      };
      /** Stimmt die Liste mit den Kopien überein (Menge und Fingerabdrücke)? */
      const gleich = (/** @type {Awaited<ReturnType<typeof quelleAnsehen>>} */ l) => !l.veraendert
        && l.dateien.length === kopien.size && l.dateien.every((d) => kopien.get(idVon(d))?.fp === fp(d));
      let stabil = false;
      for (let runde = 1; runde <= runden && !stabil; runde++) {
        let unruhig = await kopieren(ansicht);
        if (!haltAus) {
          /* Letzter Durchgang unter Schreib-Halt (siehe Kopf). */
          const h = await /** @type {{anfordern: () => Promise<any>}} */ (haltKanal).anfordern();
          if (h.gehalten) {
            let ok = false;
            let gehaltenBisZuletzt = false;
            /** @type {Awaited<ReturnType<typeof quelleAnsehen>>|null} */
            let unterHalt = null;
            try {
              const vorher = await quelleAnsehen(quelle);
              const u = vorher.veraendert || await kopieren(vorher);
              unterHalt = await quelleAnsehen(quelle);
              ok = !u && gleich(unterHalt);
            } finally {
              gehaltenBisZuletzt = await h.freigeben();
            }
            ansicht = unterHalt || await quelleAnsehen(quelle);
            if (ok && gehaltenBisZuletzt) { stabil = true; konsistenz = "schreibhalt"; break; }
            meldung(`Versuch ${versuch}/${versuche}, Runde ${runde}/${runden}: ${gehaltenBisZuletzt
              ? "Ablage hat sich unter dem Schreib-Halt verändert (Schreiber außerhalb des Servers?)"
              : "Schreib-Halt vor dem Abschluss abgelaufen — dieser Durchgang zählt nicht"}.`);
            continue;
          }
          if (h.keinServer) {
            haltAus = true;
            meldung(`Schreib-Halt nicht verfügbar (${h.grund}) — weiter mit Ruhezeit, ohne Halt.`);
          } else {
            haltUnbestaetigt += 1;
            if (haltUnbestaetigt >= 2) haltAus = true;
            meldung(`Versuch ${versuch}/${versuche}, Runde ${runde}/${runden}: Schreib-Halt nicht bestätigt (${h.grund}) — ${haltAus
              ? "für den Rest des Laufs ohne Halt, mit Ruhezeit" : "diese Runde mit Ruhezeit"}.`);
          }
        }
        let jetztListe = await quelleAnsehen(quelle);
        if (jetztListe.veraendert) unruhig = true;
        stabil = !unruhig && gleich(jetztListe);
        /* Ruhezeit: Eine Transaktion über mehrere Dateien (Konto, dann Mitgliedschaft) kann zwischen zwei
           Schreibvorgängen im Schnitt liegen. Nach `ruhe` ms (Monotonzeit, unabhängig von der Dateiuhr) muss ein
           zweiter vollständiger Durchlauf dasselbe zeigen: Dann war die erste Datei schon vor dem ersten und
           die zweite noch nicht nach dem zweiten Durchlauf geschrieben — Lücken kürzer als `ruhe` sind
           ausgeschlossen. Längere Lücken (z. B. Warten auf eine Raumsperre) bleiben möglich. */
        if (stabil && ruhe > 0) {
          await new Promise((r) => setTimeout(r, ruhe));
          jetztListe = await quelleAnsehen(quelle);
          stabil = gleich(jetztListe);
        }
        if (stabil) konsistenz = "ruhezeit";
        ansicht = jetztListe;
        if (!stabil && runde < runden) meldung(`Versuch ${versuch}/${versuche}, Runde ${runde}/${runden}: Ablage hat sich verändert — geänderte Dateien werden nachkopiert.`);
      }
      if (!stabil) {
        letzterGrund = "Die Ablage hat sich während der Sicherung verändert.";
        meldung(`Versuch ${versuch}/${versuche}: ${letzterGrund}`);
        await rm(werkstatt, { recursive: true, force: true });
        if (versuch < versuche) await new Promise((r) => setTimeout(r, pause));
        continue;
      }

      /* Stores im Endstand bekommen ihr Verzeichnis auch ohne Dateien (die Wiederherstellung braucht es);
         ein Store, der zwischendurch ganz weggefallen ist, bleibt nicht als leeres Verzeichnis zurück. */
      for (const sName of Object.keys(ansicht.stores))
        await mkdir(path.join(werkstatt, "daten", sName), { recursive: true, mode: 0o700 });
      for (const sName of await readdir(path.join(werkstatt, "daten")))
        if (!Object.hasOwn(ansicht.stores, sName)) await rm(path.join(werkstatt, "daten", sName), { recursive: true, force: true });
      const liste = ansicht.dateien.map((d) => {
        const k = /** @type {{bytes: number, sha256: string}} */ (kopien.get(idVon(d)));
        return { pfad: idVon(d), bytes: k.bytes, sha256: k.sha256 };
      });

      const summe = { dateien: liste.length, bytes: liste.reduce((a, d) => a + d.bytes, 0) };
      const manifest = {
        format: FORMAT, werkzeug: "ablage-sicherung", erstellt: jetzt.toISOString(),
        pfefferPruefwert: pruefwert, stores: ansicht.stores, ausgelassen: ansicht.ausgelassen,
        konsistenz, summe, dateien: liste,
      };
      const text = JSON.stringify(manifest, null, 2) + "\n";
      await schreibenFest(path.join(werkstatt, "MANIFEST.json"), text);
      await schreibenFest(path.join(werkstatt, "MANIFEST.sha256"), sha256(text) + "\n");
      // Erst jetzt gilt die Sicherung als vollständig.
      await schreibenFest(path.join(werkstatt, "FERTIG"), `FERTIG ${sha256(text)}\n`);
      await ordnerFest(werkstatt);

      // Gegenprobe, bevor sie ihren Namen bekommt: das, was auf der Platte liegt.
      const probe = await pruefen(werkstatt);
      if (!probe.ok) {
        await rm(werkstatt, { recursive: true, force: true });
        throw new SicherungsFehler(`Die frisch geschriebene Sicherung besteht die Prüfung nicht:\n  ${probe.fehler.join("\n  ")}`);
      }
      await rename(werkstatt, endgueltig);
      await ordnerFest(ziel);
      return { pfad: endgueltig, manifest };
    }
  } catch (e) {
    // Jeder Abbruch (auch Code 1/2) hinterlässt nichts Halbes im Ziel.
    await rm(werkstatt, { recursive: true, force: true }).catch(() => {});
    throw e;
  }
  throw new SicherungsFehler(
    `${letzterGrund} Nach ${versuche} Versuchen aufgegeben, keine Sicherung angelegt. `
    + "Server stoppen und erneut sichern.", 3);
}

/* ---------------------------------------------------------------------------
   Prüfen
   --------------------------------------------------------------------------- */

/**
 * @param {string} sicherung
 * @returns {Promise<{ok: boolean, fehler: string[], manifest: any|null}>}
 */
export async function pruefen(sicherung) {
  sicherung = path.resolve(sicherung);
  /** @type {string[]} */ const fehler = [];
  const lies = (/** @type {string} */ n) => readFile(path.join(sicherung, n));

  let manifestText, fertig, summeDatei;
  try { fertig = (await lies("FERTIG")).toString("utf8").trim(); }
  catch { return { ok: false, manifest: null, fehler: ["FERTIG fehlt — die Sicherung wurde nie abgeschlossen oder ist unvollständig kopiert."] }; }
  try { manifestText = await lies("MANIFEST.json"); }
  catch { return { ok: false, manifest: null, fehler: ["MANIFEST.json fehlt."] }; }
  try { summeDatei = (await lies("MANIFEST.sha256")).toString("utf8").trim(); }
  catch { return { ok: false, manifest: null, fehler: ["MANIFEST.sha256 fehlt."] }; }

  const echt = sha256(manifestText);
  if (summeDatei !== echt) fehler.push("MANIFEST.json stimmt nicht mit MANIFEST.sha256 überein.");
  if (fertig !== `FERTIG ${echt}`) fehler.push("FERTIG gehört nicht zu diesem Manifest.");
  let manifest;
  try { manifest = JSON.parse(manifestText.toString("utf8")); }
  catch { return { ok: false, manifest: null, fehler: [...fehler, "MANIFEST.json ist kein gültiges JSON."] }; }
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest))
    return { ok: false, manifest: null, fehler: [...fehler, "MANIFEST.json ist kein JSON-Objekt."] };
  if (manifest.format !== FORMAT) fehler.push(`Unbekanntes Format ${manifest.format}.`);
  if (!Array.isArray(manifest.dateien)) return { ok: false, manifest, fehler: [...fehler, "Manifest ohne Dateiliste."] };
  if (!manifest.stores || typeof manifest.stores !== "object" || Array.isArray(manifest.stores))
    return { ok: false, manifest, fehler: [...fehler, "Manifest ohne gültige Store-Liste."] };
  for (const s of Object.keys(manifest.stores)) {
    if (!Object.hasOwn(STORES, s)) fehler.push(`Unzulässiger Store im Manifest: ${s}`);
  }
  if (fehler.length) return { ok: false, manifest, fehler };

  const ERLAUBT_WURZEL = new Set(["FERTIG", "MANIFEST.json", "MANIFEST.sha256", "daten"]);
  try {
    for (const e of await readdir(sicherung, { withFileTypes: true })) {
      if (!ERLAUBT_WURZEL.has(e.name)) { fehler.push(`Nicht im Manifest: ${e.name}`); continue; }
      if (e.isSymbolicLink()) { fehler.push(`Symbolischer Link in Sicherung: ${e.name}`); continue; }
      if (e.name === "daten" ? !e.isDirectory() : !e.isFile()) fehler.push(`Unerwartet in Sicherung: ${e.name}`);
    }
  } catch { fehler.push("Sicherungsverzeichnis nicht lesbar."); }

  const erwartet = new Set();
  let bytes = 0;
  for (const d of manifest.dateien) {
    if (!d || typeof d !== "object" || Array.isArray(d)
      || typeof d.pfad !== "string" || !/^[a-z0-9-]+\/[A-Za-z0-9_%-]+\.json$/.test(d.pfad)
      || !Object.hasOwn(STORES, d.pfad.split("/")[0])) {
      fehler.push(`Unzulässiger Pfad im Manifest: ${String(d && d.pfad)}`); continue;
    }
    if (!Object.hasOwn(manifest.stores, d.pfad.split("/")[0])) {
      fehler.push(`Store fehlt im Manifest: ${d.pfad}`); continue;
    }
    if (erwartet.has(d.pfad)) {
      fehler.push(`Doppelter Pfad im Manifest: ${d.pfad}`); continue;
    }
    erwartet.add(d.pfad);
    const dateiPfad = path.join(sicherung, "daten", d.pfad);
    let st;
    try { st = await lstat(dateiPfad); }
    catch { fehler.push(`Fehlt: ${d.pfad}`); continue; }
    if (st.isSymbolicLink() || !st.isFile()) {
      fehler.push(`Keine reguläre Datei: ${d.pfad}`); continue;
    }
    let inhalt;
    try { inhalt = await readFile(dateiPfad); }
    catch { fehler.push(`Fehlt: ${d.pfad}`); continue; }
    if (inhalt.length !== d.bytes) fehler.push(`Größe weicht ab: ${d.pfad}`);
    if (sha256(inhalt) !== d.sha256) fehler.push(`Prüfsumme weicht ab: ${d.pfad}`);
    try { umschlagPruefen(d.pfad, inhalt); } catch (e) { fehler.push(/** @type {Error} */ (e).message); }
    bytes += inhalt.length;
  }
  // Nichts darf dabeiliegen, was das Manifest nicht kennt.
  try {
    for (const s of await readdir(path.join(sicherung, "daten"), { withFileTypes: true })) {
      if (s.isSymbolicLink() || !s.isDirectory()) { fehler.push(`Unerwartet in daten/: ${s.name}`); continue; }
      if (!Object.hasOwn(manifest.stores, s.name)) { fehler.push(`Nicht im Manifest: daten/${s.name}`); continue; }
      for (const f of await readdir(path.join(sicherung, "daten", s.name), { withFileTypes: true }))
        if (f.isSymbolicLink() || !f.isFile() || !erwartet.has(`${s.name}/${f.name}`))
          fehler.push(`Nicht im Manifest: ${s.name}/${f.name}`);
    }
  } catch { fehler.push("Verzeichnis daten/ fehlt oder ist nicht lesbar."); }
  if (!manifest.summe || typeof manifest.summe !== "object"
    || manifest.summe.dateien !== manifest.dateien.length || manifest.summe.bytes !== bytes)
    fehler.push("Summen im Manifest stimmen nicht.");
  return { ok: fehler.length === 0, fehler, manifest };
}

/* ---------------------------------------------------------------------------
   Wiederherstellen
   --------------------------------------------------------------------------- */

/** Antwortet ein Server unter dieser Adresse? Dann läuft er. */
async function serverLaeuft(/** @type {string} */ url) {
  try {
    await fetch(url, { signal: AbortSignal.timeout(2000) });
    return true;
  } catch { return false; }
}

/** Name des Vermerks der Wiederherstellungen im Datenverzeichnis (Punktdatei: nicht gesichert). */
export const WIEDERHERSTELL_VERMERK = ".wiederhergestellt.json";

/**
 * Alle vermerkten Wiederherstellungen eines Datenverzeichnisses, älteste
 * zuerst: [{ zeit, sicherungErstellt }]. Keine Datei: []. Die frühere Form
 * (ein einzelnes Objekt) wird als Liste mit einem Eintrag gelesen.
 * Vorhanden, aber unlesbar oder unvollständig: Fehler — nie still „keine".
 * @param {string} wurzel
 * @returns {Promise<Array<{zeit: string, sicherungErstellt: string}>>}
 */
export async function wiederherstellVermerkeLesen(wurzel) {
  const datei = path.join(wurzel, WIEDERHERSTELL_VERMERK);
  let roh;
  try { roh = await readFile(datei, "utf8"); }
  catch (e) {
    if (/** @type {any} */ (e).code === "ENOENT") return [];
    throw new SicherungsFehler(`${datei} ist nicht lesbar (${/** @type {any} */ (e).code || e}). Erst klären — siehe BETRIEB-SICHERUNG §4a.`, 2);
  }
  let o;
  try { o = JSON.parse(roh); } catch { o = null; }
  const liste = Array.isArray(o?.wiederherstellungen) ? o.wiederherstellungen
    : (o && typeof o === "object" && o.zeit && o.sicherungErstellt ? [o] : null);
  if (!liste || !liste.every((w) => w && Number.isFinite(Date.parse(w.zeit)) && Number.isFinite(Date.parse(w.sicherungErstellt))))
    throw new SicherungsFehler(`${datei} ist beschädigt — die Standfolge der Wiederherstellungen ist nicht bekannt. `
      + "Erst klären — siehe BETRIEB-SICHERUNG §4a.", 2);
  return liste.map((w) => ({ zeit: w.zeit, sicherungErstellt: w.sicherungErstellt }));
}

/**
 * Gehört diese Datei der Sicherung nach STORES überhaupt hinein? Sonst ist die Sicherung fremd oder manipuliert.
 * Diese Prüfung ist nur so streng wie STORES: Die Positivliste von centric-sitzungen darf nie Flüchtiges aufnehmen
 * (t:, ta:, skbindung) — sonst nähme auch das Zurückspielen es an (Test: sicherungsschluessel-wiederherstellung).
 * STORES darf nur strenger werden; wird es strenger, bleiben ältere Sicherungen wegen des nicht geprüften
 * `ohne` (unten) zurückspielbar.
 */
export function gehoertInSicherung(/** @type {string} */ pfad) {
  const [store, datei] = pfad.split("/");
  const regel = /** @type {Record<string, any>} */ (STORES)[store];
  if (!regel || regel.klasse === "C") return false;
  let schluessel;
  try { schluessel = decodeURIComponent(datei.slice(0, -5)); } catch { return false; }
  if (store === "centric-sitzungen" && schluessel === BINDUNG_SCHLUESSEL) return false;
  if (store === "centric" && schluessel.startsWith("f7b:")) return false;
  /* `ohne` wird hier nicht allgemein geprüft: Ältere Sicherungen enthielten Präfixe, die erst später ausgeschlossen
     wurden (z. B. zweifaktor-nachweis:), und sollen sich weiter zurückspielen lassen. Flüchtige Quarantäne-Rohbytes
     (`f7b:`, Regel U7; vor produktiver Öffnung von ALTPLAN_UPLOAD_AN ausgeschlossen) sowie die Sitzungsablage mit
     ihrer festen Positivliste werden auch beim Zurückspielen abgewiesen. */
  return !regel.nur || regel.nur.some((/** @type {string} */ p) => schluessel.startsWith(p));
}

/** Das Zustandsverzeichnis darf nicht in der Ablage liegen (es würde sonst mit ihr gesichert und zurückgespielt).
    Verglichen werden die echten Pfade (Links und Junctions aufgelöst). */
function zustandOrtPruefen(/** @type {string} */ zustand, /** @type {string} */ ziel) {
  const z = path.resolve(zustand);
  if (ueberlappen(z, ziel))
    throw new SicherungsFehler(`Das Zustandsverzeichnis ${z} liegt in der Ablage ${ziel} oder umgekehrt. Nichts wurde angefasst.`, 2);
  return z;
}

/**
 * Nach dem Zurückspielen eines alten /data ohne dieses Werkzeug (Verzeichniskopie): neue Schlüsselepoche, damit kein
 * früherer Sicherungsschlüssel mehr gilt.
 * Wie beim Wiederherstellen muss der Server stehen: Ein laufender Server schriebe sofort eine Bindung zur alten Ablage.
 * @param {{zustand: string, daten?: string, serverUrl?: string, serverPruefen?: boolean}} o
 */
export async function schluesselErneuern({ zustand, daten, serverUrl, serverPruefen = true }) {
  const d = path.resolve(daten || process.env.CENTRIC_DATEN || "/data");
  const z = zustandOrtPruefen(zustand, d);
  if (serverPruefen) {
    const url = serverUrl || `http://127.0.0.1:${process.env.PORT || 3000}/gesund`;
    if (await serverLaeuft(url))
      throw new SicherungsFehler(`Unter ${url} antwortet ein Server. Erst stoppen, dann die Schlüsselepoche erneuern. Nichts wurde angefasst.`);
  }
  if (await ablageBelegt(d))
    throw new SicherungsFehler("Die Ablage ist in Benutzung (Prozesssperre .prozess: ein Server läuft). Erst stoppen, dann die Schlüsselepoche erneuern. Nichts wurde angefasst.");
  try { return await epocheDateiErneuern(z, "von-hand-nach-wiederherstellung"); }
  catch (e) { throw new SicherungsFehler(`Schlüsselepoche nicht erneuert: ${/** @type {Error} */ (e).message}`); }
}

/* ---------------------------------------------------------------------------
   Widerrufbuch (E-M6) — Zugangscodes einer Ablage auf der Platte lesen und sperren
   --------------------------------------------------------------------------- */

const KONTO_PRAEFIX = "konto%3A";

/** Den Inhalt (`daten`) eines Umschlags lesen; fehlt die Datei: null. Beschädigt: wirft (fail-closed). */
async function umschlagDaten(/** @type {string} */ datei) {
  let roh;
  try { roh = await readFile(datei); }
  catch (e) { if (/** @type {any} */ (e).code === "ENOENT") return null; throw e; }
  umschlagPruefen(datei, roh);
  const u = JSON.parse(roh.toString("utf8"));
  return u.typ === "json" ? u.daten : JSON.parse(u.daten);
}

/** Einen JSON-Umschlag wie server/lib/ablage.mjs schreiben (überschreibt; nur in der Stufe oder einem stillen Ziel). */
async function umschlagSchreiben(/** @type {string} */ datei, /** @type {any} */ daten, /** @type {object} */ metadata = {}) {
  const serialisiert = JSON.stringify(daten);
  const inhalt = JSON.stringify({ fassung: ABLAGE_FASSUNG, etag: `"${sha256(serialisiert).slice(0, 32)}"`, typ: "json", metadata, daten });
  const tmp = `${datei}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  await schreibenFest(tmp, inhalt);
  try { await rename(tmp, datei); } catch (e) { await rm(tmp, { force: true }); throw e; }
}

const VERWALTER_DATEI = dateiname(`${VERWALTER_PRAEFIX}x`).slice(0, -"x.json".length);
const MARKE_DATEI = dateiname(`${MARKE_PRAEFIX}x`).slice(0, -"x.json".length);
const REGIME_DATEI = dateiname(`${REGIME_PRAEFIX}x`).slice(0, -"x.json".length);
const BESTAND_DATEIEN = BESTAND_PRAEFIXE.map((p) => dateiname(`${p}x`).slice(0, -"x.json".length));

/**
 * Alle Zugänge (konto:* und der alte Sammelblob „konten"), Verwalterschlüssel (verwalter:*), Marken
 * „Erstanmeldung festgelegt" (erstleitung-marke:*, PR #281), Regime-Marken (erstleitung-regime:*, PR #281) und die
 * Betriebe aller Bestände (kern:*, bestand:* — nur Raum und Betriebskennung) eines Store-Verzeichnisses `centric`.
 * Beschädigt: wirft.
 * @param {string} dir
 * @returns {Promise<{konten: Record<string, any>, verwalter: Record<string, any>,
 *   marken: Array<{raum: string, mandantId: string, personId: string}>, regime: Array<{raum: string, mandantId: string}>,
 *   betriebe: Array<{raum: string, mandantId: string}>, nachtrag?: string[]}>}
 */
async function kontenImOrdner(dir) {
  /** @type {Record<string, any>} */ const konten = {};
  /** @type {Record<string, any>} */ const verwalter = {};
  /** @type {Array<{raum: string, mandantId: string, personId: string}>} */ const marken = [];
  /** @type {Array<{raum: string, mandantId: string}>} */ const regime = [];
  /** @type {Array<{raum: string, mandantId: string}>} */ const betriebe = [];
  let namen = [];
  try { namen = await readdir(dir); }
  catch (e) { if (/** @type {any} */ (e).code === "ENOENT") return { konten, verwalter, marken, regime, betriebe }; throw e; }
  const sammel = namen.includes("konten.json") ? await umschlagDaten(path.join(dir, "konten.json")) : null;
  if (sammel && typeof sammel === "object") Object.assign(konten, sammel);
  for (const n of namen) {
    if (!n.endsWith(".json")) continue;
    if (n.startsWith(KONTO_PRAEFIX)) {
      const k = await umschlagDaten(path.join(dir, n));
      if (k) konten[decodeURIComponent(n.slice(KONTO_PRAEFIX.length, -5))] = k;
    } else if (n.startsWith(VERWALTER_DATEI)) {
      const e = await umschlagDaten(path.join(dir, n));
      if (e) verwalter[decodeURIComponent(n.slice(VERWALTER_DATEI.length, -5))] = e;
    } else if (n.startsWith(MARKE_DATEI)) {
      const z = markeZerlegen(decodeURIComponent(n.slice(0, -5)));
      const m = z ? await umschlagDaten(path.join(dir, n)) : null;
      if (z && m !== null && m !== undefined)
        marken.push({ ...z, personId: m && typeof m === "object" && typeof m.personId === "string" ? m.personId : "" });
    } else if (n.startsWith(REGIME_DATEI)) {
      /* Review C1: vorhandene Regime-Marken (ins Buch einsammeln; keine doppelt nachziehen). */
      const z = markeZerlegen(decodeURIComponent(n.slice(0, -5)), REGIME_PRAEFIX);
      const m = z ? await umschlagDaten(path.join(dir, n)) : null;
      if (z && m !== null && m !== undefined) regime.push(z);
    } else if (BESTAND_DATEIEN.some((p) => n.startsWith(p))) {
      /* Review C2: Betriebe aus den Beständen — Marken werden für JEDEN Betrieb nachgezogen, nicht nur für einen mit
         Erstanmeldecode (eine Sicherung von vor dem ersten Code kennt keinen). */
      const raum = bestandRaum(decodeURIComponent(n.slice(0, -5)));
      if (raum) betriebe.push(...bestandBetriebe(raum, await umschlagDaten(path.join(dir, n))));
    }
  }
  /* Nachtrag einer Raumlöschung bei nicht schreibbarem Buch (widerrufbuch.mjs, nachtragAufnehmen): Codes, die die
     Ablage schon gelöscht hat — vor dem Tausch ins Buch, sonst lebten sie mit einer älteren Sicherung wieder auf. */
  const nachtragDatei = dateiname(NACHTRAG_SCHLUESSEL);
  const nachtrag = namen.includes(nachtragDatei) ? nachtragSchluessel(await umschlagDaten(path.join(dir, nachtragDatei))) : [];
  return { konten, verwalter, marken, regime, betriebe, nachtrag };
}

/**
 * Hält ein lebender Prozess die Ablage (Prozesssperre .prozess, server/lib/prozesssperre.mjs)? Dann wird nichts
 * angefasst — auch mit --ohne-serverpruefung (Review E-M6, Befund 5: Werkzeug und Server haben keine gemeinsame
 * Sperre; das ersetzt sie für einen Server, dessen /gesund nicht erreichbar ist). Derselbe Rechner: lebt die PID, ist
 * sie belegt; ist sie tot, nicht (auch wenn die Datei frisch ist — ein hart beendeter Server). Ein anderer Rechner
 * (zweiter Container): belegt, solange der Puls frisch ist. Unlesbar: belegt.
 * @param {string} daten
 */
export async function ablageBelegt(daten) {
  const datei = path.join(daten, SPERRDATEI);
  let roh, st;
  try { [roh, st] = await Promise.all([readFile(datei, "utf8"), stat(datei)]); }
  catch (e) { if (/** @type {any} */ (e).code === "ENOENT") return false; return true; }
  let halter = null;
  try { halter = JSON.parse(roh); } catch { /* unten */ }
  const frisch = Date.now() - st.mtimeMs < VERALTET_MS;
  if (halter && halter.rechner === hostname() && Number.isInteger(halter.pid) && halter.pid > 0) {
    if (halter.pid === process.pid) return false;
    try { process.kill(halter.pid, 0); return true; }
    catch (e) { return /** @type {any} */ (e).code === "EPERM"; }
  }
  return frisch;
}

/**
 * Vor dem Tausch: Widerrufbuch prüfen, aus der laufenden Ablage einsammeln, in der Stufe sperren, Wiederherstellung
 * vermerken, Buch schreiben. Wirft bei jedem Zweifel (dann wird nichts getauscht).
 * @param {{zustandsVerz: string, stufe: string, ziel: string, manifest: any, jetzt: Date}} o
 */
export async function widerrufbuchVorbereiten({ zustandsVerz, stufe, ziel, manifest, jetzt, verlustErlaubt = false }) {
  const buchVorher = await buchLesen(zustandsVerz);
  const ankerDatei = path.join(stufe, "centric", dateiname(ANKER_SCHLUESSEL));
  const anker = await umschlagDaten(ankerDatei).catch(() => { throw new SicherungsFehler("Der Anker des Widerrufbuchs in der Sicherung ist beschädigt. Nichts wurde angefasst.", 2); });
  if (!buchVorher && anker && !verlustErlaubt)
    throw new SicherungsFehler(`Das Widerrufbuch fehlt in ${zustandsVerz}, die Sicherung kennt aber eines. Ohne es lebten `
      + "widerrufene Zugangscodes wieder auf. Erst die Kopie des Widerrufbuchs zurücklegen (BEREITSTELLUNG.md §5.4) "
      + "oder bewusst `widerrufbuch-neu` aufrufen. Nichts wurde angefasst.", 2);
  if (buchVorher && anker && !buchVorher.ids.includes(anker.id))
    throw new SicherungsFehler("Die Sicherung gehört zu einem anderen Widerrufbuch (andere Umgebung?). Nichts wurde angefasst.", 2);
  const buch = buchVorher ? structuredClone(buchVorher) : buchNeu();
  if (!buchVorher && anker && /^[0-9a-f]{32}$/.test(anker.id)) buch.ids.push(anker.id);
  /* Was die bisherige Ablage gesperrt oder abgeschlossen kennt (auch aus einem älteren Bild, das das Buch nicht schrieb). */
  const jetzigeAblage = await kontenImOrdner(path.join(ziel, "centric"));
  const eingesammelt = einsammeln(buch, jetzigeAblage.konten, jetzigeAblage);
  /* Was in der Sicherung selbst schon gesperrt ist, ebenso — und dann alles im Buch in der Stufe sperren. */
  const stufeAblage = await kontenImOrdner(path.join(stufe, "centric"));
  einsammeln(buch, stufeAblage.konten, stufeAblage);
  const offen = nachzuziehen(buch, stufeAblage.konten);
  const vOffen = verwalterNachzuziehen(buch, stufeAblage.verwalter);
  const mOffen = markenNachzuziehen(buch, stufeAblage.konten, stufeAblage.marken, stufeAblage.betriebe, stufeAblage.regime);
  const rOffen = regimeNachzuziehen(buch, stufeAblage.konten, stufeAblage.regime, stufeAblage.betriebe, stufeAblage.marken);
  await mkdir(path.join(stufe, "centric"), { recursive: true, mode: 0o700 });
  for (const h of offen)
    await umschlagSchreiben(path.join(stufe, "centric", dateiname(`konto:${h}`)), gesperrtesKonto(stufeAblage.konten[h], "wiederherstellung", jetzt.toISOString()));
  for (const h of vOffen)
    await umschlagSchreiben(path.join(stufe, "centric", dateiname(`${VERWALTER_PRAEFIX}${h}`)), gesperrtesKonto(stufeAblage.verwalter[h], "wiederherstellung", jetzt.toISOString()));
  /* Marken „Erstanmeldung festgelegt" (PR #281), die die ältere Sicherung noch nicht kannte: Ohne sie legte ein offener
     Erstanmeldecode eines schon eingerichteten Betriebs erneut eine erste Leitung an. Kein Code wird dafür gesperrt. */
  for (const m of mOffen) await umschlagSchreiben(path.join(stufe, "centric", dateiname(m.schluessel)), m.wert);
  /* Review C1: Regime-Marken (PR #281), die die ältere Sicherung nicht kannte: Ohne sie fiele ein schon strenger Betrieb
     auf die alten Regeln zurück — ein Leitungscode ohne Person bekäme wieder Leitungsrechte. Kein Code wird gesperrt. */
  for (const m of rOffen) await umschlagSchreiben(path.join(stufe, "centric", dateiname(m.schluessel)), m.wert);
  if (!anker) await umschlagSchreiben(ankerDatei, { id: buch.id });
  buch.wiederherstellungen.push({ zeit: jetzt.toISOString(), sicherungErstellt: String(manifest.erstellt) });
  await buchSchreiben(zustandsVerz, buch);
  return { eintraege: Object.keys(buch.eintraege).length + Object.keys(buch.verwalter || {}).length, eingesammelt,
    nachgezogen: offen.length + vOffen.length, marken: mOffen.length, regime: rOffen.length };
}

/* ---------------------------------------------------------------------------
   Widerrufstand (S1): Stand der Bücher, Verlässlichkeit, Protokoll
   --------------------------------------------------------------------------- */

export const WIDERRUFSTAND_PROTOKOLL = "widerrufstand-protokoll.jsonl";
const AKTENZEICHEN = /^[A-Za-z0-9ÄÖÜäöü][A-Za-z0-9ÄÖÜäöü ._/-]{2,63}$/;

function aktenzeichenPruefen(wert, schalter) {
  if (typeof wert !== "string" || !AKTENZEICHEN.test(wert))
    throw new SicherungsFehler(`${schalter} braucht ein Aktenzeichen (3 bis 64 Zeichen) zum Nachweis der Entscheidung. Nichts wurde angefasst.`, 2);
  return wert;
}

/** Die drei Bücher eines Zustandsverzeichnisses (fehlend: null; beschädigt: wirft). */
async function buecherLesen(z) {
  const aus = /** @type {Record<string, any>} */ ({});
  for (const art of Object.keys(BUECHER)) {
    try { aus[art] = await BUCH_LESER[art](z); }
    catch (e) { throw new SicherungsFehler(`${BUECHER[art]} ist nicht in Ordnung (${/** @type {Error} */ (e).message}) Nichts wurde angefasst.`, 2); }
  }
  return /** @type {{codes: any, konten: any, loeschungen: any}} */ (aus);
}

/**
 * `widerrufstand`: Marke und Anzahlen des Stands, ohne etwas zu ändern. Getrennt vom Server festhalten; die
 * Wiederherstellung auf einem neuen Server verlangt sie (BETRIEBSHANDBUCH.md).
 * @param {{zustand: string}} o
 */
export async function widerrufstand({ zustand }) {
  pfefferPflicht();
  const { widerrufstandMarke } = await import("../server/lib/widerrufstand.mjs");
  const b = await buecherLesen(path.resolve(zustand));
  if (!b.codes || !b.konten)
    throw new SicherungsFehler(`In ${zustand} fehlt ein Widerrufbuch — es gibt keinen vollständigen Widerrufstand.`, 2);
  return widerrufstandMarke(b);
}

/**
 * Eine Zeile ans Protokoll anfügen. Endet die Datei ohne Zeilenende (Abriss bei einem früheren Schreiben), beginnt die
 * neue Zeile auf einer eigenen: Sonst klebte sie an dem Rest und wäre selbst unlesbar. Der Rest bleibt unverändert
 * stehen und gilt als beschädigte Zeile (server/lib/widerrufprotokoll.mjs; Reparatur: BETRIEBSHANDBUCH.md §5.2a).
 */
export async function protokollieren(zustandsVerz, eintrag) {
  await mkdir(zustandsVerz, { recursive: true, mode: 0o700 });
  const fh = await open(path.join(zustandsVerz, WIDERRUFSTAND_PROTOKOLL), "a+", 0o600);
  try {
    const { size } = await fh.stat();
    let vor = "";
    if (size > 0) {
      const letztes = Buffer.alloc(1);
      await fh.read(letztes, 0, 1, size - 1);
      if (letztes[0] !== 0x0a) vor = "\n";
    }
    await fh.appendFile(`${vor}${JSON.stringify(eintrag)}\n`);
    await fh.sync();
  } finally { await fh.close(); }
}

/** Gehören die Bücher zum bisherigen Stand des Ziels und sind sie nicht kürzer als dort je gesehen? */
async function buecherSindAktuell(buecher, ziel) {
  const lesen = (/** @type {string} */ s) => umschlagDaten(path.join(ziel, "centric", dateiname(s))).catch(() => null);
  for (const art of ["codes", "konten"]) {
    const anker = await lesen(BUCH_ANKER[art]);
    if (!anker || !buecher[art] || !buecher[art].ids.includes(anker.id)) return false;
  }
  const hoechst = await lesen(HOECHSTSTAND);
  return !hoechst || Object.keys(BUECHER).every((art) =>
    !(Number.isInteger(hoechst[art]) && hoechst[art] > eintragZahl(buecher[art], /** @type {any} */ (art))));
}

/** Trägt das Zustandsverzeichnis nichts vom Widerrufstand (Bücher, Höchststand-Spiegel, Sperre, Referenzen, Protokoll, Epoche)? */
async function zustandIstNeu(z) {
  const W = await import("../server/lib/widerrufstand.mjs");
  const { PROTOKOLL_DATEI } = await import("../server/lib/widerrufprotokoll.mjs");
  const { EPOCHE_DATEI } = await import("../server/lib/schluesselepoche.mjs");
  /* Delta-Review: auch Protokoll und Schlüsselepoche belegen einen benutzten Zustand. */
  const namen = [...Object.values(BUECHER), W.HOECHST_SPIEGEL, W.SPERRE_DATEI, W.SPERRE_REFERENZ, PROTOKOLL_DATEI, EPOCHE_DATEI];
  for (const n of namen) if (await lstat(path.join(z, n)).then(() => true, (e) => e.code !== "ENOENT")) return false;
  return true;
}

/** Trägt die Sicherung überhaupt etwas, das ein veralteter Stand wieder öffnen könnte? (Betreiberkonten und benannte
 * Verwalterschlüssel zählen hier nicht mit.) */
async function hatAlteZugaenge(stufe) {
  if ((await aufOrdnern(stufe, null, raeumeMitZugaengen)).size) return true;
  const { konten } = await kontenImOrdner(path.join(stufe, "centric"));
  return Object.values(konten).some((k) => k && !k.gesperrt && k.rolle !== "betreiber");
}

/**
 * Darf zurückgespielt werden, und wie? Verlässlich ist der Stand, wenn er die vom Betreiber festgehaltene Marke trägt
 * oder zum bisherigen Stand dieses Ziels gehört. Sonst nur ausdrücklich ohne ihn (dann gilt kein alter Zugang).
 * Vor jedem Schreiben in die Bücher aufrufen.
 */
async function widerrufstandBeurteilen({ zustandsVerz, ziel, stufe, erwartet, ohne }) {
  const { widerrufstandMarke } = await import("../server/lib/widerrufstand.mjs");
  const buecher = await buecherLesen(zustandsVerz);
  const { marke, zahlen } = widerrufstandMarke(buecher);
  if (erwartet) {
    if (erwartet !== marke || !buecher.codes || !buecher.konten)
      throw new SicherungsFehler(`Der Widerrufstand stimmt nicht: Die Bücher in ${zustandsVerz} tragen die Marke ${marke}, erwartet `
        + `ist ${erwartet} (älterer oder anderer Stand). Die jüngste Kopie mit --widerrufbuch-kopie einbringen. Es wurde nichts zurückgespielt.`, 2);
    return { weg: ohne ? "ohne" : "marke", marke, zahlen };
  }
  if (ohne) return { weg: "ohne", marke, zahlen };
  if (await buecherSindAktuell(buecher, ziel)) return { weg: "bisheriger-stand", marke, zahlen };
  if (!(await hatAlteZugaenge(stufe))) return { weg: "keine-alten-zugaenge", marke, zahlen };
  throw new SicherungsFehler("Kein verlässlicher Widerrufstand: Ob die Bücher im Zustandsverzeichnis aktuell sind, ist an diesem Ziel "
    + "nicht erkennbar (neuer Server, leeres Ziel oder älterer Zustand). Entweder --widerrufstand <Marke> (vom bisherigen Server "
    + "bzw. aus der getrennten Verwahrung) oder --ohne-widerrufstand <Aktenzeichen> (Daten zurück, kein alter Zugang gilt, "
    + `Freigabe je Person). ${OHNE_ENDGUELTIG} BETRIEBSHANDBUCH.md, Widerrufstand. Es wurde nichts zurückgespielt.`, 2);
}

/* ---------------------------------------------------------------------------
   P0: Sperre nach Rücksprung (server/lib/widerrufstand.mjs) — kontrollierte Freigabe
   --------------------------------------------------------------------------- */
const MARKE_GESPERRT = "Widerrufstand über die Marke: Sie belegt nur, dass die Bücher dem festgehaltenen Stand gleichen, nicht, "
  + "dass er der jüngste ist. Der Server startet deshalb GESPERRT (nur der Betreiberzugang gilt). Freigabe: "
  + "`widerrufstand-freigeben --zustand <Ordner> --aktenzeichen <AZ> --kopie <jüngste Buchkopie außer Haus>` "
  + "(vorher ggf. widerrufbuch-vereinen mit dieser Kopie).";

/**
 * Höchststand (Ablage `store` und Spiegel in `z`) nach dem Stand der Bücher in `z` nachziehen — nie kleiner; eine andere
 * Linie bleibt unverändert (der Server meldet sie), außer für `neueLinie`. Unlesbar: Abbruch.
 * @param {{z: string, store: any, neueLinie?: string[]}} o
 */
async function hoechstWerkzeug({ z, store, neueLinie = [] }) {
  const W = await import("../server/lib/widerrufstand.mjs");
  const buecher = await buecherLesen(z);
  const ha = await W.hoechstAblageLesen(store), hz = await W.hoechstSpiegelLesen(z);
  if (ha.lage === "unlesbar" || hz.lage === "unlesbar")
    throw new SicherungsFehler("Höchststand des Widerrufstands nicht lesbar (Ablage oder Zustand). Nichts weiter geschrieben.", 2);
  const { wert } = W.hoechstVereinen([ha.wert, hz.wert]);
  await W.hoechstSchreiben(store, z, W.hoechstNachziehen(wert, buecher, eintragZahl, neueLinie), { ablage: ha.wert, spiegel: hz.wert });
}

/**
 * `widerrufstand-freigeben`: die Sperre nach einem Rücksprung aufheben — bei stehendem Server, nur wenn die Bücher
 * nachweislich vollständig sind (Review B1: jeder Zweifel weist ab, nie Freigabe):
 *   `daten` ist die Ablage dieses Zustands (Anker beider Bücher vorhanden und passend);
 *   Höchststand lesbar (Ablage und Spiegel), dieselbe Buchlinie, Zahlen erreicht — fehlt er an beiden Orten, nur mit
 *   `ohneHoechststand`; eine abweichende Linie nur mit `linieUebernehmen` (dann mit Kopie);
 *   jede festgehaltene Referenz und jede angegebene Kopie ganz enthalten; ohne vollständige Referenz Kopien zu beiden
 *   Zugangsbüchern Pflicht.
 * Hängt an keiner Anmeldung: Prozess auf dem Host mit CENTRIC_PFEFFER.
 * @param {{zustand: string, daten: string, kopien?: string[], aktenzeichen: string, serverUrl?: string,
 *          serverPruefen?: boolean, jetzt?: Date, ohneHoechststand?: boolean, linieUebernehmen?: boolean}} o
 */
export async function widerrufstandFreigeben({ zustand, daten, kopien = [], aktenzeichen, serverUrl, serverPruefen = true,
  jetzt = new Date(), ohneHoechststand = false, linieUebernehmen = false }) {
  pfefferPflicht();
  const az = aktenzeichenPruefen(aktenzeichen, "--aktenzeichen");
  if (typeof daten !== "string" || !daten.trim())
    throw new SicherungsFehler("--daten fehlt (und CENTRIC_DATEN ist leer): Die Ablage muss ausdrücklich genannt sein. Die Sperre bleibt.", 2);
  const d = path.resolve(daten);
  const z = zustandOrtPruefen(zustand, d);
  if (serverPruefen) {
    const url = serverUrl || `http://127.0.0.1:${process.env.PORT || 3000}/gesund`;
    if (await serverLaeuft(url)) throw new SicherungsFehler(`Unter ${url} antwortet ein Server. Erst stoppen. Nichts wurde angefasst.`);
  }
  if (await ablageBelegt(d))
    throw new SicherungsFehler("Die Ablage ist in Benutzung (Prozesssperre .prozess: ein Server läuft). Erst stoppen. Nichts wurde angefasst.");
  const W = await import("../server/lib/widerrufstand.mjs");
  const bleibt = "Die Sperre bleibt; nichts wurde geschrieben.";
  const s = await W.sperreLesen(z);
  const vermerk = await aufOrdnern(d, z, (st) => W.sperrvermerkLesen(st));
  if ((!s || !s.offen) && !vermerk.da) return { freigegeben: false, grund: s ? "schon freigegeben" : "keine Sperre" };
  const buecher = await buecherLesen(z);
  for (const art of ["codes", "konten"]) {
    if (!buecher[art]) throw new SicherungsFehler(`${BUECHER[art]} fehlt. ${bleibt}`, 2);
    const anker = await umschlagDaten(path.join(d, "centric", dateiname(BUCH_ANKER[art])))
      .catch(() => { throw new SicherungsFehler(`Der Anker von ${BUECHER[art]} in der Ablage ist beschädigt. ${bleibt}`, 2); });
    if (!anker || typeof anker.id !== "string")
      throw new SicherungsFehler(`In ${d} fehlt der Anker von ${BUECHER[art]}: keine (oder nicht diese) Ablage. ${bleibt}`, 2);
    if (!buecher[art].ids.includes(anker.id))
      throw new SicherungsFehler(`${BUECHER[art]} gehört nicht zur Ablage ${d}. ${bleibt}`, 2);
  }
  /* Höchststand: lesbar, Linie, Zahlen. */
  const ha = await aufOrdnern(d, z, (st) => W.hoechstAblageLesen(st)), hz = await W.hoechstSpiegelLesen(z);
  if (ha.lage === "unlesbar" || hz.lage === "unlesbar")
    throw new SicherungsFehler(`Höchststand nicht lesbar (Ablage: ${ha.lage}, Zustand: ${hz.lage}). Vollständigkeit nicht prüfbar. ${bleibt}`, 2);
  if (ha.lage === "fehlt" && hz.lage === "fehlt" && !ohneHoechststand)
    throw new SicherungsFehler("Höchststand fehlt in Ablage und Zustand: Vollständigkeit nicht prüfbar. Nur bewusst mit "
      + `--ohne-hoechststand (Aktenzeichen ist Pflicht). ${bleibt}`, 2);
  const { wert, konflikt } = W.hoechstVereinen([ha.wert, hz.wert]);
  const p = W.hoechstPruefen(wert, buecher, eintragZahl, BUECHER);
  const abweichend = [...new Set([...konflikt.map((a) => BUECHER[a]), ...p.linie])];
  if (abweichend.length && !linieUebernehmen)
    throw new SicherungsFehler(`Buchlinie weicht vom Vermerk ab (${abweichend.join(", ")}): ein älteres oder fremdes Buch? Nur bewusst mit `
      + `--linie-uebernehmen und Kopie. ${bleibt}`, 2);
  if (p.fehlend > 0)
    throw new SicherungsFehler(`${p.fehlend} Einträge fehlen gegenüber dem Höchststand (${p.buecher.join(", ")}), und keine Kopie trägt sie. `
      + "Vollständigkeit nicht nachweisbar: jüngere Kopie beschaffen und vereinigen. Sonst bleibt nur wiederherstellen "
      + `--ohne-widerrufstand (endgültige Folgen). ${bleibt}`, 2);
  /* Referenzen und Kopien. */
  const erkennungen = s && !s.beschaedigt ? /** @type {any[]} */ (s.inhalt.erkennungen) : [];
  const referenzen = erkennungen.filter((e) => typeof e.referenz === "string").map((e) => path.join(z, e.referenz));
  const kopiePflicht = !s || s.beschaedigt || !erkennungen.length || erkennungen.some((e) => typeof e.referenz !== "string")
    || abweichend.length > 0;
  if (kopiePflicht && !kopien.length)
    throw new SicherungsFehler("Zu dieser Sperre gibt es keine vollständige Referenz: Kopien beider Bücher angeben "
      + `(--kopie, die jüngste außer Haus). ${bleibt}`, 2);
  let gelesen = 0;
  /** @type {Set<string>} */ const kopieArten = new Set();
  /** @type {Array<{art: string, id: string, zahl: number}>} */ const kopieLinien = [];
  /** @type {Array<{art: string, datei: string, geaendert: string}>} */ const herkunft = [];
  for (const [quelle, istKopie] of [...referenzen.map((r) => [r, false]), ...kopien.map((k) => [k, true])]) {
    for (const k of await kopienFinden([/** @type {string} */ (quelle)])) {
      const alt = await kopieLesen(k);
      gelesen++;
      if (istKopie) {
        kopieArten.add(k.art);
        if (alt && typeof alt.id === "string") kopieLinien.push({ art: k.art, id: alt.id, zahl: eintragZahl(alt, /** @type {any} */ (k.art)) });
        herkunft.push({ art: k.art, datei: k.datei, geaendert: (await stat(k.datei)).mtime.toISOString() });
      }
      if (buecher[k.art] && k.art !== "loeschungen" && !gemeinsameHerkunft(buecher[k.art], alt))
        throw new SicherungsFehler(`Die Kopie ${k.datei} stammt aus einer anderen Umgebung. ${bleibt}`, 2);
      const f = fehlendeEintraege(buecher[k.art], alt, /** @type {any} */ (k.art));
      if (f > 0)
        throw new SicherungsFehler(`${f} Einträge aus ${k.datei} fehlen in ${BUECHER[k.art]}: Erst widerrufbuch-vereinen --kopie `
          + `${quelle}. ${bleibt}`, 2);
    }
  }
  if (kopiePflicht && !(kopieArten.has("codes") && kopieArten.has("konten")))
    throw new SicherungsFehler(`Kopien müssen beide Zugangsbücher (${BUECHER.codes}, ${BUECHER.konten}) enthalten. ${bleibt}`, 2);
  /* Review R2: Eine Linie übernehmen nur mit einer Kopie der VERMERKTEN Linie, die im vorliegenden Buch ganz enthalten ist
     (oben geprüft) — eine alte Kopie der zurückgelegten alten Linie belegt nichts. */
  for (const art of ["codes", "konten"].filter((a) => abweichend.includes(BUECHER[a]))) {
    const vermerkt = [ha.wert, hz.wert].map((h) => (h && h.buch && typeof h.buch[art] === "string" ? h.buch[art] : null)).filter(Boolean);
    /* Nachprüfung S1: Die Kopie muss auch den vermerkten Höchststand ihrer Linie erreichen (eine veraltete belegt nichts). */
    const soll = (/** @type {string} */ id) => Math.max(0, ...[ha.wert, hz.wert]
      .filter((h) => h && h.buch && h.buch[art] === id && Number.isInteger(h[art])).map((h) => h[art]));
    const passend = kopieLinien.filter((k) => k.art === art && vermerkt.includes(k.id));
    if (passend.length && !passend.some((k) => k.zahl >= soll(k.id)))
      throw new SicherungsFehler(`--linie-uebernehmen: Die Kopie von ${BUECHER[art]} trägt weniger Einträge als der vermerkte Höchststand `
        + `ihrer Linie (${Math.max(...passend.map((k) => k.zahl))} < ${soll(passend[0].id)}): veraltet. Die jüngste Kopie vorlegen. ${bleibt}`, 2);
    if (!passend.length)
      throw new SicherungsFehler(`--linie-uebernehmen: Keine Kopie von ${BUECHER[art]} aus der vermerkten (jüngsten) Linie. Eine Kopie `
        + `der zurückgelegten Linie belegt nicht, dass nichts fehlt. Die jüngste Kopie zurücklegen bzw. vereinigen, sonst nur `
        + `wiederherstellen --ohne-widerrufstand. ${bleibt}`, 2);
  }
  const { marke } = W.widerrufstandMarke(/** @type {any} */ (buecher));
  const neueLinie = linieUebernehmen ? ["codes", "konten"].filter((a) => abweichend.includes(BUECHER[a])) : [];
  await protokollieren(z, { zeit: jetzt.toISOString(), befehl: "widerrufstand-freigeben", aktenzeichen: az, marke,
    kopien: gelesen, herkunft, ...(ohneHoechststand ? { ohneHoechststand: true } : {}), ...(neueLinie.length ? { neueLinie } : {}),
    erkennungen: erkennungen.map((e) => ({ zeit: e.zeit, quelle: e.quelle, fehlend: e.fehlend })) });
  await aufOrdnern(d, z, async (st) => {
    await W.hoechstSchreiben(st, z, W.hoechstNachziehen(wert, buecher, eintragZahl, neueLinie), { ablage: ha.wert, spiegel: hz.wert });
    await W.sperreFreigeben(z, { aktenzeichen: az, marke, kopien: gelesen, zeit: jetzt.toISOString() }, st);
  });
  return { freigegeben: true, marke, kopien: gelesen, erkennungen: erkennungen.length };
}

/* „ohne" ist eine dauerhafte Entscheidung, kein Ersatz für die vorübergehende Sperre (Betreiberentscheidung S1). */
const OHNE_ENDGUELTIG = "Achtung, „--ohne-widerrufstand“ ersetzt nicht die vorübergehende Sperre: Codes ohne Person und "
  + "Verwalterschlüssel sind danach endgültig gesperrt, offene Einladungen beendet, Kalender-Feeds neu einzurichten. "
  + "Solange eine Kopie der Widerrufbücher beschaffbar ist, erst diese holen.";

/** Die Zeile zu `alleZugaengeRuhen` — nur Anzahlen. */
const ruhenMeldung = (az, n) => `Ohne verlässlichen Widerrufstand (${az}): ${n.personen} Personen mit Zugang ruhen, ${n.codes} `
  + `Zugangscodes ohne Person und ${n.verwalter} Verwalterschlüssel gesperrt, ${n.einladungen} offene Einladungen beendet. `
  + `${n.betreiber} Betreiberzugänge bleiben — vor dem Start prüfen. Frühere Zugänge werden nicht wieder freigegeben: Leitungen `
  + "erhalten neue durch die Neuerteilung im Betreiberwerkzeug, andere durch eine Einladung der Leitung.";

/**
 * Bewusster Neuanfang eines verlorenen Buchs: Was darin stand, ist unbekannt. Der Betreiber entscheidet ausdrücklich,
 * ob die alten Zugänge ruhen oder (auf seine Verantwortung) gelten.
 */
function entscheidungBeiVerlust({ ohneWiderrufstand, alteZugaengeFreigeben }) {
  if (!!ohneWiderrufstand === !!alteZugaengeFreigeben)
    throw new SicherungsFehler("Die Ablage kennt ein Widerrufbuch, das fehlt — was darin stand, ist unbekannt. Genau eines angeben: "
      + "--ohne-widerrufstand <Aktenzeichen> (kein alter Zugang gilt, Freigabe je Person) oder "
      + "--alte-zugaenge-freigeben <Aktenzeichen> (alte Zugänge gelten wieder, auch inzwischen widerrufene). "
      + `${OHNE_ENDGUELTIG} Nichts wurde angefasst.`, 2);
  return ohneWiderrufstand
    ? { weg: "ohne", aktenzeichen: aktenzeichenPruefen(ohneWiderrufstand, "--ohne-widerrufstand") }
    : { weg: "freigegeben", aktenzeichen: aktenzeichenPruefen(alteZugaengeFreigeben, "--alte-zugaenge-freigeben") };
}

/**
 * „Ohne verlässlichen Widerrufstand": zuerst alle alten Zugänge ruhend setzen bzw. sperren — BEVOR das neue Buch
 * entsteht. Das Buch ist der letzte Schritt: Bricht der Lauf davor ab, fehlt es weiter (der Server lässt dann nichts
 * gelten), und derselbe Aufruf vollendet ihn. Nie erst das Buch und dann die Sperren.
 */
async function ruhenVorDemBuch({ z, daten, entscheidung }) {
  if (entscheidung?.weg !== "ohne") return null;
  const { alleZugaengeRuhen } = await import("../server/lib/widerrufstand.mjs");
  const n = await aufOrdnern(daten, z, (st) => alleZugaengeRuhen(st));
  if (n.unlesbar)
    throw new SicherungsFehler(`${n.unlesbar} Raum/Räume nicht lesbar: Die Personen dort ruhen nicht. Kein Buch geschrieben. `
      + "Ursache beheben und denselben Aufruf wiederholen (BETRIEBSHANDBUCH.md, Widerrufstand).", 2);
  return n;
}

/** Entscheidung festhalten — vor dem Schreiben des Buchs. */
async function entscheidungVermerken({ z, befehl, entscheidung, ruhend }) {
  if (entscheidung) await protokollieren(z, { zeit: new Date().toISOString(), befehl, ...entscheidung, ...(ruhend ? { zahlen: ruhend } : {}) });
}

/* ---------------------------------------------------------------------------
   Austritte nach dem Sicherungsstand (S1)
   --------------------------------------------------------------------------- */

/** Die Ablage- und Zustandsbibliothek für die Dauer von `arbeit` auf andere Ordner richten (nur im Werkzeugprozess). */
async function aufOrdnern(daten, zustand, arbeit) {
  const vorher = { CENTRIC_DATEN: process.env.CENTRIC_DATEN, CENTRIC_ZUSTAND: process.env.CENTRIC_ZUSTAND };
  process.env.CENTRIC_DATEN = daten;
  if (zustand) process.env.CENTRIC_ZUSTAND = zustand;
  try { return await arbeit(getStore({ name: "centric", consistency: "strong" })); }
  finally {
    for (const [k, v] of Object.entries(vorher)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
}

/* Räume, in denen Zugänge an Personen hängen und offen sind (Codes, Konto-Mitgliedschaften). */
async function raeumeMitZugaengen(store) {
  const { alleKontenStreng, dauerhaftUnlesbar } = await import("../server/lib/konten.mjs");
  const aus = new Set();
  const person = (x) => x && x.person !== undefined && x.person !== null && x.person !== "";
  for (const k of Object.values(await alleKontenStreng(store, { beschaedigt: new Set() })))
    if (person(k) && !k.gesperrt && k.rolle !== "betreiber") aus.add(k.bestand);
  for (const b of (await store.list({ prefix: "mitglied:" })).blobs) {
    let m;
    try { m = await store.get(b.key, { type: "json" }); }
    catch (e) { if (dauerhaftUnlesbar(e)) continue; throw e; }
    if (person(m) && m.status !== "entzogen") aus.add(m.raum);
  }
  return aus;
}

const raeumeIn = async (store) => {
  const aus = new Set();
  for (const praefix of BESTAND_PRAEFIXE)
    for (const b of (await store.list({ prefix: praefix })).blobs) aus.add(b.key.slice(praefix.length));
  return aus;
};

/**
 * Ein Austritt sperrt nichts; ein älterer Stand ließe die Person wieder gelten und damit ihre Zugänge. Wer laut der
 * BISHERIGEN Ablage ausgeschieden, anonymisiert oder entfernt ist, laut Sicherung aber gilt, ist ein Rückkehrer
 * (dieselbe Regel wie beim Speichern): seine Zugänge enden in der Stufe, mit Eintrag in die Widerrufbücher, bevor
 * getauscht wird. Wer bisher nur deaktiviert ist oder ruht, ruht auch im zurückgespielten Stand (`zugangRuht`). Ohne bisherigen Stand
 * (neuer Rechner) ist das nicht erkennbar; dann wird es gemeldet.
 * @param {{ziel: string, stufe: string, zustandsVerz: string|null, jetzt: Date,
 *   meldung: (s: string) => void}} o
 */
export async function austritteAbgleichen({ ziel, stufe, zustandsVerz, jetzt, meldung, ungeprueftErlaubt = false }) {
  /* Erst hier geladen: Die übrigen Befehle des Werkzeugs brauchen nichts davon. */
  const [{ bestandKernLesenStreng, betriebsfolgeNachtragen, ruheNachtragen }, { rueckkehrer, ruheFortschreiben },
    { betriebstag }, { frueherVerwendet },
    { zugaengeDerPersonenZurueckziehen, BETRIEB_ENTFERNT }, { betriebsfolgeNachRuecksprung }] = await Promise.all([import("../server/lib/bestand.mjs"),
    import("../server/lib/rueckkehr.mjs"), import("../server/lib/betriebszeit.mjs"),
    import("../server/lib/fruehere-kennungen.mjs"), import("../server/lib/wiedereintritt-zugaenge.mjs"),
    import("../server/lib/betriebsfolge.mjs")]);
  const heute = betriebstag(jetzt);
  /** @type {Map<string, {mandantId: string, personId: string, betriebEntfernt?: boolean}[]>} */ const jeRaum = new Map();
  /** @type {string[]} */ const unklar = [];
  /** @type {Map<string, any>} Raum → Verlauf der Betriebsliste */ const folgen = new Map();
  /** @type {Map<string, {mandantId: string, personId: string}[]>} */ const ruhende = new Map();
  /** @type {string[]} */ const ohneVermerk = [];
  let fehlend = 0, entfernte = 0;
  const bisher = await aufOrdnern(ziel, null, raeumeIn);
  const inSicherung = await aufOrdnern(stufe, null, raeumeIn);
  /* Kein bisheriger Stand, aber noch offene Zugänge (Ablageschaden, beiseitegelegter Raum): Wer seither ausgeschieden
     ist, lässt sich nicht erkennen. Das Zurückspielen öffnete ihn wieder — nur auf ausdrückliche Anweisung. */
  const mitZugang = await aufOrdnern(ziel, null, raeumeMitZugaengen);
  const blind = [...inSicherung].filter((raum) => !bisher.has(raum) && mitZugang.has(raum));
  if (blind.length) {
    const liste = `${blind.length} Raum/Räume ohne bisherigen Stand, aber mit offenen Zugängen (${blind.slice(0, 3).join(", ")})`;
    if (!ungeprueftErlaubt)
      throw new SicherungsFehler(`Austrittsabgleich: ${liste}. Austritte nach dem Sicherungsstand sind dort nicht erkennbar. `
        + "Trotzdem zurückspielen: --austritte-ungeprueft, dann vor dem Start die Zugänge prüfen (RESTORE-ANLEITUNG.md). "
        + "Nichts wurde angefasst.", 2);
    meldung(`Austrittsabgleich: ${liste} — NICHT abgeglichen (--austritte-ungeprueft). Vor dem Start die Zugänge prüfen.`);
  }
  if (!bisher.size) {
    meldung("Austrittsabgleich: Es gibt keinen bisherigen Stand. Austritte NACH dem Sicherungsstand sind nicht erkennbar — "
      + "vor dem Start des Servers die betroffenen Zugänge prüfen (RESTORE-ANLEITUNG.md).");
    return { personen: 0 };
  }
  for (const raum of inSicherung) {
    if (!bisher.has(raum)) { fehlend++; continue; }
    try {
      /* Personen stehen im Kern; eine beschädigte Monatsdatei hält den Abgleich nicht auf. */
      const alt = await aufOrdnern(ziel, null, (st) => bestandKernLesenStreng(st, raum));
      const neu = await aufOrdnern(stufe, null, (st) => bestandKernLesenStreng(st, raum));
      /* Nie still übergehen: Ohne lesbaren Stand lässt sich nichts vergleichen. */
      if (!alt || !neu) { unklar.push(raum); continue; }
      let zurueck = rueckkehrer(alt.bestand, neu.bestand, heute);
      const ruht = (ruheFortschreiben(alt.bestand, neu.bestand, heute).mandanten || []).flatMap((m) =>
        (m && Array.isArray(m.personen) ? m.personen : []).filter((p) => p && p.zugangRuht)
          .map((p) => ({ mandantId: m.id, personId: String(p.id) })));
      if (ruht.length) ruhende.set(raum, ruht);
      const unbekannt = zurueck.filter((x) => x.unbekannt);
      if (unbekannt.length) zurueck = [...zurueck.filter((x) => !x.unbekannt),
        ...await aufOrdnern(ziel, null, (st) => frueherVerwendet(st, raum, unbekannt))];
      /* Betriebe, die seit der Sicherung entfernt wurden: Der Verlauf geht mit, ihre Zugänge enden. */
      const f = betriebsfolgeNachRuecksprung(alt.bestand, neu.bestand);
      if (f.aendert) folgen.set(raum, f.folge);
      const heutige = new Set((alt.bestand.mandanten || []).map((m) => m && m.id));
      const weg = new Set(f.seither);
      for (const m of neu.bestand.mandanten || []) {
        if (!m || typeof m.id !== "string" || !m.id) continue;
        if (!weg.has(m.id)) { if (!heutige.has(m.id)) ohneVermerk.push(`${raum}/${m.id}`); continue; }
        entfernte++;
        for (const p of Array.isArray(m.personen) ? m.personen : [])
          if (p && p.id !== undefined && p.id !== null && p.id !== ""
            && !zurueck.some((x) => x.mandantId === m.id && x.personId === String(p.id)))
            zurueck.push({ mandantId: m.id, personId: String(p.id), unbekannt: false, betriebEntfernt: true });
      }
      if (zurueck.length) jeRaum.set(raum, zurueck);
    } catch { unklar.push(raum); }
  }
  if (unklar.length)
    throw new SicherungsFehler(`Austrittsabgleich: ${unklar.length} Raum/Räume nicht lesbar (${unklar.slice(0, 3).join(", ")}). `
      + "Ohne sie lassen sich Austritte nach dem Sicherungsstand nicht erkennen. Nichts wurde angefasst.", 2);
  if (ohneVermerk.length) {
    const liste = `${ohneVermerk.length} Betrieb(e) der Sicherung fehlen im bisherigen Stand ohne Vermerk einer Entfernung `
      + `(${ohneVermerk.slice(0, 3).join(", ")})`;
    if (!ungeprueftErlaubt)
      throw new SicherungsFehler(`Austrittsabgleich: ${liste}. Ob ihre Zugänge wieder gelten dürfen, ist nicht erkennbar. `
        + "Trotzdem zurückspielen: --austritte-ungeprueft, dann vor dem Start die Zugänge prüfen (RESTORE-ANLEITUNG.md). "
        + "Nichts wurde angefasst.", 2);
    meldung(`Austrittsabgleich: ${liste} — NICHT abgeglichen (--austritte-ungeprueft). Vor dem Start die Zugänge prüfen.`);
  }
  if (fehlend)
    meldung(`Austrittsabgleich: ${fehlend} Raum/Räume der Sicherung haben keinen bisherigen Stand (gelöscht oder beiseitegelegt) `
      + "und sind nicht abgeglichen.");
  if (ruhende.size) await aufOrdnern(stufe, null, async (st) => {
    for (const [raum, liste] of ruhende) await ruheNachtragen(st, raum, liste);
  });
  if (!jeRaum.size && !folgen.size) return { personen: 0 };
  if (!zustandsVerz)
    throw new SicherungsFehler("Die Sicherung ließe ausgeschiedene Personen wieder gelten. Ihre Zugänge zu beenden braucht "
      + "--zustand (Widerrufbücher). Nichts wurde angefasst.", 2);
  let personen = 0, codes = 0, konten = 0;
  await aufOrdnern(stufe, zustandsVerz, async (st) => {
    for (const [raum, liste] of jeRaum) {
      /* Entfernte Betriebe zuerst und mit eigenem Grund: Ein Code ohne Betrieb, der zu beidem passt, bleibt gesperrt. */
      for (const [durch, gruppe] of [[BETRIEB_ENTFERNT, liste.filter((x) => x.betriebEntfernt)],
        ["Rückkehr der Person", liste.filter((x) => !x.betriebEntfernt)]]) {
        if (!gruppe.length) continue;
        const r = await zugaengeDerPersonenZurueckziehen(st, { raum, personen: gruppe, durch });
        codes += r.codes; konten += r.konten;
      }
      personen += liste.length;
    }
    for (const [raum, folge] of folgen) await betriebsfolgeNachtragen(st, raum, folge);
  });
  if (entfernte) meldung(`Austrittsabgleich: ${entfernte} Betrieb(e) wurden nach der Sicherung entfernt. Sie stehen wieder in den `
    + "Daten; ihre bisherigen Zugänge bleiben beendet.");
  if (!jeRaum.size) return { personen: 0 };
  meldung(`Austrittsabgleich: ${personen} Person(en) gelten in der Sicherung, aber nicht im bisherigen Stand. Ihre Zugänge `
    + `bleiben beendet: ${codes} Codes gesperrt, ${konten} Konto-Zuordnungen entzogen.`);
  return { personen };
}

/* ---------------------------------------------------------------------------
   Konto-Widerrufbuch (BE-1) — Konten, Mitgliedschaften und Läufe einer Ablage auf der Platte
   --------------------------------------------------------------------------- */

const ACCOUNT_DATEI = dateiname(`${ACCOUNT_PRAEFIX}x`).slice(0, -"x.json".length);
const MITGLIED_DATEI = dateiname(`${MITGLIED_PRAEFIX}x`).slice(0, -"x.json".length);
const MITGLIEDLAUF_DATEI = dateiname(`${MITGLIEDLAUF_PRAEFIX}x`).slice(0, -"x.json".length);

/**
 * Konten (account:*), Mitgliedschaften (mitglied:*), Läufe (mitgliedlauf:*) und den Nachtrag eines Store-Verzeichnisses
 * `centric`, je mit Ablageschlüssel. Beschädigt: wirft.
 * @param {string} dir
 */
async function kontoStandImOrdner(dir) {
  /** @type {{konten: any[], mitglieder: any[], laeufe: any[], nachtrag: any}} */
  const aus = { konten: [], mitglieder: [], laeufe: [], nachtrag: null };
  let namen = [];
  try { namen = await readdir(dir); }
  catch (e) { if (/** @type {any} */ (e).code === "ENOENT") return aus; throw e; }
  for (const n of namen) {
    if (!n.endsWith(".json")) continue;
    /* „mitgliedlauf%3A“ beginnt nicht mit „mitglied%3A“: getrennte Namensräume. */
    const ziel = n.startsWith(ACCOUNT_DATEI) ? aus.konten : n.startsWith(MITGLIEDLAUF_DATEI) ? aus.laeufe
      : n.startsWith(MITGLIED_DATEI) ? aus.mitglieder : null;
    if (!ziel) continue;
    const wert = await umschlagDaten(path.join(dir, n));
    if (wert !== null && wert !== undefined) ziel.push({ schluessel: decodeURIComponent(n.slice(0, -5)), wert });
  }
  const nd = dateiname(KONTOBUCH_NACHTRAG);
  if (namen.includes(nd)) aus.nachtrag = await umschlagDaten(path.join(dir, nd));
  /* BE-2 A1: der Faktor jedes Kontos (zweifaktor:<kontoFaktorId>), streng wie oben. */
  /** @type {Array<{schluessel: string, wert: any, accountId: string}>} */ const faktoren = [];
  for (const { wert: a } of aus.konten) {
    if (!a || typeof a !== "object" || typeof a.id !== "string" || !a.id) continue;
    const schluessel = kontoFaktorSchluessel(a.id);
    const wert = namen.includes(dateiname(schluessel)) ? await umschlagDaten(path.join(dir, dateiname(schluessel))) : null;
    if (wert !== null && wert !== undefined) faktoren.push({ schluessel, wert, accountId: a.id });
  }
  return { ...aus, faktoren };
}

/**
 * Nur prüfen (vor jedem Schreiben, auch vor dem Buch der Codes): Konto-Widerrufbuch lesbar und unversehrt, passt zum
 * Anker der Sicherung. Wirft SicherungsFehler oder KontoWiderrufbuchFehler.
 * @param {{zustandsVerz: string, stufe: string}} o
 */
export async function kontobuchVorpruefen({ zustandsVerz, stufe, verlustErlaubt = false }) {
  const buchVorher = await kontobuchLesen(zustandsVerz);
  const ankerDatei = path.join(stufe, "centric", dateiname(KONTOBUCH_ANKER));
  const anker = await umschlagDaten(ankerDatei).catch(() => { throw new SicherungsFehler("Der Anker des Konto-Widerrufbuchs in der Sicherung ist beschädigt. Nichts wurde angefasst.", 2); });
  if (!buchVorher && anker && !verlustErlaubt)
    throw new SicherungsFehler(`Das Konto-Widerrufbuch fehlt in ${zustandsVerz}, die Sicherung kennt aber eines. Ohne es lebten `
      + "gesperrte Konten und entzogene Mitgliedschaften wieder auf. Erst die Kopie des Konto-Widerrufbuchs zurücklegen "
      + "(BEREITSTELLUNG.md §5.4) oder bewusst `kontowiderrufbuch-neu` aufrufen. Nichts wurde angefasst.", 2);
  if (buchVorher && anker && !buchVorher.ids.includes(anker.id))
    throw new SicherungsFehler("Die Sicherung gehört zu einem anderen Konto-Widerrufbuch (andere Umgebung?). Nichts wurde angefasst.", 2);
  return { buchVorher, anker, ankerDatei };
}

/**
 * Vor dem Tausch (wie widerrufbuchVorbereiten): Konto-Widerrufbuch prüfen, aus der laufenden Ablage und der Sicherung
 * einsammeln, in der Stufe nachziehen (Konto gesperrt, Lauf angehoben, Mitgliedschaft entzogen), Wiederherstellung
 * vermerken, Buch schreiben. Wirft bei jedem Zweifel (dann wird nichts getauscht).
 * @param {{zustandsVerz: string, stufe: string, ziel: string, manifest: any, jetzt: Date}} o
 */
export async function kontobuchVorbereiten({ zustandsVerz, stufe, ziel, manifest, jetzt, verlustErlaubt = false }) {
  const { buchVorher, anker, ankerDatei } = await kontobuchVorpruefen({ zustandsVerz, stufe, verlustErlaubt });
  const buch = buchVorher ? structuredClone(buchVorher) : kontobuchNeu();
  if (!buchVorher && anker && /^[0-9a-f]{32}$/.test(anker.id)) buch.ids.push(anker.id);
  const eingesammelt = kontobuchEinsammeln(buch, await kontoStandImOrdner(path.join(ziel, "centric")));
  const stufeStand = await kontoStandImOrdner(path.join(stufe, "centric"));
  kontobuchEinsammeln(buch, stufeStand);
  const n = kontobuchNormalisieren(buch, stufeStand, { am: jetzt.toISOString() });
  await mkdir(path.join(stufe, "centric"), { recursive: true, mode: 0o700 });
  /* Reihenfolge wie beim Entzug: Lauf vor Status (für einen Abbruch hier ohne Belang — die Stufe wird dann verworfen).
     BE-2 A1: danach die Faktoren — fehlender Pflicht-Faktor → gesperrter Platzhalter (kein Geheimnis wird
     zurückgelegt), verbrauchter Wiederherstellungscode → als verbraucht vermerkt. */
  for (const x of [...n.konten, ...n.laeufe, ...n.mitglieder, ...n.faktoren])
    await umschlagSchreiben(path.join(stufe, "centric", dateiname(x.schluessel)), x.wert);
  /* PB-41 (E-21): Passwortentfernung + Epochenerhöhung widerruft auch in der Wiederherstellungsstufe die betroffenen
     Kalender-Feeds (sonst sieht kontobuchStart beim anschließenden Serverstart schon `passwort: null`). */
  if (n.passwortKonten.length) {
    const stufeDir = path.join(stufe, "centric");
    const stufeStore = {
      get: (/** @type {string} */ k) => umschlagDaten(path.join(stufeDir, dateiname(k))),
      delete: (/** @type {string} */ k) => rm(path.join(stufeDir, dateiname(k)), { force: true }),
    };
    for (const accountId of n.passwortKonten) {
      const bindungen = stufeStand.mitglieder
        .map((x) => x.wert)
        .filter((m) => m && m.accountId === accountId && m.person !== null && m.person !== undefined && typeof m.mandantId === "string")
        .map((m) => ({ raum: m.raum, mandantId: m.mandantId, personId: String(m.person) }));
      const erg = await accountFeedsWiderrufen(stufeStore, accountId, bindungen)
        .catch(() => ({ widerrufen: 0, fehler: 1 }));
      if (erg.fehler > 0) {
        console.warn(JSON.stringify({
          ereignis: "kalender_feed_widerruf_fehler",
          anlass: "kontobuch-passwort-abgeloest",
          widerrufen: Number(erg.widerrufen) || 0,
          fehler: Number(erg.fehler) || 0,
        }));
      }
    }
  }
  if (!anker) await umschlagSchreiben(ankerDatei, { id: buch.id });
  buch.wiederherstellungen.push({ zeit: jetzt.toISOString(), sicherungErstellt: String(manifest.erstellt) });
  await kontobuchSchreiben(zustandsVerz, buch);
  return { konten: Object.keys(buch.konten).length, mitglieder: Object.keys(buch.mitglieder).length, eingesammelt,
    nachgezogen: n.gesperrt + n.mitglieder.length, laeufe: n.laeufe.length, ...faktorZahlen(buch, n.faktoren),
    ...passwortZahlen(buch, n) };
}

/**
 * Bewusster Neuanfang des Konto-Widerrufbuchs, wenn es verloren ist (wie widerrufbuch-neu): nur bei stehendem Server
 * und nur, wenn es KEINES gibt. Eingesammelt wird, was die Ablage gesperrt bzw. entzogen kennt; was nur im verlorenen
 * Buch stand, ist danach nicht mehr geschützt (Restrisiko, BE-3).
 * @param {{zustand: string, daten: string, serverUrl?: string, serverPruefen?: boolean}} o
 */
export async function kontowiderrufbuchNeu({ zustand, daten, serverUrl, serverPruefen = true,
  ohneWiderrufstand = null, alteZugaengeFreigeben = null }) {
  const z = zustandOrtPruefen(zustand, path.resolve(daten));
  if (serverPruefen) {
    const url = serverUrl || `http://127.0.0.1:${process.env.PORT || 3000}/gesund`;
    if (await serverLaeuft(url)) throw new SicherungsFehler(`Unter ${url} antwortet ein Server. Erst stoppen. Nichts wurde angefasst.`);
  }
  let vorhanden = null;
  try { vorhanden = await kontobuchLesen(z); } catch { vorhanden = "kaputt"; }
  if (vorhanden) throw new SicherungsFehler("Es gibt schon ein Konto-Widerrufbuch (oder ein beschädigtes) — es wird nie ersetzt. Beschädigt: die Kopie zurücklegen.", 2);
  if (await ablageBelegt(path.resolve(daten)))
    throw new SicherungsFehler("Die Ablage ist in Benutzung (Prozesssperre .prozess: ein Server läuft). Erst stoppen. Nichts wurde angefasst.");
  const buch = kontobuchNeu();
  const ankerAlt = await umschlagDaten(path.join(path.resolve(daten), "centric", dateiname(KONTOBUCH_ANKER))).catch(() => null);
  const entscheidung = ankerAlt ? entscheidungBeiVerlust({ ohneWiderrufstand, alteZugaengeFreigeben }) : null;
  if (ankerAlt && /^[0-9a-f]{32}$/.test(ankerAlt.id)) buch.ids.push(ankerAlt.id);
  const ruhend = await ruhenVorDemBuch({ z, daten: path.resolve(daten), entscheidung });
  const n = kontobuchEinsammeln(buch, await kontoStandImOrdner(path.join(path.resolve(daten), "centric")));
  if (ruhend) {
    /* Die Ruhe steht schon beim Entstehen im Buch (ein Schreibvorgang). */
    const { einschraenkungenLesen, einschraenkungenInsBuch } = await import("../server/lib/widerrufstand.mjs");
    einschraenkungenInsBuch(buch, await aufOrdnern(path.resolve(daten), z, einschraenkungenLesen));
  }
  await entscheidungVermerken({ z, befehl: "kontowiderrufbuch-neu", entscheidung, ruhend });
  await kontobuchSchreiben(z, buch);
  /* P0 (Review B3): neue Buchlinie mit Vermerk im Höchststand. */
  await aufOrdnern(path.resolve(daten), z, (st) => hoechstWerkzeug({ z, store: st, neueLinie: ["konten"] }));
  return { eintraege: n, meldung: ruhend ? ruhenMeldung(entscheidung.aktenzeichen, ruhend) : null };
}

/**
 * Bewusster Neuanfang des Widerrufbuchs, wenn es verloren ist (Server neu aufgesetzt, Zustandsverzeichnis weg, keine
 * Kopie). Nur bei stehendem Server und nur, wenn es KEIN Buch gibt. Eingesammelt wird, was die Ablage gesperrt kennt;
 * was nur im verlorenen Buch stand, ist damit nicht mehr geschützt (Restrisiko, BEREITSTELLUNG.md §5.4).
 * @param {{zustand: string, daten: string, serverUrl?: string, serverPruefen?: boolean}} o
 */
export async function widerrufbuchNeu({ zustand, daten, serverUrl, serverPruefen = true,
  ohneWiderrufstand = null, alteZugaengeFreigeben = null }) {
  const z = zustandOrtPruefen(zustand, path.resolve(daten));
  if (serverPruefen) {
    const url = serverUrl || `http://127.0.0.1:${process.env.PORT || 3000}/gesund`;
    if (await serverLaeuft(url)) throw new SicherungsFehler(`Unter ${url} antwortet ein Server. Erst stoppen. Nichts wurde angefasst.`);
  }
  let vorhanden = null;
  try { vorhanden = await buchLesen(z); } catch { vorhanden = "kaputt"; }
  if (vorhanden) throw new SicherungsFehler("Es gibt schon ein Widerrufbuch (oder ein beschädigtes) — es wird nie ersetzt. Beschädigt: die Kopie zurücklegen.", 2);
  const buch = buchNeu();
  const ankerAlt = await umschlagDaten(path.join(path.resolve(daten), "centric", dateiname(ANKER_SCHLUESSEL))).catch(() => null);
  if (ankerAlt && /^[0-9a-f]{32}$/.test(ankerAlt.id)) buch.ids.push(ankerAlt.id);
  if (await ablageBelegt(path.resolve(daten)))
    throw new SicherungsFehler("Die Ablage ist in Benutzung (Prozesssperre .prozess: ein Server läuft). Erst stoppen. Nichts wurde angefasst.");
  const entscheidung = ankerAlt ? entscheidungBeiVerlust({ ohneWiderrufstand, alteZugaengeFreigeben }) : null;
  const ruhend = await ruhenVorDemBuch({ z, daten: path.resolve(daten), entscheidung });
  if (ruhend && await kontobuchLesen(z)) {
    /* Gibt es das Konto-Buch, steht die Ruhe auch darin; sonst sammelt sie dessen Neuanfang bzw. der Serverstart ein. */
    const { einschraenkungenLesen, einschraenkungenNachtragen } = await import("../server/lib/widerrufstand.mjs");
    await aufOrdnern(path.resolve(daten), z, async (st) => einschraenkungenNachtragen(st, await einschraenkungenLesen(st)));
  }
  /* Erst jetzt einsammeln: Die eben gesperrten Codes und Verwalterschlüssel gehören ins neue Buch. */
  const a = await kontenImOrdner(path.join(path.resolve(daten), "centric"));
  const n = einsammeln(buch, a.konten, a);
  await entscheidungVermerken({ z, befehl: "widerrufbuch-neu", entscheidung, ruhend });
  await buchSchreiben(z, buch);
  /* P0 (Review B3): Eine neue Buchlinie beginnt nur hier — mit Vermerk im Höchststand (Ablage und Spiegel). */
  await aufOrdnern(path.resolve(daten), z, (st) => hoechstWerkzeug({ z, store: st, neueLinie: ["codes"] }));
  return { eintraege: n, meldung: ruhend ? ruhenMeldung(entscheidung.aktenzeichen, ruhend) : null };
}

/* ---------------------------------------------------------------------------
   BE-3 — Kopien der Widerrufbücher prüfen und VEREINIGEN (nie ersetzen)
   (server/lib/widerrufbuchsicherung.mjs; deploy/sicherung/widerrufbuch-sicherung.sh)
   --------------------------------------------------------------------------- */

/** Art eines Buchs nach seinem Dateinamen. */
const ART_VON_DATEI = Object.fromEntries(Object.entries(BUECHER).map(([art, datei]) => [datei, art]));
/** @type {Record<string, (verz: string) => Promise<any>>} */
const BUCH_LESER = { codes: (verz) => buchLesen(verz), konten: (verz) => kontobuchLesen(verz),
  loeschungen: (verz) => loeschbuchLesen(verz) };
/** @type {Record<string, (verz: string, b: any) => Promise<any>>} */
const BUCH_SCHREIBER = { codes: (verz, b) => buchSchreiben(verz, b), konten: (verz, b) => kontobuchSchreiben(verz, b),
  loeschungen: (verz, b) => loeschbuchSchreiben(verz, b) };
/* S-4: das Löschbuch (loeschungen.json) geht denselben Weg — eigene Sicherung, Vereinigen nur als Fortsetzung der Kette. */
const BUCH_ANKER = { codes: ANKER_SCHLUESSEL, konten: KONTOBUCH_ANKER, loeschungen: LOESCHBUCH_ANKER };
/* W23-01 / W26-02: JSON-Mengen-Widerrufbuch (server/lib/lohnfreigabe-zugang.mjs) — ohne HMAC-Siegel/Anker,
   geprüft über Schema (fassung 1/2, generation ^g-[0-9a-f]{16}$, eintraege String-Array), Generation und Teilmenge. */
const LOHNFREIGABE_DATEI = JSON_SET_BUECHER.lohnfreigabe;
const LOHNFREIGABE_GEN_MUSTER = /^g-[0-9a-f]{16}$/;
const UTF8_STRENG = new TextDecoder("utf-8", { fatal: true });
/** Unterordner des Zustandsverzeichnisses mit den Eingaben jeder Vereinigung (nie gelöscht). */
export const VEREINEN_SICHERUNG = "vereinen-sicherung";

/** Ohne Pfeffer lässt sich kein Siegel prüfen — und jede Kopie fiele als „falsches Siegel“ durch. */
function pfefferPflicht() {
  if (!process.env.CENTRIC_PFEFFER)
    throw new SicherungsFehler("CENTRIC_PFEFFER fehlt — ohne ihn lässt sich kein Siegel eines Widerrufbuchs prüfen. Nichts wurde angefasst.", 2);
}

/**
 * Strenge Auswertung von lohnfreigabe-widerruf.json (wie deploy/sicherung/widerrufbuch-sicherung.sh und
 * server/lib/lohnfreigabe-zugang.mjs). Wirft Error bei jedem Struktur-, Typ-, UTF-8- oder JSON-Fehler.
 * @param {Buffer} roh
 */
function lohnfreigabeParsen(roh) {
  let text;
  try { text = UTF8_STRENG.decode(roh); }
  catch { throw new Error("ungültiges UTF-8"); }
  if (!text.trim()) throw new Error("leere Datei");
  let daten;
  try { daten = JSON.parse(text); }
  catch { throw new Error("ungültiges JSON"); }
  if (!daten || typeof daten !== "object" || Array.isArray(daten))
    throw new Error("kein JSON-Objekt");
  if (!Object.hasOwn(daten, "eintraege") || !Array.isArray(daten.eintraege)
    || !daten.eintraege.every((/** @type {any} */ x) => typeof x === "string"))
    throw new Error("eintraege ist kein String-Array");
  const hatFassung = Object.hasOwn(daten, "fassung");
  const istV1 = !hatFassung || daten.fassung === 1;
  const istV2 = hatFassung && daten.fassung === 2;
  if (!istV1 && !istV2) throw new Error("ungültige fassung");
  const hatGen = Object.hasOwn(daten, "generation");
  const genGueltig = typeof daten.generation === "string" && LOHNFREIGABE_GEN_MUSTER.test(daten.generation);
  if (istV2 && !genGueltig) throw new Error("ungültige oder fehlende generation bei fassung 2");
  if (istV1 && hatGen && !genGueltig) throw new Error("ungültige generation bei fassung 1");
  return {
    daten: /** @type {Record<string, any>} */ (daten),
    fassung: istV2 ? 2 : 1,
    generation: genGueltig ? /** @type {string} */ (daten.generation) : null,
    angelegt: typeof daten.angelegt === "string" ? /** @type {string} */ (daten.angelegt) : null,
    menge: new Set(/** @type {string[]} */ (daten.eintraege)),
    roh,
  };
}

/**
 * lohnfreigabe-widerruf.json lesen und streng prüfen. Fehlt die Datei (ENOENT) und `!erforderlich`: null.
 * Symbolische Verweise und Ordner werden im Zustand abgewiesen (`linkErlaubt: false`).
 * @param {string} datei
 * @param {{erforderlich?: boolean, linkErlaubt?: boolean}} [o]
 */
async function lohnfreigabeLesen(datei, { erforderlich = false, linkErlaubt = false } = {}) {
  let st;
  try { st = linkErlaubt ? await stat(datei) : await lstat(datei); }
  catch (e) {
    if (/** @type {any} */ (e)?.code === "ENOENT" && !erforderlich) return null;
    throw new SicherungsFehler(`${path.basename(datei)}: nicht lesbar (${/** @type {any} */ (e)?.code || e})`, 2);
  }
  if (!st.isFile())
    throw new SicherungsFehler(`${path.basename(datei)}: keine reguläre Datei`, 2);
  let roh;
  try { roh = await readFile(datei); }
  catch (e) {
    if (/** @type {any} */ (e)?.code === "ENOENT" && !erforderlich) return null;
    throw new SicherungsFehler(`${path.basename(datei)}: nicht lesbar (${/** @type {any} */ (e)?.code || e})`, 2);
  }
  try { return lohnfreigabeParsen(roh); }
  catch (e) { throw new SicherungsFehler(`${path.basename(datei)}: ${/** @type {Error} */ (e).message}`, 2); }
}

/**
 * Rücksprungprüfung eines JSON-Mengenbuchs: fehlende Datei (wenn vorher nicht leer oder mit Generation),
 * geänderte Generation (inkl. Rückfall auf v1 ohne Generation) oder verlorene Einträge → fehlend > 0.
 * @param {ReturnType<typeof lohnfreigabeParsen>|null} aktuell
 * @param {ReturnType<typeof lohnfreigabeParsen>|null} vorher
 */
function lohnfreigabeVergleichen(aktuell, vorher) {
  if (!vorher) return { fehlend: 0, grund: /** @type {string|null} */ (null) };
  if (!aktuell) {
    if (vorher.menge.size > 0 || vorher.generation !== null) {
      return {
        fehlend: Math.max(1, vorher.menge.size),
        grund: `RÜCKSPRUNG (JSON-Mengenbuch): ${LOHNFREIGABE_DATEI} fehlt aktuell, war aber in der letzten Sicherung enthalten`,
      };
    }
    return { fehlend: 0, grund: null };
  }
  if (vorher.generation !== null && aktuell.generation !== vorher.generation) {
    let missing = 0;
    for (const e of vorher.menge) if (!aktuell.menge.has(e)) missing += 1;
    return {
      fehlend: 1 + missing,
      grund: `RÜCKSPRUNG (JSON-Mengenbuch): ${LOHNFREIGABE_DATEI} hat die Generation gewechselt — möglicher Rücksprung/Hostverlust`,
    };
  }
  let missing = 0;
  for (const e of vorher.menge) if (!aktuell.menge.has(e)) missing += 1;
  if (missing > 0) {
    return {
      fehlend: missing,
      grund: `RÜCKSPRUNG (JSON-Mengenbuch): ${LOHNFREIGABE_DATEI} verliert ${missing} Eintrag/Einträge gegenüber der letzten Sicherung`,
    };
  }
  return { fehlend: 0, grund: null };
}

/**
 * Vereinigungsplan für lohnfreigabe-widerruf.json: Mengenvereinigung unter Erhalt der höchsten gültigen Fassung
 * und genau einer gemeinsamen Generation; abweichende Generationen werden verweigert (Code 2).
 * @param {ReturnType<typeof lohnfreigabeParsen>|null} aktuell
 * @param {Array<{datei: string, buch: ReturnType<typeof lohnfreigabeParsen>}>} quellen
 */
function lohnfreigabeVereinenPlan(aktuell, quellen) {
  const alle = [...(aktuell ? [aktuell] : []), ...quellen.map((q) => q.buch)];
  const generationen = [...new Set(alle.map((b) => b.generation).filter((g) => g !== null))];
  if (generationen.length > 1) {
    throw new SicherungsFehler(
      `Das JSON-Mengenbuch ${LOHNFREIGABE_DATEI} hat unterschiedliche Generationen (${generationen.join(" vs. ")}) `
      + "— möglicher Rücksprung/Hostverlust. Es wird nicht vereinigt. Nichts wurde angefasst.", 2);
  }
  const zielGen = generationen[0] ?? null;
  const zielFassung = alle.some((b) => b.fassung === 2) ? 2 : 1;
  /** @type {Set<string>} */ const menge = new Set();
  for (const b of alle) for (const e of b.menge) menge.add(e);
  const basis = (aktuell && aktuell.fassung === zielFassung && aktuell.generation === zielGen ? aktuell : null)
    || alle.find((b) => b.fassung === zielFassung && b.generation === zielGen && b.angelegt !== null)
    || alle.find((b) => b.fassung === zielFassung && b.generation === zielGen)
    || aktuell
    || alle[0];
  const angelegt = basis.angelegt || alle.find((b) => b.angelegt !== null)?.angelegt || null;
  /** @type {Record<string, any>} */
  const daten = { ...basis.daten, fassung: zielFassung, eintraege: [...menge] };
  if (zielGen !== null) daten.generation = zielGen;
  else delete daten.generation;
  if (angelegt !== null) daten.angelegt = angelegt;
  const ergebnis = {
    daten,
    fassung: zielFassung,
    generation: zielGen,
    angelegt,
    menge,
    roh: Buffer.from(JSON.stringify(daten), "utf8"),
  };
  for (const e of alle) {
    if (lohnfreigabeVergleichen(ergebnis, e).fehlend > 0)
      throw new SicherungsFehler(`Vereinigung von ${LOHNFREIGABE_DATEI} unvollständig (interner Fehler). Nichts wurde angefasst.`);
  }
  let neu = 0;
  if (aktuell) {
    for (const e of menge) if (!aktuell.menge.has(e)) neu += 1;
  } else {
    neu = menge.size;
  }
  const fassungUpgrade = !!aktuell && zielFassung > aktuell.fassung;
  const genUpgrade = !!aktuell && zielGen !== null && aktuell.generation === null;
  return {
    art: "lohnfreigabe",
    datei: LOHNFREIGABE_DATEI,
    aktuell,
    quellen,
    ergebnis,
    neu,
    schreiben: !aktuell || neu > 0 || fassungUpgrade || genUpgrade,
  };
}

/**
 * Kopien finden: eine Datei mit dem Namen eines Buchs (optional auch lohnfreigabe-widerruf.json) oder ein Ordner,
 * der rekursiv durchsucht wird (z. B. das Ziel von `restic restore`; symbolische Verweise unterhalb werden übergangen).
 * @param {string[]} pfade @param {{leerErlaubt?: boolean, auchLohnfreigabe?: boolean}} [o]
 * @returns {Promise<Array<{art: string, datei: string}>>}
 */
async function kopienSammeln(pfade, { leerErlaubt = false, auchLohnfreigabe = false } = {}) {
  /** @type {Array<{art: string, datei: string}>} */ const aus = [];
  const besuchen = async (/** @type {string} */ p, /** @type {number} */ tiefe) => {
    let st;
    try { st = tiefe === 0 ? await stat(p) : await lstat(p); }
    catch (e) { throw new SicherungsFehler(`Kopie ${p} nicht lesbar (${/** @type {any} */ (e).code || e}). Nichts wurde angefasst.`, 2); }
    if (st.isSymbolicLink()) return;
    if (st.isDirectory()) {
      if (tiefe > 24) return;
      for (const n of (await readdir(p)).sort()) await besuchen(path.join(p, n), tiefe + 1);
      return;
    }
    const base = path.basename(p);
    const art = ART_VON_DATEI[base] || (auchLohnfreigabe && base === LOHNFREIGABE_DATEI ? "lohnfreigabe" : undefined);
    if (st.isFile() && art) aus.push({ art, datei: p });
  };
  for (const p of pfade) {
    const vorher = aus.length;
    await besuchen(path.resolve(p), 0);
    if (aus.length === vorher && !leerErlaubt) {
      const namen = [...Object.values(BUECHER), ...(auchLohnfreigabe ? [LOHNFREIGABE_DATEI] : [])].join(", ");
      throw new SicherungsFehler(`In ${p} liegt kein Widerrufbuch (${namen}). Nichts wurde angefasst.`, 2);
    }
  }
  return aus;
}

/** @param {string[]} pfade @param {{leerErlaubt?: boolean}} [o] */
const kopienFinden = (pfade, opts = {}) => kopienSammeln(pfade, { ...opts, auchLohnfreigabe: false });

/** Eine Kopie mit Siegelprüfung lesen (der Name der Datei ist der des Buchs, also liest der Leser ihr Verzeichnis). */
async function kopieLesen(/** @type {{art: string, datei: string}} */ k) {
  try {
    const b = await BUCH_LESER[k.art](path.dirname(k.datei));
    if (!b) throw new Error("verschwunden");
    return b;
  } catch (e) {
    const grund = String(/** @type {Error} */ (e).message || e).replace(/ — kein (Zugangscode|Konto-Zugang) gilt.*$/, "");
    throw new SicherungsFehler(`Kopie ${k.datei}: ${grund} Es wird nicht vereinigt. Nichts wurde angefasst.`, 2);
  }
}

/**
 * Nur lesend: Sind beide Bücher in `zustand` lesbar, unversehrt und gesiegelt? Mit `vorher` (Datei oder Ordner, etwa
 * die zuletzt gesicherte Kopie): Fehlt im aktuellen Buch ein Eintrag, den die Kopie kennt? Dann wurde ein älterer
 * Stand zurückgelegt („ruecksprung“). Kopie fremder Herkunft oder beschädigt: Fehler (Code 2).
 * @param {{zustand: string, vorher?: (string|null)}} o
 */
export async function widerrufbuchPruefen({ zustand, vorher = null }) {
  pfefferPflicht();
  const z = path.resolve(zustand);
  /** @type {Record<string, any>} */ const aktuell = {};
  for (const art of Object.keys(BUECHER)) {
    try { aktuell[art] = await BUCH_LESER[art](z); }
    catch (e) { throw new SicherungsFehler(`${BUECHER[art]}: ${/** @type {Error} */ (e).message}`, 2); }
  }
  const zusatzRoh = {};
  for (const [zArt, zName] of Object.entries(ZUSATZ_BUECHER)) {
    const zPfad = path.join(z, zName);
    let roh = null;
    try { roh = await readFile(zPfad); } catch (e) { if (/** @type {any} */ (e)?.code !== "ENOENT") throw new SicherungsFehler(`${zName}: nicht lesbar`, 2); }
    if (roh === null) continue;
    if (zArt === "wr4") {
      const wr4 = await wr4BuchLesen({ verz: z });
      if (!wr4.ok) throw new SicherungsFehler(`${zName}: ${wr4.grund || "HMAC-Prüfung fehlgeschlagen"}`, 2);
    } else {
      const zeilen = roh.toString("utf8").split("\n").filter((ln) => ln.trim().length > 0);
      for (let i = 0; i < zeilen.length; i += 1) {
        let obj;
        try { obj = JSON.parse(zeilen[i]); } catch { throw new SicherungsFehler(`${zName}: ungültiges JSONL in Zeile ${i + 1}`, 2); }
        if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
          throw new SicherungsFehler(`${zName}: ungültiger Eintrag in Zeile ${i + 1}`, 2);
        }
      }
    }
    zusatzRoh[zName] = roh;
  }
  const lohnfreigabeAktuell = await lohnfreigabeLesen(path.join(z, LOHNFREIGABE_DATEI));
  let fehlend = 0;
  /** @type {string[]} */ const hinweise = [];
  if (vorher) {
    for (const k of await kopienSammeln([vorher], { leerErlaubt: true, auchLohnfreigabe: true })) {
      if (k.art === "lohnfreigabe") {
        let alt;
        try { alt = await lohnfreigabeLesen(k.datei, { erforderlich: true, linkErlaubt: true }); }
        catch (e) {
          throw new SicherungsFehler(`Kopie ${k.datei}: ${/** @type {Error} */ (e).message} Es wird nicht verglichen. Nichts wurde angefasst.`, 2);
        }
        const vgl = lohnfreigabeVergleichen(lohnfreigabeAktuell, alt);
        if (vgl.fehlend > 0) {
          fehlend += vgl.fehlend;
          if (vgl.grund) hinweise.push(vgl.grund);
        }
        continue;
      }
      const alt = await kopieLesen(k);
      if (aktuell[k.art] && !gemeinsameHerkunft(aktuell[k.art], alt))
        throw new SicherungsFehler(`Die Kopie ${k.datei} stammt aus einer anderen Umgebung (keine gemeinsame Kennung).`, 2);
      fehlend += fehlendeEintraege(aktuell[k.art], alt, /** @type {any} */ (k.art));
    }
    const vorStat = await stat(vorher).catch(() => null);
    if (vorStat && vorStat.isDirectory()) {
      for (const zName of Object.values(ZUSATZ_BUECHER)) {
        let vorRoh = null;
        try { vorRoh = await readFile(path.join(vorher, zName)); } catch { vorRoh = null; }
        if (vorRoh && vorRoh.length > 0) fehlend += appendOnlyFehlend(zusatzRoh[zName] ?? null, vorRoh);
      }
    }
  }
  return { ergebnis: fehlend ? "ruecksprung" : "ok", buecher: Object.values(aktuell).filter(Boolean).length,
    codes: eintragZahl(aktuell.codes, "codes"), konten: eintragZahl(aktuell.konten, "konten"),
    loeschungen: eintragZahl(aktuell.loeschungen, "loeschungen"), fehlend,
    ...(hinweise.length ? { hinweise } : {}) };
}

/**
 * Der Kern der Vereinigung (Server steht; der Aufrufer hat das geprüft). Erst ALLES lesen und prüfen — aktuelles Buch
 * und jede Kopie mit Siegel, Herkunft (gemeinsame Kennung; Anker der Ablage) —, dann die Eingaben unter
 * <zustand>/vereinen-sicherung/<Zeit>/ ablegen, dann jedes Buch atomar neu gesiegelt schreiben. Ein Zweifel: nichts
 * angefasst. Kein Eintrag geht verloren (nachgeprüft); nichts Neues: nichts geschrieben (idempotent).
 * @param {{z: string, kopien: string[], anker: Record<string, string[]>, jetzt: Date}} o
 */
async function vereinenKern({ z, kopien, anker, jetzt }) {
  pfefferPflicht();
  const gefunden = await kopienSammeln(kopien, { auchLohnfreigabe: true });
  /** @type {Array<{art: string, datei: string, aktuell: any, quellen: Array<{datei: string, buch: any}>, ergebnis: any, neu: number, schreiben: boolean}>} */
  const plan = [];
  for (const art of Object.keys(BUECHER)) {
    let aktuell;
    try { aktuell = await BUCH_LESER[art](z); }
    catch (e) {
      throw new SicherungsFehler(`Das aktuelle ${BUECHER[art]} ist nicht in Ordnung (${/** @type {Error} */ (e).message}) `
        + "— ein beschädigtes Buch wird nicht vereinigt. Erst klären (BEREITSTELLUNG.md §5.4). Nichts wurde angefasst.", 2);
    }
    const quellen = [];
    for (const k of gefunden.filter((x) => x.art === art)) quellen.push({ datei: k.datei, buch: await kopieLesen(k) });
    if (!quellen.length) continue;
    const ankerIds = (anker[art] || []).filter((i) => /^[0-9a-f]{32}$/.test(i));
    if (aktuell && ankerIds.some((i) => !aktuell.ids.includes(i)))
      throw new SicherungsFehler(`Das aktuelle ${BUECHER[art]} gehört nicht zu dieser Ablage (Kennung des Ankers unbekannt). Nichts wurde angefasst.`, 2);
    const bezug = aktuell || (ankerIds.length ? { ids: ankerIds } : quellen[0].buch);
    for (const q of quellen)
      if (!gemeinsameHerkunft(bezug, q.buch))
        throw new SicherungsFehler(`Die Kopie ${q.datei} stammt aus einer anderen Umgebung (keine gemeinsame Kennung mit `
          + `${aktuell ? "dem aktuellen Buch" : "der Ablage"}). Es wird nicht vereinigt. Nichts wurde angefasst.`, 2);
    const basis = aktuell || (quellen.find((q) => ankerIds.some((i) => q.buch.ids.includes(i))) || quellen[0]).buch;
    const ergebnis = structuredClone(basis);
    let neu = 0;
    for (const q of quellen) neu += vereinenNach(art, ergebnis, q.buch);
    /* Nie etwas verlieren: Jede Eingabe muss im Ergebnis vollständig enthalten sein. */
    for (const e of [aktuell, ...quellen.map((q) => q.buch)])
      if (e && fehlendeEintraege(ergebnis, e, /** @type {any} */ (art)))
        throw new SicherungsFehler("Vereinigung unvollständig (interner Fehler). Nichts wurde angefasst.");
    plan.push({ art, datei: BUECHER[art], aktuell, quellen, ergebnis, neu, schreiben: !aktuell || neu > 0 });
  }
  let lfAktuell;
  try { lfAktuell = await lohnfreigabeLesen(path.join(z, LOHNFREIGABE_DATEI)); }
  catch (e) {
    throw new SicherungsFehler(`Das aktuelle ${LOHNFREIGABE_DATEI} ist nicht in Ordnung (${/** @type {Error} */ (e).message}) `
      + "— ein beschädigtes Buch wird nicht vereinigt. Erst klären (BEREITSTELLUNG.md §5.4). Nichts wurde angefasst.", 2);
  }
  const lfQuellen = [];
  for (const k of gefunden.filter((x) => x.art === "lohnfreigabe")) {
    let buch;
    try { buch = await lohnfreigabeLesen(k.datei, { erforderlich: true, linkErlaubt: true }); }
    catch (e) {
      throw new SicherungsFehler(`Kopie ${k.datei}: ${/** @type {Error} */ (e).message} Es wird nicht vereinigt. Nichts wurde angefasst.`, 2);
    }
    lfQuellen.push({ datei: k.datei, buch: /** @type {NonNullable<typeof buch>} */ (buch) });
  }
  if (lfQuellen.length) plan.push(lohnfreigabeVereinenPlan(lfAktuell, lfQuellen));
  const zuSchreiben = plan.filter((p) => p.schreiben);
  let sicherung = null;
  if (zuSchreiben.length) {
    /* Eingaben aufheben (das aktuelle Buch und jede Kopie) — vor dem ersten Schreiben, je Datei atomar. */
    sicherung = path.join(z, VEREINEN_SICHERUNG, `${stempel(jetzt)}-${randomBytes(4).toString("hex")}`);
    await mkdir(sicherung, { recursive: true, mode: 0o700 });
    const ablegen = async (/** @type {string} */ name, /** @type {Buffer} */ inhalt) => {
      const ziel = path.join(/** @type {string} */ (sicherung), name);
      const tmp = `${ziel}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
      await schreibenFest(tmp, inhalt);
      try { await rename(tmp, ziel); } catch (e) { await rm(tmp, { force: true }); throw e; }
    };
    for (const p of zuSchreiben) {
      if (p.art === "lohnfreigabe") {
        if (p.aktuell) await ablegen(`aktuell-${p.datei}`, p.aktuell.roh);
        let i = 0;
        for (const q of p.quellen) await ablegen(`kopie-${++i}-${p.datei}`, q.buch.roh);
      } else {
        if (p.aktuell) await ablegen(`aktuell-${p.datei}`, await readFile(path.join(z, p.datei)));
        let i = 0;
        for (const q of p.quellen) await ablegen(`kopie-${++i}-${p.datei}`, await readFile(q.datei));
      }
    }
    await ordnerFest(sicherung);
    for (const p of zuSchreiben) {
      if (p.art === "lohnfreigabe") {
        const ziel = path.join(z, LOHNFREIGABE_DATEI);
        const tmp = `${ziel}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
        await schreibenFest(tmp, p.ergebnis.roh);
        try { await rename(tmp, ziel); } catch (e) { await rm(tmp, { force: true }); throw e; }
        await ordnerFest(z);
      } else {
        await BUCH_SCHREIBER[p.art](z, p.ergebnis);
      }
    }
  }
  return { sicherung, buecher: plan.map((p) => ({ art: p.art, datei: p.datei, neu: p.neu, geschrieben: p.schreiben,
    neuAngelegt: !p.aktuell, kopien: p.quellen.length,
    eintraege: p.art === "lohnfreigabe" ? p.ergebnis.menge.size : eintragZahl(p.ergebnis, /** @type {"codes"|"konten"} */ (p.art)) })) };
}

/**
 * `widerrufbuch-vereinen`: Kopien (aus der Sicherung der Widerrufbücher) mit dem aktuellen Buch vereinigen — bei
 * stehendem Server. Fehlt das aktuelle Buch (Hostverlust), entsteht es aus den Kopien; deren Herkunft muss dann zum
 * Anker der Ablage passen.
 * @param {{zustand: string, kopien: string[], daten: string, serverUrl?: string, serverPruefen?: boolean, jetzt?: Date}} o
 */
export async function widerrufbuchVereinen({ zustand, kopien, daten, serverUrl, serverPruefen = true, jetzt = new Date() }) {
  const d = path.resolve(daten);
  const z = zustandOrtPruefen(zustand, d);
  if (serverPruefen) {
    const url = serverUrl || `http://127.0.0.1:${process.env.PORT || 3000}/gesund`;
    if (await serverLaeuft(url)) throw new SicherungsFehler(`Unter ${url} antwortet ein Server. Erst stoppen. Nichts wurde angefasst.`);
  }
  if (await ablageBelegt(d))
    throw new SicherungsFehler("Die Ablage ist in Benutzung (Prozesssperre .prozess: ein Server läuft). Erst stoppen. Nichts wurde angefasst.");
  /** @type {Record<string, string[]>} */ const anker = { codes: [], konten: [], loeschungen: [] };
  for (const [art, schluessel] of Object.entries(BUCH_ANKER)) {
    const a = await umschlagDaten(path.join(d, "centric", dateiname(schluessel)))
      .catch(() => { throw new SicherungsFehler(`Der Anker von ${BUECHER[art]} in der Ablage ist beschädigt. Nichts wurde angefasst.`, 2); });
    if (a && typeof a.id === "string") anker[art].push(a.id);
  }
  return vereinenKern({ z, kopien, anker, jetzt });
}

/** Meldung einer Vereinigung (nur Anzahlen und der Ordner der aufgehobenen Eingaben). */
function vereinenMeldung(/** @type {Awaited<ReturnType<typeof vereinenKern>>} */ r) {
  const teile = r.buecher.map((b) => `${b.datei}: ${b.kopien} Kopie(n), ${b.neu} neu, ${b.eintraege} Einträge`
    + (b.neuAngelegt ? " (neu aus den Kopien)" : b.geschrieben ? "" : " (nichts Neues)"));
  return `Widerrufbuch vereinigt — ${teile.join("; ") || "keine Kopie"}.`
    + (r.sicherung ? ` Eingaben aufgehoben in ${r.sicherung}.` : " Nichts geschrieben.");
}

/**
 * @param {{sicherung: string, ziel: string, ersetzen?: boolean, serverUrl?: string,
 *          serverPruefen?: boolean, jetzt?: Date, meldung?: (s: string) => void, zustand?: (string|null),
 *          widerrufbuchKopien?: string[]}} o
 *   `zustand`: Zustandsverzeichnis (CENTRIC_ZUSTAND) — dann wird die Schlüsselepoche vor dem Tausch erneuert.
 *   `widerrufbuchKopien` (BE-3): Kopien der Widerrufbücher, die VOR dem Tausch mit dem Buch vereinigt werden.
 *   S1: `widerrufstand` (Marke, die die Bücher tragen müssen) bzw. `ohneWiderrufstand` (Aktenzeichen: ohne verlässlichen
 *   Stand zurückspielen, kein alter Zugang gilt). Beides nur mit `zustand`.
 */
export async function wiederherstellen({ sicherung, ziel, ersetzen = false, serverUrl,
  serverPruefen = true, jetzt = new Date(), meldung = () => {}, zustand = null, widerrufbuchKopien = [],
  austritteUngeprueft = false, widerrufstand: erwartet = null, ohneWiderrufstand = null }) {
  sicherung = path.resolve(sicherung); ziel = path.resolve(ziel);
  if (ohneWiderrufstand !== null) aktenzeichenPruefen(ohneWiderrufstand, "--ohne-widerrufstand");
  if ((erwartet !== null || ohneWiderrufstand !== null) && !zustand)
    throw new SicherungsFehler("--widerrufstand und --ohne-widerrufstand brauchen --zustand. Nichts wurde angefasst.", 2);
  const zustandsVerz = zustand ? zustandOrtPruefen(zustand, ziel) : null;
  /* Nachprüfung S2: War das Zustandsverzeichnis vor diesem Lauf wirklich neu (keine Bücher, kein Höchststand-Spiegel, keine
     Sperre)? Nur dann darf der Weg „keine alten Zugänge“ den Höchststand neu begründen. */
  const zustandWarNeu = zustandsVerz ? await zustandIstNeu(zustandsVerz) : false;
  if (widerrufbuchKopien.length && !zustandsVerz)
    throw new SicherungsFehler("--widerrufbuch-kopie braucht --zustand (das Zustandsverzeichnis mit den Widerrufbüchern). Nichts wurde angefasst.", 2);

  const probe = await pruefen(sicherung);
  if (!probe.ok)
    throw new SicherungsFehler(`Die Sicherung ist nicht in Ordnung, nichts wurde angefasst:\n  ${probe.fehler.join("\n  ")}`);
  const manifest = probe.manifest;
  /* Nichts Flüchtiges zurückspielen, vor allem nicht die Schlüsselbindung: Sie ist das, woran der Server eine
     Wiederherstellung erkennt. */
  const fremd = manifest.dateien.map((/** @type {any} */ d) => d.pfad).filter((/** @type {string} */ p) => !gehoertInSicherung(p));
  if (fremd.length)
    throw new SicherungsFehler(`Die Sicherung enthält Dateien, die nie gesichert werden (${fremd.slice(0, 3).join(", ")}). Nichts wurde angefasst.`);

  if (manifest.pfefferPruefwert) {
    const jetztWert = pfefferPruefwert(process.env.CENTRIC_PFEFFER);
    if (jetztWert !== manifest.pfefferPruefwert)
      throw new SicherungsFehler(
        "CENTRIC_PFEFFER fehlt oder ist ein anderer als bei der Sicherung. Ohne den alten Pfeffer "
        + "findet kein Konto und kein Zugangscode zu seinem Datensatz. Nichts wurde angefasst.");
  } else {
    meldung("Warnung: Die Sicherung enthält keinen Pfeffer-Prüfwert — Pfeffer bitte selbst gegenprüfen.");
  }

  if (serverPruefen) {
    const url = serverUrl || `http://127.0.0.1:${process.env.PORT || 3000}/gesund`;
    if (await serverLaeuft(url))
      throw new SicherungsFehler(`Unter ${url} antwortet ein Server. Erst stoppen, dann wiederherstellen. Nichts wurde angefasst.`);
  }
  /* Auch ohne Serverprüfung über HTTP: Hält ein lebender Prozess die Ziel-Ablage (.prozess), wird nichts angefasst. */
  if (await ablageBelegt(ziel))
    throw new SicherungsFehler("Die Ziel-Ablage ist in Benutzung (Prozesssperre .prozess: ein Server läuft). Erst stoppen, dann wiederherstellen. Nichts wurde angefasst.");

  await mkdir(ziel, { recursive: true, mode: 0o700 });
  const vorhanden = (await readdir(ziel)).filter((n) => !n.startsWith("."));
  if (vorhanden.length && !ersetzen)
    throw new SicherungsFehler(`Das Ziel ${ziel} ist nicht leer (${vorhanden.join(", ")}). Mit --ersetzen wird der Inhalt beiseitegelegt, nicht gelöscht.`);
  /* Frühere Wiederherstellungen dieses Ziels — ein unlesbarer Vermerk
     bricht ab, bevor etwas angefasst ist (fail-closed). */
  const fruehere = await wiederherstellVermerkeLesen(ziel);

  /* Eindeutige Namen für Stufe und Beiseite-Ordner: Zeit plus Zufall. Vorher nur die Sekunde — zwei Wiederherstellungen
     derselben Wurzel in derselben Sekunde benannten in einen schon gefüllten Beiseite-Ordner um (Linux: ENOTEMPTY,
     halb verschoben). Angelegt wird ohne `recursive`: Gibt es den Namen schon, bricht es ab, statt etwas zu überschreiben. */
  const kennung = `${stempel(jetzt)}-${randomBytes(4).toString("hex")}`;

  // 1. neben dem Ziel aufbauen und nachprüfen — noch ist nichts angefasst
  const stufe = path.join(ziel, `.wiederherstellung-${kennung}`);
  await mkdir(stufe, { mode: 0o700 });
  try {
    for (const s of Object.keys(manifest.stores))
      await mkdir(path.join(stufe, s), { recursive: true, mode: 0o700 });
    for (const d of manifest.dateien) {
      const inhalt = await readFile(path.join(sicherung, "daten", d.pfad));
      if (sha256(inhalt) !== d.sha256) throw new SicherungsFehler(`Prüfsumme änderte sich beim Lesen: ${d.pfad}`);
      await schreibenFest(path.join(stufe, d.pfad), inhalt);
    }
    for (const d of manifest.dateien) {
      const echt = await readFile(path.join(stufe, d.pfad));
      if (sha256(echt) !== d.sha256) throw new SicherungsFehler(`Geschriebene Datei stimmt nicht: ${d.pfad}`);
    }
  } catch (e) {
    await rm(stufe, { recursive: true, force: true });
    throw e;
  }

  /* 1b. Schlüsselepoche erneuern, BEVOR die alten Daten an ihren Platz kommen: Misslingt das, bleibt alles, wie es war.
     Ohne Zustandsverzeichnis erkennt der Server die Wiederherstellung selbst (skbindung fehlt in jeder Sicherung). */
  if (zustandsVerz) {
    try { await epocheDateiErneuern(zustandsVerz, "wiederherstellung"); }
    catch (e) {
      await rm(stufe, { recursive: true, force: true });
      throw new SicherungsFehler(`Schlüsselepoche nicht erneuert (${/** @type {Error} */ (e).message}). Nichts wurde angefasst.`);
    }
    meldung("Schlüsselepoche erneuert: Kein früherer Sicherungsschlüssel gilt mehr.");
  } else {
    meldung("Hinweis: Kein Zustandsverzeichnis angegeben. Der Server beginnt beim ersten Gebrauch eines Schlüssels eine neue Epoche.");
  }

  /* 1c. E-M6: Widerrufbuch (server/lib/widerrufbuch.mjs), nach der Epoche (deren Erneuerung bleibt bei einem Abbruch:
     sichere Richtung). Was die LAUFENDE Ablage gesperrt kennt, kommt ins Buch; alles,
     was im Buch steht, wird in der zurückzuspielenden Kopie gesperrt — so belebt auch ein älteres Bild, das das Buch
     nicht kennt, keinen widerrufenen oder ersetzten Code. Jeder Zweifel bricht ab, bevor etwas angefasst ist. */
  /* 1c-0. BE-3: Kopien der Widerrufbücher (aus deren eigener Sicherung) zuerst mit dem Buch VEREINIGEN — nie ersetzen.
     Nach einem Hostverlust entsteht das Buch so aus den Kopien; nach einem Rücksprung über Ablage UND Zustand kehren
     die Widerrufe zurück, die nur die Kopie kennt. Herkunft: Anker der Sicherung und der bisherigen Ablage. */
  if (zustandsVerz && widerrufbuchKopien.length) {
    try {
      /** @type {Record<string, string[]>} */ const anker = { codes: [], konten: [], loeschungen: [] };
      for (const [art, schluessel] of Object.entries(BUCH_ANKER))
        for (const wurzel of [stufe, ziel]) {
          const a = await umschlagDaten(path.join(wurzel, "centric", dateiname(schluessel)))
            .catch(() => { throw new SicherungsFehler(`Der Anker von ${BUECHER[art]} ist beschädigt. Nichts wurde angefasst.`, 2); });
          if (a && typeof a.id === "string" && !anker[art].includes(a.id)) anker[art].push(a.id);
        }
      meldung(vereinenMeldung(await vereinenKern({ z: zustandsVerz, kopien: widerrufbuchKopien, anker, jetzt })));
    } catch (e) {
      await rm(stufe, { recursive: true, force: true });
      throw e instanceof SicherungsFehler ? e
        : new SicherungsFehler(`Widerrufbuch vereinigen: ${/** @type {Error} */ (e).message} Nichts wurde angefasst.`, 2);
    }
  }

  /* 1c-1. S1: Ist der Widerrufstand verlässlich? Vor jedem Schreiben in die Bücher. Fehlt ein Buch, das die Sicherung
     kennt, meldet das die Vorprüfung darunter (außer im ausdrücklichen Weg ohne Stand). */
  const verlustErlaubt = ohneWiderrufstand !== null;
  let stand = null;
  if (zustandsVerz) {
    try {
      const fehlt = !(await buchLesen(zustandsVerz).catch(() => true)) || !(await kontobuchLesen(zustandsVerz).catch(() => true));
      const bekannt = await umschlagDaten(path.join(stufe, "centric", dateiname(ANKER_SCHLUESSEL))).catch(() => true)
        || await umschlagDaten(path.join(stufe, "centric", dateiname(KONTOBUCH_ANKER))).catch(() => true);
      if (!(fehlt && bekannt) || verlustErlaubt || erwartet !== null)
        stand = await widerrufstandBeurteilen({ zustandsVerz, ziel, stufe, erwartet, ohne: ohneWiderrufstand !== null });
    } catch (e) {
      await rm(stufe, { recursive: true, force: true });
      throw e instanceof SicherungsFehler ? e
        : new SicherungsFehler(`Widerrufstand: ${/** @type {Error} */ (e).message} Nichts wurde angefasst.`, 2);
    }
  }

  if (zustandsVerz) {
    /* BE-1: Das Konto-Widerrufbuch wird VOR jedem Schreiben geprüft — ein Zweifel dort soll auch das Buch der Codes
       unberührt lassen (kein Vermerk einer Wiederherstellung, die nicht stattfand). */
    try { await kontobuchVorpruefen({ zustandsVerz, stufe, verlustErlaubt }); }
    catch (e) {
      await rm(stufe, { recursive: true, force: true });
      throw e instanceof SicherungsFehler ? e
        : new SicherungsFehler(`Konto-Widerrufbuch: ${/** @type {Error} */ (e).message} Nichts wurde angefasst.`, 2);
    }
    try {
      const w = await widerrufbuchVorbereiten({ zustandsVerz, stufe, ziel, manifest, jetzt, verlustErlaubt });
      meldung(`Widerrufbuch: ${w.eintraege} widerrufene Zugänge, ${w.eingesammelt} aus der bisherigen Ablage übernommen, `
        + `${w.nachgezogen} in der Sicherung gesperrt, ${w.marken} Marken der Ersteinrichtung und ${w.regime} Regime-Marken wiederhergestellt.`);
    } catch (e) {
      await rm(stufe, { recursive: true, force: true });
      throw e instanceof SicherungsFehler ? e
        : new SicherungsFehler(`Widerrufbuch: ${/** @type {Error} */ (e).message} Nichts wurde angefasst.`, 2);
    }
  } else {
    meldung("Hinweis: Kein Zustandsverzeichnis angegeben. Widerrufene Zugangscodes sperrt erst der Server dieser Fassung "
      + "beim Start nach — vor einem Rücksprung auf ein älteres Bild mit --zustand wiederherstellen (BEREITSTELLUNG.md §5.4).");
  }

  /* 1d. BE-1: Konto-Widerrufbuch (server/lib/kontowiderrufbuch.mjs), eigene Datei neben dem Buch der Codes. Was die
     laufende Ablage gesperrt/entzogen kennt, kommt ins Buch; was im Buch steht, wird in der Kopie nachgezogen (Konto
     gesperrt, Lauf angehoben, Mitgliedschaft entzogen). Jeder Zweifel bricht ab, bevor etwas getauscht ist. */
  if (zustandsVerz) {
    try {
      const w = await kontobuchVorbereiten({ zustandsVerz, stufe, ziel, manifest, jetzt, verlustErlaubt });
      meldung(`Konto-Widerrufbuch: ${w.konten} gesperrte Konten, ${w.mitglieder} entzogene Beziehungen, ${w.eingesammelt} `
        + `aus der bisherigen Ablage übernommen, ${w.nachgezogen} in der Sicherung nachgezogen, ${w.laeufe} Läufe angehoben.`);
      /* BE-2 A1: nur Anzahlen. */
      meldung(`Zweiter Faktor (BE-2 A1): ${w.faktorpflicht} Konten mit Pflicht-Faktor, ${w.whverbraucht} verbrauchte `
        + `Wiederherstellungscodes im Buch; ${w.whNachgezogen} Faktoren in der Sicherung nachgezogen, ${w.faktorGesperrt} `
        + "Pflicht-Faktoren fehlen in der Sicherung und sind gesperrt.");
      /* BE-1 Rest: nur Anzahlen. */
      meldung(`Passwörter (BE-1): ${w.passwoerterImBuch} abgelöste im Buch; ${w.passwoerterZurueckgesetzt} Konten trugen in der `
        + "Sicherung ein abgelöstes Passwort und sind ohne Passwort (die Personen setzen es neu).");
      if (w.faktorGesperrt)
        meldung(`ACHTUNG: ${w.faktorGesperrt} Konto/Konten hatten einen aktiven zweiten Faktor, den die Sicherung nicht kennt. Ihre `
          + "Anmeldung bleibt gesperrt (kein Geheimnis wird zurückgelegt). Erst eine jüngere Sicherung prüfen, die den Faktor "
          + "enthält; sonst Betreiberschritt laut BETRIEBSHANDBUCH.md (Wiederherstellung, Zweiter Faktor).");
    } catch (e) {
      await rm(stufe, { recursive: true, force: true });
      throw e instanceof SicherungsFehler ? e
        : new SicherungsFehler(`Konto-Widerrufbuch: ${/** @type {Error} */ (e).message} Nichts wurde angefasst.`, 2);
    }
  } else {
    meldung("Hinweis: Kein Zustandsverzeichnis angegeben. Gesperrte Konten und entzogene Mitgliedschaften zieht erst der "
      + "Server dieser Fassung beim Start nach — vor einem Rücksprung auf ein älteres Bild mit --zustand wiederherstellen.");
  }

  /* 1e. S1: Austritte nach dem Sicherungsstand. Nach den Büchern (deren Anker stehen dann in der Stufe). */
  try { await austritteAbgleichen({ ziel, stufe, zustandsVerz, jetzt, meldung, ungeprueftErlaubt: austritteUngeprueft }); }
  catch (e) {
    await rm(stufe, { recursive: true, force: true });
    throw e instanceof SicherungsFehler ? e
      : new SicherungsFehler(`Austrittsabgleich: ${/** @type {Error} */ (e).message} Nichts wurde angefasst.`, 2);
  }

  /* 1f. S1: Ruhe und Austritt aus dem Widerrufstand (widerrufstand.mjs). Zuerst, was der bisherige Stand an
     Einschränkungen trägt, ins Buch; dann das Buch auf die Kopie anwenden. */
  let ruhend = null;
  if (zustandsVerz) {
    try {
      const W = await import("../server/lib/widerrufstand.mjs");
      const bisher = await aufOrdnern(ziel, null, W.einschraenkungenLesen);
      await aufOrdnern(stufe, zustandsVerz, async (st) => {
        await W.einschraenkungenNachtragen(st, bisher);
        const n = await W.widerrufstandAnwenden(st, { jetzt });
        if (n.ruht || n.beendet) meldung(`Widerrufstand: ${n.ruht} Zugänge ruhend gesetzt, ${n.beendet} Personen mit Austritt beendet.`);
        if (ohneWiderrufstand !== null) {
          ruhend = await W.alleZugaengeRuhen(st, { jetzt });
          meldung(ruhenMeldung(ohneWiderrufstand, ruhend));
        }
        await W.einschraenkungenNachtragen(st, await W.einschraenkungenLesen(st));
      });
      if (stand) {
        meldung(`Widerrufstand: Marke ${stand.marke} (Codes ${stand.zahlen.codes}, Konten ${stand.zahlen.konten}, Löschungen `
          + `${stand.zahlen.loeschungen}), Grundlage: ${stand.weg}.`);
        await protokollieren(zustandsVerz, { zeit: jetzt.toISOString(), befehl: "wiederherstellen", weg: stand.weg,
          ...(ohneWiderrufstand !== null ? { aktenzeichen: ohneWiderrufstand } : {}), marke: stand.marke,
          sicherungErstellt: manifest.erstellt, ...(ruhend ? { zahlen: ruhend } : {}) });
        /* P0 (Betreiberentscheidung 3, 15.12.2026): Die Marke belegt nur Gleichheit, nicht, dass dieser Stand der jüngste
           ist. Ein älterer Stand wird nicht stillschweigend angenommen: Der Server startet gesperrt (Betreiber
           ausgenommen), bis `widerrufstand-freigeben` die Bücher gegen die jüngste Kopie außer Haus geprüft hat. */
        if (stand.weg === "marke") {
          const { sperreFesthalten } = await import("../server/lib/widerrufstand.mjs");
          await aufOrdnern(stufe, zustandsVerz, (st) =>
            sperreFesthalten(zustandsVerz, { quelle: "wiederherstellung-marke", buecher: [], fehlend: 0 }, null, st));
          meldung(MARKE_GESPERRT);
        }
      }
      /* P0 (Review B3): „ohne Widerrufstand“ beginnt neue Buchlinien — nur das Werkzeug vermerkt sie im Höchststand (Ablage
         und Spiegel). Sonst bleibt die Ablage wie gesichert; der Server führt beim Start Ablage- und Spiegelwert zusammen. */
      /* Review R5 / Nachprüfung S2: Ohne alte Kunden-Zugänge in der Sicherung UND in ein wirklich neues Zustandsverzeichnis
         begründet das Werkzeug den Höchststand neu mit den Büchern (sonst sperrte der Start wegen des Höchststands der
         Sicherung ohne Spiegel). Trug der Zustand schon Bücher, Spiegel oder Sperre, bleibt der Höchststand, wie er ist —
         der Server prüft beim Start dagegen (kein zweistufiges Umgehen). Betreiberkonten und benannte Verwalterschlüssel
         zählt „keine alten Zugänge“ nicht; ihr Widerruf aus einem verlorenen Buch ist damit nicht belegt. */
      if (ohneWiderrufstand !== null || (stand && stand.weg === "keine-alten-zugaenge" && zustandWarNeu))
        await aufOrdnern(stufe, zustandsVerz, (st) => hoechstWerkzeug({ z: zustandsVerz, store: st, neueLinie: ["codes", "konten"] }));
    } catch (e) {
      await rm(stufe, { recursive: true, force: true });
      throw e instanceof SicherungsFehler ? e
        : new SicherungsFehler(`Widerrufstand: ${/** @type {Error} */ (e).message} Es wurde nichts zurückgespielt.`, 2);
    }
  }

  // 2. alten Inhalt beiseite, neuen an seinen Platz — Umbenennen, nichts löschen
  let beiseite = null;
  /** @type {string[]} */ const verschoben = [];
  /** @type {string[]} */ const eingesetzt = [];
  try {
    if (vorhanden.length) {
      beiseite = path.join(ziel, `.vor-wiederherstellung-${kennung}`);
      await mkdir(beiseite, { mode: 0o700 });                        // neu und leer, nie ein vorhandener
      for (const n of vorhanden) { await rename(path.join(ziel, n), path.join(beiseite, n)); verschoben.push(n); }
    }
    for (const s of Object.keys(manifest.stores)) { await rename(path.join(stufe, s), path.join(ziel, s)); eingesetzt.push(s); }
  } catch (e) {
    /* Zurückrollen: Die Ablage soll aussehen wie vorher. (Eine schon erneuerte Schlüsselepoche bleibt — sichere Richtung.) */
    const rest = [];
    for (const s of eingesetzt.reverse()) await rename(path.join(ziel, s), path.join(stufe, s)).catch(() => rest.push(s));
    for (const n of verschoben.reverse())
      await rename(path.join(/** @type {string} */ (beiseite), n), path.join(ziel, n)).catch(() => rest.push(n));
    await rm(stufe, { recursive: true, force: true }).catch(() => {});
    if (beiseite && !rest.length) await rm(beiseite, { recursive: true, force: true }).catch(() => {});
    throw new SicherungsFehler(rest.length
      ? `Tausch misslungen (${/** @type {Error} */ (e).message}); NICHT vollständig zurückgerollt: ${rest.join(", ")} — von Hand prüfen (${beiseite}).`
      : `Tausch misslungen (${/** @type {Error} */ (e).message}); zurückgerollt, die Ablage ist unverändert.`);
  }
  await rm(stufe, { recursive: true, force: true });
  /* Vermerk der Wiederherstellung (WP-45b): Ab hier zählen die Standnummern
     ab dem Stand dieser Sicherung neu. Sicherungen, die NACH dieser, aber VOR
     der Wiederherstellung entstanden, gehören zu der verworfenen Folge —
     gleiche Nummer, anderer Inhalt. werkzeug/ablage-pruefen.mjs lehnt sie
     deshalb ab. Punktdatei: nicht in der Sicherung, für die Ablage unsichtbar. */
  /* Fortgeschrieben, nicht überschrieben: Jede frühere Wiederherstellung
     hat ihre eigene verworfene Folge (WP-45d, W1). */
  const vermerk = path.join(ziel, WIEDERHERSTELL_VERMERK);
  const vermerkTmp = `${vermerk}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  await schreibenFest(vermerkTmp, JSON.stringify({ wiederherstellungen: [...fruehere,
    { zeit: jetzt.toISOString(), sicherungErstellt: manifest.erstellt }] }));
  try { await rename(vermerkTmp, vermerk); } catch (e) { await rm(vermerkTmp, { force: true }); throw e; }
  await ordnerFest(ziel);

  if (typeof process.getuid === "function" && process.getuid() === 0)
    meldung("Hinweis: als root wiederhergestellt. Der Container läuft als uid 1000 — `chown -R 1000:1000` auf das Ziel nicht vergessen.");
  return { ziel, beiseite, dateien: manifest.dateien.length, stores: Object.keys(manifest.stores) };
}

/* ---------------------------------------------------------------------------
   S-9 Block 6.1 — Altersvorschau (nur Vorschau/Status, vor S-2 kein Löschen)
   --------------------------------------------------------------------------- */

export const RUECKWEG_MAX_TAGE = SICHERUNGS_STAFFEL_VARIANTE_1.rueckwegkopien;
export const LOKAL_MAX_TAGE = SICHERUNGS_STAFFEL_VARIANTE_1.lokaleServerkopien;
export const TEMP_RESTORE_MAX_H = SICHERUNGS_STAFFEL_VARIANTE_1.restoreTempStunden;

/**
 * Rein lesende Altersvorschau für ein Sicherungs- oder Ablageverzeichnis.
 * Vor ausdrücklicher S-2-Freigabe wird NICHTS gelöscht. Die letzte nachweislich
 * brauchbare lokale Sicherung bzw. jüngste Rückwegkopie bleibt immer geschützt.
 *
 * @param {{
 *   ziel: string,
 *   jetzt?: Date|string,
 *   rueckwegMaxTage?: number,
 *   lokalMaxTage?: number,
 *   tempRestoreMaxH?: number,
 * }} o
 */
export async function altersVorschau({
  ziel,
  jetzt = new Date(),
  rueckwegMaxTage = RUECKWEG_MAX_TAGE,
  lokalMaxTage = LOKAL_MAX_TAGE,
  tempRestoreMaxH = TEMP_RESTORE_MAX_H,
}) {
  const jetztMs = jetzt instanceof Date ? jetzt.getTime() : Date.parse(String(jetzt || ""));
  if (!Number.isFinite(jetztMs)) throw new SicherungsFehler("Bewertungszeitpunkt für Altersvorschau ist ungültig.", 2);
  const ordner = path.resolve(String(ziel || ""));
  if (!ordner) throw new SicherungsFehler("Verzeichnis für Altersvorschau fehlt.", 2);
  const grenzen = { rueckwegMaxTage, lokalMaxTage, tempRestoreMaxH };
  if (!Object.values(grenzen).every((v) => Number.isInteger(v) && v >= 1)) {
    throw new SicherungsFehler("Altersgrenzen müssen positive ganze Zahlen sein.", 2);
  }

  let liste;
  try { liste = await readdir(ordner, { withFileTypes: true }); }
  catch (e) { throw new SicherungsFehler(`Verzeichnis ${ordner} nicht lesbar: ${/** @type {any} */ (e).message}`, 2); }

  const lokal = [];
  const rueckweg = [];
  const temp = [];
  const warnungen = [];

  for (const e of liste) {
    if (e.isSymbolicLink()) continue;
    const pfad = path.join(ordner, e.name);
    let st;
    try { st = await lstat(pfad); } catch { continue; }
    if (e.name.startsWith("centric-sicherung-") && (e.isDirectory() || e.name.endsWith(".tar.gpg"))) {
      const fertigDa = e.isDirectory()
        ? await stat(path.join(pfad, "FERTIG")).then((x) => x.isFile(), () => false)
        : e.isFile();
      lokal.push({ name: e.name, mtimeMs: st.mtimeMs, fertigDa });
    } else if (e.name.startsWith(".vor-wiederherstellung-") || /\.vor-[0-9]{8}T[0-9]{6}Z\.tar\.gpg$/.test(e.name)) {
      rueckweg.push({ name: e.name, mtimeMs: st.mtimeMs });
    } else if (e.name.startsWith(".wiederherstellung-") || e.name.startsWith(".unfertig-")) {
      temp.push({ name: e.name, mtimeMs: st.mtimeMs });
    }
  }

  lokal.sort((a, b) => b.name.localeCompare(a.name));
  rueckweg.sort((a, b) => b.name.localeCompare(a.name));
  temp.sort((a, b) => b.name.localeCompare(a.name));

  const geschuetztLokal = lokal.find((x) => x.fertigDa) || lokal[0] || null;
  if (lokal.length && geschuetztLokal && !geschuetztLokal.fertigDa) {
    warnungen.push("Keine lokale Sicherung mit FERTIG-Nachweis gefunden — jüngster Eintrag bleibt geschützt.");
  }
  const stempelMuster = /\.vor-([0-9]{8}T[0-9]{6}Z)\.tar\.gpg$/;
  const stempelTeile = new Map();
  for (const x of rueckweg) {
    const m = stempelMuster.exec(x.name);
    if (!m) continue;
    const st = m[1];
    if (!stempelTeile.has(st)) stempelTeile.set(st, new Set());
    stempelTeile.get(st).add(x.name.slice(0, x.name.indexOf(`.vor-${st}.tar.gpg`)));
  }
  const sortierteStempel = [...stempelTeile.keys()].sort((a, b) => b.localeCompare(a));
  const vollstaendigerStempel = sortierteStempel.find((st) => {
    const t = stempelTeile.get(st);
    return t.has("data") && t.has("zustand") && t.has(".env");
  }) || null;
  const geschuetzterStempel = vollstaendigerStempel || sortierteStempel[0] || null;
  if (sortierteStempel.length && !vollstaendigerStempel) {
    warnungen.push("Kein vollständiger Rückwegsatz (data, zustand, .env) gefunden — jüngster Stempel bleibt geschützt.");
  }
  const geschuetztRueckwegNamen = new Set();
  if (geschuetzterStempel) {
    for (const x of rueckweg) {
      if (x.name.endsWith(`.vor-${geschuetzterStempel}.tar.gpg`)) geschuetztRueckwegNamen.add(x.name);
    }
  } else if (rueckweg[0]) {
    geschuetztRueckwegNamen.add(rueckweg[0].name);
  }

  const eintraege = [];
  const ueberfaellig = [];
  const geschuetzt = [];

  for (const x of lokal) {
    const alterTage = Math.round((Math.max(0, jetztMs - x.mtimeMs) / 86_400_000) * 100) / 100;
    const istSchutz = geschuetztLokal !== null && x.name === geschuetztLokal.name;
    const zuAlt = alterTage > lokalMaxTage;
    const rec = {
      name: x.name,
      kategorie: "lokaleServerkopien",
      alterTage,
      grenzeTage: lokalMaxTage,
      ueberfaellig: zuAlt,
      geschuetzt: istSchutz,
      ...(istSchutz ? { grund: "letzte_brauchbare_sicherung" } : {}),
    };
    eintraege.push(rec);
    if (istSchutz) {
      geschuetzt.push(rec);
      if (zuAlt) warnungen.push(`Letzte brauchbare lokale Sicherung überschreitet ${lokalMaxTage} Tage — bleibt geschützt.`);
    } else if (zuAlt) {
      ueberfaellig.push(rec);
    }
  }

  for (const x of rueckweg) {
    const alterTage = Math.round((Math.max(0, jetztMs - x.mtimeMs) / 86_400_000) * 100) / 100;
    const istSchutz = geschuetztRueckwegNamen.has(x.name);
    const zuAlt = alterTage > rueckwegMaxTage;
    const rec = {
      name: x.name,
      kategorie: "rueckwegkopien",
      alterTage,
      grenzeTage: rueckwegMaxTage,
      ueberfaellig: zuAlt,
      geschuetzt: istSchutz,
      ...(istSchutz ? { grund: "letzte_brauchbare_sicherung" } : {}),
    };
    eintraege.push(rec);
    if (istSchutz) {
      geschuetzt.push(rec);
      if (zuAlt) warnungen.push(`Jüngste Rückwegkopie überschreitet ${rueckwegMaxTage} Tage — bleibt geschützt.`);
    } else if (zuAlt) {
      ueberfaellig.push(rec);
    }
  }

  for (const x of temp) {
    const alterStunden = Math.round((Math.max(0, jetztMs - x.mtimeMs) / 3_600_000) * 100) / 100;
    const zuAlt = alterStunden > tempRestoreMaxH;
    const rec = {
      name: x.name,
      kategorie: "restoreTemp",
      alterStunden,
      grenzeStunden: tempRestoreMaxH,
      ueberfaellig: zuAlt,
      geschuetzt: false,
    };
    eintraege.push(rec);
    if (zuAlt) ueberfaellig.push(rec);
  }

  return {
    vorschau: true,
    loeschungDurchgefuehrt: false,
    hinweis: "Nur Vorschau/Status — vor ausdrücklicher S-2-Freigabe erfolgt kein automatisches Löschen.",
    grenzen,
    eintraege,
    ueberfaellig,
    geschuetzt,
    warnungen,
  };
}

/* ---------------------------------------------------------------------------
   Kommandozeile
   --------------------------------------------------------------------------- */

/** Schalter, die mehrfach angegeben werden dürfen (BE-3: mehrere Kopien). */
const MEHRFACH = ["kopie", "widerrufbuch-kopie"];

function argumente(/** @type {string[]} */ a) {
  /** @type {Record<string, string|true>} */ const o = {};
  /** @type {Record<string, string[]>} */ const mehr = {};
  for (let i = 0; i < a.length; i++) {
    if (!a[i].startsWith("--")) throw new SicherungsFehler(`Unerwartetes Argument: ${a[i]}`, 2);
    const k = a[i].slice(2);
    if (["ersetzen", "ohne-serverpruefung", "austritte-ungeprueft", "ohne-hoechststand", "linie-uebernehmen"].includes(k)) o[k] = true;
    else if (i + 1 < a.length && !a[i + 1].startsWith("--")) {
      if (MEHRFACH.includes(k)) (mehr[k] ||= []).push(a[++i]);
      else o[k] = a[++i];
    } else throw new SicherungsFehler(`--${k} braucht einen Wert`, 2);
  }
  return { o, mehr };
}

const HILFE = `Aufruf:
  ablage-sicherung.mjs sichern          [--quelle /data] --ziel <Ordner> [--ruhe <ms, Vorgabe 1000>]
                                        [--schreibhalt <Zustandsverzeichnis>/schreibhalt]
  ablage-sicherung.mjs pruefen          --sicherung <Ordner>
  ablage-sicherung.mjs altersvorschau   --ziel <Ordner>                                          (nur Vorschau/Status, löscht nichts)
  ablage-sicherung.mjs wiederherstellen --sicherung <Ordner> [--ziel /data] [--ersetzen]
                                        [--server-url <URL>] [--ohne-serverpruefung] [--zustand <Ordner>]
                                        [--widerrufbuch-kopie <Datei|Ordner> …] [--austritte-ungeprueft]
                                        [--widerrufstand <Marke> | --ohne-widerrufstand <Aktenzeichen>]
  ablage-sicherung.mjs widerrufstand    --zustand <Ordner>
  ablage-sicherung.mjs schluessel-erneuern --zustand <Ordner> [--daten /data] [--server-url <URL>] [--ohne-serverpruefung]
  ablage-sicherung.mjs widerrufbuch-neu --zustand <Ordner> [--daten /data] [--server-url <URL>] [--ohne-serverpruefung]
                                        [--ohne-widerrufstand <Aktenzeichen> | --alte-zugaenge-freigeben <Aktenzeichen>]
  ablage-sicherung.mjs kontowiderrufbuch-neu (wie widerrufbuch-neu)
  ablage-sicherung.mjs widerrufbuch-pruefen --zustand <Ordner> [--vorher <Datei|Ordner>]
  ablage-sicherung.mjs widerrufbuch-vereinen --zustand <Ordner> --kopie <Datei|Ordner> [--kopie …] [--daten /data]
                                        [--server-url <URL>] [--ohne-serverpruefung]
  ablage-sicherung.mjs sicherungsstatus-veroeffentlichen --art <widerrufbuch|widerrufbuch-probe> --eingabe <Statusdatei>
                                        --ziel <Ordner> [--kopien <Ordner mit den Büchern>]      (Host, Pfeffer aus der Umgebung)
  ablage-sicherung.mjs sicherungsstatus-pruefen --ziel <Ordner>                                (so lesen wie der Dienst; Exit 0/1)
  ablage-sicherung.mjs widerrufstand-freigeben --zustand <Ordner> --daten <Ablage> --aktenzeichen <AZ> [--kopie <Datei|Ordner> …]
                                        [--ohne-hoechststand] [--linie-uebernehmen] [--server-url <URL>] [--ohne-serverpruefung]`;

export async function main(/** @type {string[]} */ argv) {
  const [befehl, ...rest] = argv;
  const say = (/** @type {string} */ s) => console.error(s);
  try {
    const { o, mehr } = argumente(rest);
    if (befehl === "widerrufbuch-pruefen") {
      const zustand = typeof o.zustand === "string" ? o.zustand : process.env.CENTRIC_ZUSTAND;
      if (!zustand) throw new SicherungsFehler(HILFE, 2);
      const r = await widerrufbuchPruefen({ zustand, vorher: typeof o.vorher === "string" ? o.vorher : null });
      /* Eine Zeile zum Auswerten (Job, Status): nur Anzahlen, nie eine Kennung. */
      console.log(`WIDERRUFBUCH-PRUEFUNG ergebnis=${r.ergebnis} buecher=${r.buecher} codes=${r.codes} konten=${r.konten} fehlend=${r.fehlend} loeschungen=${r.loeschungen}`);
      if (r.ergebnis === "ruecksprung") {
        for (const h of r.hinweise || []) say(h);
        say(`RÜCKSPRUNG ERKANNT: ${r.fehlend} Einträge der Vergleichskopie fehlen im aktuellen Widerrufbuch. Server stoppen und `
          + "`widerrufbuch-vereinen` mit der Kopie ausführen (BEREITSTELLUNG.md §5.4).");
      }
      return r.ergebnis === "ok" ? 0 : 3;
    }
    if (befehl === "sicherungsstatus-veroeffentlichen") {
      if (typeof o.art !== "string" || !PROJEKTIONSARTEN.includes(o.art) || typeof o.eingabe !== "string" || typeof o.ziel !== "string")
        throw new SicherungsFehler(HILFE, 2);
      const pfeffer = process.env.CENTRIC_PFEFFER;
      if (!String(pfeffer || "").trim()) throw new SicherungsFehler("CENTRIC_PFEFFER fehlt — ohne Pfeffer kann der Status nicht beglaubigt werden.", 2);
      let r;
      try { r = await veroeffentlichen({ art: o.art, eingabe: o.eingabe, ziel: o.ziel, buecher: [...Object.values(BUECHER), ...Object.values(ZUSATZ_BUECHER), ...Object.values(JSON_SET_BUECHER)], pfeffer,
        kopien: typeof o.kopien === "string" ? o.kopien : null }); }
      catch (e) { throw new SicherungsFehler(`Statusbereitstellung gescheitert: ${/** @type {Error} */ (e).message}`, 1); }
      const g = await veroeffentlichtPruefen({ ziel: o.ziel, buecher: [...Object.values(BUECHER), ...Object.values(ZUSATZ_BUECHER), ...Object.values(JSON_SET_BUECHER)] });
      /* Gegenprobe wie der Dienst: ein Status, den der Dienst nicht annähme, gilt nicht als veröffentlicht. */
      const diese = o.art === "widerrufbuch-probe" ? g.probe : g.job;
      console.log(`SICHERUNGSSTATUS veroeffentlicht=${r.datei} kopien=${r.kopien} lesbar=${diese === "ok" ? "ja" : "nein"} kopienstand=${g.kopien === "ok" ? "ok" : "nein"}`);
      if (diese !== "ok" || (typeof o.kopien === "string" && g.kopien !== "ok"))
        throw new SicherungsFehler("Der Dienst würde die veröffentlichte Projektion nicht annehmen (Pfeffer verschieden?).", 1);
      return 0;
    }
    if (befehl === "sicherungsstatus-pruefen") {
      if (typeof o.ziel !== "string") throw new SicherungsFehler(HILFE, 2);
      const g = await veroeffentlichtPruefen({ ziel: o.ziel, buecher: [...Object.values(BUECHER), ...Object.values(ZUSATZ_BUECHER), ...Object.values(JSON_SET_BUECHER)] });
      console.log(`SICHERUNGSSTATUS-PRUEFUNG job=${g.job} probe=${g.probe} kopien=${g.kopien} bereit=${g.ok ? "ja" : "nein"}`);
      return g.ok ? 0 : 1;
    }
    if (befehl === "widerrufstand") {
      const zustand = typeof o.zustand === "string" ? o.zustand : process.env.CENTRIC_ZUSTAND;
      if (!zustand) throw new SicherungsFehler(HILFE, 2);
      const r = await widerrufstand({ zustand });
      console.log(`WIDERRUFSTAND marke=${r.marke} codes=${r.zahlen.codes} konten=${r.zahlen.konten} loeschungen=${r.zahlen.loeschungen}`);
      return 0;
    }
    if (befehl === "widerrufbuch-vereinen") {
      const zustand = typeof o.zustand === "string" ? o.zustand : process.env.CENTRIC_ZUSTAND;
      if (!zustand || !(mehr.kopie || []).length) throw new SicherungsFehler(HILFE, 2);
      const r = await widerrufbuchVereinen({ zustand, kopien: mehr.kopie, daten: String(o.daten || process.env.CENTRIC_DATEN || "/data"),
        serverUrl: typeof o["server-url"] === "string" ? o["server-url"] : undefined, serverPruefen: !o["ohne-serverpruefung"] });
      console.log(vereinenMeldung(r));
      return 0;
    }
    if (befehl === "widerrufstand-freigeben") {
      const zustand = typeof o.zustand === "string" ? o.zustand : process.env.CENTRIC_ZUSTAND;
      if (!zustand) throw new SicherungsFehler(HILFE, 2);
      /* Review B1: kein stiller Standard /data — die Ablage muss genannt sein. */
      const r = await widerrufstandFreigeben({ zustand, kopien: mehr.kopie || [],
        daten: typeof o.daten === "string" ? o.daten : (process.env.CENTRIC_DATEN || ""),
        aktenzeichen: typeof o.aktenzeichen === "string" ? o.aktenzeichen : "",
        ohneHoechststand: !!o["ohne-hoechststand"], linieUebernehmen: !!o["linie-uebernehmen"],
        serverUrl: typeof o["server-url"] === "string" ? o["server-url"] : undefined, serverPruefen: !o["ohne-serverpruefung"] });
      if (!r.freigegeben) { console.log(`WIDERRUFSTAND-FREIGABE nichts zu tun (${r.grund})`); return 0; }
      console.log(`WIDERRUFSTAND-FREIGABE ergebnis=freigegeben marke=${r.marke} kopien=${r.kopien} erkennungen=${r.erkennungen}`);
      say("Freigegeben: Beim nächsten Start gilt der Widerrufstand wieder. Widerrufe, die jünger sind als die jüngste geprüfte Kopie, "
        + "sind damit nicht belegt — seit deren Zeitpunkt entzogene Zugänge erneut entziehen lassen.");
      return 0;
    }
    if (befehl === "sichern") {
      if (!o.ziel) throw new SicherungsFehler(HILFE, 2);
      // Nur reine Dezimalzahlen: Number("") ist 0 und würde die Bestätigung still abschalten (z. B. --ruhe "$LEER").
      const ruhe = o.ruhe === undefined ? 1000 : (/^\d{1,6}$/.test(String(o.ruhe)) ? Number(o.ruhe) : NaN);
      if (!Number.isInteger(ruhe) || ruhe > 600000)
        throw new SicherungsFehler("--ruhe: ganze Zahl in Millisekunden, 0 bis 600000", 2);
      const r = await sichern({ quelle: String(o.quelle || process.env.CENTRIC_DATEN || "/data"),
        ziel: String(o.ziel), ruhe, meldung: say,
        schreibhalt: typeof o.schreibhalt === "string" ? o.schreibhalt : null });
      const m = r.manifest;
      say(m.konsistenz === "schreibhalt" ? "Konsistenz: unter Schreib-Halt des Servers abgeschlossen."
        : "Konsistenz: ohne Schreib-Halt (Ruhezeit).");
      console.log(`Sicherung vollständig: ${r.pfad}`);
      console.log(`  ${m.summe.dateien} Dateien, ${m.summe.bytes} Bytes`);
      for (const [s, v] of Object.entries(m.stores))
        console.log(`  ${s} (${v.klasse}): ${v.dateien} Dateien`);
      for (const [s, g] of Object.entries(m.ausgelassen))
        for (const [grund, n] of Object.entries(g)) console.log(`  bewusst ausgelassen: ${s} — ${grund}: ${n}`);
      console.log("Nächster Schritt: Kopie außerhalb des Servers ablegen und mit `pruefen` dort gegenprüfen.");
      return 0;
    }
    if (befehl === "pruefen") {
      if (!o.sicherung) throw new SicherungsFehler(HILFE, 2);
      const r = await pruefen(String(o.sicherung));
      if (!r.ok) { say(`UNGÜLTIG:\n  ${r.fehler.join("\n  ")}`); return 1; }
      console.log(`In Ordnung: ${r.manifest.summe.dateien} Dateien, erstellt ${r.manifest.erstellt}`);
      return 0;
    }
    if (befehl === "altersvorschau") {
      if (!o.ziel) throw new SicherungsFehler(HILFE, 2);
      const r = await altersVorschau({ ziel: String(o.ziel) });
      console.log(`ALTERSVORSCHAU vorschau=ja geloescht=nein rueckweg_max_tage=${r.grenzen.rueckwegMaxTage} lokal_max_tage=${r.grenzen.lokalMaxTage} temp_max_h=${r.grenzen.tempRestoreMaxH} eintraege=${r.eintraege.length} ueberfaellig=${r.ueberfaellig.length} geschuetzt=${r.geschuetzt.length}`);
      for (const w of r.warnungen) say(`WARNUNG: ${w}`);
      for (const u of r.ueberfaellig) {
        const alter = u.kategorie === "restoreTemp" ? `${u.alterStunden}h>${u.grenzeStunden}h` : `${u.alterTage}d>${u.grenzeTage}d`;
        console.log(`  UEBERFAELLIG [${u.kategorie}] ${u.name} (${alter}) — nur Vorschau, nichts gelöscht`);
      }
      return 0;
    }
    if (befehl === "wiederherstellen") {
      if (!o.sicherung) throw new SicherungsFehler(HILFE, 2);
      const r = await wiederherstellen({ sicherung: String(o.sicherung),
        ziel: String(o.ziel || process.env.CENTRIC_DATEN || "/data"), ersetzen: !!o.ersetzen,
        serverUrl: typeof o["server-url"] === "string" ? o["server-url"] : undefined,
        serverPruefen: !o["ohne-serverpruefung"], meldung: say,
        zustand: typeof o.zustand === "string" ? o.zustand : (process.env.CENTRIC_ZUSTAND || null),
        widerrufbuchKopien: mehr["widerrufbuch-kopie"] || [], austritteUngeprueft: !!o["austritte-ungeprueft"],
        widerrufstand: typeof o.widerrufstand === "string" ? o.widerrufstand : null,
        ohneWiderrufstand: typeof o["ohne-widerrufstand"] === "string" ? o["ohne-widerrufstand"] : null });
      console.log(`Wiederhergestellt: ${r.dateien} Dateien nach ${r.ziel}`);
      console.log("Sicherungsschlüssel: Alle früheren sind ungültig. Eine Leitung legt in der App neue an; Automatisierungen danach kontrolliert umstellen.");
      if (r.beiseite) console.log(`Alter Inhalt liegt in ${r.beiseite} — nach erfolgreichem Start prüfen und dann von Hand entfernen.`);
      console.log("Server jetzt starten und die Anmeldung ausprobieren.");
      return 0;
    }
    if (befehl === "schluessel-erneuern") {
      const zustand = typeof o.zustand === "string" ? o.zustand : process.env.CENTRIC_ZUSTAND;
      if (!zustand) throw new SicherungsFehler(HILFE, 2);
      await schluesselErneuern({ zustand, daten: typeof o.daten === "string" ? o.daten : undefined,
        serverUrl: typeof o["server-url"] === "string" ? o["server-url"] : undefined, serverPruefen: !o["ohne-serverpruefung"] });
      console.log("Schlüsselepoche erneuert: Kein früherer Sicherungsschlüssel gilt mehr. Eine Leitung legt in der App neue an.");
      return 0;
    }
    if (befehl === "widerrufbuch-neu") {
      const zustand = typeof o.zustand === "string" ? o.zustand : process.env.CENTRIC_ZUSTAND;
      if (!zustand) throw new SicherungsFehler(HILFE, 2);
      const r = await widerrufbuchNeu({ zustand, daten: String(o.daten || process.env.CENTRIC_DATEN || "/data"),
        serverUrl: typeof o["server-url"] === "string" ? o["server-url"] : undefined, serverPruefen: !o["ohne-serverpruefung"],
        ohneWiderrufstand: typeof o["ohne-widerrufstand"] === "string" ? o["ohne-widerrufstand"] : null,
        alteZugaengeFreigeben: typeof o["alte-zugaenge-freigeben"] === "string" ? o["alte-zugaenge-freigeben"] : null });
      if (r.meldung) say(r.meldung);
      console.log(`Widerrufbuch neu angelegt: ${r.eintraege} gesperrte Zugänge aus der Ablage übernommen. Was nur im verlorenen Buch stand, ist nicht mehr geschützt.`);
      return 0;
    }
    if (befehl === "kontowiderrufbuch-neu") {
      const zustand = typeof o.zustand === "string" ? o.zustand : process.env.CENTRIC_ZUSTAND;
      if (!zustand) throw new SicherungsFehler(HILFE, 2);
      const r = await kontowiderrufbuchNeu({ zustand, daten: String(o.daten || process.env.CENTRIC_DATEN || "/data"),
        serverUrl: typeof o["server-url"] === "string" ? o["server-url"] : undefined, serverPruefen: !o["ohne-serverpruefung"],
        ohneWiderrufstand: typeof o["ohne-widerrufstand"] === "string" ? o["ohne-widerrufstand"] : null,
        alteZugaengeFreigeben: typeof o["alte-zugaenge-freigeben"] === "string" ? o["alte-zugaenge-freigeben"] : null });
      if (r.meldung) say(r.meldung);
      console.log(`Konto-Widerrufbuch neu angelegt: ${r.eintraege} Sperren und Entzüge aus der Ablage übernommen. Was nur im verlorenen Buch stand, ist nicht mehr geschützt.`);
      return 0;
    }
    throw new SicherungsFehler(HILFE, 2);
  } catch (e) {
    if (e instanceof SicherungsFehler) { say(`FEHLER: ${e.message}`); return e.code; }
    say(`FEHLER: ${e && /** @type {Error} */ (e).stack || e}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
  && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exitCode = await main(process.argv.slice(2));
}
