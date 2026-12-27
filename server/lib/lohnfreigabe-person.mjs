/* ==========================================================================
   EINZELRECHT „LOHNFREIGABE“ (S7, W52; Betreiberentscheidung 04.12.2026 09:00 Nr. 1)

   „Es muss sich bei der zweiten freigebenden Person jedoch nicht zwingend um eine zweite Leitung handeln. Eine andere
   personengebundene, ausdrücklich für die Lohnfreigabe berechtigte Person des Betriebs darf die zweite Freigabe
   übernehmen … Keine Selbstfreigabe, keine Mehrfachidentität derselben Person und keine pauschale Erweiterung von
   Zugriffsrechten.“

   - Vergeben und entziehen nur die Leitung (org.edit, mit Person), einzeln je Person, über POST /api/lohnfreigabe-recht.
     Nie über PUT /api/bestand (Serverfeld, lohnfreigabeAusGespeichert), nie aus einer Sicherung, nie in einem neuen Betrieb.
   - Ziel nur eine aktive, nicht anonymisierte Person der Planung (EINZELRECHT_ROLLEN) — eine Rolle, die Monatsabschluss
     und Lohnausgabe schon sieht (staff.edit, Vollschreibrecht). Das Recht erweitert nur um die zweite Freigabe
     (lohnexport-freigeben, korrektur-freigeben); Bestätigen, Korrektur beginnen oder verwerfen bleiben bei der Leitung.
   - Nicht die Leitung selbst, keine zweite Identität derselben Person (gleiche Personalnummer, identitaet()).
   - Das Recht gilt der Rolle beim Erteilen: ein Rollenwechsel macht es wirkungslos, per PUT fällt es weg („entfallen“).
   - Nutzen (daten.mjs): nur mit Sitzung mit Person und bestandenem zweitem Faktor (personengebunden), nie Demo.
   - Verlauf am Betrieb (lohnfreigabeVerlauf: erteilt, entzogen, entfallen), Spur im Betriebsprotokoll (nur Kennungen).
   Dunkel hinter CENTRIC_LOHN_FREIGABE_PERSON (schalter.mjs lohnfreigabePersonAn).

   W59 (Betreiberentscheidung 04.12.2026 11:00 Nr. 1): In einem Betrieb mit genau einer aktiven Leitung wird eine Vergabe
   (auch an eine andere Person oder nach einem Entzug) erst wirksam, wenn der BETREIBER sie freigibt — mit frischem zweitem
   Faktor und einem vermerkten, unabhängigen Nachweis der Personenidentität (lohnfreigabe-vergabe.mjs
   betreiberFreigabeEntscheiden, POST /api/lohnfreigabe-betreiberfreigabe). Bis dahin trägt das Recht
   `betreiberFreigabe: { status: "ausstehend" }` und wirkt nicht („wartet“); die Karenz von 14 Tagen beginnt mit der Freigabe.
   Der Entzug wirkt weiter sofort. Maßgeblich ist die Zahl der Leitungen bei der Vergabe; Rechte ohne das Feld (vergeben,
   als es zwei Leitungen gab) bleiben, wie sie sind.
   ========================================================================== */

import { createHash } from "node:crypto";
import { isoKalendertag } from "./betriebszeit.mjs";
import { istTiefGefroren } from "./nachgeben.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const PERSONEN_SAUBER = new WeakMap();
function personenSauber(liste) {
  if (!Array.isArray(liste) || !istTiefGefroren(liste)) return false;
  const cached = PERSONEN_SAUBER.get(liste);
  if (cached !== undefined) return cached;
  let sauber = true;
  const ids = new Set();
  for (let i = 0; i < liste.length; i++) {
    const p = liste[i];
    if (!istObjekt(p)) { sauber = false; break; }
    const key = String(p.id);
    if (ids.has(key)) { sauber = false; break; }
    ids.add(key);
    if (hat(p, FELD) || (hat(p, STEMPEL) && typeof p[STEMPEL] !== "string")) {
      sauber = false;
      break;
    }
  }
  PERSONEN_SAUBER.set(liste, sauber);
  return sauber;
}

