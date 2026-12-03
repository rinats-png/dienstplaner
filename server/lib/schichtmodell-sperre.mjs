/* ==========================================================================
   LAUFZEITSPERRE DER PLANWIRKUNG: WIRKUNGSBEGINN JE BETRIEB (Betreiberentscheidung E-9, 2026-12-03, Nachtrag;
   M-6 aus der Prüfung von W10 zu d47ced57)

   Der Stichtag CENTRIC_SCHICHTMODELL_WIRKUNG_AB gilt für den ganzen Server. Gibt ein Betrieb zwischen der Vorprüfung
   auf der Datenkopie und dem Einschalten einen Monat ab dem Stichtag frei, rechnete dieser Plan nach dem Einschalten
   anders. Deshalb hat jeder Betrieb seinen eigenen Wirkungsbeginn (fachpruefung.mjs, wirkungsbeginnBetrieb):

     max(Stichtag, Erster des Monats nach dem letzten geschützten Monat, Erster des Monats nach dem Beobachtungstag)

   Beobachtungstag ist der Tag, an dem der Server die Wirkung für diesen Betrieb zum ersten Mal zeigt oder schreibt:
   die erste Anfrage GET /api/bestand des Raums unter Wirkung (daten.mjs → bestand.mjs wirkungsbeginnBeobachten) oder
   der erste Schreibvorgang unter Wirkung, was zuerst kommt. Dann schreibt der Server den Wert aus dem GESPEICHERTEN
   Stand fest (WIRKUNG_AB_FELD am Betrieb). So wirkt kein Modell im laufenden oder einem vergangenen Monat, und ein
   Plan, den jemand mit Wirkung gesehen hat, rechnet später nicht anders.

   Je Betrieb fail-closed: Ohne festgeschriebenen Wert (noch nicht beobachtet, Festschreiben gescheitert) oder mit
   ungültigem Wert wirkt für diesen Betrieb nichts (Quelle `false`, fachpruefung.mjs schichtmodellGesperrt; die
   Oberfläche bekommt null und schaltet die Wirkung nicht ein). Es gibt keinen still berechneten Ersatzwert.

   Unveränderlich: Beide Schreibwege der Ablage (bestandSchreiben, teileSchreiben — darüber laufen PUT, Teilweg,
   Rücksicherung, Import und alle Serveraktionen) übernehmen ein gespeichertes Feld unverändert, auch ein ungültiges,
   auch bei abgeschalteter Wirkung (beim ERSTEN Einschalten festgeschrieben, Ab- und Wiedereinschalten ändert nichts).
   Nur ein Betrieb ohne gespeicherten Stand (Rücksicherung in einen leeren Raum) behält einen gültigen mitgebrachten
   Wert — Raum anlegen (daten.mjs) und Betrieb anlegen (rechte.mjs) verwerfen ihn vorher. Das Feld geht nie hinaus
   (nicht im Katalog von sicht.mjs); /einrichten/wirkungsbeginn zeigt es je Betrieb.
   Ohne Nebenwirkung beim Laden (anders als schichtmodell-wirkung.mjs).
   ========================================================================== */
import { stichtagGueltig, wirkungsbeginnBetrieb, WIRKUNG_AB_FELD } from "./fachpruefung.mjs";
import { schichtmodellWirkungWirksam, schichtmodellWirkungAb } from "./schalter.mjs";
import { betriebstag } from "./betriebszeit.mjs";

export { WIRKUNG_AB_FELD };
const objekt = (/** @type {any} */ x) => !!x && typeof x === "object" && !Array.isArray(x);
const hatFeld = (/** @type {any} */ x) => objekt(x) && Object.prototype.hasOwnProperty.call(x, WIRKUNG_AB_FELD);

/* Der Beobachtungstag (Berlin). Prüfungen setzen ihn fest (wirkungsbeginnHeuteSetzen), sonst hinge ihr Ergebnis vom Kalender ab. */
let heuteQuelle = () => betriebstag(new Date());
/** @param {(() => string) | null} f */
export function wirkungsbeginnHeuteSetzen(f) { heuteQuelle = typeof f === "function" ? f : () => betriebstag(new Date()); }
const heute = () => heuteQuelle();

/**
 * Der Wirkungsbeginn eines Betriebs am Server: der festgeschriebene Wert, sonst false (gesperrt); ohne Betrieb der
 * Stichtag; ohne gültigen Stichtag null.
 * @param {any} m Betrieb (gespeicherter Stand)
 * @param {string | null} [ab] Stichtag (Vorgabe: aus der Umgebung, nur wenn zulässig)
 * @returns {string | false | null}
 */
