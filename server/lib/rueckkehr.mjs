/* ==========================================================================
   RÜCKKEHR EINER PERSON (Stabilisierung S1): Der Datensatz darf zurückkommen, ein beendeter Zugang nicht.

   Ein Zugang scheitert, solange seine Person nicht gilt (personengueltig.mjs: ausgetreten, deaktiviert, anonymisiert,
   entfernt). Gesperrt ist damit noch nichts: Gilt die Person wieder, öffnete derselbe Zugang wieder. Deshalb enden vor
   jedem Schreiben, mit dem eine Person wieder gilt, alle vorhandenen Zugänge dieser Kennung endgültig. Gefragt wird an der
   Ablage (bestand.mjs), also für jeden Schreibweg: Speichern, Teilweg, Rücksicherung, Import, Serveraktionen.
   Neu vergeben werden Zugänge nur über die eigene Handlung (Einladung durch die Leitung, nur für Rollen unterhalb der
   eigenen). Für den Zugang einer Leitung und für Konto-Mitgliedschaften gibt es keine solche Handlung.

   Reine Funktion, ohne Ablage.
   ========================================================================== */
import { aktivePerson } from "./personengueltig.mjs";

export const ZUGANG_NICHT_BEENDET = "ZUGANG_NICHT_BEENDET";

function jeKennung(m) {
  const aus = new Map();
  for (const p of m && Array.isArray(m.personen) ? m.personen : []) {
    if (!p || p.id === undefined || p.id === null || p.id === "") continue;
    const id = String(p.id);
    const liste = aus.get(id);
    if (liste) liste.push(p); else aus.set(id, [p]);
  }
  return aus;
}

/** Die Betriebe des neuen Stands, die auch der gespeicherte kennt, je mit beiden Personenlisten nach Kennung. */
function betriebsPaare(alt, neu) {
  if (!alt || !Array.isArray(alt.mandanten) || !neu || !Array.isArray(neu.mandanten)) return [];
  const vorher = new Map(alt.mandanten.filter(Boolean).map((m) => [m.id, m]));
  return neu.mandanten.filter((m) => m && vorher.has(m.id))
    .map((m) => ({ mandantId: m.id, frueher: jeKennung(vorher.get(m.id)), jetzt: jeKennung(m) }));
}

/**
 * Wer gilt im neuen Stand, galt im gespeicherten aber nicht? Nur in Betrieben, die schon gespeichert sind (einen
 * entfernten und wieder eingefügten Betrieb deckt betriebsfolge.mjs). `unbekannt`: Der gespeicherte Stand kennt die
 * Kennung gar nicht — eine Rückkehr ist das nur, wenn sie früher vergeben war (fruehere-kennungen.mjs).
 * @param {any} alt gespeicherter Stand oder Kern @param {any} neu zu schreibender Stand oder Kern
 * @param {string} heute JJJJ-MM-TT (Europe/Berlin)
 * @returns {{mandantId: string, personId: string, unbekannt: boolean}[]}
 */
export function rueckkehrer(alt, neu, heute) {
  const aus = [];
  for (const { mandantId, frueher, jetzt } of betriebsPaare(alt, neu)) {
    for (const [id, liste] of jetzt) {
      if (!aktivePerson({ personen: liste }, id, heute)) continue;
      if (aktivePerson({ personen: frueher.get(id) || [] }, id, heute)) continue;
      aus.push({ mandantId, personId: id, unbekannt: !frueher.has(id) });
    }
  }
  return aus;
}

/** Kennungen, die der neue Stand aus der Personalliste entfernt. @returns {{mandantId: string, personId: string}[]} */
export function entfernteKennungen(alt, neu) {
  const aus = [];
  for (const { mandantId, frueher, jetzt } of betriebsPaare(alt, neu))
    for (const id of frueher.keys()) if (!jetzt.has(id)) aus.push({ mandantId, personId: id });
  return aus;
}
