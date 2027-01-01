/* ==========================================================================
   SPURFRIST — die 30-Tage-Frist der Spur und des Herkunftskürzels, täglich (RECHT-1 R-06)

   Veröffentlicht ist: Die gekürzte Prüfsumme der IP-Adresse wird nach dreißig
   Tagen gelöscht. Durchgesetzt war das nicht:

   - Die Spur (Ablage „centric-spur“: Code-/Herkunftskürzel, Personenkennung,
     Art, Ausgang) räumte der Datenschutzlauf nur im Modus „an“ und nur bei
     bestätigter Regel AUFB-SPUR-01 auf (datenschutzlauf.mjs, Schritt 4). In
     der Produktion gilt „vorschau“, die Regel ist vorläufig.
   - Sonst räumte nur die Betreiber-Lage auf, mit 10 % Wahrscheinlichkeit je
     Aufruf (lage.mjs) — ohne Blick auf die Löschregel, und jeder Fehler
     endete still in `catch {}`.
   - Das Kürzel der Herkunft im Vermerk der Nachfassliste „selbststarts“ blieb
     bis zur Löschung des Testraums stehen (30 Tage Test + 90 Tage, aufraeumen.mjs).

   Dieser Lauf ist der eine Ort, an dem beide Fristen gelten: täglich im
   Löschlauf (server.mjs), unabhängig vom Modus des Datenschutzlaufs — der
   bleibt, wie er ist. Gelöscht wird nur, was an einer BESTÄTIGTEN Regel hängt
   (loeschregeln.mjs, S-8): AUFB-SPUR-01 für die Spur, AUFB-SELBSTSTART-HERKUNFT-01
   für das Feld `herkunft`. Solange eine Regel vorläufig ist, wird nur gezählt
   und im Vermerk `spurfrist:letzter` berichtet. Die Freigabe ist also eine
   Änderung der Regel auf „bestaetigt“ — kein Umgebungsschalter.
   Bis dahin bleibt die bisherige gelegentliche Bereinigung aus der
   Betreiber-Lage unverändert bestehen (spurGelegentlichAufraeumen unten),
   damit ohne bestätigte Regel mindestens das heutige Verhalten gilt.

   Keine Fachdaten: Die Spur ist ein Zugriffsprotokoll; im Vermerk der
   Nachfassliste fällt nur das Feld `herkunft` weg, der Eintrag bleibt.
   Verbotene Inhalte (Block 2 #7/#8, Betreiberentscheidung 2027-01-01): keine
   Geheimnisse, keine Tokens/Zugangscodes, keine Gesundheitsdaten (Art. 9 DSGVO)
   und keine vollständigen Nachrichteninhalte.
   Fristobergrenze: höchstens 30 Tage (`SPUR_TAGE = 30`, `SPUR_MAX_TAGE = 30`).
   Lesezugriffe verlängern die Aufbewahrungsfrist ausdrücklich nicht.
   Einzige Ausnahme für das Zurückhalten über die 30-Tage-Grenze hinaus:
   eine laufende Sicherheitsuntersuchung (`untersuchungAktiv: true`).
   Ein Eintrag ohne gültiges `angelegt` behält sein Kürzel (fail-closed) und
   wird als „ohne Datum“ gezählt.
   ========================================================================== */

import { spurAufraeumen, SPUR_TAGE } from "./schutz.mjs";
import { LOESCHREGELN, loeschtRegel } from "./loeschregeln.mjs";
import { regelregisterWirksam, wirksameRegeln, registerAnkerLesen } from "./regelregister.mjs";
import { registerLesen } from "./regelregister-ablage.mjs";
import { unterRaumsperre, SELBSTSTARTS_SPERRE } from "./raumsperre.mjs";
import { heuteBerlin } from "./zeiterfassung.mjs";

