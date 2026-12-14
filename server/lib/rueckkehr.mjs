/* ==========================================================================
   RÜCKKEHR EINER PERSON (Stabilisierung S1): Der Datensatz darf zurückkommen, ein beendeter Zugang nicht.

   Ein Zugang scheitert, solange seine Person nicht gilt (personengueltig.mjs: ausgetreten, deaktiviert, anonymisiert,
   entfernt). Gesperrt ist damit noch nichts: Gilt die Person wieder, öffnete derselbe Zugang wieder. Deshalb enden vor
   jedem Schreiben, mit dem eine Person neu gilt, alle vorhandenen Zugänge dieser Kennung endgültig. Gefragt wird an der
   Ablage (bestand.mjs), also für jeden Schreibweg: Speichern, Teilweg, Rücksicherung, Import, Serveraktionen.
   Neu vergeben werden Zugänge nur über die eigenen Handlungen (Einladung durch die Leitung).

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

/**
 * Wer gilt im neuen Stand, galt im gespeicherten aber nicht? Nur in Betrieben, die schon gespeichert sind (einen
 * entfernten und wieder eingefügten Betrieb deckt betriebsfolge.mjs).
 * @param {any} alt gespeicherter Stand oder Kern @param {any} neu zu schreibender Stand oder Kern
 * @param {string} heute JJJJ-MM-TT (Europe/Berlin)
 * @returns {{mandantId: string, personId: string}[]}
 */
export function rueckkehrer(alt, neu, heute) {
  if (!alt || !Array.isArray(alt.mandanten) || !neu || !Array.isArray(neu.mandanten)) return [];
  const vorher = new Map(alt.mandanten.filter(Boolean).map((m) => [m.id, m]));
  const aus = [];
  for (const m of neu.mandanten) {
    const a = m && vorher.get(m.id);
    if (!a) continue;
    const frueher = jeKennung(a);
    for (const [id, liste] of jeKennung(m)) {
      if (!aktivePerson({ personen: liste }, id, heute)) continue;
      if (aktivePerson({ personen: frueher.get(id) || [] }, id, heute)) continue;
      aus.push({ mandantId: m.id, personId: id });
    }
  }
  return aus;
}
