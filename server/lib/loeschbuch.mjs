/* ==========================================================================
   LÖSCHBUCH — dokumentierte Löschungen überleben jede Wiederherstellung
   (Betreiberentscheidung 2026-12-03, ENTSCHEIDUNG-SICHERUNG-2026-12-03.md, S-4)

   Wer eine ältere Sicherung zurückspielt, bekäme alles zurück, was seitdem
   rechtmäßig gelöscht oder anonymisiert wurde: anonymisierte Personen, den
   Löschlauf der Leitung, gelöschte Konten. Deshalb steht jede dokumentierte
   Löschung zusätzlich AUSSERHALB der gesicherten Ablage, neben den
   Widerrufbüchern und der Schlüsselepoche (gleiche Architektur):

     L  <CENTRIC_ZUSTAND>/loeschungen.json
          { fassung, id, ids, epoche,
            eintraege: [{ n, am, art, raum, mandant, ziel, tag?, vor, mac }], siegel }
        - Nur Kennungen: HMAC mit einem Schlüssel aus CENTRIC_PFEFFER und der
          zufälligen Epoche des Buchs — Raum, Betrieb (Mandant) und Ziel (Person,
          Konto, Lauf) getrennt. Keine Namen, keine Inhalte, keine Kennungen im
          Klartext. `am` und `tag` sind Kalendertage.
        - Nur anhängen. Jeder Eintrag trägt `vor` (den MAC des vorigen) und
          einen eigenen MAC (Hashkette); das Siegel deckt die ganze Datei.
          Gekürzt, umgeordnet, verändert oder mit anderem Pfeffer: fällt auf.
        - Eigene Sicherung: das stündliche restic-Repository der Widerrufbücher
          (deploy/sicherung/widerrufbuch-sicherung.sh, widerrufbuchsicherung.mjs);
          ein gewöhnlicher Restore der Ablage setzt es nie zurück.
     A  centric/loeschbuch:anker            { id }      (Ablage, mitgesichert)
     S  centric/loeschbuch:stand:<raum>     { id, n }   je Raum: wie viele Einträge
        dieses Raums die Ablage kennt (angewandt oder selbst geschrieben). Für
        raumlose Einträge (Konten) der Raum „-“.

   Arten (Erfassen ab Auslieferung, außerhalb von development/test):
     person      Einzelanonymisierung und jede Anonymisierung im Löschlauf
                 (Person wird `anonym`) — bestand.mjs beim Schreiben, jeder Weg.
     loeschlauf  Löschlauf der Leitung oder Datenschutzlauf (Tag des Laufs,
                 `aufbewahrung.zuletztGeraeumt`) — wiederholt mit den
                 Aufbewahrungsregeln des Bestands (aufbewahrung.mjs, `raeumen`:
                 gesetzliche Fristen, Zurückgehaltenes und Ausnahmen bleiben).
     konto       gelöschtes Konto (unbestätigte Selbstregistrierung).
     raum        W203 (A-8, Art. 17): vollständig gelöschter Datenraum (raumloeschung.mjs). Nur die HMAC-Kennung des
                 Raums, keine Inhalte. Ein Raum mit diesem Eintrag wird bei eingeschaltetem Buch nicht freigegeben
                 (raumFreigabe/bestandVorFreigabe: „raum-geloescht“, fail-closed); er wird nicht automatisch erneut
                 gelöscht — das entscheidet der Betreiber (Konsole) oder die Ausnahme mit zweitem Faktor.
     planhistorie 1B: von Hand gelöschte historische Dienstpläne (lib/planhistorie.mjs, liegt neben dem Bestand) — je
                 Eintrag bzw. je Person in einem Eintrag; ein später neu importierter Plan hat eine neue Kennung und bleibt.
                 Vorherige Stände kennen die Art nicht und halten ein Buch mit ihr für beschädigt (fail-closed).
     rueckmeldung 106/107: von Hand gelöschte Rückmeldungen und Supportanfragen (lib/rueckmeldung.mjs, liegt neben dem
                 Bestand) — je Eintrag. Rückweg wie bei planhistorie.
   Mitgliedschaften, Zugangscodes und widerrufene Faktoren stehen schon in
   ihren Büchern (kontowiderrufbuch.mjs mit Abschnitt `abgeloest`,
   widerrufbuch.mjs) und werden dort beim Start nachgezogen bzw. bei jeder
   Prüfung durchgesetzt; die Freigabe eines Raums verlangt, dass auch diese
   Bücher prüfbar sind.

   Anwenden (Schalter CENTRIC_LOESCHBUCH=true, Vorgabe aus — „dunkel“):
     Vor jeder Freigabe eines Raums (Serverstart, GET /api/bestand, In-App-
     Wiederherstellung) vergleicht raumFreigabe S mit L. Kennt die Ablage
     weniger Einträge (älteres Bild zurückgespielt): alle Einträge des Raums
     werden angewandt (idempotent), dann S nachgezogen — erst danach ist der
     Raum frei. Kennt sie MEHR als L, fehlt L, ist L beschädigt, fremd oder
     sein Siegel falsch, oder sind die Widerrufbücher nicht prüfbar: keine
     Freigabe (fail-closed, 503). Ausnahmeweg: der Betreiber mit Betreibercode
     UND frischem zweitem Faktor gibt einen Raum befristet frei
     (ausnahmeFreigeben, werkzeug/loeschbuch-ausnahme.mjs); die Ausnahme steht
     gesiegelt unter CENTRIC_ZUSTAND und im Protokoll.
   Was NICHT im Buch steht, kommt mit einer Sicherung zurück: ein versehentlich
   verlorener Datensatz ist keine dokumentierte Löschung.
   ========================================================================== */

import { urlaubskontenBereinigen } from "./urlaubsfristen.mjs";
import { abschlussPersonenRaeumen, aufbewahrungFehler, aufbewahrungSperrenCodes } from "./aufbewahrung.mjs";
import { LOESCHREGELN, gesperrteArten } from "./loeschregeln.mjs";
import { bereichsprotokollAnonymePseudonymisieren } from "./modulschreibwege.mjs";
import { NACHTRAG_FELD, nachtraegeKuerzen, anonymeKennungen } from "./plan-nachtrag-daten.mjs";
import { createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, readFile, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { ENTWICKLUNGSUMGEBUNGEN } from "./umgebung.mjs";
import { loeschwegKontrolliertAn } from "./schalter.mjs";
import { anwendungVermerken, angewandtSeit, leseFolgeVon } from "./anwendungsfolge.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import {
  sperrmerkerMindestTage,
  VOLLZUGSNACHWEIS_JAHRE,
  SICHERHEITSPUFFER_TAGE,
  RESTORE_NEBENABLAGEN,
} from "./sicherungs-staffel.mjs";
export { RESTORE_NEBENABLAGEN, VOLLZUGSNACHWEIS_JAHRE };

export const LOESCHBUCH_DATEI = "loeschungen.json";
export const AUSNAHME_DATEI = "loeschbuch-ausnahmen.json";
export const LOESCHBUCH_ANKER = "loeschbuch:anker";
export const LOESCHBUCH_STAND = (/** @type {string} */ raum) => `loeschbuch:stand:${raum}`;
export const LOESCHBUCH_NACHTRAG = "loeschbuch:nachtrag";
/** Der „Raum“ raumloser Einträge (Konten). */
export const OHNE_RAUM = "-";
export const ARTEN = Object.freeze(["person", "loeschlauf", "konto", "raum", "planhistorie", "rueckmeldung"]);
/** Höchstdauer einer Ausnahme des Betreibers. */
export const AUSNAHME_MAX_STUNDEN = 24;

const FASSUNG = 1;
const ID_FORM = /^[0-9a-f]{32}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const TAG = /^\d{4}-\d{2}-\d{2}$/;
/* F23 (d), W179: Sperrmenge eines Löschlaufs (`ohne`) — nur Codes, keine Daten. Gleich aufbewahrung.mjs SPERR_CODES
   (gepinnt in pruefungen/w179-loeschbuch-ohne.test.js). Ein Eintrag trägt `ohne` nur, wenn der Lauf mit
   CENTRIC_LOESCHWEG_KONTROLLIERT eine Sperrmenge vermerkt hat (aufbewahrung.zuletztGesperrt); sonst bleibt der Eintrag
   bitgleich wie bisher (Kanon und MAC ohne das Feld). ALT kennt `ohne` nicht: Ein Buch mit `ohne` prüft dort nicht
   (falscher MAC, fail-closed 503 mit CENTRIC_LOESCHBUCH=true) — Rückweg-Hinweis in docs/acc45/F23-LOESCHWEG.md. */
export const OHNE_CODES = Object.freeze(["plan", "stamm", "grund", "standort", "planerRueckgaengig"]);
/** Ziel eines Laufs mit Sperrmenge: eigene Kennung je Sperrmenge (zweiter Lauf am selben Tag); ohne: wie bisher. */
const ohneKennung = (/** @type {any} */ o) => {
  const c = Array.isArray(o) ? [...new Set(o.map(String))].filter((x) => OHNE_CODES.includes(x)).sort() : [];
  return c.length ? `|ohne=${c.join(",")}` : "";
};
const ohneGueltig = (/** @type {any} */ o) => Array.isArray(o) && o.length > 0 && o.every((c, i) => OHNE_CODES.includes(c) && (i === 0 || o[i - 1] < c));
const NULL64 = "0".repeat(64);
const zufall = () => randomBytes(16).toString("hex");
const istMap = (x) => !!x && typeof x === "object" && !Array.isArray(x);

export class LoeschbuchFehler extends Error {
  /** @param {string} m */
  constructor(m) { super(m); this.code = "LOESCHBUCH"; }
}

/* --------------------------------------------------------------------------
   Schalter und Erfassung
   -------------------------------------------------------------------------- */

/** Anwenden und Freigabe-Sperre: nur bei genau `true` (bei jedem Aufruf gelesen). */
export const loeschbuchAn = (env = process.env) => env.CENTRIC_LOESCHBUCH === "true";
/** @type {boolean|undefined} */
let erfassungWahl;
/** Erfassen (Prüfungen): `true`/`false` erzwingt, `undefined` stellt die Vorgabe wieder her. */
export function loeschbuchErfassungSetzen(/** @type {boolean|undefined} */ w) { erfassungWahl = w; }
/** Erfasst wird außerhalb von development/test immer (das Buch ist ab Auslieferung vollständig), dort nur auf Wunsch. */
export const erfassungAn = (env = process.env) => (erfassungWahl !== undefined ? erfassungWahl
  : !ENTWICKLUNGSUMGEBUNGEN.includes(String(env.NODE_ENV || "").trim().toLowerCase()));

/* --------------------------------------------------------------------------
   Schlüssel, Kennungen, Kette
   -------------------------------------------------------------------------- */

const pfefferJetzt = (p) => (p === undefined ? process.env.CENTRIC_PFEFFER || "" : p);
const schluessel = (/** @type {string} */ zweck, /** @type {string} */ epoche, pfeffer) =>
  createHash("sha256").update(`centric-loeschbuch-v1:${zweck}:${pfefferJetzt(pfeffer)}:${epoche}`).digest();
const hmac = (/** @type {Buffer} */ k, /** @type {string} */ t) => createHmac("sha256", k).update(t).digest("hex");

/**
 * Die Kennungen eines Eintrags aus Klartext (nur hier; ins Buch gehen nur die HMACs).
 * @param {any} b Buch (Epoche) @param {{art: string, raum?: string, mandantId?: string, personId?: string, tag?: string,
 *   accountId?: string, ohne?: string[], eintragId?: string}} e @param {string} [pfeffer]
 */