/* W52-Review (b, c): Karenz und Mindestalter.
   KARENZ_TAGE 14: Zwischen Vergabe und erster Wirkung liegen zwei Wochen, in denen alle Leitungen und der Betreiber die
   Meldung sehen (d) und eine Vergabe ohne Absprache zurücknehmen können.
   MINDESTALTER_TAGE 30: Person (Serverstempel angelegtAm) und persönlicher Zugang (Code oder Konto) bestehen bei der
   Vergabe seit mindestens einem vollen Abrechnungsmonat. Eine eigens angelegte Scheinperson müsste damit einen ganzen
   Monat im Dienstplan, in der Zeiterfassung und in der Personalliste aller Leitungen stehen, bevor sie das Recht bekommen
   kann — und danach noch die Karenz überstehen. Länger (etwa 90 Tage) sperrte neue Planungskräfte ein Quartal lang aus
   der Vertretung aus; kürzer läge innerhalb eines Abrechnungsmonats und wäre im Monatsabschluss nicht zwingend sichtbar. */
export const KARENZ_TAGE = 14;
export const MINDESTALTER_TAGE = 30;
/** W62 (Nacharbeit W59 Nr. 3): eine Vergabe, die auf die Betreiberfreigabe wartet, verfällt nach 30 Tagen ohne Freigabe —
    die Lage, auf der sie beruht (Rolle, Zugang, Zahl der Leitungen), ist dann nicht mehr frisch; die Leitung vergibt neu. */
export const WARTEN_TAGE = 30;
export const TAG_MS = 86400000;

/* W52-Review (Rücksicherung): Prüfwerte entzogener Rechte aus dem Widerrufbuch im Zustand (lohnfreigabe-zugang.mjs,
   widerrufbuchLaden). null: Buch nicht lesbar oder (noch) nicht geladen — dann gilt kein Einzelrecht (fail-closed). */
let WIDERRUFE = /** @type {Set<string>|null} */ (null);
/* Nacharbeit 2 (Befund 4, Hostverlust): Generation des Widerrufbuchs. Ein Recht wirkt nur, wenn es unter der laufenden
   Generation vergeben wurde (Feld `buch`); fehlt das Buch, entsteht eine neue — Rechte aus der verlorenen wirken nicht. */
let GENERATION = /** @type {string|null} */ (null);
/** @param {Set<string>|null} menge @param {string|null} [generation] */
export function widerrufeSetzen(menge, generation = null) {
  if (!(menge instanceof Set) || typeof generation !== "string" || !generation.trim()) {
    WIDERRUFE = null; GENERATION = null; return;
  }
  WIDERRUFE = menge; GENERATION = generation;
}
/** Die laufende Generation des Widerrufbuchs (null: nicht geladen oder nicht nutzbar). */
export const buchGeneration = () => GENERATION;
/** Prüfwert eines Buch-Eintrags (Kennungen ohne Personenbezug). @param {any[]} teile */
export const widerrufPruefwert = (teile) => createHash("sha256").update(`lohnfreigabe-widerruf|${teile.map(String).join("|")}`).digest("hex");

/** Rollen, denen die Leitung das Einzelrecht geben kann: nur die Planung (staff.edit, Vollschreibrecht, ohne org.edit). */
export const EINZELRECHT_ROLLEN = Object.freeze(["planer"]);
export const EINZELRECHT_VERLAUF_MAX = 500;
export const FELD = "lohnfreigabe";
const STEMPEL = "angelegtAm";
/** Der Prüfwert des Einzelrechts einer Person: die zufällige Kennung der Vergabe (seit dem W52-Review); ohne sie (Altbestand
    aus W52, nie aktiv) Betrieb, Person und Zeitpunkt. */
export const rechtPruefwert = (m, p) => {
  const r = p[FELD];
  return istObjekt(r) && typeof r.kennung === "string" && /^lf-[0-9a-f]{24}$/.test(r.kennung)
    ? widerrufPruefwert(["recht", r.kennung]) : widerrufPruefwert(["recht", m && m.id, p.id, r && r.am]);
};
export const VERLAUF = "lohnfreigabeVerlauf";
/** W59: Betreiberfreigabe am Recht (Serverfeld innerhalb von FELD). */
export const BETREIBER_FELD = "betreiberFreigabe";
const STANDARD = "lohnFreigabeStandard";

