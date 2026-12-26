/* ==========================================================================
   P29-W02 — PB-35 & 10.02 Härtung: Tarifvorlagen, REGELN_BRANCHEN &
             Branchenregelwerke für alle 8 aktiven Z5-Branchenpakete

   Grundsatz:
     - Ungeprüfte rechtliche/tarifliche Werte bleiben strikt `wert: null`
       (mit `grundgeruest: true` / Provenienz) — keine geschätzten Zahlen.
     - Alle 8 aktiven Z5-Pakete werden konsistent abgedeckt.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  AKTIVE_BRANCHEN_Z5,
  REGELN_BRANCHEN,
  branchenregel,
  pruefeBranchenkatalog,
  stufeFuerBranchenregel,
} from "../server/lib/branchenkatalog.mjs";
import { BRANCHENMODULE, modulVon } from "../server/lib/branchenmodule.mjs";
import { PAKET_FREIGABEN, paketZustand } from "../server/lib/paketstand.mjs";
import {
  AKTIVE_BRANCHEN_Z5 as TARIF_AKTIVE_Z5,
  BRANCHEN_TARIFVORLAGEN_STATUS,
  TARIFVORLAGEN_GERUESTE,
  TARIFVORLAGEN_REGIONAL_ENTWUERFE,
  istGrundgeruest,
  pruefeTarifvorlage,
  tarifMandantEntwurfAnlegen,
  tarifMandantZustandFehler,
  tarifMandantZustandNeu,
  tarifvorlageZuschlagsregeln,
  tarifvorlagenFiltern,
} from "../server/lib/tarifvorlagen.mjs";
import {
  BRANCHENREGELWERK_SCHEMA,
  BRANCHENREGELWERK_SCHEMA_VERSION,
  QUELLE_BETRIEBLICH,
  QUELLE_GESETZ,
  berechneRegelwerkPruefsumme,
  erkenneRegelwerkKonflikte,
  exportiereBranchenregelwerk,
  importiereBranchenregelwerk,
  validiereBranchenregelwerk,
  vorlageKlonen,
} from "../server/lib/branchenregelwerke.mjs";

const HEUTE = "2026-12-25";
const Z5_ERWARTET = [
  "industrie",
  "klinik",
  "pflege",
  "sicherheit",
  "ambulante_pflege",
  "logistik",
  "werk_objektschutz",
  "komplexe_wechselschicht",
];

function vollGepruefteBasis(extra = {}) {
  return {
    id: "syn-p29-w02",
    familie: "bdsw",
    name: "Synthetische Vorlage",
    branchen: ["sicherheit"],
    geltung: {
      bundesland: "BW",
      tarifgebiet: "Testgebiet",
      traeger: null,
      anlage: null,
      regionalverband: null,
    },
    version: "2026-1",
    gueltigVon: "2026-01-01",
    gueltigBis: "2027-12-31",
    stand: "2026-12-25",
    quelle: "Synthetische Quelle",
    fundstelle: "Testvertrag § 1",
    quellenUrl: "https://example.org/test.pdf",
    pruefstatus: "geprueft",
    geprueftAm: "2026-12-25",
    grundgeruest: false,
    einstellungenVorlage: {
      wochenstunden: 40,
      urlaubsanspruch: 24,
      ruhezeit: 11,
      maxTagesstunden: 10,
      ausgleichWochen: 24,
      nachtVon: "22:00",
      nachtBis: "06:00",
      nachtschichtAbStunden: null,
      zusatzurlaub: null,
    },
    pausenVorlage: { ab6h: 30, ab9h: 45 },
    zuschlagssaetze: [
      {
        id: "nacht",
        name: "Nacht",
        art: "nacht",
        berechnungsart: "prozent",
        wert: 20,
        aktiv: true,
        zeitraumVon: "22:00",
        zeitraumBis: "06:00",
        quelle: "Synthetische Quelle",
        fundstelle: "Testvertrag § 2",
        quellenUrl: "https://example.org/test.pdf",
        gueltigAb: "2026-01-01",
        gueltigBis: "2027-12-31",
        geprueftAm: "2026-12-25",
        pruefstatus: "geprueft",
      },
    ],
    bereitschaftsVorlage: [],
    hinweise: [],
    offeneFreigaben: [],
    ...extra,
  };
}

describe("P29-W02: REGELN_BRANCHEN Abdeckung & Unveränderlichkeit (alle 8 Z5-Pakete)", () => {
  it("deckt alle 8 aktiven Z5-Pakete sowohl in PAKET_FREIGABEN als auch in scope.branche der 25 Regeln ab", () => {
    expect([...AKTIVE_BRANCHEN_Z5].sort()).toEqual([...Z5_ERWARTET].sort());
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual([...Z5_ERWARTET].sort());
    expect(REGELN_BRANCHEN).toHaveLength(25);

    for (const paketId of AKTIVE_BRANCHEN_Z5) {
      expect(paketZustand(paketId), paketId).toBe(5);
      const passendeRegeln = REGELN_BRANCHEN.filter(
        (r) => Array.isArray(r.scope?.branche) && r.scope.branche.includes(paketId),
      );
      expect(passendeRegeln.length, `Paket ${paketId} ohne Katalogregel`).toBeGreaterThan(0);
    }

    expect(pruefeBranchenkatalog(REGELN_BRANCHEN, { pruefePaketAbdeckung: true })).toEqual([]);
    for (const r of REGELN_BRANCHEN) {
      const mod = modulVon(r.modul, BRANCHENMODULE);
      expect(mod, r.id).toBeTruthy();
      for (const mp of mod.pakete) {
        expect(r.scope.branche, `${r.id} fehlt Paket ${mp}`).toContain(mp);
      }
      expect(r.pruefstatus, r.id).toBe("provisional");
      expect(r.hoechsteStufe, r.id).toBe("hinweis");
      expect(stufeFuerBranchenregel(r, "recht"), r.id).toBe("hinweis");
    }
  });

  it("friert branchenregel() und REGELN_BRANCHEN tief ein und erkennt doppelte IDs sowie fehlerhafte scopes", () => {
    const erstellt = branchenregel({
      id: "TEST-FREEZE-01",
      modul: "posten",
      typ: "grenzregel",
      bezeichnung: "Freeze-Test",
      ebene: "betrieb",
      scope: { branche: ["sicherheit"] },
      parameter: { nested: { wert: 1 } },
      pruefhinweis: "Nur Test.",
    });
    expect(Object.isFrozen(erstellt)).toBe(true);
    expect(Object.isFrozen(erstellt.scope)).toBe(true);
    expect(Object.isFrozen(erstellt.scope.branche)).toBe(true);
    expect(Object.isFrozen(erstellt.parameter)).toBe(true);
    expect(Object.isFrozen(erstellt.parameter.nested)).toBe(true);

    for (const r of REGELN_BRANCHEN) {
      expect(Object.isFrozen(r), r.id).toBe(true);
      expect(Object.isFrozen(r.scope), r.id).toBe(true);
      expect(Object.isFrozen(r.scope.branche), r.id).toBe(true);
    }

    const r1 = branchenregel({
      id: "DUP-01",
      modul: "posten",
      typ: "grenzregel",
      bezeichnung: "Eins",
      ebene: "betrieb",
      scope: { branche: ["sicherheit"] },
      parameter: { groesse: "a", hoechstens: 1 },
      pruefhinweis: "Test 1",
    });
    const r2 = branchenregel({
      id: "DUP-01",
      modul: "posten",
      typ: "grenzregel",
      bezeichnung: "Zwei",
      ebene: "betrieb",
      scope: { branche: ["sicherheit"] },
      parameter: { groesse: "a", hoechstens: 1 },
      pruefhinweis: "Test 2",
    });
    const leerScope = branchenregel({
      id: "BAD-SCOPE-01",
      modul: "posten",
      typ: "grenzregel",
      bezeichnung: "Schlecht",
      ebene: "betrieb",
      scope: { branche: [""] },
      parameter: { groesse: "a", hoechstens: 1 },
      pruefhinweis: "Test 3",
    });
    const meldungen = pruefeBranchenkatalog([r1, r2, leerScope]).join("\n");
    expect(meldungen).toContain("doppelte Kennung");
    expect(meldungen).toContain("BAD-SCOPE-01");
    expect(pruefeBranchenkatalog([r1], { pruefePaketAbdeckung: true }).join("\n")).toContain("werk_objektschutz");
  });
});

describe("P29-W02: tarifvorlagen.mjs Härtung & ehrliche 8-Pakete-Abdeckung", () => {
  it("weist alle 8 Z5-Pakete ehrlich aus — unbestimmte Werte bleiben strikt null & grundgeruest: true", () => {
    expect([...TARIF_AKTIVE_Z5].sort()).toEqual([...Z5_ERWARTET].sort());
    expect(Object.isFrozen(BRANCHEN_TARIFVORLAGEN_STATUS)).toBe(true);
    expect(Object.keys(BRANCHEN_TARIFVORLAGEN_STATUS).sort()).toEqual([...Z5_ERWARTET].sort());

    for (const paketId of Z5_ERWARTET) {
      const eintrag = BRANCHEN_TARIFVORLAGEN_STATUS[paketId];
      expect(Object.isFrozen(eintrag), paketId).toBe(true);
      expect(eintrag.wertStatus, paketId).toBe("unbestimmt_null");
      expect(eintrag.grundgeruest, paketId).toBe(true);
      expect(typeof eintrag.hinweis, paketId).toBe("string");
      expect(eintrag.hinweis.length, paketId).toBeGreaterThan(15);
      if (eintrag.geruestId !== null) {
        const g = TARIFVORLAGEN_GERUESTE.find((v) => v.id === eintrag.geruestId);
        expect(g, `${paketId} -> ${eintrag.geruestId}`).toBeTruthy();
        expect(g.branchen, paketId).toContain(paketId);
        expect(g.grundgeruest, paketId).toBe(true);
        expect(g.pruefstatus, paketId).toBe("vorlaeufig");
        expect(g.zuschlagssaetze.every((z) => z.wert === null), paketId).toBe(true);
      }
    }

    for (const paketOhneVorlage of ["industrie", "logistik", "komplexe_wechselschicht"]) {
      expect(BRANCHEN_TARIFVORLAGEN_STATUS[paketOhneVorlage].geruestId).toBeNull();
      expect(BRANCHEN_TARIFVORLAGEN_STATUS[paketOhneVorlage].tarifFamilien).toEqual([]);
    }

    expect(tarifvorlagenFiltern(TARIFVORLAGEN_GERUESTE, { branche: "werk_objektschutz" }).map((v) => v.id)).toEqual(["bdsw-sicherheit-geruest"]);
    expect(tarifvorlagenFiltern(TARIFVORLAGEN_GERUESTE, { branche: "AMBULANTE_PFLEGE" }).map((v) => v.id)).toEqual(["avr-diakonie-geruest"]);
    expect(tarifvorlagenFiltern(TARIFVORLAGEN_GERUESTE, { branche: "logistik" })).toEqual([]);
  });

  it("hält alle regionalen Entwürfe fail-closed vorläufig und grundgeruest: true", () => {
    for (const v of TARIFVORLAGEN_REGIONAL_ENTWUERFE) {
      expect(v.grundgeruest, v.id).toBe(true);
      expect(v.pruefstatus, v.id).toBe("vorlaeufig");
      expect(istGrundgeruest(v, { heute: HEUTE }), v.id).toBe(true);
      expect(pruefeTarifvorlage(v, { heute: HEUTE }).ok, v.id).toBe(true);
    }
  });

  it("weist leere branchen, halb-offene/leere Zeitfenster, Steuerzeichen, Prozent > 1000 und verbotene Schlüssel ab", () => {
    const basis = vollGepruefteBasis();
    expect(pruefeTarifvorlage(basis, { heute: HEUTE }).ok).toBe(true);

    expect(pruefeTarifvorlage({ ...basis, branchen: [] }, { heute: HEUTE }).ok).toBe(false);
    expect(pruefeTarifvorlage({ ...basis, name: "Schlecht\u202E" }, { heute: HEUTE }).ok).toBe(false);
    const halbNacht = {
      ...basis,
      einstellungenVorlage: { ...basis.einstellungenVorlage, nachtVon: "22:00", nachtBis: null },
    };
    const prHalbNacht = pruefeTarifvorlage(halbNacht, { heute: HEUTE });
    expect(prHalbNacht.ok).toBe(true);
    expect(prHalbNacht.grundgeruest).toBe(true);
    expect(istGrundgeruest(halbNacht, { heute: HEUTE })).toBe(true);
    expect(prHalbNacht.warnungen.join(" ")).toContain("unvollständig");
    expect(pruefeTarifvorlage({
      ...basis,
      einstellungenVorlage: { ...basis.einstellungenVorlage, nachtVon: "22:00", nachtBis: "22:00" },
    }, { heute: HEUTE }).ok).toBe(false);

    const halbZeitraum = {
      ...basis,
      zuschlagssaetze: [{ ...basis.zuschlagssaetze[0], zeitraumVon: "22:00", zeitraumBis: null }],
    };
    const prHalbZeit = pruefeTarifvorlage(halbZeitraum, { heute: HEUTE });
    expect(prHalbZeit.ok).toBe(true);
    expect(prHalbZeit.grundgeruest).toBe(true);
    expect(istGrundgeruest(halbZeitraum, { heute: HEUTE })).toBe(true);
    expect(prHalbZeit.warnungen.join(" ")).toContain("unvollständig");
    expect(pruefeTarifvorlage({
      ...basis,
      zuschlagssaetze: [{ ...basis.zuschlagssaetze[0], zeitraumVon: "22:00", zeitraumBis: "22:00" }],
    }, { heute: HEUTE }).ok).toBe(false);
    expect(pruefeTarifvorlage({
      ...basis,
      zuschlagssaetze: [{ ...basis.zuschlagssaetze[0], wert: 1001 }],
    }, { heute: HEUTE }).ok).toBe(false);

    const protoObj = JSON.parse('{"__proto__":{"polluted":true}}');
    expect(pruefeTarifvorlage({ ...basis, einstellungenVorlage: { ...basis.einstellungenVorlage, ...protoObj } }, { heute: HEUTE }).ok).toBe(false);
    expect(pruefeTarifvorlage({ ...basis, extra: JSON.parse('{"constructor":{"prototype":{}}}') }, { heute: HEUTE }).ok).toBe(false);
  });

  it("härtet istGrundgeruest, Mandant-IDs, Entwurfsanlage (kein NaN->null) und Zuschlagsübernahme", () => {
    const mitOffenerFreigabe = vollGepruefteBasis({ offeneFreigaben: ["Freigabe offen"] });
    expect(istGrundgeruest(mitOffenerFreigabe, { heute: HEUTE })).toBe(true);

    const herkunft = { durch: "leitung-test", am: "2026-12-25T09:00:00.000Z" };
    for (const verboten of ["constructor", "prototype", "__proto__"]) {
      const r = tarifMandantEntwurfAnlegen(tarifMandantZustandNeu(), TARIFVORLAGEN_GERUESTE[0], { ...herkunft, id: verboten }, { heute: HEUTE });
      expect(r.ok, verboten).toBe(false);
      expect(r.code, verboten).toBe("ID_UNGUELTIG");
    }

    const manipZustand = {
      version: 1,
      vorlagen: JSON.parse('{"constructor":{"vorlage":{},"historie":[]}}'),
      aktiv: null,
      aktivierungen: [],
    };
    expect(tarifMandantZustandFehler(manipZustand)).toMatch(/Kennung/);

    const mitNaN = {
      ...TARIFVORLAGEN_GERUESTE[0],
      einstellungenVorlage: { ...TARIFVORLAGEN_GERUESTE[0].einstellungenVorlage, wochenstunden: Number.NaN },
    };
    const nanErgebnis = tarifMandantEntwurfAnlegen(tarifMandantZustandNeu(), mitNaN, { ...herkunft, id: "nan-test" }, { heute: HEUTE });
    expect(nanErgebnis.ok).toBe(false);
    expect(nanErgebnis.code).toBe("VORLAGE_UNGUELTIG");

    const { regeln, nichtUebernommen } = tarifvorlageZuschlagsregeln({
      quelle: "Test",
      gueltigAb: "2026-01-01",
      zuschlagssaetze: [
        { id: "n", art: "nacht", name: "Nacht offen", berechnungsart: "prozent", wert: null, aktiv: false },
        { id: "s", art: "sonntag", name: "Sonntag NaN", berechnungsart: "prozent", wert: Number.NaN, aktiv: false },
        { id: "f", art: "feiertag", name: "Feiertag hoch", berechnungsart: "prozent", wert: 1500, aktiv: false },
        { id: "sa", art: "samstag", name: "Samstag ok", berechnungsart: "prozent", wert: 10, aktiv: true },
      ],
    });
    expect(regeln.map((z) => z.art)).toEqual(["samstag"]);
    expect(nichtUebernommen).toHaveLength(3);
  });
});

describe("P29-W02: branchenregelwerke.mjs PB-35 Härtung", () => {
  it("stuft beim Import auch verschachtelte pruefstatus-Felder fail-closed auf vorlaeufig herab (außer gesetzlich_arbzg)", () => {
    const rw = vorlageKlonen("bdsw-wach-sicherheit");
    rw.pruefstatus = "geprueft";
    rw.zuschlaege.nacht.wert = 15;
    rw.zuschlaege.nacht.fundstelle = "Synthetischer Testbeleg § 1";
    rw.zuschlaege.nacht.pruefstatus = "geprueft";
    rw.schichtKorridore.minSchichtStunden.wert = 4;
    rw.schichtKorridore.minSchichtStunden.pruefstatus = "geprueft";
    const exp = exportiereBranchenregelwerk(rw);
    expect(exp.ok).toBe(true);

    const imp = importiereBranchenregelwerk(exp.json);
    expect(imp.ok).toBe(true);
    expect(imp.regelwerk.pruefstatus).toBe("vorlaeufig");
    expect(imp.regelwerk.zuschlaege.nacht.pruefstatus).toBe("vorlaeufig");
    expect(imp.regelwerk.schichtKorridore.minSchichtStunden.pruefstatus).toBe("vorlaeufig");
    expect(imp.regelwerk.pausenUndRuhezeit.ruhezeitMinStunden.quelle).toBe(QUELLE_GESETZ);
    expect(imp.regelwerk.pausenUndRuhezeit.ruhezeitMinStunden.pruefstatus).toBe("geprueft");
  });

  it("weist manipulierte gesetzliche Quellen, null+geprueft, ungültige Zuschlags-Zeitfenster und halb-offene Nachtfenster ab", () => {
    const rw1 = vorlageKlonen("bdsw-wach-sicherheit");
    rw1.pausenUndRuhezeit.ruhezeitMinStunden.quelle = QUELLE_BETRIEBLICH;
    const v1 = validiereBranchenregelwerk(rw1);
    expect(v1.ok).toBe(false);
    expect(v1.arbzgVerstoesse.length).toBeGreaterThan(0);

    const rw2 = vorlageKlonen("avr-diakonie-rahmen");
    rw2.zuschlaege.nacht.pruefstatus = "geprueft";
    expect(validiereBranchenregelwerk(rw2).ok).toBe(false);

    const rw3 = vorlageKlonen("bdsw-wach-sicherheit");
    rw3.zuschlaege.nacht.zeitraumVon = "22:00";
    rw3.zuschlaege.nacht.zeitraumBis = null;
    expect(validiereBranchenregelwerk(rw3).ok).toBe(false);

    const rw4 = vorlageKlonen("bdsw-wach-sicherheit");
    rw4.zuschlaege.nacht.zeitraumVon = "25:00";
    rw4.zuschlaege.nacht.zeitraumBis = "06:00";
    expect(validiereBranchenregelwerk(rw4).ok).toBe(false);

    const rw5 = vorlageKlonen("bdsw-wach-sicherheit");
    rw5.schichtKorridore.nachtfensterVon.wert = "22:00";
    rw5.schichtKorridore.nachtfensterBis.wert = null;
    expect(erkenneRegelwerkKonflikte(rw5).map((k) => k.code)).toContain("NACHTFENSTER_UNVOLLSTAENDIG");
    expect(validiereBranchenregelwerk(rw5).ok).toBe(false);

    const rw6 = vorlageKlonen("bdsw-wach-sicherheit");
    rw6.zuschlaege.nacht.pruefstatus = "verified";
    const paket = {
      schema: BRANCHENREGELWERK_SCHEMA,
      schemaVersion: BRANCHENREGELWERK_SCHEMA_VERSION,
      pruefsumme: berechneRegelwerkPruefsumme(rw6),
      regelwerk: rw6,
    };
    expect(importiereBranchenregelwerk(JSON.stringify(paket)).ok).toBe(false);
  });
});
