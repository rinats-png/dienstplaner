/* ==========================================================================
   P27-W04 / PB-35 — Härtung § 113c SGB XI (PeBeM)

   Prüft deterministische Berechnungen, fail-closed Schutz unbestätigter
   Null-Werte (anhaltswerte: null, fachkraftAnteilZiel: null), Validierungs-
   grenzen (negativ, NaN, null, Infinity, -0, Überlauf, 0 Bewohner/Kräfte),
   unbekannte Qualifikationscodes, Shadowing-/Bypass-Abwehr und Transparenz
   der Rechtsquellen-Metadaten (inkl. sperrt: false in allen Pfaden).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  PEBEM_STANDARD_VERSIONEN,
  PEBEM_STAND_WARN_TAGE,
  pruefePebemFassung,
  pebemVersionAnhaengen,
  bewertePebemEinheit,
} from "../server/lib/modul-pebem.mjs";

const HEUTE = "2026-12-22";

const GUELTIGE_FASSUNG = Object.freeze({
  version: "113c-synth-2026-1",
  gueltigVon: "2026-01-01",
  gueltigBis: null,
  bundesland: "BE",
  quelle: "§ 113c SGB XI (synthetischer Test)",
  fundstelle: "Synthetische Testfundstelle ohne amtliche Tabellenwerte",
  quellenUrl: "https://example.org/pebem-synth",
  stand: "2026-12-01",
  pruefstatus: "geprueft",
  geprueftAm: "2026-12-02",
  mappingNiveaus: Object.freeze({}),
  anhaltswerte: null,
  fachkraftAnteilZiel: null,
});

const QUAL_BETREUUNG = Object.freeze({ id: "q-43b", name: "Betreuungskraft § 43b SGB XI", fachkraft: false });
const QUAL_PFK = Object.freeze({ id: "q-pfk", name: "Pflegefachkraft", fachkraft: true });

describe("P27-W04 / PB-35 — Standardgerüst und Quellen-Transparenz (wert: null)", () => {
  it("erhält alle unbestätigten Werte strikt als null und tief eingefroren", () => {
    expect(Object.isFrozen(PEBEM_STANDARD_VERSIONEN)).toBe(true);
    expect(PEBEM_STANDARD_VERSIONEN).toHaveLength(1);
    const std = PEBEM_STANDARD_VERSIONEN[0];
    expect(Object.isFrozen(std)).toBe(true);
    expect(Object.isFrozen(std.mappingNiveaus)).toBe(true);
    expect(std.anhaltswerte).toBeNull();
    expect(std.fachkraftAnteilZiel).toBeNull();
    // Seit Wave-25C (W07/09.04) trägt das Standardgerüst die amtliche § 113c-URL; unbestätigte Werte/Daten bleiben null.
    expect(std.quellenUrl).toBe("https://www.gesetze-im-internet.de/sgb_11/__113c.html");
    expect(std.stand).toBeNull();
    expect(std.geprueftAm).toBeNull();
    expect(std.pruefstatus).toBe("vorlaeufig");
  });

  it("gibt vollständige Quellen-Metadaten in bewertePebemEinheit zurück und setzt zielErreicht bei null auf null", () => {
    const erg = bewertePebemEinheit(
      {
        versorgungsform: "vollstationaer",
        bewohnerNachPflegegrad: { pg1: 1, pg2: 2, pg3: 3, pg4: 2, pg5: 1 },
        fachkraefte: 3,
        pflegekraefte: 6,
      },
      { fassung: GUELTIGE_FASSUNG, heute: HEUTE },
    );
    expect(erg.ok).toBe(true);
    expect(erg.sperrt).toBe(false);
    expect(erg.pebemVersion).toBe("113c-synth-2026-1");
    expect(erg.stand).toBe("2026-12-01");
    expect(erg.quelle).toBe(GUELTIGE_FASSUNG.quelle);
    expect(erg.fundstelle).toBe(GUELTIGE_FASSUNG.fundstelle);
    expect(erg.quellenUrl).toBe("https://example.org/pebem-synth");
    expect(erg.gueltigVon).toBe("2026-01-01");
    expect(erg.gueltigBis).toBeNull();
    expect(erg.geprueftAm).toBe("2026-12-02T00:00:00.000Z");
    expect(erg.veraltet).toBe(false);
    expect(erg.kennzahlen.anhaltswerte).toBeNull();
    expect(erg.kennzahlen.fachkraftAnteilZiel).toBeNull();
    expect(erg.kennzahlen.zielErreicht).toBeNull();
    expect(erg.warnungen.join(" ")).toMatch(/Keine Anhaltswerte/);
    expect(erg.warnungen.join(" ")).toMatch(/Kein Fachkraft-Zielanteil/);
  });

  it("warnt ausdrücklich bei fehlender quelle, fundstelle, quellenUrl, leerem anhaltswerte-Objekt, unbekanntem pruefstatus und zukünftigem geprueftAm", () => {
    const pr = pruefePebemFassung(
      {
        ...GUELTIGE_FASSUNG,
        quelle: "   ",
        fundstelle: null,
        quellenUrl: null,
        pruefstatus: "verified",
        geprueftAm: "2027-01-15",
        anhaltswerte: {},
      },
      { heute: HEUTE },
    );
    expect(pr.ok).toBe(true);
    expect(pr.pruefstatus).toBe("vorlaeufig");
    expect(pr.wirkung).toBe("hinweis");
    const text = pr.warnungen.join(" | ");
    expect(text).toMatch(/quelle/i);
    expect(text).toMatch(/fundstelle/i);
    expect(text).toMatch(/quellenUrl/);
    expect(text).toMatch(/pruefstatus/i);
    expect(text).toMatch(/geprueftAm.*Zukunft/);
    expect(text).toMatch(/anhaltswerte.*leer/);
  });

  it("markiert stand genau an der 365-Tage-Grenze noch nicht als veraltet und ab 366 Tagen als veraltet", () => {
    expect(PEBEM_STAND_WARN_TAGE).toBe(365);
    const genau365 = pruefePebemFassung({ ...GUELTIGE_FASSUNG, stand: "2025-12-22" }, { heute: HEUTE });
    expect(genau365.veraltet).toBe(false);
    const tag366 = pruefePebemFassung({ ...GUELTIGE_FASSUNG, stand: "2025-12-21" }, { heute: HEUTE });
    expect(tag366.veraltet).toBe(true);
    expect(tag366.warnungen.join(" ")).toMatch(/älter als 365 Tage/);
  });
});

describe("P27-W04 / PB-35 — Fassungs-Validierung und append-only Historisierung", () => {
  it("lehnt ungültige quellenUrl-Formate strikt ab", () => {
    for (const url of [
      "http://example.org/pebem",
      "https://",
      "https:///pfad",
      "https://user:pass@example.org/pebem",
      "https://example.org/pfad\nheader",
      "https://example.org/mit leerzeichen",
      "javascript:alert(1)",
    ]) {
      const pr = pruefePebemFassung({ ...GUELTIGE_FASSUNG, quellenUrl: url }, { heute: HEUTE });
      expect(pr.ok, `url=${url}`).toBe(false);
    }
  });

  it("lehnt unsichere Prototyp-Schlüssel und leere Schlüssel in mappingNiveaus und anhaltswerte ab", () => {
    const protoMapping = JSON.parse('{"__proto__":"x"}');
    const protoAnhalt = JSON.parse('{"__proto__":1}');
    expect(pruefePebemFassung({ ...GUELTIGE_FASSUNG, mappingNiveaus: protoMapping }, { heute: HEUTE }).ok).toBe(false);
    expect(pruefePebemFassung({ ...GUELTIGE_FASSUNG, mappingNiveaus: { constructor: "x" } }, { heute: HEUTE }).ok).toBe(false);
    expect(pruefePebemFassung({ ...GUELTIGE_FASSUNG, mappingNiveaus: { "": "x" } }, { heute: HEUTE }).ok).toBe(false);
    expect(pruefePebemFassung({ ...GUELTIGE_FASSUNG, anhaltswerte: protoAnhalt }, { heute: HEUTE }).ok).toBe(false);
    expect(pruefePebemFassung({ ...GUELTIGE_FASSUNG, anhaltswerte: { prototype: 1 } }, { heute: HEUTE }).ok).toBe(false);
    expect(pruefePebemFassung({ ...GUELTIGE_FASSUNG, anhaltswerte: { "  ": 1 } }, { heute: HEUTE }).ok).toBe(false);
  });

  it("lehnt negative, NaN, Infinity, null-Einträge und falsche Typen in anhaltswerte und fachkraftAnteilZiel ab", () => {
    for (const bad of [-0.01, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, null, "1", true, []]) {
      expect(pruefePebemFassung({ ...GUELTIGE_FASSUNG, anhaltswerte: { pg1: bad } }, { heute: HEUTE }).ok, `anhalt=${String(bad)}`).toBe(false);
    }
    for (const bad of [-0.01, 1.01, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "0.5", false, {}]) {
      expect(pruefePebemFassung({ ...GUELTIGE_FASSUNG, fachkraftAnteilZiel: bad }, { heute: HEUTE }).ok, `ziel=${String(bad)}`).toBe(false);
    }
    expect(pruefePebemFassung({ ...GUELTIGE_FASSUNG, anhaltswerte: { pg1: 0 }, fachkraftAnteilZiel: 0 }, { heute: HEUTE }).ok).toBe(true);
    expect(pruefePebemFassung({ ...GUELTIGE_FASSUNG, fachkraftAnteilZiel: 1 }, { heute: HEUTE }).ok).toBe(true);
  });

  it("normalisiert fehlende Felder bei pebemVersionAnhaengen auf null, isoliert Mutationen und übersteht Zyklen sowie halb-eingefrorene Objekte", () => {
    const zyklisch = { label: "z" };
    zyklisch.self = zyklisch;
    const teilGefroren = Object.freeze({ nested: { a: 1 }, zyklisch });
    const neu = {
      version: "  113c-append-1  ",
      quelle: "§ 113c SGB XI",
      fundstelle: "Test",
      pruefstatus: "vorlaeufig",
      mappingNiveaus: teilGefroren,
    };
    const res = pebemVersionAnhaengen(PEBEM_STANDARD_VERSIONEN, neu, { heute: HEUTE });
    expect(res.ok).toBe(true);
    expect(res.fassung.version).toBe("113c-append-1");
    expect(res.fassung.anhaltswerte).toBeNull();
    expect(res.fassung.fachkraftAnteilZiel).toBeNull();
    expect(res.fassung.quellenUrl).toBeNull();
    expect(res.fassung.stand).toBeNull();
    expect(res.fassung.gueltigVon).toBeNull();
    expect(res.fassung.gueltigBis).toBeNull();
    expect(res.fassung.geprueftAm).toBeNull();
    expect(res.fassung.bundesland).toBeNull();
    expect(Object.isFrozen(res.fassung)).toBe(true);
    expect(Object.isFrozen(res.fassung.mappingNiveaus.nested)).toBe(true);
    expect(Object.isFrozen(res.fassung.mappingNiveaus.zyklisch)).toBe(true);
    expect(res.fassung.mappingNiveaus.zyklisch.self).toBe(res.fassung.mappingNiveaus.zyklisch);
  });
});

describe("P27-W04 / PB-35 — Grenzwerte, Null-Teilung, Überlauf und Determinismus", () => {
  it("normalisiert -0 zu 0 und behandelt 0 Bewohner / 0 Personal ohne NaN oder Division durch 0", () => {
    const nullBewohner = bewertePebemEinheit(
      {
        versorgungsform: "vollstationaer",
        bewohnerNachPflegegrad: { pg1: -0, pg2: 0, pg3: 0, pg4: 0, pg5: 0 },
        fachkraefte: -0,
        assistenten: -0,
        pflegekraefte: -0,
        betreuung: -0,
      },
      { fassung: { ...GUELTIGE_FASSUNG, fachkraftAnteilZiel: 0 }, heute: HEUTE },
    );
    expect(nullBewohner.ok).toBe(true);
    expect(nullBewohner.sperrt).toBe(false);
    expect(nullBewohner.fehlendeGrade).toEqual([]);
    expect(Object.is(nullBewohner.kennzahlen.bewohnerGesamt, 0)).toBe(true);
    expect(Object.is(nullBewohner.kennzahlen.fachkraefte, 0)).toBe(true);
    expect(Object.is(nullBewohner.kennzahlen.pflegekraefte, 0)).toBe(true);
    expect(Object.is(nullBewohner.kennzahlen.assistenten, 0)).toBe(true);
    expect(Object.is(nullBewohner.kennzahlen.betreuungGetrennt, 0)).toBe(true);
    expect(nullBewohner.kennzahlen.fachkraftAnteilIst).toBeNull();
    expect(nullBewohner.kennzahlen.zielErreicht).toBeNull();

    const leerBewohner = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", bewohnerNachPflegegrad: {}, fachkraefte: 0, assistenten: 0 },
      { fassung: GUELTIGE_FASSUNG, heute: HEUTE },
    );
    expect(leerBewohner.ok).toBe(true);
    expect(leerBewohner.fehlendeGrade).toEqual(["pg1", "pg2", "pg3", "pg4", "pg5"]);
    expect(leerBewohner.kennzahlen.bewohnerGesamt).toBeNull();
    expect(Object.is(leerBewohner.kennzahlen.pflegekraefte, 0)).toBe(true);
    expect(leerBewohner.kennzahlen.fachkraftAnteilIst).toBeNull();

    const nullFach = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", fachkraefte: 0, pflegekraefte: 4 },
      { fassung: { ...GUELTIGE_FASSUNG, fachkraftAnteilZiel: 0.5 }, heute: HEUTE },
    );
    expect(nullFach.ok).toBe(true);
    expect(Object.is(nullFach.kennzahlen.fachkraftAnteilIst, 0)).toBe(true);
    expect(nullFach.kennzahlen.zielErreicht).toBe(false);
    expect(nullFach.stufe).toBe("achtung");
    expect(nullFach.sperrt).toBe(false);

    const nullZiel = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", fachkraefte: 0, pflegekraefte: 4 },
      { fassung: { ...GUELTIGE_FASSUNG, fachkraftAnteilZiel: 0 }, heute: HEUTE },
    );
    expect(nullZiel.ok).toBe(true);
    expect(nullZiel.kennzahlen.zielErreicht).toBe(true);
    expect(nullZiel.stufe).toBe("hinweis");
    expect(nullZiel.sperrt).toBe(false);
  });

  it("weist negative, NaN, Infinity und nicht-numerische Eingaben in allen Zahlenfeldern ab", () => {
    for (const feld of ["fachkraefte", "pflegekraefte", "assistenten", "betreuung"]) {
      for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "", "2", true, false, [], {}]) {
        const erg = bewertePebemEinheit({ versorgungsform: "vollstationaer", [feld]: bad }, { heute: HEUTE });
        expect(erg.ok, `${feld}=${String(bad)}`).toBe(false);
        expect(erg.zustand).toBe("ungueltig");
        expect(erg.sperrt).toBe(false);
        expect(erg.kennzahlen).toBeNull();
      }
    }
    for (const bad of ["pg0", "pg6", "0", "6", "__proto__", "pg10"]) {
      const obj = JSON.parse(`{"${bad}":1}`);
      const erg = bewertePebemEinheit({ versorgungsform: "vollstationaer", bewohnerNachPflegegrad: obj }, { heute: HEUTE });
      expect(erg.ok, `pg=${bad}`).toBe(false);
      expect(erg.sperrt).toBe(false);
    }
  });

  it("fängt numerischen Überlauf bei fachkraefte + assistenten und bewohnerNachPflegegrad ab", () => {
    const sumUeberlauf = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", fachkraefte: Number.MAX_VALUE, assistenten: Number.MAX_VALUE },
      { fassung: GUELTIGE_FASSUNG, heute: HEUTE },
    );
    expect(sumUeberlauf.ok).toBe(false);
    expect(sumUeberlauf.sperrt).toBe(false);
    expect(sumUeberlauf.kennzahlen).toBeNull();

    const bewUeberlauf = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", bewohnerNachPflegegrad: { pg1: Number.MAX_VALUE, pg2: Number.MAX_VALUE } },
      { fassung: GUELTIGE_FASSUNG, heute: HEUTE },
    );
    expect(bewUeberlauf.ok).toBe(false);
    expect(bewUeberlauf.sperrt).toBe(false);
    expect(bewUeberlauf.kennzahlen).toBeNull();
  });

  it("bewahrt FN-12 nicht_anwendbar bei ambulant/Variationen und verschluckt fehlerhafte Fassung nicht", () => {
    for (const form of ["ambulant", "gemischt", "beides", "", " vollstationaer ", "VOLLSTATIONAER", null, undefined]) {
      const erg = bewertePebemEinheit({ versorgungsform: form, fachkraefte: 2, pflegekraefte: 4 }, { heute: HEUTE });
      expect(erg.ok, `form=${String(form)}`).toBe(true);
      expect(erg.zustand).toBe("nicht_anwendbar");
      expect(erg.sperrt).toBe(false);
      expect(erg.kennzahlen).toBeNull();
    }

    const mitKaputterFassung = bewertePebemEinheit(
      { versorgungsform: "ambulant" },
      { fassung: { ...GUELTIGE_FASSUNG, anhaltswerte: { pg1: -5 } }, heute: HEUTE },
    );
    expect(mitKaputterFassung.zustand).toBe("nicht_anwendbar");
    expect(mitKaputterFassung.ok).toBe(false);
    expect(mitKaputterFassung.sperrt).toBe(false);
    expect(mitKaputterFassung.fehler.length).toBeGreaterThan(0);
    expect(mitKaputterFassung.kennzahlen).toBeNull();
  });

  it("ist strikt deterministisch bei identischen Eingaben", () => {
    const einheit = {
      versorgungsform: "vollstationaer",
      bewohnerNachPflegegrad: { pg1: 3, pg2: 5, pg3: 7, pg4: 2, pg5: 1 },
      fachkraefte: 4,
      assistenten: 4,
      betreuung: 2,
      qualifikationenInZaehlung: ["q-pfk"],
    };
    const opt = { fassung: GUELTIGE_FASSUNG, qualifikationen: [QUAL_PFK, QUAL_BETREUUNG], heute: HEUTE };
    expect(bewertePebemEinheit(einheit, opt)).toEqual(bewertePebemEinheit(einheit, opt));
  });
});

describe("P27-W04 / PB-35 — Unbekannte Qualifikationscodes, Container-Validierung und § 43b-Shadowing", () => {
  it("weist unbekannte String-Qualifikationscodes und ungültige Einträge in pflegeNiveaus[].qualifikationen ab", () => {
    const unbekannt = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", fachkraefte: 1, pflegekraefte: 2 },
      {
        qualifikationen: [QUAL_PFK, QUAL_BETREUUNG],
        pflegeNiveaus: [{ id: "n1", name: "Assistenz", gruppe: "assistenz", qualifikationen: ["q-unbekannt"] }],
        heute: HEUTE,
      },
    );
    expect(unbekannt.ok).toBe(false);
    expect(unbekannt.sperrt).toBe(false);
    expect(unbekannt.fehler.join(" ")).toMatch(/unbekannte Qualifikations-ID/i);

    for (const bad of ["", "   ", null, 42]) {
      const erg = bewertePebemEinheit(
        { versorgungsform: "vollstationaer", fachkraefte: 1, pflegekraefte: 2 },
        {
          qualifikationen: [QUAL_PFK],
          pflegeNiveaus: [{ id: "n1", name: "Assistenz", gruppe: "assistenz", qualifikationen: [bad] }],
          heute: HEUTE,
        },
      );
      expect(erg.ok, `bad=${String(bad)}`).toBe(false);
      expect(erg.sperrt).toBe(false);
    }
  });

  it("weist Nicht-Array-Container und Nicht-Objekt-Niveaus fail-closed ab", () => {
    const nichtListeZaehlung = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", qualifikationenInZaehlung: "q-43b" },
      { qualifikationen: [QUAL_BETREUUNG], heute: HEUTE },
    );
    expect(nichtListeZaehlung.ok).toBe(false);
    expect(nichtListeZaehlung.sperrt).toBe(false);

    const nichtListeNiveaus = bewertePebemEinheit(
      { versorgungsform: "vollstationaer" },
      { pflegeNiveaus: { id: "n1" }, heute: HEUTE },
    );
    expect(nichtListeNiveaus.ok).toBe(false);
    expect(nichtListeNiveaus.sperrt).toBe(false);

    const nichtListeQuals = bewertePebemEinheit(
      { versorgungsform: "vollstationaer" },
      { qualifikationen: "q-pfk", heute: HEUTE },
    );
    expect(nichtListeQuals.ok).toBe(false);
    expect(nichtListeQuals.sperrt).toBe(false);

    const nullNiveau = bewertePebemEinheit(
      { versorgungsform: "vollstationaer" },
      { pflegeNiveaus: [null], heute: HEUTE },
    );
    expect(nullNiveau.ok).toBe(false);
    expect(nullNiveau.sperrt).toBe(false);

    const nichtListeNiveauQuals = bewertePebemEinheit(
      { versorgungsform: "vollstationaer" },
      { pflegeNiveaus: [{ id: "n1", name: "Mix", gruppe: "assistenz", qualifikationen: "q-43b" }], heute: HEUTE },
    );
    expect(nichtListeNiveauQuals.ok).toBe(false);
    expect(nichtListeNiveauQuals.sperrt).toBe(false);
  });

  it("blockiert Leerzeichen-gepolsterte § 43b-IDs, ungültige Objekt-IDs und doppelte Qualifikations-ID-Überschreibung", () => {
    const gepolstert = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", qualifikationenInZaehlung: ["  q-43b  "] },
      { qualifikationen: [QUAL_BETREUUNG, QUAL_PFK], heute: HEUTE },
    );
    expect(gepolstert.ok).toBe(false);
    expect(gepolstert.fehler.join(" ")).toMatch(/43b SGB XI/);

    const niveauGepolstert = bewertePebemEinheit(
      { versorgungsform: "vollstationaer" },
      {
        qualifikationen: [QUAL_BETREUUNG, QUAL_PFK],
        pflegeNiveaus: [{ id: "n1", name: "Assistenz", gruppe: "assistenz", qualifikationen: [" q-43b "] }],
        heute: HEUTE,
      },
    );
    expect(niveauGepolstert.ok).toBe(false);
    expect(niveauGepolstert.fehler.join(" ")).toMatch(/43b SGB XI/);

    const shadowing = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", qualifikationenInZaehlung: ["q-43b"] },
      {
        qualifikationen: [QUAL_BETREUUNG, { id: "q-43b", name: "Pflegefachkraft", fachkraft: true }],
        heute: HEUTE,
      },
    );
    expect(shadowing.ok).toBe(false);
    expect(shadowing.sperrt).toBe(false);
    expect(shadowing.fehler.join(" ")).toMatch(/43b SGB XI/);

    for (const badObj of [{ id: "   ", name: "Pflegehilfe" }, { id: 123, name: "Pflegehilfe" }]) {
      const ergZaehlung = bewertePebemEinheit(
        { versorgungsform: "vollstationaer", qualifikationenInZaehlung: [badObj] },
        { qualifikationen: [QUAL_PFK], heute: HEUTE },
      );
      expect(ergZaehlung.ok, `zaehlung=${JSON.stringify(badObj)}`).toBe(false);

      const ergNiveau = bewertePebemEinheit(
        { versorgungsform: "vollstationaer" },
        {
          qualifikationen: [QUAL_PFK],
          pflegeNiveaus: [{ id: "n1", name: "Assistenz", gruppe: "assistenz", qualifikationen: [badObj] }],
          heute: HEUTE,
        },
      );
      expect(ergNiveau.ok, `niveau=${JSON.stringify(badObj)}`).toBe(false);
    }
  });
});
