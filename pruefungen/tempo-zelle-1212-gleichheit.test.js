/* Tempo „Zelle setzen“ 12.12.2026: Tageswerte je Person in pruefen nur einmal, Nachtdienste nur bis zur Schwelle, heute() je
   Minute einmal. Die Prüfsummen sind mit dem Stand VOR der Änderung (7d0e12c7) erzeugt; Daten rein synthetisch. */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createHash } from "node:crypto";
import { lastBestand } from "../werkzeug/wp48-lastdaten.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { nachtTageImJahr } from "../server/lib/engine/plan.mjs";
import { heute, mitTagesdatum } from "../server/lib/engine/zeit.mjs";

afterEach(() => vi.useRealTimers());

const summe = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 16);
/* Vorsorge frisch / lange her, Sicht ohne Rohdaten, Einschränkungen. */
function betrieb() {
  const m = lastBestand(60, 3).mandanten[0];
  const [a, b, c, d] = m.personen.filter((p) => p.imSchichtdienst !== false);
  a.nachtvorsorge = "2026-10-01";
  b.nachtvorsorge = "2020-01-01";
  c.sichtbereich = "bereich";
  d.einschraenkungen = { keineNacht: true, maxDiensteWoche: 3 };
  return m;
}

describe("Tempo Zelle 1212: gleiche Ergebnisse", () => {
  it.each([
    /* Nach W5-A (ff0f248e1) setzt werkzeug/wp48-messung.mjs "-" statt "frei" (10 abwesend + 3 folge Fehlalarme im
       November entfernt; Dezember/Januar unverändert 256).
       Nach W13B (#1099) entfernt befunde.mjs:650 den doppelten Satzpunkt nach fKurz(d) (75/62/67 Texte „..“ → „.“, sonst byte-gleich). */
    ["2026-11-01", "2026-11-30", 365, "c2e6fb370b2c56df"],
    ["2026-11-03", "2026-11-16", 279, "2a44685435ea4b07"],
    ["2026-12-28", "2027-01-10", 256, "27e3ae2f14a30d98"],
  ])("Planprüfung %s bis %s unverändert", (von, bis, anzahl, pruefsumme) => {
    /* Sollwerte vor der Arbeitszeitverteilung (12.12.2026): deren neue Befunde gehören nicht zum Vergleich. */
    const b = mitTagesdatum("2026-11-03", () => pruefen(betrieb(), von, bis)).filter((x) => x.art !== "arbeitszeitverteilung");
    expect([b.length, summe(b)]).toEqual([anzahl, pruefsumme]);
  });

  it("nachtTageImJahr: ohne Grenze wie bisher, mit Grenze höchstens bis dorthin", () => {
    const m = betrieb();
    const alle = m.personen.map((p) => nachtTageImJahr(m, p, 2026));
    expect(summe(alle)).toBe("eb02f0068b6b2204");
    for (const genug of [1, 48]) expect(m.personen.map((p) => nachtTageImJahr(m, p, 2026, genug))).toEqual(alle.map((n) => Math.min(n, genug)));
  });

  it("heute(): Tageswechsel in Europe/Berlin auch innerhalb aufeinanderfolgender Aufrufe", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    for (const [zeit, tag] of [["2026-12-12T22:59:00.000Z", "2026-12-12"], ["2026-12-12T22:59:59.999Z", "2026-12-12"],
      ["2026-12-12T23:00:00.000Z", "2026-12-13"], ["2026-06-30T21:59:59.999Z", "2026-06-30"], ["2026-06-30T22:00:00.000Z", "2026-07-01"],
      ["2026-12-12T22:59:59.999Z", "2026-12-12"]]) {
      vi.setSystemTime(new Date(zeit));
      expect(heute()).toBe(tag);
    }
  });
});