export function kennungen(b, e, pfeffer) {
  const k = schluessel("kennung", b.epoche, pfeffer);
  const raum = e.art === "konto" ? OHNE_RAUM : String(e.raum);
  const r = hmac(k, `raum|${raum}`);
  const m = e.art === "konto" ? hmac(k, "mandant|-") : e.art === "raum" ? hmac(k, `mandant|${raum}|-`)
    : hmac(k, `mandant|${raum}|${String(e.mandantId)}`);
  const ziel = e.art === "raum" ? hmac(k, `raumloeschung|${raum}`)
    : e.art === "planhistorie" ? hmac(k, `planhistorie|${raum}|${String(e.mandantId)}|${String(e.eintragId)}`
      + (e.personId === undefined ? "" : `|person|${String(e.personId)}`))
    : e.art === "rueckmeldung" ? hmac(k, `rueckmeldung|${raum}|${String(e.mandantId)}|${String(e.eintragId)}`)
    : e.art === "person" ? hmac(k, `person|${raum}|${String(e.mandantId)}|${String(e.personId)}`)
    : e.art === "loeschlauf" ? hmac(k, `loeschlauf|${raum}|${String(e.mandantId)}|${String(e.tag)}${ohneKennung(e.ohne)}`)
      : hmac(k, `konto|${String(e.accountId)}`);
  return { raum: r, mandant: m, ziel };
}

const eintragKanonisch = (e) => JSON.stringify([e.n, e.am, e.art, e.raum, e.mandant, e.ziel, e.tag ?? null, e.vor,
  ...(e.ohne !== undefined ? [e.ohne] : [])]);
const eintragMac = (b, e, pfeffer) => hmac(schluessel("kette", b.epoche, pfeffer), eintragKanonisch(e));
const buchKanonisch = (b) => JSON.stringify({ fassung: b.fassung, id: b.id, ids: [...b.ids], epoche: b.epoche,
  eintraege: b.eintraege.map((e) => [eintragKanonisch(e), e.mac]) });
export const loeschbuchSiegel = (b, pfeffer) => hmac(schluessel("siegel", b.epoche, pfeffer), buchKanonisch(b));

/** Ein neues, leeres Buch (noch nicht geschrieben). */
export function loeschbuchNeu() {
  const id = zufall();
  return { fassung: FASSUNG, id, ids: [id], epoche: zufall(), eintraege: [], siegel: "" };
}

const gleich = (a, b) => typeof a === "string" && typeof b === "string" && a.length === b.length
  && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Gestalt, Kette und Siegel prüfen. Wirft bei jedem Befund. */
export function loeschbuchPruefen(o, pfeffer) {
  const kaputt = (w) => new LoeschbuchFehler(`Löschbuch ${LOESCHBUCH_DATEI} ${w} — kein Raum wird freigegeben, bis das geklärt ist.`);
  if (!istMap(o) || o.fassung !== FASSUNG || !ID_FORM.test(o.id) || !Array.isArray(o.ids) || !o.ids.every((i) => ID_FORM.test(i))
    || !o.ids.includes(o.id) || !ID_FORM.test(o.epoche) || !Array.isArray(o.eintraege) || typeof o.siegel !== "string"
    || !HEX64.test(o.siegel))
    throw kaputt("ist beschädigt");
  let vor = NULL64;
  for (let i = 0; i < o.eintraege.length; i++) {
    const e = o.eintraege[i];
    if (!istMap(e) || e.n !== i + 1 || !TAG.test(String(e.am)) || !ARTEN.includes(e.art) || !HEX64.test(e.raum)
      || !HEX64.test(e.mandant) || !HEX64.test(e.ziel) || (e.tag !== undefined && !TAG.test(String(e.tag)))
      || e.vor !== vor || !HEX64.test(e.mac) || (e.ohne !== undefined && (e.art !== "loeschlauf" || !ohneGueltig(e.ohne))))
      throw kaputt("ist beschädigt (Kette)");
    if (!gleich(eintragMac(o, e, pfeffer), e.mac)) throw kaputt("trägt einen falschen Eintrag (Kette verändert oder anderer Pfeffer)");
    vor = e.mac;
  }
  if (!gleich(loeschbuchSiegel(o, pfeffer), o.siegel)) throw kaputt("trägt ein falsches Siegel (verändert oder anderer Pfeffer)");
  return o;
}

/**
 * Einen Eintrag anhängen (nur hinzufügen). Steht dasselbe Ziel derselben Art schon im Buch: nichts (idempotent).
 * @returns {boolean} neu?
 */
export function eintragAnhaengen(b, e, am = betriebstag(), pfeffer = undefined) {
  if (!ARTEN.includes(e.art)) throw new LoeschbuchFehler("Unbekannte Art eines Löscheintrags.");
  if (e.art === "loeschlauf" && !TAG.test(String(e.tag))) throw new LoeschbuchFehler("Löschlauf ohne gültigen Tag.");
  const k = kennungen(b, e, pfeffer);
  if (b.eintraege.some((x) => x.art === e.art && x.ziel === k.ziel)) return false;
  /* W179 Korrektur Y: Ein Lauf ohne Serverweg (Nachspielen nach Restore, Speichern) an einem Tag, für den der Betrieb
     schon einen Lauf gebucht hat, ändert die Sperrmenge nicht — sonst verlöre der nächste Restore das gebuchte `ohne`.
     Ohne Schalter trägt kein Eintrag `ohne`; dann deckt schon die Zielgleichheit oben das ab (bytegleich). */
  if (e.art === "loeschlauf" && e.serverweg !== true
    && b.eintraege.some((x) => x.art === "loeschlauf" && x.mandant === k.mandant && x.tag === String(e.tag))) return false;
  const vor = b.eintraege.length ? b.eintraege[b.eintraege.length - 1].mac : NULL64;
  const ohne = e.art === "loeschlauf" && Array.isArray(e.ohne) ? [...new Set(e.ohne.map(String))].filter((c) => OHNE_CODES.includes(c)).sort() : [];
  const neu = { n: b.eintraege.length + 1, am: String(am).slice(0, 10), art: e.art, ...k,
    ...(e.art === "loeschlauf" ? { tag: String(e.tag) } : {}), vor, ...(ohne.length ? { ohne } : {}) };
  b.eintraege.push({ ...neu, mac: eintragMac(b, neu, pfeffer) });
  return true;
}

/** Die Einträge eines Raums (Kennung aus Klartext). */
export function eintraegeDesRaums(b, raum, pfeffer) {
  const r = hmac(schluessel("kennung", b.epoche, pfeffer), `raum|${raum}`);
  return b.eintraege.filter((e) => e.raum === r);
}

/* --------------------------------------------------------------------------
   Lesen und Schreiben der Datei
   -------------------------------------------------------------------------- */

