/* ==========================================================================
   E-DEPLOY-1a, ED-3 B: Jede Änderung an main braucht die Freigabe des Betreibers (CODEOWNERS `*`).
   Die Entwicklungs- und Integrationslinie acc45/steuerung-archiv darf dadurch nicht eingeschränkt werden: Das hängt an
   den Rulesets von GitHub, nicht an dieser Datei, und lässt sich nur dort ablesen (Nachweis im Stand-Dokument). Hier
   gepinnt: die Datei selbst und dass kein Workflow die Entwicklungslinie an eine Genehmigung bindet.
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (p) => readFileSync(path.join(WURZEL, p), "utf8");
const regeln = () => lies(".github/CODEOWNERS").split(/\r?\n/).map((z) => z.trim()).filter((z) => z && !z.startsWith("#"))
  .map((z) => { const [muster, ...besitzer] = z.split(/\s+/); return { muster, besitzer }; });

describe("CODEOWNERS (ED-3 B)", () => {
  it("die erste Regel ist `*` für den Betreiber; jede Regel nennt nur ihn", () => {
    const r = regeln();
    expect(r[0]).toEqual({ muster: "*", besitzer: ["@rinats-png"] });
    for (const x of r) expect(x.besitzer, x.muster).toEqual(["@rinats-png"]);
  });
  it("die Pfade des Tors, der Workflows, der Auslieferung und der Release-Prüfung stehen zusätzlich einzeln da", () => {
    const m = regeln().map((x) => x.muster);
    for (const p of ["/tor/", "/.github/", "/deploy/", "/Dockerfile", "/werkzeug/release-pruefung.mjs", "/docs/acc45/releases/"]) expect(m, p).toContain(p);
  });
  it("das Maschinenkonto steht nirgends (es darf eigene Änderungen nicht freigeben)", () => {
    expect(lies(".github/CODEOWNERS").replace(/^#.*$/gm, "")).not.toMatch(/dev-bot|maschinenkonto/i);
  });
  it("kein Workflow bindet die Entwicklungslinie an eine Umgebung mit Prüfer oder an eine Genehmigung", () => {
    const dir = path.join(WURZEL, ".github/workflows");
    for (const n of readdirSync(dir).filter((x) => x.endsWith(".yml"))) {
      const text = readFileSync(path.join(dir, n), "utf8");
      const mitEntwicklungslinie = /acc45\/steuerung-archiv/.test(text);
      if (!mitEntwicklungslinie) continue;
      // Wo die Linie genannt wird, darf sie weder eine Umgebung noch einen Prüfer auslösen.
      expect(text, n).not.toMatch(/^\s*environment:\s*(produktion|website)\b/m);
    }
  });
});
