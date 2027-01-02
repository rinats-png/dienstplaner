/* ==========================================================================
   W7 (2026-12-03, Modulprüfung Ende zu Ende): Beschriftung der Datensätze im Ausnahmeweg Art. 16/17/18 DSGVO

   Befund W7-1 (lokal gegen server.mjs, synthetisch): Schaltet die Leitung das Wachbuch aus und öffnet den Ausnahmeweg, steht als
   Datensatz nur die interne Kennung „wb-4d7c…|2026-12-03“. Ebenso bei Bereitschaft („p1|2026-12-03“, Wert ist ein Objekt) und
   Rotation (Kennung der Rotation). Die Leitung kann so nicht erkennen, welcher Datensatz zur antragstellenden Person gehört —
   der Weg ist für Art. 17 praktisch nicht bedienbar. Ursache: datensatzText (src/module/kern.jsx) nennt bei Objektwerten nur
   `name`/`titel`, sonst die Kennung.
   Soll: Person (Verfasser bzw. betroffene Person), Tag und Inhalt in Klartext; die Kennung nur, wenn nichts Lesbares da ist.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { datensatzObjektText, eintraegeListe } from "../src/module/ausnahmeweg.js";
import { AusnahmewegKarte } from "../src/module/kern.jsx";
import { modulVon } from "../server/lib/branchenmodule.mjs";

const M = {
  personen: [{ id: "p1", vorname: "Testwache", nachname: "Lerche" }, { id: "p2", vorname: "Testwache", nachname: "Ahorn" }],
  einheiten: [{ id: "e1", name: "Schichtgruppe 1" }],
  objekte: [{ id: "o1", name: "Testobjekt Nord", posten: [] }],
  bereitschaftStufen: [{ id: "st1", name: "Stufe A", art: "bereitschaft" }],
  wachbuch: { "wb-4d7c16adccde6d4a76|2026-12-03": { id: "wb-4d7c16adccde6d4a76", datum: "2026-12-03", uhrzeit: "07:15", objektId: "o1",
    art: "kontrollgang", text: "Rundgang ohne Befund", vonId: "p1", erfasst: "2026-12-03T06:20:00.000Z" } },
  bereitschaft: { "p2|2026-12-04": { stufe: "st1", beginn: "20:00", ende: "06:00" } },
  rotationen: { "rot-1": { personId: "p2", art: "einsatz", einheitId: "e1", von: "2026-12-01", bis: "2026-12-14" } },
};
const nameVon = (m, id) => { const p = m.personen.find((x) => x.id === id); return p ? `${p.vorname} ${p.nachname}` : ""; };
const datum = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const text = (modul, feld) => {
  const x = eintraegeListe(M, modulVon(modul)).find((e) => e.feld === feld);
  return datensatzObjektText(M, x, nameVon, datum);
};

describe("W7-1: Datensätze im Ausnahmeweg lesbar", () => {
  it("Wachbuch: Verfasser, Tag, Uhrzeit, Art, Objekt und Text — keine interne Kennung", () => {
    const t = text("wachbuch", "wachbuch");
    expect(t).toBe("Testwache Lerche, 03.12.2026, 07:15: Kontrollgang Testobjekt Nord – Rundgang ohne Befund");
    expect(t).not.toContain("wb-4d7c");
  });
  it("Bereitschaft: Person, Tag, Stufe und Zeit", () => {
    expect(text("bereitschaftsdienst", "bereitschaft")).toBe("Testwache Ahorn, 04.12.2026: Stufe A 20:00–06:00");
  });
  it("Rotation: Person, Art, Einheit und Zeitraum", () => {
    expect(text("rotation", "rotationen")).toBe("Testwache Ahorn: Einsatz Schichtgruppe 1, 01.12.2026–14.12.2026");
  });
  it("Sachdaten mit Namen wie bisher; ohne Lesbares die Kennung", () => {
    expect(datensatzObjektText(M, { feld: "bereitschaftStufen", schluessel: "st1", wert: M.bereitschaftStufen[0] }, nameVon, datum)).toBe("Stufe A");
    expect(datensatzObjektText(M, { feld: "unbekannt", schluessel: "x-9", wert: { a: 1 } }, nameVon, datum)).toBe("x-9");
  });
  it("Text des Wachbuchs gekürzt (höchstens 60 Zeichen)", () => {
    const lang = { ...M, wachbuch: { "wb-1|2026-12-03": { ...M.wachbuch["wb-4d7c16adccde6d4a76|2026-12-03"], id: "wb-1", text: "x".repeat(200) } } };
    const x = eintraegeListe(lang, modulVon("wachbuch"))[0];
    expect(datensatzObjektText(lang, x, nameVon, datum)).toMatch(/– x{59}…$/);
  });
  it("Karte (kern.jsx) zeigt die lesbare Beschriftung", () => {
    const html = renderToStaticMarkup(h(AusnahmewegKarte, { m: M, mod: modulVon("wachbuch"), onAusfuehren: () => {} }));
    expect(html).toContain("Testwache Lerche, 03.12.2026, 07:15: Kontrollgang Testobjekt Nord");
    expect(html).not.toContain("wb-4d7c16adccde6d4a76|");
  });
});
