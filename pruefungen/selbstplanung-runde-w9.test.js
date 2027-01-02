/* ==========================================================================
   SELBSTPLANUNG: KEINE ZWEITE RUNDE FÜR EINEN MONAT MIT BEENDETER RUNDE (W9-B5)

   Befund W9-B5 (docs/acc45/W9-BEFUNDE-2026-12-03.md): Für einen Monat mit
   geschlossener Runde ließ sich eine zweite Runde öffnen; die Liste zeigte
   „läuft“ und „geschlossen“ für denselben Monat nebeneinander. Eine Nachrunde
   ist nirgends beschrieben (docs, Liveprüfliste P9, Produktentscheidungen) —
   Annahme: nicht vorgesehen. Gesperrt mit klarer Meldung; für Lücken nach der
   Runde gibt es „Offene Schichten“. Andere Monate bleiben frei, die bestehende
   Sperre „Es läuft bereits eine Runde.“ bleibt.
   ========================================================================== */
import { describe, it, expect, beforeAll, vi } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("../src/lib/zustellung.js", async (original) => ({ ...(await original()), baueMitteilung: () => null }));

let SPL, P;
beforeAll(async () => {
  SPL = await import("../src/lib/selbstplanung.js");
  ({ aktionenPlanung: P } = await import("../src/app/aktionen/planung.js"));
}, 120000);

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const runde = (monat, status, extra = {}) => ({ id: `sp-${monat}-${status}`, monat, status, eintraege: [], geoeffnet: "2026-11-01T08:00:00.000Z", ...extra });
const betrieb = (runden) => ({ id: "b1", personen: [], selbstplanung: runden, nachrichten: [] });

/** Aktionen mit einem Betrieb im Speicher: mUpd wendet die Änderung an. */
function mit(m) {
  const meldungen = []; let stand = m;
  const k = { mUpd: (fn) => { stand = fn(stand); }, melde: (t) => meldungen.push(t), sitz: { person: null } };
  return { akt: P(k), meldungen, stand: () => stand };
}

describe("W9-B5: zweite Runde für denselben Monat", () => {
  it("rundeSperre: geschlossen oder übernommen → Meldung mit Monat und Ausweg; anderer Monat → frei", () => {
    const m = betrieb([runde("2027-02", "geschlossen")]);
    const t = SPL.rundeSperre(m, "2027-02");
    expect(t).toMatch(/^Für Februar 2027 gab es schon eine Runde \(geschlossen\)\./);
    expect(t).toMatch(/Eine zweite Runde für denselben Monat ist nicht vorgesehen/);
    expect(t).toMatch(/„Offene Schichten“/);
    expect(SPL.rundeSperre(betrieb([runde("2027-02", "uebernommen")]), "2027-02")).toMatch(/\(übernommen\)/);
    expect(SPL.rundeSperre(m, "2027-03")).toBe(null);
    expect(SPL.rundeSperre(betrieb([]), "2027-02")).toBe(null);
    expect(SPL.rundeSperre(betrieb(undefined), "2027-02")).toBe(null);
  });

  it("rundeOeffnen öffnet keine zweite Runde für den Monat und meldet den Grund", () => {
    const x = mit(betrieb([runde("2027-02", "geschlossen")]));
    x.akt.rundeOeffnen("2027-02", 7);
    expect(x.stand().selbstplanung).toHaveLength(1);
    expect(x.meldungen).toEqual([SPL.rundeSperre(x.stand(), "2027-02")]);
  });

  it("anderer Monat: Runde öffnet wie bisher; eine laufende Runde sperrt weiter", () => {
    const x = mit(betrieb([runde("2027-02", "geschlossen")]));
    x.akt.rundeOeffnen("2027-03", 7);
    expect(x.stand().selbstplanung.map((r) => [r.monat, r.status])).toEqual([["2027-03", "offen"], ["2027-02", "geschlossen"]]);
    x.akt.rundeOeffnen("2027-04", 7);
    expect(x.meldungen[x.meldungen.length - 1]).toBe("Es läuft bereits eine Runde.");
    expect(x.stand().selbstplanung).toHaveLength(2);
  });

  it("das Blatt „Selbstplanung öffnen“ nennt die Sperre schon bei der Monatswahl; der Knopf öffnet dann nichts", () => {
    const q = lies("src/ansichten/selbstplanung.jsx");
    expect(q).toContain("const sperre = rundeSperre(m, monat);");
    expect(q).toContain("<Inp type=\"month\" value={monat} onChange={(e) => setMonat(e.target.value)} aria-invalid={sperre ? \"true\" : undefined} /></Field>");
    expect(q).toMatch(/\{sperre && <div role="alert"[^>]*>\{sperre\}<\/div>\}/);
    /* Der Knopf bleibt bedienbar (WP-40 Befund 2); mit Sperre öffnet er nichts, der Hinweis steht schon da. */
    expect(q).toContain("<Btn kind=\"primary\" onClick={() => { if (sperre) return; akt.rundeOeffnen(monat, tage); setNeu(false); }}>");
  });
});
