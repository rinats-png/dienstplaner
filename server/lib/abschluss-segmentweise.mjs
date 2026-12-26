/* ==========================================================================
   MONATSABSCHLUSS SEGMENTWEISE (WP-48.7, Stufe a)

   docs/acc45/WP48-TEILSPEICHERUNG.md Abschnitt 5. Bisher las POST
   /api/monatsabschluss unter der Raumsperre den ganzen Bestand (alle Monate
   aller Jahre), rechnete darüber und schrieb ihn über bestandSchreiben
   zurück (zerlegen und Abdruck aller Scherben). Die Sperre hielt deshalb
   O(Historie).

   Stufe a (hier, hinter CENTRIC_ABSCHLUSS_SEGMENTWEISE):
   - Gelesen werden nur der Kern und die Scherben des eigenen Betriebs von
     Januar bis zum Monat (bestand.mjs bestandLesenAuswahlStreng) — ab dem Jahr
     ERSTES_UEBERTRAG_JAHR (2027) zusätzlich der reproduzierbar abgeschlossene
     Vorjahresdezember (Schema 3 … FREEZE_SCHEMA), aus dem endsaldoSchritte
     den Endsaldo des Vorjahres liest. Mehr braucht die Rechnung nicht: Ist,
     Prüffälle, Freeze und Prüfsumme liegen im Monat (Schlüssel „…|JJJJ-MM[-TT]",
     der Nachtdienst gehört zum Tag des Beginns), das Stundenkonto im Freeze
     rechnet ab Januar desselben Jahres (isteinfrieren.mjs kontoBis) plus
     Endsaldo des Vorjahres, alles andere steht im Kern.
   - Geschrieben werden der Kern und die Scherbe des Monats über den
     Segmentschreiber (teileSchreiben, ein Journal). Abdrücke der übrigen
     Scherben (auch des Vorjahresdezembers) kommen aus dem Vermerk.
   - Das Ergebnis auf der Platte ist dasselbe wie im vollen Weg (Prüfungen
     pruefungen/wp48-7-abschluss-segmentweise.test.js,
     pruefungen/wp48-7-abschluss-vorjahr.test.js und
     pruefungen/surge-w01-jahreswechsel-segment.test.js, beide Wege nebeneinander).

   Fail-closed zurück auf den vollen Weg (nicht segmentweise):
   - eine andere Aktion als abschliessen, wiederoeffnen, lohnexport;
   - irgendein Betrieb des Raums mit laufender Korrekturrevision (WP-16c:
     bestandSchreiben vermerkt dann Mitwirkende — das kann nur der volle Weg);
   - Kern/Zeiger/Vermerk/Verzeichnis unklar, Journal liegt, keine Epoche;
   - Monat ab dem Jahr ERSTES_UEBERTRAG_JAHR (2027), wenn der Vorjahresdezember
     nicht reproduzierbar abgeschlossen ist (offen oder Schema < 3:
     endsaldoSchritte rechnet dann über alle Monate des Vorjahres und ggf.
     frühere Jahre rückwärts) und der Betrieb im Vorjahr ein Konto hatte;
     ebenso wenn eine Person ohne Vorjahreskonto einen Startsaldo oder
     Stundenübertrag ≠ 0 trägt (jahresAnfang prüft dann fruehereKontoMonate
     über alle Vorjahresscherben);
   - die Rechnung hat etwas außerhalb des Monats in den Monatsfeldern
     verändert (abschlussTeile → null): dann wäre die Änderung im
     Segmentweg verloren — der volle Weg rechnet neu und schreibt alles.

   Stufe b (Rechnen außerhalb der Sperre, compare-and-set) steht hinter dem
   zweiten Schalter CENTRIC_ABSCHLUSS_OHNE_SPERRE im Endpunkt (daten.mjs,
   bestand.mjs bestandSchnappschussAuswahl/standUnveraendert): dieselben
   Funktionen hier, nur auf einem Schnappschuss ohne Sperre; jeder Zweifel
   führt auf den gesperrten Weg dieser Stufe zurück.
   ========================================================================== */

import { monatVon, MONATSFELDER } from "./scherben.mjs";
import { monatsTeil, hatMonatsTeile } from "./nachgeben.mjs";
import { eigenerMandant } from "./rechte.mjs";
import { FREEZE_SCHEMA } from "./isteinfrieren.mjs";
import { kontoAbAus, kontobasis } from "./stundenkonto-beginn.mjs";
import { ERSTES_UEBERTRAG_JAHR, kontoImJahr, startsaldo, startsaldoFuerJahr } from "./stundenkonto-uebertrag.mjs";

/** Diese Aktionen von POST /api/monatsabschluss können segmentweise laufen. */
export const ABSCHLUSS_SEGMENT_AKTIONEN = Object.freeze(["abschliessen", "wiederoeffnen", "lohnexport"]);

