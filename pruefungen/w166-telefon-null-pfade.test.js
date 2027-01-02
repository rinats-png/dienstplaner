/* ==========================================================================
   W166 (Analyse Null-Pfade, Muster W162): Wache gegen Abstürze am Telefon. Jede Kombination aus Reiter (heute, plan,
   anliegen, mehr), Ansicht (Liste, Woche, Monat) und Schnellfilter (alle, dienst, frei, nacht, we) rendert ohne Fehler,
   in den drei Sichten wie W162 (Beschäftigte, Betriebsrat mit Code an Person, Leitung/Rollenwähler) und für eine Person
   ohne Austritt, mit Austritt im Zeitraum und mit Austritt vor heute (alle Tage quelle "extern").
   Umschalter über einen Wrapper um React.useState gesetzt, sonst unverändert. Uhr fest 2026-09-29, Demo-Bestand.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";

const anfang = {};
vi.mock("react", async () => {
  const echt = await vi.importActual("react");
  const useState = (x) => echt.useState(typeof x === "string" && x in anfang ? anfang[x] : x);
  return { ...echt, default: { ...echt, useState }, useState };
});
const setze = (ansicht, schnell, monat) => {
  for (const k of Object.keys(anfang)) delete anfang[k];
  anfang.woche = ansicht;
  if (schnell) anfang.alle = schnell;
  if (monat) anfang["2026-09"] = monat;
};

let F, R, MOB, h, render;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-09-29T07:00:00Z"));
  F = await import("../src/lib/fachlogik.js");
  R = await import("../server/lib/rechte.mjs");
  MOB = await import("../src/ansichten/mobil.jsx");
  h = (await import("react")).createElement;
  render = (await import("react-dom/server")).renderToStaticMarkup;
});
afterAll(() => { vi.useRealTimers(); });
afterEach(() => { for (const k of Object.keys(anfang)) delete anfang[k]; });


/** Demo-Bestand; die Person hat 29. und 30.09. Dienst und keine Abwesenheit; optional Austritt. */
function lage({ austritt } = {}) {
  const roh = F.demobestand();
  const m0 = roh.mandanten[0];
  const ma = m0.personen.find((p) => p.rolle === "mitarbeiter" && p.status === "aktiv" && p.imSchichtdienst !== false);
  const dienst = m0.dienstarten[0].id;
  for (const d of ["2026-09-29", "2026-09-30"]) m0.abweichungen[`${ma.id}|${d}`] = dienst;
  m0.abwesenheiten = m0.abwesenheiten.filter((a) => a.personId !== ma.id);
  if (austritt) ma.austritt = austritt;
  const sicht = (rolle) => R.bestandFuerAntwort(JSON.parse(JSON.stringify(roh)), { rolle, person: ma.id, betrieb: 0 }).mandanten[0];
  return { ma, ansichten: [["Beschäftigte", sicht("mitarbeiter")], ["Betriebsrat (Code an Person)", sicht("betriebsrat")],
    ["Leitung/Rollenwähler", JSON.parse(JSON.stringify(m0))]] };
}
const zeige = (m, ma) => render(h(MOB.MPlan, { sitz: { rolle: "kunde", mandant: m, person: m.personen.find((p) => p.id === ma.id) },
  akt: new Proxy({}, { get: () => () => {} }), oeffnen() {} }));

const SICHTEN = 3;
describe("W166: Telefon ohne Absturz in allen Filtern, Ansichten und Sichten", () => {
  for (const aus of [undefined, "2026-10-15", "2026-09-01"]) {
    it(`Mein Plan, Austritt ${aus || "keiner"}: Liste mit jedem Filter, Woche und Monat`, () => {
      const { ma, ansichten } = lage({ austritt: aus });
      expect(ansichten.length).toBe(SICHTEN);
      for (const [name, m] of ansichten) {
        for (const [a, f] of [["liste", "alle"], ["liste", "dienst"], ["liste", "frei"], ["liste", "nacht"], ["liste", "we"],
          ["monat", null], ["woche", null]]) {
          setze(a, f, a === "monat" ? "2026-10" : null);
          expect(() => zeige(m, ma), `${name} ${a} ${f || ""}`).not.toThrow();
        }
      }
    });
  }
  for (const aus of [undefined, "2026-09-01"]) {
    it(`alle Reiter der Telefonschale, Austritt ${aus || "keiner"}`, () => {
      const { ma, ansichten } = lage({ austritt: aus });
      for (const [name, m] of ansichten) for (const tab of ["heute", "plan", "anliegen", "mehr"]) {
        setze("woche", null, null);
        const sitz = { rolle: "kunde", mandant: m, person: m.personen.find((p) => p.id === ma.id) };
        expect(() => render(h(MOB.MobilSchale, { sitz, akt: new Proxy({}, { get: () => () => {} }), startTab: tab,
          dialoge: null, hinweise: null, aufRechner() {} })), `${name} ${tab}`).not.toThrow();
      }
    });
  }
});