/** L lesen. null: Datei fehlt. Unlesbar, beschädigt, falsches Siegel, Symlink: wirft. */
export async function loeschbuchLesen(verz, { pfeffer } = /** @type {{pfeffer?: string}} */ ({})) {
  const ziel = path.join(verz, LOESCHBUCH_DATEI);
  let roh;
  let fh;
  try {
    const lst = await lstat(ziel);
    if (lst.isSymbolicLink() || !lst.isFile()) {
      throw new LoeschbuchFehler(`Löschbuch ${LOESCHBUCH_DATEI} ist keine reguläre Datei.`);
    }
    fh = await open(ziel, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    const st = await fh.stat();
    if (!st.isFile() || st.dev !== lst.dev || st.ino !== lst.ino) {
      throw new LoeschbuchFehler(`Löschbuch ${LOESCHBUCH_DATEI} ist keine reguläre Datei.`);
    }
    roh = await fh.readFile("utf8");
  } catch (e) {
    if (e instanceof LoeschbuchFehler) throw e;
    if (/** @type {any} */ (e).code === "ENOENT") return null;
    throw new LoeschbuchFehler(`Löschbuch nicht lesbar (${/** @type {any} */ (e).code || e}).`);
  } finally {
    if (fh) await fh.close();
  }
  let o = null;
  try { o = JSON.parse(roh); } catch { /* unten */ }
  return loeschbuchPruefen(o, pfeffer);
}

async function atomarSchreiben(verz, datei, inhalt) {
  await mkdir(verz, { recursive: true, mode: 0o700 });
  const ziel = path.join(verz, datei);
  const tmp = `${ziel}.${process.pid}.${zufall()}.tmp`;
  const fh = await open(tmp, "wx", 0o600);
  try { await fh.writeFile(inhalt); await fh.sync(); } finally { await fh.close(); }
  try { await rename(tmp, ziel); } catch (e) { await rm(tmp, { force: true }); throw e; }
  try { const dh = await open(verz, "r"); try { await dh.sync(); } finally { await dh.close(); } } catch { /* Windows */ }
}

/** L atomar schreiben (Zwischendatei, fsync, Umbenennen), 0600. */
export async function loeschbuchSchreiben(verz, b, { pfeffer } = /** @type {{pfeffer?: string}} */ ({})) {
  zwischen = null;
  const fertig = { ...b, siegel: "" };
  fertig.siegel = loeschbuchSiegel(fertig, pfeffer);
  try { await atomarSchreiben(verz, LOESCHBUCH_DATEI, JSON.stringify(fertig)); }
  catch (e) { throw new LoeschbuchFehler(`Löschbuch nicht schreibbar (${/** @type {any} */ (e).code || e}).`); }
  return fertig;
}

/**
 * Sicherung (widerrufbuchsicherung.mjs): `quelle` in `ziel` vereinen. Beide geprüft, gleiche Herkunft. Eine Kette ist
 * nur fortsetzbar: Ist die eine ein Anfang der anderen, gilt die längere; sonst widersprechen sie sich (wirft —
 * nichts wird vereinigt). @returns {number} Zahl neuer Einträge
 */
export function loeschbuchVereinen(ziel, quelle) {
  if (ziel.epoche !== quelle.epoche) throw new LoeschbuchFehler("Löschbücher mit verschiedener Epoche lassen sich nicht vereinen.");
  const kurz = Math.min(ziel.eintraege.length, quelle.eintraege.length);
  for (let i = 0; i < kurz; i++)
    if (ziel.eintraege[i].mac !== quelle.eintraege[i].mac)
      throw new LoeschbuchFehler("Die Löschbücher widersprechen sich (verschiedene Ketten) — nichts vereinigt.");
  let neu = 0;
  for (const e of quelle.eintraege.slice(ziel.eintraege.length)) { ziel.eintraege.push({ ...e }); neu++; }
  for (const id of quelle.ids) if (!ziel.ids.includes(id)) ziel.ids.push(id);
  return neu;
}

/** Fehlen in `aktuell` Einträge von `vorher`? (Rücksprung des Buchs selbst.) */
export function loeschbuchFehlend(aktuell, vorher) {
  if (!vorher) return 0;
  if (!aktuell) return Math.max(1, vorher.eintraege.length);
  let gleichBis = 0;
  while (gleichBis < Math.min(aktuell.eintraege.length, vorher.eintraege.length)
    && aktuell.eintraege[gleichBis].mac === vorher.eintraege[gleichBis].mac) gleichBis++;
  return vorher.eintraege.length - gleichBis;
}

/* --------------------------------------------------------------------------
   Reine Anwendung auf einen Bestand
   -------------------------------------------------------------------------- */

/**
 * Die Löschungen, die ein Schreibvorgang dokumentiert: Personen, die neu `anonym` sind, und ein neuer Löschlauf
 * (`aufbewahrung.zuletztGeraeumt` später als vorher). Nur Betriebe, die es vorher gab.
 * @param {any} alt  gespeicherter Stand (Kern genügt) @param {any} neu  geschriebener Stand
 * @returns {Array<{art: "person"|"loeschlauf", mandantId: string, personId?: string, tag?: string, ohne?: string[]}>}
 */
export function loeschungenAusSchreiben(alt, neu, o = {}) {
  /* F23 (d), W179 Korrektur X: Eine Sperrmenge (`ohne`) nur auf ausdrücklichen Serverweg (o.ohne: Teilausführung oder
     Datenschutzlauf mit CENTRIC_LOESCHWEG_KONTROLLIERT, bestand.mjs) — nie aus einem Clientweg. Dort auch ein zweiter
     Lauf am selben Tag, wenn sich die Sperrmenge geändert hat (sonst fehlte nach einem Restore, was er löschte). */
  const serverweg = o && o.ohne === true;
  const aus = [];
  const altM = new Map((alt && Array.isArray(alt.mandanten) ? alt.mandanten : []).filter((m) => m && m.id).map((m) => [String(m.id), m]));
  for (const m of neu && Array.isArray(neu.mandanten) ? neu.mandanten : []) {
    if (!m || !m.id || !altM.has(String(m.id))) continue;
    const a = altM.get(String(m.id));
    const vorher = new Map((Array.isArray(a.personen) ? a.personen : []).filter((p) => p && p.id !== undefined).map((p) => [String(p.id), p]));
    for (const p of Array.isArray(m.personen) ? m.personen : []) {
      const v = p && vorher.get(String(p.id));
      if (v && p.anonym === true && v.anonym !== true) aus.push({ art: "person", mandantId: String(m.id), personId: String(p.id) });
    }
    const tagNeu = String(m.aufbewahrung?.zuletztGeraeumt || "");
    const tagAlt = String(a.aufbewahrung?.zuletztGeraeumt || "");
    const codes = (/** @type {any} */ x) => (serverweg && Array.isArray(x) ? [...new Set(x.map(String))].filter((c) => OHNE_CODES.includes(c)).sort() : []);
    const ohne = codes(m.aufbewahrung?.zuletztGesperrt);
    const zweiterLauf = serverweg && TAG.test(tagNeu) && tagNeu === tagAlt
      && JSON.stringify(ohne) !== JSON.stringify(codes(a.aufbewahrung?.zuletztGesperrt));
    if (TAG.test(tagNeu) && (tagNeu > tagAlt || zweiterLauf))
      aus.push({ art: "loeschlauf", mandantId: String(m.id), tag: tagNeu, ...(ohne.length ? { ohne } : {}),
        ...(serverweg ? { serverweg: true } : {}) });
  }
  return /** @type {any} */ (aus);
}

/**
 * Alle Einträge eines Raums auf einen vollständigen Bestand anwenden — rein, idempotent. Nur Betriebe und Personen,
 * deren Kennung zum Eintrag passt (Raum, Betrieb und Ziel sind in jeder Kennung gebunden: kein Übergriff).
 * @param {any} b Buch @param {any} bestand @param {string} raum
 * @param {{raeumen: (m: any, tag: string, o?: { gesperrt?: Set<string>, sperrVermerk?: boolean, standortKontrolliert?: boolean }) => {mandant: any}, anonymisiere: (p: any) => any, pfeffer?: string, standortKontrolliert?: boolean}} werkzeug  standortKontrolliert: F23 (a), W183
 * @returns {{bestand: any, geaendert: number}}
 */
export function bestandBereinigen(b, bestand, raum, { raeumen, anonymisiere, pfeffer, standortKontrolliert = false }) {
  if (!bestand || !Array.isArray(bestand.mandanten)) return { bestand, geaendert: 0 };
  const eigene = eintraegeDesRaums(b, raum, pfeffer);
  if (!eigene.length) return { bestand, geaendert: 0 };
  const k = schluessel("kennung", b.epoche, pfeffer);
  let geaendert = 0;
  const mandanten = bestand.mandanten.map((m0) => {
    if (!m0 || m0.id === undefined) return m0;
    const mk = hmac(k, `mandant|${raum}|${String(m0.id)}`);
    const hier = eigene.filter((e) => e.mandant === mk);
    if (!hier.length) return m0;
    let m = m0;
    /* Löschläufe in Tagesfolge, nur die, die der Stand noch nicht hinter sich hat — mit SEINEN Regeln (Fristen,
       Zurückgehaltenes, gesetzliche Aufbewahrung bleiben, wie raeumen sie kennt). */
    /* F23 (d): je Tag mit der Sperrmenge der Läufe dieses Tages (`ohne`) — nie mehr löschen als sie. Mehrere Läufe am
       selben Tag (Korrektur X): Schnittmenge, also was am Ende des Tages gelöscht war. Fehlt `ohne` (oder ist leer),
       greifen die vorläufigen Regelsperren aus LOESCHREGELN (S-8/S-9, nie blindes Löschen). */
    const jeTag = new Map();
    for (const e of hier) {
      if (e.art !== "loeschlauf" || !e.tag) continue;
      const tagStr = String(e.tag);
      const hatOhne = Array.isArray(e.ohne) && e.ohne.length > 0;
      const s = new Set(hatOhne ? e.ohne : gesperrteArten(LOESCHREGELN, tagStr));
      const vor = jeTag.get(tagStr);
      jeTag.set(tagStr, vor
        ? { sperre: new Set([...vor.sperre].filter((c) => s.has(c))), hatOhne: vor.hatOhne || hatOhne }
        : { sperre: s, hatOhne });
    }
    for (const tag of [...jeTag.keys()].sort()) {
      const { sperre, hatOhne } = jeTag.get(tag);
      const standTag = String(m.aufbewahrung?.zuletztGeraeumt || "");
      const standSperre = Array.isArray(m.aufbewahrung?.zuletztGesperrt)
        ? m.aufbewahrung.zuletztGesperrt.filter((c) => OHNE_CODES.includes(c)) : [];
      if (standTag > tag || (standTag === tag && standSperre.every((c) => sperre.has(c)))) continue;
      /* S-9: Bei ungültigen Aufbewahrungsangaben oder defekter Sperrenliste fail-closed überspringen. */
      if (aufbewahrungFehler(m.aufbewahrung)) continue;
      if (Object.hasOwn(m, "loeschsperren") && m.loeschsperren !== undefined && !Array.isArray(m.loeschsperren)) continue;
      const halteCodes = aufbewahrungSperrenCodes(m, tag);
      const effektiv = new Set([...sperre, ...halteCodes]);
      /* F23 (a), W183: mit CENTRIC_LOESCHWEG_KONTROLLIERT dieselbe Standortlöschung wie der ursprüngliche Lauf (Prüfvermerk am
         Tag des Eintrags, Prüfsumme neu gebunden). Ohne Schalter bytegleich wie bisher. */
      const sk = standortKontrolliert === true ? { standortKontrolliert: true } : {};
      m = { ...(effektiv.size
        ? raeumen(m, tag, { gesperrt: effektiv, ...(hatOhne ? { sperrVermerk: true, vermerkAus: sperre } : {}), ...sk })
        : standortKontrolliert === true ? raeumen(m, tag, sk) : raeumen(m, tag)).mandant };
      geaendert++;
    }
    /* Ziel → Tag des Eintrags (anonymSeit wie beim ursprünglichen Anonymisieren). */
    const personen = new Map(hier.filter((e) => e.art === "person").map((e) => [e.ziel, e.am]));
    if (personen.size && Array.isArray(m.personen)) {
      let neu = 0;
      const liste = m.personen.map((p) => {
        if (!p || p.anonym === true) return p;
        const am = personen.get(hmac(k, `person|${raum}|${String(m0.id)}|${String(p.id)}`));
        if (am === undefined) return p;
        neu++;
        return { ...anonymisiere(p), anonymSeit: am || null };
      });
      if (neu) {
        /* Urlaubskonten anonymisierter Personen gehen mit (wie raeumen, urlaubsfristen.mjs). */
        m = urlaubskontenBereinigen({ ...m, personen: liste });
        /* Personalangaben im eingefrorenen Ist gehen mit (wie raeumen). */
        if (istMap(m.istEingefroren)) {
          const anonym = new Map(liste.filter((p) => p && p.anonym === true).map((p) => [String(p.id), p]));
          const ist = {};
          for (const [kk, v] of Object.entries(m.istEingefroren)) {
            const a = anonym.get(String(kk).split("|")[0]);
            ist[kk] = a && istMap(v) && Array.isArray(v.nm) ? { ...v, nm: [a.personalnummer || a.id, a.nachname ?? null, a.vorname ?? null] } : v;
          }
          m.istEingefroren = ist;
        }
        /* W198 (F31 b): Gründe im Nachtragsprotokoll gehen mit (wie raeumen). */
        if (Array.isArray(m[NACHTRAG_FELD])) m[NACHTRAG_FELD] = nachtraegeKuerzen(m[NACHTRAG_FELD], { anonym: anonymeKennungen(liste) }).liste;
        /* Abgewiesene Stempel und Zähler am Monatsabschluss gehen mit der Anonymisierung (wie raeumen / PUT). */
        if (istMap(m.monatsabschluss)) m.monatsabschluss = abschlussPersonenRaeumen(m.monatsabschluss, { personen: liste }).wert;
        geaendert += neu;
      }
    }
    /* Art. 17: Personenbezug anonymisierter Personen im Bereichsprotokoll auch nach Wiederherstellung pseudonymisieren. */
    const psGeheim = typeof pfeffer === "string" && pfeffer
      ? Buffer.from(hkdfSync("sha256", Buffer.from(pfeffer), Buffer.from("centric-loeschvermerk"), Buffer.from("loeschvermerk-v1"), 32))
      : undefined;
    const ps = bereichsprotokollAnonymePseudonymisieren(m, psGeheim);
    if (ps.anzahl > 0) {
      if (m === m0) geaendert++;
      m = ps.mandant;
    }
    return m;
  });
  return { bestand: geaendert ? { ...bestand, mandanten } : bestand, geaendert };
}

/**
 * 1B: die im Buch stehenden Löschungen historischer Pläne auf die gespeicherten Einträge eines Betriebs anwenden — rein.
 * @param {any} b Buch @param {string} raum @param {string} mandantId @param {any[]} eintraege @param {string} [pfeffer]
 * @returns {{eintraege: any[], entfernt: number}} `entfernt`: entfallene Personen-Anteile
 */
export function planhistorieBereinigen(b, raum, mandantId, eintraege, pfeffer) {
  const ziele = new Set(eintraegeDesRaums(b, raum, pfeffer).filter((e) => e.art === "planhistorie").map((e) => e.ziel));
  if (!ziele.size) return { eintraege, entfernt: 0 };
  const steht = (eintragId, personId) => ziele.has(kennungen(b, { art: "planhistorie", raum, mandantId, eintragId, personId }, pfeffer).ziel);
  let entfernt = 0;
  const bleibt = eintraege.map((e) => {
    const personen = steht(e.id) ? [] : e.personen.filter((p) => !steht(e.id, String(p.personId)));
    entfernt += e.personen.length - personen.length;
    return { ...e, personen };
  }).filter((e) => e.personen.length);
  return { eintraege: bleibt, entfernt };
}

/**
 * 106/107: die im Buch stehenden Löschungen von Rückmeldungen auf die gespeicherten Einträge eines Betriebs anwenden — rein.
 * @param {any} b Buch @param {string} raum @param {string} mandantId @param {any[]} eintraege @param {string} [pfeffer]
 * @returns {{eintraege: any[], entfernt: number}}
 */
export function rueckmeldungenBereinigen(b, raum, mandantId, eintraege, pfeffer) {
  const ziele = new Set(eintraegeDesRaums(b, raum, pfeffer).filter((e) => e.art === "rueckmeldung").map((e) => e.ziel));
  const bleibt = ziele.size ? eintraege.filter((e) => !ziele.has(kennungen(b, { art: "rueckmeldung", raum, mandantId, eintragId: e.id }, pfeffer).ziel)) : eintraege;
  return { eintraege: bleibt, entfernt: eintraege.length - bleibt.length };
}

/* --------------------------------------------------------------------------
   Zustand: Buch, Anker, Stände (mit Ablage)
   -------------------------------------------------------------------------- */

async function verzeichnis() {
  const { zustandsVerzeichnis } = await import("./schluesselepoche.mjs");
  try { return zustandsVerzeichnis(); }
  catch (e) { throw new LoeschbuchFehler(/** @type {Error} */ (e).message); }
}

/** @type {Promise<any>} */
let reihe = Promise.resolve();
/** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
function nacheinander(fn) {
  const r = reihe.then(fn, fn);
  reihe = r.catch(() => {});
  return r;
}

const lage = { unklar: false, nachtrag: false };
/* E-Phase (Betrieb des Schalters): Räume, die die Freigabe zuletzt NICHT durchließ (Raum → Grund), und Räume, die nur eine Ausnahme des
   Betreibers frei hält (Grund „ausnahme“). Nur im Prozessspeicher; nach außen gehen nur Zahlen und Gründe, nie eine Raumkennung. Ein Raum
   verlässt die Liste, sobald seine Freigabe wieder gelingt. Ohne eingeschalteten Schalter bleibt die Liste leer. */
const raumLage = /** @type {Map<string, string>} */ (new Map());
/** Für /gesund: nur Zustände und Zahlen. */
export function loeschbuchLage() {
  const an = loeschbuchAn();
  if (lage.unklar) return { stufe: "warnung", ursachen: ["buch"], text: an
    ? "Löschbuch nicht prüfbar: Räume werden nicht freigegeben (CENTRIC_LOESCHBUCH)"
    : "Löschbuch nicht prüfbar: neue Löschungen werden nur als Nachtrag festgehalten (INCIDENT-RUNBOOK.md §17)" };
  if (lage.nachtrag) return { stufe: "warnung", ursachen: ["nachtrag"], text: "Löschung wirksam, Löschbuch nicht beschrieben (Nachtrag offen)" };
  if (an && raumLage.size) {
    const gesperrt = [...raumLage.values()].filter((g) => g !== "ausnahme");
    const ausnahmen = raumLage.size - gesperrt.length;
    if (gesperrt.length) return { stufe: "warnung", ursachen: [...new Set(gesperrt)].sort(), gesperrt: gesperrt.length, ...(ausnahmen ? { ausnahmen } : {}),
      text: `Löschbuch: ${gesperrt.length} Raum/Räume nicht freigegeben (503 LOESCHBUCH), Ursache nach INCIDENT-RUNBOOK.md §17 klären` };
    return { stufe: "warnung", ursachen: ["ausnahme"], ausnahmen, text: `Löschbuch: ${ausnahmen} Raum/Räume nur durch eine befristete Ausnahme des Betreibers frei` };
  }
  return { stufe: "ok" };
}

/** Zwischenspeicher der Bereitschaftsprüfung (ausgeschalteter Schalter), damit /gesund das Buch nicht bei jedem Takt liest. */
const BEREIT_MS = 10 * 60 * 1000;
/** @type {{bis: number, wert: any}|null} */
let bereitZwischen = null;

/**
 * Prüfung „loeschbuch“ für /gesund (nur lesend). Eingeschaltet: die Lage (Buch nicht prüfbar, Nachtrag offen, nicht freigegebene Räume,
 * Ausnahmen) als Warnung — die Warnung löst den Alarm aus (Webhook und Host, dort als „gesund-sonstige“). Ausgeschaltet: dieselbe Lage der
 * Eintragung, sonst „ok“ mit der Vorhersage, was ein Einschalten täte (`bereit`, `gesperrtVorhersage`, zehn Minuten zwischengespeichert;
 * rein lesend wie `markenBefund`, legt kein Buch an). Eine Vorhersage „nicht bereit“ ist nie eine Warnung: aus ist ein gültiger Zustand.
 * @param {any} store @param {{ms?: number}} [o]
 */
export async function loeschbuchGesund(store, { ms = Date.now() } = {}) {
  const an = loeschbuchAn();
  const l = loeschbuchLage();
  if (an || l.stufe !== "ok") return { ...l, an };
  if (bereitZwischen && bereitZwischen.bis > ms) return { stufe: "ok", an: false, ...bereitZwischen.wert };
  /** @type {any} */ let wert;
  try {
    const b = await markenBefund(store);
    wert = { bereit: b.buch.ok && b.gesperrtVorhersage === 0, eintraege: b.buch.eintraege, gesperrtVorhersage: b.gesperrtVorhersage,
      ...(b.buch.ok ? {} : { buchGrund: b.buch.grund }) };
  } catch { wert = { bereit: null }; }
  bereitZwischen = { bis: ms + BEREIT_MS, wert };
  return { stufe: "ok", an: false, ...wert };
}

async function ankerLesen(store) {
  try {
    const a = await store.get(LOESCHBUCH_ANKER, { type: "json" });
    if (a === null || a === undefined) return null;
    if (!istMap(a) || !ID_FORM.test(a.id)) throw new Error("Anker beschädigt");
    return a;
  } catch (e) { throw new LoeschbuchFehler(`Anker des Löschbuchs nicht lesbar (${/** @type {any} */ (e).message || e}).`); }
}

/* Zwischenspeicher der Prüfung für die Freigabe (AU-3, M-1): Das Prüfen der Kette kostet bei vielen Einträgen
   zig Millisekunden je Aufruf. Nur lesende Aufrufer (raumFreigabe) nutzen ihn; gültig höchstens ZWISCHEN_MS und nur,
   solange Datei-Stempel (Inode, Größe, Änderungszeit in ns) unverändert sind. Jedes Schreiben des Buchs verwirft ihn.
   Der Anker wird bei jedem Aufruf frisch aus der Ablage gelesen. */
const ZWISCHEN_MS = 3000;
/** @type {{stempel: string, bis: number, buch: any}|null} */
let zwischen = null;
const stempelVon = async (verz) => {
  try { const st = await stat(path.join(verz, LOESCHBUCH_DATEI), { bigint: true }); return `${verz}|${st.ino}:${st.size}:${st.mtimeNs}`; }
  catch { return ""; }
};

/** Das geprüfte Buch; beim allerersten Mal (weder Buch noch Anker) angelegt. Wirft LoeschbuchFehler. */
async function buchJetzt(store, { lesend = false } = {}) {
  const verz = await verzeichnis();
  let buch;
  if (lesend) {
    const stempel = await stempelVon(verz);
    if (stempel && zwischen && zwischen.stempel === stempel && zwischen.bis > Date.now()) buch = zwischen.buch;
    else {
      zwischen = null;
      buch = await loeschbuchLesen(verz);
      if (buch && stempel && stempel === await stempelVon(verz)) zwischen = { stempel, bis: Date.now() + ZWISCHEN_MS, buch };
    }
  } else buch = await loeschbuchLesen(verz);
  const anker = await ankerLesen(store);
  if (buch) {
    if (anker && !buch.ids.includes(anker.id))
      throw new LoeschbuchFehler("Löschbuch gehört nicht zu dieser Ablage (Kennung des Ankers unbekannt).");
    if (!anker) await store.setJSON(LOESCHBUCH_ANKER, { id: buch.id });
    return buch;
  }
  if (anker) throw new LoeschbuchFehler("Löschbuch fehlt, obwohl die Ablage eines kennt.");
  const neu = await loeschbuchSchreiben(verz, loeschbuchNeu());
  await store.setJSON(LOESCHBUCH_ANKER, { id: neu.id });
  return neu;
}

/** Das geprüfte Buch (für Prüfungen und das Werkzeug). */
export function loeschbuchGeprueft(store, { lesend = false } = {}) {
  return nacheinander(async () => {
    try { const b = await buchJetzt(store, { lesend }); lage.unklar = false; return b; }
    catch (e) { lage.unklar = true; throw e; }
  });
}

async function standLesen(store, raum) {
  const s = await store.get(LOESCHBUCH_STAND(raum), { type: "json" });
  if (s === null || s === undefined) return null;
  if (!istMap(s) || !ID_FORM.test(s.id) || !Number.isInteger(s.n) || s.n < 0)
    throw new LoeschbuchFehler(`Stand des Löschbuchs für einen Raum ist beschädigt.`);
  return s;
}

/** Nachtrag im Speicher (falls auch das Schreiben von N scheiterte). @type {any[]} */
const imSpeicher = [];

/**
 * Löschungen festhalten (NACH dem Schreiben der Ablage). Wirft nie. Scheitert das Buch: Nachtrag in der Ablage und im
 * Speicher, /gesund warnt, der nächste Eintrag oder Start holt nach.
 * @param {any} store @param {Array<{art: string, raum?: string, mandantId?: string, personId?: string, tag?: string,
 *   accountId?: string}>} liste
 * @returns {Promise<{geschrieben: boolean, neu: number}>}
 */
export async function loeschungenVermerken(store, liste) {
  if (!liste.length) return { geschrieben: true, neu: 0 };
  try {
    const neu = await nacheinander(async () => {
      const verz = await verzeichnis();
      const b = structuredClone(await buchJetzt(store));
      const n0 = await store.get(LOESCHBUCH_NACHTRAG, { type: "json" }).catch(() => null);
      const alle = [...(Array.isArray(n0) ? n0 : []), ...imSpeicher, ...liste];
      const vorher = new Map();
      for (const e of alle) {
        const raum = e.art === "konto" ? OHNE_RAUM : String(e.raum);
        if (!vorher.has(raum)) vorher.set(raum, eintraegeDesRaums(b, raum).length);
      }
      let zahl = 0;
      const heute = betriebstag();
      for (const e of alle) if (eintragAnhaengen(b, e, heute)) zahl++;
      if (zahl) await loeschbuchSchreiben(verz, b);
      /* Der Stand je Raum wächst mit — die Ablage, die diese Löschung schon trägt, kennt den Eintrag. Nur, wenn sie
         vorher auf dem Stand des Buchs war; sonst bleibt der Abstand und die nächste Freigabe wendet an.
         Ohne Marke wird NICHT hochgezählt: ein fehlender Stand heißt „noch nie angewandt“ (siehe standAbgleichen). Die nächste
         Freigabe wendet idempotent an und legt die Marke an. */
      for (const [raum, n] of vorher) {
        const s = await standLesen(store, raum).catch(() => null);
        if (s && s.id === b.id && s.n === n) await store.setJSON(LOESCHBUCH_STAND(raum), { id: b.id, n: eintraegeDesRaums(b, raum).length });
      }
      if (n0) await store.delete(LOESCHBUCH_NACHTRAG).catch(() => {});
      imSpeicher.length = 0;
      return zahl;
    });
    lage.unklar = false; lage.nachtrag = false;
    return { geschrieben: true, neu };
  } catch {
    lage.nachtrag = true;
    imSpeicher.push(...liste);
    try {
      const n0 = await store.get(LOESCHBUCH_NACHTRAG, { type: "json" });
      await store.setJSON(LOESCHBUCH_NACHTRAG, [...(Array.isArray(n0) ? n0 : []), ...liste]);
    } catch { /* der Speicher hält ihn */ }
    return { geschrieben: false, neu: 0 };
  }
}

/* --------------------------------------------------------------------------
   Ausnahme des Betreibers (zweiter Faktor)
   -------------------------------------------------------------------------- */

const ausnahmeSchluessel = (pfeffer) => createHash("sha256").update(`centric-loeschbuch-ausnahme-v1:${pfefferJetzt(pfeffer)}`).digest();
const raumAusnahmeKennung = (raum, pfeffer) => hmac(ausnahmeSchluessel(pfeffer), `raum|${raum}`);

async function ausnahmenLesen(verz, pfeffer) {
  let roh;
  try { roh = await readFile(path.join(verz, AUSNAHME_DATEI), "utf8"); } catch { return {}; }
  try {
    const o = JSON.parse(roh);
    if (!istMap(o) || !istMap(o.raeume) || !HEX64.test(o.siegel)) return {};
    if (!gleich(hmac(ausnahmeSchluessel(pfeffer), JSON.stringify(o.raeume)), o.siegel)) return {};
    return o.raeume;
  } catch { return {}; }
}

/** Gilt für diesen Raum gerade eine Ausnahme des Betreibers? */
async function ausnahmeGilt(raum, ms = Date.now()) {
  try {
    const r = await ausnahmenLesen(await verzeichnis());
    const a = r[raumAusnahmeKennung(raum)];
    return !!(a && Number.isFinite(a.bisMs) && a.bisMs > ms);
  } catch { return false; }
}

/**
 * Ausnahmeweg (dokumentiert, BETRIEBSHANDBUCH): Der Betreiber gibt einen Raum trotz nicht prüfbarem Löschbuch
 * befristet frei — nur mit seinem Betreibercode UND einem frischen Code aus seiner App (kein Wiederherstellungscode).
 * Die Ausnahme steht gesiegelt unter CENTRIC_ZUSTAND (ohne Raumnamen) und im Protokoll. Höchstens 24 h.
 * @param {{store: any, raum: string, betreiberCode: string, zweifaktor: string, grund: string, stunden?: number,
 *   ms?: number}} a
 * @returns {Promise<{ok: true, bisMs: number}|{ok: false, grund: string}>}
 */
export async function ausnahmeFreigeben({ store, raum, betreiberCode, zweifaktor, grund, stunden = AUSNAHME_MAX_STUNDEN,
  ms = Date.now() }) {
  if (typeof raum !== "string" || !raum) return { ok: false, grund: "raum" };
  if (typeof grund !== "string" || grund.trim().length < 10) return { ok: false, grund: "begruendung" };
  if (!/^\d{6}$/.test(String(zweifaktor || ""))) return { ok: false, grund: "zweifaktor" };
  const { ablageSchluessel } = await import("./codes.mjs");
  const { kontoLesenStreng } = await import("./konten.mjs");
  const { betreiberZweifaktorId } = await import("./betreiber-zweifaktor.mjs");
  const { zweifaktorPruefen } = await import("./zweifaktor.mjs");
  const s = ablageSchluessel(String(betreiberCode || "").trim());
  const konto = await kontoLesenStreng(store, s).catch(() => null);
  if (!konto || konto.gesperrt || konto.rolle !== "betreiber" || (typeof konto.ersetztDurch === "string" && konto.ersetztDurch))
    return { ok: false, grund: "betreibercode" };
  if (konto.laeuftAb) {
    const abMs = /^\d{4}-\d{2}-\d{2}$/.test(String(konto.laeuftAb))
      ? Date.parse(`${String(konto.laeuftAb)}T23:59:59.999Z`)
      : Date.parse(String(konto.laeuftAb));
    if (!Number.isFinite(abMs) || abMs < ms) return { ok: false, grund: "betreibercode" };
  }
  try {
    const { istWiderrufen } = await import("./widerrufbuch.mjs");
    if (await istWiderrufen(store, [s], { betreiber: true })) return { ok: false, grund: "betreibercode" };
  } catch { /* Notfallweg bleibt bedienbar, wenn Widerrufbuch selbst beschädigt ist */ }
  const p = await zweifaktorPruefen(store, betreiberZweifaktorId(s), { code: String(zweifaktor), nachweisErlaubt: false, ms });
  if (!p.ok || p.art !== "totp") return { ok: false, grund: "zweifaktor" };
  const bisMs = ms + Math.min(AUSNAHME_MAX_STUNDEN, Math.max(1, Number(stunden) || 1)) * 3600_000;
  await nacheinander(async () => {
    const verz = await verzeichnis();
    const raeume = await ausnahmenLesen(verz);
    for (const [k, v] of Object.entries(raeume)) if (!(v && v.bisMs > ms)) delete raeume[k];
    raeume[raumAusnahmeKennung(raum)] = { bisMs, am: new Date(ms).toISOString() };
    await atomarSchreiben(verz, AUSNAHME_DATEI, JSON.stringify({ raeume, siegel: hmac(ausnahmeSchluessel(), JSON.stringify(raeume)) }));
  });
  const { protokoll } = await import("./schutz.mjs");
  await protokoll("loeschbuch", "betreiber", "warnung", `Ausnahme: Raum ohne prüfbares Löschbuch freigegeben bis ${new Date(bisMs).toISOString()}`);
  return { ok: true, bisMs };
}

/* --------------------------------------------------------------------------
   Freigabe eines Raums: anwenden, dann frei (fail-closed)
   -------------------------------------------------------------------------- */

/** Die Widerrufbücher müssen prüfbar sein (Mitgliedschaften, Zugangscodes, Faktoren stehen dort). Wirft sonst. */
async function widerrufbuecherPruefbar(store) {
  const { kontobuchGeprueft, zustandRuecksprungErkannt } = await import("./kontowiderrufbuch.mjs");
  if (zustandRuecksprungErkannt()) throw new LoeschbuchFehler("Rücksprung des Zustands erkannt (widerrufbuch-vereinen).");
  const { buchGeprueft } = await import("./widerrufbuch.mjs");
  await kontobuchGeprueft(store);
  await buchGeprueft(store);
}

/** Konten im Buch aus der Ablage entfernen (raumlos). @returns {Promise<number>} */
async function kontenAnwenden(store, b) {
  const eigene = eintraegeDesRaums(b, OHNE_RAUM).filter((e) => e.art === "konto");
  if (!eigene.length) return 0;
  const ziele = new Set(eigene.map((e) => e.ziel));
  const { kontoIdSchluessel } = await import("./accounts.mjs");
  let weg = 0;
  for (const x of (await store.list({ prefix: "account:" })).blobs) {
    const a = await store.get(x.key, { type: "json" });
    if (!a || typeof a.id !== "string") continue;
    if (!ziele.has(kennungen(b, { art: "konto", accountId: a.id }).ziel)) continue;
    await store.delete(x.key);
    await store.delete(kontoIdSchluessel(a.id)).catch(() => {});
    await store.delete(`regversand:${a.id}`).catch(() => {});
    weg++;
  }
  return weg;
}

/**
 * Darf dieser Raum ausgeliefert werden? Mit CENTRIC_LOESCHBUCH=true: Buch und Widerrufbücher prüfen; kennt die Ablage
 * weniger Einträge des Raums als das Buch, alle Einträge anwenden (unter der Raumsperre) und den Stand nachziehen.
 * Aus: immer frei, nichts angewandt.
 * @param {any} store @param {string} raum @param {{ms?: number}} [o]
 * @returns {Promise<{frei: true, angewandt: number, ausnahme?: boolean}|{frei: false, grund: string}>}
 */
export async function raumFreigabe(store, raum, { ms = Date.now() } = {}) {
  const r = await raumFreigabeOhneLage(store, raum, { ms });
  if (!loeschbuchAn()) raumLage.clear();
  else if (r.frei === false) raumLage.set(raum, r.grund);
  else if (r.ausnahme) raumLage.set(raum, "ausnahme");
  else raumLage.delete(raum);
  return r;
}

/** @param {any} store @param {string} raum @param {{ms?: number}} o @returns {Promise<{frei: true, angewandt: number, ausnahme?: boolean}|{frei: false, grund: string}>} */
async function raumFreigabeOhneLage(store, raum, { ms = Date.now() } = {}) {
  if (!loeschbuchAn()) return { frei: true, angewandt: 0 };
  let b;
  try {
    b = await loeschbuchGeprueft(store, { lesend: true });
    await widerrufbuecherPruefbar(store);
  } catch {
    if (await ausnahmeGilt(raum, ms)) return { frei: true, angewandt: 0, ausnahme: true };
    return { frei: false, grund: "buch" };
  }
  /* W203: ein gelöschter Raum (Art „raum“) kommt mit einem alten Bild nicht zurück — nur die Ausnahme des Betreibers.
     Auch dann laufen die übrigen Einträge (Personen, Löschläufe seit der Sicherung) wie sonst (Opus W203). */
  const ausnahme = eintraegeDesRaums(b, raum).some((e) => e.art === "raum");
  if (ausnahme && !(await ausnahmeGilt(raum, ms))) return { frei: false, grund: "raum-geloescht" };
  const mit = ausnahme ? { ausnahme: true } : {};
  const soll = eintraegeDesRaums(b, raum).length;
  /* Gleichzeitige Aufrufe für denselben Raum und denselben Buchstand teilen EIN Ergebnis: Ein zweiter Aufruf, der den Stand schon
     nachgezogen fände („angewandt 0“), bediente sonst eine Sitzung, die vor dem Anwenden gelesen wurde (siehe raumUrteil).
     Nach dem Abwarten eines fremden Laufs wird die Map erneut geprüft (Schleife): Jeder Aufruf tritt einem passenden Lauf bei
     oder startet den einzigen neuen. */
  /* Invariante: Ein Eintrag in `standLaeuft` wird im `finally` DESSELBEN Promise geräumt, auf das hier gewartet wird; die Schleife endet
     daher nach wenigen Runden. Bliebe ein beendeter Lauf (etwa durch einen Umbau) in der Map, drehte sich die Schleife sonst endlos in
     der Mikrotask-Schlange und hielte den ganzen Prozess an. Darum eine harte Obergrenze: danach nicht freigeben und eine Fehlerzeile
     (ohne Raum, ohne Personenbezug) schreiben. */
  let laeuft, runden = 0;
  while ((laeuft = standLaeuft.get(raum)) && !(laeuft.id === b.id && laeuft.soll === soll)) {
    runden += 1;
    if (runden > WARTE_RUNDEN_MAX) {
      try { const { protokoll } = await import("./schutz.mjs"); await protokoll("loeschbuch", "system", "fehler", "Freigabe: Warteschleife überschritten"); } catch { /* Meldung ist nachrangig */ }
      return { frei: false, grund: "anwenden" };
    }
    await laeuft.lauf.catch(() => {});
  }
  let r;
  if (laeuft) r = await laeuft.lauf;
  else {
    const eintrag = { id: b.id, soll, lauf: /** @type {Promise<any>} */ (/** @type {unknown} */ (null)) };
    eintrag.lauf = standAbgleichen(store, b, raum, soll).finally(() => { if (standLaeuft.get(raum) === eintrag) standLaeuft.delete(raum); });
    standLaeuft.set(raum, eintrag);
    r = await eintrag.lauf;
  }
  return r.frei ? { ...r, ...mit } : r;
}

/** Höchstzahl der Wartedurchläufe in raumFreigabe (die Invariante erlaubt höchstens wenige). */
const WARTE_RUNDEN_MAX = 50;
/** Läuft für diesen Raum gerade ein Abgleich von Stand und Buch? Raum → { Buch, Zahl der Einträge, Ergebnis }. (Ausgeführt nur für Prüfungen.) */
export const standLaeuft = /** @type {Map<string, {id: string, soll: number, lauf: Promise<any>}>} */ (new Map());
/** Stand und Buch eines Raums abgleichen (nach einer Wiederherstellung anwenden); fail-closed. */
async function standAbgleichen(/** @type {any} */ store, /** @type {any} */ b, /** @type {string} */ raum, /** @type {number} */ soll) {
  try {
    const s = await standLesen(store, raum);
    if (s && s.id === b.id && s.n === soll) return { frei: /** @type {const} */ (true), angewandt: 0 };
    /* Die Ablage kennt MEHR Einträge dieses Raums als das Buch (oder ein anderes Buch): das Buch wurde gekürzt oder
       ersetzt — nicht freigeben. Ein fehlender Stand heißt: noch nie angewandt (Einführung, ältestes Bild). */
    if (s && s.id === b.id && s.n > soll) return { frei: /** @type {const} */ (false), grund: "buch-kuerzer" };
    if (s && !b.ids.includes(s.id)) return { frei: /** @type {const} */ (false), grund: "buch-fremd" };
    const angewandt = await anwenden(store, b, raum);
    await store.setJSON(LOESCHBUCH_STAND(raum), { id: b.id, n: soll });
    if (angewandt > 0) anwendungVermerken(raum);
    return { frei: /** @type {const} */ (true), angewandt };
  } catch {
    return { frei: /** @type {const} */ (false), grund: "anwenden" };
  }
}

/**
 * Für die Wege außerhalb von daten.mjs (Kalender, Zustellung, Einladung; AU-3, V-6): das Urteil der Freigabe.
 * `ja` bedienen; `nein` nicht freigegeben (503, später erneut); `neu` eben wurden Löschungen angewandt — nur mit
 * `sitzungGeprueft`: die schon geprüfte Sitzung ist veraltet, ein sofortiger zweiter Versuch gelingt (bewusst strenger als
 * daten.mjs, das die gelesene Sitzung nach dem Anwenden fortsetzt). Aus: immer `ja`, ohne ein Lesen. Ohne Raumkennung
 * (kein nichtleerer Text) und Schalter an: `nein` (fail-closed).
 * Mit `leseFolge` (der Zähler, den die Anfrage VOR dem Lesen von Sitzung und Bestand merkte) gilt die Sitzung auch dann als veraltet,
 * wenn ein anderer Aufruf in der Zwischenzeit angewandt hat und die Freigabe hier nur „angewandt 0“ meldet.
 * @param {any} store @param {unknown} raum @param {boolean} [sitzungGeprueft] @param {number} [leseFolge]
 * @returns {Promise<"ja"|"nein"|"neu">}
 */
export async function raumUrteil(store, raum, sitzungGeprueft = false, leseFolge = undefined) {
  if (!loeschbuchAn()) return "ja";
  if (typeof raum !== "string" || raum === "") return "nein";
  const fr = await raumFreigabe(store, raum);
  if (!fr.frei) return "nein";
  return sitzungGeprueft && (fr.angewandt > 0 || angewandtSeit(raum, leseFolge)) ? "neu" : "ja";
}

/** Darf dieser Raum bedient werden (Feed, Einlösen: kein Sitzungsurteil nötig)? */
export async function raumBedienbar(store, raum) { return (await raumUrteil(store, raum)) === "ja"; }

/** Die 503-Antwort dieser Wege, im Wortlaut wie in daten.mjs (kein Betriebsname, keine Auskunft zum Grund). */
export const raumGesperrtAntwort = (/** @type {number} */ wartet = 300) => new Response(JSON.stringify({
  fehler: "Der Betrieb ist vorübergehend nicht verfügbar.",
  text: "Nach einer Wiederherstellung ließ sich nicht nachweisen, dass alle Löschungen angewandt sind. Der Betreiber ist informiert.",
  code: "LOESCHBUCH" }), { status: 503, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store",
  "retry-after": String(wartet) } });

