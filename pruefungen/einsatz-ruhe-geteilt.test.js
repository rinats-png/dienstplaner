/* ==========================================================================
   Einsatzübersicht: Ruhezeit um geteilte Dienste (§ 5 Abs. 1 ArbZG: ab dem Ende des letzten Abschnitts).
   Geteilte Tage bleiben aus der Auswertung ausgelassen, die angezeigte Ruhezeit darf aber nicht über sie
   hinwegrechnen: richtig oder sichtbar unbekannt. Nur Anzeige. Synthetische Daten.
   zeit-ok: nur feste Kalendertage in Daten und Abfrage; die Übersicht liest keine Uhr.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { einsatzUebersicht } from "../server/lib/einsatz-uebersicht.mjs";
import { ABSCHLUSS_FELD } from "../server/lib/monatsabschluss.mjs";

const G = { id: "g", name: "Geteilt", kurz: "G", start: "08:00", ende: "12:00", pause: 0, zweiterAbschnitt: { start: "18:00", ende: "22:00" } };
const p = { id: "p_2", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }] };
const betrieb = (extra) => ({ bundesland: "NW", einheiten: [{ id: "e1" }], dienstarten: [G], personen: [p], abwesenheiten: [],
  abweichungen: {}, erfassung: {}, einstempeln: {}, ...extra });
const ist = (start, ende, mehr = {}) => ({ start, ende, pause: 0, bestaetigt: true, ...mehr });
/* Dezember: Winterzeit, Berlin = UTC + 1. */
const um = (tag, z) => `2026-12-${tag}T${z}:00.000Z`;
const stempel = (tag, a2) => ({ start: "08:00", startAm: um(tag, "07:00"), ende: "12:00", endeAm: um(tag, "11:00"), abschnitt2: a2 });
const rand = { "p_2|2026-12-03": ist("06:00", "14:00"), "p_2|2026-12-05": ist("06:00", "14:00") };
const ruhe = (m, ym = "2026-12") => einsatzUebersicht(m, p, ym).ruhe;
const kurz = (l) => l.map((r) => (r.bewertbar ? [r.stunden, r.unterschritten] : ["unbekannt", r.befund && r.befund.code]));
const UNBEKANNT = ["unbekannt", "EINSATZ_RUHE_UNBEKANNT"];

describe("Ruhezeit um einen geteilten Tag", () => {
  const richtig = [[18, false], [8, true]];

  it("bestätigte Ist-Zeit mit zweitem Abschnitt: ab dessen Ende, nicht über den Tag hinweg", () => {
    const u = einsatzUebersicht(betrieb({ erfassung: { ...rand,
      "p_2|2026-12-04": ist("08:00", "12:00", { zweiterAbschnitt: { start: "18:00", ende: "22:00" } }) } }), p, "2026-12");
    expect(kurz(u.ruhe)).toEqual(richtig);
    expect(u.ruhe[1]).toMatchObject({ nach: um("04", "21:00"), vor: um("05", "05:00") });
    expect(u.einsaetze.map((e) => e.tag)).toEqual(["2026-12-03", "2026-12-05"]);
    expect(u.ausgelassen).toBe(1);
  });

  it("zwei Stempelpaare (unbestätigt)", () => {
    const m = betrieb({ erfassung: rand, einstempeln: {
      "p_2|2026-12-04": stempel("04", { start: "18:00", startAm: um("04", "17:00"), ende: "22:00", endeAm: um("04", "21:00") }) } });
    expect(kurz(ruhe(m))).toEqual(richtig);
  });

  it("„wie geplant“ bestätigt: beide Abschnitte der Dienstart", () => {
    const m = betrieb({ abweichungen: { "p_2|2026-12-04": "g" }, erfassung: { ...rand, "p_2|2026-12-04": ist(null, null) } });
    expect(kurz(ruhe(m))).toEqual(richtig);
    expect(einsatzUebersicht(m, p, "2026-12").ausgelassen).toBe(1);
  });

  it("„wie geplant“ im abgeschlossenen Monat: nicht aus dem heutigen Plan gerechnet, sondern unbekannt", () => {
    const m = betrieb({ abweichungen: { "p_2|2026-12-04": "g" }, erfassung: { ...rand, "p_2|2026-12-04": ist(null, null) },
      [ABSCHLUSS_FELD]: { "2026-12": { abgeschlossen: true, plan: { "p_2|2026-12-04": "g" } } } });
    expect(kurz(ruhe(m))).toEqual([UNBEKANNT, UNBEKANNT]);
  });

  it("zweiter Abschnitt noch offen: danach sichtbar unbekannt, davor gerechnet", () => {
    const offen = { start: "18:00", startAm: um("04", "17:00") };
    for (const erfassung of [rand, { ...rand, "p_2|2026-12-04": ist("08:00", "12:00") }]) {
      const l = ruhe(betrieb({ erfassung, einstempeln: { "p_2|2026-12-04": stempel("04", offen) } }));
      expect(kurz(l)).toEqual([[18, false], UNBEKANNT]);
      expect(l[1].nach).toBeNull();
      expect(l[1].befund.text).toContain("04.12.");
    }
  });

  it("ohne lesbaren Beginn: davor und danach unbekannt", () => {
    const m = betrieb({ erfassung: rand, einstempeln: { "p_2|2026-12-04": { abschnitt2: { start: "18:00" } } } });
    expect(kurz(ruhe(m))).toEqual([UNBEKANNT, UNBEKANNT]);
  });

  it("zweiter Abschnitt über die Umstellungsnacht: wirklich verstrichene Zeit", () => {
    const m = betrieb({ erfassung: {
      "p_2|2027-03-27": ist("12:00", "16:00", { zweiterAbschnitt: { start: "20:00", ende: "03:00" } }),
      "p_2|2027-03-28": ist("12:00", "16:00") } });
    /* 03:00 Sommerzeit = 01:00 UTC; 12:00 Sommerzeit = 10:00 UTC. */
    expect(ruhe(m, "2027-03")).toMatchObject([{ nach: "2027-03-28T01:00:00.000Z", stunden: 9, unterschritten: true }]);
  });

  it("geteilter Tag des Vormonats zählt nur, wenn er in den Monat reicht", () => {
    const folge = { "p_2|2026-12-01": ist("06:00", "14:00") };
    const tag = (ende) => betrieb({ erfassung: { ...folge, "p_2|2026-11-30": ist("08:00", "12:00", { zweiterAbschnitt: { start: "18:00", ende } }) } });
    expect(ruhe(tag("22:00"))).toEqual([]);
    expect(kurz(ruhe(tag("01:00")))).toEqual([[5, true]]);
  });

  it("ohne geteilte Tage unverändert", () => {
    const m = betrieb({ erfassung: rand });
    expect(ruhe(m)).toEqual([{ nach: um("03", "13:00"), vor: um("05", "05:00"), bewertbar: true, stunden: 40, noetigStunden: 11,
      unterschritten: false, hinweis: "Nur die Grundregel; Ausnahmen werden nicht unterstellt und nicht bewertet." }]);
  });
});
