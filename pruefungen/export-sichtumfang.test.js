/* Dateiausgaben der Abrechnungsdaten: Zeilen je Person nur für Personen, die auch die Tabelle zeigt (kontoSichtbar). */
import { describe, it, expect, vi } from "vitest";
const dateien = [];
vi.mock("../src/lib/download.js", () => ({ lade: (name, inhalt) => { dateien.push(inhalt); return true; } }));
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { aktionenAusgaben } from "../src/app/aktionen/ausgaben.js";
import { aktionenStammdaten } from "../src/app/aktionen/stammdaten.js";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";

const ym = heuteBerlin().slice(0, 7);
const person = (id, rolle, einheit, extra = {}) => ({ id, vorname: "V", nachname: `Name-${id}`, rolle, bereich: einheit,
  status: "aktiv", wochenstunden: 38.5, imSchichtdienst: true, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }],
  personalnummer: `PN-${id}`, stundenuebertrag: 7, zuschlaege: [], qualifikationen: [], ...extra });
const bestand = () => ({ version: 9, stand: 1, session: null, mandanten: [{
  id: "m1", name: "Haus", einheitLabel: "Team", einheiten: [{ id: "e1" }, { id: "e2" }, { id: "pool", pool: true }],
  qualifikationen: [], dienstarten: [{ id: "N", name: "Nacht", start: "22:00", ende: "06:00" }],
  zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] }, einstellungen: { bundesland: "NW" },
  zuschlaege: [{ id: "z1", name: "Nacht", art: "nacht", prozent: 25, aktiv: true }],
  personen: [person("s1", "subplaner", "e1"), person("a1", "mitarbeiter", "e1"), person("b1", "mitarbeiter", "e2"),
    person("sp1", "mitarbeiter", "pool", { springer: true }), person("l1", "leitung", "e2")],
  abweichungen: Object.fromEntries(["s1", "a1", "b1", "sp1"].map((p) => [`${p}|${ym}-03`, "N"])),
  erfassung: Object.fromEntries(["a1", "b1", "sp1"].map((p) => [`${p}|${ym}-03`, { start: "21:00", ende: "07:00", bestaetigt: true, grund: `Grund-${p}` }])),
  abwesenheiten: [], anfragen: [], nachrichten: [], einstempeln: {},
}] });

function ausgeben(rolle, id) {
  dateien.length = 0;
  const m = bestandFuerRolle(bestand(), { rolle, person: id, betrieb: 0 }).mandanten[0];
  const sitz = { rolle: "kunde", mandant: m, person: m.personen.find((p) => p.id === id), zugangRolle: rolle };
  const k = { sitz, ref: { current: { mandanten: [m], session: { mandantId: "m1", personId: id } } }, melde: () => {}, setAusgabe: () => {}, ym };
  globalThis.window = { confirm: () => true };
  aktionenAusgaben(k).exportZuschlaege(ym);
  const s = aktionenStammdaten(k);
  s.exportDATEV(ym);
  return { m, dateien: [...dateien] };
}

describe("Dateiausgaben im Sichtumfang der Tabelle", () => {
  it("Server: Personen außerhalb des Bereichs ohne Konto, Personalnummer und Erfassung", () => {
    const { m } = ausgeben("subplaner", "s1");
    for (const id of ["b1", "sp1", "l1"]) {
      const p = m.personen.find((x) => x.id === id);
      for (const f of ["personalnummer", "stundenuebertrag", "zuschlaege"]) expect(p).not.toHaveProperty(f);
    }
    expect(Object.keys(m.erfassung)).toEqual([`a1|${ym}-03`]);
  });

  it("Schichtverantwortung: nur eigene Person und eigener Bereich", () => {
    const { dateien: d } = ausgeben("subplaner", "s1");
    expect(d).toHaveLength(2);
    for (const inhalt of d) {
      expect(inhalt).toContain("Name-a1");
      for (const fremd of ["Name-b1", "Name-sp1", "Name-l1"]) expect(inhalt).not.toContain(fremd);
    }
  });

  it("Leitung: unverändert alle", () => {
    const { dateien: d } = ausgeben("leitung", "l1");
    for (const inhalt of d) for (const n of ["Name-a1", "Name-b1", "Name-sp1"]) expect(inhalt).toContain(n);
  });
});
