/* ==========================================================================
   TELEFON: „HILFE“ im Mehr-Reiter (18.12.2026)

   Lücke: Beschäftigte erreichten die Hilfe am Telefon nur über Mehr → Rechneransicht → Hilfe. Jetzt steht „Hilfe“ in der Mehr-Liste und
   öffnet die bestehende Hilfe-Ansicht (Rechneransicht mit Ansicht „hilfe“). Bedingung wie der Reiter in der Rechneransicht
   (navigation.js: Eintrag „hilfe“ ohne Recht — jede Rolle). Der Eintrag „Rechneransicht“ öffnet weiter nur die Rechneransicht.
   ========================================================================== */
import { describe, it, expect, beforeAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";

const LISTEN = [];
vi.mock("../src/komponenten/uebersichten-2.jsx", async (original) => ({ ...(await original()),
  MehrListe: ({ eintraege }) => { LISTEN.push(eintraege.filter(Boolean)); return null; } }));

let F, M, N;
beforeAll(async () => {
  F = await import("../src/lib/fachlogik.js");
  M = await import("../src/ansichten/mobil.jsx");
  N = await import("../src/app/navigation.js");
}, 120000);

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const mehr = (m, p, aufRechner) => {
  LISTEN.length = 0;
  const akt = new Proxy({}, { get: () => () => Promise.resolve() });
  renderToStaticMarkup(h(M.MMehr, { sitz: { rolle: "kunde", mandant: m, person: p }, akt, oeffnen() {}, aufRechner }));
  return LISTEN[LISTEN.length - 1];
};

describe("Telefon: Mehr → Hilfe", () => {
  it("steht für jede Rolle in der Liste, wenn die Rechneransicht die Hilfe jeder Rolle anbietet, und öffnet die Ansicht „hilfe“", () => {
    const m = F.demobestand().mandanten.find((x) => x.id === "m-lindenhof");
    const nav = N.BEREICHE.flatMap((b) => b.views).find((v) => v[0] === "hilfe");
    expect(nav[2], "Hilfe ohne Recht in der Rechneransicht").toBeNull();
    for (const rolle of ["mitarbeiter", "subplaner", "planer", "leitung", "betriebsrat"]) {
      const p = m.personen.find((x) => x.rolle === rolle);
      if (!p) continue;
      const ziele = [];
      const e = mehr(m, p, (z) => ziele.push(z)).find((x) => x.key === "hilfe");
      expect(e, `Eintrag für ${rolle}`).toBeTruthy();
      expect(e.titel).toBe("Hilfe");
      e.onClick();
      expect(ziele).toEqual(["hilfe"]);
    }
  });
  it("die Rechneransicht in App.jsx übernimmt das Ziel; „Rechneransicht“ selbst übergibt keines (Klickereignis zählt nicht)", () => {
    const app = lies("src/App.jsx");
    expect(app).toContain('aufRechner={(ziel) => { setRechnerAnsicht(true); if (typeof ziel === "string") setView(ziel); }}');
    const m = F.demobestand().mandanten.find((x) => x.id === "m-lindenhof");
    expect(mehr(m, m.personen[0], () => {}).some((x) => x.key === "hilfe")).toBe(true);
  });
});
