/* ==========================================================================
   INTELLIGENCE F7B — REINER SCHWÄRZUNGS-GEOMETRIE-VALIDATOR (WP-I27, dunkel)

   Reines Modul ohne DOM, ohne Canvas, ohne Node-Dateisystem und ohne externe
   Abhängigkeiten. Validiert normalisierte Schwärzungsboxen im Einheitsquadrat
   [0, 1] × [0, 1] nach dem einheitlichen deutschen Schema:

     { x, y, breite, hoehe }

   - `x`, `y`: linke obere Ecke in [0, 1] (endliche Zahl; -0 wird zu 0).
   - `breite`, `hoehe`: positive Ausdehnung in (0, 1].
   - Strikt im Rahmen: `x + breite <= 1` und `y + hoehe <= 1` (ohne Toleranz).
   - Mindestfläche je Box: `breite * hoehe >= minFlaeche` (Vorgabe: 0,0001).
   - Anzahl: `minBoxen <= boxen.length <= maxBoxen` (Vorgabe: 0 bis 100).
   - Schutz gegen Prototyp-, Zusatzfeld-, Symbol-, Getter- und Sparse-Arrays:
     Erlaubt sind ausschließlich schlichte Objekte (Object.prototype oder null)
     mit genau den vier eigenen Datenfeldern x, y, breite, hoehe.
   - Flächenberechnung: deterministisch und reihenfolgeunabhängig via
     Sweep-Line-Union (`gesamtFlaeche` in [0, 1] ohne Doppelzählung), dazu
     `summeFlaeche` (Rohsumme), `ueberlappungsFlaeche` (Rohsumme − Union) und
     `hatUeberlappung` (true nur bei echt positiver Schnittfläche, reine
     Kantenberührung gilt nicht als Überlappung).

   Rückgabevertrag (fail-closed):
   - Erfolg: Object.freeze({ ok: true, boxen, anzahl, gesamtFlaeche,
                             summeFlaeche, ueberlappungsFlaeche, hatUeberlappung })
   - Fehler: Object.freeze({ ok: false, grund, index })
   ========================================================================== */

export const SCHWAERZUNG_GRENZEN = Object.freeze({
  minBoxen: 0,
  maxBoxen: 100,
  minFlaeche: 0.0001,
});

const PFLICHTFELDER = Object.freeze(["x", "y", "breite", "hoehe"]);
const ERLAUBTE_FELDER = new Set(PFLICHTFELDER);
const ERLAUBTE_OPTIONEN = new Set(["minBoxen", "maxBoxen", "minFlaeche"]);

const fehler = (grund, index = null) => Object.freeze({ ok: false, grund, index });

const istSchlichtesObjekt = (wert) => {
  if (!wert || typeof wert !== "object" || Array.isArray(wert)) return false;
  const proto = Object.getPrototypeOf(wert);
  return proto === Object.prototype || proto === null;
};

const normalisiereNull = (n) => (n === 0 ? 0 : n);

function optionenPruefen(optionen) {
  if (optionen === undefined) return SCHWAERZUNG_GRENZEN;
  if (!istSchlichtesObjekt(optionen)) return null;
  const schluessel = Reflect.ownKeys(optionen);
  for (let i = 0; i < schluessel.length; i++) {
    const k = schluessel[i];
    if (typeof k !== "string" || !ERLAUBTE_OPTIONEN.has(k)) return null;
    const desc = Object.getOwnPropertyDescriptor(optionen, k);
    if (!desc || !("value" in desc)) return null;
  }
  const minBoxen = Object.hasOwn(optionen, "minBoxen") ? optionen.minBoxen : SCHWAERZUNG_GRENZEN.minBoxen;
  const maxBoxen = Object.hasOwn(optionen, "maxBoxen") ? optionen.maxBoxen : SCHWAERZUNG_GRENZEN.maxBoxen;
  const minFlaeche = Object.hasOwn(optionen, "minFlaeche") ? optionen.minFlaeche : SCHWAERZUNG_GRENZEN.minFlaeche;
  if (!Number.isInteger(minBoxen) || minBoxen < 0) return null;
  if (!Number.isInteger(maxBoxen) || maxBoxen < minBoxen) return null;
  if (typeof minFlaeche !== "number" || !Number.isFinite(minFlaeche) || minFlaeche < 0 || minFlaeche > 1) return null;
  return { minBoxen, maxBoxen, minFlaeche };
}

