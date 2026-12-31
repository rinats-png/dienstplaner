/* ==========================================================================
   EINSATZNACHWEIS — Erfassen und Bestätigen ungeplant verlängerter Einsätze (N08C / N08C-REST, Entscheidung 11.12.2026)

   Ein Nachweis hält EINEN zusammenhängenden Einsatz mit Beginn und Ende fest (Betriebszeit Europe/Berlin) und wer ihn
   erfasst und darüber entschieden hat. Er ändert KEINE Ist-Zeit, keinen Stempel, kein Stundenkonto, keinen Abschluss und
   keine Lohnausgabe (jede Übernahme dorthin braucht eine gesonderte Risikoprüfung). Deshalb liegt er nicht im Bestand,
   sondern in der Ablage je Raum und Betrieb — kein Speichern und keine Kopie des Bestands kann ihn ändern.

   Regeln:
   - Erfassen: die Person selbst oder eine Leitung.
   - Entscheiden: nur eine aktive Leitung, einmal; Einträge werden nie geändert oder entfernt.
   - Vier Augen: Wer entscheidet, ist weder erfassend noch betroffen — auch nicht über einen zweiten Zugang derselben
     Person (`gleich`, Personenverknüpfung). Selbstbestätigung nur, wenn es im Betrieb nur EINE berechtigte Leitungsperson
     gibt, ausdrücklich angefordert und begründet; sie wird als solche vermerkt. Ob sie im Einzelfall zulässig ist,
     bewertet CENTRIC nicht.
   - Ein Einsatz, der einen abgeschlossenen Monat berührt, wird weder erfasst noch bestätigt (Ablehnen bleibt möglich).
   - Keine Sperre nach Dauer außer der technischen Plausibilitätsgrenze (Tippfehler im Jahr); nichts wird gekürzt.
   - Ab 72 Stunden schwerwiegender Befund: Jede Entscheidung braucht dann ein festgehaltenes Prüfergebnis. „Bestätigt“
     heisst „so geleistet“, nie „rechtmässig“; Planung und Ruhezeitprüfung bleiben unberührt.
   Rein, ohne Uhr und ohne Ablage.
   ========================================================================== */
import { createHash } from "node:crypto";
import { einsatzAbschlussSperre, dauerBefunde } from "./einsatz.mjs";
import { alterFuerPerson } from "./schutzpruefung.mjs";
import { aktivePerson } from "./personengueltig.mjs";
import { personalnummerNorm } from "./personalnummer.mjs";
import { personalnummerWirksam } from "./personenverknuepfung.mjs";
import { zeitpunktAusWanduhrErgebnis, betriebstag } from "./betriebszeit.mjs";

export const NACHWEIS_PRAEFIX = "einsatznachweis:";
export const nachweisSchluessel = (raum, mandantId) =>
  `${NACHWEIS_PRAEFIX}${raum}:${createHash("sha256").update(String(mandantId)).digest("hex")}`;

export const NACHWEIS_ANLAESSE = Object.freeze(["notlage", "sonstiges"]);
export const BEGRUENDUNG = Object.freeze({ min: 10, max: 300 });
/** Höchstzahl je Betrieb (Schutz der Ablage, kein Fachwert). */
export const NACHWEISE_MAX = 2000;
/** Technische Grenze gegen Tippfehler im Datum (kein Fachwert): länger ist kein Einsatz. */
export const NACHWEIS_HOECHST_TAGE = 366;

/** Befunde eines Nachweises, aus seinen Zeiten gerechnet (nichts gespeichert). @param {any} m @param {any} e Nachweis */
export function nachweisBefunde(m, e) {
  const p = (m && Array.isArray(m.personen) ? m.personen : []).find((x) => x && String(x.id) === e.personId);
  const alter = p ? alterFuerPerson(p, betriebstag(new Date(e.startAm))) : null;
  const b = dauerBefunde({ anwesenheitMin: (Date.parse(e.endeAm) - Date.parse(e.startAm)) / 60000, pauseMin: e.pauseMin,
    jugendlich: alter !== null && alter < 18 });
  return [...b.dauer, ...b.recht];
}
const schwer = (m, e) => nachweisBefunde(m, e).some((b) => b.art === "schwerwiegend");
const sperre = (m, startAm, endeAm) => einsatzAbschlussSperre(m, startAm, endeAm, undefined, NACHWEIS_HOECHST_TAGE);

