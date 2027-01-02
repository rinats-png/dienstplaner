/* ==========================================================================
   STEMPEL-INTEGRITÄT (WP-06)

   Ein Stempel ist ein Beleg. Er entsteht nur über /api/stempeln, und was
   dort einmal gespeichert ist — Beginn, Ende, Zeitpunkte, Ort, Geo-Urteil —
   ändert danach niemand mehr: keine Rolle, kein Schreibweg. Einzige Ausnahme
   ist die Löschpflicht: Die Standort-Ergebnisse (Ort, Geo-Urteil; STANDORT_FELDER)
   nimmt der Datenschutzlauf nach gruendeMonate heraus (WP-20) — die Zeiten bleiben.
   Eine davor geladene Kopie, die sie noch trägt, wird nicht abgewiesen, und die
   Felder werden nie zurückgeschrieben (A1). Eine Korrektur
   ist ein eigenes Ereignis { vorher, nachher, wer, wann, grund }, das an den
   Stempel angehängt wird (einstempeln[k].korrekturen); das Original bleibt.

   Ablage: einstempeln["personId|JJJJ-MM-TT"] =
     { start, startAm, ortStart, …, ende, endeAm, …,        Original (unveränderlich)
       markierungen, konfliktGrund,                        Kennzeichen des Servers
       korrekturen: [ { id, vorher, nachher, wer, wann, grund } ] }   nur anhängen

   Die Korrekturen liegen im Stempel selbst. Damit gelten für sie dieselben
   Sichtregeln wie für die Stempel (lib/sicht.mjs: einstempeln NUR_EIGENE für
   Beschäftigte, Schichtverantwortung und Betriebsrat — H8+, WP-43): Wer einen
   Stempel nicht sehen darf, sieht auch seine Korrekturen nicht. Dieselbe
   Monatsscherbe, dieselbe Aufbewahrungsfrist.

   Die Ist-Zeit (erfassung[k]) leitet der Server ab: beim Ausstempeln aus dem
   Original, nach einer Korrektur aus deren `nachher`. Konto, Lohn und Export
   rechnen weiter mit erfassung — dadurch sehen alle Rollen, die Ist-Daten
   bekommen, dieselbe Zahl, ohne das Korrekturereignis selbst zu bekommen.

   Prüfung beim allgemeinen Speichern (PUT /api/bestand), für jede Rolle:
   Weil Originale nie wechseln, kann eine ehrliche Kopie nur hinter dem
   gespeicherten Stand zurückliegen (Felder oder Einträge fehlen), ihm aber
   nie widersprechen. Abgewiesen (403) wird deshalb jeder Widerspruch:
     - ein Originalfeld mit anderem Wert, auf null gesetzt oder neu erfunden,
     - ein Stempel, den es gespeichert nicht gibt (nur /api/stempeln legt an),
     - ein Stempel ausdrücklich auf null gesetzt (Löschen),
     - Korrekturen, die nicht genau ein Anfang der gespeicherten sind,
     - Kennzeichen, die der Server nicht gesetzt hat,
     - eine Ist-Zeit eines gestempelten Tages, die keinem Stand entspricht,
       den der Server je hatte (Korrektur am Ereignis vorbei).
     - bei Leitung, Planung und Probierraum (sie sehen alle Stempel): ein
       weggelassener Stempel, ein weggelassenes Feld, weggelassene
       Korrekturen oder Kennzeichen — sofern der Monat seit dem Stand der
       Übermittlung unverändert ist (lib/bestand.mjs, unveraenderteScherben).
   Sonst ist ein fehlender Eintrag kein Widerspruch (veraltete oder nach
   Rolle gefilterte Kopie): Gespeichert bleibt der gespeicherte Stand —
   direkt (unveränderter Monat) oder über den Drei-Wege-Abgleich. Ausnahme: Ein Löschlauf der Leitung entfernt Stempel, deren
   Tag die Aufbewahrungsfrist (mindestens 24 Monate, § 16 Abs. 2 ArbZG)
   überschritten hat — die Löschpflicht geht vor (Art. 5 Abs. 1 lit. e DSGVO).
   ========================================================================== */

/** Kennzeichen, die nur der Server setzt; eine Kopie darf weniger tragen. */
/* F23 (a), W183: `standortGeloescht` (Tag der Löschung der Standort-Ergebnisse) setzt nur der Löschweg des Servers
   (standortloeschung.mjs, standortLoeschen; CENTRIC_LOESCHWEG_KONTROLLIERT). Ohne Schalter kommt er nicht vor. */
const KENNZEICHEN = new Set(["markierungen", "konfliktGrund", "konfliktAb", "standortGeloescht"]);
const KORREKTUREN = "korrekturen";
/** Korrekturanträge (WP-14) liegen am Stempel; geschrieben werden sie nur von den Antrags-Wegen des Servers. */
const ANTRAEGE = "antraege";
const antragFest = (x) => (objekt(x) ? { id: x.id, von: x.von, gestellt: x.gestellt, vorschlag: x.vorschlag, grund: x.grund } : x);

import { stichtage, aufbewahrungFehler, STANDORT_FELDER } from "./aufbewahrung.mjs";
import { geplanterDienst, BEGINN_GLEICH_ENDE } from "./zeiterfassung.mjs";
import { regelHinweise, pauseZuLang, uhrDauerAbweichend } from "./zeitregeln.mjs";
import { gemesseneDauerMin, dauerMinText } from "./istdaten.mjs";
import { ketteAn } from "./kette.mjs";
import { zweiterAbschnittLage } from "./schutzpruefung.mjs";
import { PRUEFSTAND } from "./pruefstand.mjs";
import { geteilterPlanDienst, konfliktUngeklaert } from "./modul-stempelabschnitt.mjs";
import { synchron, TAKT, monatsTeileMap } from "./nachgeben.mjs";
import { schreibwegPruefen } from "./zeitmodell.mjs";

/** Ein Grund sagt, warum — „ok" oder „Test" ist keiner (WP-06, B4). */
export const KORREKTUR_GRUND_MIN = 10;
export const KORREKTUR_GRUND_MAX = 500;
/** Obergrenze je Stempel und für alle Gründe zusammen: Sie schützt den Speicher, sie soll
    die nächste echte Korrektur nicht blockieren — deshalb hoch, und ab KORREKTUR_HINWEIS_AB
    meldet die Antwort der Leitung, dass dieser Stempel auffällig oft korrigiert wurde. */
export const KORREKTUREN_MAX = 200;
export const KORREKTUREN_GRUENDE_MAX = 20000;
export const KORREKTUR_HINWEIS_AB = 20;
/** Text der abgeleiteten Ist-Zeit nach einer Korrektur — ohne Grund, ohne Namen (sichtbar auch für die SV). */
export const KORRIGIERT_TEXT = "Korrektur der Stempelzeit";

const UHR = /^([01]\d|2[0-3]):[0-5]\d$/;
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const ziffer = (c) => c >= 48 && c <= 57;
/* W131 (Häppchen, lib/nachgeben.mjs): Die drei Prüfungen über alle Stempel und Ist-Zeiten sind als Schritte-Generator
   geschrieben; `yield` (ohne Wert) bietet alle TAKT Einträge eine Pause an. Die bisherigen Funktionen laufen dieselben
   Schritte ohne Pause (synchron). Statt Object.entries über die großen Sammlungen (ein langer Block bei großen Beständen) Object.keys und der Wert je Schlüssel — dieselben eigenen Schlüssel in derselben
   Reihenfolge; während der Prüfung ändert niemand die Daten. */
const MASKE = TAKT - 1;
/** Kopie wie { ...quelle }, in Schritten: dieselben eigenen Schlüssel in derselben Reihenfolge, „__proto__“ als Datenfeld. */
function* kopieSchritte(quelle) {
  const ziel = {};
  const ks = Object.keys(quelle);
  for (let i = 0; i < ks.length; i++) {
    if ((i & MASKE) === MASKE) yield;
    const k = ks[i];
    if (k === "__proto__") Object.defineProperty(ziel, k, { value: quelle[k], writable: true, enumerable: true, configurable: true });
    else ziel[k] = quelle[k];
  }
  return ziel;
}
/** Der Tag „JJJJ-MM-TT“ aus „personId|JJJJ-MM-TT“ — null ohne gültige Form. WP-48.6: ohne split/RegExp,
    gleichwertig zu  t = String(k).split("|")[1] || "";  TAG.test(t) ? t : null
    (der Teil nach dem ersten Strich ist genau zehn Zeichen in dieser Form; danach Ende oder der nächste Strich).
    Beide Fassungen vergleicht pruefungen/wp48-6-kette.test.js. */
