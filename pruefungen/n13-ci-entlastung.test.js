/* N-13 (Betreiber 06.12.2026): Entlastung von GitHub Actions ohne Eingriff in Pflichtprüfungen. Textprüfung (kein YAML-Paket im Projekt).
   Gepinnt wird: (1) die drei Prüf-Workflows brechen veraltete Läufe nur auf Arbeitszweigen ab, nie auf main, integration/**, acc45/** und nie bei
   workflow_call/manuell; (2) push läuft nur auf den langlebigen Zweigen, pull_request und workflow_call bleiben; (3) Berechtigungen, Jobs und die
   Produktionsgruppe der Auslieferung bleiben unverändert. */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";

const WURZEL = path.join(import.meta.dirname, "..");
const lies = (n) => readFileSync(path.join(WURZEL, ".github", "workflows", `${n}.yml`), "utf8");
const PRUEF = ["pruefung", "sicherheit", "lieferkette"];
const feld = (q, name) => (q.match(new RegExp(`^  ${name}:\\s*(.*)$`, "m")) || [])[1] || "";

describe("N-13: Actions-Entlastung", () => {
  for (const n of PRUEF) {
    const q = lies(n);
    it(`${n}: Abbruch veralteter Läufe nur auf Arbeitszweigen`, () => {
      expect(q, `${n}.yml braucht concurrency auf oberster Ebene`).toMatch(/^concurrency:\s*$/m);
      const gruppe = feld(q, "group");
      const abbruch = feld(q, "cancel-in-progress");
      expect(gruppe, `${n}: festes Präfix (github.workflow zeigt bei workflow_call auf den Aufrufer)`).toMatch(new RegExp(`^${n}-\\$\\{\\{`));
      expect(gruppe).not.toContain("github.workflow");
      expect(gruppe).toContain("github.run_id"); // workflow_call und manuelle Läufe haben eine eigene Gruppe
      for (const geschuetzt of ["refs/heads/main", "refs/heads/integration/", "refs/heads/acc45/"]) {
        expect(abbruch, `${n}: ${geschuetzt} darf nie abgebrochen werden`).toContain(geschuetzt);
      }
      expect(abbruch).toContain("github.event_name == 'push' || github.event_name == 'pull_request'");
      // gesamte Bedingung exakt: eine Umkehrung (startsWith ohne !) darf nicht durchrutschen
      expect(abbruch).toBe("${{ (github.event_name == 'push' || github.event_name == 'pull_request') && github.ref != 'refs/heads/main' && !startsWith(github.ref, 'refs/heads/integration/') && !startsWith(github.ref, 'refs/heads/acc45/') }}");
    });
    it(`${n}: Auslöser push nur auf langlebigen Zweigen, pull_request bleibt`, () => {
      expect(q).toMatch(/^on:\s*\n\s+push:\s*\n\s+branches: \["main", "integration\/\*\*", "acc45\/\*\*"\]/m);
      expect(q, `${n}: pull_request muss bleiben (Pflicht-Checks der Rulesets)`).toMatch(/^  pull_request:/m);
      if (n !== "lieferkette") expect(q, `${n}: workflow_call muss bleiben (Auslieferung)`).toMatch(/^  workflow_call:/m);
    });
    it(`${n}: Berechtigungen nur lesend und Jobs vorhanden`, () => {
      expect(q).toMatch(/^permissions:\s*\n\s+contents: read\s*$/m);
      expect(q).toMatch(/^jobs:\s*$/m);
    });
  }

  it("Jobs der Pflicht-Prüfung (Teile a, b, c) unverändert vorhanden", () => {
    const q = lies("pruefung");
    for (const j of ["pruefen-a", "pruefen-b", "pruefen-c"]) expect(q, `Job ${j} fehlt`).toMatch(new RegExp(`^  ${j}:`, "m"));
  });

  it("die Produktionsgruppe der Auslieferung bleibt (nie abbrechen)", () => {
    /* E-DEPLOY-1a AP1 (acc62dbb): Ausgeliefert wird nur noch über ausliefern.yml; der Job in deploy.yml ist entfallen. */
    expect(lies("ausliefern")).toMatch(/group: tor-ausliefern\s*\n\s*cancel-in-progress: false/);
  });
});
