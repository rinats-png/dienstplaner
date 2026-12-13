/* Innenabstand der Vertretungskarten (src/ansichten/zugangsuebergang.jsx): `Card` selbst bringt keinen mit. */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ZugangsUebergang } from "../src/ansichten/zugangsuebergang.jsx";

const vorgabe = { brGeltung: { codes: [{ kennung: "ab12", art: "keine" }], einheiten: [{ id: "e1", name: "Nord" }], offen: 1 },
  vertretung: { zugaenge: [{ kennung: "ab12", art: "keine" }], personengebunden: [{ einheitFehlt: true }], offen: 1 },
  vertretungListe: true };

describe("Vertretungskarten", () => {
  it("jeder erklärende Text steht mit Abstand zum Kartenrand", () => {
    const html = renderToStaticMarkup(h(ZugangsUebergang, { sitz: { mandant: { einheiten: [{ id: "e1", name: "Nord" }] } }, vorgabe }));
    for (const t of ["Ein Betriebsratszugang ohne Person", "Hier legst du vorab fest", "Personengebundene Betriebsratszugänge", "Eine Vertretung gibt im Verlustfall"])
      expect(html, t).toMatch(new RegExp(`<div style="padding:0 var\\(--pad-x\\)">(<p[^>]*>(?:(?!</p>).)*</p>)*<p class="leise">${t}`));
  });
});
