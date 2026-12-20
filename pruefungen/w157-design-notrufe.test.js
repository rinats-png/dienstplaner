/* ==========================================================================
   W157 Design 15 Notrufe (Koordinator 05.12.2026, Liste W102), Referenz design/referenz/ansichten/hell/15_Notrufe.
   - Kartenköpfe „Nicht bestätigt“, „Bestätigt“ und „Sieben Tage im Rückblick“ mit Symbolfeld und Unterzeile
     (vorhandenes Muster kartenkopf/symbolfeld). Die Zählung steht als Unterzeile statt als Pille rechts.
   - Haupt- und Seitenspalte reichen bis zum selben unteren Rand: Leitraster mit vorhandenem `style`.
   - Dieselben Texte, Knöpfe und Daten, kein neuer Zustand.
   - Aus der Referenz weggelassen, weil es das nicht gibt: Rückblick als Säulen je Wochentag. Der Bestand wird nach Art
     gezählt; Säulen je Tag bräuchten eine neue Auswertung.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { Notrufe } from "../src/ansichten/notrufe.jsx";

const quelle = readFileSync(new URL("../src/ansichten/notrufe.jsx", import.meta.url), "utf8");
/* Feste Uhr (QS-2/QS-4): Die Ansicht rechnet „vor … Min“ und den Rückblick über sieben Tage gegen die Uhr. */
const JETZT = Date.parse("2026-12-05T10:00:00Z");
const vor = (min) => new Date(JETZT - min * 60000).toISOString();
beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(JETZT); });
afterAll(() => { vi.useRealTimers(); });
const mandant = {
  personen: [{ id: "p1", vorname: "Anna", nachname: "Beispiel" }, { id: "p2", vorname: "Ben", nachname: "Muster" }],
  notrufe: [
    { id: "n1", art: "hilfe", personId: "p1", zeit: vor(19) },
    { id: "n2", art: "technik", personId: "p2", zeit: vor(50) },
    { id: "n3", art: "hilfe", personId: "p2", zeit: vor(3000), bestaetigt: vor(2996), durch: "C. Probe" },
  ],
};
const zeige = (sitz = { mandant, person: { rolle: "leitung" } }) =>
  renderToStaticMarkup(h(Notrufe, { sitz, akt: {} }));

describe("W157 Notrufe: Kartenköpfe mit Symbolfeld, Spalten bis zum selben Rand", () => {
  it("Nicht bestätigt und Bestätigt: Symbolfeld vor dem Titel, Zählung als Unterzeile statt Pille", () => {
    const x = zeige();
    expect(x).toMatch(/class="kartenkopf"><span class="symbolfeld klein danger" aria-hidden="true">[\s\S]*?<\/span><span>Nicht bestätigt<small>2 offen<\/small>/);
    expect(x).toMatch(/class="kartenkopf"><span class="symbolfeld klein a1" aria-hidden="true">[\s\S]*?<\/span><span>Bestätigt<small>letzte 1<\/small>/);
    expect(quelle).not.toContain("<Pill");
  });

  it("Sieben Tage im Rückblick: Kopf mit Symbolfeld, Unterzeile mit der Zahl der Meldungen, Karte füllt die Spalte", () => {
    const x = zeige();
    expect(x).toMatch(/<h2 class="stitel"><span class="kartenkopf"><span class="symbolfeld klein a2" aria-hidden="true">[\s\S]*?<\/span><span>Sieben Tage im Rückblick<small>3 Meldungen<\/small>/);
    expect(quelle).toMatch(/Meldungen"\}<\/small><\/span><\/span>\} style=\{\{ flex: 1 \}\}>/);
    expect(quelle).toContain('<Leitraster seiteBreite={480} style={{ alignItems: "stretch" }}');
    expect(quelle).toContain("<Card style={{ flex: 1 }}>");
  });

  it("Inhalte unverändert: Übernehme ich je offene Meldung, Rückblick nach Art (keine Säulen je Tag)", () => {
    const x = zeige();
    expect((x.match(/>Übernehme ich<\/button>/g) || []).length).toBe(2);
    expect(x).toContain("Mittlere Quittierzeit");
    expect(x).toContain("Hilfe angefordert");
    expect(quelle).toContain("<Balkenzeile key={x.id}");
    expect(x).not.toMatch(/>Mo<|>Di<|>Mi</);
  });
});

describe("FB3-14 Notrufe: Übernehme ich nur mit plan.edit.unit", () => {
  it.each(["leitung", "planer", "subplaner"])("Rolle %s sieht den Knopf je offene Meldung", (rolle) => {
    const x = zeige({ mandant, person: { rolle } });
    expect((x.match(/>Übernehme ich<\/button>/g) || []).length).toBe(2);
  });

  it.each([
    ["mitarbeiter", { mandant, person: { rolle: "mitarbeiter" } }],
    ["betriebsrat", { mandant, person: { rolle: "betriebsrat" } }],
    ["betreiber", { mandant, rolle: "betreiber", person: { rolle: "leitung" } }],
    ["ohne person", { mandant }],
    ["ohne plan.edit.unit in matrix", { mandant: { ...mandant, matrix: { subplaner: ["plan.view.unit"] } }, person: { rolle: "subplaner" } }],
  ])("%s sieht die offenen Meldungen ohne Übernehme-ich-Knopf", (_, sitz) => {
    const x = zeige(sitz);
    expect(x).toContain("Nicht bestätigt");
    expect(x).toContain("Hilfe angefordert");
    expect(x).not.toContain("Übernehme ich");
  });
});
