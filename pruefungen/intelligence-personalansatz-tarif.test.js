/* ==========================================================================
   F10/F14 nur im Enterprise-Tarif: Merkmal `sichtPersonalansatz` in der Antwort der Leitung, Anzeige nur damit, und es
   wandert beim Speichern (voll und über den Teilweg) nie in den Bestand. Fester Tag.

   Aufruf: npx vitest run pruefungen/intelligence-personalansatz-tarif.test.js
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { bestandFuerAntwort, zusammenfuehren, abgeleiteteEntfernen } from "../server/lib/rechte.mjs";
import { NUR_SERVER } from "../server/lib/teilweg.mjs";
import { Belastbarkeit } from "../src/ansichten/belastbarkeit.jsx";

beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-11-16T09:00:00Z")); });
afterAll(() => { vi.useRealTimers(); });

const ROLLEN = ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"];
const person = (rolle) => ({ id: `p-${rolle}`, vorname: "V", nachname: "N", rolle, bereich: "e1", wochenstunden: 38, qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const bestand = (tarif, extra = {}) => ({ version: 9, mandanten: [{ id: "m1", name: "Haus", bundesland: "HB", tarif,
  einheiten: [{ id: "e1", name: "Station" }], qualifikationen: [], dienstarten: [], personen: ROLLEN.map(person), abweichungen: {},
  abwesenheiten: [], anfragen: [], einstellungen: { ruhezeit: 11, maxFolge: 6 }, ...extra }] });
const sitzung = (rolle) => ({ rolle, person: `p-${rolle}`, betrieb: "m1", mandant: 0 });
const sicht = (tarif, rolle, extra) => bestandFuerAntwort(bestand(tarif, extra), sitzung(rolle)).mandanten[0];

describe("Merkmal in der Antwort", () => {
  it("Tarif mit: nur die Leitung bekommt es, ohne weitere Angaben", () => {
    const l = sicht("enterprise", "leitung");
    expect(l.sichtPersonalansatz).toBe(true);
    const { sichtPersonalansatz: _s, ...rest } = l;
    expect(rest).toEqual({ ...sicht("pro", "leitung"), tarif: "enterprise" });
    for (const rolle of ROLLEN.slice(1)) expect(sicht("enterprise", rolle), rolle).not.toHaveProperty("sichtPersonalansatz");
  });

  it("Tarif ohne: das Feld fehlt ganz", () => {
    for (const tarif of ["basis", "pro", undefined]) expect(sicht(tarif, "leitung"), String(tarif)).not.toHaveProperty("sichtPersonalansatz");
  });

  it("maßgeblich ist der Tarif des laufenden Monats", () => {
    const verlauf = { tarifVerlauf: [{ ab: "2026-12", von_tarif: "pro", zu_tarif: "enterprise", datum: "2026-11-01", von: "x", zustimmung: "y" }] };
    expect(sicht("enterprise", "leitung", verlauf)).not.toHaveProperty("sichtPersonalansatz");
  });
});

describe("Speicherweg", () => {
  it("voller Schreibweg: das mitgeschickte Merkmal landet nie im Bestand", () => {
    for (const [tarif, rolle] of [["enterprise", "leitung"], ["basis", "leitung"], ["enterprise", "planer"]]) {
      const alt = bestand(tarif);
      const geschickt = structuredClone(bestandFuerAntwort(alt, sitzung(rolle)));
      geschickt.mandanten[0].sichtPersonalansatz = true;
      const neu = zusammenfuehren(alt, geschickt, sitzung(rolle));
      expect(neu.verweigert, `${tarif} ${rolle}`).toBeUndefined();
      expect(neu.mandanten[0]).not.toHaveProperty("sichtPersonalansatz");
    }
  });

  it("wird vor dem Zusammenführen entfernt; der Teilweg nimmt es nicht an", () => {
    expect(abgeleiteteEntfernen({ mandanten: [{ id: "m1", sichtPersonalansatz: true }] }).mandanten[0]).toEqual({ id: "m1" });
    expect(NUR_SERVER).toContain("sichtPersonalansatz");
  });
});

describe("Anzeige", () => {
  const html = (tarif) => {
    const mandant = sicht(tarif, "leitung");
    return renderToStaticMarkup(React.createElement(Belastbarkeit, { sitz: { mandant, person: person("leitung") }, akt: {}, oeffneTag: () => {} }));
  };

  it("Tarif mit: F10/F14 sichtbar; Tarif ohne: nur die bisherige Belastbarkeit", () => {
    expect(html("enterprise")).toContain("Personalansatz: Bedarf gegen Besetzung");
    expect(html("enterprise")).toContain("Was wäre, wenn?");
    const ohne = html("basis");
    expect(ohne).toContain("Belastbarkeit");
    expect(ohne).not.toMatch(/Personalansatz|Was wäre, wenn/);
  });
});
