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

   W71 P6 (3) [S], Nachweis („Stichtag dokumentiert“, Betreiberentscheidung 03.12.): Wer den Wert neu festschreibt, legt
   daneben NACHWEIS_FELD ab — { am, durch, grundlage: { stichtag, beobachtungstag, letzterGeschuetzterMonat, wirkungsbeginn } }.
   durch = Schreibvorgang (bestandSchreiben/teileSchreiben, auch „erste Beobachtung“), am = Zeitpunkt am Server. Der
   Nachweis folgt denselben Regeln wie der Wert: aus dem gespeicherten Stand übernommen (auch ein fehlender bleibt fehlend,
   kein nachträglich erfundener), nur bei einer Rücksicherung in einen leeren Raum mitgebracht, sonst verworfen. Er geht
   nie hinaus (nicht im Katalog, NUR_SERVER im Teilweg; Raum/Betrieb anlegen verwerfen ihn); /einrichten zeigt ihn.

   W71 P6 (1) [S], Freigabe je Betrieb (fail-closed): Neu festgeschrieben wird nur ein Betrieb, den
   CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE für seinen Raum nennt (schalter.mjs), mit dem späteren Stichtag von global und
   Eintrag. Zur Laufzeit wirkt ein festgeschriebener Beginn nur, solange RAUM UND Betrieb freigegeben sind (Opus-Review:
   der Raum der Anfrage kommt aus wirkungsraum.mjs; ohne ihn gesperrt), und frühestens ab dem Stichtag des Eintrags.
   Ein mitgebrachter Wert (Rücksicherung, Raumkopie, Import) wird nur übernommen, wenn der Eintrag für DIESEN Raum
   besteht. Ohne Liste: kein Betrieb.
   W71 P6 (2) [S], Vorprüfung je Betrieb (wirkungsVorpruefungBetrieb): nur lesend, nur Zahlen und Monate —
   /einrichten/wirkungsvorpruefung und die Übersicht für freigegebene, noch offene Betriebe.
   ========================================================================== */
import { stichtagGueltig, wirkungsbeginnBetrieb, geschuetzteMonate, WIRKUNG_AB_FELD } from "./fachpruefung.mjs";
import { schichtmodellWirkungWirksam, schichtmodellWirkungAb, schichtmodellWirkungBetriebe, schichtmodellWirkungBetriebStichtag }
  from "./schalter.mjs";
import { wirkungsRaum } from "./wirkungsraum.mjs";
import { stichtagZulaessig, wirkungsbeginn, wirkungsbeginnKonflikte, wirkungsVorpruefung } from "./schichtzuordnung.mjs";
import { betriebstag } from "./betriebszeit.mjs";

export { WIRKUNG_AB_FELD };
export { imWirkungsRaum, wirkungsRaumMerken, wirkungsRaum } from "./wirkungsraum.mjs";
export const NACHWEIS_FELD = "schichtmodellWirkungNachweis";
const objekt = (/** @type {any} */ x) => !!x && typeof x === "object" && !Array.isArray(x);
const hatFeld = (/** @type {any} */ x) => objekt(x) && Object.prototype.hasOwnProperty.call(x, WIRKUNG_AB_FELD);
const nachweisVon = (/** @type {any} */ x) => (objekt(x) && objekt(x[NACHWEIS_FELD]) ? x[NACHWEIS_FELD] : undefined);

/** Der Nachweis einer neuen Festschreibung (rein). @param {any} m gespeicherter Stand des Betriebs (Grundlage) */
function nachweisNeu(m, stichtag, tag, ergebnis, durch, jetzt, freigabe) {
  const g = geschuetzteMonate(m);
  const letzter = g.length ? g[g.length - 1] : null;
  return { am: jetzt, durch: typeof durch === "string" && durch.trim() ? durch.trim().slice(0, 200) : "unbekannt",
    grundlage: { stichtag, freigabe, beobachtungstag: /^\d{4}-\d{2}-\d{2}$/.test(String(tag)) ? tag : null,
      letzterGeschuetzterMonat: letzter ? { monat: letzter.monat, arten: [...letzter.arten] } : null, wirkungsbeginn: ergebnis } };
}

