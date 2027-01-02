/* Abwesenheit außerhalb der Beschäftigung: Hinweis, keine Sperre. Bekannte Herkunft: Abgelaufenes belegt keinen Platz.
   Alles synthetisch. */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { beschaeftigungHinweis, eintragHinweis, abwesenheitHinweis, genehmigungVeraltet } from "../src/lib/veraltet.js";
import * as SCH from "../server/lib/schutz.mjs";

const START = new Date("2099-05-10T10:00:00Z").getTime();
beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(START); });
afterAll(() => { vi.useRealTimers(); });

const p = { id: "a", vorname: "Va", nachname: "Na", eintritt: "2099-03-01", austritt: "2099-08-31" };
const m = { personen: [p], abwesenheiten: [] };

describe("Abwesenheit außerhalb der Beschäftigung", () => {
  it.each([
    ["ganz davor", "2099-02-01", "2099-02-03", /liegt vor dem Eintritt am 01\.03\.2099/],
    ["über den Eintritt", "2099-02-27", "2099-03-03", /beginnt vor dem Eintritt/],
    ["über den Austritt", "2099-08-30", "2099-09-02", /reicht bis nach dem Austritt am 31\.08\.2099/],
    ["ganz danach", "2099-09-01", "2099-09-02", /liegt nach dem Austritt/],
    ["beides", "2099-02-01", "2099-09-02", /Eintritt.* und .*Austritt/],
  ])("%s", (_n, von, bis, satz) => { expect(beschaeftigungHinweis(p, von, bis)).toMatch(satz); });

  it("innerhalb (Randtage) oder ohne Daten: kein Hinweis", () => {
    expect(beschaeftigungHinweis(p, "2099-03-01", "2099-08-31")).toBeNull();
    expect(beschaeftigungHinweis({ eintritt: null, austritt: null }, "2099-01-01", "2099-01-02")).toBeNull();
    expect(beschaeftigungHinweis(p, "", "2099-01-02")).toBeNull();
  });

  it("Eintragen und Genehmigen nennen ihn, gesperrt wird nicht zusätzlich", () => {
    expect(eintragHinweis(m, ["a"], "urlaub", "2099-02-01", "2099-02-02")).toMatch(/Va Na: .*vor dem Eintritt[\s\S]*Trotzdem eintragen\?/);
    const antrag = { typ: "abwesenheit", personId: "a", art: "urlaub", von: "2099-02-27", bis: "2099-03-03" };
    expect(genehmigungVeraltet(m, antrag)).toBeNull();
    expect(abwesenheitHinweis(m, antrag)).toMatch(/vor dem Eintritt[\s\S]*Trotzdem genehmigen\?/);
  });
});

describe("bekannte Herkunft: abgelaufene Einträge fremder Anker", () => {
  it("werden beim Vermerken entfernt, gültige bleiben", () => {
    const merken = (n) => SCH.betreiberHerkunftMerken(`a:${n}`, { anker: `anker-${n}`, konten: [`k-${n}`] });
    SCH.betreiberHerkunftWiderrufen();
    merken("alt1"); merken("alt2");
    vi.setSystemTime(START + 86400000);
    merken("jung");
    vi.setSystemTime(START + SCH.BETREIBER_HERKUNFT.tage * 86400000 + 1000);
    merken("neu");
    /* Der Widerruf ohne Liste zählt die vorhandenen Einträge: „jung“ und „neu“. */
    expect(SCH.betreiberHerkunftWiderrufen()).toBe(2);
  });
});
