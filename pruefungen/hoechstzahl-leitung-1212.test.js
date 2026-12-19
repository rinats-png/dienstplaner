/* Betreiberentscheidung 12.12.2026 (19:00, Abschnitt 3): Höchstzahl Dienste je Woche — rein betrieblich überschreitbar
   durch die Leitung mit Begründung; alles andere sperrt weiter. Dazu: vergangene Tauschgesuche stehen nicht mehr in der Börse. */
import { describe, it, expect } from "vitest";
import { BEFUND_KATALOG, SERVER_REGELN, sperrtBefund, hoechstzahlMarkeFehler, BEGRUENDUNG_MIN } from "../server/lib/bestaetigungen.mjs";
import { bestaetigungenZusammen } from "../server/lib/rechte.mjs";
import { fachpruefungUebermittlung } from "../server/lib/schutzdurchsetzung.mjs";
import { einteilungsBefunde } from "../server/lib/fachpruefung.mjs";
import { offeneGesuche } from "../src/lib/tauschgesuche.js";
import { darfSichBewerben } from "../src/lib/offene-schichten.js";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Bestaetigungsfrage } from "../src/ansichten/bestaetigungsfrage.jsx";
import { Warndialog } from "../src/ansichten/warndialog.jsx";

const R = "maxDiensteWocheBetrieb";
const HEUTE = "2027-03-01"; // Montag
const person = (id, rolle, einschraenkungen = {}) => ({ id, rolle, vorname: "P", nachname: id, eintritt: "2020-01-01", austritt: null,
  geburtstag: "1980-01-01", qualifikationen: [], zugehoerigkeit: [], einschraenkungen, wochenstunden: 40, status: "aktiv" });
const betrieb = (einschr) => ({ id: "m", einstellungen: {}, einheiten: [], qualifikationen: [], kompetenzen: [], abwesenheiten: [],
  dienstarten: [{ id: "f", name: "Früh", start: "08:00", ende: "12:00" }],
  personen: [person("l", "leitung"), person("a", "mitarbeiter", einschr)],
  abweichungen: { "a|2027-03-01": "f" }, bestaetigungen: [] });
const mehr = (m, best = []) => ({ ...m, abweichungen: { ...m.abweichungen, "a|2027-03-02": "f" }, bestaetigungen: best });
const eintrag = (zusatz = {}) => ({ id: "b1", personId: "a", datum: "2027-03-02", dienstId: "f", aktion: "plan",
  befunde: [{ regel: R }], grundArt: "sonstiges", grund: "Messewoche, mit der Person abgesprochen", ...zusatz });
const leitung = { rolle: "leitung", person: "l" };
const BETRIEBLICH = { maxDiensteWoche: 1, maxDiensteWocheBetrieblich: true };

describe("Höchstzahl Dienste je Woche", () => {
  it("ohne Kennzeichen ist die Herkunft offen: sie sperrt wie bisher", () => {
    for (const einschr of [{ maxDiensteWoche: 1 }, { maxDiensteWoche: 1, maxDiensteWocheBetrieblich: "true" }]) {
      const m = betrieb(einschr);
      expect(fachpruefungUebermittlung(m, mehr(m), HEUTE).sperre).toMatch(/Höchstzahl/);
    }
    expect(sperrtBefund("maxDiensteWoche")).toBe(true);
  });

  it("rein betrieblich: warnt, der Server verlangt eine Bestätigung; mit ihr wird gespeichert", () => {
    const m = betrieb(BETRIEBLICH);
    expect(BEFUND_KATALOG[R]).toMatchObject({ stufe: "achtung", sperrt: false, schutz: true });
    expect(SERVER_REGELN).toContain(R);
    expect(fachpruefungUebermittlung(m, mehr(m), HEUTE).warnungen[0].befunde.map((b) => b.regel)).toEqual([R]);
    const best = bestaetigungenZusammen(m, [eintrag()], leitung, null);
    expect(best.liste[0]).toMatchObject({ durchId: "l", rolle: "leitung", grund: "Messewoche, mit der Person abgesprochen" });
    expect(fachpruefungUebermittlung(m, mehr(m, best.liste), HEUTE)).toBeNull();
  });

  it("nur die Leitung, nur mit Begründung", () => {
    const m = betrieb(BETRIEBLICH);
    for (const rolle of ["planer", "subplaner", "mitarbeiter", "betriebsrat"])
      expect(bestaetigungenZusammen(m, [eintrag()], { rolle, person: "l" }, null).grund, rolle).toMatch(/nur die Leitung/);
    for (const zusatz of [{ grundArt: null }, { grund: "" }, { grund: "x".repeat(BEGRUENDUNG_MIN - 1) }, { grund: "          " }])
      expect(bestaetigungenZusammen(m, [eintrag(zusatz)], leitung, null).grund).toMatch(/Begründung/);
  });

  it("ein weiterer sperrender Befund bleibt unbestätigbar", () => {
    const m = betrieb(BETRIEBLICH);
    expect(bestaetigungenZusammen(m, [eintrag({ befunde: [{ regel: R }, { regel: "maxDiensteWoche" }] })], leitung, null).code).toBeTruthy();
  });

  it("das Kennzeichen setzt oder behält bei neuer Zahl nur die Leitung; entfernen darf die Planung", () => {
    const hart = betrieb({ maxDiensteWoche: 3 }), weich = betrieb({ maxDiensteWoche: 3, maxDiensteWocheBetrieblich: true });
    expect(hoechstzahlMarkeFehler(hart, weich, "planer")).toMatch(/nur die Leitung/);
    expect(hoechstzahlMarkeFehler(hart, weich, "leitung")).toBeNull();
    expect(hoechstzahlMarkeFehler(weich, betrieb({ maxDiensteWoche: 2, maxDiensteWocheBetrieblich: true }), "planer")).toMatch(/nur die Leitung/);
    expect(hoechstzahlMarkeFehler(weich, weich, "planer")).toBeNull();
    expect(hoechstzahlMarkeFehler(weich, hart, "planer")).toBeNull();
  });

  it("die Befundrechnung nennt genau eine der beiden Regeln", () => {
    const m = betrieb(BETRIEBLICH);
    const k = { dienstAm: (p, t) => (t === "2027-03-01" ? "f" : null), alleinOhnePartner: () => false, heute: HEUTE };
    const regeln = einteilungsBefunde(m, m.personen[1], m.dienstarten[0], "2027-03-02", k).map((b) => b.regel);
    expect(regeln).toContain(R);
    expect(regeln).not.toContain("maxDiensteWoche");
  });
});