/** @param {any} m @param {any} id */
export const personVon = (m, id) => (Array.isArray(m && m.personen) ? m.personen : []).find((p) => istObjekt(p) && String(p.id) === String(id)) || null;

/** Aktiv: nicht anonymisiert, kein Demo-Eintrag, nicht vor `heute` ausgetreten. @param {any} p @param {string} heute */
export const personAktiv = (p, heute) => istObjekt(p) && !p.anonym && p.demo !== true
  && !(typeof p.austritt === "string" && p.austritt && p.austritt.slice(0, 10) < heute);


/** W59: Zahl der aktiven Leitungen; unter zwei braucht eine Vergabe die Betreiberfreigabe. @param {any} m @param {string} heute */
export const leitungenAktiv = (m, heute) => (Array.isArray(m && m.personen) ? m.personen : [])
  .filter((p) => istObjekt(p) && p.rolle === "leitung" && personAktiv(p, heute)).length;
/** @param {any} m @param {string} heute */
export const betreiberFreigabeNoetig = (m, heute) => leitungenAktiv(m, heute) < 2;

const TAG_ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** Echter Kalendertag JJJJ-MM-TT (kein 30.02.). @param {any} t */
export const tagGueltig = (t) => typeof t === "string" && TAG_ISO.test(t)
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
/** Gültiger betrieblicher Kalendertag (Europe/Berlin) aus einer ISO-Datums- oder Zeitzeichenkette, sonst null (nie RangeError). @param {any} v */
export const isoTag = (v) => isoKalendertag(v);
/** Kalendertag `iso` plus `n` Tage, null bei ungültigem Datum. @param {any} iso @param {number} n */
export const tagPlus = (iso, n) => {
  const tag = isoTag(iso);
  if (!tag || !Number.isFinite(n)) return null;
  return new Date(Date.parse(`${tag}T00:00:00Z`) + n * TAG_MS).toISOString().slice(0, 10);
};
/** Ist das gespeicherte Recht einer Person im Widerrufbuch (oder das Buch nicht nutzbar)? */
export const imBuch = (m, p) => WIDERRUFE === null || GENERATION === null || !istObjekt(p[FELD]) || p[FELD].buch !== GENERATION
  || WIDERRUFE.has(rechtPruefwert(m, p));

/**
 * Stand des Einzelrechts einer Person heute: "ok", "karenz" (vergeben, aber noch keine 14 Tage), "wartet" (W59: auf die
 * Betreiberfreigabe), "verfallen" (W62: 30 Tage ohne Betreiberfreigabe) oder "fehlt" (keins, entzogen laut Widerrufbuch, Rolle gewechselt, ausgetreten, anonymisiert,
 * Betreiberfreigabe in unbekannter Form). Schalter prüft der Aufrufer.
 * @param {any} m @param {any} id @param {string} heute
 */
export function einzelrechtStand(m, id, heute) {
  if (!istObjekt(m) || m.demo === true || !tagGueltig(heute)) return "fehlt";
  const p = personVon(m, id);
  if (!p || !personAktiv(p, heute) || !EINZELRECHT_ROLLEN.includes(p.rolle) || !istObjekt(p[FELD]) || p[FELD].rolle !== p.rolle
    || !isoTag(p[FELD].am) || imBuch(m, p)) return "fehlt";
  let ab = p[FELD].am;
  if (hat(p[FELD], BETREIBER_FELD)) {
    const bf = p[FELD][BETREIBER_FELD];
    if (istObjekt(bf) && bf.status === "ausstehend") {   // W62: ohne lesbares „seit“ verfallen (fail-closed)
      const grenze = tagPlus(bf.seit, WARTEN_TAGE);
      return grenze !== null && grenze > heute ? "wartet" : "verfallen";
    }
    if (!istObjekt(bf) || bf.status !== "freigegeben" || !isoTag(bf.am)) return "fehlt";   // fail-closed
    ab = bf.am;   // die Karenz beginnt mit der Freigabe
  }
  const abTag = tagPlus(ab, KARENZ_TAGE);
  return abTag !== null && abTag <= heute ? "ok" : "karenz";
}
/** Hat die Person heute ein wirksames Einzelrecht? @param {any} m @param {any} id @param {string} heute */
export const einzelrechtGueltig = (m, id, heute) => einzelrechtStand(m, id, heute) === "ok";
/** Zeitpunkt der Vergabe (ms) des gespeicherten Rechts, sonst null. @param {any} m @param {any} id */
export function einzelrechtVergabeMs(m, id) {
  const p = personVon(m, id);
  const t = p && istObjekt(p[FELD]) && typeof p[FELD].am === "string" ? Date.parse(p[FELD].am) : NaN;
  return Number.isFinite(t) ? t : null;
}
/** Serverstempel der Person (ms) oder null (ohne Stempel — gilt als „jung“, fail-closed). @param {any} m @param {any} id */
export function personAngelegtMs(m, id) {
  const p = personVon(m, id);
  const t = p && typeof p[STEMPEL] === "string" ? Date.parse(p[STEMPEL]) : NaN;
  return Number.isFinite(t) ? t : null;
}

