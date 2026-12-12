/* ==========================================================================
   § 5 Abs. 2 ArbZG — VERKÜRZTE RUHEZEIT NUR MIT ERFÜLLTEN VORAUSSETZUNGEN
   (Betreiberentscheidung 12.12.2026, Abschnitt 3)

   Wortlaut: „Die Dauer der Ruhezeit des Absatzes 1 kann in Krankenhäusern und anderen Einrichtungen zur Behandlung,
   Pflege und Betreuung von Personen, in Gaststätten und anderen Einrichtungen zur Bewirtung und Beherbergung, in
   Verkehrsbetrieben, beim Rundfunk sowie in der Landwirtschaft und in der Tierhaltung um bis zu eine Stunde verkürzt
   werden, wenn jede Verkürzung der Ruhezeit innerhalb eines Kalendermonats oder innerhalb von vier Wochen durch
   Verlängerung einer anderen Ruhezeit auf mindestens zwölf Stunden ausgeglichen wird.“

   Daraus, und nichts darüber hinaus:
   - Bereiche: genau die sechs des Gesetzes (ABS2_BEREICHE). Keine pauschale Zehn-Stunden-Regel für Pflege- oder
     Klinikbetriebe: Die Branche des Betriebs (branchen.mjs) oder ein gebuchtes Modul setzt nichts voraus und schaltet
     nichts frei.
   - Verkürzung höchstens eine Stunde: Ruhe von mindestens 10 h und unter 11 h. Darunter gibt es keine Ausnahme nach
     Absatz 2 (andere Ausnahmen, etwa § 7 ArbZG durch Tarifvertrag, sind hier nicht abgebildet und gelten nicht).
   - Jede Verkürzung braucht ihren eigenen Ausgleich: eine ANDERE Ruhezeit derselben Person von mindestens 12 h, je
     Ausgleich höchstens eine Verkürzung, im selben Kalendermonat oder innerhalb von vier Wochen (Frist, die der Betrieb
     hinterlegt; 28 Tage ab dem Ende der verkürzten Ruhezeit).
   - Hinterlegt wird die Ausnahme am Betrieb (einstellungen.ruhezeitAusnahmeAbs2) mit Bereich, Frist und Nachweis
     (Art der Einrichtung, Grundlage). Schreiben darf nur, wer den Betrieb verwaltet (org.edit) — Wer und Wann setzt der
     Server (ruhezeitAusnahmeZusammen). Eine bloße Bestätigung im Warndialog ist keine Hinterlegung und keine Ausnahme.

   Wirkung (bewusst eng): Die Prüfung ordnet bekannte Unterschreitungen bei der Planfreigabe ein
   (ruhezeit-freigabe.mjs): „Ausnahme nach § 5 Abs. 2 erfüllt“ nur, wenn alle Voraussetzungen erfüllt und der
   Ausgleich im Plan nachgewiesen ist. Die Einteilungssperre (ruhezeitGesetz) hebt sie nicht auf.

   Rein: keine Ablage, keine Uhr außer dem mitgegebenen Zeitpunkt.
   ========================================================================== */
import { between, RUHEZEIT_GESETZ } from "./regelwerk.mjs";

/** Die Bereiche des § 5 Abs. 2 ArbZG, wörtlich. Schlüssel → Bezeichnung. */
export const ABS2_BEREICHE = Object.freeze({
  krankenhaus: "Krankenhäuser und andere Einrichtungen zur Behandlung, Pflege und Betreuung von Personen",
  gaststaette: "Gaststätten und andere Einrichtungen zur Bewirtung und Beherbergung",
  verkehr: "Verkehrsbetriebe",
  rundfunk: "Rundfunk",
  landwirtschaft: "Landwirtschaft",
  tierhaltung: "Tierhaltung",
});
/** Höchstens so viele Stunden darf verkürzt werden. */
export const ABS2_VERKUERZUNG_MAX = 1;
/** Der Ausgleich: eine andere Ruhezeit von mindestens so vielen Stunden. */
export const ABS2_AUSGLEICH_MIN = 12;
/** Ausgleichsfristen des Gesetzes. */
export const ABS2_FRISTEN = Object.freeze({ kalendermonat: "innerhalb eines Kalendermonats", vierWochen: "innerhalb von vier Wochen" });
export const ABS2_NORM = "§ 5 Abs. 2 ArbZG";
export const ABS2_FELD = "ruhezeitAusnahmeAbs2";
const VIER_WOCHEN_TAGE = 28;
export const ABS2_NACHWEIS_MAX = 300;

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * Die hinterlegte Ausnahme des Betriebs, geprüft. Gültig nur mit bekanntem Bereich, gültiger Frist, einem Nachweis
 * (Text) und dem vom Server gesetzten Wer und Wann.
 * @param {any} einstellungen
 * @returns {{ gueltig: true, bereich: string, frist: "kalendermonat"|"vierWochen", nachweis: string } | { gueltig: false, grund: string }}
 */
