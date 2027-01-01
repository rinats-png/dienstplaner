/* ==========================================================================
   TAUSCHANTRAG IN DEN ANTRÄGEN: KONFLIKTE BEIDER SEITEN VOR DER ENTSCHEIDUNG

   Die Planung genehmigte einen Tausch mit fester Gegenseite, ohne zu sehen, was er für die beiden bedeutet, und ohne dass ein
   harter Schutzbefund (Ruhezeit nach dem Arbeitszeitgesetz) ihn aufhielt — anders als beim Zuteilen in der Tauschbörse.
   Jetzt zeigt die Karte in den Anträgen die Befunde je Seite, „Genehmigen“ ist bei einem harten Befund gesperrt, und die
   Aktion prüft ihn selbst noch einmal („Warnen statt sperren“ bleibt für alle weicheren Befunde).

   Aufruf: npx vitest run pruefungen/tausch-konflikte-planung.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { tauschKonflikte } from "../src/lib/tausch-konflikte.js";
import { aktionenPlan } from "../src/app/aktionen/plan.js";
import { AntraegeGeteilt } from "../src/ansichten/antraegegeteilt.jsx";

beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2099-05-10T10:00:00Z")); });
afterAll(() => { vi.useRealTimers(); });

const TAG = "2099-05-14", VORTAG = "2099-05-13";
const person = (id, mehr = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle: "mitarbeiter", bereich: "e1", status: "aktiv",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [], wochenstunden: 40, ...mehr });
const antrag = (mehr = {}) => ({ id: "t", typ: "tausch", personId: "a", partnerId: "b", partnerAntwort: "zugestimmt", von: TAG, bis: TAG,
  status: "offen", dienstId: "F", interessenten: [], erstellt: "x", ...mehr });
/* a hat am TAG Früh, b Spät. Mit `spaetVortag` hatte b am Vortag Spät: nach dem Tausch begänne b um 6 Uhr, acht Stunden nach 22 Uhr. */
const betrieb = ({ spaetVortag = false, ...mehr } = {}) => ({ id: "m1", einheiten: [{ id: "e1", name: "WB" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30 }],
  zyklus: { tage: ["-"] }, anker: "2099-05-01", qualifikationen: [], personen: [person("a"), person("b"), person("l", { rolle: "leitung", bereich: "ALLE" })],
  abweichungen: { [`a|${TAG}`]: "F", [`b|${TAG}`]: "S", ...(spaetVortag ? { [`b|${VORTAG}`]: "S" } : {}) }, abwesenheiten: [], erfassung: {}, einstempeln: {},
  aenderungen: [], nachrichten: [], bestaetigungen: [], freigaben: {}, einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 }, anfragen: [antrag()], ...mehr });
const sitz = (m, id = "l") => ({ mandant: m, person: m.personen.find((p) => p.id === id), rolle: "leitung" });

describe("tauschKonflikte", () => {
  it("ohne Befund: keine Hinweise, keine Sperre", () => {
    const m = betrieb();
    expect(tauschKonflikte(m, m.anfragen[0])).toEqual({ hinweise: [], sperre: null });
  });
  it("Ruhezeit der Gegenseite nach dem Tausch: Sperre mit Namen der Person", () => {
    const m = betrieb({ spaetVortag: true });
    const r = tauschKonflikte(m, m.anfragen[0]);
    expect(r.sperre).toMatch(/^Vb Nb: /);
    expect(r.hinweise.map((x) => x.wer)).toEqual(["Vb Nb"]);
    expect(r.hinweise[0].dienst).toBe("Früh");
  });
  it("kein Tausch mit fester Gegenseite oder unbekannte Person: null", () => {
    const m = betrieb();
    expect(tauschKonflikte(m, antrag({ partnerId: null }))).toBeNull();
    expect(tauschKonflikte(m, antrag({ partnerId: "x" }))).toBeNull();
    expect(tauschKonflikte(m, { typ: "abwesenheit" })).toBeNull();
  });
});

describe("Anträge: Anzeige", () => {
  const zeige = (m) => renderToStaticMarkup(h(AntraegeGeteilt, { sitz: sitz(m), akt: {}, startFilter: "alle" }));
  it("harter Befund: Hinweis auf den Konflikt, Genehmigen gesperrt, Ablehnen frei", () => {
    const html = zeige(betrieb({ spaetVortag: true }));
    expect(html).toContain("Der Tausch ist nicht möglich: Vb Nb: ");
    expect(html).toContain("Vb Nb übernähme Früh: ");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*title="Ein harter Schutzbefund sperrt den Tausch"[^>]*>Genehmigen/);
    expect(html).toMatch(/<button(?![^>]*disabled)[^>]*>Ablehnen/);
  });
  it("ohne Befund und ohne Zustimmung der Gegenseite: kein Konfliktfeld", () => {
    expect(zeige(betrieb())).not.toContain("nicht möglich");
    expect(zeige(betrieb({ spaetVortag: true, anfragen: [antrag({ partnerAntwort: "offen" })] }))).not.toContain("übernähme");
    expect(zeige(betrieb({ spaetVortag: true, anfragen: [antrag({ status: "genehmigt" })] }))).not.toContain("übernähme");
  });
});

describe("Aktion entscheideAntrag", () => {
  function lauf(m, ja) {
    const k = { stand: m, melde: vi.fn(), wer: () => "Planung", sitz: sitz(m), ref: { current: { mandanten: [m], session: { mandantId: "m1" } } },
      mUpd: (fn) => { k.stand = fn(k.stand); }, akt: {} };
    aktionenPlan(k).entscheideAntrag("t", ja, "");
    return k;
  }
  it("harter Befund: nicht genehmigt, nichts geändert, Grund gemeldet", () => {
    const m = betrieb({ spaetVortag: true });
    const k = lauf(m, true);
    expect(k.stand).toBe(m);
    expect(k.melde.mock.calls[0][0]).toMatch(/^Nicht möglich: Vb Nb: .* Nichts geändert\.$/);
  });
  it("harter Befund: Ablehnen bleibt möglich", () => {
    const k = lauf(betrieb({ spaetVortag: true }), false);
    expect(k.stand.anfragen[0].status).toBe("abgelehnt");
  });
  it("ohne Befund: genehmigt, Dienste getauscht", () => {
    const k = lauf(betrieb(), true);
    expect(k.stand.anfragen[0].status).toBe("genehmigt");
    expect(k.stand.abweichungen[`a|${TAG}`]).toBe("S");
    expect(k.stand.abweichungen[`b|${TAG}`]).toBe("F");
  });
});