/**
 * Serverfelder aus dem gespeicherten Stand (PUT /api/bestand, Wiederherstellung): Einzelrecht je Person (nach Kennung),
 * sein Verlauf und die Einführung des Standards (einstellungen.lohnFreigabeStandard). Mitgeschickt, verändert oder
 * weggelassen: wirkungslos. Ändert sich die Rolle einer Person mit Recht, fällt es weg (Verlauf „entfallen“).
 * @param {any} altM gespeicherter Betrieb @param {any} neuM übermittelter (oder zurückgeholter) Betrieb
 * W52-Review (c), Nacharbeit 2 (Befund 2): Der Serverstempel angelegtAm einer Person kommt aus dem gespeicherten Stand und
 * wird IMMER gesetzt, unabhängig vom Schalter: neue Person sowie NEU bei einem Rollenwechsel zu einer Rolle des
 * Einzelrechts, einer Namensänderung oder dem Leeren eines Austritts (die Frist von 30 Tagen beginnt neu). Ein Wert vom
 * Client zählt nie. Bestandsperson ohne Stempel: sie gilt als „jung“ (fail-closed) und bekommt ihn erst beim ersten
 * Vergabeversuch (`o.altStempeln`, Vergabeweg) — nicht bei jedem PUT, damit ein unveränderter Rundweg den gespeicherten
 * Stand wertgleich lässt (wp48-rundweg, rechtematrix-zeilen u. a.).
 * `o.neueBehalten` (Wiederherstellung): eine Person, die es heute nicht mehr gibt, behält den Stempel der Sicherung.
 * @param {{ am?: string, neueBehalten?: boolean, altStempeln?: boolean }} [o]
 */
export function lohnfreigabeAusGespeichert(altM, neuM, o = {}) {
  if (!istObjekt(neuM)) return neuM;
  const alt = istObjekt(altM) ? altM : {};
  const aus = { ...neuM };
  const altVerlauf = Array.isArray(alt[VERLAUF]) ? alt[VERLAUF] : null;
  const entfallen = [];
  const am = typeof o.am === "string" && Number.isFinite(Date.parse(o.am)) ? o.am : new Date().toISOString();
  const amTag = isoTag(am) || am.slice(0, 10);
  if (Array.isArray(neuM.personen)) {
    if (!(alt.personen === neuM.personen && o.altStempeln !== true && personenSauber(alt.personen))) {
      const altMap = new Map();
      if (Array.isArray(alt.personen)) {
        for (let i = 0; i < alt.personen.length; i++) {
          const ap = alt.personen[i];
          if (istObjekt(ap)) {
            const key = String(ap.id);
            if (!altMap.has(key)) altMap.set(key, ap);
          }
        }
      }
      let pGeaendert = false;
      const neuePersonen = neuM.personen.map((p) => {
        if (!istObjekt(p)) return p;
        const a = altMap.get(String(p.id)) || null;
        const stempel = a ? (fristNeu(a, p) || (o.altStempeln === true && typeof a[STEMPEL] !== "string") ? am : a[STEMPEL])
          : o.neueBehalten === true && typeof p[STEMPEL] === "string" && Number.isFinite(Date.parse(p[STEMPEL])) ? p[STEMPEL] : am;
        const hatAltFeld = !!(a && istObjekt(a[FELD]));
        const stempelGleich = typeof stempel === "string" ? p[STEMPEL] === stempel : !hat(p, STEMPEL);
        if (!hatAltFeld && !hat(p, FELD) && stempelGleich) return p;
        if (hatAltFeld && a.rolle === p.rolle && !austrittWirksamGeleert(a, p, amTag)
          && stempelGleich && p[FELD] === a[FELD]) return p;
        pGeaendert = true;
        const { [FELD]: _weg, [STEMPEL]: _st, ...ohne0 } = p; // eslint-disable-line no-unused-vars
        const ohne = typeof stempel === "string" ? { ...ohne0, [STEMPEL]: stempel } : ohne0;
        if (!a || !istObjekt(a[FELD])) return ohne;
        if (a.rolle !== p.rolle) { entfallen.push({ person: String(p.id), grund: "rolle" }); return ohne; }
        if (austrittWirksamGeleert(a, p, amTag)) { entfallen.push({ person: String(p.id), grund: "austritt" }); return ohne; }
        return { ...ohne, [FELD]: a[FELD] };
      });
      if (pGeaendert) aus.personen = neuePersonen;
    }
  }
  const verlauf = [...(altVerlauf || []), ...entfallen.map(({ person, grund }) => ({ aktion: "entfallen", person, am, grund }))];
  if (altVerlauf || entfallen.length) aus[VERLAUF] = verlauf.slice(-EINZELRECHT_VERLAUF_MAX); else delete aus[VERLAUF];
  if (istObjekt(neuM.einstellungen) || (istObjekt(alt.einstellungen) && hat(alt.einstellungen, STANDARD))) {
    const e = { ...(istObjekt(neuM.einstellungen) ? neuM.einstellungen : {}) };
    if (istObjekt(alt.einstellungen) && hat(alt.einstellungen, STANDARD)) e[STANDARD] = alt.einstellungen[STANDARD];
    else delete e[STANDARD];
    aus.einstellungen = e;
  }
  return aus;
}