const tagVon = (k) => {
  const s = String(k);
  const i = s.indexOf("|");
  if (i < 0 || s.length < i + 11) return null;
  if (s.length > i + 11 && s.charCodeAt(i + 11) !== 124) return null;
  const c = (n) => s.charCodeAt(i + 1 + n);
  return ziffer(c(0)) && ziffer(c(1)) && ziffer(c(2)) && ziffer(c(3)) && c(4) === 45 && ziffer(c(5)) && ziffer(c(6))
    && c(7) === 45 && ziffer(c(8)) && ziffer(c(9)) ? s.slice(i + 1, i + 11) : null;
};
/** Nur für die Prüfung (Differenzialtest WP-48.6). */
export const tagVonFuerPruefung = tagVon;

/* WP-48.6 (segmentproportionale Kette): Ein Eintrag der Übermittlung, der DASSELBE Objekt ist wie der
   gespeicherte (im Teilweg aus der Sicht des gelesenen Stands), widerspricht ihm nie — jede Feldprüfung
   unten vergliche einen Wert mit sich selbst. Ausnahme, die die Abkürzung deshalb ausschließt: Listenfelder
   (Korrekturen, Anträge, Kennzeichen), die gespeichert KEINE Liste sind — die weist der volle Weg ab, auch
   unverändert. Ergebnis gleich dem vollen Weg; abschaltbar über CENTRIC_KETTE_AUS=1 (kette.mjs). */
const LISTENFELDER = ["korrekturen", "antraege", "markierungen"];
const stempelUnveraendert = (an, e, a) => an && e === a && objekt(a)
  && LISTENFELDER.every((f) => !Object.prototype.hasOwnProperty.call(a, f) || Array.isArray(a[f]));
const ST_SAUBER = new WeakSet();
const SA_OHNE = new WeakSet();
const OBJ_SAUBER = new WeakSet();

function* alleTeilePruefen(feldObj, cache, pruefeWert) {
  const teile = monatsTeileMap(feldObj);
  if (!teile) return false;
  let z = 0;
  for (const t of teile.values()) {
    if (!Object.isFrozen(t)) return false;
    if (cache.has(t)) continue;
    const ks = Object.keys(t);
    for (let i = 0; i < ks.length; i++) {
      if ((++z & MASKE) === 0) yield;
      if (!pruefeWert(t[ks[i]])) return false;
    }
    cache.add(t);
  }
  return true;
}

/** Tage vor diesem Stichtag sind abgelaufen und dürfen der Löschpflicht weichen.
    Dieselbe Rechnung wie der Datenschutzlauf (lib/aufbewahrung.mjs, stichtage):
    Frist des Betriebs, nie kürzer als 24 Monate (§ 16 Abs. 2 ArbZG). Eine
    ungültige Fristangabe löscht nie (fail-closed): dann gibt es keinen Stichtag. */
export function loeschStichtag(m, heute) {
  if (aufbewahrungFehler(m && m.aufbewahrung)) return null;
  return stichtage(m || {}, heute).plan;
}

/** Tage vor diesem Stichtag haben ihre Standort-Ergebnisse an den Datenschutzlauf verloren (WP-20,
    Review A1): gruendeMonate, nicht die Plandatenfrist. Ungültige Fristangabe: keiner (fail-closed). */
export function standortStichtag(m, heute) {
  if (!heute || aufbewahrungFehler(m && m.aufbewahrung)) return null;
  return stichtage(m || {}, heute).standort;
}

/** Ist-Zeit-Stände, die der Server für diesen Tag je hatte (ehrliche Kopien). */
const tupel = (e) => (objekt(e) ? JSON.stringify([e.start || null, e.ende || null, !!e.bestaetigt]) : null);
function bekannteIstStaende(gespeichertE, stempel) {
  const s = new Set();
  if (objekt(gespeichertE)) s.add(tupel(gespeichertE));
  for (const k of (stempel && Array.isArray(stempel[KORREKTUREN]) ? stempel[KORREKTUREN] : [])) {
    if (k && objekt(k.vorher)) s.add(tupel(k.vorher));
    if (k && objekt(k.nachher)) s.add(tupel({ ...k.nachher, bestaetigt: true }));
  }
  return s;
}

/**
 * W78 F4: Ändert die Übermittlung die Ist-Erfassung einer Person, die die handelnde Person selbst sein kann? Gilt für
 * gestempelte und ungestempelte Tage (gewöhnliche Erfassung, Stapelbestätigung), über PUT und den Teilweg. Was die
 * eigene Person ist, entscheidet der Aufrufer (`eigen`, mit Zweitidentität über die Personalnummer). Unverändert
 * mitgeschickte Einträge und vom Datenschutzlauf gelöschte (Frist abgelaufen) sind kein Widerspruch.
 * @param {object|null} altM gespeicherter Betrieb @param {object} neuM übermittelter Betrieb
 * @param {(personId: string) => boolean} eigen @param {{heute?: string, loeschlauf?: boolean, unveraendert?: Set<string>}} [o]
 * @returns {null | {grund: string, schluessel: string}}
 */
export function selbstErfassungWiderspruch(altM, neuM, eigen, o = {}) {
  return synchron(selbstErfassungWiderspruchSchritte(altM, neuM, eigen, o));
}

/** Dieselbe Prüfung als Schritte (W131): für inHaeppchen (lib/nachgeben.mjs). */
export function* selbstErfassungWiderspruchSchritte(altM, neuM, eigen, o = {}) {
  if (!objekt(neuM) || !("erfassung" in neuM) || !objekt(neuM.erfassung) || typeof eigen !== "function") return null;
  const altE = altM && objekt(altM.erfassung) ? altM.erfassung : {};
  const nE = neuM.erfassung;
  /* W16B-1: Identische Referenz der gesamten Sammlung kann weder geänderte noch weggelassene Einträge enthalten. */
  if (nE === altE) return null;
  const stich = o.heute && altM ? loeschStichtag(altM, o.heute) : null;
  const ksE = Object.keys(nE);
  for (let i = 0; i < ksE.length; i++) {
    if ((i & MASKE) === MASKE) yield;
    const k = ksE[i], e = nE[k];
    const a = altE[k];
    /* W16B-1: e === a überspringt ohnehin vor eigen(pid) (vermeidet Personensuche auf unveränderten Zellen). */
    if (e === a) continue;
    const pipe = k.indexOf("|");
    const pid = pipe < 0 ? k : k.slice(0, pipe);
    if (!eigen(pid)) continue;
    if (gleich(e, a)) continue;
    if (!objekt(e)) {
      if (a === undefined && (e === null || e === undefined)) continue;
      if (stich && tagVon(k) && tagVon(k) < stich) continue;
    }
    return { grund: SELBSTKORREKTUR_TEXT, schluessel: k };
  }
  /* W204 (Opus R9, MITTEL): Weglassen ist Löschen — gespeicherte Einträge der eigenen Person, die im Voll-PUT fehlen, obwohl
     der Monat seit dem Stand der Übermittlung unverändert ist (wie stempelWiderspruch, weggelassenErkennbar). Abgelaufene
     (Datenschutzlauf) bleiben ausgenommen. */
  if (o.unveraendert && altM) {
    const ksA = Object.keys(altE);
    for (let i = 0; i < ksA.length; i++) {
      if ((i & MASKE) === MASKE) yield;
      const k = ksA[i];
      if (k in nE || altE[k] === null || altE[k] === undefined) continue;
      const tag = tagVon(k);
      if (!tag || (stich && tag < stich) || !o.unveraendert.has(`${altM.id}::${tag.slice(0, 7)}`)) continue;
      const pipe = k.indexOf("|");
      if (!eigen(pipe < 0 ? k : k.slice(0, pipe))) continue;
      return { grund: SELBSTKORREKTUR_TEXT, schluessel: k };
    }
  }
  return null;
}

