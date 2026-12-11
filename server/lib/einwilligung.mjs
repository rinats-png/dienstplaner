/* ==========================================================================
   RECHTSTEXTE UND EINWILLIGUNG BEI DER ÖFFENTLICHEN ANLAGE (SELBSTSTART-1, Option B)

   Wer sich öffentlich einen Betrieb anlegt (POST /starten) oder ein Konto
   registriert (POST /api/registrierung), muss die Rechtstexte gesehen und
   angenommen haben — genau den Stand, der freigegeben ist. Das entscheidet
   der Server, nie die Oberfläche.

   Die Freigabe ist ein eigener Wert im Code, kein Schalter und keine Umgebungsvariable:

     FREIGEGEBENER_STAND   Kennung des Rechtstextstands, den der Betreiber nach der rechtlichen
                           Freigabe einträgt (z. B. „R4-1a2b3c4d“). Heute null: die öffentliche Anlage
                           ist geschlossen, auch bei eingeschaltetem Schalter.

   Warum im Code: Die Rechtstexte stecken im Bild (die Oberfläche bringt sie mit). Eine Freigabe ist damit
   immer eine Auslieferung — ein Eintrag im Quelltext, den pruefungen/selbststart-oberflaeche.test.js an
   Prüfsumme und Platzhalterfreiheit der Texte bindet. Eine Umgebungsvariable könnte einen Stand freigeben,
   den kein Mensch gelesen hat. Zurücknehmen geht jederzeit über die Schalter (Notaus wie bisher).

   Die Oberfläche kennt den Stand ihrer eingebauten Texte (src/lib/rechtstext-stand.js) und schickt ihn
   mit. Weicht er vom freigegebenen Stand ab (Oberfläche und Server gehören zu verschiedenen
   Auslieferungen), nimmt der Server die Zustimmung nicht an: Zugestimmt wird nie zu einem Text, der nicht
   angezeigt wurde.

   Welche Texte angenommen werden müssen, ist eine Rechtsfrage (Platzhalter, Entscheidung
   SELBSTSTART-R1). Die Liste steht hier an einer Stelle.

   Nichts hier verlässt den Server mit Personenbezug: Der Nachweis besteht aus Stand,
   Textkennungen und Zeitpunkt.
   ========================================================================== */

/** Der freigegebene Rechtstextstand. null = nicht freigegeben (Stand heute, Entscheidung 11.12.2026). */
export const FREIGEGEBENER_STAND = null;

/** Platzhalter bis zur Rechtsentscheidung: diese Texte müssen angenommen sein (Kennungen wie in src/rechtstexte.jsx). */
export const RECHTSTEXTE_PFLICHT = Object.freeze(["agb", "datenschutz"]);

const STAND_FORM = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;

/** Wirksamer Stand: der Wert im Code. Nur Prüfungen dürfen ihn verändern (standFuerPruefungen). */
let wirksam = FREIGEGEBENER_STAND;

/**
 * Der freigegebene Rechtstextstand, oder null (dann ist die öffentliche Anlage geschlossen).
 * @returns {string|null}
 */
export function rechtstextStand() {
  return typeof wirksam === "string" && STAND_FORM.test(wirksam) ? wirksam : null;
}

/**
 * NUR FÜR PRÜFUNGEN: setzt den wirksamen Stand im laufenden Prozess. Wirft außerhalb von vitest — in einer
 * Auslieferung gibt es keinen Weg, den Stand ohne Änderung des Quelltexts zu öffnen.
 * @param {string|null} wert
 */
export function standFuerPruefungen(wert) {
  if (!process.env.VITEST) throw new Error("standFuerPruefungen: nur unter vitest");
  wirksam = wert;
}

/**
 * Prüft die Zustimmung aus dem Rumpf gegen den freigegebenen Stand.
 *
 * Erwartet `{ stand: string, texte: string[] }`. Jede Pflichttext-Kennung muss in `texte` stehen; weitere
 * Kennungen schaden nicht, werden aber nicht übernommen. Ein bloßes `true` zählt nicht.
 *
 * @param {unknown} einwilligung
 * @param {{jetzt?: () => number}} [o]
 * @returns {{ok: true, nachweis: {stand: string, texte: string[], am: string}}
 *   | {ok: false, grund: "geschlossen"|"fehlt"|"stand"|"unvollstaendig"}}
 */
export function einwilligungPruefen(einwilligung, { jetzt = Date.now } = {}) {
  const frei = rechtstextStand();
  if (frei === null) return { ok: false, grund: "geschlossen" };
  if (!einwilligung || typeof einwilligung !== "object" || Array.isArray(einwilligung))
    return { ok: false, grund: "fehlt" };
  const e = /** @type {any} */ (einwilligung);
  if (typeof e.stand !== "string" || e.stand.trim() !== frei) return { ok: false, grund: "stand" };
  if (!Array.isArray(e.texte)) return { ok: false, grund: "unvollstaendig" };
  const gegeben = new Set(e.texte.filter((t) => typeof t === "string"));
  if (!RECHTSTEXTE_PFLICHT.every((t) => gegeben.has(t))) return { ok: false, grund: "unvollstaendig" };
  return { ok: true, nachweis: { stand: frei, texte: [...RECHTSTEXTE_PFLICHT], am: new Date(jetzt()).toISOString() } };
}

/** Was ein Mensch zu einer abgelehnten Zustimmung liest (nie der Stand selbst). */
export const EINWILLIGUNG_HINWEISE = Object.freeze({
  fehlt: "Bitte bestätige, dass du die Allgemeinen Geschäftsbedingungen und die Datenschutzerklärung gelesen hast und die Bedingungen annimmst.",
  unvollstaendig: "Bitte bestätige, dass du die Allgemeinen Geschäftsbedingungen und die Datenschutzerklärung gelesen hast und die Bedingungen annimmst.",
  stand: "Die Rechtstexte wurden aktualisiert. Bitte lade die Seite neu und lies sie noch einmal.",
});
