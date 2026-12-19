/* ==========================================================================
   ZUGANG EINER PERSON (Personalakte, Organisationsleitung)

   Lücke: Einladung ausstellen, Zugangsstand ansehen und einen Zugang sperren gab es nur in der Maske am Fuß der Personalliste, mit einer
   Auswahl über alle Personen; von der geöffneten Person aus fehlte der Weg. Geprüft wird die Einhängung (wer den Block sieht) und
   die Maske für eine Person (statische Ausgabe); der Ablauf mit Daten steht in person-zugang-ablauf.test.js. Ob und für wen der Server
   eine Einladung ausstellt, prüfen einladungen.test.js und abnahme-a-ablauf.test.js (Leitung ja; Planung, Beschäftigte, Demozugang 403).
   Erfundene Daten, kein Netz.
   zeit-ok: Austrittstage sind feste Kalendertage weit in der Vergangenheit und Zukunft; die Prüfung liest die Uhr nicht.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Personalakte } from "../src/ansichten/personalakte.jsx";
import { Einladungen } from "../src/ansichten/einladungen.jsx";
import { PersonZugang } from "../src/komponenten/person-zugang.jsx";

const person = (id, rolle, extra = {}) => ({ id, vorname: `Test${id}`, nachname: "Person", rolle, status: "aktiv", eintritt: "2020-01-01", austritt: null,
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], bereich: "ALLE", wochenstunden: 40, urlaubsanspruch: 30, qualifikationen: [], einschraenkungen: {}, ...extra });
const mandant = () => ({ id: "m-a", name: "Testbetrieb", branche: "pflege", bundesland: "BE", einheitLabel: "Wohnbereich", einheiten: [{ id: "e1", name: "WB 1" }],
  zyklus: { tage: ["F", "-"] }, abweichungen: {}, anfragen: [], freigaben: {}, planstaende: {}, kompetenzen: [], qualifikationen: [], dienstarten: [], abwesenheiten: [], standorte: [], einstellungen: { sollWochenstunden: 40 },
  personen: [person("al", "leitung"), person("ap", "planer"), person("am", "mitarbeiter"), person("ag", "mitarbeiter", { austritt: "2020-06-30" }),
    person("az", "mitarbeiter", { austritt: "2099-12-31" }), person("an", "mitarbeiter", { anonym: true }), person("al2", "leitung")] });
const sitz = (id) => { const m = mandant(); return { rolle: "kunde", mandant: m, person: m.personen.find((p) => p.id === id) }; };
const akte = (wer, ziel) => renderToStaticMarkup(h(Personalakte, { sitz: sitz(wer), personId: ziel, ym: "2026-11", onClose: () => {}, akt: {} }));

describe("Personalakte: Zugang dieser Person", () => {
  it("die Leitung sieht den Block bei Beschäftigten und Planung, mit Knöpfen und ohne Personenauswahl", () => {
    for (const ziel of ["am", "ap"]) {
      const html = akte("al", ziel);
      expect(html, ziel).toContain(`data-einladung-person="${ziel}"`);
      expect(html).toContain("Zugang dieser Person");
      expect(html).toContain("Einladung ausstellen");
      expect(html).toContain("Code für den zweiten Faktor ausstellen");
      expect(html).not.toContain("Person für die Einladung");
    }
  });
  it("kein Block für Planung und Beschäftigte, für eine andere Leitung, anonymisierte und ausgetretene Personen", () => {
    expect(akte("ap", "am")).not.toContain("data-einladung-person");
    expect(akte("am", "am")).not.toContain("data-einladung-person");
    expect(akte("al", "al2")).not.toContain("data-einladung-person");
    expect(akte("al", "an")).not.toContain("data-einladung-person");
    expect(akte("al", "ag")).not.toContain("data-einladung-person");
  });
  it("ein künftiger Austritt hindert die Einladung nicht", () => {
    expect(akte("al", "az")).toContain('data-einladung-person="az"');
  });
});

describe("Maske für eine Person", () => {
  it("nur diese Person, Überschrift ohne Auswahl; für eine nicht einladbare Person leer", () => {
    const html = renderToStaticMarkup(h(Einladungen, { sitz: sitz("al"), personId: "am", api: {} }));
    expect(html).toContain("Zugang dieser Person");
    expect(html).not.toContain("Testap");
    expect(renderToStaticMarkup(h(Einladungen, { sitz: sitz("al"), personId: "gibt-es-nicht", api: {} }))).toBe("");
    expect(renderToStaticMarkup(h(Einladungen, { sitz: sitz("am"), personId: "am", api: {} }))).toBe("");
  });
  it("die Sammelmaske der Personalliste bleibt wie sie war (Auswahl, alle Personen)", () => {
    const html = renderToStaticMarkup(h(Einladungen, { sitz: sitz("al"), api: {} }));
    expect(html).toContain("Zugang einladen");
    expect(html).toContain("Person für die Einladung");
    expect(html).toContain("Testap Person");
    expect(html).not.toContain("data-einladung-person");
  });
  it("PersonZugang ohne Sitzung oder ohne Person: nichts", () => {
    expect(renderToStaticMarkup(h(PersonZugang, { sitz: null, p: null }))).toBe("");
  });
});