/**
 * Widerspricht die Übermittlung eines Betriebs seinen gespeicherten Stempeln?
 * @param {object|null} altM  gespeicherter Betrieb (null: neu angelegt)
 * @param {object} neuM       übermittelter Betrieb, wie gesendet
 * @param {{loeschlauf?: boolean, heute?: string, vollSicht?: boolean, unveraendert?: Set<string>,
 *   sichtbar?: (feld: string, k: string) => boolean}} [o]  loeschlauf: Rolle darf
 *   abgelaufene Stempel löschen (Leitung/Planung); heute: Berliner Tag; sichtbar: ohne vollSicht — liest die Rolle
 *   diesen gespeicherten Schlüssel (einstempeln, erfassung)? Unsichtbares gilt als nicht vorhanden.
 * @returns {null | {grund: string, schluessel: string|null}}
 */
export function stempelWiderspruch(altM, neuM, o = {}) {
  return synchron(stempelWiderspruchSchritte(altM, neuM, o));
}

/**
 * WP-15: Ein Tag mit Selbstauskunft darf in der Übermittlung nicht ganz fehlen — sonst verschwände der Antrag ohne
 * Entscheidung. Regel wie beim gestempelten Tag: nur wer alles sieht und den Monat unverändert kennt; verfallene Tage
 * ausgenommen. Eigene Funktion, weil stempelWiderspruch gegen die Referenz von WP-48.6 verglichen wird.
 * @param {any} altM @param {any} neuM
 * @param {{heute?: string, vollSicht?: boolean, unveraendert?: Set<string>}} [o]
 * @returns {Generator<undefined, null | {grund: string, schluessel: string}, any>}
 */
export function* antragTagFehltSchritte(altM, neuM, o = {}) {
  if (!o.vollSicht || !o.unveraendert || !objekt(altM) || !objekt(altM.erfassung) || !objekt(neuM)) return null;
  const n = neuM.erfassung;
  if (n === undefined || n === altM.erfassung) return null;
  const frist = o.heute ? loeschStichtag(altM, o.heute) : null;
  const ks = Object.keys(altM.erfassung);
  for (let i = 0; i < ks.length; i++) {
    if ((i & MASKE) === MASKE) yield;
    const k = ks[i], a = altM.erfassung[k], tag = tagVon(k);
    if (!objekt(a) || a.selbstauskunft === undefined || !tag || (objekt(n) && k in n)) continue;
    if ((frist && tag < frist) || !o.unveraendert.has(`${altM.id}::${tag.slice(0, 7)}`)) continue;
    return { grund: "Selbstauskünfte (Anträge auf Ist-Zeit) lassen sich nicht über das Speichern entfernen.", schluessel: k };
  }
  return null;
}

