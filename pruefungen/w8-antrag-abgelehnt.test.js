/* ==========================================================================
   ABGELEHNTER ANTRAG: MITTEILUNGSART antragEntschieden (W8, Nebenbefund zu E-13, 2026-12-03)

   Die Genehmigung schickte `antragEntschieden`, die Ablehnung `planGeaendert`.
   `planGeaendert` ist dringend und trägt im Mailbetreff „Dienstplan geändert“
   (server/lib/zustellregeln.mjs HINWEIS_TITEL) — für eine Ablehnung falsch und,
   mit E-13, eine Art, die nur Rollen mit Planfreigabe anlegen sollen. Beide
   Entscheidungen gehen jetzt als `antragEntschieden` hinaus.

   Geprüft mit der echten Aktion entscheideAntrag aus src/app/aktionen/plan.js.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { berlinZeitpunkt } from "../server/lib/zeiterfassung.mjs";
import { HINWEIS_TITEL } from "../server/lib/zustellregeln.mjs";
import { ZUSTELLARTEN } from "../server/lib/mitteilungen.mjs";

let A, aktionenPlan;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(berlinZeitpunkt("2026-11-04", "11:00")));
  A = await import("../src/App.jsx");
  ({ aktionenPlan } = await import("../src/app/aktionen/plan.js"));
}, 120000);
afterAll(() => { vi.useRealTimers(); });

function lauf(ja) {
  const m = A.leererMandant("Antrag-Prüfung", "pflege");
  const e = m.einheiten[0].id;
  m.personen = ["leitung", "mitarbeiter"].map((rolle, i) => ({ ...A.zugangsPerson(rolle, e, i + 1), id: rolle, vorname: "Test", nachname: rolle }));
  m.anfragen = [{ id: "a1", typ: "abwesenheit", art: "urlaub", personId: "mitarbeiter", von: "2026-12-20", bis: "2026-12-22", status: "offen" }];
  m.nachrichten = [];
  let neu = null;
  const k = { mUpd: (f) => { neu = f(m); }, melde: () => {}, sitz: { person: m.personen[0], mandant: m }, akt: {} };
  aktionenPlan(k).entscheideAntrag("a1", ja, "Begründung");
  return neu;
}

describe("Antragsentscheidung meldet sich als antragEntschieden", () => {
  it("Ablehnung: Art antragEntschieden, Titel und Text unverändert", () => {
    const neu = lauf(false);
    expect(neu.anfragen[0].status).toBe("abgelehnt");
    const n = neu.nachrichten.find((x) => x.personId === "mitarbeiter");
    expect(n.art).toBe("antragEntschieden");
    expect(n.titel).toBe("Antrag abgelehnt");
    expect(n.text).toContain("wurde abgelehnt. Begründung");
  });

  it("Genehmigung bleibt antragEntschieden", () => {
    const neu = lauf(true);
    const n = neu.nachrichten.find((x) => x.personId === "mitarbeiter" && x.titel === "Antrag genehmigt");
    expect(n.art).toBe("antragEntschieden");
  });

  it("Zustellregeln: neutraler Mailbetreff, nicht dringend", () => {
    expect(HINWEIS_TITEL.antragEntschieden).toBe("Antrag entschieden");
    expect(ZUSTELLARTEN.antragEntschieden.dringend).toBe(false);
  });
});
