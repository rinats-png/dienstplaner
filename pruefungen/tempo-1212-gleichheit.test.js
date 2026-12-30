/* Tempo 12.12.2026: drei Zwischenspeicher (n1, abdunkelnBis, ruheWarnungen) ändern keine Ergebnisse. Die Prüfsummen und
   Sollwerte unten sind mit dem Stand VOR der Änderung (34b5745c) erzeugt; Daten rein synthetisch. */
import { describe, it, expect, vi, afterAll } from "vitest";
import { createHash } from "node:crypto";
import { lastBestand } from "../werkzeug/wp48-lastdaten.mjs";
import { n1 } from "../server/lib/engine/textformat.mjs";
import { abdunkelnBis } from "../src/lib/abdunkeln.js";
import { ruheWarnungen } from "../src/lib/ruhewarnung.js";
import { pruefen } from "../src/lib/fachlogik.js";

vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-11-03T08:00:00Z"));
afterAll(() => vi.useRealTimers());

const summe = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 16);
const betrieb = (zweiter) => {
  const m = lastBestand(60, 3).mandanten[0];
  if (zweiter) m.dienstarten[0].zweiterAbschnitt = { start: "17:00", ende: "22:00" };
  return m;
};
const zellen = (m) => m.personen.flatMap((p) => Array.from({ length: 12 }, (_, i) =>
  ({ pid: p.id, d: `2026-11-${String(i + 1).padStart(2, "0")}`, wert: i % 3 ? "F" : "S" })));

describe("Tempo 1212: gleiche Ergebnisse", () => {
  it("n1 wie toLocaleString mit einer Nachkommastelle", () => {
    const werte = [0, -0, 0.05, 0.15, -0.25, 1, 10.949999, 1234.56, -98765.4321, 1e21, "3.25"];
    for (let i = -500; i <= 500; i++) werte.push(i / 20);
    for (const v of werte) expect(n1(v)).toBe(Number(v).toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
    for (const v of [null, undefined, "", NaN, Infinity, "x"]) expect(n1(v)).toBe("–");
  });
  it("abdunkelnBis: je Angabe derselbe Ton, auch beim zweiten Aufruf", () => {
    const aus = () => ["#1d4ed8", "#b03a0a", "#7c3aed", "#ffcc00", "#3D7A5A", "#ffffff", "rot"]
      .flatMap((f) => ["#d9e4e8", "#ffffff", "x"].flatMap((g) => [3, 4.5].map((k) => abdunkelnBis(f, g, k))));
    const erst = aus();
    expect(aus()).toEqual(erst);
    expect(summe(erst)).toBe("65e26c2229220620");
  });
  it("ruheWarnungen: Mehrfach-Einteilung mit zweitem Abschnitt unverändert; ohne zweiten Abschnitt leer", () => {
    const m = betrieb(true), w = ruheWarnungen(m, zellen(m));
    expect([w.length, summe(w)]).toEqual([180, "eb17820f4e07060a"]);
    const ohne = betrieb(false);
    expect(ruheWarnungen(ohne, zellen(ohne))).toEqual([]);
  });
  it("Planprüfung eines Monats unverändert (Befundtexte mit Zahlen)", () => {
    /* Sollwerte vor der Arbeitszeitverteilung (12.12.2026): deren neue Befunde gehören nicht zum Vergleich.
       Nach W5-A (ff0f248e1) setzt werkzeug/wp48-messung.mjs den Freistellungscode "-" statt "frei", wodurch 10
       fehlpositive `abwesend`- und 3 `folge`-Befunde entfallen.
       Nach W13B (#1099) entfernt befunde.mjs:650 den doppelten Satzpunkt nach fKurz(d) (60 Texte „..“ → „.“, sonst byte-gleich). */
    const b = pruefen(betrieb(true), "2026-11-01", "2026-11-30").filter((x) => x.art !== "arbeitszeitverteilung");
    expect([b.length, summe(b)]).toEqual([847, "80663a2a505757f1"]);
  });
});
