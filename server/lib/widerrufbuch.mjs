/* ==========================================================================
   WIDERRUFBUCH — widerrufene und ersetzte Zugangsdaten überleben jeden Rücksprung
   (Betreiberentscheidung E-M6, 2026-11-13)

   Ein Zugangscode (konto:<Ablageschlüssel>) gilt nicht mehr, sobald er gesperrt
   (zurückgezogen, ersetzt), als Ersteinrichtungscode (OPT-1) verbraucht, als
   Erstanmeldecode OHNE Person verbraucht („belegt“, PR #281) oder mit seinem
   Raum gelöscht ist. Ein benannter Verwalterschlüssel (verwalter:<sha256>) gilt
   nicht mehr, sobald er gesperrt ist. Bis hierher stand das NUR in der Ablage
   (`gesperrt: true`). Eine Wiederherstellung einer älteren Sicherung spielte
   den Stand von vorher zurück — und mit ihm den ungesperrten Zugang.

   Deshalb liegt die Autorität AUSSERHALB der gesicherten Ablage, neben der
   Schlüsselepoche (schluesselepoche.mjs):

     W  <CENTRIC_ZUSTAND>/zugang-widerrufe.json
          { fassung, id, ids,
            eintraege: { <Ablageschlüssel eines Codes>: { am, grund } },
            verwalter: { <sha256 eines Verwalterschlüssels>: { am, grund } },
            betriebe:  { <Betriebskennung>: { am, grund, person? } },
            regime:    { <Betriebskennung>: { am, grund } },
            wiederherstellungen: [{ zeit, sicherungErstellt }], siegel }
        Nur Prüfsummen (wie die Dateinamen der Ablage), nie ein Code oder
        Schlüssel. Das Siegel ist ein HMAC über den Inhalt mit einem aus
        CENTRIC_PFEFFER abgeleiteten Schlüssel: Wer die Datei ohne Pfeffer
        verändert, kürzt oder aus einer anderen Umgebung einsetzt, fällt auf.
        `verwalter`, `regime` und `person` gehen nur ins Siegel, wenn
        belegt — ein Buch ohne sie bleibt gültig.
     A  centric/widerrufbuch:anker   { id }   (in der Ablage, mitgesichert)
        Sagt: „Zu dieser Ablage gehört ein Widerrufbuch mit dieser Kennung."
        Fehlt W, obwohl A da ist, ist der Zustand unbekannt.

   Zwei Klassen von Einträgen, bewusst getrennt (Review E-M6, Befund 1):
     Widerruf (`eintraege`, `verwalter`): Der Zugang gilt nie wieder.
     Abschluss (`betriebe`): „Die Ersteinrichtung dieses Betriebs ist
        abgeschlossen“ (PR #281, Marke `erstleitung-marke:<raum>:<mandantId>`).
        Das sperrt KEINEN Code: Ein mit Grund „angelegt“ eingelöster
        Erstanmeldecode ist danach der gewöhnliche, personengebundene Code der
        ersten Leitung. Der Abschluss stellt nach einem Rücksprung nur die
        Marke wieder her, damit kein Erstanmeldecode des Betriebs je wieder
        eine erste Leitung anlegt.
     Regime (`regime`, Kopplung E-M6 × PR #281, Review C1): „Für diesen
        Betrieb gilt das strenge Regime“ (Marke
        `erstleitung-regime:<raum>:<mandantId>`). Sperrt ebenfalls keinen
        Code; stellt nach einem Rücksprung die Regime-Marke wieder her, damit
        ein Betrieb, der einmal streng war, nie wieder unter die alten Regeln
        fällt (ein Leitungscode ohne Person bekäme dort Leitungsrechte).
     Beide Marken werden über ALLE Betriebe der Ablage nachgezogen (Bestände
     und Zugänge), nicht nur über Erstanmeldecodes (Review C2): Eine Sicherung
     von VOR dem ersten Erstanmeldecode kennt keinen; ohne Marke stellte ein
     neuer Code eine zweite erste Leitung aus. Zusätzlich fragen die
     Entscheidungsstellen in erstleitung.mjs das Buch selbst (fail-closed).

   Ein Code gilt nur, wenn W lesbar und unversehrt ist, zu A passt UND keiner
   seiner Ablageschlüssel (neu, alt, Kette `ersetztDurch` in beide Richtungen)
   darin steht. Jeder Zweifel schließt die Tür (fail-closed): Anmeldung 503,
   laufende Code-Sitzung 503, Kalenderfeed aus einem Code 503, benannter
   Verwalterschlüssel abgewiesen (der Ursprungsschlüssel CENTRIC_ADMIN hängt
   nicht am Buch).

   Reihenfolge eines Widerrufs (Review E-M6, Befund 3): ZUERST in der Ablage
   sperren und die Sitzungen beenden — der Widerruf wirkt sofort, auch wenn W
   gerade nicht schreibbar ist —, DANN W. Scheitert W, meldet der Aufrufer das
   laut („Widerruf wirksam, Widerrufbuch nicht beschrieben“, Protokoll, Zähler
   „widerrufbuch“ in /gesund); der nächste Widerruf, jeder Serverstart und jede
   Wiederherstellung mit dem Werkzeug sammeln den Eintrag aus der Ablage nach
   (einsammeln). Ein Abbruch zwischen den beiden Schreibvorgängen lässt den
   Zugang an mindestens einer Stelle gesperrt. Nur wo die Ablage den Zugang
   danach NICHT mehr kennt (Raumlöschung), steht W vorn — scheitert W dort,
   wird gesperrt statt gelöscht.

   Drei Wege halten Ablage und Buch übereinander, damit auch ein ÄLTERES Bild,
   das W nicht kennt, nichts wiederbelebt (es kennt `gesperrt`, aber nicht
   unbedingt `ersetztDurch` — Produktion 274bfa0):
     1. Widerruf: `gesperrt: true` an JEDEM Glied der Kette in der Ablage,
        dann W (mit der ganzen Kette).
     2. Nachziehen (Serverstart, Wiederherstellungswerkzeug): Jedes Konto und
        jeder Verwalterschlüssel, der in W steht, aber in der Ablage nicht
        gesperrt ist, wird gesperrt; fehlende Marken abgeschlossener Betriebe
        werden angelegt.
     3. Einsammeln: Was die Ablage gesperrt oder abgeschlossen kennt (auch aus
        einem älteren Bild, das W nicht schrieb), kommt nach W — vor jedem
        Tausch der Ablage.

   W wird nur fortgeschrieben, nie gekürzt. Ein Zugang, der einmal darin
   steht, gilt nie wieder; es gibt keinen Weg, ihn zu entsperren.
   ========================================================================== */

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, open, readFile, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { widerrufstandZuFuer, TOR_GRUND, widerrufstandRuecksprungSperren, widerrufstandRuecksprung, RUECKSPRUNG_GRUND,
  widerrufstandBuchGeschrieben, widerrufstandHinweis, widerrufstandLaufend } from "./widerrufstand-tor.mjs";
import {
  sperrmerkerMindestTage,
  VOLLZUGSNACHWEIS_JAHRE,
  SICHERHEITSPUFFER_TAGE,
  RESTORE_NEBENABLAGEN,
} from "./sicherungs-staffel.mjs";
export { RESTORE_NEBENABLAGEN, VOLLZUGSNACHWEIS_JAHRE };

export const BUCH_DATEI = "zugang-widerrufe.json";
export const ANKER_SCHLUESSEL = "widerrufbuch:anker";
/** Präfix der Marke „Erstanmeldung festgelegt“ aus PR #281 (erstleitung.mjs, erstleitungMarkeSchluessel). */
export const MARKE_PRAEFIX = "erstleitung-marke:";
/** Präfix der Regime-Marke aus PR #281 (erstleitung.mjs, erstleitungRegimeSchluessel). */
export const REGIME_PRAEFIX = "erstleitung-regime:";
/** Präfixe der Bestände in der Ablage (scherben.mjs kernSchluessel; bestand.mjs altBestandSchluessel). */
export const BESTAND_PRAEFIXE = Object.freeze(["kern:", "bestand:"]);
export const VERWALTER_PRAEFIX = "verwalter:";
/** Nachtrag (Raumlöschung bei nicht schreibbarem Buch): Codes, die die Ablage schon gelöscht hat, die aber noch ins
    Buch müssen. Liegt in der Ablage, damit Serverstart, nächster Widerruf und Wiederherstellungswerkzeug sie finden. */
