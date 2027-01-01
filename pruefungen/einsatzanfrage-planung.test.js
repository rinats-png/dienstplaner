/* ==========================================================================
   EINSATZANFRAGEN IN „ANTRÄGE“ — Sicht und Rücknahme durch die Planung

   Eine Einsatzanfrage („Wer kann einspringen?“) wurde in „Anträge“ wie ein Abwesenheitsantrag gezeigt, mit „Genehmigen“
   (liefert nur eine Absage: die angefragte Person antwortet selbst) und „Ablehnen“ (Text „… wurde abgelehnt“ an die Person).
   Jetzt: Beschriftung „Einspringen“, Stand („wartet auf Zusage von …“), „Anfrage zurückziehen“ statt der beiden Knöpfe,
   Ergebnis „zugesagt“ oder „nicht zugesagt“. Server: Planung, Leitung und Schichtleitung dürfen den Status setzen, die
   angefragte Person nicht (sie antwortet über /api/einsatz-zusagen).

   Aufruf: npx vitest run pruefungen/einsatzanfrage-planung.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AntraegeGeteilt } from "../src/ansichten/antraegegeteilt.jsx";
import { einsatzanfrageStand } from "../src/lib/einsatzanfrage.js";
import { heute } from "../src/lib/datum.js";
import { addDays } from "../src/regelwerk.js";
import { bestandFuerRolle, zusammenfuehren } from "../server/lib/rechte.mjs";

const TAG = addDays(heute(), 5);
const person = (id, nachname, rolle = "mitarbeiter") => ({ id, vorname: "V", nachname, status: "aktiv", eintritt: "2020-01-01", rolle,
  qualifikationen: [], wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = (anfrage) => ({ id: "b1", bundesland: "BY", personen: [person("p1", "Ahorn"), person("p9", "Planer", "planer")],
  dienstarten: [{ id: "F", name: "Frueh", kurz: "F", farbe: "#336699", pause: 30, start: "06:00", ende: "14:00" }], abweichungen: {},
  einstellungen: {}, erfassung: {}, abwesenheiten: [], zyklus: { tage: [] }, anker: TAG, qualifikationen: [],
  einheiten: [{ id: "e1", name: "E" }], nachrichten: [],
  anfragen: [{ id: "r1", personId: "p1", typ: "einsatz", status: "offen", von: TAG, bis: TAG, dienstId: "F", erstellt: "x",
    antwort: "", text: "Einsatzanfrage der Planung", ...anfrage }] });
const zeige = (m) => renderToStaticMarkup(h(AntraegeGeteilt, { sitz: { mandant: m, person: m.personen[1], rolle: "planer" }, akt: {} }));

describe("Anzeige für die Planung", () => {
  it("offen: Beschriftung, Stand und Rücknahme statt Genehmigen und Ablehnen", () => {
    const html = zeige(betrieb({}));
    expect(html).toContain("Einspringen");
    expect(html).toContain("Frueh (06:00–14:00)");
    expect(html).toContain("wartet auf Zusage von Ahorn");
    expect(html).toContain("Anfrage zurückziehen");
    expect(html).not.toContain("Genehmigen");
    expect(html).not.toContain("Kalendertage");
  });
  it("einsatzanfrageStand: zugesagt und nicht zugesagt mit Grund", () => {
    expect(einsatzanfrageStand({ status: "genehmigt" }, "Ahorn")).toBe("Ahorn hat zugesagt");
    expect(einsatzanfrageStand({ status: "abgelehnt", antwort: "anderweitig besetzt" }, "Ahorn")).toBe("Ahorn hat nicht zugesagt (anderweitig besetzt)");
    expect(einsatzanfrageStand({ status: "abgelehnt", antwort: "" }, "Ahorn")).toBe("Ahorn hat nicht zugesagt");
  });
});

/* ---- Server: wer den Status einer Einsatzanfrage setzen darf ---- */
const sp = (id, vorname, rolle) => ({ id, vorname, nachname: `${vorname}mann`, rolle, bereich: "e1", funktion: "Fachkraft",
  zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }], eintritt: "2024-01-01", austritt: null, status: "aktiv", qualifikationen: [], wochenstunden: 38.5 });
const bestand = () => ({ version: 9, stand: 1, session: null, mandanten: [{ id: "m1", name: "Probehaus", einheiten: [{ id: "e1", name: "WB 1" }],
  personen: [sp(0, "Andrea", "mitarbeiter"), sp(3, "Paula", "planer"), sp(5, "Sami", "subplaner")],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }], abweichungen: {}, abwesenheiten: [], selbstplanung: [],
  notrufe: [], wuensche: [], ausschreibungen: [], erfassung: {}, nachrichten: [],
  anfragen: [{ id: "e-1", personId: 0, typ: "einsatz", status: "offen", von: "2027-03-10", bis: "2027-03-10", dienstId: "F", erstellt: "x",
    antwort: "", text: "Einsatzanfrage der Planung", angeboten: { von: 3, am: "2026-12-01T00:00:00.000Z" } }] }] });
const SITZ = { a: { rolle: "mitarbeiter", person: 0, betrieb: 0 }, planer: { rolle: "planer", person: 3, betrieb: 0 }, sv: { rolle: "subplaner", person: 5, betrieb: 0 } };
function schreibe(sitz, aendern) {
  const g = JSON.parse(JSON.stringify(bestandFuerRolle(bestand(), sitz)));
  aendern(g.mandanten[0]);
  return zusammenfuehren(bestand(), g, sitz);
}
const status = (b) => b.mandanten[0].anfragen.find((a) => a.id === "e-1").status;

describe("Server", () => {
  const zurueck = (m) => { Object.assign(m.anfragen.find((a) => a.id === "e-1"), { status: "abgelehnt", antwort: "Von der Planung zurückgezogen" }); };
  it("die Planung kann die Anfrage zurücknehmen", () => { expect(status(schreibe(SITZ.planer, zurueck))).toBe("abgelehnt"); });
  it("die angefragte Person kann den Status nicht selbst setzen", () => {
    expect(status(schreibe(SITZ.a, (m) => { m.anfragen.find((a) => a.id === "e-1").status = "genehmigt"; }))).toBe("offen");
  });
});