export function wirkungsbeginnServer(m, ab = schichtmodellWirkungAb()) {
  if (!stichtagGueltig(ab)) return null;
  if (!objekt(m)) return /** @type {string} */ (ab);
  return hatFeld(m) && stichtagGueltig(m[WIRKUNG_AB_FELD]) ? m[WIRKUNG_AB_FELD] : false;
}

/** Die Quelle des Stichtags für die Planrechnung am Server (fachpruefung.mjs schichtmodellStichtagSetzen); im Zweifel gesperrt. */
export const stichtagJeBetrieb = (/** @type {any} */ m) => { try { return wirkungsbeginnServer(m); } catch { return false; } };

/**
 * Den Wirkungsbeginn je Betrieb in einen neuen Bestand übernehmen (rein; gibt `neu` selbst zurück, wenn nichts zu tun ist).
 * Je Betrieb (gleiche Kennung):
 *   gespeichert mit Feld (gültig oder nicht) → dieses Feld unverändert (auch bei Wirkung aus)
 *   kein gespeicherter Betrieb               → ein gültiger mitgebrachter Wert bleibt; sonst wie unten aus dem neuen Stand
 *   ohne Feld, Wirkung an                    → berechnet aus dem GESPEICHERTEN Stand und dem Beobachtungstag `heute`
 *   sonst                                    → kein Feld (ein mitgeschicktes fällt weg)
 * @param {any} alt gespeicherter Bestand (oder Kern) vor dem Schreibvorgang; null = keiner
 * @param {any} neu zu schreibender Bestand (oder Kern)
 * @param {{ wirksam?: boolean, stichtag?: string | null, heute?: string }} [opt]
 */
export function wirkungsbeginnFestschreiben(alt, neu, { wirksam = schichtmodellWirkungWirksam(), stichtag = schichtmodellWirkungAb(), heute: tag = heute() } = {}) {
  if (!objekt(neu) || !Array.isArray(neu.mandanten)) return neu;
  const an = wirksam === true && stichtagGueltig(stichtag);
  /** @type {Map<any, any>} */ const vorher = new Map();
  for (const x of objekt(alt) && Array.isArray(alt.mandanten) ? alt.mandanten : []) if (objekt(x)) vorher.set(x.id, x);
  let geaendert = false;
  const mandanten = neu.mandanten.map((/** @type {any} */ x) => {
    if (!objekt(x)) return x;
    const a = vorher.get(x.id);
    let soll;
    if (a && hatFeld(a)) soll = a[WIRKUNG_AB_FELD];
    else if (!a && stichtagGueltig(x[WIRKUNG_AB_FELD])) soll = x[WIRKUNG_AB_FELD];
    else if (an) soll = wirkungsbeginnBetrieb(a || x, /** @type {string} */ (stichtag), tag);
    else soll = undefined;
    const hat = hatFeld(x);
    if (soll === undefined ? !hat : hat && x[WIRKUNG_AB_FELD] === soll) return x;
    geaendert = true;
    if (soll === undefined) { const { [WIRKUNG_AB_FELD]: _weg, ...rest } = x; return rest; }   // eslint-disable-line no-unused-vars
    return { ...x, [WIRKUNG_AB_FELD]: soll };
  });
  return geaendert ? { ...neu, mandanten } : neu;
}

/**
 * Für /einrichten: der Wirkungsbeginn je Betrieb, nur Kennung, Name und Datum. „offen“ = noch nicht beobachtet; die
 * Vorschau ist der Wert, den der Server bei einer Beobachtung heute festschriebe (nur mit Wirkung).
 * @param {any} bestand @param {{ wirksam?: boolean, stichtag?: string | null, heute?: string }} [opt]
 */
export function wirkungsbeginnUebersicht(bestand, { wirksam = schichtmodellWirkungWirksam(), stichtag = schichtmodellWirkungAb(), heute: tag = heute() } = {}) {
  const an = wirksam === true && stichtagGueltig(stichtag);
  return (objekt(bestand) && Array.isArray(bestand.mandanten) ? bestand.mandanten : []).filter(objekt).map((/** @type {any} */ m) => {
    const kopf = { id: m.id ?? null, name: typeof m.name === "string" ? m.name : null };
    if (hatFeld(m)) return stichtagGueltig(m[WIRKUNG_AB_FELD])
      ? { ...kopf, stand: "festgeschrieben", wirkungsbeginn: m[WIRKUNG_AB_FELD] }
      : { ...kopf, stand: "ungueltig", wirkungsbeginn: null };
    return { ...kopf, stand: "offen", wirkungsbeginn: null,
      ...(an ? { vorschau: wirkungsbeginnBetrieb(m, /** @type {string} */ (stichtag), tag) } : {}) };
  });
}