const nein = (status, code, fehler) => ({ ok: false, status, code, fehler });
const WANDUHR = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)$/;
const zeitpunkt = (x) => {
  const t = typeof x === "string" ? WANDUHR.exec(x) : null;
  const z = t ? zeitpunktAusWanduhrErgebnis(t[1], Number(t[2]) * 60 + Number(t[3])) : null;
  return z && z.ok ? new Date(z.ms).toISOString() : null;
};
const text = (x) => (typeof x === "string" ? x.trim() : "");

/**
 * Aufbewahrung und Anonymisierung (bestehende Regeln, keine eigene Frist): Nachweise, deren Ende vor dem Stichtag der
 * Plandaten liegt, gehen; bei anonymisierten Personen gehen die Freitexte (wie im Nachtragsprotokoll).
 * @param {any[]} liste @param {{stichtag?: string|null, anonym?: Set<string>}} [o]
 */
export function nachweiseRaeumen(liste, { stichtag = null, anonym = new Set() } = {}) {
  let entfernt = 0, geleert = 0;
  const aus = [];
  for (const e of liste) {
    if (stichtag && betriebstag(new Date(e.endeAm)) < stichtag) { entfernt++; continue; }
    if (anonym.has(String(e.personId)) && (e.begruendung || e.entscheidungsgrund)) {
      geleert++;
      const rest = { ...e, begruendung: "", grundGeloescht: true };
      delete rest.entscheidungsgrund;
      aus.push(rest);
      continue;
    }
    aus.push(e);
  }
  return { liste: aus, entfernt, geleert };
}

/**
 * Aus einer Betriebssicherung nur ERGÄNZEN, was fehlt: Vorhandene Einträge (samt Entscheidung) werden nie ersetzt oder
 * entfernt. Gelöschtes kommt nicht zurück: vor dem Stichtag, anonymisiert (ohne Freitext) oder Person nicht im Betrieb.
 * @param {any[]} liste heutiger Stand @param {any} gesichert Liste aus der Sicherung
 * @param {{stichtag?: string|null, anonym?: Set<string>, personen: Set<string>}} o
 */
export function nachweiseErgaenzen(liste, gesichert, { stichtag = null, anonym = new Set(), personen }) {
  const da = new Set(liste.map((e) => e.id));
  const aktivNachPerson = new Map();
  for (const x of liste) {
    if (!x || x.status === "abgelehnt") continue;
    const pid = String(x.personId);
    let arr = aktivNachPerson.get(pid);
    if (!arr) { arr = []; aktivNachPerson.set(pid, arr); }
    arr.push(x);
  }
  const fehlend = (Array.isArray(gesichert) ? gesichert : []).filter((e) => {
    if (!e || typeof e.id !== "string" || da.has(e.id) || !personen.has(String(e.personId)) || !Number.isFinite(Date.parse(e.endeAm))) return false;
    if (e.status === "abgelehnt") return true;
    /* Inzwischen für dieselbe Zeit neu erfasst: der heutige Eintrag gilt. */
    const arr = aktivNachPerson.get(String(e.personId));
    return !arr || !arr.some((x) => x.startAm < e.endeAm && e.startAm < x.endeAm);
  });
  const neu = nachweiseRaeumen(fehlend, { stichtag, anonym }).liste.slice(0, Math.max(0, NACHWEISE_MAX - liste.length));
  return { liste: neu.length ? [...liste, ...neu] : liste, ergaenzt: neu.length };
}

/** Hinweis der Auskunft zu fremden Freitexten. */
export const NACHWEIS_AUSKUNFT_HINWEIS = "Begründungen und Entscheidungsgründe anderer Personen sind nicht enthalten — sie können "
  + "Angaben zu Dritten tragen (Art. 15 Abs. 4 DSGVO); die Leitung gibt sie nach Prüfung heraus.";

/** Die Nachweise einer Person für die Auskunft: Kennungen anderer Personen nur als Rolle, Freitexte nur die eigenen.
 * @param {any[]} liste @param {string|number} pid @param {Map<string, string>} rollen Kennung → Rolle */
