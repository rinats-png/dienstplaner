/* ==========================================================================
   INTELLIGENCE F7B — REINER SCHWÄRZUNGS-GEOMETRIE-VALIDATOR (WP-I27, dunkel)

   Reines Modul ohne DOM, ohne Canvas, ohne Node-Dateisystem und ohne externe
   Abhängigkeiten. Validiert normalisierte Schwärzungsboxen im Einheitsquadrat
   [0, 1] × [0, 1] nach dem einheitlichen deutschen Schema:

     { x, y, breite, hoehe }

   - `x`, `y`: linke obere Ecke in [0, 1] (endliche Zahl; -0 wird zu 0).
   - `breite`, `hoehe`: positive Ausdehnung in (0, 1].
   - Strikt im Rahmen ohne Absorptionslücke: `breite <= 1 - x` und `hoehe <= 1 - y`.
   - Mindestfläche je Box: `breite * hoehe >= minFlaeche` (Vorgabe: 0,0001;
     `minFlaeche` muss strikt positiv in (0, 1] sein).
   - Anzahl: `minBoxen <= boxen.length <= maxBoxen` (Vorgabe: 0 bis 100,
     harter Deckel: 1000).
   - Schutz gegen Prototyp-, Zusatzfeld-, Symbol-, Getter-, Proxy- und
     Sparse-Array-Angriffe: Längen- und Elementzugriffe erfolgen einmalig über
     `Object.getOwnPropertyDescriptor`; erlaubte Boxen sind ausschließlich
     schlichte Objekte (Object.prototype oder null) mit genau den vier eigenen
     Datenfeldern x, y, breite, hoehe.
   - Flächenberechnung: deterministisch und reihenfolgeunabhängig via
     Sweep-Line-Union (`gesamtFlaeche` in [0, 1] ohne Doppelzählung), dazu
     `summeFlaeche` (Rohsumme), `ueberlappungsFlaeche` (Rohsumme − Union,
     < EPS auf 0 gerundet) und `hatUeberlappung` (true nur bei Schnittmaßen
     `dx > EPS && dy > EPS` mit `EPS = 1e-9`, damit Gleitkomma-Rauschen bei
     angrenzenden Boxen wie `0.1 + 0.2` nicht als Überlappung zählt).

   Rückgabevertrag (fail-closed):
   - Erfolg: Object.freeze({ ok: true, boxen, anzahl, gesamtFlaeche,
                             summeFlaeche, ueberlappungsFlaeche, hatUeberlappung })
   - Fehler: Object.freeze({ ok: false, grund, index })
   ========================================================================== */

export const SCHWAERZUNG_GRENZEN = Object.freeze({
  minBoxen: 0,
  maxBoxen: 100,
  maxBoxenHart: 1000,
  minFlaeche: 0.0001,
});