/** W82 (Opus zu F4, Low): Rollen, die über Arbeitszeiten entscheiden (staff.edit: Leitung, Planung). Hier als Liste, weil
    rechte.mjs diese Datei importiert; gepinnt gegen rechte.mjs in pruefungen/w78-f4-selbstkorrektur.test.js (N7). */
export const ENTSCHEIDENDE_ROLLEN = Object.freeze(["leitung", "planer"]);

/** Beginnt die Frist (Mindestalter) für eine Person neu? Rollenwechsel zu einer Rolle des Einzelrechts oder (W82) zu einer
    entscheidenden Rolle — gilt für Lohnfreigabe und Korrekturentscheidung gleich —, anderer Name, geleerter Austritt. */
const austrittGesetzt = (p) => typeof p.austritt === "string" && p.austritt.trim() !== "";
const austrittWirksamGeleert = (a, p, heute) => austrittGesetzt(a) && !austrittGesetzt(p)
  && /^\d{4}-\d{2}-\d{2}/.test(a.austritt) && a.austritt.slice(0, 10) < heute;
const fristNeu = (a, p) => ((EINZELRECHT_ROLLEN.includes(p.rolle) || ENTSCHEIDENDE_ROLLEN.includes(p.rolle)) && a.rolle !== p.rolle)
  || String(a.vorname ?? "") !== String(p.vorname ?? "") || String(a.nachname ?? "") !== String(p.nachname ?? "")
  || (austrittGesetzt(a) && !austrittGesetzt(p));

/** Neuer Betrieb, neuer Raum: ohne Einzelrechte, ohne Verlauf, ohne Einführung; jede Person mit Serverstempel „jetzt“.
    @param {any} m @param {string} [am] */
export function lohnfreigabeVerwerfen(m, am = new Date().toISOString()) {
  if (!istObjekt(m)) return m;
  const aus = { ...m };
  delete aus[VERLAUF];
  if (Array.isArray(aus.personen)) aus.personen = aus.personen.map((p) => {
    if (!istObjekt(p)) return p;
    const { [FELD]: _weg, [STEMPEL]: _st, ...rest } = p; // eslint-disable-line no-unused-vars
    return { ...rest, [STEMPEL]: am };
  });
  if (istObjekt(aus.einstellungen) && hat(aus.einstellungen, STANDARD)) {
    const { [STANDARD]: _weg, ...rest } = aus.einstellungen; // eslint-disable-line no-unused-vars
    aus.einstellungen = rest;
  }
  return aus;
}
