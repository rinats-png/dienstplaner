/* ==========================================================================
   KORREKTURWORKFLOW (WP-14): Antrag → Freigabe → Ist

   Der Stempel ist das unveränderliche Original (WP-06). Wer sich vertippt,
   vergessen oder zu früh ausgestempelt hat, beantragt eine Korrektur:

     1. Die Person stellt einen Antrag an ihrem Stempel: gewünschter Beginn,
        gewünschtes Ende, Pause, Grund.
     2. Leitung oder Planung (staff.edit) entscheiden: genehmigen oder mit
        Begründung ablehnen. Die Person kann einen offenen Antrag
        zurückziehen.
     3. Genehmigt wird als Korrekturereignis am Stempel (korrekturAnhaengen:
        vorher, nachher, wer, wann, Grund, dazu die Antrags-Kennung und die
        Regelhinweise). Erst dann ändert sich die Ist-Zeit.

   Der Antrag liegt am Stempel selbst (einstempeln[k].antraege, nur anhängen
   und Status fortschreiben): Er hat dieselbe Sichtbarkeit wie der Stempel
   (Beschäftigte und Betriebsrat die eigenen, die Schichtverantwortung keine
   fremden — H8+), dieselbe Monatsscherbe, dieselbe Aufbewahrung. Das Original
   bleibt unverändert; der Antrag nennt Original und bisherige Ist-Zeit.

   Für Tage ohne Stempel gibt es den Antrag nicht: Dort bleibt es bei
   „Zeiten bestätigen" (Selbstauskunft) bzw. der Eintragung durch die Leitung.
   Ein Antrag auf einen Tag mit offenem Beginn (START_FEHLT, START_VERALTET,
   KONFLIKT, Ende fehlt) ist der Weg, ihn aufzulösen.
   ========================================================================== */

import { pauseZuLang } from "./zeitregeln.mjs";
import { korrekturAnhaengen, pauseFuerKorrektur, geplant24Stunden, zeitumstellungSperre, BEGINN_GLEICH_ENDE, KORREKTUR_GRUND_MIN, KORREKTUR_GRUND_MAX } from "./stempelintegritaet.mjs";
import { berlinZeitpunkt } from "./zeiterfassung.mjs";
import { istStand } from "./istdaten.mjs";
import { kalendertagEcht, UNGUELTIGER_KALENDERTAG } from "./betriebszeit.mjs";
import { schreibwegPruefen } from "./zeitmodell.mjs";

export const ANTRAG_RUECKBLICK_TAGE = 62;
/** N3 (WP-14b): Text bei einem Ende nach „jetzt“ — die Oberfläche zeigt ihn am Feld „Ende“ (W9-B6). */
export const ENDE_ZUKUNFT = "Das Ende liegt in der Zukunft. Eine Korrektur gilt für Zeiten, die schon vorbei sind.";
/**
 * Liegt das Ende nach `jetzt` (Berliner Wanduhr; Ende ≤ Beginn = Folgetag)? Eine Regel für Server und Oberfläche (W9-B6).
 * @param {string} datum @param {string} start @param {string} ende @param {Date} jetzt
 */
export function endeInZukunft(datum, start, ende, jetzt) {
  const endeAm = berlinZeitpunkt(ende <= start ? tagPlus(datum, 1) : datum, ende);
  return endeAm !== null && endeAm > jetzt.getTime();
}
export const ANTRAEGE_JE_STEMPEL_MAX = 20;
/** W78 F4: Länge des Grunds der Betreiberfreigabe eines Antrags in eigener Sache (wie die Datenrettung, W78 P6 (5)). */
export const KORREKTUR_BETREIBER_GRUND = Object.freeze({ min: 20, max: 300 });
export const ANTRAG_STATUS = ["offen", "genehmigt", "abgelehnt", "zurueckgezogen"];