export const NACHTRAG_SCHLUESSEL = "widerrufbuch:nachtrag";
const FASSUNG = 1;
const ID_FORM = /^[0-9a-f]{32}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const SCHLUESSEL_FORM = /^[A-Za-z0-9_:-]{8,160}$/;
const PERSON_FORM = /^[A-Za-z0-9_-]{0,64}$/;
const zufall = () => randomBytes(16).toString("hex");

export class WiderrufbuchFehler extends Error {
  /** @param {string} m */
  constructor(m) { super(m); this.code = "BESTAND_UNLESBAR"; }
}

/** Der Siegelschlüssel: aus dem Pfeffer abgeleitet, nie der Pfeffer selbst. */
function siegelSchluessel(pfeffer = process.env.CENTRIC_PFEFFER || "") {
  return createHash("sha256").update(`centric-widerrufbuch-v1:${pfeffer}`).digest();
}

const zeile = (v) => ({ am: String(v.am || ""), grund: String(v.grund || "") });

/** Feste Reihenfolge für das Siegel. */
function kanonisch(b) {
  const eintraege = {};
  for (const k of Object.keys(b.eintraege).sort()) eintraege[k] = zeile(b.eintraege[k]);
  const betriebe = {};
  for (const k of Object.keys(b.betriebe).sort()) {
    const v = b.betriebe[k];
    betriebe[k] = { ...zeile(v), ...(v.person ? { person: String(v.person) } : {}) };
  }
  const verwalter = {};
  for (const k of Object.keys(b.verwalter || {}).sort()) verwalter[k] = zeile(b.verwalter[k]);
  const regime = {};
  for (const k of Object.keys(b.regime || {}).sort()) regime[k] = zeile(b.regime[k]);
  return JSON.stringify({ fassung: b.fassung, id: b.id, ids: [...b.ids], eintraege, betriebe,
    ...(Object.keys(verwalter).length ? { verwalter } : {}),
    ...(Object.keys(regime).length ? { regime } : {}),
    wiederherstellungen: b.wiederherstellungen.map((w) => ({ zeit: String(w.zeit), sicherungErstellt: String(w.sicherungErstellt) })) });
}

/** @param {any} b @param {string} [pfeffer] */
export function siegelBilden(b, pfeffer) {
  return createHmac("sha256", siegelSchluessel(pfeffer)).update(kanonisch(b)).digest("hex");
}

const istMap = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Gestalt und Siegel prüfen. Wirft bei jedem Befund. */
function pruefen(o, datei, pfeffer) {
  const kaputt = (w) => new WiderrufbuchFehler(`Widerrufbuch ${datei} ${w} — kein Zugangscode gilt, bis das geklärt ist (BEREITSTELLUNG.md §5.4).`);
  if (!o || typeof o !== "object" || o.fassung !== FASSUNG || !ID_FORM.test(o.id) || !Array.isArray(o.ids)
    || !o.ids.every((i) => ID_FORM.test(i)) || !o.ids.includes(o.id)
    || !istMap(o.eintraege) || !istMap(o.betriebe) || (o.verwalter !== undefined && !istMap(o.verwalter))
    || (o.regime !== undefined && !istMap(o.regime))
    || !Array.isArray(o.wiederherstellungen) || typeof o.siegel !== "string" || !/^[0-9a-f]{64}$/.test(o.siegel))
    throw kaputt("ist beschädigt");
  for (const [k, v] of Object.entries(o.eintraege))
    if (!SCHLUESSEL_FORM.test(k) || !v || typeof v !== "object") throw kaputt("ist beschädigt");
  for (const [k, v] of Object.entries(o.betriebe))
    if (!HEX64.test(k) || !v || typeof v !== "object" || (v.person !== undefined && !PERSON_FORM.test(String(v.person))))
      throw kaputt("ist beschädigt");
  for (const [k, v] of Object.entries(o.verwalter || {}))
    if (!HEX64.test(k) || !v || typeof v !== "object") throw kaputt("ist beschädigt");
  for (const [k, v] of Object.entries(o.regime || {}))
    if (!HEX64.test(k) || !v || typeof v !== "object") throw kaputt("ist beschädigt");
  for (const w of o.wiederherstellungen) if (!w || typeof w !== "object") throw kaputt("ist beschädigt");
  const soll = Buffer.from(siegelBilden(o, pfeffer), "hex");
  if (!timingSafeEqual(soll, Buffer.from(o.siegel, "hex"))) throw kaputt("trägt ein falsches Siegel (verändert oder anderer Pfeffer)");
  if (!o.verwalter) o.verwalter = {};
  if (!o.regime) o.regime = {};
  return o;
}

/**
 * W lesen. null: Datei fehlt. Unlesbar, beschädigt, falsches Siegel: wirft.
 * @param {string} verz  Zustandsverzeichnis
 * @param {{pfeffer?: string}} [o]
 */
export async function buchLesen(verz, { pfeffer } = {}) {
  const datei = path.join(verz, BUCH_DATEI);
  let roh;
  try { roh = await readFile(datei, "utf8"); }
  catch (e) {
    if (/** @type {any} */ (e).code === "ENOENT") return null;
    throw new WiderrufbuchFehler(`Widerrufbuch nicht lesbar (${/** @type {any} */ (e).code || e}).`);
  }
  let o = null;
  try { o = JSON.parse(roh); } catch { /* unten */ }
  return pruefen(o, BUCH_DATEI, pfeffer);
}

/** Ein neues, leeres Buch (noch nicht geschrieben). */
export function buchNeu() {
  const id = zufall();
  return { fassung: FASSUNG, id, ids: [id], eintraege: {}, verwalter: {}, betriebe: {}, regime: {}, wiederherstellungen: [], siegel: "" };
}

/**
 * W atomar schreiben (Zwischendatei, fsync, Umbenennen, Verzeichnis-fsync), Dateirechte 0600.
 * @param {string} verz @param {any} b @param {{pfeffer?: string}} [o]
 */
export async function buchSchreiben(verz, b, { pfeffer } = {}) {
  const fertig = { ...b, siegel: siegelBilden(b, pfeffer) };
  if (!Object.keys(fertig.verwalter || {}).length) delete fertig.verwalter;
  if (!Object.keys(fertig.regime || {}).length) delete fertig.regime;
  try {
    await mkdir(verz, { recursive: true, mode: 0o700 });
    const ziel = path.join(verz, BUCH_DATEI);
    const tmp = `${ziel}.${process.pid}.${zufall()}.tmp`;
    const fh = await open(tmp, "wx", 0o600);
    try { await fh.writeFile(JSON.stringify(fertig)); await fh.sync(); } finally { await fh.close(); }
    try { await rename(tmp, ziel); } catch (e) { await rm(tmp, { force: true }); throw e; }
    try { const dh = await open(verz, "r"); try { await dh.sync(); } finally { await dh.close(); } } catch { /* Windows */ }
  } catch (e) {
    throw new WiderrufbuchFehler(`Widerrufbuch nicht schreibbar (${/** @type {any} */ (e).code || e}).`);
  }
  if (!fertig.verwalter) fertig.verwalter = {};
  if (!fertig.regime) fertig.regime = {};
  return fertig;
}

/** Lässt sich dieser Ablageschlüssel ins Buch eintragen? (Gestalt eines Zugangsschlüssels, wie `eintragen` sie verlangt.) */
export const eintragbar = (/** @type {any} */ s) => typeof s === "string" && SCHLUESSEL_FORM.test(s);

/** Die eintragbaren Schlüssel eines Nachtrags (Inhalt von NACHTRAG_SCHLUESSEL); alles andere: keine. */
export function nachtragSchluessel(/** @type {any} */ n) {
  return istMap(n) && istMap(n.schluessel) ? Object.keys(n.schluessel).filter(eintragbar) : [];
}

/** Einträge hinzufügen (nie entfernen). Gibt die Zahl NEUER Einträge zurück. Ein Schlüssel, der sich nicht eintragen
    lässt, wird nicht still übergangen: Der Widerruf wäre sonst nicht dauerhaft (fail-closed, der Aufrufer bricht ab). */
export function eintragen(b, schluessel, grund, am = new Date().toISOString()) {
  let neu = 0;
  for (const s of schluessel) {
    if (typeof s !== "string" || !SCHLUESSEL_FORM.test(s))
      throw new WiderrufbuchFehler("Ein Zugangsschlüssel hat eine unbekannte Form und lässt sich nicht widerrufen.");
    if (Object.hasOwn(b.eintraege, s)) continue;
    b.eintraege[s] = { am, grund: String(grund).slice(0, 40) };
    neu++;
  }
  return neu;
}

