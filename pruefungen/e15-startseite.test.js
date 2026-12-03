/* ==========================================================================
   E-15 SCHRITT 4 — Bereichsumschalter auf der Startseite (Ansicht 00) und Bedarfspflege je Einheit

   Geprüft wird, was React rendert (wie startseite.test.js: Betrieb aus leererMandant, Sicht der Rolle aus
   bestandFuerRolle):
     - Umschalter nach Recht: plan.view.all → „Alle Bereiche“ und jede Einheit (ohne Springerpool);
       Schichtverantwortung nur die eigene Einheit, ohne „Alle Bereiche“; Beschäftigte ohne Umschalter;
     - Kacheln je Einheit nur aus engine/bereich.mjs (Bedarf der Einheit, Einsatzbereich am Tag);
     - ohne Bedarf „kein Bedarf hinterlegt“ — kein Ring, keine 0/0, kein betriebsweiter Wert;
     - Bedarfspflege in der Dienstarten-Ansicht: nur mit org.edit/pattern.edit, speichert über akt.setzeEinheitBedarf.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { berlinZeitpunkt } from "../server/lib/zeiterfassung.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { migriere } from "../src/migration.js";
import { personenAngleichen } from "../server/lib/gestalt.mjs";
import { bereichsLageTag, pruefenEinheit, besetzungEinheit } from "../server/lib/engine/bereich.mjs";
import { tageslage } from "../src/komponenten/startkacheln.jsx";
import { ausgleichPruefen } from "../src/lib/fachlogik.js";
import * as S from "../src/komponenten/startkacheln.jsx";
import { BedarfJeEinheit, bedarfZumSpeichern } from "../src/ansichten/dienstarten.jsx";

const HEUTE = "2026-11-04";
const uhr = (datum, zeit) => new Date(berlinZeitpunkt(datum, zeit));
const tagMinus = (d, n) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) - n)).toISOString().slice(0, 10);
let A;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(uhr(HEUTE, "11:00"));
  A = await import("../src/App.jsx");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const ROLLEN = ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"];
const S2 = (n) => ({ mo_do: n, fr: n, sa: n, so: n });
let DA;
/* e1 mit Bedarf (Frühdienst 3), e2 ohne Bedarf, Springerpool. subplaner und mitarbeiter in e1, b1 in e2, sp im Pool
   (heute nach e1 eingesetzt). */