export function abs2Hinterlegung(einstellungen) {
  const a = istObjekt(einstellungen) ? einstellungen[ABS2_FELD] : undefined;
  if (a === undefined || a === null) return { gueltig: false, grund: "keine Ausnahme nach § 5 Abs. 2 ArbZG hinterlegt" };
  if (!istObjekt(a)) return { gueltig: false, grund: "Hinterlegung ungültig" };
  if (typeof a.bereich !== "string" || !Object.prototype.hasOwnProperty.call(ABS2_BEREICHE, a.bereich))
    return { gueltig: false, grund: "Bereich gehört nicht zu § 5 Abs. 2 ArbZG" };
  if (typeof a.frist !== "string" || !Object.prototype.hasOwnProperty.call(ABS2_FRISTEN, a.frist))
    return { gueltig: false, grund: "Ausgleichsfrist fehlt" };
  if (typeof a.nachweis !== "string" || !a.nachweis.trim()) return { gueltig: false, grund: "Nachweis der Voraussetzungen fehlt" };
  if (typeof a.am !== "string" || !a.am || a.von === undefined || a.von === null)
    return { gueltig: false, grund: "Entscheidung nicht dokumentiert (wer, wann)" };
  return { gueltig: true, bereich: a.bereich, frist: /** @type {any} */ (a.frist), nachweis: a.nachweis.trim() };
}

/** Liegt die Ruhezeit im Bereich einer Verkürzung nach Absatz 2 (mindestens 10 h, unter 11 h)? */
export const istAbs2Verkuerzung = (stunden) => Number.isFinite(stunden)
  && stunden < RUHEZEIT_GESETZ && stunden >= RUHEZEIT_GESETZ - ABS2_VERKUERZUNG_MAX;

/** Liegt `tag` in der Ausgleichsfrist der Verkürzung am Tag `verkuerzt`? */
function inFrist(frist, verkuerzt, tag) {
  if (frist === "kalendermonat") return tag.slice(0, 7) === verkuerzt.slice(0, 7);
  return tag > verkuerzt && between(verkuerzt, tag) <= VIER_WOCHEN_TAGE;
}

/**
 * Ordnet die Ruhezeiten EINER Person: Welche Verkürzung ist nach Absatz 2 ausgeglichen?
 * Jeder Ausgleich (Ruhe ≥ 12 h, eine andere Ruhezeit) deckt höchstens eine Verkürzung; zugeordnet wird nach der
 * frühesten Verkürzung, je mit dem frühesten passenden Ausgleich.
 * @param {{ tag: string, stunden: number }[]} ruhen Ruhezeiten der Person; `tag` = Tag, an dem die Ruhe endet (Dienstbeginn)
 * @param {"kalendermonat"|"vierWochen"} frist
 * @returns {Map<number, string|null>} Index der Verkürzung in `ruhen` → Tag des Ausgleichs (null: keiner)
 */
export function abs2Ausgleiche(ruhen, frist) {
  const aus = new Map();
  const reihe = ruhen.map((r, i) => ({ ...r, i })).sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : a.i - b.i));
  const benutzt = new Set();
  for (const v of reihe) {
    if (!istAbs2Verkuerzung(v.stunden)) continue;
    const a = reihe.find((x) => x.i !== v.i && !benutzt.has(x.i) && x.stunden >= ABS2_AUSGLEICH_MIN && inFrist(frist, v.tag, x.tag));
    if (a) benutzt.add(a.i);
    aus.set(v.i, a ? a.tag : null);
  }
  return aus;
}

