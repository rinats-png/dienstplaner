/* ==========================================================================
   Betreiberentscheidung 12.12.2026, Abschnitt 3 (a): EINE Rechenregel für die Ruhezeit beim geteilten Dienst —
   ab dem Ende des LETZTEN Abschnitts, über Mitternacht und bei Zeitumstellung, in Einsatzprüfung, Engine, Folgenwarnung,
   Selbstplanung und Ersatzsuche. Die Einsatzprüfung warnt dabei (ruhezeitGeteilt), sie sperrt nicht und der Server
   weist gewöhnliche Bearbeitungen und Dienstartänderungen in Bestandsplänen nicht ab (Commit ff9712c8 nicht wiederholen).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { einteilungsBefunde, RUHE_GETEILT, RUHE_GETEILT_BETRIEB } from "../server/lib/fachpruefung.mjs";
import { ruhezeitStunden } from "../server/lib/regelwerk.mjs";
import { BEFUND_KATALOG, SERVER_REGELN, sperrtBefund, serverSetztDurch } from "../server/lib/bestaetigungen.mjs";
import { fachpruefungUebermittlung } from "../server/lib/schutzdurchsetzung.mjs";
import { ruheZuNachbarn } from "../server/lib/engine/ersatzfakten.mjs";
import { folgenPruefen } from "../src/lib/planhilfen.js";
import { ruhezeitVerletzt, darfSelbstEintragen } from "../src/lib/selbstplanung.js";

const G = { id: "g", name: "Geteilt", kurz: "G", start: "06:00", ende: "10:00", pause: 0, zweiterAbschnitt: { start: "17:00", ende: "22:00" } };
const OHNE = { ...G, zweiterAbschnitt: null };
const F = { id: "f", name: "Früh", kurz: "F", start: "06:00", ende: "12:00", pause: 0 };
const p = { id: "p1", vorname: "V", nachname: "N", einheitId: "e1", qualifikationen: [], rolle: "mitarbeiter" };
const befunde = (m, da, d, k = {}) => einteilungsBefunde(m, p, da, d, { heute: "2027-01-01",
  dienstAm: (_, t) => (m.abweichungen[`p1|${t}`] || null), alleinOhnePartner: () => false, ...k }).filter((b) => /ruhezeit/i.test(b.regel));
const betrieb = (abw, extra = {}) => ({ id: "m1", personen: [p], einheiten: [{ id: "e1", name: "E" }], dienstarten: [G, F], abwesenheiten: [],
  qualifikationen: [], anfragen: [], einstellungen: { maxFolge: 6 }, erfassung: {}, abweichungen: abw, ...extra });

describe("Einsatzprüfung: ab dem letzten Abschnitt, warnend", () => {
  const VOR = "2027-02-08", TAG = "2027-02-09";
  it("Frühdienst nach geteiltem Dienst bis 22:00: 8 h — ruhezeitGeteilt (Stufe recht), keine Sperre, nicht vom Server durchgesetzt", () => {
    const [b, ...rest] = befunde(betrieb({ [`p1|${VOR}`]: "g" }), F, TAG);
    expect(rest).toEqual([]);
    expect(b).toMatchObject({ regel: RUHE_GETEILT, stufe: "recht", tag: VOR, entspricht: "ruhezeitGesetz" });
    expect(b.text).toMatch(/Ruhezeit 8,0 h .*letzten Abschnitts/);
    expect(sperrtBefund(RUHE_GETEILT)).toBe(false);
    expect(sperrtBefund(RUHE_GETEILT_BETRIEB)).toBe(false);
    expect(BEFUND_KATALOG[RUHE_GETEILT].stufe).toBe("recht");
    expect(SERVER_REGELN).not.toContain(RUHE_GETEILT);
    expect(serverSetztDurch(RUHE_GETEILT)).toBe(false);
  });
  it("Gegenrichtung (geteilter Dienst vor schon eingeteiltem Frühdienst); ohne zweiten Abschnitt kein Befund", () => {
    expect(befunde(betrieb({ [`p1|${TAG}`]: "f" }), G, VOR).map((b) => b.regel)).toEqual([RUHE_GETEILT]);
    const m = betrieb({ [`p1|${VOR}`]: "g" }, { dienstarten: [OHNE, F] });
    expect(befunde(m, F, TAG)).toEqual([]);
  });
  it("reicht die Ruhe schon ab dem ersten Abschnitt nicht, bleibt es bei ruhezeitGesetz (sperrt wie bisher)", () => {
    const spaet = { id: "s", name: "Spät", start: "14:00", ende: "23:00", pause: 0, zweiterAbschnitt: { start: "23:30", ende: "23:59" } };
    const m = betrieb({ [`p1|${VOR}`]: "s" }, { dienstarten: [spaet, F] });
    expect(befunde(m, F, TAG).map((b) => b.regel)).toEqual(["ruhezeitGesetz"]);
  });
  it("strengere Vorgabe des Betriebs (12 h): ruhezeitGeteiltBetrieb (Achtung)", () => {
    const g2 = { ...G, zweiterAbschnitt: { start: "15:00", ende: "18:30" } };   // bis 06:00: 11,5 h
    const m = betrieb({ [`p1|${VOR}`]: "g" }, { dienstarten: [g2, F], einstellungen: { maxFolge: 6, ruhezeit: 12 } });
    expect(befunde(m, F, TAG)).toMatchObject([{ regel: RUHE_GETEILT_BETRIEB, stufe: "achtung" }]);
    expect(BEFUND_KATALOG[RUHE_GETEILT_BETRIEB]).toMatchObject({ stufe: "achtung", sperrt: false });
  });
  it("Warnung zum Vortag verdeckt keinen echten Verstoß zum Folgetag", () => {
    const lang = { id: "l", name: "Lang", start: "08:00", ende: "20:00", pause: 0 };
    const vor = { ...G, zweiterAbschnitt: { start: "18:00", ende: "22:00" } };
    const m = betrieb({ [`p1|${VOR}`]: "g", "p1|2027-02-10": "f" }, { dienstarten: [vor, F, lang] });
    expect(befunde(m, lang, TAG).map((b) => b.regel)).toEqual([RUHE_GETEILT, "ruhezeitGesetz"]);
  });
  it("strengere Vorgabe (12 h): unter 11 h nur wegen des zweiten Abschnitts bleibt Warnung, keine Sperre", () => {
    const m = betrieb({ [`p1|${VOR}`]: "g" }, { dienstarten: [{ ...G, zweiterAbschnitt: { start: "17:00", ende: "21:00" } }, F],
      einstellungen: { maxFolge: 6, ruhezeit: 12 } });
    const frueh = { ...G, ende: "19:00", zweiterAbschnitt: { start: "20:00", ende: "21:00" } };
    const n = { ...m, dienstarten: [frueh, F] };
    expect(befunde(n, F, TAG).map((b) => b.regel)).toEqual([RUHE_GETEILT]);
  });
  it("abgeschlossener Zeitraum (k.eingefroren): kein neuer Befund", () => {
    expect(befunde(betrieb({ [`p1|${VOR}`]: "g" }), F, TAG, { eingefroren: () => true })).toEqual([]);
  });
});

describe("Mitternacht und Zeitumstellung — dieselbe Rechnung überall", () => {
  it("zweiter Abschnitt über Mitternacht: Ruhe ab dessen Ende am Folgetag", () => {
    const n = { ...G, zweiterAbschnitt: { start: "20:00", ende: "01:00" } };
    expect(ruhezeitStunden("2027-02-08", n, F, 1)).toBe(5);
    const m = betrieb({ "p1|2027-02-08": "g" }, { dienstarten: [n, F] });
    expect(befunde(m, F, "2027-02-09")[0].text).toMatch(/Ruhezeit 5,0 h/);
  });
  it("Sommerzeit (28.03.2027): Uhr 11 h, wirklich 10 h — Befund in Prüfung, Folgenwarnung, Selbstplanung, Ersatzsuche", () => {
    const g = { ...G, zweiterAbschnitt: { start: "17:00", ende: "21:00" } };
    const f9 = { ...F, start: "08:00", ende: "14:00" };
    const m = betrieb({ "p1|2027-03-27": "g" }, { dienstarten: [g, f9] });
    expect(ruhezeitStunden("2027-03-27", g, f9, 1)).toBe(10);
    expect(ruhezeitStunden("2027-03-20", g, f9, 1)).toBe(11);
    expect(befunde(m, f9, "2027-03-28").map((b) => b.regel)).toEqual([RUHE_GETEILT]);
    expect(befunde({ ...m, abweichungen: { "p1|2027-03-20": "g" } }, f9, "2027-03-21")).toEqual([]);
    expect(folgenPruefen(m, p, "2027-03-28", "f").hinweise.find((x) => /Vortag/.test(x.text))).toMatchObject({ art: "danger" });
    expect(ruhezeitVerletzt(m, g, f9, "2027-03-27")).toBe(true);
    expect(ruhezeitVerletzt(m, g, f9, "2027-03-20")).toBe(false);
    expect(ruheZuNachbarn(m, p, "2027-03-28", f9).vor).toBe(600);
  });
});

describe("Selbstplanung: Unzulässiges bleibt gesperrt", () => {
  it("gegen den Plan: Ruhezeit unter 11 h nur wegen des zweiten Abschnitts sperrt die Eintragung", () => {
    const m = betrieb({ "p1|2027-02-08": "g" });
    const runde = { id: "r", monat: "2027-02", status: "offen", eintraege: [] };
    const aus = darfSelbstEintragen(m, runde, "p1", "2027-02-09", "f");
    expect(aus).toMatchObject({ darf: false });
    expect(aus.grund).toMatch(/Ruhezeit/);
  });
});

describe("Server: Bestandspläne blockieren nicht (ff9712c8)", () => {
  it("einer Dienstart in einem bestehenden Plan einen zweiten Abschnitt geben: kein 403, keine Bestätigungspflicht", () => {
    const heute = "2027-02-01";
    const alt = betrieb({ "p1|2027-02-08": "g", "p1|2027-02-09": "f" }, { dienstarten: [OHNE, F] });
    const neu = { ...alt, dienstarten: [G, F] };
    expect(fachpruefungUebermittlung(alt, neu, heute)).toBeNull();
  });
  it("Zeiterfassung bleibt uneingeschränkt: tatsächlich geleistete Zeit nach geteiltem Dienst wird nicht abgewiesen", () => {
    const heute = "2027-02-01";
    const alt = betrieb({ "p1|2027-02-08": "g", "p1|2027-02-09": "f" });
    const neu = { ...alt, erfassung: { "p1|2027-02-09": { start: "05:00", ende: "12:00", pause: 0 } } };
    expect(fachpruefungUebermittlung(alt, neu, heute)).toBeNull();
  });
  it("eine neue Einteilung nach geteiltem Dienst wird gespeichert (Warnung nur im Warndialog)", () => {
    const heute = "2027-02-01";
    const alt = betrieb({ "p1|2027-02-08": "g" });
    const neu = { ...alt, abweichungen: { ...alt.abweichungen, "p1|2027-02-09": "f" } };
    expect(fachpruefungUebermittlung(alt, neu, heute)).toBeNull();
  });
});
