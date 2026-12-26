/* ==========================================================================
   ROTATION — TAGESGENAUE WIRKUNG AUF SICHT UND SCHREIBGRENZEN (WP-19.9, M-RO1)

   Ein befristeter Einsatz (Art „einsatz“) und ein von der Leitung bestätigter Wechsel (Art „zugehoerigkeit“ mit
   `bestaetigt`) der Rotation (modul-rotation.mjs) wirken auf die Zugehörigkeit einer Person AM TAG:
     - Lesesicht der Schichtverantwortung (sicht.mjs, zugehoerigkeitsAbschnitte → imFenster, umfangImZeitraum) und
     - Schreibgrenzen der Schichtverantwortung (rechte.mjs, einheitAm → imBereich)
   rechnen mit denselben Abschnitten. Am 1. April eines Einsatzes in Chirurgie sieht die Schichtverantwortung Chirurgie die
   Person (Bereich), die Schichtverantwortung ihrer Stammeinheit an diesem Tag nicht mehr; am 31. März ist es umgekehrt.

   Grundsätze:
     - Die gespeicherte `zugehoerigkeit` der Person wird NIE geändert (keine automatische Versetzung, X2). Die Überlagerung
       liegt nur an einer flachen Kopie der Person im Speicher, unter einem Symbol: Ein Symbol kann nicht aus JSON stammen und
       geht beim Speichern nie mit hinaus (kein Einschleusen über übermittelte Daten).
     - Rangfolge am Tag: Einsatz vor bestätigtem Wechsel vor der gespeicherten Zugehörigkeit (wie einheitAm in modul-rotation.mjs).
     - Nur bei wirkendem Modul (die Abfrage steht in modul-rotation.mjs, G10) und nur für Einträge, die die Formprüfung bestehen; alles andere ändert nichts
       (fail-closed: die Sicht wird nie weiter, sondern nur wie ohne Rotation).
     - Ein Wechsel ohne Bestätigung wirkt nicht (RO-3); die Leitung bestätigt ausdrücklich (rotation-pflege.js).
     - Ein Eintrag mit Beginn in der Vergangenheit wirkt auch rückwirkend auf die Sicht dieser Tage; das ist ein ausdrücklicher
       Schritt der Leitung (nur org.edit schreibt Rotationen, Änderung steht im Modulprotokoll des Kerns).
   Rein: keine Ablage, keine Uhr.
   ========================================================================== */
import { einsatzSegmente } from "./modul-rotation.mjs";

/** Schlüssel der Überlagerung an der Kopie einer Person. Ein Symbol: nie aus gespeicherten oder übermittelten Daten. */
export const EINSATZ_UEBER = Symbol("centric.rotation.einsatz");

const ANFANG = "0000-01-01";
const ENDE = "9999-12-31";
const tagPlus = (s, n) => new Date(new Date(`${s}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * Die Abschnitte {von, bis, einheitId} einer Person mit Überlagerung. `basis` ist das Ergebnis von zugehoerigkeitsAbschnitte
 * (oder null); `bereich` die feste Einheit der Person, wenn sie keine Abschnitte trägt. Tage ohne Einheit bleiben ohne Abschnitt.
 * @param {{ von: string, bis: string, einheitId: string }[] | null} basis
 * @param {any} bereich
 * @param {{ art: "einsatz"|"wechsel", von: string, bis: string, einheitId: string }[]} segmente
 */
export function abschnitteUeberlagern(basis, bereich, segmente) {
  /** @type {{ von: string, bis: string, einheitId: string }[]} */
  const grund = basis ? basis
    : (bereich !== undefined && bereich !== null && bereich !== "" ? [{ von: ANFANG, bis: ENDE, einheitId: String(bereich) }] : []);
  const segs = segmente.filter((s) => s && s.von <= s.bis);
  if (!segs.length) return basis;
  const grenzen = new Set([ANFANG]);
  for (const a of [...grund, ...segs]) { grenzen.add(a.von); if (a.bis < ENDE) grenzen.add(tagPlus(a.bis, 1)); }
  const punkte = [...grenzen].sort();
  const am = (/** @type {string} */ tag) => {
    const spaetesteZuerst = (/** @type {any[]} */ l) => {
      let best = null;
      for (const s of l) if (s.von <= tag && tag <= s.bis && (!best || s.von >= best.von)) best = s;
      return best;
    };
    const e = spaetesteZuerst(segs.filter((s) => s.art === "einsatz"));
    if (e) return e.einheitId;
    const w = spaetesteZuerst(segs.filter((s) => s.art === "wechsel"));
    if (w) return w.einheitId;
    const g = grund.filter((a) => a.von <= tag && tag <= a.bis)[0];
    return g ? g.einheitId : null;
  };
  /** @type {{ von: string, bis: string, einheitId: string }[]} */
  const aus = [];
  for (let i = 0; i < punkte.length; i++) {
    const von = punkte[i];
    const bis = i + 1 < punkte.length ? tagPlus(punkte[i + 1], -1) : ENDE;
    const eid = am(von);
    if (eid === null) continue;
    const letzte = aus[aus.length - 1];
    if (letzte && letzte.einheitId === eid && tagPlus(letzte.bis, 1) === von) letzte.bis = bis;
    else aus.push({ von, bis, einheitId: eid });
  }
  return aus;
}

/**
 * Der Betrieb mit überlagerter Zugehörigkeit (flache Kopien der betroffenen Personen). Ohne wirkende Rotation: derselbe
 * Betrieb (kein Kopieren). Der Aufrufer nutzt das Ergebnis nur zum Rechnen des Bereichs, nie zum Speichern.
 * @param {any} m @param {{ module?: readonly any[] }} [o]
 */
export function betriebMitEinsatz(m, o = {}) {
  if (!istObjekt(m) || !Array.isArray(m.personen)) return m;
  const je = einsatzSegmente(m, o);
  if (!je.size) return m;
  return { ...m, personen: m.personen.map((p) => {
    const segs = istObjekt(p) && p.id !== undefined && p.id !== null ? je.get(String(p.id)) : undefined;
    return segs ? Object.defineProperty({ ...p }, EINSATZ_UEBER, { value: segs, enumerable: false }) : p;
  }) };
}
