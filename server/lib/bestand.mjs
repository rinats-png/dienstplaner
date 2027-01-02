/* ==========================================================================
   BESTANDSSPEICHER

   Legt einen Betrieb als Kern plus Monatsscherben ab und setzt ihn beim
   Lesen wieder zusammen. Für die Oberfläche bleibt alles wie bisher: Sie
   bekommt einen vollständigen Bestand und schickt einen vollständigen
   zurück.

   Drei Dinge kommen hinzu, die es vorher nicht gab:

   Geschrieben wird nur, was sich geändert hat. Eine Schichtzuweisung im
   August rührt die Scherbe „2026-08" an und sonst nichts.

   Zwei Planer in verschiedenen Monaten stören einander nicht mehr. Der
   Konflikt wird je Scherbe entschieden, nicht auf den ganzen Betrieb.

   Und wenn sie sich doch überschneiden, sagt die Absage, *welcher* Monat
   betroffen ist — statt nur „jemand anderes hat gespeichert".

   ---------------------------------------------------------------------------
   Wie der Abgleich funktioniert

   Für einen Drei-Wege-Abgleich braucht es den gemeinsamen Ausgangspunkt.
   Dafür liegt je Stand ein kleiner Vermerk mit den Fingerabdrücken aller
   Scherben — nicht deren Inhalt, nur je eine Zeichenkette. Der Stand ist
   eine fortlaufende Zahl und zugleich das, was die Oberfläche als ETag
   zurückbekommt.

   Beim Schreiben mit Stand 7 wird der Vermerk 7 geholt. Was der Client
   gegenüber 7 geändert hat, ist seine Arbeit; was der aktuelle Stand
   gegenüber 7 geändert hat, ist die Arbeit eines anderen. Überschneiden
   sich beide nicht, wird zusammengeführt.
   ========================================================================== */

import { erfassungAn, loeschungenAusSchreiben, loeschungenVermerken } from "./loeschbuch.mjs";
import { loeschwegKontrolliertAn } from "./schalter.mjs";
import { zerlegen, kernAbdruck, abdruckNormal, monatVon, MONATSFELDER, SPAETE_FELDER,
  kernSchluessel, scherbenSchluessel, gleicheEintraege,
  zerlegenSchritte, zusammensetzenSchritte, abdruckSchritte, scherbenKennungenSchritte } from "./scherben.mjs";
import { inHaeppchen, haeppchenUhr, tiefKopieSchritte, tiefEinfrierenSchritte, istTiefGefroren, tiefGefrorenMerken, jsonBytesSchritte, jsonSchritte, monatsTeileMerken, monatsTeileMap, hatMonatsTeile, TAKT } from "./nachgeben.mjs";
import { ketteAn } from "./kette.mjs";
import { ereignis } from "./gesund-zaehler.mjs";
import { protokoll } from "./schutz.mjs";
import { verknuepfungenMerken } from "./personenverknuepfung.mjs";
import { unterRaumsperre, sperreGehalten, sperrKontext, SPERRE_ZEITGRENZE, SPERRE_GESTOPPT } from "./raumsperre.mjs";
import { LESEN_BELEGT, LESEGRENZE, raumGroesse } from "./lesegrenze.mjs";
import { createHash, randomBytes } from "node:crypto";
import { geteiltGrenzeBytes, kannSammelSync, verzeichnisSynchronisieren } from "./ablage.mjs";
import { festMerken, istFest } from "./fest.mjs";
import v8 from "node:v8";
import { schreibKontext } from "./schreibkontext.mjs";
import { wirkungsbeginnFestschreiben } from "./schichtmodell-sperre.mjs";
/* F36 (W188): Plandaten jenseits der Frist kommen auf keinem Schreibweg zurück. */
import { plandatenFristSichern, FRIST_SCHERBENFELDER } from "./plandaten-frist.mjs";
import { loeschStichtag } from "./stempelintegritaet.mjs";
import { betriebsfolgeFortschreiben } from "./betriebsfolge.mjs";
import { berichtigungenAbgleichen } from "./modul-berichtigung.mjs";
import { rueckkehrer, entfernteKennungen, neuRuhende, ruheFortschreiben, ruheSchluessel, ZUGANG_NICHT_BEENDET } from "./rueckkehr.mjs";
import { geltendePerson } from "./personengueltig.mjs";
import { kennungenMerken, frueherVerwendet } from "./fruehere-kennungen.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { einschraenkungenFesthalten } from "./widerrufstand.mjs";
import { korrekturFingerabdruck, korrekturMitwirkendeEintragen, hatLaufendeKorrektur, laufendeKorrekturMonate, sha256FunktionSetzen, sha256HasherFunktionSetzen } from "./monatsabschluss.mjs";

sha256FunktionSetzen((text) => createHash("sha256").update(text).digest("hex"));
sha256HasherFunktionSetzen(() => createHash("sha256"));

/* Für Endpunkte, die Lesen, Prüfen und Schreiben gemeinsam schützen müssen
   (Stempeln, PUT, Wiederherstellen …): dieselbe Sperre, dieselbe Reihe. */
export { unterRaumsperre, sperreGehalten, SPERRE_ZEITGRENZE, SPERRE_GESTOPPT } from "./raumsperre.mjs";

const ALT = (raum) => `bestand:${raum}`;
/** Schlüssel eines noch nicht zerlegten Altbestands (für Leser, die Lesefehler selbst unterscheiden müssen). */
export const altBestandSchluessel = ALT;
const STAND = (raum, nr) => `stand:${raum}:${nr}`;
const STAND_ZEIGER = (raum) => `stand:${raum}:aktuell`;

/* So viele Standvermerke bleiben liegen. Zehn decken jeden realistischen
   Abstand zwischen Laden und Speichern ab; wer länger offen hat, bekommt
   eine gewöhnliche Konfliktmeldung statt eines Abgleichs. */
const VERMERKE = 10;

/* ---------------------------------------------------------------------------
   Standvermerk und Epoche (WP-48.2)

   Ein Vermerk trägt je Segment (kern, „mandantId::JJJJ-MM") einen Abdruck.
   Seit WP-48.2 ist das ein SHA-256-Präfix (scherben.mjs abdruck/kernAbdruck)
   statt des vollständigen Texts — vorher war jeder Vermerk so groß wie der
   Bestand. Vermerke älterer Server werden beim Lesen übersetzt
   (abdruckNormal); ein Vermerk, der sich nicht sicher deuten lässt, gilt als
   fehlend (fail-closed).

   Die Epoche zählt „Welten": Sie wechselt beim ersten Schreiben, beim
   Wiederherstellen (Option neueEpoche), beim Wiederanlauf nach einem Abbruch
   und wenn ein Server ohne Epoche zwischendurch geschrieben hat. Wer auf
   Erwartungswerten einer anderen Epoche arbeitet (Teilweg, WP-48.3), muss
   neu laden. Sie steht in den Metadaten des Kerns (gelesen zusammen mit dem
   Stand, also widerspruchsfrei) und im Standzeiger.
   --------------------------------------------------------------------------- */

/** Die Abdrücke eines gelesenen Vermerks in heutiger Form — null, wenn er fehlt oder unklar ist. */
function vermerkAbdruecke(v) {
  const roh = v && typeof v === "object" ? v.abdruecke : null;
  if (!roh || typeof roh !== "object" || Array.isArray(roh) || !("kern" in roh)) return null;
  const aus = {};
  for (const [id, wert] of Object.entries(roh)) {
    const n = abdruckNormal(wert);
    if (n === null) return null;
    aus[id] = n;
  }
  return aus;
}

const neueEpoche = () => randomBytes(8).toString("hex");
const epocheGueltig = (e) => typeof e === "string" && /^[0-9a-f]{8,64}$/.test(e);

/* ---------------------------------------------------------------------------
   Lesecache (WP-48.2)

   Unter der Raumsperre liest ein Schreibweg den Bestand oft zweimal: der
   Endpunkt für Rechte und Prüfungen, danach bestandSchreiben für den
   Drei-Wege-Abgleich oder den Wiederanlauf. Was bestandLesenStreng unter
   der Sperre gelesen hat, gilt deshalb bis zum nächsten Schreiben — aber nur
   - unter derselben Sperre (das Gedächtnis hängt am Sperrobjekt aus
     raumsperre.mjs und ist mit der Freigabe vergessen),
   - für dieselbe Ablage (WeakMap je Ablageobjekt),
   - solange kein Journal liegt und Kern-Stand, Kern-Zeit, Epoche und das
     Verzeichnis der Scherben unverändert sind (geprüft bei jedem Treffer),
   - als Kopie (seit W139 tiefKopieSchritte in Häppchen, dasselbe Ergebnis wie
     structuredClone) — ein Aufrufer, der das Gelesene verändert, verändert
     nicht, was der nächste liest.
   Jeder Schreibvorgang dieser Datei leert das Gedächtnis des Raums.
   --------------------------------------------------------------------------- */

/** Sperrobjekt → WeakMap(Ablage → { marke, wert }) */
const LESECACHE = new WeakMap();
/** Sperrobjekt → WeakMap(Ablage → { roh, stand, epoche, ohneJournal }) — nur nachweislich tief eingefrorener Kern unter derselben Sperre. */
const KERN_SPERRCACHE = new WeakMap();

function lesecacheLeeren(raum) {
  const k = sperrKontext(raum);
  if (k) {
    LESECACHE.delete(k);
    KERN_SPERRCACHE.delete(k);
  }
}

function kernSperrcacheSetzen(store, raum, roh, ohneJournal, zusatz = null) {
  const k = sperrKontext(raum);
  if (!k || !ohneJournal || !store || typeof store !== "object" || !roh || !istObjekt(roh.data) || !istTiefGefroren(roh.data)) return;
  let jeAblage = KERN_SPERRCACHE.get(k);
  if (!jeAblage) { jeAblage = new WeakMap(); KERN_SPERRCACHE.set(k, jeAblage); }
  jeAblage.set(store, {
    roh,
    ohneJournal: true,
    stand: roh.metadata?.stand ?? null,
    epoche: roh.metadata?.epoche ?? null,
    zeigerRoh: zusatz ? zusatz.zeigerRoh : null,
    abd: zusatz ? zusatz.abd : null,
    blobs: zusatz ? zusatz.blobs : null,
  });
}

function kernSperrcacheLesen(store, raum) {
  const k = sperrKontext(raum);
  if (!k || !store || typeof store !== "object") return null;
  const jeAblage = KERN_SPERRCACHE.get(k);
  return jeAblage ? jeAblage.get(store) || null : null;
}

/** Woran erkannt wird, dass sich die Platte seit dem Lesen bewegt hat. null: Journal liegt (nicht merken). */
async function lesemarke(store, raum) {
  if (await store.get(JOURNAL(raum), { type: "json" })) return null;
  const m = await store.getMetadata(kernSchluessel(raum));
  if (!m) return null;
  const { blobs } = await store.list({ prefix: `scherbe:${raum}:` });
  return JSON.stringify([m.metadata?.stand ?? null, m.metadata?.zeit ?? null, m.metadata?.epoche ?? null,
    blobs.map((b) => b.key)]);
}

/* ---------------------------------------------------------------------------
   Lesen
   --------------------------------------------------------------------------- */

/* ---------------------------------------------------------------------------
   Abdrücke aus dem Lesen (WP-48.6, segmentproportionale Kette)

   bestandSchreiben brauchte für jeden Schreibvorgang den Abdruck JEDER
   Scherbe (zerlegen, sortieren, SHA-256 über den ganzen Bestand) — auch der
   35 Monate, die niemand angefasst hat. Jetzt:
   - Ein strenges Lesen mit `segmente: true` merkt sich je gelesener Scherbe
     das gelesene Objekt und seinen Abdruck — gerechnet beim Lesen, bevor
     irgendein Aufrufer das Objekt sieht. Der Abdruck je Inhalt wird über den
     ETag der Ablage wiederverwendet: Der ETag ist der SHA-256 des
     gespeicherten JSON-Texts (ablage.mjs etagFuer), derselbe ETag heißt
     also derselbe Inhalt und derselbe Abdruck.
   - bestandSchreiben({ gelesen }) übernimmt für eine Scherbe den gemerkten
     Abdruck, wenn sie je Monatsfeld dieselben Schlüssel mit DENSELBEN Werten
     (===) trägt wie die gelesene (scherben.mjs gleicheEintraege) — dann ist
     ihr Abdrucktext gleich. Sonst wird gerechnet wie bisher.
   Das Ergebnis (Vermerk, geschriebene Scherben, Konflikte) ist dasselbe wie
   auf dem vollen Weg; abschaltbar über CENTRIC_KETTE_AUS=1 (kette.mjs).
   Voraussetzung: Gelesene Einträge werden nicht an Ort und Stelle verändert,
   sondern ersetzt. Das ist erzwungen, nicht nur vereinbart: Im Modus
   `segmente` sind die Einträge der gemerkten Scherben tief eingefroren
   (Object.freeze). Ein Schreibversuch an Ort und Stelle scheitert laut
   (TypeError, Module laufen strikt → 500, nichts geschrieben), statt dass die
   Scherbe als unverändert gälte und die Änderung still verloren ginge.
   --------------------------------------------------------------------------- */

/** Ergebnis eines strengen Lesens → Map(„betriebId::JJJJ-MM" → { s: gelesene Scherbe, h: ihr Abdruck }). */
const GELESEN = new WeakMap();
/** W16B-3: Ergebnis eines strengen Lesens ohne Journal-Überlagerung → { bestand, ids } für unveraenderteScherben. */
const SCHERBEN_IDS = new WeakMap();
/** Tief eingefrorene Scherbe → { ids: Set<string>, rein: boolean } (WeakMap gibt bei Verdrängung frei). */
const SCHERBE_KENNUNGEN = new WeakMap();
/** Tief eingefrorenes reines Scherbenfeld → geprüfter Monat „JJJJ-MM“ (für O(1)-Prüfung in teileGeprueft). */
const REINES_FELD_MONAT = new WeakMap();

function scherbeEintragVon(s) {
  if (!s || typeof s !== "object" || !s.felder || typeof s.felder !== "object") return null;
  const gemerkt = SCHERBE_KENNUNGEN.get(s);
  if (gemerkt) return gemerkt;
  const ids = new Set();
  let rein = typeof s.monat === "string" && MONAT.test(s.monat);
  const m0 = rein ? s.monat.charCodeAt(0) : -1;
  const m1 = rein ? s.monat.charCodeAt(1) : -1;
  const m2 = rein ? s.monat.charCodeAt(2) : -1;
  const m3 = rein ? s.monat.charCodeAt(3) : -1;
  const m5 = rein ? s.monat.charCodeAt(5) : -1;
  const m6 = rein ? s.monat.charCodeAt(6) : -1;
  let hatEigen = false;
  for (const feld of MONATSFELDER) {
    const inhalt = s.felder[feld];
    if (inhalt !== undefined && inhalt !== null
      && (typeof inhalt !== "object" || (Array.isArray(inhalt) && inhalt.length > 0))) rein = false;
    if (!inhalt || typeof inhalt !== "object") continue;
    const ks = Object.keys(inhalt);
    for (let i = 0; i < ks.length; i++) {
      const k = ks[i];
      if (m0 >= 0) {
        const p = k.indexOf("|");
        if (p >= 0 && k.length >= p + 8
          && k.charCodeAt(p + 1) === m0 && k.charCodeAt(p + 2) === m1
          && k.charCodeAt(p + 3) === m2 && k.charCodeAt(p + 4) === m3
          && k.charCodeAt(p + 5) === 45
          && k.charCodeAt(p + 6) === m5 && k.charCodeAt(p + 7) === m6) {
          hatEigen = true;
          continue;
        }
      }
      const mon = monatVon(k);
      if (mon) {
        ids.add(`${s.mandantId}::${mon}`);
        if (mon !== s.monat) rein = false;
      } else {
        rein = false;
      }
    }
  }
  if (hatEigen) ids.add(`${s.mandantId}::${s.monat}`);
  const eintrag = { ids, rein };
  if (Object.isFrozen(s)) {
    SCHERBE_KENNUNGEN.set(s, eintrag);
    if (rein) {
      for (const feld of MONATSFELDER) {
        const inhalt = s.felder[feld];
        if (inhalt && typeof inhalt === "object" && !Array.isArray(inhalt) && Object.isFrozen(inhalt)) {
          REINES_FELD_MONAT.set(inhalt, s.monat);
        }
      }
    }
  }
  return eintrag;
}

function scherbeKennungenVon(s) {
  const e = scherbeEintragVon(s);
  return e ? e.ids : null;
}

function scherbeIstRein(s) {
  const e = scherbeEintragVon(s);
  return !!(e && e.rein);
}

function kernHatMonatsdaten(kern) {
  if (!kern || !Array.isArray(kern.mandanten)) return true;
  for (const m of kern.mandanten) {
    if (!m || typeof m !== "object") continue;
    for (const feld of MONATSFELDER) {
      const inhalt = m[feld];
      if (inhalt && typeof inhalt === "object" && Object.keys(inhalt).length > 0) return true;
    }
  }
  return false;
}

function scherbenIdsMerken(erg, kern, liste) {
  if (!erg || !kern || kernHatMonatsdaten(kern)) return;
  const mIds = new Set((Array.isArray(kern.mandanten) ? kern.mandanten : [])
    .filter((m) => m && typeof m === "object").map((m) => m.id));
  const ids = new Set();
  for (const s of liste) {
    if (!s || !s.mandantId || !mIds.has(s.mandantId)) continue;
    const eigen = scherbeKennungenVon(s);
    if (!eigen) return;
    for (const id of eigen) ids.add(id);
  }
  SCHERBEN_IDS.set(erg, { bestand: erg.bestand, ids });
}
/** ETag (Inhalt) → Abdruck. Begrenzt (der Server läuft auf einem kleinen VPS): höchstens ABDRUCK_SPEICHER_MAX
    Einträge, beim Überlauf fällt der zuerst eingetragene heraus (FIFO, kein LRU: ein Treffer frischt nicht auf). Nur ein Zwischenspeicher — ein fehlender Eintrag heißt rechnen. */
const ABDRUCK_JE_ETAG = new Map();
export const ABDRUCK_SPEICHER_MAX = 20000;
/** Die Obergrenze: ABDRUCK_SPEICHER_MAX, nur nach unten verstellbar (CENTRIC_ABDRUCK_SPEICHER_MAX, für die Prüfung). */
function abdruckSpeicherGrenze() {
  const n = Number(process.env.CENTRIC_ABDRUCK_SPEICHER_MAX);
  return Number.isInteger(n) && n >= 1 && n < ABDRUCK_SPEICHER_MAX ? n : ABDRUCK_SPEICHER_MAX;
}
/** Wie viele Abdrücke gerade gemerkt sind (nur lesend, für die Prüfung). */
export const abdruckSpeicherGroesse = () => ABDRUCK_JE_ETAG.size;

/* W131: Abdruck, Abdrücke und Zerlegen in Häppchen (lib/nachgeben.mjs) — dieselben Werte wie abdruck/zerlegen
   (scherben.mjs abdruckSchritte/zerlegenSchritte), die Ereignisschleife bleibt dazwischen frei. */
const abdruckH = (s) => inHaeppchen(abdruckSchritte(s));
const zerlegenH = (b) => inHaeppchen(zerlegenSchritte(b));

async function abdruckZumEtag(etag, s) {
  let h = ABDRUCK_JE_ETAG.get(etag);
  if (h === undefined) {
    h = await abdruckH(s);
    const grenze = abdruckSpeicherGrenze();
    while (ABDRUCK_JE_ETAG.size >= grenze) ABDRUCK_JE_ETAG.delete(ABDRUCK_JE_ETAG.keys().next().value);
    ABDRUCK_JE_ETAG.set(etag, h);
  }
  return h;
}

async function gelesenerAbdruck(g) {
  if (g.h === null && g.etag) g.h = await abdruckZumEtag(g.etag, g.s);
  return g.h;
}

/** Tief einfrieren (gelesenes JSON: keine Zyklen), kooperativ in Häppchen (P42). Schon Eingefrorenes wird übersprungen. */
const tiefEinfrierenH = (x) => inHaeppchen(tiefEinfrierenSchritte(x));

/** Abdrücke eines zerlegten Bestands — unveränderte Scherben aus dem Lesen (siehe oben), sonst gerechnet. */
async function abdrueckeVon(zerlegt, info, kernAbdVorab = null) {
  if (!info || !ketteAn()) return abdruecke(zerlegt, kernAbdVorab);
  const aus = { kern: kernAbdVorab ?? kernAbdruck(zerlegt.kern) };
  const weiter = haeppchenUhr();
  for (const [id, s] of zerlegt.scherben) {
    await weiter();
    const g = info.get(id);
    aus[id] = g && gleicheEintraege(s, g.s) ? await gelesenerAbdruck(g) : await abdruckH(s);
  }
  return aus;
}

/**
 * Holt den vollständigen Bestand.
 * @returns {Promise<object|null>} — { bestand, stand, zeit, durch } oder null
 */
export function bestandLesen(store, raum) {
  return lesen(store, raum, false);
}

/** Fehlercode, wenn ein Schreibweg den Bestand nicht vollständig lesen kann. */
export const BESTAND_UNLESBAR = "BESTAND_UNLESBAR";

