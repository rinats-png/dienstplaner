/* ==========================================================================
   E-KONTO-1 C (Betreiberentscheidung 09.12.2026): Kein automatisches Setzen des Kontobeginns. Solange ein Betrieb keinen hat,
   bekommt die Leitung eine Aufgabe und einen deutlichen Hinweis unter „Standorte und Schalter“ → „Beginn der Stundenkonten“.
   Keine Wertänderung bestehender Konten. Beschäftigte, Planung und Betriebsrat sehen die Aufgabe nicht (nur org.edit).
   Nur erfundene Daten; Uhr fest.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { berlinZeitpunkt } from "../server/lib/zeiterfassung.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { migriere } from "../src/migration.js";
import { personenAngleichen } from "../server/lib/gestalt.mjs";
import { BEREICHE, ansichtErlaubt } from "../src/app/navigation.js";
import { kontobeginn } from "../server/lib/stundenkonto-beginn.mjs";

const HEUTE = "2026-12-09";
let A;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(berlinZeitpunkt(HEUTE, "11:00")));
  A = await import("../src/App.jsx");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const ROLLEN = ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"];
function betrieb(kb) {
  const m = A.leererMandant("Konto-Prüfung", "pflege");
  const e = m.einheiten[0].id;
  m.personen = ROLLEN.map((rolle, i) => ({ ...A.zugangsPerson(rolle, e, i + 1), id: rolle, vorname: "Test", nachname: rolle }));
  m.einstellungen.planFreigabePflicht = true;     // keine andere Leitungsaufgabe dazwischen
  if (kb) m.einstellungen.kontobeginn = kb;
  return m;
}
function sitzFuer(m, rolle) {
  const mig = migriere({ version: 5, stand: 1, mandanten: [m] });
  if (!mig.ok) throw new Error(`Migration: ${mig.grund}`);
  const ms = bestandFuerRolle(personenAngleichen(mig.bestand), { rolle, person: rolle, betrieb: 0 }).mandanten[0];
  const person = ms.personen.find((p) => p.id === rolle);
  return { rolle: "kunde", db: { mandanten: [ms], session: { mandantId: ms.id, personId: rolle, rolle } }, mandant: ms, person };
}
const aufgabe = (m, rolle) => A.tagesaufgaben(sitzFuer(m, rolle)).find((a) => a.art === "kontobeginn");

describe("Aufgabe: Beginn der Stundenkonten festlegen", () => {
  it("Betrieb ohne Kontobeginn: die Leitung bekommt die Aufgabe, sie führt nach „Betrieb“ und nennt den Grund", () => {
    const a = aufgabe(betrieb(), "leitung");
    expect(a).toBeTruthy();
    expect(a.titel).toBe("Beginn der Stundenkonten festlegen");
    expect(a.ziel).toBe("betrieb");
    expect(a.text).toContain("ab dem 1. Januar");
    expect(a.text).toContain("Standorte und Schalter");
    expect(a.text).toContain("Vor dem Jahreswechsel");
    expect(a.dringend).toBe(true);                     // Dezember 2026: der Saldo geht ins Jahr 2027
    /* das Ziel ist eine Ansicht, die die Leitung öffnen darf */
    const recht = Object.fromEntries(BEREICHE.flatMap((b) => b.views.map(([id, , r]) => [id, r])));
    expect(recht.betrieb).toBeTruthy();
    expect(ansichtErlaubt(sitzFuer(betrieb(), "leitung"), recht.betrieb)).toBe(true);
  });

  it("vor dem Dezember 2026 ist sie nicht dringend; ab dem 1. Dezember und im Januar 2027 schon", () => {
    try {
      vi.setSystemTime(new Date(berlinZeitpunkt("2026-11-20", "11:00")));
      expect(aufgabe(betrieb(), "leitung").dringend).toBe(false);
      expect(aufgabe(betrieb(), "leitung").text).not.toContain("Vor dem Jahreswechsel");
      vi.setSystemTime(new Date(berlinZeitpunkt("2026-12-01", "11:00")));
      expect(aufgabe(betrieb(), "leitung").dringend).toBe(true);
      expect(aufgabe(betrieb(), "leitung").text).toContain("Vor dem Jahreswechsel");
      vi.setSystemTime(new Date(berlinZeitpunkt("2026-12-31", "11:00")));
      expect(aufgabe(betrieb(), "leitung").text).toContain("Vor dem Jahreswechsel");
      /* Im Januar 2027 bleibt die Aufgabe dringend, der Jahreswechselhinweis ist veraltet und entfällt (Review B-N2). */
      vi.setSystemTime(new Date(berlinZeitpunkt("2027-01-05", "11:00")));
      expect(aufgabe(betrieb(), "leitung").dringend).toBe(true);
      expect(aufgabe(betrieb(), "leitung").text).not.toContain("Vor dem Jahreswechsel");
      expect(aufgabe(betrieb(), "leitung").text).toContain("ab dem 1. Januar");
    } finally { vi.setSystemTime(new Date(berlinZeitpunkt(HEUTE, "11:00"))); }
  });

  it("mit Kontobeginn: keine Aufgabe", () => {
    expect(aufgabe(betrieb("2026-12-01"), "leitung")).toBeUndefined();
  });

  it("nur die Leitung (org.edit): Planung, Schichtverantwortung, Beschäftigte und Betriebsrat sehen sie nicht", () => {
    for (const r of ["planer", "subplaner", "mitarbeiter", "betriebsrat"]) expect(aufgabe(betrieb(), r), r).toBeUndefined();
  });

  it("die Aufgabe ändert nichts: kein Kontobeginn wird gesetzt, der Betrieb bleibt byte-gleich", () => {
    const m = betrieb();
    const vorher = JSON.stringify(m);
    for (const r of ROLLEN) A.tagesaufgaben(sitzFuer(m, r));
    expect(JSON.stringify(m)).toBe(vorher);
    expect(kontobeginn(m)).toBe(null);
  });

  it("neue Betriebe: Betreiber-Neuanlage und bestand-anlegen bleiben ohne Kontobeginn (Aufgabe statt automatischem Wert); Selbststart setzt ihn wie bisher", () => {
    const daten = readFileSync(new URL("../server/funktionen/daten.mjs", import.meta.url), "utf8");
    expect(daten).toContain("kontobeginnVerwerfen");
    expect(readFileSync(new URL("../server/lib/provisionierung.mjs", import.meta.url), "utf8")).toContain("kontobeginn");
  });
});

describe("Hinweis im Beginn-der-Stundenkonten-Abschnitt", () => {
  const karte = readFileSync(new URL("../src/ansichten/offline-schalter.jsx", import.meta.url), "utf8");
  it("deutlicher Hinweis ohne Kontobeginn, mit Erklärung; keine automatische Vorbelegung", () => {
    expect(karte).toContain('data-vermerk="kontobeginn-fehlt"');
    expect(karte).toContain("Für diesen Betrieb ist noch kein Beginn festgelegt.");
    expect(karte).toContain("CENTRIC setzt den Tag nicht von sich aus, damit sich kein Konto unbemerkt ändert.");
    expect(karte).toContain("{!kb && (");
    /* Der Eingabewert beginnt leer, wenn kein Kontobeginn gespeichert ist. */
    expect(karte).toContain('const kb = typeof e.kontobeginn === "string" ? e.kontobeginn : "";');
  });
});
