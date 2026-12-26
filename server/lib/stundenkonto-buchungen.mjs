/* ==========================================================================
   STUNDENKONTO — BUCHUNGEN VON HAND (Betreiberauftrag Nr. 97: protokollierte manuelle Korrekturen, Überstundenauszahlung)

   Feld `kontobuchungen` an der Person: [{ id, datum, art: "korrektur"|"auszahlung", stunden, grund, am, von }].
   - Kontoführung getrennt von der Zeiterfassung: Eine Buchung ändert kein Ist, kein Soll und keine Zuschläge, nur den Saldo ab ihrem Tag.
   - Unveränderlich: Ein gespeicherter Eintrag wird nie geändert oder gelöscht; ein Irrtum wird mit einer Gegenbuchung berichtigt.
   - „auszahlung“ mindert den Saldo (stunden < 0) und wird nur ausdrücklich gebucht; nichts wird automatisch ausgezahlt oder gekappt.
   - Abgeschlossene Monate bleiben: gebucht wird nur nach dem letzten Monat mit Abschlussgeschichte (rechte.mjs kontobuchungenZusammen).
   - Freizeitausgleich braucht keine Buchung: Er ist die Abwesenheit „ausgleich“ und senkt das Konto über Soll ohne Ist.
   Ohne Einträge rechnet das Konto unverändert.

   Rein, Importe nur stundenkonto-beginn.mjs und beschaeftigung.mjs (liegt unter plan.mjs und isteinfrieren.mjs).
   ========================================================================== */
import { istKalendertag, kontoAb, monateMitAbschlussGeschichte } from "./stundenkonto-beginn.mjs";
import { neustartIm } from "./beschaeftigung.mjs";

export const BUCHUNGEN_FELD = "kontobuchungen";
export const BUCHUNG_ARTEN = Object.freeze(["korrektur", "auszahlung"]);
export const BUCHUNG_STUNDEN_MAX = 1000;
export const BUCHUNG_GRUND_MAX = 200;

const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Die gültigen Buchungen der Person (Ungültiges zählt nicht). */
export function buchungen(p) {
  const l = p && Array.isArray(p[BUCHUNGEN_FELD]) ? p[BUCHUNGEN_FELD] : [];
  return l.filter((b) => objekt(b) && istKalendertag(b.datum) && BUCHUNG_ARTEN.includes(b.art) && typeof b.stunden === "number" && Number.isFinite(b.stunden));
}

/** Summe der Buchungen der Person mit Tag von `von` bis `bis` (beide eingeschlossen). */
export function buchungenSumme(p, von, bis) {
  let s = 0;
  for (const b of buchungen(p)) if (b.datum >= von && b.datum <= bis) s += b.stunden;
  return Math.round(s * 100) / 100;
}

/** Der Tag der ältesten Buchung im Betrieb — oder null. Hinter ihn darf der Kontobeginn nicht rücken (sie fiele aus dem Konto). */
export function ersterBuchungstag(m) {
  const tage = (m && Array.isArray(m.personen) ? m.personen : []).flatMap((p) => buchungen(p).map((b) => b.datum)).sort();
  return tage[0] || null;
}

/**
 * Fehlertext für eine neue Buchung — oder null.
 * @param {any} m gespeicherter Betrieb @param {any} p gespeicherte Person @param {any} b Eintrag @param {string} heute JJJJ-MM-TT
 */
export function buchungFehler(m, p, b, heute) {
  if (!objekt(b) || typeof b.id !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(b.id)) return "Die Buchung ist unvollständig.";
  if (!BUCHUNG_ARTEN.includes(b.art)) return "Die Buchung muss eine Korrektur oder eine Auszahlung sein.";
  if (typeof b.stunden !== "number" || !Number.isFinite(b.stunden) || Math.round(b.stunden * 100) === 0 || Math.abs(b.stunden) > BUCHUNG_STUNDEN_MAX)
    return `Die Stunden müssen eine Zahl ungleich 0 sein, höchstens ${BUCHUNG_STUNDEN_MAX}.`;
  if (b.art === "auszahlung" && b.stunden > 0) return "Eine Auszahlung mindert das Konto (negative Stunden).";
  if (typeof b.grund !== "string" || !b.grund.trim() || b.grund.trim().length > BUCHUNG_GRUND_MAX)
    return `Bitte einen Grund angeben (höchstens ${BUCHUNG_GRUND_MAX} Zeichen).`;
  if (!objekt(p)) return "Die Person fehlt oder ist ungültig.";
  if (!istKalendertag(b.datum)) return "Der Tag der Buchung ist kein gültiger Kalendertag.";
  if (!istKalendertag(heute)) return "Das Bezugsdatum ist kein gültiger Kalendertag.";
  if (b.datum > heute) return "Eine Buchung kann nicht in der Zukunft liegen.";
  if (p.anonym === true) return "Für eine anonymisierte Person wird nicht gebucht.";
  const ab = kontoAb(m, b.datum.slice(0, 4));
  if (b.datum < ab) return `Vor dem Beginn des Stundenkontos (${ab}) kann nicht gebucht werden.`;
  if (typeof p.eintritt === "string" && b.datum < p.eintritt.slice(0, 10)) return "Vor dem Eintritt kann nicht gebucht werden.";
  /* Mit dem Wiedereintritt beginnt das Konto neu: Eine Buchung davor zählte nicht mehr mit. */
  const neu = neustartIm(p, b.datum, heute);
  if (neu && neu > b.datum) return `Vor einen Wiedereintritt (${neu}) kann nicht gebucht werden.`;
  const geschichte = monateMitAbschlussGeschichte(m), letzter = geschichte[geschichte.length - 1];
  if (letzter && b.datum.slice(0, 7) <= letzter)
    return `Bis ${letzter} gibt es abgeschlossene, wiedergeöffnete oder exportierte Monate. Bitte mit einem späteren Tag buchen.`;
  return null;
}