/**
 * Holt den vollständigen Bestand — oder wirft, wenn auch nur ein Teil davon
 * nicht lesbar ist. Für jeden Schreibweg.
 *
 * bestandLesen übergeht eine unlesbare Scherbe oder ein unlesbares
 * Verzeichnis: Zum Anzeigen ist ein Bestand mit Lücke besser als keiner.
 * Zum Schreiben ist er tödlich. Wer aus ihm einen neuen Stand baut, baut
 * ihn ohne die Lücke — und das Schreiben räumte bis November 2026 die
 * „verwaiste" Scherbe weg: Eine beschädigte Oktober-Scherbe war nach dem
 * nächsten Stempel gelöscht. Hier wird stattdessen abgebrochen (→ 503, es
 * wird nichts geschrieben), und die Datei bleibt, wie sie ist.
 *
 * @param {{merken?: boolean, segmente?: boolean}} [opt]  WP-48.6, beides nur Leistung, nie Inhalt:
 *   merken: false — unter der Sperre am Lesecache vorbei (kein Gedächtnis, keine Kopie), für einen Schreibweg,
 *   der nicht ein zweites Mal liest; segmente: true — Abdrücke der gelesenen Scherben merken (siehe oben),
 *   für bestandSchreiben({ gelesen }).
 * @returns {Promise<object|null>} wie bestandLesen; null nur, wenn es den Raum nicht gibt
 */
export function bestandLesenStreng(store, raum, opt = {}) {
  return lesen(store, raum, true, opt);
}

/**
 * Nur der Kern, streng gelesen (Messung 2026-11-29, Abschnitt 7.11): dieselbe Folge wie bestandLesenStreng —
 * Journal (überlagert), Kern, Klammer Stand/Journal/Stand, Altbestand —, aber ohne die Monatsscherben. Für Prüfungen,
 * die nur Felder des Kerns brauchen (Betrieb, Personen, Rollen: die Sitzungsprüfung jeder schreibenden Anfrage).
 * Der Bestand trägt die Felder des Kerns; Monatsfelder (MONATSFELDER) sind leer oder fehlen. Ein Raum in der
 * Altform (unzerlegt) kommt ganz, wie bei bestandLesenStreng. Kein Lesecache, keine Abdrücke.
 * @returns {Promise<object|null>} wie bestandLesenStreng; null nur, wenn es den Raum nicht gibt
 */
export function bestandKernLesenStreng(store, raum, opt = {}) {
  return lesen(store, raum, true, { nurKern: true, geteilt: opt.geteilt === true });
}

function unlesbar(raum, was, e) {
  ereignis("unlesbar");   // Fehlerzählung für /gesund (WP-05), ohne Raumnamen
  const f = /** @type {Error & {code?: string}} */ (new Error(
    `Bestand ${raum}: ${was} nicht lesbar${e ? ` (${String(e && e.message || e).slice(0, 120)})` : ""}`));
  f.code = BESTAND_UNLESBAR;
  return f;
}

/* ---------------------------------------------------------------------------
   Das Schreibjournal

   Ein Schreibvorgang berührt mehrere Dateien: Kern, eine oder mehrere
   Scherben, den Standvermerk und den Zeiger. Jede einzelne Datei schreibt
   die Ablage atomar (ablage.mjs: Zwischendatei, fsync, umbenennen) — die
   Folge aber war es nicht. Brach der Prozess zwischen zwei Scherben ab,
   blieb ein Stand, den es nie gab: Ein Eintrag, der von Monat A nach
   Monat B verschoben wurde, war in A schon weg und in B noch nicht da.

   Jetzt wird jeder Schreibvorgang zuerst vollständig als eine Datei
   abgelegt — journal:<raum>, mit allen neuen Werten, allen Löschungen und
   einer Prüfsumme. Diese eine Datei ist der Festschreibepunkt: Liegt sie
   da, gilt der neue Stand, auch wenn danach noch keine einzige Zieldatei
   geschrieben ist. Dann werden die Zieldateien geschrieben und das Journal
   gelöscht.

   - Abbruch, bevor das Journal liegt: Es gilt der alte Stand, vollständig.
   - Abbruch danach: Es gilt der neue Stand, vollständig. Jeder Leser legt
     das Journal über das, was er gelesen hat; der nächste Schreiber
     schreibt es zu Ende (journalAbschliessen) und löscht es.

   Leser kommen ohne Sperre aus und dürfen trotzdem nie einen halben Stand
   sehen. Sie lesen deshalb Journal, Kern und Scherben, dann noch einmal
   Journal und Stand des Kerns. Hat sich dazwischen etwas bewegt, lesen sie
   neu; nach einigen Versuchen warten sie auf die Sperre des Raums.
   --------------------------------------------------------------------------- */

const JOURNAL = (raum) => `journal:${raum}`;
/** Schlüssel des Schreibjournals eines Raums (für die Raumlöschung). */
export const journalSchluessel = JOURNAL;

const pruefsummeVon = (schritte) => createHash("sha256").update(JSON.stringify(schritte)).digest("hex");

const VOR_ETAGS = new WeakMap();
/** W30/ID-85: JSON + 32-Hex-Abdruck je nachweislich tief eingefrorenem Kern (WeakMap).
    Obergrenze als konservative UTF-16-Byte-Abschätzung (`json.length * 2`), gekoppelt an `geteiltGrenzeBytes()` (max. 24 MB). */
const KERN_JSON_CACHE = new WeakMap();
const KERN_JSON_CACHE_BYTES_MAX = 24 * 1024 * 1024;
const kernJsonPasst = (json) => typeof json === "string"
  && json.length * 2 <= Math.min(KERN_JSON_CACHE_BYTES_MAX, Math.floor(geteiltGrenzeBytes()));
const HASH_STUECK_ZEICHEN = 131072;

/**
 * Prüft eng und fail-closed, ob zwei JSON-Werte (z. B. neu zerlegter Kern und gespeicherter tief eingefrorener Kern)
 * identische Struktur, Prototypen, Schlüsselfolge und Werte (Object.is) besitzen; teilt bei === in O(1).
 */
function wertStrukturGleich(a, b, tiefe = 0, budget = { n: 20000 }) {
  if (Object.is(a, b)) return true;
  if (tiefe > 6 || --budget.n < 0 || !a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (typeof a.toJSON === "function" || typeof b.toJSON === "function") return false;
  const arrA = Array.isArray(a);
  if (arrA !== Array.isArray(b)) return false;
  const pa = Object.getPrototypeOf(a);
  if (pa !== Object.getPrototypeOf(b) || (pa !== Object.prototype && pa !== Array.prototype && pa !== null)) return false;
  if (arrA) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if ((i in a) !== (i in b) || !wertStrukturGleich(a[i], b[i], tiefe + 1, budget)) return false;
    }
    return true;
  }
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (let i = 0; i < ka.length; i++) {
    const k = ka[i];
    if (k !== kb[i] || !wertStrukturGleich(a[k], b[k], tiefe + 1, budget)) return false;
  }
  return true;
}

/** W30/ID-85: Kanonisiert einen strukturell identischen Kern auf den tief eingefrorenen gespeicherten Kern
    und nutzt/befüllt KERN_JSON_CACHE (WeakMap, Byte-Deckel über kernJsonPasst); gibt bei kaltem Cache
    während des SHA-256 kooperativ die Ereignisschleife frei. Fail-closed bei jedem Unterschied. */
async function kernVorbereiten(kernNeu, kernAlt) {
  if (kernNeu !== kernAlt && istTiefGefroren(kernAlt) && wertStrukturGleich(kernNeu, kernAlt)) {
    kernNeu = kernAlt;
  }
  const kernCache = istTiefGefroren(kernNeu) ? KERN_JSON_CACHE.get(kernNeu) : null;
  if (kernCache) return { kern: kernNeu, json: kernCache.json, abd: kernCache.abd };
  const json = JSON.stringify(kernNeu);
  const abd = (await sha256TeileAsync([json ?? "undefined"])).slice(0, 32);
  if (istTiefGefroren(kernNeu) && kernJsonPasst(json)) {
    KERN_JSON_CACHE.set(kernNeu, { json, abd });
  }
  return { kern: kernNeu, json, abd };
}

async function sha256TeileAsync(teile, prefix = "", sep = "", suffix = "") {
  const h = createHash("sha256");
  const weiter = haeppchenUhr();
  const speise = async (text) => {
    let i = 0;
    while (i < text.length) {
      if (i > 0) await weiter();
      let ende = Math.min(text.length, i + HASH_STUECK_ZEICHEN);
      if (ende < text.length) {
        const c = text.charCodeAt(ende - 1);
        if (c >= 0xd800 && c <= 0xdbff) ende--;
      }
      h.update(text.slice(i, ende));
      i = ende;
    }
  };
  if (prefix) await speise(prefix);
  for (let i = 0; i < teile.length; i++) {
    if (i > 0 && sep) await speise(sep);
    await speise(teile[i]);
    if (i > 0) await weiter();
  }
  if (suffix) await speise(suffix);
  return h.digest("hex");
}

async function pruefsummeAsync(schritte) {
  const h = createHash("sha256");
  let puffer = "";
  const speise = (s) => {
    puffer += s;
    if (puffer.length >= HASH_STUECK_ZEICHEN) {
      const last = puffer.charCodeAt(puffer.length - 1);
      if (last >= 0xd800 && last <= 0xdbff) {
        h.update(puffer.slice(0, -1));
        puffer = puffer.slice(-1);
      } else {
        h.update(puffer);
        puffer = "";
      }
    }
  };
  await inHaeppchen(jsonSchritte(schritte, speise));
  if (puffer) h.update(puffer);
  return h.digest("hex");
}

/**
 * P42: Serialisiert jeden Schritt-Wert einmalig für pruefsumme, journal:<raum> und schritteAusfuehren.
 * Byte-identisch zu JSON.stringify(schritte) — bei unerwarteter Schrittform direkter Rückfall auf JSON.stringify.
 */
async function schritteVorbereiten(schritte, vorJson = null) {
  const wertJson = new Array(schritte.length);
  const teile = new Array(schritte.length);
  const weiter = haeppchenUhr();
  let komplett = true;
  for (let i = 0; i < schritte.length; i++) {
    if (i > 0) await weiter();
    const s = schritte[i];
    if (s && s.art === "setzen" && typeof s.schluessel === "string") {
      const ks = Object.keys(s);
      const genauOhneMeta = ks.length === 3 && ks[0] === "art" && ks[1] === "schluessel" && ks[2] === "wert";
      const genauMitMeta = ks.length === 4 && ks[0] === "art" && ks[1] === "schluessel" && ks[2] === "wert" && ks[3] === "metadata";
      if (genauOhneMeta || genauMitMeta) {
        const w = vorJson && vorJson[i] !== undefined ? vorJson[i] : JSON.stringify(s.wert);
        if (w !== undefined) {
          wertJson[i] = w;
          if (genauOhneMeta) {
            teile[i] = `{"art":"setzen","schluessel":${JSON.stringify(s.schluessel)},"wert":${w}}`;
          } else {
            const m = JSON.stringify(s.metadata);
            teile[i] = m === undefined
              ? `{"art":"setzen","schluessel":${JSON.stringify(s.schluessel)},"wert":${w}}`
              : `{"art":"setzen","schluessel":${JSON.stringify(s.schluessel)},"wert":${w},"metadata":${m}}`;
          }
          continue;
        }
      }
    }
    komplett = false;
    teile[i] = JSON.stringify(s);
  }
  await weiter();
  const pruefsumme = komplett
    ? await sha256TeileAsync(teile, "[", ",", "]")
    : await pruefsummeAsync(schritte);
  const schritteJson = komplett ? `[${teile.join(",")}]` : JSON.stringify(schritte);
  return { schritteJson, pruefsumme, wertJson };
}

/** Das Journal lesen — null, wenn keines liegt. Unlesbar oder falsche Prüfsumme: Fehler. */
async function journalLesen(store, raum) {
  const j = await store.get(JOURNAL(raum), { type: "json" });
  if (!j) return null;
  if (!j || typeof j.id !== "string" || !Array.isArray(j.schritte) || j.pruefsumme !== pruefsummeVon(j.schritte))
    throw new Error("Journal beschädigt (Prüfsumme)");
  return j;
}

/**
 * Für das Werkzeug werkzeug/journal-pruefen.mjs: Wie steht es um das Journal
 * eines Raums? „keins", „gueltig" (wird beim nächsten Schreiben zu Ende
 * geführt) oder „beschaedigt" (sperrt den Raum, bis es beiseitegelegt ist).
 * @returns {Promise<{ zustand: "keins"|"gueltig"|"beschaedigt", grund?: string, schritte?: number }>}
 */
export async function journalPruefen(store, raum) {
  try {
    const j = await journalLesen(store, raum);
    return j ? { zustand: "gueltig", schritte: j.schritte.length } : { zustand: "keins" };
  } catch (e) {
    return { zustand: "beschaedigt", grund: String((e && e.message) || e).slice(0, 200) };
  }
}

/**
 * Schreibt ein liegengebliebenes Journal zu Ende und löscht es. Nur unter der
 * Sperre des Raums. Jeder Schritt ist wiederholbar — ein zweiter Abbruch
 * mittendrin schadet nicht, der nächste Aufruf fängt einfach von vorn an.
 * @returns {Promise<boolean>} ob es etwas zu Ende zu schreiben gab
 */
async function journalAbschliessen(store, raum) {
  let j;
  try { j = await journalLesen(store, raum); }
  catch (e) { throw unlesbar(raum, "Schreibjournal", e); }
  if (!j) return false;
  lesecacheLeeren(raum);
  await schritteAusfuehren(store, j.schritte);
  await store.delete(JOURNAL(raum));
  return true;
}

async function schritteAusfuehren(store, schritte, wertJson = null) {
  const sammel = kannSammelSync(store);
  const vorEtags = VOR_ETAGS.get(schritte) || null;
  for (let i = 0; i < schritte.length; i++) {
    const s = schritte[i];
    if (s.art === "setzen") {
      if (sammel) {
        const rohJson = wertJson && typeof wertJson[i] === "string" ? wertJson[i] : undefined;
        const etag = vorEtags && typeof vorEtags[i] === "string" ? vorEtags[i] : undefined;
        if (wertJson) wertJson[i] = undefined;
        await store.setJSON(s.schluessel, s.wert, {
          ...(s.metadata ? { metadata: s.metadata } : {}),
          ...(rohJson !== undefined ? { rohJson, rohJsonVon: s.wert } : {}),
          ...(rohJson !== undefined && etag !== undefined ? { etag } : {}),
          ohneDirSync: true,
        });
      } else {
        await store.setJSON(s.schluessel, s.wert, s.metadata ? { metadata: s.metadata } : undefined);
      }
    } else if (s.art === "loeschen") {
      await store.delete(s.schluessel);
    }
  }
  /* P42: Alle Zieldateien (jeweils mit fh.sync() + rename()) und Löschungen im gemeinsamen Verzeichnis einmalig
     auf die Platte synchronisieren, BEVOR der Aufrufer das Schreibjournal löscht. */
  if (sammel && schritte.length > 0) await verzeichnisSynchronisieren(store);
}

/* ---------------------------------------------------------------------------
   W150: Scherben eines Lesens gleichzeitig lesen (docs/acc45/TEILPUT-STUFE2.md Abschnitt 8, Abhilfe 1)

   Nacheinander kostete jede Scherbe eine eigene Runde der Ereignisschleife. Unter Last wartete ein anderer Betrieb
   bei jedem Lesen Dutzende Runden, beim Teil-PUT eines kleinen Betriebs viele weitere. Jetzt laufen höchstens
   SCHERBEN_LESEN.gleichzeitig Lesungen zugleich. Die Grenze hält Dateideskriptoren und den Speicher der gerade
   geparsten Scherben klein.
   - Das Ergebnis steht in der Reihenfolge der Liste, wie vorher.
   - Wirft eine Lesung, beginnt keine weitere. Die laufenden werden abgewartet, es bleibt also keine offene Lesung
     und keine unbehandelte Ablehnung. Geworfen wird der Fehler mit dem kleinsten Index, derselbe wie beim Lesen
     nacheinander.
   Vergleich alt (Grenze 1) gegen neu: pruefungen/w150-scherben-parallel.test.js.
   --------------------------------------------------------------------------- */

/** Höchstzahl gleichzeitiger Scherbenlesungen je Lesen. Nur für Prüfungen verstellbar (1 = nacheinander wie vor W150). */
export const SCHERBEN_LESEN = { gleichzeitig: 6 };

/**
 * `arbeit` für jedes Element der Liste, höchstens SCHERBEN_LESEN.gleichzeitig zugleich; Ergebnisse in Listenfolge.
 * @template T, R @param {T[]} liste @param {(x: T) => Promise<R>} arbeit @returns {Promise<R[]>}
 */
async function begrenztGleichzeitig(liste, arbeit) {
  const grenze = Math.max(1, Math.floor(Number(SCHERBEN_LESEN.gleichzeitig)) || 1);
  /** @type {any[]} */
  const ergebnisse = new Array(liste.length);
  let naechster = 0, fehlerIndex = -1;
  /** @type {any} */
  let fehler = null;
  const arbeiter = async () => {
    while (fehlerIndex < 0 && naechster < liste.length) {
      const i = naechster++;
      try { ergebnisse[i] = await arbeit(liste[i]); }
      catch (e) { if (fehlerIndex < 0 || i < fehlerIndex) { fehlerIndex = i; fehler = e; } }
    }
  };
  await Promise.all(Array.from({ length: Math.min(grenze, liste.length) }, arbeiter));
  if (fehlerIndex >= 0) throw fehler;
  return ergebnisse;
}

/** Kern, Altbestand und Scherben so lesen, wie sie gerade auf der Platte liegen.
    mitEtag (WP-48.6): je Scherbe zusätzlich der ETag der Ablage (derselbe Inhalt wie get). */
async function rohLesen(store, raum, versuch, kritisch, mitEtag = false, nurKern = false, geteiltKern = false) {
  const kern = await kritisch("Kern",
    () => store.getWithMetadata(kernSchluessel(raum), geteiltKern && nurKern ? GETEILT_LESEN : { type: "json" }));
  const alt = kern ? null : await kritisch("Altbestand",
    () => store.getWithMetadata(ALT(raum), { type: "json" }));
  /** @type {Map<string, any>} */
  const scherben = new Map();
  /** @type {Map<any, string>} gelesene Scherbe → ETag */
  const etags = new Map();
  if (kern && !nurKern) {
    const { blobs } = await versuch("Verzeichnis der Scherben",
      () => store.list({ prefix: `scherbe:${raum}:` }), { blobs: [] });
    /* W150: gleichzeitig, begrenzt; eingetragen in der Reihenfolge des Verzeichnisses wie vorher. */
    const gelesen = await begrenztGleichzeitig(blobs, async (b) => {
      if (mitEtag) {
        /* Geteilt (ablage.mjs): derselbe Wert und ETag; bei unverändertem Inhalt der Datei ohne erneutes Deuten.
           In diesem Modus werden die gelesenen Scherben ohnehin tief eingefroren (zusammenbauen). */
        const r = await versuch(`Scherbe ${b.key}`, () => store.getWithMetadata(b.key, GETEILT_LESEN), null);
        const s = r ? r.data : null;
        return { s, etag: s && r && typeof r.etag === "string" && r.etag ? r.etag : null };
      }
      return { s: await versuch(`Scherbe ${b.key}`, () => store.get(b.key, { type: "json" }), null), etag: null };
    });
    blobs.forEach((b, i) => {
      const { s, etag } = gelesen[i];
      if (s && etag) etags.set(s, etag);
      if (s) scherben.set(b.key, s);
      else scherben.set(b.key, undefined);           // gelistet, aber nicht (mehr) da
    });
  }
  return { kern, alt, scherben, etags };
}

/** Das Journal über das Gelesene legen: Ergebnis ist der neue, vollständige Stand. */
function ueberlagern(roh, raum, journal) {
  let kern = roh.kern;
  const scherben = new Map(roh.scherben);
  for (const s of journal.schritte) {
    if (s.schluessel === kernSchluessel(raum)) {
      kern = s.art === "setzen" ? { data: s.wert, metadata: s.metadata || {} } : null;
    } else if (s.schluessel.startsWith(`scherbe:${raum}:`)) {
      if (s.art === "setzen") scherben.set(s.schluessel, s.wert); else scherben.delete(s.schluessel);
    }
  }
  return { kern, alt: kern ? null : roh.alt, scherben, etags: roh.etags };
}