/**
 * Das Tor für Wege mit Sitzung außerhalb von daten.mjs: `null` (weiter) oder die 503-Antwort. Nach dem Anwenden
 * ausstehender Löschungen kurze Wartezeit (2 s), sonst 300 s.
 * @param {any} store @param {unknown} raum @param {number} [leseFolge] Zähler vor dem Lesen der Sitzung (leseFolgeVon)
 * @returns {Promise<Response|null>}
 */
export async function raumTor(store, raum, leseFolge = undefined) {
  const u = await raumUrteil(store, raum, true, leseFolge);
  return u === "ja" ? null : raumGesperrtAntwort(u === "neu" ? 2 : 300);
}

/**
 * BE-E7b (Variante B, Betreiberentscheidung 16.12.2026): die EINE Prüfung für jeden Weg mit Raumsitzung außerhalb von daten.mjs
 * und der drei Wege mit eigenem Tor (Kalender, Zustellung, Einladung). Aufruf: gleich nach der Sitzung, vor dem ersten Lesen des
 * Raums. `null` (weiter) oder die 503-Antwort. Schalter CENTRIC_LOESCHBUCH aus: sofort `null`, ohne ein Lesen (Verhalten wie
 * bisher). Betreibersitzungen haben keinen Raum und gehen vorbei (wie bei den sechs Wegen mit Tor); die 13 Wege weisen sie
 * ohnehin mit 403 ab. Ein Raum, der nicht freigegeben ist, wird nicht bedient (fail-closed): auch nicht, wenn die Sitzung
 * keine Raumkennung trägt (dann „nein“, siehe raumUrteil).
 * Pinn-Inventar: pruefungen/au3-loeschbuch-tor-inventar.test.js (jeder Handler mit arbeitssitzungLesen steht dort).
 * @param {any} store @param {any} sitzung die von arbeitssitzungLesen gelieferte Sitzung (nicht null)
 * @returns {Promise<Response|null>}
 */
