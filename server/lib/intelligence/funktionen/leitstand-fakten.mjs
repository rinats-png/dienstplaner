/* ==========================================================================
   INTELLIGENCE — FAKTEN UND BATCH-EINTRÄGE FÜR F4, F11, F12 (WP-I29, nur für Gateway mit Attrappe)

   Die Listen rechnet lib/leitstand-hinweise.mjs (ohne KI, produktiver Weg hinter CENTRIC_LEITSTAND_HINWEISE). Hier entsteht,
   was ein Modelltext dazu bekäme: je Ereignisart EINE Zahl aus der Rollensicht — keine Person, kein Name, kein Datum, kein Satz.
   Und die Batch-Einträge für den Lauf (batch-lauf.mjs): nur Funktionen mit mindestens einem Ereignis („kein Ereignis → kein
   Aufruf“). Nichts ist verdrahtet: kein Zeitplan, keine Route, keine Ablage, kein process.env.
   ========================================================================== */
import { fruehwarnungen, abschlussPruefliste, wochenbriefing } from "../../leitstand-hinweise.mjs";
import { mitTagesdatum } from "../../engine/zeit.mjs";
import { addDays } from "../../regelwerk.mjs";

const RECHNEN = Object.freeze({
  F4: (m, heute) => wochenbriefing(m, heute),
  F11: (m, heute) => fruehwarnungen(m, heute),
  F12: (m, heute, ym) => abschlussPruefliste(m, ym),
});

/** Zahl je Ereignisart (F12: betroffene Personen bzw. Vorgänge); nicht berechenbar → leer. */
function zahlen(funktion, m, heute, ym) {
  const r = /** @type {any} */ (mitTagesdatum(heute, () => RECHNEN[funktion](m, heute, ym)));
  const je = new Map();
  if (r.ok) for (const p of r.ereignisse || r.punkte) je.set(p.art, (je.get(p.art) || 0) + (funktion === "F12" ? p.anzahl : 1));
  return je;
}

/**
 * Faktenquelle des Gateways (WP-I12-Schnittstelle). Die Sicht ist die Rollensicht des Faktenpakets.
 * @param {() => string} heute JJJJ-MM-TT
 */
export const leitstandFaktenquelle = (heute) => ({ funktion, sicht, zeitraum }) => {
  if (!Object.hasOwn(RECHNEN, funktion) || !zeitraum) return [];
  return [...zahlen(funktion, sicht, heute(), zeitraum.von.slice(0, 7))].map(([art, wert]) => ({ feld: "kennzahl.wert", ref: art, wert }));
};

/**
 * Batch-Einträge für einen Lauf aus der Rollensicht eines Betriebs. F12 betrachtet den laufenden, bis zum 3. den Vormonat.
 * Wer welche Funktion auslösen darf, prüft der Batch-Lauf (F4 nur Leitung).
 * @param {any} sicht @param {string} heute @param {readonly string[]} funktionen
 */
export function leitstandStapel(sicht, heute, funktionen) {
  const ym = Number(heute.slice(8, 10)) <= 3 ? addDays(`${heute.slice(0, 7)}-01`, -1).slice(0, 7) : heute.slice(0, 7);
  const zeitraum = {
    F4: { von: heute, bis: addDays(heute, 6) },
    F11: { von: heute, bis: addDays(heute, 21) },
    F12: { von: `${ym}-01`, bis: addDays(`${addDays(`${ym}-01`, 32).slice(0, 7)}-01`, -1) },
  };
  return funktionen.filter((f) => Object.hasOwn(RECHNEN, f) && zahlen(f, sicht, heute, ym).size > 0)
    .map((funktion) => ({ funktion, eingabe: { zeitraum: zeitraum[funktion] } }));
}
