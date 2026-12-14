/* ==========================================================================
   „Plan verbessern“ in großen Betrieben: Aufwandsanmeldung und wahre Rückmeldung (nur synthetische Daten).

   G1  Kleine Betriebe rechnen wie bisher (Verbrauch und Liste festgehalten).
   G2  Große Betriebe: Vorschläge entstehen, und jeder vorgeschlagene lässt sich am Server nachrechnen (übernehmen).
   G3  Wo die Grenze bleibt: nichts erfunden, offene Konflikte gezählt, sonst `aufwand`.
   G4  Texte: ohne Änderungsliste nie „keine Verbesserung“, wenn nicht alles geprüft wurde (Oberfläche und Gutachten).

   Aufruf: npx vitest run pruefungen/intelligence-planer-verbessern-grossbetrieb.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { planVerbessern, verbesserungNachrechnen } from "../server/lib/engine/planer-verbessern.mjs";
import { verbesserungText } from "../server/lib/intelligence/funktionen/gutachten.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { addDays } from "../server/lib/regelwerk.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { verbessernLeerText, VERBESSERN_TEXTE } from "../src/komponenten/planer-verbessern.jsx";

vi.setConfig({ testTimeout: 180000 });
const YM = "2026-12", HEUTE = "2026-12-01";
beforeAll(() => { vi.useFakeTimers({ now: new Date("2026-11-20T10:00:00Z"), toFake: ["Date"] }); });
afterAll(() => { vi.useRealTimers(); });

/** n Personen, Dienste F/S/N ohne Bedarf; `konflikte` Ruhezeitkonflikte (S am Vortag, F am Tag) an verschiedenen Tagen. */
function betrieb(n, konflikte = 3, ruhezeit = 11) {
  const m = baueLeerenBetrieb({ name: "Testbetrieb Groesse", branche: "pflege", email: "test@example.org", land: "HE", raum: "r-test" }).mandanten[0];
  const e = m.einheiten[0].id;
  m.einstellungen.ruhezeit = ruhezeit;
  m.personen = Array.from({ length: n }, (_, i) => ({ id: `tp-${1000 + i}`, vorname: "Test", nachname: `Person${i}`, geburtstag: "1980-05-05", eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: e, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [] }));
  for (let i = 0; i < konflikte; i++) {
    const d = addDays(`${YM}-07`, i * 7);
    m.abweichungen[`tp-${1000 + i}|${addDays(d, -1)}`] = "S";
    m.abweichungen[`tp-${1000 + i}|${d}`] = "F";
  }
  return m;
}
const lauf = (n, k, r) => { const m = betrieb(n, k, r); return { m, r: planVerbessern(m, YM, { heute: HEUTE }) }; };
const ohneWirkung = (l) => l.map(({ wirkung, ...x }) => x);
const nachrechnen = (m, r) => verbesserungNachrechnen(m, YM, ohneWirkung(r.aenderungen), { heute: HEUTE });

describe("G1: kleine Betriebe unverändert", () => {
  it("100 Personen: Verbrauch und Ergebnis wie vor der Änderung (pauschale Anmeldung mit Gesetzesstand)", () => {
    const { r } = lauf(100);
    expect([r.ok, r.aenderungen.length, r.konflikte, r.ungeprueft, r.aufwand.verbraucht]).toEqual([true, 1, 3, 2, 871653]);
  });
});

describe("G2: große Betriebe erhalten übernehmbare Vorschläge", () => {
  it.each([180, 250, 300])("%i Personen: mindestens eine Änderung, am Server nachrechenbar", (n) => {
    const { m, r } = lauf(n);
    expect(r.ok).toBe(true);
    expect(r.aenderungen.length).toBeGreaterThan(0);
    expect(r.aufwand.verbraucht).toBeLessThanOrEqual(r.aufwand.grenze);
    expect(r.aenderungen.length + r.ungeprueft + r.unveraendert + r.mitgeloest).toBe(r.konflikte);
    expect(nachrechnen(m, r)).toMatchObject({ ok: true });
  });
  it("Ruhezeit über 11 h: der eigene Gesetzesstand wird mit angemeldet (200 Personen: nichts geprüft, nichts behauptet)", () => {
    const { r } = lauf(200, 3, 12);
    expect(r).toMatchObject({ ok: true, aenderungen: [], konflikte: 3, ungeprueft: 3 });
    expect(r.aufwand.ausgeschoepft).toBe(true);
  });
});

describe("G3: die verbleibende Grenze", () => {
  it("450 Personen: Konflikte gezählt, keiner geprüft, keine Änderung", () => {
    const { r } = lauf(450);
    expect(r).toMatchObject({ ok: true, aenderungen: [], konflikte: 3, ungeprueft: 3 });
    expect(r.aufwand.ausgeschoepft).toBe(true);
  });
  it("600 Personen: aufwand", () => {
    expect(lauf(600).r).toMatchObject({ ok: false, grund: "aufwand" });
  });
});

describe("G4: wahre Rückmeldung ohne Änderungsliste", () => {
  it("nichts geprüft, teilweise geprüft, Grenze im zweiten Durchgang, alles geprüft", () => {
    expect(verbessernLeerText({ konflikte: 3, ungeprueft: 3, konflikteAbgeschnitten: 0 })).toContain("Keiner der 3 gefundenen Konflikte wurde geprüft");
    expect(verbessernLeerText({ konflikte: 7, ungeprueft: 2, konflikteAbgeschnitten: 1 })).toContain("3 von 7 gefundenen Konflikten wurden nicht geprüft");
    expect(verbessernLeerText({ konflikte: 2, ungeprueft: 0, aufwand: { ausgeschoepft: true } })).toContain("an der Rechengrenze beendet");
    for (const d of [{ konflikte: 0, ungeprueft: 0, aufwand: { ausgeschoepft: false } }, {}]) expect(verbessernLeerText(d)).toBe(VERBESSERN_TEXTE.keiner);
  });
  it("Gutachten: „findet keine Änderung“ nur nach vollständiger Prüfung", () => {
    const m = betrieb(5, 1);
    const satz = (mehr) => mitTagesdatum(HEUTE, () => verbesserungText(m, YM, { aenderungen: [], ungeprueft: 0, konflikteAbgeschnitten: 0, aufwand: { ausgeschoepft: false }, ...mehr })).saetze.join(" ");
    expect(satz({})).toContain("findet keine Änderung");
    expect(satz({ ungeprueft: 1 })).not.toContain("findet keine Änderung");
    expect(satz({ ungeprueft: 1 })).toContain("hat aber nicht alles geprüft");
  });
});