describe("Eigene Bewerbung auf eine offene Schicht", () => {
  it("die Höchstzahl bindet auch dann, wenn sie rein betrieblich ist", () => {
    const tag = "2099-06-03";                                          // Mittwoch, liegt sicher in der Zukunft
    const m = { ...betrieb(BETRIEBLICH), abweichungen: { "a|2099-06-02": "f" } };
    const r = darfSichBewerben(m, "a", { id: "s", datum: tag, dienstId: "f", status: "offen" });
    expect(r).toMatchObject({ darf: false });
    expect(r.grund).toMatch(/Höchstzahl/);
  });
});

describe("Anzeige vor dem Speichern (Bestätigungsfrage)", () => {
  const lage = { fachbefunde: [{ personId: "a", datum: "2027-03-02", dienstId: "f", befunde: [{ regel: R, stufe: "achtung", text: BEFUND_KATALOG[R].text }] }] };
  const bild = (rolle) => renderToStaticMarkup(h(Bestaetigungsfrage, { lage, m: betrieb(BETRIEBLICH), rolle, onSchliessen: () => {}, onBestaetigen: () => {} }));
  it("Leitung: Pflichtfeld für die Begründung; andere Rollen: Hinweis, kein Feld", () => {
    expect(bild("leitung")).toContain("Begründung zur Höchstzahl (Pflicht");
    expect(bild("leitung")).toContain(BEFUND_KATALOG[R].text);
    expect(bild("planer")).toContain("darf nur die Leitung");
    expect(bild("planer")).not.toContain("Begründung zur Höchstzahl");
  });
});

describe("Warndialog", () => {
  const vorgang = { eintraege: [], geprueft: [{ personId: "a", datum: "2027-03-02", dienstId: "f", person: person("a", "mitarbeiter", BETRIEBLICH),
    befunde: [{ regel: R, stufe: "achtung", text: "betriebliche Höchstzahl: bereits 1 von 1 Diensten in der Woche" }] }] };
  const bild = (rolle) => renderToStaticMarkup(h(Warndialog, { sitz: { rolle: "kunde", person: { id: "l", rolle }, mandant: betrieb(BETRIEBLICH) }, vorgang, onClose: () => {} }));
  it("zeigt die Überschreitung deutlich; die Leitung begründet, andere Rollen können nicht übernehmen", () => {
    expect(bild("leitung")).toContain(BEFUND_KATALOG[R].text);
    expect(bild("leitung")).toContain("Begründung (Pflicht");
    expect(bild("planer")).toContain("Das darf nur die Leitung");
    expect(bild("planer")).not.toContain("Begründung (Pflicht");
  });
});

describe("Tauschbörse", () => {
  it("vergangene offene Gesuche werden nicht angeboten; der Tag selbst zählt", () => {
    const a = (id, von, mehrFelder = {}) => ({ id, typ: "tausch", status: "offen", von, ...mehrFelder });
    expect(offeneGesuche([a("alt", "2027-02-28"), a("heute", HEUTE), a("neu", "2027-03-05"), a("partner", "2027-03-05", { partnerId: "x" })], HEUTE)
      .map((x) => x.id)).toEqual(["heute", "neu"]);
  });
});