/** Verwalterschlüssel (sha256 als Hex) eintragen (nie entfernen). */
export function verwalterEintragen(b, hashes, grund, am = new Date().toISOString()) {
  if (!b.verwalter) b.verwalter = {};
  let neu = 0;
  for (const s of hashes) {
    if (typeof s !== "string" || !HEX64.test(s))
      throw new WiderrufbuchFehler("Ein Verwalterschlüssel hat eine unbekannte Form und lässt sich nicht widerrufen.");
    if (Object.hasOwn(b.verwalter, s)) continue;
    b.verwalter[s] = { am, grund: String(grund).slice(0, 40) };
    neu++;
  }
  return neu;
}

/* ---------------------------------------------------------------------------
   Ketten: Ein Code kann unter mehreren Ablageschlüsseln liegen (alter Hash ohne
   Pfeffer → `ersetztDurch` → neuer Hash). Gesperrt an einer Stelle heißt
   gesperrt an jeder — in beiden Richtungen, auch für ein älteres Bild, das der
   Kette nicht folgt.
   --------------------------------------------------------------------------- */

/**
 * Alle Ablageschlüssel, die mit einem der gegebenen über `ersetztDurch` verbunden sind (beide Richtungen).
 * @param {Record<string, any>} konten  Ablageschlüssel → Konto
 * @param {Iterable<string>} start
 */
export function kettenHuelle(konten, start) {
  const nach = new Map();
  const von = new Map();
  for (const [h, k] of Object.entries(konten || {})) {
    const z = k && typeof k.ersetztDurch === "string" && k.ersetztDurch ? k.ersetztDurch : null;
    if (!z) continue;
    nach.set(h, z);
    if (!von.has(z)) von.set(z, []);
    von.get(z).push(h);
  }
  const aus = new Set();
  const offen = [...start].filter((s) => typeof s === "string" && s);
  let schritte = 0;
  while (offen.length && schritte++ < 10000) {
    const s = /** @type {string} */ (offen.pop());
    if (aus.has(s)) continue;
    aus.add(s);
    const n = nach.get(s);
    if (n && !aus.has(n)) offen.push(n);
    for (const v of von.get(s) || []) if (!aus.has(v)) offen.push(v);
  }
  return aus;
}

const leer = (p) => p === null || p === undefined || p === "";
const gesetzt = (v) => v !== undefined && v !== null && v !== false;

/**
 * Hat die Ablage diesen Code als nicht mehr gültig vermerkt?
 *   gesperrt                          zurückgezogen, ersetzt, nach Fehlversuchen gesperrt
 *   ersteinrichtungVerbraucht         OPT-1 (zugangscode-ersteinrichtung.mjs): danach ein unbekannter Code
 *   erstleitungVerbraucht „belegt“    PR #281: verbraucht OHNE Person — gilt für die Anmeldung nicht mehr
 * NICHT: erstleitungVerbraucht „angelegt“ (mit Person) — das ist der gewöhnliche Code der ersten Leitung.
 */
export function inAblageWiderrufen(k) {
  if (!k || typeof k !== "object") return false;
  if (k.gesperrt) return true;
  if (gesetzt(k.ersteinrichtungVerbraucht)) return true;
  const v = k.erstleitungVerbraucht;
  if (!gesetzt(v)) return false;
  /* Wie erstleitungUngueltig (PR #281): verbraucht und ohne Person. „belegt“ ausdrücklich, auch falls je eine Person
     daran stünde (fail-closed). */
  return (v && typeof v === "object" && v.grund === "belegt") || leer(k.person);
}

/**
 * Die Kennung eines Betriebs im Buch: HMAC über Raum und Betriebskennung (keine Namen im Zustandsverzeichnis).
 * @param {string} raum @param {string} mandantId @param {string} [pfeffer]
 */
export function betriebsKennung(raum, mandantId, pfeffer) {
  return createHmac("sha256", siegelSchluessel(pfeffer)).update(`betrieb|${String(raum)}|${String(mandantId)}`).digest("hex");
}

/** Schlüssel der Marke aus PR #281 (erstleitung.mjs: erstleitungMarkeSchluessel) — die dokumentierte Schnittstelle. */
export const markeSchluessel = (raum, mandantId) => `${MARKE_PRAEFIX}${raum}:${mandantId}`;

/** Schlüssel der Regime-Marke aus PR #281 (erstleitung.mjs: erstleitungRegimeSchluessel). */
export const regimeSchluessel = (raum, mandantId) => `${REGIME_PRAEFIX}${raum}:${mandantId}`;

/** Aus einem Marken- (mit `praefix` auch Regime-)Schlüssel Raum und Betrieb (die Betriebskennung ist das letzte Glied). */
export function markeZerlegen(schluessel, praefix = MARKE_PRAEFIX) {
  if (typeof schluessel !== "string" || !schluessel.startsWith(praefix)) return null;
  const rest = schluessel.slice(praefix.length);
  const i = rest.lastIndexOf(":");
  if (i <= 0 || i === rest.length - 1) return null;
  return { raum: rest.slice(0, i), mandantId: rest.slice(i + 1) };
}

/** Raum und Betrieb, auf die ein Erstanmeldecode zeigt (offen oder verbraucht); sonst null. */
function erstleitungBetrieb(k) {
  if (!k || typeof k !== "object" || typeof k.bestand !== "string" || !k.bestand) return null;
  const z = istMap(k.erstleitung) ? k.erstleitung : istMap(k.erstleitungVerbraucht) ? k.erstleitungVerbraucht : null;
  if (!z) return null;
  const m = typeof z.mandantId === "string" && z.mandantId ? z.mandantId : typeof k.mandantId === "string" ? k.mandantId : null;
  return m ? { raum: k.bestand, mandantId: m } : null;
}

/**
 * Betriebe, deren Ersteinrichtung nach der Ablage abgeschlossen ist: jede Marke (PR #281) und jeder mit „angelegt“
 * eingelöste Erstanmeldecode. Mit der Personenkennung der ersten Leitung, soweit bekannt.
 * @param {Record<string, any>} konten
 * @param {Array<{raum: string, mandantId: string, personId?: string}>} marken
 */
function abgeschlosseneBetriebe(konten, marken) {
  const aus = [];
  for (const m of marken || []) aus.push({ kennung: betriebsKennung(m.raum, m.mandantId), person: m.personId || "" });
  for (const k of Object.values(konten || {})) {
    const v = k && k.erstleitungVerbraucht;
    if (!istMap(v) || v.grund !== "angelegt") continue;
    const b = erstleitungBetrieb(k);
    if (b) aus.push({ kennung: betriebsKennung(b.raum, b.mandantId), person: String(v.personId || k.person || "") });
  }
  return aus;
}

/** Betriebe als abgeschlossen eintragen (nie entfernen; eine fehlende Personenkennung wird ergänzt). Zahl der Änderungen. */
export function betriebeEintragen(b, liste, grund, am = new Date().toISOString()) {
  let neu = 0;
  for (const x of liste) {
    const { kennung, person = "" } = typeof x === "string" ? { kennung: x } : x;
    if (typeof kennung !== "string" || !HEX64.test(kennung)) continue;
    const p = PERSON_FORM.test(String(person)) ? String(person) : "";
    const da = b.betriebe[kennung];
    if (da) {
      if (!da.person && p) { b.betriebe[kennung] = { ...da, person: p }; neu++; }
      continue;
    }
    b.betriebe[kennung] = { am, grund: String(grund).slice(0, 40), ...(p ? { person: p } : {}) };
    neu++;
  }
  return neu;
}

/** Betriebe als streng (Regime) eintragen (nie entfernen). Zahl der neuen Einträge. */
export function regimeEintragen(b, kennungen, grund, am = new Date().toISOString()) {
  if (!b.regime) b.regime = {};
  let neu = 0;
  for (const kennung of kennungen) {
    if (typeof kennung !== "string" || !HEX64.test(kennung) || Object.hasOwn(b.regime, kennung)) continue;
    b.regime[kennung] = { am, grund: String(grund).slice(0, 40) };
    neu++;
  }
  return neu;
}