export async function sitzungsRaumTor(store, sitzung) {
  if (!loeschbuchAn()) return null;
  if (sitzung && sitzung.rolle === "betreiber") return null;
  return raumTor(store, sitzung ? sitzung.bestand : null, leseFolgeVon(sitzung));
}

/** Fehler „Raum nicht freigegeben“ für Wege, die vor dem Verbrauch abbrechen (Einlösen); der Handler macht daraus 503. */
export class RaumNichtFreiFehler extends Error {
  constructor() { super("Raum nicht freigegeben (Löschbuch)"); this.code = "LOESCHBUCH"; }
}

/**
 * In-App-Wiederherstellung (daten.mjs): den zurückzuspielenden Bestand VOR dem Schreiben bereinigen. Aus: unverändert.
 * An und Buch oder Widerrufbücher nicht prüfbar (ohne Ausnahme des Betreibers): ok false — nichts zurückspielen.
 * @returns {Promise<{ok: true, bestand: any, angewandt: number}|{ok: false, grund?: string}>}
 */
export async function bestandVorFreigabe(store, raum, bestand, { ms = Date.now() } = {}) {
  if (!loeschbuchAn()) return { ok: true, bestand, angewandt: 0 };
  let b;
  try {
    b = await loeschbuchGeprueft(store, { lesend: true });
    await widerrufbuecherPruefbar(store);
  } catch {
    if (await ausnahmeGilt(raum, ms)) return { ok: true, bestand, angewandt: 0 };
    return { ok: false };
  }
  if (eintraegeDesRaums(b, raum).some((e) => e.art === "raum") && !(await ausnahmeGilt(raum, ms))) return { ok: false, grund: "raum-geloescht" };
  const { anonymisiere } = await import("./aufbewahrung.mjs");
  /* F23 (a), W183: raeumen mit kontrolliertem Standort-Schritt (ohne Schalter dasselbe wie aufbewahrung.mjs). */
  const { raeumen } = await import("./standortloeschung.mjs");
  const r = bestandBereinigen(b, bestand, raum, { raeumen, anonymisiere, standortKontrolliert: loeschwegKontrolliertAn() });
  return { ok: true, bestand: r.bestand, angewandt: r.geaendert };
}

