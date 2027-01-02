/* ==========================================================================
   „DAS WARTET AUF DICH“ NACH RECHTEN (W8, Befund aus der Nachabnahme 43, 2026-12-03)

   Auf dem Telefon sah die Rolle `mitarbeiter` unter „Das wartet auf dich“
   „Heute 10× unterbesetzt“ und „130 kritische Befunde in 14 Tagen“. Die
   Seed-Person hatte keine Leitungsrechte: tagesaufgaben() gab beide Einträge
   jedem mit `plan.view.unit` — das haben auch Beschäftigte und Betriebsrat.
   Gemeint war der Block „Für Planung und Leitung“: Aufgaben für die, die die
   Besetzung ändern können (`plan.edit.unit`). Die Befunde führen in die
   Prüfung (`pruef`, `plan.view.all`); ohne dieses Recht wäre der Eintrag
   eine tote Verknüpfung.

   Die Daten selbst sind kein Leck: Den Plan der eigenen Einheit bekommen
   Beschäftigte nach RECHTEMATRIX und sicht.mjs, befundeFuer() lässt
   Befunde aus Personendaten weg. Darum keine Serveränderung.

   Geprüft wird mit echten Funktionen aus src/App.jsx und dem Bestand, wie
   bestandFuerRolle ihn der Rolle ausliefert, bei fester Uhr.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { berlinZeitpunkt } from "../server/lib/zeiterfassung.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { migriere } from "../src/migration.js";
import { personenAngleichen } from "../server/lib/gestalt.mjs";
import { BEREICHE, ansichtErlaubt } from "../src/app/navigation.js";

const HEUTE = "2026-11-04";
let A;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(berlinZeitpunkt(HEUTE, "11:00")));
  A = await import("../src/App.jsx");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const ROLLEN = ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"];

/** Kleiner Betrieb: eine Person je Rolle, keine Einteilungen — heute ist also unterbesetzt. */
function betrieb() {
  const m = A.leererMandant("Aufgaben-Prüfung", "pflege");
  const e = m.einheiten[0].id;
  m.personen = ROLLEN.map((rolle, i) => ({ ...A.zugangsPerson(rolle, e, i + 1), id: rolle, vorname: "Test", nachname: rolle }));
  m.einstellungen.planFreigabePflicht = false;
  return m;
}
function sitzFuer(m, rolle) {
  const mig = migriere({ version: 5, stand: 1, mandanten: [m] });
  if (!mig.ok) throw new Error(`Migration: ${mig.grund}`);
  const ms = bestandFuerRolle(personenAngleichen(mig.bestand), { rolle, person: rolle, betrieb: 0 }).mandanten[0];
  const person = ms.personen.find((p) => p.id === rolle);
  return { rolle: "kunde", db: { mandanten: [ms], session: { mandantId: ms.id, personId: rolle, rolle } }, mandant: ms, person };
}
const arten = (rolle) => A.tagesaufgaben(sitzFuer(betrieb(), rolle)).map((a) => a.art);
const RECHT = Object.fromEntries(BEREICHE.flatMap((b) => b.views.map(([id, , recht]) => [id, recht])));

describe("Betriebsaufgaben nur für die, die handeln können", () => {
  it("Vorbedingung: Leitung und Planung sehen heute die Unterbesetzung", () => {
    expect(arten("leitung")).toContain("besetzung");
    expect(arten("planer")).toContain("besetzung");
  });

  it("Beschäftigte sehen weder Unterbesetzung noch Prüfbefunde", () => {
    expect(arten("mitarbeiter")).not.toContain("besetzung");
    expect(arten("mitarbeiter")).not.toContain("pruefung");
  });

  it("Betriebsrat (liest, plant nicht) bekommt beides nicht als Aufgabe", () => {
    expect(arten("betriebsrat")).not.toContain("besetzung");
    expect(arten("betriebsrat")).not.toContain("pruefung");
  });

  it("Schichtverantwortung sieht die Unterbesetzung ihres Bereichs", () => {
    expect(arten("subplaner")).toContain("besetzung");
  });

  it("Unterbesetzung und Prüfbefunde führen nur in Ansichten, die die Rolle öffnen darf", () => {
    for (const rolle of ROLLEN) {
      const sitz = sitzFuer(betrieb(), rolle);
      for (const a of A.tagesaufgaben(sitz).filter((x) => x.art === "besetzung" || x.art === "pruefung")) {
        expect(a.ziel in RECHT, `${rolle}: Ziel ${a.ziel} unbekannt`).toBe(true);
        expect(ansichtErlaubt(sitz, RECHT[a.ziel]), `${rolle}: ${a.titel} → ${a.ziel}`).toBe(true);
      }
    }
  });
});