export function nachweiseFuerAuskunft(liste, pid, rollen) {
  const ich = String(pid);
  const wer = (id) => (String(id) === ich ? "selbst" : rollen.get(String(id)) || "andere Person");
  return liste.filter((e) => e.personId === ich).map((e) => {
    const r = { ...e, erfasstVon: wer(e.erfasstVon), ...(e.entschiedenVon !== undefined ? { entschiedenVon: wer(e.entschiedenVon) } : {}) };
    if (String(e.erfasstVon) !== ich) delete r.begruendung;
    if (String(e.entschiedenVon) !== ich) delete r.entscheidungsgrund;
    delete r.id;
    delete r.personId;
    return r;
  }).sort((a, b) => String(a.startAm).localeCompare(String(b.startAm)));
}

/** Aktive Leitungen des Betriebs am Tag `heute`. */
export const leitungen = (m, heute) => (Array.isArray(m && m.personen) ? m.personen : [])
  .filter((p) => p && p.rolle === "leitung" && aktivePerson(m, p.id, heute)).map((p) => String(p.id));

/**
 * @param {any[]} liste gespeicherte Nachweise @param {any} m Betrieb
 * @param {{wer: string, leitung: boolean, rumpf: any, jetzt: Date, id: string}} o
 */
export function nachweisErfassen(liste, m, { wer, leitung, rumpf, jetzt, id }) {
  const personId = String(rumpf.person ?? "");
  if (!leitung && personId !== wer) return nein(403, "NICHT_BERECHTIGT", "Erfassen darf nur die betroffene Person selbst oder die Leitung.");
  const p = (Array.isArray(m.personen) ? m.personen : []).find((x) => x && String(x.id) === personId);
  if (!p || p.anonym) return nein(404, "PERSON", "Person nicht gefunden.");
  const startAm = zeitpunkt(rumpf.beginn), endeAm = zeitpunkt(rumpf.ende);
  if (!startAm || !endeAm) return nein(422, "ZEIT", "Bitte Beginn und Ende mit Datum und Uhrzeit angeben.");
  if (Date.parse(endeAm) <= Date.parse(startAm)) return nein(422, "ZEIT", "Das Ende liegt nicht nach dem Beginn.");
  if (Date.parse(endeAm) > jetzt.getTime()) return nein(422, "ZEIT", "Erfasst wird nur ein beendeter Einsatz.");
  const pauseMin = rumpf.pauseMin === undefined || rumpf.pauseMin === null || rumpf.pauseMin === "" ? 0 : rumpf.pauseMin;
  if (!Number.isInteger(pauseMin) || pauseMin < 0) return nein(422, "PAUSE", "Die Pause ist eine Zahl in Minuten.");
  const dauerMin = (Date.parse(endeAm) - Date.parse(startAm)) / 60000;
  if (pauseMin >= dauerMin) return nein(422, "PAUSE", "Die Pause muss kürzer sein als der Einsatz.");
  if (dauerMin > NACHWEIS_HOECHST_TAGE * 1440) return nein(422, "ZEIT", `Mehr als ${NACHWEIS_HOECHST_TAGE} Tage: Bitte das Datum prüfen. Es wurde nichts erfasst.`);
  if (sperre(m, startAm, endeAm)) return nein(409, "ABGESCHLOSSEN", "Der Einsatz berührt einen abgeschlossenen Monat. Es wurde nichts erfasst.");
  if (!NACHWEIS_ANLAESSE.includes(rumpf.anlass)) return nein(422, "ANLASS", "Bitte den Anlass wählen.");
  const begruendung = text(rumpf.begruendung);
  if (begruendung.length < BEGRUENDUNG.min || begruendung.length > BEGRUENDUNG.max)
    return nein(422, "BEGRUENDUNG", `Bitte begründen (${BEGRUENDUNG.min} bis ${BEGRUENDUNG.max} Zeichen).`);
  if (liste.some((e) => e.personId === personId && e.status !== "abgelehnt" && e.startAm < endeAm && startAm < e.endeAm))
    return nein(409, "UEBERSCHNEIDUNG", "Für diese Zeit gibt es schon einen Nachweis.");
  if (liste.length >= NACHWEISE_MAX) return nein(409, "VOLL", "Es lassen sich keine weiteren Nachweise anlegen.");
  const eintrag = { id, personId, startAm, endeAm, pauseMin, anlass: rumpf.anlass, begruendung, status: "erfasst",
    erfasstVon: wer, erfasstAm: jetzt.toISOString() };
  return { ok: true, eintrag, liste: [...liste, eintrag] };
}

