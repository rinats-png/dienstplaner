/* ==========================================================================
   E-15 SCHRITT 5 — Bereichsfilter in Lagebild (Besetzungsverlauf, Befunde der nächsten 14 Tage) und Prüfansicht

   Gleicher Umschalter wie auf der Startseite (bereichsAuswahl): plan.view.all „Alle Bereiche“ und jede Einheit,
   Schichtverantwortung nur ihre Einheit. Mit Einheit kommen Verlauf und Befunde nur aus engine/bereich.mjs; ohne Bedarf
   „kein Bedarf hinterlegt“, nie 0 oder ein betriebsweiter Wert.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { berlinZeitpunkt } from "../server/lib/zeiterfassung.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { migriere } from "../src/migration.js";
import { personenAngleichen } from "../server/lib/gestalt.mjs";
import { besetzungsVerlaufEinheit, pruefenEinheit } from "../server/lib/engine/bereich.mjs";
import { befundeFuer, pruefen } from "../src/lib/fachlogik.js";
import { addDays } from "../src/regelwerk.js";
import { BereichsVerlauf, befundeImBereich, Lagebild } from "../src/ansichten/lagebild.jsx";
import { Pruefung, pruefBefunde } from "../src/ansichten/pruefung.jsx";

const HEUTE = "2026-11-04";
const uhr = (datum, zeit) => new Date(berlinZeitpunkt(datum, zeit));
let A;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(uhr(HEUTE, "11:00"));
  A = await import("../src/App.jsx");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const ROLLEN = ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"];
const S2 = (n) => ({ mo_do: n, fr: n, sa: n, so: n });
function betrieb() {
  const m = A.leererMandant("Bereichs-Auswertung", "pflege");
  const { bedarf: _b, ...ohne } = m.einheiten[0];
  const DA = m.dienstarten[0].id;
  m.einheiten = [{ ...ohne, name: "WB Eins", bedarf: { [DA]: S2(3) } }, { ...ohne, id: "e2", name: "WB Zwei" },
    { ...ohne, id: "pool", name: "Springer", pool: true }];
  const e = m.einheiten[0].id;
  m.personen = [...ROLLEN.map((rolle, i) => ({ ...A.zugangsPerson(rolle, e, i + 1), id: rolle, vorname: "Test", nachname: rolle })),
    { ...A.zugangsPerson("mitarbeiter", "e2", 9), id: "b1", vorname: "Bea", nachname: "Zwei" }];
  m.abweichungen = { [`mitarbeiter|${HEUTE}`]: DA, [`b1|${HEUTE}`]: DA };
  m.erfassung = {}; m.einstempeln = {};
  return m;
}
function sitzFuer(m, rolle) {
  const mig = migriere({ version: 5, stand: 1, mandanten: [m] });
  if (!mig.ok) throw new Error(`Migration: ${mig.grund}`);
  const ms = bestandFuerRolle(personenAngleichen(mig.bestand), { rolle, person: rolle, betrieb: 0 }).mandanten[0];
  return { rolle: "kunde", db: { mandanten: [ms], session: { mandantId: ms.id, personId: rolle, rolle } }, mandant: ms,
    person: ms.personen.find((p) => p.id === rolle) };
}
const akt = new Proxy({}, { get: () => () => {} });
const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("Lagebild", () => {
  it("Besetzungsverlauf einer Einheit: 14 Tage aus besetzungsVerlaufEinheit; ohne Bedarf „kein Bedarf hinterlegt“", () => {
    const s = sitzFuer(betrieb(), "leitung");
    const e1 = s.mandant.einheiten[0].id;
    const v = besetzungsVerlaufEinheit(s.mandant, e1, HEUTE, 14);
    const html = renderToStaticMarkup(h(BereichsVerlauf, { m: s.mandant, einheit: e1, d0: HEUTE }));
    expect(html).toContain('aria-label="Besetzungsverlauf WB Eins"');
    expect((html.match(/<tr/g) || []).length).toBe(15);
    expect(text(html)).toContain(`${v[0].ist} von ${v[0].soll}`);
    const ohne = text(renderToStaticMarkup(h(BereichsVerlauf, { m: s.mandant, einheit: "e2", d0: HEUTE })));
    expect(ohne).toMatch(/kein Bedarf hinterlegt/);
    expect(ohne).not.toMatch(/von 0\b/);
  });
  it("Befunde der nächsten 14 Tage je Einheit aus pruefenEinheit; ohne Einheit wie bisher", () => {
    const s = sitzFuer(betrieb(), "leitung");
    const e1 = s.mandant.einheiten[0].id;
    expect(befundeImBereich(s, s.mandant, e1, HEUTE, addDays(HEUTE, 13)))
      .toEqual(befundeFuer(s, pruefenEinheit(s.mandant, e1, HEUTE, addDays(HEUTE, 13))));
    expect(befundeImBereich(s, s.mandant, null, HEUTE, addDays(HEUTE, 13)))
      .toEqual(befundeFuer(s, pruefen(s.mandant, HEUTE, addDays(HEUTE, 13))));
  });
  it("Leitung: Umschalter mit „Alle Bereiche“, ohne Verlauf; Schichtverantwortung: ihre Einheit mit Verlauf", () => {
    const m = betrieb();
    const lt = renderToStaticMarkup(h(Lagebild, { sitz: sitzFuer(m, "leitung"), oeffneTag: () => {}, akt }));
    expect(lt).toMatch(/aria-pressed="true"[^>]*>Alle Bereiche</);
    expect(lt).not.toContain("Besetzungsverlauf");
    const sv = renderToStaticMarkup(h(Lagebild, { sitz: sitzFuer(m, "subplaner"), oeffneTag: () => {}, akt }));
    expect(sv).not.toContain("Alle Bereiche");
    expect(sv).toContain('aria-label="Besetzungsverlauf WB Eins"');
  });
});

describe("Prüfansicht", () => {
  it("Befunde je Einheit aus pruefenEinheit; Umschalter mit „Alle Bereiche“", () => {
    const s = sitzFuer(betrieb(), "leitung");
    const e1 = s.mandant.einheiten[0].id;
    expect(pruefBefunde(s, e1, "2026-11-01", "2026-11-30"))
      .toEqual(befundeFuer(s, pruefenEinheit(s.mandant, e1, "2026-11-01", "2026-11-30")));
    expect(pruefBefunde(s, null, "2026-11-01", "2026-11-30")).toEqual(befundeFuer(s, pruefen(s.mandant, "2026-11-01", "2026-11-30")));
    const html = renderToStaticMarkup(h(Pruefung, { sitz: s, ym: "2026-11", setYm: () => {}, oeffneTag: () => {} }));
    expect(html).toMatch(/aria-pressed="true"[^>]*>Alle Bereiche</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>WB Zwei</);
  });
});

/* W14 L-3: Wie auf der Startseite (W14 L-1) fällt eine Schichtverantwortung ohne gültige eigene Einheit am Tag (Pool oder
   unbekannt) auch in Lagebild und Prüfansicht nicht auf betriebsweite Prüfungen und Ausblick zurück. */