/**
 * Darf die Planung diese Unterschreitung als Ausnahme nach Absatz 2 ausweisen? Nur mit gültiger Hinterlegung, im
 * Rahmen der einen Stunde und mit nachgewiesenem Ausgleich.
 * @param {ReturnType<typeof abs2Hinterlegung>} h @param {number} stunden @param {string|null} ausgleichTag
 * @returns {{ erfuellt: boolean, grund: string }}
 */
export function abs2Erfuellt(h, stunden, ausgleichTag) {
  if (!h.gueltig) return { erfuellt: false, grund: /** @type {{ grund: string }} */ (h).grund };
  if (!istAbs2Verkuerzung(stunden)) return { erfuellt: false, grund: "mehr als eine Stunde unter 11 h — keine Verkürzung nach § 5 Abs. 2 ArbZG" };
  if (!ausgleichTag) return { erfuellt: false, grund: `kein Ausgleich durch eine andere Ruhezeit von mindestens ${ABS2_AUSGLEICH_MIN} h ${ABS2_FRISTEN[h.frist]}` };
  return { erfuellt: true, grund: `Ausnahme nach § 5 Abs. 2 ArbZG (${ABS2_BEREICHE[h.bereich]}), ausgeglichen am ${ausgleichTag}` };
}

/* --------------------------------------------------------------------------
   SCHREIBWEG (rechte.mjs): einstellungen.ruhezeitAusnahmeAbs2
   Nur org.edit (Leitung, Kundenrolle). Form: { bereich, frist, nachweis } — Wer (`von`) und Wann (`am`) setzt der
   Server; mitgeschickte Werte dafür zählen nicht. Entfernen (null) nur mit org.edit. Ohne Recht oder ohne das Feld
   bleibt der gespeicherte Stand. Ein ungültiger NEUER Wert wird abgewiesen.
   -------------------------------------------------------------------------- */
/**
 * @param {any} altM @param {any} neuM @param {{ person?: any }} sitzung @param {(r: any, recht: string) => boolean} darf @param {string} rolle
 * @returns {{ mandant?: any, grund?: string }}
 */
export function ruhezeitAusnahmeZusammen(altM, neuM, sitzung, darf, rolle, jetzt = new Date()) {
  if (!istObjekt(neuM) || !istObjekt(neuM.einstellungen)) return { mandant: neuM };
  const altE = altM && istObjekt(altM.einstellungen) ? altM.einstellungen : {};
  const e = { ...neuM.einstellungen };
  const zurueck = () => {
    if (ABS2_FELD in altE) e[ABS2_FELD] = altE[ABS2_FELD]; else delete e[ABS2_FELD];
    return { mandant: { ...neuM, einstellungen: e } };
  };
  if (!Object.prototype.hasOwnProperty.call(e, ABS2_FELD)) return zurueck();
  const g = e[ABS2_FELD];
  const a = altE[ABS2_FELD];
  const kern = (x) => (istObjekt(x) ? JSON.stringify([x.bereich, x.frist, x.nachweis]) : JSON.stringify(x === undefined ? null : x));
  if (kern(g) === kern(a)) return zurueck();                                // unverändert: Wer/Wann bleiben
  if (!darf(rolle, "org.edit")) return zurueck();
  if (g === null) { delete e[ABS2_FELD]; return { mandant: { ...neuM, einstellungen: e } }; }
  if (!istObjekt(g) || !Object.prototype.hasOwnProperty.call(ABS2_BEREICHE, g.bereich) || !Object.prototype.hasOwnProperty.call(ABS2_FRISTEN, g.frist)
    || typeof g.nachweis !== "string" || !g.nachweis.trim() || g.nachweis.length > ABS2_NACHWEIS_MAX)
    return { grund: "Ausnahme nach § 5 Abs. 2 ArbZG: erwartet werden ein Bereich des Gesetzes, die Ausgleichsfrist und ein Nachweis." };
  e[ABS2_FELD] = { bereich: g.bereich, frist: g.frist, nachweis: g.nachweis.trim(), am: jetzt.toISOString(),
    von: sitzung && sitzung.person !== undefined ? sitzung.person : null };
  return { mandant: { ...neuM, einstellungen: e } };
}