/**
 * Was die Ablage selbst als widerrufen oder abgeschlossen kennt (samt Kette), in das Buch übernehmen.
 * @param {any} b  Buch
 * @param {Record<string, any>} konten
 * @param {{verwalter?: Record<string, any>, marken?: Array<{raum: string, mandantId: string, personId?: string}>,
 *   regime?: Array<{raum: string, mandantId: string}>, nachtrag?: string[]}} [weitere]
 *   verwalter: sha256 → Eintrag; marken: Marken „Erstanmeldung festgelegt“ (PR #281); regime: Regime-Marken (PR #281);
 *   nachtrag: Schlüssel aus NACHTRAG_SCHLUESSEL (aus der Ablage schon gelöscht, noch nicht im Buch)
 */
export function einsammeln(b, konten, { verwalter = {}, marken = [], regime = [], nachtrag = [] } = {}) {
  const gesperrt = Object.entries(konten || {}).filter(([, k]) => inAblageWiderrufen(k)).map(([h]) => h);
  const im = new Set(Object.keys(b.eintraege));
  const huelle = kettenHuelle(konten, [...gesperrt, ...im, ...(nachtrag || []).filter(eintragbar)]);
  const v = Object.entries(verwalter || {}).filter(([h, e]) => HEX64.test(h) && e && e.gesperrt).map(([h]) => h);
  return eintragen(b, [...huelle], "aus-ablage") + verwalterEintragen(b, v, "aus-ablage")
    + betriebeEintragen(b, abgeschlosseneBetriebe(konten, marken), "aus-ablage")
    + regimeEintragen(b, (regime || []).map((r) => betriebsKennung(r.raum, r.mandantId)), "aus-ablage");
}

/**
 * Welche Konten der Ablage müssen nach dem Buch gesperrt werden? (Buch samt Kette, in der Ablage noch nicht gesperrt.)
 * @returns {string[]}
 */
export function nachzuziehen(b, konten) {
  const huelle = kettenHuelle(konten, Object.keys(b.eintraege));
  return [...huelle].filter((h) => konten[h] && !konten[h].gesperrt);
}

/** Welche Verwalterschlüssel der Ablage stehen im Buch, sind dort aber nicht gesperrt? */
export function verwalterNachzuziehen(b, verwalter) {
  return Object.keys(verwalter || {}).filter((h) => Object.hasOwn(b.verwalter || {}, h) && verwalter[h] && !verwalter[h].gesperrt);
}

/**
 * Alle Betriebe, die die Ablage kennt — Raum und Betriebskennung, keine Namen: aus jedem Zugang (Raum mit
 * Betriebskennung oder Erstanmeldevermerk), aus den Beständen (`listen`: Kern bzw. Altbestand) und aus vorhandenen
 * Marken. Review C2: Bis hierher nur aus Erstanmeldecodes — eine Sicherung von VOR dem ersten Code bekam keine Marke.
 * @param {Record<string, any>} konten
 * @param {...(Array<{raum: string, mandantId: string}>|undefined)} listen
 * @returns {Array<{raum: string, mandantId: string}>}
 */
export function bekannteBetriebe(konten, ...listen) {
  const aus = new Map();
  const dazu = (raum, mandantId) => {
    if (typeof raum !== "string" || !raum || typeof mandantId !== "string" || !mandantId) return;
    const s = JSON.stringify([raum, mandantId]);
    if (!aus.has(s)) aus.set(s, { raum, mandantId });
  };
  for (const k of Object.values(konten || {})) {
    const z = erstleitungBetrieb(k);
    if (z) dazu(z.raum, z.mandantId);
    if (istMap(k)) dazu(k.bestand, k.mandantId);
  }
  for (const l of listen) for (const x of l || []) if (x) dazu(x.raum, x.mandantId);
  return [...aus.values()];
}

/**
 * Welche Marken „Erstanmeldung festgelegt“ fehlen in der Ablage, obwohl das Buch den Betrieb als abgeschlossen kennt?
 * Gesucht wird über ALLE Betriebe der Ablage (bekannteBetriebe: Zugänge, Bestände, Marken — Review C2).
 * @param {any} b
 * @param {Record<string, any>} konten
 * @param {Array<{raum: string, mandantId: string}>} marken  vorhandene Marken
 * @param {Array<{raum: string, mandantId: string}>} [betriebe]  Betriebe aus den Beständen der Ablage
 * @param {Array<{raum: string, mandantId: string}>} [regime]  vorhandene Regime-Marken
 * @returns {Array<{schluessel: string, wert: {personId: string, am: string}}>}
 */
export function markenNachzuziehen(b, konten, marken, betriebe = [], regime = []) {
  const da = new Set((marken || []).map((m) => markeSchluessel(m.raum, m.mandantId)));
  const aus = [];
  for (const z of bekannteBetriebe(konten, betriebe, marken, regime)) {
    const s = markeSchluessel(z.raum, z.mandantId);
    if (da.has(s)) continue;
    const e = b.betriebe[betriebsKennung(z.raum, z.mandantId)];
    if (e) aus.push({ schluessel: s, wert: { personId: String(e.person || ""), am: String(e.am || "") } });
  }
  return aus;
}

/**
 * Review C1: Welche Regime-Marken fehlen in der Ablage, obwohl das Buch den Betrieb als streng kennt? Über alle
 * Betriebe der Ablage (wie oben). Wert wie bei erstleitungRegimeVermerken: { seit, durch } — keine Personenangaben.
 * @param {any} b
 * @param {Record<string, any>} konten
 * @param {Array<{raum: string, mandantId: string}>} regime  vorhandene Regime-Marken
 * @param {Array<{raum: string, mandantId: string}>} [betriebe]
 * @param {Array<{raum: string, mandantId: string}>} [marken]
 * @returns {Array<{schluessel: string, wert: {seit: string, durch: string}}>}
 */
export function regimeNachzuziehen(b, konten, regime, betriebe = [], marken = []) {
  const da = new Set((regime || []).map((m) => regimeSchluessel(m.raum, m.mandantId)));
  const aus = [];
  for (const z of bekannteBetriebe(konten, betriebe, marken, regime)) {
    const s = regimeSchluessel(z.raum, z.mandantId);
    if (da.has(s)) continue;
    const e = (b.regime || {})[betriebsKennung(z.raum, z.mandantId)];
    if (e) aus.push({ schluessel: s, wert: { seit: String(e.am || ""), durch: "widerrufbuch" } });
  }
  return aus;
}

/** Raum eines Bestandsschlüssels (Kern `kern:<raum>`, Altbestand `bestand:<raum>`); sonst null. */
export function bestandRaum(schluessel) {
  for (const p of BESTAND_PRAEFIXE)
    if (typeof schluessel === "string" && schluessel.startsWith(p) && schluessel.length > p.length) return schluessel.slice(p.length);
  return null;
}

/** Die Betriebe eines Bestands (Kern oder Altbestand); ohne lesbare Liste: keine. */
export function bestandBetriebe(raum, bestand) {
  if (!istMap(bestand) || !Array.isArray(bestand.mandanten)) return [];
  return bestand.mandanten.filter((m) => istMap(m) && typeof m.id === "string" && m.id).map((m) => ({ raum, mandantId: m.id }));
}

/** Der gesperrte Stand eines Kontos oder Verwalterschlüssels, wie ihn jede Fassung der Anwendung versteht. */
export const gesperrtesKonto = (k, durch = "widerrufbuch", am = new Date().toISOString()) =>
  ({ ...k, gesperrt: true, gesperrtAm: k && k.gesperrtAm ? k.gesperrtAm : am, gesperrtDurch: k && k.gesperrtDurch ? k.gesperrtDurch : durch });

/* ---------------------------------------------------------------------------
   Im Server: eine Reihe je Prozess, ein Zwischenspeicher nach Dateistand
   --------------------------------------------------------------------------- */

/** @type {Promise<any>} */
let reihe = Promise.resolve();
/** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
function nacheinander(fn) {
  const r = reihe.then(fn, fn);
  reihe = r.catch(() => {});
  return r;
}

/* Lage für /gesund (gesund.mjs, Prüfung „widerrufbuch“): „unklar“ — das Buch ließ sich zuletzt nicht prüfen (kein Code
   gilt); „nachtrag“ — ein Widerruf wirkt in der Ablage, steht aber noch nicht im Buch (bis zum nächsten gelungenen
   Schreiben: nächster Widerruf, Serverstart oder Wiederherstellung mit dem Werkzeug). Nur Zustände, keine Kennungen. */
