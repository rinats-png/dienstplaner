/* ==========================================================================
   Einsatzübersicht: Die Ruhezeit darf nicht über „wie geplant“ bestätigte Tage oder nicht auswertbare Einsätze
   hinwegrechnen (§ 5 Abs. 1 ArbZG): aus den Planzeiten gerechnet oder sichtbar unbekannt. Nur Anzeige.
   Synthetische Daten.
   zeit-ok: nur feste Kalendertage in Daten und Abfrage; die Übersicht liest keine Uhr.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { einsatzUebersicht } from "../server/lib/einsatz-uebersicht.mjs";
import { ABSCHLUSS_FELD } from "../server/lib/monatsabschluss.mjs";

const N = { id: "n", name: "Nacht", kurz: "N", start: "18:00", ende: "02:00", pause: 30 };
const p = { id: "p_2", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }] };
const betrieb = (extra) => ({ bundesland: "NW", einheiten: [{ id: "e1" }], dienstarten: [N], personen: [p], abwesenheiten: [],
  abweichungen: {}, erfassung: {}, einstempeln: {}, ...extra });
const ist = (start, ende, mehr = {}) => ({ start, ende, pause: 0, bestaetigt: true, ...mehr });
const wieGeplant = ist(null, null);
/* Dezember: Winterzeit, Berlin = UTC + 1. */
const um = (tag, z) => `2026-12-${tag}T${z}:00.000Z`;
const rand = { "p_2|2026-12-03": ist("06:00", "14:00"), "p_2|2026-12-05": ist("06:00", "14:00") };
const mitte = "p_2|2026-12-04";
const ruhe = (m, ym = "2026-12") => einsatzUebersicht(m, p, ym).ruhe;
const kurz = (l) => l.map((r) => (r.bewertbar ? [r.stunden, r.unterschritten] : ["unbekannt", r.befund && r.befund.code]));
const UNBEKANNT = ["unbekannt", "EINSATZ_RUHE_UNBEKANNT"];
/* 03.12. bis 14:00, dann 04.12. 18:00 bis 05.12. 02:00, dann 05.12. ab 06:00. */
const richtig = [[28, false], [4, true]];

describe("Ruhezeit: „wie geplant“ bestätigt", () => {
  it("Planzeiten der Dienstart, auch über Mitternacht", () => {
    const m = betrieb({ abweichungen: { [mitte]: "n" }, erfassung: { ...rand, [mitte]: wieGeplant } });
    expect(kurz(ruhe(m))).toEqual(richtig);
  });

  it("im abgeschlossenen Monat: unbekannt statt aus dem heutigen Plan", () => {
    const m = betrieb({ abweichungen: { [mitte]: "n" }, erfassung: { ...rand, [mitte]: wieGeplant },
      [ABSCHLUSS_FELD]: { "2026-12": { abgeschlossen: true, plan: { [mitte]: "n" } } } });
    expect(kurz(ruhe(m))).toEqual([UNBEKANNT, UNBEKANNT]);
  });

  it("ohne Plandienst: unbekannt", () => {
    const l = ruhe(betrieb({ erfassung: { ...rand, [mitte]: wieGeplant } }));
    expect(kurz(l)).toEqual([UNBEKANNT, UNBEKANNT]);
    expect(l[0].befund.text).toContain("04.12.");
    expect(l[0].befund.text).not.toContain("geteilt");
  });

  it("Tag des Vormonats, der in den Monat reicht, zählt mit", () => {
    const m = betrieb({ abweichungen: { "p_2|2026-11-30": "n" },
      erfassung: { "p_2|2026-11-30": wieGeplant, "p_2|2026-12-01": ist("06:00", "14:00") } });
    expect(kurz(ruhe(m))).toEqual([[4, true]]);
  });
});

describe("Ruhezeit: nicht auswertbare Einsätze", () => {
  const stempel = (mehr) => betrieb({ erfassung: rand, einstempeln: { [mitte]: mehr } });

  it("Stempel ohne Ende: danach unbekannt", () => {
    const l = ruhe(stempel({ start: "18:00", startAm: um("04", "17:00") }));
    expect(kurz(l)).toEqual([[28, false], UNBEKANNT]);
    expect(l[1].nach).toBeNull();
  });

  it("Stempel ohne Beginn: davor unbekannt", () => {
    const l = ruhe(stempel({ ende: "02:00", endeAm: um("05", "01:00") }));
    expect(kurz(l)).toEqual([UNBEKANNT, [4, true]]);
    expect(l[0].vor).toBeNull();
  });

  it("Stempel nur mit Uhrzeiten (ohne Zeitpunkte): beide Seiten unbekannt", () => {
    expect(kurz(ruhe(stempel({ start: "18:00", ende: "22:00" })))).toEqual([UNBEKANNT, UNBEKANNT]);
  });

  it("Ende vor Beginn: danach unbekannt", () => {
    const m = stempel({ start: "18:00", startAm: um("04", "17:00"), ende: "17:00", endeAm: um("04", "16:00") });
    expect(kurz(ruhe(m))).toEqual([[28, false], UNBEKANNT]);
    expect(einsatzUebersicht(m, p, "2026-12").einsaetze[1].fehler).toBe("EINSATZ_ENDE_VOR_BEGINN");
  });

  it("unplausibel lang: dem Ende wird nicht vertraut", () => {
    const m = stempel({ start: "18:00", startAm: um("04", "17:00"), ende: "18:00", endeAm: um("30", "17:00") });
    expect(kurz(ruhe(m))).toEqual([[28, false], UNBEKANNT]);
  });

  it("nur die Pause ungültig: die Zeiten stimmen, die Ruhezeit wird gerechnet", () => {
    const m = stempel({ start: "18:00", startAm: um("04", "17:00"), ende: "02:00", endeAm: um("05", "01:00"), pause: 600 });
    expect(kurz(ruhe(m))).toEqual(richtig);
  });

  it("bestätigte Ist-Zeit ohne Dauer: unbekannt, nicht durch den Stempel ersetzt", () => {
    const m = betrieb({ erfassung: { ...rand, [mitte]: ist("18:00", "x") },
      einstempeln: { [mitte]: { startAm: um("04", "17:00"), endeAm: um("04", "21:00") } } });
    expect(kurz(ruhe(m))).toEqual([UNBEKANNT, UNBEKANNT]);
  });

  it("unbestätigte Angabe ohne Stempel ist kein Einsatz", () => {
    const m = betrieb({ erfassung: { ...rand, [mitte]: { start: null, ende: null, bestaetigt: false } } });
    expect(kurz(ruhe(m))).toEqual([[40, false]]);
  });
});
