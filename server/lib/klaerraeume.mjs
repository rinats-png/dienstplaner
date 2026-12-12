/* ==========================================================================
   RÄUME DER IDENTITÄTSKLÄRUNG (Entscheidung 12.12.2026 19:00 Nr. 6, Nachtrag Variante A)

   Die Klärung durch den Betreiber (daten.mjs: GET /api/identitaetsklaerungen, POST /api/identitaetsklaerung,
   POST /api/personentrennung) wirkte nur im Raum des Betreibers. Betriebe in eigenen Räumen (Selbststart, Testbetrieb
   über ein Konto mit Ersteinrichtung) blieben ungeklärt, ihre zweite Leitungsfreigabe damit dauerhaft blockiert.

   Welche Räume: der eigene Raum des Betreibers und die Räume der serverseitigen Nachfassliste „selbststarts“
   (provisionierung.mjs, höchstens SELBSTSTARTS_MAX Einträge — damit ist auch der Aufwand je Abruf begrenzt). Der Client
   wählt keinen Raum frei: Er nennt einen Raum, und der Server prüft ihn bei jedem Schreibweg erneut gegen diese Liste —
   und dass er kein Demoraum ist, keine begonnene Löschung trägt und einen Kern hat (gelöschter Raum: nicht vorhanden).

   Was der Betreiber aus FREMDEN Räumen sieht (datensparsam, keine allgemeine Ausweitung des Zugriffs auf Personendaten):
   nur Betriebe mit tatsächlich offener Klärung (mindestens zwei aktive Leitungen mit Zugang, mindestens eine offen —
   erst dann gibt es eine zweite Leitungsfreigabe) oder mit von ihm erledigter Klärung (geklärt bzw. getrennt). Dort nur
   die Namen der Leitungspersonen mit Zugang, ihren Stand und Verknüpfungen zwischen genau diesen Leitungen; als
   Bezeichnung den Namen aus der Nachfassliste (kein Feld des Bestands). Keine weiteren Personen, keine Personalnummern,
   keine Zugänge. Ein unlesbarer Raum leert die Liste nicht, er erscheint als „nicht prüfbar“.
   ========================================================================== */

import { bestandKernLesenStreng } from "./bestand.mjs";
import { SELBSTSTARTS_MAX } from "./provisionierung.mjs";

const istDemo = (raum) => /^demo-/i.test(raum);
const LOESCHMARKE = "loeschung:";

/** Höchstzahl fremder Räume je Abruf der Liste (die Nachfassliste ist ebenso begrenzt). */
export const KLAERRAEUME_MAX = SELBSTSTARTS_MAX;

/**
 * Die Räume der Nachfassliste (ohne den eigenen, ohne Demoräume, je Raum einmal, neueste zuerst). Wirft bei Lesefehler.
 * @returns {Promise<Array<{raum: string, name: string}>>}
 */
export async function fremdeKlaerraeume(store, eigen) {
  const liste = await store.get("selbststarts", { type: "json" });
  const aus = [];
  const gesehen = new Set([eigen]);
  for (const x of Array.isArray(liste) ? liste : []) {
    if (!x || typeof x !== "object" || typeof x.raum !== "string" || !x.raum || istDemo(x.raum) || gesehen.has(x.raum)) continue;
    gesehen.add(x.raum);
    aus.push({ raum: x.raum, name: typeof x.name === "string" ? x.name : "" });
  }
  return aus;
}

/**
 * Den Zielraum eines Schreibwegs prüfen. Ohne Angabe (oder der eigene Raum): der eigene Raum wie bisher. Sonst nur ein
 * Raum aus der Nachfassliste, kein Demoraum, keine begonnene Löschung, mit Kern. Wirft bei Lesefehler (→ 503).
 * @returns {Promise<{ok: true, raum: string, fremd: boolean} | {ok: false, status: number, fehler: string}>}
 */
export async function klaerraumPruefen(store, eigen, raum) {
  if (raum === undefined || raum === eigen) return { ok: true, raum: eigen, fremd: false };
  if (typeof raum !== "string" || !raum || raum.length > 120)
    return { ok: false, status: 400, fehler: "Raum nur aus der Liste der Klärungen." };
  const nicht = /** @type {{ok: false, status: number, fehler: string}} */ ({ ok: false, status: 404, fehler: "Kein Betrieb vorhanden." });
  if (istDemo(raum)) return nicht;
  if (!(await fremdeKlaerraeume(store, eigen)).some((x) => x.raum === raum)) return nicht;
  if ((await store.get(LOESCHMARKE + raum, { type: "json" })) != null) return nicht;
  const kern = await bestandKernLesenStreng(store, raum);
  if (!kern || !kern.bestand || !Array.isArray(kern.bestand.mandanten)) return nicht;
  return { ok: true, raum, fremd: true };
}

/** Hat ein Raum (Kern) überhaupt eine Leitungsperson? Billige Vorprüfung vor dem Lesen der Mitgliedschaften. */
export const hatLeitung = (bestand) => (Array.isArray(bestand?.mandanten) ? bestand.mandanten : [])
  .some((m) => m && Array.isArray(m.personen) && m.personen.some((p) => p && p.rolle === "leitung"));

/**
 * Sicht des Betreibers auf einen Betrieb in einem fremden Raum: null, wenn er dort nichts zu klären hat oder nichts
 * von ihm Erledigtes steht; sonst nur Leitungen und Verknüpfungen zwischen diesen Leitungen.
 */
export function fremdeSicht(leitungen, verknuepfungen) {
  const ids = new Set(leitungen.map((l) => l.person));
  const verk = verknuepfungen.filter((v) => ids.has(v.a) && ids.has(v.b));
  const erledigt = leitungen.some((l) => l.stand === "geklaert") || verk.some((v) => v.stand === "getrennt");
  const offen = leitungen.length >= 2 && (leitungen.some((l) => l.stand !== "geklaert") || verk.some((v) => v.stand !== "getrennt"));
  if (!erledigt && !offen) return null;
  return {
    leitungen: leitungen.map((l) => ({ person: l.person, name: l.name, stand: l.stand,
      ...(l.stand === "geklaert" ? { art: l.art, am: l.am } : { grund: l.grund }), ...(l.gleicherName ? { gleicherName: true } : {}) })),
    verknuepfungen: verk.map((v) => ({ a: v.a, aName: v.aName, b: v.b, bName: v.bName, stand: v.stand,
      ...(v.stand === "getrennt" ? { art: v.art, am: v.am } : { grund: v.grund }) })),
  };
}
