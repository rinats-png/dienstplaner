/* ==========================================================================
   W7 — § 113c SGB XI (PeBeM) & Bugfix server/lib/modul-qualscore.mjs:34
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  PEBEM_STANDARD_VERSIONEN,
  pruefePebemFassung,
  pebemVersionAnhaengen,
  bewertePebemEinheit,
} from "../server/lib/modul-pebem.mjs";
import { modulQualScore } from "../server/lib/modul-qualscore.mjs";

const HEUTE = "2026-12-22";

describe("W7 § 113c SGB XI (PeBeM): Rechtsquellen & Versorgungstrennung", () => {
  it("enthält keine hartcodierten Anhaltswerte oder Fachkraftquoten und startet vorlaeufig", () => {
    expect(PEBEM_STANDARD_VERSIONEN).toHaveLength(1);
    const f = PEBEM_STANDARD_VERSIONEN[0];
    expect(f.pruefstatus).toBe("vorlaeufig");
    expect(f.anhaltswerte).toBeNull();
    expect(f.fachkraftAnteilZiel).toBeNull();
    const pr = pruefePebemFassung(f, { heute: HEUTE });
    expect(pr.ok).toBe(true);
    expect(pr.pruefstatus).toBe("vorlaeufig");
    expect(pr.wirkung).toBe("hinweis");
    expect(pr.veraltet).toBe(true);
    expect(pr.warnungen.join(" ")).toMatch(/vorläufig/);
  });

  it("trennt strikt vollstationaer von ambulant, gemischt, beides und fehlend (FN-12)", () => {
    for (const form of ["ambulant", "gemischt", "beides", null, undefined, "tagespflege"]) {
      const erg = bewertePebemEinheit({ versorgungsform: form, fachkraefte: 2, pflegekraefte: 4 }, { heute: HEUTE });
      expect(erg.ok, String(form)).toBe(true);
      expect(erg.zustand, String(form)).toBe("nicht_anwendbar");
      expect(erg.sperrt, String(form)).toBe(false);
      expect(erg.grund, String(form)).toMatch(/FN-12/);
      expect(erg.pebemVersion).toBe(PEBEM_STANDARD_VERSIONEN[0].version);
      expect(erg.quelle).toContain("§ 113c SGB XI");
      expect(erg.pruefstatus).toBe("vorlaeufig");
    }
  });

  it("verwaltet versionen[] streng append-only und lehnt Duplikate/Rücksprünge ab", () => {
    const neu = {
      version: "113c-2026-01",
      gueltigVon: "2026-01-01",
      gueltigBis: null,
      bundesland: "BY",
      quelle: "§ 113c SGB XI",
      fundstelle: "Testfundstelle",
      quellenUrl: "https://example.org/pebem",
      stand: "2026-06-01",
      pruefstatus: "geprueft",
      geprueftAm: "2026-06-02",
      mappingNiveaus: {},
      anhaltswerte: null,
      fachkraftAnteilZiel: null,
    };
    const r1 = pebemVersionAnhaengen(PEBEM_STANDARD_VERSIONEN, neu, { heute: HEUTE });
    expect(r1.ok).toBe(true);
    expect(r1.versionen).toHaveLength(2);
    expect(PEBEM_STANDARD_VERSIONEN).toHaveLength(1);
    expect(r1.fassung.pruefstatus).toBe("geprueft");

    expect(pebemVersionAnhaengen(r1.versionen, neu, { heute: HEUTE }).ok).toBe(false);
    expect(pebemVersionAnhaengen(r1.versionen, { ...neu, version: "  113c-2026-01  " }, { heute: HEUTE }).ok).toBe(false);
    expect(pebemVersionAnhaengen(r1.versionen, { ...neu, version: "113c-alt", gueltigVon: "2025-12-01" }, { heute: HEUTE }).ok).toBe(false);
    // Tief eingefroren
    expect(Object.isFrozen(r1.fassung)).toBe(true);
    expect(Object.isFrozen(r1.fassung.mappingNiveaus)).toBe(true);
    // Monotonie auch gegen frühere Vorgänger (nicht nur den letzten Eintrag)
    const mitOhneDatum = pebemVersionAnhaengen(r1.versionen, { ...neu, version: "113c-ohne-datum", gueltigVon: null }, { heute: HEUTE });
    expect(mitOhneDatum.ok).toBe(true);
    expect(pebemVersionAnhaengen(mitOhneDatum.versionen, { ...neu, version: "113c-ruecksprung", gueltigVon: "2025-06-01" }, { heute: HEUTE }).ok).toBe(false);
    expect(pruefePebemFassung({ ...neu, fachkraftAnteilZiel: 1.5 }, { heute: HEUTE }).ok).toBe(false);
    expect(pruefePebemFassung({ ...neu, anhaltswerte: { pg1: -1 } }, { heute: HEUTE }).ok).toBe(false);
  });

  it("lehnt negative, NaN, Infinity und § 43b Betreuungskräfte hart ab — ohne Besetzungssperre", () => {
    const qualBetreuung = { id: "q-43b", name: "Betreuungskraft § 43b SGB XI", fachkraft: false };
    const qualPflege = { id: "q-pfk", name: "Pflegefachkraft", fachkraft: true };

    const neg = bewertePebemEinheit({ versorgungsform: "vollstationaer", fachkraefte: -1, pflegekraefte: 4 }, { heute: HEUTE });
    expect(neg.ok).toBe(false);
    expect(neg.sperrt).toBe(false);

    const nan = bewertePebemEinheit({ versorgungsform: "vollstationaer", fachkraefte: Number.NaN, pflegekraefte: 4 }, { heute: HEUTE });
    expect(nan.ok).toBe(false);
    expect(nan.sperrt).toBe(false);

    const pgNeg = bewertePebemEinheit({ versorgungsform: "vollstationaer", bewohnerNachPflegegrad: { pg2: -3 } }, { heute: HEUTE });
    expect(pgNeg.ok).toBe(false);
    expect(pgNeg.sperrt).toBe(false);

    const unmoeglich = bewertePebemEinheit({ versorgungsform: "vollstationaer", fachkraefte: 5, pflegekraefte: 4 }, { heute: HEUTE });
    expect(unmoeglich.ok).toBe(false);
    expect(unmoeglich.sperrt).toBe(false);

    const bkDirekt = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", fachkraefte: 1, pflegekraefte: 2, qualifikationenInZaehlung: ["q-43b"] },
      { qualifikationen: [qualBetreuung, qualPflege], heute: HEUTE },
    );
    expect(bkDirekt.ok).toBe(false);
    expect(bkDirekt.sperrt).toBe(false);
    expect(bkDirekt.fehler.join(" ")).toMatch(/43b SGB XI/);

    const bkNiveau = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", fachkraefte: 1, pflegekraefte: 2 },
      {
        qualifikationen: [qualBetreuung, qualPflege],
        pflegeNiveaus: [{ id: "n1", name: "Falsch", gruppe: "assistenz", qualifikationen: ["q-43b"] }],
        heute: HEUTE,
      },
    );
    expect(bkNiveau.ok).toBe(false);
    expect(bkNiveau.sperrt).toBe(false);
    expect(bkNiveau.fehler.join(" ")).toMatch(/43b SGB XI/);

    // Unbekannte Qualifikations-ID und doppelte Pflegegrad-Keys (pg1 + "1") abweisen
    const unbekanntQ = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", fachkraefte: 1, pflegekraefte: 2, qualifikationenInZaehlung: ["q-gibtsnicht"] },
      { qualifikationen: [qualBetreuung, qualPflege], heute: HEUTE },
    );
    expect(unbekanntQ.ok).toBe(false);
    expect(unbekanntQ.sperrt).toBe(false);
    expect(unbekanntQ.fehler.join(" ")).toMatch(/Unbekannte Qualifikations-ID/);

    const doppeltPg = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", bewohnerNachPflegegrad: { pg1: 2, 1: 3 } },
      { heute: HEUTE },
    );
    expect(doppeltPg.ok).toBe(false);
    expect(doppeltPg.sperrt).toBe(false);
    expect(doppeltPg.fehler.join(" ")).toMatch(/Doppelter Pflegegrad-Schlüssel/);
  });

  it("setzt stufe bei zielErreicht === true auf hinweis und bei false auf achtung", () => {
    const fassungGeprueft = {
      version: "113c-test-ziel",
      gueltigVon: "2026-01-01",
      gueltigBis: null,
      bundesland: "BY",
      quelle: "Testquelle",
      fundstelle: "Testfundstelle",
      quellenUrl: null,
      stand: "2026-12-01",
      pruefstatus: "geprueft",
      geprueftAm: "2026-12-02",
      mappingNiveaus: {},
      anhaltswerte: null,
      fachkraftAnteilZiel: 0.5,
    };
    const erreicht = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", bewohnerNachPflegegrad: { pg1: 1, pg2: 2, pg3: 3, pg4: 2, pg5: 1 }, fachkraefte: 2, pflegekraefte: 4 },
      { fassung: fassungGeprueft, heute: HEUTE },
    );
    expect(erreicht.kennzahlen.zielErreicht).toBe(true);
    expect(erreicht.stufe).toBe("hinweis");
    expect(erreicht.sperrt).toBe(false);

    const verfehlt = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", bewohnerNachPflegegrad: { pg1: 1, pg2: 2, pg3: 3, pg4: 2, pg5: 1 }, fachkraefte: 1, pflegekraefte: 4 },
      { fassung: fassungGeprueft, heute: HEUTE },
    );
    expect(verfehlt.kennzahlen.zielErreicht).toBe(false);
    expect(verfehlt.stufe).toBe("achtung");
    expect(verfehlt.sperrt).toBe(false);
  });

  it("warnt bei fehlenden Pflegegraden, veraltetem stand und vorlaeufig und historisiert alle Metadaten", () => {
    const fassungAlt = {
      version: "113c-alt-2024",
      gueltigVon: "2024-01-01",
      gueltigBis: null,
      bundesland: null,
      quelle: "§ 113c SGB XI",
      fundstelle: "Test",
      quellenUrl: null,
      stand: "2024-01-01",
      pruefstatus: "vorlaeufig",
      geprueftAm: null,
      mappingNiveaus: {},
      anhaltswerte: null,
      fachkraftAnteilZiel: null,
    };
    const erg = bewertePebemEinheit(
      {
        versorgungsform: "vollstationaer",
        bewohnerNachPflegegrad: { pg2: 10, pg3: 5 },
        fachkraefte: 2,
        pflegekraefte: 4,
        betreuung: 1,
      },
      { fassung: fassungAlt, heute: HEUTE },
    );
    expect(erg.ok).toBe(true);
    expect(erg.sperrt).toBe(false);
    expect(erg.zustand).toBe("vorlaeufig");
    expect(erg.stufe).toBe("hinweis");
    expect(erg.pebemVersion).toBe("113c-alt-2024");
    expect(erg.stand).toBe("2024-01-01");
    expect(erg.quelle).toBe("§ 113c SGB XI");
    expect(erg.pruefstatus).toBe("vorlaeufig");
    expect(erg.fehlendeGrade).toEqual(["pg1", "pg4", "pg5"]);
    expect(erg.warnungen.join(" ")).toMatch(/älter als 365 Tage/);
    expect(erg.warnungen.join(" ")).toMatch(/Fehlende Pflegegrad-Angaben/);
    expect(erg.warnungen.join(" ")).toMatch(/vorläufig/);
    expect(erg.kennzahlen).toMatchObject({
      bewohnerGesamt: 15,
      fachkraefte: 2,
      pflegekraefte: 4,
      betreuungGetrennt: 1,
      fachkraftAnteilIst: 0.5,
      fachkraftAnteilZiel: null,
      zielErreicht: null,
      anhaltswerte: null,
    });
  });

  it("schließt Objekt-Bypass (§ 43b), Summen-Widerspruch, Stichtags- & Statusgrenzen fail-closed (B-09)", () => {
    const qualBetreuung = { id: "q-43b", name: "Betreuungskraft § 43b SGB XI", fachkraft: false };
    const qualPflege = { id: "q-pfk", name: "Pflegefachkraft", fachkraft: true };

    // 1. Objekt-Eintrag nur mit { id: "q-43b" } darf § 43b-Sperre nicht umgehen
    const objBypass = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", fachkraefte: 1, pflegekraefte: 2, qualifikationenInZaehlung: [{ id: "q-43b" }] },
      { qualifikationen: [qualBetreuung, qualPflege], heute: HEUTE },
    );
    expect(objBypass.ok).toBe(false);
    expect(objBypass.sperrt).toBe(false);
    expect(objBypass.fehler.join(" ")).toMatch(/43b SGB XI/);

    const objUnbekannt = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", fachkraefte: 1, pflegekraefte: 2, qualifikationenInZaehlung: [{ id: "q-unbekannt" }] },
      { qualifikationen: [qualBetreuung, qualPflege], heute: HEUTE },
    );
    expect(objUnbekannt.ok).toBe(false);
    expect(objUnbekannt.sperrt).toBe(false);
    expect(objUnbekannt.fehler.join(" ")).toMatch(/Unbekannte Qualifikations-ID/);

    // Review P1: unbekannte ID auch mit name/grundlage/merkmal sowie leeres Objekt abweisen
    const objUnbekanntMitName = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", fachkraefte: 1, pflegekraefte: 2, qualifikationenInZaehlung: [{ id: "q-unknown", name: "Pflegehilfe" }] },
      { qualifikationen: [qualBetreuung, qualPflege], heute: HEUTE },
    );
    expect(objUnbekanntMitName.ok).toBe(false);
    expect(objUnbekanntMitName.sperrt).toBe(false);
    expect(objUnbekanntMitName.fehler.join(" ")).toMatch(/Unbekannte Qualifikations-ID/);

    const objLeer = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", fachkraefte: 1, pflegekraefte: 2, qualifikationenInZaehlung: [{}] },
      { qualifikationen: [qualBetreuung, qualPflege], heute: HEUTE },
    );
    expect(objLeer.ok).toBe(false);
    expect(objLeer.sperrt).toBe(false);

    // 2. Inline-Betreuungsobjekt und { id: "q-43b" }-Ref / unbekannte ID in pflegeNiveaus werden abgewiesen
    const inlineNiveau = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", fachkraefte: 1, pflegekraefte: 2 },
      { pflegeNiveaus: [{ id: "n1", name: "Mix", gruppe: "assistenz", qualifikationen: [qualBetreuung] }], heute: HEUTE },
    );
    expect(inlineNiveau.ok).toBe(false);
    expect(inlineNiveau.sperrt).toBe(false);

    const niveauRefBypass = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", fachkraefte: 1, pflegekraefte: 2 },
      {
        qualifikationen: [qualBetreuung, qualPflege],
        pflegeNiveaus: [{ id: "n1", name: "Bypass", gruppe: "assistenz", qualifikationen: [{ id: "q-43b" }] }],
        heute: HEUTE,
      },
    );
    expect(niveauRefBypass.ok).toBe(false);
    expect(niveauRefBypass.sperrt).toBe(false);
    expect(niveauRefBypass.fehler.join(" ")).toMatch(/43b SGB XI/);

    const niveauUnbekanntObj = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", fachkraefte: 1, pflegekraefte: 2 },
      {
        qualifikationen: [qualBetreuung, qualPflege],
        pflegeNiveaus: [{ id: "n1", name: "Unbekannt", gruppe: "assistenz", qualifikationen: [{ id: "q-gibtsnicht", name: "Hilfe" }] }],
        heute: HEUTE,
      },
    );
    expect(niveauUnbekanntObj.ok).toBe(false);
    expect(niveauUnbekanntObj.sperrt).toBe(false);
    expect(niveauUnbekanntObj.fehler.join(" ")).toMatch(/unbekannte Qualifikations-ID/);

    // 3. fachkraefte + assistenten > pflegekraefte sowie assistenten > pflegekraefte (ohne fachkraefte) sind widersprüchlich
    const widerspruch = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", fachkraefte: 2, assistenten: 3, pflegekraefte: 4 },
      { heute: HEUTE },
    );
    expect(widerspruch.ok).toBe(false);
    expect(widerspruch.sperrt).toBe(false);
    expect(widerspruch.fehler.join(" ")).toMatch(/fachkraefte \+ assistenten/);

    const assistWiderspruch = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", assistenten: 5, pflegekraefte: 4 },
      { heute: HEUTE },
    );
    expect(assistWiderspruch.ok).toBe(false);
    expect(assistWiderspruch.sperrt).toBe(false);
    expect(assistWiderspruch.fehler.join(" ")).toMatch(/assistenten darf nicht größer/);

    // 4. Ungültiges heute und ungültiges geprueftAm werden fail-closed abgewiesen
    expect(pruefePebemFassung(PEBEM_STANDARD_VERSIONEN[0], { heute: "2026-02-31" }).ok).toBe(false);
    expect(pruefePebemFassung({ ...PEBEM_STANDARD_VERSIONEN[0], geprueftAm: "kaputt" }, { heute: HEUTE }).ok).toBe(false);

    // 5. Zukunfts-Fassung (gueltigVon > heute) und zurückgezogene/abgelaufene Fassung
    const basisGeprueft = {
      version: "113c-zukunft",
      gueltigVon: "2027-01-01",
      gueltigBis: null,
      bundesland: "BY",
      quelle: "Synthetische Quelle",
      fundstelle: "Test § 113c",
      quellenUrl: "https://example.org/pebem",
      stand: "2026-12-22",
      pruefstatus: "geprueft",
      geprueftAm: "2026-12-22",
      mappingNiveaus: {},
      anhaltswerte: { pg1: 0.1 },
      fachkraftAnteilZiel: 0.5,
    };
    const prZuk = pruefePebemFassung(basisGeprueft, { heute: HEUTE });
    expect(prZuk.ok).toBe(true);
    expect(prZuk.nochNichtGueltig).toBe(true);
    expect(prZuk.wirkung).toBe("hinweis");
    const bewZuk = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", fachkraefte: 1, pflegekraefte: 4 },
      { fassung: basisGeprueft, heute: HEUTE },
    );
    expect(bewZuk.zustand).toBe("vorlaeufig");
    expect(bewZuk.kennzahlen.zielErreicht).toBeNull();
    expect(bewZuk.sperrt).toBe(false);
    // Anhaltswerte werden als Kopie zurückgegeben (keine Mutation der Fassung)
    bewZuk.kennzahlen.anhaltswerte.pg1 = 99;
    expect(basisGeprueft.anhaltswerte.pg1).toBe(0.1);

    const zurueck = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", fachkraefte: 1, pflegekraefte: 4 },
      { fassung: { ...basisGeprueft, gueltigVon: "2026-01-01", pruefstatus: "zurueckgezogen" }, heute: HEUTE },
    );
    expect(zurueck.zustand).toBe("zurueckgezogen");
    expect(zurueck.wirkung).toBe("keine");
    expect(zurueck.kennzahlen.zielErreicht).toBeNull();
    expect(zurueck.sperrt).toBe(false);

    const abgelaufen = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", fachkraefte: 1, pflegekraefte: 4 },
      { fassung: { ...basisGeprueft, gueltigVon: "2025-01-01", gueltigBis: "2025-12-31" }, heute: HEUTE },
    );
    expect(abgelaufen.zustand).toBe("abgelaufen");
    expect(abgelaufen.wirkung).toBe("hinweis");
    expect(abgelaufen.kennzahlen.zielErreicht).toBeNull();
    expect(abgelaufen.sperrt).toBe(false);
  });
});

describe("W7 Bugfix server/lib/modul-qualscore.mjs:34 (pflegeNiveaus.gruppe)", () => {
  const TAG = "2026-12-22";
  const basis = (pflegeNiveaus) => ({
    id: "m-pf",
    pakete: ["pflege"],
    einstellungen: { branchenmodule: { pflegequal: { an: true } } },
    pflegeNiveaus,
  });
  const qualOk = (_m, p, q) => (p.qualifikationen || []).includes(q);

  it("erkennt kanonisches Schema n.gruppe === 'fachkraft' und schließt andere Gruppen aus", () => {
    const m = basis([
      { id: "n-fk", name: "Fachkraft", gruppe: "fachkraft", versorgung: "vollstationaer", qualifikationen: ["q-fk"] },
      { id: "n-as", name: "Assistenz", gruppe: "assistenz", qualifikationen: ["q-as"] },
      { id: "n-bk", name: "Betreuung", gruppe: "betreuung", istFachkraft: true, niveau: "fachkraft", qualifikationen: ["q-bk"] },
    ]);
    expect(modulQualScore(m, { id: "p1", qualifikationen: ["q-fk"] }, TAG, { id: "F" }, { qualGueltig: qualOk, heute: TAG }).punkte).toBe(18);
    expect(modulQualScore(m, { id: "p2", qualifikationen: ["q-as"] }, TAG, { id: "F" }, { qualGueltig: qualOk, heute: TAG }).punkte).toBe(0);
    // Wenn n.gruppe gesetzt ist (auch null), überstimmt es veraltete Felder (fail-closed für Betreuung!)
    expect(modulQualScore(m, { id: "p3", qualifikationen: ["q-bk"] }, TAG, { id: "F" }, { qualGueltig: qualOk, heute: TAG }).punkte).toBe(0);
    const mNullGruppe = basis([{ id: "n-null", name: "Null", gruppe: null, istFachkraft: true, qualifikationen: ["q-null"] }]);
    expect(modulQualScore(mNullGruppe, { id: "p4", qualifikationen: ["q-null"] }, TAG, { id: "F" }, { qualGueltig: qualOk, heute: TAG }).punkte).toBe(0);
  });

  it("bleibt abwärtskompatibel für Altbestand ohne n.gruppe", () => {
    const mNiveau = basis([{ id: "n1", niveau: "fachkraft", qualifikationen: ["q1"] }]);
    const mStufe = basis([{ id: "n2", stufe: "fachkraft", qualId: "q2" }]);
    const mFlag = basis([{ id: "n3", istFachkraft: true, qualifikationen: ["q3"] }]);
    expect(modulQualScore(mNiveau, { id: "p1", qualifikationen: ["q1"] }, TAG, { id: "F" }, { qualGueltig: qualOk, heute: TAG }).punkte).toBe(18);
    expect(modulQualScore(mStufe, { id: "p2", qualifikationen: ["q2"] }, TAG, { id: "F" }, { qualGueltig: qualOk, heute: TAG }).punkte).toBe(18);
    expect(modulQualScore(mFlag, { id: "p3", qualifikationen: ["q3"] }, TAG, { id: "F" }, { qualGueltig: qualOk, heute: TAG }).punkte).toBe(18);
  });
});
