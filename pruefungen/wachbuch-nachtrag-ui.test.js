/* ==========================================================================
   E-1/E-4 Wachbuch in der Oberfläche (Betreiberentscheidung 2026-12-03)

   Geprüft (synthetisch, renderToStaticMarkup):
     U1  Ansicht (wachbuch-ansicht.js): je Eintrag Verfasser, Erfassungszeit und Einheit — ohne Einheit steht „ohne Einheit“
         (Alteinträge transparent); Nachträge unter dem Ursprung mit Verfasser, Zeit und Bezug („zu 08:15 …“), Original unverändert.
     U2  Sichtbarkeit wie am Server: Beschäftigte sehen nur eigene Einträge, die Schichtverantwortung nur ihre Einheit.
     U3  Auswahl des Bezugs (nachtragZiele): nur sichtbare Ursprungseinträge desselben Objekts und Tages, nie ein Nachtrag.
     U4  Eintragsmaske: Feld „Bezug“ mit „— neuer Eintrag —“ und den Zielen; wachbuchAngabe nimmt nachtragZu nur mit Wert mit,
         nie vonId, erfasst oder einheitId.
     U5  Objekt- und Posten-Pflege: Auswahl der Einheit (nur mit Einheiten), „— wie das Objekt —“ beim Posten.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { WachbuchTagesVoll, nachtragZiele } from "../src/module/wachbuch-ansicht.js";
import { WachbuchEintrag, wachbuchAngabe } from "../src/module/wachbuch-eintrag.js";
import { PostenPflege } from "../src/module/posten-pflege.js";

const TAG = "2026-12-03";
const E = (id, extra = {}) => ({ id, datum: TAG, uhrzeit: "08:15", objektId: "o1", art: "vorkommnis", text: `Text ${id} (synthetisch)`,
  vonId: "a1", erfasst: "2026-12-03T08:20:00.000Z", ...extra });
const m = () => ({
  einheiten: [{ id: "e1", name: "Team Nord" }, { id: "e2", name: "Team Süd" }],
  personen: [{ id: "a1", vorname: "Anna", nachname: "Probe" }, { id: "l1", vorname: "Lea", nachname: "Leitung" }],
  objekte: [{ id: "o1", name: "Objekt Nord", einheitId: "e1", posten: [{ id: "po1", name: "Tor" }] }],
  postenPlan: { [`a1|${TAG}`]: "po1" },
  wachbuch: Object.fromEntries([
    E("wb-a", { einheitId: "e1" }),
    E("wb-b", { uhrzeit: "09:00", art: "hinweis" }),                                         // Alteintrag ohne Einheit
    E("wb-n", { uhrzeit: "08:30", text: "Nachtrag (synthetisch)", vonId: "l1", erfasst: "2026-12-03T10:05:00.000Z", nachtragZu: "wb-a", einheitId: "e1" }),
    E("wb-c", { uhrzeit: "10:00", vonId: "l1", einheitId: "e2" }),
  ].map((x) => [`${x.id}|${x.datum}`, x])),
});
const html = (props) => renderToStaticMarkup(h(WachbuchTagesVoll, { m: m(), datum: TAG, ...props }));

describe("E-1/E-4 Wachbuch: Oberfläche", () => {
  it("U1: Verfasser, Erfassungszeit, Einheit bzw. „ohne Einheit“; Nachtrag mit Verfasser, Zeit und Bezug", () => {
    const t = html({ zugriff: "voll" });
    expect(t).toContain("Text wb-a (synthetisch)");
    expect(t).toMatch(/von Anna Probe/);
    expect(t).toMatch(/erfasst 2026-12-03 08:20/);
    expect(t).toMatch(/Einheit: Team Nord/);
    expect(t).toMatch(/ohne Einheit/);
    expect(t).toMatch(/Nachtrag zu 08:15 \(Vorkommnis\)/);
    expect(t).toMatch(/von Lea Leitung, erfasst 2026-12-03 10:05/);
    expect(t).toContain("Nachtrag (synthetisch)");
    /* Der Nachtrag steht nicht als eigener Eintrag in der Liste. */
    expect(t.split("Nachtrag (synthetisch)").length).toBe(2);
  });

  it("U2: Sichtbarkeit wie am Server — eigene bzw. Einheit", () => {
    const eigene = html({ zugriff: "eigene", person: "a1" });
    expect(eigene).toContain("Text wb-a");
    expect(eigene).not.toContain("Text wb-c");
    expect(eigene).not.toContain("Nachtrag (synthetisch)");                                   // Nachtrag von l1: nicht eigen
    const sv = html({ zugriff: "einheit", eigeneEinheit: "e1" });
    expect(sv).toContain("Text wb-a");
    expect(sv).toContain("Nachtrag (synthetisch)");
    expect(sv).not.toContain("Text wb-b");                                                     // ohne Einheit: nie für die SV
    expect(sv).not.toContain("Text wb-c");
    expect(html({ zugriff: "keiner" })).not.toContain("Text wb-");
  });

  it("U3: Ziele eines Nachtrags — sichtbare Ursprungseinträge desselben Objekts und Tages", () => {
    expect(nachtragZiele(m(), { objektId: "o1", datum: TAG, zugriff: "voll" }).map((x) => x.id)).toEqual(["wb-a", "wb-b", "wb-c"]);
    expect(nachtragZiele(m(), { objektId: "o1", datum: TAG, zugriff: "eigene", person: "a1" }).map((x) => x.id)).toEqual(["wb-a", "wb-b"]);
    expect(nachtragZiele(m(), { objektId: "o9", datum: TAG, zugriff: "voll" })).toEqual([]);
    expect(nachtragZiele(m(), { objektId: "o1", datum: "2026-12-02", zugriff: "voll" })).toEqual([]);
  });

  it("U4: Eintragsmaske mit Bezug; hinaus geht nachtragZu nur mit Wert", () => {
    const k = { m: m(), datum: TAG, heute: TAG, person: "a1", wachbuchEintragen: true, wachbuchZugriff: "eigene",
      akt: { wachbuchEintragen: async () => ({}) } };
    const t = renderToStaticMarkup(h(WachbuchEintrag, { k }));
    expect(t).toMatch(/Bezug/);
    expect(t).toMatch(/— neuer Eintrag —/);
    expect(t).toMatch(/Nachtrag zu 08:15 · Vorkommnis/);
    expect(t).not.toMatch(/Nachtrag zu 10:00/);                                                // fremder Eintrag: nicht wählbar
    const basis = { id: "wb-x", datum: TAG, uhrzeit: "11:00", objektId: "o1", art: "hinweis", text: "t" };
    expect(Object.keys(wachbuchAngabe(basis)).sort()).toEqual(["art", "datum", "id", "objektId", "text", "uhrzeit"]);
    expect(wachbuchAngabe({ ...basis, nachtragZu: "" })).not.toHaveProperty("nachtragZu");
    expect(wachbuchAngabe({ ...basis, nachtragZu: "wb-a" })).toMatchObject({ nachtragZu: "wb-a" });
    expect(JSON.stringify(wachbuchAngabe({ ...basis, nachtragZu: "wb-a", ...(/** @type {any} */ ({ vonId: "x", erfasst: "y", einheitId: "e1" })) })))
      .not.toMatch(/vonId|erfasst|einheitId/);
  });

  it("U5: Pflege — Einheit an Objekt und Posten wählbar (nur mit Einheiten)", () => {
    const t = renderToStaticMarkup(h(PostenPflege, { m: m(), schreibe: () => {} }));
    expect(t).toMatch(/Einheit für das Wachbuch \(Objekt\)/);
    expect(t).toMatch(/Einheit für das Wachbuch \(Posten\)/);
    expect(t).toMatch(/— wie das Objekt —/);
    expect(t).toMatch(/Team Süd/);
    const ohne = renderToStaticMarkup(h(PostenPflege, { m: { ...m(), einheiten: [] }, schreibe: () => {} }));
    expect(ohne).not.toMatch(/Einheit für das Wachbuch/);
  });
});
