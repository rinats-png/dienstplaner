/* ==========================================================================
   RECHENKERN — ERSATZKANDIDATEN UND NEAR-MISS (WP-I12a)

   Für einen unterbesetzten Dienst (Tag + Dienstart) rechnet diese Datei aus
   dem Ergebnis der Ersatzsuche (ersatzVorschlaege, einsatz.mjs) die
   Kandidaten, die die Intelligence-Schicht (F3) als Fakten bekommt:

   - direkt:  Kandidaten ohne Befund ab „Achtung“ (moeglich) — Fakt
              kandidat.zulaessig.
   - nahe:    Near-Miss: Kandidaten, an denen NUR die Ruhezeit hindert
              (Befund ruhezeitGesetz oder ruhezeitBetrieb, sonst keiner ab
              „Achtung“), mit dem fehlenden Spielraum in Minuten
              (kandidat.spielraum), der hindernden Regel (kandidat.hinderung)
              und der geplanten Ruhezeit vor dem Dienst (ruhezeit.ist).

   Der Spielraum ist die Zahl Minuten, um die die kürzeste Ruhezeit zu den
   Nachbardiensten (zwei Tage davor und danach, wie die Fachprüfung) unter der
   Grenze liegt (Einstellung des Betriebs, sonst 11 h nach § 5 ArbZG) — also
   „wäre zulässig, wenn der Nachbardienst so viele Minuten früher endet bzw.
   später beginnt“. Gleiche Formel wie die Fachprüfung (fachpruefung.mjs),
   damit Befund und Spielraum nie auseinanderlaufen.

   Nichts davon ist geraten: Hindert etwas anderes (Qualifikation, Schutz,
   Abwesenheit, Teilzeit …), gibt es keinen Spielraum in Minuten und der
   Kandidat ist kein Near-Miss. Reihenfolge: direkte Kandidaten wie in
   ersatzVorschlaege (Eignung), Near-Miss nach kleinstem Spielraum, dann nach
   Eignung. Rein: keine Uhr außer heute(), kein Zufall, keine Mutation.
   ========================================================================== */
import { addDays, arbeitsEnde, fenster, uhrversatz, ruhezeitLageFuer } from "../regelwerk.mjs";
import { rufbereitschaft } from "../fachpruefung.mjs";
import { daByIdFuer, personTag } from "./plan.mjs";
import { ersatzVorschlaege, hindernisBefunde, stufeRang } from "./einsatz.mjs";
import { neuesVorgabenBudget } from "../vorgabenwirkung.mjs";

export const RUHE_REGELN = Object.freeze(["ruhezeitGesetz", "ruhezeitBetrieb"]);
/** Höchstzahl je Liste (Faktenpaket hat eine Obergrenze). */
export const KANDIDATEN_MAX = 10;
/** Interner Sicherheitsdeckel für den vorsortierten Kandidatenpool (nur über ERSATZ_DIREKT_POOL_INTERN, nie Faktenpaket). */
const DIREKT_POOL_MAX = 5000;
/** Interner Token für `ausfallkette.mjs`, um den vorsortierten Pool vor der Folgeprüfung zu lesen. */
export const ERSATZ_DIREKT_POOL_INTERN = Object.freeze({ zweck: "ausfallkette-pool" });

const dienstart = (m, id) => (m.dienstarten || []).find((x) => x.id === id) || null;

/**
 * Ruhezeit in Minuten zwischen der Dienstart `da` am Tag `d` und den Diensten der Person an den zwei Tagen davor
 * und danach (Rufbereitschaft zählt nicht, wie in der Fachprüfung). `vor` = die kürzeste Ruhezeit zu einem Dienst
 * davor (null: keiner), `kuerzeste` = die kürzeste über alle Nachbarn (null: keiner).
 * Zeitumstellung (2026-11-29): Vorgabe `true` — wie Planprüfung und Einsatzsperre (fachpruefung.mjs); vorher rechneten
 * Near-Miss, Spielraum und Ausfall-Vorschlag nach der Uhr. `{ zeitumstellung: false }` nur noch ausdrücklich.
 * @returns {{ vor: number|null, kuerzeste: number|null, verletzt: boolean, gesetzVerletzt: boolean, spielraumMin: number }}
 */
