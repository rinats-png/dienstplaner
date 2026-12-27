/* ==========================================================================
   LOHNARTEN JE BETRIEB (W9-Lohn 2; Betreiberentscheidung 03.12. §5, Abgleich A-5)

   Jeder Betrieb führt seinen eigenen Lohnartenschlüssel. Bis hierher war
   `lohnarten` Betreiberstamm ohne Editor (rechte.mjs, BETREIBERSTAMM), und die
   Startwerte LOHNARTEN_STD (lohnrechnung.mjs) galten, wo nichts gesetzt war.

   Hier: Prüfung und Setzen mit Quelle, Gültigkeit und Änderungshistorie.
   - Quelle ist Pflicht für jede gesetzte Lohnart (woher die Nummer stammt,
     etwa der Lohnartenschlüssel des Lohnbüros). Die Startwerte tragen keine
     Quelle — sie sind keine DATEV- oder Gesetzesvorgabe und heißen so.
   - Gültigkeit (gueltigAb/gueltigBis, Kalendertage) ist Angabe, keine
     Umrechnung: Eine Lohnart, die im Monat nicht gilt, ergibt einen Hinweis
     (gueltigkeitHinweise), keine andere Nummer. Ein abgeschlossener Monat
     rechnet ohnehin mit den eingefrorenen Lohnarten.
   - Den Verlauf schreibt nur der Server (lohnartenSetzen): je Lohnart der
     vorige Stand mit Zeitpunkt und Person. Mitgeschickter Verlauf wirkt nicht.

   Geschrieben wird über POST /api/lohnarten (Schalter CENTRIC_LOHNARTEN_EDITOR,
   Recht wie der Lohnexport). Der allgemeine Schreibweg bleibt unverändert: Für
   ihn ist `lohnarten` weiter Betreiberstamm und geht auf den gespeicherten Stand.
   W9-Lohn 3: Die Mehrarbeit (1200) trägt wahlweise `form: "zuwachs"` (Monatszuwachs
   statt Kontostand; fehlt sie, gilt der Kontostand). Setzen nur mit dem Schalter
   CENTRIC_LOHN_MEHRARBEIT_WAHL; ohne ihn rechnet der Abschluss immer mit dem
   Kontostand (mehrarbeitFormDunkel), auch wenn eine Wahl gespeichert ist.
   Rein: keine Ablage, keine Uhr (Zeitpunkt kommt herein).
   ========================================================================== */
import { LOHNARTEN_STD } from "./lohnrechnung.mjs";

export const LOHNART_SCHLUESSEL = Object.freeze(Object.keys(LOHNARTEN_STD));
export const VERLAUF_MAX = 50;
export const STARTWERT_TEXT = "Startwert, keine Vorgabe — übliche Hausnummer, nicht von DATEV oder einem Gesetz vorgegeben";
export const MEHRARBEIT_ANNAHMEN_HINWEIS = "Unbestätigte Annahme: Lohnart 1200 (Mehrarbeit, Kontostand, vorläufig) rechnet als Startwert mit dem Stundenkonto zum Monatsende (wahlweise Monatszuwachs). Daraus wird keine automatische Auszahlung eines Monatswerts abgeleitet. Ob Auszahlung, Ausgleich, Überstundenzuschläge oder Steuerfreiheit (etwa § 3b EStG bei Zuschlagsarten) zutreffen, ist nicht hinterlegt und vor dem produktiven Lohnlauf mit Lohnbüro, Steuerberatung bzw. Tarifvertrag zu klären.";

const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const TAG = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const tagGueltig = (t) => typeof t === "string" && TAG.test(t) && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
const text = (w) => (typeof w === "string" ? w.trim() : "");
const hatSteuerzeichen = (w) => [...text(w)].some((z) => z.charCodeAt(0) < 32 || z.charCodeAt(0) === 127);
/** Die Felder, die eine Lohnart ausmachen (Vergleich, Verlauf). */
const FELDER = ["nr", "text", "quelle", "gueltigAb", "gueltigBis"];
/** Formen der Mehrarbeit: der Kontostand (Vorgabe, ohne Feld) oder der Zuwachs des Monats. */
export const MEHRARBEIT_FORMEN = Object.freeze(["kontostand", "zuwachs"]);

/**
 * Ist die Eingabe eine vollständige, gültige Lohnartenliste? Alle Schlüssel der Startwerte, keine anderen.
 * @returns {string|null} der Grund, oder null
 */