async function lesen(store, raum, streng, opt = {}) {
  /* WP-48.6: Abdrücke merken nur im strengen Lesen, auf Wunsch und mit eingeschalteter Kette. */
  /* Nur der Kern (bestandKernLesenStreng): keine Scherben, kein Lesecache, keine Abdrücke; vom Journal nur der Kern. */
  const nurKern = opt.nurKern === true;
  const geteiltKern = !!(nurKern && opt.geteilt === true && ketteAn() && store && typeof store.getWithMetadata === "function");
  const segmente = !nurKern && !!(streng && opt.segmente && ketteAn() && store && typeof store.getWithMetadata === "function");
  const merken = !nurKern && !(ketteAn() && opt.merken === false);
  const ohneScherben = (r) => (nurKern ? { ...r, scherben: new Map() } : r);
  /* Im strengen Lesen wird jeder Fehler zum Abbruch, im milden zur Lücke —
     aber nur bei einer einzelnen Scherbe oder ihrem Verzeichnis. */
  const versuch = async (was, arbeit, ersatz) => {
    try { return await arbeit(); }
    catch (e) {
      if (streng) throw unlesbar(raum, was, e);
      /* W142 (STEMPEL-SCHALTER-VORLAGE (b)): Auch die übergangene Lücke zählt für /gesund (ohne Raumnamen) — sonst
         bliebe eine beschädigte Scherbe unbemerkt, solange nur der Segmentweg (Stempel) schreibt. */
      ereignis("unlesbar");
      return ersatz;
    }
  };
  /* Journal, Kern und Altbestand sind in beiden Arten kritisch: Ein Fehler
     beim Lesen heißt „unbekannt", nie „nicht da". Bis November 2026 machte
     das milde Lesen aus einem unlesbaren Journal „kein Journal" — nach einem
     Abbruch mitten im Schreiben zeigte die Anzeige dann den neuen Kern mit
     einem Eintrag im März UND im April. Aus einem unlesbaren Kern wurde „den
     Raum gibt es nicht", und manche Aufrufer räumten daraufhin ab. */
  const kritisch = async (was, arbeit) => {
    try { return await arbeit(); } catch (e) { throw unlesbar(raum, was, e); }
  };
  const journal = () => kritisch("Schreibjournal", () => journalLesen(store, raum));
  const kernStand = () => kritisch("Kern", () => store.getMetadata(kernSchluessel(raum)))
    .then((m) => (m ? m.metadata?.stand ?? null : null));

  /* Ein einziger Durchgang, wenn kein Schreiber dazwischenkommen kann. */
  const einmal = async () => {
    const j = await journal();
    const roh = await rohLesen(store, raum, versuch, kritisch, segmente, nurKern, geteiltKern);
    return await zusammenbauen(ohneScherben(j ? ueberlagern(roh, raum, j) : roh), raum, streng, segmente, !j);
  };
  if (sperreGehalten(raum)) return streng && merken ? mitLesecache(store, raum, einmal) : einmal();

  /* Die Reihenfolge ist wesentlich: Stand, Journal, Inhalt, Journal, Stand.
     Ein Schreiber legt erst das Journal, dann den Kern (mit neuem Stand),
     dann die Scherben, und löscht das Journal zuletzt. Begann er nach dem
     ersten Blick ins Journal, schrieb er seinen Kern auch nach dem ersten
     Stand — dann ist er beim zweiten Blick entweder noch da (Journal) oder
     fertig (anderer Stand). Lag sein Journal schon beim ersten Blick da und
     ist beim zweiten noch dasselbe, ist das Gelesene samt Journal der neue
     Stand, gleich wie weit er gekommen ist.

     Ein Lesefehler (EMFILE, ein Aussetzer der Platte, eine Datei, die ein
     Schreiber unter Windows gerade ersetzt) ist oft vorübergehend: noch ein
     Versuch, kurz versetzt. Bleibt er, gilt BESTAND_UNLESBAR (→ 503). */
  let fehler = null;
  for (let n = 0; n < 4; n++) {
    if (n > 0) await new Promise((r) => setTimeout(r, 10 * n));
    try {
      const k1 = await kernStand();
      const j1 = await journal();
      const roh = await rohLesen(store, raum, versuch, kritisch, false, nurKern, geteiltKern);
      const j2 = await journal();
      const k2 = await kernStand();
      fehler = null;
      if ((j1 && j1.id) !== (j2 && j2.id)) continue;            // ein Schreibvorgang begann oder endete
      if (j1) return await zusammenbauen(ohneScherben(ueberlagern(roh, raum, j1)), raum, streng);
      const kRoh = roh.kern ? roh.kern.metadata?.stand ?? null : null;
      if (k1 !== k2 || kRoh !== k2) continue;                    // ein ganzer lief durch
      return await zusammenbauen(roh, raum, streng);
    } catch (e) {
      if (!e || e.code !== BESTAND_UNLESBAR) throw e;
      fehler = e;
    }
  }
  if (fehler) throw fehler;
  /* Es wird gerade sehr viel geschrieben: einmal unter der Sperre lesen. */
  return unterRaumsperre(raum, einmal);
}

/** Strenges Lesen unter der gehaltenen Sperre über den Lesecache (siehe oben). */
async function mitLesecache(store, raum, einmal) {
  const kontext = sperrKontext(raum);
  if (!kontext || !store || typeof store !== "object") return einmal();
  let jeAblage = LESECACHE.get(kontext);
  if (!jeAblage) { jeAblage = new WeakMap(); LESECACHE.set(kontext, jeAblage); }
  const vorher = jeAblage.get(store);
  /* Lässt sich die Marke nicht lesen, gibt es keinen Treffer: Das Lesen geht
     den gewöhnlichen Weg und meldet einen Fehler dort, wie bisher. */
  const markeJetzt = () => lesemarke(store, raum).catch(() => null);
  const marke = await markeJetzt();
  /* W139: Die Kopien laufen in Häppchen (tiefKopieSchritte, dasselbe Ergebnis wie structuredClone) — bei großen
     Beständen blockierte structuredClone die Ereignisschleife lange am Stück. Zwischen zwei Häppchen kann im selben
     Sperrkontext ein anderer Leser oder ein Schreiber laufen. Deshalb gilt eine Kopie erst, wenn danach noch alles
     stimmt: derselbe Eintrag im Gedächtnis (kein Schreiben hat es geleert) und dieselbe Marke der Platte. Sonst wird
     frisch gelesen bzw. nichts gemerkt. Gemerkt wird erst die fertige Kopie; einen Halbzustand sieht niemand. */
  const gilt = (eintrag) => LESECACHE.get(kontext) === jeAblage && jeAblage.get(store) === eintrag;
  if (vorher && marke !== null && vorher.marke === marke) {
    const wert = await inHaeppchen(tiefKopieSchritte(vorher.wert));
    if (gilt(vorher) && marke === await markeJetzt()) return wert;
  }
  jeAblage.delete(store);
  const erg = await einmal();
  /* Gemerkt wird nur ein zerlegter Bestand, ohne liegendes Journal, und nur,
     wenn sich die Platte während des Lesens und der Kopie nicht bewegt hat. */
  if (erg && !erg.unzerlegt && marke !== null) {
    const wert = await inHaeppchen(tiefKopieSchritte(erg));
    if (gilt(undefined) && marke === await markeJetzt()) jeAblage.set(store, { marke, wert });
  }
  return erg;
}

/* ---------------------------------------------------------------------------
   Geteilter Stand zum Lesen (bestandLesenGeteilt)

   Das Laden der Oberfläche las bei jedem Aufruf Kern und alle Monate neu und
   deutete sie neu — je Anfrage die Arbeit für den ganzen Bestand, auch wenn
   sich seit dem letzten Aufruf nichts geändert hat. Hier wird bei JEDEM
   Aufruf die Platte gelesen (ablage.mjs, geteilt: Inhalt je Datei als
   SHA-256 geprüft); sind Kern und alle Monate inhaltsgleich mit dem zuletzt
   zusammengesetzten Stand dieses Raums, kommt dasselbe Ergebnis zurück.

   - Dieselbe Klammer wie das strenge Lesen ohne Sperre (lesen): Kern,
     Journal, Inhalt, Journal, Kern. Statt der Standnummer wird der ganze
     Inhalt des Kerns verglichen (Stand und Zeit stehen darin) — strenger,
     nie schwächer.
   - Alles Ungewöhnliche geht den bisherigen Weg (lesen, streng) mit seinen
     Ergebnissen und Fehlern: liegendes Journal, Altform, kein Raum, eine
     verschwundene oder unlesbare Datei, ein Kern, der sich bewegt, eine
     Ablage ohne geteiltes Lesen.
   - Das Ergebnis ist tief eingefroren und gehört allen Lesern. Nur für Wege,
     die nichts daran verändern (die Antwort von GET /api/bestand).
   - Begrenzt wie das geteilte Lesen der Ablage (Größe auf der Platte); der am
     längsten unbenutzte Stand fällt heraus.
   --------------------------------------------------------------------------- */

/** So liest die Ablage geteilt (ablage.mjs). Eine Ablage, die das nicht kennt, liefert kein `inhalt` — dann gilt der bisherige Weg. */
const GETEILT_LESEN = Object.freeze({ type: "json", geteilt: true });
const geteiltGelesen = (g) => !!g && typeof g.inhalt === "string" && Number.isFinite(g.bytes) && !!g.data;
/** raum → { marke, erg, bytes }, in der Reihenfolge der letzten Benutzung. */
const GETEILTER_STAND = new Map();
let geteilterStandBytes = 0;
const geteilterStandVergessen = (raum) => {
  const e = GETEILTER_STAND.get(raum);
  if (e) { GETEILTER_STAND.delete(raum); geteilterStandBytes -= e.bytes; }
};
/** Nur für Prüfungen. */
export function geteilterStandLeeren() { GETEILTER_STAND.clear(); geteilterStandBytes = 0; AUSWAHL_FELDER.clear(); }

/* W140b: Gebundener LRU-Puffer (max. 2 Räume) für tief eingefrorene, aus reinen disjunkten Scherben
   zusammengesetzte Monatsfelder in auswahlLesen. Jeder Aufruf prüft exakt `===` (bzw. bei frisch
   geparsten kleinen Monatsscherben struktur-, schlüsselfolge- und wertidentisch via feldIdentisch),
   sodass niemals veraltete Daten entstehen und unveränderte große Felder (z. B. einstempeln/erfassung)
   weder neu allokiert noch neu eingefroren noch erneut geprüft werden müssen. */
const AUSWAHL_FELDER = new Map();
const AUSWAHL_FELDER_MAX_RAEUME = 2;
const FELD_IDENTISCH_MAX_KEYS = 4000;
const FELD_IDENTISCH_MAX_TIEFE = 16;

function wertIdentisch(a, b, tiefe, budget) {
  if (a === b) return a !== 0 || 1 / a === 1 / b;
  if (tiefe >= FELD_IDENTISCH_MAX_TIEFE || !a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const arrA = Array.isArray(a);
  if (arrA !== Array.isArray(b)) return false;
  if (arrA) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (--budget.n < 0 || !(i in a) !== !(i in b) || !wertIdentisch(a[i], b[i], tiefe + 1, budget)) return false;
    }
    return true;
  }
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (let i = 0; i < ka.length; i++) {
    const k = ka[i];
    if (--budget.n < 0 || k !== kb[i] || !wertIdentisch(a[k], b[k], tiefe + 1, budget)) return false;
  }
  return true;
}

function feldQuellenGleich(altQuellen, neuQuellen) {
  if (!altQuellen || altQuellen.length !== neuQuellen.length) return false;
  const budget = { n: 20000 };
  for (let i = 0; i < neuQuellen.length; i++) {
    const a = altQuellen[i], b = neuQuellen[i];
    if (a === b) continue;
    if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length > FELD_IDENTISCH_MAX_KEYS || ka.length !== kb.length) return false;
    for (let j = 0; j < ka.length; j++) {
      const k = ka[j];
      if (k !== kb[j] || !wertIdentisch(a[k], b[k], 1, budget)) return false;
    }
  }
  return true;
}

const ohneFeldBeitrag = (w) => w === undefined || w === null
  || (typeof w === "object" && !Array.isArray(w) && Object.keys(w).length === 0);

async function auswahlBestandBauen(raum, kernDaten, liste, weiter) {
  if (kernHatMonatsdaten(kernDaten) || !Array.isArray(kernDaten?.mandanten)) return null;
  const jeMandant = new Map();
  for (const s of liste) {
    if (!s || typeof s.mandantId !== "string" || typeof s.monat !== "string") return null;
    if (!scherbeIstRein(s)) return null;
    let ms = jeMandant.get(s.mandantId);
    if (!ms) { ms = new Map(); jeMandant.set(s.mandantId, ms); }
    if (ms.has(s.monat)) return null;
    ms.set(s.monat, s);
  }
  const gesehenIds = new Set();
  for (const m of kernDaten.mandanten) {
    if (m && typeof m === "object" && typeof m.id === "string") {
      if (gesehenIds.has(m.id)) return null;
      gesehenIds.add(m.id);
    }
  }
  for (const m of kernDaten.mandanten) {
    if (!m || typeof m !== "object" || !jeMandant.has(m.id)) continue;
    for (const feld of MONATSFELDER) {
      if (!ohneFeldBeitrag(m[feld])) return null;
    }
  }
  let raumCache = AUSWAHL_FELDER.get(raum);
  if (raumCache) {
    AUSWAHL_FELDER.delete(raum);
    AUSWAHL_FELDER.set(raum, raumCache);
  } else {
    raumCache = new Map();
    AUSWAHL_FELDER.set(raum, raumCache);
    while (AUSWAHL_FELDER.size > AUSWAHL_FELDER_MAX_RAEUME) AUSWAHL_FELDER.delete(AUSWAHL_FELDER.keys().next().value);
  }
  const mandanten = [];
  for (const m of kernDaten.mandanten) {
    if (!m || typeof m !== "object") { mandanten.push(m); continue; }
    const ms = jeMandant.get(m.id);
    if (!ms || !ms.size) { mandanten.push(m); continue; }
    const meine = [...ms.values()];
    let mCache = raumCache.get(m.id);
    if (!mCache) { mCache = {}; raumCache.set(m.id, mCache); }
    const zusammen = { ...m };
    for (const feld of MONATSFELDER) {
      await weiter();
      if (SPAETE_FELDER.has(feld) && !(feld in m)
        && !meine.some((s) => s.felder && s.felder[feld] && Object.keys(s.felder[feld]).length)) continue;
      const quellen = meine.map((s) => (s.felder && s.felder[feld]) || undefined);
      const prev = mCache[feld];
      if (prev && feldQuellenGleich(prev.quellen, quellen)) {
        zusammen[feld] = prev.obj;
        continue;
      }
      const ziel = {};
      const nachMonat = new Map();
      let alleQuellenTiefGefroren = true;
      let feldReiheOk = true;
      let z = 0;
      for (let i = 0; i < meine.length; i++) {
        const s = meine[i];
        const src = quellen[i];
        if (src) {
          if (!istTiefGefroren(src)) alleQuellenTiefGefroren = false;
          if (typeof src === "object" && !Array.isArray(src)) {
            const ks = Object.keys(src);
            for (let j = 0; j < ks.length; j++) {
              const k = ks[j];
              ziel[k] = src[k];
              if ((++z & 255) === 0) await weiter();
            }
            if (ks.length > 0) nachMonat.set(s.monat, src);
          } else {
            Object.assign(ziel, src);
            if (Array.isArray(src) && src.length > 0) feldReiheOk = false;
            else if (!Array.isArray(src)) feldReiheOk = false;
          }
        }
        await weiter();
      }
      Object.freeze(ziel);
      if (alleQuellenTiefGefroren) tiefGefrorenMerken(ziel);
      monatsTeileMerken(ziel, nachMonat, { reihenfolgeGleich: feldReiheOk });
      mCache[feld] = { quellen, obj: ziel };
      zusammen[feld] = ziel;
    }
    mandanten.push(zusammen);
  }
  return { ...kernDaten, mandanten };
}
/** Nur für Prüfungen und Messung: Zahl der gemerkten Stände. */
export const geteilterStandZahl = () => GETEILTER_STAND.size;

/** Ein Durchgang; null = nicht auf diesem Weg (der Aufrufer liest wie bisher), "nochmal" = der Kern hat sich bewegt. */
async function geteiltEinmal(store, raum) {
  const kernLesen = () => store.getWithMetadata(kernSchluessel(raum), GETEILT_LESEN);
  const k1 = await kernLesen();
  if (!geteiltGelesen(k1) || await journalLesen(store, raum)) return null;
  const kern = await kernLesen();
  if (!geteiltGelesen(kern)) return null;
  const { blobs } = await store.list({ prefix: `scherbe:${raum}:` });
  const gelesen = await begrenztGleichzeitig(blobs, (b) => store.getWithMetadata(b.key, GETEILT_LESEN));
  if (gelesen.some((g) => !geteiltGelesen(g))) return null;
  if (await journalLesen(store, raum)) return null;
  const k2 = await kernLesen();
  if (!geteiltGelesen(k2)) return null;
  if (k1.inhalt !== kern.inhalt || kern.inhalt !== k2.inhalt) return "nochmal";
  const marke = createHash("sha256").update(JSON.stringify([kern.inhalt, blobs.map((b, i) => [b.key, gelesen[i].inhalt])])).digest("hex");
  const alt = GETEILTER_STAND.get(raum);
  if (alt && alt.marke === marke) {
    GETEILTER_STAND.delete(raum);
    GETEILTER_STAND.set(raum, alt);
    return alt.erg;
  }
  geteilterStandVergessen(raum);
  const scherbenListe = gelesen.map((g) => g.data);
  const vorherTeile = alt ? alt.teile : null;
  const vorabFelder = vorabMonatsfelder(kern.data, scherbenListe, vorherTeile);
  const erg = await zusammenbauen({ kern, alt: null, scherben: new Map(blobs.map((b, i) => [b.key, gelesen[i].data])), etags: null },
    raum, true, false, false, vorabFelder);
  const teile = monatsfelderUebernehmen(erg, kern.data, scherbenListe, vorherTeile);
  /* Felder, die ausschließlich aus bewiesen tief eingefrorenen Scherbenfeldern (ohne Kernbeitrag) gemergt wurden,
     nur flach einfrieren und als tief eingefroren markieren — spart das erneute Object.keys über alle Einträge. */
  const ergMandanten = Array.isArray(erg.bestand?.mandanten) ? erg.bestand.mandanten : [];
  const kernMandanten = Array.isArray(kern.data?.mandanten) ? kern.data.mandanten : [];
  const mandantNachId = new Map();
  for (let i = 0; i < ergMandanten.length; i++) {
    const em = ergMandanten[i];
    if (em && typeof em === "object" && typeof em.id === "string" && teile.has(em.id)) {
      mandantNachId.set(em.id, { m: em, k: kernMandanten[i] });
    }
  }
  for (const [mId, t] of teile) {
    const paar = mandantNachId.get(mId);
    if (!paar) continue;
    for (const feld of MONATSFELDER) {
      if (!t.leer.has(feld)) continue;
      const feldObj = t.felder[feld];
      if (!feldObj || typeof feldObj !== "object" || Array.isArray(feldObj) || Object.isFrozen(feldObj)) continue;
      if (paar.k && feldObj === paar.k[feld]) continue;
      if (t.scherben.every((sch) => {
        const f = sch && sch.felder ? sch.felder[feld] : undefined;
        return f === undefined || f === null || istTiefGefroren(f);
      })) {
        Object.freeze(feldObj);
        tiefGefrorenMerken(feldObj);
      }
    }
  }
  await tiefEinfrierenH(erg);
  /* Fest (lib/fest.mjs): jeder Betrieb und seine Feldwerte — Sicht und Versionen dürfen sich dazu Ergebnisse merken. */
  for (const m of ergMandanten) {
    if (!m || typeof m !== "object") continue;
    festMerken(m);
    for (const w of Object.values(m)) festMerken(w);
  }
  /* P42: Für saubere, disjunkte Monatsscherben ohne Kernbeitrag die eingefrorenen Scherbenfelder je Monat merken,
     damit jsonBytesFestSchritte (bytesMerkenH) und monatsTexte unveränderte Monate in O(1) wiederverwenden. */
  for (const t of teile.values()) {
    const ms = new Map();
    let rein = t.scherben.length > 0;
    for (const sch of t.scherben) {
      if (!sch || typeof sch.monat !== "string" || ms.has(sch.monat) || !scherbeIstRein(sch)) { rein = false; break; }
      ms.set(sch.monat, sch);
    }
    if (!rein) continue;
    for (const feld of MONATSFELDER) {
      if (!t.leer.has(feld)) continue;
      const feldObj = t.felder[feld];
      if (!feldObj || hatMonatsTeile(feldObj)) continue;
      const nachMonat = new Map();
      let feldReiheOk = true;
      for (const [mon, sch] of ms) {
        const f = sch.felder && sch.felder[feld];
        if (f && typeof f === "object" && !Array.isArray(f) && Object.keys(f).length > 0) nachMonat.set(mon, f);
        else if (f && (typeof f !== "object" || (Array.isArray(f) && f.length > 0))) feldReiheOk = false;
      }
      monatsTeileMerken(feldObj, nachMonat, { reihenfolgeGleich: feldReiheOk });
    }
  }
  const bytes = kern.bytes + gelesen.reduce((a, g) => a + g.bytes, 0);
  const grenze = geteiltGrenzeBytes();
  if (bytes > grenze) return erg;
  geteilterStandVergessen(raum);
  while (geteilterStandBytes + bytes > grenze && GETEILTER_STAND.size) geteilterStandVergessen(GETEILTER_STAND.keys().next().value);
  GETEILTER_STAND.set(raum, { marke, erg, bytes, teile });
  geteilterStandBytes += bytes;
  return erg;
}