/** Stufe b: so viele Schnappschüsse höchstens, bevor der gesperrte Weg übernimmt (Entwurf Abschnitt 5, Punkt 3).
    Worst Case je Versuch eine volle Rechnung ohne Sperre; vor dem Einschalten auf
    Staging festlegen (WP48-TEILSPEICHERUNG.md 7.8) — 1 heißt: nach dem ersten Konflikt direkt der gesperrte Weg. */
export const ABSCHLUSS_VERSUCHE = 3;

const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Die Monate des Jahres bis einschließlich `monat` ("2026-03" → ["2026-01", "2026-02", "2026-03"]); [] ohne gültigen Monat. */
export function jahrBisMonat(monat) {
  if (!MONAT.test(String(monat ?? ""))) return [];
  const j = monat.slice(0, 4), mo = Number(monat.slice(5, 7));
  return Array.from({ length: mo }, (_, i) => `${j}-${String(i + 1).padStart(2, "0")}`);
}

/**
 * Vorjahresscherben für einen Abschluss im Jahr `jahr` (ab ERSTES_UEBERTRAG_JAHR):
 * - `[]`: vor 2027 oder Kontobeginn erst ab `jahr` (kein Vorjahreskonto) und keine Person prüft `fruehereKontoMonate`.
 * - `[vorjahrDez]`: Vorjahresdezember ist mit reproduzierbarem Freeze (Schema 3 … FREEZE_SCHEMA) abgeschlossen —
 *   `endsaldoSchritte` liest dann ausschließlich diese Scherbe — und keine Person prüft `fruehereKontoMonate`.
 * - `null`: fail-closed zurück auf den vollen Weg.
 * @param {any} m
 * @param {number} jahr
 * @returns {string[] | null}
 */
function vorjahresMonate(m, jahr) {
  if (jahr < ERSTES_UEBERTRAG_JAHR) return [];
  const vorjahr = jahr - 1;
  const vorjahrDez = `${vorjahr}-12`;
  const personen = Array.isArray(m.personen) ? m.personen : [];
  /* Review B4 (stundenkonto-uebertrag.mjs jahresAnfang): Eine Person ohne Konto im Vorjahr mit Startwert ≠ 0 prüft
     `fruehereKontoMonate` auf allen Scherben vor `jahr-01`. Diese Scherben liest der Segmentweg nicht → voller Weg. */
  for (let i = 0; i < personen.length; i++) {
    const p = personen[i];
    if (!objekt(p) || kontoImJahr(m, p, vorjahr)) continue;
    const sa = startsaldoFuerJahr(m, p, jahr);
    const startWert = sa ? sa.stunden : startsaldo(p);
    if (startWert !== 0) return null;
  }
  /* Kontobeginn des Vorjahresdezembers liegt nach dem 31.12. des Vorjahres: kein Konto im Vorjahr → keine Vorjahresscherbe. */
  if (kontoAbAus(kontobasis(m, vorjahrDez), vorjahr) > `${vorjahr}-12-31`) return [];
  /* Reproduzierbar abgeschlossener Vorjahresdezember (Schema 3 … FREEZE_SCHEMA): `endsaldoSchritte` liest nur diese
     eine Scherbe (auch bei defektem/gelöschtem Freeze: Rückgabe null ohne Rückgriff auf frühere Monate). */
  const aDez = objekt(m.monatsabschluss) ? m.monatsabschluss[vorjahrDez] : null;
  const dezReproduzierbar = objekt(aDez) && aDez.abgeschlossen === true
    && Number.isInteger(aDez.schema) && aDez.schema >= 3 && aDez.schema <= FREEZE_SCHEMA;
  return dezReproduzierbar ? [vorjahrDez] : null;
}

/**
 * Die Auswahl für bestandLesenAuswahlStreng: der Betrieb der Sitzung, Januar bis Monat — ab ERSTES_UEBERTRAG_JAHR (2027)
 * zusammen mit dem reproduzierbar abgeschlossenen Vorjahresdezember (sonst null = voller Weg).
 * null (nicht segmentweise), wenn der Betrieb keine eindeutige Kennung trägt.
 */
export function abschlussAuswahl(sitzung, monat) {
  return (kern) => {
    const m = eigenerMandant(kern, sitzung);
    if (!m || typeof m.id !== "string" || !m.id || m.id.includes(":")) return null;
    /* Alle Betriebskennungen des Raums eindeutig — dieselbe Regel wie teileGeprueft (bestand.mjs, „Betriebskennung
       doppelt“, auch zwei Betriebe ohne Kennung). Sonst würfe der Segmentschreiber (500); so nimmt der Abschluss den
       vollen Weg (Review PR #322, Auflage 2). */
    const ids = (Array.isArray(kern.mandanten) ? kern.mandanten : []).map((x) => (objekt(x) ? x.id : undefined));
    if (new Set(ids).size !== ids.length) return null;
    const monate = jahrBisMonat(monat);
    if (!monate.length) return null;
    const vorjahr = vorjahresMonate(m, Number(String(monat).slice(0, 4)));
    if (!vorjahr) return null;
    return [...vorjahr, ...monate].map((mon) => `${m.id}::${mon}`);
  };
}

