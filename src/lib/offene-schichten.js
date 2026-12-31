/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { imDienst } from "../../server/lib/fachpruefung.mjs";
import { addDays, between } from "../regelwerk.js";
import { heute } from "./datum.js";
import { personTag, kontoPrognose, hindernisBefunde, auslastung, wunschAm, rangGruende } from "./fachlogik.js";
import { hindertVorschlag } from "../../server/lib/engine/einsatz.mjs";


/* ==========================================================================
   OFFENE SCHICHTEN
   Wenn jemand ausfällt, ruft die Planung heute zehn Leute an. Stattdessen:
   die Lücke sichtbar machen, wer kann und will meldet sich, die Planung
   entscheidet mit einem Griff.

   Der Unterschied zu Anbietern aus der Gastronomie: Dort bewirbt man sich
   auf alles. Hier zeigen wir jeder Person nur, was sie tatsächlich
   übernehmen darf — Ruhezeit, Qualifikation, Abwesenheit und harte Sperren
   sind vorher geprüft. Wer sich meldet, kann auch eingeteilt werden.
   ========================================================================== */

/** Wie `ausschreibungDerEinheit` in `server/lib/sicht.mjs`: gehört die Ausschreibung zur Einheit `eigene`? */
export const ausschreibungDerEinheit = (a, eigene) => !!a && eigene !== null && eigene !== undefined
  && a.einheitId !== undefined && a.einheitId !== null && String(a.einheitId) === String(eigene);

/** Eine Ausschreibung ist eine Lücke, die zur Bewerbung freigegeben wurde. */
export const OFFEN_STATUS = {
  offen: { label: "offen", ton: "accent" },
  vergeben: { label: "vergeben", ton: "ok" },
  zurueckgezogen: { label: "zurückgezogen", ton: null },
};

/**
 * Alle Ausschreibungen, die heute oder später liegen und noch offen sind.
 * Vergangene werden nicht gelöscht — sie bleiben im Nachweis.
 */
export function offeneSchichten(m, abDatum) {
  const ab = abDatum || heute();
  return (m.ausschreibungen || [])
    .filter((a) => a.status === "offen" && a.datum >= ab)
    .sort((a, b) => a.datum.localeCompare(b.datum));
}

function personByIdMap(m) {
  const map = new Map();
  for (const p of (m && m.personen) || []) {
    if (p && !map.has(p.id)) map.set(p.id, p);
  }
  return map;
}

function daByIdMap(m) {
  const map = new Map();
  for (const d of (m && m.dienstarten) || []) {
    if (d && !map.has(d.id)) map.set(d.id, d);
  }
  return map;
}

function kontoMittelFuerTag(m, datum) {
  const ym = datum.slice(0, 7);
  let summe = 0, anzahl = 0;
  for (const x of (m && m.personen) || []) {
    if (!imDienst(x, datum) || x.imSchichtdienst === false) continue;
    const k = kontoPrognose(m, x, ym);
    if (k !== null) { summe += k; anzahl += 1; }
  }
  return summe / (anzahl || 1);
}

function vergebenSeitMap(m, ab) {
  const map = new Map();
  for (const x of (m && m.ausschreibungen) || []) {
    if (x && x.status === "vergeben" && x.datum >= ab && x.vergebenAn !== undefined && x.vergebenAn !== null) {
      map.set(x.vergebenAn, (map.get(x.vergebenAn) || 0) + 1);
    }
  }
  return map;
}

function bewerbungsVorpruefung(m, personId, p, a, daMap) {
  if (!p) return { fertig: { darf: false, grund: "Person unbekannt" } };
  if (a.status !== "offen") return { fertig: { darf: false, grund: "nicht mehr offen" } };
  if (a.datum < heute()) return { fertig: { darf: false, grund: "liegt in der Vergangenheit" } };
  if (!imDienst(p, a.datum)) return { fertig: { darf: false, grund: "an diesem Tag nicht beschäftigt" } };
  if ((a.bewerbungen || []).some((b) => b.personId === personId))
    return { fertig: { darf: false, grund: "bereits beworben" } };

  /* Wer an dem Tag schon eingeteilt ist, kann nicht zusätzlich. Geprüft wird
     gegen die Dienstarten des Betriebs — eine feste Kennung wie „F" wäre
     falsch, weil sie in vielen Betrieben der Frühdienst ist. Das ist keine
     Regel, sondern technisch: Eine Person hat je Tag einen Planeintrag. */
  const eigen = personTag(m, p, a.datum);
  if (eigen && eigen.dienstId && (daMap ? daMap.has(eigen.dienstId) : m.dienstarten.some((x) => x.id === eigen.dienstId)))
    return { fertig: { darf: false, grund: "an diesem Tag bereits eingeteilt" } };

  /* Dieselbe Prüfung wie bei der Ersatzsuche. Seit E-19 hindert ein
     warnender Befund die Bewerbung nicht: Die Person sieht den Hinweis und
     darf sich trotzdem melden; die Planung entscheidet mit dem Warndialog.
     Ein sperrender Befund (SPERR_REGELN) hindert — wie im Integrationsstand. */
  const da = daMap ? daMap.get(a.dienstId) : m.dienstarten.find((x) => x.id === a.dienstId);
  return { bef: da ? hindernisBefunde(m, p, a.datum, da) : [] };
}