/* Ein neuer Stand, in dem sich nur der Kern oder einzelne Monate geändert haben: Die zusammengesetzten Monatsfelder eines
   Betriebs (zusammensetzen: Kernanteil des Felds, darüber die Scherben des Betriebs in ihrer Folge) hängen nur an diesen
   Eingaben. Sind die Scherben des Betriebs DIESELBEN Objekte wie beim vorigen Stand (geteilt gelesen: gleicher Inhalt der
   Datei) und trägt der Kern in dem Feld beide Male nichts bei, ist das Ergebnis inhaltsgleich — dann wird das vorige
   (feste) Objekt übernommen, und was sich Sicht und Versionen dazu gemerkt haben, gilt weiter. Sonst bleibt das neu
   zusammengesetzte. Vor dem Einfrieren aufrufen. Ergebnis: die Angaben dieses Stands für den nächsten Vergleich. */
function gleicheFeldScherben(scherben, alt, feld) {
  if (!alt || alt.scherben.length !== scherben.length) return false;
  for (let j = 0; j < scherben.length; j++) {
    const sch = scherben[j], a = alt.scherben[j];
    if (!sch || !a || sch.monat !== a.monat) return false;
    if (sch !== a) {
      const sf = sch.felder ? sch.felder[feld] : undefined;
      const af = a.felder ? a.felder[feld] : undefined;
      if (sf !== af || (sf !== undefined && sf !== null && !istTiefGefroren(sf))) return false;
    }
  }
  return true;
}

const ohneMonatsBeitrag = (w) => w === undefined || w === null
  || (typeof w === "object" && !Array.isArray(w) && Object.keys(w).length === 0);

function vorabMonatsfelder(kernDaten, scherbenListe, vorher) {
  if (!vorher || !kernDaten || !Array.isArray(kernDaten.mandanten)) return null;
  const imKern = kernDaten.mandanten;
  const vorab = new Map();
  for (let i = 0; i < imKern.length; i++) {
    const k = imKern[i];
    if (!k || typeof k !== "object" || typeof k.id !== "string" || !k.id || vorab.has(k.id)
      || imKern.some((x, j) => j !== i && x && typeof x === "object" && x.id === k.id)) continue;
    const alt = vorher.get(k.id);
    if (!alt) continue;
    const scherben = scherbenListe.filter((sch) => sch && sch.mandantId === k.id);
    if (!scherben.length) continue;
    let map = null;
    for (const feld of MONATSFELDER) {
      if (SPAETE_FELDER.has(feld) && !(feld in k)
        && !scherben.some((s) => s.felder && s.felder[feld] && Object.keys(s.felder[feld]).length)) continue;
      if (!ohneMonatsBeitrag(k[feld]) || !alt.leer.has(feld) || !alt.felder[feld]) continue;
      if (!gleicheFeldScherben(scherben, alt, feld)) continue;
      if (!map) map = {};
      map[feld] = alt.felder[feld];
    }
    if (map) vorab.set(k.id, map);
  }
  return vorab.size ? vorab : null;
}

function monatsfelderUebernehmen(erg, kernDaten, scherbenListe, vorher) {
  const teile = new Map();
  const neu = erg && erg.bestand && Array.isArray(erg.bestand.mandanten) ? erg.bestand.mandanten : [];
  const imKern = kernDaten && Array.isArray(kernDaten.mandanten) ? kernDaten.mandanten : [];
  for (let i = 0; i < neu.length; i++) {
    const m = neu[i], k = imKern[i];
    /* Nur ein Betrieb mit eigener, im Raum eindeutiger Kennung, den zusammensetzen neu gebaut hat (m !== k). */
    if (!m || typeof m !== "object" || !k || typeof k !== "object" || m === k || typeof m.id !== "string" || !m.id || teile.has(m.id)
      || neu.some((x, j) => j !== i && x && typeof x === "object" && x.id === m.id)) continue;
    const scherben = scherbenListe.filter((sch) => sch && sch.mandantId === m.id);
    const leer = new Set(MONATSFELDER.filter((feld) => ohneMonatsBeitrag(k[feld])));
    const alt = vorher ? vorher.get(m.id) : null;
    const felder = {};
    for (const feld of MONATSFELDER) {
      const w = m[feld];
      if (!Object.hasOwn(m, feld) || !w || typeof w !== "object" || Array.isArray(w)) continue;
      if (alt && leer.has(feld) && alt.leer.has(feld) && alt.felder[feld] && w !== alt.felder[feld]
        && gleicheFeldScherben(scherben, alt, feld)) {
        m[feld] = alt.felder[feld];
      }
      felder[feld] = m[feld];
    }
    teile.set(m.id, { scherben, leer, felder });
  }
  return teile;
}

/**
 * Buffer.byteLength(JSON.stringify(bestand), "utf8") — dieselbe Zahl. Für einen geteilten Stand (feste Betriebe und
 * Feldwerte, lib/fest.mjs) aus den je Feldwert gemerkten Größen zusammengezählt, statt bei jedem neuen Stand den ganzen
 * Text zu bauen; alles andere wird gerechnet wie bisher.
 * @param {any} bestand @returns {number}
 */
export function jsonBytes(bestand) {
  const ganz = () => Buffer.byteLength(JSON.stringify(bestand), "utf8");
  if (!bestand || typeof bestand !== "object" || Array.isArray(bestand) || !Array.isArray(bestand.mandanten)
    || !bestand.mandanten.length || !bestand.mandanten.every(istFest)) return ganz();
  const text = (x) => Buffer.byteLength(JSON.stringify(x), "utf8");
  /* Ein fester Wert stammt aus gelesenem JSON: keine fehlenden Werte, keine Funktionen, kein toJSON. */
  const wert = (x) => {
    if (!istFest(x)) return text(x);
    let n = JSON_BYTES.get(x);
    if (n !== undefined) return n;
    const teile = monatsTeileMap(x);
    if (teile) {
      let sum = 0, anzahl = 0;
      for (const t of teile.values()) {
        let tn = JSON_BYTES.get(t);
        if (tn === undefined) { tn = text(t); JSON_BYTES.set(t, tn); }
        sum += tn;
        anzahl++;
      }
      n = anzahl === 0 ? 2 : sum - (anzahl - 1);
      JSON_BYTES.set(x, n);
      return n;
    }
    n = text(x);
    JSON_BYTES.set(x, n);
    return n;
  };
  /* Objekt als JSON: Klammern, je Eintrag Schlüssel, Doppelpunkt und Wert, dazwischen Kommas. */
  const objekt = (o, jeWert) => {
    const ks = Object.keys(o);
    let n = 2 + Math.max(0, ks.length - 1);
    for (const k of ks) n += text(k) + 1 + jeWert(o[k], k);
    return n;
  };
  for (const [k, v] of Object.entries(bestand)) if (k !== "mandanten" && (v === undefined || typeof v === "function" || typeof v === "symbol")) return ganz();
  return objekt(bestand, (v, k) => (k === "mandanten"
    ? 2 + Math.max(0, v.length - 1) + v.reduce((a, m) => a + objekt(m, wert), 0) : text(v)));
}
const JSON_BYTES = new WeakMap();

/**
 * Wie jsonBytes(bestand), aber kooperativ als Schritte-Generator für CENTRIC_BESTAND_STROM (P42, bytesMerkenH):
 * nutzt JSON_BYTES auf festen Teilbäumen und disjunkten Monatsscherben (monatsTeileMap) und zählt nur unbekannte
 * Teilbäume per jsonBytesSchritte. Byte-identisch zu Buffer.byteLength(JSON.stringify(bestand), "utf8").
 * @param {any} bestand @returns {Generator<void, number, void>}
 */
export function* jsonBytesFestSchritte(bestand) {
  if (!bestand || typeof bestand !== "object" || Array.isArray(bestand) || typeof bestand.toJSON === "function"
    || !Array.isArray(bestand.mandanten) || typeof bestand.mandanten.toJSON === "function"
    || !bestand.mandanten.length || !bestand.mandanten.every(istFest)) {
    return yield* jsonBytesSchritte(bestand);
  }
  const topKs = Object.keys(bestand);
  for (let i = 0; i < topKs.length; i++) {
    const k = topKs[i];
    if (k === "mandanten") continue;
    const v = bestand[k];
    if (v === undefined || typeof v === "function" || typeof v === "symbol") return yield* jsonBytesSchritte(bestand);
  }
  const text = (x) => Buffer.byteLength(JSON.stringify(x), "utf8");
  let gesamt = 2 + Math.max(0, topKs.length - 1);
  for (let i = 0; i < topKs.length; i++) {
    const k = topKs[i];
    gesamt += text(k) + 1;
    if (k !== "mandanten") {
      const v = bestand[k];
      gesamt += v !== null && typeof v === "object" ? yield* jsonBytesSchritte(v) : text(v);
      continue;
    }
    const ms = bestand.mandanten;
    gesamt += 2 + Math.max(0, ms.length - 1);
    for (let mi = 0; mi < ms.length; mi++) {
      const m = ms[mi];
      if (typeof m.toJSON === "function") return yield* jsonBytesSchritte(bestand);
      const mks = Object.keys(m);
      gesamt += 2 + Math.max(0, mks.length - 1);
      for (let ki = 0; ki < mks.length; ki++) {
        const mk = mks[ki];
        const mv = m[mk];
        if (mv === undefined || typeof mv === "function" || typeof mv === "symbol") return yield* jsonBytesSchritte(bestand);
        gesamt += text(mk) + 1;
        if (mv === null || typeof mv !== "object") {
          gesamt += text(mv);
        } else if (istFest(mv)) {
          let bn = JSON_BYTES.get(mv);
          if (bn === undefined) {
            const teile = monatsTeileMap(mv);
            if (teile) {
              let sum = 0, anzahl = 0;
              for (const t of teile.values()) {
                let tn = JSON_BYTES.get(t);
                if (tn === undefined) {
                  tn = yield* jsonBytesSchritte(t);
                  JSON_BYTES.set(t, tn);
                }
                sum += tn;
                anzahl++;
              }
              bn = anzahl === 0 ? 2 : sum - (anzahl - 1);
            } else {
              bn = yield* jsonBytesSchritte(mv);
            }
            JSON_BYTES.set(mv, bn);
          }
          gesamt += bn;
        } else {
          gesamt += yield* jsonBytesSchritte(mv);
        }
        yield;
      }
    }
  }
  return gesamt;
}

/**
 * Der vollständige Bestand, streng gelesen, als geteiltes, tief eingefrorenes Ergebnis (siehe oben). Inhalt, Stand,
 * Zeit, Urheber und Epoche wie bestandLesenStreng; wo der geteilte Weg nicht gilt, dessen (veränderbares) Ergebnis.
 * @returns {Promise<object|null>}
 */
export async function bestandLesenGeteilt(store, raum) {
  if (store && typeof store.getWithMetadata === "function" && !sperreGehalten(raum)) {
    try {
      for (let n = 0; n < 3; n++) {
        const erg = await geteiltEinmal(store, raum);
        if (erg !== "nochmal") { if (erg) return erg; break; }
      }
    } catch { /* der bisherige Weg meldet den Fehler in seiner Form */ }
  }
  return lesen(store, raum, true);
}

/**
 * Ist dieser Fehler vorübergehend — „gerade nicht lesbar" oder „gerade
 * gesperrt" — statt „gibt es nicht"? Aufrufer, die einen fehlenden Bestand
 * anders behandeln als einen Fehler (Sitzung beenden, Vorgang abräumen,
 * „nicht deine Person"), müssen solche Fehler weiterreichen: Am Ende steht
 * eine 503, und nichts wird auf Grund einer Lücke entschieden.
 */
export function voruebergehend(e) {
  return !!e && VORUEBERGEHEND_CODES.includes(/** @type {any} */ (e).code);
}

async function zusammenbauen({ kern, alt, scherben, etags }, raum, streng, segmente = false, ohneJournal = false, vorabFelder = null) {
  if (!kern) {
    /* Noch nicht zerlegt? Dann liegt der Betrieb als ein Blob vor. Er wird
       hier gelesen, aber nicht angefasst — das Zerlegen geschieht beim
       ersten Schreiben, damit ein reiner Lesezugriff nichts verändert. */
    if (!alt) return null;
    return { bestand: alt.data, stand: "alt", zeit: alt.metadata?.zeit || null,
      durch: alt.metadata?.durch || null, unzerlegt: true };
  }
  const liste = [];
  for (const [schluessel, s] of scherben) {
    /* Gelistet, aber nicht (mehr) da: im strengen Lesen ein Abbruch —
       unter der Raumsperre löscht niemand nebenher. */
    if (s === undefined || s === null) {
      if (streng) throw unlesbar(raum, `Scherbe ${schluessel}`, "verschwunden oder leer");
      continue;
    }
    liste.push(s);
  }
  /* WP-48.6: Abdrücke der gelesenen Scherben — gerechnet bzw. über den ETag geholt, BEVOR ein Aufrufer die
     Objekte sieht. Nur Scherben mit ETag (nicht aus einem Journal) und mit der gewöhnlichen Gestalt. */
  let info = null;
  if (segmente && etags) {
    info = new Map();
    const weiter = haeppchenUhr();   // W131
    for (const s of liste) {
      await weiter();
      const etag = etags.get(s);
      if (!etag || !s || typeof s !== "object" || typeof s.monat !== "string") continue;
      const h = await abdruckZumEtag(etag, s);
      /* Nach dem Abdruck, bevor ein Aufrufer die Einträge sieht: Veränderung an Ort und Stelle scheitert laut. */
      await tiefEinfrierenH(s);
      info.set(`${s.mandantId}::${s.monat}`, { s, h });
    }
  }
  const erg = {
    bestand: await inHaeppchen(zusammensetzenSchritte(kern.data, liste, vorabFelder)),
    stand: String(kern.metadata?.stand ?? 0),
    zeit: kern.metadata?.zeit || null,
    durch: kern.metadata?.durch || null,
    /* WP-48.2: null bei einem Bestand, den zuletzt ein Server ohne Epoche schrieb. */
    epoche: epocheGueltig(kern.metadata?.epoche) ? kern.metadata.epoche : null,
  };
  if (info) {
    GELESEN.set(erg, { raum, info });
    if (ohneJournal && info.size === liste.length) scherbenIdsMerken(erg, kern.data, liste);
  }
  return erg;
}

/* ---------------------------------------------------------------------------
   Schreiben
   --------------------------------------------------------------------------- */

/** Fehlercode: Der Speicher reicht für die Rechnung der Mitwirkenden nicht. Nichts geschrieben (→ 503). */
export const KORREKTUR_SPEICHER = "KORREKTUR_SPEICHER";
/** Zulässige Fehlercodes für vorübergehende 503-Antworten (Positivliste gegen Weitergabe roher Systemfehlercodes). */
export const VORUEBERGEHEND_CODES = Object.freeze([BESTAND_UNLESBAR, SPERRE_ZEITGRENZE, SPERRE_GESTOPPT, LESEN_BELEGT, KORREKTUR_SPEICHER]);
/** Was die Rechnung der Mitwirkenden an Heap noch braucht, je Byte Bestand auf der Platte (Schätzung aus Messungen). */
export const MITWIRKENDE_FAKTOR = 0.4;

/** Ganz lesen und wieder schreiben: so viel Heapgrenze braucht es mindestens je Byte Bestand (Schätzung aus Messungen). */
export const GANZER_STAND_FAKTOR = 2.1;

/**
 * Vor dem Lesen des ganzen Bestands: Passt er grundsätzlich nicht in den Heap, wird abgesagt (nichts gelesen, nichts
 * geschrieben). Verglichen wird mit der Grenze, nicht mit dem belegten Heap — noch nicht geräumter Müll führt so zu
 * keiner Absage.
 * `faktor` (BE-E6, nur für den lokalen Vergleich 2,1 gegen 2,3 in Prüfungen und werkzeug/speicherfaktor-vergleich.mjs): Die
 * Vorgabe ist GANZER_STAND_FAKTOR; die Handler übergeben nichts, am Verhalten ändert sich nichts.
 */
export async function platzFuerGanzenStand(store, raum, { faktor = GANZER_STAND_FAKTOR } = {}) {
  const h = LESEGRENZE.heap ? LESEGRENZE.heap() : v8.getHeapStatistics();
  const bytes = await raumGroesse(store, raum);
  /* P1-A1: Ein ungültiger Faktor (0, negativ, NaN, null, Text) darf die Absage nie abschalten (fail-open): dann gilt die Vorgabe.
     Opus-Review A4: Auch ein gültiger Faktor darf die Bremse nur verschärfen, nie lockern (kleiner als die Vorgabe zählt als Vorgabe). */
  const f = typeof faktor === "number" && Number.isFinite(faktor) && faktor > 0 ? Math.max(faktor, GANZER_STAND_FAKTOR) : GANZER_STAND_FAKTOR;
  if (!bytes || bytes * f <= h.heap_size_limit) return;
  /* zuGross: dauerhafte Bedingung (Größe gegen Grenze), kein vorübergehender Engpass — ein neuer Versuch hilft nicht. */
  throw Object.assign(new Error(`${raum}: Bestand zu groß für den Speicher`), { code: KORREKTUR_SPEICHER, zuGross: true });
}

/** Ab diesem Anteil der Heapgrenze (Bestand auf der Platte) liest die Sitzungsprüfung einer Abschlussaktion nur den Kern. */
export const KERN_SITZUNG_ANTEIL = 0.25;

/**
 * Ist der Bestand so groß, dass er nicht zweimal gleichzeitig im Heap liegen soll (einmal für die Sitzungsprüfung, einmal
 * unter der Raumsperre)? Dann liest die Sitzungsprüfung nur den Kern. Kleine Bestände lesen wie bisher.
 */
export async function bestandGrossFuerZweimal(store, raum) {
  const h = LESEGRENZE.heap ? LESEGRENZE.heap() : v8.getHeapStatistics();
  const bytes = await raumGroesse(store, raum);
  return !!bytes && bytes > h.heap_size_limit * KERN_SITZUNG_ANTEIL;
}

/** Vor der Rechnung: Reicht der Heap dafür voraussichtlich nicht, wird abgesagt, bevor etwas geschrieben ist. */
async function platzFuerMitwirkende(store, raum) {
  const h = LESEGRENZE.heap ? LESEGRENZE.heap() : v8.getHeapStatistics();
  const bytes = await raumGroesse(store, raum);
  if (!bytes || h.used_heap_size + bytes * MITWIRKENDE_FAKTOR <= h.heap_size_limit) return;
  throw Object.assign(new Error(`${raum}: zu wenig Speicher für die Mitwirkenden der Korrektur`), { code: KORREKTUR_SPEICHER });
}

/**
 * Der gespeicherte Stand, mit dem die Mitwirkenden verglichen werden — ohne ihn ein zweites Mal ganz zu lesen (das
 * spart Speicher). Ein Monat mit unverändertem Abdruck hat denselben
 * Inhalt wie im neuen Stand; von der Platte kommen nur der Kern und die geänderten oder entfallenden Monate, so streng
 * gelesen wie bisher. Eine Monatstabelle, in der sich nichts unterscheidet, wird vom neuen Stand mitbenutzt, sonst
 * kopiert und auf den gespeicherten Inhalt zurückgesetzt. Nur unter der Raumsperre; das Ergebnis wird nur gelesen.
 */
async function gespeicherterStand(store, raum, neuerBestand, zNeu, abdNeu, abdAlt) {
  const kern = ohneSitzung(await store.get(kernSchluessel(raum), { type: "json" }));
  if (!kern) throw new Error("Kern fehlt");
  const geaendert = [];
  for (const id of abweichende(abdAlt, abdNeu)) {
    if (id === "kern") continue;
    const alt = id in abdAlt ? await store.get(scherbenSchluesselAus(raum, id), { type: "json" }) : null;
    geaendert.push({ id, alt, neu: zNeu.scherben.get(id) });
  }
  const jeId = (liste) => new Map((liste || []).filter(Boolean).map((m) => [m.id, m]));
  const neu = jeId(neuerBestand.mandanten), kernNeu = jeId(zNeu.kern.mandanten);
  const leer = (x) => !x || Object.keys(x).length === 0;
  const gleich = (a = {}, b = {}) => Object.keys(a).length === Object.keys(b).length
    && Object.keys(a).every((k) => Object.prototype.hasOwnProperty.call(b, k) && JSON.stringify(a[k]) === JSON.stringify(b[k]));
  const weiter = haeppchenUhr();
  const mandanten = [];
  for (const m of kern.mandanten) {
    const n = m && neu.get(m.id);
    if (!n) { mandanten.push(m); continue; }
    const monate = geaendert.filter((g) => g.id.startsWith(`${m.id}::`));
    const aus = { ...m };
    for (const feld of MONATSFELDER) {
      await weiter();
      const ohneDatum = kernNeu.get(m.id)?.[feld];
      if (leer(m[feld]) && leer(ohneDatum) && monate.every((g) => gleich(g.alt?.felder?.[feld], g.neu?.felder?.[feld]))) {
        if (n[feld] !== undefined) aus[feld] = n[feld];
        continue;
      }
      const tafel = { ...n[feld] };
      for (const k of Object.keys(ohneDatum || {})) delete tafel[k];
      for (const g of monate) for (const k of Object.keys(g.neu?.felder?.[feld] || {})) delete tafel[k];
      Object.assign(tafel, m[feld]);
      for (const g of monate) Object.assign(tafel, g.alt?.felder?.[feld]);
      aus[feld] = tafel;
    }
    mandanten.push(aus);
  }
  return { ...kern, mandanten };
}

