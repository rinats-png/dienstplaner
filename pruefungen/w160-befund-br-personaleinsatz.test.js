/* ==========================================================================
   W160 Befund B1 (Oberflächenvergleich, Stichprobe der „nicht einzeln belegten“ Blöcke): Personaleinsatz des
   Betriebsrats ist leer, wenn sein Code keiner Person zugeordnet ist.

   Ein Betriebsratscode darf ohne Person ausgestellt werden (erstleitung.mjs: nur Leitungscodes brauchen eine Person).
   Die Oberfläche nimmt dann die erste aktive Person der Rolle als Sitzungsperson (zugangssitzung.js). Der Server
   kennt diese Person aber nicht als „ich“ und liefert sie nur mit den Planfeldern (sicht.mjs PLAN, Positivliste seit
   01734869, 2026-10-18), also ohne `bereich`. Der Personaleinsatz wählt seine Einheit über `sitz.person.bereich`
   (einsatzplan.jsx) und findet damit keine: Tabelle ohne eine Person. Monatsplan und Personal zeigen dem Betriebsrat
   dieselben Namen weiterhin. In der Basis vom 2026-09-30 standen hier 16 Personen.

   Kein Fix in W160: Was der Betriebsrat im Personaleinsatz sehen soll (eigene Einheit, alle, keine) ist eine
   Entscheidung, keine kleine, eindeutige Korrektur. Der Fall steht deshalb als erwarteter Fehler (it.fails): Er wird
   rot, sobald jemand das Verhalten ändert, und muss dann bewusst umgestellt werden. Die Gegenprobe mit
   personengebundenem Code ist ein normaler Test.

   W171 (F26, Betreiberentscheidung 2026-12-05): behoben. Der Server bestimmt den Geltungsbereich eines Zugangs ohne Person
   aus der eingeräumten Einheit (sicht.mjs brGeltung, `sichtGeltung`); der Personaleinsatz zeigt deren Personen. Ohne
   eindeutige Einräumung steht ein Hinweis da (keine leere Tabelle, keine Erweiterung auf den Betrieb). Der erwartete
   Fehler ist damit ein regulärer Regressionstest; die Einzelheiten prüft pruefungen/w171-br-geltung.test.js.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { demobestand } from "../src/lib/fachlogik.js";
import { bestandFuerAntwort } from "../server/lib/rechte.mjs";
import { Einsatzplan, GELTUNG_UNKLAR_TEXT } from "../src/ansichten/einsatzplan.jsx";

beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-09-29T07:00:00Z")); });
afterAll(() => { vi.useRealTimers(); });

const akt = new Proxy({}, { get: () => () => {} });
let roh = null;
function zeige(personImCode, einheit) {
  roh = roh || demobestand();
  const br = roh.mandanten[0].personen.find((p) => p.rolle === "betriebsrat" && p.status === "aktiv");
  const sicht = bestandFuerAntwort(JSON.parse(JSON.stringify(roh)), { rolle: "betriebsrat", person: personImCode ? br.id : null, betrieb: 0,
    ...(einheit === undefined ? {} : { einheit }) });
  const m = sicht.mandanten[0];
  /* Sitzungsperson wie in der Oberfläche: die erste aktive Person der Rolle. */
  const person = m.personen.find((p) => p.id === br.id);
  const html = renderToStaticMarkup(h(Einsatzplan, { sitz: { rolle: "betriebsrat", mandant: m, person }, ym: "2026-09", setYm() {}, akt, oeffnePerson() {} }));
  return { html, name: `${br.nachname}, ${br.vorname}`, einheitDerPerson: br.zugehoerigkeit[0].einheitId };
}

describe("W160 B1: Personaleinsatz des Betriebsrats", () => {
  it("Gegenprobe: mit personengebundenem Code stehen die Personen seiner Einheit in der Tabelle", () => {
    const { html, name } = zeige(true);
    expect(html).toContain(name);
  });
  it("B1 behoben (W171): Code ohne Person mit eingeräumter Einheit — die Personen dieser Einheit stehen in der Tabelle", () => {
    const { einheitDerPerson } = zeige(true);
    const { html, name } = zeige(false, einheitDerPerson);
    expect(html).toContain(name);
    expect(html).not.toContain(GELTUNG_UNKLAR_TEXT);
  });
  it("B1 (W171): Code ohne Person ohne eingeräumte Einheit — Hinweis statt leerer Tabelle", () => {
    const { html, name } = zeige(false);
    expect(html).toContain(GELTUNG_UNKLAR_TEXT);
    expect(html).not.toContain("<table");
    expect(html).not.toContain(name);
  });
});
