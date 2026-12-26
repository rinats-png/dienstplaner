/* Jahreswechsel (13.12.): (1) Monate vor dem Kontobeginn machen das Konto eines Monats nicht „vorläufig“;
   (2) der Zustand von Monatsabschluss und Korrektur (Begründung, offene Rückfrage, Differenz) hängt am Betrieb und Monat. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { datevHinweise } from "../server/lib/isteinfrieren.mjs";
import { abschliessen } from "../server/lib/monatsabschluss.mjs";
import { lohnexportRueckfrage } from "../src/lib/fachlogik.js";
import { betrieb, plan, werktage } from "./hilfen/e-konto-bestand.mjs";

const WER = { rolle: "leitung", person: "l1", name: "L" };
const zu = (m, monat, heute) => {
  const r = abschliessen(m, { monat }, WER, new Date(`${heute}T10:00:00Z`), `ma-${monat}`, heute);
  expect(r.status, JSON.stringify(r.grund)).toBeUndefined();
  return r.mandant;
};
const tage = plan([...werktage("2026-12"), ...werktage("2027-01")]);

describe("Offene Vormonate und Kontobeginn", () => {
  it("Kontobeginn 1. Dezember: Januar bis November gelten nicht als offen, die Lohnausgabe fragt nicht nach", () => {
    const m = zu(betrieb({ kontobeginn: "2026-12-01" }, tage), "2026-12", "2027-01-04");
    expect(datevHinweise(m, "2026-12").vormonateOffen).toEqual([]);
    expect(lohnexportRueckfrage(m, "2026-12").vormonate).toBe(false);
  });

  it("Kontobeginn mitten im Oktober: Oktober und November bleiben offen, davor nichts", () => {
    const m = zu(betrieb({ kontobeginn: "2026-10-15" }, tage), "2026-12", "2027-01-04");
    expect(datevHinweise(m, "2026-12").vormonateOffen).toEqual(["2026-10", "2026-11"]);
  });

  it("ohne Kontobeginn unverändert: alle offenen Monate des Jahres", () => {
    const m = zu(betrieb({}, tage), "2026-12", "2027-01-04");
    expect(datevHinweise(m, "2026-12").vormonateOffen).toHaveLength(11);
    expect(lohnexportRueckfrage(m, "2026-12").vormonate).toBe(true);
  });

  it("Januar 2027: der offene Dezember bleibt genannt", () => {
    const m = zu(betrieb({ kontobeginn: "2026-12-01" }, tage), "2027-01", "2027-02-03");
    expect(datevHinweise(m, "2027-01").vormonateOffen).toEqual(["2026-12"]);
  });

  it("maßgeblich ist der beim Abschluss festgehaltene Kontobeginn, nicht ein später geänderter", () => {
    const m = zu(betrieb({ kontobeginn: "2026-12-01" }, tage), "2026-12", "2027-01-04");
    const spaeter = { ...m, einstellungen: { ...m.einstellungen, kontobeginn: "2026-10-01" } };
    expect(datevHinweise(spaeter, "2026-12").vormonateOffen).toEqual([]);
  });
});

describe("Zustand je Monat", () => {
  it("Monatsabschluss und Korrektur werden je Betrieb und Monat neu aufgebaut", () => {
    const q = readFileSync(new URL("../src/ansichten/korrekturen.jsx", import.meta.url), "utf8");
    expect(q).toMatch(/<Monatsabschluss key=\{`abschluss-\$\{m\.id\}\|\$\{ym\}`\}/);
    expect(q).toMatch(/<MonatsKorrektur key=\{`korrektur-\$\{m\.id\}\|\$\{ym\}`\}/);
  });
});