function betrieb({ bedarfE1 = true } = {}) {
  const m = A.leererMandant("Bereichs-Prüfung", "pflege");
  const e0 = m.einheiten[0];
  DA = m.dienstarten[0].id;
  const { bedarf: _b, ...ohne } = e0;
  m.einheiten = [{ ...ohne, name: "WB Eins", ...(bedarfE1 ? { bedarf: { [DA]: S2(3) } } : {}) },
    { ...ohne, id: "e2", name: "WB Zwei" }, { ...ohne, id: "pool", name: "Springer", pool: true }];
  const e = m.einheiten[0].id;
  m.personen = [...ROLLEN.map((rolle, i) => ({ ...A.zugangsPerson(rolle, e, i + 1), id: rolle, vorname: "Test", nachname: rolle })),
    { ...A.zugangsPerson("mitarbeiter", "e2", 9), id: "b1", vorname: "Bea", nachname: "Zwei" },
    { ...A.zugangsPerson("mitarbeiter", "pool", 10), id: "sp", vorname: "Sam", nachname: "Springer", springer: true }];
  m.abweichungen = { [`mitarbeiter|${HEUTE}`]: DA, [`b1|${HEUTE}`]: DA, [`sp|${HEUTE}`]: DA };
  m.einsatzbereiche = { [`sp|${HEUTE}`]: e };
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
const bento = (s, einheit) => renderToStaticMarkup(h(S.StartBento, { sitz: s, oben: [], d0: HEUTE, gehZu: () => {}, oeffneTag: () => {}, einheit }));
const start = (s) => renderToStaticMarkup(h(A.Prioritaeten, { sitz: s, akt, gehZu: () => {}, oeffneTag: () => {} }));

describe("Umschalter nach Recht", () => {
  it("Leitung und Planung: „Alle Bereiche“ und jede Einheit ohne Pool; Schichtverantwortung: nur die eigene; Beschäftigte: keiner", () => {
    const m = betrieb();
    for (const r of ["leitung", "planer"]) {
      const a = S.bereichsAuswahl(sitzFuer(m, r));
      expect(a, r).toEqual({ alle: true, einheiten: [{ id: m.einheiten[0].id, name: "WB Eins" }, { id: "e2", name: "WB Zwei" }] });
    }
    expect(S.bereichsAuswahl(sitzFuer(m, "subplaner"))).toEqual({ alle: false, einheiten: [{ id: m.einheiten[0].id, name: "WB Eins" }] });
    expect(S.bereichsAuswahl(sitzFuer(m, "mitarbeiter"))).toBeNull();
  });
  it("Startseite: Leitung beginnt mit „Alle Bereiche“ (gedrückt), die Schichtverantwortung mit ihrer Einheit ohne „Alle Bereiche“", () => {
    const m = betrieb();
    const lt = start(sitzFuer(m, "leitung"));
    expect(lt).toMatch(/<nav[^>]*class="st-bereich"[^>]*aria-label="Bereich"/);
    expect(lt).toMatch(/aria-pressed="true"[^>]*>Alle Bereiche</);
    expect(lt).toMatch(/aria-pressed="false"[^>]*>WB Zwei</);
    const sv = start(sitzFuer(m, "subplaner"));
    expect(sv).not.toContain("Alle Bereiche");
    expect(sv).toMatch(/aria-pressed="true"[^>]*>WB Eins</);
    expect(sv).not.toContain("WB Zwei");
    expect(start(sitzFuer(m, "mitarbeiter"))).not.toContain('class="st-bereich"');
  });
});

/* W14 L-1: Eine Schichtverantwortung ohne gültige eigene Einheit (Pool oder keine am Tag) fällt nicht auf die
   betriebsweite Startansicht zurück — betriebsweiter Bedarf gegen ihre eingeschränkte Sicht wäre genau das, was E-15
   ausschließt. Stattdessen „Kein Bereich zugeordnet“, ohne Kacheln für Bedarf und Besetzung. */
describe("Schichtverantwortung ohne eigene Einheit (W14 L-1)", () => {
  const ohneEinheit = (ziel) => {
    const m = betrieb();
    const sv = m.personen.find((p) => p.id === "subplaner");
    Object.assign(sv, { bereich: ziel, zugehoerigkeit: (sv.zugehoerigkeit || []).map((z) => ({ ...z, einheitId: ziel })) });
    return sitzFuer(m, "subplaner");
  };
  for (const ziel of ["pool", "gibt-es-nicht"]) it(`eigene Einheit „${ziel}“: kein Umschalter, kein Bedarf, keine Besetzung`, () => {
    const s = ohneEinheit(ziel);
    expect(S.bereichsAuswahl(s)).toEqual({ alle: false, einheiten: [], ohneBereich: true });
    const html = start(s);
    expect(text(html)).toContain("Kein Bereich zugeordnet");
    for (const k of ["Plätzen besetzt", 'aria-label="Heute im Dienst"', 'aria-label="Diese Woche"', 'aria-label="Prüfung"',
      'aria-label="Intelligence"', "Alle Bereiche"]) expect(html, k).not.toContain(k);
    expect(html).toContain('aria-label="Heute zu erledigen"');
  });
});

/* W13 Info zu 0935dafa: ausgleichSpitze mit Einheit (E-15) und W2-Folgeauftrag (aktiveImAusgleich) zusammen — wer im
   Ausgleichszeitraum ausgetreten ist, zählt in der Einheit, in der er eingesetzt war, und nur dort. */
describe("ausgleichSpitze je Einheit mit Austritt im Zeitraum (W13 Info)", () => {
  it("die ausgetretene Person aus e1 bestimmt die Spitze von e1, nicht die von e2", () => {
    const m = betrieb();
    const e1 = m.einheiten[0].id;
    m.einstellungen = { ...m.einstellungen, ausgleichWochen: 2 };
    m.dienstarten = [...m.dienstarten, { ...m.dienstarten[0], id: "LANG", name: "Lang", start: "06:00", ende: "18:30", pause: 30 }];
    const aus = tagMinus(HEUTE, 2);
    m.personen.push({ ...A.zugangsPerson("mitarbeiter", e1, 11), id: "weg", vorname: "Wim", nachname: "Weg", eintritt: "2020-01-01", austritt: aus });
    for (let i = 2; i <= 13; i++) m.abweichungen[`weg|${tagMinus(HEUTE, i)}`] = "LANG";
    const voll = sitzFuer(m, "leitung").mandant;
    const p = voll.personen.find((x) => x.id === "weg");
    expect(p, "Person bleibt im Bestand").toBeTruthy();
    const e = ausgleichPruefen(voll, p, HEUTE);
    expect(e && !e.nichtVerfuegbar, "Gegenprobe: Ausgleich der Person berechenbar").toBe(true);
    const wocheP = Math.round(e.durchschnitt * 6 * 10) / 10;
    expect(S.ausgleichSpitze(voll, HEUTE, e1).woche).toBeGreaterThanOrEqual(wocheP);
    const e2 = S.ausgleichSpitze(voll, HEUTE, "e2");
    expect(e2 === null || e2.woche < wocheP).toBe(true);
  });
});

describe("Kacheln je Einheit", () => {
  it("Heute im Dienst: Ring aus dem Bedarf der Einheit, Springer im Einsatzbereich zählt mit; nie der Betriebswert", () => {
    const m = betrieb();
    const s = sitzFuer(m, "leitung");
    const e1 = m.einheiten[0].id;
    const l = bereichsLageTag(s.mandant, e1, HEUTE);
    expect(l).toMatchObject({ soll: 3, ist: 2 });
    const html = bento(s, e1);
    expect(html).toContain('aria-label="2 von 3 Plätzen besetzt"');
    expect(text(html)).toContain("WB Eins");
    const alle = tageslage(s.mandant, HEUTE);
    if (alle.soll !== 3) expect(html).not.toContain(`aria-label="${alle.ist} von ${alle.soll} Plätzen besetzt"`);
    expect(bento(s, null)).toContain(alle.soll > 0 ? `aria-label="${alle.ist} von ${alle.soll} Plätzen besetzt"` : "Heute ist kein Bedarf festgelegt.");
  });
  it("ohne Bedarf: „kein Bedarf hinterlegt“, kein Ring, keine 0/0 — Eingeteilte stehen trotzdem da", () => {
    const s = sitzFuer(betrieb(), "leitung");
    const html = bento(s, "e2");
    const t = text(html);
    expect(t).toMatch(/kein Bedarf hinterlegt/i);
    expect(html).not.toContain("Plätzen besetzt");
    expect(t).not.toMatch(/\b0\/0\b/);
    expect(t).toMatch(/Eingeteilt 1|Eingestempelt 0 von 1/);
    /* Diese Woche: kein betriebsweiter Puffer als Bereichswert. */
    expect(t).not.toMatch(/Puffer/);
  });
  it("Diese Woche je Einheit: nur Dienste mit Bedarf der Einheit; Betriebswerte (Belastbarkeit) fehlen", () => {
    const s = sitzFuer(betrieb(), "leitung");
    const e1 = s.mandant.einheiten[0].id;
    const t = text(bento(s, e1));
    expect(t).not.toMatch(/Puffer/);
    expect(t).toContain("Bedarf und Besetzung dieses Bereichs");
    expect(besetzungEinheit(s.mandant, e1, HEUTE)[DA].soll).toBe(3);
  });
  it("Prüfung je Einheit: Befunde aus pruefenEinheit", () => {
    const s = sitzFuer(betrieb(), "subplaner");
    const e1 = s.mandant.einheiten[0].id;
    const n = pruefenEinheit(s.mandant, e1, "2026-11-01", HEUTE).length;
    expect(text(bento(s, e1))).toMatch(new RegExp(`Prüfung Dieser Monat bis heute ${n} Befund`));
  });
  it("Schichtverantwortung: Startseite rechnet ihre Einheit aus ihrer Sicht", () => {
    const s = sitzFuer(betrieb(), "subplaner");
    const e1 = s.mandant.einheiten[0].id;
    const l = bereichsLageTag(s.mandant, e1, HEUTE);
    expect(start(s)).toContain(`aria-label="${l.ist} von ${l.soll} Plätzen besetzt"`);
  });
});

describe("Bedarfspflege je Einheit (Dienstarten-Ansicht)", () => {
  it("bedarfZumSpeichern: leer heißt kein Bedarf (Dienstart fehlt), ganze Zahlen 0..999, sonst Fehler", () => {
    expect(bedarfZumSpeichern({ F: { mo_do: "2", fr: "2", sa: "1", so: "1" }, N: { mo_do: "", fr: "", sa: "", so: "" } }))
      .toEqual({ bedarf: { F: { mo_do: 2, fr: 2, sa: 1, so: 1 } } });
    expect(bedarfZumSpeichern({})).toEqual({ bedarf: {} });
    expect(bedarfZumSpeichern({ F: { mo_do: "2", fr: "", sa: "1", so: "1" } }).fehler).toBeTruthy();
    expect(bedarfZumSpeichern({ F: { mo_do: "1000", fr: "1", sa: "1", so: "1" } }).fehler).toBeTruthy();
    expect(bedarfZumSpeichern({ F: { mo_do: "1.5", fr: "1", sa: "1", so: "1" } }).fehler).toBeTruthy();
  });
  it("Leitung sieht die Pflege mit „kein Bedarf hinterlegt“ für e2; ohne org.edit/pattern.edit keine Pflege", () => {
    const m = betrieb();
    const lt = renderToStaticMarkup(h(BedarfJeEinheit, { sitz: sitzFuer(m, "leitung"), akt }));
    expect(lt).toContain('aria-label="Bedarf je Einheit"');
    expect(text(lt)).toContain("WB Zwei");
    expect(text(lt)).toMatch(/WB Zwei.*kein Bedarf hinterlegt/);
    expect(text(lt)).not.toContain("Springer");
    expect(lt).toContain("Bedarf bearbeiten");
    const sv = renderToStaticMarkup(h(BedarfJeEinheit, { sitz: sitzFuer(m, "subplaner"), akt }));
    expect(sv).not.toContain("Bedarf bearbeiten");
  });
});