/** Fingerabdrücke aller Scherben eines zerlegten Bestands. */
async function abdruecke(zerlegt, kernAbdVorab = null) {
  const aus = { kern: kernAbdVorab ?? kernAbdruck(zerlegt.kern) };
  for (const [id, s] of zerlegt.scherben) aus[id] = await abdruckH(s);
  return aus;
}

/**
 * S1, nur für das Zurückspielen einer Sicherung (Server steht): den Verlauf der Betriebsliste in den zurückgespielten
 * Stand übernehmen, samt Abdruck im Standvermerk. Kein anderes Feld ändert sich; kein Scherbenlesen.
 * @param {any} store @param {string} raum @param {{geaendert: (string|null), entfernt: Record<string, string>}} folge
 */
export async function betriebsfolgeNachtragen(store, raum, folge) {
  await kernNachtragen(store, raum, "den Verlauf der Betriebsliste", (kern) => ({ ...kern, betriebsfolge: folge }));
}

/**
 * S1, nur bei stehendem Server bzw. vor dem ersten Anfrageweg: einen Zugang einschränken (nie lockern). Ohne weitere
 * Angabe `zugangRuht`; `ruht: false` setzt keine Ruhe; `austritt` übernimmt ein früheres Austrittsdatum.
 * @param {any} store @param {string} raum @param {{mandantId: string, personId: string, ruht?: boolean, austritt?: string}[]} personen
 */
export async function ruheNachtragen(store, raum, personen) {
  const ziel = new Map(personen.map((x) => [ruheSchluessel(x.mandantId, x.personId), x]));
  const einschraenken = (p, x) => {
    const aus = x.ruht === false ? { ...p } : { ...p, zugangRuht: true };
    if (x.austritt && (!p.austritt || String(p.austritt) > x.austritt)) aus.austritt = x.austritt;
    return aus;
  };
  await kernNachtragen(store, raum, "die Ruhe der Zugänge", (kern) => ({ ...kern,
    mandanten: kern.mandanten.map((m) => (!m || !Array.isArray(m.personen) ? m : { ...m,
      personen: m.personen.map((p) => { const x = p && ziel.get(ruheSchluessel(m.id, String(p.id))); return x ? einschraenken(p, x) : p; }) })) }));
}

/** Kern (oder Altbestand) eines ruhenden Stands ändern, samt Abdruck im Standvermerk. Kein Scherbenlesen. */
async function kernNachtragen(store, raum, was, aendern) {
  await journalAbschliessen(store, raum);
  const roh = await store.getWithMetadata(kernSchluessel(raum), { type: "json" });
  if (!roh) {
    const alt = await store.get(ALT(raum), { type: "json" });
    if (!alt) throw new Error(`${raum}: kein Stand für ${was}`);
    await store.setJSON(ALT(raum), aendern(alt));
  } else {
    const kern = aendern(roh.data);
    await store.setJSON(kernSchluessel(raum), kern, { metadata: roh.metadata });
    const stand = Number(roh.metadata?.stand);
    const vermerk = Number.isFinite(stand) ? await store.get(STAND(raum, stand), { type: "json" }) : null;
    if (vermerk && vermerk.abdruecke) await store.setJSON(STAND(raum, stand),
      { ...vermerk, abdruecke: { ...vermerk.abdruecke, kern: kernAbdruck(kern) } });
  }
  lesecacheLeeren(raum);
}

/** Welche Kennungen unterscheiden sich zwischen zwei Abdruckmengen? */
function abweichende(a, b) {
  const alle = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  const aus = [];
  for (const id of alle) if ((a || {})[id] !== (b || {})[id]) aus.push(id);
  return aus;
}

/** Aus "m1::2026-08" den lesbaren Monat holen. */
export const monatAusKennung = (id) => (String(id).split("::")[1] || id);

/**
 * Schreibt einen Bestand.
 *
 * @param erwarteterStand Der Stand, den die Oberfläche beim Laden bekam.
 *   Fehlt er, wird ohne Abgleich geschrieben (erster Schreibvorgang).
 * @param neueEpoche (Option) true beim Wiederherstellen: Es beginnt eine neue
 *   Epoche (WP-48.2), Teilstände der alten Welt laden neu.
 * @returns {Promise<object>} — bei Erfolg { ok: true, stand, geschrieben,
 *   epoche, zusammengefuehrt }, sonst { ok: false, grund: "konflikt", streit,
 *   bestand, stand, zeit, durch }
 */
/** session ganz oben (D1b) und am Betrieb (D1c) sind keine Bestandsfelder:
    oben null, am Betrieb entfernt. */
function ohneSitzung(b) {
  if (!b || typeof b !== "object" || Array.isArray(b)) return b;
  const aus = { ...b, session: null };
  if (Array.isArray(b.mandanten)) aus.mandanten = b.mandanten.map((m) => {
    if (!m || typeof m !== "object" || !("session" in m)) return m;
    const { session, ...rest } = m; // eslint-disable-line no-unused-vars
    return rest;
  });
  return aus;
}

export function bestandSchreiben(store, raum, neuerBestandRoh, opt = {}) {
  /* Die ganze Folge — Standzeiger lesen, abgleichen, Kern und Scherben
     schreiben, Standzeiger setzen — läuft unter der Sperre des Raums
     (raumsperre.mjs). Vorher konnten zwei Schreiber mit demselben
     erwarteten Stand beide bestehen: Beide lasen Stand N, beide schrieben
     N+1, und die Monatsscherbe des einen ging verloren, obwohl beide 200
     bekamen. Wer die Sperre schon hält (ein Endpunkt, der Lesen, Prüfen und
     Schreiben gemeinsam schützt), kommt ohne Warten durch — deshalb darf
     eine solche gesperrte Arbeit bestandSchreiben nie nebeneinander
     aufrufen (Promise.all), sondern nur nacheinander: Der Wiedereintritt
     lässt beide sofort durch, und sie liefen gegeneinander. */
  return unterRaumsperre(raum, async () => {
    /** @type {{alt: any, planVerworfen?: number}} */ const merk = { alt: null };
    const r = await bestandSchreibenGesperrt(store, raum, neuerBestandRoh, opt, merk);
    await nebenspurenNachSchreiben(store, raum, r, merk, neuerBestandRoh, opt);
    return r;
  });
}

/**
 * Die Ruhe der Zugänge dieser Personen ausdrücklich aufheben (rueckkehr.mjs). Nur für das Betreiberwerkzeug und die neue
 * Einladung der Leitung; beide prüfen die Berechtigung und beenden vorher, was nicht wieder gelten darf. Am frischen Stand
 * unter der Raumsperre; gilt eine Person nicht (deaktiviert, ausgetreten), bleibt alles, wie es ist.
 * @param {any} store @param {string} raum @param {{mandantId: string, personId: string}[]} personen
 * @param {{durch: string}} o @returns {Promise<{ok: boolean}>}
 */
export function ruheAufheben(store, raum, personen, { durch }) {
  return unterRaumsperre(raum, async () => {
    const g = await bestandLesenStreng(store, raum);
    const mandanten = g && g.bestand && Array.isArray(g.bestand.mandanten) ? g.bestand.mandanten : [];
    if (!personen.every((x) => geltendePerson(mandanten.find((m) => m && m.id === x.mandantId), x.personId, betriebstag())))
      return { ok: false };
    const r = await bestandSchreiben(store, raum, g.bestand, { erwarteterStand: g.stand, durch, ruheAufheben: personen });
    return { ok: !!r && r.ok !== false };
  });
}

/**
 * Nebenspuren nach einem gelungenen Schreibvorgang — für bestandSchreiben und den Segmentschreiber mit Parität
 * (Variante C, C5): Protokollzeile F36, Löschbuch, Personenverknüpfungen. Nur unter der Raumsperre aufrufen.
 * @param {any} r Ergebnis des Schreibers @param {{alt: any, planVerworfen?: number}} merk
 * @param {any} neuerBestandRoh der übergebene Stand (Löschbuch und Verknüpfungen lesen nur Kernfelder)
 */
async function nebenspurenNachSchreiben(store, raum, r, merk, neuerBestandRoh, opt) {
  /* F36 (W188): wie viele Plandaten jenseits der Frist nicht übernommen wurden (plandaten-frist.mjs). */
  if (r && r.ok && merk.planVerworfen) {
    r.planVerworfen = merk.planVerworfen;
    /* X2 (Opus-Prüfung W188): die Protokollzeile für JEDEN Weg, hier zentral — nur Anzahl und Weg, keine Person|Tag-Schlüssel.
       Der Voll-PUT/Teilweg gibt Kennung und Sitzung mit (opt.planProtokoll), sonst Systemzeile mit dem Weg (`durch`). */
    const pp = opt.planProtokoll && typeof opt.planProtokoll === "object" ? opt.planProtokoll : null;
    await protokoll("schreiben", pp ? pp.kennung : "system", "plan-verworfen",
      `${pp ? "" : `${raum}: `}${merk.planVerworfen} Plandaten jenseits der Aufbewahrungsfrist nicht übernommen`,
      pp ? pp.wer : { weg: String(opt.durch || "unbekannt").slice(0, 60) });
  }
  /* S-4 (loeschbuch.mjs): Was dieser Schreibvorgang dokumentiert löscht (Person neu anonym, Löschlauf), steht danach
     im Löschbuch — für JEDEN Schreibweg, NACH der Ablage (wirkt sofort; ein gescheitertes Buch wird nachgetragen). */
  if (r && r.ok && merk.alt && erfassungAn()) {
    /* F23 (d), Korrektur X: Sperrmenge (`ohne`) nur vom Serverweg (opt.sperrVermerk: Löschlauf der Leitung,
       Datenschutzlauf) und nur mit CENTRIC_LOESCHWEG_KONTROLLIERT — sonst jeder Eintrag in der bisherigen Form. */
    const liste = loeschungenAusSchreiben(merk.alt, neuerBestandRoh, { ohne: opt.sperrVermerk === true && loeschwegKontrolliertAn() })
      .map((e) => ({ ...e, raum }));
    if (liste.length) await loeschungenVermerken(store, liste);
  }
  /* Variante A (Entscheidung 12.12.2026 19:00 Nr. 6): Verknüpfungen gleicher Personalnummer aus dem gespeicherten UND dem
     neuen Stand festhalten (personenverknuepfung.mjs) — für JEDEN Schreibweg; eine entfernte Nummer löst sie nicht. */
  if (r && r.ok) {
    try { await verknuepfungenMerken(store, raum, merk.alt, neuerBestandRoh); }
    catch { await protokoll("schreiben", "system", "fehler", `${raum}: Personenverknüpfung nicht festgehalten`, { weg: "bestand" }); }
  }
}

/**
 * S1 (rueckkehr.mjs): Gilt mit diesem Schreibvorgang eine Person wieder, enden vorher alle früheren Zugänge ihrer Kennung.
 * Unmittelbar vor dem Festschreiben aufrufen (nach Konflikt- und Teileprüfung). Scheitert es, wird nicht geschrieben.
 */
async function zugaengeVorRueckkehrBeenden(store, raum, alterStand, neuerStand) {
  const entfernt = entfernteKennungen(alterStand, neuerStand);
  let zurueck = rueckkehrer(alterStand, neuerStand, betriebstag());
  const ruhend = neuRuhende(alterStand, neuerStand);
  /* Ruhe (rueckkehr.mjs): Sitzungen und was ohne Anmeldung öffnet, enden jetzt. Das hält die Sperre selbst nie auf —
     sie wirkt über die Person; wer sie aufhebt, räumt noch einmal und vollständig. */
  if (ruhend.length) {
    try {
      const { sitzungenDerPersonenBeenden } = await import("./wiedereintritt-zugaenge.mjs");
      await sitzungenDerPersonenBeenden(store, { raum, personen: ruhend });
    } catch {
      await protokoll("schreiben", "system", "fehler", `${raum}: Sitzungen beim Sperren nicht vollständig beendet`, { weg: "bestand" });
    }
  }
  if (!entfernt.length && !zurueck.length) return;
  const kontext = schreibKontext.getStore();
  let r;
  try {
    if (entfernt.length) await kennungenMerken(store, raum, entfernt);
    /* Eine unbekannte Kennung ohne Vorgeschichte ist eine neue Person: kein Zugang wird dafür gelesen. */
    const unbekannt = zurueck.filter((x) => x.unbekannt);
    if (unbekannt.length) zurueck = [...zurueck.filter((x) => !x.unbekannt), ...await frueherVerwendet(store, raum, unbekannt)];
    if (!zurueck.length) return;
    /* Erst bei Bedarf geladen: Konten, Einladungen und Sitzungen gehören sonst nicht zur Ablage. */
    const { zugaengeDerPersonenZurueckziehen } = await import("./wiedereintritt-zugaenge.mjs");
    r = await zugaengeDerPersonenZurueckziehen(store, { raum, personen: zurueck, durch: "Rückkehr der Person" });
  } catch (e) {
    const f = new Error(`${raum}: frühere Zugänge nicht beendet, nicht gespeichert (${String(e && /** @type {any} */ (e).message || e).slice(0, 120)})`);
    /** @type {any} */ (f).code = ZUGANG_NICHT_BEENDET;
    throw f;
  }
  for (const x of r.betroffen)
    await protokoll("schreiben", "system", "zugang-beendet",
      `Rückkehr: früherer Zugang bleibt gesperrt · Person ${x.personId.replace(/[^A-Za-z0-9_.@-]/g, "").slice(0, 40)}`,
      { mandantId: x.mandantId, person: kontext ? kontext.person : null, weg: "bestand" });
}

