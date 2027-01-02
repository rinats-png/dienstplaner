/* ==========================================================================
   SURGE-W84 (W62 P1-03 & P1-04):
   1. mandantanlegen.jsx: Abschluss-Text auf BE-02 (2026-12-24) aktualisiert
      inkl. Individual-Zweig; Bestandsschutz 2026-12-19 bleibt erhalten.
   2. stufen.js: branchenpaketeHinweis() nennt Enterprise (2) und Corporate (3).
   3. preisgestaltung.jsx: Inklusivpaket-Label nutzt tarifInfo.name statt
      hartkodiertem „Enterprise“; 3. Corporate-Platz nutzt „3. unabhängiger Platz“.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { Preisgestaltung } from "../src/ansichten/preisgestaltung.jsx";
import { branchenpaketeHinweis } from "../src/stufen.js";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { PAKET_FREIGABEN } from "../server/lib/paketstand.mjs";
import { AKTUELLE_PREISVERSION, PREISVERSION_1219, preisversion } from "../server/lib/preise.mjs";

const lies = (rel) => readFileSync(resolve(process.cwd(), rel), "utf8");

const preisDummy = {
  tarifwert: 999,
  brutto: 0, netto: 0, gesamt: 0, rabatt: 0,
  gestaltung: { herkunft: "tarif", abweichung: 0, effektiverPreis: 0, gratis: false, ausgesetzt: false },
};

describe("SURGE-W84 P1-03: mandantanlegen.jsx BE-02 (2026-12-24)", () => {
  it("nennt Preisversion 2026-12-24 und die BE-02-Grenzen inkl. Individual-Zweig", () => {
    const q = lies("src/ansichten/mandantanlegen.jsx");
    expect(q).not.toContain("nach Preisversion 2026-12-19");
    expect(q).toContain("AKTUELLE_PREISVERSION");
    expect(q).toContain("nach Preisversion ${AKTUELLE_PREISVERSION}");
    expect(q).toContain("Basis bis 50 MA / 1 St.");
    expect(q).toContain("Business bis 150 MA / 2 St.");
    expect(q).toContain("Enterprise bis 300 MA / 4 St.");
    expect(q).toContain("Corporate bis 500 MA / 6 St.");
    expect(q).toContain("Individual nach Angebot");
    expect(q).toContain('tarif.id === "individual"');
  });

  it("lässt den Bestandsschutz für Preisversion 2026-12-19 in server/lib/preise.mjs unverändert", () => {
    const alt = preisversion(PREISVERSION_1219);
    expect(alt.id).toBe("2026-12-19");
    expect(alt.tarife.find((t) => t.id === "basis").maxMitarbeiter).toBe(100);
    expect(alt.tarife.find((t) => t.id === "pro").maxMitarbeiter).toBe(200);
    expect(alt.tarife.find((t) => t.id === "enterprise").maxMitarbeiter).toBe(500);
  });
});

describe("SURGE-W84 P1-04: stufen.js branchenpaketeHinweis() & preisgestaltung.jsx Corporate", () => {
  it("branchenpaketeHinweis() nennt Enterprise (2 Pakete) und Corporate (3 Pakete)", () => {
    const buchbar = branchenpaketeHinweis(BRANCHENMODULE, PAKET_FREIGABEN);
    expect(buchbar).toMatch(/In Enterprise sind 2 Pakete nach Kundenwahl enthalten/);
    expect(buchbar).toContain("in Corporate 3 Pakete");

    const bald = branchenpaketeHinweis(BRANCHENMODULE, {});
    expect(bald).toMatch(/in Vorbereitung/);
    expect(bald).not.toMatch(/enthalten/);
    expect(bald).toContain("Enterprise 2 Pakete");
    expect(bald).toContain("Corporate 3 Pakete");
  });

  it("preisgestaltung.jsx rendert Corporate mit „Corporate · 3 Plätze“ und „3. unabhängiger Platz“", () => {
    const m = {
      id: "m-corp-3",
      name: "Corporate Betrieb",
      tarif: "corporate",
      preisversion: AKTUELLE_PREISVERSION,
      pakete: ["kern", "pflege", "sicherheit", "industrie"],
      preisgestaltung: {},
    };
    const html = renderToStaticMarkup(h(Preisgestaltung, { m, p: preisDummy, akt: { setzeGestaltung: () => {} } }));
    expect(html).toContain("Inklusivpakete (Corporate · 3 Plätze)");
    expect(html).not.toContain("Inklusivpakete (Enterprise · 3 Plätze)");
    expect(html).toContain("Vorrangiger Inklusivplatz");
    expect(html).toContain("Zweiter unabhängiger Platz");
    expect(html).toContain("3. unabhängiger Platz");
  });

  it("preisgestaltung.jsx rendert Enterprise weiterhin mit „Enterprise · 2 Plätze“ (auch 2026-12-19)", () => {
    for (const version of [AKTUELLE_PREISVERSION, PREISVERSION_1219]) {
      const m = {
        id: `m-ent-${version}`,
        name: "Enterprise Betrieb",
        tarif: "enterprise",
        preisversion: version,
        pakete: ["kern", "pflege", "industrie"],
        preisgestaltung: {},
      };
      const html = renderToStaticMarkup(h(Preisgestaltung, { m, p: preisDummy, akt: { setzeGestaltung: () => {} } }));
      expect(html).toContain("Inklusivpakete (Enterprise · 2 Plätze)");
    }
  });
});
