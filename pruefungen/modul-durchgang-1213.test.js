/* Durchgang der Branchenmodule (13.12.2026): Entwürfe der Pflegemasken folgen dem gespeicherten Stand, keine Sackgasse beim
   Wachbuch ohne Modul Posten, benötigtes Modul wird genannt, Texte der Übersichten. */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BereichsUebersicht } from "../src/module/bereichsplan.jsx";
import { BereitschaftsUebersicht } from "../src/module/bereitschaftsdienst.jsx";
import { WachbuchTagesVoll } from "../src/module/wachbuch-ansicht.js";
import { BranchenModule } from "../src/module/kern.jsx";
import { entwurfFolgen } from "../src/module/modul-pflege.js";

beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-14T08:00:00Z")); });
afterAll(() => { vi.useRealTimers(); });

const html = (el) => renderToStaticMarkup(el);

describe("Entwurf folgt dem gespeicherten Stand", () => {
  const z = { basis: JSON.stringify([1]), wert: [1], veraltet: false };
  it("unbearbeitet: übernimmt den neuen Stand", () => {
    expect(entwurfFolgen(z, [1, 2])).toEqual({ basis: "[1,2]", wert: [1, 2], veraltet: false });
  });
  it("eigene Speicherung kommt an: nicht veraltet", () => {
    expect(entwurfFolgen({ ...z, wert: [1, 3] }, [1, 3])).toEqual({ basis: "[1,3]", wert: [1, 3], veraltet: false });
  });
  it("bearbeitet und fremde Änderung darunter: Eingabe bleibt, veraltet", () => {
    expect(entwurfFolgen({ ...z, wert: [9] }, [1, 2])).toEqual({ basis: "[1,2]", wert: [9], veraltet: true });
  });
});

describe("Texte der Moduloberflächen", () => {
  const einheiten = [{ id: "e1", bereiche: [{ id: "b1", name: "A" }] }];
  it("Bereichsplan: Mehrzahl und Artikel je Branche", () => {
    const s = html(h(BereichsUebersicht, { m: { branche: "feuerwehr", einheiten }, einheitId: "e1", datum: "2026-11-14", dienstId: "F",
      personenImDienst: [{ id: "p1", vorname: "A", nachname: "B" }] }));
    expect(s).toContain('aria-label="Wachabteilungen am 2026-11-14"');
    expect(s).toContain("nicht zugeordnet zu einer Wachabteilung");
  });
  it("Bereitschaft: Stunden mit Dezimalkomma", () => {
    const s = html(h(BereitschaftsUebersicht, { datum: "2026-11-14", m: { bereitschaftStufen: [{ id: "s", name: "I", art: "bereitschaft", faktor: 0.5 }],
      bereitschaft: { "p1|2026-11-14": { stufe: "s", beginn: "16:00", ende: "23:00" } } } }));
    expect(s).toContain("Arbeitszeit 7 h");
    expect(s).toContain("Vergütung 3,5 h");
  });
  it("Wachbuch ohne Objekte und ohne Modul Posten nennt den Weg", () => {
    const s = html(h(WachbuchTagesVoll, { m: {}, datum: "2026-11-14", zugriff: "voll" }));
    expect(s).toContain("Modul „Objektbezogene Posten“");
  });
  it("eingeschaltet, aber Abhängigkeit aus: das benötigte Modul wird genannt", () => {
    const m = { id: "m1", pakete: ["industrie"], einstellungen: { branchenmodule: { maschinenqual: { an: true } } } };
    const s = html(h(BranchenModule, { sitz: { mandant: m }, akt: {}, darf: () => false }));
    expect(s).toContain("(benötigt: „Anlagenbindung“)");
  });
});