/* Der Beobachtungstag (Berlin). Prüfungen setzen ihn fest (wirkungsbeginnHeuteSetzen), sonst hinge ihr Ergebnis vom Kalender ab. */
let heuteQuelle = () => betriebstag(new Date());
/** @param {(() => string) | null} f */
export function wirkungsbeginnHeuteSetzen(f) { heuteQuelle = typeof f === "function" ? f : () => betriebstag(new Date()); }
const heute = () => heuteQuelle();

/**
 * Der Wirkungsbeginn eines Betriebs am Server: der festgeschriebene Wert, sonst false (gesperrt); ohne Betrieb (kein
 * Objekt) ebenfalls false — der allgemeine Stichtag umginge sonst die Freigabe je Betrieb (P16, fail-closed); ohne
 * gültigen Stichtag null.
 * @param {any} m Betrieb (gespeicherter Stand)
 * @param {string | null} [ab] Stichtag (Vorgabe: aus der Umgebung, nur wenn zulässig)
 * @param {{ raum?: string | null, freigabe?: (raum: any, id: any) => string | null }} [o] W71 P6 (1), Opus-Review: Raum
 *   (Vorgabe: der Raum der Anfrage, wirkungsraum.mjs) und Freigabe je Raum und Betrieb (Vorgabe: Umgebung)
 * @returns {string | false | null}
 */
export function wirkungsbeginnServer(m, ab = schichtmodellWirkungAb(), { raum = wirkungsRaum(), freigabe = schichtmodellWirkungBetriebStichtag } = {}) {
  if (!stichtagGueltig(ab)) return null;
  if (!objekt(m)) return false;                                         // P16: ohne Betrieb keine Wirkung (nicht der allgemeine Stichtag)
  const f = freigabeTag(freigabe, raum, m.id);
  if (f === null) return false;                                         // P6 (1): Raum/Betrieb nicht freigegeben — gesperrt
  if (!(hatFeld(m) && stichtagGueltig(m[WIRKUNG_AB_FELD]))) return false;
  const w = /** @type {string} */ (m[WIRKUNG_AB_FELD]);
  return w > f ? w : f;                                                 // Opus 2: frühestens ab dem Stichtag des Eintrags
}

/** Die Quelle des Stichtags für die Planrechnung am Server (fachpruefung.mjs schichtmodellStichtagSetzen); im Zweifel gesperrt. */
export const stichtagJeBetrieb = (/** @type {any} */ m) => { try { return wirkungsbeginnServer(m); } catch { return false; } };

/**
 * Den Wirkungsbeginn je Betrieb in einen neuen Bestand übernehmen (rein; gibt `neu` selbst zurück, wenn nichts zu tun ist).
 * Je Betrieb (gleiche Kennung):
 *   gespeichert mit Feld (gültig oder nicht) → dieses Feld unverändert (auch bei Wirkung aus)
 *   kein gespeicherter Betrieb               → ein gültiger mitgebrachter Wert bleibt, wenn der Raum ihn freigibt;
 *                                              sonst wie unten aus dem neuen Stand
 *   ohne Feld, Wirkung an                    → berechnet aus dem GESPEICHERTEN Stand und dem Beobachtungstag `heute`
 *   sonst                                    → kein Feld (ein mitgeschicktes fällt weg)
 * @param {any} alt gespeicherter Bestand (oder Kern) vor dem Schreibvorgang; null = keiner
 * @param {any} neu zu schreibender Bestand (oder Kern)
 * Daneben der Nachweis (NACHWEIS_FELD): bei neuer Festschreibung neu (wer = durch, wann = jetzt), sonst wie der Wert.
 * P6 (1): neu festgeschrieben nur, wenn `freigabe(raum, id)` einen Stichtag liefert (ohne Raum: nie).
 * @param {{ wirksam?: boolean, stichtag?: string | null, heute?: string, durch?: string, jetzt?: string, raum?: string,
 *   freigabe?: (raum: any, id: any) => string | null }} [opt]
 */
