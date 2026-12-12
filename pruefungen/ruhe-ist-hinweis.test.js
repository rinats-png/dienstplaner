/* Ruhezeit-Hinweis der Leitung aus den erfassten Zeiten (12.12.2026): nicht sperrend, unbestätigt ausdrücklich „vorläufig“. */
import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ruheHinweiseIst } from "../src/lib/ruhe-ist.js";
import { RuheHinweise } from "../src/ansichten/korrekturoffene.jsx";
import { StempelBefunde } from "../src/ansichten/korrekturen.jsx";

const person = (extra = {}) => ({ id: "a1", vorname: "Ada", nachname: "Probe", rolle: "mitarbeiter", bereich: "e1", eintritt: "2020-01-01",
  geburtstag: "1988-03-03", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const betrieb = (teil = {}) => ({ id: "m1", einheiten: [{ id: "e1", name: "Einheit 1" }], personen: [person()], abwesenheiten: [], abweichungen: {},
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, { id: "R", name: "Ruf", start: "18:00", ende: "06:00", form: "ruf" }],
  einstellungen: {}, erfassung: {}, einstempeln: {}, ...teil });
const spaet = (bestaetigt) => ({ start: "05:58", ende: "20:30", bestaetigt });
const laeuft = { "a1|2026-11-10": { start: "05:55" } };
const liste = (m) => ruheHinweiseIst(m, "2026-11", "2026-11-10");

describe("Ruhezeit aus den erfassten Zeiten", () => {
  it("langer Dienst zur Prüfung und laufender Frühdienst: 9 h 25, vorläufig", () => {
    const m = betrieb({ erfassung: { "a1|2026-11-09": spaet(false) }, einstempeln: laeuft });
    expect(liste(m)).toMatchObject([{ personId: "a1", vorTag: "2026-11-09", tag: "2026-11-10", bis: "20:30", ab: "05:55", vorlaeufig: true }]);
    expect(liste(m)[0].stunden).toBeCloseTo(9 + 25 / 60, 5);
    const vorher = JSON.stringify(m);
    const html = renderToStaticMarkup(React.createElement(RuheHinweise, { sitz: { mandant: m }, ym: "2026-11" }));
    expect(html).toContain("9 h 25 min Ruhe");
    expect(html).toContain("vorläufig</");
    expect(JSON.stringify(m)).toBe(vorher);                                  // reine Anzeige
  });
  it("beide Zeiten bestätigt: ohne „vorläufig“; ab 11 Stunden kein Hinweis", () => {
    const m = betrieb({ erfassung: { "a1|2026-11-09": spaet(true), "a1|2026-11-10": { start: "06:00", ende: "14:00", bestaetigt: true } } });
    expect(liste(m)).toMatchObject([{ vorlaeufig: false }]);
    expect(liste(betrieb({ erfassung: { "a1|2026-11-09": spaet(true) }, einstempeln: { "a1|2026-11-10": { start: "07:30" } } }))).toEqual([]);
  });
  it("letzter Abschnitt zählt; offener zweiter Abschnitt wird nicht geraten", () => {
    const stempel = (ende2) => betrieb({ einstempeln: { "a1|2026-11-09": { start: "06:00", ende: "10:00", abschnitt2: { start: "16:00", ende: ende2 } }, ...laeuft } });
    expect(liste(stempel("21:00"))).toMatchObject([{ bis: "21:00" }]);
    expect(liste(stempel(undefined))).toEqual([]);
  });
  it("§ 5 Abs. 2: ohne Ausgleich Hinweis mit Grund, mit Ausgleich keiner; Jugendliche ohne Ausnahme", () => {
    const abs2 = { ruhezeitAusnahmeAbs2: { bereich: "krankenhaus", nachweis: "Klinik", am: "2026-10-01", von: "l" } };
    const zeiten = { "a1|2026-11-09": spaet(true), "a1|2026-11-10": { start: "07:00", ende: "14:00", bestaetigt: true } };   // 10,5 h
    const ohne = betrieb({ einstellungen: abs2, erfassung: zeiten });
    expect(liste(ohne)[0].abs2).toMatch(/Ausgleich offen/);
    const mit = betrieb({ einstellungen: abs2, erfassung: { ...zeiten, "a1|2026-11-13": { start: "06:00", ende: "14:00", bestaetigt: true } } });
    expect(liste(mit)).toEqual([]);
    expect(liste({ ...mit, personen: [person({ geburtstag: "2010-01-01" })] })).toMatchObject([{ abs2: null }]);
  });
  it("Rufbereitschaft ausgenommen; ohne Sicht auf die Ist-Zeiten kein Hinweis", () => {
    const m = betrieb({ erfassung: { "a1|2026-11-09": spaet(false) }, einstempeln: laeuft });
    expect(liste({ ...m, abweichungen: { "a1|2026-11-09": "R" } })).toEqual([]);
    expect(liste({ ...m, sichtIstDaten: { umfang: "keine" } })).toEqual([]);
    expect(liste({ ...m, sichtIstDaten: { umfang: "eigene", person: "andere" } })).toEqual([]);
  });
});

describe("„Ende fehlt“ nach der Korrektur", () => {
  const html = (ist) => renderToStaticMarkup(React.createElement(StempelBefunde, { ym: "2026-11",
    sitz: { mandant: betrieb({ einstempeln: { "a1|2026-11-09": { start: "05:58" } }, erfassung: ist ? { "a1|2026-11-09": ist } : {} }),
      person: { id: "l", rolle: "leitung" } } }));
  it("steht ohne Korrektur, verschwindet mit ihr", () => {
    expect(html(null)).toContain("Ende fehlt</");
    expect(html({ start: "05:58", ende: "14:00", bestaetigt: true, korrigiert: true })).not.toContain("Ende fehlt</");
  });
});
