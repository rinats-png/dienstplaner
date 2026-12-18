/* ==========================================================================
   Lohnschalter der Oberfläche (W9-Lohn, Betreiberentscheidung 03.12. §5)

   Quelle ist allein der Server (server/lib/schalter.mjs, lohnSchalterFuer; jeder Schalter Vorgabe AUS). GET
   /api/bestand meldet `lohn: { … }` nur mit eingeschalteten Schaltern; src/speicher.js (lies) setzt sie hier. Fehlt
   die Angabe, bleibt alles aus (fail-closed). Die Merker steuern nur die Anzeige — prüfen und rechnen tut der Server.
   ========================================================================== */
const BEKANNT = ["lohnartenEditor", "mehrarbeitWahl", "zuschlagsbasis", "zweiteFreigabe", "storno", "klaerung", "ausnahmeGesetzlich", "freigabePerson"];
/** @type {Record<string, boolean>} */
let stand = {};
/** Nur aus src/speicher.js (Antwort des Servers) und aus Prüfungen. @param {unknown} wert */
export function lohnSchalterSetzen(wert) {
  const w = wert && typeof wert === "object" && !Array.isArray(wert) ? /** @type {Record<string, unknown>} */ (wert) : {};
  stand = Object.fromEntries(BEKANNT.map((k) => [k, w[k] === true]));
}
/** Ist der Lohnschalter `name` an? @param {string} name */
export const lohnSchalter = (name) => stand[name] === true;
/** Hat die angemeldete Person der Planung ein freigegebenes Einzelrecht zur Lohnfreigabe? Nur Anzeige; prüfen tut der Server.
 *  @param {any} sitz */
export const hatLohnfreigabeEinzelrecht = (sitz) => lohnSchalter("freigabePerson")
  && !!(sitz && sitz.person && sitz.person.rolle === "planer" && sitz.person.lohnfreigabe
    && typeof sitz.person.lohnfreigabe === "object"
    && (!sitz.person.lohnfreigabe.betreiberFreigabe || sitz.person.lohnfreigabe.betreiberFreigabe.status === "freigegeben"));
