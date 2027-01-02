/* ==========================================================================
   Geteilter Dienst: Vorschläge und Warnungen für NEUE Einteilungen rechnen die Ruhezeit ab dem letzten Abschnitt
   (12.12.2026, § 5 Abs. 1 ArbZG). Ersatzkandidaten (engine/ersatzfakten.mjs), Folgenwarnung beim Einteilen
   (lib/planhilfen.js) und Selbstplanung (lib/selbstplanung.js). Die Einteilungssperre (fachpruefung.mjs) ist bewusst
   NICHT geändert: ob sie beim geteilten Dienst sperrt, ist eine offene Betreiberentscheidung.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { ersatzKandidaten, ruheZuNachbarn } from "../server/lib/engine/ersatzfakten.mjs";
import { folgenPruefen } from "../src/lib/planhilfen.js";
import { ruhezeitVerletzt, darfSelbstEintragen } from "../src/lib/selbstplanung.js";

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
    expect(ruheZuNachbarn(betrieb(), p, TAG, F)).toEqual({ vor: 480, kuerzeste: 480, verletzt: true, gesetzVerletzt: true, spielraumMin: 180 });
    expect(ruheZuNachbarn(betrieb(OHNE), p, TAG, F)).toEqual({ vor: 1200, kuerzeste: 1200, verletzt: false, gesetzVerletzt: false, spielraumMin: 0 });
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