export function ruheZuNachbarn(m, p, d, da, { zeitumstellung = true } = {}) {
  let vor = null, kuerzeste = null, verletzt = false, gesetzVerletzt = false, spielraumMin = 0;
  if (!da || !da.start || !da.ende || rufbereitschaft(da)) return { vor, kuerzeste, verletzt, gesetzVerletzt, spielraumMin };
  const daById = daByIdFuer(m);
  const einstellung = (m && m.einstellungen) ? m.einstellungen.ruhezeit : undefined;
  /* Die Ruhezeit läuft ab dem Ende der täglichen Arbeitszeit (arbeitsEnde: beim geteilten Dienst der letzte Abschnitt)
     bis zum Beginn des ersten Abschnitts. */
  const [nStart] = fenster(d, da), nEnde = arbeitsEnde(d, da);
  for (const off of [-2, -1, 1, 2]) {
    const dd = addDays(d, off);
    const id = personTag(m, p, dd).dienstId || null;
    if (!id) continue;
    const other = daById.get(id) || null;
    if (!other || !other.start || !other.ende || rufbereitschaft(other)) continue;
    const [oStart] = fenster(dd, other), oEnde = arbeitsEnde(dd, other);
    const davor = oStart <= nStart;
    const tagDavor = davor ? dd : d;
    let ruhe = davor ? nStart - oEnde : oStart - nEnde;
    if (zeitumstellung) ruhe += davor ? uhrversatz(oEnde, nStart) : uhrversatz(nEnde, oStart);
    const lage = ruhezeitLageFuer(einstellung, p, tagDavor);
    const grenzeMin = lage.stunden * 60;
    const gesetzMin = lage.gesetzlich * 60;
    if (!(ruhe >= grenzeMin)) {
      verletzt = true;
      if (Number.isFinite(ruhe)) {
        const sp = Math.round(grenzeMin - ruhe);
        if (sp > spielraumMin) spielraumMin = sp;
      }
    }
    if (!(ruhe >= gesetzMin)) gesetzVerletzt = true;
    if (davor && (vor === null || ruhe < vor)) vor = ruhe;
    if (kuerzeste === null || ruhe < kuerzeste) kuerzeste = ruhe;
  }
  return { vor, kuerzeste, verletzt, gesetzVerletzt, spielraumMin };
}

/**
 * ruhezeit.ist — die EINE Rechnung der geplanten Ruhezeit vor dem Dienst `da` am Tag `d` (Minuten, gerundet; null: kein
 * Dienst davor). Seit 2026-11-29 rechnen alle Pfade mit Zeitumstellung (Vorgabe `true`): Ruhezeitbefund der Planprüfung
 * (Rechenkern), Einsatzsperre (fachpruefung.mjs), Near-Miss, Spielraum, RB-5 und Ausfall-Vorschlag — ist + Spielraum =
 * Grenze bleibt (vorher waren die letzten vier ohne, die offene Frage aus wp-i20-nachweis.md ist damit beantwortet).
 * @returns {number|null}
 */
export function ruheIst(m, p, d, da, { zeitumstellung = true } = {}) {
  const { vor } = ruheZuNachbarn(m, p, d, da, { zeitumstellung });
  return vor === null ? null : Math.round(vor);
}

/**
 * Kandidaten für einen Dienst, getrennt in direkte Treffer und Near-Miss.
 * Direkte Treffer werden vor dem Abschneiden auf `KANDIDATEN_MAX` nach Punkten absteigend,
 * optionalem FIFO-Tie-Break (`opt.letzteAnfrageJePerson`) und Personenkennung aufsteigend sortiert.
 * Ein größerer Pool (`DIREKT_POOL_MAX`) wird ausschließlich mit dem internen Token `ERSATZ_DIREKT_POOL_INTERN` geliefert.
 * @param {any} m
 * @param {string} d
 * @param {string} dienstId
 * @param {{ vorgabenBudget?: any, nachtraege?: any, letzteAnfrageJePerson?: Map<any, any>, internPool?: typeof ERSATZ_DIREKT_POOL_INTERN }} [opt]
 * @returns {{ datum: string, dienst: string, direkt: { personId: string, punkte: number }[],
 *   nahe: { personId: string, hinderung: string, spielraumMin: number, ruheVorMin: number|null, punkte: number }[],
 *   andere: number }}
 */