const lage = { unklar: false, nachtrag: false };
/** BL-K1-15: Buch ließ sich zuletzt nicht prüfen, kein Zugangscode gilt (nur Zustand, für /gesund?detail=1 „zugangssperre“). */
export const widerrufbuchUnklar = () => lage.unklar;
/** @returns {{stufe: "ok"|"warnung", text?: string}} */
export function widerrufbuchLage() {
  /* P0: Rücksprung erkannt (widerrufstand-tor.mjs) — vor allem anderen. */
  if (widerrufstandRuecksprung()) return { stufe: "warnung", text: `${RUECKSPRUNG_GRUND}: kein Zugangscode gilt` };
  if (lage.unklar) return { stufe: "warnung", text: "Widerrufbuch nicht prüfbar: kein Zugangscode gilt (BEREITSTELLUNG.md §5.4)" };
  if (lage.nachtrag) return { stufe: "warnung", text: "Widerruf wirksam, Widerrufbuch nicht beschrieben (Nachtrag offen)" };
  /* P0 (Delta-Review a): laufende Prüfung wiederholt gescheitert — Warnung, keine Sperre. */
  const lf = widerrufstandLaufend();
  if (lf) return { stufe: "warnung", text: `Widerrufstand: ${lf} (BETRIEBSHANDBUCH.md §5.2a)` };
  /* P0 (Review R3): Hinweis ohne Sperre (Höchststand der Ablage fehlte beim Start). */
  const h = widerrufstandHinweis();
  if (h) return { stufe: "warnung", text: `Widerrufstand (Hinweis, nicht gesperrt): ${h}` };
  return { stufe: "ok" };
}
/** @template T @param {Promise<T>} p @param {{schreibt?: boolean}} [o] @returns {Promise<T>} */
async function vermerken(p, { schreibt = false } = {}) {
  try {
    const r = await p;
    lage.unklar = false;
    if (schreibt) lage.nachtrag = false;
    return r;
  } catch (e) {
    if (schreibt) lage.nachtrag = true; else lage.unklar = true;
    throw e;
  }
}

/** Nachtrag im Speicher (falls schon das Schreiben von NACHTRAG_SCHLUESSEL scheiterte): Schlüssel → Grund. */
const imSpeicher = /** @type {Map<string, string>} */ (new Map());

/** Nach gelungenem Schreiben des Buchs den eingesammelten Nachtrag abräumen (in der Reihe, also ohne Wettlauf). */
async function nachtragAbraeumen(/** @type {any} */ store, /** @type {{nachtrag: string[], nachtragDa: boolean}} */ a) {
  for (const s of a.nachtrag) imSpeicher.delete(s);
  if (a.nachtragDa) {
    try { await store.delete(NACHTRAG_SCHLUESSEL); } catch { /* bleibt stehen: harmlos, er wird erneut eingesammelt */ }
  }
}

/* --------------------------------------------------------------------------
   P0 (Betreiberentscheidung 3, 15.12.2026): Rücksprung im laufenden Betrieb. Das Buch wächst nur — fehlt einem frisch
   gelesenen, gültig gesiegelten Buch etwas, das dieser Prozess im selben Zustandsverzeichnis schon gesehen (gelesen oder
   geschrieben) hat, wurde ein älterer Stand zurückgelegt (etwa eine Handkopie). Dann gilt kein Zugang mehr, bis der
   Betreiber freigibt (widerrufstand-tor.mjs, widerrufstand.mjs); das zuletzt gesehene Buch geht als Referenz mit, damit
   nichts verloren ist. Kein Eintrag wird entfernt, nichts geschrieben.
   -------------------------------------------------------------------------- */
const CODES_ABSCHNITTE = ["eintraege", "verwalter", "betriebe", "regime"];
/** @type {{verz: string, buch: any}|null} */
let gesehen = null;

/** Einträge von `vorher`, die in `aktuell` fehlen (alle Abschnitte; andere Herkunft: alles). */
export function buchFehlend(/** @type {any} */ aktuell, /** @type {any} */ vorher) {
  if (!vorher) return 0;
  const alle = CODES_ABSCHNITTE.reduce((n, a) => n + Object.keys(vorher[a] || {}).length, 0);
  if (!aktuell || !Array.isArray(aktuell.ids) || !aktuell.ids.includes(vorher.id)) return Math.max(1, alle);
  let fehlt = 0;
  for (const a of CODES_ABSCHNITTE) for (const k of Object.keys(vorher[a] || {})) if (!Object.hasOwn(aktuell[a] || {}, k)) fehlt++;
  return fehlt;
}

function gesehenPruefen(/** @type {string} */ verz, /** @type {any} */ buch) {
  if (gesehen && gesehen.verz === verz) {
    const fehlt = buchFehlend(buch, gesehen.buch);
    if (fehlt) {
      widerrufstandRuecksprungSperren({ quelle: "laufend", buecher: [BUCH_DATEI], fehlend: fehlt, referenz: { codes: gesehen.buch } });
      throw new WiderrufbuchFehler(`${RUECKSPRUNG_GRUND}.`);
    }
  }
  gesehen = { verz, buch };
}

/** Zwischenspeicher: geprüftes Buch zum Dateistand (Größe, Zeit, Inode) und Verzeichnis. Jede Prüfung kostet ein stat. */
let zwischen = /** @type {{marke: string, buch: any}|null} */ (null);

async function verzeichnis() {
  const { zustandsVerzeichnis } = await import("./schluesselepoche.mjs");
  try { return zustandsVerzeichnis(); }
  catch (e) { throw new WiderrufbuchFehler(/** @type {Error} */ (e).message); }
}

const ankerLesen = async (store) => {
  try {
    const a = await store.get(ANKER_SCHLUESSEL, { type: "json" });
    if (a === null || a === undefined) return null;
    if (!a || !ID_FORM.test(a.id)) throw new Error("Anker beschädigt");
    return a;
  } catch (e) { throw new WiderrufbuchFehler(`Anker des Widerrufbuchs nicht lesbar (${/** @type {any} */ (e).message || e}).`); }
};

/** Alle Zugänge, Verwalterschlüssel und Marken der Ablage — streng (ein Lesefehler wirft, nie „leer“). Mit
    `betriebe` zusätzlich die Betriebe aller Bestände (nur beim Serverstart: liest jeden Kern). */
async function ablageStand(store, { betriebe: mitBetrieben = false } = {}) {
  const { alleKontenStreng } = await import("./konten.mjs");
  try {
    const konten = await alleKontenStreng(store);
    /** @type {Record<string, any>} */ const verwalter = {};
    for (const b of (await store.list({ prefix: VERWALTER_PRAEFIX })).blobs) {
      const h = b.key.slice(VERWALTER_PRAEFIX.length);
      const e = await store.get(b.key, { type: "json" });
      if (e && HEX64.test(h)) verwalter[h] = e;
    }
    const marken = [];
    for (const b of (await store.list({ prefix: MARKE_PRAEFIX })).blobs) {
      const z = markeZerlegen(b.key);
      if (!z) continue;
      const m = await store.get(b.key, { type: "json" });
      if (m === null || m === undefined) continue;
      marken.push({ ...z, personId: istMap(m) && typeof m.personId === "string" ? m.personId : "" });
    }
    /** @type {Array<{raum: string, mandantId: string}>} */ const regime = [];
    for (const b of (await store.list({ prefix: REGIME_PRAEFIX })).blobs) {
      const z = markeZerlegen(b.key, REGIME_PRAEFIX);
      if (!z) continue;
      const m = await store.get(b.key, { type: "json" });
      if (m !== null && m !== undefined) regime.push(z);
    }
    /** @type {Array<{raum: string, mandantId: string}>} */ const betriebe = [];
    if (mitBetrieben) {
      /* Review PR #281 (LOW): Ein einzelner unlesbarer Bestand darf den Serverstart nicht kippen — sonst sperrt er auch
         die widerrufenen Codes aller ANDEREN Betriebe nicht nach. Übersprungen wird nur dieser Blob (mit Warnung, ohne
         Inhalt und ohne Fehlertext, der Inhalt zitieren könnte); dessen Betriebe fehlen dann nur als Quelle für das
         Nachziehen der Marken. Das Auflisten selbst und das Buch bleiben streng (fail-closed). */
      for (const p of BESTAND_PRAEFIXE)
        for (const b of (await store.list({ prefix: p })).blobs) {
          const raum = bestandRaum(b.key);
          if (!raum) continue;
          let bestand;
          try { bestand = await store.get(b.key, { type: "json" }); }
          catch (e) {
            const art = /** @type {any} */ (e)?.code || /** @type {any} */ (e)?.name || "Fehler";
            console.warn(`Widerrufbuch: Bestand ${b.key} beim Serverstart nicht lesbar (${art}) — übersprungen, die übrigen werden nachgezogen.`);
            continue;
          }
          betriebe.push(...bestandBetriebe(raum, bestand));
        }
    }
    const n = await store.get(NACHTRAG_SCHLUESSEL, { type: "json" });
    const nachtrag = [...new Set([...nachtragSchluessel(n), ...imSpeicher.keys()])];
    return { konten, verwalter, marken, regime, betriebe, nachtrag, nachtragDa: n !== null && n !== undefined };
  } catch (e) { throw new WiderrufbuchFehler(`Zugänge nicht lesbar (${/** @type {any} */ (e).message || e}).`); }
}

