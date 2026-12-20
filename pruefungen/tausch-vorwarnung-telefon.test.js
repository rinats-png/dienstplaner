/* ==========================================================================
   TAUSCH AM TELEFON: REGELWERK-VORWARNUNG VOR DER ZUSAGE

   Am Telefon zeigte die Rückfrage vor „Anfrage senden“ und die Karte „Ich übernehme“ in der Tauschbörse nichts davon, was nach
   dem Tausch gegen den Dienst spricht (Ruhezeit, Arbeitszeitgrenzen, Qualifikation, Besetzung); am Rechner sieht die Planung es
   vor der Entscheidung. Jetzt zeigen beide Stellen dieselben Befunde (lib/tausch-konflikte.js), ohne etwas zu sperren: der Knopf
   bleibt frei, gesperrt wird serverseitig. Der Grund einer Abwesenheit der anderen Person bleibt verborgen.

   Aufruf: npx vitest run pruefungen/tausch-vorwarnung-telefon.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MAnliegen } from "../src/ansichten/mobil.jsx";
import { TauschFrageTelefon, TauschVorwarnung } from "../src/ansichten/tauschboerse.jsx";
import { tauschVorwarnung } from "../src/lib/tausch-konflikte.js";
import { heute } from "../src/lib/datum.js";
import { addDays } from "../src/regelwerk.js";

const TAG = addDays(heute(), 10), VORTAG = addDays(TAG, -1);
const person = (id, nachname, extra = {}) => ({ id, vorname: "V", nachname, status: "aktiv", eintritt: "2020-01-01", rolle: "mitarbeiter", bereich: "e1",
  funktion: "Fachkraft", austritt: null, qualifikationen: [], wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const arten = [{ id: "F", name: "Frueh", kurz: "F", farbe: "#336699", pause: 30, start: "06:00", ende: "14:00" },
  { id: "S", name: "Spaet", kurz: "S", farbe: "#336699", pause: 30, start: "14:00", ende: "22:00" }];
/* p1 hat am TAG Früh, p2 Spät und am Vortag Spät: Übernähme p2 den Frühdienst, bliebe die Ruhezeit bei 8 Stunden. */
const betrieb = ({ anfragen = [], abwesenheiten = [], ruheKonflikt = true } = {}) => {
  const abw = { [`p1|${TAG}`]: "F", [`p2|${TAG}`]: "S", ...(ruheKonflikt ? { [`p2|${VORTAG}`]: "S" } : {}) };
  return { id: "b1", name: "Probehaus", bundesland: "BY", personen: [person("p1", "Ahorn"), person("p2", "Birke"), person("p3", "Cedern")],
    dienstarten: arten, abweichungen: abw, einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 }, erfassung: {}, abwesenheiten,
    zyklus: { tage: [] }, anker: TAG, qualifikationen: [], einheiten: [{ id: "e1", name: "E" }], nachrichten: [], selbstplanung: [], notrufe: [],
    wuensche: [], ausschreibungen: [], freigaben: { [TAG.slice(0, 7)]: { stand: 1, abweichungen: abw } }, anfragen };
};
const sitz = (m, id) => ({ mandant: m, person: m.personen.find((p) => p.id === id), rolle: "mitarbeiter" });
const gewaehlt = (zusatz = {}) => ({ datum: TAG, t: { dienstId: "F" }, frage: true, ...zusatz });
const frage = (m, id, g) => renderToStaticMarkup(h(TauschFrageTelefon, { sitz: sitz(m, id), akt: {}, gewaehlt: g, setGewaehlt: () => {}, abbrechenRef: null }));
const antrag = (partnerId, zusatz = {}) => ({ typ: "tausch", personId: "p1", partnerId, von: TAG, ...zusatz });