/**
 * Hat die Rechnung in einem Monatsfeld etwas außerhalb von `monat` verändert (Schlüssel mit Datum)?
 * Verglichen wird je Schlüssel die Referenz: Die Funktionen in monatsabschluss.mjs übernehmen
 * unveränderte Einträge unverändert ({ ...m, … }).
 */
function aussenGeaendert(alt, neu, monat) {
  for (const feld of MONATSFELDER) {
    const a = objekt(alt[feld]) ? alt[feld] : {}, n = objekt(neu[feld]) ? neu[feld] : {};
    if (a === n) continue;
    for (const k of Object.keys(a)) {
      const mon = monatVon(k);
      if (mon && mon !== monat && (!Object.prototype.hasOwnProperty.call(n, k) || n[k] !== a[k])) return true;
    }
    for (const k of Object.keys(n)) {
      const mon = monatVon(k);
      if (mon && mon !== monat && !Object.prototype.hasOwnProperty.call(a, k)) return true;
    }
  }
  return false;
}

const ziffAbs = (c) => c >= 48 && c <= 57;

/**
 * Die Teile für teileSchreiben: der ganze Kern (zerlegt, ohne Monatsdaten) und die Scherbe des Monats
 * (leer, wenn der Monat danach keine Einträge mehr hat — der Segmentschreiber entfernt sie dann).
 * null: nicht segmentweise schreibbar (siehe Kopf).
 * @param {object} gelesen  Bestand aus bestandLesenAuswahlStreng
 * @param {object} mAlt     der gelesene Betrieb
 * @param {object} mNeu     der Betrieb nach der Aktion (r.mandant)
 * @param {string} monat
 * @returns {null | {kern: object, scherben: Array<{mandantId: string, monat: string, felder: object}>}}
 */
export function abschlussTeile(gelesen, mAlt, mNeu, monat) {
  if (!objekt(gelesen) || !Array.isArray(gelesen.mandanten) || !objekt(mAlt) || !objekt(mNeu)) return null;
  if (mNeu.id !== mAlt.id || !MONAT.test(String(monat ?? ""))) return null;
  if (aussenGeaendert(mAlt, mNeu, monat)) return null;
  const m0 = monat.charCodeAt(0), m1 = monat.charCodeAt(1), m2 = monat.charCodeAt(2),
    m3 = monat.charCodeAt(3), m5 = monat.charCodeAt(5), m6 = monat.charCodeAt(6);
  const scherbeFelder = Object.fromEntries(MONATSFELDER.map((f) => [f, {}]));
  const mandanten = gelesen.mandanten.map((x) => {
    const m = x === mAlt ? mNeu : x;
    if (!objekt(m)) return m;
    const rest = { ...m };
    for (const feld of MONATSFELDER) {
      const inhalt = m[feld];
      if (!objekt(inhalt)) continue;
      if (hatMonatsTeile(inhalt)) {
        rest[feld] = {};
        if (x === mAlt) {
          const teil = monatsTeil(inhalt, monat);
          scherbeFelder[feld] = teil ? { ...teil } : {};
        }
        continue;
      }
      rest[feld] = {};
      const ks = Object.keys(inhalt);
      for (let i = 0; i < ks.length; i++) {
        const k = ks[i];
        const p = k.indexOf("|");
        const hatDatum = p >= 0 && k.length >= p + 8
          && ziffAbs(k.charCodeAt(p + 1)) && ziffAbs(k.charCodeAt(p + 2))
          && ziffAbs(k.charCodeAt(p + 3)) && ziffAbs(k.charCodeAt(p + 4))
          && k.charCodeAt(p + 5) === 45
          && ziffAbs(k.charCodeAt(p + 6)) && ziffAbs(k.charCodeAt(p + 7));
        if (!hatDatum) {
          rest[feld][k] = inhalt[k];
        } else if (x === mAlt
          && k.charCodeAt(p + 1) === m0 && k.charCodeAt(p + 2) === m1
          && k.charCodeAt(p + 3) === m2 && k.charCodeAt(p + 4) === m3
          && k.charCodeAt(p + 6) === m5 && k.charCodeAt(p + 7) === m6) {
          scherbeFelder[feld][k] = inhalt[k];
        }
      }
    }
    return rest;
  });
  return { kern: { ...gelesen, mandanten }, scherben: [{ mandantId: mAlt.id, monat, felder: scherbeFelder }] };
}