/**
 * Den gültigen Stand feststellen (in der Reihe). Legt beim allerersten Mal das Buch an (eingesammelt aus der Ablage).
 * Wirft WiderrufbuchFehler bei unbekanntem Zustand.
 */
async function standJetzt(store) {
  const verz = await verzeichnis();
  const buch = await buchLesen(verz);
  const anker = await ankerLesen(store);
  if (buch) {
    if (anker && !buch.ids.includes(anker.id))
      throw new WiderrufbuchFehler("Widerrufbuch gehört nicht zu dieser Ablage (Kennung des Ankers unbekannt).");
    gesehenPruefen(verz, buch);
    if (!anker) await store.setJSON(ANKER_SCHLUESSEL, { id: buch.id });
    return buch;
  }
  if (anker) throw new WiderrufbuchFehler("Widerrufbuch fehlt, obwohl die Ablage eines kennt.");
  /* Erstes Mal (Einführung, oder Ablage ohne je ein Buch): aus der Ablage einsammeln, dann den Anker setzen. */
  const neu = buchNeu();
  const a = await ablageStand(store);
  einsammeln(neu, a.konten, a);
  const geschrieben = await buchSchreiben(verz, neu);
  await store.setJSON(ANKER_SCHLUESSEL, { id: geschrieben.id });
  gesehen = { verz, buch: geschrieben };
  widerrufstandBuchGeschrieben();
  return geschrieben;
}

async function markeVon() {
  const verz = await verzeichnis();
  try {
    const st = await stat(path.join(verz, BUCH_DATEI));
    return `${verz}|${st.size}|${st.mtimeMs}|${st.ino}`;
  } catch { return null; }
}

/**
 * Das geprüfte Buch (mit Zwischenspeicher). Wirft WiderrufbuchFehler.
 * @param {any} store  die Ablage `centric`
 */
export async function buchGeprueft(store) {
  const m = await markeVon();
  if (m && zwischen && zwischen.marke === m) return zwischen.buch;
  return vermerken(nacheinander(async () => {
    const buch = await standJetzt(store);
    const marke = await markeVon();
    zwischen = marke ? { marke, buch } : null;
    return buch;
  }));
}

/**
 * Steht einer dieser Ablageschlüssel im Buch? Wirft bei unbekanntem Zustand (fail-closed: der Aufrufer weist ab), auch
 * wenn der Widerrufstand für `raum` nicht angewandt ist (widerrufstand-tor.mjs; ohne Angabe: sobald irgendein Raum
 * gesperrt ist) — außer für den eigenen Zugang des Betreibers.
 * @param {any} store
 * @param {Array<string|null|undefined>} schluessel
 * @param {{betreiber?: boolean, raum?: unknown}} [o]
 */
export async function istWiderrufen(store, schluessel, { betreiber = false, raum = undefined } = {}) {
  if (!betreiber && widerrufstandZuFuer(raum)) throw new WiderrufbuchFehler(`${TOR_GRUND}.`);
  const b = await buchGeprueft(store);
  return schluessel.some((s) => typeof s === "string" && s && Object.hasOwn(b.eintraege, s));
}

/**
 * Rein lesende Prüfung gegen das Widerrufbuch für Offline-Werkzeuge (WR-4, 2FA-Reset, --dry-run):
 * schreibt niemals Dateien oder Anker, weist beschädigte oder fehlende Bücher (bei vorhandenem Anker)
 * fail-closed ab und berücksichtigt `verz`, `CENTRIC_ZUSTAND`, Nachtrag sowie `ersetztDurch`-Ketten.
 * @param {any} store
 * @param {Array<string|null|undefined>} schluessel
 * @param {{verz?: string, pfeffer?: string}} [o]
 * @returns {Promise<boolean>}
 */
export async function istWiderrufenLesend(store, schluessel, { verz = undefined, pfeffer = undefined } = {}) {
  const buecher = [];
  if (typeof verz === "string" && verz.trim()) {
    const b = await buchLesen(verz, { pfeffer });
    if (b) buecher.push(b);
  }
  let zVerz = null;
  try { zVerz = await verzeichnis(); }
  catch (e) { if (!verz) throw e; }
  if (zVerz && zVerz !== verz) {
    const b = await buchLesen(zVerz, { pfeffer });
    if (b) buecher.push(b);
  }
  const anker = await ankerLesen(store);
  if (anker && !buecher.some((b) => b.ids.includes(anker.id)))
    throw new WiderrufbuchFehler("Widerrufbuch fehlt oder gehört nicht zu dieser Ablage.");
  const n = await store.get(NACHTRAG_SCHLUESSEL, { type: "json" }).catch((e) => {
    throw new WiderrufbuchFehler(`Nachtrag nicht lesbar (${/** @type {any} */ (e).message || e}).`);
  });
  const gesperrt = new Set(nachtragSchluessel(n));
  for (const b of buecher) for (const k of Object.keys(b.eintraege)) gesperrt.add(k);
  if (!gesperrt.size) return false;
  const kandidaten = schluessel.filter((s) => typeof s === "string" && s);
  if (!kandidaten.length) return false;
  if (kandidaten.some((s) => gesperrt.has(/** @type {string} */ (s)))) return true;
  const { alleKontenStreng } = await import("./konten.mjs");
  const konten = await alleKontenStreng(store).catch((e) => {
    throw new WiderrufbuchFehler(`Zugänge nicht lesbar (${/** @type {any} */ (e).message || e}).`);
  });
  const huelle = kettenHuelle(konten, gesperrt);
  return kandidaten.some((s) => huelle.has(/** @type {string} */ (s)));
}

/**
 * Steht dieser Verwalterschlüssel (sha256 als Hex) im Buch? Wirft bei unbekanntem Zustand.
 * @param {any} store @param {string} hash
 */
export async function verwalterWiderrufen(store, hash) {
  const b = await buchGeprueft(store);
  return typeof hash === "string" && Object.hasOwn(b.verwalter || {}, hash);
}

/** Buch fortschreiben: frischer Stand, einsammeln (Nachtrag früherer Fehlschläge), ändern, schreiben. In der Reihe. */
function fortschreiben(store, aendern) {
  return vermerken(nacheinander(async () => {
    const verz = await verzeichnis();
    const b = structuredClone(await standJetzt(store));
    const a = await ablageStand(store);
    const n = einsammeln(b, a.konten, a);
    const erg = aendern(b, a);
    if (n || erg.geaendert) {
      const geschrieben = await buchSchreiben(verz, b);
      gesehen = { verz, buch: geschrieben };
      widerrufstandBuchGeschrieben();
      const marke = await markeVon();
      zwischen = marke ? { marke, buch: geschrieben } : null;
    }
    await nachtragAbraeumen(store, a);
    return erg.wert;
  }), { schreibt: true });
}

/**
 * Codes ins Buch (samt Kette). Der Aufrufer hat sie in der Ablage SCHON gesperrt (oder sperrt sie, wenn das hier
 * wirft). Sammelt zugleich alles ein, was die Ablage gesperrt kennt — ein früher gescheiterter Eintrag wird so
 * nachgeholt. Wirft WiderrufbuchFehler, wenn das Buch nicht geschrieben werden kann.
 * @param {any} store
 * @param {string[]} schluessel
 * @param {string} grund
 * @returns {Promise<string[]>}  alle Ablageschlüssel der Kette
 */
export function widerrufen(store, schluessel, grund) {
  return fortschreiben(store, (b, a) => {
    const huelle = kettenHuelle(a.konten, schluessel);
    return { geaendert: eintragen(b, [...huelle], grund) > 0, wert: [...huelle] };
  });
}

