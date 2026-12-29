/* ==========================================================================
   „ANTRÄGE“ DER PLANUNG (die Ansicht, die die Anwendung zeigt: AntraegeGeteilt) UND „MEINE ANTRÄGE“ AM TELEFON

   Befunde des Browserablaufs (e2e/nutzerablaeufe-testbetrieb.spec.mjs, A1, A3, A6):
   - Ein Tausch mit benannter Gegenseite zeigte der Planung weder den Stand der Gegenseite noch eine Sperre von „Genehmigen“
     (der Baustein dafür stand nur in der nicht eingebundenen Ansicht antraege.jsx).
   - Einsatzanfragen („Wer kann einspringen?“) fehlten in „Anträge“ ganz: Die Planung konnte sie weder sehen noch zurückziehen.
   - Die Anmerkung der Planung zu einem mehrtägigen Antrag blieb am Telefon unsichtbar („bis TT.MM.“ verdeckte sie).
   Aufruf: npx vitest run pruefungen/antraege-gegenseite-einsatz.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AntraegeGeteilt } from "../src/ansichten/antraegegeteilt.jsx";
import { MAnliegen } from "../src/ansichten/mobil.jsx";
import { heute } from "../src/lib/datum.js";
import { addDays } from "../src/regelwerk.js";

const TAG = addDays(heute(), 10);
const person = (id, nachname, rolle = "mitarbeiter") => ({ id, vorname: "V", nachname, status: "aktiv", eintritt: "2020-01-01", rolle,
  qualifikationen: [], wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const da = (id, name, zeiten) => ({ id, name, kurz: id, farbe: "#336699", pause: 30, ...zeiten });
const arten = [da("F", "Frueh", { start: "06:00", ende: "14:00" }), da("S", "Spaet", { start: "14:00", ende: "22:00" })];
const betrieb = (anfragen) => ({ id: "b1", bundesland: "BY", personen: [person("p1", "Ahorn"), person("p2", "Birke"), person("p9", "Planer", "planer")],
  dienstarten: arten, abweichungen: { [`p1|${TAG}`]: "F", [`p2|${TAG}`]: "S" }, einstellungen: {}, erfassung: {}, abwesenheiten: [],
  zyklus: { tage: [] }, anker: TAG, qualifikationen: [], einheiten: [{ id: "e1", name: "E" }], nachrichten: [],
  anfragen: anfragen.map((a, i) => ({ id: `r${i + 1}`, personId: "p1", status: "offen", von: TAG, bis: TAG, erstellt: `x${i}`, antwort: "", text: "", ...a })) });
const sitz = (m, id, rolle) => ({ mandant: m, person: m.personen.find((p) => p.id === id), rolle });
const tausch = (extra) => ({ typ: "tausch", partnerId: "p2", partnerAntwort: "offen", interessenten: [], ...extra });
const einsatz = (extra) => ({ typ: "einsatz", dienstId: "F", text: "Einsatzanfrage der Planung", ...extra });
const planung = (anfragen) => renderToStaticMarkup(h(AntraegeGeteilt, { sitz: sitz(betrieb(anfragen), "p9", "planer"), akt: {} }));

describe("Anträge der Planung: Tausch mit benannter Gegenseite", () => {
  it("solange die Gegenseite nicht geantwortet hat: Stand sichtbar, „Genehmigen“ gesperrt", () => {
    const html = planung([tausch()]);
    expect(html).toContain("mit V Birke");
    expect(html).toContain("wartet auf Zustimmung von Birke");
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Genehmigen/);
    expect(html).toContain("Erst nach der Zustimmung der Gegenseite");
  });
  it("nach der Zustimmung ist „Genehmigen“ frei und der Stand nennt die Entscheidung der Planung", () => {
    const html = planung([tausch({ partnerAntwort: "zugestimmt" })]);
    expect(html).toContain("Birke hat zugestimmt — die Planung entscheidet");
    expect(html).not.toMatch(/<button[^>]*disabled[^>]*>Genehmigen/);
  });
  it("ein offenes Gesuch ohne Partner zeigt den Hinweis und sperrt „Genehmigen“; „Ablehnen“ und ein Abwesenheitsantrag bleiben aktiv", () => {
    const html = planung([{ typ: "tausch", partnerId: null, interessenten: [] }, { typ: "abwesenheit", art: "urlaub" }]);
    expect(html).toContain("noch kein Tauschpartner — in der Tauschbörse zuteilen");
    expect(html).toContain("Erst in der Tauschbörse einen Tauschpartner zuteilen");
    expect(html).not.toContain("wartet auf Zustimmung");
    const genKnoepfe = html.match(/<button\b[^>]*>Genehmigen<\/button>/g) || [];
    expect(genKnoepfe).toHaveLength(2);
    expect(genKnoepfe.filter((k) => /\bdisabled\b/.test(k))).toHaveLength(1);
    expect(genKnoepfe.filter((k) => !/\bdisabled\b/.test(k))).toHaveLength(1);
    expect(html).not.toMatch(/<button\b[^>]*\bdisabled\b[^>]*>Ablehnen/);
    const ohne = planung([{ typ: "tausch", partnerId: null, interessenten: [] }]);
    expect(ohne).toMatch(/<button\b[^>]*\bdisabled\b[^>]*>Genehmigen/);
    expect(ohne).not.toMatch(/<button\b[^>]*\bdisabled\b[^>]*>Ablehnen/);
    const abw = planung([{ typ: "abwesenheit", art: "urlaub" }]);
    expect(abw).not.toContain("noch kein Tauschpartner");
    expect(abw).not.toMatch(/<button\b[^>]*\bdisabled\b[^>]*>Genehmigen/);
  });
});

describe("Anträge der Planung: Einsatzanfragen", () => {
  it("offen: Beschriftung, Stand und Rücknahme statt Genehmigen und Ablehnen; keine Sammelwahl", () => {
    const html = planung([einsatz()]);
    expect(html).toContain("Einspringen");
    expect(html).toContain("wartet auf Zusage von Ahorn");
    expect(html).toContain("Frueh (06:00");
    expect(html).toContain("Anfrage zurückziehen");
    expect(html).not.toContain("Genehmigen");
    expect(html).not.toContain("Ablehnen");
    expect(html).not.toContain("Sammelentscheidung");
    expect(html).not.toContain("Anmerkung an die Person");
  });
  it("sie zählt unter „Offen“ mit; ein Abwesenheitsantrag daneben behält seine Knöpfe", () => {
    const html = planung([einsatz(), { typ: "abwesenheit", art: "urlaub" }]);
    expect(html).toContain("Offen · 2");
    expect(html).toContain("Anfrage zurückziehen");
    expect(html).toContain("Genehmigen");
  });
});

describe("Meine Anträge am Telefon: Antwort der Planung", () => {
  const anliegen = (a) => renderToStaticMarkup(h(MAnliegen, { sitz: sitz(betrieb([{ typ: "abwesenheit", art: "urlaub", status: "genehmigt", ...a }]), "p1", "mitarbeiter"), akt: {}, gehZu: () => {} }));
  it("mehrtägig: Zeitraum und Anmerkung stehen beide da", () => {
    const html = anliegen({ bis: addDays(TAG, 2), antwort: "Viel Spaß, die Vertretung ist gesichert." });
    expect(html).toContain(`bis ${addDays(TAG, 2).slice(8)}.${addDays(TAG, 2).slice(5, 7)}.`);
    expect(html).toContain("Viel Spaß, die Vertretung ist gesichert.");
  });
  it("mehrtägig ohne Anmerkung: nur der Zeitraum; eintägig: nur die Anmerkung", () => {
    const ohne = anliegen({ bis: addDays(TAG, 2) });
    const bis = `bis ${addDays(TAG, 2).slice(8)}.${addDays(TAG, 2).slice(5, 7)}.`;
    expect(ohne).toContain(`${bis}</div>`);                    // nichts hinter dem Zeitraum
    expect(anliegen({ antwort: "Gern." })).toContain("Gern.");
  });
});

describe("Anträge der Planung: Kapazitätsprognose (14.02)", () => {
  it("rendert die Kapazitaetsvorschau mit den Horizonten 4, 8, 12, 26 und 52 Wochen", () => {
    const html = planung([{ typ: "abwesenheit", art: "urlaub" }]);
    expect(html).toContain("Vorschauhorizont");
    for (const hWert of ["4 Wo.", "8 Wo.", "12 Wo.", "26 Wo.", "52 Wo."]) {
      expect(html).toContain(hWert);
    }
  });
});
