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

   DEMO-STAND (Betreiberauftrag 18.12.2026, Paket B1): Ist FREIGEGEBENER_STAND null, kann der Betreiber mit dem Schalter
   CENTRIC_DEMO_REGISTRIERUNG=true (nur genau `true`) die Demo-Registrierung öffnen. Dann gilt ein eigener, ausdrücklich
   vorläufiger Stand (DEMO_STAND) mit zwei kurzen Demotexten (src/lib/demo-rechtstexte.js) statt der Rechtstexte. Das
   ist KEINE Rechtsfreigabe: Die Texte sagen selbst, dass sie vorläufig, nicht rechtsverbindlich und keine Rechtsberatung
   sind, und das Konto ist ein kostenloses Demo-Konto ohne Vertrag. Ein freigegebener Stand hat immer Vorrang (dann gilt
   der Schalter nicht mehr). Zurücknehmen: Schalter auf false oder entfernen.
   ========================================================================== */

/** Der freigegebene Rechtstextstand. null = nicht freigegeben (Stand heute, Entscheidung 11.12.2026). */
export const FREIGEGEBENER_STAND = null;

/** Platzhalter bis zur Rechtsentscheidung: diese Texte müssen angenommen sein (Kennungen wie in src/rechtstexte.jsx). */
export const RECHTSTEXTE_PFLICHT = Object.freeze(["agb", "datenschutz"]);

/** Vorläufiger Stand der Demo-Registrierung. Gleichlauf mit DEMO_STAND in src/lib/demo-rechtstexte.js (pruefungen/demo-registrierung.test.js). */
export const DEMO_STAND = "DEMO-2-3ee5b2d3";
/** Diese Demotexte müssen angenommen werden (Kennungen wie in src/lib/demo-rechtstexte.js). */
export const DEMO_RECHTSTEXTE_PFLICHT = Object.freeze(["demo-nutzung", "demo-datenschutz"]);

/** Ist die Demo-Registrierung eingeschaltet? Nur genau `true`; gelesen bei jeder Anfrage. */
export const demoRegistrierungAn = () => process.env.CENTRIC_DEMO_REGISTRIERUNG === "true";

const STAND_FORM = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;

/** Wirksamer Stand: der Wert im Code. Nur Prüfungen dürfen ihn verändern (standFuerPruefungen). */
let wirksam = FREIGEGEBENER_STAND;

/**
 * Der freigegebene Rechtstextstand, oder null (dann ist die öffentliche Anlage geschlossen).
 * Ein vorläufiger Demo-Stand (`DEMO-...`) zählt niemals als rechtlich freigegebener Stand.
 * @returns {string|null}
 */
export function rechtstextStand() {
  const frei = freigegebenerStand();
  if (frei !== null) return frei;
  return demoRegistrierungAn() ? DEMO_STAND : null;
}

/** Der freigegebene Stand allein (ohne Demo-Stand) oder null: der alte Selbststart `/starten` öffnet nur mit ihm. */
export function freigegebenerStand() {
  return typeof wirksam === "string" && STAND_FORM.test(wirksam) && !istDemoStand(wirksam) ? wirksam : null;
}

/** Gilt gerade der vorläufige Demo-Stand (kein freigegebener Stand, Demo-Schalter an)? */
export const demoStandAktiv = () => freigegebenerStand() === null && demoRegistrierungAn();

/** Ist dieser Stand der Stand einer Demo-Zustimmung (Kennzeichnung im Nachweis und in der Betreiberliste)? */
export const istDemoStand = (stand) => typeof stand === "string" && stand.startsWith("DEMO-");

/** Die Pflichttexte des gerade geltenden Stands. */
export const pflichtTexte = () => (demoStandAktiv() ? DEMO_RECHTSTEXTE_PFLICHT : RECHTSTEXTE_PFLICHT);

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
 * @param {{jetzt?: () => number, nurFreigegeben?: boolean}} [o]  nurFreigegeben: der Demo-Stand zählt nicht (alter Selbststart)
 * @returns {{ok: true, nachweis: {stand: string, texte: string[], am: string}}
 *   | {ok: false, grund: "geschlossen"|"fehlt"|"stand"|"unvollstaendig"}}
 */
export function einwilligungPruefen(einwilligung, { jetzt = Date.now, nurFreigegeben = false } = {}) {
  const frei = nurFreigegeben ? freigegebenerStand() : rechtstextStand();
  if (frei === null) return { ok: false, grund: "geschlossen" };
  if (!einwilligung || typeof einwilligung !== "object" || Array.isArray(einwilligung))
    return { ok: false, grund: "fehlt" };
  const e = /** @type {any} */ (einwilligung);
  if (typeof e.stand !== "string" || e.stand.trim() !== frei) return { ok: false, grund: "stand" };
  if (!Array.isArray(e.texte)) return { ok: false, grund: "unvollstaendig" };
  const gegeben = new Set(e.texte.filter((t) => typeof t === "string"));
  const pflicht = nurFreigegeben ? RECHTSTEXTE_PFLICHT : pflichtTexte();
  if (!pflicht.every((t) => gegeben.has(t))) return { ok: false, grund: "unvollstaendig" };
  return { ok: true, nachweis: { stand: frei, texte: [...pflicht], am: new Date(jetzt()).toISOString() } };
}

/** Was ein Mensch zu einer abgelehnten Zustimmung liest (nie der Stand selbst). */
export const EINWILLIGUNG_HINWEISE = Object.freeze({
  fehlt: "Bitte bestätige, dass du die Allgemeinen Geschäftsbedingungen und die Datenschutzerklärung gelesen hast und die Bedingungen annimmst.",
  unvollstaendig: "Bitte bestätige, dass du die Allgemeinen Geschäftsbedingungen und die Datenschutzerklärung gelesen hast und die Bedingungen annimmst.",
  stand: "Die Rechtstexte wurden aktualisiert. Bitte lade die Seite neu und lies sie noch einmal.",
});

/** Was ein Mensch zu einer abgelehnten Zustimmung liest — im Demo-Stand mit den Demotexten statt AGB und Datenschutzerklärung. */
export function einwilligungHinweis(grund) {
  if (demoStandAktiv() && (grund === "fehlt" || grund === "unvollstaendig"))
    return "Bitte bestätige, dass du die vorläufigen Demo-Nutzungsbedingungen und den Datenschutzhinweis zur Demo gelesen hast und annimmst.";
  return typeof grund === "string" && Object.hasOwn(EINWILLIGUNG_HINWEISE, grund) ? EINWILLIGUNG_HINWEISE[grund] : undefined;
}