describe("tauschVorwarnung (Rechnung)", () => {
  it("Ruhezeit der Gegenseite: Hinweis der anderen Seite und Sperre, gleiche Befunde wie bei der Planung", () => {
    const m = betrieb();
    const r = tauschVorwarnung(m, antrag("p2"), "p1");
    expect(r.sperre).toMatch(/^V Birke: /);
    expect(r.hinweise).toHaveLength(1);
    expect(r.hinweise[0]).toMatchObject({ wer: "V Birke", dienst: "Frueh", eigen: false });
    expect(r.hinweise[0].texte.join(" ")).toMatch(/Ruhezeit/);
  });
  it("aus der Sicht der betroffenen Person selbst: „eigen“", () => {
    const r = tauschVorwarnung(betrieb(), antrag("p2"), "p2");
    expect(r.hinweise[0].eigen).toBe(true);
  });
  it("kein Befund, kein Tausch mit fester Gegenseite oder unbekannte Person: leer bzw. null", () => {
    expect(tauschVorwarnung(betrieb({ ruheKonflikt: false }), antrag("p2"), "p1")).toEqual({ hinweise: [], sperre: null });
    expect(tauschVorwarnung(betrieb(), antrag(null), "p1")).toBeNull();
    expect(tauschVorwarnung(betrieb(), antrag("p-fremd"), "p1")).toBeNull();
  });
  it("Datenschutz: der Grund einer Abwesenheit der anderen Person wird nicht genannt, der eigene schon", () => {
    const m = betrieb({ ruheKonflikt: false, abwesenheiten: [{ id: "a1", personId: "p2", art: "krank", von: TAG, bis: TAG }] });
    const fremd = tauschVorwarnung(m, antrag("p2"), "p1").hinweise.flatMap((x) => x.texte).join(" ");
    expect(fremd).toContain("an diesem Tag nicht verfügbar");
    expect(fremd).not.toMatch(/abwesend|krank/i);
    const eigen = tauschVorwarnung(m, antrag("p2"), "p2").hinweise.flatMap((x) => x.texte).join(" ");
    expect(eigen).toMatch(/abwesend/);
  });
});

describe("Rückfrage vor „Anfrage senden“", () => {
  it("mit Gegenseite und Ruhezeit-Befund: Vorwarnung, Knopf bleibt frei", () => {
    const html = frage(betrieb(), "p1", gewaehlt({ partnerId: "p2" }));
    expect(html).toContain('aria-label="Vorwarnung zum Tausch"');
    expect(html).toContain("V Birke übernähme Frueh: ");
    expect(html).toContain("Ruhezeit");
    expect(html).toContain("Du kannst trotzdem anfragen; die Planung entscheidet.");
    expect(html).toContain("Anfrage senden");
    expect(html).not.toMatch(/<button[^>]*disabled/);
  });
  it("ohne Befund, ohne Gegenseite (offenes Gesuch) oder mit anderer Gegenseite ohne Befund: keine Vorwarnung", () => {
    expect(frage(betrieb({ ruheKonflikt: false }), "p1", gewaehlt({ partnerId: "p2" }))).not.toContain("Vorwarnung zum Tausch");
    expect(frage(betrieb(), "p1", gewaehlt())).not.toContain("Vorwarnung zum Tausch");
    expect(frage(betrieb(), "p1", gewaehlt({ partnerId: "p3" }))).not.toContain("Vorwarnung zum Tausch");
  });
  it("der Baustein allein: ohne Treffer nichts", () => {
    const m = betrieb({ ruheKonflikt: false });
    expect(renderToStaticMarkup(h(TauschVorwarnung, { m, ich: m.personen[0], a: antrag("p2") }))).toBe("");
  });
});

describe("Tauschbörse am Telefon: „Ich übernehme“", () => {
  const gesuch = { id: "g1", personId: "p2", typ: "tausch", status: "offen", partnerId: null, interessenten: [], von: TAG, bis: TAG, erstellt: "x", text: "", dienstId: "S" };
  const zeige = (m, id) => renderToStaticMarkup(h(MAnliegen, { sitz: sitz(m, id), akt: {}, oeffnen() {} }));
  it("die Karte warnt vor der Meldung, wenn der Tausch gegen Regeln spräche; der Knopf bleibt", () => {
    const html = zeige(betrieb({ anfragen: [gesuch] }), "p1");
    expect(html).toContain("Ich übernehme");
    expect(html).toContain('aria-label="Vorwarnung zum Tausch"');
    expect(html).toContain("V Birke übernähme Frueh: ");
  });
  it("ohne Befund keine Vorwarnung; das eigene Gesuch und eine schon abgegebene Meldung nicht", () => {
    expect(zeige(betrieb({ anfragen: [gesuch], ruheKonflikt: false }), "p1")).not.toContain("Vorwarnung zum Tausch");
    expect(zeige(betrieb({ anfragen: [{ ...gesuch, interessenten: ["p1"] }] }), "p1")).not.toContain("Vorwarnung zum Tausch");
    expect(zeige(betrieb({ anfragen: [gesuch] }), "p2")).not.toContain("Vorwarnung zum Tausch");
  });
});