async function anwenden(store, b, raum) {
  if (raum === OHNE_RAUM) return kontenAnwenden(store, b);
  const { unterRaumsperre } = await import("./raumsperre.mjs");
  const { bestandLesenStreng, bestandSchreiben } = await import("./bestand.mjs");
  const { anonymisiere } = await import("./aufbewahrung.mjs");
  /* F23 (a), W183: raeumen mit kontrolliertem Standort-Schritt (ohne Schalter dasselbe wie aufbewahrung.mjs). */
  const { raeumen } = await import("./standortloeschung.mjs");
  return unterRaumsperre(raum, async () => {
    const g = await bestandLesenStreng(store, raum);
    if (!g) return 0;
    const r = bestandBereinigen(b, g.bestand, raum, { raeumen, anonymisiere, standortKontrolliert: loeschwegKontrolliertAn() });
    /* N08C: Die Nachweise liegen neben dem Bestand und kamen mit derselben Wiederherstellung zurück — auf den bereinigten
       Stand nachziehen (auch ohne Änderung am Bestand). */
    const { nachweiseNachfuehren } = await import("./einsatz-nachweis-ablage.mjs");
    const { planhistorieNachfuehren, planhistorieAendern } = await import("./planhistorie.mjs");
    const heute = betriebstag();
    const { rueckmeldungenNachfuehren, rueckmeldungenAendern } = await import("./rueckmeldung.mjs");
    const { personAnonymisiertBereinigen } = await import("./versand.mjs");
    const { standEntfernen } = await import("./aenderungsstand.mjs");
    let historie = 0, meldungen = 0;
    for (const m of Array.isArray(r.bestand.mandanten) ? r.bestand.mandanten : []) {
      if (!m || m.id === undefined) continue;
      for (const p of Array.isArray(m.personen) ? m.personen : []) {
        if (p && p.anonym === true && p.id !== undefined) {
          await personAnonymisiertBereinigen(store, raum, r.bestand, m.id, p.id);
          await standEntfernen(store, raum, p.id, m.id);
        }
      }
      /* 1B: auch die historischen Pläne kamen mit zurück — von Hand Gelöschtes und Anonymisierte wieder entfernen. */
      await planhistorieAendern(store, raum, m.id, (vorher) => {
        const h = planhistorieBereinigen(b, raum, m.id, vorher);
        historie += h.entfernt;
        return h.entfernt ? h.eintraege : null;
      });
      await planhistorieNachfuehren(store, raum, m);
      /* 106/107: ebenso die Rückmeldungen — von Hand Gelöschtes sowie die anonymisierter und entfernter Personen. */
      await rueckmeldungenAendern(store, raum, m.id, (vorher) => {
        const x = rueckmeldungenBereinigen(b, raum, m.id, vorher);
        meldungen += x.entfernt;
        return x.entfernt ? x.eintraege : null;
      });
      await rueckmeldungenNachfuehren(store, raum, m);
      const tag = String(m.aufbewahrung?.zuletztGeraeumt || "");
      await nachweiseNachfuehren(store, raum, m, { fristTag: TAG.test(tag) ? (tag < heute ? tag : heute) : null });
    }
    if (historie) {
      const { protokoll: melden } = await import("./schutz.mjs");
      await melden("loeschbuch", "system", "warnung", `Nach Wiederherstellung angewandt: ${historie} Löschungen historischer Pläne`);
    }
    if (meldungen) {
      const { protokoll: melden } = await import("./schutz.mjs");
      await melden("loeschbuch", "system", "warnung", `Nach Wiederherstellung angewandt: ${meldungen} Löschungen von Rückmeldungen`);
    }
    if (!r.geaendert) return historie + meldungen;
    const w = await bestandSchreiben(store, raum, r.bestand, { erwarteterStand: g.stand, durch: "Löschbuch (nach Wiederherstellung)" });
    if (!w || !w.ok) throw new LoeschbuchFehler("Bestand ließ sich nach dem Anwenden nicht schreiben.");
    const { protokoll } = await import("./schutz.mjs");
    await protokoll("loeschbuch", "system", "warnung", `Nach Wiederherstellung angewandt: ${r.geaendert} Löschungen`);
    return r.geaendert + historie + meldungen;
  });
}