export function wirkungsbeginnFestschreiben(alt, neu, { wirksam = schichtmodellWirkungWirksam(), stichtag = schichtmodellWirkungAb(), heute: tag = heute(),
  durch = undefined, jetzt = undefined, raum = undefined, freigabe = schichtmodellWirkungBetriebStichtag } = {}) {
  if (!objekt(neu) || !Array.isArray(neu.mandanten)) return neu;
  const an = wirksam === true && stichtagGueltig(stichtag);
  /** @type {Map<any, any>} */ const vorher = new Map();
  for (const x of objekt(alt) && Array.isArray(alt.mandanten) ? alt.mandanten : []) if (objekt(x)) vorher.set(x.id, x);
  let geaendert = false;
  const mandanten = neu.mandanten.map((/** @type {any} */ x) => {
    if (!objekt(x)) return x;
    const a = vorher.get(x.id);
    let soll, nw;
    if (a && hatFeld(a)) { soll = a[WIRKUNG_AB_FELD]; nw = nachweisVon(a); }
    else if (!a && stichtagGueltig(x[WIRKUNG_AB_FELD]) && freigabeTag(freigabe, raum, x.id) !== null) {
      soll = x[WIRKUNG_AB_FELD]; nw = nachweisVon(x);                    // mitgebracht: nur mit Eintrag für DIESEN Raum
    }
    else if (an && freigabeTag(freigabe, raum, x.id) !== null) {
      const f = /** @type {string} */ (freigabeTag(freigabe, raum, x.id));
      const st = f > /** @type {string} */ (stichtag) ? f : /** @type {string} */ (stichtag);
      soll = wirkungsbeginnBetrieb(a || x, st, tag);
      nw = nachweisNeu(a || x, st, tag, soll, durch, typeof jetzt === "string" ? jetzt : new Date().toISOString(), f);
    } else { soll = undefined; nw = undefined; }
    const hat = hatFeld(x);
    const wertGleich = soll === undefined ? !hat : hat && x[WIRKUNG_AB_FELD] === soll;
    const hatNw = objekt(x) && Object.prototype.hasOwnProperty.call(x, NACHWEIS_FELD);
    const nwGleich = nw === undefined ? !hatNw : hatNw && (x[NACHWEIS_FELD] === nw || JSON.stringify(x[NACHWEIS_FELD]) === JSON.stringify(nw));
    if (wertGleich && nwGleich) return x;
    geaendert = true;
    const { [WIRKUNG_AB_FELD]: _weg, [NACHWEIS_FELD]: _nw, ...rest } = x;   // eslint-disable-line no-unused-vars
    return { ...rest, ...(soll === undefined ? {} : { [WIRKUNG_AB_FELD]: soll }), ...(soll === undefined || nw === undefined ? {} : { [NACHWEIS_FELD]: nw }) };
  });
  return geaendert ? { ...neu, mandanten } : neu;
}

/** Der Freigabestichtag eines Betriebs (nur ein zulässiger Stichtag, nur mit Raum), sonst null; eine werfende Quelle: null. */
function freigabeTag(/** @type {any} */ freigabe, /** @type {any} */ raum, /** @type {any} */ id) {
  if (typeof raum !== "string" || !raum || typeof freigabe !== "function") return null;
  try { const v = freigabe(raum, id); return stichtagZulaessig(v) ? v : null; } catch { return null; }
}

/**
 * W71 P6 (2): Vorprüfung eines Betriebs für einen Stichtag (rein, nur lesend). Ohne `ab`: der früheste zulässige Beginn.
 * Nur Zahlen und Monate, keine Personen: konflikte = geschützte Monate ab dem Stichtag (mit Art), personen = Zahl der
 * Personen, deren Plan sich an geschützten Tagen ab ihm änderte (wirkungsVorpruefung). passt = zulässig, ohne Konflikt
 * und ohne betroffene Person, und nicht vor dem frühesten zulässigen Beginn (laufender Monat oder geschützter Monat davor).
 * @param {any} m Betrieb @param {{ ab?: string | null, heute: string }} o
 */
