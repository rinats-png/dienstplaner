/* ==========================================================================
   Geteilter Dienst: Vorschläge und Warnungen für NEUE Einteilungen rechnen die Ruhezeit ab dem letzten Abschnitt
   (12.12.2026, § 5 Abs. 1 ArbZG). Ersatzkandidaten (engine/ersatzfakten.mjs), Folgenwarnung beim Einteilen
   (lib/planhilfen.js) und Selbstplanung (lib/selbstplanung.js). Auch die Einteilungsprüfung (fachpruefung.mjs) rechnet so;
   gesperrt werden dort nur neu geschriebene Einteilungen.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { ersatzKandidaten, ruheZuNachbarn } from "../server/lib/engine/ersatzfakten.mjs";
import { folgenPruefen } from "../src/lib/planhilfen.js";
import { ruhezeitVerletzt, darfSelbstEintragen } from "../src/lib/selbstplanung.js";
import { einteilungsBefunde } from "../server/lib/fachpruefung.mjs";

const G = { id: "GZ", name: "Geteilt", kurz: "GT", start: "06:00", ende: "10:00", pause: 0, zweiterAbschnitt: { start: "17:00", ende: "22:00" } };
const OHNE = { ...G, zweiterAbschnitt: null };
const F = { id: "FZ", name: "Früh", kurz: "FZ", start: "06:00", ende: "12:00", pause: 0 };
const VOR = "2026-12-08", TAG = "2026-12-09";
const p = { id: "p1", vorname: "V", nachname: "N", wochenstunden: 40, qualifikationen: [], bereich: "e1" };
const betrieb = (g = G, extra = {}) => ({
  personen: [p], einheiten: [{ id: "e1", name: "E1" }], dienstarten: [g, F], abwesenheiten: [], qualifikationen: [], anfragen: [],
  einstellungen: { maxFolge: 6 }, erfassung: {}, zuschlaege: [], abweichungen: { [`p1|${VOR}`]: g.id }, ...extra,
});

describe("Ersatzkandidaten", () => {
  it("Ruhezeit ab dem zweiten Abschnitt: 8 h statt 20 h; die Gegenrichtung zählt ab Beginn des ersten", () => {
    expect(ruheZuNachbarn(betrieb(), p, TAG, F)).toEqual({ vor: 480, kuerzeste: 480 });
    expect(ruheZuNachbarn(betrieb(OHNE), p, TAG, F)).toEqual({ vor: 1200, kuerzeste: 1200 });
    const spaet = { id: "S", start: "14:00", ende: "22:00" };
    expect(ruheZuNachbarn(betrieb(G, { abweichungen: { [`p1|${TAG}`]: "GZ" } }), p, VOR, spaet).kuerzeste).toBe(480);
  });
  it("wer dadurch unter 11 h läge, ist kein direkter Kandidat, sondern Near-Miss mit Spielraum", () => {
    const k = ersatzKandidaten(betrieb(), TAG, "FZ");
    expect(k.direkt).toEqual([]);
    expect(k.nahe).toMatchObject([{ personId: "p1", hinderung: "ruhezeitGesetz", spielraumMin: 180, ruheVorMin: 480 }]);
    expect(ersatzKandidaten(betrieb(OHNE), TAG, "FZ").direkt.map((x) => x.personId)).toEqual(["p1"]);
  });
});

describe("Warnung beim Einteilen und Selbstplanung", () => {
  it("Folgenprüfung nennt 8 h am Vortag als Gefahr", () => {
    const h = (m) => folgenPruefen(m, p, TAG, "FZ").hinweise.find((x) => /Vortag/.test(x.text));
    expect(h(betrieb())).toMatchObject({ art: "danger" });
    expect(h(betrieb()).text).toMatch(/Ruhezeit 8,0 h/);
    expect(h(betrieb(OHNE))).toMatchObject({ art: "info" });
  });
  it("Selbstplanung: Ruhezeit verletzt; die zweite Eintragung derselben Runde wird abgewiesen", () => {
    expect(ruhezeitVerletzt(betrieb(), G, F, VOR)).toBe(true);
    expect(ruhezeitVerletzt(betrieb(), OHNE, F, VOR)).toBe(false);
    const runde = { id: "r", monat: "2026-12", status: "offen", eintraege: [{ personId: "p1", datum: VOR, dienstId: "GZ" }] };
    const aus = darfSelbstEintragen(betrieb(G, { abweichungen: {} }), runde, "p1", TAG, "FZ");
    expect(aus).toMatchObject({ darf: false });
    expect(aus.grund).toMatch(/Ruhezeit/);
  });
});

describe("Einteilungsprüfung (kann Speichern sperren)", () => {
  const befunde = (m, da, tag) => einteilungsBefunde(m, p, da, tag, { heute: VOR, dienstAm: (_, d) => (m.abweichungen[`p1|${d}`] || null) })
    .filter((x) => x.regel === "ruhezeitGesetz");
  it("Frühdienst nach geteiltem Dienst bis 22:00 ist ein Verstoß (8 h Ruhe); ohne zweiten Abschnitt nicht", () => {
    expect(befunde(betrieb(), F, TAG).map((x) => x.text)).toEqual([expect.stringMatching(/Ruhezeit 8,0 h/)]);
    expect(befunde(betrieb(OHNE), F, TAG)).toEqual([]);
  });
  it("Gegenrichtung: der geteilte Dienst vor einem schon eingeteilten Frühdienst", () => {
    const m = betrieb(G, { abweichungen: { [`p1|${TAG}`]: "FZ" } });
    expect(befunde(m, G, VOR)).toHaveLength(1);
    expect(befunde(m, OHNE, VOR)).toEqual([]);
  });
});