describe("Schichtverantwortung ohne eigene Einheit (W14 L-3)", () => {
  const ohneEinheit = (ziel) => {
    const m = betrieb();
    const sv = m.personen.find((p) => p.id === "subplaner");
    Object.assign(sv, { bereich: ziel, zugehoerigkeit: (sv.zugehoerigkeit || []).map((z) => ({ ...z, einheitId: ziel })) });
    return sitzFuer(m, "subplaner");
  };
  for (const ziel of ["pool", "gibt-es-nicht"]) {
    it(`Lagebild, eigene Einheit „${ziel}“: „Kein Bereich zugeordnet“, keine Befunde, kein Ausblick`, () => {
      const s = ohneEinheit(ziel);
      expect(befundeImBereich(s, s.mandant, null, HEUTE, addDays(HEUTE, 13), { ohneBereich: true })).toEqual([]);
      const html = renderToStaticMarkup(h(Lagebild, { sitz: s, oeffneTag: () => {}, akt }));
      expect(text(html)).toContain("Kein Bereich zugeordnet");
      for (const k of ["Nächste 14 Tage", "Besetzung heute", "Schichtfolge der kommenden zwei Wochen", "Besetzungsverlauf",
        "Alle Bereiche", "Personalstärke"]) expect(html, k).not.toContain(k);
    });
    it(`Prüfansicht, eigene Einheit „${ziel}“: „Kein Bereich zugeordnet“ statt betriebsweiter Befunde`, () => {
      const s = ohneEinheit(ziel);
      expect(pruefBefunde(s, null, "2026-11-01", "2026-11-30", { ohneBereich: true })).toEqual([]);
      const html = renderToStaticMarkup(h(Pruefung, { sitz: s, ym: "2026-11", setYm: () => {}, oeffneTag: () => {} }));
      expect(text(html)).toContain("Kein Bereich zugeordnet");
      for (const k of ['aria-label="Befunde filtern"', "Alle Bereiche", "Keine Befunde"]) expect(html, k).not.toContain(k);
    });
  }
});