/** Der eigentliche Schreibvorgang — nur unter der Sperre des Raums aufrufen. */
async function bestandSchreibenGesperrt(store, raum, neuerBestandRoh, {
  erwarteterStand = null, durch = "unbekannt", neueEpoche: epocheWechseln = false, gelesen = null, nachweisDurch = undefined,
  ruheAufheben = null,
} = {}, merk = /** @type {{alt: any, planVerworfen?: number}} */ ({ alt: null })) {
  /* Opus-Review W71 (P6 (3)): Der Nachweis des Wirkungsbeginns nennt, wer am Server schreibt. `durch` kann aus der Anfrage
     stammen (PUT: Rumpf); der Aufrufer gibt dann `nachweisDurch` aus der Sitzung mit. Sonst ist `durch` serverseitig gesetzt. */
  const nachweisWer = typeof nachweisDurch === "string" && nachweisDurch ? nachweisDurch : durch;
  /* WP-48.6: Abdrücke unveränderter Scherben aus dem strengen Lesen des Aufrufers (bestandLesenStreng mit
     segmente: true, unter derselben Sperre) — siehe „Abdrücke aus dem Lesen“. Ohne: alles gerechnet wie bisher. */
  const gelesenerEintrag = gelesen && typeof gelesen === "object" ? GELESEN.get(gelesen) || null : null;
  const info = gelesenerEintrag && gelesenerEintrag.raum === raum ? gelesenerEintrag.info : null;
  /* session ist kein Bestandsfeld (Commit D1b): Die Sitzung lebt im Browser
     und auf dem Server getrennt vom Bestand. Ganz oben gespeichert war sie
     ein Kanal, über den eine Rolle in Betrieb A Daten ablegen konnte, die
     Rollen in Betrieb B desselben Raums zurückbekamen. Jeder Schreibweg
     (PUT, Anlegen, Wiederherstellen, Stempeln …) läuft hier durch — hier
     wird sie verworfen; ein Altinhalt verschwindet beim nächsten Schreiben.
     Ebenso session am Betrieb (Commit D1c). */
  let neuerBestand = ohneSitzung(neuerBestandRoh);
  /* Opus-Nachtrag W86 (F9): Nachträge nach Art. 16, deren Datensatz sich gegenüber dem Original geändert hat, dauerhaft als
     überholt vermerken — auf jedem Schreibweg (Schalter aus, Ausnahmeweg, Import, Wiederherstellen). Ohne Nachträge unverändert. */
  if (neuerBestand && Array.isArray(neuerBestand.mandanten) && neuerBestand.mandanten.some((x) => x && Array.isArray(x.modulBerichtigungen)))
    neuerBestand = { ...neuerBestand, mandanten: neuerBestand.mandanten.map(berichtigungenAbgleichen) };

  /* Alles, was hier über den gespeicherten Stand gelesen wird, wird streng
     gelesen: Ein unlesbarer Zeiger, Kern oder Vermerk bricht ab, statt als
     „gibt es nicht" durchzugehen. Bis November 2026 machte `.catch(() =>
     null)` aus einem beschädigten Zeiger einen ersten Schreibvorgang. */
  const streng = async (was, arbeit) => {
    try { return await arbeit(); } catch (e) { throw unlesbar(raum, was, e); }
  };
  /* Liegt noch ein Journal von einem abgebrochenen Schreibvorgang, gilt
     dessen Stand — er wird zuerst zu Ende geschrieben. */
  if (await journalAbschliessen(store, raum)) {
    ereignis("journal");   // WP-05
    console.warn(`Bestand ${raum}: abgebrochenen Schreibvorgang aus dem Journal zu Ende geschrieben`);
  }
  const zeigerRoh = await streng("Standzeiger", () => store.get(STAND_ZEIGER(raum), { type: "json" }));
  const zeiger = zeigerRoh && Number.isFinite(Number(zeigerRoh.nr)) ? Number(zeigerRoh.nr) : null;
  const kernMitMeta = typeof store.getWithMetadata === "function"
    ? await streng("Kern", () => store.getWithMetadata(kernSchluessel(raum), GETEILT_LESEN))
    : null;
  const kernMeta = typeof store.getWithMetadata === "function"
    ? kernMitMeta
    : await streng("Kern", () => store.getMetadata(kernSchluessel(raum)));
  const kernStand = kernMeta && Number.isFinite(Number(kernMeta.metadata?.stand))
    ? Number(kernMeta.metadata.stand) : null;

  /* Korrekturrevision (WP-16c): Für JEDEN Schreibweg — hat der Schreibvorgang in einem Monat mit offener Korrektur etwas
     Lohnrelevantes geändert, wird die handelnde Person (Schreibkontext) als Mitwirkende vermerkt. Nur mit Kontext (Anfrage)
     und nur, wenn eine offene Korrektur existiert; sonst kein zusätzliches Lesen. */
  /* Wirkungsbeginn der Schichtmodelle je Betrieb (E-9, schichtmodell-sperre.mjs): aus dem GESPEICHERTEN Stand
     übernommen oder, falls noch nicht beobachtet (M-6, wirkungsbeginnBeobachten), beim ersten Schreiben unter Wirkung
     aus ihm und dem heutigen Tag festgeschrieben — für JEDEN Schreibweg, was immer die
     Anfrage mitbringt. Der gespeicherte Kern trägt alle dafür nötigen Felder (Abschluss, Freigaben, Veröffentlichung).
     Bewusst frisch aus der Ablage gelesen, nie aus dem `gelesen` des Aufrufers (den er verändert haben könnte). */
  if (kernMeta && neuerBestand && Array.isArray(neuerBestand.mandanten)) {
    const kernAlt = kernMitMeta ? kernMitMeta.data : await streng("Kern", () => store.get(kernSchluessel(raum), { type: "json" }));
    merk.alt = kernAlt;
    neuerBestand = wirkungsbeginnFestschreiben(kernAlt, neuerBestand, { durch: nachweisWer, raum });
    /* F36 (W188): Plandaten vor dem Stichtag der Plandatenfrist, die gespeichert nicht (mehr) da sind, werden nicht
       übernommen — für jeden Schreibweg außer dem Wiederherstellen (neue Epoche: Datenrettung; das Nachspielen des
       Löschbuchs räumt danach ab). Gespeichertes bleibt, wie die Übermittlung es bringt (plandaten-frist.mjs). */
    if (!epocheWechseln) {
      const f = await plandatenFristSichern((k) => streng("Scherbe", () => store.get(k, { type: "json" })), raum, kernAlt, neuerBestand);
      neuerBestand = f.bestand;
      merk.planVerworfen = f.verworfen;
    }
    /* W225: Verlauf der Betriebsliste (betriebsfolge.mjs) — aus dem gespeicherten Stand, unter der Raumsperre. */
    neuerBestand = betriebsfolgeFortschreiben(kernAlt, neuerBestand);
    /* S1 (rueckkehr.mjs): `zugangRuht` kommt nie aus der Übermittlung. */
    neuerBestand = ruheFortschreiben(kernAlt, neuerBestand, betriebstag(),
      Array.isArray(ruheAufheben) ? new Set(ruheAufheben.map((x) => ruheSchluessel(x.mandantId, x.personId))) : null);
  } else {
    /* L-16 (W10): Ohne Kern kann ein unzerlegter Altbestand (bestand:<raum>) liegen — er ist dann der gespeicherte Stand.
       Nur ein wirklich leerer Raum (Rücksicherung, erstes Anlegen) behält einen gültigen mitgebrachten Wert. */
    const altbestand = await streng("Altbestand", () => store.get(ALT(raum), { type: "json" }));
    merk.alt = altbestand;
    neuerBestand = wirkungsbeginnFestschreiben(altbestand || null, neuerBestand, { durch: nachweisWer, raum });
    neuerBestand = betriebsfolgeFortschreiben(altbestand || null, neuerBestand);
    neuerBestand = ruheFortschreiben(altbestand || null, neuerBestand, betriebstag());
  }
  let zNeu = await zerlegenH(neuerBestand);
  let vorKern = null;
  if (kernMeta && merk.alt) {
    vorKern = await kernVorbereiten(zNeu.kern, merk.alt);
    zNeu.kern = vorKern.kern;
  }
  let abdNeu = await abdrueckeVon(zNeu, info, vorKern ? vorKern.abd : null);

  /* --- Erster Schreibvorgang oder Übernahme eines unzerlegten Betriebs --- */
  if (!kernMeta) {
    return schreibeAlles(store, raum, zNeu, abdNeu, (zeiger ?? 0) + 1, durch,
      { neuAngelegt: true, abdVorher: null, epoche: neueEpoche(), vorher: merk.alt });
  }

  /* --- Wiederanlauf nach einem Abbruch ---

     Geschrieben wird in der Reihenfolge Kern (mit dem neuen Stand in den
     Metadaten), Scherben, Vermerk, Zeiger. Bricht der Prozess dazwischen ab
     (Absturz, Stromausfall, harter Neustart), steht im Kern Stand N+1, der
     Zeiger aber noch auf N, und der Vermerk N+1 fehlt. Die Leser bekamen
     danach N+1 als Stand, das Schreiben verglich mit N — und jeder einzelne
     Stempel endete von da an in einem Konflikt, für immer.

     Jetzt gilt: Was auf der Platte liegt, ist der Stand. Passen Kern,
     Zeiger, Vermerk und die vorhandenen Scherben nicht zusammen, wird der
     Vermerk aus dem tatsächlich Gespeicherten neu berechnet und der Zeiger
     nachgezogen. Verloren geht dabei nichts: Weder wird etwas gelöscht noch
     etwas zurückgesetzt, und der abgebrochene Schreibvorgang hat nie eine
     Erfolgsmeldung bekommen. Unter der Raumsperre und der Prozesssperre
     kann eine solche Lücke nur von einem Abbruch stammen. */
  let aktuellerStand = Math.max(kernStand ?? 0, zeiger ?? 0);
  let abdAktuell = aktuellerStand > 0
    ? vermerkAbdruecke(await streng(`Vermerk ${aktuellerStand}`,
      () => store.get(STAND(raum, aktuellerStand), { type: "json" })))
    : null;
  /* Die Epoche gilt nur, wenn Kern und Zeiger dieselbe tragen. Fehlt sie oder
     weichen sie ab (ein Server ohne Epoche hat zwischendurch geschrieben),
     beginnt eine neue — fail-closed für jeden, der auf der alten arbeitet. */
  const epocheKern = kernMeta.metadata?.epoche;
  let epoche = !epocheWechseln && epocheGueltig(epocheKern) && zeigerRoh && zeigerRoh.epoche === epocheKern
    ? epocheKern : neueEpoche();
  let wiederanlauf = false;
  const { blobs: vorhandene } = await streng("Verzeichnis der Scherben",
    () => store.list({ prefix: `scherbe:${raum}:` }));
  const unbekannt = abdAktuell
    ? vorhandene.some((b) => !(scherbenKennung(raum, b.key) in abdAktuell)) : true;
  if (aktuellerStand === 0 || kernStand !== aktuellerStand || zeiger !== aktuellerStand
      || !abdAktuell || unbekannt) {
    if (aktuellerStand === 0) aktuellerStand = 1;
    const ist = await bestandLesenStreng(store, raum);
    const zIst = await zerlegenH(ohneSitzung(ist.bestand));
    abdAktuell = await abdruecke(zIst);
    const zeit = new Date().toISOString();
    /* Nach einem Wiederanlauf beginnt eine neue Epoche (WP-48.2): Wer auf
       Erwartungswerten von vorher arbeitet, lädt neu. */
    epoche = neueEpoche();
    wiederanlauf = true;
    lesecacheLeeren(raum);
    if (kernStand !== aktuellerStand) {
      await store.setJSON(kernSchluessel(raum), zIst.kern,
        { metadata: { ...(kernMeta.metadata || {}), stand: aktuellerStand, epoche } });
    }
    await store.setJSON(STAND(raum, aktuellerStand),
      { abdruecke: abdAktuell, zeit, durch: "Wiederanlauf nach Abbruch" });
    await store.setJSON(STAND_ZEIGER(raum), { nr: aktuellerStand, zeit, epoche });
    console.warn(`Bestand ${raum}: Stand nach Abbruch angeglichen (Kern ${kernStand}, Zeiger ${zeiger} → ${aktuellerStand})`);
  }

  /* --- Mitwirkende an einer laufenden Korrekturrevision (WP-16c) ---
     Für JEDEN Schreibweg. Schnellpfad: ohne Anfragekontext oder ohne laufende Korrektur geschieht nichts (kein Lesen, kein
     Rechnen). Sonst nur, wenn sich eine Scherbe bis zum Korrekturmonat (ohne Jahresgrenze) oder der Kern gegenüber der Grundlage
     des Schreibers geändert hat (Hash-Vergleich); bei aktuellem Stand zusätzlich der Eingabe-Fingerabdruck (dieselbe
     Rechnung wie die Differenz) — nur was die Differenz verändert, macht zum Mitwirkenden. Bei veraltetem Stand ist die
     Grundlage die Basis des Schreibers (nur seine Änderungen zählen), verglichen auf Hash-Ebene. */
  const kontext = schreibKontext.getStore();
  if (kontext && neuerBestand && Array.isArray(neuerBestand.mandanten) && neuerBestand.mandanten.some(hatLaufendeKorrektur)) {
    const veraltet = !(erwarteterStand === null || erwarteterStand === undefined || String(erwarteterStand) === String(aktuellerStand));
    const abdBasisV = veraltet
      ? (Number.isFinite(Number(erwarteterStand))
        ? vermerkAbdruecke(await streng(`Vermerk ${erwarteterStand}`, () => store.get(STAND(raum, Number(erwarteterStand)), { type: "json" }))) : null)
      : abdAktuell;
    if (abdBasisV) {
      const geaendert = new Set(abweichende(abdBasisV, abdNeu));
      let alt = null;
      const eintragen = new Map();
      for (const x of neuerBestand.mandanten) {
        if (!x || !hatLaufendeKorrektur(x)) continue;
        const monate = [];
        for (const mon of laufendeKorrekturMonate(x)) {
          /* Alle Monatsscherben des Betriebs bis einschließlich des Korrekturmonats, ohne Jahresgrenze (das Konto hängt am Vorjahr);
             was davon die Differenz verändert, entscheidet der Fingerabdruck. */
          const beruehrt = geaendert.has("kern") || [...geaendert].some((id) => id.startsWith(`${x.id}::`)
            && id.slice(String(x.id).length + 2) <= mon);
          if (!beruehrt) continue;
          if (veraltet) { monate.push(mon); continue; }
          if (!alt) await platzFuerMitwirkende(store, raum);
          alt = alt || await streng("Bestand für die Mitwirkenden",
            () => gespeicherterStand(store, raum, neuerBestand, zNeu, abdNeu, abdAktuell));
          const altX = ((alt && alt.mandanten) || []).find((y) => y && y.id === x.id);
          /* Der Übergang selbst (Beginn der Korrektur) ist keine Mitwirkung: war die Korrektur vorher nicht im Gang, nichts eintragen. */
          if (altX && !laufendeKorrekturMonate(altX).includes(mon)) continue;
          const a = altX ? korrekturFingerabdruck(altX, mon) : null, b = korrekturFingerabdruck(x, mon);
          if (a === null || b === null || a !== b) monate.push(mon);
        }
        if (monate.length) eintragen.set(x, monate);
      }
      if (eintragen.size) {
        neuerBestand = { ...neuerBestand, mandanten: neuerBestand.mandanten.map((x) => (eintragen.has(x)
          ? korrekturMitwirkendeEintragen(x, kontext.person, eintragen.get(x)) : x)) };
        zNeu = await zerlegenH(neuerBestand);
        vorKern = null;
        abdNeu = await abdrueckeVon(zNeu, info);
      }
    }
  }

  /* --- Kein Stand mitgeschickt: schreiben ohne Abgleich --- */
  if (erwarteterStand === null || erwarteterStand === undefined
      || String(erwarteterStand) === String(aktuellerStand)) {
    return schreibeAlles(store, raum, zNeu, abdNeu, aktuellerStand + 1, durch,
      { nurDiese: abweichende(abdAktuell, abdNeu), abdVorher: abdAktuell, epoche, aufraeumenVoll: wiederanlauf, vorher: merk.alt, vorKern });
  }

  /* --- Der Stand ist veraltet: Drei-Wege-Abgleich --- */
  const abdBasis = Number.isFinite(Number(erwarteterStand))
    ? vermerkAbdruecke(await streng(`Vermerk ${erwarteterStand}`,
      () => store.get(STAND(raum, Number(erwarteterStand)), { type: "json" })))
    : null;

  const jetzt = await bestandLesenStreng(store, raum);

  if (!abdBasis) {
    /* Ohne Ausgangspunkt lässt sich nichts abgleichen — dann gilt die alte,
       strenge Regel. Passiert nur, wenn jemand sehr lange offen hatte. */
    return { ok: false, grund: "konflikt", streit: null,
      bestand: jetzt?.bestand || null, stand: String(aktuellerStand),
      zeit: jetzt?.zeit || null, durch: jetzt?.durch || null };
  }

  const meine = new Set(abweichende(abdBasis, abdNeu));
  const fremde = new Set(abweichende(abdBasis, abdAktuell));
  /* Beide haben denselben Inhalt erzeugt (z. B. der Löschlauf nahm Standort-Ergebnisse heraus, die
     eine ältere Kopie nie zurückbringt, WP-20/A1): Das ist kein Streit — nichts geht verloren. */
  const streit = [...meine].filter((id) => fremde.has(id) && abdNeu[id] !== abdAktuell[id]);

  if (streit.length) {
    return { ok: false, grund: "konflikt", streit,
      monate: streit.filter((x) => x !== "kern").map(monatAusKennung),
      kernBetroffen: streit.includes("kern"),
      bestand: jetzt?.bestand || null, stand: String(aktuellerStand),
      zeit: jetzt?.zeit || null, durch: jetzt?.durch || null };
  }

  /* Keine Überschneidung: Beide Arbeiten passen nebeneinander. Der aktuelle
     Stand ist die Grundlage, die eigenen Änderungen kommen obendrauf. */
  /* Auch der übernommene aktuelle Kern verliert einen Altinhalt in session
     (D1b, D1c) — sonst bliebe er stehen, wenn nur andere den Kern geändert haben. */
  const zAktuell = await zerlegenH(ohneSitzung(jetzt.bestand));
  const kernNimmt = meine.has("kern") ? zNeu.kern : zAktuell.kern;
  const scherben = new Map(zAktuell.scherben);
  for (const id of meine) {
    if (id === "kern") continue;
    const s = zNeu.scherben.get(id);
    if (s) scherben.set(id, s); else scherben.delete(id);
  }

  const zusammen = { kern: kernNimmt, scherben };
  const abdZusammen = await abdruecke(zusammen);
  const erg = await schreibeAlles(store, raum, zusammen, abdZusammen,
    aktuellerStand + 1, durch, { nurDiese: abweichende(abdAktuell, abdZusammen), abdVorher: abdAktuell,
      epoche, aufraeumenVoll: wiederanlauf, vorher: jetzt.bestand });
  return { ...erg, zusammengefuehrt: [...meine].map(monatAusKennung) };
}

/** Aus dem Ablageschlüssel einer Scherbe ihre Kennung „mandantId::monat". */
function scherbenKennung(raum, schluessel) {
  const rest = String(schluessel).slice(`scherbe:${raum}:`.length);
  const i = rest.lastIndexOf(":");
  return i < 0 ? rest : `${rest.slice(0, i)}::${rest.slice(i + 1)}`;
}

/** Aus der Kennung „mandantId::monat" der Ablageschlüssel. */
function scherbenSchluesselAus(raum, id) {
  const i = id.lastIndexOf("::");
  return scherbenSchluessel(raum, id.slice(0, i), id.slice(i + 2));
}

/* Aus welchem Betrieb der jetzige Stand stammt — nur im Arbeitsspeicher, kein Datenformat. Raum → { marke, betrieb };
   die Marke ist Stand und Zeit, wie sie im Kern stehen. Nach einem Neustart unbekannt, bis wieder gespeichert wird. */
const SCHREIBER = new Map();
/** Vor dem Festschreiben aufrufen: Ein Leser sieht den neuen Stand nie mit der Angabe zum alten. */
function schreiberMerken(raum, stand, zeit) {
  const betrieb = schreibKontext.getStore()?.betrieb;
  if (betrieb) SCHREIBER.set(raum, { marke: `${stand}|${zeit}`, betrieb });
  else SCHREIBER.delete(raum);
}
/** @param {string} raum @param {{stand?: (string|number), zeit?: (string|null)}} gelesen @returns {string|null} */
export function schreiberBetrieb(raum, gelesen) {
  const e = SCHREIBER.get(raum);
  return e && e.marke === `${gelesen.stand}|${gelesen.zeit}` ? e.betrieb : null;
}
/* Von hier bezogen, damit Schreibpunkt und Handler sicher denselben Kontext meinen. */
export { schreibKontext };

/** Schreibt Kern und Scherben. `nurDiese` begrenzt auf das Geänderte. */
async function schreibeAlles(store, raum, zerlegt, abd, neuerStand, durch, opt = {}) {
  const zeit = new Date().toISOString();
  const nur = opt.nurDiese ? new Set(opt.nurDiese) : null;
  let geschrieben = 0;

  /* Welche Scherben dieser Schreibvorgang bewusst entfernt: nur solche, die
     im bisherigen Stand (abdVorher) bekannt waren und im neuen fehlen.

     Bis November 2026 wurde stattdessen alles gelöscht, was im Verzeichnis
     lag und im neuen Stand fehlte. Las ein Schreiber eine Scherbe nicht —
     beschädigt, kurz nicht erreichbar —, baute er den neuen Stand ohne sie,
     und hier verschwand sie dann endgültig. Jetzt geht nur weg, was der
     vorige Stand kannte; eine Scherbe, die niemand kennt, bleibt liegen.
     Und jede zu löschende wird vorher noch einmal gelesen: Ist sie nicht
     lesbar, bricht der Vorgang ab, bevor irgendetwas geschrieben ist.

     Warum überhaupt löschen: Wird ein Betrieb ersetzt und der neue Stand
     berührt einen Monat gar nicht, bliebe dessen alte Scherbe liegen und
     würde beim nächsten Lesen wieder mit zusammengesetzt — gelöschte
     Einträge tauchten wieder auf (aufgefallen an einem Planer, der nur den
     September bearbeitete und einen Konflikt für den August gemeldet bekam). */
  const weg = [];
  if (opt.abdVorher) {
    for (const id of Object.keys(opt.abdVorher)) {
      if (id === "kern" || zerlegt.scherben.has(id)) continue;
      const schluessel = scherbenSchluesselAus(raum, id);
      try { await store.get(schluessel, { type: "json" }); }
      catch (e) { throw unlesbar(raum, `Scherbe ${schluessel}`, e); }
      weg.push(schluessel);
    }
  }

  await zugaengeVorRueckkehrBeenden(store, raum, opt.vorher, zerlegt.kern);

  /* Alles, was dieser Schreibvorgang ändert, als eine Liste von Schritten —
     erst vollständig ins Journal, dann ausgeführt (siehe „Das
     Schreibjournal" oben). Auch wenn der Kern unverändert bleibt, wird er
     geschrieben: Der Stand steht in seinen Metadaten. */
  const epoche = epocheGueltig(opt.epoche) ? opt.epoche : neueEpoche();
  /** @type {Array<{art: "setzen"|"loeschen", schluessel: string, wert?: any, metadata?: object}>} */
  const schritte = [{ art: "setzen", schluessel: kernSchluessel(raum), wert: zerlegt.kern,
    metadata: { zeit, durch, stand: neuerStand, epoche } }];
  if (!nur || nur.has("kern")) geschrieben++;
  for (const [id, s] of zerlegt.scherben) {
    if (nur && !nur.has(id)) continue;
    schritte.push({ art: "setzen", schluessel: scherbenSchluessel(raum, s.mandantId, s.monat), wert: s });
    geschrieben++;
  }
  for (const schluessel of weg) schritte.push({ art: "loeschen", schluessel });
  schritte.push({ art: "setzen", schluessel: STAND(raum, neuerStand), wert: { abdruecke: abd, zeit, durch } });
  schritte.push({ art: "setzen", schluessel: STAND_ZEIGER(raum), wert: { nr: neuerStand, zeit, epoche } });

  const vorKernPasst = !!(opt.vorKern && opt.vorKern.kern === zerlegt.kern && opt.vorKern.json !== undefined);
  if (vorKernPasst) VOR_ETAGS.set(schritte, [`"${opt.vorKern.abd}"`]);
  schreiberMerken(raum, neuerStand, zeit);
  await festschreiben(store, raum, schritte, neuerStand, zeit, opt.aufraeumenVoll, vorKernPasst ? [opt.vorKern.json] : null);
  await einschraenkungenFesthalten(store, raum, opt.vorher, zerlegt.kern);

  /* Der unzerlegte Altbestand hat ausgedient, sobald der Kern steht. Er
     bleibt als Sicherung liegen, wird aber nicht mehr gelesen.
     Betreiberentscheidung 2026-11-26 (A/B): Entfernt wird er nur, wenn die
     Sicherung gelungen ist — sonst bleibt er liegen (er ist dann selbst der
     Rückweg; gelesen wird er neben einem Kern nicht). Ein vorhandener
     Sicherungspunkt `vor-zerlegung` (frühere Übernahme in diesem Raum) wird
     nie überschrieben: atomar angelegt (setJSONWennNeu); ist er belegt,
     bekommt der neue Altbestand eine eigene Sicherung im Markenformat
     (sicherungAnlegen), und der Konflikt steht im Serverprotokoll. */
  if (opt.neuAngelegt) {
    const alt = await store.get(ALT(raum), { type: "json" }).catch(() => null);
    if (alt) {
      let gesichert = false;
      try { gesichert = await altbestandSichern(store, raum, alt, zeit); }
      catch (e) {
        console.error(`Bestand ${raum}: Altbestand vor der Zerlegung nicht gesichert (${String((e && e.message) || e).slice(0, 160)}) — Altbestand nicht entfernt`);
        await protokoll("fehler", "system", "zerlegung",
          `${raum}: Sicherung fehlgeschlagen, Altbestand nicht entfernt (${String((e && e.code) || "Fehler").slice(0, 40)})`);
      }
      if (gesichert) await store.delete(ALT(raum)).catch(() => {});
    }
  }

  return { ok: true, stand: String(neuerStand), geschrieben, epoche };
}

/** Den Altbestand vor der Zerlegung sichern, ohne eine vorhandene Sicherung zu überschreiben. true = gesichert. */
async function altbestandSichern(store, raum, alt, zeit) {
  if (!store || typeof store.setJSONWennNeu !== "function")
    throw new Error("Ablage ohne atomares Anlegen");
  const metadata = { zeit, durch: "automatisch vor der Zerlegung", automatisch: "ja" };
  if (await store.setJSONWennNeu(`sicherung:${raum}:vor-zerlegung`, alt, { metadata })) return true;
  /* Belegt: eine frühere Übernahme hat ihren Sicherungspunkt hinterlassen. Dynamisch geladen — sicherungen.mjs
     hängt an rechte/sicht/… und soll hier keinen Importkreis bilden. */
  const { sicherungAnlegen } = await import("./sicherungen.mjs");
  const marke = await sicherungAnlegen(store, raum, alt,
    { jetzt: new Date(zeit), metadata: { ...metadata, durch: "automatisch vor der Zerlegung (weitere Übernahme)" } });
  console.warn(`Bestand ${raum}: Sicherungspunkt vor-zerlegung bestand schon und bleibt — Altbestand als ${marke} gesichert`);
  await protokoll("fehler", "system", "zerlegung", `${raum}: vor-zerlegung belegt, nicht überschrieben — Altbestand als ${marke} gesichert`);
  return true;
}

/**
 * Festschreiben: das Journal als eine Datei (atomar und auf der Platte,
 * ablage.mjs) — ab hier gilt der neue Stand, auch nach einem Absturz —,
 * dann die Schritte, dann das Journal löschen und alte Vermerke wegräumen.
 */