export function ersatzKandidaten(m, d, dienstId, opt) {
  const da = dienstart(m, dienstId);
  const aus = { datum: d, dienst: dienstId, direkt: [], nahe: [], andere: 0 };
  if (!da) return aus;
  /* WP-I5: EIN Budget für Suche und Nachprüfung; der äußere Einstieg (mehrere Dienste) übergibt seines in opt.vorgabenBudget. */
  const vorgabenBudget = (opt && opt.vorgabenBudget) || neuesVorgabenBudget();
  const nachtraege = (opt && opt.nachtraege) || undefined;   // W94: Nachträge nach Art. 16 als Wert vom Rand
  const letzteAnfrage = opt && opt.letzteAnfrageJePerson instanceof Map ? opt.letzteAnfrageJePerson : null;
  const direktMax = opt && opt.internPool === ERSATZ_DIREKT_POOL_INTERN ? DIREKT_POOL_MAX : KANDIDATEN_MAX;
  const daById = daByIdFuer(m);
  const branchenVorab = {
    bdIndexByM: new WeakMap(),
    rotationByM: new WeakMap(),
    pflegeIdxByM: new WeakMap(),
    anlagenIdxByM: new WeakMap(),
    anlagenBedarfByMD: new WeakMap(),
    maschinenIdxByM: new WeakMap(),
    aktivByM: new WeakMap(),
  };
  for (const k of ersatzVorschlaege(m, d, dienstId, undefined, { vorgabenBudget, nachtraege, daById, branchenVorab })) {
    /* Die Einsatzprüfung sieht bei geteilten Nachbardiensten nur den ersten Abschnitt: Wer dadurch nur scheinbar genug Ruhe hat,
       ist hier kein direkter Vorschlag, sondern Near-Miss (nur Vorschlag — nichts sperrt, nichts ändert sich). */
    const sonstFrei = k.moeglich || (k.ruheGeteilt === true && k.hindernisse.length === 1);
    const rn = sonstFrei ? ruheZuNachbarn(m, k.person, d, da) : null;
    const zuKurz = sonstFrei && rn.verletzt;
    if (sonstFrei && !zuKurz) { aus.direkt.push({ personId: String(k.person.id), punkte: k.punkte }); continue; }
    const ernst = zuKurz
      ? [{ regel: rn.gesetzVerletzt ? "ruhezeitGesetz" : "ruhezeitBetrieb" }]
      : hindernisBefunde(m, k.person, d, da, { vorgabenBudget, nachtraege, branchenVorab }).filter((b) => stufeRang(b.stufe) >= 2);
    const nurRuhe = ernst.length > 0 && ernst.every((b) => RUHE_REGELN.includes(b.regel));
    if (!nurRuhe) { aus.andere++; continue; }
    const { vor, spielraumMin } = rn || ruheZuNachbarn(m, k.person, d, da);
    const spielraum = spielraumMin;
    if (!(spielraum > 0)) { aus.andere++; continue; }   // nicht in Minuten bezifferbar: kein Near-Miss
    const hinderung = ernst.some((b) => b.regel === "ruhezeitGesetz") ? "ruhezeitGesetz" : "ruhezeitBetrieb";
    aus.nahe.push({ personId: String(k.person.id), hinderung, spielraumMin: spielraum, ruheVorMin: vor === null ? null : Math.round(vor), punkte: k.punkte });
  }
  aus.direkt.sort((a, b) => {
    if (b.punkte !== a.punkte) return b.punkte - a.punkte;
    if (letzteAnfrage) {
      const la = letzteAnfrage.has(a.personId) ? String(letzteAnfrage.get(a.personId) || "") : "";
      const lb = letzteAnfrage.has(b.personId) ? String(letzteAnfrage.get(b.personId) || "") : "";
      if (la !== lb) return la < lb ? -1 : 1;
    }
    return a.personId < b.personId ? -1 : a.personId > b.personId ? 1 : 0;
  });
  aus.direkt = aus.direkt.slice(0, direktMax);
  aus.nahe.sort((a, b) => a.spielraumMin - b.spielraumMin || b.punkte - a.punkte || (a.personId < b.personId ? -1 : a.personId > b.personId ? 1 : 0));
  aus.nahe = aus.nahe.slice(0, KANDIDATEN_MAX);
  return aus;
}