/**
 * Für „gibt es nur EINE Leitungsperson?“: nur sicher dieselbe — gleiche Kennung oder HEUTE dieselbe wirksame
 * Personalnummer. Frühere Nummern zählen hier nicht (im Zweifel keine Selbstbestätigung). @param {any} m
 */
export const heuteDieselbe = (m) => {
  const nummer = (id) => personalnummerNorm(personalnummerWirksam((m.personen || []).find((p) => p && String(p.id) === String(id))));
  return (a, b) => String(a) === String(b) || (!!nummer(a) && nummer(a) === nummer(b));
};

/**
 * Entscheidungsweg für `wer`: „unabhaengig“, „selbst“ (nur eine berechtigte Leitungsperson) oder null.
 * @param {any} e @param {string} wer @param {string[]} leiter aktive Leitungen
 * @param {(a: string, b: string) => boolean} gleich weit (auch frühere Nummern): schließt die Unabhängigkeit aus
 * @param {(a: string, b: string) => boolean} [sicher] eng (heuteDieselbe): erlaubt die Selbstbestätigung
 */
export function entscheidungsweg(e, wer, leiter, gleich, sicher = (a, b) => a === b) {
  if (!leiter.includes(wer)) return null;
  if (!gleich(wer, e.erfasstVon) && !gleich(wer, e.personId)) return "unabhaengig";
  return leiter.every((l) => sicher(wer, l)) ? "selbst" : null;
}

/**
 * @param {any[]} liste @param {any} m
 * @param {{wer: string, rumpf: any, jetzt: Date, gleich: (a: string, b: string) => boolean}} o
 */
export function nachweisEntscheiden(liste, m, { wer, rumpf, jetzt, gleich }) {
  const e = liste.find((x) => x.id === rumpf.id);
  if (!e) return nein(404, "NACHWEIS", "Diesen Nachweis gibt es nicht.");
  if (e.status !== "erfasst") return nein(409, "ENTSCHIEDEN", "Über diesen Nachweis ist schon entschieden.");
  if (rumpf.entscheidung !== "bestaetigen" && rumpf.entscheidung !== "ablehnen") return nein(422, "ENTSCHEIDUNG", "Bitte bestätigen oder ablehnen.");
  const weg = entscheidungsweg(e, wer, leitungen(m, betriebstag(jetzt)), gleich, heuteDieselbe(m));
  if (!weg) return nein(409, "VIER_AUGEN", "Darüber muss eine andere Leitungsperson entscheiden.");
  const ja = rumpf.entscheidung === "bestaetigen";
  if (ja && sperre(m, e.startAm, e.endeAm)) return nein(409, "ABGESCHLOSSEN", "Der Einsatz berührt einen abgeschlossenen Monat. Er lässt sich nicht mehr bestätigen.");
  const grund = text(rumpf.begruendung);
  if (grund.length > BEGRUENDUNG.max) return nein(422, "BEGRUENDUNG", `Höchstens ${BEGRUENDUNG.max} Zeichen.`);
  if (weg === "selbst" && rumpf.selbstbestaetigung !== true) return nein(409, "SELBSTBESTAETIGUNG", "Das wäre eine Selbstbestätigung. Sie muss ausdrücklich erklärt und begründet werden.");
  if ((weg === "selbst" || !ja || schwer(m, e)) && grund.length < BEGRUENDUNG.min) return nein(422, "BEGRUENDUNG", `Bitte begründen (mindestens ${BEGRUENDUNG.min} Zeichen).`);
  const eintrag = { ...e, status: ja ? "bestaetigt" : "abgelehnt", entschiedenVon: wer, entschiedenAm: jetzt.toISOString(),
    ...(grund ? { entscheidungsgrund: grund } : {}), ...(weg === "selbst" ? { selbstbestaetigt: true } : {}) };
  return { ok: true, eintrag, liste: liste.map((x) => (x === e ? eintrag : x)) };
}