export const VERMERK = "spurfrist:letzter";
/** Feste Obergrenze der Spur-Aufbewahrung in Tagen (Block 2 #7/#8). */
export const SPUR_MAX_TAGE = 30;
/** Wirksame Spur-Frist in Tagen (nie über SPUR_MAX_TAGE). */
const SPUR_FRIST_TAGE = Math.min(SPUR_TAGE, SPUR_MAX_TAGE);
/** Inhalte, die in der Spur und im Herkunftsvermerk strikt ausgeschlossen sind. */
export const SPUR_VERBOTENE_INHALTE = Object.freeze([
  "geheimnisse",
  "tokens",
  "gesundheitsdaten",
  "vollstaendigeNachrichten",
]);
/** Markierung: Lesezugriffe verlängern die Spurfrist nie. */
export const SPUR_LESEN_VERLAENGERT_NICHT = true;

/**
 * Der bisherige Weg aus der Betreiber-Lage, unverändert im Verhalten: mit 10 % Wahrscheinlichkeit je Aufruf die
 * Spur-Einträge älter als SPUR_TAGE entfernen — unabhängig von der Löschregel, wie vor RECHT-1. Er bleibt, damit
 * ohne bestätigte Regel mindestens das heutige Verhalten gilt (Betreibervorgabe 08.12.: keine Löschaktivierung,
 * aber auch kein Wegfall der bisherigen Bereinigung). Eine häufigere Bereinigung wäre eine neue Löschwirkung in der
 * Produktion und braucht die Bestätigung von AUFB-SPUR-01. Wirft nie.
 * @param {() => number} [zufall]  nur für Prüfungen
 * @returns {Promise<{ faellig: number, geloescht: number, fehler: string|null } | null>} null = nicht gezogen
 */
export async function spurGelegentlichAufraeumen(zufall = Math.random) {
  if (!(zufall() < 0.1)) return null;
  return spurAufraeumen().catch(() => null);
}
const TAG_MS = 86400000;

/**
 * Das Feld `herkunft` aus Vermerken entfernen, die älter als SPUR_TAGE sind.
 * @param {any} store  Ablage „centric“
 * @param {{ jetzt: Date, trocken: boolean, abbruch?: () => boolean }} o
 * @returns {Promise<{ faellig: number, entfernt: number, ohneDatum: number, fehler: string|null, abgebrochen?: boolean }>}
 */
export async function herkunftKuerzen(store, { jetzt, trocken, abbruch = () => false }) {
  const erg = { faellig: 0, entfernt: 0, ohneDatum: 0, fehler: /** @type {string|null} */ (null) };
  if (abbruch()) return { ...erg, abgebrochen: true };
  const grenze = jetzt.getTime() - SPUR_FRIST_TAGE * TAG_MS;
  try {
    let abgebrochen = false;
    await unterRaumsperre(SELBSTSTARTS_SPERRE, async () => {
      if (abbruch()) { abgebrochen = true; return; }
      const liste = await store.get("selbststarts", { type: "json" });
      if (!Array.isArray(liste)) return;
      let geaendert = false;
      const neu = liste.map((e) => {
        if (!e || typeof e !== "object" || !Object.prototype.hasOwnProperty.call(e, "herkunft")) return e;
        const t = new Date(e.angelegt).getTime();
        if (!Number.isFinite(t)) { erg.ohneDatum += 1; return e; }
        if (t >= grenze) return e;
        erg.faellig += 1;
        if (trocken) return e;
        geaendert = true;
        erg.entfernt += 1;
        const rest = { ...e };
        delete rest.herkunft;
        return rest;
      });
      if (abbruch()) { erg.entfernt = 0; abgebrochen = true; return; }
      if (geaendert) await store.setJSON("selbststarts", neu);
    });
    if (abgebrochen) return { ...erg, abgebrochen: true };
  } catch (e) {
    erg.fehler = String((e && /** @type {any} */ (e).message) || e).slice(0, 160);
    erg.entfernt = 0;
  }
  return erg;
}