/** Dieselbe Prüfung als Schritte (W131): für inHaeppchen (lib/nachgeben.mjs). */
export function* stempelWiderspruchSchritte(altM, neuM, o = {}) {
  if (!objekt(neuM)) return null;
  const kurz = ketteAn();                                       // WP-48.6: Abkürzungen (Vorgabe an)
  /* Existenzorakel (Folgepaket #361): Wer nicht alles sieht (o.sichtbar, nur ohne vollSicht), prüft gegen den Stand,
     den seine Sicht zeigt. Ein Stempel oder eine Ist-Zeit, die die Rolle nicht liest, gilt hier als nicht vorhanden —
     sonst unterschied der Text („nicht ändern" gegen „entstehen nur über die Stempeluhr", 403 gegen 200 mit {}), ob
     eine andere Person an einem Tag gestempelt hat. Gespeichert wird ohnehin der gespeicherte Stand (stempelSichern,
     Rechteprüfung). */
  const sichtFilter = !o.vollSicht && typeof o.sichtbar === "function" && ("einstempeln" in neuM || "erfassung" in neuM)
    ? /** @type {(feld: string, k: string) => boolean} */ (o.sichtbar) : null;
  /* Wie Object.fromEntries(Object.entries(obj).filter(([k]) => sichtFilter(feld, k))), in Schritten. */
  const nurSichtbar = function* (obj, feld) {
    if (!sichtFilter) return obj;
    const aus = {};
    const ks = Object.keys(obj);
    for (let i = 0; i < ks.length; i++) {
      if ((i & MASKE) === MASKE) yield;
      const k = ks[i];
      if (!sichtFilter(feld, k)) continue;
      if (k === "__proto__") Object.defineProperty(aus, k, { value: obj[k], writable: true, enumerable: true, configurable: true });
      else aus[k] = obj[k];
    }
    return aus;
  };
  const altS = yield* nurSichtbar(altM && objekt(altM.einstempeln) ? altM.einstempeln : {}, "einstempeln");
  const altE = yield* nurSichtbar(altM && objekt(altM.erfassung) ? altM.erfassung : {}, "erfassung");
  const stich = o.loeschlauf && o.heute && altM ? loeschStichtag(altM, o.heute) : null;
  const abgelaufen = (k) => !!stich && !!tagVon(k) && tagVon(k) < stich;
  /* Ein Stempel jenseits der Aufbewahrungsfrist, den der Datenschutzlauf schon
     gelöscht hat, steht in einer Kopie, die vor dem Lauf geladen wurde (WP-06, B1).
     Das ist kein erfundener Stempel: Er wird ignoriert, nicht abgewiesen — und
     nicht wieder gespeichert (stempelSichern). Rolle und Löschlauf spielen
     dabei keine Rolle; die Frist entscheidet. */
  const frist = o.heute && altM ? loeschStichtag(altM, o.heute) : null;
  const verfallen = (k) => !!frist && !!tagVon(k) && tagVon(k) < frist;
  /* Standort-Ergebnisse alter Tage hat der Datenschutzlauf gelöscht (WP-20, A1): Eine davor geladene Kopie
     trägt sie noch. Das ist kein Widerspruch zum Beleg — ignoriert, nicht abgewiesen, und nicht zurückgeschrieben. */
  const sStich = o.heute && altM ? standortStichtag(altM, o.heute) : null;
  const standortVerfallen = (k, f) => !!sStich && !!tagVon(k) && tagVon(k) < sStich && STANDORT_FELDER.includes(f);
  const nein = (grund, schluessel = null) => ({ grund, schluessel });
  /* Ist der Monat dieses Schlüssels seit dem Stand der Übermittlung
     unverändert (lib/bestand.mjs, unveraenderteScherben)? */
  const weggelassenErkennbar = (k) => !!(o.unveraendert && altM && tagVon(k)
    && o.unveraendert.has(`${altM.id}::${tagVon(k).slice(0, 7)}`));

  if ("einstempeln" in neuM && neuM.einstempeln !== undefined) {
    const n = neuM.einstempeln;
    if (!objekt(n)) {
      if (Object.keys(altS).length) return nein("einstempeln: Stempel lassen sich nicht ersetzen oder löschen.");
    } else if (!(kurz && n === altS && (yield* alleTeilePruefen(n, ST_SAUBER, (v) => stempelUnveraendert(true, v, v))))) {
      const ksN = Object.keys(n);
      for (let i = 0; i < ksN.length; i++) {
        if ((i & MASKE) === MASKE) yield;
        const k = ksN[i], e = n[k];
        const a = altS[k];
        if (stempelUnveraendert(kurz, e, a)) continue;               // WP-48.6: derselbe Eintrag, kein Widerspruch
        if (a === undefined) {
          if (e === null || e === undefined) continue;          // nichts da, nichts gelöscht
          if (verfallen(k)) continue;                           // vom Datenschutzlauf gelöscht (B1)
          return nein("Stempel entstehen nur über die Stempeluhr — ein neuer Stempel über das Speichern wird abgewiesen.", k);
        }
        if (!objekt(e)) {
          if (abgelaufen(k)) continue;                          // Löschlauf (Aufbewahrungsfrist)
          return nein("Ein Stempel ist ein Beleg und lässt sich nicht löschen.", k);
        }
        for (const [f, v] of Object.entries(e)) {
          if (f === KORREKTUREN) {
            const ak = Array.isArray(a[KORREKTUREN]) ? a[KORREKTUREN] : [];
            if (!Array.isArray(v) || v.length > ak.length || (o.vollSicht && weggelassenErkennbar(k) && v.length !== ak.length) || v.some((x, i) => !gleich(x, ak[i])))
              return nein("Korrekturen eines Stempels entstehen nur als Ereignis über die Stempelkorrektur.", k);
            continue;
          }
          if (f === ANTRAEGE) {
            /* Nur der unveränderliche Teil zählt: Status und Entscheidung setzt der Server
               (eine ältere Kopie trägt noch „offen“). Anträge entstehen nur über /api/korrektur-antrag. */
            const aa = Array.isArray(a[ANTRAEGE]) ? a[ANTRAEGE] : [];
            if (!Array.isArray(v) || v.length > aa.length || (o.vollSicht && weggelassenErkennbar(k) && v.length !== aa.length)
                || v.some((x, i) => !gleich(antragFest(x), antragFest(aa[i]))))
              return nein("Korrekturanträge entstehen nur über den Korrekturantrag, nicht über das Speichern.", k);
            continue;
          }
          if (f === "markierungen") {
            const am = Array.isArray(a.markierungen) ? a.markierungen : [];
            if (!Array.isArray(v) || v.some((x) => !am.includes(x))
              || (o.vollSicht && weggelassenErkennbar(k) && !gleich(v, am)))
              return nein("Kennzeichen eines Stempels setzt nur der Server.", k);
            continue;
          }
          if (KENNZEICHEN.has(f)) {
            if (!gleich(v, a[f])) return nein("Kennzeichen eines Stempels setzt nur der Server.", k);
            continue;
          }
          if (!(f in a) && standortVerfallen(k, f)) continue;     // vom Datenschutzlauf gelöscht (A1)
          /* Zweites Stempelpaar (W56 D-2): gelöschte Standort-Ergebnisse darin wie oben (A1, Review W56 Nr. 3). */
          if (f === "abschnitt2" && objekt(v) && objekt(a.abschnitt2) && standortVerfallen(k, "geoStart")
              && gleich(Object.fromEntries(Object.entries(v).filter(([g]) => !STANDORT_FELDER.includes(g) || g in a.abschnitt2)), a.abschnitt2)) continue;
          if (!(f in a) || !gleich(v, a[f]))
            return nein("Ein gestempelter Wert lässt sich nicht ändern. Korrekturen werden als eigenes Ereignis angehängt — das Original bleibt.", k);
        }
        /* Weggelassene Originalfelder: Ein Feld, das gespeichert ist, kann
           einer Kopie nur fehlen, wenn sie älter ist — nicht bei einem Eintrag
           aus einem Monat, den sie unverändert kennt. */
        if (o.vollSicht && weggelassenErkennbar(k)) {
          for (const f of Object.keys(a)) {
            if (!(f in e)) return nein("Ein gestempelter Wert lässt sich nicht löschen. Korrekturen werden als eigenes Ereignis angehängt — das Original bleibt.", k);
          }
        }
      }
      /* Weggelassene Stempel: Wer alle Stempel sieht (Leitung, Planung) und
         den Monat unverändert kennt, hat einen fehlenden Stempel gelöscht. */
      /* WP-48.6: Ist die Übermittlung dasselbe Objekt wie der gespeicherte Stand, fehlt kein Schlüssel. */
      if (o.vollSicht && !(kurz && n === altS)) {
        const ksA = Object.keys(altS);
        for (let i = 0; i < ksA.length; i++) {
          if ((i & MASKE) === MASKE) yield;
          const k = ksA[i];
          if (k in n || abgelaufen(k) || !weggelassenErkennbar(k)) continue;
          return nein("Ein Stempel ist ein Beleg und lässt sich nicht löschen.", k);
        }
      }
    }
  }

  /* WP-15 (Review 6): Der Teil `selbstauskunft` einer Ist-Erfassung ist ein Antrag mit Vier-Augen-Freigabe.
     Er entsteht nur über /api/zeit-bestaetigen, sein Status ändert sich nur über /api/selbstauskunft-entscheiden;
     über das Speichern lässt sich weder ein Antrag anlegen, noch Status/Entscheidung setzen, noch ein offener
     Antrag zu Ist machen (bestaetigt) oder der Antrag-Teil entfernen. Eine ältere Kopie mit Status „offen“ ist
     kein Verstoß (der Serverstand bleibt). */
  if ("erfassung" in neuM && objekt(neuM.erfassung)) {
    const saFest = (x) => (objekt(x) ? { id: x.id, von: x.von, gestellt: x.gestellt, vorschlag: x.vorschlag, grund: x.grund,
      wieGeplant: x.wieGeplant, abweichung: x.abweichung } : null);
    const SA_NEIN = "Selbstauskünfte (Anträge auf Ist-Zeit) entstehen nur über die Zeitbestätigung und werden nur über die Freigabe entschieden — nicht über das Speichern.";
    const nE = neuM.erfassung;
    if (!(kurz && nE === altE && (yield* alleTeilePruefen(nE, SA_OHNE, (v) => !(objekt(v) && v.selbstauskunft !== undefined))))) {
      const ksE = Object.keys(nE);
      for (let i = 0; i < ksE.length; i++) {
        if ((i & MASKE) === MASKE) yield;
        const k = ksE[i], e = nE[k];
        const a = altE[k];
        /* WP-48.6: derselbe Eintrag ohne Selbstauskunft — beide Teile fehlen, nichts zu prüfen (wie unten). */
        if (kurz && e === a && !(objekt(e) && e.selbstauskunft !== undefined)) continue;
        const asa = objekt(a) ? a.selbstauskunft : undefined, esa = objekt(e) ? e.selbstauskunft : undefined;
        if (esa === undefined && asa === undefined) continue;
        if (esa !== undefined) {
          if (!objekt(esa) || !objekt(asa) || !gleich(saFest(esa), saFest(asa))) return nein(SA_NEIN, k);
          if (esa.status !== asa.status && esa.status !== "offen") return nein(SA_NEIN, k);
          if (esa.status !== "offen" && !gleich(esa.entschieden, asa.entschieden)) return nein(SA_NEIN, k);
          if (esa.status === "offen" && esa.entschieden !== null && esa.entschieden !== undefined) return nein(SA_NEIN, k);
          if (esa.status !== "genehmigt" && objekt(e) && e.bestaetigt === true) return nein(SA_NEIN, k);
        } else if (objekt(asa) && !(objekt(e) ? false : (abgelaufen(k) || verfallen(k))) && o.vollSicht && weggelassenErkennbar(k)) {
          return nein(SA_NEIN, k);
        }
      }
    }
  }

  /* Ist-Zeit eines gestempelten Tages: nur über die Stempelkorrektur. */
  if ("erfassung" in neuM && objekt(neuM.erfassung)) {
    if (!(kurz && neuM.erfassung === altE)) {
      const nE = neuM.erfassung;
      const ksE = Object.keys(nE);
      for (let i = 0; i < ksE.length; i++) {
        if ((i & MASKE) === MASKE) yield;
        const k = ksE[i], e = nE[k];
        if (kurz && e === altE[k]) continue;                  // WP-48.6: derselbe Wert — gleich(e, a) gälte
        const stempel = altS[k];
        if (!objekt(stempel)) continue;                           // kein Stempel: gewöhnliche Erfassung
        const a = altE[k];
        if (gleich(e, a)) continue;
        if (!objekt(e)) {
          if (a === undefined && (e === null || e === undefined)) continue;
          if (abgelaufen(k)) continue;
          return nein("Die Ist-Zeit eines gestempelten Tages lässt sich nicht löschen.", k);
        }
        if (a !== undefined && !(o.vollSicht && weggelassenErkennbar(k)) && bekannteIstStaende(a, stempel).has(tupel(e))) continue;   // veraltete Kopie
        return nein("Die Ist-Zeit eines gestempelten Tages ändert nur eine Stempelkorrektur (mit Grund) — das Original bleibt.", k);
      }
      if (o.vollSicht) {
        const ksA = Object.keys(altE);
        for (let i = 0; i < ksA.length; i++) {
          if ((i & MASKE) === MASKE) yield;
          const k = ksA[i];
          if (!objekt(altS[k]) || k in neuM.erfassung || abgelaufen(k) || !weggelassenErkennbar(k)) continue;
          return nein("Die Ist-Zeit eines gestempelten Tages lässt sich nicht löschen.", k);
        }
      }
    }
  } else if ("erfassung" in neuM && neuM.erfassung !== undefined && !objekt(neuM.erfassung)) {
    if (Object.keys(altE).some((k) => objekt(altS[k]))) return nein("erfassung: gestempelte Ist-Zeiten lassen sich nicht ersetzen.");
  }
  return null;
}

/**
 * Was gespeichert wird: Stempel und die Ist-Zeiten gestempelter Tage aus dem
 * gespeicherten Stand — gleich, was die Übermittlung enthielt. Ein Löschlauf
 * (loeschlauf) darf Einträge abgelaufener Tage entfernen, die er weggelassen
 * oder auf null gesetzt hat.
 * @param {{loeschlauf?: boolean, heute?: string, vollSicht?: boolean, unveraendert?: Set<string>}} [o]
 * @returns {{mandant: object, geloescht: number, verworfen: number}}  verworfen: Einträge jenseits der Frist,
 *   die nicht mehr gespeichert sind und aus einer älteren Kopie nicht zurückkommen (B1) — Stempel und Ist-Zeiten
 */
