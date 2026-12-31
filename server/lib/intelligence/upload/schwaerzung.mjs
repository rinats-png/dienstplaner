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
const EMAIL_MUSTER = /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]{1,64}@[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63}){1,8}(?![\p{L}\p{N}-])/gu;
const IBAN_MUSTER = /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,3})?\b/g;
const TEL_INTL_MUSTER = /\+\d{1,3}[\s/-]?\d{2,5}[\s/-]?\d{3,10}(?:[\s/-]?\d{1,6})?\b/g;
const TEL_NAT_MUSTER = /\b0\d{2,4}[\s/-]\d{4,10}\b/g;
const PNR_LABEL_MUSTER = /\b(personal(?:nr\.?|nummer)|pnr\.?)\s*[:#]?\s*([A-Za-z0-9-]{3,20})\b/gi;

const regexEscapen = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const normalisiereSchwaerzText = (s) => String(s ?? "")
  .replace(/\p{Cf}+/gu, "")
  .normalize("NFKC")
  .replace(/[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g, " ")
  .replace(/[\u2010-\u2015\u2212]/g, "-");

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
      const vor = typeof p.vorname === "string" ? normalisiereSchwaerzText(p.vorname).trim() : "";
      const nach = typeof p.nachname === "string" ? normalisiereSchwaerzText(p.nachname).trim() : "";
      const pnr = typeof p.personalnummer === "string" || typeof p.personalnummer === "number"
        ? normalisiereSchwaerzText(p.personalnummer).trim()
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
      const roh = typeof optionen.klarnamen[i] === "string" ? normalisiereSchwaerzText(optionen.klarnamen[i]).trim() : "";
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
  text = normalisiereSchwaerzText(text);
  if (text.length > MAX_SCHWAERZ_TEXT_ZEICHEN) {
    text = text.slice(0, MAX_SCHWAERZ_TEXT_ZEICHEN);
    gekuerzt = true;
  }

  /* Literale \uE000 einmalig linear maskieren (O(N)); IDs als PUA-Ziffern \uE010-\uE019
     kodieren, damit weder pnrMuster (ASCII-Ziffern) noch Namen-Regeln kollidieren. */
  text = text.replace(/\uE000/g, "\uE000\uE000");
  const geschuetzt = [];
  const schuetze = (wert) => {
    const id = geschuetzt.length;
    geschuetzt.push(wert);
    const puaId = String(id).replace(/\d/g, (d) => String.fromCharCode(0xe010 + Number(d)));
    return `\uE000${puaId}\uE001`;
  };
  const wiederherstellen = (s) => s.replace(
    /\uE000(?:\uE000|([\uE010-\uE019]+)\uE001)/g,
    (_, puaId) => {
      if (puaId === undefined) return "\uE000";
      let idx = 0;
      for (let i = 0; i < puaId.length; i += 1) {
        idx = idx * 10 + (puaId.charCodeAt(i) - 0xe010);
      }
      return geschuetzt[idx] ?? "";
    },
  );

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

  /* Bereits gesetzte Platzhalter aus textSchwaerzen() schützen, damit Nachnamen wie
     "Email", "Iban" oder "Telefon" keine bestehenden Platzhalter beschädigen. */
  SCHUTZ_PLATZHALTER_MUSTER.lastIndex = 0;
  text = text.replace(SCHUTZ_PLATZHALTER_MUSTER, (m) => schuetze(m));

  /* Strukturierte Kennungen (E-Mail inkl. verschleiert, IBAN, gelabelte PNR, Telefon)
     VOR Namen/unlabelter PNR ersetzen und sofort maskieren, damit Nachnamen/PNR-Ziffern
     weder Adressen noch IBANs oder neue Platzhalter beschädigen. */
  EMAIL_MUSTER.lastIndex = 0;
  text = text.replace(EMAIL_MUSTER, (m) => {
    const at = m.indexOf("@");
    const domain = at >= 0 ? m.slice(at + 1) : "";
    const labels = domain.split(".");
    if (labels.length < 2 || !TLD_MUSTER.test(labels[labels.length - 1]) || labels.some((l) => !l.length)) {
      return m;
    }
    kategorien.email += 1;
    return schuetze("[EMAIL]");
  });
  EMAIL_VERSCHLEIERT.lastIndex = 0;
  text = text.replace(EMAIL_VERSCHLEIERT, () => {
    kategorien.email += 1;
    return schuetze("[EMAIL]");
  });
  EMAIL_WORTE.lastIndex = 0;
  text = text.replace(EMAIL_WORTE, () => {
    kategorien.email += 1;
    return schuetze("[EMAIL]");
  });
  IBAN_MUSTER.lastIndex = 0;
  text = text.replace(IBAN_MUSTER, (treffer) => {
    const kompakt = treffer.replace(/\s+/g, "");
    if (kompakt.length < 15 || kompakt.length > 34) return treffer;
    kategorien.iban += 1;
    return schuetze("[IBAN]");
  });
  PNR_LABEL_MUSTER.lastIndex = 0;
  text = text.replace(PNR_LABEL_MUSTER, (_, label, wert) => {
    kategorien.personalnummer += 1;
    return schuetze(`${label}: ${pnrPlatzhalter(String(wert))}`);
  });
  TEL_INTL_MUSTER.lastIndex = 0;
  text = text.replace(TEL_INTL_MUSTER, () => {
    kategorien.telefon += 1;
    return schuetze("[TELEFON]");
  });
  TEL_NAT_MUSTER.lastIndex = 0;
  text = text.replace(TEL_NAT_MUSTER, () => {
    kategorien.telefon += 1;
    return schuetze("[TELEFON]");
  });
  for (let i = 0; i < regeln.musterListe.length; i += 1) {
    const r = regeln.musterListe[i];
    r.re.lastIndex = 0;
    text = text.replace(r.re, () => {
      kategorien.klarnamen += 1;
      return schuetze(personPlatzhalter(r.schluessel));
    });
  }
  for (let i = 0; i < regeln.pnrMuster.length; i += 1) {
    const r = regeln.pnrMuster[i];
    r.re.lastIndex = 0;
    text = text.replace(r.re, () => {
      kategorien.personalnummer += 1;
      return schuetze(pnrPlatzhalter(r.nr));
    });
  }
  return { text: wiederherstellen(text), gekuerzt };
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

/* ==========================================================================
   DETERMINISTISCHE TEXT-SCHWÄRZUNG (P27-W07 / ID 58)

   Reine, lineare (backtracking-freie) und ausfallsichere Schwärzung sensibler
   Kennungen in extrahiertem Dokumenttext:
     - IBAN (kompakt, gruppiert, Bindestrich, unregelmäßig; DE & EU/EWR/CH)
     - Deutsche Sozialversicherungsnummer (SVNR)
     - Steuer-ID (11 Ziffern, kompakt & gruppiert, mit/ohne Etikett)
     - Geburtsdatum (dd.mm.yyyy, yyyy-mm-dd, d.m.yyyy; mit Etikett jedes Jahr,
       ohne Etikett bis `dobMaxJahr`, Vorgabe 2012; optional `dobAlleDaten`)
     - E-Mail-Adressen (Standard, mailto:, verschleiert)
     - Telefonnummern (+49, 0049, 0xxx mit Leerzeichen/Schrägstrich/Strich)
     - Personalnummer (Etiketten und Kurzpräfixe)

   Schutz gegen Umgehungen:
     - Entfernt unsichtbare Formatzeichen (`\p{Cf}`) und normalisiert via NFKC
       sowie typografische Leer-/Bindestriche vor allen Erkennungsläufen.
     - Fail-closed bei Nicht-Strings, NUL-Bytes, unpaarigen UTF-16-Surrogaten,
       Überschreitung von `maxZeichen` und ungültigen Optionen (`text: ""`).
   ========================================================================== */

export const SCHWAERZUNG_TEXT_GRENZEN = Object.freeze({
  maxZeichen: 200_000,
  maxZeichenHart: 1_000_000,
  dobMaxJahrVorgabe: 2012,
  dobMinJahr: 1900,
  dobMaxJahrGrenze: 2100,
});

export const SCHWAERZUNG_PLATZHALTER = Object.freeze({
  iban: "[IBAN_ENTFERNT]",
  svnr: "[SVNR_ENTFERNT]",
  steuerId: "[STEUER_ID_ENTFERNT]",
  geburtsdatum: "[GEBURTSDATUM_ENTFERNT]",
  email: "[EMAIL_ENTFERNT]",
  telefon: "[TELEFON_ENTFERNT]",
  personalnummer: "[PERSONALNUMMER_ENTFERNT]",
});

const ERLAUBTE_TEXT_OPTIONEN = new Set(["maxZeichen", "dobAlleDaten", "dobMaxJahr"]);

const IBAN_LAENGE = new Map(Object.entries({
  AD: 24, AT: 20, BE: 16, BG: 22, CH: 21, CY: 28, CZ: 24, DE: 22, DK: 18,
  EE: 20, ES: 24, FI: 18, FR: 27, GB: 22, GI: 23, GR: 27, HR: 21, HU: 28,
  IE: 22, IS: 26, IT: 27, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MT: 31,
  NL: 18, NO: 15, PL: 28, PT: 25, RO: 24, SE: 24, SI: 19, SK: 24, SM: 27,
  VA: 22,
}));

const IBAN_START = /(?<![A-Za-z0-9])(AD|AT|BE|BG|CH|CY|CZ|DE|DK|EE|ES|FI|FR|GB|GI|GR|HR|HU|IE|IS|IT|LI|LT|LU|LV|MC|MT|NL|NO|PL|PT|RO|SE|SI|SK|SM|VA)[ -]?\d{2}/gi;
const EMAIL_STANDARD = /(?<![\p{L}\p{N}._%+-])(?:mailto:\s*)?[\p{L}\p{N}._%+-]{1,64}@[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63}){1,8}(?![\p{L}\p{N}-])/giu;
const EMAIL_VERSCHLEIERT = /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]{1,64}[ \t]{0,3}[([{][ \t]{0,2}(?:at|ät)[ \t]{0,2}[)\]}][ \t]{0,3}[\p{L}\p{N}-]{1,60}(?:[ \t]{0,3}[([{][ \t]{0,2}(?:punkt|dot)[ \t]{0,2}[)\]}][ \t]{0,3}|[ \t]{1,3}(?:punkt|dot)[ \t]{1,3}|\.)[\p{L}]{2,24}(?![\p{L}\p{N}-])/giu;
const EMAIL_WORTE = /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]{1,64}[ \t]+at[ \t]+[\p{L}\p{N}-]{1,60}[ \t]+(?:punkt|dot)[ \t]+[\p{L}]{2,24}(?![\p{L}\p{N}-])/giu;
const TLD_MUSTER = /^[\p{L}]{2,24}$/u;
const SCHUTZ_PLATZHALTER_MUSTER = /\[(?:IBAN_ENTFERNT|SVNR_ENTFERNT|STEUER_ID_ENTFERNT|GEBURTSDATUM_ENTFERNT|EMAIL_ENTFERNT|TELEFON_ENTFERNT|PERSONALNUMMER_ENTFERNT|ENTFERNT)\]/g;
const SVNR_MUSTER = /(?<![A-Za-z0-9])\d{2}[ /-]?[0-9]{2}[ -]?[0-9]{2}[ -]?[0-9]{2}[ /-]?[A-Za-z][ /-]?[0-9]{2}[ -]?[0-9](?![A-Za-z0-9])/g;
const STEUER_ETIKETT_MUSTER = /(?<![A-Za-zÄÖÜäöüß])((?:steuer-?(?:id|idnr\.?|identifikationsnummer)|st\.?-?idnr\.?|idnr\.?|tin)(?:\s*[:=#]\s*|\s+))((?:\d[ /-]?){10}\d)(?![A-Za-z0-9])/gi;
const STEUER_OHNE_ETIKETT = /(?<![A-Za-z0-9+])[1-9](?:\d{10}|\d[ -]\d{3}[ -]\d{3}[ -]\d{3}|\d{2}[ -]\d{3}[ -]\d{3}[ -]\d{2})(?![A-Za-z0-9])/g;
const DOB_ETIKETT_MUSTER = /(?<![A-Za-zÄÖÜäöüß])((?:geburtsdatum|geburtstag|geb\.?-?datum|geboren(?:\s+am)?|geb\.?|date\s+of\s+birth|d\.o\.b\.?|dob)(?:\s*[:=#]\s*|\s+))(\d{4}-\d{2}-\d{2}|\d{1,2}[./]\d{1,2}[./](?:\d{4}|\d{2}))(?![A-Za-z0-9])/gi;
const DOB_OHNE_ETIKETT = /(?<!\d)(\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{1,2}\.\d{4})(?!\d)/g;
const PNR_ETIKETT_MUSTER = /(?<![A-Za-zÄÖÜäöüß])((?:personalnummer|personal-?nr\.?|pers\.?-?nr\.?|pers\.?\s+nummer|mitarbeiternummer|mitarbeiter-?nr\.?|ma-?nr\.?|p\.?-?nr\.?|pnr\.?|pn)(?:\s*[:=#]\s*|\s+))([A-Za-z0-9](?:[A-Za-z0-9/-]{0,18}[A-Za-z0-9])?)(?![A-Za-z0-9])/gi;
const PNR_PRAEFIX_MUSTER = /(?<![A-Za-z0-9])(?:(?:pnr|pn|ma|pers)[ -]?\d{3,12}|p-\d{4,12})(?![A-Za-z0-9])/gi;
const TELEFON_ETIKETT_MUSTER = /(?<![A-Za-zÄÖÜäöüß])(?:tel(?:efon)?|mobil|handy|fax|rufnummer)\.?(?:\s*[:=#]\s*|\s+)/gi;
const TELEFON_START_MUSTER = /(?<![A-Za-z0-9+])(?:\+|00|\(0[1-9]|0[1-9])/g;
const SCHICHT_HHMM_BEREICH = /^(?:[01]\d|2[0-3])[0-5]\d\s*-\s*(?:[01]\d|2[0-3])[0-5]\d$/;
const ISO_DATUM_REST = /^-\d{2}-\d{2}(?!\d)/;
const DE_DATUM_REST = /^\.\d{1,2}\.\d{2,4}(?!\d)/;
const SLASH_DATUM_REST = /^\/\d{1,2}\/\d{2,4}(?!\d)/;
const ISO_DATUM_EXAKT = /^\d{4}-\d{2}-\d{2}$/;
const NUR_ZIFFERN_18 = /^\d{18}$/;

const leereTreffer = () => Object.freeze({
  iban: 0,
  svnr: 0,
  steuerId: 0,
  geburtsdatum: 0,
  email: 0,
  telefon: 0,
  personalnummer: 0,
});

const textFehler = (grund) => Object.freeze({
  ok: false,
  grund,
  text: "",
  anzahl: 0,
  geaendert: false,
  treffer: leereTreffer(),
});

const istZiffer = (cc) => cc >= 48 && cc <= 57;
const istAsciiBuchstabe = (cc) => (cc >= 65 && cc <= 90) || (cc >= 97 && cc <= 122);
const istAlnum = (cc) => istZiffer(cc) || istAsciiBuchstabe(cc);

function hatUnpaarigesSurrogat(s) {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const n = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
      if (n < 0xdc00 || n > 0xdfff) return true;
      i++;
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function textOptionenPruefen(optionen) {
  if (optionen === undefined) {
    return {
      maxZeichen: SCHWAERZUNG_TEXT_GRENZEN.maxZeichen,
      dobAlleDaten: false,
      dobMaxJahr: SCHWAERZUNG_TEXT_GRENZEN.dobMaxJahrVorgabe,
    };
  }
  if (!istSchlichtesObjekt(optionen)) return null;
  const schluessel = Reflect.ownKeys(optionen);
  const werte = {};
  for (let i = 0; i < schluessel.length; i++) {
    const k = schluessel[i];
    if (typeof k !== "string" || !ERLAUBTE_TEXT_OPTIONEN.has(k)) return null;
    const desc = Object.getOwnPropertyDescriptor(optionen, k);
    if (!desc || !("value" in desc)) return null;
    werte[k] = desc.value;
  }
  const maxZeichen = Object.hasOwn(werte, "maxZeichen") ? werte.maxZeichen : SCHWAERZUNG_TEXT_GRENZEN.maxZeichen;
  const dobAlleDaten = Object.hasOwn(werte, "dobAlleDaten") ? werte.dobAlleDaten : false;
  const dobMaxJahr = Object.hasOwn(werte, "dobMaxJahr") ? werte.dobMaxJahr : SCHWAERZUNG_TEXT_GRENZEN.dobMaxJahrVorgabe;
  if (!Number.isInteger(maxZeichen) || maxZeichen < 1 || maxZeichen > SCHWAERZUNG_TEXT_GRENZEN.maxZeichenHart) return null;
  if (typeof dobAlleDaten !== "boolean") return null;
  if (!Number.isInteger(dobMaxJahr) || dobMaxJahr < SCHWAERZUNG_TEXT_GRENZEN.dobMinJahr || dobMaxJahr > SCHWAERZUNG_TEXT_GRENZEN.dobMaxJahrGrenze) return null;
  return { maxZeichen, dobAlleDaten, dobMaxJahr };
}

function datumAusMuster(roh, zweistelligErlaubt) {
  if (roh.includes("-")) {
    const teile = roh.split("-");
    if (teile.length !== 3) return null;
    const jahr = Number(teile[0]);
    const monat = Number(teile[1]);
    const tag = Number(teile[2]);
    if (jahr < 1900 || jahr > 2099 || monat < 1 || monat > 12 || tag < 1 || tag > 31) return null;
    return { tag, monat, jahr };
  }
  const teile = roh.split(/[./]/);
  if (teile.length !== 3) return null;
  const tag = Number(teile[0]);
  const monat = Number(teile[1]);
  if (monat < 1 || monat > 12 || tag < 1 || tag > 31) return null;
  if (teile[2].length === 2) {
    if (!zweistelligErlaubt) return null;
    return { tag, monat, jahr: null };
  }
  const jahr = Number(teile[2]);
  if (jahr < 1900 || jahr > 2099) return null;
  return { tag, monat, jahr };
}

function ersetzeEmail(text) {
  let anzahl = 0;
  let aus = text.replace(EMAIL_STANDARD, (m) => {
    const at = m.indexOf("@");
    const domain = at >= 0 ? m.slice(at + 1) : "";
    const labels = domain.split(".");
    if (labels.length < 2) return m;
    if (!TLD_MUSTER.test(labels[labels.length - 1])) return m;
    if (labels.some((l) => !l.length)) return m;
    anzahl++;
    return SCHWAERZUNG_PLATZHALTER.email;
  });
  aus = aus.replace(EMAIL_VERSCHLEIERT, () => {
    anzahl++;
    return SCHWAERZUNG_PLATZHALTER.email;
  });
  aus = aus.replace(EMAIL_WORTE, () => {
    anzahl++;
    return SCHWAERZUNG_PLATZHALTER.email;
  });
  return { text: aus, anzahl };
}

function ersetzeIban(text) {
  IBAN_START.lastIndex = 0;
  let anzahl = 0;
  let cursor = 0;
  let aus = "";
  let m;
  while ((m = IBAN_START.exec(text)) !== null) {
    const land = m[1].toUpperCase();
    const soll = IBAN_LAENGE.get(land);
    if (!soll) {
      IBAN_START.lastIndex = m.index + m[0].length;
      continue;
    }
    let kompakt = m[0].replace(/[ -]/g, "");
    let pos = m.index + m[0].length;
    while (kompakt.length < soll && pos < text.length) {
      const ch = text[pos];
      if (istAlnum(text.charCodeAt(pos))) {
        kompakt += ch;
        pos++;
      } else if ((ch === " " || ch === "-") && pos + 1 < text.length && istAlnum(text.charCodeAt(pos + 1))) {
        pos++;
      } else {
        break;
      }
    }
    const endeFrei = pos >= text.length || !istAlnum(text.charCodeAt(pos));
    let gueltig = kompakt.length === soll && endeFrei;
    if (gueltig) {
      if (land === "DE") {
        gueltig = NUR_ZIFFERN_18.test(kompakt.slice(4));
      } else {
        let ziffern = 0;
        for (let i = 0; i < kompakt.length; i++) if (istZiffer(kompakt.charCodeAt(i))) ziffern++;
        gueltig = ziffern >= 8;
      }
    }
    if (gueltig) {
      aus += text.slice(cursor, m.index) + SCHWAERZUNG_PLATZHALTER.iban;
      cursor = pos;
      IBAN_START.lastIndex = pos;
      anzahl++;
    } else {
      IBAN_START.lastIndex = m.index + m[0].length;
    }
  }
  if (anzahl === 0) return { text, anzahl: 0 };
  aus += text.slice(cursor);
  return { text: aus, anzahl };
}

function istZeitOderDatumStart(text, groupStart, groupEnd) {
  if (groupEnd < text.length) {
    const rest = text.slice(groupEnd, groupEnd + 10);
    if (text[groupEnd] === ":" && groupEnd + 1 < text.length && istZiffer(text.charCodeAt(groupEnd + 1))) return true;
    if (ISO_DATUM_REST.test(rest) || DE_DATUM_REST.test(rest) || SLASH_DATUM_REST.test(rest)) return true;
  }
  return groupStart > 0 && text[groupStart] === ":" && istZiffer(text.charCodeAt(groupStart - 1));
}

function leseTelefonAb(text, start, { erlaubtPunkt, minZiffern }) {
  if (start >= text.length) return null;
  let pos = start;
  let international = false;
  let offeneKlammer = 0;

  if (text[pos] === "+") {
    international = true;
    pos++;
    if (pos >= text.length || !istZiffer(text.charCodeAt(pos)) || text[pos] === "0") return null;
  } else if (text[pos] === "(") {
    if (pos + 1 >= text.length || !istZiffer(text.charCodeAt(pos + 1))) return null;
    offeneKlammer = 1;
    pos++;
  } else if (!istZiffer(text.charCodeAt(pos))) {
    return null;
  }

  const maxZiffern = international ? 17 : 15;
  let ziffern = 0;
  let ersterStart = pos;
  while (pos < text.length && istZiffer(text.charCodeAt(pos))) {
    ziffern++;
    pos++;
    if (ziffern > maxZiffern + 4) return null;
  }
  if (ziffern === 0 || istZeitOderDatumStart(text, ersterStart, pos)) return null;
  if (!international && ziffern >= 2 && text[start] === "0" && text[start + 1] === "0") {
    international = true;
  }
  const effektivesMax = international ? 17 : 15;
  if (ziffern > effektivesMax) return null;

  while (pos < text.length) {
    let sepEnde = pos;
    let trenner = 0;
    let tempOffen = offeneKlammer;
    let sepStrichOderSchraeg = 0;
    let sepPunkt = 0;
    while (sepEnde < text.length && sepEnde - pos < 4) {
      const ch = text[sepEnde];
      if (ch === " " || ch === "\t") {
        sepEnde++;
        trenner++;
      } else if (ch === "-" || ch === "/") {
        if (sepStrichOderSchraeg >= 1) break;
        sepStrichOderSchraeg++;
        sepEnde++;
        trenner++;
      } else if (ch === "(") {
        tempOffen++;
        sepEnde++;
        trenner++;
      } else if (ch === ")") {
        if (tempOffen <= 0) break;
        tempOffen--;
        sepEnde++;
        trenner++;
      } else if (ch === "." && erlaubtPunkt) {
        if (sepPunkt >= 1) break;
        sepPunkt++;
        sepEnde++;
        trenner++;
      } else {
        break;
      }
    }
    if (trenner === 0 || sepEnde >= text.length || !istZiffer(text.charCodeAt(sepEnde))) break;

    let grpEnde = sepEnde;
    while (grpEnde < text.length && istZiffer(text.charCodeAt(grpEnde))) {
      grpEnde++;
      if (grpEnde - sepEnde > effektivesMax) break;
    }
    const grpLen = grpEnde - sepEnde;
    if (istZeitOderDatumStart(text, sepEnde, grpEnde)) break;
    if (ziffern + grpLen > effektivesMax) break;
    if (ziffern >= 10 && sepStrichOderSchraeg === 0 && sepPunkt === 0 && text[sepEnde] === "0" && grpLen >= 4) break;

    pos = grpEnde;
    ziffern += grpLen;
    offeneKlammer = tempOffen;
  }

  if (pos < text.length && istZiffer(text.charCodeAt(pos))) return null;
  if (pos < text.length && text[pos] === ":" && pos + 1 < text.length && istZiffer(text.charCodeAt(pos + 1))) return null;
  if (ziffern < minZiffern || ziffern > effektivesMax) return null;

  let realStart = start;
  let roh = text.slice(realStart, pos);
  if (roh.startsWith("(") && offeneKlammer === 1 && !roh.includes(")")) {
    realStart = start + 1;
    roh = text.slice(realStart, pos);
    offeneKlammer = 0;
  }
  if (offeneKlammer !== 0) return null;
  if (SCHICHT_HHMM_BEREICH.test(roh)) return null;
  return { start: realStart, ende: pos };
}

function ersetzeTelefon(text) {
  let anzahl = 0;
  let arbeit = text;

  TELEFON_ETIKETT_MUSTER.lastIndex = 0;
  let cursor = 0;
  let aus = "";
  let m;
  while ((m = TELEFON_ETIKETT_MUSTER.exec(arbeit)) !== null) {
    const ab = m.index + m[0].length;
    const erg = leseTelefonAb(arbeit, ab, { erlaubtPunkt: true, minZiffern: 6 });
    if (erg) {
      aus += arbeit.slice(cursor, erg.start) + SCHWAERZUNG_PLATZHALTER.telefon;
      cursor = erg.ende;
      TELEFON_ETIKETT_MUSTER.lastIndex = erg.ende;
      anzahl++;
    } else {
      TELEFON_ETIKETT_MUSTER.lastIndex = ab;
    }
  }
  if (cursor > 0) {
    aus += arbeit.slice(cursor);
    arbeit = aus;
  }

  TELEFON_START_MUSTER.lastIndex = 0;
  cursor = 0;
  aus = "";
  while ((m = TELEFON_START_MUSTER.exec(arbeit)) !== null) {
    const erg = leseTelefonAb(arbeit, m.index, { erlaubtPunkt: false, minZiffern: 8 });
    if (erg) {
      aus += arbeit.slice(cursor, erg.start) + SCHWAERZUNG_PLATZHALTER.telefon;
      cursor = erg.ende;
      TELEFON_START_MUSTER.lastIndex = erg.ende;
      anzahl++;
    } else {
      TELEFON_START_MUSTER.lastIndex = m.index + m[0].length;
    }
  }
  if (cursor > 0) {
    aus += arbeit.slice(cursor);
    arbeit = aus;
  }

  return { text: arbeit, anzahl };
}

function ersetzePersonalnummer(text) {
  let anzahl = 0;
  let aus = text.replace(PNR_ETIKETT_MUSTER, (gesamt, etikett, wert) => {
    if (wert.length < 2 || !/\d/.test(wert) || ISO_DATUM_EXAKT.test(wert)) return gesamt;
    anzahl++;
    return `${etikett}${SCHWAERZUNG_PLATZHALTER.personalnummer}`;
  });
  aus = aus.replace(PNR_PRAEFIX_MUSTER, () => {
    anzahl++;
    return SCHWAERZUNG_PLATZHALTER.personalnummer;
  });
  return { text: aus, anzahl };
}

/**
 * Schwärzt sensible Personendaten deterministisch und ausfallsicher im Text.
 * @param {unknown} eingabe
 * @param {{ maxZeichen?: number, dobAlleDaten?: boolean, dobMaxJahr?: number }} [optionen]
 */
export function textSchwaerzen(eingabe, optionen) {
  try {
    const opts = textOptionenPruefen(optionen);
    if (!opts) return textFehler("SCHWAERZUNG_OPTIONEN_UNGUELTIG");
    if (typeof eingabe !== "string") return textFehler("SCHWAERZUNG_TEXT_EINGABE_UNGUELTIG");
    if (eingabe.length > opts.maxZeichen) return textFehler("SCHWAERZUNG_TEXT_ZU_LANG");
    if (eingabe.includes("\0") || hatUnpaarigesSurrogat(eingabe)) {
      return textFehler("SCHWAERZUNG_TEXT_EINGABE_UNGUELTIG");
    }

    let text = eingabe
      .replace(/\p{Cf}+/gu, "")
      .normalize("NFKC")
      .replace(/[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g, " ")
      .replace(/[\u2010-\u2015\u2212]/g, "-");
    if (text.length > opts.maxZeichen) return textFehler("SCHWAERZUNG_TEXT_ZU_LANG");

    const treffer = {
      iban: 0,
      svnr: 0,
      steuerId: 0,
      geburtsdatum: 0,
      email: 0,
      telefon: 0,
      personalnummer: 0,
    };

    const e = ersetzeEmail(text);
    text = e.text;
    treffer.email += e.anzahl;

    const ib = ersetzeIban(text);
    text = ib.text;
    treffer.iban += ib.anzahl;

    text = text.replace(SVNR_MUSTER, () => {
      treffer.svnr++;
      return SCHWAERZUNG_PLATZHALTER.svnr;
    });

    text = text.replace(STEUER_ETIKETT_MUSTER, (_, etikett) => {
      treffer.steuerId++;
      return `${etikett}${SCHWAERZUNG_PLATZHALTER.steuerId}`;
    });

    text = text.replace(DOB_ETIKETT_MUSTER, (gesamt, etikett, datum) => {
      if (!datumAusMuster(datum, true)) return gesamt;
      treffer.geburtsdatum++;
      return `${etikett}${SCHWAERZUNG_PLATZHALTER.geburtsdatum}`;
    });

    const pn = ersetzePersonalnummer(text);
    text = pn.text;
    treffer.personalnummer += pn.anzahl;

    const tel = ersetzeTelefon(text);
    text = tel.text;
    treffer.telefon += tel.anzahl;

    text = text.replace(STEUER_OHNE_ETIKETT, () => {
      treffer.steuerId++;
      return SCHWAERZUNG_PLATZHALTER.steuerId;
    });

    text = text.replace(DOB_OHNE_ETIKETT, (datum) => {
      const parsed = datumAusMuster(datum, false);
      if (!parsed) return datum;
      if (!opts.dobAlleDaten && parsed.jahr > opts.dobMaxJahr) return datum;
      treffer.geburtsdatum++;
      return SCHWAERZUNG_PLATZHALTER.geburtsdatum;
    });

    const anzahl = treffer.iban
      + treffer.svnr
      + treffer.steuerId
      + treffer.geburtsdatum
      + treffer.email
      + treffer.telefon
      + treffer.personalnummer;

    return Object.freeze({
      ok: true,
      text,
      anzahl,
      geaendert: anzahl > 0,
      treffer: Object.freeze(treffer),
    });
  } catch {
    return textFehler("SCHWAERZUNG_TEXT_EINGABE_UNGUELTIG");
  }
}