/**
 * Verwalterschlüssel (sha256 als Hex) ins Buch. Sie sind in der Ablage schon gesperrt (verwalter.mjs, verwalterSperren).
 * @param {any} store @param {string[]} hashes @param {string} grund
 */
export function verwalterInsBuch(store, hashes, grund) {
  return fortschreiben(store, (b) => ({ geaendert: verwalterEintragen(b, hashes, grund) > 0, wert: hashes.length }));
}

/* ---------------------------------------------------------------------------
   Schnittstelle für den Erstanmeldecode (PR #281, erstleitung.mjs) — dort gerufen (Kopplungsrunde E-M6 × #281:
   erstleitungEinloesen, erstleitungRegimeVermerken; gelesen von erstleitungStreng, erstleitungEingerichtet).
   Verbindliche Abgrenzung (Review E-M6, Befund 1):
     „angelegt“ (Code an die neue erste Leitung gebunden): KEIN Widerruf. Nur
          await ersteinrichtungAbschliessen(store, raum, mandantId, personId)
        NACH dem Anlegen der Marke `erstleitung-marke:<raum>:<mandantId>`. Der Code bleibt der gewöhnliche Code der
        ersten Leitung; das Buch hält nur fest, dass der Betrieb eingerichtet ist, und legt die Marke nach einem
        Rücksprung wieder an (Serverstart, Wiederherstellungswerkzeug).
     „belegt“ (verbraucht ohne Person): Widerruf. NACH dem Verbrauchen in der Ablage:
          await widerrufen(store, [schluessel], "erstleitung-belegt")
     Scheitert einer dieser Aufrufe, bleibt der Schritt in der Ablage gültig (die Ablage ist ab dann sicher: Marke
     gesetzt bzw. Code verbraucht); der nächste Widerruf, Serverstart oder die Wiederherstellung sammeln ihn ein.
     Ohne diese Aufrufe gilt dasselbe — nur später: Eine Wiederherstellung per Verzeichniskopie OHNE Werkzeug und
     ohne Serverstart dazwischen verlöre einen Abschluss, der noch nicht eingesammelt war.
   --------------------------------------------------------------------------- */

/**
 * Die Ersteinrichtung eines Betriebs als abgeschlossen festhalten — außerhalb der Ablage, überlebt jede Wiederherstellung.
 * Sperrt keinen Code.
 * @param {any} store @param {string} raum @param {string} mandantId @param {string} [personId]  erste Leitung
 */
export function ersteinrichtungAbschliessen(store, raum, mandantId, personId = "") {
  if (typeof raum !== "string" || !raum || typeof mandantId !== "string" || !mandantId)
    return Promise.reject(new WiderrufbuchFehler("Betrieb für den Abschluss der Ersteinrichtung unklar."));
  return fortschreiben(store, (b) => ({
    geaendert: betriebeEintragen(b, [{ kennung: betriebsKennung(raum, mandantId), person: String(personId || "") }], "erstleitung") > 0,
    wert: undefined }));
}

/**
 * Review C1: Das strenge Regime eines Betriebs festhalten — außerhalb der Ablage, überlebt jede Wiederherstellung.
 * NACH dem Anlegen der Regime-Marke zu rufen (erstleitung.mjs, erstleitungRegimeVermerken). Sperrt keinen Code.
 * @param {any} store @param {string} raum @param {string} mandantId
 */
export function regimeFesthalten(store, raum, mandantId) {
  if (typeof raum !== "string" || !raum || typeof mandantId !== "string" || !mandantId)
    return Promise.reject(new WiderrufbuchFehler("Betrieb für das Regime unklar."));
  return fortschreiben(store, (b) => ({
    geaendert: regimeEintragen(b, [betriebsKennung(raum, mandantId)], "erstleitung-regime") > 0, wert: undefined }));
}

/**
 * Steht das strenge Regime dieses Betriebs im Buch? Wirft bei unbekanntem Zustand (der Aufrufer entscheidet: streng).
 * @param {any} store @param {string} raum @param {string} mandantId
 */
export async function regimeImBuch(store, raum, mandantId) {
  const b = await buchGeprueft(store);
  return Object.hasOwn(b.regime || {}, betriebsKennung(raum, mandantId));
}

/**
 * Der Abschluss der Ersteinrichtung nach dem Buch: { person, am } oder null. Wirft bei unbekanntem Zustand.
 * @param {any} store @param {string} raum @param {string} mandantId
 * @returns {Promise<{person: string, am: string}|null>}
 */
export async function ersteinrichtungImBuch(store, raum, mandantId) {
  const b = await buchGeprueft(store);
  const e = b.betriebe[betriebsKennung(raum, mandantId)];
  return e ? { person: String(e.person || ""), am: String(e.am || "") } : null;
}

/**
 * Ist die Ersteinrichtung dieses Betriebs abgeschlossen (nach dem Buch)? Wirft bei unbekanntem Zustand.
 * @param {any} store @param {string} raum @param {string} mandantId
 */
export async function ersteinrichtungAbgeschlossen(store, raum, mandantId) {
  const b = await buchGeprueft(store);
  return Object.hasOwn(b.betriebe, betriebsKennung(raum, mandantId));
}

/**
 * Beim Serverstart: Stand feststellen, aus der Ablage einsammeln, Buch in die Ablage nachziehen (Codes, Verwalter-
 * schlüssel, Marken). Wirft WiderrufbuchFehler — dann ist der Zustand unbekannt und jede Prüfung schließt die Tür.
 * @param {any} store
 */
export async function widerrufbuchStart(store) {
  return vermerken(nacheinander(async () => {
    const verz = await verzeichnis();
    const b = structuredClone(await standJetzt(store));
    const a = await ablageStand(store, { betriebe: true });
    const eingesammelt = einsammeln(b, a.konten, a);
    const geschrieben = eingesammelt ? await buchSchreiben(verz, b) : b;
    gesehen = { verz, buch: geschrieben };
    widerrufstandBuchGeschrieben();
    const marke = await markeVon();
    zwischen = marke ? { marke, buch: geschrieben } : null;
    await nachtragAbraeumen(store, a);
    const { kontoSchreiben } = await import("./konten.mjs");
    const offen = nachzuziehen(geschrieben, a.konten);
    for (const h of offen) await kontoSchreiben(store, h, gesperrtesKonto(a.konten[h]));
    const vOffen = verwalterNachzuziehen(geschrieben, a.verwalter);
    for (const h of vOffen) await store.setJSON(`${VERWALTER_PRAEFIX}${h}`, gesperrtesKonto(a.verwalter[h]));
    const mOffen = markenNachzuziehen(geschrieben, a.konten, a.marken, a.betriebe, a.regime);
    for (const m of mOffen) await store.setJSONWennNeu(m.schluessel, m.wert);
    /* Review C1: Regime-Marken, die ein Rücksprung der Ablage verloren hat. */
    const rOffen = regimeNachzuziehen(geschrieben, a.konten, a.regime, a.betriebe, a.marken);
    for (const m of rOffen) await store.setJSONWennNeu(m.schluessel, m.wert);
    return { eingesammelt, nachgezogen: offen.length + vOffen.length, marken: mOffen.length, regime: rOffen.length,
      eintraege: Object.keys(geschrieben.eintraege).length + Object.keys(geschrieben.verwalter || {}).length };
  }), { schreibt: true });
}

/**
 * Codes, die die Ablage schon GELÖSCHT hat (Raumlöschung), deren Eintrag ins Buch aber scheiterte: als Nachtrag
 * festhalten — im Speicher und in der Ablage (NACHTRAG_SCHLUESSEL). Der nächste Widerruf, der Serverstart und das
 * Wiederherstellungswerkzeug (vor dem Tausch) tragen sie ein; bis dahin meldet /gesund „Nachtrag offen“. In der Reihe,
 * damit gleichzeitige Löschungen einander nichts überschreiben. Wirft, wenn die Ablage nicht schreibbar ist (dann hält
 * der Speicher den Nachtrag bis zum nächsten gelungenen Schreiben des Buchs).
 * @param {any} store @param {string[]} schluessel @param {string} grund @returns {Promise<number>}
 */