export function stempelSichern(altM, gesendetM, zielM, o = {}) {
  return synchron(stempelSichernSchritte(altM, gesendetM, zielM, o));
}

/** Dieselbe Rechnung als Schritte (W131): für inHaeppchen (lib/nachgeben.mjs). */
export function* stempelSichernSchritte(altM, gesendetM, zielM, o = {}) {
  if (!objekt(zielM)) return { mandant: zielM, geloescht: 0, verworfen: 0 };
  const altS = altM && objekt(altM.einstempeln) ? altM.einstempeln : {};
  const altE = altM && objekt(altM.erfassung) ? altM.erfassung : {};
  if (!altM) {
    /* Neu angelegter Betrieb: Er hat noch keine Stempel. */
    return { mandant: { ...zielM, einstempeln: {} }, geloescht: 0, verworfen: 0 };
  }
  const stich = o.loeschlauf && o.heute ? loeschStichtag(altM, o.heute) : null;
  const gs = gesendetM && objekt(gesendetM.einstempeln) ? gesendetM.einstempeln : null;
  const ge = gesendetM && objekt(gesendetM.erfassung) ? gesendetM.erfassung : null;
  const weg = (sammlung, k) => {
    if (!stich || !sammlung) return false;
    if (k in sammlung && objekt(sammlung[k])) return false;
    const t = tagVon(k);                                         // WP-48.6: einmal je Schlüssel statt zweimal
    return !!t && t < stich;
  };
  /* Monate, die seit dem Stand der Übermittlung unverändert sind (oder ohne
     Abgleich geschrieben werden): Dort gilt der gespeicherte Stempel. In
     den übrigen bleibt die (geprüfte, ehrliche) Kopie stehen — dort
     entscheidet der Drei-Wege-Abgleich in lib/bestand.mjs: unverändert
     zurückgeschickt behält er den gespeicherten Monat, verändert ist es ein
     Konflikt (409). Ein Ersetzen auch dort machte jede veraltete Kopie zum
     Konflikt. */
  /* WP-48.6: Die Antwort hängt nur am Monat — je Monat einmal nachgesehen (dieselbe Menge, dieselbe Kennung). */
  const sicherJeMonat = new Map();
  const sicher = (k) => {
    if (!o.unveraendert) return true;
    const t = tagVon(k);
    if (!t) return true;
    const mon = t.slice(0, 7);
    let r = sicherJeMonat.get(mon);
    if (r === undefined) { r = o.unveraendert.has(`${altM.id}::${mon}`); sicherJeMonat.set(mon, r); }
    return r;
  };
  const altSObj = !!(altM && objekt(altM.einstempeln));
  const zielS = objekt(zielM.einstempeln) ? zielM.einstempeln : {};
  let ksSCache = null;
  const getKsS = () => (ksSCache || (ksSCache = Object.keys(altS)));
  /* W16B-3: Solange alle Schlüssel aus altS unverändert bleiben (kein gelöschter oder fremder Stempel), wird weder
     einstempeln neu kopiert noch der sStich-Durchlauf benötigt (identische Referenzen bringen keine gelöschten
     Standort-Felder zurück). Bei eigenem „__proto__"-Schlüssel bleibt der bisherige Kopierweg aktiv. */
  const altSHatProto = altSObj && Object.prototype.hasOwnProperty.call(altS, "__proto__");
  let einstempeln = altSObj && !altSHatProto ? altS : {};
  let einstempelnKopiert = !altSObj || altSHatProto;
  let hatFremdenStempel = false;
  let geloescht = 0;
  const einstempelnKopieren = function* (bis) {
    if (einstempelnKopiert) return;
    const ksS = getKsS();
    const neu = {};
    for (let j = 0; j < bis; j++) {
      if ((j & MASKE) === MASKE) yield;
      const kj = ksS[j];
      neu[kj] = altS[kj];
    }
    einstempeln = neu;
    einstempelnKopiert = true;
  };
  const altSIdentSchnell = altSObj && altS === zielS && !altSHatProto
    && (!stich || !gs || (gs === altS && (yield* alleTeilePruefen(altS, OBJ_SAUBER, objekt))));
  if (altSObj && !altSIdentSchnell && (altS !== zielS || (stich && gs) || altSHatProto)) {
    const ksS = getKsS();
    const identS = altS === zielS;
    for (let i = 0; i < ksS.length; i++) {
      if ((i & MASKE) === MASKE) yield;
      const k = ksS[i], v = altS[k];
      if (stich && gs && (gs !== altS || !objekt(v)) && weg(gs, k)) {
        if (!einstempelnKopiert) yield* einstempelnKopieren(i);
        geloescht++;
        continue;
      }
      if (identS || (Object.prototype.hasOwnProperty.call(zielS, k) && zielS[k] === v)) {
        if (einstempelnKopiert) einstempeln[k] = v;
      } else if (sicher(k)) {
        if (einstempelnKopiert) einstempeln[k] = v;
      } else {
        if (!einstempelnKopiert) yield* einstempelnKopieren(i);
        if (k in zielS) { einstempeln[k] = zielS[k]; hatFremdenStempel = true; }
      }
    }
  }
  /* Gelöschte Standort-Ergebnisse alter Tage bleiben gelöscht (A1, Datenschutz): Auch eine Kopie aus einem
     veränderten Monat bringt sie nicht zurück. Was gespeichert noch da ist, bleibt bis zum nächsten Lauf. */
  const sStich = hatFremdenStempel && o.heute ? standortStichtag(altM, o.heute) : null;
  if (sStich) {
    const ksN = Object.keys(einstempeln);
    for (let i = 0; i < ksN.length; i++) {
      if ((i & MASKE) === MASKE) yield;
      const k = ksN[i], v = einstempeln[k];
      const a = altS[k];
      if (v === a || !objekt(v)) continue;
      const t = tagVon(k);
      if (!t || t >= sStich) continue;
      const a2 = objekt(v.abschnitt2) ? v.abschnitt2 : null, aa2 = objekt(a) && objekt(a.abschnitt2) ? a.abschnitt2 : null;
      const zuviel2 = !!a2 && STANDORT_FELDER.some((f) => f in a2 && !(aa2 && f in aa2));
      if (!zuviel2 && !STANDORT_FELDER.some((f) => f in v && !(objekt(a) && f in a))) continue;
      const rest = { ...v };
      for (const f of STANDORT_FELDER) if (!(objekt(a) && f in a)) delete rest[f];
      /* Zweites Stempelpaar (W56 D-2, Review W56 Nr. 3): ebenso. */
      if (a2) { const r2 = { ...a2 }; for (const f of STANDORT_FELDER) if (!(aa2 && f in aa2)) delete r2[f]; rest.abschnitt2 = r2; }
      einstempeln[k] = rest;
    }
  }
  /* W16B-3: erfassung nur kopieren, wenn tatsächlich ein Schlüssel entfernt oder zurückgesetzt wird. */
  const zielEObj = objekt(zielM.erfassung);
  const zielE = zielEObj ? zielM.erfassung : {};
  const altEHasProto = Object.prototype.hasOwnProperty.call(altE, "__proto__");
  let erfassung = zielE;
  let kopiertE = !zielEObj;
  const stellenE = function* () {
    if (!kopiertE) {
      erfassung = yield* kopieSchritte(zielM.erfassung);
      kopiertE = true;
    }
  };
  /* Was der Datenschutzlauf gelöscht hat (jenseits der Frist, gespeichert nicht
     mehr vorhanden), schreibt eine ältere Kopie nicht zurück (B1) — weder den
     Stempel (oben: es werden nur gespeicherte übernommen) noch seine Ist-Zeit. */
  const frist = o.heute ? loeschStichtag(altM, o.heute) : null;
  let verworfen = 0;
  if (frist) {
    /* Verworfen wird unabhängig vom Modus des Datenschutzlaufs: Der Eintrag ist
       gespeichert nicht (mehr) da — gelöscht vom Lauf (Modus „an“) oder von der
       Leitung (Löschlauf in der Oberfläche) —, und die Kopie ist älter. Die
       Antwort sagt es der Leitung (hinweis in PUT /api/bestand). */
    if (zielE !== altE) {
      const ksE = Object.keys(erfassung);
      for (let i = 0; i < ksE.length; i++) {
        if ((i & MASKE) === MASKE) yield;
        const k = ksE[i];
        if (k in altE || k in altS) continue;
        const t = tagVon(k);
        if (t && t < frist) {
          yield* stellenE();
          delete erfassung[k];
          verworfen++;
        }
      }
    }
    if (gs && gs !== altS) {
      const ksG = Object.keys(gs);
      for (let i = 0; i < ksG.length; i++) {
        if ((i & MASKE) === MASKE) yield;
        const k = ksG[i];
        if (k in altS) continue;
        const t = tagVon(k);
        if (t && t < frist) verworfen++;
      }
    }
  }
  const altEIdentSchnell = altSObj && zielE === altE && !altEHasProto
    && (!stich || !ge || (ge === altE && (yield* alleTeilePruefen(altE, OBJ_SAUBER, objekt))));
  if (altSObj && !altEIdentSchnell && ((stich && ge) || zielE !== altE || altEHasProto)) {
    const ksS = getKsS();
    const identE = zielE === altE && !altEHasProto;
    for (let i = 0; i < ksS.length; i++) {
      if ((i & MASKE) === MASKE) yield;
      const k = ksS[i];
      if (stich && ge && (ge !== altE || !objekt(altE[k])) && weg(ge, k)) {
        if (k in erfassung) {
          yield* stellenE();
          delete erfassung[k];
        }
        continue;
      }
      if (identE) continue;
      if (k in altE) {
        if (k !== "__proto__" && Object.prototype.hasOwnProperty.call(erfassung, k) && erfassung[k] === altE[k]) continue;
        if (sicher(k)) { yield* stellenE(); erfassung[k] = altE[k]; }
      } else {
        if (!(k in erfassung)) continue;
        if (sicher(k)) { yield* stellenE(); delete erfassung[k]; }
      }
    }
  }
  return { mandant: { ...zielM, einstempeln, erfassung }, geloescht, verworfen };
}