export function wirkungsVorpruefungBetrieb(m, { ab = null, heute: tag }) {
  const fruehester = wirkungsbeginn(m, tag);
  const st = ab === null || ab === undefined ? fruehester : ab;
  const zulaessig = stichtagZulaessig(st);
  if (!zulaessig) return { ab: st, zulaessig, fruehester, konflikte: [], personen: 0, begrenzt: false, passt: false };
  const konflikte = wirkungsbeginnKonflikte(m, st).map((k) => ({ monat: k.monat, arten: [...k.arten] }));
  const v = wirkungsVorpruefung(m, tag, { ab: st });
  const personen = v.personen.length;
  return { ab: st, zulaessig, fruehester, konflikte, personen, begrenzt: v.begrenzt === true,
    passt: st >= fruehester && konflikte.length === 0 && personen === 0 && v.begrenzt !== true };
}

/** W71 P6 (1): Warnungen für /einrichten — Planwirkung an, aber kein Betrieb freigegeben bzw. ungültige Einträge. */
export function wirkungsfreigabeWarnungen() {
  if (!schichtmodellWirkungWirksam()) return [];
  const l = schichtmodellWirkungBetriebe();
  const aus = [];
  if (l.eintraege.size === 0)
    aus.push("CENTRIC_SCHICHTMODELL_WIRKUNG ist gesetzt, gibt aber keinen Betrieb frei (CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE leer "
      + "oder ohne gültigen Eintrag): die Planwirkung wirkt in keinem Betrieb.");
  if (l.ungueltig > 0)
    aus.push(`${l.ungueltig} ${l.ungueltig === 1 ? "Eintrag" : "Einträge"} in CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE ungültig `
      + "(Form <raum>/<betrieb>=JJJJ-MM-01, frühestens 2027-01-01, keine widersprüchliche Doppelnennung): diese Betriebe bleiben gesperrt.");
  return aus;
}

/**
 * Für /einrichten: der Wirkungsbeginn je Betrieb, nur Kennung, Name und Datum. „offen“ = noch nicht beobachtet; die
 * Vorschau ist der Wert, den der Server bei einer Beobachtung heute festschriebe (nur mit Wirkung).
 * P6 (1)/(2): je Betrieb die Freigabe (Stichtag oder null); Vorschau und Vorprüfung nur für freigegebene, offene Betriebe.
 * @param {any} bestand @param {{ wirksam?: boolean, stichtag?: string | null, heute?: string, raum?: string,
 *   freigabe?: (raum: any, id: any) => string | null }} [opt]
 */
export function wirkungsbeginnUebersicht(bestand, { wirksam = schichtmodellWirkungWirksam(), stichtag = schichtmodellWirkungAb(), heute: tag = heute(),
  raum = undefined, freigabe = schichtmodellWirkungBetriebStichtag } = {}) {
  const an = wirksam === true && stichtagGueltig(stichtag);
  return (objekt(bestand) && Array.isArray(bestand.mandanten) ? bestand.mandanten : []).filter(objekt).map((/** @type {any} */ m) => {
    const kopf = { id: m.id ?? null, name: typeof m.name === "string" ? m.name : null };
    const f = freigabeTag(freigabe, raum, m.id);
    if (hatFeld(m)) return stichtagGueltig(m[WIRKUNG_AB_FELD])
      ? { ...kopf, stand: "festgeschrieben", wirkungsbeginn: m[WIRKUNG_AB_FELD], freigabe: f, nachweis: nachweisVon(m) ?? null }
      : { ...kopf, stand: "ungueltig", wirkungsbeginn: null, freigabe: f };
    if (f === null) return { ...kopf, stand: "offen", wirkungsbeginn: null, freigabe: f };
    const st = an && /** @type {string} */ (stichtag) > f ? /** @type {string} */ (stichtag) : f;
    return { ...kopf, stand: "offen", wirkungsbeginn: null, freigabe: f,
      ...(an ? { vorschau: wirkungsbeginnBetrieb(m, st, tag) } : {}), vorpruefung: wirkungsVorpruefungBetrieb(m, { ab: st, heute: tag }) };
  });
}
