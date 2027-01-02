/* ==========================================================================
   W-OP-73 — § 113c SGB XI (PeBeM) Hinweis-UI (src/module/pebem-hinweis.jsx,
   eingebunden in src/module/pflegequal-pflege.js — pflegequal.jsx bleibt
   unverändert für V4-Pin-Schutz)

   Prüft:
     - vollstationaer mit synthetischer Fassung (anhaltswerte: null,
       fachkraftAnteilZiel: null — keine erfundenen Normwerte)
     - ambulant / gemischt (FN-12): Nicht-Anwendbarkeit ohne Erfüllungsaussage
     - fehlendes m.pebem / Aufruf ohne einheit: 0 Crashes, Ausgabe unverändert
     - Einbettung über PflegeQualErgaenzung (via einheit und via einheitId)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PebemHinweis } from "../src/module/pebem-hinweis.js";
import { PflegeVerteilung } from "../src/module/pflegequal.jsx";
import { PflegeQualErgaenzung } from "../src/module/pflegequal-pflege.js";

const HEUTE = "2026-12-22";
const QUALS = [
  { id: "pfk", name: "Pflegefachkraft", fachkraft: true },
  { id: "bk", name: "Betreuungskraft § 43b", fachkraft: false },
];
const NIVEAUS = [
  { id: "n-fk", name: "Fachkraft", gruppe: "fachkraft", versorgung: "vollstationaer", qualifikationen: ["pfk"] },
  { id: "n-bk", name: "Betreuung", gruppe: "betreuung", versorgung: null, qualifikationen: ["bk"] },
];
const BASIS_M = { qualifikationen: QUALS, pflegeNiveaus: NIVEAUS };
const PERSONEN = [
  { id: "pers-1", qualifikationen: ["pfk"] },
  { id: "pers-2", qualifikationen: ["bk"] },
];
const GUELTIG = () => true;

const SYNTH_FASSUNG = Object.freeze({
  version: "113c-synth-test-1",
  gueltigVon: "2026-01-01",
  gueltigBis: null,
  bundesland: null,
  quelle: "§ 113c SGB XI (synthetisch)",
  fundstelle: "Testfassung ohne gesetzliche Richtwerte",
  quellenUrl: null,
  stand: "2026-12-01",
  pruefstatus: "vorlaeufig",
  geprueftAm: null,
  mappingNiveaus: Object.freeze({}),
  anhaltswerte: null,
  fachkraftAnteilZiel: null,
});

describe("W-OP-73 PebemHinweis (§ 113c SGB XI) & optionale Einbindung in PflegeQualErgaenzung", () => {
  it("vollstationaer mit synthetischer PeBeM-Fassung ohne Normwerte: zeigt Version, Stand, Prüfstatus und Hinweis", () => {
    const html = renderToStaticMarkup(h(PebemHinweis, {
      m: { ...BASIS_M, pebem: { versionen: [SYNTH_FASSUNG] } },
      einheit: {
        versorgungsform: "vollstationaer",
        bewohnerNachPflegegrad: { pg2: 8, pg3: 6 },
        fachkraefte: 2,
        pflegekraefte: 4,
        betreuung: 1,
      },
      heute: HEUTE,
    }));
    expect(html).toContain('class="karte-still"');
    expect(html).toContain('data-modul="pebem-113c"');
    expect(html).toContain('aria-label="Pflege-Personalbemessung (§ 113c SGB XI)"');
    expect(html).toContain("113c-synth-test-1");
    expect(html).toContain("2026-12-01");
    expect(html).toContain("vorläufig");
    expect(html).toContain("rein hinweisgebend — keine gesetzliche Konformitätszusicherung");
    expect(html).toContain("Keine Anhaltswerte hinterlegt (noch zu pflegen)");
    expect(html).toContain("Kein Fachkraft-Zielanteil hinterlegt (noch zu pflegen)");
    expect(html).not.toMatch(/style="/);
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it("ambulant und gemischt (FN-12): zeigt Nicht-Anwendbarkeit ohne falsche Erfüllungsaussage", () => {
    for (const versorgungsform of ["ambulant", "gemischt"]) {
      const html = renderToStaticMarkup(h(PebemHinweis, {
        m: { ...BASIS_M, pebem: SYNTH_FASSUNG },
        einheit: { versorgungsform, fachkraefte: 2, pflegekraefte: 4 },
        heute: HEUTE,
      }));
      expect(html, versorgungsform).toContain('data-modul="pebem-113c"');
      expect(html, versorgungsform).toContain("Nicht anwendbar:");
      expect(html, versorgungsform).toContain("FN-12");
      expect(html, versorgungsform).toContain("rein hinweisgebend — keine gesetzliche Konformitätszusicherung");
      expect(html, versorgungsform).not.toMatch(/erfüllt|konformität zugesichert|ziel erreicht|rechnerisch im rahmen/i);
      expect(html, versorgungsform).not.toContain("Fachkraftanteil (Ist):");
    }
  });

  it("fehlendes m.pebem oder Aufruf ohne einheit: 0 Crashes, PflegeVerteilung & PflegeQualErgaenzung unverändert", () => {
    expect(renderToStaticMarkup(h(PebemHinweis, {}))).toBe("");
    expect(renderToStaticMarkup(h(PebemHinweis, { m: BASIS_M, einheit: { versorgungsform: "vollstationaer" }, heute: HEUTE }))).toBe("");
    expect(renderToStaticMarkup(h(PebemHinweis, { m: { ...BASIS_M, pebem: { versionen: [] } }, einheit: { versorgungsform: "vollstationaer" }, heute: HEUTE }))).toBe("");
    expect(renderToStaticMarkup(h(PebemHinweis, { m: { ...BASIS_M, pebem: SYNTH_FASSUNG }, heute: HEUTE }))).toBe("");

    const verteilungBasis = renderToStaticMarkup(h(PflegeVerteilung, {
      m: BASIS_M,
      personenImDienst: PERSONEN,
      qualGueltig: GUELTIG,
      heute: HEUTE,
    }));
    expect(verteilungBasis).toContain("Fachkräfte: 1 · Pflegekräfte insgesamt: 1");
    expect(verteilungBasis).not.toContain("pebem-113c");

    const ergBasis = renderToStaticMarkup(h(PflegeQualErgaenzung, {
      k: { m: BASIS_M, personenImDienst: PERSONEN, qualGueltig: GUELTIG, heute: HEUTE },
      register: [],
    }));
    expect(ergBasis).not.toContain("pebem-113c");

    const ergMitEinheit = renderToStaticMarkup(h(PflegeQualErgaenzung, {
      k: {
        m: { ...BASIS_M, pebem: { versionen: [SYNTH_FASSUNG] } },
        einheit: { versorgungsform: "vollstationaer", fachkraefte: 1, pflegekraefte: 1 },
        personenImDienst: PERSONEN,
        qualGueltig: GUELTIG,
        heute: HEUTE,
      },
      register: [],
    }));
    expect(ergMitEinheit).toContain('data-modul="pebem-113c"');
    expect(ergMitEinheit).toContain("113c-synth-test-1");

    const ergMitEinheitId = renderToStaticMarkup(h(PflegeQualErgaenzung, {
      k: {
        m: {
          ...BASIS_M,
          einheiten: [{ id: "e-amb", versorgungsform: "ambulant" }],
          pebem: { versionen: [SYNTH_FASSUNG] },
        },
        einheitId: "e-amb",
        personenImDienst: PERSONEN,
        qualGueltig: GUELTIG,
        heute: HEUTE,
      },
      register: [],
    }));
    expect(ergMitEinheitId).toContain("Nicht anwendbar:");
  });
});