export function lohnartenFehler(la) {
  if (!objekt(la)) return "Lohnarten: kein Objekt.";
  for (const k of Object.keys(la)) if (!LOHNART_SCHLUESSEL.includes(k)) return `Lohnarten: unbekannte Lohnart „${String(k).slice(0, 40)}“.`;
  for (const k of LOHNART_SCHLUESSEL) {
    const e = la[k];
    if (!objekt(e)) return `Lohnarten: „${k}“ fehlt.`;
    if (typeof e.nr !== "string" || !/^[0-9A-Za-z]{1,10}$/.test(e.nr)) return `Lohnart „${k}“: Nummer 1–10 Ziffern oder Buchstaben.`;
    if (!text(e.text) || text(e.text).length > 80 || hatSteuerzeichen(e.text)) return `Lohnart „${k}“: Bezeichnung 1–80 Zeichen ohne Steuerzeichen.`;
    if (text(e.quelle).length < 3 || text(e.quelle).length > 200 || hatSteuerzeichen(e.quelle)) return `Lohnart „${k}“: Quelle 3–200 Zeichen ohne Steuerzeichen (woher die Nummer stammt).`;
    if (e.form !== undefined && e.form !== null && e.form !== "") {
      if (k !== "mehrarbeit") return `Lohnart „${k}“: eine Form (Kontostand oder Zuwachs) hat nur die Mehrarbeit.`;
      if (!MEHRARBEIT_FORMEN.includes(e.form)) return "Lohnart „mehrarbeit“: Form ist Kontostand oder Zuwachs.";
    }
    if (e.gueltigAb !== undefined && e.gueltigAb !== null && e.gueltigAb !== "" && !tagGueltig(e.gueltigAb))
      return `Lohnart „${k}“: gültig ab ist kein Kalendertag.`;
    if (e.gueltigBis !== undefined && e.gueltigBis !== null && e.gueltigBis !== "") {
      if (!tagGueltig(e.gueltigBis)) return `Lohnart „${k}“: gültig bis ist kein Kalendertag.`;
      if (tagGueltig(e.gueltigAb) && e.gueltigBis < e.gueltigAb) return `Lohnart „${k}“: gültig bis liegt vor gültig ab.`;
    }
  }
  return null;
}

/** Eine Lohnart ohne Verlauf, nur mit gesetzten Feldern (Vergleich, Ablage).
    `startwert` ist ein reiner Server-Marker für ungesetzte Vorgaben (lohnartenWirksam) und wird nur für den Verlauf übernommen. */
function kern(e, mitStartwert = false) {
  const aus = {};
  for (const f of FELDER) {
    const w = f === "nr" ? e[f] : text(e[f]);
    if (w) aus[f] = w;
  }
  if (e.form === "zuwachs") aus.form = "zuwachs";
  if (mitStartwert && e.startwert === true) aus.startwert = true;
  return aus;
}

/** Die wirksamen Lohnarten eines Betriebs: eigene oder je Schlüssel der Startwert (gekennzeichnet). */
export function lohnartenWirksam(m) {
  const eigene = objekt(m && m.lohnarten) ? m.lohnarten : {};
  return Object.fromEntries(LOHNART_SCHLUESSEL.map((k) => [k, objekt(eigene[k]) ? eigene[k]
    : { nr: LOHNARTEN_STD[k].nr, text: LOHNARTEN_STD[k].text, startwert: true }]));
}

/**
 * Lohnarten setzen (Server). Rückgabe: { mandant, geaendert } oder { status, grund }.
 * @param {any} m gespeicherter Betrieb
 * @param {{lohnarten?: any}} r Rumpf
 * @param {{personId?: any, name?: any, rolle?: any}} wer
 * @param {Date} jetzt
 * @param {{mehrarbeitWahl?: boolean}} [opt] mehrarbeitWahl: Schalter CENTRIC_LOHN_MEHRARBEIT_WAHL an
 */