function berechneUnionFlaeche(boxen) {
  if (boxen.length === 0) return 0;
  const xWerte = [];
  for (let i = 0; i < boxen.length; i++) {
    xWerte.push(boxen[i].x, boxen[i].x + boxen[i].breite);
  }
  xWerte.sort((a, b) => a - b);

  let flaeche = 0;
  for (let i = 0; i < xWerte.length - 1; i++) {
    const x0 = xWerte[i];
    const x1 = xWerte[i + 1];
    if (x1 <= x0) continue;

    const yIntervalle = [];
    for (let j = 0; j < boxen.length; j++) {
      const b = boxen[j];
      if (b.x <= x0 && b.x + b.breite >= x1) {
        yIntervalle.push([b.y, b.y + b.hoehe]);
      }
    }
    if (yIntervalle.length === 0) continue;
    yIntervalle.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

    let yStart = yIntervalle[0][0];
    let yEnde = yIntervalle[0][1];
    let ySumme = 0;
    for (let k = 1; k < yIntervalle.length; k++) {
      const [s, e] = yIntervalle[k];
      if (s <= yEnde) {
        if (e > yEnde) yEnde = e;
      } else {
        ySumme += yEnde - yStart;
        yStart = s;
        yEnde = e;
      }
    }
    ySumme += yEnde - yStart;
    flaeche += (x1 - x0) * ySumme;
  }

  return Math.min(1, Math.max(0, flaeche));
}

function hatEchteUeberlappung(boxen) {
  for (let i = 0; i < boxen.length; i++) {
    const a = boxen[i];
    const ax2 = a.x + a.breite;
    const ay2 = a.y + a.hoehe;
    for (let j = i + 1; j < boxen.length; j++) {
      const b = boxen[j];
      const dx = Math.min(ax2, b.x + b.breite) - Math.max(a.x, b.x);
      const dy = Math.min(ay2, b.y + b.hoehe) - Math.max(a.y, b.y);
      if (dx > 0 && dy > 0) return true;
    }
  }
  return false;
}

/**
 * Validiert eine Liste normalisierter Schwärzungsboxen (fail-closed) und
 * berechnet exakte Union-Fläche sowie Überlappungskennzahlen.
 * @param {unknown} eingabe
 * @param {{ minBoxen?: number, maxBoxen?: number, minFlaeche?: number }} [optionen]
 */
export function schwaerzungsBoxenPruefen(eingabe, optionen) {
  const grenzen = optionenPruefen(optionen);
  if (!grenzen) return fehler("SCHWAERZUNG_OPTIONEN_UNGUELTIG");
  if (!Array.isArray(eingabe)) return fehler("SCHWAERZUNG_EINGABE_UNGUELTIG");
  if (eingabe.length < grenzen.minBoxen || eingabe.length > grenzen.maxBoxen) {
    return fehler("SCHWAERZUNG_ANZAHL_UNGUELTIG");
  }

  const boxen = [];
  let summeFlaeche = 0;

  for (let i = 0; i < eingabe.length; i++) {
    if (!Object.hasOwn(eingabe, i)) return fehler("SCHWAERZUNG_BOX_UNGUELTIG", i);
    const roh = eingabe[i];
    if (!roh || typeof roh !== "object" || Array.isArray(roh)) return fehler("SCHWAERZUNG_BOX_UNGUELTIG", i);
    const proto = Object.getPrototypeOf(roh);
    if (proto !== Object.prototype && proto !== null) return fehler("SCHWAERZUNG_PROTOTYP_UNGUELTIG", i);

    const alleSchluessel = Reflect.ownKeys(roh);
    for (let k = 0; k < alleSchluessel.length; k++) {
      const name = alleSchluessel[k];
      if (typeof name !== "string" || !ERLAUBTE_FELDER.has(name)) {
        return fehler("SCHWAERZUNG_FELD_UNERLAUBT", i);
      }
    }

    const werte = {};
    for (let p = 0; p < PFLICHTFELDER.length; p++) {
      const feld = PFLICHTFELDER[p];
      const desc = Object.getOwnPropertyDescriptor(roh, feld);
      if (!desc || !("value" in desc)) return fehler("SCHWAERZUNG_BOX_UNGUELTIG", i);
      const v = desc.value;
      if (typeof v !== "number" || !Number.isFinite(v)) return fehler("SCHWAERZUNG_ZAHL_UNGUELTIG", i);
      werte[feld] = normalisiereNull(v);
    }

    const { x, y, breite, hoehe } = werte;
    if (x < 0 || x > 1 || y < 0 || y > 1 || breite <= 0 || breite > 1 || hoehe <= 0 || hoehe > 1) {
      return fehler("SCHWAERZUNG_BEREICH_UNGUELTIG", i);
    }
    if (x + breite > 1 || y + hoehe > 1) {
      return fehler("SCHWAERZUNG_BEREICH_UNGUELTIG", i);
    }
    const flaeche = breite * hoehe;
    if (flaeche < grenzen.minFlaeche) {
      return fehler("SCHWAERZUNG_FLAECHE_ZU_KLEIN", i);
    }

    summeFlaeche += flaeche;
    boxen.push(Object.freeze({ x, y, breite, hoehe }));
  }

  const gesamtFlaeche = berechneUnionFlaeche(boxen);
  const ueberlappungsFlaeche = Math.max(0, summeFlaeche - gesamtFlaeche);
  return Object.freeze({
    ok: true,
    boxen: Object.freeze(boxen),
    anzahl: boxen.length,
    gesamtFlaeche,
    summeFlaeche,
    ueberlappungsFlaeche,
    hatUeberlappung: hatEchteUeberlappung(boxen),
  });
}
