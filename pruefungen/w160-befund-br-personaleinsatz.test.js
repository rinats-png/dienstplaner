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
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { demobestand } from "../src/lib/fachlogik.js";
import { bestandFuerAntwort } from "../server/lib/rechte.mjs";
import { Einsatzplan } from "../src/ansichten/einsatzplan.jsx";

beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-09-29T07:00:00Z")); });
afterAll(() => { vi.useRealTimers(); });

const akt = new Proxy({}, { get: () => () => {} });
let roh = null;
function zeige(personImCode) {
  roh = roh || demobestand();
  const br = roh.mandanten[0].personen.find((p) => p.rolle === "betriebsrat" && p.status === "aktiv");
  const sicht = bestandFuerAntwort(JSON.parse(JSON.stringify(roh)), { rolle: "betriebsrat", person: personImCode ? br.id : null, betrieb: 0 });
  const m = sicht.mandanten[0];
  /* Sitzungsperson wie in der Oberfläche: die erste aktive Person der Rolle. */
  const person = m.personen.find((p) => p.id === br.id);
  const html = renderToStaticMarkup(h(Einsatzplan, { sitz: { rolle: "betriebsrat", mandant: m, person }, ym: "2026-09", setYm() {}, akt, oeffnePerson() {} }));
  return { html, name: `${br.nachname}, ${br.vorname}` };
}

describe("W160 B1: Personaleinsatz des Betriebsrats", () => {
  it("Gegenprobe: mit personengebundenem Code stehen die Personen seiner Einheit in der Tabelle", () => {
    const { html, name } = zeige(true);
    expect(html).toContain(name);
  });
  it.fails("Befund (offen): mit Code ohne Person bleibt die Tabelle leer", () => {
    const { html, name } = zeige(false);
    expect(html).toContain(name);
  });
});
