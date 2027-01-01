/* ==========================================================================
   P28-C05: Verbindliche Betreiberentscheidung BE-02 (25.12.2026 13:32 CET)
   Preisversion 2026-12-24 — Intelligence-Tarife auf Basis PREISARCHITEKTUR 2027.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  ALTE_PREISVERSION,
  PREISVERSION_1203,
  PREISVERSION_1211,
  PREISVERSION_1219,
  PREISVERSION_2027,
  PREISVERSION_BE02,
  AKTUELLE_PREISVERSION,
  PREISVERSIONEN,
  preisversion,
  preisRechnen,
  automatischeHochstufungZumFolgemonat,
  websitePreise,
} from "../server/lib/preise.mjs";
import * as PG from "../src/preisgestaltung.js";
import {
  TARIFE,
  TARIFE_2027,
  NACHBUCHUNGEN_2027,
  ZUSATZPAKET,
  MIKRO_JE_EURO,
  vorabanzeige,
} from "../server/lib/intelligence/credits-vorgaben.mjs";
import { intelligenceImMonat, intelligenceGrenzen } from "../server/lib/intelligence-buchung.mjs";
import { tarifEmpfehlen } from "../server/lib/tarifempfehlung.mjs";
import { oeffentlichenSnapshotErstellen, oeffentlichenSnapshotLesen } from "../server/lib/preisverwaltung.mjs";

const WURZEL = resolve(import.meta.dirname, "..");
const sha256 = (o) => createHash("sha256").update(JSON.stringify(o)).digest("hex");

describe("P28-C05 BE-02 Preisversion 2026-12-24", () => {
  it("setzt PREISVERSION_BE02 als AKTUELLE_PREISVERSION und lässt alle historischen Versionen unverändert", () => {
    expect(PREISVERSION_BE02).toBe("2026-12-24");
    expect(AKTUELLE_PREISVERSION).toBe(PREISVERSION_BE02);
    expect(Object.isFrozen(PREISVERSIONEN[PREISVERSION_BE02])).toBe(true);

    // Historische Versionen <= 2026-12-11 bytegenau unverändert
    expect(sha256(PREISVERSIONEN[ALTE_PREISVERSION])).toBe("5cfe8706e98aec680abfcdb5614077aba6acbb50daac1b9356389771a9ded60e");
    expect(sha256(PREISVERSIONEN[PREISVERSION_1203])).toBe("293c3f93d5cd4838f73307746f2e1b68fab5a10cb14f46b0c8ee91b78fb00e45");
    expect(sha256(PREISVERSIONEN[PREISVERSION_1211])).toBe("ba7126784333e61b81837fab2f8371b5fb606c2f4ab98a5caf34ad0d1b1230d5");

    // 2026-12-19 unverändert
    expect(PREISVERSIONEN[PREISVERSION_1219].tarife.map((t) => t.grund)).toEqual([79, 199, 379]);

    // 2026-12-21 (PREISVERSION_2027) bleibt 100 % unverändert
    const v27 = preisversion(PREISVERSION_2027);
    expect(v27.intelligence.map((t) => [t.id, t.preis, t.credits, t.apiBudget])).toEqual([
      ["assist", 19, 500, null],
      ["smart", 49, 2000, null],
      ["intel_pro", 99, 5000, null],
      ["advanced", 199, 12000, null],
      ["intel_enterprise", 399, null, null],
    ]);
    expect(v27.creditZusatzpaket).toEqual({ einheiten: 500, credits: 500, preis: 15, apiBudgetErhoehung: null });
    expect(v27.creditNachbuchungen).toHaveLength(5);
    expect(v27.creditNachbuchungen[0]).toEqual({ id: "nach_500", einheiten: 500, credits: 500, preis: 15 });
  });

  it("ersetzt in BE-02 nur Metadaten, Intelligence, Zusatzpaket und Nachbuchung; Rest bleibt identisch zu 2026-12-21", () => {
    const v27 = preisversion(PREISVERSION_2027);
    const v24 = preisversion(PREISVERSION_BE02);
    expect(v24.id).toBe("2026-12-24");
    expect(v24.gueltigAb).toBe("2026-12-24");
    expect(v24.quelle).toContain("BE-02");

    expect(v24.intelligence).toEqual([
      { id: "intelligence", name: "Intelligence", preis: 19, einheiten: 1000, credits: 1000, apiBudget: 8 },
      { id: "plus", name: "Intelligence Plus", preis: 39, einheiten: 2500, credits: 2500, apiBudget: 20 },
      { id: "max", name: "Intelligence Max", preis: 89, einheiten: 5000, credits: 5000, apiBudget: 35 },
    ]);
    expect(v24.creditZusatzpaket).toEqual({
      id: "zusatz_500",
      einheiten: 500,
      credits: 500,
      preis: 15,
      apiBudgetErhoehung: 4,
    });
    expect(v24.creditNachbuchungen).toEqual([
      { id: "zusatz_500", einheiten: 500, credits: 500, preis: 15, apiBudget: 4 },
      { id: "nach_1000", einheiten: 1000, credits: 1000, preis: 25, apiBudget: 8 },
      { id: "nach_2500", einheiten: 2500, credits: 2500, preis: 49, apiBudget: 20 },
      { id: "nach_5000", einheiten: 5000, credits: 5000, preis: 89, apiBudget: 35 },
      { id: "nach_10000", einheiten: 10000, credits: 10000, preis: 159, apiBudget: 70 },
    ]);

    for (const feld of [
      "pakete", "paketKategorien", "paketAliase", "paketEnthaelt",
      "inklusivAnrechnung", "zusatzPlaner", "zusatzStandort", "zusatzBetriebsleiter",
      "standortStaffel", "addons", "individuellAb",
      "intelligenceWarnstufen", "support", "einrichtung", "services",
      "rabatte", "testbetrieb", "funktionen",
    ]) {
      expect(v24[feld], feld).toEqual(v27[feld]);
    }
    // BE27: wachstumsschutzTage 69 -> 14, hinweisTage [1, 14, 15] nur in 2026-12-24
    expect(v24.tarife, "tarife (BE27 wachstumsschutzTage: 14)").toEqual(
      v27.tarife.map((t) => ({ ...t, wachstumsschutzTage: 14 })),
    );
    expect(v24.wachstumsschutz, "wachstumsschutz (BE27)").toEqual({
      ...v27.wachstumsschutz,
      tage: 14,
      hinweisTage: [1, 14, 15],
    });
    expect(v24.tarife.map((t) => t.grund)).toEqual([89, 249, 599, 999, 1299]);
  });

  it("spiegelt AKTUELLE_PREISVERSION und BE-02-Intelligence-Stufen identisch in src/preisgestaltung.js", () => {
    expect(PG.AKTUELLE_PREISVERSION).toBe("2026-12-24");
    expect(PG.PREISVERSION_BE02).toBe("2026-12-24");
    expect(PG.PREISVERSION_2027).toBe("2026-12-21");
    expect(PG.BE02_INTELLIGENCE_STUFEN).toBe(PREISVERSIONEN[PREISVERSION_BE02].intelligence);
    expect(PG.BE02_CREDIT_ZUSATZPAKET).toBe(PREISVERSIONEN[PREISVERSION_BE02].creditZusatzpaket);
  });

  it("erhält TARIFE_2027/NACHBUCHUNGEN_2027 und unterstützt vorabanzeige auf 2026-12-24 mit WARNSTUFEN_2027", () => {
    expect(TARIFE).toEqual({
      intelligence: { preisNettoEuro: 19, credits: 1000, budgetMikroEuro: 8 * MIKRO_JE_EURO },
      plus: { preisNettoEuro: 39, credits: 2500, budgetMikroEuro: 20 * MIKRO_JE_EURO },
      max: { preisNettoEuro: 89, credits: 5000, budgetMikroEuro: 35 * MIKRO_JE_EURO },
    });
    expect(ZUSATZPAKET).toMatchObject({
      credits: 500,
      preisNettoEuro: 15,
      budgetErhoehungMikroEuro: 4 * MIKRO_JE_EURO,
    });
    expect(Object.keys(TARIFE_2027)).toEqual(["assist", "smart", "intel_pro", "advanced", "intel_enterprise"]);
    expect(Object.values(TARIFE_2027).every((t) => t.budgetMikroEuro === null)).toBe(true);
    expect(NACHBUCHUNGEN_2027).toHaveLength(5);

    expect(vorabanzeige({
      versionId: "2026-12-24",
      tarif: "intelligence",
      verbrauchtCredits: 700,
      verbrauchtMikroEuro: 0,
      credits: 40,
    })).toEqual({ credits: 40, rest: 300, restNach: 260, warnstufeNach: 0, bestaetigen: true, moeglich: true, grund: null });

    expect(vorabanzeige({
      versionId: "2026-12-24",
      tarif: "intelligence",
      verbrauchtCredits: 710,
      verbrauchtMikroEuro: 0,
      credits: 40,
    })).toMatchObject({ warnstufeNach: 75, moeglich: true });

    expect(vorabanzeige({
      versionId: "2026-12-24",
      tarif: "plus",
      verbrauchtCredits: 0,
      verbrauchtMikroEuro: 0,
      credits: 10,
    })).toMatchObject({ rest: 2500, restNach: 2490, moeglich: true });

    expect(vorabanzeige({
      versionId: "2026-12-24",
      tarif: "max",
      verbrauchtCredits: 0,
      verbrauchtMikroEuro: 0,
      credits: 10,
    })).toMatchObject({ rest: 5000, restNach: 4990, moeglich: true });
  });

  it("rechnet BE-02 Intelligence-Buchung, Nachbuchung zusatz_500, Tarifempfehlung & Wachstumsschutz korrekt", () => {
    const m = {
      id: "m-be02",
      preisgestaltung: {
        intelligence: {
          tarif: "plus",
          ab: "2027-01",
          zustimmung: { von: "Leitung", datum: "2026-12-24" },
          zusatzpakete: [{ monat: "2027-01", anzahl: 1, zustimmung: { von: "Leitung", datum: "2027-01-05" } }],
          nachbuchungen: [{ monat: "2027-01", paketId: "zusatz_500", anzahl: 1, zustimmung: { von: "Leitung", datum: "2027-01-06" } }],
        },
      },
    };
    const im = intelligenceImMonat(PREISVERSION_BE02, m, "2027-01");
    expect(im).toMatchObject({
      tarif: "plus",
      preis: 39,
      credits: 2500,
      zusatzCredits: 500,
      nachbuchungEinheiten: 500,
      creditsGesamt: 3500,
      budgetMikroEuro: 28 * MIKRO_JE_EURO,
    });
    expect(intelligenceGrenzen(PREISVERSION_BE02, m, "2027-01")).toEqual({
      credits: 3500,
      budgetMikroEuro: 28 * MIKRO_JE_EURO,
    });

    const pr = preisRechnen(PREISVERSION_BE02, {
      tarif: "basis",
      planer: 2,
      standortPersonen: [20],
      intelligence: "max",
      creditNachbuchungen: [{ id: "zusatz_500", menge: 1 }],
      zahlweise: "jahr",
    });
    expect(pr.gesamt).toBe(80.1 + 89 + 15);
    expect(pr.rabatt.basis).toBe(89);

    const auto = automatischeHochstufungZumFolgemonat(
      { tarif: "basis", preisversion: PREISVERSION_BE02 },
      { aktiveMitarbeiter: 60, standorte: 1 },
      "2027-02-15",
      { versionId: PREISVERSION_BE02 },
    );
    expect(auto.automatischWirksam).toBe(false);
    expect(auto.klaerungErforderlich).toBe(true);

    // Tarifempfehlung Default (2026-12-24) -> intelligence/plus/max
    expect(tarifEmpfehlen({ mitarbeiter: 20, kiIntensitaet: "niedrig" }).eingaben.kiStufe).toBe("intelligence");
    expect(tarifEmpfehlen({ mitarbeiter: 20, kiIntensitaet: "mittel" }).eingaben.kiStufe).toBe("plus");
    expect(tarifEmpfehlen({ mitarbeiter: 20, kiIntensitaet: "hoch" }).eingaben.kiStufe).toBe("max");
    expect(tarifEmpfehlen({ mitarbeiter: 20, kiStufe: "plus" }).empfehlung.monatNetto).toBe(89 + 39);

    // Legacy 2026-12-21 bleibt erhalten
    expect(tarifEmpfehlen({ mitarbeiter: 20, kiIntensitaet: "mittel" }, { versionId: PREISVERSION_2027 }).eingaben.kiStufe).toBe("smart");
    expect(tarifEmpfehlen({ mitarbeiter: 20, kiStufe: "assist" }, { versionId: PREISVERSION_2027 }).empfehlung.monatNetto).toBe(89 + 19);
  });

  it("hält website/preise.json, tarife-vorschau.json und Snapshots leckfrei und mit buchungAktiv=false", () => {
    const pjRoh = readFileSync(join(WURZEL, "website", "preise.json"), "utf8");
    const tvRoh = readFileSync(join(WURZEL, "website", "tarife-vorschau.json"), "utf8");
    const pj = JSON.parse(pjRoh);
    const tv = JSON.parse(tvRoh);

    expect(pj.version).toBe("2026-12-24");
    expect(pj.gueltigAb).toBe("2026-12-24");
    expect(pj.intelligence.liste.map((t) => [t.id, t.preis, t.credits])).toEqual([
      ["intelligence", 19, 1000],
      ["plus", 39, 2500],
      ["max", 89, 5000],
    ]);
    expect(pj.creditZusatzpaket).toMatchObject({ id: "zusatz_500", preis: 15, credits: 500 });
    expect(pj.creditNachbuchungen.liste).toEqual([
      { id: "zusatz_500", einheiten: 500, credits: 500, preis: 15 },
      { id: "nach_1000", einheiten: 1000, credits: 1000, preis: 25 },
      { id: "nach_2500", einheiten: 2500, credits: 2500, preis: 49 },
      { id: "nach_5000", einheiten: 5000, credits: 5000, preis: 89 },
      { id: "nach_10000", einheiten: 10000, credits: 10000, preis: 159 },
    ]);
    expect(tv.preisversion).toBe("2026-12-24");
    expect(tv.buchungAktiv).toBe(false);
    expect(tv.intelligence.map((t) => [t.id, t.preis, t.credits])).toEqual([
      ["intelligence", 19, 1000],
      ["plus", 39, 2500],
      ["max", 89, 5000],
    ]);

    expect(pjRoh).not.toMatch(/apiBudget|apiBudgetErhoehung|"gilt"|hoechstKunden|staffeln|individualStaffeln|bisMitarbeiter|kostenloseTage/i);
    expect(tvRoh).not.toMatch(/apiBudget|apiBudgetErhoehung/i);
    expect(JSON.stringify(websitePreise())).not.toMatch(/apiBudget|apiBudgetErhoehung/i);

    const snap = oeffentlichenSnapshotErstellen(preisversion(PREISVERSION_BE02));
    expect(snap.version).toBe("2026-12-24");
    expect(snap.buchungAktiv).toBe(false);
    expect(JSON.stringify(snap)).not.toMatch(/apiBudget|apiBudgetErhoehung/i);

    // Manipulierte Kopie mit apiBudget bleibt fail-closed gesperrt
    const manipuliert = {
      ...preisversion(PREISVERSION_BE02),
      intelligence: [{ id: "intelligence", name: "Intelligence", preis: 19, credits: 1000, apiBudget: 999 }],
    };
    expect(() => oeffentlichenSnapshotErstellen(manipuliert)).toThrow(/apiBudget/);

    // GOOGLE_ADS_ENABLED default bleibt false
    const buildPy = readFileSync(join(WURZEL, "website", "build.py"), "utf8");
    expect(buildPy).toContain('os.environ.get("GOOGLE_ADS_ENABLED", "false")');
  });

  it("liefert im statischen Fallback von oeffentlichenSnapshotLesen die AKTUELLE_PREISVERSION (BE-02) ohne apiBudget-Leak", async () => {
    const res = await oeffentlichenSnapshotLesen(null);
    expect(res.ok).toBe(true);
    expect(res.quelle).toBe("statisch_2027");
    expect(res.snapshot.version).toBe(PREISVERSION_BE02);
    expect(res.snapshot.buchungAktiv).toBe(false);
    expect(res.snapshot.intelligence.liste.map((t) => [t.id, t.preis, t.credits])).toEqual([
      ["intelligence", 19, 1000],
      ["plus", 39, 2500],
      ["max", 89, 5000],
    ]);
    expect(res.snapshot.creditZusatzpaket).toMatchObject({ id: "zusatz_500", preis: 15, credits: 500 });
    expect(JSON.stringify(res.snapshot)).not.toMatch(/apiBudget|apiBudgetErhoehung/i);
  });

  it("nutzt AKTUELLE_PREISVERSION (BE-02) als Fallback in oeffentlichenSnapshotErstellen und snapshotProjizieren ohne apiBudget-Fehler", async () => {
    const snapUndef = oeffentlichenSnapshotErstellen(undefined);
    expect(snapUndef.version).toBe(PREISVERSION_BE02);
    expect(snapUndef.gueltigAb).toBe(PREISVERSION_BE02);
    expect(snapUndef.buchungAktiv).toBe(false);
    expect(snapUndef.intelligence.map((t) => [t.id, t.preis, t.credits])).toEqual([
      ["intelligence", 19, 1000],
      ["plus", 39, 2500],
      ["max", 89, 5000],
    ]);
    expect(JSON.stringify(snapUndef)).not.toMatch(/apiBudget|apiBudgetErhoehung/i);

    const snapNull = oeffentlichenSnapshotErstellen(null);
    expect(snapNull.version).toBe(PREISVERSION_BE02);
    expect(snapNull.gueltigAb).toBe(PREISVERSION_BE02);

    const snapOhneMeta = oeffentlichenSnapshotErstellen({
      tarife: preisversion(PREISVERSION_BE02).tarife,
      pakete: {},
    });
    expect(snapOhneMeta.version).toBe(PREISVERSION_BE02);
    expect(snapOhneMeta.gueltigAb).toBe(PREISVERSION_BE02);
    expect(snapOhneMeta.buchungAktiv).toBe(false);

    // snapshotProjizieren (über oeffentlichenSnapshotLesen) ohne version/id/gueltigAb -> BE-02
    const { version: _v, id: _id, gueltigAb: _g, ...snapOhneId } = snapUndef;
    const store = {
      async get(key) {
        return key === "preisverwaltung:snapshot:public" ? snapOhneId : null;
      },
    };
    const projRes = await oeffentlichenSnapshotLesen(store);
    expect(projRes.ok).toBe(true);
    expect(projRes.quelle).toBe("public");
    expect(projRes.snapshot.version).toBe(PREISVERSION_BE02);
    expect(projRes.snapshot.gueltigAb).toBe(PREISVERSION_BE02);
    expect(projRes.snapshot.buchungAktiv).toBe(false);
    expect(projRes.snapshot.intelligence.map((t) => [t.id, t.preis, t.credits])).toEqual([
      ["intelligence", 19, 1000],
      ["plus", 39, 2500],
      ["max", 89, 5000],
    ]);
    expect(JSON.stringify(projRes.snapshot)).not.toMatch(/apiBudget|apiBudgetErhoehung/i);

    // Historische Version 2026-12-21 bleibt im Snapshot unverändert
    const snap2027 = oeffentlichenSnapshotErstellen(preisversion(PREISVERSION_2027));
    expect(snap2027.version).toBe(PREISVERSION_2027);
    expect(snap2027.gueltigAb).toBe(PREISVERSION_2027);
  });
});