/**
 * Beim Serverstart (nach den Widerrufbüchern): jeden Raum der Ablage und die Konten freigeben bzw. bereinigen. Wirft
 * nie; nicht freigegebene Räume bleiben gesperrt (GET 503), bis das Buch prüfbar ist oder eine Ausnahme gilt.
 * @param {any} store @returns {Promise<{an: boolean, raeume: number, angewandt: number, gesperrt: number, marken?: {entfernt?: number, grund?: string}}>}
 */
export async function loeschbuchStart(store) {
  if (!loeschbuchAn()) return { an: false, raeume: 0, angewandt: 0, gesperrt: 0 };
  let raeume = [];
  try {
    raeume = [...new Set((await store.list({ prefix: "kern:" })).blobs.map((x) => String(x.key).slice(5)))];
  } catch { return { an: true, raeume: 0, angewandt: 0, gesperrt: 1 }; }
  /* Erster Start mit eingeschaltetem Buch: die Marken der Ablage einmal verwerfen (siehe markenErsteinschaltung). */
  const marken = await markenErsteinschaltung(store).catch(() => ({ grund: "fehler" }));
  let angewandt = 0, gesperrt = 0;
  for (const raum of [OHNE_RAUM, ...raeume]) {
    const r = await raumFreigabe(store, raum);
    if (r.frei) angewandt += r.angewandt; else gesperrt++;
  }
  return { an: true, raeume: raeume.length, angewandt, gesperrt, marken };
}

/** Für Prüfungen: Speicher zurücksetzen. */
export function loeschbuchVergessen() { zwischen = null; lage.unklar = false; lage.nachtrag = false; imSpeicher.length = 0; raumLage.clear(); bereitZwischen = null; }

/** Gibt es die Datei? (Werkzeug) */
export async function loeschbuchDa(verz) { try { await stat(path.join(verz, LOESCHBUCH_DATEI)); return true; } catch { return false; } }

/* --------------------------------------------------------------------------
   Stand-Marken: Befund und Reparatur (Werkzeug werkzeug/loeschbuch-marken.mjs)

   Eine Marke `loeschbuch:stand:<raum>` sagt der Freigabe, wie viele Einträge des Raums die Ablage schon kennt. Fehlt sie, gilt der
   Raum als „noch nie angewandt“: die nächste Freigabe wendet alle Einträge idempotent an und legt die Marke neu an. Marken, die
   vor der Korrektur P0 (Marke nur hochzählen, wenn vorhanden und passend) entstanden sind, können dagegen ein „vollständig
   angewandt“ behaupten, das die Ablage nicht trägt. Vor dem ersten Einschalten werden darum alle Marken entfernt; der Start
   baut sie mit dem Anwenden neu auf. Das Entfernen ist nur zulässig, wenn Buch und Anker in Ordnung sind und keine Marke
   auffällt (länger als das Buch, fremdes Buch, beschädigt): das sind Befunde einer gekürzten oder ersetzten Datei, die der
   Betreiber klären muss (INCIDENT-RUNBOOK §17) und die ein Entfernen der Marke stumm überdecken würde.
   -------------------------------------------------------------------------- */

export const LOESCHBUCH_STAND_PRAEFIX = "loeschbuch:stand:";
const MARKE_AUFFAELLIG = ["kuerzer", "fremd", "beschaedigt"];

/**
 * Nur lesend: Zustand von Buch, Anker und Marken und die Vorhersage, wie viele Räume ein Start mit CENTRIC_LOESCHBUCH=true
 * nicht freigäbe. Schreibt nichts (legt auch kein Buch an).
 * @param {any} store @param {{pfeffer?: string}} [o]
 * @returns {Promise<{buch: {ok: boolean, grund?: string, eintraege: number}, raeume: number,
 *   marken: Array<{raum: string, status: "ok"|"alt"|"kuerzer"|"fremd"|"beschaedigt", n?: number, id?: string}>,
 *   ohneMarke: number, auffaellig: number, raumGeloescht: string[], gesperrtVorhersage: number}>}
 */
export async function markenBefund(store, { pfeffer } = {}) {
  const verz = await verzeichnis();
  /** @type {any} */ let b = null;
  /** @type {string|undefined} */ let grund;
  try { b = await loeschbuchLesen(verz, { pfeffer }); } catch { grund = "buch"; }
  /** @type {any} */ let anker = null;
  try { anker = await ankerLesen(store); } catch { grund = grund || "anker"; }
  if (!grund) {
    if (!b && anker) grund = "buch-fehlt";
    else if (b && anker && !b.ids.includes(anker.id)) grund = "buch-fremd";
  }
  const raeume = [...new Set((await store.list({ prefix: "kern:" })).blobs.map((x) => String(x.key).slice(5)))];
  const alle = [OHNE_RAUM, ...raeume];
  /** @type {Array<{raum: string, status: "ok"|"alt"|"kuerzer"|"fremd"|"beschaedigt", n?: number, id?: string}>} */
  const marken = [];
  for (const x of (await store.list({ prefix: LOESCHBUCH_STAND_PRAEFIX })).blobs) {
    const raum = String(x.key).slice(LOESCHBUCH_STAND_PRAEFIX.length);
    let s = null;
    try { s = await store.get(x.key, { type: "json" }); } catch { /* beschädigt */ }
    if (!istMap(s) || !ID_FORM.test(s.id) || !Number.isInteger(s.n) || s.n < 0) { marken.push({ raum, status: "beschaedigt" }); continue; }
    /** @type {"ok"|"alt"|"kuerzer"|"fremd"} */ let status = "ok";
    if (b) {
      if (!b.ids.includes(s.id)) status = "fremd";
      else if (s.id === b.id && s.n > eintraegeDesRaums(b, raum, pfeffer).length) status = "kuerzer";
      else if (s.id !== b.id) status = "alt";
    }
    marken.push({ raum, status, n: s.n, id: s.id });
  }
  const auffaellig = marken.filter((m) => MARKE_AUFFAELLIG.includes(m.status));
  const raumGeloescht = b ? raeume.filter((r) => eintraegeDesRaums(b, r, pfeffer).some((e) => e.art === "raum")) : [];
  const gesperrt = grund ? alle.length
    : new Set([...raumGeloescht, ...auffaellig.map((m) => m.raum)].filter((r) => alle.includes(r))).size;
  return { buch: { ok: !grund, ...(grund ? { grund } : {}), eintraege: b ? b.eintraege.length : 0 }, raeume: raeume.length, marken,
    ohneMarke: alle.filter((r) => !marken.some((m) => m.raum === r)).length, auffaellig: auffaellig.length, raumGeloescht,
    gesperrtVorhersage: gesperrt };
}

/**
 * Nur lesend (wie `markenBefund`; das Werkzeug ruft es bei gestopptem Dienst): Was änderte das Anwenden des Buchs an den Beständen?
 * Je Raum die Zahl der Änderungen, die `bestandBereinigen` auf den gelesenen Bestand ergäbe — Löschläufe, die der Stand des Betriebs noch
 * nicht hinter sich hat, und im Buch stehende, noch nicht anonymisierte Personen —, dazu die Konten des Buchs, die noch in der Ablage
 * liegen. Schreibt nichts, legt kein Buch an. Erwartet 0, solange keine ältere Ablage zurückgespielt wurde: jede Zahl darüber ist vor
 * dem Einschalten zu erklären (eine echte Wiederherstellung oder ein Befund). Nicht erfasst: historische Pläne und Rückmeldungen.
 * @param {any} store @param {{pfeffer?: string}} [o]
 * @returns {Promise<{buch: boolean, raeume: number, raeumeMitAenderung: number, aenderungen: number, konten: number, nichtLesbar: number}>}
 */
export async function anwendungsVorschau(store, { pfeffer } = {}) {
  const leer = { buch: false, raeume: 0, raeumeMitAenderung: 0, aenderungen: 0, konten: 0, nichtLesbar: 0 };
  const b = await loeschbuchLesen(await verzeichnis(), { pfeffer }).catch(() => null);
  if (!b) return leer;
  const { bestandLesenStreng } = await import("./bestand.mjs");
  const { anonymisiere } = await import("./aufbewahrung.mjs");
  const { raeumen } = await import("./standortloeschung.mjs");
  const raeume = [...new Set((await store.list({ prefix: "kern:" })).blobs.map((x) => String(x.key).slice(5)))];
  let raeumeMitAenderung = 0, aenderungen = 0, nichtLesbar = 0;
  for (const raum of raeume) {
    if (!eintraegeDesRaums(b, raum, pfeffer).length) continue;
    try {
      const g = await bestandLesenStreng(store, raum);
      if (!g) continue;
      const r = bestandBereinigen(b, g.bestand, raum, { raeumen, anonymisiere, pfeffer, standortKontrolliert: loeschwegKontrolliertAn() });
      if (r.geaendert) { raeumeMitAenderung++; aenderungen += r.geaendert; }
    } catch { nichtLesbar++; }
  }
  let konten = 0;
  const ziele = new Set(eintraegeDesRaums(b, OHNE_RAUM, pfeffer).filter((e) => e.art === "konto").map((e) => e.ziel));
  if (ziele.size) {
    for (const x of (await store.list({ prefix: "account:" })).blobs) {
      let a;
      try { a = await store.get(x.key, { type: "json" }); }
      catch { nichtLesbar++; continue; }
      if (a && typeof a.id === "string" && ziele.has(kennungen(b, { art: "konto", accountId: a.id }, pfeffer).ziel)) konten++;
    }
  }
  return { buch: true, raeume: raeume.length, raeumeMitAenderung, aenderungen, konten, nichtLesbar };
}

/**
 * Alle Stand-Marken entfernen (nur bei gestopptem Dienst; Aufruf über das Werkzeug). Nichts geschieht, wenn Buch oder Anker
 * nicht in Ordnung sind oder eine Marke auffällt. Die entfernten Marken werden zurückgegeben (Rückweg: markenZurueck).
 * @param {any} store @param {{pfeffer?: string}} [o]
 * @returns {Promise<{ok: true, entfernt: number, vorher: Array<{raum: string, id: string, n: number}>}|{ok: false, grund: string}>}
 */