export function lohnartenSetzen(m, r, wer, jetzt, opt = {}) {
  const ein = r && r.lohnarten;
  const fehler = lohnartenFehler(ein);
  if (fehler) return { status: 422, grund: fehler };
  if (!(jetzt instanceof Date) || !Number.isFinite(jetzt.getTime()))
    return { status: 400, grund: "Ungültiger Zeitpunkt." };
  if (ein.mehrarbeit.form === "zuwachs" && (!opt || opt.mehrarbeitWahl !== true))
    return { status: 422, grund: "Mehrarbeit als Monatszuwachs ist in dieser Version nicht freigeschaltet. Bitte Kontostand wählen." };
  const alt = lohnartenWirksam(m);
  const von = { personId: wer && wer.personId !== undefined ? wer.personId : null, name: (wer && wer.name) || null, rolle: (wer && wer.rolle) || null };
  const neu = {}, geaendert = [];
  for (const k of LOHNART_SCHLUESSEL) {
    const vorher = alt[k];
    const nachher = kern(ein[k], false);
    const verlauf = Array.isArray(vorher.verlauf) ? vorher.verlauf : [];
    if (JSON.stringify(kern(vorher, false)) === JSON.stringify(nachher)) {
      neu[k] = vorher.startwert && !vorher.quelle ? { nr: vorher.nr, text: vorher.text } : vorher;
      continue;
    }
    if (verlauf.length >= VERLAUF_MAX)
      return { status: 409, grund: `Lohnart „${k}“: Der Verlauf ist voll (${VERLAUF_MAX} Änderungen). Bitte mit dem Betreiber klären.` };
    geaendert.push(k);
    neu[k] = { ...nachher, verlauf: [...verlauf, { ...kern(vorher, true), bis: jetzt.toISOString(), geaendertVon: von }] };
  }
  if (!geaendert.length) return { status: 409, grund: "Nichts geändert." };
  return { mandant: { ...m, lohnarten: neu }, geaendert };
}

/**
 * Lohnarten aus einem Betreiberweg (W14 I-4: Anlegen mit eigenem Inhalt). Ohne Lohnarten (fehlt, null) unverändert;
 * sonst geprüft wie der Editor (lohnartenFehler) und nur mit Nummer, Bezeichnung, Quelle und Gültigkeit übernommen —
 * Verlauf und Mehrarbeitswahl entstehen nur über POST /api/lohnarten. Rückgabe { mandant } oder { grund }.
 */
export function lohnartenEinlass(m) {
  if (!objekt(m) || m.lohnarten === undefined || m.lohnarten === null) return { mandant: m };
  const fehler = lohnartenFehler(m.lohnarten);
  if (fehler) return { grund: fehler };
  return { mandant: { ...m, lohnarten: Object.fromEntries(LOHNART_SCHLUESSEL.map((k) => {
    const { form: _f, startwert: _s, ...rest } = kern(m.lohnarten[k]); // eslint-disable-line no-unused-vars
    return [k, rest];
  })) } };
}

/**
 * Der Betrieb, wie der Abschluss ihn ohne den Schalter CENTRIC_LOHN_MEHRARBEIT_WAHL sieht: Mehrarbeit als Kontostand.
 * Nur für die Rechnung (Einfrieren) — der gespeicherte Betrieb behält seine Wahl. Ohne Wahl derselbe Gegenstand.
 */
export function mehrarbeitFormDunkel(m) {
  const la = objekt(m) && objekt(m.lohnarten) ? m.lohnarten : null;
  if (!la || !objekt(la.mehrarbeit) || la.mehrarbeit.form === undefined) return m;
  const { form: _f, ...ma } = la.mehrarbeit; // eslint-disable-line no-unused-vars
  return { ...m, lohnarten: { ...la, mehrarbeit: ma } };
}

const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const datum = (t) => `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`;
/** Hinweise, wenn eine Lohnart im Monat JJJJ-MM nicht (vollständig) gilt. Keine andere Nummer, nur der Hinweis. */
export function gueltigkeitHinweise(la, ym) {
  if (typeof ym !== "string" || !MONAT.test(ym)) return [];
  const erster = `${ym}-01`;
  const [j, mo] = ym.split("-").map(Number);
  const letzter = new Date(Date.UTC(j, mo, 0)).toISOString().slice(0, 10);
  const aus = [];
  for (const k of LOHNART_SCHLUESSEL) {
    const e = objekt(la) ? la[k] : null;
    if (!objekt(e)) continue;
    const name = `Lohnart ${e.nr} (${e.text})`;
    if (tagGueltig(e.gueltigAb) && e.gueltigAb > erster) aus.push(`${name} gilt erst ab ${datum(e.gueltigAb)}.`);
    if (tagGueltig(e.gueltigBis) && e.gueltigBis < letzter) aus.push(`${name} gilt nur bis ${datum(e.gueltigBis)}.`);
  }
  return aus;
}
