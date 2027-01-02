/* ==========================================================================
   Gutschrift bezahlter Abwesenheit — IST-STAND, KEINE Sollvorgabe.

   Hält mit von Hand gerechneten Werten fest, wie Soll, Ist und Urlaubskonto
   heute rechnen: (a) ohne Schichtfolge, (b) mit Schichtfolge am Werktags-
   Feiertag. Wer die Regel ändert, ändert diese Erwartungswerte bewusst mit.
   Abschnitt (b) ist seit dem 15.12.2026 entschieden (Betreiberentscheidung,
   Begründung dort); Abschnitt (a) ist unverändert.

   Mai 2026, Hessen: 21 Werktage (Mo–Fr), davon Feiertage 1. (Fr), 14. (Do)
   und 25. (Mo) → 18 Solltage · 8 h = 144 h (ohne Schichtfolge). Fronleichnam
   liegt im Juni. Mit Schichtfolge rechnet das Soll nach der Folge (Abschnitt b).
   Dienst F: 06:00–14:30, 30 min Pause = 8 h.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { leererMandant } from "../src/lib/mandant-anlage.js";
import { sollStunden, istStunden, urlaubskonto, personTag } from "../src/lib/fachlogik.js";

const MAI = "2026-05";

function betrieb({ person = {}, abwesenheiten = [], abweichungen = {} } = {}) {
  const m = leererMandant("Erfunden", "sonstige");
  m.dienstarten = [{ ...m.dienstarten[0], id: "F", start: "06:00", ende: "14:30", pause: 30 }];
  /* Schichtfolge: jeden Tag Früh — auch an Feiertagen und am Wochenende. */
  m.zyklus = { tage: ["F"] };
  m.anker = "2026-01-05";
  const p = { id: "p1", vorname: "Erfundene", nachname: "Person", eintritt: "2026-01-01", wochenstunden: 40,
    urlaubsanspruch: 30, urlaubsuebertrag: 0, stundenuebertrag: 0, imSchichtdienst: true,
    bereich: m.einheiten[0].id, zugehoerigkeit: [{ ab: "2026-01-01", einheitId: m.einheiten[0].id }], ...person };
  m.personen = [p];
  m.abwesenheiten = abwesenheiten.map(([art, von, bis], i) => ({ id: `a${i}`, personId: "p1", art, von, bis }));
  m.abweichungen = Object.fromEntries(Object.entries(abweichungen).map(([d, id]) => [`p1|${d}`, id]));
  return { m, p };
}
const werte = ({ m, p }) => ({ soll: sollStunden(m, p, MAI), gutgeschrieben: istStunden(m, p, MAI).gutgeschrieben,
  ist: istStunden(m, p, MAI).gesamt, urlaubstage: urlaubskonto(m, p, 2026).genommen });

/* Woche Mo 4.5.–Fr 8.5., ohne Feiertag. */
const WOCHE = ["2026-05-04", "2026-05-05", "2026-05-06", "2026-05-07", "2026-05-08"];
const EINGETEILT = Object.fromEntries(WOCHE.map((d) => [d, "F"]));
const OHNE_FOLGE = [["Geschäftszimmer", { imSchichtdienst: false }], ["Springer", { springer: true }]];

describe("(a) ohne Schichtfolge: bezahlte Abwesenheit wird nicht gutgeschrieben", () => {
  for (const [name, person] of OHNE_FOLGE) {
    it.each(["urlaub", "krank"])(`${name}, %s Mo–Fr: Soll bleibt 144 h, Gutschrift 0 h`, (art) => {
      const x = betrieb({ person, abwesenheiten: [[art, "2026-05-04", "2026-05-08"]] });
      expect(personTag(x.m, x.p, "2026-05-04").plan).toBeNull();
      expect(werte(x)).toEqual({ soll: 144, gutgeschrieben: 0, ist: 0, urlaubstage: art === "urlaub" ? 5 : 0 });
    });
    it.each(["urlaub", "krank"])(`${name}, %s auf ausdrücklich eingeteilten Diensten: die 40 h fallen ersatzlos weg`, (art) => {
      expect(werte(betrieb({ person, abweichungen: EINGETEILT })).ist).toBe(40);
      const x = betrieb({ person, abweichungen: EINGETEILT, abwesenheiten: [[art, "2026-05-04", "2026-05-08"]] });
      expect(werte(x)).toEqual({ soll: 144, gutgeschrieben: 0, ist: 0, urlaubstage: art === "urlaub" ? 5 : 0 });
    });
  }
});