const TAG = /^\d{4}-\d{2}-\d{2}$/;
const UHR = /^([01]\d|2[0-3]):[0-5]\d$/;
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const tagPlus = (t, n) => new Date(Date.parse(`${t}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const wer = (w) => ({ personId: w && w.personId !== undefined ? w.personId : null, name: (w && w.name) || null, rolle: (w && w.rolle) || null });

/**
 * Einen Antrag stellen — für die eigene Person und einen Stempel der letzten Tage.
 * @param {any} m  gespeicherter Betrieb
 * @param {{personId: (string|number), name?: string, rolle?: string}} von  die antragstellende (eigene) Person
 * @param {{datum: string, start: string, ende: string, pause?: number, grund: string}} rumpf
 * @param {Date} jetzt
 * @param {string} id  Kennung des Antrags
 * @param {string} heute  Berliner Tag
 * @param {{selbstKlaerung?: boolean, klaerungBis?: string}} [opt]  W78 F4: keine andere Person darf den Antrag entscheiden (Ein-Personen-Betrieb,
 *   vom Server geprüft) — der Antrag bleibt „offen – Klärung“, bis der Betreiber ihn freigibt oder er zurückgezogen wird.
 *   W193 (F12 C, nur mit Schalter vom Server gesetzt): klaerungBis — Monat, dessen Abschluss die Klärungsfrist beendet
 * @returns {{status: number, grund: string, art?: string, code?: string} | {mandant: object, eintrag: object, antrag: object}}
 */
export function antragStellen(m, von, rumpf, jetzt, id, heute, opt = {}) {
  const { datum, start, ende } = rumpf || {};
  const grund = typeof (rumpf && rumpf.grund) === "string" ? rumpf.grund.trim() : "";
  if (!TAG.test(String(datum || ""))) return { status: 400, grund: "Tag fehlt oder ist ungültig (JJJJ-MM-TT)." };
  /* P2-12 (Variante B): richtige Form, aber den Tag gibt es nicht (2026-02-30) — abgewiesen, nie still gerollt. */
  if (!kalendertagEcht(datum)) return { status: 422, grund: "Diesen Kalendertag gibt es nicht.", art: UNGUELTIGER_KALENDERTAG };
  if (datum > heute) return { status: 422, grund: "Für künftige Tage gibt es keine Korrektur." };
  if (datum < tagPlus(heute, -ANTRAG_RUECKBLICK_TAGE))
    return { status: 422, grund: `Ein Korrekturantrag geht höchstens ${ANTRAG_RUECKBLICK_TAGE} Tage zurück — danach klärt es die Leitung.` };
  if (typeof start !== "string" || typeof ende !== "string" || !UHR.test(start) || !UHR.test(ende))
    return { status: 422, grund: "Beginn und Ende als Uhrzeit (HH:MM) angeben." };
  const pauseRoh = rumpf.pause;
  const pauseGegeben = pauseRoh !== undefined && pauseRoh !== null && String(pauseRoh) !== "";
  const pause = pauseGegeben ? Number(pauseRoh) : undefined;
  if (start === ende && !geplant24Stunden(m, von.personId, datum)) return { status: 422, grund: BEGINN_GLEICH_ENDE };   // M4 (WP-14b)
  if (pauseGegeben && !(Number.isInteger(pause) && pause >= 0 && pause <= 180))
    return { status: 422, grund: "Die Pause in Minuten angeben (0 bis 180)." };
  /* N3 (WP-14b): Gearbeitet ist, was vorbei ist — ein Ende nach der aktuellen Berliner Uhrzeit ist keine Korrektur. */
  if (endeInZukunft(datum, start, ende, jetzt)) return { status: 422, grund: ENDE_ZUKUNFT };
  /* Die Pause, mit der die Genehmigung rechnen wird (genannt, sonst zuletzt erfasst, sonst Dienstart; N1),
     gegen die wirkliche Anwesenheit des Tages (Zeitumstellung, M2) — sonst nähme der Antrag an, was die
     Genehmigung später abweist, und er bliebe hängen. */
  const wirksamePause = pauseFuerKorrektur(m, von.personId, datum, pauseGegeben ? pause : undefined);
  /* GD-B1: ein schon erfasster zweiter Abschnitt (geteilter Dienst) gehört zur Anwesenheit des Tages — wie bei der Genehmigung. */
  const z2Antrag = (m.erfassung || {})[`${von.personId}|${datum}`];
  if (pauseZuLang(start, ende, wirksamePause, datum, z2Antrag && z2Antrag.zweiterAbschnitt))
    return { status: 422, grund: pauseGegeben ? "Die Pause muss kürzer sein als die Anwesenheit von Beginn bis Ende."
      : `Ohne Angabe gilt die bisherige Pause (${wirksamePause} min) — sie muss kürzer sein als die Anwesenheit von Beginn bis Ende. Bitte die Pause angeben.` };
  if (grund.length < KORREKTUR_GRUND_MIN || grund.length > KORREKTUR_GRUND_MAX)
    return { status: 422, grund: `Ein Antrag braucht einen Grund (${KORREKTUR_GRUND_MIN}–${KORREKTUR_GRUND_MAX} Zeichen).` };
  const schluessel = `${von.personId}|${datum}`;
  const stempel = (m.einstempeln || {})[schluessel];
  if (!objekt(stempel))
    return { status: 404, grund: "An diesem Tag gibt es keinen Stempel von dir. Eine Zeit ohne Stempel bestätigst du unter „Zeiten bestätigen“." };
  /* ZEIT-B Schritt 3 (fail-closed): an einen Stempel mit unbekanntem Zeitmodell wird kein Antrag angehängt. */
  const zm = schreibwegPruefen(stempel, String(datum));
  if ("code" in zm) return { status: 409, code: zm.code, art: zm.code, grund: zm.grund };
  const bisher = Array.isArray(stempel.antraege) ? stempel.antraege : [];
  if (bisher.some((a) => a && a.status === "offen"))
    return { status: 409, grund: "Für diesen Tag liegt schon ein offener Antrag vor." };
  if (bisher.length >= ANTRAEGE_JE_STEMPEL_MAX)
    return { status: 409, grund: "Für diesen Stempel gibt es schon sehr viele Anträge — bitte die Leitung ansprechen." };
  const ist = (m.erfassung || {})[schluessel];
  const umstellung = zeitumstellungSperre(ist, start, ende, stempel, datum);   // F3 (WP-14b): dieselbe Sperre wie die Genehmigung
  if (umstellung) return umstellung;
  if (objekt(ist) && ist.bestaetigt === true && ist.start === start && ist.ende === ende && (!pauseGegeben || ist.pause === pause))
    return { status: 409, grund: "Diese Zeit gilt schon so — nichts zu korrigieren." };
  const antrag = {
    id,
    von: wer(von),
    gestellt: jetzt.toISOString(),
    vorschlag: { start, ende, ...(pauseGegeben ? { pause } : {}) },
    grund,
    /* Das Original und die bisherige Ist-Zeit zum Zeitpunkt des Antrags — damit die Entscheidung sieht, wovon die Rede ist. */
    original: { start: stempel.start || null, ende: stempel.ende || null },
    ist: objekt(ist) ? { start: ist.start || null, ende: ist.ende || null, bestaetigt: !!ist.bestaetigt,
      ...(ist.pause !== undefined ? { pause: ist.pause } : {}) } : null,
    status: "offen",
    entschieden: null,
    ...(opt && opt.selbstKlaerung === true ? { selbstKlaerung: true } : {}),
    ...(opt && opt.selbstKlaerung === true && typeof opt.klaerungBis === "string" ? { klaerungBis: opt.klaerungBis } : {}),
  };
  const eintrag = { ...stempel, antraege: [...bisher, antrag] };
  return { antrag, eintrag, mandant: { ...m, einstempeln: { ...(m.einstempeln || {}), [schluessel]: eintrag } } };
}

/**
 * Einen Antrag entscheiden: genehmigen (→ Korrekturereignis, Ist ändert sich), ablehnen oder
 * — nur die antragstellende Person — zurückziehen.
 * @param {any} m
 * @param {{personId: (string|number), datum: string, antragId: string, entscheidung: string, begruendung?: string}} r
 * @param {{personId: (string|number|null), name?: (string|null), rolle?: (string|null)}} durch  wer entscheidet
 * @param {Date} jetzt
 * @param {string} korrekturId  Kennung des Korrekturereignisses (nur bei „genehmigt")
 * @param {{nachWiederoeffnung?: (string|null), gleicheIdentitaet?: boolean, betreiberFreigabe?: {grund: string, notweg?: string}, nachklaerung?: {grund: string}}} [zusatz]  WP-16: Kennung der Wiederöffnung des Monats für das
 *   Korrekturereignis; W67: gleicheIdentitaet — entscheidende und betroffene Person sind dieselbe (Personalnummer, vom Aufrufer geprüft);
 *   W78 F4: betreiberFreigabe — Genehmigung im Ein-Personen-Betrieb durch den Betreiber (nur vom Server gesetzt)
 * @returns {{status: number, grund: string, code?: string} | {mandant: object, eintrag: object, antrag: object, erfassung?: object, ereignis?: object, hinweise?: Array<{code: string, text: string}>}}
 */
export function antragEntscheiden(m, r, durch, jetzt, korrekturId, zusatz = {}) {
  const { personId, datum, antragId, entscheidung } = r || {};
  const begruendung = typeof (r && r.begruendung) === "string" ? r.begruendung.trim() : "";
  if (!["genehmigt", "abgelehnt", "zurueckgezogen"].includes(entscheidung))
    return { status: 400, grund: "Entscheidung: genehmigt, abgelehnt oder zurueckgezogen." };
  const schluessel = `${personId}|${datum}`;
  const stempel = (m.einstempeln || {})[schluessel];
  const liste = objekt(stempel) && Array.isArray(stempel.antraege) ? stempel.antraege : [];
  const i = liste.findIndex((a) => a && a.id === antragId);
  if (i < 0) return { status: 404, grund: "Diesen Antrag gibt es nicht." };
  const antrag = liste[i];
  if (antrag.status !== "offen") return { status: 409, grund: "Dieser Antrag ist schon entschieden." };
  if (entscheidung === "zurueckgezogen" && String(antrag.von && antrag.von.personId) !== String(durch.personId))
    return { status: 403, grund: "Zurückziehen kann nur, wer den Antrag gestellt hat." };
  if (entscheidung === "abgelehnt" && (begruendung.length < KORREKTUR_GRUND_MIN || begruendung.length > KORREKTUR_GRUND_MAX))
    return { status: 422, grund: `Eine Ablehnung braucht eine Begründung (${KORREKTUR_GRUND_MIN}–${KORREKTUR_GRUND_MAX} Zeichen).` };

  /** @type {any} */
  const entschieden = { durch: wer(durch), wann: jetzt.toISOString(), ...(begruendung ? { begruendung } : {}),
    ...(zusatz && zusatz.betreiberFreigabe && entscheidung === "genehmigt" ? { betreiberFreigabe: { grund: String(zusatz.betreiberFreigabe.grund),
      /* W193: Notweg Datenrettung (nur mit Schalter vom Server gesetzt) */
      ...(typeof zusatz.betreiberFreigabe.notweg === "string" ? { notweg: zusatz.betreiberFreigabe.notweg } : {}) } } : {}),
    /* W193: nachträglicher Klärungsweg nach Fristende (nur mit Schalter vom Server gesetzt) */
    ...(zusatz && zusatz.nachklaerung && entscheidung !== "zurueckgezogen" ? { nachklaerung: { grund: String(zusatz.nachklaerung.grund) } } : {}) };
  let basis = m;
  let erg = {};
  if (entscheidung === "genehmigt") {
    /* M5 (WP-14b): Der Antrag nennt die Ist-Zeit, von der er ausging. Hat sich die Ist-Zeit seitdem geändert
       (direkte Korrektur, nachgereichtes Ende), überschriebe die Genehmigung diese Änderung ohne Rückfrage.
       Dann 409 — der Antrag bleibt offen; die Leitung lehnt ihn ab, oder die Person stellt einen neuen. */
    if (istStand(antrag.ist) !== istStand((m.erfassung || {})[schluessel]))
      return { status: 409, grund: "Der Antrag ist überholt: Die Ist-Zeit wurde nach dem Antrag geändert. "
        + "Bitte ablehnen (mit Hinweis auf die Änderung) oder einen neuen Antrag stellen lassen." };
    /* W193: die Nachklärung gehört an die Entscheidung, nicht an das Korrekturereignis. */
    const zusatzK = { ...(zusatz || {}) };
    delete zusatzK.nachklaerung;
    const k = korrekturAnhaengen(m, { personId: String(personId), datum, start: antrag.vorschlag.start, ende: antrag.vorschlag.ende,
      pause: antrag.vorschlag.pause, grund: `Antrag ${antrag.id}: ${antrag.grund}`.slice(0, KORREKTUR_GRUND_MAX) },
    wer(durch), jetzt, korrekturId, { ...zusatzK, antrag: { id: antrag.id, vonPersonId: antrag.von ? antrag.von.personId : null } });
    if ("status" in k) return k;
    basis = k.mandant;
    erg = { erfassung: k.erfassung, ereignis: k.ereignis, hinweise: k.hinweise, hinweis: k.hinweis };
    entschieden.korrekturId = korrekturId;
  }
  const neuerAntrag = { ...antrag, status: entscheidung, entschieden };
  const stempelNeu = (basis.einstempeln || {})[schluessel];
  const antraege = (Array.isArray(stempelNeu.antraege) ? stempelNeu.antraege : liste).map((a) => (a && a.id === antrag.id ? neuerAntrag : a));
  const eintrag = { ...stempelNeu, antraege };
  return { ...erg, antrag: neuerAntrag, eintrag,
    mandant: { ...basis, einstempeln: { ...(basis.einstempeln || {}), [schluessel]: eintrag } } };
}