/** M4 (WP-14b): Beginn gleich Ende ist als Uhrzeit zweideutig — 0 oder 24 Stunden. Die Stundenrechnung liest
    24 h; eine Korrektur oder ein Antrag mit gleicher Uhrzeit wird deshalb abgewiesen. Einzige Ausnahme: An dem
    Tag ist ein 24-Stunden-Dienst geplant (Dienstart mit Beginn = Ende) — die ausdrückliche Kennung ist der Plan. */
export { BEGINN_GLEICH_ENDE };

/**
 * Ist an diesem Tag ein 24-Stunden-Dienst geplant (Dienstart mit Beginn = Ende)? Nur dann darf eine
 * Korrektur bzw. ein Antrag Beginn = Ende nennen (M4).
 * @returns {boolean}
 */
export function geplant24Stunden(m, personId, datum) {
  const pd = geplanterDienst(m, ((m && m.personen) || []).find((p) => p && String(p.id) === String(personId)), datum);
  const da = pd ? ((m && m.dienstarten) || []).find((d) => d && String(d.id) === String(pd)) : null;
  return !!da && UHR.test(String(da.start)) && da.start === da.ende;
}

/**
 * Die Pause, mit der eine Korrektur rechnet: die genannte, sonst die zuletzt erfasste, sonst die der
 * geplanten Dienstart, sonst 0. Dieselbe Regel für Antrag und Genehmigung (WP-14b, N1).
 * @param {any} m
 * @param {string|number} personId
 * @param {string} datum
 * @param {number} [genannt]  die im Antrag bzw. in der Korrektur genannte Pause
 * @returns {number}
 */
export function pauseFuerKorrektur(m, personId, datum, genannt) {
  if (genannt !== undefined) return genannt;
  const alt = ((m && m.erfassung) || {})[`${personId}|${datum}`];
  if (objekt(alt) && alt.pause !== undefined) return alt.pause;
  const planDienst = geplanterDienst(m, ((m && m.personen) || []).find((p) => p && String(p.id) === String(personId)), datum);
  const dienstart = planDienst ? ((m && m.dienstarten) || []).find((d) => d && String(d.id) === String(planDienst)) : null;
  return (dienstart && Number(dienstart.pause)) || 0;
}

/**
 * F3 (WP-14b): Ein ZEITUMSTELLUNG-Prüffall lässt sich nicht mit denselben Uhrzeiten bestätigen — gilt für
 * Direktkorrektur, Genehmigung und schon für den Antrag (sonst bliebe er hängen).
 * @param {any} alt  aktuelle Erfassung des Tages
 * @returns {{status: number, grund: string, ausnahmeMoeglich?: boolean} | null}
 */
export function zeitumstellungSperre(alt, start, ende, stempel, datum) {
  if (!(objekt(alt) && alt.bestaetigt !== true && typeof alt.grund === "string" && alt.grund.startsWith("ZEITUMSTELLUNG"))) return null;
  const grund = "In der Nacht der Zeitumstellung ergeben diese Uhrzeiten eine andere Dauer als gestempelt. "
    + "Bitte Beginn und Ende so eintragen, dass sie die tatsächliche Arbeitszeit ergeben.";
  if (alt.start === start && alt.ende === ende) return { status: 422, grund };
  /* WP-14c (F4): Auch eine um wenige Minuten verschobene Eingabe (02:30–02:21 zählte 23:51 h) löst den Fall nicht:
     Die Uhrzeiten müssen zur gemessenen Dauer des Stempels passen (Abweichung höchstens UHR_ABWEICHUNG_MINUTEN).
     Fehlen die eindeutigen Zeitpunkte (Altstempel), lässt sich nichts messen — dann gilt nur die Sperre gegen
     dieselben Uhrzeiten (sonst gäbe es für solche Fälle keinen Ausweg). */
  const gemessen = gemesseneDauerMin(stempel);
  /* Review: Die Sperre darf eine berechtigte Korrektur nicht unmöglich machen (Nachtdienst über die Umstellung: die wahre Zeit
     passt nicht zur Uhrzeit-Dauer). Darum nur Hinweis mit Ausnahme: die Leitung (org.edit) bestätigt ausdrücklich
     (zeitumstellungAusnahme) — der Grund ist ohnehin Pflicht, das Ereignis und die Spur tragen den Vermerk. */
  if (gemessen !== null && TAG.test(String(datum || "")) && uhrDauerAbweichend(datum, start, ende, gemessen))
    return { status: 422, ausnahmeMoeglich: true, grund: `${grund} Gestempelt wurden ${dauerMinText(gemessen)}. Entspricht die Eingabe wirklich der Arbeitszeit, bestätigt die Leitung die Ausnahme ausdrücklich (zeitumstellungAusnahme).` };
  return null;
}

/* W78 F4 (ENTSCHEIDUNG-BETREIBER-2026-12-04-1500.md F4, R9 „sperren statt zählen“): Wer die eigene Zeit korrigiert oder
   einen eigenen Antrag genehmigt — dieselbe Kennung, eine zweite Identität derselben Person (Personalnummer, vom Aufrufer
   geprüft) oder ein Zugang ohne Person (kann die eigene Zeit sein) —, bekommt 403 SELBSTKORREKTUR. Den Antrag stellen
   darf jede Person; genehmigt wird er von einer anderen Person, im Ein-Personen-Betrieb nur über die Betreiberfreigabe. */
export const SELBSTKORREKTUR = "SELBSTKORREKTUR";
export const SELBSTKORREKTUR_TEXT = "Die eigene Arbeitszeit korrigiert oder genehmigt eine andere Person. "
  + "Bitte einen Korrekturantrag stellen; ihn entscheidet eine andere Person der Leitung oder Planung.";
export const SELBSTKORREKTUR_OHNE_PERSON = "Dieser Zugang ist keiner Person zugeordnet und könnte die eigene Zeit korrigieren. "
  + "Stempelkorrekturen und Genehmigungen nur aus einem persönlichen Zugang.";