/** Indizierte Schnellvariante für Hot-Loops (ausschreibungKandidaten, meineOffenenSchichten). */
export function darfSichBewerbenMitIndex(m, personId, a, opt = null) {
  const p = opt && opt.person !== undefined
    ? opt.person
    : opt && opt.personById ? opt.personById.get(personId) : m.personen.find((x) => x.id === personId);
  const daMap = opt && opt.daById ? opt.daById : null;
  const vor = bewerbungsVorpruefung(m, personId, p, a, daMap);
  if (vor.fertig) return vor.fertig;
  const { bef } = vor;
  const sperre = bef.find((b) => b.sperrt);
  if (sperre) return { darf: false, grund: sperre.text, hindernisse: [sperre.text] };
  const hoechstzahl = bef.find((b) => b.regel === "maxDiensteWocheBetrieb");
  if (hoechstzahl) return { darf: false, grund: hoechstzahl.text, hindernisse: [hoechstzahl.text] };
  const h = bef.map((b) => b.text);
  const ohneWarnung = !bef.some(hindertVorschlag);
  return h.length ? { darf: true, hinweise: h, ohneWarnung } : { darf: true, ohneWarnung: true };
}

/**
 * Darf diese Person sich auf diese Ausschreibung bewerben?
 * Gibt den Grund zurück, wenn nicht — die Person soll erfahren, warum ein
 * Dienst für sie nicht erscheint, statt ihn gar nicht zu sehen.
 */
export function darfSichBewerben(m, personId, a) {
  const p = m.personen.find((x) => x.id === personId);
  const vor = bewerbungsVorpruefung(m, personId, p, a, null);
  if (vor.fertig) return vor.fertig;
  const { bef } = vor;
  const sperre = bef.find((b) => b.sperrt);
  if (sperre) return { darf: false, grund: sperre.text, hindernisse: [sperre.text] };
  /* Die Höchstzahl bindet auch die eigene Bewerbung; überschreiten kann nur die Leitung beim Einteilen. */
  const hoechstzahl = bef.find((b) => b.regel === "maxDiensteWocheBetrieb");
  if (hoechstzahl) return { darf: false, grund: hoechstzahl.text, hindernisse: [hoechstzahl.text] };
  const h = bef.map((b) => b.text);
  /* Dieselbe Vorschlagsschwelle wie ersatzVorschlaege: reine Prüfhinweise (z. B. fehlendes Geburtsdatum /
     schutzOffen) bleiben sichtbar, schließen eine Ausschreibung aber nicht still aus. */
  const ohneWarnung = !bef.some(hindertVorschlag);
  return h.length ? { darf: true, hinweise: h, ohneWarnung } : { darf: true, ohneWarnung: true };
}

/** Darf sich bewerben (im Schichtdienst) ohne warnenden/sperrenden Befund (wie ersatzVorschlaege.moeglich). */
export const bewerbbarOhneHinweis = (m, personId, a) => {
  const p = (m.personen || []).find((x) => x.id === personId);
  if (!p || p.imSchichtdienst === false) return false;
  const r = darfSichBewerbenMitIndex(m, personId, a, { person: p });
  return r.darf && r.ohneWarnung === true;
};

/**
 * Zählt die Personen im Schichtdienst für eine Ausschreibung nach derselben Quelle wie
 * ersatzVorschlaege und darfSichBewerben:
 *   - moeglich: ohne warnenden/sperrenden Befund (inkl. mitPruefhinweis bei stufe "hinweis")
 *   - mitPruefhinweis: Teilmenge von moeglich mit offenem Prüfhinweis (z. B. schutzOffen)
 *   - mitWarnung: darf sich melden, hat aber mindestens eine Warnung (stufe >= achtung / geteilt)
 */
export function ausschreibungKandidaten(m, a) {
  const probe = { ...a, status: "offen", bewerbungen: [] };
  const daById = daByIdMap(m);
  let moeglich = 0;
  let mitPruefhinweis = 0;
  let mitWarnung = 0;
  for (const p of m.personen || []) {
    if (!imDienst(p, a.datum) || p.imSchichtdienst === false) continue;
    const r = darfSichBewerbenMitIndex(m, p.id, probe, { person: p, daById });
    if (!r.darf) continue;
    if (r.ohneWarnung) {
      moeglich += 1;
      if ((r.hinweise || []).length > 0) mitPruefhinweis += 1;
    } else {
      mitWarnung += 1;
    }
  }
  return { moeglich, mitPruefhinweis, mitWarnung };
}

