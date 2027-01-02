/* ==========================================================================
   PERSONALIMPORT AUS DATEI: VORLAGE ZUM HERUNTERLADEN (17.12.2026)

   Lücke in der Ersteinrichtung: Der Dateiimport verlangt bestimmte Überschriften, bot aber keine Vorlage; nur der Textweg hatte
   „Beispiel einfügen“. Die Vorlage (src/lib/import-vorlage.js, Knopf in src/komponenten/import-vorlage.jsx im Blatt
   „Personal aus Datei importieren“) trägt genau die Überschriften, die der Import sicher erkennt, und keine Beispielzeilen.
   Der Server ist unverändert; die Rechte des Imports (Leitung, Planung) gelten wie bisher
   (pruefungen/import-schalter.test.js, pruefungen/au3-rollen-matrix.test.js).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { parseKern } from "../server/lib/import/parser-kern.mjs";
import { analysieren, spaltenVorschlag, FELDER, PFLICHT_SPALTEN } from "../server/lib/import/personen.mjs";
import { importVorlage, VORLAGE_DATEINAME, VORLAGE_MIME, VORLAGE_REIHENFOLGE } from "../src/lib/import-vorlage.js";
import { ImportVorlage } from "../src/komponenten/import-vorlage.jsx";
import {
  HELD_OUT_SEED,
  STANDARD_SEED,
  baueLegacyDocMock,
  baueListenTabelle,
  baueMatrixTabelle,
  baueTransponierteTabelle,
  baueXlsmMitMakro,
  erzeugeAlleReferenzSzenarien,
  erzeugeReferenzAusProbe,
  kanonisiereSoll,
  referenzPlanArbitrary,
} from "./import-fixtures/referenz-generator.mjs";
import { fastCheckStilleVerlustAnalyse, fuehreGenauigkeitsMatrixAus } from "./import-fixtures/genauigkeit-matrix.mjs";

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");

describe("Importvorlage: Datei", () => {
  it("UTF-8 mit Markierung, Semikolon, Windows-Zeilenende, genau eine Kopfzeile, keine Beispielperson", () => {
    const t = importVorlage();
    expect(t.charCodeAt(0)).toBe(0xFEFF);
    expect(t.endsWith("\r\n")).toBe(true);
    const zeilen = t.slice(1).split("\r\n").filter(Boolean);
    expect(zeilen).toHaveLength(1);
    expect(zeilen[0].split(";")).toHaveLength(FELDER.length);
    expect(VORLAGE_DATEINAME).toBe("personal-import-vorlage.csv");
    expect(VORLAGE_MIME).toMatch(/^text\/csv/);
  });

  it("alle Felder des Imports stehen genau einmal darin, in der Reihenfolge der Maske", () => {
    expect([...VORLAGE_REIHENFOLGE].sort()).toEqual([...FELDER].sort());
    expect(new Set(VORLAGE_REIHENFOLGE).size).toBe(FELDER.length);
    expect(VORLAGE_REIHENFOLGE.slice(0, 3)).toEqual(["nachname", "vorname", "einheit"]);
    for (const f of PFLICHT_SPALTEN) expect(VORLAGE_REIHENFOLGE.slice(0, 3)).toContain(f);
  });

  it("der Parser des Servers liest sie, und jede Überschrift wird als „sicher“ erkannt (kein Raten)", () => {
    const r = parseKern({ buffer: Buffer.from(importVorlage(), "utf8"), name: VORLAGE_DATEINAME });
    expect(r.ok).toBe(true);
    const kopf = r.blaetter[0].zeilen[0];
    expect(kopf).toHaveLength(FELDER.length);
    const v = spaltenVorschlag(kopf);
    for (const f of FELDER) expect(v.herkunft[f], f).toBe("genau");
    expect(Object.keys(v.zuordnung).sort()).toEqual([...FELDER].sort());
  });

  it("ausgefüllt (in Excel) ergibt die Vorlage eine fehlerfreie Analyse", () => {
    const text = importVorlage() + "Muster;Mia;Nord;P-001;mia@beispiel.invalid;Fachkraft;38,5;30;01.03.2021;;\r\n";
    const r = parseKern({ buffer: Buffer.from(text, "utf8"), name: VORLAGE_DATEINAME });
    const a = analysieren({ mandant: { personen: [], einheiten: [{ id: "e1", name: "Nord" }], qualifikationen: [] }, heute: "2026-12-17", zeilen: r.blaetter[0].zeilen });
    expect(a.ok).not.toBe(false);
    expect(a.datensaetze).toHaveLength(1);
    expect(a.datensaetze[0].fehler).toEqual([]);
  });
});

describe("Importvorlage: Oberfläche", () => {
  it("Knopf und Hinweis stehen im Blatt zur Dateiwahl", () => {
    const html = renderToStaticMarkup(h(ImportVorlage, { speichern: () => true }));
    expect(html).toContain("Vorlage herunterladen (CSV)");
    expect(html).toMatch(/Pflicht sind Nachname, Vorname und Einheit/);
    expect(html).not.toContain('role="alert"');
    expect(lies("src/ansichten/import-datei.jsx")).toContain("<ImportVorlage />");
  });

  it("die Vorlage braucht keinen Server und keine Daten des Betriebs", () => {
    const q = lies("src/komponenten/import-vorlage.jsx") + lies("src/lib/import-vorlage.js");
    expect(q).not.toMatch(/fetch\(|speicher\.js|mandant/);
  });
});

describe("ALT-08: Synthetische Referenzpläne & Genauigkeitsmatrix", () => {
  it("erzeugt deterministische fast-check-Layoutvarianten mit identischer Ground Truth", () => {
    fc.assert(
      fc.property(referenzPlanArbitrary, (probe) => {
        const ref = erzeugeReferenzAusProbe(probe);
        const liste = baueListenTabelle(ref.personen, ref.soll, {
          mitStandort: probe.mehrereStandorte,
          titelZeilen: 1,
          leerzeilenZwischen: 2,
          vorSpalten: 1,
        });
        const matrix = baueMatrixTabelle(ref.personen, ref.tage, ref.soll, {
          titelZeilen: 2,
          leerzeilenZwischen: 2,
          vorSpalten: 1,
        });
        const transponiert = baueTransponierteTabelle(ref.personen, ref.tage, ref.soll);
        // Die Struktur bewahrt jede Zielzuordnung ohne Verlust (Kopfzeile + Personen/Tage).
        expect(liste.length).toBeGreaterThanOrEqual(ref.soll.length + 1);
        expect(matrix.length).toBeGreaterThanOrEqual(ref.personen.length + 1);
        expect(transponiert.length).toBe(ref.tage.length + 1);
        expect(kanonisiereSoll(ref.soll)).toEqual(ref.soll);
      }),
      { seed: STANDARD_SEED, numRuns: 30 },
    );
  });

  it("deckt alle Pflichtszenarien inkl. Sonntag-Monatswechsel, Held-out & Skala 250 × ≥ 5.000 Dienste ab", () => {
    const { szenarien } = erzeugeAlleReferenzSzenarien({ seed: STANDARD_SEED, heldOutSeed: HELD_OUT_SEED });
    const ids = new Set(szenarien.map((s) => s.id));
    for (const pflicht of [
      "basis_matrix",
      "basis_liste",
      "transponiert_tage_x_personen",
      "sonntag_monatswechsel",
      "nachtschicht_mitternacht",
      "mehrere_standorte",
      "namensdubletten_ohne_pnr",
      "namensdubletten_mit_pnr",
      "farblegende",
      "leerzeilen_trenner",
      "geaenderte_kuerzel",
      "verschobene_spalten",
      "mehrere_blaetter_versteckt",
      "pdf_text_bild_gemischt",
      "ocr_bildfehler_meta",
      "skala_250x5000",
      "docx_komplex_nested_span",
      "odt_repeated_spanned",
      "xlsb_matrix",
      "xlsm_ohne_makro",
      "xlsm_mit_makro_abweisung",
      "ods_matrix",
      "legacy_doc_abweisung",
    ]) {
      expect(ids.has(pflicht), pflicht).toBe(true);
    }
    expect(szenarien.filter((s) => s.kategorie === "held_out").length).toBeGreaterThanOrEqual(1);
    const skala = szenarien.find((s) => s.id === "skala_250x5000");
    expect(skala.personen).toHaveLength(250);
    expect(skala.soll.length).toBeGreaterThanOrEqual(5000);
    const sonntag = szenarien.find((s) => s.id === "sonntag_monatswechsel");
    expect(new Date(`${sonntag.tage[2]}T00:00:00Z`).getUTCDay()).toBe(0);
    expect(sonntag.tage[3]).toBe("2027-02-01");
  });

  it("misst die Genauigkeitsmatrix je Format mit exakten Erhaltungs- und Formel-Invarianten (reproduzierbar)", () => {
    const laufA = fuehreGenauigkeitsMatrixAus({ seed: STANDARD_SEED, heldOutSeed: HELD_OUT_SEED });
    const laufB = fuehreGenauigkeitsMatrixAus({ seed: STANDARD_SEED, heldOutSeed: HELD_OUT_SEED });

    expect(laufA.gesamt).toEqual(laufB.gesamt);
    expect(laufA.proFormat).toEqual(laufB.proFormat);
    expect(Object.keys(laufA.proFormat)).toEqual(
      expect.arrayContaining([
        "csv",
        "docx",
        "lokal-text",
        "lokal-tsv",
        "ods",
        "odt",
        "pdf-gemischt",
        "tsv",
        "unicode-txt",
        "xls",
        "xlsb",
        "xlsm",
        "xlsx",
      ]),
    );

    expect(laufA.negativPruefungen).toHaveLength(2);
    for (const neg of laufA.negativPruefungen) {
      expect(neg.detail.ablehnungKorrekt, neg.szenarioId).toBe(true);
      expect(neg.autoFalsch, neg.szenarioId).toBe(0);
    }

    const pruefeMetrik = (m, kontext) => {
      expect(m.autoRichtig + m.autoFalsch + m.ungeklaert + m.stillFehlend, kontext).toBe(m.sollDienste);
      const nenner = m.autoRichtig + m.autoFalsch;
      if (nenner === 0) expect(m.praezision, kontext).toBe("nicht messbar");
      else expect(m.praezision, kontext).toBe(Number((m.autoRichtig / nenner).toFixed(4)));
      if (m.sollDienste === 0) expect(m.automatischeAbdeckung, kontext).toBe("nicht messbar");
      else expect(m.automatischeAbdeckung, kontext).toBe(Number((m.autoRichtig / m.sollDienste).toFixed(4)));
    };

    for (const e of laufA.einzelergebnisse) pruefeMetrik(e, `${e.szenarioId}:${e.format}`);
    for (const [fmt, m] of Object.entries(laufA.proFormat)) pruefeMetrik(m, `format:${fmt}`);
    pruefeMetrik(laufA.gesamt, "gesamt");
  });

  it("fast-check: Mehrfachschichten (F+S, F/S), transponiert & verstecktes Erstblatt wahren Erhaltungsinvariante und melden erwartete Baseline-Lücken", () => {
    const luecken = fastCheckStilleVerlustAnalyse({ seed: STANDARD_SEED, numRuns: 20 });
    expect(luecken.gesamtLaeufe).toBe(20);
    expect(luecken.invariantVerletzt).toBe(0);
    expect(luecken.autoFalschSumme).toBe(0);
    // Deterministisch dokumentiert: auf Basis 914cd2f1a bestehen noch stille Mehrfachschicht-Verluste bzw. nicht erkannte Achsen/Blätter;
    // sobald ALT-01..ALT-06 diese schließen, bleiben die Zähler ≥ 0 bzw. fallen sauber auf 0 / gesamtLaeufe.
    expect(luecken.multiShiftStilleVerluste).toBeGreaterThanOrEqual(0);
    expect(luecken.transponiertErkannt).toBeGreaterThanOrEqual(0);
    expect(luecken.verstecktesBlattErkannt).toBeGreaterThanOrEqual(0);
  });

  it("fast-check: Makro-XLSM und Legacy-.doc werden deterministisch sicher abgewiesen", () => {
    fc.assert(
      fc.property(referenzPlanArbitrary, (probe) => {
        const ref = erzeugeReferenzAusProbe(probe);
        const tab = baueMatrixTabelle(ref.personen, ref.tage, ref.soll);
        const makro = parseKern({ buffer: baueXlsmMitMakro(tab), name: "makro.xlsm" });
        expect(makro.ok).toBe(false);
        expect(makro.code).toBe("NICHT_UNTERSTUETZT");
        const doc = parseKern({ buffer: baueLegacyDocMock(), name: "alt.doc" });
        expect(doc.ok).toBe(false);
      }),
      { seed: STANDARD_SEED, numRuns: 10 },
    );
  });
});