async function festschreiben(store, raum, schritte, neuerStand, zeit, aufraeumenVoll = false, vorJson = null) {
  lesecacheLeeren(raum);
  const sammel = kannSammelSync(store);
  const id = randomBytes(8).toString("hex");
  let wertJson = null;
  if (sammel && schritte.length <= 4) {
    const prep = await schritteVorbereiten(schritte, vorJson);
    wertJson = prep.wertJson;
    const journalObj = { id, stand: neuerStand, zeit, schritte, pruefsumme: prep.pruefsumme };
    const journalJson = `{"id":${JSON.stringify(id)},"stand":${JSON.stringify(neuerStand)},"zeit":${JSON.stringify(zeit)},"schritte":${prep.schritteJson},"pruefsumme":${JSON.stringify(prep.pruefsumme)}}`;
    /* Festschreibepunkt: das Journal bekommt immer sein eigenes fh.sync() + dh.sync(). */
    await store.setJSON(JOURNAL(raum), journalObj, { rohJson: journalJson, rohJsonVon: journalObj });
  } else {
    /* Große Mehrfach-Scherben-Schreibungen: kein doppelter wertJson[]+journalJson-RAM-Peak, aber gestreamte Prüfsumme. */
    await store.setJSON(JOURNAL(raum), { id, stand: neuerStand, zeit, schritte, pruefsumme: await pruefsummeAsync(schritte) });
  }
  await schritteAusfuehren(store, schritte, wertJson);
  wertJson = null;
  await store.delete(JOURNAL(raum));
  lesecacheLeeren(raum);

  /* Alte Vermerke wegräumen — sie sind klein, aber unbegrenzt wären sie
     trotzdem falsch. Gewöhnlich steigt der Stand um eins, dann reicht das
     Fenster hinter den letzten zehn. Nach einem Sprung (Wiederanlauf) läge
     alles davor für immer: dann über das Verzeichnis. */
  if (aufraeumenVoll) {
    const { blobs } = await store.list({ prefix: `stand:${raum}:` }).catch(() => ({ blobs: [] }));
    for (const b of blobs) {
      const rest = b.key.slice(`stand:${raum}:`.length);
      if (/^\d+$/.test(rest) && Number(rest) <= neuerStand - VERMERKE) await store.delete(b.key).catch(() => {});
    }
  }
  for (let n = neuerStand - VERMERKE; n > 0 && n > neuerStand - VERMERKE - 5; n--) {
    await store.delete(STAND(raum, n)).catch(() => {});
  }
}

/* ---------------------------------------------------------------------------
   Segmentschreiber (WP-48.2)

   Schreibt nur den Kern und/oder einzelne Monatsscherben — mit demselben
   Journal, demselben Vermerk (Hash) und demselben Zeiger wie bestandSchreiben.
   Der Abdruck aller übrigen Segmente kommt aus dem Vermerk des aktuellen
   Stands; gelesen, zerlegt und gehasht wird nur, was geschrieben wird.

   Das Ergebnis auf der Platte ist dasselbe, als hätte bestandSchreiben den
   ganzen Bestand mit diesen Segmenten geschrieben (geprüft in
   pruefungen/wp48-speicherkern.test.js, „Gleichwertigkeit").

   Bewusst eng und fail-closed:
   - Es gibt keinen Abgleich. Der erwartete Stand muss der aktuelle sein
     (compare-and-set), sonst „konflikt" — die Entscheidung je Zelle trifft
     der Aufrufer vorher unter derselben Sperre (WP-48.3). Ohne erwarteten
     Stand wird gar nicht geschrieben.
   - Passen Kern, Zeiger, Vermerk und Verzeichnis nicht zusammen (Abbruch,
     fehlender oder unklarer Vermerk, Altbestand ohne Kern, ohne Epoche),
     heißt das „unbestimmt": nichts wird geschrieben, der Aufrufer nimmt den
     vollen Weg (der den Wiederanlauf kennt).
   - Eine Scherbe trägt genau die Monatsfelder, jeder Schlüssel liegt in
     ihrem Monat, der Betrieb steht im Kern; der Kern trägt keine
     Monatsdaten und dieselben Betriebe wie vorher. Sonst TEILE_UNGUELTIG.
   - Eine Scherbe ohne jeden Eintrag wird entfernt (wie beim Zerlegen).
   - Rechte, Stempel-Integrität, Gestalt: nicht hier. Das bleibt der
     Schreibkette vorbehalten (WP-48.3: virtueller Vollrumpf).
   --------------------------------------------------------------------------- */

/** Fehlercode einer unzulässigen Form im Segmentschreiber. */
export const TEILE_UNGUELTIG = "TEILE_UNGUELTIG";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;

function teileFehler(text) {
  const f = /** @type {Error & {code?: string}} */ (new Error(`Teilschreiben: ${text}`));
  f.code = TEILE_UNGUELTIG;
  return f;
}

/** Eine Betriebskennung, wie sie in einer Scherbe stehen darf: nichtleerer Text ohne „:" (der Schlüssel
    scherbe:Raum:Betrieb:Monat bliebe sonst mehrdeutig). */
const betriebIdGueltig = (id) => typeof id === "string" && id.length > 0 && !id.includes(":");

function kernHatDatierteSchluessel(k) {
  if (!istObjekt(k) || !Array.isArray(k.mandanten)) return false;
  for (const m of k.mandanten) {
    if (!istObjekt(m)) continue;
    for (const feld of MONATSFELDER) {
      const inhalt = m[feld];
      if (!istObjekt(inhalt)) continue;
      for (const key of Object.keys(inhalt)) if (monatVon(key)) return true;
    }
  }
  return false;
}

/** Form der Teile prüfen und in die gespeicherte Gestalt bringen. */
async function teileGeprueft(teile, kernAlt, info = null) {
  if (!istObjekt(teile)) throw teileFehler("keine Teile");
  const mandantenIds = (k) => (Array.isArray(k.mandanten) ? k.mandanten : [])
    .map((m) => (istObjekt(m) ? m.id : undefined));
  let kern = null;
  if (Object.prototype.hasOwnProperty.call(teile, "kern") && teile.kern !== undefined) {
    /* session ist kein Bestandsfeld (D1b/D1c): wie im vollen Weg entfernt, nicht gespeichert und nicht verglichen. */
    const k = ohneSitzung(teile.kern);
    if (!istObjekt(k) || !Array.isArray(k.mandanten)) throw teileFehler("Kern ohne Betriebsliste");
    if (kernHatDatierteSchluessel(k)) throw teileFehler("Kern mit Monatsdaten");
    if (JSON.stringify(mandantenIds(k)) !== JSON.stringify(mandantenIds(kernAlt)))
      throw teileFehler("Kern mit anderen Betrieben");
    kern = k;
  }
  const scherbenRoh = teile.scherben === undefined ? [] : teile.scherben;
  if (!Array.isArray(scherbenRoh)) throw teileFehler("Scherben keine Liste");
  /* Strikt: dieselbe Kennung (===, ein Text), keine Umwandlung — sonst landete die Scherbe eines Betriebs „1"
     unter dem Betrieb 1, den zusammensetzen() nicht wiederfindet — und jede Kennung nur einmal. */
  const ids = mandantenIds(kern || kernAlt);
  if (new Set(ids).size !== ids.length) throw teileFehler("Betriebskennung doppelt");
  const bekannt = new Set(ids.filter(betriebIdGueltig));
  const scherben = new Map();
  const weiter = haeppchenUhr();
  let zaehler = 0;
  for (const s of scherbenRoh) {
    if (!istObjekt(s) || !betriebIdGueltig(s.mandantId) || !bekannt.has(s.mandantId))
      throw teileFehler("Scherbe eines unbekannten Betriebs");
    if (typeof s.monat !== "string" || !MONAT.test(s.monat)) throw teileFehler("Monat ungültig");
    if (!istObjekt(s.felder) || Object.keys(s.felder).some((f) => !MONATSFELDER.includes(f)))
      throw teileFehler("unbekanntes Feld in einer Scherbe");
    const id = `${s.mandantId}::${s.monat}`;
    if (scherben.has(id)) throw teileFehler("Scherbe doppelt");
    const g = info ? info.get(id) : null;
    const gRein = !!(g && g.s && g.s.felder && scherbeIstRein(g.s));
    const m0 = s.monat.charCodeAt(0), m1 = s.monat.charCodeAt(1), m2 = s.monat.charCodeAt(2),
      m3 = s.monat.charCodeAt(3), m5 = s.monat.charCodeAt(5), m6 = s.monat.charCodeAt(6);
    const felder = {};
    for (const f of MONATSFELDER) {
      const w = s.felder[f] === undefined ? {} : s.felder[f];
      if (!istObjekt(w)) throw teileFehler(`${f} ist kein Objekt`);
      /* P42: Unverändertes, tief eingefrorenes und bereits geprüftes Scherbenfeld ohne Neu-Scan und Klon durchreichen. */
      if (Object.isFrozen(w) && ((gRein && w === g.s.felder[f]) || REINES_FELD_MONAT.get(w) === s.monat)) {
        felder[f] = w;
        continue;
      }
      const ks = Object.keys(w);
      for (let j = 0; j < ks.length; j++) {
        if ((++zaehler & (TAKT - 1)) === 0) await weiter();
        const k = ks[j];
        const p = k.indexOf("|");
        if (p < 0 || k.length < p + 8
          || k.charCodeAt(p + 1) !== m0 || k.charCodeAt(p + 2) !== m1
          || k.charCodeAt(p + 3) !== m2 || k.charCodeAt(p + 4) !== m3
          || k.charCodeAt(p + 5) !== 45 || k.charCodeAt(p + 6) !== m5
          || k.charCodeAt(p + 7) !== m6)
          throw teileFehler("Schlüssel außerhalb des Monats");
      }
      felder[f] = { ...w };
    }
    scherben.set(id, { mandantId: s.mandantId, monat: s.monat, felder });
  }
  return { kern, scherben };
}

/**
 * Schreibt Kern und/oder einzelne Monatsscherben als neuen Stand.
 *
 * @param {{ kern?: object, scherben?: Array<{mandantId: string, monat: string, felder: object}> }} teile
 *   kern: der ganze Kern in zerlegter Form (ohne Monatsdaten); fehlt er, bleibt der gespeicherte.
 *   scherben: je Monat der ganze neue Inhalt der Scherbe; alle Felder leer = Scherbe entfernen.
 * @param {{ erwarteterStand: string|number, erwarteteEpoche: string, durch?: string, paritaet?: boolean, planProtokoll?: object, gelesen?: object }} opt
 *   erwarteterStand und erwarteteEpoche sind Pflicht (ohne sie: Fehler, nichts geschrieben).
 *   paritaet (Variante C, C5): Plan-Invarianten und Nebenspuren wie bestandSchreiben; Ergebnis dann auch mit planVerworfen.
 *   Dazu wie dort (C2): `nachweisDurch` nennt im Nachweis des Wirkungsbeginns die Sitzung statt `durch`, und
 *   `geschrieben` zählt eine entfernte Scherbe nicht mit (schreibeAlles).
 * @returns {Promise<object>} { ok: true, stand, geschrieben, epoche } oder
 *   { ok: false, grund: "konflikt" | "epoche" | "unbestimmt", stand?, epoche? }
 */
export function teileSchreiben(store, raum, teile, opt = /** @type {any} */ ({})) {
  const { erwarteterStand, erwarteteEpoche } = opt;
  if (erwarteterStand === null || erwarteterStand === undefined || !Number.isFinite(Number(erwarteterStand)))
    return Promise.reject(new Error("teileSchreiben: erwarteterStand fehlt"));
  /* Die Epoche ist Pflicht (Design 2.3): Wer sie nicht kennt, hat nicht neu geladen. */
  if (!epocheGueltig(erwarteteEpoche))
    return Promise.reject(new Error("teileSchreiben: erwarteteEpoche fehlt"));
  if (opt.paritaet !== true) return unterRaumsperre(raum, () => teileSchreibenGesperrt(store, raum, teile, opt));
  /* Variante C (C5): mit `paritaet` stellt der Segmentschreiber die Plan-Invarianten von bestandSchreiben her
     (Art.-16-Nachträge, F36 samt Protokollzeile, Löschbuch, Personenverknüpfungen); siehe paritaetHerstellen.
     Ohne die Option (Stempeln, Abschluss, Wirkungsbeginn) unverändert. */
  return unterRaumsperre(raum, async () => {
    /** @type {{alt: any, planVerworfen?: number}} */ const merk = { alt: null };
    const r = await teileSchreibenGesperrt(store, raum, teile, opt, merk);
    await nebenspurenNachSchreiben(store, raum, r, merk, { mandanten: (istObjekt(teile.kern) ? teile.kern : merk.alt || {}).mandanten }, opt);
    return r;
  });
}

/**
 * Variante C (C5): die Plan-Invarianten von bestandSchreiben auf Kern und übergebenen Scherben — in derselben Reihenfolge
 * wie dort (Nachträge, dann F36; Wirkungsbeginn und Betriebsfolge folgen im Segmentschreiber). Gerechnet auf dem aus Kern
 * und Scherben zusammengesetzten Stand; zurück kommen der Kern und je übergebener Scherbe ihr neuer Inhalt (leer
 * gewordene als leere Scherbe, die der Segmentschreiber entfernt). null = nicht gleichwertig herstellbar (fail-closed,
 * der Aufrufer schreibt nicht): ein Nachtrag auf einem Monatsfeld (er läse Monate außerhalb der Auswahl) oder eine
 * Scherbe, die erst durch die Rechnung entstünde.
 * @param {(schluessel: string) => Promise<any>} scherbeLesen
 * @param {any} kernAlt gespeicherter Kern @param {any} kern neuer Kern oder null @param {Map<string, any>} scherben
 */
async function paritaetHerstellen(scherbeLesen, raum, kernAlt, kern, scherben, info = null) {
  const kernBasis = kern || kernAlt;
  const ms = Array.isArray(kernBasis?.mandanten) ? kernBasis.mandanten : [];
  if (ms.some((x) => istObjekt(x) && Array.isArray(x.modulBerichtigungen)
    && x.modulBerichtigungen.some((n) => istObjekt(n) && MONATSFELDER.includes(n.feld)))) return null;
  const hatBerichtigungen = ms.some((x) => istObjekt(x) && Array.isArray(x.modulBerichtigungen));
  if (!hatBerichtigungen && !kernHatMonatsdaten(kernBasis)) {
    const heute = betriebstag();
    const stichJeMandant = new Map();
    if (Array.isArray(kernAlt?.mandanten)) {
      for (const a of kernAlt.mandanten) {
        if (istObjekt(a) && a.id !== undefined) stichJeMandant.set(String(a.id), loeschStichtag(a, heute));
      }
    }
    const fKern = await plandatenFristSichern(scherbeLesen, raum, kernAlt, kernBasis, heute);
    let verworfen = fKern.verworfen;
    let ausScherben = null;
    const weiter = haeppchenUhr();
    let z = 0;
    for (const [id, s] of scherben) {
      const stich = stichJeMandant.get(String(s.mandantId));
      if (!stich || s.monat > stich.slice(0, 7)) continue;
      const g = info ? info.get(id) : null;
      if (g && gleicheEintraege(s, g.s)) continue;
      let kandidatenJeFeld = null;
      for (const feld of FRIST_SCHERBENFELDER) {
        const w = s.felder[feld];
        if (!istObjekt(w)) continue;
        const ks = Object.keys(w);
        let liste = null;
        for (let i = 0; i < ks.length; i++) {
          if ((++z & (TAKT - 1)) === 0) await weiter();
          const k = ks[i];
          const p = k.indexOf("|");
          const t = p >= 0 && monatVon(k) ? k.slice(p + 1, p + 11) : null;
          if (t && t < stich) {
            if (!liste) liste = [];
            liste.push(k);
          }
        }
        if (liste) {
          if (!kandidatenJeFeld) kandidatenJeFeld = [];
          kandidatenJeFeld.push([feld, w, liste]);
        }
      }
      if (!kandidatenJeFeld) continue;
      const altS = await scherbeLesen(scherbenSchluessel(raum, s.mandantId, s.monat));
      let neueFelder = null;
      for (const [feld, w, liste] of kandidatenJeFeld) {
        const gespeichert = istObjekt(altS) && istObjekt(altS.felder) && istObjekt(altS.felder[feld]) ? altS.felder[feld] : {};
        let neuW = null;
        for (let i = 0; i < liste.length; i++) {
          const k = liste[i];
          if (!Object.prototype.hasOwnProperty.call(gespeichert, k)) {
            if (!neuW) neuW = { ...w };
            delete neuW[k];
            verworfen++;
          }
        }
        if (neuW) {
          if (!neueFelder) neueFelder = { ...s.felder };
          neueFelder[feld] = neuW;
        }
      }
      if (neueFelder) {
        if (!ausScherben) ausScherben = new Map(scherben);
        ausScherben.set(id, { mandantId: s.mandantId, monat: s.monat, felder: neueFelder });
      }
    }
    return { kern: fKern.bestand === kernBasis ? kern : fKern.bestand, scherben: ausScherben || scherben, verworfen };
  }
  let b = await inHaeppchen(zusammensetzenSchritte(kernBasis, [...scherben.values()]));
  if (hatBerichtigungen)
    b = { ...b, mandanten: b.mandanten.map(berichtigungenAbgleichen) };
  const f = await plandatenFristSichern(scherbeLesen, raum, kernAlt, b);
  const z = await zerlegenH(f.bestand);
  if ([...z.scherben.keys()].some((id) => !scherben.has(id))) return null;
  const aus = new Map();
  for (const [id, s] of scherben) aus.set(id, z.scherben.get(id)
    || { mandantId: s.mandantId, monat: s.monat, felder: Object.fromEntries(MONATSFELDER.map((x) => [x, {}])) });
  return { kern: z.kern, scherben: aus, verworfen: f.verworfen };
}

/**
 * M-6 (E-9, schichtmodell-sperre.mjs): Die erste Beobachtung der Planwirkung schreibt den Wirkungsbeginn je Betrieb
 * fest — ohne sonst etwas zu ändern (Teilweg mit dem gespeicherten Kern, neuer Stand). Hat jeder Betrieb seinen Wert,
 * oder wirkt die Planwirkung nicht, wird nichts geschrieben. Kein Kern (Altbestand), liegendes Journal oder ein
 * unpassender Zeiger: nichts geschrieben (der Betrieb bleibt gesperrt, bis ein Schreibvorgang ihn festschreibt).
 * @returns {Promise<{ geschrieben: boolean, stand?: string, offen?: boolean }>} offen: nötig, aber nicht geschrieben
 */
export function wirkungsbeginnBeobachten(store, raum) {
  return unterRaumsperre(raum, async () => {
    let kernRoh;
    try { kernRoh = await store.getWithMetadata(kernSchluessel(raum), { type: "json" }); } catch (e) { throw unlesbar(raum, "Kern", e); }
    if (!kernRoh || !istObjekt(kernRoh.data)) return { geschrieben: false };
    if (wirkungsbeginnFestschreiben(kernRoh.data, kernRoh.data, { raum }) === kernRoh.data) return { geschrieben: false };
    const r = await teileSchreibenGesperrt(store, raum, {}, { erwarteterStand: kernRoh.metadata?.stand,
      erwarteteEpoche: kernRoh.metadata?.epoche, durch: "Wirkungsbeginn der Schichtmodelle (erste Beobachtung)" });
    return r && r.ok ? { geschrieben: true, stand: r.stand } : { geschrieben: false, offen: true };
  });
}

