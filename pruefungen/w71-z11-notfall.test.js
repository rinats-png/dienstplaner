/* W71 Z11 Betreiber-Wiederherstellung [S] (Betreiberentscheidung 03.12. E-8, docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md:
   ein personengebundener Zugang, servernahes Notfallverfahren, dokumentiert im Betriebshandbuch oder Incident-Runbook).
   Das Runbook führt den Verlust des Betreiberfaktors als eigenen Fall: Identität, Offline-Rücksetzung mit dem vorhandenen
   Werkzeug, Kontrolle „genau ein Betreibercode“ danach, keine Geheimnisse im Protokoll. */
import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");

describe("W71 Z11: Notfallverfahren Betreiberfaktor im Incident-Runbook", () => {
  const rb = lies("docs/INCIDENT-RUNBOOK.md");
  const ab = rb.split(/\n## /).find((t) => /^15\. /.test(t)) || "";

  it("eigener Abschnitt 15 mit Erkennen, Sofortmaßnahme, Diagnose, Behebung, Nachbereitung", () => {
    expect(ab).toMatch(/^15\. Betreiberzugang: zweiter Faktor verloren/);
    for (const s of ["**Erkennen:**", "**Sofortmaßnahme:**", "**Diagnose (lesend):**", "**Behebung:**", "**Nachbereitung:**"])
      expect(ab, s).toContain(s);
  });

  it("verweist auf das vorhandene Werkzeug und den Ablauf, Werkzeug und Kontrolle gibt es", () => {
    expect(ab).toContain("werkzeug/betreiber-2fa-zuruecksetzen.mjs");
    expect(ab).toContain("[BETREIBER-ZUGAENGE-ERNEUERN.md](BETREIBER-ZUGAENGE-ERNEUERN.md)");
    expect(ab).toContain("deploy/betreiber/zugaenge-kontrolle.mjs");
    for (const d of ["werkzeug/betreiber-2fa-zuruecksetzen.mjs", "deploy/betreiber/zugaenge-kontrolle.mjs", "docs/BETREIBER-ZUGAENGE-ERNEUERN.md"])
      expect(existsSync(new URL(`../${d}`, import.meta.url)), d).toBe(true);
  });

  it("ein personengebundener Zugang: Kontrolle erwartet genau einen aktiven Betreibercode, sonst nicht weitermachen", () => {
    expect(ab).toContain("Betreibercodes aktiv 1");
    expect(ab).toMatch(/größer als 1[^]*nicht weitermachen/);
  });

  it("keine Geheimnisse: Code nur über die verdeckte Eingabe, nichts davon ins Protokoll", () => {
    expect(ab).toContain("read -rs C");
    expect(ab).toMatch(/keine Codes, Geheimnisse oder Wiederherstellungscodes/);
    expect(ab).not.toMatch(/--code[= ]\S/);
  });
});
