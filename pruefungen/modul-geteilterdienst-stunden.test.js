/* ==========================================================================
   E-6 / D-1 — Arbeitszeit geteilter Dienste: beide Abschnitte zählen

   Befund (docs/acc45/E6-MODULSTAND.md, D-1): dauer() rechnete nur start–ende
   der Dienstart, also nur den ersten Abschnitt. Plan-, Ist- (ohne Stempel),
   Konto-, Lohn- und Wochenstunden sowie die Tageshöchstarbeitszeit waren bei
   geteilten Diensten zu niedrig.

   Soll: dauer()/dauerAm() zählen den zweiten Abschnitt mit; die Pause wird
   einmal abgezogen. Unverändert bleiben brutto() und fenster() (Pausenpflicht
   § 4 und Ruhezeit § 5 des Kerns; die Ruhezeit ab Ende des zweiten
   Abschnitts meldet das Modul, modul-geteilterdienst.mjs T1 a).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { dauer, dauerAm, brutto, bruttoAm, fenster, pauseGenuegt } from "../server/lib/regelwerk.mjs";
import { readFileSync } from "node:fs";
import { dauer as dauerSchutz, zweiterAbschnittLage } from "../server/lib/schutzpruefung.mjs";
import { istZeitFuer } from "../server/lib/istdaten.mjs";
import { geteilteZeiten, pruefeGeteiltenDienst, geteilterdienstBefunde } from "../server/lib/modul-geteilterdienst.mjs";
import { pruefeRegel } from "../server/lib/regelbaukasten.mjs";
import { branchenbestand } from "./hilfen/branchenbetrieb.mjs";

/* 06:00–10:00 und 15:00–19:00: acht Stunden Arbeit. */
const GET = { id: "G", name: "Geteilt", start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "15:00", ende: "19:00" } };
const EIN = { id: "F", name: "Früh", start: "06:00", ende: "14:00" };

describe("D-1: dauer() zählt beide Abschnitte", () => {
  it("zwei Abschnitte zu je vier Stunden ergeben acht Stunden (wie geteilteZeiten des Moduls)", () => {
    expect(dauer(GET)).toBe(8);
    expect(dauerSchutz(GET)).toBe(8);
    expect(dauer(GET)).toBe(geteilteZeiten(GET).arbeitH);
  });
  it("die Pause wird genau einmal abgezogen", () => {
    expect(dauer({ ...GET, pause: 30 })).toBe(7.5);
  });
  it("ein zweiter Abschnitt über Mitternacht zählt bis zu seinem Ende", () => {
    expect(dauer({ ...GET, zweiterAbschnitt: { start: "22:00", ende: "02:00" } })).toBe(8);
  });
  it("ohne zweiten Abschnitt, mit null oder unvollständiger Form: unverändert der erste Abschnitt", () => {
    expect(dauer(EIN)).toBe(8);
    expect(dauer({ ...EIN, zweiterAbschnitt: null })).toBe(8);
    expect(dauer({ ...GET, zweiterAbschnitt: { start: "15:00" } })).toBe(4);
    expect(dauer({ ...GET, zweiterAbschnitt: { start: "15:00", ende: "15:00" } })).toBe(4);
    expect(dauer({ ...GET, zweiterAbschnitt: { start: "x", ende: "19:00" } })).toBe(4);
    expect(dauer({ ...GET, zweiterAbschnitt: "15:00-19:00" })).toBe(4);
  });
});

describe("D-1: dauerAm() mit Sommerzeit je Abschnitt", () => {
  it("an einem gewöhnlichen Tag gleich dauer()", () => {
    expect(dauerAm("2026-11-03", GET)).toBe(8);
  });
  it("Zeitumstellung im zweiten Abschnitt: März −1 h, Oktober +1 h", () => {
    const nacht = { ...GET, start: "16:00", ende: "20:00", zweiterAbschnitt: { start: "23:00", ende: "05:00" } };
    expect(dauer(nacht)).toBe(10);
    expect(dauerAm("2026-03-28", nacht)).toBe(9);      // Nacht zum 29.03.: 02:00 → 03:00
    expect(dauerAm("2026-10-24", nacht)).toBe(11);     // Nacht zum 25.10.: 03:00 → 02:00
  });
});

