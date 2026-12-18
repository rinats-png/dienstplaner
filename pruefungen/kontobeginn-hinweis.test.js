/* ==========================================================================
   Ohne Kontobeginn rechnet das Stundenkonto ab dem 1. Januar (neuer Betrieb ohne Tag: rund −1.680 h). Wo der Saldo steht,
   sagt jetzt ein Hinweis das und ab wann gerechnet wird; die Leitung bekommt den Weg zum Eintragen. Geprüft mit der Sicht,
   die der Server der Rolle liefert. Die Rechnung bleibt unverändert. Nur erfundene Daten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";

const HEUTE = "2026-12-10", YM = "2026-12";
const akt = new Proxy({}, { get: () => () => undefined });
let MS, MO, PA, PE;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  MS = await import("../src/ansichten/meineschichten.jsx");
  MO = await import("../src/ansichten/mobil.jsx");
  PA = await import("../src/ansichten/personalakte.jsx");
  PE = await import("../src/ansichten/personal.jsx");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const person = (id, rolle, extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: rolle === "mitarbeiter" ? "e1" : "ALLE",
  status: "aktiv", eintritt: "2020-01-01", wochenstunden: 40, stundenuebertrag: 0, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const betrieb = (einst = {}, extra = {}) => ({ id: "m-a", name: "Haus", status: "aktiv", tarif: "pro", branche: "pflege", bundesland: "BE",
  einstellungen: { ruhezeit: 11, maxFolge: 6, ...einst }, einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }], standorte: [],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }], zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] }, anker: "2026-01-05", zyklusLaenge: 1,
  qualifikationen: [], kompetenzen: [], betriebsmittel: [], personen: [person("el", "leitung"), person("w1", "mitarbeiter", extra)],
  abweichungen: {}, erfassung: {}, einstempeln: {}, wuensche: [], anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [],
  abwesenheiten: [], freigaben: {}, bestaetigungen: [], protokoll: [] });
const sitz = (m, rolle, personId) => {
  const s = bestandFuerRolle({ version: 9, mandanten: [m] }, { rolle, person: personId, betrieb: 0 }).mandanten[0];
  return { rolle: "kunde", zugangRolle: rolle, mandant: s, person: s.personen.find((p) => p.id === personId) };
};
const eigen = (m) => sitz(m, "mitarbeiter", "w1"), leitung = (m) => sitz(m, "leitung", "el");
const VERMERK = 'data-vermerk="saldo-ohne-kontobeginn"';
const hinweis = (html) => {
  const i = html.indexOf(VERMERK);
  return i < 0 ? null : html.slice(i, i + 900).replace(/^[^>]*>/, "").replace(/<[^>]+>/g, "");
};
const seiten = {
  "Meine Schichten": (m) => h(MS.MeineSchichten, { sitz: eigen(m), akt, ym: YM }),
  "Telefon, Anliegen": (m) => h(MO.MAnliegen, { sitz: eigen(m), akt, oeffnen: () => {} }),
  "Personalakte": (m) => h(PA.Personalakte, { sitz: leitung(m), personId: "w1", ym: YM, akt, onClose: () => {} }),
  "Personal": (m) => h(PE.Personal, { sitz: leitung(m), ym: YM, akt, oeffnePerson: () => {} }),
};

describe("Hinweis am Saldo ohne Kontobeginn", () => {
  for (const [name, seite] of Object.entries(seiten)) {
    it(`${name}: ohne Kontobeginn mit Beginn der Rechnung, mit Kontobeginn keiner`, () => {
      const text = hinweis(renderToStaticMarkup(seite(betrieb())));
      expect(text).toContain("Kein Kontobeginn hinterlegt.");
      expect(text).toContain("ab dem 01.01.2026");
      expect(hinweis(renderToStaticMarkup(seite(betrieb({ kontobeginn: "2026-12-01" }))))).toBe(null);
    });
  }

  it("Beschäftigte erfahren, wer den Tag einträgt (ohne Knopf); die Leitung bekommt den Weg und den Knopf", () => {
    const b = hinweis(renderToStaticMarkup(seiten["Meine Schichten"](betrieb())));
    expect(b).toContain("Den Tag trägt die Organisationsleitung ein.");
    expect(b).not.toContain("Kontobeginn festlegen");
    for (const name of ["Personalakte", "Personal"]) {
      const l = hinweis(renderToStaticMarkup(seiten[name](betrieb())));
      expect(l).toContain("Betrieb → Standorte und Schalter → „Beginn der Stundenkonten“");
      expect(l).toContain("Kontobeginn festlegen");
    }
  });

  it("späterer Eintritt: gerechnet wird ab dem Eintritt", () => {
    const text = hinweis(renderToStaticMarkup(seiten["Meine Schichten"](betrieb({}, { eintritt: "2026-11-02" }))));
    expect(text).toContain("Gerechnet wird ab dem Eintritt am 02.11.2026");
  });
});
