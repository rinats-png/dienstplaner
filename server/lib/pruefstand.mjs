/* ==========================================================================
   PRÜFZUSTAND EINER IST-ZEIT (Entscheidung P8, 14.12.2026) — eine Definition für Server und Oberfläche

   Zwei getrennte Aussagen an einem Eintrag von `erfassung`:
   - `bestaetigt`: Die Ist-Zeit gilt (Rechnung, Zuschläge, Abschluss). Unverändert.
   - `pruefstand`: Hat ein Mensch diese Zeit geprüft? Gespeichert an neu geschriebenen Einträgen:
       "automatisch"   aus den Stempeln übernommen, nicht geprüft
       "person"        durch eine Person bestätigt (Korrektur, freigegebene Selbstauskunft, Eintrag der Leitung)
       "zur_pruefung"  wartet auf die Prüfung

   Einträge ohne das Feld werden NICHT nachträglich gedeutet: Gilt die Zeit, heißt der Zustand „ohne Angabe“ (außer eine
   Korrektur oder eine freigegebene Selbstauskunft steht am Eintrag — dann ist die Person belegt). „Ohne Angabe“ wird nie
   „bestätigt“ genannt. Rein, ohne Ablage.
   ========================================================================== */

export const PRUEFSTAND = Object.freeze({
  AUTOMATISCH: "automatisch", PERSON: "person", ZUR_PRUEFUNG: "zur_pruefung",
  /* nur abgeleitet, nie gespeichert */
  OHNE_ANGABE: "ohne_angabe", BEANTRAGT: "beantragt", NICHT_UEBERNOMMEN: "nicht_uebernommen",
});

export const AUTOMATISCH_TEXT = "automatisch übernommen, nicht geprüft";

const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Gilt dieser Eintrag als Ist-Zeit (Ruhezeit, Einsatzübersicht)? Ob geprüft, sagt `pruefstandVon`. */
export const giltAlsIst = (e) => objekt(e) && e.bestaetigt === true;

/** Der Prüfzustand eines Eintrags; null ohne Eintrag. */
export function pruefstandVon(e) {
  if (!objekt(e)) return null;
  const antrag = objekt(e.selbstauskunft) ? e.selbstauskunft.status : null;
  if (e.bestaetigt !== true) {
    if (antrag === "offen") return PRUEFSTAND.BEANTRAGT;
    return antrag ? PRUEFSTAND.NICHT_UEBERNOMMEN : PRUEFSTAND.ZUR_PRUEFUNG;
  }
  if (e.korrigiert === true || antrag === "genehmigt" || e.pruefstand === PRUEFSTAND.PERSON) return PRUEFSTAND.PERSON;
  return e.pruefstand === PRUEFSTAND.AUTOMATISCH ? PRUEFSTAND.AUTOMATISCH : PRUEFSTAND.OHNE_ANGABE;
}

export const istAutomatisch = (e) => pruefstandVon(e) === PRUEFSTAND.AUTOMATISCH;

/** Ein offener Prüffall (Monatsabschluss, Prüfhinweis, Export-Rückfrage): gilt nicht und ist keine Selbstauskunft —
    die ist ein Antrag (offen) oder entschieden (abgelehnt, zurückgezogen). Auch ein Eintrag ohne das Feld `bestaetigt`. */
export const istPrueffall = (e) => objekt(e) && e.bestaetigt !== true && !objekt(e.selbstauskunft);

export const OHNE_ANGABE_TEXT = "ohne Prüfangabe";

/** Die Bezeichnung in Listen und Ausgaben. „bestätigt“ nur, wenn eine Person belegt ist; Alteinträge: „ohne Prüfangabe“. */
export function bestaetigtText(e) {
  if (!(e && e.bestaetigt)) return "nicht bestätigt";
  const stand = pruefstandVon(e);
  return stand === PRUEFSTAND.PERSON ? "bestätigt" : stand === PRUEFSTAND.AUTOMATISCH ? AUTOMATISCH_TEXT : OHNE_ANGABE_TEXT;
}

/** Die Ist-Zeit, wie die Stempeluhr sie neu schreibt: ohne Prüfanlass „automatisch“, sonst „zur Prüfung“. */
export const vomStempel = (e) => ({ ...e, pruefstand: e.bestaetigt === true ? PRUEFSTAND.AUTOMATISCH : PRUEFSTAND.ZUR_PRUEFUNG });