describe("Urlaubskonto ohne Schichtfolge: es zählt die Folge der Einheit, ohne Einheit oder Zyklus nichts", () => {
  const eine = [["urlaub", "2026-05-04", "2026-05-08"]];
  it("in einer Einheit mit Folge (auch Geschäftszimmer/Springer): 5 Tage, trotz fehlender Gutschrift", () => {
    expect(werte(betrieb({ person: { imSchichtdienst: false }, abwesenheiten: eine })).urlaubstage).toBe(5);
  });
  it("ohne Einheit: 0 Tage, der Urlaub kostet keinen Anspruch", () => {
    const x = betrieb({ person: { bereich: null, zugehoerigkeit: [] }, abwesenheiten: eine });
    expect(urlaubskonto(x.m, x.p, 2026)).toMatchObject({ genommen: 0, rest: 30 });
  });
  it("Betrieb ohne Zyklus: 0 Tage, Gutschrift 0 h, Soll 144 h", () => {
    const x = betrieb({ abwesenheiten: eine });
    x.m.zyklus = { tage: [] };
    expect(werte(x)).toEqual({ soll: 144, gutgeschrieben: 0, ist: 0, urlaubstage: 0 });
  });
});

/* Soll seit der Betreiberentscheidung „Monatssoll nach Arbeitszeit- und Schichtmodell“ (server/lib/monatssoll.mjs) bewusst geändert:
   Die Folge sieht jeden Tag einen Dienst vor (7 Arbeitstage je Woche) ⇒ Tagessoll 40 h / 7; 31 Tage ohne die drei Feiertage
   (1., 14., 25.5.) = 28 Tage · 40/7 = 160 h (bisher 18 Werktage Mo–Fr · 8 h = 144 h).

   Gutschrift seit der Betreiberentscheidung vom 15.12.2026 bewusst geändert („Abwesenheitsgutschrift mit dem gemeinsamen
   Arbeitszeitmodell vereinheitlichen; keine Doppelgutschriften; Feiertag: Soll entfällt bzw. Gutschrift in Höhe des Tagessolls,
   nicht doppelt“): Die Gutschrift ist das Tagessoll des Tags (gutschriftTag, monatssoll.mjs), nicht mehr pauschal 8 h
   (Wochenstunden / 5) je Diensttag der Folge.
   - Feiertag 14.5.: Das Soll des Tags ist schon entfallen ⇒ Gutschrift 0 h (bisher 8 h zusätzlich zum Sollabzug = doppelt).
     Erwartung geändert: gutgeschrieben 8 → 0, Ist 248 → 240.
   - Gewöhnlicher Diensttag 13.5.: Gutschrift = Tagessoll 40 h / 7 = 5,71 h (bisher 8 h). Erwartung geändert: gutgeschrieben
     8 → 5,71, Ist 248 → 245,71. Das Konto bleibt durch den Urlaubstag unverändert (Soll des Tags = Gutschrift). */
describe("(b) mit Schichtfolge am Werktags-Feiertag (14.5.): das Soll entfällt, keine Gutschrift dazu", () => {
  it.each([["urlaub", 0], ["krank", 0]])("%s: Soll ohne den Tag (160 h), keine Gutschrift (nicht doppelt), Urlaubstage %i", (art, tage) => {
    const x = betrieb({ abwesenheiten: [[art, "2026-05-14", "2026-05-14"]] });
    /* 30 Dienste geleistet (240 h), am Feiertag weder Soll noch Gutschrift. */
    expect(werte(x)).toEqual({ soll: 160, gutgeschrieben: 0, ist: 240, urlaubstage: tage });
  });
  it("Vergleich: gearbeiteter Feiertag — gleiches Soll, die geleisteten 8 h zählen", () => {
    expect(werte(betrieb())).toEqual({ soll: 160, gutgeschrieben: 0, ist: 248, urlaubstage: 0 });
  });
  it("Vergleich: Urlaub an einem gewöhnlichen Werktag (13.5.) — Gutschrift in Höhe des Tagessolls und 1 Urlaubstag", () => {
    const x = betrieb({ abwesenheiten: [["urlaub", "2026-05-13", "2026-05-13"]] });
    expect(werte(x)).toEqual({ soll: 160, gutgeschrieben: 5.71, ist: 245.71, urlaubstage: 1 });
  });
});
