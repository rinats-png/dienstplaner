/* Rollen (Planung, Schichtverantwortung, Betriebsrat): Die Oberfläche bietet nur an, was der Server dieser Rolle auch annimmt.
   Gezeigt wird, was React rendert (echte Komponenten, Sicht der Rolle wie vom Server), und dass der Server die ausgeblendeten
   Schreibwege der Schichtverantwortung tatsächlich abweist. Aufruf: npm run pruefung:render */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { bestandFuerRolle, zusammenfuehren } from "../server/lib/rechte.mjs";
import { personenAngleichen } from "../server/lib/gestalt.mjs";
import { migriere } from "../src/migration.js";
import { NAV_KUNDE, ansichtErlaubt } from "../src/app/navigation.js";
import { darfKrankMelden, nurPruefzugang } from "../src/lib/berechtigung.js";
import { schnellwege } from "../src/komponenten/startkacheln.jsx";

let A, V;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-04T09:00:00Z"));
  A = await import("../src/App.jsx");
  V = {
    ...(await import("../src/ansichten/einarbeitung.jsx")), ...(await import("../src/ansichten/schwarzesbrett.jsx")),
    ...(await import("../src/ansichten/meineschichten.jsx")), ...(await import("../src/ansichten/personal.jsx")),
    ...(await import("../src/ansichten/selbstplanung.jsx")), ...(await import("../src/ansichten/eskalation.jsx")),
  };
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const ROLLEN = ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"];
function bestand() {
  const m = A.leererMandant("Rollen-Prüfung", "pflege");
  const e = m.einheiten[0].id;
  m.personen = ROLLEN.map((rolle, i) => ({ ...A.zugangsPerson(rolle, e, i + 1), id: rolle, vorname: "Test", nachname: rolle,
    eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e }] }));
  const mig = migriere({ version: 5, stand: 1, mandanten: [m] });
  if (!mig.ok) throw new Error(`Migration: ${mig.grund}`);
  return personenAngleichen(mig.bestand);
}
function sitz(rolle) {
  const ms = bestandFuerRolle(bestand(), { rolle, person: rolle, betrieb: 0 }).mandanten[0];
  return { rolle, db: { mandanten: [ms], session: { mandantId: ms.id, personId: rolle, rolle } }, mandant: ms,
    person: ms.personen.find((p) => p.id === rolle) };
}
const akt = new Proxy({}, { get: () => () => {} });
const html = (C, s) => renderToStaticMarkup(h(C, { sitz: s, ym: "2026-11", akt, oeffnePerson: () => {}, oeffneTag: () => {}, gehZu: () => {} }));

describe("Schichtverantwortung: keine Knöpfe ohne Schreibweg", () => {
  it.each([["Einarbeitung", "Einarbeitung anlegen"], ["SchwarzesBrett", "Aushang verfassen"], ["Selbstplanung", "Runde öffnen"]])(
    "%s: „%s“ sieht die Planung, nicht die Schichtverantwortung", (komponente, knopf) => {
      expect(html(V[komponente], sitz("planer"))).toContain(knopf);
      expect(html(V[komponente], sitz("subplaner"))).not.toContain(knopf);
    });
  it("Eskalation: die Unterschreitung dokumentiert nur, wer betriebsweit plant", () => {
    const blatt = (r) => renderToStaticMarkup(h(V.Eskalation, { sitz: sitz(r), datum: "2026-11-05", dienstId: sitz(r).mandant.dienstarten[0].id,
      akt, onClose: () => {} }));
    expect(blatt("planer")).toContain("Unterschreitung dokumentieren");
    expect(blatt("subplaner")).toContain("Anfrage an");
    expect(blatt("subplaner")).not.toContain("Unterschreitung dokumentieren");
  });
  it("Personal: keine Rollenauswahl ohne Pflegerecht (auch nicht für den Betriebsrat)", () => {
    expect(html(V.Personal, sitz("planer"))).toContain('aria-label="Rolle von Test mitarbeiter"');
    for (const r of ["subplaner", "betriebsrat"]) expect(html(V.Personal, sitz(r))).not.toContain('aria-label="Rolle von');
  });
  it.each([["aushang", [{ id: "ah1", titel: "t", text: "x" }]], ["einarbeitung", [{ personId: "mitarbeiter", von: "2026-11-01" }]],
    ["fahrzeiten", { "mitarbeiter|2026-11-04": { lenkzeit: 60 } }], ["belegung", { "e|2026-11-04|F": { patienten: 3 } }]])(
    "der Server weist %s der Schichtverantwortung ab", (feld, wert) => {
      const alt = bestand();
      const sitzung = { rolle: "subplaner", person: "subplaner", betrieb: 0 };
      const neu = structuredClone(bestandFuerRolle(alt, sitzung));
      neu.mandanten[0][feld] = wert;
      expect(zusammenfuehren(alt, neu, sitzung).verweigert).toContain(feld);
    });
});

describe("Betriebsrat: Prüfzugang ohne Selbstservice, den der Server abweist", () => {
  it("Krankmeldung und Wünsche werden nicht angeboten, Planung und Schichtverantwortung behalten sie", () => {
    expect(darfKrankMelden(sitz("betriebsrat"))).toBe(false);
    expect(nurPruefzugang(sitz("betriebsrat"))).toBe(true);
    for (const r of ["leitung", "planer", "subplaner", "mitarbeiter"]) expect(darfKrankMelden(sitz(r))).toBe(true);
    const ansichten = (r) => NAV_KUNDE.filter(([, , recht]) => ansichtErlaubt(sitz(r), recht)).map(([id]) => id);
    expect(ansichten("betriebsrat")).not.toContain("wuensche");
    expect(ansichten("betriebsrat")).toContain("meine");
    expect(ansichten("subplaner")).toContain("wuensche");
    expect(schnellwege(sitz("betriebsrat"), akt, () => {}).map((x) => x.id)).not.toEqual(expect.arrayContaining(["krank"]));
    expect(schnellwege(sitz("betriebsrat"), akt, () => {}).map((x) => x.id)).not.toContain("wuensche");
  });
  it("Meine Schichten: ohne Krank melden, Wunschdienste, Verfügbarkeit und Ist-Bestätigung", () => {
    const br = html(V.MeineSchichten, sitz("betriebsrat"));
    for (const t of ["Krank melden", ">Wunschdienste<", ">Verfügbarkeit<", "Wie geplant", "Zeiten bestätigen"]) expect(br).not.toContain(t);
    const sv = html(V.MeineSchichten, sitz("subplaner"));
    for (const t of ["Krank melden", ">Wunschdienste<", ">Verfügbarkeit<"]) expect(sv).toContain(t);
  });
});