async function teileSchreibenGesperrt(store, raum, teile, { erwarteterStand, erwarteteEpoche, durch = "unbekannt", nachweisDurch = undefined, gelesen = undefined },
  merk = /** @type {{alt: any, planVerworfen?: number} | null} */ (null)) {
  const streng = async (was, arbeit) => {
    try { return await arbeit(); } catch (e) { throw unlesbar(raum, was, e); }
  };
  const cachedKern = kernSperrcacheLesen(store, raum);
  if (!(cachedKern && cachedKern.ohneJournal) && await journalAbschliessen(store, raum)) {
    ereignis("journal");
    console.warn(`Bestand ${raum}: abgebrochenen Schreibvorgang aus dem Journal zu Ende geschrieben`);
  }
  const cacheAktiv = kernSperrcacheLesen(store, raum);
  const zeigerRoh = cacheAktiv && cacheAktiv.zeigerRoh
    ? cacheAktiv.zeigerRoh
    : await streng("Standzeiger", () => store.get(STAND_ZEIGER(raum), { type: "json" }));
  const kernRoh = cacheAktiv && cacheAktiv.ohneJournal && zeigerRoh
    && Number(cacheAktiv.stand) === Number(zeigerRoh.nr) && cacheAktiv.epoche === zeigerRoh.epoche
    ? cacheAktiv.roh
    : await streng("Kern", () => store.getWithMetadata(kernSchluessel(raum), GETEILT_LESEN));
  const unbestimmt = { ok: false, grund: "unbestimmt" };
  if (!kernRoh || !istObjekt(kernRoh.data) || !zeigerRoh) return unbestimmt;
  const stand = Number(kernRoh.metadata?.stand);
  const epoche = kernRoh.metadata?.epoche;
  if (!Number.isFinite(stand) || stand < 1 || Number(zeigerRoh.nr) !== stand
      || !epocheGueltig(epoche) || zeigerRoh.epoche !== epoche) return unbestimmt;
  const cachePasst = !!(cacheAktiv && cacheAktiv.ohneJournal && Number(cacheAktiv.stand) === stand && cacheAktiv.epoche === epoche);
  const abd = cachePasst && cacheAktiv.abd
    ? cacheAktiv.abd
    : vermerkAbdruecke(await streng(`Vermerk ${stand}`, () => store.get(STAND(raum, stand), { type: "json" })));
  if (!abd) return unbestimmt;
  const blobs = cachePasst && cacheAktiv.blobs
    ? cacheAktiv.blobs
    : (await streng("Verzeichnis der Scherben", () => store.list({ prefix: `scherbe:${raum}:` }))).blobs;
  const vorhanden = new Set(blobs.map((b) => scherbenKennung(raum, b.key)));
  const imVermerk = Object.keys(abd).filter((id) => id !== "kern");
  if (imVermerk.length !== vorhanden.size || imVermerk.some((id) => !vorhanden.has(id))) return unbestimmt;

  /* Die Welt zuerst, dann der Stand (Design 2.3). */
  if (erwarteteEpoche !== epoche)
    return { ok: false, grund: "epoche", epoche, stand: String(stand) };
  if (String(erwarteterStand) !== String(stand)) return { ok: false, grund: "konflikt", stand: String(stand), epoche };

  const gelesenerEintrag = ketteAn() && gelesen && String(gelesen.stand) === String(stand) && gelesen.epoche === epoche
    ? GELESEN.get(gelesen) || null : null;
  const info = gelesenerEintrag && gelesenerEintrag.raum === raum ? gelesenerEintrag.info : null;
  let { kern, scherben } = await teileGeprueft(teile, kernRoh.data, info);
  if (merk) {
    /* Variante C (C5): Parität mit bestandSchreiben (paritaetHerstellen); bereits gelesene Scherben aus info. */
    const scherbeLesen = (k) => {
      const g = info ? info.get(scherbenKennung(raum, k)) : null;
      return g ? Promise.resolve(g.s) : streng("Scherbe", () => store.get(k, { type: "json" }));
    };
    const p = await paritaetHerstellen(scherbeLesen, raum, kernRoh.data, kern, scherben, info);
    if (!p) return unbestimmt;
    ({ kern, scherben } = p);
    merk.alt = kernRoh.data;
    merk.planVerworfen = p.verworfen;
  }
  const neuerStand = stand + 1;
  const zeit = new Date().toISOString();
  /* Wirkungsbeginn je Betrieb (E-9): wie im vollen Weg aus dem gespeicherten Kern übernommen oder festgeschrieben. */
  const kernRohNeu = ruheFortschreiben(kernRoh.data, betriebsfolgeFortschreiben(kernRoh.data,
    wirkungsbeginnFestschreiben(kernRoh.data, kern || kernRoh.data,
      { durch: merk && typeof nachweisDurch === "string" && nachweisDurch ? nachweisDurch : durch, jetzt: zeit, raum })),
  betriebstag());
  const { kern: kernNeu, json: kernJson, abd: kernAbd } = await kernVorbereiten(kernRohNeu, kernRoh.data);
  const abdNeu = { ...abd, kern: kernAbd };
  let geschrieben = abdNeu.kern !== abd.kern ? 1 : 0;
  /** @type {Array<{art: "setzen"|"loeschen", schluessel: string, wert?: any, metadata?: object}>} */
  const schritte = [{ art: "setzen", schluessel: kernSchluessel(raum), wert: kernNeu,
    metadata: { zeit, durch, stand: neuerStand, epoche } }];
  if (kernJson !== undefined) VOR_ETAGS.set(schritte, [`"${abdNeu.kern}"`]);
  const weiter = haeppchenUhr();
  for (const [id, s] of scherben) {
    await weiter();
    const leer = MONATSFELDER.every((f) => Object.keys(s.felder[f]).length === 0);
    const schluessel = scherbenSchluessel(raum, s.mandantId, s.monat);
    if (leer) {
      if (!(id in abd)) continue;
      /* Wie beim vollen Weg: Was gelöscht wird, muss vorher lesbar sein. */
      await streng(`Scherbe ${schluessel}`, () => store.get(schluessel, { type: "json" }));
      delete abdNeu[id];
      schritte.push({ art: "loeschen", schluessel });
      if (!merk) geschrieben++;
      continue;
    }
    const g = info ? info.get(id) : null;
    const a = g && gleicheEintraege(s, g.s) ? await gelesenerAbdruck(g) : await abdruckH(s);
    if (abd[id] === a) continue;
    abdNeu[id] = a;
    schritte.push({ art: "setzen", schluessel, wert: s });
    geschrieben++;
  }
  schritte.push({ art: "setzen", schluessel: STAND(raum, neuerStand), wert: { abdruecke: abdNeu, zeit, durch } });
  schritte.push({ art: "setzen", schluessel: STAND_ZEIGER(raum), wert: { nr: neuerStand, zeit, epoche } });
  await zugaengeVorRueckkehrBeenden(store, raum, kernRoh.data, kernNeu);
  schreiberMerken(raum, neuerStand, zeit);
  await festschreiben(store, raum, schritte, neuerStand, zeit, false, kernJson !== undefined ? [kernJson] : null);
  await einschraenkungenFesthalten(store, raum, kernRoh.data, kernNeu);
  return { ok: true, stand: String(neuerStand), geschrieben, epoche };
}

/* ---------------------------------------------------------------------------
   Auswahl lesen (WP-48.7, Stufe a)

   Der Monatsabschluss braucht den Kern und die Monate des Jahres bis zum
   abzuschließenden Monat (Stundenkonto ab Januar), nicht 36 Monate Historie.
   Hier wird unter der gehaltenen Raumsperre genau das gelesen — streng wie
   bestandLesenStreng: Jede gewählte Scherbe, die im Verzeichnis steht, muss
   lesbar sein, sonst BESTAND_UNLESBAR (→ 503, nichts geschrieben).

   null heißt „nicht segmentweise": kein Kern (Altbestand), ein liegendes
   Journal, keine Epoche, Kern/Zeiger/Vermerk/Verzeichnis passen nicht
   zusammen — dieselben Bedingungen, unter denen teileSchreiben „unbestimmt"
   meldet. Der Aufrufer nimmt dann den vollen Weg, der Journal und
   Wiederanlauf kennt.

   Nicht gewählte Scherben werden weder gelesen noch geschrieben noch
   gelöscht; der Segmentschreiber übernimmt ihre Abdrücke aus dem Vermerk.
   --------------------------------------------------------------------------- */

/**
 * Kern und gewählte Monatsscherben strikt lesen — nur unter der gehaltenen Raumsperre.
 * @param {(kern: object) => (string[]|null)} waehle  aus dem Kern die Kennungen „betriebId::JJJJ-MM"; null = nicht segmentweise
 * @returns {Promise<null | {bestand: object, stand: string, epoche: string, zeit: string|null, durch: string|null}>}
 */
export async function bestandLesenAuswahlStreng(store, raum, waehle) {
  if (!sperreGehalten(raum)) throw new Error("bestandLesenAuswahlStreng: nur unter der Raumsperre");
  return auswahlLesen(store, raum, waehle);
}

async function auswahlLesen(store, raum, waehle) {
  const streng = async (was, arbeit) => {
    try { return await arbeit(); } catch (e) { throw unlesbar(raum, was, e); }
  };
  if (await streng("Schreibjournal", () => journalLesen(store, raum))) return null;
  const zeigerRoh = await streng("Standzeiger", () => store.get(STAND_ZEIGER(raum), { type: "json" }));
  const kernRoh = await streng("Kern", () => store.getWithMetadata(kernSchluessel(raum), GETEILT_LESEN));
  if (!kernRoh || !istObjekt(kernRoh.data) || !Array.isArray(kernRoh.data.mandanten) || !zeigerRoh) return null;
  const stand = Number(kernRoh.metadata?.stand);
  const epoche = kernRoh.metadata?.epoche;
  if (!Number.isFinite(stand) || stand < 1 || Number(zeigerRoh.nr) !== stand
      || !epocheGueltig(epoche) || zeigerRoh.epoche !== epoche) return null;
  const abd = vermerkAbdruecke(await streng(`Vermerk ${stand}`, () => store.get(STAND(raum, stand), { type: "json" })));
  if (!abd) return null;
  const { blobs } = await streng("Verzeichnis der Scherben", () => store.list({ prefix: `scherbe:${raum}:` }));
  const imVermerk = Object.keys(abd).filter((id) => id !== "kern");
  const vorhanden = new Set(blobs.map((b) => scherbenKennung(raum, b.key)));
  if (imVermerk.length !== vorhanden.size || imVermerk.some((id) => !vorhanden.has(id))) return null;
  kernSperrcacheSetzen(store, raum, kernRoh, true, { zeigerRoh, abd, blobs });
  const gewaehlt = waehle(kernRoh.data);
  if (!Array.isArray(gewaehlt)) return null;
  const wahl = new Set(gewaehlt);
  /* In der Reihenfolge des Verzeichnisses — wie bestandLesenStreng, damit der zusammengesetzte Betrieb dieselbe
     Schlüsselfolge trägt wie im vollen Weg. W150: gleichzeitig, begrenzt; Ergebnis und erster Fehler wie nacheinander.
     W16B-2: mit getWithMetadata(GETEILT_LESEN) geteilt und tief eingefroren (bestehende GETEILT- und ABDRUCK_JE_ETAG-Grenzen
     bleiben unverändert), Abdrücke in GELESEN für teileSchreiben({ gelesen }). */
  const mitEtag = !!(ketteAn() && store && typeof store.getWithMetadata === "function");
  const rohListe = await begrenztGleichzeitig(blobs.filter((b) => wahl.has(scherbenKennung(raum, b.key))), async (b) => {
    const kennung = scherbenKennung(raum, b.key);
    if (mitEtag) {
      const r = await streng(`Scherbe ${b.key}`, () => store.getWithMetadata(b.key, GETEILT_LESEN));
      const s = r ? r.data : null;
      if (s === undefined || s === null) throw unlesbar(raum, `Scherbe ${b.key}`, "verschwunden oder leer");
      return { s, kennung, etag: typeof r.etag === "string" && r.etag ? r.etag : null,
        inhalt: typeof r.inhalt === "string" && r.inhalt ? r.inhalt : null };
    }
    const s = await streng(`Scherbe ${b.key}`, () => store.get(b.key, { type: "json" }));
    if (s === undefined || s === null) throw unlesbar(raum, `Scherbe ${b.key}`, "verschwunden oder leer");
    return { s, kennung, etag: null, inhalt: null };
  });
  const liste = [];
  let info = null;
  if (mitEtag) {
    info = new Map();
    const weiter = haeppchenUhr();
    for (const { s, kennung, etag, inhalt } of rohListe) {
      await weiter();
      liste.push(s);
      if ((!inhalt && !etag) || !s || typeof s !== "object" || typeof s.monat !== "string") continue;
      if (`${s.mandantId}::${s.monat}` !== kennung) continue;
      await tiefEinfrierenH(s);
      info.set(kennung, { s, etag: inhalt || etag, h: null });
    }
  } else {
    for (const { s } of rohListe) liste.push(s);
  }
  let bestand = null;
  let felderSchonGemerkt = false;
  if (info && info.size === liste.length) {
    const weiter = haeppchenUhr();
    for (const s of liste) {
      await weiter();
      scherbeEintragVon(s);
    }
    bestand = await auswahlBestandBauen(raum, kernRoh.data, liste, weiter);
    felderSchonGemerkt = !!bestand;
  }
  /* W139: in Häppchen (dasselbe Ergebnis wie zusammensetzen). */
  if (!bestand) bestand = await inHaeppchen(zusammensetzenSchritte(kernRoh.data, liste));
  const erg = { bestand, stand: String(stand), epoche,
    zeit: kernRoh.metadata?.zeit || null, durch: kernRoh.metadata?.durch || null };
  if (info) {
    GELESEN.set(erg, { raum, info });
    if (info.size === liste.length) {
      const weiter = haeppchenUhr();
      if (!felderSchonGemerkt) {
        for (const s of liste) {
          await weiter();
          scherbeEintragVon(s);
        }
      }
      scherbenIdsMerken(erg, kernRoh.data, liste);
      if (!felderSchonGemerkt && !kernHatMonatsdaten(kernRoh.data) && Array.isArray(erg.bestand?.mandanten)) {
        const jeMandant = new Map();
        const unrein = new Set();
        for (const s of liste) {
          if (!s || typeof s.mandantId !== "string" || typeof s.monat !== "string") continue;
          if (!scherbeIstRein(s)) { unrein.add(s.mandantId); continue; }
          let ms = jeMandant.get(s.mandantId);
          if (!ms) { ms = new Map(); jeMandant.set(s.mandantId, ms); }
          if (ms.has(s.monat)) { unrein.add(s.mandantId); continue; }
          ms.set(s.monat, s);
        }
        /* W58 F-06: Eine doppelt vergebene Betriebskennung im Raum wird nicht zusammengesetzt (wie monatsfelderUebernehmen). */
        const gesehenIds = new Set();
        const doppelteIds = new Set();
        for (const m of erg.bestand.mandanten) {
          if (m && typeof m === "object" && typeof m.id === "string") {
            if (gesehenIds.has(m.id)) doppelteIds.add(m.id); else gesehenIds.add(m.id);
          }
        }
        for (const m of erg.bestand.mandanten) {
          if (!m || typeof m !== "object" || typeof m.id !== "string" || unrein.has(m.id) || doppelteIds.has(m.id)) continue;
          const ms = jeMandant.get(m.id);
          if (!ms || !ms.size) continue;
          for (const feld of MONATSFELDER) {
            await weiter();
            const feldObj = m[feld];
            if (!feldObj || typeof feldObj !== "object" || Array.isArray(feldObj)) continue;
            const nachMonat = new Map();
            let feldReiheOk = true;
            for (const [mon, s] of ms) {
              const f = s.felder && s.felder[feld];
              if (f && typeof f === "object" && !Array.isArray(f) && Object.keys(f).length > 0) nachMonat.set(mon, f);
              else if (f && (typeof f !== "object" || (Array.isArray(f) && f.length > 0))) feldReiheOk = false;
            }
            Object.freeze(feldObj);
            monatsTeileMerken(feldObj, nachMonat, { reihenfolgeGleich: feldReiheOk });
          }
        }
      }
    }
  }
  return erg;
}

/**
 * Welche Monatsscherben („betriebId::JJJJ-MM") sind seit dem Stand, den die
 * Oberfläche zuletzt bekam, unverändert? Für sie kennt die Oberfläche den
 * gespeicherten Inhalt vollständig — fehlt dort ein Eintrag, hat sie ihn
 * weggelassen, nicht verpasst (Stempel-Integrität, WP-06). Ohne Stand
 * (Schreiben ohne Abgleich) oder mit aktuellem Stand: alle. Ist der Vermerk
 * des alten Stands nicht mehr da: keine (unbestimmt).
 * @param {{bestand: object, stand: string|number}|null} aktuell  frisch gelesen
 * @returns {Promise<Set<string>>}
 */
export async function unveraenderteScherben(store, raum, erwarteterStand, aktuell) {
  if (!aktuell || !aktuell.bestand) return new Set();
  /* WP-48.6: Mit aktuellem Stand (oder ohne) zählen nur die Kennungen — dieselben, die zerlegen bildet;
     kein Abdruck nötig. Sonst die Abdrücke, unveränderte aus dem Lesen (segmente: true). */
  if (ketteAn() && (erwarteterStand === null || erwarteterStand === undefined
      || String(erwarteterStand) === String(aktuell.stand))) {
    const gemerkt = SCHERBEN_IDS.get(aktuell);
    if (gemerkt && gemerkt.bestand === aktuell.bestand) return new Set(gemerkt.ids);
    return inHaeppchen(scherbenKennungenSchritte(ohneSitzung(aktuell.bestand)));
  }
  const gelesenerEintrag = GELESEN.get(aktuell) || null;
  const abd = await abdrueckeVon(await zerlegenH(ohneSitzung(aktuell.bestand)),
    gelesenerEintrag && gelesenerEintrag.raum === raum ? gelesenerEintrag.info : null);
  const ids = Object.keys(abd).filter((id) => id !== "kern");
  if (erwarteterStand === null || erwarteterStand === undefined
      || String(erwarteterStand) === String(aktuell.stand)) return new Set(ids);
  if (!Number.isFinite(Number(erwarteterStand))) return new Set();
  /* Ein alter Vermerk (Text) wird übersetzt; ein unklarer gilt als fehlend: keine (WP-48.2). */
  const basis = vermerkAbdruecke(await store.get(STAND(raum, Number(erwarteterStand)), { type: "json" }).catch(() => null));
  if (!basis) return new Set();
  return new Set(ids.filter((id) => basis[id] === abd[id]));
}

/* ---------------------------------------------------------------------------
   Schnappschuss ohne Sperre und Vergleich unter der Sperre (WP-48.7, Stufe b)

   Der Monatsabschluss rechnet auf einem Schnappschuss, der OHNE Raumsperre
   gelesen wird, und hält die Sperre nur noch für „unverändert seit dem
   Schnappschuss?" und das Schreiben (teileSchreiben: compare-and-set auf
   Stand und Epoche).

   Ein Schnappschuss ohne Sperre kann zerrissen sein: Ein Schreiber legt das
   Journal, schreibt Kern, Scherben, Vermerk, Zeiger und löscht das Journal
   zuletzt. Deshalb dieselbe Klammer wie beim milden Lesen (lesen()):
   Zeiger, Journal, Inhalt, Journal, Zeiger. Lag beim ersten oder zweiten
   Blick ein Journal, oder stehen die Zeiger vorher und nachher nicht gleich
   (Nummer und Epoche), gilt der Schnappschuss nicht (null). Begann ein
   Schreiber nach dem ersten Blick ins Journal, liegt sein Journal beim
   zweiten noch da (nicht fertig), oder der Zeiger zeigt weiter (fertig).

   Jeder Lesefehler ohne Sperre heißt ebenfalls null — nie 503 aus einem
   Rennen mit einem Schreiber: Der Aufrufer nimmt dann den gesperrten Weg
   (Stufe a bzw. voll), der einen echten Fehler dort meldet.

   Gewählt und zusammengesetzt wird genau wie in bestandLesenAuswahlStreng.
   Die Klammer allein ist nicht die Garantie: Geschrieben wird nur über
   teileSchreiben mit dem Stand und der Epoche des Schnappschusses, und eine
   Absage gilt nur, wenn standUnveraendert unter der Sperre ja sagt.
   --------------------------------------------------------------------------- */

/**
 * Kern und gewählte Monatsscherben OHNE Raumsperre lesen, als in sich stimmiger Schnappschuss.
 * @param {(kern: object) => (string[]|null)} waehle  wie bei bestandLesenAuswahlStreng
 * @returns {Promise<null | {bestand: object, stand: string, epoche: string, zeit: string|null, durch: string|null}>}
 *   null: kein stimmiger Schnappschuss (Schreiber dazwischen, Journal, Lesefehler) oder nicht segmentweise
 */
export async function bestandSchnappschussAuswahl(store, raum, waehle) {
  const zeigerMarke = async () => {
    const z = await store.get(STAND_ZEIGER(raum), { type: "json" });
    return z && typeof z === "object" ? JSON.stringify([Number(z.nr), z.epoche ?? null]) : null;
  };
  try {
    const z1 = await zeigerMarke();
    if (z1 === null || await journalLesen(store, raum)) return null;
    const erg = await auswahlLesen(store, raum, waehle);
    if (!erg || await journalLesen(store, raum)) return null;
    const z2 = await zeigerMarke();
    if (z2 !== z1 || z2 !== JSON.stringify([Number(erg.stand), erg.epoche])) return null;
    return erg;
  } catch {
    return null;
  }
}

/**
 * Unter der gehaltenen Raumsperre: Steht der Raum noch auf genau diesem Stand dieser Epoche, ohne liegendes
 * Journal? Zeiger und Kern, dieselben Bedingungen wie teileSchreiben, ohne zu schreiben. Ein Lesefehler heißt
 * „nein" — der Aufrufer wiederholt bzw. nimmt den gesperrten Weg.
 * @returns {Promise<boolean>}
 */
export async function standUnveraendert(store, raum, stand, epoche) {
  if (!sperreGehalten(raum)) throw new Error("standUnveraendert: nur unter der Raumsperre");
  try {
    if (!epocheGueltig(epoche) || await journalLesen(store, raum)) return false;
    const zeiger = await store.get(STAND_ZEIGER(raum), { type: "json" });
    const kern = await store.getMetadata(kernSchluessel(raum));
    if (!zeiger || !kern) return false;
    return String(zeiger.nr) === String(stand) && zeiger.epoche === epoche
      && String(kern.metadata?.stand) === String(stand) && kern.metadata?.epoche === epoche;
  } catch {
    return false;
  }
}

/** Gibt es diesen Betrieb schon? Für die Raumanlage. */
export async function raumBelegt(store, raum) {
  /* Nicht lesbar heißt belegt: Ein beschädigter Kern ist ein Raum, den es
     gibt — „frei" würde ihn beim Anlegen überschreiben. */
  const kern = await store.getMetadata(kernSchluessel(raum)).catch(() => true);
  if (kern) return true;
  const alt = await store.getMetadata(ALT(raum)).catch(() => true);
  return !!alt;
}
