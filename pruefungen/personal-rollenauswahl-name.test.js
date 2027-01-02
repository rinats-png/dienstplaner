/* ==========================================================================
   PERSONAL — DIE ROLLENAUSWAHL HAT EINEN ZUGÄNGLICHEN NAMEN (WCAG 4.1.2)

   Gefunden in der Abnahme V4 Strang A (Befund A-5, 2026-11-13): axe-core
   meldete auf der Ansicht „Personal" der Leitung „select-name" (critical):
   Die Rollenauswahl je Zeile ist ein <select> ohne Beschriftung — ein
   Bildschirmleser sagt nur „Auswahlfeld, Planer", nicht wessen Rolle.

   Geprüft wird, was React rendert (echte Komponente, Betrieb aus dem
   Konstruktor der Oberfläche, Sicht der Leitung wie vom Server geliefert):
   Jedes <select> der Personalliste trägt einen Namen, der die Person nennt.

   Aufruf: npx vitest run pruefungen/personal-rollenauswahl-name.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { personenAngleichen } from "../server/lib/gestalt.mjs";
import { migriere } from "../src/migration.js";

let A, Personal;
beforeAll(async () => {
  A = await import("../src/App.jsx");
  ({ Personal } = await import("../src/ansichten/personal.jsx"));
}, 120000);

function sitzLeitung() {
  const m = A.leererMandant("Rollenauswahl-Prüfung", "pflege");
  const e = m.einheiten[0].id;
  m.personen = [["leitung", "Lea", "Leitung"], ["planer", "Pia", "Planung"], ["mitarbeiter", "Mara", "Muster"]]
    .map(([rolle, vorname, nachname], i) => ({ ...A.zugangsPerson(rolle, e, i + 1), id: rolle, vorname, nachname }));
  const mig = migriere({ version: 5, stand: 1, mandanten: [m] });
  if (!mig.ok) throw new Error(`Migration: ${mig.grund}`);
  const ms = bestandFuerRolle(personenAngleichen(mig.bestand), { rolle: "leitung", person: "leitung", betrieb: 0 }).mandanten[0];
  return { rolle: "leitung", db: { mandanten: [ms], session: { mandantId: ms.id, personId: "leitung", rolle: "leitung" } },
    mandant: ms, person: ms.personen.find((p) => p.id === "leitung") };
}
const akt = new Proxy({}, { get: () => () => {} });

describe("Personal: Rollenauswahl je Zeile", () => {
  it("jedes <select> hat einen Namen mit der Person (aria-label)", () => {
    const html = renderToStaticMarkup(h(Personal, { sitz: sitzLeitung(), ym: "2026-11", akt, oeffnePerson: () => {} }));
    const selects = html.match(/<select\b[^>]*>/g) || [];
    expect(selects.length, "Die Leitung sieht Rollenauswahlen für Planung und Beschäftigte").toBeGreaterThanOrEqual(2);
    for (const s of selects) expect(s, s).toMatch(/aria-label="[^"]*\S[^"]*"/);
    expect(html).toContain('aria-label="Rolle von Pia Planung"');
    expect(html).toContain('aria-label="Rolle von Mara Muster"');
  });
});

/* P-2 (docs/acc45/IMPORT-RESTLISTE-2026-12.md): Karte „Erster Schritt“ im leeren Betrieb. axe meldete label-content-name-mismatch
   (WCAG 2.5.3, serious): aria-label „Liste einlesen“ / „Person einzeln anlegen“ wich vom längeren sichtbaren Text ab
   („Einzeln anlegen …“). Jetzt ohne aria-label: der Name kommt aus dem Inhalt und beginnt mit dem sichtbaren Titel. */
function sitzLeererBetrieb() {
  const s = sitzLeitung();
  const ms = { ...s.mandant, personen: s.mandant.personen.filter((p) => p.id === "leitung") };
  return { ...s, mandant: ms, db: { ...s.db, mandanten: [ms] } };
}
describe("Personal: Karte „Erster Schritt“ (leerer Betrieb)", () => {
  it("beide Kartenknöpfe ohne aria-label, Name aus dem Inhalt beginnt mit dem sichtbaren Titel", () => {
    const html = renderToStaticMarkup(h(Personal, { sitz: sitzLeererBetrieb(), ym: "2026-11", akt, oeffnePerson: () => {} }));
    expect(html).toContain("Erster Schritt");
    const karten = [...html.matchAll(/<div class="karte"([^>]*)>([\s\S]*?)<\/span><\/div>/g)];
    expect(karten.map((k) => k[1].includes('role="button"'))).toEqual([true, true]);
    for (const [, attr] of karten) expect(attr, attr).not.toMatch(/aria-label(ledby)?=/);
    const text = karten.map((k) => k[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
    expect(text[0]).toMatch(/^Liste einlesen Aus Excel, CSV oder einem Personalsystem\..* Importieren$/);
    expect(text[1]).toMatch(/^Einzeln anlegen Name, Einheit, Wochenstunden\..* Person hinzufügen$/);
  });
  it("Gegenprobe: mit Personal keine Karte", () => {
    const html = renderToStaticMarkup(h(Personal, { sitz: sitzLeitung(), ym: "2026-11", akt, oeffnePerson: () => {} }));
    expect(html).not.toContain("Erster Schritt");
  });
});