/**
 * Eine Korrektur prüfen und als Ereignis anhängen.
 * @param {object} m  gespeicherter Betrieb
 * @param {{personId: string, datum: string, start: string, ende: string, grund: string, pause?: number, zeitumstellungAusnahme?: boolean, zeitumstellungGrund?: string, zweiterAbschnitt?: {start: string, ende: string} | null}} k
 * @param {{personId: string|null, name: string|null, rolle: string}} wer
 * @param {Date} jetzt
 * @param {string} id
 * @param {{antrag?: {id: string, vonPersonId: (string|number|null)}, nachWiederoeffnung?: (string|null), gleicheIdentitaet?: boolean, betreiberFreigabe?: {grund: string, notweg?: string}}} [opt]  gleicheIdentitaet: handelnde und betroffene Person sind dieselbe (Personalnummer, vom Aufrufer geprüft; W67); antrag: die Korrektur geht auf diesen Antrag zurück (WP-14); nachWiederoeffnung: Kennung der Wiederöffnung des Monats (WP-16); betreiberFreigabe: W78 F4 — Genehmigung eines Antrags im Ein-Personen-Betrieb durch den Betreiber (frischer zweiter Faktor, Grund; nur vom Server gesetzt)
 * @returns {{status: number, grund: string, code?: string} | {mandant: object, eintrag: object, erfassung: object, ereignis: object, hinweis: (string|null), hinweise: Array<{code: string, text: string}>}}
 */
export function korrekturAnhaengen(m, k, wer, jetzt, id, opt = {}) {
  const { personId, datum, start, ende } = k || {};
  const pauseRoh = k && k.pause;
  const pauseGegeben = pauseRoh !== undefined && pauseRoh !== null && String(pauseRoh) !== "";
  const pause = pauseGegeben ? Number(pauseRoh) : undefined;
  if (pauseGegeben && !(Number.isInteger(pause) && pause >= 0 && pause <= 180))
    return { status: 422, grund: "Die Pause in Minuten angeben (0 bis 180)." };
  const grund = typeof (k && k.grund) === "string" ? k.grund.trim() : "";
  if (typeof personId !== "string" && typeof personId !== "number") return { status: 400, grund: "Person fehlt." };
  if (!TAG.test(String(datum || ""))) return { status: 400, grund: "Tag fehlt oder ist ungültig (JJJJ-MM-TT)." };
  if (typeof start !== "string" || typeof ende !== "string" || !UHR.test(start) || !UHR.test(ende))
    return { status: 422, grund: "Beginn und Ende als Uhrzeit (HH:MM) angeben." };
  if (start === ende && !geplant24Stunden(m, personId, datum)) return { status: 422, grund: BEGINN_GLEICH_ENDE };
  if (grund.length < KORREKTUR_GRUND_MIN || grund.length > KORREKTUR_GRUND_MAX)
    return { status: 422, grund: `Eine Korrektur braucht einen Grund (${KORREKTUR_GRUND_MIN}–${KORREKTUR_GRUND_MAX} Zeichen).` };
  if (!(m.personen || []).some((p) => p && String(p.id) === String(personId)))
    return { status: 404, grund: "Person nicht gefunden." };
  /* W78 F4: keine Korrektur und keine Genehmigung in eigener Sache — gesperrt, nicht mehr nur gezählt (vorher W67:
     Kennzeichen selbstfreigabe/selbstfreigabeMoeglich). Ausnahme nur die Betreiberfreigabe (opt.betreiberFreigabe). */
  const betreiberFreigabe = objekt(opt.betreiberFreigabe) && typeof opt.betreiberFreigabe.grund === "string" ? opt.betreiberFreigabe : null;
  const werId = wer && wer.personId !== undefined && wer.personId !== null && String(wer.personId) !== "" ? String(wer.personId) : null;
  if (!betreiberFreigabe && (werId === null || werId === String(personId) || opt.gleicheIdentitaet === true))
    return { status: 403, code: SELBSTKORREKTUR, grund: werId === null ? SELBSTKORREKTUR_OHNE_PERSON : SELBSTKORREKTUR_TEXT };
  const schluessel = `${personId}|${datum}`;
  const stempel = (m.einstempeln || {})[schluessel];
  if (!objekt(stempel))
    return { status: 404, grund: "An diesem Tag gibt es keinen Stempel. Eine Zeit ohne Stempel trägt die Leitung in der Zeiterfassung ein." };
  /* ZEIT-B Schritt 3 (fail-closed): ein Stempel mit einem Zeitmodell, das dieser Stand nicht kennt, wird nicht angehängt. */
  const zm = schreibwegPruefen(stempel, String(datum));
  if ("code" in zm) return { status: 409, code: zm.code, grund: zm.grund };
  const bisher = Array.isArray(stempel[KORREKTUREN]) ? stempel[KORREKTUREN] : [];
  if (bisher.length >= KORREKTUREN_MAX
      || bisher.reduce((a, x) => a + String((x && x.grund) || "").length, 0) + grund.length > KORREKTUREN_GRUENDE_MAX)
    return { status: 409, grund: "Dieser Stempel ist so oft korrigiert worden, dass der Server keine weitere Korrektur mehr annimmt. "
      + "Bitte den Fall mit der Betriebsleitung klären." };
  const alt = (m.erfassung || {})[schluessel];
  /* Ein gestempelter Dienst ohne geplanten Dienst an diesem Tag (WP-13) trägt die Marke `ungeplant`.
     Altbestand (vor WP-13 als bestätigt angelegt, C5) bekommt sie mit der Prüfung durch die Leitung:
     Dann zählt der Tag — mit Prüfung und Ereignis, nicht still. */
  const planDienst = geplanterDienst(m, (m.personen || []).find((p) => p && String(p.id) === String(personId)), datum);
  const ohnePlan = !planDienst && Array.isArray(stempel.markierungen) && stempel.markierungen.includes("UNGEPLANTER_DIENST");
  const altbestandUngeplant = ohnePlan && objekt(alt) && alt.bestaetigt === true && alt.ungeplant !== true;
  const gleichePause = !pauseGegeben || (objekt(alt) && alt.pause === pause);
  /* W56 D-2: zweiter Abschnitt eines geteilten Dienstes (zweites Stempelpaar). Ohne Angabe bleibt der bisherige an der
     Ist-Zeit — er muss hinter den neuen ersten passen; angegeben ersetzt er ihn, null entfernt ihn. Nie still verworfen. */
  const z2Gegeben = !!k && Object.prototype.hasOwnProperty.call(k, "zweiterAbschnitt");
  const z2Roh = z2Gegeben ? k.zweiterAbschnitt : (objekt(alt) && objekt(alt.zweiterAbschnitt) ? alt.zweiterAbschnitt : null);
  let zweiterAbschnitt = null;
  if (z2Roh !== null && z2Roh !== undefined) {
    const z = objekt(z2Roh) ? { start: z2Roh.start, ende: z2Roh.ende } : null;
    if (!z || !zweiterAbschnittLage({ start, ende, zweiterAbschnitt: z }))
      return { status: 422, grund: z2Gegeben
        ? "Der zweite Abschnitt muss als Beginn und Ende (HH:MM) hinter dem ersten liegen, ohne Überschneidung, höchstens 24 Stunden insgesamt."
        : `Die Ist-Zeit hat einen zweiten Abschnitt (${String(z2Roh.start)}–${String(z2Roh.ende)}), der nicht hinter den ersten passt — `
          + "bitte den zweiten Abschnitt mit angeben oder entfernen." };
    /* Review W56 Nr. 5: Einen zweiten Abschnitt NEU angeben (oder ändern) nur bei wirkendem Modul und geplantem geteilten
       Dienst — wie das Stempeln (dunkel). Ein schon gespeicherter bleibt, auch nach dem Abschalten; entfernen (null) geht immer. */
    const wieBisher = objekt(alt) && objekt(alt.zweiterAbschnitt) && alt.zweiterAbschnitt.start === z.start && alt.zweiterAbschnitt.ende === z.ende;
    if (z2Gegeben && !wieBisher && !geteilterPlanDienst(m, (m.personen || []).find((p) => p && String(p.id) === String(personId)), datum))
      return { status: 422, grund: "Einen zweiten Abschnitt gibt es nur beim geteilten Dienst: Das Modul „Geteilte Dienste“ muss wirken und an dem Tag "
        + "ein geteilter Dienst geplant sein." };
    zweiterAbschnitt = z;
  }
  /* P1: Ein offener Antrag würde durch die Korrektur still verschwinden — erst entscheiden oder zurückziehen. */
  const sa = objekt(alt) && objekt(alt.selbstauskunft) ? alt.selbstauskunft : null;
  if (sa && sa.status === "offen")
    return { status: 409, grund: "Für diesen Tag liegt ein offener Antrag vor. Bitte ihn zuerst ablehnen oder zurückziehen lassen." };
  /* P1: Beim Konflikt „Ist-Zeit lag schon vor“ darf die Leitung genau diese Zeit bestätigen — sonst bliebe er stehen. */
  const konfliktOffen = konfliktUngeklaert(stempel);
  if (objekt(alt) && alt.bestaetigt && alt.start === start && alt.ende === ende && gleichePause && !altbestandUngeplant && !z2Gegeben && !konfliktOffen)
    return { status: 409, grund: "Diese Zeit ist schon so bestätigt — nichts zu korrigieren." };
  /* WP-14b (M2): Ein Stempel aus der Herbstnacht, dessen Uhrzeiten nicht zur gemessenen Dauer passen, lässt
     sich nicht „wie gestempelt" bestätigen — dieselben Uhrzeiten ergäben wieder die falsche Dauer. */
  const umstellung = zeitumstellungSperre(alt, start, ende, stempel, datum);
  const umstellungAusnahme = !!umstellung && umstellung.ausnahmeMoeglich === true && !!k && k.zeitumstellungAusnahme === true;
  if (umstellung && !umstellungAusnahme) return umstellung;
  if (umstellungAusnahme) {
    /* Die Ausnahme braucht einen eigenen Grund und gilt nie für die eigene Zeit (Vier-Augen). */
    const zg = typeof k.zeitumstellungGrund === "string" ? k.zeitumstellungGrund.trim() : "";
    if (zg.length < 10 || zg.length > KORREKTUR_GRUND_MAX)
      return { status: 422, grund: "Die Ausnahme in der Nacht der Zeitumstellung braucht einen eigenen Grund (zeitumstellungGrund, mindestens 10 Zeichen)." };
    if (wer && wer.personId !== undefined && wer.personId !== null && String(wer.personId) === String(personId))
      return { status: 422, grund: "Die Ausnahme von der Zeitumstellungs-Sperre gilt nicht für die eigene Zeit — das bestätigt eine andere Person der Leitung." };
  }

  /** @type {any} */
  const ereignis = {
    id,
    vorher: objekt(alt) ? { start: alt.start || null, ende: alt.ende || null, bestaetigt: !!alt.bestaetigt,
      ...(alt.pause !== undefined ? { pause: alt.pause } : {}), ...(objekt(alt.zweiterAbschnitt) ? { zweiterAbschnitt: alt.zweiterAbschnitt } : {}) } : null,
    nachher: { start, ende, ...(pauseGegeben ? { pause } : {}), ...(zweiterAbschnitt ? { zweiterAbschnitt } : {}) },
    wer: { personId: wer && wer.personId !== undefined ? wer.personId : null,
      name: (wer && wer.name) || null, rolle: (wer && wer.rolle) || null },
    wann: jetzt.toISOString(),
    grund,
    ...(opt.antrag ? { antrag: opt.antrag } : {}),
    /* WP-16: im wiedergeöffneten Monat die Kennung der Wiederöffnung — nachvollziehbar, dass nach einem Abschluss korrigiert wurde. */
    ...(opt.nachWiederoeffnung ? { nachWiederoeffnung: String(opt.nachWiederoeffnung) } : {}),
    /* N2 (WP-14b) / W67 R9: Kennzeichen selbstfreigabe und selbstfreigabeMoeglich tragen nur noch ältere Ereignisse
       (W78 F4: gesperrt, oben). Die Identität (Personalnummer) prüft weiter der Aufrufer (opt.gleicheIdentitaet): Diese
       Datei liegt im Importbaum des Planers, der Personalnummern nie liest (intelligence-planer-projektion.test.js). */
    /* W78 F4: Genehmigung durch den Betreiber (Ein-Personen-Betrieb) — wer (Betreiber) und wann stehen am Ereignis. */
    ...(betreiberFreigabe ? { betreiberFreigabe: { grund: String(betreiberFreigabe.grund),
      ...(typeof betreiberFreigabe.notweg === "string" ? { notweg: betreiberFreigabe.notweg } : {}) } } : {}),
    ...(umstellungAusnahme ? { zeitumstellungAusnahme: true, zeitumstellungGrund: String(k.zeitumstellungGrund).trim() } : {}),
  };
  /* Die gültige Pause: die genannte, sonst die zuletzt erfasste, sonst die der geplanten Dienstart. */
  const gueltigePause = pauseFuerKorrektur(m, personId, datum, pauseGegeben ? pause : undefined);
  /* Auflage C1: auch die übernommene Pause (zuletzt erfasste oder der Dienstart) muss kleiner sein als die neue
     Anwesenheit — gemessen an der wirklichen Dauer des Tages (Zeitumstellung, WP-14b M2). */
  if (pauseZuLang(start, ende, gueltigePause, datum, zweiterAbschnitt))
    return { status: 422, grund: `Die Pause (${gueltigePause} min) muss kürzer sein als die Anwesenheit von ${start} bis ${ende} Uhr.` };
  const hinweise = regelHinweise(m, personId, datum, { start, ende, pause: gueltigePause, ...(zweiterAbschnitt ? { zweiterAbschnitt } : {}) });
  if (hinweise.length) ereignis.hinweise = hinweise;
  const eintrag = { ...stempel, [KORREKTUREN]: [...bisher, ereignis] };
  /* Die Marke eines ungeplanten Dienstes (WP-13) bleibt: Mit ihr zählt der
     Tag nach der Bestätigung in Konto und Lohnausgabe. Ein Tag ohne Plan mit
     UNGEPLANTER_DIENST bekommt sie mit jeder Prüfung durch die Leitung —
     auch wenn die vorige Ist-Zeit sie nicht trug (DAUER_NULL, frühere
     Korrektur ohne Marke; WP-14b, M3): Sonst zählte der Tag nie. */
  const erfassung = { start, ende, bestaetigt: true, grund: KORRIGIERT_TEXT, korrigiert: true, pruefstand: PRUEFSTAND.PERSON,
    ...(pauseGegeben ? { pause } : (objekt(alt) && alt.pause !== undefined ? { pause: alt.pause } : {})),
    ...((objekt(alt) && alt.ungeplant === true) || ohnePlan ? { ungeplant: true } : {}),
    /* P1: Wer die Zeit vorher freigegeben hat, bleibt an der Ist-Zeit nachvollziehbar. */
    ...(sa && sa.status === "genehmigt" ? { selbstauskunft: sa } : {}),
    ...(zweiterAbschnitt ? { zweiterAbschnitt } : {}) };
  /* Auffällig oft korrigiert: Die Leitung bekommt es in der Antwort gesagt. */
  const hinweis = bisher.length + 1 >= KORREKTUR_HINWEIS_AB
    ? `Dieser Stempel wurde jetzt ${bisher.length + 1}-mal korrigiert — bitte prüfen, ob etwas nicht stimmt.` : null;
  return { ereignis, eintrag, erfassung, hinweis, hinweise, mandant: { ...m,
    einstempeln: { ...(m.einstempeln || {}), [schluessel]: eintrag },
    erfassung: { ...(m.erfassung || {}), [schluessel]: erfassung } } };
}

