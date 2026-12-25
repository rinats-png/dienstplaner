/* ==========================================================================
   P30-W10 — Branchenfachmodule-Härtung (09.04 / 10.02 / 10.03 / 11.03 / 16.02 / 16.03)

   Prüft:
     - Keine erfundenen Rechtswerte (PeBeM anhaltswerte/ziel = null,
       Bereitschaftsfaktor leer/ungültig = null/ungeklärt, Anlagen ohne
       Grundlage = „Grundlage nicht hinterlegt“, Pflegequal Vorgabe 0)
     - Randfälle undefined / null / NaN / Infinity / fehlende Options / Null-Einträge
     - Strenge Datumsprüfung (echterTag / tagGueltig, z. B. 2026-02-30, 2026-99-99)
     - 0 Cross-Branch-Leaks & Schutz gegen fremden Bestands-Index
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  pruefePflegeNiveaus,
  pflegeVerteilung,
  pflegequalIndex,
  pflegequalBefunde,
} from "../server/lib/modul-pflegequal.mjs";
import {
  PEBEM_STANDARD_VERSIONEN,
  pruefePebemFassung,
  bewertePebemEinheit,
} from "../server/lib/modul-pebem.mjs";
import {
  s34aBranche,
  s34aNachweise,
  s34aFehlt,
  s34aArten,
  s34aEinrichten,
} from "../server/lib/s34a.mjs";
import { s34aSchichtfolge, s34aBestand } from "../server/lib/s34a-bestand.mjs";
import { s34aStempeln, s34aZusammen } from "../server/lib/s34a-rechte.mjs";
import {
  pruefeFunktionsPlan,
  funktionsPlanUnstimmigkeiten,
  funktionsdienstIndex,
  funktionsBereitschaftBefunde,
  funktionsBefunde,
} from "../server/lib/modul-funktionsdienst.mjs";
import {
  addKalenderMonate,
  fensterMinuten,
  inanspruchnahmeLaenge,
  inanspruchnahmeMinuten,
  pruefeBereitschaftStufe,
  pruefeBereitschaftEintrag,
  bereitschaftAnrechnung,
  bereitschaftIndex,
  bereitschaftWochenBefunde,
  bereitschaftTagesMinuten,
  bereitschaftMonatsMinuten,
  bereitschaftKontoTage,
  bereitschaftRuheBefunde,
  gebundeneStufen,
  bereitschaftZusammen,
} from "../server/lib/modul-bereitschaftsdienst.mjs";
import {
  pruefeRotationEintrag,
  rotationUnbestaetigt,
  einheitAm,
  einsatzEinheitRotation,
  einsatzSegmente,
  rotationUeberschneidungen,
  rotationBefunde,
  rotationZiele,
} from "../server/lib/modul-rotation.mjs";
import {
  alleinarbeitHinweis,
  sollSetzen,
  postenBefunde,
} from "../server/lib/modul-posten.mjs";
import { objektberichtDaten, objektberichtCsv } from "../server/lib/modul-objektbericht.mjs";
import { OB, objektberichtErzeugen } from "../server/lib/modul-objektberichtweg.mjs";
import {
  anlageLaeuft,
  anlagenBedarf,
  anlagenBefunde,
  anlagenPruefBefunde,
} from "../server/lib/modul-anlagen.mjs";
import { pruefeRegel } from "../server/lib/regelbaukasten.mjs";

const HEUTE = "2026-12-25";

const aktivBetrieb = (pakete, moduleIds, extra = {}) => ({
  pakete,
  einstellungen: {
    branchenmodule: Object.fromEntries(
      moduleIds.map((id) => [
        id,
        {
          an: true,
          mitbestimmung: { grundlage: "BV-Test", bestaetigtAm: "2026-12-01T10:00:00.000Z", bestaetigtVon: "l1" },
          ...(extra.parameter && extra.parameter[id] ? { parameter: extra.parameter[id] } : {}),
        },
      ]),
    ),
  },
  ...extra.daten,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-25T12:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("09.04 Pflegequalifikation (§ 43b) & PeBeM (§ 113c)", () => {
  it("erhält null-Werte ohne erfundene Rechtswerte und trennt § 113c strikt", () => {
    const std = PEBEM_STANDARD_VERSIONEN[0];
    expect(std.anhaltswerte).toBeNull();
    expect(std.fachkraftAnteilZiel).toBeNull();
    expect(std.pruefstatus).toBe("vorlaeufig");
    const nanForm = bewertePebemEinheit({ versorgungsform: Number.NaN }, { heute: HEUTE });
    expect(nanForm.zustand).toBe("nicht_anwendbar");
    expect(nanForm.versorgungsform).toBeNull();
    expect(nanForm.sperrt).toBe(false);
    expect(pruefePebemFassung(std, { heute: "2026-02-30" }).ok).toBe(false);
    expect(pruefePebemFassung(std, { heute: "" }).ok).toBe(false);
  });

  it("ignoriert Qualifikationen ohne ID in qMap und bleibt fail-closed", () => {
    const erg = bewertePebemEinheit(
      { versorgungsform: "vollstationaer", fachkraefte: 1, pflegekraefte: 2, qualifikationenInZaehlung: ["q-fk"] },
      { qualifikationen: [{ name: "OhneID" }, { id: "q-fk", name: "Pflegefachkraft", fachkraft: true }], heute: HEUTE },
    );
    expect(erg.ok).toBe(true);
    expect(erg.kennzahlen.anhaltswerte).toBeNull();
    expect(erg.kennzahlen.fachkraftAnteilZiel).toBeNull();
    expect(erg.sperrt).toBe(false);
  });

  it("härtet pflegequal gegen null/undefined, fehlende Options und fremden Index", () => {
    expect(pruefePflegeNiveaus([{ id: "n1", name: "N1", gruppe: "sonstige", qualifikationen: ["q1"] }], null)).toContain("nicht bekannt");
    expect(() => pflegeVerteilung({}, [])).toThrow(/Qualifikationsprüfung fehlt/);
    expect(pflegequalBefunde(null, null, HEUTE, null, [])).toEqual([]);
    expect(pflegequalBefunde({}, { id: "F" }, HEUTE, "p1", [])).toEqual([]);

    const mPflege = aktivBetrieb(["pflege"], ["pflegequal"], {
      parameter: { pflegequal: { mindestFachkraefte: 1, mindestPflegekraefte: 0 } },
      daten: {
        qualifikationen: [{ id: "q-fk", name: "PFK", fachkraft: true }],
        pflegeNiveaus: [{ id: "n1", name: "FK", gruppe: "fachkraft", qualifikationen: ["q-fk"] }],
      },
    });
    const mOhneNiveaus = aktivBetrieb(["pflege"], ["pflegequal"], {
      parameter: { pflegequal: { mindestFachkraefte: 1, mindestPflegekraefte: 0 } },
      daten: { qualifikationen: [], pflegeNiveaus: [] },
    });
    const fremdIndex = pflegequalIndex(mPflege);
    const befund = pflegequalBefunde(mOhneNiveaus, { id: "F", name: "Früh" }, HEUTE, { id: "p1", qualifikationen: [] }, [], {
      auswerten: pruefeRegel,
      qualGueltig: () => false,
      heute: HEUTE,
      index: fremdIndex,
    });
    expect(befund).toHaveLength(1);
    expect(befund[0].offen).toBe(true);

    const mSicherheit = aktivBetrieb(["sicherheit"], ["posten"]);
    expect(pflegequalBefunde(mSicherheit, { id: "F" }, HEUTE, { id: "p1" }, [], {
      auswerten: pruefeRegel,
      qualGueltig: () => false,
      heute: HEUTE,
    })).toEqual([]);
  });

  it("liefert bei fehlendem Niveaunamen keinen „undefined“-Text in pflegeVerteilung", () => {
    const m = {
      qualifikationen: [{ id: "q43b", name: "Betreuungskraft § 43b SGB XI", fachkraft: false }],
      pflegeNiveaus: [{ id: "n-alt", gruppe: "assistenz", qualifikationen: ["q43b"] }],
    };
    const v = pflegeVerteilung(m, [{ id: "p1", qualifikationen: ["q43b"] }], { qualGueltig: () => true, heute: HEUTE });
    expect(v.pflegekraefte).toBe(0);
    expect(v.hinweise[0].text).toContain("n-alt");
    expect(v.hinweise[0].text).not.toContain("undefined");
  });
});

describe("10.02 § 34a GewO (s34a, s34a-bestand, s34a-rechte)", () => {
  it("behandelt undefined/null/NaN und nicht-textuelle Fundstellen fail-closed", () => {
    expect(s34aBranche(undefined)).toBe(false);
    expect(s34aBranche(null)).toBe(false);
    expect(s34aBranche(Number.NaN)).toBe(false);
    expect(s34aBranche("pflege")).toBe(false);
    expect(s34aBranche("sicherheit")).toBe(true);

    const m = s34aEinrichten({ branche: "sicherheit", einstellungen: {}, qualifikationen: [] }, { seit: HEUTE });
    expect(s34aNachweise(m, null, () => true).zuverlaessigkeit).toBe(false);
    expect(s34aNachweise(m, { id: "p1" }, null).zuverlaessigkeit).toBe(false);
    const gl = m.qualifikationen.find((q) => q.s34a === "gleichUnterrichtung");
    const pObjektDatei = { id: "p1", qualifikationen: [gl.id], qualNachweise: [{ qualId: gl.id, datei: { trick: true }, vorhanden: false }] };
    expect(s34aNachweise(m, pObjektDatei, () => true).gleichUnterrichtung).toBe(false);
    const pZahlDatei = { id: "p1", qualifikationen: [gl.id], qualNachweise: [{ qualId: gl.id, datei: 12345, vorhanden: false }] };
    expect(s34aNachweise(m, pZahlDatei, () => true).gleichUnterrichtung).toBe(false);

    expect(s34aArten(null).qualifikationen.length).toBeGreaterThan(0);
    expect(s34aEinrichten(null, { seit: HEUTE }).einstellungen.s34a.aktiv).toBe(true);
  });

  it("validiert Datum, Null-Einträge und Cross-Branch in s34a-bestand & s34a-rechte", () => {
    expect(s34aBestand(null, HEUTE)).toEqual({ bis: null, personen: [], einteilungen: 0, offeneDienstarten: [] });
    expect(s34aBestand({}, "2026-02-30")).toEqual({ bis: null, personen: [], einteilungen: 0, offeneDienstarten: [] });
    expect(s34aBestand({}, Number.NaN)).toEqual({ bis: null, personen: [], einteilungen: 0, offeneDienstarten: [] });
    const mMitNulls = {
      branche: "sicherheit",
      einstellungen: { s34a: { aktiv: true, seit: HEUTE } },
      dienstarten: [null, { id: "F", name: "Früh" }],
      einheiten: [null, { id: "e1", name: "E1" }],
      personen: [null, { id: "p1", vorname: "A", nachname: "B", eintritt: "2026-01-01", status: "aktiv" }],
      abweichungen: { "p1|2027-06-01": "F", ohnetrennzeichen: "F", "p1|2026-02-30": "F" },
    };
    const b = s34aBestand(mMitNulls, HEUTE, { tage: Number.NaN });
    expect(b.einteilungen).toBe(1);
    expect(s34aSchichtfolge(null, mMitNulls, "2026-02-30").konflikte).toEqual([]);
    expect(s34aStempeln(null, null, null)).toBeNull();
    expect(s34aZusammen(null, { einstellungen: {}, qualifikationen: [] }, null).grund).toBeUndefined();

    const pflege = { branche: "pflege", einstellungen: {}, qualifikationen: [] };
    expect(s34aFehlt(pflege, { id: "p1" }, { id: "F", s34a: "sachkunde" }, () => false)).toBeNull();
  });
});

describe("10.03 Funktionsdienste (modul-funktionsdienst)", () => {
  it("weist ungültige Daten ab, schützt Cross-Branch und fängt fehlende Options/null-Bereitschaft ab", () => {
    expect(pruefeFunktionsPlan({ "p1|2026-02-30": "fb1" })).toContain("JJJJ-MM-TT");
    expect(funktionsPlanUnstimmigkeiten({ personen: [], funktionsPlan: { "p1|2026-02-30": "fb1" } }, "2026-02-30", "fb1"))
      .toEqual({ unbekannt: 0, nichtImDienst: 0, abwesend: 0 });
    expect(funktionsBefunde({}, { id: "F" }, HEUTE, { id: "p1" }, [])).toEqual([]);
    expect(funktionsBereitschaftBefunde({}, { id: "F" }, HEUTE, { id: "p1" })).toEqual([]);

    const mNurFunktion = aktivBetrieb(["klinik"], ["funktionsdienst"], {
      daten: {
        funktionsbereiche: [{ id: "fb1", name: "OP", soll: { F: 1 } }],
        funktionsPlan: { [`p1|${HEUTE}`]: "fb1" },
        bereitschaft: { [`p1|${HEUTE}`]: { stufe: "b1", beginn: "06:00", ende: "14:00" } },
      },
    });
    expect(funktionsBereitschaftBefunde(mNurFunktion, { id: "F", start: "06:00", ende: "14:00" }, HEUTE, { id: "p1" })).toEqual([]);

    const mBeide = aktivBetrieb(["klinik"], ["funktionsdienst", "bereitschaftsdienst"], {
      daten: {
        funktionsbereiche: [{ id: "fb1", name: "OP", soll: { F: 1 } }],
        funktionsPlan: { [`p1|${HEUTE}`]: "fb1" },
        bereitschaft: { [`p1|${HEUTE}`]: { stufe: "b1", beginn: "06:00", ende: "14:00" } },
        bereitschaftStufen: [{ id: "b1", name: "Stufe 1", art: "bereitschaft", faktor: null }],
      },
    });
    const idx = funktionsdienstIndex(mBeide);
    const ohneBereit = { ...mBeide, bereitschaft: null };
    expect(funktionsBefunde(ohneBereit, { id: "F", start: "06:00", ende: "14:00" }, HEUTE, { id: "p1" }, [{ id: "p1" }], {
      auswerten: pruefeRegel,
      qualGueltig: () => true,
      heute: HEUTE,
      index: idx,
    })).toEqual([]);

    const mPflege = aktivBetrieb(["pflege"], ["pflegequal"]);
    expect(funktionsBefunde(mPflege, { id: "F" }, HEUTE, { id: "p1" }, [], {
      auswerten: pruefeRegel,
      qualGueltig: () => true,
      heute: HEUTE,
    })).toEqual([]);
  });
});

describe("11.03 Bereitschaft & Rufbereitschaft (modul-bereitschaftsdienst)", () => {
  it("erhält faktor: null/NaN/Infinity/außerhalb [0,1] als ungeklärt ohne erfundene Faktoren", () => {
    const e = { beginn: "20:00", ende: "06:00", inanspruchnahmen: [{ von: "22:00", bis: "23:30" }] };
    for (const faktor of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, -0.2, 1.5]) {
      const r = bereitschaftAnrechnung(e, { art: "bereitschaft", faktor });
      expect(r.dauerMinuten).toBe(600);
      expect(r.arbeitszeitMinuten).toBe(600);
      expect(r.verguetungsMinuten).toBeNull();
      expect(r.status).toBe("ungeklaert");
    }
    const ruf = bereitschaftAnrechnung(e, { art: "rufbereitschaft", faktor: null });
    expect(ruf.arbeitszeitMinuten).toBe(90);
    expect(ruf.verguetungsMinuten).toBeNull();
    expect(ruf.status).toBe("ungeklaert");

    expect(bereitschaftZusammen(
      { bereitschaftStufen: [{ id: "s1", name: "S1", art: "bereitschaft", faktor: Number.NaN }] },
      { bereitschaftStufen: [{ id: "s1", name: "S1", art: "bereitschaft", faktor: null }] },
      { heute: HEUTE },
    ).grund).toContain("Zahl von 0 bis 1");
  });

  it("härtet Hilfsfunktionen und Datums-/Cross-Tenant-Grenzen gegen NaN und ungültige Daten", () => {
    expect(addKalenderMonate("2026-02-30", 6)).toBeNull();
    expect(addKalenderMonate("2026-01-15", Number.NaN)).toBeNull();
    expect(fensterMinuten(undefined, "08:00")).toBe(0);
    expect(fensterMinuten("bad", "08:00")).toBe(0);
    expect(inanspruchnahmeLaenge(null)).toBe(0);
    expect(inanspruchnahmeMinuten(null)).toBe(0);
    expect(inanspruchnahmeMinuten({ beginn: "20:00", inanspruchnahmen: [null, { von: "21:00", bis: "22:00" }] })).toBe(60);
    expect(bereitschaftAnrechnung(null, null)).toEqual({ dauerMinuten: 0, arbeitszeitMinuten: 0, verguetungsMinuten: null, status: "ungeklaert" });
    expect(pruefeBereitschaftStufe({ id: "s1", name: "S1", art: "bereitschaft", faktor: null }, null)).toBeNull();
    expect(pruefeBereitschaftEintrag({ stufe: "s1", beginn: "08:00", ende: "16:00" }, null)).toContain("unbekannt");
    expect(bereitschaftTagesMinuten("2026-02-30", { beginn: "08:00", ende: "16:00" }, { art: "bereitschaft" }, "arbeitszeit").size).toBe(0);

    const mKlinik = aktivBetrieb(["klinik"], ["bereitschaftsdienst"], {
      parameter: { bereitschaftsdienst: { ruhezeitNachEinsatzStunden: 11 } },
      daten: {
        bereitschaftStufen: [{ id: "s1", name: "B1", art: "bereitschaft", faktor: null }],
        bereitschaft: { [`p1|${HEUTE}`]: { stufe: "s1", beginn: "20:00", ende: "06:00", inanspruchnahmen: [{ von: "01:00", bis: "02:00" }] } },
      },
    });
    expect(bereitschaftMonatsMinuten(mKlinik, "p1", "2026-13")).toEqual({ minuten: 0, ungeklaert: 0, dienste: 0 });
    expect(bereitschaftKontoTage(mKlinik, "p1", "2026-02-30", HEUTE, { modus: "faktor" }).tage).toEqual({});
    expect(bereitschaftKontoTage(mKlinik, "p1", HEUTE, HEUTE, { modus: "faktor" }).ungeklaert).toBe(1);
    expect(bereitschaftWochenBefunde(mKlinik, { von: "2026-02-30", bis: HEUTE })).toEqual([]);
    expect(bereitschaftRuheBefunde(mKlinik, { personId: "p1", von: "2026-02-30", bis: HEUTE, dienstStart: () => "07:00" })).toEqual([]);
    expect(bereitschaftRuheBefunde(mKlinik)).toEqual([]);
    expect(gebundeneStufen(mKlinik, "2026-99-99").size).toBe(0);

    const mFremd = aktivBetrieb(["klinik"], ["bereitschaftsdienst"], {
      daten: { bereitschaftStufen: [], bereitschaft: {} },
    });
    const fremdIdx = bereitschaftIndex(mKlinik);
    expect(bereitschaftMonatsMinuten(mFremd, "p1", "2026-12", { index: fremdIdx })).toEqual({ minuten: 0, ungeklaert: 0, dienste: 0 });

    const mIndustrie = aktivBetrieb(["industrie"], ["anlagen"]);
    expect(bereitschaftMonatsMinuten(mIndustrie, "p1", "2026-12")).toEqual({ minuten: 0, ungeklaert: 0, dienste: 0 });
    expect(bereitschaftWochenBefunde(mIndustrie)).toEqual([]);
  });
});

describe("16.02 Rotationen (modul-rotation)", () => {
  it("härtet Datumsprüfungen, unvollständige Einsätze und Cross-Branch-Schutz", () => {
    expect(pruefeRotationEintrag({ id: "r1", personId: "p1", art: "ziel", einheitId: "e1", von: HEUTE }, { einheiten: null })).toContain("Einheit unbekannt");
    const w = {
      "r1|2026-12-20": { id: "r1", personId: "p1", art: "zugehoerigkeit", einheitId: "e1", von: "2026-12-20" },
      "r2|2026-01-01": { id: "r2", personId: "p1", art: "einsatz", einheitId: "e2", von: "2026-01-01" },
      "r3|2026-01-01": { id: "r3", personId: "p1", art: "einsatz", einheitId: "e1", von: "2026-01-01", bis: "2026-12-31" },
      "z1|2026-01-01": { id: "z1", personId: "p1", art: "ziel", einheitId: "e1", von: "2026-01-01" },
    };
    expect(rotationUnbestaetigt(w, "2026-99-99")).toEqual([]);
    expect(rotationUnbestaetigt(w, "2026-02-30")).toEqual([]);
    expect(einheitAm(w, "p1", "2026-99-99")).toBeNull();
    expect(rotationUeberschneidungen(w)).toEqual([]);
    expect(rotationZiele(w, "p1", "2026-99-99")).toEqual([]);

    const mKlinik = aktivBetrieb(["klinik"], ["rotation"], { daten: { rotationen: w } });
    expect(einsatzSegmente(mKlinik).get("p1")).toHaveLength(1);
    expect(rotationBefunde(mKlinik, { tag: "2026-02-30" })).toEqual([]);

    const mSicherheit = aktivBetrieb(["sicherheit"], ["posten"], { daten: { rotationen: w } });
    expect(einsatzEinheitRotation(mSicherheit, "p1", HEUTE)).toBeNull();
    expect(einsatzSegmente(mSicherheit).size).toBe(0);
    expect(rotationBefunde(mSicherheit)).toEqual([]);
  });
});

describe("16.03 Objektposten, Objektbericht & Anlagen", () => {
  it("härtet postenBefunde, alleinarbeitHinweis und sollSetzen", () => {
    expect(alleinarbeitHinweis({ alleinarbeit: true }, Number.NaN)).toBeNull();
    expect(alleinarbeitHinweis({ alleinarbeit: true }, undefined)).toBeNull();
    expect(sollSetzen({ F: 2 }, "F", Number.NaN)).toEqual({});
    expect(postenBefunde(null, null, HEUTE, null, [])).toEqual([]);

    const mSicherheit = aktivBetrieb(["sicherheit"], ["posten"], {
      daten: {
        dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
        objekte: [{ id: "o1", name: "Tor 1", posten: [{ id: "po1", name: "Pforte", soll: { F: 2 } }] }],
        postenPlan: { [`p1|${HEUTE}`]: "po1" },
      },
    });
    const b = postenBefunde(mSicherheit, "F", HEUTE, { id: "p1" }, [{ id: "p1" }], {
      auswerten: pruefeRegel,
      qualGueltig: () => true,
      heute: HEUTE,
    });
    expect(b).toHaveLength(1);
    expect(b[0].text).toContain("1 von 2");

    const mPflege = aktivBetrieb(["pflege"], ["pflegequal"], {
      daten: {
        dienstarten: mSicherheit.dienstarten,
        objekte: mSicherheit.objekte,
        postenPlan: mSicherheit.postenPlan,
      },
    });
    expect(postenBefunde(mPflege, "F", HEUTE, { id: "p1" }, [{ id: "p1" }], {
      auswerten: pruefeRegel,
      qualGueltig: () => true,
      heute: HEUTE,
    })).toEqual([]);
  });

  it("härtet objektberichtDaten & objektberichtErzeugen fail-closed und ohne Personenbezug", () => {
    expect(objektberichtDaten(null, { objektId: "o1", von: HEUTE, bis: HEUTE, zugriff: "voll", dienstzeit: () => null }).code).toBe("objekt");
    expect(objektberichtErzeugen({ rolle: "leitung", roh: {}, sicht: {}, abfrage: null }).code).toBe(OB.ANGABE);

    const m = aktivBetrieb(["sicherheit"], ["posten", "objektbericht"], {
      daten: {
        dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
        objekte: [{ id: "o1", name: "Objekt=1", posten: [{ id: "po1", name: "Pforte", soll: { F: 2 } }] }],
        postenPlan: { [`person-geheim-42|${HEUTE}`]: "po1" },
        wachbuch: {},
      },
    });
    const d = objektberichtDaten(m, {
      objektId: "o1",
      von: HEUTE,
      bis: HEUTE,
      zugriff: "voll",
      dienstzeit: () => Number.NaN,
    });
    expect(d.tage[0].zeilen[0].status).toBe("ungeklärt");
    expect(d.tage[0].zeilen[0].ist).toBeNull();
    const csv = objektberichtCsv(d);
    expect(csv).toContain("ungeklärt");
    expect(csv).not.toContain("person-geheim-42");

    expect(objektberichtDaten(m, { objektId: "o1", von: "2026-02-30", bis: HEUTE, zugriff: "voll", dienstzeit: () => [] }).code).toBe("zeitraum");

    const mPflege = aktivBetrieb(["pflege"], ["pflegequal"]);
    expect(objektberichtErzeugen({
      rolle: "leitung",
      roh: mPflege,
      sicht: mPflege,
      abfrage: { objekt: "o1", von: HEUTE, bis: HEUTE, format: "json" },
    }).code).toBe(OB.MODUL);
  });

  it("härtet anlagenBedarf/anlagenBefunde gegen Prototyp-Schlüssel, ungültiges Datum und fehlende Grundlage", () => {
    expect(anlageLaeuft({ laufzeit: { wochentage: [true, true, true, true, true, true, true] } }, "2026-02-30"))
      .toEqual({ laeuft: null, offen: true });

    const m = aktivBetrieb(["industrie"], ["anlagen"], {
      daten: {
        betriebsmittel: [{
          id: "a1",
          art: "anlage",
          name: "Presse 1",
          mindestBesetzung: { F: 2 },
          laufzeit: { wochentage: [true, true, true, true, true, true, true] },
        }],
      },
    });
    expect(anlagenBedarf(m, HEUTE, "toString").summe).toBe(0);
    expect(anlagenBedarf(m, "2026-02-30", "F").offen).toBe(true);
    expect(() => anlagenBefunde(m, HEUTE, "F", [])).toThrow(/Auswertung/);
    const b = anlagenBefunde(m, HEUTE, "F", [], { auswerten: pruefeRegel });
    expect(b).toHaveLength(1);
    expect(b[0].quelle).toContain("Grundlage nicht hinterlegt");
    expect(anlagenPruefBefunde(m, HEUTE, "F", "Früh", [], { auswerten: pruefeRegel })).toHaveLength(1);

    const mSicherheit = aktivBetrieb(["sicherheit"], ["posten"], { daten: { betriebsmittel: m.betriebsmittel } });
    expect(anlagenBefunde(mSicherheit, HEUTE, "F", [], { auswerten: pruefeRegel })).toEqual([]);
  });
});
