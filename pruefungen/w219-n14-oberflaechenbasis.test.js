/* ==========================================================================
   W219 (N-14, Betreiber 06.12.2026): additive Oberflächenbasis für Planung, Schichtverantwortung, Betriebsrat mit
   Person und Einheit, Mitarbeitervertretung mit Einheitszuordnung (basis/vergleich-n14-2026-12-07.json).
   Ohne Browser: Rollensatz, Einbindung in `vergleich.mjs`, byte-genaue Basis. Die alte und die F33-Basis hält
   w197-basis-neu.test.js. Lauf und Befunde: docs/acc45/N14-OBERFLAECHENBASIS.md.
   Eine Abweichung ist ein Befund, keine Basis zum Nachziehen.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { ROLLENSATZ_N14, n14Zugaenge, ansichtenLesen, fehltGegenBasis } from "./vergleich-quelltext.mjs";
import { demobestand } from "../src/lib/fachlogik.js";

const lesen = (p) => readFileSync(new URL(p, import.meta.url));
const sha = (b) => createHash("sha256").update(b).digest("hex");
const N14 = "./basis/vergleich-n14-2026-12-07.json";
/* Menüeinträge, die erst nach der Aufnahme der Basis (07.12.2026) entstanden sind; die Basis bleibt byte-genau, wie aufgenommen.
   17.12.2026: „modulplan“ (Planen > Branchenmodule, Leitung und Planung; src/module/planung-ansicht.js).
   19.12.2026 (W62-W65): „einrichtung“ (Verwaltung > Einrichtung, org.edit; src/ansichten/einrichtungszugriff.jsx). */
const NEU_SEIT_BASIS = ["modulplan", "einrichtung"];
const N14_SHA = "65655bc92062d19d1702c355718aba83e0cf5ea477328c9f2c4b6b02d59f1c6d";
const NAMEN = ["planung", "schichtverantwortung", "betriebsrat-person", "mav-einheit"];
const basis = JSON.parse(lesen(N14).toString("utf8"));
const wurzel = new URL("..", import.meta.url).pathname;

describe("W219 N-14: Rollensatz", () => {
  it("wählt je Rolle Person und Einheit wie das serverseitige Orakel", () => {
    const m = demobestand().mandanten[0];
    const z = Object.fromEntries(n14Zugaenge(m).map((x) => [x.name, x]));
    expect(Object.keys(z)).toEqual(NAMEN);
    const erste = (rolle) => m.personen.find((p) => p.rolle === rolle && p.status === "aktiv").id;
    expect(z.planung).toMatchObject({ rolle: "planer", person: erste("planer"), gruppe: null });
    expect(z.schichtverantwortung).toMatchObject({ rolle: "subplaner", person: erste("subplaner"), gruppe: null });
    expect(z["betriebsrat-person"]).toMatchObject({ rolle: "betriebsrat", person: erste("betriebsrat"), gruppe: m.einheiten[1].id });
    expect(z["mav-einheit"]).toMatchObject({ rolle: "betriebsrat", person: null, gruppe: m.einheiten[1].id });
  });

  it("bricht ab, wenn eine Rollenperson oder die Einheit fehlt", () => {
    const m = demobestand().mandanten[0];
    expect(() => n14Zugaenge({ ...m, personen: m.personen.filter((p) => p.rolle !== "subplaner") })).toThrow(/subplaner/);
    expect(() => n14Zugaenge({ ...m, einheiten: m.einheiten.slice(0, 1) })).toThrow(/Einheit/);
  });

  it("vergleich.mjs liest und schreibt im Satz n14 nur die eigene Datei", () => {
    const s = lesen("./vergleich.mjs").toString("utf8");
    expect(s).toContain('const BASISDATEI_N14 = join(HIER, "basis", "vergleich-n14-2026-12-07.json");');
    expect(s).toContain('const ZIEL = SATZ === "n14" ? BASISDATEI_N14 : BASISDATEI;');
    /* Nach der Festlegung von ZIEL greift kein Lese- oder Schreibweg mehr direkt auf eine Basisdatei zu. */
    expect(s.slice(s.indexOf("const ZIEL =") + 70)).not.toMatch(/BASISDATEI\b/);
    expect(ROLLENSATZ_N14.map((r) => r.name)).toEqual(NAMEN);
  });
});

describe("W219 N-14: Basis", () => {
  it("ist byte-genau der Stand der zwei Läufe", () => {
    expect(sha(lesen(N14))).toBe(N14_SHA);
  });

  it("hat das Format von vergleich.mjs und genau die vier Rollen, jede mit allen Ansichten", () => {
    expect(lesen(N14).toString("utf8")).toBe(JSON.stringify(basis, null, 1) + "\n");
    expect(Object.keys(basis.rollen)).toEqual(NAMEN);
    const ans = ansichtenLesen(wurzel);
    for (const n of NAMEN) {
      expect(Object.keys(basis.rollen[n].ansichten).sort(), n).toEqual(ans.kunde.map(([id]) => id).filter((id) => !NEU_SEIT_BASIS.includes(id)).sort());
      expect(Object.values(basis.rollen[n].ansichten).some((e) => !e.nicht_erreichbar), n).toBe(true);
    }
    expect(fehltGegenBasis(ans, basis)).toEqual([]);
  });
});