/**
 * Wiederherstellen aus einer Sicherung: Stempel gehen dabei nicht verloren
 * und kommen nicht verändert zurück. Was heute gespeichert ist, bleibt (samt
 * Korrekturen und abgeleiteter Ist-Zeit); Stempel, die nur die Sicherung hat,
 * kommen zurück (ein Löschlauf liegt nach der Regel in sicherungen.mjs nicht
 * dazwischen).
 * @returns {{mandant: object, behalten: number}}
 */
export function stempelBeiWiederherstellung(jetztM, ausSicherungM) {
  const jetztS = jetztM && objekt(jetztM.einstempeln) ? jetztM.einstempeln : {};
  const jetztE = jetztM && objekt(jetztM.erfassung) ? jetztM.erfassung : {};
  const sichS = objekt(ausSicherungM.einstempeln) ? ausSicherungM.einstempeln : {};
  const erfassung = objekt(ausSicherungM.erfassung) ? { ...ausSicherungM.erfassung } : {};
  let behalten = 0;
  for (const k of Object.keys(jetztS)) {
    if (!gleich(jetztS[k], sichS[k])) behalten++;
    if (k in jetztE) erfassung[k] = jetztE[k]; else delete erfassung[k];
  }
  return { mandant: { ...ausSicherungM, einstempeln: { ...sichS, ...jetztS }, erfassung }, behalten };
}
