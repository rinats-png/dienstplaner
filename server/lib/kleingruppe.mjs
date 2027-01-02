/* ==========================================================================
   KLEINGRUPPENSCHUTZ — eine Mindestgruppe für alle aggregierten Ausgaben

   Betreiberentscheidung 2026-11-29 (P1, docs/acc45/KONZEPT-KLEINGRUPPEN.md,
   E-B1): zentrale Mindestgruppe k = 5. Ein Betrieb darf sie erhöhen
   (einstellungen.kleingruppeK, ganze Zahl), nie unter 5 senken. Keine
   parallelen Konstanten: Bestätigungszähler an den Betriebsrat (sicht.mjs),
   Auswertung für den Betriebsrat (br-auswertung.mjs) und die Verteilung im
   Erfüllungsbericht (engine/erfuellungsbericht.mjs) lesen diesen Wert.
   Bis 2026-11-29 stand dort an drei Stellen k = 3.
   Rein und deterministisch: kein Datum, keine Uhr, kein Netz.
   ========================================================================== */

/** Untergrenze der Mindestgruppe (verbindlich, Betreiberentscheidung 2026-11-29). */
export const KLEINGRUPPE_K = 5;
/** Obergrenze einer betrieblichen Erhöhung (Schutz vor unsinnigen Werten; mehr unterdrückt praktisch alles). */
export const KLEINGRUPPE_K_MAX = 1000;

/**
 * Wirksame Mindestgruppe eines Betriebs: KLEINGRUPPE_K, oder ein höherer Wert aus einstellungen.kleingruppeK.
 * Fehlend, ungültig oder kleiner als 5: 5 (nie senkbar, fail-closed). Größer als KLEINGRUPPE_K_MAX: KLEINGRUPPE_K_MAX.
 * @param {any} m Betrieb (oder null)
 * @returns {number}
 */
export function kleingruppeK(m) {
  const w = m && m.einstellungen && typeof m.einstellungen === "object" ? m.einstellungen.kleingruppeK : undefined;
  if (typeof w !== "number" || !Number.isInteger(w) || w <= KLEINGRUPPE_K) return KLEINGRUPPE_K;
  return Math.min(w, KLEINGRUPPE_K_MAX);
}

/* --------------------------------------------------------------------------
   SCHREIBPRÜFUNG (W75, A-6: „je Betrieb erhöhbar“; Lücke laut ABSCHLUSS-ABGLEICH A-6)
   Ein NEUER oder GEÄNDERTER Wert einstellungen.kleingruppeK muss eine ganze Zahl von KLEINGRUPPE_K bis
   KLEINGRUPPE_K_MAX sein. Ein unveränderter Altwert blockiert nie (wie Ruhezeit, regelwerk.mjs); Entfernen ist erlaubt
   (wirksam KLEINGRUPPE_K). Das Lesen bleibt fail-closed (kleingruppeK oben).
   -------------------------------------------------------------------------- */
export const KLEINGRUPPE_UNGUELTIG_CODE = "KLEINGRUPPE_UNGUELTIG";
const KLEINGRUPPE_GRUND = `Die Mindestgruppe ist ein technischer Schutzwert: erlaubt ist eine ganze Zahl von ${KLEINGRUPPE_K} bis ${KLEINGRUPPE_K_MAX}; sie lässt sich je Betrieb nur erhöhen.`;

/**
 * Eingabe des Feldes (W200, A-6): dieselbe Regel wie die Schreibprüfung. Leer: kein eigener Wert (Vorgabe KLEINGRUPPE_K).
 * Ungültig: Fehlertext, nichts wird übernommen.
 * @param {string} roh
 * @returns {{ wert: (number|undefined), fehler: (string|null) }}
 */
export function kleingruppeEingabe(roh) {
  const t = String(roh ?? "").trim();
  if (t === "") return { wert: undefined, fehler: null };
  const w = /^\d+$/.test(t) ? Number(t) : NaN;
  if (Number.isInteger(w) && w >= KLEINGRUPPE_K && w <= KLEINGRUPPE_K_MAX) return { wert: w, fehler: null };
  return { wert: undefined, fehler: KLEINGRUPPE_GRUND };
}

/**
 * @param {any} altBestand gespeicherter Bestand oder null (Neuanlage: jeder Wert zählt als neu)
 * @param {any} neuBestand zu schreibender Bestand
 * @returns {null | { grund: string, feld: string }}
 */
export function bestandKleingruppeFehler(altBestand, neuBestand) {
  const objekt = (/** @type {any} */ x) => !!x && typeof x === "object" && !Array.isArray(x);
  const alt = new Map((altBestand && Array.isArray(altBestand.mandanten) ? altBestand.mandanten : [])
    .filter(objekt).map((/** @type {any} */ m) => [String(m.id), m]));
  const neu = neuBestand && Array.isArray(neuBestand.mandanten) ? neuBestand.mandanten : [];
  for (let i = 0; i < neu.length; i++) {
    const m = neu[i];
    if (!objekt(m) || !objekt(m.einstellungen) || !Object.hasOwn(m.einstellungen, "kleingruppeK")) continue;
    const wert = m.einstellungen.kleingruppeK;
    const vorher = alt.get(String(m.id));
    const vorherWert = vorher && objekt(vorher.einstellungen) ? vorher.einstellungen.kleingruppeK : undefined;
    if (vorher && Object.is(vorherWert, wert)) continue;   // unverändert: nie blockieren
    if (typeof wert === "number" && Number.isInteger(wert) && wert >= KLEINGRUPPE_K && wert <= KLEINGRUPPE_K_MAX) continue;
    return { grund: KLEINGRUPPE_GRUND,
      feld: `mandanten[${i}].einstellungen.kleingruppeK` };
  }
  return null;
}