/**
 * Der tägliche Lauf. Wirft nie; Fehler stehen im Ergebnis und im Vermerk.
 * @param {any} store  Ablage „centric“ (für Nachfassliste und Vermerk)
 * @param {{ jetzt?: Date, regeln?: Record<string, any>, register?: any, anker?: any, untersuchungAktiv?: boolean, abbruch?: () => boolean }} [o]  regeln nur für Prüfungen; untersuchungAktiv hält Einträge während einer Sicherheitsuntersuchung zurück
 * @returns {Promise<{ abgebrochen?: boolean, untersuchungAktiv?: boolean, zeit: string, tage: number, spur: { faellig: number, geloescht: number, fehler: any, loescht: boolean, abgebrochen?: boolean }, herkunft: { faellig: number, entfernt: number, ohneDatum: number, fehler: any, loescht: boolean, abgebrochen?: boolean } }>}
 */
export async function spurFristLauf(store, { jetzt = new Date(), regeln = LOESCHREGELN, register = null, anker = null, untersuchungAktiv = false, abbruch = () => false } = {}) {
  const heute = heuteBerlin(jetzt);
  const untersuchungSperrt = Boolean(untersuchungAktiv);
  let aktiveRegeln = regeln;
  try {
    const rrWirksam = regelregisterWirksam();
    let registerStand = register;
    let ankerStand = anker;
    if (rrWirksam && registerStand === null) {
      const gel = await registerLesen(store, { mitAnker: true });
      if (gel.ok === false) throw new Error(`Regelregister nicht lesbar (${gel.grund})`);
      registerStand = gel.register;
      if (ankerStand === null) ankerStand = await registerAnkerLesen();
    }
    aktiveRegeln = wirksameRegeln(regeln, registerStand, heute, { wirksam: rrWirksam, anker: ankerStand });
  } catch (e) {
    const fehler = String((e && /** @type {any} */ (e).message) || e).slice(0, 160);
    const vermerkFehler = { zeit: jetzt.toISOString(), tage: SPUR_FRIST_TAGE,
      spur: { faellig: 0, geloescht: 0, fehler, loescht: false },
      herkunft: { faellig: 0, entfernt: 0, ohneDatum: 0, fehler, loescht: false },
      ...(untersuchungSperrt ? { untersuchungAktiv: true } : {}) };
    try { await store.setJSON(VERMERK, vermerkFehler); } catch { /* der Lauf darf daran nicht scheitern */ }
    return vermerkFehler;
  }
  const loeschtSpur = !untersuchungSperrt && loeschtRegel(aktiveRegeln, "spur", heute);
  const loeschtHerkunft = !untersuchungSperrt && loeschtRegel(aktiveRegeln, "selbststartHerkunft", heute);
  if (abbruch()) {
    return { zeit: jetzt.toISOString(), tage: SPUR_FRIST_TAGE,
      spur: { faellig: 0, geloescht: 0, fehler: null, loescht: loeschtSpur },
      herkunft: { faellig: 0, entfernt: 0, ohneDatum: 0, fehler: null, loescht: loeschtHerkunft },
      ...(untersuchungSperrt ? { untersuchungAktiv: true } : {}),
      abgebrochen: true };
  }
  const spur = await spurAufraeumen({ jetzt, trocken: !loeschtSpur, abbruch });
  if (spur.abgebrochen || abbruch()) {
    return { zeit: jetzt.toISOString(), tage: SPUR_FRIST_TAGE,
      spur: { ...spur, loescht: loeschtSpur },
      herkunft: { faellig: 0, entfernt: 0, ohneDatum: 0, fehler: null, loescht: loeschtHerkunft },
      ...(untersuchungSperrt ? { untersuchungAktiv: true } : {}),
      abgebrochen: true };
  }
  const herkunft = await herkunftKuerzen(store, { jetzt, trocken: !loeschtHerkunft, abbruch });
  const vermerk = { zeit: jetzt.toISOString(), tage: SPUR_FRIST_TAGE,
    spur: { ...spur, loescht: loeschtSpur },
    herkunft: { ...herkunft, loescht: loeschtHerkunft },
    ...(untersuchungSperrt ? { untersuchungAktiv: true } : {}),
    ...(herkunft.abgebrochen ? { abgebrochen: true } : {}) };
  if (!herkunft.abgebrochen) {
    try { await store.setJSON(VERMERK, vermerk); } catch { /* der Lauf darf daran nicht scheitern */ }
  }
  return vermerk;
}