export function markenEntfernen(store, { pfeffer } = {}) {
  return nacheinander(async () => {
    const bf = await markenBefund(store, { pfeffer });
    if (!bf.buch.ok) return { ok: /** @type {const} */ (false), grund: bf.buch.grund || "buch" };
    if (bf.auffaellig) return { ok: /** @type {const} */ (false), grund: "marken-auffaellig" };
    const vorher = bf.marken.map((m) => ({ raum: m.raum, id: /** @type {string} */ (m.id), n: /** @type {number} */ (m.n) }));
    for (const m of bf.marken) await store.delete(LOESCHBUCH_STAND(m.raum));
    zwischen = null;
    return { ok: /** @type {const} */ (true), entfernt: vorher.length, vorher };
  });
}

/**
 * Rückweg von markenEntfernen: die gesicherten Marken wieder anlegen — nur für Räume, die noch keine Marke haben (eine neu
 * aufgebaute Marke wird nie überschrieben). Ungültige Einträge brechen ab, bevor etwas geschrieben wird.
 * @param {any} store @param {unknown} vorher @returns {Promise<{ok: true, angelegt: number}|{ok: false, grund: string}>}
 */
export function markenZurueck(store, vorher) {
  return nacheinander(async () => {
    if (!Array.isArray(vorher)) return { ok: /** @type {const} */ (false), grund: "form" };
    for (const m of vorher)
      if (!istMap(m) || typeof m.raum !== "string" || !m.raum || !ID_FORM.test(m.id) || !Number.isInteger(m.n) || m.n < 0)
        return { ok: /** @type {const} */ (false), grund: "form" };
    let angelegt = 0;
    for (const m of vorher) {
      if (await store.get(LOESCHBUCH_STAND(m.raum), { type: "json" }).catch(() => null)) continue;
      await store.setJSON(LOESCHBUCH_STAND(m.raum), { id: m.id, n: m.n });
      angelegt++;
    }
    zwischen = null;
    return { ok: /** @type {const} */ (true), angelegt };
  });
}

/** Die Ablage trägt, dass die Marken seit der Korrektur P0 einmal neu aufgebaut wurden (Schlüssel `loeschbuch:marken-neu`). */
export const LOESCHBUCH_MARKEN_NEU = "loeschbuch:marken-neu";

/**
 * Erster Start mit eingeschaltetem Buch (aus loeschbuchStart): Fehlt der Vermerk der Ablage, werden alle Stand-Marken
 * einmal entfernt (nur bei gesundem Buch und ohne auffällige Marke, sonst nichts) — die Freigaben unmittelbar danach wenden
 * das Buch auf jeden Raum idempotent an und bauen die Marken neu auf. Danach wird der Vermerk geschrieben; er steht in der
 * Ablage wie die Marken: Kommt eine Ablage aus der Zeit davor zurück, kommen Marken und fehlender Vermerk gemeinsam zurück und die
 * Bereinigung läuft erneut (harmlos). Marken, die der Stand ab P0 schrieb, sind nie zu hoch; dieser Schritt räumt nur die
 * Marken älterer Stände. Dasselbe von Hand: werkzeug/loeschbuch-marken.mjs.
 * @param {any} store
 * @returns {Promise<{entfernt?: number, grund?: string}>} `{}`: schon geschehen
 */
export async function markenErsteinschaltung(store) {
  if (await store.get(LOESCHBUCH_MARKEN_NEU, { type: "json" }).catch(() => null)) return {};
  const r = await markenEntfernen(store);
  if (r.ok !== true) return { grund: r.grund };
  await store.setJSON(LOESCHBUCH_MARKEN_NEU, { fassung: 1 });
  return { entfernt: r.entfernt };
}

/* --------------------------------------------------------------------------
   S-9 Block 6.3 / 6.4 — Aufbewahrungsmetadaten & kettenfester Bereinigungsplan

   Keine Löschung mitten aus einer Hashkette: Nur ein zusammenhängender,
   über Checkpoint (n + MAC) verankerter Präfix oder abgelaufene
   Nicht-Ketten-Metadaten dürfen zur Prüfung vorgeschlagen werden — erst
   wenn Sicherungsauslauf + 30-Tage-Puffer belegt sind. Vollzugsnachweise
   bleiben 3 Jahre mit Erforderlichkeitsprüfung erhalten. OP-09-Nebenablagen
   werden niemals als Bereinigungskandidat ausgewiesen.
   -------------------------------------------------------------------------- */

export const LOESCHBUCH_AUFBEWAHRUNG = Object.freeze({
  vollzugsnachweisJahre: VOLLZUGSNACHWEIS_JAHRE,
  erforderlichkeitsPruefung: true,
  sperrmerkerPufferTage: SICHERHEITSPUFFER_TAGE,
  hashkettenRegel: "nur-praefix-mit-checkpoint",
  mitteEntfernenErlaubt: false,
  automatischesKuerzenErlaubt: false,
  nebenablagen: RESTORE_NEBENABLAGEN,
});

const TAG_MS = 24 * 60 * 60 * 1000;

function istNebenablageSchluessel(schluessel) {
  if (typeof schluessel !== "string") return false;
  return RESTORE_NEBENABLAGEN.some((muster) => {
    const praefix = muster.endsWith("*") ? muster.slice(0, -1) : muster;
    return schluessel.startsWith(praefix);
  });
}

function nachweisFristErreicht(tagIso, jetztMs) {
  if (!TAG.test(String(tagIso || ""))) return false;
  const teile = String(tagIso).slice(0, 10).split("-").map(Number);
  if (teile.length !== 3 || !teile.every(Number.isFinite)) return false;
  const ablaufMs = Date.UTC(teile[0] + VOLLZUGSNACHWEIS_JAHRE, teile[1] - 1, teile[2]);
  return Number.isFinite(ablaufMs) && jetztMs >= ablaufMs;
}

/**
 * Reiner, kettenfester Bereinigungsplan für das Löschbuch (verändert nichts).
 * Garantiert:
 * - Es werden NIE mittlere Einträge einer Hashkette entfernt.
 * - Ein Kettenpräfix kommt nur in Betracht, wenn ein gültiger Checkpoint (`checkpointBisN` + `checkpointMac`)
 *   vorliegt, `acronisBestaetigt === true` und `belegteAuslaufTage` gesetzt sind (Puffer +30 d),
 *   und jeder Eintrag im Präfix zusätzlich die 3-Jahres-Frist für Vollzugsnachweise erreicht hat.
 * - OP-09-Nebenablagen (`RESTORE_NEBENABLAGEN`) bleiben immer geschützt.
 *
 * @param {any} buch
 * @param {{
 *   belegteAuslaufTage?: number|null,
 *   acronisBestaetigt?: boolean,
 *   checkpointBisN?: number,
 *   checkpointMac?: string|null,
 *   jetzt?: Date|string,
 *   nichtKettenMetadaten?: Array<{ schluessel: string, erstelltAm: string, istNachweis?: boolean }>,
 * }} [optionen]
 */
export function loeschbuchBereinigungsPlan(buch, {
  belegteAuslaufTage = null,
  acronisBestaetigt = false,
  checkpointBisN = 0,
  checkpointMac = null,
  jetzt = new Date(),
  nichtKettenMetadaten = [],
} = {}) {
  const jetztMs = jetzt instanceof Date ? jetzt.getTime() : Date.parse(String(jetzt || ""));
  const eintraege = istMap(buch) && Array.isArray(buch.eintraege) ? buch.eintraege : null;
  const blockiertDurch = [];
  const sperrmerkerTage = acronisBestaetigt === true ? sperrmerkerMindestTage(belegteAuslaufTage) : null;

  if (!eintraege) blockiertDurch.push("buch_ungueltig");
  if (!Number.isFinite(jetztMs)) blockiertDurch.push("zeitbasis_ungueltig");
  if (acronisBestaetigt !== true || sperrmerkerTage === null) {
    blockiertDurch.push("sicherung_auslauf_unbelegt");
  }

  let checkpointGueltig = false;
  if (eintraege && Number.isInteger(checkpointBisN) && checkpointBisN > 0) {
    if (checkpointBisN > eintraege.length || typeof checkpointMac !== "string" || !HEX64.test(checkpointMac)) {
      blockiertDurch.push("checkpoint_ungueltig");
    } else {
      const ankerEintrag = eintraege[checkpointBisN - 1];
      if (!istMap(ankerEintrag) || ankerEintrag.n !== checkpointBisN || ankerEintrag.mac !== checkpointMac) {
        blockiertDurch.push("checkpoint_mac_abweichung");
      } else {
        checkpointGueltig = true;
      }
    }
  } else {
    blockiertDurch.push("checkpoint_fehlt");
  }

  /* Zusammenhängender Präfix: bricht beim ersten nicht berechtigten Eintrag ab (nie Mitte entfernen). */
  let praefixBisN = 0;
  let praefixMac = null;
  if (eintraege && Number.isFinite(jetztMs) && sperrmerkerTage !== null && checkpointGueltig) {
    for (let i = 0; i < checkpointBisN; i += 1) {
      const e = eintraege[i];
      if (!istMap(e) || e.n !== i + 1 || !TAG.test(String(e.am || "")) || !HEX64.test(String(e.mac || ""))) break;
      const eMs = Date.parse(`${String(e.am).slice(0, 10)}T00:00:00.000Z`);
      if (!Number.isFinite(eMs)) break;
      const alterTage = (jetztMs - eMs) / TAG_MS;
      if (alterTage < sperrmerkerTage) break;
      /* Alle Löschbuch-Einträge dokumentieren Löschvollzug (3 Jahre + Erforderlichkeitsprüfung). */
      if (!nachweisFristErreicht(e.am, jetztMs)) break;
      praefixBisN = e.n;
      praefixMac = e.mac;
    }
  }

  const geschuetzteNebenablagen = [];
  const entfernbareMetadaten = [];
  for (const m of Array.isArray(nichtKettenMetadaten) ? nichtKettenMetadaten : []) {
    if (!istMap(m) || typeof m.schluessel !== "string") continue;
    if (istNebenablageSchluessel(m.schluessel)) {
      geschuetzteNebenablagen.push(m.schluessel);
      continue;
    }
    if (!Number.isFinite(jetztMs) || sperrmerkerTage === null) continue;
    const mMs = Date.parse(String(m.erstelltAm || ""));
    if (!Number.isFinite(mMs)) continue;
    const alterTage = (jetztMs - mMs) / TAG_MS;
    if (alterTage < sperrmerkerTage) continue;
    if (m.istNachweis === true && !nachweisFristErreicht(String(m.erstelltAm).slice(0, 10), jetztMs)) continue;
    entfernbareMetadaten.push({
      schluessel: m.schluessel,
      erforderlichkeitsPruefung: true,
    });
  }

  const gesamt = eintraege ? eintraege.length : 0;
  return {
    automatischAusfuehren: false,
    darfKuerzen: praefixBisN > 0 && blockiertDurch.length === 0,
    hashkettenRegel: "nur-praefix-mit-checkpoint",
    mitteGeloescht: 0,
    erforderlichkeitsPruefung: true,
    vollzugsnachweisJahre: VOLLZUGSNACHWEIS_JAHRE,
    sperrmerkerMindestTage: sperrmerkerTage,
    blockiertDurch: [...new Set(blockiertDurch)],
    praefixBisN,
    praefixMac,
    kandidatenAnzahl: praefixBisN,
    behaltenAnzahl: Math.max(0, gesamt - praefixBisN),
    geschuetzteNebenablagen,
    entfernbareMetadaten,
    nebenablagenPraefixe: RESTORE_NEBENABLAGEN,
  };
}