const EPS = 1e-9;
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
  const werte = {};
  for (let i = 0; i < schluessel.length; i++) {
    const k = schluessel[i];
    if (typeof k !== "string" || !ERLAUBTE_OPTIONEN.has(k)) return null;
    const desc = Object.getOwnPropertyDescriptor(optionen, k);
    if (!desc || !("value" in desc)) return null;
    werte[k] = desc.value;
  }
  const minBoxen = Object.hasOwn(werte, "minBoxen") ? werte.minBoxen : SCHWAERZUNG_GRENZEN.minBoxen;
  const maxBoxen = Object.hasOwn(werte, "maxBoxen") ? werte.maxBoxen : SCHWAERZUNG_GRENZEN.maxBoxen;
  const minFlaeche = Object.hasOwn(werte, "minFlaeche") ? werte.minFlaeche : SCHWAERZUNG_GRENZEN.minFlaeche;
  if (!Number.isInteger(minBoxen) || minBoxen < 0) return null;
  if (!Number.isInteger(maxBoxen) || maxBoxen < minBoxen || maxBoxen > SCHWAERZUNG_GRENZEN.maxBoxenHart) return null;
  if (typeof minFlaeche !== "number" || !Number.isFinite(minFlaeche) || minFlaeche <= 0 || minFlaeche > 1) return null;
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
      if (dx > EPS && dy > EPS) return true;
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
  try {
    const grenzen = optionenPruefen(optionen);
    if (!grenzen) return fehler("SCHWAERZUNG_OPTIONEN_UNGUELTIG");
    if (!Array.isArray(eingabe)) return fehler("SCHWAERZUNG_EINGABE_UNGUELTIG");
    const n = eingabe.length;
    if (!Number.isInteger(n) || n < grenzen.minBoxen || n > grenzen.maxBoxen) {
      return fehler("SCHWAERZUNG_ANZAHL_UNGUELTIG");
    }

    const boxen = [];
    let summeFlaeche = 0;

    for (let i = 0; i < n; i++) {
      const elemDesc = Object.getOwnPropertyDescriptor(eingabe, i);
      if (!elemDesc || !("value" in elemDesc)) return fehler("SCHWAERZUNG_BOX_UNGUELTIG", i);
      const roh = elemDesc.value;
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
      if (breite > 1 - x || hoehe > 1 - y) {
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
    const rohUeberlappung = summeFlaeche - gesamtFlaeche;
    const ueberlappungsFlaeche = rohUeberlappung < EPS ? 0 : rohUeberlappung;
    return Object.freeze({
      ok: true,
      boxen: Object.freeze(boxen),
      anzahl: boxen.length,
      gesamtFlaeche,
      summeFlaeche,
      ueberlappungsFlaeche,
      hatUeberlappung: hatEchteUeberlappung(boxen),
    });
  } catch {
    return fehler("SCHWAERZUNG_EINGABE_UNGUELTIG");
  }
}

const MAX_SCHWAERZ_TEXT_ZEICHEN = 512 * 1024;
const EMAIL_MUSTER = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const IBAN_MUSTER = /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,3})?\b/g;
const TEL_INTL_MUSTER = /\+\d{1,3}[\s/-]?\d{2,5}[\s/-]?\d{3,10}(?:[\s/-]?\d{1,6})?\b/g;
const TEL_NAT_MUSTER = /\b0\d{2,4}[\s/-]\d{4,10}\b/g;
const PNR_LABEL_MUSTER = /\b(personal(?:nr\.?|nummer)|pnr\.?)\s*[:#]?\s*([A-Za-z0-9-]{3,20})\b/gi;

const regexEscapen = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function bauePersonenRegeln(personen, optionen) {
  const einzelNachname = optionen.einzelNachname !== false;
  const eintraege = [];
  const pnrListe = new Set();
  const gesehen = new Set();

  if (Array.isArray(personen)) {
    for (let i = 0; i < personen.length; i += 1) {
      const p = personen[i];
      if (!p || typeof p !== "object") continue;
      const pid = typeof p.id === "string" || typeof p.id === "number" ? String(p.id) : `idx-${i}`;
      const vor = typeof p.vorname === "string" ? p.vorname.trim() : "";
      const nach = typeof p.nachname === "string" ? p.nachname.trim() : "";
      const pnr = typeof p.personalnummer === "string" || typeof p.personalnummer === "number"
        ? String(p.personalnummer).trim()
        : "";
      if (pnr.length >= 3) pnrListe.add(pnr);

      const merke = (such, schluessel) => {
        if (!such || such.length < 3) return;
        const norm = such.toLowerCase();
        if (gesehen.has(norm)) return;
        gesehen.add(norm);
        eintraege.push({ such, schluessel });
      };
      if (vor && nach) {
        merke(`${vor} ${nach}`, pid);
        merke(`${nach}, ${vor}`, pid);
        merke(`${nach} ${vor}`, pid);
      }
      if (einzelNachname && nach.length >= 4) {
        merke(nach, pid);
      }
    }
  }
  if (Array.isArray(optionen.klarnamen)) {
    for (let i = 0; i < optionen.klarnamen.length; i += 1) {
      const roh = typeof optionen.klarnamen[i] === "string" ? optionen.klarnamen[i].trim() : "";
      if (roh.length < 3) continue;
      const norm = roh.toLowerCase();
      if (gesehen.has(norm)) continue;
      gesehen.add(norm);
      eintraege.push({ such: roh, schluessel: `klar:${norm}` });
    }
  }

  eintraege.sort((a, b) => b.such.length - a.such.length);
  const musterListe = eintraege.map((e) => ({
    schluessel: e.schluessel,
    re: new RegExp(`(?<![\\p{L}\\p{N}])${regexEscapen(e.such)}(?![\\p{L}\\p{N}])`, "giu"),
  }));
  const pnrMuster = [...pnrListe]
    .sort((a, b) => b.length - a.length)
    .map((nr) => ({
      nr,
      re: new RegExp(`(?<![\\p{L}\\p{N}])${regexEscapen(nr)}(?![\\p{L}\\p{N}])`, "g"),
    }));
  return { musterListe, pnrMuster };
}

function schwaerzeEinenText(roh, regeln, zust, kategorien) {
  let text = typeof roh === "string" ? roh : String(roh ?? "");
  let gekuerzt = false;
  if (text.length > MAX_SCHWAERZ_TEXT_ZEICHEN) {
    text = text.slice(0, MAX_SCHWAERZ_TEXT_ZEICHEN);
    gekuerzt = true;
  }
  const personPlatzhalter = (schluessel) => {
    let m = zust.personenMap.get(schluessel);
    if (!m) {
      zust.personZaehler += 1;
      m = `[PERSON-${zust.personZaehler}]`;
      zust.personenMap.set(schluessel, m);
    }
    return m;
  };
  const pnrPlatzhalter = (nr) => {
    let m = zust.pnrMap.get(nr);
    if (!m) {
      zust.pnrZaehler += 1;
      m = `[PNR-${zust.pnrZaehler}]`;
      zust.pnrMap.set(nr, m);
    }
    return m;
  };

  for (let i = 0; i < regeln.musterListe.length; i += 1) {
    const r = regeln.musterListe[i];
    r.re.lastIndex = 0;
    text = text.replace(r.re, () => {
      kategorien.klarnamen += 1;
      return personPlatzhalter(r.schluessel);
    });
  }
  for (let i = 0; i < regeln.pnrMuster.length; i += 1) {
    const r = regeln.pnrMuster[i];
    r.re.lastIndex = 0;
    text = text.replace(r.re, () => {
      kategorien.personalnummer += 1;
      return pnrPlatzhalter(r.nr);
    });
  }
  PNR_LABEL_MUSTER.lastIndex = 0;
  text = text.replace(PNR_LABEL_MUSTER, (_, label, wert) => {
    kategorien.personalnummer += 1;
    return `${label}: ${pnrPlatzhalter(String(wert))}`;
  });
  EMAIL_MUSTER.lastIndex = 0;
  text = text.replace(EMAIL_MUSTER, () => {
    kategorien.email += 1;
    return "[EMAIL]";
  });
  IBAN_MUSTER.lastIndex = 0;
  text = text.replace(IBAN_MUSTER, (treffer) => {
    const kompakt = treffer.replace(/\s+/g, "");
    if (kompakt.length < 15 || kompakt.length > 34) return treffer;
    kategorien.iban += 1;
    return "[IBAN]";
  });
  TEL_INTL_MUSTER.lastIndex = 0;
  text = text.replace(TEL_INTL_MUSTER, () => {
    kategorien.telefon += 1;
    return "[TELEFON]";
  });
  TEL_NAT_MUSTER.lastIndex = 0;
  text = text.replace(TEL_NAT_MUSTER, () => {
    kategorien.telefon += 1;
    return "[TELEFON]";
  });
  return { text, gekuerzt };
}

/**
 * Schwärzt bekannte Klarnamen, Personalnummern, E-Mail-Adressen, IBANs und
 * Telefonnummern deterministisch mit stabilen Platzhaltern (`[PERSON-n]`).
 * Reines Modul ohne Importe, ohne Dateisystem, ohne Netz.
 * @param {unknown} eingabe
 * @param {{ personen?: unknown[], klarnamen?: string[], einzelNachname?: boolean }} [optionen]
 */
export function schwaerzeKlarnamenText(eingabe, optionen = {}) {
  const opt = istSchlichtesObjekt(optionen) ? optionen : {};
  const kategorien = { klarnamen: 0, personalnummer: 0, email: 0, iban: 0, telefon: 0 };
  if (typeof eingabe !== "string") {
    return Object.freeze({
      ok: false,
      text: "",
      ersatzAnzahl: 0,
      kategorien: Object.freeze(kategorien),
      angewandt: false,
      gekuerzt: false,
    });
  }
  const regeln = bauePersonenRegeln(opt.personen, opt);
  const zust = { personenMap: new Map(), personZaehler: 0, pnrMap: new Map(), pnrZaehler: 0 };
  const erg = schwaerzeEinenText(eingabe, regeln, zust, kategorien);
  const ersatzAnzahl = kategorien.klarnamen + kategorien.personalnummer + kategorien.email + kategorien.iban + kategorien.telefon;
  return Object.freeze({
    ok: true,
    text: erg.text,
    ersatzAnzahl,
    kategorien: Object.freeze(kategorien),
    angewandt: ersatzAnzahl > 0,
    gekuerzt: erg.gekuerzt,
  });
}

/**
 * Schwärzt eine Liste von Textzeilen mit gemeinsamem Pseudonym-Zähler, sodass
 * dieselbe Person über alle Vorschauzeilen konsistent als `[PERSON-n]` erscheint.
 * @param {unknown[]} texte
 * @param {{ personen?: unknown[], klarnamen?: string[], einzelNachname?: boolean }} [optionen]
 */
export function schwaerzeKlarnamenListe(texte, optionen = {}) {
  const opt = istSchlichtesObjekt(optionen) ? optionen : {};
  const kategorien = { klarnamen: 0, personalnummer: 0, email: 0, iban: 0, telefon: 0 };
  if (!Array.isArray(texte)) {
    return Object.freeze({
      ok: false,
      texte: Object.freeze([]),
      ersatzAnzahl: 0,
      kategorien: Object.freeze(kategorien),
      angewandt: false,
      gekuerzt: false,
    });
  }
  const regeln = bauePersonenRegeln(opt.personen, opt);
  const zust = { personenMap: new Map(), personZaehler: 0, pnrMap: new Map(), pnrZaehler: 0 };
  let gekuerzt = false;
  const ausgabe = texte.map((t) => {
    const erg = schwaerzeEinenText(typeof t === "string" ? t : "", regeln, zust, kategorien);
    if (erg.gekuerzt) gekuerzt = true;
    return erg.text;
  });
  const ersatzAnzahl = kategorien.klarnamen + kategorien.personalnummer + kategorien.email + kategorien.iban + kategorien.telefon;
  return Object.freeze({
    ok: true,
    texte: Object.freeze(ausgabe),
    ersatzAnzahl,
    kategorien: Object.freeze(kategorien),
    angewandt: ersatzAnzahl > 0,
    gekuerzt,
  });
}