/** Die Ausschreibungen, die einer Person offenstehen. */
export const meineOffenenSchichten = (m, personId) => {
  const liste = offeneSchichten(m);
  if (!liste.length) return [];
  const person = (m.personen || []).find((x) => x.id === personId) || null;
  if (!person) return [];
  const opt = { person, daById: daByIdMap(m) };
  return liste.filter((a) => darfSichBewerbenMitIndex(m, personId, a, opt).darf);
};

/**
 * Reihenfolge der Bewerbungen. Wer zuerst kommt, steht nicht automatisch
 * oben — sonst gewinnt, wer am häufigsten auf das Telefon schaut. Stattdessen
 * dieselben Kriterien wie beim Ersatzvorschlag: Stundenkonto, Auslastung,
 * wie oft jemand zuletzt eingesprungen ist.
 */
export function bewerbungenGeordnet(m, a) {
  const roh = a.bewerbungen || [];
  if (!roh.length) return [];
  const personById = personByIdMap(m);
  const mittel = kontoMittelFuerTag(m, a.datum);
  const vergebenMap = vergebenSeitMap(m, addDays(heute(), -90));
  const liste = roh.map((b) => {
    const p = personById.get(b.personId);
    if (!p) return null;
    return { ...b, person: p, gruende: rangGruende(m, { person: p }, a.datum, a.dienstId),
      punkte: bewerbungsPunkte(m, p, a, { mittel, letzte: vergebenMap.get(p.id) || 0 }) };
  }).filter(Boolean);
  return liste.sort((x, y) => y.punkte - x.punkte);
}

/** Je höher, desto eher sollte diese Person den Zuschlag bekommen. */
export function bewerbungsPunkte(m, p, a, opt = null) {
  const ym = a.datum.slice(0, 7);
  let punkte = 0;
  const konto = kontoPrognose(m, p, ym);
  const mittel = opt && typeof opt.mittel === "number" ? opt.mittel : kontoMittelFuerTag(m, a.datum);
  /* Wer unter dem Mittel liegt, hat Vorrang — das gleicht die Konten aus.
     Ohne Ist-Daten (Rollenschutz) zählt das Konto nicht. */
  if (konto !== null) punkte += Math.max(-40, Math.min(40, (mittel - konto) * 0.8));
  /* Wer zuletzt oft eingesprungen ist, tritt zurück. */
  const letzte = opt && typeof opt.letzte === "number"
    ? opt.letzte
    : (m.ausschreibungen || []).filter((x) => x.status === "vergeben"
      && x.vergebenAn === p.id && x.datum >= addDays(heute(), -90)).length;
  punkte -= letzte * 12;
  /* Ein hinterlegter Wunsch zählt positiv. */
  const w = wunschAm(m, p.id, a.datum);
  if (w && w.art === "moechte") punkte += 15;
  if (w && w.art === "lieber_nicht") punkte -= 25;
  /* Springer sind für genau solche Fälle da. */
  if (p.springer) punkte += 20;
  /* Auslastung: wer Luft hat, zuerst. */
  const au = auslastung(m, p, ym);
  if (au.pct < 85) punkte += 10; else if (au.pct > 105) punkte -= 15;
  return Math.round(punkte * 10) / 10;
}

/** Wie steht es um eine Ausschreibung? Für die Übersicht der Planung. */
export function ausschreibungLage(m, a) {
  const bew = bewerbungenGeordnet(m, a);
  const { moeglich, mitPruefhinweis, mitWarnung } = ausschreibungKandidaten(m, a);
  const tage = between(heute(), a.datum);
  return { bewerbungen: bew, anzahl: bew.length, moeglich, mitPruefhinweis, mitWarnung, tage,
    dringend: tage <= 2 && !bew.length,
    beste: bew[0] || null };
}

/** Offene Ausschreibungen ab heute, auf die sich jemand gemeldet hat: Sie warten auf die Vergabe (Zähler an „Offene Schichten“). */
export const wartendeVergaben = (m, ab) => (m.ausschreibungen || [])
  .filter((a) => a.status === "offen" && a.datum >= ab && (a.bewerbungen || []).length > 0).length;

/** Satz unter der eigenen Meldung. Wer nicht vergibt, bekommt vom Server nur die eigene Meldung (sicht.mjs): Aus der Zahl 1
    folgt also nicht, dass sich sonst niemand gemeldet hat. */
export const meldungsStand = (anzahl) => anzahl > 1
  ? `${anzahl} haben sich gemeldet. Die Planung entscheidet.` : "Deine Meldung ist eingegangen. Die Planung entscheidet.";