export function nachtragAufnehmen(store, schluessel, grund) {
  const liste = [...new Set(schluessel)].filter(eintragbar);
  if (!liste.length) return Promise.resolve(0);
  for (const s of liste) if (!imSpeicher.has(s)) imSpeicher.set(s, String(grund).slice(0, 40));
  lage.nachtrag = true;
  return nacheinander(async () => {
    const alt = await store.get(NACHTRAG_SCHLUESSEL, { type: "json" });
    /** @type {Record<string, any>} */ const m = istMap(alt) && istMap(alt.schluessel) ? { ...alt.schluessel } : {};
    const am = new Date().toISOString();
    for (const s of liste) if (!Object.hasOwn(m, s)) m[s] = { am, grund: String(grund).slice(0, 40) };
    await store.setJSON(NACHTRAG_SCHLUESSEL, { schluessel: m });
    return liste.length;
  });
}

/** Nur für Prüfungen: Zwischenspeicher leeren. */
export function widerrufbuchVergessen() { zwischen = null; gesehen = null; lage.unklar = false; lage.nachtrag = false; imSpeicher.clear(); }

/** Ein gescheiterter Bucheintrag eines Aufrufers (z. B. verwalterSperren), der die Ablage schon gesperrt hat. */
export function nachtragVermerken() { lage.nachtrag = true; }

/* --------------------------------------------------------------------------
   S-9 Block 6.3 / 6.4 — Aufbewahrungsmetadaten & Marker-Bewertung

   Widerrufe bleiben wirksam, solange irgendein betroffener Zugangscode,
   Verwalterschlüssel oder Token noch nutzbar oder aus einer Sicherung
   wiederherstellbar sein könnte. Das Buch selbst ist strikt append-only;
   die folgende Funktion bewertet rein lesend und gibt niemals Kennungen
   oder Geheimnisse aus.
   -------------------------------------------------------------------------- */

export const WIDERRUFBUCH_AUFBEWAHRUNG = Object.freeze({
  widerrufGiltSolangeNutzbarOderWiederherstellbar: true,
  sperrmerkerPufferTage: SICHERHEITSPUFFER_TAGE,
  vollzugsnachweisJahre: VOLLZUGSNACHWEIS_JAHRE,
  erforderlichkeitsPruefung: true,
  hashkettenRegel: "nur-praefix-mit-checkpoint",
  mitteEntfernenErlaubt: false,
  automatischesKuerzenErlaubt: false,
  nebenablagen: RESTORE_NEBENABLAGEN,
});

const WB_TAG_MS = 24 * 60 * 60 * 1000;

function istNebenablageKey(schluessel) {
  if (typeof schluessel !== "string") return false;
  return RESTORE_NEBENABLAGEN.some((muster) => {
    const praefix = muster.endsWith("*") ? muster.slice(0, -1) : muster;
    return schluessel.startsWith(praefix);
  });
}

function dreiJahresFristErreicht(iso, jetztMs) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  if (!m) return false;
  const ablaufMs = Date.UTC(Number(m[1]) + VOLLZUGSNACHWEIS_JAHRE, Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(ablaufMs) && jetztMs >= ablaufMs;
}

/**
 * Reine Bewertung der Widerrufbuch-Marker (verändert nichts, gibt keine Schlüsselwerte zurück).
 * - Betriebs- und Regime-Marker (`betriebe`, `regime`) werden niemals zur Entfernung freigegeben.
 * - Zugangs- und Verwalter-Widerrufe bleiben wirksam, solange der Zugang/Token nutzbar oder
 *   wiederherstellbar sein könnte oder Sicherungsauslauf + 30 Tage Puffer nicht belegt sind.
 * - OP-09-Nebenablagen (`RESTORE_NEBENABLAGEN`) bleiben immer geschützt.
 *
 * @param {any} buch
 * @param {{
 *   belegteAuslaufTage?: number|null,
 *   acronisBestaetigt?: boolean,
 *   zugangPotenziellNutzbar?: boolean,
 *   aktiveZugaenge?: Iterable<string>,
 *   aktiveTokens?: Iterable<string>,
 *   jetzt?: Date|string,
 *   nichtKettenMetadaten?: Array<{ schluessel: string, erstelltAm: string, istNachweis?: boolean }>,
 * }} [optionen]
 */
export function widerrufbuchMarkerBewertung(buch, {
  belegteAuslaufTage = null,
  acronisBestaetigt = false,
  zugangPotenziellNutzbar = true,
  aktiveZugaenge = [],
  aktiveTokens = [],
  jetzt = new Date(),
  nichtKettenMetadaten = [],
} = {}) {
  const jetztMs = jetzt instanceof Date ? jetzt.getTime() : Date.parse(String(jetzt || ""));
  const blockiertDurch = [];
  const sperrmerkerTage = acronisBestaetigt === true ? sperrmerkerMindestTage(belegteAuslaufTage) : null;

  if (!istMap(buch) || !istMap(buch.eintraege)) blockiertDurch.push("buch_ungueltig");
  if (!Number.isFinite(jetztMs)) blockiertDurch.push("zeitbasis_ungueltig");
  if (acronisBestaetigt !== true || sperrmerkerTage === null) {
    blockiertDurch.push("sicherung_auslauf_unbelegt");
  }
  if (zugangPotenziellNutzbar !== false) {
    blockiertDurch.push("zugang_oder_token_potenziell_nutzbar");
  }

  const aktivSet = new Set([
    ...[...(aktiveZugaenge || [])].filter((x) => typeof x === "string"),
    ...[...(aktiveTokens || [])].filter((x) => typeof x === "string"),
  ]);

  let behaltenZugaenge = 0;
  let pruefbarZugaenge = 0;
  let behaltenVerwalter = 0;
  let pruefbarVerwalter = 0;
  const dauerhaftBetriebe = istMap(buch?.betriebe) ? Object.keys(buch.betriebe).length : 0;
  const dauerhaftRegime = istMap(buch?.regime) ? Object.keys(buch.regime).length : 0;

  const kannBewerten = istMap(buch) && Number.isFinite(jetztMs) && sperrmerkerTage !== null && zugangPotenziellNutzbar === false;
  for (const [k, v] of Object.entries(istMap(buch?.eintraege) ? buch.eintraege : {})) {
    const ms = Date.parse(String(v?.am || ""));
    const abgelaufen = kannBewerten && !aktivSet.has(k) && Number.isFinite(ms) && ((jetztMs - ms) / WB_TAG_MS) >= sperrmerkerTage;
    if (abgelaufen) pruefbarZugaenge += 1;
    else behaltenZugaenge += 1;
  }
  for (const [k, v] of Object.entries(istMap(buch?.verwalter) ? buch.verwalter : {})) {
    const ms = Date.parse(String(v?.am || ""));
    const abgelaufen = kannBewerten && !aktivSet.has(k) && Number.isFinite(ms) && ((jetztMs - ms) / WB_TAG_MS) >= sperrmerkerTage;
    if (abgelaufen) pruefbarVerwalter += 1;
    else behaltenVerwalter += 1;
  }

  const geschuetzteNebenablagen = [];
  const entfernbareMetadaten = [];
  for (const m of Array.isArray(nichtKettenMetadaten) ? nichtKettenMetadaten : []) {
    if (!istMap(m) || typeof m.schluessel !== "string") continue;
    if (istNebenablageKey(m.schluessel)) {
      geschuetzteNebenablagen.push(m.schluessel);
      continue;
    }
    if (!Number.isFinite(jetztMs) || sperrmerkerTage === null) continue;
    const ms = Date.parse(String(m.erstelltAm || ""));
    if (!Number.isFinite(ms) || ((jetztMs - ms) / WB_TAG_MS) < sperrmerkerTage) continue;
    if (m.istNachweis === true && !dreiJahresFristErreicht(m.erstelltAm, jetztMs)) continue;
    entfernbareMetadaten.push({
      schluessel: m.schluessel,
      erforderlichkeitsPruefung: true,
    });
  }

  return {
    automatischAusfuehren: false,
    darfEntfernen: false,
    mitteGeloescht: 0,
    erforderlichkeitsPruefung: true,
    vollzugsnachweisJahre: VOLLZUGSNACHWEIS_JAHRE,
    sperrmerkerMindestTage: sperrmerkerTage,
    blockiertDurch: [...new Set(blockiertDurch)],
    zugaenge: { behalten: behaltenZugaenge, pruefbarNachFreigabe: pruefbarZugaenge },
    verwalter: { behalten: behaltenVerwalter, pruefbarNachFreigabe: pruefbarVerwalter },
    dauerhaftGeschuetzt: { betriebe: dauerhaftBetriebe, regime: dauerhaftRegime },
    geschuetzteNebenablagen,
    entfernbareMetadaten,
    nebenablagenPraefixe: RESTORE_NEBENABLAGEN,
  };
}
