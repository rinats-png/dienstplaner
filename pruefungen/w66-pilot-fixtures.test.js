import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import {
  GROESSEN,
  STANDARD_SEED,
  erzeugeFixture,
  pruefePilotFixtures,
  pfadTarifberechnung,
} from "../werkzeug/perf-referenz/pilot-fixtures.mjs";

const SHA_RE = /^[0-9a-f]{64}$/;

describe("w66-pilot-fixtures: deterministische Rust/PostgreSQL-Pilot-Fixtures", () => {
  it("enthält genau die vereinbarten Betriebsgrößen 100/250/500/1000/5000", () => {
    expect([...GROESSEN]).toEqual([100, 250, 500, 1000, 5000]);
  });

  for (const groesse of [100, 250, 500]) {
    it(`ist für ${groesse} MA bitgenau deterministisch und liefert gültige SHA-256 je Pfad`, () => {
      const a = pruefePilotFixtures(groesse, STANDARD_SEED);
      const b = pruefePilotFixtures(groesse, STANDARD_SEED);
      expect(a.ma_anzahl).toBe(groesse);
      expect(a.pfade.mandant_lesen.daten.aktive_ma).toBe(groesse);
      expect(a.pfade.monatsplan_pruefung.daten.gepruefte_personen).toBe(groesse);
      expect(a.pfade.monatsplan_pruefung.daten.ruhezeit_verstoesse).toBeGreaterThan(0);
      for (const name of ["mandant_lesen", "personal_filter_sort", "monatsplan_pruefung", "tarifberechnung"]) {
        expect(a.pfade[name].sha256).toMatch(SHA_RE);
        expect(a.pfade[name].sha256).toBe(b.pfade[name].sha256);
      }
      expect(a.pfade.mandant_lesen.daten.cross_tenant_probe.erwarteter_status).toBe(403);
    });
  }

  it("Tarifmatrix deckt 99/100/101, 499/500/501 sowie 2 Inklusivpakete (klinik+pflege) ehrlich ab", () => {
    const t = pfadTarifberechnung();
    expect(t.business_pro_offen).toBe(true);
    expect(t.jahresrabatt_prozent_offen).toBe(true);
    const ids = t.szenarien.map((s) => s.id);
    expect(ids).toEqual(["basis-99", "basis-100", "uebergang-101", "enterprise-499", "enterprise-500", "grosskunde-501"]);
    const b100 = t.szenarien.find((s) => s.id === "basis-100");
    expect(b100.ziel_eckwert_2026_12_19.gesamt_cent).toBe(7900);
    const e500 = t.szenarien.find((s) => s.id === "enterprise-500");
    expect(e500.ziel_eckwert_2026_12_19.gesamt_cent).toBe(37900);
    expect(e500.ziel_eckwert_2026_12_19.inklusiv_pakete).toBe(2);
    expect(e500.ziel_eckwert_2026_12_19.pakete_abgedeckt).toBe(2);
    const g501 = t.szenarien.find((s) => s.id === "grosskunde-501");
    expect(g501.ziel_eckwert_2026_12_19.tarif).toBe("grosskunde_anfrage");
    expect(g501.ziel_eckwert_2026_12_19.gesamt_cent).toBeNull();
  });

  it("1000 MA Smoke & CLI-Ausgabe liefern exakte Größen und gültige SHA-256", () => {
    expect(erzeugeFixture(1000).personal).toHaveLength(1000);
    const r = spawnSync(process.execPath, ["werkzeug/perf-referenz/pilot-fixtures.mjs", "--groessen", "100,1000"], { encoding: "utf8" });
    expect(r.status, r.stderr).toBe(0);
    const json = JSON.parse(r.stdout);
    expect(json.ergebnisse.map((e) => e.ma_anzahl)).toEqual([100, 1000]);
    for (const e of json.ergebnisse) {
      for (const h of Object.values(e.sha256)) expect(h).toMatch(SHA_RE);
    }
  });
});