describe("D-1: unverändert — Anwesenheit (Pausenpflicht) und Lage (Ruhezeit) des Kerns", () => {
  it("brutto() und bruttoAm() bleiben beim ersten Abschnitt", () => {
    expect(brutto(GET)).toBe(4);
    expect(bruttoAm("2026-11-03", GET)).toBe(4);
  });
  it("fenster() bleibt beim ersten Abschnitt (Ruhezeit ab Ende Abschnitt 2 meldet das Modul)", () => {
    expect(fenster("2026-11-03", GET)).toEqual(fenster("2026-11-03", { start: "06:00", ende: "10:00" }));
  });
  it("Pausenprüfung wie bisher: zwei Abschnitte zu je vier Stunden brauchen keine Pause", () => {
    expect(pauseGenuegt(GET)).toBe(true);
  });
});

describe("W10 L-9: ein ungültiger zweiter Abschnitt zählt nicht (dieselbe Regel wie pruefeGeteiltenDienst)", () => {
  const ungueltig = [
    ["überlappt den ersten (06–14 + 10–18)", { ...EIN, zweiterAbschnitt: { start: "10:00", ende: "18:00" } }],
    ["schließt ohne Lücke an (06–14 + 14–18)", { ...EIN, zweiterAbschnitt: { start: "14:00", ende: "18:00" } }],
    ["beide zusammen über 24 h (06–10 + 22–08)", { ...GET, zweiterAbschnitt: { start: "22:00", ende: "08:00" } }],
    ["fremdes Feld am Abschnitt", { ...GET, zweiterAbschnitt: { start: "15:00", ende: "19:00", x: 1 } }],
    ["erster Abschnitt ohne gültige Uhrzeit", { ...GET, start: "6:00" }],
  ];
  for (const [was, da] of ungueltig) {
    it(`${was}: pruefeGeteiltenDienst meldet, dauer zählt nur den ersten Abschnitt`, () => {
      expect(pruefeGeteiltenDienst(da)).toBeTruthy();
      expect(zweiterAbschnittLage(da)).toBeNull();
      expect(dauer(da)).toBe(dauer({ ...da, zweiterAbschnitt: null }));
    });
  }
  it("gültig ⇔ pruefeGeteiltenDienst ohne Meldung", () => {
    expect(pruefeGeteiltenDienst(GET)).toBeNull();
    expect(zweiterAbschnittLage(GET)).toEqual({ von: 900, bis: 1140 });
  });
  it("Befund bei wirkendem Modul: der ungültige Abschnitt wird genannt und zählt nicht (Hinweis, offen)", () => {
    const da = ungueltig[0][1];
    const m = { ...branchenbestand({ pakete: ["klinik"], branchenmodule: { geteilterdienst: { an: true } } }).mandanten[0], dienstarten: [da] };
    const b = geteilterdienstBefunde(m, da, "2026-11-03", { auswerten: pruefeRegel, person: {}, dienstAm: () => null });
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ modul: "geteilterdienst", stufe: "hinweis", offen: true });
    expect(b[0].text).toMatch(/zählt nicht/);
    /* ohne wirkendes Modul (W13 M-1): derselbe Hinweis, der ungültige Abschnitt zählt auch dann nicht */
    const aus = { ...m, einstellungen: { ...m.einstellungen, branchenmodule: {} } };
    const ba = geteilterdienstBefunde(aus, da, "2026-11-03", { auswerten: pruefeRegel, person: {}, dienstAm: () => null });
    expect(ba).toHaveLength(1);
    expect(ba[0]).toMatchObject({ stufe: "hinweis", offen: true });
    expect(ba[0].text).toMatch(/zählt nicht/);
  });
});

describe("W10 L-10: keine zweite Dauerrechnung für geteilte Dienste in src/lib/fachlogik.js", () => {
  it("geteilteDauer gibt es nicht mehr (dauer zählt beide Abschnitte)", () => {
    const q = readFileSync(new URL("../src/lib/fachlogik.js", import.meta.url), "utf8");
    expect(q).not.toMatch(/geteilteDauer/);
  });
});

describe("D-1: Ist ohne Stempel (Konto, Auswertung, Lohn) folgt der Plandauer beider Abschnitte", () => {
  it("istZeitFuer ohne Erfassung: acht Stunden", () => {
    const m = { erfassung: {} };
    expect(istZeitFuer(m, { id: "a1" }, "2026-11-03", GET).std).toBe(8);
  });
});
