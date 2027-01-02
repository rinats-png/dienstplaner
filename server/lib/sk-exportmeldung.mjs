/* ==========================================================================
   MELDUNG ZUM PERSONALDATENEXPORT (Nr. 46)

   Wird ein Sicherungsschlüssel mit Personaldaten für einen EINMALIGEN Zweck angelegt (sicherungsschluessel.mjs
   SK_ZWECKE, wiederkehrend: false), bekommt jede heute aktive Person des Betriebs eine Mitteilung in der App. Ein
   Schlüssel für die regelmäßige Lohnabrechnung löst keine Mitteilung aus; er steht mit Zweck in der Schlüsselliste
   der Leitung und im Protokoll.

   Die Mitteilung nennt nur den Zweck in fester Form — keine Daten, keinen Anlass im Wortlaut, keinen Schlüssel, keine
   Kennung. Nur in der App (die Art steht bewusst nicht in ZUSTELLARTEN: keine Mail, kein Push), Kennung „n-pexport-…"
   (mitteilungen.mjs nurVomServer). Rein: keine Ablage, kein Versand.
   ========================================================================== */
import { servermitteilung } from "./mitteilungen.mjs";
import { geltendePerson } from "./personengueltig.mjs";
import { SK_ZWECKE } from "./sicherungsschluessel.mjs";

export const PEXPORT_ART = "personalexportEingerichtet";
export const PEXPORT_TITEL = "Export von Personaldaten eingerichtet";
const ZWECK_IN_MELDUNG = {
  anbieterwechsel: "Wechsel des Lohn- oder Personalsystems",
  einzelfall: "einmaliger Anlass",
};

/** Text der Mitteilung zu einem Zweck. @param {string} zweck */
export const pexportText = (zweck) => `Die Leitung hat einen einmaligen Export der Personaldaten des Betriebs eingerichtet `
  + `(Zweck: ${ZWECK_IN_MELDUNG[zweck] || "einmaliger Anlass"}). Er enthält auch Bank-, Steuer-, Sozialversicherungs- und `
  + `Lohnangaben. Fragen dazu beantwortet die Leitung.`;

/** Löst dieser Zweck eine Mitteilung an die Beschäftigten aus? @param {string} zweck */
export const pexportMeldet = (zweck) => {
  const z = Object.prototype.hasOwnProperty.call(SK_ZWECKE, zweck) ? SK_ZWECKE[zweck] : null;
  return !!z && z.umfang === "personal" && z.wiederkehrend === false;
};

/**
 * Die Mitteilungen anhängen. `nr` macht die Kennung je Schlüssel eindeutig (ohne den Schlüssel preiszugeben).
 * @param {any} m Betrieb  @param {{ zweck: string, nr: string, heute: string }} o
 * @returns {{ mandant: any, ids: string[] }}
 */
export function pexportMitteilungen(m, { zweck, nr, heute }) {
  if (!pexportMeldet(zweck) || !m || typeof m !== "object") return { mandant: m, ids: [] };
  const basis = Array.isArray(m.nachrichten) ? m.nachrichten : [];
  const vorhanden = new Set(basis.filter((n) => n && typeof n === "object").map((n) => String(n.id)));
  const dazu = [];
  for (const p of (Array.isArray(m.personen) ? m.personen : [])) {
    if (!p || typeof p !== "object" || !geltendePerson(m, p.id, heute)) continue;
    const id = `n-pexport-${nr}-${p.id}`;
    if (vorhanden.has(id)) continue;
    dazu.push(servermitteilung({ id, personId: p.id, art: PEXPORT_ART, titel: PEXPORT_TITEL, text: pexportText(zweck),
      ziel: "profil", quelle: { art: "personalexport", zweck } }));
  }
  return { mandant: dazu.length ? { ...m, nachrichten: [...dazu, ...basis] } : m, ids: dazu.map((n) => n.id) };
}
